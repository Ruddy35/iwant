import {createHmac} from 'node:crypto';
import {STATUS_CODES} from 'node:http';
import {isDeepStrictEqual} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {ensureDatabase, inspectDatabase, issueDatabaseToken} from './database.ts';
import type {AccountRequest, DatabaseConfig, DatabaseTarget} from './database.ts';
import {configureEndpointCache, endpointOrigin, endpointRequest, inspectEndpointCache} from './magic-cache.ts';
import type {Endpoint} from './magic-cache.ts';
import {encryptReport, readReportBody} from './magic-error-report.ts';

export interface MagicConfig extends DatabaseConfig {
  apiKey: string;
  appName: string;
  appId?: string;
  registryId?: string;
  databaseToken?: string;
  telegramBotToken?: string;
  telegramBotUsername?: string;
  jevApiKey?: string;
  fetch?: typeof fetch;
}

export interface MagicRelease {image: string; version: string; commit: string}
interface Change {resource: string; field: string; from?: unknown; to?: unknown}
interface Variable {name: string; value?: string}
interface Container {
  id: string; name: string; image?: string; imageName: string; imageNamespace: string; imageDigest: string;
  imageTag: string; imageRegistryId: string; environmentVariables: Variable[]; endpoints: Endpoint[];
}
interface Application {id: string; name: string; status: string; containerTemplates: Container[]}
interface Image {imageName: string; imageNamespace: string; imageDigest: string; imageTag: string; imageRegistryId: string}

export interface MagicInspection {
  backendOrigin: string | null;
  changes: Change[];
  state: {
    appId: string | null; containerId: string | null; endpointId: string | null;
    database: DatabaseTarget; release: MagicRelease; revision: string; registryId: string;
  };
}

// ErrorDetails.errors[].message and ASP.NET validation messages can echo submitted secrets.
const validationFields = [
  'name', 'runtimeType', 'rollingUpdateFailurePolicy', 'autoScaling', 'min', 'max', 'regionSettings',
  'allowedRegionIds', 'requiredRegionIds', 'maxAllowedRegions', 'containerTemplates', 'image', 'imageName',
  'imageNamespace', 'imageTag', 'imageDigest', 'imageRegistryId', 'imagePullPolicy', 'environmentVariables', 'value',
  'endpoints', 'displayName', 'cdn', 'isSslEnabled', 'portMappings', 'containerPort', 'exposedPort',
  'volumes', 'volumeMounts', 'protocols', 'probes', 'readiness', 'httpGet', 'request', 'portNumber', 'path', 'response', 'expectedStatusCode',
];
const validationCodes = ['invalidInput', 'validationFailed', 'validationError', 'required', 'notFound', 'outOfRange', 'invalidFormat'];

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validationDetails(problem: unknown) {
  if (!record(problem)) return '';
  const labels = new Set<string>();
  function addField(field: unknown) {
    if (typeof field !== 'string') return;
    const last = field.replace(/\[\d+\]/g, '').split(/[./]/).pop()?.toLowerCase();
    const known = validationFields.find(key => key.toLowerCase() === last);
    if (known) labels.add(known);
  }
  function addCode(code: unknown) {
    if (typeof code !== 'string') return;
    const normalized = code.toLowerCase().replace(/[_-]/g, '');
    const known = validationCodes.find(key => key.toLowerCase() === normalized);
    if (known) labels.add(known);
  }
  addCode(problem.code ?? problem.ErrorKey);
  if (Array.isArray(problem.errors)) {
    for (const error of problem.errors.filter(record)) {
      addField(error.field);
      addCode(error.code);
    }
  } else if (record(problem.errors)) Object.keys(problem.errors).forEach(addField);
  return labels.size ? ` (${[...labels].join(', ')})` : '';
}

function account(config: MagicConfig): AccountRequest {
  return async <T>(path: string, method = 'GET', body?: unknown) => {
    const res = await (config.fetch ?? fetch)(`https://api.bunny.net${path}`, {
      method, redirect: 'error', signal: AbortSignal.timeout(30_000),
      headers: {Accept: 'application/json', AccessKey: config.apiKey, ...body !== undefined && {'Content-Type': 'application/json'}},
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    // A validation response can echo submitted environment variables or account secrets.
    if (!res.ok) {
      let details = '';
      const validation = res.status === 400 || res.status === 422;
      const publicKey = method === 'POST' && path === '/mc/apps' && process.env.BUNNY_ERROR_REPORT_PUBLIC_KEY;
      if (publicKey && (validation || res.status >= 500)) {
        const raw = await readReportBody(res);
        if (raw !== undefined) {
          if (validation) {
            try {details = validationDetails(JSON.parse(raw));} catch { /* A provider error can be plain text. */ }
          }
          details += encryptReport(raw, publicKey, body, [config.apiKey, config.telegramBotToken, config.jevApiKey, config.databaseToken]);
        }
      } else if (validation) {
        details = validationDetails(await res.json().catch(() => undefined));
      }
      const status = [res.status, STATUS_CODES[res.status]].filter(Boolean).join(' ');
      throw new Error(`Bunny ${method} ${path.split('?')[0]} returned HTTP ${status}${details}`);
    }
    const data = await res.text();
    try {return (data ? JSON.parse(data) : undefined) as T;}
    catch {throw new Error(`Bunny ${method} ${path.split('?')[0]} returned invalid JSON`);}
  };
}

function imageSpec(config: MagicConfig, release: MagicRelease): Image {
  const match = /^ghcr\.io\/([a-z0-9][a-z0-9._-]*)\/([a-z0-9][a-z0-9._/-]*)@(sha256:[a-f0-9]{64})$/.exec(release.image);
  if (!match || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(release.version) || !/^[a-f\d]{40}$/i.test(release.commit)) {
    throw new Error('Expected a digest-pinned GHCR image, release version and full Git commit');
  }
  return {imageNamespace: match[1], imageName: match[2], imageDigest: match[3], imageTag: `v${release.version}`, imageRegistryId: config.registryId ?? 'github'};
}

function appPath(id: string) {return `/mc/apps/${encodeURIComponent(id)}`;}
async function readApp(request: AccountRequest, id: string) {
  const app = await request<Application>(appPath(id));
  if (app.id !== id) throw new Error('Bunny returned a different application ID');
  return app;
}

async function findApp(request: AccountRequest, config: MagicConfig) {
  if (config.appId) return readApp(request, config.appId);
  const ids: string[] = [];
  const cursors = new Set<string>();
  let cursor: string | null = null;
  do {
    const query = new URLSearchParams({limit: '1000'});
    if (cursor) query.set('nextCursor', cursor);
    const page: {items: {name: string; id: string}[]; cursor?: string | null} = await request(`/mc/apps?${query}`);
    ids.push(...page.items.filter(app => app.name === config.appName).map(app => app.id));
    cursor = page.cursor ?? null;
    if (cursor && cursors.has(cursor)) throw new Error('Invalid Magic Containers pagination');
    if (cursor) cursors.add(cursor);
  } while (cursor);
  if (ids.length > 1) throw new Error('Multiple Magic apps match the configured name. Set BUNNY_APP_ID.');
  return ids.length ? readApp(request, ids[0]) : null;
}

// Quick Deploy can return separate image fields, a namespaced imageName, or a GHCR reference.
function compareImage(container: Container, image: Image) {
  const repo = `${image.imageNamespace}/${image.imageName}`;
  const namespace = container.imageNamespace?.toLowerCase();
  const digests = [];
  const tags = [];
  if (container.imageDigest) digests.push(container.imageDigest);
  if (container.imageTag) tags.push(container.imageTag);
  function parseReference(value?: string) {
    if (!value) return undefined;
    const ref = /^(?:(ghcr\.io)\/)?([a-z0-9._/-]+)(?::([a-z0-9_][a-z0-9_.-]{0,127}))?(?:@(sha256:[a-f0-9]{64}))?$/i.exec(value);
    if (!ref) return undefined;
    if (ref[3]) tags.push(ref[3]);
    if (ref[4]) digests.push(ref[4]);
    return {path: ref[2].toLowerCase(), ghcr: Boolean(ref[1])};
  }
  const name = parseReference(container.imageName);
  const full = parseReference(container.image);
  // Bunny can also expose a delivery URL here. Only Docker references carry repository identity.
  const fullMatches = !full ? !/^ghcr\.io\//i.test(container.image ?? '') :
    full.path === repo || (!full.ghcr && full.path === image.imageName);
  const nameMatches = !container.imageName || name?.path === repo || (!name?.ghcr && name?.path === image.imageName);
  const namespaceMatches = !namespace || namespace === image.imageNamespace;
  const repositoryMatches = fullMatches && nameMatches && namespaceMatches && Boolean(
    (full?.ghcr && full.path === repo) || name?.path === repo || (namespace === image.imageNamespace && name?.path === image.imageName));
  const digestMatches = digests.length > 0 && digests.every(digest =>
    digest.toLowerCase().replace(/^(?:sha256:)?([a-f0-9]{64})$/, 'sha256:$1') === image.imageDigest);
  const tagMatches = tags.length === 0 || tags.every(tag => tag === image.imageTag);
  return {repositoryMatches, digestMatches, tagMatches};
}

function getContainer(app: Application, config: MagicConfig, image: Image) {
  const [container] = app.containerTemplates;
  if (app.containerTemplates.length !== 1) throw new Error('Selected Magic app must have a single container');
  const owner = container.environmentVariables?.find(v => v.name === 'IWANT_DEPLOYMENT_OWNER');
  const registryMatches = container.imageRegistryId === (config.registryId ?? 'github');
  const sameRepo = container.imageNamespace === image.imageNamespace && container.imageName === image.imageName && registryMatches;
  if (container.name !== 'api') {
    const explicitId = config.appId === app.id;
    const namesMatch = app.name?.toLowerCase() === config.appName.toLowerCase() &&
      container.name?.toLowerCase() === config.appName.toLowerCase();
    const ownerMatches = owner?.value === config.appName;
    const ownerHidden = hidden(owner?.value);
    const {repositoryMatches, digestMatches} = compareImage(container, image);
    const registryIdentified = typeof container.imageRegistryId === 'string' && /^[a-z0-9][a-z0-9._-]{0,127}$/i.test(container.imageRegistryId);
    const strict = app.name === config.appName && container.name === app.name && ownerMatches && sameRepo && repositoryMatches;
    const recover = explicitId && namesMatch && repositoryMatches && registryIdentified &&
      (ownerMatches || ownerHidden) && ((registryMatches && ownerMatches) || digestMatches);
    if (!strict && !recover) {
      throw new Error(`Cannot adopt Quick Deploy container (explicitId=${explicitId}, namesMatch=${namesMatch}, ownerMatches=${ownerMatches}, ownerHidden=${ownerHidden}, repositoryMatches=${repositoryMatches}, registryIdentified=${registryIdentified}, registryMatches=${registryMatches}, digestMatches=${digestMatches}).`);
    }
  } else if (owner ? owner.value !== config.appName : !(config.appId && sameRepo)) {
    throw new Error('Existing Magic application belongs to another deployment. Verify the selected name and ID.');
  }
  return container;
}

function getEndpoint(container: Container) {
  const selected = container.endpoints.filter(ep => ep.displayName === 'api');
  if (selected.length > 1 || container.endpoints.length !== selected.length) {
    throw new Error('The selected API container has conflicting public endpoints');
  }
  return selected[0] as Endpoint | undefined;
}

function hidden(value: string | undefined) {
  return !value || /^(?:[*•●]+|\[?redacted\]?|\[?masked\]?|<hidden>)$/i.test(value);
}

interface EnvValue {name: string; current?: string; present: boolean; desired?: string; action: 'keep' | 'write' | 'issue' | 'require'}

function environment(config: MagicConfig, container: Container | undefined, db: DatabaseTarget, release: MagicRelease): EnvValue[] {
  const existing = new Map((container?.environmentVariables ?? []).map(v => [v.name, v.value]));
  if (existing.size !== (container?.environmentVariables?.length ?? 0)) throw new Error('Duplicate Magic container environment variables');
  if (existing.has('BUNNY_DATABASE_URL')) {
    const url = existing.get('BUNNY_DATABASE_URL');
    if (db.id === null || hidden(url) || new URL(url!).hostname !== new URL(db.url).hostname) {
      throw new Error('The existing app references another or unreadable database. Verify BUNNY_DATABASE_ID before changing the database binding.');
    }
  }
  if ([config.databaseToken, config.telegramBotToken, config.telegramBotUsername, config.jevApiKey].some(v => v === '')) throw new Error('Supplied Magic environment values must be nonempty');
  if (config.databaseToken && db.id === null) throw new Error('A supplied database token requires an existing database');
  const desired = new Map<string, string | undefined>([
    ['IWANT_DEPLOYMENT_OWNER', config.appName], ['BUNNY_DATABASE_URL', db.id === null ? undefined : db.url],
    ['BUNNY_DATABASE_TOKEN', config.databaseToken], ['TELEGRAM_BOT_TOKEN', config.telegramBotToken],
    ['TELEGRAM_BOT_USERNAME', config.telegramBotUsername], ['JEV_API_KEY', config.jevApiKey],
  ]);
  // Quick Deploy copies Docker image defaults into explicit container overrides.
  if (existing.has('IWANT_COMMIT')) desired.set('IWANT_COMMIT', release.commit);
  if (existing.has('IWANT_VERSION')) desired.set('IWANT_VERSION', release.version);
  const secretNames = ['BUNNY_DATABASE_TOKEN', 'TELEGRAM_BOT_TOKEN', 'JEV_API_KEY'];
  const supplied = secretNames.filter(name => desired.get(name) !== undefined);
  const proof = supplied.length ? createHmac('sha256', config.apiKey)
    .update(JSON.stringify([config.appName, supplied.map(name => [name, desired.get(name)])])).digest('hex') : undefined;
  if (proof) desired.set('IWANT_SECRET_REVISION', proof);
  const verified = proof !== undefined && existing.get('IWANT_SECRET_REVISION') === proof;
  const fields: EnvValue[] = [];
  for (const name of new Set([...existing.keys(), ...desired.keys()])) {
    const present = existing.has(name);
    const current = existing.get(name);
    const wanted = desired.get(name);
    let action: EnvValue['action'] = 'keep';
    const verifiedHidden = present && current !== '' && hidden(current) && verified && secretNames.includes(name);
    if (wanted !== undefined && wanted !== current && !verifiedHidden) action = 'write';
    else if (!present || current === '') {
      if (name === 'BUNNY_DATABASE_URL') action = 'write';
      if (name === 'BUNNY_DATABASE_TOKEN') action = 'issue';
      if (name === 'TELEGRAM_BOT_TOKEN' || name === 'TELEGRAM_BOT_USERNAME') action = 'require';
    }
    fields.push({name, present, current, desired: wanted, action});
  }
  // PATCH replaces the supplied environment array. A masked value cannot be round-tripped.
  if (fields.some(v => v.action !== 'keep')) {
    const oldToken = fields.find(v => v.name === 'BUNNY_DATABASE_TOKEN');
    if (oldToken?.action === 'keep' && oldToken.desired === undefined && hidden(oldToken.current)) oldToken.action = 'issue';
    const unsafe = fields.find(v => v.present && v.action === 'keep' && v.desired === undefined && hidden(v.current) && v.current !== '');
    if (unsafe) throw new Error(`Cannot preserve masked environment value ${unsafe.name} during an environment update. Supply its value or update it in the Bunny dashboard.`);
  }
  return fields;
}

function needsDeployment(status: string) {return status === 'inactive' || status === 'failing';}

async function resolveMagic(config: MagicConfig, release: MagicRelease) {
  const request = account(config);
  const image = imageSpec(config, release);
  const [db, app] = await Promise.all([inspectDatabase(request, config), findApp(request, config)]);
  if (app?.status === 'suspended') throw new Error('The selected Magic app is suspended');
  const container = app ? getContainer(app, config, image) : undefined;
  const endpoint = container && getEndpoint(container);
  const backendOrigin = endpoint ? endpointOrigin(endpoint) : null;
  const quick = container && container.name !== 'api' ? compareImage(container, image) : undefined;
  if (quick && container && !config.registryId) image.imageRegistryId = container.imageRegistryId;
  const fields = environment(config, container, db, release);
  const changes: Change[] = [];
  if (db.id === null) changes.push({resource: 'Bunny Database', field: 'create', to: db.create});
  if (!app) changes.push({resource: 'Magic app', field: 'create', to: {name: config.appName, region: config.region, replicas: 1}});
  if (app && needsDeployment(app.status)) changes.push({resource: 'Magic app', field: 'status', from: app.status, to: 'active'});
  const updateImage = !container || (quick ? !quick.digestMatches || !quick.tagMatches || container.imageRegistryId !== image.imageRegistryId :
    Object.entries(image).some(([key, val]) => container[key as keyof Image] !== val));
  if (updateImage) changes.push({resource: 'Magic container', field: 'image', ...container && {from: container.imageDigest}, to: release.image});
  for (const v of fields.filter(v => v.action !== 'keep')) {
    changes.push({resource: 'Magic environment', field: v.name, from: v.present ? 'configured' : 'absent',
      to: v.action === 'issue' ? 'issue database token' : v.action === 'require' ? 'required for apply' : 'configure'});
  }
  if (!endpoint) {
    changes.push({resource: 'Magic endpoint', field: 'create', to: {type: 'cdn', port: 8080, cache: 'disabled'}});
  } else if (app) changes.push(...await inspectEndpointCache(request, app.id, endpoint));
  // Keyed state detects credential/config drift across plan and apply without an offline token verifier.
  const revision = createHmac('sha256', config.apiKey).update(JSON.stringify({
    region: config.region, appName: config.appName, image, pullZone: endpoint?.pullZoneId,
    input: fields.map(v => [v.name, v.current, v.desired]).sort(([a], [b]) => a!.localeCompare(b!)),
  })).digest('hex');
  const inspection: MagicInspection = {backendOrigin, changes, state: {
    appId: app?.id ?? null, containerId: container?.id ?? null, endpointId: endpoint?.id ?? null, database: db, release, revision, registryId: image.imageRegistryId,
  }};
  return {request, image, app, container, endpoint, fields, updateImage, inspection};
}

export async function inspectMagic(config: MagicConfig, release: MagicRelease): Promise<MagicInspection> {
  return (await resolveMagic(config, release)).inspection;
}

async function waitFor<T>(description: string, operation: () => Promise<T | undefined | null>): Promise<T> {
  const deadline = Date.now() + 5 * 60_000;
  do {
    const value = await operation();
    if (value != null) return value;
    await delay(2500);
  } while (Date.now() < deadline);
  throw new Error(`Timed out waiting for ${description}`);
}

async function health(config: MagicConfig, origin: string, release: MagicRelease) {
  await waitFor(`healthy ${origin} release ${release.version} (${release.commit})`, async () => {
    try {
      const res = await (config.fetch ?? fetch)(`${origin}/healthz`, {
        redirect: 'error', signal: AbortSignal.timeout(7000), headers: {'Cache-Control': 'no-cache'},
      });
      if (res.ok) {
        const data = await res.json() as {ok?: boolean; version?: string; commit?: string};
        const uncached = /\bno-store\b/i.test(res.headers.get('cache-control') ?? '') &&
          !/^(?:HIT|STALE)$/i.test(res.headers.get('cdn-cache') ?? '');
        if (uncached && data.ok === true && data.version === release.version && data.commit === release.commit) return true;
      } else await res.body?.cancel();
    } catch { /* The endpoint can appear before the rollout starts serving. */ }
    return null;
  });
}

export async function applyMagic(config: MagicConfig, release: MagicRelease, inspected: MagicInspection): Promise<string> {
  const live = await resolveMagic(config, release);
  if (!isDeepStrictEqual(live.inspection, inspected)) throw new Error('Magic or Database plan changed. Generate a new plan.');
  const {request, image, container, fields} = live;
  const imageFields = {...image, image: `ghcr.io/${image.imageNamespace}/${image.imageName}:${image.imageTag}@${image.imageDigest}`};
  const missing = fields.filter(v => v.action === 'require').map(v => v.name);
  if (missing.length) throw new Error(`Missing required environment values: ${missing.join(', ')}`);
  const db = await ensureDatabase(request, live.inspection.state.database);
  const updateEnvironment = fields.some(v => v.action !== 'keep');
  const variables: Variable[] = [];
  if (updateEnvironment) {
    for (const field of fields) {
      let value = field.desired ?? field.current;
      if (field.name === 'BUNNY_DATABASE_URL') value = db.url;
      if (field.action === 'issue') value = await issueDatabaseToken(request, db.id);
      if (value !== undefined) variables.push({name: field.name, value});
    }
  }
  let appId = live.app?.id;
  if (!appId) {
    const created = await request<{id: string}>('/mc/apps', 'POST', {
      name: config.appName, runtimeType: 'shared', rollingUpdateFailurePolicy: 'rollback', autoScaling: {min: 1, max: 1},
      regionSettings: {allowedRegionIds: [config.region], requiredRegionIds: [config.region], maxAllowedRegions: 1},
      volumes: [],
      containerTemplates: [{
        name: 'api', ...imageFields,
        imagePullPolicy: 'always', environmentVariables: variables, endpoints: [endpointRequest], volumeMounts: [],
        probes: {readiness: {
          httpGet: {request: {portNumber: 8080, path: '/healthz'}},
          initialDelaySeconds: null, periodSeconds: null, timeoutSeconds: null, failureThreshold: null, successThreshold: null,
        }},
      }],
    });
    if (!created.id) throw new Error('Bunny did not return the created application ID. Inspect again before retrying.');
    appId = created.id;
  } else if (container) {
    if (live.endpoint) await configureEndpointCache(request, appId, live.endpoint);
    const path = `${appPath(appId)}/containers/${encodeURIComponent(container.id)}`;
    if (live.updateImage || updateEnvironment) {
      // Bunny exposes no conditional PATCH. Re-read immediately before replacing any environment array.
      const latest = getContainer(await readApp(request, appId), config, image);
      if (latest.id !== container.id || latest.image !== container.image || Object.keys(image).some(k => latest[k as keyof Image] !== container[k as keyof Image])
        || (updateEnvironment && !isDeepStrictEqual(latest.environmentVariables, container.environmentVariables))) {
        throw new Error('Container configuration changed during apply. Generate a new plan.');
      }
      await request(path, 'PATCH', {...live.updateImage && imageFields, ...updateEnvironment && {environmentVariables: variables}});
    }
    if (!live.endpoint) await request(`${path}/endpoints`, 'POST', endpointRequest);
    if (live.app && needsDeployment(live.app.status)) {
      const latest = await readApp(request, appId);
      if (needsDeployment(latest.status)) {
        if (getContainer(latest, config, image).id !== container.id) throw new Error('Container changed during apply. Generate a new plan.');
        await request(`${appPath(appId)}/deploy`, 'POST');
      }
    }
  }
  const id = appId;
  const endpoint = await waitFor('Magic API endpoint and release image', async () => {
    const app = await readApp(request, id);
    const current = getContainer(app, config, image);
    if (live.updateImage) {
      const {repositoryMatches, digestMatches, tagMatches} = compareImage(current, image);
      if (!repositoryMatches || !digestMatches || !tagMatches || current.imageRegistryId !== image.imageRegistryId) return null;
    }
    const ep = getEndpoint(current);
    return ep?.publicHost && ep.pullZoneId ? ep : null;
  });
  const origin = endpointOrigin(endpoint);
  await configureEndpointCache(request, appId, endpoint);
  await health(config, origin, release);
  return origin;
}
