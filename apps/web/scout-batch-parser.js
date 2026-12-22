// Pure zero-dependency fail-closed Scout batch observation parser (`Slice P`).
// Supports human line/pipe paste (`제품명 | 출처1 | 출처2 | 브랜드:...`) and strict JSON array paste,
// blocking prototype-pollution keys and enforcing a closed 18-key JSON (17-key line) discovery allowlist before HTTP dispatch.

export const MAX_SCOUT_BATCH_ITEMS = 25;

export const SCOUT_SIGNAL_PRESETS = Object.freeze({
  practical_verified: Object.freeze({
    id: 'practical_verified',
    labelKo: '실용·시연 확인됨 (권장 · 6신호 82~88점)',
    signals: Object.freeze({
      problemClarity: 86,
      demoPotential: 88,
      practicalUtility: 86,
      novelty: 76,
      purchaseIntent: 82,
      audienceFit: 85
    }),
    flags: Object.freeze({})
  }),
  early_review: Object.freeze({
    id: 'early_review',
    labelKo: '초기 관찰 메모 (보류 검토선 · 6신호 62~66점)',
    signals: Object.freeze({
      problemClarity: 64,
      demoPotential: 66,
      practicalUtility: 64,
      novelty: 68,
      purchaseIntent: 62,
      audienceFit: 64
    }),
    flags: Object.freeze({})
  }),
  gimmick_suspect: Object.freeze({
    id: 'gimmick_suspect',
    labelKo: '신기함 위주 기믹 의심 (실용 30점 · 자동 탈락 검증)',
    signals: Object.freeze({
      problemClarity: 35,
      demoPotential: 84,
      practicalUtility: 30,
      novelty: 92,
      purchaseIntent: 30,
      audienceFit: 40
    }),
    flags: Object.freeze({ gimmickOnly: true })
  })
});

export const SCOUT_BATCH_SAMPLES = Object.freeze({
  practical_duo: [
    '실리콘 배수구 트랩 역류방지 캡 | 브랜드: DrainGuard | 모델: DG-20 | 옵션: 표준 75mm | 출처1: https://drainguard.example/spec/dg20 | 출처2: https://smartstore.naver.com/drainguard/products/20 | 왜지금: 장마철 욕실 배수구 냄새·벌레 차단 질문 급증 | 한계: 비규격 일체형 배수구에는 장착 불가',
    '접이식 스테인리스 냄비 뚜껑 거치대 | 브랜드: KitchenFold | 모델: KF-12 | 옵션: 슬림형 | 출처1: https://kitchenfold.example/kf12 | 출처2: https://smartstore.naver.com/kitchenfold/products/12 | 왜지금: 좁은 조리대 국자·뚜껑 동시 거치 전후 시연 명확 | 한계: 지름 32cm 이상 대형 웍 뚜껑은 거치 각도 확인 필요'
  ].join('\n'),
  mixed_triage: [
    '실리콘 배수구 트랩 역류방지 캡 | 브랜드: DrainGuard | 모델: DG-20 | 옵션: 표준 75mm | 출처1: https://drainguard.example/spec/dg20 | 출처2: https://smartstore.naver.com/drainguard/products/20 | 왜지금: 장마철 욕실 배수구 냄새·벌레 차단 질문 급증 | 한계: 비규격 일체형 배수구에는 장착 불가',
    '자석 부착 현관 택배 박스 안전 커터 | 브랜드: SafeCut | 모델: SC-09 | 옵션: 세라믹날 차콜 | 출처1: https://safecut.example/sc09 | 출처2: https://smartstore.naver.com/safecut/products/09 | 왜지금: 현관문 부착 3초 개봉 시연 및 날 교체 질문 다수 | 한계: 알루미늄·목재 현관문에는 자석 부착 불가',
    'LED 무지개 불빛 장식용 가짜 수도꼭지 | 출처1: note:viral-clip-1 | 출처2: note:listing-1 | 기믹: 예 | 신호: 25,85,20,94,25,35',
    '무출처 단편 관찰 메모 아이템'
  ].join('\n')
});

const FORBIDDEN_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const SIGNAL_KEYS = Object.freeze([
  'problemClarity',
  'demoPotential',
  'practicalUtility',
  'novelty',
  'purchaseIntent',
  'audienceFit'
]);
const ALLOWED_FLAGS = Object.freeze([
  'gimmickOnly',
  'overSaturated',
  'rightsRisk',
  'healthClaimRisk',
  'weakEvidence',
  'identityRisk'
]);
// Closed non-upload discovery media-rights allowlist: untrusted batch paste cannot pre-assert `owned` / `licensed` upload rights
const SAFE_BATCH_DISCOVERY_MEDIA_RIGHTS = new Set([
  'not_required',
  'analysis_only',
  'platform_embed_only',
  'link_only',
  'unknown',
  'prohibited'
]);

function trimClean(val, max = 1200) {
  return String(val ?? '').replace(/\u0000/g, '').trim().slice(0, max);
}

function normalizeBatchMediaRights(rawVal) {
  const cleaned = trimClean(rawVal || 'not_required', 32);
  return SAFE_BATCH_DISCOVERY_MEDIA_RIGHTS.has(cleaned) ? cleaned : 'not_required';
}

/**
 * Scan raw JSON text for `"__proto__"`, `"constructor"`, or `"prototype"` property keys
 * BEFORE `JSON.parse` (since V8 `JSON.parse` turns `"__proto__": {...}` into a prototype setter
 * hidden from `Object.keys` unless checked on the raw token stream).
 */
function containsForbiddenJsonPropertyKey(rawJson) {
  let inString = false;
  let escaped = false;
  let tokenStart = -1;
  for (let i = 0; i < rawJson.length; i += 1) {
    const ch = rawJson[i];
    if (inString) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        const rawLiteral = rawJson.slice(tokenStart, i + 1);
        inString = false;
        let j = i + 1;
        while (j < rawJson.length && /\s/.test(rawJson[j])) j += 1;
        if (rawJson[j] === ':') {
          let decodedKey = '';
          try {
            decodedKey = JSON.parse(rawLiteral);
          } catch {
            decodedKey = rawLiteral.slice(1, -1);
          }
          if (FORBIDDEN_PROTO_KEYS.has(decodedKey)) return decodedKey;
        }
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      tokenStart = i;
    }
  }
  return null;
}

/**
 * Strict JSON signal value validator (`B1`): requires an actual finite number in `[0, 100]`
 * (rejecting `null`, booleans, `""`, arrays, NaN, `< 0`, and `> 100` fail-closed).
 */
function parseStrictJsonSignal(val) {
  if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > 100) return null;
  return Math.round(val);
}

/**
 * Strict human-line signal token validator (`B1`): requires non-empty unsigned decimal digits in `[0, 100]`
 * (rejecting empty tokens `""` in `90,,88`, negatives, words, and `> 100` fail-closed).
 */
function parseStrictLineSignalToken(rawToken) {
  const token = String(rawToken ?? '').trim();
  if (!/^\d+(?:\.\d+)?$/.test(token)) return null;
  const n = Number(token);
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return Math.round(n);
}

function sanitizeSignalsObject(rawSignals) {
  if (rawSignals === undefined) return null;
  if (rawSignals === null || typeof rawSignals !== 'object' || Array.isArray(rawSignals)) {
    return { errorKey: 'signals' };
  }
  for (const rawKey of Object.keys(rawSignals)) {
    if (!SIGNAL_KEYS.includes(rawKey)) {
      return { errorKey: rawKey };
    }
  }
  const out = {};
  for (const key of SIGNAL_KEYS) {
    if (Object.hasOwn(rawSignals, key)) {
      const strictNum = parseStrictJsonSignal(rawSignals[key]);
      if (strictNum === null) return { errorKey: key };
      out[key] = strictNum;
    }
  }
  return out;
}

function sanitizeFlagsObject(rawFlags) {
  if (!rawFlags || typeof rawFlags !== 'object' || Array.isArray(rawFlags)) return {};
  const out = {};
  for (const key of ALLOWED_FLAGS) {
    if (Object.hasOwn(rawFlags, key) && Boolean(rawFlags[key])) {
      out[key] = true;
    }
  }
  return out;
}

function sanitizeScoutObservationObject(rawItem, index) {
  if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
    return {
      ok: false,
      code: 'invalid_item_shape',
      messageKo: `${index + 1}번째 항목이 객체 형식이 아닙니다. 각 관찰 후보는 제품명(name)을 포함한 항목이어야 합니다.`
    };
  }
  const name = trimClean(rawItem.name, 160);
  if (!name) {
    return {
      ok: false,
      code: 'missing_item_name',
      messageKo: `${index + 1}번째 항목에 제품명(name)이 비어 있습니다. 제품명을 입력해 주세요.`
    };
  }

  const sanitizedSignals = sanitizeSignalsObject(rawItem.signals);
  if (sanitizedSignals && 'errorKey' in sanitizedSignals) {
    return {
      ok: false,
      code: 'invalid_signal_number',
      messageKo: `${index + 1}번째 항목(${name})의 신호 점수(${sanitizedSignals.errorKey})는 0~100 사이 숫자 객체여야 합니다.`
    };
  }

  // Closed 18-key JSON (17-key line) discovery allowlist — drops any unlisted privilege/budget/commercial/state-elevation keys
  const item = {
    name,
    brand: trimClean(rawItem.brand, 120),
    model: trimClean(rawItem.model, 120),
    variant: trimClean(rawItem.variant, 160),
    sourceRef: trimClean(rawItem.sourceRef, 1200),
    sourceOrigin: trimClean(rawItem.sourceOrigin, 120),
    corroborationRef: trimClean(rawItem.corroborationRef, 1200),
    corroborationOrigin: trimClean(rawItem.corroborationOrigin, 120),
    whyNow: trimClean(rawItem.whyNow, 300),
    readerValue: trimClean(rawItem.readerValue, 300),
    verifiedLimitation: trimClean(rawItem.verifiedLimitation, 240),
    lane: trimClean(rawItem.lane || 'practical-novel', 80),
    mediaRights: normalizeBatchMediaRights(rawItem.mediaRights),
    flags: sanitizeFlagsObject(rawItem.flags),
    blockedCategory: Boolean(rawItem.blockedCategory)
  };
  if (Array.isArray(rawItem.sourceRefs)) {
    item.sourceRefs = rawItem.sourceRefs.map((v) => trimClean(v, 1200)).filter(Boolean).slice(0, 6);
  }
  if (sanitizedSignals && Object.keys(sanitizedSignals).length > 0) {
    item.signals = sanitizedSignals;
  }
  if (rawItem.identityConfidence !== undefined && rawItem.identityConfidence !== null && rawItem.identityConfidence !== '') {
    const ic = rawItem.identityConfidence;
    if (typeof ic !== 'number' || !Number.isFinite(ic) || ic < 0 || ic > 1) {
      return {
        ok: false,
        code: 'invalid_identity_confidence',
        messageKo: `${index + 1}번째 항목(${name})의 identityConfidence 값은 0~1 사이 숫자여야 합니다.`
      };
    }
    item.identityConfidence = ic;
  }
  return { ok: true, item };
}

function parseTruthyKo(val) {
  return /^(true|1|yes|y|예|네|기믹|차단)$/iu.test(String(val ?? '').trim());
}

/**
 * Distinguish Korean bracketed brand product lines (`[무아스] 자동 손세정기 | ...`) from JSON payloads (`[...]`, `{...}`).
 */
function looksLikeJsonPayload(uncommentedText) {
  if (uncommentedText.startsWith('{')) return true;
  if (!uncommentedText.startsWith('[')) return false;
  // A Korean bracketed brand prefix (`[무아스] 제품명...` or `[무아스]제품명...`) has no quotes/braces/colons inside `[...]` and is followed by non-JSON product text
  if (/^\[[^[\]{}":,\r\n]{1,40}\]\s*[가-힣A-Za-z0-9(]/u.test(uncommentedText)) {
    return false;
  }
  return true;
}

function parseHumanObservationLine(line, lineIndex, preset) {
  if (/^(?:\[\s*\{|\{\s*"|\[\s*\])/u.test(line)) {
    return {
      ok: false,
      code: 'invalid_json',
      messageKo: `${lineIndex + 1}번째 줄에 JSON 구문이 섞여 있습니다. 전체를 JSON 배열([...])로 입력하거나 줄바꿈(| 구분) 형식만 사용해 주세요.`
    };
  }
  const cleanedLine = line.replace(/^(?:[-•*]\s+|\d+[.)]\s+)/u, '').trim();
  const segments = cleanedLine.split('|').map((s) => s.trim()).filter(Boolean);
  const rawFirst = segments[0] ?? '';
  const firstNameMatch = rawFirst.match(/^(?:제품명?|상품명?|이름)\s*[:：]\s*(.+)$/iu);
  const name = trimClean(firstNameMatch ? firstNameMatch[1] : rawFirst, 160);
  if (!name || /^(브랜드|모델|옵션|출처1?|왜지금|신호)\s*[:：]/iu.test(rawFirst)) {
    return {
      ok: false,
      code: 'missing_item_name',
      messageKo: `${lineIndex + 1}번째 줄 맨 앞에 제품명을 먼저 적어 주세요 (예: 제품명 | 1차 출처 | 2차 출처).`
    };
  }

  let brand = '';
  let model = '';
  let variant = '';
  let sourceRef = '';
  let sourceOrigin = '';
  let corroborationRef = '';
  let corroborationOrigin = '';
  let whyNow = '';
  let readerValue = '';
  let verifiedLimitation = '';
  let mediaRights = 'not_required';
  let lane = 'practical-novel';
  let identityConfidence = undefined;
  let signals = { ...preset.signals };
  const flags = { ...preset.flags };
  let blockedCategory = false;
  const positional = [];

  for (let i = 1; i < segments.length; i += 1) {
    const seg = segments[i];
    const kv = seg.match(/^([가-힣A-Za-z0-9_]+)\s*[:：]\s*(.+)$/u);
    const keyLower = kv ? kv[1].toLowerCase() : '';
    const isUriScheme = ['http', 'https', 'note', 'fixture'].includes(keyLower);
    if (!kv || isUriScheme) {
      positional.push(seg);
      continue;
    }
    const val = kv[2].trim();
    if (['브랜드', '브랜드명', 'brand'].includes(keyLower)) brand = trimClean(val, 120);
    else if (['모델', '모델명', '품번', 'model'].includes(keyLower)) model = trimClean(val, 120);
    else if (['옵션', '규격', '변형', 'variant'].includes(keyLower)) variant = trimClean(val, 160);
    else if (['출처', '출처1', '1차출처', '근거1', 'sourceref'].includes(keyLower)) sourceRef = trimClean(val, 1200);
    else if (['출처1구분', '1차출처구분', 'sourceorigin'].includes(keyLower)) sourceOrigin = trimClean(val, 120);
    else if (['출처2', '2차출처', '교차출처', '근거2', 'corroborationref'].includes(keyLower)) corroborationRef = trimClean(val, 1200);
    else if (['출처2구분', '2차출처구분', 'corroborationorigin'].includes(keyLower)) corroborationOrigin = trimClean(val, 120);
    else if (['왜지금', '이유', '관찰이유', 'whynow'].includes(keyLower)) whyNow = trimClean(val, 300);
    else if (['가치', '독자가치', 'readervalue'].includes(keyLower)) readerValue = trimClean(val, 300);
    else if (['한계', '주의', '비추천', 'verifiedlimitation'].includes(keyLower)) verifiedLimitation = trimClean(val, 240);
    else if (['미디어권리', '권리', 'mediarights'].includes(keyLower)) mediaRights = normalizeBatchMediaRights(val);
    else if (['레인', '분류', 'lane'].includes(keyLower)) lane = trimClean(val, 80) || 'practical-novel';
    else if (['기믹', 'gimmick', 'gimmickonly'].includes(keyLower)) {
      if (parseTruthyKo(val)) flags.gimmickOnly = true;
      else delete flags.gimmickOnly;
    } else if (['차단', '차단카테고리', 'blockedcategory'].includes(keyLower)) {
      blockedCategory = parseTruthyKo(val);
    } else if (['신뢰도', '동일성신뢰도', 'identityconfidence'].includes(keyLower)) {
      if (!/^\d+(?:\.\d+)?$/.test(val)) {
        return {
          ok: false,
          code: 'invalid_identity_confidence',
          messageKo: `${lineIndex + 1}번째 줄(${name})의 신뢰도 값은 0~1 사이 소수(예: 0.85)로 입력해 주세요.`
        };
      }
      const ic = Number(val);
      if (!Number.isFinite(ic) || ic < 0 || ic > 1) {
        return {
          ok: false,
          code: 'invalid_identity_confidence',
          messageKo: `${lineIndex + 1}번째 줄(${name})의 신뢰도 값은 0~1 사이 소수(예: 0.85)로 입력해 주세요.`
        };
      }
      identityConfidence = ic;
    } else if (['신호', '점수', 'signals'].includes(keyLower)) {
      const rawTokens = val.split(',');
      const nums = rawTokens.map(parseStrictLineSignalToken);
      if (nums.length !== 6 || nums.some((n) => n === null)) {
        return {
          ok: false,
          code: 'invalid_signal_tuple',
          messageKo: `${lineIndex + 1}번째 줄(${name})의 신호는 쉼표로 구분된 0~100 숫자 6개(불편명확성,시연성,실용성,참신성,구매의도,적합성)여야 합니다.`
        };
      }
      signals = Object.fromEntries(SIGNAL_KEYS.map((k, idx) => [k, nums[idx]]));
    } else {
      positional.push(seg);
    }
  }

  let posIdx = 0;
  if (!sourceRef && positional[posIdx]) sourceRef = trimClean(positional[posIdx++], 1200);
  if (!corroborationRef && positional[posIdx]) corroborationRef = trimClean(positional[posIdx++], 1200);
  if (!whyNow && positional[posIdx]) whyNow = trimClean(positional[posIdx++], 300);

  const hasTwoSources = Boolean(sourceRef && corroborationRef);
  const resolvedIdentityConf = identityConfidence !== undefined
    ? identityConfidence
    : (brand && model && hasTwoSources ? 0.88 : hasTwoSources ? 0.78 : sourceRef ? 0.68 : 0);

  return {
    ok: true,
    item: {
      name,
      brand,
      model,
      variant,
      sourceRef,
      sourceOrigin,
      corroborationRef,
      corroborationOrigin,
      whyNow,
      readerValue,
      verifiedLimitation,
      mediaRights,
      lane,
      ...(resolvedIdentityConf > 0 ? { identityConfidence: resolvedIdentityConf } : {}),
      signals,
      flags,
      blockedCategory
    }
  };
}

/**
 * Parse operator-pasted Scout batch input fail-closed (`1..25` items).
 */
export function parseScoutBatchInput(rawInput, { signalPreset = 'practical_verified' } = {}) {
  if (!Object.hasOwn(SCOUT_SIGNAL_PRESETS, signalPreset)) {
    return {
      ok: false,
      code: 'invalid_signal_preset',
      messageKo: '선택한 관찰 신호 기준이 유효하지 않습니다. 기본 신호 기준을 다시 선택해 주세요.'
    };
  }
  const preset = SCOUT_SIGNAL_PRESETS[signalPreset];
  const rawLines = String(rawInput ?? '').replace(/\u0000/g, '').split(/\r?\n/);
  const uncommentedLines = rawLines
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#') && !l.startsWith('//'));
  const uncommentedText = uncommentedLines.join('\n').trim();

  if (!uncommentedText) {
    return {
      ok: false,
      code: 'empty_input',
      messageKo: '선별할 관찰 후보를 한 줄에 하나씩 입력하거나 예시 채우기 버튼을 눌러 주세요.'
    };
  }

  if (looksLikeJsonPayload(uncommentedText)) {
    const forbiddenKey = containsForbiddenJsonPropertyKey(uncommentedText);
    if (forbiddenKey) {
      return {
        ok: false,
        code: 'forbidden_prototype_key',
        messageKo: `보안상 허용되지 않는 JSON 키(${forbiddenKey})가 포함되어 일괄 입력을 차단했습니다.`
      };
    }
    let parsed;
    try {
      parsed = JSON.parse(uncommentedText);
    } catch {
      return {
        ok: false,
        code: 'invalid_json',
        messageKo: 'JSON 배열 형식이 올바르지 않습니다. 대괄호([...])와 따옴표를 확인하거나 줄바꿈(| 구분) 형식으로 입력해 주세요.'
      };
    }
    if (!Array.isArray(parsed)) {
      return {
        ok: false,
        code: 'invalid_json',
        messageKo: 'JSON 일괄 입력은 후보 배열([...]) 형식이어야 합니다.'
      };
    }
    if (parsed.length === 0) {
      return {
        ok: false,
        code: 'empty_input',
        messageKo: '비어 있는 배열입니다. 최소 1개 이상의 관찰 후보를 넣어 주세요.'
      };
    }
    if (parsed.length > MAX_SCOUT_BATCH_ITEMS) {
      return {
        ok: false,
        code: 'batch_limit_exceeded',
        messageKo: `한 번에 최대 ${MAX_SCOUT_BATCH_ITEMS}건까지만 선별할 수 있습니다(현재 ${parsed.length}건). 나누어 실행해 주세요.`
      };
    }
    const items = [];
    for (let i = 0; i < parsed.length; i += 1) {
      const checked = sanitizeScoutObservationObject(parsed[i], i);
      if (!checked.ok) return checked;
      items.push(checked.item);
    }
    return { ok: true, format: 'json', items };
  }

  if (uncommentedLines.length > MAX_SCOUT_BATCH_ITEMS) {
    return {
      ok: false,
      code: 'batch_limit_exceeded',
      messageKo: `한 번에 최대 ${MAX_SCOUT_BATCH_ITEMS}건까지만 선별할 수 있습니다(현재 ${uncommentedLines.length}줄). 25줄 이하로 나누어 실행해 주세요.`
    };
  }

  const items = [];
  for (let i = 0; i < uncommentedLines.length; i += 1) {
    const parsedLine = parseHumanObservationLine(uncommentedLines[i], i, preset);
    if (!parsedLine.ok) return parsedLine;
    items.push(parsedLine.item);
  }
  return { ok: true, format: 'lines', items };
}
