import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'vite';
import { launchChromium } from './browser-harness.ts';

declare global {
  interface Window {
    router: typeof import('../src/app/navigation.ts');
    layers: number;
    popped: number;
  }
}

test('Telegram parents, browser history, and transient sheets share the launch root', async t => {
  const server = await createServer({
    configFile: false, logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, hmr: false },
    optimizeDeps: { noDiscovery: true },
  });
  await server.listen();
  t.after(() => server.close());
  const browser = await launchChromium();
  t.after(() => browser.close());

  async function open(query = '') {
    const page = await browser.newPage();
    await page.route('**/router-harness*', route => route.fulfill({
      contentType: 'text/html', body: '<!doctype html><title>Navigation</title>',
    }));
    await page.addInitScript(() => window.addEventListener('DOMContentLoaded', async () => {
      const path = '/src/app/navigation.ts';
      window.router = await import(path);
      window.router.initNavigation();
      window.layers = 0;
      window.popped = 0;
      window.addEventListener('popstate', () => {
        if (!window.router.handleLayerPop(() => {
          window.layers--;
          window.router.syncBackLayer(window.layers > 0);
        })) window.popped++;
      });
    }));
    await page.goto(server.resolvedUrls!.local[0] + 'router-harness' + query);
    await page.waitForFunction(() => Boolean(window.router));
    return page;
  }

  await t.test('normal launch returns detail and history to list, then My Lists, without adding entries', async () => {
    const page = await open();
    try {
      assert.equal(await page.evaluate(() => window.router.backAction(window.router.readRoute())), 'close');
      const initial = await page.evaluate(() => history.length);
      await page.evaluate(() => {
        window.router.pushRoute('demo', 'list');
        window.router.pushRoute('demo', 'detail', 'gift');
        window.router.pushRoute('demo', 'detail', 'gift');
      });
      assert.equal(await page.evaluate(() => history.length), initial + 2);
      assert.equal(new URL(page.url()).searchParams.get('wish'), 'gift');
      await page.evaluate(() => { window.router.backRoute(); window.router.backRoute(); });
      await page.waitForFunction(() => window.popped === 1);
      assert.deepEqual(await page.evaluate(() => window.router.readRoute()), { view: 'list', id: 'demo' });
      await page.evaluate(() => window.router.pushRoute('demo', 'history'));
      await page.goBack();
      await page.waitForFunction(() => window.popped === 2);
      await page.evaluate(() => window.router.backRoute());
      await page.waitForFunction(() => window.popped === 3);
      assert.deepEqual(await page.evaluate(() => window.router.readRoute()), { view: 'lists' });
      assert.equal(await page.evaluate(() => window.router.backAction(window.router.readRoute())), 'close');
    } finally { await page.close(); }
  });

  await t.test('direct wish and Telegram launch parameters survive reload and Back to the shared list', async () => {
    const page = await open('?tgWebAppStartParam=list_example&wish=gift&design=glam#fragment');
    try {
      assert.deepEqual(await page.evaluate(() => window.router.readRoute()), { view: 'detail', id: 'example', wishId: 'gift' });
      await page.reload();
      await page.waitForFunction(() => Boolean(window.router));
      await page.goBack();
      await page.waitForFunction(() => window.popped === 1);
      assert.deepEqual(await page.evaluate(() => window.router.readRoute()), { view: 'list', id: 'example' });
      assert.equal(await page.evaluate(() => window.router.backAction(window.router.readRoute())), 'close');
      assert.equal(new URL(page.url()).searchParams.get('tgWebAppStartParam'), 'list_example');
      assert.equal(new URL(page.url()).searchParams.get('design'), 'glam');
      assert.equal(new URL(page.url()).hash, '#fragment');
    } finally { await page.close(); }
  });

  await t.test('browser Back closes nested confirmations before the form, even at the shared root', async () => {
    const page = await open('?list=example');
    try {
      const actions = await page.evaluate(() => {
        window.layers = 2;
        window.router.syncBackLayer(true);
        const route = window.router.readRoute();
        return [
          window.router.backAction(route, { overlay: true, ordering: true }),
          window.router.backAction(route, { ordering: true }),
        ];
      });
      assert.deepEqual(actions, ['overlay', 'ordering']);
      await page.goBack();
      await page.waitForFunction(() => window.layers === 1 && history.state.iwantNavigation.layer);
      await page.goBack();
      await page.waitForFunction(() => window.layers === 0 && !history.state.iwantNavigation.layer);
      assert.equal(await page.evaluate(() => window.popped), 0);
      assert.deepEqual(await page.evaluate(() => window.router.readRoute()), { view: 'list', id: 'example' });
    } finally { await page.close(); }
  });

  await t.test('Telegram inset and fullscreen events update the CSS until teardown', async () => {
    const page = await open();
    try {
      const result = await page.evaluate(async () => {
        const events = new EventTarget();
        const calls: string[] = [];
        const app = {
          initData: 'test', platform: 'ios', isFullscreen: false,
          safeAreaInset: { top: 24 }, contentSafeAreaInset: { top: 32 },
          ready() {}, expand() { calls.push('expand'); }, isVersionAtLeast: () => true,
          requestFullscreen() {
            calls.push('requestFullscreen');
            this.isFullscreen = true;
            events.dispatchEvent(new Event('fullscreenChanged'));
          },
          exitFullscreen() {
            calls.push('exitFullscreen');
            this.isFullscreen = false;
            events.dispatchEvent(new Event('fullscreenChanged'));
          },
          onEvent: events.addEventListener.bind(events), offEvent: events.removeEventListener.bind(events),
        };
        window.Telegram = { WebApp: app };
        const url = '/src/platform/telegram.ts?telegramFixture';
        const { initTelegram, shareUrl }: typeof import('../src/platform/telegram.ts') = await import(url);
        const root = document.documentElement;
        const stopMobile = initTelegram(() => {});
        await Promise.resolve();
        const mobile = root.classList.contains('tg-fullscreen');
        const top = root.style.getPropertyValue('--tg-safe-area-inset-top');
        app.contentSafeAreaInset.top = 44;
        events.dispatchEvent(new Event('contentSafeAreaChanged'));
        const controls = root.style.getPropertyValue('--tg-content-safe-area-inset-top');
        stopMobile();
        app.safeAreaInset.top = 12;
        events.dispatchEvent(new Event('safeAreaChanged'));
        const afterCleanup = root.style.getPropertyValue('--tg-safe-area-inset-top');
        app.platform = 'tdesktop';
        const stopDesktop = initTelegram(() => {});
        await Promise.resolve();
        const desktop = root.classList.contains('tg-fullscreen');
        stopDesktop();
        return { calls, mobile, desktop, top, controls, afterCleanup, link: shareUrl('demo', 'wishbot') };
      });
      assert.deepEqual(result, {
        calls: ['expand', 'requestFullscreen', 'exitFullscreen'], mobile: true, desktop: false,
        top: '24px', controls: '44px', afterCleanup: '24px', link: 'https://t.me/wishbot?startapp=list_demo',
      });
    } finally { await page.close(); }
  });

  await t.test('a submitted sheet becomes its destination and cannot reappear on Back', async () => {
    const page = await open();
    try {
      const initial = await page.evaluate(() => history.length);
      await page.evaluate(() => {
        window.router.syncBackLayer(true);
        window.router.pushRoute('new-list', 'list');
        window.router.syncBackLayer(false);
      });
      assert.equal(await page.evaluate(() => history.length), initial + 1);
      await page.goBack();
      await page.waitForFunction(() => window.popped === 1);
      assert.deepEqual(await page.evaluate(() => window.router.readRoute()), { view: 'lists' });
    } finally { await page.close(); }
  });
});
