// Proxy instances do not share Next's data cache. Cache only public country
// codes, never a visitor's selection, a failed lookup, or permission to buy.
export function countryCache(load: () => Promise<string[]>, now = Date.now) {
  let good: string[] | null = null;
  let expiresAt = 0;
  let pending: Promise<string[] | null> | undefined;
  return () => {
    if (good && now() < expiresAt) return Promise.resolve(good);
    pending ??= load().then(countries => {
      good = countries;
      expiresAt = now() + 60_000;
      return good;
    }).catch(() => good).finally(() => { pending = undefined; });
    return pending;
  };
}
