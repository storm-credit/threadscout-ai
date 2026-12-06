import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  DRAFT_TONES,
  buildKoreanDraftTexts,
  buildKoreanStrategyAngles,
  formatLimitationForTone,
  formatPointAsSentence,
  formatPointAsTag,
  resolveCandidateIdentity
} from '../packages/core/src/korean-copy-engine.mjs';
import {
  RULE_IDS,
  detectKoreanAiSlop,
  runGuardianChecks,
  stripMandatoryDisclaimers,
  textSimilarity
} from '../packages/core/src/guardian-checks.mjs';
import { createInitialApplicationState } from '../apps/web/application-state.mjs';
import { createThreadScoutServer } from '../apps/web/server.mjs';
import { isNodeSqliteAvailable } from '../packages/database/src/sqlite-store.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const POLITE_LEAK_RX =
  /(?:습니다|ㅂ니다|입니다|십니다|습니까|ㅂ니까|아요|어요|해요|돼요|워요|여요|셔요|세요|이에요|예요|지요|죠|나요|가요|까요|래요|게요|십시오|바랍니다)(?=[.?!\s]|$)/u;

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

test('Calibration on known-bad pre-Slice-L & adversarial inputs: detectKoreanAiSlop & Guardian catch all defects while staying quiet on valid Korean specs (BF-1..5, NBR-1)', () => {
  const knownBadSamples = [
    {
      label: 'R-Pen #3 nominalizer + slot-noun collision (`~수 있음 고민이`)',
      text: '이 기준에 걸리지 않고 물튐이 잦은 집에서 설치 조건을 빠르게 비교할 수 있음 고민이 있는 환경이라면 후보에 올려둘 만합니다.'
    },
    {
      label: 'R-Pen #3 finite `-요/-세요` + slot-noun/suffix collision (`생겨요 조건은` / `적어요가 주된`)',
      text: '비규격 수전에서는 유격이 생겨요 조건은 미리 확인해야 한다. 유격이 적어요가 주된 장점이다.'
    },
    {
      label: 'R-Pen #3 dangling accusative `[을/를]` before nominal tag (`규격을 사전 확인 필요`)',
      text: '결제 전 체크: ① 모델(SG-01) ② 제약(구매 전 본인 설치·사용 환경과 상세 규격을 사전 확인 필요).'
    },
    {
      label: 'NIKL §19-4 Whack-a-Mole empty rebuttal announcer (`반대로 꼭 짚을 한계도 있다.`)',
      text: '타공 없이 상판에 끼워 쓸 수 있다. 반대로 꼭 짚을 한계도 있다. 상판 3.5cm 미만에는 안 맞는다.'
    },
    {
      label: 'NIKL §19-4 Downshift & reading §1 internal pipeline jargon leak (`로컬 검토 단계`)',
      text: '실시간 가격과 재고는 로컬 검토 단계에서 단정하지 않으니 판매처 표기를 마지막에 대조하는 편이 안전하다.'
    },
    {
      label: 'CORE.md §6.1 unverified-identity certainty self-contradiction (`기준 모델은 ... 미확인`, `모델·옵션은 모델 미확인입니다`, `미확인 사양`, `((...))`)',
      text: '결제 전 맞춰 볼 모델·옵션은 모델 미확인입니다. 겉모습이 닮은 상품이 많아서 모델 미확인 사양인지부터 구분해 봤어요.'
    },
    {
      label: 'Single-line `[광고]` + >200-char wall-of-text must NOT be wiped by `[광고]` stripper (`BF-1a`)',
      text:
        '[광고] 이 게시물은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다. ' +
        '설거지할 때마다 상판으로 물이 튀는 집이라면 상판 두께와 수전 간섭 폭을 먼저 재보고 비교해 보세요. '.repeat(5)
    },
    {
      label: 'Precomposed `ㄴ`-adnominal post-hoc `~고른 이유다` (`NBR-1`)',
      text: '비슷한 외형 제품 사이에서 이 모델을 고른 이유다.'
    },
    {
      label: 'style §2.1 prose em-dash `—`',
      text: '상판 3.5cm 미만에서는 장착이 어렵습니다 — 이 조건부터 먼저 봅니다.'
    }
  ];

  for (const sample of knownBadSamples) {
    const res = detectKoreanAiSlop(sample.text);
    assert.equal(res.detected, true, `Expected detectKoreanAiSlop to catch: ${sample.label}`);
    const guard = runGuardianChecks({
      drafts: [{ id: 'bad-1', text: sample.text, claimIds: ['claim-identity'] }],
      matchState: 'exact',
      verifiedClaimIds: ['claim-identity'],
      mediaRightsResolved: true,
      ...(sample.text.startsWith('[광고]')
        ? {
            affiliate: true,
            disclosure: '[광고] 이 게시물은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.'
          }
        : {})
    });
    assert.equal(guard.decision, 'revise', `Expected Guardian revise on: ${sample.label}`);
    assert.ok(guard.revisionRequests.some((r) => r.ruleId === RULE_IDS.KOREAN_AI_SLOP));
  }

  // `stays-quiet` negative-routing protections (`BF-1b`, `BF-1c`, `NBR-1`)
  const body155Chars =
    '설거지할 때마다 상판 앞쪽과 옷소매로 물이 튀는 주방이라면 먼저 싱크대 테두리 폭이 3.5cm 이상이고 수전 주변 간섭이 없는지 자로 재어 보세요. 이 치수만 맞으면 별도 타공 없이 클립으로 끼워 두고 안 쓸 때는 반으로 접어 서랍에 보관할 수 있습니다.';
  assert.ok([...body155Chars].length > 135 && [...body155Chars].length <= 165);
  const paragraphPushedOver200OnlyByDisclaimers =
    `${body155Chars} 이슈 속 원본과 같은 제품이 아니라 비슷한 대체 후보입니다. 직접 써본 기록이 없으므로 공개 사양과 확인 자료만 놓고 정리했습니다.`;
  assert.ok([...paragraphPushedOver200OnlyByDisclaimers].length > 200);

  const benignSamples = [
    '설치 가능 조건과 호환 가능 환경, 필터 교체 필요 시점을 먼저 맞춰 보세요.\n상판 3.5cm 미만에서는 장착에 한계가 있습니다.',
    '[광고] 이 게시물은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.\n무아스 접이식 싱크가드(MG-S2, 화이트 (50cm) (2개입))는 타공 없이 상판에 끼워 씁니다.\n제조사에서 1년 무상 보증을 제공하며 전용 파우치를 제공합니다. 카드 #001',
    '바이럴 수납 신박템 (모델 미확인)은 아직 정확한 브랜드와 모델 번호가 특정되지 않았습니다.\n구매 링크를 찾기 전에 판매처 상세표의 치수부터 대조해 보세요.',
    '이슈 속 원본과 같은 제품이 아니라 비슷한 대체 후보입니다.\n흡착식이 아니라 클립 거치식입니다.',
    '두 모델을 함께 비교한 건 같은 이유다. 가격보다 설치 폭이 다른 이유다.',
    paragraphPushedOver200OnlyByDisclaimers
  ];

  for (const text of benignSamples) {
    const slop = detectKoreanAiSlop(text);
    assert.equal(slop.detected, false, `Unexpected false positive (${slop.reasons.join(' | ')}) on:\n${text}`);
  }
});

test('Morphological conjugation, 하다-adjectives, particle-safe 불가, brand-only vs 모델 미확인, >500 multi-tail wrapping, and fail-closed check_prose.py parity (BF-2..5, NBR-2..3)', async () => {
  // 1. `하다`-adjectives (`~하다` in plain, NEVER `*~한다`), general `합쇼체`/`해요체`/`해라체`, and imperatives (`BF-3`)
  assert.equal(formatPointAsSentence('수납공간이 넓습니다', DRAFT_TONES.PLAIN), '수납공간이 넓다.');
  assert.equal(formatPointAsSentence('설치가 간편합니다', DRAFT_TONES.PLAIN), '설치가 간편하다.');
  assert.equal(formatPointAsSentence('호환이 가능해요', DRAFT_TONES.PLAIN), '호환이 가능하다.');
  assert.equal(formatPointAsSentence('유격이 적어요', DRAFT_TONES.PLAIN), '유격이 적다.');
  assert.equal(
    formatPointAsSentence('설치가 간편하다', DRAFT_TONES.POLITE, { politeStyle: 'hapsho' }),
    '설치가 간편합니다.'
  );
  assert.equal(
    formatLimitationForTone('비규격 수전에서는 유격이 생깁니다', DRAFT_TONES.PLAIN).sentence,
    '비규격 수전에서는 유격이 생긴다.'
  );
  assert.equal(
    formatLimitationForTone('비규격 수전에는 유격이 생긴다', DRAFT_TONES.POLITE).sentence,
    '비규격 수전에는 유격이 생깁니다.'
  );
  assert.equal(
    formatLimitationForTone('장착이 불가능해요', DRAFT_TONES.PLAIN).sentence,
    '장착이 불가능하다.'
  );
  assert.equal(
    formatLimitationForTone('수납공간이 부족합니다', DRAFT_TONES.PLAIN).sentence,
    '수납공간이 부족하다.'
  );
  assert.equal(
    formatLimitationForTone('비규격 수전에서는 유격이 생겨요', DRAFT_TONES.PLAIN).sentence,
    '비규격 수전에서는 유격이 생긴다.'
  );
  assert.equal(
    formatLimitationForTone('구매 전 치수를 꼭 맞춰 보세요', DRAFT_TONES.PLAIN).sentence,
    '구매 전 치수를 꼭 맞춰 봐야 한다.'
  );
  // Round 2 morphological edge cases: `-(으)세요`, `-죠`, `-는다 -> 아요/어요` vowel harmony, monosyllabic/disyllabic `하다`-adjectives, & `ㄹ`/`ㅣ`-stem adjectives
  assert.equal(
    formatLimitationForTone('젖은 행주로 가볍게 닦으세요', DRAFT_TONES.PLAIN).sentence,
    '젖은 행주로 가볍게 닦아야 한다.'
  );
  assert.equal(
    formatLimitationForTone('젖은 행주로 가볍게 닦으세요', DRAFT_TONES.POLITE).sentence,
    '젖은 행주로 가볍게 닦으세요.'
  );
  assert.equal(formatPointAsSentence('직접 끼워 보세요', DRAFT_TONES.PLAIN), '직접 끼워 봐야 한다.');
  assert.equal(formatPointAsSentence('고정이 단단하죠', DRAFT_TONES.PLAIN), '고정이 단단하다.');
  assert.equal(formatPointAsSentence('물때가 잘 끼지 않는다', DRAFT_TONES.POLITE), '물때가 잘 끼지 않아요.');
  assert.equal(formatPointAsSentence('설거지 물튐을 잘 막는다', DRAFT_TONES.POLITE), '설거지 물튐을 잘 막아요.');
  assert.equal(formatPointAsSentence('표준 배수구에 잘 맞는다', DRAFT_TONES.POLITE), '표준 배수구에 잘 맞아요.');
  assert.equal(formatLimitationForTone('수압이 약합니다', DRAFT_TONES.PLAIN).sentence, '수압이 약하다.');
  assert.equal(formatLimitationForTone('진동과 소음이 심합니다', DRAFT_TONES.PLAIN).sentence, '진동과 소음이 심하다.');
  assert.equal(formatPointAsSentence('세척이 편합니다', DRAFT_TONES.PLAIN), '세척이 편하다.');
  assert.equal(formatPointAsSentence('조립이 간단합니다', DRAFT_TONES.PLAIN), '조립이 간단하다.');
  assert.equal(formatPointAsSentence('자력이 강합니다', DRAFT_TONES.PLAIN), '자력이 강하다.');
  assert.equal(
    formatPointAsSentence('전선 길이가 길다', DRAFT_TONES.POLITE, { politeStyle: 'hapsho' }),
    '전선 길이가 깁니다.'
  );
  assert.equal(formatLimitationForTone('배수 속도가 느려요', DRAFT_TONES.PLAIN).sentence, '배수 속도가 느리다.');
  assert.equal(formatLimitationForTone('절단면 마감이 거칩니다', DRAFT_TONES.PLAIN).sentence, '절단면 마감이 거칠다.');
  assert.equal(formatLimitationForTone('배수가 더딥니다', DRAFT_TONES.PLAIN).sentence, '배수가 더디다.');
  assert.equal(formatPointAsTag('물줄기 각도를 자유롭게 조절해요'), '물줄기 각도를 자유롭게 조절');
  assert.equal(
    formatLimitationForTone('고온 세척 시 변형에 주의하세요', DRAFT_TONES.PLAIN).tag,
    '고온 세척 시 변형 주의'
  );

  // Overlong (`> 96`-char) two-sentence `rawLimitation` in `plain` mode must not leak polite endings or `… 조건은` (`BF-3.5`)
  const overlongLim = formatLimitationForTone(
    '상판 테두리 두께가 3.5cm 미만이거나 하부 걸림턱이 있는 싱크대에는 장착이 어렵습니다. 또한 대리석 라운드 마감 상판에서는 미끄러짐이 생길 수 있으니 구매 전 치수를 꼭 확인하세요.',
    DRAFT_TONES.PLAIN
  );
  assert.doesNotMatch(overlongLim.sentence, POLITE_LEAK_RX);
  assert.doesNotMatch(overlongLim.sentence, /…\s*조건은/);

  // 2. Particle-safe `불가` / `호환 불가` / `장착 불가` (`BF-4`)
  assert.equal(
    formatLimitationForTone('배터리 자가 교체 불가', DRAFT_TONES.POLITE).sentence,
    '배터리 자가 교체는 불가합니다.'
  );
  assert.equal(
    formatLimitationForTone('필터 분리 불가', DRAFT_TONES.PLAIN).sentence,
    '필터 분리는 불가하다.'
  );
  assert.equal(
    formatLimitationForTone('호환 불가', DRAFT_TONES.POLITE).sentence,
    '타 규격과는 호환되지 않습니다.'
  );
  assert.equal(
    formatLimitationForTone('비규격 수전은 호환 불가', DRAFT_TONES.POLITE).sentence,
    '비규격 수전은 호환되지 않습니다.'
  );
  assert.equal(
    formatLimitationForTone('타공 없이 설치 불가', DRAFT_TONES.PLAIN).sentence,
    '타공 없이 설치할 수 없다.'
  );
  assert.equal(
    formatLimitationForTone('어린이 단독 사용 불가', DRAFT_TONES.POLITE).sentence,
    '어린이 단독으로는 쓸 수 없습니다.'
  );

  // 3. `CORE.md` §6.1 brand-only & `model: '모델 미확인'` identity separation (`BF-5`)
  const brandOnlyId = resolveCandidateIdentity({
    name: '무아스 접이식 싱크가드 (모델 미확인)',
    brand: '무아스',
    model: '',
    variant: ''
  });
  assert.equal(brandOnlyId.hasVerifiedSpec, false);
  assert.equal(brandOnlyId.hasBrandOnly, true);

  const placeholderModelId = resolveCandidateIdentity({
    name: '바이럴 수납 신박템',
    brand: '',
    model: '모델 미확인',
    variant: '미특정'
  });
  assert.equal(placeholderModelId.hasVerifiedSpec, false);
  assert.equal(placeholderModelId.hasBrandOnly, false);

  // 4. Full candidate matrix: seed candidates + verified + brand-only + `model: '모델 미확인'` + overlong multi-tail (`BF-2`)
  const state = createInitialApplicationState();
  const candidatesToAudit = [
    ...state.candidates,
    {
      name: '무아스 접이식 싱크가드 (모델 미확인)',
      brand: '무아스',
      model: '',
      variant: '',
      readerValue: '타공 없이 설거지 물튐 차단',
      verifiedPros: ['물줄기 각도를 자유롭게 조절해요', '수납공간이 넓습니다'],
      verifiedLimitation: '다만 고온 세척 시 변형에 주의하세요',
      personalUse: 'not_confirmed',
      affiliate: false
    },
    {
      name: '바이럴 수납 신박템',
      brand: '',
      model: '모델 미확인',
      variant: '',
      readerValue: '',
      verifiedPros: [],
      verifiedLimitation: '호환 불가',
      personalUse: 'not_confirmed',
      affiliate: false
    },
    {
      name: '스테인리스 와이드 접이식 싱크대 물튐 방지 가드',
      brand: '키친랩스튜디오',
      model: 'KLS-SINK-2026-WIDE',
      variant: '304 무광 실버 65cm 2단 클립형 패키지',
      readerValue:
        '설거지할 때마다 싱크대 앞쪽 상판과 바닥으로 물이 튀어 행주를 반복해서 빨아야 하는 주방 환경에서 물튐 반경을 줄이는 용도 '.repeat(2),
      verifiedPros: [
        '별도 타공이나 접착제 시공 없이 싱크대 상판 테두리에 클립을 끼워 바로 고정하고 위치를 옮길 수 있음',
        '조리 공간을 넓게 써야 할 때는 반으로 접어 서랍이나 싱크대 하부장 틈새에 세워 보관 가능'
      ],
      verifiedLimitation:
        '상판 테두리 두께가 3.5cm 미만이거나 하부 걸림턱이 돌출된 비규격 싱크대에서는 클립 장착이 어렵습니다',
      personalUse: 'not_confirmed',
      affiliate: true
    }
  ];

  const proseBlocks = [];
  for (const cand of candidatesToAudit) {
    const idInfo = resolveCandidateIdentity(cand);
    const angles = buildKoreanStrategyAngles(cand);
    assert.equal(angles.length, 4);
    for (const angle of angles) {
      assert.doesNotMatch(angle.hook, /—|로컬\s*검토\s*단계|식별\s*기준은|모델\s*미확인입니다|모델·옵션은\s*무아스입니다/);
      proseBlocks.push(angle.hook, angle.readerPromise, angle.limitation);
    }

    for (const tone of [DRAFT_TONES.POLITE, DRAFT_TONES.PLAIN]) {
      const isPlain = tone === DRAFT_TONES.PLAIN;
      const drafts = buildKoreanDraftTexts(cand, {
        tone,
        // Deliberately omit trailing `\n` on one case to prove `normalizedPrefix` safety (`BF-2.2`)
        offsetZeroPrefix: cand.affiliate
          ? '[광고] 이 게시물은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.'
          : '',
        attributedReportNote: cand.affiliate
          ? (isPlain ? '공개 보도에 소개된 사양 범위만 참고한다.' : '공개 보도에 소개된 사양 범위만 참고합니다.')
          : '',
        substituteNotice: cand.affiliate
          ? (isPlain ? '이 링크는 같은 제품이 아니라 비슷한 대체 후보이다.' : '이 링크는 같은 제품이 아니라 비슷한 대체 후보입니다.')
          : '',
        identityCaveat: cand.affiliate
          ? (isPlain ? '판매 페이지와 동일 제품인지는 아직 단정하지 않는다.' : '판매 페이지와 동일 제품인지는 아직 단정하지 않습니다.')
          : '',
        showcasePointer: cand.affiliate
          ? (isPlain
              ? '상세 검증 스펙과 한계 정리는 프로필 쇼케이스 #001 카드에 묶어 두었다.'
              : '상세 검증 스펙과 한계 정리는 프로필 쇼케이스 #001 카드에서 확인하세요.')
          : ''
      });
      assert.equal(drafts.length, 4);

      for (let i = 0; i < drafts.length; i += 1) {
        const text = drafts[i];
        assert.ok([...text].length <= 500, `Draft exceeded 500 code points (${[...text].length}):\n${text}`);
        assert.doesNotMatch(text, /다만\s+다만/);

        const slop = detectKoreanAiSlop(text);
        assert.equal(slop.detected, false, `Unexpected slop (${slop.reasons.join(' | ')}) in:\n${text}`);

        const bodyWithoutDisclosure = cand.affiliate ? text.split('\n').slice(1).join('\n') : text;
        for (const para of bodyWithoutDisclosure.split('\n').map((l) => l.trim()).filter(Boolean)) {
          assert.ok([...para].length <= 200, `Paragraph exceeded 200 code points (${[...para].length}):\n${para}`);
        }
        if (isPlain) {
          assert.doesNotMatch(bodyWithoutDisclosure, POLITE_LEAK_RX);
        }
        if (!idInfo.hasVerifiedSpec) {
          assert.doesNotMatch(text, /모델·옵션:\s*(?:무아스|모델\s*미확인)|사양인지부터|기준\s*(?:모델|사양)은/);
          assert.doesNotMatch(text, /\(\([^)]+\)\)/);
        }
        for (let j = i + 1; j < drafts.length; j += 1) {
          assert.ok(textSimilarity(drafts[i], drafts[j]) < 0.80);
        }
        proseBlocks.push(
          stripMandatoryDisclaimers(bodyWithoutDisclosure)
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean)
            .join('\n\n')
        );
      }

      const guard = runGuardianChecks({
        drafts: drafts.map((t, idx) => ({
          id: `d-${idx + 1}`,
          text: t,
          claimIds: ['claim-identity'],
          disclosure: cand.affiliate
            ? '[광고] 이 게시물은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.'
            : ''
        })),
        matchState: cand.affiliate ? 'substitute' : 'exact',
        verifiedClaimIds: ['claim-identity'],
        mediaRightsResolved: true,
        affiliate: Boolean(cand.affiliate),
        disclosure: cand.affiliate
          ? '[광고] 이 게시물은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.'
          : ''
      });
      assert.equal(guard.decision, 'pass', `Guardian failed (${JSON.stringify(guard.revisionRequests)})`);
    }
  }

  // 5. Fail-closed cross-check against `storm-credit/novel-writing-skills` `check_prose.py` (`NBR-3`)
  const sharedCheckProse = 'C:\\ProjectS\\novel-writing-skills\\tools\\check_prose.py';
  if (existsSync(sharedCheckProse)) {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'ts-novelist-prose-'));
    try {
      const samplePath = path.join(tmpDir, 'generated_drafts.md');
      await writeFile(samplePath, `${proseBlocks.join('\n\n')}\n`, 'utf8');
      const py = spawnSync('python', ['-X', 'utf8', sharedCheckProse, samplePath, '--genre', 'modern'], {
        encoding: 'utf8'
      });
      assert.ifError(py.error);
      assert.equal(py.status, 0, `check_prose.py exited non-zero:\n${py.stdout}\n${py.stderr}`);
      assert.doesNotMatch(py.stdout, /\[WARN\]|\[FAIL\]/, `check_prose.py reported warnings/failures:\n${py.stdout}`);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  }
});

test('HTTP E2E (`sqlite` & `json`): generated drafts pass Novelist Guardian gate while manually injected broken slot/jargon copy triggers Guardian revise', async () => {
  const modes = isNodeSqliteAvailable() ? ['sqlite', 'json'] : ['json'];
  for (const storageMode of modes) {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), `ts-slice-l-${storageMode}-`));
    const srv = await startTestServer({
      dataDir: tempDir,
      storageMode
    });
    try {
      const cmd = async (requestId, command, candidateId, expectedRevision, payload = {}) => {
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

      const added = await cmd(`l-add-${storageMode}`, 'add_manual_candidate', null, null, {
        name: '실리콘 회전 수전 연장 탭',
        whyNow: '세면대 수전 각도 조절 문의가 잦은 욕실용품',
        readerValue: '세면대 높이가 낮은 욕실에서 물줄기 각도를 빠르게 맞출 수 있음'
      });
      assert.equal(added.status, 200);
      let cand = added.body.today.candidates.find((c) => c.id === added.body.candidateId);
      assert.ok(cand);

      const ver = await cmd(`l-ver-${storageMode}`, 'request_verification', cand.id, cand.revision, {
        brand: '아쿠아탭',
        model: 'AT-24',
        variant: '크롬 24mm 표준형',
        sourceRef: 'https://brand.example/at-24',
        sourceOrigin: 'manufacturer_spec',
        corroborationRef: 'https://review.example/at-24',
        corroborationOrigin: 'independent_review',
        mediaRights: 'not_required',
        personalUse: 'not_confirmed',
        verifiedPros: ['별도 공구 불필요', '2단 수압 전환 가능'],
        verifiedLimitation: '비규격 일체형 사각 수전 장착 불가',
        affiliate: false
      });
      assert.equal(ver.status, 200);
      cand = ver.body.today.candidates.find((c) => c.id === cand.id);

      const strat = await cmd(`l-strat-${storageMode}`, 'request_strategies', cand.id, cand.revision);
      assert.equal(strat.status, 200);
      cand = strat.body.today.candidates.find((c) => c.id === cand.id);

      const drafts = await cmd(`l-drafts-${storageMode}`, 'request_drafts', cand.id, cand.revision, { tone: 'plain' });
      assert.equal(drafts.status, 200);
      cand = drafts.body.today.candidates.find((c) => c.id === cand.id);
      for (const d of cand.drafts) {
        assert.doesNotMatch(d.text, POLITE_LEAK_RX);
      }

      const guardPass = await cmd(`l-guard-pass-${storageMode}`, 'run_guardian', cand.id, cand.revision);
      assert.equal(guardPass.status, 200);
      cand = guardPass.body.today.candidates.find((c) => c.id === cand.id);
      assert.equal(cand.guardian.decision, 'pass');

      const edited = await cmd(`l-edit-bad-${storageMode}`, 'edit_draft', cand.id, cand.revision, {
        draftId: 'draft-1',
        text: '물튐이 잦은 집에서 설치 조건을 빠르게 비교할 수 있음 고민이 있는 환경이라면 후보에 둘 만합니다. 반대로 꼭 짚을 한계도 있습니다. 로컬 검토 단계에서 단정하지 않습니다.'
      });
      assert.equal(edited.status, 200);
      cand = edited.body.today.candidates.find((c) => c.id === cand.id);

      const guardRevise = await cmd(`l-guard-revise-${storageMode}`, 'run_guardian', cand.id, cand.revision);
      assert.equal(guardRevise.status, 200);
      cand = guardRevise.body.today.candidates.find((c) => c.id === cand.id);
      assert.equal(cand.guardian.decision, 'revise');
      assert.ok(cand.guardian.revisionRequests.some((r) => r.ruleId === RULE_IDS.KOREAN_AI_SLOP));
    } finally {
      await srv.close();
      await rm(tempDir, { recursive: true, force: true });
    }
  }
});
