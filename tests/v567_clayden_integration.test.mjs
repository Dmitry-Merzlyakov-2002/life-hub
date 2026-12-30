


/* v5.67: плитка «math» — две интерактивные книги («Живая математика» и Clayden),
   изоляция прогресса, бэкап, облачное слияние и офлайн по требованию. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import vm from "node:vm";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PUBLIC = join(ROOT, "public");
const read = path => readFileSync(join(ROOT, path), "utf8");
const readPublic = path => readFileSync(join(PUBLIC, path), "utf8");

const books = await import("../public/js/modules/math_embed.js");
const registry = await import("../public/js/backup_registry.js");
const usb = await import("../public/js/backup_usb.js");
const merge = await import("../public/js/sync_merge.js");
const cloud = await import("../public/js/cloud_sync.js");

const BASE = "https://example.test/life-hub/";
const abs = path => new URL(path, BASE).href;

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    get length() { return map.size; },
    key: index => [...map.keys()][index] ?? null,
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: key => { map.delete(key); },
    dump: () => Object.fromEntries(map)
  };
}
const json = value => JSON.stringify(value);
const parsed = (storage, key) => JSON.parse(storage.getItem(key));

function memoryCaches() {
  const stores = new Map();
  const keyOf = request => (typeof request === "string" ? request : request.url);
  const open = async name => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name);
    return {
      match: async request => store.get(keyOf(request))?.clone(),
      put: async (request, response) => { store.set(keyOf(request), response.clone()); }
    };
  };
  return {
    stores,
    open,
    has: async name => stores.has(name),
    delete: async name => stores.delete(name),
    keys: async () => [...stores.keys()]
  };
}

const MANIFEST = {
  schema: "monolith-book-v1",
  cover: "data/clayden/images/cover.webp",
  chapters: [
    { id: "01", file: "data/clayden/chapters/ch01.json" },
    { id: "02", file: "data/clayden/chapters/ch02.json" }
  ]
};
const chapterDoc = n => ({
  sections: [{ blocks: [
    { type: "figure", src: "data/clayden/images/ch0" + n + "/a.webp" },
    { type: "callout", blocks: [{ type: "figure", src: "data/clayden/images/ch0" + n + "/b.webp" }] },
    { type: "figure", src: "../../secret.webp" }
  ] }]
});

function bookFetch(log) {
  return async (url, options = {}) => {
    if (options.signal?.aborted) throw new Error("aborted");
    log.push(url);
    const path = url.slice(abs("./apps/clayden/").length);
    if (path === "data/clayden/manifest.json") return new Response(json(MANIFEST));
    const chapter = /ch0(\d)\.json$/.exec(path);
    if (chapter) return new Response(json(chapterDoc(chapter[1])));
    return new Response("x".repeat(64));
  };
}

/* ---------- реестр книг ---------- */

test("v5.67 books: реестр из двух книг и безопасный resolveInteractiveBook", () => {
  assert.deepEqual(books.INTERACTIVE_BOOKS.map(book => book.id), ["perelman", "clayden"]);
  assert.equal(books.INTERACTIVE_BOOKS[0].path, "./apps/math/index.html");
  assert.equal(books.INTERACTIVE_BOOKS[1].path, "./apps/clayden/index.html");
  assert.equal(books.CLAYDEN_APP_PATH, "./apps/clayden/index.html");
  assert.equal(books.CLAYDEN_MANIFEST_PATH, "./apps/clayden/data/clayden/manifest.json");
  assert.equal(books.CLAYDEN_SYNC_SECTION, "clayden");
  assert.equal(books.CLAYDEN_SYNC_DOC(" u1 "), "users/u1/hub_sync/clayden");
  assert.equal(books.ACTIVE_BOOK_LS, "hub_interactive_book_v1");
  assert.ok(Object.isFrozen(books.INTERACTIVE_BOOKS));

  assert.equal(books.resolveInteractiveBook("clayden").id, "clayden");
  assert.equal(books.resolveInteractiveBook(" Perelman ").id, "perelman");
  for (const bad of ["", null, undefined, "../x", "__proto__", 42, {}]) {
    assert.equal(books.resolveInteractiveBook(bad).id, "perelman");
  }

  const storage = memoryStorage();
  assert.equal(books.readActiveBook(storage), "");
  books.writeActiveBook("clayden", storage);
  assert.equal(books.readActiveBook(storage), "clayden");
  books.writeActiveBook("nope", storage);
  assert.equal(storage.getItem(books.ACTIVE_BOOK_LS), "");
});

test("v5.67 books: прежние экспорты математики на месте", () => {
  for (const name of ["MATH_APP_PATH", "MATH_TOP_HEIGHT", "MATH_THEME_STYLE_ID", "MATH_SYNC_SECTION", "MATH_SYNC_DOC",
    "probeMathOffline", "extractMathAssets", "buildMathThemeCss", "saveMathOffline", "mergeMathProgress", "mount", "unmount"]) {
    assert.ok(books[name] !== undefined, name);
  }
});

test("v5.67 picker: строка прогресса читает только свою книгу", () => {
  const storage = memoryStorage({
    "perelman.activeProfile.v1": json("p2"),
    "perelman.status.v1.p2": json({ 1: "solved", 2: "solved", 3: "solving" }),
    "clayden.last.v1": json({ chId: "05", ts: 1 }),
    "clayden.progress.v1": json({ read: { "ch01-s01": true, "ch01-s02": true }, problems: {} })
  });
  assert.equal(books.interactiveBookPreview("perelman", storage), "Решено задач: 2");
  assert.equal(books.interactiveBookPreview("clayden", storage), "Остановились: глава 5 · прочитано разделов: 2");
  assert.equal(books.interactiveBookPreview("clayden", memoryStorage({ "clayden.last.v1": "{" })), "Ещё не начато");
});

/* ---------- бэкап ---------- */

test("v5.67 backup: провайдер clayden берёт только clayden.* и не стирает новое", () => {
  assert.equal(typeof registry.getBackupProvider("clayden")?.exportFn, "function");
  assert.equal(typeof registry.getBackupProvider("math")?.exportFn, "function");
  assert.ok(usb.BACKUP_SECTIONS.includes("clayden"));

  const source = memoryStorage({
    "clayden.progress.v1": json({ read: { "ch01-s01": true }, problems: {} }),
    "clayden.bookmarks.v1": json({ sections: { "ch01-s01": { ts: 5 } }, schemes: {} }),
    "clayden.notes.v1": json({ "ch01-s01": { text: "старая", updatedAt: 10 } }),
    "clayden.last.v1": json({ chId: "01", ts: 10 }),
    "clayden.prefs.v1": json({ fontScale: 1.1 }),
    "perelman.status.v1.p1": json({ 1: "solved" }),
    "hub_theme": "x"
  });
  const backup = books.exportClaydenBackup(source);
  assert.equal(backup.type, "hub_clayden_backup");
  assert.equal(Object.keys(backup.entries).length, 5);
  assert.ok(Object.keys(backup.entries).every(key => key.startsWith("clayden.")));

  const empty = memoryStorage();
  assert.equal(books.importClaydenBackup(backup, empty).imported, 5);
  assert.deepEqual(empty.dump(), backup.entries);

  const newer = memoryStorage({
    "clayden.progress.v1": json({ read: { "ch02-s01": true }, problems: {} }),
    "clayden.notes.v1": json({ "ch01-s01": { text: "новая", updatedAt: 20 } }),
    "clayden.last.v1": json({ chId: "07", ts: 99 }),
    "perelman.status.v1.p1": json({ 2: "solved" })
  });
  books.importClaydenBackup(backup, newer);
  assert.deepEqual(Object.keys(parsed(newer, "clayden.progress.v1").read).sort(), ["ch01-s01", "ch02-s01"]);
  assert.equal(parsed(newer, "clayden.notes.v1")["ch01-s01"].text, "новая");
  assert.equal(parsed(newer, "clayden.last.v1").chId, "07");
  assert.equal(newer.getItem("perelman.status.v1.p1"), json({ 2: "solved" }));

  const hostile = memoryStorage();
  books.importClaydenBackup({ type: "hub_clayden_backup", entries: { "perelman.x": "1", hub_theme: "1" } }, hostile);
  assert.equal(hostile.length, 0);
  assert.equal(books.importClaydenBackup({ type: "other" }, hostile).skipped, true);
});

/* ---------- облако ---------- */

test("v5.67 cloud: отдельный документ hub_sync/clayden, SYNC_SECTIONS не менялся", () => {
  assert.ok(!cloud.SYNC_SECTIONS.includes("clayden"));
  assert.ok(cloud.CLOUD_SECTIONS.includes("clayden"));
  assert.equal(String(cloud.syncDocPath("u1", "clayden")), "users/u1/hub_sync/clayden");
  const clean = cloud.sanitizeSyncPayload("clayden", { progress: "{}", updatedAt: 1, apiKey: "secret" });
  assert.equal(clean.progress, "{}");
  assert.equal(clean.apiKey, undefined);
});

test("v5.67 cloud: слияние двух устройств, удаление не воскресает, perelman не тронут", async () => {
  const phone = memoryStorage({
    "clayden.bookmarks.v1": json({ sections: { "ch01-s01": { ts: 1000 }, "ch01-s02": { ts: 1100 } }, schemes: {} }),
    "clayden.notes.v1": json({ "ch01-s01": { text: "с телефона", updatedAt: 1200 } }),
    "perelman.status.v1.p1": json({ 1: "solved" })
  });
  const tablet = memoryStorage({
    "clayden.progress.v1": json({ read: { "ch02-s01": true }, problems: {} })
  });
  const first = merge.collectClaydenSection(phone, 2000);
  await merge.applyPulledSections({ clayden: first }, { storage: tablet, now: 2100 });
  assert.equal(parsed(tablet, "clayden.notes.v1")["ch01-s01"].text, "с телефона");
  assert.equal(Object.keys(parsed(tablet, "clayden.bookmarks.v1").sections).length, 2);
  assert.equal(parsed(tablet, "clayden.progress.v1").read["ch02-s01"], true);
  assert.equal(tablet.getItem("perelman.status.v1.p1"), null);

  /* на планшете сняли закладку — телефон это получает и не возвращает обратно */
  const marks = parsed(tablet, "clayden.bookmarks.v1");
  delete marks.sections["ch01-s02"];
  tablet.setItem("clayden.bookmarks.v1", json(marks));
  const second = merge.collectClaydenSection(tablet, 3000);
  await merge.applyPulledSections({ clayden: second }, { storage: phone, now: 3100 });
  assert.deepEqual(Object.keys(parsed(phone, "clayden.bookmarks.v1").sections), ["ch01-s01"]);
  assert.equal(parsed(phone, "clayden.progress.v1").read["ch02-s01"], true);
  const third = merge.collectClaydenSection(phone, 4000);
  await merge.applyPulledSections({ clayden: third }, { storage: tablet, now: 4100 });
  assert.deepEqual(Object.keys(parsed(tablet, "clayden.bookmarks.v1").sections), ["ch01-s01"]);
  assert.equal(phone.getItem("perelman.status.v1.p1"), json({ 1: "solved" }));
});

test("v5.67 cloud: пустое или очищенное хранилище не удаляет данные в облаке", async () => {
  assert.equal(merge.collectClaydenSection(memoryStorage(), 1000), null);
  const device = memoryStorage({ "clayden.notes.v1": json({ "ch01-s01": { text: "a", updatedAt: 5 } }) });
  const remote = merge.collectClaydenSection(device, 1000);
  device.removeItem("clayden.notes.v1");
  await merge.applyPulledSections({ clayden: remote }, { storage: device, now: 2000 });
  assert.equal(parsed(device, "clayden.notes.v1")["ch01-s01"].text, "a");
});

/* ---------- офлайн ---------- */

test("v5.67 offline: buildClaydenCoreUrls — оболочка, манифест, поиск и обложка", () => {
  const urls = books.buildClaydenCoreUrls(MANIFEST, BASE);
  for (const path of ["index.html", "css/app.css", "js/app.js", "manifest.webmanifest",
    "data/clayden/manifest.json", "data/clayden/search_index.json", "data/clayden/images/cover.webp"]) {
    assert.ok(urls.includes(abs("./apps/clayden/" + path)), path);
  }
  assert.equal(urls.length, 7);
  assert.equal(books.buildClaydenCoreUrls(null, BASE).length, 7);
  assert.equal(books.buildClaydenCoreUrls({ cover: "https://evil.test/x.webp" }, BASE).length, 7);
  assert.deepEqual(books.buildClaydenCoreUrls(MANIFEST, "not a url"), []);
  assert.equal(books.buildClaydenChapterUrls({ chapters: [{ file: "../x.json" }, null] }, BASE).length, 0);
  assert.equal(books.extractClaydenImagePaths(chapterDoc(1)).length, 2);
});

test("v5.67 offline: тексты, затем вся книга; повтор не качает лишнего", async () => {
  const caches = memoryCaches();
  const log = [];
  const options = { fetchFn: bookFetch(log), cachesApi: caches, base: BASE };
  assert.equal(await books.probeClaydenOffline(caches, BASE), false);

  assert.equal((await books.saveClaydenOffline({ ...options, mode: "texts" })).ok, true);
  assert.equal(await books.probeClaydenOffline(caches, BASE), true);
  assert.equal((await books.describeClaydenOffline(caches, BASE)).level, "texts");
  assert.ok(!log.some(url => url.includes("/images/ch0")));

  log.length = 0;
  const full = await books.saveClaydenOffline({ ...options, mode: "full" });
  assert.deepEqual(full, { ok: true, chapters: 2, images: 4 });
  assert.equal((await books.describeClaydenOffline(caches, BASE)).level, "full");
  assert.ok(!log.some(url => /ch0\d\.json$/.test(url)), "сохранённые главы не перекачиваются");

  assert.equal(await books.clearClaydenOffline(caches), true);
  assert.equal(await books.probeClaydenOffline(caches, BASE), false);
});

test("v5.67 offline: порции по 6, отмена и отказ сети", async () => {
  assert.equal(books.CLAYDEN_BATCH_SIZE, 6);
  const caches = memoryCaches();
  let active = 0, peak = 0;
  const inner = bookFetch([]);
  const fetchFn = async (url, options) => {
    active += 1; peak = Math.max(peak, active);
    await new Promise(resolve => setTimeout(resolve, 1));
    try { return await inner(url, options); } finally { active -= 1; }
  };
  const controller = new AbortController();
  const stopped = await books.saveClaydenOffline({
    mode: "full", fetchFn, cachesApi: caches, base: BASE, signal: controller.signal,
    onProgress: state => { if (state.phase === "texts") controller.abort(); }
  });
  assert.deepEqual(stopped, { ok: false, reason: "cancelled" });
  assert.ok(peak <= 6, "не больше 6 запросов одновременно: " + peak);

  const offline = await books.saveClaydenOffline({
    fetchFn: async () => new Response("", { status: 404 }), cachesApi: memoryCaches(), base: BASE
  });
  assert.deepEqual(offline, { ok: false, reason: "network" });
});

/* ---------- service worker ---------- */

function loadWorker(caches, fetchFn) {
  const listeners = {};
  const self = {
    registration: { scope: BASE },
    clients: { claim: async () => {} },
    addEventListener: (type, handler) => { listeners[type] = handler; }
  };
  vm.runInNewContext(readPublic("sw.js"), { self, caches, fetch: fetchFn, URL, Response, Request, Headers, AbortController, setTimeout, clearTimeout, console });
  return listeners;
}

async function dispatch(listeners, url, mode = "no-cors") {
  let answer = null;
  const background = [];
  listeners.fetch({
    request: { method: "GET", url, mode, headers: new Headers() },
    respondWith: promise => { answer = promise; },
    waitUntil: promise => { background.push(promise); }
  });
  const response = await answer;
  await Promise.all(background);
  return response;
}

test("v5.67 sw: monolith-clayden-v1 переживает обновление оболочки", async () => {
  const caches = memoryCaches();
  for (const name of ["monolith-clayden-v1", "ear-shell-v566-1", "ear-data-old"]) await caches.open(name);
  const listeners = loadWorker(caches, async () => new Response(""));
  let done = null;
  listeners.activate({ waitUntil: promise => { done = promise; } });
  await done;
  assert.deepEqual(await caches.keys(), ["monolith-clayden-v1"]);
  assert.equal(books.CLAYDEN_CACHE, "monolith-clayden-v1");
  assert.match(readPublic("sw.js"), /const CLAYDEN_CACHE = "monolith-clayden-v1";/);
});

test("v5.67 sw: cache-first с дозагрузкой, 404 не кэшируется, iframe открывается офлайн", async () => {
  const caches = memoryCaches();
  let online = true;
  let calls = 0;
  const listeners = loadWorker(caches, async url => {
    calls += 1;
    if (!online) throw new Error("offline");
    return url.endsWith("missing.webp") ? new Response("", { status: 404 }) : new Response("body " + url);
  });
  const image = abs("./apps/clayden/data/clayden/images/ch01/a.webp");
  const entry = abs("./apps/clayden/index.html");
  await dispatch(listeners, image);
  await dispatch(listeners, entry, "navigate");
  await dispatch(listeners, abs("./apps/clayden/data/clayden/images/missing.webp"));
  const store = caches.stores.get("monolith-clayden-v1");
  assert.deepEqual([...store.keys()].sort(), [image, entry].sort());

  calls = 0;
  await dispatch(listeners, image);
  assert.equal(calls, 0, "схема из кэша без обращения к сети");

  online = false;
  assert.equal(await (await dispatch(listeners, entry, "navigate")).text(), "body " + entry);
  assert.equal((await dispatch(listeners, abs("./apps/clayden/data/clayden/chapters/ch09.json"))).status, 503);
});

test("v5.67 sw: SHELL_PATHS — 119 одинаковых путей без файлов Clayden", () => {
  const shellOf = source => {
    const match = source.match(/(?:export const SHELL_PATHS|const SHELL_PATHS) = \[([\s\S]*?)\n\];/);
    return [...match[1].matchAll(/"([^"]+)"/g)].map(item => item[1]);
  };
  const sw = shellOf(readPublic("sw.js"));
  assert.equal(sw.length, 119);
  assert.deepEqual(sw, shellOf(readPublic("js/offline.js")));
  assert.equal(sw[sw.length - 1], "./data/library.json");
  assert.ok(!sw.some(path => path.includes("clayden")));
});

/* ---------- интерфейс и CI ---------- */

function cssProblems(css) {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const out = [];
  if (bare.split("{").length !== bare.split("}").length) out.push("braces");
  if (/(?<![-\w])system-ui/.test(bare)) out.push("system-ui");
  for (const [, selector, body] of bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (/button|btn|tab|-tab|chip|pill/i.test(selector) && /background\s*:\s*var\(--accent\)/.test(body)) out.push("accent: " + selector.trim());
  }
  return out;
}

test("v5.67 UI: маркеры выбора и переключателя книг", () => {
  const src = readPublic("js/modules/math_embed.js");
  for (const marker of ["books-picker", "book-pick-perelman", "book-pick-clayden", "book-switch-perelman", "book-switch-clayden"]) {
    assert.ok(src.includes(marker), marker);
  }
  assert.ok(src.includes("allow-scripts allow-same-origin"));
  const hub = readPublic("js/hub.js");
  assert.ok(hub.includes('entry: "math", subtitle: "Живая математика и Clayden · офлайн"'));
});

test("v5.67 files: локальная сборка Clayden (если установлена) проходит правила", () => {
  const app = join(PUBLIC, "apps", "clayden");
  if (!existsSync(join(app, "index.html"))) return;
  assert.deepEqual(cssProblems(readFileSync(join(app, "css", "app.css"), "utf8")), []);
  const manifestPath = join(app, "data", "clayden", "manifest.json");
  if (!existsSync(manifestPath)) return;
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  assert.equal(books.buildClaydenChapterUrls(manifest, BASE).length, manifest.chapters.length);
});

test("v5.67 CI guards: Zero-XSS, без lookbehind, без статических модулей в Хабе, CSS", () => {
  for (const path of ["js/modules/math_embed.js", "js/sync_merge.js", "js/cloud_sync.js", "js/backup_usb.js", "js/hub.js", "sw.js"]) {
    const src = readPublic(path);
    assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML|eval\(|new Function|document\.write/, path);
    assert.doesNotMatch(src, /\(\?<[=!]/, path);
  }
  assert.doesNotMatch(readPublic("js/hub.js"), /^\s*import\s[^\n]*["']\.\/modules\//m);
  const walk = dir => readdirSync(dir).flatMap(name => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : full.endsWith(".css") ? [full] : [];
  });
  for (const file of walk(join(PUBLIC, "css"))) assert.deepEqual(cssProblems(readFileSync(file, "utf8")), [], file);
  assert.ok(!readPublic("css/hub.css").includes("var(--accent) 12%"));
});

test("v5.67 release sync: версия, документы, CI и пять вкладок руководства", () => {
  assert.match(readPublic("js/profile.js"), /APP_VERSION = "5\.\d+"/);
  assert.match(readPublic("js/offline.js"), /APP_RELEASE = "5\.\d+"/);
  assert.match(readPublic("js/backup_usb.js"), /APP_VERSION = "5\.\d+"/);
  assert.match(readPublic("sw.js"), /ear-shell-v586-1/);
  assert.match(readPublic("js/offline.js"), /ear-shell-v586-1/);
  assert.ok(readPublic("js/hub.js").includes('text: "MONOLITH v5.86"'));
  assert.ok(read("CURRENT_SPEC.md").startsWith("# CURRENT_SPEC — earApp v5.86"));
  const readme = read("README.md");
  assert.match(readme, /^## MONOLITH v5\.67/m);
  assert.equal((readme.match(/```/g) || []).length % 2, 0);
  const guide = readPublic("js/guide.js");
  assert.ok(guide.includes("Что нового в v5.67"));
  assert.ok(guide.includes("Clayden"));
  for (const tab of ["Старт", "12 модулей", "Чтение и ИИ", "Синхр. и Сейф", "Форматы книг"]) assert.ok(guide.includes(tab), tab);
  const ci = read(".github/workflows/pages.yml");
  for (const needle of ["MONOLITH v5.86", "ear-shell-v586-1", 'APP_VERSION = "5.86"', "sleep 20"]) assert.ok(ci.includes(needle), needle);
});






