import { Suspense } from 'react';
import { requestMarket } from '@/lib/markets/request';
import MarketUnavailable from './components/MarketUnavailable';
import ProductShelf from "./components/ProductShelf";
import HomeBanner from "./components/HomeBanner";
import AtelierSpotlight from "./components/AtelierSpotlight";
import { getShelfProducts } from "@/lib/shopify/api";
import { artistDirectory } from "@/lib/artist-directory";
import { spotlightPage } from "@/lib/artist-pages";
import { groupProductsIntoShelves } from "@/lib/config/collections";
import { isStoreLive } from "@/lib/constants";

interface HomePageProps {
  searchParams?: Promise<{
    mode?: string | string[];
    preview?: string | string[];
  }>;
}

async function PartnerStudios() {
  const artists = await artistDirectory();
  const firstPage = artists && spotlightPage(artists);
  return firstPage?.artists.length ? <AtelierSpotlight initial={firstPage} /> : null;
}

export default async function Home({ searchParams }: HomePageProps) {
  const params = await searchParams;
  // Repeated query parameters are arrays. Ignore ambiguous banner overrides.
  const mode = typeof params?.mode === "string" ? params.mode.toLowerCase() : undefined;
  const preview = typeof params?.preview === "string" ? params.preview.toLowerCase() : undefined;
  const isLive = mode === "live" || (mode !== "preview" && preview !== "true" && preview !== "1" && isStoreLive());

  // The homepage shelves use the first 50 products for the selected market.
  const market = await requestMarket();
  // Start the cached profile read alongside Shopify. PartnerStudios can stream separately.
  if (market) void artistDirectory();
  const liveProducts = market ? await getShelfProducts(market.country) : [];

  const shelves = groupProductsIntoShelves(liveProducts);

  return (
    <div className="relative w-full flex-1 bg-[#FFFFFF] text-[#18181B] overflow-hidden">
      {isLive ? (
        <h1 className="sr-only">Made in Korea. Shipped from Korea. | BLANK SEOUL</h1>
      ) : (
        <HomeBanner preview />
      )}
      {!market && <MarketUnavailable />}

      {shelves.map((shelf, index) => (
        <div key={shelf.id}>
          <ProductShelf
            id={shelf.id}
            title={shelf.title}
            subtitle={shelf.subtitle}
            items={shelf.items}
            viewAllHref={shelf.viewAllHref}
          />
          {isLive && index === 0 && <HomeBanner />}
        </div>
      ))}

      {shelves.length === 0 && isLive && <HomeBanner />}

      {market && <Suspense fallback={liveProducts.length ? <div aria-hidden="true" className="h-80 bg-[#F5F0E6]" /> : null}>
        <PartnerStudios />
      </Suspense>}
    </div>
  );
}
