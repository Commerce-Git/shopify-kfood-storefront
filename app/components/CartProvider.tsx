"use client";

import { useCartActions } from "./useCartActions";
import { useBagPrices } from "./useBagPrices";
import { useMarket } from "./MarketProvider";
import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from "react";
import { useStoredValue, notifyStorageChanged } from "@/lib/hooks/useStoredValue";
import { parseCart, mergeCartItems, boundedQuantity, sameCartSelection } from "@/lib/cart/items";
import { CartChangedError } from "@/lib/cart/checkout";
import type { CartItem } from "@/lib/shopify/types";

export interface CheckoutBackup {
  timestamp: string;
  items: CartItem[];
}

interface CartContextType {
  pricing: ReturnType<typeof useBagPrices>;
  items: CartItem[];
  itemCount: number;
  subtotal: number;
  actions: ReturnType<typeof useCartActions>;
  addToCart: ReturnType<typeof useCartActions>["addToCart"];
  addBundleToCart: ReturnType<typeof useCartActions>["addBundleToCart"];
  removeFromCart: (variantId: string) => void;
  updateQuantity: (variantId: string, quantity: number) => void;
  clearCart: () => void;
  checkoutAndBackup: (variantIds: string[]) => void;
  backupToStorageOnly: (expected: CartItem[]) => void;
  restoreFromBackup: () => void;
  dismissBackup: () => void;
  getCheckoutBackup: () => CheckoutBackup | null;
  isCartOpen: boolean;
  setIsCartOpen: (open: boolean) => void;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

const CART_STORAGE_KEY = "blank-seoul-cart";
const BACKUP_STORAGE_KEY = "blank-seoul-checkout-backup";
const BACKUP_EXPIRY_MS = 60 * 60 * 1000; // 1 hour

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

  // Clean expired backups; cart hydration is handled by the external store.
  useEffect(() => {
    // Auto-clean expired backup
    try {
      const raw = localStorage.getItem(BACKUP_STORAGE_KEY);
      if (raw) {
        const backup: CheckoutBackup = JSON.parse(raw);
        if (!Number.isFinite(Date.parse(backup.timestamp)) || Date.now() - Date.parse(backup.timestamp) > BACKUP_EXPIRY_MS) {
          localStorage.removeItem(BACKUP_STORAGE_KEY);
          notifyStorageChanged();
        }
      }
    } catch {
      localStorage.removeItem(BACKUP_STORAGE_KEY);
      notifyStorageChanged();
    }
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

  // Backup checkout items and remove them from cart
  const checkoutAndBackup = useCallback((variantIds: string[]) => {
    setItems((prev) => {
      const backupItems = prev.filter((item) => variantIds.includes(item.variantId));
      const remaining = prev.filter((item) => !variantIds.includes(item.variantId));

      // Save backup
      if (typeof window !== "undefined" && backupItems.length > 0) {
        const backup: CheckoutBackup = {
          timestamp: new Date().toISOString(),
          items: backupItems,
        };
        localStorage.setItem(BACKUP_STORAGE_KEY, JSON.stringify(backup));
        notifyStorageChanged();
      }

      return remaining;
    });
  }, [setItems]);

  // Restore items from backup to cart
  const restoreFromBackup = useCallback(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = localStorage.getItem(BACKUP_STORAGE_KEY);
      if (!raw) return;
      const backup: CheckoutBackup = JSON.parse(raw);

      if (!Number.isFinite(Date.parse(backup.timestamp)) || Date.now() - Date.parse(backup.timestamp) > BACKUP_EXPIRY_MS) return;
      // A saved limit is not a reason to silently discard units on restore.
      const restored = parseCart(JSON.stringify(backup.items)).map(item => ({ ...item, stockLimit: null }));
      setItems(prev => mergeCartItems(prev, restored));

      localStorage.removeItem(BACKUP_STORAGE_KEY);
      notifyStorageChanged();
    } catch {
      localStorage.removeItem(BACKUP_STORAGE_KEY);
      notifyStorageChanged();
    }
  }, [setItems]);

  // Dismiss backup without restoring
  const dismissBackup = useCallback(() => {
    if (typeof window !== "undefined") {
      localStorage.removeItem(BACKUP_STORAGE_KEY);
      notifyStorageChanged();
    }
  }, []);

  // Get valid (non-expired) checkout backup
  const getCheckoutBackup = useCallback((): CheckoutBackup | null => {
    if (typeof window === "undefined") return null;
    try {
      const raw = localStorage.getItem(BACKUP_STORAGE_KEY);
      if (!raw) return null;
      const backup: CheckoutBackup = JSON.parse(raw);
      if (!Number.isFinite(Date.parse(backup.timestamp)) || Date.now() - Date.parse(backup.timestamp) > BACKUP_EXPIRY_MS) {
        return null;
      }
      const validItems = parseCart(JSON.stringify(backup.items));
      return validItems.length ? { ...backup, items: validItems } : null;
    } catch {
      return null;
    }
  }, []);

  // Shopify may finish after another tab edits the bag. Never remove that newer selection.
  const backupToStorageOnly = useCallback((expected: CartItem[]) => {
    const currentCart = loadCart();
    if (!sameCartSelection(currentCart, expected)) {
      throw new CartChangedError('Your bag changed. Review it before checking out.');
    }
    try {
      const backup: CheckoutBackup = { timestamp: new Date().toISOString(), items: currentCart };
      localStorage.setItem(BACKUP_STORAGE_KEY, JSON.stringify(backup));
      saveCart([]);
    } catch {
      // Silently fail — redirect will proceed regardless
    }
  }, []);

  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const subtotal = items.reduce(
    (sum, item) => sum + parseFloat(item.price) * item.quantity,
    0
  );

  return (
    <CartContext.Provider
      value={{
        items,
        itemCount, pricing,
        subtotal,
        actions,
        addToCart: actions.addToCart,
        addBundleToCart: actions.addBundleToCart,
        removeFromCart,
        updateQuantity,
        clearCart,
        checkoutAndBackup,
        backupToStorageOnly,
        restoreFromBackup,
        dismissBackup,
        getCheckoutBackup,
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
