import { ApiError } from './api-error.ts';
import { telegramInitData } from './telegram.ts';
import { cloudBuild, serverlessCall } from './serverless.ts';

export const bunnyBuild = import.meta.env.MODE === 'bunny';

export function telegramHeaders() {
  const headers = new Headers();
  if (telegramInitData) headers.set('X-Telegram-Init-Data', telegramInitData);
  return headers;
}

export async function api<T = unknown>(
  path: string,
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE' = 'GET',
  data?: object,
  signal?: AbortSignal,
): Promise<T> {
  if (cloudBuild) return serverlessCall<T>('wishlist', { method, path, body: data }, signal);

  const headers = telegramHeaders();
  if (data) headers.set('Content-Type', 'application/json');
  const response = await fetch(`/api${path}`, {
    method,
    headers,
    body: data && JSON.stringify(data),
    signal,
    keepalive: path.endsWith('/outbound'),
  });
  if (!response.ok) {
    const error: { message?: string } = await response.json().catch(() => ({}));
    throw new ApiError(error?.message || 'Не удалось связаться с приложением. Попробуй ещё раз.', response.status);
  }
  return response.json() as Promise<T>;
}
