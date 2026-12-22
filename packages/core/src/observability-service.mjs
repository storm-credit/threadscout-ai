// Redacted Structured JSON Telemetry & W3C/RFC-9110-Safe `trace_id` Correlation Service
// (`REQ-12`, `docs/pm/K07.md`, `SECURITY_ARCHITECTURE.md`, `NFR-04`, `NFR-06`).

import { randomUUID } from 'node:crypto';

export const SAFE_TRACE_ID_PATTERN = /^[A-Za-z0-9._-]{8,64}$/;
export const REDACTED_MARKER = '[REDACTED]';

const RUNTIME_CREDENTIAL_ENV_KEYS = [
  'THREADS_ACCESS_TOKEN',
  'THREADS_APP_ID',
  'THREADS_USER_ID',
  'NAVER_API_HUB_CLIENT_SECRET',
  'NAVER_API_HUB_CLIENT_ID',
  'COUPANG_WING_SECRET_KEY',
  'COUPANG_WING_ACCESS_KEY',
  'COUPANG_PARTNERS_SECRET_KEY',
  'COUPANG_PARTNERS_ACCESS_KEY',
  'GEMINI_API_KEY',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'AI_API_KEY',
  'THREADSCOUT_OPERATOR_TOKEN',
  'THREADSCOUT_OPERATOR_TOKEN_PREVIOUS',
  'THREADSCOUT_SESSION_SECRET',
  'THREADSCOUT_SESSION_SECRET_PREVIOUS'
];

const FORBIDDEN_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const NON_SECRET_BOOLEAN_LITERALS = new Set(['true', 'false', 'null', 'none']);

const EXACT_SENSITIVE_FIELD_NAMES = new Set([
  'token',
  'auth_token',
  'authtoken',
  'id_token',
  'x-auth-token',
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-operator-token',
  'operatortoken',
  'operator_token',
  'operatortokenprevious',
  'operator_token_previous',
  'sessionsecret',
  'session_secret',
  'sessionsecretprevious',
  'session_secret_previous',
  'password',
  'passwd',
  'secret',
  'apikey',
  'api_key',
  'api-key',
  'access_token',
  'accesstoken',
  'refresh_token',
  'private_key',
  'privatekey',
  'client_secret',
  'credentials'
]);

const SAFE_TOKEN_METRIC_KEYS = new Set([
  'input_tokens',
  'output_tokens',
  'inputtokens',
  'outputtokens',
  'totaltokens',
  'maxtokens',
  'runtokencostkrw'
]);

const SENSITIVE_TEXT_PATTERNS = [
  /\bBearer\s+[A-Za-z0-9._~+/=-]{4,}/gi,
  /\bBasic\s+[A-Za-z0-9+/=]{4,}/gi,
  /\bts_operator_session=[^;\s"'&]+/gi,
  /([?&][A-Za-z0-9_.-]*?(?:token|secret|api[_-]?key|apikey|auth|authorization|password|passwd|sig|signature|cookie|credential)=)[^&#\s"']+/gi,
  /AIzaSy[0-9A-Za-z_-]{33}/g,
  /sk-(?:proj-|live-|ant-)?[0-9A-Za-z_-]{20,}/g,
  /gh[pousr]_[0-9A-Za-z]{24,}/g,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[\s\S]*?(?:-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|$)/g,
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
  /\b01[016789]-\d{3,4}-\d{4}\b/g
];

/**
 * Resolve a header-injection-safe `trace_id` from inbound headers or mint a new CSPRNG UUID.
 */
export function resolveTraceId(headers = {}, mintId = randomUUID) {
  for (const headerName of ['x-trace-id', 'x-request-id']) {
    const raw = headers?.[headerName];
    const candidate = Array.isArray(raw) ? String(raw[0] ?? '').trim() : String(raw ?? '').trim();
    if (candidate && SAFE_TRACE_ID_PATTERN.test(candidate)) {
      return candidate;
    }
  }
  return mintId();
}

function normalizeSecretValues(secretValues = []) {
  return [...new Set(
    (Array.isArray(secretValues) ? secretValues : [])
      .map((v) => String(v ?? '').trim())
      .filter((v) => [...v].length >= 4 && !NON_SECRET_BOOLEAN_LITERALS.has(v.toLowerCase()))
  )].sort((a, b) => b.length - a.length);
}

/**
 * Scrub configured secret values, bearer/cookie tokens, query tokens, API keys, and email/phone PII from text.
 */
export function redactSensitiveText(rawText, { secretValues = [] } = {}) {
  let out = String(rawText ?? '');
  if (!out) return out;

  for (const secret of normalizeSecretValues(secretValues)) {
    if (out.includes(secret)) {
      out = out.split(secret).join(REDACTED_MARKER);
    }
    const encoded = encodeURIComponent(secret);
    if (encoded.length >= 4 && out.includes(encoded)) {
      out = out.split(encoded).join(REDACTED_MARKER);
    }
  }

  for (const rx of SENSITIVE_TEXT_PATTERNS) {
    out = out.replace(rx, (_match, prefix) => (typeof prefix === 'string' && prefix.startsWith('?') || typeof prefix === 'string' && prefix.startsWith('&')
      ? `${prefix}${REDACTED_MARKER}`
      : REDACTED_MARKER));
  }
  return out;
}

function isSensitiveKeyName(key = '') {
  const lower = String(key).trim().toLowerCase();
  if (!lower || SAFE_TOKEN_METRIC_KEYS.has(lower)) return false;
  if (EXACT_SENSITIVE_FIELD_NAMES.has(lower)) return true;
  return /(?:secret|password|passwd|private[_-]?key|api[_-]?key|operator[_-]?token|access[_-]?token|refresh[_-]?token|session[_-]?cookie)/i.test(lower);
}

/**
 * Deep-clone and scrub a structured log object prior to JSON emission.
 */
export function redactStructuredLogRecord(record, { secretValues = [] } = {}) {
  const normalizedSecrets = normalizeSecretValues(secretValues);
  const seen = new WeakSet();

  const walk = (value, keyName = '') => {
    if (value === null || value === undefined) return value;
    if (typeof value === 'number' || typeof value === 'boolean') return value;
    if (typeof value === 'bigint') return value.toString();
    if (typeof value === 'string') {
      if (isSensitiveKeyName(keyName)) return REDACTED_MARKER;
      return redactSensitiveText(value, { secretValues: normalizedSecrets });
    }
    if (value instanceof Error) {
      return {
        name: redactSensitiveText(value.name || 'Error', { secretValues: normalizedSecrets }),
        code: typeof value.code === 'string' ? redactSensitiveText(value.code, { secretValues: normalizedSecrets }) : null,
        message: redactSensitiveText(value.message || 'error', { secretValues: normalizedSecrets })
      };
    }
    if (typeof value !== 'object') {
      return isSensitiveKeyName(keyName)
        ? REDACTED_MARKER
        : redactSensitiveText(String(value), { secretValues: normalizedSecrets });
    }
    if (seen.has(value)) return '[Circular]';
    seen.add(value);

    if (Array.isArray(value)) {
      return value.map((item) => walk(item, keyName));
    }

    const cleanObj = {};
    for (const k of Object.keys(value)) {
      if (FORBIDDEN_PROTO_KEYS.has(k) || !Object.hasOwn(value, k)) continue;
      if (isSensitiveKeyName(k)) {
        cleanObj[k] = REDACTED_MARKER;
      } else {
        cleanObj[k] = walk(value[k], k);
      }
    }
    return cleanObj;
  };

  return walk(record, '');
}

/**
 * Create a bounded, redacted single-line JSON structured logger (`REQ-12`).
 */
export function createStructuredLogger({
  secretValues = [],
  env = process.env,
  sink = null,
  maxRecent = 100,
  clock = null
} = {}) {
  const effectiveSecrets = new Set(
    [
      ...(Array.isArray(secretValues) ? secretValues : []),
      ...RUNTIME_CREDENTIAL_ENV_KEYS.map((key) => String(env?.[key] ?? '').trim())
    ]
      .map((v) => String(v ?? '').trim())
      .filter((v) => [...v].length >= 4)
  );
  function addSecretValues(extraValues = []) {
    for (const val of Array.isArray(extraValues) ? extraValues : []) {
      const trimmed = String(val ?? '').trim();
      if ([...trimmed].length >= 4) effectiveSecrets.add(trimmed);
    }
  }
  const recent = [];
  const defaultSink = typeof sink === 'function'
    ? sink
    : (line) => {
        if (!process.env.NODE_TEST_CONTEXT) {
          process.stdout.write(`${line}\n`);
        }
      };

  function log(entry = {}) {
    const at = entry.at || (clock?.() ?? new Date()).toISOString();
    const redacted = redactStructuredLogRecord(
      {
        ...entry,
        at,
        level: entry.level || 'info',
        event: entry.event || 'http_request'
      },
      { secretValues: [...effectiveSecrets] }
    );
    const serialized = JSON.stringify(redacted);
    recent.push(redacted);
    if (recent.length > maxRecent) recent.shift();
    defaultSink(serialized, redacted);
    return redacted;
  }

  return Object.freeze({
    log,
    info: (entry = {}) => log({ ...entry, level: 'info' }),
    warn: (entry = {}) => log({ ...entry, level: 'warn' }),
    error: (entry = {}) => log({ ...entry, level: 'error' }),
    addSecretValues,
    getRecentLogs: () => structuredClone(recent)
  });
}
