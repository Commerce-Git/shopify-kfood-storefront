import 'server-only';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { blockedQuote, productQuoter, type MarketPriceRow } from './availability';
import type { BagQuote } from './market-prices';
import type { ShopifyProduct } from '../shopify/types';

// The navigation cache never authorizes a purchase. This join rechecks the
// destination and the local sale guards together with current stock and price.
function saleRows(country: string, signal: AbortSignal) {
  return supabaseAdmin.from('product_market_prices')
    .select(`shopify_sync,pricing_markets!inner(status),
      master_products!inner(shopify_product_id,sku,stock_quantity,net_weight_sales_hold,options,sales_sync,option_sync)`)
    .eq('country', country).eq('pricing_markets.status', 'active')
    .eq('master_products.status', 'registered')
    .is('master_products.artist_deleted_at', null).is('master_products.artist_deletion_requested_at', null)
    // Interactive requests have an explicit retry button. Avoid SDK backoff on a 503.
    .abortSignal(signal).retry(false);
}

export async function getProductQuoters(country: string, productIds: string[], signal: AbortSignal) {
  const quoters = new Map<string, ReturnType<typeof productQuoter>>();
  const ids = [...new Set(productIds)];
  // Bound the length of PostgREST URLs even with long Shopify IDs.
  for (let i = 0; i < ids.length; i += 40) {
    const { data, error } = await saleRows(country, signal)
      .in('master_products.shopify_product_id', ids.slice(i, i + 40)).returns<MarketPriceRow[]>();
    if (error) throw error;
    for (const row of data) {
      const id = row.master_products.shopify_product_id;
      quoters.set(id, productQuoter(quoters.has(id) ? null : row));
    }
  }
  return quoters;
}

// Both current UUID handles and older bs-UUID handles allow the DB and
// Shopify reads to start together. Always verify the returned Shopify ID.
const uuidHandle = /^(?:bs-)?([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/i;

export async function productWithQuotes(handle: string, country: string, request: Promise<ShopifyProduct | null>) {
  const localId = uuidHandle.exec(handle)?.[1];
  const read = async () => {
    if (localId) {
      const { data, error } = await saleRows(country, AbortSignal.timeout(5000))
        .eq('product_id', localId).returns<MarketPriceRow[]>();
      if (error) throw error;
      return productQuoter(data.length === 1 ? data[0] : null);
    }
    const product = await request;
    if (!product) return;
    const quoters = await getProductQuoters(country, [product.id], AbortSignal.timeout(5000));
    return quoters.get(product.id) ?? productQuoter(null);
  };
  // Keep the public product accessible when only the sale check fails.
  const [product, quote] = await Promise.all([request, read().catch(() => undefined)]);
  if (!product) return null;
  const quotes: Record<string, BagQuote> = {};
  for (const { node } of product.variants.edges) {
    quotes[node.id] = quote
      ? quote(node.id, 1, { ...node, product: { id: product.id } })
      : blockedQuote(node.id, 'CHECK_FAILED');
  }
  return { product, quotes };
}
