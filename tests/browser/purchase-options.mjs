import assert from 'node:assert/strict';
import path from 'node:path';
import account from './account-fixtures.cjs';

const origin = 'http://localhost:3021';
const bag = 'blank-seoul-cart';

// Route all sale checks through the actual Next handler, with fixture services upstream.
export async function checkPurchaseOptions({ check, browser, variants, output, setScenario, routeFixture, errors }) {
  const context = await browser.newContext({ viewport: { width: 320, height: 700 } });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.on('pageerror', error => errors.push(error.message));
  const checks = [];
  const stockCalls = [];
  let waitlistCalls = 0;
  const products = [0, 1, 3].map(i => ({
    id: 'gid://shopify/Product/' + (i + 1), handle: 'qa-pouch-' + (i + 1),
    title: 'Saved pouch ' + (i + 1), artistName: 'QA Studio', price: '$1.00',
    availableForSale: true, variantId: variants[i].id, variantTitle: variants[i].title, image: variants[i].image,
  }));
  const order = {
    ...account.order, fulfillmentStatus: 'FULFILLED', wmsStatus: 'shipped',
    lineItems: { edges: [
      ...products.slice(0, 2).map(({ title, variantId, variantTitle }, i) => ({ node: {
        title, variantId, quantity: i ? 3 : 1,
        variant: { title: variantTitle, price: { amount: '1.00', currencyCode: 'USD' } },
      } })),
      { node: { title: 'Retired work', variantId: null, variant: null, quantity: 1 } },
    ] },
  };
  let pause;
  await context.route('**/*', async route => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (pathname === '/api/market/cart-prices') {
      checks.push(request.postDataJSON());
      if (pause) await pause;
      return route.continue();
    }
    if (pathname === '/api/stock') stockCalls.push(request.url());
    if (pathname === '/api/launch-waitlist') {
      waitlistCalls++;
      return route.fulfill({ json: { registered: false } });
    }
    if (pathname === '/api/wishlist-products') return route.fulfill({ json: { success: true, products } });
    if (pathname === '/api/orders') return route.fulfill({ json: { orders: [order], isSubscribed: false } });
    if (pathname === '/api/cart-companions') return route.fulfill({ json: {
      success: true, companions: [{ ...products[2], productHandle: products[2].handle, price: '44.00' }], artistsToFollow: [],
    } });
    return routeFixture(route);
  });
  const visit = async url => {
    const response = await page.goto(origin + url);
    assert.equal(response.status(), 200, url);
    await page.waitForLoadState('networkidle');
  };
  const read = () => page.evaluate(key => JSON.parse(localStorage.getItem(key) || '[]'), bag);
  const clear = () => page.evaluate(key => localStorage.removeItem(key), bag);
  const notice = page.getByRole('region', { name: 'Bag update' });
  const button = page.locator('#buy-now-button');
  const addAll = page.getByRole('button', { name: 'Add all to bag (3)' });
  const drawer = page.getByRole('dialog', { name: 'Shopping Cart Drawer' });
  const screenshot = name => page.screenshot({ path: path.join(output, name + '.png') });
  try {
    await check('Unconfirmed option has no JSON-LD offer or enabled purchase path, and can recover on retry', async () => {
      setScenario('mixed');
      await visit('/us/product/qa-pouch-1?variant=103');
      assert.equal(await button.isDisabled(), true);
      assert.match(await button.innerText(), /Confirming price/i);
      const schema = await page.locator('script[type="application/ld+json"]').evaluateAll(tags =>
        tags.map(t => JSON.parse(t.textContent)).find(o => o['@type'] === 'Product'));
      assert.ok(schema && !schema.offers);
      await button.scrollIntoViewIfNeeded();
      await screenshot('pending-option');
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      const bar = page.locator('div.fixed[aria-hidden="false"]').filter({ hasText: /Confirming price/i }).first();
      await bar.waitFor();
      assert.equal(await bar.locator('button:disabled').count(), 1);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await screenshot('pending-sticky');
      setScenario('');
      await page.getByRole('button', { name: 'Check again' }).click();
      await page.waitForFunction(() => document.querySelector('#buy-now-button')?.disabled === false);
      assert.equal(await page.locator('[data-market-variant]').getAttribute('data-market-variant'), '103');
      assert.equal(stockCalls.length, 0);
    });
    await check('Both UUID address formats keep product details during a sale check outage', async () => {
      setScenario('stock-error');
      await page.setViewportSize({ width: 1300, height: 840 });
      for (const prefix of ['', 'bs-']) {
        await visit('/us/product/' + prefix + '11111111-1111-4111-8111-111111111111');
        await page.getByRole('heading', { name: 'Review Pouch 1', exact: true }).first().waitFor();
        assert.equal(await button.isDisabled(), true);
        assert.match(await button.innerText(), /Check availability/i);
      }
      setScenario('');
    });
    await check('Wishlist checks only on click, deduplicates double clicks and explains the omitted sold-out option', async () => {
      await page.evaluate(list => localStorage.setItem('blank_seoul_wishlist:v2', JSON.stringify(list)), products.map(p => p.handle));
      await visit('/wishlist');
      assert.equal(checks.length, 0);
      await addAll.evaluate(el => { el.click(); el.click(); });
      await drawer.waitFor();
      await notice.getByText('Added 2 of 3 items to your bag.').waitFor();
      assert.match(await notice.innerText(), /Saved pouch 4 · Green \/ S\s+Sold out\./);
      await notice.getByRole('link', { name: 'See other options' }).waitFor();
      await drawer.getByText('Price updated from $1.00 to $33.00.').waitFor();
      await page.waitForLoadState('networkidle');
      assert.deepEqual(checks, [{ country: 'US', ids: products.map(p => p.variantId), quantities: [1, 1, 1] }]);
      assert.deepEqual((await read()).map(i => [i.price, i.quantity]), [['33', 1], ['40', 1]]);
      await screenshot('wishlist-partial');
    });
    await check('A price retry only adds the skipped option and preserves both the first item and the other issue', async () => {
      await clear();
      setScenario('mixed');
      await page.setViewportSize({ width: 375, height: 760 });
      await visit('/wishlist');
      await addAll.click();
      await notice.getByText('Added 1 of 3 items to your bag.').waitFor();
      await notice.getByText('Saved pouch 2 · Blue / M').waitFor();
      await screenshot('wishlist-mobile');
      setScenario('stock-error');
      await notice.getByRole('button', { name: 'Check again' }).click();
      await notice.getByText('We couldn’t confirm availability. Please try again.').waitFor();
      await notice.getByText('Sold out.').waitFor();
      assert.deepEqual((await read()).map(i => i.variantId), [variants[0].id]);
      setScenario('');
      const firstRetry = checks.length;
      await notice.getByRole('button', { name: 'Check again' }).click();
      await notice.getByText('Added 2 of 3 items to your bag.').waitFor();
      assert.deepEqual(checks[firstRetry].ids, [variants[1].id]);
      assert.deepEqual((await read()).map(i => i.quantity), [1, 1]);
      await notice.getByText('Sold out.').waitFor();
    });
    await check('Failure and a concurrent bag modification never overwrite items or claim success', async () => {
      await clear();
      await visit('/wishlist');
      const first = page.getByRole('button', { name: '+ Add to Cart', exact: true }).first();
      setScenario('stock-error');
      await first.click();
      await notice.getByText('No items added.').waitFor();
      assert.deepEqual(await read(), []);
      setScenario('');
      let resume;
      pause = new Promise(resolve => { resume = resolve; });
      const waiting = page.waitForRequest('**/api/market/cart-prices');
      await notice.getByRole('button', { name: 'Check again' }).click();
      await waiting;
      // A second tab adds a verified line. Opening the drawer can also refresh
      // stockLimit before the storage assertion, so include it in the fixture.
      const changed = [{ ...products[1], productHandle: 'qa-pouch-1', price: '40', quantity: 2, stockLimit: 2 }];
      await page.evaluate(([key, items]) => localStorage.setItem(key, JSON.stringify(items)), [bag, changed]);
      resume();
      pause = undefined;
      await notice.getByText(/Your bag changed/).waitFor();
      assert.deepEqual(await read(), changed);
    });
    for (const detail of [true, false]) {
      await check('Reorder from ' + (detail ? 'order detail' : 'account') + ' uses current prices, explains missing lines and asks before reducing quantity', async () => {
        await clear();
        const token = Buffer.from(JSON.stringify(account.session)).toString('base64url');
        await context.addCookies([{ name: 'sb-zijvqethklunvydtqmak-auth-token', value: 'base64-' + token, domain: 'localhost', path: '/' }]);
        await visit(detail ? '/account/orders/' + encodeURIComponent(order.id) : '/account');
        const start = checks.length;
        await page.getByRole('button', { name: detail ? /Reorder This Box/ : /Reorder Items/ }).click();
        await page.waitForURL(origin + '/cart');
        await notice.getByText('Added 1 of 3 items to your bag.').waitFor();
        assert.deepEqual(checks[start].quantities, [1, 3]);
        assert.deepEqual((await read()).map(i => [i.price, i.quantity]), [['33', 1]]);
        await notice.getByText('Retired work').waitFor();
        await notice.getByText('Only 2 available.').waitFor();
        setScenario('stock-error');
        await notice.getByRole('button', { name: 'Add 2 to bag' }).click();
        await notice.getByText('We couldn’t confirm availability. Please try again.').waitFor();
        await notice.getByText('Unavailable for this destination.').waitFor();
        setScenario('');
        const latest = checks.length;
        await notice.getByRole('button', { name: 'Check again' }).click();
        await notice.getByText('Added 2 of 3 items to your bag.').waitFor();
        assert.deepEqual(checks[latest].quantities, [2]);
        assert.deepEqual((await read()).map(i => i.quantity), [1, 2]);
        await notice.getByText('Retired work').waitFor();
        assert.equal(waitlistCalls, 0, 'A live cart should not query the launch waitlist');
      });
    }
    await check('A sold-out companion cannot be added to a bag with verified items', async () => {
      const before = await read();
      const start = checks.length;
      await page.getByRole('button', { name: '+ Add', exact: true }).click();
      await notice.getByText('Sold out.').waitFor();
      assert.deepEqual(checks.slice(start).find(call => call.ids.includes(variants[3].id))?.ids, [variants[3].id]);
      assert.deepEqual(await read(), before);
    });
    await check('A sale hold after page load blocks the selected option when adding to the bag', async () => {
      await clear();
      await visit('/us/product/qa-pouch-1?variant=103');
      assert.equal(await button.isEnabled(), true);
      setScenario('hold');
      const start = checks.length;
      await button.click();
      await drawer.waitFor();
      await notice.getByText('Review Pouch 1 · Red / S').waitFor();
      await notice.getByText('Unavailable for this destination.').waitFor();
      await notice.getByRole('link', { name: 'Browse products' }).waitFor();
      assert.deepEqual(checks.slice(start), [{ country: 'US', ids: [variants[2].id], quantities: [1] }]);
      assert.deepEqual(await read(), []);
    });
  } catch (error) {
    await screenshot('options-error');
    throw error;
  } finally {
    setScenario('');
    await context.close();
  }
}
