import { NextResponse } from 'next/server';
import { requestMarket } from '@/lib/markets/request';
import { getProductQuoters } from '@/lib/cart/sale-rows';
import { storefrontFetch } from '@/lib/shopify/storefront';
import { productQuoter, type BagVariant } from '@/lib/cart/availability';
import { marketUnavailable } from '@/lib/markets/registry';
import { SHOPIFY_LINE_LIMIT } from '@/lib/cart/market-prices';

const query = `query BagPrices($ids: [ID!]!, $country: CountryCode!) @inContext(country: $country) {
  nodes(ids: $ids) { ... on ProductVariant {
    id sku availableForSale quantityAvailable currentlyNotInStock product { id handle } price { amount currencyCode }
  } }
}`;

export async function POST(request: Request) {
  const input = await request.json().catch(() => null);
  const ids: unknown = input?.ids;
  const quantities: unknown = input?.quantities;
  if (!Array.isArray(ids) || !ids.length || ids.length > SHOPIFY_LINE_LIMIT || new Set(ids).size !== ids.length ||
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
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(12_000)]);
    const { nodes } = await storefrontFetch<{ nodes: (BagVariant | null)[] }>(query, { ids, country }, { cache: 'no-store', signal });
    if (nodes.length !== ids.length || nodes.some((v, i) => v && v.id !== ids[i])) throw Error('Incomplete Shopify response');
    const quoters = await getProductQuoters(country, nodes.flatMap(v => v?.product ? [v.product.id] : []), signal);
    const missing = productQuoter(null);
    const prices = ids.map((id, index) => {
      const v = nodes[index];
      const quote = (v && quoters.get(v.product.id)) || missing;
      const result = quote(id, quantities?.[index] ?? 1, v);
      return v?.product.handle ? { ...result, productHandle: v.product.handle } : result;
    });
    return NextResponse.json({ country, prices }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return NextResponse.json({ error: 'Couldn’t confirm prices and availability. Please try again.' },
      { status: 503, headers: { 'Cache-Control': 'private, no-store' } });
  }
}
