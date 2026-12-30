import type { AdminFulfillment } from '@/lib/shopify/admin';

export const KOREA_POST_TRACKING = 'https://ems.epost.go.kr/front.Tracking01Eng.postal';
export type ParcelStatus = 'in_transit' | 'delivered' | 'exception' | 'returned';
export type BuyerShipment = {
  orderId: string;
  fulfillmentId: string;
  number: string;
  lines: Record<string, number>;
  status: ParcelStatus;
  deliveredAt: string | null;
  deliveredOn: string | null;
};

export function trackingPage(number?: string | null, company?: string | null) {
  const code = number?.trim();
  if (!code) return null;
  if (/^[A-Z]{2}\d{9}KR$/i.test(code)) return KOREA_POST_TRACKING;
  if (/usps/i.test(company || '') && /^[A-Z0-9]{10,34}$/i.test(code))
    return 'https://tools.usps.com/go/TrackConfirmAction?tLabels=' + encodeURIComponent(code);
  return null;
}

function keyFor(kind: 'Fulfillment' | 'LineItem', id: number | undefined, gid?: string) {
  if (!Number.isSafeInteger(id) || !id || id < 1) return null;
  const expected = 'gid://shopify/' + kind + '/' + id;
  return !gid || gid === expected ? expected : null;
}

function matches(f: AdminFulfillment, row: BuyerShipment) {
  if (!row.lines || !f.line_items?.length || Object.keys(row.lines).length !== f.line_items.length)
    return false;
  const remaining = new Map(Object.entries(row.lines));
  for (const line of f.line_items) {
    const id = keyFor('LineItem', line.id, line.admin_graphql_api_id);
    if (
      !id ||
      !Number.isSafeInteger(line.quantity) ||
      line.quantity < 1 ||
      remaining.get(id) !== line.quantity
    )
      return false;
    remaining.delete(id);
  }
  return !remaining.size;
}

// An older Shopify fulfillment can lack line IDs. Accept that fallback only when
// its quantities and identifiers are usable, and never promote it to delivered.
function validDispatch(f: AdminFulfillment) {
  const ids = new Set<number>();
  const variants = new Map<number, boolean>();
  if (!f.line_items?.length) return false;
  for (const line of f.line_items) {
    if (!Number.isSafeInteger(line.quantity) || line.quantity < 1) return false;
    const variant = line.variant_id;
    if (variant != null) {
      if (!Number.isSafeInteger(variant) || variant < 1) return false;
      // A repeated variant needs distinct, explicit line IDs on every occurrence.
      const previousHasId = variants.get(variant);
      if (previousHasId === false || (previousHasId && line.id == null)) return false;
      variants.set(variant, line.id != null);
    }
    if (line.id == null) {
      if (line.admin_graphql_api_id || variant == null) return false;
    } else {
      if (!keyFor('LineItem', line.id, line.admin_graphql_api_id) || ids.has(line.id)) return false;
      ids.add(line.id);
    }
  }
  return true;
}

// A carrier observation belongs only to this order, fulfillment, tracking number and exact set of units.
// If the database is unavailable, Shopify can still prove dispatch, never a carrier delivery.
export function matchedShipments(
  orderId: string,
  fulfillments: AdminFulfillment[],
  evidence?: BuyerShipment[],
) {
  const active = fulfillments.filter((f) => f.status !== 'cancelled');
  const numbers = new Map<string, number>();
  const ids = new Map<string, number>();
  const observed = new Map<string, number>();
  const byId = new Map<string, BuyerShipment | null>();
  for (const row of evidence ?? []) {
    if (!row || row.orderId !== orderId) continue;
    // Compare duplicates like Shopify labels. A positive match still needs the exact number.
    const number = typeof row.number === 'string' ? row.number.trim().toUpperCase() : '';
    if (number) observed.set(number, (observed.get(number) || 0) + 1);
    byId.set(row.fulfillmentId, byId.has(row.fulfillmentId) ? null : row);
  }
  for (const f of active) {
    const id = keyFor('Fulfillment', f.id, f.admin_graphql_api_id);
    if (id) ids.set(id, (ids.get(id) || 0) + 1);
    // Shopify repeats the first number in tracking_numbers. Count it once per
    // fulfillment and include secondary numbers, even on a pending shipment.
    const labels = new Set([f.tracking_number, ...(f.tracking_numbers ?? [])].map((n) => n?.trim().toUpperCase()));
    for (const label of labels) {
      if (label) numbers.set(label, (numbers.get(label) || 0) + 1);
    }
  }
  const selected = new Map<AdminFulfillment, BuyerShipment | null>();
  for (const f of active) {
    const id = keyFor('Fulfillment', f.id, f.admin_graphql_api_id);
    if (
      f.status !== 'success' ||
      !id ||
      ids.get(id) !== 1 ||
      (f.tracking_number && numbers.get(f.tracking_number.trim().toUpperCase()) !== 1) ||
      (f.tracking_numbers?.length &&
        (f.tracking_numbers.length !== 1 || f.tracking_numbers[0] !== f.tracking_number))
    )
      continue;
    if (evidence === undefined) {
      if (validDispatch(f)) selected.set(f, null);
      continue;
    }
    const row = byId.get(id);
    if (
      typeof row?.number === 'string' &&
      observed.get(row.number.trim().toUpperCase()) === 1 &&
      row.number === f.tracking_number &&
      ['in_transit', 'delivered', 'returned', 'exception'].includes(row.status) &&
      matches(f, row)
    )
      selected.set(f, row);
  }
  return selected;
}
