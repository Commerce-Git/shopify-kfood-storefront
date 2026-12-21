"use client";

import { useState, useRef, useEffect } from "react";
import { storefrontFetch } from "@/lib/shopify/storefront";
import { useMarket } from "../../components/MarketProvider";
import { CREATE_CART } from "@/lib/shopify/queries";
import type { CartItem } from "@/lib/shopify/types";
import { isStoreLive } from "@/lib/constants";

import { checkoutDestination, checkoutErrorMessage, CartChangedError, type CheckoutResponse } from "@/lib/cart/checkout";

interface UseCartCheckoutProps {
  items: CartItem[];
  appliedCoupon: string | null;
  confirmPrices: (signal: AbortSignal, expected: CartItem[]) => Promise<boolean>;
  refreshPrices: () => void;
  backupToStorageOnly: (expected: CartItem[]) => void;
}

export function useCartCheckout({
  items,
  appliedCoupon,
  backupToStorageOnly, confirmPrices, refreshPrices,
}: UseCartCheckoutProps) {
  const { country } = useMarket();
  const inFlight = useRef<AbortController | null>(null);
  const [loading, setLoading] = useState(false);
  const [isRedirecting, setIsRedirecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const resume = () => { inFlight.current?.abort(); inFlight.current = null; setLoading(false); setIsRedirecting(false); };
    window.addEventListener('pageshow', resume);
    return () => { inFlight.current?.abort(); window.removeEventListener('pageshow', resume); };
  }, [country]);

  const handleCheckout = async () => {
    if (!country || !isStoreLive() || items.length === 0 || inFlight.current) return;
    const request = new AbortController();
    inFlight.current = request;
    let redirected = false;

    setLoading(true);
    setError(null);

    try {
      // The bag shows the specific price, quantity or availability notice and how to recover.
      if (!await confirmPrices(AbortSignal.any([request.signal, AbortSignal.timeout(15000)]), items)) return;
      const lines = items.map((item) => ({
        merchandiseId: item.variantId,
        quantity: item.quantity,
      }));

      const data = await storefrontFetch<CheckoutResponse>(CREATE_CART, {
        lines, country,
        discountCodes: appliedCoupon ? [appliedCoupon] : undefined,
      }, { cache: "no-store", signal: AbortSignal.any([request.signal, AbortSignal.timeout(20000)]) });

      if (request.signal.aborted) return;
      const destination = checkoutDestination(data, items, appliedCoupon);
      backupToStorageOnly(items);
      setIsRedirecting(true);

      window.location.assign(destination);
      redirected = true;
    } catch (err) {
      if (request.signal.aborted) return;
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
    setError,
    handleCheckout,
  };
}
