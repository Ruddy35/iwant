import { telegramInitData } from '../../platform/telegram.ts';

export const showcaseLook = 'gallery';

export const palettes = [
  { id: 'rose', label: 'Розовый гламур', identity: 'Женщина' },
  { id: 'blue', label: 'Синий брутализм', identity: 'Мужчина' },
] as const;

export type Tone = typeof palettes[number]['id'];

export interface Appearance {
  look: typeof showcaseLook;
  tone: Tone | null;
}

export interface AppearanceStatus {
  tone: Tone | null;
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

function isTone(value: unknown): value is Tone {
  return palettes.some(palette => palette.id === value);
}

export function readAppearance() {
  const params = new URLSearchParams(location.search);
  const tone = params.get('tone');
  const override = isTone(tone);
  let saved: Partial<Appearance> = {};
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey()) || '{}');
    if (value && typeof value === 'object') saved = value;
  } catch {}

  const appearance: Appearance = {
    look: showcaseLook,
    tone: isTone(tone) ? tone : isTone(saved.tone) ? saved.tone : null,
  };
  return { appearance, override };
}

export function applyAppearance({ tone }: Appearance) {
  const root = document.documentElement;
  root.dataset.tone = tone || 'rose';
  const color = getComputedStyle(root).getPropertyValue('--canvas').trim();
  if (color) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
  window.dispatchEvent(new Event(appearanceEvent));
}

export function storeAppearance(appearance: Appearance) {
  try { localStorage.setItem(storageKey(), JSON.stringify(appearance)); } catch {}
}
