import { ApiError } from './api-error.ts';
import { getTelegramSdk, inTelegram } from './telegram.ts';

export const cloudBuild = import.meta.env.MODE === 'telegram';
const apiVersion = 1;

export async function serverlessCall<Result>(name: string, data: object, signal?: AbortSignal): Promise<Result> {
  signal?.throwIfAborted();
  if (!inTelegram) throw new Error('Открой вишлист из Telegram.');

  const app = await new Promise<Awaited<ReturnType<typeof getTelegramSdk>>>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Telegram не ответил. Попробуй открыть приложение заново.')), 8000);
    void getTelegramSdk().then(result => {
      clearTimeout(timer);
      resolve(result);
    });
  });
  signal?.throwIfAborted();
  if (!app?.Serverless) throw new Error('Не удалось подключиться к Telegram. Попробуй открыть приложение заново.');
  const sdk = app.Serverless;

  return new Promise<Result>((resolve, reject) => {
    function cleanup() {
      signal?.removeEventListener('abort', abort);
    }
    function abort() {
      cleanup();
      reject(signal?.reason);
    }

    signal?.addEventListener('abort', abort, { once: true });
    try {
      sdk.call(name, { ...data, v: apiVersion }, (error, result) => {
        cleanup();
        if (error) reject(new ApiError(error.message, error.parameters?.status ?? error.status ?? 0));
        else resolve(result as Result);
      });
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}
