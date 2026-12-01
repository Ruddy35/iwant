import { db } from './cloud-sdk.ts';
import type { Statement } from '../server/bunny/database.ts';
export { db };

export async function writeBatch(statements: Statement[]) {
  await db.run('BEGIN IMMEDIATE');
  try {
    for (const { sql, bindings } of statements) await db.run(sql, bindings);
    await db.run('COMMIT');
  } catch (error) {
    await db.run('ROLLBACK');
    throw error;
  }
}
