import assert from 'node:assert/strict';
import path from 'node:path';
import account from './account-fixtures.cjs';

const origin = 'http://localhost:3021';
const prices = '/api/market/cart-prices';
const bag = 'blank-seoul-cart';

// Exercise the real Next pages and bag endpoint. Only upstream services are replaced.
export async function checkMarketAvailability({ check, browser, variants, output, setScenario, routeFixture, errors, checkoutCount }) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.on('pageerror', error => errors.push(error.message));
  const lookups = [];
  await context.route('**/*', route => {
    if (route.request().url() === origin + prices) {
      lookups.push(route.request().postDataJSON());
      return route.continue();
    }
    return routeFixture(route);
  });
  const ids = variants.map(v => v.id);
  const read = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), bag);
  const visit = async route => {
    // Disconnect the previous page's Fast Refresh socket before compiling the next route.
    if (process.env.PURCHASE_TEST_WEBPACK === '1') await page.goto('about:blank');
    const response = await page.goto(origin + route);
    assert.equal(response.status(), 200, route);
  };
  const buy = label => page.getByRole('button', { name: label, exact: true });
  const mobile = buy('Checkout →');
  const desktop = buy('Continue to checkout →');
  const correction = buy('Update quantity to 2');
  const retry = buy('Check again');
  const calls = checkoutCount();
  try {
    await check('A cold destination outage leaves account and policies accessible and does not choose a fallback country', async () => {
      const message = 'We couldn’t load shipping destinations';
      await visit('/');
      await page.getByRole('heading', { name: message }).waitFor();
      await buy('Shipping destinations unavailable').waitFor();
      await page.screenshot({ path: path.join(output, 'market-outage.png') });
      setScenario('market-empty');
      for (const route of ['/policies/privacy', '/account']) {
        await visit(route);
        assert.equal(await page.getByRole('heading', { name: message }).count(), 0);
      }
      for (const route of ['/collections', '/collections/bags-pouches', '/search?q=pouch', '/artists',
        '/artists/qa-studio', '/product/qa-pouch-1', '/wishlist']) {
        await visit(route);
        await page.getByRole('heading', { name: message }).waitFor();
        assert.equal(await page.locator('[data-market-variant]').count(), 0);
        if (route.startsWith('/artists')) {
          assert.equal(await page.locator('main a[href^="/artists/"]').count(), 0);
          assert.equal(await page.getByRole('heading', { name: 'QA Studio', exact: true }).count(), 0);
        }
      }
      const responses = await Promise.all([
        context.request.get(origin + '/api/market'),
        context.request.post(origin + '/api/market', { data: { country: 'DE' } }),
        context.request.post(origin + prices, { data: { country: 'US', ids } }),
        context.request.get(origin + '/api/artists/spotlight'),
        context.request.get(origin + '/api/wishlist-products?items=qa-pouch-1'),
        context.request.get(origin + '/api/cart-companions?handles=qa-pouch-1'),
        context.request.get(origin + '/product/by-id/1', { maxRedirects: 0 }),
        context.request.get(origin + '/sitemap.xml'),
        context.request.get(origin + '/de/product/qa-pouch-1'),
      ]);
      for (const res of responses) {
        assert.equal(res.status(), 503, res.url());
        assert.match(res.headers()['cache-control'], /no-store/);
        assert.ok(!res.headers()['set-cookie']?.includes('bs-market'));
      }
      assert.match(await responses.at(-1).text(), /Try again/);
      assert.equal((await context.cookies()).some(c => c.name === 'bs-market'), false);
    });
    await check('A signed-in buyer can still view orders and order details during a destination outage', async () => {
      const token = Buffer.from(JSON.stringify(account.session)).toString('base64url');
      const name = 'sb-zijvqethklunvydtqmak-auth-token';
      await context.addCookies([{name, value:'base64-' + token, domain:'localhost', path:'/'}]);
      await visit('/account');
      await page.getByText(account.order.name, {exact:false}).first().waitFor();
      await visit('/account/orders/' + encodeURIComponent(account.order.id));
      await page.getByRole('heading', {name:'Order ' + account.order.name}).waitFor();
      await context.clearCookies({ name });
    });
    await check('An existing bag survives missing destinations, blocks checkout and recovers on retry', async () => {
      const line = { variantId: ids[0], title: 'Review Pouch 1', variantTitle: variants[0].title,
        price: '33', productHandle: 'qa-pouch-1', quantity: 3, image: variants[0].image };
      await page.evaluate(([key, item]) => localStorage.setItem(key, JSON.stringify([item])), [bag, line]);
      await visit('/cart');
      await buy('Try again').waitFor();
      assert.equal(await mobile.isDisabled(), true);
      assert.deepEqual(await read(), [line]);
      assert.equal(lookups.length, 0);
      setScenario('');
      await buy('Try again').click();
      await mobile.click({ trial: true });
      assert.equal((await read())[0].quantity, 3);
      assert.equal(lookups.length, 1, 'Initial page load should verify the bag once');
      assert.deepEqual(lookups.at(-1), { country: 'US', ids: [ids[0]], quantities: [3] });
      assert.equal((await context.request.get(origin + '/fr/product/qa-pouch-1')).status(), 404);
      assert.equal((await context.request.post(origin + '/api/market', {data: {country: 'FR'}})).status(), 400);
    });
    await check('A destination changed in another tab requires a refresh and preserves quantities at the new price', async () => {
      const select = async country => {
        const response = await context.request.post(origin + '/api/market', {data: {country}});
        assert.equal(response.status(), 200);
      };
      await select('DE');
      const prefetch = await context.request.get(origin + '/us/product/qa-pouch-1', {
        headers: {'sec-fetch-dest':'empty', 'next-router-prefetch':'1', rsc:'1', accept:'*/*'},
      });
      assert.ok(!prefetch.headers()['set-cookie']?.includes('bs-market'));
      assert.equal((await context.cookies()).find(c => c.name === 'bs-market')?.value, 'DE');
      await mobile.click();
      await page.getByRole('status').filter({hasText: 'Your shipping destination changed'}).waitFor();
      assert.equal(await mobile.isDisabled(), true);
      assert.equal(checkoutCount(), calls);
      await buy('Try again').click();
      await mobile.click({trial: true});
      const [item] = await read();
      assert.equal(item.quantity, 3);
      assert.equal(Number(item.price), 43);
      await select('US');
      await visit('/cart');
      await mobile.click({trial: true});
      assert.equal(Number((await read())[0].price), 33);
    });
    await check('DB quantity drops before checkout preserve all units until a manual correction on mobile', async () => {
      setScenario('limited');
      await mobile.click();
      await page.getByText('Only 2 available.', { exact: true }).waitFor();
      assert.equal((await read())[0].quantity, 3);
      assert.equal(await mobile.isDisabled(), true);
      assert.equal(await buy('Increase quantity').isDisabled(), true);
      assert.equal(checkoutCount(), calls);
      await page.screenshot({ path: path.join(output, 'limited-mobile.png') });
      const requests = lookups.length;
      await correction.click();
      await mobile.click({ trial: true });
      assert.equal((await read())[0].quantity, 2);
      assert.equal(await correction.count(), 0);
      assert.equal(requests, lookups.length);
    });
    await check('Sale hold, zero stock and a DB read error block desktop checkout while Shopify still has stock', async () => {
      await page.setViewportSize({width: 1280, height: 900});
      setScenario('hold');
      await desktop.click();
      await page.getByText('Unavailable for this destination.', { exact: true }).waitFor();
      assert.equal(await desktop.isDisabled(), true);
      setScenario('removed');
      await retry.click();
      await page.getByText('Price is being confirmed for this destination.', {exact: true}).waitFor();
      assert.equal(await desktop.isDisabled(), true);
      setScenario('sold');
      await retry.click();
      await page.getByText('Sold out.', { exact: true }).waitFor();
      assert.equal(await desktop.isDisabled(), true);
      assert.equal(await correction.count(), 0);
      const response = await context.request.post(origin + prices, {
        data: { country: 'US', ids: ids.slice(0, 2), quantities: [1, 1] },
      });
      assert.deepEqual((await response.json()).prices, [
        {id: ids[0], amount: '33', reason:'SOLD_OUT', maxQuantity: 0, issue: 'Sold out.', productHandle:'qa-pouch-1'},
        {id: ids[1], amount: '40', maxQuantity: 2, productHandle:'qa-pouch-1'},
      ]);
      setScenario('stock-error');
      await retry.click();
      await page.getByText(/Couldn’t confirm prices and availability/).first().waitFor();
      assert.equal(await desktop.isDisabled(), true);
      assert.equal((await read())[0].quantity, 2);
      assert.equal(checkoutCount(), calls);
      setScenario('');
      await retry.click();
      await desktop.click({ trial: true });
    });
    await check('Adding above the limit leaves the existing line unchanged and explains the limit', async () => {
      setScenario('limited');
      await visit('/product/qa-pouch-1?variant=101');
      await page.locator('#buy-now-button').click();
      const drawer = page.getByRole('dialog', { name:'Shopping Cart Drawer' });
      await drawer.getByText('Your bag already contains the maximum available (2).').waitFor();
      assert.equal((await read())[0].quantity, 2);
      assert.equal(await correction.count(), 0);
      await page.screenshot({path: path.join(output, 'limited-drawer.png')});
      assert.equal(checkoutCount(), calls);
    });
    await check('The bag endpoint rejects malformed quantities, duplicate lines and stale destinations', async () => {
      const request = data => context.request.post(origin + prices, {data});
      for (const quantities of [[], [0], [1.5], [-2], ['1'], [1, 2], null]) {
        assert.equal((await request({country: 'US', ids: [ids[0]], quantities})).status(), 400);
      }
      assert.equal((await request({country: 'US', ids: [ids[0], ids[0]]})).status(), 400);
      assert.equal((await request({country: 'DE', ids: [ids[0]]})).status(), 409);
      const over = await request({country: 'US', ids: [ids[0]], quantities: [3]});
      assert.deepEqual((await over.json()).prices, [{id: ids[0], amount: '33', maxQuantity: 2, quantityExceeded: true, reason:'QUANTITY_LIMIT', productHandle:'qa-pouch-1'}]);
    });
  } catch (error) {
    await page.screenshot({ path: path.join(output, 'market-failure.png'), fullPage: true });
    throw error;
  } finally {
    setScenario('');
    await context.close();
  }
}
