import { COUPON_DISCOUNT_LABEL } from "../../lib/coupon-config";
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
import { DevInspectorRibbon } from "./components/DevInspectorRibbon";
import { SellerIdentity } from "./components/SellerIdentity";

export interface CouponConfirmationEmailProps {
  customerName?: string;
  couponCode?: string;
  discountLabel?: string;
  expiresAt?: string;
  reviewToken?: string;
  unsubscribeUrl?: string;
}

export const CouponConfirmationEmail = ({
  customerName = "Valued Customer",
  couponCode = "REVIEW-SAMPLE",
  discountLabel = COUPON_DISCOUNT_LABEL,
  expiresAt = new Date(Date.now() + 30 * 86400000).toISOString(),
  reviewToken = "sample-token",
  unsubscribeUrl = `${siteOrigin}/unsubscribe?token=sample`,
}: CouponConfirmationEmailProps) => {
  const reviewUrl = `${siteOrigin}/review?token=${encodeURIComponent(reviewToken)}`;
  const expiryDate = new Date(expiresAt).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });

  const previewText = `🎉 Your ${discountLabel} coupon is ready! Code: ${couponCode}`;

  return (
    <Html>
      <Head />
      <Preview>{previewText}</Preview>
      <Tailwind>
        <Body className="bg-gray-50 my-auto mx-auto font-sans px-2">
          <Container className="border border-solid border-[#eaeaea] rounded my-[40px] mx-auto p-[20px] max-w-[465px] bg-white">
            <DevInspectorRibbon emailId="coupon_confirmation" />
            <Section className="mt-[16px] text-center">
              <Text className="text-4xl m-0">🎉</Text>
            </Section>
            <Heading className="text-black text-[24px] font-normal text-center p-0 my-[30px] mx-0">
              Your <strong>{discountLabel}</strong> coupon is ready!
            </Heading>
            <Text className="text-black text-[14px] leading-[24px]">
              Hi {customerName},
            </Text>
            <Text className="text-black text-[14px] leading-[24px]">
              Thank you for reviewing your order. Use this code at checkout on your next purchase.
            </Text>

            {/* Coupon Code */}
            <Section className="text-center my-[24px]">
              <Text className="text-[12px] text-gray-500 mb-2">
                Your coupon code:
              </Text>
              <Text className="text-[24px] font-bold tracking-wider text-[#f97316] bg-[#fff7ed] rounded-xl py-3 px-6 border-2 border-dashed border-[#fed7aa] inline-block">
                {couponCode}
              </Text>
              <Text className="text-[12px] text-gray-500 mt-2">
                Valid until {expiryDate}
              </Text>
            </Section>

            <Section className="text-center mt-[32px] mb-[16px]">
              <Button
                className="bg-[#f97316] rounded-md text-white text-[14px] font-semibold no-underline text-center px-6 py-3"
                href={siteOrigin}
              >
                Shop Blank Seoul →
              </Button>
            </Section>

            <Text className="text-[#999999] text-[11px] leading-[18px] text-center">
              You can always{" "}
              <Link href={reviewUrl} className="text-[#f97316] underline">
                view your coupon here
              </Link>{" "}
              if you need it later.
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

CouponConfirmationEmail.PreviewProps = {
  customerName: "Alex Morgan",
  couponCode: "REVIEW-ABC123",
  discountLabel: COUPON_DISCOUNT_LABEL,
  expiresAt: new Date(Date.now() + 30 * 86400000).toISOString(),
  reviewToken: "sample-token-uuid",
  unsubscribeUrl: `${siteOrigin}/unsubscribe?token=sample`,
} satisfies CouponConfirmationEmailProps;

export default CouponConfirmationEmail;
