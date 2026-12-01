/// <reference lib="dom" />
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import type { BrowserContext } from 'playwright';
import { launchChromium } from './browser-harness.ts';
import { EndpointError } from './cloud-sdk.ts';
import { startServer } from './harness.ts';

type Outcome = { result: unknown; error?: never } | { result?: never; error: { message: string; status: number } };
type Invoke = (endpoint: string, data: object) => Promise<Outcome>;

async function bridge(context: BrowserContext, invoke: Invoke) {
  await context.exposeFunction('invokeWishlistFixture', invoke);
  await context.addInitScript(() => {
    const scope = window as typeof window & { invokeWishlistFixture: Invoke; Telegram?: object };
    scope.Telegram = { WebApp: {
      initData: 'fixture=verified-by-sdk-shim',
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
  });
}

test('built Telegram SPA calls v1 SDK and user photos survive a different session', async t => {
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
      assert.ok(endpoint === 'wishlist' || endpoint === 'wishlistPreview');
      const handler = endpoint === 'wishlist' ? wishlist : wishlistPreview;
      return { result: await handler(data, ctx) };
    } catch (error) {
      if (error instanceof EndpointError) return { error: { message: error.message, status: Number(error.parameters.status) } };
      throw error;
    }
  };

  const owner = await browser.newContext();
  await bridge(owner, fixtureCall(501));
  const page = await owner.newPage();
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/')) requests.push(request.url());
  });
  await page.goto(server.origin);
  await page.getByRole('heading', { name: 'На день рождения', exact: true }).waitFor();
  assert.deepEqual(sdkCalls[0].data, { v: 1, method: 'GET', path: '/home?include=list' });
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
  await bridge(guest, fixtureCall(502));
  const friend = await guest.newPage();
  await friend.goto(`${server.origin}/?list=${listId}`);
  await friend.locator('.wish-card img[src^="blob:"]').waitFor();
  await friend.getByRole('button', { name: 'Забронировать', exact: true }).click();
  await friend.getByRole('dialog').getByRole('button', { name: 'Забронировать', exact: true }).click();
  await friend.getByText('Твоя бронь').waitFor();
  assert.ok(sdkCalls.some(call => call.user === 502 && call.endpoint === 'wishlistPreview'));
});
