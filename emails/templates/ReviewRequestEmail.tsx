import { siteOrigin } from "../../lib/config/site";
import * as React from "react";
import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Link,
  Preview,
  Section,
  Text,
  Tailwind,
} from "react-email";
import { COUPONS_ENABLED, COUPON_CONFIG, COUPON_DISCOUNT_LABEL, REVIEW_LINK_DAYS } from "../../lib/coupon-config";
import { DevInspectorRibbon } from "./components/DevInspectorRibbon";
import { SellerIdentity } from "./components/SellerIdentity";

export interface ReviewRequestEmailProps {
  customerName?: string;
  reviewToken?: string;
  unsubscribeUrl?: string;
}

export const ReviewRequestEmail = ({
  customerName = "Valued Customer",
  reviewToken = "sample-token-123",
  unsubscribeUrl = `${siteOrigin}/unsubscribe?token=sample`,
}: ReviewRequestEmailProps) => {
  const reviewUrl = `${siteOrigin}/review?token=${encodeURIComponent(reviewToken)}`;
  const previewText = "Tell us about your Blank Seoul order";

  return (
    <Html>
      <Head />
      <Preview>{previewText}</Preview>
      <Tailwind>
        <Body className="bg-gray-50 my-auto mx-auto font-sans px-2">
          <Container className="border border-solid border-[#eaeaea] rounded my-[40px] mx-auto p-[20px] max-w-[465px] bg-white">
            <DevInspectorRibbon emailId="review_request" />
            <Section className="mt-[16px] text-center">
              <Text className="text-4xl m-0">🇰🇷 📦</Text>
            </Section>
            <Heading className="text-black text-[24px] font-normal text-center p-0 my-[30px] mx-0">
              How was your <strong>Blank Seoul order</strong>?
            </Heading>
            <Text className="text-black text-[14px] leading-[24px]">
              Hi {customerName},
            </Text>
            <Text className="text-black text-[14px] leading-[24px]">
              What did you like about your order? What could be better?
              Your review helps other shoppers choose products made in Korea.
            </Text>
            {COUPONS_ENABLED && (
              <Text className="text-black text-[14px] leading-[24px]">
                After submitting your review, you&apos;ll receive a{" "}
                <strong>{COUPON_DISCOUNT_LABEL} coupon</strong> valid for {COUPON_CONFIG.validityDays} days.
              </Text>
            )}
            <Section className="text-center mt-[32px] mb-[32px]">
              <Button
                className="bg-[#f97316] rounded-md text-white text-[14px] font-semibold no-underline text-center px-6 py-3"
                href={reviewUrl}
              >
                Write a review →
              </Button>
            </Section>
            <Text className="text-[#999999] text-[11px] leading-[18px] text-center">
              Your review link is valid for {REVIEW_LINK_DAYS} days.
            </Text>
            <Hr className="border border-solid border-[#eaeaea] my-[26px] mx-0 w-full" />
            <Text className="text-[#666666] text-[12px] leading-[24px] text-center mb-0">
              This email was intended for {customerName}. If you didn&apos;t
              place an order with Blank Seoul, please ignore this email.
            </Text>
            <Text className="text-[#999999] text-[10px] leading-[20px] text-center mt-4">
              <SellerIdentity />
              <br />
              <br />
              <Link href={unsubscribeUrl} className="text-[#999999] underline">
                Unsubscribe
              </Link>
            </Text>
          </Container>
        </Body>
      </Tailwind>
    </Html>
  );
};

ReviewRequestEmail.PreviewProps = {
  customerName: "Alex Morgan",
  reviewToken: "sample-token-uuid-12345",
  unsubscribeUrl: `${siteOrigin}/unsubscribe?token=sample`,
} satisfies ReviewRequestEmailProps;

export default ReviewRequestEmail;
