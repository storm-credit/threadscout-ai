# Slice N Plan — DBA Exact-Integer Monetary Ledger, SQLite `busy_timeout`, `/healthz` vs `/readyz` Probe Separation & Redacted `trace_id` Logging

## 1. Baseline & Design Authority (`DESIGN_FREEZE.md` & `CLAUDE.md` §20)

- **Baseline `main` SHA:** `a2125260dfdcf4fea0fdbcb209a9c69d1c1743fa` (PR #37; PM onboarding commit `0668c2e` on `feat/pm-onboarding-and-next`).
- **Design Authorities:**
  - `docs/spec/MASTER_SPEC.md`, `docs/spec/SECURITY_ARCHITECTURE.md`, `docs/spec/RUN_BUDGETS.md`, `docs/spec/PLATFORM_DECISION.md`
  - `docs/pm/K03.md`, `docs/pm/K04.md`, `docs/pm/K07.md` (`pm-core v0.8` DBA & AppSec/SRE production baselines)
  - `CLAUDE.md` §§2, 11, 16, 18, 19, 20, 21
- **Mapped Requirements, Blind Spots, Fixtures & Acceptance Criteria:**
  - Product/System: `PR-20`, `PR-24`, `PR-25`, `PR-26`, `NFR-03`, `NFR-04`, `NFR-06`, `NFR-07`, `NFR-13`
  - PM Ledger: `REQ-11` (`GAP-01`, `T07`, `TC-09`), `REQ-12` (`GAP-02`, `T08`, `TC-10`)
  - Blind Spots & Acceptance Tests: `BS-60`, `AT-17`, `AT-18`, `AT-20`, `AT-39`, `AT-48`, `F12`, `F28`
- **Live Capabilities Status:** All external network adapters (`THREADS_*`, `COUPANG_PARTNERS_*`, `NAVER_API_HUB_*`, live LLM providers, and external publishing) remain disabled (`ready: false`, `externalPublishingEnabled: false`).

## 2. Technical Design

### 2.1 DBA Exact-Integer Monetary Ledger & SQLite Concurrency Floor (`REQ-11`)
1. **Exact Integer Minor Units (`micro-KRW`, `1 KRW = 1,000,000 micro-KRW`):**
   - Replace `cost_krw REAL` and `max_cost_krw REAL` in `lifecycle_budgets` (`packages/database/src/sqlite-store.mjs`) with:
     - `currency_code TEXT NOT NULL DEFAULT 'KRW' CHECK (length(currency_code) = 3)`
     - `cost_micro_krw INTEGER NOT NULL DEFAULT 0 CHECK (cost_micro_krw >= 0)`
     - `max_cost_micro_krw INTEGER NOT NULL DEFAULT 150000000 CHECK (max_cost_micro_krw > 0)`
   - Perform budget accumulation in exact integer `micro-KRW` inside `createLifecycleBudgetTracker` (`packages/orchestra/src/model-runtime.mjs`), `chargeEpochBudget` (`apps/web/application-state.mjs`), and `buildUpdatedSafetyLedger` (`packages/core/src/state-backup-service.mjs`), deriving `costKrw = costMicroKrw / 1_000_000` and `maxCostKrw = maxCostMicroKrw / 1_000_000` for full backward compatibility across read models and JSON backups.
2. **Lossless Migration & `up -> seed -> down -> up` Rollback (`TC-09`):**
   - Export `migrateLifecycleBudgetsUp(db)` (invoked automatically during `SqliteApplicationStore.initialize()`) and `migrateLifecycleBudgetsDown(db)` for rollback verification.
   - When opening an existing pre-Slice-N SQLite DB containing `cost_krw REAL` / `max_cost_krw REAL`, `migrateLifecycleBudgetsUp(db)` first acquires `BEGIN IMMEDIATE` (before reading `PRAGMA table_info` or `SELECT`), converts rows to exact integer `micro-KRW` (`Math.round(Number(raw) * 1_000_000)`), and verifies **in-transaction source-vs-target row count + micro-KRW sum + `LEFT JOIN` primary-key parity (`missing === 0`)** before swapping tables (rolling back fail-closed on any mismatch).
3. **Connection Concurrency Floor:**
   - Apply `PRAGMA busy_timeout = 5000;` on both the primary read-write `DatabaseSync` connection and the read-only `{ readOnly: true }` (`PRAGMA query_only = ON;`) showcase connection.

### 2.2 SRE Probe Separation (`/healthz` vs `/readyz`) & Redacted `trace_id` Structured Logging (`REQ-12`)
1. **Zero-I/O Liveness (`GET/HEAD /healthz`):**
   - Handled before `ensureInitialized()` and independent of store state: performs zero DB queries, zero disk reads/writes, and zero external calls, returning `200 { ok: true, probe: 'liveness', status: 'alive' }` even when `surfaceMode` is misconfigured or the store file is corrupt/locked. Rejects non-`GET/HEAD` methods with `405`.
2. **Dependency-Verifying Readiness (`GET/HEAD /readyz`, plus backward-compatible `/api/health`):**
   - Checks `validSurfaceMode` (`503 invalid_surface_mode`), `authPosture` (`503 operator_auth_not_configured`), and `await checkStoreReadiness()` (`503 store_not_ready` on corrupt SQLite/JSON or storage lock failure), while performing **zero disk writes** in `public_showcase` or misconfigured postures (`emptyReadOnlyDir` returns `200` with `0` files created; `corruptDir` returns `503` on `/readyz` and `/api/health`).
   - Reset cached `initialized` promise on initialization failure so transient storage errors can recover without process restart.
3. **Redacted `trace_id` Structured JSON Telemetry (`packages/core/src/observability-service.mjs` + `apps/web/server.mjs`):**
   - Validate inbound `x-trace-id` / `x-request-id` (`/^[A-Za-z0-9._-]{8,64}$/`) or mint a CSPRNG `randomUUID()`; echo `x-trace-id` on every HTTP response.
   - Emit structured UTC JSON log entries (`at`, `level`, `event`, `trace_id`, `method`, `path`, `statusCode`, `durationMs`, `surfaceMode`, `errorCode`, `message`) scrubbed of `Authorization`, `Cookie`, `Set-Cookie`, `x-operator-token`, sensitive query values, configured runtime secret strings, API key literals, and email/phone PII patterns (`[REDACTED]`).

## 3. Module Classification (`CLAUDE.md` §20)

| File / Module | Classification | Responsibility |
| :--- | :--- | :--- |
| `packages/core/src/observability-service.mjs` | **MISSING -> ADD** | Pure `resolveTraceId`, `redactSensitiveText`, `redactStructuredLogRecord`, and `createStructuredLogger` helpers. |
| `packages/database/src/sqlite-store.mjs` | **MODIFY** | Upgrade `lifecycle_budgets` to `INTEGER` micro-KRW + `currency_code`, add `PRAGMA busy_timeout = 5000;` on RW/RO handles, add `checkReadiness()`, and export `migrateLifecycleBudgetsUp` / `migrateLifecycleBudgetsDown`. |
| `packages/orchestra/src/model-runtime.mjs`, `apps/web/application-state.mjs`, `packages/core/src/state-backup-service.mjs` | **MODIFY** | Exact integer `micro-KRW` budget arithmetic with backward-compatible `costKrw` / `maxCostKrw` projection. |
| `apps/web/server.mjs` | **MODIFY** | Separate zero-I/O `/healthz` from store-verifying `/readyz` (preserving `/api/health`), clear failed `initialized` promise for recovery, attach `x-trace-id`, and wire redacted structured logging. |
| `tests/dba-sre-production-hardening.test.mjs` | **MISSING -> ADD** | Calibrated unit, migration-rollback (`up -> seed -> down -> up`), and HTTP E2E (`sqlite` + `json`) tests for `REQ-11` and `REQ-12`. |
| `tests/option-b-commercial.test.mjs` | **MODIFY** | Align direct `lifecycle_budgets` SQL column assertion with `cost_micro_krw` / `currency_code`. |
| `.pm/*`, `docs/pm/*`, `docs/IMPLEMENTATION_STATUS.md`, `docs/DECISION_LOG.md`, `docs/AGENT_OS_ADOPTION.md` | **MODIFY** | Record Slice N verification evidence, close `GAP-01` & `GAP-02`, and sync `pm validate`. |

## 4. Success, Rollback & Stop Conditions

- **Success:** Calibrated test suite transitions RED -> GREEN, `npm run verify && npm run orchestra:demo` exits `0`, `pm sync && pm validate` reports `0` errors and `0` `W-DBA-*`/`W-OPS-PROBES-*`/`W-OPS-REDACTED-LOG-*` warnings, live HTTP verification confirms `/healthz` + `/readyz` + Studio UI, and `maos-critic` returns `0` blockers.
- **Stop / Rollback:** Stop immediately and revert uncommitted hunks if any existing `AT-01..48` test regresses, if `public_showcase` writes a single byte to an empty directory, or if any secret literal survives log redaction.
