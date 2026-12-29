"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/app/components/AuthProvider";
import { COUPONS_ENABLED } from "@/lib/coupon-config";
import type { Coupon } from "@/lib/types/coupon";

/** Only keep results for the signed-in account. A paused feature makes no request. */
export function useMyCoupons() {
  const { user, isLoading } = useAuth();
  const owner = COUPONS_ENABLED && !isLoading && user?.email ? `${user.id}:${user.email}` : "";
  const [result, setResult] = useState<{ owner: string; coupons: Coupon[] } | null>(null);

  useEffect(() => {
    if (!owner) return;
    const controller = new AbortController();
    fetch("/api/my-coupons", { signal: controller.signal, cache: "no-store" })
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (!controller.signal.aborted) setResult({ owner, coupons: data?.coupons ?? [] });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ owner, coupons: [] });
      });
    return () => controller.abort();
  }, [owner]);

  return {
    owner,
    coupons: owner && result?.owner === owner ? result.coupons : [],
    loading: !!owner && result?.owner !== owner,
  };
}
