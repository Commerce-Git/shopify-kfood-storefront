import { supabaseAdmin } from "@/lib/supabase/admin";

interface WindowState {
  shopify_id: string;
  cancel_until: string | null;
  cancel_pending: boolean;
}

export async function getCancellationWindows(orders: { id: string; processedAt: string }[]) {
  const windows = new Map<string, WindowState>();
  for (let offset = 0; offset < orders.length; offset += 100) {
    const p_orders = orders.slice(offset, offset + 100).map(({ id, processedAt }) => ({ id, processedAt }));
    const { data, error } = await supabaseAdmin.rpc("order_window_states", { p_orders });
    if (error) throw new Error(error.message);
    for (const state of data as WindowState[]) windows.set(state.shopify_id, state);
  }
  return windows;
}
