import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { db } from 'sdk';
import wishlist from '../../cloud/endpoints/wishlist.ts';
import { handleAppearance } from '../../cloud/endpoints/wishlistAppearance.ts';
import { verifiedTelegramUser } from '../auth.ts';
import { HttpError, readJson, send } from '../http.ts';
import { getLinkPreview, savePreviewImage, uploadPreviewImage } from '../previews.ts';
import { readImage, storeImage } from './images.ts';
import { loadSignedAvatar } from './telegram-photo.ts';

async function route(req: IncomingMessage, res: ServerResponse) {
  const { pathname, search } = new URL(req.url || '/', 'http://localhost');
  const method = req.method;
  if ((pathname === '/healthz' || pathname === '/api/healthz') && method === 'GET') {
    const release = { version: process.env.IWANT_VERSION || 'local', commit: process.env.IWANT_COMMIT || 'local' };
    try {
      await db.get("SELECT name FROM wishlist_settings WHERE name = 'bot_username'");
      return send(res, { ok: true, ...release });
    } catch {
      return send(res, { ok: false, ...release }, 503);
    }
  }
  if (!pathname.startsWith('/api/')) throw new HttpError(404, 'Страница не найдена.');
  const user = verifiedTelegramUser(req.headers['x-telegram-init-data']);
  if (!user) throw new HttpError(401, 'Не удалось подтвердить вход. Открой приложение заново в Telegram.');
  const ctx = { initData: { user } };

  if (pathname === '/api/appearance' && method === 'POST') {
    const payload = await readJson(req);
    return send(res, await handleAppearance({ v: 1, ...payload },
      { ...ctx, loadSignedAvatar: () => loadSignedAvatar(user.photo_url) }, async () => process.env.JEV_API_KEY?.trim() || ''));
  }
  if (pathname === '/api/previews' && method === 'POST') {
    const { url, kind } = await readJson(req);
    const preview = kind === 'image' ? { image: await savePreviewImage(url, storeImage) } : await getLinkPreview(url, storeImage);
    return send(res, preview);
  }
  if (pathname === '/api/previews/upload' && method === 'POST') {
    return send(res, { image: await uploadPreviewImage(req, storeImage) });
  }
  const image = /^\/api\/previews\/images\/([a-f0-9]{64})$/.exec(pathname);
  if (image && (method === 'GET' || method === 'HEAD')) {
    const row = await readImage(image[1]);
    res.writeHead(200, {
      'Content-Type': row.media_type, 'Content-Length': row.bytes.byteLength, 'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox",
    }).end(method === 'HEAD' ? undefined : row.bytes);
    return;
  }
  const body = method === 'POST' || method === 'PUT' || method === 'PATCH'
    ? await readJson(req, { optional: true, maxBytes: pathname.endsWith('/order') ? 1024 * 1024 : 16384 })
    : undefined;
  const result = await wishlist({ v: 1, method, path: pathname.slice(4) + search, body }, ctx);
  return send(res, result, pathname === '/api/lists' && method === 'POST' ? 201 : 200);
}

export function createBunnyServer() {
  return createServer((req, res) => {
    route(req, res).catch(async error => {
      const known = error instanceof HttpError;
      if (!known) console.error('API request failed:', error?.code || error?.name || 'Error');
      if (!res.headersSent && !res.destroyed) {
        await send(res, { message: known ? error.message : 'Не удалось связаться с приложением. Попробуй ещё раз.' },
          known ? error.status : 500);
      }
    }).catch(() => res.destroy());
  });
}
