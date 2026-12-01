import { suggestTone } from '../lib/appearance/jev.ts';
import { loadTelegramProfile } from '../lib/appearance/telegram-profile.ts';
import {
  attemptStatus, claimSuggestion, finishSuggestion, isLook, isTone, loadAppearance, loadJevKey, saveManual, type SuggestionAction,
} from '../lib/appearance/store.ts';
import { fail, fields, verifiedActorId } from '../lib/validation.ts';
import type { InvocationContext } from '../lib/validation.ts';

type Appearance = Awaited<ReturnType<typeof loadAppearance>>;
type KeyReader = () => Promise<string>;

function resolved({ look, tone, attemptedAt }: Appearance) {
  return { look, tone, autoAvailable: false, status: tone ? 'selected' as const : attemptStatus(attemptedAt) ?? 'unavailable' };
}

async function resolveAppearance(userId: string, ctx: InvocationContext, readKey: KeyReader, action: SuggestionAction) {
  const current = await loadAppearance(userId);
  if (current.tone || attemptStatus(current.attemptedAt, action)) return resolved(current);
  const apiKey = await readKey();
  if (!apiKey) return resolved(current);

  const claim = await claimSuggestion(userId, action);
  if (claim !== null) {
    const result = await loadTelegramProfile(ctx).then(profile => suggestTone(apiKey, profile, action)).catch(() => 'unavailable' as const);
    await finishSuggestion(userId, claim, result, action);
  }
  return resolved(await loadAppearance(userId));
}

export default function wishlistAppearance(input: unknown, ctx: InvocationContext) {
  return handleAppearance(input, ctx, loadJevKey);
}

export async function handleAppearance(input: unknown, ctx: InvocationContext, readKey: KeyReader) {
  const userId = verifiedActorId(ctx);
  const request = fields(input);
  if (request.v !== 1) fail(400, 'Неподдерживаемый запрос.');

  if (request.action === 'get') {
    const { look, tone, attemptedAt } = await loadAppearance(userId);
    return { look, tone, autoAvailable: !attemptedAt && !tone && Boolean(await readKey()) };
  }
  if (request.action === 'resolve') return resolveAppearance(userId, ctx, readKey, 'resolve');
  if (request.action === 'suggest') {
    if (request.consent !== 'profile-appearance-v1') fail(400, 'Подтверди передачу профиля для подбора темы.');
    const { look, tone, autoAvailable } = await resolveAppearance(userId, ctx, readKey, 'suggest');
    return { look, tone, autoAvailable };
  }
  if (request.action === 'set') {
    const { look, tone } = request;
    if (!isLook(look) || !isTone(tone)) fail(400, 'Выбери доступный вариант оформления.');
    await saveManual(userId, look, tone);
    return { look, tone, autoAvailable: false };
  }
  return fail(405, 'Действие недоступно.');
}
