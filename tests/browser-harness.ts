import { chromium } from 'playwright';
import type { BrowserContext } from 'playwright';
import { initData } from './harness.ts';

type TelegramFixture = {
  platform: 'android' | 'ios' | 'web' | 'tdesktop';
  id: number;
  start?: string;
  version?: string;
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

function createTelegramScript({ platform, id, start = 'list_demo', version = '9.1' }: TelegramFixture) {
  return `
    const calls = window.telegramCalls = [];
    window.Telegram = { WebApp: {
      initData: ${JSON.stringify(initData(id, 'Тестовый гость', 0, start))},
      initDataUnsafe: { start_param: ${JSON.stringify(start)} },
      version: ${JSON.stringify(version)},
      platform: ${JSON.stringify(platform)},
      colorScheme: 'light',
      isVersionAtLeast: min => parseFloat(${JSON.stringify(version)}) >= parseFloat(min),
      ready: () => calls.push('ready'),
      expand: () => calls.push('expand'),
      requestFullscreen: () => calls.push('fullscreen'),
      exitFullscreen: () => calls.push('exitFullscreen'),
      onEvent() {}, offEvent() {}, setHeaderColor() {}, setBackgroundColor() {},
      BackButton: { onClick() {}, offClick() {}, show() {}, hide() {} },
    }};
  `;
}
