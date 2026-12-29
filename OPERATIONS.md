# 스토어프런트 운영 점검표

2026-12-29 로컬 소스 기준이다. 실제 배포·원격 설정은 [환경 분리](docs/environment-isolation.md)와 [플랫폼 운영 확인 항목](docs/platform-analysis/OPERATIONS.md)에서 구분해 확인한다.

## 먼저 확인할 항목

- **장바구니·결제** · [판매 상태](lib/constants.ts), 배송 국가, 선택한 옵션의 판매 가능 수량과 가격을 함께 점검한다. [결제 처리](lib/cart/checkout.ts)와 [구매 검증 기준](docs/technical/integration-review.md)을 따른다.
- **작가·상품 누락** · [작가 목록](lib/artist-directory.ts) 조회 오류, [공개 작가 식별](lib/artists.ts), [국가별 상품 조회](lib/shopify/artist-products.ts)를 따로 확인한다. 조회 장애를 상품 수 0으로 해석하지 않는다. 캐시 갱신 기준은 [조회 원본](docs/technical/cache-architecture.md)을 따른다.
- **주문·배송·취소** · [주문 API](app/api/orders/route.ts)와 [운송장 조회](app/api/track-order/route.ts)는 로그인한 구매자 기준으로 확인한다. [취소 요청](app/api/cancel-order/route.ts)은 요청 접수, 환불 및 최종 취소 결과를 구분한다. 처리 결과가 불명확할 때 같은 요청을 바로 반복하지 않는다.
- **고객 문의** · [중계 코드](app/api/inquiries/proxyHelper.ts)의 Admin 연결 주소와 대상 환경을 확인한다. 문의 답변·첨부·실시간 알림은 [문의 전달 문서](docs/platform-analysis/INQUIRY_DELIVERY.md)를 따른다.

## 메일과 예약 작업

[vercel.json](vercel.json)의 `crons`는 비어 있다. 외부 스케줄러 등록 여부는 별도 확인 대상이다. [리뷰 요청](app/api/cron/send-review-request/route.ts)과 [쿠폰 만료 안내](app/api/cron/coupon-reminder/route.ts)는 [공통 검사](app/api/cron/marketing.ts)를 거친다. 운영에서 인증을 통과해도 발송 중지 상태면 `skipped: true`로 끝나며 Shopify와 DB를 조회하지 않는다.

신상품 알림과 문의 답변은 별도 경로다. 메일이 보이지 않을 때는 [발송 여부와 미리보기 구분](emails/EMAIL_PIPELINE.md)을 먼저 확인한다. 미리보기, 로그인, 문의 접수를 마케팅 구독으로 간주하지 않는다.

<a id="reviews-and-coupons"></a>

## 리뷰·쿠폰

**리뷰는 보상 없이 받는다.** [공통 설정](lib/coupon-config.ts)의 `COUPONS_ENABLED = false`는 판매 상태 및 메일 발송 설정과 독립적이다. 변경하려면 스토어프런트를 다시 빌드해 배포해야 한다.

현재 상품 상세는 승인된 스토어 후기를 공통으로 표시한다. 상품별 작성 자격, 작가와 본사의 권한, 평점 계산 방식은 [상품 리뷰 운영 검토안](docs/review/PRODUCT_REVIEWS.md)에서 논의 중이다.

- [리뷰 폼](app/review/page.tsx)에서 유효한 링크로 별점과 후기를 받는다. [리뷰 API](app/api/review/route.ts)는 별점이 없는 행만 한 번 갱신한다. 재방문과 중복 제출은 완료로 표시한다. 새 링크의 유효기간은 60일이며 이미 발급한 링크는 저장된 만료일을 따른다. 공개 조회는 승인된 후기만 반환한다.
- 계정과 장바구니에서 쿠폰을 표시하거나 조회하지 않는다. [쿠폰 API](app/api/my-coupons/route.ts)를 직접 호출하면 인증·이메일 확인 후 빈 목록을 반환한다. 결제 요청에 쿠폰 코드를 보내지 않는다. 리뷰 보상 발급, 취소 후 재발급, 만료 안내도 중지한다.
- 기존 DB 쿠폰 값과 Shopify 할인 코드는 유지한다. 이 설정으로 Shopify 결제창의 할인 입력란이나 기존 코드의 사용 가능 여부가 바뀌지는 않는다. 과거에 안내한 혜택과 신청 문의는 실제 발급 조건을 확인해 대응한다.

**재개 전 확인** · [기존 할인 조회](lib/shopify/review-discount.ts)는 조회 실패를 미사용으로 처리할 수 있고, 이전 발급분에도 현재 할인 문구를 사용한다. 조회 불가 상태와 발급 당시 조건을 구분하고, 발급·재시도·취소·재발급·만료 및 Shopify 실제 적용 금액을 개발 환경에서 검증한다. [리뷰 회귀 검사](tests/unit/account-orders.test.ts)와 [메일 점검](emails/EMAIL_PIPELINE.md)을 함께 확인한다.

## 검증과 기록

실행 명령은 [개발 안내](README.md#로컬-개발)를 따른다. 실패한 요청은 환경, 경로, 시각, 응답 상태, 재현 조건을 남긴다. 고객 이메일, 인증 링크, 서명, 쿠폰 코드와 요청 본문은 공유 기록에서 제외한다. 원격 주문·결제·메일 결과는 모의 테스트 결과와 분리한다.
