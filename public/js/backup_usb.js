import { normalizeTypography, normalizeModulePrefs } from "./module_settings.js";
/* v4.0 MONOLITH: ежемесячный бэкап на флешку.
   Чистое ядро: shouldRemindUsbBackup() и createZipBlob() без DOM и без внешних библиотек.
   Провайдеры данных регистрируются снаружи (registerBackupProvider), поэтому Этапы 2–4
   добавляют свои файлы в тот же .zip без правок этого модуля. */

import { registerBackupProvider, getBackupProviders, listBackupProviders, getBackupProvider } from "./backup_registry.js";
import { LAST_BACKUP_LS, readLearningRegistry, mergeLearningRegistry, writeLearningRegistry, readLearningExtras, writeLearningExtras, mergeTwoDbVocab, VOCAB_TWO_DB_LS } from "./sync_merge.js";
/* v5.6: реестр секций нужен Хабу через этот модуль — реэкспорт без второго импорта. */
export { getBackupProviders };
import { localDayKey } from "./time.js";
/* v5.51: чистые локальные слияния для новых несекретных секций USB-бэкапа. */
import { readKnownWords, writeKnownWords, readUnknownQueue, writeUnknownQueue, upsertUnknownQueueItems, cleanLemma, storage as appStorage } from "./storage.js";
import { safeZipPath } from "./zip.js";

/* v4.6 (P2-3): реестр живёт в backup_registry.js; здесь — только реэкспорт для совместимости. */
export { registerBackupProvider, listBackupProviders, getBackupProvider, localDayKey };

export const APP_VERSION = "5.90";
/* v4.6 (P3-10): версия схемы архива. Архив из БУДУЩЕЙ версии открывается с предупреждением. */
export const BACKUP_SCHEMA_VERSION = 2;

export const USB_LAST_LS = "hub_last_usb_backup_at";
export const USB_LAST_TS_LS = "hub_last_usb_backup_ts";

/* v5.21: сводка «Диагностика данных и бэкапа».
   Чистая функция: копирует ТОЛЬКО разрешённые поля и никогда не возвращает ключи,
   пароли, PIN, токены или иные секреты. */
export function maskWorkspaceId(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (raw.length <= 6) return "••••";
  return `${raw.slice(0, 2)}…${raw.slice(-3)}`;
}

export function buildDataDiagnostics(input = {}) {
  const source = input && typeof input === "object" ? input : {};
  const account = source.account && typeof source.account === "object" ? source.account : {};
  const email = String(account.email || "").trim();
  const signed = Boolean(account.signed || email);
  const status = String(account.status || (signed ? "signed" : "signedout"));
  const workspaceId = String(source.workspaceId || "").trim();
  const modules = (Array.isArray(source.modules) ? source.modules : []).map(item => ({
    name: String(item?.name || "Модуль"),
    cloud: Boolean(item?.cloud),
    localCount: Math.max(0, Number(item?.localCount) || 0),
    lastSync: Math.max(0, Number(item?.lastSync) || 0)
  }));
  const usbLastTs = Math.max(0, Number(source.usbLastTs ?? source.lastUsbBackupTs) || 0);
  const storage = source.storage && typeof source.storage === "object" ? source.storage : {};
  const aiKeyCount = Math.max(0, Number(source.aiKeyCount) || 0);
  return {
    account: {
      signed,
      email: signed ? (email || "Google-аккаунт") : "Не выполнен вход",
      status,
      sync: signed ? "Облако доступно" : "Только устройство"
    },
    expenses: {
      connected: Boolean(workspaceId),
      workspaceId: workspaceId ? maskWorkspaceId(workspaceId) : "Локальный кошелёк",
      label: workspaceId ? `Подключён · ${maskWorkspaceId(workspaceId)}` : "Локальный кошелёк"
    },
    modules,
    usb: {
      lastTs: usbLastTs,
      lastLabel: usbLastTs ? new Date(usbLastTs).toLocaleString("ru-RU") : "Ещё не выполнялся",
      includes: [
        "Planner", "Habits", "Notes", "Expenses", "Roadmap", "SRS/Dictionary",
        "Reading progress", "News", "Pronunciation", "Themes",
        "Знакомые слова и очередь незнакомых", "Журнал Runglish",
        "Сейф: документы и карты (зашифровано)", "Секретная папка (зашифровано)"
      ],
      deviceOnly: ["OPFS: тяжёлые книги и аудио; офлайн-пакеты", `Ключи ИИ: ${aiKeyCount} (только количество, вне USB)`]
    },
    storage: {
      usage: Math.max(0, Number(storage.usage) || 0),
      quota: Math.max(0, Number(storage.quota) || 0)
    },
    ai: { keyCount: aiKeyCount }
  };
}

export function dataDiagnosticsSummary(diag = {}) {
  const d = diag && typeof diag === "object" ? diag : {};
  const lines = [];
  lines.push(`Аккаунт: ${d.account?.email || "Не выполнен вход"}`);
  lines.push(`Sync: ${d.account?.sync || "Только устройство"}`);
  lines.push(`Расходы: ${d.expenses?.label || "Локальный кошелёк"}`);
  lines.push("Модули:");
  for (const item of Array.isArray(d.modules) ? d.modules : []) {
    lines.push(`- ${item.name}: ${item.cloud ? "Облако ✓" : "Только устройство"}, локально ${item.localCount}`);
  }
  lines.push(`USB: ${d.usb?.lastLabel || "Ещё не выполнялся"}`);
  const usage = Number(d.storage?.usage) || 0;
  const quota = Number(d.storage?.quota) || 0;
  lines.push(`Хранилище: ${usage} Б из ${quota} Б (приблизительно)`);
  lines.push(`Ключи ИИ: ${Number(d.ai?.keyCount) || 0} (значения не включены)`);
  return lines.join("\n");
}
export const USB_INTERVAL_LS = "hub_usb_backup_interval_days";
export const USB_INTERVAL_OPTIONS = Object.freeze([14, 30, 60, 0]);
export const USB_DEFAULT_INTERVAL = 30;
export const USB_SNOOZE_MS = 3 * 86400000;
export const USB_SNOOZE_LS = "hub_usb_backup_snooze_until";
export const BACKUP_FILENAME = (date = new Date()) => `life-hub-backup-${localDayKey(date)}.zip`;

const DAY_MS = 86400000;

/* Ровно один вопрос: «пора напомнить про флешку?». Ничего не блокирует Ридер. */
export function shouldRemindUsbBackup(lastTs, intervalDays, nowTs = Date.now()) {
  const interval = Number(intervalDays);
  if (!Number.isFinite(interval) || interval <= 0) return false;
  const now = Number(nowTs);
  if (!Number.isFinite(now)) return false;
  const last = Number(lastTs);
  if (!Number.isFinite(last) || last <= 0) return true;
  if (last > now) return false;
  return now - last >= interval * DAY_MS;
}

/* ---------- CRC32 (собственная таблица, без зависимостей) ---------- */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let bit = 0; bit < 8; bit++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32Of(bytes) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

const encoder = new TextEncoder();

function toBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return encoder.encode(String(value ?? ""));
}

function dosDateTime(date) {
  const d = date instanceof Date && Number.isFinite(date.getTime()) ? date : new Date();
  const year = Math.max(1980, d.getFullYear());
  const time = ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((Math.floor(d.getSeconds() / 2)) & 31);
  const day = (((year - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31);
  return { time, day };
}

/* Чистый генератор валидного ZIP (метод store, UTF-8 имена). Возвращает Blob. */
export function createZipBlob(entries, { now = new Date() } = {}) {
  const list = (Array.isArray(entries) ? entries : []).map(entry => {
    const name = String(entry?.name ?? "").replace(/\\/g, "/").replace(/^\/+/, "");
    if (!name || name.includes("..")) throw new Error("Недопустимое имя файла в архиве.");
    const bytes = toBytes(entry?.data);
    return { name, bytes, crc: crc32Of(bytes) };
  });
  const { time, day } = dosDateTime(now);
  const chunks = [];
  const central = [];
  let offset = 0;

  for (const item of list) {
    const nameBytes = encoder.encode(item.name);
    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034B50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, time, true);
    lv.setUint16(12, day, true);
    lv.setUint32(14, item.crc, true);
    lv.setUint32(18, item.bytes.length, true);
    lv.setUint32(22, item.bytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);

    const head = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(head.buffer);
    cv.setUint32(0, 0x02014B50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, day, true);
    cv.setUint32(16, item.crc, true);
    cv.setUint32(20, item.bytes.length, true);
    cv.setUint32(24, item.bytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    head.set(nameBytes, 46);

    chunks.push(local, item.bytes);
    central.push(head);
    offset += local.length + item.bytes.length;
  }

  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054B50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, list.length, true);
  ev.setUint16(10, list.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const type = "application/zip";
  if (typeof Blob !== "undefined") return new Blob([...chunks, ...central, end], { type });
  const all = new Uint8Array(offset + centralSize + 22);
  let cursor = 0;
  for (const part of [...chunks, ...central, end]) { all.set(part, cursor); cursor += part.length; }
  return all;
}

/* v4.4 (P0-2/P1-11): 12 сфер MONOLITH. Раньше провайдер регистрировался только при открытии
   модуля, поэтому «Экспортировать» из Хаба сохранял 2–3 секции вместо всех. */
export const BACKUP_SECTIONS = Object.freeze([
  "reader_en", "roadmap", "expenses", "habits", "ru_reader", "translator",
  "pronunciation", "notes", "notes_secret", "vault_docs", "vault_cards", "news",
  "vocab_triage", "runglish", "inspiration", "math", "clayden", "planner",
  /* v5.76 (P0-6): журналы, черновики и режимы обучения — в том же архиве. */
  "learning_progress"
]);
export const BACKUP_BUILTIN_SECTIONS = Object.freeze(["reader_en", "roadmap"]);

/* Ленивая загрузка провайдеров: модуль подгружается и сам регистрирует экспорт/импорт.
   Ничего не грузится при обычном старте приложения — только перед бэкапом/восстановлением. */
const PROVIDER_LOADERS = Object.freeze({
  expenses: () => import("./modules/expenses.js"),
  habits: () => import("./modules/habits.js"),
  ru_reader: () => import("./modules/ru_reader.js"),
  translator: () => import("./modules/translator.js"),
  pronunciation: () => import("./modules/pronunciation.js"),
  notes: () => import("./modules/notes.js"),
  vault_docs: () => import("./modules/vault.js"),
  /* v5.13 (B-05): карты — отдельная несекретная секция, не зависит от Сейфа. */
  vault_cards: () => import("./modules/vault.js"),
  news: () => import("./modules/news.js"),
  inspiration: () => import("./modules/inspiration.js"),
  notes_secret: () => import("./modules/notes.js"),
  math: () => import("./modules/math_embed.js"),
  /* v5.67: прогресс Clayden регистрирует тот же модуль интерактивных книг. */
  clayden: () => import("./modules/math_embed.js"),
  planner: () => import("./modules/planner.js")
});

let loadingProviders = null;

export async function loadAllBackupProviders() {
  if (loadingProviders) return loadingProviders;
  loadingProviders = (async () => {
    for (const [id, load] of Object.entries(PROVIDER_LOADERS)) {
      if (getBackupProviders().has(id)) continue;
      try { await load(); } catch { /* модуль недоступен — остальные секции всё равно соберутся */ }
    }
    return listBackupProviders();
  })();
  try { return await loadingProviders; } finally { loadingProviders = null; }
}

export function readJsonLS(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch { return fallback; }
}

export function writeJsonLS(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; }
  catch { return false; }
}

/* ================= v5.76 (P0-6): долговременный учебный прогресс =================
   Девять ключей переживают USB-восстановление без потери старых записей:
   дневник конвейера объединяется по дням, журнал повторений — по отметке,
   письменные и speaking-сессии — по id и времени, ошибки — по нормализованной
   фразе. Секретов здесь нет по построению. */
export const LEARNING_BACKUP_TYPE = "hub_learning_progress_backup";
export function exportLearningProgressBackup() {
  return {
    type: LEARNING_BACKUP_TYPE,
    version: 5.81,
    exportedAt: new Date().toISOString(),
    entries: readLearningRegistry(),
    ...readLearningExtras()
  };
}
export function importLearningProgressBackup(payload = {}) {
  const local = readLearningRegistry();
  const incoming = payload?.entries && typeof payload.entries === "object" && !Array.isArray(payload.entries) ? payload.entries : {};
  const merged = mergeLearningRegistry(local, incoming, { prefer: "local" });
  writeLearningRegistry(merged);
  writeLearningExtras(payload);
  const extras = readLearningExtras();
  return { keys: Object.keys(merged).length, goalDone: extras.reading.goalDone, books: Object.keys(extras.reading.lastSeen).length };
}

/* ================= v5.51: несекретные секции USB-бэкапа =================
   Только локальные учебные данные. Секреты (Сейф, заметки-сейф, ключи ИИ)
   сюда не попадают по построению: читаются ровно перечисленные ключи. */

export const VOCAB_TRIAGE_BACKUP_TYPE = "hub_vocab_triage_backup";
/* vocab_triage: hub_known_words_v1 объединяется по union, а hub_unknown_queue_v1 —
   по lemma с исключением уже знакомых слов. Секреты сюда не попадают. */
export function exportVocabTriageBackup() {
  return {
    type: VOCAB_TRIAGE_BACKUP_TYPE,
    version: 5.61,
    exportedAt: new Date().toISOString(),
    known: readKnownWords(),
    queue: readUnknownQueue(),
    /* v5.84: две базы слов (known / unknown → active) едут в том же файле. */
    twoDb: readJsonLS(VOCAB_TWO_DB_LS, null)
  };
}

export function importVocabTriageBackup(payload = {}) {
  const localKnown = readKnownWords();
  const incomingKnown = payload?.known && typeof payload.known === "object" ? payload.known : {};
  const seen = new Set();
  const lemmas = [];
  for (const item of [...(Array.isArray(localKnown.lemmas) ? localKnown.lemmas : []), ...(Array.isArray(incomingKnown.lemmas) ? incomingKnown.lemmas : [])]) {
    const lemma = cleanLemma(item);
    if (!lemma || seen.has(lemma)) continue;
    seen.add(lemma);
    lemmas.push(lemma);
  }
  const known = writeKnownWords({
    lemmas,
    calibratedCount: Math.max(Number(localKnown.calibratedCount) || 0, Number(incomingKnown.calibratedCount) || 0),
    updatedAt: Date.now()
  });
  const knownSet = new Set(known.lemmas);
  /* Локальная очередь не теряется: убираем только то, что уже стало знакомым. */
  const localQueue = readUnknownQueue();
  writeUnknownQueue({ items: localQueue.items.filter(item => !knownSet.has(item.lemma)), updatedAt: localQueue.updatedAt });
  const incomingQueue = payload?.queue && typeof payload.queue === "object" ? payload.queue : {};
  const fresh = (Array.isArray(incomingQueue.items) ? incomingQueue.items : [])
    .filter(item => item && typeof item === "object")
    .map(item => ({ ...item, lemma: cleanLemma(item.lemma) }))
    .filter(item => item.lemma && !knownSet.has(item.lemma));
  upsertUnknownQueueItems(fresh);
  /* v5.84: две базы сливаются без потерь и без воскрешения удалённых слов.
     Старые ZIP без twoDb импортируются как раньше. */
  const incomingTwoDb = payload?.twoDb && typeof payload.twoDb === "object" ? payload.twoDb : null;
  if (incomingTwoDb) {
    try { writeJsonLS(VOCAB_TWO_DB_LS, mergeTwoDbVocab(readJsonLS(VOCAB_TWO_DB_LS, null), incomingTwoDb, Date.now())); }
    catch (error) { console.warn("backup two db:", error); }
  }
  /* v5.85 (P0-1): открытый движок «Слов» не должен перезаписать восстановленное. */
  try {
    if (typeof CustomEvent !== "undefined" && typeof globalThis.dispatchEvent === "function") globalThis.dispatchEvent(new CustomEvent("hub:backup-restored", { detail: { section: "vocab" } }));
  } catch { /* событие не критично */ }
  return { known: known.lemmas.length, queued: readUnknownQueue().items.length };
}

export const RUNGLISH_BACKUP_TYPE = "hub_runglish_backup";
function runglishEntries(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") {
    if (Array.isArray(value.entries)) return value.entries;
    if (Array.isArray(value.items)) return value.items;
  }
  return [];
}
function runglishKey(entry) {
  if (!entry || typeof entry !== "object") return "";
  const id = String(entry.id || "").trim();
  if (id) return `id:${id}`;
  const stamp = String(entry.timestamp ?? entry.at ?? entry.createdAt ?? "").trim();
  if (stamp) return `t:${stamp}`;
  try { return `j:${JSON.stringify(entry)}`; } catch { return ""; }
}
export function exportRunglishBackup() {
  const raw = readJsonLS("hub_runglish_log_v1", []);
  return { type: RUNGLISH_BACKUP_TYPE, version: 5.61, exportedAt: new Date().toISOString(), entries: runglishEntries(raw) };
}
export function importRunglishBackup(payload = {}) {
  const raw = readJsonLS("hub_runglish_log_v1", []);
  const localEntries = runglishEntries(raw);
  const seen = new Set();
  const merged = [];
  for (const entry of [...localEntries, ...runglishEntries(payload)]) {
    const key = runglishKey(entry);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(entry);
  }
  const next = Array.isArray(raw) || !raw ? merged : { ...raw, entries: merged, updatedAt: Date.now() };
  writeJsonLS("hub_runglish_log_v1", next);
  return { imported: Math.max(0, merged.length - localEntries.length), total: merged.length };
}

export const NEWS_CORE_BACKUP_TYPE = "hub_news_core_backup";
function newsCardKey(item) {
  if (!item || typeof item !== "object") return "";
  const id = String(item.id || "").trim();
  if (id) return `id:${id}`;
  const url = String(item.url || "").trim();
  const title = String(item.title || "").trim();
  return url || title ? `u:${url}|t:${title}` : "";
}
export function exportNewsCoreBackup() {
  return {
    type: NEWS_CORE_BACKUP_TYPE,
    version: 5.61,
    exportedAt: new Date().toISOString(),
    digest: readJsonLS("hub_news_digest_v1", []),
    prefs: readJsonLS("hub_news_prefs_v1", {})
  };
}
export function importNewsCoreBackup(payload = {}) {
  const local = readJsonLS("hub_news_digest_v1", []);
  const localItems = Array.isArray(local) ? local : [];
  const incoming = Array.isArray(payload?.digest) ? payload.digest : (Array.isArray(payload?.items) ? payload.items : []);
  const seen = new Set();
  const merged = [];
  for (const item of [...localItems, ...incoming]) {
    const key = newsCardKey(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
    if (merged.length >= 40) break;
  }
  writeJsonLS("hub_news_digest_v1", merged);
  const localPrefs = readJsonLS("hub_news_prefs_v1", {});
  const incomingPrefs = payload?.prefs && typeof payload.prefs === "object" ? payload.prefs : {};
  if (Object.keys(incomingPrefs).length) writeJsonLS("hub_news_prefs_v1", { ...(localPrefs && typeof localPrefs === "object" ? localPrefs : {}), ...incomingPrefs });
  return { cards: merged.length };
}

/* Регистрация идемпотентна: повторная загрузка модуля не плодит секции.
   Секреты сюда не попадают — только три явных несекретных набора. */
try {
  registerBackupProvider("vocab_triage", exportVocabTriageBackup, importVocabTriageBackup);
  registerBackupProvider("runglish", exportRunglishBackup, importRunglishBackup);
  registerBackupProvider("news", exportNewsCoreBackup, importNewsCoreBackup);
  registerBackupProvider("learning_progress", exportLearningProgressBackup, importLearningProgressBackup);
} catch { /* реестр недоступен — остальной бэкап работает */ }

export function readUsbBackupState() {
  let lastAt = 0, intervalDays = USB_DEFAULT_INTERVAL, snoozeUntil = 0;
  try {
    lastAt = Number(localStorage.getItem(USB_LAST_TS_LS) || localStorage.getItem(USB_LAST_LS)) || 0;
    const raw = localStorage.getItem(USB_INTERVAL_LS);
    intervalDays = raw === null ? USB_DEFAULT_INTERVAL : Number(raw);
    if (!USB_INTERVAL_OPTIONS.includes(intervalDays)) intervalDays = USB_DEFAULT_INTERVAL;
    snoozeUntil = Number(localStorage.getItem(USB_SNOOZE_LS)) || 0;
  } catch { /* хранилище недоступно — напоминание просто не появится */ }
  return { lastAt, intervalDays, snoozeUntil };
}

export function writeUsbBackupState(patch = {}) {
  try {
    if ("lastAt" in patch) {
      const at = String(Number(patch.lastAt) || 0);
      localStorage.setItem(USB_LAST_LS, at);
      localStorage.setItem(USB_LAST_TS_LS, at);
      if (Number(at)) localStorage.setItem(LAST_BACKUP_LS, at);
    }
    if ("intervalDays" in patch) localStorage.setItem(USB_INTERVAL_LS, String(Number(patch.intervalDays) || 0));
    if ("snoozeUntil" in patch) localStorage.setItem(USB_SNOOZE_LS, String(Number(patch.snoozeUntil) || 0));
    return true;
  } catch { return false; }
}

/* v5.80: настройки из hub_prefs.json, которые раньше терялись при восстановлении.
   Возвращает число применённых полей. */
export function applyUsbExtraPrefs(data, storage = globalThis.localStorage) {
  if (!data || typeof data !== "object" || !storage) return 0;
  const json = (key, fallback) => {
    try { return JSON.parse(storage.getItem(key) || "null") ?? fallback; } catch { return fallback; }
  };
  let touched = 0;
  const put = (key, value) => { try { storage.setItem(key, value); touched += 1; } catch { /* приватный режим */ } };
  const interval = data.usb?.intervalDays;
  if (USB_INTERVAL_OPTIONS.includes(Number(interval)) && interval !== null && interval !== undefined) {
    put(USB_INTERVAL_LS, String(Number(interval)));
  }
  if (typeof data.quietMode === "boolean") {
    put("hub_quiet_mode_v1", data.quietMode ? "1" : "0");
    try { storage.setItem("hub_quiet_mode_at_v1", String(Date.now())); } catch { /* приватный режим */ }
  }
  if (data.englishReminders && typeof data.englishReminders === "object") {
    const local = json("hub_english_reminders_v1", null);
    /* Более новое локальное время не затираем старым архивом. */
    if (!local || Number(data.englishReminders.updatedAt || 0) >= Number(local.updatedAt || 0)) {
      put("hub_english_reminders_v1", JSON.stringify(data.englishReminders));
    }
  }
  if (Array.isArray(data.photoHidden)) {
    const local = json("ear_photo_hidden_v1", []);
    const union = new Set([...(Array.isArray(local) ? local : []), ...data.photoHidden]
      .map(item => String(item || "").toLowerCase()).filter(Boolean));
    put("ear_photo_hidden_v1", JSON.stringify([...union]));
  }
  return touched;
}

/* ---------- v5.62: спокойный индикатор «Здоровье бэкапа» ---------- */
export const BACKUP_HEALTH_HIDE_LS = "hub_backup_health_hide_until_v1";

export function evaluateBackupHealth({ lastBackupAt, intervalDays = 30, now = Date.now(), hasUserData = true } = {}) {
  const interval = Number.isFinite(Number(intervalDays)) ? Math.round(Number(intervalDays)) : 30;
  const timestamp = Number(now instanceof Date ? now.getTime() : now);
  const current = Number.isFinite(timestamp) ? timestamp : Date.now();
  if (interval <= 0) {
    return { status: "off", daysAgo: null, intervalDays: interval, message: "Напоминание о бэкапе выключено" };
  }
  if (!hasUserData) {
    return { status: "off", daysAgo: null, intervalDays: interval, message: "Пока нечего сохранять" };
  }
  const last = Number(lastBackupAt) || 0;
  if (!(last > 0)) {
    return { status: "never", daysAgo: null, intervalDays: interval, message: "Бэкап: ещё не делали" };
  }
  const daysAgo = Math.max(0, Math.floor((current - last) / 86400000));
  if (daysAgo >= interval) {
    return { status: "due", daysAgo, intervalDays: interval, message: `Бэкап: ${daysAgo} дн. назад` };
  }
  return { status: "fresh", daysAgo, intervalDays: interval, message: `Бэкап: ${daysAgo === 0 ? "сегодня" : `${daysAgo} дн. назад`}` };
}

/* Читаем те же ключи, что и Настройки → Резервная копия, чтобы цифры совпадали. */
export function readBackupHealth(now = Date.now(), hasUserData = true) {
  const state = readUsbBackupState();
  let lastBackupAt = Number(state.lastAt) || 0;
  if (!lastBackupAt) {
    try { lastBackupAt = Number(localStorage.getItem(LAST_BACKUP_LS)) || 0; } catch { lastBackupAt = 0; }
  }
  return evaluateBackupHealth({ lastBackupAt, intervalDays: state.intervalDays, now, hasUserData });
}

export function backupHealthHidden(now = Date.now()) {
  try {
    const until = Number(localStorage.getItem(BACKUP_HEALTH_HIDE_LS)) || 0;
    return until > Number(now instanceof Date ? now.getTime() : now);
  } catch { return false; }
}

export function hideBackupHealth(now = Date.now()) {
  const base = Number(now instanceof Date ? now.getTime() : now) || Date.now();
  try { localStorage.setItem(BACKUP_HEALTH_HIDE_LS, String(base + 7 * 86400000)); return true; }
  catch { return false; }
}

/* v5.2 (USR-10): новый пользователь не видит баннер флешки над приветствием — компактная строка внизу,
   пока не прошло 7 дней использования; полный баннер вверху — когда данные накоплены. */
export const USB_NEW_USER_DAYS = 7;
export function usbBannerPlacement({ lastAt = null, firstSeenAt = null, now = Date.now() } = {}) {
  if (lastAt) return "top";
  const seen = Number(firstSeenAt);
  if (!Number.isFinite(seen) || seen <= 0) return "compact";
  return now - seen >= USB_NEW_USER_DAYS * 86400000 ? "top" : "compact";
}
export function usbBackupDue(state, nowTs = Date.now()) {
  const { lastAt, intervalDays, snoozeUntil } = state || {};
  if (snoozeUntil && Number(snoozeUntil) > nowTs) return false;
  return shouldRemindUsbBackup(lastAt, intervalDays, nowTs);
}

/* ---------- Секретные разделы: только в зашифрованном виде ---------- */
export const SECRET_BACKUP_PROVIDERS = Object.freeze(["notes_secret", "vault_docs"]);

/* Контейнер считается зашифрованным, только если он явно это заявляет:
   { sealed: true, cipher: "AES-256-GCM", ... }. Всё остальное в архив не попадает. */
/* v5.6 (P0-02): контейнер секретной папки заметок уже зашифрован локально
   (AES-256-GCM, Пароль №1) — его можно класть в архив, но только в этом виде. */
export function isLocalSealedPayload(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return false;
  if (!Number.isFinite(Number(payload.version))) return false;
  if (typeof payload.saltB64 !== "string" || !payload.saltB64) return false;
  if (!Number.isFinite(Number(payload.iterations))) return false;
  const body = payload.body;
  return Boolean(body) && typeof body === "object"
    && typeof body.ivB64 === "string" && body.ivB64.length > 0
    && typeof body.ctB64 === "string" && body.ctB64.length > 0;
}

export function isSealedPayload(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return false;
  if (payload.sealed !== true) return false;
  if (typeof payload.cipher !== "string" || !/aes-256-gcm/i.test(payload.cipher)) return false;
  return typeof payload.iv === "string" && typeof payload.ct === "string" && payload.iv.length > 0 && payload.ct.length > 0;
}

/* v4.4: единый подсчёт восстановленных записей по ответу любого провайдера.
   Приоритет: imported → written → сумма числовых полей (кроме служебных). */
export function importResultCount(result) {
  if (!result || typeof result !== "object") return 0;
  const asCount = value => (Number.isFinite(Number(value)) ? Math.max(0, Math.trunc(Number(value))) : null);
  const imported = asCount(result.imported);
  if (imported != null) return imported;
  const written = asCount(result.written);
  if (written != null) return written;
  let total = 0;
  for (const [key, value] of Object.entries(result)) {
    if (["skipped", "imported", "written", "habits", "logs"].includes(key)) continue;
    const count = asCount(value);
    if (count) total += count;
  }
  if (!total && (Number(result.habits) > 0 || Number(result.logs) > 0)) return Number(result.habits) + Number(result.logs);
  return total;
}

export function backupEntryName(id) {
  return SECRET_BACKUP_PROVIDERS.includes(id) ? `hub_${id}.enc.json` : `hub_${id}.json`;
}

/* ---------- v5.87 (P1-17/P1-18): свои звуки и файлы книг EN ---------- */
export const AMBIENT_BACKUP_INDEX = "ambient_custom/index.json";
export const BOOKS_EN_MANIFEST = "books_en_manifest.json";
/* Ровно те пределы, с которыми архив читается обратно (zip.js). */
export const USB_FILE_LIMIT = 64 * 1024 * 1024;
export const USB_ARCHIVE_BUDGET = 500 * 1024 * 1024;

async function blobBytes(blob) {
  return new Uint8Array(await blob.arrayBuffer());
}

/* Файлы одной книги из OPFS; аудио (.m4b) сюда не входит. */
async function readEnBookFiles(store, bookId) {
  const meta = JSON.parse(await (await store.readBookFile(bookId, "meta.json")).text());
  delete meta._ear_revision;
  const files = [{ path: "meta.json", bytes: encoder.encode(JSON.stringify(meta)) }];
  const required = (Array.isArray(meta.chapters) ? meta.chapters : []).map(chapter => String(chapter.file));
  const optional = [meta.cover, "context_dict.json"].filter(Boolean).map(String);
  for (const path of [...required, ...optional]) {
    let blob = null;
    try { blob = await store.readBookFile(bookId, path); }
    catch (error) { if (required.includes(path)) throw error; continue; }
    if (path.includes("..") || blob.size > USB_FILE_LIMIT) throw new Error("Файл книги не помещается в архив: " + path);
    files.push({ path, bytes: await blobBytes(blob) });
  }
  return files;
}

export async function collectEnBooksForBackup(store, { budget = USB_ARCHIVE_BUDGET } = {}) {
  const books = [];
  const skipped = [];
  let used = 0;
  for (const card of await store.listLocalBooks()) {
    if (card.source !== "opfs") continue; /* сессионные книги не сохранены на устройстве */
    try {
      const files = await readEnBookFiles(store, card.book_id);
      const size = files.reduce((sum, file) => sum + file.bytes.length, 0);
      if (used + size > budget) { skipped.push(card.title); continue; }
      used += size;
      books.push({ book_id: card.book_id, title: card.title, author: card.author, files });
    } catch { skipped.push(card.title); }
  }
  return { books, skipped };
}

export async function restoreAmbientLoopsFromArchive(archive, names, { importLoops = null } = {}) {
  if (!names.includes(AMBIENT_BACKUP_INDEX)) return 0;
  const index = await archive.json(AMBIENT_BACKUP_INDEX);
  const items = [];
  for (const loop of Array.isArray(index?.loops) ? index.loops : []) {
    const file = String(loop?.file || "");
    if (!/^ambient_custom\/[A-Za-z0-9_-]+\.audio$/.test(file) || !names.includes(file)) continue;
    try {
      const blob = new Blob([await (await archive.blob(file)).arrayBuffer()], { type: String(loop.type || "audio/mpeg") });
      items.push({ id: String(loop.id || ""), name: String(loop.name || ""), savedAt: Number(loop.savedAt) || 0, blob });
    } catch { /* один звук не ломает остальные */ }
  }
  const save = importLoops || (await import("./ambient.js")).importAmbientCustomLoops;
  return save(items);
}

/* Книги возвращаются через обычный импорт ZIP (те же проверки). Уже стоящая
   на устройстве книга не перезаписывается, позиции чтения не трогаются. */
export async function restoreEnBooksFromArchive(archive, names, store = appStorage) {
  const summary = { restored: [], kept: 0, failed: 0 };
  if (!names.includes(BOOKS_EN_MANIFEST)) return summary;
  const index = await archive.json(BOOKS_EN_MANIFEST);
  const existing = new Set((await store.listLocalBooks()).map(book => book.book_id));
  for (const book of Array.isArray(index?.books) ? index.books : []) {
    const dir = String(book?.dir || "");
    if (!/^books_en\/\d+$/.test(dir)) continue;
    if (existing.has(book.book_id)) { summary.kept += 1; continue; }
    try {
      const entries = [];
      for (const path of Array.isArray(book.files) ? book.files : []) {
        const name = `${dir}/${safeZipPath(path)}`;
        if (names.includes(name)) entries.push({ name: path, data: await blobBytes(await archive.blob(name)) });
      }
      summary.restored.push(await store.importBookZip(createZipBlob(entries)));
    } catch { summary.failed += 1; }
  }
  return summary;
}

/* ---------- Сборка и разбор полного архива ---------- */
export async function buildBackupEntries(app, { now = Date.now(), includeBooks = false } = {}) {
  /* v4.4: перед сборкой подтягиваем ВСЕ провайдеры, а не только открытые модули. */
  try { await loadAllBackupProviders(); } catch { /* без загрузчика собираем что есть */ }
  const entries = [];
  const manifest = {
    app: "life-hub",
    version: APP_VERSION,
    schema_version: BACKUP_SCHEMA_VERSION,
    created_at: new Date(now).toISOString(),
    files: [],
    providers: [],
    encrypted: []
  };
  const push = (name, data, kind) => {
    entries.push({ name, data });
    manifest.files.push({ name, kind, bytes: typeof data === "string" ? encoder.encode(data).length : (data?.length || 0) });
  };
  let earData = null;
  try {
    earData = await app?.srs?.exportFullBackup?.();
  } catch { earData = null; }
  push("ear_app_data.json", JSON.stringify(earData || { type: "ear_full_backup", schema_version: "1.0", exported_at: now, srs_cards: [], settings: [], progress: [], bookmarks: [] }, null, 2), "ear");
  push("hub_roadmap.json", JSON.stringify(readJsonLS("hub_roadmap_v1", { version: 1, title: "Roadmap", days: [] }), null, 2), "roadmap");
  /* v5.6 (P0-02): в hub_prefs.json попадают ВСЕ переключатели Хаба, иначе восстановление
     молча теряло режимы модулей, полноэкранную цитату и скрытый «Пульс». */
  const flag = key => {
    try { return localStorage.getItem(key) === "1"; } catch { return false; }
  };
  const prefs = {
    typography: normalizeTypography(readJsonLS("hub_typography_v1",{})),
    newsPrefs: normalizeModulePrefs("news",readJsonLS("hub_news_prefs_v1",{})),
    plannerPrefs: normalizeModulePrefs("planner",readJsonLS("hub_planner_prefs_v1",{})),
    notesPrefs: normalizeModulePrefs("notes",readJsonLS("hub_notes_prefs_v1",{})),
    moduleThemes: readJsonLS("hub_module_themes_v1", {}),
    moduleModes: readJsonLS("hub_module_modes_v1", {}),
    /* v5.41: "daily" — режим по умолчанию (раз в день); "open" включался ошибочно. */
    dailyQuote: readJsonLS("hub_daily_quote_pref", "daily"),
    fullscreenQuote: flag("hub_fullscreen_quote_v1"),
    pulseHidden: flag("hub_pulse_hidden_v1"),
    /* v5.41: переключатели «Пульса», режим дат Привычек, журнал фокуса и избранное Атмосферы. */
    pulseOpen: flag("hub_pulse_open_v1"),
    pulseMoney: flag("hub_pulse_money_v1"),
    pulseMode: flag("hub_pulse_mode_v1"),
    pulseMath: flag("hub_pulse_math_v1"),
    habitsDateMode: readJsonLS("hub_habits_datemode_v1", null),
    focusLog: readJsonLS("hub_focus_log_v1", null),
    focusAutoplay: readJsonLS("hub_focus_autoplay_v1", null),
    ambientFavs: readJsonLS("hub_ambient_favs_v1", null),
    weatherCity: readJsonLS("hub_weather_city_v1", null),
    gentleEnglish: readJsonLS("hub_gentle_english_v1", null),
    /* v5.80: тихий режим, время английских напоминаний и скрытые фото слов. */
    quietMode: flag("hub_quiet_mode_v1"),
    englishReminders: readJsonLS("hub_english_reminders_v1", null),
    photoHidden: readJsonLS("ear_photo_hidden_v1", null),
    usb: readUsbBackupState(),
    ambience: {
      presets: readJsonLS("hub_ambience_presets_v1", null),
      mix: readJsonLS("hub_ambience_mix_v1", null),
      volume: readJsonLS("hub_ambience_volume_v1", null),
      duck: readJsonLS("hub_ambience_duck_v1", null),
      layerGain: readJsonLS("hub_ambience_layer_gain_v1", null),
      customMixes: readJsonLS("hub_ambient_custom_mixes_v1", []),
      studioMix: readJsonLS("hub_ambient_studio_mix_v1", [])
    }
  };
  push("hub_prefs.json", JSON.stringify(prefs, null, 2), "prefs");
  for (const [id, provider] of getBackupProviders()) {
    try {
      const payload = await provider.exportFn({ app, now });
      if (payload == null) continue;
      const secret = SECRET_BACKUP_PROVIDERS.includes(id);
      if (secret && !isSealedPayload(payload) && !isLocalSealedPayload(payload)) continue; /* незашифрованное — никогда */
      push(backupEntryName(id), JSON.stringify(payload, null, 2), secret ? "secret" : id);
      manifest.providers.push(id);
      if (secret) manifest.encrypted.push(id);
    } catch { /* провайдер не должен ломать общий экспорт */ }
  }
  /* v5.41: фото скидочных карт — обычные байты на устройстве, теперь попадают в архив. */
  try {
    const vfCards = await import("./vault_files.js");
    const images = await vfCards.exportCardImagesForBackup?.() || [];
    if (images.length) {
      const index = { kind: "card_images", files: [] };
      for (const item of images) {
        const name = `card_images/${String(item.id).replace(/[^A-Za-z0-9_-]/g, "")}.img`;
        push(name, item.bytes, "card_image");
        index.files.push({ id: item.id, name, mime: item.mime, bytes: item.bytes.length });
      }
      push("card_images/index.json", JSON.stringify(index, null, 2), "card_images_index");
    }
  } catch { /* фото карт не обязательны для бэкапа */ }
  /* v4.6 (P1-1): зашифрованные файлы Сейфа — СЫРОЙ шифротекст vault_files/<id>.enc.
     Без Пароля №2 они бесполезны, а в сеть (Firebase, ИИ) не уходят никогда. */
  try {
    if (manifest.providers.includes("vault_docs")) {
      const vf = await import("./vault_files.js");
      const files = await vf.exportEncryptedFilesForBackup();
      for (const file of files) push(file.name, file.data, "vault_file");
      manifest.vault_files = Math.max(0, files.length - 1);
      if (files.length) manifest.encrypted.push("vault_files");
    }
  } catch { /* файлы Сейфа не должны ломать общий экспорт */ }
  /* v5.87 (P1-17): свои звуки Атмосферы — сырыми байтами, без base64. */
  const packedBytes = () => manifest.files.reduce((sum, file) => sum + file.bytes, 0);
  try {
    const ambient = await import("./ambient.js");
    const index = { kind: "ambient_custom", version: 1, loops: [] };
    let skipped = 0;
    for (const loop of await ambient.listAmbientCustomLoops()) {
      const bytes = await blobBytes(loop.blob);
      if (bytes.length > USB_FILE_LIMIT || packedBytes() + bytes.length > USB_ARCHIVE_BUDGET) { skipped += 1; continue; }
      const file = `ambient_custom/${loop.id}.audio`;
      push(file, bytes, "ambient_loop");
      index.loops.push({ id: loop.id, file, name: loop.name, type: loop.type, savedAt: loop.savedAt });
    }
    if (index.loops.length) push(AMBIENT_BACKUP_INDEX, JSON.stringify(index, null, 2), "ambient_index");
    manifest.ambient_loops = index.loops.length;
    if (skipped) manifest.ambient_skipped = skipped;
  } catch { /* звуки не должны ломать общий экспорт */ }
  /* v5.87 (P1-18): файлы книг EN — только по явной галочке. */
  if (includeBooks) {
    try {
      const { books, skipped } = await collectEnBooksForBackup(app?.storage || appStorage, { budget: USB_ARCHIVE_BUDGET - packedBytes() });
      const index = { kind: "books_en", version: 1, books: [] };
      books.forEach((book, position) => {
        const dir = `books_en/${position + 1}`;
        for (const file of book.files) push(`${dir}/${file.path}`, file.bytes, "book_en");
        index.books.push({ book_id: book.book_id, title: book.title, author: book.author, dir, files: book.files.map(file => file.path) });
      });
      push(BOOKS_EN_MANIFEST, JSON.stringify(index, null, 2), "books_en_manifest");
      manifest.books_en = books.length;
      if (skipped.length) manifest.books_en_skipped = skipped;
    } catch { manifest.books_en_failed = true; }
  }
  /* v4.4: честный подсчёт секций. reader_en и roadmap лежат отдельными файлами,
     остальные — провайдеры модулей. Считаем только реально попавшие в архив. */
  const included = new Set([...BACKUP_BUILTIN_SECTIONS, ...manifest.providers]);
  manifest.sections = BACKUP_SECTIONS.filter(id => included.has(id));
  manifest.section_count = manifest.sections.length;
  entries.unshift({ name: "manifest.json", data: JSON.stringify(manifest, null, 2) });
  return { entries, manifest };
}

/* v4.6 (P3-10): совместимость архива по manifest.schema_version.
   Архив без schema_version (v4.5 и старше) считается совместимым. */
export function checkBackupCompat(manifest) {
  if (!manifest || typeof manifest !== "object") return { ok: true, level: "unknown", message: "" };
  const schema = Number(manifest.schema_version);
  if (Number.isFinite(schema) && schema > BACKUP_SCHEMA_VERSION) {
    return { ok: false, level: "future", message: `Архив создан более новой версией MONOLITH (схема ${schema}, у вас ${BACKUP_SCHEMA_VERSION}). Часть данных может не восстановиться — обновите приложение.` };
  }
  return { ok: true, level: "ok", message: "" };
}
