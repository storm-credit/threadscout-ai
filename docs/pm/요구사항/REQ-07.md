---
id: "REQ-07"
title: "승인된 exact·substitute 후보를 공개할 때 시스템은 닫힌 9필드 PublicShowcaseCard만 읽기 전용 /showcase·Open Graph·정적 .zip 번들로 투영하고 만료 시 자동 철회해야 한다."
status: "approved"
priority: "must"
source_loc: "docs/spec/PRODUCT_REQUIREMENTS.md §3 PR-25 L123"
clarifications: []
decided_by: "오너"
decided_at: "2026-12-06"
design: ["A01", "A03", "A20", "A21", "A30", "A40", "A41", "A70", "A81"]
tests: ["TC-05", "TC-11"]
test_commit: "4026115fd39bce1eb523082e2c91f48261b8934f, a2125260dfdcf4fea0fdbcb209a9c69d1c1743fa"
open_issue: "없음"
changes: []
generated_by: pm-render
---
<!-- 생성됨 — 직접 수정 금지 (pm render). 입력은 .pm/*.yaml -->

# REQ-07 승인된 exact·substitute 후보를 공개할 때 시스템은 닫힌 9필드 PublicShowcaseCard만 읽기 전용 /showcase·Open Graph·정적 .zip 번들로 투영하고 만료 시 자동 철회해야 한다.

← [감사점검](../감사점검.md) · [A10 요구사항정의서](../A10.md) · [A11 추적표](../A11.md)

## 1. 원문

- 위치: `docs/spec/PRODUCT_REQUIREMENTS.md §3 PR-25 L123` · 충족 `full` — [원문대조표 열기](../원문대조표.md)

## 2. 질의

- 없음

## 3. 결정

- 확정 권한자·일시: `오너` · `2026-12-06`
- [D-01](../A63.md) 공개 검증 쇼케이스(#NNN) + 단일 루트 포스트 + 쿠팡 파트너스·네이버 쇼핑커넥트 이중 제휴 아키텍처(Option B) 채택 및 비공식 스크래핑 전면 배제 — 상태 `accepted` · 근거 `decision` (`docs/DECISION_LOG.md (2026-11-27 Option B 결정)`)
- [D-02](../A63.md) Node 24 내장 node:sqlite(WAL + STRICT + 한글 자모 NFD FTS5 + 읽기 전용 쇼케이스 핸들) 기본 채택 및 JSON 폴백 유지 — 상태 `accepted` · 근거 `decision` (`docs/DECISION_LOG.md (2026-11-27 SQLite WAL 및 하이브리드 스튜디오 결정)`)

## 4. 설계

- [A01](../A01.md)
- [A03](../A03.md)
- [A20](../A20.md)
- [A21](../A21.md)
- [A30](../A30.md)
- [A40](../A40.md)
- [A41](../A41.md)
- [A70](../A70.md)
- [A81](../A81.md)

## 5. 구현 · 납품

- 구현 코드: [packages/core/src/public-showcase-projector.mjs](../../../packages/core/src/public-showcase-projector.mjs)
- 구현 코드: [packages/core/src/showcase-og-renderer.mjs](../../../packages/core/src/showcase-og-renderer.mjs)
- 구현 코드: [packages/core/src/static-showcase-exporter.mjs](../../../packages/core/src/static-showcase-exporter.mjs)
- 구현 코드: [apps/web/showcase.js](../../../apps/web/showcase.js)
- 운영 납품 대상: [packages/core/src/public-showcase-projector.mjs](../../../packages/core/src/public-showcase-projector.mjs)
- 운영 납품 대상: [packages/core/src/showcase-og-renderer.mjs](../../../packages/core/src/showcase-og-renderer.mjs)
- 운영 납품 대상: [packages/core/src/static-showcase-exporter.mjs](../../../packages/core/src/static-showcase-exporter.mjs)
- 운영 납품 대상: [apps/web/showcase.html](../../../apps/web/showcase.html)
- 운영 납품 대상: [apps/web/showcase.js](../../../apps/web/showcase.js)
- 작업: [WBS T01](../A12.md) 마스터 스펙 v1.1·고정 6에이전트 하네스·Option B SQLite WAL 및 스튜디오 기반 구축 (`완료`)
- 작업: [WBS T03](../A12.md) 운영자 인증·표면 격리, 상업 퍼널 #NNN 단조 예약 및 동적 OG·Slide-2 카드 내보내기 (`완료`)
- 작업: [WBS T04](../A12.md) 6+ 보관함 도달성·SHA-256 상태 백업/복원 및 정적 /showcase .zip 번들 내보내기 (`완료`)
- 작업: [WBS T09](../A12.md) 정적 /showcase 외부 무료 호스팅 배포 스모크 및 쿠팡·네이버 수동 제휴 실전 운영 리허설 (`진행/대기`)

## 6. 시험

- [TC-05](../A30.md) 오프셋 0 대가성 고지·원본 쇼핑몰 URL 차단·BS-60 비영리 영구 잠금·닫힌 9필드 /showcase·OG·정적 .zip 검증 — 결과 `pass` · `@a2125260dfdcf4fea0fdbcb209a9c69d1c1743fa` · 시험코드 [tests/static-showcase-and-maos-023.test.mjs](../../../tests/static-showcase-and-maos-023.test.mjs) · 증빙 [docs/IMPLEMENTATION_STATUS.md](../../../docs/IMPLEMENTATION_STATUS.md)
- [TC-11](../A30.md) 정적 /showcase 외부 무료 호스팅 또는 컨테이너 배포 직후 60초 운영 스모크 검증 — 결과 `pass` · `@4026115fd39bce1eb523082e2c91f48261b8934f` · 시험코드 [scripts/export-static-showcase.mjs](../../../scripts/export-static-showcase.mjs) · 증빙 [docs/DEPLOYMENT_GUIDE.md](../../../docs/DEPLOYMENT_GUIDE.md)

## 7. 운영 전 미결

- 없음

## 8. 변경 이력

- 없음
