import type { CartItem } from '../shopify/types.ts';

/** Parse a positive USD unit price without multiplying a floating point value.
 * Shopify can pad decimals with zeros. Never round a sub-cent price into a sale. */
export function usdCents(amount: unknown): number | null {
  if (typeof amount !== 'string') return null;
  const match = /^(\d+)(?:\.(\d{1,2})0*)?$/.exec(amount);
  if (!match) return null;
  const cents = Number(match[1] + (match[2] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

export function lineCents(price: string | undefined, quantity: number): number | null {
  const cents = usdCents(price);
  if (cents === null || !Number.isSafeInteger(quantity) || quantity < 1) return null;
  const total = cents * quantity;
  return Number.isSafeInteger(total) ? total : null;
}

export function cartSubtotalCents(items: Pick<CartItem, 'price' | 'quantity'>[]): number | null {
  let sum = 0;
  for (const item of items) {
    const line = lineCents(item.price, item.quantity);
    if (line === null || !Number.isSafeInteger(sum + line)) return null;
    sum += line;
  }
  return sum;
}

export function formatUsd(cents: number | null): string {
  if (cents === null) return '—';
  const digits = String(cents).padStart(3, '0');
  return '$' + digits.slice(0, -2) + '.' + digits.slice(-2);
}
