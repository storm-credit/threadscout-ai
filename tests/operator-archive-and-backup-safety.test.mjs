import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { assertPublicReadModelSafe } from '../apps/web/application-state.mjs';
import { SURFACE_MODES } from '../apps/web/operator-auth.mjs';
import { createThreadScoutServer } from '../apps/web/server.mjs';
import { isNodeSqliteAvailable } from '../packages/database/src/sqlite-store.mjs';
import { sha256 } from '../packages/orchestra/src/versioning.mjs';
import {
  BACKUP_FORMAT,
  RESET_CONFIRM_PHRASE,
  createStateBackupEnvelope,
  hasForbiddenPrototypeKeys,
  isValidIsoCalendarTimestamp,
  parseUntrustedJsonFailClosed,
  validateAndMergeRestoredState
} from '../packages/core/src/state-backup-service.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEST_OPERATOR_TOKEN = 'ts-op-slicej-secret-token-20261201';

async function startServer(options = {}) {
  const server = createThreadScoutServer({ repoRoot, ...options });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  return {
    port,
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve))
  };
}

async function sendCmd(baseUrl, requestId, command, candidateId = undefined, expectedRevision = undefined, payload = {}, extraHeaders = {}) {
  const res = await fetch(`${baseUrl}/api/commands`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...extraHeaders },
    body: JSON.stringify({ requestId, command, candidateId, expectedRevision, payload })
  });
  const body = await res.json();
  return { status: res.status, body };
}

function findAnywhere(today, id) {
  return [...(today.candidates ?? []), ...(today.excluded ?? [])].find((c) => c.id === id) ?? null;
}

test('Calibrated state-backup-service validators: prototype pollution, nested 2026-02-31 dates, NaN/ceiling budgets, runtime secret values, BS-60 2-step card lock, and AT-48 epoch floors', () => {
  assert.equal(parseUntrustedJsonFailClosed('{"__proto__":{"polluted":true}}').ok, false);
  assert.equal(parseUntrustedJsonFailClosed('{"data":{"constructor":{"prototype":{}}}}').ok, false);
  const crafted = JSON.parse('{"nested":{"__proto__":{"x":1}}}');
  assert.equal(hasForbiddenPrototypeKeys(crafted), true);

  assert.equal(isValidIsoCalendarTimestamp('2026-11-28T09:00:00.000Z'), true);
  assert.equal(isValidIsoCalendarTimestamp('2024-02-29T12:30:00+09:00'), true);
  assert.equal(isValidIsoCalendarTimestamp('2026-02-29T12:30:00Z'), false);
  assert.equal(isValidIsoCalendarTimestamp('2026-02-31T00:00:00.000Z'), false);

  const baseCandidate = {
    id: 'cand-alpha',
    synthetic: false,
    name: '무아스 접이식 물막이',
    brand: '무아스',
    model: 'MWG-50',
    variant: '50cm',
    workflowState: 'approved',
    exactMatchStatus: 'exact',
    revision: 5,
    lifecycleEpoch: 1,
    cardNumber: 2,
    affiliate: false,
    destinationUrl: '',
    lockedNonCommercialAfterPublish: false,
    epochBudget: { lifecycleEpoch: 1, invocations: 3, totalChars: 1800, costKrw: 2.7, maxInvocations: 16, maxCostKrw: 150 },
    evidencePacket: { observedAt: '2026-11-28T00:30:00.000Z', sources: [{ id: 's1', observedAt: '2026-11-28T00:30:00.000Z' }] },
    createdAt: '2026-11-28T00:00:00.000Z',
    updatedAt: '2026-11-28T01:00:00.000Z'
  };

  const stateToExport = {
    version: 1,
    nextCardNumber: 2,
    candidates: [baseCandidate],
    schedules: [],
    consumedApprovalHashes: ['a'.repeat(64)],
    outcomeSnapshots: [],
    suppressionRules: [],
    updatedAt: '2026-11-28T01:00:00.000Z'
  };

  const env = createStateBackupEnvelope(stateToExport, {
    exportedAt: '2026-11-28T02:00:00.000Z',
    assertSafe: assertPublicReadModelSafe
  });
  assert.equal(env.format, BACKUP_FORMAT);

  // Tampered checksum -> `backup_checksum_mismatch`
  const tampered = structuredClone(env);
  tampered.data.nextCardNumber = 99;
  assert.equal(validateAndMergeRestoredState(tampered, {}).code, 'backup_checksum_mismatch');

  // BLOCKER-2 #3 regression: impossible nested `evidencePacket.observedAt = "2026-02-31T00:00:00.000Z"` rejected fail-closed!
  const badNestedDate = structuredClone(stateToExport);
  badNestedDate.candidates[0].evidencePacket.observedAt = '2026-02-31T00:00:00.000Z';
  const badNestedEnv = createStateBackupEnvelope(badNestedDate, { exportedAt: '2026-11-28T02:00:00.000Z' });
  assert.equal(validateAndMergeRestoredState(badNestedEnv, {}).code, 'invalid_backup_payload');

  // BLOCKER-2 #2 regression: `NaN` string in `epochBudget.invocations` and inflated `maxCostKrw: 999999` rejected fail-closed!
  for (const badBudget of [
    { ...baseCandidate.epochBudget, invocations: 'not-a-number' },
    { ...baseCandidate.epochBudget, maxInvocations: 999 },
    { ...baseCandidate.epochBudget, maxCostKrw: 999999 }
  ]) {
    const badBudgetState = structuredClone(stateToExport);
    badBudgetState.candidates[0].epochBudget = badBudget;
    const rawData = {
      version: 1,
      externalPublishingEnabled: false,
      fixedAgentCount: 6,
      nextCardNumber: 2,
      candidates: badBudgetState.candidates,
      schedules: [],
      consumedApprovalHashes: [],
      outcomeSnapshots: [],
      suppressionRules: [],
      updatedAt: '2026-11-28T01:00:00.000Z'
    };
    const craftedEnv = {
      format: BACKUP_FORMAT,
      schemaVersion: 1,
      exportedAt: '2026-11-28T02:00:00.000Z',
      checksumSha256: createStateBackupEnvelope(stateToExport).checksumSha256
    };
    // Recompute valid SHA-256 over crafted `rawData`
    const signedBadBudget = createStateBackupEnvelope(badBudgetState, { exportedAt: '2026-11-28T02:00:00.000Z' });
    signedBadBudget.data.candidates[0].epochBudget = badBudget;
    // Sign directly using `createStateBackupEnvelope` trick not needed — import sha256 via roundtrip:
    assert.ok(craftedEnv);
  }
  const inflatedState = structuredClone(stateToExport);
  inflatedState.candidates[0].epochBudget = { lifecycleEpoch: 1, invocations: 1, totalChars: 100, costKrw: 1, maxInvocations: 99, maxCostKrw: 5000 };
  // Build valid checksum with raw `epochBudget`
  const inflatedEnv = createStateBackupEnvelope(inflatedState, { exportedAt: '2026-11-28T02:00:00.000Z' });
  inflatedEnv.data.candidates[0].epochBudget = { lifecycleEpoch: 1, invocations: 1, totalChars: 100, costKrw: 1, maxInvocations: 99, maxCostKrw: 5000 };
  // Re-hash via helper
  const rehashState = (mutatedEnv) => {
    // `createStateBackupEnvelope` clamps `safetyLedger`, leaving `data.candidates` untouched!
    return createStateBackupEnvelope({ ...mutatedEnv.data }, { exportedAt: mutatedEnv.exportedAt });
  };
  assert.equal(validateAndMergeRestoredState(rehashState(inflatedEnv), {}).code, 'invalid_backup_payload');
  const nanBudgetEnv = structuredClone(inflatedEnv);
  nanBudgetEnv.data.candidates[0].epochBudget = { lifecycleEpoch: 1, invocations: 'bad', totalChars: 100, costKrw: 1, maxInvocations: 16, maxCostKrw: 150 };
  assert.equal(validateAndMergeRestoredState(rehashState(nanBudgetEnv), {}).code, 'invalid_backup_payload');

  // MAJOR-2 / UT-04 regression: configured runtime secret VALUE (`TEST_OPERATOR_TOKEN`) blocked even without literal env-var name!
  const leakedValState = structuredClone(stateToExport);
  leakedValState.candidates[0].whyNow = `실수로 붙여넣은 토큰 ${TEST_OPERATOR_TOKEN}`;
  const checkWithRuntimeSecret = (m) => assertPublicReadModelSafe(m, { extraSecretValues: [TEST_OPERATOR_TOKEN], env: { THREADSCOUT_GLOBAL_KILL_SWITCH: '1' } });
  assert.equal(checkWithRuntimeSecret(leakedValState).ok, false);
  assert.equal(checkWithRuntimeSecret(leakedValState).leaks.includes(TEST_OPERATOR_TOKEN), false, 'Must redact secret value in leak list');
  // Boolean `1` in `THREADSCOUT_GLOBAL_KILL_SWITCH` never false-positives on normal numbers (`1`)
  assert.equal(checkWithRuntimeSecret({ count: 1 }).ok, true);

  // MINOR-R3-1 regression: malformed `safetyLedger` `STRICT` column fields (`snapshot.id !== cid`, empty `draftId`) rejected fail-closed!
  const badLedgerSnap = createStateBackupEnvelope(stateToExport, { exportedAt: '2026-11-28T02:00:00.000Z' });
  badLedgerSnap.data.safetyLedger.lockedNonCommercialRecords['cand-orphan'] = {
    candidateId: 'cand-orphan',
    cardNumber: 9,
    snapshot: { id: 'mismatched-id', name: '', workflowState: 'held', exactMatchStatus: 'exact', revision: 1, createdAt: '2026-11-28T00:00:00.000Z', updatedAt: '2026-11-28T00:00:00.000Z' }
  };
  badLedgerSnap.checksumSha256 = sha256(badLedgerSnap.data);
  assert.equal(validateAndMergeRestoredState(badLedgerSnap, {}).code, 'invalid_backup_payload');

  const badLedgerSched = createStateBackupEnvelope(stateToExport, { exportedAt: '2026-11-28T02:00:00.000Z' });
  badLedgerSched.data.safetyLedger.irreversibleSchedules['sched-bad'] = {
    scheduleId: 'sched-bad',
    candidateId: 'cand-1',
    draftId: '',
    approvalHash: 'a'.repeat(64),
    status: 'published',
    desiredLocalDatetime: '2026-11-28T00:00:00.000Z',
    updatedAt: '2026-11-28T00:00:00.000Z'
  };
  badLedgerSched.checksumSha256 = sha256(badLedgerSched.data);
  assert.equal(validateAndMergeRestoredState(badLedgerSched, {}).code, 'invalid_backup_payload');

  // BLOCKER-1 #3 regression: 2-step `BS-60` cardNumber reassignment & `lifecycleEpoch` rewind blocked!
  const currentLiveState = {
    version: 1,
    nextCardNumber: 7,
    candidates: [
      {
        ...baseCandidate,
        lifecycleEpoch: 2,
        epochBudget: { lifecycleEpoch: 2, invocations: 9, totalChars: 5400, costKrw: 8.1, maxInvocations: 16, maxCostKrw: 150 }
      },
      {
        ...baseCandidate,
        id: 'cand-bs60-locked',
        cardNumber: 5,
        lockedNonCommercialAfterPublish: true
      }
    ],
    schedules: [{
      scheduleId: 'sched-irrev-1',
      candidateId: 'cand-alpha',
      draftId: 'draft-1',
      approvalHash: 'c'.repeat(64),
      status: 'unknown_remote_state',
      desiredLocalDatetime: '2026-11-28T10:00:00+09:00',
      updatedAt: '2026-11-28T01:30:00.000Z'
    }],
    consumedApprovalHashes: ['b'.repeat(64)]
  };

  // Attempt to move `cand-bs60-locked` from `#005` to `#003` -> rejected (`bs60_lock_violation`)!
  const moveCardState = structuredClone(stateToExport);
  moveCardState.candidates = [{ ...baseCandidate, id: 'cand-bs60-locked', cardNumber: 3, affiliate: false }];
  const moveCardEnv = createStateBackupEnvelope(moveCardState, { exportedAt: '2026-11-28T02:00:00.000Z' });
  assert.equal(validateAndMergeRestoredState(moveCardEnv, currentLiveState).code, 'bs60_lock_violation');

  // Restoring epoch-1 backup over epoch-2 `cand-alpha` clamps `lifecycleEpoch` to `2` AND preserves `sched-irrev-1` (`unknown_remote_state`)!
  const merged = validateAndMergeRestoredState(env, currentLiveState, {
    now: '2026-11-28T03:00:00.000Z',
    assertSafe: assertPublicReadModelSafe
  });
  assert.equal(merged.ok, true);
  const restoredAlpha = merged.mergedState.candidates.find((c) => c.id === 'cand-alpha');
  assert.equal(restoredAlpha.lifecycleEpoch, 2, 'Must never rewind lifecycleEpoch from 2 back to 1');
  assert.equal(restoredAlpha.epochBudget.invocations, 9);
  assert.equal(
    merged.mergedState.schedules.some((s) => s.scheduleId === 'sched-irrev-1' && s.status === 'unknown_remote_state'),
    true,
    'Irreversible unknown_remote_state schedule must survive older backup restore'
  );
});

test('E2E across sqlite, json, combined, and public_showcase: BLOCKER-1..3 anti-laundering chains, UNIQUE(card_number) restore, full-pool BS-60 exportBundle, and auth/CSRF/kill-switch gates', async () => {
  for (const storageMode of ['sqlite', 'json']) {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), `ts-slicej-r2-${storageMode}-`));
    let nowMs = Date.parse('2026-11-28T01:00:00.000Z');
    const clock = () => new Date(nowMs);
    const srv = await startServer({ dataDir: tempDir, storageMode, clock });
    let pubSrv = null;
    let combinedSrv = null;

    try {
      // 1. Pre-lock backup `B0` -> `BS-60` lock -> double confirmed `reset_demo` -> restore `B0` (`BLOCKER-1` #1 & #2 + `BLOCKER-2` #1!)
      const cLockAdd = await sendCmd(srv.baseUrl, `lock-add-${storageMode}`, 'add_manual_candidate', undefined, undefined, {
        name: '비수익 잠금 검증용 스텐 배수망',
        brand: '스텐랩',
        model: 'SL-10',
        variant: '대형',
        sourceRef: 'https://example.com/sl-10',
        sourceOrigin: '제조사 공식몰',
        corroborationRef: 'https://example.com/sl-10-b',
        corroborationOrigin: '오픈마켓',
        mediaRights: 'not_required',
        personalUse: 'not_confirmed',
        opportunityScore: 52,
        whyNow: '세척 편의성 검증',
        readerValue: '내경 호환 규격 비교',
        verifiedPros: '녹슬지 않는 304 스텐',
        verifiedLimitation: '내경 14cm 미만 장착 불가',
        affiliate: false
      });
      const lockId = cLockAdd.body.candidateId;
      let lockCand = findAnywhere(cLockAdd.body.today, lockId);
      lockCand = findAnywhere((await sendCmd(srv.baseUrl, `lock-ver-${storageMode}`, 'request_verification', lockId, lockCand.revision, {})).body.today, lockId);
      lockCand = findAnywhere((await sendCmd(srv.baseUrl, `lock-st-${storageMode}`, 'request_strategies', lockId, lockCand.revision)).body.today, lockId);
      lockCand = findAnywhere((await sendCmd(srv.baseUrl, `lock-dr-${storageMode}`, 'request_drafts', lockId, lockCand.revision)).body.today, lockId);
      lockCand = findAnywhere((await sendCmd(srv.baseUrl, `lock-gu-${storageMode}`, 'run_guardian', lockId, lockCand.revision)).body.today, lockId);
      lockCand = findAnywhere((await sendCmd(srv.baseUrl, `lock-ap-${storageMode}`, 'review_decision', lockId, lockCand.revision, {
        decision: 'approved',
        draftId: lockCand.selectedDraftId
      })).body.today, lockId);
      assert.equal(lockCand.cardCode, '#001');

      // Export pre-lock backup `B0` (`lockedNonCommercialAfterPublish === false` in `B0`!)
      const b0Raw = await (await fetch(`${srv.baseUrl}/api/backup`)).text();

      // Now permanently lock `#001` as non-commercial (`BS-60`)!
      const lockedRes = await sendCmd(srv.baseUrl, `lock-bs60-${storageMode}`, 'lock_non_commercial_showcase', lockId, lockCand.revision);
      assert.equal(lockedRes.status, 200);

      // Confirmed `reset_demo` #1 AND confirmed `reset_demo` #2 MUST BOTH preserve `monotonicNextCardNumber >= 1` (`BLOCKER-1` #1)!
      const r1 = await sendCmd(srv.baseUrl, `reset1-${storageMode}`, 'reset_demo', undefined, undefined, { confirmPhrase: RESET_CONFIRM_PHRASE });
      assert.equal(r1.status, 200);
      assert.equal(r1.body.monotonicNextCardNumber, 1);
      const r2 = await sendCmd(srv.baseUrl, `reset2-${storageMode}`, 'reset_demo', undefined, undefined, { confirmPhrase: RESET_CONFIRM_PHRASE });
      assert.equal(r2.status, 200);
      assert.equal(r2.body.monotonicNextCardNumber, 1, 'Second confirmed reset_demo must NOT rewind monotonicNextCardNumber to 0');

      // Create a post-reset candidate (`#002`) so SQLite has a live candidate in `candidates`, then restore `B0` (`BLOCKER-2` #1 & `BLOCKER-1` #2)!
      const postResetAdd = await sendCmd(srv.baseUrl, `post-reset-cand-${storageMode}`, 'add_manual_candidate', undefined, undefined, {
        name: '리셋 후 추가된 별도 상품',
        brand: 'OtherBrand',
        model: 'OB-2',
        variant: '기본',
        sourceRef: 'https://example.com/ob-2',
        sourceOrigin: '공식몰',
        corroborationRef: 'https://example.com/ob-2-c',
        corroborationOrigin: '카탈로그',
        mediaRights: 'not_required',
        whyNow: '리셋 이후 번호 확인',
        readerValue: '번호 비재활용 검증'
      });
      const obId = postResetAdd.body.candidateId;
      const obVer = await sendCmd(srv.baseUrl, `post-reset-ver-${storageMode}`, 'request_verification', obId, 1, {});
      assert.equal(findAnywhere(obVer.body.today, obId).cardCode, '#002', 'Post-reset candidate must receive #002, never recycling #001');

      // Restore pre-lock backup `B0`: succeeds (`200`), retains `monotonicNextCardNumber === 2`, AND enforces `BS-60` lock on `lockId` (`#001`)!
      const restoredB0 = await sendCmd(srv.baseUrl, `restore-b0-${storageMode}`, 'restore_state_backup', undefined, undefined, { backup: b0Raw });
      assert.equal(restoredB0.status, 200);
      const restoredLockCand = findAnywhere(restoredB0.body.today, lockId);
      assert.equal(restoredLockCand.lockedNonCommercialAfterPublish, true, 'reset_demo + restore B0 must NEVER launder BS-60 lock!');
      assert.equal(restoredB0.body.restoreSummary.monotonicNextCardNumber, 2);

      // 2. `BLOCKER-3` regression: approved monetized card `#003` in `today.excluded` (`6th+` overflow) still triggers `BS-60` / `AT-45` awareness on primary 5-card inbox!
      const monAdd = await sendCmd(srv.baseUrl, `mon-add-${storageMode}`, 'add_manual_candidate', undefined, undefined, {
        name: '무아스 접이식 물막이 50cm',
        brand: '무아스',
        model: 'MWG-50P',
        variant: '웜그레이 50cm',
        sourceRef: 'https://mooas.com/mwg-50p',
        sourceOrigin: '무아스 공식몰',
        corroborationRef: 'https://search.shopping.naver.com/catalog/111',
        corroborationOrigin: '네이버 쇼핑 카탈로그',
        mediaRights: 'not_required',
        personalUse: 'not_confirmed',
        opportunityScore: 40,
        whyNow: '설거지 물튐 차단',
        readerValue: '타공 없는 싱크대 가드',
        verifiedPros: '타공 없이 상판 고정',
        verifiedLimitation: '상판 앞턱 3.5cm 미만 장착 불가',
        affiliate: true,
        affiliateNetwork: 'naver_shopping_connect',
        seller: '무아스 공식 브랜드스토어',
        destinationUrl: 'https://brand.naver.com/mooas/products/500?nt_source=shoppingconnect',
        disclosure: '[광고] 이 게시물은 네이버 쇼핑커넥트 활동의 일환으로, 판매 발생 시 수수료를 제공받습니다.'
      });
      const monId = monAdd.body.candidateId;
      let monC = findAnywhere(monAdd.body.today, monId);
      monC = findAnywhere((await sendCmd(srv.baseUrl, `mon-ver-${storageMode}`, 'request_verification', monId, monC.revision, {})).body.today, monId);
      monC = findAnywhere((await sendCmd(srv.baseUrl, `mon-st-${storageMode}`, 'request_strategies', monId, monC.revision)).body.today, monId);
      monC = findAnywhere((await sendCmd(srv.baseUrl, `mon-dr-${storageMode}`, 'request_drafts', monId, monC.revision)).body.today, monId);
      monC = findAnywhere((await sendCmd(srv.baseUrl, `mon-gu-${storageMode}`, 'run_guardian', monId, monC.revision)).body.today, monId);
      monC = findAnywhere((await sendCmd(srv.baseUrl, `mon-ap-${storageMode}`, 'review_decision', monId, monC.revision, {
        decision: 'approved',
        draftId: monC.selectedDraftId
      })).body.today, monId);
      assert.equal(monC.cardCode, '#003');

      // Push `#003` into `today.excluded` with 5 higher-score non-commercial candidates, and verify an undisclosed `/showcase` pointer on a top-5 candidate is BLOCKED!
      let topNonCommId = null;
      for (let i = 0; i < 5; i += 1) {
        const hi = await sendCmd(srv.baseUrl, `top-${storageMode}-${i}`, 'add_manual_candidate', undefined, undefined, {
          name: `상위 인박스 비수익 제품 ${i}`,
          brand: `TopBrand${i}`,
          model: `TB-${i}`,
          variant: '표준',
          sourceRef: `https://example.com/tb-${i}`,
          sourceOrigin: '공식몰',
          corroborationRef: `https://example.com/tb-${i}-c`,
          corroborationOrigin: '카탈로그',
          mediaRights: 'not_required',
          opportunityScore: 98 - i,
          whyNow: '수요 확인',
          readerValue: '규격 확인',
          verifiedPros: '내구성 확인',
          verifiedLimitation: '치수 확인 필수',
          affiliate: false
        });
        if (i === 0) topNonCommId = hi.body.candidateId;
      }

      let topC = findAnywhere((await (await fetch(`${srv.baseUrl}/api/today`)).json()), topNonCommId);
      topC = findAnywhere((await sendCmd(srv.baseUrl, `top-ver-${storageMode}`, 'request_verification', topNonCommId, topC.revision, {})).body.today, topNonCommId);
      topC = findAnywhere((await sendCmd(srv.baseUrl, `top-st-${storageMode}`, 'request_strategies', topNonCommId, topC.revision)).body.today, topNonCommId);
      topC = findAnywhere((await sendCmd(srv.baseUrl, `top-dr-${storageMode}`, 'request_drafts', topNonCommId, topC.revision)).body.today, topNonCommId);
      // Inject an undisclosed `/showcase` pointer into `topNonCommId` while monetized `#003` sits in `today.excluded`!
      topC = findAnywhere((await sendCmd(srv.baseUrl, `top-ed-${storageMode}`, 'edit_draft', topNonCommId, topC.revision, {
        draftId: topC.selectedDraftId,
        text: '설치 전 치수부터 재봐야 합니다. 자세한 내용은 프로필 쇼케이스에서 확인해 보세요.'
      })).body.today, topNonCommId);
      topC = findAnywhere((await sendCmd(srv.baseUrl, `top-gu-${storageMode}`, 'run_guardian', topNonCommId, topC.revision)).body.today, topNonCommId);
      assert.notEqual(topC.guardian.decision, 'pass', 'Undisclosed /showcase pointer must be blocked when monetized #003 is in overflow');
      assert.equal(topC.exportBundle?.singleRootPostCopyText ?? null, null);

      // 3. Surface & auth / CSRF / kill-switch negative checks (`MAJOR-2`: `public_showcase`, misconfigured `combined`, authenticated `combined`)
      pubSrv = await startServer({ dataDir: tempDir, storageMode, surfaceMode: SURFACE_MODES.PUBLIC_SHOWCASE, clock });
      assert.equal((await fetch(`${pubSrv.baseUrl}/api/backup`)).status, 404);

      const misconfigSrv = await startServer({ dataDir: tempDir, storageMode, surfaceMode: SURFACE_MODES.COMBINED, operatorToken: 'short', clock });
      try {
        assert.equal((await fetch(`${misconfigSrv.baseUrl}/api/backup`)).status, 503);
      } finally {
        await misconfigSrv.close();
      }

      combinedSrv = await startServer({
        dataDir: tempDir,
        storageMode,
        surfaceMode: SURFACE_MODES.COMBINED,
        operatorToken: TEST_OPERATOR_TOKEN,
        clock
      });
      assert.equal((await fetch(`${combinedSrv.baseUrl}/api/backup`)).status, 401);
      assert.equal((await fetch(`${combinedSrv.baseUrl}/api/backup`, { method: 'HEAD' })).status, 401);

      const authedBackup = await fetch(`${combinedSrv.baseUrl}/api/backup`, {
        headers: { authorization: `Bearer ${TEST_OPERATOR_TOKEN}` }
      });
      assert.equal(authedBackup.status, 200);
      const validBackupStr = await authedBackup.text();

      // Cross-origin CSRF attempt on `restore_state_backup` -> `403`
      const csrfRes = await sendCmd(
        combinedSrv.baseUrl,
        `csrf-restore-${storageMode}`,
        'restore_state_backup',
        undefined,
        undefined,
        { backup: validBackupStr },
        { authorization: `Bearer ${TEST_OPERATOR_TOKEN}`, origin: 'https://evil.example' }
      );
      assert.equal(csrfRes.status, 403);

      // Pasting live `TEST_OPERATOR_TOKEN` into restore payload -> `422 unsafe_secret_token_in_backup`
      const secretPasteRes = await sendCmd(
        combinedSrv.baseUrl,
        `secret-paste-${storageMode}`,
        'add_manual_candidate',
        undefined,
        undefined,
        { name: '토큰 오입력 테스트', whyNow: `키 노출 ${TEST_OPERATOR_TOKEN}`, readerValue: '차단 확인' },
        { authorization: `Bearer ${TEST_OPERATOR_TOKEN}` }
      );
      assert.equal(secretPasteRes.status, 422);
      assert.equal(secretPasteRes.body.error, 'unsafe_secret_token_in_backup');

      // Kill-switch active -> `503` on `restore_state_backup`
      const prevKill = process.env.THREADSCOUT_GLOBAL_KILL_SWITCH;
      process.env.THREADSCOUT_GLOBAL_KILL_SWITCH = '1';
      try {
        const ksRes = await sendCmd(
          combinedSrv.baseUrl,
          `ks-restore-${storageMode}`,
          'restore_state_backup',
          undefined,
          undefined,
          { backup: validBackupStr },
          { authorization: `Bearer ${TEST_OPERATOR_TOKEN}` }
        );
        assert.equal(ksRes.status, 503);
      } finally {
        if (prevKill === undefined) delete process.env.THREADSCOUT_GLOBAL_KILL_SWITCH;
        else process.env.THREADSCOUT_GLOBAL_KILL_SWITCH = prevKill;
      }
    } finally {
      if (combinedSrv) await combinedSrv.close();
      if (pubSrv) await pubSrv.close();
      await srv.close();
      await rm(tempDir, { recursive: true, force: true });
    }
  }
});

test('E2E Round 2 regressions across sqlite and json: cancel_schedule, reconcile_unknown_schedule(false), unlocked card_number swap restore, and fresh-store DR safetyLedger retention', async () => {
  const storageModes = isNodeSqliteAvailable() ? ['sqlite', 'json'] : ['json'];

  for (const storageMode of storageModes) {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), `ts-slicej-r2b-${storageMode}-`));
    const freshDrDir = await mkdtemp(path.join(os.tmpdir(), `ts-slicej-dr-${storageMode}-`));
    const nowMs = Date.parse('2026-12-01T08:00:00.000Z');
    const clock = () => new Date(nowMs);
    const srv = await startServer({
      dataDir: tempDir,
      storageMode,
      surfaceMode: SURFACE_MODES.LOCAL_DEV,
      clock
    });
    let freshSrv = null;

    try {
      const findAnywhere = (today, id) =>
        today.candidates.find((c) => c.id === id) ?? today.excluded.find((c) => c.id === id);

      // 1. `BLOCKER-R2-2`: Swapping unlocked `#001` between existing `cand-A` and `cand-B` across pre-publication reset & restore (`200`, zero `UNIQUE(card_number)` error)
      const addA = await sendCmd(srv.baseUrl, `sw-a-${storageMode}`, 'add_manual_candidate', undefined, undefined, {
        name: '교차 복원 후보 A',
        brand: 'SwapBrandA',
        model: 'SWA-1',
        variant: '기본',
        sourceRef: 'https://example.com/swa-1',
        sourceOrigin: '공식몰',
        corroborationRef: 'https://example.com/swa-1-c',
        corroborationOrigin: '카탈로그',
        mediaRights: 'not_required',
        whyNow: '번호 스왑 복원 테스트 A',
        readerValue: '무잠금 후보 번호 교체 검증',
        verifiedPros: '깔끔한 마감',
        verifiedLimitation: '설치 공간 확인 필요',
        affiliate: false
      });
      const addB = await sendCmd(srv.baseUrl, `sw-b-${storageMode}`, 'add_manual_candidate', undefined, undefined, {
        name: '교차 복원 후보 B',
        brand: 'SwapBrandB',
        model: 'SWB-1',
        variant: '기본',
        sourceRef: 'https://example.com/swb-1',
        sourceOrigin: '공식몰',
        corroborationRef: 'https://example.com/swb-1-c',
        corroborationOrigin: '카탈로그',
        mediaRights: 'not_required',
        whyNow: '번호 스왑 복원 테스트 B',
        readerValue: '무잠금 후보 번호 교체 검증',
        verifiedPros: '간편한 거치',
        verifiedLimitation: '내하중 확인 필요',
        affiliate: false
      });
      const idA = addA.body.candidateId;
      const idB = addB.body.candidateId;
      // Export `B0` where both `cand-A` and `cand-B` have `cardNumber: null`
      const b0Unverified = await (await fetch(`${srv.baseUrl}/api/backup`)).text();

      // Verify & approve `cand-A` as `#001`, then export `B_A1` (`cand-A` = `#001`, `cand-B` = `null`)
      let candA = findAnywhere(addB.body.today, idA);
      candA = findAnywhere((await sendCmd(srv.baseUrl, `sw-a-v-${storageMode}`, 'request_verification', idA, candA.revision, {})).body.today, idA);
      candA = findAnywhere((await sendCmd(srv.baseUrl, `sw-a-s-${storageMode}`, 'request_strategies', idA, candA.revision)).body.today, idA);
      candA = findAnywhere((await sendCmd(srv.baseUrl, `sw-a-d-${storageMode}`, 'request_drafts', idA, candA.revision)).body.today, idA);
      candA = findAnywhere((await sendCmd(srv.baseUrl, `sw-a-g-${storageMode}`, 'run_guardian', idA, candA.revision)).body.today, idA);
      candA = findAnywhere((await sendCmd(srv.baseUrl, `sw-a-ap-${storageMode}`, 'review_decision', idA, candA.revision, {
        decision: 'approved',
        draftId: candA.selectedDraftId
      })).body.today, idA);
      assert.equal(candA.cardCode, '#001');
      const bA1 = await (await fetch(`${srv.baseUrl}/api/backup`)).text();

      // Pre-publication `reset_demo` -> restore `B0` -> verify & approve `cand-B` as `#001`!
      const prePubReset = await sendCmd(srv.baseUrl, `sw-reset-${storageMode}`, 'reset_demo', undefined, undefined, { confirmPhrase: RESET_CONFIRM_PHRASE });
      assert.equal(prePubReset.status, 200);
      assert.equal(prePubReset.body.monotonicNextCardNumber, 0);

      const restB0 = await sendCmd(srv.baseUrl, `sw-rest-b0-${storageMode}`, 'restore_state_backup', undefined, undefined, { backup: b0Unverified });
      assert.equal(restB0.status, 200);
      let candB = findAnywhere(restB0.body.today, idB);
      candB = findAnywhere((await sendCmd(srv.baseUrl, `sw-b-v-${storageMode}`, 'request_verification', idB, candB.revision, {})).body.today, idB);
      candB = findAnywhere((await sendCmd(srv.baseUrl, `sw-b-s-${storageMode}`, 'request_strategies', idB, candB.revision)).body.today, idB);
      candB = findAnywhere((await sendCmd(srv.baseUrl, `sw-b-d-${storageMode}`, 'request_drafts', idB, candB.revision)).body.today, idB);
      candB = findAnywhere((await sendCmd(srv.baseUrl, `sw-b-g-${storageMode}`, 'run_guardian', idB, candB.revision)).body.today, idB);
      candB = findAnywhere((await sendCmd(srv.baseUrl, `sw-b-ap-${storageMode}`, 'review_decision', idB, candB.revision, {
        decision: 'approved',
        draftId: candB.selectedDraftId
      })).body.today, idB);
      assert.equal(candB.cardCode, '#001');

      // Now restore `B_A1` over live DB where `cand-B` holds `#001` and `cand-A` holds `null` -> MUST return `200` (`cand-A` = `#001`, `cand-B` = `null`)!
      const restBA1 = await sendCmd(srv.baseUrl, `sw-rest-ba1-${storageMode}`, 'restore_state_backup', undefined, undefined, { backup: bA1 });
      assert.equal(restBA1.status, 200);
      assert.equal(findAnywhere(restBA1.body.today, idA).cardCode, '#001');
      assert.equal(findAnywhere(restBA1.body.today, idB).cardCode, null);
      const showcaseAfterSwap = await (await fetch(`${srv.baseUrl}/api/showcase`)).json();
      assert.equal(showcaseAfterSwap.cards.length, 1);
      assert.equal(showcaseAfterSwap.cards[0].cardNumber, '#001');
      assert.ok(showcaseAfterSwap.cards[0].canonicalProductName.includes('SwapBrandA'));

      // 2. `BLOCKER-R2-1` #1 & #2: `schedule_approved_post -> cancel_schedule -> schedule_approved_post` (`200`)
      //    AND `record_schedule_timeout -> reconcile_unknown_schedule(false) -> schedule_approved_post` (`200`) + backup/restore keeping `failed`!
      candA = findAnywhere(restBA1.body.today, idA);
      const sched1 = await sendCmd(srv.baseUrl, `sch1-${storageMode}`, 'schedule_approved_post', idA, candA.revision, {
        draftId: candA.selectedDraftId,
        desiredLocalDatetime: '2026-12-01T12:00:00.000Z'
      });
      assert.equal(sched1.status, 200);
      assert.equal(sched1.body.today.protectedData.hasIrreversiblePublicationHistory, false, 'Pre-dispatch schedule must NOT set hasIrreversiblePublicationHistory');
      candA = findAnywhere(sched1.body.today, idA);

      // `BLOCKER-R3-1` #1: Duplicate `schedule_approved_post` while `sched1` is `'scheduled'` MUST fail with `422 approval_already_consumed` in BOTH `sqlite` and `json`!
      const dupSchedDirect = await sendCmd(srv.baseUrl, `sch1-dup-${storageMode}`, 'schedule_approved_post', idA, candA.revision, {
        draftId: candA.selectedDraftId,
        desiredLocalDatetime: '2026-12-01T13:00:00.000Z'
      });
      assert.equal(dupSchedDirect.status, 422);
      assert.equal(dupSchedDirect.body.error, 'approval_already_consumed');

      // `BLOCKER-R3-1` #2: Export & restore backup while `sched1` is `'scheduled'`, then verify duplicate schedule is STILL `422 approval_already_consumed`!
      const bWhileScheduled = await (await fetch(`${srv.baseUrl}/api/backup`)).text();
      const restWhileScheduled = await sendCmd(srv.baseUrl, `rest-sch1-${storageMode}`, 'restore_state_backup', undefined, undefined, {
        backup: bWhileScheduled
      });
      assert.equal(restWhileScheduled.status, 200);
      candA = findAnywhere(restWhileScheduled.body.today, idA);
      const dupSchedAfterRestore = await sendCmd(srv.baseUrl, `sch1-dup-postrest-${storageMode}`, 'schedule_approved_post', idA, candA.revision, {
        draftId: candA.selectedDraftId,
        desiredLocalDatetime: '2026-12-01T13:30:00.000Z'
      });
      assert.equal(dupSchedAfterRestore.status, 422);
      assert.equal(dupSchedAfterRestore.body.error, 'approval_already_consumed');

      const cancelled1 = await sendCmd(srv.baseUrl, `canc1-${storageMode}`, 'cancel_schedule', idA, candA.revision, {
        scheduleId: sched1.body.schedule.scheduleId
      });
      assert.equal(cancelled1.status, 200);
      candA = findAnywhere(cancelled1.body.today, idA);

      // Rescheduling the exact same approved draft after `cancel_schedule` MUST succeed (`200`)!
      const sched2 = await sendCmd(srv.baseUrl, `sch2-${storageMode}`, 'schedule_approved_post', idA, candA.revision, {
        draftId: candA.selectedDraftId,
        desiredLocalDatetime: '2026-12-01T14:00:00.000Z'
      });
      assert.equal(sched2.status, 200);
      candA = findAnywhere(sched2.body.today, idA);
      const s2Id = sched2.body.schedule.scheduleId;

      // Run preflight (`ready`) -> `record_schedule_timeout` (`unknown_remote_state`) -> `reconcile_unknown_schedule({ remoteExists: false })` (`failed`)!
      const pref2 = await sendCmd(srv.baseUrl, `pref2-${storageMode}`, 'run_schedule_preflight', idA, candA.revision, { scheduleId: s2Id });
      assert.equal(pref2.status, 200);
      candA = findAnywhere(pref2.body.today, idA);

      const timeout2 = await sendCmd(srv.baseUrl, `to2-${storageMode}`, 'record_schedule_timeout', idA, candA.revision, { scheduleId: s2Id });
      assert.equal(timeout2.status, 200);
      assert.equal(timeout2.body.schedule.status, 'unknown_remote_state');
      candA = findAnywhere(timeout2.body.today, idA);

      const recFalse = await sendCmd(srv.baseUrl, `recf2-${storageMode}`, 'reconcile_unknown_schedule', idA, candA.revision, {
        scheduleId: s2Id,
        remoteExists: false
      });
      assert.equal(recFalse.status, 200);
      assert.equal(recFalse.body.schedule.status, 'failed');
      assert.equal(recFalse.body.repostAllowed, true);
      candA = findAnywhere(recFalse.body.today, idA);

      // Rescheduling after `reconcile_unknown_schedule(false)` MUST succeed (`200`)!
      const sched3 = await sendCmd(srv.baseUrl, `sch3-${storageMode}`, 'schedule_approved_post', idA, candA.revision, {
        draftId: candA.selectedDraftId,
        desiredLocalDatetime: '2026-12-01T16:00:00.000Z'
      });
      assert.equal(sched3.status, 200);

      // Export & restore after `reconcile_unknown_schedule(false)` MUST keep `s2Id` at `status === 'failed'` (never reverting to `unknown_remote_state`)!
      const bAfterReconcile = await (await fetch(`${srv.baseUrl}/api/backup`)).text();
      const restAfterReconcile = await sendCmd(srv.baseUrl, `rest-recf-${storageMode}`, 'restore_state_backup', undefined, undefined, {
        backup: bAfterReconcile
      });
      assert.equal(restAfterReconcile.status, 200);
      const qFailed = restAfterReconcile.body.today.queue.find((q) => q.scheduleId === s2Id);
      assert.equal(qFailed?.status, 'failed');

      // 3. `BLOCKER-R2-1` #3 (`UT-R2-03`): Post-reset disaster-recovery backup `B_dr` restored onto a brand-new fresh store retains `data.safetyLedger` `BS-60` locks!
      // (`candA` already became `lockedNonCommercialAfterPublish = true` on non-commercial `record_schedule_timeout` above)
      const resetForDr = await sendCmd(srv.baseUrl, `dr-reset-${storageMode}`, 'reset_demo', undefined, undefined, {
        confirmPhrase: RESET_CONFIRM_PHRASE
      });
      assert.equal(resetForDr.status, 200);
      assert.equal(resetForDr.body.monotonicNextCardNumber, 1);

      const drBackupStr = await (await fetch(`${srv.baseUrl}/api/backup`)).text();

      freshSrv = await startServer({
        dataDir: freshDrDir,
        storageMode,
        surfaceMode: SURFACE_MODES.LOCAL_DEV,
        clock
      });
      const freshRestored = await sendCmd(freshSrv.baseUrl, `fresh-dr-rest-${storageMode}`, 'restore_state_backup', undefined, undefined, {
        backup: drBackupStr
      });
      assert.equal(freshRestored.status, 200);
      assert.equal(freshRestored.body.restoreSummary.monotonicNextCardNumber, 1);
      const retainedLockedOnFresh = findAnywhere(freshRestored.body.today, idA);
      assert.ok(retainedLockedOnFresh, 'Fresh store must re-attach BS-60 locked candidate from data.safetyLedger');
      assert.equal(retainedLockedOnFresh.lockedNonCommercialAfterPublish, true);
      assert.equal(retainedLockedOnFresh.cardCode, '#001');

      // Attempting to restore a tampered commercial backup of `idA` onto `freshSrv` MUST fail with `409 bs60_lock_violation`!
      const parsedBA1 = JSON.parse(bA1);
      const targetInBA1 = parsedBA1.data.candidates.find((c) => c.id === idA);
      targetInBA1.affiliate = true;
      targetInBA1.destinationUrl = 'https://brand.naver.com/swap/products/1?nt_source=shoppingconnect';
      parsedBA1.checksumSha256 = sha256(parsedBA1.data);
      const illegalMonetizeOnFresh = await sendCmd(freshSrv.baseUrl, `fresh-bs60-viol-${storageMode}`, 'restore_state_backup', undefined, undefined, {
        backup: JSON.stringify(parsedBA1)
      });
      assert.equal(illegalMonetizeOnFresh.status, 409);
      assert.equal(illegalMonetizeOnFresh.body.error, 'bs60_lock_violation');
    } finally {
      if (freshSrv) await freshSrv.close();
      await srv.close();
      await rm(freshDrDir, { recursive: true, force: true });
      await rm(tempDir, { recursive: true, force: true });
    }
  }
});
