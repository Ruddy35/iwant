/// <reference path="../../cloud/sdk.d.ts" />
import { readFile } from 'node:fs/promises';
import { connect } from '@bunny.net/database-client';
import type { Bindings, Database } from 'sdk';

const url = process.env.BUNNY_DATABASE_URL;
const authToken = process.env.BUNNY_DATABASE_AUTH_TOKEN || process.env.BUNNY_DATABASE_TOKEN;
if (!url || !authToken) throw new Error('Set the Bunny Database URL and access token.');

const client = connect({ url, authToken, timeout: 10000 });

// Bunny routes explicit transactions to the primary. A later HTTP request on another
// container must immediately see edits, booking state, and authorization changes.
async function readRows<Row>(sql: string, bindings: Bindings = {}) {
  const [result] = await client.batch([client.prepare<Row>(sql).bind(bindings)]);
  return result.rows;
}

export const db: Database = {
  async get<Row>(sql: string, bindings?: Bindings) {
    return (await readRows<Row>(sql, bindings))[0] ?? null;
  },
  all: readRows,
  async run(sql: string, bindings: Bindings = {}) {
    const result = await client.prepare(sql).bind(bindings).run();
    return { rows: result.rows, rowsAffected: result.rowsAffected, lastInsertRowid: Number(result.lastInsertRowid) };
  },
};

export async function migrate() {
  // All statements in this schema are additive and safe to replay after interruption.
  const sql = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  await client.exec(sql);
}

export interface Statement {
  sql: string;
  bindings: Bindings;
}

export async function writeBatch(statements: Statement[]) {
  await client.batch(statements.map(({ sql, bindings }) => client.prepare(sql).bind(bindings)), { mode: 'immediate' });
}
