# Slice N Reference Review — SQLite Exact-Integer Monetary Ledger, `busy_timeout`, Liveness/Readiness Probe Split & Redacted `trace_id` Logging

Per `CLAUDE.md` §16 (`Reference-first gate`), primary upstream specifications and official runtime documentation were reviewed prior to implementing Slice N (`REQ-11`, `REQ-12`). Zero external npm dependencies or unlicensed snippets are imported.

## 1. Primary References Inspected

1. **SQLite Official Documentation — `STRICT` Tables, `PRAGMA busy_timeout`, `WAL` Concurrency & 12-Step `ALTER TABLE` Procedure** (`sqlite.org/stricttables.html`, `sqlite.org/pragma.html#pragma_busy_timeout`, `sqlite.org/lang_altertable.html`, Public Domain):
   - *Adopted:* Declare monetary columns as `INTEGER` minor units (`cost_micro_krw`, `max_cost_micro_krw`, where `1 KRW = 1,000,000 micro-KRW`) paired with `currency_code TEXT NOT NULL DEFAULT 'KRW'`; configure `PRAGMA busy_timeout = 5000;` on every `DatabaseSync` connection alongside `WAL`, `synchronous = NORMAL`, `foreign_keys = ON`, and `BEGIN IMMEDIATE`; migrate legacy `REAL` `lifecycle_budgets` tables inside an atomic `BEGIN IMMEDIATE` create-copy-reconcile-swap transaction.
   - *Rejected:* `NUMERIC` affinity without `STRICT` (SQLite `STRICT` allows only `INT`, `INTEGER`, `REAL`, `TEXT`, `BLOB`, `ANY`; `NUMERIC` is rejected by `STRICT` tables and falls back to floating-point conversions when fractional values occur).

2. **Node.js 24 Built-in `node:sqlite` (`DatabaseSync`) & `node:crypto` Official API Docs** (`nodejs.org/api/sqlite.html`, `nodejs.org/api/crypto.html`, MIT):
   - *Adopted:* Synchronous `DatabaseSync` prepared statements with explicit `PRAGMA busy_timeout = 5000;` on both primary read-write and dedicated `{ readOnly: true }` (`query_only = ON`) showcase handles; `crypto.randomUUID()` for `trace_id` generation when no valid inbound correlation header is supplied.
   - *Rejected:* Caching a rejected `store.initialize()` promise permanently in memory (if initialization fails transiently, retaining a rejected promise prevents subsequent `/readyz` recovery).

3. **Kubernetes Official Probes Specification — Configure Liveness, Readiness and Startup Probes** (`kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/`, CC-BY-4.0):
   - *Adopted:* Strict separation between `/healthz` (process event-loop responsiveness only; zero DB/disk/external I/O so storage latency or corruption never triggers cascading container restarts) and `/readyz` (verifying surface configuration, operator auth configuration, and read-only store queryability, returning `503` to shed traffic without killing the process while preserving zero disk writes in `public_showcase` mode).
   - *Rejected:* Calling `ensureInitialized()` before `/healthz`, or removing existing `/api/health` fields relied upon by operator preflight and regression suites.

4. **OWASP Logging Cheat Sheet & W3C / RFC 9110 Correlation Header Hygiene** (`cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html`, CC-BY-SA-4.0):
   - *Adopted:* Validate inbound `x-trace-id` / `x-request-id` against `/^[A-Za-z0-9._-]{8,64}$/` before echoing in `x-trace-id` or structured JSON logs (preventing CRLF header splitting and log injection), and scrub `Authorization`, `Cookie`, `Set-Cookie`, `x-operator-token`, sensitive query parameters, configured runtime secret values, high-confidence API keys, and email/phone PII patterns to `'[REDACTED]'` prior to serialization.
   - *Rejected:* Logging raw request headers, raw request bodies, or unredacted exception messages.

## 2. License & Dependency Impact

- **Added npm packages:** `0` (`package.json` `dependencies` remains empty).
- **Plan impact:** Confirms `INTEGER` micro-KRW (`10^-6` KRW) satisfies SQLite `STRICT` typing while representing all existing 4-decimal-place KRW charges (`0.0001 KRW = 100 micro-KRW`, `150 KRW = 150,000,000 micro-KRW`) with zero rounding loss.
