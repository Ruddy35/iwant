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

function getTelegramUser(initData: string, key: Buffer): UserIdentity | null {
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash || !/^[a-f\d]{64}$/.test(hash)) return null;
  params.delete('hash');
  params.sort();
  const data = [...params].map(([key, value]) => `${key}=${value}`).join('\n');
  const signature = createHmac('sha256', key).update(data).digest();
  const age = Math.floor(Date.now() / 1000) - Number(params.get('auth_date'));
  if (!timingSafeEqual(signature, Buffer.from(hash, 'hex')) || !Number.isFinite(age) || age < -60 || age > 86400) return null;
  try {
    const { id, first_name, last_name, username } = JSON.parse(params.get('user') || 'null') as Record<string, unknown>;
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) return null;
    const name = [first_name, last_name].filter(value => typeof value === 'string').join(' ').trim();
    const handle = typeof username === 'string' && username ? `@${username}` : '';
    return { id: `telegram:${id}`, label: (name || handle || 'Пользователь Telegram').slice(0, 120) };
  } catch {
    return null;
  }
}

const sessionCookie = new RegExp(`(?:^|;\\s*)wishlist_session=(${uuidPattern})(?:;|$)`);

export function getUser(req: IncomingMessage, res: ServerResponse): UserIdentity {
  const initData = req.headers['x-telegram-init-data'];
  if (initData && telegramKey) {
    const user = typeof initData === 'string' ? getTelegramUser(initData, telegramKey) : null;
    if (!user) throw new HttpError(401, 'Не удалось подтвердить вход. Открой приложение заново в Telegram.');
    return user;
  }
  let id = req.headers.cookie?.match(sessionCookie)?.[1];
  if (!id) {
    id = randomUUID();
    const secure = ('encrypted' in req.socket && req.socket.encrypted) || req.headers['x-forwarded-proto'] === 'https';
    res.setHeader('Set-Cookie', `wishlist_session=${id}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000${secure ? '; Secure' : ''}`);
  }
  return { id: `guest:${id}`, label: '' };
}
