# Slice L Plan — `storm-credit/novel-writing-skills` Korean Copy Engine Overhaul & Calibrated Audit Gate

## 1. Context & Baseline Authority

- **Baseline `main` SHA:** `26b1e28cb034237442af214f72d94a70e7d78f15` (post-merge of PR #35).
- **Shared Prose Canon (`storm-credit/novel-writing-skills`):**
  - `CORE.md` (`sha256_16: 21c42e46981aa3f7`, §§0.1, 2, 5.1, 6.1 — natural Korean sentence flow, short-form line-break rhythm, speech-level consistency, and **evidence-claim alignment** prohibiting certainty beyond verified facts)
  - `skills/reading/SKILL.md` (`sha256_16: 20af20c5e599f0d5`, §§1, 2 — reader comprehension hard gate, zero insider/author-only jargon, `cold-reader` isolation)
  - `skills/style/SKILL.md` (`sha256_16: 7b635859e76ffaf1`, §§2.1, 2.2, 4.1 — `<= 200`-char mobile paragraph breathing room, prose em-dash `—` removal, anti-post-editese guard)
  - `skills/writing/NIKL_TRANSLATIONESE_KOREAN_GUIDE.md` (`sha256_16: e1a5d49702aa7302`, §§19–20 — Downshift plain-verb law, zero Whack-a-Mole synonym evasion, `R-Pen #3` case-frame/predicate agreement, `R-Pen #5` adjacent word/full-name echo suppression)
  - `tools/check_prose.py` (`--genre modern` 2-layer deterministic prose verifier)
- **Workspace Design Authorities:**
  - `docs/spec/CONTENT_OUTPUT_SPEC.md` v1.4
  - `docs/spec/AFFILIATE_SPEC.md` v1.3, `docs/spec/MASTER_SPEC.md`
  - `CLAUDE.md` §§2, 4, 5, 7, 8, 12, 16, 18, 20, 21
- **Mapped Requirements, Blind Spots & Acceptance Criteria:**
  - `PR-06`, `PR-07`, `PR-08`, `PR-25`, `NFR-01`, `NFR-03`, `NFR-07`, `NFR-09`
  - `BS-52`, `BS-60`, `BS-61`
  - `AT-06`, `AT-07`, `AT-08`, `AT-10`, `AT-23`, `AT-45`, `AT-48`

## 2. Empirical Defects Caught Against `storm-credit/novel-writing-skills`

Slice H (`PR #32`) borrowed 10 surface regexes from an external watch note (`WC-20261127-08`) without auditing generated drafts against `storm-credit/novel-writing-skills` (`CORE.md`, `NIKL` §§19–20, `check_prose.py`, and `cold-reader` `Q1~Q5`). Auditing real outputs from `buildKoreanStrategyAngles` and `buildKoreanDraftTexts` exposed six concrete defects:

1. **Nominalizer + Slot-Noun Case-Frame Fracture (`NIKL` §20-1 `R-Pen #3`):** Interpolating nominalized `readerValue`/`primaryPro` (`"…비교할 수 있음"`) directly before nouns produced ungrammatical Korean and inverted meaning (`"…비교할 수 있음 고민이 있는 환경이라면"`, `"…비교할 수 있음 상황에서"`, `"…비교할 수 있음 쪽에 있다"`).
2. **Dangling Accusative Particle Before Nominal Tag (`NIKL` §20-1 `R-Pen #3`):** `formatLimitationForTone` replaced `"반드시 확인하세요"` with `"사전 확인 필요"` without stripping `[을/를]`, producing `"상세 규격을 사전 확인 필요"`.
3. **Whack-a-Mole Empty Rebuttal Announcer (`NIKL` §19-4 & `#10/#27`):** After `detectKoreanAiSlop` blocked `"한계도 분명하다."`, the template substituted `"반대로 꼭 짚을 한계도 있다."` / `"반대로 꼭 따져볼 제약도 있습니다."` / `"먼저 걸러야 할 조건은 명확하다."`.
4. **Unverified-Identity Self-Contradiction & Catalog Echo (`CORE.md` §6.1 & `#40/#49`):** When `brand`/`model`/`variant` were empty (`바이럴 수납 신박템 (모델 미확인)`), `identity` fell back to `name`, asserting `"이번에 대조한 기준 모델은 바이럴 수납 신박템 (모델 미확인)이라 구분이 분명하다"`, repeating the full name twice in one sentence, and emitting nested `((모델 미확인))` parentheses.
5. **Internal Pipeline Jargon & Bureaucratic Stiffness (`NIKL` §19-4 Downshift & `reading` §1):** Public copy exposed internal workflow terminology (`"로컬 검토 단계에서 단정하지 않으니"`) and stiff report labels (`"식별 기준은"`, `"기대 효용("`, `"사전 확인 필요"`).
6. **Over-200-Char Wall-of-Text Paragraphs & Prose Em-Dash (`skills/style/SKILL.md` §4.1 & `check_prose.py`):** `check_prose.py --genre modern` flagged `[WARN] 200자 초과 서술 문단 8개` and narrative `—` em-dashes (`줄표=2`).

## 3. Module Classification (`CLAUDE.md` §20)

| File / Module | Classification | Responsibility |
| :--- | :--- | :--- |
| `packages/core/src/korean-copy-engine.mjs` | **MODIFY** | Add Hangul morphological tone/inflection converter (`convertPredicateEnding`, separating `하다`-adjectives from `하다`-verbs), `formatPointAsSentence`, `formatPointAsTag`, `wrapLongParagraphs` (`<= 185` chars/paragraph even under `> 500` truncation and multi-tail notices), and `resolveCandidateIdentity` (`hasVerifiedSpec` requiring non-`미확인` `[model, variant]` vs `hasBrandOnly` vs unverified fallback, plus non-echoing `shortSpec`); rewrite `formatLimitationForTone`, `buildKoreanStrategyAngles`, and `buildKoreanDraftTexts` with zero polite leakage in `plain` mode, particle-safe `withJosa` on `불가`, zero `—` em-dashes, zero internal jargon, and strict `<= 500` total code-point / `<= 200` paragraph bounds. |
| `packages/core/src/guardian-checks.mjs` | **MODIFY** | Expand `MANDATORY_DISCLAIMER_STRIPPERS` (`대체 후보`/`유사 제품`, line-preserving sentence-bounded `[광고]` stripping) and expand `detectKoreanAiSlop` from 10 to 16 calibrated rules covering defects 1–6 (including single-line `[광고]` `> 200`-char wall detection, precomposed `ㄴ/ㄹ` `~이유다` without `같은 이유다` false positives, `-요/-세요` slot collisions, and `모델 미확인` certainty self-contradictions) while preserving all `stays-quiet` exemptions. |
| `apps/web/app.js` | **MODIFY** | Align `.draft-card` character pill with Unicode code-point counting (`[...String(draft.text ?? '')].length`) so multi-byte characters match the `<= 500` `Guardian` budget. |
| `docs/spec/CONTENT_OUTPUT_SPEC.md` & `docs/DECISION_LOG.md` | **MODIFY** | Promote v1.4 `storm-credit/novel-writing-skills` prose & `Guardian` specification (explicitly labelling non-regex semantic `58+10α` rules `declared, not enforced` at runtime per `CLAUDE.md` §21) and record Slice L decision. |
| `tests/novelist-korean-copy-audit.test.mjs` | **MISSING -> ADD** | Calibrated known-bad regression suite (all 6 pre-Slice-L defects + single-line `[광고]` wall + `하다`-adjective/polite-leak/josa/brand-only/`모델 미확인` edge cases + `> 500`-char multi-tail truncation) + `stays-quiet` negative-routing suite + fail-closed (`assert.ifError(py.error)`) `check_prose.py --genre modern` parity when `check_prose.py` exists on disk + HTTP E2E (`sqlite` & `json`). |

## 4. Success, Non-Goals & Stop Conditions

- **Non-Goals:** Runtime stays `₩0` deterministic (`externalPublishingEnabled: false`, `ready: false`); zero sibling-repository edits (`storm-credit/novel-writing-skills` read-only); fixed 6-agent roster (`<= 5` tools each) unchanged.
- **Stop Conditions:** Any regression on `AT-10`/`AT-23`/`AT-45` offset-`0` disclosures, any false positive on `stays-quiet` concrete specs/warranties (`설치 가능 조건`, `상판 3.5cm 미만에서는 장착에 한계가 있습니다`, `보증을 제공합니다`), or any `CLAUDE.md` root budget overrun (`<= 200` lines, `<= 16,384` bytes, `<= 900` bytes/item).
- **Completion Proof:** Known-bad calibration red-to-green proof, `npm run verify && npm run orchestra:demo` exit `0`, fail-closed local `check_prose.py --genre modern` `[PASS]` (`0` warnings / `0` 200-char wall paragraphs across standard, unverified, brand-only, and `> 500`-char multi-tail truncated drafts), `360x740` & `1440x900` live browser verification, independent `maos-critic` review (including `Q1~Q5` cold-reader pass) with `0` blockers, and green PR + `main` GitHub Actions.
