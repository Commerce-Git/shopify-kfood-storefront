import { IS_MARKETING_EMAIL_ENABLED } from "@/emails/senders";

/** Authenticate before returning the paused response, without touching Shopify or Supabase. */
export function checkMarketingCron(request: Request, job: "send-review-request" | "coupon-reminder") {
  if (process.env.NODE_ENV === "production") {
    const secret = process.env.CRON_SECRET;
    if (!secret) {
      return new Response("Server configuration error: CRON_SECRET is not configured.", { status: 500 });
    }

    // Preserve existing scheduler clients using a raw header, Bearer token or query key.
    const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
    if (token !== secret && new URL(request.url).searchParams.get("key") !== secret) {
      return new Response("Unauthorized", { status: 401 });
    }
  }

  if (IS_MARKETING_EMAIL_ENABLED) return null;
  return Response.json({
    success: true,
    skipped: true,
    message: job === "send-review-request"
      ? "Marketing email automation is currently suspended. Zero Shopify queries consumed."
      : "Marketing email automation is currently suspended. Zero queries consumed.",
  });
}
