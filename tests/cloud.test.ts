import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import type { HomeResponse, HistoryResponse, Wishlist } from '../src/shared/types.ts';
import { db, EndpointError } from './cloud-sdk.ts';

const fixture = new URL('./cloud-sdk.ts', import.meta.url).href;
registerHooks({ resolve(specifier, context, resolve) {
  if (specifier === 'sdk' || specifier === 'sdk/db') return { url: fixture, shortCircuit: true };
  return resolve(specifier, context);
} });

await import('../cloud/schema.ts');
const { default: wishlist } = await import('../cloud/endpoints/wishlist.ts');
function call<T = Wishlist>(id: number, method: string, path: string, body?: unknown): Promise<T> {
  return wishlist({ v: 1, method, path, body }, { initData: { user: { id, first_name: 'User ' + id } } }) as Promise<T>;
}
const status = (code: number) => (err: unknown) => err instanceof EndpointError && err.parameters.status === code;

test('verified Telegram context and exactly-once seed across concurrent homes and deletion', async () => {
  const request = { v: 1, method: 'GET', path: '/home', user: { id: 3001 } };
  await assert.rejects(wishlist(request, {}), status(401));
  await assert.rejects(wishlist(request, { initData: { user: { id: '3001' } } }), status(401));
  await assert.rejects(wishlist({ ...request, v: 0 }, { initData: { user: { id: 1 } } }), status(400));
  await db.run(`INSERT INTO wishlist_settings (name,value) VALUES ('seed_telegram_user_id','3001'),('bot_username','wish_bot')`);
  const [home, duplicate] = await Promise.all([0, 1].map(() => call<HomeResponse>(3001, 'GET', '/home?include=list')));
  assert.deepEqual(home, duplicate);
  assert.equal(home.botUsername, 'wish_bot');
  assert.equal(home.lists.length, 1);
  assert.equal(home.lists[0].count, home.demos.find(d => d.id === 'example')?.wishes.length);
  assert.equal(home.selected?.editable, true);
  assert.deepEqual(home.selected?.wishes.map(w => w.title), home.demos.find(d => d.id === 'example')?.wishes.map(w => w.title));
  const visitor = await call<HomeResponse>(3002, 'GET', '/home?include=list');
  assert.deepEqual(visitor.lists, []);
  assert.equal(visitor.selected?.id, 'example');
  await call(3001, 'DELETE', '/lists/' + home.lists[0].id);
  assert.deepEqual((await call<HomeResponse>(3001, 'GET', '/home')).lists, []);
});

test('dated bookings use the supplied local day and preserve the v1 fallback', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-01T21:30:00Z') });
  const owner = 3010;
  const guest = 3011;
  const created = await call(owner, 'POST', '/lists', { title: 'Дата подарка' });
  const list = '/lists/' + created.id;
  const withWish = await call(owner, 'POST', list + '/wishes', { title: 'Подарок' });
  const booking = `${list}/wishes/${withWish.wishes[0].id}/reserve`;

  await assert.rejects(call(guest, 'PUT', booking, { date: '2026-12-01', utcOffsetMinutes: 180 }), status(400));
  await assert.rejects(call(guest, 'PUT', booking, { date: '2026-12-02', utcOffsetMinutes: 1000 }), status(400));
  assert.equal((await call(guest, 'PUT', booking, { date: '2026-12-01' })).wishes[0].date, '2026-12-01');
  assert.equal((await call(guest, 'PUT', booking, { date: '2026-12-02', utcOffsetMinutes: 180 })).wishes[0].date, '2026-12-02');
  await call(guest, 'DELETE', booking);
  const { events } = await call<HistoryResponse>(owner, 'GET', list + '/history');
  assert.deepEqual(events.map(event => [event.type, event.date]), [
    ['cancel', '2026-12-02'], ['reserve', '2026-12-02'], ['reserve', '2026-12-01'],
  ]);
  assert.ok(events.every(event => event.actorId === events[0].actorId && event.wishTitle === 'Подарок'));
});

test('concurrent wish edits, booking, cancellations, private history and paging', async () => {
  const owner = 3100;
  const created = await call(owner, 'POST', '/lists', { title: 'Подарки', owner: 'telegram:3101' });
  const list = '/lists/' + created.id;
  await assert.rejects(call(3101, 'PATCH', list, { title: 'no' }), status(403));
  await assert.rejects(call(3101, 'DELETE', list), status(403));
  await assert.rejects(call(3101, 'GET', list + '/history'), status(403));
  await assert.rejects(call(owner, 'POST', list + '/wishes', { title: 'x', url: 'javascript:alert(1)' }), status(400));
  await Promise.all(['One', 'Two', 'Three'].map(title => call(owner, 'POST', list + '/wishes', { title, url: 'https://example.org/gift' })));
  const { wishes } = await call(owner, 'GET', list);
  assert.deepEqual(wishes.map(w => w.title).sort(), ['One', 'Three', 'Two']);
  const wish = list + '/wishes/' + wishes[0].id;
  const booking = wish + '/reserve';
  await assert.rejects(call(owner, 'PUT', booking, {}), status(403));
  await assert.rejects(call(3101, 'PUT', booking, { date: '2100-02-30' }), status(400));
  await assert.rejects(call(3101, 'PUT', booking, { date: '2000-01-01' }), status(400));
  await assert.rejects(call(3101, 'PATCH', wish, { title: 'no' }), status(403));
  await call(owner, 'GET', '/home?include=history&list=' + created.id);
  await call(owner, 'POST', wish + '/view');
  await call(3101, 'GET', '/home?include=list&list=' + created.id);
  await call(3102, 'GET', '/home?include=history&list=' + created.id);
  for (const guest of [3101, 3102]) await call(guest, 'POST', wish + '/view');
  const date = '2111-03-31';
  const replies = await Promise.allSettled([3101, 3102].map(user => call(user, 'PUT', booking, { date })));
  const winner = replies[0].status === 'fulfilled' ? 3101 : 3102;
  const loser = winner === 3101 ? 3102 : 3101;
  assert.equal(replies.filter(result => result.status === 'fulfilled').length, 1);
  assert.ok(replies.some(result => result.status === 'rejected' && status(409)(result.reason)));
  const reserved = (await call(winner, 'GET', list + '?record=0')).wishes[0];
  assert.ok(reserved.mine && reserved.reserved);
  assert.equal(reserved.date, date);
  assert.equal((await call(loser, 'GET', list + '?record=0')).wishes[0].date, '');
  assert.equal((await call(owner, 'GET', list)).wishes[0].date, date);
  await call(winner, 'PUT', booking, { date });
  await call(winner, 'POST', wish + '/outbound');
  await assert.rejects(call(loser, 'DELETE', booking), status(409));
  const cancels = await Promise.allSettled([0, 1].map(() => call(winner, 'DELETE', booking)));
  assert.equal(cancels.filter(result => result.status === 'fulfilled').length, 1);
  assert.ok(cancels.some(result => result.status === 'rejected' && status(409)(result.reason)));
  assert.ok(!(await call(loser, 'GET', list + '?record=0')).wishes[0].reserved);
  await call(owner, 'PATCH', wish, { title: 'Renamed' });
  for (let i = 0; i < 43; i++) await call(loser, 'GET', list);
  const timeline = list + '/history';
  const first = await call<HistoryResponse>(owner, 'GET', timeline);
  assert.equal(first.events.length, 40);
  assert.ok(first.nextBefore);
  const second = await call<HistoryResponse>(owner, 'GET', timeline + '?before=' + first.nextBefore);
  const events = [...first.events, ...second.events];
  assert.equal(new Set(events.map(e => e.id)).size, 50);
  assert.equal(events.filter(e => e.type === 'reserve').length, 1);
  assert.equal(events.filter(e => e.type === 'wish_view').length, 2);
  const cancellations = events.filter(e => e.type === 'cancel');
  assert.equal(cancellations.length, 1);
  assert.equal(cancellations[0].date, date);
  assert.equal(cancellations[0].wishTitle, wishes[0].title);
  assert.equal(first.actors.length, 2);
  assert.match(first.actors[0].actorId, /^[a-f0-9]{24}$/);
  const filtered = await call<HistoryResponse>(owner, 'GET', timeline + '?actor=' + cancellations[0].actorId);
  assert.ok(filtered.events.every(e => e.actorId === cancellations[0].actorId));
  assert.equal('userId' in filtered.events[0], false);
  assert.equal((await call(owner, 'DELETE', wish)).wishes.length, 2);
  await call(owner, 'DELETE', list);
  await assert.rejects(call(loser, 'GET', list), status(404));
  const leftovers = await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM wishlist_activity WHERE list_id = :list', { ':list': created.id });
  assert.equal(leftovers?.n, 0);
});

test('v1 client can edit existing data after an additive SQLite migration and retain newer fields', async () => {
  const owner = 3200;
  const guest = 3201;
  const list = await call(owner, 'POST', '/lists', { title: 'Existing list' });
  const path = '/lists/' + list.id;
  const before = (await call(owner, 'POST', path + '/wishes', {
    title: 'Gift', price: '€20', note: 'Blue', url: 'https://example.org/gift', image: '',
  })).wishes[0];
  const wishPath = path + '/wishes/' + before.id;
  await call(guest, 'PUT', wishPath + '/reserve', { date: '2111-03-31' });
  const history = await call<HistoryResponse>(owner, 'GET', path + '/history');

  // Model the next release adding a nullable column, an index and private per-wish data.
  await db.run('ALTER TABLE wishlist_lists ADD COLUMN delivery_group TEXT');
  await db.run('CREATE INDEX wishlist_delivery_group ON wishlist_lists(delivery_group)');
  await db.run(`UPDATE wishlist_lists SET delivery_group = 'west',
    wishes = json_set(wishes, '$[0].supplier', json(:supplier)), revision = revision + 1 WHERE id = :id`,
  { ':supplier': '{"code":"private","variants":[1,2]}', ':id': list.id });

  // An already-open v1 client only knows the editable fields from before the migration.
  const updated = await call(owner, 'PATCH', wishPath, {
    title: 'Updated gift', note: before.note, price: before.price, url: before.url, image: before.image,
  });
  assert.equal(updated.id, list.id);
  assert.deepEqual(updated.wishes[0], { ...before, title: 'Updated gift', reserved: true, date: '2111-03-31' });
  const raw = await db.get<{ delivery_group: string; wishes: string }>(
    'SELECT delivery_group, wishes FROM wishlist_lists WHERE id = :id', { ':id': list.id },
  );
  assert.equal(raw?.delivery_group, 'west');
  assert.deepEqual(JSON.parse(raw.wishes)[0].supplier, { code: 'private', variants: [1, 2] });
  const shared = await call(3202, 'GET', path + '?record=0');
  assert.equal(shared.editable, false);
  assert.equal(shared.wishes[0].date, '');
  assert.equal('supplier' in shared.wishes[0], false);
  assert.deepEqual(await call(owner, 'GET', path + '/history'), history);
  assert.ok((await call(guest, 'DELETE', wishPath + '/reserve')).wishes.every(w => !w.reserved));
  const fresh = await call(owner, 'POST', '/lists', { title: 'After migration' });
  assert.notEqual(fresh.id, list.id);
});

test('optional ifMatch rejects a concurrent edit to the same wish', async () => {
  const owner = 3300;
  const list = await call(owner, 'POST', '/lists', { title: 'List' });
  const path = '/lists/' + list.id;
  const original = (await call(owner, 'POST', path + '/wishes', { title: 'Original' })).wishes[0];
  const wishPath = path + '/wishes/' + original.id;
  const changes = await Promise.allSettled(['First', 'Second'].map(title =>
    call(owner, 'PATCH', wishPath, { title, ifMatch: original })));
  assert.equal(changes.filter(result => result.status === 'fulfilled').length, 1);
  assert.ok(changes.some(result => result.status === 'rejected' && status(409)(result.reason)));
  await assert.rejects(call(owner, 'PATCH', wishPath, { title: 'Third', ifMatch: original }), status(409));
  await assert.rejects(call(owner, 'PATCH', wishPath, { title: 'Invalid', ifMatch: {} }), status(400));
});

test('owner reorders the latest wish records and concurrent order changes conflict', async () => {
  const owner = 3400;
  const guest = 3401;
  const sample = await call(owner, 'POST', '/lists', { copyDemo: true, demoId: 'example' });
  const path = '/lists/' + sample.id;
  const ids = (list: Wishlist) => list.wishes.map(wish => wish.id);
  const ifMatch = ids(sample);
  const wishIds = [...ifMatch].reverse();
  const order = (body: unknown) => call(owner, 'PUT', path + '/order', body);
  const payload = { wishIds, ifMatch };

  await assert.rejects(call(guest, 'PUT', path + '/order', payload), status(403));
  await assert.rejects(call(owner, 'PUT', '/lists/example/order', payload), status(403));
  await assert.rejects(order({ wishIds }), status(400));
  await assert.rejects(order({ wishIds, ifMatch: [1] }), status(400));
  await assert.rejects(order({ ifMatch, wishIds: [ifMatch[0], ifMatch[0]] }), status(400));
  await assert.rejects(order({ ifMatch, wishIds: [...wishIds.slice(1), 'other-list-gift'] }), status(409));
  await db.run(`UPDATE wishlist_lists SET wishes = json_set(wishes, '$[0].private', 'kept'),
    revision = revision + 1 WHERE id = :id`, { ':id': sample.id });
  const firstWish = path + '/wishes/' + ifMatch[0];
  await Promise.all([
    call(owner, 'PATCH', firstWish, { title: 'Новое название' }),
    order(payload),
    call(guest, 'PUT', firstWish + '/reserve', { date: '2111-12-31' }),
  ]);
  const retry = await order(payload);
  assert.deepEqual(ids(retry), wishIds);
  assert.equal((await call<HomeResponse>(owner, 'GET', '/home')).lists.find(item => item.id === sample.id)?.cover, retry.wishes.find(wish => wish.image)?.image);
  assert.equal(retry.wishes.at(-1)?.title, 'Новое название');
  assert.equal(retry.wishes.at(-1)?.date, '2111-12-31');
  const raw = await db.get<{ value: string }>(
    "SELECT json_extract(wishes, '$[#-1].private') AS value FROM wishlist_lists WHERE id = :id", { ':id': sample.id },
  );
  assert.equal(raw?.value, 'kept');
  const shared = await call(guest, 'GET', path + '?record=0');
  assert.deepEqual(ids(shared), wishIds);
  assert.ok(shared.wishes.at(-1)?.mine);
  assert.deepEqual((await call<HistoryResponse>(owner, 'GET', path + '/history')).events.map(event => event.type), ['reserve']);

  const race = await Promise.allSettled([ifMatch, [...wishIds.slice(1), wishIds[0]]].map(desired =>
    order({ ifMatch: wishIds, wishIds: desired })));
  assert.equal(race.filter(result => result.status === 'fulfilled').length, 1);
  assert.ok(race.some(result => result.status === 'rejected' && status(409)(result.reason)));
  const current = ids(await call(owner, 'GET', path));
  const added = await call(owner, 'POST', path + '/wishes', { title: 'Ещё один' });
  assert.deepEqual(ids(added).slice(1), current);
  await assert.rejects(order(payload), status(409));
  await call(owner, 'DELETE', firstWish);
  await assert.rejects(order({ ifMatch: ids(added), wishIds: ids(added).reverse() }), status(409));
  assert.deepEqual(ids(await call(owner, 'GET', path)), ids(added).filter(id => id !== ifMatch[0]));
});
