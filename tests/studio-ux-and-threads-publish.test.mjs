import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  THREADS_WEB_INTENT_ENDPOINT,
  buildPublicShowcaseCardUrl,
  buildThreadsPublishActionModel,
  computeOperationalInboxModel,
  normalizePublicShowcaseBaseUrl,
  resolveNextMetricFilter
} from '../apps/web/studio-inbox-helpers.js';
import { createThreadScoutServer } from '../apps/web/server.mjs';
import { evaluateActiveStateGovernance } from '../scripts/check-governance-and-floor.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const COUPANG_DISCLOSURE = '[광고] 이 게시물은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.';

function makeCandidate(id, overrides = {}) {
  return {
    id,
    name: `상품 ${id}`,
    synthetic: false,
    workflowState: 'approved',
    cardNumber: 6,
    cardCode: '#006',
    showcaseProjected: true,
    affiliate: true,
    disclosure: COUPANG_DISCLOSURE,
    destinationUrl: 'https://link.coupang.com/a/example006',
    review: { decision: 'approved', stale: false },
    suppression: { active: false },
    showcaseExpiry: { expired: false, expiringSoon: false, remainingMs: 86400000 },
    exportBundle: {
      singleRootPostCopyText: `${COUPANG_DISCLOSURE}\n슬림 핸디 청소기 실측 요약입니다.\n상세 검증 스펙과 한계 정리는 프로필 쇼케이스 #006 카드에서 확인하세요.`,
      showcaseMarkdown: '# #006'
    },
    schedules: [],
    ...overrides
  };
}

test('TC-14 calibration (negative fail-closed checks): rejects >500-char post, missing offset-0 disclosure, stale/unapproved state, risk_blocked promotion, and unsafe showcase URLs', () => {
  // 1. Unapproved, stale, suppressed, or expired candidates fail closed (`not_clean_approved`)
  assert.equal(buildThreadsPublishActionModel(makeCandidate('c1', { workflowState: 'guardian_pass' })).reasonCode, 'not_clean_approved');
  assert.equal(buildThreadsPublishActionModel(makeCandidate('c2', { review: { decision: 'approved', stale: true } })).reasonCode, 'not_clean_approved');
  assert.equal(buildThreadsPublishActionModel(makeCandidate('c3', { suppression: { active: true } })).reasonCode, 'not_clean_approved');
  assert.equal(buildThreadsPublishActionModel(makeCandidate('c4', { showcaseExpiry: { expired: true } })).reasonCode, 'not_clean_approved');

  // 2. Missing export text or >500 code points fail closed
  assert.equal(buildThreadsPublishActionModel(makeCandidate('c5', { exportBundle: { singleRootPostCopyText: '   ' } })).reasonCode, 'missing_export_post_text');
  const over500 = `${COUPANG_DISCLOSURE}\n${'가'.repeat(501)}`;
  const overRes = buildThreadsPublishActionModel(makeCandidate('c6', { exportBundle: { singleRootPostCopyText: over500 } }));
  assert.equal(overRes.ready, false);
  assert.equal(overRes.reasonCode, 'post_length_exceeded');
  assert.equal(overRes.threadsIntentUrl, null);

  // 3. Monetized post missing verbatim offset-0 `[광고]` statutory disclosure OR having leading whitespace fails closed (`REQ-06`, `B-2`)
  const missingOffsetZero = buildThreadsPublishActionModel(makeCandidate('c7', {
    exportBundle: { singleRootPostCopyText: `도입 문장 먼저 쓰고 뒤에 ${COUPANG_DISCLOSURE}` }
  }));
  assert.equal(missingOffsetZero.ready, false);
  assert.equal(missingOffsetZero.reasonCode, 'disclosure_not_at_offset_zero');
  assert.equal(missingOffsetZero.threadsIntentUrl, null);

  const missingBracketAdPrefix = buildThreadsPublishActionModel(makeCandidate('c7-no-tag', {
    disclosure: '쿠팡 파트너스 활동으로 수수료를 제공받습니다.',
    exportBundle: { singleRootPostCopyText: '쿠팡 파트너스 활동으로 수수료를 제공받습니다.\n본문입니다.' }
  }));
  assert.equal(missingBracketAdPrefix.ready, false);
  assert.equal(missingBracketAdPrefix.reasonCode, 'disclosure_not_at_offset_zero');

  const leadingWhitespacePost = buildThreadsPublishActionModel(makeCandidate('c7-lead-ws', {
    exportBundle: { singleRootPostCopyText: `  \n${COUPANG_DISCLOSURE}\n선행 공백은 오프셋 0 위반입니다.` }
  }));
  assert.equal(leadingWhitespacePost.ready, false);
  assert.equal(leadingWhitespacePost.reasonCode, 'disclosure_not_at_offset_zero');

  // Multiline / whitespace-injected destinationUrl is rejected from affiliateDisclosureLinkText (`R-2`)
  const newlineDest = buildThreadsPublishActionModel(makeCandidate('c7-dest-nl', {
    destinationUrl: 'https://link.coupang.com/a/ok\nhttps://evil.example/inject'
  }));
  assert.equal(newlineDest.ready, true);
  assert.equal(newlineDest.affiliateDisclosureLinkText, null);

  // 4. Unsafe publicShowcaseBaseUrl values (http non-local, credentials, query/bare-?, hash/bare-#, backslash) fail closed to null (`R-1`)
  for (const badBase of [
    'http://storm-credit.github.io/pick-showcase',
    'https://user:pass@storm-credit.github.io/pick-showcase',
    'https://storm-credit.github.io/pick-showcase?leak=1',
    'https://storm-credit.github.io/pick-showcase?',
    'https://storm-credit.github.io/pick-showcase#frag',
    'https://storm-credit.github.io/pick-showcase#',
    'https://storm-credit.github.io\\pick-showcase',
    'javascript:alert(1)'
  ]) {
    assert.equal(normalizePublicShowcaseBaseUrl(badBase), null, `Must reject unsafe showcase base: ${badBase}`);
  }

  // 5. `risk_blocked` or `below_review_floor` overflow items are NEVER promoted into `visiblePrimary` when synthetic clutter is hidden (`AT-28`/`AT-29`)
  const todayWithBlockedOverflow = {
    counters: { observed: 3, recommended: 2, verificationNeeded: 1, approved: 1 },
    candidates: [
      makeCandidate('demo-1', { synthetic: true, workflowState: 'verification_needed' }),
      makeCandidate('real-1', { synthetic: false, workflowState: 'approved' })
    ],
    excluded: [
      makeCandidate('real-blocked', {
        synthetic: false,
        workflowState: 'blocked',
        exclusionReason: { reason: 'risk_blocked', detail: '권리 미확인 차단' }
      })
    ]
  };
  const model = computeOperationalInboxModel(todayWithBlockedOverflow, { showDemoAndRejected: false });
  assert.deepEqual(model.visiblePrimary.map((c) => c.id), ['real-1']);
  assert.deepEqual(model.visibleOverflow.map((c) => c.id), ['real-blocked']);
  assert.equal(model.counters.recommended, 1);
  assert.equal(model.counters.observed, 2);
});

test('TC-14 inbox clutter auto-hide & clickable 4-metric filter parity: hides synthetic+rejected when real items exist, promotes displaced real #003, and preserves demo-only stores', () => {
  // Fresh demo-only store (`hasRealActiveCandidates === false`) -> 100% preserved
  const demoOnlyToday = {
    counters: { observed: 2, recommended: 2, verificationNeeded: 1, approved: 0 },
    candidates: [
      makeCandidate('demo-unresolved', { synthetic: true, workflowState: 'verification_needed' }),
      makeCandidate('demo-ready', { synthetic: true, workflowState: 'guardian_pass' })
    ],
    excluded: []
  };
  const demoModel = computeOperationalInboxModel(demoOnlyToday);
  assert.equal(demoModel.hasRealActiveCandidates, false);
  assert.equal(demoModel.clutterHidden, false);
  assert.equal(demoModel.clutterToggle.visible, false);
  assert.equal(demoModel.listCandidates.length, 2);
  assert.equal(demoModel.counters.observed, 2);

  // Operational DB shape matching owner's 4 real Coupang cards + 2 synthetic demos + 2 rejected rows
  const operationalToday = {
    counters: { observed: 8, recommended: 5, verificationNeeded: 1, approved: 4 },
    candidates: [
      makeCandidate('demo-unresolved-high-score', { synthetic: true, workflowState: 'verification_needed' }),
      makeCandidate('demo-ready-sink-guard', { synthetic: true, workflowState: 'guardian_pass' }),
      makeCandidate('real-006', { cardNumber: 6, cardCode: '#006' }),
      makeCandidate('real-005', { cardNumber: 5, cardCode: '#005' }),
      makeCandidate('real-004', { cardNumber: 4, cardCode: '#004' })
    ],
    excluded: [
      makeCandidate('rej-001', { cardNumber: 1, workflowState: 'rejected', exclusionReason: { reason: 'owner_decision' } }),
      makeCandidate('rej-002', { cardNumber: 2, workflowState: 'rejected', exclusionReason: { reason: 'owner_decision' } }),
      makeCandidate('real-003', { cardNumber: 3, cardCode: '#003', exclusionReason: { reason: 'beyond_first_screen' } }),
      makeCandidate('real-007-overflow', { cardNumber: 7, cardCode: '#007', exclusionReason: { reason: 'beyond_first_screen' } }),
      makeCandidate('real-008-overflow', { cardNumber: 8, cardCode: '#008', exclusionReason: { reason: 'beyond_first_screen' } })
    ]
  };

  // Default (`showDemoAndRejected: false`): 6 real approved items -> 5 in `visiblePrimary`, 1 in `visibleOverflow`, 0 demo/rejected clutter!
  const cleanDefault = computeOperationalInboxModel(operationalToday, { showDemoAndRejected: false, viewMode: 'today', filterValue: 'all' });
  assert.equal(cleanDefault.clutterHidden, true);
  assert.equal(cleanDefault.hiddenClutterCount, 4);
  assert.match(cleanDefault.clutterToggle.labelKo, /예시 2 · 거절 2 숨김/);
  assert.deepEqual(cleanDefault.counters, { observed: 6, recommended: 5, verification: 0, approved: 6 });
  assert.equal(cleanDefault.visiblePrimary.length, 5);
  assert.equal(cleanDefault.overflowCandidates.length, 1);
  assert.equal(cleanDefault.activeMetricFilter, 'all');

  // Clicking `사람 승인 6` (`approved`) displays ALL 6 approved items (including 6th+ overflow item!) in `#candidate-list`
  const nextApproved = resolveNextMetricFilter({ currentViewMode: 'today', currentFilterValue: 'all', clickedMetricFilter: 'approved' });
  assert.deepEqual(nextApproved, { viewMode: 'today', filterValue: 'approved' });
  const approvedView = computeOperationalInboxModel(operationalToday, {
    showDemoAndRejected: false,
    viewMode: nextApproved.viewMode,
    filterValue: nextApproved.filterValue
  });
  assert.equal(approvedView.listCandidates.length, 6);
  assert.equal(approvedView.overflowCandidates.length, 0);
  assert.equal(approvedView.activeMetricFilter, 'approved');

  // Clicking `사람 승인` a second time toggles cleanly back to `all`
  const toggledBack = resolveNextMetricFilter({ currentViewMode: 'today', currentFilterValue: 'approved', clickedMetricFilter: 'approved' });
  assert.deepEqual(toggledBack, { viewMode: 'today', filterValue: 'all' });

  // Clicking `#metric-btn-verification` while on bottom-nav `검증` (`viewMode === 'verification'`) ALSO toggles cleanly back to `all` (`B-1`)
  const toggledFromVerificationTab = resolveNextMetricFilter({
    currentViewMode: 'verification',
    currentFilterValue: 'all',
    clickedMetricFilter: 'verification'
  });
  assert.deepEqual(toggledFromVerificationTab, { viewMode: 'today', filterValue: 'all' });

  // Lane-concentration diversification (`R-3`, `selectFirstScreen` parity): when `laneVariety > 1` (3 `'desk'` + `'family'`), `'desk'` stays capped at 3 and `'family'` is promoted (`4 <= 5` cards)
  const laneDiversifiedToday = {
    counters: { observed: 8, recommended: 5, verificationNeeded: 0, approved: 6 },
    candidates: [
      makeCandidate('demo-1', { synthetic: true, lane: 'practical-novel' }),
      makeCandidate('demo-2', { synthetic: true, lane: 'practical-novel' }),
      makeCandidate('desk-1', { lane: 'desk' }),
      makeCandidate('desk-2', { lane: 'desk' }),
      makeCandidate('desk-3', { lane: 'desk' })
    ],
    excluded: [
      makeCandidate('desk-4', { lane: 'desk', exclusionReason: { reason: 'lane_concentration' } }),
      makeCandidate('fam-1', { lane: 'family', exclusionReason: { reason: 'beyond_first_screen' } }),
      makeCandidate('desk-5', { lane: 'desk', exclusionReason: { reason: 'beyond_first_screen' } })
    ]
  };
  const laneModel = computeOperationalInboxModel(laneDiversifiedToday, { showDemoAndRejected: false });
  assert.deepEqual(laneModel.visiblePrimary.map((c) => c.id), ['desk-1', 'desk-2', 'desk-3', 'fam-1']);
  assert.deepEqual(laneModel.visibleOverflow.map((c) => c.id), ['desk-4', 'desk-5']);

  // Clicking `추천 5` (`recommended`) shows strictly the 5 recommended primary cards
  const recView = computeOperationalInboxModel(operationalToday, {
    showDemoAndRejected: false,
    viewMode: 'today',
    filterValue: 'recommended'
  });
  assert.equal(recView.listCandidates.length, 5);
  assert.equal(recView.overflowCandidates.length, 0);

  // Toggling `showDemoAndRejected: true` reveals all 10 items
  const expanded = computeOperationalInboxModel(operationalToday, { showDemoAndRejected: true });
  assert.equal(expanded.clutterHidden, false);
  assert.equal(expanded.activePool.length, 10);
});

test('TC-14 Threads Web-Intent composer model & verbatim IMPLEMENTATION_STATUS archive governance', async () => {
  const cand = makeCandidate('real-006', {
    schedules: [{ scheduleId: 's-1', status: 'published' }]
  });
  const action = buildThreadsPublishActionModel(cand, {
    publicShowcaseBaseUrl: 'https://storm-credit.github.io/pick-showcase/',
    currentOrigin: 'http://127.0.0.1:4173'
  });
  assert.equal(action.ready, true);
  assert.equal(action.offsetZeroDisclosureVerified, true);
  assert.equal(action.alreadyPublished, true);
  assert.ok(action.threadsIntentUrl.startsWith(`${THREADS_WEB_INTENT_ENDPOINT}?text=`));
  const parsedIntent = new URL(action.threadsIntentUrl);
  assert.equal(parsedIntent.searchParams.get('text'), action.postText);
  assert.equal(action.showcaseCardUrl, 'https://storm-credit.github.io/pick-showcase/showcase/006/');
  assert.equal(action.affiliateDisclosureLinkText, `${COUPANG_DISCLOSURE}\nhttps://link.coupang.com/a/example006`);

  // Fallback showcase card URL when no external base URL is configured
  assert.equal(
    buildPublicShowcaseCardUrl({ cardNumber: 3, publicShowcaseBaseUrl: '', currentOrigin: 'http://127.0.0.1:4173' }),
    'http://127.0.0.1:4173/showcase/003'
  );

  // Verify active state governance (`<= 450` lines & `<= 35 KiB`) and verbatim archive header
  const [activeStateMd, archiveStateMd, html, css, appJs] = await Promise.all([
    readFile(path.join(repoRoot, 'docs/IMPLEMENTATION_STATUS.md'), 'utf8'),
    readFile(path.join(repoRoot, 'docs/archive/IMPLEMENTATION_STATUS_ARCHIVE.md'), 'utf8'),
    readFile(path.join(repoRoot, 'apps/web/index.html'), 'utf8'),
    readFile(path.join(repoRoot, 'apps/web/styles.css'), 'utf8'),
    readFile(path.join(repoRoot, 'apps/web/app.js'), 'utf8')
  ]);
  const stateGov = evaluateActiveStateGovernance({ content: activeStateMd });
  assert.equal(stateGov.ok, true, `Active state exceeded cap: ${stateGov.errors.join(' | ')}`);
  assert.ok(stateGov.byteCount < 30 * 1024, `Expected ample headroom (<30 KiB), got ${stateGov.byteCount}B`);
  assert.match(archiveStateMd, /HISTORICAL ARCHIVE — NOT ACTIVE CANON/);
  assert.match(archiveStateMd, /## Coding Spike 0 — IMPLEMENTED AND VERIFIED/);
  assert.match(archiveStateMd, /## Post-AT-14 maintenance fixes on `main` \(PRs #19–#23\)/);

  // Verify Studio HTML/JS hooks & zero localStorage
  for (const id of [
    'metric-btn-all',
    'metric-btn-recommended',
    'metric-btn-verification',
    'metric-btn-approved',
    'toggle-demo-rejected',
    'threads-publish-stage',
    'threads-post-preview',
    'open-threads-composer',
    'copy-showcase-url',
    'copy-affiliate-link'
  ]) {
    assert.match(html, new RegExp(`id="${id}"`), `index.html missing #${id}`);
  }
  assert.doesNotMatch(appJs, /localStorage|sessionStorage/);
  assert.match(appJs, /openThreadsComposer\.removeAttribute\('href'\)/);
  assert.match(appJs, /copyTextSafe\(publishAction\.postText/);
  assert.match(css, /\.threads-primary-cta-row button[\s\S]*?min-height:\s*44px/);
  assert.match(css, /\.threads-launch-btn\[aria-disabled="true"\][\s\S]*?pointer-events:\s*none/);
});

test('TC-14 HTTP surface isolation: studio-inbox-helpers.js returns 403 on public_showcase and 200 on local_dev/combined while keeping externalPublishingEnabled=false', async (t) => {
  const pubDir = await mkdtemp(path.join(os.tmpdir(), 'ts-slice-r-pub-'));
  const pubServer = createThreadScoutServer({
    repoRoot,
    dataDir: pubDir,
    surfaceMode: 'public_showcase',
    bindHost: '127.0.0.1'
  });
  await new Promise((resolve) => pubServer.listen(0, '127.0.0.1', resolve));
  const pubBase = `http://127.0.0.1:${pubServer.address().port}`;

  const devDir = await mkdtemp(path.join(os.tmpdir(), 'ts-slice-r-dev-'));
  const devServer = createThreadScoutServer({
    repoRoot,
    dataDir: devDir,
    surfaceMode: 'local_dev',
    bindHost: '127.0.0.1',
    publicShowcaseUrl: 'https://storm-credit.github.io/pick-showcase'
  });
  await new Promise((resolve) => devServer.listen(0, '127.0.0.1', resolve));
  const devBase = `http://127.0.0.1:${devServer.address().port}`;

  const combDir = await mkdtemp(path.join(os.tmpdir(), 'ts-slice-r-comb-'));
  const combToken = 'slice-r-combined-operator-token-123456';
  const combServer = createThreadScoutServer({
    repoRoot,
    dataDir: combDir,
    surfaceMode: 'combined',
    bindHost: '127.0.0.1',
    operatorToken: combToken,
    publicShowcaseUrl: 'https://storm-credit.github.io/pick-showcase?'
  });
  await new Promise((resolve) => combServer.listen(0, '127.0.0.1', resolve));
  const combBase = `http://127.0.0.1:${combServer.address().port}`;

  t.after(async () => {
    await new Promise((resolve) => pubServer.close(resolve));
    await new Promise((resolve) => devServer.close(resolve));
    await new Promise((resolve) => combServer.close(resolve));
    await rm(pubDir, { recursive: true, force: true });
    await rm(devDir, { recursive: true, force: true });
    await rm(combDir, { recursive: true, force: true });
  });

  const pubHelperRes = await fetch(`${pubBase}/apps/web/studio-inbox-helpers.js`);
  assert.equal(pubHelperRes.status, 403, 'Operator helper module must be blocked (403) on public_showcase');

  const devHelperRes = await fetch(`${devBase}/apps/web/studio-inbox-helpers.js`);
  assert.equal(devHelperRes.status, 200);
  assert.match(devHelperRes.headers.get('content-type') ?? '', /javascript/);

  const combHelperRes = await fetch(`${combBase}/apps/web/studio-inbox-helpers.js`, {
    headers: { authorization: `Bearer ${combToken}` }
  });
  assert.equal(combHelperRes.status, 200, 'Combined operator surface must serve studio-inbox-helpers.js');
  const combTodayRes = await fetch(`${combBase}/api/today`, {
    headers: { authorization: `Bearer ${combToken}` }
  });
  assert.equal(combTodayRes.status, 200);
  const combTodayJson = await combTodayRes.json();
  assert.equal(combTodayJson.publicShowcaseBaseUrl, null, 'Bare trailing ? in publicShowcaseUrl must fail closed to null');

  const todayRes = await fetch(`${devBase}/api/today`);
  assert.equal(todayRes.status, 200);
  const todayJson = await todayRes.json();
  assert.equal(todayJson.externalPublishingEnabled, false);
  assert.equal(todayJson.publicShowcaseBaseUrl, 'https://storm-credit.github.io/pick-showcase');
});
