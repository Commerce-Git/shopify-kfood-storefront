import { requestMarket } from '@/lib/markets/request';
import MarketUnavailable from '@/app/components/MarketUnavailable';
import Image from "next/image";
import Link from "next/link";
import ProductLink from "@/app/components/ProductLink";
import type { Metadata } from "next";
import { getAllProducts } from "@/lib/shopify/api";
import { getEnrichedArtistBySlug, getEnrichedArtistsWithProducts, getArtistSlug } from "@/lib/artists";
import type { ShopifyProduct } from "@/lib/shopify/types";
import WishlistHeartOverlay from "@/app/components/WishlistHeartOverlay";
import ArtistFollowButton from "@/app/components/ArtistFollowButton";
import ConciergeTriggerButton from "@/app/components/ConciergeTriggerButton";

interface ArtistPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: ArtistPageProps): Promise<Metadata> {
  const { slug } = await params;
  const artist = await getEnrichedArtistBySlug(slug);
  const displayName = artist.name || artist.nameEn;

  return {
    title: `${displayName} — Studio Works | Blank Seoul`,
    description: `Explore products from ${displayName} made in Korea and dispatched direct from Korea.`,
    openGraph: {
      title: `${displayName} — Blank Seoul`,
      description: `Explore products from ${displayName} made in Korea and dispatched direct from Korea.`,
      images: [artist.avatar],
    },
  };
}

export default async function ArtistPage({ params }: ArtistPageProps) {
  const { slug } = await params;
  const normalizedSlug = slug.toLowerCase();

  // Fetch all live products from Shopify
  const market = await requestMarket();
  if (!market) return <MarketUnavailable />;
  const allProducts = await getAllProducts(100, market.country);
  const allArtists = await getEnrichedArtistsWithProducts(allProducts);

  // Find exact vendor name from live Shopify products or ateliers list
  const liveMatch = allArtists.find((a) => a.profile.slug === normalizedSlug);
  const liveVendor = liveMatch?.profile.name;
  const artist = await getEnrichedArtistBySlug(normalizedSlug, liveVendor);
  if (liveVendor) {
    artist.name = liveVendor;
  }

  // Filter products by this artist
  const artistProducts = allProducts.filter((p: ShopifyProduct) => {
    const productSlug = getArtistSlug(p.vendor || "");
    return (
      productSlug === slug.toLowerCase() ||
      (p.vendor && p.vendor.trim().toLowerCase() === artist.name.trim().toLowerCase())
    );
  });

  // Other ateliers to explore (excluding current)
  const otherAteliers = allArtists
    .filter((a) => a.profile.slug !== artist.slug)
    .map((a) => a.profile);

  return (
    <div className="flex-1 bg-[#FBF9F5] text-[#18181B] pb-20">
      {/* 1. Breadcrumb */}
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 py-3 text-xs text-[#6B7280]">
        <nav className="flex items-center gap-2">
          <Link href="/" className="hover:text-[#18181B] transition-colors">
            Home
          </Link>
          <span>/</span>
          <Link href="/artists" className="hover:text-[#18181B] transition-colors">
            Makers &amp; Brands
          </Link>
          <span>/</span>
          <span className="text-[#18181B] font-bold">{artist.name || artist.nameEn}</span>
        </nav>
      </div>

      {/* 2. Ultra-Clean Centered Creator Hero */}
      <section className="max-w-[1360px] mx-auto px-4 sm:px-6 mt-4 mb-12 text-center">
        <div className="flex flex-col items-center">
          {/* Circular Studio Avatar */}
          <div className="relative w-28 h-28 sm:w-36 sm:h-36 rounded-full border-2 border-[#E8DFC8] p-1 bg-white shadow-md">
            <div className="relative w-full h-full rounded-full overflow-hidden bg-[#FAF8F5]">
              <Image
                src={artist.avatar || "/assets/blank_seoul_symbol.png"}
                alt={artist.name || artist.nameEn}
                fill
                sizes="(max-width: 640px) 112px, 144px"
                className="object-cover"
                priority
              />
            </div>
          </div>

          {/* Artist Studio Name (Shopify Vendor SSOT) */}
          <h1
            className="text-2xl sm:text-4xl font-extrabold text-[#18181B] tracking-tight mt-5"
            style={{ fontFamily: "var(--font-heading)" }}
          >
            {artist.name || artist.nameEn}
          </h1>

          {/* Works Count Badge & Follow Button */}
          <div className="mt-3 flex flex-col sm:flex-row items-center justify-center gap-3">
            <span className="inline-block px-4 py-2 rounded-full text-xs font-bold text-[#C25E38] bg-white border border-[#E8DFC8] shadow-2xs">
              {artistProducts.length} {artistProducts.length === 1 ? "Studio Work" : "Studio Works"} Available
            </span>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
            <ArtistFollowButton
              artistSlug={artist.slug}
              artistName={artist.name || artist.nameEn}
              variant="hero"
            />
            <ConciergeTriggerButton
              variant="artist-hero"
              contextType="artist"
              artistName={artist.name || artist.nameEn}
              artistSlug={artist.slug}
              artistAvatar={artist.avatar}
            />
          </div>
        </div>
      </section>

      {/* 3. Studio Collection / Products Grid */}
      <section className="max-w-[1360px] mx-auto px-4 sm:px-6">
        <div className="flex items-center justify-between mb-6 pb-3 border-b border-[#E8DFC8]">
          <h2
            className="text-lg sm:text-xl font-extrabold text-[#18181B] tracking-tight"
            style={{ fontFamily: "var(--font-heading)" }}
          >
            Studio Works
          </h2>
          <span className="text-xs font-semibold text-[#6B7280]">
            {artistProducts.length} {artistProducts.length === 1 ? "Item" : "Items"}
          </span>
        </div>

        {artistProducts.length === 0 ? (
          <div className="bg-white rounded-3xl p-12 text-center border border-[#E8DFC8]">
            <p className="text-base font-bold text-[#18181B]">
              New creations are currently in progress at the studio.
            </p>
            <p className="text-xs text-[#6B7280] mt-1">
              Please check back soon or explore our other verified Korean studios.
            </p>
            <Link
              href="/collections"
              className="inline-block mt-4 px-6 py-2.5 rounded-full bg-[#18181B] text-white font-bold text-xs hover:bg-[#C25E38] transition-colors"
            >
              Explore All Collections →
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 sm:gap-6">
            {artistProducts.map((product: ShopifyProduct) => {
              const image = product.images?.edges?.[0]?.node?.url || "/assets/blank_seoul_symbol.png";
              const price = product.variants?.edges?.[0]?.node?.price?.amount;
              const compareAtPrice = product.variants?.edges?.[0]?.node?.compareAtPrice?.amount;

              return (
                <div
                  key={product.id}
                  className="group flex flex-col cursor-pointer"
                >
                  {/* Square Product Image */}
                  <div className="relative aspect-square rounded-2xl overflow-hidden bg-[#F5F0E6] border border-[#E8DFC8] shadow-2xs group-hover:shadow-md transition-all">
                    <ProductLink
                      handle={product.handle}
                      className="block w-full h-full"
                    >
                      <Image
                        src={image}
                        alt={product.title}
                        fill
                        sizes="(max-width: 640px) 50vw, (max-width: 1024px) 25vw, 16vw"
                        className="object-cover transition-transform duration-500 group-hover:scale-106"
                      />
                      <div className="absolute inset-0 bg-black/0 group-hover:bg-black/6 transition-colors" />
                    </ProductLink>
                    <WishlistHeartOverlay productId={product.id} productHandle={product.handle} />
                  </div>

                  {/* Clean Product Info */}
                  <div className="mt-2.5 px-0.5">
                    <h3
                      className="text-xs sm:text-sm font-medium text-[#18181B] leading-tight line-clamp-1 group-hover:underline"
                      title={product.title}
                    >
                      <ProductLink handle={product.handle}>
                        {product.title}
                      </ProductLink>
                    </h3>

                    {/* Price */}
                    <div className="flex items-baseline gap-1.5 mt-1.5">
                      <span className={`text-xs sm:text-sm font-bold ${compareAtPrice ? "text-[#15803D]" : "text-[#18181B]"}`}>
                        USD {price ? Number(price).toFixed(2) : "0.00"}
                      </span>
                      {compareAtPrice && Number(compareAtPrice) > Number(price) && (
                        <span className="text-[10px] text-[#9CA3AF] line-through font-normal">
                          USD {Number(compareAtPrice).toFixed(2)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. Explore Other Verified Ateliers */}
      {otherAteliers.length > 0 && (
        <section className="max-w-[1360px] mx-auto px-4 sm:px-6 mt-16 pt-12 border-t border-[#E8DFC8]">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2
                className="text-base sm:text-lg font-bold text-[#18181B]"
                style={{ fontFamily: "var(--font-heading)" }}
              >
                Explore Other Makers &amp; Brands
              </h2>
            </div>
            <Link
              href="/artists"
              className="text-xs font-bold text-[#C25E38] hover:underline"
            >
              All Makers &amp; Brands →
            </Link>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4 sm:gap-6">
            {otherAteliers.map((other) => (
              <Link
                key={other.slug}
                href={`/artists/${other.slug}`}
                className="group flex flex-col items-center text-center p-3 rounded-2xl hover:bg-white hover:shadow-md transition-all border border-transparent hover:border-[#E8DFC8]"
              >
                <div className="relative w-16 h-16 sm:w-20 sm:h-20 rounded-full border-2 border-[#E8DFC8] group-hover:border-[#C25E38] p-1 bg-white shadow-2xs transition-all">
                  <div className="relative w-full h-full rounded-full overflow-hidden bg-[#FAF8F5]">
                    <Image
                      src={other.avatar || "/assets/blank_seoul_symbol.png"}
                      alt={other.name}
                      fill
                      sizes="80px"
                      className="object-cover transition-transform group-hover:scale-110"
                    />
                  </div>
                </div>
                <div className="mt-2 w-full">
                  <h4 className="text-xs font-bold text-[#18181B] group-hover:text-[#C25E38] transition-colors truncate">
                    {other.nameEn || other.name}
                  </h4>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
