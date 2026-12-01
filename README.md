# IWant

Telegram Mini App для вишлистов. Клиентское SPA на Svelte, HTML, CSS и TypeScript собирается Vite. В Telegram клиент вызывает нативные Serverless endpoints. Встроенная SQLite хранит списки, брони, историю и фотографии.

## Локальный запуск

Нужен Node.js 22.18 или новее.

```sh
npm ci
npm run build
npm start
```

Приложение доступно на http://localhost:4174. Для разработки запусти `npm run dev:api` и `npm run dev` в двух терминалах. `server/` — HTTP-адаптер для локальной разработки и проверок. Его настройки описаны в [образце .env](.env.example).

## Telegram Serverless

```sh
npm run build:cloud
```

Команда создаёт статический сайт в `dist/`, включая `release.json`, и серверные модули в `tgcloud/`. Исходники серверных модулей остаются в `cloud/`. Для подтверждения личности клиента endpoints используют Telegram-контекст. Облачная сборка открывает личные списки из Telegram. [Документация Telegram](https://core.telegram.org/bots/serverless/)

Порядок подключения бота, выпуска версии, миграции и отката описан в [инструкции релиза](docs/release.md). Выдача заранее заполненного списка и работа превью описаны в [руководстве по эксплуатации Telegram Serverless](docs/telegram-serverless.md).

## Структура

- `src/app/` — запуск, навигация и восстановление после обновления.
- `src/features/wishlists/`, `src/features/editor/`, `src/features/history/` — интерфейс и стили функций.
- `src/platform/` — Telegram SDK и транспорт. `src/shared/` — общие компоненты и типы. `src/styles/` — базовые стили.
- `cloud/` — endpoints Telegram, SQLite и серверная логика. `server/` — локальная разработка и тестирование.
- `tests/` и `benchmarks/` — сценарии совместимости, браузерные проверки и замеры.

## Оформление

«Витрина» открывается в палитре «Бумага». Любой цвет можно выбрать вручную в меню «Палитра». Выбор сохраняется на устройстве. Для прямого предпросмотра добавь к адресу `?tone=paper`, `?tone=rose` или `?tone=blue`.

В Telegram меню «Палитра» также поддерживает подбор через TypeSafe JEV. Для запроса требуется согласие пользователя и ключ на стороне Telegram Serverless. [Как работает JEV](docs/jev.md) · [Как установить ключ](docs/secrets.md)

Для оформления бота в BotFather подготовлены [превью Mini App 640 × 360](media/telegram/iwant-preview-640x360.png) и [аватар 640 × 640](media/telegram/iwant-bot-avatar.png).

## Проверки

```sh
npx playwright install chromium
npm run check
npm test
npm run test:cloud
npm run build
npm run benchmark -- --output /tmp/wishlist-benchmark.json
```

Тесты используют временные базы. Для уже установленного Chromium можно указать `PLAYWRIGHT_CHROMIUM_EXECUTABLE`. Цифры исходного MVP и сценарий измерений опубликованы в [BENCHMARKS.md](BENCHMARKS.md).

Код распространяется по [MIT](LICENSE). Manrope поставляется по [SIL OFL](public/fonts/manrope-OFL.txt), фотографии демо — по [лицензии Unsplash](https://unsplash.com/license).
