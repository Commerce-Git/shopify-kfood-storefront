"use client";

import { useCartActions } from "./useCartActions";
import { useBagPrices } from "./useBagPrices";
import { useMarket } from "./MarketProvider";
import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from "react";
import { useStoredValue, notifyStorageChanged } from "@/lib/hooks/useStoredValue";
import { parseCart, boundedQuantity } from "@/lib/cart/items";
import { BACKUP_STORAGE_KEY, CART_STORAGE_KEY, readBackup } from "@/lib/cart/backup";
import { cartSubtotalCents } from "@/lib/cart/money";
import type { CartItem } from "@/lib/shopify/types";

interface CartContextType {
  pricing: ReturnType<typeof useBagPrices>;
  items: CartItem[];
  itemCount: number;
  subtotalCents: number | null;
  actions: ReturnType<typeof useCartActions>;
  addToCart: ReturnType<typeof useCartActions>["addToCart"];
  addBundleToCart: ReturnType<typeof useCartActions>["addBundleToCart"];
  removeFromCart: (variantId: string) => void;
  updateQuantity: (variantId: string, quantity: number) => void;
  clearCart: () => void;
  isCartOpen: boolean;
  setIsCartOpen: (open: boolean) => void;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

function loadCart(): CartItem[] {
  if (typeof window === "undefined") return [];
  try { return parseCart(localStorage.getItem(CART_STORAGE_KEY)); } catch { return []; }
}

function saveCart(items: CartItem[]) {
  if (typeof window === "undefined") return;
  localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
  notifyStorageChanged();
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const storedCart = useStoredValue(CART_STORAGE_KEY);
  const items = useMemo(() => parseCart(storedCart), [storedCart]);
  const setItems = useCallback((update: React.SetStateAction<CartItem[]>) => {
    saveCart(typeof update === "function" ? update(loadCart()) : update);
  }, []);
  const [isCartOpen, setIsCartOpen] = useState(false);

  const { country } = useMarket();
  const pricing = useBagPrices(country, items, isCartOpen, loadCart, saveCart);

  const actions = useCartActions(country, loadCart, saveCart, setIsCartOpen, pricing.adopt);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(BACKUP_STORAGE_KEY);
      if (raw && !readBackup(raw)) {
        localStorage.removeItem(BACKUP_STORAGE_KEY);
        notifyStorageChanged();
      }
    } catch { /* Storage can be disabled. */ }
  }, []);

  const removeFromCart = useCallback((variantId: string) => {
    setItems((prev) => prev.filter((item) => item.variantId !== variantId));
  }, [setItems]);

  const updateQuantity = useCallback((variantId: string, quantity: number) => {
    if (!Number.isSafeInteger(quantity)) return;
    if (quantity <= 0) {
      setItems((prev) => prev.filter((item) => item.variantId !== variantId));
      return;
    }
    setItems((prev) =>
      prev.map((item) => {
        if (item.variantId === variantId) {
          // A new lower limit must not silently remove units when the buyer clicks minus.
          const newQty = quantity < item.quantity ? quantity : boundedQuantity(quantity, item.stockLimit);
          if (!newQty || (quantity >= item.quantity && newQty < item.quantity)) return item;
          return { ...item, quantity: newQty };
        }
        return item;
      })
    );
  }, [setItems]);

  const clearCart = useCallback(() => setItems([]), [setItems]);

  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const subtotalCents = useMemo(() => cartSubtotalCents(items), [items]);

  return (
    <CartContext.Provider
      value={{
        items,
        itemCount, pricing,
        subtotalCents,
        actions,
        addToCart: actions.addToCart,
        addBundleToCart: actions.addBundleToCart,
        removeFromCart,
        updateQuantity,
        clearCart,
        isCartOpen,
        setIsCartOpen,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error("useCart must be used within a <CartProvider>");
  }
  return context;
}
