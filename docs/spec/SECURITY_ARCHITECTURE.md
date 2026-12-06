# Security Architecture v1

Status: DESIGN ONLY.

## Trust boundaries

- browser/user session
- application API
- background worker/orchestrator
- model/provider adapters
- external source adapters
- durable state/evidence store
- future publishing adapter

## Core rules

1. the client cannot directly set verified, Guardian-pass, approved, or published states
2. external credentials are never stored in prompts, artifacts, source records, Git, or user-visible diagnostics
3. each adapter receives only the permissions needed for its specific role
4. model agents never receive a generic unrestricted action interface
5. source/evidence records are normalized and minimized before downstream use
6. review and schedule records reference immutable artifact versions
7. sensitive state-changing actions are audit logged
8. globally disabling an external action path takes precedence over scheduled work

## Single-user MVP authentication

The first release may use a simple single-owner authentication model, but authenticated identity and review actor must still be explicit. “Single user” does not mean “no authentication boundary” in a network deployment.

## Data protection & operator state backup boundary

Separate operational user/account data from research evidence. Retain only fields needed for the product workflow, apply the configured retention period, and avoid storing unnecessary third-party media bytes.

Authenticated operator backup export (`GET /api/backup`, disabled with `404` on `public_showcase`; `16 MB` max authenticated command body supporting up to `1,000` candidates, matching `add_manual_candidate` capacity) and fail-closed restore (`restore_state_backup` routed via `human_approval`) use canonical SHA-256 checksummed JSON envelopes (`threadscout-state-backup-v1`) verified free of both literal secret environment-variable names and configured `>= 8`-character runtime credential values (`AT-20`, excluding boolean `THREADSCOUT_GLOBAL_KILL_SWITCH`). Restore rejects prototype-pollution keys (`__proto__`, `constructor`, `prototype`), impossible `Date.UTC` calendar dates across envelope, row, nested `evidencePacket`/`strategies`/`guardian`/`review`/`affiliateMapping`/`audit`, and `data.safetyLedger` timestamps, checksum mismatches, non-finite or over-ceiling (`> 16` invocations / `> ₩150`) `epochBudget` and `safetyLedger.lifecycleBudgets` fields, duplicate candidate/`cardNumber` keys, and store-lifetime `BS-60` `(candidateId, cardNumber)` reassignment or monetization attempts fail-closed, while monotonically merging local store `safetyLedger` with validated `data.safetyLedger` (`Math.max` on `nextCardNumber`, `lifecycleEpoch`, and `(candidate_id, lifecycle_epoch)` budgets `AT-48`), unioning permanently consumed `safetyLedger.consumedApprovalHashes` while deriving working `state.consumedApprovalHashes` as `safetyLedger.consumedApprovalHashes` ∪ `approvalHash`es of active `scheduled`/`preflight`/`ready`/`held`/`unknown_remote_state` and terminal `dispatching`/`published`/`invalidated`/`expired`/`remote_policy_rejected` schedules (so duplicate schedules are rejected across SQLite reads and backup restores while `cancel_schedule` and `reconcile_unknown_schedule(false)` remain cleanly releasable), and retaining `BS-60`-locked non-commercial records plus `dispatching`/`published`/`remote_policy_rejected` schedules (and unresolved `unknown_remote_state` schedules until reconciled via `reconcile_unknown_schedule`) across resets and disaster-recovery restores.

Authenticated operator static showcase export (`GET /api/showcase-export.zip` and CLI `npm run export:showcase`, disabled with `404` on `public_showcase` and `503` when `THREADSCOUT_GLOBAL_KILL_SWITCH` is active) emits a deterministic UTF-8 PKZIP bundle free of operator routes/UI links (`index.html` studio shell, `app.js`, `styles.css`, `/api/{today,commands,auth/*,backup,preflight,showcase-export.zip}`, and `#studio-return-link`), internal candidate fields, literal secret variable names, and `>= 8`-code-point runtime credential values (`THREADSCOUT_OPERATOR_TOKEN`, `THREADSCOUT_SESSION_SECRET`, and API/LLM secrets scanned across all emitted text assets in both HTTP and CLI exporters; `AT-17`, `AT-20`, `AT-46`), rejecting non-HTTPS origins outside `PLATFORM_DECISION.md` field-7 loopback addresses (`422 invalid_public_origin`), protected/ancestor/case-variant CLI output paths, and zip-slip/path-traversal entries fail-closed.

## Agent boundary

Agents cannot grant themselves new tools, change roster size, bypass stale checks, or elevate a candidate state. The Orchestrator and deterministic services validate every artifact/state transition.

## Future security review gate

Before production deployment, verify the chosen hosting, authentication, credential storage, network egress, backup, retention, and incident-recovery configuration against this design.
