interface TelegramBackButton {
  onClick(callback: () => void): void;
  offClick(callback: () => void): void;
  show(): void;
  hide(): void;
}

interface TelegramEndpointError extends Error {
  status?: number;
  parameters?: { status?: number };
}

type Insets = Partial<Record<'top' | 'right' | 'bottom' | 'left', number>>;
type ChromeEvent = 'themeChanged' | 'fullscreenChanged' | 'safeAreaChanged' | 'contentSafeAreaChanged';

interface TelegramWebApp {
  initData: string;
  initDataUnsafe?: { start_param?: string; user?: { allows_write_to_pm?: boolean } };
  platform?: string;
  colorScheme?: 'light' | 'dark';
  isFullscreen?: boolean;
  safeAreaInset?: Insets;
  contentSafeAreaInset?: Insets;
  BackButton?: TelegramBackButton;
  HapticFeedback?: { selectionChanged(): void };
  Serverless?: {
    call(name: string, input: object, callback: (error: TelegramEndpointError | null, result: unknown) => void): void;
  };
  ready(): void;
  expand(): void;
  onEvent(event: ChromeEvent, callback: () => void): void;
  offEvent(event: ChromeEvent, callback: () => void): void;
  isVersionAtLeast?(version: string): boolean;
  setHeaderColor?(color: string): void;
  setBackgroundColor?(color: string): void;
  requestFullscreen?(): void;
  requestWriteAccess?(): void;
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

export function getTelegramSdk() {
  return sdk;
}

let writeAccessRequested = false;

export function requestBotWriteAccess() {
  if (!inTelegram || writeAccessRequested || telegram?.initDataUnsafe?.user?.allows_write_to_pm) return;
  if (!telegram?.isVersionAtLeast?.('6.9') || !telegram.requestWriteAccess) return;

  writeAccessRequested = true;
  try {
    telegram.requestWriteAccess();
  } catch {
    // Some clients reject a native dialog while another one is open.
  }
}

export function initTelegram(onReady: (backButton: TelegramBackButton | undefined) => void) {
  let disposed = false;
  let cleanup: (() => void) | undefined;
  const root = document.documentElement;
  const themeColor = root.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  const systemTheme = matchMedia('(prefers-color-scheme: dark)');
  const updateTheme = () => {
    const app = inTelegram ? telegram : undefined;
    root.dataset.theme = app?.colorScheme ?? (systemTheme.matches ? 'dark' : 'light');
    const color = getComputedStyle(root).getPropertyValue('--canvas').trim();
    if (!/^#[0-9a-f]{6}$/i.test(color)) return;
    if (themeColor) themeColor.content = color;
    if (app?.isVersionAtLeast?.('6.9')) {
      app.setHeaderColor?.(color);
      app.setBackgroundColor?.(color);
    }
  };
  updateTheme();
  systemTheme.addEventListener('change', updateTheme);
  window.addEventListener('iwant:appearancechange', updateTheme);

  if (inTelegram) void sdk.then(app => {
    if (disposed || !app) return;
    const updateChrome = () => {
      root.classList.toggle('tg-fullscreen', Boolean(app.isFullscreen));
      for (const side of ['top', 'right', 'bottom', 'left'] as const) {
        const safe = app.safeAreaInset?.[side];
        const content = app.contentSafeAreaInset?.[side];
        if (safe !== undefined) root.style.setProperty('--tg-safe-area-inset-' + side, safe + 'px');
        if (content !== undefined) root.style.setProperty('--tg-content-safe-area-inset-' + side, content + 'px');
      }
    };
    const chromeEvents = ['fullscreenChanged', 'safeAreaChanged', 'contentSafeAreaChanged'] as const;

    updateTheme();
    app.ready();
    app.onEvent('themeChanged', updateTheme);
    for (const event of chromeEvents) app.onEvent(event, updateChrome);
    updateChrome();

    if (app.platform && ['android', 'android_x', 'ios'].includes(app.platform)) {
      app.expand();
      if (app.isVersionAtLeast?.('8.0') && !app.isFullscreen) app.requestFullscreen?.();
    } else if (app.isFullscreen && app.isVersionAtLeast?.('8.0')) {
      app.exitFullscreen?.();
    }

    onReady(app.isVersionAtLeast?.('6.1') === false ? undefined : app.BackButton);
    cleanup = () => {
      app.offEvent('themeChanged', updateTheme);
      for (const event of chromeEvents) app.offEvent(event, updateChrome);
    };
  });

  return () => {
    disposed = true;
    systemTheme.removeEventListener('change', updateTheme);
    window.removeEventListener('iwant:appearancechange', updateTheme);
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
  if (botUsername) return `https://t.me/${botUsername}?startapp=list_${id}`;
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set('list', id);
  return url.href;
}

export type { TelegramBackButton };
