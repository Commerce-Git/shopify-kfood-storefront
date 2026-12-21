import { cookies, headers } from 'next/headers';
import { cache } from 'react';
import { activeCountries } from './registry';
import { marketCookie, resolveCountry } from './selection';

export const requestMarket = cache(async () => {
  const [countries, jar, requestHeaders] = await Promise.all([activeCountries(), cookies(), headers()]);
  if (!countries) return null;
  const detected = process.env.VERCEL === '1' ? requestHeaders.get('x-vercel-ip-country') : null;
  const country = resolveCountry(countries, jar.get(marketCookie)?.value, detected);
  // The proxy and page can refresh on different instances. Never silently
  // substitute a different country's prices on a country-specific address.
  const requested = requestHeaders.get('x-bs-product-country');
  if (requested && requested !== country) return null;
  return { countries, country };
});
