/* v5.34: контракт Quick Capture — чистые парсеры + статические инварианты сборки.
   Тест не трогает DOM и не поднимает браузер: только node:test + node:assert/strict. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  normalizeSpokenNumbers,
  parseQuickInput,
  parseLaunchAction,
  parseQuickNote,
  matchExpenseCategory,
  matchHabitQuery,
  queryFromHabitText,
  parseQuickWord,
  NOTE_FOLDERS
} from "../public/js/quick_capture.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = path => readFileSync(`${ROOT}${path}`, "utf8");
const NOW = new Date(2026, 11, 23, 10, 0, 0); // среда, 23 декабря 2026
const BASE = { now: NOW, baseCurrency: "EUR", lastMethod: "card" };
const CUSTOM_CATEGORIES = [
  { id: "c_clothes", name: "Одежда", icon: "dots" },
  { id: "c_hh", name: "Бытовые принадлежности", icon: "dots" },
  { id: "c_wed", name: "Свадьба", icon: "dots" }
];

const parse = (text, extra = {}) => parseQuickInput(text, { ...BASE, ...extra });

test("normalizeSpokenNumbers: числительные, тысячи и сокращения", () => {
  assert.equal(normalizeSpokenNumbers("четыреста пятьдесят динар кофе"), "450 динар кофе");
  assert.equal(normalizeSpokenNumbers("тысяча двести рублей такси"), "1200 рублей такси");
  assert.equal(normalizeSpokenNumbers("полторы тысячи лидл"), "1500 лидл");
  assert.equal(normalizeSpokenNumbers("две тысячи пятьсот аренда"), "2500 аренда");
  assert.equal(normalizeSpokenNumbers("триста пятьдесят кофе"), "350 кофе");
  assert.equal(normalizeSpokenNumbers("двенадцать с половиной евро"), "12.5 евро");
  assert.equal(normalizeSpokenNumbers("1.5к такси"), "1500 такси");
  assert.equal(normalizeSpokenNumbers("1,5к такси"), "1500 такси");
  assert.equal(normalizeSpokenNumbers("2к ужин"), "2000 ужин");
});

test("normalizeSpokenNumbers: время и даты не портятся", () => {
  assert.equal(normalizeSpokenNumbers("в три часа"), "в три часа");
  assert.equal(normalizeSpokenNumbers("первого мая"), "первого мая");
  assert.equal(normalizeSpokenNumbers("в семь вечера"), "в 7 вечера");
});

test("расход: явная валюта, комментарий и категория", () => {
  const parsed = parse("450 rsd кофе");
  assert.equal(parsed.mode, "expense");
  assert.equal(parsed.expense.amountCents, 45000);
  assert.equal(parsed.expense.currency, "RSD");
  assert.equal(parsed.expense.catId, "food");
  assert.equal(parsed.expense.comment, "кофе");
  assert.equal(parsed.expense.hasAmount, true);
});

test("расход: десятичная сумма, наличные, местная дата", () => {
  const parsed = parse("12,50 eur лидл наличкой");
  assert.equal(parsed.mode, "expense");
  assert.equal(parsed.expense.amountCents, 1250);
  assert.equal(parsed.expense.currency, "EUR");
  assert.equal(parsed.expense.catId, "food");
  assert.equal(parsed.expense.method, "cash");
  assert.equal(parsed.expense.date, "2026-12-23");
});

test("расход: базовая валюта и последний способ оплаты", () => {
  const parsed = parse("кофе 350", { baseCurrency: "RSD", lastMethod: "cash" });
  assert.equal(parsed.mode, "expense");
  assert.equal(parsed.expense.amountCents, 35000);
  assert.equal(parsed.expense.currency, "RSD");
  assert.equal(parsed.expense.method, "cash");
  assert.equal(parsed.expense.comment, "кофе");
});

test("расход: «вчера» и медицинская категория", () => {
  const parsed = parse("вчера 2500 аптека");
  assert.equal(parsed.mode, "expense");
  assert.equal(parsed.expense.date, "2026-12-22");
  assert.equal(parsed.expense.catId, "medical");
  assert.equal(parsed.expense.amountCents, 250000);
});

test("расход: пользовательские категории важнее базовых", () => {
  const clothes = parse("3200 кроссовки zara", { categories: CUSTOM_CATEGORIES });
  assert.equal(clothes.expense.catId, "c_clothes");
  assert.equal(clothes.expense.catName, "Одежда");
  const household = parse("1800 dm порошок", { categories: CUSTOM_CATEGORIES });
  assert.equal(household.expense.catId, "c_hh");
  const wedding = parse("5000 букет свадьба", { categories: CUSTOM_CATEGORIES });
  assert.equal(wedding.expense.catId, "c_wed");
  assert.equal(matchExpenseCategory("аптека", CUSTOM_CATEGORIES), "medical");
});

test("анти-ложные срабатывания: единицы, время и даты — не расход", () => {
  const inputs = [
    "500 г творога", "2 кг", "3 шт", "2 л", "4 пачки", "10 мин", "30 минут",
    "2 часа", "5 км", "3 раза", "в 18", "в 14:30", "19:00", "25 декабря",
    "25.12", "через 3 дня", "1984 книга", "глава 5", "урок 12"
  ];
  for (const text of inputs) {
    const parsed = parse(text);
    assert.notEqual(parsed.mode, "expense", `«${text}» не должен быть расходом`);
    assert.equal(parsed.expense.hasAmount, false, `«${text}» не должен иметь сумму`);
  }
});

test("дело: покупка с единицей измерения", () => {
  const parsed = parse("500 г творога купить");
  assert.equal(parsed.mode, "task");
  assert.equal(parsed.task.tag, "Покупки");
});

test("дело: завтра, время, заголовок без служебных слов", () => {
  const parsed = parse("завтра в 14:30 позвонить врачу");
  assert.equal(parsed.mode, "task");
  assert.equal(parsed.task.date, "2026-12-24");
  assert.equal(parsed.task.time, "14:30");
  assert.equal(parsed.task.tag, "Личное");
  assert.equal(parsed.task.title, "Позвонить врачу");
});

test("дело: ближайшая пятница, тег «Работа», главное", () => {
  const parsed = parse("в пятницу созвон по проекту !");
  assert.equal(parsed.mode, "task");
  assert.equal(parsed.task.date, "2026-12-25");
  assert.equal(parsed.task.tag, "Работа");
  assert.equal(parsed.task.isMain, true);
});

test("дело: послезавтра и учёба", () => {
  const parsed = parse("послезавтра повторить ielts слова");
  assert.equal(parsed.mode, "task");
  assert.equal(parsed.task.date, "2026-12-25");
  assert.equal(parsed.task.tag, "Учёба");
});

test("заметка: фильм, папка и тег", () => {
  const parsed = parse("фильм Сталкер Тарковского #классика");
  assert.equal(parsed.mode, "note");
  assert.equal(parsed.note.folder, "movies");
  assert.ok(parsed.note.tags.includes("классика"));
});

test("заметка: книга и бредовая идея (реальные id notes.js)", () => {
  assert.equal(parse("книга Дюна Фрэнк Герберт").note.folder, "books");
  /* «ideas» — псевдоним; в notes.js реальный id — wild_ideas. */
  assert.equal(parse("идея сделать таймер фокуса").note.folder, "wild_ideas");
  const alias = parseQuickNote("идея таймер", { rawText: "идея таймер" });
  assert.equal(alias.folder, "wild_ideas");
  assert.equal(parse("заметка про выходные").note.folder, "main");
});

test("заметки никогда не попадают в секретную папку", () => {
  assert.ok(!NOTE_FOLDERS.includes("secret"));
  const inputs = ["секрет пароль", "заметка секрет", "мысль secret", "фильм секрет"];
  for (const text of inputs) assert.notEqual(parse(text).note.folder, "secret");
});

test("parseLaunchAction: быстрые режимы и модули", () => {
  assert.deepEqual(parseLaunchAction("?quick=expense"), { type: "quick", mode: "expense" });
  assert.deepEqual(parseLaunchAction("?quick=task"), { type: "quick", mode: "task" });
  assert.deepEqual(parseLaunchAction("?quick=note"), { type: "quick", mode: "note" });
  assert.deepEqual(parseLaunchAction("?module=vault&tab=cards"), { type: "module", moduleId: "vault", tab: "cards" });
  assert.deepEqual(parseLaunchAction("?module=notes"), { type: "module", moduleId: "notes", tab: "" });
});

test("parseLaunchAction: чужие и небезопасные параметры игнорируются", () => {
  assert.equal(parseLaunchAction("?expedition=1"), null);
  assert.equal(parseLaunchAction("?quick=wat"), null);
  assert.equal(parseLaunchAction("?module=../../etc/passwd"), null);
  assert.equal(parseLaunchAction("?module=unknown_module"), null);
  assert.equal(parseLaunchAction(""), null);
  assert.equal(parseLaunchAction(null), null);
});

test("SHELL_PATHS: sw.js и offline.js синхронны, 119 путей, library.json последний", () => {
  const shellOf = source => {
    const match = source.match(/(?:export const SHELL_PATHS|const SHELL_PATHS) = \[([\s\S]*?)\n\];/);
    assert.ok(match, "SHELL_PATHS не найден");
    return [...match[1].matchAll(/"([^"]+)"/g)].map(item => item[1]);
  };
  const sw = shellOf(read("/public/sw.js"));
  const offline = shellOf(read("/public/js/offline.js"));
  assert.equal(sw.length, 119);
  assert.deepEqual(sw, offline);
  assert.equal(sw[sw.length - 1], "./data/library.json");
  assert.equal(sw[sw.length - 2], "./js/quick_capture.js");
  const critical = read("/public/sw.js").match(/const CRITICAL_PATHS = \[([\s\S]*?)\n\];/);
  assert.ok(critical, "CRITICAL_PATHS не найден");
  assert.ok(critical[1].includes('"./js/quick_capture.js"'));
});

test("манифесты: 7 файлов, 4 ярлыка, «Вылазка · 60 сек» на месте", () => {
  const files = readdirSync(`${ROOT}public`).filter(name => /^manifest.*\.webmanifest$/.test(name));
  assert.equal(files.length, 7);
  for (const name of files) {
    const data = JSON.parse(read(`/public/${name}`));
    const shortcuts = Array.isArray(data.shortcuts) ? data.shortcuts : [];
    const urls = shortcuts.map(item => item.url);
    for (const url of ["./?quick=expense", "./?quick=task", "./?module=vault&tab=cards", "./?expedition=1"]) {
      assert.ok(urls.includes(url), `${name}: нет ярлыка ${url}`);
    }
    assert.ok(shortcuts.some(item => item.url === "./?expedition=1" && String(item.name).includes("Вылазка")));
    assert.ok(shortcuts.some(item => item.url === "./?quick=expense" && item.name === "Новый расход" && item.short_name === "Расход"));
    assert.ok(shortcuts.some(item => item.url === "./?quick=task" && item.name === "Новое дело" && item.short_name === "Дело"));
    assert.ok(shortcuts.some(item => item.url === "./?module=vault&tab=cards" && item.name === "Скидочные карты" && item.short_name === "Карты"));
  }
});

test("Zero-XSS: ни одного опасного API в изменённых и новых JS", () => {
  const files = [
    "/public/js/quick_capture.js",
    "/public/js/hub.js",
    "/public/js/ui_icons.js",
    "/public/js/modules/expenses.js",
    "/public/js/modules/planner.js",
    "/public/js/modules/notes.js",
    "/public/js/modules/vault.js"
  ];
  const forbidden = /\b(?:innerHTML|outerHTML|insertAdjacentHTML)\b|\beval\s*\(|new\s+Function|document\.write/;
  for (const file of files) assert.ok(!forbidden.test(read(file)), `${file}: найден небезопасный API`);
});

test("CSS: сбалансированные скобки, без голого accent у чипов и без system-ui", () => {
  const css = read("/public/css/hub.css");
  assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length);
  assert.ok(!css.includes("system-ui"));
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = match[1].trim();
    const body = match[2];
    if (!/button|btn|tab|-tab|chip|pill/i.test(selector)) continue;
    assert.ok(!/background(?:-color)?\s*:\s*var\(--accent\)\s*;/i.test(body), `голый accent: ${selector.slice(0, 60)}`);
  }
  assert.ok(css.includes(".hub-quick-wrap"));
  assert.ok(css.includes("flex: 0 0 auto"));
  assert.ok(css.includes("min-height: 42px"));
});

test("модули экспортируют быстрые помощники и не пишут delete-поля в расход", () => {
  const expenses = read("/public/js/modules/expenses.js");
  const start = expenses.indexOf("export async function addQuickExpense");
  assert.ok(start > 0);
  const slice = expenses.slice(start, expenses.indexOf("\n}\n", start));
  assert.ok(!/deletedAt|\bdeleted\b/.test(slice), "addQuickExpense не должен писать deleted/deletedAt");
  assert.ok(slice.includes("clientTxId"));
  assert.ok(slice.includes("amountCents"));
  assert.ok(slice.includes("hub_expenses_queue_v1") || slice.includes('"queue"'));
  assert.ok(expenses.includes('"hub_quick_last_method_v1"'));
  assert.ok(read("/public/js/modules/planner.js").includes("export async function addQuickPlannerTask"));
  assert.ok(read("/public/js/modules/notes.js").includes("export async function addQuickNote"));
  assert.ok(read("/public/js/modules/vault.js").includes("__hubVaultTab"));
});

test("ui_icons: монохромная mic-иконка только через createElementNS", () => {
  const icons = read("/public/js/ui_icons.js");
  assert.match(icons, /\n\s*mic:\s*\[/);
  assert.ok(icons.includes("createElementNS"));
  assert.ok(!icons.includes("innerHTML"));
  assert.ok(icons.includes("UI_DEFAULT_STROKE"));
});

/* ---------- v5.46: английский ввод, привычки и слова ---------- */

test("v5.46: английский расход — валюта, метод и категория", () => {
  const eur = parse("15 eur coffee");
  assert.equal(eur.mode, "expense");
  assert.equal(eur.expense.amountCents, 1500);
  assert.equal(eur.expense.currency, "EUR");
  assert.equal(eur.expense.catId, "food");

  const cash = parse("$12.50 lunch cash");
  assert.equal(cash.expense.amountCents, 1250);
  assert.equal(cash.expense.currency, "USD");
  assert.equal(cash.expense.method, "cash");

  const taxi = parse("450 rsd taxi yesterday");
  assert.equal(taxi.expense.catId, "local_transport");
  assert.equal(taxi.expense.date, "2026-12-22");

  const glued = parse("20€ groceries");
  assert.equal(glued.expense.amountCents, 2000);
  assert.equal(glued.expense.currency, "EUR");
  assert.equal(glued.expense.catId, "food");
});

test("v5.46: английское время не превращается в расход", () => {
  for (const text of ["tomorrow 10am dentist", "at 5 to doctor", "in 2 days tax report"]) {
    const parsed = parse(text);
    assert.notEqual(parsed.mode, "expense", `«${text}» не должен быть расходом`);
    assert.equal(parsed.mode, "task", `«${text}» должен быть делом`);
  }
});

test("v5.46: английское дело — дата, время и тег", () => {
  const parsed = parse("tomorrow 10am dentist");
  assert.equal(parsed.task.date, "2026-12-24");
  assert.equal(parsed.task.time, "10:00");
  assert.equal(parse("next monday call #work").task.tag, "Работа");
  assert.equal(parse("buy milk").task.tag, "Покупки");
});

test("v5.46: английские заметки, привычки и слова", () => {
  assert.equal(parse("movie: Dune").note.folder, "movies");
  assert.equal(parse("book: Dune").note.folder, "books");
  assert.notEqual(parse("note: hello").note.folder, "secret");
  assert.equal(parse("отметь воду").mode, "habit");
  assert.equal(parse("слово mitigate").mode, "word");
  assert.equal(parseQuickWord("word mitigate").query, "mitigate");
  assert.equal(queryFromHabitText("отметь воду"), "воду");
  const habits = [{ id: "h1", name: "Вода", count: 0, goal: 2 }];
  assert.equal(matchHabitQuery("воду", habits).id, "h1");
  assert.equal(matchHabitQuery("кофе", habits), null);
});
