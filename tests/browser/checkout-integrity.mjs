import assert from 'node:assert/strict';
import path from 'node:path';

const origin = 'http://localhost:3021';
const destination = 'https://checkout.example.com/c/qa';
const bag = 'blank-seoul-cart';
const backup = 'blank-seoul-checkout-backup';

export async function checkCheckoutIntegrity({ check, browser, routeFixture, accountSession, variants, errors, output }) {
  const context = await browser.newContext({ viewport: { width: 360, height: 780 } });
  context.setDefaultTimeout(15_000);
  await context.addCookies([{
    name: 'sb-zijvqethklunvydtqmak-auth-token',
    value: 'base64-' + Buffer.from(JSON.stringify(accountSession)).toString('base64url'),
    domain: 'localhost', path: '/',
  }]);
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  const line = {
    variantId: variants[0].id, productHandle: 'qa-pouch-1', title: 'Review Pouch 1',
    variantTitle: 'Default Title', price: '33', quantity: 2, image: null,
  };
  const button = tab => tab.getByRole('button', { name: 'Checkout →', exact: true });
  const bagCount = label => page.locator('main').getByText(label, { exact: true }).waitFor();
  const readBag = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), bag);
  const readBackup = () => page.evaluate(key => localStorage.getItem(key), backup);
  const alert = pattern => page.getByRole('alert').filter({ hasText: pattern }).first().waitFor();
  const launch = () => button(page).click();
  const calls = [];
  const quotes = [];
  const optionReads = [];
  let mode = 'ok';
  let marketReads = 0;
  let paused = null;

  await context.route('**/*', async route => {
    const request = route.request();
    const url = request.url();
    if (url === origin + '/api/market' && request.method() === 'GET') {
      marketReads++;
      if (mode === 'unavailable') return route.fulfill({ status: 503, json: { error: 'Offline' } });
      return route.continue();
    }
    if (url === origin + '/api/market/cart-prices') {
      const { country, ids } = request.postDataJSON();
      quotes.push(ids.length);
      return route.fulfill({ json: { country, prices: ids.map(id => ({
        id, amount: mode === 'large' ? '0.29' : '33', maxQuantity: 10,
      })) } });
    }
    if (url.includes('.myshopify.com/') && url.endsWith('/graphql.json')) {
      const { query, variables } = request.postDataJSON();
      if (query.includes('CartOptions')) optionReads.push(variables.handle);
      if (query.includes('CartCreate')) {
        calls.push(variables);
        if (paused) {
          paused.entered.resolve();
          await paused.release.promise;
        }
        if (mode === 'offline') return route.abort('internetdisconnected');
        const cart = {
          id: 'qa-checkout', checkoutUrl: destination,
          buyerIdentity: { countryCode: mode === 'wrong' ? 'DE' : variables.country },
          lines: { pageInfo: { hasNextPage: false }, edges: variables.lines.map(item => ({
            node: { quantity: item.quantity, merchandise: { id: item.merchandiseId,
              price: { amount: mode === 'large' ? '0.2900' : '33.00', currencyCode: 'USD' } } },
          })) },
        };
        return route.fulfill({ json: { data: { cartCreate: { cart, warnings: [], userErrors: [] } } } });
      }
    }
    return routeFixture(route);
  });

  // Hold the Shopify response until the other tab has acted, independent of machine speed.
  async function duringCreation(action) {
    paused = { entered: Promise.withResolvers(), release: Promise.withResolvers() };
    const timeout = setTimeout(() => paused.entered.reject(Error('The expected cartCreate request did not start')), 15_000);
    try {
      await Promise.all([launch(), paused.entered.promise]);
      await action();
    } finally {
      clearTimeout(timeout);
      paused.release.resolve();
      paused = null;
    }
  }

  try {
    await page.goto(origin + '/cart');
    await page.evaluate(({ bag, line }) => {
      localStorage.setItem(bag, JSON.stringify([line]));
      window.dispatchEvent(new Event('storage'));
    }, { bag, line });
    await button(page).click({ trial: true });
    await check('A signed-in checkout rejects a different Shopify country even at the same price', async () => {
      assert.doesNotMatch(await page.locator('main').innerText(), /coupon|voucher|discount/i);
      mode = 'wrong';
      await launch();
      await page.getByRole('status').filter({ hasText: 'confirm your shipping destination' }).waitFor();
      assert.equal(marketReads, 0);
      assert.equal(await readBackup(), null);
      assert.equal((await readBag())[0].quantity, 2);
      assert.deepEqual(calls[0], { country: 'US', lines: [{ merchandiseId: line.variantId, quantity: 2 }] });
      mode = 'ok';
      await page.reload();
      await button(page).click({ trial: true });
    });

    await check('A destination changed in another tab during cartCreate stops the redirect', async () => {
      await duringCreation(async () => {
        const changed = await context.request.post(origin + '/api/market', { data: { country: 'DE' } });
        assert.equal(changed.status(), 200);
        // Focus can update the local price request key while Shopify is still responding.
        const refresh = page.waitForResponse(origin + '/api/market/cart-prices');
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
        await refresh;
      });
      await page.getByRole('status').filter({ hasText: 'Your shipping destination changed' }).waitFor();
      assert.equal(page.url(), origin + '/cart');
      assert.equal(marketReads, 1);
      assert.equal((await readBag())[0].quantity, 2);
      assert.equal(await readBackup(), null);
      const current = await context.request.get(origin + '/api/market');
      assert.deepEqual(await current.json(), { country: 'DE' });
      assert.match(current.headers()['cache-control'], /private, no-store/);
      assert.equal(current.headers()['set-cookie'], undefined);
      await page.screenshot({ path: path.join(output, 'checkout-country-changed.png') });
      await context.request.post(origin + '/api/market', { data: { country: 'US' } });
      await page.getByRole('button', { name: 'Try again', exact: true }).click();
      await button(page).click({ trial: true });
    });

    await check('Failed final destination verification keeps the bag available for another try', async () => {
      mode = 'unavailable';
      await launch();
      await alert(/confirm your shipping destination/);
      assert.equal(await readBackup(), null);
      assert.equal((await readBag())[0].quantity, 2);
      assert.equal(await button(page).isEnabled(), true);
    });

    await check('An edit in another tab during the last destination read survives checkout', async () => {
      mode = 'ok';
      const second = await context.newPage();
      try {
        // A same-origin document can edit storage without mounting a second cart.
        await second.goto(origin + '/manifest.webmanifest');
        await page.route(origin + '/api/market', async route => {
          await second.evaluate(({ bag, line }) => {
            localStorage.setItem(bag, JSON.stringify([{ ...line, quantity: 3 }]));
          }, { bag, line });
          await route.continue();
        }, { times: 1 });
        await launch();
        await alert(/Your bag changed/);
        assert.equal(page.url(), origin + '/cart');
        assert.equal((await readBag())[0].quantity, 3);
        assert.equal(await readBackup(), null);
        await page.getByRole('button', { name: 'Decrease quantity', exact: true }).click();
        assert.equal((await readBag())[0].quantity, 2);
      } finally { await second.close(); }
    });

    await check('Storage quota failure blocks navigation and leaves no extra backup', async () => {
      await page.evaluate(key => {
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function (name, value) {
          if (name === key) throw new DOMException('Storage full', 'QuotaExceededError');
          return write.call(this, name, value);
        };
      }, backup);
      await launch();
      await alert(/browser storage/);
      assert.equal(page.url(), origin + '/cart');
      assert.equal((await readBag())[0].quantity, 2);
      assert.equal(await readBackup(), null);
      await page.reload(); // Restores the original Storage prototype before retrying.
      await button(page).click({ trial: true });
    });

    await check('Two tabs make only one concurrent Shopify cart and an offline error releases the lock', async () => {
      mode = 'offline';
      const second = await context.newPage();
      second.on('pageerror', error => errors.push(error.message));
      await second.goto(origin + '/cart');
      await button(second).click({ trial: true });
      const before = calls.length;
      try {
        await duringCreation(async () => {
          await button(second).click();
          await second.getByRole('alert').filter({ hasText: 'already in progress in another tab' }).first().waitFor();
          assert.equal(calls.length, before + 1);
        });
        await alert(/connect to checkout/);
        assert.equal(await readBackup(), null);
        assert.equal((await readBag())[0].quantity, 2);
      } finally { await second.close(); }
      mode = 'ok';
      // The mobile checkout bar stays fixed while the buyer scrolls down the bag.
      await page.evaluate(() => window.scrollTo({ top: 520, behavior: 'instant' }));
      assert.ok(await page.evaluate(() => scrollY > 0));
      await launch();
      await page.waitForURL(destination);
      assert.equal(calls.length, before + 2);
    });

    await check('Back navigation exposes the saved quantity and restore action without scrolling', async () => {
      await page.goBack();
      await page.getByText('Your previous cart (2 items) is saved.', { exact: true }).waitFor();
      const restore = page.getByRole('button', { name: 'Restore My Cart', exact: true });
      // Playwright clicks scroll off-screen buttons into view automatically.
      assert.ok(await restore.evaluate(async element => {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const rect = element.getBoundingClientRect();
        return rect.top >= 0 && rect.bottom <= innerHeight &&
          element.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
      }), 'The restore button must be visible above the footer and clear of the fixed header');
      await restore.click();
      await button(page).click({ trial: true });
      assert.equal((await readBag())[0].quantity, 2);
      await bagCount('2 items');
      assert.equal(await readBackup(), null);
    });

    await check('Deleting an item and editing quantities reuse the remaining option picker', async () => {
      const lines = variants.slice(0, 2).map((variant, index) => ({
        ...line, productHandle: 'qa-pouch-' + (index + 1), variantId: variant.id, variantTitle: variant.title, quantity: 1,
      }));
      await page.evaluate(({ bag, lines }) => {
        localStorage.setItem(bag, JSON.stringify(lines));
        window.dispatchEvent(new Event('storage'));
      }, { bag, lines });
      const pickers = page.getByLabel('Change variant option');
      await pickers.nth(1).waitFor();
      await bagCount('2 items');
      await page.getByRole('button', { name: 'Remove item', exact: true }).first().click();
      await button(page).click({ trial: true });
      await bagCount('1 item');
      await page.getByRole('button', { name: 'Increase quantity', exact: true }).first().click();
      assert.equal(await pickers.inputValue(), variants[1].id);
      assert.equal((await readBag())[0].quantity, 2);
      await bagCount('2 items');
      assert.deepEqual(optionReads.slice().sort(), ['qa-pouch-1', 'qa-pouch-2']);
    });

    await check('The bag counts units while checkout limits distinct options to 250 without Web Locks', async () => {
      mode = 'large';
      await page.setViewportSize({ width: 1366, height: 900 });
      const before = calls.length;
      quotes.length = 0;
      const lines = Array.from({ length: 251 }, (_, index) => ({
        ...line, variantId: 'gid://shopify/ProductVariant/' + (1000 + index), quantity: index === 250 ? 2 : 1, price: '0.29',
      }));
      await page.evaluate(({ bag, lines }) => {
        Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
        localStorage.setItem(bag, JSON.stringify(lines));
        window.dispatchEvent(new Event('storage'));
      }, { bag, lines });
      const desktop = page.getByRole('button', { name: 'Continue to checkout →', exact: true });
      await alert(/250 different/);
      assert.equal(await desktop.isDisabled(), true);
      assert.equal((await readBag()).length, 251);
      await bagCount('252 items');
      await page.getByText('$73.08', { exact: true }).first().waitFor({ state: 'attached' });
      assert.equal(calls.length, before);
      assert.deepEqual(quotes.slice(-2), [250, 1]);
      await page.getByRole('button', { name: 'Remove item', exact: true }).first().click();
      await desktop.click({ trial: true });
      await bagCount('251 items');
      await page.getByText('$72.79', { exact: true }).first().waitFor({ state: 'attached' });
      await desktop.click();
      await page.waitForURL(destination);
      assert.equal(calls.at(-1).lines.length, 250);
      assert.equal(calls.at(-1).lines.reduce((sum, item) => sum + item.quantity, 0), 251);
      assert.equal(calls.length, before + 1);
      assert.ok(calls.every(call => !('discountCodes' in call)));
    });
  } finally {
    await context.close();
  }
}
