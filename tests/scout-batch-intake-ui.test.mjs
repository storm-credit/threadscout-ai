import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SCOUT_BATCH_SAMPLES,
  SCOUT_SIGNAL_PRESETS,
  parseScoutBatchInput
} from '../apps/web/scout-batch-parser.js';
import { createThreadScoutServer } from '../apps/web/server.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('LF normalization: .gitattributes enforces eol=lf and sealed PM artifacts contain zero CRLF bytes on disk', async () => {
  const gitattributes = await readFile(path.join(repoRoot, '.gitattributes'), 'utf8');
  assert.match(gitattributes, /\*\s+text=auto\s+eol=lf/);
  for (const relPath of ['.pm/plan.yaml', '.pm/derived/schedule.yaml', 'docs/pm/A01.md', 'docs/pm/A21.md']) {
    const raw = await readFile(path.join(repoRoot, relPath));
    assert.equal(raw.includes(Buffer.from('\r\n')), false, `${relPath} must stay LF-normalized on disk`);
  }
});

test('Calibrated fail-closed parser (parseScoutBatchInput): rejects prototype pollution, malformed/non-array JSON, invalid signal numbers/tuples, missing name, >25 bounds, and enforces closed 17-key non-upload allowlist', () => {
  // 1. Empty / comment-only -> fail-closed Korean guidance
  const emptyRes = parseScoutBatchInput('   \n# 주석만 있음\n  ');
  assert.equal(emptyRes.ok, false);
  assert.equal(emptyRes.code, 'empty_input');
  assert.doesNotMatch(emptyRes.messageKo, /SyntaxError|Unexpected token/i);

  // 2. Malformed JSON, commented broken JSON, and non-array object JSON -> fail-closed Korean error (`invalid_json`)
  for (const badJson of [
    '[{"name": "실리콘 가드", broken}]',
    '# 주석 다음 깨진 JSON\n[{"name": "실리콘 가드", broken}]',
    '{"name": "단일 객체는 배열이 아님"}'
  ]) {
    const res = parseScoutBatchInput(badJson);
    assert.equal(res.ok, false, `Must reject: ${badJson}`);
    assert.equal(res.code, 'invalid_json');
    assert.doesNotMatch(res.messageKo, /SyntaxError|Unexpected token/i);
  }

  // 3. Prototype pollution keys anywhere in raw JSON string -> fail-closed (`product-data-guardrails` §3)
  for (const badKey of ['__proto__', 'constructor', 'prototype']) {
    const protoRes = parseScoutBatchInput(`[{"name":"테스트","${badKey}":{"polluted":true}}]`);
    assert.equal(protoRes.ok, false, `Must reject ${badKey}`);
    assert.equal(protoRes.code, 'forbidden_prototype_key');
  }

  // 4. Missing item name in JSON and human line modes -> fail-closed (`missing_item_name`)
  assert.equal(parseScoutBatchInput('[{"name":"   "}]').code, 'missing_item_name');
  assert.equal(parseScoutBatchInput('브랜드: DrainGuard | 출처1: note:1').code, 'missing_item_name');

  // 5. Invalid signal tuples in human line mode (`B1`: empty tokens, <0, >100, wrong count) -> fail-closed (`invalid_signal_tuple`)
  for (const badLine of [
    '제품A | note:1 | 신호: 90,,88,76,84,87',
    '제품A | note:1 | 신호: ,,,,,',
    '제품A | note:1 | 신호: 120,80,80,80,80,80',
    '제품A | note:1 | 신호: -5,80,80,80,80,80',
    '제품A | note:1 | 신호: 80,80,80'
  ]) {
    const res = parseScoutBatchInput(badLine);
    assert.equal(res.ok, false, `Must reject invalid signal tuple: ${badLine}`);
    assert.equal(res.code, 'invalid_signal_tuple');
  }

  // 6. Invalid signal numbers or non-object `signals` in JSON mode (`B1`: null, bool, "", [], >100, <0, array/string signals) -> fail-closed (`invalid_signal_number`)
  for (const badSignals of [
    null,
    'high',
    [90, 88, 86, 75, 82, 85],
    { practicalUtility: null },
    { practicalUtility: false },
    { practicalUtility: true },
    { practicalUtility: '' },
    { practicalUtility: [] },
    { practicalUtility: 999 },
    { practicalUtility: -10 },
    { practical_utility: 20 }
  ]) {
    const res = parseScoutBatchInput(JSON.stringify([{ name: '제품A', signals: badSignals }]));
    assert.equal(res.ok, false, `Must reject malformed signals: ${JSON.stringify(badSignals)}`);
    assert.equal(res.code, 'invalid_signal_number');
  }

  // 7. > 25 items and invalid signalPreset -> fail-closed
  const over25Lines = Array.from({ length: 26 }, (_, i) => `제품 ${i + 1} | note:src-a-${i} | note:src-b-${i}`).join('\n');
  assert.equal(parseScoutBatchInput(over25Lines).code, 'batch_limit_exceeded');
  assert.equal(parseScoutBatchInput('제품 A | note:a | note:b', { signalPreset: 'hacked_preset' }).code, 'invalid_signal_preset');

  // 8. Closed 18-key JSON (17-key line) discovery allowlist strips ALL privilege/state/commercial keys AND clamps upload mediaRights (`owned` -> `not_required`)
  const jsonClean = parseScoutBatchInput(JSON.stringify([
    {
      name: '실리콘 배수구 캡',
      brand: 'DrainGuard',
      model: 'DG-20',
      variant: '75mm',
      sourceRef: 'note:mfg-dg20',
      corroborationRef: 'note:store-dg20',
      mediaRights: 'owned',
      signals: { problemClarity: 90, demoPotential: 88, practicalUtility: 91, novelty: 75, purchaseIntent: 84, audienceFit: 86 },
      lockedNonCommercialAfterPublish: true,
      maxEpochCostKrw: 999999,
      maxEpochInvocations: 999,
      affiliate: true,
      destinationUrl: 'https://evil.example/link',
      cardNumber: 777,
      workflowState: 'approved',
      personalUse: 'confirmed',
      synthetic: true,
      review: { decision: 'approved' }
    }
  ]));
  assert.equal(jsonClean.ok, true);
  assert.equal(jsonClean.format, 'json');
  const item = jsonClean.items[0];
  assert.equal(item.name, '실리콘 배수구 캡');
  assert.equal(item.mediaRights, 'not_required', 'Untrusted batch paste must not pre-assert owned upload mediaRights');
  for (const strippedKey of [
    'lockedNonCommercialAfterPublish',
    'maxEpochCostKrw',
    'maxEpochInvocations',
    'affiliate',
    'destinationUrl',
    'cardNumber',
    'workflowState',
    'personalUse',
    'synthetic',
    'review'
  ]) {
    assert.equal(strippedKey in item, false, `${strippedKey} must be stripped by closed discovery allowlist`);
  }

  // 9. Human pipe-delimited line format supports spaced/unspaced `[브랜드]` line-1 prefixes (`R2` / `NB-R2-3`), labeled keys, positional sources, and unfabricated 0-source items
  const humanText = [
    '# 주석 줄은 건너뜀',
    '[무아스] 접이식 싱크대 물튐 가드 | 브랜드: KitchenPure | 모델: KP-45 | 옵션: 투명 45cm | 출처1: https://kitchenpure.example/kp45 | 출처2: https://smartstore.naver.com/kp/45 | 왜지금: 설거지 물튐 비교 영상 질문 급증 | 신호: 91,89,88,76,84,87',
    '[무아스]자석 현관 택배 커터 | https://cutter.example/spec | https://smartstore.naver.com/cutter/10',
    '무출처 관찰 메모 아이템'
  ].join('\n');
  const humanParsed = parseScoutBatchInput(humanText, { signalPreset: 'practical_verified' });
  assert.equal(humanParsed.ok, true);
  assert.equal(humanParsed.format, 'lines');
  assert.equal(humanParsed.items.length, 3);
  assert.equal(humanParsed.items[0].name, '[무아스] 접이식 싱크대 물튐 가드');
  assert.equal(humanParsed.items[0].brand, 'KitchenPure');
  assert.equal(humanParsed.items[0].signals.problemClarity, 91);
  assert.equal(humanParsed.items[1].name, '[무아스]자석 현관 택배 커터');
  assert.equal(humanParsed.items[1].sourceRef, 'https://cutter.example/spec');
  assert.deepEqual(humanParsed.items[1].signals, SCOUT_SIGNAL_PRESETS.practical_verified.signals);
  assert.equal(humanParsed.items[2].sourceRef, '');
  assert.equal(humanParsed.items[2].corroborationRef, '');

  for (const [key, sampleText] of Object.entries(SCOUT_BATCH_SAMPLES)) {
    assert.equal(parseScoutBatchInput(sampleText, { signalPreset: 'practical_verified' }).ok, true, `Sample ${key} must parse cleanly`);
  }
});

test('Web Studio structure, single-row label caption, banned_terms compliance, surface allowlist isolation (local_dev/combined 200 vs public_showcase 403), and live HTTP E2E (sqlite & json)', async (t) => {
  const [html, css, appJs] = await Promise.all([
    readFile(path.join(repoRoot, 'apps/web/index.html'), 'utf8'),
    readFile(path.join(repoRoot, 'apps/web/styles.css'), 'utf8'),
    readFile(path.join(repoRoot, 'apps/web/app.js'), 'utf8')
  ]);

  for (const requiredId of [
    'open-add-candidate',
    'capture-tab-manual',
    'capture-tab-scout',
    'candidate-form',
    'scout-intake-form',
    'scout-signal-preset',
    'scout-batch-input',
    'scout-sample-practical',
    'scout-sample-mixed',
    'scout-intake-submit',
    'scout-intake-result'
  ]) {
    assert.match(html, new RegExp(`id="${requiredId}"`), `index.html missing #${requiredId}`);
  }
  // B2.1: inline `<code>|</code>` must stay wrapped inside `.label-caption` so `.form-stack label { display: grid }` never splits it across 3 rows
  assert.match(html, /<label for="scout-batch-input"><span class="label-caption">[^<]*<code>\|<\/code>[^<]*<\/span>/);
  for (const banned of ['엔티티 서브밋', '모달 디스패치', '초개인화', '올인원', '심리스', '차세대', 'CSPRNG']) {
    assert.equal(html.includes(banned), false, `index.html must not expose banned/jargon term: ${banned}`);
  }
  assert.doesNotMatch(appJs, /localStorage|sessionStorage/);
  assert.doesNotMatch(appJs, /result\.errorMessage/);
  assert.match(appJs, /clearScoutIntakeFeedback/);
  assert.match(appJs, /errorToKorean\(result\.result\)/);
  assert.match(css, /\.capture-mode-tabs/);
  assert.match(css, /\.scout-gate-strip/);
  assert.match(css, /\.scout-triage-grid/);

  // 1. Public showcase surface MUST block `/apps/web/scout-batch-parser.js` (`403`)
  const pubDir = await mkdtemp(path.join(os.tmpdir(), 'ts-slice-p-pub-'));
  const pubServer = createThreadScoutServer({
    dataDir: pubDir,
    surfaceMode: 'public_showcase',
    bindHost: '127.0.0.1'
  });
  await new Promise((resolve) => pubServer.listen(0, '127.0.0.1', resolve));
  const pubBase = `http://127.0.0.1:${pubServer.address().port}`;
  t.after(async () => {
    await new Promise((resolve) => pubServer.close(resolve));
    await rm(pubDir, { recursive: true, force: true });
  });
  const pubParserRes = await fetch(`${pubBase}/apps/web/scout-batch-parser.js`);
  assert.equal(pubParserRes.status, 403, 'Operator parser module must return 403 on public_showcase surface');

  // 2. Combined operator surface MUST serve `/apps/web/scout-batch-parser.js` (`200`)
  const combDir = await mkdtemp(path.join(os.tmpdir(), 'ts-slice-p-comb-'));
  const combToken = 'slice-p-combined-operator-token-123456';
  const combServer = createThreadScoutServer({
    dataDir: combDir,
    surfaceMode: 'combined',
    bindHost: '127.0.0.1',
    operatorToken: combToken
  });
  await new Promise((resolve) => combServer.listen(0, '127.0.0.1', resolve));
  const combBase = `http://127.0.0.1:${combServer.address().port}`;
  t.after(async () => {
    await new Promise((resolve) => combServer.close(resolve));
    await rm(combDir, { recursive: true, force: true });
  });
  const combParserRes = await fetch(`${combBase}/apps/web/scout-batch-parser.js`, {
    headers: { authorization: `Bearer ${combToken}` }
  });
  assert.equal(combParserRes.status, 200, 'Combined operator surface must serve scout-batch-parser.js');

  // 3. Full E2E across both `sqlite` and `json` stores
  for (const storageMode of ['sqlite', 'json']) {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), `ts-slice-p-${storageMode}-`));
    const server = createThreadScoutServer({
      dataDir,
      storageMode,
      surfaceMode: 'local_dev',
      bindHost: '127.0.0.1'
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    t.after(async () => {
      await new Promise((resolve) => server.close(resolve));
      await rm(dataDir, { recursive: true, force: true });
    });

    const staticRes = await fetch(`${baseUrl}/apps/web/scout-batch-parser.js`);
    assert.equal(staticRes.status, 200);
    assert.match(staticRes.headers.get('content-type') ?? '', /javascript/);

    const parsed = parseScoutBatchInput(SCOUT_BATCH_SAMPLES.mixed_triage, { signalPreset: 'practical_verified' });
    assert.equal(parsed.ok, true);

    const cmdRes = await fetch(`${baseUrl}/api/commands`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: baseUrl },
      body: JSON.stringify({
        command: 'run_scout_intake',
        requestId: `req-slice-p-ui-${storageMode}`,
        payload: { items: parsed.items }
      })
    });
    assert.equal(cmdRes.status, 200);
    const body = await cmdRes.json();
    assert.equal(body.acceptedCount, 2);
    assert.equal(body.rejectedCount, 2);
    assert.equal(body.suppressedDuplicateCount, 0);

    const firstId = body.acceptedCandidateIds[0];
    const allPool = [...body.today.candidates, ...(body.today.excluded ?? [])];
    const promoted = allPool.find((c) => c.id === firstId);
    assert.ok(promoted);
    assert.equal(promoted.mediaRights, 'not_required');
    const prepRes = await fetch(`${baseUrl}/api/commands`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: baseUrl },
      body: JSON.stringify({
        command: 'prepare_for_approval',
        requestId: `req-slice-p-prep-${storageMode}`,
        candidateId: promoted.id,
        expectedRevision: promoted.revision,
        payload: {}
      })
    });
    assert.equal(prepRes.status, 200);
    const prepBody = await prepRes.json();
    assert.equal(prepBody.pipelineStatus, 'ready_for_human_approval');
  }
});
