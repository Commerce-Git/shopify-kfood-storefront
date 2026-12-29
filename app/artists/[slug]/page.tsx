import { requestMarket } from '@/lib/markets/request';
import MarketUnavailable from '@/app/components/MarketUnavailable';
import Image from "next/image";
import Link from "next/link";
import ProductLink from "@/app/components/ProductLink";
import type { Metadata } from "next";
import { notFound } from 'next/navigation';
import { artistDirectory } from '@/lib/artist-directory';
import { otherMakers } from '@/lib/artist-pages';
import { findStudio } from '@/lib/artists';
import { Suspense } from 'react';
import { unstable_cache } from 'next/cache';
import { artistWorks, countArtistWorks } from '@/lib/shopify/artist-products';
import { SHOPIFY_API_VERSION } from '@/lib/shopify/version';
import { SHOPIFY_CATALOG_CACHE_TAG } from '@/lib/shopify/cache';
import ArtistUnavailable from '../ArtistUnavailable';
import WishlistHeartOverlay from "@/app/components/WishlistHeartOverlay";
import ArtistFollowButton from "@/app/components/ArtistFollowButton";
import ConciergeTriggerButton from "@/app/components/ConciergeTriggerButton";

// Resolve the optional counter on use so a module refresh cannot break page initialization.
const cachedWorkCount = unstable_cache(
  async (country: string, vendors: string[]) => countArtistWorks(country, vendors),
  ['studio-work-count-v1', SHOPIFY_API_VERSION, process.env.NEXT_PUBLIC_SHOPIFY_STORE_DOMAIN || ''],
  { revalidate: 60, tags: [SHOPIFY_CATALOG_CACHE_TAG] },
);

async function WorkCount({ country, vendors, minimum }: {
  country: string; vendors: string[]; minimum: number;
}) {
  try {
    const total = await cachedWorkCount(country, vendors);
    if (total >= minimum && total > 0) return ` (${total.toLocaleString('en-US')})`;
  } catch (error) {
    console.error('[artist-works] Could not count studio products', error);
  }
  return null;
}

interface ArtistPageProps {
  searchParams: Promise<{ after?: string }>;
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: ArtistPageProps): Promise<Metadata> {
  const [{ slug }, market, studios] = await Promise.all([params, requestMarket(), artistDirectory()]);
  const artist = market && studios && findStudio(studios, slug)?.profile;
  if (!artist) return { title: 'Makers & Brands | Blank Seoul' };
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

export default async function ArtistPage({ params, searchParams }: ArtistPageProps) {
  const [{ slug }, query, market, studios] = await Promise.all([
    params, searchParams, requestMarket(), artistDirectory(),
  ]);
  if (!market) return <MarketUnavailable />;
  if (!studios) return <ArtistUnavailable />;
  const studio = findStudio(studios, slug);
  if (!studio) notFound();
  const artist = studio.profile;
  const after = typeof query.after === 'string' ? query.after.slice(0, 2000) || null : null;
  const page = await artistWorks(market.country, studio.vendors, after).catch(error => {
    console.error('[artist-works] Could not load products', error);
    return null;
  });
  const artistProducts = page?.products ?? [];
  const otherAteliers = otherMakers(studios, studio);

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
                loading="eager"
              />
            </div>
          </div>

          {/* Registered studio name */}
          <h1
            className="text-2xl sm:text-4xl font-extrabold text-[#18181B] tracking-tight mt-5"
            style={{ fontFamily: "var(--font-heading)" }}
          >
            {artist.name || artist.nameEn}
          </h1>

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
            Studio Works{page && artistProducts.length > 0 && (!after && !page.next ? (
              ` (${artistProducts.length})`
            ) : (
              <Suspense fallback={null}>
                <WorkCount country={market.country} vendors={studio.vendors}
                  minimum={artistProducts.length + (page.next ? 1 : 0)} />
              </Suspense>
            ))}
          </h2>
        </div>

        {!page ? <ArtistUnavailable /> : artistProducts.length === 0 ? (
          <div className="bg-white rounded-3xl p-12 text-center border border-[#E8DFC8]">
            <p className="text-base font-bold text-[#18181B]">
              No works to show {after ? "on this page" : "for your shipping destination"}.
            </p>
            <p className="text-xs text-[#6B7280] mt-1">
              Please check back soon or explore our other verified Korean studios.
            </p>
            <Link
              href="/collections"
              prefetch={false}
              className="inline-block mt-4 px-6 py-2.5 rounded-full bg-[#18181B] text-white font-bold text-xs hover:bg-[#C25E38] transition-colors"
            >
              Explore All Collections →
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 sm:gap-6">
            {artistProducts.map((product) => {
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
                      className="relative block w-full h-full"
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
        {(after || page?.next) && (
          <nav aria-label="Studio products" className="flex justify-center gap-6 py-6 font-semibold underline">
            {after && <Link prefetch={false} href={`/artists/${slug}`}>First page</Link>}
            {page?.next && <Link prefetch={false} href={{ pathname: `/artists/${slug}`, query: { after: page.next } }}>Next products →</Link>}
          </nav>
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
              prefetch={false}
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
                prefetch={false}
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
