import {
  AGENT_IDS,
  SPECIALIST_AGENTS,
  getAgentById,
  validateAgentRegistry
} from '../../packages/orchestra/src/agent-registry.mjs';
import { sha256 } from '../../packages/orchestra/src/versioning.mjs';
import { ApplicationCommandError } from './application-state.mjs';

const SPECIALIST_BY_COMMAND = Object.freeze({
  run_scout_intake: AGENT_IDS.SCOUT,
  request_verification: AGENT_IDS.VERIFIER,
  request_copy_bundle: AGENT_IDS.WRITER,
  request_strategies: AGENT_IDS.WRITER,
  request_drafts: AGENT_IDS.WRITER,
  run_guardian: AGENT_IDS.GUARDIAN
});

const PIPELINE_SPECIALISTS_BY_COMMAND = Object.freeze({
  prepare_for_approval: Object.freeze([
    AGENT_IDS.VERIFIER,
    AGENT_IDS.WRITER,
    AGENT_IDS.GUARDIAN
  ])
});

// AT-14 suppression commands are owner decisions, not specialist dispatch, so they route
// orchestrator -> human_approval -> orchestrator exactly as review and duplicate resolution do.
const HUMAN_COMMANDS = new Set([
  'review_decision',
  'resolve_duplicate',
  'suppress_candidate',
  'restore_candidate',
  'remove_suppression_rule',
  'reopen_rejected_candidate',
  'lock_non_commercial_showcase',
  'reconfirm_showcase_snapshot',
  'schedule_approved_post',
  'cancel_schedule',
  'record_manual_publication',
  'restore_state_backup'
]);
const DETERMINISTIC_COMMANDS = new Set([
  'reset_demo',
  'add_manual_candidate',
  'select_draft',
  'edit_draft',
  'run_schedule_preflight',
  'record_schedule_timeout',
  'reconcile_unknown_schedule',
  'record_outcome_snapshot'
]);

function candidateFromToday(today, candidateId) {
  return today?.candidates?.find((candidate) => candidate.id === candidateId)
    ?? today?.excluded?.find((candidate) => candidate.id === candidateId)
    ?? null;
}

function allowedStates(command) {
  return {
    request_verification: new Set(['verification_needed', 'evidence_partial', 'evidence_ready', 'strategy_ready', 'draft_ready', 'guardian_revise', 'guardian_pass', 'approved', 'stale', 'blocked']),
    prepare_for_approval: new Set(['verification_needed', 'evidence_partial', 'evidence_ready', 'strategy_ready', 'draft_ready', 'guardian_revise', 'guardian_pass', 'approved', 'stale', 'blocked']),
    request_copy_bundle: new Set(['evidence_ready', 'evidence_partial', 'strategy_ready', 'draft_ready', 'guardian_revise', 'guardian_pass', 'stale']),
    request_strategies: new Set(['evidence_ready', 'evidence_partial', 'stale']),
    request_drafts: new Set(['strategy_ready', 'draft_ready', 'guardian_revise', 'guardian_pass', 'stale']),
    run_guardian: new Set(['draft_ready', 'guardian_revise', 'stale'])
  }[command] ?? null;
}

function specialistFor(command) {
  return SPECIALIST_BY_COMMAND[command] ?? PIPELINE_SPECIALISTS_BY_COMMAND[command]?.[0] ?? null;
}

function validateCommandAndRegistry(command) {
  const pipelineSpecialists = PIPELINE_SPECIALISTS_BY_COMMAND[command] ?? null;
  const specialistId = SPECIALIST_BY_COMMAND[command] ?? null;
  if (!specialistId && !pipelineSpecialists) {
    if (!HUMAN_COMMANDS.has(command) && !DETERMINISTIC_COMMANDS.has(command)) {
      throw new ApplicationCommandError(`Command is not registered with Orchestrator: ${command}`, {
        code: 'orchestrator_command_unknown',
        statusCode: 400
      });
    }
    return null;
  }

  const registry = validateAgentRegistry();
  if (!registry.ok || SPECIALIST_AGENTS.length < 1) {
    throw new ApplicationCommandError('Boundary-governed orchestra registry is invalid.', {
      code: 'agent_registry_invalid',
      statusCode: 500,
      details: { errors: registry.errors }
    });
  }

  const requiredSpecialists = pipelineSpecialists ?? [specialistId];
  for (const requiredId of requiredSpecialists) {
    const specialist = getAgentById(requiredId);
    if (!specialist || specialist.kind !== 'specialist') {
      throw new ApplicationCommandError(`Specialist ${requiredId} is unavailable.`, { code: 'specialist_unavailable', statusCode: 500 });
    }
    if (!specialist.handoffTo?.every((target) => target === AGENT_IDS.ORCHESTRATOR)) {
      throw new ApplicationCommandError(`${requiredId} does not return control to Orchestrator.`, { code: 'route_authority_invalid', statusCode: 500 });
    }
  }

  const primarySpecialistId = specialistId ?? requiredSpecialists[0];
  return { specialistId: primarySpecialistId, pipelineSpecialists };
}

function validateCandidateRouteEligibility(command, today, request, primarySpecialistId) {
  if (command === 'run_scout_intake') {
    return null;
  }

  const candidate = candidateFromToday(today, request.candidateId);
  if (!candidate) {
    throw new ApplicationCommandError('Candidate not found for specialist dispatch.', { code: 'not_found', statusCode: 404 });
  }

  if (candidate.workflowState === 'duplicate_review') {
    throw new ApplicationCommandError('Possible duplicate must be resolved by the owner before specialist work continues.', {
      code: 'duplicate_review_required',
      statusCode: 422,
      details: {
        candidateId: candidate.id,
        duplicateAssessment: candidate.duplicateAssessment,
        nextAction: candidate.nextAction
      }
    });
  }

  if (
    (command === 'request_strategies' || command === 'request_copy_bundle')
    && (
      !['verified', 'limited'].includes(candidate.verifierDecision)
      || ['block', 'verify_more'].includes(candidate.issueRouteOutcome)
    )
  ) {
    throw new ApplicationCommandError('Evidence is not ready for content strategy.', {
      code: 'evidence_not_ready',
      statusCode: 422,
      details: {
        evidenceReadiness: candidate.evidenceReadiness,
        verifierDecision: candidate.verifierDecision,
        exactMatchStatus: candidate.exactMatchStatus,
        issueRouteOutcome: candidate.issueRouteOutcome ?? null,
        blockers: candidate.blockers
      }
    });
  }

  const states = allowedStates(command);
  if (states && !states.has(candidate.workflowState)) {
    throw new ApplicationCommandError(`Orchestrator cannot dispatch ${primarySpecialistId} from ${candidate.workflowState}.`, {
      code: 'route_not_allowed',
      statusCode: 422,
      details: { command, specialistId: primarySpecialistId, workflowState: candidate.workflowState, nextAction: candidate.nextAction }
    });
  }

  if (command === 'run_guardian' && candidate.workflowState === 'stale') {
    if (!['exact', 'substitute'].includes(candidate.exactMatchStatus) || !['verified', 'limited'].includes(candidate.verifierDecision) || candidate.drafts?.length !== 4) {
      throw new ApplicationCommandError('Stale candidate must rebuild current evidence/content before Guardian review.', {
        code: 'stale_rebuild_required',
        statusCode: 422,
        details: {
          evidenceReadiness: candidate.evidenceReadiness,
          exactMatchStatus: candidate.exactMatchStatus,
          draftCount: candidate.drafts?.length ?? 0
        }
      });
    }
  }

  return candidate;
}

function buildReceipt({
  request,
  specialistId = null,
  completedStages = null,
  status,
  beforeRevision = null,
  afterRevision = null,
  errorCode = null
}) {
  const route = Array.isArray(completedStages) && completedStages.length > 0
    ? [AGENT_IDS.ORCHESTRATOR, ...completedStages.flatMap((stageId) => [stageId, AGENT_IDS.ORCHESTRATOR])]
    : specialistId
      ? [AGENT_IDS.ORCHESTRATOR, specialistId, AGENT_IDS.ORCHESTRATOR]
      : HUMAN_COMMANDS.has(request.command)
        ? [AGENT_IDS.ORCHESTRATOR, 'human_approval', AGENT_IDS.ORCHESTRATOR]
        : [AGENT_IDS.ORCHESTRATOR, 'deterministic_application_service', AGENT_IDS.ORCHESTRATOR];

  return {
    receiptVersion: 1,
    supervisedBy: AGENT_IDS.ORCHESTRATOR,
    specialistId,
    command: request.command,
    candidateId: request.candidateId ?? null,
    requestFingerprint: sha256({
      requestId: request.requestId,
      command: request.command,
      candidateId: request.candidateId ?? null,
      expectedRevision: request.expectedRevision ?? null
    }),
    route,
    beforeRevision,
    afterRevision,
    status,
    errorCode,
    liveProviderUsed: false,
    externalPublishingEnabled: false
  };
}

export class ManualProductOrchestratorService {
  constructor({ store }) {
    if (!store || typeof store.readToday !== 'function' || typeof store.execute !== 'function') {
      throw new Error('ManualProductOrchestratorService requires the server application store.');
    }
    this.store = store;
  }

  async execute(request) {
    const todayBefore = await this.store.readToday();
    const beforeCandidate = request.candidateId ? candidateFromToday(todayBefore, request.candidateId) : null;
    let dispatch = null;

    try {
      dispatch = validateCommandAndRegistry(request.command);

      if (typeof this.store.tryReplayOrConflict === 'function') {
        const replayed = await this.store.tryReplayOrConflict(request);
        if (replayed) {
          const afterCandidate = request.candidateId ? candidateFromToday(replayed.today, request.candidateId) : null;
          return {
            ...replayed,
            orchestrationReceipt: buildReceipt({
              request,
              specialistId: dispatch?.specialistId ?? null,
              completedStages: replayed.completedStages ?? null,
              status: 'success',
              beforeRevision: request.expectedRevision ?? beforeCandidate?.revision ?? null,
              afterRevision: replayed.revision ?? afterCandidate?.revision ?? null
            })
          };
        }
      }

      if (dispatch) {
        validateCandidateRouteEligibility(request.command, todayBefore, request, dispatch.specialistId);
      }

      const response = await this.store.execute(request);
      const afterCandidate = request.candidateId ? candidateFromToday(response.today, request.candidateId) : null;
      const effectiveBeforeRevision = response.idempotentReplay ? (request.expectedRevision ?? beforeCandidate?.revision ?? null) : (beforeCandidate?.revision ?? null);
      return {
        ...response,
        orchestrationReceipt: buildReceipt({
          request,
          specialistId: dispatch?.specialistId ?? null,
          completedStages: response.completedStages ?? null,
          status: 'success',
          beforeRevision: effectiveBeforeRevision,
          afterRevision: afterCandidate?.revision ?? response.revision ?? null
        })
      };
    } catch (error) {
      error.orchestrationReceipt = buildReceipt({
        request,
        specialistId: dispatch?.specialistId ?? specialistFor(request.command),
        status: 'failure',
        beforeRevision: beforeCandidate?.revision ?? null,
        afterRevision: beforeCandidate?.revision ?? null,
        errorCode: error.code ?? 'unknown_error'
      });
      throw error;
    }
  }
}
