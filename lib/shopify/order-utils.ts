import { getArtistSlug, type ArtistDirectory } from "@/lib/artists";
import { aggregateWmsStatus, ORDER_STEPS } from "@/lib/orders/status";
import { canShowShipping } from "@/lib/orders/orderStatus";
import { matchedShipments, trackingPage, type BuyerShipment } from "@/lib/orders/shipments";
import type { getOrderProgress } from "@/lib/orders/enrichment";
import type {
  AdminFulfillment,
  MappedOrder,
  OrderPackage,
  OrderPackageItem,
  OrderParcel,
} from "@/lib/shopify/admin";

export function getOrderStep(fulfillmentStatus: string, wmsStatus?: string) {
  const status = wmsStatus ?? (fulfillmentStatus === "FULFILLED" ? "shipped" : "placed");
  const step = Math.max(
    0,
    ORDER_STEPS.findIndex((item) => item.status === status),
  );
  return { step, label: ORDER_STEPS[step].label };
}

// Keep each maker's progress separate, including parcels containing only some of a line's units.
export function splitOrderIntoVendorPackages(params: {
  orderId: string;
  directory?: ArtistDirectory | null;
  lineItems: Array<{
    lineItemId?: number;
    remainingUnits?: number;
    node: {
      title: string;
      quantity: number;
      variantId: string | null;
      vendor?: string | null;
      variant: {
        title: string | null;
        price: { amount: string; currencyCode: string };
        image: { url: string; altText: string | null } | null;
      } | null;
    };
  }>;
  artistStatusMap?: Record<string, string>; // e.g. { "blank seoul": "shipped", "blank-seoul": "shipped" }
  orderFulfillmentStatus?: string;
  shipments?: BuyerShipment[];
  fulfillments?: AdminFulfillment[] | null;
}): OrderPackage[] {
  const { orderId, lineItems, artistStatusMap = {}, orderFulfillmentStatus, fulfillments } = params;

  // 1. Group items by canonical vendor (case-insensitive & trimmed)
  const vendorGroups = new Map<
    string,
    {
      displayName: string;
      profileVendor?: string;
      items: OrderPackageItem[];
      required: Map<number, number>;
    }
  >();
  // Resolve against the original order. A fully refunded line still makes a shared variant ambiguous.
  const lineIds = new Map<number, number | null>();
  const variantKeys = new Map<string, number | null>();
  const orderLines = new Map<number, OrderPackageItem>();
  for (const [key, { node, lineItemId, remainingUnits }] of lineItems.entries()) {
    if (lineItemId != null) lineIds.set(lineItemId, lineIds.has(lineItemId) ? null : key);
    if (node.variantId) variantKeys.set(node.variantId, variantKeys.has(node.variantId) ? null : key);
    const quantity = remainingUnits ?? node.quantity;
    if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > node.quantity) continue;
    const rawVendor = node.vendor?.trim() || "Blank Seoul";
    const canonicalKey = rawVendor.toLowerCase().trim();
    if (!vendorGroups.has(canonicalKey)) {
      vendorGroups.set(canonicalKey, {
        displayName: rawVendor,
        profileVendor: node.vendor?.trim(),
        items: [],
        required: new Map(),
      });
    }
    const group = vendorGroups.get(canonicalKey)!;
    group.required.set(key, quantity);
    group.items.push({
      title: node.title,
      quantity,
      variantId: node.variantId,
      variantTitle: node.variant?.title || null,
      price: node.variant?.price || { amount: "0.00", currencyCode: "USD" },
      image: node.variant?.image || null,
    });
    orderLines.set(key, group.items.at(-1)!);
  }

  const packages: OrderPackage[] = [];

  const shipped = new Map<number, number>();
  const shipments = new Map<number, Map<AdminFulfillment, number>>();
  const ambiguousLines = new Set<number>();
  const evidence = matchedShipments(orderId, fulfillments ?? [], params.shipments);
  for (const fulfillment of evidence.keys()) {
    for (const line of fulfillment.line_items || []) {
      const variant = line.variant_id == null ? null : `gid://shopify/ProductVariant/${line.variant_id}`;
      const byVariant = variant && variantKeys.get(variant);
      const key = line.id != null && lineIds.has(line.id) ? lineIds.get(line.id) : byVariant;
      if (typeof key !== "number" || !orderLines.has(key)) continue;
      const original = lineItems[key];
      if (line.id != null && original.lineItemId != null && line.id !== original.lineItemId) continue;
      if (variant && original.node.variantId && variant !== original.node.variantId) continue;
      if (ambiguousLines.has(key)) continue;
      const total = (shipped.get(key) ?? 0) + line.quantity;
      // Even a variant-only order line can appear at most once in one parcel.
      // A split shipment can never exceed the original sale, including refunded units.
      if (shipments.get(key)?.has(fulfillment) || total > original.node.quantity) {
        ambiguousLines.add(key);
        shipped.delete(key);
        shipments.delete(key);
        continue;
      }
      shipped.set(key, total);
      if (!shipments.has(key)) shipments.set(key, new Map());
      shipments.get(key)!.set(fulfillment, line.quantity);
    }
  }
  for (const { displayName: vendor, profileVendor, items, required } of vendorGroups.values()) {
    const vendorSlug = getArtistSlug(vendor);
    const packageId = `${orderId}-${vendorSlug}`;
    const profile = profileVendor ? params.directory?.byVendor.get(profileVendor)?.profile : undefined;

    // Resolve artisan-specific status using exact name, trimmed name, and normalized slug
    const artistRawStatus = artistStatusMap[vendor.toLowerCase().trim()] || artistStatusMap[vendorSlug] || "";

    const contents = new Map<
      AdminFulfillment,
      { title: string; variantTitle: string | null; quantity: number }[]
    >();
    let remainingQuantity = 0;
    for (const [key, quantity] of required) {
      remainingQuantity += Math.max(0, quantity - (shipped.get(key) ?? 0));
      for (const [fulfillment, count] of shipments.get(key) || []) {
        const item = orderLines.get(key)!;
        const parts = contents.get(fulfillment) ?? [];
        parts.push({ title: item.title, variantTitle: item.variantTitle, quantity: count });
        contents.set(fulfillment, parts);
      }
    }
    const matched = [...contents.keys()];
    const parcels = [...contents].flatMap<OrderParcel>(([f, parts]) => {
      if (!f.tracking_number) return [];
      const observation = evidence.get(f);
      const status = observation?.status ?? "dispatched";
      const quantity = parts.reduce((total, part) => total + part.quantity, 0);
      return [
        {
          number: f.tracking_number,
          company: f.tracking_company || "Korea Post",
          url: trackingPage(f.tracking_number, f.tracking_company),
          quantity,
          delivered: status === "delivered",
          status,
          deliveredOn: observation?.deliveredOn ?? null,
          items: parts,
        },
      ];
    });
    const fullyShipped = matched.length > 0 && [...required].every(([key, qty]) => {
      const count = shipped.get(key) ?? 0;
      if (count === qty) return true;
      // A refund after dispatch changes the outstanding sale, not the units in a verified parcel.
      return count > qty && count <= lineItems[key].node.quantity && lineItems[key].lineItemId != null &&
        [...(shipments.get(key)?.keys() ?? [])].every(f => evidence.get(f) != null);
    });
    const fullyDelivered = fullyShipped && matched.every((f) => evidence.get(f)?.status === "delivered");
    // A maker's dispatch is inbound to the warehouse. Only outbound units count here.
    const preparation = aggregateWmsStatus("", [
      artistRawStatus === "delivered" ? "received" : artistRawStatus,
    ]);
    const wmsStatus = fullyDelivered ? "delivered" : fullyShipped ? "shipped" : preparation;
    const { step } = getOrderStep(orderFulfillmentStatus || "", wmsStatus);
    const tracking =
      fullyShipped && parcels.length === 1 && matched.length === 1
        ? {
            number: parcels[0].number,
            company: parcels[0].company,
            url: parcels[0].url,
          }
        : null;
    const times = matched.map((f) => evidence.get(f)?.deliveredAt);
    const deliveredAt = fullyDelivered && times.every(Boolean) ? times.sort().at(-1) : null;
    packages.push({
      packageId,
      vendor,
      vendorSlug,
      profileSlug: profile?.slug,
      artistAvatar: profile?.avatar,
      items,
      step,
      wmsStatus,
      tracking,
      shipments: parcels,
      remainingQuantity,
      deliveredAt,
    });
  }

  return packages;
}

/** Keep account and lookup responses identical without exposing the Admin REST fulfillment payload. */
export function buyerDelivery(order: MappedOrder, progress: Awaited<ReturnType<typeof getOrderProgress>>) {
  const packages = canShowShipping(order)
    ? splitOrderIntoVendorPackages({
        orderId: order.id,
        directory: progress.directory,
        lineItems: order.lineItems.edges,
        artistStatusMap: progress.preparation.get(order.id),
        fulfillments: order.fulfillments,
        shipments: progress.shipments.get(order.id),
        orderFulfillmentStatus: order.fulfillmentStatus,
      })
    : [];
  const least = packages.reduce<OrderPackage | undefined>(
    (first, next) => (!first || first.step > next.step ? next : first),
    undefined,
  );
  const wmsStatus = least?.wmsStatus ?? "placed";
  const deliveredAt =
    wmsStatus === "delivered" && packages.every((pkg) => pkg.deliveredAt)
      ? (packages
          .map((pkg) => pkg.deliveredAt!)
          .sort()
          .at(-1) ?? null)
      : null;
  const tracking = packages.length === 1 ? packages[0].tracking : null;
  return { packages, wmsStatus, deliveredAt, tracking };
}
