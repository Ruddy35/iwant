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
  CacheControlPublicMaxAgeOverride: -1, // Preserve the API's no-store response for clients.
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

export async function inspectEndpointCache(request: AccountRequest, appId: string, endpoint: Endpoint) {
  if (!/^[1-9]\d*$/.test(endpoint.pullZoneId)) throw new Error('Bunny did not return the endpoint pull zone ID');
  interface Zone extends Record<string, unknown> {
    MagicContainersAppId: string; MagicContainersEndpointId: string;
    EdgeRules: {Enabled: boolean; ActionType: string | number; ExtraActions?: {ActionType: string | number}[]}[] | null;
  }
  const zone = await request<Zone>(`/pullzone/${endpoint.pullZoneId}`);
  if (zone.MagicContainersAppId !== appId || zone.MagicContainersEndpointId !== endpoint.id) {
    throw new Error('The pull zone does not belong to the selected Magic Containers endpoint');
  }
  const rules = zone.EdgeRules === null ? [] : zone.EdgeRules;
  if (!Array.isArray(rules)) throw new Error('Bunny did not return the Magic endpoint pull zone rules');
  const unsafeActions = new Set(['2', '3', '5', '6', '10', '16', '17', '21', '22', '25', '26',
    'OriginUrl', 'OverrideCacheTime', 'SetResponseHeader', 'SetRequestHeader', 'OverrideCacheTimePublic',
    'OverrideBrowserCacheTime', 'OriginStorage', 'RunEdgeScript', 'OriginMagicContainers',
    'OverrideBrowserCacheResponseHeader', 'RemoveBrowserCacheResponseHeader']);
  if (Number(zone.PermaCacheStorageZoneId) > 0 || rules.some(rule => rule.Enabled &&
      [rule, ...(rule.ExtraActions ?? [])].some(action => unsafeActions.has(String(action.ActionType))))) {
    throw new Error('Existing API endpoint pull zone rules or Perma-Cache may override the uncached origin. Review this zone before applying.');
  }
  return Object.entries(cacheSettings).filter(([field, value]) => zone[field] !== value)
    .map(([field, to]) => ({resource: 'Magic endpoint pull zone', field, from: zone[field], to}));
}

export async function configureEndpointCache(request: AccountRequest, appId: string, endpoint: Endpoint) {
  const differences = await inspectEndpointCache(request, appId, endpoint);
  if (!differences.length) return;
  const path = `/pullzone/${endpoint.pullZoneId}`;
  await request(path, 'POST', Object.fromEntries(differences.map(d => [d.field, d.to])));
  await request(`${path}/purgeCache`, 'POST', {});
  if ((await inspectEndpointCache(request, appId, endpoint)).length) throw new Error('Bunny did not confirm the API endpoint cache settings');
}
