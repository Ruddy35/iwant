# Хочу

Telegram Mini App для вишлистов. Интерфейс на HTML, CSS, TypeScript и Svelte собирается Vite как клиентское SPA. Отдельный API на TypeScript запускается в Node.js и хранит данные в SQLite.

## Запуск

Нужен Node.js 22.18 или новее.

```sh
npm ci
npm run build
npm start
```

Открой http://localhost:4174. Для разработки запусти `npm run dev:api` и `npm run dev` в отдельных терминалах.

## Telegram

1. Запусти приложение на хосте с HTTPS. База `DATABASE_PATH` и каталог `PREVIEW_PATH` должны находиться на постоянном диске. По умолчанию каталог превью создаётся рядом с базой.
2. Скопируй `.env.example` в `.env` и укажи `TELEGRAM_BOT_TOKEN` и `TELEGRAM_BOT_USERNAME` без символа `@`.
3. Укажи HTTPS-адрес в BotFather в настройках Main Mini App. Для запуска используй `https://t.me/<bot>?startapp&mode=compact`. На iOS и Android приложение запрашивает полноэкранный режим с Telegram API 8.0. Desktop и Web открываются в обычном окне Telegram.

Для заранее заполненного списка укажи `SEED_TELEGRAM_USER_ID`. При первом подтверждённом запуске этот пользователь получит редактируемую копию примера из [src/demo.ts](src/demo.ts). Выдача однократная, даже если владелец удалит копию. Содержимое можно задать перед запуском.

В браузере создание списка и гостевая бронь привязаны к сессии браузера. В Telegram владение и бронь привязаны к подтверждённому аккаунту.

## Модули

- `src/WishlistView.svelte` и `src/ListsView.svelte` показывают список и каталог.
- `src/ActionDialog.svelte` и `src/PreviewEditor.svelte` отвечают за редактирование, фото и бронь с необязательной датой.
- `server/lists.ts` хранит списки и управляет бронью. `server/activity.ts` и `src/Timeline.svelte` дают владельцу историю открытий, просмотров, переходов и изменений брони.
- `server/previews.ts` подбирает фото из Open Graph или Twitter Cards, сохраняет импортированные и загруженные файлы. При ошибке можно оставить карточку без фото, обновить подбор, вставить ссылку на своё фото или загрузить файл до 5 МБ. Принятое фото хранится локально.

«На день рождения» — заполненный пример. «Моя обсессия» доступна в «Моих списках» как снимок исходного публичного списка без карточек. Фото примера с [Unsplash](https://unsplash.com/).

## Проверки

```sh
npx playwright install chromium
npm run check
npm test
npm run benchmark -- --output /tmp/wishlist-benchmark.json
```

Для бенчмарка нужна свежая сборка `npm run build`. Тесты и замеры запускают API на отдельном локальном порту с временной базой. Для установленного Chromium можно задать `PLAYWRIGHT_CHROMIUM_EXECUTABLE`.

[Результаты сравнения с предыдущей сборкой](BENCHMARKS.md).
