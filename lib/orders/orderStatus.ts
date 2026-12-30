interface OrderState {
  cancelledAt: string | null;
  cancellationPending?: boolean;
  financialStatus: string;
  fulfillmentStatus: string;
}

export type CancellationResult = { status: "pending" } | { status: "cancelled"; refundAmount?: string; refundCurrency?: string };

export function canShowShipping(order: Pick<OrderState, "cancelledAt" | "financialStatus">) {
  return !order.cancelledAt && !["REFUNDED", "VOIDED"].includes(order.financialStatus);
}

export function orderStatus(order: OrderState, result?: CancellationResult) {
  if (order.cancelledAt || result?.status === "cancelled") return "Cancelled";
  if (order.cancellationPending || result?.status === "pending") return "Cancellation pending";
  switch (order.financialStatus) {
    case "REFUNDED": return "Refunded";
    case "PARTIALLY_REFUNDED": return "Partially refunded";
    case "VOIDED": return "Payment voided";
    default: return null;
  }
}

export function refundUnconfirmed(order: OrderState) {
  return !!order.cancelledAt && !["REFUNDED", "VOIDED"].includes(order.financialStatus);
}

export function canReorder(order: OrderState) {
  if (order.cancellationPending && !order.cancelledAt) return false;
  return !!order.cancelledAt || order.fulfillmentStatus === "FULFILLED" ||
    ["CANCELLED", "REFUNDED", "VOIDED"].includes(order.financialStatus);
}
