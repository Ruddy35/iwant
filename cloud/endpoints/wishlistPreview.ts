import { readPreview, savePreview } from '../lib/preview.ts';
import { fail, fields, verifiedActor } from '../lib/validation.ts';
import type { InvocationContext } from '../lib/validation.ts';

export default function wishlistPreview(input: unknown, ctx?: InvocationContext) {
  verifiedActor(ctx);
  const request = fields(input);
  if (request.v !== 1) return fail(400, 'Неподдерживаемый запрос.');
  if (request.kind === 'upload') return savePreview(request);
  if (request.kind === 'read') return readPreview(request.id);
  return fail(405, 'Действие недоступно.');
}
