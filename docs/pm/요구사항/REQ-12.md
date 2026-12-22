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
tests: ["TC-10", "TC-11", "TC-13"]
test_commit: "4026115fd39bce1eb523082e2c91f48261b8934f, 6f6af1ca77347d62a325968955100d3544f87277, e7b798933b7c521860b656c3b12988b6043b83a0"
open_issue: "없음"
changes: []
generated_by: pm-render
---
<!-- 생성됨 — 직접 수정 금지 (pm render). 입력은 .pm/*.yaml -->

# REQ-12 HTTP 서비스를 운영할 때 서버는 DB·외부 호출이 0건인 생존 프로브(/healthz)와 저장소·인증 준비 상태를 점검하는 준비 프로브(/readyz)를 분리하고 trace_id 기반 비밀값 마스킹 구조화 JSON 로그를 남겨야 한다.

← [감사점검](../감사점검.md) · [A10 요구사항정의서](../A10.md) · [A11 추적표](../A11.md)

## 1. 원문

- 위치: `docs/spec/PRODUCT_REQUIREMENTS.md §4 NFR-04 L145` · 충족 `full` — [원문대조표 열기](../원문대조표.md)

## 2. 질의

- [RQ-01](../맹점과브레인스토밍.md) — 역질문 `answered`
- [RQ-04](../맹점과브레인스토밍.md) — 역질문 `answered`

## 3. 결정

- 확정 권한자·일시: `오너` · `2026-12-22`
- [D-05](../A63.md) pm-core v0.8(hybrid + internal, data_tier internal, obsidian_hubs) 온보딩 분리 커밋 직후 Slice N(DBA 화폐 INTEGER 마이그레이션·busy_timeout + SRE /healthz·/readyz·마스킹 trace_id 로깅) 즉시 실행 — 상태 `accepted` · 근거 `decision` (`.pm/discovery.yaml (RQ-01~04 및 BS-02 채택 응답)`)
- [D-08](../A63.md) 오퍼레이터 시크릿 무중단 듀얼 키([active, previous]) 로테이션·S1 0초 즉시 폐기 및 무의존성 package-lock.json v3·SHA-256 CI gitleaks 공급망 관문 채택(Slice Q) — 상태 `accepted` · 근거 `decision` (`docs/DECISION_LOG.md (2026-12-22 Slice Q 듀얼 키 로테이션 및 공급망 고정 결정)`)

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
- 구현 코드: [packages/core/src/observability-service.mjs](../../../packages/core/src/observability-service.mjs)
- 운영 납품 대상: [apps/web/server.mjs](../../../apps/web/server.mjs)
- 운영 납품 대상: [packages/core/src/observability-service.mjs](../../../packages/core/src/observability-service.mjs)
- 작업: [WBS T08](../A12.md) Slice N-2 — 무-I/O 생존(/healthz) vs DB 준비(/readyz) 프로브 분리 및 trace_id 마스킹 구조화 로깅 구현 (`완료`)

## 6. 시험

- [TC-10](../A30.md) 무-I/O 생존(/healthz) vs DB 준비(/readyz) 프로브 분리 및 trace_id 비밀값 마스킹 구조화 로그 검증 — 결과 `pass` · `@6f6af1ca77347d62a325968955100d3544f87277` · 시험코드 [tests/dba-sre-production-hardening.test.mjs](../../../tests/dba-sre-production-hardening.test.mjs) · 증빙 [docs/IMPLEMENTATION_STATUS.md](../../../docs/IMPLEMENTATION_STATUS.md)
- [TC-11](../A30.md) 정적 /showcase 외부 무료 호스팅 또는 컨테이너 배포 직후 60초 운영 스모크 검증 — 결과 `pass` · `@4026115fd39bce1eb523082e2c91f48261b8934f` · 시험코드 [scripts/export-static-showcase.mjs](../../../scripts/export-static-showcase.mjs) · 증빙 [docs/DEPLOYMENT_GUIDE.md](../../../docs/DEPLOYMENT_GUIDE.md)
- [TC-13](../A30.md) 오퍼레이터 시크릿 무중단 듀얼 키([active, previous]) 로테이션·유한 중첩 자동 폐기·S1 0초 즉시 폐기·누적 마스킹 및 공급망 lockfile/Gitleaks 관문 검증 — 결과 `pass` · `@e7b798933b7c521860b656c3b12988b6043b83a0` · 시험코드 [tests/dual-key-rotation-and-supply-chain.test.mjs](../../../tests/dual-key-rotation-and-supply-chain.test.mjs) · 증빙 [docs/IMPLEMENTATION_STATUS.md](../../../docs/IMPLEMENTATION_STATUS.md)

## 7. 운영 전 미결

- 없음

## 8. 변경 이력

- 없음
