export type BagQuote = {
  id: string;
  amount?: string;
  maxQuantity?: number;
  quantityExceeded?: boolean;
  issue?: string;
};

export class BagDestinationError extends Error {}

export async function fetchBagPrices(country: string, ids: string[], signal: AbortSignal, quantities?: number[]): Promise<BagQuote[]> {
  if (!country || new Set(ids).size !== ids.length ||
      (quantities && (quantities.length !== ids.length || quantities.some(q => !Number.isSafeInteger(q) || q < 1)))) {
    throw new Error('Invalid bag items.');
  }
  const prices: BagQuote[] = [];
  for (let i = 0; i < ids.length; i += 250) {
    const batch = ids.slice(i, i + 250);
    const response = await fetch('/api/market/cart-prices', {
      method: 'POST', cache: 'no-store', signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ country, ids: batch, quantities: quantities?.slice(i, i + 250) }),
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
            typeof quote.amount !== 'string' || !Number.isFinite(Number(quote.amount)) || Number(quote.amount) <= 0)))) {
      throw new Error('Incomplete bag prices.');
    }
    prices.push(...result.prices);
  }
  return prices;
}
