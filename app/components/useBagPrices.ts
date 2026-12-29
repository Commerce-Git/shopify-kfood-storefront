'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { BagDestinationError, fetchBagPrices, canBuy, type BagQuote } from '@/lib/cart/market-prices';
import type { CartItem } from '@/lib/shopify/types';
import { sameCartSelection } from '@/lib/cart/items';
import { formatUsd, usdCents } from '@/lib/cart/money';

const priceUpdate = (from: string, to: string) =>
  'Price updated from ' + formatUsd(usdCents(from)) + ' to ' + formatUsd(usdCents(to)) + '.';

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
  const requests = useRef({ latest: 0 });
  // An add and its immediate drawer refresh are one operation. Reuse only
  // those fresh lines once. Checkout always obtains a new quote for every line.
  const handoff = useRef<{ country: string; snapshot: string; quotes: BagQuote[]; until: number } | null>(null);
  const adopt = useCallback((next: CartItem[], quotes: BagQuote[], previousPrices: Record<string, string> = {}) => {
    requests.current.latest++;
    setChanges(previous => {
      const messages = { ...previous };
      for (const quote of quotes) {
        const old = previousPrices[quote.id];
        if (old && quote.amount) messages[quote.id] = priceUpdate(old, quote.amount);
        else delete messages[quote.id];
      }
      return messages;
    });
    handoff.current = { country, snapshot: JSON.stringify(next), quotes, until: Date.now() + 5000 };
    refresh(v => v + 1);
  }, [country]);
  // Background refresh and the last check before checkout use the same verified quotes.
  const confirm = useCallback((signal: AbortSignal, expected?: CartItem[]) => {
    if (!key) return Promise.resolve(false);
    const request = ++requests.current.latest;
    const snapshot = expected ?? load();
    const requestedIds = snapshot.map(item => item.variantId);
    if (JSON.stringify(requestedIds) !== key.ids) return Promise.resolve(false);
    const fresh = handoff.current;
    handoff.current = null;
    const reuse = !expected && fresh?.country === key.country && fresh.until > Date.now() &&
      fresh.snapshot === JSON.stringify(snapshot) ? fresh.quotes : [];
    const byId = new Map(reuse.map(q => [q.id, q]));
    const missing = snapshot.filter(item => !byId.has(item.variantId));
    return fetchBagPrices(key.country, missing.map(item => item.variantId), signal, missing.map(item => item.quantity)).then(checked => {
      for (const q of checked) byId.set(q.id, q);
      const quotes = requestedIds.map(id => byId.get(id)!);
      if (signal.aborted || request !== requests.current.latest) return false;
      const current = load();
      if (JSON.stringify(current.map(item => item.variantId)) !== key.ids) return false;
      const notices: Record<string, string> = {};
      const updated = current.map((item, index) => {
        const quote = quotes[index];
        const stockLimit = quote.maxQuantity ?? item.stockLimit;
        if (quote.issue || !quote.amount || usdCents(item.price) === usdCents(quote.amount)) {
          return stockLimit === item.stockLimit ? item : { ...item, stockLimit };
        }
        notices[item.variantId] = priceUpdate(item.price, quote.amount);
        return { ...item, price: quote.amount, stockLimit };
      });
      const changed = Object.keys(notices).length > 0;
      if (updated.some((item, index) => item !== current[index])) save(updated);
      if (changed) setChanges(previous => ({ ...previous, ...notices }));
      setResult({ key, quotes });
      return !changed && quotes.every((q, i) => canBuy(q) &&
        q.maxQuantity != null && current[i].quantity <= q.maxQuantity) && (!expected || sameCartSelection(current, expected));
    }).catch(error => {
      if (request === requests.current.latest && (!signal.aborted || signal.reason?.name === 'TimeoutError')) {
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
    const tracker = requests.current;
    void confirm(AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]));
    return () => { controller.abort(); tracker.latest++; };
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
  // A focus refresh can change the key while cartCreate is in flight. A late
  // destination rejection still applies to the whole market, including that refresh.
  const reload = !!key && !!result.reload && result.key?.country === key.country;
  const checking = !!key && !reload && result.key !== key;
  const issues: Record<string, string> = {};
  const corrections: Record<string, number> = {};
  const priced = new Set<string>();
  if (key && !checking && !result.error) {
    for (const [i, item] of items.entries()) {
      const quote = result.quotes[i];
      if (quote?.id === item.variantId && !quote.issue && quote.amount && usdCents(quote.amount) === usdCents(item.price)) {
        priced.add(item.variantId);
      }
      if (quote?.issue || quote?.id !== item.variantId || quote.maxQuantity == null) {
        issues[item.variantId] = quote?.issue || 'Availability could not be confirmed.';
      } else if (!priced.has(item.variantId)) {
        issues[item.variantId] = 'The price changed. Please check again.';
      } else if (item.quantity > quote.maxQuantity) {
        issues[item.variantId] = 'Only ' + quote.maxQuantity + ' available.';
        corrections[item.variantId] = quote.maxQuantity;
      }
    }
  }
  return { checking, issues, corrections, changes, priced, confirm, adopt, error: key && !checking ? result.error : '',
    reload,
    ready: !!key && !checking && !result.error && !Object.keys(issues).length,
    rejectDestination: (error: BagDestinationError) => {
      requests.current.latest++;
      setResult({ key, quotes: [], error: error.message, reload: true });
    },
    retry: () => refresh(v => v + 1) };
}
