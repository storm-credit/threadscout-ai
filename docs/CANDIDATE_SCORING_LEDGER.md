# ThreadScout AI 후보 검증·채점 단일 정본 원장 (`CANDIDATE_SCORING_LEDGER`)

- **정본 지위:** 후보 발굴·교차확인·스튜디오 선별·공개 쇼케이스(`#NNN`) 운영 기록의 **단일 정본 원장** (`DESIGN_FREEZE.md` 및 `CLAUDE.md` §§2, 6, 12 준수 — 런타임 코드 변경·라이브 유료 API 호출·비공식 스크래핑 없음)
- **기준 본선(`main`):** `4026115fd39bce1eb523082e2c91f48261b8934f` (PR `#41` 병합본; 미병합 원격 브랜치 `feat/studio-ux-filters-and-threads-publish` @ `325ab2c` 별도 기록)
- **최종 동기화 시각:** `2026-12-26 KST` (`storm-credit/threadscout-ai` 로컬 운영 SQLite `8`건 + 라이브 `storm-credit/pick-showcase` `4`건 + `storm-credit/agent-hub/threadscout/` Threads `4`건 · X `3`건 · 차순위 보류 `3`건 · 수집 제외 `4`건 전수 통합)

---

## 1. 규범 용어 및 증거 표기 정의 (`Normative Definitions`)

1. **증거 등급 표기 (`CLAUDE.md` §6, 닫힌 정의):**
   - **`[실측]`**: 아래 6개 닫힌 출처에서 직접 확인한 사실만 가리킨다 — ① 로컬 SQLite 읽기 전용 쿼리(`.threadscout-data/threadscout.sqlite`), ② 로컬 워크스페이스·협업 허브 Git 추적 원문 파일 및 로컬 파일시스템 경로 상태 확인(`C:\ProjectS\threadscout-ai`, `C:\ProjectS\agent-hub\threadscout\*.md`, `Test-Path`), ③ 저장소 코드·자동화 테스트 실행 결과, ④ GitHub API 메타데이터, ⑤ 본 프로젝트 소유 정적 공개 쇼케이스 엔드포인트(`https://storm-credit.github.io/pick-showcase/*`), ⑥ 읽기 전용으로 승인된 소셜 원문 수동·전용 도구 조회 결과(운영자 브라우저의 공개 `Threads` 단일 게시물 열람 및 승인된 읽기 전용 `xsearch` CLI 결과에 한정). **`Threads`·`X`·쿠팡·네이버·가격추적기를 포함한 모든 외부 제3자 웹사이트 및 소셜 플랫폼에 대한 비공식 `curl`/`fetch`/자동화 헤드리스 브라우저 HTML 스크래핑은 `CLAUDE.md` §12에 따라 전면 금지되며 `[실측]`으로 인정하지 않는다. 특히 쿠팡 상품 페이지 직접 열람 실측은 운영자 본인의 로그인 쿠팡 앱/브라우저 최종 수동 확인(§2.2 규칙 4) 이전의 모든 에이전트·스크립트·CLI·보조 브라우저 단계에서 `0`건이다.**
   - **`[목록확인]`**: 공개 가격추적기(`로우차트`, `타이밍`, `헤이딜`, `최저가`, `바닥가`, `쇼핑집사`, `프라이스로그`, `굿Buy` 등) 목록·카드에 기록된 상품명·가격·배송·리뷰 수.
   - **`[발췌]`**: 제조사 기술자료(TDS/MSDS/라벨), 한국소비자원·국가기술표준원·한국화재보험협회 등 공공 안전 자료, 공식몰·타 유통채널 상품 정보, 공개 후기 요약에서 확인한 문구.
   - **`[환산]`**: 명시된 `Stage 0` 4축 정수 `(I, F, E, M) ∈ {0, 1, 2, 3, 4, 5}^4` 입력에 §2.2 결정론 공식을 대입해 자유도 `0`으로 계산된 `Scout` 6신호 튜플 및 `scoreSinbakCandidate` 점수.
   - **`[추정]`**: 본 원장 제정 당시 이미 수집된 닫힌 5개 예외 ID 집합 **`{H-01, H-02, X-01, X-02, X-03}`(`5`건 한정)**의 교차확인 근거 기반 6신호 추정치, 또는 복수 자료를 종합한 해석. 위 5개 ID 밖의 모든 후보(`X-HOLD-1`~`X-HOLD-3`, 과거 `threadscout` 미검증 백로그 승격분, 향후 신규 수집분 전원)에는 임의 6신호 `[추정]` 부여를 금지하며 반드시 `(I, F, E, M)` 4축 원점수 → `[환산]` 경로만 허용한다(`declared, not enforced`).
   - **`[미확인]`**: 접근 차단·자료 부재로 확인하지 못한 항목(`Stage 2` 사람 최종 승인 전 운영자가 로그인된 쿠팡 앱/브라우저 또는 실물·공식 라벨에서 직접 확인해야 함).
2. **단일 파이프라인 4단계 (`Stage 0` ~ `Stage 3`) 및 `Pickle` 판정 4분류:**
   - **`Stage 0` (허브 원시 관찰·교차확인 작업지):** `agent-hub/threadscout/*.md`에 기록되는 월·수·금 Threads 후보 및 화·목·토 읽기 전용 X 후보와 Pickle 교차확인 문서. 원시 작업지(`worksheet`)이며 독립 승인 원장이 아니다.
   - **`Pickle` 판정 닫힌 4분류 (`살 만함` / `조건부` / `보류` / `미판정`):**
     - **`살 만함` / `조건부` 공통 최소 요건 (4개 모두 충족 필수, 하나라도 미충족 시 `보류`):**
       ① **비미러링 독립 출처 `>= 2`건 확보**: 서로 다른 도메인일 뿐 아니라 동일한 단일 상류 마켓 상품 페이지만 복제·미러링한 출처 조합(예: 동일 쿠팡 SKU만 크롤링한 가격추적기 2곳 조합)이 아니어야 한다(소셜 원문 + 가격추적기, 또는 가격추적기 + 제조사 공식몰/독립 리뷰 분석/타 유통채널 조합만 인정).
       ② **대상 `{ brand, model }` 자체의 구매 후기 본문 검증**: 타 브랜드나 카테고리 일반 후기를 대용하지 않고, 해당 대표 `{ brand, model }` 자체의 구매자 후기 본문(또는 해당 모델 후기 코퍼스 분석)에서 각각 `2`건 이상의 후기/집계로 뒷받침되는 반복 장점 `>= 2`건 및 단점/한계 `>= 1`건이 확인되어야 한다(리뷰 숫자만 있고 해당 모델의 후기 본문 내용이 `[미확인]`인 상품은 전원 `보류`로 분류).
       ③ **비제휴 자발적 유기 신호 `>= 1`건 확보**: 제휴 링크·유료 광고·마케팅 연속 게시 계정의 글을 모두 제외하고도 비제휴(non-affiliate) 일반 사용자의 자발적 구매 질문 또는 개인 실사용 후기가 최소 `1`건 이상 확인되어야 한다(`2`건 이상의 제휴·마케팅 글만 있는 경우도 `보류`).
       ④ **제품군별 공공·제조사 안전 경고 확인**: 화학제품뿐만 아니라 전기·발열·UV/오존·수압/배관 직결 생활가전·기구(`H-03` 멀티탭, `X-01` 배수 트랩, `X-02` 필터 샤워기, `X-03` UV 침구청소기 등)는 공공 안전 자료(국가기술표준원·한국소비자원·한국화재보험협회 등) 또는 제조사 정격·안전 주의사항이 확인되어야 하며, 화학·전기·열원·UV·수질 안전 위험이 없는 비활성 일반 생활용품(`H-01` TPU 도마 등)만 물리적 사용 한계 확인으로 갈음한다.
     - **`기본 한계 고지` vs `과장 교정 단서` 구분:** `기본 한계 고지`는 설치 치수·무게·소음·재질 특성 등 객관적 물리·규격 한계 안내를 뜻하고, `과장 교정 단서`는 원문 소셜 글 또는 판매처의 효능·절대 표현(`"칼집 Free"`, `"정전기 Zero"`, `"냄새 제로"`, `"염소 100%"`, `"UV 99.9% 살균"`, `"4000W 여러 개 안전"` 등)이 후기·공공 시험과 어긋나 이를 명시적으로 부정·한정해야 하는 반박 문구를 뜻한다.
     - **`살 만함`**: 위 4개 최소 요건을 모두 충족하고 별도의 `과장 교정 단서` 없이 `기본 한계 고지`만으로 소개 가능한 판정.
     - **`조건부`**: 위 4개 최소 요건을 모두 충족하되, `과장 교정 단서` 또는 필수 안전·규격 단서를 초안과 `verifiedLimitation`에 병기해야만 소개 가능한 판정.
     - **`보류`**: 위 4개 최소 요건 중 하나라도 미충족(해당 모델 후기 본문·가격·성분·협찬 여부 `[미확인]` 포함)한 판정.
     - **`미판정`**: Pickle 교차확인이 아직 완료되지 않은 초기 후보 상태.
   - **`Stage 1` (`Scout` 6신호 일괄 선별 인테이크):** `Stage 0`에서 Pickle 판정이 명시적 **`살 만함`** 또는 **`조건부`**인 후보(`보류`·`미판정` 기본 거부)를 §2.2 공식으로 `apps/web/scout-batch-parser.js` 파이프(`|`) 규격 1줄로 변환해 스튜디오 `#capture-tab-scout`(`run_scout_intake`)에 적재하는 단계(`packages/orchestra/src/niche-profile.mjs` `scoreSinbakCandidate` 실행).
   - **`Stage 2` (스튜디오 검증·초안·`Guardian`·사람 승인):** `packages/core/src/candidate-ranking.mjs`의 기회 점수(`opportunityScore`)와 3대 독립 게이트(`evidenceReadiness`, `riskLevel`, `freshnessState`), 16규칙 `Guardian`(오프셋 `0` `[광고]` 포함), 사람 최종 승인(`review_decision = 'approved'`)을 통과하는 단계.
   - **`Stage 3` (공개 검증 쇼케이스 `#NNN` 투영 및 사후 성과 기록):** `packages/core/src/public-showcase-projector.mjs` 닫힌 9필드 스키마를 통과해 `/showcase`(`https://storm-credit.github.io/pick-showcase/showcase/`)에 게시되고 `7일`(이슈형 `12시간`) 롤링 TTL 및 `OutcomeSnapshot`(클릭·전환·순기여액)으로 추적되는 단계.
3. **쇼케이스 유효기간 임박 구간 (`expiringSoon window`) 및 무예산 재확인 (`reconfirm_showcase_snapshot`) · `'stale'` 복귀 경계:**
   - 일반 카드 TTL은 `SHOWCASE_STANDARD_TTL_MS = 604,800,000ms`(`7일`), 이슈 연계 카드 TTL은 `SHOWCASE_ISSUE_TTL_MS = 43,200,000ms`(`12시간`)이다(`public-showcase-projector.mjs` L10–47).
   - **임박 경고 구간(`expiringSoon === true`)**: `0 < remainingMs <= min(24h, ttlMs * 0.25)`(일반 `7일` 카드는 각 카드 `expiresAt` 직전 `24시간` 이내).
   - **무예산 스냅샷 재확인(`reconfirm_showcase_snapshot`, `application-state.mjs` L1558–1823)**: 승인된 쇼케이스 카드에 호출 시 ① `remainingMs > 0`(만료 전), ② `{ brand, model, variant, seller, destinationUrl }` 5개 문자열이 바인딩된 `canonicalListingSnapshot`과 바이트 단위 완전 일치, ③ 결정론적 16규칙 `runGuardianChecks` 통과(`pass`) 세 조건을 **모두** 만족할 때만 성공(`ok: true`)하여 모델 예산 `0원`으로 `observedAt`(확인 시각부터 `+7일` / 이슈형 `+12시간` 롤링 연장)과 `approvalHash`를 갱신한다(`enforced`). `remainingMs <= 0`(만료 후 호출, `showcase_ttl_expired_stale`), 5개 필드 중 1바이트라도 불일치(`showcase_snapshot_drift_stale`), 또는 `Guardian` 실패(`showcase_reconfirm_guardian_blocked`) 시 즉시 `workflowState = 'stale'`(`review.stale = true`)로 전환되어 `projectPublicShowcaseCard`가 `withdrawn_stale`로 공개 쇼케이스 투영을 차단한다(`enforced`).
   - **`'stale'` 철회 후 복귀 경계 (트리거별 코드 강제 범위 정밀 구분):**
     ① **상류 후보·초안 필드 수정(`invalidateDownstream`·`edit_draft` 등) 또는 `Guardian` 차단으로 `'stale'`이 된 경우**: `candidate.guardian`이 초기화(`null`)되거나 `materialRevision`이 변경되므로 `Guardian` 재통과(`pass`)와 사람 최종 재승인(`review_decision = 'approved'`)이 모두 코드로 강제(`enforced`)된다.
     ② **TTL 만료 경과(`nowMs - verifiedMs >= ttlMs`, `showcase_ttl_expired_stale` 포함) 후 복귀하는 경우**: 상류 필드 수정 없이 `review_decision = 'approved'`만 호출하더라도 `projectPublicShowcaseCard`(`public-showcase-projector.mjs` L208–210)가 `withdrawn_ttl_expired`로 `/showcase` 투영을 계속 차단하므로, 공개 쇼케이스 복귀를 위해서는 1단계 `Verifier`(`request_verification` / `prepare_for_approval`)를 통한 `observedAt` 갱신과 이에 따른 `Guardian` 재통과 + 사람 재승인이 코드로 강제(`enforced`)된다.
     ③ **만료 전(`nowMs - verifiedMs < ttlMs`) `reconfirm_showcase_snapshot` 5필드 불일치(`showcase_snapshot_drift_stale`)로 `'stale'`이 된 경우**: 현행 동결 코드(`markApprovedCandidateStaleOnInvalidation`, `application-state.mjs` L297–307, L1445–1515)는 상류 후보 필드를 아직 수정하지 않은 상태에서 `candidate.guardian`과 `materialRevision`을 유지하므로, 코드상 강제(`enforced`)되는 것은 즉시 쇼케이스 철회(`withdrawn_stale`)와 사람 `review_decision = 'approved'` 재실행이며, 재승인 전 변경된 스펙·판매처·링크를 후보 레코드에 반영해 1단계 `Verifier` 및 `Guardian`부터 다시 실행하는 절차는 운영 필수 규범이다(`declared, not enforced`; 후보 필드를 실제로 수정하는 순간 ①에 의해 `Guardian` 재통과가 `enforced`됨).

---

## 2. 3원화 채점 체계 대조 및 단일 정본 일원화 규칙 (`Crosswalk Specification`)

### 2.1 기존 3종 채점·검증 체계 역할 분리표 (`[실측]`)

| 기존 체계 | 코드 / 문서 위치 | 점수 척도 · 상태 분기 | 세부 축 · 감점 | 독립 게이트 (`recommended` 보류 vs 하드 `reject`) | 일원화 후 정본 지위 |
|---|---|---|---|---|---|
| **체계 1: `Scout` 6신호 선별 점수** | `packages/orchestra/src/niche-profile.mjs` · `apps/web/scout-batch-parser.js` · `apps/web/application-state.mjs` (`run_scout_intake`) | **`0~100`점** (`recommended`: `score >= 70 && gates.length === 0` / `review`: `score >= 50 && !blockedCategory` / `reject`: `score < 50 \|\| blockedCategory`) | `problemClarity`(20%) + `demoPotential`(20%) + `practicalUtility`(20%) + `novelty`(15%) + `purchaseIntent`(15%) + `audienceFit`(10%) − 감점 6종(`gimmickOnly -25`, `overSaturated -12`, `rightsRisk -20`, `healthClaimRisk -30`, `weakEvidence -15`, `identityRisk -20`; 파이프 `\|` 파서는 `기믹`·`차단`만 파싱, 나머지 플래그는 JSON 전용) | **하드 `reject` 반입 차단(`enforced`):** `blockedCategory === true`(`\| 차단: 예`) 또는 출처 `0`개(`no_source_evidence`).<br>**`recommended` 차단(`review` 강등 후 스튜디오 `verification_needed` 진입, `enforced`):** `practicalUtility >= 60`, `demoPotential >= 55`, `problemClarity >= 55`, `identityConfidence >= 0.65`, 출처 `>= 2`, `!flags.healthClaimRisk` 미충족 시 | **`Stage 1` 정본 발굴 점수** (`run_scout_intake` 시 후보의 초기 `opportunityScore`로 직결) |
| **체계 2: 스튜디오 기회 점수 (`Option B`)** | `packages/core/src/candidate-ranking.mjs` (`docs/spec/RANKING_SCORING_SPEC.md`) | **`0~100`점** (`scout_discovered`는 `REVIEW_SCORE_FLOOR = 65`점 / `owner_supplied`는 하한 면제·`attentionAcceleration = 0` 고정으로 최대 `85`점) | A–G 7축(`readerValue 20`, `demonstrability 15`, `purchaseIntent 20`, `attentionAcceleration 15`, `audienceFit 10`, `novelty 10`, `commercialPracticality 10`) − 감점 6종(`saturation -20` 등) | `evidenceReadiness` · `riskLevel` · `freshnessState`(`24h`) · `AT-14` 억제 · 다중 레인 존재(`laneVariety > 1`) 시 레인 편중(`일반 <= 3`, `호기심 <= 1`, 첫 화면 `<= 5`) · 16규칙 `Guardian` · 오프셋 `0` `[광고]` (`enforced`) | **`Stage 2` 정본 우선순위 점수** (노출 순서만 결정하며 검증·권리·승인 게이트 대체 불가) |
| **체계 3: 허브 `Muse ↔ Pickle` 20점표** | `agent-hub/threadscout/*.md` | **`0~20`점** (`관심 5 + 정보 5 + 쉬움 5 + 수익 5`, 각 `0~5` 정수) + Pickle 4분류(`살 만함 / 조건부 / 보류 / 미판정`) | 별도 숫자 감점 대신 §1.2 최소 요건 기반 Pickle 교차확인 | 장점 `>= 2` · 단점 `>= 1` · 과장 반박 · 안전 주의 · 직접 사용 사칭 금지 (`Stage 0`에서는 `declared, not enforced`; `Stage 1/2` 이관 시 코드 게이트 적용) | **`Stage 0` 공통 사전 채점 척도** (아래 §2.2 결정론 공식으로 `Stage 1` 6신호에 귀속; 별도 원장 운영 종료) |

### 2.2 결정론적 `Muse 20점 → Scout 6신호(100점)` 환산 공식 및 5대 하드 게이트 (`Crosswalk Rule`)

닫힌 제정 전 예외 집합 `{H-01, H-02, X-01, X-02, X-03}`(`5`건 한정)을 제외한 **모든 후보(월·수·금 Threads 신규분, 화·목·토 X 신규분, `X-HOLD-1`~`X-HOLD-3` 및 기존 백로그 재승격분 전원)**는 `Stage 1` 반입 전 반드시 아래 `0..5` 서수 기준표에 따라 4축 정수 `(관심 I, 정보 F, 쉬움 E, 수익 M) ∈ {0, 1, 2, 3, 4, 5}^4`(합계 `S20 = I + F + E + M ∈ [0, 20]`)를 먼저 기록하고, 단일 결정론 공식으로만 `scout-batch-parser.js`의 `신호: problemClarity,demoPotential,practicalUtility,novelty,purchaseIntent,audienceFit` 튜플을 산출해야 한다(`0..5` 서수 부여 자체와 수기 6신호 임의 부여 금지는 `declared, not enforced`; `(I, F, E, M) -> 6신호 -> scoreSinbakCandidate` 계산은 결정론적):

- **4축 `0..5` 채점 앵커 (`declared, not enforced` rubric):**
  - **`관심 I` (`0..5`)**: 최근 7일 내 비제휴 유기 반응·반복 언급 강도(`5`: 비제휴 독립 게시글 `>= 3`건 또는 직접 확인된 고반응 질문 스레드 / `4`: 비제휴 독립 게시글 `1~2`건 + 동일 문제 언급 다수 [좋아요·조회수가 `[미확인]`인 X 후보는 비제휴 독립 글 `>= 3`건이 아닌 한 최대 `4`점 상한] / `3`: 단일 유기 후기 / `<= 2`: 관심 약함).
  - **`정보 F` (`0..5`)**: 해결하려는 생활 불편의 구체성과 객관적 스펙·시험·후기 검증 가능성(`5`: 수치·규격·공공 안전 기준 대조 가능 / `4`: 대표 SKU 장단점·한계 명확 / `3`: 일반 후기 수준 / `<= 2`: 주장 모호·검증 곤란).
  - **`쉬움 E` (`0..5`)**: 3~10초 정지 카드·사진 비교만으로 작동 원리와 전후 차이가 즉시 이해되는 정도(`5`: 한 장면 즉시 이해 / `4`: 비교표·체크리스트 1장으로 명확 전달 / `3`: 부가 설명 필요 / `<= 2`: 시연 불가).
  - **`수익 M` (`0..5`)**: 쿠팡·네이버 제휴 연결 적합성 및 구매 전환 현실성(`5`: 명확한 단일 대표 SKU + 반복 구매 질문 / `4`: 대표 SKU 특정 용이·로켓배송 가격대 적정 / `3`: 카테고리·비교형 소재로 대표 기준 SKU 매핑 필요 또는 저단가 소모품 / `<= 2`: 제휴 매핑 부적합).
- **단일 결정론 환산 공식 (`0` 자유도):**
  - `problemClarity = F * 20` (해결하는 생활 불편의 명확성 및 사실 검증 가능성)
  - `demoPotential = E * 20` (3~10초 사진·비교 카드 시연 전달성)
  - `practicalUtility = (F + E) * 10` (`= Math.round(((F + E) / 2) * 20)`, 반복 사용 실용성)
  - `novelty = I * 16` (단순 화제성만으로 참신성 만점이 되지 않도록 상한 `80` 캡 적용)
  - `purchaseIntent = M * 20` (구매처·옵션·가격 질문 및 제휴 연결 적합성)
  - `audienceFit = I * 18` (계정 타깃 생활·책상·가정 적합성, 상한 `90` 캡 적용)

**경계값 정합성 (`[환산]` + `scoreSinbakCandidate` `[실측]`):**
- `I=5, F=5, E=4, M=3` (`17/20`, `H-03` 자취 후회템 멀티탭) → `신호: 100,80,90,80,60,90` → `scoreSinbakCandidate = 84점 (recommended, gates=0)`.
- `I=4, F=4, E=5, M=3` (`16/20`, `H-04` 겨울 정전기 스프레이) → `신호: 80,100,90,64,60,72` → `scoreSinbakCandidate = 80점 (recommended, gates=0)`.
- `I=4, F=4, E=4, M=3` (`15/20`) → `신호: 80,80,80,64,60,72` → `scoreSinbakCandidate = 74점 (recommended >= 70)`.
- `I=4, F=4, E=3, M=3` (`14/20`) → `신호: 80,60,70,64,60,72` → `scoreSinbakCandidate = 68점 (review, REVIEW_SCORE_FLOOR 65 충족)`.
- `I=3, F=3, E=3, M=3` (`12/20`) → `신호: 60,60,60,48,60,54` → `scoreSinbakCandidate = 58점 (review, 첫 화면 65점 하한 미달 자동 제외)`.

**점수 외 필수 하드 게이트 5칙:**
1. **`보류`·`미판정` 기본 거부 (`Default-Deny`):** §1.2 최소 요건 4개(해당 대표 `{ brand, model }` 자체 후기 본문 검증 포함)를 모두 충족해 Pickle 판정이 명시적 **`살 만함`** 또는 **`조건부`**로 확정된 SKU만 `Stage 1` 배치 입력에 포함할 수 있으며, **`보류`(후기 본문 `[미확인]`·신고번호 미확인 코팅제 포함) 및 `미판정` 후보는 전원 반입 금지**다(`declared, not enforced`).
2. **`위험한 화학제품` 객관 기준 및 `| 차단: 예` 하드 차단:** 공식 TDS PDF 유무나 강산·강알칼리 여부에 국한하지 않고, 세정제·표백제·산화제·용제·특수목적코팅제·에어로졸 등 화학제품 중 ① 제품 라벨·MSDS·TDS·공공 안전 안내에 표면/피부 부식, 타 세제 혼합 시 유독가스, 또는 보안경·마스크·보호장갑 필수 경고가 있는 경우(`H-02` `아덱스`·`사사삭`), 또는 ② `특수목적코팅제`·세정제 등 화학 기능성 제품이면서 해당 SKU의 `안전확인대상 생활화학제품 신고번호`와 화학 안전 자료가 `[미확인]`인 경우(`하시 정전기 방지 스프레이 500ml` → `보류` 및 반입 금지), `SINBAK_ITEM_PROFILE.blockedCategories`(`'위험한 화학제품'`)에 따라 파이프 배치 줄에 `| 차단: 예`(`blockedCategory: true`)를 부여하거나 반입을 거부한다(분류·태깅 작성은 `declared, not enforced`; `blockedCategory === true` 입력 시 `scoreSinbakCandidate` `'reject'` 및 `run_scout_intake` 반입 차단은 `enforced`). 공식 사용상 주의사항 발췌로 부식·유독가스 혼합 위험이 없음이 확인되고 동일 제품군 신고 이력(`피죤 스프레이 오리지널 430ml` `EB23-13-0270`)이 확인된 일반 가정용 섬유탈취제(`H-04` `피죤 핑크로즈 490ml 2개`)는 `Stage 1`(`verification_needed`) 진입을 허용하되, **`Stage 2` 사람 최종 승인 전 해당 `490ml` 정확 SKU의 `안전확인대상 생활화학제품 신고번호` 및 라벨 인화성·주의 문구를 실물/상세페이지에서 확인하는 것을 필수 승인 게이트로 강제**한다(`declared, not enforced`; 미확인 시 `Stage 2` 승인 금지).
3. **`건강·피부·살균 효능` 분리 테스트 및 파이프 `| 차단: 예` 적용:** 파이프(`|`) 파서는 `healthClaimRisk` 키를 파싱하지 않으며(JSON 배열 전용), JSON `flags.healthClaimRisk: true`(`-30`점)도 원점수 `>= 80`점이면 `'reject'`가 아닌 `'review'`로 스튜디오에 진입한다(`enforced`). 따라서 의학·피부(`아토피·여드름·등드름·피부 개선`)·살균/정화(`UV 99.9% 살균·진드기 99%·염소 100% 제거`) 주장과 단순 감각·표시 부수효과(향기, 작동 표시등, 단순 온기 느낌 등)를 전부 제거했을 때, 해당 모델 구매 후기 장점 `>= 2`건으로 뒷받침되는 **독립된 물리·기계적 작업 효용**(먼지통 내 고형 미세먼지·머리카락 흡입 포집, 샤워 헤드 살수판 교체에 따른 토출 수압 변화 및 거름망 내 고형 녹·이물질 포집 등)이 남지 않는 후보는 `'효능 단정이 필요한 건강·피부 제품'`(`niche-profile.mjs` L16)으로 분류해 파이프 배치 줄에 반드시 `| 차단: 예`를 붙여 `'reject'`로 차단한다(분류·태깅은 `declared, not enforced`; `| 차단: 예`의 `'reject'` 차단은 `enforced`). 물리·기계적 작업 효용으로 통과한 후보(`X-02`, `X-03`)도 의학·살균 단정 표현은 전면 금지하고 공공 시험 한계를 `| 한계:`에 고정한다.
4. **쿠팡 로그인 실페이지 4대 최종 확인 게이트 및 `추적기 기준가(P_ref)` 정의:** 비로그인 쿠팡 조회가 HTTP `403`으로 막혀 있으므로, `Stage 2` 최종 `approved` 또는 `reconfirm_showcase_snapshot` 직전 운영자는 로그인된 쿠팡 앱/브라우저에서 ① `{ brand, model, variant, seller, destinationUrl }` 5개 스냅샷 필드 완전 일치, ② 현재 **재고 보유(`품절·일시품절 아님`)**, ③ 실판매가가 **`추적기 기준가(P_ref)` 대비 `+15%` 이하(`<= Math.round((P_ref * 115) / 100)`)**, ④ 정식 파트너스 단축/추적 링크(`link.coupang.com` 등) 바인딩을 모두 확인해야 한다(실화면 4대 대조는 `declared, not enforced`; 비추적 원시 스토어 URL 차단은 `affiliate-yield-service.mjs`에서 `enforced`). 여기서 **`추적기 기준가(P_ref)`**는 동일 `{ brand, model, variant }`에 대해 교차확인된 활성 가격추적기·공식몰의 현재/최근 정상 판매가(**`"평소보다 N% 비쌈"` 품절·급등 경고치 및 과거 `"역대 최고가"`·타 옵션가는 산정에서 제외하며, 기준일이 `30일`을 초과한 추적가[예: `X-01` `2026-10-01`]는 `Stage 2` 승인 직전 당일 활성 추적기·공식몰 현재가로 먼저 갱신**)의 **중앙값**(짝수 개일 때는 두 중앙값의 산술평균; 예: `H-01` 도블레 3종+ABS 스탠드는 타이밍 `47,510원`·로우차트 `47,920원`의 중앙값 `P_ref = 47,715원` → `+15%` 허용 상한 **`54,872원`**, 바닥가 급등치 `59,800원`·역대 최고가 `65,400원` 제외)으로 정의한다.
5. **`Stage 2` `exact` vs `substitute` 동일성 2출처 규칙:** `Stage 0/1`의 `출처1`이 특정 `{ brand, model, variant }`를 지목하지 않는 일반 주제·카테고리 소셜 게시글(`H-03`, `X-01`~`X-03`)인 경우, `Stage 2`에서 `exact`(`동일 모델 확인`) 배지로 승인하려면 해당 **`{ brand, model, variant }` 3개 필드를 모두 충돌 없이 직접 식별**하는 §1.2 요건 ①의 **비미러링 독립 출처 `>= 2`개**(예: 가격추적기 SKU 페이지 + 공식몰/제조사/독립 모델 리뷰 분석 페이지)로 근거를 보강하고 서로 다른 `sourceOrigin`·`corroborationOrigin`을 기입해야 하며, `variant`(용량·개수·규격)까지 직접 특정하는 출처가 1개뿐일 때는 `ownerDeclaredSubstitute: true`(`matchState: 'substitute'`, `matchBadge: 'alternative'`)로만 연결한다. *(코드 경계 고지: `application-state.mjs` L197–219 및 `product-matching.mjs` L34–40의 `countIndependentOrigins`는 선언된 `originId` 문자열 개수가 `>= 2`인지와 `substitute -> alternative` 투영을 코드로 강제[`enforced`]하며, `출처1구분`/`출처2구분` 생략 시 기본값 `'owner_primary'`/`'owner_secondary'`가 부여되므로 두 URL의 실제 비미러링 편집 독립성 및 본문 내 `{ brand, model, variant }` 일치 여부는 `declared, not enforced`다.)*

---

## 3. 전수 후보 통합 마스터 원장 (`15`건 + 차순위 보류 `3`건 + 수집 제외 `4`건)

### 3.1 트랙 A — 스튜디오 SQLite 운영 원장 (`.threadscout-data/threadscout.sqlite`) 및 라이브 쇼케이스 `8`건 (`[실측]`)

*비민감 운영 메타데이터만 읽기 전용(`readOnly: true`)으로 실측함. `#001`~`#006`은 모두 `sourceMode: owner_supplied`로 입력됨.*

| 원장 ID / 카드 | 후보명 (`브랜드 / 모델 / 옵션`) | 구분 (`synthetic`) | 기회 점수 (`0~100`) | 동일성 · 준비도 · 위험도 · 신선도 | `Guardian` · 워크플로 상태 | 제휴 구분 · 표시 가격 | 누적 생애주기 예산 (`상한 150원`) | 공개 쇼케이스 상태 및 만료(`UTC`) |
|---|---|---|---|---|---|---|---|---|
| `S-DEMO-1` *(미배정)* | 접이식 싱크대 물튐 방지 가드 (`FixtureLab / SG-01 / 투명 45cm`) | 온보딩 예시 (`true`) | **`82`** | `exact` · `ready` · `low` · `fresh` | `pass` · `guardian_pass` | 비영리 (`₩0`) | `13`회 / `21,593`자 / `32.3895원` (`32,389,500` µKRW) | 미노출 (예시 픽스처) |
| `S-DEMO-2` *(미배정)* | 바이럴 수납 신박템 (`모델 미확인`) | 온보딩 예시 (`true`) | **`96`** *(고점수 차단 검증용)* | `unresolved` · `weak` · `review` · `stale` | 미실행 · `verification_needed` | 비영리 (`₩0`) | `0`회 / `0`자 / `0원` | 미노출 (점수 `96`이어도 증거 게이트 차단) |
| `S-001` (**`#001`**) | 무아스 접이식 싱크가드 (`무아스 / MG-S2 / 웜그레이 50cm`) | 실상품 리허설 (`false`) | **`31`** | `exact` · `ready` · `low` · `fresh` | 미실행 · **`rejected`** | 비영리 (`₩0`) | `1`회 / `1,008`자 / `1.5120원` (`1,512,000` µKRW) | 철회됨 (`rejected`) |
| `S-002` (**`#002`**) | 자석식 현관 우산 물받이 홀더 (`도어랩 / DL-U20 / 매트블랙`) | 실상품 리허설 (`false`) | **`32`** | `exact` · `ready` · `low` · `fresh` | `pass` · **`rejected`** | `naver_shopping_connect` | `12`회 / `20,630`자 / `30.9450원` (`30,945,000` µKRW) | 철회됨 (`rejected`) |
| `S-003` (**`#003`**) | **달팽이리빙 퀴진드마망 실리콘 씽크대 물막이** (`크림화이트 1개`) | **실상품 승인 (`false`)** | **`71`** | `exact` · `ready` · `low` · `fresh` (`2`출처) | `pass` · **`approved`** (오프셋 `0` `[광고]`) | `coupang_partners` | `9`회 / `16,050`자 / `19.2600원` (`19,260,000` µKRW) | **라이브 `200 OK`** · 만료 `2026-12-29T13:41:30.759Z` |
| `S-004` (**`#004`**) | **필립스 핸디 스팀다리미 3000 시리즈** (`필립스 / STH3000 / 접이식 핸디형`) | **실상품 승인 (`false`)** | **`74`** | `exact` · `ready` · `low` · `fresh` (`2`출처) | `pass` · **`approved`** (오프셋 `0` `[광고]`) | `coupang_partners` | `5`회 / `9,482`자 / `11.3784원` (`11,378,400` µKRW) | **라이브 `200 OK`** · 만료 `2026-12-29T13:41:30.902Z` |
| `S-005` (**`#005`**) | **신일 PTC 미니 팬히터 발난로** (`신일 / SEH-MP20KP / 책상·발밑 소형`) | **실상품 승인 (`false`)** | **`75`** | `exact` · `ready` · `low` · `fresh` (`2`출처) | `pass` · **`approved`** (오프셋 `0` `[광고]`) | `coupang_partners` | `5`회 / `9,490`자 / `11.3880원` (`11,388,000` µKRW) | **라이브 `200 OK`** · 만료 `2026-12-29T13:41:31.065Z` |
| `S-006` (**`#006`**) | **샤크 에보파워 핸디 무선 청소기** (`샤크 / WV210KR / 초경량 핸디형`) | **실상품 승인 (`false`)** | **`77`** | `exact` · `ready` · `low` · `fresh` (`2`출처) | `pass` · **`approved`** (오프셋 `0` `[광고]`) | `coupang_partners` | `5`회 / `9,540`자 / `11.4480원` (`11,448,000` µKRW) | **라이브 `200 OK`** · 만료 `2026-12-29T13:41:31.267Z` |

- **사후 성과 원장 (`[실측]`):** `public_showcase_cards = 4`건(`#003`~`#006`), `schedules = 0`건, `consumed_approval_hashes = 0`건, **`outcome_snapshots = 0`건**(아직 클릭·전환·수익 스냅샷이 1건도 기록되지 않음).

### 3.2 트랙 B — 허브 협업 검증 후보 `7`건 (`Threads 4` + `X 3`) 단일 환산 원장 (`[실측]` / `[목록확인]` / `[발췌]` / `[환산]` / `[추정]`)

*표 3.2의 대표 기준 모델 괄호 표기 `(`브랜드 / 모델 / 옵션`)` 및 신호 튜플은 §3.3 정본 배치 블록과 바이트 단위로 일치하며 `tests/candidate-scoring-ledger.test.mjs`가 자동 교차검증한다.*

| 원장 ID | 수집일 · 채널 | 후보 주제 및 대표 기준 모델 (`브랜드 / 모델 / 옵션`) | Muse `20`점 원점수 | 정본 `Scout` 6신호 점수 (`0~100`) | Pickle 교차확인 · 가격대 (`[목록확인]`/`[발췌]`) | 필수 한계 · 금지 문구 · 안전 게이트 | 정본 선별 상태 |
|---|---|---|---|---|---|---|---|
| **`H-01`** | `2026-12-24` · Threads (월·수·금) | **TPU 도마 3종 세트** (`도블레 / 칼집 나지 않는 항균 도마 3종+ABS 스탠드 / 소+중+대+ABS 스탠드`) | 미채점 *(제정 전 예외 `1/5`)* | **`81`점** (`84,82,85,72,78,84`) `[추정]` → **`recommended`** | `조건부` · 타이밍 `47,510원` / 로우차트 `47,920원`(`P_ref = 47,715원`, `+15%` 상한 `54,872원`; 바닥가 급등치 `59,800원`·헤이딜 품절 표기 주의. 시에르·이놀·온결·모던하우스·JAJU·트루쿡은 동일 옵션 후기 본문 미확보·가격 혼동으로 §1.2 기준 `보류`). 쿠팡 실페이지 `[미확인]` | `"칼자국 전혀 없음 / 칼집 Free"` 단정 금지 + 밝은 색 김치·카레 이염, 논슬립 부재 밀림, `2.5mm` 얇은 두께, 거치대 흔들림 병기 | **인테이크 적격 (`#007` 후보)** — §2.2 규칙 4(`품절 아님` 및 `<= 54,872원`) 확인 필수 |
| **`H-02`** | `2026-12-24` · Threads (월·수·금) | **화장실 타일 줄눈 세정제** (`아덱스 / NEW TILE CLEANER / 1L`) | 미채점 *(제정 전 예외 `2/5`)* | **`76`점** (`82,78,76,65,74,75` + `차단: 예`) `[추정]` → **`reject` (차단)** | Pickle `조건부`(아덱스 `18,400원` `11/26` 기준 · 사사삭 `14,500원`; 리셋랩·QOYO·한울초이 `보류`). 쿠팡 실페이지 `[미확인]` | 제조사 TDS·후기 안전 경고: 산성·화학 세제의 시멘트 줄눈 약화·변색, 금속·대리석 부식, 밀폐 사용 금지·보안경/마스크/장갑 필수, 타 세제(락스) 혼합 시 치명적 유독가스 → **§2.2 규칙 2 `'위험한 화학제품'`(`차단: 예`) 해당** | **코드 게이트 탈락 (`reject`)** — 스튜디오 반입 제외 |
| **`H-03`** | `2026-12-25` · Threads (월·수·금) | **자취 후회템 기준선 — 6구 과부하차단 멀티탭** (`번개표 / M6B-S3/R / 6구 3m 블랙`) *(비교군: `현대일렉트릭·원스탑 6구` 및 `살림의기술·코멧 논슬립 옷걸이`)* | **`17 / 20`** (`관심 5 · 정보 5 · 쉬움 4 · 수익 3`) `[실측]` | **`84`점** (`100,80,90,80,60,90`) `[환산]` → **`recommended`** | `조건부` · 번개표 `M6B-S3/R` 자체 구매 후기(절전·과부하차단·전선 굵기 vs 스위치 내구성·간격·LED·흠집) 확인, 타이밍 `22,990원`(`P_ref = 22,990원`, `+15%` 상한 `26,439원`, 로켓). 쿠팡 실페이지 `[미확인]` | `"무조건 비싼/튼튼한 것"`·`"4000W 고용량 여러 개 안전"` 절대 금지. 국내 220V×16A 80% 권장 **`2,800W`**, 히터·에어프라이어 벽 콘센트 직결, 직렬 연결 금지, `1~2년` 교체 안전문구 필수 | **인테이크 적격 (`#008` 후보)** — `Stage 2` `exact` 승인 시 §2.2 규칙 5(`M6B-S3/R 6구 3m 블랙` 2출처 보강 또는 `substitute`) 필수 |
| **`H-04`** | `2026-12-25` · Threads (월·수·금) | **겨울 정전기 감소 섬유탈취 스프레이** (`피죤 / 스프레이 섬유탈취제 핑크로즈 / 490ml 2개`) *(전용 `하시 500ml`는 `특수목적코팅제` 신고번호·MSDS `[미확인]`으로 §2.2 규칙 2에 따라 `보류` 분리)* | **`16 / 20`** (`관심 4 · 정보 4 · 쉬움 5 · 수익 3`) `[실측]` | **`80`점** (`80,100,90,64,60,72`) `[환산]` → **`recommended`** | `조건부` · 피죤 자체 후기(정전기 감소·탈취 vs 지속 수 시간·향 강도·축축함) 확인, 로우차트 `7,820원`(`P_ref = 7,820원`, `+15%` 상한 `8,993원`, `798원/100ml`, 로켓). 쿠팡 실페이지 및 `490ml` 정확 신고번호 `[미확인]` | `"정전기 Zero"`·`"하루 종일"`·`"모든 옷 가능"`·`"옷 손상 없이"` 금지(지속 수 시간 보조용, 습도 30% 이하 재발). 울·실크·레이온·가죽·모피·방수·드라이클리닝 제외, 착용 전 분사·환기·화기 주의 | **인테이크 적격 (`#009` 후보)** — **`Stage 2` 승인 전 `핑크로즈 490ml` 정확 SKU 신고번호·라벨 인화성 문구 확인 필수**(§2.2 규칙 2·4·5) |
| **`X-01`** | `2026-12-26` · **X 소스** (화·목·토 첫 수집) | **욕실 하수구 냄새·벌레 차단 트랩** (`에스엠지 / SM-50D / 50mm (101x54mm)`) *(저가 `루센트리` 등은 본문 상세 후기 미교차로 `보류`)* | 미채점 *(제정 전 예외 `3/5`)* | **`82`점** (`88,82,84,72,80,86`) `[추정]` → **`recommended`** | `조건부` · `SM-50D` 다나와 `5,279`건 후기 코퍼스(냄새 차단 `682`·벌레 `136` vs 부분 효과 `223`·배수 지연 `96`·가이드 재단 `162`) 확인, `14,900원`(`P_ref = 14,900원`, `+15%` 상한 `17,135원`, `10/01` 기사 기준). 쿠팡 HTTP `403` `[미확인]` | `"완벽 차단"`·`"냄새 제로"`·`"겨울엔 냄새 사라짐"` 금지. 배수구 구멍 지름(`50mm`) 줄자 실측 필수, 샤워 물 고임·배수 지연, 락스 침수 부식, 머리카락 거름망 별도 필요 명시 | **인테이크 적격 (`#010` 후보 · X 비교군 1호)** — `Stage 2` `exact` 승인 시 §2.2 규칙 4·5 적용 |
| **`X-02`** | `2026-12-26` · **X 소스** (화·목·토 첫 수집) | **욕실 필터 샤워기 헤드** (`바른생활수 / 데일리 필터 샤워기 / 단품 1개`) | 미채점 *(제정 전 예외 `4/5`)* | **`79`점** (`80,84,78,66,80,82`) `[추정]` → **`recommended`** | `조건부` · `바른생활수 데일리` 자체 구매 후기(수압 개선·거름망 이물질 확인 vs 헤드 무게·`삐익` 소음·물줄기 샘·호스 규격) 확인, 로우차트 `17,080원`·공식몰 `17,800원`(`P_ref = 17,440원`, `+15%` 상한 `20,056원`). 쿠팡 HTTP `403` `[미확인]` | `"염소 100% 제거"`·`"녹물 제거"`·`"피부·아토피 개선"`·`"모든 집 필수"` 금지(소비자원 20종 중 7종 제거율 80% 미만·KC 인증 미의무; 살수판 수압·고형 이물질 거름 물리 효용만 한정). 무게·소음·리필 누적 비용 병기 | **인테이크 적격 (`#011` 후보 · X 비교군 2호)** — `Stage 2` `exact` 승인 시 §2.2 규칙 4·5 적용 |
| **`X-03`** | `2026-12-26` · **X 소스** (화·목·토 첫 수집) | **유선 UV·온풍 침구 청소기** (`한경희생활과학 / HEVS-D100 / 유선 350W`) *(`혼스 HSBC-1000`·`신일 SVC-BCL20`·`에어르 아크네샷`은 개별 모델 후기 본문 미확보·리뷰 부족으로 §1.2 요건 ② 기준 `보류` 분리)* | 미채점 *(제정 전 예외 `5/5`)* | **`79`점** (`82,85,78,70,76,80`) `[추정]` → **`recommended`** | `조건부` · `한경희 HEVS-D100` 자체 구매 후기 `2,700+`건 분석(미세먼지·각질 집진 만족 `91~92%`·물세척 vs 소음 만족 `54%`·무게 만족 `67%`·브러시 머리카락 감김) 확인, `89,000원`(`P_ref = 89,000원`, `+15%` 상한 `102,350원`, 로켓 발췌). 쿠팡 HTTP `403` `[미확인]` | `"UV 99.9% 살균"`·`"진드기 99% 제거"`·`"등드름·피부 개선"` 금지(1회 왕복 세균 감소 ~10%, UV 직시 금지·오존 주의; 먼지통 고형 먼지·각질 기계적 흡입 집진 효용만 한정). 큰 작동 소음·팔 무게감·유선 코드·장판 사용 금지·전용 필터 비용 병기 | **인테이크 적격 (`#012` 후보 · X 비교군 3호)** — `Stage 2` `exact` 승인 시 §2.2 규칙 4·5 적용 |

- **차순위 보류 및 수집 제외 (`Stage 0` 미통과 · §2.2 규칙 1에 따라 스튜디오 반입 금지, `2026-12-26-pickle-x-candidates.md` §차순위):**
  1. `X-HOLD-1` **등밀이 타올 · 과일/채소 보관 바스락 봉투(100매)**: X 언급 3건 확인되었으나 상품명·가격·후기 교차확인 미실시 → **`보류`** (추후 승격 시 §2.2 `(I, F, E, M)` 채점 필수).
  2. `X-HOLD-2` **6구 360도 회전 잡곡통**: 쿠팡 파트너스 제휴 글 1건뿐이라 비제휴 유기 신호 부재(§1.2 요건 ③ 미충족) → **`보류`**.
  3. `X-HOLD-3` **전동 회전 청소솔 (`Seonsi 2in1` 등)**: 질문형 마케팅 연속 게시 계정 성격으로 비제휴 유기 신호 부족(§1.2 요건 ③ 미충족) → **`보류`**.
  4. **즉시 수집 제외 (`4`건)**: 투명 매니큐어 줄눈 곰팡이 방지(`H-02` 줄눈 주제 중복) · 구연산/과탄산소다 세척 팁(구매 의도 미달) · 문풍지·뽁뽁이(기존 확인 문건 중복) · 숙소·여행(`threadscout` 도메인 제외).

### 3.3 스튜디오 `#capture-tab-scout` (`parseScoutBatchInput` → `run_scout_intake`) 즉시 검증용 정본 배치 블록

아래 코드 블록은 `apps/web/scout-batch-parser.js`의 닫힌 17키 파이프(`|`) 규격과 `packages/orchestra/src/niche-profile.mjs` `scoreSinbakCandidate` 및 `apps/web/application-state.mjs` `run_scout_intake` 계약을 100% 만족하도록 정규화된 트랙 B(`H-01`~`H-04`, `X-01`~`X-03`) 정본 입력이다(`tests/candidate-scoring-ledger.test.mjs`에서 표 3.2의 `(I, F, E, M)` 원점수·`브랜드 / 모델 / 옵션`·개별 상품 URL 경로·점수·게이트·`run_scout_intake` 반입/차단 결과와 1:1 자동 교차검증됨):

```text
# ThreadScout Canonical Track-B Scout Batch Ledger (2026-12-26, 6 recommended + 1 chemical-blocked control)
도블레 항균 TPU 도마 3종 스탠드 세트 | 브랜드: 도블레 | 모델: 칼집 나지 않는 항균 도마 3종+ABS 스탠드 | 옵션: 소+중+대+ABS 스탠드 | 출처1: https://www.lowchart.com/7464904073-19714757644 | 출처2: https://www.review101.kr/review/523f61a1-ac9a-4c27-800b-97eccba7ac62 | 왜지금: 유연하게 휘어 냄비 이송과 건조가 빠른 위생 도마 비교 수요 | 한계: 밝은 색 김치·카레 이염 및 바닥 밀림이 있고 칼집 전혀 없음 단정 불가 | 신호: 84,82,85,72,78,84
아덱스 욕실 타일 줄눈 세정제 | 브랜드: 아덱스 | 모델: NEW TILE CLEANER | 옵션: 1L | 출처1: https://www.lowchart.com/9274116058-25748509393 | 출처2: https://www.ardexway.com/tilegroutcleaner/?idx=275 | 왜지금: 욕실 백화·줄눈 물때 제거 질문 반복 | 한계: 산성 세제라 시멘트 줄눈 약화·변색 우려 및 환기·보호구·락스 혼합 금지 필수 | 차단: 예 | 신호: 82,78,76,65,74,75
번개표 절전형 개별스위치 과부하차단 멀티탭 6구 | 브랜드: 번개표 | 모델: M6B-S3/R | 옵션: 6구 3m 블랙 | 출처1: https://www.threads.com/@danjeom_first/post/Dg2bpgbEnlT | 출처2: https://timing.im/product/hq3foAcclEXUo21BOnR4dN2YuGSEUsHt5bnv9XFEuho | 왜지금: 자취 후회템 총점 17/20 저가 중복 지출 방지 기준선 수요 | 한계: 220V 16A 권장 2800W 이하 전용이며 히터·에어프라이어는 벽 콘센트 직결 및 스위치 마모·콘센트 간격 확인 필수 | 신호: 100,80,90,80,60,90
피죤 섬유탈취 정전기 감소 스프레이 | 브랜드: 피죤 | 모델: 스프레이 섬유탈취제 핑크로즈 | 옵션: 490ml 2개 | 출처1: https://www.threads.com/@space_____gitdeum/post/DhSyLmUCY7Q | 출처2: https://www.lowchart.com/9145999181-20262050685 | 왜지금: 겨울 니트·코트 정전기 총점 16/20 계절 수요 | 한계: 효과는 수 시간 보조 수준이며 울·실크·가죽·모피·드라이클리닝 제외 및 승인 전 490ml 신고번호·라벨 확인 필수 | 신호: 80,100,90,64,60,72
에스엠지 냄새제로 욕실 하수구 트랩 | 브랜드: 에스엠지 | 모델: SM-50D | 옵션: 50mm (101x54mm) | 출처1: https://x.com/pongli22/status/2136006338425893198 | 출처2: https://colaydle.com/smz-drain-odor-trap-review/ | 왜지금: 겨울 환기 불가 시기 욕실 배수구 악취·벌레 차단 개인 후기 다수 | 한계: 배수구 지름 50mm 사전 실측 필수이며 배수 지연·물 고임 가능 및 완전 차단 단정 불가 | 신호: 88,82,84,72,80,86
바른생활수 데일리 필터 샤워기 헤드 | 브랜드: 바른생활수 | 모델: 데일리 필터 샤워기 | 옵션: 단품 1개 | 출처1: https://x.com/teleusiaan74074/status/2136108654239826234 | 출처2: https://www.lowchart.com/8736582907-25390731285 | 왜지금: 겨울 노후 배관 이물질 육안 확인 및 수압 개선 후기 집중 | 한계: 피부 개선·염소 100% 제거 단정 금지(KC 미의무) 및 헤드 무게감·소음·리필 소모품 비용 감수 | 신호: 80,84,78,66,80,82
한경희 나이트클린 유선 UV 온풍 침구 청소기 | 브랜드: 한경희생활과학 | 모델: HEVS-D100 | 옵션: 유선 350W | 출처1: https://x.com/chestnutrain_p/status/2136056074943992133 | 출처2: https://solution.datafitter.co.kr/han-kyung-hee-hevs-d100-bedding-vacuum-review/ | 왜지금: 겨울 이불 고형 미세먼지·각질 집진 육안 확인 후기 증가 | 한계: UV 99.9% 살균·등드름 치료 단정 금지 및 큰 작동 소음·무게감·브러시 머리카락 감김·장판 사용 금지 | 신호: 82,85,78,70,76,80
```

---

## 4. `2026-12-29` 라이브 쇼케이스(`#003`~`#006`) 만료 게이트 실측 및 재배포 판정 규칙

### 4.1 카드별 만료 시각 타임라인 (`[실측]`)

| 카드 번호 | 상품명 | `verifiedAt` (`UTC`) | `expiringSoon` 진입 (`UTC` / `KST`) | 하드 만료·자동 철회 (`expiresAt`, `UTC` / `KST`) |
|---|---|---|---|---|
| **`#003`** | 달팽이리빙 퀴진드마망 실리콘 물막이 크림화이트 1개 | `2026-12-22T13:41:30.759Z` | `2026-12-28T13:41:30.759Z` (`12-28 22:41:30.759 KST`) | **`2026-12-29T13:41:30.759Z` (`12-29 22:41:30.759 KST`)** |
| **`#004`** | 필립스 STH3000 접이식 핸디형 | `2026-12-22T13:41:30.902Z` | `2026-12-28T13:41:30.902Z` (`12-28 22:41:30.902 KST`) | **`2026-12-29T13:41:30.902Z` (`12-29 22:41:30.902 KST`)** |
| **`#005`** | 신일 SEH-MP20KP 책상·발밑 소형 | `2026-12-22T13:41:31.065Z` | `2026-12-28T13:41:31.065Z` (`12-28 22:41:31.065 KST`) | **`2026-12-29T13:41:31.065Z` (`12-29 22:41:31.065 KST`)** |
| **`#006`** | 샤크 WV210KR 초경량 핸디형 | `2026-12-22T13:41:31.267Z` | `2026-12-28T13:41:31.267Z` (`12-28 22:41:31.267 KST`) | **`2026-12-29T13:41:31.267Z` (`12-29 22:41:31.267 KST`)** |

### 4.2 코드/문서 게이트 동작 및 최소 비용 재배포 기준 (`[실측]`)

1. **재배포 없어도 일반 JS 브라우저 방문자 화면은 자동 철회됨 (`enforced` in JS browsers / `declared, not enforced` for non-JS static fetches between re-exports):** `storm-credit/pick-showcase`(`gh-pages`)의 `apps/web/showcase.js` `selectActiveStaticShowcaseCards(data, Date.now())`(L95–121)가 각 카드의 `Date.parse(entry.expiresAt) - nowMs <= 0` 경과 즉시 해당 카드를 제외하므로, 표 4.1의 카드별 `expiresAt`(`2026-12-29T13:41:30.759Z` ~ `31.267Z`)이 지나면 별도 배포 없이도 일반 브라우저 방문자에게는 만료 카드가 노출되지 않는다. 단, 정적 호스팅(`gh-pages`) 계층에서는 다음 `export:showcase` 재배포 전까지 정적 HTML의 `<meta property="og:*">`뿐 아니라 원시 `api/showcase-static.json` 및 정적 OG PNG/SVG 파일이 비-JS 크롤러·직접 HTTP 조회에 남아 있게 된다(`DEPLOYMENT_GUIDE.md` §0, `declared, not enforced` at static hosting layer between re-exports).
2. **`게시 참조 카드` 정의 및 선별 연장 vs 미참조 카드 자동 철회 (`추가 축소` 운영 기준):**
   - **`게시 참조 카드` 닫힌 정의**: 표 4.1의 해당 카드 `expiresAt` 직전(`remainingMs > 0`) 시점에 ① 외부 `@lifescout_daily` Threads 계정에 수동 단일 포스트 복사·붙여넣기(`Option B`, `DEPLOYMENT_GUIDE.md` L3)로 **실제 게시되어 삭제되지 않고 공개 노출 중인 라이브 게시글** 본문에서 해당 `#NNN`(또는 `/showcase/NNN`)을 참조 중인 카드, **또는** ② 스튜디오 로컬 예약 대기열(`schedules`)에 `scheduled` / `ready` / `held` / `published` 상태로 등록되어 해당 `#NNN`을 참조 중인 카드를 뜻한다.
   - **연장 허용 절차 (`게시 참조 카드` 한정, `declared, not enforced` operator check + `enforced` snapshot/TTL checks):** 현행 코드상 자동 게시가 비활성화(`EXTERNAL_PUBLISHING_ENABLED = false`)되어 있어 로컬 SQLite `schedules = 0`건은 앱 내 예약 미사용만 뜻할 뿐 외부 `@lifescout_daily` 수동 게시 여부를 자동 추적하지 않는다. 따라서 운영자는 `2026-12-29T13:41:30.759Z` 만료 전 `@lifescout_daily` 실제 게시 목록을 직접 확인하여(`declared, not enforced`) 위 `게시 참조 카드`에 해당하는 카드에 한해, 로그인된 쿠팡 앱/브라우저에서 §2.2 규칙 4(① `{ brand, model, variant, seller, destinationUrl }` 5개 필드 바이트 일치, ② 현재 `품절·일시품절 아님`, ③ `추적기 기준가(P_ref)` 대비 `+15%` 이하, ④ 유효 파트너스 링크)를 대조한 뒤 로컬 스튜디오 Step 3 `reconfirm_showcase_snapshot`(예산 `0원`)과 `npm run export:showcase -- --origin=https://storm-credit.github.io/pick-showcase --out=dist-showcase --zip=dist-showcase.zip` → `storm-credit/pick-showcase`(`gh-pages`) 반영을 수행한다. `SHOWCASE_STANDARD_TTL_MS`가 `7일` 롤링이므로 `2026-12-28..29` 1차 재확인분은 **`2027-01-04..05`**까지 연장되며, 14일 실험 종료일(`2027-01-07`)까지 해당 게시글 참조가 유지될 때만 `2027-01-04..05` 만료 전 2차 재확인한다.
   - **미참조·품절·만료 경과 카드 자동 철회 (기본값):** 현재 로컬 SQLite 실측상 `schedules = 0`건·`outcome_snapshots = 0`건이며, 각 카드 `expiresAt` 시점까지 `@lifescout_daily` 라이브 게시글에서도 참조되지 않는 카드(또는 품절·스펙 변경 카드)는 연장하지 않고 클라이언트 TTL 자동 철회 상태로 둔다(트래픽 `0` 카드의 주간 수동 갱신 공수 제거). `expiresAt` 경과(`remainingMs <= 0`) 후 재노출이 필요해지면 §1.3 `'stale'` 복귀 경계 ②에 따라 `projectPublicShowcaseCard`가 `withdrawn_ttl_expired`로 투영을 차단하므로(`enforced`) 1단계 `Verifier` 재검증, `Guardian` 재통과, 사람 재승인을 모두 거쳐야 한다.
   - **배포 경로 주의 (`[실측]` — §1.1 출처 ② 로컬 경로 확인):** 로컬 디스크에 `C:\ProjectS\pick-showcase` 클론은 존재하지 않으므로(`Test-Path False`), 실제 `게시 참조 카드`가 확인되어 재배포할 때만 소유자가 `storm-credit/pick-showcase`(`gh-pages`)에 `dist-showcase/` 산출물을 반영한다(본 자동 검증 레인에서는 외부 실서비스 배포 금지 규칙에 따라 `pick-showcase` 원격 푸시를 수행하지 않음).
