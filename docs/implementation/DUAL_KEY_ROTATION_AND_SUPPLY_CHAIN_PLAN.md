# Zero-Downtime Dual-Key Operator Secret Rotation & Supply-Chain Lockfile Gate Plan (`Slice Q`)

- **Baseline `main` Commit:** `fae4c88` (PR #40 merged; Node 20 & Node 24 CI green)
- **Task Branch:** `feat/dual-key-rotation-and-supply-chain`
- **Governing Authorities:** `CLAUDE.md` §§4, 11, 12, 20, 21, `docs/spec/SECURITY_ARCHITECTURE.md`, `docs/pm/K04.md` §3, `.pm/requirements.yaml` (`REQ-10`, `REQ-12`), `.pm/readiness.yaml` (`ops_security.dependency_lock_and_rotation`)
- **Bound Acceptance Tests:** `AT-17`, `AT-20`, `AT-39`, `AT-48`, `TC-06`, `TC-13`

## 1. Four-Option Security & Supply-Chain Comparison (`CLAUDE.md` §4 · `os-preflight`)

| Option | Secret Rotation & Supply-Chain Design | Zero-Downtime & S1 Incident Fit | Supply-Chain / Lockfile Enforcement | Verdict |
|---|---|---|---|---|
| **Option 1 (SELECTED)** | **Dual-Key `[active_key, previous_key]` Constant-Time Verifier + Bounded Overlap Window (`[sessionTtlSeconds, 7d]` or S1 `0s` instant revoke) + Zero-Dependency `package-lock.json` (`lockfileVersion: 3`) + SHA-256-Pinned CI `gitleaks --redact` & `npm audit` Gate** | Issues cookies with `active_key` only; accepts `[active_key, previous_key]` during bounded window (`<= 604,800s`) without locking out retired-cookie browsers (`retiredKey` clears cookie without IP brute-force penalty); supports `0s` S1 emergency revocation & in-process hot-reload (`rotateSecrets`) while retaining retired values in `[REDACTED]` scrub sets | `evaluateSupplyChainGovernance` enforces 0 external npm deps, valid `package-lock.json` v3 matching `package.json`, and frozen 3-fingerprint `.gitleaksignore` cap; CI runs `npm ci`, `npm audit --audit-level=high`, and SHA-256-verified `gitleaks v8.24.2` (`gitleaks=PASS`) | **SELECTED** |
| **Option 2** | Single-key restart-only rotation (`THREADSCOUT_OPERATOR_TOKEN` scalar replacement) | Drops all active operator sessions immediately on planned rotation and breaks in-flight bearer scripts | Leaves `W-SEC-SUPPLY-CHAIN-MISSING` unresolved | Rejected |
| **Option 3** | Unbounded multi-key ring (`THREADSCOUT_OPERATOR_TOKENS=k1,k2,k3...` with no expiry) | Old rotated keys remain valid indefinitely unless manually pruned, violating the `<= 7d` bounded-overlap rule | Increases long-lived credential exposure surface | Rejected |
| **Option 4** | External SaaS key-management / OAuth OIDC daemon dependency | Introduces external runtime dependencies, network egress, and monthly SaaS operational coupling for a single-owner local/container studio | Violates zero-dependency constitution & solo operator simplicity | Rejected |

## 2. Closed Definitions (Zero Undefined Terms)
- **`active_key` / `previous_key` (`operator-auth.mjs`):**
  - Token pair: `[THREADSCOUT_OPERATOR_TOKEN, THREADSCOUT_OPERATOR_TOKEN_PREVIOUS]` (each `>= 16` Unicode code points when non-empty; identical active/previous values fail closed with `503`).
  - Session HMAC pair: `[THREADSCOUT_SESSION_SECRET, THREADSCOUT_SESSION_SECRET_PREVIOUS]` (when `THREADSCOUT_SESSION_SECRET_PREVIOUS` is non-empty, both active and previous session secrets must be `>= 16` Unicode code points and distinct; new session cookies are signed exclusively with `activeSigningKey`).
- **Bounded Overlap Window (`[sessionTtlSeconds, 604_800s]`):**
  - Configured via either integer `THREADSCOUT_SECRET_ROTATION_WINDOW_SECONDS` (`0` for S1 immediate `0s` revocation, or `sessionTtlSeconds <= windowSeconds <= 604_800` for planned rotation; defaults to `max(sessionTtlSeconds, 86_400)` when `previous` key(s) are present) OR strict real-calendar UTC ISO-8601 `THREADSCOUT_SECRET_ROTATION_EXPIRES_AT` (code-enforced `<= evaluatedAtMs + 604_800_000` so mid-window/post-expiry restarts do not `503`; initial `>= sessionTtlSeconds` lead time on `EXPIRES_AT` is `declared, not enforced`; simultaneous non-empty window + expiresAt fails closed unless `THREADSCOUT_EMERGENCY_REVOKE_PREVIOUS=true`, which is parsed fail-closed via `parseStrictBooleanFlag`).
  - Once `atMs > rotationEndsAtMs`, `previous` token and `previous` session signing key are automatically rejected (`401`); cookies matching an expired/revoked `previousSigningKey` return `clearCookie` (`Max-Age=0` on `/api/auth/session` and protected routes) without incrementing the IP brute-force failure counter, whereas forged signatures increment `failedLoginsByIp`.
  - In-process `server.rotateOperatorSecrets` is permitted strictly on a running `combined` instance already booted in `token_and_session_enforced` posture, minting a fresh 256-bit CSPRNG key in ephemeral session mode whenever `0s` / single-key cutover occurs and requiring a distinct new `sessionSecret` (or `''`) when an explicit `sessionSecret` was previously active on S1 `0s` revocation.
- **Frozen Historical Gitleaks Baseline (`.gitleaksignore`):**
  - Contains strictly the `3` immutable 40-char commit-bound false-positive fingerprints from pre-Slice-Q history (`26b1e28...`, `baa85e5...`, `6047b76...`); `evaluateSupplyChainGovernance` rejects any net-new fingerprint or wildcard rule fail-closed.

## 3. Module Classification (`CLAUDE.md` §20)

| File | Classification | Planned Change |
|---|---|---|
| `package-lock.json` & `.gitleaksignore` | **MISSING -> ADD** | Lock zero-dependency root `lockfileVersion: 3` manifest and freeze the 3 historical commit-bound Gitleaks false-positive fingerprints. |
| `apps/web/operator-auth.mjs` | **MODIFY** | Implement dual-key constant-time verification (`[active, previous]`), `active_key`-only session issuance, bounded `[sessionTtlSeconds, 7d]` overlap + S1 `0s` emergency revocation, retired-cookie non-penalizing clear, and fail-closed `rotateSecrets(...)` hot reload. |
| `apps/web/{server.mjs,application-state.mjs}`, `packages/core/src/observability-service.mjs`, `packages/orchestra/src/live-activation-preflight.mjs`, `scripts/export-static-showcase.mjs` | **MODIFY** | Wire `*_PREVIOUS` / rotation env vars into `createThreadScoutServer` (`server.rotateOperatorSecrets`), cumulative log redaction (`[REDACTED]`), `assertPublicReadModelSafe`, preflight label scrubbing, and static showcase leak checks. |
| `scripts/check-governance-and-floor.mjs` & `.github/workflows/ci.yml` | **MODIFY** | Add calibrated `evaluateSupplyChainGovernance` (zero external deps, `package-lock.json` v3 integrity, frozen 3-entry `.gitleaksignore` floor) and upgrade CI to `fetch-depth: 0`, SHA-256-verified `gitleaks v8.24.2`, `npm ci`, and `npm audit --audit-level=high`. |
| `.env.example`, `docs/{DEPLOYMENT_GUIDE.md,DECISION_LOG.md,IMPLEMENTATION_STATUS.md,AGENT_OS_ADOPTION.md}`, `docs/spec/SECURITY_ARCHITECTURE.md`, `.pm/{discovery,decisions,readiness,tests}.yaml`, `docs/pm/{K04,K07}.md` | **MODIFY** | Document dual-key rotation & S1 `0s` revocation SOP, record `BS-05` / `D-08` / `TC-13`, and set `ops_security.dependency_lock_and_rotation: true` backed by executable verification. |
| `tests/dual-key-rotation-and-supply-chain.test.mjs` | **MISSING -> ADD** | Calibrated RED-first unit + HTTP + supply-chain governance tests covering planned overlap, window expiry, S1 `0s` emergency revocation, hot reload rollback on bad config, retired-cookie non-lockout, cumulative `[REDACTED]` logging, and lockfile/`.gitleaksignore` tamper rejection. |

## 4. Success & Stop Conditions
- **Success:** Calibrated negative & positive tests in `tests/dual-key-rotation-and-supply-chain.test.mjs` pass; `gitleaks detect --source . --no-banner --redact` exits `0`; `npm audit --audit-level=high`, `npm run verify`, `npm run orchestra:demo`, and `pm validate` exit `0` with **`W-SEC-SUPPLY-CHAIN-MISSING` eliminated**; `maos-critic` passes with `0` blockers.
- **Stop Conditions:** Zero external npm packages added; all live external network APIs remain `ready: false` / `externalPublishingEnabled: false`; sealed `G0`–`G2` PM hashes untouched; pause (`interrupt_before`) before remote push/PR #41.
