import { blob, index, integer, table, text } from 'sdk/db';

// A complete wishlist, including its ordered items, is created in one INSERT.
// A deleted seed keeps its unique owner marker so it cannot be recreated on login.
export const lists = table('wishlist_lists', {
  id: text('id').primaryKey(),
  owner: text('owner').notNull(),
  title: text('title').notNull(),
  note: text('note').notNull(),
  source: text('source').notNull(),
  created: integer('created').notNull(),
  wishes: text('wishes').notNull().default('[]'),
  revision: integer('revision').notNull().default(0),
  seedOwner: text('seed_owner').unique(),
  deleted: integer('deleted').notNull().default(0),
}, t => ({
  owner: index('wishlist_owner_created').on(t.owner, t.deleted, t.created),
}));

// The latest reserve/cancel event for a wish also *is* its reservation state.
export const activity = table('wishlist_activity', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  listId: text('list_id').notNull(),
  at: integer('at').notNull(),
  type: text('type').notNull(),
  userId: text('user_id').notNull(),
  actorId: text('actor_id').notNull(),
  actor: text('actor').notNull(),
  wishId: text('wish_id'),
  wishTitle: text('wish_title'),
  date: text('date').notNull().default(''),
}, t => ({
  byList: index('wishlist_activity_list').on(t.listId, t.id),
  byUser: index('wishlist_activity_user').on(t.listId, t.userId),
  byActor: index('wishlist_activity_actor').on(t.listId, t.actorId, t.id),
  byWish: index('wishlist_activity_wish').on(t.listId, t.wishId, t.id),
}));

export const settings = table('wishlist_settings', {
  name: text('name').primaryKey(),
  value: text('value').notNull(),
});

export const previewImages = table('preview_images', {
  id: text('id').primaryKey(),
  mediaType: text('media_type').notNull(),
  bytes: blob('bytes').notNull(),
  created: integer('created').notNull(),
});

export const appearance = table('wishlist_appearance', {
  userId: text('user_id').primaryKey(),
  look: text('look').notNull().default('editorial'),
  tone: text('tone').notNull().default(''),
  attemptedAt: integer('attempted_at').notNull().default(0),
});
