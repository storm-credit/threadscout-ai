# Implementation Status

## Canonical design status

- **Master Design v1 / v1.1 (Option B & Slice O): COMPLETE** — product/platform/showcase/boundary-governed-orchestra/evidence/media/matching/content/approval/publishing/analytics/security design and AT-01~48 are canonical in `docs/spec/`.
- **Harness Design v1: COMPLETE** — `HARNESS_BLUEPRINT`, `HARNESS_ACCEPTANCE_MATRIX`, gap analysis, and coding entry rules define the executable-specification approach.
- Live-account/policy/deployment items remain capability-gated; design completion does not mean production activation.

## Existing prototype / regression assets

Before Master Design v1, the repository implemented Phase 1 through Phase 2F: mobile prototype, fixed six-agent orchestra, practical-novel niche simulation, replay runtime/budgets/receipts/tool broker, versioned evidence store, fixture research, and disabled live-source readiness contracts.

Those assets remain regression evidence unless a later Master-Design slice explicitly promotes/adapts them.

## Coding Spike 0 — IMPLEMENTED AND VERIFIED

Spike 0 proved the no-network Master Harness Contract Spine:

`owner-supplied fixture → Orchestrator → Scout skipped by approved exception → Verifier → Strategist(4) → Writer(4) → Guardian → bound human decision → material mutation → stale/CAS rejection`

It implements F01/F02/F04/F11/F12/F13/F15/F20/F21 and the required Spike 0 acceptance set. It also corrected replay-runtime preflight rejection receipts so budget/attempt failures are auditable. This answered the migration question: the existing runtime can be adapted to Master Design authority/revision semantics without a rewrite.

## Manual-product C vertical slice — MERGED AND VERIFIED

PR #12 merged the first user-facing application slice to `main`:

`manual product input → Opportunity Inbox → owner-supplied evidence verification → four strategies → four drafts → Guardian → owner approve/hold/reject`

Implemented boundaries:

- `GET /api/today` exposes a bounded server read model.
- `POST /api/commands` accepts explicit commands with request IDs and expected revisions.
- browser `localStorage`/`sessionStorage` is not application authority.
- duplicate request IDs are idempotent; stale revisions return HTTP 409 with the current server state.
- material evidence/draft changes invalidate earlier approval.
- specialist commands map only to Verifier / Strategist / Writer / Guardian and route through the explicit Orchestrator service.
- the fixed six-agent registry was preserved at C-slice merge (later right-sized in `Slice O` to an elastic boundary-governed `1` deterministic controller + `4` specialists); deterministic local specialist adapters do not pretend to be live model/provider calls.
- the Opportunity Inbox separates opportunity score from evidence readiness, risk, exact-product state, media-rights state and blocker state.
- Queue and Performance now expose local single-root-post scheduling/manual-publish confirmation (`S07`) and guardrailed deterministic ROI + weekly learning (`S08`, `AT-12`) without claiming live external API automation (`externalPublishingEnabled: false`).

PR #12 merged as `644d3d202f35b4f50d4ac0654d12918231e182ae`; its post-merge main CI succeeded. `docs/implementation/C_VERTICAL_SLICE_ACCEPTANCE.md` records the bounded application proof and limitations.

## Local persistence lock hardening — MERGED AND VERIFIED

PR #13 hardened the C-slice atomic JSON bridge for independent same-host writers without introducing a database or live service.

The application now serializes the full local mutation critical section:

`exclusive local lock → read state → idempotency/CAS checks → apply command → atomic persist → owner-checked release`

Implemented safety behavior:

- exclusive local-filesystem lock creation using Node standard-library file primitives
- bounded retry and fail-closed `storage_lock_timeout` / HTTP 503
- conservative stale abandoned-lock recovery
- unique lock-owner token so an old holder cannot delete a successor lock
- independent store instances preserve both concurrent writes
- duplicate `requestId` remains single-apply across independent stores
- API storage-lock failure returns an Orchestrator failure receipt and leaves state unchanged
- capability metadata explicitly reports `single_host_local_filesystem`; the implementation does not claim network-filesystem or distributed locking

PR #13 merged to `main` as `97fc8c7b340728dcc13756366f86fba3a4b099ce`. Post-merge main CI Run #170 completed successfully. `docs/implementation/PERSISTENCE_LOCK_HARDENING_PLAN.md`, `PERSISTENCE_LOCK_HARDENING_REFERENCE_REVIEW.md`, and `PERSISTENCE_LOCK_HARDENING_ACCEPTANCE.md` record the decision, proof and limitations.

## Candidate dedupe guardrail — IMPLEMENTED AND FINAL-PR VERIFIED ON PR #14

PR #14 adds a deterministic duplicate/near-duplicate portfolio guardrail over the persisted manual-candidate history without changing Verifier's product-truth authority.

### Exact duplicate

Automatic suppression requires complete normalized **brand + model + variant** equality against an active non-synthetic candidate. Source/seller URL and display-name equality are deliberately not exact identity keys.

- exact duplicate at ingestion does not create a second candidate
- if later Verifier identity edits make an existing record exact-duplicate, that record becomes `suppressed_duplicate` so its audit/history remains persisted
- exact suppression remains request-id idempotent and survives server reload

### Possible duplicate

Conservative normalized-name/token similarity may create `possible_duplicate` only when there is no known brand/model/variant contradiction.

- fuzzy/name similarity never manufactures `exact` product identity
- possible duplicates enter `duplicate_review`
- specialist work and ordinary hold/reject/approval decisions are blocked until explicit owner resolution
- `distinct` resumes normal verification; `duplicate` suppresses the record from the primary inbox while preserving server audit/state
- `distinct` is bound to the candidate identity signature so unchanged identity is not repeatedly reopened; identity changes are reassessed
- stale duplicate-resolution revisions fail through the existing HTTP 409 CAS boundary

### Portfolio / mobile UI

Pending duplicate reviews are priority-included in the bounded five-card Opportunity Inbox before score-based remainder selection. This prevents a low-score correctness task from becoming unreachable and keeps opportunity score from acting as the only inclusion authority.

The mobile workspace exposes matched candidate identity, similarity rationale, `서로 다른 제품`, and `중복으로 억제` actions. Evidence/content/approval controls are disabled while duplicate review is pending.

### Automated proof

Final PR-head GitHub Actions Run #182 (`31900089520`) on head `2ecb8811f96cdc35e070b6bbc31f591a728e86d9` completed successfully with **102 tests / 102 pass / 0 fail** plus `npm run orchestra:demo` success.

The suite covers exact suppression, source-URL mutation boundaries, known model/variant conflicts, possible duplicate review, specialist/human-decision bypass prevention, explicit resolution, identity-bound rechecks, post-verification suppression/reopening, portfolio priority inclusion, stale CAS, reload/idempotency, mobile controls, persistence locking, C-slice/Spike 0 regressions, fixture research and disabled live-source readiness.

`docs/implementation/CANDIDATE_DEDUPE_GUARDRAIL_PLAN.md`, `CANDIDATE_DEDUPE_REFERENCE_REVIEW.md`, and `CANDIDATE_DEDUPE_ACCEPTANCE.md` record four options, implementation self-review findings, source/reference boundaries, acceptance proof and limitations.

PR-head verification is complete. **PR #14 merged to `main` as `badb5ac`** — this paragraph previously still said merge and post-merge CI remained required, which was stale.

## AT-14 owner suppression — MERGED, BROWSER-VERIFIED, COMPLETE

Branch `feat/at14-user-suppression`, based on `1a104ee` (head of open PR #16) rather than `main`, because
`origin/main` carries no first-screen selection code at all — the ranking stage the approved pipeline puts
suppression in front of exists only on that branch.

Owner suppression is a deterministic faceted rule set: `{ axis, value, reason, createdAt, expiresAt }` over
the four axes `DAILY_OPERATING_MODEL.md` lists, matched by normalized equality. The rule set is **unordered
and any-match-wins** — no rule depends on its position — and suppression is a hard exclusion above the review
floor rather than a score deduction, because AT-14's "honor until the user reverses it" is a guarantee and a
deduction is outweighable.

Implemented boundaries:

- suppression is applied before ranking, per the approved pipeline, and carries its own `owner_suppressed`
  exclusion reason
- the reason is required, persisted, and inspectable per rule
- `복원` exempts that candidate and leaves the rule standing; removing the rule is a separate command
- user suppression never reuses the `suppressed_duplicate` state; a test asserts the two remain
  distinguishable on the same candidate, and `candidate-dedupe*.mjs` is untouched
- suppressing a candidate does not resolve or discard a pending duplicate review
- an expired rule stops suppressing on read, with no write in between
- suppression commands route `orchestrator → human_approval → orchestrator`; no specialist, no seventh agent
- stale revisions fail through the existing HTTP 409 CAS boundary; request ids stay idempotent; state
  survives reload and independent store instances

Automated proof: **145 tests / 145 pass / 0 fail** plus `npm run orchestra:demo` success, with 22 new tests.
A live HTTP run against a started server returned `candidate_suppressed` with the human-route receipt.

`docs/implementation/USER_SUPPRESSION_PLAN.md` (contract and four options),
`USER_SUPPRESSION_REFERENCE_REVIEW.md` (§16 gate), and `USER_SUPPRESSION_ACCEPTANCE.md` (proof, two
deviations, eight recorded findings, and the discharged completion gates) carry the detail.

**Complete, merged 2026-08-29 as `484956e` (PR #17).** `CLAUDE.md` §18 browser verification was
performed and passed 15/15: a real browser at 360x740 (DPR 3, touch on), every control driven by real
mouse input dispatched only after the click point was confirmed to hit-test to the control, covering
the suppress dialog, both reason rejections, a blocked axis failing closed, `복원`, `상세 보기`, the
dialog's two dismiss controls, reload persistence confirmed on disk, and four separate no-horizontal-
scroll measurements. PR-head CI and post-merge `main` CI (`33240991809`) both passed.

Three follow-ups came out of that run and are **open against the project, not against this slice**:
server error strings surface to the owner in English (§4.7, pre-existing and repo-wide), the
all-suppressed empty-state line sits 39px below the mobile fold (§4.8), and
`tests/persistence-lock.test.mjs` is load-flaky on Windows while green on CI (§4.6).

## Current precise status

**DESIGN COMPLETE / HARNESS DESIGN COMPLETE / SPIKE 0 VERIFIED / MANUAL-PRODUCT C VERTICAL SLICE MERGED / LOCAL SAME-HOST PERSISTENCE SERIALIZATION MERGED / MANUAL-CANDIDATE DEDUPE GUARDRAIL MERGED / AT-14 OWNER SUPPRESSION BROWSER-VERIFIED AND MERGED / OPTION B SQLITE WAL + HYBRID STUDIO UI + PUBLIC VERIFIED SHOWCASE (`AT-45..48`, `F25..28`) MERGED (`19cb31a`, PR #26) / LIVE PREFLIGHT & SINGLE-ROOT-POST PUBLISHER STATE MACHINE MERGED (`b44bcaa`, PR #27) / LOCAL SCHEDULE QUEUE (`S07`) + GUARDRAILED ANALYTICS & ROI (`S08`, `AT-12`) + PROVENANCE (`AT-13`) MERGED (`c797e46`, PR #28) / ISSUE & PUBLIC-FIGURE TWO-AXIS GOVERNANCE (`G0–G4` × `R0–R5`, `AT-03/27/30/37`) + DISCOVERY-VS-PUBLICATION MEDIA RIGHTS FUNNEL (`AT-05/26/31`) + CALIBRATED REPO GOVERNANCE & `Floor Guard` (`AT-39`) MERGED (`0876726`, PR #29) / OPERATOR AUTH BOUNDARY + READ-ONLY PUBLIC `/showcase` SURFACE ISOLATION & ZERO-COST DEPLOYMENT ARTIFACTS MERGED (`59012d5`, PR #30) / COMMERCIAL FUNNEL, MONOTONIC `#NNN` RESERVATION, RAW-STOREFRONT GUARD & `/showcase` INTEGRITY MERGED (`4148604`, PR #31) / NOVELIST KOREAN ANTI-AI COPY ENGINE (`polite`/`plain`) + PROPORTIONAL SHOWCASE EXPIRY & SNAPSHOT RE-CONFIRMATION MERGED (`fb6dfdd`, PR #32) / DYNAMIC `/showcase` OPEN GRAPH PREVIEW & `1080×1350` SLIDE-2 INSPECTION CARD PNG EXPORTER MERGED (`2b4e330`, PR #33) / OPERATOR `6+` ARCHIVE REACHABILITY, FAIL-CLOSED `reset_demo` GUARD & SHA-256 STATE BACKUP/RESTORE MERGED (`67ebc09`, PR #34) / ZERO-COST STATIC `/showcase` `.zip` EXPORTER & `MAOS 0.2.3` GOVERNANCE MERGED (`26b1e28`, PR #35) / `storm-credit/novel-writing-skills` KOREAN COPY ENGINE OVERHAUL & 16-RULE CALIBRATED `Guardian` GATE MERGED (`dfca21d`, PR #36) / CLIENT-SIDE `1080×1350` SLIDE-1 REAL-PHOTO HOOK COVER COMPOSER & 1-CLICK ORCHESTRATOR PREPARATION (`prepare_for_approval`) MERGED (`a212526`, PR #37) / `pm-core v0.8` ONBOARDING (`.pm/` + `docs/pm/`) + DBA EXACT-INTEGER MICRO-KRW BUDGET LEDGER (`busy_timeout=5000` & `up->down->up` ROLLBACK) + SRE `/healthz` vs `/readyz` PROBE SPLIT & REDACTED `x-trace-id` STRUCTURED LOGGING (`Slice N`, PR #38 `1d3238d`) MERGED / ELASTIC BOUNDARY-GOVERNED ORCHESTRA (`1` DETERMINISTIC CONTROLLER + `4` SPECIALISTS, `18` BROKER TOOLS, UNIFIED `1,200 micro-KRW/char`, `run_scout_intake`, PR #39 `d763e56`) MERGED / WEB STUDIO `Scout` 6-SIGNAL BATCH INTAKE UI (`scout-batch-parser.js`) & `.gitattributes` LF NORMALIZATION (`Slice P`, PR #40 `fae4c88`) MERGED / ZERO-DOWNTIME DUAL-KEY SECRET ROTATION (`[active, previous]`, `<= 7d` OVERLAP & S1 `0s` REVOKE) + ZERO-DEP `package-lock.json` v3 & SHA-256 CI `gitleaks` SUPPLY-CHAIN GATE (`Slice Q`) IMPLEMENTED & VERIFIED / LIVE EXTERNAL APIS OFF.**

This status intentionally does **not** claim external live-API readiness. Default persistence is now Node 24 built-in `node:sqlite` (`DatabaseSync` WAL + `STRICT` + Hangul NFD Jamo `FTS5(trigram)` + dedicated `readOnly` `/api/showcase` handle, with `THREADSCOUT_STORAGE_MODE=json` fallback preserved). External live Threads/Coupang/Naver network calls remain disabled (`ready: false`, `externalPublishingEnabled: false`).

## Live capability state

Still intentionally disabled:

- Threads keyword discovery for the target app/account
- Threads insights
- Threads automated publishing (manual single-root-post copy only; zero automated comments/self-replies)
- live network calls to Coupang Partners Open API and external scraping (local Coupang `<= 10/hr` limiter & Naver Shopping Connect manual snapshot validator are implemented offline)
- automated listing discovery beyond owner-supplied destinations
- live Scout/global candidate dedupe
- third-party media download/transform/republish without action-specific rights evidence
- external schedule dispatch/reconciliation (local schedule queue `S07`, preflight drift checks, manual-publish `BS-60` lock, and `THREADSCOUT_GLOBAL_KILL_SWITCH` are implemented offline; external network dispatch remains disabled)
- autonomous live analytics ingestion (deterministic local `OutcomeSnapshot` + `estimateNetYieldKrw` ROI + `AT-12` guardrailed `learning_summary` `S08` are implemented offline; no live Threads/affiliate network polling)

No credential, external npm framework dependency, live model provider call, live-network enablement, unjustified specialist agent lacking an `agent-vs-skill.md` boundary, or automated external publication path is introduced.

## Post-AT-14 maintenance fixes on `main` (PRs #19–#23)

- **PR #19 (`67082fe`):** closed AT-14 completion gates in status documentation.
- **PR #20 (`b923a9f`):** unified the empty-day string (`오늘 추천 없음`) across `docs/spec/` and added the cross-spec agreement test in `tests/contract-depth.test.mjs`.
- **PR #21 (`58a4840`):** isolated persistence-lock test setup from its own lock-timeout budget on Windows.
- **PR #22 (`7689e26`) & MAOS `0.2.1` sync (`2026-11-27`):** upgraded `CLAUDE.md` §21 to canonical MAOS `0.2.1`, compacted `CLAUDE.md` under the `<= 200`-line root cap, and recorded the §11 Exercised ledger in `docs/AGENT_OS_ADOPTION.md`.
- **PR #23 (`4ae6afb`):** translated user-facing server validation errors to Korean while preserving structured field diagnostics (resolving the §4.7 follow-up from AT-14 browser verification).

## Option B Commercial Showcase, SQLite WAL & Hybrid Editorial Studio (`2026-11-27`, IMPLEMENTED & VERIFIED)

On `2026-11-27`, after comparing four commercial options and four UI/UX + DBA options and running `maos-critic` independent verification, the owner approved **Option B + Director's Hybrid Studio Proposal**:
- **Core & Guardian (`AT-45..47`, `F25..27`):** Offset-`0` direct/indirect statutory disclosure check, `BS-60` post-publish non-commercial lock, incentivized comment/DM bait blocker, Korean anti-AI-slop conjugated-stem check with mandatory `AT-10`/`AT-23` disclaimer pre-stripping (`stays-quiet`), closed 9-field `PublicShowcaseCard` projector + Markdown exporter (`public-showcase-projector.mjs`), and deterministic dual-affiliate mapper + `<= 10/hr` Coupang limiter (`affiliate-yield-service.mjs`).
- **Runtime Hardening (`AT-48`, `F28`):** Cumulative `(candidateId, lifecycleEpoch)` token/KRW ceiling tracker (`createLifecycleBudgetTracker`), 128-bit CSPRNG hex-nonce passive-data fencer (`passive-data-fencer.mjs`), and child-process secret scrubber (`scrub-env.mjs`).
- **DBA (`packages/database/src/sqlite-store.mjs`):** Zero-dependency Node 24 `node:sqlite` (`WAL` + `STRICT` + Hangul NFD Jamo `FTS5(trigram)` + `readOnly: true` `/api/showcase` handle + `BS-60` irreversible DB trigger), eliminating the 50-candidate truncation bug while preserving `THREADSCOUT_STORAGE_MODE=json` and fixing Windows NTFS `DELETE_PENDING` `EPERM` lock contention in `locked-application-store.mjs`.
- **UI/UX (`apps/web/{index.html,styles.css,app.js,showcase.html,showcase.js}`):** Compact above-the-fold Action Desk (resolving the AT-14 §4.8 39px below-the-fold mobile empty-state issue), 15-second 2-field + preset Quick Capture modal, 3-Step Tabbed Decision Studio (mobile sheet `< 1120px` + right-docked 2-column Split Studio `>= 1120px`), editorial magazine `/showcase` with offset-`0` statutory disclosure and `#NNN` / Hangul instant search, and live preflight checklist on the `예약` (`queue`) tab (`GET /api/preflight`).
- **Publisher & Live-Activation Preflight (`packages/core/src/threads-publisher-service.mjs`, `packages/orchestra/src/live-activation-preflight.mjs`):** Default-deny `no reply_to_id` / multi-post blocker (`CLAUDE.md` §5), single-use hash-bound approval verification, dispatch-time `/showcase` commercial solicitation recheck (`PUBLISHING_SPEC.md` §5), `unknown != failed` timeout reconciliation state machine (`PUBLISHING_SPEC.md` §7), and redacted live readiness evaluator (`npm run preflight:live` / `GET /api/preflight`) keeping live external APIs off (`ready: false`).
- **Issue/Public-Figure Governance, Media Rights Funnel & Calibrated `Floor Guard` (`packages/core/src/issue-media-governance.mjs`, `scripts/check-governance-and-floor.mjs`):** Non-substitutable two-axis `G0–G4` × `R0–R5` decision matrix (`AT-03`, `AT-27`, `AT-30`, `BS-26`, `BS-27`), discovery-vs-publication media fallback funnel (`user_owned > licensed_commercial > permitted_embed > text_only > hold`, `AT-05`, `AT-26`, `AT-31`, `AT-37`, `BS-22`), and calibrated executable traceability + diff-scoped MAOS `0.2.1` `Floor Guard` (`npm run check:governance`, `AT-39`).
- **Operator Auth Boundary & Public `/showcase` Surface Isolation (`apps/web/operator-auth.mjs`, `apps/web/server.mjs`, `Dockerfile`, `.env.example`, `docs/DEPLOYMENT_GUIDE.md`):** Three-posture surface isolation (`local_dev | combined | public_showcase`), constant-time `HMAC-SHA256` `timingSafeEqual` token/session verification (`HttpOnly; SameSite=Strict` cookie + `Bearer` + CSRF origin/header & DNS-rebinding guards + bounded IP brute-force limiter), closed static-file allowlists blocking server `.mjs` source reads, SQLite `readOnlyMode: true` (`query_only = ON`) zero-write public showcase server (`npm run start:showcase`), and production non-root Node 24 container packaging (`SECURITY_ARCHITECTURE.md` §§1–3, merged as PR #30 `59012d5`).
- **Commercial Funnel, Monotonic `#NNN` Reservation & `/showcase` Integrity (`packages/core/src/affiliate-yield-service.mjs`, `packages/core/src/public-showcase-projector.mjs`, `apps/web/application-state.mjs`, `apps/web/showcase.js`):** Non-synthetic monotonic `#NNN` reservation at `evidence_ready`, commercial-only `#NNN` pointer injection (`BS-60`/`AT-45`), fail-closed raw storefront URL block (`coupang.com/vp`, `smartstore.naver.com`, `brand.naver.com` without tracking params) + generic `naver.me`/`bit.ly` confirmation warning without HTTP fetching (`CLAUDE.md` §12), `verifiedPros`/`verifiedLimitation` binding into `materialRevision` & `evidencePacket` (`BS-37`, zero `whyNow` fallback `BS-61`), advisory yield & rolling 20-post `portfolioMix` (`0/0 -> NOT_MEASURED`, `BS-03`/`BS-57`), and `/showcase/:cardNumber` share-link copy + HTTPS non-loopback `.dest-btn` `referrerpolicy="origin"` (merged as PR #31 `4148604`).
- **Novelist Korean Anti-AI Copy Engine & Showcase Snapshot Re-Confirmation (`packages/core/src/korean-copy-engine.mjs`, `packages/core/src/guardian-checks.mjs`, `packages/core/src/public-showcase-projector.mjs`, `apps/web/application-state.mjs`, `apps/web/app.js`):** Phonetic Korean josa combiner (Hangul + `ㄹ` batchim + digits + Latin units + bracket unwrapping), 4-angle Novelist-grounded Threads copy engine with `polite`/`plain` tone toggle and varied middle cadence, calibrated `detectKoreanAiSlop` expansion (`A-8`, `A-15`, `A-19`, `A-21`, `C-11`, `D-4`, `D-8`, `D-10` with statutory `[광고]` pre-stripping & `stays-quiet`), stateless structured identity spec paste filler, proportional expiring-soon alert (`0 < remainingMs <= min(24h, ttlMs * 0.25)`), and zero-budget `reconfirm_showcase_snapshot` rebinding `approvalHash` while marking `stale` on drift (`AT-44`, `AT-48`, merged as PR #32 `fb6dfdd`).
- **Dynamic Showcase Open Graph Social Preview & `1080×1350` Slide-2 Inspection Card PNG Exporter (`packages/core/src/showcase-og-renderer.mjs`, `apps/web/card-visuals.js`, `apps/web/server.mjs`, `apps/web/app.js`, `apps/web/showcase.js`):** Dynamic `<meta property="og:*">` & `<meta name="twitter:*">` HTML injection on `/showcase` and `/showcase/:cardNumber` (verbatim offset-`0` `disclosureText` on monetized `og:description` per `AT-45`; `publishableMediaUrl` promotion when `user_owned`/`licensed_commercial` and zero-dependency `1200×630` `node:zlib` `image/png` fallback at `/api/showcase/:cardNumber/og.png` + `/card.svg`; `noindex, nofollow` zero-leak metadata and `404`/`503` visual assets on withdrawn/expired/kill-switched cards) plus 1-click client `<canvas>` `1080×1350` (`4:5`) Slide-2 inspection card `.png` export consuming strictly closed `PublicShowcaseCard` fields (`BS-37`, `BS-60`, `BS-61`, merged as PR #33 `2b4e330`).
- **Operator `6+` Archive Reachability, Default-Deny `reset_demo` Protection & Checksummed State Backup/Restore (`packages/core/src/state-backup-service.mjs`, `apps/web/candidate-dedupe-store.mjs`, `apps/web/application-state.mjs`, `packages/database/src/sqlite-store.mjs`, `apps/web/server.mjs`, `apps/web/app.js`):** Disjoint `today.candidates` (`<= 5`) ⊔ `today.excluded` partition keeping `6th+` candidates and active/expiring `#NNN` showcase cards reachable across `#overflow-archive-block`, stage worklists, and Orchestrator dispatch while preserving full-pool `computeActiveMonetizedShowcase` (`BS-60`/`AT-45`); server-enforced `409 protected_operational_data` `reset_demo` confirmation gate (`confirmPhrase === '예시초기화'`) with store-lifetime `safetyLedger` preserving `nextCardNumber`, irreversibly consumed `consumedApprovalHashes` (keeping pre-dispatch `cancel_schedule` & `reconcile_unknown_schedule(false)` releasable), `BS-60` `(candidateId, cardNumber)` locks, and `AT-48` `(candidate_id, lifecycle_epoch)` budgets across resets and disaster-recovery restores; and authenticated zero-secret SHA-256 checksummed `GET /api/backup` + fail-closed `restore_state_backup` (merged as PR #34 `67ebc09`).
- **Zero-Cost Static `/showcase` Bundle Exporter & `MAOS 0.2.3` Governance (`packages/core/src/static-showcase-exporter.mjs`, `scripts/export-static-showcase.mjs`, `apps/web/showcase.js`, `apps/web/server.mjs`, `scripts/check-governance-and-floor.mjs`):** Zero-dependency static `/showcase` site & PKZIP (`.zip`) exporter (`GET /api/showcase-export.zip` + `npm run export:showcase`) for Cloudflare Pages / Netlify Drop / GitHub Pages (root or subpath), preserving the closed 9-field `PublicShowcaseCard` schema (`entries[].card`), baked offset-`0` Open Graph `<meta>` + `1200×630` PNG/SVG assets, `AT-14` suppression + TTL filtering at export time, and client-side `entries[].expiresAt` TTL auto-withdrawal + offline `#NNN`/Hangul search in `showcase.js`, paired with `minimum-action-agent-os` `0.2.3` `<= 16 KiB` root / `<= 900B` per-item / `<= 450L` state / derived-export governance guards (merged as PR #35 `26b1e28`).
- **Shared `storm-credit/novel-writing-skills` Korean Copy Engine Overhaul & 16-Rule Calibrated `Guardian` Gate (`packages/core/src/korean-copy-engine.mjs`, `packages/core/src/guardian-checks.mjs`, `docs/spec/CONTENT_OUTPUT_SPEC.md` v1.4, `tests/novelist-korean-copy-audit.test.mjs`):** Overhauled `buildKoreanStrategyAngles` and `buildKoreanDraftTexts` against `storm-credit/novel-writing-skills` (`CORE.md` §5.1·§6·§6.1, `NIKL` §§19–20, `style` §4.1, and fail-closed `tools/check_prose.py --genre modern`) with Hangul Jamo morphological inflection (`convertPredicateEnding` + `conjugateAeoInfinitive` separating `하다`-adjectives from action verbs, `-(으)세요/-죠` imperatives, `-는다` vowel harmony, `ㄹ`-drop/`ㅣ`-stem adjectives, and particle-safe `불가`), `hasVerifiedSpec` vs `hasBrandOnly` vs `모델 미확인` separation, `<= 200`-char mobile paragraph wrapping across `> 500`-char multi-tail truncation, and 16 calibrated `detectKoreanAiSlop` rules (merged as PR #36 `dfca21d`).
- **Client-Side `1080×1350` Slide-1 Real-Photo Hook Cover Composer & 1-Click Orchestrator Preparation (`apps/web/card-visuals.js`, `apps/web/manual-orchestrator.mjs`, `apps/web/application-state.mjs`, `apps/web/candidate-dedupe-store.mjs`, `apps/web/candidate-suppression-store.mjs`, `packages/database/src/sqlite-store.mjs`, `apps/web/{index.html,app.js,styles.css,server.mjs}`, `docs/spec/CONTENT_OUTPUT_SPEC.md` v1.5, `tests/slide1-photo-cover-and-oneclick-prep.test.mjs`):** Added code-enforced media-rights-gated (`owned`/`user_owned`/`licensed`/`explicitly_licensed` only, blocking `aiGeneratedDepictsRealPerson` & `syntheticDeceptiveBeforeAfter` per `AT-05`/`AT-26`/`AT-37`/`BS-22`) local browser `1080×1350` Slide-1 Real-Photo Hook Cover PNG composer (`createImageBitmap` EXIF-oriented decode + `FileReader` `data:` CSP-safe fallback, unobstructed `>= 420px` photo stage with `'center'|'top'|'bottom'` vertical crop focus, solid `#FFFFFF` editorial dock with strict 9-key `additionalProperties: false` `PublicShowcaseCard` validation, offset-`0` verbatim `[광고]` banner, and `BS-60` non-commercial stamp omission, zero server upload/external fetch), plus Orchestrator-supervised 1-click `prepare_for_approval` (`Verifier -> dedupe -> Strategist -> Writer -> Guardian` stopping strictly before `review_decision`, with pre-route `store.tryReplayOrConflict` idempotency across all 5 `pipelineStatus` outcomes, mid-pipeline `AT-48` `429 budget_exhausted` rollback, and `'stale'` rebuild unblocking on `request_strategies`/`request_drafts`, merged as PR #37 `a212526`).
- **`pm-core v0.8` Onboarding & DBA/SRE Production Hardening (`Slice N` — `.pm/*`, `docs/pm/*`, `packages/core/src/observability-service.mjs`, `packages/database/src/sqlite-store.mjs`, `packages/orchestra/src/model-runtime.mjs`, `apps/web/application-state.mjs`, `packages/core/src/state-backup-service.mjs`, `apps/web/server.mjs`, `Dockerfile`, `tests/dba-sre-production-hardening.test.mjs`):** Onboarded ThreadScout AI (`hybrid` + `internal`, `data_tier: internal`, `value_mode: commercial`, `obsidian_hubs: true`, `REQ-01..12`) to deterministic `pm-core v0.8` in an isolated zero-runtime-diff commit (`0668c2e`), then closed both surfaced production gaps: migrated SQLite `lifecycle_budgets` from `REAL` (`cost_krw`, `max_cost_krw`) to exact integer `micro-KRW` (`cost_micro_krw INTEGER`, `max_cost_micro_krw INTEGER`, `currency_code TEXT = 'KRW'`, `1 KRW = 1,000,000 micro-KRW`) with automatic lossless legacy `REAL` upgrade, `up -> seed -> down -> up` rollback reconciliation (`TC-09`), exact integer budget accumulation across `model-runtime.mjs`/`application-state.mjs`/`state-backup-service.mjs`, and `PRAGMA busy_timeout = 5000;` across RW + RO handles; separated zero-I/O process liveness (`GET/HEAD /healthz` + `Dockerfile` `HEALTHCHECK`) from config/store-verifying readiness (`GET/HEAD /readyz`, preserving `/api/health` parity and zero disk writes on `public_showcase`) with transient init-failure recovery; and added W3C/RFC-9110-validated `x-trace-id` correlation plus secret/token/cookie/PII-redacted (`[REDACTED]`) structured JSON telemetry (`TC-10`, verified via `pm validate` `0` errors, `npm run verify` + live HTTP smoke, and `maos-critic` Round 15 Round 2 `PASS_WITH_RISKS` with `0` blockers, PR #38).
- **Orchestra Boundary Right-Sizing & Web/Orchestra Unification (`Slice O` — `CLAUDE.md` §7, `packages/orchestra/src/*`, `apps/web/{manual-orchestrator,application-state,candidate-dedupe-store,server}.mjs`, `packages/core/src/{provenance-lineage,state-backup-service}.mjs`, `packages/database/src/sqlite-store.mjs`, `scripts/check-governance-and-floor.mjs`, `tests/orchestra-boundary-rightsizing.test.mjs`):** Repealed the legacy `FIXED_AGENT_COUNT = 6` hardcoding in favor of elastic MAOS `agent-vs-skill.md` boundary governance (`<= 5` tools per node + mandatory `boundaryBasis`); reclassified `orchestrator` as a deterministic hub router (`modelChoices: 0`, `0` fake LLM calls); merged viewpoint-only `strategist` + `writer` into a single `writer` specialist (`4` tools, unified `angles[4]` + `drafts[4]` `draft_bundle`, cutting `prepare_for_approval` specialist calls from `4 -> 3` while keeping `request_strategies`/`request_drafts` backward-compatible); registered 16-rule decidable checks as `guardian_gate` in `DETERMINISTIC_SERVICES`; wired all 18 specialist tool handlers into `ToolBroker` (`createOrchestraToolHandlers`); unified budget accounting at `1,200 micro-KRW/char` (`DEFAULT_MICRO_KRW_PER_CHAR`); added `run_scout_intake` batch 6-signal triage to Web Studio; and preserved legacy `fixedAgentCount: 6` + unconstrained `>= 2` elastic backup restore compatibility (`CHG-01`, `D-06`, `maos-critic` Round 16 Round 2 `PASS_WITH_RISKS` with `0` blockers, merged as PR #39 `d763e56`).
- **Web Studio `Scout` Batch Intake UI & `.gitattributes` LF Normalization (`Slice P` — `.gitattributes`, `apps/web/scout-batch-parser.js`, `apps/web/{server.mjs,index.html,styles.css,app.js}`, `tests/scout-batch-intake-ui.test.mjs`):** Added `.gitattributes` (`* text=auto eol=lf`) eliminating Windows `core.autocrlf` SHA-256 drift on `.pm/**` & `docs/pm/**`; exposed `run_scout_intake` in Web Studio via a segmented 2-tab `#candidate-dialog` (`#capture-tab-manual` ⇄ `#capture-tab-scout`, `0px` extra header height above `360×740` mobile fold, `9.29% <= 30%` modal dead space), visual 6-signal gate strip, pure fail-closed `parseScoutBatchInput` (`|`-delimited lines + strict JSON blocking `__proto__`/`constructor`/`prototype` & stripping privilege flags, operator-only static allowlist `403` on `public_showcase`), 3-bucket triage scoreboard (`선별 등록` / `중복 억제` / `기준 미달 탈락`), `'Scout 발굴 후보'` card/workspace provenance badges, and 1-tap `첫 선별 후보 바로 검수하기 -> 원클릭 검수 준비 -> #001 승인` verified live in `browser` at `360×740` & `1440×900` (`D-07`, `TC-12`, merged as PR #40 `fae4c88`).
- **Zero-Downtime Dual-Key Operator Secret Rotation & Supply-Chain Gate (`Slice Q` — `package-lock.json`, `.gitleaksignore`, `.github/workflows/ci.yml`, `apps/web/{operator-auth,server,application-state}.mjs`, `packages/core/src/observability-service.mjs`, `scripts/check-governance-and-floor.mjs`, `tests/dual-key-rotation-and-supply-chain.test.mjs`):** Added constant-time `[active, previous]` rotation for `THREADSCOUT_OPERATOR_TOKEN` & `THREADSCOUT_SESSION_SECRET` (`active_key`-only cookie signing, `[sessionTtlSeconds, 7d]` bounded overlap / UTC `rotationExpiresAt`, non-lockout retired-cookie `Max-Age=0` clear vs `429` forged-cookie lockout, `0s` S1 `emergencyRevokePrevious` & fail-closed `rotateOperatorSecrets`, cumulative `[REDACTED]` scrubbing across current & retired values), pinned zero-dependency `package-lock.json` (`lockfileVersion: 3`) + `evaluateSupplyChainGovernance` (freezing 3 historical `.gitleaksignore` fingerprints), and added CI `npm ci`, `npm audit --audit-level=high`, and SHA-256-pinned `gitleaks v8.24.2` (`D-08`, `TC-13`, clearing `W-SEC-SUPPLY-CHAIN-MISSING`).

## Remaining explicit boundaries

- Live network credentials/activation (`THREADS_*`, `COUPANG_*`, live LLM API keys) remain off (`ready: false`) until explicit owner live-activation slice
- No UPC/EAN/GTIN or external catalog matching exists
- Multi-host distributed cloud database replication remains future post-solo-validation scope (current SQLite WAL is single-host ACID)

## Next safe implementation boundary

Do not jump directly to public posting without live-account preflight. With Option B's local SQLite WAL, Hybrid Studio UI, `/showcase` 9-field projector, dual-affiliate mapper/rate-limiter, offset-`0` & anti-AI-slop Guardian checks, and `(candidate_id, lifecycle_epoch)` budget/fence guardrails (`AT-45..48`, `F25..28`) now verified locally (`ready: false` for live APIs), any future live-activation slice must separately verify:
1. Live Meta Threads App Review permissions (`threads_basic`, `threads_content_publish`, `threads_keyword_search`), single-post idempotency/reconciliation, and external secret vaulting.
2. Live Coupang Partners Open API approval (`>= ₩150,000` threshold) and live LLM provider key routing under the enforced `(candidate_id, lifecycle_epoch)` KRW ceiling.
3. Public domain/TLS deployment of the read-only `/showcase` endpoint with external global kill-switch monitoring.
