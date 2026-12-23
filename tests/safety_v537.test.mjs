import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

function stripImports(source) {
  return source.replace(/^import[\s\S]*?from\s+["'][^"']+["'];\s*/gm, "");
}

async function loadPure(path) {
  const source = stripImports(read("public/" + path));
  return import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
}

function memoryStorage() {
  const map = new Map();
  return {
    getItem: key => map.has(String(key)) ? map.get(String(key)) : null,
    setItem: (key, value) => { map.set(String(key), String(value)); },
    removeItem: key => { map.delete(String(key)); },
    clear: () => { map.clear(); },
    get length() { return map.size; },
    key: index => [...map.keys()][index] ?? null
  };
}

globalThis.localStorage = memoryStorage();
const storage = await loadPure("js/storage.js");
const time = await loadPure("js/time.js");

beforeEach(() => localStorage.clear());

const NOW = Date.now();
const DAY = 86400000;

test("Trash supports all four kinds, filters, removal and clearing", () => {
  for (const [index, kind] of storage.TRASH_KINDS.entries()) {
    const saved = storage.addTrashItem({
      kind,
      title: `Запись ${kind}`,
      meta: "тест",
      payload: { id: `${kind}-1`, amountCents: 100 },
      now: NOW + index
    });
    assert.equal(saved.kind, kind);
  }
  assert.equal(storage.readTrashItems(NOW + 10).length, 4);
  assert.equal(storage.filterTrashItems(storage.readTrashItems(NOW + 10), "note").length, 1);
  assert.equal(storage.filterTrashItems(storage.readTrashItems(NOW + 10), "all").length, 4);

  const first = storage.readTrashItems(NOW + 10)[0];
  assert.equal(storage.removeTrashItem(first.trashId), true);
  assert.equal(storage.readTrashItems(NOW + 10).length, 3);
  assert.equal(storage.clearTrash("note"), true);
  assert.equal(storage.readTrashItems(NOW + 10).some(item => item.kind === "note"), false);
  assert.equal(storage.clearTrash(), true);
  assert.deepEqual(storage.readTrashItems(NOW + 10), []);
});

test("Trash rejects secret payloads and strips nested private fields", () => {
  assert.equal(storage.addTrashItem({
    kind: "note", title: "secret", payload: { id: "n1", secret: true }, now: NOW
  }), null);
  assert.equal(storage.addTrashItem({
    kind: "note", title: "folder", payload: { id: "n2", folder: "secret" }, now: NOW
  }), null);
  assert.equal(storage.addTrashItem({
    kind: "note", title: "cipher", payload: { id: "n3", cipher: "abc" }, now: NOW
  }), null);
  assert.equal(storage.addTrashItem({
    kind: "unknown", title: "bad", payload: { id: "x" }, now: NOW
  }), null);

  const saved = storage.addTrashItem({
    kind: "note",
    title: "Обычная",
    payload: { id: "plain", nested: { password: "p", token: "t", keep: "ok" } },
    now: NOW
  });
  assert.ok(saved);
  assert.equal(saved.payload.nested.keep, "ok");
  assert.equal("password" in saved.payload.nested, false);
  assert.equal("token" in saved.payload.nested, false);
  assert.equal(JSON.stringify(saved.payload).includes("password"), false);
});

test("Trash TTL keeps 6d23h, drops 7d and future horizons", () => {
  const items = [
    { trashId: "keep", deletedAt: NOW - (6 * DAY + 23 * 3600000) },
    { trashId: "expired", deletedAt: NOW - 7 * DAY },
    { trashId: "future", deletedAt: NOW + 2 * DAY }
  ];
  const pruned = storage.pruneTrashEntries(items, NOW);
  assert.deepEqual(pruned.map(item => item.trashId), ["keep"]);
});

test("Trash day counters run from 7 to 1", () => {
  for (let days = 7; days >= 1; days -= 1) {
    const entry = { deletedAt: NOW - (7 - days) * DAY };
    assert.equal(storage.trashDaysRemaining(entry, NOW), days);
  }
  assert.equal(storage.trashDaysRemaining({ deletedAt: NOW - 7 * DAY }, NOW), 0);
});

test("Storage protection labels cover true, false and unavailable states", () => {
  const yes = storage.formatStorageProtectionState({ persisted: true });
  const no = storage.formatStorageProtectionState({ persisted: false });
  const unknown = storage.formatStorageProtectionState({ persisted: null });
  assert.deepEqual(yes, { persisted: true, label: "Хранилище защищено от автоочистки", needsAction: false });
  assert.deepEqual(no, { persisted: false, label: "Хранилище пока не защищено браузером", needsAction: true });
  assert.deepEqual(unknown, { persisted: null, label: "Статус защиты недоступен в этом браузере", needsAction: false });
});

test("Midnight delay includes the safety buffer", () => {
  assert.equal(time.msUntilNextMidnight(new Date(2026, 0, 1, 23, 59, 50)), 12000);
  assert.equal(time.msUntilNextMidnight(new Date(2026, 0, 1, 0, 0, 0)), 86402000);
});

test("Day watcher fires once per day and cleans up listeners and timer", () => {
  let day = "2026-01-01";
  let timerId = 0;
  const scheduled = [];
  const cleared = [];
  const added = [];
  const removed = [];
  const detailEvents = [];
  const doc = {
    visibilityState: "visible",
    addEventListener: name => added.push(name),
    removeEventListener: name => removed.push(name)
  };
  const win = {
    CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    addEventListener: name => added.push(name),
    removeEventListener: name => removed.push(name),
    dispatchEvent: event => { detailEvents.push(event); return true; }
  };
  const changes = [];
  const watcher = time.createDayChangeWatcher({
    getToday: () => day,
    nowFn: () => new Date(2026, 0, 1, 12, 0, 0),
    onDayChange: detail => changes.push(detail),
    doc,
    win,
    setTimer: (fn, ms) => { scheduled.push({ fn, ms, id: ++timerId }); return timerId; },
    clearTimer: id => cleared.push(id)
  });

  watcher.start();
  assert.equal(scheduled.length, 1);
  assert.equal(watcher.checkNow(), null);
  assert.equal(changes.length, 0);

  day = "2026-01-02";
  const change = watcher.checkNow();
  assert.equal(change.prevDay, "2026-01-01");
  assert.equal(change.today, "2026-01-02");
  assert.equal(watcher.checkNow(), null);
  assert.equal(changes.length, 1);
  assert.equal(detailEvents.length, 1);

  watcher.stop();
  assert.equal(cleared.length, 1);
  assert.ok(added.includes("visibilitychange"));
  assert.ok(added.includes("focus"));
  assert.ok(added.includes("pageshow"));
  assert.ok(removed.includes("visibilitychange"));
  assert.ok(removed.includes("focus"));
  assert.ok(removed.includes("pageshow"));
});

test("Cloud forbids local trash and storage protection keys", () => {
  const cloud = read("public/js/cloud_sync.js");
  assert.match(cloud, /"hub_trash_bin_v1"\s*,\s*"hub_storage_persist_v1"/);
});

test("Expense restore stays binary-compatible and keeps Undo contracts", () => {
  const expenses = read("public/js/modules/expenses.js");
  const start = expenses.indexOf("export async function restoreExpenseFromTrash");
  const end = expenses.indexOf("/* ---------- v4.7", start);
  const restore = expenses.slice(start, end);
  assert.ok(start > 0 && end > start);
  assert.doesNotMatch(restore, /\bdeleted(?:At)?\b/);
  assert.match(restore, /addQuickExpense/);
  assert.doesNotMatch(expenses, /Promise\.race/);
  assert.match(expenses, /"data-testid":\s*"exp-undo-toast"/);
  assert.match(expenses, /"data-testid":\s*"exp-undo"/);
  const snapshot = expenses.slice(expenses.indexOf("const snapshot = {"), expenses.indexOf("addTrashItem({", expenses.indexOf("const snapshot = {")));
  assert.doesNotMatch(snapshot, /\bdeleted(?:At)?\b/);
});

test("Notes never Trash the secret folder and expose restore", () => {
  const notes = read("public/js/modules/notes.js");
  assert.match(notes, /existing\.folder === "secret"\s*\?\s*null\s*:\s*addTrashItem/);
  assert.match(notes, /restoreNoteFromTrash/);
  assert.match(notes, /payload\.folder === "secret"\s*\?\s*"main"/);
  assert.match(notes, /Заметка удалена · в корзине 7 дн\./);
});

test("Module restore helpers and day subscriptions are wired", () => {
  const habits = read("public/js/modules/habits.js");
  const planner = read("public/js/modules/planner.js");
  const roadmap = read("public/js/modules/roadmap.js");
  assert.match(habits, /restoreHabitFromTrash/);
  assert.match(planner, /restorePlannerTaskFromTrash/);
  assert.match(planner, /removeTrashItem/);
  for (const source of [habits, planner, roadmap]) {
    assert.match(source, /"hub:daychange"/);
    assert.match(source, /removeEventListener\("hub:daychange"/);
  }
  assert.match(habits, /habits-icon-search/);
  assert.match(habits, /habit-icon-cat-/);
});

test("Hub keeps modules lazy and wires settings, Trash and midnight refresh", () => {
  const hub = read("public/js/hub.js");
  assert.doesNotMatch(hub, /import\s+(?:[^;]+?\s+from\s+)?["']\.\/modules\/(?:notes|habits|expenses|planner|roadmap)\.js["']/);
  for (const moduleName of ["notes", "habits", "expenses", "planner"]) {
    assert.match(hub, new RegExp(`import\\("\\./modules/${moduleName}\\.js"\\)`));
  }
  assert.match(hub, /"hub-trash-open"/);
  assert.match(hub, /"hub-persist-btn"/);
  assert.match(hub, /"hub-trash-dialog"/);
  assert.match(hub, /Корзина · 7 дней/);
  assert.match(hub, /Корзина пуста\. Удалённые заметки, привычки, расходы и дела хранятся здесь 7 дней\./);
  assert.match(hub, /Точно очистить\?/);
  assert.match(hub, /createDayChangeWatcher/);
  assert.match(hub, /dayWatcher\.start\(\)/);
  assert.match(hub, /dayWatcher\?\.stop\(\)/);
});

test("Persistent storage request from pack download is guarded", () => {
  const packs = read("public/js/packs.js");
  assert.match(packs, /ensurePersistentStorage/);
  assert.match(packs, /void Promise\.resolve\(ensurePersistentStorage\(\)\)\.catch/);
});

test("Zero-XSS scan and CSS guards stay clean", () => {
  const jsFiles = [
    "public/js/storage.js", "public/js/time.js", "public/js/packs.js", "public/js/cloud_sync.js",
    "public/js/hub.js", "public/js/modules/notes.js", "public/js/modules/habits.js",
    "public/js/modules/expenses.js", "public/js/modules/planner.js", "public/js/modules/roadmap.js"
  ];
  for (const file of jsFiles) {
    const source = read(file);
    assert.doesNotMatch(source, /innerHTML|outerHTML|insertAdjacentHTML|eval\(|new Function|document\.write/, file);
  }

  const css = read("public/css/hub.css");
  assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length);
  assert.doesNotMatch(css, /system-ui/);
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = match[1];
    const body = match[2];
    if (!/(button|btn|tab|-tab|chip|pill)/i.test(selector)) continue;
    assert.doesNotMatch(body, /background(?:-color)?\s*:\s*var\(--accent\)\s*;/, selector.trim());
  }
  const filters = /\.hub-trash-filters\s*\{([^}]*)\}/.exec(css);
  assert.ok(filters);
  assert.match(filters[1], /flex:\s*0 0 auto/);
  assert.match(css, /\.hub-trash-chip\.is-active\s*\{[^}]*background:\s*var\(--accent-fill,\s*var\(--accent\)\)[^}]*color:\s*var\(--on-accent/);
});
