// Operator Studio Authentication Boundary, Closure-Private Constant-Time Session/Bearer Verifier,
// Proxy-Aware CSRF / DNS-Rebinding Guard, and Three-Posture Surface Resolver
// (`SECURITY_ARCHITECTURE.md` §§1–3, `PLATFORM_DECISION.md`, `CLAUDE.md` §§11, 21).

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const SURFACE_MODES = Object.freeze({
  LOCAL_DEV: 'local_dev',
  COMBINED: 'combined',
  PUBLIC_SHOWCASE: 'public_showcase'
});

export const VALID_SURFACE_MODES = new Set(Object.values(SURFACE_MODES));
export const MIN_OPERATOR_TOKEN_LENGTH = 16;
export const SESSION_COOKIE_NAME = 'ts_operator_session';
export const DEFAULT_SESSION_TTL_SECONDS = 12 * 60 * 60; // 12 hours
export const DEFAULT_ROTATION_OVERLAP_SECONDS = 24 * 60 * 60; // 24 hours
export const MAX_ROTATION_OVERLAP_SECONDS = 7 * 24 * 60 * 60; // 7 days (604,800s ceiling)
export const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const MAX_FAILED_LOGINS_PER_WINDOW = 5;
export const MAX_TRACKED_CLIENT_IPS = 2048;
export const MAX_REVOKED_SESSION_NONCES = 4096;

/**
 * Strict fail-closed boolean parser for security flags (`THREADSCOUT_EMERGENCY_REVOKE_PREVIOUS` / `emergencyRevokePrevious`).
 * Maps `'false'` / `'0'` / `'off'` to `false`, `'true'` / `'1'` / `'on'` to `true`, and rejects typos (e.g. `'yes'`) fail-closed (`ok: false`).
 */
export function parseStrictBooleanFlag(rawVal) {
  if (rawVal === undefined || rawVal === null || rawVal === false || rawVal === 0) {
    return { ok: true, value: false };
  }
  if (rawVal === true || rawVal === 1) {
    return { ok: true, value: true };
  }
  if (typeof rawVal !== 'string') {
    return { ok: false, value: false };
  }
  const norm = rawVal.trim().toLowerCase();
  if (norm === '' || norm === '0' || norm === 'false' || norm === 'off') {
    return { ok: true, value: false };
  }
  if (norm === '1' || norm === 'true' || norm === 'on') {
    return { ok: true, value: true };
  }
  return { ok: false, value: false };
}

/**
 * Parse a strict UTC ISO-8601 timestamp (`YYYY-MM-DDTHH:mm:ss(.sss)Z`) with real calendar validation,
 * rejecting impossible calendar dates (`2026-02-31T00:00:00Z`) and non-`Z` timezone offsets (`null`).
 */
export function parseStrictUtcIsoTimestamp(rawIso = '') {
  const trimmed = String(rawIso ?? '').trim();
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?Z$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const ms = Number((match[7] ?? '0').padEnd(3, '0'));
  if (
    year < 1970 || year > 2100
    || month < 1 || month > 12
    || day < 1 || day > 31
    || hour > 23 || minute > 59 || second > 59
  ) {
    return null;
  }
  const epochMs = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  const dt = new Date(epochMs);
  if (
    dt.getUTCFullYear() !== year
    || dt.getUTCMonth() !== month - 1
    || dt.getUTCDate() !== day
    || dt.getUTCHours() !== hour
    || dt.getUTCMinutes() !== minute
    || dt.getUTCSeconds() !== second
  ) {
    return null;
  }
  return epochMs;
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost', '::ffff:127.0.0.1']);

/**
 * Extract normalized RFC-3986 hostname from a bind host or HTTP `Host` header (`127.0.0.1:4173`, `[::1]:4173`).
 * Rejects malformed suffixes such as `[::1].evil.example` or non-numeric ports by returning `''`.
 */
export function normalizeHostname(rawHost = '') {
  const trimmed = String(rawHost ?? '').trim().toLowerCase();
  if (!trimmed) return '';
  if (trimmed.startsWith('[')) {
    const closeIdx = trimmed.indexOf(']');
    if (closeIdx <= 1) return '';
    const suffix = trimmed.slice(closeIdx + 1);
    if (suffix !== '') {
      if (!/^:\d{1,5}$/.test(suffix)) return '';
      const portNum = Number(suffix.slice(1));
      if (portNum < 1 || portNum > 65535) return '';
    }
    return trimmed.slice(1, closeIdx);
  }
  const colonIdx = trimmed.indexOf(':');
  if (colonIdx < 0) return trimmed;
  const secondColon = trimmed.indexOf(':', colonIdx + 1);
  if (secondColon >= 0) {
    // Unbracketed IPv6 literal (e.g. `::1` or `::ffff:127.0.0.1` bind host)
    return trimmed;
  }
  const portPart = trimmed.slice(colonIdx + 1);
  if (!/^\d{1,5}$/.test(portPart)) return '';
  const portNum = Number(portPart);
  if (portNum < 1 || portNum > 65535) return '';
  return trimmed.slice(0, colonIdx);
}

export function isLoopbackAddress(rawHost = '') {
  const normalized = normalizeHostname(rawHost);
  return Boolean(normalized) && LOOPBACK_HOSTS.has(normalized);
}

export function verifySecretConstantTime(candidateSecret, expectedSecret, comparisonKey) {
  const key = comparisonKey || 'threadscout-constant-time-compare-v1';
  const left = createHmac('sha256', key).update(String(candidateSecret ?? ''), 'utf8').digest();
  const right = createHmac('sha256', key).update(String(expectedSecret ?? ''), 'utf8').digest();
  return timingSafeEqual(left, right);
}

export function parseCookieHeader(cookieHeader = '') {
  const cookies = {};
  for (const part of String(cookieHeader ?? '').split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch {
      cookies[key] = rawVal;
    }
  }
  return cookies;
}

/**
 * Pure surface & auth posture resolver (never exposes raw secrets as enumerable properties).
 */
export function resolveSurfaceAuthConfig({
  surfaceMode = '',
  bindHost = '127.0.0.1',
  operatorToken = '',
  operatorTokenPrevious = '',
  sessionSecret = '',
  sessionSecretPrevious = '',
  sessionTtlSeconds = DEFAULT_SESSION_TTL_SECONDS,
  rotationWindowSeconds = undefined,
  rotationExpiresAt = '',
  emergencyRevokePrevious = false,
  evaluatedAtMs = Date.now(),
  trustProxy = false,
  nodeEnv = 'development'
} = {}) {
  const rawMode = String(surfaceMode ?? '').trim();
  const trimmedToken = String(operatorToken ?? '').trim();
  const tokenCodePoints = [...trimmedToken].length;
  const trimmedPrevToken = String(operatorTokenPrevious ?? '').trim();
  const prevTokenCodePoints = [...trimmedPrevToken].length;
  const trimmedSessionSecret = String(sessionSecret ?? '').trim();
  const sessionSecretCodePoints = [...trimmedSessionSecret].length;
  const trimmedPrevSessionSecret = String(sessionSecretPrevious ?? '').trim();
  const prevSessionSecretCodePoints = [...trimmedPrevSessionSecret].length;
  const hasPreviousSecret = prevTokenCodePoints > 0 || prevSessionSecretCodePoints > 0;
  const loopbackBind = isLoopbackAddress(bindHost);
  const isProd = String(nodeEnv ?? '').trim().toLowerCase() === 'production';

  if (rawMode && !VALID_SURFACE_MODES.has(rawMode)) {
    return Object.freeze({
      validSurfaceMode: false,
      surfaceMode: 'invalid',
      authPosture: 'invalid_surface_mode',
      operatorStudioAvailable: false,
      authRequired: true,
      misconfiguredReason: 'Unsupported THREADSCOUT_SURFACE_MODE value. Allowed: local_dev, combined, public_showcase.'
    });
  }

  const effectiveMode = rawMode
    || ((trimmedToken.length > 0 || trimmedPrevToken.length > 0 || !loopbackBind || isProd)
      ? SURFACE_MODES.COMBINED
      : SURFACE_MODES.LOCAL_DEV);

  if (effectiveMode === SURFACE_MODES.PUBLIC_SHOWCASE) {
    return Object.freeze({
      validSurfaceMode: true,
      surfaceMode: SURFACE_MODES.PUBLIC_SHOWCASE,
      authPosture: 'public_showcase_readonly',
      operatorStudioAvailable: false,
      authRequired: false,
      misconfiguredReason: null,
      trustProxy: Boolean(trustProxy)
    });
  }

  const emergencyParsed = parseStrictBooleanFlag(emergencyRevokePrevious);

  if (effectiveMode === SURFACE_MODES.LOCAL_DEV) {
    if (
      !emergencyParsed.ok
      || !loopbackBind
      || isProd
      || trimmedToken.length > 0
      || trimmedPrevToken.length > 0
      || trimmedPrevSessionSecret.length > 0
      || emergencyParsed.value
    ) {
      return Object.freeze({
        validSurfaceMode: true,
        surfaceMode: SURFACE_MODES.LOCAL_DEV,
        authPosture: 'misconfigured_fail_closed',
        operatorStudioAvailable: true,
        authRequired: true,
        misconfiguredReason: !emergencyParsed.ok
          ? 'THREADSCOUT_EMERGENCY_REVOKE_PREVIOUS must be boolean true/false (or 1/0, on/off).'
          : 'local_dev unauthenticated mode is permitted only on loopback bind in non-production without THREADSCOUT_OPERATOR_TOKEN or rotation/revocation flags.',
        trustProxy: Boolean(trustProxy)
      });
    }
    return Object.freeze({
      validSurfaceMode: true,
      surfaceMode: SURFACE_MODES.LOCAL_DEV,
      authPosture: 'local_loopback_open',
      operatorStudioAvailable: true,
      authRequired: false,
      misconfiguredReason: null,
      trustProxy: Boolean(trustProxy)
    });
  }

  // `combined` mode: requires `>= 16`-code-point `THREADSCOUT_OPERATOR_TOKEN`, and if `THREADSCOUT_SESSION_SECRET` or `*_PREVIOUS` keys are non-empty, `>= 16` code points & distinct!
  if (tokenCodePoints < MIN_OPERATOR_TOKEN_LENGTH) {
    return Object.freeze({
      validSurfaceMode: true,
      surfaceMode: SURFACE_MODES.COMBINED,
      authPosture: 'misconfigured_fail_closed',
      operatorStudioAvailable: true,
      authRequired: true,
      misconfiguredReason: `THREADSCOUT_OPERATOR_TOKEN must be at least ${MIN_OPERATOR_TOKEN_LENGTH} characters when running in combined/networked mode.`,
      trustProxy: Boolean(trustProxy)
    });
  }

  if (prevTokenCodePoints > 0 && prevTokenCodePoints < MIN_OPERATOR_TOKEN_LENGTH) {
    return Object.freeze({
      validSurfaceMode: true,
      surfaceMode: SURFACE_MODES.COMBINED,
      authPosture: 'misconfigured_fail_closed',
      operatorStudioAvailable: true,
      authRequired: true,
      misconfiguredReason: `THREADSCOUT_OPERATOR_TOKEN_PREVIOUS must be empty or at least ${MIN_OPERATOR_TOKEN_LENGTH} characters.`,
      trustProxy: Boolean(trustProxy)
    });
  }

  if (prevTokenCodePoints > 0 && verifySecretConstantTime(trimmedPrevToken, trimmedToken)) {
    return Object.freeze({
      validSurfaceMode: true,
      surfaceMode: SURFACE_MODES.COMBINED,
      authPosture: 'misconfigured_fail_closed',
      operatorStudioAvailable: true,
      authRequired: true,
      misconfiguredReason: 'THREADSCOUT_OPERATOR_TOKEN_PREVIOUS must differ from active THREADSCOUT_OPERATOR_TOKEN.',
      trustProxy: Boolean(trustProxy)
    });
  }

  if (sessionSecretCodePoints > 0 && sessionSecretCodePoints < MIN_OPERATOR_TOKEN_LENGTH) {
    return Object.freeze({
      validSurfaceMode: true,
      surfaceMode: SURFACE_MODES.COMBINED,
      authPosture: 'misconfigured_fail_closed',
      operatorStudioAvailable: true,
      authRequired: true,
      misconfiguredReason: `THREADSCOUT_SESSION_SECRET must be empty (ephemeral CSPRNG) or at least ${MIN_OPERATOR_TOKEN_LENGTH} characters.`,
      trustProxy: Boolean(trustProxy)
    });
  }

  if (prevSessionSecretCodePoints > 0) {
    if (prevSessionSecretCodePoints < MIN_OPERATOR_TOKEN_LENGTH) {
      return Object.freeze({
        validSurfaceMode: true,
        surfaceMode: SURFACE_MODES.COMBINED,
        authPosture: 'misconfigured_fail_closed',
        operatorStudioAvailable: true,
        authRequired: true,
        misconfiguredReason: `THREADSCOUT_SESSION_SECRET_PREVIOUS must be empty or at least ${MIN_OPERATOR_TOKEN_LENGTH} characters.`,
        trustProxy: Boolean(trustProxy)
      });
    }
    if (sessionSecretCodePoints < MIN_OPERATOR_TOKEN_LENGTH) {
      return Object.freeze({
        validSurfaceMode: true,
        surfaceMode: SURFACE_MODES.COMBINED,
        authPosture: 'misconfigured_fail_closed',
        operatorStudioAvailable: true,
        authRequired: true,
        misconfiguredReason: `Active THREADSCOUT_SESSION_SECRET (>= ${MIN_OPERATOR_TOKEN_LENGTH} characters) is required when THREADSCOUT_SESSION_SECRET_PREVIOUS is configured.`,
        trustProxy: Boolean(trustProxy)
      });
    }
    if (verifySecretConstantTime(trimmedPrevSessionSecret, trimmedSessionSecret)) {
      return Object.freeze({
        validSurfaceMode: true,
        surfaceMode: SURFACE_MODES.COMBINED,
        authPosture: 'misconfigured_fail_closed',
        operatorStudioAvailable: true,
        authRequired: true,
        misconfiguredReason: 'THREADSCOUT_SESSION_SECRET_PREVIOUS must differ from active THREADSCOUT_SESSION_SECRET.',
        trustProxy: Boolean(trustProxy)
      });
    }
  }

  const boundedTtl = Math.min(MAX_ROTATION_OVERLAP_SECONDS, Math.max(60, Number(sessionTtlSeconds) || DEFAULT_SESSION_TTL_SECONDS));
  const evalMs = Number.isFinite(Number(evaluatedAtMs)) ? Number(evaluatedAtMs) : Date.now();
  const hasExplicitWindow =
    rotationWindowSeconds !== undefined
    && rotationWindowSeconds !== null
    && String(rotationWindowSeconds).trim() !== '';
  const rawExpiresAt = String(rotationExpiresAt ?? '').trim();
  if (!emergencyParsed.ok) {
    return Object.freeze({
      validSurfaceMode: true,
      surfaceMode: SURFACE_MODES.COMBINED,
      authPosture: 'misconfigured_fail_closed',
      operatorStudioAvailable: true,
      authRequired: true,
      misconfiguredReason: 'THREADSCOUT_EMERGENCY_REVOKE_PREVIOUS must be boolean true/false (or 1/0, on/off).',
      trustProxy: Boolean(trustProxy)
    });
  }
  const isEmergency = emergencyParsed.value;

  if (!isEmergency && hasExplicitWindow && rawExpiresAt) {
    return Object.freeze({
      validSurfaceMode: true,
      surfaceMode: SURFACE_MODES.COMBINED,
      authPosture: 'misconfigured_fail_closed',
      operatorStudioAvailable: true,
      authRequired: true,
      misconfiguredReason: 'Configure either THREADSCOUT_SECRET_ROTATION_WINDOW_SECONDS or THREADSCOUT_SECRET_ROTATION_EXPIRES_AT, not both.',
      trustProxy: Boolean(trustProxy)
    });
  }

  let effectiveRotationWindowSeconds = 0;
  let rotationEndsAtMs = null;

  if (isEmergency) {
    effectiveRotationWindowSeconds = 0;
    rotationEndsAtMs = hasPreviousSecret ? evalMs - 1 : null;
  } else if (rawExpiresAt) {
    const parsedExp = parseStrictUtcIsoTimestamp(rawExpiresAt);
    if (parsedExp === null) {
      return Object.freeze({
        validSurfaceMode: true,
        surfaceMode: SURFACE_MODES.COMBINED,
        authPosture: 'misconfigured_fail_closed',
        operatorStudioAvailable: true,
        authRequired: true,
        misconfiguredReason: 'THREADSCOUT_SECRET_ROTATION_EXPIRES_AT must be a valid UTC ISO-8601 timestamp ending in Z.',
        trustProxy: Boolean(trustProxy)
      });
    }
    if (parsedExp > evalMs + MAX_ROTATION_OVERLAP_SECONDS * 1000) {
      return Object.freeze({
        validSurfaceMode: true,
        surfaceMode: SURFACE_MODES.COMBINED,
        authPosture: 'misconfigured_fail_closed',
        operatorStudioAvailable: true,
        authRequired: true,
        misconfiguredReason: `THREADSCOUT_SECRET_ROTATION_EXPIRES_AT cannot exceed 7 days (${MAX_ROTATION_OVERLAP_SECONDS}s) ahead.`,
        trustProxy: Boolean(trustProxy)
      });
    }
    rotationEndsAtMs = hasPreviousSecret ? parsedExp : null;
    effectiveRotationWindowSeconds = hasPreviousSecret ? Math.max(0, Math.ceil((parsedExp - evalMs) / 1000)) : 0;
  } else if (hasExplicitWindow) {
    const winStr = String(rotationWindowSeconds).trim();
    if (!/^\d+$/.test(winStr)) {
      return Object.freeze({
        validSurfaceMode: true,
        surfaceMode: SURFACE_MODES.COMBINED,
        authPosture: 'misconfigured_fail_closed',
        operatorStudioAvailable: true,
        authRequired: true,
        misconfiguredReason: 'THREADSCOUT_SECRET_ROTATION_WINDOW_SECONDS must be a non-negative integer.',
        trustProxy: Boolean(trustProxy)
      });
    }
    const winSec = Number(winStr);
    if (!Number.isSafeInteger(winSec)) {
      return Object.freeze({
        validSurfaceMode: true,
        surfaceMode: SURFACE_MODES.COMBINED,
        authPosture: 'misconfigured_fail_closed',
        operatorStudioAvailable: true,
        authRequired: true,
        misconfiguredReason: 'THREADSCOUT_SECRET_ROTATION_WINDOW_SECONDS is out of range.',
        trustProxy: Boolean(trustProxy)
      });
    }
    if (winSec === 0) {
      effectiveRotationWindowSeconds = 0;
      rotationEndsAtMs = hasPreviousSecret ? evalMs - 1 : null;
    } else if (winSec < boundedTtl || winSec > MAX_ROTATION_OVERLAP_SECONDS) {
      return Object.freeze({
        validSurfaceMode: true,
        surfaceMode: SURFACE_MODES.COMBINED,
        authPosture: 'misconfigured_fail_closed',
        operatorStudioAvailable: true,
        authRequired: true,
        misconfiguredReason: `THREADSCOUT_SECRET_ROTATION_WINDOW_SECONDS must be 0 (S1 immediate revoke) or between sessionTtlSeconds (${boundedTtl}s) and ${MAX_ROTATION_OVERLAP_SECONDS}s (7 days).`,
        trustProxy: Boolean(trustProxy)
      });
    } else {
      effectiveRotationWindowSeconds = hasPreviousSecret ? winSec : 0;
      rotationEndsAtMs = hasPreviousSecret ? evalMs + winSec * 1000 : null;
    }
  } else if (hasPreviousSecret) {
    const defSec = Math.min(MAX_ROTATION_OVERLAP_SECONDS, Math.max(boundedTtl, DEFAULT_ROTATION_OVERLAP_SECONDS));
    effectiveRotationWindowSeconds = defSec;
    rotationEndsAtMs = evalMs + defSec * 1000;
  }

  return Object.freeze({
    validSurfaceMode: true,
    surfaceMode: SURFACE_MODES.COMBINED,
    authPosture: 'token_and_session_enforced',
    operatorStudioAvailable: true,
    authRequired: true,
    misconfiguredReason: null,
    sessionTtlSeconds: boundedTtl,
    dualKeyConfigured: hasPreviousSecret,
    emergencyRevokePrevious: isEmergency,
    rotationWindowSeconds: hasPreviousSecret ? effectiveRotationWindowSeconds : 0,
    rotationEndsAt: hasPreviousSecret && rotationEndsAtMs !== null
      ? new Date(Math.max(0, rotationEndsAtMs)).toISOString()
      : null,
    trustProxy: Boolean(trustProxy),
    isProd
  });
}

/**
 * Create stateful operator auth & CSRF controller for an HTTP server instance.
 * Secrets (`trimmedToken`, `signingKey`) remain strictly inside closure scope; when `THREADSCOUT_SESSION_SECRET`
 * is omitted, `signingKey` uses an ephemeral 256-bit CSPRNG key (`randomBytes(32)`).
 */
export function createOperatorAuthController(rawOptions = {}) {
  const clock = rawOptions.clock ?? (() => new Date());
  const comparisonKey = randomBytes(32);

  function nowMs() {
    return clock().getTime();
  }

  function deriveExplicitSessionKey(rawSecret) {
    const trimmed = String(rawSecret ?? '').trim();
    return [...trimmed].length >= MIN_OPERATOR_TOKEN_LENGTH
      ? createHmac('sha256', 'threadscout-explicit-session-v1').update(trimmed, 'utf8').digest()
      : null;
  }

  function buildSecretState(opts, priorState, evaluatedAtMs) {
    const resolvedConfig = resolveSurfaceAuthConfig({ ...opts, evaluatedAtMs });
    const activeToken = String(opts.operatorToken ?? '').trim();
    const previousToken = String(opts.operatorTokenPrevious ?? '').trim();
    const explicitActiveSessionKey = deriveExplicitSessionKey(opts.sessionSecret);
    const explicitPrevSessionKey = deriveExplicitSessionKey(opts.sessionSecretPrevious);

    let rotationEndsAtMs = null;
    if (resolvedConfig.dualKeyConfigured) {
      if (resolvedConfig.emergencyRevokePrevious || resolvedConfig.rotationWindowSeconds === 0) {
        rotationEndsAtMs = evaluatedAtMs - 1;
      } else if (resolvedConfig.rotationEndsAt) {
        rotationEndsAtMs = Date.parse(resolvedConfig.rotationEndsAt);
      }
    }

    const preservePriorEphemeralKey = Boolean(
      priorState?.activeSigningKey
      && !priorState.explicitSessionConfigured
      && resolvedConfig.dualKeyConfigured
      && !resolvedConfig.emergencyRevokePrevious
      && resolvedConfig.rotationWindowSeconds > 0
      && rotationEndsAtMs !== null
      && evaluatedAtMs <= rotationEndsAtMs
    );

    let activeSigningKey = null;
    if (resolvedConfig.authPosture === 'token_and_session_enforced') {
      if (explicitActiveSessionKey) {
        activeSigningKey = explicitActiveSessionKey;
      } else if (preservePriorEphemeralKey) {
        activeSigningKey = priorState.activeSigningKey;
      } else {
        // S1 `0s` revocation, single-key cutover (`*_PREVIOUS` cleared), or fresh boot: mint a new 256-bit CSPRNG signing key
        activeSigningKey = randomBytes(32);
      }
    }

    const previousSigningKey = resolvedConfig.authPosture === 'token_and_session_enforced'
      ? explicitPrevSessionKey
      : null;

    return {
      baseOptions: { ...opts },
      config: resolvedConfig,
      activeToken,
      previousToken,
      activeSigningKey,
      previousSigningKey,
      explicitSessionConfigured: Boolean(explicitActiveSessionKey),
      rotationEndsAtMs,
      emergencyRevoked: Boolean(resolvedConfig.emergencyRevokePrevious)
    };
  }

  let secretState = buildSecretState(rawOptions, null, nowMs());

  const failedLoginsByIp = new Map();
  const revokedSessionNonces = new Map(); // nonce -> expiresAtMs

  function isPreviousKeySlotActive(atMs = nowMs()) {
    return Boolean(
      !secretState.emergencyRevoked
      && secretState.rotationEndsAtMs !== null
      && atMs <= secretState.rotationEndsAtMs
    );
  }

  function verifyOperatorTokenConstantTime(candidateSecret, atMs = nowMs()) {
    if (!candidateSecret) return { valid: false, keySlot: null };
    const activeMatch = verifySecretConstantTime(candidateSecret, secretState.activeToken, comparisonKey);
    const prevCompareTarget = secretState.previousToken || secretState.activeToken;
    const prevRawMatch = verifySecretConstantTime(candidateSecret, prevCompareTarget, comparisonKey);
    const prevValid = Boolean(secretState.previousToken) && isPreviousKeySlotActive(atMs) && prevRawMatch;
    if (activeMatch) return { valid: true, keySlot: 'active' };
    if (prevValid) return { valid: true, keySlot: 'previous' };
    return { valid: false, keySlot: null };
  }

  function clientIp(req) {
    if (secretState.config.trustProxy) {
      const xff = String(req.headers?.['x-forwarded-for'] ?? '').split(',')[0].trim();
      if (xff) return xff;
    }
    return String(req.socket?.remoteAddress || 'unknown');
  }

  function effectiveHostHeader(req) {
    if (secretState.config.trustProxy) {
      const xfh = String(req.headers?.['x-forwarded-host'] ?? '').split(',')[0].trim();
      if (xfh) return xfh;
    }
    return String(req.headers?.host ?? '').trim();
  }

  function isSecureRequest(req) {
    if (req.socket?.encrypted) return true;
    if (secretState.config.trustProxy) {
      const proto = String(req.headers?.['x-forwarded-proto'] ?? '').split(',')[0].trim().toLowerCase();
      if (proto === 'https') return true;
    }
    return false;
  }

  function sweepExpiredFailures(atMs) {
    for (const [ip, timestamps] of failedLoginsByIp.entries()) {
      const active = timestamps.filter((ts) => atMs - ts < LOGIN_WINDOW_MS);
      if (active.length === 0) failedLoginsByIp.delete(ip);
      else failedLoginsByIp.set(ip, active);
    }
  }

  function pruneAndGetFailures(ip, atMs) {
    const existing = failedLoginsByIp.get(ip);
    if (!existing) return [];
    const recent = existing.filter((ts) => atMs - ts < LOGIN_WINDOW_MS);
    if (recent.length === 0) {
      failedLoginsByIp.delete(ip);
      return [];
    }
    failedLoginsByIp.set(ip, recent);
    return recent;
  }

  function recordFailedLogin(ip, atMs) {
    const recent = pruneAndGetFailures(ip, atMs);
    recent.push(atMs);
    if (!failedLoginsByIp.has(ip) && failedLoginsByIp.size >= MAX_TRACKED_CLIENT_IPS) {
      sweepExpiredFailures(atMs);
      if (failedLoginsByIp.size >= MAX_TRACKED_CLIENT_IPS) {
        const oldestKey = failedLoginsByIp.keys().next().value;
        if (oldestKey !== undefined) failedLoginsByIp.delete(oldestKey);
      }
    }
    failedLoginsByIp.set(ip, recent);
  }

  function revokeSessionNonce(nonce, expiresAtMs, atMs) {
    for (const [n, exp] of revokedSessionNonces.entries()) {
      if (atMs > exp) revokedSessionNonces.delete(n);
    }
    if (revokedSessionNonces.size >= MAX_REVOKED_SESSION_NONCES) {
      const oldest = revokedSessionNonces.keys().next().value;
      if (oldest !== undefined) revokedSessionNonces.delete(oldest);
    }
    revokedSessionNonces.set(nonce, expiresAtMs);
  }

  function issueSessionToken(atMs = nowMs()) {
    const expiresAtMs = atMs + secretState.config.sessionTtlSeconds * 1000;
    const nonce = randomBytes(16).toString('hex');
    const payload = `${atMs}.${expiresAtMs}.${nonce}`;
    // Planned & S1 rotation rule: always sign new sessions strictly with `activeSigningKey` ONLY
    const sig = createHmac('sha256', secretState.activeSigningKey).update(payload, 'utf8').digest('hex');
    return { token: `${payload}.${sig}`, expiresAtMs };
  }

  function verifySessionToken(rawToken, atMs = nowMs()) {
    if (!secretState.activeSigningKey) return { valid: false };
    const parts = String(rawToken ?? '').split('.');
    if (parts.length !== 4) return { valid: false, tampered: true };
    const [issuedStr, expiresStr, nonce, providedSig] = parts;
    const issuedMs = Number(issuedStr);
    const expiresMs = Number(expiresStr);
    if (!Number.isInteger(issuedMs) || !Number.isInteger(expiresMs) || !/^[0-9a-f]{32}$/.test(nonce) || !/^[0-9a-f]{64}$/.test(providedSig)) {
      return { valid: false, tampered: true };
    }
    if (atMs > expiresMs || issuedMs > expiresMs) {
      return { valid: false, expired: true };
    }
    if (revokedSessionNonces.has(nonce)) {
      return { valid: false, revoked: true };
    }
    const payload = `${issuedStr}.${expiresStr}.${nonce}`;
    const expectedActiveSig = createHmac('sha256', secretState.activeSigningKey).update(payload, 'utf8').digest('hex');
    const prevKeyForHmac = secretState.previousSigningKey ?? secretState.activeSigningKey;
    const expectedPrevSig = createHmac('sha256', prevKeyForHmac).update(payload, 'utf8').digest('hex');

    const activeSigMatch = verifySecretConstantTime(providedSig, expectedActiveSig, comparisonKey);
    const prevSigMatch = Boolean(secretState.previousSigningKey) && verifySecretConstantTime(providedSig, expectedPrevSig, comparisonKey);
    const prevActive = isPreviousKeySlotActive(atMs);

    if (activeSigMatch) {
      return { valid: true, keySlot: 'active', nonce, expiresMs, expiresAt: new Date(expiresMs).toISOString() };
    }
    if (prevSigMatch && prevActive) {
      return { valid: true, keySlot: 'previous', nonce, expiresMs, expiresAt: new Date(expiresMs).toISOString() };
    }
    if (prevSigMatch && !prevActive) {
      // Valid signature under a retired/revoked previous key: reject (`401`) and clear cookie (`Max-Age=0`) without penalizing operator IP
      return { valid: false, retiredKey: true, tampered: false };
    }
    return { valid: false, tampered: true };
  }

  function buildSessionCookie(req, tokenValue, maxAgeSeconds) {
    const attrs = [
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(tokenValue)}`,
      'HttpOnly',
      'SameSite=Strict',
      'Path=/',
      `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`
    ];
    if (isSecureRequest(req)) attrs.push('Secure');
    return attrs.join('; ');
  }

  function validateOriginAndRebinding(req, context = {}) {
    const config = secretState.config;
    const rawHostHeader = String(req.headers?.host ?? '').trim();
    if (config.surfaceMode === SURFACE_MODES.LOCAL_DEV && (!rawHostHeader || !isLoopbackAddress(rawHostHeader))) {
      return {
        ok: false,
        statusCode: 403,
        code: 'dns_rebinding_blocked',
        message: 'Missing or non-loopback Host header rejected in local_dev mode.'
      };
    }

    const normalizedMethod = String(context.method ?? req.method ?? 'GET').toUpperCase();
    let normalizedPathname = typeof context.pathname === 'string' ? context.pathname : '';
    if (!normalizedPathname) {
      try {
        normalizedPathname = new URL(String(req.url ?? '/'), 'http://localhost').pathname;
      } catch {
        normalizedPathname = '/';
      }
    }

    const secFetchSite = String(req.headers?.['sec-fetch-site'] ?? '').trim().toLowerCase();
    if (secFetchSite === 'cross-site') {
      const secFetchMode = String(req.headers?.['sec-fetch-mode'] ?? '').trim().toLowerCase();
      const secFetchDest = String(req.headers?.['sec-fetch-dest'] ?? '').trim().toLowerCase();
      const isReadMethod = normalizedMethod === 'GET' || normalizedMethod === 'HEAD';
      const isSafeTopLevelDocumentNavigation =
        isReadMethod
        && !normalizedPathname.startsWith('/api/')
        && secFetchMode === 'navigate'
        && secFetchDest === 'document';
      const isPublicShowcaseVisualAsset =
        isReadMethod
        && (
          normalizedPathname === '/api/showcase-og.png'
          || /^\/api\/showcase\/[^/]+\/(?:og\.png|card\.svg)$/.test(normalizedPathname)
        )
        && (secFetchDest === 'image' || (secFetchMode === 'navigate' && secFetchDest === 'document'));
      if (!isSafeTopLevelDocumentNavigation && !isPublicShowcaseVisualAsset) {
        return {
          ok: false,
          statusCode: 403,
          code: 'csrf_cross_site_blocked',
          message: 'Cross-site browser request blocked.'
        };
      }
    }

    const origin = String(req.headers?.origin ?? '').trim();
    if (origin) {
      const targetHost = effectiveHostHeader(req);
      try {
        const parsedOrigin = new URL(origin);
        if (parsedOrigin.protocol !== 'http:' && parsedOrigin.protocol !== 'https:') {
          return {
            ok: false,
            statusCode: 403,
            code: 'csrf_origin_mismatch',
            message: 'Unsupported Origin protocol.'
          };
        }
        const expectedHostUrl = new URL(`${parsedOrigin.protocol}//${targetHost}`);
        const cleanAuthority =
          Boolean(targetHost)
          && expectedHostUrl.username === ''
          && expectedHostUrl.password === ''
          && expectedHostUrl.pathname === '/'
          && expectedHostUrl.search === ''
          && expectedHostUrl.hash === '';
        if (!cleanAuthority || parsedOrigin.host.toLowerCase() !== expectedHostUrl.host.toLowerCase()) {
          return {
            ok: false,
            statusCode: 403,
            code: 'csrf_origin_mismatch',
            message: 'Origin header does not match Host.'
          };
        }
      } catch {
        return {
          ok: false,
          statusCode: 403,
          code: 'csrf_origin_mismatch',
          message: 'Invalid Origin header.'
        };
      }
    }

    return { ok: true };
  }

  function authenticateRequest(req, { requireCsrfForCookieMutation = false } = {}) {
    const config = secretState.config;
    if (!config.validSurfaceMode) {
      return {
        ok: false,
        statusCode: 503,
        code: 'invalid_surface_mode',
        message: config.misconfiguredReason
      };
    }
    if (config.surfaceMode === SURFACE_MODES.PUBLIC_SHOWCASE) {
      return {
        ok: false,
        statusCode: 404,
        code: 'not_found',
        message: 'Operator route disabled in public_showcase mode.'
      };
    }
    if (config.authPosture === 'misconfigured_fail_closed') {
      return {
        ok: false,
        statusCode: 503,
        code: 'operator_auth_not_configured',
        message: config.misconfiguredReason
      };
    }

    const originCheck = validateOriginAndRebinding(req);
    if (!originCheck.ok) return originCheck;

    if (config.surfaceMode === SURFACE_MODES.LOCAL_DEV) {
      return {
        ok: true,
        authenticated: true,
        authRequired: false,
        authMethod: 'local_loopback',
        actor: 'owner'
      };
    }

    const authHeader = String(req.headers?.authorization ?? '').trim();
    if (authHeader.toLowerCase().startsWith('bearer ')) {
      const ip = clientIp(req);
      const atMs = nowMs();
      const recentFailures = pruneAndGetFailures(ip, atMs);
      if (recentFailures.length >= MAX_FAILED_LOGINS_PER_WINDOW) {
        return {
          ok: false,
          statusCode: 429,
          code: 'auth_rate_limited',
          message: 'Too many failed operator authentication attempts. Try again after 15 minutes.'
        };
      }
      const providedBearer = authHeader.slice(7).trim();
      const tokenCheck = verifyOperatorTokenConstantTime(providedBearer, atMs);
      if (tokenCheck.valid) {
        failedLoginsByIp.delete(ip);
        return {
          ok: true,
          authenticated: true,
          authRequired: true,
          authMethod: 'bearer',
          keySlot: tokenCheck.keySlot,
          actor: 'owner'
        };
      }
      recordFailedLogin(ip, atMs);
      return {
        ok: false,
        statusCode: 401,
        code: 'operator_auth_invalid',
        message: 'Invalid operator Bearer token.'
      };
    }

    const cookies = parseCookieHeader(req.headers?.cookie ?? '');
    const rawSession = cookies[SESSION_COOKIE_NAME];
    if (rawSession) {
      const ip = clientIp(req);
      const atMs = nowMs();
      if (pruneAndGetFailures(ip, atMs).length >= MAX_FAILED_LOGINS_PER_WINDOW) {
        return {
          ok: false,
          statusCode: 429,
          code: 'auth_rate_limited',
          message: 'Too many failed operator authentication attempts. Try again after 15 minutes.'
        };
      }
      const verified = verifySessionToken(rawSession, atMs);
      if (verified.valid) {
        if (requireCsrfForCookieMutation && String(req.headers?.['x-threadscout-csrf'] ?? '') !== '1') {
          return {
            ok: false,
            statusCode: 403,
            code: 'csrf_header_missing',
            message: 'Missing X-ThreadScout-Csrf header for cookie-authenticated mutation.'
          };
        }
        return {
          ok: true,
          authenticated: true,
          authRequired: true,
          authMethod: 'cookie',
          expiresAt: verified.expiresAt,
          actor: 'owner'
        };
      }
      if (verified.tampered) {
        recordFailedLogin(ip, atMs);
      }
      return {
        ok: false,
        statusCode: 401,
        code: 'operator_auth_required',
        message: 'Operator authentication is required.',
        clearCookie: buildSessionCookie(req, '', 0)
      };
    }

    return {
      ok: false,
      statusCode: 401,
      code: 'operator_auth_required',
      message: 'Operator authentication is required.'
    };
  }

  /**
   * Cookie-only viewer check used solely to decide whether to show `#studio-return-link` on `/showcase`.
   * Ignores `Authorization: Bearer` (preventing public `/api/showcase` token probing) and enforces IP rate limiting on tampered cookies.
   */
  function isOperatorViewer(req) {
    const config = secretState.config;
    if (!config.validSurfaceMode || config.surfaceMode === SURFACE_MODES.PUBLIC_SHOWCASE || config.authPosture === 'misconfigured_fail_closed') {
      return false;
    }
    if (config.surfaceMode === SURFACE_MODES.LOCAL_DEV) return true;
    const cookies = parseCookieHeader(req.headers?.cookie ?? '');
    const rawSession = cookies[SESSION_COOKIE_NAME];
    if (!rawSession) return false;
    const ip = clientIp(req);
    const atMs = nowMs();
    if (pruneAndGetFailures(ip, atMs).length >= MAX_FAILED_LOGINS_PER_WINDOW) {
      return false;
    }
    const verified = verifySessionToken(rawSession, atMs);
    if (verified.valid) return true;
    if (verified.tampered) {
      recordFailedLogin(ip, atMs);
    }
    return false;
  }

  function handleLogin(req, body = {}) {
    const config = secretState.config;
    if (!config.validSurfaceMode) {
      return { ok: false, statusCode: 503, code: 'invalid_surface_mode', message: config.misconfiguredReason };
    }
    if (config.surfaceMode === SURFACE_MODES.PUBLIC_SHOWCASE) {
      return { ok: false, statusCode: 404, code: 'not_found', message: 'Login endpoint unavailable.' };
    }
    if (config.authPosture === 'misconfigured_fail_closed') {
      return { ok: false, statusCode: 503, code: 'operator_auth_not_configured', message: config.misconfiguredReason };
    }
    const originCheck = validateOriginAndRebinding(req);
    if (!originCheck.ok) return originCheck;
    if (String(req.headers?.['x-threadscout-csrf'] ?? '') !== '1') {
      return { ok: false, statusCode: 403, code: 'csrf_header_missing', message: 'Missing X-ThreadScout-Csrf header.' };
    }

    if (config.surfaceMode === SURFACE_MODES.LOCAL_DEV) {
      return { ok: true, authenticated: true, authRequired: false, setCookie: null };
    }

    const ip = clientIp(req);
    const atMs = nowMs();
    const recentFailures = pruneAndGetFailures(ip, atMs);
    if (recentFailures.length >= MAX_FAILED_LOGINS_PER_WINDOW) {
      return {
        ok: false,
        statusCode: 429,
        code: 'auth_rate_limited',
        message: 'Too many failed operator login attempts. Try again after 15 minutes.'
      };
    }

    const submittedToken = String(body?.token ?? '').trim();
    const tokenCheck = verifyOperatorTokenConstantTime(submittedToken, atMs);
    if (!tokenCheck.valid) {
      recordFailedLogin(ip, atMs);
      return {
        ok: false,
        statusCode: 401,
        code: 'operator_auth_invalid',
        message: 'Invalid operator token.'
      };
    }

    failedLoginsByIp.delete(ip);
    const issued = issueSessionToken(atMs);
    return {
      ok: true,
      authenticated: true,
      authRequired: true,
      keySlot: tokenCheck.keySlot,
      expiresAt: new Date(issued.expiresAtMs).toISOString(),
      setCookie: buildSessionCookie(req, issued.token, config.sessionTtlSeconds)
    };
  }

  function handleLogout(req) {
    const config = secretState.config;
    if (!config.validSurfaceMode) {
      return { ok: false, statusCode: 503, code: 'invalid_surface_mode', message: config.misconfiguredReason };
    }
    if (config.surfaceMode === SURFACE_MODES.PUBLIC_SHOWCASE) {
      return { ok: false, statusCode: 404, code: 'not_found', message: 'Logout endpoint unavailable.' };
    }
    if (config.authPosture === 'misconfigured_fail_closed') {
      return { ok: false, statusCode: 503, code: 'operator_auth_not_configured', message: config.misconfiguredReason };
    }
    const originCheck = validateOriginAndRebinding(req);
    if (!originCheck.ok) return originCheck;
    if (String(req.headers?.['x-threadscout-csrf'] ?? '') !== '1') {
      return { ok: false, statusCode: 403, code: 'csrf_header_missing', message: 'Missing X-ThreadScout-Csrf header.' };
    }
    const atMs = nowMs();
    const cookies = parseCookieHeader(req.headers?.cookie ?? '');
    const rawSession = cookies[SESSION_COOKIE_NAME];
    if (rawSession) {
      const verified = verifySessionToken(rawSession, atMs);
      if (verified.valid && verified.nonce) {
        revokeSessionNonce(verified.nonce, verified.expiresMs, atMs);
      }
    }
    return {
      ok: true,
      setCookie: buildSessionCookie(req, '', 0)
    };
  }

  function getSessionStatus(req) {
    const config = secretState.config;
    if (!config.validSurfaceMode) {
      return { statusCode: 503, payload: { ok: false, error: 'invalid_surface_mode', authRequired: true, authenticated: false } };
    }
    if (config.surfaceMode === SURFACE_MODES.PUBLIC_SHOWCASE) {
      return { statusCode: 404, payload: { error: 'not_found', message: 'Route disabled in public_showcase mode.' } };
    }
    if (config.authPosture === 'misconfigured_fail_closed') {
      return {
        statusCode: 503,
        payload: {
          ok: false,
          error: 'operator_auth_not_configured',
          surfaceMode: config.surfaceMode,
          authRequired: true,
          authenticated: false
        }
      };
    }
    const check = authenticateRequest(req, { requireCsrfForCookieMutation: false });
    if (!check.ok && ['dns_rebinding_blocked', 'csrf_cross_site_blocked', 'csrf_origin_mismatch', 'auth_rate_limited'].includes(check.code)) {
      return { statusCode: check.statusCode, payload: { ok: false, error: check.code, authenticated: false, authRequired: config.authRequired } };
    }
    return {
      statusCode: 200,
      clearCookie: check.clearCookie ?? null,
      payload: {
        ok: true,
        surfaceMode: config.surfaceMode,
        authPosture: config.authPosture,
        authRequired: config.authRequired,
        authenticated: Boolean(check.ok && check.authenticated),
        expiresAt: check.expiresAt ?? null
      }
    };
  }

  function rotateSecrets(nextOptions = {}) {
    if (
      secretState.config.surfaceMode !== SURFACE_MODES.COMBINED
      || secretState.config.authPosture !== 'token_and_session_enforced'
    ) {
      const err = new Error('In-process secret rotation is permitted only on a running combined-mode instance already in token_and_session_enforced posture.');
      err.code = 'invalid_secret_rotation_config';
      throw err;
    }
    if (!nextOptions || typeof nextOptions !== 'object' || Array.isArray(nextOptions)) {
      const err = new Error('Secret rotation options must be a plain object.');
      err.code = 'invalid_secret_rotation_config';
      throw err;
    }

    const evaluatedAtMs = nowMs();
    const candidateOptions = {
      ...secretState.baseOptions,
      operatorTokenPrevious: '',
      sessionSecretPrevious: '',
      rotationWindowSeconds: undefined,
      rotationExpiresAt: '',
      emergencyRevokePrevious: false,
      ...nextOptions,
      surfaceMode: secretState.config.surfaceMode
    };
    const nextState = buildSecretState(candidateOptions, secretState, evaluatedAtMs);
    if (
      !nextState.config.validSurfaceMode
      || nextState.config.authPosture === 'misconfigured_fail_closed'
      || nextState.config.surfaceMode !== secretState.config.surfaceMode
    ) {
      const err = new Error(nextState.config.misconfiguredReason || 'Invalid secret rotation configuration.');
      err.code = 'invalid_secret_rotation_config';
      throw err;
    }

    const isExplicitZeroWindow =
      nextOptions.rotationWindowSeconds !== undefined
      && nextOptions.rotationWindowSeconds !== null
      && String(nextOptions.rotationWindowSeconds).trim() === '0';
    const activeTokenChangedWithoutOverlap =
      !nextState.config.dualKeyConfigured
      && !verifySecretConstantTime(nextState.activeToken, secretState.activeToken, comparisonKey);
    const isZeroSecondCutover = Boolean(
      nextState.config.emergencyRevokePrevious
      || isExplicitZeroWindow
      || (nextState.config.dualKeyConfigured && nextState.config.rotationWindowSeconds === 0)
      || activeTokenChangedWithoutOverlap
    );
    const priorExplicitSession = String(secretState.baseOptions?.sessionSecret ?? '').trim();
    const nextExplicitSession = String(candidateOptions.sessionSecret ?? '').trim();
    if (
      isZeroSecondCutover
      && [...priorExplicitSession].length >= MIN_OPERATOR_TOKEN_LENGTH
      && [...nextExplicitSession].length >= MIN_OPERATOR_TOKEN_LENGTH
      && verifySecretConstantTime(nextExplicitSession, priorExplicitSession, comparisonKey)
    ) {
      const err = new Error('S1 / 0s secret rotation with an explicit THREADSCOUT_SESSION_SECRET requires supplying a new distinct sessionSecret (or empty string to roll ephemeral) so existing session cookies are invalidated.');
      err.code = 'invalid_secret_rotation_config';
      throw err;
    }

    secretState = nextState;
    return getRotationStatus(evaluatedAtMs);
  }

  function getRotationStatus(atMs = nowMs()) {
    return Object.freeze({
      dualKeyConfigured: Boolean(secretState.config.dualKeyConfigured),
      previousKeySlotActive: isPreviousKeySlotActive(atMs),
      emergencyRevokePrevious: Boolean(secretState.emergencyRevoked),
      rotationWindowSeconds: secretState.config.rotationWindowSeconds ?? 0,
      rotationEndsAt: secretState.config.rotationEndsAt ?? null
    });
  }

  return Object.freeze({
    get config() {
      return secretState.config;
    },
    validateOriginAndRebinding,
    authenticateRequest,
    isOperatorViewer,
    handleLogin,
    handleLogout,
    getSessionStatus,
    rotateSecrets,
    getRotationStatus
  });
}
