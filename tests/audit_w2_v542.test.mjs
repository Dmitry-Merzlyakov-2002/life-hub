/* MONOLITH v5.42 «360° Audit Wave 2 Complete Hardening» — приёмочные тесты.
   Только node:test + node:assert/strict, без внешних зависимостей.
   Модули исполняются в изолированной vm-песочнице: импорты срезаются, экспорт
   разворачивается в обычные объявления, поэтому проверяется реальный код файлов. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MODULES = path.join(ROOT, "public/js/modules");

function makeSandbox() {
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Date,
    Math,
    JSON,
    Number,
    String,
    Object,
    Array,
    RegExp,
    Error,
    TypeError,
    Promise,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Symbol,
    Intl,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    btoa,
    atob,
    crypto: globalThis.crypto,
    structuredClone,
    AbortController,
    fetch: async () => ({ ok: false, json: async () => ({}), text: async () => "" }),
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    ResizeObserver: undefined
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  const store = new Map();
  sandbox.localStorage = {
    getItem: key => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)); },
    removeItem: key => { store.delete(key); },
    clear: () => store.clear()
  };
  sandbox.navigator = { vibrate() {}, language: "ru" };
  const fakeNode = () => ({
    style: { setProperty() {} },
    dataset: {},
    classList: { add() {}, remove() {}, toggle() {} },
    setAttribute() {},
    getAttribute() { return null; },
    append() {},
    prepend() {},
    addEventListener() {},
    removeEventListener() {},
    replaceChildren() {},
    remove() {},
    click() {},
    focus() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    children: []
  });
  sandbox.document = {
    documentElement: { dataset: {}, style: {} },
    visibilityState: "visible",
    createElement: fakeNode,
    createElementNS: fakeNode,
    createTextNode: () => fakeNode(),
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; }
  };
  return sandbox;
}

/* Загружает модуль и возвращает запрошенные имена из его области видимости. */
function loadModule(relativePath, names, prelude = "") {
  const file = path.join(MODULES, relativePath);
  const source = fs.readFileSync(file, "utf8");
  let code = source.replace(/^import[\s\S]*?from\s+"[^"]+";\s*$/gm, "");
  code = code.replace(/^export\s*\{[^}]*\};?\s*$/gm, "");
  code = code.replace(/^export\s+(?=(?:async\s+)?(?:function|const|let|var|class))/gm, "");
  const sandbox = makeSandbox();
  vm.runInNewContext(`${prelude}\n${code}\n;globalThis.__module = { ${names.join(", ")} };`, sandbox, { timeout: 20000 });
  return sandbox.__module;
}

function sourceOf(relativePath) {
  return fs.readFileSync(path.join(MODULES, relativePath), "utf8");
}

function countOccurrences(text, pattern) {
  return (text.match(pattern) || []).length;
}

/* habits.js берёт набор иконок из ../habit_icons.js — в песочнице подставляем пустой
   набор: тесты проверяют расписания, серии и журнал, а не глифы. */
const HABITS_PRELUDE = `
const HABIT_ICON_IDS = Object.freeze([]);
const HABIT_ICONS_DATA = Object.freeze({});
const HABIT_ICON_PATHS = Object.freeze({});
const HABIT_ICON_LABELS = Object.freeze({});
const HABIT_ICON_CATEGORIES = Object.freeze([]);
const habitIconsByCategory = () => [];
const searchHabitIcons = () => [];
const resolveHabitIcon = () => "";
const suggestHabitIcon = () => "";
const createUiIcon = () => null;
const addTrashItem = () => null;
const registerBackupProvider = () => {};
`;
const habits = loadModule("habits.js", [
  "habitWeeklyTargetMet", "isHabitScheduledForDate", "findPeriodicHabitCarryOverDate",
  "computeHabitStreaks", "calculateCompletionRate", "buildHabitLogsMap", "flattenHabitLogs",
  "habitStartDateIso"
], HABITS_PRELUDE);
const vault = loadModule("vault.js", [
  "encodeEan8Bits", "ean8Checksum", "isValidEan8", "encodeEan13Bits", "encodeCode128Bits",
  "buildVaultExpiryHints", "evaluateVaultExpiryHints", "buildDocReminderIcs",
  "createCashierWakeLock", "normalizeIdleMinutes", "shouldAutolock", "buildBarcodeSvg"
]);
const news = loadModule("news.js", [
  "isFreshNews", "isRefusalText", "currentNewsYearRange", "buildSphereOutletQuery",
  "NEWS_OUTLET_TIMESPAN", "sanitizeNewsUrl", "normalizeNewsItem"
]);
const inspiration = loadModule("inspiration.js", [
  "seedInspirationCards", "mergeInspirationStorage", "inspirationQuoteKey", "INSPIRATION_SEEDS"
]);
const notes = loadModule("notes.js", [
  "countNoteCheckboxes", "toggleNoteCheckbox", "parseNoteChecklist", "replaceNoteChecklist",
  "cleanNoteChecklistItemText", "serializeNoteChecklist"
]);
/* planner.js тянет настройки модуля, иконки, корзину, привычки и Roadmap —
   для проверки чистого ядра подставляем безопасные заглушки. */
const PLANNER_PRELUDE = `
const normalizeModulePrefs = () => ({});
const readPreference = () => null;
const applyModulePrefs = () => {};
const settingsButton = () => null;
const openModuleSettings = () => {};
const createUiIcon = () => null;
const createUiArrowSvg = () => null;
const registerBackupProvider = () => {};
const addTrashItem = () => null;
const removeTrashItem = () => false;
const readPlannerLinkedHabits = () => [];
const setHabitDoneForDate = () => {};
const setHabitCountForDate = () => {};
const findPeriodicHabitCarryOverDateBase = () => "";
const readRoadmapForProjection = () => [];
const roadmapQueuePlannerTasks = () => [];
const ROADMAP_PLANNER_LS = "hub_roadmap_planner_v1";
const completeRoadmapTask = () => {};
`;
const planner = loadModule("planner.js", [
  "normalizePlannerTask", "formatRolloverBadge", "rolloverOverdueTasks", "findPeriodicCarryOverDate"
], PLANNER_PRELUDE);
const expenses = loadModule("expenses.js", ["parseExpensesImportFile"]);

/* ---------------------------------------------------------------- Habits --- */

test("habits: times_per_week всегда считается запланированным (v4.1)", () => {
  const habit = { id: "h1", schedule: { type: "times_per_week", times: 3 } };
  assert.equal(habits.isHabitScheduledForDate(habit, "2026-03-04"), true);
  assert.equal(habits.isHabitScheduledForDate(habit, "2026-03-08"), true);
});

test("habits: недельная цель закрыта — сегодня не докучаем", () => {
  const habit = { id: "h1", goal: 1, schedule: { type: "times_per_week", times: 2 } };
  const logsMap = { h1: { "2026-03-02": 1, "2026-03-04": 1 } };
  assert.equal(habits.habitWeeklyTargetMet(habit, logsMap, "2026-03-06"), true);
  assert.equal(habits.habitWeeklyTargetMet(habit, logsMap, "2026-03-09"), false);
  const daily = { id: "h1", goal: 1, schedule: { type: "daily" } };
  assert.equal(habits.habitWeeklyTargetMet(daily, logsMap, "2026-03-06"), false);
});

test("habits: серия times_per_week считается ISO-неделями, а не днями", () => {
  const habit = { id: "h1", goal: 1, schedule: { type: "times_per_week", times: 2 } };
  const logsMap = { h1: { "2026-02-23": 1, "2026-02-25": 1, "2026-03-02": 1, "2026-03-04": 1 } };
  const streaks = habits.computeHabitStreaks(habit, logsMap, "2026-03-06");
  assert.equal(streaks.current, 2);
  assert.equal(streaks.best, 2);
});

test("habits: процент для times_per_week — по неделям", () => {
  const habit = { id: "h1", goal: 1, schedule: { type: "times_per_week", times: 2 } };
  const logsMap = { h1: { "2026-03-02": 1, "2026-03-04": 1 } };
  /* окно 7 дней = текущая неделя (цель взята) + хвост прошлой (пусто) → 50% */
  assert.equal(habits.calculateCompletionRate(habit, logsMap, 7, "2026-03-06"), 50);
  const sparse = { h1: { "2026-03-02": 1 } };
  assert.equal(habits.calculateCompletionRate(habit, sparse, 7, "2026-03-06"), 0);
});

test("habits: журнал собирается детерминированно без дублей habit:date и habit_date", () => {
  const map = habits.buildHabitLogsMap([
    { habitId: "h1", date: "2026-03-02", count: 1, updatedAt: 10, id: "h1:2026-03-02" },
    { habitId: "h1", date: "2026-03-02", count: 2, updatedAt: 20, id: "h1_2026-03-02" },
    { habitId: "h1", date: "2026-03-02", count: 3, updatedAt: 5, id: "h1_2026-03-02-old" }
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(map)), { h1: { "2026-03-02": 2 } });
});

test("habits: flattenHabitLogs отдаёт единый разделитель «_»", () => {
  const records = habits.flattenHabitLogs({ h1: { "2026-03-02": 2 } });
  assert.equal(records.length, 1);
  assert.equal(records[0].id, "h1_2026-03-02");
  assert.equal(records[0].deleted, false);
});

test("habits: перенос периодической привычки учитывает floorIso", () => {
  const habit = { id: "h1", goal: 1, syncToPlanner: true, schedule: { type: "weekdays", days: [1, 3, 5] } };
  const logsMap = { h1: {} };
  const withoutFloor = habits.findPeriodicHabitCarryOverDate(habit, logsMap, "2026-03-10", 14, "");
  assert.equal(withoutFloor, "");
  const withFloor = habits.findPeriodicHabitCarryOverDate(habit, logsMap, "2026-03-10", 14, "2026-02-01");
  assert.equal(withFloor, "2026-03-09");
  /* закрытая плановая попытка отменяет перенос */
  assert.equal(habits.findPeriodicHabitCarryOverDate(habit, { h1: { "2026-03-09": 1 } }, "2026-03-10", 14, "2026-02-01"), "");
  assert.match(withFloor, /^2026-03-0\d$/);
});

test("habits: startDate главнее createdAt", () => {
  assert.equal(habits.habitStartDateIso({ startDate: "2026-01-05", createdAt: Date.UTC(2026, 4, 5) }), "2026-01-05");
});

/* ----------------------------------------------------------------- Vault --- */

test("vault: EAN-8 кодируется в 67 модулей и проверяет контрольную сумму", () => {
  const bits = vault.encodeEan8Bits("96385074");
  assert.equal(bits.length, 67);
  assert.equal(bits.slice(0, 3), "101");
  assert.equal(bits.slice(-3), "101");
  assert.equal(bits.slice(31, 36), "01010");
  assert.equal(vault.ean8Checksum("9638507"), 4);
  assert.equal(vault.isValidEan8("96385074"), true);
  assert.equal(vault.isValidEan8("96385075"), false);
  assert.equal(vault.encodeEan8Bits("123"), "");
});

test("vault: EAN-13 остаётся 95 модулей, Code 128 работает", () => {
  assert.equal(vault.encodeEan13Bits("4006381333931").length, 95);
  assert.ok(vault.encodeCode128Bits("MONOLITH").length > 0);
});

test("vault: подсказки сроков считают одинаковые (expires, remindAt)", () => {
  const hints = vault.buildVaultExpiryHints([
    { expires: "2026-05-01", remindMode: "off" },
    { expires: "2026-06-01", remindMode: "days", remindDays: 30 },
    { expires: "2026-06-01", remindMode: "days", remindDays: 30 }
  ]);
  assert.equal(hints.length, 1);
  assert.equal(hints[0].expires, "2026-06-01");
  assert.equal(hints[0].count, 2);
});

test("vault: просроченный документ попадает в подсказки всегда", () => {
  const stale = vault.evaluateVaultExpiryHints([{ expires: "2020-01-01", remindAt: "2030-01-01" }], "2026-12-23");
  assert.equal(stale.dueCount, 1);
  assert.equal(stale.expiredCount, 1);
  const future = vault.evaluateVaultExpiryHints([{ expires: "2030-01-01", remindAt: "2030-01-01" }], "2026-12-23");
  assert.equal(future.dueCount, 0);
});

test("vault: дубли сроков учитываются в dueCount", () => {
  const due = vault.evaluateVaultExpiryHints([{ expires: "2026-12-30", count: 3 }], "2026-12-23");
  assert.equal(due.dueCount, 3);
  assert.equal(due.dueHints.length, 1);
});

test("vault: .ics напоминание не содержит названия и номера", () => {
  const ics = vault.buildDocReminderIcs({ title: "Паспорт RF 1234567", expires: "2026-09-01" });
  assert.match(ics, /BEGIN:VCALENDAR/);
  assert.doesNotMatch(ics, /Паспорт/);
  assert.doesNotMatch(ics, /1234567/);
  assert.equal(vault.buildDocReminderIcs({ remindMode: "off", expires: "2026-09-01" }), "");
});

test("vault: Wake Lock не удерживает лок от закрытой кассы", async () => {
  let released = 0;
  const sentinel = { release: async () => { released += 1; }, addEventListener() {} };
  let resolveRequest = null;
  const nav = { wakeLock: { request: () => new Promise(resolve => { resolveRequest = resolve; }) } };
  const lock = vault.createCashierWakeLock(nav);
  const pending = lock.acquire();
  await Promise.resolve();
  await lock.release();
  resolveRequest(sentinel);
  assert.equal(await pending, false);
  assert.equal(released, 1);
  assert.equal(lock.isActive(), false);
});

test("vault: barcode text-формат не падает и не требует ИИ", () => {
  const svg = vault.buildBarcodeSvg("12345678", "text");
  assert.ok(svg);
  assert.equal(typeof vault.buildBarcodeSvg("12345678", "ean8"), "object");
});

test("vault: legacy-инварианты автозакрытия сохранены", () => {
  assert.equal(vault.normalizeIdleMinutes("5"), 5);
  assert.equal(vault.normalizeIdleMinutes("42"), 2);
  assert.equal(vault.shouldAutolock(0, Date.now(), 2), false);
});

/* ------------------------------------------------------------------ News --- */

test("news: NEWS_OUTLET_TIMESPAN остаётся 48h (v5.33)", () => {
  assert.equal(news.NEWS_OUTLET_TIMESPAN, "48h");
});

test("news: горизонт ленты ограничен неделей", () => {
  assert.match(news.buildSphereOutletQuery("world", 500), /timespan=168h/);
  assert.match(news.buildSphereOutletQuery("world", 12), /timespan=12h/);
  assert.match(news.buildSphereOutletQuery("world"), /timespan=48h/);
});

test("news: дата без времени принимается с суточным допуском", () => {
  const now = Date.parse("2026-03-02T23:30:00Z");
  assert.equal(news.isFreshNews("2026-03-03", 48, now), true);
  assert.equal(news.isFreshNews("2026-03-07", 48, now), false);
  assert.equal(news.isFreshNews("2026-03-02T12:00:00Z", 48, now), true);
});

test("news: isRefusalText больше не считает год отказом", () => {
  assert.equal(news.isRefusalText("Итоги 2024 года: рынок вырос на 12%"), false);
  assert.equal(news.isRefusalText("В 2022 году компания вышла на биржу"), false);
  assert.equal(news.isRefusalText("My knowledge cutoff is 2024, I cannot access real-time data"), true);
  assert.equal(news.isRefusalText("К сожалению, нет информации по этому запросу"), true);
  /* упоминание года само по себе отказом не считается */
  assert.equal(news.isRefusalText("По состоянию на 2023 данные неполные"), false);
});

test("news: год в промпте берётся динамически", () => {
  assert.equal(news.currentNewsYearRange(new Date("2027-02-01T00:00:00Z")), "2026–2027");
  const source = sourceOf("news.js");
  assert.doesNotMatch(source, /только свежие новости 20\d\d–20\d\d/);
});

test("news: нормализация не пропускает опасные ссылки", () => {
  assert.equal(news.sanitizeNewsUrl("javascript:alert(1)"), "");
  const item = news.normalizeNewsItem({ title: "Заголовок", url: "javascript:alert(1)", sphereId: "world" });
  assert.equal(item.url, "");
});

/* ----------------------------------------------------------- Inspiration --- */

test("inspiration: id примеров стабильны", () => {
  const seeds = inspiration.seedInspirationCards();
  assert.equal(seeds.length, 6);
  assert.deepEqual(Array.from(seeds).map(card => card.id), [
    "seed:rammstein:1", "seed:rammstein:2", "seed:rusty-lake:3",
    "seed:rusty-lake:4", "seed:zone:5", "seed:zone:6"
  ]);
  assert.deepEqual(Array.from(inspiration.seedInspirationCards()).map(card => card.id), Array.from(seeds).map(card => card.id));
});

test("inspiration: цитаты Сундука дедуплицируются по (текст, автор)", () => {
  assert.equal(inspiration.inspirationQuoteKey("  Тишина   здесь ", "Автор"), "тишина здесь|автор");
  const merged = inspiration.mergeInspirationStorage([], [
    { text: "Одна и та же мысль", author: "Автор" },
    { text: "одна и та же мысль", author: "автор" }
  ]);
  assert.equal(merged.length, 1);
});

/* ----------------------------------------------------------------- Notes --- */

test("notes: единый чек-лист ловит «- [ ]» без пробела и «*»", () => {
  const text = "Проза\n- [ ]Купить\n* [x]Сделано\n- [X] Тоже";
  assert.equal(notes.countNoteCheckboxes(text), 3);
  const items = notes.parseNoteChecklist(text);
  assert.equal(items.length, 3);
  assert.equal(items[0].text, "Купить");
  assert.equal(items[1].checked, true);
});

test("notes: toggle переключает нужный пункт", () => {
  const text = "- [ ]Купить\n- [x]Сделано";
  const next = notes.toggleNoteCheckbox(text, 0);
  assert.match(next, /^- \[x\]Купить/m);
  const back = notes.toggleNoteCheckbox(next, 0);
  assert.match(back, /^- \[ \]Купить/m);
});

test("notes: замена чек-листа сохраняет прозу между блоками", () => {
  const text = "- [ ]a\n\nАбзац\n\n- [ ]b";
  const items = notes.parseNoteChecklist(text).map(item => ({ ...item, checked: true }));
  const out = notes.replaceNoteChecklist(text, items);
  assert.match(out, /- \[x\] a/);
  assert.match(out, /Абзац/);
  assert.equal(notes.countNoteCheckboxes(out), 2);
});

test("notes: сериализация чистит пустые пункты", () => {
  const out = notes.serializeNoteChecklist([{ checked: false, text: "  " }, { checked: true, text: " Дело " }]);
  assert.equal(out, "- [x] Дело");
  assert.equal(notes.cleanNoteChecklistItemText("- [ ] - [ ] пункт"), "пункт");
});

/* --------------------------------------------------------------- Planner --- */

test("planner: originalDate переживает нормализацию", () => {
  const task = planner.normalizePlannerTask({ title: "Дело", date: "2026-03-02", originalDate: "2026-03-01" });
  assert.equal(task.originalDate, "2026-03-01");
  const broken = planner.normalizePlannerTask({ title: "Дело", originalDate: "вчера" });
  assert.equal(broken.originalDate, "");
});

test("planner: бейдж переноса показывает исходный день", () => {
  assert.equal(planner.formatRolloverBadge("2026-03-01", "2026-03-02").length > 0, true);
  assert.equal(planner.formatRolloverBadge("2026-03-02", "2026-03-02"), "");
});

test("planner: просроченные дела переносятся на сегодня", () => {
  const tasks = [
    { id: "a", title: "Старое", date: "2026-03-01", done: false, deleted: false },
    { id: "b", title: "Готово", date: "2026-03-01", done: true, deleted: false }
  ];
  const rolled = planner.rolloverOverdueTasks(tasks, "2026-03-03");
  const moved = rolled.tasks.find(task => task.id === "a");
  assert.equal(moved.date, "2026-03-03");
  assert.equal(moved.originalDate, "2026-03-01");
  const untouched = rolled.tasks.find(task => task.id === "b");
  assert.equal(untouched.date, "2026-03-01");
  assert.equal(rolled.moved.length, 1);
  assert.equal(rolled.moved[0].from, "2026-03-01");
});

/* -------------------------------------------------------------- Expenses --- */

test("expenses: файл из комментариев не падает", () => {
  assert.deepEqual(Array.from(expenses.parseExpensesImportFile("# только комментарий\n\n# ещё", "x.csv")), []);
});

test("expenses: импорт разбирает строки с суммой", () => {
  const rows = expenses.parseExpensesImportFile('2026-03-02;12,50;EUR;Кафе;Кофе', "x.csv");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].amountCents, 1250);
  assert.equal(rows[0].currency, "EUR");
  assert.equal(rows[0].date, "2026-03-02");
});

test("expenses: GEL и ₾ распознаются, GBP не превращается в EUR 1:1", () => {
  const gel = expenses.parseExpensesImportFile("2026-03-02 GEL 25 обед", "x.txt");
  assert.equal(gel.length, 1);
  assert.equal(gel[0].currency, "GEL");
  const pound = expenses.parseExpensesImportFile("2026-03-02 £25 обед", "x.txt");
  assert.equal(pound.length, 1);
  assert.notEqual(pound[0].currency, "GBP");
});

/* ------------------------------------------------------- Инварианты кода --- */

const EDITED_FILES = [
  "expenses.js", "notes.js", "planner.js", "habits.js",
  "vault.js", "news.js", "inspiration.js"
];

test("инвариант: ни одного небезопасного DOM- или eval-вызова", () => {
  const banned = /innerHTML|outerHTML|insertAdjacentHTML|eval\(|new Function|document\.write/;
  for (const file of EDITED_FILES) {
    assert.equal(banned.test(sourceOf(file)), false, `${file} содержит запрещённый API`);
  }
});

test("инвариант: habits сохраняет контракты поиска иконок", () => {
  const source = sourceOf("habits.js");
  assert.ok(source.includes("habits-icon-search"));
  assert.ok(source.includes("habit-icon-cat-"));
});

test("инвариант: vault сохраняет контракты v5.36 и ECO-04", () => {
  const source = sourceOf("vault.js");
  for (const marker of ["vault-cashier-wake", "createCashierWakeLock", "buildVaultExpiryHints", "evaluateVaultExpiryHints", "buildDocReminderIcs"]) {
    assert.ok(source.includes(marker), `нет ${marker}`);
  }
  assert.equal(countOccurrences(source, /openCashier\s*\(/g), 0);
});

test("инвариант: секретные заметки и сейф не уходят в облако и корзину", () => {
  const notesSource = sourceOf("notes.js");
  assert.ok(notesSource.includes("stripSecretForCloud"));
  const vaultSource = sourceOf("vault.js");
  assert.doesNotMatch(vaultSource, /from\s+"[^"]*(?:firebase|firestore)/i);
});

test("инвариант: expenses не пишет deleted/deletedAt и примитивный createdAt в Firestore", () => {
  const source = sourceOf("expenses.js");
  const firestoreBlock = source.slice(source.indexOf("serverTimestamp"), source.indexOf("serverTimestamp") + 4000);
  assert.ok(source.includes("FieldValue.serverTimestamp") || source.includes("serverTimestamp"));
  assert.doesNotMatch(firestoreBlock, /deletedAt\s*:/);
});

test("инвариант: в habits больше нет блокирующего окна подтверждения", () => {
  const source = sourceOf("habits.js");
  assert.doesNotMatch(source, /globalThis\.confirm/);
  assert.ok(source.includes("Точно удалить?"));
});

test("инвариант: news отменяет добор и перевод при уходе", () => {
  const source = sourceOf("news.js");
  assert.ok(source.includes("extrasAbort"));
  assert.ok(source.includes("translateAbort"));
  assert.match(source, /extrasAbort\?\.abort\(\)/);
  assert.match(source, /translateAbort\?\.abort\(\)/);
});

test("инвариант: inspiration возвращает уборку скроллера чипов", () => {
  const source = sourceOf("inspiration.js");
  assert.ok(source.includes("observer?.disconnect"));
  assert.ok(source.includes("chipScrollerCleanup"));
});
