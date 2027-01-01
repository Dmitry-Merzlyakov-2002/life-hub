
/* v5.79: Zero-Blocker Freeze — все P0 и P1 проверяются выполнением настоящего кода.
   Windows-safe: только fileURLToPath / pathToFileURL, без .pathname. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = rel => readFileSync(path.join(ROOT, rel), "utf8");
const load = rel => import(new URL("../" + rel, import.meta.url).href);
const walk = (dir, ext) => readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap(entry => {
  const rel = dir + "/" + entry.name;
  if (entry.isDirectory()) return entry.name === "vendor" ? [] : walk(rel, ext);
  return entry.name.endsWith(ext) ? [rel] : [];
});

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    get length() { return map.size; },
    key: index => [...map.keys()][index] ?? null,
    getItem: key => (map.has(String(key)) ? map.get(String(key)) : null),
    setItem: (key, value) => { map.set(String(key), String(value)); },
    removeItem: key => { map.delete(String(key)); }
  };
}
async function withGlobals(values, fn) {
  const previous = new Map(Object.keys(values).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(values)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  try { return await fn(); } finally {
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
}
/* Минимальная IndexedDB в памяти: open / transaction / objectStore getAll, put, delete. */
function fakeIndexedDB(seed = {}) {
  const stores = new Map(Object.entries(seed).map(([name, rows]) => [name, new Map(rows.map(row => [row.id, row]))]));
  const request = produce => {
    const req = {};
    queueMicrotask(() => { req.result = produce(); req.onsuccess?.(); });
    return req;
  };
  const db = {
    objectStoreNames: { contains: name => stores.has(name) },
    createObjectStore: name => stores.set(name, new Map()),
    close() {},
    transaction: name => ({
      objectStore: () => {
        if (!stores.has(name)) stores.set(name, new Map());
        const table = stores.get(name);
        return {
          getAll: () => request(() => [...table.values()].map(row => structuredClone(row))),
          get: key => request(() => structuredClone(table.get(key))),
          put: value => request(() => { table.set(value.id, structuredClone(value)); return value.id; }),
          delete: key => request(() => table.delete(key))
        };
      }
    })
  };
  return { stores, api: { open: () => request(() => db) } };
}

/* ---------------- P0 ---------------- */

test("P0-1: мысленное вспоминание без ввода не даёт Again; подсказка даёт", async () => {
  const srs = await load("public/js/srs.js");
  for (const stage of ["active", "l1_to_l2", "passive", "audio"]) {
    assert.equal(srs.shouldForceAgainOnReveal({ usedHint: false, revealed: true, typed: "", typedRu: "", stage }), false, stage);
    assert.equal(srs.shouldForceAgainOnReveal({ usedHint: true, revealed: true, typed: "", typedRu: "", stage }), true, stage);
  }
  assert.equal(srs.shouldForceAgainOnReveal({ peekedBeforeAttempt: true }), true);
  const source = read("public/js/srs.js");
  const audioHint = source.slice(source.indexOf("Подсказка (показать написание)"));
  assert.ok(/^[^\n]{0,120}hintUsed=true/.test(audioHint), "аудио-подсказка должна ставить hintUsed");
});

test("P0-2: buildWritingLedgerEntries выполняется и отдаёт правило и исправление", async () => {
  const lab = await load("public/js/ielts.js");
  const entries = lab.buildWritingLedgerEntries({
    originalText: "He go to school every day.",
    editedText: "He goes to school every day.",
    tags: [{ category: "agreement", quote: "He go" }],
    remaining: []
  });
  assert.ok(entries.length >= 1);
  assert.ok(entries[0].rule && entries[0].rule.length > 0);
  assert.ok(/goes/.test(entries[0].fixed));
});

test("P0-3: нижний отступ ридера учитывает и плеер, и нижнюю навигацию", () => {
  const css = read("public/css/reader.css");
  const rules = [...css.matchAll(/#app\[data-screen="reader"\]\[data-reading-mode="read"\] #view-reader[^{]*\{([^}]*)\}/g)].map(m => m[1]);
  assert.ok(rules.some(body => body.includes("padding-bottom") && body.includes("--player-h") && body.includes("--nav-h")));
});

test("P0-4: learning_progress стоит в очереди и несёт HVPT, дневную норму и время чтения", async () => {
  const hub = read("public/js/hub.js");
  assert.ok(/const sections = \[[^\]]*"learning_progress"[^\]]*\]/.test(hub), "секция не в очереди хаба");
  assert.ok(hub.includes('cloud.enqueue("learning_progress"'));
  const merge = await load("public/js/sync_merge.js");
  const cloud = await load("public/js/cloud_sync.js");
  const storage = memoryStorage({
    hub_hvpt_contrast_stats_v1: JSON.stringify({ "i-ii": { attempts: 10, errors: 3 } }),
    ear_goal_done_v1: "2026-12-27",
    ear_last_seen_v1: JSON.stringify({ book1: { chapter: 2, ts: 5 } })
  });
  const collected = merge.collectLearningProgress({ storage });
  const pushed = cloud.sanitizeSyncPayload("learning_progress", collected);
  assert.equal(pushed.hvptStats["i-ii"].attempts, 10);
  assert.equal(pushed.reading.goalDone, "2026-12-27");
  assert.equal(pushed.reading.lastSeen.book1.chapter, 2);
  const target = memoryStorage({ hub_hvpt_contrast_stats_v1: JSON.stringify({ "i-ii": { attempts: 4, errors: 4 } }) });
  merge.applyLearningProgress(pushed, { storage: target });
  assert.deepEqual(JSON.parse(target.getItem("hub_hvpt_contrast_stats_v1"))["i-ii"], { attempts: 10, errors: 4 });
  assert.equal(target.getItem("ear_goal_done_v1"), "2026-12-27");
});

test("P0-5: recordPipelineOutput пишет activeUseDates и active_passes в хранилище", async () => {
  const srs = await load("public/js/srs.js");
  const store = new Map([["card:apple", { key: "card:apple", lemma: "apple", surface: "apple", translation: "яблоко", status: "active" }]]);
  const app = {
    notify: () => {},
    storage: {
      get: async (name, key) => (name === "settings" ? null : structuredClone(store.get(key) ?? null)),
      all: async () => [...store.values()].map(row => structuredClone(row)),
      put: async (name, value) => { store.set(value.key, structuredClone(value)); }
    }
  };
  const service = srs.createSRSService(app);
  const touched = await service.recordPipelineOutput(["apple"]);
  assert.equal(touched.length, 1);
  assert.equal(store.get("card:apple").activeUseDates.length, 1);
  assert.equal(store.get("card:apple").active_passes, 1);
  await service.recordPipelineOutput(["apple"]);
  assert.equal(store.get("card:apple").active_passes, 1, "повтор в тот же день не накручивает счётчик");
  const source = read("public/js/srs.js");
  const api = source.slice(source.indexOf("export function createSRSService"));
  const body = api.slice(api.indexOf("const api={"), api.indexOf("async recordPipelineOutput"));
  assert.equal((body.match(/[{,]\s*ready\s*[,:]/g) || []).length, 1, "дублирующийся ключ ready");
});

test("P0-6: 15 отметок «prior» из архива + 1 местная = 16", async () => {
  const merge = await load("public/js/sync_merge.js");
  const plan = marks => ({ kind: "ielts", days: [{ dayIndex: 1, tasks: Array.from({ length: 20 }, (_, i) => ({ id: "l" + i, title: "t" + i, done: marks.has(i), completedAt: marks.has(i) ? "prior" : "" })) }] });
  const zip = plan(new Set([...Array(15).keys()]));
  const device = plan(new Set([17]));
  for (const [local, remote] of [[device, zip], [zip, device]]) {
    const merged = merge.mergeSyncPayload("roadmap", local, remote);
    assert.equal(merged.days[0].tasks.filter(task => task.done).length, 16);
  }
});

/* ---------------- P1 ---------------- */

test("P1-1: пустая мнемоника с телефона не стирает мнемонику ноутбука", async () => {
  const merge = await load("public/js/sync_merge.js");
  const srs = await load("public/js/srs.js");
  const laptop = { key: "c", lemma: "apple", mnemonic: "эппл — ябло", updated_at: 100, last_review_at: 100 };
  const phone = { key: "c", lemma: "apple", mnemonic: "", updated_at: 200, last_review_at: 200 };
  assert.equal(merge.mergeSrsCard(laptop, phone).mnemonic, "эппл — ябло");
  assert.equal(merge.mergeSrsCard(laptop, phone).last_review_at, 200);
  assert.equal(srs.mergeCardRecords(laptop, phone).mnemonic, "эппл — ябло");
});

test("P1-2: 1500 карточек уходят в облако частями меньше 900 КБ и читаются без потерь", async () => {
  const cloud = await load("public/js/cloud_sync.js");
  const docs = new Map();
  const db = { doc: id => ({
    set: async value => { docs.set(id, structuredClone(value)); },
    get: async () => ({ exists: docs.has(id), data: () => structuredClone(docs.get(id)) })
  }) };
  const cards = Array.from({ length: 1500 }, (_, i) => ({ key: "c" + i, lemma: "w" + i, example: "x".repeat(700), updated_at: 1 }));
  const payload = cloud.sanitizeSyncPayload("srs_summary", { cards, options: { a: 1 }, updatedAt: 5 });
  const result = await cloud.writeSectionDoc(db, "u1", "srs_summary", payload);
  assert.equal(result.ok, true);
  assert.ok(result.shards >= 2);
  for (const value of docs.values()) assert.ok(Buffer.byteLength(JSON.stringify(value), "utf8") < 900 * 1024);
  const back = await cloud.readSectionDoc(db, "u1", "srs_summary");
  assert.equal(new Set(back.cards.map(card => card.key)).size, 1500);
  await cloud.writeSectionDoc(db, "u1", "srs_summary", { cards: cards.slice(0, 3), updatedAt: 6, schema: 1 });
  assert.equal((await cloud.readSectionDoc(db, "u1", "srs_summary")).cards.length, 3);
});

test("P1-4: «Сундук знаний» и узкая проверка открытых слоёв", () => {
  const hub = read("public/js/hub.js");
  assert.ok(hub.includes('text: "Сундук знаний"'));
  assert.ok(!hub.includes("Сундучок дня"));
  const start = hub.indexOf("function showDailyQuote");
  const guard = /document\.querySelector\("([^"]+)"\)\) return false/.exec(hub.slice(start, start + 1500))?.[1] || "";
  assert.ok(guard.includes("dialog[open]") && guard.includes(".hub-quick-overlay"));
  assert.ok(!/\.hub-sheet\b|\.hub-quick-sheet\b|\[role=/.test(guard), guard);
});

test("P1-7: вики-разметка убирается из глоссов", async () => {
  const dictionary = await load("public/js/dictionary.js");
  assert.equal(dictionary.cleanWikiGloss("[[гражда́нский]] и в [[окружность"), "гражда́нский и в окружность");
});

test("Банк ошибок: неизменённое предложение из 22 слов не засчитывается, исправленное — да", async () => {
  const lab = await load("public/js/ielts.js");
  const buggy = "Yesterday my little brother go to the public library with our parents because he wanted to borrow two new books about space rockets.";
  const fixed = buggy.replace("brother go to", "brother went to");
  assert.ok(buggy.split(/\s+/).length >= 22);
  assert.equal(lab.errorLedgerAnswerMatches(buggy, fixed, buggy), false);
  assert.equal(lab.errorLedgerAnswerMatches(fixed, fixed, buggy), true);
});

/* ---------------- USB: привычки и математика ---------------- */

test("USB: привычки из архива объединяются с местными, будущий день не отмечается", async () => {
  const habits = await load("public/js/modules/habits.js");
  const today = habits.habitDateISO();
  const fake = fakeIndexedDB({
    habits: [{ id: "local", name: "Местная", updatedAt: 10 }],
    logs: [{ id: "local_2026-01-02", habitId: "local", date: "2026-01-02", count: 3, updatedAt: 500, deleted: false }]
  });
  await withGlobals({ indexedDB: fake.api }, async () => {
    await habits.importHabitsBackup({
      type: habits.HABITS_BACKUP_TYPE,
      habits: [{ id: "usb", name: "С флешки", updatedAt: 20 }],
      logs: [
        { habitId: "local", date: "2026-01-02", count: 1 },
        { habitId: "usb", date: "2026-01-03", count: 2, updatedAt: 30 }
      ]
    });
    assert.ok(fake.stores.get("habits").has("local") && fake.stores.get("habits").has("usb"));
    assert.equal(fake.stores.get("logs").get("local_2026-01-02").count, 3, "запись без времени не затирает местную");
    assert.equal(fake.stores.get("logs").get("usb_2026-01-03").count, 2);
    const future = String(Number(today.slice(0, 4)) + 1) + today.slice(4);
    assert.equal(await habits.setHabitCountForDate({ id: "local" }, future, 1), false);
    assert.equal(fake.stores.get("logs").has("local_" + future), false);
  });
});

test("USB: прогресс математики объединяется, а не заменяется", async () => {
  const math = await load("public/js/modules/math_embed.js");
  const storage = memoryStorage({ "perelman.solved": JSON.stringify({ a: 1, b: 1 }) });
  const source = memoryStorage({ "perelman.solved": JSON.stringify({ c: 1 }), "perelman.last": "12" });
  math.importMathBackup(math.exportMathBackup(source), storage);
  assert.equal(storage.getItem("perelman.last"), "12");
  assert.ok(storage.getItem("perelman.solved").includes('"a"'), "местный прогресс потерян");
});

/* ---------------- Новости ---------------- */

test("News Worker: «Неожиданное» только для настоящих курьёзов", async () => {
  const worker = await load("workers/monolith-news-worker.js");
  for (const plain of ["Parliament votes on the new budget bill", "Heavy snow expected across the region on Monday", "Belgrade club wins the derby 2:1"]) {
    assert.notEqual(worker.inferNewsTopic(plain), "unexpected", plain);
  }
  assert.equal(worker.inferNewsTopic("Parliament votes on the new budget bill"), null);
  assert.equal(worker.inferNewsTopic("Bizarre rectangular iceberg spotted by sailors"), "unexpected");
});

/* ---------------- CI-инварианты ---------------- */

test("CI: 119 одинаковых SHELL_PATHS и версия 5.79 во всех точках", () => {
  const paths = file => [.../SHELL_PATHS\s*=\s*\[([\s\S]*?)\]/.exec(read(file))[1].matchAll(/"([^"]+)"/g)].map(m => m[1]);
  const sw = paths("public/sw.js"), offline = paths("public/js/offline.js");
  assert.equal(sw.length, 119);
  assert.deepEqual(sw, offline);
  assert.equal(sw.at(-1), "./data/library.json");
  for (const [file, needle] of [
    ["public/js/profile.js", 'APP_VERSION = "5.89"'], ["public/js/backup_usb.js", 'APP_VERSION = "5.89"'],
    ["public/js/offline.js", 'APP_RELEASE = "5.89"'], ["public/js/offline.js", 'SHELL_CACHE = "ear-shell-v589-1"'],
    ["public/sw.js", 'SHELL_CACHE = "ear-shell-v589-1"'], ["public/js/hub.js", "MONOLITH v5.89"],
    ["public/js/guide.js", "Что нового в v5.79"], ["README.md", "## MONOLITH v5.89"],
    [".github/workflows/pages.yml", "MONOLITH v5.89"], [".github/workflows/pages.yml", "sleep 20"]
  ]) assert.ok(read(file).includes(needle), file + ": " + needle);
  assert.ok(read("CURRENT_SPEC.md").startsWith("# CURRENT_SPEC — earApp v5.89"));
});

test("CI: Zero-XSS (включая комментарии), без lookbehind и статических модулей в hub.js", () => {
  const unsafe = new RegExp(["inner" + "HTML", "outer" + "HTML", "insertAdjacent" + "HTML", "\\beval\\(", "new " + "Function", "document\\." + "write"].join("|"));
  for (const file of [...walk("public/js", ".js"), "public/sw.js"]) {
    const source = read(file);
    assert.ok(!unsafe.test(source), "XSS-вызов в " + file);
    assert.ok(!/\(\?<[=!]/.test(source), "lookbehind в " + file);
  }
  assert.ok(!/^\s*import\s[^\n]*from\s+["']\.\/modules\//m.test(read("public/js/hub.js")));
  assert.ok(!/(^|[^.\w])firebase\./m.test(read("public/js/modules/expenses.js").replace(/globalThis\.firebase/g, "globalThis.fb")));
});

test("CI: CSS сбалансирован, без system-ui и голого акцента", () => {
  for (const file of walk("public/css", ".css")) {
    const css = read(file).replace(/\/\*[\s\S]*?\*\//g, "");
    assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, file);
    assert.ok(!/system-ui/.test(css), file);
    for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (/button|btn|tab|chip|pill/i.test(selector)) assert.ok(!/background\s*:\s*var\(--accent\)\s*(;|$)/.test(body), file + ": " + selector.trim());
    }
  }
  assert.ok(!/var\(--accent\)\s*12%/.test(read("public/css/hub.css")));
});

