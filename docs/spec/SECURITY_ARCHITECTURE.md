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

## Single-user MVP authentication & dual-key secret rotation

The first release may use a simple single-owner authentication model, but authenticated identity and review actor must still be explicit. “Single user” does not mean “no authentication boundary” in a network deployment.

In `combined` mode (`apps/web/operator-auth.mjs`), operator authentication supports zero-downtime planned rotation and `0s` S1 emergency revocation:
- **Key lists (`[active_key, previous_key]`):** Both `THREADSCOUT_OPERATOR_TOKEN` (`THREADSCOUT_OPERATOR_TOKEN_PREVIOUS`) and `THREADSCOUT_SESSION_SECRET` (`THREADSCOUT_SESSION_SECRET_PREVIOUS`) accept `>= 16`-code-point distinct values inside closure scope (exposing zero raw secrets on `config`) and evaluate both slots in constant time via `HMAC-SHA256` + `crypto.timingSafeEqual`. New `ts_operator_session` cookies are signed strictly with `active_key` only.
- **Bounded overlap window (`[sessionTtlSeconds, 604,800s]` = `<= 7d`) & S1 `0s` revocation:** Planned duration overlap (`THREADSCOUT_SECRET_ROTATION_WINDOW_SECONDS`) enforces `[sessionTtlSeconds, 604800]` in code (defaulting to `max(sessionTtlSeconds, 86400s)`), whereas stateless UTC `THREADSCOUT_SECRET_ROTATION_EXPIRES_AT` enforces `<= evaluatedAt + 7d` in code so mid-window or post-expiry container restarts never `503`-crash (`>= sessionTtlSeconds` initial lead time on `EXPIRES_AT` is `declared, not enforced`). Once elapsed, `previous_key` auto-retires (`401`), clearing cookies signed by a retired `previousSigningKey` (`Max-Age=0` across `/api/auth/session` and protected routes) without incrementing IP brute-force failure counts while still rate-limiting forged cookies (`429`). Setting `THREADSCOUT_EMERGENCY_REVOKE_PREVIOUS=true` (strict boolean parser rejecting typos like `'yes'` with `503`), `THREADSCOUT_SECRET_ROTATION_WINDOW_SECONDS=0`, or calling `server.rotateOperatorSecrets` (permitted strictly on a running `combined` instance already in `token_and_session_enforced` posture) invalidates both leaked tokens and pre-rotation `ts_operator_session` cookies in `0s` (automatically minting a fresh 256-bit CSPRNG key in ephemeral session mode, and requiring a new distinct `sessionSecret` or `''` when explicit session secrets were configured). Logs (`observability-service.mjs`) replace `>= 4`-code-point active/retired secret values in-place with `[REDACTED]` across populated `*_PREVIOUS` vars and in-process hot reloads (cold OS restarts after removing `*_PREVIOUS` scrub via header/cookie/query/field patterns), while `assertPublicReadModelSafe` rejects fail-closed any read model, backup, or static export containing `FORBIDDEN_CREDENTIAL_ENV_KEYS` (including `*_PREVIOUS`) or `>= 8`-code-point active/previous/rotated secret values.
- **Supply-chain & secret merge gate:** Zero external npm runtime/dev packages (`package.json` + `package-lock.json` `lockfileVersion: 3` checked across both `packages` and root dependency maps), `npm audit --audit-level=high`, SHA-256-pinned CI `gitleaks detect --no-banner --redact` (`requireGitleaks: true` when `GITHUB_ACTIONS=true`), and frozen 3-fingerprint `.gitleaksignore` enforcement in `scripts/check-governance-and-floor.mjs` (`evaluateSupplyChainGovernance`).

## Data protection & operator state backup boundary

Separate operational user/account data from research evidence. Retain only fields needed for the product workflow, apply the configured retention period, and avoid storing unnecessary third-party media bytes.

Authenticated operator backup export (`GET /api/backup`, disabled with `404` on `public_showcase`; `16 MB` max authenticated command body supporting up to `1,000` candidates, matching `add_manual_candidate` capacity) and fail-closed restore (`restore_state_backup` routed via `human_approval`) use canonical SHA-256 checksummed JSON envelopes (`threadscout-state-backup-v1`) verified free of both literal secret environment-variable names and configured `>= 8`-character runtime credential values (`AT-20`, excluding boolean `THREADSCOUT_GLOBAL_KILL_SWITCH`). Restore rejects prototype-pollution keys (`__proto__`, `constructor`, `prototype`), impossible `Date.UTC` calendar dates across envelope, row, nested `evidencePacket`/`strategies`/`guardian`/`review`/`affiliateMapping`/`audit`, and `data.safetyLedger` timestamps, checksum mismatches, non-finite or over-ceiling (`> 16` invocations / `> ₩150`) `epochBudget` and `safetyLedger.lifecycleBudgets` fields, duplicate candidate/`cardNumber` keys, and store-lifetime `BS-60` `(candidateId, cardNumber)` reassignment or monetization attempts fail-closed, while monotonically merging local store `safetyLedger` with validated `data.safetyLedger` (`Math.max` on `nextCardNumber`, `lifecycleEpoch`, and `(candidate_id, lifecycle_epoch)` budgets `AT-48`), unioning permanently consumed `safetyLedger.consumedApprovalHashes` while deriving working `state.consumedApprovalHashes` as `safetyLedger.consumedApprovalHashes` ∪ `approvalHash`es of active `scheduled`/`preflight`/`ready`/`held`/`unknown_remote_state` and terminal `dispatching`/`published`/`invalidated`/`expired`/`remote_policy_rejected` schedules (so duplicate schedules are rejected across SQLite reads and backup restores while `cancel_schedule` and `reconcile_unknown_schedule(false)` remain cleanly releasable), and retaining `BS-60`-locked non-commercial records plus `dispatching`/`published`/`remote_policy_rejected` schedules (and unresolved `unknown_remote_state` schedules until reconciled via `reconcile_unknown_schedule`) across resets and disaster-recovery restores.

Authenticated operator static showcase export (`GET /api/showcase-export.zip` and CLI `npm run export:showcase`, disabled with `404` on `public_showcase` and `503` when `THREADSCOUT_GLOBAL_KILL_SWITCH` is active) emits a deterministic UTF-8 PKZIP bundle free of operator routes/UI links (`index.html` studio shell, `app.js`, `styles.css`, `/api/{today,commands,auth/*,backup,preflight,showcase-export.zip}`, and `#studio-return-link`), internal candidate fields, literal secret variable names, and `>= 8`-code-point runtime credential values (`THREADSCOUT_OPERATOR_TOKEN`, `THREADSCOUT_OPERATOR_TOKEN_PREVIOUS`, `THREADSCOUT_SESSION_SECRET`, `THREADSCOUT_SESSION_SECRET_PREVIOUS`, and API/LLM secrets scanned across all emitted text assets in both HTTP and CLI exporters; `AT-17`, `AT-20`, `AT-46`), rejecting non-HTTPS origins outside `PLATFORM_DECISION.md` field-7 loopback addresses (`422 invalid_public_origin`), protected/ancestor/case-variant CLI output paths, and zip-slip/path-traversal entries fail-closed.

## Agent boundary

Agents cannot grant themselves new tools, change roster size, bypass stale checks, or elevate a candidate state. The Orchestrator and deterministic services validate every artifact/state transition.

## Future security review gate

Before production deployment, verify the chosen hosting, authentication, credential storage, network egress, backup, retention, and incident-recovery configuration against this design.
