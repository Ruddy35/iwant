import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertPlan, sealPlan } from '../scripts/bunny/plan.ts';

test('a reviewed plan binds the release, targets, drift and deployment secrets', () => {
  const apiKey = 'fixture-account-key';
  const secrets = { telegramBotToken: 'fixture-bot-token' };
  const plan = { target: { storageZoneId: 1, pullZoneId: 2 }, changes: [{ field: 'origin', from: 'old', to: 'new' }] };
  const expected = sealPlan(plan, apiKey, secrets);
  assertPlan(expected, sealPlan({ changes: plan.changes, target: { pullZoneId: 2, storageZoneId: 1 } }, apiKey, secrets));
  assert.throws(() => assertPlan(expected, sealPlan({ ...plan, changes: [] }, apiKey, secrets)), /Plan changed/);
  assert.throws(() => assertPlan(expected, sealPlan({ ...plan, target: { ...plan.target, pullZoneId: 3 } }, apiKey, secrets)), /Plan changed/);
  assert.throws(() => assertPlan(expected, sealPlan(plan, apiKey, { telegramBotToken: 'rotated' })), /Plan changed/);
  assert.throws(() => assertPlan(undefined, expected), /digest missing/);
});
