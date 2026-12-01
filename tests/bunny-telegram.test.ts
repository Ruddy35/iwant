import assert from 'node:assert/strict';
import test from 'node:test';
import { applyTelegram, inspectTelegram, telegramClient, telegramProfileCopy } from '../scripts/bunny/telegram.ts';

const publicUrl = 'https://wishlist.b-cdn.net';
const profileKeys: Record<string, string> = { MyName: 'name', MyDescription: 'description', MyShortDescription: 'short_description' };

function mockTelegram() {
  const methods: string[] = [];
  const profile = new Map<string, string>();
  let menu: object = { type: 'commands' };
  const request: typeof fetch = async (input, init) => {
    const method = new URL(String(input)).pathname.split('/').pop()!;
    const args = JSON.parse(String(init?.body));
    methods.push(method);
    function respond(result: unknown) { return Response.json({ ok: true, result }); }
    if (method === 'getMe') return respond({ id: 12, username: 'IWantBot', is_bot: true, has_main_web_app: true });
    if (method === 'getChatMenuButton') {
      assert.deepEqual(args, {});
      return respond(menu);
    }
    if (method === 'setChatMenuButton') {
      assert.deepEqual(Object.keys(args), ['menu_button']);
      menu = args.menu_button;
      return respond(true);
    }
    const field = profileKeys[method.slice(3)];
    assert.ok(field);
    assert.ok(['', 'en', 'ru'].includes(args.language_code));
    const key = args.language_code + '.' + field;
    if (method.startsWith('get')) return respond({ [field]: profile.get(key) ?? '' });
    profile.set(key, args[field]);
    return respond(true);
  };
  return { client: telegramClient('12:token', request), methods, profile, setMenu(value: object) { menu = value; } };
}

test('plan reads the intended bot and apply reconciles the localized profile and default Mini App menu', async () => {
  const { client, methods, profile } = mockTelegram();
  const first = await inspectTelegram(client, 'iwantbot', publicUrl);
  assert.deepEqual(first.bot, { id: 12, username: 'IWantBot', hasMainApp: true });
  assert.equal(first.changes.length, 10);
  assert.ok(methods.every(method => method.startsWith('get')));
  await applyTelegram(client, first);
  for (const [language, copy] of Object.entries({ '': telegramProfileCopy.en, ...telegramProfileCopy })) {
    for (const [field, value] of Object.entries(copy)) assert.equal(profile.get(language + '.' + field), value);
  }

  methods.length = 0;
  const matched = await inspectTelegram(client, 'IWantBot', publicUrl);
  assert.deepEqual(matched.changes, []);
  await applyTelegram(client, matched);
  assert.ok(methods.every(method => method.startsWith('get')));

  profile.set('en.description', 'Previous dedicated English copy');
  const drift = await inspectTelegram(client, 'iwantbot', publicUrl + '/');
  assert.deepEqual(drift.changes, [{ resource: 'telegram-profile', field: 'description', locale: 'en',
    from: 'Previous dedicated English copy', to: telegramProfileCopy.en.description }]);
  methods.length = 0;
  await applyTelegram(client, drift);
  assert.deepEqual(methods, ['setMyDescription']);
});

test('inspection rejects non-origin URLs before calling Telegram and the wrong bot before reading its profile', async () => {
  const { client, methods } = mockTelegram();
  for (const url of ['http://host', 'https://user:password@host', publicUrl + '/path', publicUrl + '?q', publicUrl + '#f']) {
    await assert.rejects(inspectTelegram(client, 'IWantBot', url), /must be an HTTPS origin/);
  }
  assert.deepEqual(methods, []);
  await assert.rejects(inspectTelegram(client, 'WrongBot', publicUrl), /configured bot/);
  assert.deepEqual(methods, ['getMe']);
});

test('old menu credentials, path and query stay out of the plan, but their exact values are bound to the seal', async () => {
  const { client, setMenu } = mockTelegram();
  async function inspect(suffix: string) {
    setMenu({ type: 'web_app', text: 'Launch', web_app: { url: 'https://account:sensitive@old.example/private?t=' + suffix + '#private' } });
    const inspection = await inspectTelegram(client, 'IWantBot', publicUrl + '/');
    const change = inspection.changes.find(change => change.resource === 'telegram-menu');
    assert.ok(change);
    assert.deepEqual(change.to, { type: 'web_app', text: 'IWant', web_app: { url: publicUrl + '/' } });
    assert.doesNotMatch(JSON.stringify(inspection), /sensitive|account|private|secret/);
    assert.match(JSON.stringify(change.from), /old\.example/);
    assert.ok(inspection.state.currentMenuDigest);
    return { from: change.from, digest: inspection.state.currentMenuDigest };
  }
  const first = await inspect('secret1');
  const second = await inspect('secret2');
  assert.deepEqual(first.from, second.from);
  assert.notEqual(first.digest, second.digest);
});

test('Telegram transport handles multipart uploads and downloads without forwarding credentials on redirects', async () => {
  const photo = new FormData();
  photo.set('photo', 'attach://image');
  const client = telegramClient('12:credential', async (input, init) => {
    assert.equal(init?.redirect, 'error');
    if (String(input).includes('/file/')) {
      assert.equal(String(input), 'https://api.telegram.org/file/bot12:credential/photos/file_0.jpg');
      return new Response(new Uint8Array([1, 2, 3]));
    }
    assert.equal(String(input), 'https://api.telegram.org/bot12:credential/setMyProfilePhoto');
    assert.equal(init?.body, photo);
    assert.equal(init?.headers, undefined);
    return Response.json({ ok: true, result: true });
  });
  assert.equal(await client.call('setMyProfilePhoto', photo), true);
  assert.deepEqual(await client.download('photos/file_0.jpg'), new Uint8Array([1, 2, 3]));
  for (const path of ['//evil.example/file', '../private', 'photos/%2e%2e', 'photos/file?q']) {
    await assert.rejects(client.download(path), /Invalid Telegram file path/);
  }
});

test('Telegram transport keeps URLs, credentials and provider messages out of errors', async () => {
  const secret = 'private';
  for (const request of [
    async () => { throw new Error(secret); },
    async () => new Response(secret, { status: 400 }),
    async () => new Response(secret),
    async () => Response.json({ ok: false, description: secret }),
  ]) {
    const client = telegramClient('12:private', request);
    await assert.rejects(client.call('getMe'), (error: Error) => !error.message.includes(secret));
  }
  const client = telegramClient('12:private', async input => { throw new Error(String(input)); });
  await assert.rejects(client.download('private/file.jpg'), (error: Error) => !error.message.includes(secret));
});
