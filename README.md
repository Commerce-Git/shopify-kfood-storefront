# Blank Seoul Storefront

한국에서 제조하고 한국에서 발송하는 상품을 판매하는 Shopify 헤드리스 스토어다. 이 저장소는 구매자의 탐색·결제 진입·계정·문의를 담당한다. 작가 등록·물류·정산·문의 처리는 [Admin](../blank-seoul-admin/)이 담당한다.

플랫폼 목표와 모듈 관계는 [공통 목차](docs/platform-analysis/README.md)와 [목표·확정 결정](docs/platform-analysis/PROJECT_DIRECTION.md)에서 관리한다. 화면이나 API를 변경할 때는 해당 기능의 원본과 [작업 지침](AGENTS.md)을 먼저 읽는다.

## 로컬 개발

1. Node.js 22.14와 npm으로 검증했다. 잠금 파일이 있는 이 디렉터리에서 `npm ci`를 실행한다.
2. [.env.example](.env.example)을 참고해 `.env.local`에 **개발용** 연결 정보를 설정한다. 기존 파일은 보존한다. Shopify·Supabase·Admin 조합은 [환경 분리 가이드](docs/environment-isolation.md)에서 확인한다.
3. `npm run dev`로 [스토어프런트](http://localhost:3001)를 연다. 로컬 문의까지 확인하려면 같은 환경의 Admin 서버를 3003번에서 실행한다.

| 명령 | 확인 범위 |
| --- | --- |
| `npm run typecheck` · `npm run lint` | TypeScript와 ESLint |
| `npm run test:unit` | 단위 테스트와 모의 API, 메일 HTML 렌더링 |
| `npm run test:purchase` | 3021번의 별도 개발 서버와 모의 연동으로 구매·계정 흐름 확인. Chrome이 기본 위치에 없으면 `BROWSER_EXECUTABLE` 지정 |
| `npm run test:purchase -- --catalog` | 가상 작가 1만 명으로 홈·검색·뒤로가기와 컬렉션·장바구니·리뷰 캐시를 검사. 다른 브라우저 검사와 순차 실행 |
| `npm run perf:artists` | [작가 탐색 부하 검사](docs/technical/cache-architecture.md#작가-조회-성능-검사). 로컬 서버 2대와 모의 작가 1만 명으로 단계별 측정 |
| `npm run perf:artists -- --test` | 로컬 서버 1대에서 실제 **TEST Supabase**를 읽어 5분 캐시 갱신과 디스크 지표 확인. 초당 최대 5건, 약 8분과 빌드 시간 소요 |
| `npm run test:purchase -- --preview` | 같은 3021번 서버로 오픈 알림 신청·계정 전환 확인. 구매 검사와 순차 실행 |
| `npm run email` | [메일 미리보기](http://localhost:3004). 발송 상태는 [메일 운영 문서](emails/EMAIL_PIPELINE.md) 확인 |
| `npm run build` · `npm start` | 현재 환경으로 Next.js 빌드 후 실행. 빌드 중 외부 데이터를 읽을 수 있음 |

`npm run prod`와 `npm run dev:prod`는 [.env.production.local을 읽는 개발 서버](scripts/dev-prod.js)를 3000번에 실행한다. 실제 서비스에 요청을 보낼 수 있어 일반 개발과 회귀 검사에는 사용하지 않는다. 이 명령으로 배포가 이루어지지는 않는다.

## 작업별 출발점

| 업무 | 원본과 주요 코드 |
| --- | --- |
| 상품·작가 탐색, 배송 국가, 캐시 | [캐시와 조회 기준](docs/technical/cache-architecture.md) · [Shopify 연동](docs/business/shopify-boundaries.md) · [작가 목록](lib/artist-directory.ts) |
| 장바구니·결제·주문·취소 | [구매와 계정 검증](docs/technical/integration-review.md) · [장바구니](lib/cart/) · [주문](lib/orders/) |
| 회원·저장 상품·팔로우 | [Supabase 사용 경계](lib/supabase/README.md) · [인증](app/components/AuthProvider.tsx) |
| 고객 문의 | [문의 전달 원본](docs/platform-analysis/INQUIRY_DELIVERY.md) · [중계 API](app/api/inquiries/) |
| 리뷰·쿠폰·메일 | [운영 점검표](OPERATIONS.md) · [발송 경로](emails/EMAIL_PIPELINE.md) |
| 공통 계약·배포 확인 | [인터페이스 계약 위치](docs/technical/interface-contract.md) · [운영 확인 항목](docs/platform-analysis/OPERATIONS.md) |
| 이전 조사·시안 | [보관 자료](docs/_archive/README.md) · [개발 참고 도구](scratch/README.md) |

DB 변경, Git push와 배포는 운영자가 직접 진행한다. 로컬 검사 통과와 외부 환경 검증은 구분해 기록한다.
