import { api } from '../../platform/api.ts';
import { telegramInitData } from '../../platform/telegram.ts';

import type { LinkPreview } from '../../shared/types.ts';

export type ImagePreview = Pick<LinkPreview, 'image'>;

export function linkPreview(url: string): Promise<LinkPreview> {
  return api<LinkPreview>('/previews', 'POST', { url });
}

export function importPreviewImage(url: string): Promise<ImagePreview> {
  return api<ImagePreview>('/previews', 'POST', { url, kind: 'image' });
}

export async function uploadPreviewImage(file: File): Promise<ImagePreview> {
  const headers = new Headers({ 'Content-Type': file.type || 'application/octet-stream' });
  if (telegramInitData) headers.set('X-Telegram-Init-Data', telegramInitData);
  const response = await fetch('/api/previews/upload', { method: 'POST', headers, body: file });
  const result: unknown = await response.json().catch(() => null);
  if (response.ok && result && typeof result === 'object' && 'image' in result && typeof result.image === 'string' && result.image) {
    return { image: result.image };
  }
  const message = result && typeof result === 'object' && 'message' in result && typeof result.message === 'string' ? result.message : '';
  throw new Error(message || 'Не удалось загрузить фото.');
}
