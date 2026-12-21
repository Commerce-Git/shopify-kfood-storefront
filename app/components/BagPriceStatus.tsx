'use client';
import { useCart } from './CartProvider';
import { useMarket } from './MarketProvider';
import { RetryMarket } from './MarketUnavailable';

export function BagPriceStatus() {
  const { pricing, items } = useCart();
  const { country } = useMarket();
  if (!items.length) return null;
  if (!country || pricing.reload) return <div role="status" className="rounded-lg bg-amber-50 px-3 text-sm">
    {pricing.error || 'We couldn’t load shipping destinations.'} Your bag is saved. <RetryMarket />
  </div>;
  if (pricing.checking) return <p role="status">Checking prices and availability…</p>;
  if (!pricing.error && !Object.keys(pricing.issues).length) return null;
  return <div role="status" className="rounded-lg bg-amber-50 p-3 text-sm">
    {pricing.error || 'Review the marked items before checkout.'}{' '}
    <button type="button" className="min-h-11 px-1 underline" onClick={pricing.retry}>Check again</button>
  </div>;
}

export function ItemPriceNotice({ id }: { id: string }) {
  const { pricing, updateQuantity } = useCart();
  const message = pricing.issues[id] || (pricing.priced.has(id) && pricing.changes[id]);
  const target = pricing.corrections[id];
  if (!message) return null;
  return <div className="col-span-full mt-1 flex flex-wrap items-center gap-x-3 text-sm text-amber-900">
    <p role="status">{message}</p>
    {target != null && <button type="button" className="min-h-11 text-balance text-left font-semibold underline underline-offset-4"
      onClick={() => updateQuantity(id, target)}>Update quantity to {target}</button>}
  </div>;
}
