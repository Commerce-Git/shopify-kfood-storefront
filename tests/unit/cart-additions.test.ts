import assert from 'node:assert/strict';
import test from 'node:test';
import { checkAdditions, reorderItems } from '../../lib/cart/additions.ts';
import { mergeCartItems } from '../../lib/cart/items.ts';
import { BagDestinationError } from '../../lib/cart/market-prices.ts';
import { countryCache } from '../../lib/markets/country-cache.ts';
import type { MappedOrder } from '../../lib/shopify/admin.ts';

const item = (id: number, quantity = 1) => ({
  title: 'Gift', variantTitle: 'Size ' + id, variantId: 'gid://shopify/ProductVariant/' + id, productHandle: 'gift',
  price: '42', quantity, image: null,
});
const signal = new AbortController().signal;

test('one request checks only selected options and counts existing and repeated units without truncation', async t => {
  const initial = [item(1, 2), item(4)];
  const calls: unknown[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    calls.push(body);
    return Response.json({ country: 'US', prices: [
      { id: item(1).variantId, maxQuantity: 3, amount: '42', quantityExceeded: true, reason: 'QUANTITY_LIMIT' },
      { id: item(2).variantId, maxQuantity: 5, amount: '45' },
      { id: item(3).variantId, maxQuantity: 5, amount: '41' },
    ] });
  });
  const { accepted, skipped, verified, previousPrices } = await checkAdditions('US', initial,
    [item(1), item(2), { ...item(3), price: '$41.00' }, item(1)], signal);
  assert.deepEqual(calls, [{ country: 'US', ids: [1,2,3].map(n => item(n).variantId), quantities: [4,1,1] }]);
  assert.deepEqual(skipped, [{item:item(1, 2), reason:'QUANTITY_LIMIT', limit:3, remaining:1}]);
  assert.deepEqual(verified.map(q => q.id), [1,2,3].map(n => item(n).variantId));
  assert.deepEqual(accepted.map(a => a.price), ['45', '41']);
  assert.deepEqual(previousPrices, { [item(2).variantId]: '42' });
  assert.deepEqual(mergeCartItems(initial, accepted).map(a => a.quantity), [2,1,1,1]);
});

test('reordering retains deleted line names and uses the live price and current product handle', async t => {
  const lines = reorderItems({ lineItems: { edges: [
    {node: { title: 'Gift', quantity: 2, variantId: item(1).variantId, variant: {title:'Red'} }},
    {node: { title: 'Discontinued', quantity: 1, variantId: null, variant: {title:'Blue'} }},
    {node: { title: 'New', quantity: 1, variantId: item(3).variantId, variant: null }},
  ] } } as MappedOrder);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ country:'DE', prices: [
    { id:item(1).variantId, maxQuantity:3, amount:'45.00', productHandle:'current' },
    { id:item(3).variantId, reason:'PRICE_PENDING', issue:'Checking' },
  ] }));
  const { accepted, skipped } = await checkAdditions('DE', [], lines, signal);
  assert.deepEqual(accepted, [{...item(1, 2), price:'45.00', variantTitle:'Red', productHandle:'current', stockLimit:3}]);
  assert.deepEqual(skipped.map(s => [s.item.title, s.item.variantTitle, s.reason]), [
    ['Discontinued', 'Blue', 'UNAVAILABLE'], ['New', '', 'PRICE_PENDING'],
  ]);
});

test('a failed later batch or destination change never returns partial cart mutations', async t => {
  const incoming = Array.from({length: 251}, (_, i) => item(i));
  const before = [item(1000)];
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    if (calls === 1) return Response.json({ country: 'US', prices: incoming.slice(0,250).map(i => ({
      id: i.variantId, amount:'42', maxQuantity:3,
    })) });
    return new Response(null, { status: calls === 2 ? 503 : 409 });
  });
  await assert.rejects(checkAdditions('US', before, incoming, signal), /Price verification failed/);
  await assert.rejects(checkAdditions('US', before, incoming, signal), BagDestinationError);
  assert.deepEqual(before, [item(1000)]);
});

test('country cache joins concurrent cold loads and refreshes after 60s, preserving only good results', async () => {
  let calls = 0;
  let now = 0;
  let offline = true;
  const read = countryCache(async () => {
    calls++;
    if (offline) throw Error('outage');
    return calls < 4 ? ['US', 'DE'] : ['US'];
  }, () => now);
  assert.equal(await read(), null);
  offline = false;
  assert.deepEqual(await Promise.all(Array.from({length: 20}, read)), Array(20).fill(['US','DE']));
  now = 59999;
  for (let i = 0; i < 20; i++) await read();
  assert.equal(calls, 2);
  now++;
  offline = true;
  assert.deepEqual(await read(), ['US','DE']);
  offline = false;
  assert.deepEqual(await read(), ['US']);
  assert.equal(calls, 4);
});

test('a 10,000-option catalog only checks requested IDs, with at most 250 unique options per request', async t => {
  const catalog = Array.from({ length: 10_000 }, (_, i) => item(i + 1));
  const batches: number[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const { ids, quantities, country } = JSON.parse(String(init.body));
    assert.equal(quantities.length, ids.length);
    batches.push(ids.length);
    return Response.json({ country, prices: ids.map((id: string) => ({ id, amount: '42.00', maxQuantity: 5 })) });
  });
  const picks = [catalog[0], catalog[5000], catalog[9999]];
  assert.equal((await checkAdditions('US', [], picks, signal)).accepted.length, 3);
  assert.deepEqual(batches, [3]);
  batches.length = 0;
  const { accepted } = await checkAdditions('US', [], catalog, signal);
  assert.deepEqual(batches, Array(40).fill(250));
  const merged = mergeCartItems(accepted, accepted);
  assert.equal(merged.length, catalog.length);
  assert.ok(merged.every((line, i) => line.quantity === 2 && line.variantId === catalog[i].variantId));
});
