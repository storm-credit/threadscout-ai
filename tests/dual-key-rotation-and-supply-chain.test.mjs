import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  MAX_ROTATION_OVERLAP_SECONDS,
  SESSION_COOKIE_NAME,
  SURFACE_MODES,
  parseStrictBooleanFlag,
  parseStrictUtcIsoTimestamp,
  resolveSurfaceAuthConfig
} from '../apps/web/operator-auth.mjs';
import { assertPublicReadModelSafe } from '../apps/web/application-state.mjs';
import { createThreadScoutServer } from '../apps/web/server.mjs';
import { toPublicWebPreflightSummary, buildLiveActivationPreflightReport } from '../packages/orchestra/src/live-activation-preflight.mjs';
import { scrubSubprocessEnv } from '../packages/orchestra/src/scrub-env.mjs';
import {
  FROZEN_HISTORICAL_GITLEAKS_FINGERPRINTS,
  evaluateFloorGuard,
  evaluateSupplyChainGovernance,
  runRepositoryGovernanceCheck
} from '../scripts/check-governance-and-floor.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Built dynamically via `.join('-')` so dummy fixture literals never trigger static secret regexes
const TOK_V1 = ['ts', 'op', 'v1', 'alpha', '111122223333'].join('-');
const TOK_V2 = ['ts', 'op', 'v2', 'bravo', '444455556666'].join('-');
const TOK_V3 = ['ts', 'op', 'v3', 'charlie', '777788889999'].join('-');
const SESS_V1 = ['ts', 'hm', 'v1', 'delta', 'aaaabbbbcccc'].join('-');
const SESS_V2 = ['ts', 'hm', 'v2', 'echo', 'ddddeeeeffff'].join('-');
const SESS_V3 = ['ts', 'hm', 'v3', 'foxtrot', '1234abcd5678'].join('-');

function mintTestSessionCookieValue(rawSessionSecret, issuedAtMs, expiresAtMs, nonceHex = 'a'.repeat(32)) {
  const key = createHmac('sha256', 'threadscout-explicit-session-v1').update(rawSessionSecret, 'utf8').digest();
  const payload = `${issuedAtMs}.${expiresAtMs}.${nonceHex}`;
  const sig = createHmac('sha256', key).update(payload, 'utf8').digest('hex');
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(`${payload}.${sig}`)}`;
}

async function startTestServer(options = {}) {
  const server = createThreadScoutServer({ repoRoot, ...options });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  return {
    server,
    port,
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => {
      server.closeAllConnections?.();
      server.close(resolve);
    })
  };
}

test('Calibrated supply-chain & frozen .gitleaksignore governance checker (Slice Q, REQ-10)', async () => {
  const validPkg = JSON.stringify({ name: 'threadscout-ai', version: '0.0.0', private: true, engines: { node: '>=20' } });
  const validLock = JSON.stringify({
    name: 'threadscout-ai',
    version: '0.0.0',
    lockfileVersion: 3,
    requires: true,
    packages: { '': { name: 'threadscout-ai', version: '0.0.0', engines: { node: '>=20' } } }
  });

  // 1. Missing or corrupt lockfile -> FAIL
  assert.equal(evaluateSupplyChainGovernance({ packageJsonText: validPkg, packageLockText: '' }).ok, false);
  assert.equal(evaluateSupplyChainGovernance({ packageJsonText: validPkg, packageLockText: '{broken' }).ok, false);

  // 2. External runtime/dev dependencies or overrides in package.json -> FAIL
  const withDep = JSON.stringify({ name: 'threadscout-ai', version: '0.0.0', dependencies: { 'some-pkg': '1.0.0' } });
  const resDep = evaluateSupplyChainGovernance({ packageJsonText: withDep, packageLockText: validLock });
  assert.equal(resDep.ok, false);
  assert.ok(resDep.errors.some((e) => e.includes('dependencies')));

  // 3. Wrong lockfileVersion or injected non-root package in package-lock.json -> FAIL
  const wrongLockVer = JSON.stringify({ ...JSON.parse(validLock), lockfileVersion: 2 });
  assert.equal(evaluateSupplyChainGovernance({ packageJsonText: validPkg, packageLockText: wrongLockVer }).ok, false);

  const injectedPkgLock = JSON.stringify({
    ...JSON.parse(validLock),
    packages: {
      '': { name: 'threadscout-ai', version: '0.0.0' },
      'node_modules/sneaky-pkg': { version: '1.0.0' }
    }
  });
  const resInjected = evaluateSupplyChainGovernance({ packageJsonText: validPkg, packageLockText: injectedPkgLock });
  assert.equal(resInjected.ok, false);
  assert.ok(resInjected.errors.some((e) => e.includes('node_modules/sneaky-pkg')));

  const sneakyRootLockDep = JSON.stringify({
    ...JSON.parse(validLock),
    packages: { '': { name: 'threadscout-ai', version: '0.0.0', dependencies: { 'ghost-dep': '1.0.0' } } }
  });
  assert.equal(evaluateSupplyChainGovernance({ packageJsonText: validPkg, packageLockText: sneakyRootLockDep }).ok, false);

  // CI mandatory gitleaks guard (`NB-02`): fails closed when `requireGitleaks: true` and gitleaks is `NOT_MEASURED`
  assert.equal(
    evaluateFloorGuard({
      diffStatus: 'MEASURED',
      gitleaksResult: { status: 'NOT_MEASURED', detail: 'missing' },
      requireGitleaks: true
    }).ok,
    false
  );

  // 4. Net-new fingerprint or wildcard path in `.gitleaksignore` -> FAIL (Floor Guard blocks net-new secret suppressions)
  const netNewIgnore = [
    ...FROZEN_HISTORICAL_GITLEAKS_FINGERPRINTS,
    'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef:apps/web/server.mjs:generic-api-key:10'
  ].join('\n');
  const resIgnore = evaluateSupplyChainGovernance({
    packageJsonText: validPkg,
    packageLockText: validLock,
    gitleaksIgnoreText: netNewIgnore
  });
  assert.equal(resIgnore.ok, false);
  assert.ok(resIgnore.errors.some((e) => e.includes('.gitleaksignore')));

  // 5. Live repository check -> PASS
  const liveReport = await runRepositoryGovernanceCheck(repoRoot);
  assert.equal(liveReport.ok, true, `Expected live repo governance PASS, got: ${liveReport.errors.join(' | ')}`);
  assert.equal(liveReport.supplyChainCheck.ok, true);
});

test('Calibrated dual-key & bounded overlap window config validation (`[sessionTtlSeconds, 7d]` + S1 `0s` + real UTC calendar)', () => {
  assert.equal(MAX_ROTATION_OVERLAP_SECONDS, 604_800);
  assert.equal(parseStrictUtcIsoTimestamp('2026-02-31T00:00:00Z'), null, 'Impossible calendar date must fail closed');
  assert.equal(parseStrictUtcIsoTimestamp('2026-12-23T00:00:00+09:00'), null, 'Non-UTC offset must fail closed');
  assert.equal(typeof parseStrictUtcIsoTimestamp('2026-12-23T12:00:00.000Z'), 'number');

  const t0 = Date.parse('2026-12-22T09:00:00.000Z');

  // 1. Weak (< 16 chars) or duplicate `previous` secrets fail closed (`503 misconfigured_fail_closed`)
  assert.equal(
    resolveSurfaceAuthConfig({ surfaceMode: 'combined', operatorToken: TOK_V2, operatorTokenPrevious: 'short-prev' }).authPosture,
    'misconfigured_fail_closed'
  );
  assert.equal(
    resolveSurfaceAuthConfig({ surfaceMode: 'combined', operatorToken: TOK_V2, operatorTokenPrevious: TOK_V2 }).authPosture,
    'misconfigured_fail_closed'
  );
  assert.equal(
    resolveSurfaceAuthConfig({ surfaceMode: 'combined', operatorToken: TOK_V2, sessionSecretPrevious: SESS_V1 }).authPosture,
    'misconfigured_fail_closed',
    'sessionSecretPrevious without active explicit sessionSecret must fail closed'
  );
  assert.equal(
    resolveSurfaceAuthConfig({
      surfaceMode: 'combined',
      operatorToken: TOK_V2,
      sessionSecret: SESS_V2,
      sessionSecretPrevious: SESS_V2
    }).authPosture,
    'misconfigured_fail_closed'
  );
  assert.equal(
    resolveSurfaceAuthConfig({ surfaceMode: 'local_dev', bindHost: '127.0.0.1', operatorTokenPrevious: TOK_V1 }).authPosture,
    'misconfigured_fail_closed'
  );

  // 2. Overlap window outside `[sessionTtlSeconds, 604_800]` (when non-zero) or `> 7d` timestamp fails closed
  for (const badWin of [300, 3599, 604_801, -1, '12.5', 'forever']) {
    const cfg = resolveSurfaceAuthConfig({
      surfaceMode: 'combined',
      operatorToken: TOK_V2,
      operatorTokenPrevious: TOK_V1,
      sessionTtlSeconds: 3600,
      rotationWindowSeconds: badWin,
      evaluatedAtMs: t0
    });
    assert.equal(cfg.authPosture, 'misconfigured_fail_closed', `Expected fail-closed for bad window ${badWin}`);
  }

  assert.equal(
    resolveSurfaceAuthConfig({
      surfaceMode: 'combined',
      operatorToken: TOK_V2,
      operatorTokenPrevious: TOK_V1,
      rotationExpiresAt: '2026-12-30T09:00:01Z', // > 7 days from t0
      evaluatedAtMs: t0
    }).authPosture,
    'misconfigured_fail_closed'
  );

  assert.equal(
    resolveSurfaceAuthConfig({
      surfaceMode: 'combined',
      operatorToken: TOK_V2,
      operatorTokenPrevious: TOK_V1,
      rotationWindowSeconds: 86400,
      rotationExpiresAt: '2026-12-23T09:00:00Z',
      evaluatedAtMs: t0
    }).authPosture,
    'misconfigured_fail_closed',
    'Ambiguous simultaneous window + expiresAt without emergency override must fail closed'
  );

  // 3. Valid planned overlap & S1 `0s` immediate revocation expose zero secret values
  const planned = resolveSurfaceAuthConfig({
    surfaceMode: 'combined',
    operatorToken: TOK_V2,
    operatorTokenPrevious: TOK_V1,
    sessionSecret: SESS_V2,
    sessionSecretPrevious: SESS_V1,
    sessionTtlSeconds: 3600,
    rotationWindowSeconds: 86400,
    evaluatedAtMs: t0
  });
  assert.equal(planned.surfaceMode, SURFACE_MODES.COMBINED);
  assert.equal(planned.authPosture, 'token_and_session_enforced');
  assert.equal(planned.dualKeyConfigured, true);
  assert.equal(planned.rotationWindowSeconds, 86400);
  const serialized = JSON.stringify(planned);
  for (const secret of [TOK_V1, TOK_V2, SESS_V1, SESS_V2]) {
    assert.equal(serialized.includes(secret), false, 'Frozen auth config must never expose raw secrets');
  }

  const s1Zero = resolveSurfaceAuthConfig({
    surfaceMode: 'combined',
    operatorToken: TOK_V2,
    operatorTokenPrevious: TOK_V1,
    rotationWindowSeconds: 0,
    evaluatedAtMs: t0
  });
  assert.equal(s1Zero.authPosture, 'token_and_session_enforced');
  assert.equal(s1Zero.rotationWindowSeconds, 0);

  // 4. Strict fail-closed boolean parsing on `emergencyRevokePrevious` (`BF-01.3`)
  assert.deepEqual(parseStrictBooleanFlag('false'), { ok: true, value: false });
  assert.deepEqual(parseStrictBooleanFlag('0'), { ok: true, value: false });
  assert.deepEqual(parseStrictBooleanFlag('true'), { ok: true, value: true });
  assert.deepEqual(parseStrictBooleanFlag('yes'), { ok: false, value: false });
  assert.equal(
    resolveSurfaceAuthConfig({
      surfaceMode: 'combined',
      operatorToken: TOK_V2,
      operatorTokenPrevious: TOK_V1,
      emergencyRevokePrevious: 'false',
      rotationWindowSeconds: 86400,
      evaluatedAtMs: t0
    }).rotationWindowSeconds,
    86400,
    "String 'false' must NOT trigger emergency 0s revocation"
  );
  assert.equal(
    resolveSurfaceAuthConfig({
      surfaceMode: 'combined',
      operatorToken: TOK_V2,
      operatorTokenPrevious: TOK_V1,
      emergencyRevokePrevious: 'yes',
      evaluatedAtMs: t0
    }).authPosture,
    'misconfigured_fail_closed',
    "Typo 'yes' on THREADSCOUT_EMERGENCY_REVOKE_PREVIOUS must fail closed (503), never fail open"
  );
});

test('Zero-downtime dual-key HTTP E2E: active-only cookie issuance, overlap auto-retirement, non-lockout retired cookie clear, S1 0s hot-reload, and cumulative redaction', async (t) => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'ts-slice-q-e2e-'));
  let nowMs = Date.parse('2026-12-22T10:00:00.000Z');
  const srv = await startTestServer({
    dataDir: tempDir,
    surfaceMode: 'combined',
    operatorToken: TOK_V2,
    operatorTokenPrevious: TOK_V1,
    sessionSecret: SESS_V2,
    sessionSecretPrevious: SESS_V1,
    sessionTtlSeconds: 7200, // 2h cookie TTL
    rotationWindowSeconds: 7200, // 2h rotation overlap window `[t0, t0 + 2h]`
    clock: () => new Date(nowMs)
  });
  t.after(async () => {
    await srv.close();
    await rm(tempDir, { recursive: true, force: true });
  });

  // 1. During active overlap (`t0 + 1h`), BOTH active and previous Bearer tokens AND previous-key session cookie succeed (`200`)
  nowMs += 60 * 60 * 1000; // t0 + 1h
  const prevSignedCookie = mintTestSessionCookieValue(SESS_V1, nowMs, nowMs + 7200 * 1000); // expires at t0 + 3h

  for (const bearer of [TOK_V2, TOK_V1]) {
    const res = await fetch(`${srv.baseUrl}/api/today`, {
      headers: { authorization: `Bearer ${bearer}` }
    });
    assert.equal(res.status, 200, `Bearer should succeed during overlap window`);
  }

  const prevCookieDuringOverlap = await fetch(`${srv.baseUrl}/api/today`, {
    headers: { cookie: prevSignedCookie }
  });
  assert.equal(prevCookieDuringOverlap.status, 200, 'Pre-rotation session cookie must keep working during overlap window');

  // 2. Logging in during overlap (even with `TOK_V1`) signs new cookie strictly with `active_key` (`SESS_V2`) ONLY
  const loginRes = await fetch(`${srv.baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: srv.baseUrl,
      'x-threadscout-csrf': '1'
    },
    body: JSON.stringify({ token: TOK_V1 })
  });
  assert.equal(loginRes.status, 200);
  const activeIssuedCookie = (loginRes.headers.get('set-cookie') ?? '').split(';')[0];
  assert.match(activeIssuedCookie, /^ts_operator_session=/);

  // 3. Advance past rotation window (`t0 + 2h + 1s`): cookie `expiresAt` (`t0 + 3h`) is NOT expired, ONLY rotation window elapsed!
  nowMs += 60 * 60 * 1000 + 1000; // t0 + 2h + 1s

  const retiredBearerRes = await fetch(`${srv.baseUrl}/api/today`, {
    headers: { authorization: `Bearer ${TOK_V1}` }
  });
  assert.equal(retiredBearerRes.status, 401, 'Previous Bearer token must auto-retire once overlap window elapses');

  const activeCookieAfterExpiry = await fetch(`${srv.baseUrl}/api/today`, {
    headers: { cookie: activeIssuedCookie }
  });
  assert.equal(activeCookieAfterExpiry.status, 200, 'Cookie issued during overlap must remain valid because it was signed with active_key');

  // 4. Sending the retired `SESS_V1` cookie 6 times (> 5 brute-force threshold) clears cookie (`Max-Age=0`) on `/api/auth/session` & `/api/today` WITHOUT locking out the operator IP!
  const sessionClearRes = await fetch(`${srv.baseUrl}/api/auth/session`, {
    headers: { cookie: prevSignedCookie }
  });
  assert.equal(sessionClearRes.status, 200);
  assert.match(sessionClearRes.headers.get('set-cookie') ?? '', /Max-Age=0/, 'GET /api/auth/session must clear retired session cookie');
  for (let i = 0; i < 6; i += 1) {
    const retiredRes = await fetch(`${srv.baseUrl}/api/today`, {
      headers: { cookie: prevSignedCookie }
    });
    assert.equal(retiredRes.status, 401);
    assert.match(retiredRes.headers.get('set-cookie') ?? '', /Max-Age=0/);
  }
  const immediateLoginAfterRetiredCookie = await fetch(`${srv.baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: srv.baseUrl,
      'x-threadscout-csrf': '1'
    },
    body: JSON.stringify({ token: TOK_V2 })
  });
  assert.equal(immediateLoginAfterRetiredCookie.status, 200, 'Retired cookie rejection must NOT lock out legitimate operator IP');

  // 5. Fail-closed hot reload & S1 `0s` emergency revocation (`server.rotateOperatorSecrets`, `BF-01`, `NB-01`)
  assert.throws(
    () => srv.server.rotateOperatorSecrets({ operatorToken: 'showcase' }),
    (err) => err?.code === 'invalid_secret_rotation_config',
    'Invalid hot-reload config must fail closed without mutating active secrets or poisoning read models'
  );
  // Active `TOK_V2` still works AND `/api/today` read model is NOT poisoned by rejected 8-char `'showcase'` string (`NB-01`)
  const stillV2 = await fetch(`${srv.baseUrl}/api/today`, { headers: { authorization: `Bearer ${TOK_V2}` } });
  assert.equal(stillV2.status, 200);

  // S1 `0s` revocation with unchanged explicit `sessionSecret` (`SESS_V2`) MUST fail closed (`BF-01.2`)
  assert.throws(
    () => srv.server.rotateOperatorSecrets({
      operatorToken: TOK_V3,
      operatorTokenPrevious: TOK_V2,
      emergencyRevokePrevious: true
    }),
    (err) => err?.code === 'invalid_secret_rotation_config',
    'S1 0s token revocation with unchanged explicit sessionSecret must fail closed so stolen cookies cannot survive'
  );

  // S1 `0s` compromise revocation: rotate to `TOK_V3` / `SESS_V3` with `emergencyRevokePrevious: true`
  srv.server.rotateOperatorSecrets({
    operatorToken: TOK_V3,
    operatorTokenPrevious: TOK_V2,
    sessionSecret: SESS_V3,
    sessionSecretPrevious: SESS_V2,
    emergencyRevokePrevious: true
  });

  const s1RevokedBearer = await fetch(`${srv.baseUrl}/api/today`, { headers: { authorization: `Bearer ${TOK_V2}` } });
  assert.equal(s1RevokedBearer.status, 401, 'S1 emergency revocation must invalidate leaked V2 Bearer token in 0s');

  const s1RevokedCookie = await fetch(`${srv.baseUrl}/api/today`, { headers: { cookie: activeIssuedCookie } });
  assert.equal(s1RevokedCookie.status, 401, 'S1 emergency revocation must invalidate leaked V2 session cookie in 0s');

  const v3BearerOk = await fetch(`${srv.baseUrl}/api/today`, { headers: { authorization: `Bearer ${TOK_V3}` } });
  assert.equal(v3BearerOk.status, 200, 'New V3 active token must work immediately with zero server restart');

  // 6. Cumulative secret redaction across logs, read models, preflight, and subprocess env (`AT-20`, `REQ-12`)
  for (const leakedVal of [TOK_V1, TOK_V2, TOK_V3, SESS_V1, SESS_V2, SESS_V3]) {
    await fetch(`${srv.baseUrl}/showcase?probe=${encodeURIComponent(leakedVal)}`);
  }
  const logsJson = JSON.stringify(srv.server.getRecentStructuredLogs());
  for (const secretVal of [TOK_V1, TOK_V2, TOK_V3, SESS_V1, SESS_V2, SESS_V3]) {
    assert.equal(logsJson.includes(secretVal), false, `Structured logs must cumulatively redact current & retired secret`);
  }

  for (const forbiddenName of ['THREADSCOUT_OPERATOR_TOKEN_PREVIOUS', 'THREADSCOUT_SESSION_SECRET_PREVIOUS']) {
    assert.equal(assertPublicReadModelSafe({ leak: forbiddenName }).ok, false);
  }
  assert.equal(
    assertPublicReadModelSafe(
      { leak: TOK_V1 },
      { env: { THREADSCOUT_OPERATOR_TOKEN_PREVIOUS: TOK_V1 } }
    ).ok,
    false
  );

  const scrubbed = scrubSubprocessEnv({
    PATH: '/usr/bin',
    THREADSCOUT_OPERATOR_TOKEN_PREVIOUS: TOK_V1,
    THREADSCOUT_SESSION_SECRET_PREVIOUS: SESS_V1,
    THREADSCOUT_SECRET_ROTATION_WINDOW_SECONDS: '86400'
  });
  assert.equal('THREADSCOUT_OPERATOR_TOKEN_PREVIOUS' in scrubbed, false);
  assert.equal('THREADSCOUT_SESSION_SECRET_PREVIOUS' in scrubbed, false);
  assert.equal('THREADSCOUT_SECRET_ROTATION_WINDOW_SECONDS' in scrubbed, false);

  const preflightSummary = toPublicWebPreflightSummary(buildLiveActivationPreflightReport({ environment: {} }));
  assert.equal(JSON.stringify(preflightSummary).includes('THREADSCOUT_OPERATOR_TOKEN_PREVIOUS'), false);

  // 7. Forged/tampered cookies (invalid under BOTH active & previous keys) MUST still enforce IP brute-force lockout (`429`)
  const forgedCookie = `${SESSION_COOKIE_NAME}=${encodeURIComponent(`${nowMs}.${nowMs + 3600_000}.${'b'.repeat(32)}.${'f'.repeat(64)}`)}`;
  for (let i = 0; i < 5; i += 1) {
    const forgedRes = await fetch(`${srv.baseUrl}/api/today`, { headers: { cookie: forgedCookie } });
    assert.equal(forgedRes.status, 401);
  }
  const lockedOutRes = await fetch(`${srv.baseUrl}/api/today`, { headers: { cookie: forgedCookie } });
  assert.equal(lockedOutRes.status, 429, 'Genuinely forged cookies must still trigger 429 auth_rate_limited');
});

test('Stateless UTC rotationExpiresAt cutover & post-expiry container restart keep active_key live without 503 self-DoS', async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'ts-slice-q-exp-'));
  let nowMs = Date.parse('2026-12-22T12:00:00.000Z');
  const cutoffIso = '2026-12-23T12:00:00.000Z';

  // Boot 1: before `rotationExpiresAt` (`t0`), both active & previous tokens work
  const srv1 = await startTestServer({
    dataDir: tempDir,
    surfaceMode: 'combined',
    operatorToken: TOK_V2,
    operatorTokenPrevious: TOK_V1,
    rotationExpiresAt: cutoffIso,
    clock: () => new Date(nowMs)
  });
  try {
    const rPrev = await fetch(`${srv1.baseUrl}/api/today`, { headers: { authorization: `Bearer ${TOK_V1}` } });
    assert.equal(rPrev.status, 200);
  } finally {
    await srv1.close();
  }

  // Boot 2: container restarts AFTER `rotationExpiresAt` (`2026-12-24T00:00:00Z`) before operator pruned `*_PREVIOUS` from env
  nowMs = Date.parse('2026-12-24T00:00:00.000Z');
  const srv2 = await startTestServer({
    dataDir: tempDir,
    surfaceMode: 'combined',
    operatorToken: TOK_V2,
    operatorTokenPrevious: TOK_V1,
    rotationExpiresAt: cutoffIso,
    clock: () => new Date(nowMs)
  });
  try {
    const readyRes = await fetch(`${srv2.baseUrl}/readyz`);
    assert.equal(readyRes.status, 200, 'Post-expiry container restart must stay 200 ready on active_key');
    const retiredPrev = await fetch(`${srv2.baseUrl}/api/today`, { headers: { authorization: `Bearer ${TOK_V1}` } });
    assert.equal(retiredPrev.status, 401, 'Expired previous token must remain retired across container restart');
    const activeOk = await fetch(`${srv2.baseUrl}/api/today`, { headers: { authorization: `Bearer ${TOK_V2}` } });
    assert.equal(activeOk.status, 200);
  } finally {
    await srv2.close();
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('BF-01 & BF-02 regressions: ephemeral-session 0s S1 cookie invalidation (`WINDOW=0` & empty `*_PREVIOUS`) and hot-reload rejection on `misconfigured_fail_closed` / `public_showcase`', async () => {
  const ephDir = await mkdtemp(path.join(os.tmpdir(), 'ts-slice-q-eph-'));
  const misDir = await mkdtemp(path.join(os.tmpdir(), 'ts-slice-q-mis-'));
  const pubDir = await mkdtemp(path.join(os.tmpdir(), 'ts-slice-q-pub-'));

  // A. Ephemeral `sessionSecret: ''` mode: attacker mints session cookie from `TOK_V1`, then operator executes S1 `0s` cutover
  // both via `{ operatorToken: TOK_V2, operatorTokenPrevious: TOK_V1, rotationWindowSeconds: 0 }` AND via `{ operatorToken: TOK_V3 }` (empty `*_PREVIOUS`)
  const ephSrv = await startTestServer({
    dataDir: ephDir,
    surfaceMode: 'combined',
    operatorToken: TOK_V1,
    sessionSecret: ''
  });
  try {
    const login1 = await fetch(`${ephSrv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ephSrv.baseUrl, 'x-threadscout-csrf': '1' },
      body: JSON.stringify({ token: TOK_V1 })
    });
    assert.equal(login1.status, 200);
    const stolenCookie1 = (login1.headers.get('set-cookie') ?? '').split(';')[0];

    // S1 path 1: `rotationWindowSeconds: 0` without `emergencyRevokePrevious`
    ephSrv.server.rotateOperatorSecrets({
      operatorToken: TOK_V2,
      operatorTokenPrevious: TOK_V1,
      rotationWindowSeconds: 0
    });
    const checkStolen1 = await fetch(`${ephSrv.baseUrl}/api/today`, { headers: { cookie: stolenCookie1 } });
    assert.equal(checkStolen1.status, 401, 'Ephemeral session cookie must be invalidated in 0s under rotationWindowSeconds: 0');

    // Mint cookie under V2, then execute S1 path 2: single-key cutover omitting `operatorTokenPrevious`
    const login2 = await fetch(`${ephSrv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ephSrv.baseUrl, 'x-threadscout-csrf': '1' },
      body: JSON.stringify({ token: TOK_V2 })
    });
    assert.equal(login2.status, 200);
    const stolenCookie2 = (login2.headers.get('set-cookie') ?? '').split(';')[0];

    ephSrv.server.rotateOperatorSecrets({ operatorToken: TOK_V3 });
    const checkStolen2 = await fetch(`${ephSrv.baseUrl}/api/today`, { headers: { cookie: stolenCookie2 } });
    assert.equal(checkStolen2.status, 401, 'Ephemeral session cookie must be invalidated in 0s under empty *_PREVIOUS cutover');
  } finally {
    await ephSrv.close();
    await rm(ephDir, { recursive: true, force: true });
  }

  // B. `BF-02`: `misconfigured_fail_closed` boot instance (where `orchestrator` is null) MUST reject `rotateOperatorSecrets` and stay `503` on `/readyz`
  const misSrv = await startTestServer({
    dataDir: misDir,
    surfaceMode: 'combined',
    operatorToken: 'short-boot',
    storageMode: 'json'
  });
  try {
    assert.equal((await fetch(`${misSrv.baseUrl}/readyz`)).status, 503);
    assert.throws(
      () => misSrv.server.rotateOperatorSecrets({ operatorToken: TOK_V1 }),
      (err) => err?.code === 'invalid_secret_rotation_config',
      'misconfigured_fail_closed server must reject in-process secret hot-reload (requires clean restart so store/orchestrator initialize)'
    );
    assert.equal((await fetch(`${misSrv.baseUrl}/readyz`)).status, 503, '/readyz must remain 503 fail-closed');
  } finally {
    await misSrv.close();
    await rm(misDir, { recursive: true, force: true });
  }

  // C. `BF-02`: `public_showcase` server MUST reject `rotateOperatorSecrets`
  const pubSrv = await startTestServer({
    dataDir: pubDir,
    surfaceMode: 'public_showcase'
  });
  try {
    assert.throws(
      () => pubSrv.server.rotateOperatorSecrets({ operatorToken: TOK_V1 }),
      (err) => err?.code === 'invalid_secret_rotation_config'
    );
  } finally {
    await pubSrv.close();
    await rm(pubDir, { recursive: true, force: true });
  }
});
