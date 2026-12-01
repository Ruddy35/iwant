/// <reference lib="dom" />
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import type { BrowserContext, Page } from 'playwright';
import { launchChromium } from './browser-harness.ts';
import { db, EndpointError, jevFixture } from './cloud-sdk.ts';
import { startServer } from './harness.ts';

type Outcome = { result: unknown; error?: never } | { result?: never; error: { message: string; status: number } };
type Invoke = (endpoint: string, data: object) => Promise<Outcome>;

async function bridge(context: BrowserContext, user: number, invoke: Invoke) {
  await context.exposeFunction('invokeWishlistFixture', invoke);
  await context.addInitScript(userId => {
    const scope = window as typeof window & { invokeWishlistFixture: Invoke; Telegram?: object };
    scope.Telegram = { WebApp: {
      initData: new URLSearchParams({ user: JSON.stringify({ id: userId }) }).toString(),
      platform: 'web',
      colorScheme: 'light',
      ready() {}, expand() {}, onEvent() {}, offEvent() {},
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

async function openPalette(page: Page) {
  await page.getByRole('button', { name: 'Палитра', exact: true }).click();
  const palette = page.getByRole('dialog', { name: 'Палитра', exact: true });
  await palette.waitFor();
  return palette;
}

test('built Telegram SPA uses API v1 for wishlists, private photos and opt-in JEV palettes', async t => {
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
    const ctx = { initData: { user: { id: user, first_name: String(user) } } };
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
  await owner.addInitScript(() => localStorage.setItem('iwant:appearance:501', JSON.stringify({ tone: 'rose' })));
  await db.run("INSERT INTO wishlist_appearance (user_id, tone, attempted_at) VALUES ('telegram:501', 'rose', 1)");
  const page = await owner.newPage();
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/')) requests.push(request.url());
  });
  await page.goto(server.origin);
  await page.getByRole('heading', { name: 'На день рождения', exact: true }).waitFor();
  assert.deepEqual(sdkCalls.find(call => call.endpoint === 'wishlist')?.data, { v: 1, method: 'GET', path: '/home?include=list' });
  assert.equal(await page.getByRole('dialog').count(), 0);
  assert.equal(sdkCalls.some(call => call.endpoint === 'wishlistAppearance'), false);
  const palette = await openPalette(page);
  assert.equal(await palette.getByRole('button', { name: 'Бумага' }).getAttribute('aria-pressed'), 'true');
  assert.equal(await palette.getByRole('button', { name: 'Подобрать с JEV' }).count(), 0);
  await palette.getByRole('button', { name: 'Роза' }).click();
  assert.equal(await page.locator('html').getAttribute('data-tone'), 'rose');
  await page.reload();
  await page.getByRole('heading', { name: 'На день рождения', exact: true }).waitFor();
  assert.equal(await page.locator('html').getAttribute('data-tone'), 'rose');
  await page.getByRole('button', { name: 'Новый список' }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Название').fill('Список Telegram');
  await dialog.getByRole('button', { name: 'Сохранить' }).click();
  await page.getByRole('heading', { name: 'Список Telegram' }).waitFor();
  const listId = new URL(page.url()).searchParams.get('list');
  assert.ok(listId);

  await page.getByRole('button', { name: 'Добавить желание', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Название').fill('Наручные часы');
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'watch.webp', mimeType: 'image/webp', buffer: await readFile('public/demo/watch-480.webp'),
  });
  await dialog.locator('img[src^="blob:"]').first().waitFor();
  await dialog.getByRole('button', { name: 'Сохранить' }).click();
  await page.getByRole('heading', { name: 'Наручные часы' }).waitFor();
  assert.deepEqual(requests, []);

  const guest = await browser.newContext({ viewport: { width: 320, height: 640 } });
  await bridge(guest, 502, fixtureCall(502));
  const friend = await guest.newPage();
  await friend.goto(`${server.origin}/?list=${listId}`);
  await friend.locator('.wish-card img[src^="blob:"]').waitFor();
  assert.equal(await friend.getByRole('dialog').count(), 0);
  await friend.getByRole('button', { name: 'Забронировать', exact: true }).click();
  await friend.getByRole('dialog').getByRole('button', { name: 'Забронировать', exact: true }).click();
  await friend.getByText('Твоя бронь').waitFor();
  assert.ok(sdkCalls.some(call => call.user === 502 && call.endpoint === 'wishlistPreview'));

  await db.run("INSERT INTO wishlist_settings (name, value) VALUES ('jev_api_key', 'browser-test-key')");
  jevFixture.bio = 'I am a woman.';
  jevFixture.photo = new Uint8Array([255, 216, 255, 1]);
  jevFixture.response = { answers: { profile: {
    type: 'choice', choice: 'female', probabilities: { male: .01, female: .98, unknown: .01 }, confidence: .87,
  } } };

  assert.equal(sdkCalls.some(call => call.user === 502 && call.endpoint === 'wishlistAppearance'), false);
  const guestPalette = await openPalette(friend);
  const suggest = guestPalette.getByRole('button', { name: 'Подобрать с JEV' });
  await suggest.waitFor();
  assert.equal(jevFixture.calls.length, 0);
  await guestPalette.getByText(/TypeSafe.*имя.*аватар.*описание/).waitFor();
  await suggest.click();
  await guestPalette.getByRole('status').filter({ hasText: 'JEV выбрал палитру' }).waitFor();
  assert.equal(await friend.locator('html').getAttribute('data-tone'), 'rose');
  assert.equal(jevFixture.calls.length, 1);
  assert.equal(jevFixture.calls[0].url, 'https://api.typesafe.ai/v1/systemone');
  assert.deepEqual(sdkCalls.filter(call => call.user === 502 && call.endpoint === 'wishlistAppearance').map(call => call.data), [
    { v: 1, action: 'get' }, { v: 1, action: 'suggest', consent: 'profile-appearance-v1' },
  ]);
  await friend.reload();
  await friend.getByText('Твоя бронь').waitFor();
  assert.equal(await friend.locator('html').getAttribute('data-tone'), 'rose');

  const another = await browser.newContext({ viewport: { width: 320, height: 640 } });
  await bridge(another, 503, fixtureCall(503));
  const uncertain = await another.newPage();
  jevFixture.response = { answers: { profile: {
    type: 'choice', choice: 'unknown', probabilities: { male: .03, female: .03, unknown: .94 }, confidence: .79,
  } } };
  await uncertain.goto(`${server.origin}/?list=${listId}`);
  await uncertain.getByRole('heading', { name: 'Список Telegram' }).waitFor();
  const manual = await openPalette(uncertain);
  await manual.getByRole('button', { name: 'Подобрать с JEV' }).click();
  await manual.getByRole('status').filter({ hasText: 'Можно выбрать цвет вручную' }).waitFor();
  assert.equal(await uncertain.locator('html').getAttribute('data-tone'), 'paper');
  await manual.getByRole('button', { name: 'Индиго' }).click();
  assert.equal(await uncertain.locator('html').getAttribute('data-tone'), 'blue');
});
