import { createHash } from 'node:crypto';

export interface TelegramClient {
  call<T>(method: string, args?: object | FormData): Promise<T>;
  download(path: string): Promise<Uint8Array>;
}

export function telegramClient(token: string, request: typeof fetch = fetch): TelegramClient {
  if (!/^[A-Za-z0-9_:-]+$/.test(token)) throw new Error('Invalid Telegram bot token.');

  async function send(endpoint: string, options: RequestInit = {}) {
    let response: Response;
    try {
      response = await request('https://api.telegram.org/' + endpoint, {
        ...options, redirect: 'error', signal: AbortSignal.timeout(60_000),
      });
    } catch {
      // fetch errors can contain the entire URL, including the token and Telegram file path.
      throw new Error('Telegram request failed.');
    }
    if (!response.ok) throw new Error('Telegram returned HTTP ' + response.status + '.');
    return response;
  }

  return {
    async call<T>(method: string, args: object | FormData = {}): Promise<T> {
      if (!/^[a-z][A-Za-z0-9]*$/.test(method)) throw new Error('Invalid Telegram method.');
      const options = args instanceof FormData ? { body: args } : {
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args),
      };
      const response = await send('bot' + token + '/' + method, { method: 'POST', ...options });
      const data = await response.json().catch(() => null) as { ok?: boolean; result?: T } | null;
      if (data?.ok !== true || data.result === undefined) throw new Error('Telegram returned an invalid or unsuccessful response.');
      return data.result;
    },
    async download(path: string) {
      if (!path.split('/').every(part => /^[\w.-]+$/.test(part) && part !== '.' && part !== '..')) {
        throw new Error('Invalid Telegram file path.');
      }
      const response = await send('file/bot' + token + '/' + path);
      try {
        return new Uint8Array(await response.arrayBuffer());
      } catch {
        throw new Error('Could not read the Telegram file.');
      }
    },
  };
}

const profileFields = {
  name: 'MyName',
  description: 'MyDescription',
  short_description: 'MyShortDescription',
} as const;
type ProfileField = keyof typeof profileFields;

const english = {
  name: 'IWant — Wishlists',
  description: 'Create a wishlist and share the link with friends. They can choose a gift and reserve it in Telegram.',
  short_description: 'Make a wishlist, share it with friends and let them reserve gifts.',
};
const russian = {
  name: 'IWant — Вишлисты',
  description: 'Собери вишлист и отправь ссылку друзьям. Они смогут выбрать и забронировать подарок в Telegram.',
  short_description: 'Собери вишлист и поделись им с друзьями, чтобы они могли забронировать подарки.',
};
export const telegramProfileCopy = { en: english, ru: russian } as const;
const locales = { default: english, ...telegramProfileCopy } as const;
type Locale = keyof typeof locales;
type MenuButton = { type: 'default' | 'commands' } | { type: 'web_app'; text: string; web_app: { url: string } };
type Change = {
  resource: 'telegram-profile';
  field: ProfileField;
  locale: Locale;
  from: string;
  to: string;
} | {
  resource: 'telegram-menu';
  field: 'default';
  from: MenuButton;
  to: MenuButton;
};

export interface TelegramInspection {
  bot: { id: number; username: string; hasMainApp: boolean };
  changes: Change[];
  state: { publicUrl: string; currentMenuDigest?: string };
}

function checkPublicUrl(value: string) {
  const url = URL.canParse(value) ? new URL(value) : null;
  if (!url || !/^https:\/\/[^\s/?#\\@]+\/?$/i.test(value) || url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('Telegram Mini App URL must be an HTTPS origin without a path, credentials, query or fragment.');
  }
}

function readMenu(menu: MenuButton): MenuButton {
  if (menu?.type === 'default' || menu?.type === 'commands') return { type: menu.type };
  if (menu?.type === 'web_app' && typeof menu.text === 'string' && typeof menu.web_app?.url === 'string') {
    return { type: 'web_app', text: menu.text, web_app: { url: menu.web_app.url } };
  }
  throw new Error('Telegram returned an invalid menu button.');
}

function describeMenu(menu: MenuButton) {
  if (menu.type !== 'web_app') return menu;
  const raw = menu.web_app.url;
  const url = URL.canParse(raw) ? new URL(raw) : null;
  if (url?.protocol === 'https:' && (raw === url.origin || raw === url.origin + '/')) return menu;
  const display = url && ['http:', 'https:'].includes(url.protocol) ? url.origin + '/…' : '<redacted>';
  return { ...menu, web_app: { url: display } };
}

export async function inspectTelegram(client: TelegramClient, username: string, publicUrl: string): Promise<TelegramInspection> {
  checkPublicUrl(publicUrl);
  const me = await client.call<{ id: number; username: string; is_bot: boolean; has_main_web_app?: boolean }>('getMe');
  if (!me?.is_bot || !Number.isSafeInteger(me.id) || me.id <= 0 || !/^[A-Za-z0-9_]+$/.test(username)
      || typeof me.username !== 'string' || me.username.toLowerCase() !== username.toLowerCase()) {
    throw new Error('Telegram token does not identify the configured bot.');
  }
  const changes: Change[] = [];
  for (const locale of Object.keys(locales) as Locale[]) {
    const language_code = locale === 'default' ? '' : locale;
    for (const field of Object.keys(profileFields) as ProfileField[]) {
      const result = await client.call<Partial<Record<ProfileField, string>>>('get' + profileFields[field], { language_code });
      const current = result?.[field];
      if (typeof current !== 'string') throw new Error('Telegram returned incomplete bot profile data.');
      const desired = locales[locale][field];
      if (current !== desired) changes.push({ resource: 'telegram-profile', field, locale, from: current, to: desired });
    }
  }
  const menu = readMenu(await client.call<MenuButton>('getChatMenuButton'));
  const state: TelegramInspection['state'] = { publicUrl };
  if (menu.type !== 'web_app' || menu.text !== 'IWant' || menu.web_app.url.replace(/\/$/, '') !== publicUrl.replace(/\/$/, '')) {
    const from = describeMenu(menu);
    if (from !== menu && menu.type === 'web_app') {
      state.currentMenuDigest = createHash('sha256').update(menu.web_app.url).digest('hex');
    }
    changes.push({ resource: 'telegram-menu', field: 'default', from,
      to: { type: 'web_app', text: 'IWant', web_app: { url: publicUrl } } });
  }
  return { bot: { id: me.id, username: me.username, hasMainApp: me.has_main_web_app === true }, changes, state };
}

export async function applyTelegram(client: TelegramClient, inspection: TelegramInspection) {
  for (const change of inspection.changes) {
    const success = change.resource === 'telegram-menu'
      ? await client.call('setChatMenuButton', { menu_button: change.to })
      : await client.call('set' + profileFields[change.field], {
        language_code: change.locale === 'default' ? '' : change.locale, [change.field]: change.to,
      });
    if (success !== true) throw new Error('Telegram did not confirm the bot settings update.');
  }
}
