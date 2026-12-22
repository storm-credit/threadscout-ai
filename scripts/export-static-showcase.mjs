// CLI exporter for zero-cost static `/showcase` deployments (Cloudflare Pages, Netlify Drop, GitHub Pages).
// Usage: `npm run export:showcase -- --origin=https://my-showcase.pages.dev --out=dist-showcase [--zip=dist-showcase.zip]`

import { access, lstat, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertPublicReadModelSafe } from '../apps/web/application-state.mjs';
import { applySuppressionToState, SuppressionApplicationStore } from '../apps/web/candidate-suppression-store.mjs';
import {
  buildStaticShowcaseFiles,
  encodeDeterministicZipArchive
} from '../packages/core/src/static-showcase-exporter.mjs';
import { isNodeSqliteAvailable, SqliteApplicationStore } from '../packages/database/src/sqlite-store.mjs';

const defaultRepoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CASE_INSENSITIVE_FS = process.platform === 'win32' || process.platform === 'darwin';

function foldFsPath(resolvedPath) {
  const normalized = path.resolve(String(resolvedPath));
  return CASE_INSENSITIVE_FS ? normalized.toLowerCase() : normalized;
}

/**
 * True when `candidateAncestor` is equal to or a parent/ancestor directory of `targetPath`.
 */
export function isSameOrAncestorPath(candidateAncestor, targetPath) {
  const anc = foldFsPath(candidateAncestor);
  const tgt = foldFsPath(targetPath);
  if (anc === tgt) return true;
  const rel = path.relative(anc, tgt);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

export function parseExportCliArgs(argv = []) {
  const opts = {
    origin: process.env.THREADSCOUT_PUBLIC_ORIGIN || 'http://127.0.0.1:4173',
    outDir: 'dist-showcase',
    zipPath: ''
  };
  for (const arg of argv) {
    if (arg.startsWith('--origin=')) opts.origin = arg.slice('--origin='.length).trim();
    else if (arg.startsWith('--out=')) opts.outDir = arg.slice('--out='.length).trim();
    else if (arg.startsWith('--zip=')) opts.zipPath = arg.slice('--zip='.length).trim();
  }
  return opts;
}

/**
 * Fail-closed confinement guard for `--out`:
 * - Blocks filesystem roots and any path equal to or an ancestor of `repoRoot` or `dataDir` (preventing `--out=..` wipes).
 * - Blocks any path inside `dataDir`.
 * - Inside `repoRoot`, default-denies all paths except dedicated untracked build prefixes (`dist-showcase`, `dist-showcase-*`, `dist/<subpath>`),
 *   blocking case-variants (`DOCS`, `Apps`, `.GIT`), dotfiles (`.gitignore`, `.env`), and tracked root files (`Dockerfile`, `CLAUDE.MD`).
 */
export function assertSafeExportOutputDir(repoRoot, requestedOutDir, { dataDir = null } = {}) {
  const rawInput = String(requestedOutDir ?? '').trim();
  if (!rawInput) {
    throw new Error('Export output directory (--out) must not be empty.');
  }
  const resolvedRoot = path.resolve(repoRoot);
  const resolvedData = path.resolve(dataDir || path.join(resolvedRoot, '.threadscout-data'));
  const resolvedOut = path.resolve(resolvedRoot, rawInput);

  if (foldFsPath(resolvedOut) === foldFsPath(path.parse(resolvedOut).root)) {
    throw new Error('Refusing to export to filesystem root.');
  }
  if (isSameOrAncestorPath(resolvedOut, resolvedRoot)) {
    throw new Error('Refusing to overwrite repository root or its ancestor directory.');
  }
  if (isSameOrAncestorPath(resolvedOut, resolvedData) || isSameOrAncestorPath(resolvedData, resolvedOut)) {
    throw new Error('Refusing to overwrite or export inside operational dataDir.');
  }

  if (isSameOrAncestorPath(resolvedRoot, resolvedOut)) {
    const rel = path.relative(resolvedRoot, resolvedOut);
    const segments = rel.split(path.sep).filter(Boolean);
    const firstLower = (segments[0] ?? '').toLowerCase();
    const allowedInRepo =
      firstLower === 'dist-showcase'
      || firstLower.startsWith('dist-showcase-')
      || (firstLower === 'dist' && segments.length >= 2);
    if (!allowedInRepo || segments.some((s) => s.startsWith('.'))) {
      throw new Error(`Refusing to export into protected repository path: ${rel}`);
    }
  }
  return resolvedOut;
}

/**
 * Fail-closed confinement guard for `--zip`: requires `.zip` extension, blocks repo/dataDir ancestors,
 * blocks collisions with `safeOutDir`, and inside `repoRoot` allows only `dist-showcase*.zip`, `threadscout-showcase-*.zip`, or `dist/*.zip`.
 */
export function assertSafeExportZipPath(repoRoot, requestedZipPath, { dataDir = null, safeOutDir = null } = {}) {
  const rawInput = String(requestedZipPath ?? '').trim();
  if (!rawInput) {
    throw new Error('Export ZIP path (--zip) must not be empty.');
  }
  const resolvedRoot = path.resolve(repoRoot);
  const resolvedData = path.resolve(dataDir || path.join(resolvedRoot, '.threadscout-data'));
  const resolvedZip = path.resolve(resolvedRoot, rawInput);

  if (!resolvedZip.toLowerCase().endsWith('.zip')) {
    throw new Error('Export archive path (--zip) must end with .zip.');
  }
  if (isSameOrAncestorPath(resolvedZip, resolvedRoot) || isSameOrAncestorPath(resolvedZip, resolvedData) || isSameOrAncestorPath(resolvedData, resolvedZip)) {
    throw new Error('Refusing to write ZIP archive over repository root, ancestor, or dataDir.');
  }
  if (safeOutDir && (isSameOrAncestorPath(safeOutDir, resolvedZip) || isSameOrAncestorPath(resolvedZip, safeOutDir))) {
    throw new Error('Export --zip path must be separate from --out directory.');
  }
  if (isSameOrAncestorPath(resolvedRoot, resolvedZip)) {
    const rel = path.relative(resolvedRoot, resolvedZip);
    const segments = rel.split(path.sep).filter(Boolean);
    const firstLower = (segments[0] ?? '').toLowerCase();
    const allowedZipInRepo =
      (segments.length === 1 && (/^dist-showcase[^/\\]*\.zip$/i.test(segments[0]) || /^threadscout-showcase-[^/\\]*\.zip$/i.test(segments[0])))
      || (firstLower === 'dist' && segments.length >= 2 && !segments.some((s) => s.startsWith('.')));
    if (!allowedZipInRepo) {
      throw new Error(`Refusing to write ZIP archive into protected repository path: ${rel}`);
    }
  }
  return resolvedZip;
}

/**
 * Refuse deleting an existing non-empty directory unless it carries the deterministic ThreadScout static showcase markers
 * (`.nojekyll` and `api/showcase-static.json`), preventing accidental deletion of non-empty external folders.
 */
export async function assertSafeToReplaceExistingDir(targetDir) {
  let st;
  try {
    st = await lstat(targetDir);
  } catch (error) {
    if (error?.code === 'ENOENT') return;
    throw error;
  }
  if (!st.isDirectory()) {
    throw new Error(`Refusing to overwrite existing non-directory path: ${targetDir}`);
  }
  const entries = await readdir(targetDir);
  if (entries.length === 0) return;

  try {
    await access(path.join(targetDir, '.nojekyll'));
    await access(path.join(targetDir, 'api', 'showcase-static.json'));
  } catch {
    throw new Error(
      `Refusing to wipe non-empty directory without prior ThreadScout static showcase markers (.nojekyll & api/showcase-static.json): ${targetDir}`
    );
  }
}

export async function exportStaticShowcaseFromStore({
  repoRoot = defaultRepoRoot,
  dataDir = process.env.THREADSCOUT_DATA_DIR || path.resolve(repoRoot, '.threadscout-data'),
  storageMode = process.env.THREADSCOUT_STORAGE_MODE || 'sqlite',
  publicBaseUrl,
  outDir = 'dist-showcase',
  zipPath = '',
  env = process.env,
  now = new Date().toISOString()
} = {}) {
  const killRaw = String(env?.THREADSCOUT_GLOBAL_KILL_SWITCH ?? '').trim().toLowerCase();
  if (killRaw === '1' || killRaw === 'true' || killRaw === 'on') {
    const err = new Error('긴급 킬스위치(THREADSCOUT_GLOBAL_KILL_SWITCH)가 활성화되어 정적 쇼케이스 번들을 내보낼 수 없습니다.');
    err.code = 'global_kill_switch_active';
    throw err;
  }

  const safeOutDir = assertSafeExportOutputDir(repoRoot, outDir, { dataDir });
  const resolvedZipPath = zipPath
    ? assertSafeExportZipPath(repoRoot, zipPath, { dataDir, safeOutDir })
    : null;
  await assertSafeToReplaceExistingDir(safeOutDir);

  const legacyJsonPath = path.join(dataDir, 'application-state.json');
  const dbPath = path.join(dataDir, 'threadscout.sqlite');
  const useSqlite = storageMode !== 'json' && isNodeSqliteAvailable();
  const store = useSqlite
    ? new SqliteApplicationStore({ dbPath, legacyJsonPath })
    : new SuppressionApplicationStore({ filePath: legacyJsonPath });

  let rawState;
  try {
    rawState = await store.readState();
  } finally {
    store.close?.();
  }

  const [baseShowcaseHtml, showcaseJsSource, cardVisualsJsSource] = await Promise.all([
    readFile(path.resolve(repoRoot, 'apps/web/showcase.html'), 'utf8'),
    readFile(path.resolve(repoRoot, 'apps/web/showcase.js'), 'utf8'),
    readFile(path.resolve(repoRoot, 'apps/web/card-visuals.js'), 'utf8')
  ]);

  const extraSecrets = [
    env?.THREADSCOUT_OPERATOR_TOKEN,
    env?.THREADSCOUT_OPERATOR_TOKEN_PREVIOUS,
    env?.THREADSCOUT_SESSION_SECRET,
    env?.THREADSCOUT_SESSION_SECRET_PREVIOUS
  ]
    .map((v) => String(v ?? '').trim())
    .filter((v) => [...v].length >= 8);

  const bundle = buildStaticShowcaseFiles(rawState, {
    publicBaseUrl,
    baseShowcaseHtml,
    showcaseJsSource,
    cardVisualsJsSource,
    now,
    killSwitchActive: false,
    applySuppressionFn: applySuppressionToState,
    assertSafe: (model) => assertPublicReadModelSafe(model, { env, extraSecretValues: extraSecrets })
  });

  if (!bundle.ok) {
    const err = new Error(bundle.message || 'Static showcase export failed.');
    err.code = bundle.code;
    throw err;
  }

  const prebuiltZip = resolvedZipPath
    ? encodeDeterministicZipArchive(bundle.files, { mtimeIso: now })
    : null;

  await rm(safeOutDir, { recursive: true, force: true });
  await mkdir(safeOutDir, { recursive: true });
  for (const file of bundle.files) {
    const targetPath = path.resolve(safeOutDir, file.path);
    const relInside = path.relative(safeOutDir, targetPath);
    if (relInside.startsWith('..') || path.isAbsolute(relInside)) {
      throw new Error(`Unsafe output path escaped export root: ${file.path}`);
    }
    await mkdir(path.dirname(targetPath), { recursive: true });
    await writeFile(targetPath, file.content);
  }

  if (resolvedZipPath && prebuiltZip) {
    await mkdir(path.dirname(resolvedZipPath), { recursive: true });
    await writeFile(resolvedZipPath, prebuiltZip);
  }

  return {
    outDir: safeOutDir,
    zipPath: resolvedZipPath,
    showcaseUrl: bundle.showcaseUrl,
    cardCount: bundle.cardCount,
    fileCount: bundle.files.length
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const cli = parseExportCliArgs(process.argv.slice(2));
  try {
    const res = await exportStaticShowcaseFromStore({
      publicBaseUrl: cli.origin,
      outDir: cli.outDir,
      zipPath: cli.zipPath
    });
    console.log(
      `Static Showcase Export PASS: cards=${res.cardCount}, files=${res.fileCount}, url=${res.showcaseUrl}, out=${res.outDir}${res.zipPath ? `, zip=${res.zipPath}` : ''}`
    );
  } catch (error) {
    console.error(`Static Showcase Export FAILED (${error.code || 'error'}): ${error.message}`);
    process.exit(1);
  }
}
