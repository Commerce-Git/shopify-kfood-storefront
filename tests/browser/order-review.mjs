import assert from 'node:assert/strict';

export async function checkOrderReview({ check, page, goto }) {
  await check('A mobile review needs no reward, and a revisit never exposes an old code', async () => {
    const token = 'review+fixture&1';
    const path = '/review?token=' + encodeURIComponent(token);
    const posted = [];
    let duplicate = false;
    const coupon = { couponCode: 'REVIEW-FIXTURE', couponExpiresAt: '2099-01-01', discountLabel: '12% OFF' };
    const size = page.viewportSize();
    const handle = route => {
      const request = route.request();
      if (request.method() === 'POST') {
        posted.push(request.postDataJSON());
        if (duplicate) return route.fulfill({ status: 409, json: { status: 'submitted', ...coupon } });
        return route.fulfill({ json: { success: true, status: 'submitted' } });
      }
      const url = new URL(request.url());
      if (url.searchParams.get('token') !== token) {
        return route.fulfill({ status: 404, json: { status: 'not_found' } });
      }
      return route.fulfill({ json: posted.length && !duplicate ? { status: 'submitted', ...coupon } : { status: 'pending' } });
    };

    await page.route('**/api/review*', handle);
    try {
      await page.setViewportSize({ width: 320, height: 650 });
      await goto(path);
      assert.equal(new URL(page.url()).search, '');
      assert.doesNotMatch(await page.locator('main').innerText(), /coupon|reward|voucher|% off/i);
      await page.getByRole('button', { name: '4 out of 5 stars' }).click();
      const submit = page.getByRole('button', { name: 'Submit review' });
      await submit.click();
      await page.getByRole('alert').filter({ hasText: 'Please write a short review.' }).waitFor();
      assert.equal(posted.length, 0);
      await page.getByRole('textbox', { name: 'Your review' }).fill('  Useful pouch.  ');
      await submit.evaluate(element => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
      assert.ok(await page.evaluate(() => scrollY > 0));
      await submit.click();
      const confirmation = page.getByRole('heading', { name: 'Thank You!' });
      await confirmation.waitFor();
      assert.ok(await confirmation.evaluate(heading => {
        const rect = heading.getBoundingClientRect();
        return document.activeElement === heading && rect.top >= 0 && rect.bottom <= innerHeight &&
          heading.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
      }), 'The buyer must see the confirmation above the footer after submitting on a small screen');
      assert.doesNotMatch(await page.locator('main').innerText(), /coupon|reward|voucher|% off/i);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await goto(path);
      await confirmation.waitFor();
      assert.doesNotMatch(await page.locator('main').innerText(), /REVIEW-FIXTURE|coupon|voucher|% off/i);
      assert.deepEqual(posted, [{ token, rating: 4, body: 'Useful pouch.' }]);

      // Another tab submitted the same link between this page's GET and POST.
      duplicate = true;
      await goto(path);
      await page.getByRole('button', { name: '5 out of 5 stars' }).click();
      await page.getByRole('textbox', { name: 'Your review' }).fill('Second submission');
      await submit.click();
      await confirmation.waitFor();
      assert.equal(posted.length, 2);
      assert.doesNotMatch(await page.locator('main').innerText(), /REVIEW-FIXTURE|coupon|voucher|% off/i);
    } finally {
      await page.unroute('**/api/review*', handle);
      await page.setViewportSize(size);
    }
  });
}
