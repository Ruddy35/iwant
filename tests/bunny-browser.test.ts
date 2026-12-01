import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { launchChromium, mockTelegram } from './browser-harness.ts';
import { initData, seedTelegramId, startServer } from './harness.ts';

test('the Bunny SPA uses signed same-origin API traffic and loads private pictures', async t => {
  const server = await startServer();
  t.after(server.close);
  const browser = await launchChromium();
  t.after(() => browser.close());
  const context = await browser.newContext();
  t.after(() => context.close());
  const launchData = initData(seedTelegramId);
  const signedHeaders = { 'x-telegram-init-data': launchData };
  const created = await context.request.post(server.origin + '/api/lists', {
    headers: signedHeaders, data: { title: 'Вишлист Bunny' },
  });
  assert.equal(created.status(), 201);
  const { id } = await created.json() as { id: string };
  const picture = '/api/previews/images/' + 'a'.repeat(64);
  assert.equal((await context.request.post(server.origin + `/api/lists/${id}/wishes`, {
    headers: signedHeaders, data: { title: 'Подарок с фото', image: picture },
  })).status(), 200);
  const bytes = await readFile('public/demo/watch.webp');
  const signedCalls: string[] = [];
  await mockTelegram(context, { platform: 'web', id: seedTelegramId, start: '' });
  await context.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().headers()['x-telegram-init-data']) signedCalls.push(path);
    if (path === '/api/appearance') return route.fulfill({ json: { tone: 'blue' } });
    if (path === picture) return route.fulfill({ body: bytes, contentType: 'image/webp' });
    return route.continue();
  });
  const page = await context.newPage();
  await page.goto(`${server.origin}/?list=${id}#tgWebAppData=${encodeURIComponent(launchData)}`);
  await page.getByRole('heading', { name: 'Вишлист Bunny', exact: true }).waitFor();
  await page.waitForFunction(() => document.documentElement.dataset.design === 'brut');
  const image = page.locator('.wish-card img');
  await image.waitFor();
  assert.match(await image.getAttribute('src') || '', /^blob:/);
  await image.evaluate((element: HTMLImageElement) => element.decode());
  assert.equal(await image.evaluate((element: HTMLImageElement) => element.naturalWidth > 0), true);
  for (const path of [picture, '/api/home', '/api/appearance']) assert.ok(signedCalls.includes(path), path);
});
