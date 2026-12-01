// This adapter uses the structured management responses in the locked first-party CLI.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { applyMigration, getFiles } from '@tgcloud/cli/src/api/endpoints.js';
import type { CloudProject, MigrationPlan } from '@tgcloud/cli/src/api/endpoints.js';
import { changeId } from '@tgcloud/cli/src/core/db-changes.js';
import { parseStatic, sameConfig, stripJsonc } from '@tgcloud/cli/src/core/project-config.js';
import { loadState } from '@tgcloud/cli/src/core/state.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const cli = join(root, 'node_modules/@tgcloud/cli/bin/tgcloud.js');
const tagPattern = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const chunk = /^assets\/[\w.-]+-[\w-]{8,}\.(?:js|css|woff2?|svg|png|webp|avif|jpe?g)(?:\.(?:br|gz))?$/;
const markerPrefix = 'wishlist-previous-';

function requireTag(tag: string) {
  assert.match(tag, tagPattern, 'Expected a stable vMAJOR.MINOR.PATCH tag');
  return tag;
}

export function validateOperation(mode: string, target: string, current: string, policy: string) {
  requireTag(target);
  assert(['deploy', 'rollback'].includes(mode), 'Unknown deployment operation');
  assert(['clean', 'expand'].includes(policy), 'Unknown migration policy');
  if (current === 'empty') {
    assert.equal(mode, 'deploy', 'An empty bot has no prior release to roll back');
    return;
  }
  requireTag(current);
  const parts = (tag: string) => tag.slice(1).split('.').map(BigInt);
  const a = parts(target);
  const b = parts(current);
  const difference = a.findIndex((value, i) => value !== b[i]);
  assert(difference >= 0, 'The target release is already current');
  assert.equal(a[difference] < b[difference], mode === 'rollback', 'Version direction conflicts with operation');
  if (mode === 'rollback') assert.equal(policy, 'clean', 'Rollback requires a clean database');
}

function files(rootDir: string, relative = ''): string[] {
  return readdirSync(join(rootDir, relative), { withFileTypes: true }).flatMap(entry => {
    const name = relative ? relative + '/' + entry.name : entry.name;
    if (entry.isDirectory()) return files(rootDir, name);
    assert(entry.isFile(), 'Release bundle contains a non-regular file');
    return [name];
  });
}

export function assemble(artifact: string, destination: string, previous: string | null) {
  cpSync(artifact, destination, { recursive: true, errorOnExist: true, force: false });
  const dist = join(destination, 'dist');
  assert(!files(dist).some(name => name.startsWith(markerPrefix)), 'Reserved retention marker in release');
  if (!previous) return;
  const metadata = JSON.parse(readFileSync(join(previous, 'dist/release.json'), 'utf8'));
  const previousTag = requireTag('v' + metadata.version);
  for (const asset of files(join(previous, 'dist')).filter(name => chunk.test(name))) {
    const retained = join(dist, asset);
    const original = join(previous, 'dist', asset);
    if (existsSync(retained)) {
      assert(readFileSync(original).equals(readFileSync(retained)), 'Conflicting bytes under a hashed asset name');
    } else {
      mkdirSync(dirname(retained), { recursive: true });
      cpSync(original, retained);
    }
  }
  writeFileSync(join(dist, markerPrefix + previousTag + '.json'), JSON.stringify({ commit: metadata.commit }) + '\n');
}

function fileDigest(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex');
}

export function checkRemote(remote: CloudProject, stage?: string) {
  assert(Number.isSafeInteger(remote.revision) && remote.revision >= 0, 'Missing Telegram revision');
  if (!stage) {
    assert.deepEqual(remote.canonical_modules, {}, 'Bootstrap requires an empty module set');
    assert(remote.static == null, 'Bootstrap requires an empty static site');
    return;
  }
  const modules: Record<string, string> = {};
  for (const file of files(join(stage, 'tgcloud'))) {
    assert(file.endsWith('.js'), 'Unexpected module extension');
    modules[file.slice(0, -3)] = readFileSync(join(stage, 'tgcloud', file), 'utf8');
  }
  assert.deepEqual(Object.keys(remote.canonical_modules).sort(), Object.keys(modules).sort(), 'Live module list differs');
  for (const [name, source] of Object.entries(modules)) {
    assert(remote.canonical_modules[name] === source, 'Live module differs: ' + name);
  }
  const dist = join(stage, 'dist');
  const manifest = remote.static?.manifest;
  const paths = files(dist);
  assert(manifest && typeof manifest === 'object', 'Missing live static manifest');
  assert.deepEqual(Object.keys(manifest).sort(), paths.sort(), 'Live static file list differs');
  for (const name of paths) {
    const bytes = readFileSync(join(dist, name));
    assert(manifest[name]?.hash === fileDigest(bytes) && manifest[name]?.size === bytes.length,
      'Live static file differs: ' + name);
  }
  const raw = JSON.parse(stripJsonc(readFileSync(join(stage, 'tgcloud.jsonc'), 'utf8')));
  const settings = parseStatic(raw.static);
  assert(settings && 'source' in settings && settings.source === 'dist', 'Expected dist as static source');
  assert(remote.static, 'Missing live static settings');
  assert(sameConfig(settings.config, remote.static.config), 'Live serving configuration differs');
}

export function planIds(response: MigrationPlan, policy: string) {
  assert(Array.isArray(response?.db_changes), 'Missing migration plan');
  const changes = response.db_changes;
  if (!changes.length) return [];
  assert.equal(policy, 'expand', 'Database differs from the release schema');
  for (const change of changes) {
    assert(change.status === 'good' && ['create_table', 'create_index', 'create_column'].includes(change.kind),
      'Migration requires review outside deployment: ' + change.kind + ' (' + change.status + ')');
    assert(typeof change.table === 'string' && change.table, 'Migration lacks a table');
    if (change.kind === 'create_column') assert(change.column, 'Migration lacks a column');
    if (change.kind === 'create_index') assert(change.index, 'Migration lacks an index');
  }
  const ids = changes.map(changeId);
  assert.equal(new Set(ids).size, ids.length, 'Duplicate migration ID');
  return ids;
}

export async function deploy(env: NodeJS.ProcessEnv, work: string) {
  function required(name: string): string {
    const value = env[name];
    assert(value, 'Missing deployment setting: ' + name);
    return value;
  }
  const MODE = required('MODE');
  const TARGET_TAG = required('TARGET_TAG');
  const TARGET_SHA = required('TARGET_SHA');
  const CURRENT_TAG = required('CURRENT_TAG');
  const EXPECTED_REVISION = required('EXPECTED_REVISION');
  const MIGRATION = required('MIGRATION');
  const TGCLOUD_TOKEN = required('TGCLOUD_TOKEN');
  const TGCLOUD_APP_ID = required('TGCLOUD_APP_ID');
  validateOperation(MODE, TARGET_TAG, CURRENT_TAG, MIGRATION);
  assert.match(TARGET_SHA, /^[0-9a-f]{40}$/);
  assert.match(EXPECTED_REVISION, /^(0|[1-9]\d*)$/);
  assert.match(TGCLOUD_APP_ID, /^app\d+$/);
  assert(TGCLOUD_TOKEN.split(':')[0] === TGCLOUD_APP_ID, 'Unexpected Telegram app ID');
  const { version } = JSON.parse(readFileSync(join(root, 'node_modules/@tgcloud/cli/package.json'), 'utf8'));
  assert.equal(version, '0.2.0', 'Review release guards before upgrading the CLI');
  const loaded = new Map<string, string>();
  function artifact(tag: string, sha?: string): string {
    const cached = loaded.get(tag);
    if (cached) return cached;
    const location = join(work, requireTag(tag));
    const args = [join(root, 'scripts/release-bundle.py'), 'download', tag, location];
    if (sha) args.push(sha);
    execFileSync('python3', args, { cwd: root, stdio: 'inherit', env: {
      PATH: env.PATH, HOME: env.HOME, GITHUB_REPOSITORY: env.GITHUB_REPOSITORY, GH_TOKEN: env.GH_TOKEN,
    } });
    loaded.set(tag, location);
    return location;
  }

  const target = artifact(TARGET_TAG, TARGET_SHA);
  const current = CURRENT_TAG === 'empty' ? null : artifact(CURRENT_TAG);
  const stage = join(work, 'next');
  assemble(target, stage, current);
  mkdirSync(join(stage, '.tgcloud'));
  process.chdir(stage);
  const callCli = (command: string) => execFileSync(process.execPath, [cli, command], {
    cwd: stage, stdio: 'inherit', env: { PATH: env.PATH, HOME: env.HOME, TGCLOUD_TOKEN, TG_CLOUD_API_URL: env.TG_CLOUD_API_URL, CI: 'true' },
  });
  callCli('fetch');
  const revision = loadState().last_known_revision;
  assert.equal(String(revision), EXPECTED_REVISION, 'Live revision changed. Review Telegram changes before retrying');
  const remote = await getFiles(TGCLOUD_TOKEN);
  assert.equal(remote.revision, revision, 'Cloud changed after fetch');
  let baseline;
  if (current) {
    const markers = Object.keys(remote.static?.manifest || {}).filter(name => name.startsWith(markerPrefix));
    assert(markers.length <= 1, 'Unexpected retention markers');
    const retained = markers[0]?.match(/^wishlist-previous-(v[0-9.]+)\.json$/);
    assert(!markers.length || retained, 'Invalid retention marker');
    baseline = join(work, 'baseline');
    assemble(current, baseline, retained ? artifact(retained[1]) : null);
  }
  checkRemote(remote, baseline);
  const schema = readFileSync(join(stage, 'tgcloud/schema.js'), 'utf8');
  if (MODE === 'rollback') {
    assert(remote.canonical_modules.schema === schema, 'Schema changed. Publish a compatible forward fix');
  }
  const inspect = () => applyMigration(TGCLOUD_TOKEN, { schema, dry_run: true });
  const ids = planIds(await inspect(), MIGRATION);
  if (ids.length) {
    console.log('Applying additive database changes:', ids.join(', '));
    await applyMigration(TGCLOUD_TOKEN, { schema, apply: ids });
    planIds(await inspect(), 'clean');
  }
  callCli('push');
  const deployed = await getFiles(TGCLOUD_TOKEN);
  checkRemote(deployed, stage);
  planIds(await inspect(), 'clean');
  console.log(`Verified ${TARGET_TAG} at ${TARGET_SHA}, Telegram revision ${deployed.revision}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const work = mkdtempSync(join(tmpdir(), 'wishlist-deploy-'));
  try {
    await deploy(process.env, work);
  } finally {
    process.chdir(root);
    rmSync(work, { recursive: true, force: true });
  }
}
