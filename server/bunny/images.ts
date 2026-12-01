import { randomBytes } from 'node:crypto';
import { db, writeBatch, type Statement } from './database.ts';
import { HttpError } from '../http.ts';

const chunkSize = 1024 * 1024;
const insertImage = 'INSERT INTO preview_images (id, media_type, bytes, created) VALUES (:id, :type, :bytes, :at)';

export async function storeImage(data: Buffer, mediaType: string) {
  const id = randomBytes(32).toString('hex');
  const metadata = { ':id': id, ':type': mediaType, ':at': Date.now() };
  if (data.length <= chunkSize) {
    await db.run(insertImage, { ...metadata, ':bytes': data });
  } else {
    // The existing HTTP upload limit exceeds libSQL's single-value limit. A single
    // transaction publishes the parts with their header, even across container restarts.
    const statements: Statement[] = [{
      sql: insertImage, bindings: { ...metadata, ':bytes': Buffer.alloc(0) },
    }];
    for (let offset = 0; offset < data.length; offset += chunkSize) {
      statements.push({
        sql: 'INSERT INTO preview_image_chunks (image_id, part, bytes) VALUES (:id, :part, :bytes)',
        bindings: { ':id': id, ':part': offset / chunkSize, ':bytes': data.subarray(offset, offset + chunkSize) },
      });
    }
    await writeBatch(statements);
  }
  return '/api/previews/images/' + id;
}

export async function readImage(id: string) {
  const binding = { ':id': id };
  const row = await db.get<{ media_type: string; bytes: Uint8Array }>(
    'SELECT media_type, bytes FROM preview_images WHERE id = :id', binding);
  if (!row) throw new HttpError(404, 'Изображение не найдено.');
  if (row.bytes.byteLength) return row;
  const parts = await db.all<{ bytes: Uint8Array }>(
    'SELECT bytes FROM preview_image_chunks WHERE image_id = :id ORDER BY part', binding);
  if (!parts.length) throw new Error('Missing preview image bytes.');
  return { media_type: row.media_type, bytes: Buffer.concat(parts.map(part => part.bytes)) };
}
