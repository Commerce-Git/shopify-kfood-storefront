"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/app/components/AuthProvider";
import { canShowShipping } from "@/lib/orders/orderStatus";
import { useAccountOrders } from "@/lib/orders/useAccountOrders";
import { useMyCoupons } from "@/lib/hooks/useMyCoupons";

import AccountProfileCard from "./_components/AccountProfileCard";
import AccountCouponVault from "./_components/AccountCouponVault";
import AccountOrdersSection from "./_components/AccountOrdersSection";
import AccountCollectorCircle from "./_components/AccountCollectorCircle";

function AccountContent() {
  const { user, customer, isLoading, signOut, isLoggedIn } = useAuth();
  const { orders, loading: ordersLoading, error: ordersError, subscribed, retry } = useAccountOrders();
  const router = useRouter();

  const { coupons } = useMyCoupons();
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  useEffect(() => {
    if (!isLoading && !isLoggedIn) {
      router.push("/account/login");
    }
  }, [isLoading, isLoggedIn, router]);

  if (isLoading) {
    return (
      <div className="flex-1 bg-[#FAF8F5] text-[#18181B] flex items-center justify-center py-20">
        <div className="text-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#C77B4A] mx-auto" />
          <p className="mt-4 text-stone-500 text-sm">Loading your profile...</p>
        </div>
      </div>
    );
  }

  if (!isLoggedIn) {
    return (
      <div className="flex-1 bg-[#FAF8F5] text-[#18181B] flex items-center justify-center py-20">
        <div className="text-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#C77B4A] mx-auto" />
          <p className="mt-4 text-stone-500 text-sm">Redirecting to login...</p>
        </div>
      </div>
    );
  }

  const avatarUrl = user?.user_metadata?.avatar_url;
  const rawName =
    customer?.first_name ||
    user?.user_metadata?.full_name ||
    (user?.email ? user.email.split("@")[0] : "Collector");
  const displayName =
    rawName
      .split(" ")
      .filter(Boolean)
      .map((w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(" ") || "Collector";

  const activeOrdersCount = orders.filter(
    (order) => order.fulfillmentStatus !== "FULFILLED" && canShowShipping(order)
  ).length;

  const handleCopyCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  return (
    <div className="flex-1 bg-[#FAF8F5] text-[#18181B] pb-24 px-4 sm:px-6">
      <div className="max-w-4xl mx-auto">
        {/* 1. Profile Card: Customer Details + Inline Shipment Status + Sign Out */}
        <AccountProfileCard
          displayName={displayName}
          email={user?.email}
          avatarUrl={avatarUrl}
          activeOrdersCount={activeOrdersCount}
          onSignOut={signOut}
        />

        {!ordersLoading && !subscribed && <AccountCollectorCircle email={user?.email ?? ""} />}

        {/* 3. Review Reward Coupon Vault (Rendered only when active vouchers exist) */}
        {coupons.length > 0 && (
          <AccountCouponVault
            coupons={coupons}
            copiedCode={copiedCode}
            onCopyCode={handleCopyCode}
          />
        )}

        {/* 4. My Orders: Full Parcel & Split Shipment Tracking, Status Bar, Reorder */}
        <AccountOrdersSection
          orders={orders}
          ordersLoading={ordersLoading}
          ordersError={ordersError}
          onRetry={retry}
        />
      </div>
    </div>
  );
}

export default function AccountPage() {
  const { user } = useAuth();
  return <AccountContent key={`${user?.id}:${user?.email}`} />;
}
