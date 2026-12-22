---
id: "REQ-06"
title: "제휴 수익화 표면이나 쇼케이스 지시문을 포함할 때 시스템은 유니코드 오프셋 0의 법정 고지문과 정식 제휴 추적 URL을 강제하고 미고지 발행 후 참조 카드를 비영리로 영구 잠가야 한다."
status: "approved"
priority: "must"
source_loc: "docs/spec/PRODUCT_REQUIREMENTS.md §3 PR-26 L127"
clarifications: []
decided_by: "오너"
decided_at: "2026-11-27"
design: ["A01", "A03", "A04", "A20", "A21", "A30", "A40", "A41", "A70", "A81"]
tests: ["TC-05", "TC-14"]
test_commit: "a2125260dfdcf4fea0fdbcb209a9c69d1c1743fa, cb064532b149dae3be2a2f3e56b57bbd6c05d4c6"
open_issue: "없음"
changes: []
generated_by: pm-render
---
<!-- 생성됨 — 직접 수정 금지 (pm render). 입력은 .pm/*.yaml -->

# REQ-06 제휴 수익화 표면이나 쇼케이스 지시문을 포함할 때 시스템은 유니코드 오프셋 0의 법정 고지문과 정식 제휴 추적 URL을 강제하고 미고지 발행 후 참조 카드를 비영리로 영구 잠가야 한다.

← [감사점검](../감사점검.md) · [A10 요구사항정의서](../A10.md) · [A11 추적표](../A11.md)

## 1. 원문

- 위치: `docs/spec/PRODUCT_REQUIREMENTS.md §3 PR-26 L127` · 충족 `full` — [원문대조표 열기](../원문대조표.md)

## 2. 질의

- 없음

## 3. 결정

- 확정 권한자·일시: `오너` · `2026-11-27`
- [D-01](../A63.md) 공개 검증 쇼케이스(#NNN) + 단일 루트 포스트 + 쿠팡 파트너스·네이버 쇼핑커넥트 이중 제휴 아키텍처(Option B) 채택 및 비공식 스크래핑 전면 배제 — 상태 `accepted` · 근거 `decision` (`docs/DECISION_LOG.md (2026-11-27 Option B 결정)`)
- [D-09](../A63.md) 오퍼레이터 스튜디오 상단 4버튼 클릭 필터·비예시 후보 시 예시/거절 기본 숨김·영문 헤더 한국어 정리 및 3단계 Threads Web-Intent 원클릭 발행 컴포저 채택(Slice R) — 상태 `accepted` · 근거 `decision` (`docs/DECISION_LOG.md (2026-12-22 Slice R 스튜디오 필터 및 쓰레드 원클릭 컴포저 결정)`)

## 4. 설계

- [A01](../A01.md)
- [A03](../A03.md)
- [A04](../A04.md)
- [A20](../A20.md)
- [A21](../A21.md)
- [A30](../A30.md)
- [A40](../A40.md)
- [A41](../A41.md)
- [A70](../A70.md)
- [A81](../A81.md)

## 5. 구현 · 납품

- 구현 코드: [packages/core/src/affiliate-yield-service.mjs](../../../packages/core/src/affiliate-yield-service.mjs)
- 구현 코드: [packages/core/src/guardian-checks.mjs](../../../packages/core/src/guardian-checks.mjs)
- 구현 코드: [packages/database/src/sqlite-store.mjs](../../../packages/database/src/sqlite-store.mjs)
- 운영 납품 대상: [packages/core/src/affiliate-yield-service.mjs](../../../packages/core/src/affiliate-yield-service.mjs)
- 운영 납품 대상: [packages/core/src/guardian-checks.mjs](../../../packages/core/src/guardian-checks.mjs)
- 운영 납품 대상: [packages/database/src/sqlite-store.mjs](../../../packages/database/src/sqlite-store.mjs)
- 작업: [WBS T03](../A12.md) 운영자 인증·표면 격리, 상업 퍼널 #NNN 단조 예약 및 동적 OG·Slide-2 카드 내보내기 (`완료`)
- 작업: [WBS T09](../A12.md) 정적 /showcase 외부 무료 호스팅 배포 스모크 및 쿠팡·네이버 수동 제휴 실전 운영 리허설 (`진행/대기`)

## 6. 시험

- [TC-05](../A30.md) 오프셋 0 대가성 고지·원본 쇼핑몰 URL 차단·BS-60 비영리 영구 잠금·닫힌 9필드 /showcase·OG·정적 .zip 검증 — 결과 `pass` · `@a2125260dfdcf4fea0fdbcb209a9c69d1c1743fa` · 시험코드 [tests/static-showcase-and-maos-023.test.mjs](../../../tests/static-showcase-and-maos-023.test.mjs) · 증빙 [docs/IMPLEMENTATION_STATUS.md](../../../docs/IMPLEMENTATION_STATUS.md)
- [TC-14](../A30.md) 오퍼레이터 스튜디오 상단 4버튼 클릭 필터·비예시 후보 시 예시/거절 기본 숨김·오프셋 0 [광고] 검증 Threads Web-Intent 원클릭 컴포저 및 3종 표면 격리 검증 — 결과 `pass` · `@cb064532b149dae3be2a2f3e56b57bbd6c05d4c6` · 시험코드 [tests/studio-ux-and-threads-publish.test.mjs](../../../tests/studio-ux-and-threads-publish.test.mjs) · 증빙 [docs/IMPLEMENTATION_STATUS.md](../../../docs/IMPLEMENTATION_STATUS.md)

## 7. 운영 전 미결

- 없음

## 8. 변경 이력

- 없음
