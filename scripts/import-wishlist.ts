/// <reference path="./import-wishlist-tgcloud.d.ts" />
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { readFile, realpath, stat } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const sourceList = new RegExp('^https://ohmywishes\\.com/users/[A-Za-z0-9_.-]+/lists/(' + uuid + ')/?$');
const previewLimit = 192 * 1024;

function object(input: unknown, label: string): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid ' + label);
  return input as Record<string, unknown>;
}

function field(input: unknown, name: string, max: number, required = false) {
  if (typeof input !== 'string' || input.length > max || (required && !input.trim())) {
    throw new Error('Invalid ' + name + ' (maximum ' + max + ' characters)');
  }
  return input;
}

function productUrl(input: unknown, label: string) {
  const value = field(input, label, 2000);
  if (!value) return value;
  const url = URL.canParse(value) ? new URL(value) : null;
  const authority = /^https?:\/\/([^/?#]+)(?:[/?#]|$)/i.exec(value)?.[1];
  if (!url || !authority || !/^(?:\[[0-9a-f:]+\]|[^:\s@\\]+)(?::[0-9]{1,5})?$/i.test(authority) || url.username || url.password ||
      /[\u0000-\u0020\\]/.test(value)) throw new Error('Invalid ' + label);
  return value;
}

function mediaType(data: Buffer) {
  const head = data.subarray(0, 16);
  if (head.length < 16) return '';
  if (head.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg';
  if (head.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (/^GIF8[79]a/.test(head.toString('latin1'))) return 'image/gif';
  if (head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (/^ftypavi[fs]$/.test(head.toString('latin1', 4, 12))) return 'image/avif';
  return '';
}

async function preview(directory: string, input: unknown, position: number) {
  if (input === '' || input === undefined) return null;
  const label = 'photo on card ' + position;
  if (typeof input !== 'string' || isAbsolute(input)) throw new Error('Invalid ' + label);
  const path = await realpath(resolve(directory, input));
  const inside = relative(directory, path);
  if (!inside || inside === '..' || inside.startsWith('..' + sep) || isAbsolute(inside)) throw new Error('Invalid ' + label);
  const file = await stat(path);
  if (!file.isFile() || file.size > previewLimit) throw new Error('Invalid size or file type for ' + label);
  const data = await readFile(path);
  const type = mediaType(data);
  if (!type || data.length > previewLimit) throw new Error('Invalid image format or size for ' + label);
  return { data, mediaType: type, hash: createHash('sha256').update(data).digest('hex') };
}

export async function readSnapshot(path: string) {
  const fullPath = await realpath(path);
  const input = object(JSON.parse(await readFile(fullPath, 'utf8')), 'manifest');
  const source = field(input.source, 'source list URL', 2000, true);
  const sourceId = sourceList.exec(source)?.[1];
  if (!sourceId) throw new Error('Expected an Ohmywishes list URL ending in its UUID.');
  const title = field(input.title, 'list title', 72, true);
  const note = field(input.note ?? '', 'list note', 240);
  if (!Array.isArray(input.wishes) || !input.wishes.length) throw new Error('Expected a nonempty ordered wishes array.');
  const wishes = [];
  const ids = new Set<string>();
  const photos = new Map<string, { data: Buffer; mediaType: string }>();
  for (const [index, item] of input.wishes.entries()) {
    const label = 'card ' + (index + 1);
    const row = object(item, label);
    const id = field(row.id, label + ' ID', 36, true);
    if (!/^[a-z0-9-]+$/.test(id) || ids.has(id)) throw new Error('Invalid or repeated ID on ' + label);
    ids.add(id);
    const photo = await preview(dirname(fullPath), row.imageFile, index + 1);
    if (photo) photos.set(photo.hash, photo);
    wishes.push({
      id, title: field(row.title, label + ' title', 120, true), note: field(row.note ?? '', label + ' note', 600),
      price: field(row.price ?? '', label + ' price', 48), url: productUrl(row.url ?? '', label + ' URL'),
      image: photo?.hash ?? '',
    });
  }
  const list = { source, title, note, wishes };
  const fingerprint = createHash('sha256').update(JSON.stringify(list)).digest('hex');
  return { sourceId, list, photos, fingerprint };
}

export function telegramOwner(value: string | undefined) {
  if (!value || !/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new Error('Provide the verified numeric Telegram user ID with --telegram-user-id.');
  }
  return 'telegram:' + value;
}

type Run = (payload: Record<string, unknown>) => Promise<unknown>;
export async function applySnapshot(snapshot: Awaited<ReturnType<typeof readSnapshot>>, owner: string, run: Run) {
  const { list, photos, fingerprint } = snapshot;
  const key = 'import:ohmywishes:' + snapshot.sourceId + ':' + owner;
  const ids = list.wishes.map(wish => wish.id);
  const state = object(await run({ operation: 'prepare', key, owner, ids, fingerprint }), 'prepare reply');
  if (state.status === 'existing' || state.status === 'deleted') return summary(state);
  if (state.status === 'snapshot-mismatch') throw new Error('Another snapshot started this import. Resume with the original manifest and photos.');
  if (state.status !== 'ready' || typeof state.salt !== 'string' || !/^[a-f0-9]{64}$/.test(state.salt)) {
    throw new Error('Invalid import state.');
  }
  const paths = new Map<string, string>();
  for (const [hash, photo] of photos) {
    const id = createHmac('sha256', Buffer.from(state.salt, 'hex')).update(hash).digest('hex');
    if (await run({ operation: 'preview', id, mediaType: photo.mediaType, hex: photo.data.toString('hex') }) !== true) {
      throw new Error('Preview upload was not confirmed. Retry with the same snapshot.');
    }
    paths.set(hash, '/api/previews/images/' + id);
  }
  const wishes = list.wishes.map(wish => ({ ...wish, image: paths.get(wish.image) ?? '' }));
  return summary(object(await run({ operation: 'finish', id: randomUUID(), key, owner, ids, list: { ...list, wishes } }), 'import reply'));
}

function summary(reply: Record<string, unknown>) {
  if (typeof reply.id !== 'string' || !new RegExp('^' + uuid + '$').test(reply.id)) throw new Error('Invalid saved list ID.');
  if (reply.status === 'deleted') return { status: 'deleted', id: reply.id };
  if ((reply.status !== 'inserted' && reply.status !== 'existing') ||
      typeof reply.count !== 'number' || !Number.isSafeInteger(reply.count) || reply.count < 0 ||
      typeof reply.orderMatches !== 'boolean') throw new Error('Invalid import result.');
  return { status: reply.status, id: reply.id, count: reply.count, orderMatches: reply.orderMatches };
}

async function main() {
  const { values } = parseArgs({ options: { manifest: { type: 'string' }, apply: { type: 'boolean' },
    'telegram-user-id': { type: 'string' }, 'app-id': { type: 'string' } } });
  if (!values.manifest) throw new Error('Provide --manifest /private/path/list.json.');
  const snapshot = await readSnapshot(values.manifest);
  const owner = values['telegram-user-id'] === undefined ? undefined : telegramOwner(values['telegram-user-id']);
  if (!values.apply) {
    console.log(JSON.stringify({ status: 'validated', count: snapshot.list.wishes.length, photos: snapshot.photos.size, fingerprint: snapshot.fingerprint }));
    return;
  }
  if (!owner) throw new Error('--apply requires --telegram-user-id.');
  const appId = values['app-id'];
  if (!appId || !/^app\d+$/.test(appId)) throw new Error('--apply requires the target --app-id app123.');
  if (process.env.TGCLOUD_DEBUG || process.env.TG_CLOUD_API_URL || process.env.TGCLOUD_BETA) {
    throw new Error('Unset TGCLOUD_DEBUG, TG_CLOUD_API_URL and TGCLOUD_BETA before import.');
  }
  const pkg = JSON.parse(await readFile(new URL('../node_modules/@tgcloud/cli/package.json', import.meta.url), 'utf8'));
  if (pkg.version !== '0.2.0') throw new Error('Import requires @tgcloud/cli 0.2.0.');
  const { peekToken } = await import('@tgcloud/cli/src/core/credentials.js');
  const token = peekToken();
  if (!token || token.split(':')[0] !== appId) throw new Error('Telegram CLI credentials must match --app-id.');
  const { runFunction } = await import('@tgcloud/cli/src/api/endpoints.js');
  const name = 'endpoints/importWishlist';
  const ts = (await import('typescript')).default;
  const sourceFile = await readFile(new URL('./import-wishlist-cloud.ts', import.meta.url), 'utf8');
  const source = ts.transpileModule(sourceFile, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, removeComments: true,
  } }).outputText;
  const result = await applySnapshot(snapshot, owner, async payload => {
    try {
      return (await runFunction(token, name, { [name]: source }, payload, {})).result;
    } catch {
      throw new Error('Telegram did not confirm the ' + payload.operation + ' operation. Retry with the same snapshot.');
    }
  });
  console.log(JSON.stringify(result));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Import failed.');
    process.exitCode = 1;
  });
}
