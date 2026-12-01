import { cloudBuild, serverlessCall } from '../../platform/serverless.ts';
import { api, bunnyBuild } from '../../platform/api.ts';
import { inTelegram, telegramInitData } from '../../platform/telegram.ts';

export type Design = 'glam' | 'brut';

function isDesign(value: unknown): value is Design {
  return value === 'glam' || value === 'brut';
}

function fromTone(tone: unknown): Design | null {
  if (tone === 'rose') return 'glam';
  if (tone === 'blue') return 'brut';
  return null;
}

function storageSuffix() {
  if (!inTelegram) return '';
  try {
    const user: unknown = JSON.parse(new URLSearchParams(telegramInitData).get('user') || 'null');
    if (user && typeof user === 'object' && 'id' in user && typeof user.id === 'number'
      && Number.isSafeInteger(user.id) && user.id > 0) return ':' + user.id;
  } catch {}
  // Without an account ID, a shared WebView cannot safely cache an account preference.
  return null;
}

const suffix = storageSuffix();
const key = 'iwant:design' + suffix;
const preview = new URLSearchParams(location.search).get('design');
const remoteAccount = (cloudBuild || bunnyBuild) && inTelegram;

function readCache(): { design: Design | null; pending: boolean } {
  if (suffix !== null) {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || 'null');
      if (isDesign(saved?.design)) return { design: saved.design, pending: saved.pending === true };
      const palette = fromTone(localStorage.getItem('iwant:palette' + suffix));
      if (palette) return { design: palette, pending: false };
      const previous = JSON.parse(localStorage.getItem('iwant:appearance' + suffix) || 'null');
      return { design: fromTone(previous?.tone), pending: false };
    } catch {}
  }
  return { design: null, pending: false };
}

function cache(design: Design, pending: boolean) {
  if (suffix === null) return;
  try { localStorage.setItem(key, JSON.stringify({ design, pending })); } catch {}
}

const saved = readCache();
export const initialDesign = isDesign(preview) ? preview : saved.design ?? (remoteAccount ? null : 'glam');

export function applyDesign(design: Design) {
  const root = document.documentElement;
  root.dataset.design = design;
  const color = getComputedStyle(root).getPropertyValue('--canvas').trim();
  if (color) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
  window.dispatchEvent(new Event('iwant:appearancechange'));
}

function appearance<T>(body: object, signal: AbortSignal) {
  return bunnyBuild ? api<T>('/appearance', 'POST', body, signal) : serverlessCall<T>('wishlistAppearance', body, signal);
}

async function syncManual(design: Design) {
  try {
    await appearance({ action: 'set', look: 'gallery', tone: design === 'glam' ? 'rose' : 'blue' },
      AbortSignal.timeout(8000));
    if (readCache().design === design) cache(design, false);
  } catch {
    // Keep the local selection and retry it on the next launch.
  }
}

export function chooseDesign(design: Design) {
  cache(design, remoteAccount);
  applyDesign(design);
  if (remoteAccount) void syncManual(design);
}

export async function resolveDesign(): Promise<Design | null> {
  if (isDesign(preview) || !remoteAccount) return initialDesign;
  if (saved.design && saved.pending) {
    void syncManual(saved.design);
    return saved.design;
  }
  try {
    const result = await appearance<{ tone: unknown }>({ action: 'get' }, AbortSignal.timeout(8000));
    const design = fromTone(result?.tone);
    if (design) {
      cache(design, false);
      return design;
    }
  } catch {
    // Offline accounts can continue with a cached design or make a local choice.
  }
  return saved.design;
}
