import { parseArgs } from 'node:util';
import { applySnapshot, readSnapshot, telegramOwner } from './import-wishlist.ts';

const { values } = parseArgs({ options: {
  manifest: { type: 'string' }, apply: { type: 'boolean' }, 'telegram-user-id': { type: 'string' },
} });

async function main() {
  if (!values.manifest) throw new Error('Provide --manifest /private/path/list.json.');
  const snapshot = await readSnapshot(values.manifest);
  const owner = values['telegram-user-id'] === undefined ? undefined : telegramOwner(values['telegram-user-id']);
  if (!values.apply) {
    return { status: 'validated', count: snapshot.list.wishes.length, photos: snapshot.photos.size, fingerprint: snapshot.fingerprint };
  }
  if (!owner) throw new Error('--apply requires --telegram-user-id.');
  await import('../server/bunny/register.ts');
  const { migrate } = await import('../server/bunny/database.ts');
  const { default: importWishlist } = await import('./import-wishlist-cloud.ts');
  await migrate();
  return applySnapshot(snapshot, owner, payload => importWishlist(payload as Parameters<typeof importWishlist>[0]));
}

main().then(result => console.log(JSON.stringify(result))).catch((error: unknown) => {
  // Remote errors may contain SQL values. Local validation and aggregate results are safe to display.
  console.error(error instanceof Error && error.name === 'Error' ? error.message : 'Bunny import failed.');
  process.exitCode = 1;
});
