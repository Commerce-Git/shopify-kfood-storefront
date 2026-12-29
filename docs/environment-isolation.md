# 마켓토리 개발·운영 환경과 배포

**어드민과 헤드리스 홈페이지 모두 `dev`에서 검증한 코드를 `main`에 반영한다.**
상품 등록·승인, 국가별 가격 계산, 주문 처리, 물류 검수에 쓰는 화면·업무 규칙·DB 구조를 두 환경에서 같게 유지한다.
상품·고객·주문 데이터는 환경별로 분리한다. 각 환경에서 [상품 정보와 판매 수량](../../blank-seoul-admin/doc/inventory_operation_policy.md)은 Supabase를 기준으로 관리하고 주문·결제 원본은 Shopify에 보존한다.

## 환경별 연결

| 구분 | 개발 | 운영 |
| --- | --- | --- |
| Git 브랜치와 Vercel 배포 | `dev` → Preview | `main` → Production |
| 자체 어드민(본사·작가·물류) | [개발 어드민][admin-preview] | [운영 어드민][admin-live] |
| Supabase 프로젝트 | 테스트 DB `zijvqethklunvydtqmak` | 운영 DB `feezosccyvecmrhqrkgl` |
| Shopify 관리자 | `blank-seoul-dev.myshopify.com` | `tv7r0x-zn.myshopify.com` |
| 구매자용 헤드리스 홈페이지 | [개발 홈페이지][front-preview] | [blankseoul.com](https://blankseoul.com) |

[admin-preview]: https://blank-seoul-admin-git-dev-thec9rqwer-4072s-projects.vercel.app
[admin-live]: https://blank-seoul-admin.vercel.app
[front-preview]: https://blank-seoul-storefront-git-dev-thec9rqwer-4072s-projects.vercel.app

작가가 개발 어드민에 등록한 상품은 테스트 DB에 저장된다. 검토와 승인을 거쳐 개발 Shopify에 공개하면 개발 홈페이지에서 확인할 수 있다.
**코드를 배포해도 이 상품과 승인 기록은 운영으로 옮겨지지 않는다.**

<a id="environment-management"></a>

## 환경변수 관리

**평소에는 각 프로젝트의 `.env.local`만 관리한다.** 실제 상품을 비교할 때만 같은 프로젝트의 `.env.live.local`을 사용한다. 배포 값은 각 Vercel 프로젝트에서 별도로 관리한다. 로컬 파일과 Vercel 사이에 자동 복사나 동기화는 없다.

Vercel의 Development 설정에는 로컬 실행에 필요한 값이 일부만 있다. [`vercel env pull`](https://vercel.com/docs/cli/env)로 기존 `.env.local`을 덮어쓰지 않는다. [홈페이지의 판매 상태와 주소](#storefront-vercel-audit), [어드민의 팀 공유 변수와 운영 DB 연동](#admin-vercel-audit)을 함께 확인한다.

| 작업 | 설정 | 홈페이지 | 어드민 | 데이터 |
| --- | --- | --- | --- | --- |
| `npm run dev` | `.env.local` | 3001 | 3003 | TEST DB · 개발 Shopify |
| 로컬 `npm run build` → `npm start` | `.env.local` | 3001 | 3003 | TEST DB · 개발 Shopify |
| `npm run prod` 또는 `npm run dev:prod` | `.env.live.local` | 3000 | 3002 | 운영 DB · 운영 Shopify |
| 개발 배포 | Vercel Preview | [개발 홈페이지][front-preview] | [개발 어드민][admin-preview] | TEST DB · 개발 Shopify |
| 운영 배포 | Vercel Production | [운영 홈페이지](https://blankseoul.com) | [운영 어드민][admin-live] | 운영 DB · 운영 Shopify |

### 준비와 변경

1. 새 작업 환경은 [연결값](#연결값)을 기준으로 테스트 설정부터 준비한다. 두 앱에 같은 환경의 Supabase URL·공개 키·서버 키, Shopify 앱 자격증명과 `REVALIDATE_SECRET`이 필요하다. DB 주소와 Shopify 스토어는 [환경별 연결](#환경별-연결)의 한 열에서 고른다. 키 본문은 Git·문서·로그에 남기지 않는다.
2. 홈페이지는 `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_ADMIN_API_URL`, `NEXT_PUBLIC_SHOPIFY_STORE_DOMAIN`, `NEXT_PUBLIC_SHOPIFY_STOREFRONT_TOKEN`을 확인한다. 운영 확인용 사이트 주소는 `https://blankseoul.com`이고 문의 API는 로컬 어드민 3002번을 가리킨다.
3. 어드민은 `NEXT_PUBLIC_BASE_URL`, `STOREFRONT_LOCAL_ORIGIN`, `STOREFRONT_URL`, `SHOPIFY_STORE_URL`, [`SHOPIFY_PUBLICATION_IDS`](#admin-상품-공개-채널--2026-10-03)를 확인한다. `NEXT_PUBLIC_APP_ENV`는 테스트 `development`, 운영 `production`이다. 테스트는 팝빌 테스트 모드와 우체국 DEV 접수를 사용한다. [배송 조회 설정](../../blank-seoul-admin/doc/EMS_API/EMS_API_GUIDE.md#kpacket-tracking)은 어드민에만 둔다.
4. 예전 환경에 `.env.production.local`이 남아 있으면 내용을 확인해 `.env.live.local`로 옮긴다. 새 파일이 이미 있으면 덮어쓰지 않는다. [Next.js가 자동으로 읽는 파일](https://nextjs.org/docs/app/guides/environment-variables#environment-variable-load-order) 중 `.env.local` 외에 `.env`, `.env.development`, `.env.production`, 그 두 환경의 `.local` 파일이 남으면 실행기가 중단된다. 운영 파일이 없어도 테스트 개발과 빌드는 가능하다.
5. 환경 설정을 바꾸려면 실행 중인 서버를 종료하고 파일을 변경한 뒤 다시 시작한다. 공개 변수는 빌드에 포함되므로 변경 후 `npm run build`를 다시 실행한다. `npm start`는 로컬 테스트 빌드에서 기록한 ID와 현재 빌드 ID가 일치할 때만 시작한다.

### 배포 전 확인

[홈페이지 실행기](../scripts/run-next.mjs)와 [어드민 실행기](../../blank-seoul-admin/scripts/run-next.mjs)의 첫 줄에서 **TEST / PROD**를 확인한다. 필수값 누락, DB·스토어 불일치, 셸의 상충하는 연결값은 Next.js를 시작하기 전에 거절한다. 주소와 키 형식을 검사하며 실제 서비스의 인증 성공이나 키 소유권까지 보장하지 않는다.

로컬 셸에 `VERCEL=1`이 남아 있으면 해제한 뒤 다시 실행한다. Vercel 빌드는 로컬 설정 파일 없이 주입된 변수를 사용한다. 어드민의 상품 링크와 캐시 갱신 주소는 같은 환경의 로컬 홈페이지 또는 해당 배포 주소를 사용한다. 개발은 `dev` Preview, 운영은 `https://blankseoul.com`이다.

- `npm run dev`와 `npm run prod`는 모두 **현재 로컬 코드**로 개발 서버를 실행한다. `prod`는 운영 DB와 Shopify를 연결하며 커밋 전 수정도 반영한다. Next.js가 `Environments: .env.local`을 표시할 수 있다. 운영 파일에 없는 테스트 전용 변수는 시작할 때 빈 값으로 막는다.
- **운영 연결은 읽기 전용이 아니다.** 주문·취소·정산·출고·발송 테스트는 모의 환경이나 테스트 대상으로 수행한다. 개발 환경에서도 메일 등 일부 외부 요청이 발생할 수 있다.
- 어드민에서 `BYPASS_AUTH=true`를 사용하는 경우 로컬 테스트 개발 서버에서만 허용한다. 실제 로그인 시험은 `false`로 한다. 로컬 빌드와 시작은 인증 우회를 끄며 운영 파일에 `true`가 있으면 시작을 거절한다.
- 한 저장소의 개발 서버 두 개는 Next.js 출력 경로를 공유한다. 서버를 종료하고 환경을 바꾼다. 브라우저에서 같은 호스트의 [쿠키는 포트로 구분되지 않으므로](https://www.rfc-editor.org/rfc/rfc6265#section-8.5) 테스트와 운영 확인에는 별도 프로필을 권장한다.

| 기능 | `npm run dev` | `npm run prod` |
| --- | --- | --- |
| [홈페이지 문의 접수](../app/api/inquiries/proxyHelper.ts) | 로컬 어드민 3003 | 로컬 어드민 3002 |
| [어드민에서 상품 열기](../../blank-seoul-admin/lib/config/publicPlatform.ts) | 로컬 홈페이지 3001 | 로컬 홈페이지 3000 |
| [어드민에서 상품 캐시 갱신](../../blank-seoul-admin/lib/shopify/revalidate.ts) | 로컬 홈페이지 3001 | **배포된 운영 홈페이지** |

문의 프록시는 개발 모드에서만 로컬 HTTP 주소를 허용한다. 로컬 `npm start`에서 로컬 HTTP 어드민으로 보내는 문의는 503으로 거절된다. 두 앱의 빌드와 문의 연동을 함께 검증하려면 고정 HTTPS 주소를 사용하는 Vercel Preview를 이용한다.

<a id="storefront-vercel-audit"></a>

### 홈페이지 Vercel 대조 · 2026-12-29

홈페이지 Vercel 프로젝트에서 `NEXT_PUBLIC_CRISP_WEBSITE_ID`와 `NEXT_PUBLIC_CANCEL_WINDOW_HOURS`를 삭제했다. 현재 로컬 코드와 두 배포의 커밋 `9835fbce7`에서 실행 코드 참조가 없었다. 주문 취소 가능 시간은 [정책 API](../app/api/cancellation-policy/route.ts)에서 읽는다.

**삭제 후 등록 건수는 27건에서 25건으로 줄었다.** 한 항목이 여러 환경에 적용될 수 있다. [브랜치별 우선순위](https://vercel.com/docs/environment-variables#preview-environment-variables)를 반영한 결과는 아래와 같다. Vercel Development와 홈페이지에 연결된 팀 공유 변수는 각각 0건이다.

| 로컬 파일과 비교한 대상 | 로컬 항목 | Vercel 적용 항목 | 값 일치 | 값 차이 | Secret 값 확인 불가 | 로컬 빈 값·원격 미등록 | 원격 전용 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `.env.local` ↔ Preview (`dev`) | 15 | 15 | 7 | 3 | 4 | 1 | 1 |
| `.env.live.local` ↔ Production (`main`) | 15 | 14 | 7 | 2 | 5 | 1 | 0 |

**확인한 연결**

- 각 환경에서 Supabase URL·공개 키·서버 키, Shopify 스토어 도메인·Storefront 토큰, `REVALIDATE_SECRET`이 대응하는 로컬 파일과 일치했다. 이 여섯 값은 테스트와 운영 사이에서 모두 분리돼 있다. 어드민의 해당 환경과도 DB 주소·스토어 도메인·캐시 갱신 키가 일치했다.
- `NEXT_PUBLIC_ADMIN_API_URL`은 로컬 3003·3002와 배포된 어드민 HTTPS 주소로 구분된다. `NEXT_PUBLIC_SITE_URL`은 로컬 개발에서 3001, Preview에서 고정 HTTPS 주소를 사용하고 운영은 양쪽 모두 `https://blankseoul.com`이다. 배포된 두 앱의 상호 참조 주소와 도메인이 맞았다. `ADMIN_API_PROTECTION_BYPASS`는 홈페이지의 `dev` Preview에만 등록돼 있다. 보호 키의 실제 인증은 시험하지 않았다.
- `UNSUBSCRIBE_SECRET`은 Preview와 로컬 개발 값이 같았다. Production의 이 키와 양쪽의 `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET`, `RESEND_API_KEY`, `CRON_SECRET`은 [Vercel Secret](https://vercel.com/docs/environment-variables/sensitive-environment-variables)으로 등록돼 원문 일치 여부를 확인할 수 없다. 반면 Supabase 서버 키와 캐시 갱신 키는 권한이 있으면 읽을 수 있는 Config다. 다음 키 교체 시 Secret 전환을 검토한다.

**유지하기로 한 차이와 후속 확인**

1. **판매 상태** · [`NEXT_PUBLIC_STORE_LAUNCH_STATUS`](../lib/constants.ts)는 두 로컬 파일에서 `live`로 유지해 구매 버튼을 표시한다. Vercel Preview와 Production은 모두 `preview`로 오픈 대기 화면을 유지한다. `npm run prod`에서는 [운영 Shopify 결제](../app/cart/_hooks/useCartCheckout.ts)로 진입할 수 있으므로 구매 시험은 테스트 환경에서 진행한다.
2. **예약 작업 인증** · 로컬의 `CRON_SECRET`은 환경별로 다르고 홈페이지 Vercel은 한 항목을 Preview와 Production에 함께 사용한다. 두 앱의 인증 설정을 유지했다. 홈페이지 Vercel에 예약이 없으며, 확인한 cron-job.org 계정에서 활성화된 작업 2개는 모두 운영 어드민을 호출한다. 키를 분리할 때는 [예약 작업](../app/api/cron/marketing.ts)과 [작가 신상품 알림](../app/api/artists/broadcast/route.ts)의 다른 호출자도 확인한다.
3. **메일 이벤트 수신** · `RESEND_WEBHOOK_SECRET`은 두 로컬 파일에서 비어 있고 Vercel 양쪽에도 없다. 현재 [웹훅 처리기](../app/api/webhooks/resend/route.ts)는 이때 503을 반환한다. 로컬의 [발송 전용 키](https://resend.com/docs/api-reference/errors)로는 웹훅 등록 내역을 조회할 수 없었다. 반송·스팸 신고 처리를 도입할 때 해당 엔드포인트의 [Resend 서명 키](https://resend.com/docs/dashboard/webhooks/verify-webhooks-requests)를 확인한다.

**검증 결과** · 나머지 25건(Config 20건, Secret 5건)의 조회 가능한 정보가 삭제 전후 동일했다. 홈페이지 변수 삭제 시 두 프로젝트의 로컬 환경 파일 4개와 어드민 Vercel 설정은 변경하지 않았다. 홈페이지 단위 테스트 177개와 어드민 환경 분리 테스트 7개가 통과했다.

홈페이지 `dev`와 `main` 모두 기존 배포 ID와 READY 상태를 유지했다. [Vercel 설정 변경은 다음 배포부터 적용된다](https://vercel.com/docs/environment-variables). 별도 배포나 DB 변경, 결제, 외부 발송은 수행하지 않았다.

<a id="admin-vercel-audit"></a>

### 어드민 Vercel 공유 변수 정리 · 2026-12-29

어드민의 Vercel Development에 운영 DB 접속 정보와 Shopify 주소가 들어오던 경로를 제거했다. [팀 공유 변수 8개를 어드민에서 연결 해제](https://vercel.com/docs/environment-variables/shared-environment-variables)하고 팀 원본 8개를 보존했다. 아래 수치는 공유 연결을 해제한 직후의 기록이다. 이후 [문의 실시간 설정 2건](#inquiry-kakao-settings)을 추가로 삭제했다.

| 어드민 설정 | 해제 전 | 해제 후 | 확인한 내용 |
| --- | ---: | ---: | --- |
| 팀 공유 변수 연결 | 8 | 0 | 팀 원본은 어느 프로젝트에도 연결되지 않음 |
| Vercel Development | 13 | 5 | Supabase·Shopify·구형 관리자 로그인 변수 없음 |
| Preview (`dev`) | 48 | 46 | 테스트 DB와 개발 Shopify 유지 |
| Production (`main`) | 60 | 58 | 운영 DB와 운영 Shopify 유지 |

Preview와 Production에서는 프로젝트에 직접 등록된 값이 팀 공유 값보다 우선한다. 그래서 두 배포 환경에서 빠진 항목은 과거 로그인에 쓰던 `ADMIN_USERNAME`과 `ADMIN_PASSWORD`뿐이다. 현재 [본사 관리자 인증](../../blank-seoul-admin/proxy.ts)은 Supabase 세션과 [관리자 권한](../../blank-seoul-admin/lib/security/roles.ts)을 확인한다.

- **DB와 Shopify** · `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SHOPIFY_STORE_URL`, `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET`은 각 배포 환경의 프로젝트 설정에서 관리한다. 해제 전후 6개씩을 어드민의 `.env.local`과 `.env.live.local`에 각각 대조해 12개 모두 일치했다.
- **운영 Supabase 연동** · `STORAGE_*`와 `NEXT_PUBLIC_STORAGE_*` 15건은 [Vercel Marketplace](https://vercel.com/docs/marketplace-storage)가 관리한다. 운영 DB 연결을 유지했고 15건 모두 같은 연동에 속하는지 확인했다. 로컬 파일에 복사할 필요가 없다.
- **당시 유지한 설정** · 이전 어드민 배포본 `999011748`이 사용하던 [17TRACK 설정](#track17-retirement), 카카오 알림톡 설정과 예약 작업 인증키를 유지했다.

**검증 결과** · 어드민 85건과 홈페이지 25건의 조회 가능한 설정, 로컬 환경 파일 4개, 두 앱의 배포 4건은 변경되지 않았다. 인증·환경 분리·Shopify·알림 관련 어드민 테스트 78개가 통과했다. Git push, 재배포, DB 변경, 키 교체는 진행하지 않았다.

<a id="inquiry-kakao-settings"></a>

### 문의 알림과 카카오 로그인 설정 · 2026-12-30

어드민에서 사용하지 않는 `INQUIRY_REALTIME_ENABLED`를 삭제했다. 로컬 `.env.local`은 59건에서 58건, `.env.live.local`은 54건에서 53건으로 줄었다. 각 파일에서 해당 한 줄만 제거하고 파일 권한을 유지했다.

**문의 설정 삭제 직후 어드민 Vercel 직접 등록은 85건에서 83건으로 줄었다.** Preview와 Production에서 각각 한 건을 삭제했다. 이후 [17TRACK 설정을 정리한 결과](#track17-retirement)도 함께 확인한다.

배포 전에는 작업 코드와 당시 배포본(홈페이지 `9835fbce7`, 어드민 `999011748`)에서 Vercel 등록 이름을 대조했다. 홈페이지 25건 모두, 어드민 83건 중 59건은 양쪽 버전에서 참조했다. 어드민의 나머지는 운영 Supabase 연동 15건, 이전 배포본에서만 쓰던 17TRACK 2건, 카카오 로그인 설정 7건이다.

**[배포 후 확인](platform-analysis/VALIDATION.md#preview-verification-20261230)** · 두 프로젝트의 Vercel 설정에서 `INQUIRY_REALTIME_ENABLED`가 빠진 상태로 [실시간 문의](platform-analysis/INQUIRY_DELIVERY.md#preview-chat-20261230)를 시험했다.

| 어드민 항목 | 실제 동작 | 관리 방법 |
| --- | --- | --- |
| `INQUIRY_REALTIME_ENABLED` | 12월 17일 어드민 변경(`88f843ad`) 이후 [문의 실시간 연결](platform-analysis/INQUIRY_DELIVERY.md#inquiry-realtime)은 이 값을 읽지 않는다. | 로컬·Vercel에서 삭제했다. 새 환경에도 등록할 필요가 없다. |
| `INQUIRY_EMAIL_ENABLED` | [고객 답변 이메일 발송](../../blank-seoul-admin/app/api/cron/send-inquiry-emails/route.ts)을 제어한다. 로컬 두 환경과 Vercel Preview·Production 모두 `false`다. | 유지한다. 문의창 갱신과 무관하며, 발송을 끈 상태에서도 답변이 대기열에 쌓일 수 있다. |
| `KAKAO_APP_ID`, `KAKAO_REST_API_KEY`, `KAKAO_CLIENT_SECRET`, `NEXT_PUBLIC_KAKAO_JAVASCRIPT_KEY` | [작가 로그인](../../blank-seoul-admin/app/artist/page.tsx)은 [Supabase의 Kakao 설정](https://supabase.com/docs/guides/auth/social-sign-in/auth-kakao)을 사용한다. 앱에서 네 이름을 직접 참조하지 않는다. | 기존 등록은 보존한다. [Vercel Secret](https://vercel.com/docs/environment-variables/sensitive-environment-variables)을 해제하거나 복사하지 않는다. 카카오 알림톡은 별도 설정이다. |

**삭제 후 확인** · 어드민 83건과 홈페이지 25건의 조회 가능한 설정이 삭제 전과 일치했다. Secret 원문은 비교하지 않았다. 홈페이지 단위 테스트 177개와 어드민 문의·인증·환경 관련 테스트 112개가 통과했다. 실시간 수신, 연결 실패 시 정기 조회 복구, 이메일 발송 제어는 모의 환경에서 검증했다. 두 앱의 기존 배포 4건은 ID와 READY 상태, 각 사이트의 첫 HTTP 응답 코드가 유지됐다. 재배포는 하지 않았으며 [삭제한 설정은 다음 배포부터 반영된다](https://vercel.com/docs/environment-variables).

**카카오 로그인 확인 범위** · 12월 29일 개발·운영 Supabase 모두 카카오 로그인 요청에 카카오 인증 주소로 302 응답을 보냈다. 각 응답의 앱 식별자는 해당 로컬 REST API 키와 일치했고, 인증 후 돌아갈 주소는 해당 Supabase 프로젝트였다. 카카오에 로그인하거나 [작가 페이지 복귀](../../blank-seoul-admin/app/api/auth/callback/route.ts)까지 실제 계정으로 검증하지 않았다.

<a id="track17-retirement"></a>

### 17TRACK 연동 종료와 Vercel 환경변수 삭제 · 2026-12-30

어드민 Vercel에서 `TRACK17_API_KEY`와 `TRACK17_WEBHOOK_SECRET`을 삭제했다. 각 항목이 Preview와 Production에 함께 적용되던 설정이다. 두 앱의 실행 코드와 로컬 환경 파일 4개에는 두 변수가 없다.

| Vercel 설정 | 삭제 전 | 삭제 후 |
| --- | ---: | ---: |
| 어드민 전체 등록 | 83 | 81 |
| 어드민 Development | 5 | 5 |
| 어드민 일반 Preview | 43 | 41 |
| 어드민 `dev` Preview | 45 | 43 |
| 어드민 Production | 57 | 55 |
| 홈페이지 전체 등록 | 25 | 25 |

- **삭제 후 대조** · 두 프로젝트를 다시 조회해 17TRACK 등록이 0건임을 확인했다. [우체국](../../blank-seoul-admin/doc/EMS_API/EMS_API_GUIDE.md#kpacket-tracking) 설정 10건을 포함해 나머지 등록의 ID·이름·유형·적용 범위·수정 시각이 일치했다. 비밀값 원문은 비교하지 않았다.
- **배포 반영** · 삭제 직후에는 기존 배포가 유지됐다. 이후 사용자가 푸시한 [어드민과 홈페이지의 새 배포 4건](platform-analysis/VALIDATION.md#release-access-20261230)에서 17TRACK 변수 이름이 모두 사라진 것을 확인했다.
- **삭제 전 시험** · 두 변수를 제외한 환경에서 어드민 단위 시험 34건, 홈페이지 단위 시험 44건과 [구매자 소포 화면 시험](../tests/browser/parcel-tracking.mjs) 3건이 통과했다. 모의 송장으로 계정·주문 조회의 우체국 링크를 확인했다. 표시 과정에서 브라우저가 배송사에 직접 요청하지 않았다.
- **공급자 설정** · 01:19 KST 기준 직전 1시간의 어드민 Vercel 요청 로그에서 17TRACK 경로 호출은 관측되지 않았다. 17TRACK 계정의 웹훅과 키는 변경하지 않았다. 예전 연동 코드를 다시 빌드하려면 자격 증명을 별도로 준비해야 한다.

<a id="track17-shared-access"></a>

#### 17TRACK 시험용 URL 정리와 어드민 접근 키 분리

2026-12-30에 어드민 `dev`의 옛 웹훅 경로를 담은 로컬 시험 파일을 삭제했다. 이 주소에 포함된 [Vercel 자동화 접근 키](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation)를 홈페이지 문의와 팝빌 TEST에서도 사용하고 있었다. [17TRACK 계정 설정](../../blank-seoul-admin/doc/EMS_API/EMS_API_GUIDE.md#track17-provider-retirement)을 변경해도 Vercel 키는 유효하다. 아래 이름은 용도를 구별하는 표식이다. 각 키의 권한은 어드민 프로젝트 전체에 적용된다.

| 연결 | 적용 상태와 확인 범위 |
| --- | --- |
| 홈페이지 → 어드민 문의 | 홈페이지 `dev` Preview 전용 `ADMIN_API_PROTECTION_BYPASS`가 `storefront-inquiries-dev`와 일치한다. 01:33 KST 설정 후 01:53에 생성된 배포에서 [문의와 답변 수신](platform-analysis/INQUIRY_DELIVERY.md#preview-key-rotation-20261230)을 확인했다. 역방향 캐시 갱신용 `STOREFRONT_API_PROTECTION_BYPASS`는 별도 홈페이지 키를 유지한다. |
| 팝빌 TEST → 어드민 | [전자세금계산서 TEST 회원 URL](../../blank-seoul-admin/doc/notifications/TAX_INVOICE_REVERSE_ISSUANCE_GUIDE.md#popbill-test-access-20261230)과 로컬 비공개 파일에 `popbill-test-webhook-v2`를 적용했다. 콘솔을 다시 열어 URL과 기존 앱 인증키의 일치를 확인했다. |
| 어드민 기본 키 | 02:09 KST에 `admin-automation-default`로 교체했다. 문의·팝빌 TEST 전용 키와 서로 다르다. |
| 기존 공유 키 | `popbill-test-webhook`을 폐기했다. 02:11 KST에 이전 키로는 어드민 Preview의 로그인과 문의 경로 모두 Vercel 인증 화면으로 이동했다. 새 기본 키로 로그인 페이지는 200이었다. |

**교체 전후 시험** · 새 키를 주입한 [로컬 문의 프록시](../app/api/inquiries/proxyHelper.ts)와 기존 홈페이지 `dev` 배포가 같은 TEST 문의와 추가 답변을 각각 200으로 읽었다. 시험 대화·메시지·구독·메일 대기열 잔여 건수는 모두 0이었다. 두 앱의 로컬 TEST 빌드에서 옛 경로와 클라이언트가 사라진 것을 확인했다. 옛 웹훅 경로에 대한 어드민 Preview·Production의 GET 401은 [공통 관리자 인증](../../blank-seoul-admin/proxy.ts) 응답이었다.

**외부 등록 확인** · Supabase TEST·운영의 Edge Functions와 시크릿 목록, 두 GitHub 저장소 및 각 환경의 Actions 시크릿·변수 이름, 저장소 웹훅 주소에 17TRACK 관련 항목이 없었다. 비밀값 자체를 비교한 결과는 아니다. 운영 DB의 구 배송 대기열은 모든 상태가 0건이었다. 해당 테이블은 [소포 전환 절차](../../blank-seoul-admin/doc/logistics/ARTIST_LOGISTICS_WORKFLOW.md#parcel-cutover-20261230)에서 보관하므로 개별 삭제하지 않는다.

**정리 후 검증** · 두 앱에서 `npm run build`를 TEST 설정으로 실행했다. `npm run test:unit`은 홈페이지 180건, 어드민 1,695건 모두 통과했다. 홈페이지 `npm run test:purchase -- --parcels` 3건으로 주문 상세·비회원 조회의 우체국 링크와 소포 조회 장애 시 표시를 확인했다. 모의 송장을 사용했고 결제 요청은 0건이었다.

**폐기 전후 확인** · 두 앱의 실행 코드, 로컬 설정 21개, GitHub Actions 변수·시크릿 이름과 웹훅에서 다른 사용처를 찾지 못했다. 기본 키를 바꾼 뒤 문의와 팝빌 TEST 인증을 확인하고 기존 공유 키 한 개만 폐기했다. 폐기 후 같은 시험을 반복했다. 두 프로젝트의 나머지 접근 키, 배포 ID, 접근 보호 설정과 환경변수 106건의 등록 정보는 그대로였다.

**다음 빌드와 롤백** · [Vercel은 빌드할 때 기본 키를 주입한다](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation). 어드민의 `VERCEL_AUTOMATION_BYPASS_SECRET`에는 다음 빌드부터 새 값이 들어간다. 두 앱의 실행 코드에서 이 변수를 읽지 않으며 현재 문의와 팝빌 연결에는 별도 키를 쓴다. 공유 키를 쓰던 버전으로 돌아갈 때는 현재 설정으로 다시 빌드한다.

### 주문 도구와 로그인 로그 · 2026-12-30

어드민의 [주문 CLI](../../blank-seoul-admin/scripts/cli.ts)와 [주문 진단](../../blank-seoul-admin/scripts/debug-orders.ts)은 실행 전에 TEST 연결을 확인한다. 상충하는 운영 셸 설정이 있으면 외부 요청 전에 중단한다. [DB 구조 확인](../../blank-seoul-admin/DB_migration/README.md#기존-비교-스크립트의-범위)은 기본적으로 TEST의 API 명세만 조회한다.

[어드민 로그인 콜백](../../blank-seoul-admin/app/api/auth/callback/route.ts)에서 카카오 응답 원문, 실명·전화번호, 계정 ID와 프로필 변경값을 로그에 남기던 출력을 제거했다. [모의 시험](../../blank-seoul-admin/tests/unit/oauth-callback.test.ts)으로 정상 연결, 이미 정보가 채워진 계정, 인증 실패와 프로필 조회 실패를 확인했다. 실제 계정으로 로그인한 결과는 [개발 배포 후 확인](platform-analysis/VALIDATION.md#dev-release-20261230)한다.

<a id="environment-review"></a>

### 환경 격리 적용 · 2026-12-29

- 이전에는 일반 빌드가 운영 파일을 자동으로 읽을 수 있었고, 운영 실행에서는 빠진 값을 테스트 파일에서 채울 수 있었다. 운영 파일명을 변경하고 로컬 명령별 연결 대상을 고정했다. 로컬에서 홈페이지의 미사용 Crisp·취소 시간 설정, 어드민의 이전 17TRACK 인증 설정을 정리했다. 과거 점검 기록의 `.env.production.local`은 당시 이름이다.
- [어드민 공통 설정](../../blank-seoul-admin/scripts/shared/script-environment.mjs)으로 DB 검증·정산 엑셀 시험의 운영 파일 대체 경로를 제거했다. 별도 백업·복구와 스키마 비교는 [어드민 운영 절차](../../blank-seoul-admin/doc/scale_10k_operations/03_SECURITY_AND_DISASTER_RECOVERY.md#4-자격증명-및-백업)를 따른다. SQL 원본은 유지했다.
- 두 앱의 `npm run test:unit`에서 설정 누락, 다른 환경의 조합과 키, 셸 충돌, 운영 전용 실행, 이전 빌드 차단, Vercel 변수 전달을 검사한다. [홈페이지 시험](../tests/unit/local-environment.test.ts) · [어드민 시험](../../blank-seoul-admin/tests/unit/local-environment.test.ts) · [어드민 도구 시험](../../blank-seoul-admin/tests/unit/script-environment.test.ts).
- 운영 파일 없이 두 앱을 임시 복사본에서 빌드했다. 모의 설정과 외부 통신을 막은 임시 서버에서 각 앱의 `dev`·`prod`·`start`를 실행해 서버와 공개 변수의 대상 및 테스트 전용 값 차단을 확인했다. 실제 Vercel 설정·배포와 운영 서비스 요청은 이 시험에 포함하지 않았다.

#### 관리 방식을 선택한 근거

최초 점검에서 Vercel Development에 직접 등록된 변수는 홈페이지 1개, 어드민 5개였다. 이후 [홈페이지 미사용 변수 삭제](#storefront-vercel-audit)와 [어드민 팀 공유 변수 연결 해제](#admin-vercel-audit)를 마친 뒤 Development에 남은 항목은 홈페이지 0개, 어드민 5개다. 두 앱의 Preview·Production에서 Supabase 서버 키와 캐시 갱신 키는 `Config`로 표시됐다. 배포 권한을 정리할 때 [민감값 관리](https://vercel.com/docs/environment-variables/sensitive-environment-variables)와 앱별 키 교체 절차를 별도로 검토한다.

별도 비밀관리 서비스 도입이나 [Vercel 공유 변수](https://vercel.com/docs/environment-variables/shared-environment-variables) 전환은 보류했다. 여러 개발자에게 값을 반복해서 배포하거나 키 교체 작업이 늘 때 재검토한다. 동시 실행이 필요해질 때는 앞서 임시 환경에서 확인한 Next.js 잠금과 브라우저 쿠키의 공유 범위를 함께 검증한다.

<a id="cli-identity"></a>

### Vercel CLI 계정 확인

스토어프런트와 어드민은 같은 Vercel 팀에 있다. 이 작업 환경에는 기본 로그인과 별도로 Blank Seoul 전용 설정이 있다. 다음 조회 명령으로 전용 계정과 두 프로젝트의 접근 권한을 확인할 수 있다.

```sh
npx vercel whoami --global-config "$HOME/.config/vercel-blank-seoul"
npx vercel project ls --global-config "$HOME/.config/vercel-blank-seoul"
```

목록에서 `blank-seoul-storefront`와 `blank-seoul-admin`을 확인한다. 다른 계정이 보이면 기본 로그인 변경 전에 설정 경로와 선택한 팀을 확인한다. CLI로 배포 정보를 조회할 수 있어도 브라우저에서 보호된 Preview를 열 때는 별도 로그인이 필요할 수 있다.

### 개발할 때 주의할 점

- Preview도 운영용으로 빌드한다. `NODE_ENV`나 특정 DB 주소로 업무 기능을 켜고 끄지 않는다.
  환경에 따라 연결 대상·인증 정보·웹훅 수신 주소와 테스트 도구를 구분한다.
- 로컬에서 운영 연결을 확인할 때는 [환경변수 관리](#environment-management)를 먼저 확인한다. 운영 연결용 개발 서버는 어드민 3002, 홈페이지 3000을 사용한다.
- [HS 원문 분석](../../blank-seoul-admin/doc/hscode/HS_CLASSIFICATION_DESIGN.md)은 로컬에서 실행한다. 결과는 해당 환경의 어드민에서 검토하고 승인한다.
- 개발 환경에서도 [카카오 알림톡](../../blank-seoul-admin/doc/notifications/KAKAO_POPBILL_SETUP_AND_OPERATIONS_GUIDE.md)과 이메일이 실제로 발송될 수 있다.
  기능 검증에는 모의 발송을 사용하고 실제 작가·고객에게 알림을 보내지 않는다.

## 언제 merge와 push만으로 충분한가

**코드만 바뀌었다면** 변경한 저장소의 `dev`에서 검증한 뒤 사용자가 `main`에 merge하고 push한다.
배포가 끝나면 운영에서 변경한 화면과 연결 대상을 확인한다.

| 함께 바뀐 항목 | Git과 별도로 할 일 |
| --- | --- |
| DB 테이블·열·함수·권한 | 테스트 DB에서 검증하고 [두 DB의 실제 차이](../../blank-seoul-admin/doc/architecture/PRODUCTION_DATABASE_REVIEW.md#재검사)를 확인한다. 운영 DB 변경은 별도 승인을 받는다. |
| Shopify 판매·배송 조건 | 운영 스토어에도 같은 판매 정책을 적용한다. 마켓·가격표·판매 채널은 각 스토어의 ID로 연결한다. |
| Vercel 환경변수·외부 연동 | [연결값](#연결값)을 환경별로 설정한다. 빌드에 포함되는 값이 바뀌면 해당 앱을 다시 빌드한다. |

새 코드가 DB 열이나 함수에 의존하면 **기존 코드와 호환되는 DB 변경 → 코드 배포 → 동작 확인** 순서로 진행한다.
기존 구조는 이전 코드가 더 이상 사용하지 않을 때 제거한다. 두 앱을 함께 변경하면 배포 시차에도 기존 화면과 API가 동작하도록 한다.

같은 코드인데 결과가 다르면 실제 배포된 커밋, 연결 대상, DB 구조, Shopify 설정, 해당 상품의 승인·재고 상태를 순서대로 대조한다.

상세 기준은 [플랫폼 목차](platform-analysis/README.md), [운영 확인 항목](platform-analysis/OPERATIONS.md), [Shopify 연동 가이드](../../blank-seoul-admin/doc/Shopify_API_2026_Guide.md)에서 확인한다.
아래 날짜가 있는 점검 기록은 당시 상태를 설명한다.

## 인증과 Shopify 연결 점검 기록

<a id="email-confirmation-audit-2026-11-05"></a>
### 이메일 확인 설정과 주문 소유권 — 2026-11-05 읽기 전용 점검

한국 사업자 전환의 현재 설정 검토 중, 운영 `feezosccyvecmrhqrkgl`·개발 `zijvqethklunvydtqmak`의 `/auth/v1/settings`가 모두 HTTP 200으로 `disable_signup=false`, `external.email=true`, `mailer_autoconfirm=true`를 반환했다. Google·Kakao도 양쪽 true다. 이 조회는 가입·로그인·설정 변경을 수행하지 않는다.

현재 [주문 소유권 검사](../lib/security/orderOwnership.ts)는 `user.email`과 `email_confirmed_at`의 존재 및 요청 이메일 일치를 요구한다. 그러나 Supabase는 [Confirm Email을 끄면 이메일을 DB에서 암묵적으로 확인 처리](https://supabase.com/docs/guides/auth/general-configuration)한다고 설명한다. 따라서 확인된 날짜의 존재만으로 실제 이메일 소유 확인을 증명한다는 코드 전제와 원격 자동 확인 설정이 충돌할 위험이 있다. UI가 [이메일 링크 로그인](../app/components/AuthProvider.tsx)을 사용한다는 것만으로 공개 Auth API의 다른 가입 경로까지 차단됐다고 판정하지 않는다.

**후속 우선 확인(2026-11-06 개발 우선 결정 반영):** 먼저 TEST의 Confirm Email 정책과 허용 가입 경로/훅을 대조하고 이메일 소유 확인을 요구하는 설정·인가 계약을 검증한다. 운영 설정 검토·변경은 이후 운영 전환 단계로 남긴다. 기존 계정의 확인 시각을 일괄 변경하거나 특정 사용자를 신뢰 계정으로 자동 지정하지 않는다. 양쪽 앱이 같은 Auth를 사용하므로 구매자·작가·관리자 신규 가입과 Google/Kakao 로그인에 미치는 영향도 확인한다. 실제 타인 이메일로 가입·주문 조회·취소를 재현하지 않았으며 정보 유출·공격 성공으로 확정한 결과는 아니다. 이메일 보유 확인과 관리자 role 인가를 서로 대체하지 않는다.

관련 전환 검토는 [업무 원본](../../blank-seoul-admin/doc/overseas_entity/README.md#현재-설정-종합-재검토--2026-11-05), 읽기 결과는 Admin `verification/korean-entity-settings-audit.json`의 `supabasePublicAuthSettings`를 따른다. 위 설정값을 자동 수정하지 않았다.

<a id="auth-access-isolated-verification-2026-11-06"></a>
### 인증·주문 접근 격리 검증 — 2026-11-06

사용자는 **코드·격리 테스트 우선**을 선택했다. 이번 단계는 완료했지만 실제 이메일 소유 확인과 운영 보안 검증은 완료하지 않았다. 업무상 목표는 구매자 주문 정보 보호와 작가·본사 권한 분리이며, 구매/물류/정산 전체 모듈의 완료 판정을 대체하지 않는다.

**TEST 읽기 전용 관찰:** 두 프로젝트의 `.env.local`이 `zijvqethklunvydtqmak`를 가리키는지 확인하고, 이 프로젝트의 공개 Auth settings와 Management API 설정을 GET으로 조회했다. 양쪽 응답은 가입 허용·이메일 자동 확인 활성화를 보여 준다. Google/Kakao/email Provider가 켜져 있고, Before User Created·Password Verification Attempt·Custom Access Token 훅은 비활성이다. 허용 반환 URL은 로컬 3001/3003 및 두 dev Preview다. 설정 원문 전체나 Secret은 보존하지 않고 필요한 비밀이 아닌 항목만 결과 파일에 기록했다. 운영 설정은 이번에 재조회하지 않았다.

| 경계 | 구현 관찰·이번 검증 | 판정의 제한 |
| --- | --- | --- |
| Storefront 로그인 | 이메일 링크/Google → Supabase 코드 교환 → 고객 프로필 → 로컬 경로 복귀. 반환 경로 `next`가 외부 호스트로 해석될 수 있던 문제를 수정 | 실제 메일 수신·Google 인증 완료를 수행하지 않음 |
| 주문 조회·취소 | 서버 `getUser()`의 오류를 명시적으로 거절. 이메일 공백값 거절과 취소의 공통 검사 적용. 본인 주문 허용, 다른 이메일/주문 거절, 거절 시 취소·환불·기록·쿠폰·발송 없음 | 테스트는 SDK 사용자 응답과 외부 업무 시스템을 대체함. 토큰 서명/만료 검증 자체를 재구현하거나 실서비스 공격을 재현한 것이 아님 |
| 계정 전환 | 브라우저에서 A의 주문 응답을 지연시킨 후 B로 전환. B 주문만 표시되고 늦은 A 응답은 표시되지 않음. 로그아웃 후 주문 제거 | 가상 Supabase 인증 이벤트 사용 |
| 관리자·작가 | 서버 관리 역할 및 `auth_user_id`에 연결된 활성 작가만 허용. 타 작가 거절 | [Admin 실행 원본](../../blank-seoul-admin/doc/security_roadmap/FRONT_ADMIN_IMPLEMENTATION_PLAN_2026-09-23.md#auth-access-isolated-verification-2026-11-06) 참조 |
| 고객 문의 | 기존 대화 토큰 권한 유지. 잘못된/만료된 토큰과 직원 사칭 거절. 저장소 SQL 함수를 로컬 PostgreSQL에서 실행해 대화·공개 메시지 범위 확인 | 로컬 최소 스키마 시험이며 원격 RLS·전체 마이그레이션 적용 상태를 검증한 것이 아님 |

**미해결: 자동 확인과 실제 이메일 소유권.** 현재 입력 필드(`email`, `email_confirmed_at`)만으로 자동 확인 계정과 메일함 인증 완료 계정을 구분할 수 없다. 동일한 확인 시각을 가진 가상 계정이 검사에 통과하는 회귀 사례를 남겼다. 이는 한계를 재현하는 시험이며 보안 통과 증거가 아니다. UI에 비밀번호 가입 버튼이 없거나 관리자 역할 검사가 존재한다는 사실은 이메일 기반 주문 소유권 문제의 해결 근거가 아니다. 원격 가입 시도·기존 계정 조사는 하지 않았으므로 실제 타인 계정 탈취나 주문 노출이 확인됐다고 표현하지 않는다.

**검증 결과:** Storefront 단위 61/61, Admin 관련 단위 40/40(신규 로컬 SQL 함수 시험 포함), Chrome 구매·계정 흐름 21/21·페이지 오류 0. 양쪽 타입 검사 및 이번 변경 파일 린트 통과. 기존 전체 Admin 린트 문제 해결이나 전체 기능 전수 검증을 의미하지 않는다. 새 패키지·DB 스키마·공개 API 형식 변경은 없다.

재실행: Storefront `npm run test:unit`, `npm run test:purchase`, 양쪽 `npm run typecheck`. Admin은 `node --import tsx --test --test-concurrency=1 tests/unit/auth-access-contract.test.ts tests/unit/inquiry-capability-sql.test.ts tests/unit/oauth-callback.test.ts tests/unit/admin-auth-body.test.ts tests/unit/security-boundaries.test.ts tests/unit/inquiry-routes.test.ts tests/unit/inquiry-delivery.test.ts`를 실행한다. 외부 업무 요청은 fixture로 대체하거나 차단하며 SQL 함수 시험은 메모리 PGlite에만 적용한다. Admin 로컬 파일에는 여전히 `BYPASS_AUTH=true`가 있으므로 실제 후속 인증 시험은 서버 시작 환경에서 **false를 명시**해야 한다. 이번 권한 시험의 VM은 false를 강제했다.

**다음 실행 단계(당시 미수행):** TEST의 Confirm Email 활성화 등 설정 보완안을 기존 구매자/작가/관리자 가입 방식과 대조한 후 적용하고, 사용자 소유 시험 계정으로 신규 가입 전/후·이메일 링크·Google/Kakao·주문 접근을 확인한다. 기존 자동 확인 계정은 설정 변경만으로 소유 검증이 보완됐다고 간주하지 않으며, 대상 파악과 재확인/세션 처리 절차가 필요하다. 기존 사용자를 일괄 신뢰하거나 확인 시각·역할을 임의 수정하지 않는다. 실제 인증 검증을 마친 뒤 구매 → Admin 주문 수신/물류/취소/정산 연결 계획을 이어간다. 아래 [TEST 실제 검증 후속](#test-auth-live-verification-2026-11-06)이 현재 상태다.

실행 근거: [auth-access-verification.json](../.agent-bridge/auth-access-verification.json). 원격 Auth 설정 변경·계정 생성·메일/카카오 발송·실제 주문/환불·Supabase SQL 적용·Git push·배포는 수행하지 않았다.

<a id="test-auth-live-verification-2026-11-06"></a>
### TEST 이메일 확인 적용·실제 인증 후속 — 2026-11-06

사용자는 실제 TEST 설정 변경과 본인 로그인 검증, `thec9rqwer@gmail.com` 인증 메일 수신을 선택하고 실행을 요청했다. 이 절은 위 격리 검증 이후의 별도 실행이다. **TEST 설정 적용·미확인 계정 로그인 차단・사용자 메일 안내 후의 실제 계정 진입을 확인했다. 새 Google/Kakao 로그인은 사용자 확인 대기다.** 운영의 이메일 자동 확인 위험이 해결됐다는 뜻은 아니다.

- 전용 프로필로 TEST 설정을 읽고 **`mailer_autoconfirm`만 true → false로 PATCH**했다. Management API와 공개 Auth settings에서 false를 재조회했다. 가입 허용·Google/Kakao/email 활성화·반환 URL·SMTP·발송 훅은 유지했다. 변경 전후 필요한 비밀이 아닌 설정만 실행 증거에 보존한다.
- 기존 TEST 사용자 3개의 상세 identity는 Google 관리자 2개와 Kakao 1개였다. 이메일 방식 identity는 없었다. 사용자 ID/소셜 identity ID는 해시로 비교했고 기존 역할·연결 보존을 확인했다. 기존 사용자 확인 시각·비밀번호·역할을 일괄 수정하거나 세션을 강제로 폐기하지 않았다.
- `.invalid` 주소와 서버 관리 실행 표식이 있는 임시 계정 하나를 Auth Admin API로 미확인 상태 생성했다. 실제 password token endpoint는 HTTP 400·`email_not_confirmed`를 반환했고 세션을 발급하지 않았다. 정확한 이메일과 표식이 일치하는 이번 계정만 삭제하고 부재를 재조회했다. **공개 signUp 경로의 메일 수신 시험을 대체하지 않는다.**
- 선택한 메일함이 Supabase 팀 구성원임을 확인했다. 별도 SMTP·Send Email 훅은 비활성이므로 기본 서비스를 사용했고 Storefront 로그인 화면의 실제 OTP 요청은 HTTP 200으로 접수됐다. 발송 접수는 실제 배달/인증 완료를 증명하지 않는다. 기본 서비스는 팀 구성원 수신자 제한 및 시간당 2회 제한이 있어 반복 요청을 피한다. [공식 SMTP 안내](https://supabase.com/docs/guides/auth/auth-smtp).
- 사용자는 기존 Kakao 이메일의 계정이 보인다고 보고했다. 별도 검증 Chrome은 로그인 전 상태였고 서버에는 실패한 콜백이 관찰됐다. 선택 계정 및 기존 Kakao 계정의 `last_sign_in_at`도 시험 전과 같았다. 따라서 계정 변경이나 메일 인증 성공으로 판정하지 않고 기존 세션/다른 브라우저 가능성으로 남겼다. 사용자가 평소 브라우저에서 로그아웃→선택 주소로 새 링크 요청→같은 브라우저에서 열기를 진행하도록 안내했다. 인증 링크·코드·비밀번호를 채팅으로 수집하지 않는다.
- **사용자 후속 확인:** 위 같은 브라우저 안내 이후 사용자가 선택한 Gmail 주소와 계정 화면·주문 0건이 표시된 화면을 제공했다. 해당 Auth 사용자의 새 `last_sign_in_at`(2026-11-06T06:12:20.575004Z)과 서버의 callback 307 → account 200, 주문 API 200을 대조했다. 기대 계정의 실제 로그인과 계정/빈 주문 목록 접근은 확인했다. 주문 0건을 실제 주문 소유권 대조 성공으로 확대하지 않으며, 인증 방식에 관한 JWT/AMR을 수집한 검증은 아니다. 최초 타 계정 표시만으로 계정 연결 오류로 판정하지 않는다.
- Storefront 3001은 실제 TEST 연결로 실행했다. Admin은 기존 3002 서버를 보존하고 3003에 별도 시험 프로세스를 실행했다. Admin 시험 프로세스는 `BYPASS_AUTH=false`, 산출물은 무시되는 `.next/auth-verification/`, 임시 TS 설정은 `node_modules/.cache/auth-verification/`로 분리했다. 기존 `.env.local`의 우회 값을 바꾸지는 않았다. 서버 기동이 임시 추가한 tracked tsconfig 항목은 원본과 의미 비교 후 제거했다.
- 실제 로컬 서버에서 무세션 주문 목록·조회·취소, Admin 관리 API와 Kakao 세션 API의 401을 확인했다. 실제 주문 생성·취소·환불은 실행하지 않았다.

설정/임시 계정 재검증 도구는 `node scripts/verify-test-auth.mjs inspect|apply|unconfirmed|observe`다. 기본 inspect는 읽기 전용이다. apply는 TEST의 단일 설정만 바꾸며 기존 적용 기록이 있으면 재적용을 거절한다. unconfirmed는 확인 설정을 검사한 뒤 임시 계정 생성·로그인 거절·정리를 실행한다. observe는 기존 역할·identity 보존 및 공개/관리 설정을 대조한다. 관리자가 생성한 인증 링크로 실제 수신을 우회하지 않는다. 실행 결과 원본은 [test-auth-live-verification.json](../.agent-bridge/test-auth-live-verification.json)이다.

이번 설정 적용 이후 회귀: Storefront 단위 61/61, Admin 인증 관련 선택 시험 25/25, fixture Chrome 흐름 21/21·페이지 오류 0. 검증 스크립트는 `node --check`와 `npx eslint --no-ignore scripts/verify-test-auth.mjs`를 통과했다. 앱 소스·API·타입 변경이 없어 기존 타입 검사를 반복하지 않았다. fixture 브라우저 통과는 위 실제 메일 인증 대기를 해소하지 않는다. 사용자 인증을 이어갈 수 있도록 로컬 시험 서버를 실행 상태로 두었으며, 확인 후 이번 시험 프로세스만 정리한다.

**사용자의 직접 검토 요청 후 실행:** 별도 Playwright 컨텍스트에서 Storefront Google·Admin Google·작가 Kakao 버튼을 실제 클릭했다. 세 경로 모두 TEST 프로젝트, 각 앱의 올바른 `redirect_to`, PKCE 사용을 확인하고 Google/Kakao 로그인 화면까지 도달했다. 또한 세 앱 콜백에 인증 취소 오류를 전달해 307과 각각 `/account/login`, `/login`, `/artist`의 `auth_failed` 복귀를 확인했다. Admin 분리 시험의 임시 TS 설정/번들러와 클릭 시점을 보완한 뒤 최종 세 경로를 통과했다. 이 과정은 임시 시험 도구 조정이며 앱 코드 수정은 아니다.

현재 사용자 Chrome은 AppleScript JavaScript 실행이 꺼져 있어 기존 로그인 세션을 직접 검사하지 않았다. 브라우저 보안 설정 변경·쿠키/토큰 추출·개인 계정 자격증명 입력은 하지 않았다. **소셜 로그인 화면 도달과 개인 계정 인증 후 대시보드 진입은 다른 검증이다. 후자는 미검증으로 유지한다.** 추가 검증 Chrome과 3003 시험 서버는 종료했고, 사용자가 사용 중인 Storefront 3001과 기존 Admin 3002는 유지했다. Admin의 생성된 타입 참조도 기존 `.next/dev/`로 복원했다.

남은 인수: 본인 Google/Kakao의 새 인증 완료 및 역할별 화면 진입. 사용자 직접 검토 요청에 따라 자동으로 가능한 연결·권한 회귀 점검까지 완료했으며 추가 로그인 작업을 반복 요청하지 않았다. 인증 실패가 발생해도 자동 확인을 다시 켜서 통과 처리하지 않는다. 새 앱 코드/API/DB 스키마 변경은 없으며 운영 설정·SQL 적용·push·배포는 수행하지 않았다.

### Admin 재고 위치 — 2026-10-03

`getPrimaryLocationId()`는 운영·테스트 모두 같은 코드로 Shopify `location(id: null)`의 기본 위치를 조회한다. `locations(first: 1)`은 정렬상 첫 위치일 뿐 기본 위치가 아니므로 사용하지 않는다. 서버 전역 위치 캐시를 제거하여 다른 스토어/설정의 ID를 재사용하지 않는다. `SHOPIFY_LOCATION_ID`를 명시한 경우 해당 스토어의 활성·온라인 주문 가능 위치인지 검증하며, 잘못된 ID를 기본 위치로 조용히 대체하지 않는다.

현재 운영 기본 위치는 `112811835704`, 테스트 기본 위치는 `89747128498` (`Shop location`)으로 확인했다. 둘 다 별도 override는 필요하지 않아 로컬/Vercel에 새 위치 변수를 추가하지 않았다. 테스트의 `My Custom Location`은 상품 연결이 없는 다른 위치로, 거기에 재고를 복제하거나 자동 활성화하지 않았다.

상품 신규 등록과 이후 재고 변경은 공통 `setBatchInventoryQuantities`로 `available` 수량을 반영한다. 오류·응답 누락은 완료로 처리하지 않는다. 이 수정은 작가 판매 가능 수량의 Shopify 반영이며 물류 실물 입출고 원장을 변경하지 않는다. [복구·검증](platform-analysis/VALIDATION.md#2026-10-03-shopify-테스트-재고-동기화-복구).

### Admin 상품 공개 채널 — 2026-10-03

Admin 서버의 `SHOPIFY_PUBLICATION_IDS`는 쉼표로 구분한 판매 채널 GID 목록이며 필수다. `SHOPIFY_STORE_URL`에 속한 ID만 허용하고 프론트 Storefront 토큰에 연결된 Headless 채널을 포함한다. 상품 생성 전에 현재 스토어에서 채널을 조회·검증하고, 공개 mutation의 오류와 각 채널의 실제 공개 상태까지 확인한 뒤 `registered`로 저장한다. 중간 공개 실패 후 재시도할 때 같은 상품을 업데이트하도록 생성된 Shopify 상품 ID를 먼저 저장한다. ID 저장 자체가 실패하면 원격 상품 ID를 포함한 오류를 반환하므로 재등록 전에 수동 연결 확인이 필요하다.

| Admin 환경 | 스토어 | 공개 대상 Publication ID (각 값에 `gid://shopify/Publication/` 접두사) |
| --- | --- | --- |
| `.env.local` / Vercel Preview | `blank-seoul-dev.myshopify.com` | `225834336434`, `225834369202`, `225834401970`, `225834533042` |
| `.env.live.local` / Vercel Production | `tv7r0x-zn.myshopify.com` | `293098946872`, `293098979640`, `295843135800`, `298715676984` |

테스트 Headless 채널은 `Blank Seoul Dev Headless` (`225834533042`), 운영은 `kfood-storefront` (`295843135800`)다. 새 채널을 임의로 모두 공개하지 않으며 위 설정은 기존 운영 네 채널 정책과 테스트 대응 채널을 명시한다. 스토어/채널 변경 시 목록을 함께 변경해야 한다. Storefront 프로젝트에는 이 서버 변수를 추가하지 않는다.

로컬 두 파일과 Vercel Admin Production/Preview 등록·저장값 재조회 대조를 완료했다. 새 코드는 사용자 push/배포 후 반영된다. 추가 SQL은 없다. 기존 테스트 상품 `15406484291762`만 공개 복구했으며 운영 상품 변경은 하지 않았다. 검증 상세는 [검증 기록](platform-analysis/VALIDATION.md#2026-10-03-shopify-테스트-판매-채널-공개-복구)을 따른다.

## 연결값

**보호된 Storefront Preview의 캐시 연결(2026-10-14):** Admin dev에서 캐시 요청이 홈페이지 코드 실행 전에 `Protected by Vercel Authentication` 401로 차단됐다. 같은 환경의 `REVALIDATE_SECRET`은 일치했다. Storefront 프로젝트에 자동화 접근키를 만들고 Admin의 `STOREFRONT_API_PROTECTION_BYPASS`에 encrypted·Preview·dev 브랜치 범위로 등록·재조회했다. 이 값은 **Storefront 프로젝트의** 접근키이며 Admin 자신의 `VERCEL_AUTOMATION_BYPASS_SECRET`으로 대체하지 않는다. 새 헬퍼는 설정된 `STOREFRONT_URL`의 HTTPS Vercel origin에만 헤더로 전달한다. localhost override·다른 origin·Production에는 전달하지 않는다. 인증된 실제 Preview 캐시 API의 200 응답을 확인했다. 기존 배포에는 새 Admin 코드가 아직 없으며 양쪽 사용자 재배포가 필요하다.

가격 변경의 캐시 계약은 [캐시 아키텍처 §4](technical/cache-architecture.md#4-온디맨드-즉각-캐시-무효화-on-demand-revalidation)를 따른다. Admin은 Shopify 실제 handle과 변경한 variant의 기대 USD 가격을 전달하고, Storefront는 자체 API의 새 금액을 확인한 뒤 상품 데이터 태그와 페이지 경로를 만료한다. 원문의 구체 주소에는 `page` 옵션을 붙이지 않으며 `/artists/[slug]` 같은 경로 패턴에만 사용한다. 배포 순서는 **Storefront → Admin**이다. [시험·배포 상태](../../blank-seoul-admin/verification/storefront-cache-verification-results.json)를 확인하며 접근키·인증 쿠키는 실행 증거에 저장하지 않는다.

**보호된 어드민 Preview의 문의 연결** · 홈페이지 `dev` Preview의 서버 전용 `ADMIN_API_PROTECTION_BYPASS`에는 [어드민에서 발급한 문의 전용 키](#track17-shared-access)를 등록한다. 홈페이지 프록시는 이 값을 어드민 HTTPS 요청 헤더로만 전달한다. 홈페이지의 보호 키나 로그인 쿠키로 대체하지 않는다. `NEXT_PUBLIC_` 접두사는 붙이지 않으며 localhost와 보호되지 않은 Production에는 등록할 필요가 없다. [2026-10-02의 503 해결 기록](platform-analysis/INQUIRY_DELIVERY.md#2026-10-02-실제-문의-시험과-preview-연결-보완)에서 사용한 공유 키는 폐기됐다.

변수명은 환경마다 같고 값은 연결 대상에 맞춘다. 로컬 `.env.local`과 Vercel Preview는 별도 설정이다. 로컬 파일을 수정해도 Vercel 설정은 변경되지 않는다.

| 변수 | 로컬 개발 | Vercel Preview | Production |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL` | `http://localhost:3001` | 고정된 프론트 Preview origin | `https://blankseoul.com` |
| `NEXT_PUBLIC_ADMIN_API_URL` | `http://localhost:3003` | 같은 환경의 Admin Preview origin | 운영 Admin origin |
| `NEXT_PUBLIC_SHOPIFY_STORE_DOMAIN` / `NEXT_PUBLIC_SHOPIFY_STOREFRONT_TOKEN` | 개발 스토어 도메인 / 공개 토큰 | 개발 스토어 도메인 / 공개 토큰 | 운영 스토어 도메인 / 공개 토큰 |
| `SHOPIFY_CLIENT_ID` / `SHOPIFY_CLIENT_SECRET` | 설치된 앱 자격증명 | 설치된 앱 자격증명 | 설치된 앱 자격증명 |
| `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` / 서버 전용 `SUPABASE_SERVICE_ROLE_KEY` | 테스트 프로젝트 | 테스트 프로젝트 | 운영 프로젝트 |
| `UNSUBSCRIBE_SECRET` | 개발 전용 키 | Preview 전용 키 | 운영 키 유지 |

같은 Shopify 앱을 두 스토어에 설치했다면 앱 자격증명은 같아도 된다. Storefront 공개 토큰은 각 스토어에서 발급한 것을 사용한다. 앱 Secret, service role key, 수신거부 키는 브라우저 공개 변수로 만들지 않는다.

문의 API는 `NEXT_PUBLIC_ADMIN_API_URL`을 사용한다. 이전 서버 별칭 `ADMIN_API_URL`은 더 이상 읽지 않는다. 작가의 사진 확인은 Admin에서 끝나며 스토어는 작가의 초안을 받지 않는다.

`NEXT_PUBLIC_*` 값은 빌드 시 브라우저 코드에 포함되므로 변경 후 새 빌드가 필요하다. 프론트의 로그인 콜백도 해당 Supabase 프로젝트의 허용 URL에 등록해야 한다. 개발·운영의 스토어 ID, 고객·주문 ID를 섞어 복사하지 않는다.

### Supabase Auth URL Configuration — 2026-10-01 적용

사용자의 직접 조회·수정 요청에 따라 CLI의 저장된 자격증명으로 Supabase Management API의 `site_url`과 `uri_allow_list`만 수정하고 GET으로 재확인했다. 이는 Supabase 서버에 저장된 **원격 설정**이며, 로컬 `.env`와 Vercel 환경변수는 별도다. SQL/마이그레이션 적용과 Git push는 수행하지 않았다. URL 설정의 변경 전 값은 Git 밖 비공개 파일에 보관했고 관리 토큰을 앱 env에 넣지 않았다.

| 환경 / 프로젝트 | Site URL | 로컬 허용 주소 |
| --- | --- | --- |
| 운영 `feezosccyvecmrhqrkgl` | `https://blankseoul.com` | `http://localhost:3000/**` (프론트), `http://localhost:3002/**` (Admin) |
| 테스트 `zijvqethklunvydtqmak` | `https://blank-seoul-storefront-git-dev-thec9rqwer-4072s-projects.vercel.app` | `http://localhost:3001/**` (프론트), `http://localhost:3003/**` (Admin) |

운영 Redirect URLs의 배포 주소는 현재 코드의 callback 경로로 지정했다:

```text
https://blankseoul.com/auth/callback
https://blank-seoul-storefront.vercel.app/auth/callback
https://blank-seoul-admin.vercel.app/api/auth/callback
https://blank-seoul-admin.vercel.app/api/auth/callback?next=/artist
https://blank-seoul-admin-git-main-thec9rqwer-4072s-projects.vercel.app/api/auth/callback
https://blank-seoul-admin-git-main-thec9rqwer-4072s-projects.vercel.app/api/auth/callback?next=/artist
```

2026-10-01 사용자 로그인 시작 주소 확인 후 Vercel API로 Admin `git-main` alias가 `main` 브랜치의 Production/READY 배포에 연결됨을 확인했다. 이 주소는 운영 Supabase를 쓰는 것이 맞으며 테스트용 주소는 `git-dev`다. 누락됐던 운영 `git-main` callback 2개만 추가하고, 새 OAuth 취소 요청으로 main Admin·main 작가 next·기존 운영 Admin callback 복귀를 확인했다. 변경 전 URL 설정은 기존 Git 밖 비공개 백업의 history에 보관했다. 테스트 설정은 변경하지 않았다.

테스트 Redirect URLs의 배포 주소는 현재 사용하는 dev 브랜치의 고정 Preview 두 개다:

```text
https://blank-seoul-storefront-git-dev-thec9rqwer-4072s-projects.vercel.app/**
https://blank-seoul-admin-git-dev-thec9rqwer-4072s-projects.vercel.app/**
```

테스트 목록에서 운영 주소와 운영 로컬 포트 3000/3002를 제거했고 운영 목록에서 테스트 포트 3001을 제거했다. 임의의 다른 Preview 배포 URL은 허용하지 않으므로 위 고정 주소로 로그인 시험한다. 다른 브랜치/도메인 또는 callback 경로를 사용할 때에는 해당 프로젝트의 목록도 함께 갱신한다. 두 프로젝트가 같은 localhost 호스트를 사용하는 만큼 이 목록은 로그인 복귀 계약이며 DB·권한 격리 전체를 보장하는 장치로 해석하지 않는다.

Site URL은 기본 복귀 주소, Redirect URLs는 코드가 지정한 복귀 주소의 허용 목록이다. 이 변경은 새 로그인 요청에 적용되며 코드/env 변경을 위한 Vercel 재배포가 필요하지 않다. 기존 로그인 진행을 이어서 시험하지 말고 새 로그인부터 시작한다. 테스트 Google Provider는 기존 false를 유지했으므로 Google 기반 관리자·프론트 로그인은 별도 Provider 설정이 필요하다. [Supabase Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls), [Auth 설정 변경 API](https://supabase.com/docs/reference/api/v1-update-auth-service-config), [실행 확인과 한계](platform-analysis/VALIDATION.md#supabase-auth-url-원격-수정--2026-10-01).

**관리자 인가:** Google 로그인 성공만으로 관리자 권한을 부여하지 않는다. Admin 서버는 `app_metadata.role === "admin"` 또는 `app_metadata.roles`의 admin 항목을 검사한다. 운영에서는 사용자가 지정한 기존 Google 연결 계정 2개에 이 권한을 등록하고 재조회했다. 프로젝트 전체 회원 가입은 구매자/작가와 공유하므로 유지하며, 다른 계정의 관리자 접근은 권한 검사로 차단한다. 권한 변경 뒤 새 로그인으로 확인한다. [권한 등록·callback 보완의 검증 범위](platform-analysis/VALIDATION.md#운영-관리자-google-로그인-검토권한-등록--2026-10-01).

**테스트 관리자 등록 후속 상태:** dev Preview에서 Google 로그인 뒤 다시 로그인 화면으로 돌아오는 보고를 확인했다. 테스트 DB에는 승인된 Google 계정 2개의 로그인 기록이 있었지만 admin role이 없었다. 동일한 승인 대상 2개에만 테스트 Auth Admin API로 `app_metadata.role: admin`을 등록하고 기존 metadata·Google identity 보존을 재조회했다. 운영과 테스트 권한은 별도로 등록하며 OAuth 앱 공유로 자동 복사되지 않는다. 새 Google 로그인 후 대시보드 접근 확인이 남았다. 아래 초기 테스트 관리자 0명 기록은 등록 전 관찰이다.

**사용자 확인 완료:** 권한 등록 후 사용자가 dev Preview의 로그인과 관리자 대시보드 접근이 잘 작동한다고 확인했다. 로그인 인수 확인은 완료했으며 이전 문단의 접근 미확인은 등록 당시 상태다. Google 콘솔의 기존 Secret 비활성화/삭제는 별도 미수행이다.

**Preview 관리자 Google 로그인 준비:** 2026-10-01 사용자 오류 보고 후 재조회에서도 테스트 Provider는 disabled이며 Google Client ID/Secret이 비어 있었다. 기존 운영 Google OAuth 클라이언트로 테스트 callback을 요청하면 Google의 redirect_uri_mismatch를 반환했다. Google Auth Platform → Clients → 해당 Web OAuth client의 Authorized redirect URIs에 `https://zijvqethklunvydtqmak.supabase.co/auth/v1/callback`을 먼저 추가해야 한다. 이는 Supabase Redirect URLs에 등록하는 Admin `/api/auth/callback` 주소와 다른, Google → Supabase 구간이다. 이후 테스트 Supabase Google Provider에 기존 OAuth 앱의 Client ID/Secret을 설정하고 활성화한다. 로그인 앱을 공유해도 두 Supabase 프로젝트의 사용자·세션·관리자 권한은 자동 공유되지 않는다. 현재 테스트 관리자 수는 0이므로 실제 로그인 뒤 승인된 대상의 테스트 권한 등록도 필요하다. [오류 재현과 설정 상태](platform-analysis/VALIDATION.md#preview-google-로그인-설정-누락-확인--2026-10-01), [Supabase Google 공식 설정](https://supabase.com/docs/guides/auth/social-login/auth-google).

**같은 날 후속 상태:** 사용자가 Google callback 추가를 완료했고, 기존 OAuth 클라이언트로 Google 로그인 화면까지 진행됨을 확인했다. Supabase 조회 API의 Secret 응답을 원본 Client Secret으로 복사할 수 있다는 설명은 잘못된 것으로 정정했다. 첫 연결 시도는 검증 불일치 뒤 Provider를 다시 비활성화했다. 이후 사용자가 같은 OAuth 클라이언트에 새 Secret을 추가해 제공했고, 이 원본으로 **테스트 Google Provider를 true로 설정**했다. 실제 Auth settings의 Google=true와 authorize/PKCE authorize의 302→Google 및 테스트 Supabase callback을 확인했다. 사용자 계정의 실제 로그인·세션 교환·테스트 관리자 권한은 아직 미검증이다. 초기 원격 설정은 Secret을 표준 입력에서 메모리로 받아 수행했다. 이후 사용자 보관 요청에 따라 아래 로컬 관리값을 저장했다. 운영 Provider/Secret은 변경하지 않았다.

**Google Secret 로컬 보관:** 사용자 요청으로 Admin `.env.local`과 `.env.production.local`에 서버 전용 `GOOGLE_OAUTH_CLIENT_SECRET`을 저장했다. 두 파일은 Git에서 제외되고 권한 600이며 `.env.example`에는 이름만 주석으로 추가했다. 이 변수는 애플리케이션 실행 코드에서 사용하지 않는 Supabase 설정 관리용 참고값이다. Vercel에 등록하거나 프론트로 공개할 필요가 없다. `.env.local`은 테스트 Provider에 적용된 새 값, `.env.production.local`은 아직 운영에 적용하지 않은 새 값의 보관이라는 주석을 넣었다. 파일 수정은 원격 Supabase 설정을 자동 변경하지 않는다. 새 Secret의 원문은 이 문서에 기록하지 않는다.

**운영 Google Secret 교체 후속 상태:** 사용자 교체 요청으로 운영 Supabase의 `external_google_secret`만 로컬에 보관한 새 원본값으로 PATCH했다. 다른 운영 Auth 필드가 변경되지 않음을 재조회했고, 운영·테스트 authorize/PKCE의 302→Google 및 각 Supabase callback을 확인했다. Google token endpoint에 잘못된 시험 authorization code를 전송한 비교 검사에서 새 Secret은 `invalid_grant`, 잘못된 Secret 대조군은 `invalid_client`를 반환했다. 이는 새 자격증명 수락 근거이며 실제 계정 로그인·세션 교환 완료 증거는 아니다. Supabase 조회 API의 보호된 Secret 응답은 서로 달라 원문 저장값 일치 검증에 사용하지 않았다. 위의 운영 미적용 기록은 교체 전 상태이며, 당시 운영 설정 파일의 주석도 적용 완료로 갱신했다. Vercel 재배포는 필요 없다.

**실제 로그인 후속 확인:** 사용자가 dev Preview와 운영 Google 관리자 로그인의 성공을 각각 확인했다. 기존 Secret 비활성화/삭제는 아직 수행하지 않았다.

**기존 Google Secret 정리:** 운영·테스트에서 실제 새 Google 로그인 성공을 확인하고 다른 사용처도 새 값으로 전환했는지 확인한 뒤 이전 Secret을 비활성화한다. 오류가 없으면 삭제한다. [Google 공식 교체 절차](https://support.google.com/cloud/answer/15549257?hl=en)의 적용→확인→비활성화→삭제 순서를 따른다. Google 콘솔의 이전 Secret 비활성화·삭제는 수행하지 않았다.

## 구현한 경계

- **Admin API 토큰:** `shopify_token_cache.id`에 스토어 도메인·Client ID·Client Secret의 해시를 포함한다. 이전 공용 `admin_token` 행은 읽거나 삭제하지 않는다. 첫 요청에서 새 토큰을 얻고 기존 TEXT PK 테이블에 별도 행을 저장한다. 저장 실패 시 메모리 캐시로 계속 동작한다. 추가 SQL은 필요 없다. 새 토큰 응답이 잘못되었거나 설정이 없으면 재사용하지 않는다.
- **새 수신거부 링크:** `v2.` 서명에 사이트 origin·Shopify 도메인·Supabase URL·이메일·작가를 포함한다. 키가 같아도 대상 환경이나 수신자가 다르면 검증에 실패한다. 주소 또는 Secret이 없으면 링크 생성에 실패하며 운영 주소로 대체하지 않는다. Vercel Preview에서 운영 사이트 주소를 설정한 경우에도 거절한다.
- **기존 운영 이메일 호환:** `https://blankseoul.com`이며 `VERCEL_ENV`가 preview가 아닐 때만 이전 서명을 허용한다. 이전 형식에는 생성 환경 정보가 없어 과거에 동일 키로 발급된 링크의 출처를 구별할 수 없다. 기존 링크를 모두 폐기할 때는 운영에 `UNSUBSCRIBE_ACCEPT_LEGACY=false`를 설정한다. 운영 Secret은 이번 변경으로 교체하지 않는다. 개발 키는 운영과 분리한다.
- **작가의 상품 링크**는 새 탭에서 `/product/by-id/{id}`를 연다. 현재 배송 국가의 Storefront API에서 확인한 공개 상품만 같은 스토어의 `/{country}/product/{handle}`로 연결한다. [대표 주소와 사이트맵](technical/cache-architecture.md#상품-사이트맵)의 도메인이 해당 환경의 공개 주소인지 확인한다.

## 적용과 확인 순서

1. [연결값](#연결값)을 기준으로 Vercel의 Preview와 Production 설정을 각각 대조한다. Preview의 `NEXT_PUBLIC_SITE_URL`에는 고정 Preview 프론트 주소를, `NEXT_PUBLIC_ADMIN_API_URL`에는 고정 Preview Admin 주소를 넣는다. Preview의 `UNSUBSCRIBE_SECRET`, `REVALIDATE_SECRET`은 운영과 분리하고, 재검증 키는 같은 환경의 Admin과 맞춘다. `CRON_SECRET`은 [예약 작업 호출자 확인](#storefront-vercel-audit) 후 분리한다.
2. Git push 및 배포 후 개발 상품 조회, 로그인 복귀, 작가 페이지에서 공개 상품 열기, 테스트 이메일의 링크 주소와 수신거부 반영 DB를 확인한다. Vercel 배포 보호가 서버 간 문의 요청을 차단하지 않는지도 확인한다.
3. [판매 상태](#storefront-vercel-audit)는 Vercel 배포 유형과 독립적으로 설정한다. 결제 흐름은 `npm run dev`에서 개발 스토어와 테스트 결제 연결을 확인한 뒤 시험한다.
4. `RESEND_API_KEY`가 있으면 실제 메일이 발송될 수 있다. 시험은 지정된 테스트 수신자로 진행한다. 운영 고객 데이터 복제 및 외부 발송 시험은 이번 검증에 포함하지 않는다.

## 검증 범위

`tests/unit/environment-isolation.test.ts`는 가상 DB/HTTP로 같은 DB에서 스토어·앱·키 교체별 토큰 분리, 기존 캐시 무시, 재시작·만료·오류 처리, 환경 간 수신거부 서명 거절을 확인한다. `tests/browser/purchase.mjs`는 모의 카탈로그로 작가 링크의 상품 이동과 오류 안내를 검증한다. 실제 Shopify·Supabase·Vercel에 연결하지 않는다. 로컬 단위/타입 검사의 성공은 배포 설정 또는 결제 E2E 성공을 의미하지 않는다.


## 2026-09-30 로컬 환경변수 보완

아래 9~10월 표는 당시 설정 기록이다. 문의 실시간 연결은 [12월 변경 이후 기준](#inquiry-kakao-settings)을 따른다.

사용자가 운영·테스트 DB의 문의 SQL 적용과 배포 성공을 보고했다. 이 절은 그 이후 로컬 환경변수 정리와 추가 코드 보완이며, 기존 Vercel 배포에 자동 반영된 변경이 아니다.

| Admin 변수 | `.env.local` | `.env.live.local` (현재 이름) |
| --- | --- | --- |
| `NEXT_PUBLIC_BASE_URL` | `http://localhost:3003` | `http://localhost:3002` |
| `STOREFRONT_LOCAL_ORIGIN` (2026-12-16 변경) | `http://localhost:3001` | `http://localhost:3000` |
| `STOREFRONT_REVALIDATE_URLS` | `http://localhost:3001` | 기존 운영 프론트 주소 유지 |
| `STOREFRONT_URL` | 기존 dev 브랜치 프론트 Preview HTTPS 주소 | `https://blankseoul.com` |
| `EPOST_USE_PROD` | `false` | `false` |
| `INQUIRY_REALTIME_ENABLED` | `true` | `false` |
| `INQUIRY_EMAIL_ENABLED` | `false` | `false` |

`STOREFRONT_URL`은 상품 링크·캐시 갱신·문의 답변 이메일의 기본 주소다. 로컬에서 `next dev`를 사용할 때만 `STOREFRONT_LOCAL_ORIGIN`으로 작가·문의 화면의 상품 링크를 로컬 스토어에 연결할 수 있다. 이 값에는 경로가 없는 로컬 주소만 허용한다. 캐시 갱신은 별도 `STOREFRONT_REVALIDATE_URLS` 설정을 따르며 문의 이메일에는 외부에서 열 수 있는 HTTPS 주소가 필요하다. Preview 링크의 실제 접근/배포 보호와 메일 수신은 미검증이며 발송은 비활성이다. Vercel에는 같은 환경의 배포 주소를 입력한다.

- Admin/Storefront의 테스트 `REVALIDATE_SECRET`·`CRON_SECRET`을 환경 내에서 일치시키고 운영과 분리했다. 운영에 이미 있던 키는 유지했다. Admin 운영 파일에 없던 `CRON_SECRET`은 기존 운영 프론트의 값과 맞췄다.
- 테스트 Admin의 `PIPELINE_SECRET`을 운영과 분리했다. Admin 양쪽에 서로 다른 `POPBILL_WEBHOOK_SECRET`을 생성했다. 실제 값은 Git 제외된 각 `.env` 파일에서 관리하며 문서·로그에 복사하지 않는다.
- `.env.production.local`에 `BYPASS_AUTH=false`를 명시했다. `.env.local`의 기존 로컬 인증 우회는 유지했으므로 실제 권한 시험 때에는 `false`로 바꾸고 로그인한다. 현재 [로컬 실행기](#environment-management)는 셸과 파일의 주요 연결값이 다르면 중단한다.
- 당시에는 Shopify·팝빌의 서버/화면 변수를 맞췄다. 2026-10-01에는 공개 중복 변수 두 개를 제거하고 서버 기준값을 화면에 전달하도록 변경했다. 로컬 팝빌 테스트 모드는 유지했다.
- Shopify 앱 자격증명 및 Resend·우체국·팝빌 등의 공급자 키는 임의로 교체하지 않았다. 공급자 키 공유 여부만으로 외부 부수효과까지 완전히 격리됐다고 판정하지 않는다.

추가 코드 경계:

1. `EPOST_USE_PROD=true`가 있어야 실제 우체국 **접수**가 허용된다. 미설정/false에서 운영 접수 요청은 거절하며, `NODE_ENV=production`만으로 운영 접수를 선택하지 않는다. `VERCEL_ENV=preview/development` 또는 `NEXT_PUBLIC_APP_ENV=development/test/preview`에서는 true를 설정해도 운영 접수를 거절한다. 명시적인 테스트 요청(false)은 DEV 접수를 사용한다. 운영 로컬 파일에도 기본 false를 넣었으므로 실제 접수 검증을 수행하려면 운영 환경에서 별도로 true를 설정해야 한다. 기존 확인/취소 API와 다른 공급자 전체를 이번 접수 모드 경계로 보호했다고 간주하지 않는다.
2. 캐시 갱신의 하드코딩된 비밀값·운영 URL fallback을 제거했다. 설정 누락/잘못된 origin이면 갱신 호출을 생략하며, 테스트/Preview에서 `blankseoul.com` 및 그 하위 도메인으로 갱신하지 않는다. 운영의 다른 별칭까지 자동 식별하는 정책은 아니다.
3. 팝빌 세금계산서 webhook은 `POPBILL_WEBHOOK_SECRET`이 없으면 503, 값이 다르면 401로 중단한다. 외부 콜백을 사용하는 환경은 **배포 전에** 발신 설정과 수신 서버의 값을 일치시켜야 한다. 이번 작업에서 팝빌 관리자나 원격 환경변수는 변경하지 않았다.

로컬 양쪽 서버 재시작 → 로컬 상품 링크·캐시 갱신 확인 → Vercel 환경별 주소/키 등록과 스케줄러·콜백 발신 설정 대조 → 사용자 push/배포 → Preview 검증. 로컬 파일의 키 변경은 기존 원격 스케줄러·Vercel에 전달되지 않는다. 운영 배포에서 실제 우체국 접수가 필요하면 `EPOST_USE_PROD=true`와 운영 환경 식별을 함께 확인한다.

## 2026-10-01 환경변수 단순화 적용

**코드·로컬 파일·Vercel 등록값 정리 완료, 새 코드 배포는 미실행.** 사용자 요청에 따라 프론트와 Admin의 설정을 함께 정리했다. 기존 배포는 생성 당시 설정을 유지한다. 다음 배포는 아래 기준을 사용하는 변경 코드로 진행해야 하며, 옛 코드로 새 빌드를 만들면 제거된 변수에 의존하는 기능이 잘못 동작할 수 있다.

### 현재 관리 기준

| 기능 | 관리할 기준값 | 제거하거나 선택 사항으로 바꾼 값 |
| --- | --- | --- |
| Admin 팝빌 모드 | `POPBILL_IS_TEST` | `NEXT_PUBLIC_POPBILL_IS_TEST` 제거. 화면은 기존 계좌 API의 `is_test_mode`를 사용하고 응답 전에는 인증 버튼을 비활성화한다. 과거 `bank_verify_mode`는 인증 이력으로 별도 유지. |
| Admin Shopify 링크 | `SHOPIFY_STORE_URL` | `NEXT_PUBLIC_SHOPIFY_STORE_URL` 제거. 서버 레이아웃이 검증된 공개 도메인만 화면에 전달한다. |
| Admin 프론트 연결 | `STOREFRONT_URL` | 공개 상품 링크와 캐시 갱신 기본 주소. `STOREFRONT_LOCAL_ORIGIN`은 로컬 개발, `STOREFRONT_REVALIDATE_URLS`는 로컬/다중 갱신 대상에만 사용한다. |
| 프론트 Admin 연결 | `NEXT_PUBLIC_ADMIN_API_URL` | `ADMIN_API_URL` 별칭 읽기 제거. |
| 프론트 Shopify 연결 | `NEXT_PUBLIC_SHOPIFY_STORE_DOMAIN`, `NEXT_PUBLIC_SHOPIFY_STOREFRONT_TOKEN` | `SHOPIFY_STORE_DOMAIN`, `SHOPIFY_STOREFRONT_ACCESS_TOKEN` 별칭 읽기 제거. |
| 판매 공개 상태 | 프론트의 `NEXT_PUBLIC_STORE_LAUNCH_STATUS` | 사용하지 않는 Admin 등록만 제거. 프론트 값은 유지. |
| 캐시 갱신 인증 | 환경별 `REVALIDATE_SECRET` | 같은 환경의 프론트/Admin 값은 일치. Preview는 시험 키로 분리하고 Production 키는 보존. |

공개 설정은 서버 레이아웃/기존 계좌 응답으로 전달한다. 별도 설정 조회 API나 주기적인 조회를 추가하지 않았다. Shopify 앱 Secret·DB service role 등의 서버 비밀값은 공개 설정에 포함하지 않는다.

### Vercel에서 확인한 값

| 항목 | Preview | Production |
| --- | --- | --- |
| Admin `POPBILL_IS_TEST` | `true` | `false` |
| Admin `INQUIRY_REALTIME_ENABLED` | `true` | `false` |
| Admin `INQUIRY_EMAIL_ENABLED` | `false` | `false` |
| Admin `EPOST_USE_PROD` | `false` | 미등록 — 실제 접수 사용 여부 답변 대기 |
| 프론트 `NEXT_PUBLIC_STORE_LAUNCH_STATUS` | `preview` | `preview` |
| DB·Shopify·상호 연결 주소 | 개발 스토어·테스트 DB·고정 Preview 주소 | 운영 스토어·운영 DB·운영 주소 |

Production이라는 배포 이름이 모든 기능의 실제 처리를 의미하지 않는다. 판매 공개·메일·팝빌·배송은 각각 독립적으로 관리한다. `EPOST_USE_PROD`가 없으면 새 코드에서 실제 접수를 허용하지 않으므로, 실제 배송 사용 여부를 확인한 뒤 운영 배포해야 한다. 당시 운영 파일의 팝빌 테스트 모드와 우체국 운영 접수는 각각 `true`, `false`였다. 이후 팝빌 테스트 모드는 `false`로 바뀌었다. 운영 DB를 보는 로컬 실행과 실제 외부 처리는 별개다.

### 파일 관리와 선택 기능

당시 로컬 설정을 기본 연결, 주소, 기능 모드, 선택 기능으로 묶었다. 빈 값은 Vercel에 업로드하지 않았다. 현재 설정 위치는 [환경변수 관리](#environment-management)를 따른다.

- `CRON_SECRET`과 `PIPELINE_SECRET`은 기존 외부 호출자 인증 때문에 유지했다. 문의 메일 worker를 켤 때는 `CRON_SECRET`과 실제 스케줄러 호출을 함께 설정한다. 다른 worker의 인증 우선순위에도 영향을 주므로 한쪽 값만 추가/교체하지 않는다.
- 팝빌·Resend webhook secret, 알림톡 템플릿, 배송 사업자/승인 정보는 기능을 사용할 때 발신 측과 함께 설정한다. 이번 작업은 공급자 콘솔 연결을 완료하지 않았다. 팝빌 콜백의 proxy 인증 경로 문제도 별도 확인 대상이다.
- `STORAGE_*` integration 값, Kakao 설정 등은 외부 사용 여부가 확인되지 않아 보존했다. 앱 직접 참조 없음만으로 공급자 연결을 삭제하지 않았다.
- `NEXT_PUBLIC_APP_ENV`는 로컬 연결 환경 표시로 유지한다. Vercel에서는 기본 `VERCEL_ENV`를 사용하며 별도 등록하지 않는다.
- Supabase 공개/서버 키, Shopify Storefront/Admin 자격증명, 서로 다른 용도의 서명 키는 통합하지 않는다. [문의 답변 이메일](#inquiry-kakao-settings)은 별도로 관리한다.

### 다음 배포

1. 양쪽 코드와 문서를 함께 커밋하고 사용자가 push한다. 실제 `.env.local`, `.env.live.local`은 Git 제외 상태를 유지한다.
2. 프론트 → Admin 순서로 같은 환경에 변경 코드를 배포한다. Preview 캐시 키가 달라 한쪽만 새 배포인 동안 캐시 갱신이 401일 수 있으므로, 양쪽 배포 완료 후 공개 상품 링크, 팝빌 모드 표시, 문의 조회와 캐시 갱신을 확인한다. 양쪽 Preview 키를 함께 바꿨으므로 두 프로젝트 모두 새 배포가 필요하다.
3. Production 우체국 실제 접수 필요 여부를 결정하고 변경 코드로 운영 배포한다. 기존 코드 SHA를 그대로 재빌드하지 않는다.

검증 결과와 한계는 [실행 기록](platform-analysis/VALIDATION.md#환경변수-단순화-적용-검증)을 참조한다.

재검토에서 작가 프로필/이름 변경도 중앙 JSON 캐시 요청과 Next `after`를 사용하도록 보완했다. 프론트는 작가 목록과 상세 페이지의 다음 접근 시 캐시가 갱신되도록 무효화한다. 설정 주소의 path/query/hash·자격증명도 검사한다. [정밀 재검토 기록](platform-analysis/VALIDATION.md#환경변수-변경-정밀-재검토)에 남은 배포 조건과 검증 범위를 기록했다.

팝빌 callback은 이후 공식 X-Api-Key 인증과 정확한 proxy 예외, 원자 반영 RPC로 구현했다. Preview 키 등록은 완료됐으며 SQL 적용·배포·외부 콘솔 설정이 남았다. [현재 적용 절차](../../blank-seoul-admin/doc/notifications/TAX_INVOICE_REVERSE_ISSUANCE_GUIDE.md#b-p2-팝빌-웹훅-수신--2026-10-01-구현-기준)를 따른다.

### 2026-10-01 Production 누락 보완 이후 기준

SQL 적용·기존 변경 배포·팝빌 테스트 콘솔 설정은 사용자 완료 보고다. 다음 표는 이후의 Vercel **등록값**이며 이번 코드 보완은 사용자 push/새 배포가 필요하다.

| 설정 | Preview | Production |
| --- | --- | --- |
| `EPOST_USE_PROD` | `false` 유지 | `false` 신규 등록 |
| `POPBILL_WEBHOOK_SECRET` | 테스트용 유지 | 로컬 운영 파일의 별도 키를 Sensitive로 등록 |
| `POPBILL_IS_TEST` | `true` 유지 | 기존 `false` 유지 — 실제 팝빌 환경 |
| `INQUIRY_EMAIL_ENABLED` | `false` 유지 | `false` 유지 |
| `INQUIRY_REALTIME_ENABLED` | `true` 유지 | `false` 유지 |
| 프론트 `NEXT_PUBLIC_STORE_LAUNCH_STATUS` | `preview` 유지 | `preview` 유지 |

Admin의 `BIZ_REG_NO`, `EPOST_KPACKET_APPR_NO`, `EPOST_EMS_APPR_NO`, `SHIPPER_NAME`, `SHIPPER_ADDRESS`, `SHIPPER_CITY`는 각 환경의 기존 로컬 값을 양쪽에 등록했다. 공급자 발급·승인 유효성까지 확인한 것은 아니다. 기존 `EPOST_APPR_NO`는 호환을 위해 보존했다.

- Production의 팝빌 웹훅 설정은 Git 밖의 `/Users/junseoha/.config/blank-seoul/popbill-production-webhook.private.json`에 저장했다. 새 Admin 배포 후 운영 팝빌 사이트에 URL/API Key를 별도로 등록해야 한다.
- 이후 쓰기 보호 구현에서 로컬 `.env.production.local`의 `POPBILL_IS_TEST`도 원격 Production과 같은 **false**로 변경했다. `.env.local`은 true다. 로컬 운영 실행에서 실제 팝빌 모드가 사용되므로 시험 발행은 테스트 DB에 연결된 개발 구성에서 진행한다. 이 파일 변경으로 외부 호출을 실행한 것은 아니다.
- `EPOST_USE_PROD=false`는 우체국 운영 접수 허용을 끈다. 이번 수정은 실제/알 수 없는 등기번호의 취소에도 같은 허용 검사를 적용한다. 기존 문서의 DEV 번호(`MG`/`ML` + 숫자 9개 + `KR`) 취소는 허용한다.
- `CRON_SECRET`을 임의 추가하지 않았다. Admin 일부 worker는 이를 `PIPELINE_SECRET`보다 우선하므로 기존 호출자의 Bearer 값도 함께 바꿔야 한다. 문의 메일을 켤 때 키·스케줄러·실제 발송 시험을 함께 구성한다. GitHub 파이프라인은 현재 코드에서 비활성화돼 있고 외부 cron 서비스 등록은 미확인이다.
- 프론트 `RESEND_WEBHOOK_SECRET`은 양쪽 미등록이다. Resend 해당 endpoint의 signing secret을 받아 등록해야 한다. 임의 생성값이나 `RESEND_API_KEY`로 대신할 수 없다. [공식 서명 검증 안내](https://resend.com/docs/dashboard/webhooks/verify-webhooks-requests)
- 작가 승인·세금계산서·인증서 안내 알림톡 템플릿과 명시적 채널 ID는 미등록이다. 일부 경로는 LMS로 대체하므로 알림 전체가 꺼졌다고 해석하지 않는다. 승인된 템플릿/발신 설정 확인 후 사용한다.
- `SHOPIFY_WEBHOOK_SECRET`은 앱 secret을 사용하는 기존 fallback, 수동 `SHOPIFY_ACCESS_TOKEN`은 OAuth 사용, 시간대·운영 알림 이메일은 코드 기본값 때문에 필수 누락으로 분류하지 않는다. 번역·AI 키는 해당 선택 기능 사용 시 필요하다.
- `STORAGE_*` Supabase 통합 생성 변수는 삭제하지 않았다. 실제 앱의 기본 DB 연결 변수와 구분한다.

**외부 서비스 분리 한계:** Admin의 Resend 자격증명은 조사 당시 Preview/Production에서 동일했다. 문의 메일 플래그는 다른 OTP/알림 메일을 일괄 차단하지 않는다. [우체국 배송 조회](../../blank-seoul-admin/doc/EMS_API/EMS_API_GUIDE.md#kpacket-tracking)는 어드민 운영 연결에서만 켤 수 있고 기본값은 꺼짐이다. 이전 추적 서비스의 배포 키와 외부 웹훅은 별도 해제 대상이다. 팝빌 키 공유는 `POPBILL_IS_TEST` 분기로 API 환경을 나누지만, 이것이 모든 외부 전송을 테스트 처리한다는 뜻은 아니다. 현재 구성은 외부 서비스 전체가 격리된 환경으로 판정하지 않는다.

**키 교체 필요:** 팝빌 클라이언트의 하드코딩 기본 키가 현재 Vercel의 `POPBILL_SECRET_KEY`와 일치했다. 코드에서 제거했으나 Git 이력에 남아 있으므로 팝빌에서 연동 키를 교체한 뒤 Admin 양쪽 로컬 파일과 Vercel Preview/Production에 반영해야 한다. 이 키는 `POPBILL_WEBHOOK_SECRET`과 별개다. 공급자 키 교체는 수행하지 않았다.


### 2026-10-03 일일 주문 요약 설정

사용자 요청(D026)에 따라 주문 자동 알림은 한국 09:00 기준으로 작가별 하루 한 번 종합한다. Admin에서 `20261003_01_artist_order_digest.sql` → `20261003_02_artist_order_digest_batches.sql` → `20261003_03_artist_order_digest_start_at_nine.sql` 순서로 운영·테스트 DB에 직접 적용한 후 배포해야 한다. 01·02를 이미 적용했다면 03만 추가 적용한다. 별도 심사한 **운영** 알림톡 코드 `POPBILL_KAKAO_TEMPLATE_ORDER_DIGEST`를 로컬·Vercel Preview/Production에 등록한다. 미등록이면 주문 공개는 진행하고 자동 알림은 건너뛴다. 예약 호출자는 사용자 선택에 따라 cron-job.org 하나를 사용한다. Production API에는 현재 원격에 등록된 `PIPELINE_SECRET` Bearer 헤더로 호출한다. 2026-10-03 재조회에서 Admin Preview/Production의 `CRON_SECRET`은 없고 `PIPELINE_SECRET`은 있음을 확인했다. 로컬에는 `CRON_SECRET`도 있으므로 로컬 호출에는 그 값이 우선한다. 새 키를 추가하면 기존 호출자 인증이 바뀔 수 있어 임의 추가하지 않는다. 초기 권장 예약 창은 Asia/Seoul 09:00~10:59 매분이며, 집계 기준·준비 시작은 09:00이며, 집계 저장 완료 후 발송한다. 이후 호출은 저장된 남은 묶음과 결과 조회를 이어 처리하며 완료된 묶음을 재발송하지 않는다. Vercel 크론 설정은 제거했고 Preview는 별도 호출 시험이다. 202 응답은 실행 요청 접수이며 실제 발송 결과는 DB·서버 로그에서 확인한다. 같은 인증으로 `?status=1`을 조회하면 실행 없이 준비 수·남은 묶음·접수/전송 결과를 확인한다. 이전 `POPBILL_KAKAO_TEST_PHONES`는 미사용이므로 삭제 가능하다. 01·02 SQL 적용은 사용자 보고 후 필요 테이블·함수 존재를 확인했고 예약은 비활성 등록했다. 후속 03 SQL 실행 완료도 사용자 확인으로 기록했다. 템플릿 승인·변수 등록·배포·실제 수신·예약 활성화는 남아 있다. [알림 적용 순서·예약 한계](../../blank-seoul-admin/doc/notifications/KAKAO_POPBILL_SETUP_AND_OPERATIONS_GUIDE.md#작가별-일일-주문-알림-2026-10-03)를 따른다.

### 2026-10-01 외부 오류 복구 구현의 적용 조건

팝빌 일반 API·SMS/OTP는 공통 모드 검증을 사용하고 Preview/development에서 POPBILL_IS_TEST=false를 차단한다. 개별 isTest 인자는 서버 모드와 같아야 한다. **2026-10-03 사용자 확인에 따른 카카오톡 예외:** 카카오톡은 팝빌 운영 계정·실제 포인트를 사용해야 한다는 안내에 따라 별도 SDK 인스턴스로 항상 운영 API를 호출하도록 보완했다. 세금계산서·계좌 확인·SMS는 기존 모드를 유지한다. 사용자 단순화 요청에 따라 번호 사전 등록 제한을 제거했다. Production·Preview·로컬 모두 입력한 유효한 수신번호로 발송하며 `POPBILL_KAKAO_TEST_PHONES`는 사용하지 않는다. 관리자의 시험 발송은 실제 포인트 차감을 별도 확인한다. 이는 로컬 구현이며 새 배포·실제 수신은 미검증이다. [알림 설정 원본](../../blank-seoul-admin/doc/notifications/KAKAO_POPBILL_SETUP_AND_OPERATIONS_GUIDE.md#카카오톡-api-상품-권한-오류와-적용-설정)을 따른다. 누락 설정/권한 오류를 Mock 성공으로 처리하지 않는다.

새 Vercel 변수는 추가하지 않았다. Admin SQL 01(기적용) → 02(세금계산서 쓰기 보호), 03(배송 반영 작업)을 **새 코드 배포 전에** 각 DB에 수동 적용해야 한다. 프론트 실행 코드는 이번에 변경하지 않았다. 배송 worker는 기존 CRON_SECRET/PIPELINE_SECRET 인증을 사용하며 예약 호출자 설정이 필요하다. [팝빌 적용 원본](../../blank-seoul-admin/doc/notifications/TAX_INVOICE_REVERSE_ISSUANCE_GUIDE.md#세금계산서-쓰기-보호--현재-적용-기준), [배송 복구 원본](../../blank-seoul-admin/doc/logistics/ARTIST_LOGISTICS_WORKFLOW.md#7-배송-완료-외부-반영복구-계약)을 따른다.

### 2026-10-03 Vercel 환경·주문 예약 재검토

사용자 요청으로 Admin/Storefront의 Production·Preview 공통 등록 목록과 dev 기준 내려받은 값을 재조회했다. 네 배포 모두 READY이며 Admin main/dev는 `428ab8e`다. 새 일일 요약 변경은 아직 로컬에 있다. 최초 검토는 읽기 전용이며, 이후 사용자 실행 요청으로 아래 시험 회원 ID의 프로젝트 위치만 수정했다. 기존 예약은 보존했고 후속 실행 요청으로 새 요약 예약만 비활성 등록했다.

- 두 프로젝트 모두 Production은 운영 Supabase `feezosccyvecmrhqrkgl`·운영 Shopify, Preview는 테스트 Supabase `zijvqethklunvydtqmak`·개발 Shopify다. 내려받을 수 있는 Supabase anon/service-role JWT의 프로젝트·역할도 일치한다. 이 대조를 모든 API의 실제 권한 검증으로 해석하지 않는다.
- 같은 환경의 Admin/Storefront 캐시 갱신 키는 같고 Production/Preview 간에는 다르다. 고정 프론트↔어드민 주소도 각 환경에 맞는다. Sensitive 변수는 등록 여부만 확인하며 원문 값 일치까지 확인한 것은 아니다.
- **발견 및 수정 완료:** `POPBILL_TEST_SUPPLIER_USER_ID=thec9rqwertest`가 Storefront Preview에 잘못 등록돼 있어 사용자 실행 요청 후 Admin Preview에 추가하고 Storefront에서 제거했다. Admin dev 기준 값을 내려받아 일치를 확인했고, 원격 재조회에서 Admin Preview에만 존재하며 양쪽 프로젝트의 다른 변수는 변하지 않았음을 확인했다. Admin 로컬 `.env.local`은 이미 같은 값이고 다른 로컬 환경에는 없다. Production에는 등록하지 않았다. 환경변수 저장은 완료됐으며 실제 배포 앱 반영에는 사용자 Preview 재배포가 필요하다.
- 심사중인 일일 요약·세금계산서 템플릿 코드는 아직 원격에 없다. 승인 후 Admin 양쪽의 `POPBILL_KAKAO_TEMPLATE_ORDER_DIGEST=026100000103`, Preview의 `POPBILL_KAKAO_TEMPLATE_TAX_INVOICE=026100000102`, Production의 같은 키 `026100000104`를 연결한다. 기존 `POPBILL_KAKAO_TEMPLATE_ORDER=026090000102`는 아직 단건 시험 코드가 사용하므로 일일 코드로 덮어쓰거나 삭제하지 않는다.
- 당시 Admin의 `POPBILL_IS_TEST`는 Production false/Preview true, `BYPASS_AUTH`는 양쪽 false, `EPOST_USE_PROD`는 양쪽 false였다. `INQUIRY_REALTIME_ENABLED`는 Production false/Preview true, `INQUIRY_EMAIL_ENABLED`는 양쪽 false였다. [현재 문의 알림 기준](#inquiry-kakao-settings)을 참고한다.
- Storefront의 `NEXT_PUBLIC_STORE_LAUNCH_STATUS`는 양쪽 preview다. 배포 환경 이름과 독립된 판매 정책이다. `RESEND_WEBHOOK_SECRET`은 양쪽 미등록으로 메일 이벤트 웹훅을 사용하려면 공급자가 발급한 서명키 등록이 필요하다. 일반 메일 발송 키와 다르며 일일 주문 알림 크론의 필수 변수는 아니다.
- **주문 예약 보존·요약 분리 완료(코드는 미배포):** 기존 `8031098`은 `/api/cron/send-artist-emails`를 종일 30분마다 호출하며, Shopify 동기화 `8440379`와 함께 설정을 그대로 유지했다. 사용자 3시간 공개 요구에 따라 로컬의 기존 GET은 공개만 수행하고, 새 `/api/cron/process-artist-order-digests`가 요약 집계·발송·결과 조회를 수행한다. cron-job.org API로 `8567586` (`BLANK SEOUL Artist Daily Order Digest`)을 Asia/Seoul 09:00~10:59 매분·비활성으로 생성하고 인증 헤더·시간·기존 예약 보존을 재조회했다. 후속 09:00 집계 시작용 03 SQL의 운영·테스트 실행 완료는 사용자 확인으로 기록했고, 사용자 배포·템플릿 승인과 연결·실제 수신 시험 후 활성화한다. [현재 등록값](../../blank-seoul-admin/doc/notifications/KAKAO_POPBILL_SETUP_AND_OPERATIONS_GUIDE.md#cron-joborg-등록값)을 따른다.
- cron-job.org 계정 관리 키는 사용자 요청으로 Admin `.env.local`과 `.env.production.local`에 같은 `CRON_JOB_ORG_API_KEY` 값으로 보관했다. Next.js 실행용 변수가 아니므로 Vercel에는 등록하지 않는다. 예약이 우리 API를 호출할 때 쓰는 `PIPELINE_SECRET`과 구분한다. 계정 관리 키로 실제 예약 목록·상세 읽기 조회를 성공했다.


### 2026-10-03 주문 요약 코드 배포 확인

사용자 push 후 Admin Production/main (`dpl_Beo8sfjqDoH1ipty4HB5bLKmWuvi`)과 Preview/dev (`dpl_6CbZxwjZeM2FrKWuPW8hD7y3UUAQ`) 모두 커밋 `ad29ecb30f047516395048202dbae8317c9ed51d`·READY를 관리 API로 확인했다. 양쪽 새 `/api/cron/process-artist-order-digests?status=1`은 인증 누락·불일치에 401, 정상 배포용 키에 200을 반환했고 작업·묶음은 0건이다. Preview에는 Vercel 보호 우회 헤더를 함께 사용했다. 현재 원격 `PIPELINE_SECRET`은 양쪽 공통 등록이다. 로컬 Preview 키는 원격과 달라 인증에 실패했고 기존 예약의 정상 비공개 헤더로 성공을 확인했다. 키나 원격 설정을 바꾸지 않았다. 주문 공개 API 실행·발송·포인트 사용은 없었다. 요약 예약 `8567586`은 비활성, 기존 두 예약은 활성 상태다. 다음 작업은 [Admin TODO](../../blank-seoul-admin/TODO.md)를 따른다.
