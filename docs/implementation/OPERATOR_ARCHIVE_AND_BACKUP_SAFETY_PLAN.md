# Slice J Plan — Operator Archive Reachability (`6+` Candidates), Fail-Closed `reset_demo` Protection & Checksummed State Backup/Restore

## 1. Context & Baseline Authority

- **Baseline `main` SHA:** `2b4e330` (post-merge of PR #33).
- **Design Authorities:**
  - `docs/spec/DAILY_OPERATING_MODEL.md` (§2 bounded `<= 5` primary Opportunity Inbox on `Today` paired with deeper stage/archive inspection)
  - `docs/spec/PLATFORM_DECISION.md` (monotonic non-recycled `#NNN` showcase card numbers, `BS-60` permanent non-commercial lock, and `reconfirm_showcase_snapshot` reachability)
  - `docs/spec/SECURITY_ARCHITECTURE.md` (authenticated operator state backup/restore boundary, `public_showcase` `404` isolation, and zero-secret export/import)
  - `CLAUDE.md` §§2, 3, 5, 7, 11, 16, 18, 20, 21 (`minimum-action-agent-os` `0.2.2`)
- **Mapped Requirements, Harness Features, Blind Spots & Acceptance Criteria:**
  - `PR-10`, `PR-14`, `PR-16`, `PR-19`, `NFR-04`, `NFR-05`, `NFR-08`, `NFR-10`, `NFR-13`
  - `F02`, `F25`, `F26`, `F28`
  - `BS-16`, `BS-37`, `BS-60`, `BS-61`
  - `AT-14`, `AT-17`, `AT-20`, `AT-28`, `AT-29`, `AT-44`, `AT-45`, `AT-48`

## 2. Primary Specifications & Rejected Alternatives (`CLAUDE.md` §16)

1. **Primary References & Safety Rules:**
   - *OWASP Prototype Pollution Prevention & ECMA-262 `JSON.parse` own-property semantics:* Reject own keys `__proto__`, `constructor`, and `prototype` recursively across untrusted backup JSON trees.
   - *RFC 3339 / ISO-8601 Calendar Round-Trip (`Date.UTC`):* Reject impossible dates (`2026-02-31T00:00:00.000Z`) that `Date.parse` would silently roll over.
   - *Canonical SHA-256 Envelope (`packages/orchestra/src/versioning.mjs`):* Verify `checksumSha256 === sha256(envelope.data)` before inspecting or persisting any backup payload.
   - *Monotonic Irreversible Ledger Merge:* Even when restoring an older valid backup, migrating a post-reset disaster-recovery backup (`data.safetyLedger`) onto a fresh store, or confirming `reset_demo` after external publication, preserve `Math.max` on `nextCardNumber` and `(candidateId, lifecycleEpoch)` budgets (`AT-48`), union irreversibly consumed `consumedApprovalHashes` while keeping active pre-dispatch reservations cancellable (`PUBLISHING_SPEC.md` §§3, 7, 9), protect unresolved `unknown_remote_state` schedules until reconciled, and preserve `BS-60` `lockedNonCommercialAfterPublish` records.
2. **Rejected Alternatives:**
   - *Client-only `confirm()` guard on `#reset-demo`:* Rejected per `CLAUDE.md` §21 & `SECURITY_ARCHITECTURE.md` rule 1; enforced unconditionally in server command code (`409 protected_operational_data`).
   - *Raw binary `.sqlite` file upload over HTTP:* Rejected because arbitrary SQLite page uploads widen native parser attack surface and break `THREADSCOUT_STORAGE_MODE=json` parity; canonical schema-validated JSON envelopes work identically on both `sqlite` and `json`.
   - *Removing the 5-card cap on `오늘` (`today`):* Rejected because `DAILY_OPERATING_MODEL.md` §2 and `AT-28`/`AT-29` mandate a bounded `<= 5` primary Opportunity Inbox; overflow candidates (`6th+`) surface via a dedicated collapsible archive on `today` and directly inside `검증`/`초안`/filtered worklists.

## 3. Module Classification (`CLAUDE.md` §20)

| File / Module | Classification | Responsibility |
| :--- | :--- | :--- |
| `packages/core/src/state-backup-service.mjs` | **MISSING -> ADD** | Deterministic zero-secret backup envelope builder, prototype-key & calendar-timestamp validator, `evaluateProtectedOperationalData`, and monotonic safety-preserving restore merger. |
| `apps/web/candidate-dedupe-store.mjs` | **MODIFY** | Fix `todayFromState` so `today.candidates` (`<= 5`) and `today.excluded` form a complete disjoint partition of all active (`!suppressed_duplicate`) candidates while computing every candidate's read model (`exportBundle`, `provenance`, `computeActiveMonetizedShowcase`) over the full `active` set. |
| `apps/web/application-state.mjs` | **MODIFY** | Enforce fail-closed `reset_demo` (`409 protected_operational_data` without `confirmPhrase: '예시초기화'`), preserve post-publication monotonic `nextCardNumber`/`consumedApprovalHashes`, add `restore_state_backup`, and expose `protectedData` on `today`. |
| `packages/database/src/sqlite-store.mjs` | **MODIFY** | Preserve monotonic `state.nextCardNumber` across post-publication `isDemoReset` and enforce monotonic `MAX` on `(candidate_id, lifecycle_epoch)` `lifecycle_budgets`. |
| `apps/web/manual-orchestrator.mjs` & `apps/web/server.mjs` | **MODIFY** | Register `restore_state_backup` on the `human_approval` route; expose authenticated `GET|HEAD /api/backup` (`404` in `public_showcase`). |
| `apps/web/{index.html,app.js,styles.css}` | **MODIFY** | Add `#overflow-archive-block` (`6th+` & active `#NNN` showcase reachability), `#backup-dialog` (export/restore), and `#reset-confirm-dialog` (1-click backup + phrase confirmation). |
| `CLAUDE.md`, `docs/AGENT_OS_ADOPTION.md`, `docs/IMPLEMENTATION_STATUS.md`, `docs/spec/{PLATFORM_DECISION.md,SECURITY_ARCHITECTURE.md}` | **MODIFY** | Sync `minimum-action-agent-os` `0.2.2` wording and record Slice J canonical contracts. |
| `tests/operator-archive-and-backup-safety.test.mjs` & `tests/commercial-funnel-and-showcase-integrity.test.mjs` | **ADD / MODIFY** | Calibrated unit & E2E tests across `sqlite`, `json`, and `public_showcase` for `6+` overflow reachability, `reset_demo` `409` + monotonic `#NNN`, and fail-closed backup/restore invariants. |

## 4. Success, Non-Goals & Stop Conditions

- **Non-Goals:** External network calls, scraping, third-party npm packages, and live publishing remain disabled (`externalPublishingEnabled: false`, `ready: false`).
- **Completion Proof:** `npm run verify && npm run orchestra:demo` exit `0`, real browser `360x740` & `1440x900` verification of `6+` candidate archive reachability + backup download/restore + guarded reset dialog passes, independent `maos-critic` reaches `0` blockers, and PR #34 + `main` CI pass.
