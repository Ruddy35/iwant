import { telegramInitData } from '../../platform/telegram.ts';

export const palettes = [
  { id: 'paper', label: 'Бумага' },
  { id: 'rose', label: 'Роза' },
  { id: 'blue', label: 'Индиго' },
] as const;

export type Tone = typeof palettes[number]['id'];

function storageKey() {
  try {
    const user: unknown = JSON.parse(new URLSearchParams(telegramInitData).get('user') || 'null');
    if (user && typeof user === 'object' && 'id' in user && typeof user.id === 'number'
      && Number.isSafeInteger(user.id) && user.id > 0) return `iwant:palette:${user.id}`;
  } catch {}
  return 'iwant:palette';
}

export function isTone(value: unknown): value is Tone {
  return palettes.some(palette => palette.id === value);
}

export function readTone(): Tone {
  const preview = new URLSearchParams(location.search).get('tone');
  if (isTone(preview)) return preview;
  try {
    const saved = localStorage.getItem(storageKey());
    if (isTone(saved)) return saved;
  } catch {}
  return 'paper';
}

export function applyTone(tone: Tone) {
  const root = document.documentElement;
  root.dataset.tone = tone;
  const color = getComputedStyle(root).getPropertyValue('--canvas').trim();
  if (color) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
  window.dispatchEvent(new Event('iwant:appearancechange'));
}

export function saveTone(tone: Tone) {
  try { localStorage.setItem(storageKey(), tone); } catch {}
  applyTone(tone);
}
