/* v5.80: Core Freeze (Pass 1 of 2) — каждая правка проверяется выполнением настоящего кода.
   Windows-safe: только fileURLToPath / pathToFileURL, без .pathname. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const read = rel => readFileSync(path.join(ROOT, rel), "utf8");
const load = rel => import(pathToFileURL(path.join(ROOT, rel)).href);

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    get length() { return map.size; },
    key: index => [...map.keys()][index] ?? null,
    getItem: key => (map.has(String(key)) ? map.get(String(key)) : null),
    setItem: (key, value) => { map.set(String(key), String(value)); },
    removeItem: key => { map.delete(String(key)); },
    clear: () => map.clear()
  };
}
const json = (storage, key) => JSON.parse(storage.getItem(key) || "null");

async function withGlobals(values, fn) {
  const previous = new Map(Object.keys(values).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(values)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  try { return await fn(); }
  finally {
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
}

/* Минимальный IndexedDB в памяти — ровно те операции, которые используют Планнер и Привычки. */
function fakeIndexedDB() {
  const databases = new Map();
  const request = produce => {
    const pending = {};
    setTimeout(() => { pending.result = produce(); pending.onsuccess?.(); }, 0);
    return pending;
  };
  return {
    databases,
    open(name) {
      const pending = {};
      setTimeout(() => {
        let db = databases.get(name);
        const fresh = !db;
        if (fresh) {
          const stores = new Map();
          db = {
            stores,
            objectStoreNames: { contains: store => stores.has(store) },
            createObjectStore: (store, { keyPath }) => stores.set(store, { keyPath, rows: new Map() }),
            transaction: () => ({
              objectStore: store => {
                const table = stores.get(store);
                return {
                  getAll: () => request(() => [...table.rows.values()].map(value => structuredClone(value))),
                  get: key => request(() => structuredClone(table.rows.get(key))),
                  put: value => request(() => { table.rows.set(value[table.keyPath], structuredClone(value)); return value[table.keyPath]; }),
                  delete: key => request(() => { table.rows.delete(key); })
                };
              }
            }),
            close() {}
          };
          databases.set(name, db);
        }
        pending.result = db;
        if (fresh) pending.onupgradeneeded?.();
        pending.onsuccess?.();
      }, 0);
      return pending;
    }
  };
}

const ai = await load("public/js/ai_tutor.js");
const ielts = await load("public/js/ielts.js");
const hub = await load("public/js/hub.js");
const planner = await load("public/js/modules/planner.js");
const habits = await load("public/js/modules/habits.js");

/* ================= P1-1: обрезанный ответ ИИ ================= */

test("v5.80 P1-1: extractJsonText не выдёргивает вложенный объект из незакрытого корня", () => {
  const truncated = "{\"summary\":\"ok\",\"meta\":{\"a\":1},\"errors\":[{\"quote\":\"many people thinks\"";
  assert.throws(() => ai.extractJsonText(truncated), /JSON/);
  assert.equal(ai.isClippedJson(truncated), true);
  assert.equal(ai.isClippedJson("{\"errors\":[]}"), false);
  assert.deepEqual(JSON.parse(ai.extractJsonText("Вот ответ: {\"errors\":[],}")), { errors: [] });
});

test("v5.80 P1-1: MAX_TOKENS / length распознаются у всех провайдеров", () => {
  assert.equal(ai.isTruncatedResponse({ provider: "gemini" }, { candidates: [{ finishReason: "MAX_TOKENS" }] }), true);
  assert.equal(ai.isTruncatedResponse({ provider: "groq" }, { choices: [{ finish_reason: "length" }] }), true);
  assert.equal(ai.isTruncatedResponse({ provider: "gemini" }, { candidates: [{ finishReason: "STOP" }] }), false);
});

test("v5.80 P1-1: валидатор Writing Loop отклоняет ответ без массива errors", () => {
  assert.equal(ielts.isWritingPass1Payload({ summary: "nice" }), false);
  assert.equal(ielts.isWritingPass1Payload({ a: 1 }), false);
  assert.equal(ielts.isWritingPass1Payload(null), false);
  assert.equal(ielts.isWritingPass1Payload({ errors: [] }), true);
  assert.equal(ielts.parseWritingTags({ summary: "x" }, "text").ok, false);
  const parsed = ielts.parseWritingTags({ errors: [
    { quote: "People Thinks", category: "agreement" },
    { quote: "not in the essay", category: "word_choice" }
  ] }, "Many people thinks so.");
  assert.equal(parsed.ok, true);
  assert.equal(parsed.tags.length, 1);
  assert.equal(parsed.dropped, 1);
});

/* ================= P1-2: выравнивание предложений ================= */

const BUGGY = "In my opinion many people thinks that cities are crowded.";

test("v5.80 P1-2: вставленное впереди предложение не попадает в банк ошибок", () => {
  const entries = ielts.buildWritingLedgerEntries({
    originalText: BUGGY,
    editedText: "Some people believe that governments should invest more. In my opinion many people think that cities are crowded.",
    tags: [{ quote: "people thinks", category: "agreement" }]
  });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].fixed, "In my opinion many people think that cities are crowded");
});

test("v5.80 P1-2: если правленого предложения нет, пара не создаётся", () => {
  const editedText = "Some people believe that governments should invest more.";
  assert.equal(ielts.alignEditedSentence(BUGGY, [editedText], "people thinks"), "");
  assert.equal(ielts.buildWritingLedgerEntries({ originalText: BUGGY, editedText, tags: [{ quote: "people thinks", category: "agreement" }] }).length, 0);
});

/* ================= P1-3: действия уведомлений ================= */

test("v5.80 P1-3: completeTaskById отмечает дело в базе и зеркале", async () => {
  const storage = memoryStorage();
  const idb = fakeIndexedDB();
  await withGlobals({ localStorage: storage, indexedDB: idb }, async () => {
    await planner.writePlannerTask({ id: "t-580", title: "Позвонить", date: "2026-12-28", reminderTime: "09:00" });
    const result = await planner.completeTaskById("t-580", { now: 1700000000000 });
    assert.equal(result.ok, true);
    assert.equal((await planner.readPlannerTasks()).find(task => task.id === "t-580").done, true);
    assert.equal(json(storage, "hub_planner_mirror_v1").find(task => task.id === "t-580").done, true);
    assert.equal(idb.databases.get("hub_planner_db").stores.get("tasks").rows.get("t-580").done, true);
    assert.equal((await planner.completeTaskById("t-580")).already, true);
    assert.equal((await planner.completeTaskById("missing")).ok, false);
  });
});

async function seedHabit(idb, habit) {
  await new Promise(resolve => {
    const open = idb.open("hub_habits_db");
    open.onupgradeneeded = () => {
      open.result.createObjectStore("habits", { keyPath: "id" });
      open.result.createObjectStore("logs", { keyPath: "id" });
    };
    open.onsuccess = () => {
      open.result.transaction("habits").objectStore("habits").put(habit).onsuccess = resolve;
    };
  });
}

test("v5.80 P1-3: completeHabitTodayById пишет отметку, кэш напоминаний и облачный снимок", async () => {
  const storage = memoryStorage();
  const idb = fakeIndexedDB();
  await seedHabit(idb, { id: "h-580", name: "Вода", goal: 2, reminderTime: "09:00", schedule: { type: "daily" } });
  await withGlobals({ localStorage: storage, indexedDB: idb }, async () => {
    const today = habits.habitDateISO();
    assert.deepEqual(await habits.completeHabitTodayById("h-580"), { ok: true, count: 1, goal: 2 });
    assert.deepEqual(await habits.completeHabitTodayById("h-580"), { ok: true, count: 2, goal: 2 });
    assert.equal((await habits.completeHabitTodayById("h-580")).already, true);
    assert.equal(json(storage, "hub_habits_cache_logs").find(row => row.date === today).count, 2);
    const payload = await habits.collectHabitsCloudPayload();
    assert.equal(payload.logs["h-580_" + today].count, 2);
    assert.equal((await habits.completeHabitTodayById("nope")).ok, false);
  });
});

test("v5.80 P1-3: «Готово» из уведомления доходит до базы, повторное нажатие не удваивает", async () => {
  const storage = memoryStorage();
  const idb = fakeIndexedDB();
  await seedHabit(idb, { id: "h-done", name: "Чтение", goal: 3, schedule: { type: "daily" } });
  await withGlobals({ localStorage: storage, indexedDB: idb }, async () => {
    const now = Date.now();
    const key = hub.reminderFireKey("habit", "h-done", hub.reminderDayKey(new Date(now)), "09:00");
    const opened = [];
    let cloud = null;
    const run = () => hub.applyReminderAction({ action: "done", kind: "habit", id: "h-done", key, time: "09:00" }, {
      storage, now,
      complete: detail => hub.completeReminderTarget(detail, {
        loadHabits: async () => habits,
        enqueueHabits: payload => { cloud = payload; }
      }),
      openTarget: kind => { opened.push(kind); }
    });
    assert.equal((await run()).status, "done");
    assert.equal((await run()).status, "already-done");
    assert.equal(cloud.logs["h-done_" + habits.habitDateISO()].count, 1);
    assert.deepEqual(opened, ["habit", "habit"]);
  });
});

test("v5.80 P1-3: параметры холодного старта разбираются, чужие значения отбрасываются", () => {
  const parsed = hub.parseReminderLaunch("?module=planner&reminderAction=done&reminderKind=task&reminderId=t1&reminderKey=task%3At1%3A2026-12-28%3A09%3A00&reminderTime=09%3A00");
  assert.deepEqual(parsed, { action: "done", kind: "task", id: "t1", key: "task:t1:2026-12-28:09:00", time: "09:00" });
  assert.equal(hub.parseReminderLaunch("?module=planner&reminderAction=delete&reminderKind=task"), null);
  assert.equal(hub.parseReminderLaunch("?module=planner&reminderAction=done&reminderKind=__proto__"), null);
  assert.equal(hub.parseReminderLaunch("?module=english_studio").kind, "english");
  assert.equal(hub.parseReminderLaunch("?module=vault&tab=cards"), null);
});

/* Настоящий sw.js исполняется в песочнице: проверяется сам обработчик клика. */
async function runNotificationClick({ action, data, windows }) {
  const vm = await import("node:vm");
  const listeners = {};
  const opened = [];
  const self = {
    registration: { scope: "https://app.test/hub/" },
    addEventListener: (type, fn) => { listeners[type] = fn; },
    clients: { matchAll: async () => windows, openWindow: async url => { opened.push(url); } },
    skipWaiting() {}
  };
  vm.runInNewContext(read("public/sw.js"), { self, URL, URLSearchParams, Response, Request, Headers, fetch: async () => { throw new Error("offline"); }, caches: {}, setTimeout, clearTimeout, console });
  let pending;
  listeners.notificationclick({ action, notification: { data, close() {} }, waitUntil: promise => { pending = promise; } });
  await pending;
  return opened;
}
function fakeClient(url = "https://app.test/hub/") {
  const posted = [];
  return { url, posted, focus: async () => {}, postMessage: message => posted.push(message), navigate: async () => {} };
}

test("v5.80 P1-3: sw.js передаёт открытому приложению open/done/snooze", async () => {
  for (const [action, expected] of [["", "open"], ["done", "done"], ["snooze", "snooze"]]) {
    const client = fakeClient();
    const opened = await runNotificationClick({ action, data: { kind: "task", id: "t1", key: "k", time: "09:00" }, windows: [client] });
    assert.equal(opened.length, 0);
    assert.equal(client.posted.length, 1);
    assert.equal(client.posted[0].type, "REMINDER_ACTION");
    assert.equal(client.posted[0].action, expected);
  }
  const vault = fakeClient();
  await runNotificationClick({ action: "", data: { kind: "vault", url: "./?module=vault&tab=docs" }, windows: [vault] });
  assert.equal(vault.posted[0].kind, "vault");
});

test("v5.80 P1-3: при закрытом приложении done/snooze не теряются, а уходят в адрес", async () => {
  const nested = fakeClient("https://app.test/hub/apps/math/index.html");
  for (const action of ["done", "snooze"]) {
    const [url] = await runNotificationClick({ action, data: { kind: "habit", id: "h1", key: "habit:h1:2026-12-28:09:00", time: "09:00" }, windows: [nested] });
    const query = hub.parseReminderLaunch(url.slice(url.indexOf("?")));
    assert.deepEqual(query, { action, kind: "habit", id: "h1", key: "habit:h1:2026-12-28:09:00", time: "09:00" });
    assert.match(url, /module=habits/);
  }
  const [english] = await runNotificationClick({ action: "", data: { kind: "english", id: "morning", key: "english:morning:2026-12-28:08:00" }, windows: [] });
  assert.match(english, /module=english_studio/);
});

test("v5.80 P1-3: hub.js подписан на ear:reminder-done и читает параметры запуска", () => {
  const source = read("public/js/hub.js");
  assert.ok(source.includes('document.addEventListener("ear:reminder-done"'));
  assert.ok(source.includes("completeTaskById") && source.includes("completeHabitTodayById"));
  assert.ok(source.includes("parseReminderLaunch(typeof window"));
  assert.ok(source.includes("handleReminderRequest(reminderLaunch)"));
  assert.ok(source.includes("history.replaceState"));
});

/* ================= Задача 2: уведомления, тихий режим, английские напоминания ================= */

const MONDAY_9 = new Date(2026, 11, 28, 9, 0, 0).getTime(); // понедельник по локальному времени
const MONDAY = "2026-12-28";
const reminderStore = (extra = {}) => memoryStorage({
  hub_planner_mirror_v1: JSON.stringify([{ id: "t1", title: "Отчёт", date: MONDAY, reminderTime: "09:00" }]),
  hub_habits_cache_habits: JSON.stringify([{ id: "h1", name: "Вода", goal: 1, reminderTime: "09:00", schedule: { type: "daily" } }]),
  hub_english_reminders_v1: JSON.stringify({ morning: "09:00", evening: "", updatedAt: 1 }),
  ...extra
});
function spyRegistration() {
  const shown = [];
  return { shown, getRegistration: async () => ({ showNotification: async (title, options) => { shown.push({ title, options }); } }) };
}

test("v5.80 T2: тихий режим глушит весь проход напоминаний", async () => {
  const storage = reminderStore({ hub_quiet_mode_v1: "1" });
  const spy = spyRegistration(), toasts = [];
  const sent = await hub.runReminderScan({ storage, now: MONDAY_9, permission: "granted", getRegistration: spy.getRegistration, toast: text => toasts.push(text) });
  assert.deepEqual([sent.length, spy.shown.length, toasts.length, storage.getItem("hub_reminders_fired_v1")], [0, 0, 0, null]);
  storage.setItem("hub_quiet_mode_v1", "0");
  assert.equal((await hub.runReminderScan({ storage, now: MONDAY_9, permission: "granted", getRegistration: spy.getRegistration })).length, 3);
  assert.match(read("public/js/hub.js"), /const reminderScan = \(\) => \{\s*if \(quietModeOn\(\) \|\| reminderScanBusy\) return;/);
});

test("v5.80 T2: без разрешения — один тост на напоминание и отметка fired, без 30-секундного спама", async () => {
  const storage = reminderStore();
  const spy = spyRegistration(), toasts = [];
  const scan = now => hub.runReminderScan({ storage, now, permission: "denied", getRegistration: spy.getRegistration, toast: text => toasts.push(text) });
  await scan(MONDAY_9);
  await scan(MONDAY_9 + 30000);
  await scan(MONDAY_9 + 60000);
  assert.equal(toasts.length, 3);
  assert.equal(spy.shown.length, 0);
  assert.equal(Object.keys(json(storage, "hub_reminders_fired_v1")).length, 3);
});

test("v5.80 T2: с разрешением — только service worker; bare new Notification в hub.js нет", async () => {
  const spy = spyRegistration(), toasts = [];
  const reminder = { kind: "english", id: "morning", key: "k", title: "Утренний английский", time: "09:00" };
  assert.equal(await hub.deliverReminder(reminder, { permission: "granted", getRegistration: spy.getRegistration, toast: text => toasts.push(text) }), true);
  assert.equal(toasts.length, 0);
  assert.equal(spy.shown[0].options.data.url, "./?module=english_studio");
  assert.deepEqual(spy.shown[0].options.actions.map(item => item.action), ["open", "snooze"]);
  assert.equal(await hub.deliverReminder(reminder, { permission: "granted", getRegistration: async () => null, toast: text => toasts.push(text) }), true);
  assert.equal(toasts.length, 1);
  assert.doesNotMatch(read("public/js/hub.js"), /new Notification\s*\(/);
});

test("v5.80 T2: журнал отправленного чистится от записей старше 7 дней", () => {
  const storage = memoryStorage();
  const day = 86400000;
  hub.writeReminderFired(storage, {
    "task:old:2026-12-01:09:00": { firedAt: MONDAY_9 - 8 * day },
    "task:recent:2026-12-27:09:00": { firedAt: MONDAY_9 - day },
    "task:stale:2026-11-01:09:00": {}
  }, MONDAY_9);
  assert.deepEqual(Object.keys(json(storage, "hub_reminders_fired_v1")), ["task:recent:2026-12-27:09:00"]);
});

test("v5.80 T2: дни привычки, пауза и архив — как в модуле Привычек", () => {
  const base = { id: "h", name: "Бег", goal: 1, reminderTime: "09:00", startDate: "2026-12-01" };
  const variants = [
    { type: "daily" }, { type: "weekdays", days: [2, 4] }, { type: "weekdays", days: [1] }, { type: "every_n_days", every: 3 }
  ];
  for (const schedule of variants) {
    for (let day = 1; day <= 28; day += 1) {
      const iso = "2026-12-" + String(day).padStart(2, "0");
      assert.equal(hub.isHabitReminderDay({ ...base, schedule }, iso), habits.isHabitScheduledForDate({ ...base, schedule }, iso), schedule.type + " " + iso);
    }
  }
  const due = habit => hub.collectDueReminders({ habits: [habit], now: MONDAY_9 }).length;
  assert.equal(due({ ...base, schedule: { type: "weekdays", days: [1] } }), 1);
  assert.equal(due({ ...base, schedule: { type: "weekdays", days: [2, 4] } }), 0);
  assert.equal(due({ ...base, archived: true }), 0);
  assert.equal(due({ ...base, paused: true }), 0);
});

test("v5.80 T2: утренний и вечерний английский; вечерний молчит, если уже сделан", () => {
  const english = { morning: "08:00", evening: "21:00" };
  const at = hour => new Date(2026, 11, 28, hour, 0, 0).getTime();
  const ids = options => hub.collectDueReminders({ english, ...options }).map(item => item.id);
  assert.deepEqual(ids({ now: at(8) }), ["morning"]);
  assert.deepEqual(ids({ now: at(21) }), ["evening"]);
  assert.deepEqual(ids({ now: at(21), eveningDoneDate: MONDAY }), []);
  assert.deepEqual(ids({ now: at(21), eveningDoneDate: "2026-12-27" }), ["evening"]);
  assert.deepEqual(hub.normalizeEnglishReminders({ morning: "25:00" }).morning, "");
});

test("v5.80 T2: .ics для английского и привычек", () => {
  const english = hub.buildEnglishIcs({ morning: "08:00", evening: "21:30" }, MONDAY_9);
  assert.equal(english.match(/BEGIN:VEVENT/g).length, 2);
  assert.match(english, /DTSTART:20261228T080000/);
  assert.match(english, /RRULE:FREQ=DAILY/);
  assert.equal(hub.buildEnglishIcs({}, MONDAY_9), "");
  const habit = hub.buildHabitIcs({ id: "h", name: "Бег", reminderTime: "07:15", schedule: { type: "weekdays", days: [2, 4] } }, MONDAY_9);
  assert.match(habit, /RRULE:FREQ=WEEKLY;BYDAY=TU,TH/);
  assert.match(habit, /DTSTART:20261229T071500/);
  assert.equal(hub.buildHabitIcs({ id: "h", name: "Без времени" }, MONDAY_9), "");
});

test("v5.80 T2: тихий режим и английские напоминания идут через синхронизацию и USB", async () => {
  const sync = await load("public/js/sync_merge.js");
  const usb = await load("public/js/backup_usb.js");
  const source = memoryStorage({
    hub_quiet_mode_v1: "1", hub_quiet_mode_at_v1: "200",
    hub_english_reminders_v1: JSON.stringify({ morning: "08:00", evening: "", updatedAt: 200 })
  });
  const local = await sync.collectLocalSection("hub_prefs", { storage: source });
  assert.equal(local.quietMode.on, true);
  assert.equal(local.englishReminders.morning, "08:00");
  const merged = sync.mergeSyncPayload("hub_prefs",
    { quietMode: { on: false, updatedAt: 100 }, englishReminders: { morning: "07:00", updatedAt: 100 }, updatedAt: 999999 },
    local, 1000000);
  assert.equal(merged.quietMode.on, true);
  assert.equal(merged.englishReminders.morning, "08:00");

  const target = memoryStorage({ ear_photo_hidden_v1: JSON.stringify(["river"]) });
  usb.applyUsbExtraPrefs({ usb: { intervalDays: 14 }, quietMode: true, englishReminders: { morning: "08:00", updatedAt: 5 }, photoHidden: ["Bank"] }, target);
  assert.equal(target.getItem("hub_quiet_mode_v1"), "1");
  assert.equal(json(target, "hub_english_reminders_v1").morning, "08:00");
  assert.deepEqual(json(target, "ear_photo_hidden_v1").sort(), ["bank", "river"]);
  assert.ok([...Array(target.length).keys()].some(index => target.getItem(target.key(index)) === "14"), "интервал USB восстановлен");
});

/* ================= Задача 3: целостность данных ================= */

test("v5.80 T3: объединение прогресса математики не теряет решённые задачи", async () => {
  const math = await load("public/js/modules/math_embed.js");
  const key = math.MATH_LS_PREFIX + "progress";
  const local = { [key]: JSON.stringify({ solved: [3, 4, 5], byId: { 3: "solved", 4: "solved", 5: "solved" } }) };
  const archive = { [key]: JSON.stringify({ solved: [1, 2], byId: { 1: "solved", 2: "solved", 3: "peeked" } }) };
  const merged = JSON.parse(math.mergeMathProgress(local, archive)[key]);
  assert.deepEqual([...merged.solved].sort(), [1, 2, 3, 4, 5]);
  assert.deepEqual(merged.byId, { 1: "solved", 2: "solved", 3: "solved", 4: "solved", 5: "solved" });
  const storage = memoryStorage(local);
  math.importMathBackup({ type: math.MATH_BACKUP_TYPE, progress: archive }, storage);
  assert.deepEqual([...json(storage, key).solved].sort(), [1, 2, 3, 4, 5]);
});

test("v5.80 T3: «Нагон» не печатает 370 дн. и честно предупреждает", async () => {
  const roadmap = await load("public/js/modules/roadmap.js");
  const plenty = roadmap.computeCatchUpDays(40, "2026-12-28", "2027-06-01");
  assert.equal(plenty.days, 0);
  assert.equal(roadmap.roadmapExamWarning({ todayIso: "2026-12-28", examIso: "2027-06-01", finishIso: plenty.finishIso }), "");
  const tight = roadmap.computeCatchUpDays(100, "2026-12-28", "2027-01-01");
  assert.equal(tight.late, true);
  assert.ok(tight.days < 370 && tight.finishIso > "2027-01-01", JSON.stringify(tight));
  assert.equal(roadmap.roadmapExamWarning({ todayIso: "2026-12-28", examIso: "2027-01-01", finishIso: tight.finishIso }), roadmap.ROADMAP_EXAM_LATE_NOTE);
  const passed = roadmap.computeCatchUpDays(100, "2026-12-28", "2026-12-01");
  assert.equal(passed.examPassed, true);
  assert.ok(passed.days < 370);
  assert.equal(roadmap.roadmapExamWarning({ todayIso: "2026-12-28", examIso: "2026-12-01" }), roadmap.ROADMAP_EXAM_PASSED_NOTE);
  assert.doesNotMatch(read("public/js/modules/roadmap.js"), /\b131\b/);
});

test("v5.80 T3: QuotaExceededError не оставляет урок отмеченным", async () => {
  const roadmap = await load("public/js/modules/roadmap.js");
  const saved = { days: [{ date: MONDAY, tasks: [{ id: "a", title: "Урок", done: false }] }] };
  const storage = memoryStorage({ [roadmap.ROADMAP_LS]: JSON.stringify(saved) });
  storage.setItem = () => { throw Object.assign(new Error("full"), { name: "QuotaExceededError" }); };
  const messages = [];
  await withGlobals({ localStorage: storage }, () => {
    const toggled = structuredClone(saved);
    toggled.days[0].tasks[0].done = true;
    const result = roadmap.persistRoadmap(toggled, message => messages.push(message));
    assert.equal(result.ok, false);
    assert.equal(result.roadmap.days[0].tasks[0].done, false);
  });
  assert.deepEqual(messages, [roadmap.ROADMAP_QUOTA_MESSAGE]);
});

test("v5.80 T3: Speaking 4/3/2 сообщает, что история не сохранилась", () => {
  const storage = memoryStorage();
  storage.setItem = () => { throw new Error("QuotaExceededError"); };
  const errors = [], warn = console.warn;
  console.warn = () => {};
  try { ielts.saveSpeaking432Session({ preset: "quick" }, storage, error => errors.push(error)); }
  finally { console.warn = warn; }
  assert.equal(errors.length, 1);
  assert.match(read("public/js/ielts.js"), /app\.notify\?\.\(SPEAKING_432_SAVE_FAILED\)/);
  assert.match(ielts.SPEAKING_432_SAVE_FAILED, /не сохранилась/);
});

test("v5.80 T3: вики-разметка старых карточек очищается при показе", async () => {
  const dictionary = await load("public/js/dictionary.js");
  const srs = await load("public/js/srs.js");
  assert.equal(dictionary.cleanWikiGloss("[[гражда́нский]] долг; [[бремя|ноша]]"), "гражда́нский долг; ноша");
  assert.deepEqual(srs.splitMeanings("[[бремя]], [[груз|ноша]]").sort(), ["бремя", "ноша"]);
  assert.match(read("public/js/hub.js"), /cleanWikiGloss\(card\.translation \|\| ""\)/);
});

test("v5.80 T3: 1500 карточек делятся на порции по 50 и слова склоняются", async () => {
  const srs = await load("public/js/srs.js");
  const queue = Array.from({ length: 1500 }, (_, index) => ({ key: "c" + index }));
  const batch = srs.sessionBatch(queue);
  assert.deepEqual([batch.items.length, batch.total, batch.capped], [50, 1500, true]);
  assert.match(srs.sessionSizeLabel(1500, { responseTimes: [] }), /^50 из 1500 · ~\d+ мин$/);
  assert.deepEqual([1, 2, 5, 11, 21, 22].map(srs.newWordsRu), ["новое слово", "новых слова", "новых слов", "новых слов", "новое слово", "новых слова"]);
  assert.match(read("public/js/srs.js"), /Ещё /);
});

test("v5.80 T3: визуальный квиз и чип квоты обновляются сразу (проверка подключения)", () => {
  assert.match(read("public/js/srs.js"), /void dualVisualIndexes\(\)\.then\(/);
  assert.match(read("public/js/app.js"), /addEventListener\("ear:srschange", event => \{\s*paintBookQuotaChip\(\);/);
});

/* ================= Задача 4: словарь, промпты, произношение, воркер, гайд ================= */

const FUNNEL_TEXT = "Many people believe that the government should invest more public money in transport to reduce congestion in cities. Others argue that economic growth matters more, because every community needs jobs, education and health services. In my view, policymakers can mitigate the detrimental effects of traffic without damaging the economy. Reliable buses are indispensable for people who cannot afford a car, and they alleviate pressure on the roads. A lack of investment has serious repercussions: the cost of delay is paid by society as a whole. A government that incentivises cycling and provides affordable transport will support public health. Therefore, I believe that the government should divert funds from new roads to public transport, although economic concerns are important and the community must be consulted.";

test("v5.80 T4: Топ-5 воронки — академическая лексика, без обрывков и выдуманных основ", async () => {
  const srs = await load("public/js/srs.js");
  const freq = JSON.parse(read("public/data/freq_consensus.json"));
  const cefr = JSON.parse(read("public/data/ielts_pro/cefr_levels.json"));
  const list = srs.extractUnknownCandidatesFromText(FUNNEL_TEXT, { freqData: freq.words || freq.entries || freq, cefrMap: cefr.words || cefr.levels || cefr, knownSet: new Set() });
  const top = srs.selectTopWordsForStudy(list, { limit: 5 }).selected.map(item => item.lemma);
  for (const lemma of ["detrimental", "alleviate", "congestion", "indispensable"]) assert.ok(top.includes(lemma), lemma + " → " + top.join(", "));
  for (const lemma of ["government", "economic", "community"]) assert.ok(!top.includes(lemma), lemma + " → " + top.join(", "));
  const ranked = srs.selectTopWordsForStudy(list, { limit: list.length }).selected.map(item => item.lemma);
  assert.ok(ranked.indexOf("mitigate") < ranked.indexOf("government"), ranked.join(", "));
  const lemmas = list.map(item => item.lemma);
  assert.ok(lemmas.includes("policymaker") && lemmas.includes("incentivise"), lemmas.join(", "));
  assert.ok(!lemmas.includes("incentivis"));
  const chunks = list.flatMap(item => item.collocations);
  for (const bad of ["to economic", "of public", "in cities"]) assert.ok(!chunks.includes(bad), bad);
});

test("v5.80 T4: единая рубрика из 4 критериев во всех проверках", () => {
  const rubric = rel => read(rel).match(/const BAND8_RUBRIC = \[[\s\S]*?\]\.join\(" "\);/)[0];
  const reference = rubric("public/js/ai_tutor.js");
  for (const rel of ["public/js/ielts.js", "public/js/modules/notes.js", "public/js/modules/roadmap.js"]) assert.equal(rubric(rel), reference, rel);
  for (const name of ["Task Response", "Coherence & Cohesion", "Lexical Resource", "Grammatical Range & Accuracy", "Never state a band"]) assert.ok(reference.includes(name), name);
});

test("v5.80 T4: Part 2 с пустым критерием отклоняется, recap даёт следующий шаг", () => {
  const criteria = ielts.PART2_CRITERIA.map(item => ({ id: item.id, comment_ru: "Связки повторяются." }));
  assert.equal(ielts.parsePart2Check({ criteria }, "text").criteria.length, 4);
  assert.throws(() => ielts.parsePart2Check({ criteria: criteria.map((item, index) => (index ? item : { ...item, comment_ru: "" })) }, "text"), /критерии/);
  const review = ai.parseRecapReview(JSON.stringify({ native_version: "It is fine.", fixes: [], praise: [], upgrade: "Попробуйте «pose a threat»." }), "It is fine.");
  assert.equal(review.upgrade, "Попробуйте «pose a threat».");
  assert.equal(ai.parseRecapReview(JSON.stringify({ native_version: "Ok.", upgrade: "Это уровень 8 из 9" }), "Ok.").upgrade, undefined);
});

test("v5.80 T4: русские формулировки балла отсекаются, дубликатов моделей нет", () => {
  for (const text of ["уровень 8 из 9", "балл 7.5 из 9", "оценка 8/9", "Band 7", "7.5/9"]) {
    assert.equal(ielts.hasBandScore(text), true, text);
    assert.equal(ai.hasBandScore(text), true, text);
  }
  assert.equal(ielts.hasBandScore("Урок 8 из 90"), false);
  const ids = ai.MODEL_PRESETS.geminiMain.map(item => item.id);
  assert.equal(new Set(ids).size, ids.length, ids.join(", "));
  assert.ok(ids.includes("gemini-3-flash-preview"));
});

test("v5.80 T4: помета регистра и поля ударения/пауз в разборе произношения", async () => {
  const dictionary = await load("public/js/dictionary.js");
  assert.equal(dictionary.withRegisterCue("чело", "literary"), "чело (книжн.)");
  assert.equal(dictionary.withRegisterCue("сей", "archaic"), "сей (устар.)");
  assert.equal(dictionary.withRegisterCue("дом", ""), "дом");
  const voice = await load("public/js/modules/pronunciation.js");
  const prompt = JSON.stringify(voice.buildPronunciationPrompt("I record it", "rp"));
  for (const field of ["word_stress", "nuclear_stress_ru", "fluency_pauses_ru", "word_scores", "summary_ru"]) assert.ok(prompt.includes(field), field);
  assert.equal(prompt.includes("overall_clarity"), false, "v5.95: числовой оценки в схеме больше нет");
  const parsed = voice.parsePronunciationFeedback({ overall_clarity: 70, word_scores: [], word_stress: [{ word: "record", expected: "reCORD", heard: "REcord", tip_ru: "Ударение на второй слог." }], nuclear_stress_ru: "Ядро на it.", fluency_pauses_ru: "Пауза после I." });
  assert.equal(parsed.wordStress[0].word, "record");
  assert.equal(parsed.nuclearStress, "Ядро на it.");
  assert.equal(parsed.fluencyPauses, "Пауза после I.");
  assert.deepEqual(voice.parsePronunciationFeedback({ word_scores: [] }).wordStress, []);
});

test("v5.80 T4: «Тест (новый голос)» запоминается", async () => {
  const voice = await load("public/js/modules/pronunciation.js");
  const storage = memoryStorage();
  assert.equal(voice.readHvptPrefs(storage).heldOut, false);
  voice.writeHvptPrefs({ heldOut: true }, storage);
  assert.equal(voice.readHvptPrefs(storage).heldOut, true);
  assert.equal(voice.HVPT_PREFS_LS, "hub_hvpt_prefs_v1");
});

test("v5.80 T4: воркер новостей ищет короткие слова целиком", async () => {
  const worker = await load("workers/monolith-news-worker.js");
  assert.equal(worker.inferNewsTopic("School year to start on Monday"), null);
  assert.equal(worker.inferNewsTopic("New art exhibition opens"), "culture");
});

test("v5.80 T4: в Guide пять вкладок и «12 модулей»", async () => {
  const guide = read("public/js/guide.js");
  assert.ok(guide.includes('label: "12 модулей"'));
  assert.ok(!guide.includes('label: "13 модулей"'));
  assert.ok(guide.includes("Что нового в v5.80"));
});

/* ================= CI-ограждения ================= */

const walk = (dir, extension) => readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap(entry => {
  const rel = dir + "/" + entry.name;
  if (entry.isDirectory()) return entry.name === "vendor" || entry.name === "apps" || entry.name === "data" ? [] : walk(rel, extension);
  return entry.name.endsWith(extension) ? [rel] : [];
});
const shellPaths = rel => [...read(rel).match(/SHELL_PATHS\s*=\s*\[([\s\S]*?)\]/)[1].matchAll(/"([^"]+)"/g)].map(match => match[1]);

test("v5.80 CI: оболочка — 119 одинаковых путей, library.json последним, версии синхронны", () => {
  const sw = shellPaths("public/sw.js");
  assert.equal(sw.length, 119);
  assert.deepEqual(shellPaths("public/js/offline.js"), sw);
  assert.equal(sw.at(-1), "./data/library.json");
  for (const [rel, needle] of [
    ["public/sw.js", "ear-shell-v595-1"], ["public/js/offline.js", "ear-shell-v595-1"], ["public/js/offline.js", 'APP_RELEASE = "5.95"'],
    ["public/js/profile.js", 'APP_VERSION = "5.95"'], ["public/js/backup_usb.js", 'APP_VERSION = "5.95"'], ["public/js/hub.js", "MONOLITH v5.95"],
    ["public/js/guide.js", "v5.80"], ["README.md", "v5.80"], ["CURRENT_SPEC.md", "earApp v5.95"], [".github/workflows/pages.yml", "ear-shell-v595-1"]
  ]) assert.ok(read(rel).includes(needle), rel + " → " + needle);
});

test("v5.80 CI: без опасных DOM-вызовов, lookbehind и статического импорта модулей в hub.js", () => {
  const banned = new RegExp(["inner" + "HTML", "outer" + "HTML", "insertAdjacent" + "HTML", "\\bev" + "al\\(", "new Fun" + "ction", "document\\.wr" + "ite"].join("|"));
  for (const rel of [...walk("public/js", ".js"), "public/sw.js", "workers/monolith-news-worker.js"]) {
    const source = read(rel);
    assert.doesNotMatch(source, banned, rel);
    assert.ok(!source.includes("(?<=") && !source.includes("(?<!"), rel);
  }
  assert.doesNotMatch(read("public/js/hub.js"), /^\s*import\s[^;]*?["']\.\/modules\//m);
});

test("v5.80 CI: CSS сбалансирован, без system-ui и голого accent-фона", () => {
  for (const rel of walk("public/css", ".css")) {
    const css = read(rel).replace(/\/\*[\s\S]*?\*\//g, "");
    assert.equal(css.split("{").length, css.split("}").length, rel);
    assert.ok(!css.includes("system-ui"), rel);
  }
  assert.ok(!read("public/css/hub.css").includes("var(--accent) 12%"));
});

test("v5.80 CI: в workflow есть браузерная проверка и сохранён sleep 20", () => {
  const workflow = read(".github/workflows/pages.yml");
  assert.match(workflow, /node scripts\/smoke_browser\.mjs/);
  assert.match(workflow, /sleep 20/);
  assert.match(read("scripts/smoke_browser.mjs"), /state\.tiles !== 12/);
});
