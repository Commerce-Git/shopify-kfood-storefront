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
      required: Map<number | string, number>;
    }
  >();
  // Older orders can lack line IDs. A variant can stand in only when it identifies one order line or group.
  const lineIds = new Set<number>();
  const variantKeys = new Map<string, number | string | null>();

  const orderLines = new Map<number | string, OrderPackageItem>();
  for (const { node, lineItemId, remainingUnits } of lineItems) {
    const quantity = remainingUnits ?? node.quantity;
    if (quantity <= 0) continue;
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
    const key = lineItemId ?? `${canonicalKey}/${node.variantId}`;
    if (lineItemId != null) lineIds.add(lineItemId);
    group.required.set(key, (group.required.get(key) ?? 0) + quantity);
    if (node.variantId) {
      const previous = variantKeys.get(node.variantId);
      variantKeys.set(node.variantId, previous === undefined || previous === key ? key : null);
    }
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

  const shipped = new Map<number | string, number>();
  const shipments = new Map<number | string, Map<AdminFulfillment, number>>();
  const evidence = matchedShipments(orderId, fulfillments ?? [], params.shipments);
  for (const fulfillment of evidence.keys()) {
    for (const line of fulfillment.line_items || []) {
      if (!(line.quantity > 0)) continue;
      const variantKey = variantKeys.get(`gid://shopify/ProductVariant/${line.variant_id}`);
      // When both records have IDs, a different line of the same variant must never count.
      let key = variantKey;
      if (line.id != null) {
        if (lineIds.has(line.id)) key = line.id;
        else if (typeof variantKey !== "string") continue;
      }
      if (key == null) continue;
      shipped.set(key, (shipped.get(key) ?? 0) + line.quantity);
      if (!shipments.has(key)) shipments.set(key, new Map());
      const units = shipments.get(key)!;
      units.set(fulfillment, (units.get(fulfillment) ?? 0) + line.quantity);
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
    const fullyShipped = matched.length > 0 && [...required].every(([key, qty]) => shipped.get(key) === qty);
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
