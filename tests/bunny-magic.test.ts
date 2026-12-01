import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {constants, createDecipheriv, generateKeyPairSync, privateDecrypt} from 'node:crypto';
import {applyMagic, inspectMagic} from '../scripts/bunny/magic.ts';
import type {MagicConfig} from '../scripts/bunny/magic.ts';

const release = {image: `ghcr.io/owner/iwant@sha256:${'a'.repeat(64)}`, version: '0.5.0', commit: 'b'.repeat(40)};
const db = {Id: 'db-1', Name: 'iwant', Url: 'libsql://example.lite.bunnydb.net', BlockReads: false, BlockWrites: false};
const endpoint = {
  id: 'ep-1', displayName: 'api', type: 'cdn', isSslEnabled: false,
  publicHost: 'mc-example.bunny.run', pullZoneId: '532', portMappings: [{containerPort: 8080, protocols: ['tcp']}],
};
interface Template {
  id: string; name: string; image?: string; imageDigest: string; imageTag: string; endpoints: typeof endpoint[];
  imageName: string; imageNamespace: string; imageRegistryId: string;
  environmentVariables: {name: string; value: string}[];
}

function fixture() {
  const requests: {method: string; path: string; body?: unknown}[] = [];
  const state = {
    db: null as typeof db | null,
    app: null as {id: string; name: string; containerTemplates: Template[]; status: string} | null,
    zone: {MagicContainersAppId: 'app-1', MagicContainersEndpointId: 'ep-1',
      CacheControlMaxAgeOverride: -1, CacheControlPublicMaxAgeOverride: -1, EdgeRules: null as Record<string, unknown>[] | null,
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
      const header = state.zone.EdgeRules?.find(r => r.Enabled && r.ActionType === 25)?.ActionParameter1;
      return Response.json({ok: true, version: release.version, commit: release.commit}, {
        headers: {'Cache-Control': typeof header === 'string' ? header : 'no-cache', 'CDN-Cache': 'BYPASS'},
      });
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
      assert.deepEqual(body.regionSettings, {allowedRegionIds: ['DE'], requiredRegionIds: ['DE'], maxAllowedRegions: 1});
      assert.deepEqual(body.autoScaling, {min: 1, max: 1});
      assert.equal(body.rollingUpdateFailurePolicy, 'rollback');
      assert.deepEqual(body.volumes, []);
      assert.deepEqual(template.volumeMounts, []);
      assert.equal(template.image, `ghcr.io/owner/iwant:v0.5.0@sha256:${'a'.repeat(64)}`);
      assert.equal(template.imagePullPolicy, 'always');
      assert.deepEqual(template.probes.readiness, {
        httpGet: {request: {portNumber: 8080, path: '/healthz'}},
        initialDelaySeconds: null, periodSeconds: null, timeoutSeconds: null, failureThreshold: null, successThreshold: null,
      });
      assert.deepEqual(template.endpoints[0].cdn.portMappings, [{containerPort: 8080}]);
      state.app = {id: 'app-1', name: body.name, status: 'active', containerTemplates: [{...template, id: 'api-1', endpoints: [endpoint]}]};
      return result({id: state.app.id});
    }
    if (path === '/mc/apps/app-1' && method === 'GET') return result(state.app);
    if (path === '/mc/apps/app-1/deploy' && method === 'POST') {
      state.app!.status = 'active';
      return result();
    }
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
    if (path === '/pullzone/532/edgerules/addOrUpdate' && method === 'POST') {
      state.zone.EdgeRules ??= [];
      const existing = state.zone.EdgeRules.find(r => r.Guid === body.Guid && body.Guid);
      if (existing) Object.assign(existing, body);
      else state.zone.EdgeRules.push({...body, Guid: 'magic-no-store'});
      return result();
    }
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

function quickDeployFixture() {
  const f = fixture();
  f.config.appName = 'iwant';
  f.state.db = db;
  const container: Template = {
    id: 'api-1', name: 'iwant', imageName: 'iwant', imageNamespace: 'owner', imageRegistryId: 'github',
    imageTag: 'v0.5.0', imageDigest: '', endpoints: [endpoint],
    environmentVariables: [{name: 'IWANT_DEPLOYMENT_OWNER', value: 'iwant'}],
  };
  f.state.app = {id: 'app-1', name: 'iwant', status: 'active', containerTemplates: [container]};
  return {...f, container};
}

test('Quick Deploy adopts an owned app-named container, pins its image and reuses its endpoint', async () => {
  const {config, container, requests, deploy} = quickDeployFixture();
  assert.equal(await deploy(), 'https://mc-example.bunny.run');
  assert.equal(container.imageDigest, release.image.split('@')[1]);
  assert.ok(container.environmentVariables.some(v => v.name === 'BUNNY_DATABASE_TOKEN'));
  assert.deepEqual(requests.filter(r => r.path.startsWith('/mc/') && r.method !== 'GET')
    .map(r => [r.method, r.path]), [['PATCH', '/mc/apps/app-1/containers/api-1']]);
  assert.deepEqual((await inspectMagic(config, release)).changes, []);
});

test('Magic plans the client cache header, creates it once and repairs drift by GUID', async () => {
  const {config, state, requests, deploy} = quickDeployFixture();
  const unrelated = {Description: 'operator SSL', Guid: 'operator', Enabled: true, ActionType: 0};
  state.zone.EdgeRules = [unrelated];
  const plan = await inspectMagic(config, release);
  const change = plan.changes.find(c => c.field === 'IWant / Magic API no-store');
  const desired = {
    Description: 'IWant / Magic API no-store', Enabled: true, ActionType: 25, ActionParameter1: 'private, no-store, max-age=0',
    TriggerMatchingType: 0, Triggers: [{Type: 0, PatternMatchingType: 0, PatternMatches: ['*://*/*']}], ExtraActions: [],
  };
  assert.deepEqual(change, {resource: 'Magic endpoint edge rule', field: desired.Description, from: null, to: desired});
  assert.ok(requests.every(r => r.method === 'GET'));
  await applyMagic(config, release, JSON.parse(JSON.stringify(plan)));
  const managed = state.zone.EdgeRules[1];
  assert.deepEqual(managed, {...desired, Guid: 'magic-no-store'});
  Object.assign(managed, {ActionParameter1: 'operator-secret-value', OrderIndex: 2});
  const repair = await inspectMagic(config, release);
  assert.equal(repair.changes.length, 1);
  assert.doesNotMatch(JSON.stringify(repair), /operator-secret-value/);
  requests.length = 0;
  await applyMagic(config, release, JSON.parse(JSON.stringify(repair)));
  assert.deepEqual(requests.filter(r => r.method !== 'GET').map(r => r.path), ['/pullzone/532/edgerules/addOrUpdate', '/pullzone/532/purgeCache']);
  assert.deepEqual(state.zone.EdgeRules, [unrelated, {...desired, Guid: 'magic-no-store', OrderIndex: 2}]);

  // The dashboard includes a list position and empty optional fields in its response.
  Object.assign(managed, {
    OrderIndex: 2, ExtraActions: null, ActionParameter2: '', ActionParameter3: null, TriggerMatchingType: 1,
    Triggers: [{Type: 0, PatternMatchingType: 1, PatternMatches: ['*://*/*'], Parameter1: null}],
  });
  requests.length = 0;
  await deploy();
  assert.ok(requests.every(r => r.method === 'GET'));
});

test('ambiguous and conflicting Magic edge rules stop the plan before any write', async () => {
  const {config, state, requests, deploy} = fixture();
  await deploy();
  requests.length = 0;
  const [rule] = state.zone.EdgeRules!;
  state.zone.EdgeRules = [rule, {...rule, Guid: 'duplicate'}];
  await assert.rejects(inspectMagic(config, release), /Ambiguous managed/);
  state.zone.EdgeRules = [{...rule, Guid: null}];
  await assert.rejects(inspectMagic(config, release), /Ambiguous managed/);
  state.zone.EdgeRules = [{...rule, ReadOnly: true, Enabled: false}];
  await assert.rejects(inspectMagic(config, release), /read-only/);
  state.zone.EdgeRules = [rule, {Description: 'operator', Enabled: true, ActionType: 0, ExtraActions: [{ActionType: 'RemoveBrowserCacheResponseHeader'}]}];
  await assert.rejects(inspectMagic(config, release), /override the uncached origin/);
  assert.ok(requests.every(r => r.method === 'GET'));
});

test('Magic verifies the rule after Bunny accepts the request', async () => {
  const {config, deploy} = quickDeployFixture();
  const fetch = config.fetch!;
  config.fetch = (url, init) => String(url).endsWith('/edgerules/addOrUpdate')
    ? Promise.resolve(new Response()) : fetch(url, init);
  await assert.rejects(deploy(), /did not confirm the API endpoint cache settings/);
});

test('explicit Quick Deploy recovery verifies the digest, restores ownership and preserves the registry', async t => {
  for (const representation of ['split', 'combined', 'full', 'deliveryUrl', 'bareName']) {
    await t.test(representation, async () => {
      const {state, config, container, requests, deploy} = quickDeployFixture();
      config.appId = state.app!.id;
      state.app!.name = 'IWant';
      container.imageRegistryId = 'Github-Public-id';
      container.imageDigest = 'a'.repeat(64);
      container.imageNamespace = ['full', 'combined'].includes(representation) ? '' : 'Owner';
      container.imageName = representation === 'full' ? '' : representation === 'combined' ? 'Owner/IWant:v0.5.0' : 'IWANT';
      if (representation === 'deliveryUrl') container.image = 'https://images.example.com/provider/path';
      if (representation === 'bareName') container.image = 'iwant';
      if (representation === 'full') {
        container.image = `ghcr.io/Owner/IWant:v0.5.0@${release.image.split('@')[1]}`;
        container.imageDigest = '';
      }
      container.environmentVariables = representation === 'split' ? [] : [{name: 'IWANT_DEPLOYMENT_OWNER', value: '***'}];
      const plan = await inspectMagic(config, release);
      assert.equal(plan.state.registryId, 'Github-Public-id');
      assert.ok(plan.changes.some(change => change.field === 'IWANT_DEPLOYMENT_OWNER'));
      assert.ok(!plan.changes.some(change => change.field === 'image'));
      await deploy();
      for (const patch of requests.filter(r => r.method === 'PATCH')) {
        assert.deepEqual(Object.keys(patch.body as object), ['environmentVariables']);
      }
      assert.deepEqual((await inspectMagic(config, release)).changes, []);
    });
  }
});

test('subsequent Quick Deploy rollout updates existing image defaults and keeps operator variables', async () => {
  const {config, state, container, deploy, requests} = quickDeployFixture();
  config.appId = state.app!.id;
  container.imageRegistryId = 'registry-id';
  container.imageDigest = release.image.split('@')[1];
  const previousRef = `ghcr.io/owner/iwant:v${release.version}@${container.imageDigest}`;
  container.image = previousRef;
  container.environmentVariables.push(
    {name: 'IWANT_COMMIT', value: release.commit}, {name: 'IWANT_VERSION', value: release.version},
    {name: 'PORT', value: '8080'}, {name: 'NODE_ENV', value: 'production'}, {name: 'CUSTOM', value: 'custom-value'},
  );
  config.registryId = (await inspectMagic(config, release)).state.registryId;
  await deploy();
  const next = {image: release.image.replace('a'.repeat(64), 'c'.repeat(64)), version: '0.5.1', commit: 'd'.repeat(40)};
  const fetch = config.fetch!;
  let patched = false;
  let templateReads = 0;
  let readsAtHealth = 0;
  config.fetch = async (url, init) => {
    const path = new URL(String(url)).pathname;
    if (path === '/healthz') {
      readsAtHealth = templateReads;
      return Response.json({ok: true, version: next.version, commit: next.commit}, {headers: {'Cache-Control': 'no-store'}});
    }
    const response = await fetch(url, init);
    if (init?.method === 'PATCH') patched = true;
    if (patched && path === '/mc/apps/app-1' && ++templateReads === 1) {
      // Split fields have propagated while the full image reference still points to the old release.
      const app = await response.json() as NonNullable<typeof state.app>;
      app.containerTemplates[0].image = previousRef;
      return Response.json(app);
    }
    return response;
  };
  requests.length = 0;
  const plan = await inspectMagic(config, next);
  assert.deepEqual(plan.changes.map(c => c.field), ['image', 'IWANT_COMMIT', 'IWANT_VERSION']);
  await applyMagic(config, next, plan);
  assert.equal(container.image, `ghcr.io/owner/iwant:v${next.version}@${next.image.split('@')[1]}`);
  assert.equal(readsAtHealth, 2);
  assert.equal(container.imageRegistryId, 'registry-id');
  const vars = Object.fromEntries(container.environmentVariables.map(v => [v.name, v.value]));
  assert.deepEqual([vars.IWANT_COMMIT, vars.IWANT_VERSION, vars.PORT, vars.NODE_ENV, vars.CUSTOM],
    [next.commit, next.version, '8080', 'production', 'custom-value']);
  assert.deepEqual((await inspectMagic(config, next)).changes, []);
});

test('Quick Deploy recovery requires an exact ID and consistent image and ownership evidence', async t => {
  for (const [reason, change] of [
    ['name discovery', f => {delete f.config.appId;}],
    ['other app ID', f => {f.state.app!.id = 'another';}],
    ['visible owner conflict', f => {f.container.environmentVariables[0].value = 'private-other-owner';}],
    ['external registry host', f => {f.container.image = 'external.example/owner/iwant';}],
    ['conflicting image reference', f => {f.container.image = 'ghcr.io/private-other-repository';}],
    ['conflicting split image name', f => {f.container.image = release.image; f.container.imageName = 'other';}],
    ['conflicting digest', f => {f.container.image = release.image.replace('a'.repeat(64), 'b'.repeat(64));}],
    ['mutable image', f => {f.container.imageDigest = ''; f.container.image = 'ghcr.io/owner/iwant:latest';}],
    ['unconfirmed image namespace', f => {f.container.imageNamespace = ''; f.container.image = 'owner/iwant';}],
  ] satisfies [string, (f: ReturnType<typeof quickDeployFixture>) => void][]) {
    await t.test(reason, async () => {
      const f = quickDeployFixture();
      f.config.appId = f.state.app!.id;
      f.container.imageRegistryId = 'registry-id';
      f.container.imageDigest = release.image.split('@')[1];
      change(f);
      await assert.rejects(f.deploy(), error => {
        assert.match(String(error), /Cannot adopt Quick Deploy container|different application ID/);
        assert.doesNotMatch(String(error), /private-other-|registry-id|sha256:/);
        return true;
      });
      assert.ok(f.requests.every(r => r.method === 'GET'));
    });
  }
});

test('a failing app is redeployed after its environment patch only when the latest status still requires it', async t => {
  for (const status of ['failing', 'inactive', 'progressing', 'active']) {
    await t.test(status, async () => {
      const {state, config, requests} = quickDeployFixture();
      state.app!.status = 'failing';
      const fetch = config.fetch!;
      config.fetch = async (url, init) => {
        const response = await fetch(url, init);
        if (init?.method === 'PATCH') state.app!.status = status;
        return response;
      };
      const plan = await inspectMagic(config, release);
      assert.ok(plan.changes.some(c => c.resource === 'Magic app' && c.from === 'failing' && c.to === 'active'));
      assert.equal(await applyMagic(config, release, plan), 'https://mc-example.bunny.run');
      const writes = requests.filter(r => r.path.startsWith('/mc/') && r.method !== 'GET').map(r => r.path);
      const patch = '/mc/apps/app-1/containers/api-1';
      assert.deepEqual(writes, ['failing', 'inactive'].includes(status) ? [patch, '/mc/apps/app-1/deploy'] : [patch]);
    });
  }
});

test('Quick Deploy rejects name, owner, repository, template and endpoint conflicts even with an explicit app ID', async t => {
  for (const [reason, change, error] of [
    ['wrong app name', f => {f.state.app!.name = 'another';}, /Cannot adopt/],
    ['wrong container name', f => {f.container.name = 'web';}, /Cannot adopt/],
    ['missing owner', f => {f.container.environmentVariables = [];}, /Cannot adopt/],
    ['different owner', f => {f.container.environmentVariables[0].value = 'another';}, /Cannot adopt/],
    ['different image name', f => {f.container.imageName = 'another';}, /Cannot adopt/],
    ['different image namespace', f => {f.container.imageNamespace = 'another';}, /Cannot adopt/],
    ['different registry', f => {f.container.imageRegistryId = 'another';}, /Cannot adopt/],
    ['multiple containers', f => {f.state.app!.containerTemplates.push(f.container);}, /single container/],
    ['unrelated endpoint', f => {f.container.endpoints = [{...endpoint, displayName: 'web'}];}, /conflicting public endpoints/],
  ] satisfies [string, (f: ReturnType<typeof quickDeployFixture>) => void, RegExp][]) {
    await t.test(reason, async () => {
      const f = quickDeployFixture();
      f.config.appId = f.state.app!.id;
      change(f);
      await assert.rejects(f.deploy(), error);
      assert.ok(f.requests.every(r => r.method === 'GET'));
    });
  }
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
  assert.equal(Object.hasOwn(patches[0].body as object, 'imagePullPolicy'), false);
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

function reportKey(t: TestContext, value?: string) {
  const original = process.env.BUNNY_ERROR_REPORT_PUBLIC_KEY;
  if (value === undefined) delete process.env.BUNNY_ERROR_REPORT_PUBLIC_KEY;
  else process.env.BUNNY_ERROR_REPORT_PUBLIC_KEY = value;
  t.after(() => {
    if (original === undefined) delete process.env.BUNNY_ERROR_REPORT_PUBLIC_KEY;
    else process.env.BUNNY_ERROR_REPORT_PUBLIC_KEY = original;
  });
}

test('create validation reports only recognized field names and error codes', async t => {
  reportKey(t);
  const {config, deploy} = fixture();
  const original = config.fetch!;
  config.fetch = async (url, init) => {
    if (new URL(String(url)).pathname === '/mc/apps' && init?.method === 'POST') {
      return Response.json({
        title: 'telegram-secret-value', detail: 'new-db-secret-value', code: 'VALIDATION_FAILED',
        errors: [
          {field: 'ContainerTemplates[0].Endpoints[0].Cdn.PortMappings[0].Protocols', message: 'account-secret-value'},
          {field: 'containerTemplates[0].imagePullPolicy', message: 'The field ImagePullPolicy is invalid.'},
          {field: 'nested.arbitrary-secret-value', code: 'unrecognized-secret-value', message: 'jev-secret-value'},
        ],
      }, {status: 400, statusText: 'custom-secret-value'});
    }
    return original(url, init);
  };
  await assert.rejects(deploy(), {message: 'Bunny POST /mc/apps returned HTTP 400 Bad Request (validationFailed, protocols, imagePullPolicy)'});
});

for (const status of [422, 500]) {
  test(`opt-in create diagnostics encrypt HTTP ${status} bodies after redacting submitted credentials`, async t => {
    const {publicKey, privateKey} = generateKeyPairSync('rsa', {modulusLength: 2048});
    reportKey(t, publicKey.export({format: 'der', type: 'spki'}).toString('base64'));
    const {config, deploy} = fixture();
    const original = config.fetch!;
    config.fetch = async (url, init) => {
      if (new URL(String(url)).pathname === '/mc/apps' && init?.method === 'POST') {
        return new Response('Invalid replica group. Echoed account-secret-value, new-db-secret-value and iwant_bot.', {
          status, headers: {'X-Private': 'private-header'},
        });
      }
      return original(url, init);
    };
    await assert.rejects(deploy(), error => {
      assert.ok(error instanceof Error);
      const match = /^Bunny POST \/mc\/apps returned HTTP (?:422|500) [^\n]+\nBunny encrypted validation response: ([A-Za-z0-9_-]+)$/.exec(error.message);
      assert.ok(match);
      assert.doesNotMatch(error.message, /replica group|secret-value|iwant_bot|private-header/);
      const envelope = Buffer.from(match[1], 'base64url');
      const endKey = 2 + envelope.readUInt16BE();
      const key = privateDecrypt({key: privateKey, oaepHash: 'sha256', padding: constants.RSA_PKCS1_OAEP_PADDING}, envelope.subarray(2, endKey));
      const cipher = createDecipheriv('aes-256-gcm', key, envelope.subarray(endKey, endKey + 12));
      cipher.setAuthTag(envelope.subarray(endKey + 12, endKey + 28));
      const plaintext = Buffer.concat([cipher.update(envelope.subarray(endKey + 28)), cipher.final()]);
      assert.equal(plaintext.toString(), 'Invalid replica group. Echoed [redacted], [redacted] and [redacted].');
      return true;
    });
  });
}

test('diagnostic reports skip oversized bodies and validation failures on other requests', async t => {
  const {publicKey} = generateKeyPairSync('rsa', {modulusLength: 2048});
  reportKey(t, publicKey.export({format: 'der', type: 'spki'}).toString('base64'));
  const {config, deploy} = fixture();
  const original = config.fetch!;
  config.fetch = async (url, init) => {
    if (new URL(String(url)).pathname === '/mc/apps' && init?.method === 'POST') {
      return new Response('x'.repeat(8193), {status: 400});
    }
    return original(url, init);
  };
  await assert.rejects(deploy(), {message: 'Bunny POST /mc/apps returned HTTP 400 Bad Request'});
  config.fetch = async () => new Response('private validation message', {status: 400});
  await assert.rejects(inspectMagic(config, release), error => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /^Bunny GET \S+ returned HTTP 400 Bad Request$/);
    return true;
  });
});

test('an invalid diagnostic key preserves the standard validation error', async t => {
  reportKey(t, 'not-a-valid-key');
  const {config, deploy} = fixture();
  const original = config.fetch!;
  config.fetch = async (url, init) => {
    if (new URL(String(url)).pathname === '/mc/apps' && init?.method === 'POST') {
      return Response.json({code: 'required', detail: 'telegram-secret-value'}, {status: 400});
    }
    return original(url, init);
  };
  await assert.rejects(deploy(), {message: 'Bunny POST /mc/apps returned HTTP 400 Bad Request (required)'});
});

test('a retry after an ambiguous application creation response reuses the database and token', async t => {
  reportKey(t);
  const {config, requests, deploy} = fixture();
  const original = config.fetch!;
  let interrupted = false;
  config.fetch = async (url, init) => {
    const response = await original(url, init);
    if (!interrupted && init?.method === 'POST' && new URL(String(url)).pathname === '/mc/apps') {
      interrupted = true;
      return new Response('server echoed telegram-secret-value', {status: 503});
    }
    return response;
  };
  await assert.rejects(deploy(), {message: 'Bunny POST /mc/apps returned HTTP 503 Service Unavailable'});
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
