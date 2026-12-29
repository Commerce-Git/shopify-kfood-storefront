import { unstable_cache } from 'next/cache';
import { supabaseAdmin } from '@/lib/supabase/admin';
import type { ReviewItem } from '@/lib/types/review';

// Only a successful public query may be cached. Pending review tokens, customer
// email and coupons never enter this cache.
const cachedReviews = unstable_cache(async () => {
  const { data, error } = await supabaseAdmin.from('reviews')
    .select('id, customer_name, rating, title, body, photo_urls, submitted_at')
    .not('rating', 'is', null)
    .eq('status', 'approved')
    .order('submitted_at', { ascending: false })
    .limit(50)
    .abortSignal(AbortSignal.timeout(5000)).retry(false);
  if (error || !data) throw new Error('Could not load approved reviews');
  const reviews: ReviewItem[] = data;
  const total = reviews.reduce((sum, review) => sum + review.rating, 0);
  return {
    reviews,
    averageRating: reviews.length ? Math.round(total * 10 / reviews.length) / 10 : 0,
    totalCount: reviews.length,
  };
}, ['approved-store-reviews', process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''], {
  revalidate: 300, tags: ['reviews'],
});

let pending: ReturnType<typeof cachedReviews> | undefined;
export function approvedReviews() {
  pending ??= cachedReviews().finally(() => { pending = undefined; });
  return pending;
}
