import { NextResponse } from "next/server";
import { adminGraphQL } from "@/lib/shopify/admin";
import { sendReviewRequestEmail } from "@/emails/senders";
import { checkMarketingCron } from "../marketing";
import { REVIEW_LINK_DAYS } from "@/lib/coupon-config";
import { generateUnsubscribeUrl } from "@/lib/unsubscribe";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Review Request Cron Job (cron-job.org / Vercel Cron)
 *
 * 1. 마케팅 메일 비활성화 상태 시 즉시 안전 조기 종료 (Zero-Cost Short-Circuit)
 * 2. 활성화 상태 시: Shopify 배송 21일 경과 주문 조회 → Supabase 리뷰 토큰 생성 → 메일 발송 → 태그 추가
 */

// ---- Cron Job 핸들러 ----

export async function GET(request: Request) {
  const response = checkMarketingCron(request, "send-review-request");
  if (response) return response;

  try {
    // 1. 배송 완료 + review_requested 태그 없는 주문 조회
    const ordersQuery = `
      {
        orders(first: 250, query: "fulfillment_status:fulfilled -tag:review_requested") {
          edges {
            node {
              id
              name
              email
              customer {
                firstName
                lastName
                defaultEmailAddress { emailAddress marketingState }
              }
              tags
              fulfillments(first: 1) {
                createdAt
              }
            }
          }
        }
      }
    `;

    const { data } = await adminGraphQL(ordersQuery);
    const orders = data?.orders?.edges || [];

    // 2. 21일 이상 전에 배송된 주문만 필터링
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - 21);

    interface OrderNode {
      id: string;
      name: string;
      email: string | null;
      customer: {
        firstName: string;
        lastName: string;
        defaultEmailAddress: { emailAddress: string; marketingState: string } | null;
      } | null;
      tags: string[];
      fulfillments: { createdAt: string }[];
    }

    const eligibleOrders = orders.filter(
      (edge: { node: OrderNode }) => {
        const fulfillment = edge.node.fulfillments?.[0];
        if (!fulfillment) return false;
        return new Date(fulfillment.createdAt) <= cutoffDate;
      }
    );

    if (eligibleOrders.length === 0) {
      return NextResponse.json({
        message: "No pending review emails today.",
      });
    }

    // 3. 리뷰 토큰 생성 + 이메일 발송 + 태그 추가
    const results = [];

    for (const edge of eligibleOrders) {
      const order: OrderNode = edge.node;
      if (!order.email) continue;

      try {
        // Shopify 마케팅 동의 확인 (Single Source of Truth)
        const address = order.customer?.defaultEmailAddress;
        if (address?.marketingState !== "SUBSCRIBED" || address.emailAddress.trim().toLowerCase() !== order.email.trim().toLowerCase()) {
          results.push({ order: order.name, status: "skipped (not subscribed)" });
          continue;
        }

        // 리뷰 토큰 생성 (UUID)
        const reviewToken = crypto.randomUUID();
        const tokenExpiresAt = new Date();
        tokenExpiresAt.setDate(
          tokenExpiresAt.getDate() + REVIEW_LINK_DAYS
        );

        // 고객 표시 이름 생성 (예: "Sarah M.")
        const firstName = order.customer?.firstName || "Customer";
        const lastInitial = order.customer?.lastName
          ? ` ${order.customer.lastName.charAt(0)}.`
          : "";
        const displayName = `${firstName}${lastInitial}`;

        // Supabase에 빈 껍데기 리뷰 행 생성
        const { error: dbError } = await supabaseAdmin.from("reviews").insert({
          token: reviewToken,
          token_expires_at: tokenExpiresAt.toISOString(),
          order_id: order.id,
          order_name: order.name,
          customer_name: displayName,
          customer_email: order.email,
        });

        if (dbError) {
          console.error(`DB insert failed for ${order.name}:`, dbError);
          continue;
        }

        // Unsubscribe URL 생성
        const unsubscribeUrl = generateUnsubscribeUrl(order.email);

        // Resend로 이메일 발송 (@/emails 단일 모듈 활용)
        await sendReviewRequestEmail({
          to: order.email,
          customerName: firstName,
          reviewToken,
          unsubscribeUrl,
        });

        // Shopify 주문에 'review_requested' 태그 추가 (중복 발송 방지)
        await adminGraphQL(TAG_MUTATION, {
          id: order.id,
          tags: ["review_requested"],
        });

        results.push({ order: order.name, status: "sent" });
      } catch (err) {
        console.error(`Failed for order ${order.name}:`, err);
        results.push({ order: order.name, status: "failed" });
      }
    }

    return NextResponse.json({
      success: true,
      processed: results.length,
      details: results,
    });
  } catch (error) {
    console.error("Cron Job Error:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 }
    );
  }
}

// ---- GraphQL Mutation ----

const TAG_MUTATION = `
  mutation tagsAdd($id: ID!, $tags: [String!]!) {
    tagsAdd(id: $id, tags: $tags) {
      userErrors {
        field
        message
      }
    }
  }
`;
