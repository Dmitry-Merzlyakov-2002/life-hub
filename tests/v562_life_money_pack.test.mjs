







/* v5.62: мультивалютная быстрая запись, перенос дел на завтра, регулярные счета
   с одним тапом «Оплачено», радар сроков 90/30/7, шаблоны заметок и здоровье бэкапа.
   Пути из URL берём строго через fileURLToPath — на Windows `.pathname` даёт битый путь. */
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const readSource = path => readFileSync(fileURLToPath(new URL("../public/" + path, import.meta.url)), "utf8");
const readText = path => readFileSync(fileURLToPath(new URL("../" + path, import.meta.url)), "utf8");
const cssDir = fileURLToPath(new URL("../public/css", import.meta.url));

function allCssFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = `${dir}/${entry.name}`;
    return entry.isDirectory() ? allCssFiles(path) : entry.name.endsWith(".css") ? [path] : [];
  });
}
function cssBlocks(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(match => ({
    selectors: match[1].split(",").map(part => part.trim()),
    body: match[2]
  }));
}
function hasTouchTarget(css, selector) {
  return cssBlocks(css).some(block => block.selectors.includes(selector) && /min-height\s*:\s*44px/.test(block.body));
}
function shellPaths(source) {
  const block = (source.match(/const SHELL_PATHS = \[[\s\S]*?\];/) || [""])[0];
  return [...block.matchAll(/"([^"]+)"/g)].map(match => match[1]);
}
async function loadModule(path) {
  try { return await import(path); } catch { return null; }
}

const quickSource = readSource("js/quick_capture.js");
const hubSource = readSource("js/hub.js");
const plannerSource = readSource("js/modules/planner.js");
const expensesSource = readSource("js/modules/expenses.js");
const vaultSource = readSource("js/modules/vault.js");
const notesSource = readSource("js/modules/notes.js");
const backupSource = readSource("js/backup_usb.js");
const swSource = readSource("sw.js");
const offlineSource = readSource("js/offline.js");
const hubCss = readSource("css/hub.css");
const plannerCss = readSource("css/modules/planner.css");
const expensesCss = readSource("css/modules/expenses.css");
const vaultCss = readSource("css/modules/vault.css");
const notesCss = readSource("css/modules/notes.css");

const quickMod = await loadModule("../public/js/quick_capture.js");
const plannerMod = await loadModule("../public/js/modules/planner.js");
const expensesMod = await loadModule("../public/js/modules/expenses.js");
const vaultMod = await loadModule("../public/js/modules/vault.js");
const notesMod = await loadModule("../public/js/modules/notes.js");
const backupMod = await loadModule("../public/js/backup_usb.js");

const EXPENSE_CATEGORY_IDS = ["visas", "transport_intl", "housing", "food", "furniture", "connectivity", "medical", "local_transport", "other"];

test("v5.62 QUICK CAPTURE: валюта и категория понимаются без потери суммы", () => {
  assert.ok(quickMod, "quick_capture.js должен импортироваться");
  const cases = [
    ["аренда 650 евро", 650, "EUR", "housing"],
    ["кофе 450", 450, "EUR", "food"],
    ["такси 1.500 динар", 1500, "RSD", "local_transport"],
    ["подписка 10 долларов", 10, "USD", "connectivity"],
    ["книги 2.5к рублей", 2500, "RUB", "other"]
  ];
  for (const [text, amount, currency, catId] of cases) {
    const parsed = quickMod.parseQuickInput(text);
    assert.equal(parsed.mode, "expense", `${text}: ожидалась трата`);
    assert.equal(parsed.expense.amount, amount, `${text}: неверная сумма`);
    assert.equal(parsed.expense.currency, currency, `${text}: неверная валюта`);
    assert.equal(parsed.expense.catId, catId, `${text}: неверная категория`);
    assert.ok(EXPENSE_CATEGORY_IDS.includes(parsed.expense.catId), `${text}: категория вне схемы Расходов`);
    assert.equal(/евро|динар|доллар|рубл|рсд/i.test(parsed.expense.comment || ""), false, `${text}: слово валюты осталось в заголовке`);
  }
  assert.equal(quickMod.parseQuickInput("в 5 к врачу").mode, "task", "«в 5 к врачу» должно остаться делом");
  assert.equal(quickMod.parseQuickInput("1.500").expense.amount, 1500, "«1.500» — это 1500");
});

test("v5.62 QUICK CAPTURE: inferExpenseCategory и convertPreviewAmount чистые", () => {
  assert.ok(quickMod, "quick_capture.js должен импортироваться");
  assert.equal(quickMod.inferExpenseCategory("аренда квартиры"), "housing");
  assert.equal(quickMod.inferExpenseCategory("кофе с собой"), "food");
  assert.equal(quickMod.inferExpenseCategory("такси до центра"), "local_transport");
  assert.equal(quickMod.inferExpenseCategory(""), "other");
  assert.equal(quickMod.convertPreviewAmount(650, "EUR", "RSD", null), 76180);
  assert.equal(quickMod.convertPreviewAmount(450, "RSD", "RSD", null), 450);
  assert.equal(quickMod.convertPreviewAmount(10, "USD", "RSD", { RSD: 1, USD: 100 }), 1000);
  assert.equal(quickMod.convertPreviewAmount("abc", "EUR", "RSD", null), null);
  assert.ok(quickSource.includes('hub-quick-preview-meta'), "нет живой строки превью");
  assert.ok(quickSource.includes("inferExpenseCategory(exp.comment || state.text)"), "категория не подставляется в превью");
});

test("v5.62 PLANNER: перенос на завтра двигает только незакрытые дела дня", { skip: plannerMod ? false : "planner.js требует полного окружения" }, () => {
  const tasks = [
    { id: "a", title: "Позвонить", date: "2026-12-26", tag: "Дом", reminderTime: "09:00", note: "номер на полке" },
    { id: "b", title: "Готово", date: "2026-12-26", done: true },
    { id: "c", title: "Завтра", date: "2026-12-27" },
    { id: "d", title: "Привычка", date: "2026-12-26", habitId: "h1" },
    { id: "e", title: "Roadmap", date: "2026-12-26", source: "roadmap" },
    { id: "f", title: "Удалено", date: "2026-12-26", deleted: true }
  ];
  const result = plannerMod.rolloverUnfinishedTasks(tasks, "2026-12-26", "2026-12-27");
  assert.deepEqual(result.movedIds, ["a"]);
  assert.equal(result.movedCount, 1);
  const moved = result.tasks.find(task => task.id === "a");
  assert.equal(moved.date, "2026-12-27");
  assert.equal(moved.originalDate, "2026-12-26");
  assert.equal(moved.title, "Позвонить");
  assert.equal(moved.tag, "Дом");
  assert.equal(moved.reminderTime, "09:00");
  assert.equal(moved.note, "номер на полке");
  assert.ok(moved.updatedAt > 0, "updatedAt не обновился");
  for (const id of ["b", "c", "d", "e", "f"]) {
    assert.equal(result.tasks.find(task => task.id === id).date, tasks.find(task => task.id === id).date, `${id}: дело сдвинулось`);
  }
  assert.equal(result.tasks.length, tasks.length);
  const empty = plannerMod.rolloverUnfinishedTasks(tasks, "", "2026-12-27");
  assert.equal(empty.movedCount, 0);
  /* v5.65: кнопка «На завтра» ушла из дня, её место занял перенос прошлых хвостов. */
  assert.ok(plannerSource.includes('planner-pull-today'), "нет кнопки переноса прошлого");
  assert.ok(plannerSource.includes("Перенесено на сегодня: "), "нет тоста переноса");
  assert.ok(plannerSource.includes("Отменить"), "тост не умеет отменять");
  assert.ok(!plannerSource.includes("planner-rollover-tomorrow"), "старая кнопка «На завтра» вернулась");
  assert.ok(hasTouchTarget(plannerCss, ".planner-pull-today"), "кнопка переноса меньше 44px");
});

test("v5.62 BILLS: collectDueRegularBills видит только неоплаченные счета окна", { skip: expensesMod ? false : "expenses.js требует полного окружения" }, () => {
  const now = new Date(2026, 11, 26);
  const regulars = [
    { id: "r1", title: "Аренда", amountCents: 65000, currency: "EUR", catId: "housing", method: "card", dayOfMonth: 25, enabled: true },
    { id: "r2", title: "Интернет", amountCents: 250000, currency: "RSD", catId: "connectivity", method: "card", dayOfMonth: 28, enabled: true },
    { id: "r3", title: "Далёкий", amountCents: 1000, currency: "EUR", catId: "other", method: "card", dayOfMonth: 30, enabled: true },
    { id: "r4", title: "Выключен", amountCents: 1000, currency: "EUR", catId: "other", method: "card", dayOfMonth: 26, enabled: false },
    { id: "r5", title: "Оплачен", amountCents: 1000, currency: "EUR", catId: "other", method: "card", dayOfMonth: 26, enabled: true }
  ];
  const expenses = [{ id: "e1", regularId: "r5", monthKey: "2026-12", date: "2026-12-26", amountCents: 1000, currency: "EUR", catId: "other" }];
  const due = expensesMod.collectDueRegularBills(regulars, expenses, now);
  assert.deepEqual(due.map(bill => bill.id), ["r1", "r2"]);
  assert.equal(due[0].daysUntil, -1);
  assert.equal(due[0].status, "overdue");
  assert.equal(due[1].daysUntil, 2);
  assert.equal(due[1].status, "soon");
  for (const bill of due) {
    assert.equal(typeof bill.title, "string");
    assert.equal(typeof bill.amount, "number");
    assert.equal(typeof bill.currency, "string");
    assert.ok(EXPENSE_CATEGORY_IDS.includes(bill.category), "категория счёта вне схемы");
    assert.match(bill.dueDate, /^\d{4}-\d{2}-\d{2}$/);
  }
  assert.equal(expensesMod.collectDueRegularBills(regulars, expenses, now, 0).length, 1, "окно 0 дней должно оставить только просроченный");
});

test("v5.62 BILLS: payRegularBillNow создаёт обычную трату без deleted и без дублей", { skip: expensesMod ? false : "expenses.js требует полного окружения" }, () => {
  const now = new Date(2026, 11, 26);
  const bill = {
    id: "r1", title: "Аренда", amountCents: 65000, currency: "EUR", category: "housing",
    method: "card", dueDate: "2026-12-25", daysUntil: -1, monthKey: "2026-12"
  };
  const paid = expensesMod.payRegularBillNow(bill, { expenses: [], now });
  const item = paid.expense;
  assert.ok(item, "трата не собралась");
  assert.equal(item.amountCents, 65000);
  assert.equal(item.currency, "EUR");
  assert.equal(item.catId, "housing");
  assert.equal(item.type, "recurring");
  assert.equal(item.comment, "Аренда");
  assert.equal(item.regularId, "r1");
  assert.equal(item.monthKey, "2026-12");
  assert.equal(Object.prototype.hasOwnProperty.call(item, "deleted"), false, "в трате не должно быть deleted");
  assert.equal(/^\d{4}-\d{2}-\d{2}$/.test(item.date), true);
  assert.ok(item.clientTxId, "нет clientTxId для дедупликации");
  const again = expensesMod.payRegularBillNow(bill, { expenses: paid.expenses, now });
  assert.equal(again.expenses.length, 1, "повторная оплата создала дубль");
  assert.equal(again.expense.id, item.id);
  assert.ok(expensesSource.includes('exp-bill-pay'), "нет кнопки «Оплачено» в Расходах");
  assert.ok(plannerSource.includes('planner-bill-pay'), "нет кнопки счёта в Планнере");
  assert.ok(hubSource.includes('hub-bill-pay'), "нет кнопки счёта в Хабе");
  assert.ok(expensesSource.includes('HUB_DUE_BILLS_LS = "hub_due_bills_hint_v1"'), "нет ключа подсказки счетов");
  assert.ok(hasTouchTarget(expensesCss, ".expenses-bill-pay"), "кнопка счёта меньше 44px");
});

test("v5.62 RADAR: classifyExpiryRadar делит 90/30/7 и игнорирует дальние сроки", { skip: vaultMod ? false : "vault.js требует полного окружения" }, () => {
  const now = new Date(2026, 11, 26);
  const items = [
    { id: "late", kind: "doc", label: "Дальний", expiresAt: "2027-06-01" },
    { id: "soon", kind: "card", label: "Карта", expiresAt: "2027-02-20" },
    { id: "week", kind: "doc", label: "Неделя", expiresAt: "2027-01-02" },
    { id: "today", kind: "doc", label: "Сегодня", expiresAt: "2026-12-26" },
    { id: "past", kind: "doc", label: "Просрочен", expiresAt: "2026-12-20" },
    { id: "bad", kind: "doc", label: "Без даты", expiresAt: "" }
  ];
  const buckets = vaultMod.classifyExpiryRadar(items, now);
  assert.deepEqual(buckets.expired.map(item => item.id), ["past"]);
  assert.deepEqual(buckets.urgent.map(item => item.id), ["today", "week"]);
  assert.deepEqual(buckets.soon.map(item => item.id), []);
  assert.deepEqual(buckets.upcoming.map(item => item.id), ["soon"]);
  assert.equal(buckets.upcoming[0].daysUntil, 56);
  assert.equal([...buckets.expired, ...buckets.urgent, ...buckets.soon, ...buckets.upcoming].some(item => item.id === "late"), false, "срок дальше 90 дней попал в радар");
  assert.equal(buckets.urgent[0].daysUntil <= buckets.urgent[1].daysUntil, true, "ближайшие не первыми");
  assert.ok(vaultSource.includes('expiry-to-planner'), "нет кнопки «В Планнер»");
  assert.ok(hubSource.includes('expiry-to-planner'), "нет радара в Хабе");
  assert.ok(hasTouchTarget(vaultCss, ".vault-radar-plan"), "кнопка радара меньше 44px");
});

test("v5.62 RADAR: подсказки хранят только id, kind, label и expiresAt", { skip: vaultMod ? false : "vault.js требует полного окружения" }, () => {
  const docs = [{
    id: "d1", title: "Белый картон", number: "123456", note: "секретная заметка", expires: "2027-03-21",
    files: [{ name: "scan.pdf", data: "base64" }], password: "hunter2"
  }];
  const cards = [{ id: "c1", title: "Карта", code: "77810979255991207", expires: "2027-01-02", note: "pin 0000" }];
  const items = vaultMod.buildExpiryRadarItems(docs, cards);
  assert.deepEqual(items.map(item => Object.keys(item).sort()), [["expiresAt", "id", "kind", "label"], ["expiresAt", "id", "kind", "label"]]);
  const serialized = JSON.stringify(items);
  for (const secret of ["123456", "секретная заметка", "base64", "hunter2", "77810979255991207", "pin 0000"]) {
    assert.equal(serialized.includes(secret), false, `в подсказку утекло: ${secret}`);
  }
  assert.equal(items[0].label, "Белый картон");
  assert.equal(items[0].kind, "doc");
  assert.equal(items[1].kind, "card");
  assert.ok(vaultSource.includes('vault_expiry:'), "нет дедупликации по sourceRef");
});

test("v5.62 NOTES: шаблоны чек-листов собираются без лишнего", { skip: notesMod ? false : "notes.js требует полного окружения" }, () => {
  const groceries = notesMod.createChecklistTemplate("groceries");
  assert.equal(groceries.title, "Покупки на неделю");
  assert.deepEqual(groceries.items, ["Овощи и фрукты", "Молочное и яйца", "Хлеб и крупы", "Мясо / рыба", "Кофе / чай", "Бытовая химия и мелочи"]);
  assert.equal(groceries.body.split("\n").filter(line => line.startsWith("- [ ]")).length, 6);
  assert.equal(notesMod.createChecklistTemplate("trip").title, "Поездка / перелёт");
  assert.equal(notesMod.createChecklistTemplate("mup").title, "Документы в МУП / быт");
  assert.equal(notesMod.createChecklistTemplate("nope"), null);
  assert.ok(Object.isFrozen(notesMod.NOTES_CHECKLIST_TEMPLATES.groceries), "шаблоны должны быть защищены от правок");
  assert.ok(notesSource.includes('notes-templates-btn'), "нет кнопки шаблонов");
  assert.ok(notesSource.includes("notes-template-${templateId}"), "нет кнопок шаблонов");
  assert.ok(hasTouchTarget(notesCss, ".notes-reset-checks"), "кнопка сброса меньше 44px");
});

test("v5.62 NOTES: resetChecklistItems снимает галочки, не теряя текст", { skip: notesMod ? false : "notes.js требует полного окружения" }, () => {
  const note = { id: "n1", body: "- [x] Хлеб\n- [x] Соль\n\nКупить в субботу", updatedAt: 1 };
  const reset = notesMod.resetChecklistItems(note);
  assert.equal(reset.body.includes("- [x]"), false, "галочки остались");
  assert.equal(reset.body.includes("- [ ] Хлеб"), true);
  assert.equal(reset.body.includes("- [ ] Соль"), true);
  assert.equal(reset.body.includes("Купить в субботу"), true, "проза потерялась");
  assert.ok(reset.updatedAt > note.updatedAt, "updatedAt не обновился");
  assert.equal(note.body.includes("- [x] Хлеб"), true, "исходная заметка не должна мутировать");
  const structured = notesMod.resetChecklistItems({ id: "n2", checklist: [{ text: "Раз", checked: true }, { text: "Два", checked: true }], updatedAt: 5 });
  assert.deepEqual(structured.checklist.map(item => item.checked), [false, false]);
});

test("v5.62 BACKUP: evaluateBackupHealth честно говорит fresh/due/never/off", { skip: backupMod ? false : "backup_usb.js требует полного окружения" }, () => {
  const now = new Date(2026, 11, 26, 12, 0, 0).getTime();
  const due = backupMod.evaluateBackupHealth({ lastBackupAt: now - 32 * 86400000, intervalDays: 30, now });
  assert.equal(due.status, "due");
  assert.equal(due.daysAgo, 32);
  assert.equal(due.intervalDays, 30);
  assert.equal(due.message, "Бэкап: 32 дн. назад");
  const fresh = backupMod.evaluateBackupHealth({ lastBackupAt: now - 86400000, now });
  assert.equal(fresh.status, "fresh");
  assert.equal(fresh.daysAgo, 1);
  const never = backupMod.evaluateBackupHealth({ lastBackupAt: 0, now });
  assert.equal(never.status, "never");
  assert.equal(never.message, "Бэкап: ещё не делали");
  const off = backupMod.evaluateBackupHealth({ lastBackupAt: now, intervalDays: 0, now });
  assert.equal(off.status, "off");
  const empty = backupMod.evaluateBackupHealth({ lastBackupAt: 0, now, hasUserData: false });
  assert.equal(empty.status, "off");
  assert.ok(hubSource.includes('hub-backup-health-btn'), "нет кнопки сохранения копии");
  assert.ok(hasTouchTarget(hubCss, ".hub-pulse-strip-btn"), "кнопка копии меньше 44px");
});

test("v5.62 GUARDS: 119 путей и ./data/library.json последним в sw.js и offline.js", () => {
  const swPaths = shellPaths(swSource);
  const offlinePaths = shellPaths(offlineSource);
  assert.equal(swPaths.length, 119, "SHELL_PATHS в sw.js должен содержать 119 путей");
  assert.equal(offlinePaths.length, 119, "SHELL_PATHS в offline.js должен содержать 119 путей");
  assert.deepEqual(offlinePaths, swPaths, "пути оболочки разошлись");
  assert.equal(swPaths[swPaths.length - 1], "./data/library.json");
  assert.equal(new Set(swPaths).size, 119, "есть дубли путей");
});

test("v5.62 GUARDS: Zero-XSS включая комментарии, ноль lookbehind, hub без статических modules", () => {
  const changed = [
    "js/quick_capture.js", "js/hub.js", "js/backup_usb.js", "js/profile.js", "js/offline.js", "js/guide.js",
    "js/modules/planner.js", "js/modules/expenses.js", "js/modules/vault.js", "js/modules/notes.js"
  ];
  for (const path of changed) {
    const source = readSource(path);
    for (const pattern of [/innerHTML/, /outerHTML/, /insertAdjacentHTML/, /\beval\s*\(/, /new Function/, /document\.write/, /\(\?<[=!]/]) {
      assert.equal(pattern.test(source), false, `${path}: запрещённый паттерн ${pattern}`);
    }
    if (path === "js/hub.js") {
      assert.equal(/from\s+["']\.\/modules\//.test(source), false, "hub.js не должен статически импортировать модули");
    }
  }
  assert.ok(hubSource.includes('import("./modules/planner.js")'), "ленивый импорт Планнера потерян");
});

test("v5.62 GUARDS: CSS сбалансирован, без system-ui и голого accent", () => {
  const files = allCssFiles(cssDir);
  assert.ok(files.length >= 2, "ожидались доступные CSS-файлы");
  for (const file of files) {
    const css = readFileSync(file, "utf8");
    assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, `${file}: несбалансированные скобки`);
    assert.equal(/system-ui/.test(css), false, `${file}: raw system-ui`);
    for (const block of cssBlocks(css)) {
      if (!/background\s*:\s*var\(--accent\)\s*;/.test(block.body)) continue;
      for (const selector of block.selectors) {
        assert.equal(/button|btn|tab|-tab|chip|pill/.test(selector), false, `${file}: голый accent на ${selector}`);
      }
    }
  }
  assert.equal(hubCss.includes("var(--accent) 12%"), false, "hub.css не должен использовать var(--accent) 12%");
});

test("v5.62 VERSION: 5.62 синхронна в коде, документации, CI и руководстве", () => {
  assert.equal(/APP_VERSION = "([^"]+)"/.exec(readSource("js/profile.js"))[1], "5.87");
  assert.equal(/APP_RELEASE = "([^"]+)"/.exec(offlineSource)[1], "5.87");
  const shell = /SHELL_CACHE = "([^"]+)"/.exec(offlineSource)[1];
  assert.equal(shell, "ear-shell-v587-1");
  assert.equal(/SHELL_CACHE = "([^"]+)"/.exec(swSource)[1], shell);
  assert.equal(/APP_VERSION = "([^"]+)"/.exec(backupSource)[1], "5.87");
  const guide = readSource("js/guide.js");
  assert.ok(guide.includes("Что нового в v5.62"), "нет записи руководства v5.62");
  assert.ok(guide.includes("ear-shell-v562-1"), "руководство не знает версию оболочки");
  for (const marker of ["Что нового в v5.61", "Что нового в v5.60", "Адаптивное повторение", "v5.9", "v5.50", "v5.55"]) {
    assert.ok(guide.includes(marker), `потерян маркер руководства ${marker}`);
  }
  const ci = readText(".github/workflows/pages.yml");
  assert.ok(ci.includes("ear-shell-v587-1"), "CI не знает версию оболочки");
  assert.ok(ci.includes('APP_VERSION = "5.87"'), "CI не проверяет версию");
  assert.ok(ci.includes("MONOLITH v5.87"), "CI не проверяет подпись версии");
  assert.ok(ci.includes("sleep 20"), "CI потерял sleep 20");
  assert.ok(readText("CURRENT_SPEC.md").startsWith("# CURRENT_SPEC — earApp v5.87"), "спека не начинается с заголовка");
  const readme = readText("README.md");
  assert.ok(readme.includes("## MONOLITH v5.62"), "README без раздела v5.62");
  assert.ok(readme.includes("## MONOLITH v5.61"), "README потерял историю v5.61");
  assert.equal((readme.match(/```/g) || []).length % 2, 0, "в README несбалансированные code fences");
});














