# 스토어프런트의 Supabase 사용 경계

로그인, 계정별 저장 목록, 마켓·상품 판매 조건, 작가 공개 정보, 주문 보조 데이터와 리뷰를 다룬다. 공통 스키마와 업무별 책임은 [데이터 흐름](../../docs/platform-analysis/DATA_AND_FLOWS.md)과 [인터페이스 계약](../../docs/technical/interface-contract.md)을 확인한다.

## 클라이언트 선택

| 실행 위치 | 파일 | 용도 |
| --- | --- | --- |
| 브라우저 | [client.ts](client.ts) | 로그인과 사용자 권한이 적용되는 테이블 접근. [인증 화면 상태](../../app/components/AuthProvider.tsx)는 이메일 링크와 Google 로그인을 사용한다. |
| 요청별 서버 처리 | [server.ts](server.ts) | 쿠키에 연결된 사용자 확인. [주문](../../app/api/orders/route.ts)과 [배송 조회](../../app/api/track-order/route.ts)는 인증 계정 기준으로 처리한다. |
| 세션 갱신 | [middleware.ts](middleware.ts) | [proxy.ts](../../proxy.ts)가 요청과 응답의 쿠키를 연결한다. |
| 서버 전용 처리 | [admin.ts](admin.ts) | 서비스 역할 키를 쓰는 클라이언트. 호출자가 권한과 반환 필드를 제한한다. 클라이언트 컴포넌트에서 가져오지 않는다. |

## 기능별 확인 위치

- [찜](../wishlist.ts)과 [팔로우](../followed-artists.ts)는 브라우저에서도 사용자별 테이블을 읽거나 쓴다. 로그인·로그아웃·계정 전환 시 [로컬 저장소 정리](../security/account-storage.ts)를 확인한다.
- [작가 목록](../artist-directory.ts)은 공개 이름과 이미지 필드만 조회한다. [작가 식별](../artists.ts)과 Shopify 판매자별 상품 연결은 별도 단계다.
- [판매 국가](../markets/registry.ts)와 [마켓별 상품 가격](../cart/sale-rows.ts)은 결제 진입에 영향을 준다. 장애 시 임의의 국가나 가격을 선택하지 않는다.
- [주문 정보 보완](../orders/enrichment.ts), [취소 요청](../../app/api/cancel-order/route.ts), [리뷰](../../app/api/review/route.ts)는 서버에서 처리한다. 문의는 [Admin 중계 경로](../../app/api/inquiries/proxyHelper.ts)를 이용한다.
- Shopify Admin 토큰 캐시는 [서버 API 클라이언트](../shopify/admin.ts)에서 관리한다. 키, 토큰과 고객 이메일을 로그나 예제에 복사하지 않는다.

테이블명과 타입은 로컬 코드가 기대하는 형태다. 실제 DB의 컬럼, 정책 및 이관 상태는 [해당 환경](../../docs/environment-isolation.md)에서 별도로 확인한다. SQL 파일의 존재만으로 적용 여부를 판정할 수 없다.
