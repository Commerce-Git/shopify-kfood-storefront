import type { CartItem, ShopifyProductVariant } from '../shopify/types.ts';
import { usdCents } from './money.ts';

export function stockLimitForVariant(variant: Pick<ShopifyProductVariant, 'availableForSale' | 'quantityAvailable' | 'currentlyNotInStock'>): number | null {
  if (!variant.availableForSale) return 0;
  // Shopify uses this flag for a purchasable backorder, not a sold-out variant.
  if (variant.currentlyNotInStock) return null;
  return typeof variant.quantityAvailable === 'number' ? Math.max(0, variant.quantityAvailable) : null;
}

export function boundedQuantity(quantity: number, limit?: number | null): number {
  if (!Number.isSafeInteger(quantity) || quantity < 1) return 0;
  return typeof limit === 'number' && Number.isFinite(limit)
    ? Math.max(0, Math.min(quantity, Math.floor(limit))) : quantity;
}

/** Buyer-facing totals count units. Shopify's checkout limit counts distinct lines. */
export function countCartItems(items: readonly Pick<CartItem, 'quantity'>[]) {
  return items.reduce((sum, item) => sum + item.quantity, 0);
}

export function parseCart(stored: string | null): CartItem[] {
  try {
    const parsed: unknown = JSON.parse(stored || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is CartItem => {
      if (!item || typeof item !== 'object') return false;
      return typeof item.variantId === 'string' && item.variantId.startsWith('gid://shopify/ProductVariant/')
        && typeof item.productHandle === 'string' && typeof item.title === 'string'
        && typeof item.price === 'string' && item.price.trim() !== ''
        && Number.isFinite(Number(item.price)) && Number(item.price) >= 0
        && Number.isSafeInteger(item.quantity) && item.quantity > 0;
    });
  } catch { return []; }
}

/** Latest observed metadata wins; the cart is only an estimate until Shopify checkout. */
export function mergeCartItems(current: CartItem[], incoming: CartItem[]): CartItem[] {
  const result = new Map(current.map(item => [item.variantId, item]));
  for (const item of incoming) {
    const existing = result.get(item.variantId);
    const stockLimit = item.stockLimit === undefined ? existing?.stockLimit : item.stockLimit;
    const quantity = Math.max(existing?.quantity ?? 0, boundedQuantity((existing?.quantity ?? 0) + item.quantity, stockLimit));
    if (!quantity) continue;
    result.set(item.variantId, { ...existing, ...item, stockLimit, quantity });
  }
  return [...result.values()];
}

export function sameCartSelection(current: CartItem[], expected: CartItem[]) {
  return current.length === expected.length && current.every((item, index) => {
    const other = expected[index];
    if (item.variantId !== other.variantId || item.quantity !== other.quantity) return false;
    if (item.price === other.price) return true;
    const cents = usdCents(item.price);
    return cents !== null && cents === usdCents(other.price);
  });
}

export function matchingVariant(variants: ShopifyProductVariant[], options: Record<string, string>) {
  return variants.find(variant => variant.selectedOptions.every(option => options[option.name] === option.value));
}
