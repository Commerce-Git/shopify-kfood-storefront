"use client";

import { useState, useEffect } from "react";
import type { CartItem } from "@/lib/shopify/types";
import { companionQuery, createCompanionLoader, type CompanionProduct, type Recommendations } from "@/lib/cart/companions";

import { useMarket } from "@/app/components/MarketProvider";

interface UseCartUpsellsProps {
  items: CartItem[];
  addToCart: (item: CartItem, open: boolean) => Promise<boolean>;
}

const loadCompanions = createCompanionLoader(fetch);

export function useCartUpsells({ items, addToCart }: UseCartUpsellsProps) {
  const { country } = useMarket();
  const query = companionQuery(country, items);
  const [result, setResult] = useState<{ query: string; data: Recommendations | null }>();
  const [addedUpsellId, setAddedUpsellId] = useState<string | null>(null);

  useEffect(() => {
    if (!query) return;
    let active = true;
    function refresh() {
      if (document.hidden) return;
      loadCompanions(query).then(
        data => { if (active) setResult({ query, data }); },
        () => { if (active) setResult({ query, data: null }); },
      );
    }
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [query]);

  const handleAddUpsell = async (upsell: CompanionProduct) => {
    const added = await addToCart({
      variantId: upsell.variantId,
      productHandle: upsell.productHandle,
      title: upsell.title,
      variantTitle: upsell.variantTitle,
      price: upsell.price,
      quantity: 1,
      image: upsell.image,
    }, false);
    if (!added) return;
    setAddedUpsellId(upsell.variantId);

    setTimeout(() => {
      setAddedUpsellId(null);
    }, 800);
  };

  const current = result?.query === query ? result.data : null;
  return {
    companions: current?.companions ?? [],
    artistsToFollow: current?.artistsToFollow ?? [],
    isLoading: Boolean(query && result?.query !== query),
    addedUpsellId,
    handleAddUpsell,
  };
}
