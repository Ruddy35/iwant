import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (!value || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  const object = value as Record<string, unknown>;
  const keys = Object.keys(object).filter(key => object[key] !== undefined).sort();
  return '{' + keys.map(key => JSON.stringify(key) + ':' + canonical(object[key])).join(',') + '}';
}

export function sealPlan(plan: object, apiKey: string, secrets: object) {
  const config = createHmac('sha256', apiKey).update(canonical(secrets)).digest('hex');
  return createHash('sha256').update(canonical({ plan, config })).digest('hex');
}

export function assertPlan(expected: string | undefined, actual: string) {
  if (!expected || !/^[a-f0-9]{64}$/.test(expected) || !timingSafeEqual(Buffer.from(expected), Buffer.from(actual))) {
    throw new Error('Plan changed or digest missing. Generate and review a new Bunny plan before applying.');
  }
}
