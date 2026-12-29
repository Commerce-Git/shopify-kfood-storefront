"use client";

import { useState, useRef, useEffect } from "react";
import { storefrontFetch } from "@/lib/shopify/storefront";
import { useMarket } from "../../components/MarketProvider";
import { cartCreateQuery } from "@/lib/shopify/queries";
import type { CartItem } from "@/lib/shopify/types";
import { isStoreLive } from "@/lib/constants";

import { COUPONS_ENABLED } from "@/lib/coupon-config";
import { notifyStorageChanged } from "@/lib/hooks/useStoredValue";
import { redirectWithBackup } from "@/lib/cart/backup";
import { BagDestinationError } from "@/lib/cart/market-prices";
import {
  CartChangedError, checkoutDestination, checkoutErrorMessage, confirmCheckoutCountry,
  withCheckoutLock, type CheckoutResponse,
} from "@/lib/cart/checkout";

interface UseCartCheckoutProps {
  items: CartItem[];
  appliedCoupon: string | null;
  confirmPrices: (signal: AbortSignal, expected: CartItem[]) => Promise<boolean>;
  refreshPrices: () => void;
  rejectDestination: (error: BagDestinationError) => void;
  checkoutProblem: string | null;
}

export function useCartCheckout({
  items,
  appliedCoupon,
  confirmPrices, refreshPrices, rejectDestination, checkoutProblem,
}: UseCartCheckoutProps) {
  const { country } = useMarket();
  const inFlight = useRef<AbortController | null>(null);
  const [loading, setLoading] = useState(false);
  const [isRedirecting, setIsRedirecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const resume = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      inFlight.current?.abort();
      inFlight.current = null;
      setLoading(false);
      setIsRedirecting(false);
    };
    const cancel = () => inFlight.current?.abort();
    window.addEventListener("pageshow", resume);
    window.addEventListener("pagehide", cancel);
    return () => {
      cancel();
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("pagehide", cancel);
    };
  }, [country]);

  const handleCheckout = async () => {
    if (!country || checkoutProblem || !isStoreLive() || items.length === 0 || inFlight.current) return;
    const request = new AbortController();
    inFlight.current = request;
    let redirected = false;

    setLoading(true);
    setError(null);

    try {
      await withCheckoutLock(async () => {
        const signal = (ms: number) => AbortSignal.any([request.signal, AbortSignal.timeout(ms)]);
        request.signal.throwIfAborted();
        if (!await confirmPrices(signal(15_000), items)) return;
        request.signal.throwIfAborted();
        const coupon = COUPONS_ENABLED ? appliedCoupon : null;
        const lines = items.map(({ variantId, quantity }) => ({ merchandiseId: variantId, quantity }));
        const data = await storefrontFetch<CheckoutResponse>(cartCreateQuery(!!coupon), {
          lines, country, ...(coupon && { discountCodes: [coupon] }),
        }, { cache: "no-store", signal: signal(20_000) });

        request.signal.throwIfAborted();
        const destination = checkoutDestination(data, items, country, coupon);
        await confirmCheckoutCountry(country, signal(5_000));
        request.signal.throwIfAborted();
        redirectWithBackup(localStorage, items, () => window.location.assign(destination));
        redirected = true;
        setIsRedirecting(true);
        notifyStorageChanged();
      });
    } catch (err) {
      if (request.signal.aborted) return;
      if (err instanceof BagDestinationError) {
        rejectDestination(err);
        return;
      }
      if (err instanceof CartChangedError) refreshPrices();
      setError(checkoutErrorMessage(err));
      setIsRedirecting(false);
    } finally {
      if (!redirected && inFlight.current === request) { inFlight.current = null; setLoading(false); }
    }
  };

  return {
    loading,
    isRedirecting,
    error,
    handleCheckout,
  };
}
