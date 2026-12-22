import { AGENT_IDS } from './agent-registry.mjs';

export const ARTIFACT_TYPES = Object.freeze({
  RUN_PLAN: 'run_plan',
  CANDIDATE_SET: 'candidate_set',
  EVIDENCE_PACKET: 'evidence_packet',
  DRAFT_BUNDLE: 'draft_bundle',
  REVIEW_REPORT: 'review_report'
});

const OUTPUT_TYPE_BY_AGENT = Object.freeze({
  [AGENT_IDS.ORCHESTRATOR]: ARTIFACT_TYPES.RUN_PLAN,
  [AGENT_IDS.SCOUT]: ARTIFACT_TYPES.CANDIDATE_SET,
  [AGENT_IDS.VERIFIER]: ARTIFACT_TYPES.EVIDENCE_PACKET,
  [AGENT_IDS.WRITER]: ARTIFACT_TYPES.DRAFT_BUNDLE,
  [AGENT_IDS.GUARDIAN]: ARTIFACT_TYPES.REVIEW_REPORT
});

const PRICE_STATUSES = new Set(['observed', 'unavailable', 'not_applicable']);
const STOCK_STATUSES = new Set(['in_stock', 'out_of_stock', 'unknown', 'not_applicable']);
const SELLER_STATUSES = new Set(['verified', 'unverified', 'unavailable', 'not_applicable']);
const VARIANT_STATUSES = new Set(['verified', 'unresolved', 'not_applicable']);

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function validateCommerceSnapshot(snapshot) {
  const errors = [];
  if (!snapshot || typeof snapshot !== 'object') {
    return ['Verifier evidence_packet requires commerceSnapshot.'];
  }
  if (!isNonEmptyString(snapshot.observedAt)) {
    errors.push('commerceSnapshot.observedAt is required.');
  }
  if (!PRICE_STATUSES.has(snapshot.priceStatus)) {
    errors.push('commerceSnapshot.priceStatus must be observed, unavailable, or not_applicable.');
  }
  if (snapshot.priceStatus === 'observed') {
    if (typeof snapshot.amount !== 'number' || snapshot.amount < 0) {
      errors.push('Observed price requires a non-negative numeric amount.');
    }
    if (!isNonEmptyString(snapshot.currency)) errors.push('Observed price requires currency.');
  }
  if (!STOCK_STATUSES.has(snapshot.stockStatus)) {
    errors.push('commerceSnapshot.stockStatus is invalid.');
  }
  if (!SELLER_STATUSES.has(snapshot.sellerStatus)) {
    errors.push('commerceSnapshot.sellerStatus is invalid.');
  }
  if (snapshot.sellerStatus === 'verified' && !isNonEmptyString(snapshot.sellerName)) {
    errors.push('Verified seller requires sellerName.');
  }
  if (!VARIANT_STATUSES.has(snapshot.variantStatus)) {
    errors.push('commerceSnapshot.variantStatus is invalid.');
  }
  if (snapshot.variantStatus === 'verified' && !isNonEmptyString(snapshot.variantName)) {
    errors.push('Verified variant requires variantName.');
  }
  return errors;
}

export function validateAgentArtifact(agentId, artifact) {
  const errors = [];
  const expectedType = OUTPUT_TYPE_BY_AGENT[agentId];

  if (!expectedType) errors.push(`Unknown agent: ${agentId}`);
  if (!artifact || typeof artifact !== 'object') {
    return { ok: false, errors: ['Artifact must be an object.'] };
  }
  if (artifact.type !== expectedType) {
    errors.push(`${agentId} must produce ${expectedType}; received ${artifact.type ?? 'missing type'}.`);
  }
  if (!isNonEmptyString(artifact.runId)) errors.push('Artifact runId is required.');
  if (!isNonEmptyString(artifact.createdAt)) errors.push('Artifact createdAt is required.');

  if (agentId === AGENT_IDS.SCOUT) {
    if (!Array.isArray(artifact.candidates) || artifact.candidates.length === 0) {
      errors.push('Scout candidate_set must contain at least one candidate.');
    }
  }

  if (agentId === AGENT_IDS.VERIFIER) {
    if (!['exact', 'likely', 'substitute', 'unresolved'].includes(artifact.exactMatchStatus)) {
      errors.push('Verifier evidence_packet requires a valid exactMatchStatus.');
    }
    if (!Array.isArray(artifact.sources) || artifact.sources.length === 0) {
      errors.push('Verifier evidence_packet requires source evidence.');
    }
    errors.push(...validateCommerceSnapshot(artifact.commerceSnapshot));
    if (!isNonEmptyString(artifact.mediaRights)) errors.push('Verifier evidence_packet requires mediaRights.');
  }

  if (agentId === AGENT_IDS.WRITER) {
    const normAngleField = (v) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!Array.isArray(artifact.angles) || artifact.angles.length !== 4) {
      errors.push('Writer draft_bundle must define exactly four distinct angles.');
    } else {
      if (new Set(artifact.angles.map((angle) => angle?.id)).size !== 4) {
        errors.push('Writer angle IDs must be unique.');
      }
      if (new Set(artifact.angles.map((angle) => normAngleField(angle?.goal)).filter(Boolean)).size !== 4) {
        errors.push('Writer angle goals must be four distinct reader jobs, not copies.');
      }
      if (new Set(artifact.angles.map((angle) => normAngleField(angle?.hook)).filter(Boolean)).size !== 4) {
        errors.push('Writer angle hooks must be four distinct hooks, not copies.');
      }
    }
    if (!Array.isArray(artifact.drafts) || artifact.drafts.length !== 4) {
      errors.push('Writer draft_bundle must contain exactly four drafts.');
    } else if (new Set(artifact.drafts.map((draft) => draft?.angleId)).size !== 4) {
      errors.push('Writer drafts must map to four distinct strategy angles.');
    } else if (Array.isArray(artifact.angles) && artifact.angles.length === 4) {
      const angleIds = new Set(artifact.angles.map((angle) => angle?.id));
      if (artifact.drafts.some((draft) => !angleIds.has(draft?.angleId))) {
        errors.push('Writer draft angleIds must match the four angles in draft_bundle.');
      }
    }
  }

  if (agentId === AGENT_IDS.GUARDIAN) {
    if (!['pass', 'revise', 'block'].includes(artifact.decision)) {
      errors.push('Guardian review_report requires pass, revise, or block.');
    }
    if (!Array.isArray(artifact.blockers)) errors.push('Guardian blockers must be an array.');
    if (artifact.decision === 'pass' && artifact.blockers?.length > 0) {
      errors.push('Guardian cannot pass a draft bundle with blockers.');
    }
  }

  return { ok: errors.length === 0, errors };
}

export function createArtifactEnvelope({ type, runId, payload = {} }) {
  return {
    type,
    runId,
    createdAt: new Date().toISOString(),
    ...payload
  };
}
