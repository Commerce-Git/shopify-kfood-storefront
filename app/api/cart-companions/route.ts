import { requestMarket } from '@/lib/markets/request';
import { marketUnavailable } from '@/lib/markets/registry';
import { NextResponse } from "next/server";
import { COMPANION_LIMIT, type CompanionProduct, type ArtistToFollow } from "@/lib/cart/companions";
import { getShelfProducts } from "@/lib/shopify/api";
import { extractArtistFromProduct } from "@/lib/artists";
import { artistDirectory } from "@/lib/artist-directory";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const handlesParam = searchParams.get("handles") || "";
    const cartHandles = new Set(handlesParam
      .split(",")
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean));

    if (cartHandles.size === 0) {
      return NextResponse.json({
        success: true,
        companions: [],
        artistsToFollow: [],
      }, { headers });
    }

    // Match the destination of the shared Shopify shelf
    const market = await requestMarket();
    if (!market) return marketUnavailable();
    const country = searchParams.get("country");
    if (country && country !== market.country) {
      return NextResponse.json({ success: false, error: "Shipping destination changed." },
        { status: 409, headers });
    }
    const allProducts = await getShelfProducts(market.country);
    const byHandle = new Map(allProducts.map(product => [product.handle.toLowerCase(), product]));
    const cartProducts = Array.from(cartHandles).flatMap(handle => {
      const product = byHandle.get(handle);
      return product ? [{ product, slug: extractArtistFromProduct(product).slug }] : [];
    });
    const cartArtistSlugs = new Set(cartProducts.map(item => item.slug));

    // Find available companion products by those same artists outside the cart
    const companions: CompanionProduct[] = [];
    const artistsWithCompanions = new Set<string>();

    for (const product of allProducts) {
      const handleLower = product.handle.toLowerCase();
      // Skip if already in cart
      if (cartHandles.has(handleLower)) continue;

      // Skip if not available for sale
      if (!product.availableForSale) continue;

      const artist = extractArtistFromProduct(product);
      if (cartArtistSlugs.has(artist.slug)) {
        const firstVariant = product.variants?.edges?.[0]?.node;
        // The shelf adds this exact variant. Another option may be in stock.
        if (!firstVariant?.availableForSale) continue;
        const firstImage = product.images?.edges?.[0]?.node;

        // Quality Gate: Only recommend products that have verified real images
        if (!firstImage || !firstImage.url) continue;

        artistsWithCompanions.add(artist.slug);
        if (companions.length >= COMPANION_LIMIT) continue;

        const productTags = Array.isArray(product.tags) ? product.tags : [];
        // Craft tailored pitch
        let pitch = `A complementary product from ${artist.name}`;
        if (productTags.includes("Ceramic") || productTags.includes("Porcelain")) {
          pitch = `Pair with matching studio celadon glaze by ${artist.name}`;
        } else if (productTags.includes("Fabric") || productTags.includes("Keyrings & Bag Charms")) {
          pitch = `Explore more products from ${artist.name}`;
        }

        companions.push({
          variantId: firstVariant.id,
          productHandle: product.handle,
          title: product.title,
          variantTitle: firstVariant.title || "Default Title",
          price: parseFloat(firstVariant.price.amount).toFixed(2),
          image: {
            url: firstImage.url,
            altText: firstImage.altText || product.title,
            width: firstImage.width || 500,
            height: firstImage.height || 500,
          },
          artist,
          storyPitch: pitch,
        });
      }
    }

    // Public profiles are only needed for a follow suggestion. Skip the
    // directory when the cart is outside the shelf or every artist has items.
    const follow = cartProducts.filter(({ slug }) => !artistsWithCompanions.has(slug));
    const directory = follow.length ? await artistDirectory() : undefined;
    const artistsToFollow = new Map<string, ArtistToFollow>();
    for (const { product } of follow) {
      const profile = directory?.byVendor.get(product.vendor?.trim())?.profile;
      if (!profile || artistsToFollow.has(profile.slug)) continue;
      const tags = product.tags ?? [];
      artistsToFollow.set(profile.slug, {
        slug: profile.slug,
        name: profile.nameEn,
        nameKo: profile.name,
        craftSummary: product.productType || (tags.includes("Porcelain") || tags.includes("Ceramic")
          ? "Goryeo Celadon & Ceramics"
          : "Joseon Heritage Crafts"),
      });
    }

    return NextResponse.json(
      {
        success: true,
        companions,
        artistsToFollow: [...artistsToFollow.values()],
        // A temporary directory outage can leave the follow suggestions incomplete.
        ...(directory === null ? { cacheable: false } : {}),
      },
      { headers }
    );
  } catch (error: unknown) {
    console.error("[Cart Companions API Error]:", error);
    return NextResponse.json(
      { success: false, error: "Failed to load companions" },
      { status: 500, headers }
    );
  }
}
