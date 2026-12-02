import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { HistoryResponse, HomeResponse, LinkPreview, Wishlist } from '../src/shared/types.ts';
import { createClient, futureDate, initData, seedTelegramId, startServer, testBotUsername } from './harness.ts';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/X1sAAAAASUVORK5CYII=', 'base64');

test('HTTP API and SQLite persistence', async t => {
  const server = await startServer();
  t.after(server.close);
  const client = (data?: string) => createClient(server.origin, data);

  await t.test('public samples, verified Telegram identity and one-time editable seed', async () => {
    const guest = client();
    const account = client(initData(seedTelegramId, 'Владелец'));
    const distinctAccount = client(initData(890198, 'Посетитель'));
    const home = await guest.json<HomeResponse>('/home');
    assert.equal(home.botUsername, testBotUsername);
    assert.deepEqual(home.lists, []);
    assert.equal(home.demo.title, 'Моя обсессия');
    assert.deepEqual(home.demo.wishes, []);
    const example = home.demos.find(list => list.id === 'example');
    assert.ok(example?.wishes.length);
    assert.equal((await guest.json<Wishlist>('/lists/demo')).editable, false);
    assert.equal((await distinctAccount.json<HomeResponse>('/home')).lists.length, 0);

    const [seeded, retry] = await Promise.all([account.json<HomeResponse>('/home'), account.json<HomeResponse>('/home')]);
    assert.equal(seeded.lists.length, 1);
    assert.equal(seeded.lists[0].count, example.wishes.length);
    assert.deepEqual(retry.lists, seeded.lists);
    const seedId = seeded.lists[0].id;
    assert.equal((await account.json<Wishlist>('/lists/' + seedId)).editable, true);
    assert.equal((await guest.json<Wishlist>('/lists/' + seedId)).editable, false);
    await account.json('/lists/' + seedId, 'DELETE');
    assert.deepEqual((await account.json<HomeResponse>('/home')).lists, []);

    const copied = await guest.json<Wishlist>('/lists', 'POST', { copyDemo: true, demoId: 'example' }, 201);
    assert.notEqual(copied.id, example.id);
    assert.equal(copied.editable, true);
    assert.deepEqual(copied.wishes.map(wish => wish.title), example.wishes.map(wish => wish.title));
    await guest.json('/lists', 'POST', { copyDemo: true, demoId: 'unknown' }, 404);
    const invalid = client(initData(seedTelegramId).replace(/hash=./, 'hash=z'));
    await invalid.json('/home', 'GET', undefined, 401);
    const expired = client(initData(seedTelegramId, 'Владелец', 90_000));
    await expired.json('/home', 'GET', undefined, 401);
  });

  await t.test('list and wish edits, dated reservation race, private paged history', async () => {
    const owner = client();
    const guest = client();
    const visitor = client(initData(890192));
    const other = client();
    await Promise.all([owner, guest, visitor, other].map(user => user.json('/home')));
    const created = await owner.json<Wishlist>('/lists', 'POST', { title: 'Подарки', note: 'Идеи на праздник' }, 201);
    const path = `/lists/${created.id}`;
    assert.equal(created.editable, true);
    assert.equal((await owner.json<HomeResponse>('/home')).lists[0].id, created.id);
    assert.equal((await owner.json<Wishlist>(path, 'PATCH', { title: 'Мои подарки' })).title, 'Мои подарки');
    await guest.json(path, 'PATCH', { title: 'Чужое изменение' }, 403);
    await owner.json(path + '/wishes', 'POST', { title: 'Плохая ссылка', url: 'ftp://example.org' }, 400);
    const title = 'Прогулка на сапе';
    const list = await owner.json<Wishlist>(path + '/wishes', 'POST', {
      title, url: 'https://example.org/gift', price: '2 000 ₽',
    });
    assert.equal(list.wishes.length, 1);
    const wishPath = `${path}/wishes/${list.wishes[0].id}`;
    const reservation = wishPath + '/reserve';
    const history = path + '/history';
    assert.equal((await guest.json<HomeResponse>('/home?include=list&list=' + created.id)).selected?.editable, false);
    assert.equal((await visitor.json<HomeResponse>('/home?include=history&list=' + created.id)).selected?.editable, false);
    await owner.json('/home?include=history&list=' + created.id);
    await owner.json(wishPath + '/view', 'POST');
    await owner.json(reservation, 'PUT', {}, 403);
    await guest.json(wishPath, 'DELETE', undefined, 403);
    await guest.json(history, 'GET', undefined, 403);
    await visitor.json(wishPath + '/view', 'POST', {});
    await visitor.json(wishPath + '/outbound', 'POST', {});
    await visitor.json(reservation, 'PUT', { date: '2026-02-30' }, 400);
    await visitor.json(reservation, 'PUT', { date: '2000-12-31' }, 400);

    const date = futureDate();
    const booking = { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date }) };
    const responses = await Promise.all([visitor, guest].map(user => user.request('/api' + reservation, booking)));
    assert.deepEqual(responses.map(response => response.status).sort(), [200, 409]);
    await Promise.all(responses.map(response => response.arrayBuffer()));
    const [winner, loser] = responses[0].ok ? [visitor, guest] : [guest, visitor];
    const [ownReservation] = (await winner.json<Wishlist>(path + '?record=0')).wishes;
    assert.ok(ownReservation.reserved && ownReservation.mine);
    assert.equal(ownReservation.date, date);
    const [thirdPartyView] = (await other.json<Wishlist>(path + '?record=0')).wishes;
    assert.ok(thirdPartyView.reserved && !thirdPartyView.mine);
    assert.equal(thirdPartyView.date, '');
    assert.equal((await owner.json<Wishlist>(path)).wishes[0].date, date);
    await winner.json(reservation, 'PUT', { date });
    const newDate = '2111-12-31';
    await winner.json(reservation, 'PUT', { date: newDate });
    await loser.json(reservation, 'DELETE', undefined, 409);
    assert.ok(!(await winner.json<Wishlist>(reservation, 'DELETE')).wishes[0].reserved);

    const activity = await owner.json<HistoryResponse>(history);
    const types = activity.events.map(event => event.type);
    assert.deepEqual([...new Set(types)].sort(), ['cancel', 'list_view', 'outbound', 'reserve', 'wish_view']);
    assert.equal(types.filter(type => type === 'list_view').length, 2);
    assert.equal(types.filter(type => type === 'wish_view').length, 1);
    const bookings = activity.events.filter(event => event.type === 'reserve' || event.type === 'cancel');
    assert.deepEqual(bookings.map(event => [event.type, event.date]), [
      ['cancel', newDate], ['reserve', newDate], ['reserve', date],
    ]);
    assert.ok(bookings.every(event => event.actorId === bookings[0].actorId && event.wishTitle === title));
    const visitorActor = activity.actors.find(actor => actor.actor === 'Тестовый гость');
    assert.ok(visitorActor);
    assert.ok(activity.actors.some(actor => /^Гость [A-F0-9]{6}$/.test(actor.actor)));
    const filtered = await owner.json<HistoryResponse>(history + '?actor=' + visitorActor.actorId);
    assert.ok(filtered.events.length >= 3);
    assert.ok(filtered.events.every(event => event.actorId === visitorActor.actorId));

    for (let index = 0; index < 41; index++) await guest.json(path);
    const firstPage = await owner.json<HistoryResponse>(history);
    assert.equal(firstPage.events.length, 40);
    assert.ok(firstPage.nextBefore);
    const nextPage = await owner.json<HistoryResponse>(history + '?before=' + firstPage.nextBefore);
    const combined = [...firstPage.events, ...nextPage.events];
    assert.equal(combined.length, 48);
    assert.ok(combined.every((event, index) => index === 0 || event.id < combined[index - 1].id));

    await owner.json(wishPath, 'PATCH', { title: 'Новая прогулка' });
    assert.equal((await owner.json<Wishlist>(path)).wishes[0].title, 'Новая прогулка');
    assert.deepEqual((await owner.json<Wishlist>(wishPath, 'DELETE')).wishes, []);
    assert.ok((await owner.json<HistoryResponse>(history + '?before=' + firstPage.nextBefore)).events.some(event => event.wishTitle === title));
    await owner.json(path, 'DELETE');
    await guest.json(path, 'GET', undefined, 404);
  });

  await t.test('owner saves gift order, guests see it and stale saves preserve new changes', async () => {
    const owner = client();
    const guest = client();
    const created = await owner.json<Wishlist>('/lists', 'POST', { copyDemo: true, demoId: 'example' }, 201);
    const path = '/lists/' + created.id;
    const ids = (list: Wishlist) => list.wishes.map(wish => wish.id);
    const ifMatch = ids(created);
    const wishIds = [...ifMatch].reverse();
    const body = { wishIds, ifMatch };
    const save = (order: unknown, status = 200) => owner.json<Wishlist>(path + '/order', 'PUT', order, status);
    await guest.json(path + '/order', 'PUT', body, 403);
    await owner.json('/lists/example/order', 'PUT', body, 403);
    await owner.json(path + '/order', 'POST', body, 405);
    for (const invalid of [null, [], {}, { wishIds }, { ...body, extra: 1 }, { ...body, ifMatch: 1 },
      { ...body, wishIds: [1] }, { ...body, ifMatch: [ifMatch[0], ifMatch[0]] }, { ...body, wishIds: [wishIds[0], wishIds[0]] }]) {
      await save(invalid, 400);
    }
    await save({ wishIds: wishIds.slice(1), ifMatch }, 409);
    await save({ wishIds, ifMatch: [] }, 409);
    await save({ wishIds: ['foreign'], ifMatch: ['foreign'] }, 409);
    assert.deepEqual(ids(await owner.json<Wishlist>(path)), ifMatch);

    const wishPath = path + '/wishes/' + wishIds[0];
    const date = futureDate();
    await Promise.all([
      save(body),
      guest.json(wishPath + '/reserve', 'PUT', { date }),
      owner.json(wishPath, 'PATCH', { title: 'Новое название' }),
    ]);
    const retry = await save(body);
    assert.deepEqual(ids(retry), wishIds);
    assert.equal((await owner.json<HomeResponse>('/home')).lists.find(item => item.id === created.id)?.cover, retry.wishes.find(wish => wish.image)?.image);
    assert.equal(retry.wishes[0].title, 'Новое название');
    assert.equal(retry.wishes[0].date, date);
    const shared = (await guest.json<HomeResponse>('/home?include=list&list=' + created.id)).selected!;
    assert.deepEqual(ids(shared), wishIds);
    assert.ok(shared.wishes[0].mine);
    assert.deepEqual((await owner.json<HistoryResponse>(path + '/history')).events.map(event => event.type), ['list_view', 'reserve']);
    await save({ wishIds: [...ifMatch.slice(1), ifMatch[0]], ifMatch }, 409);

    const added = await owner.json<Wishlist>(path + '/wishes', 'POST', { title: 'Ещё один' });
    assert.deepEqual(ids(added).slice(1), wishIds);
    await save(body, 409);
    await owner.json(wishPath, 'DELETE');
    await save({ ifMatch: ids(added), wishIds: ids(added).reverse() }, 409);
    assert.deepEqual(ids(await owner.json<Wishlist>(path)), ids(added).filter(id => id !== wishIds[0]));
  });

  await t.test('image upload, content-addressed cache and private-address rejection', async () => {
    const owner = client();
    const reader = client();
    const upload = (type: string, value: Buffer) => owner.request('/api/previews/upload', {
      method: 'POST', headers: { 'Content-Type': type }, body: Uint8Array.from(value),
    });
    const first = await upload('image/png', png);
    assert.equal(first.status, 200);
    const { image } = await first.json() as { image: string };
    assert.match(image, /^\/api\/previews\/images\/[a-f0-9]{64}$/);
    assert.equal((await (await upload('image/png', png)).json()).image, image);
    const cached = await reader.request(image);
    assert.equal(cached.headers.get('Content-Type'), 'image/png');
    assert.equal(cached.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.deepEqual(Buffer.from(await cached.arrayBuffer()), png);
    const head = await reader.request(image, { method: 'HEAD' });
    assert.equal(head.headers.get('Content-Length'), String(png.length));
    const invalid = await Promise.all([
      upload('image/svg+xml', Buffer.from('<svg/>')),
      upload('image/png', Buffer.from('<p>wrong type</p>')),
      upload('image/png', Buffer.alloc(5 * 1024 * 1024 + 1)),
    ]);
    assert.deepEqual(invalid.map(response => response.status), [415, 400, 413]);
    await Promise.all(invalid.map(response => response.arrayBuffer()));
    assert.equal((await reader.request('/api/previews/images/' + 'a'.repeat(64))).status, 404);

    const fallback = { image: '', title: '', description: '' };
    for (const url of [server.origin, 'http://127.0.0.1/', 'http://[::1]/', 'http://169.254.169.254/', 'ftp://example.org']) {
      assert.deepEqual(await owner.json<LinkPreview>('/previews', 'POST', { url }), fallback);
      assert.deepEqual(await owner.json('/previews', 'POST', { url, kind: 'image' }), { image: '' });
    }
    const list = await owner.json<Wishlist>('/lists', 'POST', { title: 'Фото' }, 201);
    const withPhoto = await owner.json<Wishlist>(`/lists/${list.id}/wishes`, 'POST', { title: 'Подарок', image });
    assert.equal((await reader.json<Wishlist>('/lists/' + list.id)).wishes[0].image, image);
    const changed = await owner.json<Wishlist>(`/lists/${list.id}/wishes/${withPhoto.wishes[0].id}`, 'PATCH', {
      title: 'Другой подарок', image: '',
    });
    assert.equal(changed.wishes[0].image, '');
  });

  await t.test('live public metadata and image download', { skip: !process.env.WISHLIST_PREVIEW_SAMPLE_URL }, async () => {
    const preview = await client().json<LinkPreview>('/previews', 'POST', { url: process.env.WISHLIST_PREVIEW_SAMPLE_URL });
    assert.ok(preview.title);
    assert.match(preview.image, /^\/api\/previews\/images\/[a-f0-9]{64}$/);
    const response = await client().request(preview.image);
    assert.equal(response.status, 200);
    assert.ok(response.headers.get('Content-Type')?.startsWith('image/'));
    await response.arrayBuffer();
  });
});
