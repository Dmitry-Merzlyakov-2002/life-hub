import { HUB_MODULES } from "./hub.js";
import { HABIT_ICON_IDS as HABIT_ICONS } from "./habit_icons.js";
import { BACKUP_SECTIONS } from "./backup_usb.js";

// v3.3: ленивое офлайн-руководство. Модуль не трогает DOM до открытия из Настроек.
export const GUIDE_SECTIONS = Object.freeze([
  { id: "start", label: "Старт", title: "MONOLITH v5.5: быстрый старт", markdown: [
    "### 1.1. Что такое MONOLITH",
    "MONOLITH — полностью офлайн-комплекс для чтения, слушания, памяти и тихого порядка в делах. Внутри тринадцать модулей, шесть тем, режимы День и Ночь. Данные остаются на устройстве; облако и ИИ включаются только по вашему желанию.",
    "### 1.2. Первые пять минут",
    "1. Откройте Хаб — это главный экран.",
    "2. Выберите тему точкой внизу или в Настройках Хаба.",
    "3. Загляните в «Планнер» и добавьте одно главное дело дня.",
    "4. Откройте «Книги EN» или «Книги RU» и добавьте книгу.",
    "5. Проверьте офлайн: Настройки MONOLITH → Память, офлайн и бэкапы.",
    "### 1.3. Спокойные правила",
    "- Никаких штрафов, серий и рейтингов.",
    "- Пропущенный день — не долг.",
    "- Звук и подсветка отключаются в настройках и уважают уменьшенное движение.",
    "### 1.4. Учебные пакеты",
    "Семь офлайн-пакетов подгружаются только по первому обращению и не утяжеляют запуск: словарь RU→EN в Переводчике, уровни CEFR, британская транскрипция, коллокации и примеры в карточках слов, миниатюры Dual Coding на обороте SRS-карточки, банк тем Speaking Part 2, Register Upgrade и Listening Traps в IELTS Lab, студийное произношение Kokoro и 300 проверенных цитат.",
    "Заранее скачать пакеты можно в Настройках → «Память, офлайн и бэкапы» → «Учебные пакеты офлайн». Если файла нет или нет сети, раздел тихо скрывается или переходит на обычный голос устройства.",
    "Атмосферные петли распространяются под CC0; авторство и лицензии миниатюр перечислены в CREDITS.md и CREDITS_THUMBS.json.",
    "### 1.5. Что нового в v5.6",
    "Релиз v5.6 закрывает семь блокеров и десять исправлений аудита v5.5: маршрут математики в service worker, полные секции USB-бэкапа и облачной синхронизации, раздельные лимиты провайдеров ИИ, согласие на аудио и корректный MIME записи, видимые Настройки во всех разделах.",
    "Визуально: шесть сфер тем в лотке 3×2 с едиными русскими названиями, один акцент в оценках SRS, нижний док с мягкой подложкой и без вложенной прокрутки настроек. Темы получили спокойные состояния Солнца и Луны, а узкие экраны — аккуратные кириллические подписи.",
    "Для учёбы: в промптах ИИ-разбора и произношения появился радар русскоязычных ошибок (Runglish), а Пульс предлагает одну-две тихие ссылки на дело дня. Оценки IELTS остаются описательными: числовых Band-баллов нет, серий и штрафов нет.",
    "Контраст всех карточек, бейджей и модальных поверхностей выровнен в Дне и Ночи. Шесть кружочков тем показывают двухцветные пары, обслуживание перенесено в самый низ Настроек Хаба, а из цитат отсекаются wiki-обрывки.",
    "Единая тема и День/Ночь теперь общие для всех разделов, включая Планнер и Книги EN. «Цитата дня» стала спокойной карточкой внутри Хаба; полноэкранный показ включается в Настройках Хаба. Карточки слов повторяются по методу «Адаптивное повторение»: интервалы подстраиваются под ваши ответы. В ИИ-тьюторе и IELTS Lab виден дневной остаток запросов тяжёлой модели. Если вы входите по коду в Расходах, а на устройстве уже есть свои траты, приложение предложит сохранить CSV-копию.",
    "### 1.6. Что нового в v5.7",
    "Релиз v5.7 закрывает замечания с живого устройства. Расходы: вход по коду пространства принимает идентификатор с любым регистром и без префикса ws_, а «Код пространства» сразу виден в Настройках. Переводчик: одна крупная кнопка направления «EN → RU ⇄» всегда переключает направление, даже при пустом поле. Привычки: все 74 значка различаются. Звук: тише шипение, карточка «Музыка темы» сверху Атмосферы и такой же переключатель в Настройках Хаба.",
    "Кнопка «Назад» на Android работает по шагам: сначала закрывается верхнее окно, затем модуль возвращает в Хаб, а на Хабе первое нажатие показывает подсказку и ждёт 2 секунды второго для выхода. Планнер спокойно спрашивает, какое дело оставить главным, если на день уже есть главное.",
    "Новости перестроены: лента сфер в одну строку, поиск, три кнопки («Сводка дня», «ИИ-чат», «+ Заметка») и «В Заметки» на каждой карточке. Скорость озвучки идёт ползунком от 0.70× до 1.25× с шагом 0.05 в обоих ридерах; касание значка «1.00×» возвращает норму. Иконки приложения стали чисто чёрными с серебряным обелиском и золотым акцентом.",
    "Роадмап теперь содержит ваш настоящий 13-недельный план IELTS (1 дек 2026 → 1 мар 2027), счётчик «До экзамена», раздел «Отложенные дела» и тихие ссылки в IELTS Lab и Произношение. Числовых баллов Band нигде нет.",
    "Из отложенного в v5.6 теперь готово всё: «Ответить голосом (45–60 с)» в конце главы даёт качественный разбор записи (связность, лексика, произношение) только после вашего согласия; в карточках Connected Speech есть лесенка скорости 0.75× → 1.00× → 1.15× и кнопка «Отработать в Произношении» с фразой, транскрипцией и голосом рассказчика; в Произношении появилась минутная тренировка «Слух» на минимальных парах; в IELTS Lab — двухминутный офлайн-«Runglish Detox» и три чек-пойнта письма. Переводчик сохраняет слова в словарь кнопкой «+ В слова», Профиль ведёт из «Слов в словаре» к полному списку, на широких экранах окна слова, оглавления и ИИ-заметки открываются боковой панелью, в Математике видно «Офлайн готов» или «Сохранить офлайн», а «Аудио-повтор» делает тихую паузу на вспоминание (по умолчанию 3 с, от 2 до 5 с).",
    "### 1.7. Что нового в v5.8",
    "Настройки разделены по смыслу. Системные разделы — ключи ИИ, офлайн-пакеты и бэкапы, справка, обслуживание и версия — теперь в Настройках MONOLITH. Настройки чтения остались короткими: чтение, аудио и учёба. Листы прокручиваются одним плавным движением, закреплена только шапка, а кнопки в блоках одинаковой ширины и высоты. В Atmosphere каждый звучащий слой показан полной карточкой с названием и громкостью.",
    "### 1.9. Что нового в v5.10",
    "Привычки и Планнер теперь связаны по желанию. В окне привычки есть переключатель «Показывать в делах (Планнере)»: под ним выбираются «Сфера в Планнере» и необязательное время. Такая привычка появляется в «Сферах» тихим пузырьком с монохромным кольцом, а в «Списке» — компактной секцией «Привычки на сегодня». Отметка в Планнере сразу пишется в журнал привычек, а отметка в Привычках видна в Планнере: копий в базе Планнера нет.",
    "Roadmap и Планнер тоже дышат вместе. В разделе «Импорт и редактирование» есть переключатель «Показывать задачи дня в Планнере» и кнопка «Привязать привычку „IELTS Roadmap“»: одно дело дня Roadmap даёт одну тихую строку «IELTS · … (сделано/всего) →». Закрытые дела дня больше не теряются и в Привычках.",
    "Закрытая покупка в Планнере предлагает спокойный шаг: «Покупка закрыта · Записать в Расходы?» с кнопками «Записать» и «Отменить». «Записать» открывает Расходы с уже заполненным комментарием и сегодняшней датой — схема общих расходов не меняется.",
    "Тихие локальные напоминания: строка «Подписка: … · сумма →» в день списания (31-е число в коротком месяце — последний день) и одна деликатная строка «Сейф: проверьте срок действия документа →», если срок истекает в ближайшие 30 дней. Сейф пишет на устройство только даты сроков — без названий, номеров и заметок, и эти подсказки никогда не уходят в облако.",
    "### 1.8. Что нового в v5.9",
    "«Сундучок дня» — значок сундука рядом с приветствием в Хабе: цитата и фраза уровня C1 с происхождением слова, кнопки `+ В слова` и `★ Во Вдохновение`. Тап по «MONOLITH» открывает тихий экран с монолитом. В Планнере пузырёк открывается тапом, а выполняется удержанием 3 секунды. Точка синхронизации открывает меню с паузой и выходом, в Расходах можно присоединиться к пространству партнёра по коду, «Музыка темы» включается сразу, а привычки показывают день недели и число.",
    "### 1.12. Что нового в v5.13",
    "**Стабильность и паритет синхронизации.** Гидратация привязана к uid: смена аккаунта больше не подмешивает чужие данные, а первый вход без сохранённого владельца сразу становится владельцем облака.",
    "**Повторный импорт книг.** RU- и EN-книги узнаются по отпечатку содержимого, поэтому прогресс, закладки и цитаты остаются на месте после повторного импорта.",
    "**Расходы пары.** Удаление траты или FX-сделки — это реальное удаление документа, без надгробий в общей базе; удалённое на устройстве не возвращается из облака, а подписки не перезаписывают ручные правки.",
    "**Надёжность.** Проверяются CRC-32 и размер записей ZIP, потолки текста 50 МБ и EPUB 100 МБ, ошибки IndexedDB и записи полки показываются, а blob:-ссылки освобождаются.",
    "### 1.15. Что нового в v5.18",
    "**Ключи и провайдеры.** В настройках ИИ можно хранить несколько ключей для Gemini, Groq, OpenRouter, Cohere и Hugging Face, а также подключить свой OpenAI-совместимый прокси. Ключи остаются только на устройстве.",
    "**Трёхуровневый движок.** Сначала расходуется весь Tier 1 у всех провайдеров, затем Tier 2 и Tier 3. Лимит одного ключа или модели не останавливает остальные, а слабая модель не подменяет чужой флагман.",
    "**Живой статус.** Одна строка показывает уровень, модель, номер ключа и секунды, честно отмечает лимит, CORS или ошибку ключа и не переносится на 360 px.",
    "**Ответы без воды.** Перевод стал литературным, словарь объясняет контекст и оттенок, новости держатся конкретных имён, дат и проверяемых ссылок, а сводка — 1–2 законченных предложений.",
    "### 1.18. Что нового в v5.21",
    "**Планнер: три формы и удержание 3 секунды.** Ручные дела — матовые круги, привычки — скруглённые квадраты, Roadmap — шампанские треугольники. Удержание по периметру 3000 мс с частицами завершает дело, короткий тап открывает редактирование, а выполненное сразу исчезает из «Сфер».",
    "**Привычки и Хаб.** У каждой отметки — мини-фейерверк, дни недели больше не перекрываются точкой, а редактор стал люксовым. Карточки Хаба получили duotone fine-line иконки и контур 1.5px во всех 12 темах.",
    "**Карты лояльности по фото.** Локальный штрихкод и Gemini Vision заполняют название, номер, формат, срок и цвета; кошелёк показывает стопку карт, поиск и контрастный пропуск на кассе.",
    "**Заметки и диагностика.** Папки 3×2, живой чек-лист и отдельные карточки секретных заметок. «Диагностика данных и бэкапа» показывает облако, устройство и USB без единого секрета.",
    "### 1.17. Что нового в v5.20",
    "**Статус ИИ не залипает.** Живая строка живёт 5 секунд после «Готово» или ошибки, плавно гаснет и полностью скрывается; тап по ней убирает сразу, а новый запрос отменяет запланированное скрытие.",
    "**ZIP-книга объясняет себя.** Импорт больше не замораживает «+»: флаги сбрасываются в `finally`, одиночная корневая папка разворачивается сама, а ошибка открывает «Диагностику ZIP-книги» с причиной, списком найденного и чек-листом исправлений.",
    "**Ридер без тумана и дублей.** Компактная подпись главы без второй стрелки, целый бейдж `0/2`, одна кнопка `1.00×`, outline-иконки режимов, аккуратные пары метрик словаря и меню `⋮` на одной строке с CTA на полке.",
    "**Планнер и Roadmap.** Просроченные ручные дела сами переезжают на сегодня с пометкой «перенесено» и кнопкой «Отменить дело» с отменой на 5 секунд; «Догнать график (+1/день)» показывает сдвиг и возвращает обычный ритм 1/2/2/2/2/1/0.",
    "**Сейф, заметки и звук.** Цифровая клавиатура для Пароля №1 и №2, шестерёнки Notes и Планнера в рамке 40×40, солнце в тёмной теме во всех модулях и Атмосфера, которая не гаснет при возврате в Хаб по Back.",
    "### 1.16. Что нового в v5.19",
    "**Новости без лишнего хрома.** Закреплена только компактная шапка: «⌂» слева, «Новости · 10 сфер» по центру, «⚙» 40×40 справа. Сферы и три действия — «Сводка дня», «Перевести все», «+ Заметка» — идут в обычном потоке, поэтому карточкам остаётся почти весь экран.",
    "**Чат в каждой карточке.** Одна строка действий: «Первоисточник ↗», «ИИ-чат», «В заметки» и «Перевести» только для нерусских карточек. «ИИ-чат» открывает шторку с заголовком, сферой и источником этой новости, двумя готовыми вопросами и своим полем.",
    "**Быстрый отбор.** Кураторство берёт по два самых свежих кандидата на сферу и идёт блоками по пять: Gemini 3 Flash, GPT-OSS 120B, Qwen, Cohere A+ и OpenRouter. Попытка не дольше 18 секунд, а HTTP 402 сразу уводит ключ на час.",
    "**Качество текста.** Массивы склеиваются пробелом, CJK и полуанглийская проза отбраковываются, обрезка — по последнему предложению, дата — «сегодня · 15:01».",
    "### 1.14. Что нового в v5.15",
    "**Расходы.** Диалог «Новый расход» больше не обрезается на 360 px; у каждой траты есть быстрый «✕» с отменой на 5 секунд и физическим удалением после окна.",
    "**Планнер.** Задачи дня Roadmap стали мягкими треугольными призмами внутри поля сфер; плотность поля сама переключается между airy, balanced и dense.",
    "**Новости.** Строгие JSON-карточки, отказ от пустых отказов и устаревших дат, ссылки из поиска Google и живые ленты, если Gemini упёрся в лимит.",
    "**Карточки.** Сфера и источник сверху, заголовок 16 px, две-три строки summary, раскрываемые детали, «Первоисточник ↗» и «В заметки».",
    "### 1.13. Что нового в v5.14",
    "**Расходы без ложного отказа.** Если вы вошли в Google и ваш uid есть в пространстве, Расходы сами читают `users/{uid}.workspaceId` и подключаются к общей базе после восстановления сессии. Код партнёра принимается через `arrayUnion` и `{ merge: true }`, не перезаписывая `createdBy`, `categories` и `baseCurrency`; в тексте ошибки виден точный код, а «Нет доступа» показывается только для настоящего `permission-denied`.",
    "**Умная сводка новостей.** Лимит 429 теперь ставит на паузу только пару «ключ + модель». Сводка идёт от сильной модели к лёгкой: все 10 сфер одним запросом, затем блоки по 5, по 2 и по одной сфере; одна живая строка показывает модель, блок и секунды.",
    "**Планнер и Roadmap.** В «Сегодня» вместо плоской пилюли — карточки задач дня Roadmap с квадратным, ромбовым или треугольным маркером; одна задача занимает всю ширину, две стоят рядом 2×1.",
    "**Спокойные детали.** Диалог «Выйти из аккаунта?» получил аккуратную рамку, скругление и две равные кнопки; подсказка синхронизации точно перечисляет облако и USB-бэкап без повторной строки; высоты блока ИИ-репетитора и соседних карточек Ридера выровнены.",
    "### 1.11. Что нового в v5.12",
    "**Целостность данных и восстановление.** Синхронизация сначала сверяет облако, затем объединяет разделы по id и времени. Пустые локальные списки больше не затирают непустые облачные.",
    "**Чужой аккаунт.** При смене Google-аккаунта синхронизация останавливается и спрашивает, что делать. Сейф, секретные заметки и ключи ИИ не стираются без явной галочки.",
    "**Резервные копии.** Сейф, карты и фото карт восстанавливаются из USB-архива на чистом устройстве; существующий Сейф не перезаписывается молча.",
    "**Лимит облака.** Перед записью проверяется размер раздела: 850 КБ — предупреждение, 980 КБ — отказ без бесконечных повторов.",
    "### 1.10. Что нового в v5.11",
    "Полировка Хаба: крупные иконки действий в одинаковых зонах нажатия, строка приветствия на всю ширину — слева время суток, справа короткая дата. Три сбалансированные сетки по четыре плитки, подвал из трёх спокойных строк. Пасхалка «Исполнитель желаний» стала атмосферным монолитом на чёрном фоне с бирюзовым свечением и кристаллическим ядром.",
    "Привычки без стрелок: окна 3, 5, 7 и 10 дней, сегодня всегда первая ячейка, день недели и число внутри ячейки, десять дней — сетка 2×5. В настройках MONOLITH, Книг EN и Книг RU заголовки секций с шевроном и без угловых щелей, кнопки скорости в RU-ридере строго по центру.",
    "Книги EN: «Словарь главы», полоса прогресса и нижняя навигация привязаны к бумаге — на тёмной и чёрной бумаге без белой завесы и с контрастом не ниже 4.5:1.",
  ].join("\n\n") },
  { id: "modules", label: "13 модулей", title: "Тринадцать модулей MONOLITH", markdown: [
    "### 2.1. Ежедневное",
    "`Книги EN`, `Планнер`, `Привычки`, `Roadmap`.",
    "### 2.2. Развитие и чтение",
    "`Книги RU`, `Переводчик`, `Произношение`, `Живая математика`.",
    "### 2.3. Личное и знания",
    "`Расходы`, `Заметки`, `Сейф и Карты`, `Новости · 10 сфер`.",
    "### 2.4. Вдохновение",
    "«Вдохновение и цитаты» живёт отдельной полосой под сеткой: сохранённые фрагменты, постеры и звёздочка на цитате дня."
  ].join("\n\n") },
  { id: "reading", label: "Чтение и ИИ", title: "Чтение, слушание и ИИ по своим ключам", markdown: [
    "### 3.1. Режимы ридера",
    "`Читать`, `Слушать` и `Вместе`. Кнопка главы всегда короткая: `Гл. 12 ▾`.",
    "### 3.2. Настройки",
    "Две вкладки: `Чтение` и `Аудио и учёба`. Ключи ИИ, офлайн-пакеты, справка и обновления живут в Настройках MONOLITH — ссылка на них внизу листа.",
    "### 3.3. ИИ",
    "ИИ работает по модели BYOK: ключи Gemini, Groq или OpenRouter хранятся только на устройстве. Без ключей приложение остаётся полностью рабочим офлайн."
  ].join("\n\n") },
  { id: "sync", label: "Синхр. и Сейф", title: "Синхронизация, бэкапы и приватность", markdown: [
    "### 4.1. Синхронизация",
    "Облако синхронизирует книги, прогресс, заметки, привычки, расходы, Roadmap, Планнер и настройки. Секреты не покидают устройство.",
    "### 4.2. Сейф",
    "Секретная папка защищена Паролем №1. Документы и фото — Паролем №2. Скидочные карты, книги и ключи ИИ остаются локальными.",
    "### 4.3. Бэкап",
    "USB-бэкап включает `hub_planner.json` и остальные данные модулей. Восстановление идёт через тот же экран."
  ].join("\n\n") },
  { id: "formats", label: "Форматы книг", title: "Форматы книг и обложки", markdown: [
    "### 5.1. Тексты",
    "`.fb2`, `.epub`, `.txt` и `.zip`. Обложка извлекается из FB2, EPUB и архива автоматически.",
    "### 5.2. Аудио",
    "`.mp3`, `.m4b` и `.zip` с аудио. Для `.m4b` обложка читается из MP4-контейнера без загрузки всего файла в память.",
    "### 5.3. Полка",
    "Переключатель `Тексты | Аудио` показывает только нужный формат. Обложку можно заменить вручную; прогресс чтения и слушания виден на карточке."
  ].join("\n\n") }
]);

const GUIDE_TITLE = "Руководство и методика";
const GUIDE_SUBTITLE = "MONOLITH v5.5 · полностью офлайн";
const TAB_IDS = Object.freeze(GUIDE_SECTIONS.map(section => section.id));
let guideDialog = null;
let guideTabs = null;
let guidePanel = null;
let guideTrigger = null;
let activeSection = "start";
let activeTab = null;

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
};

function appendInline(parent, text) {
  const token = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let last = 0;
  let match;
  while ((match = token.exec(text))) {
    if (match.index > last) parent.append(document.createTextNode(text.slice(last, match.index)));
    const value = match[0];
    if (value.startsWith("`")) {
      parent.append(make("code", "guide-inline-code", value.slice(1, -1)));
    } else if (value.startsWith("**")) {
      const strong = make("strong");
      appendInline(strong, value.slice(2, -2));
      parent.append(strong);
    } else {
      const em = make("em");
      appendInline(em, value.slice(1, -1));
      parent.append(em);
    }
    last = token.lastIndex;
  }
  if (last < text.length) parent.append(document.createTextNode(text.slice(last)));
}

function tableCells(line) {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(cell => cell.trim());
}

function renderTable(lines, target) {
  const rows = lines.map(tableCells);
  const separator = rows.findIndex(row => row.every(cell => /^:?-{3,}:?$/.test(cell)));
  const header = separator > 0 ? rows[0] : null;
  const headerLabels = header ? header.map(cell => cell.replace(/[`*]/g, "")) : [];
  const bodyRows = (separator >= 0 ? rows.slice(separator + 1) : rows).filter(row => !row.every(cell => /^:?-{3,}:?$/.test(cell)));
  const wrap = make("div", "guide-table-wrap");
  const table = make("table", "guide-table");
  if (header) {
    const thead = make("thead");
    const tr = make("tr");
    for (const cell of header) {
      const th = make("th");
      th.scope = "col";
      appendInline(th, cell);
      tr.append(th);
    }
    thead.append(tr);
    table.append(thead);
  }
  const tbody = make("tbody");
  for (const row of bodyRows) {
    const tr = make("tr");
    for (let index = 0; index < row.length; index += 1) {
      const td = make("td");
      if (headerLabels[index]) td.dataset.label = headerLabels[index];
      appendInline(td, row[index]);
      tr.append(td);
    }
    tbody.append(tr);
  }
  table.append(tbody);
  wrap.append(table);
  target.append(wrap);
}

function renderMarkdown(markdown, body, sectionId) {
  const lines = markdown.split("\n");
  let paragraph = [];
  let modeHost = null;
  let modeBody = null;

  const target = () => modeBody || body;
  const flush = () => {
    if (!paragraph.length) return;
    const p = make("p", "guide-p");
    appendInline(p, paragraph.join(" "));
    target().append(p);
    paragraph = [];
  };
  const closeMode = () => { modeBody = null; };

  for (let index = 0; index < lines.length; index++) {
    const raw = lines[index];
    const line = raw.trim();
    if (!line) { flush(); continue; }
    if (/^\|.*\|$/.test(line)) {
      flush();
      const tableLines = [];
      while (index < lines.length && /^\|.*\|$/.test(lines[index].trim())) tableLines.push(lines[index++]);
      index--;
      renderTable(tableLines, target());
      continue;
    }
    if (/^###\s+/.test(line)) {
      flush();
      const title = line.replace(/^###\s+/, "");
      if (sectionId === "modes") {
        if (!modeHost) {
          modeHost = make("div", "guide-mode-list");
          body.append(modeHost);
        }
        const details = make("details", "guide-card");
        details.open = true;
        const summary = make("summary", "guide-card-head");
        summary.append(make("span", "guide-card-title", title), make("span", "guide-card-caret", "⌄"));
        modeBody = make("div", "guide-card-body");
        details.append(summary, modeBody);
        modeHost.append(details);
      } else {
        closeMode();
        body.append(make("h3", "guide-h3", title));
      }
      continue;
    }
    if (/^####\s+/.test(line)) {
      flush();
      target().append(make("h4", "guide-h4", line.replace(/^####\s+/, "")));
      continue;
    }
    if (/^##\s+/.test(line)) {
      flush();
      target().append(make("h2", "guide-h2", line.replace(/^##\s+/, "")));
      continue;
    }
    if (/^>\s?/.test(line)) {
      flush();
      const quote = make("blockquote", "guide-quote");
      appendInline(quote, line.replace(/^>\s?/, ""));
      target().append(quote);
      continue;
    }
    if (/^[-*]\s+/.test(line)) {
      flush();
      const list = make("ul", "guide-list");
      while (index < lines.length && /^[-*]\s+/.test(lines[index].trim())) {
        const item = make("li");
        appendInline(item, lines[index].trim().replace(/^[-*]\s+/, ""));
        list.append(item);
        index++;
      }
      index--;
      target().append(list);
      continue;
    }
    if (/^\d+\.\s+/.test(line)) {
      flush();
      const list = make("ol", "guide-list");
      while (index < lines.length && /^\d+\.\s+/.test(lines[index].trim())) {
        const item = make("li");
        appendInline(item, lines[index].trim().replace(/^\d+\.\s+/, ""));
        list.append(item);
        index++;
      }
      index--;
      target().append(list);
      continue;
    }
    if (/^---+$/.test(line)) { flush(); continue; }
    paragraph.push(line);
  }
  flush();
}

/* v5.0: счётчики берутся из живых данных, а не из текста, чтобы руководство не устаревало. */
export function guideFacts() {
  const active = HUB_MODULES.filter(module => module.state === "active");
  return {
    MODULE_COUNT: String(active.length),
    MODULE_LIST: active.map(module => `${module.icon} ${module.title}`).join(", "),
    ICON_COUNT: String(HABIT_ICONS.length),
    BACKUP_COUNT: String(BACKUP_SECTIONS.length),
    BACKUP_LIST: BACKUP_SECTIONS.join(", ")
  };
}

export function resolveGuideMarkdown(markdown) {
  const facts = guideFacts();
  return String(markdown || "").replace(/\{\{([A-Z_]+)\}\}/g, (match, key) => (key in facts ? facts[key] : match));
}

function renderSection(section) {
  if (!guidePanel || !section) return;
  guidePanel.replaceChildren();
  guidePanel.id = `guide-panel-${section.id}`;
  guidePanel.setAttribute("aria-labelledby", `guide-tab-${section.id}`);
  const article = make("article", "guide-section");
  article.append(make("h2", "guide-section-title", section.title));
  renderMarkdown(resolveGuideMarkdown(section.markdown), article, section.id);
  guidePanel.append(article);
  guidePanel.scrollTop = 0;
}

function selectSection(id, focus = false) {
  const section = GUIDE_SECTIONS.find(item => item.id === id) || GUIDE_SECTIONS[0];
  activeSection = section.id;
  if (!guideTabs) return;
  for (const tab of guideTabs.querySelectorAll("[role=tab]")) {
    const selected = tab.dataset.guideTab === section.id;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
    tab.classList.toggle("active", selected);
    if (selected) activeTab = tab;
  }
  renderSection(section);
  if (focus && activeTab) activeTab.focus();
}

function closeGuide() {
  if (guideDialog?.open) guideDialog.close();
}

function buildDialog() {
  const dialog = document.createElement("dialog");
  dialog.id = "dialog-user-guide";
  dialog.className = "bottom-sheet user-guide";
  dialog.setAttribute("aria-label", GUIDE_TITLE);

  const head = make("div", "guide-head");
  const copy = make("div", "guide-head-copy");
  copy.append(make("p", "guide-kicker", "Справка"), make("h2", "guide-title", GUIDE_TITLE), make("p", "guide-subtitle", GUIDE_SUBTITLE));
  const close = make("button", "guide-close", "Закрыть");
  close.type = "button";
  close.setAttribute("aria-label", "Закрыть руководство");
  close.addEventListener("click", closeGuide);
  head.append(copy, close);

  const tabs = make("div", "guide-tabs");
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", "Разделы руководства");
  for (const section of GUIDE_SECTIONS) {
    const tab = make("button", "guide-tab", section.label);
    tab.type = "button";
    tab.id = `guide-tab-${section.id}`;
    tab.dataset.guideTab = section.id;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-controls", `guide-panel-${section.id}`);
    tab.addEventListener("click", () => selectSection(section.id));
    tab.addEventListener("keydown", event => {
      const direction = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      if (!direction) return;
      event.preventDefault();
      const current = TAB_IDS.indexOf(activeSection);
      const next = (current + direction + TAB_IDS.length) % TAB_IDS.length;
      selectSection(TAB_IDS[next], true);
    });
    tabs.append(tab);
  }

  const panel = make("div", "guide-panel");
  panel.setAttribute("role", "tabpanel");
  panel.tabIndex = 0;

  dialog.append(head, tabs, panel);
  dialog.addEventListener("click", event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    const outside = event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
    if (outside) closeGuide();
  });
  dialog.addEventListener("close", () => {
    const target = guideTrigger;
    guideTrigger = null;
    if (target?.isConnected) target.focus();
  });

  guideDialog = dialog;
  guideTabs = tabs;
  guidePanel = panel;
  document.body.append(dialog);
  selectSection(activeSection);
}

export function openGuide(options = {}) {
  if (!document?.body) return;
  if (!guideDialog) buildDialog();
  if (options.trigger instanceof HTMLElement) guideTrigger = options.trigger;
  if (!guideDialog.open) guideDialog.showModal();
  selectSection(activeSection);
  requestAnimationFrame(() => activeTab?.focus());
}












