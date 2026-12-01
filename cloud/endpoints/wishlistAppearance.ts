import { suggestTone } from '../lib/appearance/jev.ts';
import { loadTelegramProfile } from '../lib/appearance/telegram-profile.ts';
import { claimSuggestion, isLook, isTone, loadAppearance, loadJevKey, saveManual, saveSuggestion } from '../lib/appearance/store.ts';
import { fail, fields, verifiedActorId } from '../lib/validation.ts';
import type { InvocationContext } from '../lib/validation.ts';

async function appearanceStatus(userId: string) {
  const { tried, ...preference } = await loadAppearance(userId);
  return { ...preference, autoAvailable: !tried && !preference.tone && Boolean(await loadJevKey()) };
}

export default async function wishlistAppearance(input: unknown, ctx: InvocationContext) {
  const userId = verifiedActorId(ctx);
  const request = fields(input);
  if (request.v !== 1) fail(400, 'Неподдерживаемый запрос.');

  if (request.action === 'get') return appearanceStatus(userId);
  if (request.action === 'suggest') {
    if (request.consent !== 'profile-appearance-v1') fail(400, 'Подтверди передачу профиля для подбора темы.');
    const apiKey = await loadJevKey();
    if (apiKey && await claimSuggestion(userId)) {
      const profile = await loadTelegramProfile(ctx);
      const tone = await suggestTone(apiKey, profile).catch(() => null);
      if (tone) await saveSuggestion(userId, tone);
    }
    return appearanceStatus(userId);
  }
  if (request.action === 'set') {
    const { look, tone } = request;
    if (!isLook(look) || !isTone(tone)) fail(400, 'Выбери доступный вариант оформления.');
    await saveManual(userId, look, tone);
    return { look, tone, autoAvailable: false };
  }
  return fail(405, 'Действие недоступно.');
}
