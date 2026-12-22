---
id: "REQ-08"
title: "오퍼레이터 스튜디오를 조작할 때 웹 앱은 360px 모바일과 데스크톱 분할 화면을 지원하고 서버 업로드 없이 브라우저 로컬에서 1080x1350 Slide-1 실사진 커버와 Slide-2 판별표 PNG를 합성해야 한다."
status: "approved"
priority: "must"
source_loc: "docs/spec/PRODUCT_REQUIREMENTS.md §3 PR-19 L99"
clarifications: []
decided_by: "오너"
decided_at: "2026-12-13"
design: ["A01", "A03", "A20", "A21", "A30", "A40", "A41", "A50", "A70", "A81"]
tests: ["TC-08", "TC-14"]
test_commit: "a2125260dfdcf4fea0fdbcb209a9c69d1c1743fa, cb064532b149dae3be2a2f3e56b57bbd6c05d4c6"
open_issue: "없음"
changes: []
generated_by: pm-render
---
<!-- 생성됨 — 직접 수정 금지 (pm render). 입력은 .pm/*.yaml -->

# REQ-08 오퍼레이터 스튜디오를 조작할 때 웹 앱은 360px 모바일과 데스크톱 분할 화면을 지원하고 서버 업로드 없이 브라우저 로컬에서 1080x1350 Slide-1 실사진 커버와 Slide-2 판별표 PNG를 합성해야 한다.

← [감사점검](../감사점검.md) · [A10 요구사항정의서](../A10.md) · [A11 추적표](../A11.md)

## 1. 원문

- 위치: `docs/spec/PRODUCT_REQUIREMENTS.md §3 PR-19 L99` · 충족 `full` — [원문대조표 열기](../원문대조표.md)

## 2. 질의

- 없음

## 3. 결정

- 확정 권한자·일시: `오너` · `2026-12-13`
- [D-04](../A63.md) 권리 검증(owned/licensed) 로컬 사진 전용 1080x1350 Slide-1 커버 합성기 및 사람 승인 직전 정지 원클릭 prepare_for_approval 채택(Slice M) — 상태 `accepted` · 근거 `decision` (`docs/DECISION_LOG.md (2026-12-13 Slice M 결정)`)
- [D-09](../A63.md) 오퍼레이터 스튜디오 상단 4버튼 클릭 필터·비예시 후보 시 예시/거절 기본 숨김·영문 헤더 한국어 정리 및 3단계 Threads Web-Intent 원클릭 발행 컴포저 채택(Slice R) — 상태 `accepted` · 근거 `decision` (`docs/DECISION_LOG.md (2026-12-22 Slice R 스튜디오 필터 및 쓰레드 원클릭 컴포저 결정)`)

## 4. 설계

- [A01](../A01.md)
- [A03](../A03.md)
- [A20](../A20.md)
- [A21](../A21.md)
- [A30](../A30.md)
- [A40](../A40.md)
- [A41](../A41.md)
- [A50](../A50.md)
- [A70](../A70.md)
- [A81](../A81.md)

## 5. 구현 · 납품

- 구현 코드: [apps/web/index.html](../../../apps/web/index.html)
- 구현 코드: [apps/web/styles.css](../../../apps/web/styles.css)
- 구현 코드: [apps/web/app.js](../../../apps/web/app.js)
- 구현 코드: [apps/web/card-visuals.js](../../../apps/web/card-visuals.js)
- 운영 납품 대상: [apps/web/index.html](../../../apps/web/index.html)
- 운영 납품 대상: [apps/web/styles.css](../../../apps/web/styles.css)
- 운영 납품 대상: [apps/web/app.js](../../../apps/web/app.js)
- 운영 납품 대상: [apps/web/card-visuals.js](../../../apps/web/card-visuals.js)
- 작업: [WBS T01](../A12.md) 마스터 스펙 v1.1·고정 6에이전트 하네스·Option B SQLite WAL 및 스튜디오 기반 구축 (`완료`)
- 작업: [WBS T05](../A12.md) 공용 novel-writing-skills 한국어 카피·16규칙 Guardian 및 Slide-1 실사진 커버·원클릭 준비 구현 (`완료`)
- 작업: [WBS T09](../A12.md) 정적 /showcase 외부 무료 호스팅 배포 스모크 및 쿠팡·네이버 수동 제휴 실전 운영 리허설 (`진행/대기`)

## 6. 시험

- [TC-08](../A30.md) 360x740·1440x900 스튜디오 UI, 로컬 1080x1350 Slide-1 실사진 커버 권리 차단 및 원클릭 prepare_for_approval E2E 검증 — 결과 `pass` · `@a2125260dfdcf4fea0fdbcb209a9c69d1c1743fa` · 시험코드 [tests/slide1-photo-cover-and-oneclick-prep.test.mjs](../../../tests/slide1-photo-cover-and-oneclick-prep.test.mjs) · 증빙 [docs/AGENT_OS_ADOPTION.md](../../../docs/AGENT_OS_ADOPTION.md)
- [TC-14](../A30.md) 오퍼레이터 스튜디오 상단 4버튼 클릭 필터·비예시 후보 시 예시/거절 기본 숨김·오프셋 0 [광고] 검증 Threads Web-Intent 원클릭 컴포저 및 3종 표면 격리 검증 — 결과 `pass` · `@cb064532b149dae3be2a2f3e56b57bbd6c05d4c6` · 시험코드 [tests/studio-ux-and-threads-publish.test.mjs](../../../tests/studio-ux-and-threads-publish.test.mjs) · 증빙 [docs/IMPLEMENTATION_STATUS.md](../../../docs/IMPLEMENTATION_STATUS.md)

## 7. 운영 전 미결

- 없음

## 8. 변경 이력

- 없음
