import { NextResponse } from 'next/server';
import { requestMarket } from '@/lib/markets/request';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { storefrontFetch } from '@/lib/shopify/storefront';
import { quoteBagItem, type BagVariant, type MarketPriceRow } from '@/lib/cart/availability';
import { marketUnavailable } from '@/lib/markets/registry';

const query = `query BagPrices($ids: [ID!]!, $country: CountryCode!) @inContext(country: $country) {
  nodes(ids: $ids) { ... on ProductVariant {
    id sku availableForSale quantityAvailable currentlyNotInStock product { id } price { amount currencyCode }
  } }
}`;

export async function POST(request: Request) {
  const input = await request.json().catch(() => null);
  const ids: unknown = input?.ids;
  const quantities: unknown = input?.quantities;
  if (!Array.isArray(ids) || !ids.length || ids.length > 250 || new Set(ids).size !== ids.length ||
      !ids.every(id => typeof id === 'string' && /^gid:\/\/shopify\/ProductVariant\/\d+$/.test(id)) ||
      (quantities !== undefined && (!Array.isArray(quantities) || quantities.length !== ids.length ||
        !quantities.every(q => Number.isSafeInteger(q) && q > 0)))) {
    return NextResponse.json({ error: 'Invalid bag items.' }, { status: 400 });
  }
  try {
    const market = await requestMarket();
    if (!market) return marketUnavailable();
    const { country } = market;
    if (country !== input.country) return NextResponse.json({ error: 'Shipping destination changed. Reload your bag.' }, { status: 409 });
    const { nodes } = await storefrontFetch<{ nodes: (BagVariant | null)[] }>(query, { ids, country }, { cache: 'no-store', signal: request.signal });
    const products = [...new Set(nodes.flatMap(v => v?.product ? [v.product.id] : []))];
    const confirmed = new Map<string, MarketPriceRow | null>();
    // Read the sale guard, current balances and last observed fixed prices together.
    // Recheck the market here even when the navigation's destination list is cached.
    for (let i = 0; i < products.length; i += 40) {
      const { data, error } = await supabaseAdmin.from('product_market_prices')
        .select(`shopify_sync,pricing_markets!inner(status),
          master_products!inner(shopify_product_id,sku,stock_quantity,net_weight_sales_hold,options,sales_sync,option_sync)`)
        .eq('country', country).eq('pricing_markets.status', 'active')
        .eq('master_products.status', 'registered')
        .is('master_products.artist_deleted_at', null).is('master_products.artist_deletion_requested_at', null)
        .in('master_products.shopify_product_id', products.slice(i, i + 40))
        .abortSignal(request.signal).returns<MarketPriceRow[]>();
      if (error) throw error;
      for (const row of data) {
        const productId = row.master_products.shopify_product_id;
        confirmed.set(productId, confirmed.has(productId) ? null : row);
      }
    }
    const prices = ids.map((id, index) => {
      const v = nodes[index];
      return quoteBagItem(id, quantities?.[index] ?? 1, v, v && confirmed.get(v.product.id));
    });
    return NextResponse.json({ country, prices }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return NextResponse.json({ error: 'Couldn’t confirm prices and availability. Please try again.' },
      { status: 503, headers: { 'Cache-Control': 'private, no-store' } });
  }
}
