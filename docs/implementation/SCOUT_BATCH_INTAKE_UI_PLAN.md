# Scout Batch Intake Studio UI & LF Git Normalization Plan (`Slice P`)

- **Baseline `main` Commit:** `d763e56` (PR #39 merged; Node 20 & Node 24 CI green)
- **Task Branch:** `feat/scout-batch-ui-and-lf`
- **Governing Authorities:** `CLAUDE.md` §§4, 7, 18, 19, 20, 21, `docs/spec/MASTER_SPEC.md`, `docs/pm/A21.md` (`<= 4` top-level entry points, `banned_terms` compliance), `.pm/requirements.yaml` (`REQ-01`, `REQ-02`, `REQ-03`, `REQ-05`)
- **Bound Fixtures & Acceptance Tests:** `F01`, `F02`, `F28`, `AT-01`, `AT-02`, `AT-13`, `AT-14`, `AT-28`, `AT-29`, `AT-39`, `AT-48`

## 1. Four-Option UI/UX Comparison (`CLAUDE.md` §4 · `frontend-design` Two-Pass Review)

| Option | IA & Interaction Design | `360×740` Mobile Fold & `A21.md` IA Fit | Fail-Closed Parser & Receipt Visibility | Verdict |
|---|---|---|---|---|
| **Option 1 (SELECTED)** | **Segmented 2-Tab Capture Modal (`#candidate-dialog`: `단일 제품 빠른 등록` ⇄ `Scout 일괄 관찰 선별`)** + visual **6-Signal Gate Meter Strip** + dual human-line (`제품명 \| 출처1 \| 출처2...`) & strict JSON parser (`apps/web/scout-batch-parser.js`) + 3-bucket visual triage receipt (`선별 등록` / `중복 억제` / `기준 미달 탈락`) with 1-tap studio jump | **Preserves `A21.md` §1.1 4-cluster IA (`UI-02`) and keeps `0px` extra height on `.desk-cta` above the `360×740` mobile fold**; `>= 40px` segmented tabs & `>= 44px` primary CTA | Pure fail-closed ES module rejects `__proto__`/`constructor`/`prototype`, empty/`> 25` batches, malformed/non-array JSON, missing `name`, and invalid/unknown signal keys or tuples in plain Korean; enforces the closed 18-key JSON (`17`-key line) non-upload discovery allowlist in `sanitizeScoutObservationObject`; and passes zero-source lines unfabricated (`sourceRef: ''`) so the server's `no_source_evidence` gate rejects them in the Korean triage receipt | **SELECTED** |
| **Option 2** | Add a 3rd button (`+ Scout 일괄 선별`) to `.desk-cta` opening a separate modal | Wraps/crowds `.desk-cta` at `360px`, pushing first inbox card/empty state toward the mobile fold (`AT-14` §4.8 risk) | Good receipt, poor mobile header density | Rejected |
| **Option 3** | Add a 6th bottom-navigation tab (`발굴`) dedicated to Scout batch paste | Breaks the 5-tab mobile bottom-nav contract (`tests/web-smoke.test.mjs:79`) and `A21.md` 4-cluster IA rule | Over-weights occasional batch intake over daily review | Rejected |
| **Option 4** | Raw JSON-only textarea inside Settings/Backup dialog | Forces a human operator to hand-author JSON brackets/quotes and hides candidate creation inside Backup/DR | Violates human-first copy & plain-verb UX rules | Rejected |

## 2. Visual Token & Layout System (`frontend-design` Pass 2)
- **Palette (Editorial Studio Surface Ladder, WCAG AA `>= 4.5:1`):** `--bg: #F6F4EE` (paper ground), `--surface: #FFFFFF` (elevated sheets), `--surface-tint: #F9F8F4` (meter/receipt stage), `--ink: #151714` (`15.8:1` primary text), `--accent: #1D543E` / `--accent-strong: #103828` (`>= 8.6:1` white-on-forest primary CTA & passed signal pills), `--warn: #8C540D` (`>= 5.7:1` duplicate-suppressed badge), `--danger: #982B2B` (`>= 6.8:1` rejected gate badge).
- **Typography:** `Pretendard Variable` (`word-break: keep-all`, `tabular-nums` on counts/scores, `< 72ch` line width, Korean plain action verbs without `text-transform: uppercase` English eyebrows or developer acronyms like `CSPRNG` inside the modal, zero `A21.md` `banned_terms`).
- **Focal Visual Stage (Zero Wall-of-Text Modal & Clipped 1D Y-Union Dead-Space Ceiling `<= 30%`):** Compact **6-Signal Gate Strip** (`실용성 ≥60` · `시연성 ≥55` · `불편 명확성 ≥55` · `무출처·기믹 자동 탈락`) + signal-profile selector + 1-tap realistic presets, followed on execution by a 3-metric visual triage scoreboard (`선별 등록` / `중복 억제` / `기준 미달`) with the 1-tap `첫 선별 후보 바로 검수하기` CTA placed immediately beneath the scoreboard above per-item chips (`(panelHeight - occupiedLeafYUnion) / panelHeight <= 0.30`, where `occupiedLeafYUnion` is the 1D vertical union of visible leaf control/text Y-intervals clipped to `[dialogTop, dialogBottom]` plus standard `<= 16px` token gaps).

## 3. Module Classification (`CLAUDE.md` §20)

| File | Classification | Planned Change |
|---|---|---|
| `.gitattributes` | **MISSING -> ADD** | Enforce `eol=lf` across tracked text files (`.pm/**`, `docs/pm/**`, source/docs) so Windows `git checkout`/`git pull` never mutates LF SHA-256 hashes in `.pm/plan.yaml` or `.pm/approvals.yaml`. |
| `apps/web/scout-batch-parser.js` | **MISSING -> ADD** | Pure zero-dependency fail-closed parser supporting both human line/pipe paste (`제품명 \| 출처1 \| 출처2 \| 브랜드:...`, including spaced/unspaced `[브랜드]` line-1 prefixes) and strict JSON array paste (`__proto__`/`constructor`/`prototype` block, `1..25` bounds, strict `[0, 100]` numeric & closed 6-key signal checks, closed 18-key JSON / 17-key line non-upload discovery allowlist, Korean actionable diagnostics). |
| `apps/web/server.mjs` | **MODIFY** | Allowlist `/apps/web/scout-batch-parser.js` in `OPERATOR_STATIC_ALLOWLIST` (`200` on `local_dev` & `combined`; `403` blocked on `public_showcase`). |
| `apps/web/{index.html,styles.css,app.js}` | **MODIFY** | Add accessible `role="tablist"` (`ArrowLeft`/`ArrowRight`) segmented capture switcher (`#capture-tab-manual` / `#capture-tab-scout`), single-row `<span class="label-caption">` grid label, `#scout-intake-form`, 6-signal gate visual strip, sample loader chips, visual `#scout-intake-result` receipt (cleared on error/reopen/`reset_demo`), and `'Scout 발굴 후보'` badges across cards & Decision Studio. |
| `tests/scout-batch-intake-ui.test.mjs` | **MISSING -> ADD** | Calibrated RED-first unit + HTTP + static-allowlist tests covering fail-closed parser (`__proto__`/`constructor`/`prototype`, malformed/non-array/commented JSON, `0`/`26` items, invalid/unknown signal keys & tuples, missing `name`, spaced/unspaced `[브랜드]` line-1 paste, zero-source unfabricated pass-through, closed 18-key JSON / 17-key line allowlist & non-upload media clamp), `/apps/web/scout-batch-parser.js` `200` on `local_dev` & `combined` vs `403` on `public_showcase`, and `run_scout_intake -> prepare_for_approval` round-trip. |

## 4. Success & Stop Conditions
- **Success:** `.gitattributes` keeps `pm validate` at `0` errors after checkout; `scout-batch-parser.js` passes all positive/negative tests; live `360×740` mobile & `1440×900` desktop browser verification confirms `0px` horizontal overflow, `>= 40px` tabs / `>= 42–48px` CTAs, `< 30%` modal dead space, and end-to-end `Scout 일괄 관찰 선별 -> 선별 결과 카드 -> 첫 선별 후보 바로 검수하기 -> 원클릭 검수 준비`; `npm run verify`, `pm validate`, and `maos-critic` pass with `0` blockers.
- **Stop Conditions:** All external live APIs remain `ready: false`; `externalPublishingEnabled: false`; zero external npm dependencies; pause (`interrupt_before`) before remote push/PR merge.
