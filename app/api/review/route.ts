/**
 * Review API
 *
 * POST /api/review — 리뷰 제출 (쿠폰 보상은 별도 설정)
 * GET  /api/review — 승인된 공개 리뷰 조회 (상품 페이지용)
 * GET  /api/review?token=xxx — 토큰 상태 조회 (리뷰 페이지 재방문용)
 */

import { NextRequest, NextResponse } from "next/server";
import { ensureReviewDiscount, reviewCouponCode } from "@/lib/shopify/review-discount";
import { COUPONS_ENABLED, COUPON_DISCOUNT_LABEL, COUPON_CONFIG } from "@/lib/coupon-config";
import { sendCouponConfirmationEmail } from "@/emails";
import { getReviewStatus } from "@/lib/review-filter";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { approvedReviews } from "@/lib/approved-reviews";

function hasExpired(expiresAt: string | null) {
  const timestamp = Date.parse(expiresAt ?? "");
  return !Number.isFinite(timestamp) || timestamp <= Date.now();
}

function privateResult(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

type ReviewToken = { rating: number | null; token_expires_at: string | null };

async function issueReward(token: string) {
  const code = reviewCouponCode(token);
  const expiry = new Date();
  expiry.setDate(expiry.getDate() + COUPON_CONFIG.validityDays);
  const confirmed = await ensureReviewDiscount(code, expiry);
  return { couponCode: code, couponExpiresAt: confirmed.toISOString(), discountLabel: COUPON_DISCOUNT_LABEL };
}

function alreadySubmitted() {
  return privateResult({ status: "submitted", error: "You have already submitted a review." }, 409);
}

// ---- POST: 리뷰 제출 ----

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { token } = body;

    if (!token || typeof token !== "string") {
      return privateResult({ error: "Invalid token." }, 400);
    }

    // 1. 토큰 검증
    const { data: review, error: fetchError } = await supabaseAdmin
      .from("reviews")
      .select(COUPONS_ENABLED
        ? "rating, token_expires_at, customer_name, customer_email"
        : "rating, token_expires_at")
      .eq("token", token)
      .single<ReviewToken & { customer_email?: string; customer_name?: string }>();

    if (fetchError || !review) {
      return privateResult({ error: "Review link not found." }, 404);
    }

    if (review.rating !== null) return alreadySubmitted();

    if (hasExpired(review.token_expires_at)) {
      return privateResult({ error: 'This review link has expired.' }, 410);
    }

    // 2. 리뷰 데이터 검증
    const rating = Number(body.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return privateResult({ error: "Rating must be between 1 and 5." }, 400);
    }

    const reviewBody = typeof body.body === "string" ? body.body.trim().slice(0, 2000) : "";
    if (!reviewBody) {
      return privateResult({ error: "Review text is required." }, 400);
    }

    const title = typeof body.title === "string" ? body.title.trim().slice(0, 200) : null;
    const photoUrls = Array.isArray(body.photoUrls)
      ? body.photoUrls.filter((u: unknown) => typeof u === "string").slice(0, 3)
      : [];

    // 비공개 피드백 필드 — 폼에서 더 이상 수집하지 않음 (DB 컬럼 유지, 값만 비움)
    const favoriteProducts: string[] = [];
    const leastFavoriteProducts: string[] = [];
    const wantNext: string[] = [];
    const privateComment = null;

    // 3. 금지어 필터
    const status = getReviewStatus(title, reviewBody);

    // Omit reward columns entirely while paused, including on a row with an old code.
    const reward = COUPONS_ENABLED ? await issueReward(token) : null;

    // 4. Supabase 업데이트
    const { data: saved, error: updateError } = await supabaseAdmin
      .from("reviews")
      .update({
        rating,
        title,
        body: reviewBody,
        photo_urls: photoUrls,
        favorite_snacks: favoriteProducts, // Keep legacy column name for DB
        least_favorite_snacks: leastFavoriteProducts, // Keep legacy column name for DB
        want_next: wantNext,
        private_comment: privateComment,
        status,
        ...(reward && { coupon_code: reward.couponCode, coupon_expires_at: reward.couponExpiresAt }),
        submitted_at: new Date().toISOString(),
      })
      .eq("token", token).is("rating", null).select("id").maybeSingle();

    if (updateError) {
      console.error("[Review API] Update error:", updateError);
      return privateResult({ error: "Failed to save review." }, 500);
    }

    if (!saved) return alreadySubmitted();

    // 한 번만 저장된 리뷰에 대해 호출한다. 이메일 중지 중에는 sender가 아무것도 보내지 않는다.
    if (reward && review.customer_email) {
      await sendCouponConfirmationEmail({
        to: review.customer_email,
        customerName: review.customer_name?.split(" ")[0] || "Customer",
        couponCode: reward.couponCode,
        discountLabel: reward.discountLabel,
        expiresAt: reward.couponExpiresAt,
        reviewToken: token,
      }).catch((err) => console.error("[Review API] Confirmation email error:", err));
    }

    return privateResult({ success: true, status: "submitted", ...reward });
  } catch (err) {
    console.error("[Review API] Error:", err);
    return privateResult({ error: "Something went wrong." }, 500);
  }
}

// ---- GET: 승인된 리뷰 조회 / 토큰 상태 확인 ----

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const token = searchParams.get("token");

    // 토큰이 있으면 → 토큰 상태 조회 (리뷰 페이지 재방문용)
    if (token) {
      const { data: review, error: fetchError } = await supabaseAdmin
        .from("reviews")
        .select(COUPONS_ENABLED
          ? "rating, coupon_code, coupon_expires_at, token_expires_at"
          : "rating, token_expires_at")
        .eq("token", token)
        .single<ReviewToken & { coupon_code?: string | null; coupon_expires_at?: string | null }>();

      if (fetchError || !review) {
        return privateResult({ status: "not_found" }, 404);
      }

      if (review.rating !== null) {
        return privateResult({
          status: "submitted",
          ...(COUPONS_ENABLED && review.coupon_code ? {
            couponCode: review.coupon_code,
            couponExpiresAt: review.coupon_expires_at,
            discountLabel: COUPON_DISCOUNT_LABEL,
          } : {}),
        });
      }

      // Only new submissions need a live token.
      if (hasExpired(review.token_expires_at)) {
        return privateResult({ status: "not_found" }, 404);
      }
      return privateResult({ status: "pending" });
    }

    // The product page shares this server cache. Avoid stacking a second CDN
    // lifetime on top of the approved review list.
    return NextResponse.json(await approvedReviews(), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[Review API] Error:", err);
    return privateResult({ error: "Something went wrong." }, 500);
  }
}
