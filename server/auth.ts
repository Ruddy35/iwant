import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { HttpError } from './http.ts';

const botToken = process.env.TELEGRAM_BOT_TOKEN;
const telegramKey = botToken ? createHmac('sha256', 'WebAppData').update(botToken).digest() : null;
const username = process.env.TELEGRAM_BOT_USERNAME || '';
export const botUsername = /^[a-z\d_]{5,32}$/i.test(username) ? username : '';
export const uuidPattern = '[a-f\\d]{8}-[a-f\\d]{4}-[a-f\\d]{4}-[a-f\\d]{4}-[a-f\\d]{12}';

export interface UserIdentity {
  id: string;
  label: string;
}

export function verifiedTelegramUser(initData: string | string[] | undefined) {
  if (typeof initData !== 'string' || !telegramKey) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash || !/^[a-f\d]{64}$/.test(hash) || new Set(params.keys()).size !== params.size) return null;
  params.delete('hash');
  params.sort();
  const data = [...params].map(([key, value]) => `${key}=${value}`).join('\n');
  const signature = createHmac('sha256', telegramKey).update(data).digest();
  const age = Math.floor(Date.now() / 1000) - Number(params.get('auth_date'));
  if (!timingSafeEqual(signature, Buffer.from(hash, 'hex')) || !Number.isFinite(age) || age < -60 || age > 86400) return null;
  try {
    const { id, first_name, last_name, username, photo_url } = JSON.parse(params.get('user') || 'null') as Record<string, unknown>;
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) return null;
    return { id, first_name, last_name, username, photo_url };
  } catch {
    return null;
  }
}

const sessionCookie = new RegExp(`(?:^|;\\s*)wishlist_session=(${uuidPattern})(?:;|$)`);

export function getUser(req: IncomingMessage, res: ServerResponse): UserIdentity {
  const initData = req.headers['x-telegram-init-data'];
  if (initData && telegramKey) {
    const user = verifiedTelegramUser(initData);
    if (!user) throw new HttpError(401, 'Не удалось подтвердить вход. Открой приложение заново в Telegram.');
    const name = [user.first_name, user.last_name].filter(value => typeof value === 'string').join(' ').trim();
    const handle = typeof user.username === 'string' && user.username ? `@${user.username}` : '';
    return { id: `telegram:${user.id}`, label: (name || handle || 'Пользователь Telegram').slice(0, 120) };
  }
  let id = req.headers.cookie?.match(sessionCookie)?.[1];
  if (!id) {
    id = randomUUID();
    const secure = ('encrypted' in req.socket && req.socket.encrypted) || req.headers['x-forwarded-proto'] === 'https';
    res.setHeader('Set-Cookie', `wishlist_session=${id}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000${secure ? '; Secure' : ''}`);
  }
  return { id: `guest:${id}`, label: '' };
}
