import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { db, EndpointError, jevFixture } from './cloud-sdk.ts';

const sdk = new URL('./cloud-sdk.ts', import.meta.url).href;
registerHooks({ resolve(specifier, context, resolve) {
  if (specifier === 'sdk' || specifier === 'sdk/db') return { url: sdk, shortCircuit: true };
  return resolve(specifier, context);
} });

await import('../cloud/schema.ts');
const { default: appearance } = await import('../cloud/endpoints/wishlistAppearance.ts');
const { interpretation } = await import('../cloud/lib/appearance/jev.ts');

const context = (id: number) => ({ initData: { user: { id, first_name: 'Sample' } } });
const makeAnswer = (choice: string, male: number, female: number, unknown: number) => ({
  answers: { profile: { type: 'choice', choice, probabilities: { male, female, unknown }, confidence: .7 } },
});

test('appearance is account-scoped, requires opt-in and sends a structured Jev image request once', async () => {
  const current = context(2001);
  await assert.rejects(appearance({ action: 'get', v: 1 }, {}),
    (error: unknown) => error instanceof EndpointError && error.parameters.status === 401);
  assert.deepEqual(await appearance({ v: 1, action: 'get' }, current), {
    look: 'editorial', tone: null, autoAvailable: false,
  });
  await db.run("INSERT INTO wishlist_settings (name, value) VALUES ('jev_api_key', 'key-for-test')");
  assert.deepEqual(await appearance({ v: 1, action: 'get' }, current),
    { look: 'editorial', tone: null, autoAvailable: true });
  await assert.rejects(appearance({ v: 1, action: 'suggest' }, current));
  assert.equal(jevFixture.calls.length, 0);
  jevFixture.photo = new Uint8Array([255, 216, 255, 1]);
  jevFixture.bio = 'Explicit evidence for fixture.';
  jevFixture.response = makeAnswer('female', .03, .94, .03);
  const request = { v: 1, action: 'suggest', consent: 'profile-appearance-v1' };
  assert.equal((await appearance(request, current)).tone, 'rose');
  assert.equal((await appearance(request, current)).tone, 'rose');
  assert.equal(jevFixture.calls.length, 1);
  const [{ url, headers, body }] = jevFixture.calls;
  assert.equal(url, 'https://api.typesafe.ai/v1/systemone');
  assert.equal(headers['TypeSafe-Danger-Zone-Images'], 'true');
  assert.equal(body.model, 'jev-1.14.0');
  const state = body.state as { profile_avatar: string; display_name: string; profile_bio: string };
  assert.equal(state.display_name, 'Sample');
  assert.equal(state.profile_bio, jevFixture.bio);
  const assets = body.assets as Record<string, { data_base64: string }>;
  assert.equal(assets[state.profile_avatar].data_base64, '/9j/AQ==');
  await appearance({ v: 1, action: 'set', look: 'compact', tone: 'blue', user: 2002 }, current);
  assert.deepEqual(await appearance({ v: 1, action: 'get' }, current),
    { look: 'compact', tone: 'blue', autoAvailable: false });
  assert.deepEqual(await appearance({ v: 1, action: 'get' }, context(2002)),
    { look: 'editorial', tone: null, autoAvailable: true });
});

test('uncertain, incomplete and conflicting answers defer to a manual choice', async () => {
  assert.equal(interpretation(makeAnswer('male', .93, .02, .05)), 'blue');
  assert.equal(interpretation(makeAnswer('male', .65, .2, .15)), null);
  assert.equal(interpretation(makeAnswer('male', .35, .6, .05)), null);
  assert.equal(interpretation(makeAnswer('unknown', .02, .03, .95)), null);
  const ctx = context(2003);
  jevFixture.response = makeAnswer('unknown', .03, .03, .94);
  assert.deepEqual(await appearance({ v: 1, action: 'suggest', consent: 'profile-appearance-v1' }, ctx),
    { look: 'editorial', tone: null, autoAvailable: false });
});
