export const marketCookie = 'bs-market';

export function resolveCountry(active: string[], saved?: string, detected?: string | null) {
  for (const candidate of [saved, detected, 'US']) {
    if (candidate && active.includes(candidate)) return candidate;
  }
  if (!active.length) throw new Error('No shipping destinations are available.');
  return active[0];
}

export function countryProductPath(country: string, handle: string) {
  const prefix = /^[a-z]{2}$/i.test(country) ? '/' + country.toLowerCase() : '';
  return prefix + '/product/' + encodeURIComponent(handle);
}

// Next strips internal router prefetch headers before Proxy runs. A link preview
// must render the requested market without changing another tab's preference.
export function isProductPageVisit({ method, headers }: Pick<Request, 'method' | 'headers'>) {
  if (method !== 'GET' || /prefetch|prerender/i.test(
    [headers.get('purpose'), headers.get('sec-purpose')].join(' ')
  )) return false;
  const destination = headers.get('sec-fetch-dest');
  if (destination) return destination === 'document';
  return headers.get('sec-fetch-mode') === 'navigate' || !!headers.get('accept')?.includes('text/html');
}

export const preferenceOptions = { path: '/', maxAge: 31536000, sameSite: 'lax' as const, httpOnly: true };
