import { errorMessage } from "@/lib/errors";
import { NextRequest, NextResponse } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";
import { SHOPIFY_CATALOG_CACHE_TAG } from '@/lib/shopify/cache';
import { ARTIST_PROFILES_TAG } from '@/lib/artist-cache';
import { getProductByHandle } from '@/lib/shopify/api';

export const dynamic = "force-dynamic";

async function handleRevalidation(request: NextRequest) {
  try {
    let handle: string | null = null;
    let collections: string[] = [];
    let secret: string | null = null;
    let artists = false;
    let expectedPrice: { variantId: string; amountUsd: number } | null = null;

    if (request.method === "GET") {
      const searchParams = request.nextUrl.searchParams;
      handle = searchParams.get("handle");
      secret = searchParams.get("secret");
      const colParam = searchParams.get("collections");
      if (colParam) collections = colParam.split(",");
    } else {
      let body;
      try {
        body = await request.json();
        handle = body.handle || null;
        collections = body.collections || [];
        secret = body.secret || null;
        artists = body.artists === true;
        if (body.expectedPrice !== undefined) {
          const price = body.expectedPrice;
          if (!price || !/^gid:\/\/shopify\/ProductVariant\/\d+$/.test(price.variantId) ||
            typeof price.amountUsd !== 'number' || !Number.isFinite(price.amountUsd) || price.amountUsd <= 0) {
            return NextResponse.json({ success: false, error: 'Invalid expected price' }, { status: 400 });
          }
          expectedPrice = price;
        }
      } catch {
        return NextResponse.json({ success: false, error: "Invalid JSON body" }, { status: 400 });
      }
    }

    // 2. 서버 보안 비밀키 설정 유효성 검사
    const systemSecret = process.env.REVALIDATE_SECRET;
    if (!systemSecret || systemSecret.trim() === "") {
      return NextResponse.json(
        { success: false, error: "Revalidation secret is not configured on the server" },
        { status: 500 }
      );
    }

    // 3. 보안 비밀키 검증
    if (secret !== systemSecret) {
      return NextResponse.json({ success: false, error: "Invalid secret key" }, { status: 401 });
    }

    if (expectedPrice) {
      if (typeof handle !== 'string' || !handle) {
        return NextResponse.json({ success: false, error: 'Product handle required for price confirmation' }, { status: 400 });
      }
      // Match the page's endpoint, credentials, query and variables; only bypass its cache.
      const product = await getProductByHandle(handle, { signal: AbortSignal.timeout(4000) });
      const price = product?.variants?.edges?.find(
        (edge) => edge.node.id === expectedPrice.variantId)?.node?.price;
      if (price?.currencyCode !== 'USD' || Number(price?.amount) !== expectedPrice.amountUsd) {
        return NextResponse.json({ success: false, code: 'SHOPIFY_PRICE_PENDING' },
          { status: 409, headers: { 'Cache-Control': 'no-store' } });
      }
    }

    // Expire the shared Shopify response too, so rebuilt pages use current prices.
    revalidateTag(SHOPIFY_CATALOG_CACHE_TAG, { expire: 0 });

    // A legacy request without a target still means "refresh everything".
    // Profile changes can also affect Shopify vendor names and product counts.
    const refreshProfiles = artists || (!handle && !collections.length);
    if (refreshProfiles) {
      revalidateTag(ARTIST_PROFILES_TAG, { expire: 0 });
      revalidatePath('/artists');
      revalidatePath('/artists/[slug]', 'page');
    }

    // Product detail is rendered on demand (revalidate = 0, no-store).
    // Invalidating the detail path also flushes unrelated reviews and profiles
    // on the next visit. Catalog entries above cover every cached product list.
    if (collections && Array.isArray(collections)) {
      collections.forEach((col) => {
        revalidatePath(`/collections/${col}`);
        console.log(`[Revalidate] Collection page purged: /collections/${col}`);
      });
    }

    // Home reads the tagged catalog at request time. Expiring the entire
    // home path also evicts its unrelated profile and destination lookups.
    revalidatePath("/collections");
    if (refreshProfiles) revalidatePath("/");

    return NextResponse.json({ success: true, message: "Revalidation triggered successfully",
      ...(expectedPrice ? { priceConfirmed: true } : {}),
    });
  } catch (error: unknown) {
    console.error("[Revalidate API Route Error]:", error);
    return NextResponse.json({ success: false, error: errorMessage(error) }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  return handleRevalidation(request);
}

export async function GET(request: NextRequest) {
  return handleRevalidation(request);
}
