/// <reference lib="dom" />
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import type { BrowserContext } from 'playwright';
import { launchChromium, pressTelegramBack, waitForTelegramBack } from './browser-harness.ts';
import { db, EndpointError, jevFixture } from './cloud-sdk.ts';
import { futureDate, startServer } from './harness.ts';

type Outcome = { result: unknown; error?: never } | { result?: never; error: { message: string; status: number } };
type Invoke = (endpoint: string, data: object) => Promise<Outcome>;

async function bridge(context: BrowserContext, user: number, invoke: Invoke) {
  await context.exposeFunction('invokeWishlistFixture', invoke);
  await context.addInitScript(userId => {
    const backEvents = new EventTarget();
    function setBackVisibility(visible: boolean) {
      document.documentElement.dataset.telegramBack = String(visible);
    }
    window.addEventListener('press-telegram-back', () => {
      if (document.documentElement.dataset.telegramBack === 'true') backEvents.dispatchEvent(new Event('click'));
    });
    const scope = window as typeof window & { invokeWishlistFixture: Invoke; Telegram?: object };
    scope.Telegram = { WebApp: {
      initData: new URLSearchParams({ user: JSON.stringify({ id: userId }) }).toString(),
      platform: 'web',
      colorScheme: 'light',
      ready() {}, expand() {}, onEvent() {}, offEvent() {},
      BackButton: {
        show() { setBackVisibility(true); }, hide() { setBackVisibility(false); },
        onClick(handler: () => void) { backEvents.addEventListener('click', handler); },
        offClick(handler: () => void) { backEvents.removeEventListener('click', handler); },
      },
      Serverless: {
        call(endpoint: string, data: object, callback: (error: Error | null, result: unknown) => void) {
          void scope.invokeWishlistFixture(endpoint, JSON.parse(JSON.stringify(data))).then(result => {
            if (result.error) callback(Object.assign(new Error(result.error.message), { parameters: { status: result.error.status } }), undefined);
            else callback(null, result.result);
          });
        },
      },
    } };
  }, user);
}

test('built Telegram SPA uses API v1 for wishlists, private photos, owner history and remembered designs', async t => {
  const sdk = new URL('./cloud-sdk.ts', import.meta.url).href;
  const hook = registerHooks({ resolve(specifier, ctx, next) {
    if (specifier === 'sdk' || specifier === 'sdk/db') return { url: sdk, shortCircuit: true };
    return next(specifier, ctx);
  } });
  t.after(() => hook.deregister());
  await import(new URL('../tgcloud/schema.js', import.meta.url).href);
  const { default: wishlist }: typeof import('../cloud/endpoints/wishlist.ts') =
    await import(new URL('../tgcloud/endpoints/wishlist.js', import.meta.url).href);
  const { default: wishlistPreview }: typeof import('../cloud/endpoints/wishlistPreview.ts') =
    await import(new URL('../tgcloud/endpoints/wishlistPreview.js', import.meta.url).href);
  const { default: wishlistAppearance }: typeof import('../cloud/endpoints/wishlistAppearance.ts') =
    await import(new URL('../tgcloud/endpoints/wishlistAppearance.js', import.meta.url).href);
  const server = await startServer();
  t.after(server.close);
  const browser = await launchChromium();
  t.after(() => browser.close());

  const requests: string[] = [];
  const sdkCalls: { user: number; endpoint: string; data: object }[] = [];
  const fixtureCall = (user: number): Invoke => async (endpoint, data) => {
    sdkCalls.push({ user, endpoint, data });
    const ctx = { initData: { user: { id: user, first_name: user === 502 ? 'Дарья' : 'Алексей' } } };
    try {
      assert.ok(['wishlist', 'wishlistPreview', 'wishlistAppearance'].includes(endpoint));
      const handler = endpoint === 'wishlist' ? wishlist : endpoint === 'wishlistPreview' ? wishlistPreview : wishlistAppearance;
      return { result: await handler(data, ctx) };
    } catch (error) {
      if (error instanceof EndpointError) return { error: { message: error.message, status: Number(error.parameters.status) } };
      throw error;
    }
  };

  const owner = await browser.newContext();
  await bridge(owner, 501, fixtureCall(501));
  // Older clients cached inferred and manually chosen colors in the same field.
  await owner.addInitScript(() => localStorage.setItem('iwant:appearance:501', JSON.stringify({ tone: 'blue' })));
  await db.run("INSERT INTO wishlist_appearance (user_id, tone, attempted_at) VALUES ('telegram:501', 'rose', 1)");
  await db.run("INSERT INTO wishlist_settings (name, value) VALUES ('jev_api_key', 'browser-test-key')");
  const page = await owner.newPage();
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/')) requests.push(request.url());
  });
  await page.goto(server.origin);
  await page.getByRole('heading', { name: 'Мои списки', exact: true }).waitFor();
  await page.waitForFunction(() => document.documentElement.dataset.design === 'glam');
  assert.deepEqual(sdkCalls.find(call => call.endpoint === 'wishlistAppearance')?.data, { v: 1, action: 'get' });
  assert.deepEqual(sdkCalls.find(call => call.endpoint === 'wishlist')?.data, { v: 1, method: 'GET', path: '/home?' });
  assert.equal(await page.getByRole('dialog').count(), 0);
  await waitForTelegramBack(page, false);
  assert.equal(await page.getByRole('button', { name: /палитра|JEV/i }).count(), 0);
  await page.getByRole('button', { name: 'Новый список' }).click();
  const editor = page.locator('form#editor-form');
  await editor.getByLabel('Название').fill('Список Telegram');
  await page.getByRole('button', { name: 'Сохранить' }).click();
  await page.getByRole('heading', { name: 'Список Telegram' }).waitFor();
  const listId = new URL(page.url()).searchParams.get('list');
  assert.ok(listId);

  await page.getByRole('button', { name: 'Добавить желание', exact: true }).click();
  await editor.getByLabel('Название').fill('Наручные часы');
  await editor.locator('input[type=file]').setInputFiles({
    name: 'watch.webp', mimeType: 'image/webp', buffer: await readFile('public/demo/watch-480.webp'),
  });
  await editor.locator('img[src^="blob:"]').first().waitFor();
  await page.getByRole('button', { name: 'Сохранить' }).click();
  await page.getByRole('link', { name: /Наручные часы/ }).waitFor();
  assert.deepEqual(requests, []);

  jevFixture.bio = 'Собираю идеи для подарков.';
  jevFixture.response = {
    answers: { profile: { type: 'choice', choice: 'female', probabilities: { male: .5, female: .5 }, confidence: .9 } },
  };
  const guest = await browser.newContext({ viewport: { width: 320, height: 640 } });
  await bridge(guest, 502, fixtureCall(502));
  const friend = await guest.newPage();
  await friend.goto(`${server.origin}/?list=${listId}`);
  await friend.locator('.gifts img[src^="blob:"]').waitFor();
  const chooser = friend.getByRole('dialog', { name: 'Выбери оформление' });
  await chooser.getByText('Брутализм', { exact: true }).click();
  await chooser.getByRole('button', { name: 'Открыть в этом оформлении' }).click();
  await friend.waitForFunction(() => document.documentElement.dataset.design === 'brut');
  assert.equal(await friend.getByRole('dialog').count(), 0);
  await waitForTelegramBack(friend, false);
  await friend.getByRole('link', { name: /Наручные часы/ }).click();
  const details = friend.getByRole('article');
  await details.getByRole('heading', { name: 'Наручные часы' }).waitFor();
  assert.equal(await details.getByText('Список Telegram', { exact: true }).count(), 0);
  assert.equal(await friend.getByRole('button', { name: /Закрыть|Назад/ }).count(), 0);
  await pressTelegramBack(friend);
  await details.waitFor({ state: 'hidden' });
  await friend.getByRole('heading', { name: 'Список Telegram', exact: true }).waitFor();
  await waitForTelegramBack(friend, false);
  await friend.getByRole('button', { name: 'Переслать', exact: true }).click();
  const share = friend.getByRole('dialog', { name: 'Переслать список' });
  await share.waitFor();
  await pressTelegramBack(friend);
  await share.waitFor({ state: 'hidden' });
  await waitForTelegramBack(friend, false);

  const date = futureDate();
  await friend.getByRole('button', { name: 'Забронировать', exact: true }).click();
  await friend.getByRole('dialog').getByLabel(/Когда подаришь/).fill(date);
  await friend.getByRole('dialog').getByRole('button', { name: 'Забронировать', exact: true }).click();
  await friend.getByText('Твоя бронь', { exact: true }).waitFor();
  assert.equal(await friend.getByRole('list', { name: 'Желания' }).locator(`time[datetime="${date}"]`).isVisible(), true);
  await page.reload();
  const ownerGifts = page.getByRole('list', { name: 'Желания' });
  await ownerGifts.locator(`time[datetime="${date}"]`).waitFor();
  assert.equal(await ownerGifts.getByText('Твоя бронь', { exact: true }).count(), 0);
  assert.ok(sdkCalls.some(call => call.user === 502 && call.endpoint === 'wishlistPreview'));

  await friend.reload();
  await friend.getByText('Твоя бронь', { exact: true }).waitFor();
  await friend.waitForFunction(() => document.documentElement.dataset.design === 'brut');
  assert.equal(await chooser.count(), 0);
  assert.equal(await friend.getByRole('button', { name: /палитра|сменить оформление|JEV/i }).count(), 0);
  assert.deepEqual(sdkCalls.filter(call => call.user === 502 && call.endpoint === 'wishlistAppearance').map(call => call.data), [
    { v: 1, action: 'resolve' },
    { v: 1, action: 'set', look: 'gallery', tone: 'blue' },
    { v: 1, action: 'get' },
  ]);
  assert.deepEqual(jevFixture.chatReads, [502]);
  assert.deepEqual(jevFixture.avatarReads, [502]);
  assert.equal(jevFixture.calls.length, 1);

  await friend.getByRole('button', { name: 'Снять бронь', exact: true }).click();
  await friend.getByRole('dialog').getByRole('button', { name: 'Снять бронь', exact: true }).click();
  await friend.getByRole('button', { name: 'Забронировать', exact: true }).waitFor();

  const historyUrl = `${server.origin}/?list=${listId}&view=history`;
  await friend.goto(historyUrl);
  await friend.getByRole('heading', { name: 'Список Telegram' }).waitFor();
  assert.equal(await friend.getByRole('region', { name: 'История действий' }).count(), 0);
  assert.equal(await friend.getByRole('button', { name: 'История', exact: true }).count(), 0);
  assert.ok(!sdkCalls.some(call => call.user === 502 && 'path' in call.data
    && String(call.data.path).startsWith(`/lists/${listId}/history`)));

  await page.getByRole('button', { name: 'История', exact: true }).click();
  await page.getByRole('region', { name: 'История действий' }).waitFor();
  await page.getByText('Это все события', { exact: true }).waitFor();
  const events = page.getByRole('list', { name: 'События' }).getByRole('listitem');
  assert.deepEqual(await events.locator('.event__text').allTextContents(), [
    'Дарья открыл(а) список',
    'Дарья снял(а) бронь: «Наручные часы»',
    'Дарья открыл(а) список',
    'Дарья забронировал(а) «Наручные часы»',
    'Дарья посмотрел(а) «Наручные часы»',
    'Дарья открыл(а) список',
  ]);
  for (const action of ['забронировал(а)', 'снял(а) бронь']) {
    const event = events.filter({ hasText: action });
    assert.equal(await event.locator(`time[datetime="${date}"]`).isVisible(), true);
  }

  await pressTelegramBack(page);
  await page.getByRole('region', { name: 'История действий' }).waitFor({ state: 'hidden' });
  await page.getByRole('link', { name: /Наручные часы/ }).waitFor();

  jevFixture.bio = 'I am a man.';
  jevFixture.response = {
    answers: { profile: { type: 'choice', choice: 'male', probabilities: { male: .501, female: .499 }, confidence: .01 } },
  };
  const newcomer = await browser.newContext();
  await bridge(newcomer, 503, fixtureCall(503));
  const firstVisit = await newcomer.newPage();
  await firstVisit.goto(server.origin);
  await firstVisit.getByRole('heading', { name: 'Мои списки', exact: true }).waitFor();
  assert.equal(await firstVisit.locator('html').getAttribute('data-design'), 'brut');
  assert.equal(await firstVisit.getByRole('dialog').count(), 0);
  assert.deepEqual(sdkCalls.filter(call => call.user === 503 && call.endpoint === 'wishlistAppearance').map(call => call.data),
    [{ v: 1, action: 'resolve' }]);
  assert.deepEqual(jevFixture.chatReads, [502, 503]);
  assert.equal(jevFixture.calls.length, 2);

  await firstVisit.goto(server.origin + '/?list=example');
  const demoWish = 'Камера моментальной печати';
  await firstVisit.getByRole('link', { name: new RegExp(demoWish) }).click();
  const demoDetails = firstVisit.getByRole('article');
  await demoDetails.getByRole('heading', { name: demoWish }).waitFor();
  assert.equal(await demoDetails.getByText('Новоселье', { exact: true }).count(), 0);
  assert.equal(await firstVisit.getByRole('button', { name: /Закрыть|Назад/ }).count(), 0);
  await pressTelegramBack(firstVisit);
  await demoDetails.waitFor({ state: 'hidden' });
  await firstVisit.getByRole('heading', { name: 'Новоселье', exact: true }).waitFor();
});
