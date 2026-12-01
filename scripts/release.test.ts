import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import type { SpawnOptionsWithoutStdio } from 'node:child_process';
import type { AssetEntry, CloudProject, StaticBundle } from '@tgcloud/cli/src/api/endpoints.js';
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { planIds, validateOperation } from './release-deploy.ts';

const repo = fileURLToPath(new URL('../', import.meta.url));

test('migration plan must be complete, additive, explicitly approved, and unambiguous', () => {
  const good = { status: 'good', kind: 'create_table', table: 'lists' };
  assert.deepEqual(planIds({ db_changes: [good] }, 'expand'), ['create_table:lists']);
  assert.throws(() => planIds({}, 'expand'));
  assert.throws(() => planIds({ db_changes: [good] }, 'clean'));
  assert.throws(() => planIds({ db_changes: [good, good] }, 'expand'));
  for (const change of [{ ...good, status: 'warning' }, { ...good, status: 'manual' },
    { ...good, status: 'undocumented' }, { ...good, kind: 'drop_table' }, { ...good, kind: 'future_operation' }]) {
    assert.throws(() => planIds({ db_changes: [change] }, 'expand'));
  }
  assert.throws(() => validateOperation('deploy', 'v1.0.0', 'v1.1.0', 'clean'));
  assert.throws(() => validateOperation('rollback', 'v1.0.0', 'v1.1.0', 'expand'));
});

function file(path: string, data: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
}

type Outcome = { code: number | null; output: string };

function run(command: string, args: string[], options: SpawnOptionsWithoutStdio): Promise<Outcome> {
  return new Promise(resolve => {
    const child = spawn(command, args, options);
    let output = '';
    child.stdout.on('data', chunk => { output += chunk; });
    child.stderr.on('data', chunk => { output += chunk; });
    child.on('close', code => resolve({ code, output }));
  });
}

test('real CLI, release download, conditional deployment, session assets and exact rollback', async t => {
  const root = mkdtempSync(join(tmpdir(), 'wishlist-release-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const scripts = join(root, 'scripts');
  mkdirSync(scripts);
  for (const name of ['release-bundle.py', 'release-deploy.ts']) cpSync(join(repo, 'scripts', name), join(scripts, name));
  symlinkSync(join(repo, 'node_modules'), join(root, 'node_modules'), 'dir');
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@localhost',
    ...args], { cwd: root, encoding: 'utf8' }).trim();
  git('init', '-q');
  const tags = ['v1.0.0', 'v1.1.0', 'v1.2.0'];
  const current: Record<string, string> = {};
  const hashes: Record<string, string> = {};
  for (const [index, tag] of tags.entries()) {
    git('commit', '-q', '--allow-empty', '-m', tag);
    git('tag', tag);
    const commit = git('rev-parse', 'HEAD');
    current[tag] = commit;
    const version = tag.slice(1);
    const stage = join(root, 'input', tag);
    file(join(stage, 'dist/release.json'), JSON.stringify({ version, commit, api: 1 }));
    file(join(stage, 'dist/index.html'), tag);
    file(join(stage, 'dist/assets', 'index-0000000' + index + '.js'), tag);
    file(join(stage, 'tgcloud/schema.js'), index === 2 ? 'expanded schema' : 'original schema');
    file(join(stage, 'tgcloud/.wishlist-generated'), 'ignored');
    file(join(stage, 'tgcloud/endpoints/test.js'), tag);
    file(join(stage, 'tgcloud.jsonc'), '{"static":{"source":"dist","spa":false}}');
    const archive = join(root, 'asset-' + index);
    const pack = (dest: string) => execFileSync('python3', [join(scripts, 'release-bundle.py'), 'pack', dest, version, commit], { cwd: stage });
    pack(archive);
    pack(archive + '.repeat');
    assert(readFileSync(archive).equals(readFileSync(archive + '.repeat')));
    hashes[tag] = 'sha256:' + createHash('sha256').update(readFileSync(archive)).digest('hex');
    file(join(root, 'release-' + tag), JSON.stringify({ tag_name: tag, draft: false, prerelease: false, immutable: true,
      assets: [{ name: 'wishlist-cloud.tar.gz', state: 'uploaded', id: index, digest: hashes[tag] }] }));
  }
  // Only the GitHub HTTP boundary is replaced. Git tag resolution, packing, digest verification,
  // migration guards and the official tgcloud CLI all execute as in the workflow.
  const fakeGh = join(root, 'bin/gh');
  file(fakeGh, `#!/usr/bin/env python3
import os, pathlib, sys
name = sys.argv[-1].split('/')[-1]
prefix = 'release-' if '/tags/' in sys.argv[-1] else 'asset-'
sys.stdout.buffer.write((pathlib.Path(os.environ["HOME"]) / (prefix + name)).read_bytes())
`);
  chmodSync(fakeGh, 0o755);

  const cloud: CloudProject = { revision: 0, canonical_modules: {}, static: null };
  let schema: string | undefined;
  let prepared: StaticBundle | undefined;
  let failPush = false;
  const calls = { deploys: 0, migrations: 0 };
  const server = createServer(async (req, res) => {
    const tail = req.url!.split('/manage').pop()!;
    const parts = [];
    for await (const part of req) parts.push(part);
    let result: unknown;
    if (tail === '/capabilities') result = {};
    else {
      assert.equal(req.headers.authorization, 'Bearer app1:fixture');
      type FakeRequest = {
        schema: string; apply?: string[]; expected_revision: number; changed_sources?: Record<string, string>;
        manifest: Record<string, AssetEntry> | string[]; config: Record<string, unknown>; static?: { hash: string };
      };
      const body: FakeRequest = parts.length && !tail.startsWith('/static/blob/') ? JSON.parse(Buffer.concat(parts).toString()) : {};
      if (tail === '/get') result = cloud;
      else if (tail === '/migrate') {
        if (body.apply) {
          assert.deepEqual(body.apply, ['create_table:fixture']);
          schema = body.schema;
          calls.migrations++;
        }
        result = { db_changes: schema === body.schema ? [] : [{ kind: 'create_table', status: 'good', table: 'fixture' }] };
      } else if (tail === '/static/prepare') {
        assert(!Array.isArray(body.manifest));
        prepared = { manifest: body.manifest, config: body.config, hash: 'test-bundle' };
        result = { hash: prepared.hash, missing: [...new Set(Object.values(body.manifest).map(entry => entry.hash))] };
      } else if (tail.startsWith('/static/blob/')) result = {};
      else if (tail === '/deploy') {
        assert.equal(body.expected_revision, cloud.revision, 'CLI must send a conditional revision');
        if (failPush) {
          res.writeHead(409);
          res.end(JSON.stringify({ ok: false, error_type: 'REVISION_MISMATCH' }));
          return;
        }
        calls.deploys++;
        if (body.manifest) {
          assert(Array.isArray(body.manifest));
          const updated = { ...cloud.canonical_modules, ...body.changed_sources };
          cloud.canonical_modules = Object.fromEntries(body.manifest.map(name => [name, updated[name]]));
        }
        if (body.static) cloud.static = prepared;
        cloud.revision++;
        result = cloud;
      } else assert.fail('Unexpected API route ' + tail);
    }
    res.end(JSON.stringify({ ok: true, result }));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  const address = server.address();
  assert(address && typeof address !== 'string');
  const apply = (tag: string, active: string, revision: number, options: Record<string, string> = {}) => run(process.execPath, [join(scripts, 'release-deploy.ts')], {
    cwd: root, env: { PATH: join(root, 'bin') + ':' + process.env.PATH, HOME: root, GITHUB_REPOSITORY: 'fixture/repo',
      MODE: 'deploy', TARGET_TAG: tag, TARGET_SHA: current[tag], CURRENT_TAG: active, EXPECTED_REVISION: String(revision),
      MIGRATION: 'clean', TGCLOUD_TOKEN: 'app1:fixture', TGCLOUD_APP_ID: 'app1', GH_TOKEN: 'fixture',
      TG_CLOUD_API_URL: 'http://127.0.0.1:' + address.port, ...options },
  });
  async function success(action: Promise<Outcome>) {
    const result = await action;
    assert(!result.output.includes('app1:fixture'), 'Success log contains the CLI token');
    assert.equal(result.code, 0, result.output);
  }
  async function rejects(action: Promise<Outcome>, message: RegExp) {
    const result = await action;
    assert(!result.output.includes('app1:fixture'), 'Failure log contains the CLI token');
    assert.notEqual(result.code, 0, result.output);
    assert.match(result.output, message);
  }
  const [first, second, third] = tags;
  await rejects(apply(first, 'empty', 0, { TARGET_SHA: current[second] }), /SHA mismatch/);
  const metadataPath = join(root, 'release-' + first);
  const release = JSON.parse(readFileSync(metadataPath, 'utf8'));
  release.assets[0].digest = 'sha256:' + '0'.repeat(64);
  file(metadataPath, JSON.stringify(release));
  await rejects(apply(first, 'empty', 0), /checksum mismatch/);
  release.assets[0].digest = hashes[first];
  file(metadataPath, JSON.stringify(release));
  await rejects(apply(first, 'empty', 0), /Database differs/);
  await success(apply(first, 'empty', 0, { MIGRATION: 'expand' }));
  assert.deepEqual(calls, { deploys: 1, migrations: 1 });
  await rejects(apply(second, first, 0), /Live revision changed/);
  cloud.canonical_modules['endpoints/test'] = 'edited outside the release';
  await rejects(apply(second, first, 1), /Live module differs/);
  cloud.canonical_modules['endpoints/test'] = first;
  failPush = true;
  await rejects(apply(second, first, 1), /new revisions/);
  failPush = false;
  await success(apply(second, first, 1));
  assert(cloud.static!.manifest['assets/index-00000000.js']);
  await success(apply(first, second, 2, { MODE: 'rollback' }));
  assert.equal(cloud.canonical_modules['endpoints/test'], first);
  assert(cloud.static!.manifest['assets/index-00000001.js']);
  assert.equal(cloud.static!.manifest['release.json'].hash,
    createHash('sha256').update(readFileSync(join(root, 'input', first, 'dist/release.json'))).digest('hex'));
  const retainedHash = cloud.static!.manifest['assets/index-00000001.js'].hash;
  cloud.static!.manifest['assets/index-00000001.js'].hash = 'changed';
  await rejects(apply(third, first, 3, { MIGRATION: 'expand' }), /Live static file differs/);
  cloud.static!.manifest['assets/index-00000001.js'].hash = retainedHash;
  failPush = true;
  await rejects(apply(third, first, 3, { MIGRATION: 'expand' }), /new revisions/);
  assert.deepEqual(calls, { deploys: 3, migrations: 2 });
  failPush = false;
  await success(apply(third, first, 3));
  await rejects(apply(first, third, 4, { MODE: 'rollback' }), /Schema changed/);
  assert.deepEqual(calls, { deploys: 4, migrations: 2 });
});
