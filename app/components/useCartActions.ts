'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { checkAdditions, type BagNotice, type RequestedItem, type SkippedItem } from '@/lib/cart/additions';
import { mergeCartItems, sameCartSelection } from '@/lib/cart/items';
import { useAuth } from './AuthProvider';
import { BagDestinationError } from '@/lib/cart/market-prices';
import type { useBagPrices } from './useBagPrices';
import type { CartItem } from '@/lib/shopify/types';

type Action = { open?: boolean; replaceId?: string; retry?: SkippedItem };

export function useCartActions(country: string, load: () => CartItem[], save: (items: CartItem[]) => void,
  openBag: (open: boolean) => void, adopt: ReturnType<typeof useBagPrices>['adopt']) {
  const [notice, setNotice] = useState<BagNotice | null>(null);
  const [checking, setChecking] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const { user } = useAuth();
  const scope = country + '/' + (user?.id ?? '');
  const [noticeScope, setNoticeScope] = useState(scope);
  if (scope !== noticeScope) {
    setNoticeScope(scope);
    setNotice(null);
  }
  useEffect(() => () => { pending.current?.abort(); }, [scope]);

  const submit = useCallback(async (incoming: RequestedItem[], { open = true, replaceId, retry }: Action = {}) => {
    if (pending.current || !incoming.length) return false;
    const request = new AbortController();
    pending.current = request;
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]);
    setChecking(true);
    const before = load();
    try {
      if (!country) throw new BagDestinationError('We couldn’t load shipping destinations.');
      const { accepted, verified, skipped, previousPrices } = await checkAdditions(country, before, incoming, signal);
      if (request.signal.aborted) return false;
      signal.throwIfAborted();
      const current = load();
      if (!sameCartSelection(current, before) ||
          (replaceId && !current.some(item => item.variantId === replaceId && item.quantity === incoming[0].quantity))) {
        setNotice({ added: 0, skipped: [], error: 'Your bag changed. Review it and try again.' });
        if (!replaceId) openBag(true);
        return false;
      }
      if (accepted.length) {
        const previous = replaceId ? current.filter(item => item.variantId !== replaceId) : current;
        const next = mergeCartItems(previous, accepted);
        save(next);
        adopt(next, verified, previousPrices);
      } else if (verified.length) {
        adopt(current, verified);
      }
      setNotice(previous => {
        const others = retry && previous ? previous.skipped.filter(line => line !== retry) : [];
        if (!skipped.length && !others.length) return null;
        return { added: (retry ? previous?.added ?? 0 : 0) + accepted.length, skipped: [...others, ...skipped], replaceId };
      });
      if (open || (!accepted.length && !replaceId && !retry)) openBag(true);
      return accepted.length > 0;
    } catch (error) {
      if (request.signal.aborted) return false;
      const reload = error instanceof BagDestinationError;
      setNotice(previous => {
        // A failed retry applies to that line only. Keep the other reasons and
        // the quantity the buyer just selected, even if the original order was larger.
        if (retry && previous && !reload) {
          return {
            added: previous.added,
            skipped: previous.skipped.map(line => line === retry
              ? { item: incoming[0], reason: 'CHECK_FAILED' } : line),
          };
        }
        return {
          added: retry ? previous?.added ?? 0 : 0, replaceId, reload,
          skipped: retry && previous ? previous.skipped : incoming.map(item => ({ item, reason: 'CHECK_FAILED' })),
          error: reload ? error.message : 'We couldn’t update your bag. Please try again.',
        };
      });
      if (!replaceId && !retry) openBag(true);
      return false;
    } finally {
      pending.current = null;
      setChecking(false);
    }
  }, [country, load, save, openBag, adopt]);

  return {
    checking, notice,
    dismiss: () => setNotice(null),
    addToCart: (item: RequestedItem, open = true) => submit([item], { open }),
    addBundleToCart: (items: RequestedItem[], open = true) => submit(items, { open }),
    replace: (item: CartItem, next: RequestedItem) => {
      if (item.variantId !== next.variantId) void submit([next], { replaceId: item.variantId, open: false });
    },
    retry: (line: SkippedItem) => {
      const item = { ...line.item, quantity: line.remaining ?? line.item.quantity };
      void submit([item], { retry: line, open: false });
    },
  };
}
