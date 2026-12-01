import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { extname, join, posix } from 'node:path';

export interface StorageZone {
  Id: number;
  Name: string;
  Region: string;
  StorageHostname?: string;
  Password?: string;
}

export interface StorageFile {
  path: string;
  sha256: string;
  remoteSha256: string | null;
}

interface StorageEntry {
  ObjectName: string;
  IsDirectory: boolean;
  Checksum?: string | null;
}

export function storageAccess(zone: StorageZone, password: string | undefined, request: typeof fetch) {
  // The management API returns the primary regional hostname and the zone-specific AccessKey.
  // https://bunny.net/docs/storage/http
  const region = (zone.Region || 'de').toLowerCase();
  const hostname = zone.StorageHostname || (region === 'de' ? 'storage.bunnycdn.com' : region + '.storage.bunnycdn.com');
  if (!/^(?:[a-z0-9]+\.)?storage\.bunnycdn\.com$/i.test(hostname) || !/^[a-z\d-]+$/i.test(zone.Name)) {
    throw new Error('Bunny returned an invalid Storage Zone hostname or name.');
  }
  const key = password || zone.Password;
  if (!key) throw new Error('Storage Zone read/write password is missing. Set BUNNY_STORAGE_PASSWORD.');
  return async (path: string, options: RequestInit = {}) => {
    const object = path.split('/').map(encodeURIComponent).join('/');
    const headers = new Headers(options.headers);
    headers.set('AccessKey', key);
    const response = await request('https://' + hostname + '/' + zone.Name + '/' + object, {
      ...options, headers, redirect: 'error', signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok && !(options.method !== 'PUT' && response.status === 404)) {
      throw new Error('Bunny Storage ' + (options.method || 'GET') + ' /' + path + ' returned HTTP ' + response.status);
    }
    return response;
  };
}
type AccessStorage = ReturnType<typeof storageAccess>;

export const digest = (data: Uint8Array | string) => createHash('sha256').update(data).digest('hex');
export const isImmutable = (name: string) => /^assets\/(?:[^/]+\/)*[^/]+-[\w-]{8,}\.[\w.]+$/.test(name);
export const isEntry = (name: string) => name === 'index.html' || name === 'release.json';

const contentTypes: Record<string, string> = {
  '.css': 'text/css', '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.json': 'application/json', '.txt': 'text/plain', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.wasm': 'application/wasm',
};

async function distFiles(root: string, dir = ''): Promise<string[]> {
  const paths: string[] = [];
  for (const entry of await readdir(join(root, dir), { withFileTypes: true })) {
    const path = posix.join(dir, entry.name);
    if (entry.isDirectory()) paths.push(...await distFiles(root, path));
    else if (entry.isFile()) paths.push(path);
    else throw new Error('Unsupported entry in static release: ' + path);
  }
  return paths;
}

function publishOrder(path: string) {
  if (isImmutable(path)) return 0;
  if (path === 'release.json') return 3;
  if (path === 'index.html') return 2;
  return 1;
}

export async function inspectFiles(root: string, storage: AccessStorage): Promise<StorageFile[]> {
  const paths = await distFiles(root);
  for (const name of ['index.html', 'release.json']) {
    if (!paths.includes(name)) throw new Error('Static release is missing ' + name);
  }
  const directories = new Map<string, Map<string, StorageEntry>>();
  const files: StorageFile[] = [];
  for (const path of paths.sort((a, b) => publishOrder(a) - publishOrder(b) || (a < b ? -1 : 1))) {
    if (/(^|\/)(?:sw|service[-_.]?worker)\.(?:m?js)$/i.test(path)) throw new Error('Unexpected service worker: ' + path);
    const dir = posix.dirname(path);
    if (!directories.has(dir)) {
      const listing = await storage(dir === '.' ? '' : dir + '/', { headers: { Accept: 'application/json' } });
      if (listing.status === 404 && dir === '.') throw new Error('Storage Zone root was not found.');
      const entries: StorageEntry[] = listing.status === 404 ? [] : await listing.json() as StorageEntry[];
      directories.set(dir, new Map(entries.map(e => [e.ObjectName, e])));
    }
    const entry = directories.get(dir)!.get(posix.basename(path));
    if (entry?.IsDirectory) throw new Error('A storage directory occupies a release file path: ' + path);
    let remoteSha256 = entry?.Checksum?.toLowerCase() || null;
    if (entry && !/^[a-f0-9]{64}$/.test(remoteSha256 || '')) {
      // Files uploaded by other clients can have a null Checksum.
      const remote = await storage(path);
      if (remote.status === 404) throw new Error('Storage changed during inspection: ' + path);
      remoteSha256 = digest(new Uint8Array(await remote.arrayBuffer()));
    }
    const sha256 = digest(await readFile(join(root, path)));
    if (isImmutable(path) && remoteSha256 && remoteSha256 !== sha256) {
      throw new Error('Immutable storage object already exists with different contents: ' + path);
    }
    files.push({ path, sha256, remoteSha256 });
  }
  return files;
}

export async function uploadFile(root: string, storage: AccessStorage, file: StorageFile) {
  const data = await readFile(join(root, file.path));
  if (digest(data) !== file.sha256) throw new Error('Static release changed since plan: ' + file.path);
  await storage(file.path, {
    method: 'PUT',
    headers: { 'Content-Type': contentTypes[extname(file.path)] || 'application/octet-stream', Checksum: file.sha256.toUpperCase() },
    body: new Uint8Array(data),
  });
}
