"use client";

import { useEffect, useRef, useState } from "react";
import Modal from "./Modal";
import type { CancellationResult } from "@/lib/orders/orderStatus";

const closedMessage = "The cancellation window has closed. Please contact support.";
const unknownMessage = "We could not confirm the result. Check your order before trying again or contact support.";

interface CancelButtonProps {
  orderId: string;
  orderNumber: string;
  cancelUntil?: string | null;
  fulfillmentStatus: string;
  onResult: (result: CancellationResult) => void;
  onRefresh: () => void;
}

export default function CancelButton({
  orderId,
  orderNumber,
  cancelUntil,
  fulfillmentStatus,
  onResult,
  onRefresh,
}: CancelButtonProps) {
  const [showModal, setShowModal] = useState(false);
  const [reason, setReason] = useState("");
  const submitted = useRef(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const deadline = cancelUntil ? Date.parse(cancelUntil) : 0;
  useEffect(() => {
    if (!deadline || deadline <= Date.now()) return;
    const tick = () => setNow(Date.now());
    const timer = window.setInterval(tick, 30_000);
    const expiry = window.setTimeout(tick, deadline - Date.now());
    // A phone can suspend both timers while the shopper is in a different app.
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(expiry);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [deadline]);
  const canCancel = deadline > now && fulfillmentStatus === "UNFULFILLED";
  const minutesLeft = Math.ceil((deadline - now) / 60_000);

  const notice = error || (showModal && !canCancel ? closedMessage : null);
  if (!canCancel && !loading && !notice) return null;

  const handleCancel = async () => {
    if (submitted.current) return;
    if (Date.now() >= deadline) {
      setShowModal(false);
      setError(closedMessage);
      return;
    }
    submitted.current = true;
    setLoading(true);
    setError(null);
    setShowModal(false); // Close modal immediately

    try {
      const res = await fetch("/api/cancel-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shopify_order_id: orderId,
          reason,
        }),
      });

      if (res.status === 202) {
        onResult({ status: "pending" });
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setError(res.status < 500 && typeof data?.error === "string" && data.error ? data.error : unknownMessage);
        return;
      }
      // A payment void has no refund amount. Never infer a currency or success from an ambiguous response.
      const amount = data?.refundAmount;
      const currency = data?.refundCurrency;
      const refund = typeof amount === "string" && /^\d+(?:\.\d+)?$/.test(amount) && Number.isFinite(Number(amount)) &&
        typeof currency === "string" && /^[A-Z]{3}$/.test(currency);
      if (data?.success !== true || ((amount != null || currency != null) && !refund)) {
        setError(unknownMessage);
        return;
      }
      onResult({ status: "cancelled", refundAmount: amount, refundCurrency: currency });
    } catch {
      setError(unknownMessage);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      {/* Loading state — shown after modal closes while API processes */}
      {loading && (
        <div role="status" className="bg-amber-50 border border-amber-200 px-4 py-3 rounded-xl text-sm text-center text-amber-700">
          <div className="flex items-center justify-center gap-2">
            <div className="animate-spin rounded-full h-4 w-4 border-2 border-amber-400 border-t-transparent" />
            <span>Processing cancellation and refund...</span>
          </div>
        </div>
      )}

      {/* Error state */}
      {notice && !loading && (
        <div role="alert" className="bg-red-50 text-red-700 text-sm px-4 py-3 rounded-xl text-center">
          <p>{notice}</p>
          <button type="button" className="min-h-11 px-4 underline underline-offset-2" onClick={onRefresh}>
            Refresh order status
          </button>
        </div>
      )}

      {/* Cancel link — hidden while loading */}
      {!loading && !notice && (
        <div className="text-center space-y-1">
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => setShowModal(true)}
            className="min-h-11 px-2 text-sm text-gray-600 hover:text-gray-800 underline underline-offset-2 transition-colors"
          >
            Changed your mind? Cancel this order
          </button>
          <p className="text-xs text-gray-600">
            Time left to cancel: {minutesLeft < 60 ? `${minutesLeft} min` : `${Math.floor(minutesLeft / 60)}h${minutesLeft % 60 > 0 ? ` ${minutesLeft % 60}m` : ""}`}
          </p>
        </div>
      )}

      {/* Cancel Confirmation Modal */}
      {showModal && canCancel && (
        <Modal
          label={`Cancel Order ${orderNumber}?`}
          onClose={() => setShowModal(false)}
          className="flex items-center justify-center p-4"
        >
          <div className="max-h-full w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 shadow-xl sm:p-6">
            <h3 className="text-lg font-bold mb-2">Cancel Order {orderNumber}?</h3>
            <p className="text-sm text-gray-600 mb-4">
              This action cannot be undone. Your refund will be processed to the
              original payment method.
            </p>

            <textarea
              aria-label="Reason for cancellation (optional)"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Reason for cancellation (optional)"
              className="w-full px-4 py-3 border border-gray-300 rounded-xl
                focus:ring-2 focus:ring-red-500 focus:border-transparent
                outline-none resize-none h-24 text-base sm:text-sm text-gray-900 mb-4"
            />

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="flex-1 py-3 px-4 border border-gray-300 text-gray-700
                  rounded-xl hover:bg-gray-50 transition-all"
              >
                Keep Order
              </button>
              <button
                type="button"
                onClick={handleCancel}
                disabled={loading}
                className="flex-1 py-3 px-4 bg-red-700 text-white font-semibold
                  rounded-xl hover:bg-red-800 transition-all disabled:opacity-50"
              >
                {loading ? "Cancelling..." : "Yes, Cancel"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
