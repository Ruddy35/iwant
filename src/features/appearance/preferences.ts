import { telegramInitData } from '../../platform/telegram.ts';

export const layouts = [
  { id: 'editorial', label: 'Журнал' },
  { id: 'gallery', label: 'Галерея' },
  { id: 'compact', label: 'Каталог' },
] as const;

export const palettes = [
  { id: 'rose', label: 'Розовый гламур', identity: 'Женщина' },
  { id: 'blue', label: 'Синий брутализм', identity: 'Мужчина' },
] as const;

export type Look = typeof layouts[number]['id'];
export type Tone = typeof palettes[number]['id'];

export interface Appearance {
  look: Look;
  tone: Tone | null;
}

export interface AppearanceStatus extends Appearance {
  autoAvailable: boolean;
}

export const appearanceEvent = 'iwant:appearancechange';

function storageKey() {
  try {
    const user: unknown = JSON.parse(new URLSearchParams(telegramInitData).get('user') || 'null');
    if (user && typeof user === 'object' && 'id' in user && typeof user.id === 'number'
      && Number.isSafeInteger(user.id) && user.id > 0) return `iwant:appearance:${user.id}`;
  } catch {}
  return 'iwant:appearance';
}

function isLook(value: unknown): value is Look {
  return layouts.some(layout => layout.id === value);
}

function isTone(value: unknown): value is Tone {
  return palettes.some(palette => palette.id === value);
}

export function readAppearance() {
  const params = new URLSearchParams(location.search);
  const tone = params.get('tone');
  const look = params.get('look');
  const override = isTone(tone) || isLook(look);
  let saved: Partial<Appearance> = {};
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey()) || '{}');
    if (value && typeof value === 'object') saved = value;
  } catch {}

  const appearance: Appearance = {
    look: isLook(look) ? look : isLook(saved.look) ? saved.look : 'editorial',
    tone: isTone(tone) ? tone : isTone(saved.tone) ? saved.tone : null,
  };
  return { appearance, override };
}

export function applyAppearance({ look, tone }: Appearance) {
  const root = document.documentElement;
  root.dataset.look = look;
  root.dataset.tone = tone || 'rose';
  const color = getComputedStyle(root).getPropertyValue('--canvas').trim();
  if (color) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
  window.dispatchEvent(new Event(appearanceEvent));
}

export function storeAppearance(appearance: Appearance) {
  try { localStorage.setItem(storageKey(), JSON.stringify(appearance)); } catch {}
}
