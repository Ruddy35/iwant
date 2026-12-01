import { setTimeout as delay } from 'node:timers/promises';
import jpeg from 'jpeg-js';
import { digest } from './storage.ts';

interface AvatarClient {
  call<T>(method: string, args?: object | FormData): Promise<T>;
  download(path: string): Promise<Uint8Array>;
}

interface PhotoSize {
  width: number;
  height: number;
  file_id: string;
  file_unique_id: string;
  file_size?: number;
}

export interface TelegramAvatarInspection {
  changes: { resource: 'telegram-bot'; field: 'profilePhoto'; from: string | null; to: string }[];
  state: { botId: number; remoteId: string | null; currentSha256: string | null; desiredSha256: string };
}

const maxBytes = 10 * 1024 * 1024;
const grid = 32;

function checkSize(bytes: number) {
  if (!Number.isSafeInteger(bytes) || bytes < 1 || bytes > maxBytes) {
    throw new Error('Invalid Telegram avatar file size (maximum 10 MB).');
  }
}

function decodeAvatar(bytes: Uint8Array) {
  checkSize(bytes.length);
  try {
    return jpeg.decode(bytes, {
      useTArray: true, formatAsRGBA: false, tolerantDecoding: false, maxResolutionInMP: 10, maxMemoryUsageInMB: 256,
    });
  } catch {
    throw new Error('Telegram avatar must be a valid JPEG within the decoder limits.');
  }
}

type Avatar = ReturnType<typeof decodeAvatar>;

// Average RGB within corresponding areas. Telegram generates resized JPEGs, so comparing
// the uploaded file digest to the returned thumbnail digest would cause repeated uploads.
function thumbnail(image: Avatar) {
  const rgb = new Float64Array(grid * grid * 3);
  for (let row = 0; row < grid; row++) {
    const top = Math.floor(row * image.height / grid);
    const bottom = Math.max(top + 1, Math.floor((row + 1) * image.height / grid));
    for (let col = 0; col < grid; col++) {
      const left = Math.floor(col * image.width / grid);
      const right = Math.max(left + 1, Math.floor((col + 1) * image.width / grid));
      const cell = (row * grid + col) * 3;
      for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) {
          const pixel = (y * image.width + x) * 3;
          rgb[cell] += image.data[pixel];
          rgb[cell + 1] += image.data[pixel + 1];
          rgb[cell + 2] += image.data[pixel + 2];
        }
      }
      const count = (bottom - top) * (right - left);
      for (let channel = 0; channel < 3; channel++) rgb[cell + channel] /= count;
    }
  }
  return rgb;
}

function matches(desired: Avatar, current: Avatar) {
  if (desired.width * current.height !== desired.height * current.width) return false;
  const a = thumbnail(desired);
  const b = thumbnail(current);
  let squaredError = 0;
  for (let index = 0; index < a.length; index++) {
    const difference = a[index] - b[index];
    // Catch local edits even when most of the artwork is identical.
    if (Math.abs(difference) > 24) return false;
    squaredError += difference * difference;
  }
  return Math.sqrt(squaredError / a.length) <= 3;
}

async function currentPhoto(client: AvatarClient, botId: number) {
  const list = await client.call<{ total_count: number; photos: PhotoSize[][] }>(
    'getUserProfilePhotos', { user_id: botId, limit: 1 },
  );
  if (list?.total_count === 0 && Array.isArray(list.photos) && list.photos.length === 0) return null;
  const sizes = list?.photos?.[0];
  if (!Number.isSafeInteger(list?.total_count) || list.total_count < 1 || !Array.isArray(sizes) || !sizes.length ||
      !sizes.every(size => size && Number.isSafeInteger(size.width) && size.width > 0 &&
        Number.isSafeInteger(size.height) && size.height > 0 && size.file_id && size.file_unique_id)) {
    throw new Error('Telegram returned an invalid profile photo list.');
  }
  const largest = sizes.reduce((a, b) => a.width * a.height >= b.width * b.height ? a : b);
  if (largest.file_size !== undefined) checkSize(largest.file_size);
  const file = await client.call<{ file_path?: string; file_size?: number }>('getFile', { file_id: largest.file_id });
  if (!file?.file_path) throw new Error('Telegram did not return the profile photo file path.');
  if (file.file_size !== undefined) checkSize(file.file_size);
  const bytes = await client.download(file.file_path);
  const image = decodeAvatar(bytes);
  if (image.width !== largest.width || image.height !== largest.height) {
    throw new Error('Telegram avatar dimensions differ from the profile photo metadata.');
  }
  return { image, remoteId: digest(largest.file_unique_id), currentSha256: digest(bytes) };
}

export async function inspectTelegramAvatar(client: AvatarClient, botId: number, desiredBytes: Uint8Array): Promise<TelegramAvatarInspection> {
  const desired = decodeAvatar(desiredBytes);
  if (desired.width !== desired.height) throw new Error('The release avatar must be square.');
  const desiredSha256 = digest(desiredBytes);
  const current = await currentPhoto(client, botId);
  const state = { botId, remoteId: current?.remoteId ?? null, currentSha256: current?.currentSha256 ?? null, desiredSha256 };
  const changes: TelegramAvatarInspection['changes'] = [];
  if (!current || (current.currentSha256 !== desiredSha256 && !matches(desired, current.image))) {
    changes.push({ resource: 'telegram-bot', field: 'profilePhoto', from: state.currentSha256, to: desiredSha256 });
  }
  return { changes, state };
}

export async function applyTelegramAvatar(client: AvatarClient, inspected: TelegramAvatarInspection, desiredBytes: Uint8Array) {
  const { state } = inspected;
  if (digest(desiredBytes) !== state.desiredSha256) throw new Error('The reviewed Telegram avatar file changed.');
  if (!inspected.changes.length) return;
  const current = await inspectTelegramAvatar(client, state.botId, desiredBytes);
  if (!current.changes.length) return;
  if (current.state.remoteId !== state.remoteId || current.state.currentSha256 !== state.currentSha256) {
    throw new Error('The Telegram profile photo changed after inspection. Generate a fresh plan.');
  }

  const form = new FormData();
  form.set('photo', JSON.stringify({ type: 'static', photo: 'attach://avatar' }));
  form.set('avatar', new Blob([Uint8Array.from(desiredBytes)], { type: 'image/jpeg' }), 'avatar.jpg');
  if (await client.call<boolean>('setMyProfilePhoto', form) !== true) throw new Error('Telegram did not accept the profile photo.');
  for (const waitMs of [0, 1000, 2000]) {
    if (waitMs) await delay(waitMs);
    if (!(await inspectTelegramAvatar(client, state.botId, desiredBytes)).changes.length) return;
  }
  throw new Error('Telegram did not confirm the uploaded profile photo. Inspect the bot before retrying.');
}
