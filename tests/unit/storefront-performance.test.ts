import test from 'node:test';
import assert from 'node:assert/strict';
import { groupProductsIntoShelves } from '../../lib/config/collections.ts';
import type { ShelfProduct } from '../../lib/shopify/types.ts';
import { groupStudios, type ArtistAccount } from '../../lib/artists.ts';
import { directoryHref, directoryPage, otherMakers, spotlightPage } from '../../lib/artist-pages.ts';
import { companionQuery, createCompanionLoader } from '../../lib/cart/companions.ts';
import { GET_ALL_PRODUCTS, GET_COLLECTION_BY_HANDLE, GET_SHELF_PRODUCTS } from '../../lib/shopify/queries.ts';

function profiles(count: number): ArtistAccount[] {
  return Array.from({ length: count }, (_, i) => {
    const id = String(count - i).padStart(5, '0');
    return { artist_name: '작가 ' + id, artist_name_en: 'Studio ' + id, avatar_url: null };
  });
}

test('all 10,000 public makers appear once and in the original order in both pagers', () => {
  const accounts = profiles(10000);
  const directory = groupStudios([
    { artist_name: '📋 관리자 모드 (전체 상품)', artist_name_en: null, avatar_url: null },
    ...accounts, accounts[14], { artist_name: 'hidden', artist_name_en: '__ALL__', avatar_url: null },
  ]);
  const expected = accounts.map(a => a.artist_name).reverse();
  const spotlight: string[] = [];
  let cursor: string | null = null;
  do {
    const next = spotlightPage(directory, cursor);
    assert.ok(next);
    assert.equal(next.artists.length, Math.min(12, 10000 - spotlight.length));
    spotlight.push(...next.artists.map(p => p.name));
    assert.ok(spotlight.length <= 10000);
    cursor = next.nextAfter;
  } while (cursor);
  assert.deepEqual(spotlight, expected);
  const pages: string[] = [];
  for (let i = 1; i <= 209; i++) {
    const page = directoryPage(directory, { page: String(i) });
    assert.equal(page.page, i);
    assert.equal(page.pageCount, 209);
    assert.equal(page.offset, pages.length);
    assert.equal(page.artists.length, i === 209 ? 16 : 48);
    pages.push(...page.artists.map(p => p.name));
  }
  assert.deepEqual(pages, expected);
});

test('spotlight ends at exact boundaries and only accepts current primary slugs', () => {
  assert.deepEqual(spotlightPage(groupStudios([])), { artists: [], nextAfter: null });
  const exact = groupStudios(profiles(12));
  assert.equal(spotlightPage(exact)?.nextAfter, null);
  const first = groupStudios(profiles(13));
  const cursor = spotlightPage(first)?.nextAfter;
  assert.equal(cursor, '작가-00012');
  assert.ok(first.bySlug.has('studio-00012'));
  assert.equal(spotlightPage(first, 'studio-00012'), null);
  assert.equal(spotlightPage(first, 'deleted'), null);
  const updated = groupStudios([...profiles(13), {artist_name:'A',artist_name_en:null,avatar_url:null}]);
  assert.deepEqual(spotlightPage(updated, cursor)?.artists.map(a => a.name), ['작가 00013']);
  assert.equal(spotlightPage(groupStudios(profiles(11)), cursor), null);
});

test('each public maker is linked from the same number of other detail pages in directory order', () => {
  for (const count of [1, 2, 12, 13, 25, 115]) {
    const directory = groupStudios(profiles(count));
    const expected = Math.min(12, count - 1);
    const incoming = new Map<string, number>();
    for (const [index, studio] of directory.studios.entries()) {
      const suggestions = otherMakers(directory, studio);
      assert.equal(suggestions.length, expected);
      assert.equal(new Set(suggestions).size, expected);
      for (const [i, other] of suggestions.entries()) {
        assert.notEqual(other.slug, studio.profile.slug);
        assert.equal(other, directory.studios[(index + i + 1) % count].profile);
        incoming.set(other.slug, (incoming.get(other.slug) ?? 0) + 1);
      }
    }
    for (const studio of directory.studios) assert.equal(incoming.get(studio.profile.slug) ?? 0, expected);
  }
});

test('directory lookup filters before paginating, retains both languages and uses safe canonical links', () => {
  const directory = groupStudios(profiles(115));
  assert.equal(directoryPage(directory, {q:'  STudIO 00114 '}).artists[0].name, '작가 00114');
  assert.equal(directoryPage(directory, {q:'작가 00115'}).artists[0].nameEn, 'Studio 00115');
  assert.equal(directoryPage(directory, {q:'south koREA'}).total, 115);
  const match = directoryPage(directory, {q:'studio 000', page:'200'});
  assert.equal(match.total, 99);
  assert.equal(match.page, 3);
  assert.equal(match.artists[0].name, '작가 00097');
  assert.equal(directoryPage(directory, {q:'unknown', page:'4'}).page, 1);
  for (const page of ['0', '2.5', '-2', '2e1', 'Infinity', '9'.repeat(320), ['3','2']]) {
    assert.equal(directoryPage(directory, {page}).page, 1);
  }
  assert.equal(directoryPage(directory, {q:['test', 'other']}).total, 115);
  assert.equal(directoryPage(directory, {q:'x'.repeat(140)}).query.length, 100);
  assert.equal(directoryHref('  '), '/artists');
  assert.equal(directoryHref(' a & b ', 2), '/artists?q=a+%26+b&page=2');
});

test('list cards and home shelf avoid product detail fields but retain destination and ordering', () => {
  for (const query of [GET_ALL_PRODUCTS, GET_COLLECTION_BY_HANDLE, GET_SHELF_PRODUCTS]) {
    assert.match(query, /@inContext\(country: \$country\)/);
    assert.match(query, /images\(first: 1\)/);
    assert.match(query, /availableForSale/);
    assert.doesNotMatch(query, /description|compareAtPrice|quantityAvailable|selectedOptions|maxVariantPrice/);
  }
  for (const query of [GET_ALL_PRODUCTS, GET_COLLECTION_BY_HANDLE]) {
    assert.match(query, /minVariantPrice/);
    assert.match(query, /pageInfo/);
    assert.doesNotMatch(query, /variants\(|vendor|tags|productType/);
  }
  assert.match(GET_SHELF_PRODUCTS, /variants\(first: 1\)/);
  assert.match(GET_SHELF_PRODUCTS, /vendor/);
  assert.match(GET_SHELF_PRODUCTS, /sortKey: CREATED_AT, reverse: true/);
});

test('shelves preserve market currency and do not advertise missing prices as zero', () => {
  function product(id: string, amount?: string): ShelfProduct {
    return {
      id, handle: id, title: 'Cotton Pouch', productType: 'Bags & Pouches',
      images: {edges: []}, tags: [], vendor: 'Shop', availableForSale: true,
      variants: { edges: amount === undefined ? [] : [{ node: {
        id, title: 'Blue', availableForSale: true, price: { currencyCode: 'EUR', amount },
      } }] },
    };
  }
  const [shelf] = groupProductsIntoShelves([product('1', '39.9'),product('2'),product('3','nan')]);
  assert.deepEqual(shelf.items.map(item => item.price), ['EUR 39.90', null, null]);
  assert.deepEqual(shelf.items.map(item => item.id), ['1', '2', '3']);
});

const ok = { success: true, companions: [], artistsToFollow: [] };
test('recommendations key on destination and distinct handles, share pending reads and expire at 60 s', async () => {
  const items = [{ productHandle: 'B', quantity: 2 }, { productHandle: ' a ', quantity: 1 }];
  const query = companionQuery('US', items);
  assert.equal(query, companionQuery('US', [items[1], items[0], items[1]]));
  assert.equal(query, companionQuery('US', items.map(item => ({...item, quantity: 7}))));
  assert.equal(companionQuery('US', []), '');
  assert.equal(companionQuery('', items), '');
  let now = 0;
  let calls = 0;
  const load = createCompanionLoader(async (_, options) => {
    assert.equal(options?.cache, 'no-store');
    calls++;
    return Response.json(ok);
  }, () => now);
  const pending = load(query);
  assert.equal(load(query), pending);
  await pending;
  now = 59999;
  await load(query);
  assert.equal(calls, 1);
  await load(companionQuery('DE', items));
  assert.equal(calls, 2);
  now = 60000;
  await load(query);
  assert.equal(calls, 3);
});

test('recommendations evict the least recently used of 20 entries, and retry failed or degraded reads', async () => {
  const results = [
    Response.json({}, { status: 503 }), Response.json({ success: true }),
    Response.json({ ...ok, cacheable: false }), Response.json(ok),
  ];
  let count = 0;
  const load = createCompanionLoader(async () => {
    count++;
    return results.shift() ?? Response.json(ok);
  });
  await assert.rejects(load('0'));
  await assert.rejects(load('0'));
  await load('0');
  await load('0');
  assert.equal(count, 4);
  for (let i = 1; i < 20; i++) await load(String(i));
  await load('0');
  await load('20');
  await load('0');
  assert.equal(count, 24);
  await load('1');
  assert.equal(count, 25);
});
