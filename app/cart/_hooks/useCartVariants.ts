"use client";

import { useEffect, useState } from "react";
import { getCartOptions } from "@/lib/shopify/api";
import type { CartItem, ProductVariantOption } from "@/lib/shopify/types";

type Options = ReadonlyMap<string, ProductVariantOption[]>;
const empty: Options = new Map();
const BATCH_SIZE = 4;

// Keep only picker data for this cart visit and destination. Replacing an option
// still checks fresh prices and availability before changing the bag.
export function useCartVariants(items: CartItem[], country: string): Options {
  const [loaded, setLoaded] = useState({ country, options: empty });
  const options = loaded.country === country ? loaded.options : empty;
  const missing = new Set(items
    .filter(item => item.variantTitle && item.variantTitle !== "Default Title" && !options.has(item.productHandle))
    .map(item => item.productHandle));
  const batch = JSON.stringify([...missing].sort().slice(0, BATCH_SIZE));

  useEffect(() => {
    if (!country || batch === "[]") return;
    const handles: string[] = JSON.parse(batch);
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
    void Promise.all(handles.map(async handle => {
      // If options cannot be loaded, keep the buyer's existing option label.
      const variants = await getCartOptions(handle, country, signal).catch(() => []);
      return [handle, variants] as const;
    })).then(entries => {
      if (controller.signal.aborted) return;
      setLoaded(previous => {
        const next = new Map(previous.country === country ? previous.options : empty);
        for (const [handle, variants] of entries) next.set(handle, variants);
        return { country, options: next };
      });
    });
    return () => controller.abort();
  }, [batch, country]);

  return options;
}
