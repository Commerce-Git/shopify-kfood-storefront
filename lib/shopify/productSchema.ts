import { countryProductPath } from '../markets/selection.ts';
import { canBuy, type BagQuote } from '../cart/market-prices.ts';
import type { ShopifyProduct } from './types.ts';

/** The page and the public offer must select the same option. Never include store-wide ratings. */
export function productSchema(product: ShopifyProduct, country: string, siteOrigin: string, quotes: Record<string, BagQuote>, requestedVariant?: string) {
  const variants = product.variants.edges;
  const firstVariant = variants.find(({ node }) => node.id.split('/').pop() === requestedVariant)?.node
    ?? variants.find(({ node }) => canBuy(quotes[node.id]))?.node ?? variants[0]?.node;
  const quote = firstVariant && quotes[firstVariant.id];
  const price = quote?.amount;
  const currency = 'USD';
  const isAvailable = canBuy(quote);
  const materialTag = product.tags
    ?.find((t) => t.toLowerCase().startsWith("material:"))
    ?.split(":")[1]
    ?.trim();

  const canonicalUrl = siteOrigin + countryProductPath(country, product.handle);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.title,
    description: product.description.trim().slice(0, 300) || product.title,
    image: product.images.edges.map(({ node }) => new URL(node.url, siteOrigin).href),
    material: materialTag || undefined,
    url: canonicalUrl,
    sku: firstVariant?.sku || undefined,
    brand: {
      "@type": "Brand",
      name: product.vendor || "BLANK SEOUL",
    },
    category: product.productType || "Korean Products",
    countryOfOrigin: {
      "@type": "Country",
      name: "South Korea",
    },
    offers: !price ? undefined : {
      "@type": "Offer",
      url: canonicalUrl,
      price: price,
      priceCurrency: currency,
      itemCondition: "https://schema.org/NewCondition",
      availability: isAvailable
        ? "https://schema.org/InStock"
        : "https://schema.org/OutOfStock",
      seller: {
        "@type": "Organization",
        name: "BLANK SEOUL",
      },
      shippingDetails: {
        "@type": "OfferShippingDetails",
        shippingRate: {
          "@type": "MonetaryAmount",
          value: "0.00",
          currency: currency,
        },
        shippingDestination: {
          "@type": "DefinedRegion",
          addressCountry: country,
        },
        deliveryTime: {
          "@type": "ShippingDeliveryTime",
          handlingTime: {
            "@type": "QuantitativeValue",
            minValue: 1,
            maxValue: 2,
            unitCode: "d",
          },
          transitTime: {
            "@type": "QuantitativeValue",
            minValue: 7,
            maxValue: 14,
            unitCode: "d",
          },
        },
      },
      hasMerchantReturnPolicy: {
        "@type": "MerchantReturnPolicy",
        applicableCountry: country,
        returnPolicyCategory:
          "https://schema.org/MerchantReturnFiniteReturnWindow",
        merchantReturnDays: 30,
        returnMethod: "https://schema.org/ReturnByMail",
        returnFees: "https://schema.org/ReturnFeesCustomerResponsibility",
      },
    },
  };
  return { jsonLd, firstVariant };
}
