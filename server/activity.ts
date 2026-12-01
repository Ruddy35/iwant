import { createHash } from 'node:crypto';
import type { ActivityActor, ActivityEvent, ActivityType, HistoryResponse, Wish } from '../src/shared/types.ts';
import type { UserIdentity } from './auth.ts';
import { db } from './db.ts';

const insertActivity = db.prepare(`
  INSERT INTO activity (list_id, at, type, actor_id, actor, wish_id, wish_title, date)
  SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM lists WHERE id = ?)
`);
const activityFields = 'id, at, type, actor_id AS actorId, actor, wish_id AS wishId, wish_title AS wishTitle, date';
const allActivity = db.prepare(`
  SELECT ${activityFields} FROM activity
  WHERE list_id = ? AND id < ? ORDER BY id DESC LIMIT ?
`);
const actorActivity = db.prepare(`
  SELECT ${activityFields} FROM activity
  WHERE list_id = ? AND actor_id = ? AND id < ? ORDER BY id DESC LIMIT ?
`);
const activityActors = db.prepare(`
  SELECT actor_id AS actorId, actor FROM activity
  WHERE id IN (SELECT MAX(id) FROM activity WHERE list_id = ? GROUP BY actor_id)
  ORDER BY id DESC
`);

export function recordActivity(
  listId: string,
  user: UserIdentity,
  type: ActivityType,
  wish: Pick<Wish, 'id' | 'title'> | null = null,
  date = '',
) {
  const actorId = createHash('sha256').update(`${listId}:${user.id}`).digest('hex').slice(0, 24);
  const actor = user.label || `Гость ${actorId.slice(0, 6).toUpperCase()}`;
  insertActivity.run(listId, Date.now(), type, actorId, actor, wish?.id || null, wish?.title || null, date, listId);
}

export function getActivity(
  listId: string, { before, actor }: { before: string | null; actor: string | null },
): HistoryResponse {
  const pageSize = 40;
  const cursor = Number(before);
  const maxId = Number.isSafeInteger(cursor) && cursor > 0 ? cursor : Number.MAX_SAFE_INTEGER;
  const actorId = /^[a-f\d]{24}$/.test(actor || '') ? actor : null;
  const events = (actorId
    ? actorActivity.all(listId, actorId, maxId, pageSize + 1)
    : allActivity.all(listId, maxId, pageSize + 1)) as unknown as ActivityEvent[];
  const nextBefore = events.length > pageSize ? events[pageSize - 1].id : null;
  const actors = activityActors.all(listId) as unknown as ActivityActor[];
  return { events: events.slice(0, pageSize), nextBefore, actors };
}
