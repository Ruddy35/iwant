import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Page } from 'playwright';
import { launchChromium, mockTelegram, pressTelegramBack, waitForTelegramBack } from './browser-harness.ts';
import { createClient, initData, seedTelegramId, startServer } from './harness.ts';

const id = 890195;
const prompt = 'requestWriteAccess';
type TelegramTestWindow = Window & { telegramCalls?: string[] };

async function startupCalls(page: Page) {
  await page.getByRole('heading', { name: 'Новоселье', exact: true }).waitFor();
  await page.waitForFunction(() =>
    (window as TelegramTestWindow).telegramCalls?.includes('ready'));
  return page.evaluate(() => (window as TelegramTestWindow).telegramCalls);
}

test('the Telegram startup requests native bot write access only when available and needed', async t => {
  const server = await startServer();
  t.after(server.close);
  const browser = await launchChromium();
  t.after(() => browser.close());
  const url = `${server.origin}/#tgWebAppData=${encodeURIComponent(initData(id, 'Тестовый гость', 0, 'list_example'))}`;

  await t.test('navigation remains available while the popup is pending', async () => {
    const context = await browser.newContext();
    try {
      await mockTelegram(context, { platform: 'android', id, start: 'list_example', version: '6.9', writeAccess: 'pending' });
      const page = await context.newPage();
      await page.goto(url);
      assert.deepEqual(await startupCalls(page), ['ready', 'expand', prompt]);
      await page.getByRole('link', { name: /Камера моментальной печати/ }).click();
      await page.getByRole('heading', { name: 'Камера моментальной печати', exact: true }).waitFor();
      await pressTelegramBack(page);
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
        await mockTelegram(context, { platform: 'web', id, start: 'list_example', version: sample.version, writeAccess: sample.writeAccess });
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

test('the native Telegram back button closes each layer before navigating to My Lists', async t => {
  const server = await startServer();
  t.after(server.close);
  const browser = await launchChromium();
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  await mockTelegram(context, { platform: 'android', id: seedTelegramId, start: '', version: '9.1' });
  const signedData = initData(seedTelegramId);
  const owner = createClient(server.origin, signedData);
  const list = await owner.json<{ id: string }>('/lists', 'POST', { title: 'Подарки для проверки' }, 201);
  const first = 'Набор бокалов';
  const second = 'Пластинка';
  for (const title of [first, second]) {
    await owner.json(`/lists/${list.id}/wishes`, 'POST', { title, image: '/demo/watch.webp' });
  }

  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.goto(`${server.origin}/#tgWebAppData=${encodeURIComponent(signedData)}`);
  const myLists = page.getByRole('heading', { name: 'Мои списки', exact: true });
  await myLists.waitFor();
  await waitForTelegramBack(page, false);
  await page.getByRole('button', { name: 'Новый список' }).click();
  const form = page.locator('form#editor-form');
  await form.getByLabel('Название').fill('Черновик списка');
  await pressTelegramBack(page);
  await myLists.waitFor();
  await waitForTelegramBack(page, false);

  await page.getByRole('link', { name: /Подарки для проверки/ }).click();
  const title = page.getByRole('heading', { name: 'Подарки для проверки', exact: true });
  await title.waitFor();
  await waitForTelegramBack(page, true);

  await page.getByRole('button', { name: 'Порядок', exact: true }).click();
  const order = () => page.getByRole('list', { name: 'Желания' }).locator('.gift-title').allTextContents();
  const original = await order();
  assert.equal(original.length, 2);
  await page.getByRole('button', { name: 'Выше: ' + original[1] }).click();
  assert.deepEqual(await order(), [...original].reverse());
  await pressTelegramBack(page);
  await page.getByRole('button', { name: 'Порядок', exact: true }).waitFor();
  assert.deepEqual(await order(), original);

  await page.getByRole('button', { name: 'Действия: ' + first }).click();
  const menu = page.getByRole('dialog', { name: first });
  await menu.waitFor();
  await pressTelegramBack(page);
  await menu.waitFor({ state: 'hidden' });
  await title.waitFor();

  await page.getByRole('link', { name: new RegExp(first) }).click();
  const detail = page.getByRole('heading', { name: first, exact: true });
  await detail.waitFor();
  await page.getByRole('button', { name: 'Изменить желание', exact: true }).click();
  const name = form.getByLabel('Название');
  await name.fill('Черновик желания');
  await form.getByRole('button', { name: 'Удалить желание' }).click();
  const confirmation = page.getByRole('dialog', { name: 'Удалить желание?' });
  await confirmation.waitFor();
  await pressTelegramBack(page);
  await confirmation.waitFor({ state: 'hidden' });
  assert.equal(await name.inputValue(), 'Черновик желания');
  await pressTelegramBack(page);
  await detail.waitFor();
  await pressTelegramBack(page);
  await title.waitFor();
  await pressTelegramBack(page);
  await myLists.waitFor();
  await waitForTelegramBack(page, false);
  assert.deepEqual(pageErrors, []);
});
