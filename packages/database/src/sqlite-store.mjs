// Zero-dependency Node 24 `node:sqlite` ACID WAL + Hangul NFD Jamo FTS5 store (`packages/database`).
// Eliminates the flat-JSON 50-candidate truncation bug, fixes commandHistory fingerprint checks,
// enforces permanent `#NNN` card numbers, and serves `/api/showcase` via a dedicated readOnly handle.

let DatabaseSync = null;
try {
  ({ DatabaseSync } = await import('node:sqlite'));
} catch {
  DatabaseSync = null;
}

export function isNodeSqliteAvailable() {
  return typeof DatabaseSync === 'function';
}

import { randomUUID } from 'node:crypto';
import { access, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  APPLICATION_STATE_VERSION,
  ApplicationCommandError,
  VersionConflictError,
  createInitialApplicationState,
  toTodayReadModel
} from '../../../apps/web/application-state.mjs';
import { applySuppressionToState } from '../../../apps/web/candidate-suppression-store.mjs';
import { CandidateDedupeApplicationStore } from '../../../apps/web/candidate-dedupe-store.mjs';
import { SuppressionApplicationStore } from '../../../apps/web/candidate-suppression-store.mjs';
import { projectPublicShowcaseCard, formatCardNumber } from '../../core/src/public-showcase-projector.mjs';
import {
  buildUpdatedSafetyLedger,
  computeWorkingConsumedApprovalHashes,
  createEmptySafetyLedger
} from '../../core/src/state-backup-service.mjs';
import { AGENT_REGISTRY, SPECIALIST_AGENTS } from '../../orchestra/src/agent-registry.mjs';
import { sha256 } from '../../orchestra/src/versioning.mjs';

/**
 * Decompose Hangul into NFD Jamo with leading/trailing spaces so SQLite's built-in `trigram`
 * tokenizer indexes 2-syllable Korean queries (`물튐`, `방지`) and 2-char brands (`LG`, `3M`)
 * with zero C++ extensions (`measured` on Node 24 / SQLite 3.50.4).
 */
export function toSearchableNfdTrigramText(text = '') {
  return ` ${String(text ?? '').toLowerCase().normalize('NFD').replace(/\s+/g, ' ').trim()} `;
}

export const MICRO_KRW_PER_KRW = 1_000_000;
export const DEFAULT_MAX_COST_MICRO_KRW = 150 * MICRO_KRW_PER_KRW;
export const SQLITE_BUSY_TIMEOUT_MS = 5000;

const SCHEMA_SQL = `
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA busy_timeout = 5000;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS store_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS candidates (
    id TEXT PRIMARY KEY,
    card_number INTEGER UNIQUE,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK (revision >= 1),
    workflow_state TEXT NOT NULL,
    exact_match_status TEXT NOT NULL CHECK (exact_match_status IN ('exact', 'likely', 'substitute', 'unresolved')),
    locked_non_commercial INTEGER NOT NULL DEFAULT 0 CHECK (locked_non_commercial IN (0, 1)),
    lifecycle_epoch INTEGER NOT NULL DEFAULT 1 CHECK (lifecycle_epoch >= 1),
    record_json TEXT NOT NULL
  ) STRICT;

  CREATE INDEX IF NOT EXISTS idx_candidates_workflow_updated
    ON candidates(workflow_state, updated_at DESC);

  CREATE TABLE IF NOT EXISTS suppression_rules (
    id TEXT PRIMARY KEY,
    axis TEXT NOT NULL CHECK (axis IN ('product', 'brand', 'category', 'source')),
    normalized_value TEXT NOT NULL,
    display_value TEXT NOT NULL,
    reason TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT,
    rule_json TEXT NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS command_history (
    request_id TEXT PRIMARY KEY,
    fingerprint TEXT NOT NULL,
    command TEXT NOT NULL,
    candidate_id TEXT,
    response_candidate_id TEXT,
    result TEXT NOT NULL,
    entry_json TEXT NOT NULL,
    recorded_at TEXT NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS audit_events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    event_type TEXT NOT NULL,
    candidate_id TEXT,
    at TEXT NOT NULL,
    prev_hash TEXT NOT NULL,
    event_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS lifecycle_budgets (
    candidate_id TEXT NOT NULL,
    lifecycle_epoch INTEGER NOT NULL CHECK (lifecycle_epoch >= 1),
    currency_code TEXT NOT NULL DEFAULT 'KRW' CHECK (length(currency_code) = 3),
    invocations INTEGER NOT NULL DEFAULT 0 CHECK (invocations >= 0),
    input_tokens INTEGER NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
    output_tokens INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
    cost_micro_krw INTEGER NOT NULL DEFAULT 0 CHECK (cost_micro_krw >= 0),
    max_cost_micro_krw INTEGER NOT NULL DEFAULT 150000000 CHECK (max_cost_micro_krw > 0),
    updated_at TEXT NOT NULL,
    PRIMARY KEY (candidate_id, lifecycle_epoch)
  ) STRICT;

  CREATE TABLE IF NOT EXISTS public_showcase_cards (
    card_number INTEGER PRIMARY KEY CHECK (card_number >= 1),
    candidate_id TEXT NOT NULL UNIQUE REFERENCES candidates(id) ON DELETE CASCADE,
    card_code TEXT NOT NULL UNIQUE,
    canonical_product_name TEXT NOT NULL,
    match_badge TEXT NOT NULL CHECK (match_badge IN ('exact', 'alternative')),
    verified_pros_json TEXT NOT NULL,
    verified_limitation TEXT NOT NULL,
    disclosure_text TEXT,
    verified_destination_url TEXT,
    publishable_media_url TEXT,
    verified_at TEXT NOT NULL,
    expires_at TEXT,
    search_nfd TEXT NOT NULL,
    CHECK ((verified_destination_url IS NULL AND disclosure_text IS NULL) OR (verified_destination_url IS NOT NULL AND length(disclosure_text) > 0))
  ) STRICT;

  CREATE VIRTUAL TABLE IF NOT EXISTS public_showcase_cards_fts USING fts5(
    card_code,
    search_nfd,
    content='public_showcase_cards',
    content_rowid='card_number',
    tokenize='trigram'
  );

  CREATE TRIGGER IF NOT EXISTS trg_showcase_fts_ai AFTER INSERT ON public_showcase_cards BEGIN
    INSERT INTO public_showcase_cards_fts(rowid, card_code, search_nfd)
    VALUES (new.card_number, new.card_code, new.search_nfd);
  END;

  CREATE TRIGGER IF NOT EXISTS trg_showcase_fts_ad AFTER DELETE ON public_showcase_cards BEGIN
    INSERT INTO public_showcase_cards_fts(public_showcase_cards_fts, rowid, card_code, search_nfd)
    VALUES ('delete', old.card_number, old.card_code, old.search_nfd);
  END;

  CREATE TRIGGER IF NOT EXISTS trg_showcase_fts_au AFTER UPDATE ON public_showcase_cards BEGIN
    INSERT INTO public_showcase_cards_fts(public_showcase_cards_fts, rowid, card_code, search_nfd)
    VALUES ('delete', old.card_number, old.card_code, old.search_nfd);
    INSERT INTO public_showcase_cards_fts(rowid, card_code, search_nfd)
    VALUES (new.card_number, new.card_code, new.search_nfd);
  END;

  CREATE TRIGGER IF NOT EXISTS trg_lock_non_commercial_irreversible
  BEFORE UPDATE ON candidates
  WHEN old.locked_non_commercial = 1 AND new.locked_non_commercial = 0
  BEGIN
    SELECT RAISE(ABORT, 'BS-60 post-publish non-commercial lock is irreversible');
  END;

  CREATE TABLE IF NOT EXISTS schedules (
    schedule_id TEXT PRIMARY KEY,
    candidate_id TEXT NOT NULL,
    draft_id TEXT NOT NULL,
    approval_hash TEXT NOT NULL,
    status TEXT NOT NULL,
    desired_local_datetime TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    schedule_json TEXT NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS consumed_approval_hashes (
    approval_hash TEXT PRIMARY KEY,
    recorded_at TEXT NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS outcome_snapshots (
    snapshot_id TEXT PRIMARY KEY,
    candidate_id TEXT NOT NULL,
    recorded_at TEXT NOT NULL,
    quarantined INTEGER NOT NULL DEFAULT 0 CHECK (quarantined IN (0, 1)),
    snapshot_json TEXT NOT NULL
  ) STRICT;
`;

function nowIso(clock) {
  return (clock?.() ?? new Date()).toISOString();
}

function requestFingerprint(request) {
  return sha256({
    command: request.command,
    candidateId: request.candidateId ?? null,
    expectedRevision: request.expectedRevision ?? null,
    payload: request.payload ?? {}
  });
}

function toExactMicroKrw(rawKrw, fallbackMicro = 0) {
  const num = Number(rawKrw);
  if (!Number.isFinite(num) || num < 0) return fallbackMicro;
  return Math.round(num * MICRO_KRW_PER_KRW);
}

/**
 * Upgrade legacy `REAL`-typed `lifecycle_budgets` table (`cost_krw`, `max_cost_krw`) to exact integer
 * minor units (`cost_micro_krw INTEGER`, `max_cost_micro_krw INTEGER`, `currency_code TEXT`) inside
 * `BEGIN IMMEDIATE` with row-count & currency-sum reconciliation (`REQ-11`, `docs/pm/K03.md` §6).
 */
export function migrateLifecycleBudgetsUp(db) {
  const txStarted = !db.isTransaction;
  if (txStarted) db.exec('BEGIN IMMEDIATE');
  try {
    const cols = db.prepare('PRAGMA table_info(lifecycle_budgets)').all();
    if (!cols.length) {
      if (txStarted) db.exec('COMMIT');
      return { migrated: false, rowCount: 0, totalCostMicroKrw: 0 };
    }
    const colNames = new Set(cols.map((c) => c.name));
    if (colNames.has('cost_micro_krw') && colNames.has('max_cost_micro_krw') && colNames.has('currency_code') && !colNames.has('cost_krw')) {
      const summary = db.prepare('SELECT COUNT(*) AS cnt, COALESCE(SUM(cost_micro_krw), 0) AS totalMicro FROM lifecycle_budgets').get();
      if (txStarted) db.exec('COMMIT');
      return {
        migrated: false,
        rowCount: Number(summary?.cnt ?? 0),
        totalCostMicroKrw: Number(summary?.totalMicro ?? 0)
      };
    }

    const legacyRows = db.prepare(`
      SELECT candidate_id, lifecycle_epoch, invocations, input_tokens, output_tokens,
             ${colNames.has('cost_micro_krw') ? 'cost_micro_krw' : 'cost_krw'} AS raw_cost,
             ${colNames.has('max_cost_micro_krw') ? 'max_cost_micro_krw' : 'max_cost_krw'} AS raw_max_cost,
             updated_at
      FROM lifecycle_budgets
      ORDER BY candidate_id ASC, lifecycle_epoch ASC
    `).all();
    const isAlreadyMicro = colNames.has('cost_micro_krw');
    let expectedMicroSum = 0;
    const converted = legacyRows.map((row) => {
      const costMicro = isAlreadyMicro
        ? Math.max(0, Math.round(Number(row.raw_cost ?? 0)))
        : toExactMicroKrw(row.raw_cost, 0);
      const maxCostMicro = Math.max(
        1,
        colNames.has('max_cost_micro_krw')
          ? Math.round(Number(row.raw_max_cost ?? DEFAULT_MAX_COST_MICRO_KRW))
          : toExactMicroKrw(row.raw_max_cost, DEFAULT_MAX_COST_MICRO_KRW)
      );
      expectedMicroSum += costMicro;
      return {
        candidate_id: row.candidate_id,
        lifecycle_epoch: row.lifecycle_epoch,
        currency_code: 'KRW',
        invocations: row.invocations,
        input_tokens: row.input_tokens,
        output_tokens: row.output_tokens,
        cost_micro_krw: costMicro,
        max_cost_micro_krw: maxCostMicro,
        updated_at: row.updated_at
      };
    });

    db.exec(`
      DROP TABLE IF EXISTS lifecycle_budgets_v2;
      CREATE TABLE lifecycle_budgets_v2 (
        candidate_id TEXT NOT NULL,
        lifecycle_epoch INTEGER NOT NULL CHECK (lifecycle_epoch >= 1),
        currency_code TEXT NOT NULL DEFAULT 'KRW' CHECK (length(currency_code) = 3),
        invocations INTEGER NOT NULL DEFAULT 0 CHECK (invocations >= 0),
        input_tokens INTEGER NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
        output_tokens INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
        cost_micro_krw INTEGER NOT NULL DEFAULT 0 CHECK (cost_micro_krw >= 0),
        max_cost_micro_krw INTEGER NOT NULL DEFAULT 150000000 CHECK (max_cost_micro_krw > 0),
        updated_at TEXT NOT NULL,
        PRIMARY KEY (candidate_id, lifecycle_epoch)
      ) STRICT;
    `);
    const ins = db.prepare(`
      INSERT INTO lifecycle_budgets_v2(
        candidate_id, lifecycle_epoch, currency_code, invocations, input_tokens, output_tokens,
        cost_micro_krw, max_cost_micro_krw, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const r of converted) {
      ins.run(
        r.candidate_id,
        r.lifecycle_epoch,
        r.currency_code,
        r.invocations,
        r.input_tokens,
        r.output_tokens,
        r.cost_micro_krw,
        r.max_cost_micro_krw,
        r.updated_at
      );
    }
    const sourceCountRow = db.prepare('SELECT COUNT(*) AS cnt FROM lifecycle_budgets').get();
    const verify = db.prepare('SELECT COUNT(*) AS cnt, COALESCE(SUM(cost_micro_krw), 0) AS totalMicro FROM lifecycle_budgets_v2').get();
    const missingPkRow = db.prepare(`
      SELECT COUNT(*) AS missing
      FROM lifecycle_budgets src
      LEFT JOIN lifecycle_budgets_v2 dst
        ON dst.candidate_id = src.candidate_id AND dst.lifecycle_epoch = src.lifecycle_epoch
      WHERE dst.candidate_id IS NULL
    `).get();
    if (
      Number(verify?.cnt ?? -1) !== Number(sourceCountRow?.cnt ?? -2)
      || Number(verify?.cnt ?? -1) !== converted.length
      || Number(verify?.totalMicro ?? -1) !== expectedMicroSum
      || Number(missingPkRow?.missing ?? -1) !== 0
    ) {
      throw new Error('lifecycle_budgets up-migration reconciliation failed; rolling back.');
    }
    db.exec(`
      DROP TABLE lifecycle_budgets;
      ALTER TABLE lifecycle_budgets_v2 RENAME TO lifecycle_budgets;
    `);
    if (txStarted) db.exec('COMMIT');
    return {
      migrated: true,
      rowCount: converted.length,
      totalCostMicroKrw: expectedMicroSum
    };
  } catch (error) {
    if (txStarted) {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    }
    throw error;
  }
}

/**
 * Reverse migration (`down`) for `kind: migration_rollback` round-trip verification (`TC-09`).
 */
export function migrateLifecycleBudgetsDown(db) {
  const txStarted = !db.isTransaction;
  if (txStarted) db.exec('BEGIN IMMEDIATE');
  try {
    const cols = db.prepare('PRAGMA table_info(lifecycle_budgets)').all();
    if (!cols.length) {
      if (txStarted) db.exec('COMMIT');
      return { rolledBack: false, rowCount: 0 };
    }
    const colNames = new Set(cols.map((c) => c.name));
    if (!colNames.has('cost_micro_krw')) {
      const cntRow = db.prepare('SELECT COUNT(*) AS cnt FROM lifecycle_budgets').get();
      if (txStarted) db.exec('COMMIT');
      return { rolledBack: false, rowCount: Number(cntRow?.cnt ?? 0) };
    }

    const rows = db.prepare(`
      SELECT candidate_id, lifecycle_epoch, invocations, input_tokens, output_tokens,
             cost_micro_krw, max_cost_micro_krw, updated_at
      FROM lifecycle_budgets
      ORDER BY candidate_id ASC, lifecycle_epoch ASC
    `).all();

    db.exec(`
      DROP TABLE IF EXISTS lifecycle_budgets_legacy;
      CREATE TABLE lifecycle_budgets_legacy (
        candidate_id TEXT NOT NULL,
        lifecycle_epoch INTEGER NOT NULL CHECK (lifecycle_epoch >= 1),
        invocations INTEGER NOT NULL DEFAULT 0 CHECK (invocations >= 0),
        input_tokens INTEGER NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
        output_tokens INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
        cost_krw REAL NOT NULL DEFAULT 0 CHECK (cost_krw >= 0),
        max_cost_krw REAL NOT NULL DEFAULT 150 CHECK (max_cost_krw > 0),
        updated_at TEXT NOT NULL,
        PRIMARY KEY (candidate_id, lifecycle_epoch)
      ) STRICT;
    `);
    const ins = db.prepare(`
      INSERT INTO lifecycle_budgets_legacy(
        candidate_id, lifecycle_epoch, invocations, input_tokens, output_tokens, cost_krw, max_cost_krw, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const r of rows) {
      ins.run(
        r.candidate_id,
        r.lifecycle_epoch,
        r.invocations,
        r.input_tokens,
        r.output_tokens,
        Number(r.cost_micro_krw) / MICRO_KRW_PER_KRW,
        Number(r.max_cost_micro_krw) / MICRO_KRW_PER_KRW,
        r.updated_at
      );
    }
    const sourceCountRow = db.prepare('SELECT COUNT(*) AS cnt FROM lifecycle_budgets').get();
    const verify = db.prepare('SELECT COUNT(*) AS cnt FROM lifecycle_budgets_legacy').get();
    const missingPkRow = db.prepare(`
      SELECT COUNT(*) AS missing
      FROM lifecycle_budgets src
      LEFT JOIN lifecycle_budgets_legacy dst
        ON dst.candidate_id = src.candidate_id AND dst.lifecycle_epoch = src.lifecycle_epoch
      WHERE dst.candidate_id IS NULL
    `).get();
    if (
      Number(verify?.cnt ?? -1) !== Number(sourceCountRow?.cnt ?? -2)
      || Number(verify?.cnt ?? -1) !== rows.length
      || Number(missingPkRow?.missing ?? -1) !== 0
    ) {
      throw new Error('lifecycle_budgets down-migration row-count reconciliation failed; rolling back.');
    }
    db.exec(`
      DROP TABLE lifecycle_budgets;
      ALTER TABLE lifecycle_budgets_legacy RENAME TO lifecycle_budgets;
    `);
    if (txStarted) db.exec('COMMIT');
    return { rolledBack: true, rowCount: rows.length };
  } catch (error) {
    if (txStarted) {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    }
    throw error;
  }
}

/**
 * SQLite-backed store implementing the exact same store port as `SuppressionApplicationStore`,
 * while eliminating the 50-item candidate truncation cap, maintaining permanent `#NNN` card numbers,
 * and exposing fast read-only `/api/showcase` queries over FTS5.
 */
export class SqliteApplicationStore extends SuppressionApplicationStore {
  constructor({
    dbPath,
    legacyJsonPath = null,
    readOnlyMode = false,
    clock
  } = {}) {
    if (!dbPath) throw new Error('dbPath is required for SqliteApplicationStore.');
    // Pass a virtual path to super; persistence methods are overridden onto SQLite ACID transactions.
    super({ filePath: legacyJsonPath || `${dbPath}.shadow.json`, clock });
    this.dbPath = dbPath;
    this.legacyJsonPath = legacyJsonPath;
    this.readOnlyMode = Boolean(readOnlyMode);
    this.clock = clock;
    this.db = null;
    this.readOnlyShowcaseDb = null;
  }

  async #tryAttachReadOnlyHandle() {
    if (this.readOnlyShowcaseDb) return this.readOnlyShowcaseDb;
    if (this.dbPath === ':memory:') return null;
    try {
      await access(this.dbPath);
    } catch (error) {
      if (error?.code === 'ENOENT') return null;
      throw error;
    }
    const ro = new DatabaseSync(this.dbPath, { readOnly: true });
    try {
      ro.exec(`PRAGMA busy_timeout = ${SQLITE_BUSY_TIMEOUT_MS}; PRAGMA query_only = ON;`);
      ro.prepare('SELECT COUNT(*) AS cnt FROM sqlite_schema').get();
    } catch (error) {
      try { ro.close(); } catch { /* ignore */ }
      throw error;
    }
    this.readOnlyShowcaseDb = ro;
    return ro;
  }

  async withWriteLock(operation) {
    if (this.readOnlyMode) {
      throw new ApplicationCommandError('Store is mounted in readOnlyMode for public_showcase.', {
        code: 'read_only_surface',
        statusCode: 403
      });
    }
    // SQLite WAL + IMMEDIATE transactions serialize writes safely without spin-lock files.
    return operation();
  }

  async initialize() {
    if (!isNodeSqliteAvailable()) {
      throw new Error('Built-in node:sqlite is unavailable on this Node runtime; use storageMode="json".');
    }
    if (this.readOnlyMode) {
      await this.#tryAttachReadOnlyHandle();
      return { readOnlyMode: true };
    }
    if (this.db) return this.readState();
    if (this.dbPath !== ':memory:') {
      await mkdir(path.dirname(this.dbPath), { recursive: true });
    }
    let rwDb = null;
    let ro = null;
    try {
      rwDb = new DatabaseSync(this.dbPath);
      rwDb.exec(SCHEMA_SQL);
      migrateLifecycleBudgetsUp(rwDb);
      this.db = rwDb;

      const metaRow = this.db.prepare(`SELECT value FROM store_meta WHERE key = 'initialized'`).get();
      if (!metaRow) {
        let seedState = null;
        if (this.legacyJsonPath) {
          try {
            const raw = await readFile(this.legacyJsonPath, 'utf8');
            const parsed = JSON.parse(raw);
            if (parsed?.version === APPLICATION_STATE_VERSION) seedState = parsed;
          } catch {
            seedState = null;
          }
        }
        seedState ??= createInitialApplicationState({ clock: this.clock });
        await this.persist(seedState);
        this.db.prepare(`INSERT OR REPLACE INTO store_meta(key, value) VALUES ('initialized', '1')`).run();
      }

      if (this.dbPath !== ':memory:') {
        ro = new DatabaseSync(this.dbPath, { readOnly: true });
        ro.exec(`PRAGMA busy_timeout = ${SQLITE_BUSY_TIMEOUT_MS}; PRAGMA query_only = ON;`);
        this.readOnlyShowcaseDb = ro;
      }
      return await this.readState();
    } catch (error) {
      this.db = null;
      this.readOnlyShowcaseDb = null;
      try { ro?.close(); } catch { /* ignore */ }
      try { rwDb?.close(); } catch { /* ignore */ }
      throw error;
    }
  }

  async checkReadiness() {
    if (this.readOnlyMode) {
      const ro = await this.#tryAttachReadOnlyHandle();
      if (!ro) return { ok: true, detail: 'readonly_sqlite_empty' };
      ro.prepare('SELECT COUNT(*) AS cnt FROM sqlite_schema').get();
      return { ok: true, detail: 'readonly_sqlite_ready' };
    }
    if (!this.db) await this.initialize();
    this.db.prepare('SELECT 1 AS ok FROM store_meta LIMIT 1').get();
    return { ok: true, detail: 'rw_sqlite_ready' };
  }

  #nextCardNumber() {
    const row = this.db.prepare('SELECT COALESCE(MAX(card_number), 0) AS maxNum FROM candidates').get();
    const metaRow = this.db.prepare(`SELECT value FROM store_meta WHERE key = 'nextCardNumber'`).get();
    const next = Math.max(Number(row?.maxNum ?? 0), Number(metaRow?.value ?? 0)) + 1;
    this.db.prepare(`INSERT OR REPLACE INTO store_meta(key, value) VALUES ('nextCardNumber', ?)`).run(String(next));
    return next;
  }

  async readState() {
    if (!this.db) await this.initialize();
    const metaRows = this.db.prepare('SELECT key, value FROM store_meta').all();
    const meta = Object.fromEntries(metaRows.map((r) => [r.key, r.value]));

    const candidateRows = this.db.prepare('SELECT card_number, locked_non_commercial, lifecycle_epoch, record_json FROM candidates ORDER BY rowid ASC').all();
    const budgetRows = this.db.prepare('SELECT candidate_id, lifecycle_epoch, currency_code, invocations, input_tokens, output_tokens, cost_micro_krw, max_cost_micro_krw FROM lifecycle_budgets').all();
    const budgetByKey = new Map(budgetRows.map((b) => [`${b.candidate_id}::${b.lifecycle_epoch}`, b]));

    const candidates = candidateRows.map((row) => {
      const parsed = JSON.parse(row.record_json);
      if (row.card_number != null) parsed.cardNumber = row.card_number;
      parsed.lockedNonCommercialAfterPublish = row.locked_non_commercial === 1 || parsed.lockedNonCommercialAfterPublish === true;
      parsed.lifecycleEpoch = row.lifecycle_epoch ?? parsed.lifecycleEpoch ?? 1;
      const bRow = budgetByKey.get(`${parsed.id}::${parsed.lifecycleEpoch}`);
      if (bRow) {
        parsed.epochBudget = {
          ...(parsed.epochBudget ?? {}),
          lifecycleEpoch: parsed.lifecycleEpoch,
          currencyCode: bRow.currency_code || 'KRW',
          invocations: bRow.invocations,
          inputTokens: bRow.input_tokens,
          outputTokens: bRow.output_tokens,
          totalChars: bRow.input_tokens + bRow.output_tokens,
          costMicroKrw: bRow.cost_micro_krw,
          maxCostMicroKrw: bRow.max_cost_micro_krw,
          costKrw: bRow.cost_micro_krw / MICRO_KRW_PER_KRW,
          maxCostKrw: bRow.max_cost_micro_krw / MICRO_KRW_PER_KRW,
          maxInvocations: parsed.epochBudget?.maxInvocations ?? 16
        };
      }
      return parsed;
    });

    const ruleRows = this.db.prepare('SELECT rule_json FROM suppression_rules ORDER BY created_at ASC').all();
    const suppressionRules = ruleRows.map((row) => JSON.parse(row.rule_json));

    const cmdRows = this.db.prepare('SELECT request_id, fingerprint, command, candidate_id, response_candidate_id, result, entry_json, recorded_at FROM command_history ORDER BY rowid ASC').all();
    const commandHistory = {};
    const commandOrder = [];
    for (const row of cmdRows) {
      let parsedEntry = {};
      try { parsedEntry = JSON.parse(row.entry_json); } catch { parsedEntry = {}; }
      commandHistory[row.request_id] = {
        ...parsedEntry,
        fingerprint: row.fingerprint,
        command: row.command,
        candidateId: row.candidate_id,
        responseCandidateId: row.response_candidate_id ?? parsedEntry.responseCandidateId ?? row.candidate_id ?? null,
        result: row.result,
        recordedAt: row.recorded_at
      };
      commandOrder.push(row.request_id);
    }

    const auditRows = this.db.prepare('SELECT seq, payload_json FROM audit_events ORDER BY seq DESC LIMIT 200').all().reverse();
    const audit = auditRows.map((row) => {
      const ev = JSON.parse(row.payload_json);
      Object.defineProperty(ev, '_persistedSeq', { value: row.seq, enumerable: false, configurable: true });
      return ev;
    });

    const schedules = this.db.prepare('SELECT schedule_json FROM schedules ORDER BY updated_at DESC').all().map((row) => JSON.parse(row.schedule_json));
    const consumedApprovalHashes = this.db.prepare('SELECT approval_hash FROM consumed_approval_hashes').all().map((row) => row.approval_hash);
    const outcomeSnapshots = this.db.prepare('SELECT snapshot_json FROM outcome_snapshots ORDER BY recorded_at DESC').all().map((row) => JSON.parse(row.snapshot_json));

    let parsedSafetyLedger = createEmptySafetyLedger();
    if (meta.safetyLedger) {
      try { parsedSafetyLedger = JSON.parse(meta.safetyLedger); } catch { parsedSafetyLedger = createEmptySafetyLedger(); }
    }
    for (const bRow of budgetRows) {
      const bKey = `${bRow.candidate_id}::${bRow.lifecycle_epoch}`;
      const prevB = parsedSafetyLedger.lifecycleBudgets?.[bKey];
      parsedSafetyLedger.lifecycleBudgets ??= {};
      const prevMicro = Number.isInteger(prevB?.costMicroKrw)
        ? prevB.costMicroKrw
        : toExactMicroKrw(prevB?.costKrw ?? 0, 0);
      const prevMaxMicro = Number.isInteger(prevB?.maxCostMicroKrw) && prevB.maxCostMicroKrw > 0
        ? prevB.maxCostMicroKrw
        : toExactMicroKrw(prevB?.maxCostKrw ?? 150, DEFAULT_MAX_COST_MICRO_KRW);
      const mergedMicro = Math.max(prevMicro, bRow.cost_micro_krw);
      const mergedMaxMicro = Math.min(prevMaxMicro, bRow.max_cost_micro_krw || DEFAULT_MAX_COST_MICRO_KRW);
      parsedSafetyLedger.lifecycleBudgets[bKey] = {
        currencyCode: bRow.currency_code || 'KRW',
        invocations: Math.max(prevB?.invocations ?? 0, bRow.invocations),
        totalChars: Math.max(prevB?.totalChars ?? 0, bRow.input_tokens + bRow.output_tokens),
        costMicroKrw: mergedMicro,
        maxCostMicroKrw: mergedMaxMicro,
        costKrw: mergedMicro / MICRO_KRW_PER_KRW,
        maxInvocations: Math.min(prevB?.maxInvocations ?? 16, 16),
        maxCostKrw: mergedMaxMicro / MICRO_KRW_PER_KRW
      };
      parsedSafetyLedger.maxEpochByCandidate ??= {};
      parsedSafetyLedger.maxEpochByCandidate[bRow.candidate_id] = Math.max(
        parsedSafetyLedger.maxEpochByCandidate[bRow.candidate_id] ?? 1,
        bRow.lifecycle_epoch
      );
    }

    const maxCandidateCard = candidates.reduce((acc, c) => Math.max(acc, Number(c.cardNumber ?? 0)), 0);
    const nextCardNumber = Math.max(
      Number(meta.nextCardNumber ?? 0),
      Number(parsedSafetyLedger.monotonicNextCardNumber ?? 0) || 0,
      maxCandidateCard
    );

    const state = {
      version: APPLICATION_STATE_VERSION,
      updatedAt: meta.updatedAt || nowIso(this.clock),
      fixedAgentCount: AGENT_REGISTRY.length,
      specialistCount: SPECIALIST_AGENTS.length,
      externalPublishingEnabled: false,
      nextCardNumber,
      candidates,
      schedules,
      consumedApprovalHashes,
      outcomeSnapshots,
      suppressionRules,
      safetyLedger: parsedSafetyLedger,
      commandHistory,
      commandOrder,
      audit
    };
    state.safetyLedger = buildUpdatedSafetyLedger(parsedSafetyLedger, state);
    state.nextCardNumber = state.safetyLedger.monotonicNextCardNumber;
    state.consumedApprovalHashes = computeWorkingConsumedApprovalHashes(state, state.safetyLedger, {
      includeCurrentWorkingSet: true
    });

    return applySuppressionToState(state, { at: nowIso(this.clock) });
  }

  async persist(state) {
    if (this.readOnlyMode) {
      throw new ApplicationCommandError('Store is mounted in readOnlyMode for public_showcase.', {
        code: 'read_only_surface',
        statusCode: 403
      });
    }
    if (!this.db) await this.initialize();
    const now = nowIso(this.clock);
    const existingRows = this.db.prepare('SELECT id, card_number, locked_non_commercial, lifecycle_epoch FROM candidates').all();
    const existingById = new Map(existingRows.map((r) => [r.id, r]));
    const isDemoReset =
      state.commandOrder?.length === 1
      && state.commandHistory?.[state.commandOrder[0]]?.command === 'reset_demo';

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare(`INSERT OR REPLACE INTO store_meta(key, value) VALUES ('updatedAt', ?)`).run(state.updatedAt || now);
      const prevLedgerRow = this.db.prepare(`SELECT value FROM store_meta WHERE key = 'safetyLedger'`).get();
      let priorDbLedger = createEmptySafetyLedger();
      if (prevLedgerRow?.value) {
        try { priorDbLedger = JSON.parse(prevLedgerRow.value); } catch { priorDbLedger = createEmptySafetyLedger(); }
      }
      const mergedSafetyLedger = buildUpdatedSafetyLedger(priorDbLedger, state, {
        resetPrePublicationCardCounter: isDemoReset
      });
      state.safetyLedger = mergedSafetyLedger;
      state.nextCardNumber = mergedSafetyLedger.monotonicNextCardNumber;
      state.consumedApprovalHashes = computeWorkingConsumedApprovalHashes(state, mergedSafetyLedger, {
        includeCurrentWorkingSet: !isDemoReset
      });
      this.db.prepare(`INSERT OR REPLACE INTO store_meta(key, value) VALUES ('safetyLedger', ?)`).run(JSON.stringify(mergedSafetyLedger));

      if (isDemoReset) {
        this.db.prepare('DELETE FROM public_showcase_cards').run();
        this.db.prepare('DELETE FROM candidates').run();
        this.db.prepare('DELETE FROM suppression_rules').run();
        this.db.prepare('DELETE FROM schedules').run();
        this.db.prepare('DELETE FROM consumed_approval_hashes').run();
        this.db.prepare('DELETE FROM outcome_snapshots').run();
        this.db.prepare('DELETE FROM command_history').run();
        // Intentionally preserve `lifecycle_budgets` across `reset_demo` (`AT-48` anti-laundering)
        this.db.prepare(`INSERT OR REPLACE INTO store_meta(key, value) VALUES ('nextCardNumber', ?)`).run(String(mergedSafetyLedger.monotonicNextCardNumber));
        existingById.clear();
      } else {
        const curMeta = this.db.prepare(`SELECT value FROM store_meta WHERE key = 'nextCardNumber'`).get();
        const monotonic = Math.max(Number(curMeta?.value ?? 0), mergedSafetyLedger.monotonicNextCardNumber);
        this.db.prepare(`INSERT OR REPLACE INTO store_meta(key, value) VALUES ('nextCardNumber', ?)`).run(String(monotonic));
      }

      const incomingIds = new Set(state.candidates.map((c) => c.id));
      // Rebuild `public_showcase_cards`, delete removed non-locked candidates, and clear unlocked `card_number`s BEFORE upserting
      // so swapped/nullified unlocked `cardNumber`s never hit `UNIQUE(card_number)` and match `json` mode identically (`BLOCKER-R2-2`).
      if (!isDemoReset) {
        this.db.prepare('DELETE FROM public_showcase_cards').run();
        for (const old of existingRows) {
          if (!incomingIds.has(old.id) && old.locked_non_commercial !== 1) {
            this.db.prepare('DELETE FROM candidates WHERE id = ?').run(old.id);
            existingById.delete(old.id);
          }
        }
        this.db.prepare('UPDATE candidates SET card_number = NULL WHERE locked_non_commercial = 0').run();
      }

      const upsertCandidate = this.db.prepare(`
        INSERT INTO candidates(id, card_number, created_at, updated_at, revision, workflow_state, exact_match_status, locked_non_commercial, lifecycle_epoch, record_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          card_number = CASE
            WHEN candidates.locked_non_commercial = 1 THEN COALESCE(candidates.card_number, excluded.card_number)
            ELSE excluded.card_number
          END,
          updated_at = excluded.updated_at,
          revision = excluded.revision,
          workflow_state = excluded.workflow_state,
          exact_match_status = excluded.exact_match_status,
          locked_non_commercial = MAX(candidates.locked_non_commercial, excluded.locked_non_commercial),
          lifecycle_epoch = excluded.lifecycle_epoch,
          record_json = excluded.record_json
      `);

      const upsertBudget = this.db.prepare(`
        INSERT INTO lifecycle_budgets(candidate_id, lifecycle_epoch, currency_code, invocations, input_tokens, output_tokens, cost_micro_krw, max_cost_micro_krw, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(candidate_id, lifecycle_epoch) DO UPDATE SET
          currency_code = excluded.currency_code,
          invocations = MAX(lifecycle_budgets.invocations, excluded.invocations),
          input_tokens = MAX(lifecycle_budgets.input_tokens, excluded.input_tokens),
          output_tokens = MAX(lifecycle_budgets.output_tokens, excluded.output_tokens),
          cost_micro_krw = MAX(lifecycle_budgets.cost_micro_krw, excluded.cost_micro_krw),
          max_cost_micro_krw = MIN(lifecycle_budgets.max_cost_micro_krw, excluded.max_cost_micro_krw),
          updated_at = excluded.updated_at
      `);

      for (const candidate of state.candidates) {
        const prior = existingById.get(candidate.id);
        const priorLocked = prior?.locked_non_commercial === 1;
        let cardNumber = priorLocked
          ? (prior.card_number ?? candidate.cardNumber ?? null)
          : (candidate.cardNumber ?? null);
        if (cardNumber == null && candidate.workflowState === 'approved' && ['exact', 'substitute'].includes(candidate.exactMatchStatus)) {
          cardNumber = this.#nextCardNumber();
        }
        candidate.cardNumber = cardNumber;
        const lockedInt = (prior?.locked_non_commercial === 1 || candidate.lockedNonCommercialAfterPublish === true) ? 1 : 0;
        candidate.lockedNonCommercialAfterPublish = lockedInt === 1;
        const epoch = candidate.lifecycleEpoch ?? prior?.lifecycle_epoch ?? 1;
        candidate.lifecycleEpoch = epoch;

        upsertCandidate.run(
          candidate.id,
          cardNumber,
          candidate.createdAt || now,
          candidate.updatedAt || now,
          candidate.revision ?? 1,
          candidate.workflowState || 'verification_needed',
          candidate.exactMatchStatus || 'unresolved',
          lockedInt,
          epoch,
          JSON.stringify(candidate)
        );

        const eb = candidate.epochBudget ?? {};
        const costMicro = Number.isInteger(eb.costMicroKrw) && eb.costMicroKrw >= 0
          ? eb.costMicroKrw
          : toExactMicroKrw(eb.costKrw ?? 0, 0);
        const maxCostMicro = Math.max(
          1,
          Number.isInteger(eb.maxCostMicroKrw) && eb.maxCostMicroKrw > 0
            ? eb.maxCostMicroKrw
            : toExactMicroKrw(eb.maxCostKrw ?? 150, DEFAULT_MAX_COST_MICRO_KRW)
        );
        const totalChars = Math.max(0, Math.round(Number(eb.totalChars ?? 0)));
        const outTokens = Number.isInteger(eb.outputTokens) && eb.outputTokens >= 0
          ? Math.min(eb.outputTokens, totalChars)
          : 0;
        const inTokens = Math.max(0, totalChars - outTokens);
        upsertBudget.run(
          candidate.id,
          epoch,
          'KRW',
          Math.max(0, Math.round(Number(eb.invocations ?? 0))),
          inTokens,
          outTokens,
          costMicro,
          maxCostMicro,
          candidate.updatedAt || now
        );
      }

      // Sync schedules, consumed single-use approval hashes, and outcome snapshots
      this.db.exec('DELETE FROM schedules');
      const insertSchedule = this.db.prepare(`
        INSERT INTO schedules(schedule_id, candidate_id, draft_id, approval_hash, status, desired_local_datetime, updated_at, schedule_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const sched of state.schedules ?? []) {
        insertSchedule.run(
          sched.scheduleId,
          sched.candidateId,
          sched.draftId,
          sched.approvalHash,
          sched.status,
          sched.desiredLocalDatetime || now,
          sched.updatedAt || now,
          JSON.stringify(sched)
        );
      }

      this.db.exec('DELETE FROM consumed_approval_hashes');
      const insertConsumed = this.db.prepare(`
        INSERT OR REPLACE INTO consumed_approval_hashes(approval_hash, recorded_at)
        VALUES (?, ?)
      `);
      for (const hash of state.consumedApprovalHashes ?? []) {
        if (hash) insertConsumed.run(String(hash), now);
      }

      this.db.exec('DELETE FROM outcome_snapshots');
      const insertSnapshot = this.db.prepare(`
        INSERT INTO outcome_snapshots(snapshot_id, candidate_id, recorded_at, quarantined, snapshot_json)
        VALUES (?, ?, ?, ?, ?)
      `);
      for (const snap of state.outcomeSnapshots ?? []) {
        insertSnapshot.run(
          snap.snapshotId,
          snap.candidateId,
          snap.recordedAt || now,
          snap.quarantined ? 1 : 0,
          JSON.stringify(snap)
        );
      }

      // Sync suppression rules
      this.db.exec('DELETE FROM suppression_rules');
      const insertRule = this.db.prepare(`
        INSERT INTO suppression_rules(id, axis, normalized_value, display_value, reason, created_at, expires_at, rule_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const rule of state.suppressionRules ?? []) {
        insertRule.run(
          rule.id,
          rule.axis,
          rule.value,
          rule.displayValue || rule.value,
          rule.reason,
          rule.createdAt || now,
          rule.expiresAt ?? null,
          JSON.stringify(rule)
        );
      }

      // Sync command history (preserving non-null fingerprints, responseCandidateId, and duplicateAssessment)
      const upsertCmd = this.db.prepare(`
        INSERT OR REPLACE INTO command_history(request_id, fingerprint, command, candidate_id, response_candidate_id, result, entry_json, recorded_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const [reqId, entry] of Object.entries(state.commandHistory ?? {})) {
        upsertCmd.run(
          reqId,
          entry.fingerprint || sha256({ requestId: reqId, command: entry.command, candidateId: entry.candidateId }),
          entry.command,
          entry.candidateId ?? null,
          entry.responseCandidateId ?? entry.candidateId ?? null,
          entry.result ?? 'ok',
          JSON.stringify(entry),
          entry.recordedAt || now
        );
      }

      // Append every unpersisted audit event onto the monotonic hash-chained ledger (never freezes at 200)
      const unpersistedAudit = (state.audit ?? []).filter((ev) => !Number.isInteger(ev?._persistedSeq));
      if (unpersistedAudit.length > 0) {
        const lastRow = this.db.prepare('SELECT event_hash FROM audit_events ORDER BY seq DESC LIMIT 1').get();
        let prevHash = lastRow?.event_hash ?? 'GENESIS';
        const insertAudit = this.db.prepare(`
          INSERT INTO audit_events(event_type, candidate_id, at, prev_hash, event_hash, payload_json)
          VALUES (?, ?, ?, ?, ?, ?)
        `);
        for (const ev of unpersistedAudit) {
          const payloadJson = JSON.stringify(ev);
          const eventHash = sha256({ prevHash, payloadJson });
          const info = insertAudit.run(ev.event || 'event', ev.candidateId ?? null, ev.at || now, prevHash, eventHash, payloadJson);
          Object.defineProperty(ev, '_persistedSeq', { value: Number(info.lastInsertRowid), enumerable: false, configurable: true });
          prevHash = eventHash;
        }
      }

      // Refresh materialized `public_showcase_cards` + NFD Hangul FTS5 index
      const allCandidateRows = this.db.prepare('SELECT id, card_number, locked_non_commercial, record_json FROM candidates').all();
      const upsertShowcase = this.db.prepare(`
        INSERT INTO public_showcase_cards(
          card_number, candidate_id, card_code, canonical_product_name, match_badge,
          verified_pros_json, verified_limitation, disclosure_text, verified_destination_url,
          publishable_media_url, verified_at, expires_at, search_nfd
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(card_number) DO UPDATE SET
          candidate_id = excluded.candidate_id,
          card_code = excluded.card_code,
          canonical_product_name = excluded.canonical_product_name,
          match_badge = excluded.match_badge,
          verified_pros_json = excluded.verified_pros_json,
          verified_limitation = excluded.verified_limitation,
          disclosure_text = excluded.disclosure_text,
          verified_destination_url = excluded.verified_destination_url,
          publishable_media_url = excluded.publishable_media_url,
          verified_at = excluded.verified_at,
          expires_at = excluded.expires_at,
          search_nfd = excluded.search_nfd
      `);

      const rules = state.suppressionRules ?? [];
      const stamped = { candidates: allCandidateRows.map((r) => JSON.parse(r.record_json)), suppressionRules: rules };
      applySuppressionToState(stamped, { at: now });

      for (const candidate of stamped.candidates) {
        if (candidate.cardNumber == null) continue;
        const projected = projectPublicShowcaseCard(candidate, { now });
        if (!projected.projected) {
          this.db.prepare('DELETE FROM public_showcase_cards WHERE card_number = ?').run(candidate.cardNumber);
          continue;
        }
        const c = projected.card;
        const isIssueLinked = Boolean(
          candidate.issueLinked
          || (candidate.issueSourceGrade && candidate.issueSourceGrade !== 'none')
          || (candidate.productRelationGrade && candidate.productRelationGrade !== 'none')
        );
        const ttlMs = isIssueLinked ? 12 * 3600 * 1000 : 7 * 24 * 3600 * 1000;
        const expiresAt = new Date(Date.parse(c.verifiedAt) + ttlMs).toISOString();
        const searchBlob = toSearchableNfdTrigramText([
          c.cardNumber,
          String(candidate.cardNumber),
          c.canonicalProductName,
          ...c.verifiedPros,
          c.verifiedLimitation
        ].join(' '));

        upsertShowcase.run(
          candidate.cardNumber,
          candidate.id,
          c.cardNumber,
          c.canonicalProductName,
          c.matchBadge,
          JSON.stringify(c.verifiedPros),
          c.verifiedLimitation,
          c.disclosureText,
          c.verifiedDestinationUrl,
          c.publishableMediaUrl,
          c.verifiedAt,
          expiresAt,
          searchBlob
        );
      }

      this.db.exec('COMMIT');
    } catch (error) {
      try { this.db.exec('ROLLBACK'); } catch { /* ignore */ }
      throw error;
    }

    // Write post-commit JSON audit/rollback mirror (without 50-item truncation) when a file path is configured.
    if (this.legacyJsonPath && this.dbPath !== ':memory:') {
      await this.#writeJsonMirror();
    }
  }

  async #writeJsonMirror() {
    const candidateRows = this.db.prepare('SELECT card_number, locked_non_commercial, lifecycle_epoch, record_json FROM candidates ORDER BY rowid ASC').all();
    const budgetRows = this.db.prepare('SELECT candidate_id, lifecycle_epoch, currency_code, invocations, input_tokens, output_tokens, cost_micro_krw, max_cost_micro_krw FROM lifecycle_budgets').all();
    const budgetByKey = new Map(budgetRows.map((b) => [`${b.candidate_id}::${b.lifecycle_epoch}`, b]));

    const candidates = candidateRows.map((row) => {
      const parsed = JSON.parse(row.record_json);
      if (row.card_number != null) parsed.cardNumber = row.card_number;
      parsed.lockedNonCommercialAfterPublish = row.locked_non_commercial === 1 || parsed.lockedNonCommercialAfterPublish === true;
      parsed.lifecycleEpoch = row.lifecycle_epoch ?? parsed.lifecycleEpoch ?? 1;
      const bRow = budgetByKey.get(`${parsed.id}::${parsed.lifecycleEpoch}`);
      if (bRow) {
        parsed.epochBudget = {
          ...(parsed.epochBudget ?? {}),
          lifecycleEpoch: parsed.lifecycleEpoch,
          currencyCode: bRow.currency_code || 'KRW',
          invocations: bRow.invocations,
          inputTokens: bRow.input_tokens,
          outputTokens: bRow.output_tokens,
          totalChars: bRow.input_tokens + bRow.output_tokens,
          costMicroKrw: bRow.cost_micro_krw,
          maxCostMicroKrw: bRow.max_cost_micro_krw,
          costKrw: bRow.cost_micro_krw / MICRO_KRW_PER_KRW,
          maxCostKrw: bRow.max_cost_micro_krw / MICRO_KRW_PER_KRW,
          maxInvocations: parsed.epochBudget?.maxInvocations ?? 16
        };
      }
      return parsed;
    });
    const suppressionRules = this.db.prepare('SELECT rule_json FROM suppression_rules ORDER BY created_at ASC').all().map((r) => JSON.parse(r.rule_json));
    const schedules = this.db.prepare('SELECT schedule_json FROM schedules ORDER BY updated_at DESC').all().map((r) => JSON.parse(r.schedule_json));
    const consumedApprovalHashes = this.db.prepare('SELECT approval_hash FROM consumed_approval_hashes').all().map((r) => r.approval_hash);
    const outcomeSnapshots = this.db.prepare('SELECT snapshot_json FROM outcome_snapshots ORDER BY recorded_at DESC').all().map((r) => JSON.parse(r.snapshot_json));
    const cmdRows = this.db.prepare('SELECT request_id, fingerprint, command, candidate_id, response_candidate_id, result, entry_json, recorded_at FROM command_history ORDER BY rowid ASC').all();
    const commandHistory = {};
    const commandOrder = [];
    for (const row of cmdRows) {
      let parsedEntry = {};
      try { parsedEntry = JSON.parse(row.entry_json); } catch { parsedEntry = {}; }
      commandHistory[row.request_id] = {
        ...parsedEntry,
        fingerprint: row.fingerprint,
        command: row.command,
        candidateId: row.candidate_id,
        responseCandidateId: row.response_candidate_id ?? parsedEntry.responseCandidateId ?? row.candidate_id ?? null,
        result: row.result,
        recordedAt: row.recorded_at
      };
      commandOrder.push(row.request_id);
    }
    const audit = this.db.prepare('SELECT payload_json FROM audit_events ORDER BY seq DESC LIMIT 200').all().reverse().map((r) => JSON.parse(r.payload_json));
    const updatedRow = this.db.prepare(`SELECT value FROM store_meta WHERE key = 'updatedAt'`).get();
    const nextCardRow = this.db.prepare(`SELECT value FROM store_meta WHERE key = 'nextCardNumber'`).get();
    const ledgerRow = this.db.prepare(`SELECT value FROM store_meta WHERE key = 'safetyLedger'`).get();
    let safetyLedger = createEmptySafetyLedger();
    if (ledgerRow?.value) {
      try { safetyLedger = JSON.parse(ledgerRow.value); } catch { safetyLedger = createEmptySafetyLedger(); }
    }
    const mirror = {
      version: APPLICATION_STATE_VERSION,
      externalPublishingEnabled: false,
      fixedAgentCount: AGENT_REGISTRY.length,
      specialistCount: SPECIALIST_AGENTS.length,
      nextCardNumber: Math.max(
        Number(nextCardRow?.value ?? 0),
        Number(safetyLedger.monotonicNextCardNumber ?? 0) || 0,
        ...candidates.map((c) => Number(c.cardNumber ?? 0))
      ),
      candidates,
      schedules,
      consumedApprovalHashes,
      outcomeSnapshots,
      suppressionRules,
      safetyLedger,
      commandHistory,
      commandOrder,
      audit,
      updatedAt: updatedRow?.value ?? nowIso(this.clock)
    };
    await mkdir(path.dirname(this.legacyJsonPath), { recursive: true });
    const tempPath = `${this.legacyJsonPath}.${process.pid}.${randomUUID()}.tmp`;
    await writeFile(tempPath, `${JSON.stringify(mirror, null, 2)}\n`, 'utf8');
    await rename(tempPath, this.legacyJsonPath);
  }

  async readToday() {
    const today = await super.readToday();
    const showcase = await this.readShowcase();
    return {
      ...today,
      showcaseCount: showcase.cards.length,
      capability: {
        ...today.capability,
        persistence: 'server_sqlite_wal_acid_fts5',
        persistenceScope: 'single_host_sqlite_wal',
        publicShowcase: 'closed_9_field_default_deny_projection'
      }
    };
  }

  async tryReplayOrConflict(rawRequest) {
    if (this.readOnlyMode) {
      throw new ApplicationCommandError('Store is mounted in readOnlyMode for public_showcase.', {
        code: 'read_only_surface',
        statusCode: 403
      });
    }
    if (!this.db) await this.initialize();
    const reqId = String(rawRequest?.requestId ?? '').trim();
    if (!reqId) return null;
    const prior = this.db.prepare('SELECT fingerprint, result, candidate_id, response_candidate_id, entry_json FROM command_history WHERE request_id = ?').get(reqId);
    if (!prior) return null;
    const currentFp = requestFingerprint({
      command: String(rawRequest?.command ?? '').trim(),
      candidateId: rawRequest?.candidateId ?? null,
      expectedRevision: rawRequest?.expectedRevision ?? null,
      payload: rawRequest?.payload && typeof rawRequest.payload === 'object' ? rawRequest.payload : {}
    });
    if (prior.fingerprint !== currentFp) {
      throw new ApplicationCommandError('requestId was already used for a different command.', {
        code: 'idempotency_key_reused',
        statusCode: 409
      });
    }
    let parsedEntry = {};
    try { parsedEntry = JSON.parse(prior.entry_json); } catch { parsedEntry = {}; }
    return {
      result: prior.result,
      candidateId: prior.response_candidate_id ?? prior.candidate_id ?? null,
      ...(Number.isInteger(parsedEntry.revision) ? { revision: parsedEntry.revision } : {}),
      ...(parsedEntry.duplicateAssessment ? { duplicateAssessment: parsedEntry.duplicateAssessment } : {}),
      ...(parsedEntry.pipelineStatus ? { pipelineStatus: parsedEntry.pipelineStatus } : {}),
      ...(Array.isArray(parsedEntry.completedStages) ? { completedStages: [...parsedEntry.completedStages] } : {}),
      ...(Number.isInteger(parsedEntry.acceptedCount) ? { acceptedCount: parsedEntry.acceptedCount } : {}),
      ...(Number.isInteger(parsedEntry.rejectedCount) ? { rejectedCount: parsedEntry.rejectedCount } : {}),
      ...(Number.isInteger(parsedEntry.suppressedDuplicateCount) ? { suppressedDuplicateCount: parsedEntry.suppressedDuplicateCount } : {}),
      ...(Array.isArray(parsedEntry.acceptedCandidateIds) ? { acceptedCandidateIds: [...parsedEntry.acceptedCandidateIds] } : {}),
      ...(Array.isArray(parsedEntry.rejectedItems) ? { rejectedItems: structuredClone(parsedEntry.rejectedItems) } : {}),
      ...(Array.isArray(parsedEntry.suppressedDuplicates) ? { suppressedDuplicates: structuredClone(parsedEntry.suppressedDuplicates) } : {}),
      idempotentReplay: true,
      today: await this.readToday()
    };
  }

  async execute(rawRequest) {
    const replayed = await this.tryReplayOrConflict(rawRequest);
    if (replayed) return replayed;
    const reqId = String(rawRequest?.requestId ?? '').trim();

    const response = await super.execute(rawRequest);
    if (reqId) {
      const fixedFp = requestFingerprint({
        command: String(rawRequest?.command ?? '').trim(),
        candidateId: rawRequest?.candidateId ?? null,
        expectedRevision: rawRequest?.expectedRevision ?? null,
        payload: rawRequest?.payload && typeof rawRequest.payload === 'object' ? rawRequest.payload : {}
      });
      this.db.prepare('UPDATE command_history SET fingerprint = ? WHERE request_id = ?').run(fixedFp, reqId);
    }
    return { ...response, today: await this.readToday() };
  }

  /**
   * Read-only consumer `/api/showcase` query using `readOnlyShowcaseDb` WAL handle,
   * inline TTL expiry check (`expires_at IS NULL OR expires_at > :now`), and NFD Hangul FTS5 search.
   */
  async readShowcase({ query = '', cardNumber = null } = {}) {
    if (this.readOnlyMode) {
      const roReader = await this.#tryAttachReadOnlyHandle();
      if (!roReader) {
        if (cardNumber != null) {
          const numeric = Number(String(cardNumber).replace(/^#/, ''));
          if (!Number.isInteger(numeric) || numeric <= 0) return { card: null, status: 'invalid_card_number' };
          return { card: null, status: 'withdrawn_or_not_found' };
        }
        return { cards: [], query: String(query ?? '').trim() };
      }
    } else if (!this.db) {
      await this.initialize();
    }
    const reader = this.readOnlyShowcaseDb ?? this.db;
    const now = nowIso(this.clock);

    const toClosedCard = (row) => Object.freeze({
      cardNumber: row.card_code,
      canonicalProductName: row.canonical_product_name,
      matchBadge: row.match_badge,
      verifiedPros: Object.freeze(JSON.parse(row.verified_pros_json)),
      verifiedLimitation: row.verified_limitation,
      disclosureText: row.disclosure_text,
      verifiedDestinationUrl: row.verified_destination_url,
      publishableMediaUrl: row.publishable_media_url,
      verifiedAt: row.verified_at
    });

    if (cardNumber != null) {
      const numeric = Number(String(cardNumber).replace(/^#/, ''));
      if (!Number.isInteger(numeric) || numeric <= 0) return { card: null, status: 'invalid_card_number' };
      const row = reader.prepare(`
        SELECT card_code, canonical_product_name, match_badge, verified_pros_json, verified_limitation,
               disclosure_text, verified_destination_url, publishable_media_url, verified_at, expires_at
        FROM public_showcase_cards
        WHERE card_number = ? AND (expires_at IS NULL OR expires_at > ?)
      `).get(numeric, now);
      return row ? { card: toClosedCard(row), status: 'ok' } : { card: null, status: 'withdrawn_or_not_found' };
    }

    const trimmed = String(query ?? '').trim();
    if (!trimmed) {
      const rows = reader.prepare(`
        SELECT card_code, canonical_product_name, match_badge, verified_pros_json, verified_limitation,
               disclosure_text, verified_destination_url, publishable_media_url, verified_at
        FROM public_showcase_cards
        WHERE expires_at IS NULL OR expires_at > ?
        ORDER BY card_number DESC
        LIMIT 50
      `).all(now);
      return { cards: rows.map(toClosedCard), query: '' };
    }

    // Exact `#NNN` or digits-only shortcut
    const numMatch = trimmed.match(/^#?0*(\d{1,5})$/);
    if (numMatch) {
      const numeric = Number(numMatch[1]);
      const row = reader.prepare(`
        SELECT card_code, canonical_product_name, match_badge, verified_pros_json, verified_limitation,
               disclosure_text, verified_destination_url, publishable_media_url, verified_at
        FROM public_showcase_cards
        WHERE card_number = ? AND (expires_at IS NULL OR expires_at > ?)
      `).get(numeric, now);
      return { cards: row ? [toClosedCard(row)] : [], query: trimmed };
    }

    // Hangul NFD Jamo + Space-Prefix FTS5 trigram search (`CROSS JOIN` planner lock -> 0 full scans)
    const nfdNeedle = toSearchableNfdTrigramText(trimmed).trim();
    const escapedFts = `"${nfdNeedle.replaceAll('"', '""')}"`;
    const rows = reader.prepare(`
      SELECT p.card_code, p.canonical_product_name, p.match_badge, p.verified_pros_json, p.verified_limitation,
             p.disclosure_text, p.verified_destination_url, p.publishable_media_url, p.verified_at
      FROM public_showcase_cards_fts AS f
      CROSS JOIN public_showcase_cards AS p ON p.card_number = f.rowid
      WHERE public_showcase_cards_fts MATCH ?
        AND (p.expires_at IS NULL OR p.expires_at > ?)
      ORDER BY f.rank ASC
      LIMIT 30
    `).all(escapedFts, now);

    return { cards: rows.map(toClosedCard), query: trimmed };
  }

  close() {
    try { this.readOnlyShowcaseDb?.close(); } catch { /* ignore */ }
    try { this.db?.close(); } catch { /* ignore */ }
    this.readOnlyShowcaseDb = null;
    this.db = null;
  }
}
