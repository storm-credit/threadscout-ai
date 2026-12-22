import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  AGENT_IDS,
  AGENT_REGISTRY,
  SPECIALIST_AGENTS,
  validateAgentRegistry
} from '../../packages/orchestra/src/agent-registry.mjs';
import { DEFAULT_MICRO_KRW_PER_CHAR } from '../../packages/orchestra/src/model-runtime.mjs';
import { scoreSinbakCandidate } from '../../packages/orchestra/src/niche-profile.mjs';
import { buildVersionManifest, canonicalStringify, sha256 } from '../../packages/orchestra/src/versioning.mjs';
import {
  MATCH_STATE_LABELS_KO,
  VERIFIER_DECISION_LABELS_KO,
  decideMatchState,
  decideVerifierDecision,
  wordingRuleFor
} from '../../packages/core/src/product-matching.mjs';
import { GUARDIAN_CHECK_KEYS, runGuardianChecks } from '../../packages/core/src/guardian-checks.mjs';
import {
  DISCOVERY_MEDIA_STATES,
  ISSUE_SOURCE_GRADES,
  PRODUCT_RELATION_GRADES,
  PUBLICATION_MEDIA_RIGHTS,
  evaluateIssueProductDecision,
  resolveMediaPublicationFallback
} from '../../packages/core/src/issue-media-governance.mjs';
import {
  AFFILIATE_NETWORKS,
  DEFAULT_DISCLOSURE_BY_NETWORK,
  buildAffiliateMapping,
  estimateNetYieldKrw
} from '../../packages/core/src/affiliate-yield-service.mjs';
import {
  evaluateShowcaseCardExpiry,
  formatCardNumber,
  projectPublicShowcaseCard
} from '../../packages/core/src/public-showcase-projector.mjs';
import {
  DRAFT_TONES,
  buildKoreanDraftTexts,
  buildKoreanStrategyAngles,
  parseStructuredIdentitySnippet
} from '../../packages/core/src/korean-copy-engine.mjs';
import {
  SCHEDULE_STATES,
  computeApprovalHash,
  createThreadsPublisherRegistry
} from '../../packages/core/src/threads-publisher-service.mjs';
import {
  buildLearningSummary,
  createOutcomeSnapshot
} from '../../packages/core/src/analytics-learning-service.mjs';
import {
  MAX_BACKUP_CANDIDATES,
  RESET_CONFIRM_PHRASE,
  buildUpdatedSafetyLedger,
  computeWorkingConsumedApprovalHashes,
  createEmptySafetyLedger,
  evaluateProtectedOperationalData,
  validateAndMergeRestoredState
} from '../../packages/core/src/state-backup-service.mjs';
import {
  buildApprovedExportBundle,
  buildCandidateProvenance
} from '../../packages/core/src/provenance-lineage.mjs';
import { fenceUntrustedPayload } from '../../packages/orchestra/src/passive-data-fencer.mjs';
import {
  DUPLICATE_STATES,
  assessCandidateDuplicate
} from './candidate-dedupe.mjs';
import {
  evaluateEvidenceReadiness,
  evaluateFreshness,
  evaluateRisk,
  scoreOwnerSuppliedCandidate,
  selectFirstScreen
} from '../../packages/core/src/candidate-ranking.mjs';

export const APPLICATION_STATE_VERSION = 1;
export const EXTERNAL_PUBLISHING_ENABLED = false;

const SAFE_MEDIA_RIGHTS = new Set([
  'owned',
  'user_owned',
  'licensed',
  'explicitly_licensed',
  'platform_embed_only',
  'link_only',
  'analysis_only',
  'not_required'
]);
const MEDIA_RIGHTS = new Set(PUBLICATION_MEDIA_RIGHTS);
const ISSUE_SOURCE_SET = new Set(ISSUE_SOURCE_GRADES);
const PRODUCT_RELATION_SET = new Set(PRODUCT_RELATION_GRADES);
const DISCOVERY_MEDIA_SET = new Set(DISCOVERY_MEDIA_STATES);
const PERSONAL_USE = new Set(['confirmed', 'not_confirmed']);
const REVIEW_DECISIONS = new Set(['approved', 'held', 'rejected']);
const FIRST_HAND_PATTERN = /(직접\s*)?(써보니|사용해보니|써\s*봤|사용해\s*봤|제가\s*써|내가\s*써)/;
const ENDORSEMENT_PATTERN = /(연예인|유명인|방송인|셀럽).{0,18}(추천|픽|쓴다|사용한다)|추천한\s*제품|픽한\s*제품/;
const MAX_COMMAND_HISTORY = 100;
const DISCLOSURE_REQUIRED_MESSAGE = '제휴 링크를 쓰려면 검토할 고지 문구가 필요합니다.';

export class ApplicationCommandError extends Error {
  constructor(message, { code = 'command_error', statusCode = 400, details = null } = {}) {
    super(message);
    this.name = 'ApplicationCommandError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export class VersionConflictError extends ApplicationCommandError {
  constructor(candidate, expectedRevision) {
    super(`Expected revision ${expectedRevision}; current revision is ${candidate.revision}.`, {
      code: 'version_conflict',
      statusCode: 409,
      details: { candidateId: candidate.id, expectedRevision, currentRevision: candidate.revision }
    });
    this.name = 'VersionConflictError';
  }
}

function nowIso(clock) {
  return (clock?.() ?? new Date()).toISOString();
}

function cleanString(value, { max = 1000, required = false, label = 'value' } = {}) {
  const text = String(value ?? '').trim().replace(/\u0000/g, '');
  if (required && !text) {
    throw new ApplicationCommandError(`${label} is required.`, {
      code: 'invalid_input', statusCode: 422, details: { field: label, rule: 'required' }
    });
  }
  return text.slice(0, max);
}

function safeMediaRights(value) {
  const normalized = cleanString(value || 'unknown', { max: 32 });
  if (!MEDIA_RIGHTS.has(normalized)) {
    throw new ApplicationCommandError('mediaRights is invalid.', {
      code: 'invalid_input', statusCode: 422, details: { field: 'mediaRights', rule: 'invalid' }
    });
  }
  return normalized;
}

function safePersonalUse(value) {
  const normalized = cleanString(value || 'not_confirmed', { max: 32 });
  if (!PERSONAL_USE.has(normalized)) {
    throw new ApplicationCommandError('personalUse is invalid.', {
      code: 'invalid_input', statusCode: 422, details: { field: 'personalUse', rule: 'invalid' }
    });
  }
  return normalized;
}

function safeIssueSourceGrade(value) {
  const normalized = cleanString(value || 'none', { max: 16 });
  if (!ISSUE_SOURCE_SET.has(normalized)) {
    throw new ApplicationCommandError('issueSourceGrade is invalid.', {
      code: 'invalid_input', statusCode: 422, details: { field: 'issueSourceGrade', rule: 'invalid' }
    });
  }
  return normalized;
}

function safeProductRelationGrade(value) {
  const normalized = cleanString(value || 'none', { max: 16 });
  if (!PRODUCT_RELATION_SET.has(normalized)) {
    throw new ApplicationCommandError('productRelationGrade is invalid.', {
      code: 'invalid_input', statusCode: 422, details: { field: 'productRelationGrade', rule: 'invalid' }
    });
  }
  return normalized;
}

function safeDiscoveryMediaState(value) {
  const normalized = cleanString(value || 'none', { max: 40 });
  if (!DISCOVERY_MEDIA_SET.has(normalized)) {
    throw new ApplicationCommandError('discoveryMediaState is invalid.', {
      code: 'invalid_input', statusCode: 422, details: { field: 'discoveryMediaState', rule: 'invalid' }
    });
  }
  return normalized;
}

/**
 * Collect the owner's references as sources with declared origins.
 *
 * Independence is what makes corroboration mean anything (AT-40, BS-15), and the
 * only way to know two references are independent is for the owner to say where each
 * came from. Two references from the same origin remain one piece of evidence.
 */
function collectSources(candidate) {
  const sources = [];
  const sourceType = candidate.synthetic
    ? 'fixture_owner_source'
    : (candidate.sourceMode === 'scout_discovered' ? 'scout_discovered_reference' : 'owner_supplied_reference');
  if (candidate.sourceRef) {
    sources.push({
      id: 'owner-source-' + sha256(candidate.sourceRef).slice(0, 12),
      originId: candidate.sourceOrigin || 'owner_primary',
      type: sourceType,
      ref: candidate.sourceRef
    });
  }
  if (candidate.corroborationRef) {
    sources.push({
      id: 'owner-corroboration-' + sha256(candidate.corroborationRef).slice(0, 12),
      originId: candidate.corroborationOrigin || 'owner_secondary',
      type: sourceType,
      ref: candidate.corroborationRef
    });
  }
  return sources;
}

function configRevision() {
  return buildVersionManifest().manifestHash;
}

function parseVerifiedProsInput(raw) {
  if (Array.isArray(raw)) {
    return raw.map((item) => cleanString(item, { max: 200 })).filter(Boolean).slice(0, 3);
  }
  if (typeof raw === 'string') {
    return raw
      .split(/\r?\n|\|/)
      .map((line) => cleanString(line.replace(/^[-•·*]\s*/, ''), { max: 200 }))
      .filter(Boolean)
      .slice(0, 3);
  }
  return [];
}

function parseAdvisoryPriceKrw(raw) {
  if (raw === '' || raw === null || raw === undefined) return 0;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.min(100_000_000, Math.round(num));
}

function parseAdvisoryCommissionRate(raw) {
  if (raw === '' || raw === null || raw === undefined) return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return null;
  const normalized = num > 1 && num <= 100 ? num / 100 : num;
  return Math.min(1, Math.max(0, Number(normalized.toFixed(4))));
}

function reserveCardNumberIfEligible(candidate, state) {
  if (!state || candidate.synthetic || candidate.cardNumber != null) return;
  if (['evidence_ready', 'stale'].includes(candidate.workflowState) && ['exact', 'substitute'].includes(candidate.exactMatchStatus)) {
    const currentMax = Math.max(
      Number(state.nextCardNumber ?? 0),
      ...(state.candidates ?? []).map((item) => Number(item.cardNumber ?? 0))
    );
    candidate.cardNumber = currentMax + 1;
    state.nextCardNumber = candidate.cardNumber;
  }
}

function materialRevision(candidate) {
  return sha256({
    evidence: candidate.evidencePacket,
    strategies: candidate.strategies,
    drafts: candidate.drafts,
    selectedDraftId: candidate.selectedDraftId,
    mediaRights: candidate.mediaRights,
    discoveryMediaState: candidate.discoveryMediaState ?? 'none',
    aiGeneratedDepictsRealPerson: Boolean(candidate.aiGeneratedDepictsRealPerson),
    syntheticDeceptiveBeforeAfter: Boolean(candidate.syntheticDeceptiveBeforeAfter),
    issueSourceGrade: candidate.issueSourceGrade ?? 'none',
    productRelationGrade: candidate.productRelationGrade ?? 'none',
    personIdentifiedFromImageOnly: Boolean(candidate.personIdentifiedFromImageOnly),
    affiliate: candidate.affiliate,
    affiliateNetwork: candidate.affiliateNetwork ?? '',
    affiliateMappingState: candidate.affiliateMappingState ?? '',
    seller: candidate.seller ?? '',
    destinationUrl: candidate.destinationUrl ?? '',
    publishableMediaUrl: candidate.publishableMediaUrl ?? '',
    verifiedPros: candidate.verifiedPros ?? [],
    verifiedLimitation: candidate.verifiedLimitation ?? '',
    disclosure: candidate.disclosure,
    configRevision: candidate.configRevision
  });
}

export function isGlobalKillSwitchActive() {
  const raw = String(process.env.THREADSCOUT_GLOBAL_KILL_SWITCH ?? '').trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'on';
}

export function markApprovedCandidateStaleOnInvalidation(candidate, reason) {
  if (!candidate) return;
  const msg = reason || '기존 승인 또는 예약 조건이 변경되어 재검수·재승인이 필요합니다.';
  if (candidate.review?.decision === 'approved' && candidate.review?.stale !== true) {
    candidate.review = { ...candidate.review, stale: true, staleReason: msg };
  }
  if (candidate.workflowState === 'approved') {
    candidate.workflowState = 'stale';
    candidate.blockers = [msg, ...(candidate.blockers ?? []).filter((b) => b !== msg)];
  }
}

export function invalidateActiveSchedulesForCandidate(state, candidateId, reason, atIso) {
  if (!state || !Array.isArray(state.schedules)) return 0;
  state.consumedApprovalHashes = Array.isArray(state.consumedApprovalHashes)
    ? [...new Set(state.consumedApprovalHashes)]
    : [];
  const hashSet = new Set(state.consumedApprovalHashes);
  let count = 0;
  for (const sched of state.schedules) {
    if (
      sched.candidateId === candidateId
      && [SCHEDULE_STATES.SCHEDULED, SCHEDULE_STATES.HELD, SCHEDULE_STATES.READY].includes(sched.status)
    ) {
      sched.status = SCHEDULE_STATES.INVALIDATED;
      sched.invalidationReason = reason || 'upstream_candidate_mutated';
      sched.updatedAt = atIso;
      if (sched.approvalHash) hashSet.add(sched.approvalHash);
      count += 1;
    }
  }
  state.consumedApprovalHashes = [...hashSet];
  return count;
}

const MICRO_KRW_PER_KRW = 1_000_000;

function createFreshEpochBudget(lifecycleEpoch = 1, { maxInvocations = 16, maxCostKrw = 150 } = {}) {
  const maxCostMicroKrw = Math.max(1, Math.round(Number(maxCostKrw || 150) * MICRO_KRW_PER_KRW));
  return {
    lifecycleEpoch,
    currencyCode: 'KRW',
    invocations: 0,
    totalChars: 0,
    costMicroKrw: 0,
    maxCostMicroKrw,
    costKrw: 0,
    maxInvocations,
    maxCostKrw: maxCostMicroKrw / MICRO_KRW_PER_KRW
  };
}

function chargeEpochBudget(candidate, { chars = 600 } = {}) {
  const epoch = candidate.lifecycleEpoch ?? 1;
  if (!candidate.epochBudget || candidate.epochBudget.lifecycleEpoch !== epoch) {
    candidate.epochBudget = createFreshEpochBudget(epoch);
  }
  const eb = candidate.epochBudget;
  const maxCostMicroKrw = Number.isInteger(eb.maxCostMicroKrw) && eb.maxCostMicroKrw > 0
    ? eb.maxCostMicroKrw
    : Math.max(1, Math.round(Number(eb.maxCostKrw ?? 150) * MICRO_KRW_PER_KRW));
  const prevCostMicroKrw = Number.isInteger(eb.costMicroKrw) && eb.costMicroKrw >= 0
    ? eb.costMicroKrw
    : Math.round(Math.max(0, Number(eb.costKrw ?? 0)) * MICRO_KRW_PER_KRW);
  const addedChars = Math.max(100, Math.round(Number(chars) || 0));
  const nextInvocations = eb.invocations + 1;
  const nextChars = eb.totalChars + addedChars;
  // Unified 1.2 KRW per 1,000 chars = 1,200 micro-KRW per char (`DEFAULT_MICRO_KRW_PER_CHAR`, exact integer arithmetic)
  const nextCostMicroKrw = Math.max(
    prevCostMicroKrw + addedChars * DEFAULT_MICRO_KRW_PER_CHAR,
    nextChars * DEFAULT_MICRO_KRW_PER_CHAR
  );
  const nextCost = nextCostMicroKrw / MICRO_KRW_PER_KRW;
  if (nextInvocations > eb.maxInvocations || nextCostMicroKrw > maxCostMicroKrw) {
    throw new ApplicationCommandError(
      `Candidate ${candidate.id} (epoch ${epoch}) cumulative specialist budget exhausted.`,
      {
        code: 'budget_exhausted',
        statusCode: 429,
        details: {
          candidateId: candidate.id,
          lifecycleEpoch: epoch,
          currencyCode: 'KRW',
          invocations: eb.invocations,
          costMicroKrw: prevCostMicroKrw,
          costKrw: prevCostMicroKrw / MICRO_KRW_PER_KRW
        }
      }
    );
  }
  eb.currencyCode = 'KRW';
  eb.invocations = nextInvocations;
  eb.totalChars = nextChars;
  eb.costMicroKrw = nextCostMicroKrw;
  eb.maxCostMicroKrw = maxCostMicroKrw;
  eb.costKrw = nextCost;
  eb.maxCostKrw = maxCostMicroKrw / MICRO_KRW_PER_KRW;
}

function invalidateDownstream(candidate, reason, { keepEvidence = true, keepStrategies = false, keepDrafts = false } = {}) {
  const hadApprovedReview = candidate.review?.decision === 'approved' && candidate.review?.stale !== true;
  if (!keepEvidence) candidate.evidencePacket = null;
  if (!keepStrategies) candidate.strategies = null;
  if (!keepDrafts) {
    candidate.drafts = null;
    candidate.selectedDraftId = null;
  }
  candidate.guardian = null;
  if (hadApprovedReview) {
    candidate.review = { ...candidate.review, stale: true, staleReason: reason };
    candidate.workflowState = 'stale';
    candidate.blockers = [reason, ...(candidate.blockers ?? []).filter((b) => b !== reason)];
  } else {
    candidate.review = null;
  }
}

function bump(candidate, clock, event, details = {}) {
  candidate.revision += 1;
  candidate.updatedAt = nowIso(clock);
  candidate.audit.push({ event, at: candidate.updatedAt, revision: candidate.revision, ...details });
  candidate.audit = candidate.audit.slice(-60);
  candidate.materialRevision = materialRevision(candidate);
}

function createCandidate(payload, { id = `candidate-${randomUUID()}`, synthetic = false, sourceMode = null, clock } = {}) {
  const name = cleanString(payload.name, { required: true, max: 160, label: 'name' });
  const brand = cleanString(payload.brand, { max: 120 });
  const model = cleanString(payload.model, { max: 120 });
  const variant = cleanString(payload.variant, { max: 160 });
  const sourceRef = cleanString(payload.sourceRef, { max: 1200 });
  const sourceOrigin = cleanString(payload.sourceOrigin, { max: 120 });
  const corroborationRef = cleanString(payload.corroborationRef, { max: 1200 });
  const corroborationOrigin = cleanString(payload.corroborationOrigin, { max: 120 });
  const ownerDeclaredSubstitute = Boolean(payload.ownerDeclaredSubstitute);
  const whyNow = cleanString(payload.whyNow, { required: true, max: 300, label: 'whyNow' });
  const readerValue = cleanString(payload.readerValue, { required: true, max: 300, label: 'readerValue' });
  const mediaRights = safeMediaRights(payload.mediaRights);
  const discoveryMediaState = safeDiscoveryMediaState(payload.discoveryMediaState);
  const aiGeneratedDepictsRealPerson = Boolean(payload.aiGeneratedDepictsRealPerson);
  const syntheticDeceptiveBeforeAfter = Boolean(payload.syntheticDeceptiveBeforeAfter);
  const issueSourceGrade = safeIssueSourceGrade(payload.issueSourceGrade);
  const productRelationGrade = safeProductRelationGrade(payload.productRelationGrade);
  const personIdentifiedFromImageOnly = Boolean(payload.personIdentifiedFromImageOnly);
  const personalUse = safePersonalUse(payload.personalUse);
  const affiliate = Boolean(payload.affiliate);
  const affiliateNetwork = cleanString(payload.affiliateNetwork, { max: 64 });
  if (affiliateNetwork && !Object.values(AFFILIATE_NETWORKS).includes(affiliateNetwork)) {
    throw new ApplicationCommandError('affiliateNetwork is invalid.', {
      code: 'invalid_input', statusCode: 422, details: { field: 'affiliateNetwork', rule: 'invalid' }
    });
  }
  const affiliateMappingState = cleanString(payload.affiliateMappingState, { max: 32 });
  if (affiliateMappingState && !['exact', 'alternative'].includes(affiliateMappingState)) {
    throw new ApplicationCommandError('affiliateMappingState is invalid.', {
      code: 'invalid_input', statusCode: 422, details: { field: 'affiliateMappingState', rule: 'invalid' }
    });
  }
  const seller = cleanString(payload.seller, { max: 160 });
  const destinationUrl = cleanString(payload.destinationUrl, { max: 1200 });
  const publishableMediaUrl = cleanString(payload.publishableMediaUrl, { max: 1200 });
  const verifiedPros = parseVerifiedProsInput(payload.verifiedPros);
  const verifiedLimitation = cleanString(payload.verifiedLimitation, { max: 240 });
  const advisoryPriceKrw = parseAdvisoryPriceKrw(payload.advisoryPriceKrw);
  const advisoryCommissionRate = parseAdvisoryCommissionRate(payload.advisoryCommissionRate);
  const rawDisclosure = cleanString(payload.disclosure, { max: 500 });
  const disclosure = rawDisclosure || (affiliate && affiliateNetwork ? DEFAULT_DISCLOSURE_BY_NETWORK[affiliateNetwork] : '');
  const createdAt = nowIso(clock);

  const initialIssueDecision = evaluateIssueProductDecision({
    issueSourceGrade,
    productRelationGrade,
    matchState: 'unresolved',
    personIdentifiedFromImageOnly
  });
  const initialMediaResolution = resolveMediaPublicationFallback({
    discoveryMediaState,
    publicationMediaRights: mediaRights,
    publishableMediaUrl,
    aiGeneratedDepictsRealPerson,
    syntheticDeceptiveBeforeAfter
  });
  const hardIntakeBlocked =
    initialIssueDecision.routeOutcome === 'block'
    || initialMediaResolution.selectedTreatment === 'blocked';
  const resolvedSourceMode = synthetic
    ? 'synthetic_fixture'
    : (sourceMode === 'scout_discovered' ? 'scout_discovered' : 'owner_supplied');
  const defaultIntakeBlocker = resolvedSourceMode === 'scout_discovered'
    ? 'Scout 발굴 후보의 원본 출처·동일성·권리 근거를 검증해야 합니다.'
    : '사용자 제공 제품 근거를 확인해야 합니다.';
  const initialBlockers = hardIntakeBlocked
    ? [
        ...initialIssueDecision.blockers,
        ...(initialMediaResolution.blockerKo ? [initialMediaResolution.blockerKo] : [])
      ]
    : initialIssueDecision.blockers.length > 0
      ? [...initialIssueDecision.blockers]
      : [defaultIntakeBlocker];

  const candidate = {
    id,
    sourceMode: resolvedSourceMode,
    synthetic,
    name,
    brand,
    model,
    variant,
    sourceRef,
    sourceOrigin,
    corroborationRef,
    corroborationOrigin,
    ownerDeclaredSubstitute,
    whyNow,
    readerValue,
    lane: cleanString(payload.lane || 'practical-novel', { max: 80 }),
    mediaRights,
    discoveryMediaState,
    aiGeneratedDepictsRealPerson,
    syntheticDeceptiveBeforeAfter,
    issueSourceGrade,
    productRelationGrade,
    personIdentifiedFromImageOnly,
    issueLinked: initialIssueDecision.issueLinked,
    personalUse,
    affiliate,
    affiliateNetwork,
    affiliateMappingState,
    affiliateMapping: null,
    seller,
    destinationUrl,
    publishableMediaUrl,
    verifiedPros,
    verifiedLimitation,
    advisoryPriceKrw,
    advisoryCommissionRate,
    disclosure,
    cardNumber: null,
    lifecycleEpoch: 1,
    epochBudget: createFreshEpochBudget(1, {
      maxInvocations: Number.isInteger(payload.maxEpochInvocations) ? payload.maxEpochInvocations : 16,
      maxCostKrw: Number.isFinite(payload.maxEpochCostKrw) ? Number(payload.maxEpochCostKrw) : 150
    }),
    lockedNonCommercialAfterPublish: Boolean(payload.lockedNonCommercialAfterPublish),
    opportunityScore: Number.isFinite(payload.opportunityScore)
      ? Math.max(0, Math.min(100, Number(payload.opportunityScore)))
      : scoreOwnerSuppliedCandidate({
          whyNow,
          readerValue,
          identityComplete: Boolean(brand && model && variant),
          hasSourceRef: Boolean(sourceRef),
          laneIsCuriosityOnly: (payload.lane ?? '') === 'curiosity-only'
        }).score,
    evidenceReadiness: hardIntakeBlocked ? 'blocked' : 'weak',
    riskLevel: hardIntakeBlocked ? 'blocked' : 'review',
    exactMatchStatus: 'unresolved',
    verifierDecision: hardIntakeBlocked ? 'reject' : null,
    freshnessState: 'stale',
    workflowState: hardIntakeBlocked ? 'blocked' : 'verification_needed',
    blockers: [...new Set(initialBlockers)],
    evidencePacket: null,
    strategies: null,
    draftTone: payload.draftTone === DRAFT_TONES.PLAIN ? DRAFT_TONES.PLAIN : DRAFT_TONES.POLITE,
    drafts: null,
    selectedDraftId: null,
    guardian: null,
    review: null,
    revision: 1,
    configRevision: configRevision(),
    materialRevision: null,
    intakeSnapshot: {
      id,
      name,
      sourceMode: resolvedSourceMode,
      initialSourceRef: sourceRef,
      initialCorroborationRef: corroborationRef,
      initialIssueSourceGrade: issueSourceGrade,
      initialProductRelationGrade: productRelationGrade,
      initialDiscoveryMediaState: discoveryMediaState,
      createdAt
    },
    createdAt,
    updatedAt: createdAt,
    audit: [{ event: 'candidate_created', at: createdAt, revision: 1, sourceMode: resolvedSourceMode }]
  };
  candidate.materialRevision = materialRevision(candidate);
  return candidate;
}

function seedReadyCandidate(clock) {
  const candidate = createCandidate({
    name: '접이식 싱크대 물튐 방지 가드',
    brand: 'FixtureLab',
    model: 'SG-01',
    variant: '투명 45cm',
    sourceRef: 'fixture:owner-listing-SG-01',
    sourceOrigin: 'fixture_manufacturer_page',
    // A second, independently-originated reference: an exact identity needs
    // corroboration, so the demo fixture has to actually have it rather than appear
    // exact on one source (PRODUCT_MATCHING section 4).
    corroborationRef: 'fixture:owner-spec-sheet-SG-01',
    corroborationOrigin: 'fixture_marketplace_listing',
    whyNow: '설거지 물튐 문제를 짧은 전후 장면으로 보여주기 쉬운 예시 후보',
    readerValue: '물튐이 잦은 집에서 설치 조건을 빠르게 비교할 수 있음',
    mediaRights: 'not_required',
    personalUse: 'not_confirmed',
    opportunityScore: 82
  }, { id: 'demo-ready-sink-guard', synthetic: true, clock });
  verifyCandidate(candidate, {}, clock);
  return candidate;
}

function seedHighScoreUnresolved(clock) {
  return createCandidate({
    name: '바이럴 수납 신박템 (모델 미확인)',
    brand: '',
    model: '',
    variant: '',
    sourceRef: '',
    whyNow: '관심과 구매 질문은 많지만 정확한 상품이 아직 확인되지 않은 예시',
    readerValue: '정확한 제품을 찾기 전에는 구매 링크보다 근거 확인이 우선',
    mediaRights: 'unknown',
    personalUse: 'not_confirmed',
    opportunityScore: 96
  }, { id: 'demo-unresolved-high-score', synthetic: true, clock });
}

export function createInitialApplicationState({ clock } = {}) {
  const registry = validateAgentRegistry();
  if (!registry.ok) throw new Error(`Invalid orchestra registry: ${registry.errors.join(' | ')}`);
  const createdAt = nowIso(clock);
  return {
    version: APPLICATION_STATE_VERSION,
    externalPublishingEnabled: EXTERNAL_PUBLISHING_ENABLED,
    fixedAgentCount: AGENT_REGISTRY.length,
    specialistCount: SPECIALIST_AGENTS.length,
    nextCardNumber: 0,
    candidates: [seedReadyCandidate(clock), seedHighScoreUnresolved(clock)],
    schedules: [],
    consumedApprovalHashes: [],
    outcomeSnapshots: [],
    commandHistory: {},
    commandOrder: [],
    audit: [{ event: 'application_state_created', at: createdAt }],
    updatedAt: createdAt
  };
}

function getCandidate(state, candidateId) {
  const candidate = state.candidates.find((item) => item.id === candidateId);
  if (!candidate) throw new ApplicationCommandError('Candidate not found.', { code: 'not_found', statusCode: 404 });
  return candidate;
}

function assertExpectedRevision(candidate, expectedRevision) {
  if (!Number.isInteger(expectedRevision)) {
    throw new ApplicationCommandError('expectedRevision is required for candidate mutation.', { code: 'expected_revision_required', statusCode: 409 });
  }
  if (candidate.revision !== expectedRevision) throw new VersionConflictError(candidate, expectedRevision);
}

function applyEvidenceFields(candidate, payload) {
  for (const key of ['brand', 'model', 'variant', 'seller', 'sourceRef', 'sourceOrigin', 'corroborationRef', 'corroborationOrigin', 'destinationUrl', 'publishableMediaUrl', 'verifiedLimitation']) {
    if (key in payload) {
      const max = (key.endsWith('Ref') || key.endsWith('Url')) ? 1200 : 240;
      candidate[key] = cleanString(payload[key], { max });
    }
  }
  if ('affiliateNetwork' in payload) {
    const net = cleanString(payload.affiliateNetwork, { max: 64 });
    if (net && !Object.values(AFFILIATE_NETWORKS).includes(net)) {
      throw new ApplicationCommandError('affiliateNetwork is invalid.', {
        code: 'invalid_input', statusCode: 422, details: { field: 'affiliateNetwork', rule: 'invalid' }
      });
    }
    candidate.affiliateNetwork = net;
  }
  if ('affiliateMappingState' in payload) {
    const mapState = cleanString(payload.affiliateMappingState, { max: 32 });
    if (mapState && !['exact', 'alternative'].includes(mapState)) {
      throw new ApplicationCommandError('affiliateMappingState is invalid.', {
        code: 'invalid_input', statusCode: 422, details: { field: 'affiliateMappingState', rule: 'invalid' }
      });
    }
    candidate.affiliateMappingState = mapState;
  }
  if ('verifiedPros' in payload) {
    candidate.verifiedPros = parseVerifiedProsInput(payload.verifiedPros);
  }
  if ('structuredSpecSnippet' in payload && String(payload.structuredSpecSnippet ?? '').trim()) {
    const parsedSpec = parseStructuredIdentitySnippet(payload.structuredSpecSnippet);
    if (!candidate.brand && parsedSpec.brand) candidate.brand = parsedSpec.brand;
    if (!candidate.model && parsedSpec.model) candidate.model = parsedSpec.model;
    if (!candidate.variant && parsedSpec.variant) candidate.variant = parsedSpec.variant;
    if (!candidate.seller && parsedSpec.seller) candidate.seller = parsedSpec.seller;
  }
  if ('advisoryPriceKrw' in payload) {
    candidate.advisoryPriceKrw = parseAdvisoryPriceKrw(payload.advisoryPriceKrw);
  }
  if ('advisoryCommissionRate' in payload) {
    candidate.advisoryCommissionRate = parseAdvisoryCommissionRate(payload.advisoryCommissionRate);
  }
  if ('ownerDeclaredSubstitute' in payload) candidate.ownerDeclaredSubstitute = Boolean(payload.ownerDeclaredSubstitute);
  if ('mediaRights' in payload) candidate.mediaRights = safeMediaRights(payload.mediaRights);
  if ('discoveryMediaState' in payload) candidate.discoveryMediaState = safeDiscoveryMediaState(payload.discoveryMediaState);
  if ('aiGeneratedDepictsRealPerson' in payload) candidate.aiGeneratedDepictsRealPerson = Boolean(payload.aiGeneratedDepictsRealPerson);
  if ('syntheticDeceptiveBeforeAfter' in payload) candidate.syntheticDeceptiveBeforeAfter = Boolean(payload.syntheticDeceptiveBeforeAfter);
  if ('issueSourceGrade' in payload) candidate.issueSourceGrade = safeIssueSourceGrade(payload.issueSourceGrade);
  if ('productRelationGrade' in payload) candidate.productRelationGrade = safeProductRelationGrade(payload.productRelationGrade);
  if ('personIdentifiedFromImageOnly' in payload) candidate.personIdentifiedFromImageOnly = Boolean(payload.personIdentifiedFromImageOnly);
  if ('personalUse' in payload) candidate.personalUse = safePersonalUse(payload.personalUse);
  if ('affiliate' in payload) {
    const nextAffiliate = Boolean(payload.affiliate);
    if (nextAffiliate && candidate.lockedNonCommercialAfterPublish) {
      throw new ApplicationCommandError('Post-publish non-commercial showcase card cannot be monetized retroactively (BS-60).', {
        code: 'post_publish_monetization_locked',
        statusCode: 422
      });
    }
    candidate.affiliate = nextAffiliate;
  }
  if ('disclosure' in payload) candidate.disclosure = cleanString(payload.disclosure, { max: 500 });
  if (candidate.affiliate && !candidate.disclosure && candidate.affiliateNetwork) {
    candidate.disclosure = DEFAULT_DISCLOSURE_BY_NETWORK[candidate.affiliateNetwork] ?? '';
  }
  if ('lockedNonCommercialAfterPublish' in payload && payload.lockedNonCommercialAfterPublish === true) {
    candidate.lockedNonCommercialAfterPublish = true;
  }
}

/**
 * Evidence Verifier.
 *
 * Owns identity, rights, and the conclusions downstream agents are bound by. It
 * makes no network call: a user-supplied reference is stored as string evidence,
 * because fetching it would activate a live source that P0-02 keeps disabled.
 */
function verifyCandidate(candidate, payload, clock, state = null) {
  if (!candidate.synthetic || candidate.evidencePacket !== null) {
    chargeEpochBudget(candidate, { chars: JSON.stringify(payload ?? {}).length + 600 });
  }
  const wasApproved = candidate.review?.decision === 'approved' && candidate.review?.stale !== true;
  applyEvidenceFields(candidate, payload);
  if (!Array.isArray(candidate.verifiedPros) || candidate.verifiedPros.length === 0) {
    candidate.verifiedPros = [cleanString(candidate.readerValue, { max: 200 })].filter(Boolean).slice(0, 3);
  }
  if (!String(candidate.verifiedLimitation ?? '').trim()) {
    candidate.verifiedLimitation = '구매 전 본인 설치·사용 환경과 상세 규격을 반드시 확인하세요.';
  }

  const observedAt = nowIso(clock);
  const untrustedBlob = [
    candidate.name,
    candidate.sourceRef,
    candidate.corroborationRef,
    candidate.whyNow,
    candidate.readerValue,
    ...(candidate.verifiedPros ?? []),
    candidate.verifiedLimitation
  ]
    .filter(Boolean)
    .join('\n');
  const fencedEvidence = fenceUntrustedPayload(untrustedBlob, { source: 'owner_user_evidence' });
  const sources = collectSources(candidate).map((source) => ({ ...source, observedAt }));
  const mediaResolution = resolveMediaPublicationFallback({
    discoveryMediaState: candidate.discoveryMediaState ?? 'none',
    publicationMediaRights: candidate.mediaRights,
    publishableMediaUrl: candidate.publishableMediaUrl ?? '',
    aiGeneratedDepictsRealPerson: candidate.aiGeneratedDepictsRealPerson === true,
    syntheticDeceptiveBeforeAfter: candidate.syntheticDeceptiveBeforeAfter === true
  });
  const unpermittedReupload = Boolean(
    String(candidate.publishableMediaUrl ?? '').trim() && !mediaResolution.reuploadAllowed
  );
  const rightsReady = SAFE_MEDIA_RIGHTS.has(candidate.mediaRights) && mediaResolution.publishable && !unpermittedReupload;

  const match = decideMatchState({
    identity: { brand: candidate.brand, model: candidate.model, variant: candidate.variant },
    sources,
    ownerDeclaredSubstitute: candidate.ownerDeclaredSubstitute === true,
    conflicts: []
  });

  const issueDecision = evaluateIssueProductDecision({
    issueSourceGrade: candidate.issueSourceGrade ?? 'none',
    productRelationGrade: candidate.productRelationGrade ?? 'none',
    matchState: match.matchState,
    personIdentifiedFromImageOnly: candidate.personIdentifiedFromImageOnly === true
  });
  candidate.issueLinked = issueDecision.issueLinked;

  // Claims the copy may not make, whatever the drafts say. These are constraints the
  // Writer and Guardian both read, rather than something rediscovered per draft.
  const prohibitedClaims = [];
  if (!wordingRuleFor(match.matchState).sameProductClaimAllowed || issueDecision.allowedWordingCeiling === 'alternative_only') {
    prohibitedClaims.push({ text: '링크한 상품이 같은 제품이라는 표현', reason: '동일 제품 확정 근거가 없거나 대체 후보(R4) 단계입니다.' });
  }
  if (candidate.personalUse !== 'confirmed') {
    prohibitedClaims.push({ text: '직접 사용해봤다는 표현', reason: '사용 기록이 없습니다.' });
  }
  if (issueDecision.issueLinked && !issueDecision.publicFigureVerifiedEndorsement) {
    prohibitedClaims.push({ text: '공인 추천·협찬·최애 표현', reason: '검증된 공식 캠페인(G0/G1+R0)이 아니므로 추천·협찬 함의가 금지됩니다(BS-26).' });
  }
  if (!mediaResolution.reuploadAllowed) {
    prohibitedClaims.push({ text: '외부 공개 이미지·클립 재업로드', reason: '열람·발견 가능성은 재게시 권리가 아닙니다(AT-05, AT-26).' });
  }
  prohibitedClaims.push({ text: '현재 가격 · 재고를 단정하는 표현', reason: '시점이 찍힌 가격 근거가 없습니다.' });

  const unresolvedQuestions = [
    ...match.reasons,
    ...(issueDecision.routeOutcome === 'verify_more' ? issueDecision.blockers : [])
  ];
  const publicFigureBlocked =
    issueDecision.routeOutcome === 'block'
    || mediaResolution.selectedTreatment === 'blocked';
  const publicFigureRelation = issueDecision.issueLinked
    ? {
        classification: issueDecision.routeOutcome === 'block' ? 'blocked_rumor_private' : issueDecision.routeOutcome,
        issueSourceGrade: issueDecision.issueSourceGrade,
        productRelationGrade: issueDecision.productRelationGrade,
        allowedWordingCeiling: issueDecision.allowedWordingCeiling,
        publicFigureVerifiedEndorsement: issueDecision.publicFigureVerifiedEndorsement,
        exactAffiliateAllowed: issueDecision.exactAffiliateAllowed,
        alternativeAffiliateAllowed: issueDecision.alternativeAffiliateAllowed,
        candidateCardLabelKo: issueDecision.candidateCardLabelKo
      }
    : null;

  const baseDecision = decideVerifierDecision({
    matchState: match.matchState,
    mediaRightsResolved: rightsReady,
    publicFigureBlocked,
    conflicts: [],
    unresolvedQuestions
  });
  const decision = publicFigureBlocked
    ? {
        verifierDecision: 'reject',
        reason: issueDecision.blockers[0] || mediaResolution.blockerKo || baseDecision.reason
      }
    : issueDecision.routeOutcome === 'verify_more'
      ? {
          verifierDecision: 'hold',
          reason: issueDecision.blockers[0] || '이슈 출처 및 제품 연관 등급 추가 검증이 필요합니다.'
        }
      : baseDecision;

  const readiness = evaluateEvidenceReadiness({
    verifierDecision: decision.verifierDecision,
    matchState: match.matchState,
    mediaRightsResolved: rightsReady,
    conflicts: [],
    unresolvedQuestions
  });
  const risk = evaluateRisk({
    matchState: match.matchState,
    mediaRightsResolved: rightsReady,
    publicFigureRelation: publicFigureBlocked
      ? { classification: 'blocked_rumor_private' }
      : publicFigureRelation,
    conflicts: []
  });
  const freshness = evaluateFreshness({
    observedAt,
    now: observedAt,
    ttlHours: candidate.issueLinked ? 12 : 24
  });

  const blockers = [];
  if (mediaResolution.blockerKo) {
    blockers.push(mediaResolution.blockerKo);
  } else if (unpermittedReupload) {
    blockers.push('재업로드 권한이 없는 미디어 상태(' + candidate.mediaRights + ')에는 업로드 이미지 URL을 지정할 수 없습니다(AT-05, AT-26).');
  } else if (!rightsReady) {
    blockers.push('최종 콘텐츠의 미디어 권리가 확인되지 않았습니다.');
  }
  blockers.push(...issueDecision.blockers);
  blockers.push(...unresolvedQuestions);
  if (decision.reason) blockers.push(decision.reason);

  candidate.exactMatchStatus = match.matchState;
  candidate.verifierDecision = decision.verifierDecision;
  candidate.evidenceReadiness = readiness.state;
  candidate.riskLevel = risk.level;
  candidate.freshnessState = freshness.state;
  candidate.blockers = [...new Set(blockers)];

  const identityText = `${candidate.brand} ${candidate.model} ${candidate.variant}`.trim();
  const vManifest = buildVersionManifest();
  candidate.evidencePacket = {
    agentId: AGENT_IDS.VERIFIER,
    promptVersion: vManifest.promptHashes?.[AGENT_IDS.VERIFIER] ?? null,
    schemaVersion: vManifest.schemaHashes?.[AGENT_IDS.VERIFIER] ?? null,
    truthClass: candidate.synthetic
      ? 'synthetic_fixture'
      : (candidate.sourceMode === 'scout_discovered' ? 'scout_discovered' : 'owner_supplied'),
    verificationBasis: 'owner_supplied_evidence_no_network',
    observedAt,
    canonicalProduct: {
      name: candidate.name,
      brand: candidate.brand,
      model: candidate.model,
      variant: candidate.variant
    },
    exactMatchStatus: match.matchState,
    matchState: match.matchState,
    independentOrigins: match.independentOrigins,
    verifierDecision: decision.verifierDecision,
    sources,
    mediaRights: candidate.mediaRights,
    discoveryMediaState: candidate.discoveryMediaState ?? 'none',
    mediaResolution: {
      selectedTreatment: mediaResolution.selectedTreatment,
      publishable: mediaResolution.publishable,
      reuploadAllowed: mediaResolution.reuploadAllowed
    },
    personalUse: candidate.personalUse,
    verifiedPros: [...(candidate.verifiedPros ?? [])],
    verifiedLimitation: candidate.verifiedLimitation ?? '',
    // An identity claim exists only when there is an identity to claim.
    claimEvidence: identityText && sources.length > 0 ? [{
      claimId: 'claim-identity',
      text: identityText,
      status: candidate.synthetic ? 'verified_fixture' : 'owner_supplied_identity',
      sourceIds: sources.map((source) => source.id)
    }] : [],
    prohibitedClaims,
    unresolvedQuestions,
    publicFigureRelation,
    freshness: { state: freshness.state, evaluatedAt: observedAt, reasons: freshness.reasons },
    passiveDataFence: { nonce: fencedEvidence.nonce, openTag: fencedEvidence.openTag, closeTag: fencedEvidence.closeTag },
    conflicts: [],
    blockers: candidate.blockers
  };

  invalidateDownstream(candidate, '승인 후 제품 근거가 변경되어 다시 검토해야 합니다.', { keepEvidence: true });
  if (!wasApproved) {
    if (publicFigureBlocked) {
      candidate.workflowState = 'blocked';
    } else if (issueDecision.routeOutcome === 'verify_more') {
      candidate.workflowState = 'evidence_partial';
    } else {
      const strategyEligible =
        ['verified', 'limited'].includes(candidate.verifierDecision)
        && candidate.evidencePacket.claimEvidence.length > 0;
      const issueAlternativeReady =
        issueDecision.routeOutcome === 'alternative_product_content'
        && ['exact', 'substitute'].includes(candidate.exactMatchStatus)
        && strategyEligible;
      candidate.workflowState = (candidate.evidenceReadiness === 'ready' || (candidate.exactMatchStatus === 'substitute' && strategyEligible) || issueAlternativeReady)
        ? 'evidence_ready'
        : 'evidence_partial';
    }
    candidate.review = null;
  }
  reserveCardNumberIfEligible(candidate, state);
  bump(candidate, clock, 'verification_completed', { exactMatchStatus: candidate.exactMatchStatus, evidenceReadiness: candidate.evidenceReadiness, cardNumber: candidate.cardNumber });
  return candidate;
}

/**
 * The Strategist gate.
 *
 * AGENT_HANDOFFS.md H4 gates on the Verifier's own decision, not on the readiness
 * label: `hold` and `reject` stop the run, while `limited` may proceed with narrower
 * wording. That distinction is what lets a labelled substitute become content at all
 * while an unidentified product cannot.
 */
function assertEvidenceReady(candidate) {
  const issueDecision = evaluateIssueProductDecision({
    issueSourceGrade: candidate.issueSourceGrade ?? 'none',
    productRelationGrade: candidate.productRelationGrade ?? 'none',
    matchState: candidate.exactMatchStatus,
    personIdentifiedFromImageOnly: candidate.personIdentifiedFromImageOnly === true
  });
  if (
    !['verified', 'limited'].includes(candidate.verifierDecision)
    || ['block', 'verify_more'].includes(issueDecision.routeOutcome)
  ) {
    throw new ApplicationCommandError('Evidence is not ready for content strategy.', {
      code: 'evidence_not_ready',
      statusCode: 422,
      details: {
        verifierDecision: candidate.verifierDecision,
        exactMatchStatus: candidate.exactMatchStatus,
        issueRouteOutcome: issueDecision.routeOutcome,
        blockers: candidate.blockers
      }
    });
  }
}

function createStrategies(candidate, clock) {
  assertEvidenceReady(candidate);
  const identity = candidate.evidencePacket?.claimEvidence?.find((claim) => claim.claimId === 'claim-identity');
  if (!identity) throw new ApplicationCommandError('Verifier identity evidence is missing.', { code: 'verifier_authority_missing', statusCode: 422 });
  chargeEpochBudget(candidate, { chars: 1200 });
  const createdAt = nowIso(clock);
  const sManifest = buildVersionManifest();
  candidate.strategies = {
    agentId: AGENT_IDS.WRITER,
    promptVersion: sManifest.promptHashes?.[AGENT_IDS.WRITER] ?? null,
    schemaVersion: sManifest.schemaHashes?.[AGENT_IDS.WRITER] ?? null,
    createdAt,
    evidenceObservedAt: candidate.evidencePacket.observedAt,
    evidenceClaimIds: ['claim-identity'],
    angles: buildKoreanStrategyAngles(candidate)
  };
  invalidateDownstream(candidate, '전략이 변경되어 이전 승인 검토가 더 이상 유효하지 않습니다.', { keepEvidence: true, keepStrategies: true });
  if (candidate.workflowState !== 'stale') candidate.workflowState = 'strategy_ready';
  candidate.blockers = [];
  bump(candidate, clock, 'strategies_created', { count: 4 });
  return candidate;
}

function draftDisclosure(candidate) {
  if (!candidate.affiliate) return '';
  return candidate.disclosure || (candidate.affiliateNetwork ? DEFAULT_DISCLOSURE_BY_NETWORK[candidate.affiliateNetwork] ?? '' : '');
}

function createDrafts(candidate, clock, payload = {}) {
  if (!candidate.strategies?.angles || candidate.strategies.angles.length !== 4) {
    throw new ApplicationCommandError('Four strategies are required before drafts.', { code: 'strategy_not_ready', statusCode: 422 });
  }
  if ('tone' in (payload ?? {}) && payload.tone !== undefined && payload.tone !== '') {
    const rawTone = String(payload.tone).trim();
    if (![DRAFT_TONES.POLITE, DRAFT_TONES.PLAIN].includes(rawTone)) {
      throw new ApplicationCommandError('tone must be polite or plain.', {
        code: 'invalid_input',
        statusCode: 422,
        details: { field: 'tone', rule: 'oneOf', allowed: [DRAFT_TONES.POLITE, DRAFT_TONES.PLAIN] }
      });
    }
    candidate.draftTone = rawTone;
  }
  const activeTone = candidate.draftTone === DRAFT_TONES.PLAIN ? DRAFT_TONES.PLAIN : DRAFT_TONES.POLITE;
  candidate.draftTone = activeTone;
  chargeEpochBudget(candidate, { chars: 1600 });
  const disclosure = draftDisclosure(candidate);
  const offsetZeroPrefix = candidate.affiliate && disclosure ? `${disclosure}\n` : '';
  const reservedCardCode = candidate.cardNumber != null ? formatCardNumber(candidate.cardNumber) : null;
  // Inject `#NNN` / showcase pointer strictly when `candidate.affiliate === true` so non-commercial
  // reach drafts (`affiliate === false`) stay 100% solicitation-free (`AT-45`, `BS-60`).
  const showcasePointer = candidate.affiliate && (candidate.destinationUrl || candidate.affiliateNetwork)
    ? (activeTone === DRAFT_TONES.PLAIN
        ? (reservedCardCode
            ? ` 상세 검증 스펙과 한계 정리는 프로필 쇼케이스 ${reservedCardCode} 카드에 묶어 두었다.`
            : ' 상세 검증 스펙과 한계 정리는 프로필 쇼케이스에 묶어 두었다.')
        : (reservedCardCode
            ? ` 상세 검증 스펙과 한계 정리는 프로필 쇼케이스 ${reservedCardCode} 카드에서 확인하세요.`
            : ' 상세 검증 스펙과 한계 정리는 프로필 쇼케이스에서 확인하세요.'))
    : '';

  const issueDecision = evaluateIssueProductDecision({
    issueSourceGrade: candidate.issueSourceGrade ?? 'none',
    productRelationGrade: candidate.productRelationGrade ?? 'none',
    matchState: candidate.exactMatchStatus,
    personIdentifiedFromImageOnly: candidate.personIdentifiedFromImageOnly === true
  });

  // A substitute must be labelled as an alternative in the copy itself, not only in
  // the internal state (PRODUCT_MATCHING.md section 5, AT-10, AT-30). The Writer states it;
  // the Guardian independently checks that it is there.
  const needsSubstituteNotice =
    candidate.exactMatchStatus === 'substitute'
    || candidate.affiliateMappingState === 'alternative'
    || issueDecision.allowedWordingCeiling === 'alternative_only';
  const substituteNotice = needsSubstituteNotice
    ? (activeTone === DRAFT_TONES.PLAIN
        ? (candidate.affiliate
            ? ' 이 링크는 같은 제품이 아니라 비슷한 제품이다.'
            : ' 원본과 같은 제품이 아니라 비슷한 대체품이다.')
        : (candidate.affiliate
            ? ' 이 링크는 같은 제품이 아니라 비슷한 제품입니다.'
            : ' 원본과 같은 제품이 아니라 비슷한 대체품입니다.'))
    : '';
  const attributedReportNote = issueDecision.allowedWordingCeiling === 'attributed_report_only'
    ? (activeTone === DRAFT_TONES.PLAIN
        ? ' 공개 보도에 소개된 사양 범위만 참고한다.'
        : ' 공개 보도에 소개된 사양 범위만 참고합니다.')
    : '';
  const identityCaveat = candidate.exactMatchStatus === 'likely'
    ? (activeTone === DRAFT_TONES.PLAIN
        ? ' 판매 페이지와 동일 제품인지는 아직 단정하지 않는다.'
        : ' 판매 페이지와 동일 제품인지는 아직 단정하지 않습니다.')
    : '';

  const texts = buildKoreanDraftTexts(candidate, {
    tone: activeTone,
    offsetZeroPrefix,
    attributedReportNote,
    substituteNotice,
    identityCaveat,
    showcasePointer
  });
  const wManifest = buildVersionManifest();
  candidate.drafts = candidate.strategies.angles.map((angle, index) => ({
    id: `draft-${index + 1}`,
    angleId: angle.id,
    title: angle.title,
    tone: activeTone,
    text: texts[index],
    claimIds: ['claim-identity'],
    disclosure,
    promptVersion: wManifest.promptHashes?.[AGENT_IDS.WRITER] ?? null,
    schemaVersion: wManifest.schemaHashes?.[AGENT_IDS.WRITER] ?? null
  }));
  candidate.selectedDraftId = candidate.drafts[0].id;
  candidate.guardian = null;
  if (candidate.review?.decision === 'approved' && candidate.review?.stale !== true) {
    candidate.review = { ...candidate.review, stale: true, staleReason: '초안이 다시 생성되어 승인이 무효화되었습니다.' };
    candidate.workflowState = 'stale';
    candidate.blockers = ['초안이 다시 생성되어 승인이 무효화되었습니다.'];
  } else {
    candidate.review = null;
    candidate.workflowState = 'draft_ready';
    candidate.blockers = [];
  }
  bump(candidate, clock, 'drafts_created', { count: 4 });
  return candidate;
}

function createCopyBundle(candidate, clock, payload = {}) {
  assertEvidenceReady(candidate);
  const identity = candidate.evidencePacket?.claimEvidence?.find((claim) => claim.claimId === 'claim-identity');
  if (!identity) {
    throw new ApplicationCommandError('Verifier identity evidence is missing.', {
      code: 'verifier_authority_missing',
      statusCode: 422
    });
  }
  if ('tone' in (payload ?? {}) && payload.tone !== undefined && payload.tone !== '') {
    const rawTone = String(payload.tone).trim();
    if (![DRAFT_TONES.POLITE, DRAFT_TONES.PLAIN].includes(rawTone)) {
      throw new ApplicationCommandError('tone must be polite or plain.', {
        code: 'invalid_input',
        statusCode: 422,
        details: { field: 'tone', rule: 'oneOf', allowed: [DRAFT_TONES.POLITE, DRAFT_TONES.PLAIN] }
      });
    }
    candidate.draftTone = rawTone;
  }
  const activeTone = candidate.draftTone === DRAFT_TONES.PLAIN ? DRAFT_TONES.PLAIN : DRAFT_TONES.POLITE;
  candidate.draftTone = activeTone;
  // Single unified Angle & Copy Writer invocation (replaces separate Strategist + Writer calls)
  chargeEpochBudget(candidate, { chars: 2000 });

  const createdAt = nowIso(clock);
  const wManifest = buildVersionManifest();
  const angles = buildKoreanStrategyAngles(candidate);
  candidate.strategies = {
    agentId: AGENT_IDS.WRITER,
    promptVersion: wManifest.promptHashes?.[AGENT_IDS.WRITER] ?? null,
    schemaVersion: wManifest.schemaHashes?.[AGENT_IDS.WRITER] ?? null,
    createdAt,
    evidenceObservedAt: candidate.evidencePacket.observedAt,
    evidenceClaimIds: ['claim-identity'],
    angles
  };

  const disclosure = draftDisclosure(candidate);
  const offsetZeroPrefix = candidate.affiliate && disclosure ? `${disclosure}\n` : '';
  const reservedCardCode = candidate.cardNumber != null ? formatCardNumber(candidate.cardNumber) : null;
  const showcasePointer = candidate.affiliate && (candidate.destinationUrl || candidate.affiliateNetwork)
    ? (activeTone === DRAFT_TONES.PLAIN
        ? (reservedCardCode
            ? ` 상세 검증 스펙과 한계 정리는 프로필 쇼케이스 ${reservedCardCode} 카드에 묶어 두었다.`
            : ' 상세 검증 스펙과 한계 정리는 프로필 쇼케이스에 묶어 두었다.')
        : (reservedCardCode
            ? ` 상세 검증 스펙과 한계 정리는 프로필 쇼케이스 ${reservedCardCode} 카드에서 확인하세요.`
            : ' 상세 검증 스펙과 한계 정리는 프로필 쇼케이스에서 확인하세요.'))
    : '';

  const issueDecision = evaluateIssueProductDecision({
    issueSourceGrade: candidate.issueSourceGrade ?? 'none',
    productRelationGrade: candidate.productRelationGrade ?? 'none',
    matchState: candidate.exactMatchStatus,
    personIdentifiedFromImageOnly: candidate.personIdentifiedFromImageOnly === true
  });
  const needsSubstituteNotice =
    candidate.exactMatchStatus === 'substitute'
    || candidate.affiliateMappingState === 'alternative'
    || issueDecision.allowedWordingCeiling === 'alternative_only';
  const substituteNotice = needsSubstituteNotice
    ? (activeTone === DRAFT_TONES.PLAIN
        ? (candidate.affiliate
            ? ' 이 링크는 같은 제품이 아니라 비슷한 제품이다.'
            : ' 원본과 같은 제품이 아니라 비슷한 대체품이다.')
        : (candidate.affiliate
            ? ' 이 링크는 같은 제품이 아니라 비슷한 제품입니다.'
            : ' 원본과 같은 제품이 아니라 비슷한 대체품입니다.'))
    : '';
  const attributedReportNote = issueDecision.allowedWordingCeiling === 'attributed_report_only'
    ? (activeTone === DRAFT_TONES.PLAIN
        ? ' 공개 보도에 소개된 사양 범위만 참고한다.'
        : ' 공개 보도에 소개된 사양 범위만 참고합니다.')
    : '';
  const identityCaveat = candidate.exactMatchStatus === 'likely'
    ? (activeTone === DRAFT_TONES.PLAIN
        ? ' 판매 페이지와 동일 제품인지는 아직 단정하지 않는다.'
        : ' 판매 페이지와 동일 제품인지는 아직 단정하지 않습니다.')
    : '';

  const texts = buildKoreanDraftTexts(candidate, {
    tone: activeTone,
    offsetZeroPrefix,
    attributedReportNote,
    substituteNotice,
    identityCaveat,
    showcasePointer
  });
  candidate.drafts = angles.map((angle, index) => ({
    id: `draft-${index + 1}`,
    angleId: angle.id,
    title: angle.title,
    tone: activeTone,
    text: texts[index],
    claimIds: ['claim-identity'],
    disclosure,
    promptVersion: wManifest.promptHashes?.[AGENT_IDS.WRITER] ?? null,
    schemaVersion: wManifest.schemaHashes?.[AGENT_IDS.WRITER] ?? null
  }));
  candidate.selectedDraftId = candidate.drafts[0].id;
  candidate.guardian = null;
  if (candidate.review?.decision === 'approved' && candidate.review?.stale !== true) {
    candidate.review = { ...candidate.review, stale: true, staleReason: '전략·초안이 다시 생성되어 승인이 무효화되었습니다.' };
    candidate.workflowState = 'stale';
    candidate.blockers = ['전략·초안이 다시 생성되어 승인이 무효화되었습니다.'];
  } else {
    candidate.review = null;
    candidate.workflowState = 'draft_ready';
    candidate.blockers = [];
  }
  bump(candidate, clock, 'copy_bundle_created', { angleCount: 4, draftCount: 4 });
  return candidate;
}

function selectDraft(candidate, payload, clock) {
  if (!candidate.drafts?.length) {
    throw new ApplicationCommandError('Drafts do not exist.', { code: 'draft_not_ready', statusCode: 422 });
  }
  const draftId = cleanString(payload.draftId, { required: true, max: 80, label: 'draftId' });
  const exists = candidate.drafts.some((draft) => draft.id === draftId);
  if (!exists) {
    throw new ApplicationCommandError('Draft not found.', { code: 'not_found', statusCode: 404 });
  }
  if (candidate.selectedDraftId === draftId) {
    bump(candidate, clock, 'draft_selected', { draftId, unchanged: true });
    return { candidate, changedSelection: false };
  }
  const hadApprovedReview = candidate.review?.decision === 'approved' && candidate.review?.stale !== true;
  candidate.selectedDraftId = draftId;
  candidate.guardian = null;
  if (hadApprovedReview) {
    candidate.review = { ...candidate.review, stale: true, staleReason: '선택 초안이 변경되어 재검수·재승인이 필요합니다.' };
    candidate.workflowState = 'stale';
    candidate.blockers = ['선택 초안이 변경되어 재검수·재승인이 필요합니다.'];
  } else {
    candidate.review = null;
    candidate.workflowState = 'draft_ready';
    candidate.blockers = [];
  }
  bump(candidate, clock, 'draft_selected', { draftId, unchanged: false });
  return { candidate, changedSelection: true };
}

function editDraft(candidate, payload, clock) {
  if (!candidate.drafts?.length) throw new ApplicationCommandError('Drafts do not exist.', { code: 'draft_not_ready', statusCode: 422 });
  const draftId = cleanString(payload.draftId, { required: true, max: 80, label: 'draftId' });
  const text = cleanString(payload.text, { required: true, max: 5000, label: 'text' });
  if ([...text].length > 500) {
    throw new ApplicationCommandError('Draft text must not exceed 500 code points.', {
      code: 'invalid_input',
      statusCode: 422,
      details: { field: 'text', rule: 'maxCodePoints', max: 500 }
    });
  }
  const index = candidate.drafts.findIndex((draft) => draft.id === draftId);
  if (index < 0) throw new ApplicationCommandError('Draft not found.', { code: 'not_found', statusCode: 404 });
  const hadApprovedReview = candidate.review?.decision === 'approved' && candidate.review?.stale !== true;
  candidate.drafts[index] = { ...candidate.drafts[index], text };
  candidate.selectedDraftId = draftId;
  candidate.guardian = null;
  if (hadApprovedReview) {
    candidate.review = { ...candidate.review, stale: true, staleReason: '승인 후 초안 내용이 변경되었습니다.' };
    candidate.workflowState = 'stale';
    candidate.blockers = ['승인 후 초안 내용이 변경되어 다시 검토해야 합니다.'];
  } else {
    candidate.review = null;
    candidate.workflowState = 'draft_ready';
    candidate.blockers = [];
  }
  bump(candidate, clock, 'draft_edited', { draftId });
  return candidate;
}

function runGuardian(candidate, clock, state = null) {
  if (!candidate.drafts?.length || candidate.drafts.length !== 4) {
    throw new ApplicationCommandError('Four drafts are required for Guardian review.', { code: 'draft_not_ready', statusCode: 422 });
  }
  chargeEpochBudget(candidate, { chars: JSON.stringify(candidate.drafts).length });
  const now = nowIso(clock);

  const issueDecision = evaluateIssueProductDecision({
    issueSourceGrade: candidate.issueSourceGrade ?? 'none',
    productRelationGrade: candidate.productRelationGrade ?? 'none',
    matchState: candidate.exactMatchStatus,
    personIdentifiedFromImageOnly: candidate.personIdentifiedFromImageOnly === true
  });
  const mediaResolution = resolveMediaPublicationFallback({
    discoveryMediaState: candidate.discoveryMediaState ?? 'none',
    publicationMediaRights: candidate.mediaRights,
    publishableMediaUrl: candidate.publishableMediaUrl ?? '',
    aiGeneratedDepictsRealPerson: candidate.aiGeneratedDepictsRealPerson === true,
    syntheticDeceptiveBeforeAfter: candidate.syntheticDeceptiveBeforeAfter === true
  });

  const canProceedToDraftGuardian =
    ['exact', 'substitute'].includes(candidate.exactMatchStatus)
    || (issueDecision.routeOutcome === 'information_only' && ['exact', 'likely'].includes(candidate.exactMatchStatus));

  if (!canProceedToDraftGuardian || !['verified', 'limited'].includes(candidate.verifierDecision)) {
    candidate.guardian = {
      agentId: AGENT_IDS.GUARDIAN,
      decision: 'block',
      blockers: ['제품 동일성(정품/검증 대체품) 또는 검증 결정 기준이 충분하지 않습니다.'],
      warnings: [],
      reviewedAt: now,
      boundMaterialRevision: candidate.materialRevision
    };
    candidate.workflowState = 'blocked';
    candidate.blockers = [...candidate.guardian.blockers];
    bump(candidate, clock, 'guardian_blocked');
    return candidate;
  }

  let affiliateMappingError = null;
  let affiliateMappingWarning = null;
  if (candidate.affiliate) {
    const desiredState = candidate.affiliateMappingState
      || ((candidate.exactMatchStatus === 'substitute' || issueDecision.allowedWordingCeiling === 'alternative_only')
        ? 'alternative'
        : 'exact');
    if (issueDecision.issueLinked && !issueDecision.exactAffiliateAllowed && !issueDecision.alternativeAffiliateAllowed) {
      affiliateMappingError = `현재 이슈·관계 등급(${issueDecision.issueSourceGrade}+${issueDecision.productRelationGrade})에서는 제휴 링크 연결이 허용되지 않습니다.`;
      candidate.affiliateMapping = null;
    } else if (desiredState === 'exact' && issueDecision.issueLinked && !issueDecision.exactAffiliateAllowed) {
      affiliateMappingError = `대체 후보 연계(${issueDecision.issueSourceGrade}+${issueDecision.productRelationGrade})에서는 동일 모델(exact) 제휴 연결이 금지되며 alternative 매핑만 허용됩니다(AT-30).`;
      candidate.affiliateMapping = null;
    } else {
      const mappingCheck = buildAffiliateMapping({
        candidateId: candidate.id,
        productState: candidate.exactMatchStatus,
        state: desiredState,
        affiliateNetwork: candidate.affiliateNetwork,
        acquisitionMode: 'manual_owner_link',
        destinationUrl: candidate.destinationUrl,
        canonicalListingSnapshot: {
          brand: candidate.brand,
          model: candidate.model,
          variant: candidate.variant,
          seller: candidate.seller,
          destinationUrl: candidate.destinationUrl,
          capturedAt: candidate.evidencePacket?.observedAt || now
        },
        sources: collectSources(candidate),
        requiredDisclosureText: candidate.disclosure,
        lockedNonCommercialAfterPublish: candidate.lockedNonCommercialAfterPublish === true,
        verifiedAt: candidate.evidencePacket?.observedAt || now
      });
      if (!mappingCheck.ok) {
        affiliateMappingError = mappingCheck.message;
        candidate.affiliateMapping = null;
      } else {
        candidate.affiliateMapping = mappingCheck.mapping;
        affiliateMappingWarning = mappingCheck.warningKo ?? null;
      }
    }
  } else {
    candidate.affiliateMapping = null;
  }

  const monetizedShowcaseCards = (state?.candidates ?? [])
    .filter((item) => item.id !== candidate.id && item.cardNumber != null)
    .map((item) => projectPublicShowcaseCard(item, { now }))
    .filter((proj) => proj.projected && proj.card.verifiedDestinationUrl !== null)
    .map((proj) => proj.card);
  const monetizedCardNumbers = monetizedShowcaseCards.map((c) => Number(String(c.cardNumber).replace(/^#/, '')));

  // The Guardian reads the drafts as they currently stand, owner edits included, and
  // the evidence packet — never the Writer's reasoning. Its blocking findings cannot
  // be approved past (AT-08, AT-17).
  const review = runGuardianChecks({
    drafts: candidate.drafts,
    matchState: candidate.exactMatchStatus,
    verifiedClaimIds: (candidate.evidencePacket?.claimEvidence ?? []).map((claim) => claim.claimId),
    personalUseConfirmed: candidate.personalUse === 'confirmed',
    mediaRightsResolved: SAFE_MEDIA_RIGHTS.has(candidate.mediaRights) && mediaResolution.publishable,
    discoveryMediaState: candidate.discoveryMediaState ?? 'none',
    publicationMediaRights: candidate.mediaRights,
    publishableMediaUrl: candidate.publishableMediaUrl ?? '',
    aiGeneratedDepictsRealPerson: candidate.aiGeneratedDepictsRealPerson === true,
    syntheticDeceptiveBeforeAfter: candidate.syntheticDeceptiveBeforeAfter === true,
    issueSourceGrade: candidate.issueSourceGrade ?? 'none',
    productRelationGrade: candidate.productRelationGrade ?? 'none',
    personIdentifiedFromImageOnly: candidate.personIdentifiedFromImageOnly === true,
    affiliate: candidate.affiliate,
    affiliateNetwork: candidate.affiliateNetwork,
    affiliateMappingState: candidate.affiliateMapping?.state || candidate.affiliateMappingState || '',
    affiliateMappingError,
    disclosure: candidate.disclosure,
    publicFigureVerifiedEndorsement: issueDecision.publicFigureVerifiedEndorsement === true,
    activeMonetizedShowcaseCount: monetizedShowcaseCards.length,
    monetizedCardNumbers,
    enforceOffsetZeroDisclosure: Boolean(candidate.affiliate),
    lockedNonCommercialAfterPublish: candidate.lockedNonCommercialAfterPublish === true
  });

  const gManifest = buildVersionManifest();
  candidate.guardian = {
    agentId: AGENT_IDS.GUARDIAN,
    promptVersion: gManifest.promptHashes?.[AGENT_IDS.GUARDIAN] ?? null,
    schemaVersion: gManifest.schemaHashes?.[AGENT_IDS.GUARDIAN] ?? null,
    decision: review.decision,
    checks: review.checks,
    revisionRequests: review.revisionRequests,
    nonOverridableBlockers: review.nonOverridableBlockers,
    blockers: review.revisionRequests.length
      ? [...new Set(review.revisionRequests.map((item) => item.problem))]
      : [],
    warnings: [
      ...(candidate.synthetic
        ? ['예시 데이터는 현재 시장 사실이 아닙니다.']
        : ['현재 검증 근거는 사용자 제공 자료이며 네트워크 재검증을 수행하지 않았습니다.']),
      ...(affiliateMappingWarning ? [affiliateMappingWarning] : [])
    ],
    reviewedAt: nowIso(clock),
    boundMaterialRevision: candidate.materialRevision
  };
  candidate.review = null;
  candidate.workflowState = review.decision === 'pass'
    ? 'guardian_pass'
    : review.decision === 'block' ? 'blocked' : 'guardian_revise';
  candidate.blockers = [...candidate.guardian.blockers];
  bump(candidate, clock, 'guardian_reviewed', { decision: review.decision });
  return candidate;
}

function recordReviewDecision(candidate, payload, clock, state = null) {
  const decision = cleanString(payload.decision, { required: true, max: 32, label: 'decision' });
  if (!REVIEW_DECISIONS.has(decision)) {
    throw new ApplicationCommandError('Review decision is invalid.', {
      code: 'invalid_input', statusCode: 422, details: { field: 'decision', rule: 'invalid' }
    });
  }

  let approvedDraftId = null;
  let approvalHash = null;

  if (decision === 'approved') {
    if (candidate.suppression?.active === true) {
      throw new ApplicationCommandError('Owner-suppressed candidate cannot be approved until restored.', {
        code: 'candidate_suppressed',
        statusCode: 422
      });
    }
    if (candidate.guardian?.decision !== 'pass') {
      throw new ApplicationCommandError('Guardian pass is required before approval.', { code: 'guardian_gate', statusCode: 422 });
    }
    if (candidate.guardian.boundMaterialRevision !== candidate.materialRevision) {
      throw new ApplicationCommandError('Guardian review is stale. Run Guardian again.', { code: 'stale_guardian', statusCode: 409 });
    }
    const requestedDraftId = payload.draftId ? cleanString(payload.draftId, { max: 80 }) : null;
    const currentSelectedId = candidate.selectedDraftId || candidate.drafts?.[0]?.id || null;
    if (requestedDraftId && requestedDraftId !== currentSelectedId) {
      throw new ApplicationCommandError('Selected draft changed since Guardian review. Select the draft and run Guardian first.', {
        code: 'stale_guardian',
        statusCode: 409
      });
    }
    const approvedDraft = (candidate.drafts ?? []).find((d) => d.id === currentSelectedId);
    if (!approvedDraft) {
      throw new ApplicationCommandError('Approved draft not found.', { code: 'draft_not_ready', statusCode: 422 });
    }
    approvedDraftId = approvedDraft.id;
    approvalHash = computeApprovalHash({
      candidateId: candidate.id,
      boundMaterialRevision: candidate.materialRevision,
      draftId: approvedDraft.id,
      draftText: approvedDraft.text,
      boundCandidateRevision: candidate.revision
    });

    if (candidate.cardNumber == null && ['exact', 'substitute'].includes(candidate.exactMatchStatus)) {
      const currentMax = Math.max(
        Number(state?.nextCardNumber ?? 0),
        ...(state?.candidates ?? []).map((item) => Number(item.cardNumber ?? 0))
      );
      candidate.cardNumber = currentMax + 1;
      if (state) state.nextCardNumber = candidate.cardNumber;
    }
  }

  const decidedAt = nowIso(clock);
  candidate.review = {
    decision,
    actor: 'owner',
    approvedDraftId,
    approvalHash,
    boundMaterialRevision: candidate.materialRevision,
    boundCandidateRevision: candidate.revision,
    decidedAt,
    stale: false
  };
  candidate.workflowState = decision === 'approved' ? 'approved' : decision;
  candidate.blockers = [];
  bump(candidate, clock, 'human_review_decision', { decision, approvedDraftId });
  return candidate;
}

function reopenRejectedCandidate(candidate, clock) {
  if (candidate.workflowState !== 'rejected') {
    throw new ApplicationCommandError('Only owner-rejected candidates can increment lifecycle_epoch.', {
      code: 'reopen_requires_rejected_state',
      statusCode: 422
    });
  }
  candidate.lifecycleEpoch = (candidate.lifecycleEpoch ?? 1) + 1;
  candidate.epochBudget = createFreshEpochBudget(candidate.lifecycleEpoch, {
    maxInvocations: candidate.epochBudget?.maxInvocations ?? 16,
    maxCostKrw: candidate.epochBudget?.maxCostKrw ?? 150
  });
  candidate.workflowState = 'verification_needed';
  candidate.review = null;
  bump(candidate, clock, 'reopen_rejected_candidate', { lifecycleEpoch: candidate.lifecycleEpoch });
  return candidate;
}

function lockNonCommercialShowcase(candidate, clock) {
  if (candidate.workflowState !== 'approved' || candidate.affiliate === true) {
    throw new ApplicationCommandError('Only approved non-commercial candidates can be locked as non-commercial published posts.', {
      code: 'lock_requires_approved_non_commercial',
      statusCode: 422
    });
  }
  candidate.lockedNonCommercialAfterPublish = true;
  bump(candidate, clock, 'lock_non_commercial_showcase');
  return candidate;
}

const REQUIRED_RECONFIRM_KEYS = ['brand', 'model', 'variant', 'seller', 'destinationUrl'];

/**
 * Bounded operator snapshot re-confirmation (`PLATFORM_DECISION.md`, `U-03`, `AT-44`, `AT-48`):
 * - Human-routed (`0` specialist model budget invocations charged),
 * - Requires explicit `{ brand, model, variant, seller, destinationUrl }` byte-equal to the bound snapshot
 *   (mismatch persists `stale` withdrawal and invalidates active schedules),
 * - Preserves existing `strategies` and `drafts`,
 * - Re-runs deterministic `runGuardianChecks`,
 * - Binds a fresh `approvalHash` to the updated `materialRevision` (keeping already-published post hashes consumed so a second Threads root post cannot be scheduled).
 */
function reconfirmShowcaseSnapshot(candidate, payload, clock, state = null) {
  if (candidate.suppression?.active === true) {
    throw new ApplicationCommandError('Owner-suppressed candidate cannot be reconfirmed until restored.', {
      code: 'candidate_suppressed',
      statusCode: 422
    });
  }
  if (candidate.workflowState === 'duplicate_review') {
    throw new ApplicationCommandError('Duplicate review must be resolved first.', {
      code: 'duplicate_review_required',
      statusCode: 422
    });
  }
  if (
    candidate.workflowState !== 'approved'
    || candidate.review?.decision !== 'approved'
    || candidate.review?.stale === true
    || candidate.cardNumber == null
  ) {
    throw new ApplicationCommandError('Only active approved showcase cards can be reconfirmed.', {
      code: 'reconfirm_requires_approved_state',
      statusCode: 422
    });
  }
  if (!candidate.evidencePacket || candidate.strategies?.angles?.length !== 4 || candidate.drafts?.length !== 4) {
    throw new ApplicationCommandError('Verified evidence, strategies, and drafts are required for snapshot reconfirmation.', {
      code: 'reconfirm_artifacts_missing',
      statusCode: 422
    });
  }

  const rawPayload = payload && typeof payload === 'object' ? payload : {};
  for (const key of REQUIRED_RECONFIRM_KEYS) {
    if (!(key in rawPayload) || typeof rawPayload[key] !== 'string') {
      throw new ApplicationCommandError(`Snapshot field '${key}' is required as a string.`, {
        code: 'snapshot_fields_required',
        statusCode: 422,
        details: { field: key, rule: 'required' }
      });
    }
  }

  const boundSnap = candidate.affiliateMapping?.canonicalListingSnapshot ?? null;
  const expectedSnapshot = {
    brand: String(boundSnap?.brand ?? candidate.brand ?? ''),
    model: String(boundSnap?.model ?? candidate.model ?? ''),
    variant: String(boundSnap?.variant ?? candidate.variant ?? ''),
    seller: String(boundSnap?.seller ?? candidate.seller ?? ''),
    destinationUrl: String(boundSnap?.destinationUrl ?? candidate.destinationUrl ?? '')
  };

  const mismatchedFields = REQUIRED_RECONFIRM_KEYS.filter((key) => rawPayload[key] !== expectedSnapshot[key]);
  const observedAt = nowIso(clock);
  const expiryCheck = evaluateShowcaseCardExpiry(candidate, { now: observedAt });
  if (!expiryCheck || expiryCheck.expired) {
    const expMsg = '쇼케이스 유효기간(7일 / 이슈형 12시간)이 만료되어 무예산 연장 대신 1단계 근거 재검증 및 재승인이 필요합니다.';
    markApprovedCandidateStaleOnInvalidation(candidate, expMsg);
    invalidateActiveSchedulesForCandidate(state, candidate.id, 'showcase_ttl_expired_stale', observedAt);
    bump(candidate, clock, 'showcase_ttl_expired_stale', { cardNumber: candidate.cardNumber });
    return {
      ok: false,
      expiredStale: true,
      resultLabel: 'showcase_ttl_expired_stale'
    };
  }

  if (mismatchedFields.length > 0) {
    const driftMsg = '스냅샷 재확인 중 상품·옵션·판매자·도착 URL 변경이 감지되어 승인이 무효화되고 공개 쇼케이스에서 철회되었습니다(AT-44).';
    markApprovedCandidateStaleOnInvalidation(candidate, driftMsg);
    invalidateActiveSchedulesForCandidate(state, candidate.id, 'showcase_snapshot_drift_detected', observedAt);
    bump(candidate, clock, 'showcase_snapshot_drift_stale', { mismatchedFields });
    return {
      ok: false,
      driftDetected: true,
      mismatchedFields,
      resultLabel: 'showcase_snapshot_drift_stale'
    };
  }

  const issueDecision = evaluateIssueProductDecision({
    issueSourceGrade: candidate.issueSourceGrade ?? 'none',
    productRelationGrade: candidate.productRelationGrade ?? 'none',
    matchState: candidate.exactMatchStatus,
    personIdentifiedFromImageOnly: candidate.personIdentifiedFromImageOnly === true
  });
  const mediaResolution = resolveMediaPublicationFallback({
    discoveryMediaState: candidate.discoveryMediaState ?? 'none',
    publicationMediaRights: candidate.mediaRights,
    publishableMediaUrl: candidate.publishableMediaUrl ?? '',
    aiGeneratedDepictsRealPerson: candidate.aiGeneratedDepictsRealPerson === true,
    syntheticDeceptiveBeforeAfter: candidate.syntheticDeceptiveBeforeAfter === true
  });

  // Refresh evidence observation timestamp without charging `epochBudget`
  candidate.evidencePacket = {
    ...candidate.evidencePacket,
    observedAt,
    sources: (candidate.evidencePacket.sources ?? []).map((s) => ({ ...s, observedAt })),
    freshness: {
      ...(candidate.evidencePacket.freshness ?? {}),
      state: 'fresh',
      evaluatedAt: observedAt,
      reasons: []
    }
  };
  candidate.freshnessState = 'fresh';

  let affiliateMappingError = null;
  let affiliateMappingWarning = null;
  if (candidate.affiliate) {
    const desiredState = candidate.affiliateMapping?.state
      || candidate.affiliateMappingState
      || ((candidate.exactMatchStatus === 'substitute' || issueDecision.allowedWordingCeiling === 'alternative_only')
        ? 'alternative'
        : 'exact');
    const mappingCheck = buildAffiliateMapping({
      candidateId: candidate.id,
      productState: candidate.exactMatchStatus,
      state: desiredState,
      affiliateNetwork: candidate.affiliateNetwork,
      acquisitionMode: 'manual_owner_link',
      destinationUrl: candidate.destinationUrl,
      canonicalListingSnapshot: {
        ...expectedSnapshot,
        capturedAt: observedAt
      },
      sources: candidate.evidencePacket.sources ?? collectSources(candidate),
      requiredDisclosureText: candidate.disclosure,
      lockedNonCommercialAfterPublish: candidate.lockedNonCommercialAfterPublish === true,
      verifiedAt: observedAt
    });
    if (!mappingCheck.ok) {
      affiliateMappingError = mappingCheck.message;
      candidate.affiliateMapping = null;
    } else {
      candidate.affiliateMapping = mappingCheck.mapping;
      affiliateMappingWarning = mappingCheck.warningKo ?? null;
    }
  }

  const monetized = computeActiveMonetizedShowcase(state, candidate.id, observedAt);
  const guardianCheck = runGuardianChecks({
    drafts: candidate.drafts,
    matchState: candidate.exactMatchStatus,
    verifiedClaimIds: (candidate.evidencePacket?.claimEvidence ?? []).map((c) => c.claimId),
    personalUseConfirmed: candidate.personalUse === 'confirmed',
    mediaRightsResolved: SAFE_MEDIA_RIGHTS.has(candidate.mediaRights) && mediaResolution.publishable,
    discoveryMediaState: candidate.discoveryMediaState ?? 'none',
    publicationMediaRights: candidate.mediaRights,
    publishableMediaUrl: candidate.publishableMediaUrl ?? '',
    aiGeneratedDepictsRealPerson: candidate.aiGeneratedDepictsRealPerson === true,
    syntheticDeceptiveBeforeAfter: candidate.syntheticDeceptiveBeforeAfter === true,
    issueSourceGrade: candidate.issueSourceGrade ?? 'none',
    productRelationGrade: candidate.productRelationGrade ?? 'none',
    personIdentifiedFromImageOnly: candidate.personIdentifiedFromImageOnly === true,
    affiliate: candidate.affiliate,
    affiliateNetwork: candidate.affiliateNetwork,
    affiliateMappingState: candidate.affiliateMapping?.state || candidate.affiliateMappingState || '',
    affiliateMappingError,
    disclosure: candidate.disclosure,
    publicFigureVerifiedEndorsement: issueDecision.publicFigureVerifiedEndorsement === true,
    activeMonetizedShowcaseCount: monetized.activeMonetizedShowcaseCount,
    monetizedCardNumbers: monetized.monetizedCardNumbers,
    enforceOffsetZeroDisclosure: Boolean(candidate.affiliate),
    lockedNonCommercialAfterPublish: candidate.lockedNonCommercialAfterPublish === true
  });

  if (guardianCheck.decision !== 'pass') {
    const blockMsg = guardianCheck.revisionRequests[0]?.problem
      || '스냅샷 재확인 시 Guardian 검수 조건을 통과하지 못해 승인이 무효화되었습니다.';
    markApprovedCandidateStaleOnInvalidation(candidate, blockMsg);
    invalidateActiveSchedulesForCandidate(state, candidate.id, 'showcase_reconfirm_guardian_blocked', observedAt);
    bump(candidate, clock, 'showcase_reconfirm_guardian_blocked', { decision: guardianCheck.decision });
    return {
      ok: false,
      guardianBlocked: true,
      resultLabel: 'showcase_reconfirm_guardian_blocked'
    };
  }

  const nextMaterialRevision = materialRevision(candidate);
  candidate.guardian = {
    ...(candidate.guardian ?? { agentId: AGENT_IDS.GUARDIAN }),
    decision: 'pass',
    checks: guardianCheck.checks,
    revisionRequests: [],
    nonOverridableBlockers: [],
    blockers: [],
    warnings: [
      ...(candidate.synthetic
        ? ['예시 데이터는 현재 시장 사실이 아닙니다.']
        : ['현재 검증 근거는 사용자 제공 자료이며 네트워크 재검증을 수행하지 않았습니다.']),
      ...(affiliateMappingWarning ? [affiliateMappingWarning] : [])
    ],
    reviewedAt: observedAt,
    boundMaterialRevision: nextMaterialRevision
  };

  const approvedDraftId = candidate.review.approvedDraftId || candidate.selectedDraftId || candidate.drafts[0].id;
  const approvedDraft = candidate.drafts.find((d) => d.id === approvedDraftId) ?? candidate.drafts[0];
  const prevApprovalHash = candidate.review.approvalHash ?? null;
  const nextApprovalHash = computeApprovalHash({
    candidateId: candidate.id,
    boundMaterialRevision: nextMaterialRevision,
    draftId: approvedDraft.id,
    draftText: approvedDraft.text,
    boundCandidateRevision: candidate.revision
  });

  candidate.review = {
    ...candidate.review,
    decision: 'approved',
    approvedDraftId: approvedDraft.id,
    approvalHash: nextApprovalHash,
    boundMaterialRevision: nextMaterialRevision,
    boundCandidateRevision: candidate.revision,
    reconfirmedAt: observedAt,
    stale: false
  };
  candidate.workflowState = 'approved';
  candidate.blockers = [];

  if (state) {
    const hashSet = new Set(Array.isArray(state.consumedApprovalHashes) ? state.consumedApprovalHashes : []);
    const candidateSchedules = (state.schedules ?? []).filter((s) => s.candidateId === candidate.id);
    const alreadyDispatchedOrPublished =
      candidate.lockedNonCommercialAfterPublish === true
      || candidateSchedules.some((s) =>
        [SCHEDULE_STATES.PUBLISHED, SCHEDULE_STATES.UNKNOWN_REMOTE_STATE, SCHEDULE_STATES.DISPATCHING].includes(s.status)
        || s.invalidationReason === 'remote_policy_rejected'
      );
    if (alreadyDispatchedOrPublished) {
      // Prevent a second Threads root post from being scheduled off a TTL-extended showcase card (`CLAUDE.md` §5, `PUBLISHING_SPEC.md` §3)
      hashSet.add(nextApprovalHash);
    } else {
      for (const sched of candidateSchedules) {
        if (
          [SCHEDULE_STATES.SCHEDULED, SCHEDULE_STATES.HELD, SCHEDULE_STATES.READY].includes(sched.status)
          && sched.draftId === approvedDraft.id
        ) {
          if (sched.approvalHash) hashSet.delete(sched.approvalHash);
          sched.boundMaterialRevision = nextMaterialRevision;
          sched.approvalHash = nextApprovalHash;
          sched.idempotencyKey = `pub-idem-${nextApprovalHash.slice(0, 24)}`;
          sched.updatedAt = observedAt;
          hashSet.add(nextApprovalHash);
        }
      }
      if (prevApprovalHash && !candidateSchedules.some((s) => s.approvalHash === prevApprovalHash)) {
        hashSet.delete(prevApprovalHash);
      }
    }
    state.consumedApprovalHashes = [...hashSet];
  }

  bump(candidate, clock, 'showcase_snapshot_reconfirmed', {
    cardNumber: candidate.cardNumber,
    approvalHash: nextApprovalHash
  });
  return {
    ok: true,
    driftDetected: false,
    approvalHash: nextApprovalHash,
    resultLabel: 'showcase_snapshot_reconfirmed'
  };
}

function nextAction(candidate) {
  if (candidate.workflowState === 'stale') return { label: '다시 확인', action: 'open_workspace', disabled: false, reason: candidate.blockers[0] ?? '승인한 버전과 현재 버전이 다릅니다.' };
  if (candidate.workflowState === 'verification_needed' || candidate.workflowState === 'evidence_partial') return { label: '근거 확인', action: 'open_workspace', disabled: false, reason: candidate.blockers[0] ?? null };
  if (candidate.workflowState === 'evidence_ready') return { label: '전략 4개 만들기', action: 'request_strategies', disabled: false, reason: null };
  if (candidate.workflowState === 'strategy_ready') return { label: '초안 4개 만들기', action: 'request_drafts', disabled: false, reason: null };
  if (candidate.workflowState === 'draft_ready') return { label: 'Guardian 검수', action: 'run_guardian', disabled: false, reason: null };
  if (candidate.workflowState === 'guardian_revise') return { label: '수정사항 보기', action: 'open_workspace', disabled: false, reason: candidate.blockers[0] ?? null };
  if (candidate.workflowState === 'guardian_pass') return { label: '승인 검토', action: 'open_workspace', disabled: false, reason: null };
  if (candidate.workflowState === 'approved') return { label: '승인됨', action: 'open_workspace', disabled: false, reason: '외부 게시 기능은 꺼져 있습니다.' };
  if (candidate.workflowState === 'held') return { label: '보류 상세', action: 'open_workspace', disabled: false, reason: null };
  if (candidate.workflowState === 'rejected') return { label: '거절 상세', action: 'open_workspace', disabled: false, reason: null };
  if (candidate.workflowState === 'blocked') return { label: '차단 이유 보기', action: 'open_workspace', disabled: false, reason: candidate.blockers[0] ?? null };
  return { label: '상세 보기', action: 'open_workspace', disabled: false, reason: null };
}

function computeActiveMonetizedShowcase(state, excludeCandidateId, now) {
  const monetizedCards = (state?.candidates ?? [])
    .filter((item) => item.id !== excludeCandidateId && item.cardNumber != null)
    .map((item) => projectPublicShowcaseCard(item, { now }))
    .filter((proj) => proj.projected && proj.card.verifiedDestinationUrl !== null)
    .map((proj) => proj.card);
  return {
    activeMonetizedShowcaseCount: monetizedCards.length,
    monetizedCardNumbers: monetizedCards.map((c) => Number(String(c.cardNumber).replace(/^#/, '')))
  };
}

function liveCandidateFreshness(candidate, evalNow) {
  if (!candidate?.evidencePacket?.observedAt) return candidate?.freshnessState ?? 'stale';
  const ttlHours = candidate.priceClaimed ? 4 : candidate.issueLinked ? 12 : 24;
  return evaluateFreshness({
    observedAt: candidate.evidencePacket.observedAt,
    now: evalNow,
    ttlHours
  }).state;
}

function toCandidateReadModel(candidate, { now, schedules = [], monetized = { activeMonetizedShowcaseCount: 0, monetizedCardNumbers: [] } } = {}) {
  const evalNow = now || candidate.updatedAt;
  const candidateSchedules = schedules
    .filter((s) => s.candidateId === candidate.id)
    .map((s) => structuredClone(s));
  const freshnessState = liveCandidateFreshness(candidate, evalNow);
  const issueDecision = evaluateIssueProductDecision({
    issueSourceGrade: candidate.issueSourceGrade ?? 'none',
    productRelationGrade: candidate.productRelationGrade ?? 'none',
    matchState: candidate.exactMatchStatus,
    personIdentifiedFromImageOnly: candidate.personIdentifiedFromImageOnly === true
  });
  const mediaResolution = resolveMediaPublicationFallback({
    discoveryMediaState: candidate.discoveryMediaState ?? 'none',
    publicationMediaRights: candidate.mediaRights ?? 'not_required',
    publishableMediaUrl: candidate.publishableMediaUrl ?? '',
    aiGeneratedDepictsRealPerson: candidate.aiGeneratedDepictsRealPerson === true,
    syntheticDeceptiveBeforeAfter: candidate.syntheticDeceptiveBeforeAfter === true
  });
  const showcaseProjection = candidate.cardNumber != null
    ? projectPublicShowcaseCard(candidate, { now: evalNow })
    : { projected: false, card: null };
  return {
    id: candidate.id,
    synthetic: candidate.synthetic,
    sourceMode: candidate.sourceMode,
    name: candidate.name,
    brand: candidate.brand,
    model: candidate.model,
    variant: candidate.variant,
    seller: candidate.seller ?? '',
    sourceRef: candidate.sourceRef,
    lane: candidate.lane,
    whyNow: candidate.whyNow,
    readerValue: candidate.readerValue,
    opportunityScore: candidate.opportunityScore,
    evidenceReadiness: candidate.evidenceReadiness,
    riskLevel: candidate.riskLevel,
    exactMatchStatus: candidate.exactMatchStatus,
    matchStateLabel: MATCH_STATE_LABELS_KO[candidate.exactMatchStatus] ?? candidate.exactMatchStatus,
    verifierDecision: candidate.verifierDecision ?? null,
    verifierDecisionLabel: candidate.verifierDecision
      ? VERIFIER_DECISION_LABELS_KO[candidate.verifierDecision]
      : null,
    freshnessState,
    independentOrigins: candidate.evidencePacket?.independentOrigins ?? 0,
    prohibitedClaims: structuredClone(candidate.evidencePacket?.prohibitedClaims ?? []),
    unresolvedQuestions: structuredClone(candidate.evidencePacket?.unresolvedQuestions ?? []),
    ownerDeclaredSubstitute: candidate.ownerDeclaredSubstitute === true,
    sourceOrigin: candidate.sourceOrigin ?? '',
    corroborationRef: candidate.corroborationRef ?? '',
    corroborationOrigin: candidate.corroborationOrigin ?? '',
    mediaRights: candidate.mediaRights,
    discoveryMediaState: candidate.discoveryMediaState ?? 'none',
    aiGeneratedDepictsRealPerson: candidate.aiGeneratedDepictsRealPerson === true,
    syntheticDeceptiveBeforeAfter: candidate.syntheticDeceptiveBeforeAfter === true,
    mediaSelectedTreatment: mediaResolution.selectedTreatment,
    mediaReuploadAllowed: mediaResolution.reuploadAllowed,
    issueSourceGrade: candidate.issueSourceGrade ?? 'none',
    productRelationGrade: candidate.productRelationGrade ?? 'none',
    personIdentifiedFromImageOnly: candidate.personIdentifiedFromImageOnly === true,
    issueLinked: Boolean(candidate.issueLinked || issueDecision.issueLinked),
    issueRouteOutcome: issueDecision.routeOutcome,
    issueAllowedWordingCeiling: issueDecision.allowedWordingCeiling,
    issueCardLabelKo: issueDecision.candidateCardLabelKo,
    personalUse: candidate.personalUse,
    affiliate: candidate.affiliate,
    affiliateNetwork: candidate.affiliateNetwork ?? '',
    affiliateMappingState: candidate.affiliateMappingState ?? '',
    destinationUrl: candidate.destinationUrl ?? '',
    publishableMediaUrl: candidate.publishableMediaUrl ?? '',
    verifiedPros: structuredClone(candidate.verifiedPros ?? []),
    verifiedLimitation: candidate.verifiedLimitation ?? '',
    advisoryPriceKrw: candidate.advisoryPriceKrw ?? 0,
    advisoryCommissionRate: candidate.advisoryCommissionRate ?? null,
    advisoryYield: candidate.affiliate && (candidate.advisoryPriceKrw ?? 0) > 0
      ? estimateNetYieldKrw({
          priceKrw: candidate.advisoryPriceKrw,
          commissionRate: candidate.advisoryCommissionRate ?? (candidate.affiliateNetwork === AFFILIATE_NETWORKS.NAVER_SHOPPING_CONNECT ? 0.08 : 0.03),
          runTokenCostKrw: candidate.epochBudget?.costKrw ?? 0
        })
      : null,
    disclosure: candidate.disclosure,
    cardNumber: candidate.cardNumber ?? null,
    cardCode: candidate.cardNumber != null ? formatCardNumber(candidate.cardNumber) : null,
    lifecycleEpoch: candidate.lifecycleEpoch ?? 1,
    epochBudget: structuredClone(candidate.epochBudget ?? null),
    lockedNonCommercialAfterPublish: candidate.lockedNonCommercialAfterPublish === true,
    showcaseProjected: showcaseProjection.projected,
    showcaseCard: showcaseProjection.card ?? null,
    showcaseExpiry: evaluateShowcaseCardExpiry(candidate, { now: evalNow }),
    draftTone: candidate.draftTone === DRAFT_TONES.PLAIN ? DRAFT_TONES.PLAIN : DRAFT_TONES.POLITE,
    exportBundle: buildApprovedExportBundle(candidate, {
      now: evalNow,
      activeMonetizedShowcaseCount: monetized.activeMonetizedShowcaseCount,
      monetizedCardNumbers: monetized.monetizedCardNumbers
    }),
    provenance: buildCandidateProvenance(candidate, {
      activeMonetizedShowcaseCount: monetized.activeMonetizedShowcaseCount,
      monetizedCardNumbers: monetized.monetizedCardNumbers
    }),
    schedules: candidateSchedules,
    workflowState: candidate.workflowState,
    blockers: structuredClone(candidate.blockers),
    topBlocker: candidate.blockers[0] ?? null,
    revision: candidate.revision,
    materialRevision: candidate.materialRevision,
    strategies: structuredClone(candidate.strategies),
    drafts: structuredClone(candidate.drafts),
    selectedDraftId: candidate.selectedDraftId,
    guardian: structuredClone(candidate.guardian),
    review: structuredClone(candidate.review),
    nextAction: nextAction(candidate),
    updatedAt: candidate.updatedAt
  };
}

export function toTodayReadModel(state, { now } = {}) {
  const evalNow = now || state.updatedAt;
  const allSchedules = Array.isArray(state.schedules) ? state.schedules : [];
  // The first five are not simply the five highest scores, and every inclusion or
  // exclusion states its reason (RANKING_SCORING_SPEC section 11, AT-29). Returning
  // fewer than five, or none, is a valid outcome rather than a failure (AT-28).
  const selection = selectFirstScreen(state.candidates);
  const candidates = selection.selected.map((c) =>
    toCandidateReadModel(c, { now: evalNow, schedules: allSchedules, monetized: computeActiveMonetizedShowcase(state, c.id, evalNow) })
  );
  const excludedById = new Map(selection.excluded.map((item) => [item.candidateId, item]));
  const excluded = state.candidates
    .filter((candidate) => excludedById.has(candidate.id))
    .map((candidate) => ({
      ...toCandidateReadModel(candidate, {
        now: evalNow,
        schedules: allSchedules,
        monetized: computeActiveMonetizedShowcase(state, candidate.id, evalNow)
      }),
      exclusionReason: excludedById.get(candidate.id)
    }));

  const showcaseCount = state.candidates.filter(
    (candidate) => candidate.cardNumber != null && projectPublicShowcaseCard(candidate, { now: evalNow }).projected
  ).length;
  const expiringShowcaseCount = state.candidates.filter(
    (candidate) => evaluateShowcaseCardExpiry(candidate, { now: evalNow })?.expiringSoon === true
  ).length;

  const candidateById = new Map(state.candidates.map((c) => [c.id, c]));
  const queue = [...allSchedules]
    .sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')))
    .map((sched) => {
      const cand = candidateById.get(sched.candidateId) ?? null;
      return {
        ...structuredClone(sched),
        candidateName: cand?.name ?? sched.candidateId,
        cardCode: cand?.cardNumber != null ? formatCardNumber(cand.cardNumber) : null,
        candidateRevision: cand?.revision ?? null,
        evidenceFreshness: cand ? liveCandidateFreshness(cand, evalNow) : 'stale',
        affiliate: typeof sched.affiliate === 'boolean'
          ? sched.affiliate
          : (sched.destinationSnapshotHash != null || Boolean(cand?.affiliate))
      };
    });

  const analytics = buildLearningSummary(state.outcomeSnapshots ?? [], state.candidates ?? []);
  const protectedData = evaluateProtectedOperationalData(state);

  // Advisory rolling commercial-post ratio over the most recent 20 published schedules (`0/0 -> NOT_MEASURED`, never a daily quota per BS-57).
  const recentPublished = allSchedules
    .filter((s) => s.status === SCHEDULE_STATES.PUBLISHED)
    .sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')))
    .slice(0, 20);
  const publishedTotal = recentPublished.length;
  const commercialCount = recentPublished.filter((s) => {
    if (typeof s.affiliate === 'boolean') return s.affiliate;
    if (s.destinationSnapshotHash != null) return true;
    const c = candidateById.get(s.candidateId);
    return Boolean(c?.affiliate);
  }).length;
  const nonCommercialCount = publishedTotal - commercialCount;
  const commercialRatio = publishedTotal > 0 ? Number((commercialCount / publishedTotal).toFixed(4)) : null;
  const portfolioMix = {
    windowSize: 20,
    publishedTotal,
    commercialCount,
    nonCommercialCount,
    commercialRatio,
    status: publishedTotal === 0
      ? 'NOT_MEASURED'
      : commercialRatio > 0.3
        ? 'ad_heavy_warning'
        : 'balanced'
  };

  return {
    excluded,
    emptyReason: selection.emptyReason,
    showcaseCount,
    expiringShowcaseCount,
    portfolioMix,
    protectedData,
    queue,
    analytics,
    version: state.version,
    serverUpdatedAt: state.updatedAt,
    externalPublishingEnabled: false,
    fixedAgentCount: AGENT_REGISTRY.length,
    specialistCount: SPECIALIST_AGENTS.length,
    counters: {
      observed: state.candidates.length,
      recommended: candidates.length,
      verificationNeeded: state.candidates.filter((candidate) => ['verification_needed', 'evidence_partial', 'stale'].includes(candidate.workflowState)).length,
      approved: state.candidates.filter((candidate) => candidate.workflowState === 'approved').length,
      scheduled: allSchedules.filter((s) => ['scheduled', 'ready'].includes(s.status)).length,
      published: allSchedules.filter((s) => s.status === 'published').length
    },
    candidates,
    capability: {
      liveSourcesEnabled: false,
      externalPublishingEnabled: false,
      persistence: 'server_atomic_json_local_single_process',
      truthBoundary: 'owner-supplied or synthetic fixture; no live network verification'
    }
  };
}

function commandFingerprint(request) {
  return sha256({
    command: request.command,
    candidateId: request.candidateId ?? null,
    expectedRevision: request.expectedRevision ?? null,
    payload: request.payload ?? {}
  });
}

function recordCommand(state, request, response) {
  const requestId = request.requestId;
  state.commandHistory[requestId] = {
    fingerprint: commandFingerprint(request),
    command: request.command,
    candidateId: request.candidateId ?? null,
    ...(response.candidateId ? { responseCandidateId: response.candidateId } : {}),
    ...(Number.isInteger(response.revision) ? { revision: response.revision } : {}),
    result: response.result ?? 'ok',
    ...(response.pipelineStatus ? { pipelineStatus: response.pipelineStatus } : {}),
    ...(Array.isArray(response.completedStages) ? { completedStages: [...response.completedStages] } : {}),
    ...(Number.isInteger(response.acceptedCount) ? { acceptedCount: response.acceptedCount } : {}),
    ...(Number.isInteger(response.rejectedCount) ? { rejectedCount: response.rejectedCount } : {}),
    ...(Number.isInteger(response.suppressedDuplicateCount) ? { suppressedDuplicateCount: response.suppressedDuplicateCount } : {}),
    ...(Array.isArray(response.acceptedCandidateIds) ? { acceptedCandidateIds: [...response.acceptedCandidateIds] } : {}),
    ...(Array.isArray(response.rejectedItems) ? { rejectedItems: structuredClone(response.rejectedItems) } : {}),
    ...(Array.isArray(response.suppressedDuplicates) ? { suppressedDuplicates: structuredClone(response.suppressedDuplicates) } : {}),
    recordedAt: state.updatedAt
  };
  state.commandOrder = [...state.commandOrder.filter((id) => id !== requestId), requestId].slice(-MAX_COMMAND_HISTORY);
  const keep = new Set(state.commandOrder);
  for (const id of Object.keys(state.commandHistory)) if (!keep.has(id)) delete state.commandHistory[id];
}

export function applyCommandToState(state, request, clock, options = {}) {
  const requestId = cleanString(request.requestId, { required: true, max: 160, label: 'requestId' });
  const command = cleanString(request.command, { required: true, max: 80, label: 'command' });
  request = { ...request, requestId, command, payload: request.payload && typeof request.payload === 'object' ? request.payload : {} };

  const prior = state.commandHistory[requestId];
  if (prior) {
    if (prior.fingerprint !== commandFingerprint(request)) {
      throw new ApplicationCommandError('requestId was already used for a different command.', { code: 'idempotency_key_reused', statusCode: 409 });
    }
    return {
      state,
      response: {
        result: prior.result,
        ...((prior.responseCandidateId ?? prior.candidateId) ? { candidateId: prior.responseCandidateId ?? prior.candidateId } : {}),
        ...(Number.isInteger(prior.revision) ? { revision: prior.revision } : {}),
        ...(prior.pipelineStatus ? { pipelineStatus: prior.pipelineStatus } : {}),
        ...(Array.isArray(prior.completedStages) ? { completedStages: [...prior.completedStages] } : {}),
        ...(Number.isInteger(prior.acceptedCount) ? { acceptedCount: prior.acceptedCount } : {}),
        ...(Number.isInteger(prior.rejectedCount) ? { rejectedCount: prior.rejectedCount } : {}),
        ...(Number.isInteger(prior.suppressedDuplicateCount) ? { suppressedDuplicateCount: prior.suppressedDuplicateCount } : {}),
        ...(Array.isArray(prior.acceptedCandidateIds) ? { acceptedCandidateIds: [...prior.acceptedCandidateIds] } : {}),
        ...(Array.isArray(prior.rejectedItems) ? { rejectedItems: structuredClone(prior.rejectedItems) } : {}),
        ...(Array.isArray(prior.suppressedDuplicates) ? { suppressedDuplicates: structuredClone(prior.suppressedDuplicates) } : {}),
        idempotentReplay: true,
        today: toTodayReadModel(state)
      },
      changed: false
    };
  }

  if (command === 'reset_demo') {
    const protectedInfo = evaluateProtectedOperationalData(state);
    const confirmPhrase = String(request.payload?.confirmPhrase ?? '').trim();
    if (protectedInfo.hasProtectedData && confirmPhrase !== RESET_CONFIRM_PHRASE) {
      throw new ApplicationCommandError(
        'Protected operational records exist; download a backup first and supply confirmPhrase to reset.',
        {
          code: 'protected_operational_data',
          statusCode: 409,
          details: {
            nonSyntheticCount: protectedInfo.nonSyntheticCount,
            allocatedCardCount: protectedInfo.allocatedCardCount,
            monotonicNextCardNumber: protectedInfo.monotonicNextCardNumber,
            scheduleCount: protectedInfo.scheduleCount,
            outcomeCount: protectedInfo.outcomeCount,
            suppressionRuleCount: protectedInfo.suppressionRuleCount,
            hasIrreversiblePublicationHistory: protectedInfo.hasIrreversiblePublicationHistory,
            requiredPhrase: RESET_CONFIRM_PHRASE
          }
        }
      );
    }
    const preservedLedger = buildUpdatedSafetyLedger(state.safetyLedger, state, {
      resetPrePublicationCardCounter: true
    });
    const next = createInitialApplicationState({ clock });
    next.updatedAt = nowIso(clock);
    next.safetyLedger = preservedLedger;
    next.nextCardNumber = preservedLedger.monotonicNextCardNumber;
    next.consumedApprovalHashes = computeWorkingConsumedApprovalHashes(next, preservedLedger, {
      includeCurrentWorkingSet: false
    });
    const response = {
      result: 'reset',
      idempotentReplay: false,
      monotonicNextCardNumber: next.nextCardNumber,
      today: toTodayReadModel(next)
    };
    recordCommand(next, request, response);
    return { state: next, response, changed: true };
  }

  if (command === 'restore_state_backup') {
    const atRestore = nowIso(clock);
    const check = validateAndMergeRestoredState(request.payload?.backup, state, {
      now: atRestore,
      expectedVersion: APPLICATION_STATE_VERSION,
      assertSafe: assertPublicReadModelSafe
    });
    if (!check.ok) {
      throw new ApplicationCommandError(check.message || 'Invalid state backup.', {
        code: check.code || 'invalid_backup_payload',
        statusCode: check.code === 'bs60_lock_violation' ? 409 : 422
      });
    }
    const restored = check.mergedState;
    const response = {
      result: 'state_backup_restored',
      idempotentReplay: false,
      restoreSummary: check.summary,
      today: toTodayReadModel(restored, { now: atRestore })
    };
    recordCommand(restored, request, response);
    return { state: restored, response, changed: true };
  }

  if (command === 'run_scout_intake') {
    const rawItems = request.payload?.items;
    if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > 25) {
      throw new ApplicationCommandError('run_scout_intake requires payload.items array with 1..25 items.', {
        code: 'invalid_input',
        statusCode: 422,
        details: { field: 'items', rule: 'arrayLength', min: 1, max: 25 }
      });
    }
    for (const rawItem of rawItems) {
      if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
        throw new ApplicationCommandError('Each Scout intake item must be an object.', {
          code: 'invalid_input',
          statusCode: 422,
          details: { field: 'items' }
        });
      }
      cleanString(rawItem.name, { required: true, max: 160, label: 'name' });
    }

    const scoutAt = nowIso(clock);
    const sManifest = buildVersionManifest();
    const workingCandidates = [...state.candidates];
    const stagedAuditEvents = [];
    const acceptedCandidateIds = [];
    const rejectedItems = [];
    const suppressedDuplicates = [];
    const DUPLICATE_BLOCKER_PREFIX = '유사 후보 확인 필요:';

    for (const rawItem of rawItems) {
      const itemName = cleanString(rawItem.name, { required: true, max: 160, label: 'name' });
      const cleanBrand = cleanString(rawItem.brand, { max: 120 });
      const cleanModel = cleanString(rawItem.model, { max: 120 });
      const cleanVariant = cleanString(rawItem.variant, { max: 160 });
      const rawSourceRef = cleanString(rawItem.sourceRef, { max: 1200 });
      const rawCorroborationRef = cleanString(rawItem.corroborationRef, { max: 1200 });
      const extraRefs = Array.isArray(rawItem.sourceRefs)
        ? rawItem.sourceRefs.map((v) => cleanString(v, { max: 1200 })).filter(Boolean)
        : [];
      const actualSourceRefs = [...new Set([rawSourceRef, rawCorroborationRef, ...extraRefs].filter(Boolean))];
      const fenced = fenceUntrustedPayload(JSON.stringify(rawItem), { source: 'scout_batch_intake' });

      const rawIdentityConf = (
        rawItem.identityConfidence !== undefined
        && rawItem.identityConfidence !== null
        && rawItem.identityConfidence !== ''
      )
        ? Number(rawItem.identityConfidence)
        : (cleanBrand && cleanModel && actualSourceRefs.length >= 2 ? 0.85 : 0);
      const safeSignals = (rawItem.signals && typeof rawItem.signals === 'object' && !Array.isArray(rawItem.signals))
        ? rawItem.signals
        : {};
      const safeFlags = (rawItem.flags && typeof rawItem.flags === 'object' && !Array.isArray(rawItem.flags))
        ? rawItem.flags
        : {};

      const scoutEval = scoreSinbakCandidate({
        id: `scout-eval-${randomUUID()}`,
        name: itemName,
        identityConfidence: Number.isFinite(rawIdentityConf) ? rawIdentityConf : 0,
        sourceRefs: actualSourceRefs,
        signals: safeSignals,
        flags: safeFlags,
        blockedCategory: Boolean(rawItem.blockedCategory)
      });

      const noSourceStop = actualSourceRefs.length === 0;
      if (noSourceStop || scoutEval.status === 'reject') {
        const gates = noSourceStop
          ? ['출처 근거가 없습니다(no_source_evidence).', ...scoutEval.gates]
          : scoutEval.gates;
        rejectedItems.push({
          name: itemName,
          score: scoutEval.score,
          status: 'reject',
          gates
        });
        continue;
      }

      if (workingCandidates.length >= MAX_BACKUP_CANDIDATES) {
        throw new ApplicationCommandError(
          `최대 후보 보관 한도(${MAX_BACKUP_CANDIDATES}건)에 도달했습니다. 백업을 저장한 뒤 정리해 주세요.`,
          {
            code: 'candidate_capacity_exceeded',
            statusCode: 422,
            details: { maxCandidates: MAX_BACKUP_CANDIDATES }
          }
        );
      }

      // Allowlist safe discovery fields only — never pass untrusted budget/lock/commercial privilege flags
      const allowlistedScoutPayload = {
        name: itemName,
        brand: cleanBrand,
        model: cleanModel,
        variant: cleanVariant,
        sourceRef: rawSourceRef || actualSourceRefs[0] || '',
        sourceOrigin: cleanString(rawItem.sourceOrigin, { max: 120 }),
        corroborationRef: rawCorroborationRef || actualSourceRefs[1] || '',
        corroborationOrigin: cleanString(rawItem.corroborationOrigin, { max: 120 }),
        ownerDeclaredSubstitute: Boolean(rawItem.ownerDeclaredSubstitute),
        whyNow: cleanString(rawItem.whyNow || `${itemName} 실용 시연·구매 질문 관찰 후보`, { required: true, max: 300, label: 'whyNow' }),
        readerValue: cleanString(rawItem.readerValue || `${itemName} 설치·사용 적합 조건 비교`, { required: true, max: 300, label: 'readerValue' }),
        lane: cleanString(rawItem.lane || 'practical-novel', { max: 80 }),
        mediaRights: rawItem.mediaRights,
        discoveryMediaState: rawItem.discoveryMediaState,
        aiGeneratedDepictsRealPerson: Boolean(rawItem.aiGeneratedDepictsRealPerson),
        syntheticDeceptiveBeforeAfter: Boolean(rawItem.syntheticDeceptiveBeforeAfter),
        issueSourceGrade: rawItem.issueSourceGrade,
        productRelationGrade: rawItem.productRelationGrade,
        personIdentifiedFromImageOnly: Boolean(rawItem.personIdentifiedFromImageOnly),
        seller: cleanString(rawItem.seller, { max: 160 }),
        publishableMediaUrl: cleanString(rawItem.publishableMediaUrl, { max: 1200 }),
        verifiedPros: rawItem.verifiedPros,
        verifiedLimitation: rawItem.verifiedLimitation,
        draftTone: rawItem.draftTone,
        opportunityScore: scoutEval.score
      };

      const candidate = createCandidate(allowlistedScoutPayload, {
        sourceMode: 'scout_discovered',
        clock
      });
      chargeEpochBudget(candidate, { chars: fenced.fencedText.length });
      candidate.scoutAssessment = {
        agentId: AGENT_IDS.SCOUT,
        promptVersion: sManifest.promptHashes?.[AGENT_IDS.SCOUT] ?? null,
        schemaVersion: sManifest.schemaHashes?.[AGENT_IDS.SCOUT] ?? null,
        score: scoutEval.score,
        status: scoutEval.status,
        gates: scoutEval.gates,
        breakdown: scoutEval.breakdown,
        passiveDataFenceNonce: fenced.nonce,
        evaluatedAt: scoutAt
      };

      const assessment = assessCandidateDuplicate(candidate, workingCandidates, { checkedAt: scoutAt });
      if (assessment.state === DUPLICATE_STATES.EXACT_SUPPRESSED) {
        const matchedId = assessment.matchedCandidate?.candidateId ?? null;
        suppressedDuplicates.push({
          name: itemName,
          attemptedCandidateId: candidate.id,
          matchedCandidateId: matchedId,
          duplicateAssessment: assessment
        });
        stagedAuditEvents.push({
          event: 'candidate_exact_duplicate_suppressed',
          attemptedCandidateId: candidate.id,
          matchedCandidateId: matchedId,
          at: scoutAt
        });
        continue;
      }

      candidate.duplicateAssessment = assessment;
      if (assessment.state === DUPLICATE_STATES.POSSIBLE) {
        const match = assessment.matchedCandidate;
        const identity = [match?.brand, match?.model, match?.variant].filter(Boolean).join(' · ');
        const dupBlocker = `${DUPLICATE_BLOCKER_PREFIX} ${match?.name ?? match?.candidateId ?? '기존 후보'}${identity ? ` (${identity})` : ''}`;
        candidate.workflowState = 'duplicate_review';
        candidate.blockers = [dupBlocker, ...candidate.blockers.filter((b) => !b.startsWith(DUPLICATE_BLOCKER_PREFIX))];
      }
      workingCandidates.unshift(candidate);
      acceptedCandidateIds.push(candidate.id);
    }

    state.candidates = workingCandidates;
    state.updatedAt = scoutAt;
    state.audit.push(
      ...stagedAuditEvents,
      {
        event: 'scout_intake_completed',
        acceptedCount: acceptedCandidateIds.length,
        rejectedCount: rejectedItems.length,
        suppressedDuplicateCount: suppressedDuplicates.length,
        at: scoutAt
      }
    );
    state.audit = state.audit.slice(-200);
    const response = {
      result: 'scout_intake_completed',
      acceptedCount: acceptedCandidateIds.length,
      rejectedCount: rejectedItems.length,
      suppressedDuplicateCount: suppressedDuplicates.length,
      acceptedCandidateIds,
      rejectedItems,
      suppressedDuplicates,
      today: toTodayReadModel(state)
    };
    recordCommand(state, request, response);
    return { state, response, changed: true };
  }

  if (command === 'add_manual_candidate') {
    if (state.candidates.length >= MAX_BACKUP_CANDIDATES) {
      throw new ApplicationCommandError(
        `최대 후보 보관 한도(${MAX_BACKUP_CANDIDATES}건)에 도달했습니다. 백업을 저장한 뒤 정리해 주세요.`,
        {
          code: 'candidate_capacity_exceeded',
          statusCode: 422,
          details: { maxCandidates: MAX_BACKUP_CANDIDATES }
        }
      );
    }
    const candidate = createCandidate(request.payload, { clock });
    state.candidates.unshift(candidate);
    state.updatedAt = nowIso(clock);
    state.audit.push({ event: 'manual_candidate_added', candidateId: candidate.id, at: state.updatedAt });
    const response = { result: 'candidate_added', candidateId: candidate.id, today: toTodayReadModel(state) };
    recordCommand(state, request, response);
    return { state, response, changed: true };
  }

  const candidate = getCandidate(state, request.candidateId);
  assertExpectedRevision(candidate, request.expectedRevision);
  const atNow = nowIso(clock);

  let extraResponseFields = {};
  let customResultLabel = null;
  let releasedUnknownScheduleId = null;

  if (command === 'request_verification') {
    verifyCandidate(candidate, request.payload, clock, state);
    invalidateActiveSchedulesForCandidate(state, candidate.id, 'evidence_mutated_after_schedule', atNow);
  } else if (command === 'prepare_for_approval') {
    let requestedTone;
    if ('draftTone' in (request.payload ?? {}) && request.payload.draftTone !== undefined && request.payload.draftTone !== '') {
      const rawTone = String(request.payload.draftTone).trim();
      if (![DRAFT_TONES.POLITE, DRAFT_TONES.PLAIN].includes(rawTone)) {
        throw new ApplicationCommandError('초안 어조(draftTone)는 polite 또는 plain이어야 합니다.', {
          code: 'invalid_input',
          statusCode: 422,
          details: { field: 'draftTone', rule: 'oneOf', allowed: [DRAFT_TONES.POLITE, DRAFT_TONES.PLAIN] }
        });
      }
      requestedTone = rawTone;
    }
    const { draftTone: _ignoredTone, ...verifyPayload } = request.payload ?? {};
    verifyCandidate(candidate, verifyPayload, clock, state);
    invalidateActiveSchedulesForCandidate(state, candidate.id, 'evidence_mutated_after_schedule', atNow);

    const dedupeOut = typeof options?.afterVerificationHook === 'function'
      ? options.afterVerificationHook(state, candidate, clock)
      : null;

    if (dedupeOut) {
      customResultLabel = dedupeOut.result;
      extraResponseFields = {
        duplicateAssessment: dedupeOut.duplicateAssessment,
        pipelineStatus: dedupeOut.result === 'candidate_duplicate_suppressed'
          ? 'stopped_duplicate_suppressed'
          : 'stopped_duplicate_review',
        completedStages: ['verifier']
      };
    } else {
      const postVerifyIssue = evaluateIssueProductDecision({
        issueSourceGrade: candidate.issueSourceGrade ?? 'none',
        productRelationGrade: candidate.productRelationGrade ?? 'none',
        matchState: candidate.exactMatchStatus,
        personIdentifiedFromImageOnly: candidate.personIdentifiedFromImageOnly === true
      });
      const hasIdentityClaim = Boolean(
        candidate.evidencePacket?.claimEvidence?.some((c) => c.claimId === 'claim-identity')
      );
      const strategyReadyNow =
        ['verified', 'limited'].includes(candidate.verifierDecision)
        && !['block', 'verify_more'].includes(postVerifyIssue.routeOutcome)
        && hasIdentityClaim
        && !['blocked', 'duplicate_review', 'suppressed_duplicate'].includes(candidate.workflowState);

      if (!strategyReadyNow) {
        customResultLabel = 'prepare_stopped_evidence_incomplete';
        extraResponseFields = {
          pipelineStatus: 'stopped_evidence_incomplete',
          completedStages: ['verifier']
        };
      } else {
        createCopyBundle(candidate, clock, requestedTone ? { tone: requestedTone } : {});
        runGuardian(candidate, clock, state);
        const readyForHuman = candidate.guardian?.decision === 'pass';
        customResultLabel = readyForHuman ? 'prepared_for_approval' : 'prepare_stopped_guardian_attention';
        extraResponseFields = {
          pipelineStatus: readyForHuman ? 'ready_for_human_approval' : 'stopped_guardian_attention',
          completedStages: ['verifier', 'writer', 'guardian']
        };
      }
    }
  } else if (command === 'request_copy_bundle') {
    createCopyBundle(candidate, clock, request.payload);
    invalidateActiveSchedulesForCandidate(state, candidate.id, 'copy_bundle_regenerated_after_schedule', atNow);
  } else if (command === 'request_strategies') {
    createStrategies(candidate, clock);
    invalidateActiveSchedulesForCandidate(state, candidate.id, 'strategies_regenerated_after_schedule', atNow);
  } else if (command === 'request_drafts') {
    createDrafts(candidate, clock, request.payload);
    invalidateActiveSchedulesForCandidate(state, candidate.id, 'drafts_regenerated_after_schedule', atNow);
  } else if (command === 'run_guardian') {
    runGuardian(candidate, clock, state);
  } else if (command === 'select_draft') {
    const sel = selectDraft(candidate, request.payload, clock);
    if (sel.changedSelection) {
      invalidateActiveSchedulesForCandidate(state, candidate.id, 'selected_draft_changed_after_schedule', atNow);
    }
    customResultLabel = 'draft_selected';
  } else if (command === 'edit_draft') {
    editDraft(candidate, request.payload, clock);
    invalidateActiveSchedulesForCandidate(state, candidate.id, 'draft_edited_after_schedule', atNow);
  } else if (command === 'review_decision') {
    recordReviewDecision(candidate, request.payload, clock, state);
    if (request.payload?.decision !== 'approved') {
      invalidateActiveSchedulesForCandidate(state, candidate.id, `review_changed_to_${request.payload?.decision}`, atNow);
    }
  } else if (command === 'reopen_rejected_candidate') {
    reopenRejectedCandidate(candidate, clock);
    customResultLabel = 'candidate_reopened';
  } else if (command === 'lock_non_commercial_showcase') {
    lockNonCommercialShowcase(candidate, clock);
    customResultLabel = 'non_commercial_showcase_locked';
  } else if (command === 'reconfirm_showcase_snapshot') {
    const rec = reconfirmShowcaseSnapshot(candidate, request.payload, clock, state);
    customResultLabel = rec.resultLabel;
    extraResponseFields = {
      reconfirmed: rec.ok,
      driftDetected: rec.driftDetected === true,
      expiredStale: rec.expiredStale === true,
      approvalHash: rec.approvalHash ?? null
    };
  } else if (command === 'schedule_approved_post') {
    const killSwitchActive = isGlobalKillSwitchActive();
    const registry = createThreadsPublisherRegistry({
      clock: () => clock?.() ?? new Date(),
      initialSchedules: state.schedules ?? [],
      initialConsumedApprovalHashes: state.consumedApprovalHashes ?? []
    });
    const monetized = computeActiveMonetizedShowcase(state, candidate.id, atNow);
    const res = registry.scheduleApprovedPost({
      candidate,
      draftId: request.payload?.draftId || null,
      desiredLocalDatetime: request.payload?.desiredLocalDatetime,
      timezone: cleanString(request.payload?.timezone || 'Asia/Seoul', { max: 64 }),
      preflightWindowMinutes: request.payload?.preflightWindowMinutes ?? 15,
      killSwitchActive,
      activeMonetizedShowcaseCount: monetized.activeMonetizedShowcaseCount,
      monetizedCardNumbers: monetized.monetizedCardNumbers
    });
    if (!res.ok) {
      throw new ApplicationCommandError(res.message || 'Approved post could not be scheduled.', {
        code: res.code.toLowerCase(),
        statusCode: 422,
        details: { publisherCode: res.code }
      });
    }
    const exported = registry.exportState();
    state.schedules = exported.schedules;
    state.consumedApprovalHashes = exported.consumedApprovalHashes;
    bump(candidate, clock, 'post_scheduled', { scheduleId: res.schedule.scheduleId, desiredLocalDatetime: res.schedule.desiredLocalDatetime });
    customResultLabel = 'post_scheduled';
    extraResponseFields = { schedule: res.schedule };
  } else if (command === 'run_schedule_preflight') {
    const scheduleId = cleanString(request.payload?.scheduleId, { required: true, max: 120, label: 'scheduleId' });
    const killSwitchActive = isGlobalKillSwitchActive();
    const registry = createThreadsPublisherRegistry({
      clock: () => clock?.() ?? new Date(),
      initialSchedules: state.schedules ?? [],
      initialConsumedApprovalHashes: state.consumedApprovalHashes ?? []
    });
    const existing = registry.getSchedule(scheduleId);
    if (!existing || existing.candidateId !== candidate.id) {
      throw new ApplicationCommandError('Schedule not found for candidate.', { code: 'not_found', statusCode: 404 });
    }
    const monetized = computeActiveMonetizedShowcase(state, candidate.id, atNow);
    const res = registry.runPreflight(scheduleId, {
      candidate,
      currentDestinationSnapshot: request.payload?.currentDestinationSnapshot ?? null,
      activeMonetizedShowcaseCount: monetized.activeMonetizedShowcaseCount,
      monetizedCardNumbers: monetized.monetizedCardNumbers,
      killSwitchActive
    });
    if (!res.ok && ['TERMINAL_SCHEDULE_REQUIRES_NEW_REVIEW', 'ALREADY_PUBLISHED', 'RECONCILIATION_REQUIRED'].includes(res.code)) {
      throw new ApplicationCommandError(res.message || 'Schedule cannot run preflight.', {
        code: res.code.toLowerCase(),
        statusCode: 422,
        details: { publisherCode: res.code, status: res.status }
      });
    }
    const exported = registry.exportState();
    state.schedules = exported.schedules;
    state.consumedApprovalHashes = exported.consumedApprovalHashes;
    if (res.status === SCHEDULE_STATES.INVALIDATED || res.status === SCHEDULE_STATES.EXPIRED) {
      markApprovedCandidateStaleOnInvalidation(
        candidate,
        '발송 전 사전점검에서 변경사항 또는 근거 유효기간 만료가 감지되어 재검수·재승인이 필요합니다.'
      );
    }
    bump(candidate, clock, 'schedule_preflight_checked', { scheduleId, preflightOk: res.ok, status: res.status, code: res.code ?? null });
    customResultLabel = res.ok ? 'schedule_preflight_ready' : 'schedule_preflight_blocked';
    extraResponseFields = { schedule: res.schedule, preflightOk: res.ok, preflightCode: res.code ?? null };
  } else if (command === 'cancel_schedule') {
    const scheduleId = cleanString(request.payload?.scheduleId, { required: true, max: 120, label: 'scheduleId' });
    const registry = createThreadsPublisherRegistry({
      clock: () => clock?.() ?? new Date(),
      initialSchedules: state.schedules ?? [],
      initialConsumedApprovalHashes: state.consumedApprovalHashes ?? []
    });
    const existing = registry.getSchedule(scheduleId);
    if (!existing || existing.candidateId !== candidate.id) {
      throw new ApplicationCommandError('Schedule not found for candidate.', { code: 'not_found', statusCode: 404 });
    }
    const res = registry.cancelSchedule(scheduleId);
    if (!res.ok) {
      throw new ApplicationCommandError(res.message || 'Schedule cannot be cancelled.', {
        code: res.code.toLowerCase(),
        statusCode: 422,
        details: { publisherCode: res.code, status: res.status }
      });
    }
    const exported = registry.exportState();
    state.schedules = exported.schedules;
    state.consumedApprovalHashes = exported.consumedApprovalHashes;
    bump(candidate, clock, 'schedule_cancelled', { scheduleId });
    customResultLabel = 'schedule_cancelled';
    extraResponseFields = { schedule: res.schedule };
  } else if (command === 'record_manual_publication') {
    const scheduleId = request.payload?.scheduleId ? cleanString(request.payload.scheduleId, { max: 120 }) : null;
    const killSwitchActive = isGlobalKillSwitchActive();
    const registry = createThreadsPublisherRegistry({
      clock: () => clock?.() ?? new Date(),
      initialSchedules: state.schedules ?? [],
      initialConsumedApprovalHashes: state.consumedApprovalHashes ?? []
    });
    if (scheduleId) {
      const existing = registry.getSchedule(scheduleId);
      if (!existing || existing.candidateId !== candidate.id) {
        throw new ApplicationCommandError('Schedule not found for candidate.', { code: 'not_found', statusCode: 404 });
      }
    }
    const monetized = computeActiveMonetizedShowcase(state, candidate.id, atNow);
    const res = registry.recordManualPublication({
      candidate,
      scheduleId,
      draftId: request.payload?.draftId || null,
      publishedNote: request.payload?.publishedNote || '',
      killSwitchActive,
      activeMonetizedShowcaseCount: monetized.activeMonetizedShowcaseCount,
      monetizedCardNumbers: monetized.monetizedCardNumbers
    });
    if (!res.ok) {
      if (scheduleId && res.schedule && [SCHEDULE_STATES.INVALIDATED, SCHEDULE_STATES.EXPIRED, SCHEDULE_STATES.HELD].includes(res.status)) {
        const exported = registry.exportState();
        state.schedules = exported.schedules;
        state.consumedApprovalHashes = exported.consumedApprovalHashes;
        if (res.status !== SCHEDULE_STATES.HELD) {
          markApprovedCandidateStaleOnInvalidation(
            candidate,
            '수동 게시 기록 전 사전점검에서 변경 또는 기한 만료가 감지되어 기존 승인이 무효화되었습니다.'
          );
        }
        bump(candidate, clock, 'manual_publication_preflight_blocked', { scheduleId, status: res.status, code: res.code ?? null });
        customResultLabel = 'manual_publication_preflight_blocked';
        extraResponseFields = { schedule: res.schedule, preflightOk: false, preflightCode: res.code ?? null };
      } else {
        throw new ApplicationCommandError(res.message || 'Manual publication could not be recorded.', {
          code: (res.code || 'publication_blocked').toLowerCase(),
          statusCode: 422,
          details: { publisherCode: res.code }
        });
      }
    } else {
      const exported = registry.exportState();
      state.schedules = exported.schedules;
      state.consumedApprovalHashes = exported.consumedApprovalHashes;
      if (res.lockNonCommercialRequired) {
        candidate.lockedNonCommercialAfterPublish = true;
      }
      bump(candidate, clock, 'manual_publication_recorded', {
        scheduleId: res.schedule.scheduleId,
        lockedNonCommercial: candidate.lockedNonCommercialAfterPublish === true
      });
      customResultLabel = 'manual_publication_recorded';
      extraResponseFields = { schedule: res.schedule };
    }
  } else if (command === 'record_schedule_timeout') {
    const scheduleId = cleanString(request.payload?.scheduleId, { required: true, max: 120, label: 'scheduleId' });
    const registry = createThreadsPublisherRegistry({
      clock: () => clock?.() ?? new Date(),
      initialSchedules: state.schedules ?? [],
      initialConsumedApprovalHashes: state.consumedApprovalHashes ?? []
    });
    const existing = registry.getSchedule(scheduleId);
    if (!existing || existing.candidateId !== candidate.id) {
      throw new ApplicationCommandError('Schedule not found for candidate.', { code: 'not_found', statusCode: 404 });
    }
    const res = registry.recordDispatchOutcome(scheduleId, {
      outcome: 'timeout',
      remoteContainerId: request.payload?.remoteContainerId || null,
      errorReason: request.payload?.errorReason || 'submission_timeout_remote_unknown'
    });
    if (!res.schedule) {
      throw new ApplicationCommandError(res.message || 'Cannot record dispatch timeout from current schedule state.', {
        code: (res.code || 'not_ready_for_dispatch').toLowerCase(),
        statusCode: 422
      });
    }
    const exported = registry.exportState();
    state.schedules = exported.schedules;
    state.consumedApprovalHashes = exported.consumedApprovalHashes;
    const timeoutWasNonCommercial = typeof existing.affiliate === 'boolean'
      ? existing.affiliate === false
      : existing.destinationSnapshotHash == null;
    if (res.schedule.status === SCHEDULE_STATES.UNKNOWN_REMOTE_STATE && timeoutWasNonCommercial) {
      candidate.lockedNonCommercialAfterPublish = true;
    }
    bump(candidate, clock, 'schedule_dispatch_timeout_unknown', {
      scheduleId,
      lockedNonCommercial: candidate.lockedNonCommercialAfterPublish === true
    });
    customResultLabel = 'schedule_unknown_remote_state';
    extraResponseFields = { schedule: res.schedule };
  } else if (command === 'reconcile_unknown_schedule') {
    const scheduleId = cleanString(request.payload?.scheduleId, { required: true, max: 120, label: 'scheduleId' });
    const registry = createThreadsPublisherRegistry({
      clock: () => clock?.() ?? new Date(),
      initialSchedules: state.schedules ?? [],
      initialConsumedApprovalHashes: state.consumedApprovalHashes ?? []
    });
    const existing = registry.getSchedule(scheduleId);
    if (!existing || existing.candidateId !== candidate.id) {
      throw new ApplicationCommandError('Schedule not found for candidate.', { code: 'not_found', statusCode: 404 });
    }
    const res = registry.reconcileUnknownRemoteState(scheduleId, {
      remoteExists: request.payload?.remoteExists,
      remotePostId: request.payload?.remotePostId || null
    });
    if (!res.ok) {
      throw new ApplicationCommandError('Schedule reconciliation failed.', {
        code: (res.code || 'reconciliation_failed').toLowerCase(),
        statusCode: 422
      });
    }
    const exported = registry.exportState();
    state.schedules = exported.schedules;
    state.consumedApprovalHashes = exported.consumedApprovalHashes;
    const reconciledWasNonCommercial = typeof existing.affiliate === 'boolean'
      ? existing.affiliate === false
      : (existing.destinationSnapshotHash == null && !candidate.affiliate);
    if (res.reconciledTo === SCHEDULE_STATES.PUBLISHED && reconciledWasNonCommercial) {
      candidate.lockedNonCommercialAfterPublish = true;
    } else if (res.reconciledTo === SCHEDULE_STATES.FAILED) {
      // `reconcileUnknownRemoteState(false)` released `approvalHash` and exits `'unknown_remote_state'` cleanly (`UT-R2-02`).
      releasedUnknownScheduleId = scheduleId;
    }
    bump(candidate, clock, 'schedule_unknown_reconciled', { scheduleId, reconciledTo: res.reconciledTo });
    customResultLabel = 'schedule_reconciled';
    extraResponseFields = { schedule: res.schedule, reconciledTo: res.reconciledTo, repostAllowed: res.repostAllowed };
  } else if (command === 'record_outcome_snapshot') {
    const requestedScheduleId = request.payload?.scheduleId
      ? cleanString(request.payload.scheduleId, { max: 120 })
      : null;
    if (requestedScheduleId) {
      const matchedSchedule = (state.schedules ?? []).find(
        (s) => s.scheduleId === requestedScheduleId && s.candidateId === candidate.id
      );
      if (!matchedSchedule) {
        throw new ApplicationCommandError('Schedule not found for candidate.', {
          code: 'schedule_not_found',
          statusCode: 404
        });
      }
    }
    const publishedSchedules = (state.schedules ?? [])
      .filter((s) => s.candidateId === candidate.id && s.status === SCHEDULE_STATES.PUBLISHED)
      .sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));
    const hasPublished = publishedSchedules.length > 0;
    if (candidate.workflowState !== 'approved' && !hasPublished) {
      throw new ApplicationCommandError('Outcome snapshots require an approved or published candidate.', {
        code: 'publication_or_approval_required_for_outcome',
        statusCode: 422
      });
    }
    const effectiveScheduleId = requestedScheduleId ?? publishedSchedules[0]?.scheduleId ?? null;
    const snapRes = createOutcomeSnapshot({
      candidate: {
        ...candidate,
        cardCode: candidate.cardNumber != null ? formatCardNumber(candidate.cardNumber) : null
      },
      scheduleId: effectiveScheduleId,
      window: cleanString(request.payload?.window || 'manual', { max: 16 }),
      payload: request.payload ?? {},
      recordedAt: atNow
    });
    if (!snapRes.ok) {
      throw new ApplicationCommandError(snapRes.message || 'Invalid outcome snapshot.', {
        code: snapRes.code.toLowerCase(),
        statusCode: 422
      });
    }
    state.outcomeSnapshots = [snapRes.snapshot, ...(state.outcomeSnapshots ?? [])].slice(0, 500);
    bump(candidate, clock, 'outcome_snapshot_recorded', {
      snapshotId: snapRes.snapshot.snapshotId,
      quarantined: snapRes.snapshot.quarantined
    });
    customResultLabel = 'outcome_snapshot_recorded';
    extraResponseFields = { outcomeSnapshot: snapRes.snapshot };
  } else {
    throw new ApplicationCommandError(`Unsupported command: ${command}`, { code: 'unsupported_command', statusCode: 400 });
  }

  state.updatedAt = nowIso(clock);
  state.safetyLedger = buildUpdatedSafetyLedger(state.safetyLedger, state, {
    releaseUnknownScheduleId: releasedUnknownScheduleId
  });
  state.nextCardNumber = Math.max(Number(state.nextCardNumber ?? 0) || 0, state.safetyLedger.monotonicNextCardNumber);
  state.consumedApprovalHashes = computeWorkingConsumedApprovalHashes(state, state.safetyLedger, {
    includeCurrentWorkingSet: true
  });
  state.audit.push({ event: command, candidateId: candidate.id, at: state.updatedAt, revision: candidate.revision });
  state.audit = state.audit.slice(-200);
  const resultLabel = customResultLabel ?? command;
  const response = {
    result: resultLabel,
    candidateId: candidate.id,
    revision: candidate.revision,
    ...extraResponseFields,
    today: toTodayReadModel(state, { now: state.updatedAt })
  };
  recordCommand(state, request, response);
  return { state, response, changed: true };
}

export class AtomicJsonApplicationStore {
  constructor({ filePath, clock } = {}) {
    if (!filePath) throw new Error('filePath is required.');
    this.filePath = filePath;
    this.clock = clock;
    this.writeChain = Promise.resolve();
  }

  async initialize() {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    try {
      const raw = await readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed?.version !== APPLICATION_STATE_VERSION) throw new Error('Unsupported application state version.');
      return parsed;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      const initial = createInitialApplicationState({ clock: this.clock });
      await this.persist(initial);
      return initial;
    }
  }

  async readState() {
    try {
      const raw = await readFile(this.filePath, 'utf8');
      return JSON.parse(raw);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return this.initialize();
    }
  }

  async persist(state) {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    const tempPath = `${this.filePath}.${process.pid}.${randomUUID()}.tmp`;
    await writeFile(tempPath, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
    await rename(tempPath, this.filePath);
  }

  async readToday() {
    const state = await this.readState();
    return toTodayReadModel(state, { now: nowIso(this.clock) });
  }

  async tryReplayOrConflict(rawRequest) {
    const reqId = String(rawRequest?.requestId ?? '').trim().replace(/\u0000/g, '').slice(0, 160);
    if (!reqId) return null;
    const state = await this.readState();
    const prior = state.commandHistory?.[reqId];
    if (!prior) return null;
    const normalized = {
      command: String(rawRequest?.command ?? '').trim().replace(/\u0000/g, '').slice(0, 80),
      candidateId: rawRequest?.candidateId ?? null,
      expectedRevision: rawRequest?.expectedRevision ?? null,
      payload: rawRequest?.payload && typeof rawRequest.payload === 'object' ? rawRequest.payload : {}
    };
    if (prior.fingerprint && prior.fingerprint !== commandFingerprint(normalized)) {
      throw new ApplicationCommandError('requestId was already used for a different command.', {
        code: 'idempotency_key_reused',
        statusCode: 409
      });
    }
    return {
      result: prior.result,
      candidateId: prior.responseCandidateId ?? prior.candidateId ?? null,
      ...(Number.isInteger(prior.revision) ? { revision: prior.revision } : {}),
      ...(prior.duplicateAssessment ? { duplicateAssessment: prior.duplicateAssessment } : {}),
      ...(prior.pipelineStatus ? { pipelineStatus: prior.pipelineStatus } : {}),
      ...(Array.isArray(prior.completedStages) ? { completedStages: [...prior.completedStages] } : {}),
      ...(Number.isInteger(prior.acceptedCount) ? { acceptedCount: prior.acceptedCount } : {}),
      ...(Number.isInteger(prior.rejectedCount) ? { rejectedCount: prior.rejectedCount } : {}),
      ...(Number.isInteger(prior.suppressedDuplicateCount) ? { suppressedDuplicateCount: prior.suppressedDuplicateCount } : {}),
      ...(Array.isArray(prior.acceptedCandidateIds) ? { acceptedCandidateIds: [...prior.acceptedCandidateIds] } : {}),
      ...(Array.isArray(prior.rejectedItems) ? { rejectedItems: structuredClone(prior.rejectedItems) } : {}),
      ...(Array.isArray(prior.suppressedDuplicates) ? { suppressedDuplicates: structuredClone(prior.suppressedDuplicates) } : {}),
      idempotentReplay: true,
      today: await this.readToday()
    };
  }

  async execute(request) {
    const operation = async () => {
      const state = await this.readState();
      const result = applyCommandToState(state, request, this.clock);
      if (result.changed) await this.persist(result.state);
      return result.response;
    };
    const pending = this.writeChain.then(operation, operation);
    this.writeChain = pending.then(() => undefined, () => undefined);
    return pending;
  }
}

const FORBIDDEN_CREDENTIAL_ENV_KEYS = [
  'THREADS_ACCESS_TOKEN',
  'THREADS_APP_ID',
  'THREADS_USER_ID',
  'NAVER_API_HUB_CLIENT_SECRET',
  'NAVER_API_HUB_CLIENT_ID',
  'COUPANG_WING_SECRET_KEY',
  'COUPANG_WING_ACCESS_KEY',
  'COUPANG_PARTNERS_SECRET_KEY',
  'COUPANG_PARTNERS_ACCESS_KEY',
  'GEMINI_API_KEY',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'AI_API_KEY',
  'THREADSCOUT_OPERATOR_TOKEN',
  'THREADSCOUT_OPERATOR_TOKEN_PREVIOUS',
  'THREADSCOUT_SESSION_SECRET',
  'THREADSCOUT_SESSION_SECRET_PREVIOUS'
];

export function assertPublicReadModelSafe(readModel, { extraSecretValues = [], env = process.env } = {}) {
  const serialized = canonicalStringify(readModel);
  const forbiddenNames = [
    ...FORBIDDEN_CREDENTIAL_ENV_KEYS,
    'THREADSCOUT_GLOBAL_KILL_SWITCH'
  ];
  const leaks = forbiddenNames.filter((needle) => serialized.includes(needle));

  const runtimeSecretValues = [
    ...FORBIDDEN_CREDENTIAL_ENV_KEYS.map((key) => String(env?.[key] ?? '').trim()),
    ...(Array.isArray(extraSecretValues) ? extraSecretValues.map((v) => String(v ?? '').trim()) : [])
  ].filter((val) => [...val].length >= 8);

  if (runtimeSecretValues.some((secretVal) => serialized.includes(secretVal))) {
    leaks.push('RUNTIME_SECRET_VALUE_REDACTED');
  }
  return { ok: leaks.length === 0, leaks };
}
