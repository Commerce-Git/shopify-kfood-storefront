<!-- BEGIN:platform-direction -->
# Blank Seoul 스토어프런트

한국에서 제조한 상품을 한국에서 출고한다. [어드민](../blank-seoul-admin/doc/00_MASTER_INDEX.md)과 함께 하나의 플랫폼을 운영한다.

[플랫폼 목표](docs/platform-analysis/PROJECT_DIRECTION.md#1-목적과-프로젝트-범위)를 바탕으로 독립적으로 판단한다. 사용자 제안, 기존 설계, 과거 결정도 재검토하고 근거와 함께 대안을 제시할 수 있다. 확정된 정책, 제안, 검증 결과를 구분한다.

결정과 검증 기록은 [주제별 원본](docs/platform-analysis/README.md)에 남긴다. 가격·재고·보장 조건과 버튼 문구는 실제 제공 내용에 맞춘다.

[구독과 문의 안내](emails/EMAIL_PIPELINE.md#email-consent) · [환경과 인증](docs/environment-isolation.md#cli-identity)

## 실행 범위

- 이 저장소의 Supabase SQL·마이그레이션 실행, Git push와 배포는 사용자가 맡는다.
- 관련 저장소나 과거 브리지 기록만으로 작업 권한이 확대되지 않는다. 인증값은 출력하거나 저장소에 기록하지 않는다.
<!-- END:platform-direction -->

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
