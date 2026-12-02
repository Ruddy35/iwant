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

function editor(page: Page) {
  return page.locator('form#editor-form');
}

function gift(page: Page, title: string) {
  return page.getByRole('list', { name: 'Желания' }).getByRole('listitem').filter({
    has: page.getByText(title, { exact: true }),
  });
}

async function openGift(page: Page, title: string) {
  await gift(page, title).getByRole('link').click();
  await heading(page, title);
}

async function assertFits(page: Page) {
  const widths = await page.evaluate(() => [document.documentElement, document.body, document.querySelector('.viewport')]
    .filter(element => element !== null).map(element => [element.clientWidth, element.scrollWidth]));
  assert.ok(widths.every(([available, content]) => content <= available + 1), `Horizontal overflow: ${JSON.stringify(widths)}`);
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
      await heading(page, 'Мои списки');
      const personal = page.getByRole('list', { name: 'Личные списки' });
      const example = page.getByRole('link', { name: /Посмотреть пример/ });
      assert.equal(await example.getAttribute('href'), '?list=example');
      assert.equal(await personal.locator('a[href="?list=demo"]').count(), 0);
      await example.click();
      await heading(page, 'Новоселье');
      await button(page, 'Скопировать в мои списки').click();
      await button(page, 'Добавить желание').waitFor();
      const copiedId = new URL(page.url()).searchParams.get('list');
      assert.ok(copiedId && copiedId !== 'example');
      assert.equal(await page.getByRole('list', { name: 'Желания' }).getByRole('listitem').count(), 5);
      await page.goBack();
      await personal.getByRole('link', { name: /Новоселье/ }).waitFor();
      await personal.getByRole('link', { name: new RegExp(title) }).click();
      await heading(page, title);
      assert.equal(new URL(page.url()).searchParams.get('list'), id);
    } finally {
      await page.close();
    }
  });

  await t.test('desktop owner and 320px guest: create, share, book, cancel, filter history', async () => {
    const ownerContext = await browser.newContext({ viewport: { width: 1440, height: 880 }, permissions: ['clipboard-read', 'clipboard-write'] });
    const guestContext = await browser.newContext({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });
    const secondGuestContext = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
    try {
      let sdkRequests = 0;
      for (const context of [ownerContext, guestContext, secondGuestContext]) {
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
      const secondGuest = await secondGuestContext.newPage();
      owner.setDefaultTimeout(8000);
      guest.setDefaultTimeout(8000);
      secondGuest.setDefaultTimeout(8000);
      const errors: Error[] = [];
      for (const page of [owner, guest, secondGuest]) page.on('pageerror', error => errors.push(error));

      await owner.goto(origin, { waitUntil: 'domcontentloaded' });
      await heading(owner, 'Мои списки');
      await assertFits(owner);
      await owner.goto(origin + '/?list=demo', { waitUntil: 'domcontentloaded' });
      await heading(owner, 'Новоселье');
      assert.equal(await owner.getByRole('link').count(), 5);
      await owner.goto(origin);

      await button(owner, 'Новый список').click();
      const ownerEditor = editor(owner);
      await ownerEditor.getByLabel('Название', { exact: true }).fill('Подарки QA');
      await ownerEditor.getByLabel('Заметка').fill('Простой общий список');
      await button(owner, 'Сохранить').click();
      await heading(owner, 'Подарки QA');
      await heading(owner, 'Список пока пуст');
      await button(owner, 'Добавить желание').click();
      await ownerEditor.getByLabel('Название', { exact: true }).fill('Сапборд');
      await ownerEditor.getByLabel('Ссылка на товар').fill('https://example.org/example-wish');
      await ownerEditor.getByLabel('Цена').fill('2 000 ₽');
      await button(owner, 'Сохранить').click();
      await gift(owner, 'Сапборд').waitFor();

      await button(owner, 'Поделиться').click();
      const shareLink = new URL(await owner.getByRole('dialog').getByLabel('Ссылка на список').inputValue());
      const listId = new URL(owner.url()).searchParams.get('list');
      assert.ok(listId);
      assert.equal(shareLink.hostname, 't.me');
      assert.equal(shareLink.pathname, '/' + testBotUsername);
      assert.equal(shareLink.searchParams.get('startapp'), 'list_' + listId);
      assert.equal(shareLink.searchParams.get('mode'), null);
      await button(owner, 'Скопировать ссылку').click();
      await button(owner, 'Скопировано ✓').waitFor();
      assert.equal(await owner.evaluate(() => navigator.clipboard.readText()), shareLink.href);
      await ownerContext.route('https://t.me/share/url?*', route => route.fulfill({ contentType: 'text/html', body: '<title>Telegram</title>' }));
      const [sharePopup] = await Promise.all([owner.waitForEvent('popup'), button(owner, 'Отправить в чат').click()]);
      const shareTarget = new URL(sharePopup.url());
      assert.equal(shareTarget.searchParams.get('url'), shareLink.href);
      assert.equal(shareTarget.searchParams.get('text'), 'Подарки QA');
      await sharePopup.close();
      await button(owner, 'Готово').click();

      await guest.goto(origin + '/?design=brut&list=' + listId, { waitUntil: 'domcontentloaded' });
      await heading(guest, 'Подарки QA');
      assert.equal(await owner.locator('html').getAttribute('data-design'), 'glam');
      assert.equal(await guest.locator('html').getAttribute('data-design'), 'brut');
      await assertFits(guest);
      assert.equal(await button(guest, 'История').count(), 0);
      assert.equal(await button(guest, 'Добавить желание').count(), 0);
      await openGift(guest, 'Сапборд');
      assert.ok(new URL(guest.url()).searchParams.get('wish'));
      assert.equal(new URL(guest.url()).searchParams.get('list'), listId);
      const dialog = guest.getByRole('dialog');
      const [popup] = await Promise.all([guest.waitForEvent('popup'), guest.getByRole('link', { name: /Открыть/ }).click()]);
      await popup.waitForURL('https://example.org/example-wish');
      await popup.close();
      await button(guest, 'Забронировать').click();
      await dialog.getByRole('heading', { name: 'Забронировать подарок?' }).waitFor();
      const date = futureDate();
      await dialog.getByLabel('Когда подаришь').fill('2020-01-01');
      await dialog.getByRole('button', { name: 'Забронировать', exact: true }).click();
      await dialog.getByText('Выбери сегодняшнюю или будущую дату').waitFor();
      await dialog.getByLabel('Когда подаришь').fill(date);
      await assertFits(guest);

      await secondGuest.goto(origin + '/?view=history&list=' + listId);
      await heading(secondGuest, 'Подарки QA');
      assert.equal(new URL(secondGuest.url()).searchParams.get('view'), null);
      assert.equal(await secondGuest.getByRole('region', { name: 'История действий' }).count(), 0);
      assert.equal((await secondGuest.request.get(origin + '/api/lists/' + listId + '/history')).status(), 403);
      await button(secondGuest, 'Переслать').click();
      const secondDialog = secondGuest.getByRole('dialog');
      assert.equal(await secondDialog.getByLabel('Ссылка на список').inputValue(), shareLink.href);
      await secondDialog.getByRole('button', { name: 'Готово' }).click();
      await openGift(secondGuest, 'Сапборд');
      await button(secondGuest, 'Забронировать').click();

      await dialog.getByRole('button', { name: 'Забронировать', exact: true }).click();
      await guest.locator('.status--mine').getByText('Твоя бронь', { exact: false }).waitFor();
      assert.equal(await guest.locator(`time[datetime="${date}"]`).count(), 1);

      await secondDialog.getByRole('button', { name: 'Забронировать', exact: true }).click();
      await secondGuest.getByRole('status').filter({ hasText: 'этот подарок забронировал другой гость' }).waitFor();
      assert.equal(await secondGuest.locator(`time[datetime="${date}"]`).count(), 0);
      await button(secondGuest, 'К свободным подаркам').click();
      await heading(secondGuest, 'Здесь пусто');
      assert.equal(await button(secondGuest, 'Свободные').getAttribute('aria-pressed'), 'true');

      await button(guest, 'Снять бронь').click();
      await dialog.getByRole('heading', { name: 'Снять бронь?' }).waitFor();
      await dialog.getByRole('button', { name: 'Снять бронь', exact: true }).click();
      await guest.getByRole('status').filter({ hasText: 'Бронь снята' }).waitFor();

      await button(owner, 'История').click();
      const timeline = owner.getByRole('region', { name: 'История действий' });
      await timeline.waitFor();
      for (const action of ['снял(а) бронь', 'посмотрел(а)', 'перешёл(ла) в магазин', 'забронировал(а)', 'открыл(а) список']) {
        await timeline.getByText(action, { exact: false }).first().waitFor();
      }
      const bookingEvent = timeline.getByRole('listitem').filter({ hasText: 'забронировал(а)' });
      await bookingEvent.locator(`time[datetime="${date}"]`).waitFor();
      const visitorOptions = owner.getByRole('group', { name: 'Посетитель' }).getByRole('button');
      assert.equal(await visitorOptions.count(), 3);
      const actor = await timeline.locator('.event__text').filter({ hasText: 'снял(а) бронь' }).locator('b').textContent();
      assert.ok(actor);
      const filter = timeline.getByRole('button', { name: actor, exact: true });
      const people = timeline.locator('.event__text b');
      const unfilteredCount = await people.count();
      const filtered = owner.waitForResponse(response => response.ok() && response.url().includes('/history?actor='));
      await filter.click();
      await filtered;
      await timeline.locator('.event__text').filter({ hasText: 'снял(а) бронь' }).waitFor();
      assert.equal(await filter.getAttribute('aria-pressed'), 'true');
      const filteredPeople = await people.allTextContents();
      assert.ok(filteredPeople.length < unfilteredCount);
      assert.deepEqual([...new Set(filteredPeople)], [actor]);
      await assertFits(owner);
      assert.deepEqual(errors.map(String), []);
      assert.equal(sdkRequests, 0);
    } finally {
      await Promise.all([ownerContext.close(), guestContext.close(), secondGuestContext.close()]);
    }
  });


  await t.test('both designs render distinct card layouts on mobile and desktop', async () => {
    for (const width of [390, 1440]) {
      const mobile = width < 500;
      const page = await browser.newPage({ viewport: { width, height: 844 }, isMobile: mobile, hasTouch: mobile });
      try {
        for (const design of ['glam', 'brut']) {
          await page.goto(`${origin}/?list=example&design=${design}`);
          await heading(page, 'Новоселье');
          assert.equal(await page.locator('html').getAttribute('data-design'), design);
          const gifts = page.getByRole('list', { name: 'Желания' });
          const cards = gifts.getByRole('listitem');
          assert.equal(await cards.count(), 5);
          const columns = await gifts.evaluate(element => getComputedStyle(element).gridTemplateColumns.split(' ').length);
          assert.equal(columns, design === 'glam' ? (mobile ? 2 : 4) : (mobile ? 1 : 2));
          const cardPhoto = cards.first().locator('.ph');
          const photoPosition = await cardPhoto.evaluate(element => getComputedStyle(element).position);
          assert.equal(photoPosition, design === 'glam' ? 'relative' : 'absolute');
          await assertFits(page);
          await button(page, 'В брони').click();
          assert.equal(await cards.count(), 1);
          await button(page, 'Свободные').click();
          assert.equal(await cards.count(), 4);
          await button(page, 'Все').click();
          assert.equal(await cards.count(), 5);
          await openGift(page, 'Лампа для чтения с поворотным плафоном');
          assert.ok(await button(page, 'Забронировать').isDisabled());
          await assertFits(page);
        }
      } finally {
        await page.close();
      }
    }
  });

  await t.test('mobile inline reorder uses buttons and keyboard, recovers from a conflict, and shares the saved order', async () => {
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
      let saves = 0;
      owner.on('request', request => {
        if (request.url() === apiList + '/order' && request.method() === 'PUT') saves++;
      });
      await owner.goto(listUrl);
      const enable = button(owner, 'Порядок');
      const titles = owner.getByRole('list', { name: 'Желания' }).locator('.gift-title');
      const save = button(owner, 'Готово');
      const moveThird = button(owner, `Выше: ${third}`);
      const thirdHandle = owner.getByRole('button', { name: /Перетащить «Ваза»/ });

      await enable.click();
      assert.equal(await owner.getByRole('dialog').count(), 0);
      assert.equal(await gift(owner, first).getByRole('link').getAttribute('aria-disabled'), 'true');
      assert.deepEqual(await titles.allTextContents(), [first, second, third]);
      await save.click();
      await enable.waitFor();
      assert.equal(saves, 0);

      await enable.click();
      await assertFits(owner);
      await moveThird.tap();
      assert.deepEqual(await titles.allTextContents(), [first, third, second]);

      const competingOrder = [original[1], original[0], original[2]];
      const updated = await owner.request.put(`${apiList}/order`, { data: { wishIds: competingOrder, ifMatch: original } });
      assert.equal(updated.status(), 200);
      await save.click();
      await owner.getByRole('alert').filter({ hasText: 'Список изменился.' }).waitFor();
      assert.deepEqual(await titles.allTextContents(), [second, first, third]);
      assert.equal(saves, 1);

      await thirdHandle.press('ArrowUp');
      await thirdHandle.press('ArrowUp');
      assert.deepEqual(await titles.allTextContents(), [third, second, first]);
      assert.ok(await moveThird.isDisabled());
      await save.click();
      await enable.waitFor();

      for (const page of [owner, guest]) {
        await page.goto(listUrl);
        await heading(page, 'Порядок вишлиста');
        assert.deepEqual(await page.getByRole('list', { name: 'Желания' }).locator('.gift-title').allTextContents(), [third, second, first]);
      }
      assert.equal(await button(guest, 'Порядок').count(), 0);

      await owner.goto(listUrl + '&design=brut');
      await enable.click();
      const handle = await thirdHandle.boundingBox();
      const target = await gift(owner, second).boundingBox();
      assert.ok(handle && target);
      await owner.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
      await owner.mouse.down();
      await owner.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 12 });
      await owner.mouse.up();
      assert.deepEqual(await titles.allTextContents(), [second, third, first]);
      await owner.goBack();
      await enable.waitFor();
      assert.deepEqual(await titles.allTextContents(), [third, second, first]);
      assert.equal(saves, 2);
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
      await button(page, 'Изменить').click();
      await editor(page).getByLabel('Название').fill('Длинный список обновлён');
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

  await t.test('owner edits a wish, can keep or delete it, and can remove its list', async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      const created = await page.request.post(origin + '/api/lists', { data: { title: 'Список для правок' } });
      assert.equal(created.status(), 201);
      const { id } = await created.json() as Wishlist;
      const path = `${origin}/api/lists/${id}`;
      for (const title of ['Останется', 'Чашка']) {
        assert.equal((await page.request.post(path + '/wishes', { data: { title } })).status(), 200);
      }
      const listUrl = `${origin}/?list=${id}&design=brut`;
      await page.goto(listUrl);
      await button(page, 'Действия: Чашка').click();
      const menu = page.getByRole('dialog', { name: 'Чашка' });
      await menu.getByRole('button', { name: 'Изменить' }).click();
      const form = editor(page);
      await heading(page, 'Изменить желание');
      await form.getByLabel('Название').fill('Синяя чашка');
      await form.getByLabel('Цена').fill('850 ₽');
      await form.getByLabel('Заметка').fill('Нужна большая');
      await assertFits(page);
      await button(page, 'Сохранить').click();
      await button(page, 'Действия: Синяя чашка').click();
      const updatedMenu = page.getByRole('dialog', { name: 'Синяя чашка' });
      await updatedMenu.getByRole('button', { name: 'Открыть' }).click();
      await heading(page, 'Синяя чашка');
      await page.getByText('Нужна большая').waitFor();
      await page.getByText('850 ₽').waitFor();

      await button(page, 'Изменить желание').click();
      await button(page, 'Удалить желание').click();
      const deleteWish = page.getByRole('dialog', { name: 'Удалить желание?' });
      await deleteWish.getByRole('button', { name: 'Оставить' }).click();
      await heading(page, 'Изменить желание');
      assert.equal(await form.getByLabel('Название').inputValue(), 'Синяя чашка');
      await page.getByRole('button', { name: /Назад/ }).click();
      await heading(page, 'Синяя чашка');
      await page.getByRole('button', { name: /Назад/ }).click();
      await button(page, 'Действия: Синяя чашка').click();
      await updatedMenu.getByRole('button', { name: 'Удалить' }).click();
      await deleteWish.getByRole('button', { name: 'Удалить' }).click();
      await deleteWish.waitFor({ state: 'hidden' });
      await gift(page, 'Синяя чашка').waitFor({ state: 'detached' });
      await heading(page, 'Список для правок');
      assert.equal(new URL(page.url()).searchParams.get('wish'), null);
      await gift(page, 'Останется').waitFor();
      const persisted = await (await page.request.get(path + '?record=0')).json() as Wishlist;
      assert.deepEqual(persisted.wishes.map(wish => wish.title), ['Останется']);

      await button(page, 'Изменить').click();
      await button(page, 'Удалить список').click();
      const deleteList = page.getByRole('dialog', { name: 'Удалить «Список для правок»?' });
      await deleteList.getByRole('button', { name: 'Удалить список и желания' }).click();
      await heading(page, 'Мои списки');
      assert.equal(await page.getByRole('link', { name: /Список для правок/ }).count(), 0);
      await page.goto(listUrl);
      await heading(page, 'Список не найден');
      assert.equal((await page.request.get(path)).status(), 404);
    } finally {
      await context.close();
    }
  });

  await t.test('native fullscreen only on supported mobile Telegram clients', async () => {
    const fixtures = [
      { platform: 'android', id: 890195, version: '9.1', viewport: { width: 360, height: 740 }, mobile: true, fullscreen: true },
      { platform: 'ios', id: 890194, version: '9.1', viewport: { width: 390, height: 844 }, mobile: true, fullscreen: true },
      { platform: 'ios', id: 890197, version: '7.10', viewport: { width: 390, height: 844 }, mobile: true, fullscreen: false },
      { platform: 'web', id: 890196, version: '9.1', viewport: { width: 1260, height: 780 }, mobile: false, fullscreen: false },
      { platform: 'tdesktop', id: 890193, version: '9.1', viewport: { width: 1260, height: 780 }, mobile: false, fullscreen: false },
    ] as const;
    for (const fixture of fixtures) {
      const context = await browser.newContext({
        viewport: fixture.viewport, isMobile: fixture.mobile, hasTouch: fixture.mobile,
      });
      try {
        await mockTelegram(context, fixture);
        const page = await context.newPage();
        await page.goto(telegramUrl(origin, fixture.id), { waitUntil: 'domcontentloaded' });
        await heading(page, 'Новоселье');
        await page.waitForFunction(() =>
          (window as typeof window & { telegramCalls?: string[] }).telegramCalls?.includes('ready'));
        const calls = await page.evaluate(() => (window as typeof window & { telegramCalls: string[] }).telegramCalls);
        assert.equal(calls.includes('fullscreen'), fixture.fullscreen, fixture.platform);
        assert.equal(calls.includes('expand'), fixture.mobile, fixture.platform);
        assert.equal(await page.locator('html.tg-fullscreen').count(), Number(fixture.fullscreen));
        if (fixture.fullscreen) {
          const title = await page.getByRole('heading', { name: 'Новоселье' }).boundingBox();
          const copy = await button(page, 'Скопировать в мои списки').boundingBox();
          assert.ok(title && title.y >= 56);
          assert.ok(copy && copy.y + copy.height <= fixture.viewport.height - 27);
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
      await heading(page, 'Мои списки');
      const request = page.waitForRequest(candidate => candidate.method() === 'POST' && candidate.url().endsWith('/api/lists'));
      await button(page, 'Новый список').click();
      await editor(page).getByLabel('Название').fill('Авторизованный список');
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
      let unavailable = true;
      await context.route('**/api/previews', route => {
        const { url, kind } = route.request().postDataJSON() as { url: string; kind?: string };
        previewCalls++;
        if (url.includes('offline') && unavailable) return route.fulfill({ status: 503, json: {} });
        if (kind === 'image') return route.fulfill({ json: { image: '' } });
        return route.fulfill({ json: { title: 'Чужое название', image: url.includes('no-photo') ? '' : alternatePhoto } });
      });
      await page.goto(origin);
      const form = editor(page);
      const name = form.getByLabel('Название');
      const url = form.getByLabel('Ссылка на товар');
      const image = form.locator('.photo-box img');
      await button(page, 'Новый список').click();
      await name.fill('Проверка фото');
      await button(page, 'Сохранить').click();
      await button(page, 'Добавить желание').click();
      await assertFits(page);
      await name.fill('Моё название');
      await url.fill('https://example.com/no-photo');
      await form.getByText(/По ссылке нашлось только название/).waitFor();
      let releaseUpload!: () => void;
      const uploadGate = new Promise<void>(resolve => { releaseUpload = resolve; });
      await context.route('**/api/previews/upload', async route => {
        await uploadGate;
        await route.continue();
      });
      try {
        await form.locator('input[type=file]').setInputFiles({ name: 'watch.webp', mimeType: 'image/webp', buffer: photo });
        await button(page, 'Загружаем…').waitFor();
        assert.equal(await button(page, 'Сохранить').isDisabled(), true);
      } finally {
        releaseUpload();
      }
      await image.waitFor();
      const first = await image.getAttribute('src');
      assert.match(first || '', /^\/api\/previews\/images\/[a-f0-9]{64}$/);
      assert.notEqual(first, alternatePhoto);
      await url.fill('https://example.com/new-preview');
      await button(page, 'Применить фото').waitFor();
      assert.equal(await image.getAttribute('src'), first);
      assert.equal(await name.inputValue(), 'Моё название');
      await button(page, 'Применить фото').click();
      assert.equal(await image.getAttribute('src'), alternatePhoto);
      await button(page, 'Ссылка на фото').click();
      await form.getByLabel('Ссылка на картинку').fill('https://example.com/bad-image');
      await button(page, 'Применить').click();
      await form.getByText('Картинка по этой ссылке не открывается').waitFor();
      assert.equal(await image.getAttribute('src'), alternatePhoto);
      await url.fill('https://example.com/offline');
      await form.getByText(/Превью не загрузилось/).waitFor();
      unavailable = false;
      await button(page, 'Повторить поиск').click();
      await form.getByText(/Нашли по ссылке/).waitFor();
      assert.equal(await image.getAttribute('src'), alternatePhoto);
      assert.equal(await name.inputValue(), 'Моё название');
      const saveRoute = '**/api/lists/*/wishes';
      await context.route(saveRoute, route => route.fulfill({ status: 507, json: { message: 'Не удалось записать желание.' } }));
      await button(page, 'Сохранить').click();
      await form.getByRole('alert').filter({ hasText: 'Не удалось записать желание.' }).waitFor();
      assert.equal(await name.inputValue(), 'Моё название');
      assert.equal(await image.getAttribute('src'), alternatePhoto);
      await context.unroute(saveRoute);
      await page.evaluate(() => {
        Storage.prototype.setItem = () => { throw new DOMException('Storage is full', 'QuotaExceededError'); };
      });
      await button(page, 'Сохранить').click();
      const card = gift(page, 'Моё название');
      await card.locator('img').waitFor();
      await page.reload();
      assert.equal(await card.locator('img').getAttribute('src'), alternatePhoto);
      await openGift(page, 'Моё название');
      await button(page, 'Изменить желание').click();
      await button(page, 'Убрать фото').click();
      await button(page, 'Сохранить').click();
      await form.waitFor({ state: 'hidden' });
      await page.getByRole('button', { name: /Назад/ }).click();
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
