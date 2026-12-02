import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';
import { promisify } from 'node:util';
import { launchChromium } from './browser-harness.ts';
import { startServer } from './harness.ts';

const exec = promisify(execFile);

test('updating a production build with a Mini App already open', async t => {
  const scratch = await mkdtemp(join(tmpdir(), 'wishlist-upgrade-'));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  // Give the old build distinct URLs even when the source is identical on this checkout.
  const previous = join(scratch, 'previous');
  await exec(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', previous,
    '--assetsDir', 'assets/previous', '--logLevel', 'error']);
  const browser = await launchChromium();
  t.after(() => browser.close());

  async function openPrevious(t: TestContext) {
    const root = await mkdtemp(join(scratch, 'deployment-'));
    const live = join(root, 'dist');
    await Promise.all([
      cp(previous, live, { recursive: true }),
      cp('server', join(root, 'server'), { recursive: true }),
      cp('package.json', join(root, 'package.json')),
      symlink(resolve('src'), join(root, 'src'), 'dir'),
    ]);
    const server = await startServer(root);
    t.after(server.close);
    const context = await browser.newContext();
    t.after(() => context.close());
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    let documents = 0;
    page.on('request', request => { if (request.resourceType() === 'document') documents++; });
    const url = server.origin + '/?view=lists#launch';
    await page.goto(url);
    await page.getByRole('heading', { name: 'Мои списки', exact: true }).waitFor();
    const entry = page.locator('script[type="module"][src]');
    assert.match(await entry.getAttribute('src') || '', /^\/assets\/previous\//);
    return { page, origin: server.origin, live, url, entry, documents: () => documents };
  }

  await t.test('retained chunks open an editor in the old tab while revalidation returns the new HTML', async t => {
    const { page, origin, live, entry, documents } = await openPrevious(t);
    const previousEntry = await entry.getAttribute('src');
    assert.ok(previousEntry);
    const oldHtml = await fetch(origin);
    const etag = oldHtml.headers.get('etag');
    assert.ok(etag);
    assert.ok((await oldHtml.text()).includes(previousEntry));

    await cp('dist', live, { recursive: true });
    for (const path of ['/', '/index.html']) {
      const html: Response = await fetch(origin + path, { headers: { 'If-None-Match': etag } });
      assert.equal(html.status, 200);
      assert.match(html.headers.get('cache-control') || '', /no-(?:cache|store)/);
      const body = await html.text();
      assert.match(body, /<script\b[^>]*src="\/assets\//);
      assert.ok(!body.includes(previousEntry));
    }

    const chunk = page.waitForResponse(response => response.url().includes('/assets/previous/') &&
      response.request().resourceType() === 'script');
    await page.getByRole('button', { name: 'Новый список' }).click();
    const retained = await chunk;
    assert.equal(retained.status(), 200);
    assert.match(retained.headers()['cache-control'], /immutable/);
    await page.locator('form#editor-form').getByLabel('Название').waitFor();
    assert.equal(documents(), 1);
  });

  await t.test('a missing lazy chunk reloads the current route once and a second failure leaves the page open', async t => {
    const { page, live, url, entry, documents } = await openPrevious(t);
    const previousEntry = await entry.getAttribute('src');
    await cp('dist', live, { recursive: true });
    await rm(join(live, 'assets/previous'), { recursive: true });

    const missing = page.waitForResponse(response => response.status() === 404 && response.url().includes('/assets/previous/'));
    await Promise.all([
      missing, page.waitForEvent('domcontentloaded'),
      page.getByRole('button', { name: 'Новый список' }).click(),
    ]);
    await page.getByRole('heading', { name: 'Мои списки', exact: true }).waitFor();
    assert.equal(page.url(), url);
    assert.notEqual(await entry.getAttribute('src'), previousEntry);
    assert.equal(documents(), 2);

    // Simulate a second incomplete deployment before the reload guard expires.
    await rm(join(live, 'assets'), { recursive: true });
    await page.getByRole('button', { name: 'Новый список' }).click();
    await page.getByText('Не удалось открыть окно. Попробуй ещё раз.').waitFor();
    assert.equal(documents(), 2);
    assert.equal(page.url(), url);
  });

  await t.test('an open editor keeps its draft and can save through a deployment', async t => {
    const { page, live, documents } = await openPrevious(t);
    await page.getByRole('button', { name: 'Новый список' }).click();
    const name = page.locator('form#editor-form').getByLabel('Название');
    const title = 'Черновик после обновления';
    await name.fill(title);
    await cp('dist', live, { recursive: true });
    await rm(join(live, 'assets/previous'), { recursive: true });
    // Chromium cannot trigger another editor import once its module is loaded.
    await page.evaluate(() => window.dispatchEvent(new Event('vite:preloadError', { cancelable: true })));
    assert.equal(await name.inputValue(), title);
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await page.getByRole('heading', { name: title, exact: true }).first().waitFor();
    assert.equal(documents(), 1);
    await page.reload();
    await page.getByRole('heading', { name: title, exact: true }).first().waitFor();
  });
});
