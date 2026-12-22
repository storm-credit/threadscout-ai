import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  AGENT_IDS,
  AGENT_REGISTRY,
  DETERMINISTIC_SERVICES,
  SPECIALIST_AGENTS,
  VALID_AGENT_BOUNDARY_BASES,
  VALID_AGENT_KINDS,
  validateAgentRegistry
} from '../packages/orchestra/src/agent-registry.mjs';
import { validateAgentArtifact } from '../packages/orchestra/src/contracts.mjs';
import { validateArtifactSchema } from '../packages/orchestra/src/schemas.mjs';
import { createToolBroker } from '../packages/orchestra/src/tool-broker.mjs';
import { createOrchestraToolHandlers } from '../packages/orchestra/src/research-tools.mjs';
import {
  DEFAULT_MICRO_KRW_PER_CHAR,
  createLifecycleBudgetTracker,
  createReplayModelRuntime
} from '../packages/orchestra/src/model-runtime.mjs';
import { createSinbakReplayHandlers } from '../packages/orchestra/src/replay-fixtures.mjs';
import { executeWithModelRuntime } from '../packages/orchestra/src/executor.mjs';
import { evaluateAgentActionSpace } from '../scripts/check-governance-and-floor.mjs';
import { createThreadScoutServer } from '../apps/web/server.mjs';
import { createInitialApplicationState, applyCommandToState } from '../apps/web/application-state.mjs';
import { createStateBackupEnvelope, validateAndMergeRestoredState } from '../packages/core/src/state-backup-service.mjs';
import { canonicalStringify, sha256 } from '../packages/orchestra/src/versioning.mjs';

test('Elastic boundary-governed roster: closes kind partition, verified_action_space_reduction parent check, and price-ownership ban', () => {
  assert.equal('STRATEGIST' in AGENT_IDS, false, 'viewpoint-only strategist role must be merged into writer');
  assert.deepEqual(VALID_AGENT_KINDS, ['controller', 'specialist']);
  assert.ok(VALID_AGENT_BOUNDARY_BASES.includes('verified_action_space_reduction'));
  assert.ok(VALID_AGENT_BOUNDARY_BASES.includes('independent_critique'));
  assert.equal(SPECIALIST_AGENTS.length, 4);
  assert.deepEqual(SPECIALIST_AGENTS.map((a) => a.id), ['scout', 'verifier', 'writer', 'guardian']);
  assert.ok(DETERMINISTIC_SERVICES.some((s) => s.id === 'guardian_gate'), '16-rule decidable checks must be registered as deterministic guardian_gate');

  const controller = AGENT_REGISTRY.find((a) => a.id === AGENT_IDS.ORCHESTRATOR);
  assert.equal(controller.kind, 'controller');
  assert.equal(controller.decisionMode, 'deterministic_router');
  assert.equal(controller.modelChoices, 0);

  // Elastic count proof: 3 specialists AND 5 specialists BOTH pass when boundaryBasis & <= 5 tools hold
  const threeSpecialists = AGENT_REGISTRY.filter((a) => a.id !== AGENT_IDS.SCOUT);
  const check3 = evaluateAgentActionSpace({
    registry: threeSpecialists,
    validation: validateAgentRegistry(threeSpecialists)
  });
  assert.equal(check3.ok, true, `3-specialist elastic roster must pass: ${check3.errors.join(' | ')}`);

  const fiveSpecialists = [
    ...AGENT_REGISTRY,
    {
      id: 'sandbox_media_inspector',
      order: 6,
      nameKo: '격리 미디어 검증기',
      nameEn: 'Sandbox Media Inspector',
      kind: 'specialist',
      boundaryBasis: ['separate_tools_or_permissions', 'verified_action_space_reduction'],
      mission: '격리된 권한으로 로컬 미디어 메타데이터만 검사한다.',
      owns: ['media_exif_check'],
      receives: ['media_records'],
      produces: ['media_audit'],
      allowedTools: ['inspect_raster_header', 'strip_exif_gps'],
      forbiddenActions: ['publish_external'],
      stopConditions: ['corrupt_media'],
      handoffTo: [AGENT_IDS.ORCHESTRATOR]
    }
  ];
  const check5 = evaluateAgentActionSpace({
    registry: fiveSpecialists,
    validation: validateAgentRegistry(fiveSpecialists)
  });
  assert.equal(check5.ok, true, `5-specialist elastic roster must pass: ${check5.errors.join(' | ')}`);

  // Known-bad 1 (UT-01): unclosed `kind: 'viewpoint'` MUST fail closed in both validateAgentRegistry and evaluateAgentActionSpace
  const badUnclosedKind = [
    ...AGENT_REGISTRY,
    {
      id: 'strategist_ghost',
      order: 7,
      kind: 'viewpoint',
      boundaryBasis: [],
      mission: '관점 추가',
      owns: ['angles'],
      receives: ['evidence_packet'],
      produces: ['angle_briefs'],
      allowedTools: ['read_verified_evidence'],
      forbiddenActions: ['publish_external'],
      stopConditions: ['none'],
      handoffTo: ['writer']
    }
  ];
  assert.equal(validateAgentRegistry(badUnclosedKind).ok, false);
  assert.equal(evaluateAgentActionSpace({ registry: badUnclosedKind }).ok, false);

  // Known-bad 2 (UT-02): viewpoint-only `boundaryBasis: []` OR sole `verified_action_space_reduction` under 0-choice parent MUST fail closed
  const badSoleActionSpaceUnderDeterministicParent = [
    ...AGENT_REGISTRY,
    {
      id: 'tone_polisher',
      order: 7,
      nameKo: '문체 윤문가',
      nameEn: 'Tone Polisher',
      kind: 'specialist',
      boundaryBasis: ['verified_action_space_reduction'],
      mission: '관점만 추가하는 역할',
      owns: ['style'],
      receives: ['draft_bundle'],
      produces: ['polished_draft'],
      allowedTools: ['read_tone_examples'],
      forbiddenActions: ['publish_external'],
      stopConditions: ['none'],
      handoffTo: [AGENT_IDS.ORCHESTRATOR]
    }
  ];
  const soleCheck = evaluateAgentActionSpace({ registry: badSoleActionSpaceUnderDeterministicParent });
  assert.equal(soleCheck.ok, false);
  assert.ok(soleCheck.errors.some((e) => /verified_action_space_reduction/i.test(e)));

  // Known-bad 3 (UT-03): dedicated price agent disguised without 'price' in id (`deal_watcher` owning `price_stock_seller_snapshot`) OR `pricing_bot` MUST fail closed
  const badDisguisedPriceAgent = [
    ...AGENT_REGISTRY,
    {
      id: 'deal_watcher',
      order: 7,
      kind: 'specialist',
      boundaryBasis: ['different_evidence_regime'],
      mission: '가격 변동 추적',
      owns: ['price_stock_seller_snapshot'],
      receives: ['candidate_set'],
      produces: ['deal_packet'],
      allowedTools: ['price_stock_snapshot'],
      forbiddenActions: ['publish_external'],
      stopConditions: ['none'],
      handoffTo: [AGENT_IDS.ORCHESTRATOR]
    }
  ];
  assert.equal(validateAgentRegistry(badDisguisedPriceAgent).ok, false);
  assert.equal(evaluateAgentActionSpace({ registry: badDisguisedPriceAgent }).ok, false);

  const badPricingId = [
    ...AGENT_REGISTRY,
    {
      id: 'pricing_bot',
      order: 7,
      kind: 'specialist',
      boundaryBasis: ['different_evidence_regime'],
      mission: '가격 추적',
      owns: ['discount_check'],
      receives: ['candidate_set'],
      produces: ['deal_packet'],
      allowedTools: ['listing_lookup'],
      forbiddenActions: ['publish_external'],
      stopConditions: ['none'],
      handoffTo: [AGENT_IDS.ORCHESTRATOR]
    }
  ];
  assert.equal(validateAgentRegistry(badPricingId).ok, false);
  assert.equal(evaluateAgentActionSpace({ registry: badPricingId }).ok, false);
});

test('Orchestra unification: 0 controller LLM calls, calibrated positive+negative 18-tool ToolBroker handlers, angle distinctness, unified 1,200 micro-KRW/char rate, and elastic backup restore', async () => {
  // 1. Deterministic controller executes 0 model invocations; non-specialists rejected in ModelRuntime.invoke
  const runtime = createReplayModelRuntime({ replays: createSinbakReplayHandlers() });
  await assert.rejects(
    () => runtime.invoke({ agentId: AGENT_IDS.ORCHESTRATOR, runId: 'run-reject-ctrl', input: {} }),
    /not an invocable model specialist/i
  );
  const execResult = await executeWithModelRuntime({
    runtime,
    objective: '실용 신박템 발굴부터 4관점·4초안·독립 검수까지 실행',
    runId: 'run-slice-o-unified'
  });
  assert.equal(execResult.run.status, 'completed_local_only');
  assert.deepEqual(execResult.modelReceipts.map((r) => r.agentId), ['scout', 'verifier', 'writer', 'guardian']);

  const validBundle = execResult.run.artifacts.draft_bundle;
  assert.equal(validBundle.angles.length, 4);
  assert.equal(validBundle.drafts.length, 4);

  // UT-04: duplicate angle goals/hooks or disjoint draft angleIds MUST fail both contract and schema validators
  const dupHookBundle = structuredClone(validBundle);
  dupHookBundle.angles[1].hook = dupHookBundle.angles[0].hook;
  assert.equal(validateAgentArtifact(AGENT_IDS.WRITER, dupHookBundle).ok, false);
  assert.equal(validateArtifactSchema(AGENT_IDS.WRITER, dupHookBundle).ok, false);

  const disjointDraftBundle = structuredClone(validBundle);
  disjointDraftBundle.drafts = disjointDraftBundle.drafts.map((d, idx) => ({ ...d, angleId: `unmapped-${idx}` }));
  assert.equal(validateAgentArtifact(AGENT_IDS.WRITER, disjointDraftBundle).ok, false);
  assert.equal(validateArtifactSchema(AGENT_IDS.WRITER, disjointDraftBundle).ok, false);

  // 2. All 18 declared specialist tools execute through ToolBroker AND Guardian's 5 tools pass clean drafts & fail known-bad violations (BF-03 / UT-06)
  const verifiedPacket = execResult.run.artifacts.evidence_packet;
  const handlersWithPacket = createOrchestraToolHandlers({ evidencePacket: verifiedPacket });
  const broker = createToolBroker({ handlers: handlersWithPacket });
  let testedTools = 0;
  for (const specialist of SPECIALIST_AGENTS) {
    for (const toolName of specialist.allowedTools) {
      const out = await broker.invoke({
        agentId: specialist.id,
        toolName,
        input: {
          query: '물튐',
          topic: '주방',
          productQuery: '물튐',
          records: [],
          sourceIds: ['fixture:listing-sink-guard'],
          drafts: validBundle.drafts.map((d) => ({ ...d, disclosure: '' }))
        }
      });
      assert.notEqual(out, undefined, `${specialist.id}.${toolName} must return defined output`);
      if (specialist.id === AGENT_IDS.GUARDIAN) {
        assert.equal(out.ok, true, `Guardian ${toolName} must return ok=true on clean verified drafts`);
      }
      testedTools += 1;
    }
  }
  assert.equal(testedTools, 18, 'All 18 specialist tools (4+5+4+5) must execute through ToolBroker');

  // Known-bad negative checks on all 5 Guardian tools + fail-closed default when evidencePacket is absent
  const bareBroker = createToolBroker({ handlers: createOrchestraToolHandlers() });
  const failClosedRights = await bareBroker.invoke({
    agentId: AGENT_IDS.GUARDIAN,
    toolName: 'rights_record_check',
    input: { drafts: [{ id: 'd1', text: '물튐 가드 크기 비교입니다.' }] }
  });
  assert.equal(failClosedRights.ok, false, 'Without evidencePacket or resolved rights, rights_record_check must fail closed');

  const badClaimOut = await broker.invoke({
    agentId: AGENT_IDS.GUARDIAN,
    toolName: 'claim_evidence_check',
    input: { drafts: [{ id: 'd-bad-claim', text: '정상 설명입니다.', claimIds: ['nonexistent-claim-999'] }] }
  });
  assert.equal(badClaimOut.ok, false);

  const badDupOut = await broker.invoke({
    agentId: AGENT_IDS.GUARDIAN,
    toolName: 'duplicate_check',
    input: {
      drafts: [
        { id: 'd1', text: '싱크대 앞에 펼쳐서 물튐을 막고 접어서 보관하는 실리콘 가드 구조 비교입니다.' },
        { id: 'd2', text: '싱크대 앞에 펼쳐서 물튐을 막고 접어서 보관하는 실리콘 가드 구조 비교입니다.' }
      ]
    }
  });
  assert.equal(badDupOut.ok, false);

  const badPolicyOut = await broker.invoke({
    agentId: AGENT_IDS.GUARDIAN,
    toolName: 'policy_check',
    input: { drafts: [{ id: 'd-firsthand', text: '제가 직접 써봤는데 한 달 동안 매일 사용해보니 정말 편했습니다.' }] }
  });
  assert.equal(badPolicyOut.ok, false);

  const badDisclosureOut = await broker.invoke({
    agentId: AGENT_IDS.GUARDIAN,
    toolName: 'disclosure_check',
    input: {
      affiliate: true,
      affiliateNetwork: 'coupang_partners',
      disclosure: '',
      drafts: [{ id: 'd-nodisc', text: '대가성 고지 없이 상업 제휴 링크를 유도하는 본문입니다.' }]
    }
  });
  assert.equal(badDisclosureOut.ok, false);

  // 3. Unified 1,200 micro-KRW/char budget rate across model-runtime and application-state
  assert.equal(DEFAULT_MICRO_KRW_PER_CHAR, 1200);
  const tracker = createLifecycleBudgetTracker();
  const tracked = tracker.recordSpend('cand-rate', 1, { inputChars: 1000, outputChars: 0 });
  const appState = createInitialApplicationState();
  const ready = appState.candidates.find((c) => c.workflowState === 'evidence_ready');
  const beforeMicro = ready.epochBudget?.costMicroKrw ?? 0;
  applyCommandToState(appState, {
    command: 'request_strategies',
    requestId: 'req-rate-parity',
    candidateId: ready.id,
    expectedRevision: ready.revision,
    payload: {}
  });
  const deltaMicro = ready.epochBudget.costMicroKrw - beforeMicro;
  assert.equal(tracked.snapshot.costMicroKrw, 1_200_000);
  assert.equal(deltaMicro % DEFAULT_MICRO_KRW_PER_CHAR, 0);

  // 4. Legacy `fixedAgentCount: 6` (without specialistCount) AND large elastic `fixedAgentCount: 18` backups both restore cleanly (UT-07 / NB-01)
  const currentBackup = createStateBackupEnvelope(createInitialApplicationState(), { exportedAt: '2026-12-22T09:00:00.000Z' });
  const legacyData = { ...currentBackup.data, fixedAgentCount: 6 };
  delete legacyData.specialistCount;
  const legacyEnvelope = {
    ...currentBackup,
    data: legacyData,
    checksumSha256: sha256(canonicalStringify(legacyData))
  };
  assert.equal(
    validateAndMergeRestoredState(legacyEnvelope, createInitialApplicationState(), { now: '2026-12-22T09:05:00.000Z' }).ok,
    true
  );

  const largeElasticData = { ...currentBackup.data, fixedAgentCount: 18, specialistCount: 17 };
  const largeElasticEnvelope = {
    ...currentBackup,
    data: largeElasticData,
    checksumSha256: sha256(canonicalStringify(largeElasticData))
  };
  assert.equal(
    validateAndMergeRestoredState(largeElasticEnvelope, createInitialApplicationState(), { now: '2026-12-22T09:05:00.000Z' }).ok,
    true
  );
});

for (const storageMode of ['sqlite', 'json']) {
  test(`Live HTTP E2E (${storageMode}): fail-closed run_scout_intake, sequential intra-batch dedupe, idempotent replay/409, CAS 409, request_copy_bundle, and 3-stage prepare_for_approval`, async (t) => {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), `ts-slice-o-${storageMode}-`));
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

    const batchPayload = {
      command: 'run_scout_intake',
      requestId: `req-scout-batch-${storageMode}-01`,
      payload: {
        items: [
          // (1) Practical item A1 (also attempts privilege injection which must be stripped!)
          {
            name: '실리콘 배수구 트랩 역류방지 캡 75mm',
            brand: 'DrainGuard',
            model: 'DG-20',
            variant: '표준 75mm',
            sourceRef: 'note:manufacturer-dg20',
            sourceOrigin: 'manufacturer_page',
            corroborationRef: 'note:store-dg20',
            corroborationOrigin: 'marketplace_listing',
            whyNow: '장마철 욕실 배수구 냄새·벌레 차단 질문 급증',
            readerValue: '타공 없이 배수구 규격만 맞으면 10초 설치 가능',
            signals: { problemClarity: 92, demoPotential: 88, practicalUtility: 90, novelty: 74, purchaseIntent: 85, audienceFit: 88 },
            lockedNonCommercialAfterPublish: true,
            maxEpochCostKrw: 999999,
            maxEpochInvocations: 999
          },
          // (2) Exact duplicate A2 in the same batch -> A1 MUST survive, A2 MUST be exact-duplicate suppressed
          {
            name: '실리콘 배수구 트랩 역류방지 캡 75mm 중복관찰',
            brand: 'DrainGuard',
            model: 'DG-20',
            variant: '표준 75mm',
            sourceRef: 'note:another-dg20-a',
            corroborationRef: 'note:another-dg20-b',
            signals: { problemClarity: 85, demoPotential: 84, practicalUtility: 86, novelty: 70, purchaseIntent: 80, audienceFit: 82 }
          },
          // (3) Empty zero-source / zero-signal observation -> MUST fail closed (rejected), never fabricated
          {
            name: '무출처 빈 관찰 아이템'
          },
          // (4) Gimmick-only item -> MUST be rejected by Scout 6-signal gate
          {
            name: 'LED 무지개 불빛 장식용 가짜 수도꼭지',
            sourceRef: 'note:gimmick-1',
            corroborationRef: 'note:gimmick-2',
            whyNow: '신기해 보이는 영상',
            readerValue: '별도 실용 기능 없음',
            signals: { problemClarity: 20, demoPotential: 85, practicalUtility: 15, novelty: 95, purchaseIntent: 25, audienceFit: 30 },
            flags: { gimmickOnly: true }
          },
          // (5) Fuzzy pair B1 (first) -> stays clean `verification_needed`
          {
            name: '자석 부착 현관문 택배 박스 개봉 커터',
            sourceRef: 'note:cutter-b1-a',
            corroborationRef: 'note:cutter-b1-b',
            identityConfidence: 0.8,
            signals: { problemClarity: 84, demoPotential: 86, practicalUtility: 84, novelty: 75, purchaseIntent: 80, audienceFit: 82 }
          },
          // (6) Fuzzy pair B2 (second, identical normalized name without brand/model conflict) -> ONLY B2 enters `duplicate_review` against B1
          {
            name: '자석 부착 현관문 택배 박스 개봉 커터',
            sourceRef: 'note:cutter-b2-a',
            corroborationRef: 'note:cutter-b2-b',
            identityConfidence: 0.8,
            signals: { problemClarity: 83, demoPotential: 85, practicalUtility: 83, novelty: 74, purchaseIntent: 79, audienceFit: 81 }
          }
        ]
      }
    };

    const scoutRes = await fetch(`${baseUrl}/api/commands`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: baseUrl },
      body: JSON.stringify(batchPayload)
    });
    assert.equal(scoutRes.status, 200);
    const scoutBody = await scoutRes.json();
    assert.deepEqual(scoutBody.orchestrationReceipt.route, ['orchestrator', 'scout', 'orchestrator']);
    assert.equal(scoutBody.acceptedCount, 3, 'A1, B1, and B2 survive (B2 in duplicate_review)');
    assert.equal(scoutBody.rejectedCount, 2, 'Empty zero-source item and gimmick item must both reject');
    assert.equal(scoutBody.suppressedDuplicateCount, 1, 'A2 exact duplicate must be suppressed sequentially');
    assert.equal(
      scoutBody.acceptedCount + scoutBody.rejectedCount + scoutBody.suppressedDuplicateCount,
      batchPayload.payload.items.length
    );

    // Idempotent replay with identical requestId + payload returns 200 with idempotentReplay=true and identical counts
    const replayRes = await fetch(`${baseUrl}/api/commands`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: baseUrl },
      body: JSON.stringify(batchPayload)
    });
    assert.equal(replayRes.status, 200);
    const replayBody = await replayRes.json();
    assert.equal(replayBody.idempotentReplay, true);
    assert.equal(replayBody.acceptedCount, 3);
    assert.equal(replayBody.rejectedCount, 2);
    assert.equal(replayBody.suppressedDuplicateCount, 1);

    // Reusing the same requestId with a different payload returns 409 idempotency_key_reused
    const conflictIdempRes = await fetch(`${baseUrl}/api/commands`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: baseUrl },
      body: JSON.stringify({
        ...batchPayload,
        payload: { items: [{ name: '다른 요청 페이로드' }] }
      })
    });
    assert.equal(conflictIdempRes.status, 409);
    assert.equal((await conflictIdempRes.json()).error, 'idempotency_key_reused');

    const allToday = [...scoutBody.today.candidates, ...(scoutBody.today.excluded ?? [])];
    const [a1Id, b1Id, b2Id] = scoutBody.acceptedCandidateIds;
    const promotedA1 = allToday.find((c) => c.id === a1Id);
    const promotedB1 = allToday.find((c) => c.id === b1Id);
    const promotedB2 = allToday.find((c) => c.id === b2Id);

    assert.ok(promotedA1 && promotedB1 && promotedB2);
    assert.equal(promotedA1.name, '실리콘 배수구 트랩 역류방지 캡 75mm', 'First item A1 must survive exact-dup pair');
    assert.equal(promotedA1.sourceMode, 'scout_discovered');
    assert.equal(promotedA1.provenance[0].sourceMode, 'scout_discovered');
    assert.equal(promotedA1.lockedNonCommercialAfterPublish, false, 'Untrusted lock privilege flag must be stripped');
    assert.equal(promotedA1.epochBudget.maxCostKrw, 150, 'Untrusted budget ceiling override must be stripped');
    assert.equal(promotedA1.epochBudget.invocations, 1, 'Scout intake must charge 1 specialist invocation');
    assert.ok(promotedA1.epochBudget.costMicroKrw > 0);

    assert.equal(promotedB1.workflowState, 'verification_needed', 'First fuzzy item B1 must remain clean');
    assert.equal(promotedB2.workflowState, 'duplicate_review', 'Only second fuzzy item B2 enters duplicate_review');
    assert.equal(promotedB2.duplicateAssessment.matchedCandidate.candidateId, promotedB1.id);

    // CAS revision check: stale expectedRevision returns 409 version_conflict
    const casConflictRes = await fetch(`${baseUrl}/api/commands`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: baseUrl },
      body: JSON.stringify({
        command: 'prepare_for_approval',
        requestId: `req-cas-conflict-${storageMode}`,
        candidateId: promotedA1.id,
        expectedRevision: promotedA1.revision + 99,
        payload: {}
      })
    });
    assert.equal(casConflictRes.status, 409);

    // Direct `request_copy_bundle` verification after `request_verification` + full 3-stage `prepare_for_approval`
    const prepRes = await fetch(`${baseUrl}/api/commands`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: baseUrl },
      body: JSON.stringify({
        command: 'prepare_for_approval',
        requestId: `req-scout-to-prep-${storageMode}`,
        candidateId: promotedA1.id,
        expectedRevision: promotedA1.revision,
        payload: {
          verifiedPros: ['75mm 표준 배수구 무공구 장착', '실리콘 개폐막 세척 용이'],
          verifiedLimitation: '비규격 일체형 배수구에는 장착 불가',
          mediaRights: 'not_required'
        }
      })
    });
    assert.equal(prepRes.status, 200);
    const prepBody = await prepRes.json();
    assert.equal(prepBody.pipelineStatus, 'ready_for_human_approval');
    assert.deepEqual(prepBody.completedStages, ['verifier', 'writer', 'guardian']);
    assert.deepEqual(prepBody.orchestrationReceipt.route, [
      'orchestrator', 'verifier', 'orchestrator',
      'writer', 'orchestrator',
      'guardian', 'orchestrator'
    ]);

    const afterPrepPool = [...prepBody.today.candidates, ...(prepBody.today.excluded ?? [])];
    const readyA1 = afterPrepPool.find((c) => c.id === promotedA1.id);
    const copyBundleRes = await fetch(`${baseUrl}/api/commands`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: baseUrl },
      body: JSON.stringify({
        command: 'request_copy_bundle',
        requestId: `req-direct-copy-bundle-${storageMode}`,
        candidateId: readyA1.id,
        expectedRevision: readyA1.revision,
        payload: {}
      })
    });
    assert.equal(copyBundleRes.status, 200);
    const copyBundleBody = await copyBundleRes.json();
    assert.deepEqual(copyBundleBody.orchestrationReceipt.route, ['orchestrator', 'writer', 'orchestrator']);
  });
}
