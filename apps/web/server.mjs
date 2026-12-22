import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APPLICATION_STATE_VERSION, ApplicationCommandError, assertPublicReadModelSafe } from './application-state.mjs';
import { applySuppressionToState, SuppressionApplicationStore } from './candidate-suppression-store.mjs';
import { ManualProductOrchestratorService } from './manual-orchestrator.mjs';
import { MIN_OPERATOR_TOKEN_LENGTH, SURFACE_MODES, createOperatorAuthController, normalizeHostname } from './operator-auth.mjs';
import { SqliteApplicationStore, isNodeSqliteAvailable } from '../../packages/database/src/sqlite-store.mjs';
import { AGENT_REGISTRY, SPECIALIST_AGENTS } from '../../packages/orchestra/src/agent-registry.mjs';
import {
  buildLiveActivationPreflightReport,
  toPublicWebPreflightSummary
} from '../../packages/orchestra/src/live-activation-preflight.mjs';
import {
  exportDeterministicMarkdownCard,
  projectPublicShowcaseCard
} from '../../packages/core/src/public-showcase-projector.mjs';
import {
  buildShowcaseOpenGraphModel,
  injectShowcaseOpenGraphHtml,
  renderShowcaseCardSvg,
  renderShowcaseOgPngBuffer
} from '../../packages/core/src/showcase-og-renderer.mjs';
import { createStateBackupEnvelope } from '../../packages/core/src/state-backup-service.mjs';
import {
  buildStaticShowcaseFiles,
  encodeDeterministicZipArchive
} from '../../packages/core/src/static-showcase-exporter.mjs';
import {
  createStructuredLogger,
  resolveTraceId
} from '../../packages/core/src/observability-service.mjs';

function normalizeServerPublicShowcaseUrl(rawUrl) {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed || trimmed.includes('\\') || trimmed.includes('@') || trimmed.includes('?') || trimmed.includes('#') || /\s/.test(trimmed)) {
    return null;
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || parsed.username !== '' || parsed.password !== '' || parsed.search !== '' || parsed.hash !== '') {
    return null;
  }
  let cleanPath = parsed.pathname.replace(/\/+$/, '');
  if (cleanPath.endsWith('/showcase')) cleanPath = cleanPath.slice(0, -'/showcase'.length);
  return `${parsed.origin}${cleanPath}`;
}

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const defaultRepoRoot = path.resolve(currentDir, '../..');
const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png'
};
const MAX_JSON_BODY = 64 * 1024;
const MAX_AUTHENTICATED_COMMAND_BODY = 16 * 1024 * 1024;

const PUBLIC_SHOWCASE_STATIC_ALLOWLIST = new Set([
  '/apps/web/showcase.html',
  '/apps/web/showcase.js',
  '/apps/web/card-visuals.js'
]);

const OPERATOR_STATIC_ALLOWLIST = new Set([
  ...PUBLIC_SHOWCASE_STATIC_ALLOWLIST,
  '/apps/web/index.html',
  '/apps/web/styles.css',
  '/apps/web/app.js',
  '/apps/web/scout-batch-parser.js',
  '/apps/web/studio-inbox-helpers.js'
]);

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
  "font-src 'self' https://cdn.jsdelivr.net data:",
  "img-src 'self' https: data: blob:",
  "script-src 'self'",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'"
].join('; ');

function securityHeaders(extra = {}) {
  return {
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'x-frame-options': 'DENY',
    'content-security-policy': CONTENT_SECURITY_POLICY,
    ...extra
  };
}

function json(res, statusCode, value, extraHeaders = {}, method = 'GET') {
  const body = `${JSON.stringify(value)}\n`;
  const traceHeader = res._threadscoutTraceId ? { 'x-trace-id': res._threadscoutTraceId } : {};
  res.writeHead(statusCode, securityHeaders({
    ...traceHeader,
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    ...extraHeaders
  }));
  res.end(method === 'HEAD' ? undefined : body);
}

async function readJsonBody(req, maxBytes = MAX_JSON_BODY) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) {
      throw new ApplicationCommandError('Request body is too large.', { code: 'payload_too_large', statusCode: 413 });
    }
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new ApplicationCommandError('Request body must be valid JSON.', { code: 'invalid_json', statusCode: 400 });
  }
}

function resolveStaticRequestPath(repoRoot, urlPath, surfaceMode) {
  let mapped = urlPath;
  if (urlPath === '/') mapped = '/apps/web/index.html';
  else if (urlPath === '/showcase' || urlPath.startsWith('/showcase/')) mapped = '/apps/web/showcase.html';
  let normalized;
  try {
    normalized = decodeURIComponent(mapped);
  } catch {
    return null;
  }
  if (!normalized.startsWith('/apps/web/')) return null;

  const allowedSet = surfaceMode === SURFACE_MODES.PUBLIC_SHOWCASE
    ? PUBLIC_SHOWCASE_STATIC_ALLOWLIST
    : OPERATOR_STATIC_ALLOWLIST;
  if (!allowedSet.has(normalized)) return null;

  const webRoot = path.resolve(repoRoot, 'apps/web');
  const fullPath = path.resolve(repoRoot, `.${normalized}`);
  if (fullPath !== webRoot && !fullPath.startsWith(`${webRoot}${path.sep}`)) return null;
  return fullPath;
}

async function serveStatic(repoRoot, requestUrl, res, surfaceMode, method = 'GET') {
  let filePath = resolveStaticRequestPath(repoRoot, requestUrl.pathname, surfaceMode);
  if (!filePath) throw Object.assign(new Error('Forbidden'), { statusCode: 403 });
  const fileStat = await stat(filePath);
  if (fileStat.isDirectory()) filePath = path.join(filePath, 'index.html');
  const body = await readFile(filePath);
  const traceHeader = res._threadscoutTraceId ? { 'x-trace-id': res._threadscoutTraceId } : {};
  res.writeHead(200, securityHeaders({
    ...traceHeader,
    'content-type': contentTypes[path.extname(filePath)] ?? 'application/octet-stream',
    'content-length': body.length
  }));
  res.end(method === 'HEAD' ? undefined : body);
}

function queryShowcaseFallback(candidates = [], { query = '', cardNumber = null, now } = {}) {
  const projectedCards = candidates
    .filter((c) => c.cardNumber != null)
    .map((c) => projectPublicShowcaseCard(c, { now }))
    .filter((p) => p.projected)
    .map((p) => p.card)
    .sort((a, b) => Number(b.cardNumber.slice(1)) - Number(a.cardNumber.slice(1)));

  if (cardNumber != null) {
    const numeric = Number(String(cardNumber).replace(/^#/, ''));
    if (!Number.isInteger(numeric) || numeric <= 0) return { card: null, status: 'invalid_card_number' };
    const hit = projectedCards.find((card) => Number(card.cardNumber.slice(1)) === numeric) ?? null;
    return hit ? { card: hit, status: 'ok' } : { card: null, status: 'withdrawn_or_not_found' };
  }

  const trimmed = String(query ?? '').trim();
  if (!trimmed) return { query: '', cards: projectedCards.slice(0, 50) };

  const numMatch = trimmed.match(/^#?0*(\d{1,5})$/);
  if (numMatch) {
    const numeric = Number(numMatch[1]);
    return { query: trimmed, cards: projectedCards.filter((card) => Number(card.cardNumber.slice(1)) === numeric) };
  }

  const needle = trimmed.toLowerCase().normalize('NFD');
  const filtered = projectedCards.filter((card) =>
    [card.cardNumber, card.canonicalProductName, ...(card.verifiedPros ?? []), card.verifiedLimitation]
      .join(' ')
      .toLowerCase()
      .normalize('NFD')
      .includes(needle)
  );
  return { query: trimmed, cards: filtered.slice(0, 30) };
}

async function readCandidatesReadOnlyJson(jsonPath) {
  try {
    const raw = await readFile(jsonPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (
      !parsed
      || typeof parsed !== 'object'
      || Array.isArray(parsed)
      || parsed.version !== APPLICATION_STATE_VERSION
      || !Array.isArray(parsed.candidates)
    ) {
      throw new Error('Invalid read-only JSON application state structure.');
    }
    return parsed.candidates;
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
}

function isGlobalKillSwitchActive(env = process.env) {
  const raw = String(env?.THREADSCOUT_GLOBAL_KILL_SWITCH ?? '').trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'on';
}

function parseBoolEnv(raw) {
  const norm = String(raw ?? '').trim().toLowerCase();
  return norm === '1' || norm === 'true' || norm === 'on';
}

function safeDecodeUriSegment(rawSegment = '') {
  try {
    return decodeURIComponent(String(rawSegment ?? ''));
  } catch {
    return null;
  }
}

function resolveRequestOrigin(req, { trustProxy = false, publicOrigin = '' } = {}) {
  const explicitOrigin = String(publicOrigin ?? '').trim();
  if (explicitOrigin) {
    try {
      const parsedExplicit = new URL(explicitOrigin);
      if (
        (parsedExplicit.protocol === 'http:' || parsedExplicit.protocol === 'https:')
        && parsedExplicit.username === ''
        && parsedExplicit.password === ''
        && Boolean(normalizeHostname(parsedExplicit.host))
      ) {
        return parsedExplicit.origin;
      }
    } catch { /* fall through to validated request header */ }
  }

  const forwardedProto = trustProxy
    ? String(req.headers?.['x-forwarded-proto'] ?? '').split(',')[0].trim().toLowerCase()
    : '';
  const proto = req.socket?.encrypted || forwardedProto === 'https' ? 'https:' : 'http:';
  const rawHost = trustProxy && String(req.headers?.['x-forwarded-host'] ?? '').trim()
    ? String(req.headers['x-forwarded-host']).split(',')[0].trim()
    : String(req.headers?.host ?? '').trim();

  if (rawHost && normalizeHostname(rawHost)) {
    try {
      const parsed = new URL(`${proto}//${rawHost}`);
      if (
        parsed.username === ''
        && parsed.password === ''
        && parsed.pathname === '/'
        && parsed.search === ''
        && parsed.hash === ''
      ) {
        return parsed.origin;
      }
    } catch { /* fallback below */ }
  }
  return 'http://127.0.0.1:4173';
}

export function parseCliArgs(argv = []) {
  const parsed = {};
  for (const arg of argv) {
    if (arg.startsWith('--surface=')) parsed.surfaceMode = arg.slice('--surface='.length).trim();
    else if (arg.startsWith('--host=')) parsed.bindHost = arg.slice('--host='.length).trim();
    else if (arg.startsWith('--port=')) parsed.port = Number(arg.slice('--port='.length).trim());
  }
  return parsed;
}

export function createThreadScoutServer({
  repoRoot = defaultRepoRoot,
  dataDir = process.env.THREADSCOUT_DATA_DIR || path.resolve(repoRoot, '.threadscout-data'),
  stateFile = 'application-state.json',
  dbFile = 'threadscout.sqlite',
  storageMode = process.env.THREADSCOUT_STORAGE_MODE || 'sqlite',
  surfaceMode = process.env.THREADSCOUT_SURFACE_MODE || '',
  bindHost = process.env.THREADSCOUT_BIND_HOST || '127.0.0.1',
  operatorToken = process.env.THREADSCOUT_OPERATOR_TOKEN || '',
  operatorTokenPrevious = process.env.THREADSCOUT_OPERATOR_TOKEN_PREVIOUS || '',
  sessionSecret = process.env.THREADSCOUT_SESSION_SECRET || '',
  sessionSecretPrevious = process.env.THREADSCOUT_SESSION_SECRET_PREVIOUS || '',
  sessionTtlSeconds = process.env.THREADSCOUT_SESSION_TTL_SECONDS || undefined,
  rotationWindowSeconds = process.env.THREADSCOUT_SECRET_ROTATION_WINDOW_SECONDS ?? undefined,
  rotationExpiresAt = process.env.THREADSCOUT_SECRET_ROTATION_EXPIRES_AT || '',
  emergencyRevokePrevious = process.env.THREADSCOUT_EMERGENCY_REVOKE_PREVIOUS,
  trustProxy = parseBoolEnv(process.env.THREADSCOUT_TRUST_PROXY),
  publicShowcaseUrl = process.env.THREADSCOUT_PUBLIC_SHOWCASE_URL || process.env.THREADSCOUT_PUBLIC_ORIGIN || '',
  nodeEnv = process.env.NODE_ENV || 'development',
  clock,
  storeOptions = {},
  logger = null
} = {}) {
  const serverStartedAtMs = Date.now();
  const validatedPublicShowcaseBaseUrl = normalizeServerPublicShowcaseUrl(publicShowcaseUrl);
  const initialSecretCandidates = [operatorToken, operatorTokenPrevious, sessionSecret, sessionSecretPrevious]
    .map((v) => String(v ?? '').trim());
  const cumulativeRuntimeSecretValues = new Set(
    initialSecretCandidates.filter((v) => [...v].length >= MIN_OPERATOR_TOKEN_LENGTH)
  );
  const telemetry = logger ?? createStructuredLogger({
    secretValues: initialSecretCandidates.filter((v) => [...v].length >= 4),
    clock
  });
  const checkSafePayload = (payload) => assertPublicReadModelSafe(payload, {
    extraSecretValues: [...cumulativeRuntimeSecretValues],
    env: process.env
  });

  const auth = createOperatorAuthController({
    surfaceMode,
    bindHost,
    operatorToken,
    operatorTokenPrevious,
    sessionSecret,
    sessionSecretPrevious,
    sessionTtlSeconds,
    rotationWindowSeconds,
    rotationExpiresAt,
    emergencyRevokePrevious,
    trustProxy,
    nodeEnv,
    clock
  });
  const isPublicShowcaseOnly = auth.config.surfaceMode === SURFACE_MODES.PUBLIC_SHOWCASE;
  const isStoreReadOnlyOrDisabled =
    !auth.config.validSurfaceMode
    || isPublicShowcaseOnly
    || auth.config.authPosture === 'misconfigured_fail_closed';

  const usesLegacyFileLockOptions = 'lockTimeoutMs' in storeOptions || 'lockStaleMs' in storeOptions || 'lockRetryMs' in storeOptions;
  const useJsonStore = storageMode === 'json' || usesLegacyFileLockOptions || !isNodeSqliteAvailable();
  const legacyJsonPath = path.resolve(dataDir, stateFile);
  const store = !auth.config.validSurfaceMode
    ? null
    : useJsonStore
      ? (isStoreReadOnlyOrDisabled
          ? null
          : new SuppressionApplicationStore({
              filePath: legacyJsonPath,
              clock,
              ...storeOptions
            }))
      : new SqliteApplicationStore({
          dbPath: path.resolve(dataDir, dbFile),
          legacyJsonPath: isStoreReadOnlyOrDisabled ? null : legacyJsonPath,
          readOnlyMode: isStoreReadOnlyOrDisabled,
          clock
        });
  const orchestrator = (!isStoreReadOnlyOrDisabled && store)
    ? new ManualProductOrchestratorService({ store })
    : null;

  let initialized = null;
  const ensureInitialized = () => {
    if (!store) return Promise.resolve();
    if (!initialized) {
      initialized = store.initialize().catch((error) => {
        initialized = null;
        throw error;
      });
    }
    return initialized;
  };

  const checkStoreReadiness = async () => {
    if (!isStoreReadOnlyOrDisabled && store) {
      await ensureInitialized();
    }
    if (typeof store?.checkReadiness === 'function') {
      return store.checkReadiness();
    }
    if (store) {
      await store.readState();
      return { ok: true, detail: 'json_store_ready' };
    }
    // Read-only JSON fallback (`public_showcase` on JSON mode): zero disk writes; validates file schema if present
    await readCandidatesReadOnlyJson(legacyJsonPath);
    return { ok: true, detail: 'readonly_json_ready' };
  };

  const lookupShowcaseCard = async (rawCardNumber) => {
    const decoded = safeDecodeUriSegment(rawCardNumber);
    if (decoded === null || !decoded.trim()) {
      return { card: null, status: 'invalid_card_number' };
    }
    const now = (clock?.() ?? new Date()).toISOString();
    const result = typeof store?.readShowcase === 'function'
      ? await store.readShowcase({ cardNumber: decoded })
      : queryShowcaseFallback(
          store ? (await store.readState()).candidates : await readCandidatesReadOnlyJson(legacyJsonPath),
          { cardNumber: decoded, now }
        );
    if (result?.card) {
      const safe = checkSafePayload(result.card);
      if (!safe.ok) throw new Error(`Unsafe showcase card: ${safe.leaks.join(', ')}`);
    }
    return result;
  };

  const server = http.createServer(async (req, res) => {
    const reqStartMs = Date.now();
    const method = req.method ?? 'GET';
    const isRead = method === 'GET' || method === 'HEAD';
    const traceId = resolveTraceId(req.headers);
    res._threadscoutTraceId = traceId;
    res.setHeader('x-trace-id', traceId);
    let loggedErrorCode = null;
    res.on('finish', () => {
      const statusCode = res.statusCode || 200;
      telemetry.log({
        level: statusCode >= 500 ? 'error' : statusCode >= 400 ? 'warn' : 'info',
        event: 'http_request',
        trace_id: traceId,
        method,
        path: String(req.url ?? '/'),
        statusCode,
        durationMs: Math.max(0, Date.now() - reqStartMs),
        surfaceMode: auth.config.surfaceMode,
        ...(loggedErrorCode ? { errorCode: loggedErrorCode } : {})
      });
    });

    try {
      const rawUrl = req.url ?? '/';
      if (!rawUrl.startsWith('/')) {
        loggedErrorCode = 'bad_request';
        return json(res, 400, { error: 'bad_request', message: 'Origin-form request path required.' }, {}, method);
      }
      let requestUrl;
      try {
        requestUrl = new URL(rawUrl, 'http://localhost');
      } catch {
        loggedErrorCode = 'bad_request';
        return json(res, 400, { error: 'bad_request', message: 'Invalid request URL.' }, {}, method);
      }

      // Liveness probe (`/healthz`): event-loop responsiveness ONLY — zero DB, zero disk, zero external I/O (`REQ-12`),
      // while blocking cross-site browser XHR/DNS-rebinding port-probing against `local_dev`.
      if (requestUrl.pathname === '/healthz') {
        if (auth.config.validSurfaceMode) {
          const probeGuard = auth.validateOriginAndRebinding(req, { pathname: '/healthz', method });
          if (!probeGuard.ok) {
            loggedErrorCode = probeGuard.code;
            return json(res, probeGuard.statusCode, { error: probeGuard.code, message: probeGuard.message }, {}, method);
          }
        } else if (String(req.headers?.['sec-fetch-site'] ?? '').trim().toLowerCase() === 'cross-site') {
          loggedErrorCode = 'csrf_cross_site_blocked';
          return json(res, 403, { error: 'csrf_cross_site_blocked', message: 'Cross-site browser request blocked.' }, {}, method);
        }
        if (!isRead) {
          loggedErrorCode = 'method_not_allowed';
          return json(res, 405, {
            ok: false,
            probe: 'liveness',
            error: 'method_not_allowed',
            message: '/healthz accepts GET and HEAD only.'
          }, { allow: 'GET, HEAD' }, method);
        }
        return json(res, 200, {
          ok: true,
          probe: 'liveness',
          status: 'alive',
          uptimeMs: Math.max(0, Date.now() - serverStartedAtMs)
        }, {}, method);
      }

      if (!auth.config.validSurfaceMode) {
        loggedErrorCode = 'invalid_surface_mode';
        return json(res, 503, {
          ok: false,
          ...(requestUrl.pathname === '/readyz' ? { probe: 'readiness' } : {}),
          error: 'invalid_surface_mode',
          message: auth.config.misconfiguredReason
        }, {}, method);
      }

      const originGuard = auth.validateOriginAndRebinding(req, { pathname: requestUrl.pathname, method });
      if (!originGuard.ok) {
        loggedErrorCode = originGuard.code;
        if (requestUrl.pathname.startsWith('/api/') || requestUrl.pathname === '/readyz') {
          return json(res, originGuard.statusCode, { error: originGuard.code, message: originGuard.message }, {}, method);
        }
        res.writeHead(originGuard.statusCode, securityHeaders({ 'x-trace-id': traceId, 'content-type': 'text/plain; charset=utf-8' }));
        return res.end(method === 'HEAD' ? undefined : 'Forbidden');
      }

      // Readiness probe (`/readyz`) & backward-compatible `/api/health`: checks config + store queryability (`REQ-12`).
      if (requestUrl.pathname === '/readyz' || (isRead && requestUrl.pathname === '/api/health')) {
        if (!isRead) {
          loggedErrorCode = 'method_not_allowed';
          return json(res, 405, {
            ok: false,
            probe: 'readiness',
            error: 'method_not_allowed',
            message: '/readyz accepts GET and HEAD only.'
          }, { allow: 'GET, HEAD' }, method);
        }
        const isReadyzRoute = requestUrl.pathname === '/readyz';
        if (auth.config.authPosture === 'misconfigured_fail_closed') {
          loggedErrorCode = 'operator_auth_not_configured';
          return json(res, 503, {
            ok: false,
            ...(isReadyzRoute ? { probe: 'readiness' } : {}),
            error: 'operator_auth_not_configured',
            surfaceMode: auth.config.surfaceMode,
            authPosture: auth.config.authPosture
          }, {}, method);
        }
        try {
          await checkStoreReadiness();
        } catch (readinessError) {
          loggedErrorCode = 'store_not_ready';
          telemetry.error({
            event: 'readiness_check_failed',
            trace_id: traceId,
            errorCode: 'store_not_ready',
            error: readinessError
          });
          return json(res, 503, {
            ok: false,
            ...(isReadyzRoute ? { probe: 'readiness' } : {}),
            error: 'store_not_ready',
            surfaceMode: auth.config.surfaceMode
          }, {}, method);
        }
        if (isPublicShowcaseOnly) {
          return json(res, 200, {
            ok: true,
            ...(isReadyzRoute ? { probe: 'readiness' } : {}),
            surfaceMode: SURFACE_MODES.PUBLIC_SHOWCASE,
            operatorStudioAvailable: false,
            publicShowcase: 'closed_9_field_default_deny_projection',
            persistence: useJsonStore ? 'readonly_json_projection' : 'readonly_sqlite_wal_fts5',
            killSwitchActive: isGlobalKillSwitchActive(),
            externalPublishingEnabled: false
          }, {}, method);
        }
        return json(res, 200, {
          ok: true,
          ...(isReadyzRoute ? { probe: 'readiness' } : {}),
          surfaceMode: auth.config.surfaceMode,
          authPosture: auth.config.authPosture,
          authRequired: auth.config.authRequired,
          operatorStudioAvailable: true,
          fixedAgentCount: AGENT_REGISTRY.length,
          specialistCount: SPECIALIST_AGENTS.length,
          orchestratorOnlyDispatch: true,
          persistence: useJsonStore ? 'server_atomic_json_local_interprocess_locked' : 'server_sqlite_wal_acid_fts5',
          persistenceScope: useJsonStore ? 'single_host_local_filesystem' : 'single_host_sqlite_wal',
          duplicateGuardrail: 'deterministic_exact_plus_human_reviewed_possible_duplicate',
          ownerSuppression: 'deterministic_faceted_rules_unordered_any_match',
          publicShowcase: 'closed_9_field_default_deny_projection',
          killSwitchActive: isGlobalKillSwitchActive(),
          externalPublishingEnabled: false
        }, {}, method);
      }

      await ensureInitialized();

      if (isPublicShowcaseOnly && !isRead) {
        return json(res, 405, {
          error: 'method_not_allowed',
          message: 'public_showcase mode accepts GET and HEAD only.'
        }, { allow: 'GET, HEAD' }, method);
      }

      if (isPublicShowcaseOnly && requestUrl.pathname === '/') {
        res.writeHead(302, securityHeaders({ location: '/showcase' }));
        return res.end();
      }

      if (isRead && requestUrl.pathname === '/api/showcase') {
        const showOperatorLink = auth.isOperatorViewer(req);
        if (isGlobalKillSwitchActive()) {
          return json(res, 200, {
            ok: true,
            query: '',
            cards: [],
            killSwitchActive: true,
            operatorStudioAvailable: showOperatorLink
          }, {}, method);
        }
        const query = requestUrl.searchParams.get('q') ?? '';
        const now = (clock?.() ?? new Date()).toISOString();
        const payload = typeof store?.readShowcase === 'function'
          ? await store.readShowcase({ query })
          : queryShowcaseFallback(
              store ? (await store.readState()).candidates : await readCandidatesReadOnlyJson(legacyJsonPath),
              { query, now }
            );
        const safe = checkSafePayload(payload);
        if (!safe.ok) throw new Error(`Unsafe showcase payload: ${safe.leaks.join(', ')}`);
        return json(res, 200, {
          ok: true,
          ...payload,
          killSwitchActive: false,
          operatorStudioAvailable: showOperatorLink
        }, {}, method);
      }

      if (isRead && requestUrl.pathname === '/api/showcase-og.png') {
        if (isGlobalKillSwitchActive()) {
          return json(res, 503, { ok: false, status: 'kill_switch_active' }, {}, method);
        }
        const pngBuf = renderShowcaseOgPngBuffer(null);
        res.writeHead(200, securityHeaders({
          'content-type': 'image/png',
          'content-length': pngBuf.length
        }));
        return res.end(method === 'HEAD' ? undefined : pngBuf);
      }

      const showcaseVisualMatch = isRead
        ? requestUrl.pathname.match(/^\/api\/showcase\/([^/]+)\/(og\.png|card\.svg)$/)
        : null;
      if (showcaseVisualMatch) {
        if (isGlobalKillSwitchActive()) {
          return json(res, 503, { ok: false, status: 'kill_switch_active', card: null }, {}, method);
        }
        const [, rawSegment, assetKind] = showcaseVisualMatch;
        const result = await lookupShowcaseCard(rawSegment);
        if (!result.card) {
          return json(res, 404, { ok: false, status: result.status, card: null }, {}, method);
        }
        if (assetKind === 'og.png') {
          const pngBuf = renderShowcaseOgPngBuffer(result.card);
          res.writeHead(200, securityHeaders({
            'content-type': 'image/png',
            'content-length': pngBuf.length
          }));
          return res.end(method === 'HEAD' ? undefined : pngBuf);
        }
        const svgBody = Buffer.from(renderShowcaseCardSvg(result.card), 'utf8');
        res.writeHead(200, securityHeaders({
          'content-type': 'image/svg+xml; charset=utf-8',
          'content-length': svgBody.length,
          'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'"
        }));
        return res.end(method === 'HEAD' ? undefined : svgBody);
      }

      if (isRead && requestUrl.pathname.startsWith('/api/showcase/')) {
        const showOperatorLink = auth.isOperatorViewer(req);
        if (isGlobalKillSwitchActive()) {
          return json(res, 503, {
            ok: false,
            status: 'kill_switch_active',
            card: null,
            operatorStudioAvailable: showOperatorLink
          }, {}, method);
        }
        const rawSegment = requestUrl.pathname.slice('/api/showcase/'.length);
        if (rawSegment.includes('/')) {
          return json(res, 404, { ok: false, status: 'not_found', card: null, operatorStudioAvailable: showOperatorLink }, {}, method);
        }
        const result = await lookupShowcaseCard(rawSegment);
        if (!result.card) {
          return json(res, 404, {
            ok: false,
            status: result.status,
            card: null,
            operatorStudioAvailable: showOperatorLink
          }, {}, method);
        }
        const markdown = exportDeterministicMarkdownCard(result.card);
        return json(res, 200, {
          ok: true,
          status: 'ok',
          card: result.card,
          markdown,
          operatorStudioAvailable: showOperatorLink
        }, {}, method);
      }

      // Operator authentication endpoints (`disabled` in `public_showcase` mode)
      if (isRead && requestUrl.pathname === '/api/auth/session') {
        const status = auth.getSessionStatus(req);
        const extra = status.clearCookie ? { 'set-cookie': status.clearCookie } : {};
        return json(res, status.statusCode, status.payload, extra, method);
      }

      if (method === 'POST' && requestUrl.pathname === '/api/auth/login') {
        const body = await readJsonBody(req);
        const loginRes = auth.handleLogin(req, body);
        if (!loginRes.ok) {
          return json(res, loginRes.statusCode, { error: loginRes.code, message: loginRes.message });
        }
        const extra = loginRes.setCookie ? { 'set-cookie': loginRes.setCookie } : {};
        return json(res, 200, {
          ok: true,
          authenticated: true,
          authRequired: loginRes.authRequired,
          expiresAt: loginRes.expiresAt ?? null
        }, extra);
      }

      if (method === 'POST' && requestUrl.pathname === '/api/auth/logout') {
        const logoutRes = auth.handleLogout(req);
        if (!logoutRes.ok) {
          return json(res, logoutRes.statusCode, { error: logoutRes.code, message: logoutRes.message });
        }
        return json(res, 200, { ok: true, authenticated: false }, { 'set-cookie': logoutRes.setCookie });
      }

      if (isRead && requestUrl.pathname === '/api/preflight') {
        const authCheck = auth.authenticateRequest(req, { requireCsrfForCookieMutation: false });
        if (!authCheck.ok) {
          const extra = authCheck.clearCookie ? { 'set-cookie': authCheck.clearCookie } : {};
          return json(res, authCheck.statusCode, { error: authCheck.code, message: authCheck.message }, extra, method);
        }
        const rawReport = buildLiveActivationPreflightReport({
          environment: process.env,
          clock: clock ? () => clock() : undefined
        });
        const preflight = toPublicWebPreflightSummary(rawReport);
        const safe = checkSafePayload(preflight);
        if (!safe.ok) throw new Error(`Unsafe preflight payload: ${safe.leaks.join(', ')}`);
        return json(res, 200, { ok: true, preflight }, {}, method);
      }

      if (isRead && requestUrl.pathname === '/api/backup') {
        const authCheck = auth.authenticateRequest(req, { requireCsrfForCookieMutation: false });
        if (!authCheck.ok) {
          const extra = authCheck.clearCookie ? { 'set-cookie': authCheck.clearCookie } : {};
          return json(res, authCheck.statusCode, { error: authCheck.code, message: authCheck.message }, extra, method);
        }
        const now = (clock?.() ?? new Date()).toISOString();
        const rawState = await store.readState();
        const backup = createStateBackupEnvelope(rawState, {
          exportedAt: now,
          assertSafe: checkSafePayload
        });
        const dateTag = now.slice(0, 10);
        return json(res, 200, backup, {
          'content-disposition': `attachment; filename="threadscout-backup-${dateTag}.json"`
        }, method);
      }

      if (isRead && requestUrl.pathname === '/api/showcase-export.zip') {
        const authCheck = auth.authenticateRequest(req, { requireCsrfForCookieMutation: false });
        if (!authCheck.ok) {
          const extra = authCheck.clearCookie ? { 'set-cookie': authCheck.clearCookie } : {};
          return json(res, authCheck.statusCode, { error: authCheck.code, message: authCheck.message }, extra, method);
        }
        if (isGlobalKillSwitchActive()) {
          return json(res, 503, {
            error: 'global_kill_switch_active',
            message: 'External kill switch is active; static showcase export is halted.'
          }, {}, method);
        }
        const now = (clock?.() ?? new Date()).toISOString();
        const requestedOrigin = requestUrl.searchParams.get('origin')
          || String(process.env.THREADSCOUT_PUBLIC_ORIGIN || '').trim()
          || resolveRequestOrigin(req, { trustProxy: auth.config.trustProxy === true });
        const [rawState, baseShowcaseHtml, showcaseJsSource, cardVisualsJsSource] = await Promise.all([
          store.readState(),
          readFile(path.resolve(repoRoot, 'apps/web/showcase.html'), 'utf8'),
          readFile(path.resolve(repoRoot, 'apps/web/showcase.js'), 'utf8'),
          readFile(path.resolve(repoRoot, 'apps/web/card-visuals.js'), 'utf8')
        ]);
        const built = buildStaticShowcaseFiles(rawState, {
          publicBaseUrl: requestedOrigin,
          baseShowcaseHtml,
          showcaseJsSource,
          cardVisualsJsSource,
          now,
          killSwitchActive: false,
          applySuppressionFn: applySuppressionToState,
          assertSafe: checkSafePayload
        });
        if (!built.ok) {
          return json(res, built.code === 'global_kill_switch_active' ? 503 : 422, {
            error: built.code || 'invalid_public_origin',
            message: built.message
          }, {}, method);
        }
        const zipBuf = encodeDeterministicZipArchive(built.files, { mtimeIso: now });
        const dateTag = now.slice(0, 10);
        res.writeHead(200, securityHeaders({
          'content-type': 'application/zip',
          'content-length': zipBuf.length,
          'content-disposition': `attachment; filename="threadscout-showcase-${dateTag}.zip"`,
          'x-threadscout-showcase-cards': String(built.cardCount)
        }));
        return res.end(method === 'HEAD' ? undefined : zipBuf);
      }

      if (isRead && requestUrl.pathname === '/api/today') {
        const authCheck = auth.authenticateRequest(req, { requireCsrfForCookieMutation: false });
        if (!authCheck.ok) {
          const extra = authCheck.clearCookie ? { 'set-cookie': authCheck.clearCookie } : {};
          return json(res, authCheck.statusCode, { error: authCheck.code, message: authCheck.message }, extra, method);
        }
        const today = await store.readToday();
        const safe = checkSafePayload(today);
        if (!safe.ok) throw new Error(`Unsafe read model: ${safe.leaks.join(', ')}`);
        return json(res, 200, {
          ...today,
          publicShowcaseBaseUrl: validatedPublicShowcaseBaseUrl,
          authRequired: auth.config.authRequired,
          surfaceMode: auth.config.surfaceMode
        }, {}, method);
      }

      if (method === 'POST' && requestUrl.pathname === '/api/commands') {
        const authCheck = auth.authenticateRequest(req, { requireCsrfForCookieMutation: true });
        if (!authCheck.ok) {
          const extra = authCheck.clearCookie ? { 'set-cookie': authCheck.clearCookie } : {};
          return json(res, authCheck.statusCode, { error: authCheck.code, message: authCheck.message }, extra);
        }
        if (isGlobalKillSwitchActive()) {
          return json(res, 503, {
            error: 'global_kill_switch_active',
            message: 'External kill switch is active; command mutations are halted.'
          });
        }
        const body = await readJsonBody(req, MAX_AUTHENTICATED_COMMAND_BODY);
        const payloadSafety = checkSafePayload(body);
        if (!payloadSafety.ok) {
          throw new ApplicationCommandError('Request payload contains forbidden secret tokens.', {
            code: 'unsafe_secret_token_in_backup',
            statusCode: 422
          });
        }
        const response = await orchestrator.execute(body);
        const safe = checkSafePayload(response.today);
        if (!safe.ok) throw new Error(`Unsafe command response: ${safe.leaks.join(', ')}`);
        return json(res, 200, {
          ...response,
          today: {
            ...response.today,
            publicShowcaseBaseUrl: validatedPublicShowcaseBaseUrl,
            authRequired: auth.config.authRequired,
            surfaceMode: auth.config.surfaceMode
          }
        });
      }

      if (requestUrl.pathname.startsWith('/api/')) {
        return json(res, 404, { error: 'not_found', message: 'API route not found.' }, {}, method);
      }

      if (!isRead) {
        res.writeHead(405, securityHeaders({ 'content-type': 'text/plain; charset=utf-8', allow: 'GET, HEAD' }));
        return res.end('Method not allowed');
      }

      if (requestUrl.pathname === '/showcase' || requestUrl.pathname.startsWith('/showcase/')) {
        const showcaseHtmlPath = path.resolve(repoRoot, 'apps/web/showcase.html');
        const rawShowcaseHtml = await readFile(showcaseHtmlPath, 'utf8');
        const configuredPublicOrigin = String(process.env.THREADSCOUT_PUBLIC_ORIGIN || '').trim();
        const origin = resolveRequestOrigin(req, {
          trustProxy: auth.config.trustProxy === true,
          publicOrigin: configuredPublicOrigin
        });
        const killActive = isGlobalKillSwitchActive();
        const trimmedShowcasePath = requestUrl.pathname.length > '/showcase/'.length
          ? requestUrl.pathname.replace(/\/$/, '')
          : requestUrl.pathname;
        const detailTail = trimmedShowcasePath === '/showcase' || trimmedShowcasePath === '/showcase/'
          ? ''
          : trimmedShowcasePath.slice('/showcase/'.length);
        const isDetailRoute = detailTail.length > 0;
        let card = null;
        if (isDetailRoute && !killActive && !detailTail.includes('/')) {
          const found = await lookupShowcaseCard(detailTail);
          card = found.card ?? null;
        }
        const ogModel = buildShowcaseOpenGraphModel({
          card,
          isDetailRoute,
          origin,
          killSwitchActive: killActive
        });
        const injectedBuf = Buffer.from(injectShowcaseOpenGraphHtml(rawShowcaseHtml, ogModel), 'utf8');
        res.writeHead(200, securityHeaders({
          'content-type': 'text/html; charset=utf-8',
          'content-length': injectedBuf.length,
          ...(configuredPublicOrigin ? {} : { vary: 'Host' })
        }));
        return res.end(method === 'HEAD' ? undefined : injectedBuf);
      }

      // Awaited on purpose: returning the promise would let a rejection escape this
      // try/catch and become an unhandled rejection, which takes the process down.
      return await serveStatic(repoRoot, requestUrl, res, auth.config.surfaceMode, method);
    } catch (error) {
      if (error instanceof ApplicationCommandError) {
        loggedErrorCode = error.code;
        const today = (error.code === 'version_conflict' && store && !isStoreReadOnlyOrDisabled)
          ? await store.readToday()
          : undefined;
        return json(res, error.statusCode ?? 400, {
          error: error.code,
          message: error.message,
          details: error.details,
          orchestrationReceipt: error.orchestrationReceipt ?? null,
          ...(today ? { today } : {})
        }, {}, method);
      }
      const statusCode = error.statusCode ?? (error.code === 'ENOENT' ? 404 : 500);
      loggedErrorCode = statusCode === 404 ? 'not_found' : statusCode === 403 ? 'forbidden' : 'server_error';
      if (statusCode >= 500) {
        telemetry.error({
          event: 'unhandled_request_error',
          trace_id: traceId,
          method,
          path: String(req.url ?? '/'),
          statusCode,
          error
        });
      }
      if (req.url?.startsWith('/api/')) {
        return json(res, statusCode, { error: statusCode === 404 ? 'not_found' : 'server_error', message: statusCode === 404 ? 'Not found' : 'Server error' }, {}, method);
      }
      res.writeHead(statusCode, securityHeaders({ 'x-trace-id': traceId, 'content-type': 'text/plain; charset=utf-8' }));
      res.end(method === 'HEAD' ? undefined : (statusCode === 404 ? 'Not found' : statusCode === 403 ? 'Forbidden' : 'Server error'));
    }
  });

  server.rotateOperatorSecrets = (nextOptions = {}) => {
    const longSecrets = [
      nextOptions?.operatorToken,
      nextOptions?.operatorTokenPrevious,
      nextOptions?.sessionSecret,
      nextOptions?.sessionSecretPrevious
    ]
      .map((v) => String(v ?? '').trim())
      .filter((v) => [...v].length >= MIN_OPERATOR_TOKEN_LENGTH);
    telemetry.addSecretValues?.(longSecrets);
    const status = auth.rotateSecrets(nextOptions);
    for (const s of longSecrets) cumulativeRuntimeSecretValues.add(s);
    return status;
  };
  server.getOperatorRotationStatus = () => auth.getRotationStatus();
  server.getRecentStructuredLogs = () => telemetry.getRecentLogs();
  server.on('close', () => {
    store?.close?.();
  });
  return server;
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const cli = parseCliArgs(process.argv.slice(2));
  const port = Number(cli.port || process.env.PORT || 4173);
  const bindHost = cli.bindHost || process.env.THREADSCOUT_BIND_HOST || '127.0.0.1';
  const surfaceMode = cli.surfaceMode || process.env.THREADSCOUT_SURFACE_MODE || '';
  const server = createThreadScoutServer({ bindHost, surfaceMode });
  server.listen(port, bindHost, () => {
    console.log(`ThreadScout AI running at http://${bindHost}:${port} (surface=${surfaceMode || 'auto'})`);
    console.log('Server-authoritative state + operator auth/surface boundary + Orchestrator-only command dispatch enabled; external publishing disabled.');
  });
}
