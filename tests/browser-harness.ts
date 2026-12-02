import { chromium } from 'playwright';
import type { BrowserContext, Page } from 'playwright';
import { initData } from './harness.ts';

type TelegramFixture = {
  platform: 'android' | 'ios' | 'web' | 'tdesktop';
  id: number;
  start?: string;
  version?: string;
  writeAccess?: 'allowed' | 'declined' | 'pending';
};

export function launchChromium() {
  return chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
}

export function mockTelegram(context: BrowserContext, fixture?: TelegramFixture) {
  return context.route('https://telegram.org/js/telegram-web-app.js*', async route => {
    const body = fixture ? createTelegramScript(fixture) : '';
    await route.fulfill({ contentType: 'application/javascript', body });
  });
}

export async function waitForTelegramBack(page: Page, visible: boolean) {
  await page.waitForFunction(expected => document.documentElement.dataset.telegramBack === String(expected), visible);
}

export async function pressTelegramBack(page: Page) {
  await waitForTelegramBack(page, true);
  await page.evaluate(() => window.dispatchEvent(new Event('press-telegram-back')));
}

function createTelegramScript({ platform, id, start = 'list_demo', version = '9.1', writeAccess }: TelegramFixture) {
  return `
    const calls = window.telegramCalls = [];
    const events = new EventTarget();
    const backEvents = new EventTarget();
    const root = document.documentElement;
    window.addEventListener('press-telegram-back', () => {
      if (root.dataset.telegramBack === 'true') backEvents.dispatchEvent(new Event('click'));
    });
    window.Telegram = { WebApp: {
      initData: ${JSON.stringify(initData(id, 'Тестовый гость', 0, start))},
      initDataUnsafe: {
        start_param: ${JSON.stringify(start)},
        user: { allows_write_to_pm: ${writeAccess === 'allowed'} },
      },
      version: ${JSON.stringify(version)},
      platform: ${JSON.stringify(platform)},
      colorScheme: 'light',
      isFullscreen: false,
      isVersionAtLeast: min => parseFloat(${JSON.stringify(version)}) >= parseFloat(min),
      ready: () => calls.push('ready'),
      ${writeAccess ? `requestWriteAccess(callback) {
        calls.push('requestWriteAccess');
        if (${writeAccess === 'declined'}) queueMicrotask(() => callback?.(false));
      },` : ''}
      expand: () => calls.push('expand'),
      requestFullscreen() {
        calls.push('fullscreen');
        this.isFullscreen = true;
        const styles = document.documentElement.style;
        styles.setProperty('--tg-safe-area-inset-top', '24px');
        styles.setProperty('--tg-content-safe-area-inset-top', '32px');
        styles.setProperty('--tg-safe-area-inset-bottom', '27px');
        events.dispatchEvent(new Event('fullscreenChanged'));
      },
      exitFullscreen: () => calls.push('exitFullscreen'),
      onEvent: events.addEventListener.bind(events), offEvent: events.removeEventListener.bind(events),
      setHeaderColor() {}, setBackgroundColor() {},
      BackButton: {
        onClick: handler => backEvents.addEventListener('click', handler),
        offClick: handler => backEvents.removeEventListener('click', handler),
        show() { root.dataset.telegramBack = 'true'; },
        hide() { root.dataset.telegramBack = 'false'; },
      },
    }};
  `;
}
