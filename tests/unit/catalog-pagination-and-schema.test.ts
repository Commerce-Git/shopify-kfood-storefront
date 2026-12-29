import assert from "node:assert/strict";
import test from "node:test";

process.env.NEXT_PUBLIC_SHOPIFY_STORE_DOMAIN = "unit-test.myshopify.com";
process.env.NEXT_PUBLIC_SHOPIFY_STOREFRONT_TOKEN = "unit-test-token";

import { fetchAllCatalogProducts, getCartOptions, getProductByHandle, getPublishedProductHandle, isProductSoldOut } from "../../lib/shopify/api.ts";
import type { ShopifyProduct } from "../../lib/shopify/types.ts";
import { productSchema } from "../../lib/shopify/productSchema.ts";

test("a sold-out first page of variants does not hide an available product", () => {
  const product = {
    availableForSale: true,
    variants: { edges: Array.from({ length: 10 }, () => ({ node: { availableForSale: false } })) },
  };
  assert.equal(isProductSoldOut(product), false);
  assert.equal(isProductSoldOut({ availableForSale: false }), true);
});

test("artist links resolve the current public handle by exact ID in the selected market", async t => {
  const id = "9007199254740993";
  const gid = "gid://shopify/Product/" + id;
  let node: unknown = { id: gid, handle: "판매-상품", availableForSale: false };
  t.mock.method(globalThis, "fetch", async (_input: unknown, init: RequestInit) => {
    const { query, variables } = JSON.parse(String(init.body));
    assert.deepEqual(variables, { id: gid, country: "DE" });
    assert.match(query, /@inContext\(country: \$country\)/);
    assert.doesNotMatch(query, /variants|availableForSale/);
    assert.equal(init.cache, "no-store");
    return Response.json({ data: { node } });
  });
  assert.equal(await getPublishedProductHandle(id, "DE"), "판매-상품");
  node = { id: gid, handle: "renamed" };
  assert.equal(await getPublishedProductHandle(id, "DE"), "renamed");
  for (node of [null, {}, { id: gid + "1", handle: "other" }, { id: gid, handle: "../account" }]) {
    assert.equal(await getPublishedProductHandle(id, "DE"), null);
  }
});

test("product detail reads current purchase prices without a persistent fetch cache", async () => {
  const previousFetch = globalThis.fetch;
  let amount = "34.0";
  globalThis.fetch = async (_input, init) => {
    assert.equal(init?.cache, "no-store");
    assert.equal(init?.next, undefined);
    assert.deepEqual(JSON.parse(String(init?.body)).variables, { handle: "price-test" });
    return Response.json({ data: { product: {
      handle: "price-test", variants: { edges: [{ node: { price: { amount, currencyCode: "USD" } } }] },
    } } });
  };
  try {
    assert.equal((await getProductByHandle("price-test"))?.variants.edges[0].node.price.amount, "34.0");
    amount = "153.0";
    assert.equal((await getProductByHandle("price-test"))?.variants.edges[0].node.price.amount, "153.0");
    amount = "34.0";
    assert.equal((await getProductByHandle("price-test"))?.variants.edges[0].node.price.amount, "34.0");
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("fetchAllCatalogProducts merges multiple pages using cursor pagination", async () => {
  const previousFetch = globalThis.fetch;
  const calls: Array<{ first?: number; after?: string | null }> = [];

  const mockProduct1 = {
    id: "gid://shopify/Product/1",
    handle: "white-porcelain-mug-1",
    title: "White Porcelain Mug 1",
    description: "Handmade ceramic mug",
    descriptionHtml: "<p>Handmade ceramic mug</p>",
    vendor: "Kwon Ceramics",
    productType: "Cup",
    tags: ["ceramic", "mug"],
    availableForSale: true,
    images: { edges: [{ node: { url: "https://cdn.shopify.com/1.jpg", altText: "1", width: 800, height: 800 } }] },
    priceRange: { minVariantPrice: { amount: "45.00", currencyCode: "USD" }, maxVariantPrice: { amount: "45.00", currencyCode: "USD" } },
    variants: { edges: [{ node: { id: "gid://shopify/ProductVariant/1", title: "Default", image: null, compareAtPrice: null, selectedOptions: [], availableForSale: true, price: { amount: "45.00", currencyCode: "USD" } } }] },
  } satisfies ShopifyProduct;

  const mockProduct2 = {
    id: "gid://shopify/Product/2",
    handle: "white-porcelain-mug-2",
    title: "White Porcelain Mug 2",
    description: "Handmade ceramic mug 2",
    descriptionHtml: "<p>Handmade ceramic mug 2</p>",
    vendor: "Kwon Ceramics",
    productType: "Cup",
    tags: ["ceramic", "mug"],
    availableForSale: true,
    images: { edges: [{ node: { url: "https://cdn.shopify.com/2.jpg", altText: "2", width: 800, height: 800 } }] },
    priceRange: { minVariantPrice: { amount: "55.00", currencyCode: "USD" }, maxVariantPrice: { amount: "55.00", currencyCode: "USD" } },
    variants: { edges: [{ node: { id: "gid://shopify/ProductVariant/2", title: "Default", image: null, compareAtPrice: null, selectedOptions: [], availableForSale: true, price: { amount: "55.00", currencyCode: "USD" } } }] },
  } satisfies ShopifyProduct;

  globalThis.fetch = async (input, init) => {
    const bodyStr = typeof init?.body === "string" ? init.body : "{}";
    const parsed = JSON.parse(bodyStr);
    calls.push(parsed.variables);

    if (!parsed.variables?.after) {
      // First page
      return new Response(JSON.stringify({
        data: {
          products: {
            pageInfo: {
              hasNextPage: true,
              endCursor: "cursor-page-1-end",
            },
            edges: [
              { cursor: "cursor-1", node: mockProduct1 },
            ],
          },
        },
      }), { status: 200, headers: { "content-type": "application/json" } });
    }

    // Second page
    return new Response(JSON.stringify({
      data: {
        products: {
          pageInfo: {
            hasNextPage: false,
            endCursor: "cursor-page-2-end",
          },
          edges: [
            { cursor: "cursor-2", node: mockProduct2 },
          ],
        },
      },
    }), { status: 200, headers: { "content-type": "application/json" } });
  };

  try {
    const all = await fetchAllCatalogProducts({ maxItems: 100, pageSize: 1 });
    assert.equal(all.length, 2);
    assert.equal(all[0].handle, "white-porcelain-mug-1");
    assert.equal(all[1].handle, "white-porcelain-mug-2");
    assert.equal(calls.length, 2);
    assert.equal(calls[0].after, null);
    assert.equal(calls[1].after, "cursor-page-1-end");
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("fetchAllCatalogProducts breaks on stalled cursor to prevent infinite loop", async () => {
  const previousFetch = globalThis.fetch;
  let callCount = 0;

  globalThis.fetch = async () => {
    callCount += 1;
    // Returns hasNextPage: true but endCursor is never updated
    return new Response(JSON.stringify({
      data: {
        products: {
          pageInfo: {
            hasNextPage: true,
            endCursor: "stuck-cursor",
          },
          edges: [
            {
              cursor: "stuck-cursor",
              node: {
                id: "gid://shopify/Product/1",
                handle: "stuck-product",
                title: "Stuck Product",
                description: "",
                vendor: "Test",
                productType: "",
                tags: [],
                availableForSale: true,
                images: { edges: [] },
                priceRange: { minVariantPrice: { amount: "10.00", currencyCode: "USD" }, maxVariantPrice: { amount: "10.00", currencyCode: "USD" } },
                variants: { edges: [] },
              },
            },
          ],
        },
      },
    }), { status: 200, headers: { "content-type": "application/json" } });
  };

  try {
    const products = await fetchAllCatalogProducts({ maxItems: 50, pageSize: 10 });
    // Must terminate within 2 calls when cursor doesn't advance
    assert.ok(callCount <= 2, `Expected termination within 2 calls, got ${callCount}`);
    assert.ok(products.length > 0);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("Product page JSON-LD schema does not contain store-wide aggregateRating or review", () => {
  const mockProduct = {
    id: "gid://shopify/Product/100",
    handle: "moon-jar",
    title: "Moon Jar",
    description: "Exquisite handmade Korean moon jar.",
    descriptionHtml: "<p>Exquisite handmade Korean moon jar.</p>",
    vendor: "Moon Atelier",
    productType: "Ceramic",
    tags: ["material:White Porcelain"],
    availableForSale: true,
    images: { edges: [{ node: { url: "https://cdn.shopify.com/moonjar.jpg", altText: "Moon jar", width: 800, height: 800 } }] },
    priceRange: { minVariantPrice: { amount: "280.00", currencyCode: "USD" }, maxVariantPrice: { amount: "280.00", currencyCode: "USD" } },
    variants: { edges: [{ node: { id: "gid://shopify/ProductVariant/100", title: "Default", image: null, compareAtPrice: null, selectedOptions: [], availableForSale: true, price: { amount: "280.00", currencyCode: "USD" } } }] },
  } satisfies ShopifyProduct;

  const id = mockProduct.variants.edges[0].node.id;
  const { jsonLd } = productSchema(mockProduct, 'NL', 'https://blankseoul.com', { [id]: { id, amount: '280.00', maxQuantity: 3 } });
  assert.ok(jsonLd.offers);
  const pending = productSchema(mockProduct, 'NL', 'https://blankseoul.com', { [id]: { id, reason: 'PRICE_PENDING' } });
  assert.equal(pending.jsonLd.offers, undefined);
  const sold = productSchema(mockProduct, 'NL', 'https://blankseoul.com', {
    [id]: { id, amount: '280.00', maxQuantity: 0, reason: 'SOLD_OUT' },
  });
  assert.equal(sold.jsonLd.offers?.availability, 'https://schema.org/OutOfStock');
  assert.equal(jsonLd.url, 'https://blankseoul.com/nl/product/moon-jar');
  assert.equal(jsonLd.offers.url, jsonLd.url);
  assert.equal(jsonLd.sku, undefined, 'do not substitute a Shopify GID for a missing SKU');
  assert.equal(jsonLd.material, 'White Porcelain');
  assert.equal(jsonLd.countryOfOrigin.name, 'South Korea');
  assert.equal(jsonLd.offers.shippingDetails.shippingDestination.addressCountry, 'NL');
  assert.equal('deliveryTime' in jsonLd.offers.shippingDetails, false);
  assert.equal(jsonLd.offers.hasMerchantReturnPolicy.applicableCountry, 'NL');
  assert.equal("aggregateRating" in jsonLd, false);
  assert.equal("review" in jsonLd, false);
  assert.equal(jsonLd["@type"], "Product");
  assert.equal(jsonLd.offers.price, "280.00");
});

test('product options follow every page, including variants after the first 100', async () => {
  const previousFetch = globalThis.fetch;
  const calls: unknown[] = [];
  globalThis.fetch = async (_input, init) => {
    const { variables } = JSON.parse(String(init?.body));
    calls.push(variables);
    return Response.json({ data: { product: { handle: 'many-options', variants: {
      pageInfo: { hasNextPage: !variables.after, endCursor: variables.after ? 'done' : 'next' },
      edges: [{ node: { id: variables.after ? 'variant-101' : 'variant-1' } }],
    } } } });
  };
  try {
    const product = await getProductByHandle('many-options');
    assert.deepEqual(product?.variants.edges.map(edge => edge.node.id), ['variant-1', 'variant-101']);
    assert.deepEqual(calls, [{ handle: 'many-options' }, { handle: 'many-options', after: 'next' }]);
  } finally { globalThis.fetch = previousFetch; }
});

test('cart options page through the same destination without downloading product details or prices', async t => {
  const calls: unknown[] = [];
  const signal = new AbortController().signal;
  t.mock.method(globalThis, 'fetch', async (_input: unknown, init?: RequestInit) => {
    const { query, variables } = JSON.parse(String(init?.body));
    assert.equal(init?.signal, signal);
    assert.equal(init?.cache, 'no-store');
    assert.match(query, /@inContext\(country: \$country\)/);
    assert.doesNotMatch(query, /description|price|images\(/i);
    calls.push(variables);
    return Response.json({ data: { product: { variants: {
      pageInfo: { hasNextPage: !variables.after, endCursor: 'next' },
      edges: [{ node: { id: variables.after ? 'variant-101' : 'variant-1' } }],
    } } } });
  });
  const options = await getCartOptions('many-options', 'DE', signal);
  assert.deepEqual(options.map(option => option.id), ['variant-1', 'variant-101']);
  assert.deepEqual(calls, [{ handle: 'many-options', country: 'DE' }, { handle: 'many-options', country: 'DE', after: 'next' }]);
});

test('catalog outage does not masquerade as a missing product', async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('Unavailable', { status: 503 });
  try { await assert.rejects(() => getProductByHandle('existing-product'), /503/); }
  finally { globalThis.fetch = previousFetch; }
});

test('saved IDs resolve directly even beyond the first catalog page', async () => {
  const { getSavedProducts } = await import('../../lib/shopify/api.ts');
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (_input, init) => {
    const { query, variables } = JSON.parse(String(init?.body));
    assert.match(query, /GetSavedProducts/);
    assert.deepEqual(variables.ids, ['gid://shopify/Product/999']);
    return Response.json({ data: { nodes: [{ id: 'gid://shopify/Product/999', handle: 'old-pouch' }, null] } });
  };
  try { assert.equal((await getSavedProducts(['gid://shopify/product/999']))[0].handle, 'old-pouch'); }
  finally { globalThis.fetch = previousFetch; }
});
