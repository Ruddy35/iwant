CREATE TABLE IF NOT EXISTS wishlist_lists (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL, note TEXT NOT NULL,
  source TEXT NOT NULL, created INTEGER NOT NULL, wishes TEXT NOT NULL DEFAULT '[]',
  revision INTEGER NOT NULL DEFAULT 0, seed_owner TEXT UNIQUE, deleted INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS wishlist_owner_created ON wishlist_lists(owner, deleted, created);

CREATE TABLE IF NOT EXISTS wishlist_activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT, list_id TEXT NOT NULL, at INTEGER NOT NULL,
  type TEXT NOT NULL, user_id TEXT NOT NULL, actor_id TEXT NOT NULL, actor TEXT NOT NULL,
  wish_id TEXT, wish_title TEXT, date TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS wishlist_activity_list ON wishlist_activity(list_id, id);
CREATE INDEX IF NOT EXISTS wishlist_activity_user ON wishlist_activity(list_id, user_id);
CREATE INDEX IF NOT EXISTS wishlist_activity_actor ON wishlist_activity(list_id, actor_id, id);
CREATE INDEX IF NOT EXISTS wishlist_activity_wish ON wishlist_activity(list_id, wish_id, id);

CREATE TABLE IF NOT EXISTS wishlist_settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS preview_images (
  id TEXT PRIMARY KEY, media_type TEXT NOT NULL, bytes BLOB NOT NULL, created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS wishlist_appearance (
  user_id TEXT PRIMARY KEY, look TEXT NOT NULL DEFAULT 'editorial', tone TEXT NOT NULL DEFAULT '',
  attempted_at INTEGER NOT NULL DEFAULT 0
);

-- A large image has an empty preview_images.bytes and ordered chunks in this table.
CREATE TABLE IF NOT EXISTS preview_image_chunks (
  image_id TEXT NOT NULL, part INTEGER NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY(image_id, part)
);
