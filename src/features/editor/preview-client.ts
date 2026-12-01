import { api } from '../../platform/api.ts';
import { cloudBuild, serverlessCall } from '../../platform/serverless.ts';
import { telegramInitData } from '../../platform/telegram.ts';

import type { LinkPreview } from '../../shared/types.ts';

export type ImagePreview = Pick<LinkPreview, 'image'>;

export async function linkPreview(url: string): Promise<LinkPreview> {
  if (cloudBuild) {
    const reader = await import('./readable-preview.ts');
    try {
      const result = await reader.readableLinkPreview(url);
      const image = result.image ? await importPreviewImage(result.image).catch(() => ({ image: '' })) : { image: '' };
      return { ...result, ...image };
    } catch {
      return { title: '', description: '', image: '' };
    }
  }
  return api<LinkPreview>('/previews', 'POST', { url });
}

export async function importPreviewImage(url: string): Promise<ImagePreview> {
  if (cloudBuild) {
    const reader = await import('./readable-preview.ts');
    return uploadPreviewImage(await reader.readPreviewImage(url));
  }
  return api<ImagePreview>('/previews', 'POST', { url, kind: 'image' });
}

export async function uploadPreviewImage(file: Blob): Promise<ImagePreview> {
  if (cloudBuild) {
    const reader = await import('./readable-preview.ts');
    const photo = await reader.toStoredPhoto(file);
    const data = await reader.imageData(photo);
    return serverlessCall<ImagePreview>('wishlistPreview', { kind: 'upload', data, mediaType: photo.type });
  }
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
