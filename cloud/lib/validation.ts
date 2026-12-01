import { EndpointError } from 'sdk';

export type Fields = Record<string, unknown>;
export interface Actor { id: string; label: string }
export interface InvocationContext {
  initData?: { user?: { id?: unknown; first_name?: unknown; last_name?: unknown; username?: unknown } };
  loadSignedAvatar?: () => Promise<Uint8Array | undefined>;
}

export function fail(status: number, message: string): never {
  throw new EndpointError(message, { status });
}

export function fields(value: unknown): Fields {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'Нужен объект JSON.');
  return value as Fields;
}

export function verifiedActorId(ctx?: InvocationContext): string {
  const id = ctx?.initData?.user?.id;
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
    fail(401, 'Открой приложение заново в Telegram.');
  }
  return 'telegram:' + id;
}

export function verifiedActor(ctx?: InvocationContext): Actor {
  const id = verifiedActorId(ctx);
  const user = ctx?.initData?.user;
  const name = [user?.first_name, user?.last_name].filter(part => typeof part === 'string').join(' ').trim();
  const handle = typeof user?.username === 'string' && user.username ? '@' + user.username : '';
  return { id, label: (name || handle || 'Пользователь Telegram').slice(0, 120) };
}

export function field(input: unknown, limit: number, required = false): string {
  const value = typeof input === 'string' ? input.trim() : '';
  if (value.length > limit) fail(400, `Максимум ${limit} символов в поле.`);
  if (required && !value) fail(400, 'Введи название.');
  return value;
}

export function webUrl(input: unknown): string {
  const value = field(input, 2000);
  if (!value) return '';
  // Links open in the Mini App browser. Permit HTTP(S) with a host, never credentials.
  const authority = /^https?:\/\/([^/?#]+)(?:[/?#]|$)/i.exec(value)?.[1];
  if (!authority || !/^(?:\[[0-9a-f:]+\]|[^:\s@\\]+)(?::[0-9]{1,5})?$/i.test(authority) ||
      /[\u0000-\u0020\\]/.test(value) || Number(/:(\d+)$/.exec(authority)?.[1] || 0) > 65535) {
    fail(400, 'Введи полную ссылку с https:// или http://.');
  }
  return value;
}

export function calendarDate(input: unknown): string {
  if (input === undefined || input === '') return '';
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input)) {
    const parsed = new Date(input);
    if (Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === input) return input;
  }
  return fail(400, 'Укажи дату в формате ГГГГ-ММ-ДД.');
}
