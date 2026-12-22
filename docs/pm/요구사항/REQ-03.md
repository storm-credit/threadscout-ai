---
id: "REQ-03"
title: "후보 근거를 검증할 때 Verifier는 독립 출처 원천 단위로 exact·likely·substitute·unresolved를 판정하고 퍼블릭 피겨 2축(G0~G4, R0~R5)과 미디어 게시 권리 폴백을 강제해야 한다."
status: "approved"
priority: "must"
source_loc: "docs/spec/PRODUCT_REQUIREMENTS.md §3 PR-17 L91"
clarifications: []
decided_by: "오너"
decided_at: "2026-11-27"
design: ["A01", "A03", "A20", "A21", "A30", "A40"]
tests: ["TC-03"]
test_commit: "a2125260dfdcf4fea0fdbcb209a9c69d1c1743fa"
open_issue: "없음"
changes: []
generated_by: pm-render
---
<!-- 생성됨 — 직접 수정 금지 (pm render). 입력은 .pm/*.yaml -->

# REQ-03 후보 근거를 검증할 때 Verifier는 독립 출처 원천 단위로 exact·likely·substitute·unresolved를 판정하고 퍼블릭 피겨 2축(G0~G4, R0~R5)과 미디어 게시 권리 폴백을 강제해야 한다.

← [감사점검](../감사점검.md) · [A10 요구사항정의서](../A10.md) · [A11 추적표](../A11.md)

## 1. 원문

- 위치: `docs/spec/PRODUCT_REQUIREMENTS.md §3 PR-17 L91` · 충족 `full` — [원문대조표 열기](../원문대조표.md)

## 2. 질의

- 없음

## 3. 결정

- 확정 권한자·일시: `오너` · `2026-11-27`

## 4. 설계

- [A01](../A01.md)
- [A03](../A03.md)
- [A20](../A20.md)
- [A21](../A21.md)
- [A30](../A30.md)
- [A40](../A40.md)

## 5. 구현 · 납품

- 구현 코드: [packages/core/src/product-matching.mjs](../../../packages/core/src/product-matching.mjs)
- 구현 코드: [packages/core/src/issue-media-governance.mjs](../../../packages/core/src/issue-media-governance.mjs)
- 구현 코드: [packages/orchestra/src/candidate-evidence.mjs](../../../packages/orchestra/src/candidate-evidence.mjs)
- 운영 납품 대상: [packages/core/src/product-matching.mjs](../../../packages/core/src/product-matching.mjs)
- 운영 납품 대상: [packages/core/src/issue-media-governance.mjs](../../../packages/core/src/issue-media-governance.mjs)
- 운영 납품 대상: [packages/orchestra/src/candidate-evidence.mjs](../../../packages/orchestra/src/candidate-evidence.mjs)
- 작업: [WBS T02](../A12.md) 단일 포스트 퍼블리셔·예약 큐·수익 학습 및 퍼블릭 피겨 2축·미디어 권리·Floor Guard 구축 (`완료`)

## 6. 시험

- [TC-03](../A30.md) 퍼블릭 피겨 2축(G0~G4 x R0~R5)·발견/게시 미디어 권리 폴백 및 Floor Guard 거버넌스 검증 — 결과 `pass` · `@a2125260dfdcf4fea0fdbcb209a9c69d1c1743fa` · 시험코드 [tests/issue-media-and-floor-guard.test.mjs](../../../tests/issue-media-and-floor-guard.test.mjs) · 증빙 [docs/IMPLEMENTATION_STATUS.md](../../../docs/IMPLEMENTATION_STATUS.md)

## 7. 운영 전 미결

- 없음

## 8. 변경 이력

- 없음
