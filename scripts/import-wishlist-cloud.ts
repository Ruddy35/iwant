/// <reference path="../cloud/sdk.d.ts" />
// Operator-only module, sent to Telegram with /run and never included in the deployable cloud tree.
import { db } from 'sdk';

interface ListContents {
  source: string; title: string; note: string;
  wishes: { id: string; title: string; note: string; price: string; url: string; image: string }[];
}
interface ImportIdentity { key: string; owner: string; ids: string[] }
type Request =
  | { operation: 'preview'; id: string; hex: string; mediaType: string }
  | ImportIdentity & { operation: 'prepare'; fingerprint: string }
  | ImportIdentity & { operation: 'finish'; id: string; list: ListContents };

async function storedResult(key: string, owner: string, ids: string[], inserted: boolean) {
  const list = await db.get<{ id: string; owner: string; wishes: string; revision: number; deleted: number }>(
    'SELECT id, owner, wishes, revision, deleted FROM wishlist_lists WHERE seed_owner = :key', { ':key': key },
  );
  if (!list) return null;
  if (list.owner !== owner) throw new Error('Import owner mismatch.');
  if (list.deleted) return { status: 'deleted', id: list.id };
  const wishes = JSON.parse(list.wishes) as ListContents['wishes'];
  const orderMatches = wishes.length === ids.length && wishes.every((wish, i) => wish.id === ids[i]);
  if (inserted && list.revision === 0 && !orderMatches) throw new Error('Saved order mismatch.');
  return { status: inserted ? 'inserted' : 'existing', id: list.id, count: wishes.length, orderMatches };
}

export default async function importWishlist(input: Request) {
  if (input.operation === 'preview') {
    const bytes = new Uint8Array(input.hex.length / 2);
    for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(input.hex.slice(i * 2, i * 2 + 2), 16);
    const bindings = { ':id': input.id, ':type': input.mediaType, ':bytes': bytes };
    await db.run(`INSERT INTO preview_images (id, media_type, bytes, created)
      VALUES (:id, :type, :bytes, :at) ON CONFLICT(id) DO NOTHING`, { ...bindings, ':at': Date.now() });
    const saved = await db.get(`SELECT 1 AS ok FROM preview_images
      WHERE id = :id AND media_type = :type AND bytes = :bytes`, bindings);
    if (!saved) throw new Error('Preview did not match stored bytes.');
    return true;
  }
  const { key, owner, ids } = input;
  if (input.operation === 'prepare') {
    const existing = await storedResult(key, owner, ids, false);
    if (existing) return existing;
    // Keep a private namespace across machines and retries. A concurrent, different snapshot cannot mix in its files.
    await db.run(`INSERT INTO wishlist_settings (name, value)
      VALUES (:key, :fingerprint || lower(hex(randomblob(32)))) ON CONFLICT(name) DO NOTHING`,
      { ':key': key, ':fingerprint': input.fingerprint });
    const state = await db.get<{ value: string }>('SELECT value FROM wishlist_settings WHERE name = :key', { ':key': key });
    if (state?.value.slice(0, 64) !== input.fingerprint) return { status: 'snapshot-mismatch' };
    return { status: 'ready', salt: state.value.slice(64) };
  }
  if (input.operation !== 'finish') throw new Error('Unknown import operation.');
  const { list } = input;
  const saved = await db.run(`INSERT INTO wishlist_lists (id, owner, title, note, source, wishes, created, seed_owner)
    VALUES (:id, :owner, :title, :note, :source, :wishes, :at, :key) ON CONFLICT(seed_owner) DO NOTHING`, {
    ':id': input.id, ':owner': owner, ':title': list.title, ':note': list.note, ':source': list.source,
    ':wishes': JSON.stringify(list.wishes), ':at': Date.now(), ':key': key,
  });
  const result = await storedResult(key, owner, ids, Boolean(saved.rowsAffected));
  if (!result) throw new Error('Missing import after insert.');
  return result;
}
