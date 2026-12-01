/// <reference path="../../cloud/sdk.d.ts" />
import { HttpError } from '../http.ts';
export { db } from './database.ts';

export class EndpointError extends HttpError {
  constructor(message: string, parameters?: { status?: number }) {
    super(parameters?.status ?? 500, message);
  }
}

export const fetch: typeof import('sdk').fetch = (url, init) =>
  globalThis.fetch(url, { ...init, signal: AbortSignal.timeout(10000), redirect: 'error' });

async function botRequest<T>(method: string, params: object): Promise<T> {
  const response = await fetch('https://api.telegram.org/bot' + process.env.TELEGRAM_BOT_TOKEN + '/' + method, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params),
  });
  if (!response.ok) throw new Error('Telegram Bot API unavailable.');
  const result = await response.json() as { ok: boolean; result: T };
  if (!result.ok) throw new Error('Telegram Bot API unavailable.');
  return result.result;
}

export const api: typeof import('sdk').api = {
  getChat: params => botRequest('getChat', params),
  getUserProfilePhotos: params => botRequest('getUserProfilePhotos', params),
  async getFileContent(fileId) {
    const { file_path: path } = await botRequest<{ file_path?: string }>('getFile', { file_id: fileId });
    if (!path || !/^[\w./-]+$/.test(path) || path.includes('..')) throw new Error('Invalid Telegram file.');
    const response = await globalThis.fetch('https://api.telegram.org/file/bot' + process.env.TELEGRAM_BOT_TOKEN + '/' + path,
      { signal: AbortSignal.timeout(10000), redirect: 'error' });
    if (!response.ok || !response.body) throw new Error('Telegram profile photo unavailable.');
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 2 * 1024 * 1024) {
        await reader.cancel();
        throw new Error('Telegram profile photo too large.');
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks, size);
  },
};
