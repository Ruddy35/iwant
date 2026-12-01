import {createHash} from 'node:crypto';
import type {AccountRequest} from './database.ts';

export interface Endpoint {
  id: string;
  displayName: string;
  type: string;
  isSslEnabled: boolean;
  portMappings: {containerPort: number}[];
  publicHost: string;
  pullZoneId: string;
}

export const endpointRequest = {
  displayName: 'api',
  // Protocol selection and exposed ports are only accepted for Anycast mappings.
  cdn: {isSslEnabled: false, portMappings: [{containerPort: 8080}]},
};

const cacheSettings = {
  CacheControlMaxAgeOverride: 0,
  CacheControlPublicMaxAgeOverride: -1,
  IgnoreQueryStrings: false,
  CacheErrorResponses: false,
  EnableRequestCoalescing: false,
  UseStaleWhileOffline: false,
  UseStaleWhileUpdating: false,
  BlockPostRequests: false,
};

export function endpointOrigin(endpoint: Endpoint): string {
  if (endpoint.type !== 'cdn' || endpoint.isSslEnabled || endpoint.portMappings.length !== 1 || endpoint.portMappings[0].containerPort !== 8080) {
    throw new Error('The existing api endpoint must be CDN over HTTP to container port 8080');
  }
  const host = endpoint.publicHost.replace(/^https:\/\//, '');
  if (!/^[a-z0-9-]+\.(?:bunny\.run|b-cdn\.net)$/i.test(host)) throw new Error('Bunny did not return a generated CDN hostname');
  return `https://${host}`;
}

const noStoreRule = {
  Description: 'IWant / Magic API no-store',
  Enabled: true,
  ActionType: 25, // OverrideBrowserCacheResponseHeader
  ActionParameter1: 'private, no-store, max-age=0',
  TriggerMatchingType: 0,
  Triggers: [{Type: 0, PatternMatchingType: 0, PatternMatches: ['*://*/*']}],
  ExtraActions: [],
};

type Enum = number | string;
interface Rule {
  Guid?: string; Description?: string; Enabled: boolean; ReadOnly?: boolean; OrderIndex?: number;
  ActionType: Enum; ActionParameter1?: string; ActionParameter2?: string; ActionParameter3?: string;
  ExtraActions?: {ActionType: Enum}[] | null;
  TriggerMatchingType: Enum;
  Triggers?: {Type: Enum; PatternMatchingType: Enum; PatternMatches?: string[] | null; Parameter1?: string}[] | null;
}
interface Zone extends Record<string, unknown> {
  MagicContainersAppId: string; MagicContainersEndpointId: string; EdgeRules: Rule[] | null;
}

// With one URL and one condition, Bunny's MatchAny and MatchAll are equivalent.
function positiveMatch(value: Enum) {
  return [0, 1, '0', '1', 'MatchAny', 'MatchAll'].includes(value);
}

function matchesNoStoreRule(rule: Rule) {
  if (rule.Triggers?.length !== 1 || rule.ExtraActions?.length) return false;
  const [trigger] = rule.Triggers;
  return rule.Enabled && [25, '25', 'OverrideBrowserCacheResponseHeader'].includes(rule.ActionType)
    && rule.ActionParameter1 === noStoreRule.ActionParameter1 && !rule.ActionParameter2 && !rule.ActionParameter3
    && positiveMatch(rule.TriggerMatchingType)
    && [0, '0', 'Url', 'URL'].includes(trigger.Type) && positiveMatch(trigger.PatternMatchingType)
    && !trigger.Parameter1 && trigger.PatternMatches?.length === 1 && trigger.PatternMatches[0] === '*://*/*';
}

type CacheChange =
  | {resource: 'Magic endpoint pull zone'; field: string; from: unknown; to: boolean | number}
  | {resource: 'Magic endpoint edge rule'; field: string; from: string | null; to: typeof noStoreRule & {Guid?: string; OrderIndex?: number}};

export async function inspectEndpointCache(request: AccountRequest, appId: string, endpoint: Endpoint): Promise<CacheChange[]> {
  if (!/^[1-9]\d*$/.test(endpoint.pullZoneId)) throw new Error('Bunny did not return the endpoint pull zone ID');
  const zone = await request<Zone>(`/pullzone/${endpoint.pullZoneId}`);
  if (zone.MagicContainersAppId !== appId || zone.MagicContainersEndpointId !== endpoint.id) {
    throw new Error('The pull zone does not belong to the selected Magic Containers endpoint');
  }
  const rules = zone.EdgeRules === null ? [] : zone.EdgeRules;
  if (!Array.isArray(rules)) throw new Error('Bunny did not return the Magic endpoint pull zone rules');
  const managed = rules.filter(rule => rule.Description === noStoreRule.Description);
  const current = managed[0];
  if (managed.length > 1 || (current && !current.Guid)) throw new Error('Ambiguous managed Magic endpoint no-store rule');
  const unsafeActions = new Set(['1', '2', '3', '5', '6', '10', '11', '16', '17', '21', '22', '24', '25', '26', '33', '35',
    'Redirect', 'OriginUrl', 'OverrideCacheTime', 'SetResponseHeader', 'SetRequestHeader', 'OverrideCacheTimePublic',
    'IgnoreQueryString', 'OverrideBrowserCacheTime', 'OriginStorage', 'RunEdgeScript', 'OriginMagicContainers', 'RetryOrigin',
    'OverrideBrowserCacheResponseHeader', 'RemoveBrowserCacheResponseHeader', 'EnableRequestCoalescing', 'UseLoadBalancer']);
  if (Number(zone.PermaCacheStorageZoneId) > 0 || rules.some(rule => rule !== current && rule.Enabled &&
      [rule, ...(rule.ExtraActions ?? [])].some(action => unsafeActions.has(String(action.ActionType))))) {
    throw new Error('Existing API endpoint pull zone rules or Perma-Cache may override the uncached origin. Review this zone before applying.');
  }
  const changes: CacheChange[] = [];
  for (const [field, to] of Object.entries(cacheSettings)) {
    if (zone[field] !== to) changes.push({resource: 'Magic endpoint pull zone', field, from: zone[field], to});
  }
  if (!current || !matchesNoStoreRule(current)) {
    if (current?.ReadOnly) throw new Error('Bunny marked the managed Magic endpoint no-store rule read-only');
    const desired = structuredClone(noStoreRule);
    if (current) Object.assign(desired, {Guid: current.Guid, OrderIndex: current.OrderIndex ?? 0});
    changes.push({
      resource: 'Magic endpoint edge rule', field: noStoreRule.Description,
      // Operator-edited parameters can contain credentials. Record drift without publishing their values.
      from: current ? createHash('sha256').update(JSON.stringify(current)).digest('hex') : null,
      to: desired,
    });
  }
  return changes;
}

export async function configureEndpointCache(request: AccountRequest, appId: string, endpoint: Endpoint) {
  const differences = await inspectEndpointCache(request, appId, endpoint);
  if (!differences.length) return;
  const path = `/pullzone/${endpoint.pullZoneId}`;
  const settings = Object.fromEntries(differences.filter(d => d.resource === 'Magic endpoint pull zone').map(d => [d.field, d.to]));
  if (Object.keys(settings).length) await request(path, 'POST', settings);
  const rule = differences.find(d => d.resource === 'Magic endpoint edge rule');
  if (rule) await request(`${path}/edgerules/addOrUpdate`, 'POST', rule.to);
  await request(`${path}/purgeCache`, 'POST', {});
  if ((await inspectEndpointCache(request, appId, endpoint)).length) throw new Error('Bunny did not confirm the API endpoint cache settings');
}
