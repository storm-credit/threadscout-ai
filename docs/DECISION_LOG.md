# Decision Log

## 2026-08-08 — Repository working name

Use `threadscout-ai` and `ThreadScout AI`.

---

## 2026-08-08 — Approval-first B+C hybrid

Use a personal approval dashboard first, then discovery and learning. Truth, exact identity, rights, Guardian review, and human approval precede automation.

---

## 2026-08-08 — Fixed six-agent orchestra

Use Orchestrator, Product Scout, Evidence Verifier, Content Strategist, Threads Writer, and Integrity Guardian. Price is Verifier evidence, not an agent.

---

## 2026-08-08 — Practical demonstrable novel items

Select 실용 시연형 신박템 after comparing four niche options. Problem clarity, demonstration, and utility receive 60% of the score.

---

## 2026-08-08 — Provider-neutral replay runtime

Select a provider-neutral interface and deterministic replay after four runtime options. Add budgets, receipts, schema checks, and strict tool brokerage before live models.

---

## 2026-08-08 — Content-addressed JSONL evidence store

Select local content-addressed objects and per-run hash-chained JSONL after comparing in-memory, JSONL, SQLite, and managed database options.

---

## 2026-08-08 — Read-only fixture research before live sources

Select a fixture-first read-only adapter contract after four options. Prove source policy, privacy, provenance, rights, timestamps, role boundaries, normalization, persistence, and invalidation before live data.

---

## 2026-08-08 — Prepare Threads + NAVER source stack without activation

Future source stack: Threads as primary discovery, NAVER API HUB trends as Korean corroboration, manual references as fallback; Google Trends alpha deferred and Coupang Seller Open API rejected for general affiliate discovery. Keep every network source disabled until account-specific approval.

---

## 2026-08-12 — Freeze implementation and establish canonical Master Spec

### Original state

Prototype implementation had progressed through agent orchestration, replay, evidence storage, fixture research, and disabled live-source readiness. Design information was spread across phase documents, code contracts, and discussion.

### Problem

There was no single authoritative end-to-end product/system specification covering media discovery, celebrity/broadcast issue triggers, exact product matching, affiliate mapping, publishing reconciliation, analytics learning, and explicit handoffs.

### Decision

Freeze runtime/product code and create `docs/spec/` as the canonical design baseline before further implementation.

### Added design domains

- Master Product & System Specification
- Product Requirements and User Flows
- Fixed Agent Contracts and Handoffs
- Canonical Data Model
- Source Strategy
- Photo/Video Media Pipeline
- Celebrity/Broadcast/Trend Issue Pipeline
- Exact Product Matching
- Content Strategy
- Affiliate Mapping/Disclosure
- Publishing/Reconciliation
- Analytics/Learning
- Safety/Privacy/Compliance
- Traceability Matrix
- Acceptance Tests
- Design Freeze/Open Questions
- Prototype Gap Analysis

### Public-figure decision

Celebrity/public-figure/broadcast issues are permitted only as public, product-relevant discovery triggers. The system must not become a rumor/private-life account. Product identity, endorsement relationship, media rights, and affiliate destination remain separately verified facts.

### Impact

Existing code is treated as prototype evidence rather than authority. No runtime/product code changes occur during this design cycle. After design approval, implementation tasks must be created from the traceability/gap analysis rather than ad-hoc coding.

### Remaining risks

P0 account-specific questions remain around Threads permissions, authorized product/listing evidence, affiliate network rules, deployment/secret storage, and current media/platform rules. These are explicitly listed in `docs/spec/DESIGN_FREEZE.md` and are not guessed.

---

## 2026-08-12 — Select Opportunity Inbox first-screen design

### Four options

1. chronological feed
2. numeric scoreboard
3. kanban operations board
4. opportunity inbox with five decision cards

### Decision

Select Option 4 for mobile daily operation. Kanban may remain a later desktop operations view.

### Reason

The user needs to decide quickly what is worth inspecting today while seeing why-now, reader value, evidence readiness, risk, media state, and next safe action together.

### Guardrail

A high opportunity score never enables an action that evidence or risk gates block.

---

## 2026-08-12 — Separate ranking from readiness and risk

### Four options

1. one 100-point score
2. opportunity score plus independent readiness/risk/freshness
3. rule tiers only
4. learned ranking model

### Decision

Select Option 2. Keep rule tiers as supporting operational labels and defer learned ranking.

### Reason

One score creates false confidence. Viral or high-intent candidates can still have unresolved identity, rights, or rumor risk.

### Impact

Every candidate exposes:

- opportunity score
- evidence readiness
- risk level
- freshness state

These may disagree by design.

---

## 2026-08-12 — Public-figure issue content is a product trigger, not a gossip lane

### Decision

Use public celebrity, broadcast, sports, event, and cultural moments only when they create a verifiable product-relevant signal.

### Source model

- issue source grades G0–G4
- product relation grades R0–R5
- rumor/private-life grade is blocked
- source reliability, product relation, product identity, and media rights remain separate axes

### Reason

This preserves timely product discovery without turning ThreadScout into a rumor account or allowing celebrity attention to bypass evidence.

---

## 2026-08-12 — Separate media discovery from publication rights

### Decision

A photo/video may be valid as an internal discovery reference while remaining unusable in the final post.

### Preferred publication fallback

`user-owned/original > licensed commercial asset > permitted embed/link > text-only > hold`

Third-party download-and-reupload is not an MVP path.

### Impact

Media records track analyze/store/link/embed/transform/republish/commercial-use permissions independently.

---

## 2026-08-12 — Design three daily planning windows without forcing three posts

### Decision

Support morning, midday, and evening review windows as an operating model. Treat three daily slots as planning capacity, not a posting quota.

### Reason

The product should reduce decision fatigue and may legitimately return fewer recommendations or no publishable candidate when evidence is weak.

### Guardrail

`오늘 추천 없음` is valid. The system must not lower truth or media-rights standards to fill a schedule.

---

## 2026-08-12 — Specify future design-focused GitHub Actions without changing workflow

### Decision

Keep the current workflow untouched during design freeze, but define future jobs for:

- documentation-only scope
- design authority completeness
- traceability
- open P0/P1 gates
- design consistency
- prototype regression

### Reason

The current Actions green check proves the existing validation/prototype suite passes. It does not prove the new design has been approved or implemented.

---

## 2026-08-13 — Design-only continuation and detailed design decisions

### Continue design-only work

Runtime/product code remains frozen. The design branch was extended rather than moving into implementation.

### Candidate portfolio selection

The daily selection model is explicitly non-numeric. Opportunity score is advisory; evidence readiness, risk, freshness, suppression, duplication, issue concentration, and verification workload can change the final five.

### Media strategy

The selected design is a dual funnel: research references and final-use material are separate. Research usefulness never grants final-use status.

### Issue-to-product routing

Issue-triggered candidates now have an explicit decision table. Source reliability, relationship grade, exact-product state, final-use media state, commercial mapping, and freshness remain independent.

### Mobile first screen

Opportunity Inbox remains the selected mobile structure after comparing feed, scoreboard, kanban, and opportunity-card wireframes.

### P0/P1 model

Live/account-specific unknowns remain P0 blockers. Reversible design values may be recorded as provisional P1 defaults for simulation, but they are not production-approved until explicitly promoted.

### Traceability

`TRACEABILITY_ADDENDUM.md` and `ACCEPTANCE_TESTS_ADDENDUM.md` map the newly detailed design artifacts to AT-29 through AT-33.

Both addendum files were later merged into `docs/spec/TRACEABILITY_MATRIX.md` and `docs/spec/ACCEPTANCE_TESTS.md` as planned in `docs/spec/CONSOLIDATION_PLAN.md`, and no longer exist as separate files. AT-29 through AT-33 are in the canonical acceptance list.

---

## 2026-08-14 — Strengthen the project work constitution before implementation

### Context

The approved Master Design defines what ThreadScout should be, but future coding agents also need an explicit repeatable method for how to work. The owner wants the repository itself to preserve this method so a Claude/Codex/other coding session can recover it from GitHub without relying on conversational memory.

### Decision

Strengthen `CLAUDE.md` with four implementation-workflow gates:

1. **Interview Gate** — context dump first, then ask only unresolved high-impact questions; do not re-ask known answers.
2. **Reference-first Gate** — before substantial implementation, review relevant GitHub/official/product examples and record what is adopted, rejected, and why; do not cargo-cult or copy without license review.
3. **Meta-prompt Lifecycle** — context dump → missing-context questions → success/stop conditions → execution-environment conversion → failure classification → prompt reduction → result review.
4. **Completion Proof Gate** — automated tests alone never prove completion; verify end-to-end behavior, mobile/desktop UI where applicable, buttons/forms/CTAs, state transitions, errors/staleness, diff, blind spots/traps, Actions, and original success criteria.

### Supporting rules

- Four-option review applies to major decisions and must compare materially different approaches rather than cosmetic variants.
- Plan deviation records preserve original plan, mismatch point, reason, impact, affected requirements/tests, and residual risk.
- GitHub is the persistent project handoff surface: substantial work uses task branches, meaningful commits, PR/diff/Actions verification, and never stores secrets or unnecessary third-party raw media.

### Impact

This changes project execution governance, not the approved product behavior or six-agent architecture. Future coding agents should be able to read `CLAUDE.md` and reconstruct both the product authority and the required work method before implementation begins.

---

## 2026-08-14 — Mobile-first responsive web selected for v1

### Context

The design was already mobile-first, but the delivery-platform decision was not explicit enough: responsive web, PWA, cross-platform native, and separate native apps had not been compared as a product decision.

### Four options reviewed

1. desktop-first web
2. separate native iOS/Android
3. cross-platform native
4. mobile-first responsive web, PWA-ready

### Decision

Select option 4.

ThreadScout v1 is a mobile-first responsive web application, desktop-supported and PWA-ready. Native applications are outside MVP.

### Constraint added

Browser/PWA state cannot own scheduling, publication, approval truth, or background correctness. Durable state and future background work are server-authoritative.

### Revisit trigger

Native work requires measured evidence that responsive web/PWA causes persistent problems in capture/upload, notification reliability, approval latency, share/import flow, offline use, or attributable retention.

---

## 2026-08-14 — Final Master Design blind-spot sweep completed

### Change

Added `docs/spec/FINAL_BLIND_SPOT_SWEEP.md` with severity-ranked cross-domain blind spots and expanded `docs/PRE_IMPLEMENTATION_TRAPS.md` with implementation-facing checks.

### Most important findings

- browser/PWA lifecycle cannot be an operational authority
- cross-device edits can invalidate an approval
- public media discovery is not publication permission
- public use is not endorsement
- multiple agents can repeat one contaminated assumption
- human approval can degrade into approval fatigue
- unknown remote publish state can create duplicates
- unsafe high-performing issue content can poison analytics learning
- public repository/diagnostics can amplify secret leakage
- the product can become over-engineered before its economics are proven

### Result

All current B0 findings are mapped in `docs/spec/B0_TRACEABILITY_MATRIX.md` to named design authority and behavioral acceptance. This closes B0 design traceability, not future implementation safety.

---

## 2026-08-14 — P0 decisions resolved or explicitly deferred behind disabled capabilities

### Context

Several P0 items were live/account-specific and could not safely be guessed. Keeping them simply “unresolved” would prevent the design from ever reaching a stable baseline even though the architecture already defined fail-closed behavior.

### Decision

Treat design completeness and live activation as separate states.

- Threads discovery/insights/publishing adapters remain in design; actual target app/account scope and token are activation-time preflight.
- MVP exact-product verification may start from a user-supplied commercial destination plus versioned identity snapshot; automated product search is not required.
- Coupang Partners is the first commercial target; current account/program disclosure/link rules are activation-time checks before live posting.
- deployment is a managed server/runtime + PostgreSQL + permitted object storage architecture; exact vendor remains replaceable implementation configuration.
- credentials use server-side managed secret storage/encrypted injection only.
- unknown media rights are blocked; final use requires user-owned, licensed/permission-confirmed, or explicitly permitted native treatment.

### Impact

Master Design v1 may be complete while these live capabilities remain disabled.

---

## 2026-08-14 — Reversible P1 defaults promoted automatically

### Basis

The owner instructed the design phase to continue automatically through completion. The direction and safe defaults had already been discussed repeatedly, so reversible configuration values are promoted rather than asking the same decisions again.

### Promoted defaults

- 0–3 posts/day, never a quota
- normally <= 1 affiliate-heavy post/day
- <= 5 first-screen recommendations
- 65/100 initial opportunity review heuristic only
- 4h price/stock freshness when explicitly claimed
- listing identity revalidation within 24h of scheduled publication plus dispatch preflight as applicable
- 12h fast issue-linked freshness
- 6h attention-ranking freshness
- suppression until explicit restore
- 30d source excerpt / 90d media metadata / 365d audit default retention ceilings
- blocker/material-change/approval/publish-incident notification priority

### Guardrail

These defaults may be calibrated later but cannot weaken fixed evidence, safety, rights, six-agent, or human-approval invariants.

---

## 2026-08-14 — Current public source posture refreshed

### Threads

Meta-published Threads API material reviewed for the design baseline supports the architecture for OAuth authorization, keyword search, publishing, and insights. Actual account/app capability is still verified at activation time.

### NAVER

NAVER's 2026 migration notice moves Search API, Search Trend, and Shopping Insight toward NAVER API HUB. The old NAVER Developers Shopping Search API ended in 2026 and is not treated as an exact-product source. NAVER API HUB trend/shopping-insight data remains corroboration, not sales truth.

### Coupang

The design selects Coupang Partners as the first commercial program but does not assume a general affiliate product-search API or repurpose seller-management APIs. Current account/program rules are rechecked at activation.

---

## 2026-08-14 — Master Design v1 promoted to approved baseline

### Completed gates

- core product/system domains have named design authority
- final platform direction selected
- fixed six-agent orchestra and handoff authority fixed
- final blind-spot sweep completed and B0 mapped
- P0 items resolved or explicitly deferred behind disabled capability gates
- P1 reversible defaults promoted
- acceptance tests consolidated through AT-44
- traceability consolidated into the canonical matrix
- final contradiction review passes
- design review checklist passes

### Decision

Promote `docs/spec/MASTER_SPEC.md` from reviewable design baseline to **DESIGN APPROVED**.

PR #8 may be marked Ready and merged as the documentation authority for future implementation.

### Meaning

Design approval does not mean implementation is complete. Existing runtime code remains a pre-baseline prototype and code stays frozen until a new implementation task explicitly selects a slice from the approved design.

---

## 2026-08-15 — Finalize Harness Design before coding

### Context

Master Design v1 is complete, while the repository still contains executable Phase2A–2F prototype harness assets (`simulate`, `replay`, evidence store, fixture research, readiness checks). Those assets are useful but predate the approved contracts. Calling them the final harness would confuse “executable prototype” with “Master-Design-compliant executable specification.”

### Four options reviewed

1. rewrite the harness from scratch
2. patch existing scripts independently
3. wrap/adapt existing runtime behind one contract-first Master Design harness
4. validate against live providers first

### Decision

Select **Option 3: contract-first harness around existing runtime**.

Preserve provider-neutral runtime, replay, tool brokerage, versioned evidence, fixture research, disabled live adapters, and regression assets where useful. Upgrade them behind canonical routing, handoff, stale/review-binding, fixture, and AT-report semantics.

### Harness authority added

- `docs/spec/HARNESS_BLUEPRINT.md`
- `docs/spec/HARNESS_ACCEPTANCE_MATRIX.md`
- refreshed `docs/spec/IMPLEMENTATION_GAP_ANALYSIS.md`
- `docs/spec/CODING_SPIKE_ENTRY.md`

### Prototype classification

Existing implementation is now explicitly classified as `KEEP / MODIFY / RETIRE / MISSING` rather than vaguely “old code.” RETIRE is not permission to delete; replacement behavior and regression coverage must exist first.

### First Coding Spike

The first future code experiment is a no-network manual-product contract spine:

`owner-supplied fixture → Verifier → Strategist(4) → Writer(4) → Guardian → human-decision domain binding → material mutation → stale approval rejection`.

Scout is skipped only under the explicit-owner-product routing rule; the six-agent roster remains unchanged.

### Why this comes before the C vertical slice

The spike isolates the riskiest migration question — whether legacy orchestration/store/contracts can enforce Master Design revision/authority semantics without a rewrite — before browser/UI and external provider complexity are added.

### Live boundary

No live Threads, Coupang, paid model requirement, public posting, automated product search, or third-party media republication is needed for Harness Design or Spike 0.

### Final status after this decision

`Master Design COMPLETE / Harness Design COMPLETE / legacy prototype harness executable / Master-Design harness not yet implemented / Coding Spike READY but not started`.

Coding still requires a separate explicit owner instruction.

---

## 2026-08-15 — Implement and verify Coding Spike 0

### Context

After Harness Design v1 was merged, the owner explicitly authorized implementation. The goal was to answer one bounded technical question before any UI/live work: can the existing six-agent runtime enforce Master Design authority, revision binding, stale invalidation, budgets, receipts, and deterministic acceptance reporting without a rewrite?

### Implementation-shape decision

Repository inspection confirmed the existing `orchestrator`, replay runtime, versioning, dependency, simulation, and fixture assets were reusable. The four implementation shapes were rechecked and **Option 3 — adapt existing runtime behind a canonical harness contract — remained selected**.

Reference review recorded in `docs/implementation/SPIKE0_REFERENCE_REVIEW.md` used upstream LangGraph, Temporal TypeScript SDK, and OpenAI Agents JS only for state/replay/traceability patterns. No framework or dependency was imported.

### Implemented contract spine

`packages/orchestra/src/master-harness.mjs` adds deterministic fixture execution and acceptance reporting for:

- F01 owner-supplied exact product
- F02 conflicting model
- F04 high-score unresolved candidate
- F11 approval followed by material mutation
- F12 budget exhaustion
- F13 unsupported endorsement wording
- F15 fake first-hand wording without UsageRecord
- F20 repeated unsupported fact
- F21 stale cross-revision decision

The harness reuses the fixed six-agent roster, permits Scout skip only for the owner-supplied route, binds downstream facts to Verifier evidence, requires four strategies and four mapped drafts, records version/lineage refs, binds human approval to a material revision, and rejects stale compare-and-set decisions.

### Deviation found during verification

**Original plan:** reuse replay-runtime receipts unchanged.

**Mismatch:** F12 showed that a run-level invocation budget rejection occurred before the existing runtime wrote a receipt. The attempt was correctly blocked but was not auditable, violating AT-18 and the Harness Blueprint receipt invariant.

**Change:** `model-runtime.mjs` now records a failure receipt before throwing for preflight attempt/run/elapsed/input-budget rejection and missing replay handler.

**Impact:** observability only within the approved change surface. No provider, network capability, agent authority, product behavior, or dependency was added.

**Residual risk:** later provider-specific runtimes must implement the same rejected-attempt receipt guarantee; Spike 0 proves it only for deterministic replay.

### Verification result

The required Spike 0 acceptance set passed:

`AT-04, AT-06, AT-07, AT-08, AT-09, AT-13, AT-16, AT-17, AT-18, AT-19, AT-20, AT-21, AT-23, AT-25, AT-36, AT-38, AT-39, AT-41`.

GitHub Actions Run #138 passed with 69 tests, 0 failures, the full `npm run verify` chain, deterministic `harness:spike0`, and all legacy simulation/replay/store/research checks green.

### Decision / next boundary

Spike 0 is successful. The existing runtime can be adapted to the Master Design contract spine without a rewrite. This **does not** mean the full AT-01~44 harness, mobile UI, or live integrations are complete.

The next bounded slice is the manual-product C vertical slice. Live Threads/Coupang/public posting and third-party media reuse remain disabled until separate activation work.
---

## 2026-08-18 — Deepen the manual slice to the approved product contracts

### Context

Two implementation efforts ran against this repository in parallel. PRs #11–#14 landed the manual-product vertical slice with server-authoritative state, CAS, idempotency, orchestration receipts, interprocess locking, and duplicate guardrails. A separate effort built the same slice from the design contracts and produced a gap review.

Rather than choose one and discard the other, the owner directed that the second effort be reworked on top of the merged implementation, keeping what main already proved and adding only what the approved design requires and main did not yet have.

### Gap that was closed

1. **Only two match states existed.** `exact` and `unresolved`. `PRODUCT_MATCHING.md` section 2 makes four states first-class, and the two missing ones — `likely` and `substitute` — are exactly the commercially dangerous middle ground. AT-10 was unimplementable without them.
2. **`exact` could be reached from a single reference.** Section 4 requires a strong identity source *plus* corroboration. Independence is now counted by declared origin, so two references from one origin remain one piece of evidence (AT-40, BS-15).
3. **No verifier decision.** `AGENT_HANDOFFS.md` H4 gates the Strategist on `verified / limited / hold / reject`. Gating on the readiness label instead conflated a ranking output with a factual conclusion.
4. **Guardian findings were all revisable.** A fabricated first-hand claim and an unsupported endorsement are non-overridable under `SAFETY_COMPLIANCE.md` and AT-08. They now block, and the eight named checks from `AGENT_CONTRACTS.md` section 6 are reported individually.
5. **Ranking was ad hoc, and selection was a sort.** Scoring now follows the A–G buckets, readiness / risk / freshness are independent, and first-screen selection states a reason for every inclusion and exclusion, with `오늘 추천 없음` as a valid outcome (AT-28, AT-29).

### Deliberate behaviour changes

Two existing tests encoded behaviour the design contradicts, and were changed rather than worked around:

- a single owner reference no longer yields `exact`; the fixtures now corroborate from a second origin, which is what the spec always required;
- a fabricated first-hand claim now returns `block` rather than `revise`, and the test additionally proves the owner cannot approve past it.

### Judgement calls recorded

- **The review floor does not apply to owner-supplied candidates.** The floor exists to stop weak *discovered* candidates from filling the inbox. A product the owner typed in was already chosen deliberately, and scoring it out of its own inbox hid the thing they had just asked to work on.
- **Lane concentration caps apply only when another lane is waiting.** The main lane is ~60% of the intended portfolio; capping it with nothing else to promote shortened the inbox for no benefit.

### Defects found and fixed during verification

- **Any request outside `/apps/web/` crashed the server.** `serveStatic` was returned without `await`, so its rejection escaped the handler's try/catch and became an unhandled rejection. A browser requesting `/favicon.ico` was enough to end the process.
- **A clean checkout could not start.** The write lock was taken before its directory existed, so `initialize()` failed on the first request.
- Two Korean detectors flagged the very disclaimers the rules require: "같은 제품이 아니라 비슷한 제품" and "직접 써본 기록이 없다면". Negations are now stripped before the claim checks run.

### Impact

`docs/spec/` and `CLAUDE.md` are unchanged; this closes implementation gaps against the existing design authority rather than altering it.

### Remaining risks

Single process only; multi-process locking is bounded to one host and remains an open trap. Agents remain deterministic, so the slice proves the pipeline and its gates, not Korean writing quality. Live sources, publishing, and affiliate posting stay disabled.

---

## 2026-08-19 — Adopt Minimum Action Agent OS as working method only

### Decision

Adopt `storm-credit/minimum-action-agent-os` as the working method for this repository. Merge a short adoption rule into `CLAUDE.md` §21 and record the local action space audit in `docs/AGENT_OS_ADOPTION.md`.

### Scope boundary

Domain authority is unchanged. `docs/spec/`, the freeze documents, the fixed six-agent roster, the runtime, and the tests were not modified. The OS governs how work is decomposed, delegated, verified, and recorded; it does not govern what is built.

### Audit result

Every reasoning node is already at or under the `<= 5` local action bound:

- `orchestrator` 4 tools; its `handoffTo` array has 6 entries, the sixth being the `human_approval` run stage rather than a sixth agent. It passes because runtime dispatch is deterministic, not because the count is small — the expanded peer-choice figure would be 8 and is recorded as an open risk
- `scout` 4, `verifier` 5, `strategist` 3, `writer` 3, `guardian` 5
- specialists never see each other as peers; they return to the Orchestrator only
- the project contributes no `.claude/` agents, skills, or MCP servers

No tool was removed, no agent merged or split, and no router introduced. The OS rule that an already-conforming structure is left alone applies.

### Why no router was added

The Orchestrator's fan-out reads as 4 or 5 depending on whether delegation targets are counted behind their single tool. Neither exceeds the bound. Adding a router would also contradict `MASTER_SPEC.md`, which fixes the roster at six and forbids a seventh role without explicit approval, four options, a decision record, and tests.

### Gap closed

The project had no independent Critic or Red Team — only self-review inside the completion-proof gate, which is the Groupthink Critic anti-pattern. This is filled by the plugin's `independent-critic` agent rather than a new project agent, so the project agent count remains zero.

### Installation

The plugin was already installed and enabled at user scope before this adoption. Nothing was installed, vendored, or copied into this repository, and the full OS documentation stays in the plugin rather than being duplicated here.

### Remaining risk

Nothing automatically enforces that the independent critic is invoked; `CLAUDE.md` §18 remains the human-facing gate. A session started before the plugin was enabled will not list its skills or agent until a new session begins.

---

## 2026-11-27 — Select Option B commercial architecture, reject CUA/external agent runtimes, and upgrade to MAOS `0.2.1`

### Context

Three months after the initial August 2026 design and manual C-slice baseline, the owner requested a full commercial and architectural review of `threadscout-ai`: auditing required specialist agents under `minimum-action-agent-os` (`0.2.1`), evaluating external agent tools (`Meta Muse`, `Pickle AI`, `OpenClaw`), cross-checking current Meta Threads API and Korean affiliate constraints via NotebookLM watch labs and web verification, and selecting a commercially viable product direction.

### Four commercial architecture options reviewed

1. **Option A — Minimal single-account Threads-only affiliate engine:** lowest build cost, but ephemeral 24–48h feed decay, absence of a Threads DM API (`reported`), and low single-network commissions (`1–3%` Coupang Partners, `reported`) yield weak unit economics once live LLM costs begin.
2. **Option B — Public Verified Showcase (`#NNN`) + single-post Threads funnel + Coupang Partners & Naver Shopping Connect dual affiliate (SELECTED):** pairs ephemeral Threads discovery with a searchable, read-only Public Verified Showcase web surface (`/showcase/:cardNumber`) projecting approved `exact`/`alternative` items via a closed default-deny 9-field schema, while adding high-margin (`5–20%+`, `reported`) Naver Shopping Connect manual link support alongside Coupang Partners.
3. **Option C — Multi-tenant B2B2C Creator Copilot Micro-SaaS:** highest direct subscription MRR ceiling, but requires premature multi-tenant auth/billing and difficult Meta Tech Provider `threads_keyword_search` App Review before single-account conversion metrics are proven.
4. **Option D — B2B SmartStore/D2C Brand Seeding Campaign Studio:** high per-campaign fee, but shifts the bottleneck to outbound B2B sales and advertiser substantiation liability.

### Decisions approved by the owner (`2026-11-27`)

1. **Select Option B (`Public Verified Showcase + Dual Affiliate`)** as the commercial target, proving unit economics on the owner's account first before any later Option C SaaS expansion.
2. **Preserve `CLAUDE.md` §5 unconditionally (single root post, zero automated comments/continuation replies):** `maos-critic` identified that programmatic self-replies (`reply_to_id`) violate `CLAUDE.md` §5's unconditional comment ban and cannot be dispatched atomically alongside a root post over REST. Threads publishing stays single-post (routing readers via `#NNN` showcase card numbers or inline links), with verbatim statutory disclosure enforced at Unicode code-point offset `0` on **every** direct or `#NNN` indirect commercial surface (`BS-60`, `AT-45`).
3. **Preserve `CLAUDE.md` §7 fixed six-agent orchestra (`<= 5` local action bound):** rejected adding price/margin, Korean style/copy-editor, or skeptical-reader persona agents (`rules/agent-vs-skill.md` `76e1e6d8bbd45f97`). Commission/ROI math and Coupang `<= 10/hr` rate limiting belong to deterministic `affiliate_yield_service` (outside `Verifier`'s factual `evidence_packet`); public `#NNN` rendering and optional cross-channel markdown export belong to deterministic non-LLM `public_showcase_projector`; Korean anti-AI-slop rules belong to `Writer` prompt rubrics (`declared, not enforced`) plus calibrated `Guardian` deterministic checks paired with `stays-quiet` tests (`WC-20261127-06`).
4. **Reject Meta Muse, Pickle AI (`pickle.com` / `getpickle.ai`), and OpenClaw across runtime and host sidecars:** Meta Muse is geo-restricted and lacks Korean commerce connectors (`reported`); Pickle AI (`pickle.com`) relies on non-API headless browser CUA actively blocked by Naver, Kakao, Korean telcos, and Korail (`reported`), violating `CLAUDE.md` §12 and risking permanent real-name account bans; OpenClaw introduces RCE/indirect-prompt-injection exposure and runaway token burn (`reported`). All non-API scraping — both browser CUA and plain HTTP `fetch`/`curl` HTML parsing — remains prohibited (`AT-47`).
5. **Upgrade governance to MAOS `0.2.1` and initialize `docs/watch/`:** compacted `CLAUDE.md` below `<= 200` LF lines (`<= 25 KB`) with explicit `declared, not enforced` boundary labels, recorded the 8-item §11 Exercised ledger in `docs/AGENT_OS_ADOPTION.md`, and created the non-canonical `docs/watch/` register/ledger paired with NotebookLM Watch Lab `c1a08bb9-d265-4f8f-b896-03a583748cdb`.

### Impact & remaining boundary

Canonical design authority (`docs/spec/` through `AT-48` / `F28` / `BS-61`) is updated. Runtime/product code remains untouched in Phase 1; each subsequent coding slice (Slice 1 `AT-45` Guardian checks, Slice 2 `AT-48` lifecycle budget & LLM adapter, Slice 3 `AT-46`/`AT-47` showcase & dual-affiliate mapper) requires its own bounded implementation gate under `DESIGN_FREEZE.md`.

---

## 2026-11-27 — Approve Hybrid Editorial Studio UI (Mockup A+B) and Node 24 `node:sqlite` WAL + Hangul NFD FTS5 persistence

### Context

Following owner inspection of the August 2026 prototype (`http://127.0.0.1:4173/`), four specialist engineering reviews (`ui-ux-architect`, `dba-architect`, `system-architect`, `maos-critic`) and four interactive UI mockups (`Mockup A` Clean Editorial Desk, `Mockup B` Desktop Split Studio, `Mockup C` 29CM Magazine Showcase + Admin, `Mockup D` Keyboard Triage Rail) were compared.

### Decisions approved by the owner (`네제안대로진행`)

1. **UI/UX Architecture (`Mockup A` Mobile + `Mockup B` Desktop `>= 1120px` Hybrid + `Mockup C` `/showcase`):**
   - Shrink non-candidate top chrome so primary inbox cards appear immediately above the fold on both `360x740` mobile and desktop (resolving the AT-14 §4.8 39px below-the-fold empty-state issue).
   - Replace the 14-field upfront entry form with a 15-second Quick Capture modal (2 core fields + quick value presets + `<details>` optional detail fields) and a 3-Step Tabbed Decision Studio (`1. 근거·신원` / `2. 전략·초안 4종` / `3. 검수·승인`), docked right on `>= 1120px` desktop.
   - Serve the public consumer directory at `/showcase` with offset-`0` high-contrast (`>= 4.5:1`, `13px`) statutory disclosure banners, `#NNN` badges, honest limitation callouts, and instant search.
2. **Database Architecture (`packages/database/src/sqlite-store.mjs`):**
   - Replace the flat-JSON 50-item truncating default with zero-dependency Node 24 built-in `node:sqlite` (`DatabaseSync`, `WAL` + `STRICT` + Hangul NFD Jamo space-padded `FTS5(trigram)` + dedicated `readOnly: true` `/api/showcase` handle + `BS-60` irreversible DB trigger), while preserving `THREADSCOUT_STORAGE_MODE=json` and post-commit JSON mirroring for rollback and audit compatibility.
3. **Boundary Enforcement (`AT-45..48`, `F25..28`):**
   - Implement `guardian-checks.mjs` offset-`0` commercial surface + Korean anti-AI-slop checks (`stays-quiet` calibrated), `public-showcase-projector.mjs`, `affiliate-yield-service.mjs`, `passive-data-fencer.mjs`, `scrub-env.mjs`, and `createLifecycleBudgetTracker` while keeping all external live APIs and automated publishing disabled (`externalPublishingEnabled: false`).

---

## 2026-11-27 — Approve Post-PR-#30 Two-Slice Commercial Funnel, Showcase Integrity & Novelist Anti-AI Copy Package (`Slice G` + `Slice H`)

### Context

After merging PR #30 (`59012d5`), a 3-notebook NotebookLM cross-sweep (`c1a08bb9`, `2e5c5c7a` 114-source Korean anti-AI/Novelist corpus, `e11217e3` 38-source marketing/affiliate corpus), repository code audit, and independent `maos-critic` (`993bcf22`) review identified 10 concrete commerciality (`C-01..04`), usefulness (`U-01..03`), and engagement (`E-01..03`) blind spots.

### Four options reviewed & owner selections (`ask_question`)

1. **Option 1 (SELECTED):** Two-slice sequential package (`Slice G`: Commercial Funnel & Showcase Integrity -> PR #31; `Slice H`: Novelist Korean Copy Engine, Tone Toggle & Bounded Snapshot Re-Confirmation -> PR #32), preceded by `docs/watch/` + `docs/spec/` alignment.
2. **Option 2:** Commercial funnel & payout-leak patch only (`Slice G` standalone).
3. **Option 3:** Copy & engagement patch only (`Slice H-lite` standalone).
4. **Option 4:** Runtime freeze + documentation/playbook only.

### Owner answers on unresolved preflight questions

- **Execution Track (`A1`):** Option 1 (`Slice G -> Slice H` sequential bounded PRs).
- **Korean Draft Tone (`A2`):** Polite `존댓말` default (`"~못 붙입니다 / ~확인해 보세요"`) with an editorial `평서체 ~다` toggle.
- **Unissued Raw Storefront URL Policy (`A3`):** Hard `Guardian` `block` (`INVALID_AFFILIATE_MAPPING`) when `affiliate === true` and `destinationUrl` is a known raw storefront URL (`coupang.com/vp`, `smartstore.naver.com` lacking tracking params), plus an explicit operator confirmation warning on generic shorteners (`naver.me`) without HTTP redirect fetching (`CLAUDE.md` §12).

---

## 2026-12-07 — Ground Korean Copy Engine & `Guardian` Prose Gate in Shared `storm-credit/novel-writing-skills` Canon (`Slice L`)

### Context

Following owner critique (`"noevelist에서 검수된거야?"` / `"novelist는 우리 깃허브의 공용 파일인데"`), an empirical audit of actual `buildKoreanStrategyAngles` and `buildKoreanDraftTexts` outputs against `storm-credit/novel-writing-skills` (`CORE.md` `21c42e46981aa3f7`, `skills/reading/SKILL.md` `20af20c5e599f0d5`, `skills/style/SKILL.md` `7b635859e76ffaf1`, `skills/writing/NIKL_TRANSLATIONESE_KOREAN_GUIDE.md` `e1a5d49702aa7302`, and `tools/check_prose.py`) revealed that Slice H had only adopted 10 surface regexes from an external watch note while leaving six real prose/grammar defects in ThreadScout's template combiner (nominalizer + slot-noun collisions `"…비교할 수 있음 고민이"`, dangling `[을/를] 사전 확인 필요`, Whack-a-Mole `"반대로 꼭 짚을 한계도 있다"`, `(모델 미확인)` `"기준 모델이라 구분이 분명하다"` self-contradiction & `((...))`, internal `"로컬 검토 단계"` jargon leak, and `> 200`-char wall paragraphs flagged by `check_prose.py`).

### Four options reviewed & owner selection (`ask_question`)

1. **Option 1 (SELECTED):** Deterministic Korean copy engine overhaul + calibrated 16-rule `storm-credit/novel-writing-skills` `Guardian` gate (`₩0` runtime preserved; non-decidable semantic `58+10α` / `Q1~Q5` prose heuristics remain `declared, not enforced` at runtime and verified via review-time cold-read + `check_prose.py`).
2. **Option 2:** Optional lightweight LLM `Writer` API adapter + deterministic post-check bounded loop.
3. **Option 3:** Option 1 + 3-field quick intake form + Slide-1 real-photo cover composer.
4. **Option 4:** Audit-only report without code changes.

### Impact

Updates `CONTENT_OUTPUT_SPEC.md` to v1.4, rewrites `packages/core/src/korean-copy-engine.mjs` around grammatically normalized standalone clauses, short (`<= 200`-char) mobile paragraphs, Downshift everyday verbs, and `CORE.md` §6.1 unverified-identity branching, and expands `detectKoreanAiSlop` in `packages/core/src/guardian-checks.mjs` from 10 to 16 calibrated checks paired with `stays-quiet` protections.

---

## 2026-12-13 — Add Client-Side `1080×1350` Slide-1 Real-Photo Hook Cover Composer & 1-Click Orchestrator Preparation (`Slice M`)

### Context

After merging Slice L (`PR #36`, `dfca21d`), two practical commercial/operational bottlenecks remained in manual Threads operation: (1) text-only Slide-2 inspection cards lacked a Slide-1 real-photo hook cover (`"텍스트만으로 사람들이 사진 않을텐데?"`), forcing external image-editor detours for `owned`/`licensed` photos, and (2) moving a candidate from Step 1 evidence entry to Step 3 approval readiness required four sequential button clicks (`Verifier -> Strategist -> Writer -> Guardian`), while expired/re-verified `'stale'` candidates could not dispatch `request_strategies` or `request_drafts`.

### Four options reviewed & owner selection (`ask_question`)

1. **Option 1 (SELECTED):** Zero-cost (`₩0`) client-side `1080×1350` Slide-1 Real-Photo Hook Cover PNG composer (rights-gated to `owned`/`user_owned`/`licensed`/`explicitly_licensed` local files, zero server upload/external fetch) + Orchestrator-supervised 1-click preparation command (`prepare_for_approval`) stopping strictly before `human_approval` (`interrupt_before`).
2. **Option 2:** Optional lightweight LLM `Writer` API adapter + deterministic 16-rule `Guardian` bounded retry loop.
3. **Option 3:** Single-modal quick-intake batch creator.
4. **Option 4:** External static-showcase hosting deploy CLI & live Threads publish rehearsal tooling.

### Impact

Promotes `CONTENT_OUTPUT_SPEC.md` to v1.5, extends `apps/web/card-visuals.js` with `renderSlide1PhotoCoverCanvas` / `downloadSlide1PhotoCoverPng` (strictly bound to closed 9-key `additionalProperties: false` `PublicShowcaseCard` fields, offset-`0` `/^\[(광고|협찬|유료광고)\]/u` statutory disclosure check, and code-enforced media-rights and local raster validation), adds `prepare_for_approval` across `apps/web/manual-orchestrator.mjs`, `apps/web/application-state.mjs`, `apps/web/candidate-dedupe-store.mjs`, `apps/web/candidate-suppression-store.mjs`, and `packages/database/src/sqlite-store.mjs` (preserving hub-and-spoke `orchestrator` receipts, `AT-48` per-specialist budget accounting with mid-pipeline `429` rollback, post-verification dedupe early-stops, pre-route `requestId` idempotency across unbounded SQLite `command_history` and trailing `MAX_COMMAND_HISTORY = 100` JSON entries, and human-only `review_decision` approval), and unblocks `'stale'` rebuilds on `request_strategies` and `request_drafts`.

---

## 2026-12-22 — Onboard `pm-core v0.8` Workspace & Execute `Slice N` DBA Exact-Integer Micro-KRW + SRE Probe/Telemetry Hardening

### Context

Following portfolio rollout of `pm-core v0.8` (`pm` deterministic CLI + `dba-sql-webhook-sre-guardrails`), the owner requested applying the PM module to `threadscout-ai` and proceeding with the next slice (`"pm모듈적용후진행"`). Initial `pm validate` static and readiness audits against `main` (`a212526`) surfaced two concrete production gaps: (1) SQLite `lifecycle_budgets` stored `cost_krw` and `max_cost_krw` as `REAL` floating-point columns (`W-DBA-FLOAT-MONEY`) and omitted `PRAGMA busy_timeout = 5000;` (`GAP-01`), and (2) `apps/web/server.mjs` coupled `/api/health` to `ensureInitialized()` without separating zero-I/O process liveness (`/healthz`) from store-verifying readiness (`/readyz`), and lacked `trace_id`-correlated secret-redacted structured logging (`GAP-02`).

### Four options reviewed & owner selections (`ask_question`)

1. **Option 1 (SELECTED):** Separate 0-byte-runtime-diff `pm-core v0.8` onboarding commit (`0668c2e`) followed immediately by `Slice N` (`REQ-11` DBA exact-integer monetary migration + `busy_timeout = 5000` + `up -> seed -> down -> up` rollback test; `REQ-12` `/healthz` vs `/readyz` separation + `x-trace-id` redacted structured JSON logging) on dedicated branch `feat/pm-onboarding-and-next`.
2. **Option 2:** PM onboarding + `Slice N-Ops` (manual batch intake & static `/showcase` external hosting rehearsal tooling, deferring DB/SRE fixes).
3. **Option 3:** PM onboarding + `Slice N-LLM` (opt-in live LLM specialist adapter behind `AT-48` ceiling).
4. **Option 4:** PM onboarding only (`0`-byte runtime freeze) and pause.

### Owner answers on preflight questions (`RQ-01..04`)

- **Next Slice (`A1`):** Option 1 (`Slice N` DBA + SRE hardening immediately after PM onboarding).
- **PM Profile (`A2`, `A3`):** `methodology: hybrid`, `governance: internal`, `team_size: 1`, `duration_months: 4`, `data_tier: internal` (`personal_data: false`), `value_mode: commercial`, `obsidian_hubs: true`.
- **Git Discipline (`A4`):** Dedicated branch `feat/pm-onboarding-and-next` with isolated PM onboarding commit (`0668c2e`) and separate `Slice N` commit, confirming with the owner before remote `git push` / PR creation.

### Plan-drift / precision refinement record (`CLAUDE.md` §14)

- **Original plan (`0668c2e` `K03.md` draft):** Represent integer KRW budget columns in `milli-KRW` (`10^-3` KRW, `cost_milli_krw`).
- **Mismatch point:** Existing `chargeEpochBudget` (`1.5 KRW / 1,000 chars = 0.0015 KRW/char`) and `createLifecycleBudgetTracker` (`1.2 KRW / 1,000 chars = 0.0012 KRW/char`) compute 4-decimal-place KRW charges (`0.0001` KRW precision), so `10^-3` integer rounding would lose `0.0005` / `0.0002` KRW per odd character.
- **Exact change & impact:** Selected **`micro-KRW` (`1 KRW = 1,000,000 micro-KRW`, `cost_micro_krw INTEGER`, `max_cost_micro_krw INTEGER`, `currency_code TEXT = 'KRW'`)**, representing every 4-decimal KRW amount (`0.0001 KRW = 100 micro-KRW`, `150 KRW = 150,000,000 micro-KRW`) as an exact SQLite `STRICT` `INTEGER` with `0` rounding loss across `up -> seed -> down -> up` migrations (`TC-09`) while keeping `costKrw` / `maxCostKrw` backward-compatible across read models and `threadscout-state-backup-v1` envelopes.
- **Residual risk:** Single-host SQLite WAL scope remains unchanged; external post-deploy live smoke (`TC-11`, `env: live`) remains `not_run` until external static hosting or container deployment is cut over (`T09`).

---

## 2026-12-22 — Repeal Hardcoded 6-Agent Cap, Right-Size to 4 Boundary-Justified Specialists + Deterministic Controller, and Unify Orchestra/Web (`Slice O`, `CHG-01`)

### Context

Following deep inspection of `packages/orchestra` vs `apps/web` (`orchestra_deep_audit.md`), the owner clarified that the architecture must **not** artificially cap or pad the roster to a fixed six-agent number (`"6대에이전트라고하는데 6대로 한정지어서그부분관련해서 알맞게 조정하라고한건데"`), and approved executing the boundary-governed adjustment.

### Four options reviewed & selected approach (`docs/implementation/ORCHESTRA_BOUNDARY_RIGHTSIZING_PLAN.md`)

1. **Option 1 (SELECTED):** Repeal `FIXED_AGENT_COUNT = 6`; reclassify `orchestrator` as a deterministic hub controller (`decisionMode: 'deterministic_router'`, `modelChoices: 0`, `0` model invocations); merge viewpoint-only `strategist` + `writer` into a single `writer` specialist (`Angle & Copy Writer`, `4` tools, producing unified `draft_bundle` with `angles[4]` + `drafts[4]`); retain `scout` (`4` tools), `verifier` (`5` tools), and `guardian` (`5` tools) paired with deterministic 16-rule `guardian_gate`; wire all 18 specialist tools into `ToolBroker` (`createOrchestraToolHandlers`), unify budget accounting at `1,200 micro-KRW/char`, wire `run_scout_intake` into Web Studio, and preserve legacy `fixedAgentCount: 6` backup restore compatibility.
2. **Option 2:** Drop `guardian` specialist completely (`3` specialists; loses zero-rationale `independent_critique` slot for future live LLM mode).
3. **Option 3:** Drop `!== 6` check in governance script only while leaving fake controller invocation and `strategist` split untouched.
4. **Option 4:** Collapse `packages/orchestra` to `0` agents (loses contract harness, `ToolBroker`, and `Spike 0` lineage).

### Impact

Amends `CLAUDE.md` §7, `MASTER_SPEC.md`, `AGENT_CONTRACTS.md` v2, `DESIGN_FREEZE.md`, and `.pm/` (`CHG-01`, `REQ-02`, `D-06`, `BS-03`, `TC-01`); removes hardcoded `6`-agent assertions across runtime, backup validator, and `check-governance-and-floor.mjs` (enforcing elastic count with per-node `<= 5` tools + mandatory `agent-vs-skill.md` `boundaryBasis`); cuts full-run specialist invocations from `6 -> 4` and `prepare_for_approval` from `4 -> 3`; and opens offline batch triage (`run_scout_intake`) over `POST /api/commands`.
