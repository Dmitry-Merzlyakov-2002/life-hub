

import { normalizeModulePrefs, readPreference, applyModulePrefs, settingsButton, openModuleSettings } from "../module_settings.js";
/* v4.3 MONOLITH: модуль «📝 Заметки».
   Две зоны:
   - обычные заметки: живут локально, попадают в облако и в бэкап;
   - «Секретная папка» под Паролем №1: AES-256-GCM (PBKDF2 250 000 итераций),
     НИКОГДА не уходит в Firebase и НИКОГДА не отправляется в ИИ.
   Чистое ядро (extractNoteTags, toggleNoteCheckbox, stripSecretForCloud, suggestNoteIdeas)
   не трогает DOM; разметка строится только через createElement/textContent. */

import { sealWithPassword, openSealed } from "../crypto_local.js";
import { registerBackupProvider } from "../backup_registry.js";
import { NOTES_TOMBSTONES_LS } from "../sync_merge.js";
import { createUiIcon } from "../ui_icons.js";
import { addTrashItem } from "../storage.js";

export const NOTES_LS = "hub_notes_v1";
export const NOTES_SECRET_LS = "hub_notes_secret_v1";
export const NOTES_BACKUP_ID = "notes";
export const NOTES_MAX = 500;
/* v4.7: обычные заметки переехали из localStorage в IndexedDB hub_notes_db.
   NOTES_MAX — только порог мягкой подсказки об архивации, а не лимит хранения. */
export const NOTES_DB_NAME = "hub_notes_db";
export const NOTES_DB_VERSION = 1;
export const NOTES_STORE = "notes";
export const NOTES_META_STORE = "meta";
export const NOTES_MIGRATION_ID = "ls_migration_v1";
export const SECRET_HEADER_INPUT = "Пароль №1";

/* v4.4 (P0-2.1): пять постоянных папок Заметок + две системные.
   Идентификаторы латиницей (их видит облако и бэкап), подписи — русские. */
export const NOTE_FOLDERS = Object.freeze([
  /* v4.8: вместо цветных эмодзи — контурные SVG из ui_icons.js. */
  { id: "main", title: "Входящие", icon: "inbox", system: true },
  { id: "books", title: "Книги", icon: "books" },
  { id: "movies", title: "Фильмы", icon: "movies" },
  { id: "series", title: "Сериалы", icon: "series" },
  { id: "music", title: "Музыка", icon: "music" },
  { id: "wild_ideas", title: "Бредовые идеи", icon: "ideas" },
  { id: "secret", title: "Секретная", icon: "secret_lock", system: true, secret: true }
]);
export const NOTE_FOLDER_IDS = Object.freeze(NOTE_FOLDERS.map(folder => folder.id));
export const NOTE_USER_FOLDERS = Object.freeze(NOTE_FOLDERS.filter(folder => !folder.secret));

export function normalizeFolderId(raw) {
  const id = String(raw ?? "").trim();
  return NOTE_FOLDER_IDS.includes(id) ? id : "main";
}

export function folderTitle(id) {
  const folder = NOTE_FOLDERS.find(item => item.id === normalizeFolderId(id));
  return folder ? folder.title : NOTE_FOLDERS[0].title;
}

/* Счётчики по папкам для строки чипов: считаем только не секретные заметки. */
export function folderCounts(notes) {
  const counts = {};
  for (const folder of NOTE_USER_FOLDERS) counts[folder.id] = 0;
  for (const note of Array.isArray(notes) ? notes : []) {
    if (!note) continue;
    const id = normalizeFolderId(note.folder);
    if (id === "secret") continue;
    counts[id] = (counts[id] || 0) + 1;
  }
  return counts;
}

export function filterNotesByFolder(notes, folderId) {
  const wanted = String(folderId || "all");
  if (!wanted || wanted === "all") return (Array.isArray(notes) ? notes : []).filter(Boolean);
  return (Array.isArray(notes) ? notes : []).filter(note => note && normalizeFolderId(note.folder) === normalizeFolderId(wanted));
}

/* ---------- Чистое ядро ---------- */

export function extractNoteTags(text) {
  const out = [];
  const seen = new Set();
  const matches = String(text ?? "").match(/#[\p{L}\p{N}_-]{1,24}/gu) || [];
  for (const raw of matches) {
    const tag = raw.slice(1).toLowerCase();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
  }
  return out;
}

export function countNoteCheckboxes(text) {
  return (String(text ?? "").match(/^\s*[-*]\s*\[([ xX])\]\s?/gm) || []).length;
}

export function toggleNoteCheckbox(text, index) {
  const source = String(text ?? "");
  const lines = source.split("\n");
  let seen = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (!/^\s*[-*]\s*\[([ xX])\]\s?/.test(lines[i])) continue;
    seen += 1;
    if (seen !== Number(index)) continue;
    /* v5.42 (AUDIT-W2): единый регэксп с parseNoteChecklist —
       «- [ ]Купить» без пробела тоже переключается с карточки. */
    lines[i] = lines[i].replace(/^(\s*[-*]\s*\[)( |x|X)(\]\s?)/, (match, open, state, close) => `${open}${state.toLowerCase() === "x" ? " " : "x"}${close}`);
    return lines.join("\n");
  }
  return source;
}

/* v5.32: повторные маркеры «- [ ] - [ ]» не должны становиться текстом
   пункта. Чистим только ведущие маркеры, содержимое оставляем как есть. */
export function cleanNoteChecklistItemText(text) {
  let out = String(text ?? "");
  const prefix = /^\s*[-*]\s*\[[ xX]\]\s*/;
  while (prefix.test(out)) out = out.replace(prefix, "");
  return out.replace(/[ \t]+/g, " ").trim();
}

/* Текст заметки без строк чек-листа: редактор и предпросмотр показывают
   только прозу, а пункты живут отдельным списком. */
export function extractNoteProseBody(text) {
  const lines = String(text ?? "").split("\n");
  const prose = [];
  for (const line of lines) {
    if (/^\s*[-*]\s*\[[ xX]\]\s?/.test(line)) continue;
    prose.push(line.replace(/^(?:\s*[-*]\s*\[[ xX]\]\s*)+/, ""));
  }
  return prose.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/* v5.21: чек-лист — единственный формат хранения «- [ ]» / «- [x]». */
export function parseNoteChecklist(text) {
  const items = [];
  String(text ?? "").split("\n").forEach((line, lineIndex) => {
    const match = line.match(/^\s*[-*]\s*\[([ xX])\]\s?(.*)$/);
    if (!match) return;
    items.push({
      checked: match[1].toLowerCase() === "x",
      text: cleanNoteChecklistItemText(match[2]),
      index: items.length,
      lineIndex
    });
  });
  return items;
}

export function serializeNoteChecklist(items) {
  return (Array.isArray(items) ? items : [])
    .filter(item => cleanNoteChecklistItemText(item?.text))
    .map(item => `- [${item?.checked ? "x" : " "}] ${cleanNoteChecklistItemText(item?.text)}`)
    .join("\n");
}

export function replaceNoteChecklist(text, items) {
  const source = String(text ?? "");
  const lines = source.split("\n");
  const isChecklistLine = line => /^\s*[-*]\s*\[([ xX])\]\s?/.test(line);
  const cleanItems = (Array.isArray(items) ? items : []).filter(item => cleanNoteChecklistItemText(item?.text));
  const positions = [];
  lines.forEach((line, index) => { if (isChecklistLine(line)) positions.push(index); });
  /* v5.42 (AUDIT-W2): если количество пунктов не изменилось — правим строки на их
     исходных местах, чтобы прозаические абзацы между блоками чек-листа не съезжали. */
  if (positions.length && positions.length === cleanItems.length) {
    const inPlace = [...lines];
    positions.forEach((at, i) => {
      inPlace[at] = `- [${cleanItems[i]?.checked ? "x" : " "}] ${cleanNoteChecklistItemText(cleanItems[i].text)}`;
    });
    return inPlace.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd();
  }
  const first = lines.findIndex(isChecklistLine);
  const kept = lines.filter(line => !isChecklistLine(line));
  const block = serializeNoteChecklist(items);
  if (!block) return kept.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd();
  const at = first < 0 ? kept.length : Math.min(first, kept.length);
  kept.splice(at, 0, block);
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd();
}

export function notePreview(body, max = 120) {
  const source = String(body ?? "");
  const prose = extractNoteProseBody(source);
  const checklist = parseNoteChecklist(source)
    .map(item => cleanNoteChecklistItemText(item.text))
    .filter(Boolean)
    .join(" ");
  const text = String(prose || checklist)
    .replace(/[#*_`>]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

/* Вопрос уходит в ИИ без заголовка, текста заметки и папки. */
export function buildPrivacySafeNoteAiPrompt(question) {
  return String(question ?? "").trim();
}

/* Секретная папка не покидает устройство: облачный фильтр вырезает её полностью. */
export function stripSecretForCloud(notes) {
  return (Array.isArray(notes) ? notes : []).filter(note => note && note.folder !== "secret");
}

export function normalizeNote(raw) {
  if (!raw || typeof raw !== "object") return null;
  const title = String(raw.title || "").trim().slice(0, 120);
  const body = String(raw.body || "").slice(0, 20000);
  if (!title && !body.trim()) return null;
  return {
    id: String(raw.id || `note_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`),
    title: title || notePreview(body, 60) || "Без названия",
    body,
    folder: normalizeFolderId(raw.folder),
    tags: Array.isArray(raw.tags) ? raw.tags.map(tag => String(tag).toLowerCase()).filter(Boolean).slice(0, 12) : extractNoteTags(`${title} ${body}`),
    pinned: Boolean(raw.pinned),
    createdAt: Number(raw.createdAt || 0) || Date.now(),
    updatedAt: Number(raw.updatedAt || 0) || Number(raw.createdAt || 0) || Date.now()
  };
}

export function filterNotes(notes, { query = "", tag = "" } = {}) {
  const needle = String(query || "").trim().toLowerCase();
  const wanted = String(tag || "").trim().toLowerCase();
  return (Array.isArray(notes) ? notes : []).filter(note => {
    if (!note) return false;
    if (wanted && !(note.tags || []).includes(wanted)) return false;
    if (!needle) return true;
    return `${note.title} ${note.body}`.toLowerCase().includes(needle);
  });
}

/* Подсказки для письма: локальные, без отправки текста в ИИ. */
export const NOTE_IDEAS = Object.freeze([
  "Что сегодня получилось лучше, чем вчера? Опиши в трёх строках.",
  "Одна мысль из прочитанного, которую хочется сохранить.",
  "Что я откладываю и почему? Первый маленький шаг.",
  "Список покупок и дел на завтра — по пунктам.",
  "Чему я научился за неделю? Один конкретный пример.",
  "Что мешает спать? Выпиши и закрой на сегодня.",
  "Идея, которую страшно начать. Что будет через год, если не начать?",
  "Разговор, который стоит провести. С чего начну?",
  "Три вещи, за которые я благодарен сегодня.",
  "План на выходные: одно нужное, одно приятное, одно тихое."
]);

export function suggestNoteIdeas(tags = [], count = 3) {
  const list = Array.isArray(tags) ? tags.filter(Boolean) : [];
  const offset = list.reduce((sum, tag) => sum + String(tag).length, 0) % NOTE_IDEAS.length;
  const total = Math.max(1, Math.min(Number(count) || 3, NOTE_IDEAS.length));
  const out = [];
  for (let i = 0; i < total; i += 1) out.push(NOTE_IDEAS[(offset + i) % NOTE_IDEAS.length]);
  return out;
}

export function notesBackupPayload(notes, secretContainer = null) {
  return {
    type: "hub_notes_backup",
    version: 4.4,
    exportedAt: new Date().toISOString(),
    folders: [...NOTE_FOLDER_IDS],
    notes: stripSecretForCloud(notes),
    /* Секретные заметки попадают в бэкап ТОЛЬКО в зашифрованном виде (AES-256-GCM). */
    secret: secretContainer && typeof secretContainer === "object" ? secretContainer : null
  };
}

/* v4.4 (P0-2): провайдер бэкапа доступен без открытия модуля — экспорт из Хаба видит все 12 сфер. */
export const NOTES_BACKUP_TYPE = "hub_notes_backup";

export async function exportNotesBackup() {
  await defaultStore.migrate();
  return notesBackupPayload(await defaultStore.load(), readSecretContainer());
}

export async function importNotesBackup(payload) {
  const list = Array.isArray(payload?.notes) ? payload.notes.map(normalizeNote).filter(Boolean) : [];
  if (!list.length) return { imported: 0 };
  await defaultStore.migrate();
  const local = await defaultStore.load();
  const merged = [...list, ...local.filter(note => !list.some(item => item.id === note.id))];
  await defaultStore.save(merged);
  /* Зашифрованный контейнер секретной папки восстанавливаем, только если своего ещё нет. */
  if (payload?.secret && typeof payload.secret === "object" && !readSecretContainer()) writeSecretContainer(payload.secret);
  return { imported: list.length };
}

try { registerBackupProvider(NOTES_BACKUP_ID, exportNotesBackup, importNotesBackup); }
catch { /* реестр бэкапа недоступен — заметки продолжают работать локально */ }

/* v5.6 (P0-02): секретная папка — отдельная секция архива. Наружу уходит только
   уже зашифрованный контейнер; открыть его можно лишь Паролем №1 на устройстве. */
export const NOTES_SECRET_BACKUP_ID = "notes_secret";

export function exportNotesSecretBackup() {
  const container = readSecretContainer();
  return container && typeof container === "object" ? container : null;
}

export function importNotesSecretBackup(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return { imported: 0 };
  if (readSecretContainer()) return { imported: 0 };
  return { imported: writeSecretContainer(payload) ? 1 : 0 };
}

try { registerBackupProvider(NOTES_SECRET_BACKUP_ID, exportNotesSecretBackup, importNotesSecretBackup); }
catch { /* реестр недоступен — секретная папка остаётся локальной */ }

/* ---------- DOM ---------- */

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = String(value);
    else if (key === "dataset") Object.assign(node.dataset, value);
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

/* ---------- v4.7: хранилище обычных заметок (IndexedDB + мягкий откат в localStorage) ---------- */

/* Чистая функция: ничего не обрезает (раньше notes.slice(0, NOTES_MAX) молча терял хвост). */
export function prepareNotesForStorage(notes) {
  return (Array.isArray(notes) ? notes : []).map(normalizeNote).filter(Boolean).filter(note => note.folder !== "secret");
}

/* Мягкая подсказка об архивации — только текст, без блокировок и удаления. */
export function notesArchiveHint(count, limit = NOTES_MAX) {
  const n = Number(count) || 0;
  return n > limit ? `Заметок: ${n}. Всё сохранено; для быстрого поиска можно выгрузить старые в бэкап на флешку.` : "";
}

/* План миграции: что из localStorage надо дописать в IndexedDB. Уже существующие в IDB заметки не затираются. */
export function planNotesMigration(lsNotes, idbNotes) {
  const have = new Set((Array.isArray(idbNotes) ? idbNotes : []).map(note => String(note?.id || "")));
  const source = prepareNotesForStorage(lsNotes);
  const toWrite = source.filter(note => !have.has(note.id));
  return { toWrite, total: source.length, skipped: source.length - toWrite.length };
}

/* Разница между прежним состоянием (Map id → JSON) и новым списком. */
export function diffNotes(prev, next) {
  const before = prev instanceof Map ? prev : new Map();
  const ids = new Set();
  const puts = [];
  for (const note of next) {
    ids.add(note.id);
    if (before.get(note.id) !== JSON.stringify(note)) puts.push(note);
  }
  const removes = [...before.keys()].filter(id => !ids.has(id));
  return { puts, removes };
}

function idbRequest(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("IndexedDB"));
  });
}

function idbTxDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error("IndexedDB"));
    tx.onabort = () => reject(tx.error || new Error("IndexedDB"));
  });
}

/* env — globalThis или тестовый стенд { indexedDB, localStorage }. */
export function createNotesStore(env = globalThis) {
  let dbPromise = null;
  let snapshot = new Map();
  const ls = () => { try { return env.localStorage || null; } catch { return null; } };
  const openDb = () => {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(resolve => {
      const idb = env.indexedDB;
      if (!idb) { resolve(null); return; }
      let request;
      try { request = idb.open(NOTES_DB_NAME, NOTES_DB_VERSION); } catch { resolve(null); return; }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(NOTES_STORE)) db.createObjectStore(NOTES_STORE, { keyPath: "id" });
        if (!db.objectStoreNames.contains(NOTES_META_STORE)) db.createObjectStore(NOTES_META_STORE, { keyPath: "id" });
      };
      const timer = setTimeout(() => resolve(null), 5000);
      request.onsuccess = () => {
        clearTimeout(timer);
        const db = request.result;
        try { db.onversionchange = () => { try { db.close(); } catch { /* уже закрыта */ } }; } catch { /* старый браузер */ }
        resolve(db);
      };
      request.onerror = () => { clearTimeout(timer); resolve(null); };
      request.onblocked = () => { clearTimeout(timer); resolve(null); };
    });
    return dbPromise;
  };
  const readLs = () => {
    try {
      const parsed = JSON.parse(ls()?.getItem(NOTES_LS) || "[]");
      return Array.isArray(parsed) ? prepareNotesForStorage(parsed) : [];
    } catch { return []; }
  };
  const remember = notes => { snapshot = new Map(notes.map(note => [note.id, JSON.stringify(note)])); };

  return {
    async usesIndexedDb() { return Boolean(await openDb()); },
    /* Одноразовая безопасная миграция: сначала запись и проверка чтением, только потом очистка localStorage. */
    async migrate() {
      const db = await openDb();
      const raw = (() => { try { return ls()?.getItem(NOTES_LS); } catch { return null; } })();
      if (!db || raw == null) return { migrated: 0, skipped: true };
      let lsNotes;
      try { lsNotes = JSON.parse(raw); } catch { return { migrated: 0, skipped: true, reason: "corrupt" }; }
      if (!Array.isArray(lsNotes)) return { migrated: 0, skipped: true, reason: "shape" };
      try {
        const existing = (await idbRequest(db.transaction(NOTES_STORE, "readonly").objectStore(NOTES_STORE).getAll())) || [];
        const plan = planNotesMigration(lsNotes, existing);
        if (plan.toWrite.length) {
          const tx = db.transaction(NOTES_STORE, "readwrite");
          for (const note of plan.toWrite) tx.objectStore(NOTES_STORE).put(note);
          await idbTxDone(tx);
        }
        const after = (await idbRequest(db.transaction(NOTES_STORE, "readonly").objectStore(NOTES_STORE).getAll())) || [];
        const ids = new Set(after.map(note => note.id));
        const verified = prepareNotesForStorage(lsNotes).every(note => ids.has(note.id));
        if (!verified) return { migrated: 0, skipped: true, reason: "verify" };
        const metaTx = db.transaction(NOTES_META_STORE, "readwrite");
        metaTx.objectStore(NOTES_META_STORE).put({ id: NOTES_MIGRATION_ID, count: plan.total, at: Date.now() });
        await idbTxDone(metaTx);
        try { ls()?.removeItem(NOTES_LS); } catch { /* localStorage недоступен */ }
        return { migrated: plan.toWrite.length, total: plan.total, skipped: false };
      } catch { return { migrated: 0, skipped: true, reason: "error" }; }
    },
    async load() {
      const db = await openDb();
      let list;
      if (db) {
        try { list = prepareNotesForStorage((await idbRequest(db.transaction(NOTES_STORE, "readonly").objectStore(NOTES_STORE).getAll())) || []); }
        catch { list = readLs(); }
      } else list = readLs();
      remember(list);
      return list;
    },
    /* Сохраняет полный список без обрезки; пишет только изменённое. */
    async save(notes) {
      const next = prepareNotesForStorage(notes);
      const { puts, removes } = diffNotes(snapshot, next);
      const db = await openDb();
      if (db) {
        try {
          const tx = db.transaction(NOTES_STORE, "readwrite");
          const store = tx.objectStore(NOTES_STORE);
          for (const note of puts) store.put(note);
          for (const id of removes) store.delete(id);
          await idbTxDone(tx);
          remember(next);
          return true;
        } catch { /* пробуем localStorage */ }
      }
      try { ls()?.setItem(NOTES_LS, JSON.stringify(next)); remember(next); return Boolean(ls()); }
      catch { return false; }
    }
  };
}

const defaultStore = createNotesStore();

export async function loadNotes() {
  await defaultStore.migrate();
  return defaultStore.load();
}

/* ---------- v4.7: кросс-связки → обычная заметка (никогда не в Секретную папку) ---------- */
export function buildLinkNote({ title = "", body = "", tags = [], folder = "main" } = {}) {
  const tagLine = (Array.isArray(tags) ? tags : []).map(tag => String(tag).replace(/^#/, "").trim().toLowerCase()).filter(Boolean).map(tag => `#${tag}`).join(" ");
  const text = String(body || "").trim();
  const target = normalizeFolderId(folder);
  return normalizeNote({
    title: String(title || "").slice(0, 120),
    body: tagLine && !text.includes(tagLine) ? `${text}\n\n${tagLine}` : text,
    folder: target === "secret" ? "main" : target,
    tags: undefined
  });
}

export async function addNoteFromLink(draft, { store = defaultStore, cloud = null } = {}) {
  const note = buildLinkNote(draft);
  if (!note) return null;
  if (store === defaultStore) await defaultStore.migrate();
  const list = await store.load();
  const ok = await store.save([note, ...list.filter(item => item.id !== note.id)]);
  if (!ok) return null;
  pushNotesToCloudFor(cloud, [note, ...list]);
  return note;
}

/* ---------- v5.34: Quick Capture → заметка (Секретная папка запрещена) ---------- */

function quickNotesBus(payload = {}) {
  try {
    if (typeof globalThis.BroadcastChannel === "function") {
      const channel = new globalThis.BroadcastChannel("life_hub_sync_v1");
      channel.postMessage({ type: "notes", action: "quick-add", ...payload });
      channel.close();
    }
  } catch { /* шина недоступна */ }
  try {
    if (typeof globalThis.dispatchEvent === "function" && typeof globalThis.CustomEvent === "function") {
      globalThis.dispatchEvent(new CustomEvent("hub:activity", { detail: { type: "notes", action: "quick-add", ...payload } }));
    }
  } catch { /* шина недоступна */ }
  try { globalThis.__monolithCloud?.requestSync?.("notes"); } catch { /* облако недоступно */ }
}

export async function addQuickNote(input = {}) {
  const folderId = normalizeFolderId(input.folder);
  const folder = folderId === "secret" ? "main" : folderId;
  const note = normalizeNote({
    title: String(input.title || "").slice(0, 120),
    body: String(input.body || "").slice(0, 20000),
    folder,
    tags: Array.isArray(input.tags) ? input.tags : undefined
  });
  if (!note) return { ok: false, error: "Пустая заметка" };
  if (note.folder === "secret") note.folder = "main";
  await defaultStore.migrate();
  const list = await defaultStore.load();
  const saved = await defaultStore.save([note, ...list.filter(item => item.id !== note.id)]);
  if (!saved) return { ok: false, error: "Заметка не сохранилась" };
  quickNotesBus({ id: note.id, folder: note.folder });
  return { ok: true, note };
}

/* v5.37: восстановление обычной заметки из локальной корзины. */
function clearNoteTombstone(id) {
  const noteId = String(id || "");
  if (!noteId) return false;
  try {
    const next = readNoteTombstones().filter(item => String(item.id) !== noteId);
    localStorage.setItem(NOTES_TOMBSTONES_LS, JSON.stringify(next));
    return true;
  } catch { return false; }
}

function broadcastNoteRestore(note) {
  try {
    if (typeof globalThis.BroadcastChannel === "function") {
      const channel = new globalThis.BroadcastChannel("life_hub_sync_v1");
      channel.postMessage({ type: "notes", action: "restore", id: note.id, folder: note.folder });
      channel.close();
    }
  } catch { /* шина недоступна */ }
  try {
    if (typeof globalThis.dispatchEvent === "function" && typeof globalThis.CustomEvent === "function") {
      globalThis.dispatchEvent(new CustomEvent("hub:activity", { detail: { type: "notes", action: "restore", id: note.id } }));
    }
  } catch { /* шина недоступна */ }
  try { globalThis.__monolithCloud?.requestSync?.("notes"); } catch { /* облако недоступно */ }
}

export async function restoreNoteFromTrash(payload) {
  if (!payload || typeof payload !== "object") return null;
  const folder = payload.folder === "secret" ? "main" : normalizeFolderId(payload.folder);
  const note = normalizeNote({
    ...payload,
    folder,
    updatedAt: Date.now(),
    createdAt: Number(payload.createdAt || 0) || Date.now()
  });
  if (!note || note.folder === "secret") return null;
  await defaultStore.migrate();
  const list = await defaultStore.load();
  const saved = await defaultStore.save([note, ...list.filter(item => item.id !== note.id)]);
  if (!saved) return null;
  clearNoteTombstone(note.id);
  broadcastNoteRestore(note);
  return note;
}

export function readNoteTombstones() {
  try {
    const parsed = JSON.parse(localStorage.getItem(NOTES_TOMBSTONES_LS) || "[]");
    return Array.isArray(parsed) ? parsed.filter(item => item && item.id) : [];
  } catch { return []; }
}

function rememberNoteTombstone(id, at = Date.now()) {
  const noteId = String(id || "").trim();
  if (!noteId) return false;
  try {
    const map = new Map(readNoteTombstones().map(item => [String(item.id), item]));
    map.set(noteId, { id: noteId, deletedAt: at, updatedAt: at });
    localStorage.setItem(NOTES_TOMBSTONES_LS, JSON.stringify([...map.values()]));
    return true;
  } catch { return false; }
}

function pushNotesToCloudFor(cloud, notes) {
  if (!cloud || typeof cloud.enqueue !== "function") return false;
  try {
    cloud.enqueue("notes", { notes: stripSecretForCloud(notes), folders: [...NOTE_FOLDER_IDS], tombstones: readNoteTombstones(), updatedAt: Date.now() });
    if (typeof cloud.flush === "function") void Promise.resolve(cloud.flush()).catch(() => {});
    return true;
  } catch { return false; }
}

function readSecretContainer() {
  try {
    const raw = localStorage.getItem(NOTES_SECRET_LS);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function writeSecretContainer(container) {
  try { localStorage.setItem(NOTES_SECRET_LS, JSON.stringify(container)); return true; }
  catch { return false; }
}

let mounted = null;

export async function mount(container, ctx = {}) {
  unmount();
  const notify = message => { try { ctx.notify?.(message); } catch { /* уведомление не критично */ } };
  const state = {
    query: "",
    tag: "",
    folder: "all",
    secretUnlocked: false,
    secretPassword: "",
    secretNotes: [],
    notes: []
  };
  /* v4.3: секретная папка сама закрывается при уходе из модуля/свёртывании >2 мин. */
  const SECRET_AUTOLOCK_MS = 2 * 60 * 1000;
  let autolockTimer = null;
  let hiddenAt = 0;
  const lockSecret = () => {
    if (!state.secretUnlocked) return;
    state.secretUnlocked = false;
    state.secretPassword = "";
    state.secretNotes = [];
    /* v5.42 (AUDIT-W2): расшифрованный текст не должен оставаться на экране
       после автоблокировки — закрываем и снимаем все открытые <dialog>. */
    try {
      for (const dlg of root.querySelectorAll("dialog")) {
        try { dlg.close(); } catch { /* уже закрыт */ }
        dlg.remove();
      }
    } catch { /* разметка недоступна */ }
    if (root.isConnected) paint();
  };
  const onVisibility = () => {
    if (document.visibilityState === "hidden") {
      hiddenAt = Date.now();
      clearTimeout(autolockTimer);
      autolockTimer = setTimeout(lockSecret, SECRET_AUTOLOCK_MS);
      return;
    }
    clearTimeout(autolockTimer);
    if (hiddenAt && Date.now() - hiddenAt >= SECRET_AUTOLOCK_MS) lockSecret();
    hiddenAt = 0;
  };
  document.addEventListener("visibilitychange", onVisibility);
  const teardown = () => {
    clearTimeout(autolockTimer);
    clearTimeout(searchTimer);
    document.removeEventListener("visibilitychange", onVisibility);
    /* v5.42 (AUDIT-W2): уход из модуля гасит секретную папку. */
    lockSecret();
  };
  const root = el("div", { class: "notes-root", "data-testid": "notes-root" });
  let prefs=normalizeModulePrefs("notes",readPreference("hub_notes_prefs_v1"));
  applyModulePrefs("notes",prefs,root);
  const head = el("header", { class: "notes-top" });
  const back = el("button", { type: "button", class: "notes-btn notes-back ui-home-btn", "aria-label": "На главный экран MONOLITH", title: "На главный экран" });
  const backIcon = createUiIcon("home", 20);
  if (backIcon) back.append(backIcon);
  back.addEventListener("click", () => { try { ctx.close?.(); } catch { /* возврат не критичен */ } });
  /* v5.20: Home слева, заголовок по центру, шестерёнка справа. */
  head.append(back, el("h2", { class: "notes-title", text: "Заметки" }), settingsButton("notes",()=>openModuleSettings("notes",{root,onChange:next=>{prefs=next;}})));
  const body = el("div", { class: "notes-body" });
  root.append(head, body);
  container.replaceChildren(root);
  mounted = { root, teardown };

  /* v4.4 (P0-2.1): облачная синхронизация Заметок — без секретной папки. */
  const pushNotesToCloud = notes => pushNotesToCloudFor(ctx.hub?.cloud, notes);

  const getNotes = () => state.notes;
  const saveAll = async notes => {
    const next = prepareNotesForStorage(notes);
    const ok = await defaultStore.save(next);
    if (!ok) notify("Не хватило места для сохранения заметки.");
    else { state.notes = next; pushNotesToCloud(next); }
    return ok;
  };

  /* Поиск с задержкой 180 мс перерисовывает ТОЛЬКО контейнер списка:
     поле ввода не теряет фокус, папки и чипы не мигают. */
  const SEARCH_DEBOUNCE_MS = 180;
  let searchTimer = null;

  function visibleNotes(notes) {
    const inFolder = filterNotesByFolder(notes, state.folder).filter(note => note.folder !== "secret");
    return filterNotes(inFolder, { query: state.query, tag: state.tag })
      .slice()
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
  }

  function buildList(notes) {
    const visible = visibleNotes(notes);
    const list = el("div", { class: "notes-list", "data-testid": "notes-list" });
    if (!visible.length) {
      list.append(el("p", { class: "notes-empty", text: notes.length ? "Ничего не найдено по этому запросу." : "Пока пусто. Создайте первую заметку." }));
    }
    for (const note of visible) list.append(noteCard(note, false));
    return list;
  }

  function refreshListOnly() {
    const host = root.querySelector('[data-testid="notes-list"]');
    if (!host) { paint(); return; }
    host.replaceChildren(...buildList(getNotes()).childNodes);
  }

  function paint() {
    const notes = getNotes();
    const tags = [...new Set(notes.flatMap(note => note.tags || []))].sort();

    const toolbar = el("div", { class: "notes-toolbar" });
    const search = el("input", {
      type: "search", class: "notes-search", placeholder: "Поиск по заметкам",
      "aria-label": "Поиск по заметкам", "data-testid": "notes-search", value: state.query
    });
    search.addEventListener("input", () => {
      state.query = search.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(refreshListOnly, SEARCH_DEBOUNCE_MS);
    });
    const addBtn = el("button", { type: "button", class: "notes-primary", text: "+ Заметка", "data-testid": "notes-add" });
    addBtn.addEventListener("click", () => openEditor(null));
    toolbar.append(search, addBtn);

    const chips = el("div", { class: "notes-tags", role: "group", "aria-label": "Теги" });
    const allChip = el("button", { type: "button", class: "notes-chip", text: "Все", "aria-pressed": String(!state.tag) });
    allChip.addEventListener("click", () => { state.tag = ""; paint(); });
    /* v4.8: пустой ряд «#тегов» не показываем — только когда теги реально есть. */
    if (tags.length) chips.append(allChip);
    for (const tag of tags.slice(0, 24)) {
      const chip = el("button", { type: "button", class: "notes-chip", text: `#${tag}`, "aria-pressed": String(state.tag === tag) });
      chip.addEventListener("click", () => { state.tag = state.tag === tag ? "" : tag; paint(); });
      chips.append(chip);
    }

    /* v4.4 (P0-2.1): строка папок с живыми счётчиками. */
    const counts = folderCounts(notes);
    const folderRow = el("div", { class: "notes-folders", role: "group", "aria-label": "Папки заметок", "data-testid": "notes-folders" });
    const allFolders = el("button", { type: "button", class: "notes-chip notes-folder notes-folder-all", "aria-pressed": String(state.folder === "all"), "data-testid": "notes-folder-all", text: `Все · ${notes.filter(note => note.folder !== "secret").length}` });
    allFolders.addEventListener("click", () => { state.folder = "all"; paint(); });
    const totalNotes = notes.filter(note => note.folder !== "secret").length;
    /* v4.8: дубль «Все · 0» в пустом состоянии не нужен. */
    if (totalNotes > 0) folderRow.append(allFolders);
    for (const folder of NOTE_USER_FOLDERS) {
      const chip = el("button", { type: "button", class: "notes-chip notes-folder", "aria-pressed": String(state.folder === folder.id), "data-testid": "notes-folder-" + folder.id, "aria-label": folder.title });
      const folderIcon = createUiIcon(folder.icon, 16);
      if (folderIcon) chip.append(folderIcon);
      chip.append(el("span", { text: `${folder.title} · ${counts[folder.id] || 0}` }));
      chip.addEventListener("click", () => { state.folder = state.folder === folder.id ? "all" : folder.id; paint(); });
      folderRow.append(chip);
    }

    const secretRow = el("div", { class: "notes-secret-row" });
    const secretBtn = el("button", { type: "button", class: "notes-secret-btn", "data-testid": "notes-secret" });
    const secretIcon = createUiIcon(state.secretUnlocked ? "eye" : "secret_lock", 20);
    if (secretIcon) secretBtn.append(secretIcon);
    secretBtn.append(el("span", { text: state.secretUnlocked ? "Секретная папка открыта" : "Секретная папка · Пароль №1" }));
    secretBtn.addEventListener("click", () => {
      if (state.secretUnlocked) { state.secretUnlocked = false; state.secretPassword = ""; state.secretNotes = []; paint(); return; }
      openSecretDialog();
    });
    secretRow.append(secretBtn, el("p", { class: "notes-hint", text: "Секретные заметки шифруются на устройстве и не уходят в облако." }));

    const list = buildList(notes);

    body.replaceChildren(...(tags.length ? [toolbar, folderRow, chips, secretRow] : [toolbar, folderRow, secretRow]));
    const archiveHint = notesArchiveHint(notes.length);
    if (archiveHint) body.append(el("p", { class: "notes-hint", "data-testid": "notes-archive-hint", text: archiveHint }));
    if (state.secretUnlocked) {
      const secretAdd = el("button", { type: "button", class: "notes-primary notes-secret-add", text: "＋ Секретная заметка", "data-testid": "notes-secret-add" });
      secretAdd.addEventListener("click", () => openEditor(null, true));
      body.append(secretAdd);
      const secretList = el("div", { class: "notes-list notes-secret-list", "data-testid": "notes-secret-list" });
      if (!state.secretNotes.length) secretList.append(el("p", { class: "notes-empty", text: "В секретной папке пока нет заметок." }));
      for (const note of state.secretNotes) secretList.append(noteCard(note, true));
      body.append(el("h3", { class: "notes-section", text: "Секретная папка" }), secretList);
    }
    body.append(list);
  }

  function noteCard(note, secret) {
    const card = el("article", { class: "notes-card", "data-testid": secret ? "notes-secret-card" : "notes-card" });
    const titleRow = el("div", { class: "notes-card-head" });
    titleRow.append(el("h3", { class: "notes-card-title", text: note.title }));
    if (note.pinned) titleRow.append(el("span", { class: "notes-pin", text: "★", "aria-label": "Закреплено" }));
    const meta = el("p", { class: "notes-meta", text: new Date(note.updatedAt).toLocaleDateString("ru-RU") + (note.tags.length ? " · " + note.tags.map(tag => `#${tag}`).join(" ") : "") });
    const preview = el("p", { class: "notes-preview", text: notePreview(note.body, 140) });
    card.append(titleRow, meta, preview);

    const checklist = parseNoteChecklist(note.body)
      .filter(item => cleanNoteChecklistItemText(item.text));
    let checklistBody = note.body;
    if (checklist.length) {
      const checklistList = el("div", { class: "notes-checklist", "data-testid": "notes-card-checklist" });
      for (const item of checklist) {
        const row = el("label", { class: "notes-checklist-item" });
        const box = el("input", { type: "checkbox", "aria-label": item.text || "Пункт чек-листа" });
        box.checked = item.checked;
        box.addEventListener("change", () => {
          checklistBody = toggleNoteCheckbox(checklistBody, item.index);
          if (secret) {
            const next = state.secretNotes.map(entry => entry.id === note.id ? { ...entry, body: checklistBody, updatedAt: Date.now() } : entry);
            void persistSecretNotes(next).then(ok => { if (ok) paint(); });
          } else {
            const next = getNotes().map(entry => entry.id === note.id ? { ...entry, body: checklistBody, updatedAt: Date.now() } : entry);
            void saveAll(next).then(ok => { if (ok) paint(); });
          }
        });
        row.append(box, el("span", { text: item.text }));
        checklistList.append(row);
      }
      card.append(checklistList);
    }

    const actions = el("div", { class: "notes-card-actions" });
    const edit = el("button", { type: "button", class: "notes-mini", text: "Изменить" });
    edit.addEventListener("click", () => openEditor(note, secret));
    actions.append(edit);
    if (!secret) {
      const pin = el("button", { type: "button", class: "notes-mini", text: note.pinned ? "Открепить" : "Закрепить" });
      pin.addEventListener("click", () => {
        void (async () => {
          const notes = getNotes().map(item => item.id === note.id ? { ...item, pinned: !item.pinned } : item);
          if (await saveAll(notes)) paint();
        })();
      });
      actions.append(pin);
    }
    card.append(actions);
    return card;
  }

  async function persistSecretNotes(next) {
    /* v5.42 (AUDIT-W2): просроченный редактор не имеет права перезаписать хранилище
       пустым паролем — иначе секреты стирались навсегда. */
    if (!state.secretUnlocked || !state.secretPassword) return false;
    const container = await sealWithPassword(next, state.secretPassword);
    if (!writeSecretContainer(container)) { notify("Не удалось сохранить секретную заметку."); return false; }
    state.secretNotes = next;
    return true;
  }

  function openEditor(existing, secret = false) {
    if (secret && !state.secretUnlocked) return;
    let secretMode = false;
    const dialog = el("dialog", { class: "notes-dialog", "aria-label": "Заметка" });
    const headRow = el("div", { class: "sheet-heading" });
    const close = el("button", { type: "button", text: "Закрыть" });
    close.addEventListener("click", () => dialog.close());
    headRow.append(el("h2", { text: existing ? "Изменить заметку" : "Новая заметка" }), close);

    const titleInput = el("input", { type: "text", placeholder: "Заголовок", "aria-label": "Заголовок", "data-testid": "notes-title", value: existing?.title || "" });
    const bodyInput = el("textarea", { rows: 10, placeholder: "Текст заметки. Теги — через #, списки — «- [ ] пункт»", "aria-label": "Текст заметки", "data-testid": "notes-body" });
    applyModulePrefs("notes",prefs,dialog);
    bodyInput.value = extractNoteProseBody(existing?.body || "");
    let checklistItems = parseNoteChecklist(existing?.body || "")
      .filter(item => cleanNoteChecklistItemText(item.text));
    const tagLine = el("p", { class: "notes-meta", text: "Теги: —" });
    const refreshTags = () => {
      const tags = extractNoteTags(`${titleInput.value} ${bodyInput.value} ${checklistItems.map(item => item.text).join(" ")}`);
      tagLine.textContent = tags.length ? "Теги: " + tags.map(tag => `#${tag}`).join(" ") : "Теги: —";
    };
    titleInput.addEventListener("input", refreshTags);
    bodyInput.addEventListener("input", refreshTags);
    refreshTags();

    /* v5.32: в ИИ уходит только вопрос. Ни заголовок, ни текст заметки,
       ни папка не добавляются в запрос. */
    const aiBox = el("div", { class: "notes-ai-panel", hidden: true, "data-testid": "notes-ai-panel" });
    const aiInput = el("textarea", {
      rows: 2,
      placeholder: "Ваш вопрос",
      "aria-label": "Вопрос к ИИ",
      "data-testid": "notes-ai-question"
    });
    aiBox.append(
      aiInput,
      el("p", {
        class: "notes-hint notes-ai-privacy",
        text: "Заметка не отправляется в ИИ — уходит только ваш вопрос.",
        "data-testid": "notes-ai-privacy"
      })
    );
    const aiSend = el("button", { type: "button", class: "notes-mini", text: "Спросить", "data-testid": "notes-ai-send" });
    const aiAnswer = el("p", { class: "notes-idea notes-ai-answer", hidden: true, "data-testid": "notes-ai-answer" });
    const aiToText = el("button", { type: "button", class: "notes-mini", text: "В текст заметки", hidden: true, "data-testid": "notes-ai-to-text" });
    const aiToList = el("button", { type: "button", class: "notes-mini", text: "Как пункты списка", hidden: true, "data-testid": "notes-ai-to-list" });
    const aiActions = el("div", { class: "notes-ai-actions", hidden: true }, aiToText, aiToList);
    aiBox.append(el("div", { class: "notes-tools" }, aiSend), aiAnswer, aiActions);
    const ideaBtn = el("button", { type: "button", class: "notes-mini", text: "✦ Спросить ИИ", "data-testid": "notes-ai-ask" });
    ideaBtn.addEventListener("click", () => {
      aiBox.hidden = !aiBox.hidden;
      if (!aiBox.hidden) setTimeout(() => aiInput.focus({ preventScroll: true }), 30);
    });
    let aiReply = "";
    const setAiReply = text => {
      aiReply = String(text || "").trim();
      aiAnswer.textContent = aiReply;
      aiAnswer.hidden = !aiReply;
      aiActions.hidden = !aiReply;
      aiToText.hidden = !aiReply;
      aiToList.hidden = !aiReply;
    };
    const askAi = () => {
      const question = String(aiInput.value || "").trim();
      if (!question) { setAiReply(""); aiInput.focus({ preventScroll: true }); return; }
      const ai = ctx.app?.aiTutor || ctx.hub?.ai;
      if (!ai || typeof ai.callText !== "function") {
        setAiReply("ИИ недоступен. Проверьте ключ в настройках ИИ и повторите вопрос.");
        return;
      }
      aiSend.disabled = true;
      aiAnswer.hidden = false;
      aiAnswer.textContent = "Думаю…";
      aiActions.hidden = true;
      void (async () => {
        try {
          const result = await ai.callText({
            system: "Ты полезный помощник. Отвечай по-русски, по существу и без лишних вступлений.",
            user: buildPrivacySafeNoteAiPrompt(question),
            profile: "fast",
            maxTokens: 1400,
            thinking: "fast",
            timeoutMs: 30000
          });
          const answer = String(typeof result === "string" ? result : (result?.text || "")).trim();
          if (!answer) throw new Error("пустой ответ модели");
          setAiReply(answer);
        } catch (error) {
          const reason = error?.name === "AbortError" ? "ИИ не ответил за 30 секунд" : (error?.message || "нет сети или ключа");
          setAiReply("Не удалось получить ответ: " + reason.replace(/\.$/, "") + ". Проверьте интернет и ключ ИИ, затем повторите вопрос.");
        } finally {
          aiSend.disabled = false;
        }
      })();
    };
    aiSend.addEventListener("click", askAi);
    aiToText.addEventListener("click", () => {
      if (!aiReply) return;
      const prose = bodyInput.value.trimEnd();
      bodyInput.value = prose ? `${prose}\n\n${aiReply}` : aiReply;
      refreshTags();
      bodyInput.focus({ preventScroll: true });
    });
    aiToList.addEventListener("click", () => {
      if (!aiReply) return;
      const rows = aiReply.split("\n")
        .map(line => cleanNoteChecklistItemText(line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "")))
        .filter(Boolean);
      for (const text of rows) checklistItems.push({ checked: false, text });
      if (rows.length) {
        renderChecklist();
        refreshTags();
        notify(`Добавлено пунктов: ${rows.length}.`);
      }
    });
    const checklistEditor = el("div", { class: "notes-checklist-editor", "data-testid": "notes-checklist-editor" });
    const syncChecklistBody = () => {
      refreshTags();
    };
    const renderChecklist = () => {
      checklistEditor.replaceChildren();
      if (!checklistItems.length) {
        checklistEditor.append(el("p", { class: "notes-hint", text: "Чек-лист: добавьте первый пункт." }));
        return;
      }
      checklistItems.forEach((item, index) => {
        const row = el("div", { class: "notes-checklist-row" });
        const box = el("input", { type: "checkbox", "aria-label": "Пункт выполнен" });
        box.checked = Boolean(item.checked);
        box.addEventListener("change", () => { item.checked = box.checked; syncChecklistBody(); });
        const input = el("input", { type: "text", class: "notes-checklist-input", placeholder: "Пункт", "aria-label": "Текст пункта", value: item.text || "" });
        input.addEventListener("input", () => { item.text = input.value; syncChecklistBody(); });
        const remove = el("button", { type: "button", class: "notes-checklist-remove", text: "×", "aria-label": "Удалить пункт" });
        remove.addEventListener("click", () => { checklistItems.splice(index, 1); renderChecklist(); syncChecklistBody(); });
        row.append(box, input, remove);
        checklistEditor.append(row);
      });
    };
    renderChecklist();
    const boxToggle = el("button", { type: "button", class: "notes-mini", text: "☑ Добавить пункт", "data-testid": "notes-checkbox" });
    boxToggle.addEventListener("click", () => {
      checklistItems.push({ checked: false, text: "" });
      renderChecklist();
      syncChecklistBody();
      /* v5.42 (AUDIT-W2): фокус — в только что добавленный (последний) пункт. */
      const inputs = checklistEditor.querySelectorAll(".notes-checklist-input");
      inputs[inputs.length - 1]?.focus?.();
    });

    /* Папка выбирается прямо в редакторе; секретная папка сюда не попадает. */
    const folderSelect = el("select", { class: "notes-folder-select", "aria-label": "Папка заметки", "data-testid": "notes-folder-select" });
    for (const folder of NOTE_USER_FOLDERS) {
      const option = el("option", { value: folder.id, text: folder.title });
      if (normalizeFolderId(existing?.folder) === folder.id) option.selected = true;
      folderSelect.append(option);
    }
    if (!existing) folderSelect.value = state.folder === "all" ? "main" : normalizeFolderId(state.folder);
    let secretToggle = null;
    if (!secret && !existing && state.secretUnlocked) {
      const secretBox = el("input", { type: "checkbox", "data-testid": "notes-secret-mode" });
      secretBox.addEventListener("change", () => { secretMode = Boolean(secretBox.checked); folderSelect.disabled = secretMode; });
      secretToggle = el("label", { class: "notes-secret-mode" }, secretBox, el("span", { text: "Секретная папка 🔒" }));
    }

    const error = el("p", { class: "notes-error", hidden: true });
    const save = el("button", { type: "button", class: "notes-primary", text: existing ? "Сохранить" : "Добавить", "data-testid": "notes-save" });
    save.addEventListener("click", () => {
      const asSecret = secret || secretMode;
      const cleanChecklist = checklistItems
        .map(item => ({ checked: Boolean(item.checked), text: cleanNoteChecklistItemText(item.text) }))
        .filter(item => item.text);
      /* v5.42 (AUDIT-W2): строки «- [ ] пункт», набранные прямо в тексте по подсказке
         плейсхолдера, больше не теряются — переносим их в чек-лист без дублей. */
      const typed = parseNoteChecklist(bodyInput.value);
      const seenLines = new Set(cleanChecklist.map(item => item.text));
      for (const item of typed) {
        const text = cleanNoteChecklistItemText(item.text);
        if (!text || seenLines.has(text)) continue;
        seenLines.add(text);
        cleanChecklist.push({ checked: Boolean(item.checked), text });
      }
      const draft = normalizeNote({
        ...existing,
        title: titleInput.value,
        body: replaceNoteChecklist(bodyInput.value, cleanChecklist),
        folder: asSecret ? "secret" : normalizeFolderId(folderSelect.value),
        /* v5.42: undefined заставляет normalizeNote пересчитать #теги при edit. */
        tags: undefined,
        updatedAt: Date.now(),
        createdAt: existing?.createdAt || Date.now()
      });
      if (!draft) { error.textContent = "Нужен заголовок или текст."; error.hidden = false; return; }
      void (async () => {
        if (asSecret) {
          const next = existing
            ? state.secretNotes.map(note => note.id === existing.id ? draft : note)
            : [...state.secretNotes, draft];
          if (await persistSecretNotes(next)) { dialog.close(); paint(); notify("Секретная заметка сохранена."); }
          return;
        }
        const notes = getNotes().slice();
        const index = notes.findIndex(note => note.id === draft.id);
        if (index >= 0) notes.splice(index, 1, draft); else notes.unshift(draft);
        if (await saveAll(notes)) { dialog.close(); paint(); notify("Заметка сохранена."); }
      })();
    });

    const remove = existing ? el("button", { type: "button", class: "notes-danger", text: "Удалить" }) : null;
    if (remove) {
      remove.addEventListener("click", () => {
        void (async () => {
          if (secret) {
            const next = state.secretNotes.filter(note => note.id !== existing.id);
            if (await persistSecretNotes(next)) { dialog.close(); paint(); notify("Секретная заметка удалена."); }
            return;
          }
          rememberNoteTombstone(existing.id);
          const trashed = existing.folder === "secret" ? null : addTrashItem({
            kind: "note",
            title: existing.title,
            meta: `Папка: ${folderTitle(existing.folder)}`,
            payload: existing
          });
          if (await saveAll(getNotes().filter(note => note.id !== existing.id))) {
            dialog.close();
            paint();
            notify(trashed ? "Заметка удалена · в корзине 7 дн." : "Заметка удалена.");
          }
        })();
      });
    }

    const dialogBody = el("div", { class: "notes-dialog-body" });
    dialogBody.append(titleInput, bodyInput, secret ? el("p", { class: "notes-meta", text: "Папка: Секретная" }) : folderSelect);
    if (secretToggle) dialogBody.append(secretToggle);
    dialogBody.append(tagLine, el("div", { class: "notes-tools" }, ideaBtn, boxToggle), aiBox, checklistEditor, error, save);
    if (remove) dialogBody.append(remove);
    dialog.append(headRow, dialogBody);
    root.append(dialog);
    dialog.addEventListener("close", () => dialog.remove());
    dialog.showModal();
    setTimeout(() => titleInput.focus({ preventScroll: true }), 40);
  }

  function openSecretDialog() {
    const hasContainer = Boolean(readSecretContainer());
    const dialog = el("dialog", { class: "notes-dialog", "aria-label": "Секретная папка" });
    const headRow = el("div", { class: "sheet-heading" });
    const close = el("button", { type: "button", text: "Закрыть" });
    close.addEventListener("click", () => dialog.close());
    headRow.append(el("h2", { text: "Секретная папка" }), close);

    const passInput = el("input", { type: "password", placeholder: "Пароль №1", "aria-label": "Пароль секретной папки", "data-testid": "notes-secret-pass", autocomplete: "new-password" });
    const repeatInput = hasContainer ? null : el("input", { type: "password", placeholder: "Повторите пароль", "aria-label": "Повтор пароля", "data-testid": "notes-secret-repeat", autocomplete: "new-password" });
    /* v5.20: цифровая клавиатура для Пароля №1; шифрование и вывод ключа не меняются. */
    for (const input of [passInput, repeatInput]) {
      if (!input) continue;
      input.setAttribute("inputmode", "numeric");
      input.setAttribute("pattern", "[0-9]*");
      input.setAttribute("autocomplete", "off");
    }
    const error = el("p", { class: "notes-error", hidden: true });
    const hint = el("p", { class: "notes-hint", text: "Пароль №1 защищает только эту папку. Он хранится лишь в вашей памяти — восстановить его нельзя." });
    const submit = el("button", { type: "button", class: "notes-primary", text: hasContainer ? "Открыть" : "Задать пароль", "data-testid": "notes-secret-submit" });

    submit.addEventListener("click", () => {
      const password = passInput.value || "";
      if (password.length < 6) { error.textContent = "Пароль должен быть не короче 6 символов."; error.hidden = false; return; }
      if (!hasContainer && repeatInput && repeatInput.value !== password) { error.textContent = "Пароли не совпадают."; error.hidden = false; return; }
      submit.disabled = true;
      void (async () => {
        try {
          if (!hasContainer) {
            const created = await sealWithPassword([], password);
            if (!writeSecretContainer(created)) { error.textContent = "Не удалось создать папку."; error.hidden = false; return; }
            state.secretUnlocked = true;
            state.secretPassword = password;
            state.secretNotes = [];
            dialog.close();
            paint();
            notify("Секретная папка создана.");
            return;
          }
          const containerData = readSecretContainer();
          const opened = await openSealed(containerData, password);
          if (!Array.isArray(opened)) { error.textContent = "Неверный пароль."; error.hidden = false; return; }
          state.secretUnlocked = true;
          state.secretPassword = password;
          state.secretNotes = opened.map(normalizeNote).filter(Boolean);
          dialog.close();
          paint();
          notify("Секретная папка открыта.");
        } finally { submit.disabled = false; }
      })();
    });

    dialog.append(headRow, hint, passInput);
    if (repeatInput) dialog.append(repeatInput);
    dialog.append(error, submit);
    root.append(dialog);
    dialog.addEventListener("close", () => dialog.remove());
    dialog.showModal();
    setTimeout(() => passInput.focus({ preventScroll: true }), 40);
  }

  state.notes = await loadNotes();
  paint();

  /* Бэкап: обычные заметки (включая папки) с уровня модуля; секретная папка не попадает. */
  return () => unmount();
}

export function unmount() {
  if (!mounted) return;
  try { mounted.teardown?.(); } catch { /* очистка не критична */ }
  mounted.root.remove();
  mounted = null;
}











