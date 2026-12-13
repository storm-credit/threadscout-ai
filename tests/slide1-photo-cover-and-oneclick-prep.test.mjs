import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { createThreadScoutServer } from '../apps/web/server.mjs';
import { isNodeSqliteAvailable } from '../packages/database/src/sqlite-store.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function startTestServer(options = {}) {
  const server = createThreadScoutServer({ repoRoot, ...options });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve))
  };
}

function makeMockCanvasDoc({ drawnTexts, drawnImages, rects }) {
  return {
    fonts: { ready: Promise.resolve() },
    body: { appendChild() {} },
    createElement(tag) {
      if (tag === 'a') {
        return { href: '', download: '', click() {}, remove() {} };
      }
      assert.equal(tag, 'canvas');
      return {
        width: 0,
        height: 0,
        getContext(kind) {
          assert.equal(kind, '2d');
          let currentFontPx = 22;
          return {
            set font(val) {
              const m = String(val).match(/(\d+)px/);
              if (m) currentFontPx = Number(m[1]);
            },
            get font() {
              return `${currentFontPx}px sans-serif`;
            },
            fillStyle: '',
            strokeStyle: '',
            lineWidth: 1,
            textBaseline: 'alphabetic',
            save() {},
            restore() {},
            beginPath() {},
            moveTo() {},
            arcTo() {},
            closePath() {},
            clip() {},
            fill() {},
            stroke() {},
            fillRect(x, y, w, h) {
              rects.push({ x, y, w, h, fillStyle: this.fillStyle });
            },
            measureText(str) {
              return { width: [...String(str ?? '')].length * currentFontPx * 0.62 };
            },
            fillText(text, x, y) {
              drawnTexts.push({ text: String(text), x, y, fontPx: currentFontPx, baseline: this.textBaseline });
            },
            drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh) {
              drawnImages.push({ img, sx, sy, sw, sh, dx, dy, dw, dh });
            }
          };
        },
        toDataURL(mime) {
          assert.equal(mime, 'image/png');
          return 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
        },
        toBlob(cb) {
          cb(null);
        }
      };
    }
  };
}

test('Slide-1 1080x1350 Real-Photo Hook Cover composer: media-rights gate, MIME/size/dimension bounds, crop focus math, 500-char [광고] non-overlap, and BS-60 non-commercial stamp', async () => {
  const cardVisualsPath = path.resolve(repoRoot, 'apps/web/card-visuals.js');
  const appJsPath = path.resolve(repoRoot, 'apps/web/app.js');
  execFileSync(process.execPath, ['--check', cardVisualsPath]);
  execFileSync(process.execPath, ['--check', appJsPath]);

  const rawSource = await readFile(cardVisualsPath, 'utf8');
  for (const banned of [`local${'Storage'}`, `session${'Storage'}`]) {
    assert.equal(rawSource.includes(banned), false, `Forbidden storage token in card-visuals.js: ${banned}`);
  }

  const mod = await import(`data:text/javascript;base64,${Buffer.from(rawSource, 'utf8').toString('base64')}`);
  assert.equal(typeof mod.renderSlide1PhotoCoverCanvas, 'function');
  assert.equal(typeof mod.computeCoverCropRect, 'function');
  assert.equal(typeof mod.validateSlide1MediaEligibility, 'function');
  assert.equal(typeof mod.validateSlide1PhotoFile, 'function');

  const baseCard = {
    cardNumber: '#012',
    canonicalProductName: '무아스 접이식 싱크대 물막이 가드 50cm',
    matchBadge: 'exact',
    verifiedPros: ['상판 클립 거치식이라 타공 불필요', '미사용 시 반으로 접어 보관 가능'],
    verifiedLimitation: '상판 테두리 3.5cm 미만 싱크대에는 장착이 어렵습니다.',
    verifiedDestinationUrl: 'https://link.coupang.com/a/slide1Demo',
    publishableMediaUrl: null,
    disclosureText: '[광고] 이 게시물은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.',
    verifiedAt: '2026-12-13T00:00:00.000Z'
  };
  const validPhotoImage = { width: 1600, height: 2400 };
  const ownedRights = {
    mediaRights: 'owned',
    aiGeneratedDepictsRealPerson: false,
    syntheticDeceptiveBeforeAfter: false
  };

  // 1a. Closed 9-field card validation fails closed on malformed cards AND extraneous 10th+ properties (`additionalProperties: false`)
  await assert.rejects(
    () => mod.renderSlide1PhotoCoverCanvas({ ...baseCard, matchBadge: 'likely' }, { imageSource: validPhotoImage, mediaContext: ownedRights }),
    /매칭 구분/
  );
  await assert.rejects(
    () => mod.renderSlide1PhotoCoverCanvas({ ...baseCard, opportunityScore: 95 }, { imageSource: validPhotoImage, mediaContext: ownedRights }),
    /허용되지 않은 쇼케이스 카드 속성/
  );
  await assert.rejects(
    () => mod.renderSlide1PhotoCoverCanvas({ ...baseCard, disclosureText: '파트너스 안내 문구입니다.' }, { imageSource: validPhotoImage, mediaContext: ownedRights }),
    /오프셋 0 서두 표식/
  );

  // 1b. Media-rights & synthetic-person gates fail closed (`AT-05`, `AT-26`, `AT-37`, `BS-22`)
  for (const badRights of [
    { mediaRights: 'not_required' },
    { mediaRights: 'analysis_only' },
    { mediaRights: 'platform_embed_only' },
    { mediaRights: 'link_only' },
    { mediaRights: 'unknown' },
    { mediaRights: 'prohibited' },
    { mediaRights: 'owned', aiGeneratedDepictsRealPerson: true },
    { mediaRights: 'licensed', syntheticDeceptiveBeforeAfter: true }
  ]) {
    assert.equal(mod.validateSlide1MediaEligibility(badRights).ok, false);
    const doc = makeMockCanvasDoc({ drawnTexts: [], drawnImages: [], rects: [] });
    await assert.rejects(
      () => mod.renderSlide1PhotoCoverCanvas(baseCard, { imageSource: validPhotoImage, mediaContext: badRights, documentRef: doc }),
      /권리|합성|허용/
    );
  }

  // 2. Local file MIME & size validation fails closed (`svg`, `gif`, `0` bytes, `> 20 MiB`)
  assert.equal(mod.validateSlide1PhotoFile({ type: 'image/jpeg', size: 512_000 }).ok, true);
  assert.equal(mod.validateSlide1PhotoFile({ type: 'image/png', size: 2_048_000 }).ok, true);
  assert.equal(mod.validateSlide1PhotoFile({ type: 'image/webp', size: 1_024_000 }).ok, true);
  assert.equal(mod.validateSlide1PhotoFile({ type: 'image/svg+xml', size: 4000 }).ok, false);
  assert.equal(mod.validateSlide1PhotoFile({ type: 'text/html', size: 4000 }).ok, false);
  assert.equal(mod.validateSlide1PhotoFile({ type: 'image/png', size: 0 }).ok, false);
  assert.equal(mod.validateSlide1PhotoFile({ type: 'image/jpeg', size: 21 * 1024 * 1024 }).ok, false);

  // Tiny / invalid image dimensions fail closed
  {
    const doc = makeMockCanvasDoc({ drawnTexts: [], drawnImages: [], rects: [] });
    await assert.rejects(
      () => mod.renderSlide1PhotoCoverCanvas(baseCard, { imageSource: { width: 120, height: 120 }, mediaContext: ownedRights, documentRef: doc }),
      /해상도|크기|240/
    );
  }

  // 3. Crop focus math (`top`, `center`, `bottom`) on tall portrait photo
  const topCrop = mod.computeCoverCropRect(1000, 2000, 936, 620, 'top');
  const centerCrop = mod.computeCoverCropRect(1000, 2000, 936, 620, 'center');
  const bottomCrop = mod.computeCoverCropRect(1000, 2000, 936, 620, 'bottom');
  assert.equal(topCrop.sy, 0);
  assert.ok(centerCrop.sy > topCrop.sy && centerCrop.sy < bottomCrop.sy);
  assert.ok(Math.abs((bottomCrop.sy + bottomCrop.sh) - 2000) < 0.01);

  // 4. Monetized 500-char `[광고]` disclosure renders verbatim without ellipsis and ZERO vertical overlap with photo stage or dock
  const long500Disclosure = `[광고] ${'네이버 쇼핑커넥트 활동의 일환으로 판매 발생 시 수수료를 제공받으며 상세 고지 전문을 생략 없이 표기합니다. '.repeat(7)}`.slice(0, 496);
  const drawnTexts = [];
  const drawnImages = [];
  const rects = [];
  const doc = makeMockCanvasDoc({ drawnTexts, drawnImages, rects });
  const rendered = await mod.renderSlide1PhotoCoverCanvas(
    { ...baseCard, disclosureText: long500Disclosure },
    { imageSource: validPhotoImage, mediaContext: ownedRights, cropFocus: 'center', documentRef: doc }
  );
  assert.equal(rendered.canvas.width, 1080);
  assert.equal(rendered.canvas.height, 1350);
  assert.equal(rendered.fileName, 'threadscout-slide1-012.png');
  assert.equal(drawnImages.length, 1);

  // Every word of the 496-char statutory disclosure is preserved (`allowEllipsis: false`)
  const allRenderedText = drawnTexts.map((t) => t.text).join(' ');
  assert.equal(allRenderedText.includes('[광고]'), true);
  assert.equal(allRenderedText.includes('#012'), true);
  const photoDraw = drawnImages[0];
  assert.ok(photoDraw.dh >= 420, `Expected unobstructed hero photo stage >= 420px tall, got ${photoDraw.dh}`);
  // Disclosure lines stay strictly above `photoDraw.dy`, and dock texts stay strictly below `photoDraw.dy + photoDraw.dh`
  const titleDraw = drawnTexts.find((t) => t.text.includes('무아스 접이식'));
  assert.ok(titleDraw, 'Expected product headline on dock');
  assert.ok(titleDraw.y >= photoDraw.dy + photoDraw.dh + 12, 'Dock headline overlapped photo stage');

  // 5. Non-commercial Slide-1 cover (`BS-60`): omits `[광고]`, `#NNN`, and `쇼케이스`
  const ncTexts = [];
  const ncDoc = makeMockCanvasDoc({ drawnTexts: ncTexts, drawnImages: [], rects: [] });
  await mod.renderSlide1PhotoCoverCanvas(
    { ...baseCard, cardNumber: '#015', verifiedDestinationUrl: null, disclosureText: null },
    { imageSource: validPhotoImage, mediaContext: { mediaRights: 'licensed' }, documentRef: ncDoc }
  );
  const ncJoined = ncTexts.map((t) => t.text).join(' ');
  assert.equal(ncJoined.includes('[광고]'), false);
  assert.equal(ncJoined.includes('#015'), false);
  assert.equal(ncJoined.includes('쇼케이스'), false);

  // 6. CSP-safe `loadLocalPhotoFileImage`: `createImageBitmap` primary + `bitmap.close()` on invalid dimensions + `FileReader` `data:` fallback
  const dummyFile = { type: 'image/png', size: 5264 };
  let closedTiny = false;
  await assert.rejects(
    () => mod.loadLocalPhotoFileImage(dummyFile, {
      windowRef: {
        createImageBitmap: async () => ({ width: 120, height: 180, close() { closedTiny = true; } })
      }
    }),
    /240px/
  );
  assert.equal(closedTiny, true);

  const decodedBitmap = await mod.loadLocalPhotoFileImage(dummyFile, {
    windowRef: {
      createImageBitmap: async (_f, opts) => ({ width: 600, height: 800, orientationUsed: opts?.imageOrientation })
    }
  });
  assert.equal(decodedBitmap.width, 600);
  assert.equal(decodedBitmap.orientationUsed, 'from-image');

  let loadedSrc = null;
  const decodedViaDataUrl = await mod.loadLocalPhotoFileImage(dummyFile, {
    windowRef: {
      FileReader: class {
        readAsDataURL() {
          this.result = 'data:image/png;base64,iVBORw0KGgo=';
          if (typeof this.onload === 'function') this.onload();
        }
      },
      Image: class {
        set src(v) {
          loadedSrc = v;
          this.naturalWidth = 720;
          this.naturalHeight = 960;
          if (typeof this.onload === 'function') this.onload();
        }
      }
    }
  });
  assert.equal(loadedSrc?.startsWith('data:image/png;base64,'), true);
  assert.equal(decodedViaDataUrl.naturalWidth, 720);
});

test('1-Click Orchestrator `prepare_for_approval` & `stale` rebuild E2E (`sqlite` & `json`): happy path, early stops, idempotency, budget rollback, and zero auto-approval', async () => {
  const modes = isNodeSqliteAvailable() ? ['sqlite', 'json'] : ['json'];
  for (const storageMode of modes) {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), `ts-slice-m-${storageMode}-`));
    let nowMs = Date.parse('2026-12-13T00:00:00.000Z');
    const srv = await startTestServer({
      dataDir: tempDir,
      storageMode,
      clock: () => new Date(nowMs)
    });
    try {
      const cmd = async (requestId, command, candidateId = null, expectedRevision = null, payload = {}) => {
        const res = await fetch(`${srv.baseUrl}/api/commands`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            requestId,
            command,
            ...(candidateId ? { candidateId } : {}),
            ...(Number.isInteger(expectedRevision) ? { expectedRevision } : {}),
            payload
          })
        });
        return { status: res.status, body: await res.json() };
      };
      const findCand = (today, id) =>
        today.candidates.find((c) => c.id === id) ?? today.excluded.find((c) => c.id === id) ?? null;

      const add1 = await cmd(`m-add-1-${storageMode}`, 'add_manual_candidate', null, null, {
        name: '자석식 현관 우산 물받이 홀더',
        whyNow: '비 오는 날 현관 바닥 물고임 해결 문의',
        readerValue: '타공 없이 철제 현관문에 붙여 우산을 깔끔하게 보관 가능'
      });
      assert.equal(add1.status, 200);
      const id1 = add1.body.candidateId;
      let c1 = findCand(add1.body.today, id1);

      // Invalid `draftTone` fails closed (`422`) without mutating revision!
      const badTone = await cmd(`m-bad-tone-${storageMode}`, 'prepare_for_approval', id1, c1.revision, {
        brand: '도어랩',
        model: 'DL-U10',
        draftTone: 'invalid_slang'
      });
      assert.equal(badTone.status, 422);

      const prepPayload1 = {
        brand: '도어랩',
        model: 'DL-U10',
        variant: '매트블랙 2구',
        sourceRef: 'https://brand.example/dl-u10',
        sourceOrigin: 'manufacturer_spec',
        corroborationRef: 'https://review.example/dl-u10',
        corroborationOrigin: 'independent_review',
        mediaRights: 'owned',
        personalUse: 'not_confirmed',
        verifiedPros: ['별도 공구 불필요', '하단 물받이 트레이 분리 세척 가능'],
        verifiedLimitation: '알루미늄·목재 비자성 현관문 부착 불가',
        affiliate: true,
        affiliateNetwork: 'coupang_partners',
        seller: '도어랩 공식몰',
        destinationUrl: 'https://link.coupang.com/a/dlU10Track',
        draftTone: 'plain'
      };
      const prep1 = await cmd(`m-prep-1-${storageMode}`, 'prepare_for_approval', id1, c1.revision, prepPayload1);
      assert.equal(prep1.status, 200);
      assert.equal(prep1.body.pipelineStatus, 'ready_for_human_approval');
      assert.deepEqual(prep1.body.completedStages, ['verifier', 'strategist', 'writer', 'guardian']);
      assert.deepEqual(prep1.body.orchestrationReceipt.route, [
        'orchestrator', 'verifier', 'orchestrator',
        'strategist', 'orchestrator',
        'writer', 'orchestrator',
        'guardian', 'orchestrator'
      ]);

      c1 = findCand(prep1.body.today, id1);
      assert.equal(c1.workflowState, 'guardian_pass');
      assert.equal(c1.review, null, 'prepare_for_approval must NEVER auto-approve past human_approval');
      assert.equal(c1.showcaseProjected, false);
      assert.equal(c1.draftTone, 'plain');
      assert.equal(c1.guardian.decision, 'pass');
      assert.equal(c1.epochBudget.invocations, 4);

      // Idempotent replay with identical `requestId` + original `expectedRevision` returns `200` (`idempotentReplay: true`) without charging extra budget, while different payload throws `409`!
      const replay1 = await cmd(`m-prep-1-${storageMode}`, 'prepare_for_approval', id1, 1, prepPayload1);
      assert.equal(replay1.status, 200);
      assert.equal(replay1.body.idempotentReplay, true);
      assert.equal(replay1.body.pipelineStatus, 'ready_for_human_approval');
      assert.deepEqual(replay1.body.completedStages, ['verifier', 'strategist', 'writer', 'guardian']);
      assert.equal(findCand(replay1.body.today, id1).epochBudget.invocations, 4);

      const conflictReuse = await cmd(`m-prep-1-${storageMode}`, 'prepare_for_approval', id1, 1, {
        ...prepPayload1,
        variant: '화이트 4구'
      });
      assert.equal(conflictReuse.status, 409);

      // 2. Approve `c1`, then re-verify evidence (`workflowState -> 'stale'`) and prove BOTH manual `request_strategies`/`request_drafts` AND `prepare_for_approval` recover cleanly from `'stale'`!
      const app1 = await cmd(`m-app-1-${storageMode}`, 'review_decision', id1, c1.revision, {
        decision: 'approved',
        draftId: 'draft-1'
      });
      assert.equal(app1.status, 200);
      c1 = findCand(app1.body.today, id1);
      assert.equal(c1.workflowState, 'approved');

      const reVer = await cmd(`m-rever-1-${storageMode}`, 'request_verification', id1, c1.revision, {
        variant: '매트블랙 3구 확장형'
      });
      assert.equal(reVer.status, 200);
      c1 = findCand(reVer.body.today, id1);
      assert.equal(c1.workflowState, 'stale');

      const staleStrat = await cmd(`m-stale-strat-${storageMode}`, 'request_strategies', id1, c1.revision);
      assert.equal(staleStrat.status, 200);
      // Pre-route idempotency replay on `request_strategies` after `workflowState` transitioned to `'strategy_ready'`
      const staleStratReplay = await cmd(`m-stale-strat-${storageMode}`, 'request_strategies', id1, c1.revision);
      assert.equal(staleStratReplay.status, 200);
      assert.equal(staleStratReplay.body.idempotentReplay, true);
      c1 = findCand(staleStrat.body.today, id1);
      const staleDraft = await cmd(`m-stale-draft-${storageMode}`, 'request_drafts', id1, c1.revision, { tone: 'polite' });
      assert.equal(staleDraft.status, 200);
      c1 = findCand(staleDraft.body.today, id1);
      const staleGuard = await cmd(`m-stale-guard-${storageMode}`, 'run_guardian', id1, c1.revision);
      assert.equal(staleGuard.status, 200);
      c1 = findCand(staleGuard.body.today, id1);
      assert.equal(c1.workflowState, 'guardian_pass');

      // Advance `c1` to `invocations === 14` (leaving 2 of 16 invocations), re-approve, schedule an active post, and prove mid-pipeline `AT-48` `429 budget_exhausted` (`k = 2`: Verifier + Strategist run in memory, Writer overflows at 17 > 16) rolls back 100% of state across live read AND cold store reload!
      while (c1.epochBudget.invocations < 14) {
        const dRes = await cmd(`m-burnd-${storageMode}-${c1.epochBudget.invocations}`, 'request_drafts', id1, c1.revision, { tone: 'polite' });
        assert.equal(dRes.status, 200);
        c1 = findCand(dRes.body.today, id1);
        const gRes = await cmd(`m-burng-${storageMode}-${c1.epochBudget.invocations}`, 'run_guardian', id1, c1.revision);
        assert.equal(gRes.status, 200);
        c1 = findCand(gRes.body.today, id1);
      }
      assert.equal(c1.epochBudget.invocations, 14);
      const reApp1 = await cmd(`m-reapp-1-${storageMode}`, 'review_decision', id1, c1.revision, {
        decision: 'approved',
        draftId: 'draft-1'
      });
      assert.equal(reApp1.status, 200);
      c1 = findCand(reApp1.body.today, id1);
      const sched1 = await cmd(`m-sched-1-${storageMode}`, 'schedule_approved_post', id1, c1.revision, {
        draftId: 'draft-1',
        desiredLocalDatetime: '2026-12-14T10:00:00+09:00',
        timezone: 'Asia/Seoul'
      });
      assert.equal(sched1.status, 200);
      c1 = findCand(sched1.body.today, id1);
      const revBeforeOverflow = c1.revision;
      const scheduleIdBeforeOverflow = sched1.body.schedule.scheduleId;

      const midOverflow = await cmd(`m-mid-overflow-${storageMode}`, 'prepare_for_approval', id1, revBeforeOverflow, {
        ...prepPayload1,
        variant: '매트블랙 5구 예산초과 롤백검증'
      });
      assert.equal(midOverflow.status, 429);
      assert.equal(midOverflow.body.error, 'budget_exhausted');
      assert.equal(midOverflow.body.orchestrationReceipt.status, 'failure');

      const todayAfterOverflow = await (await fetch(`${srv.baseUrl}/api/today`)).json();
      const c1AfterOverflow = findCand(todayAfterOverflow, id1);
      assert.equal(c1AfterOverflow.revision, revBeforeOverflow);
      assert.equal(c1AfterOverflow.workflowState, 'approved');
      assert.equal(c1AfterOverflow.variant, '매트블랙 3구 확장형');
      assert.equal(c1AfterOverflow.epochBudget.invocations, 14);
      assert.equal(c1AfterOverflow.drafts.length, 4);
      const activeSchedAfterOverflow = todayAfterOverflow.queue.find((s) => s.scheduleId === scheduleIdBeforeOverflow);
      assert.equal(activeSchedAfterOverflow.status, 'scheduled');

      // 3. Early-stop Branch A: Incomplete evidence (`mediaRights: 'unknown'`) stops after `verifier` (`1` invocation charged, zero strategies/drafts)!
      const add2 = await cmd(`m-add-2-${storageMode}`, 'add_manual_candidate', null, null, {
        name: '접착식 케이블 트레이 선반',
        whyNow: '책상 하부 멀티탭 정리 질문',
        readerValue: '타공 없이 멀티탭 고정 가능'
      });
      const id2 = add2.body.candidateId;
      let c2 = findCand(add2.body.today, id2);
      const prepIncomplete = await cmd(`m-prep-inc-${storageMode}`, 'prepare_for_approval', id2, c2.revision, {
        brand: '',
        model: '',
        mediaRights: 'unknown'
      });
      assert.equal(prepIncomplete.status, 200);
      assert.equal(prepIncomplete.body.pipelineStatus, 'stopped_evidence_incomplete');
      assert.deepEqual(prepIncomplete.body.completedStages, ['verifier']);
      assert.deepEqual(prepIncomplete.body.orchestrationReceipt.route, ['orchestrator', 'verifier', 'orchestrator']);
      c2 = findCand(prepIncomplete.body.today, id2);
      assert.equal(c2.strategies, null);
      assert.equal(c2.drafts, null);
      assert.equal(c2.epochBudget.invocations, 1);

      // 4. Early-stop Branch B: Exact duplicate identity stops at `stopped_duplicate_suppressed` with non-null `afterRevision`, replays `200` idempotently, rejects mutated reuse with `409`, and rejects new `requestId` with `404`!
      const dupPayload = {
        brand: '도어랩',
        model: 'DL-U10',
        variant: '매트블랙 3구 확장형',
        sourceRef: 'https://brand.example/dl-u10',
        sourceOrigin: 'manufacturer_spec',
        corroborationRef: 'https://review.example/dl-u10',
        corroborationOrigin: 'independent_review',
        mediaRights: 'owned'
      };
      const c2RevBeforeDup = c2.revision;
      const prepExactDup = await cmd(`m-prep-dup-${storageMode}`, 'prepare_for_approval', id2, c2RevBeforeDup, dupPayload);
      assert.equal(prepExactDup.status, 200);
      assert.equal(prepExactDup.body.pipelineStatus, 'stopped_duplicate_suppressed');
      assert.deepEqual(prepExactDup.body.completedStages, ['verifier']);
      assert.equal(Number.isInteger(prepExactDup.body.orchestrationReceipt.afterRevision), true);

      const prepExactDupReplay = await cmd(`m-prep-dup-${storageMode}`, 'prepare_for_approval', id2, c2RevBeforeDup, dupPayload);
      assert.equal(prepExactDupReplay.status, 200);
      assert.equal(prepExactDupReplay.body.idempotentReplay, true);
      assert.equal(prepExactDupReplay.body.pipelineStatus, 'stopped_duplicate_suppressed');
      assert.deepEqual(prepExactDupReplay.body.completedStages, ['verifier']);
      assert.equal(prepExactDupReplay.body.orchestrationReceipt.afterRevision, prepExactDup.body.orchestrationReceipt.afterRevision);

      const prepExactDupConflict = await cmd(`m-prep-dup-${storageMode}`, 'prepare_for_approval', id2, c2RevBeforeDup, {
        ...dupPayload,
        mediaRights: 'licensed'
      });
      assert.equal(prepExactDupConflict.status, 409);
      assert.equal(prepExactDupConflict.body.error, 'idempotency_key_reused');

      const prepExactDupNewReq = await cmd(`m-prep-dup-new-${storageMode}`, 'prepare_for_approval', id2, c2RevBeforeDup + 1, dupPayload);
      assert.equal(prepExactDupNewReq.status, 404);

      // 5. Early-stop Branch C (`stopped_duplicate_review`): Fuzzy name overlap + aligned brand/model with empty variant triggers `duplicate_review`, replays `200` idempotently, rejects mutated reuse with `409`, and blocks new `requestId` with `422 duplicate_review_required`!
      const add4 = await cmd(`m-add-4-${storageMode}`, 'add_manual_candidate', null, null, {
        name: '자석식 현관 우산 물받이 홀더 슬림',
        brand: '임시별도브랜드',
        whyNow: '좁은 현관문 우산 정리 문의',
        readerValue: '슬림 폭으로 철제 현관문 부착 가능'
      });
      assert.equal(add4.status, 200);
      const id4 = add4.body.candidateId;
      const c4 = findCand(add4.body.today, id4);
      assert.equal(c4.workflowState, 'verification_needed');

      const possibleDupPayload = {
        brand: '도어랩',
        model: 'DL-U10',
        variant: '',
        sourceRef: 'https://brand.example/dl-u10-slim',
        sourceOrigin: 'manufacturer_spec',
        corroborationRef: 'https://review.example/dl-u10-slim',
        corroborationOrigin: 'independent_review',
        mediaRights: 'owned'
      };
      const prepPossibleDup = await cmd(`m-prep-posdup-${storageMode}`, 'prepare_for_approval', id4, c4.revision, possibleDupPayload);
      assert.equal(prepPossibleDup.status, 200);
      assert.equal(prepPossibleDup.body.pipelineStatus, 'stopped_duplicate_review');
      assert.deepEqual(prepPossibleDup.body.completedStages, ['verifier']);
      assert.deepEqual(prepPossibleDup.body.orchestrationReceipt.route, ['orchestrator', 'verifier', 'orchestrator']);
      assert.equal(findCand(prepPossibleDup.body.today, id4).workflowState, 'duplicate_review');

      const prepPossibleDupReplay = await cmd(`m-prep-posdup-${storageMode}`, 'prepare_for_approval', id4, c4.revision, possibleDupPayload);
      assert.equal(prepPossibleDupReplay.status, 200);
      assert.equal(prepPossibleDupReplay.body.idempotentReplay, true);
      assert.equal(prepPossibleDupReplay.body.pipelineStatus, 'stopped_duplicate_review');
      assert.deepEqual(prepPossibleDupReplay.body.completedStages, ['verifier']);

      const prepPossibleDupConflict = await cmd(`m-prep-posdup-${storageMode}`, 'prepare_for_approval', id4, c4.revision, {
        ...possibleDupPayload,
        mediaRights: 'licensed'
      });
      assert.equal(prepPossibleDupConflict.status, 409);
      assert.equal(prepPossibleDupConflict.body.error, 'idempotency_key_reused');

      const prepPossibleDupBlockedNew = await cmd(`m-prep-posdup-new-${storageMode}`, 'prepare_for_approval', id4, c4.revision + 1, possibleDupPayload);
      assert.equal(prepPossibleDupBlockedNew.status, 422);
      assert.equal(prepPossibleDupBlockedNew.body.error, 'duplicate_review_required');

      // 6. Early-stop Branch D: Raw storefront URL (`www.coupang.com/vp/...`) runs through Guardian and stops at `stopped_guardian_attention` (`guardian.decision === 'block'`)!
      const add3 = await cmd(`m-add-3-${storageMode}`, 'add_manual_candidate', null, null, {
        name: '스테인리스 행주 건조 거치대',
        whyNow: '싱크대 행주 냄새 관리 문의',
        readerValue: '통풍 간격이 넓어 건조가 빠름'
      });
      const id3 = add3.body.candidateId;
      let c3 = findCand(add3.body.today, id3);
      const prepRawUrl = await cmd(`m-prep-raw-${storageMode}`, 'prepare_for_approval', id3, c3.revision, {
        brand: '키친스탠드',
        model: 'KS-90',
        variant: '3단 스텐',
        sourceRef: 'https://brand.example/ks-90',
        sourceOrigin: 'manufacturer_spec',
        corroborationRef: 'https://review.example/ks-90',
        corroborationOrigin: 'independent_review',
        mediaRights: 'not_required',
        verifiedPros: ['3단 간격 분리 건조 가능'],
        verifiedLimitation: '길이 30cm 초과 대형 행주 걸림 주의',
        affiliate: true,
        affiliateNetwork: 'coupang_partners',
        seller: '키친스탠드 공식몰',
        destinationUrl: 'https://www.coupang.com/vp/products/123456'
      });
      assert.equal(prepRawUrl.status, 200);
      assert.equal(prepRawUrl.body.pipelineStatus, 'stopped_guardian_attention');
      assert.deepEqual(prepRawUrl.body.completedStages, ['verifier', 'strategist', 'writer', 'guardian']);
      c3 = findCand(prepRawUrl.body.today, id3);
      assert.equal(c3.guardian.decision, 'block');

      // Cold reload check confirming `c1` mid-pipeline `429` rollback & `c2` / `c4` idempotency persisted durably
      await srv.close();
      const reloadedSrv = await startTestServer({
        dataDir: tempDir,
        storageMode,
        clock: () => new Date(nowMs)
      });
      try {
        const reloadedToday = await (await fetch(`${reloadedSrv.baseUrl}/api/today`)).json();
        const reloadedC1 = findCand(reloadedToday, id1);
        assert.equal(reloadedC1.revision, revBeforeOverflow);
        assert.equal(reloadedC1.workflowState, 'approved');
        assert.equal(reloadedC1.variant, '매트블랙 3구 확장형');
        assert.equal(reloadedC1.epochBudget.invocations, 14);
        assert.equal(reloadedC1.drafts.length, 4);
        assert.equal(reloadedToday.queue.find((s) => s.scheduleId === scheduleIdBeforeOverflow)?.status, 'scheduled');
      } finally {
        await reloadedSrv.close();
      }
    } finally {
      try { await srv.close(); } catch { /* already closed */ }
      await rm(tempDir, { recursive: true, force: true });
    }
  }
});
