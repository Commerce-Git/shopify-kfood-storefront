/**
 * Map order status to a display-friendly step number (0-4).
 *
 * 5-Stage Delivery Pipeline:
 *  0: Ordered    📝  (주문 접수)
 *  1: Preparing  🎨  (상품 준비 중)
 *  2: Packaging  📦  (검수/포장 중)
 *  3: In Transit ✈️  (해외 배송 중)
 *  4: Delivered  🏠  (배달 완료)
 */
export function getOrderStep(
  fulfillmentStatus: string,
  wmsStatus?: string
): { step: number; label: string } {
  if (wmsStatus) {
    switch (wmsStatus) {
      case "delivered":
        return { step: 4, label: "Delivered" };
      case "shipped":
        return { step: 3, label: "In Transit" };
      case "packaging":
        return { step: 2, label: "Packaging" };
      case "crafting":
        return { step: 1, label: "Preparing" };
      case "placed":
      default:
        return { step: 0, label: "Order Placed" };
    }
  }

  // Fallback for old cache missing wmsStatus
  switch (fulfillmentStatus) {
    case "FULFILLED":
      return { step: 3, label: "In Transit" };
    default:
      return { step: 0, label: "Order Placed" };
  }
}

import { getArtistSlug, type ArtistDirectory } from "@/lib/artists";
import { aggregateWmsStatus } from "@/lib/orders/status";
import type { OrderPackage, OrderPackageItem, AdminFulfillment } from "@/lib/shopify/admin";

/**
 * Generate 1-click official direct carrier tracking URL.
 */
export function getCarrierTrackingUrl(trackingNumber?: string | null, company?: string | null): string | null {
  if (!trackingNumber) return null;
  const clean = trackingNumber.trim();
  const comp = (company || "").toLowerCase();

  // If already a full URL
  if (clean.startsWith("http://") || clean.startsWith("https://")) {
    return clean;
  }

  // USPS tracking
  if (comp.includes("usps") || /^(94|92|93|82)\d{18,}/.test(clean)) {
    return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${encodeURIComponent(clean)}`;
  }

  // Korea Post EMS / K-Packet (e.g. EG...KR, LX...KR)
  if (comp.includes("post") || comp.includes("korea") || comp.includes("ems") || /^[A-Z]{2}\d{9}[A-Z]{2}$/i.test(clean)) {
    return `https://service.epost.go.kr/trace.RetrieveDomRcvTraceList.comm?sid1=${encodeURIComponent(clean)}`;
  }

  // Universal 17track fallback
  return `https://t.17track.net/en#nums=${encodeURIComponent(clean)}`;
}

/**
 * Split an order into clean atelier-unit packages.
 */
export function splitOrderIntoVendorPackages(params: {
  orderId: string;
  directory?: ArtistDirectory | null;
  lineItems: Array<{
    lineItemId?: number;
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
  orderWmsStatus?: string;
  orderTracking?: { number: string | null; url: string | null; company: string | null } | null;
  fulfillments?: AdminFulfillment[] | null;
  deliveredAt?: string | null;
}): OrderPackage[] {
  const {
    orderId,
    lineItems,
    artistStatusMap = {},
    orderFulfillmentStatus,
    orderWmsStatus,
    orderTracking,
    fulfillments,
    deliveredAt,
  } = params;

  // 1. Group items by canonical vendor (case-insensitive & trimmed)
  const vendorGroups = new Map<string, {
    displayName: string;
    profileVendor?: string;
    items: OrderPackageItem[];
    required: Map<number | string, number>;
  }>();
  // Older orders can lack line IDs. A variant can stand in only when it identifies one order line or group.
  const lineIds = new Set<number>();
  const variantKeys = new Map<string, number | string | null>();

  for (const { node, lineItemId } of lineItems) {
    const rawVendor = node.vendor?.trim() || "Blank Seoul";
    const canonicalKey = rawVendor.toLowerCase().trim();
    if (!vendorGroups.has(canonicalKey)) {
      vendorGroups.set(canonicalKey, { displayName: rawVendor, profileVendor: node.vendor?.trim(), items: [], required: new Map() });
    }
    const group = vendorGroups.get(canonicalKey)!;
    const key = lineItemId ?? `${canonicalKey}/${node.variantId}`;
    if (lineItemId != null) lineIds.add(lineItemId);
    group.required.set(key, (group.required.get(key) ?? 0) + node.quantity);
    if (node.variantId) {
      const previous = variantKeys.get(node.variantId);
      variantKeys.set(node.variantId, previous === undefined || previous === key ? key : null);
    }
    group.items.push({
      title: node.title,
      quantity: node.quantity,
      variantId: node.variantId,
      variantTitle: node.variant?.title || null,
      price: node.variant?.price || { amount: "0.00", currencyCode: "USD" },
      image: node.variant?.image || null,
    });
  }

  const packages: OrderPackage[] = [];

  const shipped = new Map<number | string, number>();
  const shipments = new Map<number | string, Map<AdminFulfillment, number>>();
  for (const fulfillment of fulfillments || []) {
    if (fulfillment.status !== 'success') continue;
    for (const line of fulfillment.line_items || []) {
      if (!(line.quantity > 0)) continue;
      const variantKey = variantKeys.get(`gid://shopify/ProductVariant/${line.variant_id}`);
      // When both records have IDs, a different line of the same variant must never count.
      let key = variantKey;
      if (line.id != null) {
        if (lineIds.has(line.id)) key = line.id;
        else if (typeof variantKey !== 'string') continue;
      }
      if (key == null) continue;
      shipped.set(key, (shipped.get(key) ?? 0) + line.quantity);
      if (!shipments.has(key)) shipments.set(key, new Map());
      const units = shipments.get(key)!;
      units.set(fulfillment, (units.get(fulfillment) ?? 0) + line.quantity);
    }
  }
  const singleMaker = vendorGroups.size === 1;
  const legacySingle = singleMaker && !(fulfillments || []).some(f => f.line_items?.length || f.status !== 'success');
  for (const { displayName: vendor, profileVendor, items, required } of vendorGroups.values()) {
    const vendorSlug = getArtistSlug(vendor);
    const packageId = `${orderId}-${vendorSlug}`;
    const profile = profileVendor ? params.directory?.byVendor.get(profileVendor)?.profile : undefined;

    // Resolve artisan-specific status using exact name, trimmed name, and normalized slug
    const artistRawStatus =
      artistStatusMap[vendor.toLowerCase().trim()] ||
      artistStatusMap[vendorSlug] ||
      "";

    const matched = new Set<AdminFulfillment>();
    const quantities = new Map<AdminFulfillment, number>();
    let remainingQuantity = 0;
    for (const [key, quantity] of required) {
      remainingQuantity += Math.max(0, quantity - (shipped.get(key) ?? 0));
      for (const [fulfillment, count] of shipments.get(key) || []) {
        matched.add(fulfillment);
        quantities.set(fulfillment, (quantities.get(fulfillment) ?? 0) + count);
      }
    }
    const parcels = [...quantities].flatMap(([f, quantity]) => f.tracking_number ? [{
      number: f.tracking_number, company: f.tracking_company || 'Korea Post',
      url: getCarrierTrackingUrl(f.tracking_number, f.tracking_company) || f.tracking_url || null,
      quantity, delivered: f.shipment_status === 'delivered',
    }] : []);
    const fullyShipped = matched.size > 0 && [...required].every(([key, qty]) => (shipped.get(key) ?? 0) >= qty);
    const fullyDelivered = fullyShipped && [...matched].every(f => f.shipment_status === 'delivered');
    const legacyShipped = legacySingle && (orderFulfillmentStatus === 'FULFILLED' || orderWmsStatus === 'shipped');
    // A maker's dispatch is inbound to the warehouse. Buyer delivery requires outbound evidence.
    const preparation = aggregateWmsStatus('', [artistRawStatus === 'delivered' ? 'received' : artistRawStatus]);
    const wmsStatus = fullyDelivered || (singleMaker && (legacySingle || (fullyShipped && matched.size === 1)) && orderWmsStatus === 'delivered')
      ? 'delivered'
      : fullyShipped || legacyShipped ? 'shipped' : preparation;
    const { step } = getOrderStep(orderFulfillmentStatus || '', wmsStatus);

    const shipment = [...matched].find(f => f.tracking_number);
    const source = shipment ? {
      number: shipment.tracking_number, company: shipment.tracking_company, url: shipment.tracking_url,
    } : legacySingle ? orderTracking : null;
    const tracking = source?.number && ['shipped', 'delivered'].includes(wmsStatus) ? {
      number: source.number, company: source.company || 'Korea Post',
      url: getCarrierTrackingUrl(source.number, source.company) || source.url || null,
    } : null;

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
      remainingQuantity: legacyShipped ? 0 : remainingQuantity,
      deliveredAt: singleMaker && wmsStatus === "delivered" ? deliveredAt : null,
    });
  }

  return packages;
}
