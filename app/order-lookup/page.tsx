"use client";
import Image from "next/image";

import { useState, useEffect, useCallback, Suspense } from "react";
import Link from "next/link";
import SupportTrigger from "@/app/components/SupportTrigger";
import OrderStatusBar from "@/app/components/OrderStatusBar";
import OrderPackageCard, { PartialDeliveryNotice } from "@/app/components/OrderPackageCard";
import { getOrderStep } from "@/lib/shopify/order-utils";
import type { OrderPackage } from "@/lib/shopify/admin";
import NewsletterSignup from "@/app/components/NewsletterSignup";
import { useAuth } from "@/app/components/AuthProvider";

interface TrackedLineItem {
  title: string;
  quantity: number;
  vendor?: string;
  imageUrl: string | null;
  altText: string | null;
}

interface TrackedOrder {
  id?: string;
  name: string;
  date: string;
  status: "preparing" | "shipped" | "delivered";
  fulfillmentStatus: string;
  wmsStatus: "placed" | "crafting" | "packaging" | "shipped" | "delivered";
  deliveredAt?: string | null;
  itemCount: number;
  totalPrice?: string;
  lineItems?: TrackedLineItem[];
  packages?: OrderPackage[];
}

interface TrackResult {
  maskedEmail: string;
  isSubscribed?: boolean;
  orders: TrackedOrder[];
}

function OrderLookupContent() {
  const { user, isLoggedIn, isLoading: authLoading } = useAuth();
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<TrackResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Common tracking fetch executor
  const executeTrack = useCallback(async (emailVal: string) => {
    if (!emailVal.trim()) return;
    setLoading(true);
    setError(null);
    setResult(null);

    try {
      const res = await fetch("/api/track-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: emailVal.trim() }),
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Something went wrong.");
        return;
      }

      setResult(data);
    } catch {
      setError("Network error. Please check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  // Only the verified account email can be used for order lookup.
  useEffect(() => {
    if (!authLoading && isLoggedIn && user?.email) {
      setEmail(user.email);
      executeTrack(user.email);
    }
  }, [authLoading, isLoggedIn, user?.email, executeTrack]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) {
      setError("Please enter your email address.");
      return;
    }
    executeTrack(email);
  };

  const handleReset = () => {
    setResult(null);
    setError(null);
    setEmail(user?.email || "");
  };

  return (
    <div className="flex-1 flex items-center justify-center px-4 py-16">
      <div className="max-w-lg w-full">
        {/* Header */}
        <div className="text-center mb-8">
          <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-[#C77B4A]/10 border border-[#C77B4A]/20 flex items-center justify-center text-[#C77B4A]">
            <svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
            </svg>
          </div>
          <h1
            className="text-3xl font-bold mb-2"
            style={{ fontFamily: "var(--font-heading)" }}
          >
            Track Your Order
          </h1>
          <p className="text-gray-500">
            Sign in with your checkout email to see delivery status
          </p>
        </div>

        {/* Search Form — always visible */}
        <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-8 mb-6">
          {!authLoading && !isLoggedIn ? (
            <div className="space-y-4 text-center">
              <p className="text-sm text-gray-600">
                We verify your email before showing order and tracking details.
              </p>
              <Link
                href="/account/login"
                className="block w-full py-3 px-4 bg-gradient-to-r from-orange-500 to-red-500 text-white font-semibold rounded-xl hover:from-orange-600 hover:to-red-600 transition-all shadow-lg shadow-orange-500/25"
              >
                Sign in to track your order →
              </Link>
            </div>
          ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="track-email"
                className="block text-sm font-medium text-gray-700 mb-1"
              >
                Verified Account Email
              </label>
              <input
                id="track-email"
                type="email"
                value={email}
                readOnly
                placeholder="Sign in to verify your checkout email"
                required
                disabled={loading || authLoading}
                className="w-full px-4 py-3 border border-gray-300 rounded-xl 
                  focus:ring-2 focus:ring-orange-500 focus:border-transparent 
                  outline-none transition-all text-gray-900
                  disabled:opacity-50 disabled:cursor-not-allowed"
              />
            </div>

            {error && (
              <div className="bg-red-50 text-red-600 text-sm px-4 py-3 rounded-xl">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || authLoading || !isLoggedIn}
              className="w-full py-3 px-4 bg-gradient-to-r from-orange-500 to-red-500 
                text-white font-semibold rounded-xl hover:from-orange-600 hover:to-red-600 
                transition-all shadow-lg shadow-orange-500/25
                disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Searching...
                </span>
              ) : (
                "Track My Orders →"
              )}
            </button>
          </form>
          )}

          {/* Tip */}
          <div className="mt-4 flex items-start gap-2 text-xs text-gray-400">
            <span className="mt-0.5">💡</span>
            <span>
              After dispatch, copy each parcel’s tracking number and enter it on Korea Post’s website.
            </span>
          </div>
        </div>

        {/* Results */}
        {result && (
          <div className="space-y-4">
            {result.orders.length === 0 ? (
              /* No orders found */
              <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-8 text-center">
                <div className="text-4xl mb-4">🤔</div>
                <h2 className="text-lg font-bold text-gray-900 mb-2">
                  No orders found
                </h2>
                <p className="text-sm text-gray-500 mb-4">
                  We couldn&apos;t find any orders for this email.
                  <br />
                  Make sure you&apos;re using the same email you entered at
                  checkout.
                </p>
                <button
                  onClick={handleReset}
                  className="text-sm text-orange-600 hover:text-orange-700 font-semibold"
                >
                  ← Check again
                </button>

                <div className="mt-6 pt-4 border-t border-gray-100">
                  <p className="text-xs text-gray-400">
                    Still need help? Contact us at{" "}
                    <SupportTrigger
                      className="text-orange-500 hover:underline"
                    >
                      customer support
                    </SupportTrigger>
                  </p>
                </div>
              </div>
            ) : (
              <>
                {/* Orders header */}
                <div className="flex items-center justify-between px-1">
                  <p className="text-sm text-gray-500">
                    Found{" "}
                    <span className="font-semibold text-gray-700">
                      {result.orders.length}
                    </span>{" "}
                    order{result.orders.length !== 1 ? "s" : ""} for{" "}
                    <span className="font-medium">{result.maskedEmail}</span>
                  </p>
                  <button
                    onClick={handleReset}
                    className="text-xs text-orange-600 hover:text-orange-700 font-medium"
                  >
                    Check again
                  </button>
                </div>

                {/* Newsletter CTA — Top Position (Hidden if already subscribed) */}
                {!result.isSubscribed && (
                  <div className="bg-gradient-to-br from-orange-50/60 to-amber-50/60 rounded-2xl p-6 text-center border border-orange-100/80 shadow-sm my-4">
                    <p className="font-semibold text-gray-800 mb-1" style={{ fontFamily: "var(--font-heading)" }}>
                      Stay Connected with Blank Seoul
                    </p>
                    
                    <div className="text-sm text-gray-600 my-4 space-y-2.5 max-w-sm mx-auto text-left">
                      <div className="flex items-start gap-2">
                        <span className="text-orange-500">✨</span>
                        <p>
                          <strong>First alerts</strong>{" "}on new products from Korean makers and brands.
                        </p>
                      </div>
                      <div className="flex items-start gap-2">
                        <span className="text-orange-500">📜</span>
                        <p>
                          <strong>Product stories</strong>{" "}from Korean makers and brands.
                        </p>
                      </div>
                    </div>

                    <NewsletterSignup email={email} variant="tracking" />
                  </div>
                )}

                {/* Order cards */}
                {result.orders.map((order) => {
                  const { step } = getOrderStep(order.fulfillmentStatus, order.wmsStatus);

                  return (
                    <div
                      key={order.name}
                      className="bg-white rounded-2xl shadow-lg border border-gray-100 overflow-hidden"
                    >
                      {/* Order header */}
                      <div className="p-6">
                        <div className="flex items-start justify-between mb-4">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <h3
                                className="font-bold text-lg text-gray-900"
                                style={{ fontFamily: "var(--font-heading)" }}
                              >
                                Order {order.name.startsWith("#") ? order.name : `#${order.name}`}
                              </h3>
                              {order.packages && order.packages.length > 1 && (
                                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-orange-100 text-orange-800 border border-orange-200 inline-flex items-center gap-1.5">
                                  <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
                                  </svg>
                                  <span>{order.packages.length} Maker Groups</span>
                                </span>
                              )}
                            </div>
                            <p className="text-gray-500 text-sm mt-0.5">
                              {order.itemCount} item{order.itemCount !== 1 ? "s" : ""}
                              {order.totalPrice ? ` • $${order.totalPrice}` : ""}
                            </p>
                          </div>
                          <span className="text-xs text-gray-400">
                            {order.date}
                          </span>
                        </div>

                        {/* Partial Delivery Notice for Multi-Package Orders */}
                        {order.packages && (
                          <PartialDeliveryNotice packages={order.packages} theme="light" />
                        )}

                        {order.packages && order.packages.length > 0 ? (
                          <div className="mt-4 space-y-4">
                            {order.packages.map((pkg, idx) => (
                              <OrderPackageCard
                                key={pkg.packageId}
                                pkg={pkg}
                                packageIndex={idx + 1}
                                totalPackages={order.packages!.length}
                                theme="light"
                              />
                            ))}
                          </div>
                        ) : (
                          <>
                            {/* Product Thumbnails Row */}
                            {order.lineItems && order.lineItems.length > 0 && (
                              <div className="flex items-center gap-2.5 my-4 overflow-x-auto pb-1 scrollbar-none">
                                {order.lineItems.map((item, index) => (
                                  <div key={index} className="relative flex-shrink-0 group">
                                    {item.imageUrl ? (
                                      <Image width={48} height={48}
                                        src={item.imageUrl}
                                        alt={item.altText || item.title}
                                        className="w-12 h-12 rounded-xl object-cover border border-gray-100 bg-gray-50 group-hover:border-orange-200 transition-all"
                                      />
                                    ) : (
                                      <div className="w-12 h-12 rounded-xl bg-gray-50 border border-gray-100 flex items-center justify-center text-gray-400">
                                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
                                        </svg>
                                      </div>
                                    )}
                                    {item.quantity > 1 && (
                                      <span className="absolute -top-1.5 -right-1.5 bg-gray-900 text-white text-[9px] font-bold px-1.5 py-0.5 rounded-full border border-white leading-none">
                                        x{item.quantity}
                                      </span>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}

                            {/* Order Preparation Progress Stepper */}
                            <div className="mt-6 mb-6 pt-4 pb-2 border-t border-gray-50">
                              <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-6">
                                Order Preparation &amp; Delivery Status
                              </p>
                              <OrderStatusBar step={step} theme="light" />
                            </div>

                            <p className="text-sm text-gray-600">Parcel details will appear here after dispatch.</p>
                          </>
                        )}
                      </div>

                      <div className="px-5 py-3 border-t border-gray-100">
                        <SupportTrigger orderNumber={order.name} className="text-sm text-orange-600 underline">Ask about this order</SupportTrigger>
                      </div>
                    </div>
                  );
                })}
              </>
            )}
          </div>
        )}

        {/* Bottom link (only when no results shown) */}
        {!result && (
          <div className="text-center space-y-2">
            <p className="text-sm text-gray-400">
              Have an account? View all your orders there.
            </p>
            <Link
              href="/account"
              className="text-sm text-orange-600 hover:text-orange-700 font-semibold underline"
            >
              Sign in to your account →
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

export default function OrderLookupPage() {
  const { user } = useAuth();
  return (
    <Suspense fallback={
      <div className="min-h-[80vh] flex items-center justify-center">
        <span className="w-8 h-8 border-4 border-orange-500 border-t-transparent rounded-full animate-spin" />
      </div>
    }>
      <OrderLookupContent key={`${user?.id}:${user?.email}`} />
    </Suspense>
  );
}
