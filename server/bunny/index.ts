import './register.ts';
import { botUsername } from '../auth.ts';
import { migrate, db } from './database.ts';

if (!process.env.TELEGRAM_BOT_TOKEN || !botUsername) throw new Error('Set TELEGRAM_BOT_TOKEN and TELEGRAM_BOT_USERNAME.');
const seed = process.env.SEED_TELEGRAM_USER_ID;
if (seed && (!/^[1-9]\d*$/.test(seed) || !Number.isSafeInteger(Number(seed)))) throw new Error('Invalid SEED_TELEGRAM_USER_ID.');

try {
  await migrate();
  const settings = [['bot_username', botUsername]];
  if (seed !== undefined) settings.push(['seed_telegram_user_id', seed]);
  for (const [name, value] of settings) {
    await db.run('INSERT INTO wishlist_settings (name, value) VALUES (:name, :value) '
      + 'ON CONFLICT(name) DO UPDATE SET value = excluded.value WHERE value <> excluded.value', { ':name': name, ':value': value });
  }
} catch (error) {
  // Database errors may carry raw SQL, bindings or the remote HTTP body.
  console.error('Bunny Database initialization failed.', error instanceof Error ? error.name : 'Error');
  process.exit(1);
}

const { createBunnyServer } = await import('./http.ts');
const server = createBunnyServer();
server.listen(Number(process.env.PORT || 8080), '0.0.0.0');
process.once('SIGTERM', () => server.close());
process.once('SIGINT', () => server.close());
