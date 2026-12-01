const photoByteLimit = 2 * 1024 * 1024;

export async function downloadPhoto(url: string) {
  const response = await globalThis.fetch(url, { signal: AbortSignal.timeout(10000), redirect: 'error' });
  if (!response.ok || !response.body) throw new Error('Telegram profile photo unavailable.');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > photoByteLimit) {
      await reader.cancel();
      throw new Error('Telegram profile photo too large.');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks, size);
}

// Read JPEG segment lengths until the baseline or progressive frame gives the real dimensions.
function hasSupportedFrame(bytes: Buffer): boolean {
  if (bytes.length < 4 || bytes.readUInt16BE(0) !== 0xffd8 || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9) return false;
  let offset = 2;
  while (offset + 4 <= bytes.length && bytes[offset] === 0xff) {
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length) return false;
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length) return false;
    if (marker === 0xc0 || marker === 0xc2) {
      if (length < 11 || length !== 8 + 3 * bytes[offset + 7]) return false;
      const height = bytes.readUInt16BE(offset + 3);
      const width = bytes.readUInt16BE(offset + 5);
      return Math.min(width, height) >= 280 && Math.max(width, height) <= 1568;
    }
    offset += length;
  }
  return false;
}

export async function loadSignedAvatar(photoUrl: unknown) {
  if (typeof photoUrl !== 'string' || !/^https:\/\/t\.me\/i\/userpic\/320\/[A-Za-z0-9_-]{1,512}\.jpe?g$/.test(photoUrl)) return undefined;
  const bytes = await downloadPhoto(photoUrl);
  return hasSupportedFrame(bytes) ? bytes : undefined;
}
