import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createThreadScoutServer } from '../apps/web/server.mjs';
import { createLifecycleBudgetTracker } from '../packages/orchestra/src/model-runtime.mjs';
import {
  SqliteApplicationStore,
  isNodeSqliteAvailable,
  migrateLifecycleBudgetsDown,
  migrateLifecycleBudgetsUp
} from '../packages/database/src/sqlite-store.mjs';
import {
  createStructuredLogger,
  redactStructuredLogRecord,
  resolveTraceId
} from '../packages/core/src/observability-service.mjs';
import {
  createInitialApplicationState,
  applyCommandToState
} from '../apps/web/application-state.mjs';
import {
  createStateBackupEnvelope,
  validateAndMergeRestoredState
} from '../packages/core/src/state-backup-service.mjs';

const TEST_OPERATOR_TOKEN = 'slice-n-secret-operator-token-99887766';
const TEST_SESSION_SECRET = 'slice-n-secret-session-signing-key-55443322';

async function startServer(options = {}) {
  const server = createThreadScoutServer(options);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return {
    server,
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise((resolve) => server.close(resolve))
  };
}

test('REQ-11 (TC-09): SQLite lifecycle_budgets uses INTEGER micro-KRW + currency_code, sets busy_timeout=5000, and passes legacy REAL -> up -> seed -> down -> up rollback', async (t) => {
  // 0. Exact integer accumulation eliminates IEEE-754 0.1 + 0.2 drift in createLifecycleBudgetTracker on every Node runtime
  const tracker = createLifecycleBudgetTracker({ maxCostKrw: 0.3, krwPerThousandChars: 1.0 });
  const r1 = tracker.recordSpend('cand-int', 1, { inputChars: 100, outputChars: 0 }); // 0.1 KRW = 100,000 micro-KRW
  const r2 = tracker.recordSpend('cand-int', 1, { inputChars: 200, outputChars: 0 }); // +0.2 KRW = 300,000 micro-KRW (exact 0.3, must NOT overflow 0.30000000000000004!)
  assert.equal(r1.withinBudget, true);
  assert.equal(r2.withinBudget, true);
  assert.equal(r2.snapshot.costMicroKrw, 300_000);
  assert.equal(r2.snapshot.costKrw, 0.3);
  const r3 = tracker.checkCanStart('cand-int', 1, 1); // +1 char = 301,000 micro-KRW > 300,000 -> exhausted
  assert.equal(r3.allowed, false);
  assert.equal(r3.stopCondition, 'budget_exhausted');

  if (!isNodeSqliteAvailable()) {
    const majorNodeVersion = Number(process.versions.node.split('.')[0]);
    assert.ok(majorNodeVersion < 22, 'node:sqlite must be available on Node >= 22');
    return;
  }
  const { DatabaseSync } = await import('node:sqlite');
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'ts-slice-n-dba-'));
  t.after(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  // 1. Fresh store verification: zero REAL monetary columns & busy_timeout = 5000 on RW + RO handles
  const freshDbPath = path.join(tempDir, 'fresh.sqlite');
  const store = new SqliteApplicationStore({ dbPath: freshDbPath });
  await store.initialize();
  try {
    const rwTimeout = store.db.prepare('PRAGMA busy_timeout').get();
    const roTimeout = store.readOnlyShowcaseDb.prepare('PRAGMA busy_timeout').get();
    assert.equal(Number(Object.values(rwTimeout)[0]), 5000, 'RW handle must set busy_timeout = 5000');
    assert.equal(Number(Object.values(roTimeout)[0]), 5000, 'RO handle must set busy_timeout = 5000');

    const cols = store.db.prepare('PRAGMA table_info(lifecycle_budgets)').all();
    const colByName = Object.fromEntries(cols.map((c) => [c.name, c.type.toUpperCase()]));
    assert.equal(colByName.currency_code, 'TEXT');
    assert.equal(colByName.cost_micro_krw, 'INTEGER');
    assert.equal(colByName.max_cost_micro_krw, 'INTEGER');
    assert.equal('cost_krw' in colByName, false, 'legacy REAL cost_krw column must not exist in v2 schema');
    assert.equal('max_cost_krw' in colByName, false, 'legacy REAL max_cost_krw column must not exist in v2 schema');
  } finally {
    store.close?.();
  }

  // 2. Legacy REAL schema -> automatic up migration -> down rollback -> re-up round-trip reconciliation
  const legacyDbPath = path.join(tempDir, 'legacy.sqlite');
  const rawDb = new DatabaseSync(legacyDbPath);
  try {
    rawDb.exec(`
      CREATE TABLE lifecycle_budgets (
        candidate_id TEXT NOT NULL,
        lifecycle_epoch INTEGER NOT NULL CHECK (lifecycle_epoch >= 1),
        invocations INTEGER NOT NULL DEFAULT 0 CHECK (invocations >= 0),
        input_tokens INTEGER NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
        output_tokens INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
        cost_krw REAL NOT NULL DEFAULT 0 CHECK (cost_krw >= 0),
        max_cost_krw REAL NOT NULL DEFAULT 150 CHECK (max_cost_krw > 0),
        updated_at TEXT NOT NULL,
        PRIMARY KEY (candidate_id, lifecycle_epoch)
      ) STRICT;
    `);
    const ins = rawDb.prepare(`
      INSERT INTO lifecycle_budgets(candidate_id, lifecycle_epoch, invocations, input_tokens, output_tokens, cost_krw, max_cost_krw, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    ins.run('cand-alpha', 1, 4, 2401, 0, 3.6015, 150, '2026-12-22T00:00:00.000Z');
    ins.run('cand-alpha', 2, 16, 99900, 0, 149.85, 150, '2026-12-22T01:00:00.000Z');
    ins.run('cand-beta', 1, 1, 601, 0, 0.9015, 120, '2026-12-22T02:00:00.000Z');

    const up1 = migrateLifecycleBudgetsUp(rawDb);
    assert.equal(up1.migrated, true);
    assert.equal(up1.rowCount, 3);
    assert.equal(up1.totalCostMicroKrw, 3_601_500 + 149_850_000 + 901_500);

    // Idempotent second up call is a no-op
    const upNoop = migrateLifecycleBudgetsUp(rawDb);
    assert.equal(upNoop.migrated, false);
    assert.equal(upNoop.rowCount, 3);

    // Seed a v2 integer row after up1 (`up -> seed -> down -> up` round-trip per TC-09)
    rawDb.prepare(`
      INSERT INTO lifecycle_budgets(candidate_id, lifecycle_epoch, currency_code, invocations, input_tokens, output_tokens, cost_micro_krw, max_cost_micro_krw, updated_at)
      VALUES (?, ?, 'KRW', ?, ?, ?, ?, ?, ?)
    `).run('cand-gamma', 1, 2, 1250, 250, 1_875_000, 100_000_000, '2026-12-22T03:00:00.000Z');

    // Down rollback restores legacy REAL columns with 0 precision loss on 4-decimal KRW values across all 4 rows
    const downRes = migrateLifecycleBudgetsDown(rawDb);
    assert.equal(downRes.rolledBack, true);
    assert.equal(downRes.rowCount, 4);
    const legacyRow = rawDb.prepare('SELECT cost_krw, max_cost_krw FROM lifecycle_budgets WHERE candidate_id = ? AND lifecycle_epoch = 1').get('cand-beta');
    assert.equal(legacyRow.cost_krw, 0.9015);
    assert.equal(legacyRow.max_cost_krw, 120);
    const seededLegacyRow = rawDb.prepare('SELECT cost_krw, max_cost_krw, input_tokens, output_tokens FROM lifecycle_budgets WHERE candidate_id = ? AND lifecycle_epoch = 1').get('cand-gamma');
    assert.equal(seededLegacyRow.cost_krw, 1.875);
    assert.equal(seededLegacyRow.max_cost_krw, 100);
    assert.equal(seededLegacyRow.input_tokens, 1250);
    assert.equal(seededLegacyRow.output_tokens, 250);

    // Re-apply up migration via SqliteApplicationStore.initialize() and confirm exact state hydration
    rawDb.close();
  } catch (err) {
    try { rawDb.close(); } catch { /* closed */ }
    throw err;
  }

  const migratedStore = new SqliteApplicationStore({ dbPath: legacyDbPath });
  const state = await migratedStore.initialize();
  try {
    assert.equal(state.safetyLedger.lifecycleBudgets['cand-alpha::1'].costKrw, 3.6015);
    assert.equal(state.safetyLedger.lifecycleBudgets['cand-alpha::2'].costKrw, 149.85);
    assert.equal(state.safetyLedger.lifecycleBudgets['cand-beta::1'].costKrw, 0.9015);
    assert.equal(state.safetyLedger.lifecycleBudgets['cand-beta::1'].maxCostKrw, 120);
    assert.equal(state.safetyLedger.lifecycleBudgets['cand-gamma::1'].costMicroKrw, 1_875_000);
    assert.equal(state.safetyLedger.lifecycleBudgets['cand-gamma::1'].maxCostMicroKrw, 100_000_000);

    // Verify `MIN(max_cost_micro_krw)` monotonic ceiling and non-inflating `output_tokens` across persist() (`BF-01`, `NB-02`)
    state.candidates[0].id = 'cand-gamma';
    state.candidates[0].lifecycleEpoch = 1;
    state.candidates[0].epochBudget = {
      lifecycleEpoch: 1,
      currencyCode: 'KRW',
      invocations: 2,
      inputTokens: 1250,
      outputTokens: 250,
      totalChars: 1500,
      costMicroKrw: 1_875_000,
      maxCostMicroKrw: 150_000_000,
      costKrw: 1.875,
      maxInvocations: 16,
      maxCostKrw: 150
    };
    await migratedStore.persist(state);
    const gammaRowAfterPersist = migratedStore.db.prepare(
      'SELECT input_tokens, output_tokens, cost_micro_krw, max_cost_micro_krw FROM lifecycle_budgets WHERE candidate_id = ? AND lifecycle_epoch = 1'
    ).get('cand-gamma');
    assert.equal(gammaRowAfterPersist.input_tokens, 1250, 'output_tokens must not inflate input_tokens on re-persist');
    assert.equal(gammaRowAfterPersist.output_tokens, 250);
    assert.equal(gammaRowAfterPersist.max_cost_micro_krw, 100_000_000, 'max_cost_micro_krw ceiling must clamp monotonically via MIN');
  } finally {
    migratedStore.close?.();
  }

  // 3. `BF-01` regressions: hydrated high `costMicroKrw` cannot be bypassed by `nextChars * 1500`, and contradictory backup `{ costKrw: 135, costMicroKrw: 0 }` fails closed
  const capState = createInitialApplicationState();
  const readyCand = capState.candidates.find((c) => c.workflowState === 'evidence_ready');
  readyCand.epochBudget = {
    lifecycleEpoch: 1,
    currencyCode: 'KRW',
    invocations: 3,
    totalChars: 2000,
    costMicroKrw: 149_500_000,
    maxCostMicroKrw: 150_000_000,
    costKrw: 149.5,
    maxInvocations: 16,
    maxCostKrw: 150
  };
  assert.throws(
    () => applyCommandToState(capState, {
      command: 'request_strategies',
      requestId: 'req-bf01-cap',
      candidateId: readyCand.id,
      expectedRevision: readyCand.revision,
      payload: {}
    }),
    (err) => err?.code === 'budget_exhausted' && err?.statusCode === 429,
    'persisted costMicroKrw near 150 KRW ceiling must enforce 429 even when totalChars is small'
  );

  const cleanBackupState = createInitialApplicationState();
  cleanBackupState.candidates[0].epochBudget.invocations = 4;
  cleanBackupState.candidates[0].epochBudget.totalChars = 90_000;
  cleanBackupState.candidates[0].epochBudget.costMicroKrw = 135_000_000;
  cleanBackupState.candidates[0].epochBudget.costKrw = 135;
  const validEnv = createStateBackupEnvelope(cleanBackupState, { now: '2026-12-22T04:00:00.000Z' });
  const restoredOk = validateAndMergeRestoredState(validEnv, createInitialApplicationState(), { now: '2026-12-22T04:05:00.000Z' });
  assert.equal(restoredOk.ok, true);
  assert.equal(restoredOk.mergedState.candidates[0].epochBudget.currencyCode, 'KRW');
  assert.equal(restoredOk.mergedState.candidates[0].epochBudget.costMicroKrw, 135_000_000);
  assert.equal(restoredOk.mergedState.candidates[0].epochBudget.maxCostMicroKrw, 150_000_000);

  // Tamper `costMicroKrw: 0` against `costKrw: 135` and recompute envelope checksum -> must reject `invalid_backup_payload`
  const launderedState = structuredClone(cleanBackupState);
  launderedState.safetyLedger = {
    monotonicNextCardNumber: 0,
    consumedApprovalHashes: [],
    maxEpochByCandidate: {},
    lifecycleBudgets: {
      [`${launderedState.candidates[0].id}::1`]: {
        invocations: 4,
        totalChars: 90_000,
        costKrw: 135,
        costMicroKrw: 0,
        maxInvocations: 16,
        maxCostKrw: 150,
        maxCostMicroKrw: 150_000_000
      }
    },
    lockedNonCommercialRecords: {},
    irreversibleSchedules: {}
  };
  const { sha256, canonicalStringify } = await import('../packages/orchestra/src/versioning.mjs');
  const tamperedData = { ...validEnv.data, safetyLedger: launderedState.safetyLedger };
  const tamperedEnv = {
    ...validEnv,
    data: tamperedData,
    checksumSha256: sha256(canonicalStringify(tamperedData))
  };
  const rejectedLaunder = validateAndMergeRestoredState(tamperedEnv, createInitialApplicationState(), { now: '2026-12-22T04:06:00.000Z' });
  assert.equal(rejectedLaunder.ok, false, 'contradictory { costKrw: 135, costMicroKrw: 0 } must fail closed');
  assert.equal(rejectedLaunder.code, 'invalid_backup_payload');
});

test('REQ-12 (TC-10): /healthz stays 200 with zero DB I/O while /readyz returns 503 on corrupt or misconfigured stores and logs scrub secrets', async (t) => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'ts-slice-n-sre-'));
  t.after(async () => {
    await rm(tempRoot, { recursive: true, force: true });
  });

  // 1. Unit calibration of trace_id sanitization & deep secret/PII redaction
  const validTrace = resolveTraceId({ 'x-trace-id': 'req_20261222-ABCD.01' });
  assert.equal(validTrace, 'req_20261222-ABCD.01');
  const rejectedCrlfTrace = resolveTraceId({ 'x-trace-id': 'bad\r\nSet-Cookie: evil=1' });
  assert.notEqual(rejectedCrlfTrace, 'bad\r\nSet-Cookie: evil=1');
  assert.match(rejectedCrlfTrace, /^[0-9a-f-]{36}$/i);

  const redacted = redactStructuredLogRecord(
    {
      trace_id: validTrace,
      loginPayload: {
        token: 'unconfigured-login-attempt-token-777',
        auth_token: 'unconfigured-auth-tok-888',
        id_token: 'unconfigured-id-tok-999'
      },
      headers: {
        authorization: `Bearer ${TEST_OPERATOR_TOKEN}`,
        proxyAuth: 'Basic dXNlcjpwYXNzd29yZDEyMw==',
        cookie: `ts_operator_session=${TEST_SESSION_SECRET}`,
        'x-operator-token': TEST_OPERATOR_TOKEN,
        accept: 'application/json'
      },
      path: `/api/today?token=${TEST_OPERATOR_TOKEN}&operator_token=mistyped_op_tok_123&session_secret=rot_sess_456&client_secret=oauth_cs_789&refresh_token=oauth_rt_012&authorization=Bearer%20raw&q=물튐방지`,
      message: `Auth failed for operator@example.com (010-1234-5678) with key sk-ABCDEFGHIJKLMNOPQRSTUVWXYZ123456 and ${TEST_SESSION_SECRET}`
    },
    { secretValues: [TEST_OPERATOR_TOKEN, TEST_SESSION_SECRET, 'dev4'] }
  );
  const serialized = JSON.stringify(redacted);
  assert.equal(serialized.includes(TEST_OPERATOR_TOKEN), false, 'operatorToken must never appear in logs');
  assert.equal(serialized.includes(TEST_SESSION_SECRET), false, 'sessionSecret must never appear in logs');
  assert.equal(serialized.includes('unconfigured-login-attempt-token-777'), false, 'bare login { token } field must be redacted');
  assert.equal(serialized.includes('mistyped_op_tok_123'), false, 'compound ?operator_token= query value must be redacted');
  assert.equal(serialized.includes('rot_sess_456'), false, 'compound ?session_secret= query value must be redacted');
  assert.equal(serialized.includes('oauth_cs_789'), false, 'compound ?client_secret= query value must be redacted');
  assert.equal(serialized.includes('oauth_rt_012'), false, 'compound ?refresh_token= query value must be redacted');
  assert.equal(serialized.includes('dXNlcjpwYXNzd29yZDEyMw=='), false, 'HTTP Basic credentials must be redacted');
  assert.equal(serialized.includes('sk-ABCDEF'), false, 'general sk- API key literal must be redacted');
  assert.equal(serialized.includes('operator@example.com'), false, 'email PII must be redacted');
  assert.equal(serialized.includes('010-1234-5678'), false, 'phone PII must be redacted');
  assert.equal(redacted.headers.accept, 'application/json');

  const modes = isNodeSqliteAvailable() ? ['sqlite', 'json'] : ['json'];
  for (const mode of modes) {
    // 2. Corrupt store: /healthz MUST return 200 (zero DB touch), whereas /readyz and /api/health MUST return 503
    const corruptDir = path.join(tempRoot, `corrupt-${mode}`);
    await rm(corruptDir, { recursive: true, force: true });
    await mkdtemp(path.join(tempRoot, 'noop-'));
    const { mkdir } = await import('node:fs/promises');
    await mkdir(corruptDir, { recursive: true });
    const corruptFile = mode === 'sqlite'
      ? path.join(corruptDir, 'threadscout.sqlite')
      : path.join(corruptDir, 'application-state.json');
    await writeFile(corruptFile, 'CORRUPT_PAYLOAD_BYTES_NOT_DB_OR_JSON', 'utf8');

    const emittedLogs = [];
    const logger = createStructuredLogger({
      secretValues: [TEST_OPERATOR_TOKEN, TEST_SESSION_SECRET],
      sink: (line) => emittedLogs.push(JSON.parse(line))
    });

    const corruptSrv = await startServer({
      dataDir: corruptDir,
      storageMode: mode,
      surfaceMode: 'combined',
      operatorToken: TEST_OPERATOR_TOKEN,
      sessionSecret: TEST_SESSION_SECRET,
      logger
    });
    try {
      const liveRes = await fetch(`${corruptSrv.baseUrl}/healthz`, {
        headers: { 'x-trace-id': 'probe-liveness-0001' }
      });
      assert.equal(liveRes.status, 200);
      assert.equal(liveRes.headers.get('x-trace-id'), 'probe-liveness-0001');
      const liveBody = await liveRes.json();
      assert.equal(liveBody.ok, true);
      assert.equal(liveBody.probe, 'liveness');

      const headLive = await fetch(`${corruptSrv.baseUrl}/healthz`, { method: 'HEAD' });
      assert.equal(headLive.status, 200);
      assert.equal(await headLive.text(), '');

      const postLive = await fetch(`${corruptSrv.baseUrl}/healthz`, { method: 'POST' });
      assert.equal(postLive.status, 405);

      const readyRes = await fetch(`${corruptSrv.baseUrl}/readyz`, {
        headers: {
          'x-trace-id': 'probe-readiness-0002',
          authorization: `Bearer ${TEST_OPERATOR_TOKEN}`
        }
      });
      assert.equal(readyRes.status, 503, `corrupt ${mode} store must fail /readyz with 503`);
      assert.equal(readyRes.headers.get('x-trace-id'), 'probe-readiness-0002');
      const readyBody = await readyRes.json();
      assert.equal(readyBody.ok, false);
      assert.equal(readyBody.probe, 'readiness');

      // Backward-compatible `/api/health` also returns 503 without adding `/readyz`-only `probe` field (`NB-02`, `NB-03`)
      const compatHealthRes = await fetch(`${corruptSrv.baseUrl}/api/health`);
      assert.equal(compatHealthRes.status, 503);
      const compatHealthBody = await compatHealthRes.json();
      assert.equal(compatHealthBody.ok, false);
      assert.equal('probe' in compatHealthBody, false, '/api/health must omit /readyz-only probe key');

      // Verify emitted structured logs carry trace_id and zero leaked secrets
      assert.ok(emittedLogs.some((e) => e.trace_id === 'probe-liveness-0001' && e.statusCode === 200));
      assert.ok(emittedLogs.some((e) => e.trace_id === 'probe-readiness-0002' && e.statusCode === 503));
      const allLogDump = JSON.stringify(emittedLogs);
      assert.equal(allLogDump.includes(TEST_OPERATOR_TOKEN), false);
      assert.equal(allLogDump.includes(TEST_SESSION_SECRET), false);

      // Transient error recovery without restart (`BF-02`): removing corrupt file lets next `/readyz` initialize cleanly to 200
      await rm(corruptFile, { force: true });
      const recoveredRes = await fetch(`${corruptSrv.baseUrl}/readyz`);
      assert.equal(recoveredRes.status, 200, `removing corrupt ${mode} store must allow /readyz recovery without server restart`);
    } finally {
      await corruptSrv.close();
    }

    if (mode === 'json') {
      // `NB-01`: syntactically valid JSON with wrong schema (`{"version": 999}`) in `public_showcase` must fail `/readyz` with 503
      const badSchemaRoDir = path.join(tempRoot, 'bad-schema-ro-json');
      await mkdir(badSchemaRoDir, { recursive: true });
      await writeFile(path.join(badSchemaRoDir, 'application-state.json'), JSON.stringify({ version: 999 }), 'utf8');
      const badSchemaSrv = await startServer({
        dataDir: badSchemaRoDir,
        storageMode: 'json',
        surfaceMode: 'public_showcase'
      });
      try {
        const badSchemaReady = await fetch(`${badSchemaSrv.baseUrl}/readyz`);
        assert.equal(badSchemaReady.status, 503, 'invalid JSON state version in public_showcase must fail /readyz with 503');
      } finally {
        await badSchemaSrv.close();
      }
    }

    // 3. Empty public_showcase directory: /healthz and /readyz both return 200 with ZERO disk writes
    const emptyRoDir = path.join(tempRoot, `empty-ro-${mode}`);
    await mkdir(emptyRoDir, { recursive: true });
    const roSrv = await startServer({
      dataDir: emptyRoDir,
      storageMode: mode,
      surfaceMode: 'public_showcase'
    });
    try {
      const rLive = await fetch(`${roSrv.baseUrl}/healthz`);
      const rReady = await fetch(`${roSrv.baseUrl}/readyz`);
      assert.equal(rLive.status, 200);
      assert.equal(rReady.status, 200);
      assert.ok(rReady.headers.get('x-trace-id'));

      // Cross-site browser XHR (`Sec-Fetch-Site: cross-site`, `Sec-Fetch-Mode: cors`) is blocked 403 on probes too
      const crossSiteLive = await fetch(`${roSrv.baseUrl}/healthz`, {
        headers: { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty' }
      });
      const crossSiteReady = await fetch(`${roSrv.baseUrl}/readyz`, {
        headers: { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty' }
      });
      assert.equal(crossSiteLive.status, 403);
      assert.equal(crossSiteReady.status, 403);

      assert.equal((await readdir(emptyRoDir)).length, 0, 'public_showcase /healthz + /readyz must write 0 files');
    } finally {
      await roSrv.close();
    }
  }
});
