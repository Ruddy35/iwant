import { spawnSync } from 'node:child_process';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: {
  'bot-username': { type: 'string' },
  'seed-user-id': { type: 'string' },
} });
const username = values['bot-username'];
const seed = values['seed-user-id'];
if (username === undefined && seed === undefined) throw new Error('Provide --bot-username or --seed-user-id.');
if (username !== undefined && !/^[a-z\d_]{5,32}$/i.test(username)) throw new Error('Bot username must omit @.');
if (seed !== undefined && seed !== 'off' && (!/^\d+$/.test(seed) || !Number.isSafeInteger(Number(seed)) || Number(seed) <= 0)) {
  throw new Error('Seed user must be a positive Telegram ID or off.');
}
if (!process.env.TGCLOUD_TOKEN) throw new Error('Set TGCLOUD_TOKEN in the environment for this operation.');
const entries: [string, string][] = [];
if (username !== undefined) entries.push(['bot_username', username]);
if (seed !== undefined) entries.push(['seed_telegram_user_id', seed === 'off' ? '' : seed]);
const directory = await mkdtemp(join(tmpdir(), 'wishlist-cloud-config-'));
try {
  await cp('tgcloud', join(directory, 'tgcloud'), { recursive: true });
  await writeFile(join(directory, 'tgcloud.jsonc'), '{}\n');
  await writeFile(join(directory, 'tgcloud/endpoints/configureWishlist.js'), `
    import { db } from 'sdk';
    export default async function ({ entries }) {
      const bindings = {};
      const blocks = entries.map(([name, value], i) => {
        bindings[':name' + i] = name;
        bindings[':value' + i] = value;
        return '(:name' + i + ', :value' + i + ')';
      });
      const query = 'INSERT INTO wishlist_settings (name, value) VALUES ' + blocks.join(', ')
        + ' ON CONFLICT(name) DO UPDATE SET value = excluded.value';
      await db.run(query, bindings);
      return { updated: entries.map(item => item[0]) };
    }
  `);
  const cli = resolve('node_modules/@tgcloud/cli/bin/tgcloud.js');
  const invocation = spawnSync(process.execPath, [cli, 'run', 'endpoints/configureWishlist', JSON.stringify({ entries })], {
    cwd: directory, env: process.env, stdio: 'inherit',
  });
  if (invocation.error) throw invocation.error;
  if (invocation.status !== 0) process.exitCode = invocation.status || 1;
} finally {
  await rm(directory, { force: true, recursive: true });
}
