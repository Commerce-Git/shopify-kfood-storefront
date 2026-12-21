import assert from 'node:assert/strict';
import test from 'node:test';
import { quoteBagItem, type BagVariant, type MarketPriceRow } from '../../lib/cart/availability.ts';

const id = 'gid://shopify/ProductVariant/1';
const other = 'gid://shopify/ProductVariant/2';
const productId = 'gid://shopify/Product/100';
const live: BagVariant = {
  id, sku: 'P-1', availableForSale: true, quantityAvailable: 5, currentlyNotInStock: false,
  price: { amount: '33.00', currencyCode: 'USD' }, product: { id: productId },
};

function priceRow(changes: Partial<MarketPriceRow['master_products']> = {}): MarketPriceRow {
  return {
    master_products: {
      shopify_product_id: productId, sku: 'P-1', stock_quantity: 3, net_weight_sales_hold: false,
      options: [], ...changes,
    },
    shopify_sync: { productId, state: 'verified', listId: 'price-us', variants: [{ variantId: id, amount: 33 }] },
  };
}

const blue = { sku: 'P-1', shopify_variant_id: id, stock: 2 };
const red = { sku: 'P-2', shopify_variant_id: other, stock: 6 };
const multi = (...variants: unknown[]) => priceRow({ stock_quantity: 8, options: [{ variants }] });
const quote = (row: MarketPriceRow, changes: Partial<BagVariant> = {}, quantity = 1) =>
  quoteBagItem(id, quantity, { ...live, ...changes }, row);

test('a sale hold overrides a positive local balance and an unchanged Shopify price and stock', () => {
  const held = priceRow({ net_weight_sales_hold: true });
  assert.deepEqual(quote(held), { id, reason: 'UNAVAILABLE', issue: 'Unavailable for this destination.', maxQuantity: 0 });
  assert.equal(quote(priceRow({ stock_quantity: 0 })).maxQuantity, 0);
  assert.equal(quote(priceRow({ stock_quantity: null })).amount, undefined);
  assert.equal(quote(priceRow({ stock_quantity: 3 })).maxQuantity, 3);
});

test('no options and a single remaining option use the product balance and the empty checkpoint key', () => {
  for (const options of [null, [], '[]', [{ variants: [blue] }]]) {
    assert.equal(quote(priceRow({ options, sales_sync: { '': { variant: id } } }), { sku: null }).maxQuantity, 3);
    assert.equal(quote(priceRow({ options, sales_sync: { '': { variant: other } } })).amount, undefined);
  }
  assert.equal(quote(priceRow(), {sku: 'unrelated'}).amount, undefined);
  assert.equal(quote(priceRow({options: [{ variants: [red] }]})).amount, undefined);
});

test('a multi-option bag checks only the matched option and keeps its requested quantity separate from the cap', () => {
  const row = multi(red, blue);
  assert.deepEqual(quote(row, {}, 2), { id, amount: '33.00', maxQuantity: 2 });
  assert.deepEqual(quote(row, {}, 3), { id, amount: '33.00', maxQuantity: 2, quantityExceeded: true, reason: 'QUANTITY_LIMIT' });
  assert.equal(quote(multi({ ...blue, stock: 0, shopify_stock: 99 }, red)).maxQuantity, 0);
  row.master_products.option_sync = { added: ['P-2'] };
  assert.equal(quote(row).maxQuantity, 2);
  row.master_products.option_sync.added = ['P-1'];
  assert.equal(quote(row).maxQuantity, 0);
});

test('legacy JSON may match a unique SKU or a saved ID, never an ambiguous or conflicting option', () => {
  const old = { sku: ' P-1 ', stock: '2' };
  const row = priceRow({ options: JSON.stringify([{ variants: [old, red] }]) });
  assert.equal(quote(row).maxQuantity, 2);
  assert.equal(quote(row, { sku: null }).amount, undefined);
  row.master_products.sales_sync = { 'P-1': { variant: id } };
  assert.equal(quote(row, {sku: null}).maxQuantity, 2);
  row.master_products.sales_sync['P-1'].variant = other;
  assert.equal(quote(row).amount, undefined);
  for (const invalid of [
    multi({ ...blue, shopify_variant_id: other }, red),
    multi(blue, { ...red, shopify_variant_id: id }),
    multi(blue, { ...red, sku: blue.sku }),
    multi({ ...blue, sku: '' }, red),
    multi(old, old),
    multi(red, { ...red, sku: 'P-3' }),
  ]) assert.equal(quote(invalid).amount, undefined);
  assert.equal(quote(multi(blue, red), { sku: red.sku }).amount, undefined);
});

test('corrupt option data cannot become an available aggregate balance', () => {
  for (const options of ['invalid', 1, {}, [null], [{variants: {}}], [{variants: [null]}], [{variants: ['blue']} ]]) {
    assert.equal(quote(priceRow({options})).amount, undefined);
  }
  for (const stock of [null, 3.5, -1, true, '1.3', '', '1e2', '9999999999999999']) {
    assert.equal(quote(multi({ ...blue, stock }, red)).amount, undefined);
  }
});

test('the stricter stock limit wins and even a Shopify backorder cannot exceed DB stock', () => {
  const row = priceRow();
  assert.equal(quote(row, {quantityAvailable: 1}).maxQuantity, 1);
  assert.equal(quote(row, {quantityAvailable: 0}).maxQuantity, 0);
  assert.equal(quote(row, {quantityAvailable: null}).maxQuantity, 3);
  assert.equal(quote(row, {currentlyNotInStock: true, quantityAvailable: 0}).maxQuantity, 3);
  assert.equal(quote(row, {availableForSale: false}).maxQuantity, 0);
  assert.equal(quote(row, {quantityAvailable: 1.2}).amount, undefined);
  assert.equal(quoteBagItem(id, 1, null, row).amount, undefined);
});

test('only a unique matching USD price receipt for the same product and variant authorizes checkout', () => {
  const row = priceRow();
  const fixed = { variantId: id, amount: 33 };
  assert.equal(quoteBagItem(id, 1, live, undefined).amount, undefined);
  assert.equal(quote(priceRow({shopify_product_id: 'wrong'})).amount, undefined);
  assert.equal(quote(row, { id: other }).amount, undefined);
  assert.equal(quote(row, { price: { amount: '33.00', currencyCode: 'EUR' } }).amount, undefined);
  for (const amount of ['0x21', '3.3e1', '33 ', '$33']) {
    assert.equal(quote(row, { price: { amount, currencyCode: 'USD' } }).amount, undefined);
  }
  assert.equal(quote({ ...row, shopify_sync: { ...row.shopify_sync, listId: ' ' } }).amount, undefined);
  for (const shopify_sync of [null, {productId:'wrong', variants:[fixed]},
    ...[[], [fixed, fixed], [{...fixed, amount: 34}], [{...fixed, variantId: other}]].map(variants => ({productId, variants})),
  ]) assert.equal(quote({ ...row, shopify_sync: shopify_sync && { ...row.shopify_sync, ...shopify_sync } }).amount, undefined);
});

test('only a confirmed fixed price for this option can survive a new generation or a partial failure', () => {
  const row = priceRow();
  const receipt = (state: string, amount: number | null, confirmedAmount?: number | null, remote = 42) =>
    quote({ ...row, shopify_sync: { productId, listId: 'list', state, variants: [{ variantId: id, amount, confirmedAmount }] } },
      { price: { amount: String(remote), currencyCode: 'USD' } });
  assert.equal(receipt('verified', 42).amount, '42');
  for (const state of ['pending', 'attention']) {
    assert.equal(receipt(state, 42, 42).amount, '42');
    assert.equal(receipt(state, 42).reason, 'PRICE_PENDING');
    assert.equal(receipt(state, 43, 42, 43).reason, 'PRICE_PENDING');
    assert.equal(receipt(state, 45, null, 45).reason, 'PRICE_PENDING');
    assert.equal(receipt(state, 42, 42, 45).reason, 'PRICE_PENDING');
    assert.equal(receipt(state, 45, 45, 45).amount, '45');
    assert.equal(receipt(state, null, 42).reason, 'PRICE_PENDING');
  }
  assert.equal(receipt('verified', 42, null).reason, 'PRICE_PENDING');
  assert.equal(receipt('unknown', 42, 42).reason, 'PRICE_PENDING');
  assert.equal(quote(priceRow({ stock_quantity: 0 })).reason, 'SOLD_OUT');
  assert.equal(quoteBagItem(id, 1, null, row).reason, 'UNAVAILABLE');
  assert.equal(quote(priceRow({ stock_quantity: null })).reason, 'CHECK_FAILED');
});
