import { stockLimitForVariant } from './items.ts';
import { saleMessage, type BagQuote } from './market-prices.ts';
import { usdCents } from './money.ts';
import type { ShopifyProductVariant } from '../shopify/types.ts';

export type BagVariant = Pick<ShopifyProductVariant,
  'id' | 'sku' | 'availableForSale' | 'quantityAvailable' | 'currentlyNotInStock' | 'price'
> & { product: { id: string; handle?: string } };

type Option = { sku?: string; shopify_variant_id?: string; stock?: number | string };
type Product = {
  shopify_product_id: string;
  sku: string | null;
  stock_quantity: number | null;
  net_weight_sales_hold: boolean;
  options: unknown;
  sales_sync?: Record<string, { variant?: string }> | null;
  option_sync?: { added?: string[] } | null;
};
type FixedPrice = { variantId: string; amount: number | null; confirmedAmount?: number | null };
export type MarketPriceRow = {
  master_products: Product;
  shopify_sync: {
    productId?: string;
    listId?: string;
    state?: string;
    variants?: FixedPrice[];
  } | null;
};

// Older products store the same option groups as a JSON string. A bad group
// must never turn the total of several options into one option's balance.
function readVariants(value: unknown): Option[] | null {
  if (value === null) return [];
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return null; }
  }
  if (!Array.isArray(value)) return null;
  if (!value.length) return [];
  const variants = value[0]?.variants;
  if (!Array.isArray(variants) || !variants.every(v => v && typeof v === 'object' &&
      !Array.isArray(v) && (v.sku == null || typeof v.sku === 'string') &&
      (v.shopify_variant_id == null || typeof v.shopify_variant_id === 'string'))) return null;
  return variants;
}

// null records a collision, so a duplicate can't fall back to the first match.
function indexUnique<T>(map: Map<string, T | null>, key: string | undefined, value: T) {
  if (key) map.set(key, map.has(key) ? null : value);
}

function stockLookup(product: Product) {
  const options = readVariants(product.options);
  if (!options) return () => null;
  const multi = options.length > 1;
  const skuOf = (v: Option) => v.sku?.trim() || (multi ? '' : product.sku?.trim() || '');
  const checkpointId = (v: Option) => product.sales_sync?.[multi ? skuOf(v) : '']?.variant;
  const byId = new Map<string, Option | null>();
  const bySku = new Map<string, Option | null>();
  for (const v of options.length ? options : [{}]) {
    indexUnique(byId, v.shopify_variant_id, v);
    const checkpoint = checkpointId(v);
    if (checkpoint !== v.shopify_variant_id) indexUnique(byId, checkpoint, v);
    indexUnique(bySku, skuOf(v), v);
  }
  const added = product.option_sync?.added;
  if (added != null && !Array.isArray(added)) return () => null;
  const pending = new Set(added);
  return (remote: BagVariant) => {
    const idMatch = byId.get(remote.id);
    const skuMatch = bySku.get(remote.sku?.trim() || '');
    if (idMatch === null || skuMatch === null || (idMatch && skuMatch && idMatch !== skuMatch)) return null;
    const option = idMatch ?? skuMatch;
    if (!option) return null;
    const key = skuOf(option);
    if (multi && (!key || bySku.get(key) !== option)) return null;
    if ([option.shopify_variant_id, checkpointId(option)].some(id => id && id !== remote.id)) return null;
    if (pending.size && (!key || pending.has(key))) return 0;
    // The last remaining option uses the product balance and empty checkpoint key.
    const raw = multi ? option.stock : product.stock_quantity;
    const quantity = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw;
    return typeof quantity === 'number' && Number.isSafeInteger(quantity) && quantity >= 0 ? quantity : null;
  };
}

export function blockedQuote(id: string, reason: keyof typeof saleMessage): BagQuote {
  return { id, reason, issue: saleMessage[reason], ...(['SOLD_OUT','UNAVAILABLE'].includes(reason) && { maxQuantity: 0 }) };
}

/** Build one index per product and destination, scoped to a single fresh request. */
export function productQuoter(row: MarketPriceRow | null | undefined) {
  const product = row?.master_products;
  const receipt = row?.shopify_sync;
  const balance = product && stockLookup(product);
  const fixed = new Map<string, FixedPrice | null>();
  if (Array.isArray(receipt?.variants)) {
    for (const v of receipt.variants) indexUnique(fixed, v?.variantId, v);
  }

  return (id: string, quantity: number, variant: BagVariant | null): BagQuote => {
    if (variant?.id !== id || !variant.product?.id) return blockedQuote(id, 'UNAVAILABLE');
    if (product && product.net_weight_sales_hold !== false) return blockedQuote(id, 'UNAVAILABLE');
    const entry = fixed.get(id);
    // Only old, fully verified receipts may use amount alone. A partial readback
    // can contain Shopify prices that were never approved for this option.
    const confirmed = entry?.confirmedAmount === undefined && receipt?.state === 'verified'
      ? entry?.amount : entry?.confirmedAmount;
    const amount = variant.price?.amount;
    const cents = usdCents(amount);
    if (!product || !balance || product.shopify_product_id !== variant.product.id ||
        receipt?.productId !== variant.product.id || typeof receipt.listId !== 'string' || !receipt.listId.trim() ||
        !['verified', 'pending', 'attention'].includes(receipt.state ?? '') ||
        !entry || !Number.isFinite(confirmed) || !confirmed || confirmed <= 0 ||
        entry.amount !== confirmed || variant.price?.currencyCode !== 'USD' ||
        cents === null || cents !== usdCents(String(confirmed))) {
      return blockedQuote(id, 'PRICE_PENDING');
    }
    const available = balance(variant);
    const storeLimit = stockLimitForVariant(variant);
    if (available === null || typeof variant.availableForSale !== 'boolean' ||
        (variant.currentlyNotInStock != null && typeof variant.currentlyNotInStock !== 'boolean') ||
        (variant.quantityAvailable != null && !Number.isSafeInteger(variant.quantityAvailable)) ||
        (storeLimit !== null && !Number.isSafeInteger(storeLimit))) return blockedQuote(id, 'CHECK_FAILED');
    const maxQuantity = Math.min(available, storeLimit ?? available);
    if (maxQuantity === 0) return { ...blockedQuote(id, 'SOLD_OUT'), amount };
    return quantity > maxQuantity
      ? { id, amount, maxQuantity, quantityExceeded: true, reason: 'QUANTITY_LIMIT' }
      : { id, amount, maxQuantity };
  };
}

export function quoteBagItem(id: string, quantity: number, variant: BagVariant | null, row: MarketPriceRow | null | undefined) {
  return productQuoter(row)(id, quantity, variant);
}
