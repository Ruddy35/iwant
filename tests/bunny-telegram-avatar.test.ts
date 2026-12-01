import assert from 'node:assert/strict';
import { test } from 'node:test';
import jpeg from 'jpeg-js';
import { applyTelegramAvatar, inspectTelegramAvatar } from '../scripts/bunny/telegram-avatar.ts';

function artwork(width: number, quality = 92, edit = false, height = width) {
  const data = Buffer.alloc(width * height * 4, 255);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const pixel = 4 * (y * width + x);
      data[pixel] = x < width / 2 ? 12 : 210;
      data[pixel + 1] = Math.floor(y * 200 / height);
      data[pixel + 2] = edit && x < width / 8 && y < height / 8 ? 10 : 190;
    }
  }
  return jpeg.encode({ width, height, data }, quality).data;
}

interface Remote { id: string; width: number; bytes: Uint8Array }

function telegram(initial: Remote | null = null) {
  const state = { remote: initial, photos: 0, fileReads: 0, downloads: 0, uploads: 0 };
  const client = {
    async call<T>(method: string, args?: object | FormData): Promise<T> {
      let result: unknown;
      const current = state.remote;
      if (method === 'getUserProfilePhotos') {
        state.photos++;
        assert.deepEqual(args, { user_id: 321, limit: 1 });
        result = current ? { total_count: 1, photos: [[
          { file_id: 'large-fixture', file_unique_id: current.id, width: current.width, height: current.width },
          { file_id: 'small-fixture', file_unique_id: 'small-id', width: 32, height: 32 },
        ]] } : { total_count: 0, photos: [] };
      } else if (method === 'getFile') {
        state.fileReads++;
        assert.deepEqual(args, { file_id: 'large-fixture' });
        result = { file_path: 'photos/file_1.jpg' };
      } else if (method === 'setMyProfilePhoto') {
        state.uploads++;
        assert.ok(args instanceof FormData);
        assert.deepEqual(JSON.parse(String(args.get('photo'))), { type: 'static', photo: 'attach://avatar' });
        const file = args.get('avatar');
        assert.ok(file instanceof File);
        assert.equal(file.type, 'image/jpeg');
        assert.equal(file.name, 'avatar.jpg');
        const image = jpeg.decode(Buffer.from(await file.arrayBuffer()));
        state.remote = { id: 'applied-id', width: image.width, bytes: jpeg.encode(image, 70).data };
        result = true;
      } else {
        throw new Error('Unexpected Telegram method');
      }
      return result as T;
    },
    async download(path: string) {
      state.downloads++;
      assert.equal(path, 'photos/file_1.jpg');
      assert.ok(state.remote);
      return state.remote.bytes;
    },
  };
  return { state, client };
}

test('a missing avatar is planned read-only, uploaded once as JPEG, and verified after Telegram recompression', async () => {
  const { state, client } = telegram();
  const image = artwork(160);
  const plan = await inspectTelegramAvatar(client, 321, image);
  assert.equal(plan.changes.length, 1);
  assert.equal(plan.changes[0].from, null);
  assert.match(plan.changes[0].to, /^[0-9a-f]{64}$/);
  assert.equal(state.uploads + state.fileReads + state.downloads, 0);
  await applyTelegramAvatar(client, plan, image);
  assert.equal(state.uploads, 1);
  assert.ok(state.fileReads > 0 && state.downloads > 0);
  const next = await inspectTelegramAvatar(client, 321, image);
  assert.deepEqual(next.changes, []);
  assert.notEqual(next.state.currentSha256, next.state.desiredSha256);
  assert.doesNotMatch(JSON.stringify(next), /applied-id|large-fixture|file_1/);
  await applyTelegramAvatar(client, next, image);
  await applyTelegramAvatar(client, plan, image);
  assert.equal(state.uploads, 1);
});

test('resized artwork compares equal and a local artwork change produces a delta', async () => {
  const image = artwork(320);
  const { state, client } = telegram({ id: 'image', width: 160, bytes: artwork(160, 65) });
  assert.deepEqual((await inspectTelegramAvatar(client, 321, image)).changes, []);
  state.remote = { id: 'new', width: 160, bytes: artwork(160, 65, true) };
  const plan = await inspectTelegramAvatar(client, 321, image);
  assert.equal(plan.changes.length, 1);
  assert.equal(plan.changes[0].from, plan.state.currentSha256);
  await applyTelegramAvatar(client, plan, image);
  assert.equal(state.uploads, 1);
});

test('a swapped release file or intervening profile photo edit stops a pending write', async () => {
  const image = artwork(160);
  const { state, client } = telegram();
  const plan = await inspectTelegramAvatar(client, 321, image);
  await assert.rejects(applyTelegramAvatar(client, plan, artwork(160, 90, true)), /file changed/);
  state.remote = { id: 'changed', width: 160, bytes: artwork(160, 80, true) };
  await assert.rejects(applyTelegramAvatar(client, plan, image), /changed after inspection/);
  assert.equal(state.uploads, 0);
});

test('unreadable or invalid images and inconsistent profile photo lists fail closed', async () => {
  const image = artwork(160);
  const { state, client } = telegram();
  await assert.rejects(inspectTelegramAvatar(client, 321, new Uint8Array(10 * 1024 * 1024 + 1)), /file size/);
  await assert.rejects(inspectTelegramAvatar(client, 321, Buffer.from('not an image')), /valid JPEG/);
  await assert.rejects(inspectTelegramAvatar(client, 321, artwork(160, 90, false, 80)), /square/);
  assert.equal(state.photos, 0);
  state.remote = { id: 'image-id', width: 160, bytes: Buffer.from('private-file-contents') };
  await assert.rejects(inspectTelegramAvatar(client, 321, image), /valid JPEG/);
  state.remote = { id: 'image-id', width: 160, bytes: artwork(80) };
  await assert.rejects(inspectTelegramAvatar(client, 321, image), /dimensions/);
  const malformed = { ...client, async call<T>() { return { total_count: 1, photos: [] } as T; } };
  await assert.rejects(inspectTelegramAvatar(malformed, 321, image), /invalid profile photo list/);
  assert.equal(state.uploads, 0);
});

test('a successful Telegram method response still requires a matching visible profile photo', async () => {
  const image = artwork(160);
  const { state, client } = telegram();
  let writes = 0;
  const stale = {
    ...client,
    async call<T>(method: string, args?: object | FormData): Promise<T> {
      if (method === 'setMyProfilePhoto') {
        writes++;
        return true as T;
      }
      return client.call<T>(method, args);
    },
  };
  const plan = await inspectTelegramAvatar(stale, 321, image);
  await assert.rejects(applyTelegramAvatar(stale, plan, image), /did not confirm/);
  assert.equal(writes, 1);
  assert.ok(state.photos > 2);
});
