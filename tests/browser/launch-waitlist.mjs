import assert from 'node:assert/strict';

export async function checkLaunchWaitlist({ check, page, goto, variants, accountSession, setActiveAccount }) {
  const cookie = 'sb-zijvqethklunvydtqmak-auth-token';
  const first = accountSession.user;
  const second = { ...first, id: '22222222-2222-4222-8222-222222222222', email: 'buyer-b@example.invalid' };
  const signIn = async (user, notify = false) => {
    setActiveAccount(user);
    const session = { ...accountSession, user };
    await page.context().addCookies([{
      name: cookie, value: 'base64-' + Buffer.from(JSON.stringify(session)).toString('base64url'),
      domain: 'localhost', path: '/',
    }]);
    if (notify) {
      await page.evaluate(({ cookie, session }) => {
        const channel = new BroadcastChannel(cookie);
        channel.postMessage({ event: 'SIGNED_IN', session });
        channel.close();
      }, { cookie, session });
    }
  };
  const reads = [];
  const submissions = [];
  const input = page.locator('#summary-waitlist-email-input');
  const card = page.locator('#summary-waitlist-card');
  const submit = card.getByRole('button', { name: 'Notify Me →' });
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  let delay = false;
  let registered = false;
  const routeHandler = async route => {
    const request = route.request();
    if (request.method() === 'GET') {
      const email = new URL(request.url()).searchParams.get('email');
      reads.push(email);
      return route.fulfill({ json: { registered, email } });
    }
    submissions.push(request.postDataJSON());
    if (delay) await pending;
    if (submissions.length === 1) return route.fulfill({ status: 503, json: { error: 'Retry signup.' } });
    return route.fulfill({ json: { success: true } }).catch(() => {});
  };
  await page.route('**/api/launch-waitlist*', routeHandler);
  try {
    await check('Preview ignores unowned waitlist email and checks the signed-in customer once', async () => {
      await page.setViewportSize({ width: 320, height: 750 });
      await goto('/');
      await page.evaluate(variant => {
        localStorage.setItem('blank-seoul-cart', JSON.stringify([{
          variantId: variant.id, productHandle: 'qa-pouch-2', title: 'Review Pouch 2',
          variantTitle: variant.title, price: variant.price.amount, quantity: 2, image: null,
        }]));
        localStorage.setItem('blank_seoul_waitlist_registered', 'true');
        localStorage.setItem('blank_seoul_waitlist_email', 'previous@example.invalid');
      }, variants[1]);
      await signIn(first);
      await goto('/cart');
      await card.waitFor();
      assert.doesNotMatch(await card.innerText(), /previous@example\.invalid/);
      assert.equal(await input.inputValue(), first.email);
      assert.deepEqual(reads, [first.email]);
      assert.ok(await card.evaluate(node => node.scrollWidth <= node.clientWidth));
      assert.equal(await card.locator('a[href="/policies/privacy"]').count(), 1);
    });
    await check('Waitlist retry, Change and the small-screen action stay in sync', async () => {
      await submit.click();
      await card.getByText('Retry signup.').waitFor();
      await submit.click();
      await card.getByText("You're on the waitlist.").waitFor();
      assert.deepEqual(submissions.map(item => item.email), [first.email, first.email]);
      assert.equal(submissions[1].items[0].title, 'Review Pouch 2');
      await page.getByText('Explore Curations →', { exact: true }).waitFor();
      assert.ok(await card.evaluate(node => node.scrollWidth <= node.clientWidth));
      await goto('/cart');
      await card.getByText("You're on the waitlist.").waitFor();
      assert.deepEqual(reads, [first.email]);
      await card.getByRole('button', { name: 'Change' }).click();
      assert.equal(await input.inputValue(), first.email);
      await page.getByText('Notify Me at Launch →', { exact: true }).waitFor();
    });
    await check('Switching users discards a late waitlist submission and the old draft', async () => {
      delay = true;
      const started = page.waitForRequest(req => req.url().endsWith('/api/launch-waitlist') && req.method() === 'POST');
      await input.fill('changed@example.invalid');
      await submit.click();
      await started;
      await signIn(second, true);
      await page.waitForFunction(email => document.querySelector('#summary-waitlist-email-input')?.value === email, second.email);
      release();
      await page.waitForLoadState('networkidle');
      assert.equal(await input.inputValue(), second.email);
      assert.deepEqual(reads, [first.email, second.email]);
      await goto('/cart');
      assert.equal(await input.inputValue(), second.email);
      assert.doesNotMatch(await card.innerText(), /changed@example\.invalid/);
    });
    await check('Preview recognizes an existing signup without sending another request to join', async () => {
      registered = true;
      const count = submissions.length;
      await goto('/cart');
      await card.getByText("You're on the waitlist.").waitFor();
      assert.ok((await card.innerText()).includes(second.email));
      assert.equal(await input.count(), 0);
      assert.equal(submissions.length, count);
    });
    await check('Guests can join without account lookups or working waitlist storage', async () => {
      const count = reads.length;
      await page.context().clearCookies();
      await page.addInitScript(() => {
        const getItem = Storage.prototype.getItem;
        const setItem = Storage.prototype.setItem;
        for (const fn of [getItem, setItem]) {
          Storage.prototype[fn.name] = function (key, ...args) {
            if (key.includes('blank_seoul_waitlist')) throw new Error('Storage unavailable');
            return fn.call(this, key, ...args);
          };
        }
      });
      await goto('/cart');
      assert.equal(await input.inputValue(), '');
      await input.fill('guest@example.invalid');
      await submit.click();
      await card.getByText("You're on the waitlist.").waitFor();
      assert.equal(submissions.at(-1).email, 'guest@example.invalid');
      assert.equal(reads.length, count);
    });
  } finally {
    release();
    await page.unroute('**/api/launch-waitlist*', routeHandler);
  }
}
