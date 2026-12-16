import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { marketSitemapStarts, productSitemap, readSitemapBlock, sitemapIndex } from '../../lib/shopify/productSitemap.ts';

process.env.NEXT_PUBLIC_SHOPIFY_STORE_DOMAIN = 'unit-test.myshopify.com';
process.env.NEXT_PUBLIC_SHOPIFY_STOREFRONT_TOKEN = 'test';
const origin = 'https://blankseoul.com';
const uuid = '56111ac3-6fd7-4cbe-9c4e-cec41a05a88c';

function catalog(t: TestContext, count: number, group: number) {
  const items = Array.from({ length: count }, (_, i) => ({
    handle: i === 0 ? uuid : i === 1 ? 'bs-' + uuid : 'studio-' + i,
    createdAt: new Date(Date.UTC(2026,0,1) + Math.floor(i / group)*1000).toISOString(),
    updatedAt: '2026-12-12T00:00:00Z',
    featuredImage: i ? null : { url: 'https://cdn.example.com/image.jpg?a=1&b=2' },
  }));
  t.mock.method(globalThis, 'fetch', async (_input: unknown, init: RequestInit) => {
    const { query, variables } = JSON.parse(String(init.body));
    assert.match(query, /@inContext\(country: \$country\)/);
    assert.match(query, /sortKey: CREATED_AT/);
    assert.doesNotMatch(query, /variants|descriptionHtml/);
    const { country, first, after } = variables;
    assert.ok(first <= 250 && first > 0);
    const from = variables.query?.match(/^created_at:>='(.*)'$/)?.[1];
    const offset = Number(after || 0);
    assert.ok(offset < 25000);
    const begin = offset + (from ? items.findIndex(item => item.createdAt >= from) : 0);
    const end = Math.min(items.length - (country === 'DE' ? 1 : 0), begin + first);
    return Response.json({ data: { products: {
      nodes: items.slice(begin, end),
      pageInfo: { hasNextPage: end < items.length - (country === 'DE' ? 1 : 0), endCursor: String(offset + end - begin) },
    } } });
  });
  return items;
}

test('all public URLs in four markets, including UUID, legacy and image URLs, survive sitemap splitting', async t => {
  const items = catalog(t, 10001, 7);
  const markets = [];
  for (const country of ['US','DE','NL','SE']) {
    const starts = await marketSitemapStarts(country,readSitemapBlock);
    markets.push({ country, count: starts.length });
    const urls: string[] = [];
    for (const start of starts) {
      const block = await readSitemapBlock(country,start);
      assert.ok(block.entries.length <= 1000);
      const xml = productSitemap(origin,country,block.entries);
      if (start === starts[0]) {
        assert.match(xml, /image.jpg\?a=1&amp;b=2/);
        assert.match(xml, /<lastmod>2026-12-12T00:00:00Z<\/lastmod>/);
      }
      urls.push(...Array.from(xml.matchAll(/<loc>([^<]+)<\/loc>/g), match => match[1]));
    }
    const offered = country==='DE' ? items.slice(0,-1) : items;
    assert.deepEqual(urls, offered.map(item => origin+'/'+country.toLowerCase()+'/product/'+item.handle));
  }
  const index = sitemapIndex(origin,markets);
  assert.equal(index.match(/<sitemap>/g)?.length,1+markets.reduce((sum,market)=>sum+market.count,0));
  assert.match(index,/market=us&amp;part=11/);
});

test('a bulk import spanning multiple parts continues by cursor until a new timestamp', async t => {
  const source = catalog(t, 26010, 2100);
  const starts = await marketSitemapStarts('US',readSitemapBlock);
  assert.ok(starts.some(s => s.after));
  assert.ok(starts.some(s => s.from));
  const blocks = await Promise.all(starts.map(s => readSitemapBlock('US', s)));
  assert.deepEqual(blocks.flatMap(b => b.entries.map(item => item.handle)),source.map(item => item.handle));
});

test('empty catalogs produce no part, broken pages and stalled cursors cannot silently truncate the index', async t => {
  const page = (nodes: unknown[], hasNextPage: boolean) => Response.json({data:{ products:{
    nodes, pageInfo:{ hasNextPage, endCursor:'stuck' },
  } }});
  const fetch = t.mock.method(globalThis,'fetch',async () => page([],false));
  assert.deepEqual(await marketSitemapStarts('SE',readSitemapBlock),[]);
  fetch.mock.mockImplementation(async () => page([{ handle:uuid, createdAt:'2026-01-01T00:00:00Z' }],true));
  await assert.rejects(marketSitemapStarts('SE',readSitemapBlock),/cursor/);
  fetch.mock.mockImplementation(async () => new Response(null,{status:503}));
  await assert.rejects(marketSitemapStarts('US',readSitemapBlock),/503/);
});
