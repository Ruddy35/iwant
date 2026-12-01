import { readFileSync } from 'node:fs';
import { runFunction } from '@tgcloud/cli/src/api/endpoints.js';
import { peekToken } from '@tgcloud/cli/src/core/credentials.js';
import { askPassword, closePrompts } from '@tgcloud/cli/src/utils/prompt.js';

const moduleName = 'endpoints/configureJev';
const source = `import { db } from 'sdk';
export default async function ({ key }) {
  await db.run(
    "INSERT INTO wishlist_settings (name, value) VALUES ('jev_api_key', :key) ON CONFLICT(name) DO UPDATE SET value = excluded.value",
    { ':key': key },
  );
  return true;
}`;

async function configure() {
  const appId = process.argv[2];
  if (process.argv.length !== 3 || !/^app\d+$/.test(appId)) {
    throw new Error('Укажите публичный идентификатор бота: node scripts/jev-key.ts app123456');
  }
  const { version } = JSON.parse(readFileSync(new URL('../node_modules/@tgcloud/cli/package.json', import.meta.url), 'utf8'));
  if (version !== '0.2.0') throw new Error('Для настройки требуется @tgcloud/cli версии 0.2.0.');
  // The pinned client can trace request bodies and override the Telegram origin.
  if (process.env.TGCLOUD_DEBUG || process.env.TG_CLOUD_API_URL || process.env.TGCLOUD_BETA) {
    throw new Error('Перед настройкой отключите TGCLOUD_DEBUG, TG_CLOUD_API_URL и TGCLOUD_BETA.');
  }
  const token = peekToken();
  if (!token || token.split(':')[0] !== appId) {
    throw new Error('Проверьте публичный ID и авторизацию Telegram CLI для этого бота.');
  }
  const key = await askPassword(`Введите ключ JEV для ${appId} (ввод скрыт): `);
  closePrompts();
  if (!key || /\s|\p{Cc}/u.test(key)) throw new Error('Введите ключ JEV одной строкой без пробелов.');

  // Bypass the CLI formatter: it prints every argument, even without --debug.
  // The operator module exists only in this request and receives the key as data.
  try {
    const reply = await runFunction(token, moduleName, { [moduleName]: source }, { key }, {});
    if (reply?.result !== true) throw new Error();
  } catch {
    // Server diagnostics may include arguments. Print only a local message.
    throw new Error('Запись не подтверждена. Проверьте соединение, токен и таблицу wishlist_settings. Команду можно повторить.');
  }
  console.log(`Ключ JEV записан для ${appId}.`);
}

try {
  await configure();
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Не удалось записать ключ.');
  process.exitCode = 1;
}
