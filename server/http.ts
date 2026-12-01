import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const minimumJsonBytes = 8 * 1024;
const maximumJsonBytes = 512 * 1024;
const concurrentJsonLimit = 4;
const jsonCacheLimit = 12;
let activeJsonCompression = 0;

export async function send(res: ServerResponse, data: unknown, status = 200) {
  const body = JSON.stringify(data);
  const headers: Record<string, string | number> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  // A UTF-16 code unit contributes at most three bytes to the UTF-8 response.
  if (status === 200 && res.req.method === 'GET' && body.length >= minimumJsonBytes / 3) {
    const length = Buffer.byteLength(body);
    if (length >= minimumJsonBytes && length <= maximumJsonBytes) {
      headers.Vary = 'Accept-Encoding';
      const encoding = selectEncoding(res.req.headers['accept-encoding']);
      if (encoding) {
        const compressed = await compressJson(body, length, encoding);
        if (compressed) {
          headers['Content-Encoding'] = encoding;
          headers['Content-Length'] = compressed.byteLength;
          res.writeHead(status, headers).end(compressed);
          return;
        }
      }
    }
  }
  res.writeHead(status, headers).end(body);
}

export type JsonObject = Record<string, unknown>;

export async function readJson(req: IncomingMessage, { optional = false, maxBytes = 16_384 } = {}): Promise<JsonObject> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    length += chunk.length;
    if (length > maxBytes) {
      req.resume();
      throw new HttpError(413, 'Слишком много данных.');
    }
    chunks.push(chunk);
  }
  if (!length && optional) return {};
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new HttpError(415, 'Данные должны быть в формате JSON.');
  }
  try {
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString());
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value as JsonObject;
  } catch {
    throw new HttpError(400, 'Не удалось прочитать данные.');
  }
}

const staticRoot = fileURLToPath(new URL('../dist', import.meta.url)).replace(/[\\/]$/, '');
const contentTypes: Record<string, string> = {
  '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.png': 'image/png', '.woff2': 'font/woff2', '.avif': 'image/avif',
};
const compressBrotli = promisify(brotliCompress);
const compressGzip = promisify(gzip);
type Encoding = 'br' | 'gzip';
const compressedAssets = new Map<string, Promise<Buffer | null>>();
const compressedJson = new Map<string, { result: Promise<Buffer | null>; ready: boolean }>();

function compressJson(body: string, length: number, encoding: Encoding): Promise<Buffer | null> | null {
  const key = `${encoding}:${body}`;
  const cached = compressedJson.get(key);
  if (cached) return cached.result;
  if (activeJsonCompression >= concurrentJsonLimit) return null;
  if (compressedJson.size >= jsonCacheLimit) {
    for (const [previousKey, entry] of compressedJson) {
      if (entry.ready) {
        compressedJson.delete(previousKey);
        break;
      }
    }
  }
  activeJsonCompression++;
  const result = (encoding === 'br'
    ? compressBrotli(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 3 } })
    : compressGzip(body, { level: 3 })).catch(() => null).then(buffer => {
    activeJsonCompression--;
    entry.ready = true;
    if (buffer && buffer.byteLength < length) return buffer;
    compressedJson.delete(key);
    return null;
  });
  const entry = { result, ready: false };
  compressedJson.set(key, entry);
  return result;
}

function selectEncoding(header: string | undefined): Encoding | null {
  const accepted = new Map(header?.split(',').map(entry => {
    const [name, weight] = entry.trim().toLowerCase().split(';');
    const quality = weight === undefined ? 1 : Number(weight.trim().replace(/^q=/, ''));
    return [name, quality] as const;
  }));
  const fallback = accepted.get('*') ?? 0;
  const brotli = accepted.get('br') ?? fallback;
  const gzip = accepted.get('gzip') ?? fallback;
  if ((accepted.get('identity') ?? 0) > Math.max(brotli, gzip)) return null;
  if (brotli > 0 && brotli >= gzip) return 'br';
  return gzip > 0 ? 'gzip' : null;
}

function compressedAsset(file: string, etag: string, encoding: Encoding): Promise<Buffer | null> {
  const key = `${file}:${etag}:${encoding}`;
  const cached = compressedAssets.get(key);
  if (cached) return cached;
  if (compressedAssets.size >= 24) {
    const oldest = compressedAssets.keys().next();
    if (!oldest.done) compressedAssets.delete(oldest.value);
  }
  const result = readFile(file).then(buffer => encoding === 'br'
    ? compressBrotli(buffer, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } })
    : compressGzip(buffer)).catch(() => {
      compressedAssets.delete(key);
      return null;
    });
  compressedAssets.set(key, result);
  return result;
}

export function matchesEtag(header: string | undefined, etag: string) {
  const current = etag.replace(/^W\//, '');
  return header?.split(',').some(value => {
    const tag = value.trim();
    return tag === '*' || tag.replace(/^W\//, '') === current;
  }) ?? false;
}

export async function serveFile(req: IncomingMessage, res: ServerResponse, pathname: string) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405).end();
    return;
  }
  const file = resolve(staticRoot, `.${pathname === '/' ? '/index.html' : pathname}`);
  if (!file.startsWith(staticRoot + sep)) throw new HttpError(404, 'Файл не найден.');
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(pathname === '/' ? 'Сначала собери приложение командой npm run build.' : 'Файл не найден.');
    return;
  }
  const extension = extname(file);
  const immutable = pathname.startsWith('/assets/');
  const compressible = immutable && (extension === '.js' || extension === '.css') && info.size >= 256 && info.size <= 512 * 1024;
  const etag = `W/"${info.size.toString(16)}-${info.mtimeMs.toString(16)}"`;
  const headers: Record<string, string | number> = {
    'Content-Type': contentTypes[extension] || 'application/octet-stream',
    'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    ETag: etag,
    'X-Content-Type-Options': 'nosniff',
  };
  if (compressible) headers.Vary = 'Accept-Encoding';
  if (matchesEtag(req.headers['if-none-match'], etag)) {
    res.writeHead(304, headers).end();
    return;
  }
  const encoding = compressible ? selectEncoding(req.headers['accept-encoding']) : null;
  const encoded = encoding ? await compressedAsset(file, etag, encoding) : null;
  if (encoding && encoded) headers['Content-Encoding'] = encoding;
  headers['Content-Length'] = encoded?.byteLength ?? info.size;
  res.writeHead(200, headers);
  if (req.method === 'HEAD') {
    res.end();
  } else if (encoded) {
    res.end(encoded);
  } else {
    const stream = createReadStream(file);
    stream.on('error', () => res.destroy());
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  }
}
