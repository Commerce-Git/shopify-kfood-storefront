// Shared by the isolated Next preload and the parent. Never forward an app URL,
// query string, body or headers to a real service.
function profilePath(offset) {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset % 500 || offset > 10000) {
    throw new Error('invalid_offset');
  }
  return '/rest/v1/artist_accounts?select=artist_name,artist_name_en,avatar_url&order=id.asc&offset=' + offset + '&limit=500';
}

const marketPath = '/rest/v1/pricing_markets?select=country&status=eq.active&order=sort_order.asc';

function classify(url, method) {
  if (url.username || url.password || url.hash) throw new Error('blocked_url');
  if (method === 'POST' && url.origin === 'https://fixture.myshopify.com' &&
      /^\/api\/\d{4}-\d{2}\/graphql\.json$/.test(url.pathname) && !url.search) return 'shopify';
  if (method !== 'GET' || url.origin !== 'https://supabase.invalid') throw new Error('blocked_request');
  const offset = url.searchParams.get('offset');
  const expected = new URL(offset === null ? marketPath : profilePath(Number(offset)), url.origin);
  // Compare the full projection, filters and pagination, including duplicate keys.
  url.searchParams.sort();
  expected.searchParams.sort();
  if (url.href !== expected.href) throw new Error('blocked_query');
  return offset === null ? 'markets' : Number(offset);
}

module.exports = { classify, marketPath, profilePath };
