// Shared client-side `1080x1350` (`4:5`) Threads Visual Carousel Exporter:
// - Slide 1 (`renderSlide1PhotoCoverCanvas` / `downloadSlide1PhotoCoverPng`): Framed Real-Photo Hook Cover
//   gated in code to `['owned', 'user_owned', 'licensed', 'explicitly_licensed']` local files (`<= 20 MiB`, `>= 240x240`),
//   zero server upload, zero external `fetch`, camera EXIF stripped via Canvas PNG re-encode.
// - Slide 2 (`renderSlideCardCanvas` / `downloadSlideCardPng`): Full Inspection Spec & Limitation Card.
// Grounded in Korean consumer inspection-tag typography & WCAG AAA contrast:
// - Mineral Paper `#F7F8F6` / White `#FFFFFF` / Carbon Ink `#141816` (`16.8:1`)
// - Statutory Amber `#FFF3D1` + `#3B2600` (`12.96:1`) pinned verbatim at top when monetized (`AT-45`)
// - Crimson Stop `#FCEEEB` + `#7A1F16` (`9.8:1`) for pre-purchase disqualification boundary
// - Pine Spec `#EDF4F0` + `#184E3B` (`9.4:1`) for corroborated strengths
// - Non-commercial cards omit `#NNN` and `/showcase` pointers to stay 100% solicitation-free (`BS-60`, `UT-05`).
// Strictly consumes closed 9-field `PublicShowcaseCard` payloads — zero unbound fallbacks or wall-clock fabrication (`BS-37`, `BS-61`).

export const SLIDE_WIDTH = 1080;
export const SLIDE_HEIGHT = 1350;

export const SLIDE1_ALLOWED_MIME_TYPES = Object.freeze(['image/jpeg', 'image/png', 'image/webp']);
export const SLIDE1_MAX_FILE_BYTES = 20 * 1024 * 1024;
export const SLIDE1_MIN_IMAGE_PX = 240;
export const SLIDE1_MAX_IMAGE_PX = 12000;
export const SLIDE1_CROP_FOCUSES = Object.freeze(['center', 'top', 'bottom']);
export const SLIDE1_ELIGIBLE_MEDIA_RIGHTS = Object.freeze([
  'owned',
  'user_owned',
  'licensed',
  'explicitly_licensed'
]);

const FONT_STACK = '"Pretendard Variable", Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
const ISO_DATE_PREFIX = /^\d{4}-\d{2}-\d{2}T/;
const CANVAS_DISCLOSURE_TIERS = [
  { fontPx: 22, step: 32 },
  { fontPx: 18, step: 25 },
  { fontPx: 15, step: 20 },
  { fontPx: 13, step: 17 }
];

function isCleanHttpsUrl(rawUrl) {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && parsed.username === '' && parsed.password === '' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

function roundedRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawClippedLeftAccentBar(ctx, x, y, boxW, boxH, radius, barWidth, fillColor) {
  if (typeof ctx.save === 'function' && typeof ctx.clip === 'function' && typeof ctx.restore === 'function') {
    ctx.save();
    roundedRectPath(ctx, x, y, boxW, boxH, radius);
    ctx.clip();
    ctx.fillStyle = fillColor;
    ctx.fillRect(x, y, barWidth, boxH);
    ctx.restore();
  } else {
    roundedRectPath(ctx, x, y, barWidth, boxH, Math.min(6, radius));
    ctx.fillStyle = fillColor;
    ctx.fill();
  }
}

export function measureWrappedLines(ctx, text, maxWidth, maxLines = 4, { allowEllipsis = true } = {}) {
  const raw = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!raw) return [];
  const tokens = raw.split(' ');
  const lines = [];
  let current = '';

  const pushTrimmedEllipsis = (str) => {
    let acc = '';
    for (const ch of [...str]) {
      if (ctx.measureText(`${acc}${ch}…`).width > maxWidth) break;
      acc += ch;
    }
    return `${acc.trim()}…`;
  };

  for (let tIdx = 0; tIdx < tokens.length; tIdx += 1) {
    const token = tokens[tIdx];
    const candidate = current ? `${current} ${token}` : token;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current) {
      if (allowEllipsis && lines.length === maxLines - 1) {
        const rest = tokens.slice(tIdx).join(' ');
        lines.push(pushTrimmedEllipsis(`${current} ${rest}`));
        return lines;
      }
      lines.push(current);
      current = '';
    }
    if (ctx.measureText(token).width <= maxWidth) {
      current = token;
    } else {
      let chunk = '';
      for (const ch of [...token]) {
        if (ctx.measureText(`${chunk}${ch}`).width > maxWidth) {
          if (allowEllipsis && lines.length === maxLines - 1) {
            lines.push(pushTrimmedEllipsis(`${chunk}${ch}`));
            return lines;
          }
          lines.push(chunk);
          chunk = ch;
        } else {
          chunk += ch;
        }
      }
      current = chunk;
    }
  }
  if (current && (!allowEllipsis || lines.length < maxLines)) {
    lines.push(current);
  }
  return lines;
}

async function waitForFontsBounded(timeoutMs = 700, doc = globalThis.document) {
  if (!doc?.fonts?.ready) return;
  await Promise.race([
    doc.fonts.ready.catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, timeoutMs))
  ]);
}

const ALLOWED_SHOWCASE_CARD_KEYS = new Set([
  'cardNumber',
  'canonicalProductName',
  'matchBadge',
  'verifiedPros',
  'verifiedLimitation',
  'publishableMediaUrl',
  'verifiedDestinationUrl',
  'disclosureText',
  'verifiedAt'
]);

function parseAndValidateClosedCard(cardInput = {}) {
  if (!cardInput || typeof cardInput !== 'object' || Array.isArray(cardInput)) {
    throw new Error('유효한 쇼케이스 카드 데이터가 필요합니다.');
  }
  for (const key of Object.keys(cardInput)) {
    if (!ALLOWED_SHOWCASE_CARD_KEYS.has(key)) {
      throw new Error(`허용되지 않은 쇼케이스 카드 속성(${key})이 포함되어 차단되었습니다.`);
    }
  }
  const cardNumber = String(cardInput.cardNumber ?? '').trim();
  if (!/^#\d{3,}$/.test(cardNumber)) {
    throw new Error('유효한 쇼케이스 카드 번호(#NNN)가 필요합니다.');
  }
  const canonicalProductName = String(cardInput.canonicalProductName ?? '').trim();
  if (cardInput.matchBadge !== 'exact' && cardInput.matchBadge !== 'alternative') {
    throw new Error('검증된 매칭 구분(exact 또는 alternative)이 필요합니다.');
  }
  const matchBadge = cardInput.matchBadge;
  const verifiedPros = Array.isArray(cardInput.verifiedPros)
    ? cardInput.verifiedPros.map((p) => String(p ?? '').trim()).filter(Boolean)
    : [];
  const verifiedLimitation = String(cardInput.verifiedLimitation ?? '').trim();
  if (!canonicalProductName || verifiedPros.length < 1 || verifiedPros.length > 3 || !verifiedLimitation) {
    throw new Error('검증된 제품명·핵심 강점(1~3개)·사기 전 한계가 모두 바인딩된 쇼케이스 카드만 요약 이미지를 생성할 수 있습니다.');
  }
  const rawMedia = cardInput.publishableMediaUrl == null ? '' : String(cardInput.publishableMediaUrl).trim();
  if (rawMedia && !isCleanHttpsUrl(rawMedia)) {
    throw new Error('게시 허용 미디어 URL(publishableMediaUrl)은 유효한 https 주소여야 합니다.');
  }
  const rawVerifiedAt = String(cardInput.verifiedAt ?? '').trim();
  if (!ISO_DATE_PREFIX.test(rawVerifiedAt) || !Number.isFinite(Date.parse(rawVerifiedAt))) {
    throw new Error('바인딩된 검증 시각(verifiedAt)이 없는 카드는 요약 이미지를 생성할 수 없습니다.');
  }
  const verifiedDate = rawVerifiedAt.slice(0, 10);
  const rawDest = cardInput.verifiedDestinationUrl == null ? '' : String(cardInput.verifiedDestinationUrl).trim();
  const rawDisclosure = cardInput.disclosureText == null ? '' : String(cardInput.disclosureText).trim();
  const hasDestination = rawDest.length > 0;
  const hasDisclosure = rawDisclosure.length > 0;
  if (hasDestination !== hasDisclosure) {
    throw new Error('수익화 도착 URL과 법정 대가성 고지 원문은 반드시 함께 존재하거나 함께 비어 있어야 합니다.');
  }
  if (
    hasDestination
    && (
      !isCleanHttpsUrl(rawDest)
      || [...rawDisclosure].length > 500
      || !/^\[(광고|협찬|유료광고)\]/u.test(rawDisclosure)
    )
  ) {
    throw new Error('유효한 https 도착 URL 및 오프셋 0 서두 표식([광고]·[협찬]·[유료광고])이 포함된 500자 이내 법정 대가성 고지 원문이 필요합니다.');
  }
  const monetized = hasDestination && hasDisclosure;
  return {
    cardNumber,
    canonicalProductName,
    matchBadge,
    verifiedPros,
    verifiedLimitation,
    verifiedDate,
    rawDisclosure,
    monetized
  };
}

function drawStatutoryDisclosureBanner(ctx, innerX, y, innerW, rawDisclosure) {
  let chosenTier = CANVAS_DISCLOSURE_TIERS[CANVAS_DISCLOSURE_TIERS.length - 1];
  ctx.font = `700 ${chosenTier.fontPx}px ${FONT_STACK}`;
  let discLines = measureWrappedLines(ctx, rawDisclosure, innerW - 56, 30, { allowEllipsis: false });
  for (const tier of CANVAS_DISCLOSURE_TIERS) {
    ctx.font = `700 ${tier.fontPx}px ${FONT_STACK}`;
    const candidateLines = measureWrappedLines(ctx, rawDisclosure, innerW - 56, 30, { allowEllipsis: false });
    const candidateH = 28 + candidateLines.length * tier.step;
    if (candidateH <= 260) {
      chosenTier = tier;
      discLines = candidateLines;
      break;
    }
  }
  const discH = 28 + discLines.length * chosenTier.step;

  roundedRectPath(ctx, innerX, y, innerW, discH, 16);
  ctx.fillStyle = '#FFF3D1';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#E3C270';
  ctx.stroke();

  ctx.font = `700 ${chosenTier.fontPx}px ${FONT_STACK}`;
  ctx.fillStyle = '#3B2600';
  ctx.textBaseline = 'top';
  discLines.forEach((line, idx) => {
    ctx.fillText(line, innerX + 28, y + 14 + idx * chosenTier.step);
  });
  return discH;
}

/**
 * Code-enforced media-rights gate for Slide-1 Real-Photo Cover (`AT-05`, `AT-26`, `AT-37`, `BS-22`).
 */
export function validateSlide1MediaEligibility(mediaContext = {}) {
  if (!mediaContext || typeof mediaContext !== 'object') {
    return { ok: false, reasonKo: '미디어 권리 정보가 확인되지 않아 실사진 커버 합성이 제한됩니다.' };
  }
  if (mediaContext.aiGeneratedDepictsRealPerson === true) {
    return { ok: false, reasonKo: '실존 인물 AI 합성·생성 이미지는 게시 및 커버 합성이 영구 금지됩니다(BS-22).' };
  }
  if (mediaContext.syntheticDeceptiveBeforeAfter === true) {
    return { ok: false, reasonKo: '조작·합성 전후 비교 이미지는 커버 합성이 허용되지 않습니다.' };
  }
  const rights = String(mediaContext.mediaRights ?? '').trim();
  if (!SLIDE1_ELIGIBLE_MEDIA_RIGHTS.includes(rights)) {
    return {
      ok: false,
      reasonKo: '1단계 미디어 권리가 직접 촬영·소유(owned) 또는 상업 사용 허가(licensed)일 때만 실사진 커버 합성이 허용됩니다.'
    };
  }
  return { ok: true, reasonKo: null };
}

/**
 * Validate local browser-selected raster photo metadata before decoding (`image/jpeg|png|webp`, `1B..20MiB`).
 */
export function validateSlide1PhotoFile(fileLike = {}) {
  if (!fileLike || typeof fileLike !== 'object') {
    return { ok: false, reasonKo: '합성할 로컬 사진 파일을 선택해 주세요.' };
  }
  const mime = String(fileLike.type ?? '').trim().toLowerCase();
  if (!SLIDE1_ALLOWED_MIME_TYPES.includes(mime)) {
    return { ok: false, reasonKo: 'JPG, PNG, WebP 형식의 사진 파일만 사용할 수 있습니다(SVG·동영상 제외).' };
  }
  const size = Number(fileLike.size);
  if (!Number.isFinite(size) || size <= 0) {
    return { ok: false, reasonKo: '비어 있는 이미지 파일은 사용할 수 없습니다.' };
  }
  if (size > SLIDE1_MAX_FILE_BYTES) {
    return { ok: false, reasonKo: '사진 파일 크기는 20MB 이하여야 합니다.' };
  }
  return { ok: true, reasonKo: null };
}

/**
 * Compute aspect-preserving `object-fit: cover` source crop rectangle `{ sx, sy, sw, sh }`.
 */
export function computeCoverCropRect(srcW, srcH, destW, destH, focus = 'center') {
  const safeSrcW = Math.max(1, Number(srcW) || 1);
  const safeSrcH = Math.max(1, Number(srcH) || 1);
  const safeDestW = Math.max(1, Number(destW) || 1);
  const safeDestH = Math.max(1, Number(destH) || 1);
  const normalizedFocus = SLIDE1_CROP_FOCUSES.includes(focus) ? focus : 'center';

  const srcAspect = safeSrcW / safeSrcH;
  const destAspect = safeDestW / safeDestH;

  if (srcAspect > destAspect) {
    const sh = safeSrcH;
    const sw = safeSrcH * destAspect;
    const sx = (safeSrcW - sw) / 2;
    return { sx, sy: 0, sw, sh };
  }

  const sw = safeSrcW;
  const sh = safeSrcW / destAspect;
  const maxSy = Math.max(0, safeSrcH - sh);
  const sy = normalizedFocus === 'top' ? 0 : normalizedFocus === 'bottom' ? maxSy : maxSy / 2;
  return { sx: 0, sy, sw, sh };
}

/**
 * Decode a local browser `File`/`Blob` into an `ImageBitmap` or `HTMLImageElement` strictly in memory
 * without network calls (`createImageBitmap` primary for smartphone EXIF orientation + zero `img-src` URL dependency,
 * `FileReader` `data:` URL fallback for strict CSP `img-src 'self' https: data:`, and `URL.createObjectURL` third fallback).
 */
export async function loadLocalPhotoFileImage(file, { windowRef = globalThis } = {}) {
  const fileCheck = validateSlide1PhotoFile(file);
  if (!fileCheck.ok) {
    throw new Error(fileCheck.reasonKo);
  }

  const assertDimensions = (w, h, closable = null) => {
    if (
      !Number.isFinite(w)
      || !Number.isFinite(h)
      || w < SLIDE1_MIN_IMAGE_PX
      || h < SLIDE1_MIN_IMAGE_PX
      || w > SLIDE1_MAX_IMAGE_PX
      || h > SLIDE1_MAX_IMAGE_PX
    ) {
      if (typeof closable?.close === 'function') closable.close();
      throw new Error(`사진 해상도는 가로·세로 각 ${SLIDE1_MIN_IMAGE_PX}px 이상 ${SLIDE1_MAX_IMAGE_PX}px 이하여야 합니다.`);
    }
  };

  const createBitmap = windowRef?.createImageBitmap;
  if (typeof createBitmap === 'function') {
    let bitmap;
    try {
      try {
        bitmap = await createBitmap(file, { imageOrientation: 'from-image' });
      } catch {
        bitmap = await createBitmap(file);
      }
    } catch {
      throw new Error('선택한 사진 파일을 읽을 수 없습니다. 손상되지 않은 JPG·PNG·WebP 파일을 선택해 주세요.');
    }
    assertDimensions(Number(bitmap?.width ?? 0), Number(bitmap?.height ?? 0), bitmap);
    return bitmap;
  }

  const ImageCtor = windowRef?.Image ?? globalThis.Image;
  const FileReaderCtor = windowRef?.FileReader;
  if (typeof FileReaderCtor === 'function' && typeof ImageCtor === 'function') {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReaderCtor();
      reader.onload = () => resolve(String(reader.result ?? ''));
      reader.onerror = () => reject(new Error('선택한 사진 파일을 읽을 수 없습니다. 손상되지 않은 JPG·PNG·WebP 파일을 선택해 주세요.'));
      reader.readAsDataURL(file);
    });
    const img = await new Promise((resolve, reject) => {
      const el = new ImageCtor();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('선택한 사진 파일을 읽을 수 없습니다. 손상되지 않은 JPG·PNG·WebP 파일을 선택해 주세요.'));
      el.src = dataUrl;
    });
    assertDimensions(Number(img.naturalWidth ?? img.width ?? 0), Number(img.naturalHeight ?? img.height ?? 0));
    return img;
  }

  const UrlApi = windowRef?.URL ?? globalThis.URL;
  if (typeof UrlApi?.createObjectURL !== 'function' || typeof ImageCtor !== 'function') {
    throw new Error('브라우저 로컬 이미지 디코더를 사용할 수 없습니다.');
  }
  const objectUrl = UrlApi.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new ImageCtor();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('선택한 사진 파일을 읽을 수 없습니다. 손상되지 않은 JPG·PNG·WebP 파일을 선택해 주세요.'));
      el.src = objectUrl;
    });
    assertDimensions(Number(img.naturalWidth ?? img.width ?? 0), Number(img.naturalHeight ?? img.height ?? 0));
    return img;
  } finally {
    if (typeof UrlApi?.revokeObjectURL === 'function') {
      UrlApi.revokeObjectURL(objectUrl);
    }
  }
}

async function triggerCanvasDownload(canvas, dataUrl, fileName, doc = globalThis.document) {
  const blob = await new Promise((resolve) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob(resolve, 'image/png');
    } else {
      resolve(null);
    }
  });
  const href = blob && typeof URL?.createObjectURL === 'function' ? URL.createObjectURL(blob) : dataUrl;
  const anchor = doc.createElement('a');
  anchor.href = href;
  anchor.download = fileName;
  doc.body?.appendChild(anchor);
  anchor.click();
  anchor.remove?.();
  if (blob && typeof URL?.revokeObjectURL === 'function') {
    setTimeout(() => URL.revokeObjectURL(href), 2500);
  }
  return { fileName, width: canvas.width, height: canvas.height, dataUrl };
}

/**
 * Render a `1080x1350` (`4:5`) Slide-1 Real-Photo Hook Cover onto an HTMLCanvasElement.
 * Fails closed when closed 9-field `PublicShowcaseCard` validation, `mediaRights` eligibility, or raster dimensions fail.
 */
export async function renderSlide1PhotoCoverCanvas(
  cardInput = {},
  {
    imageSource = null,
    mediaContext = {},
    cropFocus = 'center',
    documentRef = globalThis.document
  } = {}
) {
  const card = parseAndValidateClosedCard(cardInput);
  const rightsCheck = validateSlide1MediaEligibility(mediaContext);
  if (!rightsCheck.ok) {
    throw new Error(rightsCheck.reasonKo);
  }
  if (!imageSource || typeof imageSource !== 'object') {
    throw new Error('합성할 로컬 실물 사진을 먼저 선택해 주세요.');
  }
  const srcW = Number(imageSource.naturalWidth ?? imageSource.width ?? 0);
  const srcH = Number(imageSource.naturalHeight ?? imageSource.height ?? 0);
  if (
    !Number.isFinite(srcW)
    || !Number.isFinite(srcH)
    || srcW < SLIDE1_MIN_IMAGE_PX
    || srcH < SLIDE1_MIN_IMAGE_PX
    || srcW > SLIDE1_MAX_IMAGE_PX
    || srcH > SLIDE1_MAX_IMAGE_PX
  ) {
    throw new Error(`사진 해상도는 가로·세로 각 ${SLIDE1_MIN_IMAGE_PX}px 이상 ${SLIDE1_MAX_IMAGE_PX}px 이하여야 합니다.`);
  }

  await waitForFontsBounded(700, documentRef);
  if (!documentRef?.createElement) {
    throw new Error('브라우저 캔버스 환경을 찾을 수 없습니다.');
  }

  const canvas = documentRef.createElement('canvas');
  canvas.width = SLIDE_WIDTH;
  canvas.height = SLIDE_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D 캔버스 컨텍스트를 초기화할 수 없습니다.');
  }

  // 1. Mineral paper outer frame + white inspection card sheet
  ctx.fillStyle = '#F7F8F6';
  ctx.fillRect(0, 0, SLIDE_WIDTH, SLIDE_HEIGHT);

  roundedRectPath(ctx, 32, 28, SLIDE_WIDTH - 64, SLIDE_HEIGHT - 56, 28);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#D4D9D4';
  ctx.stroke();

  const innerX = 72;
  const innerW = SLIDE_WIDTH - 144;
  let y = 56;
  let discH = 0;

  // 2. Top-pinned Verbatim Statutory Disclosure Banner when monetized (`AT-45`, `allowEllipsis: false`)
  if (card.monetized) {
    discH = drawStatutoryDisclosureBanner(ctx, innerX, y, innerW, card.rawDisclosure);
    y += discH + 18;
  }

  // 3. Pre-measure Bottom Editorial Inspection Dock so Photo Stage stays >= 430px with ZERO vertical overlap
  const compactDock = discH > 150;
  ctx.font = `800 38px ${FONT_STACK}`;
  const titleLines = measureWrappedLines(ctx, card.canonicalProductName, innerW, compactDock ? 1 : 2);

  ctx.font = `600 25px ${FONT_STACK}`;
  const limitLines = measureWrappedLines(ctx, card.verifiedLimitation, innerW - 76, compactDock ? 1 : 2);

  ctx.font = `700 23px ${FONT_STACK}`;
  const proLine = measureWrappedLines(ctx, `✔ 확인 강점: ${card.verifiedPros[0]}`, innerW - 36, 1)[0]
    || `✔ 확인 강점: ${card.verifiedPros[0]}`;

  const footerLineY = SLIDE_HEIGHT - 106; // 1244
  const titleBlockH = titleLines.length * 47 + 14;
  const hookBoxH = 60 + limitLines.length * 34;
  const proStripH = 50;
  const dockRequiredH = 22 + titleBlockH + hookBoxH + 14 + proStripH + 18;

  const photoY = y;
  const photoH = Math.max(420, (footerLineY - dockRequiredH) - photoY);

  // 4. Unobstructed Framed Real-Photo Stage (no muddy bottom dark gradient washing out bright home/kitchen shots)
  const crop = computeCoverCropRect(srcW, srcH, innerW, photoH, cropFocus);
  ctx.save();
  roundedRectPath(ctx, innerX, photoY, innerW, photoH, 22);
  ctx.clip();
  ctx.fillStyle = '#EAEFEA';
  ctx.fillRect(innerX, photoY, innerW, photoH);
  ctx.drawImage(imageSource, crop.sx, crop.sy, crop.sw, crop.sh, innerX, photoY, innerW, photoH);
  ctx.restore();

  roundedRectPath(ctx, innerX, photoY, innerW, photoH, 22);
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#D4D9D4';
  ctx.stroke();

  // Solid-backed corner badges (100% WCAG AAA legible over any white or dark photo corner)
  const badgeText = card.matchBadge === 'exact' ? '동일 모델 확인 ✔' : '검증 대체품 안내';
  ctx.font = `800 21px ${FONT_STACK}`;
  const leftPillW = Math.ceil(ctx.measureText(badgeText).width) + 40;
  roundedRectPath(ctx, innerX + 20, photoY + 20, leftPillW, 46, 23);
  ctx.fillStyle = '#141816';
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, innerX + 40, photoY + 43);

  if (card.monetized) {
    const codeLabel = `쇼케이스 ${card.cardNumber}`;
    const rightPillW = Math.ceil(ctx.measureText(codeLabel).width) + 40;
    const rightPillX = innerX + innerW - 20 - rightPillW;
    roundedRectPath(ctx, rightPillX, photoY + 20, rightPillW, 46, 23);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#141816';
    ctx.stroke();
    ctx.fillStyle = '#141816';
    ctx.fillText(codeLabel, rightPillX + 20, photoY + 43);
  }

  // 5. Solid `#FFFFFF` Editorial Inspection Dock below Photo Stage
  let dockY = photoY + photoH + 22;
  ctx.font = `800 38px ${FONT_STACK}`;
  ctx.fillStyle = '#141816';
  ctx.textBaseline = 'top';
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, innerX, dockY + idx * 47);
  });
  dockY += titleBlockH;

  // Signature Crimson Disqualification Hook Ticket
  roundedRectPath(ctx, innerX, dockY, innerW, hookBoxH, 18);
  ctx.fillStyle = '#FCEEEB';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#E2B4AC';
  ctx.stroke();
  drawClippedLeftAccentBar(ctx, innerX, dockY, innerW, hookBoxH, 18, 11, '#A12A1E');

  ctx.font = `800 21px ${FONT_STACK}`;
  ctx.fillStyle = '#7A1F16';
  ctx.textBaseline = 'top';
  ctx.fillText('✕ 사기 전 이 조건부터 확인', innerX + 32, dockY + 16);

  ctx.font = `600 25px ${FONT_STACK}`;
  ctx.fillStyle = '#141816';
  limitLines.forEach((line, idx) => {
    ctx.fillText(line, innerX + 32, dockY + 48 + idx * 34);
  });
  dockY += hookBoxH + 14;

  // Pine Primary Corroborated Strength Bar
  roundedRectPath(ctx, innerX, dockY, innerW, proStripH, 14);
  ctx.fillStyle = '#EDF4F0';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#BDD6C9';
  ctx.stroke();
  ctx.font = `700 23px ${FONT_STACK}`;
  ctx.fillStyle = '#184E3B';
  ctx.textBaseline = 'middle';
  ctx.fillText(proLine, innerX + 20, dockY + Math.floor(proStripH / 2));

  // 6. Provenance & Slide-2 Swipe Footer (`BS-60`: non-commercial omits `#NNN` and `쇼케이스`)
  ctx.fillStyle = '#E3E7E3';
  ctx.fillRect(innerX, footerLineY, innerW, 2);

  ctx.font = `600 21px ${FONT_STACK}`;
  ctx.fillStyle = '#5A625C';
  ctx.textBaseline = 'middle';
  ctx.fillText(`검증 기준일 ${card.verifiedDate}`, innerX, footerLineY + 36);

  const swipeCue = card.monetized
    ? `2장째 상세 판별표 · 쇼케이스 ${card.cardNumber} ›`
    : '2장째 상세 판별표 넘겨보기 ›';
  ctx.font = `800 21px ${FONT_STACK}`;
  ctx.fillStyle = '#141816';
  const cueW = ctx.measureText(swipeCue).width;
  ctx.fillText(swipeCue, innerX + innerW - cueW, footerLineY + 36);

  const slug = card.cardNumber.replace(/[^0-9A-Za-z가-힣_-]/g, '') || 'card';
  const fileName = `threadscout-slide1-${slug}.png`;
  const dataUrl = canvas.toDataURL('image/png');
  return { canvas, dataUrl, fileName };
}

export async function downloadSlide1PhotoCoverPng(cardInput = {}, options = {}) {
  const doc = options.documentRef ?? globalThis.document;
  const { canvas, dataUrl, fileName } = await renderSlide1PhotoCoverCanvas(cardInput, {
    ...options,
    documentRef: doc
  });
  return triggerCanvasDownload(canvas, dataUrl, fileName, doc);
}

/**
 * Render a `1080x1350` Slide-2 inspection summary card onto an HTMLCanvasElement and return `{ canvas, dataUrl, fileName }`.
 * Fails closed when any closed 9-field `PublicShowcaseCard` invariant is violated (`AT-17`, `AT-45`, `AT-46`, `BS-37`, `BS-61`).
 */
export async function renderSlideCardCanvas(cardInput = {}, { documentRef = globalThis.document } = {}) {
  const {
    cardNumber,
    canonicalProductName,
    matchBadge,
    verifiedPros,
    verifiedLimitation,
    verifiedDate,
    rawDisclosure,
    monetized
  } = parseAndValidateClosedCard(cardInput);

  await waitForFontsBounded(700, documentRef);
  if (!documentRef?.createElement) {
    throw new Error('브라우저 캔버스 환경을 찾을 수 없습니다.');
  }

  const canvas = documentRef.createElement('canvas');
  canvas.width = SLIDE_WIDTH;
  canvas.height = SLIDE_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D 캔버스 컨텍스트를 초기화할 수 없습니다.');
  }

  // 1. Mineral paper background + framed inspection sheet
  ctx.fillStyle = '#F7F8F6';
  ctx.fillRect(0, 0, SLIDE_WIDTH, SLIDE_HEIGHT);

  roundedRectPath(ctx, 32, 28, SLIDE_WIDTH - 64, SLIDE_HEIGHT - 56, 28);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#D4D9D4';
  ctx.stroke();

  const innerX = 72;
  const innerW = SLIDE_WIDTH - 144;
  let y = 56;
  let discH = 0;

  // 2. Top-pinned Verbatim Statutory Disclosure Banner when monetized (`AT-45`, `12.96:1` contrast, NEVER truncated)
  if (monetized) {
    discH = drawStatutoryDisclosureBanner(ctx, innerX, y, innerW, rawDisclosure);
    y += discH + 20;
  }

  const compactBody = discH > 132;

  ctx.font = `800 42px ${FONT_STACK}`;
  const titleLines = measureWrappedLines(ctx, canonicalProductName, innerW, 2);

  ctx.font = `600 28px ${FONT_STACK}`;
  const limitLines = measureWrappedLines(ctx, verifiedLimitation, innerW - 84, compactBody ? 2 : 3);

  ctx.font = `600 27px ${FONT_STACK}`;
  const proRowBlocks = verifiedPros.map((pro, idx) =>
    measureWrappedLines(ctx, `${idx + 1}. ${pro}`, innerW - 84, compactBody ? 1 : 2)
  );
  const totalProLines = proRowBlocks.reduce((acc, rows) => acc + rows.length, 0);

  const footerLineY = SLIDE_HEIGHT - 110; // 1240
  const baseLimitH = 84 + limitLines.length * 40;
  const baseProsH = 84 + totalProLines * 39 + Math.max(0, proRowBlocks.length - 1) * 10;
  const baseStripH = 104;
  const baseConsumedAfterTop =
    72
    + (titleLines.length * 52 + 18)
    + 20
    + baseLimitH + 20
    + baseProsH + 20
    + baseStripH
    + 20;

  const rawSlack = Math.max(0, (footerLineY - y) - baseConsumedAfterTop);
  const boxExtraPad = Math.min(36, Math.floor(rawSlack * 0.18));
  const stripExtraH = Math.min(26, Math.floor(rawSlack * 0.1));
  const remainingSlack = Math.max(0, rawSlack - boxExtraPad * 2 - stripExtraH);
  const gapExtra = Math.floor(remainingSlack / 5);

  // 3. Inspection Stamp & Match Badge Row (`UT-05`: non-commercial PNG omits `#NNN` as well as `쇼케이스`)
  const stampLabel = monetized ? `${cardNumber} · 구매 전 규격 판별표` : '구매 전 규격 판별표';
  ctx.font = `800 22px ${FONT_STACK}`;
  const stampW = Math.min(440, Math.ceil(ctx.measureText(stampLabel).width) + 46);
  roundedRectPath(ctx, innerX, y, stampW, 52, 26);
  ctx.fillStyle = '#141816';
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.textBaseline = 'middle';
  ctx.fillText(stampLabel, innerX + 23, y + 26);

  const badgeText = matchBadge === 'exact' ? '동일 모델 확인 ✔' : '검증 대체품';
  const badgeW = Math.ceil(ctx.measureText(badgeText).width) + 46;
  const badgeX = innerX + innerW - badgeW;
  roundedRectPath(ctx, badgeX, y, badgeW, 52, 26);
  ctx.fillStyle = matchBadge === 'exact' ? '#EDF4F0' : '#E7EEF8';
  ctx.fill();
  ctx.fillStyle = matchBadge === 'exact' ? '#184E3B' : '#234B78';
  ctx.fillText(badgeText, badgeX + 23, y + 26);
  y += 72 + gapExtra;

  // 4. Canonical Product Headline
  ctx.font = `800 42px ${FONT_STACK}`;
  ctx.fillStyle = '#141816';
  ctx.textBaseline = 'top';
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, innerX, y + idx * 52);
  });
  y += titleLines.length * 52 + 18 + Math.floor(gapExtra * 0.5);

  ctx.fillStyle = '#E3E7E3';
  ctx.fillRect(innerX, y, innerW, 2);
  y += 20 + Math.ceil(gapExtra * 0.5);

  // 5. Primary Focal Zone 1 — Crimson Disqualification / Stop Box
  const limitBoxH = baseLimitH + boxExtraPad;
  roundedRectPath(ctx, innerX, y, innerW, limitBoxH, 22);
  ctx.fillStyle = '#FCEEEB';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#E2B4AC';
  ctx.stroke();

  drawClippedLeftAccentBar(ctx, innerX, y, innerW, limitBoxH, 22, 12, '#A12A1E');

  const innerTopPad = Math.floor(boxExtraPad / 2);
  ctx.font = `800 24px ${FONT_STACK}`;
  ctx.fillStyle = '#7A1F16';
  ctx.textBaseline = 'top';
  ctx.fillText('✕ 이 조건이면 사지 마세요 · 사기 전 한계', innerX + 38, y + 24 + innerTopPad);

  ctx.font = `600 28px ${FONT_STACK}`;
  ctx.fillStyle = '#141816';
  limitLines.forEach((line, idx) => {
    ctx.fillText(line, innerX + 38, y + 68 + innerTopPad + idx * 40);
  });
  y += limitBoxH + 20 + gapExtra;

  // 6. Primary Focal Zone 2 — Pine Verified Strengths Box
  const prosBoxH = baseProsH + boxExtraPad;
  roundedRectPath(ctx, innerX, y, innerW, prosBoxH, 22);
  ctx.fillStyle = '#EDF4F0';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#BDD6C9';
  ctx.stroke();

  drawClippedLeftAccentBar(ctx, innerX, y, innerW, prosBoxH, 22, 12, '#184E3B');

  ctx.font = `800 24px ${FONT_STACK}`;
  ctx.fillStyle = '#184E3B';
  ctx.textBaseline = 'top';
  ctx.fillText('✔ 교차 확인된 핵심 강점', innerX + 38, y + 24 + innerTopPad);

  ctx.font = `600 27px ${FONT_STACK}`;
  ctx.fillStyle = '#141816';
  let proCursorY = y + 68 + innerTopPad;
  proRowBlocks.forEach((rows) => {
    rows.forEach((line) => {
      ctx.fillText(line, innerX + 38, proCursorY);
      proCursorY += 39;
    });
    proCursorY += 10;
  });
  y += prosBoxH + 20 + gapExtra;

  // 7. Bottom 3-Column Buyer Pre-Check Strip
  const stripH = baseStripH + stripExtraH;
  const stripY = y;
  const gap = 16;
  const tileW = Math.floor((innerW - gap * 2) / 3);
  const checkTiles = [
    ['매칭 구분', matchBadge === 'exact' ? '동일 모델 확인' : '검증 대체품 안내'],
    ['구매 전 필수', '설치 공간·치수 실측'],
    ['상세 안내', monetized ? `쇼케이스 ${cardNumber}` : '본문·표기 규격 대조']
  ];
  checkTiles.forEach(([kicker, val], idx) => {
    const tx = innerX + idx * (tileW + gap);
    roundedRectPath(ctx, tx, stripY, tileW, stripH, 16);
    ctx.fillStyle = '#F7F8F6';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#D4D9D4';
    ctx.stroke();

    const tilePadY = Math.floor(stripExtraH / 2);
    ctx.font = `700 19px ${FONT_STACK}`;
    ctx.fillStyle = '#5A625C';
    ctx.textBaseline = 'top';
    ctx.fillText(kicker, tx + 20, stripY + 20 + tilePadY);

    ctx.font = `800 23px ${FONT_STACK}`;
    ctx.fillStyle = '#141816';
    const clippedVal = measureWrappedLines(ctx, val, tileW - 36, 1)[0] || val;
    ctx.fillText(clippedVal, tx + 20, stripY + 54 + tilePadY);
  });

  // 8. Provenance Footer (`BS-60`: non-commercial cards omit `/showcase` pointer)
  ctx.fillStyle = '#E3E7E3';
  ctx.fillRect(innerX, footerLineY, innerW, 2);

  ctx.font = `600 22px ${FONT_STACK}`;
  ctx.fillStyle = '#5A625C';
  ctx.textBaseline = 'middle';
  ctx.fillText(`검증 기준일 ${verifiedDate}`, innerX, footerLineY + 38);

  const rightFooter = monetized
    ? `ThreadScout · 프로필 쇼케이스 ${cardNumber}`
    : 'ThreadScout · 실용템 규격 판별표';
  ctx.font = `800 22px ${FONT_STACK}`;
  ctx.fillStyle = '#141816';
  const rw = ctx.measureText(rightFooter).width;
  ctx.fillText(rightFooter, innerX + innerW - rw, footerLineY + 38);

  const slug = cardNumber.replace(/[^0-9A-Za-z가-힣_-]/g, '') || 'card';
  const fileName = `threadscout-slide2-${slug}.png`;
  const dataUrl = canvas.toDataURL('image/png');
  return { canvas, dataUrl, fileName };
}

export async function downloadSlideCardPng(cardInput = {}, options = {}) {
  const doc = options.documentRef ?? globalThis.document;
  const { canvas, dataUrl, fileName } = await renderSlideCardCanvas(cardInput, { documentRef: doc });
  return triggerCanvasDownload(canvas, dataUrl, fileName, doc);
}
