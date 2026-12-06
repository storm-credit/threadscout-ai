// Deterministic Zero-Dependency Static `/showcase` Site Builder & PKZIP Archive Encoder/Decoder
// (`PLATFORM_DECISION.md`, `SECURITY_ARCHITECTURE.md`, `AT-14`, `AT-17`, `AT-20`, `AT-45`, `AT-46`).
// Produces a self-contained static bundle deployable at `₩0`/month on Cloudflare Pages, Netlify Drop,
// or GitHub Pages (root domain or project subpath) with zero operator endpoints or internal field leaks.

import { deflateRawSync, inflateRawSync } from 'node:zlib';
import {
  PUBLIC_SHOWCASE_ALLOWED_KEYS,
  evaluateShowcaseCardExpiry,
  projectPublicShowcaseCard
} from './public-showcase-projector.mjs';
import {
  buildShowcaseOpenGraphModel,
  escapeXml,
  injectShowcaseOpenGraphHtml,
  renderShowcaseCardSvg,
  renderShowcaseOgPngBuffer,
  validateClosedPublicShowcaseCard
} from './showcase-og-renderer.mjs';
import { isValidIsoCalendarTimestamp } from './state-backup-service.mjs';

export const STATIC_SHOWCASE_FORMAT = 'threadscout-static-showcase-v1';

const ALLOWED_CARD_KEY_SET = new Set(PUBLIC_SHOWCASE_ALLOWED_KEYS);
const SAFE_ZIP_REL_PATH = /^(?![/\\])(?!.*(?:^|\/)\.\.?(\/|$))(?!.*\\)[A-Za-z0-9._/-]{1,240}$/;

class SecretLeakDetectedError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SecretLeakDetectedError';
  }
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function isValidIpv4Loopback(host) {
  const m = host.match(/^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  return [m[1], m[2], m[3]].every((oct) => Number(oct) >= 0 && Number(oct) <= 255);
}

/**
 * Exact `PLATFORM_DECISION.md` field-7 loopback set:
 * trailing-dot-normalized `localhost`, `*.localhost`, `127.0.0.0/8`, `::1`, `[::1]`,
 * and `[::ffff:127.0.0.0/104]` (`7f00..7fff` — strictly 4 hex digits `7f[0-9a-f]{2}`).
 */
export function isLoopbackHostname(rawHost = '') {
  const host = String(rawHost ?? '').trim().toLowerCase().replace(/\.+$/, '');
  if (!host) return false;
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  if (isValidIpv4Loopback(host)) return true;
  if (host === '::1' || host === '[::1]') return true;
  const v4MappedDec = host.match(/^\[::ffff:(127\.\d{1,3}\.\d{1,3}\.\d{1,3})\]$/);
  if (v4MappedDec) return isValidIpv4Loopback(v4MappedDec[1]);
  if (/^\[::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}\]$/i.test(host)) return true;
  return false;
}

/**
 * Validate and normalize a public base URL for static `/showcase` hosting (`https://` required except loopback `http://`).
 * Automatically strips trailing slashes and a trailing `/showcase` route suffix, while preserving a 1-segment
 * `*.github.io/showcase` project repository subpath (`basePath: '/showcase'`).
 */
export function normalizeStaticShowcaseBaseUrl(rawBaseUrl) {
  const trimmed = String(rawBaseUrl ?? '').trim();
  if (!trimmed || trimmed.includes('\\') || /%(?:2e|2f|5c|00)/i.test(trimmed)) {
    return {
      ok: false,
      code: 'invalid_public_origin',
      message: '유효한 공개 도메인 주소(https://...)를 입력해 주세요.'
    };
  }
  const schemeSepIdx = trimmed.indexOf('://');
  if (schemeSepIdx > 0) {
    const afterHostSlash = trimmed.indexOf('/', schemeSepIdx + 3);
    if (afterHostSlash >= 0) {
      const rawPathPart = trimmed.slice(afterHostSlash);
      if (/(?:^|\/)\.\.?(?:\/|$)/.test(rawPathPart) || rawPathPart.includes('//')) {
        return {
          ok: false,
          code: 'invalid_public_origin',
          message: '공개 도메인 하위 경로에 상대 경로(..) 또는 중복 슬래시(//)를 사용할 수 없습니다.'
        };
      }
    }
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      code: 'invalid_public_origin',
      message: '유효한 URL 형식이 아닙니다(예: https://my-showcase.pages.dev).'
    };
  }

  if (parsed.username !== '' || parsed.password !== '' || parsed.search !== '' || parsed.hash !== '' || !parsed.hostname) {
    return {
      ok: false,
      code: 'invalid_public_origin',
      message: '공개 도메인 주소에는 인증 정보·쿼리(?...)·해시(#...)를 포함할 수 없습니다.'
    };
  }

  const isLoopback = isLoopbackHostname(parsed.hostname);
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
    return {
      ok: false,
      code: 'invalid_public_origin',
      message: '외부 정적 쇼케이스 도메인은 반드시 https:// 주소여야 합니다(로컬 테스트용 127.0.0.1/localhost 제외).'
    };
  }

  const rawSegments = parsed.pathname.split('/').filter(Boolean);
  for (const seg of rawSegments) {
    if (seg === '.' || seg === '..' || !/^[A-Za-z0-9._~-]+$/.test(seg)) {
      return {
        ok: false,
        code: 'invalid_public_origin',
        message: '공개 도메인 하위 경로에 허용되지 않는 문자가 포함되어 있습니다.'
      };
    }
  }

  const normalizedHost = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  const isSingleSegGithubProjectRepo = normalizedHost.endsWith('.github.io') && rawSegments.length === 1;
  if (
    rawSegments.length > 0
    && rawSegments[rawSegments.length - 1].toLowerCase() === 'showcase'
    && !isSingleSegGithubProjectRepo
  ) {
    rawSegments.pop();
  }

  const basePath = rawSegments.length > 0 ? `/${rawSegments.join('/')}` : '';
  const baseUrl = `${parsed.origin}${basePath}`;

  return {
    ok: true,
    origin: parsed.origin,
    basePath,
    baseUrl,
    showcaseUrl: `${baseUrl}/showcase`
  };
}

function buildStaticHeadersFileContent() {
  return [
    '# Enforced on Cloudflare Pages / Netlify; declared, not enforced on GitHub Pages (mitigated via <meta name="referrer">).',
    '/*',
    '  X-Content-Type-Options: nosniff',
    '  X-Frame-Options: DENY',
    '  Referrer-Policy: no-referrer',
    "  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; font-src 'self' https://cdn.jsdelivr.net data:; img-src 'self' https: data: blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
    '',
    '/api/*.svg',
    "  Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    '',
    '/api/showcase/:slug/card.svg',
    "  Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    ''
  ].join('\n');
}

function buildRootRedirectHtml(showcaseUrl) {
  return `<!doctype html>
<html lang="ko">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="referrer" content="no-referrer" />
    <meta name="robots" content="noindex, nofollow" />
    <meta http-equiv="refresh" content="0; url=./showcase/" />
    <link rel="canonical" href="${escapeXml(showcaseUrl)}" />
    <title>ThreadScout · 검증 실용템 쇼케이스 이동</title>
  </head>
  <body style="font-family:sans-serif;padding:32px;background:#f6f4ee;color:#141613;">
    <p><a href="./showcase/" style="color:#1d543e;font-weight:700;">검증 실용템 쇼케이스로 이동하기 →</a></p>
  </body>
</html>
`;
}

function buildWithdrawnNotFoundHtml(basePath) {
  const indexHref = `${escapeXml(basePath)}/showcase/`;
  return `<!doctype html>
<html lang="ko">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="referrer" content="no-referrer" />
    <meta name="robots" content="noindex, nofollow" />
    <title>만료되었거나 철회된 쇼케이스 카드 · ThreadScout</title>
  </head>
  <body style="margin:0;font-family:Pretendard,-apple-system,BlinkMacSystemFont,'Malgun Gothic',sans-serif;background:#f6f4ee;color:#141613;">
    <main style="max-width:640px;margin:64px auto;padding:28px 24px;background:#fff;border:1px solid #dbd6ca;border-radius:20px;text-align:center;">
      <p style="margin:0 0 8px;color:#1d543e;font-size:12px;font-weight:800;letter-spacing:0.08em;">THREADSCOUT VERIFIED SHOWCASE</p>
      <h1 style="margin:0 0 12px;font-size:22px;line-height:1.35;">요청하신 카드는 유효기간이 만료되었거나 철회되었습니다.</h1>
      <p style="margin:0 0 20px;color:#424740;font-size:15px;line-height:1.6;">근거 보존 기한(7일 / 이슈형 12시간)이 경과했거나 재검토 중일 때는 부분 노출하지 않고 카드 전체를 비공개 처리합니다.</p>
      <a href="${indexHref}" style="display:inline-block;padding:12px 20px;border-radius:12px;background:#141613;color:#fff;text-decoration:none;font-weight:700;">전체 검증 쇼케이스 목록 보기 →</a>
    </main>
  </body>
</html>
`;
}

function prepareStaticShowcaseHtmlTemplate(baseShowcaseHtml, basePath) {
  const escapedBase = escapeXml(basePath);
  const staticMetaBlock = [
    '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    '    <meta name="referrer" content="no-referrer" />',
    `    <meta name="threadscout-static-base" content="${escapedBase}" />`
  ].join('\n');

  let html = String(baseShowcaseHtml ?? '');
  html = html.replace(/<meta\s+name="viewport"\s+content="[^"]*"\s*\/?>/i, () => staticMetaBlock);
  html = html.replace(/<a\s+class="brand"\s+href="\/showcase"\s*>/i, () => `<a class="brand" href="${escapedBase}/showcase/">`);
  html = html.replace(/\s*<a\s+id="studio-return-link"[\s\S]*?<\/a>/i, () => '');
  html = html.replace(
    /<script\s+type="module"\s+src="\/apps\/web\/showcase\.js"\s*><\/script>/i,
    () => `<script type="module" src="${escapedBase}/apps/web/showcase.js"></script>`
  );

  if (
    !html.includes('<meta name="referrer" content="no-referrer" />')
    || !html.includes(`name="threadscout-static-base" content="${escapedBase}"`)
    || html.includes('studio-return-link')
    || !html.includes(`src="${escapedBase}/apps/web/showcase.js"`)
  ) {
    throw new Error('Static showcase HTML template post-replacement verification failed.');
  }
  return html;
}

/**
 * Build the complete deterministic file map for a zero-cost static `/showcase` deployment.
 * Projects strictly closed 9-field `PublicShowcaseCard` records that pass approval, Guardian, `AT-14` suppression,
 * and `7d`/`12h` TTL checks at `now`, plus `expiresAt` wrapper metadata for client-side TTL auto-withdrawal.
 */
export function buildStaticShowcaseFiles(
  state = {},
  {
    publicBaseUrl,
    baseShowcaseHtml,
    showcaseJsSource,
    cardVisualsJsSource,
    now = new Date().toISOString(),
    killSwitchActive = false,
    applySuppressionFn = null,
    assertSafe = null
  } = {}
) {
  if (killSwitchActive) {
    return {
      ok: false,
      code: 'global_kill_switch_active',
      message: '긴급 킬스위치(THREADSCOUT_GLOBAL_KILL_SWITCH)가 활성화되어 정적 쇼케이스 번들을 내보낼 수 없습니다.'
    };
  }
  if (!isValidIsoCalendarTimestamp(now)) {
    return {
      ok: false,
      code: 'invalid_export_timestamp',
      message: '정적 쇼케이스 생성 시각이 유효하지 않습니다.'
    };
  }

  const normUrl = normalizeStaticShowcaseBaseUrl(publicBaseUrl);
  if (!normUrl.ok) return normUrl;

  if (
    typeof baseShowcaseHtml !== 'string' || !baseShowcaseHtml.includes('<title>')
    || typeof showcaseJsSource !== 'string' || !showcaseJsSource.trim()
    || typeof cardVisualsJsSource !== 'string' || !cardVisualsJsSource.trim()
  ) {
    return {
      ok: false,
      code: 'missing_static_template_assets',
      message: '정적 쇼케이스 템플릿 자산(showcase.html / showcase.js / card-visuals.js)을 읽지 못했습니다.'
    };
  }

  const workingState = {
    candidates: Array.isArray(state?.candidates) ? structuredClone(state.candidates) : [],
    suppressionRules: Array.isArray(state?.suppressionRules) ? structuredClone(state.suppressionRules) : []
  };
  if (typeof applySuppressionFn === 'function') {
    applySuppressionFn(workingState, { at: now });
  }

  const entries = [];
  const seenCardNumbers = new Set();

  for (const candidate of workingState.candidates) {
    if (!candidate || candidate.cardNumber == null) continue;
    const projected = projectPublicShowcaseCard(candidate, { now });
    if (!projected.projected || !projected.card) continue;

    const expiry = evaluateShowcaseCardExpiry(candidate, { now });
    if (!expiry || expiry.expired || !isValidIsoCalendarTimestamp(expiry.expiresAt)) continue;

    const cardCheck = validateClosedPublicShowcaseCard(projected.card);
    if (!cardCheck.ok) continue;

    const keys = Object.keys(projected.card);
    if (keys.length !== PUBLIC_SHOWCASE_ALLOWED_KEYS.length || keys.some((k) => !ALLOWED_CARD_KEY_SET.has(k))) {
      return {
        ok: false,
        code: 'showcase_projection_allowlist_violation',
        message: '허용되지 않은 필드가 쇼케이스 카드에 포함되어 정적 번들 생성이 차단되었습니다.'
      };
    }

    if (seenCardNumbers.has(projected.card.cardNumber)) {
      return {
        ok: false,
        code: 'duplicate_showcase_card_number',
        message: `중복된 쇼케이스 카드 번호(${projected.card.cardNumber})가 감지되어 정적 번들 생성이 차단되었습니다.`
      };
    }
    seenCardNumbers.add(projected.card.cardNumber);

    entries.push({
      expiresAt: expiry.expiresAt,
      card: structuredClone(projected.card)
    });
  }

  entries.sort((a, b) => Number(b.card.cardNumber.slice(1)) - Number(a.card.cardNumber.slice(1)));

  const manifestPayload = {
    format: STATIC_SHOWCASE_FORMAT,
    generatedAt: now,
    basePath: normUrl.basePath,
    killSwitchActive: false,
    operatorStudioAvailable: false,
    entries
  };

  if (typeof assertSafe === 'function') {
    const safeCheck = assertSafe(manifestPayload);
    if (!safeCheck.ok) {
      return {
        ok: false,
        code: 'unsafe_secret_token_in_showcase',
        message: '쇼케이스 데이터에 허용되지 않는 시크릿 토큰 또는 환경변수 문자열이 감지되어 차단되었습니다.'
      };
    }
  }

  const files = [];
  const pushText = (relPath, text, contentType) => {
    if (typeof assertSafe === 'function') {
      const textSafe = assertSafe({ file: relPath, text });
      if (!textSafe.ok) {
        throw new SecretLeakDetectedError(`Unsafe token detected in static showcase text asset: ${relPath}`);
      }
    }
    files.push({
      path: relPath,
      content: Buffer.from(text, 'utf8'),
      contentType,
      compressible: true
    });
  };
  const pushBinary = (relPath, buf, contentType, compressible = false) => {
    files.push({
      path: relPath,
      content: Buffer.isBuffer(buf) ? buf : Buffer.from(buf),
      contentType,
      compressible
    });
  };

  try {
    const staticTemplate = prepareStaticShowcaseHtmlTemplate(baseShowcaseHtml, normUrl.basePath);
    const indexOgModel = buildShowcaseOpenGraphModel({
      card: null,
      isDetailRoute: false,
      origin: normUrl.baseUrl,
      killSwitchActive: false
    });
    const indexShowcaseHtml = injectShowcaseOpenGraphHtml(staticTemplate, indexOgModel);

    pushBinary('.nojekyll', Buffer.alloc(0), 'text/plain; charset=utf-8', false);
    pushText('_headers', buildStaticHeadersFileContent(), 'text/plain; charset=utf-8');
    pushText('index.html', buildRootRedirectHtml(normUrl.showcaseUrl), 'text/html; charset=utf-8');
    pushText('404.html', buildWithdrawnNotFoundHtml(normUrl.basePath), 'text/html; charset=utf-8');
    pushText('apps/web/card-visuals.js', cardVisualsJsSource, 'text/javascript; charset=utf-8');
    pushText('apps/web/showcase.js', showcaseJsSource, 'text/javascript; charset=utf-8');
    pushText('api/showcase-static.json', `${JSON.stringify(manifestPayload, null, 2)}\n`, 'application/json; charset=utf-8');
    pushBinary('api/showcase-og.png', renderShowcaseOgPngBuffer(null), 'image/png', false);
    pushText('showcase/index.html', indexShowcaseHtml, 'text/html; charset=utf-8');

    for (const entry of entries) {
      const slug = entry.card.cardNumber.slice(1);
      if (!/^\d{3,}$/.test(slug)) {
        return {
          ok: false,
          code: 'invalid_card_slug',
          message: `유효하지 않은 쇼케이스 슬러그(${slug})입니다.`
        };
      }
      const cardOgModel = buildShowcaseOpenGraphModel({
        card: entry.card,
        isDetailRoute: true,
        origin: normUrl.baseUrl,
        killSwitchActive: false
      });
      const detailHtml = injectShowcaseOpenGraphHtml(staticTemplate, cardOgModel);
      pushText(`showcase/${slug}/index.html`, detailHtml, 'text/html; charset=utf-8');
      pushBinary(`api/showcase/${slug}/og.png`, renderShowcaseOgPngBuffer(entry.card), 'image/png', false);
      pushText(`api/showcase/${slug}/card.svg`, renderShowcaseCardSvg(entry.card), 'image/svg+xml; charset=utf-8');
    }
  } catch (error) {
    if (error instanceof SecretLeakDetectedError) {
      return {
        ok: false,
        code: 'unsafe_secret_token_in_showcase',
        message: '정적 쇼케이스 렌더링 자산에서 허용되지 않는 시크릿 문자열이 감지되어 차단되었습니다.'
      };
    }
    return {
      ok: false,
      code: 'static_showcase_render_failed',
      message: error?.message || '정적 쇼케이스 자산 생성 중 오류가 발생했습니다.'
    };
  }

  return {
    ok: true,
    baseUrl: normUrl.baseUrl,
    basePath: normUrl.basePath,
    showcaseUrl: normUrl.showcaseUrl,
    cardCount: entries.length,
    generatedAt: now,
    files
  };
}

function toDosDateTime(isoString = '2026-01-01T00:00:00.000Z') {
  const d = new Date(isoString);
  const valid = Number.isFinite(d.getTime());
  const year = Math.min(2107, Math.max(1980, valid ? d.getUTCFullYear() : 2026));
  const month = valid ? d.getUTCMonth() + 1 : 1;
  const day = valid ? d.getUTCDate() : 1;
  const hours = valid ? d.getUTCHours() : 0;
  const minutes = valid ? d.getUTCMinutes() : 0;
  const seconds = valid ? Math.floor(d.getUTCSeconds() / 2) : 0;

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

/**
 * Encode `files` (`Array<{ path: string, content: Buffer, compressible?: boolean }>`) into a standard
 * deterministic PKZIP (`PK\x03\x04` / `PK\x01\x02` / `PK\x05\x06`, UTF-8 flag `0x0800`) buffer.
 * Rejects path traversal (`..`), leading slashes, backslashes, or duplicate entry paths fail-closed.
 */
export function encodeDeterministicZipArchive(files = [], { mtimeIso = '2026-01-01T00:00:00.000Z' } = {}) {
  if (!Array.isArray(files) || files.length === 0) {
    throw new Error('Cannot encode an empty ZIP archive.');
  }
  if (files.length > 65535) {
    throw new Error('ZIP entry count exceeds standard 16-bit PKZIP limit.');
  }

  const { dosTime, dosDate } = toDosDateTime(mtimeIso);
  const seenPaths = new Set();
  const localChunks = [];
  const centralChunks = [];
  let localOffset = 0;

  for (const item of files) {
    const relPath = String(item?.path ?? '');
    if (!SAFE_ZIP_REL_PATH.test(relPath) || seenPaths.has(relPath)) {
      throw new Error(`Unsafe or duplicate ZIP entry path: ${relPath}`);
    }
    seenPaths.add(relPath);

    const rawBuf = Buffer.isBuffer(item.content) ? item.content : Buffer.from(item.content ?? '');
    const nameBuf = Buffer.from(relPath, 'utf8');
    const crc = computeCrc32(rawBuf);

    let method = 0; // STORE
    let payloadBuf = rawBuf;
    if (item.compressible !== false && rawBuf.length >= 64) {
      const deflated = deflateRawSync(rawBuf, { level: 9 });
      if (deflated.length < rawBuf.length) {
        method = 8; // DEFLATE
        payloadBuf = deflated;
      }
    }

    const flags = 0x0800; // UTF-8 filename encoding
    const versionNeeded = 20; // 2.0 (DEFLATE + folders)
    const versionMadeBy = 20;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(versionNeeded, 4);
    localHeader.writeUInt16LE(flags, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payloadBuf.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(versionMadeBy, 4);
    centralHeader.writeUInt16LE(versionNeeded, 6);
    centralHeader.writeUInt16LE(flags, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payloadBuf.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(localOffset, 42);

    localChunks.push(localHeader, nameBuf, payloadBuf);
    centralChunks.push(centralHeader, nameBuf);
    localOffset += localHeader.length + nameBuf.length + payloadBuf.length;
  }

  const centralDirBuf = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(localOffset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, centralDirBuf, eocd]);
}

/**
 * Decode and CRC-verify a PKZIP archive buffer into a `Map<string, Buffer>` fail-closed.
 * Enforces single-disk EOCD bounds, exact central directory end pointer, GPBF flag parity,
 * `SAFE_ZIP_REL_PATH` (zip-slip guard), exact uncompressed byte length, and CRC-32 match.
 */
export function decodeZipArchiveEntries(zipBuffer) {
  if (!Buffer.isBuffer(zipBuffer) || zipBuffer.length < 22) {
    throw new Error('Invalid or truncated ZIP buffer.');
  }

  let eocdOffset = -1;
  const minSearch = Math.max(0, zipBuffer.length - 65557);
  for (let i = zipBuffer.length - 22; i >= minSearch; i -= 1) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('ZIP End of Central Directory signature not found.');
  }

  const diskNum = zipBuffer.readUInt16LE(eocdOffset + 4);
  const centralDiskNum = zipBuffer.readUInt16LE(eocdOffset + 6);
  const diskEntries = zipBuffer.readUInt16LE(eocdOffset + 8);
  const entryCount = zipBuffer.readUInt16LE(eocdOffset + 10);
  const centralSize = zipBuffer.readUInt32LE(eocdOffset + 12);
  const centralOffset = zipBuffer.readUInt32LE(eocdOffset + 16);
  const eocdCommentLen = zipBuffer.readUInt16LE(eocdOffset + 20);

  if (
    diskNum !== 0
    || centralDiskNum !== 0
    || diskEntries !== entryCount
    || eocdOffset + 22 + eocdCommentLen !== zipBuffer.length
    || centralOffset + centralSize !== eocdOffset
  ) {
    throw new Error('Corrupted or multi-disk ZIP End of Central Directory bounds.');
  }

  const entries = new Map();
  let ptr = centralOffset;
  for (let idx = 0; idx < entryCount; idx += 1) {
    if (ptr + 46 > eocdOffset || zipBuffer.readUInt32LE(ptr) !== 0x02014b50) {
      throw new Error('Invalid ZIP central directory entry header.');
    }
    const centralFlags = zipBuffer.readUInt16LE(ptr + 8);
    const method = zipBuffer.readUInt16LE(ptr + 10);
    const expectedCrc = zipBuffer.readUInt32LE(ptr + 16);
    const compSize = zipBuffer.readUInt32LE(ptr + 20);
    const uncompSize = zipBuffer.readUInt32LE(ptr + 24);
    const nameLen = zipBuffer.readUInt16LE(ptr + 28);
    const extraLen = zipBuffer.readUInt16LE(ptr + 30);
    const commentLen = zipBuffer.readUInt16LE(ptr + 32);
    const entryDisk = zipBuffer.readUInt16LE(ptr + 34);
    const localHeaderOffset = zipBuffer.readUInt32LE(ptr + 42);

    if (entryDisk !== 0 || (centralFlags & 0x0009) !== 0) {
      throw new Error('Unsupported encrypted, multi-disk, or data-descriptor ZIP entry.');
    }

    const nameEnd = ptr + 46 + nameLen;
    if (nameEnd + extraLen + commentLen > eocdOffset) {
      throw new Error('Truncated ZIP central directory filename.');
    }
    const entryPath = zipBuffer.subarray(ptr + 46, nameEnd).toString('utf8');
    if (!SAFE_ZIP_REL_PATH.test(entryPath) || entries.has(entryPath)) {
      throw new Error(`Unsafe or duplicate ZIP entry path in archive: ${entryPath}`);
    }

    if (localHeaderOffset + 30 > centralOffset || zipBuffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error(`Missing local file header for ${entryPath}.`);
    }
    const localFlags = zipBuffer.readUInt16LE(localHeaderOffset + 6);
    const localMethod = zipBuffer.readUInt16LE(localHeaderOffset + 8);
    const localCrc = zipBuffer.readUInt32LE(localHeaderOffset + 14);
    const localCompSize = zipBuffer.readUInt32LE(localHeaderOffset + 18);
    const localUncompSize = zipBuffer.readUInt32LE(localHeaderOffset + 22);
    const localNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28);
    if (
      localFlags !== centralFlags
      || localMethod !== method
      || localCrc !== expectedCrc
      || localCompSize !== compSize
      || localUncompSize !== uncompSize
      || localNameLen !== nameLen
    ) {
      throw new Error(`Local/central ZIP header mismatch for ${entryPath}.`);
    }
    const localName = zipBuffer.subarray(localHeaderOffset + 30, localHeaderOffset + 30 + localNameLen).toString('utf8');
    if (localName !== entryPath) {
      throw new Error(`Local/central ZIP filename mismatch for ${entryPath}.`);
    }
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > centralOffset) {
      throw new Error(`Compressed payload out of bounds for ${entryPath}.`);
    }

    const compSlice = zipBuffer.subarray(dataStart, dataEnd);
    let rawOut;
    if (method === 0) {
      rawOut = Buffer.from(compSlice);
    } else if (method === 8) {
      rawOut = inflateRawSync(compSlice, { maxOutputLength: Math.max(1024, uncompSize + 64) });
    } else {
      throw new Error(`Unsupported ZIP compression method ${method} for ${entryPath}.`);
    }

    if (rawOut.length !== uncompSize) {
      throw new Error(`Uncompressed size mismatch for ${entryPath}.`);
    }
    if (computeCrc32(rawOut) !== expectedCrc) {
      throw new Error(`CRC-32 mismatch for ${entryPath}.`);
    }

    entries.set(entryPath, rawOut);
    ptr = nameEnd + extraLen + commentLen;
  }

  if (ptr !== centralOffset + centralSize) {
    throw new Error('Central directory size mismatch after reading entries.');
  }

  return entries;
}
