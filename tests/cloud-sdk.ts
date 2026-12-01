// Local emulation of the documented SDK calls, backed by real SQLite statements.
// registerHooks forwards only the SDK imports; tests execute the production modules.
import { DatabaseSync } from 'node:sqlite';
import type { Bindings } from 'sdk';

const sqlite = new DatabaseSync(':memory:');
export const db = {
  async get<Row>(sql: string, bindings: Bindings = {}) {
    return sqlite.prepare(sql).get(bindings) as Row | undefined;
  },
  async all<Row>(sql: string, bindings: Bindings = {}) {
    return sqlite.prepare(sql).all(bindings) as Row[];
  },
  async run(sql: string, bindings: Bindings = {}) {
    const result = sqlite.prepare(sql).run(bindings);
    return { rowsAffected: Number(result.changes), lastInsertRowid: Number(result.lastInsertRowid), rows: [] };
  },
};

export class EndpointError extends Error {
  parameters: Record<string, unknown>;
  constructor(message: string, parameters: Record<string, unknown> = {}) {
    super(message);
    this.parameters = parameters;
  }
}

class Column {
  name: string;
  declaration: string;
  constructor(name: string, type: string) {
    this.name = name;
    this.declaration = name + ' ' + type;
  }
  primaryKey(options?: { autoIncrement?: boolean }) {
    this.declaration += ' PRIMARY KEY' + (options?.autoIncrement ? ' AUTOINCREMENT' : '');
    return this;
  }
  unique() { this.declaration += ' UNIQUE'; return this; }
  notNull() { this.declaration += ' NOT NULL'; return this; }
  default(value: string | number) {
    this.declaration += ' DEFAULT ' + (typeof value === 'string' ? "'" + value.replaceAll("'", "''") + "'" : value);
    return this;
  }
}

export const text = (name: string) => new Column(name, 'TEXT');
export const integer = (name: string) => new Column(name, 'INTEGER');
export const blob = (name: string) => new Column(name, 'BLOB');
export const index = (name: string) => ({
  on: (...columns: Column[]) => ({ name, columns: columns.map(column => column.name).join(', ') }),
});

export function table<C extends Record<string, Column>>(
  name: string, columns: C, extras?: (columns: C) => Record<string, { name: string; columns: string }>,
) {
  sqlite.exec('CREATE TABLE ' + name + ' (' + Object.values(columns).map(column => column.declaration).join(', ') + ')');
  for (const entry of Object.values(extras?.(columns) || {})) {
    sqlite.exec(`CREATE INDEX ${entry.name} ON ${name} (${entry.columns})`);
  }
  return columns;
}

export const jevFixture = {
  calls: [] as { url: string; headers: Record<string, string>; body: Record<string, unknown> }[],
  chatReads: [] as number[],
  avatarReads: [] as number[],
  ok: true,
  bio: '',
  chatError: false,
  photo: undefined as Uint8Array | undefined,
  response: {} as unknown,
  wait: undefined as Promise<void> | undefined,
};
export const api = {
  async getChat(params: { chat_id: number }) {
    jevFixture.chatReads.push(params.chat_id);
    if (jevFixture.chatError) throw new Error('Synthetic Telegram failure');
    return { bio: jevFixture.bio };
  },
  async getUserProfilePhotos(params: { user_id: number; limit: number }) {
    jevFixture.avatarReads.push(params.user_id);
    return { photos: jevFixture.photo ? [[{ file_id: 'fixture-photo', width: 320, height: 320 }]] : [] };
  },
  async getFileContent() { return jevFixture.photo; },
};
export async function fetch(url: string, init: { headers: Record<string, string>; body: string }) {
  jevFixture.calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
  await jevFixture.wait;
  return { ok: jevFixture.ok, json: async () => jevFixture.response };
}
