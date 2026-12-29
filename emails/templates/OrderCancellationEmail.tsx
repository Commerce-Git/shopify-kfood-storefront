import { siteOrigin } from "../../lib/config/site";
import * as React from "react";
import {
  Body,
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
import { BUSINESS } from "../../lib/config/business";

export interface OrderCancellationEmailProps {
  customerName?: string;
  orderNumber?: string;
  refundAmount?: string;
  refundCurrency?: string;
  unsubscribeUrl?: string;
}

export const OrderCancellationEmail = ({
  customerName = "Valued Customer",
  orderNumber = "BS-1024",
  refundAmount,
  refundCurrency = "USD",
  unsubscribeUrl = `${siteOrigin}/unsubscribe?token=sample`,
}: OrderCancellationEmailProps) => {
  const previewText = `Your Blank Seoul order ${orderNumber} has been cancelled.`;

  return (
    <Html>
      <Head />
      <Preview>{previewText}</Preview>
      <Tailwind>
        <Body className="bg-gray-50 my-auto mx-auto font-sans px-2">
          <Container className="border border-solid border-[#eaeaea] rounded my-[40px] mx-auto p-[20px] max-w-[465px] bg-white">
            <DevInspectorRibbon emailId="order_cancellation" />
            <Section className="mt-[16px] text-center">
              <Text className="text-4xl m-0">🏷️ ❌</Text>
            </Section>
            <Heading className="text-black text-[24px] font-normal text-center p-0 my-[30px] mx-0">
              Order Cancellation Confirmed
            </Heading>
            <Text className="text-black text-[14px] leading-[24px]">
              Hi {customerName},
            </Text>
            <Text className="text-black text-[14px] leading-[24px]">
              Your order <strong>{orderNumber.startsWith("#") ? orderNumber : `#${orderNumber}`}</strong> has been successfully cancelled.
              {refundAmount && (
                <> A full refund of <strong>{`${refundCurrency} ${refundAmount}`}</strong> has been issued to your original payment method.</>
              )}
            </Text>
            <Text className="text-black text-[14px] leading-[24px]">
              If you have any questions or need further assistance, please contact our support team at {BUSINESS.email}.
            </Text>
            <Hr className="border border-solid border-[#eaeaea] my-[26px] mx-0 w-full" />
            <Text className="text-[#666666] text-[12px] leading-[24px] text-center mb-0">
              This email confirms the cancellation of order {orderNumber.startsWith("#") ? orderNumber : `#${orderNumber}`}.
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

OrderCancellationEmail.PreviewProps = {
  customerName: "Alex Morgan",
  orderNumber: "BS-1024",
  refundAmount: "89.00",
  unsubscribeUrl: `${siteOrigin}/unsubscribe?token=sample`,
} satisfies OrderCancellationEmailProps;

export default OrderCancellationEmail;
