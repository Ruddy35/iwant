import { isLook, isTone, loadAppearance, saveManual } from '../lib/appearance/store.ts';
import { fail, fields, verifiedActorId } from '../lib/validation.ts';
import type { InvocationContext } from '../lib/validation.ts';

export default async function wishlistAppearance(input: unknown, ctx: InvocationContext) {
  const userId = verifiedActorId(ctx);
  const request = fields(input);
  if (request.v !== 1) fail(400, 'Неподдерживаемый запрос.');

  if (request.action === 'get' || request.action === 'suggest') {
    if (request.action === 'suggest' && request.consent !== 'profile-appearance-v1') {
      fail(400, 'Неподдерживаемый запрос.');
    }
    return { ...await loadAppearance(userId), autoAvailable: false };
  }
  if (request.action === 'set') {
    const { look, tone } = request;
    if (!isLook(look) || !isTone(tone)) fail(400, 'Выбери доступный вариант оформления.');
    await saveManual(userId, look, tone);
    return { look, tone, autoAvailable: false };
  }
  return fail(405, 'Действие недоступно.');
}
