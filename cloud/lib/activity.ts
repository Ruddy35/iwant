import { db } from 'sdk';
import type { ActivityActor, ActivityEvent, ActivityType, HistoryResponse, Wish } from '../../src/shared/types.ts';
import { earliestReservationDate } from './calendar.ts';
import { ownList, presentList, samples, storedList, storedWish } from './store.ts';
import type { ListRow } from './store.ts';
import { calendarDate, fail } from './validation.ts';
import type { Actor, Fields } from './validation.ts';

const latestBooking = `SELECT MAX(id) FROM wishlist_activity
  WHERE list_id = :list AND wish_id = :wish AND type IN ('reserve','cancel')`;

// Pull the per-list pseudonym from prior events, or create it inside this statement.
// The reservation guard checks the exact event read by the caller, in the same write
// that commits the booking and records the snapshot shown in the owner's history.
async function append(list: ListRow, user: Actor, type: ActivityType, wish?: Wish, date = '', bookingId?: number) {
  const guard = bookingId === undefined ? '' : `AND COALESCE((${latestBooking}), 0) = :booking`;
  const result = await db.run(`INSERT INTO wishlist_activity
    (list_id, at, type, user_id, actor_id, actor, wish_id, wish_title, date)
    SELECT :list, :at, :type, :user,
      COALESCE((SELECT actor_id FROM wishlist_activity WHERE list_id = :list AND user_id = :user LIMIT 1),
        lower(hex(randomblob(12)))), :label, :wish, :title, :date
    FROM wishlist_lists WHERE id = :list AND owner <> :user AND deleted = 0 AND revision = :revision ${guard}`, {
    ':list': list.id, ':at': Date.now(), ':type': type, ':user': user.id, ':label': user.label,
    ':wish': wish?.id ?? null, ':title': wish?.title ?? null, ':date': date, ':revision': list.revision,
    ...(bookingId === undefined ? {} : { ':booking': bookingId }),
  });
  return result.rowsAffected > 0;
}

export async function getList(id: string, user: Actor, record: boolean) {
  const sample = samples.get(id);
  if (sample) return sample;
  let list = await storedList(id);
  if (record && list.owner !== user.id) {
    for (let attempt = 0; !await append(list, user, 'list_view'); attempt++) {
      if (attempt >= 7) fail(409, 'Список уже изменился. Повтори действие.');
      list = await storedList(id);
    }
  }
  return presentList(list, user);
}

export async function visit(id: string, wishId: string, user: Actor, type: 'wish_view' | 'outbound') {
  const sample = samples.get(id);
  if (sample) {
    if (!sample.wishes.some(wish => wish.id === wishId)) fail(404, 'Желание не найдено.');
    return { ok: true };
  }
  for (let attempt = 0; attempt < 8; attempt++) {
    const list = await storedList(id);
    const wish = storedWish(list, wishId);
    if (list.owner === user.id || (type === 'outbound' && !wish.url) || await append(list, user, type, wish)) {
      return { ok: true };
    }
  }
  return fail(409, 'Список уже изменился. Повтори действие.');
}

interface Booking { id: number; type: 'reserve' | 'cancel'; userId: string; date: string }

export async function reserve(id: string, wishId: string, user: Actor, input: Fields | null) {
  const cancel = input === null;
  const date = cancel ? '' : calendarDate(input.date);
  for (let attempt = 0; attempt < 8; attempt++) {
    if (samples.has(id)) fail(403, 'Бронь доступна гостям по ссылке на личный список.');
    const list = await storedList(id);
    if (list.owner === user.id) fail(403, 'Бронь доступна гостям по ссылке на личный список.');
    const wish = storedWish(list, wishId);
    const last = await db.get<Booking>(`SELECT id, type, user_id AS userId, date FROM wishlist_activity
      WHERE id = (${latestBooking})`, { ':list': id, ':wish': wishId });
    const booked = last?.type === 'reserve';
    const mine = booked && last.userId === user.id;
    if ((cancel && !mine) || (!cancel && booked && !mine)) fail(409, 'Бронь уже изменилась. Список обновлён.');
    if (!cancel && mine && date === last.date) return presentList(list, user);
    if (date) {
      const minimum = earliestReservationDate(input?.utcOffsetMinutes);
      if (minimum === null) fail(400, 'Некорректный часовой пояс.');
      if (date < minimum) fail(400, 'Выбери сегодняшнюю или будущую дату.');
    }
    const saved = await append(list, user, cancel ? 'cancel' : 'reserve', wish, cancel ? last!.date : date, last?.id || 0);
    if (saved) return presentList(list, user);
  }
  return fail(409, 'Бронь уже изменилась. Список обновлён.');
}

export async function history(id: string, user: Actor, before?: string, actor?: string): Promise<HistoryResponse> {
  await ownList(id, user);
  const cursor = Number(before);
  const maxId = Number.isSafeInteger(cursor) && cursor > 0 ? cursor : Number.MAX_SAFE_INTEGER;
  const filter = actor && /^[a-f\d]{24}$/.test(actor) ? actor : '';
  const events = await db.all<ActivityEvent>(`SELECT id,at,type,actor_id AS actorId,actor,wish_id AS wishId,
    wish_title AS wishTitle,date FROM wishlist_activity WHERE list_id = :list AND id < :before
    ${filter ? 'AND actor_id = :actor' : ''} ORDER BY id DESC LIMIT 41`,
  { ':list': id, ':before': maxId, ...(filter ? { ':actor': filter } : {}) });
  const actors = await db.all<ActivityActor>(`SELECT actor_id AS actorId, actor FROM wishlist_activity
    WHERE id IN (SELECT MAX(id) FROM wishlist_activity WHERE list_id = :list GROUP BY actor_id) ORDER BY id DESC`,
  { ':list': id });
  return { events: events.slice(0, 40), nextBefore: events.length > 40 ? events[39].id : null, actors };
}
