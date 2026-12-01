import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import jpeg from 'jpeg-js';
import { createClient, initData, testBotToken } from './harness.ts';
import type { HomeResponse, HistoryResponse, Wishlist } from '../src/shared/types.ts';

process.env.TELEGRAM_BOT_TOKEN = testBotToken;
process.env.IWANT_VERSION = '1.2.3';
process.env.IWANT_COMMIT = 'a'.repeat(40);
delete process.env.JEV_API_KEY;
const runtime = new URL('../server/bunny/', import.meta.url).href;
const fixture = new URL('./bunny-runtime-db.ts', import.meta.url).href;
const testUrl = process.env.IWANT_TEST_LIBSQL_URL;
if (testUrl) {
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(testUrl).hostname), 'Expected a local libSQL test database');
  process.env.BUNNY_DATABASE_URL = testUrl;
  process.env.BUNNY_DATABASE_AUTH_TOKEN = 'fixture';
} else {
  registerHooks({ resolve(specifier, context, next) {
    return context.parentURL?.startsWith(runtime) && specifier === './database.ts' ? { shortCircuit: true, url: fixture } : next(specifier, context);
  } });
}
await import('../server/bunny/register.ts');
const { db } = await import('sdk');
const { createBunnyServer } = await import('../server/bunny/http.ts');

async function setupSchema() {
  if (testUrl) return (await import('../server/bunny/database.ts')).migrate();
  const schema = await readFile(new URL('../server/bunny/schema.sql', import.meta.url), 'utf8');
  for (const sql of schema.split(';').filter(sql => sql.trim())) await db.run(sql);
}

test('Bunny HTTP preserves signed v1 lists, reservations, history, private photos and appearance', async t => {
  await setupSchema();
  const server = createBunnyServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const bound = server.address();
  assert.ok(bound && typeof bound === 'object');
  const origin = 'http://127.0.0.1:' + bound.port;
  const ownerId = randomInt(10000000, 99999999);
  const owner = createClient(origin, initData(ownerId));
  const visitor = createClient(origin, initData(ownerId + 1));
  const outsider = createClient(origin, initData(ownerId + 2));

  for (const path of ['/healthz', '/api/healthz']) {
    const health = await fetch(origin + path);
    assert.equal(health.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await health.json(), { ok: true, version: '1.2.3', commit: 'a'.repeat(40) });
  }
  for (const identity of ['', initData(ownerId, 'test', 86401), initData(ownerId) + '&user=%7B%7D', initData(ownerId).replace('hash=', 'hash=0')]) {
    const rejected = await createClient(origin, identity).request('/api/home');
    assert.equal(rejected.status, 401);
    assert.equal(rejected.headers.get('cache-control'), 'no-store');
    assert.equal(rejected.headers.get('set-cookie'), null);
  }
  const created = await owner.json<Wishlist>('/lists', 'POST', { title: 'Список' }, 201);
  const list = '/lists/' + created.id;
  const photo = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNioAAAAASUVORK5CYII=', 'base64');
  const uploaded = await owner.request('/api/previews/upload', {
    method: 'POST', headers: { 'Content-Type': 'image/png' }, body: photo,
  });
  assert.equal(uploaded.status, 200);
  const { image } = await uploaded.json() as { image: string };
  assert.match(image, /^\/api\/previews\/images\/[a-f0-9]{64}$/);
  assert.equal((await fetch(origin + image)).status, 401);
  const retrieved = await visitor.request(image);
  assert.equal(retrieved.headers.get('content-type'), 'image/png');
  assert.match(retrieved.headers.get('cache-control') || '', /no-store/);
  assert.deepEqual(Buffer.from(await retrieved.arrayBuffer()), photo);
  const large = Buffer.alloc(5 * 1024 * 1024);
  large.set(photo);
  large[large.length - 1] = 127;
  const largeUpload = await owner.request('/api/previews/upload', {
    method: 'POST', headers: { 'Content-Type': 'image/png' }, body: large,
  });
  assert.equal(largeUpload.status, 200);
  const largeInfo = await largeUpload.json() as { image: string };
  const largeRead = await visitor.request(largeInfo.image);
  assert.deepEqual(Buffer.from(await largeRead.arrayBuffer()), large);
  await owner.json(list + '/wishes', 'POST', { title: 'Первое', image });
  const added = await owner.json<Wishlist>(list + '/wishes', 'POST', { title: 'Второе' });
  const previous = added.wishes.map(w => w.id);
  const next = [...previous].reverse();
  assert.deepEqual((await owner.json<Wishlist>(list + '/order', 'PUT', { ifMatch: previous, wishIds: next })).wishes.map(w => w.id), next);
  const booking = list + '/wishes/' + next[0] + '/reserve';
  await visitor.json(booking, 'PUT');
  await outsider.json(booking, 'PUT', undefined, 409);
  await visitor.json(booking, 'DELETE');
  await visitor.json(list + '/history', 'GET', undefined, 403);
  const history = await owner.json<HistoryResponse>(list + '/history');
  assert.deepEqual(history.events.map(e => e.type), ['cancel', 'reserve']);
  await setupSchema();
  const home = await owner.json<HomeResponse>('/home?include=list');
  assert.equal(home.selected?.id, created.id);
  assert.deepEqual(home.selected?.wishes.map(w => w.id), next);
  assert.deepEqual(await owner.json('/appearance', 'POST', { action: 'get' }), { look: 'editorial', tone: null, autoAvailable: false });
  await owner.json('/appearance', 'POST', { action: 'suggest' }, 400);
  await owner.json('/appearance', 'POST', { action: 'set', look: 'gallery', tone: 'blue' });
  assert.deepEqual(await owner.json('/appearance', 'POST', { action: 'get' }), { look: 'gallery', tone: 'blue', autoAvailable: false });

  const originalFetch = globalThis.fetch;
  const upstream: string[] = [];
  const signedPhoto = 'https://t.me/i/userpic/320/Synthetic_avatar-123.jpg';
  const signedBytes = jpeg.encode({ width: 320, height: 320, data: Buffer.alloc(320 * 320 * 4, 255) }).data;
  const photosRead: string[] = [];
  const jevPhotos: string[] = [];
  const remote = t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.origin === origin) return originalFetch(input, init);
    if (url.hostname === 'api.telegram.org') {
      const method = url.pathname.split('/').at(-1);
      if (method === 'getChat') return Response.json({ ok: true, result: { bio: 'I am a woman.' } });
      if (method === 'getUserProfilePhotos') return Response.json({ ok: true, result: { photos: [] } });
    }
    if (url.href === signedPhoto) {
      photosRead.push(url.href);
      return new Response(Uint8Array.from(signedBytes));
    }
    assert.equal(url.href, 'https://api.typesafe.ai/v1/systemone');
    const body = JSON.parse(String(init?.body));
    if (body.assets) jevPhotos.push(body.assets[body.state.profile_avatar].data_base64);
    upstream.push(new Headers(init?.headers).get('Authorization') || '');
    return Response.json({ answers: { profile: {
      type: 'choice', choice: 'female', confidence: .8, probabilities: { male: .02, female: .96, unknown: .02 },
    } } });
  });
  process.env.JEV_API_KEY = 'test-jev-key';
  try {
    const resolve = { action: 'resolve' };
    await createClient(origin).json('/appearance', 'POST', resolve, 401);
    assert.deepEqual(await owner.json('/appearance', 'POST', resolve),
      { look: 'gallery', tone: 'blue', autoAvailable: false, status: 'selected' });
    for (let attempt = 0; attempt < 2; attempt++) {
      assert.deepEqual(await visitor.json('/appearance', 'POST', resolve),
        { look: 'editorial', tone: 'rose', autoAvailable: false, status: 'selected' });
    }
    assert.deepEqual(upstream, ['Bearer test-jev-key']);
    const signed = initData(ownerId + 3, 'Fixture', 0, '', signedPhoto);
    await createClient(origin, signed.replace('Synthetic_avatar', 'Altered_avatar')).json('/appearance', 'POST', resolve, 401);
    await createClient(origin, signed).json('/appearance', 'POST', { ...resolve, photo_url: signedPhoto.replace('Synthetic', 'Body') });
    assert.deepEqual(photosRead, [signedPhoto]);
    assert.deepEqual(jevPhotos, [signedBytes.toString('base64')]);
  } finally {
    delete process.env.JEV_API_KEY;
    remote.mock.restore();
  }

  const down = t.mock.method(db, 'get', async () => { throw new Error('private DB message'); });
  const unavailable = await fetch(origin + '/api/healthz');
  assert.equal(unavailable.status, 503);
  assert.deepEqual(await unavailable.json(), { ok: false, version: '1.2.3', commit: 'a'.repeat(40) });
  down.mock.restore();
});
