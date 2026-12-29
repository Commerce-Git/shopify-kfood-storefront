import { usdCents } from './money.ts';

export const SHOPIFY_LINE_LIMIT = 250;

export type SaleIssue = 'PRICE_PENDING' | 'SOLD_OUT' | 'UNAVAILABLE' | 'CHECK_FAILED' | 'QUANTITY_LIMIT';
export type BagQuote = {
  id: string;
  amount?: string;
  maxQuantity?: number;
  quantityExceeded?: boolean;
  reason?: SaleIssue;
  issue?: string;
  productHandle?: string;
};

export const saleMessage = {
  PRICE_PENDING: 'Price is being confirmed for this destination.',
  SOLD_OUT: 'Sold out.',
  UNAVAILABLE: 'Unavailable for this destination.',
  CHECK_FAILED: 'We couldn’t confirm availability. Please try again.',
} as const;

export function isUsdAmount(amount: unknown): amount is string {
  return usdCents(amount) !== null;
}

export function canBuy(quote?: BagQuote) {
  return !!quote && isUsdAmount(quote.amount) && !quote.issue && !quote.reason && !quote.quantityExceeded &&
    Number.isSafeInteger(quote.maxQuantity) && (quote.maxQuantity ?? 0) > 0;
}

export class BagDestinationError extends Error {}

export async function fetchBagPrices(country: string, ids: string[], signal: AbortSignal, quantities?: number[]): Promise<BagQuote[]> {
  if (!country || new Set(ids).size !== ids.length ||
      (quantities && (quantities.length !== ids.length || quantities.some(q => !Number.isSafeInteger(q) || q < 1)))) {
    throw new Error('Invalid bag items.');
  }
  const prices: BagQuote[] = [];
  for (let i = 0; i < ids.length; i += SHOPIFY_LINE_LIMIT) {
    const batch = ids.slice(i, i + SHOPIFY_LINE_LIMIT);
    const response = await fetch('/api/market/cart-prices', {
      method: 'POST', cache: 'no-store', signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ country, ids: batch, quantities: quantities?.slice(i, i + SHOPIFY_LINE_LIMIT) }),
    });
    if (response.status === 409) throw new BagDestinationError('Your shipping destination changed.');
    if (!response.ok) {
      if (response.status === 503 && (await response.json().catch(() => null))?.code === 'MARKET_UNAVAILABLE') {
        throw new BagDestinationError('We couldn’t load shipping destinations.');
      }
      throw new Error('Price verification failed.');
    }
    const result = await response.json();
    if (result.country !== country || !Array.isArray(result.prices) || result.prices.length !== batch.length ||
        result.prices.some((quote: BagQuote | null, index: number) => !quote || quote.id !== batch[index] ||
          (quantities && !quote.issue && (quote.maxQuantity == null || !Number.isSafeInteger(quote.maxQuantity) || quote.maxQuantity < 1 ||
            !isUsdAmount(quote.amount))))) {
      throw new Error('Incomplete bag prices.');
    }
    prices.push(...result.prices);
  }
  return prices;
}
