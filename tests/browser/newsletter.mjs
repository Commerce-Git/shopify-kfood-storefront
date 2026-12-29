import assert from 'node:assert/strict';

export async function checkNewsletter({ check, page, goto, accountUser, accountOrder }) {
  await check('Account and tracking forms confirm consent, allow retry and skip subscribers', async () => {
    let subscribed = false;
    let submissions = 0;
    const viewport = page.viewportSize();
    const orders = route => route.fulfill({ json: { orders: [accountOrder], isSubscribed: subscribed } });
    const tracking = route => route.fulfill({ json: {
      maskedEmail: 'b***@example.com',
      isSubscribed: subscribed,
      orders: [{
        name: accountOrder.name, date: 'Oct 16', itemCount: 1, status: 'preparing',
        fulfillmentStatus: 'UNFULFILLED', wmsStatus: 'placed', tracking: null,
      }],
    } });
    const subscribe = route => {
      assert.deepEqual(route.request().postDataJSON(), { email: accountUser.email });
      submissions++;
      return submissions % 2
        ? route.fulfill({ status: 502, json: { success: false, error: 'Retry signup.' } })
        : route.fulfill({ json: { success: true, message: 'Subscription confirmed.' } });
    };

    await page.route('**/api/orders', orders);
    await page.route('**/api/track-order', tracking);
    await page.route('**/api/newsletter', subscribe);
    try {
      const form = page.getByRole('form', { name: 'Newsletter signup' });
      const submit = form.getByRole('button');
      for (const path of ['/account', '/order-lookup']) {
        subscribed = false;
        await page.setViewportSize({ width: path === '/account' ? 320 : 390, height: 800 });
        await goto(path);
        assert.ok(await form.evaluate(node => node.scrollWidth <= node.clientWidth));
        assert.equal(await form.getByRole('textbox').inputValue(), accountUser.email);
        assert.match(await form.innerText(), /No spam\. Unsubscribe anytime\./);
        const privacy = form.getByRole('link', { name: 'Privacy Policy' });
        assert.equal(await privacy.getAttribute('href'), '/policies/privacy');
        assert.equal(await privacy.getAttribute('target'), '_blank');
        assert.equal(await privacy.getAttribute('rel'), 'noopener noreferrer');
        await submit.click();
        await form.getByRole('alert').filter({ hasText: 'Retry signup.' }).waitFor();
        await submit.click();
        await page.getByRole('status').filter({ hasText: 'Subscription confirmed.' }).waitFor();
        assert.equal(await form.count(), 0);
        assert.equal(await page.evaluate(() => Object.keys(localStorage).some(k => k.startsWith('blank_seoul_subscribed_'))), false);
        subscribed = true;
        await goto(path);
        await page.getByText(accountOrder.name, { exact: false }).first().waitFor();
        assert.equal(await form.count(), 0);
      }
      assert.equal(submissions, 4);
    } finally {
      await page.setViewportSize(viewport);
      await page.unroute('**/api/orders', orders);
      await page.unroute('**/api/track-order', tracking);
      await page.unroute('**/api/newsletter', subscribe);
    }
  });
}
