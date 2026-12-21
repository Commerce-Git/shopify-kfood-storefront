import { requestMarket } from '@/lib/markets/request';
import { marketUnavailable } from '@/lib/markets/registry';
import { errorMessage } from "@/lib/errors";
import { NextResponse } from "next/server";
import { getSavedProducts } from "@/lib/shopify/api";
import { artistDirectory } from "@/lib/artist-directory";
import type { ArtistDirectory, Studio, StudioProfile } from "@/lib/artists";
import { latestArtistIds } from "@/lib/shopify/artist-products";
import type { ShopifyImage, ShopifyProduct } from "@/lib/shopify/types";

export const dynamic = "force-dynamic";

export interface WishlistProductItem {
  id: string;
  handle: string;
  title: string;
  vendor: string;
  artistSlug: string | null;
  artistName: string;
  price: string;
  compareAtPrice?: string | null;
  availableForSale: boolean;
  variantId: string;
  variantTitle: string;
  image: ShopifyImage | null;
}

function formatProduct(p: ShopifyProduct, directory: ArtistDirectory | null): WishlistProductItem {
  const artist = directory?.byVendor.get(p.vendor?.trim());
  const selectedVariant = p.variants?.edges?.find(edge => edge.node.availableForSale)?.node || p.variants?.edges?.[0]?.node;
  const imageNode = selectedVariant?.image || p.images?.edges?.[0]?.node || null;

  const currencyPrefix = selectedVariant?.price?.currencyCode === "USD" ? "$" : "";
  const priceFormatted = selectedVariant?.price?.amount
    ? `${currencyPrefix}${parseFloat(selectedVariant.price.amount).toFixed(2)}`
    : "$0.00";

  const compareFormatted = selectedVariant?.compareAtPrice?.amount
    ? `${currencyPrefix}${parseFloat(selectedVariant.compareAtPrice.amount).toFixed(2)}`
    : null;

  return {
    id: p.id,
    handle: p.handle,
    title: p.title,
    vendor: p.vendor || "Blank Seoul",
    artistSlug: artist?.profile.slug ?? null,
    artistName: p.vendor?.trim() || "Blank Seoul",
    price: priceFormatted,
    compareAtPrice: compareFormatted,
    availableForSale: selectedVariant?.availableForSale ?? true,
    variantId: selectedVariant?.id || "",
    variantTitle: selectedVariant?.title || "Default Title",
    image: imageNode
      ? {
          url: imageNode.url,
          altText: imageNode.altText ?? null,
          width: imageNode.width || 800,
          height: imageNode.height || 800,
        }
      : null,
  };
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const rawItems = searchParams.get("items") || searchParams.get("handles") || "";
    const cleanItems = rawItems
      .split(",")
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean);

    const rawSlugs = searchParams.get("artistSlugs") || "";
    const cleanSlugs = rawSlugs
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    if (cleanItems.length === 0 && cleanSlugs.length === 0) {
      return NextResponse.json({
        success: true,
        products: [],
        studioWorks: {},
        studioProfiles: {},
      });
    }

    // Login sync and the saved-items tab need names only, regardless of destination.
    const profilesOnly = searchParams.get("profilesOnly") === "1";
    const market = profilesOnly ? null : await requestMarket();
    if (!market && !profilesOnly) return marketUnavailable();

    const [directory, saved] = await Promise.all([
      artistDirectory(),
      market ? getSavedProducts(cleanItems, market.country) : [],
    ]);
    const products = saved.map(product => formatProduct(product, directory));
    const studioWorks: Record<string, WishlistProductItem[]> = Object.create(null);
    const studioProfiles: Record<string, StudioProfile> = Object.create(null);
    if (cleanSlugs.length && !directory) throw new Error('Unable to load followed studios');
    const requested = new Map<string, Studio>();
    for (const slug of cleanSlugs) {
      const studio = directory?.bySlug.get(slug);
      if (studio) {
        requested.set(slug, studio);
        studioProfiles[slug] = studio.profile;
      }
    }
    if (market && directory && requested.size) {
      const ids = await latestArtistIds(market.country, [...new Set(requested.values())]);
      const works = await getSavedProducts([...ids.values()].flatMap(group => [...group]), market.country);
      const byId = new Map(works.map(product => [product.id, product]));
      for (const [slug, studio] of requested) {
        const latest = ids.get(studio.profile.slug) ?? [];
        studioWorks[slug] = [...latest].flatMap(id => {
          const product = byId.get(id);
          return product && directory.byVendor.get(product.vendor?.trim()) === studio
            ? [formatProduct(product, directory)] : [];
        });
      }
    }

    return NextResponse.json({
      success: true,
      products,
      studioWorks,
      studioProfiles,
      totalCount: products.length,
    });
  } catch (error: unknown) {
    console.error("[Wishlist Products API Error]:", error);
    return NextResponse.json(
      { success: false, error: errorMessage(error, "Failed to load wishlisted products.") },
      { status: 500 }
    );
  }
}
