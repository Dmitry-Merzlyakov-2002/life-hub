/* v4.0 MONOLITH: «∑ Живая математика».
   v5.67: модуль интерактивных книг — «Живая математика» (Перельман) и
   «Органическая химия» (Clayden): выбор книги, переключатель, офлайн и синхронизация.
   Каждая книга живёт в своём iframe, поэтому её CSS/JS не пересекаются с ридером. */

import { createUiIcon } from "../ui_icons.js";

/* v5.68: тот же проверенный ZIP-читатель, что и у книг ридера (Store/Deflate, CRC). */
import { ZipArchive } from "../zip.js";

import { registerBackupProvider } from "../backup_registry.js";

import { applyPulledSections, collectClaydenSection } from "../sync_merge.js";

/* v5.82 (5.B): мост словаря Clayden. Сообщения проверяются по источнику
   (только наш iframe) и по форме, ответы уходят обратно точечно. */
import {
  loadVocabStore, saveVocabStore, normalizeWordKey, addUnknownWord, contextSnippet, lexText
} from "../srs.js";

export const MATH_APP_PATH = "./apps/math/index.html";
export const MATH_TOP_HEIGHT = 48;
export const MATH_THEME_STYLE_ID = "hub-math-theme";
export const MATH_LS_PREFIX = "perelman.";
export const MATH_SYNC_SECTION = "math";
export const MATH_SYNC_DOC = uid => `users/${String(uid || "").trim()}/hub_sync/${MATH_SYNC_SECTION}`;

/* ---------- v5.67: реестр интерактивных книг ---------- */
export const CLAYDEN_APP_PATH = "./apps/clayden/index.html";
export const CLAYDEN_MANIFEST_PATH = "./apps/clayden/data/clayden/manifest.json";
export const CLAYDEN_LS_PREFIX = "clayden.";
export const CLAYDEN_SYNC_SECTION = "clayden";
export const CLAYDEN_SYNC_DOC = uid => "users/" + String(uid || "").trim() + "/hub_sync/" + CLAYDEN_SYNC_SECTION;
export const ACTIVE_BOOK_LS = "hub_interactive_book_v1";
const CLAYDEN_PUSH_DELAY_MS = 30000;

export const INTERACTIVE_BOOKS = Object.freeze([
  Object.freeze({
    id: "perelman",
    glyph: "∑",
    short: "Перельман",
    title: "Живая математика",
    author: "Я. И. Перельман · задачи и решения офлайн",
    path: MATH_APP_PATH,
    folder: "public/apps/math/",
    syncSection: MATH_SYNC_SECTION,
    storagePrefix: MATH_LS_PREFIX,
    pickTestId: "book-pick-perelman",
    switchTestId: "book-switch-perelman",
    sandbox: "allow-scripts allow-same-origin",
    allow: "fullscreen"
  }),
  Object.freeze({
    id: "clayden",
    glyph: "⬡",
    short: "Clayden",
    title: "Органическая химия",
    author: "Clayden, Greeves, Warren · 43 главы, механизмы и схемы",
    path: CLAYDEN_APP_PATH,
    folder: "public/apps/clayden/",
    syncSection: CLAYDEN_SYNC_SECTION,
    storagePrefix: CLAYDEN_LS_PREFIX,
    pickTestId: "book-pick-clayden",
    switchTestId: "book-switch-clayden",
    /* allow-downloads: книга сама умеет выгружать свой прогресс файлом. */
    sandbox: "allow-scripts allow-same-origin allow-downloads",
    allow: "fullscreen; clipboard-write"
  })
]);

const findBook = id => INTERACTIVE_BOOKS.find(book => book.id === String(id ?? "").trim().toLowerCase()) || null;

/* Неизвестный идентификатор не ломает экран: возвращаем первую книгу. */
export function resolveInteractiveBook(id) {
  return findBook(id) || INTERACTIVE_BOOKS[0];
}

const defaultStorage = () => {
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
};

export function readActiveBook(storage = defaultStorage()) {
  try { return findBook(storage?.getItem?.(ACTIVE_BOOK_LS))?.id || ""; } catch { return ""; }
}

export function writeActiveBook(id, storage = defaultStorage()) {
  const value = findBook(id)?.id || "";
  try { storage?.setItem?.(ACTIVE_BOOK_LS, value); } catch { /* квота — выбор просто не запомнится */ }
  return value;
}

const readJson = (storage, key) => {
  try { return JSON.parse(storage?.getItem?.(key) ?? "null"); } catch { return null; }
};
const isRecord = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/* Короткая строка прогресса для карточки выбора книги. */
export function interactiveBookPreview(id, storage = defaultStorage()) {
  const book = resolveInteractiveBook(id);
  if (book.id === "clayden") {
    const last = readJson(storage, "clayden.last.v1");
    const read = readJson(storage, "clayden.progress.v1")?.read;
    const sections = isRecord(read) ? Object.keys(read).length : 0;
    const chapter = Number.parseInt(last?.chId, 10);
    const parts = [];
    if (chapter > 0) parts.push("Остановились: глава " + chapter);
    if (sections > 0) parts.push("прочитано разделов: " + sections);
    return parts.join(" · ") || "Ещё не начато";
  }
  const active = readJson(storage, "perelman.activeProfile.v1") || "p1";
  const statuses = readJson(storage, "perelman.status.v1." + active);
  const values = isRecord(statuses) ? Object.values(statuses) : [];
  const solved = values.filter(value => value === "solved").length;
  if (solved) return "Решено задач: " + solved;
  return values.length ? "Задач в работе: " + values.length : "Ещё не начато";
}

/* ---------- v5.67: офлайн Clayden по требованию ----------
   Отдельный кэш переживает обновления оболочки: 63 МБ не скачиваются заново.
   Тот же идентификатор использует public/sw.js. */
export const CLAYDEN_CACHE = "monolith-clayden-v1";
export const CLAYDEN_OFFLINE_MARKER = "./apps/clayden/.offline-full";
export const CLAYDEN_BATCH_SIZE = 6;
const CLAYDEN_CHAPTER_FILE = /^data\/clayden\/chapters\/[A-Za-z0-9_-]+\.json$/;
const CLAYDEN_IMAGE_FILE = /^data\/clayden\/images\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(?:webp|png|jpe?g)$/;
const CLAYDEN_SHELL_FILES = Object.freeze([
  "index.html", "css/app.css", "js/app.js", "manifest.webmanifest",
  "data/clayden/manifest.json", "data/clayden/search_index.json"
]);
const currentBase = () => globalThis.location?.href || "http://localhost/";

function claydenUrl(path, base) {
  return new URL(path, new URL("./apps/clayden/", base)).href;
}

/* Оболочка книги, оглавление, поиск и обложка — без глав и схем. */
export function buildClaydenCoreUrls(manifest, base = currentBase()) {
  try {
    const cover = typeof manifest?.cover === "string" && CLAYDEN_IMAGE_FILE.test(manifest.cover)
      ? manifest.cover : "data/clayden/images/cover.webp";
    return [...new Set([...CLAYDEN_SHELL_FILES, cover].map(path => claydenUrl(path, base)))];
  } catch { return []; }
}

export function buildClaydenChapterUrls(manifest, base = currentBase()) {
  try {
    const chapters = Array.isArray(manifest?.chapters) ? manifest.chapters : [];
    return [...new Set(chapters
      .map(chapter => String(chapter?.file || ""))
      .filter(file => CLAYDEN_CHAPTER_FILE.test(file))
      .map(file => claydenUrl(file, base)))];
  } catch { return []; }
}

/* Все схемы главы: поля src внутри блоков любой вложенности. */
export function extractClaydenImagePaths(chapter) {
  const out = new Set();
  const walk = (value, depth) => {
    if (depth > 12 || !value || typeof value !== "object") return;
    for (const [key, item] of Object.entries(value)) {
      if (key === "src" && typeof item === "string") { if (CLAYDEN_IMAGE_FILE.test(item)) out.add(item); }
      else walk(item, depth + 1);
    }
  };
  walk(chapter, 0);
  return [...out];
}

/* level: none | partial | texts | full — что реально лежит в кэше. */
export async function describeClaydenOffline(cachesApi = globalThis.caches, base = currentBase()) {
  const empty = { level: "none", chaptersCached: 0, chaptersTotal: 0 };
  try {
    if (!cachesApi || typeof cachesApi.open !== "function") return empty;
    if (typeof cachesApi.has === "function" && !(await cachesApi.has(CLAYDEN_CACHE))) return empty;
    const cache = await cachesApi.open(CLAYDEN_CACHE);
    const manifestHit = await cache.match(new URL(CLAYDEN_MANIFEST_PATH, base).href);
    const manifest = manifestHit ? await manifestHit.json() : null;
    const has = async url => Boolean(await cache.match(url));
    const core = await Promise.all(buildClaydenCoreUrls(manifest, base).map(has));
    const chapters = await Promise.all(buildClaydenChapterUrls(manifest, base).map(has));
    const chaptersCached = chapters.filter(Boolean).length;
    const state = { chaptersCached, chaptersTotal: chapters.length, level: "none" };
    if (core.every(Boolean) && chapters.length && chaptersCached === chapters.length) {
      state.level = await has(new URL(CLAYDEN_OFFLINE_MARKER, base).href) ? "full" : "texts";
    } else if (chaptersCached || core.some(Boolean)) state.level = "partial";
    return state;
  } catch { return empty; }
}

/* v5.68: книгу можно открыть, если её index.html лежит в кэше (установка из .zip
   пишет его последним) или если сборка раздаётся самим сервером (локальная разработка). */
export async function probeClaydenOffline(cachesApi = globalThis.caches, base = currentBase(),
  fetchFn = globalThis.location ? globalThis.fetch?.bind(globalThis) : null) {
  try {
    if (cachesApi?.open && (typeof cachesApi.has !== "function" || await cachesApi.has(CLAYDEN_CACHE))) {
      const cache = await cachesApi.open(CLAYDEN_CACHE);
      if (await cache.match(new URL(CLAYDEN_APP_PATH, base).href)) return true;
    }
  } catch { /* Cache API недоступен — остаётся проверка сервера */ }
  return fetchFn ? appAvailable(new URL(CLAYDEN_APP_PATH, base).href, fetchFn) : false;
}

/* mode "texts" — тексты всех глав, "full" — ещё и все схемы. Уже сохранённое
   пропускается, поэтому прерванная загрузка продолжается с того же места. */
export async function saveClaydenOffline({
  mode = "texts", signal = null, onProgress = null,
  fetchFn = globalThis.fetch?.bind(globalThis), cachesApi = globalThis.caches, base = currentBase()
} = {}) {
  if (!fetchFn || !cachesApi || typeof cachesApi.open !== "function") return { ok: false, reason: "unsupported" };
  const cancelled = () => Boolean(signal?.aborted);
  const stopIfCancelled = () => { if (cancelled()) throw new Error("cancelled"); };
  try {
    const cache = await cachesApi.open(CLAYDEN_CACHE);
    const load = async (url, fresh = false) => {
      stopIfCancelled();
      if (!fresh) {
        const hit = await cache.match(url);
        if (hit) return hit;
      }
      const response = await fetchFn(url, { cache: fresh ? "reload" : "default", signal: signal || undefined });
      if (!response.ok || response.status === 206) throw new Error("http " + response.status);
      await cache.put(url, response.clone());
      return response;
    };
    /* Порции по 6: мобильный браузер не захлёбывается тысячами запросов. */
    const inBatches = async (phase, urls, worker) => {
      let done = 0;
      onProgress?.({ phase, done, total: urls.length });
      for (let i = 0; i < urls.length; i += CLAYDEN_BATCH_SIZE) {
        stopIfCancelled();
        const results = await Promise.allSettled(urls.slice(i, i + CLAYDEN_BATCH_SIZE).map(async url => {
          await worker(url);
          done += 1;
          onProgress?.({ phase, done, total: urls.length });
        }));
        const failed = results.find(result => result.status === "rejected");
        if (failed) throw failed.reason;
      }
    };
    const manifestUrl = new URL(CLAYDEN_MANIFEST_PATH, base).href;
    const manifest = await (await load(manifestUrl, true)).json();
    const chapterUrls = buildClaydenChapterUrls(manifest, base);
    if (!chapterUrls.length) return { ok: false, reason: "manifest" };
    await inBatches("shell", buildClaydenCoreUrls(manifest, base), url => load(url, true));
    const images = new Set();
    await inBatches("texts", chapterUrls, async url => {
      const response = await load(url);
      if (mode === "full") {
        for (const path of extractClaydenImagePaths(await response.json())) images.add(claydenUrl(path, base));
      }
    });
    if (mode === "full") {
      await inBatches("images", [...images], url => load(url));
      await cache.put(new URL(CLAYDEN_OFFLINE_MARKER, base).href, new Response("full"));
    }
    try { await globalThis.navigator?.storage?.persist?.(); } catch { /* браузер решает сам */ }
    return { ok: true, chapters: chapterUrls.length, images: images.size };
  } catch (error) {
    if (cancelled()) return { ok: false, reason: "cancelled" };
    return { ok: false, reason: error?.name === "QuotaExceededError" ? "quota" : "network" };
  }
}

export async function clearClaydenOffline(cachesApi = globalThis.caches) {
  try { return Boolean(await cachesApi?.delete?.(CLAYDEN_CACHE)); } catch { return false; }
}

/* ---------- v5.68: установка Clayden из личного .zip прямо на устройстве ----------
   Книга не лежит в публичном репозитории: пользователь выбирает свой архив, а файлы
   по одной небольшой порции перекладываются в monolith-clayden-v1. */
export const CLAYDEN_INSTALL_LS = "hub_clayden_install_v1";
export const CLAYDEN_INSTALL_BATCH = 12;
export const CLAYDEN_ZIP_MISSING_MESSAGE = "В архиве не найдены файлы книги Clayden (index.html и manifest.json)";
const CLAYDEN_ZIP_MANIFEST = "data/clayden/manifest.json";
const CLAYDEN_ZIP_REQUIRED = Object.freeze(["index.html", CLAYDEN_ZIP_MANIFEST]);
const CLAYDEN_JUNK_DIRS = new Set(["__MACOSX", "scripts"]);
const CLAYDEN_JUNK_FILES = new Set([".DS_Store", "qa_preview.html", "build_clayden.py", "validate_clayden.py"]);
const CLAYDEN_MIME = Object.freeze({
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "application/javascript; charset=utf-8",
  mjs: "application/javascript; charset=utf-8",
  json: "application/json; charset=utf-8",
  webmanifest: "application/manifest+json; charset=utf-8",
  webp: "image/webp",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  svg: "image/svg+xml"
});

/* Путь записи архива → путь внутри ./apps/clayden/; "" — файл не устанавливается. */
export function normalizeClaydenZipPath(entryName) {
  let path = String(entryName ?? "").replaceAll("\\", "/");
  while (path.startsWith("./") || path.startsWith("/")) path = path.slice(path.startsWith("/") ? 1 : 2);
  if (path.startsWith("clayden/")) path = path.slice("clayden/".length);
  /* ?, #, % и : меняют смысл адреса (в том числе прячут «..») — таким файлам в кэше не место. */
  if (!path || path.endsWith("/") || /[\u0000-\u001f?#%:]/.test(path)) return "";
  const parts = path.split("/");
  if (parts.some(part => !part || part === "." || part === "..")) return "";
  if (parts.slice(0, -1).some(part => CLAYDEN_JUNK_DIRS.has(part))) return "";
  const name = parts[parts.length - 1];
  return CLAYDEN_JUNK_FILES.has(name) || CLAYDEN_JUNK_DIRS.has(name) ? "" : path;
}

export function claydenMimeType(relPath) {
  const extension = /\.([a-z0-9]+)$/i.exec(String(relPath ?? ""))?.[1]?.toLowerCase() || "";
  return Object.prototype.hasOwnProperty.call(CLAYDEN_MIME, extension) ? CLAYDEN_MIME[extension] : "application/octet-stream";
}

async function openClaydenZip(source) {
  try {
    const blob = source instanceof Blob ? source : new Blob([source]);
    /* Опасные и служебные имена отсеивает normalizeClaydenZipPath, а не читатель. */
    return await ZipArchive.open(blob, { zip64: true, sanitizePath: name => name.replaceAll("\\", "/") });
  } catch (error) {
    throw new Error("Не удалось прочитать архив: " + error.message);
  }
}

/* Возвращает { ok: true, filesCount, chaptersCount } или { ok: false, reason: "cancelled" };
   ошибки архива и хранилища — исключения с понятным русским текстом. */
export async function importClaydenZipToCache(zipBytesOrFile, {
  cachesApi = globalThis.caches, baseUrl = currentBase(), onProgress = null, signal = null,
  storage = defaultStorage()
} = {}) {
  if (!cachesApi || typeof cachesApi.open !== "function") {
    throw new Error("Браузер не даёт сохранить книгу офлайн. Откройте MONOLITH по HTTPS в Chrome или Safari.");
  }
  const cancelled = () => ({ ok: false, reason: "cancelled" });
  if (signal?.aborted) return cancelled();

  /* 1. Всё проверяется ДО первой записи: чужой или битый архив ничего не меняет. */
  const archive = await openClaydenZip(zipBytesOrFile);
  const files = new Map();
  for (const entry of archive.entries.values()) {
    const rel = normalizeClaydenZipPath(entry.path);
    if (rel && !files.has(rel)) files.set(rel, entry);
  }
  if (!CLAYDEN_ZIP_REQUIRED.every(path => files.has(path))) throw new Error(CLAYDEN_ZIP_MISSING_MESSAGE);
  if (typeof DecompressionStream !== "function" && [...files.values()].some(entry => entry.method === 8)) {
    throw new Error("Браузер не умеет распаковывать этот архив. Обновите систему (нужны iOS/iPadOS 16.4+ или свежий Chrome).");
  }
  let manifest = null;
  try { manifest = JSON.parse(await (await archive.blob(files.get(CLAYDEN_ZIP_MANIFEST).path)).text()); } catch { manifest = null; }
  if (!isRecord(manifest)) throw new Error("Файл manifest.json в архиве повреждён.");

  try { globalThis.navigator?.storage?.persist?.()?.catch?.(() => {}); } catch { /* браузер решает сам */ }

  /* 2. Порциями; manifest и index.html — последними, они означают «книга установлена». */
  const prefix = new URL("./apps/clayden/", baseUrl).href;
  const urlOf = rel => new URL("./apps/clayden/" + rel, baseUrl).href;
  const cache = await cachesApi.open(CLAYDEN_CACHE);
  const hadBook = Boolean(await cache.match(urlOf("index.html")));
  const existing = typeof cache.keys === "function"
    ? new Set([...await cache.keys()].map(request => request.url || String(request)))
    : hadBook ? null : new Set();
  const written = new Set();
  const total = files.size;
  let done = 0, painted = 0;
  const report = force => {
    const now = Date.now();
    if (!force && now - painted < 100) return;
    painted = now;
    onProgress?.({ done, total, phase: "install" });
  };
  const write = async rel => {
    const body = await archive.blob(files.get(rel).path);
    const url = urlOf(rel);
    if (!url.startsWith(prefix)) throw new Error("Небезопасный путь в архиве: " + rel);
    written.add(url);
    await cache.put(url, new Response(body, {
      status: 200,
      headers: { "Content-Type": claydenMimeType(rel), "Cache-Control": "public, max-age=31536000" }
    }));
    done += 1;
    report(done === total);
  };
  /* Отмена или сбой убирают только то, чего до этой установки не было. */
  const rollback = async () => {
    if (!existing) return;
    for (const url of written) {
      if (!existing.has(url)) { try { await cache.delete?.(url); } catch { /* перезапишется при повторе */ } }
    }
  };
  const last = [CLAYDEN_ZIP_MANIFEST, "index.html"];
  const rest = [...files.keys()].filter(rel => !last.includes(rel));
  try {
    report(true);
    for (let i = 0; i < rest.length; i += CLAYDEN_INSTALL_BATCH) {
      if (signal?.aborted) { await rollback(); return cancelled(); }
      const results = await Promise.allSettled(rest.slice(i, i + CLAYDEN_INSTALL_BATCH).map(write));
      const failed = results.find(result => result.status === "rejected");
      if (failed) throw failed.reason;
    }
    if (signal?.aborted) { await rollback(); return cancelled(); }
    for (const rel of last) await write(rel);
  } catch (error) {
    await rollback();
    throw new Error(error?.name === "QuotaExceededError"
      ? "Не хватает места в хранилище браузера. Освободите примерно 100 МБ и повторите."
      : "Не удалось установить книгу: " + (error?.message || "неизвестная ошибка"));
  }

  /* 3. Успех: убираем файлы прошлой версии и помечаем полную сборку. */
  for (const url of existing || []) {
    if (url.startsWith(prefix) && !written.has(url)) { try { await cache.delete?.(url); } catch { /* не мешает чтению */ } }
  }
  const chapters = Array.isArray(manifest.chapters) ? manifest.chapters : [];
  const chapterUrls = buildClaydenChapterUrls(manifest, baseUrl);
  const schemes = [...files.keys()].filter(rel => /^data\/clayden\/images\/[^/]+\//.test(rel)).length;
  const expected = chapters.reduce((sum, chapter) => sum + (Number(chapter?.images_count) || 0), 0);
  if (chapterUrls.length && chapterUrls.every(url => written.has(url)) && schemes >= expected) {
    try { await cache.put(new URL(CLAYDEN_OFFLINE_MARKER, baseUrl).href, new Response("full")); } catch { /* только подпись «Офлайн» */ }
  }
  try {
    storage?.setItem?.(CLAYDEN_INSTALL_LS, JSON.stringify({
      installedAt: Date.now(), filesCount: total, chaptersCount: chapters.length, source: "zip"
    }));
  } catch { /* квота localStorage: книга всё равно установлена */ }
  return { ok: true, filesCount: total, chaptersCount: chapters.length };
}

/* Удаляет только файлы книги. clayden.progress/bookmarks/notes/last/prefs не трогаются. */
export async function clearClaydenOfflineCache({ cachesApi = globalThis.caches, storage = defaultStorage() } = {}) {
  const removed = await clearClaydenOffline(cachesApi);
  try { storage?.removeItem?.(CLAYDEN_INSTALL_LS); } catch { /* метаданные не влияют на чтение */ }
  return removed;
}

/* Установка переживает уход из раздела, поэтому живёт вне mount(). */
let installTask = null;
function startClaydenInstall(file) {
  if (installTask) return installTask;
  const controller = new AbortController();
  const task = { controller, done: 0, total: 0, listener: null, onDone: null, onFail: null };
  installTask = task;
  importClaydenZipToCache(file, {
    signal: controller.signal,
    onProgress: state => { task.done = state.done; task.total = state.total; task.listener?.(); }
  }).then(
    result => { installTask = null; task.onDone?.(result); },
    error => { installTask = null; task.onFail?.(error); }
  );
  return task;
}

const chaptersLabel = count => {
  const tail = count % 10, teen = count % 100 >= 11 && count % 100 <= 14;
  return count + " " + (tail === 1 && !teen ? "глава" : tail >= 2 && tail <= 4 && !teen ? "главы" : "глав");
};

/* В обычной вкладке Safari у сайта своё хранилище, отдельное от значка на «Домой». */
const inAppleBrowserTab = () => {
  const nav = globalThis.navigator;
  const apple = /iPad|iPhone|iPod/.test(nav?.userAgent || "") || (nav?.platform === "MacIntel" && nav?.maxTouchPoints > 1);
  return Boolean(apple && nav?.standalone !== true && !globalThis.matchMedia?.("(display-mode: standalone)")?.matches);
};

/* v5.7: индикатор офлайн-готовности — проверяем Cache API на ./apps/math/index.html. */
export async function probeMathOffline(cachesApi = globalThis.caches, base = globalThis.location?.href || "http://localhost/") {
  try {
    if (!cachesApi || typeof cachesApi.match !== "function") return false;
    const hit = await cachesApi.match(new URL(MATH_APP_PATH, base).href);
    return Boolean(hit);
  } catch { return false; }
}
export function extractMathAssets(html, base = "http://localhost/apps/math/index.html") {
  const out = new Set();
  const re = /(?:src|href)\s*=\s*["']([^"'#?]+\.(?:js|css|json|svg|png|woff2?))["']/gi;
  let m;
  while ((m = re.exec(String(html || "")))) {
    try { const u = new URL(m[1], base); if (u.origin === new URL(base).origin) out.add(u.href); } catch { /* пропускаем кривой адрес */ }
  }
  return [...out];
}
export async function saveMathOffline({ fetchFn = globalThis.fetch?.bind(globalThis), cachesApi = globalThis.caches, base = globalThis.location?.href || "http://localhost/" } = {}) {
  if (!fetchFn || !cachesApi) return false;
  const indexUrl = new URL(MATH_APP_PATH, base).href;
  const res = await fetchFn(indexUrl, { cache: "reload" });
  if (!res.ok) return false;
  const html = await res.clone().text();
  const cache = await cachesApi.open("ear-data-math-offline");
  await cache.put(indexUrl, res);
  for (const url of extractMathAssets(html, indexUrl)) {
    try { const r = await fetchFn(url); if (r.ok) await cache.put(url, r); } catch { /* ресурс догрузится при открытии */ }
  }
  return true;
}

const MATH_THEME_VARS = Object.freeze([
  "--bg", "--surface", "--surface-raised", "--text", "--muted",
  "--accent", "--accent-fill", "--on-accent", "--border", "--ai-ok",
  "--btn-glow", "--tab-glow", "--glow", "--glow-intensity",
  "--font-ui", "--font-book"
]);
const MATH_ALIASES = Object.freeze({
  "--paper": "var(--bg)", "--paper-2": "var(--surface)", "--ink": "var(--text)", "--ink-soft": "var(--muted)", "--line": "var(--border)", "--plate": "var(--surface-raised)",
  "--font-serif": "var(--font-book, Georgia, serif)", "--font-text": "var(--font-book, Georgia, serif)"
});

/* Собираем реальные значения CSS-переменных активной темы Хаба. */
export function collectThemeVars(style) {
  const out = {};
  if (!style || typeof style.getPropertyValue !== "function") return out;
  for (const name of MATH_THEME_VARS) {
    const value = String(style.getPropertyValue(name) || "").trim();
    if (value) out[name] = value;
  }
  return out;
}

/* v5.32: явный выбор «Галерея» / «Ночной зал» внутри книги сильнее
   палитры Хаба. Хост-токены применяются только к auto/без явной темы. */
export function mathUsesHostPalette(theme) {
  const value = String(theme || "");
  return value !== "light" && value !== "dark";
}

/* Чистая функция: по набору переменных строим CSS для iframe. */
export function buildMathThemeCss(vars = {}) {
  const lines = [];
  for (const [name, value] of Object.entries(vars || {})) {
    if (!/^--[a-z-]+$/.test(name)) continue;
    const safe = String(value).replace(/[;{}<>]/g, "").trim();
    if (safe) lines.push(`  ${name}: ${safe};`);
  }
  for (const [name, value] of Object.entries(MATH_ALIASES)) lines.push(`  ${name}: ${value};`);
  const scope = ':root:not([data-theme="light"]):not([data-theme="dark"]), :root[data-theme="auto"], :root[data-mode]:not([data-theme="light"]):not([data-theme="dark"])';
  const body = lines.length ? `${scope} {\n${lines.join("\n")}\n}` : "";
  return [
    body,
    "html, body { background: var(--paper, var(--bg, #121214)); color: var(--ink, var(--text, #f2f2f3)); }",
    "body { accent-color: var(--accent, #d8b45a); }",
    "a { color: var(--accent, #d8b45a); }",
    "::selection { background: var(--accent-fill, var(--accent, #d8b45a)); color: var(--on-accent, #111); }",
    /* v5.68: заголовки выносок Clayden читаются на всех палитрах и с исходным app.css из .zip. */
    ".callout h3, .callout h4 { color: color-mix(in srgb, var(--tone, var(--text)) 55%, var(--text)); }",
    /* v5.45 (TASK 7): нативные контролы iframe больше не «белые в темноте»:
       color-scheme следует режиму Хаба, а поля берут бумажную поверхность темы. */
    ':root[data-mode="dark"] { color-scheme: dark; }',
    ':root[data-mode="light"] { color-scheme: light; }',
    "input, select, textarea, button { color: var(--ink, var(--text, #f2f2f3)); background-color: var(--paper-2); border-color: var(--line, var(--border)); }",
    "input::placeholder, textarea::placeholder { color: var(--ink-soft, var(--muted)); opacity: 1; }",
    "input:focus-visible, select:focus-visible, textarea:focus-visible { outline: 2px solid var(--accent, #d8b45a); outline-offset: 2px; }"
  ].filter(Boolean).join("\n");
}

/* v5.82 (5.A): сообщение для iframe. CSS-инъекция работает только при
   доступе к contentDocument (same-origin). postMessage — запасной мост:
   книга сама вставит стиль по id MATH_THEME_STYLE_ID и переключит режим. */
export const MATH_THEME_MESSAGE = "hub:math-theme";
export function buildMathThemeMessage(vars = {}, mode = "light") {
  const css = buildMathThemeCss(vars);
  return {
    type: MATH_THEME_MESSAGE,
    styleId: MATH_THEME_STYLE_ID,
    mode: mode === "dark" ? "dark" : "light",
    css
  };
}

/* v5.82 (5.B): чистые правила моста Clayden влиты сюда: отдельный файл
   нарушил бы инвариант SHELL_PATHS (119 путей). */
/* v5.82 (5.B): мост «Clayden → MONOLITH».

   Книга живёт в iframe, словарь — в Хабе. Мост передаёт только то, что нужно
   словарю: слово или короткую фразу (1–5 слов), предложение-контекст и
   источник clayden. Никаких ключей, HTML и произвольных команд: каждое
   сообщение валидируется по типу и форме.

   Отдельные функции разбора нужны и тестам, и обеим сторонам моста — поэтому
   модуль чистый, без DOM на уровне импорта. */



export const CLAYDEN_WORD_MESSAGE = "hub:clayden-word";
export const CLAYDEN_ADD_MESSAGE = "hub:clayden-add";
export const CLAYDEN_TRANSLATE_MESSAGE = "hub:clayden-translate";
export const CLAYDEN_TRANSLATE_RESULT = "hub:clayden-translation";
export const CLAYDEN_AI_MESSAGE = "hub:clayden-ai";
export const CLAYDEN_SOURCE = "clayden";
export const CLAYDEN_MAX_PHRASE_WORDS = 5;

const WORD_RE = /[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu;

/* Выделение может прийти с лишними пробелами, переносами и знаками по краям.
   Берём только 1–5 слов, иначе это уже не словарная единица. */
export function normalizeClaydenPhrase(value) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  const words = text.match(WORD_RE) || [];
  if (!words.length || words.length > CLAYDEN_MAX_PHRASE_WORDS) return "";
  const phrase = text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "").trim();
  return phrase.length <= 80 ? phrase : "";
}

/* Контекст — предложение, в котором слово реально стоит. Окно центрируется
   вокруг слова, поэтому в подсказке не окажется фразы без цели. */
export function claydenContextFor(text, word) {
  const sentence = String(text ?? "").replace(/\s+/g, " ").trim();
  const target = normalizeWordKey(word);
  if (!sentence || !target) return "";
  return contextSnippet(sentence, target, { radius: 110, max: 280 }) || sentence.slice(0, 280);
}

export function buildClaydenWordMessage({ word = "", phrase = "", context = "", rect = null } = {}) {
  const surface = normalizeClaydenPhrase(phrase) || normalizeClaydenPhrase(word);
  if (!surface) return null;
  return {
    type: CLAYDEN_WORD_MESSAGE,
    source: CLAYDEN_SOURCE,
    word: surface,
    context: String(context ?? "").slice(0, 400),
    ...(rect && typeof rect === "object"
      ? { rect: { x: Number(rect.x) || 0, y: Number(rect.y) || 0, width: Number(rect.width) || 0, height: Number(rect.height) || 0 } }
      : {})
  };
}

/* Заявка «+ В словарь»: слово + контекст + источник. Проверяется на стороне
   хоста ещё раз — iframe не доверенная граница. */
export function parseClaydenAddMessage(raw) {
  if (!raw || typeof raw !== "object") return null;
  if (raw.type !== CLAYDEN_ADD_MESSAGE && raw.type !== CLAYDEN_WORD_MESSAGE) return null;
  if (raw.add !== true && raw.type !== CLAYDEN_ADD_MESSAGE) return null;
  const word = normalizeClaydenPhrase(raw.word || raw.phrase);
  if (!word) return null;
  return {
    word,
    context: String(raw.context ?? "").slice(0, 400),
    source: CLAYDEN_SOURCE,
    zipf: Number.isFinite(Number(raw.zipf)) ? Number(raw.zipf) : null
  };
}

/* Чистое добавление в единый Unknown Backlog: encounterCount растёт, known
   остаётся неприкосновенным. */
export function applyClaydenVocabAdd(store, payload, { now = Date.now() } = {}) {
  const parsed = parseClaydenAddMessage(payload && payload.type ? payload : { ...payload, type: CLAYDEN_ADD_MESSAGE });
  if (!parsed) return { store, added: false, reason: "invalid" };
  const result = addUnknownWord(store, {
    word: parsed.word,
    context: parsed.context,
    source: CLAYDEN_SOURCE,
    zipf: parsed.zipf,
    now
  });
  if (result.reason === "known") return { store: result.store, added: false, reason: "known", word: result.word };
  if (!result.created && result.reason !== "encounter") return { store: result.store, added: false, reason: result.reason, word: result.word };
  return { store: result.store, added: true, reason: result.reason, word: result.word };
}

export function buildClaydenTranslateRequest({ id = "", text = "", mode = "offline" } = {}) {
  const body = String(text ?? "").trim();
  if (!body) return null;
  return {
    type: mode === "ai" ? CLAYDEN_AI_MESSAGE : CLAYDEN_TRANSLATE_MESSAGE,
    requestId: String(id || "").slice(0, 64),
    source: CLAYDEN_SOURCE,
    text: body.slice(0, 300)
  };
}

export function parseClaydenTranslation(raw) {
  if (!raw || typeof raw !== "object") return null;
  if (raw.type !== CLAYDEN_TRANSLATE_RESULT) return null;
  const text = typeof raw.text === "string" ? raw.text.trim() : "";
  if (!text || text.length > 600) return null;
  return {
    requestId: String(raw.requestId || ""),
    text,
    mode: raw.mode === "ai" ? "ai" : "offline",
    pos: typeof raw.pos === "string" ? raw.pos.slice(0, 24) : ""
  };
}

/* Установка слушателя на стороне iframe: только сообщения родителя,
   только тот же origin, только известные типы. */
export function installClaydenBridge({ win = globalThis, onWord = null, onTranslate = null } = {}) {
  if (!win || typeof win.addEventListener !== "function") return () => {};
  const handler = event => {
    try {
      if (!win.parent || win.parent === win) return;
      if (event.source !== win.parent) return;
      const data = event.data;
      if (!data || typeof data !== "object") return;
      if (data.type === CLAYDEN_TRANSLATE_RESULT && typeof onTranslate === "function") onTranslate(parseClaydenTranslation(data));
      else if (data.type === CLAYDEN_WORD_MESSAGE && typeof onWord === "function") onWord(data);
    } catch { /* повреждённое сообщение игнорируем */ }
  };
  win.addEventListener("message", handler);
  return () => { try { win.removeEventListener("message", handler); } catch { /* уже снят */ } };
}

/* Валидация входящего слова на стороне хоста: тип, источник, длина, язык.
   Возвращает нормализованный объект или null. */
export function parseClaydenWordMessage(raw) {
  if (!raw || typeof raw !== "object" || raw.type !== CLAYDEN_WORD_MESSAGE) return null;
  if (raw.source && raw.source !== CLAYDEN_SOURCE) return null;
  const word = normalizeClaydenPhrase(raw.word);
  if (!word) return null;
  if (!lexText(word)) return null;
  return {
    word,
    context: String(raw.context ?? "").slice(0, 400),
    source: CLAYDEN_SOURCE,
    rect: raw.rect && typeof raw.rect === "object" ? raw.rect : null
  };
}

/* v5.82 (5.B): хост-сторона моста Clayden.

   iframe присылает слово/фразу и просит перевод или добавление в словарь.
   Отвечаем только своему iframe (event.source), без динамического исполнения кода и без вставки HTML.
   Перевод берём из уже обогащённых записей словаря, затем из глобального
   офлайн-переводчика Хаба, если он смонтирован. */
export function resolveClaydenTranslation(text, { storage = null, win = globalThis } = {}) {
  const key = normalizeWordKey(text);
  if (!key) return "";
  try {
    const hook = win && typeof win.hubTranslateWord === "function" ? win.hubTranslateWord : null;
    if (hook) {
      const value = hook(key);
      if (value && typeof value === "string") return value.slice(0, 600);
    }
  } catch { /* переводчик недоступен — идём в словарь */ }
  try {
    const store = loadVocabStore(storage);
    const record = store.known[key] || store.active[key] || store.unknown[key];
    const ru = String(record?.ru || "").trim();
    if (ru) return ru.slice(0, 600);
  } catch { /* хранилище закрыто */ }
  return "";
}

export function installClaydenHostBridge(frame, win = typeof window === "undefined" ? null : window) {
  if (!frame || !win || typeof win.addEventListener !== "function") return () => {};
  const send = payload => {
    try { frame.contentWindow?.postMessage(payload, "*"); } catch { /* iframe уже закрыт */ }
  };
  const handler = event => {
    try {
      if (!frame.contentWindow || event.source !== frame.contentWindow) return;
      const data = event.data;
      if (!data || typeof data !== "object") return;
      if (data.type === CLAYDEN_ADD_MESSAGE) {
        const payload = parseClaydenAddMessage(data);
        if (!payload) return;
        const before = loadVocabStore(win.localStorage);
        const result = applyClaydenVocabAdd(before, payload);
        /* v5.85 (P2-16): переполненное хранилище не должно выглядеть как успех. */
        const stored = saveVocabStore(result.store, win.localStorage) !== false;
        if (!stored) { try { win.earApp?.notify?.("Память устройства заполнена — освободите место или сделайте бэкап"); } catch { /* уведомление не критично */ } }
        try { win.dispatchEvent?.(new CustomEvent("hub:vocab-updated", { detail: { word: payload.word, source: "clayden" } })); } catch { /* нет CustomEvent */ }
        /* v5.84: мост Clayden будит частотную ротацию — слово уже попало в две базы. */
        try { win.dispatchEvent?.(new CustomEvent("hub:vocab-changed", { detail: { source: "clayden", word: payload.word } })); } catch { /* нет CustomEvent */ }
        send({ type: "hub:clayden-added", word: payload.word, added: stored && result.added, reason: stored ? result.reason : "quota" });
        return;
      }
      if (data.type === CLAYDEN_WORD_MESSAGE) { parseClaydenWordMessage(data); return; }
      if (data.type === CLAYDEN_TRANSLATE_MESSAGE || data.type === CLAYDEN_AI_MESSAGE) {
        const text = String(data.text || "").slice(0, 300);
        const requestId = String(data.requestId || "").slice(0, 64);
        if (!text) return;
        send({
          type: CLAYDEN_TRANSLATE_RESULT,
          requestId,
          text: resolveClaydenTranslation(text, { storage: win.localStorage, win }),
          mode: data.type === CLAYDEN_AI_MESSAGE ? "ai" : "offline"
        });
      }
    } catch { /* повреждённое сообщение не роняет книгу */ }
  };
  win.addEventListener("message", handler);
  return () => { try { win.removeEventListener("message", handler); } catch { /* уже снят */ } };
}

/* v5.82 (5.B): мост чтения Clayden живёт в Хабе, а не в самой книге.

   public/apps/clayden/ не коммитится: устройство ставит книгу из zip в Cache
   API, поэтому правки внутри её файлов потерялись бы при переустановке.
   Вместо этого после загрузки iframe мы аккуратно размечаем слова в его
   DOM (тот же origin), показываем карточку на токенах Хаба и общаемся с
   родителем через postMessage. Никакой вставки разметки: только createElement и
   textContent. */
export const CLAYDEN_WORD_STYLE_ID = "hub-clayden-word-bridge";
export const CLAYDEN_WORD_CSS = `
.clayden-word{cursor:pointer;border-radius:3px;text-decoration:underline;text-decoration-color:color-mix(in srgb,var(--accent,#b8860b) 45%,transparent);text-decoration-thickness:1px;text-underline-offset:2px}
.clayden-word:hover{background:color-mix(in srgb,var(--accent,#b8860b) 14%,transparent)}
.clayden-word:focus-visible{outline:2px solid var(--accent,#b8860b);outline-offset:2px}
.clayden-pop{position:fixed;z-index:60;width:min(300px,calc(100vw - 24px));padding:12px;border:1px solid var(--line,#d8d2c4);border-radius:12px;background:var(--plate,#fffdf7);color:var(--ink,#1b1b1b);box-shadow:0 12px 32px color-mix(in srgb,#000 22%,transparent);font-family:var(--font-text,Georgia,serif);font-size:15px;line-height:1.35}
.clayden-pop[hidden]{display:none}
.clayden-pop-head{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.clayden-pop-word{font-size:18px}
.clayden-pop-ipa{color:var(--ink-soft,#5c5648);font-size:13px}
.clayden-pop-close{margin-left:auto;min-width:32px;min-height:32px;border:1px solid var(--line,#d8d2c4);border-radius:8px;background:transparent;color:inherit;font-size:18px;cursor:pointer}
.clayden-pop-gloss{margin:8px 0;min-height:1.4em}
.clayden-pop-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.clayden-pop-actions .btn{min-height:44px;white-space:normal}
.clayden-pop-status{display:block;margin-top:8px;color:var(--ink-soft,#5c5648);font-size:13px;min-height:1em}
@media (max-width:420px){.clayden-pop-actions{grid-template-columns:1fr}}
`;

export function installClaydenReaderBridge(frame) {
  let doc = null;
  try { doc = frame?.contentDocument; } catch { doc = null; }
  const win = doc?.defaultView || null;
  if (!doc || !win || !doc.body || doc.getElementById(CLAYDEN_WORD_STYLE_ID)) return () => {};

  const style = doc.createElement("style");
  style.id = CLAYDEN_WORD_STYLE_ID;
  style.textContent = CLAYDEN_WORD_CSS;
  (doc.head || doc.documentElement).append(style);

  const WORD_RE = /[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu;
  const MAX_PHRASE_WORDS = 5;
  const make = (tag, props = {}, text = null) => {
    const node = doc.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value == null || value === false) continue;
      if (key === "class") node.className = value;
      else node.setAttribute(key, value === true ? "" : String(value));
    }
    if (text != null) node.textContent = String(text);
    return node;
  };
  const wordsIn = value => String(value || "").match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu) || [];
  const phrase = value => wordsIn(value).slice(0, MAX_PHRASE_WORDS + 1).join(" ");

  const send = payload => {
    try { win.parent?.postMessage(payload, "*"); } catch { /* родитель закрыт */ }
  };

  let pop = null;
  let seq = 0;

  const popover = () => {
    if (pop) return pop;
    const title = make("strong", { class: "clayden-pop-word" });
    const ipa = make("span", { class: "clayden-pop-ipa" });
    const gloss = make("p", { class: "clayden-pop-gloss" }, "Перевод…");
    const status = make("span", { class: "clayden-pop-status", "aria-live": "polite" });
    const speakBtn = make("button", { type: "button", class: "btn" }, "Произнести");
    speakBtn.addEventListener("click", () => {
      try {
        if (!win.speechSynthesis || typeof win.SpeechSynthesisUtterance !== "function") return;
        win.speechSynthesis.cancel();
        const utter = new win.SpeechSynthesisUtterance(title.textContent);
        utter.lang = "en-US"; utter.rate = 0.92;
        win.speechSynthesis.speak(utter);
      } catch { /* голос недоступен */ }
    });
    const aiBtn = make("button", { type: "button", class: "btn" }, "Точнее с ИИ");
    const addBtn = make("button", { type: "button", class: "btn" }, "+ В словарь");
    const closeBtn = make("button", { type: "button", class: "clayden-pop-close", "aria-label": "Закрыть" }, "×");
    closeBtn.addEventListener("click", () => { pop.hidden = true; });

    const request = ai => {
      seq += 1;
      pop.setAttribute("data-req", String(seq));
      status.textContent = ai ? "Уточняем у ИИ…" : "";
      send({ type: ai ? "hub:clayden-ai" : "hub:clayden-translate", requestId: String(seq), source: "clayden", text: title.textContent });
    };
    aiBtn.addEventListener("click", () => request(true));
    addBtn.addEventListener("click", () => {
      send({ type: "hub:clayden-add", add: true, source: "clayden", word: title.textContent, context: pop.getAttribute("data-context") || "" });
      status.textContent = "Добавляем…";
    });

    pop = make("aside", { class: "clayden-pop", role: "dialog", "aria-label": "Слово из Clayden", hidden: true });
    const head = make("div", { class: "clayden-pop-head" });
    head.append(title, ipa, closeBtn);
    const actions = make("div", { class: "clayden-pop-actions" });
    actions.append(speakBtn, aiBtn, addBtn);
    pop.append(head, gloss, actions, status);
    doc.body.append(pop);
    return pop;
  };

  const open = (word, context, rect) => {
    const clean = phrase(word);
    if (!clean || wordsIn(clean).length > MAX_PHRASE_WORDS) return;
    const node = popover();
    node.querySelector(".clayden-pop-word").textContent = clean;
    node.querySelector(".clayden-pop-gloss").textContent = "Перевод…";
    node.querySelector(".clayden-pop-status").textContent = "";
    node.setAttribute("data-context", String(context || "").slice(0, 400));
    node.hidden = false;
    const width = 300, height = 190;
    const x = Math.max(12, Math.min(rect?.left || 24, (win.innerWidth || 360) - width - 12));
    const y = Math.max(12, Math.min(rect?.bottom ? rect.bottom + 8 : 80, (win.innerHeight || 640) - height - 12));
    node.style.setProperty("left", x + "px");
    node.style.setProperty("top", y + "px");
    seq += 1;
    node.setAttribute("data-req", String(seq));
    send({ type: "hub:clayden-translate", requestId: String(seq), source: "clayden", text: clean });
  };

  const contextOf = node => {
    const host = node?.closest?.("p, li, .callout, section") || node;
    return String(host?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 400);
  };

  /* Разметка слов идемпотентна: после первого прохода в текстовых узлах не
     остаётся букв вне .clayden-word, поэтому наблюдатель не зацикливается. */
  const segment = () => {
    const roots = doc.querySelectorAll("#view p, #view li");
    for (const root of roots) {
      const context = String(root.textContent || "").slice(0, 400);
      const walker = doc.createTreeWalker(root, 4, null);
      const nodes = [];
      let current = walker.nextNode();
      while (current) {
        const parent = current.parentElement;
        const skip = !current.nodeValue || !/[\p{L}\p{N}]/u.test(current.nodeValue) ||
          (parent && (parent.closest(".clayden-word, .clayden-pop") || parent.tagName === "SCRIPT" || parent.tagName === "STYLE"));
        if (!skip) nodes.push({ node: current, context });
        current = walker.nextNode();
      }
      for (const item of nodes) {
        const source = item.node.nodeValue;
        const frag = doc.createDocumentFragment();
        let last = 0;
        const re = new RegExp(WORD_RE.source, "gu");
        let match = re.exec(source);
        while (match) {
          if (!match[0]) { re.lastIndex += 1; match = re.exec(source); continue; }
          if (match.index > last) frag.append(source.slice(last, match.index));
          const span = make("span", { class: "clayden-word", role: "button", tabindex: "0", "data-word": match[0], "data-context": item.context }, match[0]);
          frag.append(span);
          last = match.index + match[0].length;
          match = re.exec(source);
        }
        if (last < source.length) frag.append(source.slice(last));
        item.node.replaceWith(frag);
      }
    }
  };

  const onClick = event => {
    const wordNode = event.target?.closest?.(".clayden-word");
    if (!wordNode) return;
    let selected = "";
    try { selected = String(win.getSelection?.() || ""); } catch { selected = ""; }
    if (wordsIn(selected).length > 1) return;
    open(wordNode.getAttribute("data-word"), contextOf(wordNode), wordNode.getBoundingClientRect());
  };
  const onKey = event => {
    if (event.key === "Escape") { if (pop) pop.hidden = true; return; }
    const wordNode = event.target?.closest?.(".clayden-word");
    if (!wordNode) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      open(wordNode.getAttribute("data-word"), contextOf(wordNode), wordNode.getBoundingClientRect());
    }
  };
  const onSelect = event => {
    let selected = "";
    try { selected = String(win.getSelection?.() || ""); } catch { return; }
    const words = wordsIn(selected);
    if (!words.length || words.length > MAX_PHRASE_WORDS) return;
    if (!event.target?.closest?.("#view p, #view li, .callout")) return;
    let rect = null;
    try { rect = win.getSelection().getRangeAt(0).getBoundingClientRect(); } catch { rect = null; }
    open(words.join(" "), contextOf(event.target), rect);
  };
  const onMessage = event => {
    try {
      if (!win.parent || win.parent === win || event.source !== win.parent || !pop) return;
      const data = event.data;
      if (!data || typeof data !== "object") return;
      if (data.type === "hub:clayden-translation") {
        if (String(data.requestId) !== pop.getAttribute("data-req")) return;
        const text = typeof data.text === "string" ? data.text.trim() : "";
        pop.querySelector(".clayden-pop-gloss").textContent = text || "Офлайн-перевода нет — уточните у ИИ.";
        pop.querySelector(".clayden-pop-status").textContent = data.mode === "ai" ? "Ответ ИИ" : "";
      } else if (data.type === "hub:clayden-added") {
        pop.querySelector(".clayden-pop-status").textContent = data.added ? "Добавлено в словарь" : "Уже в словаре";
      }
    } catch { /* чужие сообщения игнорируем */ }
  };

  doc.addEventListener("click", onClick);
  doc.addEventListener("keydown", onKey);
  doc.addEventListener("mouseup", onSelect);
  win.addEventListener("message", onMessage);

  segment();
  let observer = null;
  let timer = 0;
  if (typeof win.MutationObserver === "function") {
    try {
      observer = new win.MutationObserver(() => {
        try { win.clearTimeout(timer); } catch { /* нет таймера */ }
        timer = win.setTimeout(() => { try { segment(); } catch { /* разметка не критична */ } }, 90);
      });
      observer.observe(doc.body, { childList: true, subtree: true });
    } catch { observer = null; }
  }

  return () => {
    try { doc.removeEventListener("click", onClick); } catch { /* уже снят */ }
    try { doc.removeEventListener("keydown", onKey); } catch { /* уже снят */ }
    try { doc.removeEventListener("mouseup", onSelect); } catch { /* уже снят */ }
    try { win.removeEventListener("message", onMessage); } catch { /* уже снят */ }
    try { observer?.disconnect(); } catch { /* уже отключён */ }
    try { win.clearTimeout(timer); } catch { /* нет таймера */ }
    try { pop?.remove(); } catch { /* уже удалён */ }
    try { style.remove(); } catch { /* уже удалён */ }
  };
}

/* Прогресс «Живой математики» живёт в localStorage с префиксом perelman. */
export function collectMathProgress(storage) {
  const out = {};
  const store = storage || (typeof localStorage === "undefined" ? null : localStorage);
  if (!store || typeof store.length !== "number") return out;
  for (let i = 0; i < store.length; i += 1) {
    const key = store.key(i);
    if (!key || !key.startsWith(MATH_LS_PREFIX)) continue;
    const value = store.getItem(key);
    if (typeof value === "string" && value.length <= 20000) out[key] = value;
  }
  return out;
}

/* v4.7: оценка прогресса «Живой математики» — число решённых/пройденных элементов в perelman.*. */
function mathLeafScore(value, depth = 0) {
  if (depth > 6 || value == null) return 0;
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : 0;
  if (value === true) return 1;
  if (Array.isArray(value)) return value.reduce((sum, item) => sum + mathLeafScore(item, depth + 1), 0);
  if (typeof value === "object") return Object.values(value).reduce((sum, item) => sum + mathLeafScore(item, depth + 1), 0);
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return 0;
    /* v5.80: статусы задач — слова, и решённая задача тоже прогресс. */
    if (trimmed === "solved") return 1;
    try { return mathLeafScore(JSON.parse(trimmed), depth + 1); } catch { return 0; }
  }
  return 0;
}

export function mathProgressScore(storage) {
  const progress = collectMathProgress(storage);
  let score = 0;
  for (const value of Object.values(progress)) score += mathLeafScore(value);
  return score;
}

export function emitMathActivity(target = typeof window === "undefined" ? null : window) {
  if (!target || typeof target.dispatchEvent !== "function" || typeof CustomEvent === "undefined") return false;
  target.dispatchEvent(new CustomEvent("hub:activity", { detail: { type: "math" } }));
  return true;
}

/* v4.4: слияние по максимуму/объединению, а не «локальное всегда главнее».
   v5.80: «Живая математика» хранит в localStorage JSON-строки, поэтому сначала
   разбираем их и объединяем по задачам и профилям. Раньше побеждала более длинная
   строка целиком, и решённые задачи с другого устройства пропадали. */
const MATH_STATUS_RANK = Object.freeze({ none: 0, solving: 1, peeked: 2, solved: 3 });
const MATH_DEFAULT_PROFILE_NAME = "Читатель";

function parseMathJson(text) {
  try { return { ok: true, value: JSON.parse(text) }; } catch { return { ok: false, value: null }; }
}

function mergeMathList(localList, remoteList) {
  const identity = item => (item && typeof item === "object" && item.id != null ? "id:" + item.id : "v:" + JSON.stringify(item));
  const out = new Map(localList.map(item => [identity(item), item]));
  for (const item of remoteList) {
    const key = identity(item);
    const mine = out.get(key);
    if (mine === undefined) { out.set(key, item); continue; }
    if (!mine || typeof mine !== "object") continue;
    /* Профиль по умолчанию на новом устройстве не должен стирать настроенный. */
    const untouched = mine.name === MATH_DEFAULT_PROFILE_NAME && item.name && item.name !== MATH_DEFAULT_PROFILE_NAME;
    out.set(key, untouched ? { ...mine, ...item } : { ...item, ...mine });
  }
  return [...out.values()];
}

function mergeMathValue(localValue, remoteValue) {
  if (localValue == null) return remoteValue;
  if (remoteValue == null) return localValue;
  if (typeof localValue === "number" && typeof remoteValue === "number") return Math.max(localValue, remoteValue);
  if (typeof localValue === "boolean" && typeof remoteValue === "boolean") return localValue || remoteValue;
  if (typeof localValue === "string" && typeof remoteValue === "string") {
    if (localValue === remoteValue) return localValue;
    if (localValue in MATH_STATUS_RANK && remoteValue in MATH_STATUS_RANK) {
      return MATH_STATUS_RANK[remoteValue] > MATH_STATUS_RANK[localValue] ? remoteValue : localValue;
    }
    const local = parseMathJson(localValue);
    const remote = parseMathJson(remoteValue);
    if (local.ok && remote.ok && local.value && remote.value && typeof local.value === "object" && typeof remote.value === "object") {
      const merged = JSON.stringify(mergeMathValue(local.value, remote.value));
      return merged === JSON.stringify(local.value) ? localValue : merged;
    }
    /* Настройки (тема, активный профиль, последняя страница) остаются местными. */
    return localValue;
  }
  if (Array.isArray(localValue) && Array.isArray(remoteValue)) return mergeMathList(localValue, remoteValue);
  if (typeof localValue === "object" && typeof remoteValue === "object") {
    const out = { ...remoteValue };
    for (const [key, value] of Object.entries(localValue)) out[key] = mergeMathValue(value, remoteValue[key]);
    return out;
  }
  return localValue;
}

export function mergeMathProgress(localProgress, remoteProgress) {
  const local = localProgress && typeof localProgress === "object" ? localProgress : {};
  const remote = remoteProgress && typeof remoteProgress === "object" ? remoteProgress : {};
  const merged = { ...remote };
  for (const [key, value] of Object.entries(local)) {
    if (!key.startsWith(MATH_LS_PREFIX)) continue;
    merged[key] = mergeMathValue(value, merged[key]);
  }
  return merged;
}

/* ---------- Бэкап на флешку: провайдер «math» ---------- */
export const MATH_BACKUP_ID = "math";
export const MATH_BACKUP_TYPE = "hub_math_backup";

export function exportMathBackup(storage) {
  return {
    type: MATH_BACKUP_TYPE,
    schema_version: "1.0",
    exported_at: new Date().toISOString(),
    progress: collectMathProgress(storage)
  };
}

export function importMathBackup(payload, storage) {
  const data = payload && typeof payload === "object" ? payload : null;
  if (!data || data.type !== MATH_BACKUP_TYPE) return { imported: 0, skipped: true };
  const progress = data.progress && typeof data.progress === "object" ? data.progress : {};
  /* v5.78: объединяем с локальным прогрессом, более полный не затирается. */
  const written = applyMathProgress(mergeMathProgress(collectMathProgress(storage), progress), storage);
  return { imported: written };
}

try { registerBackupProvider(MATH_BACKUP_ID, () => exportMathBackup(), payload => importMathBackup(payload)); }
catch { /* реестр бэкапа недоступен — математика продолжает работать локально */ }

/* ---------- v5.67: бэкап на флешку, провайдер «clayden» ---------- */
export const CLAYDEN_BACKUP_ID = "clayden";
export const CLAYDEN_BACKUP_TYPE = "hub_clayden_backup";
const CLAYDEN_VALUE_LIMIT = 2 * 1024 * 1024;

export function collectClaydenStorage(storage = defaultStorage()) {
  const out = {};
  if (!storage || typeof storage.length !== "number") return out;
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (!key || !key.startsWith(CLAYDEN_LS_PREFIX)) continue;
    const value = storage.getItem(key);
    if (typeof value === "string" && value.length <= CLAYDEN_VALUE_LIMIT) out[key] = value;
  }
  return out;
}

/* Восстановление не стирает то, что прочитано после создания архива:
   разделы и закладки объединяются, у заметок и позиции побеждает более свежая. */
function mergeClaydenRaw(key, localRaw, incomingRaw) {
  let local, incoming;
  try { local = JSON.parse(localRaw); } catch { return incomingRaw; }
  try { incoming = JSON.parse(incomingRaw); } catch { return localRaw; }
  if (!isRecord(incoming)) return localRaw;
  if (!isRecord(local)) return incomingRaw;
  const time = value => Number(value?.updatedAt || value?.ts) || 0;
  const newest = (mine, theirs) => {
    const out = { ...(isRecord(theirs) ? theirs : {}) };
    for (const [id, item] of Object.entries(isRecord(mine) ? mine : {})) {
      if (!(id in out) || time(item) >= time(out[id])) out[id] = item;
    }
    return out;
  };
  if (key === "clayden.progress.v1") {
    return JSON.stringify({ ...incoming, ...local, read: newest(local.read, incoming.read), problems: newest(local.problems, incoming.problems) });
  }
  if (key === "clayden.bookmarks.v1") {
    return JSON.stringify({ ...incoming, ...local, sections: newest(local.sections, incoming.sections), schemes: newest(local.schemes, incoming.schemes) });
  }
  if (key === "clayden.notes.v1") return JSON.stringify(newest(local, incoming));
  if (key === "clayden.last.v1") return time(incoming) > time(local) ? incomingRaw : localRaw;
  return localRaw;
}

export function exportClaydenBackup(storage) {
  return {
    type: CLAYDEN_BACKUP_TYPE,
    schema_version: "1.0",
    exported_at: new Date().toISOString(),
    entries: collectClaydenStorage(storage)
  };
}

export function importClaydenBackup(payload, storage = defaultStorage()) {
  if (payload?.type !== CLAYDEN_BACKUP_TYPE || !isRecord(payload.entries)) return { imported: 0, skipped: true };
  let written = 0;
  for (const [key, value] of Object.entries(payload.entries)) {
    if (!storage || !key.startsWith(CLAYDEN_LS_PREFIX) || typeof value !== "string" || value.length > CLAYDEN_VALUE_LIMIT) continue;
    try {
      const current = storage.getItem(key);
      storage.setItem(key, current == null ? value : mergeClaydenRaw(key, current, value));
      written += 1;
    } catch { /* квота — не критично */ }
  }
  return { imported: written };
}

try { registerBackupProvider("clayden", () => exportClaydenBackup(), payload => importClaydenBackup(payload)); }
catch { /* реестр бэкапа недоступен — книга продолжает работать локально */ }

export function applyMathProgress(progress, storage) {
  const store = storage || (typeof localStorage === "undefined" ? null : localStorage);
  if (!store) return 0;
  let written = 0;
  for (const [key, value] of Object.entries(progress || {})) {
    if (!key.startsWith(MATH_LS_PREFIX) || typeof value !== "string") continue;
    try { store.setItem(key, value); written += 1; } catch { /* квота — не критично */ }
  }
  return written;
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = String(value);
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (value === true) node.setAttribute(key, "");
    else node.setAttribute(key, String(value));
  }
  for (const child of children.flat(3)) {
    if (child == null || child === false) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

/* v4.2: миниатюрная геометрическая эмблема рядом с названием — в стиле активной темы. */
function buildMathEmblem() {
  const NS = "http://www.w3.org/2000/svg";
  const make = (name, attrs = {}) => {
    const node = document.createElementNS(NS, name);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    return node;
  };
  const root = make("svg", { viewBox: "0 0 24 24", class: "math-emblem", role: "presentation", "aria-hidden": "true", focusable: "false" });
  root.append(
    make("circle", { cx: 12, cy: 12, r: 10.5, class: "math-emblem-ring" }),
    make("path", { d: "M7 8.5 L12 17 L17 8.5", class: "math-emblem-glyph" }),
    make("line", { x1: 8.5, y1: 5.5, x2: 15.5, y2: 5.5, class: "math-emblem-glyph" })
  );
  return root;
}

let mounted = null;

async function appAvailable(path, fetchFn = globalThis.fetch?.bind(globalThis)) {
  try {
    const response = await fetchFn(path, { method: "GET", cache: "no-store" });
    if (!response.ok) return false;
    const type = (response.headers.get("content-type") || "").toLowerCase();
    if (type && !type.includes("html")) return false;
    const text = await response.text();
    return text.trim().length > 40;
  } catch {
    return false;
  }
}

export async function mount(container, ctx = {}) {
  unmount();
  const root = el("div", { class: "math-root" });
  root.style.display = "flex";
  root.style.flexDirection = "column";
  root.style.height = "100%";
  root.style.minHeight = "0";

  const bar = el("header", { class: "math-top" });
  const back = el("button", { type: "button", class: "math-btn math-back ui-home-btn", "aria-label": "На главный экран MONOLITH", title: "На главный экран" });
  const backIcon = createUiIcon("home", 20);
  if (backIcon) back.append(backIcon);
  back.addEventListener("click", () => { if (typeof ctx.close === "function") ctx.close(); });
  const toBooks = el("button", { type: "button", class: "math-btn math-books", "data-testid": "books-back", text: "← Книги" });
  const nav = el("div", { class: "math-nav" }, back, toBooks);

  const title = el("strong", { class: "math-title", text: "Интерактивные книги" });
  const titleWrap = el("div", { class: "math-title-wrap" }, buildMathEmblem(), title);
  const switches = INTERACTIVE_BOOKS.map(book => el("button", {
    type: "button", class: "math-switch-btn", "data-testid": book.switchTestId, "data-book": book.id,
    "aria-pressed": "false", text: book.short, onClick: () => { if (mounted?.book?.id !== book.id) void openBook(book.id); }
  }));
  const switcher = el("div", { class: "math-switch", role: "group", "aria-label": "Выбор книги" }, switches);

  const offline = el("button", { type: "button", class: "math-btn math-offline", "data-testid": "math-offline", text: "…", "aria-live": "polite" });
  offline.hidden = true;
  const reload = el("button", { type: "button", class: "math-btn math-reload", text: "↻", "aria-label": "Перезагрузить книгу" });
  const actions = el("div", { class: "math-actions" }, offline, reload);
  bar.append(nav, el("div", { class: "math-center" }, titleWrap, switcher), actions);

  const stage = el("div", { class: "math-stage" });
  root.append(bar, stage);
  container.replaceChildren(root);
  mounted = { root, stage, book: null, token: 0, download: null };
  const self = mounted;

  /* v4.7: рост perelman.* → hub:activity {type:"math"} (авто-отметка привычки). */
  let mathScore = 0;
  try { mathScore = mathProgressScore(); } catch { mathScore = 0; }
  const onMathStorage = event => {
    if (event && event.key && !String(event.key).startsWith(MATH_LS_PREFIX)) return;
    let next = mathScore;
    try { next = mathProgressScore(); } catch { return; }
    if (next > mathScore) emitMathActivity();
    mathScore = next;
  };
  if (typeof window !== "undefined") window.addEventListener("storage", onMathStorage);
  const mathPoll = typeof setInterval === "function" ? setInterval(onMathStorage, 15000) : 0;
  mounted.stopActivity = () => { if (typeof window !== "undefined") window.removeEventListener("storage", onMathStorage); if (mathPoll) clearInterval(mathPoll); };

  /* ---- облако ---- */
  const signedCloud = () => {
    const cloud = ctx.hub?.cloud;
    if (!cloud || typeof cloud.status !== "function") return null;
    return cloud.status()?.status === "signed" ? cloud : null;
  };

  /* Прогресс «Живой математики»: тянем облако один раз, локальное не затираем. */
  const syncMath = async mode => {
    try {
      const cloud = signedCloud();
      if (!cloud) return;
      if (mode === "pull") {
        /* v5.43 (AUDIT-W3): не «докидываем отсутствующее», а сливаем прогресс,
           иначе облако и локальная копия расходились по разным ключам. */
        const remote = (await cloud.pull("math"))?.progress || {};
        const local = collectMathProgress();
        applyMathProgress(mergeMathProgress(local, remote));
      }
      /* v5.12: не пишем в Firestore напрямую — только через очередь и общий merge. */
      const progress = collectMathProgress();
      if (Object.keys(progress).length) {
        const queued = cloud.enqueue("math", { progress, updatedAt: Date.now() });
        if (queued?.ok) await cloud.flush();
      }
    } catch { /* синхронизация прогресса не блокирует книгу */ }
  };

  /* v5.67: Clayden — тот же порядок «забрать → слить → отправить». Сборка перед
     отправкой синхронная, поэтому правка успевает встать в очередь и из pagehide. */
  let claydenSent = "";
  const syncClayden = async mode => {
    try {
      const cloud = signedCloud();
      if (!cloud) return;
      if (mode === "pull") {
        const remote = await cloud.pull(CLAYDEN_SYNC_SECTION);
        if (remote) await applyPulledSections({ clayden: remote });
      }
      const payload = collectClaydenSection();
      if (!payload || payload.progress === claydenSent) return;
      const queued = cloud.enqueue(CLAYDEN_SYNC_SECTION, payload);
      if (queued?.ok) { claydenSent = payload.progress; await cloud.flush(); }
    } catch { /* синхронизация не блокирует чтение */ }
  };

  const watchClayden = () => {
    let timer = 0;
    const push = () => { clearTimeout(timer); timer = 0; void syncClayden("push"); };
    const onStorage = event => {
      if (!timer && String(event?.key || "").startsWith(CLAYDEN_LS_PREFIX)) timer = setTimeout(push, CLAYDEN_PUSH_DELAY_MS);
    };
    const onHidden = () => { if (document.visibilityState === "hidden") push(); };
    window.addEventListener("storage", onStorage);
    window.addEventListener("blur", push);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("blur", push);
      document.removeEventListener("visibilitychange", onHidden);
    };
  };

  const flush = () => {
    const id = self.book?.id;
    if (id === "clayden") void syncClayden("push");
    else if (id === "perelman") void syncMath("push");
  };
  try { window.addEventListener("pagehide", flush); } catch { /* среда без window */ }
  /* v5.43 (AUDIT-W3): pagehide снимается в unmount(), иначе висящий flush. */
  mounted.stopMath = () => { try { window.removeEventListener("pagehide", flush); } catch { /* уже снят */ } };

  /* ---- тема ---- */
  const paintThemeInto = frame => {
    try {
      const doc = frame.contentDocument;
      if (!doc || !doc.head) return false;
      const style = getComputedStyle(document.documentElement);
      const vars = collectThemeVars(style);
      const mode = document.documentElement.dataset.mode === "dark" ? "dark" : "light";
      const css = buildMathThemeCss(vars);
      if (!css) return false;
      let node = doc.getElementById(MATH_THEME_STYLE_ID);
      if (!node) {
        node = doc.createElement("style");
        node.id = MATH_THEME_STYLE_ID;
        doc.head.append(node);
      }
      node.textContent = css;
      /* v5.82 (5.A): палитра Хаба — единственный источник цвета. Режим
         День/Ночь передаём атрибутом и сообщением; тему «auto» книга ставит
         сама при встраивании и при получении hub:math-theme. */
      try {
        if (doc.documentElement.dataset.mode !== mode) doc.documentElement.dataset.mode = mode;
      } catch { /* доступ к iframe может быть закрыт */ }
      try {
        frame.contentWindow?.postMessage(buildMathThemeMessage(vars, mode), "*");
      } catch { /* postMessage недоступен — CSS уже применён напрямую */ }
      return true;
    } catch { return false; }
  };

  let themeObserver = null;
  const watchTheme = frame => {
    try { themeObserver?.disconnect(); } catch { /* нет наблюдателя */ }
    try {
      themeObserver = new MutationObserver(() => { paintThemeInto(frame); });
      themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme", "data-mode"] });
      /* v5.43 (AUDIT-W3): наблюдатель живёт на mounted и снимается в unmount(). */
      if (mounted) mounted.stopTheme = () => { try { themeObserver?.disconnect(); } catch { /* уже отключён */ } };
    } catch { themeObserver = null; }
  };

  /* ---- офлайн ---- */
  const panel = el("section", { class: "math-dl", "data-testid": "clayden-offline-panel", role: "dialog", "aria-label": "Clayden без сети" });
  const panelState = el("p", { class: "math-dl-state", "aria-live": "polite" });
  const panelBar = el("progress", { class: "math-dl-bar", max: "1", value: "0" });
  const saveTexts = el("button", { type: "button", class: "math-btn", "data-testid": "clayden-save-texts", text: "Тексты всех глав · ~5 МБ" });
  const saveFull = el("button", { type: "button", class: "math-btn", "data-testid": "clayden-save-full", text: "Главы и все схемы · ~63 МБ" });
  const cancel = el("button", { type: "button", class: "math-btn", "data-testid": "clayden-save-cancel", text: "Отменить загрузку" });
  const reinstall = el("button", { type: "button", class: "math-btn", "data-testid": "clayden-zip-reinstall", text: "Переустановить из .zip" });
  const clearCache = el("button", { type: "button", class: "math-btn", "data-testid": "clayden-cache-clear", text: "Очистить кэш (63 МБ)" });
  const clearYes = el("button", { type: "button", class: "math-btn", "data-testid": "clayden-cache-confirm", text: "Да, удалить" });
  const clearNo = el("button", { type: "button", class: "math-btn", "data-testid": "clayden-cache-keep", text: "Оставить" });
  const confirmClear = el("div", { class: "math-dl-confirm", role: "group", "aria-label": "Подтверждение очистки" },
    el("p", { class: "math-dl-state", text: "Удалить книгу с этого устройства? Прогресс, закладки и заметки сохранятся." }), clearYes, clearNo);
  confirmClear.hidden = true;
  const panelNote = el("p", { class: "math-dl-note" });
  const closePanel = el("button", { type: "button", class: "math-btn", "data-testid": "clayden-save-close", text: "Закрыть" });
  panel.append(
    el("h2", { class: "math-dl-title", text: "Clayden без сети" }),
    panelNote,
    panelState, panelBar,
    el("div", { class: "math-dl-actions" }, saveTexts, saveFull, cancel, reinstall, clearCache, confirmClear, closePanel)
  );

  const PHASE_LABEL = { shell: "Оболочка книги", texts: "Тексты глав", images: "Схемы" };
  const paintDownload = () => {
    const task = self.download;
    saveTexts.hidden = Boolean(task);
    saveFull.hidden = Boolean(task);
    reinstall.hidden = Boolean(task);
    clearCache.hidden = Boolean(task) || !confirmClear.hidden;
    cancel.hidden = !task;
    panelBar.hidden = !task;
    if (!task) return;
    panelBar.max = Math.max(1, task.total);
    panelBar.value = task.done;
    panelState.textContent = (PHASE_LABEL[task.phase] || "Подготовка") + ": " + task.done + " из " + task.total;
    if (self.book?.id === "clayden") {
      offline.hidden = false; offline.disabled = false; offline.dataset.state = "busy";
      offline.textContent = Math.floor(100 * task.done / Math.max(1, task.total)) + "%";
    }
  };

  const paintOffline = async () => {
    const id = self.book?.id;
    if (!id) { offline.hidden = true; return; }
    const installed = self.book.installed;
    let level = "none", info = null;
    if (id === "clayden") {
      info = await describeClaydenOffline();
      level = info.level;
    } else if (await probeMathOffline()) level = "full";
    if (mounted !== self || self.book?.id !== id) return;
    if (id === "clayden" && self.download) { paintDownload(); return; }
    const ready = level === "full";
    offline.hidden = installed === false && level === "none";
    offline.dataset.state = ready ? "ready" : "idle";
    offline.textContent = ready ? "Офлайн" : "Скачать";
    offline.disabled = ready && id === "perelman";
    offline.setAttribute("aria-label", ready ? "Книга сохранена для работы без сети" : "Скачать книгу для работы без сети");
    if (info) {
      paintDownload();
      clearCache.hidden = level === "none" || !confirmClear.hidden;
      let fromZip = false;
      try { fromZip = Boolean(defaultStorage()?.getItem?.(CLAYDEN_INSTALL_LS)); } catch { fromZip = false; }
      panelNote.textContent = fromZip
        ? "Книга установлена из .zip и хранится только на этом устройстве."
        : "Открытые главы и схемы сохраняются сами. Здесь можно скачать книгу заранее.";
      saveTexts.hidden = level === "texts" || ready;
      saveFull.hidden = ready;
      panelState.textContent = ready ? "Скачано всё: тексты и схемы."
        : level === "texts" ? "Тексты всех глав скачаны. Схемы — только из открытых глав."
          : info.chaptersTotal ? "Сохранено глав: " + info.chaptersCached + " из " + info.chaptersTotal + "."
            : "Пока ничего не скачано.";
    }
  };

  const startDownload = async mode => {
    if (self.download) return;
    const controller = new AbortController();
    self.download = { controller, phase: "shell", done: 0, total: 0 };
    paintDownload();
    const result = await saveClaydenOffline({
      mode, signal: controller.signal,
      onProgress: state => { if (self.download) { Object.assign(self.download, state); if (mounted === self) paintDownload(); } }
    });
    self.download = null;
    if (mounted !== self) return;
    await paintOffline();
    if (result.ok) ctx.notify?.(mode === "full" ? "Clayden скачан целиком: тексты и схемы." : "Тексты всех глав Clayden доступны без сети.");
    else if (result.reason === "cancelled") ctx.notify?.("Загрузка остановлена. Уже скачанное сохранено.");
    else if (result.reason === "quota") ctx.notify?.("Не хватает места в хранилище браузера.");
    else ctx.notify?.("Не удалось скачать: проверьте сеть и повторите.");
  };

  saveTexts.addEventListener("click", () => { void startDownload("texts"); });
  saveFull.addEventListener("click", () => { void startDownload("full"); });
  cancel.addEventListener("click", () => { self.download?.controller.abort(); });
  const askClear = asking => {
    confirmClear.hidden = !asking;
    clearCache.hidden = asking;
    (asking ? clearNo : clearCache).focus?.();
  };
  clearCache.addEventListener("click", () => askClear(true));
  clearNo.addEventListener("click", () => askClear(false));
  clearYes.addEventListener("click", async () => {
    confirmClear.hidden = true;
    await clearClaydenOfflineCache();
    ctx.notify?.("Кэш Clayden очищен. Прогресс и заметки сохранены.");
    if (mounted === self && self.book?.id === "clayden") await openBook("clayden");
  });
  reinstall.addEventListener("click", () => {
    closeBook();
    self.book = { id: "clayden", frame: null, installed: true, stop: null };
    paintBar();
    /* click() синхронно внутри жеста — иначе iOS не откроет выбор файла. */
    showInstallCard({ reinstall: true }).choose();
  });
  closePanel.addEventListener("click", () => { panel.remove(); offline.focus(); });

  offline.addEventListener("click", async () => {
    if (self.book?.id === "clayden") {
      if (panel.isConnected) { panel.remove(); return; }
      confirmClear.hidden = true;
      stage.append(panel);
      await paintOffline();
      closePanel.focus();
      return;
    }
    offline.disabled = true; offline.textContent = "Сохраняю…";
    let ok = false;
    try { ok = await saveMathOffline(); } catch { ok = false; }
    await paintOffline();
    ctx.notify?.(ok ? "Живая математика сохранена для работы без сети." : "Не удалось сохранить: проверьте сеть.");
  });

  /* ---- книги ---- */
  const showHint = book => {
    stage.replaceChildren(el("div", { class: "math-hint" },
      el("p", { class: "math-hint-title", text: "«" + book.title + "» пока недоступна" }),
      el("p", { text: "Эта книга ещё не установлена на устройстве. Остальные разделы работают как обычно, а прогресс сохранится, когда книга появится." }),
      el("p", { class: "math-hint-meta", text: "Администратору: сборку нужно положить в " + book.folder + "." })
    ));
  };

  /* ---- установка из .zip ---- */
  const showInstallCard = ({ reinstall: again = false } = {}) => {
    offline.hidden = true;
    const input = el("input", { type: "file", accept: ".zip,application/zip", "data-testid": "clayden-zip-input" });
    input.hidden = true;
    const choose = () => { input.value = ""; input.click(); };
    const pick = el("button", { type: "button", class: "math-btn math-setup-cta", "data-testid": "clayden-zip-import", text: "Установить из .zip", onClick: choose });
    const status = el("p", { class: "math-setup-status", "aria-live": "polite" });
    const meter = el("progress", { class: "math-dl-bar", max: "1", value: "0", "aria-label": "Ход установки" });
    const stop = el("button", { type: "button", class: "math-btn", "data-testid": "clayden-zip-cancel", text: "Отмена" });
    const progress = el("div", { class: "math-setup-progress", "data-testid": "clayden-zip-progress" }, status, meter, stop,
      el("p", { class: "math-setup-meta", text: "Не закрывайте MONOLITH, пока идёт установка." }));
    const failure = el("p", { class: "math-setup-error", role: "alert" });
    failure.hidden = true;
    const back = again ? el("button", { type: "button", class: "math-btn", "data-testid": "clayden-zip-back", text: "Вернуться к книге", onClick: () => { void openBook("clayden"); } }) : null;
    const card = el("div", { class: "math-setup", "data-testid": "clayden-install-card" },
      el("div", { class: "math-setup-body" },
        el("span", { class: "math-card-glyph", "aria-hidden": "true", text: resolveInteractiveBook("clayden").glyph }),
        el("h2", { class: "math-setup-title", text: resolveInteractiveBook("clayden").title }),
        el("p", { class: "math-setup-text", text: "Книга хранится локально на устройстве (не загружается в публичный GitHub). Выберите архив clayden_app_ready.zip — она распакуется в офлайн-кэш и сохранится между обновлениями." }),
        inAppleBrowserTab() ? el("p", { class: "math-setup-meta", "data-testid": "clayden-ios-hint", text: "Вы открыли MONOLITH в Safari. Сначала добавьте его на экран «Домой» и установите книгу там: у значка своё хранилище, а в обычной вкладке Safari может удалить данные после недели без посещений." }) : null,
        pick, input, progress, failure, back));
    stage.replaceChildren(card);

    const fmt = value => Number(value).toLocaleString("ru-RU");
    const paint = () => {
      const task = installTask;
      progress.hidden = !task;
      pick.hidden = Boolean(task);
      if (back) back.hidden = Boolean(task);
      if (!task) return;
      meter.max = Math.max(1, task.total);
      meter.value = task.done;
      status.textContent = task.total ? "Устанавливаю Clayden: " + fmt(task.done) + " / " + fmt(task.total) + "…" : "Читаю архив…";
    };
    /* Последний показанный экран получает итог: уведомление ровно одно. */
    const follow = task => {
      task.listener = () => { if (card.isConnected) paint(); };
      task.onDone = result => {
        if (!result.ok) { if (card.isConnected) paint(); ctx.notify?.("Установка Clayden отменена."); return; }
        ctx.notify?.("Clayden установлен офлайн (" + chaptersLabel(result.chaptersCount) + ")");
        if (mounted?.book?.id === "clayden") void mounted.openBook("clayden");
        else if (mounted && !mounted.book) mounted.showPicker();
      };
      task.onFail = error => {
        if (!card.isConnected) { ctx.notify?.(error.message); return; }
        paint();
        failure.textContent = error.message;
        failure.hidden = false;
      };
      paint();
    };
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (!file) return;
      failure.hidden = true;
      follow(startClaydenInstall(file));
    });
    stop.addEventListener("click", () => { installTask?.controller.abort(); status.textContent = "Останавливаю…"; });
    if (installTask) follow(installTask); else paint();
    return { choose };
  };

  /* Файлы на месте, но страницу ещё не ведёт Service Worker — iframe получил бы 404. */
  const showReload = () => {
    offline.hidden = true;
    stage.replaceChildren(el("div", { class: "math-hint" },
      el("p", { class: "math-hint-title", text: "Книга установлена" }),
      el("p", { text: "Чтобы открыть её из офлайн-кэша, перезапустите MONOLITH." }),
      el("button", { type: "button", class: "math-btn", "data-testid": "clayden-reload-app", text: "Перезапустить", onClick: () => { globalThis.location?.reload?.(); } })
    ));
  };

  const renderFrame = book => {
    const frame = el("iframe", {
      class: "math-frame",
      src: book.path,
      title: book.title,
      "data-book": book.id,
      loading: "eager",
      allow: book.allow,
      sandbox: book.sandbox,
      referrerpolicy: "no-referrer"
    });
    frame.style.width = "100%";
    frame.style.border = "0";
    frame.style.display = "block";
    frame.style.flex = "1 1 auto";
    frame.style.background = "var(--bg)";
    /* v4.4 (P0-2.4): сначала fallback на svh/старые браузеры, затем точный dvh. */
    frame.style.height = "calc(100vh - " + MATH_TOP_HEIGHT + "px)";
    frame.style.height = "calc(100svh - " + MATH_TOP_HEIGHT + "px)";
    frame.style.height = "calc(100dvh - " + MATH_TOP_HEIGHT + "px)";
    let stopClayden = null;
    let stopClaydenReader = null;
    frame.addEventListener("load", () => {
      paintThemeInto(frame);
      watchTheme(frame);
      if (book.id === "clayden") {
        try { stopClayden?.(); stopClaydenReader?.(); } catch { /* прошлый мост уже снят */ }
        stopClayden = installClaydenHostBridge(frame);
        stopClaydenReader = installClaydenReaderBridge(frame);
      }
    });
    if (mounted) mounted.stopClayden = () => {
      try { stopClayden?.(); stopClaydenReader?.(); } catch { /* моста не было */ }
    };
    stage.replaceChildren(frame);
    return frame;
  };

  /* Перед уходом из книги: дать ей дописать заметку и позицию, затем отправить. */
  const closeBook = () => {
    const current = self.book;
    self.token += 1;
    if (!current) return;
    if (current.id === "clayden" && current.frame) {
      try {
        current.frame.contentDocument?.activeElement?.blur?.();
        const view = current.frame.contentWindow;
        view.dispatchEvent(new view.Event("pagehide"));
      } catch { /* книга ещё не загрузилась */ }
    }
    if (current.frame) {
      flush();
      current.frame.setAttribute("src", "about:blank");
    }
    current.stop?.();
    try { self.stopTheme?.(); } catch { /* тема уже отключена */ }
    self.book = null;
    panel.remove();
  };
  mounted.closeBook = closeBook;

  const paintBar = () => {
    const id = self.book?.id || "";
    root.dataset.view = id ? "book" : "picker";
    toBooks.hidden = !id;
    switcher.hidden = !id;
    titleWrap.hidden = Boolean(id);
    reload.hidden = !id;
    if (!id) offline.hidden = true;
    for (const button of switches) button.setAttribute("aria-pressed", String(button.dataset.book === id));
  };

  const openBook = async id => {
    const book = resolveInteractiveBook(id);
    closeBook();
    const token = self.token;
    const stale = () => mounted !== self || self.token !== token;
    self.book = { id: book.id, frame: null, installed: null, stop: null };
    writeActiveBook(book.id);
    paintBar();
    offline.hidden = true;
    stage.replaceChildren(el("p", { class: "math-loading", text: "Открываем книгу…" }));
    const isClayden = book.id === "clayden";
    if (isClayden && installTask) { self.book.installed = false; showInstallCard(); return; }
    const installed = isClayden ? await probeClaydenOffline() : await appAvailable(book.path);
    if (stale()) return;
    self.book.installed = installed;
    if (isClayden && !installed) { showInstallCard(); return; }
    if (isClayden && !(await appAvailable(book.path))) {
      if (!stale()) showReload();
      return;
    }
    if (stale()) return;
    if (installed) {
      if (book.id === "clayden") await syncClayden("pull");
      else await syncMath("pull");
      if (stale()) return;
      self.book.frame = renderFrame(book);
      if (book.id === "clayden") self.book.stop = watchClayden();
    } else showHint(book);
    await paintOffline();
  };

  const showPicker = () => {
    closeBook();
    paintBar();
    const last = readActiveBook();
    const cards = INTERACTIVE_BOOKS.map(book => el("button", {
      type: "button", class: "math-card", "data-testid": book.pickTestId, "data-book": book.id,
      onClick: () => { void openBook(book.id); }
    },
      el("span", { class: "math-card-glyph", "aria-hidden": "true", text: book.glyph }),
      el("span", { class: "math-card-body" },
        el("strong", { class: "math-card-title", text: book.title }),
        el("span", { class: "math-card-author", text: book.author }),
        el("span", { class: "math-card-progress", text: interactiveBookPreview(book.id) }),
        book.id === last ? el("span", { class: "math-card-last", text: "Открывали в прошлый раз" }) : null
      )
    ));
    const picker = el("div", { class: "math-picker", "data-testid": "books-picker" },
      el("p", { class: "math-picker-kicker", text: "Выберите книгу" }),
      el("div", { class: "math-picker-grid" }, cards));
    stage.replaceChildren(picker);
    void probeClaydenOffline().then(ready => {
      if ((ready && !installTask) || !picker.isConnected) return;
      cards.find(card => card.dataset.book === "clayden")?.querySelector(".math-card-body")?.append(el("span", {
        class: "math-card-badge", "data-testid": "clayden-need-zip", text: installTask ? "Идёт установка…" : "Нужен .zip книги"
      }));
    });
  };
  /* Итог фоновой установки может прийти в заново открытый раздел. */
  mounted.openBook = openBook;
  mounted.showPicker = showPicker;

  toBooks.addEventListener("click", showPicker);
  reload.addEventListener("click", () => { if (self.book) void openBook(self.book.id); });

  const requested = findBook(ctx.launchTab);
  if (requested) await openBook(requested.id);
  else showPicker();

  return () => { unmount(); };
}

export function unmount() {
  if (!mounted) return;
  try { mounted.closeBook?.(); } catch { /* книга уже закрыта */ }
  const frame = mounted.stage.querySelector("iframe");
  if (frame) frame.setAttribute("src", "about:blank");
  try { mounted.download?.controller.abort(); } catch { /* загрузки нет */ }
  try { mounted.observer?.disconnect?.(); } catch { /* наблюдателя нет */ }
  try { mounted.stopActivity?.(); } catch { /* слушатель уже снят */ }
  try { mounted.stopTheme?.(); } catch { /* тема уже отключена */ }
  try { mounted.stopMath?.(); } catch { /* pagehide уже снят */ }
  mounted.root.remove();
  mounted = null;
}
