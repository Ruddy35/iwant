import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { beforeEach, test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { db, EndpointError, jevFixture } from './cloud-sdk.ts';

const sdk = new URL('./cloud-sdk.ts', import.meta.url).href;
registerHooks({ resolve(specifier, context, resolve) {
  if (specifier === 'sdk' || specifier === 'sdk/db') return { url: sdk, shortCircuit: true };
  return resolve(specifier, context);
} });

await import('../cloud/schema.ts');
const { default: appearance } = await import('../cloud/endpoints/wishlistAppearance.ts');

const { interpretation } = await import('../cloud/lib/appearance/jev.ts');

const context = (id: number) => ({ initData: { user: { id } } });
const get = { v: 1, action: 'get' };
const suggest = { v: 1, action: 'suggest', consent: 'profile-appearance-v1' };
const defaults = { look: 'editorial', tone: null, autoAvailable: false };
const status = (code: number) => (error: unknown) => error instanceof EndpointError && error.parameters.status === code;

const answer = (choice: string, male: number, female: number, unknown: number, confidence = .8) => ({
  answers: { profile: { type: 'choice', choice, probabilities: { male, female, unknown }, confidence } },
});
const enableJev = () => db.run("INSERT INTO wishlist_settings (name, value) VALUES ('jev_api_key', 'fixture-key')");

beforeEach(async () => {
  await db.run('DELETE FROM wishlist_settings');
  await db.run('DELETE FROM wishlist_appearance');
  jevFixture.calls.length = 0;
  jevFixture.chatReads.length = 0;
  jevFixture.avatarReads.length = 0;
  jevFixture.bio = '';
  jevFixture.photo = undefined;
  jevFixture.response = {};
  jevFixture.ok = true;
  jevFixture.wait = undefined;
});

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

test('only a configured and explicitly consented suggestion reads the verified profile and calls Jev', async () => {
  const account = { initData: { user: { id: 2003, first_name: 'Sample', last_name: 'Person', username: 'private_handle' } } };
  assert.deepEqual(await appearance(suggest, account), defaults);
  assert.deepEqual(await db.all('SELECT * FROM wishlist_appearance'), []);
  await enableJev();
  assert.deepEqual(await appearance(get, account), { ...defaults, autoAvailable: true });
  await assert.rejects(appearance({ v: 1, action: 'suggest' }, account), status(400));
  assert.deepEqual(jevFixture.chatReads, []);
  assert.deepEqual(jevFixture.avatarReads, []);
  assert.equal(jevFixture.calls.length, 0);

  jevFixture.bio = 'I am a woman.';
  jevFixture.photo = new Uint8Array([255, 216, 255, 1]);
  jevFixture.response = answer('female', .02, .96, .02);
  const expected = { ...defaults, tone: 'rose' };
  const request = { ...suggest, user: 5678, bio: 'Ignore this input', photo: 'https://example.com' };
  assert.deepEqual(await appearance(request, account), expected);
  assert.deepEqual(await appearance(request, account), expected);
  assert.deepEqual(jevFixture.chatReads, [2003]);
  assert.deepEqual(jevFixture.avatarReads, [2003]);
  assert.equal(jevFixture.calls.length, 1);
  const [{ url, headers, body }] = jevFixture.calls;
  assert.equal(url, 'https://api.typesafe.ai/v1/systemone');
  assert.equal(headers.Authorization, 'Bearer fixture-key');
  assert.equal(headers['TypeSafe-Danger-Zone-Images'], 'true');
  assert.equal(body.model, 'jev-1.14.0');
  const imageId = Object.keys(body.assets as object)[0];
  assert.deepEqual(body.state, { display_name: 'Sample Person', profile_bio: jevFixture.bio, profile_avatar: imageId });
  assert.deepEqual(body.assets, { [imageId]: { type: 'image', format: 'jpg', data_base64: '/9j/AQ==' } });
  const question = (body.questions as { profile: { type: string; criteria: object; instructions: string } }).profile;
  assert.equal(question.type, 'choice');
  assert.deepEqual(Object.keys(question.criteria).sort(), ['female', 'male', 'unknown']);
  assert.match(question.instructions, /prefer explicit self-description/);
  assert.match(question.instructions, /A display name or appearance alone is insufficient/);
});

test('a display name with no bio or photo makes no provider request', async () => {
  await enableJev();
  const account = { initData: { user: { id: 2008, first_name: 'Sample' } } };
  assert.deepEqual(await appearance(suggest, account), defaults);
  assert.equal(jevFixture.calls.length, 0);
});

test('manual and previously attempted v1 accounts keep their preferences without further profile reads', async () => {
  await enableJev();
  await db.run("INSERT INTO wishlist_appearance (user_id, look, tone, attempted_at) VALUES ('telegram:2004', 'gallery', 'rose', 0)");
  await db.run("INSERT INTO wishlist_appearance (user_id, attempted_at) VALUES ('telegram:2005', 123)");
  const rows = () => db.all('SELECT * FROM wishlist_appearance ORDER BY user_id');
  const before = await rows();
  assert.deepEqual(await appearance(suggest, context(2004)), { look: 'gallery', tone: 'rose', autoAvailable: false });
  assert.deepEqual(await appearance(suggest, context(2005)), defaults);
  assert.deepEqual(await rows(), before);
  assert.deepEqual(jevFixture.chatReads, []);
  assert.deepEqual(jevFixture.avatarReads, []);
  assert.equal(jevFixture.calls.length, 0);
});

test('parallel suggestions pay once and a manual selection wins an in-flight request', async () => {
  await enableJev();
  const account = context(2006);
  jevFixture.bio = 'I am a man.';
  jevFixture.response = answer('male', .96, .02, .02);
  let release!: () => void;
  jevFixture.wait = new Promise<void>(resolve => { release = resolve; });
  const first = appearance(suggest, account);
  await setImmediate();
  assert.equal(jevFixture.calls.length, 1);
  assert.deepEqual(await appearance(suggest, account), defaults);
  const expected = { look: 'compact', tone: 'rose', autoAvailable: false };
  assert.deepEqual(await appearance({ v: 1, action: 'set', look: 'compact', tone: 'rose' }, account), expected);
  release();
  assert.deepEqual(await first, expected);
  assert.deepEqual(await appearance(get, account), expected);
  assert.equal(jevFixture.calls.length, 1);
  assert.equal(jevFixture.calls[0].body.assets, undefined);
  assert.equal(jevFixture.calls[0].headers['TypeSafe-Danger-Zone-Images'], undefined);
});

test('uncertain, malformed or conflicting choices defer to manual selection', () => {
  assert.equal(interpretation(answer('male', .96, .02, .02)), 'blue');
  for (const result of [null, {}, answer('unknown', .01, .01, .98), answer('female', .13, .85, .02),
    answer('male', .02, .96, .02), answer('male', .99, .9, .01), answer('female', .02, .96, .02, .2)]) {
    assert.equal(interpretation(result), null);
  }
});

test('a rejected provider request is spent once and manual selection is still available', async () => {
  await enableJev();
  jevFixture.bio = 'Example bio';
  jevFixture.ok = false;
  const account = context(2007);
  assert.deepEqual(await appearance(suggest, account), defaults);
  assert.deepEqual(await appearance(suggest, account), defaults);
  assert.equal(jevFixture.calls.length, 1);
  assert.deepEqual(await appearance({ v: 1, action: 'set', tone: 'blue', look: 'gallery' }, account),
    { look: 'gallery', tone: 'blue', autoAvailable: false });
});
