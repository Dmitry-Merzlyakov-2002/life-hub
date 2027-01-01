







/* v5.61: разблокировка «Живой математики», быстрый ИИ-чат новостной карточки,
   точный локальный штрихкод и Numeric-mode QR, аккордеон настроек и кнопки
   просмотрщика, автосохранение заметок и напоминания в телефоне.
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
/* Правки v5.61 живут в конце файла и побеждают каскадом — берём последний блок. */
function lastBlock(css, selector) {
  const blocks = cssBlocks(css).filter(block => block.selectors.includes(selector));
  assert.ok(blocks.length > 0, `не найден блок ${selector}`);
  return blocks[blocks.length - 1].body;
}
/* Блок селектора, где встречается нужное объявление: правки разнесены по медиа-запросам. */
function blockContaining(css, selector, needle) {
  const blocks = cssBlocks(css).filter(block => block.selectors.includes(selector) && needle.test(block.body));
  assert.ok(blocks.length > 0, `не найден блок ${selector} с ${needle}`);
  return blocks[blocks.length - 1].body;
}
function shellPaths(source) {
  const block = (source.match(/const SHELL_PATHS = \[[\s\S]*?\];/) || [""])[0];
  return [...block.matchAll(/"([^"]+)"/g)].map(match => match[1]);
}
async function loadModule(path) {
  try { return await import(path); } catch { return null; }
}
function fakeTimers() {
  const jobs = new Map();
  let next = 0;
  return {
    set(fn, ms) { next += 1; jobs.set(next, { fn, ms }); return next; },
    clear(handle) { jobs.delete(handle); },
    run() { const all = [...jobs.values()]; jobs.clear(); for (const job of all) job.fn(); return all.length; },
    get size() { return jobs.size; }
  };
}

const mathSource = readSource("apps/math/js/app.js");
const newsSource = readSource("js/modules/news.js");
const aiSource = readSource("js/ai_tutor.js");
const vaultSource = readSource("js/modules/vault.js");
const notesSource = readSource("js/modules/notes.js");
const plannerSource = readSource("js/modules/planner.js");
const habitsSource = readSource("js/modules/habits.js");
const hubSource = readSource("js/hub.js");
const swSource = readText("public/sw.js");
const hubCss = readSource("css/hub.css");
const vaultCss = readSource("css/modules/vault.css");
const notesCss = readSource("css/modules/notes.css");
const plannerCss = readSource("css/modules/planner.css");
const habitsCss = readSource("css/modules/habits.css");

const vaultMod = await loadModule("../public/js/modules/vault.js");
const aiMod = await loadModule("../public/js/ai_tutor.js");
const notesMod = await loadModule("../public/js/modules/notes.js");
const hubMod = await loadModule("../public/js/hub.js");

test("v5.61 MATH: пароль складывается как число, пробелы не мешают, память страхует sessionStorage", () => {
  assert.ok(mathSource.includes("function passwordCandidates(t)"), "нет passwordCandidates");
  assert.ok(mathSource.includes("isFinite(year)"), "год профиля не проверяется на число");
  assert.ok(mathSource.includes("push(year + Number(taskBookNumber(t)))"), "нет числового сложения с номером задачи");
  assert.ok(mathSource.includes("push(year + raw)"), "нет числового сложения с t.number");
  assert.ok(mathSource.includes("var raw = Number(t && t.number);"), "t.number не приводится к числу");
  assert.ok(/replace\(\/\\s\+\/g, ['"]{2}\)/.test(mathSource), "ввод не очищается от пробелов");
  assert.ok(/replace\(\/\\D\/g, ['"]{2}\)/.test(mathSource), "ввод не очищается от нецифровых символов");
  assert.ok(/let memUnlocked = new Set\(\)|const memUnlocked = new Set\(\)|var memUnlocked = \[\]/.test(mathSource), "нет памяти разблокировки");
  assert.ok(mathSource.includes("sessionStorage"), "нет работы с sessionStorage");
  assert.ok(/function setUnlocked\(/.test(mathSource), "нет setUnlocked");
  assert.ok(mathSource.includes("lock-formula"), "нет подсказки с формулой");
  assert.ok(mathSource.includes("год рождения из профиля"), "подсказка не объясняет формулу");
  for (const pattern of [/innerHTML/, /outerHTML/, /insertAdjacentHTML/, /\beval\s*\(/, /new Function/, /document\.write/, /\(\?<[=!]/]) {
    assert.equal(pattern.test(mathSource), false, `math app.js: запрещённый паттерн ${pattern}`);
  }
});

test("v5.61 MATH: память и sessionStorage объединяются, а не подменяют друг друга", () => {
  assert.ok(/function unlockedKeys\(/.test(mathSource), "нет unlockedKeys");
  const body = mathSource.slice(mathSource.indexOf("function unlockedKeys("), mathSource.indexOf("function unlockedKeys(") + 700);
  assert.ok(/memUnlocked/.test(body), "unlockedKeys не читает память");
  assert.ok(/ssGet|ssSet|readUnlocked|sessionStorage/.test(body), "unlockedKeys не читает sessionStorage");
});

test("v5.61 NEWS CHAT: сначала обычный текст, у каждой попытки свой контроллер и таймаут 12 с", () => {
  assert.ok(newsSource.includes("const NEWS_CARD_CHAT_ATTEMPT_MS = 12000;"), "нет отдельного таймаута попытки");
  const start = newsSource.indexOf("const session = new AbortController();");
  assert.ok(start > 0, "нет сессионного контроллера");
  const block = newsSource.slice(start, start + 4600);
  assert.ok(block.indexOf("ai.callText({") > 0, "нет текстового захода");
  /* v5.90: JSON-повтор на прозаическом промпте убран по спецификации. */
  assert.equal(block.includes("ai.callJson({"), false, "вернулся JSON-повтор в прозаическом чате");
  assert.ok(block.includes("plain: true"), "нет plain: true в первом заходе");
  assert.ok(block.includes("thinkingBudget: 0"), "нет нулевого thinking-бюджета");
  assert.ok(block.includes("maxOutputTokens: 1536"), "нет потолка токенов ответа");
  assert.ok(block.includes("thinking: \"fast\""), "нет быстрой модели в резерве");
  assert.ok(block.includes("validateData: value => Boolean(normalizeNewsChatAnswer(value))"), "нет проверки непустого ответа");
  assert.ok(block.includes("throw lastErr"), "настоящая ошибка провайдера теряется");
  assert.ok(block.includes("const ctl = new AbortController();"), "нет собственного контроллера попытки");
  assert.ok(block.includes("setTimeout(() => ctl.abort(), NEWS_CARD_CHAT_ATTEMPT_MS)"), "таймаут не привязан к попытке");
  assert.ok(block.includes("session.signal.aborted"), "нет проверки отмены сессии");
  const shared25 = /setTimeout\([^)]*abort[^)]*,\s*25000\)/.test(block);
  assert.equal(shared25, false, "остался общий 25-секундный контроллер");
});

test("v5.61 NEWS CHAT: журнал завершения пишется ровно один раз", () => {
  const done = newsSource.match(/newsJobDiag\("done:/g) || [];
  assert.equal(done.length, 1, `ожидался один newsJobDiag("done:…"), найдено ${done.length}`);
  assert.ok(newsSource.includes("newsChatErrorReason(error)"), "нет честной причины ошибки");
  assert.ok(newsSource.includes("news-bubble-error"), "нет рамки ошибки");
});

test("v5.61 LOYALTY: локальный штрихкод побеждает OCR даже при другом номере Vision", { skip: aiMod ? false : "ai_tutor.js требует полного окружения" }, () => {
  const parsed = aiMod.parseLoyaltyCardJson(
    { name: "Shop", number: "778109792559912071", format: "TEXT" },
    { localBarcode: { rawValue: "77810979255991207", format: "EAN-13" } }
  );
  assert.ok(parsed, "карта не разобрана");
  assert.equal(parsed.number, "77810979255991207");
  assert.equal(parsed.format, "ean13");
  const localOnly = aiMod.parseLoyaltyCardJson(
    { name: "Shop", number: "999" },
    { localBarcode: { rawValue: "4006381333931" } }
  );
  assert.equal(localOnly.number, "4006381333931");
  const visionOnly = aiMod.parseLoyaltyCardJson({ name: "Shop", number: "1234", format: "EAN-13" });
  assert.equal(visionOnly.number, "1234");
  assert.ok(aiSource.includes("if (localValue) number = localValue;"), "нет безусловного приоритета localValue");
});

test("v5.61 QR: числовой код кодируется Numeric mode в версию 1, текст остаётся в Byte mode", { skip: vaultMod ? false : "vault.js требует полного окружения" }, () => {
  assert.ok(vaultSource.includes("0b0001"), "нет Numeric mode");
  assert.ok(vaultSource.includes("0b0100"), "нет Byte mode");
  const matrix = vaultMod.encodeQrMatrix("77810979255991207");
  assert.ok(Array.isArray(matrix), "матрица не собрана");
  assert.equal(matrix.size, 21);
  assert.equal(matrix.version, 1);
  assert.equal(matrix.length, matrix.size);
  assert.ok(matrix.every(row => Array.isArray(row) && row.length === matrix.size));
  const byteMatrix = vaultMod.encodeQrMatrix("https://example.com/loyalty");
  assert.ok(Array.isArray(byteMatrix), "URL не закодирован");
  assert.ok(byteMatrix.size >= 21);
  const alnum = vaultMod.encodeQrMatrix("HELLO123");
  assert.ok(Array.isArray(alnum), "алфанумерика не закодирована");
  assert.equal(vaultMod.encodeQrMatrix("x".repeat(500)), null);
});

test("v5.61 SETTINGS: аккордеон обрезает уголки, заголовок прозрачный", () => {
  const card = lastBlock(hubCss, ".hub-set-card.hub-set-fold");
  assert.ok(/overflow\s*:\s*hidden/.test(card), "нет overflow: hidden у аккордеона");
  const summary = lastBlock(hubCss, ".hub-set-card.hub-set-fold > summary.hub-set-fold-title");
  assert.ok(/background\s*:\s*transparent/.test(summary), "нет прозрачного фона");
  assert.ok(/border\s*:\s*0/.test(summary), "нет снятой рамки");
  assert.ok(/border-radius\s*:\s*inherit/.test(summary), "нет наследуемого радиуса");
  assert.ok(/box-shadow\s*:\s*none/.test(summary), "нет снятой тени");
});

test("v5.61 VAULT VIEWER: кнопки центрированы, подпись «Повернуть» без обрезки", () => {
  const zoom = lastBlock(vaultCss, ".vault-viewer-zoom .vault-mini");
  assert.ok(/display\s*:\s*inline-flex/.test(zoom), "нет inline-flex у иконки зума");
  assert.ok(/align-items\s*:\s*center/.test(zoom), "нет центрирования по вертикали");
  assert.ok(/justify-content\s*:\s*center/.test(zoom), "нет центрирования по горизонтали");
  assert.ok(/line-height\s*:\s*1/.test(zoom), "нет единичной высоты строки");
  const actions = lastBlock(vaultCss, ".vault-viewer-actions .vault-mini");
  assert.ok(/display\s*:\s*inline-flex/.test(actions), "нет inline-flex у кнопки действия");
  assert.ok(/padding\s*:\s*0 8px/.test(actions), "нет компактных отступов");
  const viewerStart = vaultSource.indexOf('"data-testid": "vault-viewer-rotate"');
  assert.ok(viewerStart > 0, "нет кнопки поворота в просмотрщике");
  const viewerLine = vaultSource.slice(vaultSource.lastIndexOf("const rotate", viewerStart), viewerStart + 40);
  assert.ok(viewerLine.includes('text: "Повернуть"'), "подпись поворота не сокращена");
  assert.equal(viewerLine.includes('text: "Повернуть 90°"'), false, "длинная подпись осталась в просмотрщике");
  assert.ok(viewerLine.includes('title: "Повернуть 90°"'), "полная подсказка поворота потерялась");
});

test("v5.61 NOTES: полоса «2 мин на английском» больше не монтируется в списке", () => {
  assert.ok(notesSource.includes("function buildReflectionStrip("), "хелпер удалён — экспорт должен остаться");
  assert.equal(notesSource.includes("body.append(buildReflectionStrip"), false, "полоса всё ещё монтируется");
  assert.ok(notesSource.includes("else body.append(list);"), "список не монтируется напрямую");
  assert.equal((notesSource.match(/buildReflectionStrip\(/g) || []).length, 1, "хелпер должен существовать, но не вызываться");
});

test("v5.61 NOTES AUTOSAVE: чистое хранилище обновляет заметку на месте и не плодит дублей", { skip: notesMod ? false : "notes.js требует полного окружения" }, () => {
  const draft = { id: "n1", title: "Черновик", body: "текст" };
  const first = notesMod.upsertDraftNote([], draft);
  assert.equal(first.length, 1);
  const second = notesMod.upsertDraftNote(first, { ...draft, body: "новый текст" });
  assert.equal(second.length, 1, "появился дубль заметки");
  assert.equal(second[0].body, "новый текст");
  const other = notesMod.upsertDraftNote(second, { id: "n2", title: "Вторая" });
  assert.equal(other.length, 2);
  assert.equal(other[0].id, "n2", "новая заметка должна вставать первой");
});

test("v5.61 NOTES AUTOSAVE: дебаунс склеивает ввод и сбрасывается вручную", { skip: notesMod ? false : "notes.js требует полного окружения" }, () => {
  const saved = [];
  const timers = fakeTimers();
  const autosaver = notesMod.createNoteAutosaver({ delay: 500, save: draft => saved.push(draft), timers });
  autosaver.schedule({ id: "n1", body: "a" });
  autosaver.schedule({ id: "n1", body: "ab" });
  assert.equal(timers.size, 1, "дебаунс должен держать один таймер");
  assert.equal(autosaver.hasPending(), true);
  timers.run();
  assert.equal(saved.length, 1);
  assert.equal(saved[0].body, "ab");
  autosaver.schedule({ id: "n1", body: "abc" });
  autosaver.flush();
  assert.equal(saved.length, 2, "flush обязан сохранить сразу");
  assert.equal(saved[1].body, "abc");
  autosaver.schedule({ id: "n1", body: "abcd" });
  autosaver.cancel();
  assert.equal(timers.size, 0, "cancel обязан снять таймер");
  assert.equal(saved.length, 2, "cancel не сохраняет");
  autosaver.discard();
  assert.equal(autosaver.hasPending(), false, "discard обязан очистить черновик");
});

test("v5.61 NOTES AUTOSAVE: модуль сбрасывает черновик на blur, скрытии вкладки и pagehide", () => {
  assert.ok(notesSource.includes("createNoteAutosaver"), "автосохранение не подключено");
  assert.ok(notesSource.includes("upsertDraftNote"), "черновик не обновляется на месте");
  assert.ok(notesSource.includes("visibilitychange"), "нет реакции на скрытие вкладки");
  assert.ok(notesSource.includes("pagehide"), "нет сброса на pagehide");
  assert.ok(notesSource.includes("autosaver.flush()"), "нет немедленного сброса");
  assert.ok(notesSource.includes("focusout"), "нет сброса на уходе из поля");
  assert.ok(notesSource.includes("Сохраняю…"), "нет спокойной подписи сохранения");
  assert.ok(notesSource.includes("Сохранено"), "нет подтверждения сохранения");
  const label = lastBlock(notesCss, ".notes-autosave");
  assert.ok(/font-size/.test(label), "нет стилей тихой подписи");
});

test("v5.61 PLANNER: время напоминания, бейдж и кнопка «В календарь (.ics)»", () => {
  assert.ok(plannerSource.includes("const reminderTime = /^([01]\\d|2[0-3]):[0-5]\\d$/.test(String(raw.reminderTime || \"\"))"), "нет валидации reminderTime");
  assert.ok(plannerSource.includes("reminderTime,"), "поле не сохраняется в схеме");
  assert.ok(plannerSource.includes('type: "time", name: "reminderTime"'), "нет нативного поля времени");
  assert.ok(plannerSource.includes('"data-testid": "planner-reminder-time"'), "нет тестового маркера поля");
  assert.ok(plannerSource.includes("ear:reminder-permission"), "разрешение не запрашивается по действию");
  assert.ok(plannerSource.includes("ear:task-ics"), "нет события календаря");
  assert.ok(plannerSource.includes("В календарь (.ics)"), "нет кнопки календаря");
  assert.ok(plannerSource.includes("🔔 "), "нет бейджа напоминания");
  const badge = lastBlock(plannerCss, ".planner-reminder-badge");
  assert.ok(/display\s*:\s*inline-flex/.test(badge), "бейдж не выровнен");
  const field = lastBlock(plannerCss, ".planner-reminder-field .planner-input");
  assert.ok(/min-height\s*:\s*44px/.test(field), "поле ниже 44px на мобиле");
  assert.ok(/font-size\s*:\s*16px/.test(field), "поле мельче 16px на мобиле");
  const ics = blockContaining(plannerCss, ".planner-ics-btn", /white-space/);
  assert.ok(/white-space\s*:\s*nowrap/.test(ics), "кнопка календаря переносится");
});

test("v5.61 HABITS: ежедневное напоминание не ломает схему и показывается бейджем", () => {
  assert.ok(habitsSource.includes("reminderTime: normalizePlannerTime(raw.reminderTime)"), "нет поля в схеме привычки");
  assert.ok(habitsSource.includes('"data-testid": "habit-reminder-time"'), "нет поля времени в форме");
  assert.ok(habitsSource.includes("ear:reminder-permission"), "разрешение не запрашивается по действию");
  assert.ok(habitsSource.includes('meta.push("🔔 " + habit.reminderTime)'), "нет бейджа в строке дня");
  const field = lastBlock(habitsCss, '.habits-field input[type="time"]');
  assert.ok(/min-height\s*:\s*44px/.test(field), "поле привычки ниже 44px");
});

test("v5.61 REMINDERS: просроченное срабатывает один раз, готовое и уже отправленное пропускается", { skip: hubMod ? false : "hub.js требует полного окружения" }, () => {
  const now = new Date(2026, 2, 10, 12, 0, 0).getTime();
  const tasks = [
    { id: "t1", title: "Позвонить", date: "2026-03-10", reminderTime: "11:00", done: false },
    { id: "t2", title: "Позже", date: "2026-03-10", reminderTime: "12:30", done: false },
    { id: "t3", title: "Готово", date: "2026-03-10", reminderTime: "09:00", done: true },
    { id: "t4", title: "Вчера", date: "2026-03-09", reminderTime: "11:00", done: false },
    { id: "t5", title: "Старое", date: "2026-03-10", reminderTime: "08:00", done: false }
  ];
  const habits = [{ id: "h1", name: "Вода", reminderTime: "10:00", goal: 1 }];
  assert.ok(hubSource.includes("export function collectDueReminders({"), "нет чистого хелпера");
  assert.ok(hubSource.includes("export function buildTaskIcs("), "нет построителя .ics");
  const due = hubMod.collectDueReminders({ tasks, habits, now, firedKeys: {} });
  assert.deepEqual(due.map(item => item.id), ["h1", "t1"], JSON.stringify(due.map(item => item.id)));
  assert.equal(due[0].kind, "habit");
  const fired = {};
  for (const item of due) fired[item.key] = true;
  assert.deepEqual(hubMod.collectDueReminders({ tasks, habits, now, firedKeys: fired }), []);
  const snoozed = { [due[1].key]: { snoozeUntil: now + 15 * 60 * 1000 } };
  assert.deepEqual(hubMod.collectDueReminders({ tasks: [tasks[0]], now, firedKeys: snoozed }), []);
  const awake = { [due[1].key]: { snoozeUntil: now - 1000 } };
  assert.deepEqual(hubMod.collectDueReminders({ tasks: [tasks[0]], now, firedKeys: awake }).map(item => item.id), ["t1"]);
  const logged = { h1: { "2026-03-10": 1 } };
  assert.deepEqual(hubMod.collectDueReminders({ habits, now, firedKeys: {}, logs: logged }), []);
});

test("v5.61 REMINDERS: .ics содержит календарь, событие и будильник", { skip: hubMod ? false : "hub.js требует полного окружения" }, () => {
  const ics = hubMod.buildTaskIcs({ id: "t1", title: "Позвонить; маме", date: "2026-03-10", time: "09:30", reminderTime: "09:15", note: "строка\nвторая" });
  assert.ok(ics.startsWith("BEGIN:VCALENDAR"), "нет заголовка календаря");
  for (const marker of ["VERSION:2.0", "PRODID", "BEGIN:VEVENT", "DTSTART", "SUMMARY", "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER", "END:VEVENT", "END:VCALENDAR"]) {
    assert.ok(ics.includes(marker), `нет ${marker}`);
  }
  assert.ok(ics.includes("\r\n"), "строки должны разделяться CRLF");
  assert.ok(ics.includes("Позвонить\\; маме"), "точка с запятой не экранирована");
  assert.equal(hubMod.buildTaskIcs({ title: "", date: "2026-03-10" }), "");
  assert.equal(hubMod.buildTaskIcs({ title: "Без даты" }), "");
});

test("v5.61 REMINDERS: разрешение спрашивается только по действию, доставка через service worker", () => {
  assert.ok(hubSource.includes("Notification.requestPermission"), "нет запроса разрешения");
  assert.ok(hubSource.includes("ear:reminder-permission"), "нет события запроса разрешения");
  assert.ok(hubSource.includes("showNotification"), "нет доставки через service worker");
  assert.ok(hubSource.includes('action: "done"'), "нет действия «Готово»");
  assert.ok(hubSource.includes('action: "snooze"'), "нет действия «+15 мин»");
  assert.ok(hubSource.includes("hub_reminders_fired_v1"), "нет защиты от повторов");
  assert.ok(hubSource.includes("REMINDER_CLOCK_MS = 30000"), "планировщик не 30-секундный");
  assert.ok(hubSource.includes("visibilitychange"), "нет проверки при возврате во вкладку");
});

test("v5.61 REMINDERS: service worker обрабатывает клик по уведомлению", () => {
  assert.ok(swSource.includes('self.addEventListener("notificationclick"'), "нет обработчика клика");
  assert.ok(swSource.includes('type: "REMINDER_ACTION"'), "нет сообщения в приложение");
  assert.ok(swSource.includes("self.clients.openWindow"), "нет открытия приложения");
  assert.ok(swSource.includes("event.notification?.close?.()"), "уведомление не закрывается");
  for (const pattern of [/\(\?<[=!]/, /\beval\s*\(/, /new Function/]) {
    assert.equal(pattern.test(swSource), false, `sw.js: запрещённый паттерн ${pattern}`);
  }
});

test("v5.61 SHELL: 119 одинаковых путей, library.json последним", () => {
  const swPaths = shellPaths(swSource);
  const offlinePaths = shellPaths(readSource("js/offline.js"));
  assert.equal(swPaths.length, 119, String(swPaths.length));
  assert.deepEqual(swPaths, offlinePaths, "пути оболочки разошлись");
  assert.equal(swPaths[swPaths.length - 1], "./data/library.json");
  assert.equal(new Set(swPaths).size, 119, "есть дубли путей");
});

test("v5.61 GUARDS: Zero-XSS включая комментарии, ноль lookbehind, CSS-баланс и accent", () => {
  const changed = [
    "apps/math/js/app.js", "js/modules/news.js", "js/ai_tutor.js", "js/modules/vault.js",
    "js/modules/notes.js", "js/modules/planner.js", "js/modules/habits.js", "js/hub.js",
    "js/guide.js", "js/profile.js", "js/offline.js", "js/backup_usb.js"
  ];
  for (const path of changed) {
    const source = readSource(path);
    for (const pattern of [/innerHTML/, /outerHTML/, /insertAdjacentHTML/, /\beval\s*\(/, /new Function/, /document\.write/, /\(\?<[=!]/]) {
      assert.equal(pattern.test(source), false, `${path}: запрещённый паттерн ${pattern}`);
    }
  }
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
  assert.equal(hubCss.includes("var(--accent) 12%"), false);
});

test("v5.61 VERSION: 5.61 синхронна в коде, документации, CI и руководстве", () => {
  const version = /APP_VERSION = "([^"]+)"/.exec(readSource("js/profile.js"))[1];
  assert.equal(version, "5.90");
  const release = /APP_RELEASE = "([^"]+)"/.exec(readSource("js/offline.js"))[1];
  assert.equal(release, "5.90");
  const shell = /SHELL_CACHE = "([^"]+)"/.exec(readSource("js/offline.js"))[1];
  assert.equal(shell, "ear-shell-v590-1");
  assert.equal(/SHELL_CACHE = "([^"]+)"/.exec(swSource)[1], shell);
  assert.equal(/APP_VERSION = "([^"]+)"/.exec(readSource("js/backup_usb.js"))[1], "5.90");
  const guide = readSource("js/guide.js");
  assert.ok(guide.includes("Что нового в v5.61"), "нет записи руководства");
  assert.ok(guide.includes("ear-shell-v561-1"), "руководство не знает версию оболочки");
  for (const marker of ["Что нового в v5.59", "Что нового в v5.60", "v5.9", "v5.50", "v5.55"]) {
    assert.ok(guide.includes(marker), `потерян маркер руководства ${marker}`);
  }
  const ci = readText(".github/workflows/pages.yml");
  assert.ok(ci.includes("ear-shell-v590-1"), "CI не знает версию оболочки");
  assert.ok(ci.includes('APP_VERSION = "5.90"'), "CI не проверяет версию");
  assert.ok(ci.includes("MONOLITH v5.90"), "CI не проверяет подпись версии");
  assert.ok(ci.includes("sleep 20"), "CI потерял sleep 20");
  assert.ok(readText("CURRENT_SPEC.md").startsWith("# CURRENT_SPEC — earApp v5.90"), "спека не начинается с заголовка");
  const readme = readText("README.md");
  assert.ok(readme.includes("## MONOLITH v5.61"), "README без раздела v5.61");
  assert.equal((readme.match(/```/g) || []).length % 2, 0, "в README несбалансированные code fences");
});
















