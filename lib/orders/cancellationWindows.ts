import { supabaseAdmin } from "@/lib/supabase/admin";

interface WindowState {
  shopify_id: string;
  cancel_until: string | null;
  cancel_pending: boolean;
}

type Purchase = { id: string; processedAt: string; cancelledAt?: string | null };

export async function getCancellationWindows(orders: Purchase[]) {
  const windows = new Map<string, WindowState>();
  // The RPC takes a lock per order and can persist the purchase deadline. A final
  // cancellation needs neither. Keep refunds without cancelledAt for pending reconciliation.
  const pending = new Map<string, string>();
  for (const order of orders) {
    if (!order.cancelledAt && Number.isFinite(Date.parse(order.processedAt))) {
      pending.set(order.id, order.processedAt);
    }
  }
  const purchases = Array.from(pending, ([id, processedAt]) => ({ id, processedAt }));
  for (let offset = 0; offset < purchases.length; offset += 100) {
    const p_orders = purchases.slice(offset, offset + 100);
    const requested = new Set(p_orders.map(order => order.id));
    const { data, error } = await supabaseAdmin.rpc("order_window_states", { p_orders });
    if (error || !Array.isArray(data)) throw new Error("Order checks unavailable");
    for (const state of data as WindowState[]) {
      if (!state || !requested.delete(state.shopify_id) || typeof state.cancel_pending !== "boolean" ||
          (state.cancel_until !== null && (typeof state.cancel_until !== "string" ||
            !Number.isFinite(Date.parse(state.cancel_until))))) {
        throw new Error("Invalid order check");
      }
      windows.set(state.shopify_id, state);
    }
  }
  return windows;
}
