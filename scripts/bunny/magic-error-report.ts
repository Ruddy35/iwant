import {constants, createCipheriv, createPublicKey, publicEncrypt, randomBytes} from 'node:crypto';

const maxBodyBytes = 8192;

export async function readReportBody(response: Response): Promise<string | undefined> {
  const reader = response.body?.getReader();
  if (!reader) return;
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) return Buffer.concat(chunks, size).toString('utf8');
      size += value.byteLength;
      if (size > maxBodyBytes) {
        await reader.cancel();
        return;
      }
      chunks.push(Buffer.from(value));
    }
  } catch {
    return;
  } finally {
    reader.releaseLock();
  }
}

function submittedValues(body: unknown): string[] {
  const values: string[] = [];
  if (!body || typeof body !== 'object' || !('containerTemplates' in body) || !Array.isArray(body.containerTemplates)) return values;
  for (const container of body.containerTemplates) {
    if (!Array.isArray(container?.environmentVariables)) continue;
    for (const variable of container.environmentVariables) {
      if (typeof variable?.value === 'string') values.push(variable.value);
    }
  }
  return values;
}

export function encryptReport(body: string, publicKey: string, submitted: unknown, credentials: (string | undefined)[]): string {
  try {
    const recipient = createPublicKey({key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki'});
    if (recipient.asymmetricKeyType !== 'rsa' || (recipient.asymmetricKeyDetails?.modulusLength ?? 0) < 2048) return '';
    const secrets = new Set<string>();
    for (const value of [...credentials, ...submittedValues(submitted)]) {
      if (value) {
        secrets.add(value);
        secrets.add(JSON.stringify(value).slice(1, -1));
      }
    }
    for (const secret of [...secrets].sort((a, b) => b.length - a.length)) {
      body = body.replaceAll(secret, '[redacted]');
    }
    const key = randomBytes(32);
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    const ciphertext = Buffer.concat([cipher.update(body, 'utf8'), cipher.final()]);
    const wrapped = publicEncrypt({key: recipient, oaepHash: 'sha256', padding: constants.RSA_PKCS1_OAEP_PADDING}, key);
    const length = Buffer.alloc(2);
    length.writeUInt16BE(wrapped.length);
    const token = Buffer.concat([length, wrapped, nonce, cipher.getAuthTag(), ciphertext]).toString('base64url');
    return '\nBunny encrypted validation response: ' + token;
  } catch {
    return '';
  }
}
