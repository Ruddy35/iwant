import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

export const testBotToken = '123456:wishlist-local-test';
export const testBotUsername = 'wishlist_qa_bot';
export const seedTelegramId = 890199;

async function freePort(): Promise<number> {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  server.close();
  await once(server, 'close');
  return address.port;
}

export async function startServer(root = process.cwd()) {
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const directory = await mkdtemp(resolve(tmpdir(), 'wishlist-check-'));
  const ts = resolve(root, 'server/index.ts');
  const entry = await access(ts).then(() => ts, () => resolve(root, 'server/index.js'));
  const child = spawn(process.execPath, [entry], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      DATABASE_PATH: resolve(directory, 'wishlist.sqlite'),
      PREVIEW_PATH: resolve(directory, 'previews'),
      TELEGRAM_BOT_TOKEN: testBotToken,
      TELEGRAM_BOT_USERNAME: testBotUsername,
      SEED_TELEGRAM_USER_ID: String(seedTelegramId),
    },
  });
  let logs = '';
  child.stdout.on('data', (chunk: Buffer) => { logs += chunk.toString(); });
  child.stderr.on('data', (chunk: Buffer) => { logs += chunk.toString(); });
  let spawnError: Error | undefined;
  child.on('error', error => { spawnError = error; });
  const stopped = new Promise<void>(done => { child.once('close', () => done()); });
  const close = async () => {
    child.kill();
    await stopped;
    await rm(directory, { recursive: true, force: true });
  };
  try {
    for (let attempt = 0; attempt < 70; attempt++) {
      if (child.exitCode !== null || spawnError) throw spawnError || new Error(logs);
      const response = await fetch(origin + '/api/home', { signal: AbortSignal.timeout(300) }).catch(() => undefined);
      if (response?.ok) {
        await response.arrayBuffer();
        return { origin, close, logs: () => logs };
      }
      await sleep(100);
    }
    throw new Error(`Test server did not start\n${logs}`);
  } catch (error) {
    await close();
    throw error;
  }
}

export function initData(id: number, firstName = 'Тестовый гость', age = 0, start = '', photoUrl?: string): string {
  const fields = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000) - age),
    user: JSON.stringify({ id, first_name: firstName, photo_url: photoUrl }),
  });
  if (start) fields.set('start_param', start);
  fields.sort();
  const secret = createHmac('sha256', 'WebAppData').update(testBotToken).digest();
  const hash = createHmac('sha256', secret).update([...fields].map(([key, value]) => `${key}=${value}`).join('\n')).digest('hex');
  fields.set('hash', hash);
  return fields.toString();
}

export function createClient(origin: string, telegramData = '') {
  let cookie = '';
  return {
    cookie: () => cookie,
    async request(path: string, init: RequestInit = {}) {
      const headers = new Headers(init.headers);
      if (cookie) headers.set('Cookie', cookie);
      if (telegramData) headers.set('X-Telegram-Init-Data', telegramData);
      const response = await fetch(origin + path, { ...init, headers, signal: AbortSignal.timeout(12_000) });
      cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
      return response;
    },
    async json<T>(path: string, method = 'GET', data?: unknown, status = 200): Promise<T> {
      const response = await this.request('/api' + path, {
        method,
        ...(data === undefined ? {} : {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        }),
      });
      const value = await response.text();
      assert.equal(response.status, status, `${method} /api${path}: ${value}`);
      return JSON.parse(value) as T;
    },
  };
}

export function futureDate(): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + 14);
  return date.toISOString().slice(0, 10);
}
