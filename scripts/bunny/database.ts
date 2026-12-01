export type AccountRequest = <T>(path: string, method?: 'GET' | 'POST' | 'PATCH' | 'PUT', body?: unknown) => Promise<T>;

export interface DatabaseConfig {
  databaseId?: string;
  databaseName: string;
  databaseRegion?: string;
  databaseStorageRegion?: string;
  region: string;
}

interface Database {
  Name: string;
  Id: string;
  Url: string;
  BlockReads: boolean;
  BlockWrites: boolean;
}

export type DatabaseTarget =
  | { id: string; url: string }
  | { id: null; create: { Name: string; PrimaryRegions: string[]; ReplicasRegions: string[]; StorageRegion: string } };

function target(row: Database): DatabaseTarget & { id: string } {
  const url = new URL(row.Url);
  if (!row.Id || !['libsql:', 'https:'].includes(url.protocol) || !url.hostname.endsWith('.bunnydb.net')
    || url.username || url.password || url.search || url.hash || url.port || !['', '/'].includes(url.pathname)) {
    throw new Error('Unexpected Bunny Database URL or identifier');
  }
  if (row.BlockReads || row.BlockWrites) throw new Error('Bunny Database is blocking reads or writes');
  return {id: row.Id, url: row.Url};
}

async function readDatabase(request: AccountRequest, id: string) {
  const {Db} = await request<{Db: Database}>(`/database/v3/databases/${encodeURIComponent(id)}`);
  if (Db.Id !== id) throw new Error('Bunny returned a different database ID');
  return target(Db);
}

export async function inspectDatabase(request: AccountRequest, config: DatabaseConfig): Promise<DatabaseTarget> {
  if (config.databaseId) return readDatabase(request, config.databaseId);
  const matches: Database[] = [];
  for (let page = 1; ; page++) {
    const query = new URLSearchParams({search: config.databaseName, page: String(page), perPage: '1000'});
    const result = await request<{Items: Database[]; HasMoreItems: boolean; CurrentPage: number}>(`/database/v3/databases?${query}`);
    if (result.CurrentPage !== page || typeof result.HasMoreItems !== 'boolean') throw new Error('Invalid Bunny Database pagination');
    matches.push(...result.Items.filter(row => row.Name === config.databaseName));
    if (!result.HasMoreItems) break;
  }
  if (matches.length > 1) throw new Error('Multiple Bunny databases match the project name. Set BUNNY_DATABASE_ID.');
  if (matches.length === 1) return target(matches[0]);
  if (!config.databaseName || config.databaseName.length > 16) throw new Error('Bunny Database creation requires a name of 1 to 16 characters');
  const regions = await request<{StorageRegionAvailable: {Id: string}[]; PrimaryRegions: {Id: string}[]}>('/database/v3/config');
  const primary = config.databaseRegion ?? config.region;
  const storage = config.databaseStorageRegion ?? 'eu-west-1';
  if (!regions.PrimaryRegions.some(r => r.Id === primary) || !regions.StorageRegionAvailable.some(r => r.Id === storage)) {
    throw new Error(`Bunny Database region unavailable (primary ${primary}, storage ${storage})`);
  }
  return {id: null, create: {Name: config.databaseName, StorageRegion: storage, PrimaryRegions: [primary], ReplicasRegions: []}};
}

export async function ensureDatabase(request: AccountRequest, db: DatabaseTarget) {
  if (db.id !== null) return db;
  const {DbId} = await request<{DbId: string}>('/database/v3/databases', 'POST', db.create);
  if (!DbId) throw new Error('Bunny did not return the new database ID. Inspect again before retrying.');
  return readDatabase(request, DbId);
}

export async function issueDatabaseToken(request: AccountRequest, id: string): Promise<string> {
  const {Token} = await request<{Token: string}>(`/database/v3/databases/${encodeURIComponent(id)}/auth/generate`, 'PUT', {Authorization: 'full-access'});
  if (!Token) throw new Error('Bunny did not return a database token');
  return Token;
}
