/// <reference path="../../cloud/sdk.d.ts" />
import { downloadPhoto } from './telegram-photo.ts';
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
    return downloadPhoto('https://api.telegram.org/file/bot' + process.env.TELEGRAM_BOT_TOKEN + '/' + path);
  },
};
