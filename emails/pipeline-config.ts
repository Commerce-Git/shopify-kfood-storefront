import { IS_MARKETING_EMAIL_ENABLED } from "./senders.ts";
import { COUPONS_ENABLED } from "../lib/coupon-config.ts";

// Development preview only. Provider settings and delivery results are not observable here.
type Template = {
  title: string;
  file: string;
  entries: readonly string[];
  state: "dispatch" | "paused" | "check";
};

const marketingState = IS_MARKETING_EMAIL_ENABLED ? "check" : "paused";
const couponState = COUPONS_ENABLED ? marketingState : "paused";

export const EMAIL_TEMPLATES = {
  artist_drop: {
    title: "작가 신상품",
    file: "ArtistDropEmail",
    entries: ["app/api/artists/broadcast/route.ts"],
    state: "dispatch",
  },
  review_request: {
    title: "리뷰 요청",
    file: "ReviewRequestEmail",
    entries: ["app/api/cron/send-review-request/route.ts"],
    state: marketingState,
  },
  coupon_confirmation: {
    title: "쿠폰 발급",
    file: "CouponConfirmationEmail",
    entries: ["app/api/review/route.ts", "app/api/cancel-order/route.ts"],
    state: couponState,
  },
  coupon_reminder: {
    title: "쿠폰 만료 안내",
    file: "CouponReminderEmail",
    entries: ["app/api/cron/coupon-reminder/route.ts"],
    state: couponState,
  },
  order_cancellation: {
    title: "주문 취소 안내",
    file: "OrderCancellationEmail",
    entries: ["app/api/cancel-order/route.ts"],
    state: "paused",
  },
} as const satisfies Record<string, Template>;

export type EmailPipelineId = keyof typeof EMAIL_TEMPLATES;

export const TEMPLATE_STATUS = {
  dispatch: { label: "Resend 호출 경로", color: "#176143", background: "#e5f4eb" },
  paused: { label: "발송 중지", color: "#84521a", background: "#fff1d9" },
  check: { label: "발송 구현 확인 필요", color: "#364e75", background: "#e7effc" },
} as const;

export const EXTERNAL_CHANNELS = [
  { owner: "Supabase Auth", subject: "고객 로그인 링크", location: "app/components/AuthProvider.tsx" },
  { owner: "Shopify", subject: "주문 확인, 배송 및 배송 변경, 취소, 환불", location: "Shopify Admin → Settings → Notifications" },
  { owner: "Blank Seoul Admin", subject: "고객 문의 답변", location: "docs/platform-analysis/INQUIRY_DELIVERY.md" },
] as const;
