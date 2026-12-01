import { db } from 'sdk';
import { decodeBase64, encodeBase64 } from './base64.ts';
import { fail } from './validation.ts';

const imagePrefix = '/api/previews/images/';
const imagePath = /^\/api\/previews\/images\/([a-f0-9]{64})$/;
const demoImage = /^\/demo\/(headphones|watch|backpack)\.webp$/;
const maxBytes = 192 * 1024;

function matches(bytes: Uint8Array, pattern: number[], offset = 0) {
  return pattern.every((byte, index) => bytes[offset + index] === byte);
}

function mediaType(bytes: Uint8Array) {
  if (bytes.length < 16) return '';
  if (matches(bytes, [255, 216, 255])) return 'image/jpeg';
  if (matches(bytes, [137, 80, 78, 71, 13, 10, 26, 10])) return 'image/png';
  if (matches(bytes, [71, 73, 70, 56]) && (bytes[4] === 55 || bytes[4] === 57) && bytes[5] === 97) return 'image/gif';
  if (matches(bytes, [82, 73, 70, 70]) && matches(bytes, [87, 69, 66, 80], 8)) return 'image/webp';
  if (matches(bytes, [102, 116, 121, 112, 97, 118, 105], 4) && (bytes[11] === 102 || bytes[11] === 115)) return 'image/avif';
  return '';
}

export async function normalizeWishImage(input: unknown, previous?: string) {
  if (input === undefined) return previous ?? '';
  if (input === '' || typeof input === 'string' && (input === previous || demoImage.test(input))) return input;
  const id = typeof input === 'string' ? input.match(imagePath)?.[1] : undefined;
  if (id && await db.get('SELECT 1 FROM preview_images WHERE id = :id', { ':id': id })) return input as string;
  return fail(400, 'Загрузи изображение заново.');
}

export async function savePreview(input: { data?: unknown; mediaType?: unknown }) {
  const bytes = decodeBase64(input.data, maxBytes);
  const type = bytes && mediaType(bytes);
  if (!bytes || !type || type !== input.mediaType) return fail(400, 'Не удалось прочитать изображение.');
  const result = await db.get<{ id: string }>('SELECT lower(hex(randomblob(32))) AS id');
  if (!result) throw new Error('Preview identifier unavailable');
  await db.run(
    'INSERT INTO preview_images (id, media_type, bytes, created) VALUES (:id, :type, :bytes, :created)',
    { ':id': result.id, ':type': type, ':bytes': bytes, ':created': Date.now() },
  );
  return { image: imagePrefix + result.id };
}

export async function readPreview(id: unknown) {
  if (typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) return fail(404, 'Изображение не найдено.');
  const row = await db.get<{ media_type: string; bytes: Uint8Array }>(
    'SELECT media_type, bytes FROM preview_images WHERE id = :id', { ':id': id },
  );
  if (!row) return fail(404, 'Изображение не найдено.');
  return { mediaType: row.media_type, data: encodeBase64(row.bytes) };
}
