# BLANK SEOUL 이메일 — 구현과 발송 상태

2026-12-29 로컬 코드 기준. 한국 사업자 기준 개발의 이메일 원본이다. 전체 개발 순서는 [구현·검증 기준](../docs/technical/integration-review.md#korean-seller-development-first)을 따른다.

## 현재 실행 경로

| 용도 | 코드 | 현재 상태 |
| --- | --- | --- |
| 작가 신상품 알림 | [broadcast API](../app/api/artists/broadcast/route.ts), [템플릿](templates/ArtistDropEmail.tsx) | 권한·수신 대상 검사 후 Resend 호출 경로 존재. 실제 예약·발송 완료와 구분 |
| 리뷰 요청·쿠폰 발급·쿠폰 만료·주문 취소 안내 | [sender](senders.ts), `templates/`의 4개 대응 템플릿 | sender는 no-op, `IS_MARKETING_EMAIL_ENABLED=false`. Shopify 자체 주문 알림은 별도 관리 |
| 고객 문의 답변 | Admin의 `emails/`, `lib/inquiries/notificationManager.ts` | [문의 전달 원본](../docs/platform-analysis/INQUIRY_DELIVERY.md)에서 관리 |

`vercel.json`의 `crons`는 현재 빈 배열이다. 외부 스케줄러와 Shopify 알림 설정은 별도 확인 대상이다.

[리뷰와 쿠폰 운영 기준](../OPERATIONS.md#reviews-and-coupons)에 따라 리뷰 요청 템플릿의 제목·본문에 할인 혜택을 약속하지 않는다. 쿠폰 전용 템플릿은 내부 미리보기로 남겨 둔다. 마케팅 발송만 켜도 쿠폰 발급과 만료 안내는 계속 중지된다.

<a id="email-consent"></a>

## 구독과 문의 안내

- 뉴스레터·마케팅 이메일·대기 신청 폼은 입력란이나 제출 버튼 바로 아래에 [EmailConsentNotice](../app/components/EmailConsentNotice.tsx)를 표시한다. `No spam. Unsubscribe anytime.` 문구와 `/policies/privacy` 링크를 함께 제공한다. 링크는 `target="_blank"`, `rel="noopener noreferrer"`로 연다.
- 고객지원 문의에는 [InquiryPrivacyNotice](../app/components/SupportFaqIntro.tsx)를 사용한다. 문의 처리 목적과 필요한 경우 작가에게 내용을 공유할 수 있음을 알리고 개인정보 처리방침을 연결한다. 구독·수신거부 문구는 표시하지 않는다. [문의 전달 기준](../docs/platform-analysis/INQUIRY_DELIVERY.md)을 참고한다.

## 판매자 표시·수신거부·검증

- [판매자 설정](../lib/config/business.ts)의 `BUSINESS`를 고객 화면과 이메일이 참조한다. 메일 5종의 상호·주소·지원 이메일은 [SellerIdentity](templates/components/SellerIdentity.tsx)로 공통화했다. 확인되지 않은 전화·신고번호는 추가하지 않는다.
- 템플릿 입력 타입과 호출자가 전달하는 `unsubscribeUrl`, `unsubscribeArtistUrl`, `unsubscribeAllUrl`을 유지한다. 공통 컴포넌트가 수신거부 URL을 생성하거나 덮어쓰지 않는다.
- 신상품 발송 API의 RFC 8058 헤더와 [HMAC 처리](../lib/unsubscribe.ts)는 기존 경로를 유지한다. 고객지원 문의는 마케팅 구독과 구분한다. 표시 구현만으로 법적 준수를 인증하지 않는다.
- 내부 `00_PipelineStatus.tsx`는 개발 안내다. SPF/DKIM/DMARC는 실제 서비스에서 확인할 항목으로 표시하고 판매자 예시는 공통 설정을 사용한다.
- 2026-11-06 검증: 가상 수신자·가짜 링크로 5종을 HTML 렌더링하여 상호·주소·지원 링크와 수신거부 URL 보존, 320/390/1280px의 15개 조합을 확인했다. 중지된 sender의 no-op도 확인했다. 외부 요청을 차단하고 실제 메일은 보내지 않았다.
- 전체 검사와 실행 자료 위치는 [개발 구현 기록](../docs/technical/integration-review.md#korean-seller-copy-implementation)에 기록한다. 실제 메일 클라이언트·도메인 인증·운영 배포·배달 성공은 별도다.

## 미리보기와 회귀 확인

- `npm run email`로 3004번 포트에서 [템플릿](templates/)을 확인한다. 포트가 사용 중이면 점유한 프로세스를 자동으로 종료하지 않는다.
- [현황판](templates/00_PipelineStatus.tsx)과 개발용 안내는 [템플릿 목록](pipeline-config.ts) 하나를 사용한다. 알림의 진입점과 코드 상태를 보여준다. 실제 배달률, 외부 예약이나 공급자 설정을 조회하지 않는다.
- [구독 폼](../app/components/NewsletterSignup.tsx)은 [뉴스레터 API](../app/api/newsletter/route.ts)가 성공을 확인한 경우에만 완료 문구를 표시한다. 계정과 주문 조회가 함께 사용하며 동의 상태를 이메일 주소가 포함된 로컬 키로 저장하지 않는다.
- [메일 회귀 검사](../tests/unit/email-pipeline.test.ts)는 외부 요청 없이 가상 URL로 HTML을 렌더링한다. 판매자 정보, 수신거부 링크, 할인 표시, 개발 안내 제거와 발송 중지를 확인한다. [예약 작업 검사](../tests/unit/environment-routes.test.ts)는 인증 실패와 발송 중지 응답을 구분한다. 두 검사는 `npm run test:unit`에 포함된다.
- 메일 템플릿과 신상품 미리보기는 [React Email의 공통 렌더러](https://react.email/docs/utilities/render)를 사용한다. 링크의 기준 주소는 [공개 사이트 설정](../lib/config/site.ts)에서 읽는다. 실제 발송에 필요한 서명 링크는 호출자가 제공한다.

### 신상품 메일을 바꿀 때

[작가 신상품 템플릿](templates/ArtistDropEmail.tsx)의 `ArtistDropEmail`은 API가 전달한 상품만 표시한다. 가격이나 사진이 빠진 경우 해당 영역을 생략한다. 기본 내보내기인 `ArtistDropPreview`의 샘플은 CLI 미리보기 전용이다. 실제 발송 경로에서는 이름으로 가져온 `ArtistDropEmail`을 사용한다.

2026-12-29에 가상 사이트 주소로 내보낸 HTML 6개(고객용 5종과 현황 화면)를 Chrome에서 320·390·1280px로 확인했다. 신상품 이미지의 고정 너비를 제거해 320px 화면에서 발생하던 524px 문서 너비를 해결했다. 실제 메일 클라이언트별 렌더링과 수신 여부는 별도로 확인해야 한다.

초기 이메일 자동화 설계는 `9136519`의 `emails/EMAIL_PIPELINE.md`에 보존돼 있다.
