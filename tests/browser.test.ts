/// <reference lib="dom" />

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import type { Page } from 'playwright';
import type { Wishlist } from '../src/shared/types.ts';
import { launchChromium, mockTelegram } from './browser-harness.ts';
import { futureDate, initData, seedTelegramId, startServer, testBotUsername } from './harness.ts';

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

function heading(page: Page, name: string) {
  return page.getByRole('heading', { name, exact: true }).first().waitFor();
}

async function assertFits(page: Page) {
  const sizes = await page.evaluate(() => [innerWidth, document.documentElement.scrollWidth, document.body.scrollWidth]);
  assert.ok(sizes.slice(1).every(width => width <= sizes[0] + 1), `Horizontal overflow: ${sizes.join(', ')}`);
}

function telegramUrl(origin: string, id: number, start = 'list_demo') {
  return `${origin}/#tgWebAppData=${encodeURIComponent(initData(id, 'Тестовый гость', 0, start))}`;
}

test('production SPA and Telegram integration in Chromium', async t => {
  const server = await startServer();
  t.after(server.close);
  const browser = await launchChromium();
  t.after(() => browser.close());
  const origin = server.origin;

  await t.test('hashed entry serves compressed variants and revalidates by ETag', async () => {
    const document = await (await fetch(origin)).text();
    const entry = document.match(/<script\b[^>]*\bsrc="([^"]+\.js)"/)?.[1];
    assert.ok(entry);
    const url = origin + entry;
    const plain = await fetch(url, { headers: { 'Accept-Encoding': 'identity' } });
    const gzip = await fetch(url, { headers: { 'Accept-Encoding': 'gzip' } });
    const brotli = await fetch(url, { headers: { 'Accept-Encoding': 'br' } });
    assert.equal(plain.status, 200);
    assert.equal(plain.headers.get('Content-Encoding'), null);
    assert.equal(gzip.headers.get('Content-Encoding'), 'gzip');
    assert.equal(brotli.headers.get('Content-Encoding'), 'br');
    assert.equal(gzip.headers.get('Vary'), 'Accept-Encoding');
    assert.match(gzip.headers.get('Cache-Control') || '', /immutable/);
    const buffers = await Promise.all([plain, gzip, brotli].map(response => response.arrayBuffer()));
    assert.deepEqual(buffers[0], buffers[1]);
    assert.deepEqual(buffers[0], buffers[2]);
    assert.ok(Number(gzip.headers.get('Content-Length')) < buffers[0].byteLength);
    const etag = gzip.headers.get('ETag');
    assert.ok(etag);
    const revalidated = await fetch(url, { headers: { 'Accept-Encoding': 'gzip', 'If-None-Match': etag } });
    assert.equal(revalidated.status, 304);
    assert.equal((await revalidated.arrayBuffer()).byteLength, 0);
  });

  await t.test('My Lists hides the original-link demo and keeps personal lists with its title', async () => {
    const page = await browser.newPage();
    try {
      const title = 'Моя обсессия';
      const created = await page.request.post(origin + '/api/lists', { data: { title } });
      assert.equal(created.status(), 201);
      const { id } = await created.json() as Wishlist;
      await page.goto(origin + '/?view=lists');
      const examples = page.getByRole('list', { name: 'Примеры вишлистов' });
      await examples.getByRole('button', { name: /На день рождения/ }).waitFor();
      assert.equal(await examples.getByText(title, { exact: true }).count(), 0);
      await page.getByRole('list', { name: 'Личные списки' }).getByText(title, { exact: true }).click();
      await heading(page, title);
      assert.equal(new URL(page.url()).searchParams.get('list'), id);
    } finally {
      await page.close();
    }
  });

  await t.test('desktop owner and 320px guest: create, share, book, cancel, filter history', async () => {
    const ownerContext = await browser.newContext({ viewport: { width: 1440, height: 880 } });
    const guestContext = await browser.newContext({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });
    try {
      let sdkRequests = 0;
      for (const context of [ownerContext, guestContext]) {
        await context.route('https://telegram.org/js/telegram-web-app.js*', route => {
          sdkRequests++;
          return route.abort();
        });
        await context.route('https://example.org/example-wish', route => route.fulfill({
          contentType: 'text/html', body: '<title>Подарок</title>',
        }));
      }
      await ownerContext.route('**/api/previews', route => route.fulfill({ json: { title: '', description: '', image: '' } }));
      const owner = await ownerContext.newPage();
      const guest = await guestContext.newPage();
      owner.setDefaultTimeout(8000);
      guest.setDefaultTimeout(8000);
      const errors: Error[] = [];
      for (const page of [owner, guest]) page.on('pageerror', error => errors.push(error));

      await owner.goto(origin, { waitUntil: 'domcontentloaded' });
      await heading(owner, 'На день рождения');
      await assertFits(owner);
      await owner.goto(origin + '/?list=demo', { waitUntil: 'domcontentloaded' });
      await heading(owner, 'Моя обсессия');
      await owner.getByText('В списке пока пусто').waitFor();

      await button(owner, 'Новый список').click();
      const ownerDialog = owner.getByRole('dialog');
      await ownerDialog.getByLabel('Название', { exact: true }).fill('Подарки QA');
      await ownerDialog.getByLabel('Заметка').fill('Простой общий список');
      await button(owner, 'Сохранить').click();
      await heading(owner, 'Подарки QA');
      await button(owner, 'Добавить желание').click();
      await ownerDialog.getByLabel('Название', { exact: true }).fill('Сапборд');
      await ownerDialog.getByLabel('Ссылка на подарок').fill('https://example.org/example-wish');
      await ownerDialog.getByLabel('Цена', { exact: true }).fill('2 000 ₽');
      await button(owner, 'Сохранить').click();
      await button(owner, 'Сапборд').waitFor();

      await button(owner, 'Поделиться').click();
      const shareLink = new URL(await ownerDialog.getByLabel('Ссылка для друзей').inputValue());
      const listId = new URL(owner.url()).searchParams.get('list');
      assert.ok(listId);
      assert.equal(shareLink.hostname, 't.me');
      assert.equal(shareLink.pathname, '/' + testBotUsername);
      assert.equal(shareLink.searchParams.get('startapp'), 'list_' + listId);
      assert.equal(shareLink.searchParams.get('mode'), 'compact');
      await button(owner, 'Закрыть').click();

      await guest.goto(origin + '/?design=brut&list=' + listId, { waitUntil: 'domcontentloaded' });
      await heading(guest, 'Подарки QA');
      assert.equal(await owner.locator('html').getAttribute('data-design'), 'glam');
      assert.equal(await guest.locator('html').getAttribute('data-design'), 'brut');
      await assertFits(guest);
      assert.equal(await button(guest, 'История').count(), 0);
      assert.equal(await button(guest, 'Добавить желание').count(), 0);
      await button(guest, 'Сапборд').click();
      const dialog = guest.getByRole('dialog');
      await dialog.getByRole('heading', { name: 'Сапборд' }).waitFor();
      const [popup] = await Promise.all([guest.waitForEvent('popup'), dialog.getByRole('link', { name: 'Открыть' }).click()]);
      await popup.close();
      await dialog.getByRole('button', { name: 'Забронировать', exact: true }).click();
      await dialog.getByRole('heading', { name: 'Забронировать подарок' }).waitFor();
      const date = futureDate();
      await dialog.getByLabel('Дата подарка').fill(date);
      await assertFits(guest);
      await dialog.getByRole('button', { name: 'Забронировать', exact: true }).click();
      await guest.getByText('Твоя бронь').waitFor();
      assert.equal(await guest.locator(`time[datetime="${date}"]`).count(), 1);
      await button(guest, 'Снять бронь').click();
      await dialog.getByRole('heading', { name: 'Снять бронь?' }).waitFor();
      await dialog.getByRole('button', { name: 'Снять бронь', exact: true }).click();
      await guest.getByText('Бронь снята').waitFor();

      await button(owner, 'История').click();
      await heading(owner, 'История действий');
      await owner.getByText('Отмена брони').waitFor();
      for (const title of ['Просмотр подарка', 'Переход по ссылке', 'Бронирование', 'Открытие списка']) {
        await owner.getByText(title, { exact: true }).first().waitFor();
      }
      const visitorOptions = owner.getByRole('group', { name: 'Посетитель' }).getByRole('button');
      assert.ok(await visitorOptions.count() >= 2);
      await visitorOptions.nth(1).click();
      assert.equal(await visitorOptions.nth(1).getAttribute('aria-pressed'), 'true');
      await assertFits(owner);
      assert.deepEqual(errors.map(String), []);
      assert.equal(sdkRequests, 0);
    } finally {
      await Promise.all([ownerContext.close(), guestContext.close()]);
    }
  });


  await t.test('the owner can reorder gifts on mobile, recover from a conflict, and share that order', async () => {
    const ownerContext = await browser.newContext({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });
    const guestContext = await browser.newContext();
    try {
      const owner = await ownerContext.newPage();
      const guest = await guestContext.newPage();
      const created = await owner.request.post(origin + '/api/lists', { data: { title: 'Порядок вишлиста' } });
      assert.equal(created.status(), 201);
      const { id } = await created.json() as Wishlist;
      const apiList = `${origin}/api/lists/${id}`;
      const listUrl = `${origin}/?list=${id}`;
      const [first, second, third] = ['Книга', 'Лампа', 'Ваза'];
      for (const title of [third, second, first]) {
        assert.equal((await owner.request.post(`${apiList}/wishes`, { data: { title } })).status(), 200);
      }
      const original = (await (await owner.request.get(apiList)).json() as Wishlist).wishes.map(wish => wish.id);
      await owner.goto(listUrl);
      await button(owner, 'Порядок подарков').click();
      const dialog = owner.getByRole('dialog', { name: 'Порядок подарков' });
      await dialog.waitFor();
      const titles = dialog.getByRole('list', { name: 'Подарки' }).locator('.gift-title');
      const save = dialog.getByRole('button', { name: 'Сохранить', exact: true });
      const moveThird = dialog.getByRole('button', { name: `Поднять «${third}»`, exact: true });
      assert.deepEqual(await titles.allTextContents(), [first, second, third]);
      assert.ok(await save.isDisabled());
      await assertFits(owner);
      await moveThird.click();
      assert.deepEqual(await titles.allTextContents(), [first, third, second]);

      const competingOrder = [original[1], original[0], original[2]];
      const updated = await owner.request.put(`${apiList}/order`, { data: { wishIds: competingOrder, ifMatch: original } });
      assert.equal(updated.status(), 200);
      await save.click();
      await dialog.getByRole('alert').filter({ hasText: 'Список изменился.' }).waitFor();
      assert.deepEqual(await titles.allTextContents(), [second, first, third]);
      assert.ok(await save.isDisabled());

      await moveThird.click();
      await moveThird.click();
      assert.deepEqual(await titles.allTextContents(), [third, second, first]);
      assert.ok(await moveThird.isDisabled());
      await save.click();
      await dialog.waitFor({ state: 'hidden' });

      for (const page of [owner, guest]) {
        await page.goto(listUrl);
        await heading(page, 'Порядок вишлиста');
        assert.deepEqual(await page.locator('.wish-card h2').allTextContents(), [third, second, first]);
      }
      assert.equal(await button(guest, 'Порядок подарков').count(), 0);
    } finally {
      await Promise.all([ownerContext.close(), guestContext.close()]);
    }
  });

  await t.test('renaming a long list sends a small update and preserves every gift', async () => {
    const context = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
    try {
      const page = await context.newPage();
      await page.request.get(origin + '/api/home');
      const newList = await page.request.post(origin + '/api/lists', { data: { title: 'Длинный список' } });
      assert.equal(newList.status(), 201);
      const { id } = await newList.json() as Wishlist;
      const path = `${origin}/api/lists/${id}`;
      let last: Wishlist | undefined;
      for (let index = 0; index < 60; index++) {
        const response = await page.request.post(path + '/wishes', {
          data: { title: `Подарок ${index + 1}`, note: 'Описание подарка '.repeat(20) },
        });
        assert.equal(response.status(), 200);
        last = await response.json() as Wishlist;
      }
      assert.ok(last);
      assert.ok(Buffer.byteLength(JSON.stringify(last)) > 16_384);
      const beforeRename = await fetch(path, { headers: { 'Accept-Encoding': 'br' } });
      assert.equal(beforeRename.headers.get('content-encoding'), 'br');
      assert.equal((await beforeRename.json() as Wishlist).title, 'Длинный список');
      const startup: string[] = [];
      page.on('request', request => {
        if (request.url().startsWith(origin + '/api/')) startup.push(request.url());
      });
      await page.goto(origin + '/?list=' + id);
      await heading(page, 'Длинный список');
      assert.deepEqual(startup, [`${origin}/api/home?include=list&list=${id}`]);
      const change = page.waitForRequest(request => request.url() === path && request.method() === 'PATCH');
      await button(page, 'Редактировать список').click();
      await page.getByRole('dialog').getByLabel('Название').fill('Длинный список обновлён');
      await button(page, 'Сохранить').click();
      assert.deepEqual((await change).postDataJSON(), { title: 'Длинный список обновлён', note: '' });
      await heading(page, 'Длинный список обновлён');
      await assertFits(page);
      const persisted = await (await page.request.get(path)).json() as Wishlist;
      assert.equal(persisted.title, 'Длинный список обновлён');
      assert.deepEqual(persisted.wishes.map(wish => wish.id), last.wishes.map(wish => wish.id));
      const [compressed, plain] = await Promise.all([
        fetch(path, { headers: { 'Accept-Encoding': 'br' } }),
        fetch(path, { headers: { 'Accept-Encoding': 'identity' } }),
      ]);
      assert.equal(compressed.headers.get('content-encoding'), 'br');
      const latest = await compressed.json() as Wishlist;
      assert.equal(latest.title, persisted.title);
      assert.deepEqual(latest, await plain.json());
    } finally {
      await context.close();
    }
  });

  await t.test('native fullscreen only on supported mobile Telegram clients', async () => {
    const fixtures = [
      { platform: 'android', id: 890195, version: '9.1', viewport: { width: 360, height: 740 }, mobile: true, fullscreen: true },
      { platform: 'ios', id: 890197, version: '7.10', viewport: { width: 390, height: 844 }, mobile: true, fullscreen: false },
      { platform: 'web', id: 890196, version: '9.1', viewport: { width: 1260, height: 780 }, mobile: false, fullscreen: false },
    ] as const;
    for (const fixture of fixtures) {
      const context = await browser.newContext({
        viewport: fixture.viewport, isMobile: fixture.mobile, hasTouch: fixture.mobile,
      });
      try {
        await mockTelegram(context, fixture);
        const page = await context.newPage();
        await page.goto(telegramUrl(origin, fixture.id), { waitUntil: 'domcontentloaded' });
        await heading(page, 'Моя обсессия');
        await page.waitForFunction(() =>
          (window as typeof window & { telegramCalls?: string[] }).telegramCalls?.includes('ready'));
        const calls = await page.evaluate(() => (window as typeof window & { telegramCalls: string[] }).telegramCalls);
        assert.equal(calls.includes('fullscreen'), fixture.fullscreen, fixture.platform);
        assert.equal(calls.includes('expand'), fixture.mobile, fixture.platform);
        assert.equal(await page.locator('html.tg-fullscreen').count(), Number(fixture.fullscreen));
        if (fixture.fullscreen) {
          const title = await page.getByRole('heading', { name: 'Моя обсессия' }).boundingBox();
          const navigation = await page.getByRole('navigation', { name: 'Разделы' }).boundingBox();
          assert.ok(title && title.y >= 56);
          assert.ok(navigation && navigation.y + navigation.height <= fixture.viewport.height - 27);
        }
        await assertFits(page);
      } finally {
        await context.close();
      }
    }
  });

  await t.test('signed Telegram account still works if the remote SDK fails', async () => {
    const context = await browser.newContext();
    try {
      await context.route('https://telegram.org/js/telegram-web-app.js*', route => route.abort());
      const page = await context.newPage();
      const failed = page.waitForEvent('requestfailed', { predicate: request => request.url().includes('telegram-web-app.js') });
      await page.goto(telegramUrl(origin, seedTelegramId, ''), { waitUntil: 'domcontentloaded' });
      await failed;
      await heading(page, 'На день рождения');
      await button(page, 'Добавить желание').waitFor();
      const request = page.waitForRequest(candidate => candidate.method() === 'POST' && candidate.url().endsWith('/api/lists'));
      await button(page, 'Новый список').click();
      await page.getByRole('dialog').getByLabel('Название').fill('Авторизованный список');
      await button(page, 'Сохранить').click();
      const created = await request;
      assert.ok((await created.allHeaders())['x-telegram-init-data']);
      await heading(page, 'Авторизованный список');
    } finally {
      await context.close();
    }
  });

  await t.test('320px preview editor preserves explicit photo and title across refresh and failure', async () => {
    const context = await browser.newContext({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });
    try {
      const page = await context.newPage();
      const photo = await readFile('public/demo/watch.webp');
      const alternate = await readFile('public/demo/backpack.webp');
      const upload = await page.request.post(origin + '/api/previews/upload', {
        headers: { 'content-type': 'image/webp' }, data: alternate,
      });
      assert.equal(upload.status(), 200);
      const { image: alternatePhoto } = await upload.json() as { image: string };
      assert.match(alternatePhoto, /^\/api\/previews\/images\/[a-f0-9]{64}$/);
      let previewCalls = 0;
      await context.route('**/api/previews', route => {
        const { url, kind } = route.request().postDataJSON() as { url: string; kind?: string };
        previewCalls++;
        if (url.includes('offline')) return route.fulfill({ status: 503, json: {} });
        if (kind === 'image') return route.fulfill({ json: { image: '' } });
        return route.fulfill({ json: { title: 'Чужое название', image: url.includes('no-photo') ? '' : alternatePhoto } });
      });
      await page.goto(origin);
      const dialog = page.getByRole('dialog');
      const name = dialog.getByLabel('Название');
      const url = dialog.getByLabel('Ссылка на подарок');
      const image = dialog.locator('.preview-photo img');
      await button(page, 'Новый список').click();
      await name.fill('Проверка фото');
      await button(page, 'Сохранить').click();
      await button(page, 'Добавить желание').click();
      await assertFits(page);
      await name.fill('Моё название');
      await url.fill('https://example.com/no-photo');
      await dialog.getByText('Фото по ссылке не найдено.').waitFor();
      let releaseUpload!: () => void;
      const uploadGate = new Promise<void>(resolve => { releaseUpload = resolve; });
      await context.route('**/api/previews/upload', async route => {
        await uploadGate;
        await route.continue();
      });
      try {
        await dialog.locator('input[type=file]').setInputFiles({ name: 'watch.webp', mimeType: 'image/webp', buffer: photo });
        await dialog.getByText('Загружаем фото…').waitFor();
        assert.equal(await button(page, 'Сохранить').isDisabled(), true);
      } finally {
        releaseUpload();
      }
      await image.waitFor();
      const first = await image.getAttribute('src');
      assert.match(first || '', /^\/api\/previews\/images\/[a-f0-9]{64}$/);
      assert.notEqual(first, alternatePhoto);
      await url.fill('https://example.com/new-preview');
      await button(page, 'Обновить превью').click();
      await button(page, 'Применить фото').waitFor();
      assert.equal(await image.getAttribute('src'), first);
      assert.equal(await name.inputValue(), 'Моё название');
      await button(page, 'Применить фото').click();
      assert.equal(await image.getAttribute('src'), alternatePhoto);
      await button(page, 'По ссылке').click();
      await dialog.getByLabel('Ссылка на фото').fill('https://example.com/bad-image');
      await button(page, 'Добавить').click();
      await dialog.getByText('Не удалось получить фото по ссылке.').waitFor();
      assert.equal(await image.getAttribute('src'), alternatePhoto);
      await url.fill('https://example.com/offline');
      await button(page, 'Обновить превью').click();
      await dialog.getByText('Не удалось обновить превью.').waitFor();
      assert.equal(await image.getAttribute('src'), alternatePhoto);
      assert.equal(await name.inputValue(), 'Моё название');
      const saveRoute = '**/api/lists/*/wishes';
      await context.route(saveRoute, route => route.fulfill({ status: 507, json: { message: 'Не удалось записать желание.' } }));
      await button(page, 'Сохранить').click();
      await dialog.getByRole('alert').filter({ hasText: 'Не удалось записать желание.' }).waitFor();
      assert.equal(await name.inputValue(), 'Моё название');
      assert.equal(await image.getAttribute('src'), alternatePhoto);
      await context.unroute(saveRoute);
      await page.evaluate(() => {
        Storage.prototype.setItem = () => { throw new DOMException('Storage is full', 'QuotaExceededError'); };
      });
      await button(page, 'Сохранить').click();
      const card = page.locator('.wish-card').filter({ hasText: 'Моё название' });
      await card.locator('img').waitFor();
      await page.reload();
      assert.equal(await card.locator('img').getAttribute('src'), alternatePhoto);
      await button(page, 'Редактировать «Моё название»').click();
      await button(page, 'Убрать фото').click();
      await button(page, 'Сохранить').click();
      await page.reload();
      await card.waitFor();
      assert.equal(await card.locator('img').count(), 0);
      assert.deepEqual(await (await page.request.get(origin + alternatePhoto)).body(), alternate);
      assert.ok(previewCalls >= 4);
    } finally {
      await context.close();
    }
  });
});
