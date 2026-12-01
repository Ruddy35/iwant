import { api } from 'sdk';
import type { InvocationContext } from '../validation.ts';

const photoByteLimit = 2 * 1024 * 1024;

export interface ProfileEvidence {
  name: string;
  bio: string;
  photo?: Uint8Array;
  incomplete: boolean;
}

async function loadAvatar(id: number) {
  const result = await api.getUserProfilePhotos({ user_id: id, limit: 1 });
  const eligible = result.photos[0]?.filter(photo =>
    Math.min(photo.width, photo.height) >= 280 && Math.max(photo.width, photo.height) <= 1568
    && (photo.file_size === undefined || photo.file_size <= photoByteLimit));
  const photo = eligible?.sort((left, right) => left.width * left.height - right.width * right.height)[0];
  if (!photo?.file_id) return undefined;

  const bytes = await api.getFileContent(photo.file_id);
  if (bytes.byteLength > photoByteLimit || bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255) return undefined;
  return bytes;
}

export async function loadTelegramProfile(ctx: InvocationContext): Promise<ProfileEvidence> {
  const id = Number(ctx.initData?.user?.id);
  const name = [ctx.initData?.user?.first_name, ctx.initData?.user?.last_name]
    .filter(value => typeof value === 'string').join(' ').trim().slice(0, 128);
  const [bio, botPhoto] = await Promise.allSettled([
    api.getChat({ chat_id: id }).then(chat => typeof chat.bio === 'string' ? chat.bio.slice(0, 256) : ''),
    loadAvatar(id),
  ]);
  let photo = botPhoto.status === 'fulfilled' ? botPhoto.value : undefined;
  let incomplete = bio.status === 'rejected' || botPhoto.status === 'rejected';
  if (!photo && ctx.loadSignedAvatar) {
    try {
      photo = await ctx.loadSignedAvatar();
      if (photo) incomplete = bio.status === 'rejected';
    } catch {
      incomplete = true;
    }
  }
  return {
    name,
    bio: bio.status === 'fulfilled' ? bio.value.trim() : '',
    photo,
    incomplete,
  };
}
