---
id: "REQ-12"
title: "HTTP 서비스를 운영할 때 서버는 DB·외부 호출이 0건인 생존 프로브(/healthz)와 저장소·인증 준비 상태를 점검하는 준비 프로브(/readyz)를 분리하고 trace_id 기반 비밀값 마스킹 구조화 JSON 로그를 남겨야 한다."
status: "approved"
priority: "must"
source_loc: "docs/spec/PRODUCT_REQUIREMENTS.md §4 NFR-04 L145"
clarifications: []
decided_by: "오너"
decided_at: "2026-12-22"
design: ["A01", "A03", "A04", "A20", "A21", "A30", "A40", "A50", "A70", "A81"]
tests: ["TC-10", "TC-11"]
test_commit: "미기록"
open_issue: "GAP-02 — a212526 기준 /api/health 호출 전 ensureInitialized()가 실행되어 프로브가 분리되지 않았고 trace_id 마스킹 로거가 없어 Slice N(T08)에서 구현한다.; GAP-02(open)"
changes: []
generated_by: pm-render
---
<!-- 생성됨 — 직접 수정 금지 (pm render). 입력은 .pm/*.yaml -->

# REQ-12 HTTP 서비스를 운영할 때 서버는 DB·외부 호출이 0건인 생존 프로브(/healthz)와 저장소·인증 준비 상태를 점검하는 준비 프로브(/readyz)를 분리하고 trace_id 기반 비밀값 마스킹 구조화 JSON 로그를 남겨야 한다.

← [감사점검](../감사점검.md) · [A10 요구사항정의서](../A10.md) · [A11 추적표](../A11.md)

## 1. 원문

- 위치: `docs/spec/PRODUCT_REQUIREMENTS.md §4 NFR-04 L145` · 충족 `partial` — [원문대조표 열기](../원문대조표.md)

## 2. 질의

- [RQ-01](../맹점과브레인스토밍.md) — 역질문 `answered`
- [RQ-04](../맹점과브레인스토밍.md) — 역질문 `answered`

## 3. 결정

- 확정 권한자·일시: `오너` · `2026-12-22`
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

- 구현 코드: [apps/web/server.mjs](../../../apps/web/server.mjs)
- 운영 납품 대상: [apps/web/server.mjs](../../../apps/web/server.mjs)
- 작업: [WBS T08](../A12.md) Slice N-2 — 무-I/O 생존(/healthz) vs DB 준비(/readyz) 프로브 분리 및 trace_id 마스킹 구조화 로깅 구현 (`진행/대기`)

## 6. 시험

- [TC-10](../A30.md) 무-I/O 생존(/healthz) vs DB 준비(/readyz) 프로브 분리 및 trace_id 비밀값 마스킹 구조화 로그 검증 — 결과 `not_run`
- [TC-11](../A30.md) 정적 /showcase 외부 무료 호스팅 또는 컨테이너 배포 직후 60초 운영 스모크 검증 — 결과 `not_run`

## 7. 운영 전 미결

- GAP-02 — a212526 기준 /api/health 호출 전 ensureInitialized()가 실행되어 프로브가 분리되지 않았고 trace_id 마스킹 로거가 없어 Slice N(T08)에서 구현한다.
- [GAP-02](../갭분석.md) HTTP 서버가 단일 /api/health 처리 전 ensureInitialized()로 저장소를 열어 무-I/O 생존(/healthz)과 DB 준비(/readyz) 프로브가 분리되지 않았고 trace_id 마스킹 구조화 로그가 없음 (`open`)

## 8. 변경 이력

- 없음
