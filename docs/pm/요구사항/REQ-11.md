---
id: "REQ-11"
title: "SQLite 영속 저장소와 후보 생애주기 예산을 기록할 때 시스템은 STRICT·WAL·busy_timeout=5000·BEGIN IMMEDIATE 동시성 바닥선과 정수 최소단위 화폐 컬럼(INTEGER 마이크로원 + currency_code) 및 무중단 마이그레이션 롤백을 보장해야 한다."
status: "approved"
priority: "must"
source_loc: "docs/spec/PRODUCT_REQUIREMENTS.md §4 NFR-13 L181"
clarifications: []
decided_by: "오너"
decided_at: "2026-12-22"
design: ["A01", "A03", "A04", "A20", "A21", "A30", "A40", "A50", "A70", "A81"]
tests: ["TC-09"]
test_commit: "6f6af1ca77347d62a325968955100d3544f87277"
open_issue: "없음"
changes: []
generated_by: pm-render
---
<!-- 생성됨 — 직접 수정 금지 (pm render). 입력은 .pm/*.yaml -->

# REQ-11 SQLite 영속 저장소와 후보 생애주기 예산을 기록할 때 시스템은 STRICT·WAL·busy_timeout=5000·BEGIN IMMEDIATE 동시성 바닥선과 정수 최소단위 화폐 컬럼(INTEGER 마이크로원 + currency_code) 및 무중단 마이그레이션 롤백을 보장해야 한다.

← [감사점검](../감사점검.md) · [A10 요구사항정의서](../A10.md) · [A11 추적표](../A11.md)

## 1. 원문

- 위치: `docs/spec/PRODUCT_REQUIREMENTS.md §4 NFR-13 L181` · 충족 `full` — [원문대조표 열기](../원문대조표.md)

## 2. 질의

- [RQ-01](../맹점과브레인스토밍.md) — 역질문 `answered`
- [RQ-03](../맹점과브레인스토밍.md) — 역질문 `answered`
- [RQ-04](../맹점과브레인스토밍.md) — 역질문 `answered`

## 3. 결정

- 확정 권한자·일시: `오너` · `2026-12-22`
- [D-02](../A63.md) Node 24 내장 node:sqlite(WAL + STRICT + 한글 자모 NFD FTS5 + 읽기 전용 쇼케이스 핸들) 기본 채택 및 JSON 폴백 유지 — 상태 `accepted` · 근거 `decision` (`docs/DECISION_LOG.md (2026-11-27 SQLite WAL 및 하이브리드 스튜디오 결정)`)
- [D-05](../A63.md) pm-core v0.8(hybrid + internal, data_tier internal, obsidian_hubs) 온보딩 분리 커밋 직후 Slice N(DBA 화폐 INTEGER 마이그레이션·busy_timeout + SRE /healthz·/readyz·마스킹 trace_id 로깅) 즉시 실행 — 상태 `accepted` · 근거 `decision` (`.pm/discovery.yaml (RQ-01~04 및 BS-02 채택 응답)`)

## 4. 설계

- [A01](../A01.md)
- [A03](../A03.md)
- [A04](../A04.md)
- [A20](../A20.md)
- [A21](../A21.md)
- [A30](../A30.md)
- [A40](../A40.md)
- [A50](../A50.md)
- [A70](../A70.md)
- [A81](../A81.md)
- 화면 요건: 없음 (비화면 요구)

## 5. 구현 · 납품

- 구현 코드: [packages/database/src/sqlite-store.mjs](../../../packages/database/src/sqlite-store.mjs)
- 구현 코드: [packages/orchestra/src/model-runtime.mjs](../../../packages/orchestra/src/model-runtime.mjs)
- 구현 코드: [apps/web/application-state.mjs](../../../apps/web/application-state.mjs)
- 구현 코드: [packages/core/src/state-backup-service.mjs](../../../packages/core/src/state-backup-service.mjs)
- 운영 납품 대상: [packages/database/src/sqlite-store.mjs](../../../packages/database/src/sqlite-store.mjs)
- 운영 납품 대상: [packages/orchestra/src/model-runtime.mjs](../../../packages/orchestra/src/model-runtime.mjs)
- 운영 납품 대상: [apps/web/application-state.mjs](../../../apps/web/application-state.mjs)
- 운영 납품 대상: [packages/core/src/state-backup-service.mjs](../../../packages/core/src/state-backup-service.mjs)
- 작업: [WBS T07](../A12.md) Slice N-1 — SQLite 화폐 정수 최소단위(INTEGER 마이크로원) 무중단 마이그레이션·롤백 시험 및 busy_timeout=5000 적용 (`완료`)

## 6. 시험

- [TC-09](../A30.md) SQLite lifecycle_budgets 화폐 INTEGER 마이크로원 무중단 마이그레이션(up→seed→down→up) 및 busy_timeout=5000 검증 — 결과 `pass` · `@6f6af1ca77347d62a325968955100d3544f87277` · 시험코드 [tests/dba-sre-production-hardening.test.mjs](../../../tests/dba-sre-production-hardening.test.mjs) · 증빙 [docs/IMPLEMENTATION_STATUS.md](../../../docs/IMPLEMENTATION_STATUS.md)

## 7. 운영 전 미결

- 없음

## 8. 변경 이력

- 없음
