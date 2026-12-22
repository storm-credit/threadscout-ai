// Pure, zero-dependency Operator Studio inbox filtering, demo/rejected clutter isolation,
// metric-button toggle logic, and fail-closed Threads Web-Intent composer helpers (`Slice R`).
// Kept strictly on `OPERATOR_STATIC_ALLOWLIST` (`403` on `public_showcase`).

export const STUDIO_FILTER_VALUES = Object.freeze([
  'all',
  'recommended',
  'verification',
  'content',
  'review',
  'approved'
]);

export const METRIC_FILTER_KEYS = Object.freeze([
  'all',
  'recommended',
  'verification',
  'approved'
]);

const VERIFICATION_STATES = new Set([
  'duplicate_review',
  'verification_needed',
  'evidence_partial',
  'stale',
  'blocked'
]);

const CONTENT_STATES = new Set([
  'evidence_ready',
  'strategy_ready',
  'draft_ready'
]);

const REVIEW_STATES = new Set([
  'guardian_revise',
  'guardian_pass',
  'approved'
]);

const PROMOTABLE_OVERFLOW_REASONS = new Set([
  'beyond_first_screen',
  'lane_concentration',
  'lane_cap'
]);

export const PRIMARY_INBOX_CAP = 5;
export const LANE_CONCENTRATION_CAP = 3;
export const THREADS_MAX_CODE_POINTS = 500;
export const THREADS_WEB_INTENT_ENDPOINT = 'https://www.threads.net/intent/post';

export function normalizeStudioFilterValue(rawValue) {
  const value = String(rawValue ?? '').trim();
  return STUDIO_FILTER_VALUES.includes(value) ? value : 'all';
}

export function isVerificationStage(candidate) {
  return VERIFICATION_STATES.has(String(candidate?.workflowState ?? ''));
}

export function isDemoOrRejectedCandidate(candidate) {
  return Boolean(candidate?.synthetic) || candidate?.workflowState === 'rejected';
}

export function matchesStudioView(candidate, viewMode = 'today') {
  const state = String(candidate?.workflowState ?? '');
  if (viewMode === 'verification') return VERIFICATION_STATES.has(state);
  if (viewMode === 'drafts') return CONTENT_STATES.has(state) || REVIEW_STATES.has(state);
  return true;
}

export function matchesStudioFilter(candidate, filterValue = 'all', primaryIdSet = null) {
  const normalized = normalizeStudioFilterValue(filterValue);
  const state = String(candidate?.workflowState ?? '');
  if (normalized === 'recommended') {
    return primaryIdSet instanceof Set ? primaryIdSet.has(candidate?.id) : true;
  }
  if (normalized === 'verification') return VERIFICATION_STATES.has(state);
  if (normalized === 'content') return CONTENT_STATES.has(state);
  if (normalized === 'review') return REVIEW_STATES.has(state);
  if (normalized === 'approved') return state === 'approved';
  return true;
}

export function resolveNextMetricFilter({
  currentViewMode = 'today',
  currentFilterValue = 'all',
  clickedMetricFilter = 'all'
} = {}) {
  const target = METRIC_FILTER_KEYS.includes(clickedMetricFilter) ? clickedMetricFilter : 'all';
  const normalizedCurrent = normalizeStudioFilterValue(currentFilterValue);
  if (target === 'all') {
    return { viewMode: 'today', filterValue: 'all' };
  }
  const alreadyActive =
    (currentViewMode === 'today' && normalizedCurrent === target)
    || (currentViewMode === 'verification' && target === 'verification');
  if (alreadyActive) {
    return { viewMode: 'today', filterValue: 'all' };
  }
  return { viewMode: 'today', filterValue: target };
}

/**
 * Compute operational inbox lists, synchronized top metric counters, active metric button state,
 * and demo/rejected clutter toggle state without mutating server `today`.
 *
 * When >= 1 active non-synthetic candidate exists (`!c.synthetic && c.workflowState !== 'rejected'`),
 * synthetic demo fixtures and rejected rows are hidden by default (`showDemoAndRejected = false`)
 * while displacing-only overflow items (`beyond_first_screen` / `lane_concentration`) fill vacant
 * slots up to `PRIMARY_INBOX_CAP = 5` (never promoting `risk_blocked` or `below_review_floor` items).
 * On fresh/test stores with 0 real active items, all synthetic demo fixtures remain visible as-is.
 */
export function computeOperationalInboxModel(today, {
  showDemoAndRejected = false,
  viewMode = 'today',
  filterValue = 'all'
} = {}) {
  const normalizedFilter = normalizeStudioFilterValue(filterValue);
  if (!today || typeof today !== 'object') {
    return Object.freeze({
      hasRealActiveCandidates: false,
      clutterHidden: false,
      hiddenClutterCount: 0,
      clutterToggle: Object.freeze({ visible: false, expanded: false, hiddenCount: 0, labelKo: '' }),
      counters: Object.freeze({ observed: 0, recommended: 0, verification: 0, approved: 0 }),
      activeMetricFilter: normalizedFilter === 'all' ? 'all' : null,
      visiblePrimary: Object.freeze([]),
      visibleOverflow: Object.freeze([]),
      activePool: Object.freeze([]),
      listCandidates: Object.freeze([]),
      overflowCandidates: Object.freeze([]),
      suppressedCandidates: Object.freeze([])
    });
  }

  const rawPrimary = Array.isArray(today.candidates) ? today.candidates : [];
  const rawExcluded = Array.isArray(today.excluded) ? today.excluded : [];
  const suppressedCandidates = rawExcluded.filter((c) => c?.suppression?.active === true);
  const rawOverflow = rawExcluded.filter((c) => c?.suppression?.active !== true);
  const allNonSuppressed = [...rawPrimary, ...rawOverflow];

  const hasRealActiveCandidates = allNonSuppressed.some(
    (c) => !c?.synthetic && c?.workflowState !== 'rejected'
  );
  const demoOrRejectedItems = allNonSuppressed.filter(isDemoOrRejectedCandidate);
  const hiddenClutterCount = demoOrRejectedItems.length;
  const canToggleClutter = hasRealActiveCandidates && hiddenClutterCount > 0;
  const clutterHidden = canToggleClutter && !showDemoAndRejected;

  let visiblePrimary;
  let visibleOverflow;

  if (!clutterHidden) {
    visiblePrimary = [...rawPrimary];
    visibleOverflow = [...rawOverflow];
  } else {
    const keptPrimary = rawPrimary.filter((c) => !isDemoOrRejectedCandidate(c));
    const keptOverflow = rawOverflow.filter((c) => !isDemoOrRejectedCandidate(c));
    visiblePrimary = [...keptPrimary];
    const laneCounts = new Map();
    for (const item of visiblePrimary) {
      const lane = String(item?.lane ?? 'unknown');
      laneCounts.set(lane, (laneCounts.get(lane) ?? 0) + 1);
    }

    const promotable = keptOverflow.filter((item) =>
      PROMOTABLE_OVERFLOW_REASONS.has(String(item?.exclusionReason?.reason ?? ''))
    );
    const viablePool = [...keptPrimary, ...promotable];
    const laneVariety = new Set(viablePool.map((item) => String(item?.lane ?? 'unknown'))).size;
    const enforceLaneCaps = laneVariety > 1;
    const promotedIds = new Set();

    // Exact `selectFirstScreen` parity (`packages/core/src/candidate-ranking.mjs` L169–222):
    // when multiple lanes exist in the viable real pool, cap `curiosity-only` at 1 and other lanes at 3;
    // on a single-lane day (`laneVariety <= 1`), fill up to `PRIMARY_INBOX_CAP = 5`.
    for (const item of promotable) {
      if (visiblePrimary.length >= PRIMARY_INBOX_CAP) break;
      const lane = String(item?.lane ?? 'unknown');
      const laneCount = laneCounts.get(lane) ?? 0;
      if (enforceLaneCaps && lane === 'curiosity-only' && laneCount >= 1) continue;
      if (enforceLaneCaps && laneCount >= LANE_CONCENTRATION_CAP) continue;
      visiblePrimary.push(item);
      promotedIds.add(item.id);
      laneCounts.set(lane, laneCount + 1);
    }

    visibleOverflow = keptOverflow.filter((item) => !promotedIds.has(item.id));
  }

  const activePool = [...visiblePrimary, ...visibleOverflow];
  const primaryIdSet = new Set(visiblePrimary.map((c) => c.id));

  const counters = Object.freeze({
    observed: activePool.length,
    recommended: visiblePrimary.length,
    verification: activePool.filter(isVerificationStage).length,
    approved: activePool.filter((c) => c?.workflowState === 'approved').length
  });

  const isUnfilteredToday = viewMode === 'today' && normalizedFilter === 'all';
  const isRecommendedOnlyToday = viewMode === 'today' && normalizedFilter === 'recommended';

  const baseListPool = (isUnfilteredToday || isRecommendedOnlyToday)
    ? visiblePrimary
    : activePool;

  const listCandidates = baseListPool
    .filter((c) => matchesStudioView(c, viewMode))
    .filter((c) => matchesStudioFilter(c, normalizedFilter, primaryIdSet));

  const overflowCandidates = isUnfilteredToday ? visibleOverflow : [];

  let activeMetricFilter = null;
  if (viewMode === 'verification') {
    activeMetricFilter = 'verification';
  } else if (viewMode === 'today' && METRIC_FILTER_KEYS.includes(normalizedFilter)) {
    activeMetricFilter = normalizedFilter;
  }

  const demoCount = demoOrRejectedItems.filter((c) => Boolean(c?.synthetic)).length;
  const rejectedCount = demoOrRejectedItems.length - demoCount;
  const breakdownParts = [];
  if (demoCount > 0) breakdownParts.push(`예시 ${demoCount}`);
  if (rejectedCount > 0) breakdownParts.push(`거절 ${rejectedCount}`);
  const breakdownText = breakdownParts.join(' · ') || `${hiddenClutterCount}건`;

  const clutterToggle = Object.freeze({
    visible: canToggleClutter,
    expanded: Boolean(canToggleClutter && showDemoAndRejected),
    hiddenCount: hiddenClutterCount,
    labelKo: !canToggleClutter
      ? ''
      : showDemoAndRejected
        ? `${breakdownText} 다시 숨기기`
        : `${breakdownText} 숨김 (펴기)`
  });

  return Object.freeze({
    hasRealActiveCandidates,
    clutterHidden,
    hiddenClutterCount,
    clutterToggle,
    counters,
    activeMetricFilter,
    visiblePrimary: Object.freeze(visiblePrimary),
    visibleOverflow: Object.freeze(visibleOverflow),
    activePool: Object.freeze(activePool),
    listCandidates: Object.freeze(listCandidates),
    overflowCandidates: Object.freeze(overflowCandidates),
    suppressedCandidates: Object.freeze(suppressedCandidates)
  });
}

/**
 * Validate and normalize an optional `https://` public showcase base URL (root or subpath, e.g.
 * `https://storm-credit.github.io/pick-showcase`), rejecting credentials, queries, hashes, or non-https.
 */
export function normalizePublicShowcaseBaseUrl(rawUrl, { allowLocalHttp = false } = {}) {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return null;
  if (trimmed.includes('\\') || trimmed.includes('@') || trimmed.includes('?') || trimmed.includes('#') || /\s/.test(trimmed)) {
    return null;
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.username !== '' || parsed.password !== '' || parsed.search !== '' || parsed.hash !== '') {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  const isLocalHttp = allowLocalHttp
    && parsed.protocol === 'http:'
    && (host === '127.0.0.1' || host === 'localhost');
  if (parsed.protocol !== 'https:' && !isLocalHttp) {
    return null;
  }
  let cleanPath = parsed.pathname.replace(/\/+$/, '');
  if (cleanPath.endsWith('/showcase')) {
    cleanPath = cleanPath.slice(0, -'/showcase'.length);
  }
  return `${parsed.origin}${cleanPath}`;
}

export function buildPublicShowcaseCardUrl({
  cardNumber,
  publicShowcaseBaseUrl = '',
  currentOrigin = ''
} = {}) {
  const numeric = Number(String(cardNumber ?? '').replace(/^#/, ''));
  if (!Number.isInteger(numeric) || numeric <= 0) return null;
  const padded = String(numeric).padStart(3, '0');
  const validPublicBase = normalizePublicShowcaseBaseUrl(publicShowcaseBaseUrl);
  if (validPublicBase) {
    return `${validPublicBase}/showcase/${padded}/`;
  }
  const validLocalBase = normalizePublicShowcaseBaseUrl(currentOrigin, { allowLocalHttp: true });
  if (validLocalBase) {
    return `${validLocalBase}/showcase/${padded}`;
  }
  return `/showcase/${padded}`;
}

/**
 * Fail-closed builder for the Step 3 1-click Threads Web-Intent composer stage.
 * Enforces:
 * 1. Non-stale, non-suppressed, non-expired `approved` candidate state,
 * 2. Non-empty `<= 500` code-point `singleRootPostCopyText`,
 * 3. Verbatim code-point offset-`0` statutory `[광고]` disclosure when `affiliate === true` (`REQ-06`),
 * 4. Official `https://www.threads.net/intent/post?text=...` URL (zero server live API / zero `reply_to_id`).
 */
export function buildThreadsPublishActionModel(candidate, {
  publicShowcaseBaseUrl = '',
  currentOrigin = ''
} = {}) {
  const cleanApproved =
    candidate?.workflowState === 'approved'
    && candidate?.review?.stale !== true
    && candidate?.suppression?.active !== true
    && candidate?.showcaseExpiry?.expired !== true;

  if (!cleanApproved) {
    return Object.freeze({
      ready: false,
      reasonCode: 'not_clean_approved',
      postText: '',
      codePointLength: 0,
      maxCodePoints: THREADS_MAX_CODE_POINTS,
      threadsIntentUrl: null,
      showcaseCardUrl: null,
      affiliateDisclosureLinkText: null,
      offsetZeroDisclosureVerified: false,
      alreadyPublished: false
    });
  }

  const rawPostText = String(candidate?.exportBundle?.singleRootPostCopyText ?? '');
  if (!rawPostText.trim()) {
    return Object.freeze({
      ready: false,
      reasonCode: 'missing_export_post_text',
      postText: '',
      codePointLength: 0,
      maxCodePoints: THREADS_MAX_CODE_POINTS,
      threadsIntentUrl: null,
      showcaseCardUrl: null,
      affiliateDisclosureLinkText: null,
      offsetZeroDisclosureVerified: false,
      alreadyPublished: false
    });
  }

  // Trim trailing whitespace only so leading whitespace cannot mask an offset > 0 disclosure or > 500-char prefix
  const postText = rawPostText.trimEnd();
  const codePointLength = [...postText].length;
  if (codePointLength > THREADS_MAX_CODE_POINTS) {
    return Object.freeze({
      ready: false,
      reasonCode: 'post_length_exceeded',
      postText: '',
      codePointLength,
      maxCodePoints: THREADS_MAX_CODE_POINTS,
      threadsIntentUrl: null,
      showcaseCardUrl: null,
      affiliateDisclosureLinkText: null,
      offsetZeroDisclosureVerified: false,
      alreadyPublished: false
    });
  }

  const isMonetized = Boolean(candidate?.affiliate);
  const requiredDisclosure = String(candidate?.disclosure ?? '').trim();
  const hasStatutoryPrefix = /^\[광고\]/u.test(requiredDisclosure);
  const offsetZeroDisclosureVerified = !isMonetized
    || (Boolean(requiredDisclosure) && hasStatutoryPrefix && postText.startsWith(requiredDisclosure));

  if (!offsetZeroDisclosureVerified) {
    return Object.freeze({
      ready: false,
      reasonCode: 'disclosure_not_at_offset_zero',
      postText: '',
      codePointLength,
      maxCodePoints: THREADS_MAX_CODE_POINTS,
      threadsIntentUrl: null,
      showcaseCardUrl: null,
      affiliateDisclosureLinkText: null,
      offsetZeroDisclosureVerified: false,
      alreadyPublished: false
    });
  }

  const threadsIntentUrl = `${THREADS_WEB_INTENT_ENDPOINT}?text=${encodeURIComponent(postText)}`;
  const showcaseCardUrl = candidate?.showcaseProjected && candidate?.cardNumber != null
    ? buildPublicShowcaseCardUrl({
        cardNumber: candidate.cardNumber,
        publicShowcaseBaseUrl,
        currentOrigin
      })
    : null;

  const destinationUrl = String(candidate?.destinationUrl ?? '').trim();
  let hasValidHttpsDestination = false;
  if (destinationUrl && !/\s/.test(destinationUrl) && !destinationUrl.includes('\\') && !destinationUrl.includes('@')) {
    try {
      const parsedDest = new URL(destinationUrl);
      hasValidHttpsDestination = parsedDest.protocol === 'https:';
    } catch {
      hasValidHttpsDestination = false;
    }
  }
  const affiliateDisclosureLinkText = (isMonetized && requiredDisclosure && hasStatutoryPrefix && hasValidHttpsDestination)
    ? `${requiredDisclosure}\n${destinationUrl}`
    : null;

  const alreadyPublished = Array.isArray(candidate?.schedules)
    && candidate.schedules.some((s) => s?.status === 'published');

  return Object.freeze({
    ready: true,
    reasonCode: 'ok',
    postText,
    codePointLength,
    maxCodePoints: THREADS_MAX_CODE_POINTS,
    threadsIntentUrl,
    showcaseCardUrl,
    affiliateDisclosureLinkText,
    offsetZeroDisclosureVerified,
    alreadyPublished
  });
}
