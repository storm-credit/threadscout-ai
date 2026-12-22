---
id: "REQ-10"
title: "운영 표면과 비신뢰 데이터를 다룰 때 시스템은 3종 표면 격리(local_dev/combined/public_showcase), 상수시간 인증, 128비트 CSPRNG 데이터 펜스 및 SHA-256 무비밀 상태 백업·복원을 강제해야 한다."
status: "approved"
priority: "must"
source_loc: "docs/spec/PRODUCT_REQUIREMENTS.md §4 NFR-13 L181"
clarifications: []
decided_by: "오너"
decided_at: "2026-12-01"
design: ["A01", "A03", "A04", "A20", "A21", "A30", "A40", "A41", "A70", "A81"]
tests: ["TC-02", "TC-06", "TC-13", "TC-14"]
test_commit: "a2125260dfdcf4fea0fdbcb209a9c69d1c1743fa, cb064532b149dae3be2a2f3e56b57bbd6c05d4c6, e7b798933b7c521860b656c3b12988b6043b83a0"
open_issue: "없음"
changes: []
generated_by: pm-render
---
<!-- 생성됨 — 직접 수정 금지 (pm render). 입력은 .pm/*.yaml -->

# REQ-10 운영 표면과 비신뢰 데이터를 다룰 때 시스템은 3종 표면 격리(local_dev/combined/public_showcase), 상수시간 인증, 128비트 CSPRNG 데이터 펜스 및 SHA-256 무비밀 상태 백업·복원을 강제해야 한다.

← [감사점검](../감사점검.md) · [A10 요구사항정의서](../A10.md) · [A11 추적표](../A11.md)

## 1. 원문

- 위치: `docs/spec/PRODUCT_REQUIREMENTS.md §4 NFR-13 L181` · 충족 `full` — [원문대조표 열기](../원문대조표.md)

## 2. 질의

- [RQ-03](../맹점과브레인스토밍.md) — 역질문 `answered`

## 3. 결정

- 확정 권한자·일시: `오너` · `2026-12-01`
- [D-08](../A63.md) 오퍼레이터 시크릿 무중단 듀얼 키([active, previous]) 로테이션·S1 0초 즉시 폐기 및 무의존성 package-lock.json v3·SHA-256 CI gitleaks 공급망 관문 채택(Slice Q) — 상태 `accepted` · 근거 `decision` (`docs/DECISION_LOG.md (2026-12-22 Slice Q 듀얼 키 로테이션 및 공급망 고정 결정)`)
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
- 화면 요건: 없음 (비화면 요구)

## 5. 구현 · 납품

- 구현 코드: [apps/web/operator-auth.mjs](../../../apps/web/operator-auth.mjs)
- 구현 코드: [packages/orchestra/src/passive-data-fencer.mjs](../../../packages/orchestra/src/passive-data-fencer.mjs)
- 구현 코드: [packages/orchestra/src/scrub-env.mjs](../../../packages/orchestra/src/scrub-env.mjs)
- 구현 코드: [packages/core/src/state-backup-service.mjs](../../../packages/core/src/state-backup-service.mjs)
- 운영 납품 대상: [apps/web/operator-auth.mjs](../../../apps/web/operator-auth.mjs)
- 운영 납품 대상: [packages/orchestra/src/passive-data-fencer.mjs](../../../packages/orchestra/src/passive-data-fencer.mjs)
- 운영 납품 대상: [packages/orchestra/src/scrub-env.mjs](../../../packages/orchestra/src/scrub-env.mjs)
- 운영 납품 대상: [packages/core/src/state-backup-service.mjs](../../../packages/core/src/state-backup-service.mjs)
- 작업: [WBS T03](../A12.md) 운영자 인증·표면 격리, 상업 퍼널 #NNN 단조 예약 및 동적 OG·Slide-2 카드 내보내기 (`완료`)
- 작업: [WBS T04](../A12.md) 6+ 보관함 도달성·SHA-256 상태 백업/복원 및 정적 /showcase .zip 번들 내보내기 (`완료`)

## 6. 시험

- [TC-02](../A30.md) 기회 인박스 5카드 분리·오너 4축 억제(AT-14)·후보 중복 억제·6+ 보관함 도달성 및 백업/복원 검증 — 결과 `pass` · `@a2125260dfdcf4fea0fdbcb209a9c69d1c1743fa` · 시험코드 [tests/operator-archive-and-backup-safety.test.mjs](../../../tests/operator-archive-and-backup-safety.test.mjs) · 증빙 [docs/IMPLEMENTATION_STATUS.md](../../../docs/IMPLEMENTATION_STATUS.md)
- [TC-06](../A30.md) 운영자 상수시간 인증·3종 표면 격리·CSRF/DNS 리바인딩 방어·CSPRNG 펜스 보안 음수 시험 — 결과 `pass` · `@a2125260dfdcf4fea0fdbcb209a9c69d1c1743fa` · 시험코드 [tests/operator-auth-and-showcase-split.test.mjs](../../../tests/operator-auth-and-showcase-split.test.mjs) · 증빙 [docs/IMPLEMENTATION_STATUS.md](../../../docs/IMPLEMENTATION_STATUS.md)
- [TC-13](../A30.md) 오퍼레이터 시크릿 무중단 듀얼 키([active, previous]) 로테이션·유한 중첩 자동 폐기·S1 0초 즉시 폐기·누적 마스킹 및 공급망 lockfile/Gitleaks 관문 검증 — 결과 `pass` · `@e7b798933b7c521860b656c3b12988b6043b83a0` · 시험코드 [tests/dual-key-rotation-and-supply-chain.test.mjs](../../../tests/dual-key-rotation-and-supply-chain.test.mjs) · 증빙 [docs/IMPLEMENTATION_STATUS.md](../../../docs/IMPLEMENTATION_STATUS.md)
- [TC-14](../A30.md) 오퍼레이터 스튜디오 상단 4버튼 클릭 필터·비예시 후보 시 예시/거절 기본 숨김·오프셋 0 [광고] 검증 Threads Web-Intent 원클릭 컴포저 및 3종 표면 격리 검증 — 결과 `pass` · `@cb064532b149dae3be2a2f3e56b57bbd6c05d4c6` · 시험코드 [tests/studio-ux-and-threads-publish.test.mjs](../../../tests/studio-ux-and-threads-publish.test.mjs) · 증빙 [docs/IMPLEMENTATION_STATUS.md](../../../docs/IMPLEMENTATION_STATUS.md)

## 7. 운영 전 미결

- 없음

## 8. 변경 이력

- 없음
