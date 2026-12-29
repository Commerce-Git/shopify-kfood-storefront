/**
 * My Coupons API
 *
 * GET /api/my-coupons — 로그인한 사용자의 쿠폰 목록 조회
 */

import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { isDiscountUsed } from "@/lib/shopify/review-discount";
import type { Coupon } from "@/lib/types/coupon";
import { COUPONS_ENABLED, COUPON_DISCOUNT_LABEL } from "@/lib/coupon-config";

const privateResponse = { headers: { "Cache-Control": "private, no-store" } };

export async function GET() {
  try {
    const supabase = await createClient();

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user?.email || !user.email_confirmed_at) {
      return NextResponse.json({ error: "Unauthorized" }, { ...privateResponse, status: 401 });
    }
    if (!COUPONS_ENABLED) return NextResponse.json({ coupons: [] }, privateResponse);

    // Supabase에서 해당 이메일의 쿠폰 조회
    // The user-scoped client proves identity; protected review data is read only
    // by the server client and is constrained to that verified email.
    const { data: reviews, error } = await supabaseAdmin
      .from("reviews")
      .select("coupon_code, coupon_expires_at, order_name")
      .eq("customer_email", user.email)
      .not("coupon_code", "is", null)
      .order("coupon_expires_at", { ascending: true });

    if (error) {
      console.error("[My Coupons] DB error:", error);
      return NextResponse.json({ error: "Failed to fetch coupons" }, { ...privateResponse, status: 500 });
    }

    if (!reviews || reviews.length === 0) {
      return NextResponse.json({ coupons: [] }, privateResponse);
    }

    const now = Date.now();
    const checks = new Map<string, Promise<boolean>>();
    const coupons = await Promise.all(reviews.map(async (review): Promise<Coupon> => {
      const { coupon_code: code, coupon_expires_at: expiresAt, order_name: orderName } = review;
      const item = { code, expiresAt, orderName, discountLabel: COUPON_DISCOUNT_LABEL };
      if (new Date(expiresAt).getTime() < now) return { ...item, status: "expired" };

      // Reuse checks only within this request. No lookup is needed after expiry.
      const used = checks.get(code) ?? isDiscountUsed(code);
      checks.set(code, used);
      return { ...item, status: await used ? "used" : "active" };
    }));

    // Stable sort keeps the database expiry order within each status.
    const rank = { active: 0, used: 1, expired: 2 };
    coupons.sort((a, b) => rank[a.status] - rank[b.status]);
    return NextResponse.json({ coupons }, privateResponse);
  } catch (err) {
    console.error("[My Coupons] Error:", err);
    return NextResponse.json({ error: "Something went wrong" }, { ...privateResponse, status: 500 });
  }
}
