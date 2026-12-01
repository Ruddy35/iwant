import assert from 'node:assert/strict';
import {test} from 'node:test';
import {applyMagic, inspectMagic} from '../scripts/bunny/magic.ts';
import type {MagicConfig} from '../scripts/bunny/magic.ts';

const release = {image: `ghcr.io/owner/iwant@sha256:${'a'.repeat(64)}`, version: '0.5.0', commit: 'b'.repeat(40)};
const db = {Id: 'db-1', Name: 'iwant', Url: 'libsql://example.lite.bunnydb.net', BlockReads: false, BlockWrites: false};
const endpoint = {
  id: 'ep-1', displayName: 'api', type: 'cdn', isSslEnabled: false,
  publicHost: 'mc-example.bunny.run', pullZoneId: '532', portMappings: [{containerPort: 8080, protocols: ['tcp']}],
};
interface Template {
  id: string; name: string; imageDigest: string; imageTag: string; endpoints: typeof endpoint[];
  environmentVariables: {name: string; value: string}[];
}

function fixture() {
  const requests: {method: string; path: string; body?: unknown}[] = [];
  const state = {
    db: null as typeof db | null,
    app: null as {id: string; name: string; containerTemplates: Template[]; status: string} | null,
    zone: {MagicContainersAppId: 'app-1', MagicContainersEndpointId: 'ep-1',
      CacheControlMaxAgeOverride: -1, CacheControlPublicMaxAgeOverride: -1, EdgeRules: null as unknown[] | null,
      CacheErrorResponses: false, IgnoreQueryStrings: true, EnableRequestCoalescing: true, UseStaleWhileOffline: false, UseStaleWhileUpdating: false, BlockPostRequests: false},
  };
  const config: MagicConfig = {
    apiKey: 'account-secret-value', databaseName: 'iwant', region: 'DE', appName: 'iwant-api',
    telegramBotToken: 'telegram-secret-value', telegramBotUsername: 'iwant_bot', jevApiKey: 'jev-secret-value',
  };
  config.fetch = async (url, init) => {
    const u = new URL(String(url));
    const path = u.pathname;
    const method = init?.method ?? 'GET';
    const body = init?.body && JSON.parse(String(init.body));
    const headers = new Headers(init?.headers);
    requests.push({method, path, body});
    function result(data?: unknown) {return new Response(data === undefined ? '' : JSON.stringify(data));}
    if (u.hostname !== 'api.bunny.net') {
      assert.equal(headers.has('AccessKey'), false);
      assert.equal(path, '/healthz');
      assert.equal(state.zone.CacheControlMaxAgeOverride, 0);
      return Response.json({ok: true, version: release.version, commit: release.commit}, {headers: {'Cache-Control': 'no-store'}});
    }
    assert.equal(init?.redirect, 'error');
    assert.equal(headers.get('AccessKey'), 'account-secret-value');
    if (path === '/database/v3/config') return result({PrimaryRegions: [{Id: 'DE'}], StorageRegionAvailable: [{Id: 'eu-west-1'}]});
    if (path === '/database/v3/databases' && method === 'GET') return result({Items: state.db ? [state.db] : [], CurrentPage: 1, HasMoreItems: false});
    if (path === '/database/v3/databases' && method === 'POST') {
      assert.deepEqual(body, {Name: 'iwant', StorageRegion: 'eu-west-1', PrimaryRegions: ['DE'], ReplicasRegions: []});
      state.db = db;
      return result({DbId: db.Id});
    }
    if (path === '/database/v3/databases/db-1' && method === 'GET') return result({Db: state.db});
    if (path === '/database/v3/databases/db-1/auth/generate' && method === 'PUT') {
      assert.deepEqual(body, {Authorization: 'full-access'});
      return result({Token: 'new-db-secret-value'});
    }
    if (path === '/mc/apps' && method === 'GET') return result({items: state.app ? [state.app] : []});
    if (path === '/mc/apps' && method === 'POST') {
      const [template] = body.containerTemplates;
      assert.deepEqual(template.endpoints[0].cdn.portMappings, [{containerPort: 8080}]);
      state.app = {id: 'app-1', name: body.name, status: 'active', containerTemplates: [{...template, id: 'api-1', endpoints: [endpoint]}]};
      return result({id: state.app.id});
    }
    if (path === '/mc/apps/app-1' && method === 'GET') return result(state.app);
    if (path === '/mc/apps/app-1/containers/api-1' && method === 'PATCH') {
      Object.assign(state.app!.containerTemplates[0], body);
      return result(state.app!.containerTemplates[0]);
    }
    if (path === '/mc/apps/app-1/containers/api-1/endpoints' && method === 'POST') {
      assert.deepEqual(body.cdn.portMappings, [{containerPort: 8080}]);
      state.app!.containerTemplates[0].endpoints = [endpoint];
      return result(endpoint);
    }
    if (path === '/pullzone/532' && method === 'GET') return result(state.zone);
    if (path === '/pullzone/532' && method === 'POST') {Object.assign(state.zone, body); return result();}
    if (path === '/pullzone/532/purgeCache' && method === 'POST') return result();
    throw new Error(`Unexpected ${method} ${path}`);
  };
  async function deploy() {return applyMagic(config, release, await inspectMagic(config, release));}
  return {config, state, requests, deploy};
}

test('first deployment plans without writes, issues a database-only token, disables cache and converges', async () => {
  const {config, state, requests} = fixture();
  const plan = await inspectMagic(config, release);
  assert.ok(requests.every(r => r.method === 'GET'));
  assert.equal(plan.backendOrigin, null);
  assert.doesNotMatch(JSON.stringify(plan), /secret-value/);
  assert.equal(await applyMagic(config, release, JSON.parse(JSON.stringify(plan))), 'https://mc-example.bunny.run');
  const template = state.app!.containerTemplates[0];
  assert.deepEqual(template.environmentVariables.find(v => v.name === 'BUNNY_DATABASE_TOKEN')?.value, 'new-db-secret-value');
  assert.equal(template.imageDigest, release.image.split('@')[1]);
  const second = await inspectMagic(config, release);
  assert.deepEqual(second.changes, []);
  assert.doesNotMatch(JSON.stringify(second), /secret-value/);
  requests.length = 0;
  await applyMagic(config, release, second);
  assert.ok(requests.every(r => r.method === 'GET'));
});

test('restoring a missing CDN endpoint also omits Anycast-only port mapping fields', async () => {
  const {state, deploy} = fixture();
  await deploy();
  state.app!.containerTemplates[0].endpoints = [];
  assert.equal(await deploy(), 'https://mc-example.bunny.run');
});

test('an image rollout preserves masked and unmanaged variables and settings', async () => {
  const {config, state, requests, deploy} = fixture();
  await deploy();
  const template = state.app!.containerTemplates[0];
  template.imageDigest = 'sha256:' + '1'.repeat(64);
  template.environmentVariables.push({name: 'CUSTOM_PASSWORD', value: '***'});
  template.environmentVariables.find(v => v.name === 'TELEGRAM_BOT_TOKEN')!.value = '***';
  requests.length = 0;
  await deploy();
  const patches = requests.filter(r => r.method !== 'GET');
  assert.equal(patches.length, 1);
  assert.equal(patches[0].method, 'PATCH');
  assert.equal(Object.hasOwn(patches[0].body as object, 'environmentVariables'), false);
  config.jevApiKey = 'changed-secret-value';
  await assert.rejects(inspectMagic(config, release), /Cannot preserve masked environment value CUSTOM_PASSWORD/);
});

test('database rebind, app name collision, cache conflict and changed approval each stop mutation', async () => {
  const {config, state, requests, deploy} = fixture();
  await deploy();
  requests.length = 0;
  const approved = await inspectMagic(config, release);
  const vars = state.app!.containerTemplates[0].environmentVariables;
  vars.find(v => v.name === 'BUNNY_DATABASE_URL')!.value = 'libsql://another.lite.bunnydb.net';
  await assert.rejects(applyMagic(config, release, approved), /another or unreadable database/);
  vars.find(v => v.name === 'BUNNY_DATABASE_URL')!.value = db.Url;
  const owner = vars.find(v => v.name === 'IWANT_DEPLOYMENT_OWNER')!;
  owner.value = 'other-project';
  await assert.rejects(applyMagic(config, release, approved), /another deployment/);
  owner.value = config.appName;
  state.zone.EdgeRules = [{Enabled: true, ActionType: 'ForceSSL', ExtraActions: [{ActionType: 3}]}];
  await assert.rejects(applyMagic(config, release, approved), /override the uncached origin/);
  state.zone.EdgeRules = [];
  config.telegramBotToken = 'changed-secret-value';
  await assert.rejects(applyMagic(config, release, approved), /plan changed/);
  assert.ok(requests.every(r => r.method === 'GET'));
});

test('missing Telegram configuration never creates paid resources', async () => {
  const {config, requests, deploy} = fixture();
  delete config.telegramBotToken;
  await assert.rejects(deploy(), /Missing required environment values: TELEGRAM_BOT_TOKEN/);
  assert.ok(requests.every(r => r.method === 'GET'));
});

test('HTTP validation errors leave all submitted secrets out of diagnostics', async () => {
  const {config} = fixture();
  config.fetch = async () => new Response('server echoed telegram-secret-value', {status: 403, statusText: 'Forbidden'});
  await assert.rejects(inspectMagic(config, release), error => {
    assert.match(String(error), /HTTP 403 Forbidden/);
    assert.doesNotMatch(String(error), /secret-value/);
    return true;
  });
});

test('create validation reports only recognized field names and error codes', async () => {
  const {config, deploy} = fixture();
  const original = config.fetch!;
  config.fetch = async (url, init) => {
    if (new URL(String(url)).pathname === '/mc/apps' && init?.method === 'POST') {
      return Response.json({
        title: 'telegram-secret-value', detail: 'new-db-secret-value', code: 'VALIDATION_FAILED',
        errors: [
          {field: 'ContainerTemplates[0].Endpoints[0].Cdn.PortMappings[0].Protocols', message: 'account-secret-value'},
          {field: 'nested.arbitrary-secret-value', code: 'unrecognized-secret-value', message: 'jev-secret-value'},
        ],
      }, {status: 400, statusText: 'custom-secret-value'});
    }
    return original(url, init);
  };
  await assert.rejects(deploy(), {message: 'Bunny POST /mc/apps returned HTTP 400 Bad Request (validationFailed, protocols)'});
});

test('a retry after an ambiguous application creation response reuses the database and token', async () => {
  const {config, requests, deploy} = fixture();
  const original = config.fetch!;
  let interrupted = false;
  config.fetch = async (url, init) => {
    const response = await original(url, init);
    if (!interrupted && init?.method === 'POST' && new URL(String(url)).pathname === '/mc/apps') {
      interrupted = true;
      return new Response(null, {status: 503});
    }
    return response;
  };
  await assert.rejects(deploy(), /HTTP 503/);
  assert.equal(await deploy(), 'https://mc-example.bunny.run');
  assert.equal(requests.filter(r => r.path === '/database/v3/databases' && r.method === 'POST').length, 1);
  assert.equal(requests.filter(r => r.path.endsWith('/auth/generate')).length, 1);
  assert.equal(requests.filter(r => r.path === '/mc/apps' && r.method === 'POST').length, 1);
});

test('waits through a stale health response reporting a different commit', async () => {
  const {config, deploy} = fixture();
  const original = config.fetch!;
  let probes = 0;
  config.fetch = async (url, init) => {
    if (new URL(String(url)).pathname === '/healthz' && ++probes === 1) {
      return Response.json({ok: true, version: release.version, commit: 'old'}, {headers: {'Cache-Control': 'no-store'}});
    }
    return original(url, init);
  };
  await deploy();
  assert.equal(probes, 2);
});
