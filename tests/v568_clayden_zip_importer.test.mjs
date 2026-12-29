


/* v5.68: установка Clayden из личного .zip в monolith-clayden-v1 и отдача из кэша. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import vm from "node:vm";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PUBLIC = join(ROOT, "public");
const read = path => readFileSync(join(ROOT, path), "utf8");
const readPublic = path => readFileSync(join(PUBLIC, path), "utf8");

const books = await import("../public/js/modules/math_embed.js");
const { ZipArchive, crc32 } = await import("../public/js/zip.js");

const BASE = "https://example.test/life-hub/";
const abs = path => new URL(path, BASE).href;
const app = path => abs("./apps/clayden/" + path);
const CACHE = "monolith-clayden-v1";

/* ---------- синтетический ZIP ---------- */

function concat(parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}
function record(size, fields) {
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  for (const [at, width, value] of fields) {
    if (width === 2) view.setUint16(at, value, true);
    else if (width === 4) view.setUint32(at, value, true);
    else view.setBigUint64(at, BigInt(value), true);
  }
  return bytes;
}

/* descriptor: размеры только после данных (flag 8); zip64: все размеры и смещения широкие. */
function makeZip(entries, { descriptor = false, zip64 = false } = {}) {
  const chunks = [], central = [];
  let offset = 0;
  const MAX = 0xFFFFFFFF;
  for (const { name, data, deflate = false } of entries) {
    const nameBytes = new TextEncoder().encode(name);
    const raw = new TextEncoder().encode(data);
    const packed = deflate ? new Uint8Array(deflateRawSync(raw)) : raw;
    const crc = crc32(raw), method = deflate ? 8 : 0, flags = 0x800 | (descriptor ? 8 : 0);
    const local = record(30, [[0, 4, 0x04034B50], [4, 2, 20], [6, 2, flags], [8, 2, method],
      [14, 4, descriptor ? 0 : crc], [18, 4, descriptor ? 0 : zip64 ? MAX : packed.length],
      [22, 4, descriptor ? 0 : zip64 ? MAX : raw.length], [26, 2, nameBytes.length]]);
    const tail = descriptor ? record(16, [[0, 4, 0x08074B50], [4, 4, crc], [8, 4, packed.length], [12, 4, raw.length]]) : new Uint8Array(0);
    const extra = zip64 ? record(28, [[0, 2, 1], [2, 2, 24], [4, 8, raw.length], [12, 8, packed.length], [20, 8, offset]]) : new Uint8Array(0);
    central.push(concat([record(46, [[0, 4, 0x02014B50], [4, 2, 20], [6, 2, 20], [8, 2, flags], [10, 2, method],
      [16, 4, crc], [20, 4, zip64 ? MAX : packed.length], [24, 4, zip64 ? MAX : raw.length],
      [28, 2, nameBytes.length], [30, 2, extra.length], [42, 4, zip64 ? MAX : offset]]), nameBytes, extra]));
    const part = concat([local, nameBytes, packed, tail]);
    chunks.push(part);
    offset += part.length;
  }
  const directory = concat(central);
  const end = [];
  if (zip64) {
    end.push(record(56, [[0, 4, 0x06064B50], [4, 8, 44], [24, 8, entries.length], [32, 8, entries.length], [40, 8, directory.length], [48, 8, offset]]));
    end.push(record(20, [[0, 4, 0x07064B50], [8, 8, offset + directory.length], [16, 4, 1]]));
  }
  end.push(record(22, [[0, 4, 0x06054B50],
    [8, 2, zip64 ? 0xFFFF : entries.length], [10, 2, zip64 ? 0xFFFF : entries.length],
    [12, 4, zip64 ? MAX : directory.length], [16, 4, zip64 ? MAX : offset]]));
  return concat([...chunks, directory, ...end]);
}

const MANIFEST = {
  schema: "monolith-book-v1",
  cover: "data/clayden/images/cover.webp",
  chapters: [{ id: "01", file: "data/clayden/chapters/ch01.json", images_count: 2 }]
};
const bookEntries = (manifest = MANIFEST) => [
  { name: "clayden/index.html", data: "<!doctype html><title>Clayden</title><main>книга книга книга</main>", deflate: true },
  { name: "clayden/css/app.css", data: ".callout { color: red }", deflate: true },
  { name: "clayden/js/app.js", data: "\"use strict\";", deflate: true },
  { name: "clayden/manifest.webmanifest", data: "{}" },
  { name: "clayden/data/clayden/manifest.json", data: JSON.stringify(manifest), deflate: true },
  { name: "clayden/data/clayden/search_index.json", data: "[]" },
  { name: "clayden/data/clayden/chapters/ch01.json", data: "{\"sections\":[]}", deflate: true },
  { name: "clayden/data/clayden/images/cover.webp", data: "cover" },
  { name: "clayden/data/clayden/images/ch01/a.webp", data: "scheme-a" },
  { name: "clayden/data/clayden/images/ch01/b.webp", data: "scheme-b" },
  { name: "clayden/scripts/build_clayden.py", data: "print()" },
  { name: "clayden/qa_preview.html", data: "qa" },
  { name: "__MACOSX/clayden/._index.html", data: "junk" },
  { name: "clayden/.DS_Store", data: "junk" },
  { name: "../evil.js", data: "alert(1)" }
];
const INSTALLED = 10;

function memoryCaches({ failOn = "" } = {}) {
  const stores = new Map();
  const log = { puts: 0, peak: 0, active: 0, deletes: [] };
  const keyOf = request => (typeof request === "string" ? request : request.url);
  const open = async name => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name);
    return {
      match: async (request, options = {}) => {
        const key = keyOf(request);
        return (store.get(key) || (options.ignoreSearch ? store.get(key.split(/[?#]/)[0]) : undefined))?.clone();
      },
      put: async (request, response) => {
        log.active += 1;
        log.peak = Math.max(log.peak, log.active);
        await new Promise(resolve => setTimeout(resolve, 0));
        log.active -= 1;
        if (failOn && keyOf(request).endsWith(failOn)) throw new DOMException("full", "QuotaExceededError");
        log.puts += 1;
        store.set(keyOf(request), response.clone());
      },
      keys: async () => [...store.keys()].map(url => ({ url })),
      delete: async request => store.delete(keyOf(request))
    };
  };
  return {
    stores, log, open,
    has: async name => stores.has(name),
    delete: async name => { log.deletes.push(name); return stores.delete(name); },
    keys: async () => [...stores.keys()]
  };
}

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: key => { map.delete(key); },
    dump: () => Object.fromEntries(map)
  };
}

const install = (caches, zip = makeZip(bookEntries()), options = {}) =>
  books.importClaydenZipToCache(zip, { cachesApi: caches, baseUrl: BASE, storage: memoryStorage(), ...options });

/* ---------- чистые помощники ---------- */

test("v5.68 paths: префикс clayden/ снимается, служебные и опасные пути отброшены", () => {
  const norm = books.normalizeClaydenZipPath;
  assert.equal(norm("clayden/index.html"), "index.html");
  assert.equal(norm("index.html"), "index.html");
  assert.equal(norm("./clayden/css/app.css"), "css/app.css");
  assert.equal(norm("/clayden\\js\\app.js"), "js/app.js");
  assert.equal(norm("data/clayden/chapters/ch01.json"), "data/clayden/chapters/ch01.json");
  assert.equal(norm("clayden/data/clayden/chapters/ch01.json"), "data/clayden/chapters/ch01.json");
  for (const bad of ["", null, "clayden/", "clayden/data/", "../evil.js", "./../x", "clayden/../../x", "a//b", "%2e%2e/x",
    "x.js?y", "C:/x", "clayden/scripts/build_clayden.py", "scripts/audit_and_pack.py", "__MACOSX/foo",
    "clayden/qa_preview.html", "clayden/.DS_Store", "build_clayden.py", "validate_clayden.py"]) {
    assert.equal(norm(bad), "", String(bad));
  }
});

test("v5.68 mime: типы файлов книги", () => {
  const mime = books.claydenMimeType;
  assert.equal(mime("index.html"), "text/html; charset=utf-8");
  assert.equal(mime("css/app.css"), "text/css; charset=utf-8");
  assert.equal(mime("js/app.js"), "application/javascript; charset=utf-8");
  assert.equal(mime("js/x.mjs"), "application/javascript; charset=utf-8");
  assert.equal(mime("data/a.json"), "application/json; charset=utf-8");
  assert.equal(mime("manifest.webmanifest"), "application/manifest+json; charset=utf-8");
  assert.equal(mime("a.WEBP"), "image/webp");
  assert.equal(mime("a.png"), "image/png");
  assert.equal(mime("a.jpg"), "image/jpeg");
  assert.equal(mime("a.jpeg"), "image/jpeg");
  assert.equal(mime("a.svg"), "image/svg+xml");
  for (const unknown of ["a.bin", "noext", "x.constructor", ""]) assert.equal(mime(unknown), "application/octet-stream");
});

/* ---------- импорт ---------- */

test("v5.68 import: Store и Deflate ложатся в кэш с точными URL и Content-Type", async () => {
  const caches = memoryCaches();
  const storage = memoryStorage();
  const progress = [];
  const result = await install(caches, makeZip(bookEntries()), { storage, onProgress: state => progress.push(state) });
  assert.deepEqual(result, { ok: true, filesCount: INSTALLED, chaptersCount: 1 });

  const store = caches.stores.get(CACHE);
  const expected = ["index.html", "css/app.css", "js/app.js", "manifest.webmanifest", "data/clayden/manifest.json",
    "data/clayden/search_index.json", "data/clayden/chapters/ch01.json", "data/clayden/images/cover.webp",
    "data/clayden/images/ch01/a.webp", "data/clayden/images/ch01/b.webp"].map(app);
  assert.deepEqual([...store.keys()].sort(), [...expected, app(".offline-full")].sort());
  assert.equal(store.get(app("index.html")).headers.get("Content-Type"), "text/html; charset=utf-8");
  assert.equal(store.get(app("data/clayden/images/ch01/a.webp")).headers.get("Content-Type"), "image/webp");
  assert.equal(store.get(app("js/app.js")).headers.get("Cache-Control"), "public, max-age=31536000");
  assert.match(await store.get(app("index.html")).clone().text(), /книга/);
  assert.equal(await store.get(app("data/clayden/images/ch01/b.webp")).clone().text(), "scheme-b");

  assert.equal(progress.at(0).done, 0);
  assert.deepEqual(progress.at(-1), { done: INSTALLED, total: INSTALLED, phase: "install" });
  const meta = JSON.parse(storage.getItem(books.CLAYDEN_INSTALL_LS));
  assert.equal(books.CLAYDEN_INSTALL_LS, "hub_clayden_install_v1");
  assert.deepEqual({ ...meta, installedAt: 0 }, { installedAt: 0, filesCount: INSTALLED, chaptersCount: 1, source: "zip" });
  assert.equal((await books.describeClaydenOffline(caches, BASE)).level, "full");
  assert.equal(await books.probeClaydenOffline(caches, BASE, null), true);
});

test("v5.68 import: index.html пишется последним, не больше 16 записей одновременно", async () => {
  const many = bookEntries().concat(Array.from({ length: 60 }, (_, i) => ({ name: `clayden/data/clayden/images/ch01/x${i}.webp`, data: "x" })));
  const caches = memoryCaches();
  await install(caches, makeZip(many));
  const order = [...caches.stores.get(CACHE).keys()].filter(url => !url.endsWith(".offline-full"));
  assert.deepEqual(order.slice(-2), [app("data/clayden/manifest.json"), app("index.html")]);
  assert.ok(caches.log.peak > 1 && caches.log.peak <= 16, "пик " + caches.log.peak);
  assert.ok(books.CLAYDEN_INSTALL_BATCH >= 12 && books.CLAYDEN_INSTALL_BATCH <= 16);
});

test("v5.68 import: data descriptor и ZIP64; обычные книги по-прежнему без ZIP64", async () => {
  for (const options of [{ descriptor: true }, { zip64: true }]) {
    const caches = memoryCaches();
    const result = await install(caches, makeZip(bookEntries(), options));
    assert.equal(result.ok, true, JSON.stringify(options));
    assert.match(await caches.stores.get(CACHE).get(app("index.html")).clone().text(), /книга/);
  }
  const wide = new Blob([makeZip([{ name: "meta.json", data: "{}" }], { zip64: true })]);
  await assert.rejects(ZipArchive.open(wide), /ZIP64/);
});

test("v5.68 import: чужой или битый архив не трогает установленную книгу", async () => {
  const caches = memoryCaches();
  await install(caches);
  const before = [...caches.stores.get(CACHE).keys()];
  caches.log.puts = 0;
  const noManifest = bookEntries().filter(entry => !entry.name.endsWith("data/clayden/manifest.json"));
  await assert.rejects(install(caches, makeZip(noManifest)), { message: "В архиве не найдены файлы книги Clayden (index.html и manifest.json)" });
  await assert.rejects(install(caches, makeZip(bookEntries().slice(1))), /index\.html/);
  await assert.rejects(install(caches, new TextEncoder().encode("это не архив, а просто длинная строка текста")), /Не удалось прочитать архив/);
  await assert.rejects(install(caches, makeZip(bookEntries(null))), /manifest\.json/);
  assert.equal(caches.log.puts, 0);
  assert.deepEqual(caches.log.deletes, []);
  assert.deepEqual([...caches.stores.get(CACHE).keys()], before);
});

test("v5.68 import: отмена и нехватка места убирают только новое", async () => {
  const fresh = memoryCaches();
  const controller = new AbortController();
  const stopped = await install(fresh, makeZip(bookEntries()), { signal: controller.signal, onProgress: () => controller.abort() });
  assert.deepEqual(stopped, { ok: false, reason: "cancelled" });
  assert.equal(fresh.stores.get(CACHE)?.size || 0, 0);

  const full = memoryCaches({ failOn: "b.webp" });
  const storage = memoryStorage();
  await assert.rejects(install(full, makeZip(bookEntries()), { storage }), /Не хватает места/);
  assert.equal(full.stores.get(CACHE).size, 0);
  assert.equal(storage.getItem(books.CLAYDEN_INSTALL_LS), null);

  const reinstall = memoryCaches();
  await install(reinstall);
  const before = [...reinstall.stores.get(CACHE).keys()];
  const again = new AbortController();
  const extra = bookEntries().concat({ name: "clayden/data/clayden/images/ch01/new.webp", data: "n" });
  await install(reinstall, makeZip(extra), { signal: again.signal, onProgress: () => again.abort() });
  assert.deepEqual([...reinstall.stores.get(CACHE).keys()], before);
  assert.equal(await books.probeClaydenOffline(reinstall, BASE, null), true);
});

test("v5.68 import: переустановка убирает файлы прошлой версии", async () => {
  const caches = memoryCaches();
  await install(caches, makeZip(bookEntries().concat({ name: "clayden/old.json", data: "{}" })));
  assert.ok(caches.stores.get(CACHE).has(app("old.json")));
  await install(caches);
  assert.ok(!caches.stores.get(CACHE).has(app("old.json")));
});

/* ---------- очистка и проверка ---------- */

test("v5.68 clear: удаляется только кэш книги и метаданные, прогресс и заметки целы", async () => {
  const caches = memoryCaches();
  const kept = {
    "clayden.progress.v1": "{\"read\":{}}", "clayden.bookmarks.v1": "{}", "clayden.notes.v1": "{\"a\":1}",
    "clayden.last.v1": "{}", "clayden.prefs.v1": "{}"
  };
  const storage = memoryStorage({ ...kept, hub_clayden_install_v1: "{}" });
  await install(caches);
  await caches.open("ear-shell-v583-1");
  assert.equal(await books.clearClaydenOfflineCache({ cachesApi: caches, storage }), true);
  assert.deepEqual(await caches.keys(), ["ear-shell-v583-1"]);
  assert.deepEqual(storage.dump(), kept);
  assert.equal(await books.probeClaydenOffline(caches, BASE, null), false);
});

test("v5.68 probe: без кэша книга готова только если её отдаёт сервер", async () => {
  const caches = memoryCaches();
  const page = async () => new Response("<!doctype html><main>локальная сборка книги для разработки</main>", { headers: { "content-type": "text/html" } });
  assert.equal(await books.probeClaydenOffline(caches, BASE, page), true);
  assert.equal(await books.probeClaydenOffline(caches, BASE, async () => new Response("404", { status: 404 })), false);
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

async function dispatch(listeners, url, { mode = "no-cors", headers = {} } = {}) {
  let answer = null;
  listeners.fetch({
    request: { method: "GET", url, mode, headers: new Headers(headers) },
    respondWith: promise => { answer = promise; },
    waitUntil: () => {}
  });
  return answer;
}

test("v5.68 sw: установленная книга отдаётся из кэша без единого запроса к сети", async () => {
  const caches = memoryCaches();
  await install(caches);
  let calls = 0;
  const listeners = loadWorker(caches, async () => { calls += 1; throw new Error("offline"); });
  const entry = await dispatch(listeners, app("index.html"), { mode: "navigate" });
  assert.equal(entry.headers.get("Content-Type"), "text/html; charset=utf-8");
  assert.match(await entry.text(), /книга/);
  assert.match(await (await dispatch(listeners, app("index.html?v=9#/chapters"), { mode: "navigate" })).text(), /книга/);
  assert.match(await (await dispatch(listeners, app(""), { mode: "navigate" })).text(), /книга/);
  assert.equal(await (await dispatch(listeners, app("data/clayden/images/ch01/a.webp"), { headers: { Range: "bytes=0-" } })).text(), "scheme-a");
  assert.match((await dispatch(listeners, app("css/app.css"))).headers.get("Content-Type"), /text\/css/);
  assert.equal(calls, 0);
  assert.equal((await dispatch(listeners, app("data/clayden/chapters/ch09.json"))).status, 503);
});

test("v5.68 sw: промах идёт в сеть и пополняет кэш, 404 не сохраняется", async () => {
  const caches = memoryCaches();
  const listeners = loadWorker(caches, async url => (url.includes("missing") ? new Response("", { status: 404 }) : new Response("dev")));
  assert.equal(await (await dispatch(listeners, app("js/app.js?x=1"))).text(), "dev");
  assert.equal((await dispatch(listeners, app("missing.webp"))).status, 404);
  assert.deepEqual([...caches.stores.get(CACHE).keys()], [app("js/app.js")]);
});

test("v5.68 sw: обновление оболочки не стирает книгу; 119 путей без Clayden", async () => {
  const caches = memoryCaches();
  for (const name of [CACHE, "ear-shell-v567-1", "ear-data-old"]) await caches.open(name);
  const listeners = loadWorker(caches, async () => new Response(""));
  let done = null;
  listeners.activate({ waitUntil: promise => { done = promise; } });
  await done;
  assert.deepEqual(await caches.keys(), [CACHE]);

  const shellOf = source => [...source.match(/const SHELL_PATHS = \[([\s\S]*?)\n\];/)[1].matchAll(/"([^"]+)"/g)].map(item => item[1]);
  const sw = shellOf(readPublic("sw.js"));
  assert.equal(sw.length, 119);
  assert.deepEqual(sw, shellOf(readPublic("js/offline.js")));
  assert.equal(sw.at(-1), "./data/library.json");
  assert.ok(!sw.some(path => path.includes("clayden")));
});

/* ---------- интерфейс, репозиторий, CI ---------- */

test("v5.68 UI: карточка установки, управление кэшем и контраст выносок", () => {
  const src = readPublic("js/modules/math_embed.js");
  for (const marker of ["clayden-install-card", "clayden-zip-import", "clayden-zip-input", "clayden-zip-progress",
    "clayden-zip-cancel", "clayden-zip-reinstall", "clayden-cache-clear", "clayden-cache-confirm",
    "Нужен .zip книги", "Установить из .zip", "Переустановить из .zip", "Очистить кэш (63 МБ)", "Clayden установлен офлайн (",
    "Книга хранится локально на устройстве (не загружается в публичный GitHub). Выберите архив clayden_app_ready.zip — она распакуется в офлайн-кэш и сохранится между обновлениями.",
    ".zip,application/zip"]) {
    assert.ok(src.includes(marker), marker);
  }
  assert.match(books.buildMathThemeCss({ "--accent": "#abc" }), /\.callout h3, \.callout h4 \{ color: color-mix\(/);
  const css = readPublic("css/hub.css");
  assert.match(css, /\.math-setup-cta \{ min-height: 48px/);
});

test("v5.68 repo: учебник не попадает в репозиторий", () => {
  assert.match(read(".gitignore"), /^public\/apps\/clayden\/$/m);
});

test("v5.68 CI guards: Zero-XSS, без lookbehind, без статических модулей в Хабе, CSS", () => {
  for (const path of ["js/modules/math_embed.js", "js/zip.js", "js/hub.js", "js/backup_usb.js", "js/guide.js", "js/offline.js", "sw.js"]) {
    const src = readPublic(path);
    assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML|eval\(|new Function|document\.write/, path);
    assert.doesNotMatch(src, /\(\?<[=!]/, path);
  }
  assert.doesNotMatch(readPublic("js/hub.js"), /^\s*import\s[^\n]*["']\.\/modules\//m);
  const walk = dir => readdirSync(dir).flatMap(name => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : full.endsWith(".css") ? [full] : [];
  });
  for (const file of walk(join(PUBLIC, "css"))) {
    const bare = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.equal(bare.split("{").length, bare.split("}").length, file);
    assert.doesNotMatch(bare, /(^|[^-\w])system-ui/, file);
    for (const [, selector, body] of bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (/button|btn|tab|chip|pill/i.test(selector)) assert.doesNotMatch(body, /background\s*:\s*var\(--accent\)/, selector);
    }
  }
  assert.ok(!readPublic("css/hub.css").includes("var(--accent) 12%"));
});

test("v5.68 release sync: версия, документы, CI и пять вкладок руководства", () => {
  assert.match(readPublic("js/profile.js"), /APP_VERSION = "5\.\d+"/);
  assert.match(readPublic("js/offline.js"), /APP_RELEASE = "5\.\d+"/);
  assert.match(readPublic("js/backup_usb.js"), /APP_VERSION = "5\.\d+"/);
  assert.match(readPublic("sw.js"), /ear-shell-v583-1/);
  assert.match(readPublic("js/offline.js"), /ear-shell-v583-1/);
  assert.ok(readPublic("js/hub.js").includes('text: "MONOLITH v5.83"'));
  assert.ok(read("CURRENT_SPEC.md").startsWith("# CURRENT_SPEC — earApp v5.83"));
  const readme = read("README.md");
  assert.match(readme, /^## MONOLITH v5\.\d+/m);
  assert.equal((readme.match(/```/g) || []).length % 2, 0);
  const guide = readPublic("js/guide.js");
  assert.ok(guide.includes("Что нового в v5.68"));
  for (const tab of ["Старт", "12 модулей", "Чтение и ИИ", "Синхр. и Сейф", "Форматы книг"]) assert.ok(guide.includes(tab), tab);
  const ci = read(".github/workflows/pages.yml");
  for (const needle of ["MONOLITH v5.83", "ear-shell-v583-1", 'APP_VERSION = "5.83"', "sleep 20"]) assert.ok(ci.includes(needle), needle);
});






