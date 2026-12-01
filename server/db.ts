import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const databasePath = resolve(process.env.DATABASE_PATH || 'data/wishlist.sqlite');
await mkdir(dirname(databasePath), { recursive: true });
export const db = new DatabaseSync(databasePath);
db.exec(`
  PRAGMA busy_timeout = 5000;
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS lists (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL, note TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS wishes (
    id TEXT PRIMARY KEY, list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
    title TEXT NOT NULL, note TEXT NOT NULL, price TEXT NOT NULL, url TEXT NOT NULL,
    image TEXT NOT NULL, reserved_by TEXT, created INTEGER NOT NULL,
    reservation_date TEXT NOT NULL DEFAULT '', sort_position INTEGER
  );
  CREATE TABLE IF NOT EXISTS activity (
    id INTEGER PRIMARY KEY, list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
    at INTEGER NOT NULL, type TEXT NOT NULL, actor_id TEXT NOT NULL, actor TEXT NOT NULL,
    wish_id TEXT, wish_title TEXT, date TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS seeded_examples (owner TEXT PRIMARY KEY);
  CREATE INDEX IF NOT EXISTS list_owner ON lists(owner, created);
  CREATE INDEX IF NOT EXISTS wishes_list ON wishes(list_id, created);
  CREATE INDEX IF NOT EXISTS activity_list ON activity(list_id, id);
  CREATE INDEX IF NOT EXISTS activity_actor ON activity(list_id, actor_id, id);
`);

export function transaction<Result>(work: () => Result): Result {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

transaction(() => {
  const columns = db.prepare('PRAGMA table_info(wishes)').all();
  if (!columns.some(column => column.name === 'reservation_date')) {
    db.exec("ALTER TABLE wishes ADD COLUMN reservation_date TEXT NOT NULL DEFAULT ''");
  }
  if (!columns.some(column => column.name === 'sort_position')) {
    db.exec('ALTER TABLE wishes ADD COLUMN sort_position INTEGER');
  }
});
