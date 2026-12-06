// Deterministic Korean phonetic josa combiner, Hangul inflection/tone converter,
// stateless structured spec-snippet identity parser, and `storm-credit/novel-writing-skills`
// (`CORE.md` §5.1·§6·§6.1, `NIKL` §§19–20, `style` §4.1) grounded 4-angle Korean Threads builder (`CONTENT_OUTPUT_SPEC.md` v1.4).
// Hydrates strictly from verified candidate/evidence fields — never inventing unverified specs or first-hand claims (`CLAUDE.md` §8).

export const DRAFT_TONES = Object.freeze({
  POLITE: 'polite',
  PLAIN: 'plain'
});

const TRAILING_WRAP_CHARS = /[\s)\]}>'"”’」』】]+$/u;
const UNVERIFIED_IDENTITY_TOKEN_RX = /(?:미확인|미특정|미상|불명|확인\s*전|확인\s*필요|^unknown$|^tbd$)/iu;

// Closed SI & commerce measurement unit phonetic table (`CONTENT_OUTPUT_SPEC.md` §1)
const UNIT_PHONETIC_SUFFIXES = [
  { suffix: 'mm', hasBatchim: false }, // 밀리미터
  { suffix: 'cm', hasBatchim: false }, // 센티미터
  { suffix: 'km', hasBatchim: false }, // 킬로미터
  { suffix: 'ml', hasBatchim: false }, // 밀리리터
  { suffix: 'kw', hasBatchim: false }, // 킬로와트
  { suffix: 'hz', hasBatchim: false }, // 헤르츠
  { suffix: 'gb', hasBatchim: false }, // 기가바이트
  { suffix: 'mb', hasBatchim: false }, // 메가바이트
  { suffix: 'tb', hasBatchim: false }, // 테라바이트
  { suffix: 'in', hasBatchim: false }, // 인치
  { suffix: 'kg', hasBatchim: true },  // 킬로그램 (ㅁ)
  { suffix: 'mg', hasBatchim: true }   // 밀리그램 (ㅁ)
];

const DIGIT_PHONETICS = {
  '0': { hasBatchim: true, isRieul: false },  // 영
  '1': { hasBatchim: true, isRieul: true },   // 일 (ㄹ)
  '2': { hasBatchim: false, isRieul: false }, // 이
  '3': { hasBatchim: true, isRieul: false },  // 삼
  '4': { hasBatchim: false, isRieul: false }, // 사
  '5': { hasBatchim: false, isRieul: false }, // 오
  '6': { hasBatchim: true, isRieul: false },  // 육
  '7': { hasBatchim: true, isRieul: true },   // 칠 (ㄹ)
  '8': { hasBatchim: true, isRieul: true },   // 팔 (ㄹ)
  '9': { hasBatchim: false, isRieul: false }  // 구
};

const ACTION_CAPABILITY_ROOTS =
  /(?:보관|수납|고정|설치|거치|장착|분리|세척|세탁|조절|조립|사용|교체|연결|충전|부착|탈부착|이동|회전|폴딩|차단|방지|확인|비교|연장|활용|청소|정리|건조|배수)$/u;

// Korean `하다`-adjectives (`형용사`): declarative `plain` form is `~하다` (never `*~한다`)
const HADA_ADJECTIVE_ROOT_RX =
  /(?:가능|불가|간편|편리|불편|편|간단|깔끔|투박|조잡|세밀|치밀|균일|적합|부적합|적절|부적절|안전|불안정|안정|불안|유리|불리|유용|부족|충분|불충분|중요|민감|위험|튼튼|견고|명확|불명확|분명|불분명|뚜렷|확실|불확실|동일|유사|비슷|저렴|단단|탄탄|짱짱|촘촘|매끈|유연|쾌적|불쾌|청결|용이|애매|불투명|복잡|단순|정확|부정확|필요|불필요|유효|무효|취약|약|강|심|민첩|조용|시끄럽|섬세|정밀|투명|선명|넉넉|협소|유독|각별|느슨|헐렁|뻑뻑|무난|적당|우수|양호|미흡|곤란|건조|습|촉촉|시원|따뜻|어색|답답|풍부|미미|탁월|출중|고급스럽|만족스럽|부담스럽|자연스럽|번거롭|까다롭)$/u;

// Consonant-stem processive verbs taking `-는다` in `plain` and `-습니다` in `polite`
const CONSONANT_PROCESSIVE_STEM_RX = /(?:남|붙|맞|막|잡|닫|받|찾|얻|뽑|꽂|닦|깎|씻|입|벗|신|참|감|담|삼|품|접|집|업|덮|엎|넣|놓|쌓|끊|않)$/u;

// Vowel-stem descriptive adjectives taking `-다` in `plain` and `[stem+ㅂ]니다` in `polite`
const VOWEL_ADJECTIVE_STEM_RX = /(?:^|\s|[이가은는도만])(?:크|비싸|싸|빠르|다르|고르|느리|더디|바쁘|나쁘|예쁘|기쁘|슬프|아프|고프)$/u;

// `ㄹ`-drop descriptive adjectives (`길다 <-> 깁니다`, `거칠다 <-> 거칩니다`, `가늘다 <-> 가늡니다`, `멀다 <-> 멉니다`, `둥글다 <-> 둥급니다`)
const RIEUL_DROP_OPEN_ADJECTIVES = [
  { rx: /(?:^|\s)기$/u, plainStem: '길' },
  { rx: /(?:^|\s)가느$/u, plainStem: '가늘' },
  { rx: /(?:^|\s)머$/u, plainStem: '멀' },
  { rx: /(?:^|\s)거치$/u, plainStem: '거칠' },
  { rx: /(?:^|\s)둥그$/u, plainStem: '둥글' }
];

const POLITE_TAIL_DETECT_RX =
  /(?:습니다|ㅂ니다|입니다|십니다|습니까|ㅂ니까|아요|어요|해요|돼요|워요|여요|셔요|세요|이에요|예요|지요|죠|나요|가요|까요|래요|게요|십시오|바랍니다)(?=[.?!]?$)/u;

function decomposeHangulChar(ch = '') {
  if (!ch) return null;
  const code = ch.charCodeAt(0);
  if (code < 0xac00 || code > 0xd7a3) return null;
  const offset = code - 0xac00;
  const jong = offset % 28;
  const jung = ((offset - jong) / 28) % 21;
  const cho = Math.floor(offset / (21 * 28));
  return { cho, jung, jong };
}

function composeHangulChar(cho, jung, jong = 0) {
  return String.fromCharCode(0xac00 + (cho * 21 + jung) * 28 + jong);
}

/**
 * Conjugate a Korean verb/adjective `stem` into its `-아/-어` infinitive (`해`, `돼`, `닦아`, `않아`, `막아`, `맞아`, `끼워`, `봐`, `돌려`)
 * obeying Korean vowel harmony (`ㅏ/ㅑ/ㅗ` -> `-아`, else `-어`) and open-vowel contraction.
 */
function conjugateAeoInfinitive(stem = '') {
  const clean = String(stem ?? '');
  if (!clean) return '';
  const prefix = clean.slice(0, -1);
  const last = clean.slice(-1);
  if (last === '하') return `${prefix}해`;
  if (last === '되') return `${prefix}돼`;
  const dec = decomposeHangulChar(last);
  if (!dec) return `${clean}어`;

  if (dec.jong !== 0) {
    const isBright = dec.jung === 0 || dec.jung === 2 || dec.jung === 8; // ㅏ, ㅑ, ㅗ
    return `${clean}${isBright ? '아' : '어'}`;
  }

  // Open vowel contractions (`jong === 0`)
  if (dec.jung === 0 || dec.jung === 1 || dec.jung === 4 || dec.jung === 5) return clean; // ㅏ, ㅐ, ㅓ, ㅔ
  if (dec.jung === 8) return `${prefix}${composeHangulChar(dec.cho, 9, 0)}`;  // ㅗ -> ㅘ (`보 -> 봐`)
  if (dec.jung === 13) return `${prefix}${composeHangulChar(dec.cho, 14, 0)}`; // ㅜ -> ㅝ (`끼우 -> 끼워`)
  if (dec.jung === 20) return `${prefix}${composeHangulChar(dec.cho, 6, 0)}`;  // ㅣ -> ㅕ (`돌리 -> 돌려`)
  if (dec.jung === 18) return `${prefix}${composeHangulChar(dec.cho, 4, 0)}`;  // ㅡ -> ㅓ (`쓰 -> 써`)
  return `${clean}어`;
}

function isHadaAdjectiveClause(prefix = '', root = '') {
  const trimmedPrefix = String(prefix ?? '').trim();
  // Transitive accusative `[을/를]` right before `[root]하다` marks an action verb (`물을 차단하다`)
  if (/[을를]$/u.test(trimmedPrefix)) return false;
  return HADA_ADJECTIVE_ROOT_RX.test(root);
}

/**
 * Inspect final spoken Korean sound of `word` (unwrapping trailing `)`, `]`, quotes) for josa selection.
 */
export function resolveKoreanBatchim(word = '') {
  const unwrapped = String(word ?? '').replace(TRAILING_WRAP_CHARS, '').trim();
  if (!unwrapped) return { hasBatchim: false, isRieul: false };

  if (/\d\s*%$/.test(unwrapped)) {
    return { hasBatchim: false, isRieul: false };
  }

  const unitTailMatch = unwrapped.match(/\d\s*([A-Za-z]{1,3})$/);
  if (unitTailMatch) {
    const lowerUnit = unitTailMatch[1].toLowerCase();
    for (const rule of UNIT_PHONETIC_SUFFIXES) {
      if (lowerUnit === rule.suffix) {
        return { hasBatchim: rule.hasBatchim, isRieul: false };
      }
    }
    if (lowerUnit === 'w' || lowerUnit === 'v' || lowerUnit === 'l' || lowerUnit === 'm') {
      return { hasBatchim: false, isRieul: false };
    }
    if (lowerUnit === 'g') {
      return { hasBatchim: true, isRieul: false };
    }
  }

  const lastChar = unwrapped.slice(-1);
  const code = lastChar.charCodeAt(0);

  if (code >= 0xac00 && code <= 0xd7a3) {
    const jong = (code - 0xac00) % 28;
    if (jong === 0) return { hasBatchim: false, isRieul: false };
    if (jong === 8) return { hasBatchim: true, isRieul: true };
    return { hasBatchim: true, isRieul: false };
  }

  if (DIGIT_PHONETICS[lastChar]) {
    return DIGIT_PHONETICS[lastChar];
  }

  if (/^[A-Za-z]$/.test(lastChar)) {
    const upper = lastChar.toUpperCase();
    if (upper === 'L' || upper === 'R') return { hasBatchim: true, isRieul: true };
    if (upper === 'M' || upper === 'N') return { hasBatchim: true, isRieul: false };
    return { hasBatchim: false, isRieul: false };
  }

  return { hasBatchim: true, isRieul: false };
}

export function attachJosa(word = '', pair = '을/를') {
  const { hasBatchim, isRieul } = resolveKoreanBatchim(word);
  if (pair === '으로/로') {
    return !hasBatchim || isRieul ? '로' : '으로';
  }
  const [withBatchim, withoutBatchim] = String(pair).split('/');
  if (!withoutBatchim) return withBatchim ?? '';
  return hasBatchim ? withBatchim : withoutBatchim;
}

export function withJosa(word = '', pair = '을/를') {
  const clean = String(word ?? '').trim();
  if (!clean) return '';
  return `${clean}${attachJosa(clean, pair)}`;
}

function stripTerminalPunctuation(text = '') {
  return String(text ?? '').trim().replace(/[.?!]+$/u, '').trim();
}

function clampSingleClause(raw = '', maxChars = 84) {
  const firstSentence = String(raw ?? '')
    .trim()
    .split(/(?<=[.?!])\s+/u)
    .map((s) => s.trim())
    .filter(Boolean)[0] ?? '';
  const clean = stripTerminalPunctuation(firstSentence);
  const chars = [...clean];
  if (chars.length <= maxChars) return { text: clean, truncated: false };
  // Trim cleanly at whitespace boundary so we never slice mid-particle
  const sliced = chars.slice(0, Math.max(16, maxChars - 1)).join('');
  const wordBounded = sliced.replace(/\s+\S*$/u, '').trim() || sliced.trim();
  const particleClean = wordBounded.replace(/[을를이가은는에의과와도만]$/u, '').trim() || wordBounded;
  return { text: particleClean, truncated: true };
}

/**
 * Strip live price / currency tokens (`39,000원`, `39000원`, `₩39,000`, `KRW 39000`, `3.9만원`, `(39,000원)`)
 * so prices never enter `variant`, `canonicalProductName`, or generated drafts (`BS-52`, `AFFILIATE_SPEC.md` §7).
 */
export function stripPriceNoiseFromIdentityValue(raw = '') {
  return String(raw ?? '')
    .replace(/\(\s*(?:(?:₩|KRW\s*)\d[\d,.]*(?:\s*(?:만\s*원|천\s*원|원))?|\d[\d,.]*\s*(?:만\s*원|천\s*원|원))(?:\s*[^)]*)?\)/giu, ' ')
    .replace(/(?:₩|KRW\s*)\d[\d,.]*(?:\s*(?:만\s*원|천\s*원|원))?.*$/giu, ' ')
    .replace(/(?<![A-Za-z0-9-])\d+(?:[.,]\d+)*\s*(?:만\s*원|천\s*원|원)(?![가-힣A-Za-z0-9]).*$/gu, ' ')
    .replace(/[\s([/|-]+$/u, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const IDENTITY_INLINE_SPLIT_REGEX =
  /\r?\n|\s+\/\s+|(?=\s*(?:\[(?:브랜드명?|제조사|메이커|모델명|모델\s*코드|모델\s*번호|모델|품번|형번|옵션(?:\s*\/?\s*규격)?|색상(?:\s*\/?\s*사이즈)?|규격|사이즈|구성|변형|판매자|공식\s*스토어|스토어명?|판매처|입점사)\]\s*|(?:브랜드명?|제조사|메이커|모델명|모델\s*코드|모델\s*번호|모델|품번|형번|옵션(?:\s*\/?\s*규격)?|색상(?:\s*\/?\s*사이즈)?|규격|사이즈|구성|변형|판매자|공식\s*스토어|스토어명?|판매처|입점사)\s*[:：|]))/u;

const IDENTITY_FIELD_PATTERNS = [
  { key: 'brand', rx: /^(?:[-•*]\s*)?(?:\[(?:브랜드명?|제조사|메이커)\]\s*[:：|\t-]?\s*|(?:브랜드명?|제조사|메이커)\s*[:：|\t-]\s*)(.+)$/iu, max: 120 },
  { key: 'model', rx: /^(?:[-•*]\s*)?(?:\[(?:모델명|모델\s*코드|모델\s*번호|모델|품번|형번)\]\s*[:：|\t-]?\s*|(?:모델명|모델\s*코드|모델\s*번호|모델|품번|형번)\s*[:：|\t-]\s*)(.+)$/iu, max: 120 },
  { key: 'variant', rx: /^(?:[-•*]\s*)?(?:\[(?:옵션(?:\s*\/?\s*규격)?|색상(?:\s*\/?\s*사이즈)?|규격|사이즈|구성|변형)\]\s*[:：|\t-]?\s*|(?:옵션(?:\s*\/?\s*사이즈)?|색상(?:\s*\/?\s*사이즈)?|옵션(?:\s*\/?\s*규격)?|규격|사이즈|구성|변형)\s*[:：|\t-]\s*)(.+)$/iu, max: 160 },
  { key: 'seller', rx: /^(?:[-•*]\s*)?(?:\[(?:판매자|공식\s*스토어|스토어명?|판매처|입점사)\]\s*[:：|\t-]?\s*|(?:판매자|공식\s*스토어|스토어명?|판매처|입점사)\s*[:：|\t-]\s*)(.+)$/iu, max: 160 }
];

export function parseStructuredIdentitySnippet(rawSnippet = '') {
  const result = {
    brand: '',
    model: '',
    variant: '',
    seller: '',
    matchedFields: []
  };
  const lines = String(rawSnippet ?? '')
    .split(IDENTITY_INLINE_SPLIT_REGEX)
    .map((line) => line.trim())
    .filter(Boolean);

  for (const line of lines) {
    for (const { key, rx, max } of IDENTITY_FIELD_PATTERNS) {
      if (result[key]) continue;
      const match = line.match(rx);
      if (!match) continue;
      const cleaned = stripPriceNoiseFromIdentityValue(match[1]).slice(0, max);
      if (cleaned) {
        result[key] = cleaned;
        result.matchedFields.push(key);
      }
    }
  }

  return Object.freeze({
    ...result,
    matchedFields: Object.freeze(result.matchedFields)
  });
}

function cleanVerifiedIdentityToken(raw = '', maxChars = 32) {
  const trimmed = stripTerminalPunctuation(raw);
  if (!trimmed || UNVERIFIED_IDENTITY_TOKEN_RX.test(trimmed)) return '';
  const chars = [...trimmed];
  return chars.length <= maxChars ? trimmed : `${chars.slice(0, maxChars - 1).join('').trim()}…`;
}

/**
 * Resolve verified product identity while honoring `CORE.md` §6.1:
 * - `hasVerifiedSpec`: true ONLY when at least one of `[model, variant]` is non-empty and free of `미확인/미특정/미상`.
 * - `hasBrandOnly`: true when `brand` is verified/present while `[model, variant]` are unverified/empty (`brand` is never mislabelled as `모델·옵션`).
 */
export function resolveCandidateIdentity(candidate = {}) {
  const rawName = stripTerminalPunctuation(candidate.name || '후보 제품');
  const name = [...rawName].length <= 44 ? rawName : `${[...rawName].slice(0, 43).join('').trim()}…`;
  const brand = cleanVerifiedIdentityToken(candidate.brand, 20);
  const model = cleanVerifiedIdentityToken(candidate.model, 24);
  const variant = cleanVerifiedIdentityToken(candidate.variant, 28);

  const specParts = [model, variant].filter(Boolean);
  const hasVerifiedSpec = specParts.length > 0;
  const hasBrandOnly = Boolean(brand && !hasVerifiedSpec);
  const fullIdentity = hasVerifiedSpec ? [brand, ...specParts].filter(Boolean).join(' ').trim() : '';
  const subParts = specParts.join(' ').trim();
  const shortSpec = hasVerifiedSpec
    ? (brand && name.startsWith(brand) && subParts ? subParts : fullIdentity)
    : '';

  return {
    name,
    brand,
    model,
    variant,
    hasVerifiedSpec,
    hasBrandOnly,
    hasExplicitIdentity: hasVerifiedSpec,
    fullIdentity,
    shortSpec
  };
}

/**
 * Deterministically convert a Korean predicate clause to `PLAIN` (`해라체` `~다`) or `POLITE` (`해요체`/`합쇼체`).
 * Returns `{ converted: string, matched: boolean }`.
 */
function convertPredicateEnding(clause = '', tone = DRAFT_TONES.POLITE, politeStyle = 'yo') {
  const isPlain = tone === DRAFT_TONES.PLAIN;
  const s = stripTerminalPunctuation(clause);
  if (!s) return { converted: '', matched: false };

  // 0. Polite `-죠 / -지요` tag endings (`단단하죠 -> 단단하다`, `어렵죠 -> 어렵다`, `생기죠 -> 생긴다`)
  const jyoMatch = s.match(/^(.*?)([가-힣])(?:지요|죠)$/u);
  if (jyoMatch) {
    const [, jPrefix, jSyl] = jyoMatch;
    const stem = `${jPrefix}${jSyl}`;
    if (jSyl === '이') {
      return convertPredicateEnding(`${jPrefix}입니다`, tone, politeStyle);
    }
    if (jSyl === '하') {
      return convertPredicateEnding(`${jPrefix}합니다`, tone, politeStyle);
    }
    if (jSyl === '되') {
      return convertPredicateEnding(`${jPrefix}됩니다`, tone, politeStyle);
    }
    const jDec = decomposeHangulChar(jSyl);
    if (jDec) {
      if (jDec.jong === 0) {
        return convertPredicateEnding(`${jPrefix}${composeHangulChar(jDec.cho, jDec.jung, 17)}니다`, tone, politeStyle);
      }
      if (jDec.jong === 8) {
        return convertPredicateEnding(`${jPrefix}${composeHangulChar(jDec.cho, jDec.jung, 17)}니다`, tone, politeStyle);
      }
      return convertPredicateEnding(`${stem}습니다`, tone, politeStyle);
    }
  }

  // 1. Polite requests / imperatives (`확인하세요`, `직접 끼워 보세요`, `젖은 행주로 닦으세요`, `쓰지 마세요`)
  const requestActionMatch = s.match(
    /^(.*?)(확인|점검|대조|체크|비교|참고|검토|유의|주의|조심|보관|사용|설치|교체|분리|청소|세척)(?:해\s*보세요|하세요|해\s*주세요|하십시오|바랍니다)$/u
  );
  if (requestActionMatch) {
    const [, prefix, act] = requestActionMatch;
    return {
      converted: isPlain ? `${prefix}${act}해야 한다` : `${prefix}${act}하세요`,
      matched: true
    };
  }
  const anyBoseyoMatch = s.match(/^(.*?)([가-힣]+)\s*(?:보세요|보십시오)$/u);
  if (anyBoseyoMatch) {
    const [, prefix, v] = anyBoseyoMatch;
    return {
      converted: isPlain ? `${prefix}${v} 봐야 한다` : `${prefix}${v} 보세요`,
      matched: true
    };
  }
  const anyJuseyoMatch = s.match(/^(.*?)([가-힣]+)\s*(?:주세요|주십시오)$/u);
  if (anyJuseyoMatch) {
    const [, prefix, v] = anyJuseyoMatch;
    return {
      converted: isPlain ? `${prefix}${v} 줘야 한다` : `${prefix}${v} 주세요`,
      matched: true
    };
  }
  if (/마세요$|마십시오$/u.test(s)) {
    const stem = s.replace(/마세요$|마십시오$/u, '');
    return { converted: isPlain ? `${stem}말아야 한다` : `${stem}마세요`, matched: true };
  }
  if (/피하세요$|피하십시오$/u.test(s)) {
    const stem = s.replace(/피하세요$|피하십시오$/u, '');
    return { converted: isPlain ? `${stem}피해야 한다` : `${stem}피하세요`, matched: true };
  }
  const seyoMatch = s.match(/^(.*?)(으세요|으십시오|세요|십시오)$/u);
  if (seyoMatch) {
    const [, stem, suffix] = seyoMatch;
    if (!isPlain) {
      const needsEu = suffix.startsWith('으') || (() => {
        const d = decomposeHangulChar(stem.slice(-1));
        return Boolean(d && d.jong !== 0 && d.jong !== 8);
      })();
      return { converted: `${stem}${needsEu ? '으세요' : '세요'}`, matched: true };
    }
    if (/(?:^|\s)여$/u.test(stem)) return { converted: `${stem.slice(0, -1)}열어야 한다`, matched: true };
    if (/(?:^|\s)미$/u.test(stem)) return { converted: `${stem.slice(0, -1)}밀어야 한다`, matched: true };
    return { converted: `${conjugateAeoInfinitive(stem)}야 한다`, matched: true };
  }

  // 2. Copula & existential (`입니다/이에요/예요/이다`, `아닙니다/아니에요/아니다`, `있습니다/있어요/있다`, `없습니다/없어요/없다`)
  if (/(?:아닙니다|아니에요|아닙니까|아니다)$/u.test(s)) {
    const stem = s.replace(/(?:아닙니다|아니에요|아닙니까|아니다)$/u, '');
    return {
      converted: isPlain ? `${stem}아니다` : `${stem}${politeStyle === 'hapsho' ? '아닙니다' : '아니에요'}`,
      matched: true
    };
  }
  if (/(?:있습니다|있어요|있다)$/u.test(s)) {
    const stem = s.replace(/(?:있습니다|있어요|있다)$/u, '');
    return {
      converted: isPlain ? `${stem}있다` : `${stem}${politeStyle === 'hapsho' ? '있습니다' : '있어요'}`,
      matched: true
    };
  }
  if (/(?:없습니다|없어요|없다)$/u.test(s)) {
    const stem = s.replace(/(?:없습니다|없어요|없다)$/u, '');
    return {
      converted: isPlain ? `${stem}없다` : `${stem}${politeStyle === 'hapsho' ? '없습니다' : '없어요'}`,
      matched: true
    };
  }
  if (/(?:입니다|이에요|예요|이다)$/u.test(s)) {
    if (/예요$/u.test(s)) {
      const stem = s.slice(0, -2);
      return { converted: isPlain ? `${stem}이다` : (politeStyle === 'hapsho' ? `${stem}입니다` : s), matched: true };
    }
    if (/이에요$/u.test(s)) {
      const stem = s.slice(0, -3);
      return { converted: isPlain ? `${stem}이다` : (politeStyle === 'hapsho' ? `${stem}입니다` : s), matched: true };
    }
    const stem = s.replace(/(?:입니다|이다)$/u, '');
    const { hasBatchim } = resolveKoreanBatchim(stem);
    return {
      converted: isPlain ? `${stem}이다` : (politeStyle === 'hapsho' ? `${stem}입니다` : `${stem}${hasBatchim ? '이에요' : '예요'}`),
      matched: true
    };
  }

  // 3. `하다` / `되다` predicates (strictly separating `하다`-adjectives from `하다`-verbs!)
  const hadaMatch = s.match(/^(.*?)([가-힣]+)(합니다|해요|한다|하다)$/u);
  if (hadaMatch) {
    const [, prefix, root] = hadaMatch;
    const isAdj = isHadaAdjectiveClause(prefix, root);
    if (isPlain) {
      return { converted: `${prefix}${root}${isAdj ? '하다' : '한다'}`, matched: true };
    }
    return {
      converted: `${prefix}${root}${politeStyle === 'hapsho' ? '합니다' : '해요'}`,
      matched: true
    };
  }
  const doedaMatch = s.match(/^(.*?)(됩니다|돼요|된다)$/u);
  if (doedaMatch) {
    const [, prefix] = doedaMatch;
    return {
      converted: isPlain ? `${prefix}된다` : `${prefix}${politeStyle === 'hapsho' ? '됩니다' : '돼요'}`,
      matched: true
    };
  }

  // 4. Past & presumptive (`-았습니다/-었습니다/-했습니다/-됐습니다/-어요/-아요/-다`, `-겠습니다/-겠어요/-겠다`)
  const pastMatch = s.match(/^(.*[았었였했됐왔갔봤줬났쳤졌렸겼꼈췄꿨])(?:습니다|어요|아요|다)$/u);
  if (pastMatch) {
    const stem = pastMatch[1];
    return {
      converted: isPlain ? `${stem}다` : `${stem}${politeStyle === 'hapsho' ? '습니다' : '어요'}`,
      matched: true
    };
  }
  const guessMatch = s.match(/^(.*겠)(?:습니다|어요|다)$/u);
  if (guessMatch) {
    const stem = guessMatch[1];
    return {
      converted: isPlain ? `${stem}다` : `${stem}${politeStyle === 'hapsho' ? '습니다' : '어요'}`,
      matched: true
    };
  }

  // 5. General `합쇼체` `-습니다` (`넓습니다 -> 넓다`, `맞습니다 -> 맞는다`, `어렵습니다 -> 어렵다`)
  const seumnidaMatch = s.match(/^(.*?)([가-힣])습니다$/u);
  if (seumnidaMatch) {
    const [, prefix, lastSyl] = seumnidaMatch;
    const fullStem = `${prefix}${lastSyl}`;
    if (isPlain) {
      const plainTail = CONSONANT_PROCESSIVE_STEM_RX.test(fullStem) ? '는다' : '다';
      return { converted: `${fullStem}${plainTail}`, matched: true };
    }
    return { converted: s, matched: true };
  }

  // 6. General `합쇼체` `[stem+ㅂ]니다` (`생깁니다 -> 생긴다`, `깁니다 -> 길다`, `거칩니다 -> 거칠다`, `더딥니다 -> 더디다`, `고릅니다 -> 고르다`)
  const bNidaMatch = s.match(/^(.*?)([가-힣])니다$/u);
  if (bNidaMatch) {
    const [, prefix, bSyl] = bNidaMatch;
    const dec = decomposeHangulChar(bSyl);
    if (dec && dec.jong === 17) {
      const openSyl = composeHangulChar(dec.cho, dec.jung, 0);
      const openStem = `${prefix}${openSyl}`;
      if (isPlain) {
        const rieulAdj = RIEUL_DROP_OPEN_ADJECTIVES.find((rule) => rule.rx.test(openStem));
        if (rieulAdj) {
          const basePrefix = openStem.slice(0, openStem.length - (rieulAdj.plainStem.length));
          return { converted: `${basePrefix}${rieulAdj.plainStem}다`, matched: true };
        }
        if (VOWEL_ADJECTIVE_STEM_RX.test(openStem)) {
          return { converted: `${openStem}다`, matched: true };
        }
        const nSyl = composeHangulChar(dec.cho, dec.jung, 4);
        return { converted: `${prefix}${nSyl}다`, matched: true };
      }
      return { converted: s, matched: true };
    }
  }

  // 7. Irregular `ㅂ`-adjectives in `해요체` (`어려워요 -> 어렵다`, `가벼워요 -> 가볍다`, `쉬워요 -> 쉽다`, `번거로워요 -> 번거롭다`)
  const bIrregYoMatch = s.match(/^(.*?)([가-힣])워요$/u);
  if (bIrregYoMatch) {
    const [, prefix, prevSyl] = bIrregYoMatch;
    const dec = decomposeHangulChar(prevSyl);
    if (dec && dec.jong === 0) {
      const bSyl = composeHangulChar(dec.cho, dec.jung, 17); // restore `ㅂ`
      return {
        converted: isPlain ? `${prefix}${bSyl}다` : (politeStyle === 'hapsho' ? `${prefix}${bSyl}습니다` : s),
        matched: true
      };
    }
  }
  if (/쉬워요$/u.test(s)) {
    const prefix = s.slice(0, -3);
    return {
      converted: isPlain ? `${prefix}쉽다` : (politeStyle === 'hapsho' ? `${prefix}쉽습니다` : s),
      matched: true
    };
  }

  // 8. Contracted & vowel/consonant `해요체` (`생겨요 -> 생긴다`, `유격이 적어요 -> 적다`, `줄어요 -> 준다`, `커요 -> 크다`, `달라요 -> 다르다`)
  if (/커요$/u.test(s)) {
    const p = s.slice(0, -2);
    return { converted: isPlain ? `${p}크다` : (politeStyle === 'hapsho' ? `${p}큽니다` : s), matched: true };
  }
  if (/달라요$/u.test(s)) {
    const p = s.slice(0, -3);
    return { converted: isPlain ? `${p}다르다` : (politeStyle === 'hapsho' ? `${p}다릅니다` : s), matched: true };
  }
  if (/빨라요$/u.test(s)) {
    const p = s.slice(0, -3);
    return { converted: isPlain ? `${p}빠르다` : (politeStyle === 'hapsho' ? `${p}빠릅니다` : s), matched: true };
  }
  const contractedIeoMatch = s.match(/^(.*?)([가-힣])요$/u);
  if (contractedIeoMatch) {
    const [, prefix, lastSyl] = contractedIeoMatch;
    // Uncontracted `-아요 / -어요` (`적어요 -> 적다`, `넓어요 -> 넓다`, `좋아요 -> 좋다`, `남아요 -> 남는다`, `맞아요 -> 맞는다`)
    if ((lastSyl === '어' || lastSyl === '아') && prefix.length > 0) {
      const stemSyl = prefix.slice(-1);
      const stemDec = decomposeHangulChar(stemSyl);
      if (stemDec && stemDec.jong !== 0) {
        if (stemDec.jong === 8) { // `ㄹ` stem (`줄어요 -> 줄어든다/준다` -> `줄어듭니다/줍니다`)
          const nSyl = composeHangulChar(stemDec.cho, stemDec.jung, 4);
          const bSyl = composeHangulChar(stemDec.cho, stemDec.jung, 17);
          return {
            converted: isPlain ? `${prefix.slice(0, -1)}${nSyl}다` : (politeStyle === 'hapsho' ? `${prefix.slice(0, -1)}${bSyl}니다` : s),
            matched: true
          };
        }
        const plainTail = CONSONANT_PROCESSIVE_STEM_RX.test(prefix) ? '는다' : '다';
        return {
          converted: isPlain ? `${prefix}${plainTail}` : (politeStyle === 'hapsho' ? `${prefix}습니다` : s),
          matched: true
        };
      }
    }
    // Contracted `ㅣ + 어 -> ㅕ` (`생겨요 -> 생긴다`, `걸려요 -> 걸린다`, `열려요 -> 열린다`, `느껴져요 -> 느껴진다`, `막혀요 -> 막힌다`, `바뀌어요` handled above)
    const dec = decomposeHangulChar(lastSyl);
    if (dec && dec.jong === 0) {
      // `ㅕ` (`jung === 6`) -> `ㅣ` (`jung === 20`): check vowel-stem adjective (`느려요 -> 느리다`, `더뎌요 -> 더디다`) before `ㄴ다` (`생긴다`)
      if (dec.jung === 6) {
        const openISyl = composeHangulChar(dec.cho, 20, 0);
        const openIStem = `${prefix}${openISyl}`;
        const bSyl = composeHangulChar(dec.cho, 20, 17);
        if (VOWEL_ADJECTIVE_STEM_RX.test(openIStem)) {
          return {
            converted: isPlain ? `${openIStem}다` : (politeStyle === 'hapsho' ? `${prefix}${bSyl}니다` : s),
            matched: true
          };
        }
        const nSyl = composeHangulChar(dec.cho, 20, 4);
        return {
          converted: isPlain ? `${prefix}${nSyl}다` : (politeStyle === 'hapsho' ? `${prefix}${bSyl}니다` : s),
          matched: true
        };
      }
      // `ㅘ` (`jung === 9`: `나와요 -> 나온다`, `봐요 -> 본다`) -> `ㅗ` (`jung === 8`) + `ㄴ다` / `ㅂ니다`
      if (dec.jung === 9) {
        const nSyl = composeHangulChar(dec.cho, 8, 4);
        const bSyl = composeHangulChar(dec.cho, 8, 17);
        return {
          converted: isPlain ? `${prefix}${nSyl}다` : (politeStyle === 'hapsho' ? `${prefix}${bSyl}니다` : s),
          matched: true
        };
      }
      // `ㅝ` (`jung === 14`: `배워요 -> 배운다`, `채워요 -> 채운다`, `비워요 -> 비운다`, `세워요 -> 세운다`, `지워요 -> 지운다`, `줘요 -> 준다`) -> `ㅜ` (`jung === 13`) + `ㄴ다` / `ㅂ니다`
      if (dec.jung === 14) {
        const nSyl = composeHangulChar(dec.cho, 13, 4);
        const bSyl = composeHangulChar(dec.cho, 13, 17);
        return {
          converted: isPlain ? `${prefix}${nSyl}다` : (politeStyle === 'hapsho' ? `${prefix}${bSyl}니다` : s),
          matched: true
        };
      }
      // `ㅏ` (`jung === 0`: `가요 -> 간다`, `나요 -> 난다`, `비싸요 -> 비싸다`, `싸요 -> 싸다`)
      if (dec.jung === 0) {
        const openStem = `${prefix}${lastSyl}`;
        if (VOWEL_ADJECTIVE_STEM_RX.test(openStem)) {
          const bSyl = composeHangulChar(dec.cho, dec.jung, 17);
          return {
            converted: isPlain ? `${openStem}다` : (politeStyle === 'hapsho' ? `${prefix}${bSyl}니다` : s),
            matched: true
          };
        }
        const nSyl = composeHangulChar(dec.cho, dec.jung, 4);
        const bSyl = composeHangulChar(dec.cho, dec.jung, 17);
        return {
          converted: isPlain ? `${prefix}${nSyl}다` : (politeStyle === 'hapsho' ? `${prefix}${bSyl}니다` : s),
          matched: true
        };
      }
      // `ㅓ` (`jung === 4`: `써요 -> 쓴다`, `서요 -> 선다`)
      if (dec.jung === 4) {
        const vowelJung = dec.cho === 10 ? 18 : 4; // `ㅆ` (`써요`) -> `쓰` (`jung=18`) -> `쓴다`
        const nSyl = composeHangulChar(dec.cho, vowelJung, 4);
        const bSyl = composeHangulChar(dec.cho, vowelJung, 17);
        return {
          converted: isPlain ? `${prefix}${nSyl}다` : (politeStyle === 'hapsho' ? `${prefix}${bSyl}니다` : s),
          matched: true
        };
      }
    }
  }

  // 9. Input is already `해라체` (`-는다`, `[stem+ㄴ]다`, or adjective `-다`) -> convert to `POLITE` when `!isPlain`!
  const neundaMatch = s.match(/^(.*?)([가-힣])는다$/u);
  if (neundaMatch) {
    const [, prefix, stemSyl] = neundaMatch;
    if (isPlain) return { converted: s, matched: true };
    const fullStem = `${prefix}${stemSyl}`;
    return {
      converted: politeStyle === 'hapsho' ? `${fullStem}습니다` : `${conjugateAeoInfinitive(fullStem)}요`,
      matched: true
    };
  }
  const plainDaMatch = s.match(/^(.*?)([가-힣])다$/u);
  if (plainDaMatch && !POLITE_TAIL_DETECT_RX.test(s)) {
    const [, prefix, preDaSyl] = plainDaMatch;
    const dec = decomposeHangulChar(preDaSyl);
    if (dec) {
      if (isPlain) return { converted: s, matched: true };
      // `[stem+ㄴ]다` processive verb (`생긴다 -> 생깁니다`) or `ㄹ`-stem adjective (`길다 -> 깁니다`, `거칠다 -> 거칩니다`)
      if (dec.jong === 4 || dec.jong === 8) {
        const bSyl = composeHangulChar(dec.cho, dec.jung, 17);
        return { converted: `${prefix}${bSyl}니다`, matched: true };
      }
      // Irregular `ㅂ` or consonant-stem adjective (`어렵다 -> 어렵습니다`, `넓다 -> 넓습니다`, `작다 -> 작습니다`)
      if (dec.jong !== 0) {
        return { converted: `${prefix}${preDaSyl}습니다`, matched: true };
      }
      // Open vowel-stem adjective (`크다 -> 큽니다`, `빠르다 -> 빠릅니다`, `다르다 -> 다릅니다`)
      const bSyl = composeHangulChar(dec.cho, dec.jung, 17);
      return { converted: `${prefix}${bSyl}니다`, matched: true };
    }
  }

  // 10. Safety fallback if any residual polite suffix remained
  if (POLITE_TAIL_DETECT_RX.test(s)) {
    const stripped = s.replace(POLITE_TAIL_DETECT_RX, '').trim();
    return {
      converted: isPlain ? `${stripped} 점을 확인해야 한다` : `${stripped} 점을 확인하세요`,
      matched: true
    };
  }

  return { converted: s, matched: false };
}

/**
 * Convert a raw `verifiedPros` / `readerValue` / `verifiedLimitation` item into a compact,
 * polite-free nominal tag (`<= 48` code points) for numbered checklist items (`Draft 3`).
 */
export function formatPointAsTag(rawPoint = '', fallback = '상세 규격 대조') {
  const { text: base, truncated } = clampSingleClause(rawPoint || fallback, 48);
  if (!base) return fallback;
  if (truncated) return `${base} 등 세부 사양`;

  let tag = base
    .replace(/([가-힣0-9A-Za-z)\]])[을를]\s*(?:반드시\s*|꼭\s*|미리\s*)?(?:확인|점검|대조|비교)(?:하세요|해\s*보세요|해야\s*합니다|해야\s*한다|하십시오)$/u, '$1 확인 필수')
    .replace(/([가-힣0-9A-Za-z)\]])(?:에|에서는|시)\s*(?:유의|주의|조심)(?:하세요|해\s*주세요|해야\s*합니다|해야\s*한다|하십시오)$/u, '$1 주의')
    .replace(/\s*(?:반드시\s*|꼭\s*|미리\s*)?(?:확인|점검|대조)(?:하세요|해\s*보세요|해야\s*합니다|해야\s*한다|하십시오)$/u, ' 확인 필수')
    .replace(/수\s*(?:있습니다|있어요|있다)$/u, '수 있음')
    .replace(/수\s*(?:없습니다|없어요|없다)$/u, '수 없음')
    .replace(/[이가]\s*(?:필요\s*없습니다|필요\s*없어요|필요\s*없다)$/u, ' 불필요')
    .replace(/[이가]\s*(?:어렵습니다|어려워요|어렵다)$/u, ' 어려움')
    .replace(/어렵습니다$|어려워요$|어렵다$/u, '어려움')
    .replace(/불가능합니다$|불가합니다$|불가능해요$|불가능하다$/u, '불가')
    .replace(/가능합니다$|가능해요$|가능하다$/u, '가능')
    .replace(/필요합니다$|필요해요$|필요하다$/u, '필요')
    .replace(/떨어집니다$|떨어져요$|떨어진다$/u, '저하 우려')
    .replace(/생깁니다$|생겨요$|생긴다$/u, '발생 우려')
    .replace(/없습니다$|없어요$|없다$/u, '없음')
    .replace(/있습니다$|있어요$|있다$/u, '있음')
    .replace(/([가-힣]{2,})(?:합니다|해요|한다|하세요|해\s*보세요)$/u, '$1')
    .replace(/입니다$|이에요$|예요$|이다$/u, '')
    .trim();

  if (POLITE_TAIL_DETECT_RX.test(tag)) {
    const plainClause = convertPredicateEnding(tag, DRAFT_TONES.PLAIN).converted;
    tag = plainClause.replace(/다$/u, '음');
  }
  return tag || fallback;
}

/**
 * Normalize a raw `verifiedPros` / `readerValue` string into a standalone, grammatically complete
 * Korean sentence (`NIKL` §20-1 `R-Pen #3`) with zero polite leakage in `PLAIN` mode.
 */
export function formatPointAsSentence(
  rawPoint = '',
  tone = DRAFT_TONES.POLITE,
  { role = 'pro', politeStyle = 'yo', maxChars = 76 } = {}
) {
  const isPlain = tone === DRAFT_TONES.PLAIN;
  const { text: s, truncated } = clampSingleClause(rawPoint, maxChars);
  if (!s) {
    return isPlain ? '공개된 기본 사양부터 맞춰 본다.' : '공개된 기본 사양부터 맞춰 보세요.';
  }
  if (truncated) {
    return isPlain
      ? `${s} 등 세부 조건을 함께 살펴본다.`
      : `${s} 등 세부 조건을 함께 살펴보세요.`;
  }

  // 1. Nominalized / summary endings (`~수 있음`, `~불필요`, `~가능`, `~우선`, `~됨`, `~함`)
  if (/수\s*있음$/u.test(s)) {
    return `${s.replace(/수\s*있음$/u, isPlain ? '수 있다' : (politeStyle === 'hapsho' ? '수 있습니다' : '수 있어요'))}.`;
  }
  if (/수\s*없음$/u.test(s)) {
    return `${s.replace(/수\s*없음$/u, isPlain ? '수 없다' : (politeStyle === 'hapsho' ? '수 없습니다' : '수 없어요'))}.`;
  }
  const unnecessaryMatch = s.match(/^(.*?)([가-힣0-9A-Za-z)\]]+)\s+불필요$/u);
  if (unnecessaryMatch) {
    const [, prefix, target] = unnecessaryMatch;
    const withSubj = /[이가은는도]$/u.test(target) ? target : withJosa(target, '이/가');
    return `${prefix}${withSubj} ${isPlain ? '필요 없다' : (politeStyle === 'hapsho' ? '필요 없습니다' : '필요 없어요')}.`;
  }
  const possibleMatch = s.match(/^(.*?)([가-힣0-9A-Za-z)\]]+)\s+가능$/u);
  if (possibleMatch) {
    const [, prefix, target] = possibleMatch;
    if (/[이가은는도]$/u.test(target)) {
      return `${prefix}${target} ${isPlain ? '가능하다' : (politeStyle === 'hapsho' ? '가능합니다' : '가능해요')}.`;
    }
    if (target === '호환') {
      return `${prefix}호환${isPlain ? '된다' : (politeStyle === 'hapsho' ? '됩니다' : '돼요')}.`;
    }
    if (ACTION_CAPABILITY_ROOTS.test(target)) {
      return `${prefix}${target}${isPlain ? '할 수 있다' : (politeStyle === 'hapsho' ? '할 수 있습니다' : '할 수 있어요')}.`;
    }
    return `${prefix}${withJosa(target, '이/가')} ${isPlain ? '가능하다' : (politeStyle === 'hapsho' ? '가능합니다' : '가능해요')}.`;
  }
  if (/(?:우선|필수)$/u.test(s)) {
    return `${s}${isPlain ? '이다' : '입니다'}.`;
  }
  if (HADA_ADJECTIVE_ROOT_RX.test(s)) {
    return `${s}${isPlain ? '하다' : (politeStyle === 'hapsho' ? '합니다' : '해요')}.`;
  }
  if (/([가-힣]+)(?:됨|됌)$/u.test(s)) {
    return `${s.replace(/(?:됨|됌)$/u, isPlain ? '된다' : '됩니다')}.`;
  }
  if (/([가-힣]+)함$/u.test(s)) {
    const stem = s.slice(0, -1);
    const isAdj = HADA_ADJECTIVE_ROOT_RX.test(stem);
    return `${stem}${isPlain ? (isAdj ? '하다' : '한다') : (politeStyle === 'hapsho' ? '합니다' : '해요')}.`;
  }
  if (/쉬움$/u.test(s)) return `${s.replace(/쉬움$/u, isPlain ? '쉽다' : '쉬워요')}.`;
  if (/어려움$/u.test(s)) return `${s.replace(/어려움$/u, isPlain ? '어렵다' : '어려워요')}.`;
  if (/있음$/u.test(s)) return `${s.replace(/있음$/u, isPlain ? '있다' : '있어요')}.`;
  if (/없음$/u.test(s)) return `${s.replace(/없음$/u, isPlain ? '없다' : '없어요')}.`;
  if (/임$/u.test(s)) return `${s.replace(/임$/u, isPlain ? '이다' : '입니다')}.`;

  // 2. Finite clause morphological conversion
  const { converted, matched } = convertPredicateEnding(s, tone, politeStyle);
  if (matched) return `${converted}.`;

  // 3. Bare noun phrase (`타공 없이 설거지 물튐 차단`, `55mm 표준 배수구 규격 직결`)
  if (role === 'value') {
    return isPlain
      ? `${withJosa(s, '이/가')} 필요한 자리에 잘 맞는다.`
      : `${withJosa(s, '이/가')} 필요한 자리에 잘 ${politeStyle === 'hapsho' ? '맞습니다' : '맞아요'}.`;
  }
  return isPlain
    ? `${withJosa(s, '이/가')} 주된 장점이다.`
    : `${withJosa(s, '이/가')} 주된 ${politeStyle === 'hapsho' ? '장점입니다' : '장점이에요'}.`;
}

/**
 * Normalize an operator-entered or default `verifiedLimitation` into a grammatically complete sentence
 * matching `tone` (`polite` vs `plain` `~다`), plus a particle-clean, polite-free checklist tag.
 */
export function formatLimitationForTone(rawLimitation = '', tone = DRAFT_TONES.POLITE) {
  const isPlain = tone === DRAFT_TONES.PLAIN;
  const fallbackRaw = '구매 전 본인 설치·사용 환경과 상세 규격을 반드시 확인해야 합니다';
  const sourceText = String(rawLimitation ?? '').trim() || fallbackRaw;

  const compactTag = formatPointAsTag(sourceText, '설치 환경·상세 규격 확인 필수');
  const { text: base, truncated } = clampSingleClause(sourceText, 78);

  if (truncated) {
    return {
      sentence: isPlain
        ? `${base} 등 세부 설치 제약을 미리 확인해야 한다.`
        : `${base} 등 세부 설치 제약을 미리 확인하세요.`,
      tag: compactTag
    };
  }

  // 1. Particle-safe `호환 불가` (`호환 불가`, `비규격 수전은 호환 불가`, `구형 42mm 소형 배수구에는 호환 불가`)
  const incompatMatch = base.match(/^(.*?)\s*호환\s*불가$/u);
  if (incompatMatch) {
    const target = incompatMatch[1].trim();
    if (!target) {
      return {
        sentence: isPlain ? '타 규격과는 호환되지 않는다.' : '타 규격과는 호환되지 않습니다.',
        tag: compactTag
      };
    }
    const hasParticleOrAdverb = /(?:에|에는|에서|에서는|과|와|은|는|이|가|도|만|없이|단독)$/u.test(target);
    const prefix = hasParticleOrAdverb ? target : `${target}에는`;
    return {
      sentence: isPlain ? `${prefix} 호환되지 않는다.` : `${prefix} 호환되지 않습니다.`,
      tag: compactTag
    };
  }

  // 2. Particle-safe `[동작] 불가` (`싱크대 장착 불가`, `타공 없이 설치 불가`, `어린이 단독 사용 불가`, `설치 불가`)
  const actionImpossibleMatch = base.match(/^(.*?)\s*(장착|설치|거치|부착|수납|보관|연결|사용)\s*불가$/u);
  if (actionImpossibleMatch) {
    const [, rawTarget, actionWord] = actionImpossibleMatch;
    const target = rawTarget.trim();
    const verb = actionWord === '사용' ? '쓸' : `${actionWord}할`;
    if (!target) {
      return {
        sentence: isPlain ? `${verb} 수 없다.` : `${verb} 수 없습니다.`,
        tag: compactTag
      };
    }
    let prefix = '';
    if (/단독$/u.test(target)) {
      prefix = `${target}으로는 `;
    } else if (/(?:에|에는|에서|에서는|은|는|이|가|도|만|없이|시|중|전|후)$/u.test(target)) {
      prefix = `${target} `;
    } else {
      prefix = `${target}에는 `;
    }
    return {
      sentence: isPlain ? `${prefix}${verb} 수 없다.` : `${prefix}${verb} 수 없습니다.`,
      tag: compactTag
    };
  }

  // 3. Generic `[명사구] 불가` (`배터리 자가 교체 불가` -> `교체는 불가합니다`, `필터 분리 불가` -> `분리는 불가하다`)
  const genericImpossibleMatch = base.match(/^(.*?)\s*불가$/u);
  if (genericImpossibleMatch) {
    const target = genericImpossibleMatch[1].trim();
    if (!target) {
      return { sentence: isPlain ? '사용이 불가하다.' : '사용이 불가합니다.', tag: compactTag };
    }
    const hasTopicOrSubj = /[이가은는도만]$/u.test(target);
    const subjectPhrase = hasTopicOrSubj ? target : withJosa(target, '은/는');
    return {
      sentence: isPlain ? `${subjectPhrase} 불가하다.` : `${subjectPhrase} 불가합니다.`,
      tag: compactTag
    };
  }

  // 4. Finite sentence morphological conversion
  const { converted, matched } = convertPredicateEnding(base, tone, 'hapsho');
  if (matched) {
    return { sentence: `${converted}.`, tag: compactTag };
  }

  // 5. Bare noun phrase fallback
  return {
    sentence: isPlain ? `${base} 조건은 미리 확인해야 한다.` : `${base} 조건은 미리 확인하세요.`,
    tag: compactTag
  };
}

/**
 * Wrap any single paragraph exceeding `maxParaChars` at sentence/item boundaries (or safe whitespace/code-point boundary)
 * so generated drafts never violate the `<= 200`-char mobile paragraph rule (`skills/style/SKILL.md` §4.1).
 */
function wrapLongParagraphs(block = '', maxParaChars = 185) {
  const out = [];
  for (const rawLine of String(block ?? '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      if (out.length > 0 && out[out.length - 1] !== '') out.push('');
      continue;
    }
    if ([...line].length <= maxParaChars) {
      out.push(line);
      continue;
    }
    const tokens = line.split(/(?<=[.?!])\s+|(?=[②③])/u).map((t) => t.trim()).filter(Boolean);
    let current = '';
    const flushChunk = (chunk) => {
      const chars = [...chunk];
      for (let i = 0; i < chars.length; i += maxParaChars) {
        out.push(chars.slice(i, i + maxParaChars).join('').trim());
      }
    };
    for (const tok of tokens) {
      if (!current) {
        if ([...tok].length <= maxParaChars) current = tok;
        else flushChunk(tok);
      } else if ([...current].length + 1 + [...tok].length <= maxParaChars) {
        current = `${current} ${tok}`;
      } else {
        out.push(current);
        if ([...tok].length <= maxParaChars) current = tok;
        else {
          flushChunk(tok);
          current = '';
        }
      }
    }
    if (current) out.push(current);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function buildKoreanStrategyAngles(candidate = {}) {
  const { name, brand, hasVerifiedSpec, hasBrandOnly, fullIdentity, shortSpec } = resolveCandidateIdentity(candidate);
  const rawPrimaryPro =
    candidate.evidencePacket?.verifiedPros?.[0]
    ?? candidate.verifiedPros?.[0]
    ?? candidate.readerValue
    ?? '설치·사용 조건을 먼저 비교합니다';
  const proSentence = formatPointAsSentence(rawPrimaryPro, DRAFT_TONES.POLITE, { role: 'pro', politeStyle: 'hapsho' });
  const valueSentence = formatPointAsSentence(
    candidate.readerValue || rawPrimaryPro,
    DRAFT_TONES.POLITE,
    { role: 'value', politeStyle: 'hapsho' }
  );
  const { sentence: boundLimitationSentence } = formatLimitationForTone(
    candidate.evidencePacket?.verifiedLimitation ?? candidate.verifiedLimitation,
    DRAFT_TONES.POLITE
  );

  const brandLabelInClause = brand && name.startsWith(brand) ? '브랜드' : `${brand} 브랜드`;
  const angle2Hook = hasVerifiedSpec
    ? `${withJosa(name, '은/는')} 홍보 문구보다 ${shortSpec} 사양과 설치 제약을 같이 봐야 실패를 줄입니다.`
    : hasBrandOnly
      ? `${withJosa(name, '은/는')} ${brandLabelInClause} 외에 세부 품번·옵션이 특정되지 않아 상세 사양부터 대조해야 합니다.`
      : `${withJosa(name, '은/는')} 아직 정확한 브랜드·모델이 특정되지 않아 상세 사양부터 대조해야 합니다.`;

  const angle3Hook = hasVerifiedSpec
    ? `결제 전 맞춰 볼 모델·옵션은 ${fullIdentity}입니다.`
    : hasBrandOnly
      ? `결제 전 ${brand} 상세페이지에서 정확한 모델 번호와 옵션 치수부터 확인합니다.`
      : '결제 전 상세페이지에서 브랜드·모델 번호·치수 세 가지부터 먼저 확인합니다.';

  return [
    {
      id: 'problem-result',
      title: '안 맞는 조건 선제 체크',
      readerPromise: valueSentence,
      hook: `${boundLimitationSentence} 내 공간이 이 기준에 맞는지부터 먼저 맞춰 봅니다.`,
      proof: 'claim-identity',
      limitation: boundLimitationSentence
    },
    {
      id: 'mechanism-demo',
      title: '사양·강점과 실제 제약 대조',
      readerPromise: `${proSentence} 함께 봐야 할 사용 제약까지 나란히 짚어 봅니다.`,
      hook: angle2Hook,
      proof: 'claim-identity',
      limitation: boundLimitationSentence
    },
    {
      id: 'buying-checklist',
      title: '결제 전 3가지 대조 포인트',
      readerPromise: '비슷해 보이는 상품 사이에서 모델·옵션·설치 치수를 빠르게 대조합니다.',
      hook: angle3Hook,
      proof: 'claim-identity',
      limitation: '실제 가격과 재고는 구매 시점 판매처 상세페이지에서 직접 맞춰 봐야 합니다.'
    },
    {
      id: 'honest-fit',
      title: '안 사도 되는 경우 vs 맞는 경우',
      readerPromise: '굳이 살 필요 없는 경우와 실제로 쓸모 있는 경우를 솔직하게 가릅니다.',
      hook: '모든 집에 필요한 물건으로 보지 않고 안 사도 되는 조건부터 먼저 짚어 봅니다.',
      proof: 'claim-identity',
      limitation: boundLimitationSentence
    }
  ];
}

export function buildKoreanDraftTexts(
  candidate = {},
  {
    tone = DRAFT_TONES.POLITE,
    offsetZeroPrefix = '',
    attributedReportNote = '',
    substituteNotice = '',
    identityCaveat = '',
    showcasePointer = ''
  } = {}
) {
  const normalizedTone = tone === DRAFT_TONES.PLAIN ? DRAFT_TONES.PLAIN : DRAFT_TONES.POLITE;
  const isPlain = normalizedTone === DRAFT_TONES.PLAIN;
  const { name, brand, hasVerifiedSpec, hasBrandOnly, fullIdentity, shortSpec } = resolveCandidateIdentity(candidate);

  const rawReaderValue = candidate.readerValue || '구매 전 설치 치수와 호환 여부를 빠르게 가늠할 수 있음';
  const rawPrimaryPro =
    candidate.evidencePacket?.verifiedPros?.[0]
    ?? candidate.verifiedPros?.[0]
    ?? rawReaderValue;
  const rawSecondaryPro =
    candidate.evidencePacket?.verifiedPros?.[1]
    ?? candidate.verifiedPros?.[1]
    ?? '';

  const valueSentence = formatPointAsSentence(rawReaderValue, normalizedTone, {
    role: 'value',
    politeStyle: 'yo',
    maxChars: 68
  });
  const proSentence = formatPointAsSentence(rawPrimaryPro, normalizedTone, {
    role: 'pro',
    politeStyle: 'yo',
    maxChars: 68
  });
  // Consistent `yo` speech level inside the same paragraph (`CORE.md` §5.1)
  const secondaryProSentence = rawSecondaryPro
    ? ` ${formatPointAsSentence(rawSecondaryPro, normalizedTone, { role: 'pro', politeStyle: 'yo', maxChars: 60 })}`
    : '';
  const proTag = formatPointAsTag(rawPrimaryPro, '핵심 사양 대조');

  const { sentence: limitationSentence, tag: limitationTag } = formatLimitationForTone(
    candidate.evidencePacket?.verifiedLimitation ?? candidate.verifiedLimitation,
    normalizedTone
  );
  const prefixedLimitation = /^(?:다만|단,|그러나|반면)\s*/u.test(limitationSentence)
    ? limitationSentence
    : `다만 ${limitationSentence}`;

  const nonUseClause = candidate.personalUse === 'confirmed'
    ? ''
    : (isPlain
        ? '직접 써본 기록이 없어 공개 사양과 확인 자료만 놓고 정리했다.'
        : '직접 써본 기록이 없으므로 공개 사양과 확인 자료만 놓고 정리했습니다.');

  const closingQuestion = !candidate.affiliate
    ? (isPlain
        ? '비슷한 공간이라면 설치 치수와 평소 관리 중 어느 쪽을 먼저 보는 편인가?'
        : '비슷한 공간에서는 설치 치수와 평소 관리 중 어느 쪽을 먼저 보시나요?')
    : '';

  const specCheckItem = hasVerifiedSpec
    ? `① 모델·옵션: ${fullIdentity}`
    : hasBrandOnly
      ? `① 품번·규격: ${brand} 세부 품번 대조 전`
      : '① 품번·규격: 상세표 품번 대조 전';
  const thirdCheckLabel = hasVerifiedSpec ? '주요 장점' : '먼저 볼 점';

  const brandMention = brand && name.startsWith(brand) ? '브랜드' : `${brand} 브랜드`;
  const rawBodies = isPlain
    ? [
        [
          `${withJosa(name, '을/를')} 볼 때는 안 맞는 조건부터 먼저 걸러야 한다. ${limitationSentence}`,
          hasVerifiedSpec
            ? `위 기준만 통과하면 ${shortSpec} 사양으로 비교해 볼 만하다. ${valueSentence}`
            : `${valueSentence} 구매 전 ${hasBrandOnly ? `${brand} ` : ''}판매처 상세표에서 모델명과 치수부터 맞춰 봐야 한다.`
        ].join('\n\n'),
        [
          hasVerifiedSpec
            ? `겉모습이 비슷한 상품이 많아 ${fullIdentity} 사양인지부터 대조해 봤다.`
            : hasBrandOnly
              ? `${withJosa(name, '은/는')} ${brandMention} 외에 정확한 모델 번호가 아직 특정되지 않았다.`
              : `${withJosa(name, '은/는')} 아직 정확한 브랜드와 모델 번호가 특정되지 않았다.`,
          `${proSentence}${secondaryProSentence}`,
          prefixedLimitation
        ].join('\n\n'),
        [
          '결제 전 세 가지만 먼저 맞춰 본다.',
          `${specCheckItem} ② 주의할 점: ${limitationTag} ③ ${thirdCheckLabel}: ${proTag}.`,
          '실제 가격과 재고는 시점마다 바뀌니 마지막에 판매처 표기와 대조해 보는 편이 안전하다.'
        ].join('\n\n'),
        [
          `${withJosa(name, '이/가')} 누구에게나 필요한 물건은 아니다. 지금 겪는 불편이 크지 않거나 자리가 애매하면 그냥 넘기는 편이 낫다.`,
          hasVerifiedSpec
            ? `${proSentence} ${limitationSentence} 이 두 가지가 맞을 때만 ${shortSpec} 사양으로 좁혀 본다.`
            : `${proSentence} ${limitationSentence}`
        ].join('\n\n')
      ]
    : [
        [
          `${withJosa(name, '을/를')} 보실 때는 안 맞는 조건부터 먼저 걸러보세요. ${limitationSentence}`,
          hasVerifiedSpec
            ? `위 기준만 통과하면 ${shortSpec} 사양을 후보에 두고 비교해 볼 만합니다. ${valueSentence}`
            : `${valueSentence} 구매 전 ${hasBrandOnly ? `${brand} ` : ''}판매처 상세표에서 모델명과 치수부터 꼭 확인하세요.`
        ].join('\n\n'),
        [
          hasVerifiedSpec
            ? `겉모습이 닮은 상품이 많아서 ${fullIdentity} 사양인지부터 구분해 봤어요.`
            : hasBrandOnly
              ? `${withJosa(name, '은/는')} ${brandMention} 외에 정확한 모델 번호가 아직 특정되지 않았어요.`
              : `${withJosa(name, '은/는')} 아직 정확한 브랜드와 모델 번호가 특정되지 않았어요.`,
          `${proSentence}${secondaryProSentence}`,
          prefixedLimitation
        ].join('\n\n'),
        [
          '결제 전 세 가지만 먼저 맞춰 보세요.',
          `${specCheckItem} ② 주의할 점: ${limitationTag} ③ ${thirdCheckLabel}: ${proTag}.`,
          '실제 가격과 재고는 시점마다 바뀌니 마지막에 판매 페이지 표기와 대조해 보세요.'
        ].join('\n\n'),
        [
          `${withJosa(name, '이/가')} 모든 집에 꼭 필요한 건 아니에요. 지금 겪는 불편이 크지 않거나 설치 자리가 애매하면 그냥 넘기시는 편이 낫습니다.`,
          hasVerifiedSpec
            ? `${proSentence} ${limitationSentence} 이 조건이 맞을 때만 ${shortSpec} 사양으로 살펴보세요.`
            : `${proSentence} ${limitationSentence}`
        ].join('\n\n')
      ];

  const normalizedPrefix = offsetZeroPrefix
    ? (offsetZeroPrefix.endsWith('\n') ? offsetZeroPrefix : `${offsetZeroPrefix}\n`)
    : '';

  const baseTailParts = [attributedReportNote, substituteNotice, identityCaveat, showcasePointer]
    .map((part) => String(part ?? '').trim())
    .filter(Boolean);

  return rawBodies.map((rawBody, idx) => {
    const body = wrapLongParagraphs(rawBody, 185);
    const mandatoryParts = idx === 3 && nonUseClause
      ? [nonUseClause, ...baseTailParts]
      : [...baseTailParts];
    const fullParts = idx === 3 && closingQuestion
      ? [...mandatoryParts, closingQuestion]
      : [...mandatoryParts];

    const wrappedMandatoryBlock = mandatoryParts.length > 0 ? wrapLongParagraphs(mandatoryParts.join(' '), 185) : '';
    const wrappedFullTailBlock = fullParts.length > 0 ? wrapLongParagraphs(fullParts.join(' '), 185) : '';

    const mandatoryTailSpaced = wrappedMandatoryBlock ? `\n\n${wrappedMandatoryBlock}` : '';
    const perDraftTailSpaced = wrappedFullTailBlock ? `\n\n${wrappedFullTailBlock}` : '';

    const fullSpaced = `${normalizedPrefix}${body}${perDraftTailSpaced}`;
    if ([...fullSpaced].length <= 500) return fullSpaced;

    const compactBody = wrapLongParagraphs(body.replace(/\n\n/g, '\n'), 185);
    const mandatoryTail = wrappedMandatoryBlock ? `\n${wrappedMandatoryBlock}` : '';
    const perDraftTail = wrappedFullTailBlock ? `\n${wrappedFullTailBlock}` : '';

    const fullCompact = `${normalizedPrefix}${compactBody}${perDraftTail}`;
    if ([...fullCompact].length <= 500) return fullCompact;

    const withoutQuestion = `${normalizedPrefix}${compactBody}${mandatoryTail}`;
    if ([...withoutQuestion].length <= 500) return withoutQuestion;

    // Preserve offset-`0` disclosure + mandatory `AT-10`/`AT-23`/`#NNN` tail within `<= 500` code points
    const budget = 500 - [...normalizedPrefix].length - [...mandatoryTail].length;
    if (budget <= 1) {
      return [...`${normalizedPrefix}${mandatoryTail.replace(/^\n+/, '')}`].slice(0, 500).join('');
    }
    const slicedBody = [...compactBody].slice(0, budget - 1).join('').replace(/\s+\S*$/u, '').trim()
      || [...compactBody].slice(0, budget - 1).join('').trim();
    const wrappedTrimmedBody = wrapLongParagraphs(`${slicedBody}…`, 185);
    const candidateOut = `${normalizedPrefix}${wrappedTrimmedBody}${mandatoryTail}`;
    if ([...candidateOut].length <= 500) return candidateOut;
    const hardBudget = Math.max(0, 499 - [...normalizedPrefix].length - [...mandatoryTail].length);
    return `${normalizedPrefix}${[...compactBody].slice(0, hardBudget).join('').trim()}…${mandatoryTail}`;
  });
}
