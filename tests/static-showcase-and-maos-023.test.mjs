import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { assertPublicReadModelSafe } from '../apps/web/application-state.mjs';
import { SURFACE_MODES } from '../apps/web/operator-auth.mjs';
import { createThreadScoutServer } from '../apps/web/server.mjs';
import { PUBLIC_SHOWCASE_ALLOWED_KEYS } from '../packages/core/src/public-showcase-projector.mjs';
import {
  STATIC_SHOWCASE_FORMAT,
  buildStaticShowcaseFiles,
  decodeZipArchiveEntries,
  encodeDeterministicZipArchive,
  isLoopbackHostname,
  normalizeStaticShowcaseBaseUrl
} from '../packages/core/src/static-showcase-exporter.mjs';
import { isNodeSqliteAvailable } from '../packages/database/src/sqlite-store.mjs';
import {
  evaluateActiveStateGovernance,
  evaluateFloorGuard,
  evaluateRootPayloadGovernance
} from '../scripts/check-governance-and-floor.mjs';
import {
  assertSafeExportOutputDir,
  assertSafeExportZipPath,
  assertSafeToReplaceExistingDir,
  exportStaticShowcaseFromStore
} from '../scripts/export-static-showcase.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEST_OPERATOR_TOKEN = ['ts-op-slicek', 'unit-token', '20261206'].join('-');
const TEST_SESSION_SECRET = ['ts-sess-slicek', 'signing-val', '20261206'].join('-');

async function importClientShowcaseModule() {
  const cardVisualsPath = path.join(repoRoot, 'apps/web/card-visuals.js');
  const cardVisualsSrc = await readFile(cardVisualsPath, 'utf8');
  const cardVisualsDataUrl = `data:text/javascript;base64,${Buffer.from(cardVisualsSrc, 'utf8').toString('base64')}`;

  const showcaseJsPath = path.join(repoRoot, 'apps/web/showcase.js');
  const rawShowcaseJs = await readFile(showcaseJsPath, 'utf8');
  const rewritten = rawShowcaseJs.replace(
    `from './card-visuals.js'`,
    () => `from '${cardVisualsDataUrl}'`
  );
  const showcaseDataUrl = `data:text/javascript;base64,${Buffer.from(rewritten, 'utf8').toString('base64')}`;
  return import(showcaseDataUrl);
}

function rawHttpGet(port, reqPath, headers = {}, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { hostname: '127.0.0.1', port, path: reqPath, method, headers },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      }
    );
    req.on('error', reject);
    req.end();
  });
}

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
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      'x-threadscout-csrf': '1',
      ...extraHeaders
    },
    body: JSON.stringify({ requestId, command, candidateId, expectedRevision, payload })
  });
  const body = await res.json();
  return { status: res.status, body };
}

test('Calibrated MAOS 0.2.3 governance guards fail on >16KiB root, >900B blank-line indented item, >450L/>35KiB state, and tracked derived dirs/.zip files', async () => {
  const realClaudeMd = await readFile(path.join(repoRoot, 'CLAUDE.md'), 'utf8');

  // 1. Live `CLAUDE.md` passes `<= 200L`, `<= 16,384B`, and `<= 900B` per top-level item
  const cleanRoot = evaluateRootPayloadGovernance({
    rootFiles: [{ name: 'CLAUDE.md', content: realClaudeMd }]
  });
  assert.equal(cleanRoot.ok, true, cleanRoot.errors.join('; '));
  assert.ok(cleanRoot.totalBytes <= 16 * 1024);
  assert.ok(cleanRoot.maxItemBytes <= 900);

  // 2. Single top-level bullet > 900B — INCLUDING blank-line-separated indented sub-bullets (`BF-4` #2) — MUST fail closed!
  const blankLineIndentedBullet = `${realClaudeMd}\n\n- Top-level rule header:\n\n  - Sub-clause one ${'가나다라마바사 '.repeat(22)}\n\n  - Sub-clause two ${'아자차카타파하 '.repeat(22)}\n`;
  const badIndentedCheck = evaluateRootPayloadGovernance({
    rootFiles: [{ name: 'CLAUDE.md', content: blankLineIndentedBullet }]
  });
  assert.equal(badIndentedCheck.ok, false);
  assert.ok(badIndentedCheck.errors.some((e) => e.includes('exceeds 900 UTF-8 bytes')));

  // 3. Root payload > 16,384B fails without canon `D*` waiver AND fails on ad-hoc non-canon string (`UT-04`), passing only with dated canon `D*` reference
  const paddedBullets = Array.from({ length: 12 }, (_, i) => `- Compact extra rule ${i}: ${'x'.repeat(180)}`).join('\n\n');
  const over16Kib = `${realClaudeMd}\n\n${paddedBullets}\n`;
  assert.equal(evaluateRootPayloadGovernance({ rootFiles: [{ name: 'CLAUDE.md', content: over16Kib }] }).ok, false);
  assert.equal(evaluateRootPayloadGovernance({ rootFiles: [{ name: 'CLAUDE.md', content: over16Kib }], allowCeilingReason: 'needed' }).ok, false);
  assert.equal(
    evaluateRootPayloadGovernance({
      rootFiles: [{ name: 'CLAUDE.md', content: over16Kib }],
      allowCeilingReason: 'Approved in D-99 (docs/DECISION_LOG.md)'
    }).ok,
    true
  );

  // 4. Active state file (`IMPLEMENTATION_STATUS.md`) > 450 lines or > 35 KiB fails closed
  const over450State = Array.from({ length: 455 }, (_, i) => `Line ${i}`).join('\n');
  assert.equal(evaluateActiveStateGovernance({ content: over450State }).ok, false);
  const over35KibState = '가'.repeat(13000);
  assert.equal(evaluateActiveStateGovernance({ content: over35KibState }).ok, false);

  // 5. Derived export directories AND `.zip` archives (`BF-4` #1) blocked in `Floor Guard`
  const badDerived = evaluateFloorGuard({
    diffStatus: 'MEASURED',
    trackedPaths: [
      'README.md',
      'dist-showcase/index.html',
      'dist-showcase-2026/index.html',
      'dist/showcase/index.html',
      'dist-showcase.zip',
      'threadscout-showcase-2026-12-06.zip',
      'graphify-out/graph.json'
    ]
  });
  assert.equal(badDerived.ok, false);
  assert.equal(badDerived.errors.length, 6);
});

test('Calibrated static-showcase-exporter, PKZIP, CLI path confinement, and executable showcase.js static client runtime (BF-1..3, NBR-1..3)', async () => {
  // 1. URL normalizer & exact `7f[0-9a-f]{2}` IPv4-mapped IPv6 loopback (`BF-2` & `NBR-3`)
  assert.equal(isLoopbackHostname('[::ffff:7f00:1]'), true);
  assert.equal(isLoopbackHostname('[::ffff:7f:1]'), false, '0.127.0.1 must NOT be classified as loopback');
  assert.equal(isLoopbackHostname('[::ffff:7fa:1]'), false, '7.250.0.1 must NOT be classified as loopback');
  assert.equal(normalizeStaticShowcaseBaseUrl('http://[::ffff:0.127.0.1]').ok, false);
  assert.equal(normalizeStaticShowcaseBaseUrl('http://[::ffff:7.250.0.1]').ok, false);
  assert.equal(normalizeStaticShowcaseBaseUrl('http://[::ffff:127.0.0.1]:4178').ok, true);

  // 1-segment `*.github.io/showcase` repo name preserved (`basePath: '/showcase'`), while 2-segment `/showcase/showcase` strips route suffix!
  const ghRepoNamedShowcase = normalizeStaticShowcaseBaseUrl('https://owner.github.io/showcase');
  assert.equal(ghRepoNamedShowcase.ok, true);
  assert.equal(ghRepoNamedShowcase.basePath, '/showcase');
  assert.equal(ghRepoNamedShowcase.showcaseUrl, 'https://owner.github.io/showcase/showcase');

  const ghRepoShowcaseWithRoute = normalizeStaticShowcaseBaseUrl('https://owner.github.io/showcase/showcase/');
  assert.equal(ghRepoShowcaseWithRoute.ok, true);
  assert.equal(ghRepoShowcaseWithRoute.basePath, '/showcase');
  assert.equal(ghRepoShowcaseWithRoute.showcaseUrl, 'https://owner.github.io/showcase/showcase');

  const normSub = normalizeStaticShowcaseBaseUrl('https://owner.github.io/threadscout-cards/showcase');
  assert.equal(normSub.ok, true);
  assert.equal(normSub.basePath, '/threadscout-cards');

  assert.equal(normalizeStaticShowcaseBaseUrl('http://example.com').ok, false);
  assert.equal(normalizeStaticShowcaseBaseUrl('https://user:pass@example.com').ok, false);
  assert.equal(normalizeStaticShowcaseBaseUrl('https://example.com/showcase?foo=1').ok, false);
  assert.equal(normalizeStaticShowcaseBaseUrl('https://example.com/../secret').ok, false);
  assert.equal(normalizeStaticShowcaseBaseUrl('https://example.com/a%2fb').ok, false);

  // 2. PKZIP encoder/decoder deterministic roundtrip + zip-slip, header, payload, and trailing-byte EOCD guards (`NBR-2`)
  assert.throws(() => encodeDeterministicZipArchive([{ path: '../evil.txt', content: Buffer.from('no') }]), /Unsafe/);
  assert.throws(() => encodeDeterministicZipArchive([{ path: '/abs.txt', content: Buffer.from('no') }]), /Unsafe/);
  assert.throws(() => encodeDeterministicZipArchive([{ path: 'a\\b.txt', content: Buffer.from('no') }]), /Unsafe/);

  const sampleFiles = [
    { path: '.nojekyll', content: Buffer.alloc(0), compressible: false },
    { path: 'showcase/index.html', content: Buffer.from('<html>한글 압축 테스트 '.repeat(20), 'utf8'), compressible: true },
    { path: 'api/showcase-og.png', content: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), compressible: false }
  ];
  const zip1 = encodeDeterministicZipArchive(sampleFiles, { mtimeIso: '2026-12-06T12:00:00.000Z' });
  const zip2 = encodeDeterministicZipArchive(sampleFiles, { mtimeIso: '2026-12-06T12:00:00.000Z' });
  assert.deepEqual(zip1, zip2);

  const decoded = decodeZipArchiveEntries(zip1);
  assert.equal(decoded.size, 3);

  const corruptedHeaderZip = Buffer.from(zip1);
  corruptedHeaderZip[60] ^= 0xff;
  assert.throws(() => decodeZipArchiveEntries(corruptedHeaderZip));

  const corruptedPayloadZip = Buffer.from(zip1);
  corruptedPayloadZip[95] ^= 0xff;
  assert.throws(() => decodeZipArchiveEntries(corruptedPayloadZip));

  const trailingGarbageZip = Buffer.concat([zip1, Buffer.from('EXTRA')]);
  assert.throws(() => decodeZipArchiveEntries(trailingGarbageZip), /bounds/);

  // 3. Direct executable tests of `apps/web/showcase.js` static mode (`BF-3`)!
  const clientShowcase = await importClientShowcaseModule();
  const validCard = {
    cardNumber: '#001',
    canonicalProductName: '무아스 MWG-50P 아이보리 50cm',
    matchBadge: 'exact',
    verifiedPros: ['타공 없이 상판 흡착 고정', '접이식 보관'],
    verifiedLimitation: '상판 앞턱 3.5cm 미만 불가',
    disclosureText: '[광고] 네이버 쇼핑커넥트 수수료 제공',
    verifiedDestinationUrl: 'https://brand.naver.com/mooas/products/101?nt_source=shoppingconnect',
    publishableMediaUrl: null,
    verifiedAt: '2026-12-06T00:00:00.000Z'
  };
  assert.equal(clientShowcase.isValidClosedShowcaseCardClient(validCard), true);
  assert.equal(clientShowcase.isValidClosedShowcaseCardClient({ ...validCard, canonicalProductName: {} }), false);
  assert.equal(clientShowcase.isValidClosedShowcaseCardClient({ ...validCard, cardNumber: ['#001'] }), false);
  assert.equal(clientShowcase.isValidClosedShowcaseCardClient({ ...validCard, verifiedPros: [{}] }), false);
  assert.equal(clientShowcase.isValidClosedShowcaseCardClient({ ...validCard, verifiedLimitation: true }), false);
  assert.equal(clientShowcase.isValidClosedShowcaseCardClient({ ...validCard, verifiedDestinationUrl: '   ', disclosureText: '   ' }), false);
  assert.equal(clientShowcase.isValidClosedShowcaseCardClient({ ...validCard, verifiedDestinationUrl: '', disclosureText: '' }), false);
  assert.equal(clientShowcase.isValidClosedShowcaseCardClient({ ...validCard, disclosureText: ' [광고] 선행공백 금지' }), false);
  assert.equal(clientShowcase.isValidClosedShowcaseCardClient({ ...validCard, publishableMediaUrl: 123 }), false);

  const staticManifest = {
    format: STATIC_SHOWCASE_FORMAT,
    killSwitchActive: false,
    entries: [
      { expiresAt: '2026-12-13T00:00:00.000Z', card: validCard },
      {
        expiresAt: '2026-12-06T11:59:59.000Z',
        card: { ...validCard, cardNumber: '#002', canonicalProductName: '만료 카드', disclosureText: null, verifiedDestinationUrl: null }
      }
    ]
  };
  const atNoon = Date.parse('2026-12-06T12:00:00.000Z');
  const activeSelected = clientShowcase.selectActiveStaticShowcaseCards(staticManifest, atNoon);
  assert.equal(activeSelected.ok, true);
  assert.equal(activeSelected.cards.length, 1, 'Expired #002 entry must be withdrawn automatically when nowMs >= expiresAt');
  assert.equal(activeSelected.cards[0].cardNumber, '#001');

  // Duplicate `cardNumber` in manifest fails closed
  const dupManifest = {
    format: STATIC_SHOWCASE_FORMAT,
    killSwitchActive: false,
    entries: [
      { expiresAt: '2026-12-13T00:00:00.000Z', card: validCard },
      { expiresAt: '2026-12-13T00:00:00.000Z', card: validCard }
    ]
  };
  assert.equal(clientShowcase.selectActiveStaticShowcaseCards(dupManifest, atNoon).ok, false);

  assert.equal(clientShowcase.filterCardsClientSide(activeSelected.cards, '#001').length, 1);
  assert.equal(clientShowcase.filterCardsClientSide(activeSelected.cards, '1').length, 1);
  assert.equal(clientShowcase.filterCardsClientSide(activeSelected.cards, '흡착').length, 1);
  assert.equal(clientShowcase.filterCardsClientSide(activeSelected.cards, '없는단어').length, 0);

  assert.equal(
    clientShowcase.normalizeShowcasePathname('/my-cards/showcase/001/index.html', { isStaticShowcase: true, staticBasePath: '/my-cards' }),
    '/showcase/001'
  );
  assert.equal(
    clientShowcase.resolveDestinationReferrerPolicyForLocation({ protocol: 'https:', hostname: '[::ffff:7fa:1]' }),
    'origin'
  );
  assert.equal(
    clientShowcase.resolveDestinationReferrerPolicyForLocation({ protocol: 'https:', hostname: '[::ffff:7f00:1]' }),
    'no-referrer'
  );

  // 4. `BF-1` CLI path confinement: blocks `..`, `DOCS`, `Apps`, `.GIT`, `Dockerfile`, `.gitignore`, `CLAUDE.MD`, and non-empty unmarked folders!
  assert.throws(() => assertSafeExportOutputDir(repoRoot, '.'), /Refusing/);
  assert.throws(() => assertSafeExportOutputDir(repoRoot, '..'), /Refusing/);
  assert.throws(() => assertSafeExportOutputDir(repoRoot, '../..'), /Refusing/);
  assert.throws(() => assertSafeExportOutputDir(repoRoot, 'DOCS'), /Refusing/);
  assert.throws(() => assertSafeExportOutputDir(repoRoot, 'Apps'), /Refusing/);
  assert.throws(() => assertSafeExportOutputDir(repoRoot, '.GIT'), /Refusing/);
  assert.throws(() => assertSafeExportOutputDir(repoRoot, 'Dockerfile'), /Refusing/);
  assert.throws(() => assertSafeExportOutputDir(repoRoot, '.gitignore'), /Refusing/);
  assert.throws(() => assertSafeExportOutputDir(repoRoot, 'static'), /Refusing/);
  assert.throws(() => assertSafeExportZipPath(repoRoot, 'CLAUDE.MD'), /zip/i);
  assert.throws(() => assertSafeExportZipPath(repoRoot, 'docs/evil.zip'), /Refusing/);
  assert.ok(assertSafeExportOutputDir(repoRoot, 'dist-showcase').endsWith('dist-showcase'));
  assert.ok(assertSafeExportZipPath(repoRoot, 'dist-showcase.zip').endsWith('dist-showcase.zip'));

  const nonEmptyForeignDir = await mkdtemp(path.join(os.tmpdir(), 'ts-foreign-nonempty-'));
  try {
    await writeFile(path.join(nonEmptyForeignDir, 'important.txt'), 'keep');
    await assert.rejects(() => assertSafeToReplaceExistingDir(nonEmptyForeignDir), /Refusing to wipe non-empty/);
  } finally {
    await rm(nonEmptyForeignDir, { recursive: true, force: true });
  }

  // 5. Static bundle builder: `$&`/`$$` safety, `_headers` SVG CSP, and `THREADSCOUT_SESSION_SECRET` leak block
  const [baseShowcaseHtml, showcaseJsSource, cardVisualsJsSource] = await Promise.all([
    readFile(path.join(repoRoot, 'apps/web/showcase.html'), 'utf8'),
    readFile(path.join(repoRoot, 'apps/web/showcase.js'), 'utf8'),
    readFile(path.join(repoRoot, 'apps/web/card-visuals.js'), 'utf8')
  ]);
  const approvedCandidate = {
    id: 'cand-static-1',
    cardNumber: 1,
    name: '스페셜 $& 테스트 가드',
    brand: '무아스',
    model: 'SG-$&',
    variant: '$$ 에디션',
    workflowState: 'approved',
    exactMatchStatus: 'exact',
    mediaRights: 'not_required',
    discoveryMediaState: 'none',
    issueSourceGrade: 'none',
    productRelationGrade: 'none',
    verifiedPros: ['타공 없이 고정 ($& 안전)', '접이식 보관'],
    verifiedLimitation: '상판 앞턱 3.5cm 미만 불가',
    affiliate: true,
    affiliateNetwork: 'naver_shopping_connect',
    destinationUrl: 'https://brand.naver.com/mooas/products/101?nt_source=shoppingconnect',
    disclosure: '[광고] 네이버 쇼핑커넥트 수수료 제공 ($& 고지 보존)',
    materialRevision: 'rev-hash-1',
    evidencePacket: {
      observedAt: '2026-12-06T00:00:00.000Z',
      verifiedPros: ['타공 없이 고정 ($& 안전)', '접이식 보관'],
      verifiedLimitation: '상판 앞턱 3.5cm 미만 불가'
    },
    guardian: { decision: 'pass', boundMaterialRevision: 'rev-hash-1' },
    review: { decision: 'approved', stale: false, boundMaterialRevision: 'rev-hash-1' },
    opportunityScore: 97,
    whyNow: '내부 전용 메모 절대 비노출'
  };

  const built = buildStaticShowcaseFiles(
    { candidates: [approvedCandidate] },
    {
      publicBaseUrl: 'https://owner.github.io/my-cards/showcase',
      baseShowcaseHtml,
      showcaseJsSource,
      cardVisualsJsSource,
      now: '2026-12-06T12:00:00.000Z',
      assertSafe: (m) => assertPublicReadModelSafe(m, { extraSecretValues: [TEST_OPERATOR_TOKEN, TEST_SESSION_SECRET] })
    }
  );
  assert.equal(built.ok, true);
  const byPath = new Map(built.files.map((f) => [f.path, f.content]));
  assert.ok(byPath.get('_headers').toString('utf8').includes('/api/showcase/:slug/card.svg'));
  const cardHtml = byPath.get('showcase/001/index.html').toString('utf8');
  assert.ok(cardHtml.includes('SG-$&'));
  assert.ok(cardHtml.includes('$$ 에디션'));
  assert.equal(cardHtml.includes('studio-return-link'), false);
});

test('E2E across sqlite, json, combined, public_showcase, static HTTP server, and CLI: AT-14 withdrawal, ZIP serving, SESSION_SECRET check, and auth/CSRF/kill-switch', async () => {
  const storageModes = isNodeSqliteAvailable() ? ['sqlite', 'json'] : ['json'];

  for (const storageMode of storageModes) {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), `ts-slicek-${storageMode}-`));
    const cliOutDir = await mkdtemp(path.join(os.tmpdir(), `ts-slicek-cli-${storageMode}-`));
    const nowMs = Date.parse('2026-12-06T09:00:00.000Z');
    const clock = () => new Date(nowMs);
    const srv = await startServer({
      dataDir: tempDir,
      storageMode,
      surfaceMode: SURFACE_MODES.LOCAL_DEV,
      clock
    });
    let pubSrv = null;
    let combinedSrv = null;
    let staticHttpSrv = null;

    try {
      const findAnywhere = (today, id) =>
        today.candidates.find((c) => c.id === id) ?? today.excluded.find((c) => c.id === id);

      const add1 = await sendCmd(srv.baseUrl, `k-add1-${storageMode}`, 'add_manual_candidate', undefined, undefined, {
        name: '무아스 접이식 물튐 가드 50cm',
        brand: '무아스',
        model: 'MWG-50K',
        variant: '아이보리 50cm',
        sourceRef: 'https://mooas.com/mwg-50k',
        sourceOrigin: '무아스 공식몰',
        corroborationRef: 'https://search.shopping.naver.com/catalog/505',
        corroborationOrigin: '네이버 쇼핑 카탈로그',
        mediaRights: 'not_required',
        whyNow: '설거지 물튐 차단',
        readerValue: '타공 없는 싱크대 가드',
        verifiedPros: '타공 없이 흡착 고정',
        verifiedLimitation: '상판 앞턱 3.5cm 미만 불가',
        affiliate: true,
        affiliateNetwork: 'naver_shopping_connect',
        seller: '무아스 공식 브랜드스토어',
        destinationUrl: 'https://brand.naver.com/mooas/products/505?nt_source=shoppingconnect',
        disclosure: '[광고] 이 게시물은 네이버 쇼핑커넥트 활동의 일환으로, 판매 발생 시 수수료를 제공받습니다.'
      });
      const id1 = add1.body.candidateId;
      let c1 = findAnywhere(add1.body.today, id1);
      c1 = findAnywhere((await sendCmd(srv.baseUrl, `k-v1-${storageMode}`, 'request_verification', id1, c1.revision, {})).body.today, id1);
      c1 = findAnywhere((await sendCmd(srv.baseUrl, `k-s1-${storageMode}`, 'request_strategies', id1, c1.revision)).body.today, id1);
      c1 = findAnywhere((await sendCmd(srv.baseUrl, `k-d1-${storageMode}`, 'request_drafts', id1, c1.revision)).body.today, id1);
      c1 = findAnywhere((await sendCmd(srv.baseUrl, `k-g1-${storageMode}`, 'run_guardian', id1, c1.revision)).body.today, id1);
      c1 = findAnywhere((await sendCmd(srv.baseUrl, `k-ap1-${storageMode}`, 'review_decision', id1, c1.revision, {
        decision: 'approved',
        draftId: c1.selectedDraftId
      })).body.today, id1);
      assert.equal(c1.cardCode, '#001');

      const add2 = await sendCmd(srv.baseUrl, `k-add2-${storageMode}`, 'add_manual_candidate', undefined, undefined, {
        name: '억제 브랜드 테스트 정리함',
        brand: 'HiddenBrandK',
        model: 'HB-9',
        variant: '단품',
        sourceRef: 'https://example.com/hb-9',
        sourceOrigin: '공식몰',
        corroborationRef: 'https://example.com/hb-9-c',
        corroborationOrigin: '카탈로그',
        mediaRights: 'not_required',
        whyNow: '억제 규칙 철회 검증',
        readerValue: '정적 번들 미포함 확인',
        verifiedPros: '단단한 구조',
        verifiedLimitation: '폭 확인 필요',
        affiliate: false
      });
      const id2 = add2.body.candidateId;
      let c2 = findAnywhere(add2.body.today, id2);
      c2 = findAnywhere((await sendCmd(srv.baseUrl, `k-v2-${storageMode}`, 'request_verification', id2, c2.revision, {})).body.today, id2);
      c2 = findAnywhere((await sendCmd(srv.baseUrl, `k-s2-${storageMode}`, 'request_strategies', id2, c2.revision)).body.today, id2);
      c2 = findAnywhere((await sendCmd(srv.baseUrl, `k-d2-${storageMode}`, 'request_drafts', id2, c2.revision)).body.today, id2);
      c2 = findAnywhere((await sendCmd(srv.baseUrl, `k-g2-${storageMode}`, 'run_guardian', id2, c2.revision)).body.today, id2);
      c2 = findAnywhere((await sendCmd(srv.baseUrl, `k-ap2-${storageMode}`, 'review_decision', id2, c2.revision, {
        decision: 'approved',
        draftId: c2.selectedDraftId
      })).body.today, id2);
      assert.equal(c2.cardCode, '#002');

      const supRes = await sendCmd(srv.baseUrl, `k-sup2-${storageMode}`, 'suppress_candidate', id2, c2.revision, {
        axis: 'brand',
        reason: '해당 브랜드 일시 제외'
      });
      assert.equal(supRes.status, 200);

      const zipRes = await fetch(`${srv.baseUrl}/api/showcase-export.zip?origin=${encodeURIComponent('https://cards.threadscout.example/showcase')}`);
      assert.equal(zipRes.status, 200);
      assert.equal(zipRes.headers.get('x-threadscout-showcase-cards'), '1');
      const zipBuf = Buffer.from(await zipRes.arrayBuffer());

      const headZip = await rawHttpGet(srv.port, `/api/showcase-export.zip?origin=${encodeURIComponent('https://cards.threadscout.example')}`, {}, 'HEAD');
      assert.equal(headZip.status, 200);
      assert.equal(headZip.body.length, 0);
      assert.equal(Number(headZip.headers['content-length']), zipBuf.length);

      const extracted = decodeZipArchiveEntries(zipBuf);
      assert.equal(extracted.has('showcase/001/index.html'), true);
      assert.equal(extracted.has('showcase/002/index.html'), false);

      // Mount extracted static files on a real zero-API HTTP server and verify routes!
      staticHttpSrv = http.createServer((req, res) => {
        const u = new URL(req.url || '/', 'http://127.0.0.1');
        let rel = u.pathname.replace(/^\/+/, '');
        if (!rel || rel.endsWith('/')) rel = `${rel}index.html`;
        else if (!path.posix.extname(rel) && extracted.has(`${rel}/index.html`)) rel = `${rel}/index.html`;
        if (extracted.has(rel)) {
          const buf = extracted.get(rel);
          res.writeHead(200, { 'content-length': buf.length });
          res.end(buf);
        } else {
          const notFound = extracted.get('404.html');
          res.writeHead(404, { 'content-length': notFound.length });
          res.end(notFound);
        }
      });
      await new Promise((resolve) => staticHttpSrv.listen(0, '127.0.0.1', resolve));
      const staticBase = `http://127.0.0.1:${staticHttpSrv.address().port}`;

      const rootHtmlRes = await fetch(`${staticBase}/`);
      assert.equal(rootHtmlRes.status, 200);
      assert.match(await rootHtmlRes.text(), /url=\.\/showcase\//);

      const card001Res = await fetch(`${staticBase}/showcase/001/`);
      assert.equal(card001Res.status, 200);
      const card001Html = await card001Res.text();
      assert.ok(card001Html.includes('[광고] #001 무아스 MWG-50K 아이보리 50cm'));
      assert.ok(card001Html.includes('https://cards.threadscout.example/api/showcase/001/og.png'));

      const card002WithdrawnRes = await fetch(`${staticBase}/showcase/002/`);
      assert.equal(card002WithdrawnRes.status, 404);
      const card002WithdrawnHtml = await card002WithdrawnRes.text();
      assert.equal(card002WithdrawnHtml.includes('HiddenBrandK'), false);

      // CLI `exportStaticShowcaseFromStore` + re-export into same dir (`assertSafeToReplaceExistingDir` passes on marker dir) + kill-switch pre-store rejection!
      const cliZipPath = path.join(cliOutDir, 'bundle.zip');
      const cliSiteDir = path.join(cliOutDir, 'site');
      await srv.close();

      await assert.rejects(
        () => exportStaticShowcaseFromStore({
          repoRoot,
          dataDir: tempDir,
          storageMode,
          publicBaseUrl: 'https://cards.threadscout.example',
          outDir: cliSiteDir,
          env: { THREADSCOUT_GLOBAL_KILL_SWITCH: '1' }
        }),
        /킬스위치/
      );

      const cliRes1 = await exportStaticShowcaseFromStore({
        repoRoot,
        dataDir: tempDir,
        storageMode,
        publicBaseUrl: 'https://cards.threadscout.example',
        outDir: cliSiteDir,
        zipPath: cliZipPath,
        env: { THREADSCOUT_SESSION_SECRET: TEST_SESSION_SECRET },
        now: '2026-12-06T09:00:00.000Z'
      });
      assert.equal(cliRes1.cardCount, 1);

      // Second export over existing ThreadScout static output dir succeeds because markers exist
      const cliRes2 = await exportStaticShowcaseFromStore({
        repoRoot,
        dataDir: tempDir,
        storageMode,
        publicBaseUrl: 'https://cards.threadscout.example',
        outDir: cliSiteDir,
        zipPath: cliZipPath,
        env: { THREADSCOUT_SESSION_SECRET: TEST_SESSION_SECRET },
        now: '2026-12-06T09:05:00.000Z'
      });
      assert.equal(cliRes2.cardCount, 1);

      // Surface isolation & auth / CSRF / kill-switch checks (`public_showcase` & `combined`)
      pubSrv = await startServer({ dataDir: tempDir, storageMode, surfaceMode: SURFACE_MODES.PUBLIC_SHOWCASE, clock });
      assert.equal((await fetch(`${pubSrv.baseUrl}/api/showcase-export.zip`)).status, 404);

      combinedSrv = await startServer({
        dataDir: tempDir,
        storageMode,
        surfaceMode: SURFACE_MODES.COMBINED,
        operatorToken: TEST_OPERATOR_TOKEN,
        sessionSecret: TEST_SESSION_SECRET,
        clock
      });
      assert.equal((await fetch(`${combinedSrv.baseUrl}/api/showcase-export.zip`)).status, 401);

      const crossSiteRes = await rawHttpGet(combinedSrv.port, '/api/showcase-export.zip?origin=https://cards.threadscout.example', {
        authorization: `Bearer ${TEST_OPERATOR_TOKEN}`,
        'sec-fetch-site': 'cross-site',
        'sec-fetch-mode': 'no-cors',
        'sec-fetch-dest': 'empty'
      });
      assert.equal(crossSiteRes.status, 403);

      const authedZipRes = await fetch(`${combinedSrv.baseUrl}/api/showcase-export.zip?origin=https://cards.threadscout.example`, {
        headers: { authorization: `Bearer ${TEST_OPERATOR_TOKEN}` }
      });
      assert.equal(authedZipRes.status, 200);

      // Misconfigured `combined` (`503`) & HTTP `THREADSCOUT_GLOBAL_KILL_SWITCH` (`503`) on `/api/showcase-export.zip`
      const misconfSrv = await startServer({ dataDir: tempDir, storageMode, surfaceMode: SURFACE_MODES.COMBINED, operatorToken: 'short', clock });
      try {
        assert.equal((await fetch(`${misconfSrv.baseUrl}/api/showcase-export.zip`)).status, 503);
      } finally {
        await misconfSrv.close();
      }
      const prevKill = process.env.THREADSCOUT_GLOBAL_KILL_SWITCH;
      process.env.THREADSCOUT_GLOBAL_KILL_SWITCH = '1';
      try {
        const ksHttpRes = await fetch(`${combinedSrv.baseUrl}/api/showcase-export.zip?origin=https://cards.threadscout.example`, {
          headers: { authorization: `Bearer ${TEST_OPERATOR_TOKEN}` }
        });
        assert.equal(ksHttpRes.status, 503);
      } finally {
        if (prevKill === undefined) delete process.env.THREADSCOUT_GLOBAL_KILL_SWITCH;
        else process.env.THREADSCOUT_GLOBAL_KILL_SWITCH = prevKill;
      }
    } finally {
      if (staticHttpSrv) await new Promise((resolve) => staticHttpSrv.close(resolve));
      if (combinedSrv) await combinedSrv.close();
      if (pubSrv) await pubSrv.close();
      await srv.close().catch(() => {});
      await rm(cliOutDir, { recursive: true, force: true });
      await rm(tempDir, { recursive: true, force: true });
    }
  }
});
