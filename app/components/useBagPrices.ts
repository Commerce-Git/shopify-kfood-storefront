'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { BagDestinationError, fetchBagPrices, type BagQuote } from '@/lib/cart/market-prices';
import type { CartItem } from '@/lib/shopify/types';

export function useBagPrices(country: string, items: CartItem[], drawerOpen: boolean, load: () => CartItem[], save: (items: CartItem[]) => void) {
  const pathname = usePathname();
  const [revision, refresh] = useState(0);
  const ids = JSON.stringify(items.map(i => i.variantId));
  const visible = drawerOpen || pathname === '/cart';
  // Quantity edits use the last verified limits locally. A fresh check always runs before checkout.
  const key = useMemo(() => visible && country && ids !== '[]'
    ? { country, ids, revision, pathname, drawerOpen } : null, [visible, country, ids, revision, pathname, drawerOpen]);
  const [result, setResult] = useState<{ key: typeof key; quotes: BagQuote[]; error?: string; reload?: boolean }>({ key: null, quotes: [] });
  const [changes, setChanges] = useState<Record<string, string>>({});
  const latestRequest = useRef(0);
  // Background refresh and the last check before checkout use the same verified quotes.
  const confirm = useCallback((signal: AbortSignal, expected?: CartItem[]) => {
    if (!key) return Promise.resolve(false);
    const request = ++latestRequest.current;
    const snapshot = expected ?? load();
    const requestedIds = snapshot.map(item => item.variantId);
    if (JSON.stringify(requestedIds) !== key.ids) return Promise.resolve(false);
    return fetchBagPrices(key.country, requestedIds, signal, snapshot.map(item => item.quantity)).then(quotes => {
      if (signal.aborted || request !== latestRequest.current) return false;
      const current = load();
      if (JSON.stringify(current.map(item => item.variantId)) !== key.ids) return false;
      const notices: Record<string, string> = {};
      const updated = current.map((item, index) => {
        const quote = quotes[index];
        const stockLimit = quote.maxQuantity ?? item.stockLimit;
        if (quote.issue || !quote.amount || Number(item.price) === Number(quote.amount)) {
          return stockLimit === item.stockLimit ? item : { ...item, stockLimit };
        }
        notices[item.variantId] = 'Price updated from $' + Number(item.price).toFixed(2) + ' to $' + Number(quote.amount).toFixed(2) + '.';
        return { ...item, price: quote.amount, stockLimit };
      });
      const changed = Object.keys(notices).length > 0;
      if (updated.some((item, index) => item !== current[index])) save(updated);
      if (changed) setChanges(previous => ({ ...previous, ...notices }));
      setResult({ key, quotes });
      return !changed && quotes.every((q, i) => q.amount && !q.issue && !q.quantityExceeded &&
        q.maxQuantity != null && current[i].quantity <= q.maxQuantity) && (!expected || (expected.length === current.length &&
        expected.every((item, index) => item.variantId === current[index].variantId &&
          item.quantity === current[index].quantity && Number(item.price) === Number(current[index].price))));
    }).catch(error => {
      if (request === latestRequest.current && (!signal.aborted || signal.reason?.name === 'TimeoutError')) {
        setResult(error instanceof BagDestinationError
          ? { key, quotes: [], error: error.message, reload: true }
          : { key, quotes: [], error: 'Couldn’t confirm prices and availability. Please try again.' });
      }
      return false;
    });
  }, [key, load, save]);

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    void confirm(AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]));
    return () => { controller.abort(); latestRequest.current++; };
  }, [confirm, key]);
  useEffect(() => {
    if (!visible) return;
    const resume = () => refresh(v => v + 1);
    // A normal page load already checks the bag on mount. A page restored from
    // the browser's back/forward cache keeps its mounted components.
    const onPageShow = (event: PageTransitionEvent) => { if (event.persisted) resume(); };
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('focus', resume);
    return () => { window.removeEventListener('pageshow', onPageShow); window.removeEventListener('focus', resume); };
  }, [visible]);
  const checking = !!key && result.key !== key;
  const issues: Record<string, string> = {};
  const corrections: Record<string, number> = {};
  if (key && !checking && !result.error) {
    for (const [i, item] of items.entries()) {
      const quote = result.quotes[i];
      if (quote?.issue || quote?.id !== item.variantId || quote.maxQuantity == null) {
        issues[item.variantId] = quote?.issue || 'Availability could not be confirmed.';
      } else if (item.quantity > quote.maxQuantity) {
        issues[item.variantId] = 'Only ' + quote.maxQuantity + ' available.';
        corrections[item.variantId] = quote.maxQuantity;
      }
    }
  }
  return { checking, issues, corrections, changes, confirm, error: key && !checking ? result.error : '',
    reload: !!key && !checking && result.reload,
    ready: !!key && !checking && !result.error && !Object.keys(issues).length,
    retry: () => refresh(v => v + 1) };
}
