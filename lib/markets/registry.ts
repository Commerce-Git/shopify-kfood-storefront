import { unstable_cache } from 'next/cache';
import { supabaseAdmin } from '@/lib/supabase/admin';

const cachedCountries = unstable_cache(async (): Promise<string[]> => {
  const { data, error } = await supabaseAdmin.from('pricing_markets')
    .select('country').eq('status', 'active').order('sort_order')
    .abortSignal(AbortSignal.timeout(4000));
  if (error || !data?.length || data.some(row => !/^[A-Z]{2}$/.test(row.country))) {
    throw new Error('Could not load shipping destinations.');
  }
  return data.map(row => row.country);
}, ['active-shipping-destinations'], { revalidate: 60 });

// A failed refresh must not replace a successful country list in the Next data cache.
export async function activeCountries(): Promise<string[] | null> {
  try {
    return await cachedCountries();
  } catch {
    return null;
  }
}

export const unavailableHeaders = { 'Cache-Control': 'private, no-store', 'Retry-After': '60' };

export function marketUnavailable() {
  return Response.json({ error: 'Shipping destinations are temporarily unavailable.', code: 'MARKET_UNAVAILABLE' },
    { status: 503, headers: unavailableHeaders });
}
