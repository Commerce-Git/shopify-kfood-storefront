import { NextResponse } from "next/server";
import { isMarketingSubscribed } from "@/lib/shopify/admin";
import { isDiscountUsed } from "@/lib/shopify/review-discount";
import { sendCouponReminderEmail } from "@/emails/senders";
import { checkMarketingCron } from "../marketing";
import { COUPONS_ENABLED, COUPON_DISCOUNT_LABEL, COUPON_CONFIG } from "@/lib/coupon-config";
import { generateUnsubscribeUrl } from "@/lib/unsubscribe";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Coupon Expiration Reminder Cron Job (cron-job.org / Vercel Cron)
 *
 * 1. 마케팅 메일 비활성화 상태 시 즉시 안전 조기 종료 (Zero-Cost Short-Circuit)
 * 2. 활성화 상태 시: 만료 7일 전 미사용 쿠폰에 대해 리마인더 이메일 발송
 */

export async function GET(request: Request) {
  const response = checkMarketingCron(request, "coupon-reminder");
  if (response) return response;
  if (!COUPONS_ENABLED) return NextResponse.json({ success: true, skipped: true });

  try {
    // 만료 7일 이내 + 리마인더 미발송 쿠폰 조회
    const reminderDays = COUPON_CONFIG.reminderDaysBeforeExpiry;
    const reminderCutoff = new Date();
    reminderCutoff.setDate(reminderCutoff.getDate() + reminderDays);

    const { data: pendingReminders, error } = await supabaseAdmin
      .from("reviews")
      .select("*")
      .not("coupon_code", "is", null)
      .eq("reminder_sent", false)
      .lte("coupon_expires_at", reminderCutoff.toISOString())
      .gt("coupon_expires_at", new Date().toISOString());

    if (error) {
      console.error("[Coupon Reminder] DB error:", error);
      return NextResponse.json({ error: "DB error" }, { status: 500 });
    }

    if (!pendingReminders || pendingReminders.length === 0) {
      return NextResponse.json({ message: "No reminders to send today." });
    }

    const results = [];

    for (const review of pendingReminders) {
      try {
        // Shopify 마케팅 동의 확인 (Single Source of Truth)
        if (!(await isMarketingSubscribed(review.customer_email))) {
          // opt-out이지만 reminder_sent는 true로 표시하여 다음 날 다시 조회되지 않도록
          await supabaseAdmin
            .from("reviews")
            .update({ reminder_sent: true })
            .eq("id", review.id);
          results.push({ order: review.order_name, status: "skipped (not subscribed)" });
          continue;
        }

        // Shopify에서 쿠폰 사용 여부 확인
        const used = await isDiscountUsed(review.coupon_code);

        if (used) {
          await supabaseAdmin
            .from("reviews")
            .update({ reminder_sent: true })
            .eq("id", review.id);
          results.push({ order: review.order_name, status: "skipped (used)" });
          continue;
        }

        // 남은 일수 계산
        const daysLeft = Math.ceil(
          (new Date(review.coupon_expires_at).getTime() - Date.now()) / 86400000
        );

        // Unsubscribe URL 생성
        const unsubscribeUrl = generateUnsubscribeUrl(review.customer_email);

        // 리마인더 이메일 발송 (@/emails 단일 모듈 활용)
        await sendCouponReminderEmail({
          to: review.customer_email,
          customerName: review.customer_name.split(" ")[0],
          couponCode: review.coupon_code,
          discountLabel: COUPON_DISCOUNT_LABEL,
          daysRemaining: daysLeft,
          expiresAt: review.coupon_expires_at,
          unsubscribeUrl,
        });

        await supabaseAdmin
          .from("reviews")
          .update({ reminder_sent: true })
          .eq("id", review.id);

        results.push({ order: review.order_name, status: "sent" });
      } catch (err) {
        console.error(`[Coupon Reminder] Failed for ${review.order_name}:`, err);
        results.push({ order: review.order_name, status: "failed" });
      }
    }

    return NextResponse.json({
      success: true,
      processed: results.length,
      details: results,
    });
  } catch (error) {
    console.error("[Coupon Reminder] Error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
