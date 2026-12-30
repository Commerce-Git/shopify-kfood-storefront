import assert from 'node:assert/strict';
import fs from 'node:fs';

export async function checkCatalogPerformance({ check, page, goto, callsFile, variants, setScenario }) {
  const calls = name => fs.readFileSync(callsFile, 'utf8').split('\n').filter(line => line === name).length;
  const origin = 'http://localhost:3021';
  const profiles = () => calls('/rest/v1/artist_accounts');
  let warmProfileReads;
  const reviews = () => calls('/rest/v1/reviews');
  const makers = page.locator('main a[href^="/artists/"]');
  const search = page.getByRole('textbox', { name: 'Search makers and brands' });
  const nav = page.getByRole('navigation', { name: 'Maker pages' });
  const row = page.getByRole('region', { name: 'Makers and brands' });
  const scrollEnd = () => row.evaluate(el => {
    el.scrollLeft = el.scrollWidth;
    for (let i = 0; i < 5; i++) el.dispatchEvent(new Event('scroll'));
  });
  const checkWidth = async () => assert.ok(await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth
  ), 'Unexpected horizontal page overflow');

  await check('Home loads 12 at a time, keeps existing makers on failure, and combines scroll events', async () => {
    await page.setViewportSize({ width: 320, height: 760 });
    let attempts = 0;
    await page.route('**/api/artists/spotlight*', route => {
      attempts++;
      if (attempts === 1) return route.fulfill({ status: 503, json: {} });
      if (attempts === 4) return route.fulfill({ status: 409, json: {} });
      return route.fallback();
    });
    await goto('/');
    assert.equal(await makers.count(), 12);
    assert.equal(profiles(), 21);
    assert.equal(attempts, 0);
    await row.scrollIntoViewIfNeeded();
    await checkWidth();
    await scrollEnd();
    await row.getByRole('button', { name:'Try again' }).waitFor();
    assert.equal(attempts, 1);
    assert.equal(await makers.count(), 12);
    await row.getByRole('button', { name:'Try again' }).click();
    await makers.nth(23).waitFor();
    assert.equal(attempts, 2);
    await scrollEnd();
    await makers.nth(35).waitFor();
    assert.equal(attempts, 3);
    assert.deepEqual(await makers.locator('h3').allTextContents(), Array.from({length:36},
      (_, i) => '테스트 작가 ' + String(i + 1).padStart(5, '0')));
    await scrollEnd();
    await row.getByRole('button', { name:'Refresh makers' }).click();
    await makers.nth(12).waitFor({ state: 'detached' });
    assert.equal(await makers.count(), 12);
    assert.equal(attempts, 5);
    await checkWidth();
    const moveRight = page.getByRole('button', { name: 'Scroll makers right' });
    assert.equal(await moveRight.isVisible(), false);
    // Swipe with Chrome touch input, starting at the refreshed first page.
    const session = await page.context().newCDPSession(page);
    try {
      await session.send('Emulation.setTouchEmulationEnabled', { enabled: true });
      await row.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      const box = await row.boundingBox();
      for (let i = 0; i < 10 && attempts === 5; i++) {
        await session.send('Input.synthesizeScrollGesture', {
          x: Math.round(box.x + box.width - 24), y: Math.round(box.y + box.height / 2),
          xDistance: -220, yDistance: 0, speed: 870, preventFling: true, gestureSourceType: 'touch',
        });
      }
      await makers.nth(23).waitFor();
      assert.equal(attempts, 6);
    } finally {
      await session.send('Emulation.setTouchEmulationEnabled', { enabled: false });
      await session.detach();
    }
    await row.evaluate(el => el.scrollTo({ left: 0, behavior: 'instant' }));
    await page.setViewportSize({ width: 1366, height: 805 });
    await moveRight.click();
    const moveLeft = page.getByRole('button', { name: 'Scroll makers left' });
    await moveLeft.waitFor();
    await page.waitForFunction(() => document.querySelector('#ateliers [role=region]').scrollLeft > 300);
    await moveLeft.click();
    await moveLeft.waitFor({state:'hidden'});
    await checkWidth();
  });

  await check('Home shelves keep one destination per product, square photos and an independent wishlist action', async () => {
    const shelves = page.locator('main section[id^="shelf-"]');
    const products = shelves.locator('a[href*="/product/"]');
    assert.equal(await products.count(), 50);
    const first = products.first();
    const href = await first.getAttribute('href');
    assert.match(href, /^\/[a-z]{2}\/product\/qa-pouch-1$/);
    assert.equal(await shelves.getByRole('link', { name: 'Review Pouch 1', exact: true }).count(), 1);
    const product = first.locator('..');
    const photo = first.locator('img');
    assert.equal(await photo.getAttribute('alt'), '');
    assert.equal((await photo.getAttribute('srcset')).split(',').length, 2);
    await product.getByText('USD 33.00', { exact: true }).waitFor();
    const save = product.getByRole('button', {name: 'Save to wishlist'});
    const remove = product.getByRole('button', {name: 'Remove from wishlist'});
    const home = page.url();
    for (const [width, side] of [[320,134], [360,154], [390,168], [800,208], [1366,223]]) {
      await page.setViewportSize({width, height: 800});
      await first.scrollIntoViewIfNeeded();
      await checkWidth();
      // Measure the layout box independently of the optional hover zoom.
      assert.deepEqual(await photo.evaluate(img => [img.clientWidth, img.clientHeight]), [side, side]);
    }
    assert.equal(await save.getAttribute('aria-label'), 'Save to wishlist, Review Pouch 1');
    await first.focus();
    await page.keyboard.press('Tab');
    assert.ok(await save.evaluate(el => document.activeElement === el));
    await page.waitForFunction(el => getComputedStyle(el).opacity === '1', await save.elementHandle());
    await page.keyboard.press('Enter');
    await remove.waitFor();
    await remove.click();
    await save.waitFor();
    assert.equal(page.url(), home);
  });

  await check('Live and preview each show one main heading, even with repeated banner parameters', async () => {
    for (const [path, preview] of [
      ['/?mode=PrEvIeW', true],
      ['/?preview=1', true],
      ['/?mode=live&preview=true', false],
      ['/?mode=preview&mode=live&preview=1&preview=0', false],
    ]) {
      await goto(path);
      const main = page.locator('main');
      assert.equal(await main.locator('h1').count(), 1);
      const banner = main.getByRole('heading', { name: /All Products Made in Korea/, level: preview ? 1 : 2 });
      assert.equal(await banner.count(), 1);
      assert.equal(await banner.innerText().then(text => text.includes('Opening Soon.')), preview);
      assert.equal(await main.getByText('Tracked Shipping', { exact: true }).count(), preview ? 0 : 1);
      assert.equal(await main.getByText('International shipping opens at launch.').count(), preview ? 1 : 0);
      await checkWidth();
    }
  });

  await check('Spotlight exposes only public profiles and rejects invalid or expired cursors', async () => {
    const url = origin + '/api/artists/spotlight';
    // Next dev can compile route handlers and server components separately,
    // giving their first reads different function cache keys. Once warm,
    // all further pages must reuse those profiles until explicit invalidation.
    warmProfileReads = profiles();
    assert.ok([21, 42].includes(warmProfileReads));
    const res = await page.request.get(url);
    assert.equal(res.status(), 200);
    assert.match(res.headers()['cache-control'], /no-store/);
    const { artists, nextAfter } = await res.json();
    assert.equal(artists.length, 12);
    assert.deepEqual(Object.keys(artists[0]).sort(), ['avatar', 'location', 'name', 'nameEn', 'slug']);
    assert.equal(nextAfter, artists[11].slug);
    assert.equal((await page.request.get(url + '?after=')).status(), 400);
    assert.equal((await page.request.get(url + '?after=missing')).status(), 409);
    const end = await page.request.get(url + '?after=' + encodeURIComponent('테스트-작가-09999'));
    const last = await end.json();
    assert.equal(last.artists.length, 1);
    assert.equal(last.nextAfter, null);
    assert.equal(profiles(), warmProfileReads);
  });

  // Compile the detail route before measuring history. Webpack's initial
  // Fast Refresh can otherwise hard-reload the current page during the click.
  assert.equal((await page.request.get(origin + '/artists/qa-studio-00073')).status(), 200);
  for (const width of [320, 1366]) {
    await check(`${width}px directory searches all 10,000 makers, keeps IME text and restores the page on Back`, async () => {
      await page.setViewportSize({ width, height: 800 });
      await goto('/artists');
      assert.equal(await makers.count(), 48);
      await page.getByText('1–48 of 10000', { exact: true }).waitFor();
      const first = makers.first();
      await first.waitFor();
      await page.getByRole('link', { name: '테스트 작가 00001', exact: true }).waitFor();
      const image = first.locator('img');
      // Fixed densities keep all 48 avatar srcsets bounded. The text labels each link once.
      assert.equal(await image.getAttribute('alt'), '');
      assert.equal((await image.getAttribute('srcset')).split(',').length, 2);
      const avatar = await image.boundingBox();
      assert.equal(avatar.width, width === 320 ? 68 : 100);
      assert.equal(avatar.height, avatar.width);
      await checkWidth();
      await nav.getByText('Next').click();
      await page.waitForURL('**/artists?page=2');
      await page.getByText('테스트 작가 00049', { exact: true }).waitFor();
      await checkWidth();
      assert.equal(await makers.count(), 48);
      await search.dispatchEvent('compositionstart');
      await search.fill('테스트 작가 09999');
      await page.waitForTimeout(420);
      assert.equal(new URL(page.url()).search, '?page=2');
      await search.dispatchEvent('compositionend');
      await page.getByText('테스트 작가 09999', { exact: true }).waitFor();
      assert.equal(await makers.count(), 1);
      assert.equal(new URL(page.url()).searchParams.get('page'), null);
      await search.fill('qa studio 000');
      await page.getByText('1–48 of 99', { exact: true }).waitFor();
      await nav.getByText('Next').click();
      await page.getByText('49–96 of 99', { exact: true }).waitFor();
      assert.equal(new URL(page.url()).searchParams.get('q'), 'qa studio 000');
      const detail = makers.nth(24);
      await detail.evaluate(el => el.scrollIntoView({ behavior: 'instant', block: 'center' }));
      const before = await page.evaluate(() => ({ y: window.scrollY, url: location.href }));
      assert.ok(before.y > 200);
      await detail.click();
      await page.getByRole('heading', { level: 1, name: '테스트 작가 00073' }).waitFor();
      assert.equal(await makers.count(), 12);
      assert.equal(await makers.first().locator('h4').innerText(), 'QA Studio 00074');
      const recommended = page.getByRole('link', {name: 'QA Studio 00074', exact: true});
      const recommendation = recommended.locator('img');
      assert.equal((await recommendation.getAttribute('srcset')).split(',').length, 2);
      const thumbnail = await recommendation.boundingBox();
      assert.equal(thumbnail.width, width === 320 ? 52 : 68);
      assert.equal(thumbnail.height, thumbnail.width);
      await checkWidth();
      await page.goBack();
      await page.getByText('49–96 of 99', { exact: true }).waitFor();
      assert.equal(page.url(), before.url);
      assert.equal(await search.inputValue(), 'qa studio 000');
      await page.waitForFunction(y => Math.abs(window.scrollY - y) < 24, before.y, { timeout: 3500 });
      await nav.getByText('Previous').click();
      await page.getByText('1–48 of 99', { exact: true }).waitFor();
      await search.fill('__ALL__');
      await search.press('Enter');
      await page.getByText('No Makers or Brands Found').waitFor();
      assert.equal(await makers.count(), 0);
      await page.getByRole('button', { name: 'Reset search' }).click();
      await page.getByText('1–48 of 10000', { exact: true }).waitFor();
      await first.waitFor();
      await checkWidth();
      assert.equal(profiles(), warmProfileReads);
    });
  }

  await check('Out-of-range URLs resolve to the last page and a pending search cannot replace a profile', async () => {
    await goto('/artists?page=999');
    await page.getByText('9985–10000 of 10000', { exact: true }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('page'), '209');
    assert.equal(await makers.count(), 16);
    assert.equal(await nav.getByText('Next').count(), 0);
    await search.fill('not-yet-submitted');
    await makers.first().click();
    await page.getByRole('heading', { level: 1, name: '테스트 작가 09985' }).waitFor();
    await page.waitForTimeout(380);
    assert.match(decodeURIComponent(new URL(page.url()).pathname), /작가-09985$/);
    assert.equal(profiles(), warmProfileReads);
  });

  await check('Collection metadata and listing share one query per cursor', async () => {
    const before = calls('GetCollectionByHandle');
    await goto('/collections/bags-pouches');
    assert.equal(calls('GetCollectionByHandle') - before, 1);
    await goto('/collections/bags-pouches?after=48');
    assert.equal(calls('GetCollectionByHandle') - before, 2);
  });

  await check('The cart requests two recommendations only once for quantity changes and checks the country', async () => {
    const url = origin + '/api/cart-companions?handles=qa-pouch-1&country=';
    const mismatch = await page.request.get(url + 'DE');
    assert.equal(mismatch.status(), 409);
    const response = await page.request.get(url + 'US');
    assert.equal(response.status(), 200);
    assert.match(response.headers()['cache-control'], /no-store/);
    const { companions } = await response.json();
    assert.deepEqual(companions.map(c => c.productHandle), ['qa-pouch-3','qa-pouch-4']);
    const requests = [];
    page.on('request', request => {
      const parsed = new URL(request.url());
      if (parsed.pathname === '/api/cart-companions') requests.push(parsed.searchParams.get('country'));
    });
    await page.evaluate(variant => {
      localStorage.setItem('blank-seoul-cart', JSON.stringify([{
        variantId: variant.id, productHandle: 'qa-pouch-1', title: 'Review Pouch 1',
        variantTitle: variant.title, price: variant.price.amount, quantity: 1, image: null,
      }]));
    }, variants[0]);
    await goto('/cart');
    await page.getByText('Review Pouch 3', { exact: true }).waitFor();
    assert.equal(await page.getByText('Review Pouch 2', { exact: true }).count(), 0);
    await page.getByRole('button', { name: 'Increase quantity', exact: true }).click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('blank-seoul-cart'))[0].quantity === 2);
    await page.waitForLoadState('networkidle');
    assert.deepEqual(requests, ['US']);
    await page.evaluate(() => localStorage.removeItem('blank-seoul-cart'));
  });

  const invalidate = async data => {
    const res = await page.request.post(origin + '/api/revalidate', { data: { secret:'offline-catalog-test', ...data } });
    assert.equal(res.status(), 200);
  };
  await check('Empty reviews stay cached and product updates reload prices without reading all makers', async () => {
    let clientReviews = 0;
    page.on('request', request => {
      if (new URL(request.url()).pathname === '/api/review') clientReviews++;
    });
    const before = calls('GetProductByHandle');
    await goto('/product/qa-pouch-1');
    assert.equal(reviews(), 1);
    await invalidate({ handle:'qa-pouch-1', collections:['bags-pouches'] });
    await goto('/product/qa-pouch-1');
    assert.equal(calls('GetProductByHandle') - before, 2);
    assert.equal(clientReviews, 0);
    assert.equal(reviews(), 1);
    await goto('/');
    assert.equal(profiles(), warmProfileReads);
  });

  await check('Invalidating profiles exposes edits beyond the first 500 to both list and spotlight', async () => {
    setScenario('catalog-edited');
    await invalidate({ artists:true });
    await goto('/artists');
    assert.equal(profiles(), warmProfileReads + 21);
    assert.equal(await makers.count(), 48);
    assert.equal(await makers.first().locator('h3').textContent(), '수정된 작가');
    const response = await page.request.get(origin + '/api/artists/spotlight');
    assert.equal((await response.json()).artists[0].slug, '수정된-작가');
    // After a tag purge the server component and route must each warm the
    // same cache keys they used on first access in this dev bundler.
    assert.equal(profiles(), warmProfileReads * 2);
    await page.request.get(origin + '/api/artists/spotlight');
    assert.equal(profiles(), warmProfileReads * 2);
  });

  await check('A cold read failing on a later profile page yields no partial results and recovers on the next visit', async () => {
    setScenario('catalog-outage');
    await invalidate({ artists:true });
    const before = profiles();
    const url = origin + '/api/artists/spotlight';
    // The preceding test checks actual tag invalidation without bypassing the cache.
    // Here the source must be read, even if Next dev can still serve the last
    // complete directory while starting a background refresh.
    const failed = await page.request.get(url, { headers: { 'cache-control': 'no-cache' } });
    assert.equal(failed.status(), 503);
    assert.equal((await failed.json()).artists, undefined);
    assert.equal(profiles() - before, 20);
    setScenario('catalog');
    const recovered = await page.request.get(url);
    assert.equal(recovered.status(), 200);
    assert.equal((await recovered.json()).artists[0].slug, '테스트-작가-00001');
  });
}
