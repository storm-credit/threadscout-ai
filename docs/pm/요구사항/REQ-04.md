---
id: "REQ-04"
title: "초안을 생성하고 검수할 때 시스템은 4개의 전략 각도와 1대1 대응하는 500자 이하·문단당 200자 이하 한국어 초안(존댓말·평서체)을 만들고 Guardian 16규칙으로 AI투와 무근거 체험 표현을 차단해야 한다."
status: "approved"
priority: "must"
source_loc: "docs/spec/PRODUCT_REQUIREMENTS.md §3 PR-07 L51"
clarifications: []
decided_by: "오너"
decided_at: "2026-12-07"
design: ["A01", "A03", "A20", "A21", "A30", "A40", "A41", "A50", "A81"]
tests: ["TC-04"]
test_commit: "a2125260dfdcf4fea0fdbcb209a9c69d1c1743fa"
open_issue: "없음"
changes: []
generated_by: pm-render
---
<!-- 생성됨 — 직접 수정 금지 (pm render). 입력은 .pm/*.yaml -->

# REQ-04 초안을 생성하고 검수할 때 시스템은 4개의 전략 각도와 1대1 대응하는 500자 이하·문단당 200자 이하 한국어 초안(존댓말·평서체)을 만들고 Guardian 16규칙으로 AI투와 무근거 체험 표현을 차단해야 한다.

← [감사점검](../감사점검.md) · [A10 요구사항정의서](../A10.md) · [A11 추적표](../A11.md)

## 1. 원문

- 위치: `docs/spec/PRODUCT_REQUIREMENTS.md §3 PR-07 L51` · 충족 `full` — [원문대조표 열기](../원문대조표.md)

## 2. 질의

- 없음

## 3. 결정

- 확정 권한자·일시: `오너` · `2026-12-07`
- [D-03](../A63.md) 공용 storm-credit/novel-writing-skills 정본 기반 결정론적 한국어 카피 엔진 및 16규칙 Guardian 게이트 채택(Slice L) — 상태 `accepted` · 근거 `decision` (`docs/DECISION_LOG.md (2026-12-07 Slice L 결정)`)

## 4. 설계

- [A01](../A01.md)
- [A03](../A03.md)
- [A20](../A20.md)
- [A21](../A21.md)
- [A30](../A30.md)
- [A40](../A40.md)
- [A41](../A41.md)
- [A50](../A50.md)
- [A81](../A81.md)

## 5. 구현 · 납품

- 구현 코드: [packages/core/src/korean-copy-engine.mjs](../../../packages/core/src/korean-copy-engine.mjs)
- 구현 코드: [packages/core/src/guardian-checks.mjs](../../../packages/core/src/guardian-checks.mjs)
- 운영 납품 대상: [packages/core/src/korean-copy-engine.mjs](../../../packages/core/src/korean-copy-engine.mjs)
- 운영 납품 대상: [packages/core/src/guardian-checks.mjs](../../../packages/core/src/guardian-checks.mjs)
- 작업: [WBS T05](../A12.md) 공용 novel-writing-skills 한국어 카피·16규칙 Guardian 및 Slide-1 실사진 커버·원클릭 준비 구현 (`완료`)

## 6. 시험

- [TC-04](../A30.md) novel-writing-skills 기반 한국어 4각도 카피 엔진(존댓말/평서체) 및 16규칙 Guardian AI투·체험어 검수 — 결과 `pass` · `@a2125260dfdcf4fea0fdbcb209a9c69d1c1743fa` · 시험코드 [tests/novelist-korean-copy-audit.test.mjs](../../../tests/novelist-korean-copy-audit.test.mjs) · 증빙 [docs/IMPLEMENTATION_STATUS.md](../../../docs/IMPLEMENTATION_STATUS.md)

## 7. 운영 전 미결

- 없음

## 8. 변경 이력

- 없음
