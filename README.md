# IWant

Telegram Mini App для вишлистов. Клиентское SPA на Svelte, HTML, CSS и TypeScript собирается Vite. В продакшене Bunny Storage и CDN отдают сайт, Magic Containers обслуживает API, Bunny Database хранит данные.

## Локальный запуск

Нужен Node.js 22.18 или новее.

```sh
npm ci
npm run build
npm start
```

Приложение доступно на http://localhost:4174. Для разработки запусти `npm run dev:api` и `npm run dev` в двух терминалах. `server/` — HTTP-адаптер для локальной разработки и проверок. Его настройки описаны в [образце .env](.env.example).

## Bunny

```sh
npm run build:bunny
```

GitHub Actions выпускает статический архив и образ API. Отдельный workflow сравнивает состояние Bunny, показывает план и применяет его по digest. [Настройка Bunny, релиз, откат и импорт](docs/bunny.md)

## Структура

- `src/app/` — запуск, навигация и восстановление после обновления.
- `src/features/wishlists/`, `src/features/editor/`, `src/features/history/` — интерфейс и стили функций.
- `src/platform/` — Telegram SDK и транспорт. `src/shared/` — общие компоненты и типы. `src/styles/` — базовые стили.
- `cloud/` — существующие SQL-модули и обработчики API. `server/bunny/` — рабочий HTTP-адаптер для Bunny. `server/` — локальный HTTP-адаптер.
- `scripts/bunny/` — сравнение и настройка ресурсов Bunny, загрузка статики и проверка релиза.
- `tests/` и `benchmarks/` — сценарии совместимости, браузерные проверки и замеры.

## Оформление

Клиент поддерживает «Гламур» и «Брутализм». При первом запуске в Telegram сервер подбирает оформление через JEV. При недостаточной уверенности клиент предлагает ручной выбор. Сохранённое оформление сразу применяется при следующих запусках. В обычном браузере для предпросмотра доступны `?design=glam` и `?design=brut`. [Серверная интеграция JEV](docs/jev.md) · [Настройка ключа](docs/secrets.md)

В `media/telegram/` лежат файлы второго раунда для оформления бота: [логотип SVG](media/telegram/iwant-logo.svg), [превью Mini App 640 × 360](media/telegram/iwant-preview-640x360.png) и [аватар 640 × 640](media/telegram/iwant-bot-avatar.png).

## Проверки

```sh
npx playwright install chromium
npm run check
npm test
npm run test:cloud
npm run test:bunny
npm run build
npm run benchmark -- --output /tmp/wishlist-benchmark.json
```

Тесты используют временные базы. Для уже установленного Chromium можно указать `PLAYWRIGHT_CHROMIUM_EXECUTABLE`. Цифры исходного MVP и сценарий измерений опубликованы в [BENCHMARKS.md](BENCHMARKS.md).

Код распространяется по [MIT](LICENSE). Лицензии SIL OFL для шрифтов лежат в [public/fonts](public/fonts/). Фотографии примера входят в пакет дизайнера и поставляются по [лицензии Unsplash](https://unsplash.com/license).
