import { unstable_cache } from 'next/cache';
import { supabaseAdmin } from '@/lib/supabase/admin';

export async function loadActiveCountries(): Promise<string[]> {
  const { data, error } = await supabaseAdmin.from('pricing_markets')
    .select('country').eq('status', 'active').order('sort_order')
    .abortSignal(AbortSignal.timeout(4000)).retry(false);
  if (error || !data?.length || data.some(row => !/^[A-Z]{2}$/.test(row.country))) {
    throw new Error('Could not load shipping destinations.');
  }
  return data.map(row => row.country);
}

// A stale cache hit resolves before Next finishes its background refresh.
let refreshing: Promise<string[]> | undefined;
const cachedCountries = unstable_cache(() => {
  refreshing ??= loadActiveCountries().finally(() => { refreshing = undefined; });
  return refreshing;
}, ['active-shipping-destinations'], { revalidate: 60 });

// Coalesce concurrent cache misses. Only the public list is shared across requests.
let pending: Promise<string[] | null> | undefined;
export function activeCountries(): Promise<string[] | null> {
  pending ??= cachedCountries().catch(() => null).finally(() => { pending = undefined; });
  return pending;
}

export const unavailableHeaders = { 'Cache-Control': 'private, no-store', 'Retry-After': '60' };

export function marketUnavailable() {
  return Response.json({ error: 'Shipping destinations are temporarily unavailable.', code: 'MARKET_UNAVAILABLE' },
    { status: 503, headers: unavailableHeaders });
}
