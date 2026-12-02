import type { orderStatus } from "@/lib/orders/orderStatus";
import { REFUND_TIMING_NOTICE } from "@/lib/config/customer-service";

export default function OrderStatusNotice({ status, refundAmount }: {
  status: ReturnType<typeof orderStatus>;
  refundAmount?: string;
}) {
  if (!status) return null;
  return (
    <div role="status" className="mb-4 rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-sm text-stone-700">
      <strong>{status}</strong>
      {status === "Cancellation pending" && <p>Your cancellation is awaiting confirmation. Check here for updates.</p>}
      {refundAmount && <p>Refund: ${Number(refundAmount).toFixed(2)} to your original payment method. {REFUND_TIMING_NOTICE}</p>}
    </div>
  );
}
