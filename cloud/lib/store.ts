import { db } from 'sdk';
import type { ListSummary, Wish, Wishlist } from '../../src/shared/types.ts';
import { demo, demos, example } from './demo.ts';
import { needsReorder, readWishOrder } from './wish-order.ts';
import { normalizeWishImage } from './preview.ts';
import { fail, field, fields, webUrl } from './validation.ts';
import type { Actor, Fields } from './validation.ts';

export interface ListRow {
  id: string; owner: string; title: string; note: string; source: string; wishes: string; revision: number;
}
export const samples = new Map(demos.map(list => [list.id, list]));

async function newId() {
  const row = await db.get<{ hex: string }>('SELECT lower(hex(randomblob(16))) AS hex');
  if (!row) throw new Error('Could not generate ID');
  const hex = row.hex;
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export async function storedList(id: string) {
  const row = await db.get<ListRow>(`SELECT id, owner, title, note, source, wishes, revision
    FROM wishlist_lists WHERE id = :id AND deleted = 0`, { ':id': id });
  if (!row) fail(404, 'Вишлист не найден.');
  return row;
}

export async function ownList(id: string, user: Actor) {
  if (samples.has(id)) fail(403, 'Изменить список может его автор.');
  const list = await storedList(id);
  if (list.owner !== user.id) fail(403, 'Изменить список может его автор.');
  return list;
}

export function listWishes(list: ListRow): Wish[] {
  return JSON.parse(list.wishes) as Wish[];
}

export function storedWish(list: ListRow, id: string) {
  const item = listWishes(list).find(wish => wish.id === id);
  if (!item) fail(404, 'Желание не найдено.');
  return item;
}

export async function presentList(list: ListRow, user: Actor): Promise<Wishlist> {
  const bookings = await db.all<{ wishId: string; userId: string; date: string }>(`
    SELECT wish_id AS wishId, user_id AS userId, date FROM wishlist_activity
    WHERE type = 'reserve' AND id IN (
      SELECT MAX(id) FROM wishlist_activity
      WHERE list_id = :id AND type IN ('reserve','cancel') GROUP BY wish_id
    )`, { ':id': list.id });
  const byWish = new Map(bookings.map(booking => [booking.wishId, booking]));
  const editable = list.owner === user.id;
  const wishes = listWishes(list).map(wish => {
    const booking = byWish.get(wish.id);
    const mine = booking?.userId === user.id;
    const { id, title, note, price, url, image } = wish;
    return { id, title, note, price, url, image, reserved: Boolean(booking), mine,
      date: (mine || editable) && booking ? booking.date : '' };
  });
  return { id: list.id, title: list.title, source: list.source, note: list.note, editable, wishes };
}

async function insertList(user: Actor, data: Pick<Wishlist, 'title' | 'note' | 'source' | 'wishes'>, seed = false) {
  const id = await newId();
  await db.run(`INSERT INTO wishlist_lists (id, owner, title, note, source, wishes, created, seed_owner)
    VALUES (:id,:owner,:title,:note,:source,:wishes,:at,:seed)
    ON CONFLICT(seed_owner) DO NOTHING`, {
    ':id': id, ':owner': user.id, ':title': data.title, ':note': data.note, ':source': data.source,
    ':wishes': JSON.stringify(data.wishes), ':at': Date.now(), ':seed': seed ? user.id : null,
  });
  return id;
}

export async function homeLists(user: Actor) {
  const settings = await db.all<{ name: string; value: string }>(
    "SELECT name, value FROM wishlist_settings WHERE name IN ('bot_username','seed_telegram_user_id')",
  );
  const config = new Map(settings.map(row => [row.name, row.value]));
  if (user.id === 'telegram:' + config.get('seed_telegram_user_id')) {
    const seed = await db.get('SELECT 1 FROM wishlist_lists WHERE seed_owner = :owner', { ':owner': user.id });
    if (!seed) await insertList(user, example, true);
  }
  const lists = await db.all<ListSummary>(`SELECT id,title,note,json_array_length(wishes) AS count,
    COALESCE((SELECT json_extract(value, '$.image') FROM json_each(wishes)
      WHERE json_extract(value, '$.image') <> '' ORDER BY key LIMIT 1), '') AS cover
    FROM wishlist_lists WHERE owner = :owner AND deleted = 0 ORDER BY created DESC, rowid DESC`, { ':owner': user.id });
  const handle = config.get('bot_username') || '';
  return { lists, demo, demos, botUsername: /^[a-z\d_]{5,32}$/i.test(handle) ? handle : '' };
}

function listValues(data: Fields) {
  return { title: field(data.title, 72, true), note: field(data.note, 240) };
}

export async function createList(user: Actor, input: Fields) {
  const template = input.copyDemo === true && samples.get(String(input.demoId || demo.id));
  if (input.copyDemo === true && !template) fail(404, 'Пример не найден.');
  const id = await insertList(user, template || { ...listValues(input), source: '', wishes: [] });
  return presentList(await storedList(id), user);
}

export async function editList(id: string, user: Actor, input: Fields) {
  await ownList(id, user);
  const { title, note } = listValues(input);
  await db.run(`UPDATE wishlist_lists SET title = :title, note = :note
    WHERE id = :id AND owner = :owner AND deleted = 0`,
    { ':title': title, ':note': note, ':id': id, ':owner': user.id });
  return presentList(await storedList(id), user);
}

export async function deleteList(id: string, user: Actor) {
  if (samples.has(id)) fail(403, 'Изменить список может его автор.');
  // The tombstone closes the list to writes before history is cleared. Every step can be retried.
  const result = await db.run(`UPDATE wishlist_lists SET deleted = 1, title = '', note = '', source = '', wishes = '[]'
    WHERE id = :id AND owner = :owner`, { ':id': id, ':owner': user.id });
  if (!result.rowsAffected) await ownList(id, user);
  await db.run('DELETE FROM wishlist_activity WHERE list_id = :id', { ':id': id });
  await db.run('DELETE FROM wishlist_lists WHERE id = :id AND deleted = 1 AND seed_owner IS NULL', { ':id': id });
  return { deleted: true };
}

function saveWishes(list: ListRow, wishes: string) {
  return db.run(`UPDATE wishlist_lists SET wishes = :wishes, revision = revision + 1
    WHERE id = :id AND owner = :owner AND deleted = 0 AND revision = :revision`, {
    ':id': list.id, ':owner': list.owner, ':revision': list.revision, ':wishes': wishes,
  });
}

export async function reorderWishes(id: string, user: Actor, input: Fields) {
  let list = await ownList(id, user);
  const order = readWishOrder(input, fail);
  for (let attempt = 0; attempt < 8; attempt++) {
    const wishes = listWishes(list);
    if (!needsReorder(wishes.map(wish => wish.id), order, fail)) return presentList(list, user);
    const byId = new Map(wishes.map(wish => [wish.id, wish]));
    const reordered = JSON.stringify(order.wishIds.map(wishId => byId.get(wishId)!));
    const result = await saveWishes(list, reordered);
    if (result.rowsAffected) return presentList({ ...list, wishes: reordered }, user);
    list = await ownList(id, user);
  }
  return fail(409, 'Список уже изменился. Повтори действие.');
}

const editableWishFields = ['title', 'note', 'price', 'url', 'image'] as const;

function expectedWish(value: unknown) {
  if (value === undefined) return;
  const expected = fields(value);
  if (editableWishFields.some(key => typeof expected[key] !== 'string')) {
    fail(400, 'Нужны исходные значения полей желания.');
  }
  return expected;
}

export async function changeWish(id: string, user: Actor, wishId: string | undefined, input: Fields | null) {
  let list = await ownList(id, user);
  const previous = wishId && input ? storedWish(list, wishId) : undefined;
  const expected = wishId && input ? expectedWish(input.ifMatch) : undefined;
  const itemId = wishId || await newId();
  const item = input && {
    id: itemId, title: field(input.title, 120, true), note: field(input.note, 600),
    price: field(input.price, 48), url: webUrl(input.url),
    image: await normalizeWishImage(input.image, previous ? previous.image : undefined),
  };
  for (let attempt = 0; attempt < 8; attempt++) {
    const wishes = listWishes(list);
    const index = wishes.findIndex(wish => wish.id === itemId);
    if (wishId && item && index < 0) fail(404, 'Желание не найдено.');
    if (!item && index < 0) return presentList(list, user);
    if (!item) wishes.splice(index, 1);
    else if (wishId) {
      const current = wishes[index];
      if (expected && editableWishFields.some(key => current[key] !== expected[key])) {
        fail(409, 'Желание уже изменилось. Открой его заново.');
      }
      // Merge into the latest revision, retaining fields written by a newer release.
      wishes[index] = { ...current, ...item };
    }
    else wishes.unshift(item);
    const result = await saveWishes(list, JSON.stringify(wishes));
    list = await ownList(id, user);
    if (result.rowsAffected) return presentList(list, user);
  }
  return fail(409, 'Список уже изменился. Повтори действие.');
}
