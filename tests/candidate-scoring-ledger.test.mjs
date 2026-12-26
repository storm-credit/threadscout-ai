import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  applyCommandToState,
  createInitialApplicationState
} from '../apps/web/application-state.mjs';
import { parseScoutBatchInput } from '../apps/web/scout-batch-parser.js';
import {
  REVIEW_SCORE_FLOOR,
  scoreOwnerSuppliedCandidate,
  selectFirstScreen
} from '../packages/core/src/candidate-ranking.mjs';
import {
  evaluateShowcaseCardExpiry,
  projectPublicShowcaseCard
} from '../packages/core/src/public-showcase-projector.mjs';
import { scoreSinbakCandidate } from '../packages/orchestra/src/niche-profile.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ledgerPath = path.join(repoRoot, 'docs/CANDIDATE_SCORING_LEDGER.md');

function mapMuse20ToScoutSignals({ interest, info, ease, monetization }) {
  return {
    problemClarity: info * 20,
    demoPotential: ease * 20,
    practicalUtility: (info + ease) * 10,
    novelty: interest * 16,
    purchaseIntent: monetization * 20,
    audienceFit: interest * 18
  };
}

function isBareOriginHttpUrl(rawUrl) {
  const parsed = new URL(rawUrl);
  return (parsed.protocol === 'http:' || parsed.protocol === 'https:')
    && parsed.pathname === '/'
    && parsed.search === ''
    && parsed.hash === '';
}

async function importClientShowcaseModule() {
  const cardVisualsSrc = await readFile(path.join(repoRoot, 'apps/web/card-visuals.js'), 'utf8');
  const cardVisualsUrl = `data:text/javascript;base64,${Buffer.from(cardVisualsSrc, 'utf8').toString('base64')}`;
  const rawShowcaseJs = await readFile(path.join(repoRoot, 'apps/web/showcase.js'), 'utf8');
  const rewritten = rawShowcaseJs.replace(
    `from './card-visuals.js'`,
    () => `from '${cardVisualsUrl}'`
  );
  return import(`data:text/javascript;base64,${Buffer.from(rewritten, 'utf8').toString('base64')}`);
}

/**
 * Pure deterministic ledger markdown cross-checker (`rules/verification-placement.md`).
 * Calibrated on known-bad mutated markdown inputs first before verifying `docs/CANDIDATE_SCORING_LEDGER.md`.
 */
function verifyLedgerMarkdownIntegrity(md) {
  // 1. Parse and verify all 5 §2.2 crosswalk boundary lines
  const boundaryMatches = [
    ...md.matchAll(
      /`I=(\d+),\s*F=(\d+),\s*E=(\d+),\s*M=(\d+)`\s*\(`(\d+)\/20`[^)]*\)\s*→\s*`신호:\s*(\d+,\d+,\d+,\d+,\d+,\d+)`\s*→\s*`scoreSinbakCandidate\s*=\s*(\d+)점\s*\((recommended|review)/g
    )
  ];
  assert.equal(boundaryMatches.length, 5, 'Expected all 5 §2.2 boundary lines to be present and machine-verifiable');
  for (const m of boundaryMatches) {
    const interest = Number(m[1]);
    const info = Number(m[2]);
    const ease = Number(m[3]);
    const monetization = Number(m[4]);
    const sum20 = Number(m[5]);
    assert.equal(interest + info + ease + monetization, sum20);
    const computedSignals = mapMuse20ToScoutSignals({ interest, info, ease, monetization });
    const tupleStr = [
      computedSignals.problemClarity,
      computedSignals.demoPotential,
      computedSignals.practicalUtility,
      computedSignals.novelty,
      computedSignals.purchaseIntent,
      computedSignals.audienceFit
    ].join(',');
    assert.equal(m[6], tupleStr, `§2.2 signal tuple mismatch for ${sum20}/20`);
    const evaluated = scoreSinbakCandidate({
      id: `boundary-${sum20}`,
      name: `경계-${sum20}`,
      identityConfidence: 0.88,
      sourceRefs: ['https://a.example/p/1', 'https://b.example/p/2'],
      signals: computedSignals
    });
    assert.equal(evaluated.score, Number(m[7]), `§2.2 score mismatch for ${sum20}/20`);
    assert.equal(evaluated.status, m[8], `§2.2 status mismatch for ${sum20}/20`);
  }

  // 2. Parse §3.2 Track-B markdown table rows (`H-01`..`H-04`, `X-01`..`X-03`) including `brand / model / variant` & Muse 20-pt cell,
  //    and cross-check 1:1 against §3.3 ```text batch block
  const tableRowMatches = [
    ...md.matchAll(
      /^\|\s*\*\*`((?:H|X)-0\d)`\*\*\s*\|[^|]+\|\s*([^|]+)\|\s*([^|]+)\|\s*\*\*`(\d+)`점\*\*\s*\(`(\d+,\d+,\d+,\d+,\d+,\d+)`(?:\s*\+\s*`차단:\s*예`)?\)\s*`\[(환산|추정)\]`\s*→\s*\*\*`(recommended|reject)`/gm
    )
  ];
  assert.equal(tableRowMatches.length, 7, 'Expected all 7 Track-B table rows (H-01..04, X-01..03) to match canonical format');

  const blockMatch = md.match(/```text\r?\n([\s\S]*?)```/);
  assert.ok(blockMatch, 'docs/CANDIDATE_SCORING_LEDGER.md must contain a fenced ```text Scout batch block');

  const parsed = parseScoutBatchInput(blockMatch[1]);
  assert.equal(parsed.ok, true, `Canonical batch block failed to parse: ${parsed.messageKo ?? parsed.code}`);
  assert.equal(parsed.items.length, 7);

  parsed.items.forEach((item, idx) => {
    const row = tableRowMatches[idx];
    const rowId = row[1];
    const modelCell = row[2];
    const muse20Cell = row[3];
    const expectedScore = Number(row[4]);
    const expectedTuple = row[5];
    const tagKind = row[6];
    const expectedStatus = row[7];

    // Assert 1:1 `brand / model / variant` parity between Table 3.2 and §3.3 batch line (`[RISK-4]`, `[RISK-5]`)
    const skuMatch = modelCell.match(/\(`([^`]+?)\s+\/\s+([^`]+?)\s+\/\s+([^`]+?)`\)/);
    assert.ok(skuMatch, `${rowId} missing canonical (brand / model / variant) code span in Table 3.2`);
    assert.equal(item.brand, skuMatch[1].trim(), `${rowId} brand drift between Table 3.2 and §3.3`);
    assert.equal(item.model, skuMatch[2].trim(), `${rowId} model drift between Table 3.2 and §3.3`);
    assert.equal(item.variant, skuMatch[3].trim(), `${rowId} variant drift between Table 3.2 and §3.3`);

    // Assert `[환산]` rows derive deterministically from `(관심 I · 정보 F · 쉬움 E · 수익 M)` in Table 3.2,
    // and `[추정]` is restricted solely to the closed 5-ID set `{H-01, H-02, X-01, X-02, X-03}`
    if (tagKind === '환산') {
      const m20 = muse20Cell.match(
        /\*\*`(\d+)\s*\/\s*20`\*\*\s*\(`관심\s*(\d+)\s*·\s*정보\s*(\d+)\s*·\s*쉬움\s*(\d+)\s*·\s*수익\s*(\d+)`\)/
      );
      assert.ok(m20, `${rowId} tagged [환산] must specify exact 20-pt breakdown in Table 3.2`);
      const sum20 = Number(m20[1]);
      const interest = Number(m20[2]);
      const info = Number(m20[3]);
      const ease = Number(m20[4]);
      const monetization = Number(m20[5]);
      assert.equal(interest + info + ease + monetization, sum20, `${rowId} 20-pt sum mismatch`);
      const mapped = mapMuse20ToScoutSignals({ interest, info, ease, monetization });
      const mappedTuple = [
        mapped.problemClarity,
        mapped.demoPotential,
        mapped.practicalUtility,
        mapped.novelty,
        mapped.purchaseIntent,
        mapped.audienceFit
      ].join(',');
      assert.equal(expectedTuple, mappedTuple, `${rowId} [환산] tuple does not match §2.2 formula`);
    } else {
      assert.ok(
        ['H-01', 'H-02', 'X-01', 'X-02', 'X-03'].includes(rowId),
        `${rowId} cannot use [추정]; closed exception set is strictly {H-01, H-02, X-01, X-02, X-03}`
      );
    }

    for (const srcUrl of [item.sourceRef, item.corroborationRef]) {
      assert.ok(srcUrl && srcUrl.startsWith('https://'), `${rowId} missing https source URL`);
      assert.equal(isBareOriginHttpUrl(srcUrl), false, `${rowId} has bare-origin source URL: ${srcUrl}`);
    }

    const actualTuple = [
      item.signals.problemClarity,
      item.signals.demoPotential,
      item.signals.practicalUtility,
      item.signals.novelty,
      item.signals.purchaseIntent,
      item.signals.audienceFit
    ].join(',');
    assert.equal(actualTuple, expectedTuple, `${rowId} signal tuple drift between Table 3.2 and §3.3 batch block`);

    const evaluated = scoreSinbakCandidate({
      id: `ledger-track-b-${rowId}`,
      name: item.name,
      identityConfidence: item.identityConfidence ?? 0,
      sourceRefs: [item.sourceRef, item.corroborationRef].filter(Boolean),
      signals: item.signals,
      flags: item.flags,
      blockedCategory: item.blockedCategory
    });
    assert.equal(evaluated.score, expectedScore, `${rowId} score mismatch between Table 3.2 and runtime evaluator`);
    assert.equal(evaluated.status, expectedStatus, `${rowId} status mismatch between Table 3.2 and runtime evaluator`);
  });

  return { parsed };
}

test('Canonical candidate scoring ledger calibration (negative fail-closed checks): validates pipe vs JSON healthClaimRisk behavior, blockedCategory hard reject, bare-origin/SKU/crosswalk drift rejection, reconfirm_showcase_snapshot stale recovery boundaries, and 2026-12-29 static TTL withdrawal', async () => {
  // 0. Calibrate `verifyLedgerMarkdownIntegrity` on 5 known-bad mutated markdown inputs first
  const realMd = await readFile(ledgerPath, 'utf8');
  assert.throws(
    () => verifyLedgerMarkdownIntegrity(realMd.replace('84점 (recommended, gates=0)', '85점 (recommended, gates=0)')),
    /§2\.2 score mismatch/
  );
  assert.throws(
    () => verifyLedgerMarkdownIntegrity(realMd.replace('https://www.lowchart.com/9145999181-20262050685', 'https://www.lowchart.com/')),
    /bare-origin source URL/
  );
  assert.throws(
    () => verifyLedgerMarkdownIntegrity(realMd.replace('신호: 84,82,85,72,78,84', '신호: 80,82,85,72,78,84')),
    /signal tuple drift/
  );
  assert.throws(
    () => verifyLedgerMarkdownIntegrity(realMd.replace('관심 5 · 정보 5 · 쉬움 4 · 수익 3', '관심 4 · 정보 5 · 쉬움 4 · 수익 4')),
    /\[환산\] tuple does not match §2\.2 formula/
  );
  assert.throws(
    () => verifyLedgerMarkdownIntegrity(realMd.replace('모델: HEVS-D100', '모델: HSBC-1000')),
    /model drift between Table 3\.2 and §3\.3/
  );

  // 1. Known-bad batch line with 5 signals fails closed in parseScoutBatchInput
  const badBatch = parseScoutBatchInput('불량 신호 테스트 후보 | 출처1: https://a.example/item/1 | 출처2: https://b.example/item/2 | 신호: 80,80,80,70,70');
  assert.equal(badBatch.ok, false);
  assert.equal(badBatch.code, 'invalid_signal_tuple');

  // 2. Pipe (`|`) parser ignores `healthClaimRisk:` key whereas JSON parser sets `flags.healthClaimRisk = true`;
  //    even with `flags.healthClaimRisk = true`, high signals (rawScore >= 80 -> score >= 50) return `'review'` (not `'reject'`),
  //    whereas `| 차단: 예` (`blockedCategory: true`) forces deterministic `'reject'` (§2.1 & §2.2 Rule 3)
  const pipeWithHealthKey = parseScoutBatchInput(
    '효능 과장 테스트기 | 브랜드: 테스트 | 모델: H-1 | 출처1: https://a.example/p/1 | 출처2: https://b.example/p/2 | healthClaimRisk: true | 신호: 90,85,85,80,80,85'
  );
  assert.equal(pipeWithHealthKey.ok, true);
  assert.equal(Boolean(pipeWithHealthKey.items[0].flags?.healthClaimRisk), false);

  const jsonWithHealthFlag = parseScoutBatchInput(JSON.stringify([
    {
      name: '효능 과장 테스트기 JSON',
      brand: '테스트',
      model: 'H-1',
      sourceRef: 'https://a.example/p/1',
      corroborationRef: 'https://b.example/p/2',
      identityConfidence: 0.88,
      signals: {
        problemClarity: 90,
        demoPotential: 85,
        practicalUtility: 85,
        novelty: 80,
        purchaseIntent: 80,
        audienceFit: 85
      },
      flags: { healthClaimRisk: true }
    }
  ]));
  assert.equal(jsonWithHealthFlag.ok, true);
  assert.equal(jsonWithHealthFlag.items[0].flags.healthClaimRisk, true);
  const jsonHealthEval = scoreSinbakCandidate({
    id: 'cal-health-json',
    name: jsonWithHealthFlag.items[0].name,
    identityConfidence: jsonWithHealthFlag.items[0].identityConfidence,
    sourceRefs: [jsonWithHealthFlag.items[0].sourceRef, jsonWithHealthFlag.items[0].corroborationRef],
    signals: jsonWithHealthFlag.items[0].signals,
    flags: jsonWithHealthFlag.items[0].flags,
    blockedCategory: jsonWithHealthFlag.items[0].blockedCategory
  });
  assert.equal(jsonHealthEval.status, 'review', 'healthClaimRisk at rawScore >= 80 downgrades to review, not reject');

  const chemParsed = parseScoutBatchInput(
    '산성 줄눈 세정제 테스트 | 브랜드: 테스트 | 모델: TC-1 | 출처1: https://a.example/p/1 | 출처2: https://b.example/p/2 | 차단: 예 | 신호: 90,85,85,80,80,85'
  );
  assert.equal(chemParsed.ok, true);
  const chemEval = scoreSinbakCandidate({
    id: 'cal-chem',
    name: chemParsed.items[0].name,
    identityConfidence: chemParsed.items[0].identityConfidence,
    sourceRefs: [chemParsed.items[0].sourceRef, chemParsed.items[0].corroborationRef],
    signals: chemParsed.items[0].signals,
    flags: chemParsed.items[0].flags,
    blockedCategory: chemParsed.items[0].blockedCategory
  });
  assert.equal(chemEval.status, 'reject');
  assert.ok(chemEval.gates.some((g) => g.includes('차단 카테고리')));

  // 3. Bare-origin URL detector catches truncated homepage URLs (`https://www.lowchart.com/`)
  assert.equal(isBareOriginHttpUrl('https://www.lowchart.com/'), true);
  assert.equal(isBareOriginHttpUrl('https://www.lowchart.com/9145999181-20262050685'), false);

  // 4. Low Muse 20-point score (12/20 = 3,3,3,3 -> 58 pts) falls below REVIEW_SCORE_FLOOR (65) for scout_discovered
  const lowSignals = mapMuse20ToScoutSignals({ interest: 3, info: 3, ease: 3, monetization: 3 });
  const lowEval = scoreSinbakCandidate({
    id: 'cal-low-12',
    name: '저득점 후보',
    identityConfidence: 0.88,
    sourceRefs: ['https://a.example/p/1', 'https://b.example/p/2'],
    signals: lowSignals
  });
  assert.equal(lowEval.score, 58);
  assert.ok(lowEval.score < REVIEW_SCORE_FLOOR);
  const screen = selectFirstScreen([
    {
      id: 'cal-low-12',
      sourceMode: 'scout_discovered',
      opportunityScore: lowEval.score,
      riskLevel: 'low',
      workflowState: 'verification_needed',
      lane: 'practical-novel'
    }
  ]);
  assert.equal(screen.selected.length, 0);
  assert.equal(screen.excluded[0].reason, 'below_review_floor');

  // 5. Runtime `reconfirm_showcase_snapshot` & `'stale'` recovery boundary calibration (§1.3 ①–③ & §4.2):
  //    - pre-expiry exact 5-field match succeeds (`0` budget, `+7d` rolling TTL);
  //    - pre-expiry 1-byte mismatch transitions to `'stale'` and withdraws from `/showcase` (`withdrawn_stale`);
  //      without upstream field mutation, frozen code allows `review_decision = 'approved'` directly (whereas upstream edit clears `guardian` and enforces `Guardian` re-pass);
  //    - post-expiry (`remainingMs <= 0`) transitions to `'stale'`, AND even if `review_decision = 'approved'` is called without `Verifier`, `projectPublicShowcaseCard` blocks `/showcase` projection with `'withdrawn_ttl_expired'` (`enforced`).
  let nowStr = '2026-12-22T13:41:30.759Z';
  const clock = () => new Date(nowStr);
  let state = createInitialApplicationState({ clock });
  const added = applyCommandToState(
    state,
    {
      requestId: 'req-add-1',
      command: 'add_manual_candidate',
      payload: {
        name: '달팽이리빙 실리콘 물막이 테스트',
        brand: '달팽이리빙',
        model: '퀴진드마망 실리콘 물막이',
        variant: '크림화이트 1개',
        seller: '쿠팡 로켓배송',
        sourceRef: 'https://www.lowchart.com/1111-2222',
        sourceOrigin: 'lowchart',
        corroborationRef: 'https://www.review101.kr/review/3333',
        corroborationOrigin: 'review101',
        whyNow: '설거지할 때 싱크대 앞판 물튐을 접착제 없이 막아주는 실리콘 가드 수요',
        readerValue: '열탕 소독이 가능하고 상판 건조를 줄여주는 주방 실용 가드',
        verifiedPros: ['접착 테이프 없이 실리콘 하단 밀착력으로 간편 탈부착', '열탕 소독 가능'],
        verifiedLimitation: '싱크대 앞쪽 평평한 상판 여유 폭이 4.5cm 이상이어야 밀착됩니다.',
        mediaRights: 'not_required',
        affiliate: true,
        affiliateNetwork: 'coupang_partners',
        destinationUrl: 'https://link.coupang.com/a/jGUjUCjQfQ',
        disclosure: '[광고] 이 게시물은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.'
      }
    },
    clock
  );
  state = added.state;
  const cid = added.response.candidateId;
  let cand = state.candidates.find((c) => c.id === cid);

  state = applyCommandToState(
    state,
    {
      requestId: 'req-prep-1',
      command: 'prepare_for_approval',
      candidateId: cid,
      expectedRevision: cand.revision,
      payload: {}
    },
    clock
  ).state;
  cand = state.candidates.find((c) => c.id === cid);
  assert.equal(cand.guardian?.decision, 'pass');

  state = applyCommandToState(
    state,
    {
      requestId: 'req-app-1',
      command: 'review_decision',
      candidateId: cid,
      expectedRevision: cand.revision,
      payload: { decision: 'approved', note: '승인' }
    },
    clock
  ).state;
  cand = state.candidates.find((c) => c.id === cid);
  assert.equal(cand.workflowState, 'approved');
  const budgetBeforeReconfirm = cand.epochBudget.invocations;

  // Pre-expiry exact match on 2026-12-28T20:00:00.000Z -> extends +7d to 2027-01-04T20:00:00.000Z with 0 budget invocations
  const cleanApprovedClone = structuredClone(state);
  nowStr = '2026-12-28T20:00:00.000Z';
  const okReconfirm = applyCommandToState(
    cleanApprovedClone,
    {
      requestId: 'req-reconf-ok',
      command: 'reconfirm_showcase_snapshot',
      candidateId: cid,
      expectedRevision: cand.revision,
      payload: {
        brand: '달팽이리빙',
        model: '퀴진드마망 실리콘 물막이',
        variant: '크림화이트 1개',
        seller: '쿠팡 로켓배송',
        destinationUrl: 'https://link.coupang.com/a/jGUjUCjQfQ'
      }
    },
    clock
  );
  const extendedCand = okReconfirm.state.candidates.find((c) => c.id === cid);
  assert.equal(okReconfirm.response.reconfirmed, true);
  assert.equal(extendedCand.epochBudget.invocations, budgetBeforeReconfirm);
  const extendedExpiry = evaluateShowcaseCardExpiry(extendedCand, { now: '2026-12-28T20:00:00.000Z' });
  assert.equal(extendedExpiry.expiresAt, '2027-01-04T20:00:00.000Z');

  // Pre-expiry 1-byte mismatch -> immediately marks `workflowState = 'stale'` and blocks `/showcase` projection (`withdrawn_stale`)
  const driftClone = structuredClone(state);
  const driftRes = applyCommandToState(
    driftClone,
    {
      requestId: 'req-reconf-drift',
      command: 'reconfirm_showcase_snapshot',
      candidateId: cid,
      expectedRevision: cand.revision,
      payload: {
        brand: '달팽이리빙',
        model: '퀴진드마망 실리콘 물막이',
        variant: '크림화이트 2개',
        seller: '쿠팡 로켓배송',
        destinationUrl: 'https://link.coupang.com/a/jGUjUCjQfQ'
      }
    },
    clock
  );
  assert.equal(driftRes.response.reconfirmed, false);
  assert.equal(driftRes.response.driftDetected, true);
  const driftedCand = driftRes.state.candidates.find((c) => c.id === cid);
  assert.equal(driftedCand.workflowState, 'stale');
  assert.deepEqual(
    projectPublicShowcaseCard(driftedCand, { now: '2026-12-28T20:00:00.000Z' }),
    { projected: false, reason: 'withdrawn_stale' }
  );
  // §1.3 ③: without upstream field mutation, frozen code keeps `guardian.decision === 'pass'`, so human `review_decision = 'approved'` is the code-enforced gate
  const preExpiryDirectReapprove = applyCommandToState(
    structuredClone(driftRes.state),
    {
      requestId: 'req-reapprove-pre-expiry',
      command: 'review_decision',
      candidateId: cid,
      expectedRevision: driftedCand.revision,
      payload: { decision: 'approved', note: '변경 취소 후 기존 스냅샷 유지 재승인' }
    },
    clock
  );
  assert.equal(preExpiryDirectReapprove.state.candidates.find((c) => c.id === cid).workflowState, 'approved');
  // §1.3 ①: once an upstream draft/field mutation occurs, `guardian` is cleared and direct `review_decision = 'approved'` is blocked (`enforced`)
  const editedAfterDrift = applyCommandToState(
    structuredClone(driftRes.state),
    {
      requestId: 'req-edit-after-drift',
      command: 'edit_draft',
      candidateId: cid,
      expectedRevision: driftedCand.revision,
      payload: {
        draftId: driftedCand.selectedDraftId ?? driftedCand.drafts[0].id,
        text: `${driftedCand.drafts[0].text} `
      }
    },
    clock
  );
  const editedCand = editedAfterDrift.state.candidates.find((c) => c.id === cid);
  assert.equal(editedCand.guardian, null);
  assert.throws(
    () =>
      applyCommandToState(
        editedAfterDrift.state,
        {
          requestId: 'req-reapprove-without-guardian-blocked',
          command: 'review_decision',
          candidateId: cid,
          expectedRevision: editedCand.revision,
          payload: { decision: 'approved', note: '우회 시도' }
        },
        clock
      ),
    /Guardian/i
  );

  // Post-expiry (`remainingMs <= 0` at 2026-12-29T13:41:30.759Z) -> marks `workflowState = 'stale'` (`expiredStale: true`),
  // AND §1.3 ②: even if `review_decision = 'approved'` is called without `Verifier`, `projectPublicShowcaseCard` blocks projection with `'withdrawn_ttl_expired'` (`enforced`)
  const expiredClone = structuredClone(state);
  nowStr = '2026-12-29T13:41:30.759Z';
  const expiredRes = applyCommandToState(
    expiredClone,
    {
      requestId: 'req-reconf-expired',
      command: 'reconfirm_showcase_snapshot',
      candidateId: cid,
      expectedRevision: cand.revision,
      payload: {
        brand: '달팽이리빙',
        model: '퀴진드마망 실리콘 물막이',
        variant: '크림화이트 1개',
        seller: '쿠팡 로켓배송',
        destinationUrl: 'https://link.coupang.com/a/jGUjUCjQfQ'
      }
    },
    clock
  );
  assert.equal(expiredRes.response.reconfirmed, false);
  assert.equal(expiredRes.response.expiredStale, true);
  const expiredCand = expiredRes.state.candidates.find((c) => c.id === cid);
  assert.equal(expiredCand.workflowState, 'stale');
  const postExpiryReapproveWithoutVerifier = applyCommandToState(
    structuredClone(expiredRes.state),
    {
      requestId: 'req-post-expiry-reapprove-no-verifier',
      command: 'review_decision',
      candidateId: cid,
      expectedRevision: expiredCand.revision,
      payload: { decision: 'approved', note: '만료 후 Verifier 없이 재승인 시도' }
    },
    clock
  );
  const unrefreshedApprovedCand = postExpiryReapproveWithoutVerifier.state.candidates.find((c) => c.id === cid);
  assert.deepEqual(
    projectPublicShowcaseCard(unrefreshedApprovedCand, { now: '2026-12-29T13:41:30.759Z' }),
    { projected: false, reason: 'withdrawn_ttl_expired' }
  );

  // 6. Static showcase client withdraws all 4 live cards (#003..#006) immediately past 2026-12-29T13:41:31.267Z
  const { selectActiveStaticShowcaseCards } = await importClientShowcaseModule();
  const sampleManifest = {
    format: 'threadscout-static-showcase-v1',
    killSwitchActive: false,
    entries: [
      {
        expiresAt: '2026-12-29T13:41:30.759Z',
        card: {
          cardNumber: '#003',
          canonicalProductName: '달팽이리빙 퀴진드마망 실리콘 물막이 크림화이트 1개',
          matchBadge: 'exact',
          verifiedPros: ['접착 없이 간편 탈부착'],
          verifiedLimitation: '상판 여유 폭 4.5cm 이상 필요',
          disclosureText: '[광고] 이 게시물은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.',
          verifiedDestinationUrl: 'https://link.coupang.com/a/jGUjUCjQfQ',
          publishableMediaUrl: null,
          verifiedAt: '2026-12-22T13:41:30.759Z'
        }
      },
      {
        expiresAt: '2026-12-29T13:41:31.267Z',
        card: {
          cardNumber: '#006',
          canonicalProductName: '샤크 WV210KR 초경량 핸디형',
          matchBadge: 'exact',
          verifiedPros: ['약 600g대 가벼운 본체'],
          verifiedLimitation: '연속 작동 약 12분 보조 청소 전용',
          disclosureText: '[광고] 이 게시물은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.',
          verifiedDestinationUrl: 'https://link.coupang.com/a/jGUMTdPfrg',
          publishableMediaUrl: null,
          verifiedAt: '2026-12-22T13:41:31.267Z'
        }
      }
    ]
  };
  const beforeExpiry = selectActiveStaticShowcaseCards(sampleManifest, Date.parse('2026-12-29T13:41:30.000Z'));
  assert.deepEqual(beforeExpiry.cards.map((c) => c.cardNumber), ['#006', '#003']);

  const partialExpiry = selectActiveStaticShowcaseCards(sampleManifest, Date.parse('2026-12-29T13:41:30.800Z'));
  assert.deepEqual(partialExpiry.cards.map((c) => c.cardNumber), ['#006']);

  const afterAllExpired = selectActiveStaticShowcaseCards(sampleManifest, Date.parse('2026-12-29T13:41:31.300Z'));
  assert.deepEqual(afterAllExpired.cards, []);
});

test('Canonical candidate scoring ledger verification: parses §2.2 boundary rows, cross-checks §3.2 markdown table (SKU & 20-pt crosswalk) against §3.3 batch block & end-to-end run_scout_intake behavior, and verifies 2026-12-29 timeline', async () => {
  const md = await readFile(ledgerPath, 'utf8');
  const { parsed } = verifyLedgerMarkdownIntegrity(md);

  // Owner-supplied raw score ceiling (attentionAcceleration fixed to 0 -> max 85) matches §2.1
  const maxOwnerScore = scoreOwnerSuppliedCandidate({
    whyNow: '충분히 긴 관찰 배경 설명 텍스트로 시연 가능성과 참신성 최대치를 채우는 문장입니다. 60자 이상 확보합니다.',
    readerValue: '충분히 긴 독자 실용 가치 설명 텍스트로 독자 가치와 타깃 적합성 최대치를 채우는 문장입니다. 60자 이상 확보합니다.',
    identityComplete: true,
    hasSourceRef: true,
    laneIsCuriosityOnly: false
  });
  assert.equal(maxOwnerScore.score, 85);

  // End-to-end `run_scout_intake` behavioral verification on the canonical §3.3 7-item batch block:
  // 6 recommended items enter Studio (`sourceMode === 'scout_discovered'`, fenced passive-data budget charged),
  // while H-02 (`아덱스 욕실 타일 줄눈 세정제`, `차단: 예`) is deterministically rejected at intake
  const intakeClock = () => new Date('2026-12-26T08:00:00.000Z');
  const initialState = createInitialApplicationState({ clock: intakeClock });
  const initialCount = initialState.candidates.length;
  const intakeRes = applyCommandToState(
    initialState,
    {
      requestId: 'req-canonical-track-b-intake',
      command: 'run_scout_intake',
      payload: { items: parsed.items }
    },
    intakeClock
  );
  assert.equal(intakeRes.changed, true);
  assert.equal(intakeRes.response.result, 'scout_intake_completed');
  assert.equal(intakeRes.response.acceptedCount, 6);
  assert.equal(intakeRes.response.rejectedCount, 1);
  assert.equal(intakeRes.response.suppressedDuplicateCount, 0);
  assert.equal(intakeRes.response.rejectedItems[0].name, '아덱스 욕실 타일 줄눈 세정제');
  assert.ok(intakeRes.response.rejectedItems[0].gates.some((g) => g.includes('차단 카테고리')));
  assert.equal(intakeRes.state.candidates.length, initialCount + 6);

  const acceptedInOrder = intakeRes.response.acceptedCandidateIds.map((id) =>
    intakeRes.state.candidates.find((c) => c.id === id)
  );
  assert.deepEqual(
    acceptedInOrder.map((c) => c.opportunityScore),
    [81, 84, 80, 82, 79, 79]
  );
  assert.ok(
    acceptedInOrder.every(
      (c) =>
        c.sourceMode === 'scout_discovered'
        && c.workflowState === 'verification_needed'
        && c.epochBudget?.invocations === 1
        && Boolean(c.scoutAssessment?.passiveDataFenceNonce)
    )
  );
  assert.equal(
    intakeRes.state.candidates.some((c) => c.brand === '아덱스'),
    false,
    'Chemical-blocked H-02 must never enter Studio candidates'
  );

  // Verify 2026-12-29 showcase expiry timeline documented in §4.1 against evaluateShowcaseCardExpiry
  const liveCards = [
    { cardNumber: 3, verifiedAt: '2026-12-22T13:41:30.759Z', expiresAt: '2026-12-29T13:41:30.759Z' },
    { cardNumber: 4, verifiedAt: '2026-12-22T13:41:30.902Z', expiresAt: '2026-12-29T13:41:30.902Z' },
    { cardNumber: 5, verifiedAt: '2026-12-22T13:41:31.065Z', expiresAt: '2026-12-29T13:41:31.065Z' },
    { cardNumber: 6, verifiedAt: '2026-12-22T13:41:31.267Z', expiresAt: '2026-12-29T13:41:31.267Z' }
  ];
  for (const row of liveCards) {
    assert.ok(md.includes(row.verifiedAt), `Ledger missing verifiedAt ${row.verifiedAt}`);
    assert.ok(md.includes(row.expiresAt), `Ledger missing expiresAt ${row.expiresAt}`);

    const cand = {
      cardNumber: row.cardNumber,
      workflowState: 'approved',
      review: { stale: false },
      verifiedAt: row.verifiedAt,
      exactMatchStatus: 'exact'
    };
    const stateOn26 = evaluateShowcaseCardExpiry(cand, { now: '2026-12-26T06:00:00.000Z' });
    assert.equal(stateOn26.expiresAt, row.expiresAt);
    assert.equal(stateOn26.expired, false);
    assert.equal(stateOn26.expiringSoon, false);

    const stateOn28Warn = evaluateShowcaseCardExpiry(cand, { now: '2026-12-28T13:41:32.000Z' });
    assert.equal(stateOn28Warn.expired, false);
    assert.equal(stateOn28Warn.expiringSoon, true);

    const stateAfter29 = evaluateShowcaseCardExpiry(cand, { now: '2026-12-29T13:41:32.000Z' });
    assert.equal(stateAfter29.expired, true);
    assert.equal(stateAfter29.expiringSoon, false);
  }
});
