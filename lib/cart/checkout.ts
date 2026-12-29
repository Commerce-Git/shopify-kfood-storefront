import type { CartItem } from '../shopify/types.ts';
import { BagDestinationError, SHOPIFY_LINE_LIMIT } from './market-prices.ts';
import { usdCents } from './money.ts';

export interface CheckoutResponse {
  cartCreate: {
    cart: null | {
      id: string;
      checkoutUrl: string;
      buyerIdentity: { countryCode: string | null };
      discountCodes?: { code: string; applicable: boolean }[];
      lines: { pageInfo: { hasNextPage: boolean }; edges: { node: { quantity: number; merchandise: { id: string; price?: { amount: string; currencyCode: string } } } }[] };
    };
    userErrors: { message: string }[];
    warnings: { message: string }[];
  };
}

export class CheckoutError extends Error {}
export class CartChangedError extends CheckoutError {}

export function checkoutIssue(lineCount: number, subtotalCents: number | null): string | null {
  if (lineCount > SHOPIFY_LINE_LIMIT) {
    return `You can check out with up to ${SHOPIFY_LINE_LIMIT} different items or options at a time. Please remove some to continue.`;
  }
  if (subtotalCents === null) return 'We couldn’t calculate your total. Check your items and quantities.';
  return null;
}

// The page also guards rapid clicks synchronously. Do not queue a second checkout in another tab.
export async function withCheckoutLock(run: () => Promise<void>) {
  const locks = globalThis.navigator?.locks;
  if (!locks) return run();
  await locks.request('blank-seoul-checkout', { ifAvailable: true }, async lock => {
    if (!lock) throw new CheckoutError('Checkout is already in progress in another tab. Please check that tab.');
    await run();
  });
}

export async function confirmCheckoutCountry(expected: string, signal: AbortSignal) {
  const response = await fetch('/api/market', { cache: 'no-store', signal });
  if (!response.ok) throw new CheckoutError('We couldn’t confirm your shipping destination. Please try again.');
  const market = await response.json();
  if (market?.country !== expected) throw new BagDestinationError('Your shipping destination changed.');
}

export function checkoutErrorMessage(error: unknown): string {
  if (error instanceof CheckoutError) return error.message;
  if (error instanceof Error && error.name === 'TimeoutError') {
    return 'Checkout is taking longer than expected. Please try again. Your bag has been kept.';
  }
  return 'We couldn’t connect to checkout. Please try again. Your bag has been kept.';
}

/** Never discard local items when Shopify accepted only part of the requested cart. */
export function checkoutDestination(data: CheckoutResponse, items: CartItem[], country: string, coupon: string | null): string {
  const { cart, userErrors, warnings } = data.cartCreate;
  if (userErrors.length) throw new CheckoutError(userErrors[0].message);
  if (!cart?.checkoutUrl) throw new CheckoutError('Checkout is temporarily unavailable. Please try again.');
  if (warnings?.length) throw new CartChangedError(warnings.map(warning => warning.message).join(' '));
  if (!country || cart.buyerIdentity?.countryCode !== country) {
    throw new BagDestinationError('We couldn’t confirm your shipping destination.');
  }
  const quantities = new Map<string, number>();
  const expectedPrices = new Map(items.map(item => [item.variantId, usdCents(item.price)]));
  for (const { node } of cart.lines.edges) {
    const { merchandise, quantity } = node;
    if (!Number.isSafeInteger(quantity) || quantity < 1) throw new CartChangedError('Availability has changed. Review your bag.');
    quantities.set(merchandise.id, (quantities.get(merchandise.id) ?? 0) + quantity);
  }
  if (cart.lines.pageInfo.hasNextPage || quantities.size !== items.length || expectedPrices.size !== items.length ||
      items.some(item => quantities.get(item.variantId) !== item.quantity)) {
    throw new CartChangedError('Availability has changed. Review your items and quantities before trying again. Your bag has been kept.');
  }
  if (coupon && !cart.discountCodes?.some(discount => discount.code.toLowerCase() === coupon.toLowerCase() && discount.applicable)) {
    throw new CheckoutError('This coupon cannot be applied to your bag. Remove it or choose another coupon.');
  }
  for (const { node: { merchandise } } of cart.lines.edges) {
    const amount = usdCents(merchandise.price?.amount);
    if (merchandise.price?.currencyCode !== 'USD' || amount === null || amount !== expectedPrices.get(merchandise.id)) {
      throw new CartChangedError('Prices changed. Review your bag before continuing.');
    }
  }
  const url = new URL(cart.checkoutUrl);
  if (url.protocol !== 'https:') throw new CheckoutError('Checkout is temporarily unavailable. Please try again.');
  return url.href;
}
