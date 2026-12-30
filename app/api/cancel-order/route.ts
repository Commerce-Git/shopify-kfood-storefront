import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCancellationWindows } from "@/lib/orders/cancellationWindows";
import { adminGraphQL } from "@/lib/shopify/admin";
import { cancelOrder, canRequestCancellation, paymentFields } from "@/lib/shopify/cancellation";
import { COUPONS_ENABLED, COUPON_DISCOUNT_LABEL, COUPON_CONFIG, generateCouponCode } from "@/lib/coupon-config";
import {
  sendCouponConfirmationEmail,
  sendOrderCancellationEmail,
} from "@/emails";
import { generateUnsubscribeUrl } from "@/lib/unsubscribe";
import type { CancelRequest } from "@/lib/supabase/types";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { verifyOrderLookupEmail } from "@/lib/security/orderOwnership";

// ---- 쿠폰 재발급 헬퍼 ----

/**
 * 취소된 주문에서 사용된 리뷰 쿠폰을 감지하고, 새 쿠폰을 자동 발급합니다.
 * 재발급 실패는 이미 확정한 취소 결과에 영향을 주지 않습니다.
 */
async function handleCouponReplacement(shopifyOrderGid: string) {
  try {
    // 1. 취소된 주문의 할인 코드 조회
    const { data } = await adminGraphQL(
      `query GetOrderDiscounts($id: ID!) {
        order(id: $id) {
          discountCodes
          customer {
            defaultEmailAddress { emailAddress }
          }
        }
      }`,
      { id: shopifyOrderGid }
    );

    const discountCodes: string[] = data?.order?.discountCodes || [];
    const customerEmail: string | undefined = data?.order?.customer?.defaultEmailAddress?.emailAddress;

    // 2. REVIEW- 접두어 쿠폰이 있는지 확인
    const usedReviewCoupon = discountCodes.find((code: string) =>
      code.startsWith(COUPON_CONFIG.codePrefix + "-")
    );

    if (!usedReviewCoupon) return; // 리뷰 쿠폰이 아닌 경우 무시

    // 3. Supabase에서 해당 쿠폰의 리뷰 레코드 조회
    const { data: review, error } = await supabaseAdmin
      .from("reviews")
      .select("id, token, customer_name, customer_email, coupon_expires_at")
      .eq("coupon_code", usedReviewCoupon)
      .single();

    if (error || !review) {
      console.warn("[Coupon Replace] No matching review found");
      return;
    }

    // 4. 새 쿠폰 생성 (기존 만료일 유지)
    const newCouponCode = generateCouponCode();
    const couponExpiresAt = new Date(review.coupon_expires_at);

    // 만료일이 이미 지났으면 30일 연장
    if (couponExpiresAt < new Date()) {
      couponExpiresAt.setDate(new Date().getDate() + COUPON_CONFIG.validityDays);
    }

    const customerGetsValue =
      COUPON_CONFIG.discountType === "percentage"
        ? { percentage: COUPON_CONFIG.discountValue / 100 }
        : { discountAmount: { amount: String(COUPON_CONFIG.discountValue), appliesOnEachItem: false } };

    await adminGraphQL(
      `mutation CreateReplacementDiscount(
        $title: String!
        $code: String!
        $startsAt: DateTime!
        $endsAt: DateTime!
        $usageLimit: Int!
        $customerGetsValue: DiscountCustomerGetsValueInput!
      ) {
        discountCodeBasicCreate(basicCodeDiscount: {
          title: $title
          code: $code
          startsAt: $startsAt
          endsAt: $endsAt
          usageLimit: $usageLimit
          customerGets: {
            value: $customerGetsValue
            items: { all: true }
          }
          customerSelection: { all: true }
        }) {
          codeDiscountNode { id }
          userErrors { field message }
        }
      }`,
      {
        title: `Review Reward (Replacement) - ${newCouponCode}`,
        code: newCouponCode,
        startsAt: new Date().toISOString(),
        endsAt: couponExpiresAt.toISOString(),
        usageLimit: COUPON_CONFIG.usageLimit,
        customerGetsValue,
      }
    );

    // 5. Supabase 업데이트 (새 쿠폰 코드로 교체)
    await supabaseAdmin
      .from("reviews")
      .update({
        coupon_code: newCouponCode,
        coupon_expires_at: couponExpiresAt.toISOString(),
        reminder_sent: false, // 리마인더 리셋
      })
      .eq("id", review.id);

    // 6. 새 쿠폰 이메일 발송 (@/emails 통합 모듈 사용)
    const emailTo = customerEmail || review.customer_email;

    await sendCouponConfirmationEmail({
      to: emailTo,
      customerName: review.customer_name.split(" ")[0],
      couponCode: newCouponCode,
      discountLabel: COUPON_DISCOUNT_LABEL,
      expiresAt: couponExpiresAt.toISOString(),
      reviewToken: review.token,
    });

  } catch {
    // fire-and-forget: 실패해도 취소 결과에 영향 없음
    console.error("[Coupon Replace] Replacement unavailable");
  }
}

// ---- 주문 취소 API ----

type CancellationResult = Awaited<ReturnType<typeof cancelOrder>>;

function cancellationOutcome(result: CancellationResult): Pick<CancelRequest, 'status'> & { reason?: string } {
  if (result.status === 'review_required' || result.status === 'refund_completed_cancel_pending') {
    return { status: result.status, reason: result.error };
  }
  if (result.success && result.status === 'completed') return { status: 'approved' };
  if (!result.success && result.status === 'failed') return { status: 'failed', reason: result.error };
  return { status: 'review_required', reason: 'Unconfirmed Shopify result.' };
}

function needsConfirmation(status: 'pending' | 'review_required' | 'refund_completed_cancel_pending') {
  return NextResponse.json({
    success: false, status,
    error: 'Your cancellation needs confirmation. Please contact support. Do not submit another refund request.',
  }, { status: 202 });
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();

    // Check auth
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    const ownership = verifyOrderLookupEmail(authError ? null : user, user?.email);
    if (!user || !ownership.ok) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || (body.reason != null && typeof body.reason !== "string")) {
      return NextResponse.json({ error: "Invalid cancellation request." }, { status: 400 });
    }
    const { shopify_order_id } = body;
    const reason = body.reason?.trim();

    if (typeof shopify_order_id !== "string" || !/^gid:\/\/shopify\/Order\/[1-9]\d*$/.test(shopify_order_id)) {
      return NextResponse.json(
        { error: "Missing order information" },
        { status: 400 }
      );
    }

    // Backend validation: Fetch processedAt from Shopify (don't trust client-provided value)
    const { data: orderData } = await adminGraphQL(
      `query GetOrderProcessedAt($id: ID!) {
        order(id: $id) {
          processedAt
          email
          name
          displayFulfillmentStatus
          ${paymentFields}
        }
      }`,
      { id: shopify_order_id }
    );

    const ownedOrder = orderData?.order;
    if (!ownedOrder || typeof ownedOrder.email !== 'string' || ownedOrder.email.trim().toLowerCase() !== ownership.email) {
      return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
    }
    if (ownedOrder.cancelledAt) return NextResponse.json({ error: 'Order is already cancelled.' }, { status: 409 });
    const processedAt = ownedOrder.processedAt;
    if (!processedAt || !Number.isFinite(Date.parse(processedAt))) return NextResponse.json({ error: 'Order eligibility could not be verified.' }, { status: 503 });
    const windows = await getCancellationWindows([{ id: shopify_order_id, processedAt }]).catch(() => null);
    const state = windows?.get(shopify_order_id);
    if (!state) return NextResponse.json({ error: "Order eligibility could not be verified." }, { status: 503 });
    if (state.cancel_pending) return NextResponse.json({ status: "pending", message: "Cancellation is already being processed." }, { status: 202 });
    if (!state.cancel_until) return NextResponse.json({ error: "The self-cancellation window has closed. Please contact support." }, { status: 403 });
    if (ownedOrder.displayFulfillmentStatus !== "UNFULFILLED" || !canRequestCancellation(ownedOrder, shopify_order_id)) {
      return NextResponse.json({ error: "Contact support about this order." }, { status: 409 });
    }
    // The database checks the deadline under the order lock when it records the request.
    // 1. Record cancel request in Supabase (pending)
    const { data: cancelRecord, error: dbError } = await supabaseAdmin
      .from("storefront_cancel_requests")
      .insert({
        customer_id: user.id,
        customer_email: user.email!,
        shopify_order_id,
        order_number: ownedOrder.name,
        reason: reason || null,
        status: "pending",
      })
      .select("id")
      .single();

    if (dbError?.code === '23505') return NextResponse.json({ status: 'pending', message: 'Cancellation is already being processed.' }, { status: 202 });
    if (dbError?.code === 'PT403') return NextResponse.json({ error: 'The self-cancellation window has closed. Please contact support.' }, { status: 403 });
    if (dbError || typeof cancelRecord?.id !== "string" || !cancelRecord.id.trim()) {
      console.error("[cancel-order] Could not confirm the cancellation request", dbError?.code);
      return NextResponse.json(
        { error: "Failed to submit cancellation request" },
        { status: 500 }
      );
    }

    // A lost response can follow a successful refund. Never repeat it to repair a DB write.
    let result: CancellationResult;
    try {
      result = await cancelOrder(adminGraphQL, ownedOrder, shopify_order_id);
    } catch {
      result = { success: false, status: "review_required", error: "Shopify cancellation outcome unknown." };
    }
    const outcome = cancellationOutcome(result);
    if (outcome.status === "failed") {
      outcome.reason = `${reason || ""} [AUTO-CANCEL FAILED: ${outcome.reason}]`.trim();
    }

    // Leave a concurrent reconciliation untouched. Require confirmation of exactly our row.
    try {
      const { data, error } = await supabaseAdmin.from("storefront_cancel_requests")
        .update(outcome)
        .eq("id", cancelRecord.id)
        .eq("status", "pending")
        .select("id")
        .single();
      if (error || data?.id !== cancelRecord.id) {
        console.error("[cancel-order] Outcome write not confirmed", cancelRecord.id, outcome.status, error?.code);
        return needsConfirmation("pending");
      }
    } catch {
      console.error("[cancel-order] Outcome write interrupted", cancelRecord.id, outcome.status);
      return needsConfirmation("pending");
    }
    if (outcome.status === "review_required" || outcome.status === "refund_completed_cancel_pending") {
      return needsConfirmation(outcome.status);
    }
    if (outcome.status !== "approved" || !result.success) {
      return NextResponse.json({ error: "Cancellation failed. Please contact support." }, { status: 500 });
    }

    // 3. 쿠폰 재발급
    if (COUPONS_ENABLED) await handleCouponReplacement(shopify_order_id);

    // 4. 취소 확인 이메일 발송
    const emailTo = user.email;
    if (emailTo) {
      try {
        await sendOrderCancellationEmail({
          to: emailTo,
          customerName: emailTo.split("@")[0],
          orderNumber: ownedOrder.name,
          refundAmount: result.refundAmount,
          refundCurrency: result.refundCurrency,
          unsubscribeUrl: generateUnsubscribeUrl(emailTo),
        });
      } catch {
        // A template or link configuration error cannot undo the recorded cancellation.
        console.error("[cancel-order] Cancellation notification unavailable", cancelRecord.id);
      }
    }

    return NextResponse.json({
      success: true,
      message: `Order ${ownedOrder.name} has been cancelled.`,
      refundAmount: result.refundAmount,
      refundCurrency: result.refundCurrency,
    });
  } catch {
    console.error("[cancel-order] Unable to confirm the result");
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
