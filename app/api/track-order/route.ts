/**
 * Track Order API — verified-account order tracking.
 *
 * Returns the verified account’s order summary, line items and shipment progress.
 * Rate limited to prevent abuse.
 */

import { NextRequest, NextResponse } from "next/server";
import { getOrdersByEmail, checkIsSubscribed } from "@/lib/shopify/admin";
import { getOrderProgress } from "@/lib/orders/enrichment";
import { canShowShipping } from "@/lib/orders/orderStatus";
import { buyerDelivery } from "@/lib/shopify/order-utils";

import { createClient } from "@/lib/supabase/server";
import { verifyOrderLookupEmail } from "@/lib/security/orderOwnership";

// Simple in-memory rate limiter (per serverless instance)
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT = 5; // requests per window
const RATE_WINDOW_MS = 60 * 1000; // 1 minute

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  // Fixed windows are inserted in expiry order. Do not retain past clients indefinitely.
  for (const [key, window] of rateLimitMap) {
    if (window.resetAt > now) break;
    rateLimitMap.delete(key);
  }
  const entry = rateLimitMap.get(ip);

  if (!entry) {
    rateLimitMap.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return false;
  }

  entry.count++;
  return entry.count > RATE_LIMIT;
}

function getClientIp(request: NextRequest): string {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown"
  );
}

// Email validation
function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// Mask email for display: "john@example.com" → "j***@example.com"
function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "***";
  return `${local[0]}***@${domain}`;
}

export async function POST(request: NextRequest) {
  const ip = getClientIp(request);

  // Rate limiting
  if (isRateLimited(ip)) {
    return NextResponse.json(
      { error: "Too many requests. Please try again in a minute." },
      { status: 429 }
    );
  }

  try {
    const body = await request.json().catch(() => null);
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";

    if (!email || !isValidEmail(email)) {
      return NextResponse.json(
        { error: "Please enter a valid email address." },
        { status: 400 }
      );
    }

    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    const ownership = verifyOrderLookupEmail(authError ? null : user, email);
    if (!ownership.ok) {
      return NextResponse.json({ error: ownership.error }, { status: ownership.status });
    }
    const verifiedEmail = ownership.email;

    const orders = await getOrdersByEmail(verifiedEmail);

    const activeOrders = orders.filter(canShowShipping);

    const progress = await getOrderProgress(activeOrders);
    const publicOrders = activeOrders.map((order) => {
      const { packages, wmsStatus, deliveredAt, tracking } = buyerDelivery(order, progress);
      const items = order.lineItems.edges.filter(edge => (edge.remainingUnits ?? edge.node.quantity) > 0);
      const itemCount = items.reduce((sum, { node, remainingUnits }) => sum + (remainingUnits ?? node.quantity), 0);
      const formattedPrice = order.totalPrice?.amount
        ? parseFloat(order.totalPrice.amount).toFixed(2)
        : "0.00";

      return {
        id: order.id,
        name: order.name,
        date: new Date(order.processedAt).toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
        }),
        status: wmsStatus === "delivered" ? "delivered" : wmsStatus === "shipped" ? "shipped" : "preparing",
        fulfillmentStatus: order.fulfillmentStatus,
        wmsStatus,
        deliveredAt,
        itemCount,
        totalPrice: formattedPrice,
        lineItems: items.map(({ node, remainingUnits }) => ({
          title: node.title,
          quantity: remainingUnits ?? node.quantity,
          vendor: node.vendor || "Blank Seoul",
          imageUrl: node.variant?.image?.url || null,
          altText: node.variant?.image?.altText || node.title,
        })),
        tracking: tracking ? { number: tracking.number, carrier: tracking.company, url: tracking.url } : null,
        packages,
      };
    });

    const isSubscribed = await checkIsSubscribed(verifiedEmail);

    return NextResponse.json({
      maskedEmail: maskEmail(verifiedEmail),
      isSubscribed,
      orders: publicOrders,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    console.error("[Track Order API] Order lookup failed");
    return NextResponse.json(
      { error: "Something went wrong. Please try again later." },
      { status: 500 }
    );
  }
}
