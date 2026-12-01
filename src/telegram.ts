interface TelegramBackButton {
  onClick(callback: () => void): void;
  offClick(callback: () => void): void;
  show(): void;
  hide(): void;
}

interface TelegramWebApp {
  initData: string;
  initDataUnsafe?: { start_param?: string };
  platform?: string;
  colorScheme?: 'light' | 'dark';
  isFullscreen?: boolean;
  BackButton?: TelegramBackButton;
  HapticFeedback?: { selectionChanged(): void };
  ready(): void;
  expand(): void;
  onEvent(event: 'themeChanged' | 'fullscreenChanged', callback: () => void): void;
  offEvent(event: 'themeChanged' | 'fullscreenChanged', callback: () => void): void;
  isVersionAtLeast?(version: string): boolean;
  setHeaderColor?(color: string): void;
  setBackgroundColor?(color: string): void;
  requestFullscreen?(): void;
  exitFullscreen?(): void;
  openLink?(url: string): void;
  openTelegramLink?(url: string): void;
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

function launchParams() {
  const hash = location.hash.slice(1);
  const query = new URLSearchParams(hash.slice(hash.indexOf('?') + 1));
  if (query.has('tgWebAppData')) return query;

  // The official SDK preserves launch data when a WebView reloads without its fragment.
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem('__telegram__initParams') || 'null');
    if (saved && typeof saved === 'object' && 'tgWebAppData' in saved && typeof saved.tgWebAppData === 'string') {
      query.set('tgWebAppData', saved.tgWebAppData);
    }
  } catch {
    // Storage can be unavailable in a restricted WebView.
  }
  return query;
}

export let telegram = window.Telegram?.WebApp;
export const telegramInitData = telegram?.initData || launchParams().get('tgWebAppData') || '';
export const inTelegram = Boolean(telegramInitData);
export const telegramStartParam = telegram?.initDataUnsafe?.start_param
  || new URLSearchParams(telegramInitData).get('start_param') || '';

function loadSdk(): Promise<TelegramWebApp | undefined> {
  if (telegram || !inTelegram) return Promise.resolve(telegram);
  return new Promise(resolve => {
    const script = document.createElement('script');
    script.src = 'https://telegram.org/js/telegram-web-app.js?65';
    script.async = true;
    script.onload = () => resolve(telegram = window.Telegram?.WebApp);
    script.onerror = () => resolve(undefined);
    document.head.append(script);
  });
}

// Signed launch data powers the API immediately, while the SDK opens the native controls.
const sdk = loadSdk();

export function initTelegram(onReady: (backButton: TelegramBackButton | undefined) => void) {
  let disposed = false;
  let cleanup: (() => void) | undefined;

  if (inTelegram) void sdk.then(app => {
    if (disposed || !app) return;
    const root = document.documentElement;
    const themeColor = root.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const updateTheme = () => {
      const theme = app.colorScheme || 'light';
      root.dataset.theme = theme;
      const color = theme === 'dark' ? '#171811' : '#f7f7f2';
      if (themeColor) themeColor.content = color;
      if (app.isVersionAtLeast?.('6.9')) {
        app.setHeaderColor?.(color);
        app.setBackgroundColor?.(color);
      }
    };
    const updateFullscreen = () => root.classList.toggle('tg-fullscreen', Boolean(app.isFullscreen));

    updateTheme();
    app.ready();
    app.onEvent('themeChanged', updateTheme);
    app.onEvent('fullscreenChanged', updateFullscreen);
    updateFullscreen();

    if (app.platform && ['android', 'android_x', 'ios'].includes(app.platform)) {
      app.expand();
      if (app.isVersionAtLeast?.('8.0') && !app.isFullscreen) app.requestFullscreen?.();
    } else if (app.isFullscreen && app.isVersionAtLeast?.('8.0')) {
      app.exitFullscreen?.();
    }

    onReady(app.BackButton);
    cleanup = () => {
      app.offEvent('themeChanged', updateTheme);
      app.offEvent('fullscreenChanged', updateFullscreen);
    };
  });

  return () => {
    disposed = true;
    cleanup?.();
  };
}

export function haptic() {
  if (inTelegram) telegram?.HapticFeedback?.selectionChanged();
}

export function openExternal(event: MouseEvent, url: string) {
  if (!inTelegram || !telegram?.openLink) return;
  event.preventDefault();
  telegram.openLink(url);
}

export function shareUrl(id: string, botUsername: string) {
  if (botUsername) return `https://t.me/${botUsername}?startapp=list_${id}&mode=compact`;
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set('list', id);
  return url.href;
}

export async function api<T = unknown>(
  path: string,
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE' = 'GET',
  data?: object,
  signal?: AbortSignal,
): Promise<T> {
  const headers: Record<string, string> = {};
  if (telegramInitData) headers['X-Telegram-Init-Data'] = telegramInitData;
  if (data) headers['Content-Type'] = 'application/json';
  const response = await fetch(`/api${path}`, {
    method,
    headers,
    body: data && JSON.stringify(data),
    signal,
    keepalive: path.endsWith('/outbound'),
  });
  if (!response.ok) {
    const error: { message?: string } = await response.json().catch(() => ({}));
    throw new Error(error?.message || 'Не удалось связаться с приложением. Попробуй ещё раз.');
  }
  return response.json() as Promise<T>;
}

export type { TelegramBackButton };
