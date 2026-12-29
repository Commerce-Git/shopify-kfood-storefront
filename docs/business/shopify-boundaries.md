# Storefront의 Shopify 연동 경계

2026-12-29 로컬 구현 기준. 버전은 [공통 상수](../../lib/shopify/version.ts)를 확인한다. 두 저장소에 걸친 계약은 [Admin의 인터페이스 원본](../../../blank-seoul-admin/doc/interface-contract.md), 버전 변경과 스토어별 설정 절차는 [Admin 연동 가이드](../../../blank-seoul-admin/doc/Shopify_API_2026_Guide.md)에서 관리한다.

## 어디서 무엇을 읽는가

| 경로 | 코드 | 확인할 조건 |
| --- | --- | --- |
| 공개 상품·컬렉션·옵션 | [Storefront 요청](../../lib/shopify/storefront.ts) · [쿼리](../../lib/shopify/queries.ts) · [조회 함수](../../lib/shopify/api.ts) | 도메인과 공개 Storefront 토큰이 같은 환경에 속하는지, 선택한 국가의 가격·판매 가능 여부가 반영되는지 |
| 배송 국가·판매 조건 | [마켓 목록](../../lib/markets/registry.ts) · [DB 가격 행](../../lib/cart/sale-rows.ts) · [가격 확인](../../lib/cart/market-prices.ts) | Supabase에 등록된 마켓·판매 조건과 Shopify 응답을 함께 확인. 조회 실패 시 임의의 가격이나 국가로 결제하지 않음 |
| 계정 주문·취소·고객 정보 | [서버용 Admin API](../../lib/shopify/admin.ts) · [주문 소유자 확인](../../lib/security/orderOwnership.ts) | 프론트엔드의 서버 코드에서도 Admin API를 사용한다. 접근 토큰·앱 비밀키와 고객 데이터의 범위를 확인 |
| 장바구니와 결제 진입 | [결제 응답 검사](../../lib/cart/checkout.ts) · [구매 검증](../technical/integration-review.md) | 현재 배송 국가·옵션 ID·수량·통화·단가와 Shopify 응답을 비교한다. [스토어프런트 쿠폰](../../OPERATIONS.md#reviews-and-coupons)은 중지 상태다. |

## 변경할 때 지킬 조건

- 공개 상품의 주소에는 handle을 쓰고 장바구니 상품 옵션에는 Shopify의 `gid://shopify/ProductVariant/…`를 사용한다. 상품 ID, SKU와 옵션 ID를 혼용하지 않는다.
- GraphQL 입력은 variables로 넘긴다. 쿼리 필드를 변경하면 응답 타입과 소비 화면, 테스트 fixture를 함께 확인한다. 오류, 미게시 상품, 빈 목록을 구분한다.
- Storefront API는 `NEXT_PUBLIC_SHOPIFY_STORE_DOMAIN`과 `NEXT_PUBLIC_SHOPIFY_STOREFRONT_TOKEN`을 사용한다. Admin API는 서버가 `SHOPIFY_CLIENT_ID`와 `SHOPIFY_CLIENT_SECRET`으로 인증한다. 토큰 캐시는 [서버 구현](../../lib/shopify/admin.ts)과 `shopify_token_cache`를 확인한다.
- 장바구니 생성 결과의 오류·경고와 변경된 판매 조건을 확인한 뒤 반환된 HTTPS `checkoutUrl`을 사용한다. 실패와 가격 변경 시 사용자가 장바구니를 다시 검토할 수 있어야 한다.
- 캐시 갱신, 상품 노출과 국가별 주소는 [조회·캐시 원본](../technical/cache-architecture.md)을 따른다. 외부 이미지 호스트 변경 시 [Next 설정](../../next.config.ts)을 확인한다.
- `NEXT_PUBLIC_STORE_LAUNCH_STATUS`는 구매 UI의 동작을 정한다. 실제 연결 대상은 [환경 설정](../environment-isolation.md)으로 확인한다.

## 회귀 확인

[개발 명령](../../README.md#로컬-개발)으로 정적 검사와 단위 테스트를 실행하고 구매 경로가 바뀌면 `npm run test:purchase`로 국가 변경, 옵션·가격·수량 변경, 결제 진입과 복귀를 확인한다. 실제 스토어 권한, 결제 완료와 주문 반영 여부는 별도 확인 대상이다.
