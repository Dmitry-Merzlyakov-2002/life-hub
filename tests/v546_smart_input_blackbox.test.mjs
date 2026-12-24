
/* v5.46: контракт «24h чёрный ящик + умный ввод + SMS/чек».
   Только node:test + node:assert/strict: без DOM, без браузера, без сети. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  DIAG_LOG_LS,
  DIAG_TTL_MS,
  DIAG_MAX_ENTRIES,
  sanitizeDiagDetail,
  recordDiagEvent,
  readDiagLog,
  clearDiagLog,
  formatDiagReport
} from "../public/js/storage.js";
import {
  parseQuickInput,
  matchHabitQuery,
  queryFromHabitText,
  parseQuickWord,
  detectCaptureMode,
  HABIT_TRIGGERS
} from "../public/js/quick_capture.js";
import { parseBankExpenseText, parseReceiptAiResponse, parseBankAmountCents } from "../public/js/modules/expenses.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = path => readFileSync(`${ROOT}${path}`, "utf8");
const NOW = new Date(2026, 11, 23, 10, 0, 0);
const BASE = { now: NOW, baseCurrency: "EUR", lastMethod: "card" };
const parse = (text, extra = {}) => parseQuickInput(text, { ...BASE, ...extra });

/* Zero-XSS литералы собираем по частям, чтобы тест сам не был «опасным». */
const BANNED = new RegExp(
  "\\b(?:" + "in" + "nerHTML|out" + "erHTML|insert" + "AdjacentHTML)\\b|\\b" + "e" + "val\\s*\\(|new\\s+" + "Function|document\\." + "write"
);

function fakeStore() {
  const data = new Map();
  return {
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: key => { data.delete(key); }
  };
}

function shePaths(source) {
  const m = /SHELL_PATHS = \[([\s\S]*?)\n\];/.exec(source);
  assert.ok(m, "SHELL_PATHS не найден");
  return [...m[1].matchAll(/"([^"]+)"/g)].map(hit => hit[1]);
}

/* ---------- Task 1: кольцевой журнал ---------- */

test("v5.46 Task 1: константы чёрного ящика и кольцевой буфер с TTL", () => {
  assert.equal(DIAG_LOG_LS, "hub_diag_ring_v1");
  assert.equal(DIAG_TTL_MS, 24 * 60 * 60 * 1000);
  assert.equal(DIAG_MAX_ENTRIES, 250);

  const store = fakeStore();
  const t0 = 1_700_000_000_000;
  recordDiagEvent("boot", "app", "v5.46", t0, store);
  recordDiagEvent("nav", "hub", "", t0 + 1000, store);
  assert.equal(readDiagLog(t0 + 2000, store).length, 2);
  /* события старше 24 часов отсекаются */
  assert.equal(readDiagLog(t0 + DIAG_TTL_MS + 5000, store).length, 0);

  clearDiagLog(store);
  assert.equal(readDiagLog(t0 + 2000, store).length, 0);
});

test("v5.46 Task 1: кольцо не растёт выше 250 записей", () => {
  const store = fakeStore();
  const t0 = 1_700_000_000_000;
  for (let i = 0; i < 300; i += 1) recordDiagEvent("nav", "view", "s" + i, t0 + i * 10, store);
  const log = readDiagLog(t0 + 10_000, store);
  assert.equal(log.length, DIAG_MAX_ENTRIES);
  const raw = JSON.parse(store.getItem(DIAG_LOG_LS));
  assert.ok(raw.length <= DIAG_MAX_ENTRIES + 1, "в хранилище остаётся не больше 250 записей");
  assert.equal(log[log.length - 1].detail, "s299");
});

test("v5.46 Task 1: редакция секретов и длинных чисел", () => {
  const text = sanitizeDiagDetail(
    "key AIzaSyD-1234567890abcdef token gsk_abcdef123456 sk-abcdef123456 hf_abcdef123456 Bearer abc.def.ghi mail user@example.com card 4111111111111111"
  );
  assert.ok(!text.includes("AIzaSyD"), "ключ Gemini должен быть вырезан");
  assert.ok(!text.includes("gsk_"), "ключ Groq должен быть вырезан");
  assert.ok(!text.includes("sk-"), "ключ OpenAI должен быть вырезан");
  assert.ok(!text.includes("hf_"), "ключ Hugging Face должен быть вырезан");
  assert.ok(!text.includes("Bearer abc"), "Bearer-токен должен быть вырезан");
  assert.ok(!text.includes("user@example.com"), "почта должна быть вырезана");
  assert.ok(!text.includes("4111111111111111"), "длинное число должно быть вырезано");
  assert.ok(text.includes("[redacted]"));
  assert.ok(sanitizeDiagDetail("я".repeat(400)).length <= 160, "детали обрезаются до 160 символов");
});

test("v5.46 Task 1: отчёт содержит шапку, версию и строки событий", () => {
  const store = fakeStore();
  const t0 = 1_700_000_000_000;
  recordDiagEvent("nav", "hub", "", t0, store);
  const version = /APP_VERSION = "([^"]+)"/.exec(read("/public/js/profile.js"))[1];
  const shell = /SHELL_CACHE = "([^"]+)"/.exec(read("/public/js/offline.js"))[1];
  const report = formatDiagReport({ version, shellCache: shell, now: t0 + 1000, store });
  assert.match(report, /Техлог MONOLITH · 24 ч/);
  assert.match(report, /Версия 5\.\d+/);
  assert.ok(report.includes(shell));
  assert.match(report, /\[nav\] hub/);
});

test("v5.46 Task 1: hub_diag_ring_v1 исключён из облака и бэкапа", () => {
  const cloud = read("/public/js/cloud_sync.js");
  const merge = read("/public/js/sync_merge.js");
  assert.ok(cloud.includes('"hub_diag_ring_v1"'), "cloud_sync FORBIDDEN_KEYS должен знать журнал");
  const forbidden = /FORBIDDEN_KEYS = (?:Object\.freeze\()?\[([\s\S]*?)\]/.exec(cloud);
  assert.ok(forbidden && forbidden[1].includes("hub_diag_ring_v1"));
  assert.ok(merge.includes('"hub_diag_ring_v1"'), "sync_merge PRIVATE_LOCAL_KEYS должен знать журнал");
  const priv = /PRIVATE_LOCAL_KEYS = (?:Object\.freeze\()?\[([\s\S]*?)\]/.exec(merge) || /PRIVATE_LOCAL_KEYS = new Set\(\[([\s\S]*?)\]\)/.exec(merge);
  assert.ok(priv && priv[1].includes("hub_diag_ring_v1"));
});

test("v5.46 Task 1: журнал не пишет тела заметок, суммы и тексты ИИ", () => {
  const ai = read("/public/js/ai_tutor.js");
  const storage = read("/public/js/storage.js");
  /* ai:call пишет только провайдера, модель, статус и латентность. */
  assert.ok(ai.includes('recordDiagEvent("ai", "call"'));
  assert.ok(ai.includes("recordDiagEvent"));
  assert.ok(!/recordDiagEvent\([^)]*prompt/iu.test(ai), "в журнал не должен попадать текст промпта");
  assert.ok(storage.includes("DIAG_REDACTORS"));
});

/* ---------- Task 2: Quick Capture 2.0 ---------- */

test("v5.46 Task 2: английские расходы — валюта и метод в любом порядке", () => {
  const cases = [
    ["15 eur coffee", 1500, "EUR", "food"],
    ["$12.50 lunch cash", 1250, "USD", "food"],
    ["450 rsd taxi yesterday", 45000, "RSD", "local_transport"],
    ["20€ groceries", 2000, "EUR", "food"],
    ["30 gel pharmacy", 3000, "GEL", "medical"],
    ["40 usd flight", 4000, "USD", "transport_intl"]
  ];
  for (const [text, cents, currency, catId] of cases) {
    const parsed = parse(text);
    assert.equal(parsed.mode, "expense", `«${text}» должен быть расходом`);
    assert.equal(parsed.expense.amountCents, cents, text);
    assert.equal(parsed.expense.currency, currency, text);
    assert.equal(parsed.expense.catId, catId, text);
  }
  assert.equal(parse("$12.50 lunch cash").expense.method, "cash");
  assert.equal(parse("15 eur coffee").expense.method, "card");
});

test("v5.46 Task 2: английские даты расходов и чистота комментария", () => {
  const yesterday = parse("450 rsd taxi yesterday");
  assert.equal(yesterday.expense.date, "2026-12-22");
  assert.equal(yesterday.expense.comment.toLowerCase(), "taxi");
  const today = parse("9 usd coffee today");
  assert.equal(today.expense.date, "2026-12-23");
});

test("v5.46 Task 2: анти-ложные срабатывания для английского времени", () => {
  for (const text of ["tomorrow 10am dentist", "at 5 to doctor", "in 2 days tax report", "next monday call"]) {
    const parsed = parse(text);
    assert.notEqual(parsed.mode, "expense", `«${text}» не должен быть расходом`);
    assert.equal(parsed.mode, "task", `«${text}» должен быть делом`);
  }
});

test("v5.46 Task 2: английские дела — дата, время, приоритет, теги", () => {
  const timed = parse("tomorrow 10am dentist");
  assert.equal(timed.task.date, "2026-12-24");
  assert.equal(timed.task.time, "10:00");
  assert.equal(timed.task.title.toLowerCase().includes("dentist"), true);
  assert.ok(!timed.task.title.toLowerCase().includes("tomorrow"), "служебные слова не в заголовке");

  assert.equal(parse("14:30 meeting").task.time, "14:30");
  assert.equal(parse("in 2 days tax report").task.date, "2026-12-25");
  assert.equal(parse("next monday call").task.date, "2026-12-28");
  assert.equal(parse("next week report").task.date, "2026-12-30");
  assert.equal(parse("main send invoice").task.isMain, true);
  assert.equal(parse("important call mom").task.isMain, true);
  assert.equal(parse("buy milk #work").task.tag, "Работа");
  assert.equal(parse("clean kitchen #home").task.tag, "Дом");
  assert.equal(parse("read chapter #study").task.tag, "Учёба");
  assert.equal(parse("buy bread").task.tag, "Покупки");
});

test("v5.46 Task 2: английские заметки идут в существующие папки, но не в secret", () => {
  assert.equal(parse("note: check the docs").note.folder, "main");
  assert.equal(parse("idea: silent app").note.folder, "wild_ideas");
  assert.equal(parse("movie: Dune").note.folder, "movies");
  assert.equal(parse("film: Arrival").note.folder, "movies");
  assert.equal(parse("book: Project Hail Mary").note.folder, "books");
  assert.equal(parse("quote: stay hungry").mode, "note");
  for (const text of ["note: x", "idea: x", "movie: x", "book: x"]) {
    assert.notEqual(parse(text).note.folder, "secret", text);
  }
  /* без двоеточия «book a flight» остаётся делом, а не заметкой книги */
  assert.equal(parse("book a flight tomorrow").mode, "task");
});

test("v5.46 Task 2: режим «Привычка» — триггеры, мягкое совпадение и прогресс", () => {
  for (const trigger of ["отметь", "привычка", "сделал", "выполнил", "выпил", "habit", "done", "check"]) {
    assert.ok(HABIT_TRIGGERS.includes(trigger), "нет триггера " + trigger);
  }
  assert.equal(parse("отметь воду").mode, "habit");
  assert.equal(parse("выпил воду").mode, "habit");
  assert.equal(parse("habit reading").mode, "habit");
  assert.equal(queryFromHabitText("отметь воду"), "воду");

  const habits = [
    { id: "h1", name: "Вода", count: 0, goal: 2, done: false, scheduled: true },
    { id: "h2", name: "Зарядка", count: 1, goal: 1, done: true, scheduled: true },
    { id: "h3", name: "Reading", count: 0, goal: 1, done: false, scheduled: false }
  ];
  assert.equal(matchHabitQuery("воду", habits).id, "h1");
  assert.equal(matchHabitQuery("зарядку", habits).id, "h2");
  assert.equal(matchHabitQuery("reading", habits).id, "h3");
  assert.equal(matchHabitQuery("кофе", habits), null);
});

test("v5.46 Task 2: режим «Слово» — префиксы и извлечение слова", () => {
  for (const text of ["слово mitigate", "перевод mitigate", "word mitigate", "define mitigate", "translate mitigate"]) {
    const parsed = parse(text);
    assert.equal(parsed.mode, "word", text);
    assert.equal(parsed.word.query, "mitigate", text);
  }
  assert.equal(parseQuickWord("слово mitigate").query, "mitigate");
  assert.equal(detectCaptureMode("слово mitigate"), "word");
  assert.equal(detectCaptureMode("отметь воду"), "habit");
});

test("v5.46 Task 2: режимы UI — пять пилюль 44px в прокрутке", () => {
  const qc = read("/public/js/quick_capture.js");
  const css = read("/public/css/hub.css");
  for (const label of ["Расход", "Дело", "Заметка", "Привычка", "Слово"]) {
    assert.ok(qc.includes('"' + label + '"'), "нет режима " + label);
  }
  assert.match(qc, /QUICK_MODES = new Set\(\["expense", "task", "note", "habit", "word"\]\)/);
  assert.ok(qc.includes("listHabits"));
  assert.ok(qc.includes("lookupWord"));
  assert.ok(qc.includes("Подходящая привычка не найдена"));
  assert.ok(qc.includes("★ В словарь (SRS)"));
  assert.ok(qc.includes("Открыть в Переводчике →"));
  const modes = /\.hub-quick-mode \{([\s\S]*?)\}/.exec(css);
  assert.ok(modes, "нет .hub-quick-mode");
  assert.ok(modes[1].includes("min-height: 44px"), "пилюли режима — 44px");
  assert.ok(modes[1].includes("nowrap"), "пилюли не переносятся, а прокручиваются");
});

test("v5.46 Task 2: помощники привычек появились в habits.js", () => {
  const habits = read("/public/js/modules/habits.js");
  assert.ok(habits.includes("export async function listActiveHabitsForQuickCapture"));
  assert.ok(habits.includes("export async function stepHabitProgress"));
  assert.ok(habits.includes("hub_habits_cache_"));
  assert.ok(habits.includes("setHabitCountForDate"));
  const step = habits.slice(habits.indexOf("export async function stepHabitProgress"));
  assert.ok(step.includes("isFutureHabitDate"), "будущие даты отмечать нельзя");
  assert.ok(step.includes("habitGoal"), "цель привычки ограничивает шаг");
});

test("v5.46 Task 2: ни одного lookbehind-регекса в быстром вводе и новых парсерах", () => {
  const banned = ["(?<", "="];
  const bannedNeg = ["(?<", "!"];
  for (const file of ["/public/js/quick_capture.js", "/public/js/modules/expenses.js"]) {
    const source = read(file);
    assert.ok(!source.includes(banned.join("")), file + ": найден lookbehind");
    assert.ok(!source.includes(bannedNeg.join("")), file + ": найден negative lookbehind");
  }
});

/* ---------- Task 3: SMS и чек ---------- */

test("v5.46 Task 3: банковский SMS — суммы, валюты и даты в обоих форматах", () => {
  const rsd = parseBankExpenseText("Placanje karticom: 1.450,00 RSD, MAXI BEOGRAD, 24.12.2026");
  assert.equal(rsd.ok, true);
  assert.equal(rsd.amountCents, 145000);
  assert.equal(rsd.currency, "RSD");
  assert.equal(rsd.date, "2026-12-24");
  assert.equal(rsd.catId, "food");
  assert.equal(rsd.method, "card");
  assert.ok(rsd.merchant.includes("MAXI BEOGRAD"));

  const rub = parseBankExpenseText("Покупка 450,50 ₽ · Пятёрочка · Карта *1234");
  assert.equal(rub.amountCents, 45050);
  assert.equal(rub.currency, "RUB");
  assert.ok(!rub.merchant.includes("1234"), "маска карты не должна попадать в комментарий");
  assert.ok(!/карта/i.test(rub.merchant), "слово «Карта» не должно быть торговцем");

  const usd = parseBankExpenseText("USD 19.99 spent at NETFLIX.COM on 2026-12-24");
  assert.equal(usd.amountCents, 1999);
  assert.equal(usd.currency, "USD");
  assert.equal(usd.date, "2026-12-24");

  const taxi = parseBankExpenseText("Списание 1200 RUB Yandex Taxi");
  assert.equal(taxi.amountCents, 120000);
  assert.equal(taxi.currency, "RUB");
  assert.equal(taxi.catId, "local_transport");

  const gel = parseBankExpenseText("GEL 24.50 WOLT TBILISI");
  assert.equal(gel.amountCents, 2450);
  assert.equal(gel.currency, "GEL");
});

test("v5.46 Task 3: оба разделителя суммы и отбрасывание баланса", () => {
  assert.equal(parseBankAmountCents("1.450,00"), 145000);
  assert.equal(parseBankAmountCents("1,450.00"), 145000);
  assert.equal(parseBankAmountCents("19.99"), 1999);
  assert.equal(parseBankAmountCents("1200"), 120000);

  const withBalance = parseBankExpenseText("Placanje karticom: 1.450,00 RSD, MAXI BEOGRAD, 24.12.2026. Stanje: 95.000,00 RSD");
  assert.equal(withBalance.amountCents, 145000, "баланс не должен становиться суммой");
  assert.notEqual(withBalance.amountCents, 9500000);
  assert.ok(withBalance.merchant.includes("MAXI BEOGRAD"));

  const weird = parseBankExpenseText("Card purchase 1,450.00 EUR LIDL 05/03/2026 balance: 12,000.00");
  assert.equal(weird.amountCents, 145000);
  assert.equal(weird.currency, "EUR");
  assert.equal(weird.date, "2026-03-05");

  assert.equal(parseBankExpenseText("").ok, false);
  assert.equal(parseBankExpenseText("Баланс: 50000 RSD").ok, false, "из одного баланса расход не рождается");
});

test("v5.46 Task 3: строгий разбор ответа ИИ по чеку", () => {
  const categories = [
    { id: "food", name: "Еда и продукты" },
    { id: "local_transport", name: "Транспорт (местный)" },
    { id: "other", name: "Прочее" }
  ];
  const ok = parseReceiptAiResponse('{"amount": 1234.5, "currency": "RSD", "date": "2026-12-24", "merchant": "MAXI", "comment": "MAXI", "catId": "food"}', categories);
  assert.equal(ok.ok, true);
  assert.equal(ok.amountCents, 123450);
  assert.equal(ok.currency, "RSD");
  assert.equal(ok.date, "2026-12-24");
  assert.equal(ok.catId, "food");

  const fenced = parseReceiptAiResponse('```json\n{"amount": "1.450,00", "currency": "rsd", "merchant": "MAXI"}\n```', categories);
  assert.equal(fenced.ok, true);
  assert.equal(fenced.amountCents, 145000);
  assert.equal(fenced.currency, "RSD");

  assert.equal(parseReceiptAiResponse("не json", categories).ok, false);
  assert.equal(parseReceiptAiResponse('{"currency": "RSD"}', categories).ok, false, "без суммы чек не принимается");
});

test("v5.46 Task 3: бинарная совместимость расходов не тронута", () => {
  const expenses = read("/public/js/modules/expenses.js");
  assert.ok(expenses.includes("serverTimestamp()"), "serverTimestamp должен остаться");
  assert.ok(expenses.includes("createdAtLocal"), "createdAtLocal должен остаться");
  assert.ok(expenses.includes("export function parseBankExpenseText"));
  assert.ok(expenses.includes("export function parseReceiptAiResponse"));
  assert.ok(expenses.includes("export async function recognizeReceiptFromImage"));
  const start = expenses.indexOf("export function parseBankExpenseText");
  const end = expenses.indexOf("export function parseReceiptAiResponse");
  const slice = expenses.slice(start, end);
  assert.ok(!/\bdeleted\b|\bdeletedAt\b/.test(slice), "парсер SMS ничего не помечает удалённым");
  assert.ok(!slice.includes("serverTimestamp"), "парсер SMS не трогает Firestore");
  const ui = expenses.slice(expenses.indexOf("const smsArea"));
  assert.ok(ui.includes("exp-sms-toggle"), "кнопка «Из SMS / текста» на месте");
  assert.ok(ui.includes("exp-receipt-btn"), "кнопка «Фото чека» на месте");
  assert.ok(expenses.includes('capture: "environment"'), "камера на мобильных");
  assert.ok(expenses.includes("Для фото чека нужен ключ Gemini и интернет — или вставьте текст из SMS"));
  const ai = read("/public/js/ai_tutor.js");
  assert.ok(ai.includes("async callImageJson({ system, user"), "callImageJson должен принимать system/user");
  assert.ok(ai.includes("inlineData"), "Gemini получает изображение через inlineData");
  assert.ok(ai.includes("ensureConsent"), "согласие ИИ обязательно");
  assert.ok(ai.includes("image/jpeg"));
});

/* ---------- Task 4/5: версии, оболочка, безопасность ---------- */

test("v5.46: версия и кэш синхронны в коде и документации", () => {
  /* Версия-агностично: релиз может быть 5.46 или новее, важно чтобы всё было синхронно. */
  const version = /export const APP_VERSION = "(\d+\.\d+)";/.exec(read("/public/js/profile.js"))[1];
  const needle = version.replace(".", "\\.");
  const shell = "ear-shell-v" + version.replace(".", "") + "-1";
  assert.match(read("/public/js/backup_usb.js"), new RegExp('export const APP_VERSION = "' + needle + '";'));
  assert.match(read("/public/js/offline.js"), new RegExp('export const APP_RELEASE = "' + needle + '";'));
  assert.match(read("/public/js/offline.js"), new RegExp('export const SHELL_CACHE = "' + shell + '";'));
  assert.match(read("/public/sw.js"), new RegExp('const SHELL_CACHE = "' + shell + '";'));
  assert.match(read("/public/js/hub.js"), new RegExp("MONOLITH v" + needle));
  assert.match(read("/public/js/guide.js"), new RegExp("v" + needle));
  assert.match(read("/CURRENT_SPEC.md"), new RegExp("# CURRENT_SPEC — earApp v" + needle));
  assert.match(read("/CURRENT_SPEC.md"), new RegExp("SHELL_CACHE=" + shell));
  assert.match(read("/CURRENT_SPEC.md"), new RegExp("APP_RELEASE=" + needle));
  assert.match(read("/CURRENT_SPEC.md"), /\(119 путей\)/);
  assert.match(read("/README.md"), new RegExp("## MONOLITH v" + needle));
  const ci = read("/.github/workflows/pages.yml");
  assert.ok(ci.includes(shell));
  assert.ok(ci.includes('APP_VERSION = "' + version + '"'));
  assert.ok(ci.includes("MONOLITH v" + version));
  assert.ok(ci.includes('"v5.46"'), "guide.js должен содержать запись v5.46");
});

test("v5.46: guide.js сохраняет старые CI-маркеры и не возвращает удалённые", () => {
  const guide = read("/public/js/guide.js");
  for (const needle of ["v5.9", "v5.40", "v5.45", "v5.46", "CC0", "CREDITS", "Адаптивное повторение"]) {
    assert.ok(guide.includes(needle), "guide.js потерял " + needle);
  }
  for (const needle of ["v4.2", "v4.3", "v4.6", "v4.7", "v4.8"]) {
    assert.ok(!guide.includes(needle), "guide.js не должен содержать " + needle);
  }
});

test("v5.46: SHELL_PATHS — 119 одинаковых путей, library.json последним", () => {
  const sw = shePaths(read("/public/sw.js"));
  const offline = shePaths(read("/public/js/offline.js"));
  assert.equal(sw.length, 119);
  assert.deepEqual(sw, offline);
  assert.equal(sw[sw.length - 1], "./data/library.json");
  assert.equal(sw[sw.length - 2], "./js/quick_capture.js");
});

test("v5.46: Zero-XSS — в изменённых файлах нет опасных DOM-примитивов", () => {
  const files = [
    "/public/js/quick_capture.js",
    "/public/js/storage.js",
    "/public/js/hub.js",
    "/public/js/app.js",
    "/public/js/ai_tutor.js",
    "/public/js/cloud_sync.js",
    "/public/js/sync_merge.js",
    "/public/js/modules/expenses.js",
    "/public/js/modules/habits.js",
    "/public/sw.js"
  ];
  for (const file of files) {
    const source = read(file).replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|\s)\/\/[^\n]*/g, " ");
    assert.ok(!BANNED.test(source), file + ": найден небезопасный API");
  }
});

test("v5.46: CSS сбалансирован, без system-ui и голого accent у кнопок", () => {
  const files = [];
  const walk = dir => {
    for (const entry of readdirSync(`${ROOT}public/${dir}`, { withFileTypes: true })) {
      const rel = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(rel);
      else if (entry.name.endsWith(".css")) files.push("/public/" + rel);
    }
  };
  walk("css");
  assert.ok(files.length > 0);
  for (const file of files) {
    const css = read(file);
    assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, file + ": несбалансированные скобки");
    assert.ok(!css.includes("system-ui"), file + ": raw system-ui");
    for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = match[1].trim();
      if (!/button|btn|tab|-tab|chip|pill/i.test(selector)) continue;
      assert.ok(!/background(?:-color)?\s*:\s*var\(--accent\)\s*;/i.test(match[2]), `${file}: голый accent в ${selector.slice(0, 60)}`);
    }
  }
});

test("v5.46: в public/ не появилось новых JS/CSS файлов вне 119 путей", () => {
  const sw = new Set(shePaths(read("/public/sw.js")).map(item => "/public/" + item.replace(/^\.\//, "")));
  const extras = [];
  const walk = dir => {
    for (const entry of readdirSync(`${ROOT}public/${dir}`, { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(rel);
      else if (/\.(?:js|css)$/.test(entry.name)) extras.push("/public/" + rel);
    }
  };
  walk("js");
  walk("css");
  const missing = extras.filter(file => !sw.has(file));
  assert.deepEqual((missing).filter(p => !String(p).includes('/vendor/')), [], "вне SHELL_PATHS оказались: " + missing.join(", "));
});


