import { randomUUID } from 'node:crypto';
import { demo, demos, example, isDemoPhoto } from '../src/features/wishlists/demo.ts';
import { earliestReservationDate } from '../src/shared/calendar.ts';
import type { ActivityType, ListSummary, Wish, Wishlist } from '../src/shared/types.ts';
import { needsReorder, readWishOrder } from '../src/shared/wish-order.ts';
import { recordActivity } from './activity.ts';
import type { UserIdentity } from './auth.ts';
import { db, transaction } from './db.ts';
import { HttpError } from './http.ts';
import type { JsonObject } from './http.ts';
import { isPreviewImagePath, savePreviewImage } from './previews.ts';

const demoById = new Map(demos.map(list => [list.id, list]));
const seedTelegramId = process.env.SEED_TELEGRAM_USER_ID || '';
const seedOwner = /^\d{1,16}$/.test(seedTelegramId) ? `telegram:${seedTelegramId}` : '';

type StoredList = Pick<Wishlist, 'id' | 'title' | 'note' | 'source'> & { owner: string };
type StoredWish = Pick<Wish, 'id' | 'title' | 'url' | 'image'> & { reserver: string | null; date: string };
type WishValues = Pick<Wish, 'title' | 'note' | 'price' | 'url' | 'image'>;
type ListValues = Pick<Wishlist, 'title' | 'note'> & Partial<Pick<Wishlist, 'source' | 'wishes'>>;
type WishVisit = Extract<ActivityType, 'wish_view' | 'outbound'>;

const selectList = db.prepare('SELECT id, owner, title, note, source FROM lists WHERE id = ?');
const selectWish = db.prepare(`
  SELECT id, title, url, image, reserved_by AS reserver, reservation_date AS date
  FROM wishes WHERE list_id = ? AND id = ?
`);
const selectLists = db.prepare(`
  SELECT id, title, note, (SELECT COUNT(*) FROM wishes WHERE list_id = lists.id) AS count,
    COALESCE((SELECT image FROM wishes WHERE list_id = lists.id AND image <> ''
      ORDER BY sort_position ASC NULLS FIRST, created DESC, rowid DESC LIMIT 1), '') AS cover
  FROM lists WHERE owner = ? ORDER BY created DESC, rowid DESC
`);
const selectListWishes = db.prepare(`
  SELECT id, title, note, price, url, image,
    reserved_by IS NOT NULL AS reserved, COALESCE(reserved_by = ?, 0) AS mine,
    CASE WHEN ? OR reserved_by = ? THEN reservation_date ELSE '' END AS date
  FROM wishes WHERE list_id = ? ORDER BY sort_position ASC NULLS FIRST, created DESC, rowid DESC
`);
const hasSeed = db.prepare('SELECT 1 FROM seeded_examples WHERE owner = ?');
const markSeed = db.prepare('INSERT OR IGNORE INTO seeded_examples (owner) VALUES (?)');
const insertWishRow = db.prepare(`
  INSERT INTO wishes (id, list_id, title, note, price, url, image, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
`);
const insertListRow = db.prepare(`
  INSERT INTO lists (id, owner, title, note, source, created) VALUES (?, ?, ?, ?, ?, ?)
`);
const updateListRow = db.prepare('UPDATE lists SET title = ?, note = ? WHERE id = ?');
const deleteListRow = db.prepare('DELETE FROM lists WHERE id = ?');
const updateWishRow = db.prepare(`
  UPDATE wishes SET title = ?, note = ?, price = ?, url = ?, image = ? WHERE id = ? AND list_id = ?
`);
const deleteWishRow = db.prepare('DELETE FROM wishes WHERE id = ? AND list_id = ?');
const setWishPosition = db.prepare('UPDATE wishes SET sort_position = ? WHERE list_id = ? AND id = ?');
const updateReservation = db.prepare('UPDATE wishes SET reserved_by = ?, reservation_date = ? WHERE id = ? AND list_id = ?');

function field(input: unknown, limit: number, required = false) {
  const value = typeof input === 'string' ? input.trim() : '';
  if (value.length > limit) throw new HttpError(400, `Максимум ${limit} символов в поле.`);
  if (required && !value) throw new HttpError(400, 'Введи название.');
  return value;
}

function webUrl(input: unknown) {
  const value = field(input, 2000);
  if (!value) return '';
  try {
    const url = new URL(value);
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch {
    // Invalid URLs and unsupported schemes use the same message.
  }
  throw new HttpError(400, 'Введи полную ссылку с https:// или http://.');
}

function listValues(input: JsonObject): ListValues {
  return { title: field(input.title, 72, true), note: field(input.note, 240) };
}

async function wishImage(input: unknown, previous?: string) {
  if (typeof input === 'string' && (isDemoPhoto(input) || isPreviewImagePath(input))) return input;
  const url = webUrl(input);
  if (!url || url === previous) return url;
  const local = await savePreviewImage(url);
  if (!local) throw new HttpError(422, 'Не удалось сохранить фото по ссылке.');
  return local;
}

async function wishValues(input: JsonObject, previousImage?: string): Promise<WishValues> {
  return {
    title: field(input.title, 120, true),
    note: field(input.note, 600),
    price: field(input.price, 48),
    url: webUrl(input.url),
    image: await wishImage(input.image, previousImage),
  };
}

function storedList(id: string) {
  const list = selectList.get(id) as StoredList | undefined;
  if (!list) throw new HttpError(404, 'Вишлист не найден.');
  return list;
}

export function ownList(id: string, user: UserIdentity) {
  if (demoById.has(id) || storedList(id).owner !== user.id) {
    throw new HttpError(403, 'Изменить список может его автор.');
  }
}

function storedWish(listId: string, wishId: string) {
  const wish = selectWish.get(listId, wishId) as StoredWish | undefined;
  if (!wish) throw new HttpError(404, 'Желание не найдено.');
  return wish;
}

export function getLists(user: UserIdentity): ListSummary[] {
  if (user.id === seedOwner && !hasSeed.get(user.id)) {
    transaction(() => {
      const marker = markSeed.run(user.id);
      if (marker.changes) insertList(user.id, example);
    });
  }
  return selectLists.all(user.id) as unknown as ListSummary[];
}

export function getList(id: string, user: UserIdentity, recordView = false): Wishlist {
  const sample = demoById.get(id);
  if (sample) return sample;
  const { owner, ...list } = storedList(id);
  const editable = owner === user.id;
  const wishes = selectListWishes.all(user.id, Number(editable), user.id, id) as unknown as Wish[];
  if (recordView && !editable) recordActivity(id, user, 'list_view');
  return { ...list, editable, wishes };
}

function insertWish(listId: string, item: WishValues) {
  insertWishRow.run(randomUUID(), listId, item.title, item.note, item.price, item.url, item.image, Date.now());
}

function insertList(owner: string, data: ListValues) {
  const id = randomUUID();
  insertListRow.run(id, owner, data.title, data.note, data.source || '', Date.now());
  for (const wish of [...(data.wishes || [])].reverse()) insertWish(id, wish);
  return id;
}

export function createList(user: UserIdentity, input: JsonObject): Wishlist {
  const idToCopy = input.demoId || demo.id;
  const source = input.copyDemo === true && typeof idToCopy === 'string' && demoById.get(idToCopy);
  if (input.copyDemo === true && !source) throw new HttpError(404, 'Пример не найден.');
  const data = source || listValues(input);
  const id = transaction(() => insertList(user.id, data));
  return getList(id, user);
}

export function editList(id: string, user: UserIdentity, input: JsonObject) {
  ownList(id, user);
  const { title, note } = listValues(input);
  updateListRow.run(title, note, id);
  return getList(id, user);
}

export function deleteList(id: string, user: UserIdentity) {
  ownList(id, user);
  deleteListRow.run(id);
  return { deleted: true };
}

export function reorderWishes(id: string, user: UserIdentity, input: JsonObject) {
  return transaction(() => {
    ownList(id, user);
    const fail = (status: number, message: string): never => { throw new HttpError(status, message); };
    const order = readWishOrder(input, fail);
    const list = getList(id, user);
    if (!needsReorder(list.wishes.map(wish => wish.id), order, fail)) return list;
    order.wishIds.forEach((wishId, index) => setWishPosition.run(index, id, wishId));
    return getList(id, user);
  });
}

export async function addWish(listId: string, user: UserIdentity, input: JsonObject) {
  ownList(listId, user);
  const item = await wishValues(input);
  transaction(() => {
    ownList(listId, user);
    insertWish(listId, item);
  });
  return getList(listId, user);
}

export async function editWish(listId: string, wishId: string, user: UserIdentity, input: JsonObject) {
  ownList(listId, user);
  const previous = storedWish(listId, wishId);
  const { title, note, price, url, image } = await wishValues(input, previous.image);
  const result = updateWishRow.run(title, note, price, url, image, wishId, listId);
  if (!result.changes) throw new HttpError(404, 'Желание не найдено.');
  return getList(listId, user);
}

export function deleteWish(listId: string, wishId: string, user: UserIdentity) {
  ownList(listId, user);
  deleteWishRow.run(wishId, listId);
  return getList(listId, user);
}

function calendarDate(input: unknown) {
  if (input === undefined || input === '') return '';
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input)) {
    const date = new Date(input);
    if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === input) return input;
  }
  throw new HttpError(400, 'Укажи дату в формате ГГГГ-ММ-ДД.');
}

export function reserveWish(listId: string, wishId: string, user: UserIdentity, input: JsonObject | null) {
  const cancel = input === null;
  const date = cancel ? '' : calendarDate(input.date);
  transaction(() => {
    if (demoById.has(listId) || storedList(listId).owner === user.id) {
      throw new HttpError(403, 'Бронь доступна гостям по ссылке на личный список.');
    }
    const wish = storedWish(listId, wishId);
    const mine = wish.reserver === user.id;
    if (cancel ? !mine : wish.reserver && !mine) {
      throw new HttpError(409, 'Бронь уже изменилась. Список обновлён.');
    }
    if (!cancel && mine && wish.date === date) return;
    if (date) {
      const minimum = earliestReservationDate(input?.utcOffsetMinutes);
      if (minimum === null) throw new HttpError(400, 'Некорректный часовой пояс.');
      if (date < minimum) throw new HttpError(400, 'Выбери сегодняшнюю или будущую дату.');
    }
    updateReservation.run(cancel ? null : user.id, date, wishId, listId);
    recordActivity(listId, user, cancel ? 'cancel' : 'reserve', wish, cancel ? wish.date : date);
  });
  return getList(listId, user);
}

export function recordWishVisit(listId: string, wishId: string, user: UserIdentity, type: WishVisit) {
  const sample = demoById.get(listId);
  if (sample) {
    if (!sample.wishes.some(wish => wish.id === wishId)) {
      throw new HttpError(404, 'Желание не найдено.');
    }
    return { ok: true };
  }
  const { owner } = storedList(listId);
  const wish = storedWish(listId, wishId);
  if (owner !== user.id && (type !== 'outbound' || wish.url)) recordActivity(listId, user, type, wish);
  return { ok: true };
}
