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
  await mockTelegram(context, { platform: 'web', id: seedTelegramId, start: '', version: '6.0' });
  await context.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().headers()['x-telegram-init-data'] === launchData) signedCalls.push(path);
    if (path === '/api/appearance') {
      assert.deepEqual(route.request().postDataJSON(), { action: 'resolve' });
      return route.fulfill({ json: { look: 'editorial', tone: 'blue', autoAvailable: false, status: 'selected' } });
    }
    if (path === picture) return route.fulfill({ body: bytes, contentType: 'image/webp' });
    return route.continue();
  });
  const page = await context.newPage();
  await page.goto(`${server.origin}/?list=${id}#tgWebAppData=${encodeURIComponent(launchData)}`);
  await page.getByRole('heading', { name: 'Вишлист Bunny', exact: true }).waitFor();
  await page.waitForFunction(() => document.documentElement.dataset.design === 'brut');
  assert.equal(await page.getByRole('dialog').count(), 0);
  const image = page.locator('.gifts img');
  await image.waitFor();
  assert.match(await image.getAttribute('src') || '', /^blob:/);
  await image.evaluate((element: HTMLImageElement) => element.decode());
  assert.equal(await image.evaluate((element: HTMLImageElement) => element.naturalWidth > 0), true);
  for (const path of [picture, '/api/home', '/api/appearance']) assert.ok(signedCalls.includes(path), path);

  await page.getByRole('link', { name: /Подарок с фото/ }).click();
  const details = page.getByRole('heading', { name: 'Подарок с фото', exact: true });
  await details.waitFor();
  await page.getByRole('button', { name: /Назад/ }).click();
  await details.waitFor({ state: 'hidden' });
  await page.getByRole('heading', { name: 'Вишлист Bunny', exact: true }).waitFor();
});

test('first launches use the default until resolution succeeds and recover saved tones from the previous API', async t => {
  const server = await startServer();
  t.after(server.close);
  const browser = await launchChromium();
  t.after(() => browser.close());
  const context = await browser.newContext();
  await mockTelegram(context, { platform: 'web', id: seedTelegramId, start: '' });
  const actions: string[] = [];
  let response: 'offline' | 'pending' | 'unavailable' | 'previous-api' = 'unavailable';
  await context.route('**/api/appearance', async route => {
    const { action } = route.request().postDataJSON() as { action: string };
    actions.push(action);
    if (response === 'offline') return route.abort();
    if (response === 'previous-api') {
      if (action === 'resolve') return route.fulfill({ status: 405, json: { message: 'Действие недоступно.' } });
      return route.fulfill({ json: { look: 'gallery', tone: 'blue', autoAvailable: false } });
    }
    return route.fulfill({ json: { look: 'editorial', tone: null, autoAvailable: false, status: response } });
  });
  const page = await context.newPage();
  const url = server.origin + '/#tgWebAppData=' + encodeURIComponent(initData(seedTelegramId));
  const savedDesign = () => page.evaluate(id => localStorage.getItem('iwant:design:' + id), seedTelegramId);

  for (const status of ['unavailable', 'pending', 'offline'] as const) {
    response = status;
    actions.length = 0;
    if (page.url() === 'about:blank') await page.goto(url);
    else await page.reload();
    await page.getByRole('heading', { level: 1 }).waitFor();
    assert.equal(await page.locator('html').getAttribute('data-design'), 'glam');
    assert.equal(await page.getByRole('dialog').count(), 0);
    assert.equal(await savedDesign(), null);
    assert.deepEqual(actions, ['resolve']);
  }

  response = 'previous-api';
  await page.reload();
  await page.getByRole('heading', { level: 1 }).waitFor();
  assert.deepEqual(actions, ['resolve', 'resolve', 'get']);
  assert.equal(await page.locator('html').getAttribute('data-design'), 'brut');
  assert.equal(await page.getByRole('dialog').count(), 0);
  assert.deepEqual(JSON.parse(await savedDesign() || 'null'), { design: 'brut', pending: false });
});
