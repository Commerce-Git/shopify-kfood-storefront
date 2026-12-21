"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useStoredValue } from "@/lib/hooks/useStoredValue";
import { useCart } from "@/app/components/CartProvider";
import { useAuth } from "@/app/components/AuthProvider";
import { getProductByHandle } from "@/lib/shopify/api";
import type { CartItem } from "@/lib/shopify/types";
import type { AvailableCoupon } from "@/lib/types/coupon";
import { useCartCheckout } from "./_hooks/useCartCheckout";
import { useCartUpsells } from "./_hooks/useCartUpsells";
import BagAdditionNotice from "../components/BagAdditionNotice";
import { BagPriceStatus } from "../components/BagPriceStatus";
import { useMarket } from "../components/MarketProvider";
import CartItemList, { type ProductVariantOption } from "./_components/CartItemList";
import CartUpsellShelf from "./_components/CartUpsellShelf";
import CartCouponDrawer from "./_components/CartCouponDrawer";
import CartBackupModal from "./_components/CartBackupModal";
import CartOrderSummary from "./_components/CartOrderSummary";
import { isStoreLive } from "@/lib/constants";

export default function CartPage() {
  const { country } = useMarket();
  const {
    items,
    itemCount,
    subtotal, pricing,
    addToCart,
    removeFromCart,
    updateQuantity,
    actions, isCartOpen,
    backupToStorageOnly,
    restoreFromBackup,
    dismissBackup,
    getCheckoutBackup,
  } = useCart();

  const { user } = useAuth();
  const backupSnapshot = useStoredValue("blank-seoul-checkout-backup");
  const backup = useMemo(() => backupSnapshot ? getCheckoutBackup() : null, [backupSnapshot, getCheckoutBackup]);
  const [productVariantsMap, setProductVariantsMap] = useState<Record<string, ProductVariantOption[]>>({});
  const [couponResult, setCouponResult] = useState<{ email: string; coupon: AvailableCoupon | null } | null>(null);
  const availableCoupon = couponResult?.email === user?.email ? couponResult?.coupon ?? null : null;
  const [couponSelection, setCouponSelection] = useState<{ email?: string; code: string } | null>(null);
  const appliedCoupon = couponSelection?.email === user?.email && couponSelection?.code === availableCoupon?.code ? couponSelection?.code ?? null : null;
  const couponLoading = !!user?.email && couponResult?.email !== user.email;

  // Hook 1: Checkout execution & redirection
  const { loading, isRedirecting, error, handleCheckout } = useCartCheckout({
    items,
    appliedCoupon,
    confirmPrices: pricing.confirm,
    refreshPrices: pricing.retry,
    backupToStorageOnly,
  });

  const handleProceedToCheckout = () => {
    if (!isStoreLive() || !pricing.ready || actions.checking) return;
    handleCheckout();
  };

  // Hook 2: Contextual upsells & live stock checking
  const {
    companions,
    artistsToFollow,
    isLoading: isUpsellLoading,
    addedUpsellId,
    handleAddUpsell,
  } = useCartUpsells({
    items,
    addToCart,
  });

  // Keep requests scoped to the current account and ignore stale responses.
  useEffect(() => {
    const email = user?.email;
    if (!email) return;
    const controller = new AbortController();
    fetch("/api/my-coupons", { signal: controller.signal })
      .then(res => res.json())
      .then(data => {
        if (!controller.signal.aborted) setCouponResult({ email, coupon: data.coupons?.find(
          (c: AvailableCoupon & { status: string }) => c.status === "active"
        ) ?? null });
      })
      .catch(() => {
        if (!controller.signal.aborted) setCouponResult({ email, coupon: null });
      });
    return () => controller.abort();
  }, [user?.email]);

  const productHandlesKey = JSON.stringify(Array.from(new Set(items.filter(item => item.variantTitle && item.variantTitle !== 'Default Title').map(item => item.productHandle))).sort());

  // Fetch product variants for multi-variant items in cart
  useEffect(() => {
    if (!country) return;
    const controller = new AbortController();
    const handles: string[] = JSON.parse(productHandlesKey);
    void Promise.all(handles.map(async handle => {
      try {
        const product = await getProductByHandle(handle, { country, signal: controller.signal });
        if (controller.signal.aborted || !product) return;
        const variants = product.variants.edges.map(({ node }) => ({
          id: node.id, title: node.title,
          availableForSale: node.availableForSale, image: node.image,
        }));
        setProductVariantsMap(previous => ({ ...previous, [handle]: variants }));
      } catch { /* Checkout performs authoritative availability validation. */ }
    }));
    return () => controller.abort();
    // Quantity edits do not change the product handles that need fetching.
  }, [productHandlesKey, country]);

  const handleOptionChange = (item: CartItem, newVariantId: string) => {
    const variants = productVariantsMap[item.productHandle];
    const targetVariant = variants?.find((v) => v.id === newVariantId);
    if (!targetVariant || !targetVariant.availableForSale) return;

    actions.replace(item, {
      ...item,
      variantId: targetVariant.id,
      variantTitle: targetVariant.title,
      price: undefined,
      image: targetVariant.image
        ? {
            url: targetVariant.image.url,
            altText: targetVariant.image.altText || item.title,
            width: 500,
            height: 500,
          }
        : item.image,
    });
  };

  // Full-screen redirect overlay
  if (isRedirecting) {
    return (
      <div className="fixed inset-0 bg-white z-50 flex items-center justify-center">
        <div className="text-center px-4">
          <div className="text-4xl mb-4">🔒</div>
          <h2 className="text-lg font-bold text-gray-900 mb-2">
            Redirecting to Secure Checkout
          </h2>
          <p className="text-sm text-gray-500 mb-6">
            Please wait while we connect you to our encrypted payment gateway...
          </p>
          <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-gray-300 border-t-[#C25E38]" />
        </div>
      </div>
    );
  }

  // Empty cart state
  if (itemCount === 0) {
    return (
      <div className="flex-1 flex items-center justify-center bg-[#FAF9F6] py-16">
        <div className="text-center px-4 max-w-md mx-auto">
          <div className="w-16 h-16 rounded-full bg-white border border-[#E8DFC8] flex items-center justify-center mx-auto mb-6 text-[#C25E38] shadow-xs">
            <svg className="w-8 h-8 text-[#C25E38]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
              <path d="M3 6h18" />
              <path d="M16 10a4 4 0 0 1-8 0" />
            </svg>
          </div>
          <h1
            className="text-2xl sm:text-3xl font-extrabold text-[#18181B] mb-3"
            style={{ fontFamily: "var(--font-heading)" }}
          >
            Your Blank Seoul Box is Waiting!
          </h1>
          <p className="text-sm text-[#71717A] mb-8 leading-relaxed">
            Looks like you haven&apos;t added any authentic Korean treasures to your collection yet.
          </p>

          {backup && (
            <CartBackupModal
              backup={backup}
              onRestore={restoreFromBackup}
              onDismiss={() => {
                dismissBackup();
              }}
            />
          )}

          <Link href="/" className="btn-primary inline-flex items-center gap-2 text-sm font-bold py-3.5 px-8">
            Yes, Build My Blank Seoul Box! →
          </Link>
        </div>
      </div>
    );
  }

  // Calculate discount when coupon is applied
  let discountAmount = 0;
  if (appliedCoupon && availableCoupon) {
    const match = availableCoupon.discountLabel.match(/(\d+)%/);
    if (match) {
      discountAmount = subtotal * (parseInt(match[1]) / 100);
    }
  }
  const finalTotal = subtotal - discountAmount;

  return (
    <div className="flex-1 pt-4 pb-40 sm:pt-0 lg:pb-24 bg-[#FAF9F6]">
      {/* 1. Header Bar */}
      <div className="hidden sm:block max-w-[1240px] mx-auto px-6 mb-6">
        <div className="flex flex-wrap items-center justify-between gap-3 py-2">
          <div>
            <Link
              href="/"
              className="text-xs font-bold text-[#71717A] hover:text-[#C25E38] transition-colors flex items-center gap-1.5"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <path d="M19 12H5M12 5l-7 7 7 7" />
              </svg>
              Back to Shop
            </Link>
          </div>
          <div className="justify-self-center">
            <Link href="/" className="flex items-center gap-1">
              <span
                className="text-xl sm:text-2xl font-extrabold tracking-tight"
                style={{ fontFamily: "var(--font-heading)" }}
              >
                <span className="gradient-text">Blank</span>
                <span className="text-[#18181B]"> Seoul</span>
              </span>
            </Link>
          </div>
          <div className="justify-self-end">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#2E7D32] bg-[#E8F5E9] px-3 py-1 rounded-full border border-[#C8E6C9]">
              <svg className="w-3.5 h-3.5 text-[#2E7D32]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect width="18" height="11" x="3" y="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
              <span>Secure Checkout</span>
            </div>
          </div>
        </div>
      </div>

      {/* 2. 3-Step Checkout Stepper */}
      <div className="hidden sm:block max-w-4xl mx-auto px-4 mb-8">
        <div className="flex items-center justify-between text-xs font-semibold text-[#71717A] select-none">
          <div className="flex items-center gap-1.5 sm:gap-2 text-[#C25E38] font-bold">
            <span className="w-5 h-5 rounded-full bg-[#C25E38] text-white flex items-center justify-center text-[10px] shadow-2xs">1</span>
            <span className="hidden sm:inline">Review Cart</span>
          </div>
          <div className="flex-1 h-[2px] bg-[#E8DFC8]/70 mx-2 sm:mx-4" />
          <div className="flex items-center gap-1.5 sm:gap-2 text-[#A1A1AA]">
            <span className="w-5 h-5 rounded-full bg-[#F4EFE6] text-[#71717A] flex items-center justify-center text-[10px] border border-[#E8DFC8]">2</span>
            <span className="hidden sm:inline">Shipping Info</span>
          </div>
          <div className="flex-1 h-[2px] bg-[#E8DFC8]/70 mx-2 sm:mx-4" />
          <div className="flex items-center gap-1.5 sm:gap-2 text-[#A1A1AA]">
            <span className="w-5 h-5 rounded-full bg-[#F4EFE6] text-[#71717A] flex items-center justify-center text-[10px] border border-[#E8DFC8]">3</span>
            <span className="hidden sm:inline">Secure Payment</span>
          </div>
        </div>
      </div>

      {/* 3. Main 2-Column Responsive Layout */}
      <div className="max-w-[1240px] mx-auto px-4 sm:px-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Column: Items, Upsells, and Coupons */}
          <fieldset disabled={loading || actions.checking} className="lg:col-span-7 xl:col-span-7 min-w-0 space-y-6">
            {backup && <CartBackupModal backup={backup} onRestore={restoreFromBackup} onDismiss={dismissBackup} />}
            {!isCartOpen && <BagAdditionNotice />}
            {isStoreLive() ? <div className="hidden lg:block empty:hidden"><BagPriceStatus /></div> : <BagPriceStatus />}
            <CartItemList
              items={items}
              priced={pricing.priced}
              productVariantsMap={productVariantsMap}
              updateQuantity={updateQuantity}
              removeFromCart={removeFromCart}
              onOptionChange={handleOptionChange}
            />

            <CartUpsellShelf
              companions={companions}
              artistsToFollow={artistsToFollow}
              isLoading={isUpsellLoading}
              addedUpsellId={addedUpsellId}
              onAddUpsell={handleAddUpsell}
            />

            <CartCouponDrawer
              availableCoupon={availableCoupon}
              appliedCoupon={appliedCoupon}
              couponLoading={couponLoading}
              onApplyCoupon={(code: string) => setCouponSelection({ email: user?.email, code })}
              onRemoveCoupon={() => setCouponSelection(null)}
            />
          </fieldset>

          {/* Right Column: Order Summary */}
          <CartOrderSummary
            subtotal={subtotal}
            discountAmount={discountAmount}
            finalTotal={finalTotal}
            discountLabel={availableCoupon?.discountLabel}
            blocked={!pricing.ready || actions.checking}
            loading={loading}
            error={error}
            items={items}
            onCheckout={handleProceedToCheckout}
          />
        </div>
      </div>
    </div>
  );
}
