import { unstable_cache } from 'next/cache';
import { MASTER_COLLECTIONS } from '@/lib/config/collections';
import { siteOrigin } from '@/lib/config/site';
import { activeCountries } from '@/lib/markets/registry';
import { marketSitemapStarts, productSitemap, readSitemapBlock, sitemapIndex, sitemapUrls } from '@/lib/shopify/productSitemap';

// A crawler can request a single part without loading all products again. These snapshots
// are independent of price/stock cache invalidation, which happens on every sale.
const shop = process.env.NEXT_PUBLIC_SHOPIFY_STORE_DOMAIN || '';
const block = unstable_cache(readSitemapBlock, ['sitemap-block-v1', shop], { revalidate: 3600 });
const starts = unstable_cache((country: string) => marketSitemapStarts(country, block),
  ['sitemap-starts-v1', shop], { revalidate: 3600 });

const pages = ['', '/about', '/artists', '/collections', '/faq', '/policies/shipping', '/policies/returns',
  '/policies/privacy', '/policies/terms', ...MASTER_COLLECTIONS.map(c => '/collections/' + c.handle)];

function xml(content: string) {
  return new Response(content, { headers: {
    'Content-Type': 'application/xml; charset=utf-8',
    'Cache-Control': 'public, max-age=0, s-maxage=600, stale-while-revalidate=60',
  } });
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  if (searchParams.get('pages') === '1') {
    return xml(sitemapUrls(pages.map(path => ({ url: siteOrigin + path }))));
  }
  try {
    const countries = await activeCountries();
    if (!countries.length) throw Error('No active markets');
    if (!searchParams.has('market') && !searchParams.has('part')) {
      const markets = await Promise.all(countries.map(async country => ({ country, count: (await starts(country)).length })));
      return xml(sitemapIndex(siteOrigin, markets));
    }
    const country = searchParams.get('market')?.toUpperCase();
    const part = Number(searchParams.get('part'));
    if (!country || !countries.includes(country) || !Number.isSafeInteger(part) || part < 1) {
      return new Response(null, { status: 404 });
    }
    const start = (await starts(country))[part - 1];
    if (!start) return new Response(null, { status: 404 });
    return xml(productSitemap(siteOrigin, country, (await block(country, start)).entries));
  } catch (error) {
    console.error('[sitemap] Catalog unavailable', error);
    return new Response(null, { status: 503, headers: { 'Retry-After': '60', 'Cache-Control': 'no-store' } });
  }
}
