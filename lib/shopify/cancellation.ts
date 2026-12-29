/** Only the authenticated cancellation route may issue this mutation, after claiming the order. */
type GraphQL = (query: string, variables: Record<string, unknown>, attempts: number) =>
  Promise<{ data: { orderCancel?: CancelPayload; order?: PaymentOrder | null; job?: Job | null } }>;
type Job = { id: string; done: boolean };
type CancelPayload = { job: Job | null; orderCancelUserErrors: { code: string }[] };
type Money = { presentmentMoney: { amount: string; currencyCode: string } };
type PaymentOrder = {
  id: string;
  test: boolean;
  cancelledAt: string | null;
  displayFinancialStatus: string;
  totalReceivedSet: Money;
  totalRefundedSet: Money;
  netPaymentSet: Money;
  transactionsCount: { count: number; precision: string };
  transactions: { id: string; kind: string; status: string; amountSet: Money }[];
};

export type CancellationResult =
  | { success: true; status: "completed"; refundAmount?: string; refundCurrency?: string }
  | { success: false; status: "failed" | "review_required" | "refund_completed_cancel_pending"; error: string };

export const paymentFields = `
  id test cancelledAt displayFinancialStatus
  totalReceivedSet { presentmentMoney { amount currencyCode } }
  totalRefundedSet { presentmentMoney { amount currencyCode } }
  netPaymentSet { presentmentMoney { amount currencyCode } }
  transactionsCount { count precision }
  transactions(first: 25) { id kind status amountSet { presentmentMoney { amount currencyCode } } }
`;

const cancel = `mutation CustomerCancel($id: ID!, $notify: Boolean!) {
  orderCancel(orderId: $id, reason: CUSTOMER, restock: false, notifyCustomer: $notify,
    refundMethod: { originalPaymentMethodsRefund: true }) {
    job { id done }
    orderCancelUserErrors { code }
  }
}`;
const check = `query CustomerCancelStatus($id: ID!, $jobId: ID!) {
  job(id: $jobId) { id done }
  order(id: $id) { ${paymentFields} }
}`;

// Shopify Decimal is a string. Keep the comparison exact even for split payments.
function amount(money: Money | undefined, currency: string) {
  const value = money?.presentmentMoney;
  if (value?.currencyCode !== currency || typeof value.amount !== "string" ||
      !/^\d{1,16}(?:\.\d{1,4})?$/.test(value.amount)) return null;
  const [whole, fraction = ""] = value.amount.split(".");
  return BigInt(whole + fraction.padEnd(4, "0"));
}

function completeHistory(order: PaymentOrder) {
  return order.transactionsCount?.precision === "EXACT" && Array.isArray(order.transactions) &&
    order.transactions.length === order.transactionsCount.count &&
    order.transactions.every(t => typeof t?.id === "string" && t.id && typeof t.kind === "string") &&
    new Set(order.transactions.map(t => t.id)).size === order.transactions.length;
}

const zero = BigInt(0);

// Existing or in-flight refunds need reconciliation before another money movement.
export function canRequestCancellation(order: PaymentOrder, id: string) {
  const currency = order.totalReceivedSet?.presentmentMoney?.currencyCode;
  if (order.id !== id || !/^gid:\/\/shopify\/Order\/[1-9]\d*$/.test(id) || typeof order.test !== "boolean" ||
      order.cancelledAt !== null || !/^[A-Z]{3}$/.test(currency) ||
      !["PAID", "PARTIALLY_PAID", "AUTHORIZED", "PENDING"].includes(order.displayFinancialStatus) ||
      !completeHistory(order) || order.transactions.some(t => t.kind === "REFUND")) return false;
  const received = amount(order.totalReceivedSet, currency);
  return received !== null && amount(order.netPaymentSet, currency) === received &&
    amount(order.totalRefundedSet, currency) === zero;
}

function confirmedPayment(before: PaymentOrder, after: PaymentOrder) {
  const currency = before.totalReceivedSet.presentmentMoney.currencyCode;
  const paid = amount(before.totalReceivedSet, currency);
  if (after.id !== before.id || after.test !== before.test || paid === null || !completeHistory(after) ||
      amount(after.totalReceivedSet, currency) !== paid || amount(after.totalRefundedSet, currency) !== paid ||
      amount(after.netPaymentSet, currency) !== zero) return false;

  const refunds = after.transactions.filter(t => t.kind === "REFUND");
  if (paid === zero) return !refunds.length && after.displayFinancialStatus === "VOIDED";
  if (after.displayFinancialStatus !== "REFUNDED" || !refunds.length) return false;
  let total = zero;
  for (const tx of refunds) {
    const value = amount(tx.amountSet, currency);
    if (tx.status !== "SUCCESS" || value === null || value === zero) return false;
    total += value;
  }
  return total === paid;
}

export async function cancelOrder(
  graphql: GraphQL, order: PaymentOrder, id: string,
): Promise<CancellationResult> {
  if (!canRequestCancellation(order, id)) {
    return { success: false, status: "failed", error: "Order is not eligible for automatic cancellation." };
  }
  const review = { success: false, status: "review_required", error: "Check the Shopify cancellation and payment transactions." } as const;
  const pending = { success: false, status: "refund_completed_cancel_pending", error: "Refund confirmed. Check cancellation in Shopify." } as const;
  let refundConfirmed = false;
  try {
    // No automatic retries, including HTTP 429. Only the reads below may repeat.
    const response = (await graphql(cancel, { id, notify: !order.test }, 1)).data.orderCancel;
    if (!Array.isArray(response?.orderCancelUserErrors)) return review;
    if (response.orderCancelUserErrors.length) {
      if (response.job) return review;
      return { success: false, status: "failed", error: "Shopify rejected the cancellation." };
    }
    const jobId = response.job?.id;
    if (!jobId) return review;
    for (const delay of [0, 250, 600, 1200]) {
      if (delay) await new Promise(resolve => setTimeout(resolve, delay));
      const { job, order: live }: { job?: Job | null; order?: PaymentOrder | null } =
        (await graphql(check, { id, jobId }, 1)).data;
      if (job?.id !== jobId || !live || live.id !== id) return refundConfirmed ? pending : review;
      const confirmed = confirmedPayment(order, live);
      if (confirmed && live.displayFinancialStatus === "REFUNDED") refundConfirmed = true;
      if (job.done !== true) continue;
      if (!confirmed) return review;
      if (!live.cancelledAt || !Number.isFinite(Date.parse(live.cancelledAt))) break;
      if (live.displayFinancialStatus === "VOIDED") return { success: true, status: "completed" };
      const { amount: refundAmount, currencyCode: refundCurrency } = live.totalRefundedSet.presentmentMoney;
      return { success: true, status: "completed", refundAmount, refundCurrency };
    }
  } catch {
    // The mutation may have succeeded even if the response was lost.
  }
  return refundConfirmed ? pending : review;
}
