import { stockLimitForVariant } from './items.ts';
import type { BagQuote } from './market-prices.ts';
import type { ShopifyProductVariant } from '../shopify/types.ts';

export type BagVariant = Pick<ShopifyProductVariant,
  'id' | 'sku' | 'availableForSale' | 'quantityAvailable' | 'currentlyNotInStock' | 'price'
> & { product: { id: string } };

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

export type MarketPriceRow = {
  master_products: Product;
  shopify_sync: {
    productId?: string;
    variants?: { variantId: string; amount: number | null }[];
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

function balance(product: Product, remote: BagVariant): number | null {
  const options = readVariants(product.options);
  if (!options) return null;
  // Match the admin's sales_stock_map. Even a single remaining option uses
  // stock_quantity and the empty checkpoint key. Never use shopify_stock.
  const multi = options.length > 1;
  const units: Option[] = options.length ? options : [{}];
  const skuOf = (v: Option) => v.sku?.trim() || (multi ? '' : product.sku?.trim() || '');
  const checkpointId = (v: Option) => product.sales_sync?.[multi ? skuOf(v) : '']?.variant;
  const sku = remote.sku?.trim();
  // A matching SKU may fill a missing link, but never override a conflicting ID.
  const matches = units.filter(v => v.shopify_variant_id === remote.id || checkpointId(v) === remote.id ||
    (sku && skuOf(v) === sku));
  if (matches.length !== 1) return null;
  const option = matches[0];
  const key = skuOf(option);
  if (multi && (!key || units.some(v => v !== option && skuOf(v) === key))) return null;
  if ([option.shopify_variant_id, checkpointId(option)].some(id => id && id !== remote.id)) return null;
  const added = product.option_sync?.added;
  if (added?.length && (!key || added.includes(key))) return 0;

  const raw = multi ? option.stock : product.stock_quantity;
  const quantity = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw;
  return typeof quantity === 'number' && Number.isSafeInteger(quantity) && quantity >= 0 ? quantity : null;
}

export function quoteBagItem(id: string, quantity: number, variant: BagVariant | null,
  row: MarketPriceRow | null | undefined): BagQuote {
  const unavailable = { id, issue: 'Unavailable for this destination.', maxQuantity: 0 };
  const unconfirmed = { id, issue: 'Price is being confirmed for this destination.' };
  if (variant?.id !== id || variant.availableForSale !== true) return unavailable;
  const storeLimit = stockLimitForVariant(variant);
  if (storeLimit === 0 || (storeLimit !== null && !Number.isSafeInteger(storeLimit))) return unavailable;
  if (!row) return unconfirmed;
  const { master_products: product, shopify_sync: receipt } = row;
  if (product.net_weight_sales_hold !== false) return unavailable;
  if (product.shopify_product_id !== variant.product.id || receipt?.productId !== variant.product.id) return unconfirmed;
  const fixed = receipt.variants?.filter(v => v.variantId === id);
  const { amount, currencyCode } = variant.price;
  if (fixed?.length !== 1 || currencyCode !== 'USD' || !Number.isFinite(Number(amount)) ||
      Number(amount) <= 0 || Number(amount) !== Number(fixed[0].amount)) return unconfirmed;
  const available = balance(product, variant);
  if (available === null) return { id, issue: 'We couldn’t confirm availability. Please try again.' };
  const maxQuantity = Math.min(available, storeLimit ?? available);
  if (maxQuantity === 0) return { id, issue: 'Sold out.', maxQuantity };
  return quantity > maxQuantity
    ? { id, amount, maxQuantity, quantityExceeded: true }
    : { id, amount, maxQuantity };
}
