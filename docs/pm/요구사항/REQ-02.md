---
id: "REQ-02"
title: "전문 에이전트 실행이나 원클릭 검수 준비를 요청할 때 오케스트레이터는 총수 하드코딩 없이 경계 검증된 전문 에이전트 허브 구조(각 노드 도구 5개 이하, 필수 boundaryBasis)로만 위임하고 사람 승인 직전에 멈춰야 한다."
status: "changed"
priority: "must"
source_loc: "CLAUDE.md §7 L30"
clarifications: []
decided_by: "오너"
decided_at: "2026-12-22"
design: ["A01", "A03", "A20", "A21", "A30", "A40", "A50", "A70", "A81"]
tests: ["TC-01", "TC-08", "TC-12"]
test_commit: "a2125260dfdcf4fea0fdbcb209a9c69d1c1743fa, b9cbbd215ddfccfb061f7b1c6015538b18f5e65e, c98cc340cfb6f3408ada48a42984c9293a01581f"
open_issue: "없음"
changes: ["CHG-01"]
generated_by: pm-render
---
<!-- 생성됨 — 직접 수정 금지 (pm render). 입력은 .pm/*.yaml -->

# REQ-02 전문 에이전트 실행이나 원클릭 검수 준비를 요청할 때 오케스트레이터는 총수 하드코딩 없이 경계 검증된 전문 에이전트 허브 구조(각 노드 도구 5개 이하, 필수 boundaryBasis)로만 위임하고 사람 승인 직전에 멈춰야 한다.

← [감사점검](../감사점검.md) · [A10 요구사항정의서](../A10.md) · [A11 추적표](../A11.md)

## 1. 원문

- 위치: `CLAUDE.md §7 L30` · 충족 `full` — [원문대조표 열기](../원문대조표.md)

## 2. 질의

- 없음

## 3. 결정

- 확정 권한자·일시: `오너` · `2026-12-22`
- [D-01](../A63.md) 공개 검증 쇼케이스(#NNN) + 단일 루트 포스트 + 쿠팡 파트너스·네이버 쇼핑커넥트 이중 제휴 아키텍처(Option B) 채택 및 비공식 스크래핑 전면 배제 — 상태 `accepted` · 근거 `decision` (`docs/DECISION_LOG.md (2026-11-27 Option B 결정)`)
- [D-04](../A63.md) 권리 검증(owned/licensed) 로컬 사진 전용 1080x1350 Slide-1 커버 합성기 및 사람 승인 직전 정지 원클릭 prepare_for_approval 채택(Slice M) — 상태 `accepted` · 근거 `decision` (`docs/DECISION_LOG.md (2026-12-13 Slice M 결정)`)
- [D-06](../A63.md) 고정 6에이전트 총수 제약 해제 및 MAOS 경계 기반 4전문 에이전트(scout·verifier·writer·guardian) + 결정론 허브 컨트롤러 단일화(Slice O) — 상태 `accepted` · 근거 `decision` (`docs/DECISION_LOG.md (2026-12-22 Slice O 오케스트라 경계 적정화 결정)`)
- [D-07](../A63.md) 웹 스튜디오 세그먼트 캡처 모달 내 Scout 6신호 일괄 관찰 선별 UI(scout-batch-parser.js) 연결 및 .gitattributes(eol=lf) 정규화(Slice P) — 상태 `accepted` · 근거 `decision` (`docs/DECISION_LOG.md (2026-12-22 Slice P 웹 스튜디오 Scout 일괄 선별 UI 결정)`)

## 4. 설계

- [A01](../A01.md)
- [A03](../A03.md)
- [A20](../A20.md)
- [A21](../A21.md)
- [A30](../A30.md)
- [A40](../A40.md)
- [A50](../A50.md)
- [A70](../A70.md)
- [A81](../A81.md)

## 5. 구현 · 납품

- 구현 코드: [packages/orchestra/src/agent-registry.mjs](../../../packages/orchestra/src/agent-registry.mjs)
- 구현 코드: [packages/orchestra/src/tool-broker.mjs](../../../packages/orchestra/src/tool-broker.mjs)
- 구현 코드: [packages/orchestra/src/research-tools.mjs](../../../packages/orchestra/src/research-tools.mjs)
- 구현 코드: [apps/web/manual-orchestrator.mjs](../../../apps/web/manual-orchestrator.mjs)
- 운영 납품 대상: [packages/orchestra/src/agent-registry.mjs](../../../packages/orchestra/src/agent-registry.mjs)
- 운영 납품 대상: [packages/orchestra/src/tool-broker.mjs](../../../packages/orchestra/src/tool-broker.mjs)
- 운영 납품 대상: [packages/orchestra/src/research-tools.mjs](../../../packages/orchestra/src/research-tools.mjs)
- 운영 납품 대상: [apps/web/manual-orchestrator.mjs](../../../apps/web/manual-orchestrator.mjs)
- 작업: [WBS T01](../A12.md) 마스터 스펙 v1.1·고정 6에이전트 하네스·Option B SQLite WAL 및 스튜디오 기반 구축 (`완료`)
- 작업: [WBS T05](../A12.md) 공용 novel-writing-skills 한국어 카피·16규칙 Guardian 및 Slide-1 실사진 커버·원클릭 준비 구현 (`완료`)

## 6. 시험

- [TC-01](../A30.md) 탄력적 경계 기반 오케스트라 계약(boundaryBasis·노드당 <=5 도구)·18도구 ToolBroker·웹 Scout 인테이크·Spike 0(F01~F28) 및 CAS 무효화 검증 — 결과 `pass` · `@c98cc340cfb6f3408ada48a42984c9293a01581f` · 시험코드 [tests/orchestra-boundary-rightsizing.test.mjs](../../../tests/orchestra-boundary-rightsizing.test.mjs) · 증빙 [docs/IMPLEMENTATION_STATUS.md](../../../docs/IMPLEMENTATION_STATUS.md)
- [TC-08](../A30.md) 360x740·1440x900 스튜디오 UI, 로컬 1080x1350 Slide-1 실사진 커버 권리 차단 및 원클릭 prepare_for_approval E2E 검증 — 결과 `pass` · `@a2125260dfdcf4fea0fdbcb209a9c69d1c1743fa` · 시험코드 [tests/slide1-photo-cover-and-oneclick-prep.test.mjs](../../../tests/slide1-photo-cover-and-oneclick-prep.test.mjs) · 증빙 [docs/AGENT_OS_ADOPTION.md](../../../docs/AGENT_OS_ADOPTION.md)
- [TC-12](../A30.md) 웹 스튜디오 Scout 6신호 일괄 관찰 선별 UI·fail-closed 파서·표면 격리(public_showcase 403)·360x740/1440x900 실브라우저 E2E 및 LF 정규화 검증 — 결과 `pass` · `@b9cbbd215ddfccfb061f7b1c6015538b18f5e65e` · 시험코드 [tests/scout-batch-intake-ui.test.mjs](../../../tests/scout-batch-intake-ui.test.mjs) · 증빙 [docs/IMPLEMENTATION_STATUS.md](../../../docs/IMPLEMENTATION_STATUS.md)

## 7. 운영 전 미결

- 없음

## 8. 변경 이력

- [CHG-01](../A62.md) 고정 6에이전트 총수 하드코딩 폐지 및 MAOS 경계 기반 4전문 에이전트(scout·verifier·writer·guardian) + 결정론 허브 컨트롤러(orchestrator) + 웹 Scout 배치 인테이크 단일화 (Slice O) (`done`)
