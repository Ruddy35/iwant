# IWant на Bunny

Клиент Svelte лежит в Bunny Storage. Bunny CDN обслуживает домен мини-приложения и направляет `/api/*` в один Node.js-контейнер Magic Containers. Списки, брони, история и фотографии хранятся в Bunny Database. Обновление контейнера использует ту же базу. Telegram нужен для запуска мини-приложения и проверки подписи пользователя. [Magic Containers](https://bunny.net/docs/magic-containers/) · [Bunny Database](https://bunny.net/docs/database/)

## Однократная подготовка

1. Создай отдельные **Storage Zone** и **Pull Zone** для IWant в панели Bunny. Запиши числовые ID обеих зон. Для своего домена добавь его в Pull Zone, настрой DNS и дождись рабочего HTTPS. Можно использовать штатный адрес `https://<zone>.b-cdn.net`. [Подключение CDN](https://bunny.net/docs/cdn/quickstart)
2. В GitHub открой **Settings → Environments → production**. Разреши выкладку из `main`. Добавь настройки из таблицы в **Environment secrets** и **Environment variables** соответственно.
3. Запусти **Actions → Publish release** на `main`. GitHub создаст тег, архив статики и манифест с digest образа GHCR. Новый пакет GHCR создаётся приватным. Для публичного проекта один раз открой видимость пакета `iwant` или подключи приватный GHCR как Image Registry в Bunny. [Видимость пакетов GitHub](https://docs.github.com/en/packages/learn-github-packages/configuring-a-packages-access-control-and-visibility) · [Реестры Magic Containers](https://bunny.net/docs/magic-containers/image-registries)

| Настройка | Тип | Для чего |
| --- | --- | --- |
| `BUNNY_API_KEY` | Секрет | Account API key Bunny для работы с зонами, контейнером и базой |
| `TELEGRAM_BOT_TOKEN` | Секрет | Токен бота из BotFather для проверки подписанных данных Mini App |
| `TELEGRAM_BOT_USERNAME` | Переменная | Имя этого бота без `@` для гостевых ссылок |
| `BUNNY_PULL_ZONE_ID`, `BUNNY_STORAGE_ZONE_ID` | Переменные | Числовые ID вручную созданных зон |
| `BUNNY_REGION` | Переменная | Код региона Magic Containers, например `DE` |
| `BUNNY_PUBLIC_URL` | Опциональная переменная | HTTPS-адрес, уже подключённый к Pull Zone |
| `BUNNY_APP_ID`, `BUNNY_APP_NAME` | Опциональные переменные | Явный ID или имя приложения. Имя по умолчанию `iwant` |
| `BUNNY_DATABASE_ID`, `BUNNY_DATABASE_NAME` | Опциональные переменные | Явный ID или имя базы. Имя по умолчанию `iwant` |
| `BUNNY_DATABASE_REGION`, `BUNNY_DATABASE_STORAGE_REGION` | Опциональные переменные | Регион записи и место хранения новой базы. Хранилище по умолчанию `eu-west-1` |
| `BUNNY_REGISTRY_ID` | Опциональная переменная | ID реестра Bunny для приватного образа GHCR |
| `BUNNY_DATABASE_TOKEN`, `BUNNY_STORAGE_PASSWORD` | Опциональные секреты | Токен существующей базы и пароль Storage Zone при отдельной выдаче |
| `JEV_API_KEY` | Опциональный секрет | Ключ провайдера оформления |

Для `TELEGRAM_BOT_USERNAME`, `BUNNY_PULL_ZONE_ID`, `BUNNY_STORAGE_ZONE_ID` и `BUNNY_REGION` используй **Environment variables**. Если переменная пуста или отсутствует, workflow использует одноимённый секрет.

Magic Containers и Bunny Database должны быть доступны в аккаунте. Первый `apply` может создать оба ресурса. Если база уже создана, укажи её явный ID. Токен для записи в базу создаётся через API, если у контейнера его ещё нет и оператор не передал свой. [Magic Containers API](https://bunny.net/docs/magic-containers/api-reference) · [Database API](https://bunny.net/docs/database/api-reference)

## План и применение

1. Открой **Actions → Deploy IWant to Bunny**. Запусти `plan` с тегом релиза и полным Git SHA. План показывает изменения ресурсов, файлы и пути очистки кэша. Скопируй из результата `planDigest`.
2. Проверь план. Запусти `apply` с тем же тегом, SHA и digest. До записи workflow заново сравнивает состояние. При расхождениях нужен свежий план. После частичной выкладки план покажет оставшиеся изменения.
3. Workflow дожидается здоровья контейнера, загружает файлы и проверяет публичный адрес. Открытые вкладки продолжают получать прошлые хешированные чанки. `index.html` и `release.json` перепроверяются, а ответы `/api/*` обходят CDN-кэш и получают `no-store`. [Порядок Edge Rules](https://bunny.net/docs/cdn/edge-rules/ordering) · [Очистка кэша Bunny](https://bunny.net/docs/cdn/purge-cache)
4. После проверки CDN workflow выставляет в Telegram кнопку **IWant** с этим HTTPS-адресом. Он также обновляет имя, полное и короткое описание бота на русском и английском и аватарку по плану. Английский служит языком по умолчанию. [Методы Bot API](https://core.telegram.org/bots/api#setmyname) · [Кнопка меню](https://core.telegram.org/bots/api#setchatmenubutton)

Для отката спланируй и примени предыдущий **Bunny**-релиз. GitHub связывает архив статики, commit и digest образа. База движется вперёд с совместимыми добавочными миграциями.

## Mini App в BotFather

План включает блок `telegramBotFather` с адресом CDN, целевой ссылкой `/app`, текстами на обоих языках и файлом превью. Для Main Mini App включи запуск из профиля и укажи CDN в настройках бота. Для ссылки `t.me/<bot>/app` зарегистрируй отдельный короткий адрес `app` через `/newapp` в BotFather, с названием `IWant` и тем же URL. Через `/myapps` можно отредактировать уже созданную карточку. Bot API показывает, включена ли Main Mini App. URL Main Mini App и текущее состояние `/app` в этом API недоступны. [Main Mini App](https://core.telegram.org/bots/webapps#launching-the-main-mini-app) · [Именованные ссылки](https://core.telegram.org/api/links#direct-mini-app-links)

Для русской и английской галерей Main Mini App используй один файл [превью 640 × 360 без текста](../media/telegram/iwant-preview-640x360.png). Галерею редактирует аккаунт владельца. Для именованной карточки Telegram документирует по одному названию, описанию и изображению. [Галерея Main Mini App](https://core.telegram.org/api/bots/webapps#main-mini-app-previews) · [Карточка именованного приложения](https://core.telegram.org/constructor/botApp)

## Импорт списка на аккаунт Telegram

Подготовь [снимок с подарками и фото](import-wishlist.md#подготовка-снимка) вне Git. Выдай оператору отдельный токен с правом записи в целевую Bunny Database и установи `BUNNY_DATABASE_URL` и `BUNNY_DATABASE_TOKEN` в окружении процесса. Команда проверяет снимок без доступа к базе. `--apply` записывает его для указанного Telegram ID и проверяет порядок. Повторная выдача сохраняет внесённые владельцем правки. [Подключение к Bunny Database](https://bunny.net/docs/database/connect/authorization)

```sh
node scripts/bunny-import.ts --manifest /private/snapshot/list.json
node scripts/bunny-import.ts --manifest /private/snapshot/list.json --telegram-user-id 123456789 --apply
```
