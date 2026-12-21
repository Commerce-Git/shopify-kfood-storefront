import { SHOPIFY_API_VERSION } from '@/lib/shopify/version';
import { errorMessage } from "@/lib/errors";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const SHOPIFY_STORE_DOMAIN = process.env.NEXT_PUBLIC_SHOPIFY_STORE_DOMAIN || "";
const SHOPIFY_STOREFRONT_TOKEN = process.env.NEXT_PUBLIC_SHOPIFY_STOREFRONT_TOKEN || "";
const STOREFRONT_API_URL = `https://${SHOPIFY_STORE_DOMAIN}/api/${SHOPIFY_API_VERSION}/graphql.json`;

const query = `
  query GetVariantStock($id: ID!) {
    node(id: $id) {
      ... on ProductVariant {
        id
        availableForSale
        quantityAvailable
        currentlyNotInStock
      }
    }
  }
`;

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const variantId = searchParams.get("variantId");

  if (!variantId) {
    return NextResponse.json({ success: false, error: "variantId is required" }, { status: 400 });
  }

  try {
    if (!SHOPIFY_STORE_DOMAIN || !SHOPIFY_STOREFRONT_TOKEN) {
      throw new Error("Shopify credentials not configured in environment.");
    }

    const res = await fetch(STOREFRONT_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Storefront-Access-Token": SHOPIFY_STOREFRONT_TOKEN,
      },
      body: JSON.stringify({ query, variables: { id: variantId } }),
      next: { revalidate: 15 }, // 15s Micro-Cache to prevent Shopify API 429 throttling
    });

    if (!res.ok) {
      throw new Error(`Shopify Storefront API error: ${res.statusText}`);
    }

    const json = await res.json();
    
    if (json.errors) {
      const messages = json.errors.map((e: { message: string }) => e.message).join(", ");
      throw new Error(`GraphQL Errors: ${messages}`);
    }

    const variantNode = json.data?.node;

    if (!variantNode) {
      return NextResponse.json({ success: false, error: "Variant not found" }, { status: 404 });
    }

    return NextResponse.json(
      {
        success: true,
        availableForSale: variantNode.availableForSale,
        quantityAvailable: variantNode.quantityAvailable, // number | null
        currentlyNotInStock: variantNode.currentlyNotInStock, // boolean
      },
      {
        headers: {
          "Cache-Control": "public, s-maxage=15, stale-while-revalidate=60",
        },
      }
    );
  } catch (error: unknown) {
    console.error("[Stock API Error]:", error);
    return NextResponse.json({ success: false, error: errorMessage(error) }, { status: 500 });
  }
}
