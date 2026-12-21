'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { BagQuote } from '@/lib/cart/market-prices';

export function blockedLabel(quote?: BagQuote) {
  if (quote?.reason === 'PRICE_PENDING') return 'Confirming price';
  if (quote?.reason === 'CHECK_FAILED') return 'Check availability';
  if (quote?.reason === 'SOLD_OUT') return 'Sold Out';
  return 'Unavailable';
}

export function SaleStatus({ quote }: { quote: BagQuote }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const retry = quote.reason === 'PRICE_PENDING' || quote.reason === 'CHECK_FAILED';
  if (quote.issue) return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 text-sm text-stone-700">
      <span>{quote.issue}</span>
      {retry && <button type="button" disabled={pending} onClick={() => startTransition(() => router.refresh())}
        className="min-h-11 font-semibold underline underline-offset-4">{pending ? 'Checking…' : 'Check again'}</button>}
    </div>
  );
  const few = quote.maxQuantity != null && quote.maxQuantity <= 5;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${few
      ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {few ? quote.maxQuantity + ' available to order' : 'Available to order'}
    </span>
  );
}
