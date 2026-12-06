import { downloadSlideCardPng } from './card-visuals.js';

const hasDom = typeof window !== 'undefined' && typeof document !== 'undefined';
const grid = hasDom ? document.querySelector('#showcase-grid') : null;
const form = hasDom ? document.querySelector('#showcase-search-form') : null;
const queryInput = hasDom ? document.querySelector('#showcase-query') : null;
const studioReturnLink = hasDom ? document.querySelector('#studio-return-link') : null;
const staticBaseMeta = hasDom ? document.querySelector('meta[name="threadscout-static-base"]') : null;
const IS_STATIC_SHOWCASE = staticBaseMeta !== null;
const STATIC_BASE_PATH = IS_STATIC_SHOWCASE
  ? String(staticBaseMeta.getAttribute('content') ?? '').trim().replace(/\/+$/, '')
  : '';

const ALLOWED_SHOWCASE_KEYS = new Set([
  'cardNumber',
  'canonicalProductName',
  'matchBadge',
  'verifiedPros',
  'verifiedLimitation',
  'disclosureText',
  'verifiedDestinationUrl',
  'publishableMediaUrl',
  'verifiedAt'
]);

export function isValidIsoTimestampClient(raw) {
  if (typeof raw !== 'string') return false;
  const str = raw.trim();
  if (str !== raw) return false;
  const m = str.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = Number(m[6]);
  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  if (hour > 23 || minute > 59 || second > 59) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return false;
  }
  return Number.isFinite(Date.parse(str));
}

export function isCleanHttpsUrlClient(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed !== rawUrl) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && parsed.username === '' && parsed.password === '' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function isValidClosedShowcaseCardClient(card) {
  if (!card || typeof card !== 'object' || Array.isArray(card)) return false;
  const keys = Object.keys(card);
  if (keys.length !== ALLOWED_SHOWCASE_KEYS.size || keys.some((k) => !ALLOWED_SHOWCASE_KEYS.has(k))) {
    return false;
  }
  if (typeof card.cardNumber !== 'string' || !/^#\d{3,}$/.test(card.cardNumber)) return false;
  if (typeof card.canonicalProductName !== 'string' || !card.canonicalProductName.trim()) return false;
  if (card.matchBadge !== 'exact' && card.matchBadge !== 'alternative') return false;
  if (!Array.isArray(card.verifiedPros) || card.verifiedPros.length < 1 || card.verifiedPros.length > 3) return false;
  if (card.verifiedPros.some((p) => typeof p !== 'string' || !p.trim())) return false;
  if (typeof card.verifiedLimitation !== 'string' || !card.verifiedLimitation.trim()) return false;
  if (!isValidIsoTimestampClient(card.verifiedAt)) return false;

  if (card.verifiedDestinationUrl !== null && !isCleanHttpsUrlClient(card.verifiedDestinationUrl)) {
    return false;
  }
  if (card.disclosureText !== null) {
    if (
      typeof card.disclosureText !== 'string'
      || card.disclosureText.length === 0
      || card.disclosureText !== card.disclosureText.trim()
      || [...card.disclosureText].length > 500
    ) {
      return false;
    }
  }
  if ((card.verifiedDestinationUrl !== null) !== (card.disclosureText !== null)) {
    return false;
  }
  if (card.publishableMediaUrl !== null && !isCleanHttpsUrlClient(card.publishableMediaUrl)) {
    return false;
  }
  return true;
}

export function selectActiveStaticShowcaseCards(data, nowMs = Date.now()) {
  if (
    !data
    || typeof data !== 'object'
    || data.format !== 'threadscout-static-showcase-v1'
    || data.killSwitchActive === true
    || !Array.isArray(data.entries)
    || !Number.isFinite(nowMs)
  ) {
    return { ok: false, cards: [] };
  }
  const activeCards = [];
  const seenCardNumbers = new Set();
  for (const entry of data.entries) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    if (!isValidIsoTimestampClient(entry.expiresAt)) continue;
    if (!isValidClosedShowcaseCardClient(entry.card)) continue;
    if (seenCardNumbers.has(entry.card.cardNumber)) {
      return { ok: false, cards: [] };
    }
    seenCardNumbers.add(entry.card.cardNumber);
    if (Date.parse(entry.expiresAt) - nowMs <= 0) continue;
    activeCards.push(entry.card);
  }
  activeCards.sort((a, b) => Number(b.cardNumber.slice(1)) - Number(a.cardNumber.slice(1)));
  return { ok: true, cards: activeCards };
}

export function filterCardsClientSide(cards, rawQuery = '') {
  const trimmed = String(rawQuery ?? '').trim();
  if (!trimmed) return cards.slice(0, 50);
  const numMatch = trimmed.match(/^#?0*(\d{1,5})$/);
  if (numMatch) {
    const numeric = Number(numMatch[1]);
    return cards.filter((card) => Number(card.cardNumber.slice(1)) === numeric);
  }
  const needle = trimmed.toLowerCase().normalize('NFD');
  return cards
    .filter((card) =>
      [card.cardNumber, card.canonicalProductName, ...(card.verifiedPros ?? []), card.verifiedLimitation]
        .join(' ')
        .toLowerCase()
        .normalize('NFD')
        .includes(needle)
    )
    .slice(0, 30);
}

export function normalizeShowcasePathname(
  rawPathname = '',
  { isStaticShowcase = IS_STATIC_SHOWCASE, staticBasePath = STATIC_BASE_PATH } = {}
) {
  let relPath = String(rawPathname || '/');
  const cleanBase = String(staticBasePath || '').replace(/\/+$/, '');
  if (isStaticShowcase && cleanBase && (relPath === cleanBase || relPath.startsWith(`${cleanBase}/`))) {
    relPath = relPath.slice(cleanBase.length) || '/';
  }
  relPath = relPath.replace(/\/index\.html$/i, '') || '/';
  return relPath.length > '/showcase/'.length ? relPath.replace(/\/$/, '') : relPath;
}

export function resolveDestinationReferrerPolicyForLocation(loc = hasDom ? window.location : { hostname: '', protocol: 'http:' }) {
  const host = String(loc?.hostname ?? '').toLowerCase().replace(/\.+$/, '');
  const v4Match = host.match(/^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  const v4MappedDec = host.match(/^\[::ffff:127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\]$/);
  const validOctets = (m) => Boolean(m && [m[1], m[2], m[3]].every((o) => Number(o) >= 0 && Number(o) <= 255));
  const isLoopback =
    host === 'localhost'
    || host.endsWith('.localhost')
    || validOctets(v4Match)
    || host === '::1'
    || host === '[::1]'
    || validOctets(v4MappedDec)
    || /^\[::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}\]$/i.test(host);
  return loc?.protocol === 'https:' && !isLoopback ? 'origin' : 'no-referrer';
}

function syncStudioLink(data) {
  if (studioReturnLink) {
    studioReturnLink.hidden = IS_STATIC_SHOWCASE || data?.operatorStudioAvailable !== true;
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function resolveDestinationLabel(rawUrl = '', disclosureText = '') {
  try {
    const host = new URL(String(rawUrl)).hostname.toLowerCase();
    const disc = String(disclosureText ?? '');
    if ((host === 'coupa.ng' || host === 'coupang.com' || host.endsWith('.coupang.com')) && (!disc || /쿠팡/.test(disc))) {
      return '쿠팡에서 확인 ↗';
    }
    if ((host === 'naver.me' || host === 'naver.com' || host.endsWith('.naver.com')) && (!disc || /네이버/.test(disc))) {
      return '네이버에서 확인 ↗';
    }
  } catch { /* neutral fallback */ }
  return '공식 판매처에서 확인 ↗';
}

function toCardShareUrl(cardNumber = '') {
  const slug = String(cardNumber ?? '').trim().replace(/^#/, '');
  return STATIC_BASE_PATH
    ? `${window.location.origin}${STATIC_BASE_PATH}/showcase/${encodeURIComponent(slug)}`
    : `${window.location.origin}/showcase/${encodeURIComponent(slug)}`;
}

function cardHtml(card) {
  const badgeText = card.matchBadge === 'exact' ? '동일 모델 확인' : '검증 대체품';
  const disclosureBlock = card.disclosureText
    ? `<p class="disclosure-banner">${escapeHtml(card.disclosureText)}</p>`
    : '';
  const mediaBlock = card.publishableMediaUrl
    ? `<img class="card-media" src="${escapeHtml(card.publishableMediaUrl)}" alt="${escapeHtml(card.canonicalProductName)}" referrerpolicy="no-referrer" loading="lazy" />`
    : '';
  const prosItems = (card.verifiedPros ?? []).map((item) => `<li>${escapeHtml(item)}</li>`).join('');
  const destLabel = resolveDestinationLabel(card.verifiedDestinationUrl, card.disclosureText);
  const destRefPolicy = resolveDestinationReferrerPolicyForLocation(window.location);
  const destinationBtn = card.verifiedDestinationUrl
    ? `<a class="dest-btn" href="${escapeHtml(card.verifiedDestinationUrl)}" target="_blank" rel="noopener sponsored nofollow" referrerpolicy="${escapeHtml(destRefPolicy)}">${escapeHtml(destLabel)}</a>`
    : '';
  return `
    <article class="showcase-card" data-card-number="${escapeHtml(card.cardNumber)}">
      ${disclosureBlock}
      <div class="card-meta-row">
        <span class="card-num">${escapeHtml(card.cardNumber)}</span>
        <span class="match-badge ${card.matchBadge === 'alternative' ? 'alternative' : ''}">${escapeHtml(badgeText)}</span>
      </div>
      ${mediaBlock}
      <h2>${escapeHtml(card.canonicalProductName)}</h2>
      <ul class="pros-list">${prosItems}</ul>
      <div class="limit-box">
        <strong>사기 전 꼭 확인할 한계</strong>
        <span>${escapeHtml(card.verifiedLimitation)}</span>
      </div>
      <div class="card-footer">
        <span class="verified-date">검증 기준일 ${escapeHtml(String(card.verifiedAt ?? '').slice(0, 10))}</span>
        <div class="cta-row">
          ${destinationBtn}
          <button type="button" class="copy-md-btn" data-download-png="${escapeHtml(card.cardNumber)}">요약 이미지 저장</button>
          <button type="button" class="copy-md-btn" data-copy-link="${escapeHtml(card.cardNumber)}">${escapeHtml(card.cardNumber)} 링크 복사</button>
        </div>
      </div>
    </article>`;
}

let renderedCards = [];

async function fetchActiveStaticCards() {
  const res = await fetch(`${STATIC_BASE_PATH}/api/showcase-static.json`, {
    headers: { accept: 'application/json' },
    cache: 'no-store'
  });
  if (!res.ok) return { ok: false, cards: [] };
  const data = await res.json().catch(() => null);
  return selectActiveStaticShowcaseCards(data, Date.now());
}

async function loadCardDetail(cardNumber) {
  if (IS_STATIC_SHOWCASE) {
    syncStudioLink({ operatorStudioAvailable: false });
    const numeric = Number(String(cardNumber ?? '').replace(/^#/, ''));
    if (!Number.isInteger(numeric) || numeric <= 0) {
      renderedCards = [];
      document.title = '만료되었거나 철회된 쇼케이스 카드 · ThreadScout';
      grid.innerHTML = `
        <div class="empty-showcase" data-status="invalid_card_number">
          <strong>유효하지 않은 쇼케이스 카드 주소입니다.</strong>
          <p>#카드번호 또는 한글 제품 키워드로 다시 검색해 주세요.</p>
        </div>`;
      return;
    }
    const manifest = await fetchActiveStaticCards();
    const matched = manifest.ok
      ? (manifest.cards.find((card) => Number(card.cardNumber.slice(1)) === numeric) ?? null)
      : null;
    if (!matched) {
      renderedCards = [];
      document.title = '만료되었거나 철회된 쇼케이스 카드 · ThreadScout';
      grid.innerHTML = `
        <div class="empty-showcase" data-status="withdrawn_or_not_found">
          <strong>요청하신 카드(#${escapeHtml(String(cardNumber).replace(/^#/, ''))})는 유효기간이 만료되었거나 철회되었습니다.</strong>
          <p>근거 보존 기한(7일 / 이슈형 12시간)이 경과했거나 재검토 중일 때는 부분 노출하지 않고 카드 전체를 비공개 처리합니다.</p>
        </div>`;
      return;
    }
    renderedCards = [matched];
    grid.innerHTML = cardHtml(matched);
    return;
  }

  const res = await fetch(`/api/showcase/${encodeURIComponent(cardNumber)}`, {
    headers: { accept: 'application/json' },
    cache: 'no-store'
  });
  const data = await res.json();
  syncStudioLink(data);
  if (!res.ok || !data.card) {
    renderedCards = [];
    grid.innerHTML = `
      <div class="empty-showcase" data-status="${escapeHtml(data.status ?? 'withdrawn_or_not_found')}">
        <strong>요청하신 카드(#${escapeHtml(String(cardNumber).replace(/^#/, ''))})는 유효기간이 만료되었거나 철회되었습니다.</strong>
        <p>근거 보존 기한(7일 / 이슈형 12시간)이 경과했거나 재검토 중일 때는 부분 노출하지 않고 카드 전체를 비공개 처리합니다.</p>
      </div>`;
    return;
  }
  renderedCards = [data.card];
  grid.innerHTML = cardHtml(data.card);
}

async function loadShowcase(query = '') {
  if (IS_STATIC_SHOWCASE) {
    syncStudioLink({ operatorStudioAvailable: false });
    const manifest = await fetchActiveStaticCards();
    renderedCards = manifest.ok ? filterCardsClientSide(manifest.cards, query) : [];
    if (!renderedCards.length) {
      grid.innerHTML = `
        <div class="empty-showcase">
          <strong>${query ? `'${escapeHtml(query)}' 검색 결과가 없습니다.` : '현재 공개된 검증 쇼케이스 카드가 없습니다.'}</strong>
          <p>운영 스튜디오에서 Guardian 검수와 사람 최종 승인을 통과한 정품·대체품 카드만 이곳에 게시되며, 근거 유효기간이 지나거나 수정 중인 카드는 즉시 철회됩니다.</p>
        </div>`;
      return;
    }
    grid.innerHTML = renderedCards.map(cardHtml).join('');
    return;
  }

  const url = `/api/showcase${query ? `?q=${encodeURIComponent(query)}` : ''}`;
  const res = await fetch(url, { headers: { accept: 'application/json' }, cache: 'no-store' });
  const data = await res.json();
  syncStudioLink(data);
  renderedCards = data.cards ?? [];

  if (!renderedCards.length) {
    grid.innerHTML = `
      <div class="empty-showcase">
        <strong>${query ? `'${escapeHtml(query)}' 검색 결과가 없습니다.` : '현재 공개된 검증 쇼케이스 카드가 없습니다.'}</strong>
        <p>운영 스튜디오에서 Guardian 검수와 사람 최종 승인을 통과한 정품·대체품 카드만 이곳에 게시되며, 근거 유효기간이 지나거나 수정 중인 카드는 즉시 철회됩니다.</p>
      </div>`;
    return;
  }

  grid.innerHTML = renderedCards.map(cardHtml).join('');
}

if (hasDom && grid && form && queryInput) {
  grid.addEventListener('click', async (event) => {
    const pngBtn = event.target.closest('[data-download-png]');
    if (pngBtn) {
      const cardNum = pngBtn.dataset.downloadPng;
      const targetCard = renderedCards.find((item) => item.cardNumber === cardNum);
      if (!targetCard) return;
      const prevText = pngBtn.textContent;
      try {
        await downloadSlideCardPng(targetCard);
        pngBtn.textContent = '이미지 저장됨 ✔';
        setTimeout(() => { pngBtn.textContent = prevText; }, 1800);
      } catch {
        pngBtn.textContent = '저장 실패';
        setTimeout(() => { pngBtn.textContent = prevText; }, 1800);
      }
      return;
    }

    const copyBtn = event.target.closest('[data-copy-link]');
    if (!copyBtn) return;
    const cardNum = copyBtn.dataset.copyLink;
    const shareUrl = toCardShareUrl(cardNum);
    const resetLabel = `${cardNum} 링크 복사`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        const temp = document.createElement('textarea');
        temp.value = shareUrl;
        document.body.appendChild(temp);
        temp.select();
        document.execCommand('copy');
        temp.remove();
      }
      copyBtn.textContent = '링크 복사됨 ✔';
      setTimeout(() => { copyBtn.textContent = resetLabel; }, 1800);
    } catch {
      copyBtn.textContent = '복사 실패';
    }
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    loadShowcase(queryInput.value.trim());
  });

  queryInput.addEventListener('input', () => {
    clearTimeout(queryInput.debounce);
    queryInput.debounce = setTimeout(() => loadShowcase(queryInput.value.trim()), 160);
  });

  const normalizedShowcasePath = normalizeShowcasePathname(window.location.pathname);
  const pathMatch = normalizedShowcasePath.match(/^\/showcase\/([^/]+)$/);
  if (pathMatch) {
    let cardSlug = null;
    try {
      cardSlug = decodeURIComponent(pathMatch[1]);
    } catch {
      cardSlug = null;
    }
    if (!cardSlug || !cardSlug.trim()) {
      renderedCards = [];
      grid.innerHTML = `
        <div class="empty-showcase" data-status="invalid_card_number">
          <strong>유효하지 않은 쇼케이스 카드 주소입니다.</strong>
          <p>#카드번호 또는 한글 제품 키워드로 다시 검색해 주세요.</p>
        </div>`;
    } else {
      queryInput.value = cardSlug.startsWith('#') ? cardSlug : `#${cardSlug.padStart(3, '0')}`;
      loadCardDetail(cardSlug);
    }
  } else if (normalizedShowcasePath === '/showcase' || normalizedShowcasePath === '/showcase/') {
    const initialQuery = new URLSearchParams(window.location.search).get('q') ?? '';
    if (initialQuery) queryInput.value = initialQuery;
    loadShowcase(initialQuery);
  } else {
    renderedCards = [];
    grid.innerHTML = `
      <div class="empty-showcase" data-status="invalid_card_number">
        <strong>유효하지 않은 쇼케이스 카드 주소입니다.</strong>
        <p>#카드번호 또는 한글 제품 키워드로 다시 검색해 주세요.</p>
      </div>`;
  }
}
