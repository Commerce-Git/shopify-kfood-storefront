import * as React from "react";
import { Body, Container, Head, Heading, Html, Preview, Section, Text } from "react-email";
import { EMAIL_TEMPLATES, EXTERNAL_CHANNELS, TEMPLATE_STATUS } from "../pipeline-config";
import { SellerIdentity } from "./components/SellerIdentity";

const templates = Object.values(EMAIL_TEMPLATES);
const paused = templates.filter(({ state }) => state === "paused").length;
const caption = { fontSize: 12, color: "#56625f", lineHeight: "19px", margin: "4px 0" };
const row = { borderTop: "1px solid #e5e7e5", padding: "15px 0", overflowWrap: "anywhere" } as const;

export function PipelineStatusDashboard() {
  return (
    <Html lang="ko">
      <Head />
      <Preview>{`스토어프런트 메일 템플릿 ${templates.length}종 · 발송 중지 ${paused}종`}</Preview>
      <Body style={{ background: "#f6f5f1", fontFamily: "Arial, sans-serif", color: "#182a23", margin: 0 }}>
        <Container style={{ background: "#ffffff", maxWidth: 600, margin: "20px auto", padding: "24px" }}>
          <Text style={{ ...caption, letterSpacing: 2 }}>BLANK SEOUL · DEVELOPMENT</Text>
          <Heading style={{ fontSize: 24, margin: "12px 0" }}>스토어프런트 메일</Heading>
          <Text>템플릿 {templates.length}종 · 발송 중지 {paused}종</Text>
          <Text style={caption}>
            로컬 코드 기준입니다. 실제 발송, 예약, 수신 결과는 서비스별 로그에서 확인하세요.
          </Text>
          {templates.map(({ title, file, state, entries }) => {
            const status = TEMPLATE_STATUS[state];
            return (
              <Section key={file} style={row}>
                <strong>{title}</strong>{" "}
                <span style={{ ...statusStyle(status), fontSize: 12 }}>{status.label}</span>
                <Text style={caption}>{`${file}.tsx`}</Text>
                <Text style={caption}>{entries.join(" · ")}</Text>
              </Section>
            );
          })}
          <Text style={caption}>
            신상품 알림은 별도 API가 처리합니다. 중지된 템플릿의 발송 함수는 emails/senders.ts에서 확인하세요.
          </Text>
          <Heading as="h2" style={{ fontSize: 18, marginTop: 28 }}>별도 관리 채널</Heading>
          {EXTERNAL_CHANNELS.map(({ owner, subject, location }) => (
            <Section key={owner} style={row}>
              <strong>{owner}</strong> · {subject}
              <Text style={caption}>{location}</Text>
            </Section>
          ))}
          <Section style={row}>
            <Text style={caption}>판매자 표시 예시 · SPF, DKIM, DMARC 설정은 발송 서비스에서 확인하세요.</Text>
            <Text style={caption}><SellerIdentity /></Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

function statusStyle({ color, background }: { color: string; background: string }) {
  return { color, background, padding: "4px 8px", borderRadius: 6 };
}

export default PipelineStatusDashboard;
