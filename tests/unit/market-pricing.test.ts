import assert from 'node:assert/strict';
import test from 'node:test';
import { countryProductPath, isProductPageVisit, resolveCountry } from '../../lib/markets/selection.ts';
import { GET_PRODUCT_BY_HANDLE, GET_BASE_PRODUCT_BY_HANDLE } from '../../lib/shopify/queries.ts';
import { BagDestinationError, fetchBagPrices } from '../../lib/cart/market-prices.ts';

test('common product links prefer saved active destinations, then location, then the default', () => {
  const active = ['US', 'DE', 'NL', 'SE'];
  assert.equal(resolveCountry(active, 'DE', 'NL'), 'DE');
  assert.equal(resolveCountry(active, 'CA', 'SE'), 'SE');
  assert.equal(resolveCountry(active, undefined, 'CA'), 'US');
  assert.equal(resolveCountry(['NL']), 'NL');
  assert.throws(() => resolveCountry([]));
  assert.equal(countryProductPath('SE', 'blue tote'), '/se/product/blue%20tote');
  assert.equal(countryProductPath('', 'blue tote'), '/product/blue%20tote');
});

test('catalog product pages use a market and the admin base-price receipt stays uncontextualized', () => {
  assert.match(GET_PRODUCT_BY_HANDLE, /@inContext\(country: \$country\)/);
  assert.doesNotMatch(GET_BASE_PRODUCT_BY_HANDLE, /@inContext|\$country/);
});

test('only an actual product document visit can save a destination, even when Next strips router headers', () => {
  const visit = (headers: Record<string,string>, method = 'GET') => isProductPageVisit({method, headers: new Headers(headers)});
  assert.equal(visit({'sec-fetch-dest':'document'}), true);
  assert.equal(visit({accept:'text/html,application/xhtml+xml'}), true);
  assert.equal(visit({'sec-fetch-mode':'navigate'}), true);
  assert.equal(visit({'sec-fetch-dest':'empty', accept:'*/*'}), false);
  assert.equal(visit({accept:'*/*'}), false);
  assert.equal(visit({'sec-fetch-dest':'document', 'sec-purpose':'prefetch;prerender'}), false);
  assert.equal(visit({purpose:'prefetch', accept:'text/html'}), false);
  assert.equal(visit({accept:'text/html'}, 'HEAD'), false);
});

test('a mismatched country or variant cannot validate a bag', async t => {
  const responses = [
    { country: 'DE', prices: [{ id: 'a', amount: '46' }] },
    { country: 'US', prices: [{ id: 'b', amount: '32' }] },
    { country: 'US', prices: [] },
    { country: 'US', prices: [{ id: 'a', amount: '32' }] },
  ];
  t.mock.method(globalThis, 'fetch', async () => Response.json(responses.shift()));
  const request = () => fetchBagPrices('US', ['a'], new AbortController().signal);
  await assert.rejects(request);
  await assert.rejects(request);
  await assert.rejects(request);
  assert.deepEqual(await request(), [{ id: 'a', amount: '32' }]);
});

test('bag batches preserve the requested quantity of every line past the 250 item boundary', async t => {
  const ids = Array.from({length: 251}, (_, i) => String(i));
  const quantities = ids.map((_, index) => index + 1);
  const batches: number[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    batches.push(body.ids.length);
    assert.equal(init.cache, 'no-store');
    assert.deepEqual(body.quantities, body.ids.map((id: string) => Number(id) + 1));
    return Response.json({ country: 'US', prices: body.ids.map((id: string) => ({ id, amount:'23', maxQuantity: 300 })) });
  });
  const result = await fetchBagPrices('US', ids, new AbortController().signal, quantities);
  assert.deepEqual(result.map(q => q.id), ids);
  assert.deepEqual(batches, [250, 1]);
});

test('a checkout quantity requires a complete price and a valid stock limit or an explicit issue', async t => {
  const invalid = [{}, {amount: '22'}, {amount: '22', maxQuantity: 0}, {amount: '22', maxQuantity: 1.5},
    {amount: '0', maxQuantity: 1}, {amount: 'bad', maxQuantity: 1}];
  const responses = [...invalid, { issue: 'Unavailable.' }];
  t.mock.method(globalThis, 'fetch', async () => Response.json({ country: 'US', prices: [{ id: 'a', ...responses.shift() }] }));
  const request = (quantities = [1]) => fetchBagPrices('US', ['a'], new AbortController().signal, quantities);
  for (const values of [[], [0], [-1], [1.5], [1, 2]]) await assert.rejects(request(values));
  for (let i = 0; i < invalid.length; i++) await assert.rejects(request());
  assert.deepEqual(await request(), [{id: 'a', issue: 'Unavailable.'}]);
});

test('only destination errors require the shared layout to reload', async t => {
  const responses = [Response.json({}, {status: 409}), Response.json({code: 'MARKET_UNAVAILABLE'}, {status: 503}),
    new Response('Temporary server error', {status: 503})];
  t.mock.method(globalThis, 'fetch', async () => responses.shift());
  const request = () => fetchBagPrices('US', ['a'], new AbortController().signal, [1]);
  await assert.rejects(request(), BagDestinationError);
  await assert.rejects(request(), BagDestinationError);
  await assert.rejects(request(), /Price verification failed/);
});
