import { suggestTone } from '../lib/appearance/jev.ts';
import { claimSuggestion, isLook, isTone, loadAppearance, loadJevKey, saveManual, saveSuggestion } from '../lib/appearance/store.ts';
import { loadTelegramProfile } from '../lib/appearance/telegram-profile.ts';
import { fail, fields, verifiedActor } from '../lib/validation.ts';
import type { InvocationContext } from '../lib/validation.ts';

async function appearanceStatus(user: string) {
  const { tried, ...preference } = await loadAppearance(user);
  return { ...preference, autoAvailable: !tried && !preference.tone && Boolean(await loadJevKey()) };
}

export default async function wishlistAppearance(input: unknown, ctx: InvocationContext) {
  const user = verifiedActor(ctx);
  const request = fields(input);
  if (request.v !== 1) fail(400, 'Неподдерживаемый запрос.');

  if (request.action === 'get') return appearanceStatus(user.id);
  if (request.action === 'set') {
    const { look, tone } = request;
    if (!isLook(look) || !isTone(tone)) fail(400, 'Выбери доступный вариант оформления.');
    await saveManual(user.id, look, tone);
    return { look, tone, autoAvailable: false };
  }
  if (request.action === 'suggest') {
    if (request.consent !== 'profile-appearance-v1') fail(400, 'Подтверди передачу профиля для подбора темы.');
    const apiKey = await loadJevKey();
    if (apiKey && await claimSuggestion(user.id)) {
      const id = Number(ctx.initData?.user?.id);
      try {
        const result = await suggestTone(apiKey, await loadTelegramProfile(ctx, id));
        if (result) await saveSuggestion(user.id, result);
      } catch {
        // A failed provider request falls back to a local preference with no profile data saved.
      }
    }
    return appearanceStatus(user.id);
  }
  return fail(405, 'Действие недоступно.');
}
