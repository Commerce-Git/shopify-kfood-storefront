export const COMPANION_LIMIT = 2;

export interface CompanionProduct {
  variantId: string;
  productHandle: string;
  title: string;
  variantTitle: string;
  price: string;
  image: {
    url: string;
    altText: string;
    width: number;
    height: number;
  };
  artist: {
    slug: string;
    name: string;
    nameKo?: string;
  };
  storyPitch: string;
}

export interface ArtistToFollow {
  slug: string;
  name: string;
  nameKo?: string;
  craftSummary: string;
}

export interface Recommendations {
  companions: CompanionProduct[];
  artistsToFollow: ArtistToFollow[];
}

export function companionQuery(country: string, items: { productHandle: string }[]) {
  const handles = [...new Set(items.map(item => item.productHandle.trim().toLowerCase()).filter(Boolean))];
  return country && handles.length ? new URLSearchParams({ handles: handles.sort().join(','), country }).toString() : '';
}

// This cache lives only in the browser. Recommendations never authorize a price or a purchase.
export function createCompanionLoader(request: typeof fetch, now = Date.now) {
  const entries = new Map<string, { until: number; promise: Promise<Recommendations> }>();

  return function recommendations(query: string): Promise<Recommendations> {
    const hit = entries.get(query);
    if (hit && hit.until > now()) {
      entries.delete(query);
      entries.set(query, hit);
      return hit.promise;
    }
    entries.delete(query);

    const discard = () => {
      if (entries.get(query)?.promise === promise) entries.delete(query);
    };
    const promise: Promise<Recommendations> = request('/api/cart-companions?' + query, {
      cache: 'no-store', signal: AbortSignal.timeout(10_000),
    }).then(async response => {
      if (!response.ok) throw new Error('Recommendations unavailable');
      const data = await response.json();
      if (!data.success || !Array.isArray(data.companions) || !Array.isArray(data.artistsToFollow)) {
        throw new Error('Incomplete recommendations');
      }
      if (data.cacheable === false) discard();
      return { companions: data.companions, artistsToFollow: data.artistsToFollow };
    }).catch(error => {
      discard();
      throw error;
    });

    // Strict Mode remounts and concurrent reads share this request, including while it is in flight.
    entries.set(query, { until: now() + 60_000, promise });
    if (entries.size > 20) entries.delete(entries.keys().next().value!);
    return promise;
  };
}
