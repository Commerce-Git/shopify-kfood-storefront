import { storefrontFetch } from './storefront.ts';
import type { ShopifyProduct } from './types.ts';
import type { Studio } from '../artists.ts';

type Listing = Pick<ShopifyProduct, 'id' | 'vendor'>;
type PageInfo = { hasNextPage: boolean; endCursor: string | null };
type Listings = { nodes: Listing[]; pageInfo: PageInfo };

function vendorFilter(vendors: string[]) {
  if (!vendors.length || vendors.some(name => !name.trim())) throw new Error('Missing artist vendor');
  return vendors.map(name => 'vendor:' + JSON.stringify(name)).join(' OR ');
}

function nextPage(page: PageInfo, size: number, visited: Set<string>) {
  if (!page.hasNextPage) return null;
  if (!size || !page.endCursor || visited.has(page.endCursor)) throw new Error('Invalid Shopify artist page cursor');
  visited.add(page.endCursor);
  return page.endCursor;
}

// Shopify's vendor search also returns similar names. Only exact account names
// and registered aliases may contribute to the grid, count or followed works.
function includeListing(ids: Set<string>, vendors: string[], item: Listing) {
  if (!vendors.includes(item.vendor.trim()) || ids.has(item.id)) return false;
  ids.add(item.id);
  return true;
}

type Work = Pick<ShopifyProduct, 'id' | 'handle' | 'title' | 'vendor' | 'availableForSale'> & {
  images: { edges: { node: { url: string; altText: string | null } }[] };
  variants: { edges: { node: Pick<ShopifyProduct['variants']['edges'][number]['node'], 'price' | 'compareAtPrice'> }[] };
};

const pageSize = 48;
const worksQuery = `
  query ArtistWorks($country: CountryCode!, $filter: String!, $after: String, $first: Int!) @inContext(country: $country) {
    products(first: $first, after: $after, query: $filter, sortKey: CREATED_AT, reverse: true) {
      edges { cursor node {
        id handle title vendor availableForSale
        images(first: 1) { edges { node { url altText } } }
        variants(first: 1) { edges { node {
          price { amount currencyCode } compareAtPrice { amount currencyCode }
        } } }
      } }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

export async function artistWorks(country: string, vendors: string[], after: string | null) {
  const filter = vendorFilter(vendors);
  const signal = AbortSignal.timeout(10000);
  const initialCursor = after;
  const products: Work[] = [];
  const ids = new Set<string>();
  const visited = new Set(after ? [after] : []);
  let lastMatch: string | null = null;
  // Look ahead by one matching item so a fuzzy match never creates an empty next page.
  do {
    const { products: result } = await storefrontFetch<{
      products: { edges: { cursor: string; node: Work }[]; pageInfo: PageInfo };
    }>(worksQuery, { country, filter, after, first: pageSize + 1 }, { signal });
    for (const { cursor, node } of result.edges) {
      if (!includeListing(ids, vendors, node)) continue;
      if (products.length === pageSize) {
        if (!lastMatch || lastMatch === initialCursor) {
          throw new Error('Invalid Shopify artist page cursor');
        }
        return { products, next: lastMatch };
      }
      products.push(node);
      lastMatch = cursor;
    }
    after = nextPage(result.pageInfo, result.edges.length, visited);
  } while (after);
  return { products, next: null };
}

const countQuery = `
  query ArtistWorkCount($country: CountryCode!, $filter: String!, $after: String) @inContext(country: $country) {
    products(first: 250, after: $after, query: $filter, sortKey: CREATED_AT, reverse: true) {
      nodes { id vendor }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

async function scanArtist(country: string, vendors: string[]) {
  const filter = vendorFilter(vendors);
  const ids = new Set<string>();
  const visited = new Set<string>();
  const signal = AbortSignal.timeout(30000);
  let after: string | null = null;
  do {
    const { products }: { products: Listings } = await storefrontFetch(
      countQuery, { country, filter, after }, { cache: 'no-store', signal });
    for (const node of products.nodes) includeListing(ids, vendors, node);
    after = nextPage(products.pageInfo, products.nodes.length, visited);
  } while (after);
  return ids.size;
}

const countsInFlight = new Map<string, Promise<number>>();

export function countArtistWorks(country: string, vendors: string[]) {
  const key = JSON.stringify([country, vendors]);
  const pending = countsInFlight.get(key);
  if (pending) return pending;
  const count = scanArtist(country, vendors).finally(() => countsInFlight.delete(key));
  countsInFlight.set(key, count);
  return count;
}

// Each alias is a separate newest-first connection, even when one studio has
// thousands of products. Only server-generated indexes enter the query string.
export async function latestArtistIds(country: string, studios: Studio[]) {
  const ids = new Map<string, Set<string>>();
  const signal = AbortSignal.timeout(10000);
  const batchSize = 10;
  for (let start = 0; start < studios.length; start += batchSize) {
    let pending = studios.slice(start, start + batchSize).map(studio => {
      const found = new Set<string>();
      ids.set(studio.profile.slug, found);
      return { found, vendors: studio.vendors, after: null as string | null, visited: new Set<string>() };
    });
    while (pending.length) {
      const args = ['$country: CountryCode!'];
      const variables: Record<string, string | null> = { country };
      const queries = pending.map(({ vendors, after }, i) => {
        args.push(`$filter${i}: String!`, `$after${i}: String`);
        variables['filter' + i] = vendorFilter(vendors);
        variables['after' + i] = after;
        return `s${i}: products(first: ${after ? 250 : 3}, query: $filter${i}, after: $after${i}, sortKey: CREATED_AT, reverse: true) {
          nodes { id vendor } pageInfo { hasNextPage endCursor }
        }`;
      });
      const data = await storefrontFetch<Record<string, Listings>>(
        `query FollowedArtistWorks(${args.join(', ')}) @inContext(country: $country) { ${queries.join('\n')} }`,
        variables, { signal });
      pending = pending.filter((entry, i) => {
        const { nodes, pageInfo } = data['s' + i];
        for (const node of nodes) {
          includeListing(entry.found, entry.vendors, node);
          if (entry.found.size === 3) return false;
        }
        entry.after = nextPage(pageInfo, nodes.length, entry.visited);
        return !!entry.after;
      });
    }
  }
  return ids;
}
