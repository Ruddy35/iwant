import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Page } from 'playwright';
import { launchChromium, mockTelegram } from './browser-harness.ts';
import { initData, startServer } from './harness.ts';

const id = 890195;
const prompt = 'requestWriteAccess';
type TelegramTestWindow = Window & { telegramCalls?: string[] };

async function startupCalls(page: Page) {
  await page.getByRole('heading', { name: 'Моя обсессия', exact: true }).waitFor();
  await page.waitForFunction(() =>
    (window as TelegramTestWindow).telegramCalls?.includes('ready'));
  return page.evaluate(() => (window as TelegramTestWindow).telegramCalls);
}

test('the Telegram startup requests native bot write access only when available and needed', async t => {
  const server = await startServer();
  t.after(server.close);
  const browser = await launchChromium();
  t.after(() => browser.close());
  const url = `${server.origin}/#tgWebAppData=${encodeURIComponent(initData(id, 'Тестовый гость', 0, 'list_demo'))}`;

  await t.test('navigation remains available while the popup is pending', async () => {
    const context = await browser.newContext();
    try {
      await mockTelegram(context, { platform: 'android', id, version: '6.9', writeAccess: 'pending' });
      const page = await context.newPage();
      await page.goto(url);
      assert.deepEqual(await startupCalls(page), ['ready', 'expand', prompt]);
      await page.getByRole('button', { name: 'Мои списки', exact: true }).click();
      await page.getByRole('heading', { name: 'Мои списки', exact: true }).waitFor();
      await page.getByRole('button', { name: 'Вишлист', exact: true }).click();
      assert.deepEqual(await startupCalls(page), ['ready', 'expand', prompt]);
    } finally {
      await context.close();
    }
  });

  for (const sample of [
    { name: 'a decline does not block startup or future launches', version: '9.1', writeAccess: 'declined', expected: true },
    { name: 'already granted access needs no popup', version: '9.1', writeAccess: 'allowed', expected: false },
    { name: 'clients below 6.9 need no popup', version: '6.8', writeAccess: 'pending', expected: false },
    { name: 'clients missing the method need no popup', version: '9.1', writeAccess: undefined, expected: false },
  ] as const) {
    await t.test(sample.name, async () => {
      const context = await browser.newContext();
      try {
        await mockTelegram(context, { platform: 'web', id, version: sample.version, writeAccess: sample.writeAccess });
        const page = await context.newPage();
        await page.goto(url);
        assert.deepEqual(await startupCalls(page), sample.expected ? ['ready', prompt] : ['ready']);
        if (sample.expected) {
          await page.reload();
          assert.deepEqual(await startupCalls(page), ['ready', prompt]);
        }
      } finally {
        await context.close();
      }
    });
  }
});
