# English Audio Reader (`earApp`) · MONOLITH v5.55

Офлайн-first PWA для чтения и прослушивания книг на английском языке, интервального повторения лексики (SRS) и прицельной подготовки к **IELTS (ориентир B2 → C1)**.  
Оптимизирован под управление одной рукой в **Android Chrome** (Samsung Galaxy S24 FE, 360–412 CSS px), работает полностью без сборки и внешних npm-зависимостей (чистые ES-модули, HTML5, CSS).

---

## Возможности

### Чтение и аудио
- **Три режима чтения:** «Слушать» (полноэкранный аудиоплеер с сегментированной шкалой глав), «Вместе» (синхронное чтение с пословной караоке-подсветкой) и «Читать» (чистая страница без аудиоэлементов).
- **Приватные локальные книги:** импорт текстовых архивов `.zip` и аудиокниг `.m4b` напрямую в **OPFS** устройства (файлы не загружаются на сервер и не попадают в Git).
- **Инструменты аудирования:** сдвиг подсветки под Bluetooth-наушники (`±300 мс`), Smart Resume (−1 абзац / −4 предложения после паузы), петля фразы A–B, Shadowing-паузы, режим размытого текста (`blur`), ночной экран с блокировкой от случайных касаний (удержание 1 с) и таймер сна.
- **Очередь «С прогулки»:** откладывание фраз в 1 тап в режиме «Слушать», последующее прослушивание через изолированный плеер и read-only разбор с ИИ без сдвига позиции основной книги.
- **Беглое чтение (Fluency):** 3-минутный режим повторного чтения без отвлечений с оценкой темпа (WPM) и сохранением рекордов.

### Словарь v2 и тренажёр SRS
- **Двухслойный English-first словарь:** локальные core-шарды + онлайн ext-шарды, частотность Zipf, транскрипция UK/US, поиск идиом и фразовых глаголов с разрывом, блок C2-оригиналов и локальное британское произношение (`en-GB` TTS).
- **Адаптивный SRS (DSR / FSRS-принципы):** автоматическое усложнение стадий, честный учёт `active_passes` (только Cloze и `L1 → L2`), свайп-оценка и классические 4 кнопки, режим «На слух», Hands-free аудиоповтор с карманным OLED-экраном и быстрое сохранение слова долгим нажатием (Long Press).
- **Защита от иллюзии понимания:** многозначные карточки (`senses[]`, `contexts[]`, омонимы `card:lemma::slug`), ротация альтернативных контекстов переноса со 2-го повтора, режим `L1 → L2` с диктовкой 🎤 и контрастные пары похожих слов.

### IELTS Lab (4 режима, офлайн-кэш)
Единый вход **«🎓 IELTS · 3–5 мин»** на вкладке «Слова» работает поверх твоего словаря (книги + колода IELTS) и хранит проверенные задания в `ear_ai_cache_db` v3:
1. **Academic Collocation Cloze:** сначала свободный ввод, затем 4 варианта; 3-слойная защита от двусмысленности (коллокационный якорь + локальный валидатор + детерминированный батч-судья на `temperature: 0` + кнопка «⚑ Спорно»).
2. **Paraphrase Match (Reading T/F/NG & Headings):** микроабзац + 3 перефразировки с классическими ловушками IELTS и подсветкой доказательной строки.
3. **Speaking 45s Micro-Challenge (Part 2 / Part 3):** таймер 45 с, `continuous`-диктовка 🎤, живой детектор словоформ, 18 встроенных офлайн-вопросов и проверка естественности устной речи.
4. **Register Upgrade (Writing Task 2, B1 → C1):** переписывание фразы в академический стиль с hedging, точечные правки по цитатам и обязательная 2-я попытка.
- Офлайн-черновики (`ear_ielts_drafts_v1`), автоматический фильтр регистра (`literary` / `slang`), мягкий возврат проблемных слов в SRS (`flagOutputWeak`) и строгий запрет на выдуманные числовые Band-оценки.

### ИИ-репетитор (BYOK)
- **Свои ключи (Bring Your Own Key):** Google Gemini (передача ключа в заголовке `x-goog-api-key`), Groq и OpenRouter, пулы ключей с ротацией и persistent cooldowns (`Retry-After` и тихоокеанская полночь для Gemini).
- **Двухпрофильный роутинг (`Deep` / `Fast`):** сложные задачи (IELTS, судья, разбор фразы, проверка Output) идут через слот `geminiDeep` с думанием и автоповтором при `MAX_TOKENS`, а фоновый анализ главы — через быстрый каскад.
- **Разборы и Output:** заметки на полях с тегами регистра, Connected Speech на `0.80×` с фразовым ударением, микро-пересказ главы, мини-практика 1 фразы и напоминание сцены после долгого перерыва.
- **Приватность:** ключи хранятся только в `localStorage` устройства и никогда не попадают в IndexedDB-бэкапы и экспорты; отправка текста включается только после явного согласия в модальном `<dialog>`.

### Визуал, атмосфера и профиль
- **6 тем оформления** (`rammstein`, `rusty-parchment`, `rusty-lake`, `midnight-glow`, `editorial-light`, `stalker-pda`) с динамическим `<meta name="theme-color">`, `color-scheme`, OLED-диммером и проверкой WCAG-контраста в CI.
- **9 встроенных офлайн-шрифтов** `.woff2` (кириллица + латиница) с живым превью и гибкой типографикой.
- **Кабинет памяти и звук:** 68 SVG-реликвий, 6 дел Дейла, Карта пути, Досье дня, Ледяные кубы, награда за возвращение, учёт слов в речи/письме и генеративный Web Audio движок (6 музыкальных тем + 5 звуковых погод без аудиофайлов), Зона с 12 артефактами, поясом на 2 слота, журналом, тайниками глав, ростом памяти, тремя вкладками и Архивом фраз.

---

## Быстрый старт

### Локальный запуск

Не открывай `public/index.html` через `file://` — ES-модули и Service Worker требуют HTTP/HTTPS:

```bash
py -3 -m http.server 8080 -d public
# или
python3 -m http.server 8080 -d public
```

Открой http://localhost:8080. На локальном HTTP без HTTPS часть функций вроде OPFS и Service Worker работает в сессионном режиме; полноценный офлайн активен на localhost и HTTPS GitHub Pages.

### Установка на Android (GitHub Pages)

- Открой опубликованный сайт в Chrome на Android → меню ⋮ → «Добавить на главный экран».
- В Полке нажми «+ Добавить книгу (.zip)», затем подключи соответствующий `.m4b` с устройства.
- В Настройках → Система и ИИ → Память и офлайн скачай офлайн-словарь (core_files).
- Для офлайн-озвучки слов установи в Android системный голос «Речевые сервисы Google → Английский (Великобритания)».
- Для ИИ-репетитора и IELTS Lab добавь один или несколько API-ключей в Настройках → Система и ИИ → ИИ-репетитор и нажми «Проверить ключи и модели».

### Структура репозитория

```text
.
├── .github/workflows/pages.yml   # CI (Sanity Check, WCAG-контраст, unit-тесты) и деплой GitHub Pages
├── CURRENT_SPEC.md               # Актуальная техническая спецификация контрактов и версий
├── DATA_CONTRACT.md              # Исторический журнал контрактов релизов
├── tests/core.test.mjs           # Unit-тесты на встроенном node:test
└── public/
    ├── index.html                # Точка входа PWA
    ├── sw.js                     # Атомарный Service Worker (SHELL_CACHE + DATA_CACHE + EXT_CACHE)
    ├── manifest*.webmanifest     # Манифесты и 7 вариантов иконок
    ├── css/                      # 12 модулей стилей (themes, fonts, layout, reading, srs, ai_tutor, ielts…)
    ├── js/                       # 18 ES-модулей (app, storage, audio, reader, reading, dictionary, srs, learning, profile, sound, art, offline, ai_tutor, ielts, zip, icons, library, zone)
    ├── fonts/                    # 18 локальных шрифтов .woff2 (9 семейств)
    └── data/                     # Каталог library.json и открытый словарь v2
```

### Тесты и CI

Локальный запуск автотестов (требуется Node.js 18+):

```bash
node --test tests/core.test.mjs
```

При каждом git push в ветку main workflow `.github/workflows/pages.yml` автоматически проверяет: синхронность `SHELL_CACHE` и всех путей `SHELL_PATHS` между `sw.js` и `offline.js`; наличие и непустоту всех файлов App Shell и шрифтов из `fonts.css`; Zero-XSS guard; CSS semantic & WCAG Contrast Check по всем 6 темам в `themes.css`; синхронность `CURRENT_SPEC.md` и `APP_VERSION`; синтаксис всех JS-модулей (`node --check`) и прохождение `tests/core.test.mjs`.

### Бэкапы и обновление

Полный JSON-бэкап (Слова → Управление → Резервные копии) сохраняет настройки, прогресс чтения, закладки, SRS-карточки и профиль; импорт выполняет неразрушающий merge (не затирает более свежие реликвии, историю, `senses[]`/`contexts[]` и локальное согласие ИИ). CSV-экспорт: отдельный экспорт для Anki (`ear_srs_anki_*.csv`) и безопасный для таблиц Excel (`ear_srs_excel_safe_*.csv` с защитой от формульных инъекций). Обновление PWA: в самом низу Настроек Хаба доступны кнопки «Проверить обновления» и неразрушающее «Обновить принудительно (сброс оболочки)» — кэш словарей, книги OPFS, IndexedDB и ключи ИИ при обновлении не затрагиваются.

### Автор

Разработано Дмитрием Мерзляковым. © 2026 Дмитрий Мерзляков. Все права защищены.

## Релиз v3.0 · Rusty Lake × S.T.A.L.K.E.R. (исторический)
- Шестая тема **«КПК Зоны»** (`stalker-pda`) с WCAG-безопасной палитрой, общими `--r-*`/`--z-*` токенами и тихой текстурой только в карточках кабинета.
- **Вылазка 60 сек** из кабинета или по `?expedition=1`: сначала закладки с прогулки, затем 3 слова из очереди SRS, затем минута слуха, затем офлайн Speaking 45 сек. Две равные кнопки, без давления и без штрафов.
- **12 артефактов Зоны** — отдельный реестр, не затрагивающий 68 реликвий. Пояс вмещает 2 предмета; их эффекты только косметические, навигационные или атмосферные и никогда не меняют FSRS.
- **Память и рост:** горизонт памяти, зрелость колоды, funnel и WPM SVG, месячные срезы ≤24, архив фраз ≤150 с сохранением формулировки. Числовые IELTS Band не выдумываются.
- **Тишина во время чтения:** тайники глав, журнал, артефакты и детерминированные сюрпризы через 6–10 активных дней показываются только между сессиями или в досье кабинета.
- Оболочка: 63 пути, `ear-shell-v30-1`; бэкапы неразрушающие, `ear_pwa_db` v1 и `ear_ai_cache_db` v3 не мигрируются.


## Релиз v3.1 · завершение контракта, полировка и 7 иконок
- **Архив фраз:** публичный `savePhrase` принимает текст, источник, первую попытку и учебные леммы; книга, ИИ и IELTS сохраняют формулировку пользователя, а не `model_c1`. В Зоне три вкладки — «Артефакты», «Путь и рост», «Фразы».
- **Сюрпризы:** детерминированное окно 6–10 активных дней, один показ в день, проверки после SRS, главы, прогулки, IELTS, Fluency, вылазки и готовности профиля. Поверх чтения и голоса ничего не появляется.
- **7 иконок и манифестов:** седьмой вариант «КПК Зоны» (`icon-zone.svg`, `manifest-zone.webmanifest`), safe-circle `r=188`, maskable-записи и shortcut «Вылазка · 60 сек» во всех манифестах.
- **Оболочка:** историческая версия (число путей не актуально), `ear-shell-v31-1`, `APP_VERSION=3.1`, `APP_RELEASE=3.1`; `ear_pwa_db` v1 и `ear_ai_cache_db` v3 не мигрируются. 68 реликвий и 12 артефактов сохранены.
- **QA:** Node-тесты, CI-проверки, WCAG по 6 темам и реальный Chromium на 360×800/412×915, включая скрытые состояния, все вкладки Зоны, сохранение фраз, пояс, артефакты и `getBBox()`.



## v3.2

Paper Mode, Night reading surface, AWL-приоритет, IELTS Speaking 4-3-2, Bluetooth-калибратор ±600 мс и прозрачный AI ledger. Оболочка `ear-shell-v32-1`, без указания числа путей, без миграций БД.

## v3.3 · Умное чтение и визуальная память
- **Шапка:** один переключатель режимов `Вместе ▾` вместо второй полосы; тап по слову всегда открывает карточку слова, ИИ-заметка — по точке на полях.
- **Словарь:** до 3 значений, порог редкости `Zipf < 2.5` с авто-переводом, бейджи ценности, тихий счётчик `N/10`, ~170 цветов-свотчей и фото существительных (Wikipedia, офлайн-кэш).
- **ИИ:** `⚡ Быстро` / `✦ Качественно` с живым статусом; Connected Speech `🎧 Из книги` и `🎙 Вариант ИИ`.
- **SRS:** `🖼 Визуальный квиз` (Dual Coding).
- **Темы:** настраиваемая подсветка для всех 6 тем (яркость и площадь), на «Бумаге» скрыта.
- **Оболочка:** `ear-shell-v555-1`, 119 путей, без миграций БД.



## MONOLITH v5.55 — Hub Ergonomics, Vault Tap-to-Flip Checkout, Compact Notes & Toast Contrast
- Версии: `APP_VERSION=APP_RELEASE=5.55`, `SHELL_CACHE=ear-shell-v555-1` (119 путей, `./data/library.json` последним), `DATA_CACHE=ear-data-v551-1`; новых JS/CSS файлов в `public/` нет, модули Новостей, ИИ, Планнера, Расходов, SRS, облака, файлов Сейфа и локальной криптографии не менялись.
- Хаб: быстрая запись живёт в кнопке `+` шапки — короткий тап открывает чистый лист, удержание около 450 мс запускает голос; нижняя карточка и баннер USB убраны с главного экрана, а напоминание осталось в Настройках → Резервная копия.
- Сейф: номер карты показывается один раз под штрихкодом, фото переключается тапом по карте, просмотрщик получил отдельные ряды зума и действий; шапка сливается с фоном, а статус E2E честно учитывает вход и прошлую синхронизацию.
- Заметки: папки собраны в горизонтальную ленту, Секретная раскрывает пароль и E2E-статус только при выборе, компактные строки ведут в редактор, где живут чек-лист, закрепление, правка и удаление.
- Тосты: `editorial-light` и `rusty-parchment` используют непрозрачную контрастную пару `--toast-bg` / `--toast-fg`, включая `#hub-toast` и `.hub-toast`; все 12 палитр День/Ночь держат не ниже 7:1.
- Проверки: `tests/v555_ergonomics_polish.test.mjs` фиксирует жесты Хаба, переключение карты, два ряда инструментов, контекстную Секретную, компактные заметки, тост-токены и CI-инварианты. Подробности — в `CURRENT_SPEC.md`, раздел «v5.55».

## MONOLITH v5.54 — Complete UI Copy, Settings, Privacy Hints & In-App Guide Accuracy Sync
- Версии: `APP_VERSION=APP_RELEASE=5.54`, `SHELL_CACHE=ear-shell-v554-1` (119 путей, `./data/library.json` последним), `DATA_CACHE=ear-data-v551-1`; новых JS/CSS файлов в `public/` нет, CSS и `cloud_sync.js` не менялись.
- Тексты ИИ, Хаба, Сейфа и Заметок сверены с реальной синхронизацией: ключи ИИ и Секретная папка идут только запечатанными E2E-конвертами под Паролем №2 и Паролем №1, документы Сейфа — под Паролем №2, а карты магазинов остаются локальными.
- Баннер USB больше не обещает, что Сейф и секреты никогда не покидают устройство; настройки перечисляют Новости и словарную тренировку в облаке, а USB-бэкап — знакомые слова, очередь незнакомых, журнал Runglish и новостной дайджест.
- Руководство сохраняет ровно пять вкладок и описывает Word Tinder, 15 000 базовых лемм, FSRS, IELTS Lab, Runglish, Writing C1, быстрый ввод, Gentle English, корзину на 7 дней и фоновые Новости по 10 сферам; устаревший `Google-10k` удалён, а формы «492 клипа» и «284 клипа» исправлены.
- Подробности — в `CURRENT_SPEC.md`, раздел «v5.54».

## MONOLITH v5.53 — Fast & Resilient Background News Pipeline
- Версии: `APP_VERSION=APP_RELEASE=5.53`, `SHELL_CACHE=ear-shell-v553-1` (119 путей, `./data/library.json` последним), `DATA_CACHE=ear-data-v551-1`; новых JS/CSS файлов в `public/` нет.
- Новости собираются за 15–25 секунд: все новостные профили идут с нулевым thinking, сначала быстрые Groq/Gemini, три пачки одновременно, попытка 16 с и дедлайн 32 с; ссылки нормализуются, а сохранённые сферы больше не попадают в пропуски.
- Фоновый сбор переживает уход с экрана: беззвучный WAV не звучит и уступает книге, записи и речи, а возврат на вкладку один раз дособирает только оставшиеся сферы.
- Планнер: карточка переноса стала двухстрочной с кнопками по 44 px, сферы прокручиваются вертикально, а высота поля считается по нижней кромке с запасом под палец.
- Быстрый ввод: голос показывает `Слушаю…`, приглушает звук, объясняет каждую ошибку микрофона по-русски и один раз прогревает доступ; `editorial-light` получил те же метрики Inter, что и остальные темы.
- Подробности — в `CURRENT_SPEC.md`, раздел «v5.53».

## MONOLITH v5.52 — 360° Audit Stabilization Wave 2
- Версии: `APP_VERSION=APP_RELEASE=5.52`, `SHELL_CACHE=ear-shell-v552-1` (119 путей, `./data/library.json` последним), `DATA_CACHE=ear-data-v551-1`; новых JS/CSS файлов в `public/` нет.
- Закрытые диалоги «На кассе» и техлога больше не перекрывают экран, а ночной диммер Rammstein включается только при реальном приглушении света — поповеры внутри шторок остаются на месте.
- Все 12 палитр День/Ночь проходят WCAG AA: чекбоксы Word Tinder, ответы квизов, предупреждения Сейфа и заметок и поверхности ИИ-репетитора читаются без напряжения.
- Вернулись перетаскивание привычек с линией места и меню книги EN без обрезки; кнопки, чипы и вкладки получили тач-зоны не меньше 44 px.
- iPadOS Safari больше не увеличивает страницу при фокусе на поле: текстовые поля, списки и `textarea` используют 16 px.
- Подробности — в `CURRENT_SPEC.md`, раздел «v5.52».

## MONOLITH v5.51 — 360° Audit Stabilization Wave 1
- Версии: `APP_VERSION=APP_RELEASE=5.51`, `SHELL_CACHE=ear-shell-v551-1` (119 путей, `./data/library.json` последним), `DATA_CACHE=ear-data-v551-1`; новых JS/CSS файлов в `public/` нет, CSS и секретные модули не изменялись.
- Частотный консенсус пересобран из чистых источников: `public/data/freq_consensus.json` (`<= 420 КБ`, 15 008 базовых лемм, схема v2, только уникальные ранги `1..N`) без NSFW, имён, брендов и мусора; все AWL и ключевые C1-слова на месте.
- «Разобрать текст»: свайп не перехватывает кнопки, шаги доступны одним тапом, `promote()` защищён от повторного запуска, а академическая лексика не прячется при отсутствии частотного ранга.
- Модули общаются событиями: обновлённые ключи ИИ сразу снимают старые auth-паузы, облачный новостной дайджест перерисовывает открытую ленту, мёртвые события и экспорты удалены.
- Офлайн-кэш: JSON данных и манифесты пакетов обновляются через stale-while-revalidate, аудио остаётся cache-first; пакетные данные пишутся в `ear-data-v551-1`.
- iPad: холодный старт входа догревает Firebase и честно просит нажать «Войти» ещё раз; Safari `auth/popup-blocked` объясняется спокойно.
- E2E: куски файлов получают безопасное поколение `gen`, новые doc ID `e2e_vblob_<fileId>_<gen>_<idx>` совместимы со старыми; неудачная загрузка файла Сейфа показывает «Сохранено локально · не загружено в облако» и кнопку «Повторить загрузку».
- USB-бэкап: добавлены `vocab_triage`, `runglish` и `news` с настройками, без секретов, Сейфа и ключей ИИ.
- Подробности — в `CURRENT_SPEC.md`, раздел «v5.51».

## MONOLITH v5.50 — «Разобрать текст» и мобильная карточка «На кассе»
- Версии: `APP_VERSION=APP_RELEASE=5.50`, `SHELL_CACHE=ear-shell-v550-1` (119 путей, `./data/library.json` последним); новых JS/CSS файлов в `public/` нет, данные, аудио, шрифты и иконки не изменялись.
- Карточки лояльности «На кассе» на телефоне открываются на весь экран: штрихкод, QR или фото целиком внутри вьюпорта, номер карты читается, кнопка `✕` 44×44 и `Закрыть` всегда под рукой, горизонтального скролла нет.
- `📥 Разобрать текст` в Словах (SRS): офлайн-разбор вставленной статьи или отрывка книги — знакомое отсекается, незнакомое показывается свайп-карточками «Знаю» / «Не знаю» с предложением-контекстом и подсказкой перевода из словаря приложения (0 ИИ-токенов).
- Мультикорпусный консенсус частотности: `public/data/freq_consensus.json` (`<= 400 КБ`, ~15 000 лемм из NGSL, NAWL/AWL, wordfreq и Google-10k) задаёт порядок полезности; редкие слова помечаются «Редкое». Файл грузится лениво через `packs.js` и не входит в `SHELL_PATHS`.
- Личная база знакомых слов: мягкая калибровка «Топ-500» / «Топ-1000» и «+500 следующих» — только добавление, ручные отметки не стираются. Очередь незнакомых (до 1000 слов) одной кнопкой уходит в SRS с переводом, определением и вашим предложением из текста.
- Синхронизация `vocab_triage`: между устройствами едут только леммы и очередь, сам текст не уходит; знакомые слова объединяются по union и никогда не теряются.
- Подробности — в `CURRENT_SPEC.md`, раздел «v5.50».

## v5.2 — полировочный релиз
- Оболочка: 104 пути, `ear-shell-v52-1`, `APP_VERSION=5.2`, `APP_RELEASE=5.2`; офлайн-пакеты — отдельный кэш `ear-packs-v2`, 20-мегабайтные пакеты в `SHELL_PATHS` не входят.
- Структура: `public/js/` (ядро, `hub.js`, `packs.js`, `modules/*.js` — 13 модулей), `public/css/` и `public/css/modules/`, `public/sw.js`, `tests/core.test.mjs`, `.github/workflows/pages.yml`.
- Единая тема и День/Ночь для всех модулей (включая Планнер и Книги EN), актуальные модели ИИ с индикатором дневного остатка, защита локальных расходов при входе по коду, поэлементная установка оболочки и честные статусы скачивания пакетов.
- Подробности — в `CURRENT_SPEC.md`, раздел «v5.2».

### v5.3
Финальная полировка аудита 130: обновления только в Настройках (PIN-01), dock-контраст, тихий режим, единая типографика и строгая проверка ответов.


## v5.10 — экосистема и закалка
- Версии: `APP_VERSION=APP_RELEASE=5.10`, `SHELL_CACHE=ear-shell-v510-3` (112 путей, `library.json` последним); `public/data/**`, `public/audio/**`, `public/fonts/**` по-прежнему вне `SHELL_PATHS`.
- Мосты: привычка с `syncToPlanner` живёт делом в Планнере (`plannerCat`, `plannerTime`) без копий в `hub_planner_db`; отметка в любую сторону пишется в журнал привычек. Roadmap даёт тихий якорь дня и кнопку «Привязать привычку „IELTS Roadmap“» (`hub_roadmap_planner_v1`, по умолчанию включено).
- «Покупки» → Расходы: тост «Покупка закрыта · Записать в Расходы?» с «Записать» и «Отменить», форма `+ Расход` предзаполняется комментарием и датой; схема Firestore не менялась.
- Тихие локальные напоминания: подписки в день списания (31-е → последний день месяца) и одна строка о сроке Сейфа. Сейф пишет только `{ expires }` в `hub_vault_expiry_hints_v1`, эта метка заблокирована в `cloud_sync.js`.
- Закалка: чистый `#000000` у шести тёмных иконок подтверждён, «Выйти» из пространства защищено меткой `hub_expenses_left_ws_v1`, тесты `node --test` проходят из любой папки (пути от `import.meta.url`), версия `5.10` проходит CI-регэкспы.

## v5.7 — живое устройство, план IELTS и закрытие Фазы 4
- Версии: `APP_VERSION=APP_RELEASE=5.7`, `SHELL_CACHE=ear-shell-v57-1` (111 путей, `library.json` последним; добавлены `sound_controls.js`, `back_nav.js`, `inspector.js` и PNG-иконки).
- Живые баги: вход в Расходы по коду без `ws_` и с любым регистром; одна кнопка направления в Переводчике; 74 различимых значка привычек; музыка темы и шипение; Android «Назад» (слой → модуль → Хаб → двойное нажатие за 2 с); диалог «Главное дело дня уже выбрано».
- UI: Новости, пять карточек Настроек Хаба, ползунок скорости 0.70–1.25× в обоих ридерах, иконки `#000000` (серебро + шампань), `theme_color`/`background_color` = `#000000`.
- Роадмап: реальный план IELTS 1 дек 2026 → 1 мар 2027, «До экзамена: N дн.», «Отложенные дела», три чек-пойнта Writing в IELTS Lab.
- Фаза 4 целиком: голосовой мост Speaking↔Произношение, лесенка скорости Connected Speech, «Runglish Detox», слепая тренировка минимальных пар, «+ В слова», «Слов в словаре» → список SRS, боковой инспектор от 768 px, индикатор офлайна Математики, пауза вспоминания в «Аудио-повторе».
- Инварианты: Zero-XSS, BYOK-ключи вне бэкапов, Vault и секретные заметки локально, схема Расходов совместима, нет числовых Band-баллов и серий.

## v5.6 — стабилизация и полировка
- Версии: `APP_VERSION=APP_RELEASE=5.6`, `SHELL_CACHE=ear-shell-v57-1`; `public/data/**`, `public/audio/**`, `public/fonts/**` и PNG-иконки остаются вне архива кода.
- P0: SW-маршрут математики и `Response.error()`, полный USB-бэкап (включая `notes_secret` и `planner`), облачная очистка сохраняет `card.key`, раздельные лимиты провайдеров ИИ, согласие на аудио/поиск, MIME записи.
- P1/LUX: одна прокрутка настроек, док-скрим, лоток тем 3×2 с русскими названиями, один акцент SRS, `Гл. N` и сохранение позиции RU-ридера, таймер сна атмосферы, Range 206, `H:MM:SS`, порционные списки.
- Учёба: Runglish-радар в промптах ИИ и произношения, тихие ссылки Пульса. Числовых Band-баллов и серий-штрафов нет; мост IELTS → произношение, теневые ступени, Detox и минимальные пары вынесены на следующий релиз.

## v5.5 — стабилизация
- Оболочка: 104 пути, `ear-shell-v55-1`, `APP_VERSION=5.5`, `APP_RELEASE=5.5`; `public/data/**` и `public/audio/**` по-прежнему вне `SHELL_PATHS`.
- Закрыты шесть подтверждённых дефектов QA v5.4 и проверены десять диагностических сценариев на 360×800, 768×1024 и 1440×900.
- Палитры шести тем, двухцветные свотчи, «Домик» с крыльцом и обе симметричные шестерёнки не менялись.

## v5.4 — визуальная полировка
- Оболочка: 104 пути, `ear-shell-v54-1`, `APP_VERSION=5.4`, `APP_RELEASE=5.4`; `public/data/**` и `public/audio/**` по-прежнему вне `SHELL_PATHS`.
- Контраст: режимные `--card-bg` для всех 12 комбинаций тем, исправлены карточки книг, бейджи и обслуживание; Playwright-проверка 360×800.
- Свотчи шести тем — единые двухцветные градиенты; сами палитры не менялись.
- «Домик» с крыльцом, монохромный лист Ридера, без дублей заголовков; runtime-фильтр мусорных цитат.





## v5.11 — люксовая визуальная полировка
- Версии: `APP_VERSION=APP_RELEASE=5.11`, `SHELL_CACHE=ear-shell-v511-1` (112 путей, `library.json` последним); `public/data/**`, `public/audio/**`, `public/fonts/**` вне `SHELL_PATHS`.
- Хаб: 42×42 зоны нажатия и 22 px иконки, приветствие слева и дата справа одной строкой, три сетки по четыре плитки, подвал из трёх строк без дисклеймера; монолит пасхалки — SVG через `createElementNS`.
- Привычки: окна 3/5/7/10 дней, сегодня первая ячейка, подписи внутри ячеек, `10 дн.` в сетке 2×5. Настройки: без угловых щелей, с заголовками секций. RU-ридер: кнопки скорости по центру. Книги EN: контраст на тёмной бумаге без белой завесы.

## v5.12 — целостность данных и восстановление
- Версии: `APP_VERSION=APP_RELEASE=5.12`, `SHELL_CACHE=ear-shell-v512-1` (114 путей, `library.json` последним); добавлен `public/js/sync_merge.js`.
- Гидратация перед отправкой, слияние по id/updatedAt, защита чужого аккаунта и лимит размера раздела.
- Импорт Сейфа и карт из USB-архива; приватные данные по-прежнему только на устройстве.

## v5.18 — мультипровайдерный трёхуровневый ИИ, живой статус и глубокие промпты
- Версии: `APP_VERSION=APP_RELEASE=5.18`, `SHELL_CACHE=ear-shell-v518-1` (114 путей, `library.json` последним); `SHELL_PATHS` совпадает в `sw.js` и `offline.js`.
- Ключи: до нескольких ключей на каждого провайдера в `ear_ai_keys_v1` — Gemini, Groq, OpenRouter, Cohere, Hugging Face и необязательный OpenAI-совместимый прокси; старые одиночные ключи продолжают работать, дубликаты не считаются.
- Движок: Tier 1 → Tier 2 → Tier 3, все ключи и модели текущего уровня раньше слабого; перевод начинает Cohere, рассуждения идут Gemini → Groq → Cohere → OpenRouter → Hugging Face → custom. 429, 404, 401/403 и CORS изолируются по ключу, модели или провайдеру.
- Статус и промпты: одна строка «Уровень 1 · … · 3 с» / «Лимит · …» / «Готово · …» во всех ИИ-запросах; литературный перевод, словарь C1–C2, новостной редактор без пустых формулировок и только проверяемые ссылки.
- Приватность: ключи и custom-поля не уходят в Firebase и USB-бэкап; `couple-expenses` и `daily_phrases.js` не изменялись.

## v5.15 — призмы Планнера, быстрые Расходы и полные карточки Новостей
- Версии: `APP_VERSION=APP_RELEASE=5.15`, `SHELL_CACHE=ear-shell-v515-1` (114 путей, `library.json` последним); `SHELL_PATHS` совпадает в `sw.js` и `offline.js`.
- Расходы: диалог не клипается на 360 px, категории строго 3 колонки, быстрый `✕` с Undo на 5 секунд и физическим `.delete()` после окна — без tombstones в общей базе.
- Планнер: Roadmap-призмы в поле сфер, 0/1/2 без наложений, плотность airy/balanced/dense с вертикальной прокруткой на 9+ элементах.
- Новости: строгий JSON-разбор карточек, отказ от отказного текста и дат 2022–2024, Gemini grounding и живые ленты GDELT / HN / Spaceflight; карточки с деталями и точным первоисточником.

## v5.14 — доступ к Расходам, умная сводка новостей и полировка UI
- Версии: `APP_VERSION=APP_RELEASE=5.14`, `SHELL_CACHE=ear-shell-v514-1` (114 путей, `library.json` последним); `SHELL_PATHS` идентичен в `sw.js` и `offline.js`.
- Расходы: ожидание восстановления Firebase-сессии, автоподключение по `users/{uid}.workspaceId`, метка «вышли» привязана к uid; `permission-denied` больше не маскирует сеть, таймаут или ошибку кода.
- Новости: пауза 429 на пару (ключ, модель), каскад моделей и блоков 10 → 5 → 2 → 1 с одной живой строкой статуса.
- Планнер: визуальный виджет дня Roadmap с геометрическими маркерами и раскладкой 1×1 / 2×1.
- UI: оформленный диалог выхода, точный текст синхронизации, выровненные высоты карточек Ридера и ИИ-репетитора.

## v5.13 — стабильность продакшена и паритет синхронизации
- Версии: `APP_VERSION=APP_RELEASE=5.13`, `SHELL_CACHE=ear-shell-v513-3` (114 путей, `library.json` последним); `SHELL_PATHS` идентичен в `sw.js` и `offline.js`.
- Синхронизация: гидратация по uid, настоящий LWW по меткам времени, полный набор полей секций, отпечатки книг для повторного импорта.
- Расходы пары: только физические удаления, локальные зомби-ids, идемпотентные подписки; `workspaces/{wid}` обновляется через `{ merge: true }`.
- Надёжность: CRC-32/размер ZIP, потолки 50/100 МБ, ошибки IndexedDB и полки видимы, освобождение blob:-URL, SRS-часы без NaN и откатов.
- Приватность не менялась: Сейф, секретные заметки, карты, ключи ИИ и бинарные книги/аудио остаются на устройстве.







## MONOLITH v5.49

Zero-Knowledge E2E Encrypted Cloud Sync for Secret Notes, Vault Docs and High-Res Chunked Photos up to ~1 MB

13 модулей, 12 палитр, оболочка из 119 путей. Новое в v5.49:

- Сквозное шифрование в облаке: секретные заметки и документы Сейфа синхронизируются только запечатанными (`AES-256-GCM`, PBKDF2 600 000 итераций) внутри `users/{uid}/hub_sync/*`. Пароль №1 и Пароль №2 остаются на устройстве — в `localStorage`, `IndexedDB`, Firestore и техлоге их нет.
- Строгий шлюз перед сетью: каждый уходящий и приходящий объект проходит `validateSealedE2eEnvelope` / `validateSealedBlobChunk` — открытый текст, слабые итерации и лишние поля отвергаются, имена и MIME файлов в облако не попадают.
- Заметки: облачный сейф принимается существующим Паролем №1, локальная и облачная копии сливаются по `id` и `updatedAt` с надгробиями, а при другом пароле в облаке приложение тихо предлагает объединить копии и ничего не затирает. Статус: «Облако E2E · синхронизировано», «Только локально», «Ждёт сети».
- Сейф документов: фото до 1 МБ уходят оригиналом, крупнее — мягко сжимаются до 2400 px (0.92 → 0.86 → 0.80, затем 1800 px при 0.82) и передаются запечатанными кусками по 600 КБ; файлы догружаются при открытии и удаляются вместе с документом. Сроки действия по-прежнему считаются только на устройстве.
- `vault_files.js` остаётся чистым локальным IndexedDB-слоем: ни `fetch(`, ни `XMLHttpRequest`, ни `firebase`, ни `sendBeacon` — вся сетевая работа живёт в `cloud_sync.js`.
- Ключи ИИ синхронизируются тем же запечатанным каналом под Паролём №2 (`e2e_ai_keys`): `ear_ai_keys_v1` остаётся в `FORBIDDEN_KEYS`, валидатор отвергает открытые `geminiKey`/`groqKey`/`apiKey`, а `mergeAiKeysObjects` сливает провайдеров неразрушающе — пустое значение не затирает действующий ключ, списки ключей объединяются без дублей.
- Дайджест Новостей едет обычной секцией `news` через точные ключи `hub_news_digest_v1` и `hub_news_prefs_v1`: дедупликация карточек, приоритет переведённой версии, хвост из 40 карточек в облаке и полный локальный дайджест, настройки сфер по `updatedAt`. После применения облака приходит событие `hub:news-synced`, а `hub.js` отправляет свежий дайджест на `hub:activity`, `hub:news-job` и закрытии модуля — сам `news.js` не менялся.
- Оболочка: ровно 119 путей в `sw.js` и `offline.js`, `./data/library.json` строго последним, `SHELL_CACHE=ear-shell-v549-1`, `APP_VERSION=5.49`. Новых JS/CSS файлов в `public/` нет.

## MONOLITH v5.48

iPad Safari Auth Fix, Symmetrical 4-Column Tablet Hub Grid, Background High-Quality News Pipeline and Black-Box Shell Fix

13 модулей, 12 палитр, оболочка из 119 путей. Новое в v5.48:

- Вход в Google на iPad Safari: окно Google открывается синхронно по нажатию, редирект больше не навязывается там, где Safari ITP ломает `getRedirectResult()`, а отказ окна объясняется по-русски. Все шаги входа пишутся в техлог без e-mail и токенов.
- Техлог: шапка отчёта печатает настоящую оболочку — `Версия 5.48 · оболочка ear-shell-v548-1` вместо `оболочка —`.
- Сетка Хаба: телефон — ровно две плитки в ряд, планшет и десктоп — ровно четыре в один ряд; плиток-сирот на 820 px больше нет.
- Новости в фоне: уход с экрана не обрывает сбор, карточки сохраняются по мере готовности, при возврате видны живой статус и кнопка `Стоп`. Кандидатов отбирает локальный счётчик (кластеры изданий, свежесть, чистый заголовок) — ноль токенов, сильные модели получают только 5–6 сильнейших историй на сферу.
- Жёсткие сроки и честный перевод: пачка из двух сфер живёт не больше 45 с (попытка — не больше 22 с), а любая оставшаяся английская карточка автоматически переводится.
- Оболочка: ровно 119 путей в `sw.js` и `offline.js`, `./data/library.json` строго последним, `SHELL_CACHE=ear-shell-v548-1`, `APP_VERSION=5.48`. Новых JS/CSS файлов в `public/` нет.

## MONOLITH v5.47

Gentle English Practice, Two-Tier Quiet Coach, Personal Runglish Log, Evening 2-Min Reflection and Offline IELTS Writing C1–C2 + Detox 50+

13 модулей, 12 палитр, оболочка из 119 путей и очищенная папка `dual_coding/`. Новое в v5.47:

- Мягкая практика английского: тихий переключатель в Настройках Хаба включает подсказки ввода на EN, корректные плейсхолдеры и пилюлю `→ EN` в Заметках, Планнере и Быстром вводе. Русский ввод никогда не блокируется, красных подчёркиваний нет; настройка входит в `HUB_PREFS_FIELDS` и USB-бэкап.
- Тихий корректор в два уровня: офлайн-радар `💡 depend from → depend on` с кнопкой `Заменить` и необязательный `✦ Проверить слог` — спокойный разбор по-русски без баллов, оценок и Band score. В секретной папке всё это строго выключено.
- Личный журнал Runglish: частые грабли запоминаются только на устройстве (без облака и бэкапа), а Runglish Detox показывает «Мои частые грабли» и первым делом подбирает похожие упражнения — 66 ловушек вместо восьми.
- Writing C1–C2 в IELTS Lab: 19 офлайн-каркасов эссе четырёх типов, превращение B2 → C1 по словам, черновик с радаром и необязательная проверка абзаца. Баллы не выставляются.
- Вечерняя рефлексия «2 мин на английском»: вопрос дня, слова дня из SRS и сохранение ответа заметкой с тегом `#reflection`.
- Оболочка: ровно 119 путей в `sw.js` и `offline.js`, `./data/library.json` строго последним, `SHELL_CACHE=ear-shell-v547-1`, `APP_VERSION=5.47`. Новых JS/CSS файлов в `public/` нет.

## MONOLITH v5.46

24h Silent Black-Box Diagnostics, Quick Capture 2.0 (EN + Habits + Word Lookup), Offline Bank SMS Parser & AI Receipt Photo in Expenses, and Docs Refresh

13 модулей, 12 палитр, оболочка из 119 путей и очищенная папка `dual_coding/`. Новое в v5.46:

- Чёрный ящик на 24 часа: кольцевой журнал в `storage.js` (`hub_diag_ring_v1`, 250 записей, TTL 24 ч) с редакцией ключей, почт и длинных чисел; отчёт копируется из «Диагностики данных и бэкапа» или пятью тихими тапами по версии в подвале. Тексты заметок, суммы расходов и содержимое Сейфа в журнал не попадают.
- Быстрый ввод 2.0: английские расходы и дела («15 eur coffee», «$12.50 lunch cash», «tomorrow 10am dentist»), режимы «Привычка» («отметь воду» → прогресс `0/2 → 1/2`) и «Слово» («слово mitigate» → лемма, транскрипция, перевод, `★ В словарь (SRS)`).
- Расходы: «📋 Из SMS / текста» и «📷 Фото чека» только заполняют существующую форму «+ Новый расход»; схема Firestore и `couple-expenses.html` не менялись, баланс из SMS никогда не становится суммой.
- Оболочка: ровно 119 путей в `sw.js` и `offline.js`, `./data/library.json` строго последним, `SHELL_CACHE=ear-shell-v546-1`, `APP_VERSION=5.46`. Новых JS/CSS файлов в `public/` нет.

## MONOLITH v5.45

Root-Cause Polish, Zero-Crackle Audio Engine, Clean Settings & Audit P1/P2 Closure

## MONOLITH v5.44

360 Audit Wave 4: Planner scroll, Expenses layout, 12-palette contrast, Inter typography & 44px touch ergonomics

## MONOLITH v5.43

360 Audit Wave 3: Pronunciation, RU Reader, Atmosphere/Focus, Translator, SRS, Roadmap & Math hardening

## MONOLITH v5.42

360 Audit Wave 2: Expenses, Notes, Planner, Habits, Vault, News & Inspiration hardening

## MONOLITH v5.41

360 Audit Wave 1: Trash, Quick Capture, Android Back, Sync, USB Backup, Offline & Diagnostics

## MONOLITH v5.40

Forest-style Focus Ritual in Atmosphere: Monolith Crystallization SVG, 25/5 & 50/10 & Custom timers, synthesized bell & study auto-start

## MONOLITH v5.39

English Ecosystem Bridges: Book EN & Translator to Pronunciation 3-View Anatomy, Mindful SRS to Habits link & Pronunciation tabs polish

## MONOLITH v5.38

Anti-BoldVoice Pronunciation Studio: 3s RAM Voice vs Reference, 10-round Blind Pairs & L1 Russian Accent Focus

## MONOLITH v5.37

7-day local Trash Bin (Notes, Habits, Expenses, Planner), persistent storage on pack download & live midnight day-change

## MONOLITH v5.36

Vault Cashier Wake Lock, per-document reminder schedules, privacy-safe Hub strip, local notifications & .ics export

## MONOLITH v5.35

Planner step-by-step habit hold, visible Ask rollover with badges, periodic habit carry-over & UI polish

## MONOLITH v5.34

Quick Capture (text & voice) for Expenses, Planner & Notes + Android Shortcuts

## MONOLITH v5.33

Streaming news one sphere at a time with ten-outlet pools, a fast AI ladder that never hangs, and a creation-date floor for habits in the Planner. Each sphere has its own ten-publisher pool and a single GDELT `domain:` query at 48 hours and 15 records; live collection no longer calls Wikipedia, direct GDELT comes first, specialty APIs second, at most a couple of sphere-only `rss2json` fallbacks when fewer than two fresh candidates appear, and single-sphere Gemini grounding only for an empty sphere. Spheres are read strictly one by one: every card is rendered and persisted before the next sphere starts, refresh keeps old cards and replaces only that sphere's auto-card, a failure keeps the old card, and missed spheres leave `↻ Повторить: <Сфера>` chips. Progress reads `Загружено 3 из 10 · читаю: Наука` with a `Стоп` button that aborts the active controller and keeps what loaded. Russian candidates skip translation tokens. `isFastNewsModel` rejects reasoning, translate and 7B models, the fast ladder runs Groq `gpt-oss-120b`, Gemini 3.x with `thinkingBudget: 0`, Cohere `command-a-plus` and fast `:free` OpenRouter models before Tier 2, and `GROUNDING_MODELS` prefers Gemini 2.5. News attempts hard-abort at 12–14 s with a real fetch abort, AI status always finalizes, the floating pill dismisses after 45 s without a heartbeat or on tap, and news chat has its own abort at 25 s, on dialog close and on unmount with plain text and 1536 output tokens. `habitStartDateIso` gives the Planner a floor from `startDate`, `createdAt` or the earliest real log, so a habit created on 2026-12-22 no longer appears on 2026-11-19 while its creation day, later days and any day with a real manual log still show. Version 5.33 / `ear-shell-v533-1`; `SHELL_PATHS` stays at 118, and icons, data, audio, fonts and `daily_phrases.js` are untouched.

## MONOLITH v5.32

Wave 1 core fixes: hidden native selects are skipped by the custom UI while both Settings tabs scroll inside the sheet, the RU Reader sends the EN chip to the English library and gives the active RU chip a high-contrast fill. News card chat now answers in Russian from the card plus general knowledge, treats an empty reply as a soft provider failure, uses 2048 output tokens with minimal thinking, and never wipes the visible feed; missing spheres get up to two top-up waves in chunks of two or three. Notes keep prose and checklists separate, drop phantom checklist rows and repeated `- [ ]` prefixes, and replace local idea suggestions in the UI with a privacy-safe `✦ Спросить ИИ` question flow whose prompt contains only the question. Math keeps explicit Gallery / Night Hall themes over injected Hub tokens, fixes task numbers and duplicate titles, hides the inner brand when embedded and uses readable inputs. Roadmap uses `queue.visible.length`, shows `Сегодня ✓` for work completed today and removes double parentheses; Hub has exactly three footer lines and shared callouts use a full 1px border with a straight accent bar. Version 5.32 / `ear-shell-v532-1`; `SHELL_PATHS` stays at 118, and icons, data, audio, fonts and `daily_phrases.js` are untouched.

## MONOLITH v5.31

Root-cause fixes for the top layer and the live surfaces: custom selects opened inside a `<dialog>` now mount their popover in the open dialog and place it beside the trigger with an upward flip, habit sheets take their natural height with a flush sticky footer, and Atmosphere keeps running behind a dimmed screen through a silent audio keep-alive plus MediaSession play/pause/stop. The Roadmap calendar is derived from the same live forward queue as Today and the journey map — only real completion dates in the past, exactly `queue.visible` today, and planned future dates after it. News reports only the spheres and cards actually visible, with a single focused top-up for missing spheres. Settings accordions keep one border on the container only and the data/backup block is a real card; the guide chevron is a `16×16` SVG. Atmosphere cards use fixed spacing so active channels do not resize them, and the pronunciation grid drops mini anatomy for a compact vowel/consonant glyph, large IPA and one physical cue while keeping the full anatomical sheet in the detail modal. Version 5.31 / `ear-shell-v531-1`; `SHELL_PATHS` stays at 118, and icons, data, audio, fonts and `daily_phrases.js` are untouched.

## MONOLITH v5.30

Grand quiet-luxury polish: visible cover fog on every EN and RU card with immediate fallback tint, a compact RU shelf menu instead of squished cover controls, an honest Roadmap Today quota with catch-up solver and a single vertical map spine, a ten-sphere news run without Wikipedia or stale items, a clean habits archive, margin-safe pronunciation labels, and aligned Atmosphere, Settings and Hub surfaces. Version 5.30 / `ear-shell-v530-1`; `SHELL_PATHS` stays at 118, and icons, data, audio, fonts and `daily_phrases.js` are untouched.

## MONOLITH v5.29

Every EN and RU book card now carries an atmospheric fog tinted by its own cover. A shared `pickCoverTintRgb` / `extractCoverTintFromImage` helper in `js/icons.js` samples a 24×24 canvas with chromatic-weighted averaging, so a mostly white cover with red artwork yields a deep crimson tint instead of a grey wash, muted dark covers stay dark olive-slate, and near-monochrome art falls back to a quiet cool tone. Tints are cached in a `Map` per cover source, and coverless `.fb2` / `.txt` books get a deterministic muted tone from their id. Cards keep a `1px` tinted border with a soft `.book-fog` layer behind razor-sharp text; the last-read hero card — «Продолжить» in EN and «ПРОДОЛЖИТЬ» in RU — gets a `3px` border in its cover color plus a matching halo. The quiet `Офлайн: нужен словарь · загрузить →` line is now a button that opens Settings and scrolls straight to the offline dictionary panel. Version 5.29 / `ear-shell-v529-1`; `SHELL_PATHS` stays at 118, and icons, data, audio, fonts and `daily_phrases.js` are untouched.

## MONOLITH v5.28

Roadmap gets a zero-surprise daily queue and a drawn journey map. Today now runs on stable slots: tasks completed today plus the first unfinished lessons up to the weekday quota (`Mon 1, Tue–Fri 2, Sat 1, Sun 0`, catch-up `+1/day`), while lessons completed earlier — including `"prior"` and legacy completions without a date — never consume a slot. Unchecking a task in place keeps the queue stable and never deletes anything: every card has only the left checkbox and a quiet `Редактировать` action, and rename, time, note, «Отметить как пройденное ранее» and «Удалить из плана» live in the editor behind an explicit confirmation. The `Список` tab is replaced by a visual `Карта`: an SVG compass header, `Пройдено X из 131 · Y%`, exam countdown, pace badge, unclipped filter pills, a winding trail through 13 weekly chapters with sealed done chapters, a single glowing «Вы здесь» beacon, dotted future chapters with date ranges, per-lesson mini-stops and a crowned finale. Roadmap `⚙` gains «Восстановление и точка старта»: restore all 131 lessons without wiping completions, or mark the first N as passed earlier via `calibrateRoadmapStart`. Version 5.28 / `ear-shell-v528-1`; icons, data, audio, fonts and `daily_phrases.js` are untouched.

## MONOLITH v5.27

Roadmap now separates real completed work from the remaining queue: completed tasks keep their actual `completedAt`, legacy completions anchor to a past day instead of today, and pending work flows forward from today by weekday quota without an overdue pile-up. A persisted `normal` / `catchup` pace bar appears on Today and List, catch-up asks for the exact number of days needed to finish by the exam date, and the Planner projection reads the same queue schedule. Habits reject every future date at each write path, clean previously stored future marks on load and after cloud merge, mark future heatmap cells as rest, and centre the weekday plus a 12×12 SVG check. Atmosphere gains eight distinct binaural glyphs, nine redrawn rail glyphs with a Russian category caption, accent-filled active tabs, non-overlapping Hz badges and Russian theme names. The default MONOLITH app icon is now a crisp white wireframe isometric cube on matte black, and a full-screen Corrupted Soul boot splash fades out after the shell is ready. Version 5.27 / `ear-shell-v527-3`; all audio and data remain lazy and outside `SHELL_PATHS`.

## MONOLITH v5.26

Habits windows now center today: the strip offers 3, 5, 7 or 9 days, keeps `today` in the exact middle and quietly maps an older saved `10` to `9`. Off-day centers stay calm while scheduled habits keep their highlight. Every visible streak uses a MONOLITH duotone fine-line SVG flame instead of a system emoji. Completion fireworks moved into a fixed `document.body` overlay, so list repaint cannot clip or erase the shockwave ring and twenty champagne-gold sparks. Version 5.26 / `ear-shell-v526-1`; all audio and data remain lazy and outside `SHELL_PATHS`.

## MONOLITH v5.25

Atmosphere becomes a zero-jump studio: a fixed three-column medallion grid keeps every card the same height, an icon-only category rail replaces the scrolling text tabs, and a header readout names the sound and its level. The catalogue grows to 56 channels across seven categories with eight pure-Web-Audio binaural beats, each showing its beat frequency and a stereo-headphones note, while the CC0 downloader skips every synth-only channel. Favorites persist in `hub_ambient_favs_v1`; a compact mix chip opens a full-name mix sheet, and a fixed bottom transport carries timer, play/pause and volume. Habits look forward from today, with a three-state heatmap legend and a full-width grid. Planner bubbles and Roadmap prisms receive deterministic pastel tints while focus titles appear once. Navigation arrows across Pronunciation, Roadmap, Planner, Hub and the RU reader share one 24×24 SVG. Version 5.25 / `ear-shell-v525-1`; all audio and data remain lazy and outside `SHELL_PATHS`.

## MONOLITH v5.24

Magnetic 2D physics and a 12-o'clock perimeter hold arrive in Planner: circles, triangles and rounded squares repel each other smoothly, wander independently on X and Y, stay inside padded walls and freeze under a held finger. The inline SVG perimeter completes exactly 3000 ms clockwise from 12:00 to 12:00 with water-pop and droplet sound design. Atmosphere grows to 48 channels across six categories while preserving every existing ID; the sheet now has two calm tabs, theme music keeps its own pane, and custom loops are gone. All 44 acoustic channels are covered by the CC0 downloader, while two synth-only channels stay in Web Audio. Pronunciation gains a smooth 240×165 midsagittal profile with Russian airflow labels and callouts, and a shared accessible custom select replaces native white Android popups across modules. Version 5.24 / `ear-shell-v524-1`; all audio and data remain lazy and outside `SHELL_PATHS`.

## MONOLITH v5.23

Atmosphere Pro expands the studio mixer to 32 channels across five categories: water and rain, nature, home and comfort, city and road, and focus. Six channels can play together, the active-mix dock sits directly above the channel grid with per-channel sliders and one-tap removal, and ten curated scenes cover reading, focus, storms, travel, a cat by the fire, a library and meditation. Two channels — brown and pink noise — are pure 48 kHz Web Audio and never request an MP3. The other 30 keep IndexedDB custom loops, cached MP3s and the 2.5-second equal-power dual-deck crossfade. The zero-dependency CC0 downloader now searches 30 acoustic channels with curated fallbacks and HQ scoring, then uses FFmpeg for a steady trim, a 3-second equal-power loop seam, `loudnorm` and stereo 44100 Hz 96 kbps MP3. Version 5.23 / `ear-shell-v523-1`; all audio and data remain lazy and outside `SHELL_PATHS`.

## MONOLITH v5.22

Studio audio release. The Atmosphere sheet is rebuilt as a 12-channel mixer: rain on glass, thunderstorm, fireplace, ocean surf, night forest, morning birds, cafe, night train, mountain wind, forest stream, vinyl and a Tibetan singing bowl. Up to four channels play at once, each with an inline 0–100% slider, a click-free 2.5 s equal-power dual-deck crossfade and a distinct procedural event model when no recording is present. Six scenes and custom mixes persist locally, a sleep timer offers 15/30/45/60 minutes with a live countdown and a final 15-second master fade, and the Hub mini-player reads `Атмосфера · Дождь + Камин` with clear air above «Пульс дня». A zero-dependency CC0 downloader fills `public/audio/ambient/<id>.mp3`, while personal loops stay in IndexedDB. Pronunciation Studio 2.0 adds all 44 British RP phonemes with top-14, vowels, diphthongs and consonants filters, an immediate full-height sheet, hand-built anatomical vocal-tract SVG with tongue, airflow and voiced/voiceless throat marks, 6–8 words and minimal pairs per sound, UK dictionary audio with offline blob cache and en-GB TTS fallback. Version 5.22 / `ear-shell-v522-1`. All audio and data stay lazy and outside `SHELL_PATHS`.

## MONOLITH v5.21

Luxury interaction release. Planner «Сферы» now has three distinct shapes — frosted manual circles, champagne Roadmap rounded triangles and frosted habit rounded squares — each with a real 3000 ms inline-SVG perimeter hold, a short-tap action, and immediate pop-out on completion. Habits add mini-fireworks on every check, collision-free weekday labels and a flush luxury editor. Hub cards and the top bar use duotone fine-line SVG icons, cards, inputs, pills and modals carry a 1.5px contrast rim across all 12 Day/Night palettes, and the atmosphere pill no longer touches «Пульс дня». Loyalty cards are recognised from a photo with local BarcodeDetector plus Gemini Vision strict JSON, then shown as a searchable wallet stack with a high-contrast checkout pass. Notes gain a balanced 3×2 folder grid, a scrollable editor and live checklists; Secret Folder shows separate cards. A new «Диагностика данных и бэкапа» reports account, workspace, module cloud/device counts, USB timestamp and approximate storage without any key or password. Version 5.21 / `ear-shell-v521-1`.

## MONOLITH v5.20

Reliability and calm-UI release. The AI status line now hides itself five seconds after finishing (or on tap) without blocking the bottom navigation, and a new request cancels the pending hide. Book ZIP imports always release the `+` button, unwrap a single root folder, and open a structured «Диагностика ZIP-книги» dialog with the exact reason, the files actually found and a fix checklist. The reader gets a compact chapter label without a duplicated caret, an unclipped `0/2` badge, one `1.00×` control that toggles the speed row, outline mode icons, no bottom fog and tidy dictionary metric pairs. The planner rolls uncompleted manual tasks forward to today with an `originalDate` badge and a danger-styled «Отменить дело» plus a five-second undo, while Roadmap gains `computeRoadmapCatchUp()` and a «Догнать график (+1/день)» action. Vault and Secret Folder password inputs switch to a numeric keyboard without touching encryption, and Night mode shows the sun icon in every module.

## MONOLITH v5.19

News layout and engine release. Only the 52 px header is sticky (home left, title centre, gear right); sphere pills and the single `Сводка дня` · `Перевести все` · `+ Заметка` row scroll with the cards, and one compact status line disappears four seconds after finishing. Every card carries a single-row footer with the primary source, a contextual `ИИ-чат` that opens pre-loaded with that card's title, sphere, source, summary and details, `В заметки`, and `Перевести` only for non-Russian cards. News curation uses dedicated `news_json` / `news_translate` profiles: no `command-a-translate-08-2025`, no 7B models, an 18 s per-attempt ceiling, `max_tokens ≥ 2400`, and an immediate 60-minute skip for HTTP 402 per provider/key pair. Output guards normalise arrays with spaces (no `.,`), reject CJK and half-English prose, trim at the last complete sentence, and render dates as `сегодня · 15:01`.

## MONOLITH v5.18

Authenticated Groq routing, unified five-provider diagnostics and text routing, current-event News with safe entity decoding and on-demand Russian translation, global typography and module settings. See `docs/RELEASE_v5_18.md` for verification results and remaining environment limitations. Run the bounded mobile fixture with `python tests/smoke_v518.py` (Playwright + Chromium required).
