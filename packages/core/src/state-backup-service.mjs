// Deterministic Operator State Backup Envelope Builder, Durable Monotonic Safety Ledger,
// Fail-Closed Restore Validator/Merger, and Protected Operational Data Guard
// (`SECURITY_ARCHITECTURE.md`, `PLATFORM_DECISION.md`, `AT-17`, `AT-20`, `AT-48`, `BS-60`).

import { AGENT_REGISTRY, SPECIALIST_AGENTS } from '../../orchestra/src/agent-registry.mjs';
import { sha256 } from '../../orchestra/src/versioning.mjs';

export const BACKUP_FORMAT = 'threadscout-state-backup-v1';
export const RESET_CONFIRM_PHRASE = '예시초기화';
export const MAX_BACKUP_CANDIDATES = 1000;
export const DEFAULT_MAX_EPOCH_INVOCATIONS = 16;
export const DEFAULT_MAX_EPOCH_COST_KRW = 150;
export const MICRO_KRW_PER_KRW = 1_000_000;
export const DEFAULT_MAX_EPOCH_COST_MICRO_KRW = DEFAULT_MAX_EPOCH_COST_KRW * MICRO_KRW_PER_KRW;

const FORBIDDEN_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const SAFE_ID_PATTERN = /^[A-Za-z0-9_-]{1,120}$/;
const HEX_64_PATTERN = /^[0-9a-f]{64}$/;

const VALID_WORKFLOW_STATES = new Set([
  'duplicate_review',
  'suppressed_duplicate',
  'verification_needed',
  'evidence_partial',
  'evidence_ready',
  'strategy_ready',
  'draft_ready',
  'guardian_revise',
  'guardian_pass',
  'approved',
  'held',
  'rejected',
  'blocked',
  'stale'
]);

const VALID_MATCH_STATES = new Set(['exact', 'likely', 'substitute', 'unresolved']);
const VALID_SCHEDULE_STATUSES = new Set([
  'scheduled',
  'preflight',
  'ready',
  'dispatching',
  'published',
  'held',
  'cancelled',
  'failed',
  'unknown_remote_state',
  'invalidated',
  'expired'
]);
const IRREVERSIBLE_SCHEDULE_STATUSES = new Set(['dispatching', 'published', 'unknown_remote_state']);
const REVERSIBLE_RESERVATION_STATUSES = new Set([
  'scheduled',
  'preflight',
  'ready',
  'held',
  'unknown_remote_state'
]);
const IRREVERSIBLE_HASH_SCHEDULE_STATUSES = new Set([
  'dispatching',
  'published',
  'invalidated',
  'expired'
]);
function validateBudgetRecordFailClosed(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) {
    return { ok: false };
  }
  const inv = b.invocations ?? 0;
  const chars = b.totalChars ?? 0;
  const maxInv = b.maxInvocations ?? DEFAULT_MAX_EPOCH_INVOCATIONS;
  const hasCostKrw = b.costKrw !== undefined;
  const hasCostMicro = b.costMicroKrw !== undefined;
  const hasMaxCostKrw = b.maxCostKrw !== undefined;
  const hasMaxCostMicro = b.maxCostMicroKrw !== undefined;
  const currencyOk = b.currencyCode === undefined || b.currencyCode === 'KRW';

  if (
    !currencyOk
    || !Number.isInteger(inv) || inv < 0
    || !Number.isFinite(chars) || chars < 0
    || !Number.isInteger(maxInv) || maxInv < 1 || maxInv > DEFAULT_MAX_EPOCH_INVOCATIONS
    || (hasCostKrw && (!Number.isFinite(b.costKrw) || b.costKrw < 0))
    || (hasCostMicro && (!Number.isInteger(b.costMicroKrw) || b.costMicroKrw < 0))
    || (hasMaxCostKrw && (!Number.isFinite(b.maxCostKrw) || b.maxCostKrw <= 0 || b.maxCostKrw > DEFAULT_MAX_EPOCH_COST_KRW))
    || (hasMaxCostMicro && (!Number.isInteger(b.maxCostMicroKrw) || b.maxCostMicroKrw <= 0 || b.maxCostMicroKrw > DEFAULT_MAX_EPOCH_COST_MICRO_KRW))
  ) {
    return { ok: false };
  }

  // Prevent `{ costKrw: 135, costMicroKrw: 0 }` cross-field budget laundering (`BF-01`, `<= 1 micro-KRW` rounding tolerance)
  if (hasCostKrw && hasCostMicro && Math.abs(b.costMicroKrw - Math.round(b.costKrw * MICRO_KRW_PER_KRW)) > 1) {
    return { ok: false };
  }
  if (hasMaxCostKrw && hasMaxCostMicro && Math.abs(b.maxCostMicroKrw - Math.round(b.maxCostKrw * MICRO_KRW_PER_KRW)) > 1) {
    return { ok: false };
  }

  const costMicroKrw = hasCostMicro && hasCostKrw
    ? Math.max(b.costMicroKrw, Math.round(b.costKrw * MICRO_KRW_PER_KRW))
    : hasCostMicro
      ? b.costMicroKrw
      : hasCostKrw
        ? Math.round(b.costKrw * MICRO_KRW_PER_KRW)
        : 0;
  const maxCostMicroKrw = hasMaxCostMicro && hasMaxCostKrw
    ? Math.min(b.maxCostMicroKrw, Math.round(b.maxCostKrw * MICRO_KRW_PER_KRW))
    : hasMaxCostMicro
      ? b.maxCostMicroKrw
      : hasMaxCostKrw
        ? Math.round(b.maxCostKrw * MICRO_KRW_PER_KRW)
        : DEFAULT_MAX_EPOCH_COST_MICRO_KRW;

  return {
    ok: true,
    normalized: {
      currencyCode: 'KRW',
      invocations: inv,
      totalChars: Math.round(chars),
      costMicroKrw,
      maxCostMicroKrw,
      costKrw: costMicroKrw / MICRO_KRW_PER_KRW,
      maxInvocations: maxInv,
      maxCostKrw: maxCostMicroKrw / MICRO_KRW_PER_KRW
    }
  };
}

const VALID_SUPPRESSION_AXES = new Set(['product', 'brand', 'category', 'source']);

function isIrreversibleSchedule(sched) {
  return Boolean(
    sched
    && typeof sched === 'object'
    && (IRREVERSIBLE_SCHEDULE_STATUSES.has(sched.status) || sched.invalidationReason === 'remote_policy_rejected')
  );
}

/**
 * Closed definition (`UT-R2-SELF-01`): `hash` is reversibly reserved iff `schedules` contains `>= 1`
 * schedule with `approvalHash === hash` in `REVERSIBLE_RESERVATION_STATUSES` AND `0` schedules with
 * `approvalHash === hash` in `IRREVERSIBLE_HASH_SCHEDULE_STATUSES` or `remote_policy_rejected`.
 */
export function isReversiblyReservedApprovalHash(hash, schedules = []) {
  if (!HEX_64_PATTERN.test(String(hash ?? '').trim())) return false;
  let hasReversible = false;
  for (const sched of Array.isArray(schedules) ? schedules : []) {
    if (!sched || sched.approvalHash !== hash) continue;
    if (
      IRREVERSIBLE_HASH_SCHEDULE_STATUSES.has(sched.status)
      || sched.invalidationReason === 'remote_policy_rejected'
    ) {
      return false;
    }
    if (REVERSIBLE_RESERVATION_STATUSES.has(sched.status)) {
      hasReversible = true;
    }
  }
  return hasReversible;
}

/**
 * Build the working `state.consumedApprovalHashes` set combining active reversible reservations,
 * permanently consumed `safetyLedger.consumedApprovalHashes`, and active `irreversibleSchedules`
 * (including unresolved `'unknown_remote_state'` schedules).
 */
export function computeWorkingConsumedApprovalHashes(
  state = {},
  safetyLedger = null,
  { includeCurrentWorkingSet = true } = {}
) {
  const result = new Set();
  const addHash = (h) => {
    const clean = String(h ?? '').trim();
    if (HEX_64_PATTERN.test(clean)) result.add(clean);
  };
  if (includeCurrentWorkingSet) {
    if (Array.isArray(state?.consumedApprovalHashes)) {
      for (const h of state.consumedApprovalHashes) addHash(h);
    }
    if (Array.isArray(state?.schedules)) {
      for (const sched of state.schedules) {
        if (!sched || typeof sched !== 'object') continue;
        if (
          REVERSIBLE_RESERVATION_STATUSES.has(sched.status)
          || IRREVERSIBLE_HASH_SCHEDULE_STATUSES.has(sched.status)
          || sched.invalidationReason === 'remote_policy_rejected'
        ) {
          addHash(sched.approvalHash);
        }
      }
    }
  }
  if (Array.isArray(safetyLedger?.consumedApprovalHashes)) {
    for (const h of safetyLedger.consumedApprovalHashes) addHash(h);
  }
  if (safetyLedger?.irreversibleSchedules && typeof safetyLedger.irreversibleSchedules === 'object') {
    for (const sched of Object.values(safetyLedger.irreversibleSchedules)) {
      addHash(sched?.approvalHash);
    }
  }
  return [...result];
}

/**
 * Recursively scan any parsed value for own properties `__proto__`, `constructor`, or `prototype`.
 */
export function hasForbiddenPrototypeKeys(value) {
  const seen = new Set();
  const walk = (node) => {
    if (!node || typeof node !== 'object') return false;
    if (seen.has(node)) return false;
    seen.add(node);
    if (Array.isArray(node)) {
      return node.some(walk);
    }
    for (const ownKey of Object.getOwnPropertyNames(node)) {
      if (FORBIDDEN_OBJECT_KEYS.has(ownKey)) return true;
      if (walk(node[ownKey])) return true;
    }
    return false;
  };
  return walk(value);
}

/**
 * Parse raw JSON string fail-closed, rejecting syntax errors and prototype-pollution keys.
 */
export function parseUntrustedJsonFailClosed(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return { ok: false, code: 'invalid_backup_payload', message: '비어 있거나 문자열이 아닌 백업 데이터입니다.' };
  }
  let flaggedKey = false;
  let parsed;
  try {
    parsed = JSON.parse(rawText, function reviver(key, val) {
      if (FORBIDDEN_OBJECT_KEYS.has(key)) {
        flaggedKey = true;
      }
      return val;
    });
  } catch {
    return { ok: false, code: 'invalid_backup_payload', message: '유효한 JSON 파일이 아닙니다.' };
  }
  if (flaggedKey || hasForbiddenPrototypeKeys(parsed)) {
    return { ok: false, code: 'invalid_backup_payload', message: '허용되지 않는 프로토타입 키(__proto__/constructor/prototype)가 포함되어 차단되었습니다.' };
  }
  return { ok: true, value: parsed };
}

/**
 * Validate ISO-8601 timestamp with real calendar round-trip (`Date.UTC` year/month/day check)
 * so impossible dates such as `2026-02-31T00:00:00.000Z` fail closed (`product-data-guardrails` §3).
 */
export function isValidIsoCalendarTimestamp(raw) {
  const str = String(raw ?? '').trim();
  const m = str.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = Number(m[6]);
  if (year < 1970 || year > 2100) return false;
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  if (hour > 23 || minute > 59 || second > 59) return false;

  const checkDate = new Date(Date.UTC(year, month - 1, day));
  if (
    checkDate.getUTCFullYear() !== year
    || checkDate.getUTCMonth() !== month - 1
    || checkDate.getUTCDate() !== day
  ) {
    return false;
  }
  return Number.isFinite(Date.parse(str));
}

export function createEmptySafetyLedger() {
  return {
    hasIrreversiblePublicationHistory: false,
    monotonicNextCardNumber: 0,
    consumedApprovalHashes: [],
    reconciledAbsentScheduleIds: [],
    lockedNonCommercialRecords: {},
    maxEpochByCandidate: {},
    lifecycleBudgets: {},
    irreversibleSchedules: {}
  };
}

/**
 * Monotonically merge prior durable safety ledger AND `state?.safetyLedger` with live or restored state
 * (`UT-SELF-01`, `UT-R2-01..03`). Reversible pre-dispatch reservations stay in `state.consumedApprovalHashes`
 * without entering `safetyLedger.consumedApprovalHashes`, and `reconcile_unknown_schedule(false)` releases
 * `'unknown_remote_state'` cleanly while keeping permanent locks/publications/budgets monotonic.
 */
export function buildUpdatedSafetyLedger(
  prevLedger = null,
  state = {},
  {
    resetPrePublicationCardCounter = false,
    releaseUnknownScheduleId = null,
    preserveLiveUnknownScheduleIds = null
  } = {}
) {
  const prev = prevLedger && typeof prevLedger === 'object' ? prevLedger : createEmptySafetyLedger();
  const stateLedger = state?.safetyLedger && typeof state.safetyLedger === 'object' && !Array.isArray(state.safetyLedger)
    ? state.safetyLedger
    : null;
  const candidates = Array.isArray(state?.candidates) ? state.candidates : [];
  const schedules = Array.isArray(state?.schedules) ? state.schedules : [];
  const liveUnknownGuard = preserveLiveUnknownScheduleIds instanceof Set ? preserveLiveUnknownScheduleIds : new Set();

  const reconciledAbsentSet = new Set();
  for (const sid of Array.isArray(prev.reconciledAbsentScheduleIds) ? prev.reconciledAbsentScheduleIds : []) {
    const clean = String(sid ?? '').trim();
    if (SAFE_ID_PATTERN.test(clean) && !liveUnknownGuard.has(clean)) reconciledAbsentSet.add(clean);
  }
  for (const sid of Array.isArray(stateLedger?.reconciledAbsentScheduleIds) ? stateLedger.reconciledAbsentScheduleIds : []) {
    const clean = String(sid ?? '').trim();
    if (SAFE_ID_PATTERN.test(clean) && !liveUnknownGuard.has(clean)) reconciledAbsentSet.add(clean);
  }
  if (releaseUnknownScheduleId && SAFE_ID_PATTERN.test(String(releaseUnknownScheduleId).trim())) {
    reconciledAbsentSet.add(String(releaseUnknownScheduleId).trim());
  }

  // Only permanently/irreversibly consumed hashes enter `safetyLedger.consumedApprovalHashes` (`UT-R2-SELF-01`)
  const consumedSet = new Set(
    [
      ...(Array.isArray(prev.consumedApprovalHashes) ? prev.consumedApprovalHashes : []),
      ...(Array.isArray(stateLedger?.consumedApprovalHashes) ? stateLedger.consumedApprovalHashes : [])
    ]
      .map((h) => String(h ?? '').trim())
      .filter((h) => HEX_64_PATTERN.test(h))
  );
  for (const rawHash of Array.isArray(state?.consumedApprovalHashes) ? state.consumedApprovalHashes : []) {
    const clean = String(rawHash ?? '').trim();
    if (HEX_64_PATTERN.test(clean) && !isReversiblyReservedApprovalHash(clean, schedules)) {
      consumedSet.add(clean);
    }
  }

  const lockedNonCommercialRecords = {};
  for (const sourceLocks of [stateLedger?.lockedNonCommercialRecords, prev.lockedNonCommercialRecords]) {
    if (sourceLocks && typeof sourceLocks === 'object' && !Array.isArray(sourceLocks)) {
      for (const [cid, rec] of Object.entries(sourceLocks)) {
        if (!SAFE_ID_PATTERN.test(cid) || !rec || typeof rec !== 'object') continue;
        lockedNonCommercialRecords[cid] = structuredClone(rec);
      }
    }
  }

  const maxEpochByCandidate = {};
  for (const sourceEpochs of [stateLedger?.maxEpochByCandidate, prev.maxEpochByCandidate]) {
    if (sourceEpochs && typeof sourceEpochs === 'object' && !Array.isArray(sourceEpochs)) {
      for (const [cid, ep] of Object.entries(sourceEpochs)) {
        if (SAFE_ID_PATTERN.test(cid) && Number.isInteger(ep) && ep >= 1) {
          maxEpochByCandidate[cid] = Math.max(maxEpochByCandidate[cid] ?? 1, ep);
        }
      }
    }
  }

  const lifecycleBudgets = {};
  const mergeBudgetRecord = (key, b) => {
    if (!b || typeof b !== 'object') return;
    const priorB = lifecycleBudgets[key];
    const inv = Number(b.invocations ?? 0);
    const chars = Number(b.totalChars ?? 0);
    const microFromInt = Number.isInteger(b.costMicroKrw) && b.costMicroKrw >= 0 ? b.costMicroKrw : 0;
    const microFromKrw = Number.isFinite(Number(b.costKrw)) && Number(b.costKrw) >= 0
      ? Math.round(Number(b.costKrw) * MICRO_KRW_PER_KRW)
      : 0;
    const incomingMicro = Math.max(microFromInt, microFromKrw);
    const maxCandidates = [
      Number.isInteger(b.maxCostMicroKrw) && b.maxCostMicroKrw > 0 ? b.maxCostMicroKrw : null,
      Number.isFinite(Number(b.maxCostKrw)) && Number(b.maxCostKrw) > 0
        ? Math.round(Number(b.maxCostKrw) * MICRO_KRW_PER_KRW)
        : null
    ].filter((v) => v !== null);
    const incomingMaxMicro = maxCandidates.length > 0
      ? Math.min(...maxCandidates)
      : DEFAULT_MAX_EPOCH_COST_MICRO_KRW;
    const mergedMicro = Math.max(priorB?.costMicroKrw ?? 0, incomingMicro);
    const mergedMaxMicro = Math.min(
      priorB?.maxCostMicroKrw ?? DEFAULT_MAX_EPOCH_COST_MICRO_KRW,
      Math.max(1, incomingMaxMicro)
    );
    lifecycleBudgets[key] = {
      currencyCode: 'KRW',
      invocations: Math.max(priorB?.invocations ?? 0, Number.isFinite(inv) && inv >= 0 ? Math.round(inv) : 0),
      totalChars: Math.max(priorB?.totalChars ?? 0, Number.isFinite(chars) && chars >= 0 ? Math.round(chars) : 0),
      costMicroKrw: mergedMicro,
      maxCostMicroKrw: mergedMaxMicro,
      costKrw: mergedMicro / MICRO_KRW_PER_KRW,
      maxInvocations: Math.min(
        priorB?.maxInvocations ?? DEFAULT_MAX_EPOCH_INVOCATIONS,
        Math.max(1, Number(b.maxInvocations) || DEFAULT_MAX_EPOCH_INVOCATIONS)
      ),
      maxCostKrw: mergedMaxMicro / MICRO_KRW_PER_KRW
    };
  };
  for (const sourceBudgets of [stateLedger?.lifecycleBudgets, prev.lifecycleBudgets]) {
    if (sourceBudgets && typeof sourceBudgets === 'object' && !Array.isArray(sourceBudgets)) {
      for (const [key, b] of Object.entries(sourceBudgets)) {
        mergeBudgetRecord(key, b);
      }
    }
  }

  let maxCardSeen = Math.max(0, Number(state?.nextCardNumber ?? 0) || 0);
  let sawCurrentLock = false;

  for (const cand of candidates) {
    if (!cand || typeof cand !== 'object' || !SAFE_ID_PATTERN.test(String(cand.id ?? ''))) continue;
    const cid = cand.id;
    const cNum = Number.isInteger(cand.cardNumber) && cand.cardNumber > 0 ? cand.cardNumber : null;
    if (cNum != null && cNum > maxCardSeen) maxCardSeen = cNum;

    const ep = Number.isInteger(cand.lifecycleEpoch) && cand.lifecycleEpoch >= 1 ? cand.lifecycleEpoch : 1;
    maxEpochByCandidate[cid] = Math.max(maxEpochByCandidate[cid] ?? 1, ep);

    if (cand.epochBudget && typeof cand.epochBudget === 'object') {
      mergeBudgetRecord(`${cid}::${ep}`, cand.epochBudget);
    }

    if (cand.lockedNonCommercialAfterPublish === true) {
      sawCurrentLock = true;
      const existingLock = lockedNonCommercialRecords[cid];
      const pinnedCard = existingLock?.cardNumber ?? cNum ?? null;
      if (pinnedCard != null && pinnedCard > maxCardSeen) maxCardSeen = pinnedCard;
      const snapClone = structuredClone(cand);
      snapClone.affiliate = false;
      snapClone.destinationUrl = '';
      snapClone.affiliateMapping = null;
      snapClone.lockedNonCommercialAfterPublish = true;
      if (pinnedCard != null) snapClone.cardNumber = pinnedCard;
      lockedNonCommercialRecords[cid] = {
        candidateId: cid,
        cardNumber: pinnedCard,
        snapshot: snapClone
      };
    }
  }

  for (const rec of Object.values(lockedNonCommercialRecords)) {
    if (Number.isInteger(rec.cardNumber) && rec.cardNumber > maxCardSeen) {
      maxCardSeen = rec.cardNumber;
    }
  }

  const irreversibleSchedules = {};
  const mergeIrreversibleSched = (sid, sched) => {
    if (!SAFE_ID_PATTERN.test(sid) || !isIrreversibleSchedule(sched)) return;
    const existing = irreversibleSchedules[sid];
    if (existing && existing.status !== 'unknown_remote_state' && sched.status === 'unknown_remote_state') {
      return;
    }
    irreversibleSchedules[sid] = structuredClone(sched);
  };
  for (const sourceScheds of [stateLedger?.irreversibleSchedules, prev.irreversibleSchedules]) {
    if (sourceScheds && typeof sourceScheds === 'object' && !Array.isArray(sourceScheds)) {
      for (const [sid, sched] of Object.entries(sourceScheds)) {
        mergeIrreversibleSched(sid, sched);
      }
    }
  }
  for (const sched of schedules) {
    if (sched && SAFE_ID_PATTERN.test(String(sched.scheduleId ?? ''))) {
      if (isIrreversibleSchedule(sched)) {
        mergeIrreversibleSched(sched.scheduleId, sched);
        if (sched.status === 'unknown_remote_state') {
          reconciledAbsentSet.delete(sched.scheduleId);
        }
      }
    }
  }

  // Release `'unknown_remote_state'` entries explicitly reconciled as absent (`reconcile_unknown_schedule(false)`)
  for (const sid of reconciledAbsentSet) {
    if (irreversibleSchedules[sid]?.status === 'unknown_remote_state') {
      delete irreversibleSchedules[sid];
    }
  }

  // Only permanently irreversible schedules (`published`, `dispatching`, `remote_policy_rejected`) permanently lock their hash
  for (const sched of Object.values(irreversibleSchedules)) {
    if (sched.status !== 'unknown_remote_state' && HEX_64_PATTERN.test(String(sched.approvalHash ?? ''))) {
      consumedSet.add(sched.approvalHash);
    }
  }

  const hasPermanentPublicationOrLock = Boolean(
    prev.hasIrreversiblePublicationHistory === true
    || stateLedger?.hasIrreversiblePublicationHistory === true
    || sawCurrentLock
    || Object.keys(lockedNonCommercialRecords).length > 0
    || Object.values(irreversibleSchedules).some((s) => s.status !== 'unknown_remote_state')
  );
  const hasActiveUnknownSchedule = Object.values(irreversibleSchedules).some(
    (s) => s.status === 'unknown_remote_state'
  );

  const prevMaxCard = Math.max(
    0,
    Number(prev.monotonicNextCardNumber ?? 0) || 0,
    Number(stateLedger?.monotonicNextCardNumber ?? 0) || 0
  );
  const monotonicNextCardNumber = (resetPrePublicationCardCounter && !hasPermanentPublicationOrLock && !hasActiveUnknownSchedule)
    ? 0
    : Math.max(prevMaxCard, maxCardSeen);

  return {
    hasIrreversiblePublicationHistory: hasPermanentPublicationOrLock,
    monotonicNextCardNumber,
    consumedApprovalHashes: [...consumedSet],
    reconciledAbsentScheduleIds: [...reconciledAbsentSet],
    lockedNonCommercialRecords,
    maxEpochByCandidate,
    lifecycleBudgets,
    irreversibleSchedules
  };
}

/**
 * Evaluate whether persisted state holds protected operational data or lifetime irreversible publication history.
 */
export function evaluateProtectedOperationalData(state = {}) {
  const candidates = Array.isArray(state?.candidates) ? state.candidates : [];
  const schedules = Array.isArray(state?.schedules) ? state.schedules : [];
  const outcomes = Array.isArray(state?.outcomeSnapshots) ? state.outcomeSnapshots : [];
  const rules = Array.isArray(state?.suppressionRules) ? state.suppressionRules : [];
  const ledger = buildUpdatedSafetyLedger(state?.safetyLedger, state);

  const nonSyntheticCount = candidates.filter((c) => c?.synthetic !== true).length;
  const allocatedCardCount = candidates.filter((c) => Number.isInteger(c?.cardNumber) && c.cardNumber > 0).length;

  const hasProtectedData =
    nonSyntheticCount > 0
    || ledger.monotonicNextCardNumber > 0
    || allocatedCardCount > 0
    || schedules.length > 0
    || outcomes.length > 0
    || rules.length > 0
    || ledger.hasIrreversiblePublicationHistory;

  return Object.freeze({
    hasProtectedData,
    hasIrreversiblePublicationHistory: ledger.hasIrreversiblePublicationHistory,
    nonSyntheticCount,
    allocatedCardCount,
    monotonicNextCardNumber: ledger.monotonicNextCardNumber,
    scheduleCount: schedules.length,
    outcomeCount: outcomes.length,
    suppressionRuleCount: rules.length,
    lockedNonCommercialCount: Object.keys(ledger.lockedNonCommercialRecords).length
  });
}

function validateOptionalTimestampField(value) {
  if (value === undefined || value === null || value === '') return true;
  return typeof value === 'string' && isValidIsoCalendarTimestamp(value);
}

function validateCandidateNestedTimestamps(rawCand) {
  if (!validateOptionalTimestampField(rawCand.verifiedAt)) return false;
  if (rawCand.evidencePacket != null) {
    if (typeof rawCand.evidencePacket !== 'object' || Array.isArray(rawCand.evidencePacket)) return false;
    if (!validateOptionalTimestampField(rawCand.evidencePacket.observedAt)) return false;
    if (rawCand.evidencePacket.freshness != null) {
      if (typeof rawCand.evidencePacket.freshness !== 'object') return false;
      if (!validateOptionalTimestampField(rawCand.evidencePacket.freshness.evaluatedAt)) return false;
    }
    if (rawCand.evidencePacket.sources != null) {
      if (!Array.isArray(rawCand.evidencePacket.sources)) return false;
      for (const src of rawCand.evidencePacket.sources) {
        if (!src || typeof src !== 'object' || !validateOptionalTimestampField(src.observedAt)) return false;
      }
    }
  }
  if (rawCand.strategies != null) {
    if (typeof rawCand.strategies !== 'object' || Array.isArray(rawCand.strategies)) return false;
    if (!validateOptionalTimestampField(rawCand.strategies.createdAt)) return false;
    if (!validateOptionalTimestampField(rawCand.strategies.evidenceObservedAt)) return false;
  }
  if (rawCand.guardian != null) {
    if (typeof rawCand.guardian !== 'object' || Array.isArray(rawCand.guardian)) return false;
    if (!validateOptionalTimestampField(rawCand.guardian.reviewedAt)) return false;
  }
  if (rawCand.review != null) {
    if (typeof rawCand.review !== 'object' || Array.isArray(rawCand.review)) return false;
    if (!validateOptionalTimestampField(rawCand.review.decidedAt)) return false;
    if (!validateOptionalTimestampField(rawCand.review.reconfirmedAt)) return false;
  }
  if (rawCand.affiliateMapping != null) {
    if (typeof rawCand.affiliateMapping !== 'object' || Array.isArray(rawCand.affiliateMapping)) return false;
    if (!validateOptionalTimestampField(rawCand.affiliateMapping.verifiedAt)) return false;
    const snap = rawCand.affiliateMapping.canonicalListingSnapshot;
    if (snap != null && (typeof snap !== 'object' || !validateOptionalTimestampField(snap.capturedAt))) return false;
  }
  if (rawCand.audit != null) {
    if (!Array.isArray(rawCand.audit)) return false;
    for (const ev of rawCand.audit) {
      if (!ev || typeof ev !== 'object' || !validateOptionalTimestampField(ev.at)) return false;
    }
  }
  return true;
}

function validateSafetyLedgerFailClosed(rawLedger) {
  if (!rawLedger || typeof rawLedger !== 'object' || Array.isArray(rawLedger)) {
    return { ok: false, message: '백업 safetyLedger 형식이 유효하지 않습니다.' };
  }
  if (
    rawLedger.hasIrreversiblePublicationHistory !== undefined
    && typeof rawLedger.hasIrreversiblePublicationHistory !== 'boolean'
  ) {
    return { ok: false, message: '백업 safetyLedger.hasIrreversiblePublicationHistory 값이 유효하지 않습니다.' };
  }
  if (
    rawLedger.monotonicNextCardNumber !== undefined
    && (!Number.isInteger(rawLedger.monotonicNextCardNumber) || rawLedger.monotonicNextCardNumber < 0)
  ) {
    return { ok: false, message: '백업 safetyLedger.monotonicNextCardNumber 값이 유효하지 않습니다.' };
  }
  if (rawLedger.consumedApprovalHashes !== undefined) {
    if (
      !Array.isArray(rawLedger.consumedApprovalHashes)
      || rawLedger.consumedApprovalHashes.some((h) => !HEX_64_PATTERN.test(String(h ?? '').trim()))
    ) {
      return { ok: false, message: '백업 safetyLedger.consumedApprovalHashes 형식이 유효하지 않습니다.' };
    }
  }
  if (rawLedger.reconciledAbsentScheduleIds !== undefined) {
    if (
      !Array.isArray(rawLedger.reconciledAbsentScheduleIds)
      || rawLedger.reconciledAbsentScheduleIds.some((id) => !SAFE_ID_PATTERN.test(String(id ?? '').trim()))
    ) {
      return { ok: false, message: '백업 safetyLedger.reconciledAbsentScheduleIds 형식이 유효하지 않습니다.' };
    }
  }
  if (rawLedger.maxEpochByCandidate !== undefined) {
    if (typeof rawLedger.maxEpochByCandidate !== 'object' || Array.isArray(rawLedger.maxEpochByCandidate)) {
      return { ok: false, message: '백업 safetyLedger.maxEpochByCandidate 형식이 유효하지 않습니다.' };
    }
    for (const [cid, ep] of Object.entries(rawLedger.maxEpochByCandidate)) {
      if (!SAFE_ID_PATTERN.test(cid) || !Number.isInteger(ep) || ep < 1) {
        return { ok: false, message: '백업 safetyLedger.maxEpochByCandidate 항목이 유효하지 않습니다.' };
      }
    }
  }
  if (rawLedger.lifecycleBudgets !== undefined) {
    if (typeof rawLedger.lifecycleBudgets !== 'object' || Array.isArray(rawLedger.lifecycleBudgets)) {
      return { ok: false, message: '백업 safetyLedger.lifecycleBudgets 형식이 유효하지 않습니다.' };
    }
    for (const [, b] of Object.entries(rawLedger.lifecycleBudgets)) {
      const budgetCheck = validateBudgetRecordFailClosed(b);
      if (!budgetCheck.ok) {
        return { ok: false, message: '백업 safetyLedger.lifecycleBudgets 수치 또는 상한이 유효하지 않습니다.' };
      }
    }
  }
  if (rawLedger.lockedNonCommercialRecords !== undefined) {
    if (typeof rawLedger.lockedNonCommercialRecords !== 'object' || Array.isArray(rawLedger.lockedNonCommercialRecords)) {
      return { ok: false, message: '백업 safetyLedger.lockedNonCommercialRecords 형식이 유효하지 않습니다.' };
    }
    for (const [cid, rec] of Object.entries(rawLedger.lockedNonCommercialRecords)) {
      if (!SAFE_ID_PATTERN.test(cid) || !rec || typeof rec !== 'object' || Array.isArray(rec)) {
        return { ok: false, message: '백업 safetyLedger.lockedNonCommercialRecords 항목이 유효하지 않습니다.' };
      }
      if (rec.cardNumber !== null && rec.cardNumber !== undefined && (!Number.isInteger(rec.cardNumber) || rec.cardNumber < 1)) {
        return { ok: false, message: '백업 safetyLedger.lockedNonCommercialRecords 카드 번호가 유효하지 않습니다.' };
      }
      if (rec.snapshot != null) {
        if (typeof rec.snapshot !== 'object' || Array.isArray(rec.snapshot)) {
          return { ok: false, message: '백업 safetyLedger 잠금 스냅샷 형식이 손상되었습니다.' };
        }
        const snapId = String(rec.snapshot.id ?? '').trim();
        const snapName = String(rec.snapshot.name ?? '').trim();
        if (
          snapId !== cid
          || !snapName
          || [...snapName].length > 160
          || !VALID_WORKFLOW_STATES.has(rec.snapshot.workflowState)
          || !VALID_MATCH_STATES.has(rec.snapshot.exactMatchStatus)
          || !Number.isInteger(rec.snapshot.revision)
          || rec.snapshot.revision < 1
        ) {
          return { ok: false, message: '백업 safetyLedger 잠금 스냅샷 필수 컬럼 필드가 유효하지 않습니다.' };
        }
        if (
          !isValidIsoCalendarTimestamp(rec.snapshot.createdAt)
          || !isValidIsoCalendarTimestamp(rec.snapshot.updatedAt)
          || !validateCandidateNestedTimestamps(rec.snapshot)
        ) {
          return { ok: false, message: '백업 safetyLedger 잠금 스냅샷 타임스탬프가 유효한 달력 날짜가 아닙니다.' };
        }
        if (rec.snapshot.affiliate === true || Boolean(String(rec.snapshot.destinationUrl ?? '').trim()) || rec.snapshot.affiliateMapping != null) {
          return { ok: false, code: 'bs60_lock_violation', message: '백업 safetyLedger 잠금 스냅샷에 제휴 수익화 데이터가 포함되어 차단되었습니다(BS-60).' };
        }
      }
    }
  }
  if (rawLedger.irreversibleSchedules !== undefined) {
    if (typeof rawLedger.irreversibleSchedules !== 'object' || Array.isArray(rawLedger.irreversibleSchedules)) {
      return { ok: false, message: '백업 safetyLedger.irreversibleSchedules 형식이 유효하지 않습니다.' };
    }
    for (const [sid, sched] of Object.entries(rawLedger.irreversibleSchedules)) {
      if (
        !SAFE_ID_PATTERN.test(sid)
        || !isIrreversibleSchedule(sched)
        || String(sched.scheduleId ?? '').trim() !== sid
        || !SAFE_ID_PATTERN.test(String(sched.candidateId ?? ''))
        || !String(sched.draftId ?? '').trim()
        || !HEX_64_PATTERN.test(String(sched.approvalHash ?? ''))
        || !isValidIsoCalendarTimestamp(sched.desiredLocalDatetime)
        || !isValidIsoCalendarTimestamp(sched.updatedAt)
      ) {
        return { ok: false, message: '백업 safetyLedger.irreversibleSchedules 항목이 유효하지 않습니다.' };
      }
    }
  }
  return { ok: true };
}

/**
 * Build a deterministic, SHA-256 checksummed state backup envelope free of secret tokens.
 */
export function createStateBackupEnvelope(state, { exportedAt = new Date().toISOString(), expectedVersion = 1, assertSafe = null } = {}) {
  if (!state || typeof state !== 'object') {
    throw new Error('Cannot export backup from empty state.');
  }
  const safetyLedger = buildUpdatedSafetyLedger(state.safetyLedger, state);
  const candidates = Array.isArray(state.candidates) ? structuredClone(state.candidates) : [];
  const schedules = Array.isArray(state.schedules) ? structuredClone(state.schedules) : [];
  const outcomeSnapshots = Array.isArray(state.outcomeSnapshots) ? structuredClone(state.outcomeSnapshots) : [];
  const suppressionRules = Array.isArray(state.suppressionRules) ? structuredClone(state.suppressionRules) : [];
  const workingConsumedHashes = computeWorkingConsumedApprovalHashes(
    { ...state, schedules },
    safetyLedger,
    { includeCurrentWorkingSet: true }
  );

    const data = {
    version: state.version ?? expectedVersion,
    externalPublishingEnabled: false,
    fixedAgentCount: AGENT_REGISTRY.length,
    specialistCount: SPECIALIST_AGENTS.length,
    nextCardNumber: safetyLedger.monotonicNextCardNumber,
    candidates,
    schedules,
    consumedApprovalHashes: workingConsumedHashes,
    outcomeSnapshots,
    suppressionRules,
    safetyLedger,
    updatedAt: isValidIsoCalendarTimestamp(state.updatedAt) ? state.updatedAt : exportedAt
  };

  const checksumSha256 = sha256(data);
  const envelope = {
    format: BACKUP_FORMAT,
    schemaVersion: data.version,
    exportedAt,
    checksumSha256,
    summary: {
      candidateCount: candidates.length,
      nextCardNumber: data.nextCardNumber,
      scheduleCount: schedules.length,
      outcomeSnapshotCount: outcomeSnapshots.length,
      suppressionRuleCount: suppressionRules.length
    },
    data
  };

  if (typeof assertSafe === 'function') {
    const safeCheck = assertSafe(envelope);
    if (!safeCheck.ok) {
      throw new Error(`Unsafe backup payload blocked: ${safeCheck.leaks.join(', ')}`);
    }
  }
  return envelope;
}

/**
 * Validate an untrusted backup envelope fail-closed and merge store-lifetime irreversible safety invariants
 * (`safetyLedger`: `nextCardNumber`, `consumedApprovalHashes`, `BS-60` `(candidateId, cardNumber)` locks,
 * `AT-48` `(candidate_id, lifecycle_epoch)` budgets & epochs, and `irreversibleSchedules`).
 */
export function validateAndMergeRestoredState(
  rawInput,
  currentState = {},
  { now = new Date().toISOString(), expectedVersion = 1, assertSafe = null } = {}
) {
  let envelope = rawInput;
  if (typeof rawInput === 'string') {
    const parsed = parseUntrustedJsonFailClosed(rawInput);
    if (!parsed.ok) return parsed;
    envelope = parsed.value;
  } else if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) {
    return { ok: false, code: 'invalid_backup_payload', message: '백업 봉투(envelope) 객체가 필요합니다.' };
  } else if (hasForbiddenPrototypeKeys(envelope)) {
    return { ok: false, code: 'invalid_backup_payload', message: '허용되지 않는 프로토타입 키(__proto__/constructor/prototype)가 포함되어 차단되었습니다.' };
  }

  if (envelope.format !== BACKUP_FORMAT || envelope.schemaVersion !== expectedVersion) {
    return { ok: false, code: 'invalid_backup_payload', message: '지원하지 않는 백업 포맷 또는 스키마 버전입니다.' };
  }
  if (!isValidIsoCalendarTimestamp(envelope.exportedAt)) {
    return { ok: false, code: 'invalid_backup_payload', message: '백업 생성 시각(exportedAt)이 유효한 달력 날짜가 아닙니다.' };
  }
  if (!HEX_64_PATTERN.test(String(envelope.checksumSha256 ?? ''))) {
    return { ok: false, code: 'invalid_backup_payload', message: '백업 무결성 체크섬(checksumSha256) 형식이 올바르지 않습니다.' };
  }

  const data = envelope.data;
  if (!data || typeof data !== 'object' || Array.isArray(data) || data.version !== expectedVersion) {
    return { ok: false, code: 'invalid_backup_payload', message: '백업 내부 데이터(data) 구조가 유효하지 않습니다.' };
  }
  const validAgentCount =
    data.fixedAgentCount === undefined
    || (Number.isInteger(data.fixedAgentCount) && data.fixedAgentCount >= 2);
  if (data.externalPublishingEnabled !== false || !validAgentCount) {
    return { ok: false, code: 'invalid_backup_payload', message: '외부 자동 게시 비활성화(false) 또는 에이전트 레지스트리 범위 조건을 위반한 백업입니다.' };
  }
  if (!validateOptionalTimestampField(data.updatedAt)) {
    return { ok: false, code: 'invalid_backup_payload', message: '백업 updatedAt 시각이 유효한 달력 날짜가 아닙니다.' };
  }

  const actualChecksum = sha256(data);
  if (actualChecksum !== envelope.checksumSha256) {
    return { ok: false, code: 'backup_checksum_mismatch', message: '백업 파일이 수정되었거나 손상되어 체크섬(SHA-256)이 일치하지 않습니다.' };
  }

  if (typeof assertSafe === 'function') {
    const safeCheck = assertSafe(envelope);
    if (!safeCheck.ok) {
      return { ok: false, code: 'unsafe_secret_token_in_backup', message: '백업 데이터에 허용되지 않는 시크릿 토큰 또는 환경변수 문자열이 포함되어 차단되었습니다.' };
    }
  }

  if (
    !Array.isArray(data.candidates)
    || !Array.isArray(data.schedules)
    || !Array.isArray(data.consumedApprovalHashes)
    || !Array.isArray(data.outcomeSnapshots)
    || !Array.isArray(data.suppressionRules)
  ) {
    return { ok: false, code: 'invalid_backup_payload', message: '백업 배열 필드가 손상되었습니다.' };
  }
  if (!Number.isInteger(data.nextCardNumber) || data.nextCardNumber < 0) {
    return { ok: false, code: 'invalid_backup_payload', message: '백업 nextCardNumber 값이 유효하지 않습니다.' };
  }
  if (data.candidates.length > MAX_BACKUP_CANDIDATES) {
    return { ok: false, code: 'invalid_backup_payload', message: `백업 후보 수가 최대 허용 한도(${MAX_BACKUP_CANDIDATES}건)를 초과했습니다.` };
  }

  if (data.safetyLedger !== undefined && data.safetyLedger !== null) {
    const ledgerCheck = validateSafetyLedgerFailClosed(data.safetyLedger);
    if (!ledgerCheck.ok) {
      return {
        ok: false,
        code: ledgerCheck.code || 'invalid_backup_payload',
        message: ledgerCheck.message
      };
    }
  }

  const liveUnknownIds = new Set(
    (Array.isArray(currentState?.schedules) ? currentState.schedules : [])
      .filter((s) => s?.status === 'unknown_remote_state' && SAFE_ID_PATTERN.test(String(s.scheduleId ?? '')))
      .map((s) => s.scheduleId)
  );

  // Combine durable live `safetyLedger` with live `currentState` AND validated `data.safetyLedger` carried in the backup (`UT-R2-03`)
  const liveLedger = buildUpdatedSafetyLedger(currentState?.safetyLedger, currentState);
  const combinedFloorLedger = data.safetyLedger && typeof data.safetyLedger === 'object'
    ? buildUpdatedSafetyLedger(
        liveLedger,
        { safetyLedger: data.safetyLedger },
        { preserveLiveUnknownScheduleIds: liveUnknownIds }
      )
    : liveLedger;
  // Ensure `liveLedger` locked records take precedence if backup's `data.safetyLedger` was older
  const lockedByCandidateId = new Map(Object.entries(combinedFloorLedger.lockedNonCommercialRecords));
  for (const [cid, rec] of Object.entries(liveLedger.lockedNonCommercialRecords)) {
    lockedByCandidateId.set(cid, rec);
  }
  const lockedOwnerByCardNumber = new Map();
  for (const [cid, rec] of lockedByCandidateId.entries()) {
    if (Number.isInteger(rec.cardNumber) && rec.cardNumber > 0) {
      lockedOwnerByCardNumber.set(rec.cardNumber, cid);
    }
  }

  const seenCandidateIds = new Set();
  const seenCardNumbers = new Set();
  const validatedCandidates = [];
  let backupMaxCardNumber = data.nextCardNumber;

  for (const rawCand of data.candidates) {
    if (!rawCand || typeof rawCand !== 'object' || Array.isArray(rawCand)) {
      return { ok: false, code: 'invalid_backup_payload', message: '손상된 후보 레코드가 포함되어 있습니다.' };
    }
    const id = String(rawCand.id ?? '').trim();
    if (!SAFE_ID_PATTERN.test(id) || seenCandidateIds.has(id)) {
      return { ok: false, code: 'invalid_backup_payload', message: `유효하지 않거나 중복된 후보 ID(${id || '빈 값'})가 포함되어 있습니다.` };
    }
    seenCandidateIds.add(id);

    const name = String(rawCand.name ?? '').trim();
    if (!name || [...name].length > 160) {
      return { ok: false, code: 'invalid_backup_payload', message: `후보(${id}) 제품명이 비어 있거나 길이를 초과했습니다.` };
    }
    if (!VALID_WORKFLOW_STATES.has(rawCand.workflowState)) {
      return { ok: false, code: 'invalid_backup_payload', message: `후보(${id}) workflowState가 허용되지 않는 값입니다.` };
    }
    if (!VALID_MATCH_STATES.has(rawCand.exactMatchStatus)) {
      return { ok: false, code: 'invalid_backup_payload', message: `후보(${id}) exactMatchStatus가 허용되지 않는 값입니다.` };
    }
    if (!Number.isInteger(rawCand.revision) || rawCand.revision < 1) {
      return { ok: false, code: 'invalid_backup_payload', message: `후보(${id}) revision 값이 유효하지 않습니다.` };
    }
    const rawEpoch = rawCand.lifecycleEpoch ?? 1;
    if (!Number.isInteger(rawEpoch) || rawEpoch < 1) {
      return { ok: false, code: 'invalid_backup_payload', message: `후보(${id}) lifecycleEpoch 값이 유효하지 않습니다.` };
    }
    if (!isValidIsoCalendarTimestamp(rawCand.createdAt) || !isValidIsoCalendarTimestamp(rawCand.updatedAt)) {
      return { ok: false, code: 'invalid_backup_payload', message: `후보(${id}) 생성·수정 시각이 유효한 달력 날짜가 아닙니다.` };
    }
    if (!validateCandidateNestedTimestamps(rawCand)) {
      return { ok: false, code: 'invalid_backup_payload', message: `후보(${id}) 하위 검증·검수·승인 타임스탬프가 유효한 달력 날짜가 아닙니다.` };
    }

    // Strict finite non-negative, cross-field micro-KRW parity, & ceiling validation on `epochBudget` (`BLOCKER-2` / `BF-01`)
    let validatedBudgetInput = {
      currencyCode: 'KRW',
      invocations: 0,
      totalChars: 0,
      costMicroKrw: 0,
      maxCostMicroKrw: DEFAULT_MAX_EPOCH_COST_MICRO_KRW,
      costKrw: 0,
      maxInvocations: DEFAULT_MAX_EPOCH_INVOCATIONS,
      maxCostKrw: DEFAULT_MAX_EPOCH_COST_KRW
    };
    if (rawCand.epochBudget != null) {
      const budgetCheck = validateBudgetRecordFailClosed(rawCand.epochBudget);
      if (!budgetCheck.ok) {
        return { ok: false, code: 'invalid_backup_payload', message: `후보(${id}) epochBudget 수치·화폐단위 정합성 또는 상한(최대 16회 / ₩150)이 유효하지 않습니다.` };
      }
      validatedBudgetInput = budgetCheck.normalized;
    }

    const priorLocked = lockedByCandidateId.get(id) ?? null;
    let cardNumber = rawCand.cardNumber ?? null;
    if (cardNumber !== null) {
      if (!Number.isInteger(cardNumber) || cardNumber < 1 || seenCardNumbers.has(cardNumber)) {
        return { ok: false, code: 'invalid_backup_payload', message: `후보(${id}) 쇼케이스 카드 번호(#${cardNumber})가 유효하지 않거나 중복되었습니다.` };
      }
      const lockedOwner = lockedOwnerByCardNumber.get(cardNumber);
      if (lockedOwner && lockedOwner !== id) {
        return { ok: false, code: 'bs60_lock_violation', message: `카드 #${String(cardNumber).padStart(3, '0')}번은 무고지 게시 후보(${lockedOwner})에 영구 잠겨 있어 다른 후보에 할당할 수 없습니다(BS-60).` };
      }
      if (priorLocked && priorLocked.cardNumber != null && cardNumber !== priorLocked.cardNumber) {
        return { ok: false, code: 'bs60_lock_violation', message: `무고지 잠금 후보(${id})의 고정 카드 번호(#${String(priorLocked.cardNumber).padStart(3, '0')})는 변경할 수 없습니다(BS-60).` };
      }
      seenCardNumbers.add(cardNumber);
      if (cardNumber > backupMaxCardNumber) backupMaxCardNumber = cardNumber;
    } else if (priorLocked && Number.isInteger(priorLocked.cardNumber) && priorLocked.cardNumber > 0) {
      if (seenCardNumbers.has(priorLocked.cardNumber)) {
        return { ok: false, code: 'bs60_lock_violation', message: `무고지 잠금 후보(${id})의 기존 카드 번호가 다른 후보와 충돌합니다(BS-60).` };
      }
      cardNumber = priorLocked.cardNumber;
      seenCardNumbers.add(cardNumber);
      if (cardNumber > backupMaxCardNumber) backupMaxCardNumber = cardNumber;
    }

    const isLocked = Boolean(priorLocked || rawCand.lockedNonCommercialAfterPublish === true);
    if (isLocked && (rawCand.affiliate === true || Boolean(String(rawCand.destinationUrl ?? '').trim()) || rawCand.affiliateMapping != null)) {
      return {
        ok: false,
        code: 'bs60_lock_violation',
        message: `무고지로 게시 잠금된 후보(${id})를 제휴 수익화 상태로 복원할 수 없습니다(BS-60).`
      };
    }

    // Clamp `lifecycleEpoch` monotonically (`UT-07`)
    const effectiveEpoch = Math.max(rawEpoch, combinedFloorLedger.maxEpochByCandidate[id] ?? 1);
    const cloned = structuredClone(rawCand);
    cloned.cardNumber = cardNumber;
    cloned.lifecycleEpoch = effectiveEpoch;
    cloned.lockedNonCommercialAfterPublish = isLocked;

    const floor = combinedFloorLedger.lifecycleBudgets[`${id}::${effectiveEpoch}`];
    const baseInv = effectiveEpoch === rawEpoch ? validatedBudgetInput.invocations : 0;
    const baseChars = effectiveEpoch === rawEpoch ? validatedBudgetInput.totalChars : 0;
    const baseCostMicro = effectiveEpoch === rawEpoch ? validatedBudgetInput.costMicroKrw : 0;
    const floorCostMicro = Number.isInteger(floor?.costMicroKrw) && floor.costMicroKrw >= 0
      ? floor.costMicroKrw
      : Math.round(Math.max(0, Number(floor?.costKrw ?? 0)) * MICRO_KRW_PER_KRW);
    const floorMaxCostMicro = Number.isInteger(floor?.maxCostMicroKrw) && floor.maxCostMicroKrw > 0
      ? floor.maxCostMicroKrw
      : Math.round(Math.max(1 / MICRO_KRW_PER_KRW, Number(floor?.maxCostKrw ?? DEFAULT_MAX_EPOCH_COST_KRW)) * MICRO_KRW_PER_KRW);
    const mergedCostMicroKrw = Math.max(0, baseCostMicro, floorCostMicro);
    const mergedMaxCostMicroKrw = Math.min(validatedBudgetInput.maxCostMicroKrw, floorMaxCostMicro);
    cloned.epochBudget = {
      lifecycleEpoch: effectiveEpoch,
      currencyCode: 'KRW',
      invocations: Math.max(0, baseInv, floor?.invocations ?? 0),
      totalChars: Math.max(0, baseChars, floor?.totalChars ?? 0),
      costMicroKrw: mergedCostMicroKrw,
      maxCostMicroKrw: mergedMaxCostMicroKrw,
      costKrw: mergedCostMicroKrw / MICRO_KRW_PER_KRW,
      maxInvocations: Math.min(validatedBudgetInput.maxInvocations, floor?.maxInvocations ?? DEFAULT_MAX_EPOCH_INVOCATIONS),
      maxCostKrw: mergedMaxCostMicroKrw / MICRO_KRW_PER_KRW
    };

    validatedCandidates.push(cloned);
  }

  // Retain any `BS-60`-locked candidate from `safetyLedger` that was absent in an older backup (even across an earlier `reset_demo`!)
  for (const [lockedId, lockedEntry] of lockedByCandidateId.entries()) {
    if (!seenCandidateIds.has(lockedId) && lockedEntry?.snapshot) {
      if (lockedEntry.cardNumber != null && seenCardNumbers.has(lockedEntry.cardNumber)) {
        return { ok: false, code: 'bs60_lock_violation', message: `영구 잠금된 카드 #${String(lockedEntry.cardNumber).padStart(3, '0')}번이 백업 내 다른 후보와 충돌합니다(BS-60).` };
      }
      const retained = structuredClone(lockedEntry.snapshot);
      retained.affiliate = false;
      retained.destinationUrl = '';
      retained.affiliateMapping = null;
      retained.lockedNonCommercialAfterPublish = true;
      retained.cardNumber = lockedEntry.cardNumber ?? null;
      if (retained.workflowState === 'approved') {
        retained.workflowState = 'held';
      }
      const ep = Math.max(retained.lifecycleEpoch ?? 1, combinedFloorLedger.maxEpochByCandidate[lockedId] ?? 1);
      retained.lifecycleEpoch = ep;
      const floor = combinedFloorLedger.lifecycleBudgets[`${lockedId}::${ep}`];
      if (floor) {
        retained.epochBudget = { lifecycleEpoch: ep, ...floor };
      }
      validatedCandidates.push(retained);
      seenCandidateIds.add(lockedId);
      if (retained.cardNumber != null) seenCardNumbers.add(retained.cardNumber);
    }
  }

  const seenScheduleIds = new Set();
  const validatedSchedules = [];
  for (const sched of data.schedules) {
    if (!sched || typeof sched !== 'object' || Array.isArray(sched)) {
      return { ok: false, code: 'invalid_backup_payload', message: '손상된 예약 일정 레코드가 포함되어 있습니다.' };
    }
    const scheduleId = String(sched.scheduleId ?? '').trim();
    const candidateId = String(sched.candidateId ?? '').trim();
    const draftId = String(sched.draftId ?? '').trim();
    const approvalHash = String(sched.approvalHash ?? '').trim();
    if (
      !SAFE_ID_PATTERN.test(scheduleId)
      || seenScheduleIds.has(scheduleId)
      || !SAFE_ID_PATTERN.test(candidateId)
      || !draftId
      || !HEX_64_PATTERN.test(approvalHash)
      || !VALID_SCHEDULE_STATUSES.has(sched.status)
      || !isValidIsoCalendarTimestamp(sched.desiredLocalDatetime)
      || !isValidIsoCalendarTimestamp(sched.updatedAt)
    ) {
      return { ok: false, code: 'invalid_backup_payload', message: `예약 일정(${scheduleId || '빈 값'}) 필드가 유효하지 않습니다.` };
    }
    seenScheduleIds.add(scheduleId);
    const priorIrreversible = combinedFloorLedger.irreversibleSchedules[scheduleId];
    validatedSchedules.push(structuredClone(priorIrreversible ?? sched));
  }

  // Re-attach any irreversible schedule (`published`, `unknown_remote_state`, `dispatching`, `remote_policy_rejected`)
  // belonging to a restored candidate so `reconfirm_showcase_snapshot` can never mint an unconsumed duplicate root-post hash (`BLOCKER-1` #4)
  for (const [sid, irrevSched] of Object.entries(combinedFloorLedger.irreversibleSchedules)) {
    if (!seenScheduleIds.has(sid) && seenCandidateIds.has(irrevSched.candidateId)) {
      seenScheduleIds.add(sid);
      validatedSchedules.push(structuredClone(irrevSched));
    }
  }

  const mergedConsumedSet = new Set(combinedFloorLedger.consumedApprovalHashes);
  for (const rawHash of data.consumedApprovalHashes) {
    const h = String(rawHash ?? '').trim();
    if (!HEX_64_PATTERN.test(h)) {
      return { ok: false, code: 'invalid_backup_payload', message: '소비된 승인 해시(consumedApprovalHashes) 형식이 유효하지 않습니다.' };
    }
    mergedConsumedSet.add(h);
  }

  const seenSnapshotIds = new Set();
  const validatedSnapshots = [];
  for (const snap of data.outcomeSnapshots) {
    if (!snap || typeof snap !== 'object' || Array.isArray(snap)) {
      return { ok: false, code: 'invalid_backup_payload', message: '손상된 성과 스냅샷 레코드가 포함되어 있습니다.' };
    }
    const snapshotId = String(snap.snapshotId ?? '').trim();
    const candidateId = String(snap.candidateId ?? '').trim();
    if (
      !SAFE_ID_PATTERN.test(snapshotId)
      || seenSnapshotIds.has(snapshotId)
      || !SAFE_ID_PATTERN.test(candidateId)
      || !isValidIsoCalendarTimestamp(snap.recordedAt)
      || typeof snap.quarantined !== 'boolean'
    ) {
      return { ok: false, code: 'invalid_backup_payload', message: `성과 스냅샷(${snapshotId || '빈 값'}) 필드가 유효하지 않습니다.` };
    }
    seenSnapshotIds.add(snapshotId);
    validatedSnapshots.push(structuredClone(snap));
  }

  const seenRuleIds = new Set();
  const validatedRules = [];
  for (const rule of data.suppressionRules) {
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) {
      return { ok: false, code: 'invalid_backup_payload', message: '손상된 억제 규칙 레코드가 포함되어 있습니다.' };
    }
    const ruleId = String(rule.id ?? '').trim();
    const val = String(rule.value ?? '').trim();
    const reason = String(rule.reason ?? '').trim();
    if (
      !SAFE_ID_PATTERN.test(ruleId)
      || seenRuleIds.has(ruleId)
      || !VALID_SUPPRESSION_AXES.has(rule.axis)
      || !val
      || !reason
      || !isValidIsoCalendarTimestamp(rule.createdAt)
      || (rule.expiresAt != null && !isValidIsoCalendarTimestamp(rule.expiresAt))
    ) {
      return { ok: false, code: 'invalid_backup_payload', message: `억제 규칙(${ruleId || '빈 값'}) 필드가 유효하지 않습니다.` };
    }
    seenRuleIds.add(ruleId);
    validatedRules.push(structuredClone(rule));
  }

  const monotonicNextCardNumber = Math.max(0, combinedFloorLedger.monotonicNextCardNumber, backupMaxCardNumber);
  const priorAudit = Array.isArray(currentState?.audit) ? currentState.audit : [];

  const provisionalState = {
    version: expectedVersion,
    externalPublishingEnabled: false,
    fixedAgentCount: AGENT_REGISTRY.length,
    specialistCount: SPECIALIST_AGENTS.length,
    nextCardNumber: monotonicNextCardNumber,
    candidates: validatedCandidates,
    schedules: validatedSchedules,
    consumedApprovalHashes: [...mergedConsumedSet],
    outcomeSnapshots: validatedSnapshots,
    suppressionRules: validatedRules,
    commandHistory: structuredClone(currentState?.commandHistory ?? {}),
    commandOrder: [...(currentState?.commandOrder ?? [])],
    audit: [
      ...priorAudit,
      {
        event: 'state_backup_restored',
        at: now,
        restoredCandidateCount: validatedCandidates.length,
        monotonicNextCardNumber,
        backupChecksum: envelope.checksumSha256
      }
    ].slice(-200),
    updatedAt: now
  };
  provisionalState.safetyLedger = buildUpdatedSafetyLedger(combinedFloorLedger, provisionalState, {
    preserveLiveUnknownScheduleIds: liveUnknownIds
  });
  provisionalState.nextCardNumber = provisionalState.safetyLedger.monotonicNextCardNumber;
  provisionalState.consumedApprovalHashes = computeWorkingConsumedApprovalHashes(
    provisionalState,
    provisionalState.safetyLedger,
    { includeCurrentWorkingSet: true }
  );

  return {
    ok: true,
    mergedState: provisionalState,
    summary: {
      restoredCandidateCount: validatedCandidates.length,
      monotonicNextCardNumber: provisionalState.nextCardNumber,
      restoredScheduleCount: validatedSchedules.length,
      restoredOutcomeCount: validatedSnapshots.length,
      restoredRuleCount: validatedRules.length
    }
  };
}
