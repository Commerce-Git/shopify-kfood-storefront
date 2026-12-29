import { storefrontFetch } from "./storefront.ts";
import { GET_SAVED_PRODUCTS, GET_ALL_PRODUCTS, GET_SHELF_PRODUCTS, GET_PRODUCT_BY_HANDLE, GET_BASE_PRODUCT_BY_HANDLE, GET_CART_OPTIONS, GET_COLLECTION_BY_HANDLE, GET_ALL_COLLECTIONS, SEARCH_PRODUCTS } from "./queries.ts";
import type { CollectionListing, ShelfProduct, ProductCardData, ProductVariantOption, ShopifyProduct, ShopifyCollection } from "./types.ts";

// ---- API Response Shapes ----

interface ProductsResponse<T = ShopifyProduct> {
  products: {
    pageInfo?: {
      hasNextPage: boolean;
      endCursor: string | null;
    };
    edges: {
      cursor?: string;
      node: T;
    }[];
  };
}

type ProductOptions = {
  variants: {
    pageInfo?: ShopifyProduct['variants']['pageInfo'];
    edges: { node: ProductVariantOption }[];
  };
};

interface CollectionByHandleResponse {
  collection: CollectionListing | null;
}

interface CollectionsResponse {
  collections: {
    edges: {
      node: ShopifyCollection;
    }[];
  };
}

// ---- Public API Functions ----

export interface ProductsPageResult<T = ShopifyProduct> {
  products: T[];
  pageInfo: {
    hasNextPage: boolean;
    endCursor: string | null;
  };
}

export interface FetchCatalogOptions {
  maxItems?: number;
  pageSize?: number;
}

export async function searchProducts(query: string, after: string | null = null, country?: string): Promise<ProductsPageResult<ProductCardData> & { totalCount: number }> {
  const data = await storefrontFetch<{ search: ProductsResponse<ProductCardData>['products'] & { totalCount: number } }>(SEARCH_PRODUCTS, {
    query: query.trim().slice(0, 200), first: 24, after, country,
  });
  return {
    products: data.search.edges.map(edge => edge.node),
    pageInfo: data.search.pageInfo || { hasNextPage: false, endCursor: null },
    totalCount: data.search.totalCount,
  };
}

/**
 * Fetch a single page of products from Shopify with cursor pagination info.
 */
export async function getProductsPage(options?: {
  first?: number;
  after?: string | null;
  country?: string;
}): Promise<ProductsPageResult<ProductCardData>> {
  const data = await storefrontFetch<ProductsResponse<ProductCardData>>(GET_ALL_PRODUCTS, {
    first: options?.first ?? 250,
    after: options?.after || null, country: options?.country,
  });
  return {
    products: (data.products?.edges || []).map((edge) => edge.node),
    pageInfo: data.products?.pageInfo || { hasNextPage: false, endCursor: null },
  };
}

/**
 * Robust Cursor Pagination: Fetches all catalog products across multiple pages (Task F).
 * - Enforces safety guards: maxPages, maxItems cap.
 * - Detects stalled cursors to guarantee deadlock/infinite loop prevention.
 * - Suitable for sitemap and catalog building without rate-limit exhaustion.
 */
export async function fetchAllCatalogProducts(
  options: FetchCatalogOptions = {}
): Promise<ProductCardData[]> {
  const maxItems = options.maxItems ?? 1000;
  const pageSize = Math.min(options.pageSize ?? 250, 250);
  const maxPages = Math.ceil(maxItems / pageSize) + 2;

  const allProducts: ProductCardData[] = [];
  let currentCursor: string | null = null;
  let pageCount = 0;

  while (pageCount < maxPages && allProducts.length < maxItems) {
    pageCount += 1;
    const page = await getProductsPage({
      first: pageSize,
      after: currentCursor,
    });

    if (page.products.length === 0) break;

    allProducts.push(...page.products);

    if (!page.pageInfo.hasNextPage || !page.pageInfo.endCursor) {
      break;
    }

    // Stalled cursor guard: If Shopify returns an identical cursor, terminate to prevent infinite loop
    if (page.pageInfo.endCursor === currentCursor) {
      console.warn(`[fetchAllCatalogProducts] Stalled cursor detected (${currentCursor}), terminating pagination.`);
      break;
    }

    currentCursor = page.pageInfo.endCursor;
  }

  return allProducts.slice(0, maxItems);
}

export async function getShelfProducts(country: string): Promise<ShelfProduct[]> {
  const data = await storefrontFetch<ProductsResponse<ShelfProduct>>(GET_SHELF_PRODUCTS, { first: 50, country });
  return data.products.edges.map(({ node }) => node);
}

/** Only the public channel can resolve an artist's link. Sold-out products remain visible. */
export async function getPublishedProductHandle(id: string, country: string): Promise<string | null> {
  const gid = 'gid://shopify/Product/' + id;
  const { node } = await storefrontFetch<{ node: { id?: string; handle?: string } | null }>(
    `query GetPublishedProductHandle($id: ID!, $country: CountryCode!) @inContext(country: $country) {
      node(id: $id) { ... on Product { id handle } }
    }`,
    { id: gid, country },
    { cache: 'no-store', signal: AbortSignal.timeout(5000) },
  );
  return node?.id === gid && node.handle && /^[\p{Letter}\p{Number}_-]+$/u.test(node.handle)
    ? node.handle : null;
}

/**
 * Fetch a single product by its URL handle (slug).
 * Returns null if not found.
 */
export async function getProductByHandle(
  handle: string, options: { signal?: AbortSignal; country?: string } = {}
): Promise<ShopifyProduct | null> {
  const query = options.country ? GET_PRODUCT_BY_HANDLE : GET_BASE_PRODUCT_BY_HANDLE;
  return productWithAllOptions<ShopifyProduct>(query, handle, options);
}

export async function getCartOptions(handle: string, country: string, signal: AbortSignal) {
  const product = await productWithAllOptions<ProductOptions>(GET_CART_OPTIONS, handle, { country, signal });
  return product?.variants.edges.map(({ node }) => node) ?? [];
}

async function productWithAllOptions<T extends ProductOptions>(
  query: string, handle: string, options: { country?: string; signal?: AbortSignal },
) {
  const read = (after?: string) => storefrontFetch<{ product: T | null }>(
    query, { handle, country: options.country, after }, { cache: 'no-store', signal: options.signal },
  );
  const data = await read();
  const product = data.product;
  if (!product) return null;
  let pageInfo = product.variants.pageInfo;
  const seen = new Set<string>();
  while (pageInfo?.hasNextPage) {
    const after = pageInfo.endCursor;
    if (!after || seen.has(after)) throw new Error('Product options could not be loaded. Please retry.');
    seen.add(after);
    const next = await read(after);
    if (!next.product) throw new Error('Product options could not be loaded. Please retry.');
    product.variants.edges.push(...next.product.variants.edges);
    pageInfo = next.product.variants.pageInfo;
  }
  product.variants.pageInfo = pageInfo;
  return product;
}

/**
 * Fetch a single collection by its URL handle (slug).
 * Returns null if not found.
 */
export async function getCollectionByHandle(
  handle: string, options: { first?: number; after?: string | null; country?: string } = {}
): Promise<CollectionListing | null> {
  const data = await storefrontFetch<CollectionByHandleResponse>(GET_COLLECTION_BY_HANDLE, {
    handle, first: options.first ?? 48, after: options.after || null, country: options.country,
  });
  return data.collection;
}

/**
 * Fetch all collections
 */
export async function getAllCollections(limit = 20): Promise<ShopifyCollection[]> {
  try {
    const data = await storefrontFetch<CollectionsResponse>(
      GET_ALL_COLLECTIONS,
      { first: limit }
    );
    return data.collections.edges.map((edge) => edge.node);
  } catch (error) {
    console.error("[getAllCollections]", error);
    return [];
  }
}

// ---- Helper Utilities ----

/** Extract the first image URL from a product, or return a fallback */
export function getProductImage(product: ShopifyProduct): string {
  return product.images.edges[0]?.node.url || "/assets/blank_seoul_symbol.png";
}

/** Extract the first image alt text */
export function getProductImageAlt(product: ShopifyProduct): string {
  return product.images.edges[0]?.node.altText || product.title;
}

/** Get all product images */
export function getProductImages(
  product: ShopifyProduct
): { url: string; alt: string; width: number; height: number }[] {
  return product.images.edges.map((edge) => ({
    url: edge.node.url,
    alt: edge.node.altText || product.title,
    width: edge.node.width,
    height: edge.node.height,
  }));
}

/** Format a price string (e.g., "39.99" → "$39.99") */
export function formatPrice(amount: string, currency = "USD"): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
  }).format(parseFloat(amount));
}

/** Get the first variant ID (needed for checkout) */
export function getFirstVariantId(product: ShopifyProduct): string {
  return product.variants.edges[0]?.node.id || "";
}

/** Get price and compare-at-price */
export function getProductPricing(product: ShopifyProduct) {
  const variant = product.variants.edges[0]?.node;
  return {
    price: variant?.price.amount || "0",
    compareAtPrice: variant?.compareAtPrice?.amount || null,
    currency: variant?.price.currencyCode || "USD",
  };
}

/** Product-level availability covers variants beyond the current page. */
export function isProductSoldOut(product: Pick<ShopifyProduct, 'availableForSale'>): boolean {
  return !product.availableForSale;
}

/** Saved items remain reachable when they leave the newest catalog page. */
export async function getSavedProducts(keys: string[], country?: string): Promise<ShopifyProduct[]> {
  const unique = [...new Set(keys)];
  const ids = unique.filter(key => /^gid:\/\/shopify\/product\/\d+$/i.test(key))
    .map(id => id.replace(/^gid:\/\/shopify\/product\//i, 'gid://shopify/Product/'));
  const handles = unique.filter(key => !key.includes('://'));
  const products: ShopifyProduct[] = [];
  for (let index = 0; index < ids.length; index += 250) {
    const data = await storefrontFetch<{ nodes: (ShopifyProduct | null)[] }>(GET_SAVED_PRODUCTS, { ids: ids.slice(index, index + 250), country });
    products.push(...data.nodes.filter((product): product is ShopifyProduct => !!product?.id));
  }
  // Older storage used handles. Resolve those directly too, in bounded batches.
  for (let index = 0; index < handles.length; index += 10) {
    const batch = await Promise.all(handles.slice(index, index + 10).map(handle => getProductByHandle(handle, { country })));
    products.push(...batch.filter((product): product is ShopifyProduct => !!product));
  }
  return [...new Map(products.map(product => [product.id, product])).values()];
}
