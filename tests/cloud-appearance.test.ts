import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { db, EndpointError } from './cloud-sdk.ts';

const sdk = new URL('./cloud-sdk.ts', import.meta.url).href;
registerHooks({ resolve(specifier, context, resolve) {
  if (specifier === 'sdk' || specifier === 'sdk/db') return { url: sdk, shortCircuit: true };
  return resolve(specifier, context);
} });

await import('../cloud/schema.ts');
const { default: appearance } = await import('../cloud/endpoints/wishlistAppearance.ts');

const context = (id: number) => ({ initData: { user: { id } } });
const get = { v: 1, action: 'get' };
const suggest = { v: 1, action: 'suggest', consent: 'profile-appearance-v1' };
const defaults = { look: 'editorial', tone: null, autoAvailable: false };
const status = (code: number) => (error: unknown) => error instanceof EndpointError && error.parameters.status === code;

test('v1 appearance preferences use the verified account and validate manual choices', async () => {
  const current = context(2001);
  const set = { v: 1, action: 'set', look: 'compact', tone: 'blue', user: 2002 };
  for (const request of [get, suggest, set]) {
    await assert.rejects(appearance(request, {}), status(401));
  }
  assert.deepEqual(await appearance(get, current), defaults);
  assert.deepEqual(await appearance(set, current), { look: 'compact', tone: 'blue', autoAvailable: false });
  await assert.rejects(appearance({ ...set, look: 'invalid' }, current), status(400));
  await assert.rejects(appearance({ ...set, tone: null }, current), status(400));
  assert.deepEqual(await appearance(get, current), { look: 'compact', tone: 'blue', autoAvailable: false });
  assert.deepEqual(await appearance(get, context(2002)), defaults);
});

test('legacy suggestions are read-only for both new and existing accounts', async () => {
  await db.run("INSERT INTO wishlist_settings (name, value) VALUES ('jev_api_key', 'legacy-key')");
  const newUser = context(2003);
  assert.deepEqual(await appearance(get, newUser), defaults);
  await assert.rejects(appearance({ v: 1, action: 'suggest' }, newUser), status(400));
  assert.deepEqual(await appearance(suggest, newUser), defaults);
  assert.deepEqual(await db.all("SELECT * FROM wishlist_appearance WHERE user_id = 'telegram:2003'"), []);

  await db.run("INSERT INTO wishlist_appearance (user_id, look, tone, attempted_at) VALUES ('telegram:2004', 'gallery', 'rose', 123)");
  const rows = () => db.all("SELECT * FROM wishlist_appearance WHERE user_id = 'telegram:2004'");
  const before = await rows();
  const existing = context(2004);
  const preference = { look: 'gallery', tone: 'rose', autoAvailable: false };
  assert.deepEqual(await appearance(get, existing), preference);
  assert.deepEqual(await appearance(suggest, existing), preference);
  assert.deepEqual(await appearance(suggest, existing), preference);
  assert.deepEqual(await rows(), before);
});
