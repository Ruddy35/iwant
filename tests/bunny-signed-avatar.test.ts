import assert from 'node:assert/strict';
import { test } from 'node:test';
import jpeg from 'jpeg-js';
import { loadSignedAvatar } from '../server/bunny/telegram-photo.ts';

const signedPhoto = 'https://t.me/i/userpic/320/Synthetic_avatar-123.jpg';

test('signed avatar permits only the Telegram JPEG path and rejects redirects', async t => {
  const request = t.mock.method(globalThis, 'fetch', async (url: string | URL | Request, init?: RequestInit) => {
    assert.equal(url, signedPhoto);
    assert.equal(init?.redirect, 'error');
    return Response.redirect('https://example.org/', 302);
  });
  for (const url of [undefined, signedPhoto.replace('https:', 'http:'), signedPhoto.replace('t.me', 't.me.example'),
    signedPhoto.replace('t.me', 'user@t.me'), signedPhoto.replace('320/', '320/../'), signedPhoto + '?size=320',
    signedPhoto.replace('.jpg', '.svg')]) {
    assert.equal(await loadSignedAvatar(url), undefined);
  }
  assert.equal(request.mock.callCount(), 0);
  await assert.rejects(loadSignedAvatar(signedPhoto));
  assert.equal(request.mock.callCount(), 1);
});

test('signed avatar requires a JPEG within the supported byte and pixel bounds', async t => {
  let body: Uint8Array<ArrayBuffer> = new Uint8Array(2 * 1024 * 1024 + 1);
  t.mock.method(globalThis, 'fetch', async () => new Response(body));
  await assert.rejects(loadSignedAvatar(signedPhoto), /too large/);
  for (const bytes of [new TextEncoder().encode('<svg/>'), Uint8Array.of(255, 216, 255, 224, 255, 250, 255, 217)]) {
    body = bytes;
    assert.equal(await loadSignedAvatar(signedPhoto), undefined);
  }
  for (const [width, height] of [[320, 279], [1569, 300], [320, 320]]) {
    body = Uint8Array.from(jpeg.encode({ width, height, data: Buffer.alloc(width * height * 4, 255) }).data);
    const avatar = await loadSignedAvatar(signedPhoto);
    if (width === 320 && height === 320) assert.deepEqual(avatar, Buffer.from(body));
    else assert.equal(avatar, undefined);
  }
});
