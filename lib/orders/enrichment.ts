import { supabaseAdmin } from '@/lib/supabase/admin';
import type { MappedOrder } from '@/lib/shopify/admin';
import { getArtistSlug } from '@/lib/artists';
import { artistDirectory } from '@/lib/artist-directory';
import { aggregateArtistStatus } from './status';
import { canShowShipping } from './orderStatus';
import type { BuyerShipment } from './shipments';

type Preparation = { shopify_order_id: string; artist_name: string | null; status: string | null };
async function readPreparation(ids: string[]) {
  const rows: Preparation[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await supabaseAdmin
      .from('artist_orders')
      .select('shopify_order_id,artist_name,status')
      .in('shopify_order_id', ids)
      .order('id')
      .range(offset, offset + 499)
      .returns<Preparation[]>();
    if (error || !data) return [];
    rows.push(...data);
    if (data.length < 500) return rows;
  }
}

// Both order endpoints call this only after verifying the buyer and each Shopify order's email.
export async function getOrderProgress(orders: MappedOrder[]) {
  const preparation = new Map<string, Record<string, string>>();
  const shipments = new Map<string, BuyerShipment[]>();
  const ids = orders.filter(canShowShipping).map((o) => o.id);
  const directory = ids.length ? artistDirectory() : null;
  for (let i = 0; i < ids.length; i += 100) {
    const batch = ids.slice(i, i + 100);
    const requested = new Set(batch);
    const [prep, result] = await Promise.allSettled([
      readPreparation(batch),
      supabaseAdmin.rpc('buyer_shipments', { p_ids: batch }),
    ]);
    const lines = prep.status === 'fulfilled' ? prep.value : [];
    const data = result.status === 'fulfilled' && !result.value.error ? result.value.data : null;
    if (Array.isArray(data)) {
      for (const id of batch) shipments.set(id, []);
      for (const parcel of data as BuyerShipment[]) {
        if (parcel && requested.has(parcel.orderId)) shipments.get(parcel.orderId)?.push(parcel);
      }
    } else {
      console.warn('[orders] Parcel status unavailable. Showing verified Shopify dispatch only.');
    }
    for (const row of lines) {
      if (!requested.has(row.shopify_order_id)) continue;
      const status = row.status?.toLowerCase().trim();
      if (!status || status === 'cancelled' || !row.artist_name) continue;
      const group: Record<string, string> = preparation.get(row.shopify_order_id) ?? Object.create(null);
      const name = row.artist_name.trim().toLowerCase();
      for (const key of [name, getArtistSlug(row.artist_name)]) {
        if (key) group[key] = aggregateArtistStatus([group[key] || status, status]);
      }
      preparation.set(row.shopify_order_id, group);
    }
  }
  return { preparation, shipments, directory: await directory };
}
