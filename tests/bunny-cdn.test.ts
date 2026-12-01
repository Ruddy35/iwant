import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { test, type TestContext } from 'node:test';
import { applyCdn, inspectCdn, type CdnConfig } from '../scripts/bunny/cdn.ts';
import { digest } from '../scripts/bunny/storage.ts';

const appOrigin = 'https://iwant-app.example.net';
const asset = 'assets/index-A12Cd3_e.js';
const oldAsset = 'assets/index-12345678.js';
const js = 'export default 12';
const otherRule = { Guid: 'owned-by-dashboard', Description: 'Dashboard', Enabled: true, ActionType: 5, ActionParameter1: 'X-Legacy', ActionParameter2: 'secret-fixture-legacy' };

async function fixture(t: TestContext) {
  const distDir = await mkdtemp(join(tmpdir(), 'iwant-bunny-cdn-'));
  t.after(() => rm(distDir, { recursive: true, force: true }));
  await mkdir(join(distDir, 'assets'));
  await Promise.all(Object.entries({
    [asset]: js, 'index.html': '<!doctype html>', 'release.json': '{"api":1}', 'robots.txt': 'ok',
  }).map(([path, data]) => writeFile(join(distDir, path), data)));
  const remote = new Map<string, string>([[oldAsset, 'keep old client running'], ['robots.txt', 'ok']]);
  const records: { method: string; path: string; body: Record<string, unknown> | null; query: URLSearchParams }[] = [];
  const pull = {
    Id: 101, Hostnames: [{ Value: 'iwant.b-cdn.net', IsSystemHostname: true }],
    EdgeRules: [otherRule] as Record<string, unknown>[], OriginType: 0, StorageZoneId: 0, IgnoreQueryStrings: true,
    BlockRootPathAccess: true, BlockPostRequests: true, VerifyOriginSSL: false, LogForwardingToken: 'secret-fixture-log',
  };
  const zone = { Id: 201, Name: 'iwant', Region: 'NY', StorageHostname: '', Password: 'secret-fixture-storage' };
  const apiKey = 'secret-fixture-account';
  const fail = { upload: '' };
  const request: typeof fetch = async (url, options = {}) => {
    const target = new URL(String(url));
    const method = options.method || 'GET';
    const path = decodeURIComponent(target.pathname);
    const headers = new Headers(options.headers);
    const body = typeof options.body === 'string' ? JSON.parse(options.body) : null;
    records.push({ method, path, body, query: target.searchParams });
    assert.equal(options.redirect, 'error');
    if (target.hostname === 'api.bunny.net') {
      assert.equal(headers.get('AccessKey'), apiKey);
      if (path === '/storagezone/201') return Response.json(zone);
      if (path === '/pullzone/101' && method === 'GET') return Response.json(pull);
      if (path === '/pullzone/101' && method === 'POST') Object.assign(pull, body);
      else if (path.endsWith('/edgerules/addOrUpdate')) {
        const existing = pull.EdgeRules.find(rule => rule.Guid === body.Guid);
        if (existing) Object.assign(existing, body);
        else pull.EdgeRules.push({ ...body, Guid: 'managed-' + pull.EdgeRules.length });
      } else assert.equal(path, '/purge');
      return new Response(null, { status: 200 });
    }
    assert.equal(target.hostname, 'ny.storage.bunnycdn.com');
    assert.equal(headers.get('AccessKey'), 'secret-fixture-storage');
    assert.ok(path.startsWith('/iwant/'));
    const object = path.slice('/iwant/'.length);
    if (method === 'PUT') {
      if (object === fail.upload) return new Response(null, { status: 503 });
      const bytes = await new Response(options.body).text();
      assert.equal(headers.get('Checksum'), digest(bytes).toUpperCase());
      if (object === asset) assert.equal(headers.get('Content-Type'), 'text/javascript');
      remote.set(object, bytes);
      return new Response(null, { status: 201 });
    }
    assert.equal(method, 'GET');
    if (path.endsWith('/')) {
      const dir = object.slice(0, -1) || '.';
      return Response.json([...remote.entries()].filter(([name]) => posix.dirname(name) === dir).map(([name, value]) => ({
        ObjectName: posix.basename(name), IsDirectory: false, Checksum: name === 'robots.txt' ? null : digest(value).toUpperCase(),
      })));
    }
    if (!remote.has(object)) return new Response(null, { status: 404 });
    return new Response(remote.get(object));
  };
  const config: CdnConfig = { apiKey, pullZoneId: pull.Id, storageZoneId: zone.Id, fetch: request };
  return { release: { distDir }, remote, records, pull, zone, config, fail };
}

test('read-only CDN plan normalizes both Bunny APIs, never serializes credentials and keeps the eventual origin symbolic', async t => {
  const f = await fixture(t);
  const plan = await inspectCdn(f.config, f.release, null);
  assert.equal(plan.publicUrl, 'https://iwant.b-cdn.net');
  assert.ok(f.records.every(r => r.method === 'GET'));
  assert.ok(f.records.some(r => r.path === '/iwant/robots.txt'));
  assert.equal(JSON.stringify(plan).includes('secret-fixture'), false);
  assert.deepEqual(plan.changes.filter(c => c.resource === 'storage-file').map(c => c.field), [asset, 'index.html', 'release.json']);
  assert.equal(plan.state.settings.BlockPostRequests, false);
  assert.ok(JSON.stringify(plan).includes('<Magic Containers HTTPS origin>'));
});

test('apply upserts only owned rules, bypasses private API caching and commits the release after assets', async t => {
  const f = await fixture(t);
  const plan = await inspectCdn(f.config, f.release, null);
  await applyCdn(f.config, f.release, plan, appOrigin);
  assert.deepEqual(f.records.filter(r => r.method === 'PUT').map(r => r.path), ['/iwant/' + asset, '/iwant/index.html', '/iwant/release.json']);
  assert.equal(f.remote.get(oldAsset), 'keep old client running');
  assert.deepEqual(f.pull.EdgeRules[0], otherRule);
  const writes = f.records.filter(r => r.path.endsWith('addOrUpdate')).map(r => r.body!);
  const api = writes.find(r => r.Description === 'IWant / API')!;
  const actions = [api, ...api.ExtraActions as Record<string, unknown>[]];
  for (const [type, parameter] of [[2, appOrigin], [3, '0'], [16, '0'], [34, undefined]]) {
    assert.ok(actions.some(a => a.ActionType === type && a.ActionParameter1 === parameter));
  }
  assert.ok(actions.some(a => a.ActionParameter1 === 'Cache-Control' && String(a.ActionParameter2).includes('no-store')));
  assert.deepEqual(api.Triggers, [{ Type: 0, PatternMatchingType: 0, PatternMatches: ['*://iwant.b-cdn.net/api/*'] }]);
  assert.deepEqual(f.records.find(r => r.path === '/pullzone/101' && r.method === 'POST')!.body, {
    OriginType: 2, StorageZoneId: 201, BlockRootPathAccess: false, BlockPostRequests: false, IgnoreQueryStrings: false, VerifyOriginSSL: true,
  });
  assert.ok(f.records.filter(r => r.path === '/purge' && r.query.get('url')?.endsWith('/')).every(r => r.query.get('exactPath') === 'true'));
  const next = await inspectCdn(f.config, f.release, appOrigin);
  assert.deepEqual(next.changes, []);
  const stored = f.pull.EdgeRules.find(r => r.Description === 'IWant / API')!;
  stored.ActionParameter1 = 'secret-fixture-tampered';
  const drift = await inspectCdn(f.config, f.release, appOrigin);
  assert.equal(drift.changes.length, 1);
  assert.equal(JSON.stringify(drift).includes('secret-fixture'), false);
  await applyCdn(f.config, f.release, drift, appOrigin);
  assert.equal(f.pull.EdgeRules.length, 4);
  assert.deepEqual((await inspectCdn(f.config, f.release, appOrigin)).changes, []);
});

test('immutable paths reject collisions and changed build bytes stop publication', async t => {
  const f = await fixture(t);
  f.remote.set(asset, 'old bytes with same name');
  await assert.rejects(inspectCdn(f.config, f.release, appOrigin), /Immutable/);
  f.remote.set(asset, js);
  const plan = await inspectCdn(f.config, f.release, appOrigin);
  await writeFile(join(f.release.distDir, 'index.html'), 'unplanned');
  await assert.rejects(applyCdn(f.config, f.release, plan, appOrigin), /changed since plan/);
  assert.ok(!f.remote.has('release.json'));
  await writeFile(join(f.release.distDir, 'sw.js'), '');
  await assert.rejects(inspectCdn(f.config, f.release, appOrigin), /service worker/);
});

test('failed asset upload leaves both entry points untouched and can be retried', async t => {
  const f = await fixture(t);
  f.fail.upload = asset;
  f.zone.Password = '';
  await assert.rejects(inspectCdn(f.config, f.release, appOrigin), /Storage Zone read\/write password/);
  f.config.storagePassword = 'secret-fixture-storage';
  const plan = await inspectCdn(f.config, f.release, appOrigin);
  await assert.rejects(applyCdn(f.config, f.release, plan, appOrigin), /HTTP 503/);
  assert.equal(f.remote.has('index.html'), false);
  assert.equal(f.remote.has('release.json'), false);
  f.fail.upload = '';
  await applyCdn(f.config, f.release, plan, appOrigin);
  assert.deepEqual((await inspectCdn(f.config, f.release, appOrigin)).changes, []);
});

test('unmanaged storage or cache rules that shadow the API are identified without changing them', async t => {
  const f = await fixture(t);
  const first = { Type: 0, PatternMatchingType: 0, PatternMatches: ['*://iwant.b-cdn.net/fonts/*'] };
  const rule = { ...otherRule, Guid: 'cache-rule', ActionType: 3, ActionParameter1: '3600', TriggerMatchingType: 0, Triggers: [first] };
  f.pull.EdgeRules.push(rule);
  await inspectCdn(f.config, f.release, appOrigin);
  first.PatternMatches = ['*'];
  await assert.rejects(inspectCdn(f.config, f.release, appOrigin), /cache-rule/);
  assert.ok(f.records.every(r => r.method === 'GET'));
  rule.ActionType = 17;
  first.PatternMatchingType = 2;
  first.PatternMatches = ['*/api/*'];
  await inspectCdn(f.config, f.release, appOrigin);
});
