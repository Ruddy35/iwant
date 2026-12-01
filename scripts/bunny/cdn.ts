import { isDeepStrictEqual } from 'node:util';
import { digest, inspectFiles, isEntry, isImmutable, storageAccess, uploadFile } from './storage.ts';
import type { StorageFile, StorageZone } from './storage.ts';

export interface CdnConfig {
  apiKey: string;
  pullZoneId: number;
  storageZoneId: number;
  publicUrl?: string;
  storagePassword?: string;
  fetch?: typeof fetch;
}
interface Release { distDir: string }
interface Action { ActionType: number; ActionParameter1?: string; ActionParameter2?: string; ActionParameter3?: string }
interface Trigger { Type: number; PatternMatchingType: number; PatternMatches: string[]; Parameter1?: string }
interface Rule extends Action {
  Description: string;
  Guid?: string;
  Enabled: boolean;
  TriggerMatchingType: number;
  Triggers: Trigger[];
  ExtraActions?: Action[];
  OrderIndex?: number;
}
interface PullZone {
  Id: number;
  Hostnames: { Value: string; IsSystemHostname: boolean }[];
  EdgeRules: Rule[];
  OriginType: number;
  StorageZoneId: number;
  BlockRootPathAccess: boolean;
  BlockPostRequests: boolean;
  IgnoreQueryStrings: boolean;
  VerifyOriginSSL: boolean;
  EnableCountryCodeVary?: boolean;
  EnableHostnameVary?: boolean;
  CacheKeyHeaders?: string;
  PermaCacheStorageZoneId?: number;
}
type Settings = Pick<PullZone, 'OriginType' | 'StorageZoneId' | 'BlockRootPathAccess' | 'BlockPostRequests' | 'IgnoreQueryStrings' | 'VerifyOriginSSL'>;
interface Change { resource: string; field: string; from?: unknown; to?: unknown }
export interface CdnInspection {
  publicUrl: string;
  changes: Change[];
  state: {
    backendOrigin: string | null;
    settings: Partial<Settings>;
    rules: { description: string; guid?: string }[];
    hostnames: string[];
    files: StorageFile[];
    purge: string[];
  };
}

async function management(config: CdnConfig, path: string, method = 'GET', payload?: unknown) {
  const response = await (config.fetch ?? fetch)('https://api.bunny.net' + path, {
    method, headers: { AccessKey: config.apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: payload === undefined ? undefined : JSON.stringify(payload),
    redirect: 'error', signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error('Bunny ' + method + ' ' + path.split('?')[0] + ' returned HTTP ' + response.status);
  return response;
}

function httpsOrigin(value: string) {
  const url = URL.canParse(value) ? new URL(value) : null;
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error('Bunny origin must be an HTTPS origin without a path, credentials, query or fragment.');
  }
  return url.origin;
}

async function storageZone(config: CdnConfig): Promise<StorageZone> {
  const zone: StorageZone = await (await management(config, '/storagezone/' + config.storageZoneId)).json() as StorageZone;
  if (zone.Id !== config.storageZoneId) throw new Error('Bunny returned a different Storage Zone ID.');
  return zone;
}

// Numeric enums from the live Core OpenAPI: https://core-api-public-docs.b-cdn.net/docs/v3/public.json
const action = { originUrl: 2, edgeTtl: 3, responseHeader: 5, requestHeader: 6, browserTtl: 16, disableCoalescing: 34 };
const apiRule = 'IWant / API';
const entryRule = 'IWant / entry points';
const assetsRule = 'IWant / Vite assets';
const managedNames = [apiRule, entryRule, assetsRule];

function cacheActions(seconds: string, directives: string): Action[] {
  return [
    { ActionType: action.edgeTtl, ActionParameter1: seconds },
    { ActionType: action.browserTtl, ActionParameter1: seconds },
    { ActionType: action.responseHeader, ActionParameter1: 'Cache-Control', ActionParameter2: directives },
  ];
}

function routeRule(description: string, patterns: string[], actions: Action[]): Rule {
  const triggers: Trigger[] = [];
  // Bunny accepts at most five URL patterns per condition. Both match modes are MatchAny (0).
  for (let index = 0; index < patterns.length; index += 5) {
    triggers.push({ Type: 0, PatternMatchingType: 0, PatternMatches: patterns.slice(index, index + 5) });
  }
  return {
    Description: description, Enabled: true, OrderIndex: 0, TriggerMatchingType: 0, Triggers: triggers,
    ...actions[0], ExtraActions: actions.slice(1),
  };
}

function desiredRules(hosts: string[], backendOrigin: string | null): Rule[] {
  const origin = backendOrigin ? httpsOrigin(backendOrigin) : '<Magic Containers HTTPS origin>';
  if (backendOrigin && hosts.includes(new URL(origin).hostname)) throw new Error('API origin points back to its own Pull Zone.');
  // A host-only origin preserves the request URI. Bunny's worked /api/* example:
  // https://bunny.net/blog/introducing-the-new-edge-rules/
  const backendHost = backendOrigin ? new URL(origin).host : '<Magic Containers hostname>';
  const bypass = cacheActions('0', 'private, no-store, max-age=0');
  const urls = (paths: string[]) => hosts.flatMap(host => paths.map(path => '*://' + host + path));
  // Lua URL patterns let previous hashed builds retain their TTL without making unversioned assets immutable.
  const hashByte = '[%w_%-]';
  const viteAsset = 'pattern:^https?://[^/]+/assets/.*%-' + hashByte.repeat(8) + hashByte + '*%.[%w%.]+$';
  return [
    routeRule(apiRule, urls(['/api/*']), [
      ...bypass,
      { ActionType: action.disableCoalescing },
      { ActionType: action.originUrl, ActionParameter1: origin },
      { ActionType: action.requestHeader, ActionParameter1: 'Host', ActionParameter2: backendHost },
    ]),
    routeRule(entryRule, urls(['/', '/index.html', '/release.json']), cacheActions('0', 'no-cache, no-store, must-revalidate')),
    routeRule(assetsRule, [viteAsset], cacheActions('31536000', 'public, max-age=31536000, immutable')),
  ];
}

function normalizedRule(rule: Rule) {
  const normalizeAction = (a: Action) => [a.ActionType, a.ActionParameter1 || '', a.ActionParameter2 || '', a.ActionParameter3 || ''];
  return {
    enabled: rule.Enabled, order: rule.OrderIndex ?? 0, match: rule.TriggerMatchingType,
    actions: [normalizeAction(rule), ...(rule.ExtraActions || []).map(normalizeAction)],
    triggers: (rule.Triggers || []).map(t => [t.Type, t.PatternMatchingType, t.PatternMatches, t.Parameter1 || '']),
  };
}

// Storage-origin rules win over OriginUrl even when ordered later. A conflicting operator rule
// must be surfaced instead of overwritten or silently publishing a cacheable authenticated API.
// https://github.com/BunnyWay/cli/tree/main/packages/cli#routing-a-path-to-another-origin
function excludesApi(trigger: Trigger, hosts: string[]) {
  if (trigger.Type !== 0 || !trigger.PatternMatches?.length) return false;
  if (trigger.PatternMatchingType === 2) {
    return hosts.every(host => trigger.PatternMatches.some(pattern =>
      pattern === '*/api/*' || pattern === '*://' + host + '/api/*' || pattern === '*://*/api/*'));
  }
  const outside = (pattern: string) => {
    const match = /^(?:https?|\*):\/\/[a-z0-9.-]+\/([^*/]+)(?:\/|$)/i.exec(pattern);
    return Boolean(match && match[1].toLowerCase() !== 'api');
  };
  return trigger.PatternMatchingType === 1 ? trigger.PatternMatches.some(outside) : trigger.PatternMatches.every(outside);
}

function checkApiRuleConflicts(rules: Rule[], hosts: string[]) {
  for (const rule of rules) {
    if (!rule.Enabled || managedNames.includes(rule.Description)) continue;
    const actions = [rule, ...(rule.ExtraActions || [])];
    const canOverride = actions.some(a =>
      [1, 2, 17, 21, 22, 24, 25, 26, 33, 35].includes(a.ActionType)
      || ([3, 10, 16].includes(a.ActionType) && a.ActionParameter1 !== '0')
      || (a.ActionType === 5 && a.ActionParameter1?.toLowerCase() === 'cache-control')
      || (a.ActionType === 6 && a.ActionParameter1?.toLowerCase() === 'host'));
    if (!canOverride) continue;
    const triggers = rule.Triggers || [];
    const disjoint = triggers.length && (rule.TriggerMatchingType === 1
      ? triggers.some(t => excludesApi(t, hosts)) : rule.TriggerMatchingType === 0 && triggers.every(t => excludesApi(t, hosts)));
    if (!disjoint) throw new Error('An unmanaged routing or cache rule can override /api/*. Exclude /api/* from edge rule ' + rule.Guid + '.');
  }
}

export async function inspectCdn(config: CdnConfig, release: Release, backendOrigin: string | null): Promise<CdnInspection> {
  const [pull, zone]: [PullZone, StorageZone] = await Promise.all([
    management(config, '/pullzone/' + config.pullZoneId).then(response => response.json() as Promise<PullZone>),
    storageZone(config),
  ]);
  if (pull.Id !== config.pullZoneId || !Array.isArray(pull.EdgeRules)) throw new Error('Bunny returned an incomplete Pull Zone.');
  if (pull.EnableCountryCodeVary || pull.EnableHostnameVary || pull.CacheKeyHeaders || pull.PermaCacheStorageZoneId) {
    throw new Error('This Pull Zone uses Vary Cache or Perma-Cache settings incompatible with targeted purges.');
  }
  const hosts = pull.Hostnames.map(h => h.Value.toLowerCase()).sort();
  if (!hosts.length || hosts.some(h => !/^[a-z\d.-]+$/.test(h))) throw new Error('Pull Zone has an invalid hostname.');
  checkApiRuleConflicts(pull.EdgeRules, hosts);
  const defaultHost = pull.Hostnames.find(h => h.IsSystemHostname)?.Value || hosts[0];
  const publicUrl = httpsOrigin(config.publicUrl || 'https://' + defaultHost);
  if (!hosts.includes(new URL(publicUrl).host)) throw new Error('Public URL is not a hostname on this Pull Zone.');
  const desired: Settings = {
    OriginType: 2, StorageZoneId: zone.Id, BlockRootPathAccess: false,
    BlockPostRequests: false, IgnoreQueryStrings: false, VerifyOriginSSL: true,
  };
  const changes: Change[] = [];
  const settings: Partial<Settings> = {};
  for (const [field, value] of Object.entries(desired)) {
    const previous = pull[field as keyof Settings];
    if (previous !== value) {
      Object.assign(settings, { [field]: value });
      changes.push({ resource: 'pull-zone', field, from: previous, to: value });
    }
  }
  const rules: CdnInspection['state']['rules'] = [];
  for (const rule of desiredRules(hosts, backendOrigin)) {
    const matches = pull.EdgeRules.filter(r => r.Description === rule.Description);
    if (matches.length > 1 || (matches.length === 1 && !matches[0].Guid)) {
      throw new Error('Ambiguous managed edge rule: ' + rule.Description);
    }
    const current = matches[0];
    if (current && isDeepStrictEqual(normalizedRule(current), normalizedRule(rule))) continue;
    rules.push(current ? { description: rule.Description, guid: current.Guid } : { description: rule.Description });
    // Actual rule parameters may contain credentials. Only desired, controlled values enter the plan.
    changes.push({
      resource: 'edge-rule', field: rule.Description,
      from: current ? { definitionSha256: digest(JSON.stringify(normalizedRule(current))) } : null,
      to: rule,
    });
  }
  const files = await inspectFiles(release.distDir, storageAccess(zone, config.storagePassword, config.fetch ?? fetch));
  for (const file of files.filter(f => f.remoteSha256 !== f.sha256)) {
    changes.push({ resource: 'storage-file', field: file.path, from: file.remoteSha256, to: file.sha256 });
  }
  // Repeat entry and API invalidations even after a previous apply lost its final purge response.
  // exactPath prevents an exact root purge from turning into a full zone prefix purge.
  const purge = ['/api/*', '/', '/index.html', '/release.json'];
  for (const file of files) {
    if (file.remoteSha256 !== file.sha256 && !isImmutable(file.path) && !isEntry(file.path)) {
      const path = file.path.split('/').map(part => encodeURIComponent(part).replaceAll('*', '%2A')).join('/');
      purge.push('/' + path);
    }
  }
  return { publicUrl, changes, state: { backendOrigin, settings, hostnames: hosts, files, rules, purge } };
}

export async function applyCdn(config: CdnConfig, release: Release, inspected: CdnInspection, backendOrigin: string) {
  const { state } = inspected;
  const rules = desiredRules(state.hostnames, httpsOrigin(backendOrigin));
  if (state.backendOrigin && httpsOrigin(state.backendOrigin) !== httpsOrigin(backendOrigin)) throw new Error('Planned API origin changed.');
  const storage = storageAccess(await storageZone(config), config.storagePassword, config.fetch ?? fetch);
  const changed = state.files.filter(file => file.sha256 !== file.remoteSha256);
  for (const file of changed.filter(file => !isEntry(file.path))) await uploadFile(release.distDir, storage, file);

  const zonePath = '/pullzone/' + config.pullZoneId;
  for (const update of state.rules) {
    const rule = rules.find(r => r.Description === update.description);
    if (!rule) throw new Error('Unknown managed Bunny edge rule.');
    await management(config, zonePath + '/edgerules/addOrUpdate', 'POST', { ...rule, Guid: update.guid });
  }
  if (Object.keys(state.settings).length) await management(config, zonePath, 'POST', state.settings);
  for (const file of changed.filter(file => isEntry(file.path))) await uploadFile(release.distDir, storage, file);
  for (const path of state.purge) {
    const query = new URLSearchParams({ url: inspected.publicUrl + path, async: 'false', exactPath: String(path !== '/api/*') });
    await management(config, '/purge?' + query, 'POST');
  }
}
