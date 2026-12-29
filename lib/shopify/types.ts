// Shopify Storefront API Types

export interface ShopifyCollection {
  id: string;
  handle: string;
  title: string;
  description: string;
  image?: ShopifyImage | null;
}

export interface CollectionListing {
  title: string;
  products: {
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
    edges: { node: ProductCardData }[];
  };
}

export interface ShopifyImage {
  url: string;
  altText: string | null;
  width: number;
  height: number;
}

export interface ShopifyPrice {
  amount: string;
  currencyCode: string;
}

export interface ShopifyProductVariant {
  id: string;
  sku?: string | null;
  title: string;
  availableForSale: boolean;
  quantityAvailable?: number | null;
  currentlyNotInStock?: boolean;
  price: ShopifyPrice;
  compareAtPrice: ShopifyPrice | null;
  image: ShopifyImage | null;
  selectedOptions: {
    name: string;
    value: string;
  }[];
}

export type ProductVariantOption = Pick<ShopifyProductVariant, 'id' | 'title' | 'availableForSale' | 'image'>;

export interface ShopifyProduct {
  id: string;
  handle: string;
  title: string;
  description: string;
  descriptionHtml: string;
  tags: string[];
  vendor: string;
  productType: string;
  availableForSale: boolean;
  createdAt?: string;
  images: {
    edges: {
      node: ShopifyImage;
    }[];
  };
  variants: {
    pageInfo?: { hasNextPage: boolean; endCursor: string | null };
    edges: {
      node: ShopifyProductVariant;
    }[];
  };
  priceRange: {
    minVariantPrice: ShopifyPrice;
    maxVariantPrice: ShopifyPrice;
  };
}

export type ProductCardData = Pick<ShopifyProduct, 'id' | 'handle' | 'title' | 'availableForSale' | 'images'> & {
  priceRange: { minVariantPrice: ShopifyPrice; maxVariantPrice?: ShopifyPrice };
};

export type ShelfProduct = Pick<ShopifyProduct, 'id' | 'handle' | 'title' | 'vendor' | 'productType' | 'tags' | 'availableForSale' | 'images'> & {
  variants: {
    edges: {
      node: Pick<ShopifyProductVariant, 'id' | 'title' | 'availableForSale' | 'price'>;
    }[];
  };
};

export interface CartItem {
  variantId: string;
  productHandle: string;
  title: string;
  variantTitle: string;
  price: string;
  quantity: number;
  image: ShopifyImage | null;
  stockLimit?: number | null;
}

// API response wrapper
export interface StorefrontResponse<T> {
  data: T;
  errors?: {
    message: string;
    locations: { line: number; column: number }[];
  }[];
}
