const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function encodeBase64(bytes: Uint8Array): string {
  const chunks: string[] = [];
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index];
    const b = bytes[index + 1] || 0;
    const c = bytes[index + 2] || 0;
    chunks.push(alphabet[a >> 2] + alphabet[((a & 3) << 4) | (b >> 4)]
      + (index + 1 < bytes.length ? alphabet[((b & 15) << 2) | (c >> 6)] : '=')
      + (index + 2 < bytes.length ? alphabet[c & 63] : '='));
  }
  return chunks.join('');
}

export function decodeBase64(value: unknown, maxBytes: number): Uint8Array | null {
  if (typeof value !== 'string' || value.length > Math.ceil(maxBytes / 3) * 4 || value.length % 4
    || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) return null;
  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
  const length = value.length / 4 * 3 - padding;
  if (length <= 0 || length > maxBytes) return null;
  const bytes = new Uint8Array(length);
  for (let index = 0, offset = 0; index < value.length; index += 4) {
    const a = alphabet.indexOf(value[index]);
    const b = alphabet.indexOf(value[index + 1]);
    const c = alphabet.indexOf(value[index + 2]);
    const d = alphabet.indexOf(value[index + 3]);
    bytes[offset++] = (a << 2) | (b >> 4);
    if (c !== -1) bytes[offset++] = (b << 4) | (c >> 2);
    if (d !== -1) bytes[offset++] = (c << 6) | d;
  }
  return bytes;
}
