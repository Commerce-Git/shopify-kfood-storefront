import assert from 'node:assert/strict';
import test from 'node:test';
import { boundedQuantity, countCartItems, matchingVariant, mergeCartItems, parseCart, sameCartSelection, stockLimitForVariant } from '../../lib/cart/items.ts';
import { checkoutDestination, checkoutErrorMessage, checkoutIssue, CheckoutError, confirmCheckoutCountry, withCheckoutLock, type CheckoutResponse } from '../../lib/cart/checkout.ts';
import { BagDestinationError } from '../../lib/cart/market-prices.ts';
import { cartSubtotalCents, formatUsd, lineCents, usdCents } from '../../lib/cart/money.ts';
import { BACKUP_STORAGE_KEY, CART_STORAGE_KEY, finishBackup, readBackup, redirectWithBackup } from '../../lib/cart/backup.ts';
import type { CartItem, ShopifyProductVariant } from '../../lib/shopify/types.ts';
import { cartCreateQuery } from '../../lib/shopify/queries.ts';

const item: CartItem = { variantId: 'gid://shopify/ProductVariant/1', productHandle: 'pouch', title: 'Pouch', variantTitle: 'Blue', price: '33.00', quantity: 2, image: null, stockLimit: 5 };

test('cart counts use all units across distinct options', () => {
  assert.equal(countCartItems([]), 0);
  assert.equal(countCartItems([item]), 2);
  assert.equal(countCartItems([item, { quantity: 3 }]), 5);
});

test('corrupt storage never produces NaN totals or invalid checkout quantities', () => {
  assert.deepEqual(parseCart('{broken'), []);
  for (const override of [{ price: 'oops' }, { price: '-1' }, { price: '' }, { quantity: '2' }, { quantity: 1.2 }, { quantity: -1 }, { variantId: 123 }, { productHandle: null }]) {
    assert.deepEqual(parseCart(JSON.stringify([{ ...item, ...override }])), []);
  }
  assert.deepEqual(parseCart(JSON.stringify([item])), [item]);
});

test('first add, repeated add and bundle/backup merge respect latest limits and price', () => {
  assert.equal(mergeCartItems([], [{ ...item, quantity: 8 }])[0].quantity, 5);
  const result = mergeCartItems([item], [{ ...item, quantity: 4, price: '40', stockLimit: 3 }]);
  assert.equal(result[0].quantity, 3);
  assert.equal(result[0].price, '40');
  assert.equal(result[0].stockLimit, 3);
  assert.equal(mergeCartItems([item], [{ ...item, stockLimit: null, quantity: 8 }])[0].quantity, 10);
  assert.deepEqual(mergeCartItems([], [{ ...item, stockLimit: 0 }]), []);
  assert.equal(mergeCartItems([item], [{ ...item, stockLimit: 1 }])[0].quantity, 2);
  assert.equal(mergeCartItems([item], [{ ...item, stockLimit: 0 }])[0].quantity, 2);
});

test('changing an option, amount or quantity invalidates the requested checkout, refreshing a limit alone does not', () => {
  const other = { ...item, variantId: 'gid://shopify/ProductVariant/2' };
  for (const changed of [[], [other], [item, other], [{ ...item, price: '42' }], [{ ...item, quantity: 1 }]]) {
    assert.equal(sameCartSelection(changed, [item]), false);
  }
  assert.equal(sameCartSelection([{ ...item, stockLimit: 3, price: '33' }], [item]), true);
});

test('quantity and Shopify availability distinguish unavailable, tracked and backorder products', () => {
  assert.equal(boundedQuantity(NaN, 5), 0);
  assert.equal(boundedQuantity(1.2), 0);
  assert.equal(stockLimitForVariant({ availableForSale: false, quantityAvailable: 5 }), 0);
  assert.equal(stockLimitForVariant({ availableForSale: true, quantityAvailable: 0, currentlyNotInStock: true }), null);
  assert.equal(stockLimitForVariant({ availableForSale: true, quantityAvailable: 4 }), 4);
});

test('nonexistent option combinations must never fall back to the first variant', () => {
  const variant = { ...item, id: item.variantId, selectedOptions: [{ name: 'Color', value: 'Blue' }, { name: 'Size', value: 'S' }] } as unknown as ShopifyProductVariant;
  assert.equal(matchingVariant([variant], { Color: 'Red', Size: 'S' }), undefined);
  assert.equal(matchingVariant([variant], { Color: 'Blue', Size: 'S' }), variant);
});

function response(): CheckoutResponse {
  return { cartCreate: { userErrors: [], warnings: [], cart: { id: 'cart', buyerIdentity: { countryCode: 'US' }, checkoutUrl: 'https://checkout.example.com/c/1', discountCodes: [], lines: { pageInfo: { hasNextPage: false }, edges: [{ node: { quantity: 2, merchandise: { id: item.variantId, price: { amount: item.price, currencyCode: 'USD' } } } }] } } } };
}

test('checkout redirects only with a complete accepted cart', () => {
  assert.equal(checkoutDestination(response(), [item], 'US', null), 'https://checkout.example.com/c/1');
  const partial = response(); partial.cartCreate.cart!.lines.edges[0].node.quantity = 1;
  assert.throws(() => checkoutDestination(partial, [item], 'US', null), /Availability has changed/);
  const missing = response(); missing.cartCreate.cart = null;
  assert.throws(() => checkoutDestination(missing, [item], 'US', null), /temporarily unavailable/);
  const warnings = response(); warnings.cartCreate.warnings.push({ message: 'Inventory changed' });
  assert.throws(() => checkoutDestination(warnings, [item], 'US', null), /Inventory changed/);
  const error = response(); error.cartCreate.userErrors.push({ message: 'Unavailable product' });
  assert.throws(() => checkoutDestination(error, [item], 'US', null), /Unavailable product/);
});

test('only a selected coupon adds discount fields to the checkout request', () => {
  assert.doesNotMatch(cartCreateQuery(false), /discountCodes/);
  const withCode = cartCreateQuery(true);
  assert.match(withCode, /\$discountCodes: \[String!\]!/);
  assert.match(withCode, /discountCodes: \$discountCodes/);
  assert.match(withCode, /discountCodes \{ code applicable \}/);
});

test('checkout never silently drops an inapplicable coupon', () => {
  assert.throws(() => checkoutDestination(response(), [item], 'US', 'SAVE10'), /coupon cannot/);
  const accepted = response(); accepted.cartCreate.cart!.discountCodes = [{ code: 'save10', applicable: true }];
  assert.ok(checkoutDestination(accepted, [item], 'US', 'SAVE10').startsWith('https://'));
});


test('checkout connectivity errors are readable without leaking technical response details', () => {
  assert.match(checkoutErrorMessage(new Error('[Storefront API] HTTP 503')), /couldn’t connect/);
  assert.match(checkoutErrorMessage(new DOMException('Timeout', 'TimeoutError')), /taking longer/);
  assert.equal(checkoutErrorMessage(new CheckoutError('Coupon has expired.')), 'Coupon has expired.');
});

test('a Shopify cart repriced after the final bag quote requires another review', () => {
  const result = response();
  const variant = result.cartCreate.cart!.lines.edges[0].node.merchandise;
  for (const price of [{ amount: '32', currencyCode: 'USD' }, { amount: item.price, currencyCode: 'EUR' }, undefined]) {
    variant.price = price;
    assert.throws(() => checkoutDestination(result, [item], 'US', null), /Prices changed/);
  }
});

test('unit prices, line totals and subtotals are exact safe USD cents', () => {
  for (const price of ['33', '33.0', '33.00', '33.0000']) assert.equal(usdCents(price), 3300);
  for (const price of [null, 33, '', '0', '-1', '3e1', ' 1', '1.', '33.001', '33.0001', '90071992547409.92']) {
    assert.equal(usdCents(price), null);
  }
  assert.equal(formatUsd(lineCents('0.29', 3)), '$0.87');
  assert.equal(formatUsd(cartSubtotalCents([{price:'0.10',quantity:1},{price:'0.20',quantity:1}])), '$0.30');
  assert.equal(formatUsd(usdCents('90071992547409.91')), '$90071992547409.91');
  assert.equal(lineCents('1.99', Number.MAX_SAFE_INTEGER), null);
  assert.equal(cartSubtotalCents([{price:'90071992547409.91',quantity:1},item]), null);
  assert.equal(formatUsd(null), '—');
});

test('one checkout accepts 250 different lines, never truncates or splits 251', () => {
  assert.equal(checkoutIssue(1, 25100), null);
  assert.equal(checkoutIssue(250, 50000), null);
  assert.match(checkoutIssue(251, 50200) ?? '', /250 different/);
  assert.match(checkoutIssue(1, null) ?? '', /total/);
});

test('a stale or absent Shopify country blocks even identical prices and quantities', () => {
  for (const countryCode of ['DE', null, '']) {
    const result = response();
    result.cartCreate.cart!.buyerIdentity.countryCode = countryCode;
    assert.throws(() => checkoutDestination(result, [item], 'US', null), BagDestinationError);
  }
  const partial = response();
  partial.cartCreate.cart!.lines.pageInfo.hasNextPage = true;
  assert.throws(() => checkoutDestination(partial, [item], 'US', null), /Availability/);
  const malformed = response();
  malformed.cartCreate.cart!.lines.edges[0].node.quantity = 1.5;
  assert.throws(() => checkoutDestination(malformed, [item], 'US', null), /Availability/);
});

test('late market check reads a fresh response and never guesses a country on errors', async t => {
  const replies = [Response.json({ country: 'US' }), Response.json({ country: 'DE' }),
    Response.json({}), Response.json({ country: 'US' }, { status: 503 })];
  const signal = new AbortController().signal;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, '/api/market');
    assert.equal(init.cache, 'no-store');
    assert.equal(init.signal, signal);
    return replies.shift();
  });
  const verify = () => confirmCheckoutCountry('US', signal);
  await verify();
  await assert.rejects(verify, BagDestinationError);
  await assert.rejects(verify, BagDestinationError);
  await assert.rejects(verify, CheckoutError);
});

test('a browser without Web Locks can still use the guarded checkout flow', async () => {
  let calls = 0;
  await withCheckoutLock(async () => { calls++; });
  assert.equal(calls, 1);
});

function storageFixture() {
  const entries = new Map([[CART_STORAGE_KEY, JSON.stringify([item])]]);
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => { entries.set(key, value); },
    removeItem: (key: string) => { entries.delete(key); },
  };
}

test('checkout handoff and restore preserve later edits and consume a snapshot once', () => {
  const storage = storageFixture();
  assert.throws(() => redirectWithBackup(storage, [{...item, price:'40'}], () => assert.fail()), /bag changed/);
  assert.equal(storage.getItem(BACKUP_STORAGE_KEY), null);
  redirectWithBackup(storage, [item], () => assert.deepEqual(JSON.parse(storage.getItem(CART_STORAGE_KEY)!), []));
  const snapshot = storage.getItem(BACKUP_STORAGE_KEY)!;
  assert.deepEqual(readBackup(snapshot), [item]);
  storage.setItem(CART_STORAGE_KEY, JSON.stringify([{ ...item, quantity: 4 }]));
  finishBackup(storage, snapshot, true);
  finishBackup(storage, snapshot, true);
  assert.equal(storage.getItem(BACKUP_STORAGE_KEY), null);
  assert.equal(parseCart(storage.getItem(CART_STORAGE_KEY))[0].quantity, 6);
  assert.equal(readBackup(JSON.stringify({ timestamp:'2000-01-01',items:[item] })), null);
  assert.equal(readBackup('invalid'), null);
});

test('a failed backup, cart clear, redirect or restore never loses the recoverable selection', () => {
  const storage = storageFixture();
  storage.setItem(BACKUP_STORAGE_KEY, 'prior');
  for (const key of [BACKUP_STORAGE_KEY, CART_STORAGE_KEY, 'redirect']) {
    const guarded = { ...storage, setItem: (k: string, v: string) => {
      if (k === key) throw new Error('full');
      storage.setItem(k, v);
    } };
    let redirects = 0;
    assert.throws(() => redirectWithBackup(guarded, [item], () => { redirects++; throw Error('navigation'); }));
    assert.equal(redirects, key === 'redirect' ? 1 : 0);
    assert.deepEqual(parseCart(storage.getItem(CART_STORAGE_KEY)), [item]);
    assert.equal(storage.getItem(BACKUP_STORAGE_KEY), 'prior');
  }
  redirectWithBackup(storage, [item], () => {});
  const snapshot = storage.getItem(BACKUP_STORAGE_KEY)!;
  assert.throws(() => finishBackup({ ...storage, removeItem() { throw Error('blocked'); } }, snapshot, true));
  assert.equal(storage.getItem(CART_STORAGE_KEY), '[]');
  assert.equal(storage.getItem(BACKUP_STORAGE_KEY), snapshot);
  finishBackup(storage, snapshot, false);
  assert.equal(storage.getItem(BACKUP_STORAGE_KEY), null);
});
