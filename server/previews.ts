import { createHash, randomUUID } from 'node:crypto';
import type { LookupAddress } from 'node:dns';
import { lookup } from 'node:dns/promises';
import { link, mkdir, open, unlink, writeFile } from 'node:fs/promises';
import { get as httpGet } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { get as httpsGet } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { dirname, resolve } from 'node:path';
import type { LinkPreview } from '../src/shared/types.ts';
import { HttpError, matchesEtag } from './http.ts';

const previewDirectory = resolve(process.env.PREVIEW_PATH || resolve(dirname(process.env.DATABASE_PATH || 'data/wishlist.sqlite'), 'previews'));
const imagePrefix = '/api/previews/images/';
const imagePathPattern = /^\/api\/previews\/images\/([a-f0-9]{64})$/;
const imageLimit = 5 * 1024 * 1024;
const rasterTypes = ['image/avif', 'image/webp', 'image/png', 'image/jpeg', 'image/gif'];
const htmlLimit = 192 * 1024;
const timeoutMs = 6000;
const maxConcurrent = 8;
let active = 0;

const deniedIPv4 = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) deniedIPv4.addSubnet(address, prefix, 'ipv4');

const publicIPv6 = new BlockList();
publicIPv6.addSubnet('2000::', 3, 'ipv6');
const deniedIPv6 = new BlockList();
for (const [address, prefix] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) {
  deniedIPv6.addSubnet(address, prefix, 'ipv6');
}

function isPublicAddress({ address, family }: LookupAddress) {
  return family === 4 ? !deniedIPv4.check(address, 'ipv4')
    : family === 6 && publicIPv6.check(address, 'ipv6') && !deniedIPv6.check(address, 'ipv6');
}

function parseUrl(input: unknown) {
  if (typeof input !== 'string' || input.length > 2000) throw new Error('Invalid URL');
  const url = new URL(input);
  if (url.protocol !== 'http:' && url.protocol !== 'https:' || url.username || url.password || url.port) {
    throw new Error('Unsupported URL');
  }
  url.hash = '';
  return url;
}

async function resolvePublicHost(url: URL, signal: AbortSignal): Promise<LookupAddress> {
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const family = isIP(hostname);
  if (!family && (!hostname.includes('.') || /(?:^|\.)(?:localhost|local|internal|home\.arpa)\.?$/i.test(hostname))) {
    throw new Error('Non-public host');
  }
  signal.throwIfAborted();
  let abort: (() => void) | undefined;
  const addresses = family ? [{ address: hostname, family }] : await Promise.race([
    lookup(hostname, { all: true }),
    new Promise<never>((_, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
    }),
  ]).finally(() => { if (abort) signal.removeEventListener('abort', abort); });
  if (!addresses.length || addresses.some(address => !isPublicAddress(address))) throw new Error('Non-public address');
  return addresses.find(address => address.family === 4) || addresses[0];
}

async function getResponse(
  url: URL, signal: AbortSignal, accept: string, redirects = 0,
): Promise<{ response: IncomingMessage; url: URL }> {
  const pinned = await resolvePublicHost(url, signal);
  const get = url.protocol === 'https:' ? httpsGet : httpGet;
  const response = await new Promise<IncomingMessage>((resolve, reject) => {
    const req = get(url, {
      agent: false,
      family: pinned.family,
      signal,
      lookup: (_hostname, options, callback) => {
        if (options.all) callback(null, [pinned]);
        else callback(null, pinned.address, pinned.family);
      },
      headers: {
        Accept: accept,
        'Accept-Encoding': 'identity',
        'User-Agent': 'WishlistPreview/1.0',
      },
      maxHeaderSize: 32 * 1024,
    }, resolve);
    req.on('error', reject);
  });
  if ([301, 302, 303, 307, 308].includes(response.statusCode || 0) && response.headers.location && redirects < 4) {
    response.destroy();
    const nextUrl = new URL(response.headers.location, url);
    return getResponse(parseUrl(nextUrl.href), signal, accept, redirects + 1);
  }
  if (response.statusCode !== 200 || !['identity', undefined].includes(response.headers['content-encoding'])) {
    response.destroy();
    throw new Error('Unavailable response');
  }
  return { response, url };
}

async function readBody(response: IncomingMessage, max: number, truncate = false) {
  if (!truncate && Number(response.headers['content-length']) > max) {
    response.destroy();
    throw new Error('Response too large');
  }
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of response as AsyncIterable<Buffer>) {
    const room = max - length;
    if (!truncate && chunk.length > room) throw new Error('Response too large');
    const bounded = chunk.subarray(0, room);
    chunks.push(bounded);
    length += bounded.length;
    if (truncate && length === max) break;
  }
  return Buffer.concat(chunks, length);
}

const entities: Record<string, string> = { amp: '&', apos: "'", gt: '>', lt: '<', nbsp: ' ', quot: '"', laquo: '«', raquo: '»', mdash: '—', ndash: '–' };

function decode(value: string) {
  return value.replace(/&(#x[a-f\d]+|#\d+|[a-z]+);/gi, (entity: string, name: string) => {
    if (!name.startsWith('#')) return entities[name.toLowerCase()] ?? entity;
    const code = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return Number.isInteger(code) && code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
      ? String.fromCodePoint(code) : entity;
  }).trim();
}

function parseMetadata(html: string) {
  const section = html.split(/<\/head\b[^>]*>|<body\b[^>]*>/i, 1)[0]
    .replace(/<!--[\s\S]*?(?:-->|$)|<(script|style)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '');
  const meta = new Map<string, string>();
  for (const [, attributes] of section.matchAll(/<meta\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi)) {
    const values: Record<string, string> = {};
    for (const [, key, double, single, bare] of attributes.matchAll(/([^\s=/'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
      values[key.toLowerCase()] = decode(double ?? single ?? bare ?? '');
    }
    const name = (values.property || values.name)?.toLowerCase();
    if (name && values.content && !meta.has(name)) meta.set(name, values.content);
  }
  const pageTitle = section.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1] || '';
  const text = (value: string, length: number) => value.replace(/\s+/g, ' ').trim().slice(0, length);
  return {
    title: text(meta.get('og:title') || meta.get('twitter:title') || decode(pageTitle), 120),
    description: text(meta.get('og:description') || meta.get('twitter:description') || meta.get('description') || '', 600),
    candidates: [...new Set(['og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src']
      .map(name => meta.get(name)).filter((candidate): candidate is string => Boolean(candidate)))].slice(0, 3),
  };
}

function imageType(data: Buffer) {
  if (data.length < 16) return '';
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (/^GIF8[79]a$/.test(data.toString('ascii', 0, 6))) return 'image/gif';
  if (data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (data.toString('ascii', 4, 8) === 'ftyp'
    && /^(avif|avis)$/.test(data.toString('ascii', 8, 12))) return 'image/avif';
  return '';
}

type StoreImage = (data: Buffer, mediaType: string) => Promise<string>;

async function cacheImage(data: Buffer) {
  const id = createHash('sha256').update(data).digest('hex');
  await mkdir(previewDirectory, { recursive: true });
  const temporary = resolve(previewDirectory, `.${randomUUID()}`);
  try {
    await writeFile(temporary, data, { flag: 'wx', mode: 0o600 });
    await link(temporary, resolve(previewDirectory, id)).catch(error => {
      if (error.code !== 'EEXIST') throw error;
    });
  } finally {
    await unlink(temporary).catch(() => {});
  }
  return imagePrefix + id;
}

async function downloadImage(url: URL, signal: AbortSignal, store: StoreImage) {
  const { response } = await getResponse(url, signal, 'image/avif,image/webp,image/png,image/jpeg,image/gif');
  const type = response.headers['content-type']?.split(';')[0].trim().toLowerCase();
  if (type && ![...rasterTypes, 'image/jpg', 'application/octet-stream'].includes(type)) {
    response.destroy();
    return '';
  }
  const data = await readBody(response, imageLimit);
  const mediaType = imageType(data);
  return mediaType ? store(data, mediaType) : '';
}

async function attempt<Result>(fetcher: (signal: AbortSignal) => Promise<Result>, fallback: Result): Promise<Result> {
  if (active >= maxConcurrent) return fallback;
  active++;
  try {
    return await fetcher(AbortSignal.timeout(timeoutMs));
  } catch {
    return fallback;
  } finally {
    active--;
  }
}

export function isPreviewImagePath(value: unknown): value is string {
  return typeof value === 'string' && imagePathPattern.test(value);
}

export function savePreviewImage(url: unknown, store: StoreImage = cacheImage) {
  if (isPreviewImagePath(url)) return Promise.resolve(url);
  return attempt(signal => downloadImage(parseUrl(url), signal, store), '');
}

export async function uploadPreviewImage(req: IncomingMessage, store: StoreImage = cacheImage) {
  let type = req.headers['content-type']?.split(';')[0].trim().toLowerCase();
  if (type === 'image/jpg') type = 'image/jpeg';
  if (!type || !rasterTypes.includes(type)) throw new HttpError(415, 'Выбери изображение JPEG, PNG, WebP, GIF или AVIF.');
  if (Number(req.headers['content-length']) > imageLimit) throw new HttpError(413, 'Изображение должно весить до 5 МБ.');
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    length += chunk.length;
    if (length > imageLimit) {
      req.resume();
      throw new HttpError(413, 'Изображение должно весить до 5 МБ.');
    }
    chunks.push(chunk);
  }
  const data = Buffer.concat(chunks, length);
  if (imageType(data) !== type) throw new HttpError(400, 'Не удалось прочитать изображение.');
  return store(data, type);
}

export function getLinkPreview(input: unknown, store: StoreImage = cacheImage): Promise<LinkPreview> {
  return attempt(async signal => {
    const { response, url } = await getResponse(parseUrl(input), signal, 'text/html,application/xhtml+xml');
    const contentType = response.headers['content-type']?.toLowerCase() || '';
    if (contentType && !/^(?:text\/html|application\/xhtml\+xml)\b/.test(contentType)) {
      response.destroy();
      return { title: '', description: '', image: '' };
    }
    const content = await readBody(response, htmlLimit, true);
    const charset = contentType.match(/charset\s*=\s*["']?([\w-]+)/)?.[1] || 'utf-8';
    let decoder;
    try { decoder = new TextDecoder(charset); } catch { decoder = new TextDecoder(); }
    const { title, description, candidates } = parseMetadata(decoder.decode(content));
    let image = '';
    for (const candidate of candidates) {
      try { image = await downloadImage(parseUrl(new URL(candidate, url).href), signal, store); } catch {}
      if (image || signal.aborted) break;
    }
    return { title, description, image };
  }, { title: '', description: '', image: '' });
}

export async function servePreviewImage(req: IncomingMessage, res: ServerResponse, path: string) {
  const match = path.match(imagePathPattern);
  if (!match) return false;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return true;
  }
  const file = await open(resolve(previewDirectory, match[1])).catch(() => null);
  if (!file) {
    res.writeHead(404).end();
    return true;
  }
  let streaming = false;
  try {
    const header = Buffer.alloc(16);
    const [{ bytesRead }, info] = await Promise.all([file.read(header, 0, header.length, 0), file.stat()]);
    const type = imageType(header.subarray(0, bytesRead));
    if (!type) {
      res.writeHead(404).end();
      return true;
    }
    const etag = `"${match[1]}"`;
    const headers = {
      'Cache-Control': 'public, max-age=31536000, immutable',
      ETag: etag,
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'X-Content-Type-Options': 'nosniff',
    };
    if (matchesEtag(req.headers['if-none-match'], etag)) {
      res.writeHead(304, headers).end();
      return true;
    }
    res.writeHead(200, { ...headers, 'Content-Type': type, 'Content-Length': info.size });
    if (req.method === 'HEAD') {
      res.end();
    } else {
      const stream = file.createReadStream();
      streaming = true;
      stream.on('error', () => res.destroy());
      res.on('close', () => stream.destroy());
      stream.pipe(res);
    }
  } finally {
    if (!streaming) await file.close();
  }
  return true;
}
