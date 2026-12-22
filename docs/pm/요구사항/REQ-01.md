---
id: "REQ-01"
title: "기회 인박스를 조회할 때 시스템은 기회 점수와 근거 준비도·위험도·신선도를 분리해 상위 5개 이하 카드와 6번째 이후 보관함 및 오너 억제 규칙을 제공해야 한다."
status: "approved"
priority: "must"
source_loc: "docs/spec/PRODUCT_REQUIREMENTS.md §3 PR-15 L83"
clarifications: []
decided_by: "오너"
decided_at: "2026-12-01"
design: ["A01", "A03", "A04", "A20", "A21", "A30", "A40", "A41", "A50", "A70", "A81"]
tests: ["TC-02", "TC-12", "TC-14"]
test_commit: "a2125260dfdcf4fea0fdbcb209a9c69d1c1743fa, b9cbbd215ddfccfb061f7b1c6015538b18f5e65e, cb064532b149dae3be2a2f3e56b57bbd6c05d4c6"
open_issue: "없음"
changes: []
generated_by: pm-render
---
<!-- 생성됨 — 직접 수정 금지 (pm render). 입력은 .pm/*.yaml -->

# REQ-01 기회 인박스를 조회할 때 시스템은 기회 점수와 근거 준비도·위험도·신선도를 분리해 상위 5개 이하 카드와 6번째 이후 보관함 및 오너 억제 규칙을 제공해야 한다.

← [감사점검](../감사점검.md) · [A10 요구사항정의서](../A10.md) · [A11 추적표](../A11.md)

## 1. 원문

- 위치: `docs/spec/PRODUCT_REQUIREMENTS.md §3 PR-15 L83` · 충족 `full` — [원문대조표 열기](../원문대조표.md)

## 2. 질의

- [RQ-02](../맹점과브레인스토밍.md) — 역질문 `answered`

## 3. 결정

- 확정 권한자·일시: `오너` · `2026-12-01`
- [D-07](../A63.md) 웹 스튜디오 세그먼트 캡처 모달 내 Scout 6신호 일괄 관찰 선별 UI(scout-batch-parser.js) 연결 및 .gitattributes(eol=lf) 정규화(Slice P) — 상태 `accepted` · 근거 `decision` (`docs/DECISION_LOG.md (2026-12-22 Slice P 웹 스튜디오 Scout 일괄 선별 UI 결정)`)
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
- [A50](../A50.md)
- [A70](../A70.md)
- [A81](../A81.md)

## 5. 구현 · 납품

- 구현 코드: [packages/core/src/candidate-ranking.mjs](../../../packages/core/src/candidate-ranking.mjs)
- 구현 코드: [apps/web/candidate-suppression.mjs](../../../apps/web/candidate-suppression.mjs)
- 구현 코드: [apps/web/candidate-suppression-store.mjs](../../../apps/web/candidate-suppression-store.mjs)
- 구현 코드: [apps/web/candidate-dedupe.mjs](../../../apps/web/candidate-dedupe.mjs)
- 운영 납품 대상: [packages/core/src/candidate-ranking.mjs](../../../packages/core/src/candidate-ranking.mjs)
- 운영 납품 대상: [apps/web/candidate-suppression.mjs](../../../apps/web/candidate-suppression.mjs)
- 운영 납품 대상: [apps/web/candidate-suppression-store.mjs](../../../apps/web/candidate-suppression-store.mjs)
- 운영 납품 대상: [apps/web/candidate-dedupe.mjs](../../../apps/web/candidate-dedupe.mjs)
- 작업: [WBS T01](../A12.md) 마스터 스펙 v1.1·고정 6에이전트 하네스·Option B SQLite WAL 및 스튜디오 기반 구축 (`완료`)
- 작업: [WBS T04](../A12.md) 6+ 보관함 도달성·SHA-256 상태 백업/복원 및 정적 /showcase .zip 번들 내보내기 (`완료`)

## 6. 시험

- [TC-02](../A30.md) 기회 인박스 5카드 분리·오너 4축 억제(AT-14)·후보 중복 억제·6+ 보관함 도달성 및 백업/복원 검증 — 결과 `pass` · `@a2125260dfdcf4fea0fdbcb209a9c69d1c1743fa` · 시험코드 [tests/operator-archive-and-backup-safety.test.mjs](../../../tests/operator-archive-and-backup-safety.test.mjs) · 증빙 [docs/IMPLEMENTATION_STATUS.md](../../../docs/IMPLEMENTATION_STATUS.md)
- [TC-12](../A30.md) 웹 스튜디오 Scout 6신호 일괄 관찰 선별 UI·fail-closed 파서·표면 격리(public_showcase 403)·360x740/1440x900 실브라우저 E2E 및 LF 정규화 검증 — 결과 `pass` · `@b9cbbd215ddfccfb061f7b1c6015538b18f5e65e` · 시험코드 [tests/scout-batch-intake-ui.test.mjs](../../../tests/scout-batch-intake-ui.test.mjs) · 증빙 [docs/IMPLEMENTATION_STATUS.md](../../../docs/IMPLEMENTATION_STATUS.md)
- [TC-14](../A30.md) 오퍼레이터 스튜디오 상단 4버튼 클릭 필터·비예시 후보 시 예시/거절 기본 숨김·오프셋 0 [광고] 검증 Threads Web-Intent 원클릭 컴포저 및 3종 표면 격리 검증 — 결과 `pass` · `@cb064532b149dae3be2a2f3e56b57bbd6c05d4c6` · 시험코드 [tests/studio-ux-and-threads-publish.test.mjs](../../../tests/studio-ux-and-threads-publish.test.mjs) · 증빙 [docs/IMPLEMENTATION_STATUS.md](../../../docs/IMPLEMENTATION_STATUS.md)

## 7. 운영 전 미결

- 없음

## 8. 변경 이력

- 없음
