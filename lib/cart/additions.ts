import type { CartItem } from '../shopify/types.ts';
import type { MappedOrder } from '../shopify/admin.ts';
import { canBuy, fetchBagPrices, isUsdAmount, type BagQuote, type SaleIssue } from './market-prices.ts';
import { usdCents } from './money.ts';

// A prior order or wishlist price is never a quote for the current destination.
export type RequestedItem = Omit<CartItem, 'price' | 'stockLimit'> & { price?: string };
export type SkippedItem = {
  item: RequestedItem;
  reason: SaleIssue;
  remaining?: number;
  limit?: number;
};
export type BagNotice = {
  added: number;
  skipped: SkippedItem[];
  error?: string;
  reload?: boolean;
  replaceId?: string;
};

export function reorderItems(order: MappedOrder): RequestedItem[] {
  return order.lineItems.edges.map(({ node }) => ({
    variantId: node.variantId ?? '',
    title: node.title,
    productHandle: '',
    variantTitle: node.variant?.title || '',
    quantity: node.quantity,
    image: node.variant?.image ? { ...node.variant.image, width: 500, height: 500 } : null,
  }));
}

export async function checkAdditions(country: string, current: CartItem[], incoming: RequestedItem[], signal: AbortSignal) {
  const existing = new Map(current.map(item => [item.variantId, item]));
  const unique = new Map<string, RequestedItem>();
  const skipped: SkippedItem[] = [];
  for (const item of incoming) {
    if (!/^gid:\/\/shopify\/ProductVariant\/\d+$/.test(item.variantId) ||
        !Number.isSafeInteger(item.quantity) || item.quantity < 1) {
      skipped.push({ item, reason: 'UNAVAILABLE' });
      continue;
    }
    const quantity = (unique.get(item.variantId)?.quantity ?? 0) + item.quantity;
    unique.set(item.variantId, { ...item, quantity });
  }
  const ids = [...unique.keys()];
  const quantities = [...unique.values()].map(item => (existing.get(item.variantId)?.quantity ?? 0) + item.quantity);
  const quotes = await fetchBagPrices(country, ids, signal, quantities);
  const accepted: CartItem[] = [];
  const previousPrices: Record<string, string> = {};
  for (const [i, quote] of quotes.entries()) {
    const request = unique.get(quote.id)!;
    const item = { ...request, productHandle: quote.productHandle || request.productHandle };
    if (quote.issue || !quote.amount || quote.maxQuantity == null) {
      skipped.push({ item, reason: quote.reason ?? 'CHECK_FAILED' });
    } else if (quote.quantityExceeded || quantities[i] > quote.maxQuantity) {
      const remaining = Math.max(0, quote.maxQuantity - (existing.get(item.variantId)?.quantity ?? 0));
      skipped.push({ item, reason: 'QUANTITY_LIMIT', remaining, limit: quote.maxQuantity });
    } else if (!canBuy(quote)) {
      skipped.push({ item, reason: 'CHECK_FAILED' });
    } else {
      const previous = item.price ?? existing.get(item.variantId)?.price;
      if (isUsdAmount(previous) && usdCents(previous) !== usdCents(quote.amount)) previousPrices[quote.id] = previous;
      accepted.push({ ...item, price: quote.amount, stockLimit: quote.maxQuantity });
    }
  }
  // A rejected extra unit can still change the limit of an item already in the bag.
  // The drawer compares that limit to the units actually kept, not the failed request.
  const verified: BagQuote[] = quotes.filter(q => existing.has(q.id) || canBuy(q));
  return { accepted, verified, skipped, previousPrices };
}
