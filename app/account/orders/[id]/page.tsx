"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import OrderStatusNotice from "@/app/components/OrderStatusNotice";
import { refundUnconfirmed, orderStatus, canReorder, canShowShipping } from "@/lib/orders/orderStatus";
import type { CancellationResult } from "@/lib/orders/orderStatus";
import { useAccountOrders } from "@/lib/orders/useAccountOrders";
import { useAuth } from "@/app/components/AuthProvider";
import { getOrderStep } from "@/lib/shopify/order-utils";
import type { MappedOrder } from "@/lib/shopify/admin";
import OrderStatusBar from "@/app/components/OrderStatusBar";
import OrderPackageCard, { PartialDeliveryNotice } from "@/app/components/OrderPackageCard";
import CancelButton from "@/app/components/CancelButton";
import { reorderItems } from "@/lib/cart/additions";
import { useCart } from "@/app/components/CartProvider";
import Link from "next/link";
import SupportTrigger from "@/app/components/SupportTrigger";
import { useParams } from "next/navigation";
import { useRouter } from "next/navigation";

export default function OrderDetailPage() {
  const { isLoading: authLoading, isLoggedIn } = useAuth();
  const params = useParams();
  const router = useRouter();
  let orderId = "";
  try { orderId = decodeURIComponent(params.id as string); } catch { /* Invalid route is not an order. */ }

  const { orders, loading, error, retry } = useAccountOrders();
  const order = orders.find(order => order.id === orderId) || null;

  useEffect(() => {
    if (!authLoading && !isLoggedIn) {
      router.push("/account/login");
    }
  }, [authLoading, isLoggedIn, router]);

  if (loading || authLoading || !isLoggedIn) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-orange-500" />
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="flex-1 max-w-2xl mx-auto px-4 pb-12 text-center">
        <div className="text-4xl mb-4">😕</div>
        <p className="text-gray-600 mb-4">{error || "Order not found"}</p>
        {error && <button type="button" onClick={retry} className="px-4 py-2 underline">Try again</button>}
        <Link
          href="/account"
          className="text-orange-600 hover:text-orange-700 underline"
        >
          ← Back to My Orders
        </Link>
      </div>
    );
  }

  return <OrderDetails key={order.id} order={order} refresh={retry} />;
}

function OrderDetails({ order, refresh }: { order: MappedOrder; refresh: () => void }) {
  const [result, setResult] = useState<CancellationResult>();
  const status = orderStatus(order, result);
  const showShipping = status !== "Cancelled" && canShowShipping(order);
  const packages = showShipping ? order.packages ?? [] : [];
  const { step } = getOrderStep(order.fulfillmentStatus, order.wmsStatus);

  return (
    <div className="flex-1 max-w-2xl mx-auto px-4 pb-12">
      {/* Back link */}
      <Link
        href="/account"
        className="text-sm text-gray-500 hover:text-gray-700 mb-6 inline-block"
      >
        ← Back to My Orders
      </Link>

      {/* Order Header */}
      <div className="flex items-start justify-between mb-6">
        <div>
          <h1
            className="text-2xl font-bold"
            style={{ fontFamily: "var(--font-heading)" }}
          >
            Order {order.name}
          </h1>
          <p className="text-gray-500 text-sm mt-1">
            Placed on{" "}
            {new Date(order.processedAt).toLocaleDateString("en-US", {
              weekday: "long",
              year: "numeric",
              month: "long",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </p>
        </div>
        <span className="text-xl font-bold">
          ${parseFloat(order.totalPrice.amount).toFixed(2)}
        </span>
      </div>

      {/* Partial Delivery Notice for Multi-Package Orders */}
      {packages.length > 1 && (
        <PartialDeliveryNotice packages={packages} theme="light" />
      )}

      <OrderStatusNotice status={status} checkRefund={refundUnconfirmed(order)}
        refundAmount={result?.status === "cancelled" ? result.refundAmount : undefined}
        refundCurrency={result?.status === "cancelled" ? result.refundCurrency : undefined} />
      {status === "Cancelled" ? null : packages.length > 0 ? (
        /* Atelier-Unit Multi-Package Breakdown */
        <div className="mb-6">
          <div className="flex items-center justify-between mb-3 px-1">
            <h2 className="text-xs font-bold text-gray-400 uppercase tracking-wider">
              {packages.length > 1
                ? `Items from ${packages.length} makers`
                : "Shipment Details"}
            </h2>
          </div>
          <div className="space-y-4">
            {packages.map((pkg, idx) => (
              <OrderPackageCard
                key={pkg.packageId}
                pkg={pkg}
                packageIndex={idx + 1}
                totalPackages={packages.length}
                theme="light"
              />
            ))}
          </div>
        </div>
      ) : (
        /* An order with no active shipment still has a purchase record. */
        <>
          {showShipping && (
            <div className="bg-white rounded-2xl border border-gray-100 p-6 mb-6">
              <h2 className="text-sm font-semibold text-gray-500 uppercase mb-4">
                Order Status
              </h2>
              <OrderStatusBar step={step} theme="light" />
            </div>
          )}

          {/* Line Items */}
          <div className="bg-white rounded-2xl border border-gray-100 p-6 mb-6">
            <h2 className="text-sm font-semibold text-gray-500 uppercase mb-4">
              Items
            </h2>
            <div className="space-y-4">
              {order.lineItems.edges.map(({ node: item }, i) => (
                <div key={i} className="flex items-center gap-4">
                  {item.variant?.image?.url ? (
                    <Image width={64} height={64}
                      src={item.variant.image.url}
                      alt={item.variant.image.altText || item.title}
                      className="w-16 h-16 rounded-xl object-cover bg-gray-100"
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-xl bg-gray-50 border border-gray-200 flex items-center justify-center text-gray-400">
                      <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
                      </svg>
                    </div>
                  )}
                  <div className="flex-1">
                    <p className="font-semibold">{item.title}</p>
                    <p className="text-sm text-gray-500">Qty: {item.quantity}</p>
                  </div>
                  {item.variant?.price && (
                    <span className="font-semibold">
                      ${parseFloat(item.variant.price.amount).toFixed(2)}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {/* Reorder Button — only for shipped or cancelled orders */}
      {((canReorder(order) && result?.status !== "pending") || result?.status === "cancelled") && (
        <div className="mb-4">
          <ReorderButton order={order} />
        </div>
      )}

      {/* Cancel Button */}
      <div className="mb-6">
        {((!status && order.cancellationCheckUnavailable) || status === "Cancellation pending") && (
          <div className="text-sm text-center text-stone-700">
            {!status && <p role="status">We couldn’t check your cancellation options. Refresh or contact support.</p>}
            <button type="button" className="min-h-11 px-4 underline underline-offset-2" onClick={refresh}>
              Refresh order status
            </button>
          </div>
        )}
        {!status && !order.cancellationCheckUnavailable && <CancelButton
          key={order.id}
          orderId={order.id}
          orderNumber={order.name}
          cancelUntil={order.cancelUntil}
          fulfillmentStatus={order.fulfillmentStatus}
          onResult={setResult}
          onRefresh={refresh}
        />}
      </div>

      {/* Help Section */}
      <div className="bg-gray-50 rounded-2xl p-6 text-center">
        <p className="text-sm text-gray-500 mb-1">
          Issue with your order?
        </p>
        <SupportTrigger
          orderNumber={order.name}
          className="text-sm text-orange-600 hover:text-orange-700 font-medium underline underline-offset-2"
        >
          Contact customer support →
        </SupportTrigger>
      </div>
    </div>
  );
}

function ReorderButton({ order }: { order: MappedOrder }) {
  const { addBundleToCart, actions } = useCart();
  const router = useRouter();

  async function handleReorder() {
    if (await addBundleToCart(reorderItems(order), false)) router.push("/cart");
  }

  return (
    <button
      disabled={actions.checking}
      onClick={handleReorder}
      className="w-full py-3 px-4 bg-orange-500 hover:bg-orange-600 text-white font-semibold 
        rounded-xl transition-all shadow-sm hover:shadow-md flex items-center justify-center gap-2"
    >
      🔄 Reorder Items
    </button>
  );
}
