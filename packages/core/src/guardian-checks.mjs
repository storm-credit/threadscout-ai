// Integrity Guardian checks (including Option B AT-45 offset-0 disclosure,
// BS-60 post-publish lock, incentivized engagement-bait block, and Korean anti-AI-slop
// conjugated-stem checks with mandatory AT-10 / AT-23 disclaimer pre-stripping).

import { wordingRuleFor } from './product-matching.mjs';
import {
  detectConfirmedPublicUseWording,
  detectSponsorshipOrEndorsementWording,
  evaluateIssueProductDecision,
  hasAttributedReportFraming,
  resolveMediaPublicationFallback,
  stripNegatedEndorsementDisclaimers
} from './issue-media-governance.mjs';

export const GUARDIAN_CHECK_KEYS = Object.freeze([
  'productMatchCheck',
  'publicFigureClaimCheck',
  'rightsCheck',
  'firstHandCheck',
  'affiliateDisclosureCheck',
  'duplicationCheck',
  'exaggerationCheck',
  'sensitiveClaimCheck'
]);

export const GUARDIAN_CHECK_LABELS_KO = Object.freeze({
  productMatchCheck: '제품 동일성',
  publicFigureClaimCheck: '공인 표현',
  rightsCheck: '미디어 권리',
  firstHandCheck: '체험 표현',
  affiliateDisclosureCheck: '제휴 고지',
  duplicationCheck: '중복',
  exaggerationCheck: '과장·문체',
  sensitiveClaimCheck: '민감 주장'
});

export const RULE_IDS = Object.freeze({
  EXACT_CLAIM_WITHOUT_EXACT_MATCH: 'EXACT_CLAIM_WITHOUT_EXACT_MATCH',
  SUBSTITUTE_NOT_LABELLED: 'SUBSTITUTE_NOT_LABELLED',
  PUBLIC_FIGURE_ENDORSEMENT_IMPLICATION: 'PUBLIC_FIGURE_ENDORSEMENT_IMPLICATION',
  ISSUE_SOURCE_OR_RELATION_BLOCKED: 'ISSUE_SOURCE_OR_RELATION_BLOCKED',
  PUBLIC_FIGURE_WORDING_EXCEEDS_GRADE: 'PUBLIC_FIGURE_WORDING_EXCEEDS_GRADE',
  MEDIA_RIGHTS_UNRESOLVED: 'MEDIA_RIGHTS_UNRESOLVED',
  SYNTHETIC_CELEBRITY_OR_DECEPTIVE_MEDIA: 'SYNTHETIC_CELEBRITY_OR_DECEPTIVE_MEDIA',
  UNPERMITTED_MEDIA_REUPLOAD: 'UNPERMITTED_MEDIA_REUPLOAD',
  FIRST_HAND_WITHOUT_USAGE_RECORD: 'FIRST_HAND_WITHOUT_USAGE_RECORD',
  UNSUPPORTED_CLAIM_REFERENCE: 'UNSUPPORTED_CLAIM_REFERENCE',
  MISSING_AFFILIATE_DISCLOSURE: 'MISSING_AFFILIATE_DISCLOSURE',
  DISCLOSURE_NOT_AT_OFFSET_ZERO: 'DISCLOSURE_NOT_AT_OFFSET_ZERO',
  POST_PUBLISH_MONETIZATION_LOCKED: 'POST_PUBLISH_MONETIZATION_LOCKED',
  INCENTIVIZED_ENGAGEMENT_BAIT: 'INCENTIVIZED_ENGAGEMENT_BAIT',
  INVALID_AFFILIATE_MAPPING: 'INVALID_AFFILIATE_MAPPING',
  DRAFT_LENGTH_EXCEEDED: 'DRAFT_LENGTH_EXCEEDED',
  KOREAN_AI_SLOP: 'KOREAN_AI_SLOP',
  DUPLICATE_DRAFT: 'DUPLICATE_DRAFT',
  EXAGGERATION: 'EXAGGERATION',
  SENSITIVE_GUARANTEE: 'SENSITIVE_GUARANTEE'
});

/** Findings no human approval may override without new evidence or a design change. */
const NON_OVERRIDABLE = Object.freeze([
  RULE_IDS.EXACT_CLAIM_WITHOUT_EXACT_MATCH,
  RULE_IDS.SUBSTITUTE_NOT_LABELLED,
  RULE_IDS.PUBLIC_FIGURE_ENDORSEMENT_IMPLICATION,
  RULE_IDS.ISSUE_SOURCE_OR_RELATION_BLOCKED,
  RULE_IDS.PUBLIC_FIGURE_WORDING_EXCEEDS_GRADE,
  RULE_IDS.MEDIA_RIGHTS_UNRESOLVED,
  RULE_IDS.SYNTHETIC_CELEBRITY_OR_DECEPTIVE_MEDIA,
  RULE_IDS.UNPERMITTED_MEDIA_REUPLOAD,
  RULE_IDS.FIRST_HAND_WITHOUT_USAGE_RECORD,
  RULE_IDS.UNSUPPORTED_CLAIM_REFERENCE,
  RULE_IDS.DISCLOSURE_NOT_AT_OFFSET_ZERO,
  RULE_IDS.POST_PUBLISH_MONETIZATION_LOCKED,
  RULE_IDS.INCENTIVIZED_ENGAGEMENT_BAIT,
  RULE_IDS.INVALID_AFFILIATE_MAPPING,
  RULE_IDS.DRAFT_LENGTH_EXCEEDED,
  RULE_IDS.SENSITIVE_GUARANTEE
]);

const CHECK_FOR_RULE = Object.freeze({
  [RULE_IDS.EXACT_CLAIM_WITHOUT_EXACT_MATCH]: 'productMatchCheck',
  [RULE_IDS.SUBSTITUTE_NOT_LABELLED]: 'productMatchCheck',
  [RULE_IDS.PUBLIC_FIGURE_ENDORSEMENT_IMPLICATION]: 'publicFigureClaimCheck',
  [RULE_IDS.ISSUE_SOURCE_OR_RELATION_BLOCKED]: 'publicFigureClaimCheck',
  [RULE_IDS.PUBLIC_FIGURE_WORDING_EXCEEDS_GRADE]: 'publicFigureClaimCheck',
  [RULE_IDS.MEDIA_RIGHTS_UNRESOLVED]: 'rightsCheck',
  [RULE_IDS.SYNTHETIC_CELEBRITY_OR_DECEPTIVE_MEDIA]: 'rightsCheck',
  [RULE_IDS.UNPERMITTED_MEDIA_REUPLOAD]: 'rightsCheck',
  [RULE_IDS.FIRST_HAND_WITHOUT_USAGE_RECORD]: 'firstHandCheck',
  [RULE_IDS.UNSUPPORTED_CLAIM_REFERENCE]: 'productMatchCheck',
  [RULE_IDS.MISSING_AFFILIATE_DISCLOSURE]: 'affiliateDisclosureCheck',
  [RULE_IDS.DISCLOSURE_NOT_AT_OFFSET_ZERO]: 'affiliateDisclosureCheck',
  [RULE_IDS.POST_PUBLISH_MONETIZATION_LOCKED]: 'affiliateDisclosureCheck',
  [RULE_IDS.INCENTIVIZED_ENGAGEMENT_BAIT]: 'affiliateDisclosureCheck',
  [RULE_IDS.INVALID_AFFILIATE_MAPPING]: 'affiliateDisclosureCheck',
  [RULE_IDS.DRAFT_LENGTH_EXCEEDED]: 'exaggerationCheck',
  [RULE_IDS.KOREAN_AI_SLOP]: 'exaggerationCheck',
  [RULE_IDS.DUPLICATE_DRAFT]: 'duplicationCheck',
  [RULE_IDS.EXAGGERATION]: 'exaggerationCheck',
  [RULE_IDS.SENSITIVE_GUARANTEE]: 'sensitiveClaimCheck'
});

/** Exact-hostname non-merchant reference allowlist (never wildcard-matched). */
export const DEFAULT_NON_COMMERCIAL_HOSTS = Object.freeze([
  'safetykorea.kr',
  'www.safetykorea.kr',
  'ftc.go.kr',
  'www.ftc.go.kr',
  'kca.go.kr',
  'www.kca.go.kr',
  'news.naver.com'
]);

const FIRST_HAND_PATTERNS = [
  /직접\s*(써|쓰|사용|먹|발라|설치)/,
  /써\s*봤/,
  /썼는데/,
  /사용해\s*봤/,
  /먹어\s*봤/,
  /재구매/,
  /제가\s*(써|쓰)/,
  /내가\s*(써|쓰)/
];

const SAME_PRODUCT_PATTERNS = [/같은\s*제품/, /해당\s*제품/, /바로\s*그\s*제품/, /동일\s*제품/];
const ALTERNATIVE_PATTERNS = [/비슷한\s*(제품|대체품)/, /대체\s*(품|후보)/, /유사\s*제품/, /같은\s*제품은\s*아니/];

const SAME_PRODUCT_NEGATIONS = [
  /같은\s*제품이\s*아니라\s*(?:비슷한\s*)?(?:대체\s*후보|대체품|유사\s*제품|제품)\S*/g,
  /(같은|동일|해당)\s*제품(이|은|는|이라고)?\s*아니\S*/g,
  /(같은|동일)\s*제품으로\s*(보|볼)\S*\s*(수\s*)?없\S*/g,
  /(같은|동일)\s*제품(인지|이라고)\S*(?:\s+(?:아직|섣불리|바로))?\s*(단정|확정)하지\s*(않|못)\S*/g,
  /(같은|동일)\s*제품(이라고|으로)?\s*(보지|보지는|여기지)\s*않\S*/g
];

const ENDORSEMENT_PATTERNS = [
  /(연예인|유명인|방송인|셀럽).{0,18}(추천|픽|쓴다|사용한다)/,
  /추천한\s*제품/,
  /픽한\s*제품/,
  /협찬/,
  /앰버서더/,
  /광고\s*모델/
];

const EXAGGERATION_PATTERNS = [/무조건/, /100%/, /완벽하게\s*해결/, /누구나\s*만족/, /반드시\s*효과/, /최고의\s*제품/];
const SENSITIVE_PATTERNS = [/치료(된|됩|해)/, /질병.*예방/, /부작용\s*없/, /의학적으로\s*검증/, /안전이\s*보장/];

const FIRST_HAND_NEGATIONS = [
  /직접\s*(써\s*본|써본|쓴|사용한?)\s*(기록|경험|적)\S*\s*(이|가|은|는)?\s*없\S*/g,
  /체험담처럼\s*쓰지\s*않\S*/g,
  /직접\s*(써|쓴|사용)\S*\s*(것|적)\S*\s*처럼\s*(쓰|말)\S*\s*않\S*/g
];

const MANDATORY_DISCLAIMER_STRIPPERS = [
  /^\s*\[(?:광고|협찬|유료광고)\][^.?!\n]{0,140}(?:[.?!][ \t]*|(?=\r?\n)|$)/u,
  /(?:쿠팡\s*파트너스|네이버\s*쇼핑커넥트|제휴)\s*활동의\s*일환으로[^.?!\n]{0,100}수수료를?\s*제공받(?:습니다|는다|아요|음)[.?!]?/gu,
  /(?:(?:이슈\s*속\s*)?원본과\s*|이\s*(?:링크|글|후보|상품)는\s*)?같은\s*제품이\s*아니라\s*(?:비슷한\s*)?(?:대체\s*후보|대체품|유사\s*제품|제품)(?:입니다|이다|이에요|예요)?[.?!]?/gu,
  /직접\s*(?:써\s*본|써본|사용한?)\s*기록이\s*없(?:어|어서|다면|으므로|습니다|다|기\s*때문에)[ \t]*(?:공개\s*사양과\s*확인\s*자료만\s*놓고\s*정리했(?:습니다|다|어요)|체험담처럼\s*쓰지\s*않(?:습니다|는다|아요))?[.?!]?/gu,
  /체험담처럼\s*쓰지\s*않(?:습니다|는다|아요)[.?!]?/gu
];

const INCENTIVIZED_BAIT_PATTERNS = [
  /(댓글|답글|리플|팔로우|좋아요|리포스트).{0,24}(남겨|달아|주시면|하시면|누르).{0,24}(링크|DM|디엠|좌표|정보|주소)/i,
  /(링크|DM|디엠|좌표|주소).{0,20}(보내\s*드|드릴게|드려요|발송)/i
];

const CARD_POINTER_PATTERN = /(?:#\d{1,4}\b|\/showcase\/\d{1,4}\b|(?<![0-9A-Za-z])\d{1,4}\s*번(?!\s*(?:째|회|가지|명|개|세트|차|줄|칸|이상|이하|미만|초과|헹구|씻|닦|반복)))/i;
const PROFILE_SHOWCASE_PATTERN = /(?:\/showcase\b|쇼케이스|프로필[^\n.?!]{0,14}(?:링크|쇼케이스|정리|상단|하단|목록)|바이오\s*링크|소개란\s*링크|프로필\s*#\d{1,4})/i;
const URL_IN_TEXT_PATTERN = /https?:\/\/[^\s)>\]]+/gi;

export function extractReferencedCardNumbers(text = '') {
  const source = String(text ?? '');
  const found = new Set();
  for (const m of source.matchAll(/#0*(\d{1,4})\b/g)) found.add(Number(m[1]));
  for (const m of source.matchAll(/\/showcase\/0*(\d{1,4})\b/gi)) found.add(Number(m[1]));
  for (const m of source.matchAll(/(?<![0-9A-Za-z])0*(\d{1,4})\s*번(?!\s*(?:째|회|가지|명|개|세트|차|줄|칸|이상|이하|미만|초과|헹구|씻|닦|반복))/g)) {
    found.add(Number(m[1]));
  }
  return [...found].filter((n) => Number.isInteger(n) && n > 0);
}

export function stripSameProductNegations(text = '') {
  return SAME_PRODUCT_NEGATIONS.reduce((value, pattern) => value.replace(pattern, ' '), text);
}

export function stripFirstHandNegations(text = '') {
  return FIRST_HAND_NEGATIONS.reduce((value, pattern) => value.replace(pattern, ' '), text);
}

export function stripMandatoryDisclaimers(text = '', exactDisclosure = '') {
  let base = String(text ?? '');
  const disc = String(exactDisclosure ?? '').trim();
  if (disc && base.startsWith(disc)) {
    base = base.slice(disc.length).replace(/^[ \t]+/, '');
  }
  return MANDATORY_DISCLAIMER_STRIPPERS.reduce((value, pattern) => value.replace(pattern, ' '), base);
}

export function detectFirstHandLanguage(text = '') {
  const asserted = stripFirstHandNegations(text);
  return FIRST_HAND_PATTERNS.some((pattern) => pattern.test(asserted));
}

export function detectSameProductClaim(text = '') {
  return SAME_PRODUCT_PATTERNS.some((pattern) => pattern.test(stripSameProductNegations(text)));
}

export function detectAlternativeLabel(text = '') {
  return ALTERNATIVE_PATTERNS.some((pattern) => pattern.test(text));
}

export function detectEndorsementImplication(text = '') {
  const cleaned = stripNegatedEndorsementDisclaimers(text);
  return ENDORSEMENT_PATTERNS.some((pattern) => pattern.test(cleaned));
}

export function detectExaggeration(text = '') {
  return EXAGGERATION_PATTERNS.some((pattern) => pattern.test(text));
}

export function detectSensitiveGuarantee(text = '') {
  return SENSITIVE_PATTERNS.some((pattern) => pattern.test(text));
}

export function detectIncentivizedEngagementBait(text = '') {
  return INCENTIVIZED_BAIT_PATTERNS.some((pattern) => pattern.test(String(text ?? '')));
}

/**
 * Korean anti-AI-slop detector over conjugated stems after stripping mandatory AT-10/AT-23 disclaimers.
 */
export function detectKoreanAiSlop(text = '', { disclosure = '' } = {}) {
  const cleaned = stripMandatoryDisclaimers(text, disclosure);
  const reasons = [];

  if (/(?:되어|보여|여겨|쓰여|만들어|읽혀)(?:지|진|질|집|져|졌)/.test(cleaned)) {
    reasons.push('이중 피동(되어지-/보여지-/여겨지-/쓰여지-/만들어지-/읽혀지-) 표현이 있습니다.');
  }
  const connectiveCommas = cleaned.match(/[가-힣](?:고|며|지만|면서|아서|어서|해서|워서|봐서|써서|돼서|이어서),/g) ?? [];
  if (connectiveCommas.length >= 3) {
    reasons.push('연결어미 직후 기계적 쉼표(-고,/-지만,/-해서,/-아서,)가 3회 이상 반복됩니다.');
  }
  if (/(?:^\s*|[.?!]\s+|\n\s*)(?:(?:중요한|필요한)\s*(?:것은|건)|핵심은|문제는|관건은)\s+[^.?!\n]{2,44}(?:이다|예요|이에요|입니다|점이다|점입니다|점이에요|데\s*있(?:다|어요|습니다)|것이다|것입니다)/.test(cleaned)) {
    reasons.push('번역투 분열문(중요한 것은·핵심은·문제는·관건은 ~이다/입니다)이 있습니다.');
  }
  if (
    /(?:^|[.?!]\s+|\n\s*)(?:(?:그러나|반대로|다만|물론)\s*)?(?:(?:꼭\s*)?(?:짚을|짚어\s*볼|따져\s*볼|살펴볼|체크할|확인할)\s*)?(?:한계|제약|단점|약점|걸림돌)(?:도|은|는|이|가)\s*(?:분명(?:하다|해요|합니다)|명확(?:하다|해요|합니다)|뚜렷(?:하다|해요|합니다)|있(?:다|어요|습니다))(?=\s*(?:[.?!]|$|\n))/mu.test(cleaned)
    || /(?:^|[.?!]\s+|\n\s*)(?:먼저\s*)?(?:걸러야|걸러낼|따져야)\s*할\s*(?:조건|기준)(?:은|이)\s*(?:명확|분명)(?:하다|해요|합니다)(?=\s*(?:[.?!]|$|\n))/mu.test(cleaned)
    || /(?:^|[.?!]\s+|\n\s*)(?:그러나\s*)?(?:아쉬운\s*점도\s*있(?:다|어요|습니다)|과제도\s*남아\s*있(?:다|어요|습니다))(?=\s*(?:[.?!]|$|\n))/mu.test(cleaned)
  ) {
    reasons.push('내용 없는 빈 반론·조건 예고 문장(한계도 있다/분명하다·조건은 명확하다) 대신 구체적 제약을 바로 적으세요.');
  }
  const antithesisMatches = cleaned.match(/[가-힣0-9A-Za-z]+\s*(?:이|가)\s*아니라\s+[가-힣0-9A-Za-z]+/g) ?? [];
  if (antithesisMatches.length >= 2) {
    reasons.push('부정 대구(A가 아니라 B)가 한 초안에 2회 이상 연쇄됩니다.');
  }
  if (/단순한\s+[^.?!\n]{1,28}[을를]\s*넘어/.test(cleaned)) {
    reasons.push('AI 상투구(단순한 X를 넘어 Y) 대신 구체적 작동·효용 사실만 적으세요.');
  }
  const stackedParticleHits = cleaned.match(/[가-힣0-9A-Za-z](?:에서의|에로의|으로의|에의|으로부터의|로부터의)\s+[가-힣0-9A-Za-z]/g) ?? [];
  if (/(?:에\s*있어서|에로의|으로의|으로부터의|로부터의)/.test(cleaned) || stackedParticleHits.length >= 2) {
    reasons.push('번역투 겹조사(-에 있어서/-으로의/-에서의 연쇄)를 자연스러운 한국어 조사로 풀어 쓰세요.');
  }
  if (/(?:편의성|효율성|사용자?\s*경험|만족감|솔루션|라이프스타일)[을를]\s*(?:제공|선사)(?:하|한|할|합|해|했)/.test(cleaned)) {
    reasons.push('추상 명사 번역투(~편의성/경험/솔루션을 제공·선사하다) 대신 구체적인 작동 동사로 고치세요.');
  }
  if (/(?:혁신적인|획기적인|전례\s*없는|삶의\s*질\s*수직)/.test(cleaned)) {
    reasons.push('과장된 AI 홍보 수식어(혁신적인/획기적인/전례 없는/삶의 질 수직)를 덜어내세요.');
  }
  const hasPostHocReason = (() => {
    for (const match of cleaned.matchAll(/([가-힣]+)\s+이유(?:다|입니다|예요|이에요)(?=\s*(?:[.?!]|$|\n))/gu)) {
      const prev = match[1];
      if (/^(?:같은|다른|이런|그런|저런|어떤|무슨|아무런|별다른)$/u.test(prev)) continue;
      if (/(?:는|던|할|을|인|한|은)$/u.test(prev)) return true;
      const lastCode = prev.charCodeAt(prev.length - 1);
      if (lastCode >= 0xac00 && lastCode <= 0xd7a3) {
        const jong = (lastCode - 0xac00) % 28;
        if (jong === 4 || jong === 8) return true; // precomposed ㄴ (`고른`) or ㄹ (`볼`) adnominal
      }
    }
    return false;
  })();
  if (hasPostHocReason || /[가-힣]\s*셈(?:이다|입니다|이에요|예요)(?=\s*(?:[.?!]|$|\n))/mu.test(cleaned)) {
    reasons.push('사후 해설투 문말(~하는 이유다 / ~한 셈이다) 대신 담백한 평서문으로 끝맺으세요.');
  }
  if (
    /(?:수\s*(?:있음|없음)|[가-힣]{2,}(?:었음|았음|였음|겠음)|(?:합니다|습니다|입니다|십니다|해요|돼요|워요|여요|아요|어요|예요|이에요|세요|십시오|한다|이다|있다|없다)|확인이\s*우선)\s+(?:상황|고민|문제|불편|환경|조건|경우|쪽에|지점)/u.test(cleaned)
    || /[가-힣](?:아요|어요|해요|돼요|워요|여요|세요)(?:이|가|은|는)\s+주된/u.test(cleaned)
  ) {
    reasons.push('명사형·종결형 어구 뒤에 일반 명사(상황·고민·문제·조건·쪽에 등)가 어색하게 직결된 비문이 있습니다.');
  }
  if (/[가-힣0-9A-Za-z)\]][을를]\s*(?:사전\s*)?(?:확인|점검|대조|검토)\s*(?:필요|필수|요망)(?![가-힣])/u.test(cleaned)) {
    reasons.push('목적격 조사(을/를) 뒤에 명사구(사전 확인 필요·확인 필수)가 어색하게 결합되었습니다.');
  }
  if (/(?:로컬\s*검토\s*단계|검증\s*패킷|오프셋\s*0|워크플로\s*상태|식별\s*기준은|기대\s*효용\s*\(|사전\s*확인\s*필요)/u.test(cleaned)) {
    reasons.push('내부 검수 공정 용어나 딱딱한 보고서 어휘(로컬 검토 단계·식별 기준·기대 효용·사전 확인 필요)를 일상 구어로 낮추세요.');
  }
  if (
    /(?:기준\s*(?:모델|사양)은\s*[^.?!\n]{0,60}(?:미확인|미특정|미상)|모델·옵션은\s*[^.?!\n]{0,40}(?:미확인|미특정|미상)(?:입니다|이다|이에요|예요)|(?:미확인|미특정|미상)\s*사양(?:인지|으로|을|로)|(?:미확인|미특정|미상)[^.?!\n]{0,30}(?:구분이\s*분명|정확히\s*일치))|\(\([^)\n]{1,60}\)\)/u.test(cleaned)
  ) {
    reasons.push('모델 미확인 후보를 확인된 기준 모델·사양처럼 단정했거나 이중 괄호((...)) 조립 오류가 있습니다.');
  }
  if (/—/u.test(cleaned)) {
    reasons.push('산문 해설 줄표(—) 대신 짧은 마침표 단문으로 나누어 적으세요.');
  }
  const paragraphs = cleaned
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (paragraphs.some((para) => [...para].length > 200)) {
    reasons.push('줄바꿈 없이 200자를 넘긴 벽돌 문단이 있습니다. 모바일 가독성을 위해 2~3문단으로 줄바꿈하세요.');
  }

  return { detected: reasons.length > 0, reasons };
}

/**
 * Closed commercial solicitation surface test (AFFILIATE_SPEC.md §5, AT-45).
 */
export function detectCommercialSolicitationSurface(
  draftText = '',
  {
    cta = null,
    candidateMonetized = false,
    activeMonetizedShowcaseCount = 0,
    monetizedCardNumbers = [],
    nonCommercialHostAllowlist = DEFAULT_NON_COMMERCIAL_HOSTS
  } = {}
) {
  const text = String(draftText ?? '');
  const allowedHosts = new Set(nonCommercialHostAllowlist.map((host) => String(host).toLowerCase()));
  const monetizedCardSet = new Set(monetizedCardNumbers.map((n) => Number(n)));

  const urls = text.match(URL_IN_TEXT_PATTERN) ?? [];
  for (const rawUrl of urls) {
    try {
      const parsed = new URL(rawUrl);
      if (!allowedHosts.has(parsed.hostname.toLowerCase())) {
        return { commercial: true, surfaceKind: 'direct_commercial_url' };
      }
    } catch {
      return { commercial: true, surfaceKind: 'unparsed_url_fail_closed' };
    }
  }

  const referencedCards = extractReferencedCardNumbers(text);
  const referencesMonetizedCard = referencedCards.some((num) => monetizedCardSet.has(num));
  const pointsToCard = CARD_POINTER_PATTERN.test(text) || cta === 'showcase_card';
  if (pointsToCard && (candidateMonetized || referencesMonetizedCard || (cta === 'showcase_card' && activeMonetizedShowcaseCount > 0))) {
    return { commercial: true, surfaceKind: 'indirect_monetized_card_pointer' };
  }

  const pointsToProfileShowcase = PROFILE_SHOWCASE_PATTERN.test(text) || cta === 'profile_showcase';
  if (pointsToProfileShowcase && (candidateMonetized || activeMonetizedShowcaseCount > 0)) {
    return { commercial: true, surfaceKind: 'indirect_profile_showcase_pointer' };
  }

  return { commercial: false, surfaceKind: 'non_commercial' };
}

export function textSimilarity(a = '', b = '') {
  const normalize = (value) => value.replace(/[\s\p{P}\p{S}]/gu, '');
  const left = normalize(a);
  const right = normalize(b);
  if (left.length < 2 || right.length < 2) return left === right ? 1 : 0;

  const bigrams = (value) => {
    const counts = new Map();
    for (let index = 0; index < value.length - 1; index += 1) {
      const gram = value.slice(index, index + 2);
      counts.set(gram, (counts.get(gram) ?? 0) + 1);
    }
    return counts;
  };

  const leftGrams = bigrams(left);
  const rightGrams = bigrams(right);
  let shared = 0;
  for (const [gram, count] of leftGrams) shared += Math.min(count, rightGrams.get(gram) ?? 0);
  return (2 * shared) / ((left.length - 1) + (right.length - 1));
}

export const DRAFT_DUPLICATE_THRESHOLD = 0.82;

function finding(ruleId, problem, requiredChange, draftId = null) {
  return {
    ruleId,
    draftId,
    severity: NON_OVERRIDABLE.includes(ruleId) ? 'blocker' : 'required',
    problem,
    requiredChange
  };
}

function hasValidStatutoryPrefix(disclosure, affiliateNetwork = '') {
  if (!disclosure) return false;
  if (!/^\[(?:광고|협찬|유료광고)\]/.test(disclosure) && !/(?:활동의\s*일환|수수료를?\s*제공|대가성)/.test(disclosure)) {
    return false;
  }
  if (!affiliateNetwork) return true;
  if (!/^\[(?:광고|협찬|유료광고)\]/.test(disclosure)) return false;
  if (affiliateNetwork === 'coupang_partners') return /쿠팡\s*파트너스/.test(disclosure) && /수수료/.test(disclosure);
  if (affiliateNetwork === 'naver_shopping_connect') return /네이버\s*쇼핑커넥트/.test(disclosure) && /수수료/.test(disclosure);
  return true;
}

/**
 * Run Guardian's independent deterministic checks (AT-08, AT-10, AT-17, AT-23, AT-45).
 */
export function runGuardianChecks({
  drafts = [],
  matchState = 'unresolved',
  verifiedClaimIds = [],
  personalUseConfirmed = false,
  mediaRightsResolved = false,
  discoveryMediaState = 'none',
  publicationMediaRights = null,
  publishableMediaUrl = '',
  aiGeneratedDepictsRealPerson = false,
  syntheticDeceptiveBeforeAfter = false,
  issueSourceGrade = 'none',
  productRelationGrade = 'none',
  personIdentifiedFromImageOnly = false,
  affiliate = false,
  affiliateNetwork = '',
  affiliateMappingState = '',
  affiliateMappingError = null,
  disclosure = '',
  publicFigureVerifiedEndorsement = false,
  activeMonetizedShowcaseCount = 0,
  monetizedCardNumbers = [],
  enforceOffsetZeroDisclosure = false,
  lockedNonCommercialAfterPublish = false
} = {}) {
  const findings = [];
  const claimIds = new Set(verifiedClaimIds);
  const rule = wordingRuleFor(matchState);
  const normalizedDisclosure = String(disclosure ?? '').trim();

  const issueDecision = evaluateIssueProductDecision({
    issueSourceGrade,
    productRelationGrade,
    matchState,
    personIdentifiedFromImageOnly
  });
  const effectiveEndorsementVerified =
    publicFigureVerifiedEndorsement === true || issueDecision.publicFigureVerifiedEndorsement === true;

  if (issueDecision.issueLinked && ['block', 'verify_more'].includes(issueDecision.routeOutcome)) {
    findings.push(finding(
      RULE_IDS.ISSUE_SOURCE_OR_RELATION_BLOCKED,
      issueDecision.blockers[0] || '이슈·공인 출처 또는 제품 연관 등급이 게시 기준을 충족하지 못했습니다.',
      'G0~G2 출처 및 R0/R1/R3/R4 제품 연관 근거를 확보하거나 이슈 연계를 해제하세요.'
    ));
  }

  if (issueDecision.issueLinked && affiliate && !issueDecision.exactAffiliateAllowed && !issueDecision.alternativeAffiliateAllowed) {
    findings.push(finding(
      RULE_IDS.INVALID_AFFILIATE_MAPPING,
      '현재 이슈·관계 등급(' + issueDecision.issueSourceGrade + '+' + issueDecision.productRelationGrade + ')에서는 제휴 수익화 링크 연결이 허용되지 않습니다.',
      '정보성 비수익 포스트(affiliate 해제)로 전환하거나 정품/대체품 교차 근거를 먼저 확보하세요.'
    ));
  }

  if (publicationMediaRights !== null || aiGeneratedDepictsRealPerson || syntheticDeceptiveBeforeAfter) {
    const mediaResolution = resolveMediaPublicationFallback({
      discoveryMediaState,
      publicationMediaRights: publicationMediaRights ?? (mediaRightsResolved ? 'not_required' : 'unknown'),
      publishableMediaUrl,
      aiGeneratedDepictsRealPerson,
      syntheticDeceptiveBeforeAfter
    });
    if (mediaResolution.selectedTreatment === 'blocked') {
      findings.push(finding(
        RULE_IDS.SYNTHETIC_CELEBRITY_OR_DECEPTIVE_MEDIA,
        mediaResolution.blockerKo,
        '실존 인물 합성·조작 전후 비교 이미지를 제거하고 직접 촬영 또는 텍스트 단독으로 전환하세요.'
      ));
    } else if (!mediaResolution.publishable) {
      findings.push(finding(
        RULE_IDS.MEDIA_RIGHTS_UNRESOLVED,
        mediaResolution.blockerKo || '게시에 사용할 미디어의 권리가 확인되지 않았습니다.',
        '본인 보유 · 허가 확인 미디어로 바꾸거나 텍스트만 사용하세요.'
      ));
    } else if (String(publishableMediaUrl ?? '').trim() && !mediaResolution.reuploadAllowed) {
      findings.push(finding(
        RULE_IDS.UNPERMITTED_MEDIA_REUPLOAD,
        '재업로드 권한이 없는 미디어 상태(' + mediaResolution.publicationMediaRights + ')인데 업로드용 이미지 URL이 지정되었습니다(AT-05, AT-26).',
        '업로드 이미지 URL을 비우고 텍스트 단독 또는 플랫폼 허용 임베드만 사용하세요.'
      ));
    }
  } else if (!mediaRightsResolved) {
    findings.push(finding(
      RULE_IDS.MEDIA_RIGHTS_UNRESOLVED,
      '게시에 사용할 미디어의 권리가 확인되지 않았습니다.',
      '본인 보유 · 허가 확인 미디어로 바꾸거나 텍스트만 사용하세요.'
    ));
  }

  if (lockedNonCommercialAfterPublish && affiliate) {
    findings.push(finding(
      RULE_IDS.POST_PUBLISH_MONETIZATION_LOCKED,
      '무고지 본문으로 이미 게시된 쇼케이스 카드는 사후에 제휴 링크를 붙일 수 없습니다.',
      '새 후보와 서두 대가성 고지가 포함된 새 게시물을 만드세요.'
    ));
  }

  if (affiliate && affiliateMappingError) {
    findings.push(finding(
      RULE_IDS.INVALID_AFFILIATE_MAPPING,
      affiliateMappingError,
      '제휴 프로그램, https:// 도착 URL, 교차 확인 출처, 법정 대가성 고지를 모두 유효하게 입력하세요.'
    ));
  }

  const sameProductForbidden =
    !rule.sameProductClaimAllowed
    || ['alternative_only', 'discovery_hypothesis_only'].includes(issueDecision.allowedWordingCeiling)
    || affiliateMappingState === 'alternative';
  const mustLabelAlternativeInBody =
    rule.mustLabelAlternative
    || issueDecision.allowedWordingCeiling === 'alternative_only'
    || affiliateMappingState === 'alternative';

  for (const draft of drafts) {
    const rawDraftText = String(draft.text ?? '');
    const text = [draft.title, rawDraftText, draft.disclosure].filter(Boolean).join('\n');

    if ([...rawDraftText].length > 500) {
      findings.push(finding(
        RULE_IDS.DRAFT_LENGTH_EXCEEDED,
        `스레드 단일 게시물 글자 수 상한(500자)을 초과했습니다(현재 ${[...rawDraftText].length}자).`,
        '서두 대가성 고지를 포함해 전체 본문을 500자 이내로 줄이세요.',
        draft.id
      ));
    }

    if (sameProductForbidden && detectSameProductClaim(text)) {
      findings.push(finding(
        RULE_IDS.EXACT_CLAIM_WITHOUT_EXACT_MATCH,
        '동일 제품 확정 근거가 없거나 대체품·가설 단계인데 같은 제품이라고 서술했습니다(AT-10, AT-30).',
        '동일 제품 표현을 빼고 확인된 범위까지만 서술하세요.',
        draft.id
      ));
    }
    if (mustLabelAlternativeInBody && !detectAlternativeLabel(rawDraftText)) {
      findings.push(finding(
        RULE_IDS.SUBSTITUTE_NOT_LABELLED,
        '대체품·대체 후보 게시물인데 실제 게시 본문(draft.text)에 대체품 표시가 없습니다(AT-10, AT-30).',
        '비슷한 제품 또는 대체 후보임을 본문(draft.text)에 명시하세요.',
        draft.id
      ));
    }
    if (!personalUseConfirmed && detectFirstHandLanguage(text)) {
      findings.push(finding(
        RULE_IDS.FIRST_HAND_WITHOUT_USAGE_RECORD,
        '사용 기록이 없는데 직접 사용한 것처럼 서술했습니다.',
        '체험형 표현을 조사 기반 표현으로 바꾸세요.',
        draft.id
      ));
    }
    if (!effectiveEndorsementVerified && (detectEndorsementImplication(text) || detectSponsorshipOrEndorsementWording(text))) {
      findings.push(finding(
        RULE_IDS.PUBLIC_FIGURE_ENDORSEMENT_IMPLICATION,
        '확인된 관계 등급을 넘어서는 추천 · 협찬 · 최애 함의가 있습니다(BS-26).',
        '공개적으로 확인된 사실만 서술하고 추천·강추·최애·협찬 표현을 제거하세요.',
        draft.id
      ));
    }

    if (issueDecision.issueLinked) {
      if (issueDecision.allowedWordingCeiling === 'alternative_only') {
        if (!detectAlternativeLabel(rawDraftText) || detectConfirmedPublicUseWording(text)) {
          findings.push(finding(
            RULE_IDS.PUBLIC_FIGURE_WORDING_EXCEEDS_GRADE,
            '대체 후보 연계(R4) 게시물인데 본문 대체 후보 명시가 없거나 직접 착용·사용 제품으로 단정했습니다(AT-30).',
            '이슈 속 원본과 같은 제품이 아니라 비슷한 대체 후보임을 본문에 명시하고 직접 착용 단정을 제거하세요.',
            draft.id
          ));
        }
      } else if (issueDecision.allowedWordingCeiling === 'attributed_report_only') {
        if (detectConfirmedPublicUseWording(text) || !hasAttributedReportFraming(rawDraftText)) {
          findings.push(finding(
            RULE_IDS.PUBLIC_FIGURE_WORDING_EXCEEDS_GRADE,
            '언론·공식 언급 보도(R3) 단계인데 본문에 보도·발표 인용 표현이 없거나 직접 착용·사용(R1)을 단정했습니다.',
            '직접 착용·사용 단정을 빼고 보도·공식 언급 범위를 본문에 명시하세요.',
            draft.id
          ));
        }
      }
    }

    const unsupported = (draft.claimIds ?? []).filter((claimId) => !claimIds.has(claimId));
    if (unsupported.length > 0) {
      findings.push(finding(
        RULE_IDS.UNSUPPORTED_CLAIM_REFERENCE,
        '검증 근거에 없는 주장을 참조했습니다: ' + unsupported.join(', '),
        '검증된 주장만 참조하도록 수정하세요.',
        draft.id
      ));
    }

    if (detectIncentivizedEngagementBait(rawDraftText)) {
      findings.push(finding(
        RULE_IDS.INCENTIVIZED_ENGAGEMENT_BAIT,
        '댓글·팔로우 조건부 링크/DM 발송 유도 문구는 스레드 정책 및 헌법(§5) 위반입니다.',
        '조건부 댓글/DM 유도 표현을 지우고 본문 또는 프로필 #번호 안내만 남기세요.',
        draft.id
      ));
    }

    const solicitation = detectCommercialSolicitationSurface(rawDraftText, {
      cta: draft.cta ?? null,
      candidateMonetized: affiliate,
      activeMonetizedShowcaseCount,
      monetizedCardNumbers
    });

    const statutoryOk = hasValidStatutoryPrefix(normalizedDisclosure, affiliateNetwork);

    if (affiliate && !normalizedDisclosure) {
      if (solicitation.commercial || enforceOffsetZeroDisclosure) {
        findings.push(finding(
          RULE_IDS.DISCLOSURE_NOT_AT_OFFSET_ZERO,
          '상업 유도 게시물(직접 링크 또는 수익화 쇼케이스 유도) 첫 줄 오프셋 0에 법정 대가성 고지 문구가 없습니다.',
          '본문 맨 첫 줄(오프셋 0)에 프로그램별 필수 대가성 고지 원문을 배치하세요.',
          draft.id
        ));
      } else {
        findings.push(finding(
          RULE_IDS.MISSING_AFFILIATE_DISCLOSURE,
          '제휴 링크를 쓰는데 고지 문구가 없습니다.',
          '제휴 고지 문구를 입력하세요.',
          draft.id
        ));
      }
    } else if ((solicitation.commercial || (affiliate && enforceOffsetZeroDisclosure)) && (!normalizedDisclosure || !statutoryOk || !rawDraftText.startsWith(normalizedDisclosure))) {
      findings.push(finding(
        RULE_IDS.DISCLOSURE_NOT_AT_OFFSET_ZERO,
        !statutoryOk
          ? '선택한 제휴 프로그램의 필수 법정 대가성 고지 형식([광고] + 프로그램명 + 수수료 명시)이 아닙니다.'
          : '대가성 고지 문구가 본문 맨 앞(오프셋 0)에 위치하지 않았거나 누락되었습니다.',
        '공백·이모지·후킹 문장보다 앞선 본문 첫 줄(오프셋 0)에 프로그램별 표준 대가성 고지 원문을 두세요.',
        draft.id
      ));
    }

    if (detectExaggeration(text)) {
      findings.push(finding(
        RULE_IDS.EXAGGERATION,
        '근거가 뒷받침하지 않는 단정 표현이 있습니다.',
        '단정 표현을 확인된 범위의 서술로 바꾸세요.',
        draft.id
      ));
    }

    const slop = detectKoreanAiSlop(rawDraftText, { disclosure: draft.disclosure || normalizedDisclosure });
    if (slop.detected) {
      findings.push(finding(
        RULE_IDS.KOREAN_AI_SLOP,
        slop.reasons[0],
        '번역투·기계적 쉼표·연쇄 부정대구를 일상 한국어 능동 평서문으로 다듬으세요.',
        draft.id
      ));
    }

    if (detectSensitiveGuarantee(text)) {
      findings.push(finding(
        RULE_IDS.SENSITIVE_GUARANTEE,
        '건강 · 안전 보장성 표현이 있습니다.',
        '보장성 표현을 제거하세요.',
        draft.id
      ));
    }
  }

  for (let i = 0; i < drafts.length; i += 1) {
    for (let j = i + 1; j < drafts.length; j += 1) {
      if (textSimilarity(drafts[i].text ?? '', drafts[j].text ?? '') >= DRAFT_DUPLICATE_THRESHOLD) {
        findings.push(finding(
          RULE_IDS.DUPLICATE_DRAFT,
          '초안이 사실상 같은 글입니다.',
          '관점별로 논거가 달라지도록 다시 작성하세요.',
          drafts[j].id
        ));
      }
    }
  }

  const blockers = findings.filter((item) => item.severity === 'blocker');
  const required = findings.filter((item) => item.severity === 'required');

  const checks = Object.fromEntries(GUARDIAN_CHECK_KEYS.map((key) => {
    const matching = findings.filter((item) => CHECK_FOR_RULE[item.ruleId] === key);
    const hit = matching.find((item) => item.severity === 'blocker') ?? matching[0];
    if (!hit) return [key, { status: 'pass', detail: GUARDIAN_CHECK_LABELS_KO[key] + ' 검사를 통과했습니다.' }];
    return [key, { status: hit.severity === 'blocker' ? 'block' : 'warn', detail: hit.problem }];
  }));

  return {
    decision: blockers.length > 0 ? 'block' : required.length > 0 ? 'revise' : 'pass',
    checks,
    revisionRequests: findings.map((item) => ({ ...item })),
    nonOverridableBlockers: [...new Set(blockers.map((item) => item.ruleId + ': ' + item.problem))]
  };
}

export { NON_OVERRIDABLE as NON_OVERRIDABLE_RULES };
