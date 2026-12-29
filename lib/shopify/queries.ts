// Shopify Storefront API — GraphQL Queries & Mutations

export const PRODUCT_SUGGESTIONS = `
  query ProductSuggestions($query: String!, $country: CountryCode!) @inContext(country: $country) {
    predictiveSearch(query: $query, types: [PRODUCT], limit: 3, unavailableProducts: LAST) {
      products { handle title featuredImage { url } }
    }
  }
`;

/** Full-text, relevant product results with bounded cursor pagination. */
export const SEARCH_PRODUCTS = `
  query SearchProducts($query: String!, $first: Int!, $after: String, $country: CountryCode) @inContext(country: $country) {
    search(query: $query, first: $first, after: $after, types: [PRODUCT], prefix: LAST, unavailableProducts: LAST) {
      totalCount
      pageInfo { hasNextPage endCursor }
      edges {
        node {
          ... on Product {
            id handle title availableForSale
            images(first: 1) { edges { node { url altText width height } } }
            priceRange { minVariantPrice { amount currencyCode } maxVariantPrice { amount currencyCode } }
          }
        }
      }
    }
  }
`;

/** Fetch a single product by its handle (URL slug) */
function productByHandleQuery(contextual: boolean) {
  const countryVariable = contextual ? ", $country: CountryCode!" : "";
  const context = contextual ? " @inContext(country: $country)" : "";
  return `
  query GetProductByHandle($handle: String!, $after: String${countryVariable})${context} {
    product(handle: $handle) {
      id
      handle
      title
      description
      descriptionHtml
      tags
      vendor
      productType
      availableForSale
      images(first: 20) {
        edges {
          node {
            url
            altText
            width
            height
          }
        }
      }
      variants(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        edges {
          node {
            id
            sku
            title
            availableForSale
            quantityAvailable
            currentlyNotInStock
            price {
              amount
              currencyCode
            }
            compareAtPrice {
              amount
              currencyCode
            }
            image {
              url
              altText
              width
              height
            }
            selectedOptions {
              name
              value
            }
          }
        }
      }
      priceRange {
        minVariantPrice {
          amount
          currencyCode
        }
        maxVariantPrice {
          amount
          currencyCode
        }
      }
    }
  }
`;
}

export const GET_PRODUCT_BY_HANDLE = productByHandleQuery(true);
export const GET_BASE_PRODUCT_BY_HANDLE = productByHandleQuery(false);

// The cart only needs picker labels and images. Prices come from the bag check.
export const GET_CART_OPTIONS = `
  query CartOptions($handle: String!, $country: CountryCode!, $after: String) @inContext(country: $country) {
    product(handle: $handle) {
      variants(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        edges { node { id title availableForSale image { url altText width height } } }
      }
    }
  }
`;

// Catalog cards use the minimum price. Availability is product-wide, even if
// the first option is sold out. Only the purchase flow needs every variant.
const CARD_FIELDS = `
  id handle title availableForSale
  images(first: 1) { edges { node { url altText width height } } }
  priceRange { minVariantPrice { amount currencyCode } }
`;

export const GET_ALL_PRODUCTS = `
  query GetAllProducts($first: Int!, $after: String, $country: CountryCode) @inContext(country: $country) {
    products(first: $first, after: $after, sortKey: CREATED_AT, reverse: true) {
      pageInfo { hasNextPage endCursor }
      edges { node { ${CARD_FIELDS} } }
    }
  }
`;

// Home and bag suggestions share this exact request for the selected market.
export const GET_SHELF_PRODUCTS = `
  query GetShelfProducts($first: Int!, $country: CountryCode!) @inContext(country: $country) {
    products(first: $first, sortKey: CREATED_AT, reverse: true) {
      edges {
        node {
          id handle title vendor productType tags availableForSale
          images(first: 1) { edges { node { url altText width height } } }
          variants(first: 1) { edges { node { id title availableForSale price { amount currencyCode } } } }
        }
      }
    }
  }
`;

export const GET_COLLECTION_BY_HANDLE = `
  query GetCollectionByHandle($handle: String!, $first: Int!, $after: String, $country: CountryCode) @inContext(country: $country) {
    collection(handle: $handle) {
      title
      products(first: $first, after: $after) {
        pageInfo { hasNextPage endCursor }
        edges { node { ${CARD_FIELDS} } }
      }
    }
  }
`;

export const GET_ALL_COLLECTIONS = `
  query GetAllCollections($first: Int = 20) {
    collections(first: $first) {
      edges {
        node {
          id
          handle
          title
          description
          image {
            url
            altText
            width
            height
          }
          products(first: 1) {
            edges {
              node {
                images(first: 1) {
                  edges {
                    node {
                      url
                      altText
                      width
                      height
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
`;

/** Omit both discount input and lookup unless the buyer actually selected a code. */
export function cartCreateQuery(withCoupon: boolean) {
  return `
  mutation CartCreate($lines: [CartLineInput!]!, $country: CountryCode!${withCoupon ? ", $discountCodes: [String!]!" : ""}) {
    cartCreate(input: { buyerIdentity: { countryCode: $country }, lines: $lines${withCoupon ? ", discountCodes: $discountCodes" : ""} }) {
      cart {
        id
        checkoutUrl
        buyerIdentity { countryCode }
        ${withCoupon ? "discountCodes { code applicable }" : ""}
        lines(first: 250) {
          pageInfo { hasNextPage }
          edges { node { quantity merchandise { ... on ProductVariant { id price { amount currencyCode } } } } }
        }
      }
      warnings { message }
      userErrors { message }
    }
  }
`;
}

/** Resolve saved product IDs directly instead of searching only the newest catalog page. */
export const GET_SAVED_PRODUCTS = `
  query GetSavedProducts($ids: [ID!]!, $country: CountryCode) @inContext(country: $country) {
    nodes(ids: $ids) {
      ... on Product {
        id handle title vendor availableForSale
        images(first: 1) { edges { node { url altText width height } } }
        variants(first: 100) { edges { node {
          id title availableForSale price { amount currencyCode }
          compareAtPrice { amount currencyCode }
          image { url altText width height }
        } } }
      }
    }
  }
`;
