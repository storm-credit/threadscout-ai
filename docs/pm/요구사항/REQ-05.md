---
id: "REQ-05"
title: "상태 변경 명령을 처리할 때 서버는 expectedRevision 비교(CAS)와 requestId 지문 멱등성을 검증하고 근거·초안 변경 시 기존 승인과 예약을 즉시 stale로 무효화해야 한다."
status: "approved"
priority: "must"
source_loc: "docs/spec/PRODUCT_REQUIREMENTS.md §3 PR-20 L103"
clarifications: []
decided_by: "오너"
decided_at: "2026-12-13"
design: ["A01", "A03", "A04", "A20", "A21", "A30", "A40", "A70", "A81"]
tests: ["TC-01", "TC-02"]
test_commit: "a2125260dfdcf4fea0fdbcb209a9c69d1c1743fa, c98cc340cfb6f3408ada48a42984c9293a01581f"
open_issue: "없음"
changes: []
generated_by: pm-render
---
<!-- 생성됨 — 직접 수정 금지 (pm render). 입력은 .pm/*.yaml -->

# REQ-05 상태 변경 명령을 처리할 때 서버는 expectedRevision 비교(CAS)와 requestId 지문 멱등성을 검증하고 근거·초안 변경 시 기존 승인과 예약을 즉시 stale로 무효화해야 한다.

← [감사점검](../감사점검.md) · [A10 요구사항정의서](../A10.md) · [A11 추적표](../A11.md)

## 1. 원문

- 위치: `docs/spec/PRODUCT_REQUIREMENTS.md §3 PR-20 L103` · 충족 `full` — [원문대조표 열기](../원문대조표.md)

## 2. 질의

- [RQ-02](../맹점과브레인스토밍.md) — 역질문 `answered`

## 3. 결정

- 확정 권한자·일시: `오너` · `2026-12-13`
- [D-02](../A63.md) Node 24 내장 node:sqlite(WAL + STRICT + 한글 자모 NFD FTS5 + 읽기 전용 쇼케이스 핸들) 기본 채택 및 JSON 폴백 유지 — 상태 `accepted` · 근거 `decision` (`docs/DECISION_LOG.md (2026-11-27 SQLite WAL 및 하이브리드 스튜디오 결정)`)

## 4. 설계

- [A01](../A01.md)
- [A03](../A03.md)
- [A04](../A04.md)
- [A20](../A20.md)
- [A21](../A21.md)
- [A30](../A30.md)
- [A40](../A40.md)
- [A70](../A70.md)
- [A81](../A81.md)
- 화면 요건: 없음 (비화면 요구)

## 5. 구현 · 납품

- 구현 코드: [apps/web/application-state.mjs](../../../apps/web/application-state.mjs)
- 구현 코드: [apps/web/locked-application-store.mjs](../../../apps/web/locked-application-store.mjs)
- 구현 코드: [packages/core/src/provenance-lineage.mjs](../../../packages/core/src/provenance-lineage.mjs)
- 운영 납품 대상: [apps/web/application-state.mjs](../../../apps/web/application-state.mjs)
- 운영 납품 대상: [apps/web/locked-application-store.mjs](../../../apps/web/locked-application-store.mjs)
- 운영 납품 대상: [packages/core/src/provenance-lineage.mjs](../../../packages/core/src/provenance-lineage.mjs)
- 작업: [WBS T01](../A12.md) 마스터 스펙 v1.1·고정 6에이전트 하네스·Option B SQLite WAL 및 스튜디오 기반 구축 (`완료`)

## 6. 시험

- [TC-01](../A30.md) 탄력적 경계 기반 오케스트라 계약(boundaryBasis·노드당 <=5 도구)·18도구 ToolBroker·웹 Scout 인테이크·Spike 0(F01~F28) 및 CAS 무효화 검증 — 결과 `pass` · `@c98cc340cfb6f3408ada48a42984c9293a01581f` · 시험코드 [tests/orchestra-boundary-rightsizing.test.mjs](../../../tests/orchestra-boundary-rightsizing.test.mjs) · 증빙 [docs/IMPLEMENTATION_STATUS.md](../../../docs/IMPLEMENTATION_STATUS.md)
- [TC-02](../A30.md) 기회 인박스 5카드 분리·오너 4축 억제(AT-14)·후보 중복 억제·6+ 보관함 도달성 및 백업/복원 검증 — 결과 `pass` · `@a2125260dfdcf4fea0fdbcb209a9c69d1c1743fa` · 시험코드 [tests/operator-archive-and-backup-safety.test.mjs](../../../tests/operator-archive-and-backup-safety.test.mjs) · 증빙 [docs/IMPLEMENTATION_STATUS.md](../../../docs/IMPLEMENTATION_STATUS.md)

## 7. 운영 전 미결

- 없음

## 8. 변경 이력

- 없음
