import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Page } from 'playwright';
import type { Wishlist } from '../src/shared/types.ts';
import { launchChromium, mockTelegram, pressTelegramBack } from './browser-harness.ts';
import { createClient, initData, startServer } from './harness.ts';

async function assertViewportFits(page: Page) {
  const { clientWidth, scrollWidth } = await page.locator('.viewport').evaluate(element => ({
    clientWidth: element.clientWidth, scrollWidth: element.scrollWidth,
  }));
  assert.ok(scrollWidth <= clientWidth + 1, `Content needs ${scrollWidth}px in a ${clientWidth}px viewport`);
}

test('both designs wrap long gift text and reveal title validation above the mobile action bar', async t => {
  const server = await startServer();
  t.after(server.close);
  const browser = await launchChromium();
  t.after(() => browser.close());

  const ownerId = 890240;
  const auth = initData(ownerId);
  const client = createClient(server.origin, auth);
  const list = await client.json<Wishlist>('/lists', 'POST', { title: 'День рождения' }, 201);
  const giftTitle = 'Мольберт';
  const price = '9'.repeat(45) + ' ₽';
  const note = 'К'.repeat(150);
  await client.json(`/lists/${list.id}/wishes`, 'POST', { title: giftTitle, price, note });

  for (const design of ['glam', 'brut']) {
    await t.test(design, async () => {
      const context = await browser.newContext({
        viewport: { width: 320, height: 640 },
        isMobile: true,
        hasTouch: true,
        reducedMotion: 'reduce',
      });
      try {
        await mockTelegram(context, { platform: 'android', id: ownerId, start: '' });
        const page = await context.newPage();
        await page.goto(`${server.origin}/?design=${design}&list=${list.id}#tgWebAppData=${encodeURIComponent(auth)}`);
        await page.locator('html.tg-fullscreen').waitFor();
        const gift = page.getByRole('link', { name: new RegExp(giftTitle) });
        await gift.waitFor();
        await page.evaluate(() => document.fonts.ready);
        await assertViewportFits(page);

        await gift.click();
        await page.getByRole('heading', { name: giftTitle }).waitFor();
        await page.getByText(note, { exact: true }).waitFor();
        await assertViewportFits(page);

        await pressTelegramBack(page);
        await page.getByRole('button', { name: 'Добавить желание' }).click();
        await page.getByRole('button', { name: 'Сохранить' }).click();
        const error = page.getByText('Без названия не сохранить', { exact: true });
        await error.waitFor();
        assert.ok(await error.evaluate(element => {
          const bounds = element.getBoundingClientRect();
          const hit = document.elementFromPoint(bounds.left + 4, bounds.top + bounds.height / 2);
          return element.contains(hit);
        }), 'The sticky action bar covers the title validation message');
      } finally {
        await context.close();
      }
    });
  }
});
