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

// No network is required to exercise an empty image or a bundled sample.
export async function fetch(): Promise<never> { throw new Error('Offline test'); }
