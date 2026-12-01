import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { applySnapshot, readSnapshot, telegramOwner } from '../scripts/import-wishlist.ts';
import { db } from './cloud-sdk.ts';

const fixture = new URL('./cloud-sdk.ts', import.meta.url).href;
registerHooks({ resolve(specifier, context, resolve) {
  if (specifier === 'sdk' || specifier === 'sdk/db') return { url: fixture, shortCircuit: true };
  return resolve(specifier, context);
} });
await import('../cloud/schema.ts');
const { default: wishlist } = await import('../cloud/endpoints/wishlist.ts');
const { default: preview } = await import('../cloud/endpoints/wishlistPreview.ts');
const { default: run } = await import(new URL('../scripts/import-wishlist-cloud.ts', import.meta.url).href);
const cli = new URL('../scripts/import-wishlist.ts', import.meta.url).pathname;
const source = 'https://ohmywishes.com/users/sample/lists/00000000-0000-0000-0000-000000000001';
const rows = [
  { id: 'c', title: 'Повтор', price: '100 ₽', url: 'https://example.org/c', note: '', imageFile: 'photo.png' },
  { id: 'b', title: 'Середина', price: '', url: '', note: '', imageFile: '' },
  { id: 'a', title: 'Повтор', price: '', url: '', note: 'Другая карточка', imageFile: 'photo.png' },
];
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNioAAAAASUVORK5CYII=', 'base64');
const manifest = { source, title: 'Список', note: '', wishes: rows };

test('resumes staged previews, preserves visible order, ownership, edits and deletion', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'wishlist-ordered-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'list.json');
  await writeFile(join(dir, 'photo.png'), png);
  await writeFile(path, JSON.stringify(manifest));
  const snapshot = await readSnapshot(path);
  const ctx = { initData: { user: { id: 1234 } } };
  const owner = telegramOwner('1234');
  await assert.rejects(applySnapshot(snapshot, owner, async input => {
    if (input.operation === 'finish') throw new Error('lost link');
    return run(input);
  }), /lost link/);
  const count = (table: 'preview_images' | 'wishlist_lists') => db.get<{ n: number }>('SELECT COUNT(*) AS n FROM ' + table);
  assert.equal((await count('preview_images'))?.n, 1);
  assert.equal((await count('wishlist_lists'))?.n, 0);
  await writeFile(path, JSON.stringify({ ...manifest, wishes: [...rows].reverse() }));
  await assert.rejects(applySnapshot(await readSnapshot(path), owner, run), /original manifest/);
  const [left, right] = await Promise.all([applySnapshot(snapshot, owner, run), applySnapshot(snapshot, owner, run)]);
  assert.deepEqual([left.status, right.status].sort(), ['existing', 'inserted']);
  assert.equal(left.id, right.id);
  assert.equal(left.count, 3);
  assert.equal(left.orderMatches, true);
  assert.equal((await count('preview_images'))?.n, 1);
  assert.equal((await count('wishlist_lists'))?.n, 1);
  const listPath = '/lists/' + left.id;
  const get = (id: number) => wishlist({ v: 1, method: 'GET', path: listPath + '?record=0' }, { initData: { user: { id } } });
  const list = await get(1234) as typeof snapshot.list & { editable: boolean };
  assert.equal(list.editable, true);
  assert.equal((await get(1235) as { editable: boolean }).editable, false);
  const fields = ({ id, title, note, url, price }: typeof rows[number] | (typeof list.wishes)[number]) => ({ id, title, note, url, price });
  assert.deepEqual(list.wishes.map(fields), rows.map(fields));
  assert.equal(list.wishes[0].image, list.wishes[2].image);
  const imageId = list.wishes[0].image.split('/').at(-1);
  assert.match(imageId!, /^[0-9a-f]{64}$/);
  assert.notEqual(imageId, snapshot.list.wishes[0].image);
  const stored = await preview({ v: 1, kind: 'read', id: imageId }, ctx) as { data: string };
  assert.deepEqual(Buffer.from(stored.data, 'base64'), png);
  await wishlist({ v: 1, method: 'POST', path: listPath + '/wishes', body: { title: 'Новое' } }, ctx);
  const edited = await applySnapshot(snapshot, owner, run);
  assert.deepEqual(edited, { status: 'existing', id: left.id, count: 4, orderMatches: false });
  await wishlist({ v: 1, method: 'DELETE', path: listPath }, ctx);
  assert.deepEqual(await applySnapshot(snapshot, owner, run), { status: 'deleted', id: left.id });
  assert.equal((await count('wishlist_lists'))?.n, 1);
});

test('dry run validates data locally and rejects invalid inputs', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'wishlist-manifest-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'manifest.json');
  const set = (wishes: typeof rows) => writeFile(path, JSON.stringify({ ...manifest, wishes }));
  await set(rows);
  await writeFile(join(dir, 'photo.png'), png);
  const validated = spawnSync(process.execPath, [cli, '--manifest', path], { encoding: 'utf8', env: {} });
  assert.equal(validated.status, 0, validated.stderr);
  assert.equal(JSON.parse(validated.stdout).count, 3);
  assert.equal(validated.stdout.includes('Повтор'), false);
  for (const id of ['', '0', '01', '@user', '1e3', '9007199254740992']) assert.throws(() => telegramOwner(id));
  await set([rows[0], rows[0]]);
  await assert.rejects(readSnapshot(path), /repeated ID/);
  await set([{ ...rows[1], url: 'javascript:alert(1)' }]);
  await assert.rejects(readSnapshot(path), /URL/);
  await set([{ ...rows[1], imageFile: 'linked' }]);
  await symlink(cli, join(dir, 'linked'));
  await assert.rejects(readSnapshot(path), /photo/);
  await set(rows);
  await writeFile(join(dir, 'photo.png'), Buffer.alloc(192 * 1024 + 1));
  await assert.rejects(readSnapshot(path), /size/);
  await writeFile(join(dir, 'photo.png'), '<html>not a photo</html>');
  await assert.rejects(readSnapshot(path), /format/);
});
