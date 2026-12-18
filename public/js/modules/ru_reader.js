/* v4.2 Life Hub: модуль «📚 Книги RU» — спокойная читалка и аудиоплеер русских книг.
   Без словарей, без SRS и без учебных заметок: только чтение, слушание и «Fun Facts».
   Чистое ядро (parseFb2Chapters, buildRuFunFactsPrompt, normalizeGenre, chapterShortLabel)
   не трогает DOM. Разметка — только createElement/textContent. */

import { registerBackupProvider } from "../backup_usb.js";

export const RU_DB_NAME = "hub_ru_reader_db";
export const RU_DB_VERSION = 1;
export const RU_PREFS_LS = "hub_ru_reader_prefs_v1";
export const RU_SHELF_LS = "hub_ru_shelf_v1";
export const RU_PROGRESS_LS = "hub_ru_progress_v1";
export const RU_BOOKMARKS_LS = "hub_ru_bookmarks_v1";
export const RU_QUOTES_LS = "hub_ru_quotes_v1";
export const RU_BACKUP_ID = "ru_reader";
export const RU_BACKUP_TYPE = "hub_ru_reader_backup";
export const RU_FONTS = Object.freeze(["serif", "antiqua", "georgia", "sans", "grotesk", "mono"]);
export const RU_FONT_LABELS = Object.freeze({
  serif: "Антиква", antiqua: "Классика", georgia: "Джорджия", sans: "Гротеск", grotesk: "Узкий гротеск", mono: "Моноширина"
});
export const RU_SURFACES = Object.freeze(["theme", "paper", "night"]);
export const RU_GENRES = Object.freeze([
  { id: "nonfiction", label: "Научпоп" },
  { id: "fiction", label: "Художественная" },
  { id: "history", label: "История и биография" }
]);

/* ---------- Чистое ядро ---------- */

const ENTITIES = Object.freeze({ amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " });

function decodeEntities(text) {
  return String(text ?? "").replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, body) => {
    if (body[0] === "#") {
      const isHex = body[1] === "x" || body[1] === "X";
      const code = parseInt(isHex ? body.slice(2) : body.slice(1), isHex ? 16 : 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    }
    const key = body.toLowerCase();
    return Object.prototype.hasOwnProperty.call(ENTITIES, key) ? ENTITIES[key] : "";
  });
}

function stripTags(text) {
  return decodeEntities(String(text ?? "").replace(/<[^>]*>/g, " "))
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

/* FB2 → главы. Разбор регулярный и безопасный: скрипты внутри файла не исполняются. */
export function parseFb2Chapters(xmlText) {
  const xml = String(xmlText ?? "");
  if (!xml.trim()) return [];
  const bodyMatch = xml.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  const body = bodyMatch ? bodyMatch[1] : xml;
  const pieces = body.split(/<section\b[^>]*>/i).slice(1);
  const chapters = [];
  for (const piece of pieces) {
    const safe = piece.replace(/<section\b[^>]*>[\s\S]*$/i, "");
    const titleMatch = safe.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? stripTags(titleMatch[1]).replace(/\n+/g, " · ") : "";
    const withoutTitle = titleMatch ? safe.replace(titleMatch[0], "") : safe;
    const paragraphs = [];
    const pRe = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
    let match;
    while ((match = pRe.exec(withoutTitle))) {
      const clean = stripTags(match[1]);
      if (clean) paragraphs.push(clean);
    }
    const text = paragraphs.length ? paragraphs.join("\n\n") : stripTags(withoutTitle);
    if (!text.trim()) continue;
    chapters.push({
      id: "ch-" + (chapters.length + 1),
      title: title || "Глава " + (chapters.length + 1),
      text
    });
  }
  if (!chapters.length) {
    const text = stripTags(body);
    if (text.trim()) chapters.push({ id: "ch-1", title: "Глава 1", text });
  }
  return chapters;
}

export function normalizeGenre(value) {
  const raw = String(value ?? "").trim().toLowerCase();
  if (!raw) return "nonfiction";
  const direct = RU_GENRES.find(genre => genre.id === raw);
  if (direct) return direct.id;
  const byLabel = RU_GENRES.find(genre => genre.label.toLowerCase() === raw);
  if (byLabel) return byLabel.id;
  if (/науч|нонфик|nonfic/.test(raw)) return "nonfiction";
  if (/истор|биограф|history/.test(raw)) return "history";
  if (/худож|роман|fiction/.test(raw)) return "fiction";
  return "nonfiction";
}

export function genreLabel(value) {
  const id = normalizeGenre(value);
  const found = RU_GENRES.find(genre => genre.id === id);
  return found ? found.label : RU_GENRES[0].label;
}

/* «Fun Facts»: три жанровых сценария, у художественной — жёсткий запрет спойлеров. */
export function buildRuFunFactsPrompt(genre, bookTitle, chapterTitle, excerpt) {
  const id = normalizeGenre(genre);
  const book = String(bookTitle ?? "").trim().slice(0, 160) || "Без названия";
  const chapter = String(chapterTitle ?? "").trim().slice(0, 160) || "Глава";
  const fragment = String(excerpt ?? "").replace(/\s+/g, " ").trim().slice(0, 3200);
  const base = [
    "Ты внимательный русскоязычный литературный редактор и популяризатор.",
    "Пиши по-русски, спокойно и по делу, без воды и без выдуманных фактов."
  ];
  let task;
  if (id === "fiction") {
    task = [
      "Жанр: художественная литература. Дай исторический и бытовой контекст эпохи, реальные места и отсылки.",
      "Дополнительно составь «Бесспойлерная карта персонажей»: кто есть кто, без раскрытия сюжета.",
      "ЖЁСТКОЕ ПРАВИЛО: тебе передан ТОЛЬКО фрагмент до текущей позиции читателя.",
      "Категорически запрещены спойлеры: не упоминай события, развязки и судьбы героев за пределами фрагмента.",
      "Если для ответа нужен сюжет дальше — так и скажи: «Дальше без спойлеров не рассказать»."
    ].join(" ");
  } else if (id === "history") {
    task = [
      "Жанр: история и биография. Дай хронологию ключевых дат, справки по реальным историческим лицам и географии.",
      "Отделяй документально подтверждённое от версий и гипотез, называй источник, если он есть."
    ].join(" ");
  } else {
    task = [
      "Жанр: научпоп. Глубоко раскрой тезисы фрагмента, проверь факты и добавь, что показали исследования после выхода книги.",
      "Если тезис устарел — честно скажи об этом и объясни, что изменилось."
    ].join(" ");
  }
  return {
    genre: id,
    system: base.concat(task).join(" "),
    user: ["Книга: " + book, "Глава: " + chapter, "Фрагмент: " + fragment].join("\n")
  };
}

/* «Гл. 2 ▾» — компактный ярлык главы для тесной шапки. */
export function chapterShortLabel(title, index = 0, lang = "ru") {
  const raw = String(title ?? "").replace(/\s+/g, " ").trim();
  const prefix = lang === "en" ? "Ch. " : "Гл. ";
  const num = raw.match(/(?:глава|гл\.?|chapter|part|часть)\s*([0-9]{1,3})/i);
  if (num) return prefix + num[1];
  const roman = raw.match(/^([IVXLC]{1,6})\.?\s/);
  if (roman) return prefix + roman[1];
  if (/пролог|prologue/i.test(raw)) return lang === "en" ? "Prologue" : "Пролог";
  if (/эпилог|epilogue/i.test(raw)) return lang === "en" ? "Epilogue" : "Эпилог";
  const bare = raw.match(/^([0-9]{1,3})\b/);
  if (bare) return prefix + bare[1];
  if (!raw) return prefix + String(Number(index) + 1 || 1);
  if (raw.length <= 8) return raw;
  return raw.slice(0, 7).trimEnd() + "…";
}

export function splitRuParagraphs(text) {
  return String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/)
    .map(part => part.trim())
    .filter(Boolean);
}

/* ---------- Демо-книга (собственный текст, без чужих прав) ---------- */
export const RU_DEMO_BOOK = Object.freeze({
  id: "ru-demo",
  title: "Тихие страницы",
  author: "Демо-книга Life Hub",
  genre: "fiction",
  chapters: [
    {
      id: "ch-1", title: "Глава 1",
      text: "Дом стоял на краю посёлка, там, где дорога заканчивалась и начиналось поле.\n\nКаждое утро старик открывал ставни и слушал, как шумит ветер в сухой траве. Он не любил громких слов и длинных разговоров: ему хватало звука шагов по половицам и запаха чая.\n\nВ тот день на крыльце появился мальчик с тетрадью и карандашом. Он спросил, правда ли, что в этом доме живут книги."
    },
    {
      id: "ch-2", title: "Глава 2",
      text: "Старик кивнул и провёл гостя в комнату, где стены были заняты полками.\n\n— Книги не любят спешки, — сказал он. — С ними надо сидеть так, будто у тебя впереди целая зима.\n\nМальчик сел у окна и открыл тетрадь. Свет падал на страницу ровно, и буквы казались ему маленькими окнами в другие дома."
    }
  ]
});

/* ---------- Хранилище ---------- */
function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch { return fallback; }
}

function writeJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; }
  catch { return false; }
}

function readPrefs() {
  const raw = readJson(RU_PREFS_LS, {});
  const prefs = raw && typeof raw === "object" ? raw : {};
  return {
    font: RU_FONTS.includes(prefs.font) ? prefs.font : "serif",
    size: Math.min(26, Math.max(15, Number(prefs.size) || 18)),
    lineHeight: Math.min(2, Math.max(1.3, Number(prefs.lineHeight) || 1.6)),
    margins: ["narrow", "medium", "wide"].includes(prefs.margins) ? prefs.margins : "medium",
    align: prefs.align === "justify" ? "justify" : "left",
    indent: prefs.indent === true,
    surface: RU_SURFACES.includes(prefs.surface) ? prefs.surface : "theme",
    mode: prefs.mode === "listen" ? "listen" : "read",
    rate: Math.min(2, Math.max(0.75, Number(prefs.rate) || 1)),
    sleepMinutes: Number(prefs.sleepMinutes) || 0
  };
}

function writePrefs(patch) {
  const next = { ...readPrefs(), ...patch };
  writeJson(RU_PREFS_LS, next);
  return next;
}

function openDb() {
  return new Promise((resolve, reject) => {
    let request;
    try { request = indexedDB.open(RU_DB_NAME, RU_DB_VERSION); }
    catch (error) { reject(error); return; }
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of ["shelf", "chapters", "positions", "bookmarks", "fantasy_cache"]) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("IndexedDB недоступна"));
  });
}

async function idbPut(store, value) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).put(value);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error("Запись не удалась"));
  });
}

async function idbAll(store) {
  try {
    const db = await openDb();
    return await new Promise(resolve => {
      const tx = db.transaction(store, "readonly");
      const request = tx.objectStore(store).getAll();
      request.onsuccess = () => resolve(Array.isArray(request.result) ? request.result : []);
      request.onerror = () => resolve([]);
    });
  } catch { return []; }
}

function readShelf() {
  const raw = readJson(RU_SHELF_LS, null);
  const books = raw && Array.isArray(raw.books) ? raw.books.filter(book => book && typeof book === "object" && Array.isArray(book.chapters)) : [];
  if (!books.length) return [{ ...RU_DEMO_BOOK, chapters: RU_DEMO_BOOK.chapters.map(chapter => ({ ...chapter })) }];
  return books;
}

function writeShelf(books) {
  writeJson(RU_SHELF_LS, { version: 1, books });
}

/* ---------- Бэкап ---------- */
export async function exportRuReaderBackup() {
  return {
    type: RU_BACKUP_TYPE,
    schema_version: "1.0",
    exported_at: new Date().toISOString(),
    prefs: readPrefs(),
    shelf: readShelf(),
    progress: readJson(RU_PROGRESS_LS, {}),
    bookmarks: readJson(RU_BOOKMARKS_LS, []),
    quotes: readJson(RU_QUOTES_LS, [])
  };
}

export async function importRuReaderBackup(payload) {
  const data = payload && typeof payload === "object" ? payload : null;
  if (!data || data.type !== RU_BACKUP_TYPE) return { books: 0, skipped: true };
  const books = Array.isArray(data.shelf) ? data.shelf.filter(book => book && Array.isArray(book.chapters)) : [];
  if (books.length) writeShelf(books);
  if (data.prefs && typeof data.prefs === "object") writeJson(RU_PREFS_LS, data.prefs);
  if (data.progress && typeof data.progress === "object") writeJson(RU_PROGRESS_LS, data.progress);
  if (Array.isArray(data.bookmarks)) writeJson(RU_BOOKMARKS_LS, data.bookmarks);
  if (Array.isArray(data.quotes)) writeJson(RU_QUOTES_LS, data.quotes);
  return { books: books.length, skipped: false };
}

try { registerBackupProvider(RU_BACKUP_ID, exportRuReaderBackup, importRuReaderBackup); }
catch { /* реестр бэкапа недоступен — ридер работает локально */ }

/* ---------- UI ---------- */
/* ---------- OPFS: изолированное хранилище книг ru_books/ ---------- */
export const RU_OPFS_DIR = "ru_books";

async function opfsRoot() {
  try {
    if (!navigator.storage?.getDirectory) return null;
    return await navigator.storage.getDirectory();
  } catch { return null; }
}

export async function saveRuBookFile(bookId, fileName, blob) {
  const root = await opfsRoot();
  if (!root) return "";
  try {
    const dir = await root.getDirectoryHandle(RU_OPFS_DIR, { create: true });
    const bookDir = await dir.getDirectoryHandle(String(bookId), { create: true });
    const handle = await bookDir.getFileHandle(String(fileName), { create: true });
    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
    return `${RU_OPFS_DIR}/${bookId}/${fileName}`;
  } catch { return ""; }
}

export async function readRuBookBlob(bookId, fileName) {
  const root = await opfsRoot();
  if (!root) return null;
  try {
    const dir = await root.getDirectoryHandle(RU_OPFS_DIR, { create: false });
    const bookDir = await dir.getDirectoryHandle(String(bookId), { create: false });
    const handle = await bookDir.getFileHandle(String(fileName), { create: false });
    return await handle.getFile();
  } catch { return null; }
}

/* ---------- Минимальный ZIP-ридер: аудиокниги приходят архивами ---------- */
async function readZipDirectory(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  let eocd = -1;
  const floor = Math.max(0, bytes.length - 66000);
  for (let i = bytes.length - 22; i >= floor; i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return { entries: [], bytes, view };
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  const entries = [];
  for (let i = 0; i < count; i++) {
    if (offset + 46 > bytes.length || view.getUint32(offset, true) !== 0x02014b50) break;
    const method = view.getUint16(offset + 10, true);
    const compSize = view.getUint32(offset + 20, true);
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLen));
    entries.push({ name, method, compSize, localOffset });
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return { entries, bytes, view };
}

async function extractZipEntry(buffer, entry) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const off = entry.localOffset;
  if (off + 30 > bytes.length || view.getUint32(off, true) !== 0x04034b50) return null;
  const nameLen = view.getUint16(off + 26, true);
  const extraLen = view.getUint16(off + 28, true);
  const start = off + 30 + nameLen + extraLen;
  const end = Math.min(bytes.length, start + entry.compSize);
  const raw = bytes.subarray(start, end);
  if (entry.method === 0) return new Blob([raw]);
  if (entry.method === 8 && typeof DecompressionStream === "function") {
    try {
      const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      return await new Response(stream).blob();
    } catch { return null; }
  }
  return null;
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = String(value);
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key === "style" && typeof value === "object") Object.assign(node.style, value);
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

let mounted = null;

export async function mount(container, ctx = {}) {
  unmount();
  const notify = typeof ctx.notify === "function" ? ctx.notify : () => {};
  const root = el("div", { class: "rur-root" });
  let prefs = readPrefs();
  let shelf = readShelf();
  let book = shelf[0];
  let chapterIndex = 0;
  let view = "read";
  let searchTerm = "";
  let playing = false;
  let sleepUntil = 0;
  const bookmarks = readJson(RU_BOOKMARKS_LS, []);
  let marks = Array.isArray(bookmarks) ? bookmarks : [];

  const chapter = () => book?.chapters?.[chapterIndex] || { title: "Глава", text: "" };
  const applyPrefs = () => {
    root.dataset.surface = prefs.surface;
    root.dataset.font = prefs.font;
    root.style.setProperty("--rur-size", prefs.size + "px");
    root.style.setProperty("--rur-leading", String(prefs.lineHeight));
    root.dataset.margins = prefs.margins;
    root.dataset.align = prefs.align;
    root.dataset.indent = prefs.indent ? "on" : "off";
  };

  function header() {
    const bar = el("header", { class: "rur-top" });
    const back = el("button", { type: "button", class: "rur-btn rur-back", text: "← Хаб", "aria-label": "Вернуться в Хаб" });
    back.addEventListener("click", () => { if (typeof ctx.close === "function") ctx.close(); });
    const toc = el("button", { type: "button", class: "rur-btn rur-chapter-label", "data-testid": "rur-chapter", text: chapterShortLabel(chapter().title, chapterIndex) + " ▾", "aria-label": "Оглавление книги" });
    toc.addEventListener("click", openToc);
    const modes = el("div", { class: "rur-modes", role: "radiogroup", "aria-label": "Режим" });
    for (const [id, label] of [["read", "Читать"], ["listen", "Слушать"]]) {
      const btn = el("button", { type: "button", class: "rur-mode", role: "radio", "aria-checked": String(view === id), "data-testid": "rur-mode-" + id, text: label });
      if (view === id) btn.classList.add("is-active");
      btn.addEventListener("click", () => { view = id; prefs = writePrefs({ mode: id }); paint(); });
      modes.append(btn);
    }
    const facts = el("button", { type: "button", class: "rur-btn rur-facts", "data-testid": "rur-facts", text: "✦", "aria-label": "Fun Facts о главе" });
    facts.addEventListener("click", openItems);
    const settings = el("button", { type: "button", class: "rur-btn", "data-testid": "rur-settings", text: "⚙️", "aria-label": "Настройки чтения" });
    settings.addEventListener("click", openSettings);
    bar.append(back, toc, modes, facts, settings);
    return bar;
  }

  function readView() {
    const wrap = el("div", { class: "rur-read", "data-testid": "rur-read" });
    const head = el("div", { class: "rur-read-head" });
    head.append(
      el("h1", { class: "rur-book-title", text: book.title }),
      el("p", { class: "rur-book-meta", text: (book.author || "") + " · " + genreLabel(book.genre) })
    );
    wrap.append(head);

    const tools = el("div", { class: "rur-read-tools" });
    const search = el("input", { type: "search", class: "rur-search", placeholder: "Поиск по главе", "aria-label": "Поиск по главе", "data-testid": "rur-search" });
    search.value = searchTerm;
    search.addEventListener("input", () => { searchTerm = search.value; paintText(); });
    const mark = el("button", { type: "button", class: "rur-btn rur-mark", "data-testid": "rur-bookmark", text: "◈ Закладка" });
    mark.addEventListener("click", () => {
      marks = marks.filter(item => !(item.bookId === book.id && item.chapterId === chapter().id));
      marks.unshift({ id: "bm-" + Date.now().toString(36), bookId: book.id, chapterId: chapter().id, title: chapter().title, at: Date.now() });
      writeJson(RU_BOOKMARKS_LS, marks);
      notify("Закладка сохранена.");
    });
    tools.append(search, mark);
    wrap.append(tools);

    const body = el("article", { class: "rur-text", "data-testid": "rur-text", lang: "ru" });
    body.id = "rur-text-body";
    wrap.append(body);
    paintText(body);
    return wrap;
  }

  function paintText(target) {
    const body = target || root.querySelector("#rur-text-body");
    if (!body) return;
    body.replaceChildren();
    const paragraphs = splitRuParagraphs(chapter().text);
    const needle = searchTerm.trim().toLowerCase();
    if (needle) {
      const found = paragraphs.filter(part => part.toLowerCase().includes(needle));
      if (!found.length) body.append(el("p", { class: "rur-muted", text: "В этой главе ничего не найдено." }));
      for (const part of found) body.append(el("p", { class: "rur-para is-hit" }, highlight(part, needle)));
      return;
    }
    for (const part of paragraphs) body.append(el("p", { class: "rur-para", text: part }));
  }

  function highlight(text, needle) {
    const frag = document.createDocumentFragment();
    const lower = text.toLowerCase();
    let index = 0;
    let at = lower.indexOf(needle);
    while (at >= 0) {
      if (at > index) frag.append(document.createTextNode(text.slice(index, at)));
      frag.append(el("mark", { class: "rur-hit", text: text.slice(at, at + needle.length) }));
      index = at + needle.length;
      at = lower.indexOf(needle, index);
    }
    if (index < text.length) frag.append(document.createTextNode(text.slice(index)));
    return frag;
  }

  function listenView() {
    const wrap = el("div", { class: "rur-listen", "data-testid": "rur-listen" });
    const card = el("section", { class: "rur-player" });
    const current = chapter();
    card.append(
      el("p", { class: "rur-player-kicker", text: "Слушать · " + book.title }),
      el("h2", { class: "rur-player-chapter", text: current.title }),
      el("p", { class: "rur-player-author", text: book.author || "" })
    );

    const hasAudio = Boolean(current.audio);
    const audio = hasAudio ? document.createElement("audio") : null;
    if (audio) {
      audio.preload = "metadata";
      audio.hidden = true;
      audio.playbackRate = Number(prefs.rate) || 1;
      void (async () => {
        const blob = await readRuBookBlob(book.id, current.audio);
        if (blob && audio.isConnected) audio.src = URL.createObjectURL(blob);
      })();
    }

    const progress = el("p", { class: "rur-muted", text: hasAudio ? "Загрузка аудио…" : "Текстовая озвучка через речь устройства." });
    const controls = el("div", { class: "rur-player-controls" });
    const rewind = el("button", { type: "button", class: "rur-btn", "data-testid": "rur-rewind", text: "−15 с", "aria-label": "Назад 15 секунд" });
    /* v4.3: иконка Play — настоящий SVG с оптическим сдвигом +2px, а не текстовый глиф. */
    const playGlyph = isPlaying => {
      const node = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      node.setAttribute("viewBox", "0 0 24 24");
      node.setAttribute("width", "22");
      node.setAttribute("height", "22");
      node.setAttribute("aria-hidden", "true");
      node.setAttribute("focusable", "false");
      node.setAttribute("class", "rur-play-glyph");
      if (isPlaying) {
        for (const x of [7.5, 13.5]) {
          const bar = document.createElementNS("http://www.w3.org/2000/svg", "rect");
          bar.setAttribute("x", String(x)); bar.setAttribute("y", "5");
          bar.setAttribute("width", "3"); bar.setAttribute("height", "14");
          bar.setAttribute("rx", "1"); bar.setAttribute("fill", "currentColor");
          node.append(bar);
        }
      } else {
        const tri = document.createElementNS("http://www.w3.org/2000/svg", "path");
        tri.setAttribute("d", "M8 5.2v13.6c0 .9 1 1.4 1.7.9l10-6.8a1 1 0 0 0 0-1.7l-10-6.8c-.7-.5-1.7 0-1.7.8Z");
        tri.setAttribute("fill", "currentColor");
        node.append(tri);
      }
      return node;
    };
    const paintPlay = () => {
      play.replaceChildren(playGlyph(playing));
      play.setAttribute("aria-label", playing ? "Пауза" : "Слушать");
      play.dataset.playing = String(playing);
    };
    const play = el("button", { type: "button", class: "rur-play", "data-testid": "rur-play", "aria-label": playing ? "Пауза" : "Слушать" });
    paintPlay();
    const forward = el("button", { type: "button", class: "rur-btn", "data-testid": "rur-forward", text: "+15 с", "aria-label": "Вперёд 15 секунд" });

    const formatTime = seconds => {
      const total = Math.max(0, Math.round(Number(seconds) || 0));
      return Math.floor(total / 60) + ":" + String(total % 60).padStart(2, "0");
    };
    const paintProgress = () => {
      if (!audio || !Number.isFinite(audio.duration)) return;
      progress.textContent = `${formatTime(audio.currentTime)} / ${formatTime(audio.duration)} · ${current.title}`;
    };

    const tts = () => {
      const synth = window.speechSynthesis;
      if (!synth) { notify("Речь устройства недоступна."); return null; }
      const utterance = new SpeechSynthesisUtterance(current.text || current.title);
      utterance.lang = "ru-RU";
      utterance.rate = Number(prefs.rate) || 1;
      return utterance;
    };

    play.addEventListener("click", () => {
      playing = !playing;
      paintPlay();
      if (audio) {
        if (playing) void audio.play().catch(() => notify("Аудио не воспроизвелось."));
        else audio.pause();
      } else {
        const synth = window.speechSynthesis;
        if (!synth) return;
        if (playing) { const utterance = tts(); if (utterance) { synth.cancel(); synth.speak(utterance); } }
        else synth.cancel();
      }
      if (playing && prefs.sleepMinutes) sleepUntil = Date.now() + prefs.sleepMinutes * 60000;
    });
    rewind.addEventListener("click", () => {
      if (audio) { audio.currentTime = Math.max(0, audio.currentTime - 15); paintProgress(); return; }
      notify("−15 секунд доступны для аудиокниг.");
    });
    forward.addEventListener("click", () => {
      if (audio) { audio.currentTime = Math.min(Number.isFinite(audio.duration) ? audio.duration : audio.currentTime + 15, audio.currentTime + 15); paintProgress(); return; }
      notify("+15 секунд доступны для аудиокниг.");
    });
    controls.append(rewind, play, forward);
    card.append(controls, progress);

    const rateRow = el("div", { class: "rur-rate" });
    rateRow.append(el("span", { class: "rur-rate-label", text: "Скорость" }));
    for (const rate of [0.75, 1, 1.25, 1.5, 2]) {
      const btn = el("button", { type: "button", class: "rur-chip", "data-testid": "rur-rate-" + String(rate).replace(".", "_"), text: rate + "×" });
      if (Math.abs(rate - prefs.rate) < 0.01) btn.classList.add("is-active");
      btn.addEventListener("click", () => {
        prefs = writePrefs({ rate });
        if (audio) audio.playbackRate = rate;
        paint();
      });
      rateRow.append(btn);
    }
    card.append(rateRow);

    const sleepRow = el("div", { class: "rur-rate" });
    sleepRow.append(el("span", { class: "rur-rate-label", text: "Таймер сна" }));
    for (const [value, label] of [[0, "Выкл"], [10, "10 мин"], [15, "15 мин"], [30, "30 мин"], [45, "45 мин"]]) {
      const btn = el("button", { type: "button", class: "rur-chip", text: label });
      if (Number(prefs.sleepMinutes) === value) btn.classList.add("is-active");
      btn.addEventListener("click", () => { prefs = writePrefs({ sleepMinutes: value }); paint(); });
      sleepRow.append(btn);
    }
    card.append(sleepRow);

    const bookmarkBtn = el("button", { type: "button", class: "rur-btn", text: "🔖 Закладка по времени", "aria-label": "Сохранить закладку по времени" });
    bookmarkBtn.addEventListener("click", () => {
      const at = audio ? audio.currentTime : 0;
      const list = readJson(RU_BOOKMARKS_LS, []);
      const items = Array.isArray(list) ? list : [];
      items.unshift({ id: "bm-" + Date.now().toString(36), bookId: book.id, chapter: chapterIndex, title: current.title, at, date: new Date().toISOString() });
      writeJson(RU_BOOKMARKS_LS, items.slice(0, 300));
      notify("Закладка сохранена: " + formatTime(at));
    });
    card.append(bookmarkBtn);

    if (audio) {
      audio.addEventListener("timeupdate", paintProgress);
      audio.addEventListener("loadedmetadata", paintProgress);
      audio.addEventListener("error", () => { progress.textContent = "Аудио этой главы недоступно офлайн."; });
      card.append(audio);
      if ("mediaSession" in navigator) {
        try {
          navigator.mediaSession.metadata = new MediaMetadata({ title: current.title, artist: book.author || book.title, album: book.title });
          navigator.mediaSession.setActionHandler("seekbackward", () => { audio.currentTime = Math.max(0, audio.currentTime - 15); });
          navigator.mediaSession.setActionHandler("seekforward", () => { audio.currentTime += 15; });
        } catch { /* Media Session не критична */ }
      }
    }

    const note = el("p", { class: "rur-muted", text: hasAudio
      ? "Аудио главы хранится в OPFS (ru_books/) и воспроизводится офлайн. Кнопки −15/+15 секунд, скорость и таймер сна работают локально."
      : "У этой книги нет аудиофайла: глава читается речью устройства. Импортируйте .mp3, .m4b или .zip с аудиокнигой на Полке RU." });
    wrap.append(card, note);
    return wrap;
  }

  async function importAudioFiles(files, dialog) {
    const list = Array.from(files || []).filter(file => /\.(mp3|m4b|audio)$/i.test(file.name) || /^audio\//i.test(file.type));
    if (!list.length) { notify("Выберите аудиофайлы .mp3 или .m4b."); return; }
    list.sort((a, b) => a.name.localeCompare(b.name, "ru"));
    const bookId = "ru-" + Date.now().toString(36);
    const chapters = [];
    let saved = 0;
    for (let index = 0; index < list.length; index++) {
      const file = list[index];
      const stored = await saveRuBookFile(bookId, file.name, file);
      if (stored) saved += 1;
      chapters.push({
        id: `${bookId}-ch-${index + 1}`,
        title: file.name.replace(/\.[^.]+$/, "").slice(0, 90) || `Глава ${index + 1}`,
        text: "",
        audio: file.name
      });
    }
    const imported = {
      id: bookId,
      title: (list[0].name.split(" - ")[0] || "Аудиокнига").replace(/\.[^.]+$/, "").slice(0, 90),
      author: "Аудиокнига",
      genre: "fiction",
      chapters
    };
    shelf = [imported, ...shelf];
    writeShelf(shelf);
    book = imported;
    chapterIndex = 0;
    view = "listen";
    dialog?.close();
    paint();
    notify(saved ? `Аудиокнига добавлена: ${saved} файл(ов) в ru_books/.` : "Файлы не удалось сохранить в OPFS — аудио будет недоступно после перезагрузки.");
  }

  async function importZipBook(file, dialog) {
    try {
      const buffer = await file.arrayBuffer();
      const { entries } = await readZipDirectory(buffer);
      const audioEntries = entries.filter(entry => /\.(mp3|m4b)$/i.test(entry.name) && !/__MACOSX/i.test(entry.name));
      if (audioEntries.length) {
        const bookId = "ru-" + Date.now().toString(36);
        const chapters = [];
        for (let index = 0; index < audioEntries.length; index++) {
          const entry = audioEntries[index];
          const blob = await extractZipEntry(buffer, entry);
          const base = entry.name.split("/").pop() || `Глава ${index + 1}`;
          if (blob) await saveRuBookFile(bookId, base, blob);
          chapters.push({ id: `${bookId}-ch-${index + 1}`, title: base.replace(/\.[^.]+$/, "").slice(0, 90), text: "", audio: base });
        }
        const imported = {
          id: bookId,
          title: file.name.replace(/\.[^.]+$/, "").slice(0, 90),
          author: "Аудиокнига",
          genre: "fiction",
          chapters
        };
        shelf = [imported, ...shelf];
        writeShelf(shelf);
        book = imported;
        chapterIndex = 0;
        view = "listen";
        dialog?.close();
        paint();
        notify(`Аудиокнига из архива: ${chapters.length} глав(ы).`);
        return;
      }
      const textEntry = entries.find(entry => /\.(fb2|txt)$/i.test(entry.name) && !/__MACOSX/i.test(entry.name));
      if (!textEntry) { notify("В архиве нет ни аудио .mp3/.m4b, ни текста .fb2/.txt."); return; }
      const blob = await extractZipEntry(buffer, textEntry);
      if (!blob) { notify("Не удалось распаковать архив."); return; }
      const pseudo = { name: textEntry.name.split("/").pop(), text: () => blob.text() };
      await importTextBook(pseudo, dialog);
    } catch (error) {
      notify("Архив не разобран: " + (error?.message || "ошибка"));
    }
  }

  function paint() {
    applyPrefs();
    root.replaceChildren(header(), view === "listen" ? listenView() : readView());
  }

  function openToc() {
    const dialog = el("dialog", { class: "rur-dialog", "aria-label": "Оглавление" });
    const head = el("div", { class: "rur-dialog-head" });
    const close = el("button", { type: "button", text: "Закрыть" });
    close.addEventListener("click", () => dialog.close());
    head.append(el("h2", { text: "Оглавление" }), close);
    const shelfBtn = el("button", { type: "button", class: "rur-shelf-btn", "data-testid": "rur-shelf", text: "📚 Полка книг (сменить книгу)" });
    shelfBtn.addEventListener("click", () => { dialog.close(); openShelf(); });
    const list = el("div", { class: "rur-toc-list" });
    book.chapters.forEach((item, index) => {
      const btn = el("button", { type: "button", class: "rur-toc-item" });
      if (index === chapterIndex) btn.classList.add("is-active");
      btn.append(el("span", { class: "rur-toc-num", text: String(index + 1) }), el("span", { class: "rur-toc-title", text: item.title }));
      btn.addEventListener("click", () => { chapterIndex = index; dialog.close(); paint(); });
      list.append(btn);
    });
    dialog.append(head, shelfBtn, list);
    document.body.append(dialog);
    dialog.addEventListener("close", () => dialog.remove());
    dialog.showModal();
  }

  function openShelf() {
    const dialog = el("dialog", { class: "rur-dialog", "aria-label": "Полка книг RU" });
    const head = el("div", { class: "rur-dialog-head" });
    const close = el("button", { type: "button", text: "Закрыть" });
    close.addEventListener("click", () => dialog.close());
    head.append(el("h2", { text: "Полка книг RU" }), close);
    const list = el("div", { class: "rur-shelf-list", "data-testid": "rur-shelf-list" });
    for (const item of shelf) {
      const card = el("button", { type: "button", class: "rur-shelf-item" });
      if (item.id === book.id) card.classList.add("is-active");
      card.append(
        el("strong", { class: "rur-shelf-title", text: item.title }),
        el("span", { class: "rur-shelf-author", text: (item.author || "") + " · " + genreLabel(item.genre) }),
        el("span", { class: "rur-shelf-count", text: item.chapters.length + " гл." })
      );
      card.addEventListener("click", () => { book = item; chapterIndex = 0; dialog.close(); paint(); });
      list.append(card);
    }
    const importRow = el("div", { class: "rur-shelf-actions" });
    const fileInput = el("input", { type: "file", accept: ".txt,.fb2,.epub,.mp3,.m4b,.zip", multiple: true, hidden: true, "data-testid": "rur-file" });
    const importBtn = el("button", { type: "button", class: "rur-btn", "data-testid": "rur-import", text: "＋ Импорт книги" });
    importBtn.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", async () => {
      const files = Array.from(fileInput.files || []);
      if (!files.length) return;
      const audioOnly = files.every(file => /\.(mp3|m4b)$/i.test(file.name));
      if (audioOnly) { await importAudioFiles(files, dialog); return; }
      const first = files[0];
      if (/\.zip$/i.test(first.name)) { await importZipBook(first, dialog); return; }
      await importTextBook(first, dialog);
    });
    importRow.append(importBtn, fileInput);
    dialog.append(head, list, importRow);
    document.body.append(dialog);
    dialog.addEventListener("close", () => dialog.remove());
    dialog.showModal();
  }

  async function importTextBook(file, dialog) {
    try {
      const text = await file.text();
      let chapters;
      if (/\.fb2$/i.test(file.name)) chapters = parseFb2Chapters(text);
      else {
        const parts = splitRuParagraphs(text);
        chapters = parts.length ? [{ id: "ch-1", title: "Глава 1", text: parts.join("\n\n") }] : [];
      }
      if (!chapters.length) { notify("В файле не нашлось текста."); return; }
      const bookId = "ru-" + Date.now().toString(36);
      const stored = typeof file.arrayBuffer === "function"
        ? await saveRuBookFile(bookId, file.name || "book.txt", file)
        : "";
      const imported = {
        id: bookId,
        title: (file.name || "Книга").replace(/\.[^.]+$/, "").slice(0, 90),
        author: "Импорт",
        genre: "nonfiction",
        opfsPath: stored,
        chapters
      };
      void idbPut("chapters", { id: bookId, chapters }).catch(() => {});
      shelf = [imported, ...shelf];
      writeShelf(shelf);
      book = imported;
      chapterIndex = 0;
      dialog?.close();
      paint();
      notify("Книга добавлена на Полку RU.");
    } catch (error) {
      notify("Импорт не удался: " + (error?.message || "ошибка"));
    }
  }

  function openSettings() {
    const dialog = el("dialog", { class: "rur-dialog", "aria-label": "Настройки чтения" });
    const head = el("div", { class: "rur-dialog-head" });
    const close = el("button", { type: "button", text: "Закрыть" });
    close.addEventListener("click", () => dialog.close());
    head.append(el("h2", { text: "Настройки чтения RU" }), close);
    const body = el("div", { class: "rur-settings" });

    const fontRow = el("div", { class: "rur-settings-row" });
    fontRow.append(el("span", { class: "rur-settings-label", text: "Шрифт" }));
    const fontWrap = el("div", { class: "rur-chips" });
    for (const font of RU_FONTS) {
      const btn = el("button", { type: "button", class: "rur-chip", "data-testid": "rur-font-" + font, text: font });
      if (prefs.font === font) btn.classList.add("is-active");
      btn.addEventListener("click", () => { prefs = writePrefs({ font }); paint(); refreshActive(fontWrap, "rur-font-" + font); });
      fontWrap.append(btn);
    }
    fontRow.append(fontWrap);
    body.append(fontRow);

    const sizeRow = el("div", { class: "rur-settings-row" });
    const sizeLabel = el("span", { class: "rur-settings-label", text: "Размер: " + prefs.size + "px" });
    const sizeInput = el("input", { type: "range", min: "15", max: "26", step: "1", value: String(prefs.size), "aria-label": "Размер шрифта", "data-testid": "rur-size" });
    sizeInput.addEventListener("input", () => {
      prefs = writePrefs({ size: Number(sizeInput.value) });
      sizeLabel.textContent = "Размер: " + prefs.size + "px";
      applyPrefs();
    });
    sizeRow.append(sizeLabel, sizeInput);
    body.append(sizeRow);

    const leadRow = el("div", { class: "rur-settings-row" });
    const leadLabel = el("span", { class: "rur-settings-label", text: "Межстрочный: " + prefs.lineHeight.toFixed(1) });
    const leadInput = el("input", { type: "range", min: "1.3", max: "2", step: "0.1", value: String(prefs.lineHeight), "aria-label": "Межстрочный интервал", "data-testid": "rur-leading" });
    leadInput.addEventListener("input", () => {
      prefs = writePrefs({ lineHeight: Number(leadInput.value) });
      leadLabel.textContent = "Межстрочный: " + prefs.lineHeight.toFixed(1);
      applyPrefs();
    });
    leadRow.append(leadLabel, leadInput);
    body.append(leadRow);

    for (const [key, label, options] of [
      ["margins", "Поля", [["narrow", "Узкие"], ["medium", "Средние"], ["wide", "Широкие"]]],
      ["align", "Выравнивание", [["left", "Левый"], ["justify", "По ширине"]]],
      ["surface", "Поверхность", [["theme", "Как в теме"], ["paper", "Бумага"], ["night", "Ночь"]]]
    ]) {
      const row = el("div", { class: "rur-settings-row" });
      row.append(el("span", { class: "rur-settings-label", text: label }));
      const chips = el("div", { class: "rur-chips" });
      for (const [value, text] of options) {
        const btn = el("button", { type: "button", class: "rur-chip", "data-testid": "rur-" + key + "-" + value, text });
        if (prefs[key] === value) btn.classList.add("is-active");
        btn.addEventListener("click", () => { prefs = writePrefs({ [key]: value }); applyPrefs(); refreshActive(chips, "rur-" + key + "-" + value); });
        chips.append(btn);
      }
      row.append(chips);
      body.append(row);
    }

    const indentRow = el("label", { class: "rur-settings-row rur-check" });
    const indentInput = el("input", { type: "checkbox", "data-testid": "rur-indent" });
    indentInput.checked = prefs.indent;
    indentInput.addEventListener("change", () => { prefs = writePrefs({ indent: indentInput.checked }); applyPrefs(); });
    indentRow.append(indentInput, el("span", { class: "rur-settings-label", text: "Красная строка" }));
    body.append(indentRow);

    const switchRow = el("div", { class: "rur-settings-row" });
    switchRow.append(el("span", { class: "rur-settings-label", text: "Язык чтения" }));
    const switchChips = el("div", { class: "rur-chips" });
    const enBtn = el("button", { type: "button", class: "rur-chip", "data-testid": "rur-lang-en", text: "EN" });
    enBtn.addEventListener("click", () => { dialog.close(); if (typeof ctx.close === "function") ctx.close(); });
    const ruBtn = el("button", { type: "button", class: "rur-chip is-active", "data-testid": "rur-lang-ru", text: "RU" });
    switchChips.append(enBtn, ruBtn);
    switchRow.append(switchChips);
    body.append(switchRow);

    dialog.append(head, body);
    document.body.append(dialog);
    dialog.addEventListener("close", () => dialog.remove());
    dialog.showModal();
  }

  function refreshActive(host, testid) {
    for (const chip of host.querySelectorAll(".rur-chip")) {
      chip.classList.toggle("is-active", chip.getAttribute("data-testid") === testid);
    }
  }

  function openItems() {
    const dialog = el("dialog", { class: "rur-dialog", "aria-label": "Fun Facts" });
    const head = el("div", { class: "rur-dialog-head" });
    const close = el("button", { type: "button", text: "Закрыть" });
    close.addEventListener("click", () => dialog.close());
    head.append(el("h2", { text: "✦ Fun Facts" }), close);
    const body = el("div", { class: "rur-facts", "data-testid": "rur-facts-panel" });
    body.append(
      el("p", { class: "rur-facts-genre", text: "Жанр: " + genreLabel(book.genre) }),
      el("p", { class: "rur-muted", text: book.genre === "fiction"
        ? "Для художественной книги карта персонажей строится только по прочитанному фрагменту — без спойлеров."
        : "Факты собираются по содержанию главы и проверяются по источникам." })
    );
    const fast = el("button", { type: "button", class: "rur-btn", "data-testid": "rur-facts-fast", text: "⚡ Быстро" });
    const deep = el("button", { type: "button", class: "rur-btn", "data-testid": "rur-facts-deep", text: "✦ Глубоко" });
    const run = profile => {
      const prompt = buildRuFunFactsPrompt(book.genre, book.title, chapter().title, chapter().text.slice(0, 1200));
      void callFacts(prompt, profile, body);
    };
    fast.addEventListener("click", () => run("fast"));
    deep.addEventListener("click", () => run("deep"));
    dialog.append(head, body, el("div", { class: "rur-chips" }, fast, deep));
    document.body.append(dialog);
    dialog.addEventListener("close", () => dialog.remove());
    dialog.showModal();
  }

  async function callFacts(prompt, profile, host) {
    const note = el("p", { class: "rur-muted", text: "Собираю факты…" });
    host.append(note);
    try {
      const ai = ctx.app?.aiTutor;
      if (!ai || typeof ai.callJson !== "function") throw new Error("ИИ-слой ещё не загружен.");
      const { data } = await ai.callJson({ system: prompt.system, user: prompt.user, maxTokens: 900, profile });
      const text = typeof data === "string" ? data : (data?.text || data?.answer || "");
      note.remove();
      host.append(el("p", { class: "rur-facts-text", text: String(text || "Пустой ответ ИИ.").slice(0, 2000) }));
    } catch (error) {
      note.textContent = "Fun Facts недоступны: " + (error?.message || "нет сети или ключа");
    }
  }

  paint();
  container.replaceChildren(root);
  mounted = { root };
  void idbPut("positions", { id: "last", bookId: book.id, chapterIndex, at: Date.now() }).catch(() => {});
  return () => unmount();
}

export function unmount() {
  if (!mounted) return;
  mounted.root.remove();
  mounted = null;
}
