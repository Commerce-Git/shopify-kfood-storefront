'use client';

import Link from 'next/link';
import { saleMessage } from '@/lib/cart/market-prices';
import { useCart } from './CartProvider';
import { RetryMarket } from './MarketUnavailable';
import ProductLink from './ProductLink';

/** These items were never added. They must not block checkout of the rest of the bag. */
export default function BagAdditionNotice() {
  const { actions, setIsCartOpen } = useCart();
  const { notice, checking } = actions;
  if (!notice) return null;
  const { skipped, added, error, reload, replaceId } = notice;
  const title = replaceId ? 'Your original option was kept.'
    : added ? `Added ${added} of ${added + skipped.length} items to your bag.`
    : 'No items added.';
  const linkClass = 'inline-flex min-h-11 items-center text-left font-semibold underline underline-offset-4';
  return (
    <section aria-label="Bag update" className="my-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-950">
      <div className="flex items-center justify-between gap-2">
        <h3 role="status" className="font-semibold">{title}</h3>
        <button type="button" className="min-h-11 min-w-11 text-lg" aria-label="Dismiss bag update"
          onClick={actions.dismiss}>×</button>
      </div>
      {error && <p role="alert" className="pb-2">{error}</p>}
      {reload && <RetryMarket />}
      <ul className="divide-y divide-amber-200">
        {skipped.map((line, index) => {
          const { item, reason, remaining, limit } = line;
          const retry = reason === 'PRICE_PENDING' || reason === 'CHECK_FAILED';
          return (
            <li key={item.variantId || index} className="pt-2 wrap-anywhere">
              <p className="font-medium">{item.title}
                {item.variantTitle && item.variantTitle !== 'Default Title' && ' · ' + item.variantTitle}
              </p>
              {!error && <p>{reason === 'QUANTITY_LIMIT'
                ? remaining === 0 ? `Your bag already contains the maximum available (${limit}).`
                  : `Only ${limit} available.`
                : saleMessage[reason]}</p>}
              {!reload && !replaceId && (retry || !!remaining) ? (
                <button type="button" disabled={checking} className={linkClass} onClick={() => actions.retry(line)}>
                  {remaining ? `Add ${remaining} to bag` : 'Check again'}
                </button>
              ) : !reload && reason === 'SOLD_OUT' && item.productHandle ? (
                <ProductLink className={linkClass} handle={item.productHandle} onClick={() => setIsCartOpen(false)}>
                  See other options
                </ProductLink>
              ) : !reload && (reason === 'UNAVAILABLE' || reason === 'SOLD_OUT') ? (
                <Link href="/collections" className={linkClass} onClick={() => setIsCartOpen(false)}>Browse products</Link>
              ) : <div className="h-2" />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
