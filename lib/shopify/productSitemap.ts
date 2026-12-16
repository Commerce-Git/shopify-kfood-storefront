import { countryProductPath } from '../markets/selection.ts';
import { storefrontFetch } from './storefront.ts';

type Entry = {
  handle: string;
  createdAt: string;
  updatedAt: string;
  featuredImage: { url: string } | null;
};
type ProductPage = { nodes: Entry[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } };
type Start = { from: string | null; after: string | null };
type Block = { entries: Entry[]; next: Start | null };

// Keep each cache value and each XML response small. Never fetch full descriptions or variants.
const query = `
  query SitemapProducts($country: CountryCode!, $first: Int!, $after: String, $query: String)
    @inContext(country: $country) {
    products(first: $first, after: $after, query: $query, sortKey: CREATED_AT) {
      pageInfo { hasNextPage endCursor }
      nodes { handle createdAt updatedAt featuredImage { url } }
    }
  }`;

export async function readSitemapBlock(country: string, start: Start): Promise<Block> {
  const entries: Entry[] = [];
  const cursors = new Set<string>();
  let after = start.after;
  if (after) cursors.add(after);
  while (entries.length < 1000) {
    const { products }: { products: ProductPage } = await storefrontFetch(query, {
      country, first: Math.min(250, 1000 - entries.length), after,
      query: start.from ? "created_at:>='" + start.from + "'" : null,
    }, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!Array.isArray(products?.nodes) || typeof products.pageInfo?.hasNextPage !== 'boolean') {
      throw Error('Incomplete sitemap response');
    }
    for (const node of products.nodes) {
      if (!node.handle || !Number.isFinite(Date.parse(node.createdAt)) ||
          (start.from && Date.parse(node.createdAt) < Date.parse(start.from))) throw Error('Invalid sitemap product');
      entries.push(node);
    }
    if (!products.pageInfo.hasNextPage) return { entries, next: null };
    after = products.pageInfo.endCursor;
    if (!products.nodes.length || !after || cursors.has(after)) throw Error('Sitemap cursor did not advance');
    cursors.add(after);
  }

  // Start a fresh date-filtered connection to avoid Shopify's deep pagination limit.
  // Move all equal-time rows to the next block, preserving cursor order for bulk imports.
  const from = entries.at(-1)!.createdAt;
  if (from === entries[0].createdAt) return { entries, next: { ...start, after } };
  while (entries.at(-1)?.createdAt === from) entries.pop();
  return { entries, next: { from, after: null } };
}

export async function marketSitemapStarts(country: string, read: typeof readSitemapBlock) {
  const starts: Start[] = [];
  const seen = new Set<string>();
  let start: Start | null = { from: null, after: null };
  while (start) {
    const key = JSON.stringify(start);
    if (seen.has(key)) throw Error('Sitemap block did not advance');
    seen.add(key);
    const block: Block = await read(country, start);
    if (block.entries.length) starts.push(start);
    start = block.next;
  }
  return starts;
}

const xml = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;').replaceAll("'", '&apos;');
const header = '<?xml version="1.0" encoding="UTF-8"?>\n';
const namespace = 'http://www.sitemaps.org/schemas/sitemap/0.9';

export function sitemapIndex(origin: string, markets: { country: string; count: number }[]) {
  const paths = ['/sitemap.xml?pages=1'];
  for (const { country, count } of markets) {
    for (let n = 1; n <= count; n++) paths.push('/sitemap.xml?market=' + country.toLowerCase() + '&part=' + n);
  }
  return header + `<sitemapindex xmlns="${namespace}">` +
    paths.map(path => '<sitemap><loc>' + xml(origin + path) + '</loc></sitemap>').join('\n') + '</sitemapindex>';
}

export function sitemapUrls(urls: { url: string; modified?: string; image?: string }[]) {
  return header + `<urlset xmlns="${namespace}" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">` +
    urls.map(({ url, modified, image }) => '<url><loc>' + xml(url) + '</loc>' +
      (modified ? '<lastmod>' + xml(modified) + '</lastmod>' : '') +
      (image ? '<image:image><image:loc>' + xml(image) + '</image:loc></image:image>' : '') +
      '</url>').join('\n') + '</urlset>';
}

export function productSitemap(origin: string, country: string, entries: Entry[]) {
  return sitemapUrls(entries.map(item => ({
    url: origin + countryProductPath(country, item.handle),
    modified: item.updatedAt,
    image: item.featuredImage?.url ? new URL(item.featuredImage.url, origin).href : undefined,
  })));
}
