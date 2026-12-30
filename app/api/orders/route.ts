import { getCancellationWindows } from "@/lib/orders/cancellationWindows";
import { verifyOrderLookupEmail } from "@/lib/security/orderOwnership";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getOrdersByEmail, checkIsSubscribed, type MappedOrder } from "@/lib/shopify/admin";
import { storefrontFetch } from "@/lib/shopify/storefront";
import { getOrderProgress } from "@/lib/orders/enrichment";
import { buyerDelivery } from "@/lib/shopify/order-utils";

const GET_VARIANT_IMAGES = `
  query getVariantImages($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on ProductVariant {
        id
        image {
          url
          altText
        }
      }
    }
  }
`;

async function variantImages(orders: MappedOrder[]) {
  const variantIds = Array.from(
    new Set(
      orders
        .flatMap((order) => order.lineItems.edges.map((edge) => edge.node.variantId))
        .filter(Boolean) as string[]
    )
  );

  const variantImageMap: Record<string, { url: string; altText: string | null } | null> = {};

  for (let offset = 0; offset < variantIds.length; offset += 250) {
    try {
      const response = await storefrontFetch<{ nodes: Array<{ id: string; image: { url: string; altText?: string | null } | null } | null> }>(GET_VARIANT_IMAGES, { ids: variantIds.slice(offset, offset + 250) });
      if (response?.nodes) {
        response.nodes.forEach((node) => {
          if (node && node.id) {
            variantImageMap[node.id] = node.image
              ? { url: node.image.url, altText: node.image.altText || null }
              : null;
          }
        });
      }
    } catch {
      console.warn("[/api/orders] Variant images unavailable");
    }
  }
  return variantImageMap;
}

/**
 * GET /api/orders
 * Fetches the authenticated user's orders from Shopify Admin API by email.
 * Server-side only — the Admin token is never exposed to the client.
 */
export async function GET() {
  try {
    const supabase = await createClient();

    const { data: { user }, error: authError } = await supabase.auth.getUser();
    const ownership = verifyOrderLookupEmail(authError ? null : user, user?.email);
    if (!ownership.ok) return NextResponse.json({ error: ownership.error }, { status: ownership.status });

    const orders = await getOrdersByEmail(ownership.email);

    const [variantImageMap, isSubscribed, progress, windows] = await Promise.all([
      variantImages(orders),
      checkIsSubscribed(ownership.email),
      getOrderProgress(orders),
      getCancellationWindows(orders).catch(() => {
        console.warn("[/api/orders] Cancellation deadlines unavailable");
        return null;
      }),
    ]);
    const ordersWithImages = orders.map((order) => {
      const updatedLineItemsEdges = order.lineItems.edges.map((edge) => {
        const varId = edge.node.variantId;
        const image = varId ? variantImageMap[varId] || null : null;
        return {
          ...edge,
          node: {
            ...edge.node,
            variant: edge.node.variant
              ? {
                  ...edge.node.variant,
                  image,
                }
              : null,
          },
        };
      });

      const windowState = windows?.get(order.id);
      const delivery = buyerDelivery({ ...order, lineItems: { edges: updatedLineItemsEdges } }, progress);
      return {
        ...order,
        fulfillments: undefined,
        ...delivery,
        cancelUntil: windowState?.cancel_until ?? null,
        cancellationPending: windowState?.cancel_pending,
        cancellationCheckUnavailable: !windowState && !order.cancelledAt && order.fulfillmentStatus === "UNFULFILLED",
        lineItems: {
          ...order.lineItems,
          edges: updatedLineItemsEdges.map(({ node }) => ({ node: { ...node, vendor: node.vendor || "Blank Seoul" } })),
        },
      };
    });

    return NextResponse.json({ isSubscribed, orders: ordersWithImages }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    console.error("[/api/orders] Order lookup failed");
    return NextResponse.json(
      { error: "Failed to fetch orders" },
      { status: 500 }
    );
  }
}

