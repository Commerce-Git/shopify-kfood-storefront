import Link from "next/link";
import type { Metadata } from "next";
import { requestMarket } from '@/lib/markets/request';
import MarketUnavailable from '@/app/components/MarketUnavailable';
import { countryProductPath } from '@/lib/markets/selection';
import { siteOrigin } from '@/lib/config/site';
import { cache, Suspense } from "react";
import { notFound } from "next/navigation";
import { supabaseAdmin } from "@/lib/supabase/admin";
import ProductInteractive from "@/app/components/ProductInteractive";
import { artistDirectory } from "@/lib/artist-directory";
import Reviews from "@/app/components/Reviews";
import { unstable_cache } from "next/cache";
import { getProductByHandle } from "@/lib/shopify/api";
import { productWithQuotes } from "@/lib/cart/sale-rows";
import { productSchema } from "@/lib/shopify/productSchema";

// Purchase prices must not be served from an older ISR page or Shopify Data Cache.
export const revalidate = 0;
// Share the fresh product between metadata and the page within this render only.
const getRequestProduct = cache((handle: string, country: string) => getProductByHandle(handle, { country }));

interface PageProps {
  params: Promise<{ handle: string }>;
  searchParams?: Promise<{ variant?: string }>;
}

// 2026 Disk IO Protection: Cache approved reviews for 5 minutes (tag: reviews)
// Eliminates repetitive Full Table Scans and protects Disk IO budget under viral traffic
const getCachedReviews = unstable_cache(
  async () => {
    const { data: reviewData } = await supabaseAdmin
      .from("reviews")
      .select("id, customer_name, rating, title, body, photo_urls, submitted_at")
      .not("rating", "is", null)
      .eq("status", "approved")
      .order("submitted_at", { ascending: false })
      .limit(50);
    return reviewData || [];
  },
  ["product-page-approved-reviews"],
  { revalidate: 300, tags: ["reviews"] }
);

async function StoreReviews() {
  const reviews = await getCachedReviews();
  const avgRating =
    reviews.length > 0
      ? Math.round(
          (reviews.reduce((sum: number, r: { rating: number | null }) => sum + (r.rating || 0), 0) /
            reviews.length) *
            10
        ) / 10
      : null;
  return (
    <Reviews
      initialReviews={reviews}
      initialAvgRating={avgRating}
      subtitle="Store Reviews"
      title="What Collectors Say About BLANK SEOUL"
    />
  );
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { handle } = await params;
  const decodedHandle = decodeURIComponent(handle);
  const market = await requestMarket();
  if (!market) return { title: 'Product — Blank Seoul' };
  const { country, countries } = market;
  const product = await getRequestProduct(decodedHandle, country);

  if (!product) {
    return { title: "Product Not Found", robots: { index: false } };
  }

  const canonical = countryProductPath(country, product.handle);
  const description = product.description.trim().slice(0, 160) || product.title;
  const image = product.images.edges[0]?.node;
  const images = [{
    url: image?.url || '/assets/og-image.png',
    alt: image?.altText || product.title,
  }];
  return {
    alternates: { canonical, languages: Object.fromEntries(countries.map(code => ['en-' + code, countryProductPath(code, product.handle)])) },
    title: product.title,
    description,
    openGraph: {
      type: 'website', siteName: 'Blank Seoul', title: product.title,
      url: canonical, description, images,
    },
    twitter: { card: 'summary_large_image', title: product.title, description, images },
  };
}

export default async function ProductPage({ params, searchParams }: PageProps) {
  const { handle } = await params;
  const decodedHandle = decodeURIComponent(handle);
  const market = await requestMarket();
  if (!market) return <MarketUnavailable />;
  const { country } = market;
  const [detail, directory, query] = await Promise.all([
    productWithQuotes(decodedHandle, country, getRequestProduct(decodedHandle, country)),
    artistDirectory(), searchParams,
  ]);
  if (!detail) notFound();
  const { product, quotes } = detail;
  const { jsonLd, firstVariant } = productSchema(product, country, siteOrigin, quotes, query?.variant);

  return (
    <div className="flex-1 bg-[#FBF9F5]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />
      {/* Breadcrumb */}
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-4">
        <nav className="flex items-center gap-2 text-sm text-text-muted">
          <Link href="/" className="hover:text-primary transition-colors">
            Home
          </Link>
          <span>/</span>
          <span className="text-dark font-medium">{product.title}</span>
        </nav>
      </div>

      {/* Product Section */}
      <section className="max-w-[1200px] mx-auto px-4 sm:px-6 pb-16">
        <ProductInteractive key={product.id} initialVariant={firstVariant?.id} product={product} quotes={quotes}
          artistProfile={directory?.byVendor.get(product.vendor?.trim())?.profile} />
      </section>

      <Suspense fallback={null}>
        <StoreReviews />
      </Suspense>
    </div>
  );
}
