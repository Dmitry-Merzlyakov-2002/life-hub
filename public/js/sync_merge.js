import { normalizeTypography, normalizeModulePrefs, applyTypography } from "./module_settings.js";
/* v5.12 MONOLITH: чистое слияние и локальные аппликаторы облачных секций.
   Модуль не содержит разметки и не отправляет данные в сеть: облачный слой
   вызывает его после pull, а очередь — только после полной гидратации uid. */

export const TOMBSTONE_TTL_MS = 90 * 86400000;
export const SYNC_WARN_BYTES = 850 * 1024;
export const SYNC_MAX_BYTES = 980 * 1024;
export const CLOUD_OWNER_LS = "hub_cloud_owner_uid_v1";
export const LAST_BACKUP_LS = "hub_last_backup_at_v1";
export const NOTES_TOMBSTONES_LS = "hub_notes_tombstones_v1";
export const SUBS_TOMBSTONES_LS = "hub_expenses_subs_tombstones_v1";
/* v5.76 (P0-6): единый реестр долговременного учебного прогресса.
   Один и тот же набор ключей переживает USB-восстановление, облако и выход из
   аккаунта. Слияние всегда идёт по смыслу данных, а не «последний файл победил». */
export const LEARNING_PROGRESS_SECTION = "learning_progress";
export const LEARNING_REGISTRY_KEYS = Object.freeze([
  "hub_daily_vocab_pipeline_v1",
  "hub_srs_revlog_v1",
  "hub_srs_auto_difficulty_v1",
  "hub_writing_loop_v1",
  "hub_error_ledger_v1",
  "hub_speaking_432_v1",
  "ear_ielts_drafts_v1",
  "hub_roadmap_track_v1",
  "hub_roadmap_planner_v1"
]);

export const SYNC_LABELS = Object.freeze({
  reading_state: "Чтение и закладки",
  srs_summary: "SRS",
  roadmap: "Roadmap",
  hub_prefs: "Настройки Хаба",
  math: "Математика",
  clayden: "Органическая химия (Clayden)",
  notes: "Заметки",
  pronunciation: "Произношение",
  expenses_subs: "Подписки",
  planner: "Планнер",
  habits: "Привычки",
  /* v5.49 (addendum): дайджест Новостей — публичные карточки, не секреты. */
  news: "Новости",
  /* v5.50: знакомые слова и очередь незнакомых — личная учебная база. */
  vocab_triage: "Слова: разбор текста",
  /* v5.94 (2): скидочные карты — название, номер и штрихкод. Без пароля. */
  loyalty_cards: "Скидочные карты",
  /* v5.76 (P0-6): журналы, черновики и режимы обучения. */
  learning_progress: "Учебный прогресс"
});

const PRIVATE_LOCAL_KEYS = Object.freeze([
  /* v5.47: личный журнал Runglish никогда не уходит в облако. */
  "hub_runglish_log_v1",
  "hub_vault_docs_v1", "hub_vault_cards_v1", "hub_vault_expiry_hints_v1",
  "hub_notes_secret_v1", "ear_ai_keys_v1", "hub_cards_db", "hub_vault_db",
  /* v5.41: приватный хвост, который раньше переживал «Выйти и очистить». */
  "hub_cloud_owner_uid_v1", "hub_vault_expiry_snooze_v1", "hub_vault_notif_date_v1", "hub_vault_idle_min_v1",
  /* v5.46: техлог 24 ч не попадает ни в USB-бэкап, ни в «Выйти и очистить». */
  "hub_diag_ring_v1",
  /* v5.49: служебное состояние E2E-канала. Флаги «ждёт сети» и отметки
     последней отправки принадлежат конкретному аккаунту — при смене uid
     они обязаны исчезнуть, иначе чужой сейф выглядел бы синхронизированным. */
  "hub_e2e_dirty_notes", "hub_e2e_dirty_vault", "hub_e2e_last_notes", "hub_e2e_last_vault"
]);

export const SAFE_LOCAL_KEYS = Object.freeze([
  "hub_typography_v1", "hub_news_prefs_v1", "hub_planner_prefs_v1", "hub_notes_prefs_v1",
  "hub_roadmap_v1", "hub_notes_db", "hub_planner_mirror_v1",
  "hub_module_themes_v1", "hub_module_modes_v1", "hub_daily_quote_pref",
  "hub_fullscreen_quote_v1", "hub_pulse_hidden_v1", "hub_pulse_open_v1",
  "hub_pulse_money_v1", "hub_pulse_mode_v1", "hub_pulse_math_v1",
  "hub_ambience_presets_v1", "hub_ambience_mix_v1", "hub_ambience_volume_v1",
  "hub_ambience_duck_v1", "hub_ambience_layer_gain_v1",
  "hub_ambient_custom_mixes_v1", "hub_ambient_studio_mix_v1",
  "hub_inspiration_board_v1", "hub_habits_datemode_v1",
  "hub_pronunciation_progress_v1", "hub_pronunciation_prefs_v1",
  "hub_ru_reader_prefs_v1", "hub_ru_shelf_v1", "hub_ru_progress_v1",
  "hub_ru_bookmarks_v1", "hub_ru_quotes_v1",
  /* v5.41: данные, которые раньше оставались после полной очистки локального кэша. */
  "hub_trash_bin_v1", "hub_notes_tombstones_v1", "hub_expenses_subs_tombstones_v1",
  /* v5.84: надгробия Планнера и Привычек — удаление переживает «Выйти и очистить». */
  "hub_task_tombstones_v1", "hub_habit_tombstones_v1",
  /* v5.50: личная база знакомых слов и очередь незнакомых синхронизируются, значит
     очищаются вместе с остальными синхронизируемыми ключами. */
  "hub_known_words_v1", "hub_unknown_queue_v1",
  /* v5.84: две базы слов (known / unknown → active) очищаются вместе с аккаунтом. */
  "hub_vocab_two_db_v1",
  "hub_expenses_prefs_v1", "hub_expenses_queue_v1", "hub_expenses_zombies_v1",
  "hub_expenses_left_ws_v1", "hub_expenses_left_uid_v1", "hub_notes_v1",
  "hub_news_digest_v1", "hub_inspiration_v1", "ear_progress_sync_snap_v1",
  "hub_focus_log_v1", "hub_focus_autoplay_v1", "hub_ambient_favs_v1",
  /* v5.67: журнал изменений Clayden; сами ключи clayden.* снимаются по префиксу ниже. */
  "hub_clayden_stamps_v1",
  /* v5.76 (P0-6): долговременный учебный прогресс очищается вместе с аккаунтом. */
  ...LEARNING_REGISTRY_KEYS
]);

const safeStorage = env => {
  try { return env?.localStorage || globalThis.localStorage || null; } catch { return null; }
};
const readLS = (storage, key, fallback) => {
  try {
    const raw = storage?.getItem?.(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch { return fallback; }
};
const writeLS = (storage, key, value) => {
  try { storage?.setItem?.(key, JSON.stringify(value)); return true; } catch { return false; }
};
const plain = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const list = value => Array.isArray(value) ? value : [];
/* v5.41: время записи ищем по всем ключам-кандидатам — раньше строка "prior" в updatedAt
   обнуляла время и живая запись считалась старее надгробия. ISO-даты (YYYY-MM-DD) тоже понимаем. */
const TIME_CANDIDATE_KEYS = Object.freeze(["updatedAt", "deletedAt", "updated_at", "doneAt", "completedAt", "createdAt"]);
const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const timeOf = value => {
  if (!plain(value)) return 0;
  for (const key of TIME_CANDIDATE_KEYS) {
    const raw = value[key];
    if (raw == null || raw === "") continue;
    if (typeof raw === "string") {
      const text = raw.trim();
      if (ISO_DAY_RE.test(text)) {
        const iso = Date.parse(text + "T12:00:00Z");
        if (Number.isFinite(iso) && iso > 0) return iso;
      }
      const ms = Date.parse(text);
      if (Number.isFinite(ms) && ms > 0) return ms;
      continue;
    }
    const n = Number(raw);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 0;
};
const learningJson = raw => {
  if (raw == null) return undefined;
  try { return JSON.parse(raw); } catch { return String(raw); }
};
const learningRaw = value => typeof value === "string" ? value : JSON.stringify(value);
const uniqueStrings = values => {
  const out = [], seen = new Set();
  for (const value of values) {
    const text = String(value ?? "").trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    out.push(text);
  }
  return out;
};
const learningTime = value => {
  if (!value || typeof value !== "object") return 0;
  for (const key of ["updatedAt", "updated_at", "savedAt", "created_at", "createdAt", "ts", "at", "addedDate"]) {
    const raw = value[key];
    if (raw == null || raw === "") continue;
    const n = Number(raw);
    if (Number.isFinite(n) && n > 0) return n;
    const ms = Date.parse(String(raw));
    if (Number.isFinite(ms) && ms > 0) return ms;
  }
  return 0;
};
const learningRecordKey = (item, kind = "") => {
  if (!plain(item)) return "";
  if (kind === "draft") {
    const id = String(item.id || "").trim();
    if (id) return `id:${id}`;
    return `d:${String(item.mode || "")}|${String(item.question_en || "")}|${String(item.user_text || "")}`;
  }
  const id = String(item.id || item.sessionId || item.cardKey || "").trim();
  if (id) return `id:${id}`;
  const stamp = String(item.ts ?? item.savedAt ?? item.created_at ?? item.createdAt ?? item.addedDate ?? "").trim();
  if (stamp) return `t:${stamp}|${String(item.prompt || item.buggy || "").slice(0, 120)}`;
  return `j:${JSON.stringify(item)}`;
};
const mergeLearningPipeline = (local, remote) => {
  const l = plain(local) ? local : {};
  const r = plain(remote) ? remote : {};
  const out = {};
  for (const day of new Set([...Object.keys(l), ...Object.keys(r)])) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
    const a = plain(l[day]) ? l[day] : {};
    const b = plain(r[day]) ? r[day] : {};
    out[day] = {
      selected: uniqueStrings([...(Array.isArray(a.selected) ? a.selected : []), ...(Array.isArray(b.selected) ? b.selected : [])]).slice(0, 60),
      spoken: uniqueStrings([...(Array.isArray(a.spoken) ? a.spoken : []), ...(Array.isArray(b.spoken) ? b.spoken : [])]).slice(0, 60),
      recalled: uniqueStrings([...(Array.isArray(a.recalled) ? a.recalled : []), ...(Array.isArray(b.recalled) ? b.recalled : [])]).slice(0, 60),
      activated: uniqueStrings([...(Array.isArray(a.activated) ? a.activated : []), ...(Array.isArray(b.activated) ? b.activated : [])]).slice(0, 60)
    };
  }
  return out;
};
const mergeLearningRevlog = (local, remote) => {
  const out = [], seen = new Set();
  for (const item of [...list(local), ...list(remote)]) {
    if (!plain(item) || !(Number(item.ts) > 0)) continue;
    const key = `${Number(item.ts)}|${String(item.cardKey || "")}|${String(item.rating || "")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  out.sort((a, b) => Number(a.ts) - Number(b.ts) || String(a.cardKey || "").localeCompare(String(b.cardKey || "")));
  return out.slice(-5000);
};
const mergeLearningRecords = (local, remote, { kind = "", cap = 200, sort = true } = {}) => {
  const map = new Map();
  for (const item of [...list(local), ...list(remote)]) {
    if (!plain(item)) continue;
    const key = learningRecordKey(item, kind);
    if (!key) continue;
    const previous = map.get(key);
    if (!previous || learningTime(item) > learningTime(previous)) map.set(key, item);
  }
  let out = [...map.values()];
  if (sort) out.sort((a, b) => learningTime(a) - learningTime(b));
  return out.slice(-Math.max(1, cap));
};
const normalizeLearningBuggy = value => String(value ?? "").toLowerCase().replace(/[’]/g, "'").replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();
const mergeLearningErrors = (local, remote) => {
  const map = new Map();
  for (const item of [...list(local), ...list(remote)]) {
    if (!plain(item)) continue;
    const key = normalizeLearningBuggy(item.buggy) || String(item.id || "");
    if (!key) continue;
    const previous = map.get(key);
    if (!previous) { map.set(key, { ...item }); continue; }
    const newerMastered = Math.max(0, Number(previous.masteredCount) || 0, Number(item.masteredCount) || 0);
    const fixed = String(item.fixed || "").trim() ? String(item.fixed) : String(previous.fixed || "");
    map.set(key, { ...previous, ...item, fixed, masteredCount: newerMastered });
  }
  return [...map.values()].slice(0, 200);
};
function mergeLearningValue(key, local, remote, prefer = "remote") {
  if (local === undefined) return remote;
  if (remote === undefined) return local;
  if (key === "hub_daily_vocab_pipeline_v1") return mergeLearningPipeline(local, remote);
  if (key === "hub_srs_revlog_v1") return mergeLearningRevlog(local, remote);
  if (key === "hub_writing_loop_v1") return mergeLearningRecords(local, remote, { cap: 50 });
  if (key === "hub_error_ledger_v1") return mergeLearningErrors(local, remote);
  if (key === "hub_speaking_432_v1") return mergeLearningRecords(local, remote, { cap: 100 });
  if (key === "ear_ielts_drafts_v1") return mergeLearningRecords(local, remote, { kind: "draft", cap: 30 });
  if (key === "hub_roadmap_planner_v1" && plain(local) && plain(remote)) {
    const merged = { ...local };
    for (const [id, value] of Object.entries(remote)) {
      const old = merged[id];
      merged[id] = !plain(old) || !plain(value) || learningTime(value) >= learningTime(old) ? value : old;
    }
    return merged;
  }
  return prefer === "local" ? local : remote;
}
export function readLearningRegistry(storage = null) {
  const store = storage || safeStorage(globalThis);
  const entries = {};
  for (const key of LEARNING_REGISTRY_KEYS) {
    try {
      const raw = store?.getItem?.(key);
      if (raw == null) continue;
      entries[key] = learningJson(raw);
    } catch { /* приватный режим — ключ просто отсутствует */ }
  }
  return entries;
}
export function writeLearningRegistry(entries = {}, storage = null) {
  const store = storage || safeStorage(globalThis);
  let ok = true;
  for (const key of LEARNING_REGISTRY_KEYS) {
    if (!plain(entries) || !(key in entries) || entries[key] === undefined) continue;
    try { store?.setItem?.(key, learningRaw(entries[key])); } catch { ok = false; }
  }
  return ok;
}
export function mergeLearningRegistry(local = {}, remote = {}, { prefer = "remote" } = {}) {
  const l = plain(local) ? local : {};
  const r = plain(remote) ? remote : {};
  const entries = {};
  for (const key of LEARNING_REGISTRY_KEYS) {
    if (!(key in l) && !(key in r)) continue;
    entries[key] = mergeLearningValue(key, l[key], r[key], prefer);
  }
  return entries;
}
/* v5.78 (P0-4): вместе с девятью ключами в облако уходят статистика HVPT
   и отметки чтения. Счётчики берём по максимуму, позицию — по свежести. */
export const HVPT_STATS_KEY = "hub_hvpt_contrast_stats_v1";
export const GOAL_DONE_LS_KEY = "ear_goal_done_v1";
export const LAST_SEEN_LS_KEY = "ear_last_seen_v1";
export function mergeHvptStats(local, remote) {
  const out = plain(local) ? { ...local } : {};
  for (const [contrast, value] of Object.entries(plain(remote) ? remote : {})) {
    if (!plain(value)) continue;
    const current = plain(out[contrast]) ? out[contrast] : {};
    out[contrast] = {
      ...current, ...value,
      attempts: Math.max(Number(current.attempts) || 0, Number(value.attempts) || 0),
      errors: Math.max(Number(current.errors) || 0, Number(value.errors) || 0)
    };
  }
  return out;
}
export function mergeReadingMarks(local, remote) {
  const l = plain(local) ? local : {}, r = plain(remote) ? remote : {};
  const goals = [l.goalDone, r.goalDone].map(value => String(value || "")).sort();
  const lastSeen = plain(l.lastSeen) ? { ...l.lastSeen } : {};
  for (const [bookId, entry] of Object.entries(plain(r.lastSeen) ? r.lastSeen : {})) {
    if (!plain(entry)) continue;
    if (!plain(lastSeen[bookId]) || Number(entry.ts) > Number(lastSeen[bookId].ts)) lastSeen[bookId] = entry;
  }
  return { goalDone: goals[1], lastSeen };
}
export function readLearningExtras(storage = null) {
  const store = storage || safeStorage(globalThis);
  const readObject = key => {
    try { const value = JSON.parse(store?.getItem?.(key) || "{}"); return plain(value) ? value : {}; } catch { return {}; }
  };
  let goalDone = "";
  try { goalDone = String(store?.getItem?.(GOAL_DONE_LS_KEY) || ""); } catch { goalDone = ""; }
  return { hvptStats: readObject(HVPT_STATS_KEY), reading: { goalDone, lastSeen: readObject(LAST_SEEN_LS_KEY) } };
}
export function writeLearningExtras(payload = {}, storage = null) {
  const store = storage || safeStorage(globalThis);
  const current = readLearningExtras(store);
  const hvptStats = mergeHvptStats(current.hvptStats, payload?.hvptStats);
  const reading = mergeReadingMarks(current.reading, payload?.reading);
  let ok = true;
  const write = (key, raw) => {
    try { store?.setItem?.(key, raw); } catch (error) { ok = false; console.warn("learning extras not saved", key, error); }
  };
  if (Object.keys(hvptStats).length) write(HVPT_STATS_KEY, JSON.stringify(hvptStats));
  if (reading.goalDone) write(GOAL_DONE_LS_KEY, reading.goalDone);
  if (Object.keys(reading.lastSeen).length) write(LAST_SEEN_LS_KEY, JSON.stringify(reading.lastSeen));
  return ok;
}
const hasLearningExtras = ({ hvptStats, reading }) =>
  Object.keys(hvptStats).length > 0 || Boolean(reading.goalDone) || Object.keys(reading.lastSeen).length > 0;
export function collectLearningProgress({ storage = null } = {}) {
  const store = storage || safeStorage(globalThis);
  const entries = readLearningRegistry(store);
  const extras = readLearningExtras(store);
  if (!Object.keys(entries).length && !hasLearningExtras(extras)) return null;
  return { entries, ...extras, updatedAt: Date.now() };
}
export function mergeLearningProgress(local, remote, now = Date.now(), { prefer = "remote" } = {}) {
  const l = plain(local) ? local : {};
  const r = plain(remote) ? remote : {};
  const hvptStats = mergeHvptStats(l.hvptStats, r.hvptStats);
  const reading = mergeReadingMarks(l.reading, r.reading);
  if (!plain(l.entries) && !plain(r.entries) && !hasLearningExtras({ hvptStats, reading })) return null;
  return {
    entries: mergeLearningRegistry(l.entries, r.entries, { prefer }),
    hvptStats,
    reading,
    updatedAt: Math.max(timeOf(l), timeOf(r), now)
  };
}
export function applyLearningProgress(payload, { storage = null } = {}) {
  const data = plain(payload) ? payload : {};
  if (!plain(data.entries) && !plain(data.hvptStats) && !plain(data.reading)) return false;
  const entriesOk = plain(data.entries) ? writeLearningRegistry(data.entries, storage) : true;
  return writeLearningExtras(data, storage) && entriesOk;
}
const tonumber = value => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const expiredTombstone = (value, now) => {
  const deletedAt = Number(value?.deletedAt || 0);
  return deletedAt > 0 && now - deletedAt > TOMBSTONE_TTL_MS;
};

/* Удаляет только давние надгробия (старше 90 дней), не трогая живые записи. */
export function pruneTombstones(value, now = Date.now(), depth = 0) {
  if (depth > 10 || value == null) return value;
  if (Array.isArray(value)) {
    return value.filter(item => !(plain(item) && expiredTombstone(item, now)))
      .map(item => pruneTombstones(item, now, depth + 1));
  }
  if (!plain(value)) return value;
  const out = {};
  for (const [key, item] of Object.entries(value)) {
    if (plain(item) && expiredTombstone(item, now)) continue;
    out[key] = pruneTombstones(item, now, depth + 1);
  }
  return out;
}

/* v5.13 (B-03/B-04): детерминированный отпечаток содержимого книги.
   Память O(1): размер + нормализованное имя + хэш первых/последних 64 КБ
   (или полного текста для маленьких файлов). Формат стабилен между устройствами. */
const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

function fnvLane(bytes, seed, step) {
  let hash = (FNV_OFFSET ^ seed) >>> 0;
  for (let index = 0; index < bytes.length; index += step) {
    hash ^= bytes[index];
    hash = Math.imul(hash, FNV_PRIME) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

function fnvHex(bytes) {
  return fnvLane(bytes, 0, 1) + fnvLane(bytes, 0x9e3779b9, 3) + fnvLane(bytes, 0x85ebca6b, 7) + fnvLane(bytes, 0xc2b2ae35, 11);
}

function bytesOf(value) {
  if (value == null) return new Uint8Array(0);
  try {
    if (typeof value === "string") return new TextEncoder().encode(value);
    if (value instanceof Uint8Array) return value;
    if (typeof ArrayBuffer !== "undefined" && value instanceof ArrayBuffer) return new Uint8Array(value);
    if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  } catch { /* нет TextEncoder/ArrayBuffer — пустой образец */ }
  return new Uint8Array(0);
}

function concatBytes(parts, limit = 256 * 1024) {
  let size = 0;
  for (const part of parts) size += part.length;
  const total = Math.min(size, limit);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    if (offset >= total) break;
    const take = Math.min(part.length, total - offset);
    out.set(part.subarray(0, take), offset);
    offset += take;
  }
  return out;
}

async function sha256Token(bytes) {
  const subtle = globalThis.crypto?.subtle;
  if (subtle && typeof subtle.digest === "function") {
    try {
      const digest = await subtle.digest("SHA-256", bytes);
      return "s" + [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
    } catch { /* ниже — детерминированный fallback */ }
  }
  return "f" + fnvHex(bytes);
}

export function fingerprintName(value) {
  return String(value || "")
    .normalize("NFKC")
    .toLocaleLowerCase("ru")
    .replace(/^.*[\\/]/, "")
    .replace(/\.[a-z0-9]{1,5}$/i, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

export async function contentFingerprint({ size = 0, name = "", head = null, tail = null, text = "" } = {}) {
  const bytes = Number(size) > 0 ? Number(size) : 0;
  const named = fingerprintName(name);
  const sample = text != null && text !== ""
    ? bytesOf(text)
    : concatBytes([bytesOf(head), bytesOf(tail)]);
  const token = await sha256Token(sample);
  return `fp2:${bytes}:${fnvHex(bytesOf(named))}:${token}`;
}

/* Отпечаток EN-книги по метаданным (без book_id: новый id не должен ломать привязку). */
export function bookFingerprint(meta = {}) {
  const parts = [
    fingerprintName(meta.title),
    fingerprintName(meta.author),
    String(Number(meta.duration_ms) || 0),
    String(Number(meta.chapters_count ?? meta.chapters?.length) || 0)
  ];
  return `fpm:${fnvHex(bytesOf(parts.join("|")))}`;
}

/* Пере-привязка записей прогресса/закладок к новому id по отпечатку.
   Возвращает новые объекты, исходный список не мутируется. */
export function reattachByFingerprint({ records = [], fingerprint = "", targetId = "", idField = "book_id", keyField = "key" } = {}) {
  const fp = String(fingerprint || "");
  const target = String(targetId || "");
  const source = list(records);
  if (!fp || !target) return { records: source, changed: false };
  const hasTarget = source.some(record => plain(record) && String(record[idField] || "") === target);
  const out = [];
  let changed = false;
  let migrated = false;
  for (const record of source) {
    if (!plain(record) || String(record.fingerprint || "") !== fp) { out.push(record); continue; }
    if (String(record[idField] || "") === target) { out.push(record); continue; }
    if (hasTarget || migrated) { out.push(record); continue; }
    migrated = true;
    const next = { ...record, [idField]: target };
    if (keyField) next[keyField] = target;
    out.push(next);
    changed = true;
  }
  return { records: out, changed };
}

export function byteLengthUtf8(value) {
  const text = typeof value === "string" ? value : JSON.stringify(value ?? null);
  try { return new TextEncoder().encode(text).length; } catch { return unescape(encodeURIComponent(text)).length; }
}

/* Пустой документ не должен автоматически затирать непустое облако. */
export function isEmptySyncPayload(payload) {
  if (!payload || typeof payload !== "object") return true;
  for (const [key, value] of Object.entries(payload)) {
    if (["updatedAt", "deviceId", "schema", "ownerUid"].includes(key)) continue;
    if (Array.isArray(value) && value.length === 0) continue;
    if (plain(value) && Object.keys(value).length === 0) continue;
    if (value == null || value === "") continue;
    return false;
  }
  return true;
}

/* Предполётная проверка лимита Firestore: 850 КБ — мягкое предупреждение,
   980 КБ — чистый отказ без бесконечных повторов очереди. */
export function prepareSectionWrite(section, payload, now = Date.now()) {
  const source = section === "srs_summary" ? stripInlineImages(payload) : payload;
  const pruned = pruneTombstones(source && typeof source === "object" ? source : {}, now);
  const bytes = byteLengthUtf8(pruned);
  const label = SYNC_LABELS[section] || section;
  if (bytes > SYNC_MAX_BYTES) {
    return {
      ok: false, reason: "too-large", section, bytes, payload: null,
      message: `Раздел «${label}» превышает безопасный лимит облака 980 КБ. Сделайте резервную копию и уменьшите раздел.`
    };
  }
  if (bytes > SYNC_WARN_BYTES) {
    return {
      ok: true, warning: true, section, bytes, payload: pruned,
      message: `Раздел «${label}» близок к лимиту облака 1 МБ — сделайте резервную копию`
    };
  }
  return { ok: true, warning: false, section, bytes, payload: pruned, message: "" };
}

/* Строки data:image/... не уходят даже внутри несекретных карточек SRS. */
export function stripInlineImages(value, depth = 0) {
  if (depth > 10) return "";
  if (typeof value === "string") return value.replace(/data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=\s]+/gi, "");
  if (Array.isArray(value)) return value.map(item => stripInlineImages(item, depth + 1));
  if (!plain(value)) return value;
  const out = {};
  for (const [key, item] of Object.entries(value)) out[key] = stripInlineImages(item, depth + 1);
  return out;
}

/* v5.13 (I-02): настоящий timestamp-LWW. Побеждает более свежая метка времени,
   а не максимум числа, OR булевых или более длинная строка. При равных метках
   локальное значение сохраняется — слияние остаётся детерминированным. */
export function mergeValue(local, remote, localTime = 0, remoteTime = 0) {
  if (local === undefined) return remote;
  if (remote === undefined) return local;
  if (Array.isArray(local) && Array.isArray(remote)) {
    return mergeById(local, remote, { now: Math.max(Number(localTime) || 0, Number(remoteTime) || 0, Date.now()) });
  }
  if (plain(local) && plain(remote)) {
    const lTime = Math.max(timeOf(local), Number(localTime) || 0);
    const rTime = Math.max(timeOf(remote), Number(remoteTime) || 0);
    const out = { ...remote };
    for (const [key, item] of Object.entries(local)) out[key] = mergeValue(item, remote[key], lTime, rTime);
    return out;
  }
  return Number(remoteTime) > Number(localTime) ? remote : local;
}

function keyFor(section, item, fallback) {
  if (!plain(item)) return "";
  if (section === "srs_summary") return String(item.key || item.card_key || item.id || item.lemma || "");
  if (section === "reading_state") return String(item.key || item.book_id || item.bookId || item.id || "");
  if (section === "notes") return String(item.id || "");
  if (section === "planner") return String(item.id || "");
  if (section === "expenses_subs") return String(item.id || item.subId || "");
  return String(fallback || item.id || item.key || item.dayIndex || item.day || "");
}

export function mergeById(localList, remoteList, { section = "", now = Date.now(), keyOf = null } = {}) {
  const map = new Map();
  const fallback = (item, index) => {
    if (section === "roadmap") return String(item?.id || item?.dayIndex || item?.dateLabel || index);
    return String(index);
  };
  for (const item of list(localList)) {
    if (!plain(item)) continue;
    const key = keyOf ? keyOf(item) : keyFor(section, item, fallback(item, map.size));
    if (!key) continue;
    map.set(key, item);
  }
  for (const item of list(remoteList)) {
    if (!plain(item)) continue;
    const key = keyOf ? keyOf(item) : keyFor(section, item, fallback(item, map.size));
    if (!key) continue;
    const current = map.get(key);
    if (!current) { map.set(key, item); continue; }
    const newer = timeOf(item) > timeOf(current) ? item : current;
    /* v5.41: лишний no-op spread убран — победа уже решена по времени. */
    map.set(key, newer);
  }
  return [...map.values()].filter(item => !expiredTombstone(item, now));
}

function mergeMaps(local, remote, section, now, localTime = 0, remoteTime = 0) {
  const l = plain(local) ? local : {};
  const r = plain(remote) ? remote : {};
  const keys = new Set([...Object.keys(l), ...Object.keys(r)]);
  const out = {};
  for (const key of keys) {
    const left = l[key];
    const right = r[key];
    if (left === undefined) out[key] = right;
    else if (right === undefined) out[key] = left;
    else if (plain(left) && plain(right) && (timeOf(left) || timeOf(right))) out[key] = timeOf(right) > timeOf(left) ? right : left;
    else out[key] = mergeValue(left, right, localTime, remoteTime);
    if (plain(out[key]) && expiredTombstone(out[key], now)) delete out[key];
  }
  return out;
}

/* v5.78 (P0-6): отметка «сделано» сильнее нетронутой задачи; «prior» не имеет
   даты, но это всё равно выполненный урок. Явно снятая галочка (updatedAt)
   выигрывает только если она новее самой отметки. */
const roadmapRealDay = value => {
  const raw = String(value ?? "").trim();
  if (ISO_DAY_RE.test(raw) || raw.includes("T")) {
    const ms = Date.parse(raw.includes("T") ? raw : raw + "T12:00:00Z");
    return Number.isFinite(ms) && ms > 0 ? ms : 0;
  }
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
export function mergeRoadmapTask(local, remote) {
  if (!plain(local)) return remote;
  if (!plain(remote)) return local;
  const lDone = Boolean(local.done), rDone = Boolean(remote.done);
  if (lDone && rDone) {
    const lDay = roadmapRealDay(local.completedAt), rDay = roadmapRealDay(remote.completedAt);
    let completedAt = local.completedAt || remote.completedAt || "prior";
    if (rDay && (!lDay || rDay < lDay)) completedAt = remote.completedAt;
    else if (lDay) completedAt = local.completedAt;
    return { ...remote, ...local, done: true, completedAt };
  }
  if (lDone !== rDone) {
    const done = lDone ? local : remote, open = lDone ? remote : local;
    const unchecked = Number(open.updatedAt) || 0;
    const marked = Number(done.updatedAt) || roadmapRealDay(done.completedAt);
    return unchecked > marked ? { ...done, ...open } : { ...open, ...done };
  }
  return timeOf(remote) > timeOf(local) ? { ...local, ...remote } : { ...remote, ...local };
}
function mergeRoadmapTasks(local, remote) {
  const map = new Map();
  for (const source of [list(local), list(remote)]) {
    source.forEach((task, index) => {
      if (!plain(task)) return;
      const key = String(task.id || task.title || index);
      map.set(key, map.has(key) ? mergeRoadmapTask(map.get(key), task) : task);
    });
  }
  return [...map.values()];
}
function mergeRoadmap(local, remote, now) {
  const l = plain(local) ? local : {};
  const r = plain(remote) ? remote : {};
  const days = mergeById(l.days, r.days, {
    section: "roadmap", now,
    keyOf: day => String(day?.id || day?.dayIndex || day?.dateLabel || "")
  }).map(day => {
    const left = list(l.days).find(item => String(item?.id || item?.dayIndex || item?.dateLabel || "") === String(day?.id || day?.dayIndex || day?.dateLabel || ""));
    const right = list(r.days).find(item => String(item?.id || item?.dayIndex || item?.dateLabel || "") === String(day?.id || day?.dayIndex || day?.dateLabel || ""));
    const tasks = mergeRoadmapTasks(left?.tasks, right?.tasks);
    return { ...day, tasks };
  });
  const newer = timeOf(r) > timeOf(l) ? r : l;
  const older = newer === r ? l : r;
  /* v5.76 (P1-1): дата старта, экзамен, ритм и режим не теряются при слиянии. */
  const scalar = (key, fallback = undefined) => newer[key] !== undefined ? newer[key] : (older[key] !== undefined ? older[key] : fallback);
  return {
    ...older, ...newer,
    version: r.version ?? l.version ?? 1,
    kind: scalar("kind", "ielts"),
    title: r.title || l.title || "Roadmap",
    startDate: scalar("startDate", ""),
    examDate: scalar("examDate", ""),
    paceMode: scalar("paceMode", "normal"),
    trackMode: scalar("trackMode", "full"),
    days,
    updatedAt: Math.max(timeOf(l), timeOf(r), now)
  };
}

/* v5.13 (B-01): полка RU-читалки — всегда объект { version, books }.
   Книги сливаются по id и не воскресают при deletedAt; версия — максимум. */
function compactShelfBooks(items) {
  return list(items).filter(plain).map(book => {
    if (!Array.isArray(book.chapters)) return book;
    const hasHeavy = book.chapters.some(ch => plain(ch) && typeof ch.text === "string" && ch.text.length > 0);
    if (!hasHeavy || String(book.id || "") === "ru-demo") return book;
    return {
      ...book,
      chapters: book.chapters.map(ch => (plain(ch) && ch.text ? { ...ch, text: "" } : ch))
    };
  });
}

export function normalizeShelf(value) {
  if (Array.isArray(value)) return { version: 1, books: compactShelfBooks(value) };
  if (plain(value)) {
    const version = Number(value.version);
    return { version: Number.isFinite(version) && version > 0 ? version : 1, books: compactShelfBooks(value.books) };
  }
  return { version: 1, books: [] };
}

export function mergeRuShelf(localShelf, remoteShelf, now = Date.now()) {
  const l = normalizeShelf(localShelf);
  const r = normalizeShelf(remoteShelf);
  const books = mergeById(l.books, r.books, {
    section: "reading_state", now,
    keyOf: book => String(book?.id || book?.bookId || book?.book_id || "")
  }).filter(book => !(Number(book?.deletedAt) > 0));
  return { version: Math.max(Number(l.version) || 1, Number(r.version) || 1, 1), books };
}

function mergeReading(local, remote, now) {
  const l = plain(local) ? local : {};
  const r = plain(remote) ? remote : {};
  const lTime = timeOf(l), rTime = timeOf(r);
  const books = mergeById(l.books, r.books, { section: "reading_state", now, keyOf: b => String(b?.bookId || b?.book_id || b?.key || "") });
  const bookmarks = mergeById(l.bookmarks, r.bookmarks, { section: "reading_state", now, keyOf: b => String(b?.key || b?.id || "") });
  const lu = plain(l.ru) ? l.ru : {};
  const ru = plain(r.ru) ? r.ru : {};
  const mergedRu = {
    prefs: mergeValue(lu.prefs, ru.prefs, Number(lu.updatedAt) || lTime, Number(ru.updatedAt) || rTime),
    shelf: mergeRuShelf(lu.shelf, ru.shelf, now),
    progress: mergeMaps(lu.progress, ru.progress, "reading_state", now, Number(lu.updatedAt) || lTime, Number(ru.updatedAt) || rTime),
    bookmarks: mergeById(lu.bookmarks, ru.bookmarks, { section: "reading_state", now }),
    quotes: mergeById(lu.quotes, ru.quotes, { section: "reading_state", now }),
    updatedAt: Math.max(Number(lu.updatedAt || 0), Number(ru.updatedAt || 0), now)
  };
  return {
    ...(timeOf(r) > timeOf(l) ? r : l),
    books, bookmarks,
    settings: mergeValue(l.settings, r.settings, lTime, rTime),
    ru: mergedRu,
    updatedAt: Math.max(timeOf(l), timeOf(r), now)
  };
}

/* v5.76 (P1-3): карточка SRS — не один монолит. Расписание живёт по
   last_review_at, текст и заметки — по updated_at. Иначе свежая заметка с одного
   устройства откатывала интервал, а свежий повтор затирал выученное слово. */
export const SRS_SCHEDULE_FIELDS = Object.freeze([
  "due", "due_at", "interval", "interval_days", "stability", "difficulty",
  "reps", "repetitions", "lapses", "state", "fsrs_state", "last_review_at",
  "fsrsVersion", "active_passes", "consecutive_good", "step_index", "status"
]);
export const SRS_CONTENT_FIELDS = Object.freeze([
  "mnemonic", "note", "example", "en_example", "collocations", "ru", "meaning",
  "translation", "en_def", "tags", "confusable_with", "context", "context_ru",
  "senses", "contexts", "alt_meanings", "transfer_example"
]);
const SRS_KEEP_NONEMPTY = new Set(["mnemonic", "note", "example", "en_example", "collocations", "context", "context_ru", "translation", "ru", "meaning", "en_def", "transfer_example"]);
const srsBlank = value => value == null || (typeof value === "string" && !value.trim()) || (Array.isArray(value) && !value.length);
const srsCardKey = card => String(card?.key || card?.card_key || card?.id || card?.lemma || "");
const srsScheduleTime = card => Math.max(0, Number(card?.last_review_at) || 0);
const srsContentTime = card => Math.max(0, Number(card?.updated_at) || timeOf(card));
const uniqueDates = (...values) => {
  const out = [];
  const seen = new Set();
  for (const value of values) {
    for (const item of Array.isArray(value) ? value : []) {
      const key = String(item ?? "").trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(key);
    }
  }
  return out.sort();
};
export function mergeSrsCard(local, remote) {
  if (!plain(local)) return plain(remote) ? { ...remote } : local;
  if (!plain(remote)) return { ...local };
  const l = local;
  const r = remote;
  const scheduleWinsRemote = srsScheduleTime(r) > srsScheduleTime(l);
  const contentWinsRemote = srsContentTime(r) > srsContentTime(l);
  const schedule = scheduleWinsRemote ? r : l;
  const scheduleOther = scheduleWinsRemote ? l : r;
  const content = contentWinsRemote ? r : l;
  const contentOther = contentWinsRemote ? l : r;
  const out = { ...l, ...r };
  for (const field of SRS_SCHEDULE_FIELDS) {
    if (schedule[field] !== undefined) out[field] = schedule[field];
    else if (scheduleOther[field] !== undefined) out[field] = scheduleOther[field];
  }
  for (const field of SRS_CONTENT_FIELDS) {
    /* v5.78 (P1-1): пустая строка с другого устройства не стирает текст. */
    if (SRS_KEEP_NONEMPTY.has(field) && srsBlank(content[field]) && !srsBlank(contentOther[field])) out[field] = contentOther[field];
    else if (content[field] !== undefined) out[field] = content[field];
    else if (contentOther[field] !== undefined) out[field] = contentOther[field];
  }
  /* активный вывод не двигает last_review_at — при равном расписании берём больший счётчик */
  if (srsScheduleTime(l) === srsScheduleTime(r) && (l.active_passes !== undefined || r.active_passes !== undefined)) {
    out.active_passes = Math.max(Number(l.active_passes) || 0, Number(r.active_passes) || 0);
  }
  const activeUseDates = uniqueDates(l.activeUseDates, r.activeUseDates);
  if (activeUseDates.length) out.activeUseDates = activeUseDates;
  /* v5.85: «в очередь» / «вернуть» — явное решение с отметкой status_at; старая
     копия с другого устройства не должна его отменять. */
  if (Number(l.status_at) > 0 || Number(r.status_at) > 0) {
    const decided = card => Math.max(Number(card.status_at) || 0, Number(card.last_review_at) || 0);
    const winner = decided(r) > decided(l) ? r : l;
    if (winner.status !== undefined) out.status = winner.status;
    out.status_at = Math.max(Number(l.status_at) || 0, Number(r.status_at) || 0);
    if (Number(winner.status_at) > Math.max(Number(l.last_review_at) || 0, Number(r.last_review_at) || 0)) {
      for (const field of ["due", "due_at"]) if (winner[field] !== undefined) out[field] = winner[field];
    }
  }
  out.last_review_at = Math.max(0, Number(l.last_review_at) || 0, Number(r.last_review_at) || 0);
  out.updated_at = Math.max(0, Number(l.updated_at) || 0, Number(r.updated_at) || 0);
  out.key = srsCardKey(l) || srsCardKey(r) || out.key;
  return out;
}
export function mergeSrsCards(localCards, remoteCards) {
  const map = new Map();
  for (const card of [...list(localCards), ...list(remoteCards)]) {
    if (!plain(card)) continue;
    const key = srsCardKey(card);
    if (!key) continue;
    map.set(key, map.has(key) ? mergeSrsCard(map.get(key), card) : { ...card });
  }
  return [...map.values()];
}
/* v5.76 (P1-4): детерминированные шарды по границам карточек. Ни один шард
   не превышает безопасный лимит Firestore; старый srs_summary читается как есть. */
export function shardSrsCards(cards, { maxChunkBytes = 400000, updatedAt = Date.now() } = {}) {
  const source = list(cards).filter(plain);
  const limit = Math.max(16 * 1024, Math.min(Number(maxChunkBytes) || 400000, SYNC_MAX_BYTES - 32 * 1024));
  const shards = [];
  let bucket = [];
  const docFor = items => ({ cards: items, updatedAt: Math.max(0, Number(updatedAt) || Date.now()) });
  const sizeOf = items => byteLengthUtf8(docFor(items));
  for (const card of source) {
    const next = [...bucket, card];
    if (bucket.length && sizeOf(next) > limit) {
      shards.push(docFor(bucket));
      bucket = [card];
    } else {
      bucket = next;
    }
  }
  if (bucket.length || !shards.length) shards.push(docFor(bucket));
  return shards.map((doc, index) => ({
    id: `srs_summary_${index}`,
    section: "srs_summary",
    shard: index,
    count: shards.length,
    cards: doc.cards,
    updatedAt: doc.updatedAt
  }));
}
export function mergeShardedSrsDocs(docs) {
  const values = [];
  if (Array.isArray(docs)) values.push(...docs);
  else if (plain(docs)) {
    if (Array.isArray(docs.shards)) values.push(...docs.shards);
    else {
      for (const [key, value] of Object.entries(docs)) {
        if (/^srs_summary(?:_\d+)?$/.test(key) && plain(value)) values.push(value);
      }
    }
  }
  const cards = [];
  for (const doc of values) if (plain(doc) && Array.isArray(doc.cards)) cards.push(...doc.cards);
  return mergeSrsCards([], cards);
}

export function normalizeSrsOptionsForSync(raw) {
  if (!plain(raw)) return null;
  const out = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key === "updatedAt" || value == null) continue;
    if (typeof value === "number" && !Number.isFinite(value)) continue;
    if (typeof value === "function") continue;
    out[key] = plain(value) || Array.isArray(value) ? JSON.parse(JSON.stringify(value)) : value;
  }
  return Object.keys(out).length ? out : null;
}
export function mergeSrsOptions(local, remote) {
  const l = normalizeSrsOptionsForSync(local) || {};
  const r = normalizeSrsOptionsForSync(remote) || {};
  if (!Object.keys(l).length) return Object.keys(r).length ? r : null;
  if (!Object.keys(r).length) return l;
  const remoteNewer = timeOf(remote) > timeOf(local);
  const out = { ...l, ...r };
  for (const key of Object.keys(l)) if (key in r) out[key] = remoteNewer ? r[key] : l[key];
  return Object.keys(out).length ? out : null;
}

function mergeSrs(local, remote, now) {
  const l = stripInlineImages(plain(local) ? local : {});
  const r = stripInlineImages(plain(remote) ? remote : {});
  const options = mergeSrsOptions(l.options, r.options);
  return {
    ...(timeOf(r) > timeOf(l) ? r : l),
    ...(options ? { options } : {}),
    cards: mergeSrsCards(l.cards, r.cards),
    updatedAt: Math.max(timeOf(l), timeOf(r), now)
  };
}

function mergeMath(local, remote, now) {
  const l = plain(local) ? local : {};
  const r = plain(remote) ? remote : {};
  return {
    ...(timeOf(r) > timeOf(l) ? r : l),
    progress: mergeMaps(l.progress, r.progress, "math", now, timeOf(l), timeOf(r)),
    updatedAt: Math.max(timeOf(l), timeOf(r), now)
  };
}

/* v5.13 (I-01): только реально хранимые настройки Хаба — без мёртвых полей. */
const HUB_PREFS_FIELDS = Object.freeze([
  "typography", "newsPrefs", "plannerPrefs", "notesPrefs", "moduleThemes", "moduleModes", "dailyQuotePref", "ambience", "habitsDateMode", "inspiration",
  "focusLog", "focusAutoplay", "ambientFavs",
  /* v5.57: выбранный город погоды синхронизируется вместе с Хабом. */
  "weatherCity",
  /* v5.47: «мягкая практика английского» — часть настроек Хаба. */
  "gentleEnglish",
  /* v5.80: тихий режим и время английских напоминаний — каждое поле со своим временем. */
  "quietMode", "englishReminders",
  /* v5.81: компактное зеркало ссылки на пространство расходов. */
  "expensesLink"
]);

function readQuietPref(store) {
  const raw = readLS(store, "hub_quiet_mode_v1", null);
  if (raw === null) return null;
  return { on: Number(raw) === 1, updatedAt: Number(readLS(store, "hub_quiet_mode_at_v1", 0)) || 0 };
}

/* ---------- v5.81: каноническая ссылка на пространство расходов ----------
   Раньше wsId жил только в localStorage и users/{uid}.workspaceId: новое устройство могло
   создать пустое пространство и увести аккаунт за собой. Ссылка едет в hub_sync. */
export const EXPENSES_PREFS_SYNC_LS = "hub_expenses_prefs_v1";
const EXPENSES_WS_ID = /^[A-Za-z0-9_-]{4,128}$/;

export function normalizeExpensesLink(raw) {
  if (!plain(raw)) return null;
  const wsId = String(raw.wsId || raw.workspaceId || "").trim();
  if (!EXPENSES_WS_ID.test(wsId)) return null;
  const stamp = value => {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? Math.trunc(number) : 0;
  };
  return {
    wsId,
    wsCreatedAt: stamp(raw.wsCreatedAt),
    wsJoinedAt: stamp(raw.wsJoinedAt),
    wsUpdatedAt: stamp(raw.wsUpdatedAt),
    hasExpenses: raw.hasExpenses === true || Number(raw.txCount) > 0
  };
}

/* local — это устройство, remote — облако. Порядок правил:
   1) явный вход по коду партнёра (wsJoinedAt) сильнее более старых пространств;
   2) пространство с тратами сильнее пустого;
   3) из двух пустых берётся облачное: свежесозданный локальный код никогда не побеждает;
   4) из двух с тратами — более старое, а если возраст неизвестен, облачное. */
export function mergeExpensesPrefs(local, remote) {
  const mine = normalizeExpensesLink(local), cloud = normalizeExpensesLink(remote);
  if (!mine) return cloud;
  if (!cloud) return mine;
  if (mine.wsId === cloud.wsId) {
    const created = [mine.wsCreatedAt, cloud.wsCreatedAt].filter(Boolean);
    return {
      wsId: mine.wsId,
      wsCreatedAt: created.length ? Math.min(...created) : 0,
      wsJoinedAt: Math.max(mine.wsJoinedAt, cloud.wsJoinedAt),
      wsUpdatedAt: Math.max(mine.wsUpdatedAt, cloud.wsUpdatedAt),
      hasExpenses: mine.hasExpenses || cloud.hasExpenses
    };
  }
  const newerWithData = (other, joined) => other.hasExpenses && other.wsCreatedAt > joined.wsJoinedAt;
  if (mine.wsJoinedAt || cloud.wsJoinedAt) {
    if (mine.wsJoinedAt && cloud.wsJoinedAt) return mine.wsJoinedAt > cloud.wsJoinedAt ? mine : cloud;
    if (mine.wsJoinedAt) return newerWithData(cloud, mine) ? cloud : mine;
    return newerWithData(mine, cloud) ? mine : cloud;
  }
  if (mine.hasExpenses !== cloud.hasExpenses) return mine.hasExpenses ? mine : cloud;
  if (!mine.hasExpenses) return cloud;
  if (mine.wsCreatedAt && cloud.wsCreatedAt && mine.wsCreatedAt < cloud.wsCreatedAt) return mine;
  return cloud;
}

function mergeHubPrefs(local, remote) {
  const l = plain(local) ? local : {};
  const r = plain(remote) ? remote : {};
  const lTime = timeOf(l), rTime = timeOf(r);
  const out = {};
  for (const key of HUB_PREFS_FIELDS) {
    if (key in l || key in r) {
      if (key === "quietMode" || key === "englishReminders") {
        /* Побеждает более позднее изменение самого поля, а не время всей секции. */
        out[key] = !l[key] ? r[key] : !r[key] ? l[key] : timeOf(r[key]) > timeOf(l[key]) ? r[key] : l[key];
      } else if (key === "expensesLink") {
        /* v5.81: зеркало ссылки на пространство расходов — по тем же правилам, что и основная. */
        const link = mergeExpensesPrefs(l[key], r[key]);
        if (link) out[key] = link;
      } else if (["typography","newsPrefs","plannerPrefs","notesPrefs"].includes(key)) {
        const chosen = !l[key] ? r[key] : !r[key] ? l[key] : timeOf(r[key]) > timeOf(l[key]) ? r[key] : l[key];
        out[key] = key === "typography" ? normalizeTypography(chosen) : normalizeModulePrefs(key.replace("Prefs", ""), chosen);
      } else out[key] = mergeValue(l[key], r[key], lTime, rTime);
    }
  }
  out.updatedAt = Math.max(lTime, rTime, Date.now());
  return out;
}

const habitLogCountsOf = logs => {
  const counts = new Map();
  for (const log of list(logs)) {
    const id = String(log?.habitId ?? log?.habit_id ?? "");
    if (!id || log.deleted === true || tonumber(log.deletedAt) > 0) continue;
    if (log.count !== undefined && !(Number(log.count) > 0)) continue;
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  return counts;
};
const mergeTombstoneLists = (tombstones, extraIds, now) => {
  const stamp = Number(now) || Date.now();
  const map = new Map();
  for (const tomb of list(tombstones)) {
    const id = String(tomb?.id ?? tomb ?? "").trim();
    if (!id) continue;
    const at = tonumber(tomb?.deletedAt) || stamp;
    map.set(id, Math.max(at, map.get(id) || 0));
  }
  for (const id of list(extraIds)) {
    const key = String(id ?? "").trim();
    if (key) map.set(key, Math.max(stamp, map.get(key) || 0));
  }
  return [...map.entries()].map(([id, deletedAt]) => ({ id, deletedAt })).sort((a, b) => a.id.localeCompare(b.id));
};

function mergeHabits(local, remote, now) {
  const l = plain(local) ? local : {};
  const r = plain(remote) ? remote : {};
  const asList = value => Array.isArray(value) ? value : plain(value) ? Object.values(value) : [];
  /* v5.82 (2): постоянные надгробия + дедупликация легаси-копий. */
  const mergedHabits = mergeWithTombstones({
    localItems: asList(l.habits), remoteItems: asList(r.habits),
    localTombstones: [...list(l.tombstones), ...list(l.deletedIds)], remoteTombstones: [...list(r.tombstones), ...list(r.deletedIds)],
    section: "habits", now
  });
  const logs = mergeById(asList(l.logs), asList(r.logs), { section: "habits", now, keyOf: item => String(item?.id || `${item?.habitId || ""}_${item?.date || ""}`) });
  /* v5.84: дубль «Пропылесосить» схлопывается и в облаке: побеждает запись с
     реальными отметками, а id проигравшей сразу становится надгробием, иначе
     следующее устройство снова прислало бы старую копию. */
  const deduped = dedupeHabitsWithLosers(mergedHabits.items, { logCounts: habitLogCountsOf(logs) });
  return {
    ...(timeOf(r) > timeOf(l) ? r : l),
    habits: deduped.kept,
    logs,
    tombstones: mergeTombstoneLists(mergedHabits.tombstones, deduped.removedIds, now),
    updatedAt: Math.max(timeOf(l), timeOf(r), now)
  };
}

function mergeNotes(local, remote, now) {
  const l = plain(local) ? local : {};
  const r = plain(remote) ? remote : {};
  const cleanNotes = items => list(items).filter(note => note && note.folder !== "secret");
  const tombstones = mergeById(l.tombstones, r.tombstones, { section: "notes", now });
  /* v5.41: надгробие убивает запись только если она старше удаления — восстановленная из корзины живёт. */
  const deletedAtById = new Map();
  for (const tomb of list(tombstones)) {
    const id = String(tomb?.id || "");
    const deletedAt = tonumber(tomb?.deletedAt);
    if (id && deletedAt > 0) deletedAtById.set(id, Math.max(deletedAt, deletedAtById.get(id) || 0));
  }
  const isTombstoned = item => {
    const deletedAt = deletedAtById.get(String(item?.id || "")) || 0;
    return deletedAt > 0 && timeOf(item) <= deletedAt;
  };
  const notes = mergeById(cleanNotes(l.notes), cleanNotes(r.notes), { section: "notes", now })
    .filter(note => note && note.folder !== "secret" && !isTombstoned(note));
  /* v5.41: надгробия без живой цели больше не нужны — не тащим их в облако вечно. */
  const keptTombstones = list(tombstones).filter(tomb => {
    const id = String(tomb?.id || "");
    const deletedAt = tonumber(tomb?.deletedAt);
    if (!id || deletedAt <= 0) return true;
    return !notes.some(note => String(note?.id || "") === id);
  });
  const folders = [...new Set([...list(l.folders), ...list(r.folders)])].filter(id => id !== "secret");
  return { ...(timeOf(r) > timeOf(l) ? r : l), notes, folders, tombstones: keptTombstones, updatedAt: Math.max(timeOf(l), timeOf(r), now) };
}

/* ================= v5.49 (addendum): Новости в облаке ================= */
/* Дайджест — публичные карточки и настройки сфер. Здесь нет ни ключей, ни
   секретов, поэтому секция синхронизируется обычным белым списком.
   Правила слияния детерминированы: одинаковый вход даёт одинаковый выход. */
export const NEWS_DIGEST_LS = "hub_news_digest_v1";
export const NEWS_PREFS_LS = "hub_news_prefs_v1";
/* В облако уезжает компактный хвост, чтобы документ Firestore оставался лёгким. */
export const NEWS_SYNC_MAX_CARDS = 40;
/* Локально Новости держат до 400 карточек — слияние не должно их обрезать. */
export const NEWS_LOCAL_MAX_CARDS = 400;
const CYRILLIC_RE = /[\u0400-\u04FF]/;

function newsText(value) { return typeof value === "string" ? value : ""; }

/* Ключ дедупликации: id, затем нормализованный адрес, затем заголовок. */
function newsKeyOf(item) {
  if (!plain(item)) return "";
  const id = newsText(item.id).trim();
  if (id) return "id:" + id;
  const url = newsText(item.url).trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  if (url) return "url:" + url;
  const title = newsText(item.title).trim().toLowerCase();
  return title ? "title:" + title : "";
}

/* Переведённая русская карточка ценнее сырой английской: у неё есть кириллица.
   При равном весе побеждает более свежая метка времени. */
function newsCardScore(item) {
  if (!plain(item)) return 0;
  const text = newsText(item.title) + " " + newsText(item.summary) + " " + newsText(item.details);
  let score = CYRILLIC_RE.test(text) ? 1000 : 0;
  score += Math.min(400, Math.trunc((newsText(item.summary).length + newsText(item.details).length) / 10));
  if (item.direct === true) score += 1;
  return score;
}

export function pickNewsCard(first, second) {
  const a = newsCardScore(first);
  const b = newsCardScore(second);
  if (b > a) return second;
  if (a > b) return first;
  return timeOf(second) > timeOf(first) ? second : first;
}

/* Дедупликация карточек по ключу, затем сортировка «свежие сверху» с
   детерминированным тай-брейком по ключу. */
export function mergeNewsCards(localCards, remoteCards, limit = NEWS_SYNC_MAX_CARDS) {
  const map = new Map();
  for (const item of [...list(localCards), ...list(remoteCards)]) {
    if (!plain(item)) continue;
    const key = newsKeyOf(item);
    if (!key) continue;
    const current = map.get(key);
    map.set(key, current ? pickNewsCard(current, item) : item);
  }
  const max = Math.max(1, Math.trunc(Number(limit)) || NEWS_SYNC_MAX_CARDS);
  return [...map.entries()]
    .sort((a, b) => (timeOf(b[1]) - timeOf(a[1])) || String(a[0]).localeCompare(String(b[0])))
    .slice(0, max)
    .map(entry => entry[1]);
}

/* Настройки сфер: побеждает более свежий updatedAt, пустые значения не затирают
   осмысленные. Список сфер объединяется, если метки времени совпали. */
export function mergeNewsPrefs(localPrefs, remotePrefs) {
  const l = plain(localPrefs) ? localPrefs : null;
  const r = plain(remotePrefs) ? remotePrefs : null;
  if (!l) return r ? { ...r } : null;
  if (!r) return { ...l };
  const lTime = Number(l.updatedAt) || 0;
  const rTime = Number(r.updatedAt) || 0;
  const base = rTime > lTime ? { ...r } : { ...l };
  const out = { ...base };
  const spheresOf = value => list(value).map(item => String(item || "")).filter(Boolean);
  const lSpheres = spheresOf(l.activeSpheres);
  const rSpheres = spheresOf(r.activeSpheres);
  const chosen = rTime > lTime ? rSpheres : lSpheres;
  const spheres = chosen.length ? chosen : [...lSpheres, ...rSpheres];
  if (spheres.length) out.activeSpheres = [...new Set(spheres)];
  const autoTranslate = typeof base.autoTranslate === "boolean"
    ? base.autoTranslate
    : typeof l.autoTranslate === "boolean" ? l.autoTranslate : r.autoTranslate;
  if (typeof autoTranslate === "boolean") out.autoTranslate = autoTranslate;
  /* v5.56: свои темы объединяются по id, свежая настройка задаёт enabled. */
  const custom = [];
  const seen = new Set();
  for (const source of [base.customSpheres, rTime > lTime ? l.customSpheres : r.customSpheres]) {
    for (const raw of Array.isArray(source) ? source : []) {
      if (!raw || typeof raw !== "object") continue;
      const id = String(raw.id || "").trim().replace(/[^a-z0-9_-]/gi, "").slice(0, 56);
      const label = String(raw.label || "").replace(/\s+/g, " ").trim().slice(0, 36);
      const query = String(raw.query || "").replace(/\s+/g, " ").trim().slice(0, 120);
      if (!/^custom_[a-z0-9]/.test(id) || !label || !query || seen.has(id)) continue;
      seen.add(id);
      const rssUrls = [];
      for (const value of Array.isArray(raw.rssUrls) ? raw.rssUrls : []) {
        const url = String(value || "").trim();
        if (/^https:\/\//i.test(url) && !rssUrls.includes(url)) rssUrls.push(url.slice(0, 500));
        if (rssUrls.length >= 12) break;
      }
      custom.push({ id, label, query, ...(rssUrls.length ? { rssUrls } : {}), enabled: raw.enabled !== false });
      if (custom.length >= 8) break;
    }
    if (custom.length >= 8) break;
  }
  out.customSpheres = custom;
  if (!out.workerUrl && (l.workerUrl || r.workerUrl)) out.workerUrl = l.workerUrl || r.workerUrl;
  out.updatedAt = Math.max(lTime, rTime);
  return out;
}

function mergeNews(localPayload, remotePayload, now) {
  const prefs = mergeNewsPrefs(localPayload.prefs, remotePayload.prefs);
  const out = {
    ...localPayload,
    ...remotePayload,
    cards: mergeNewsCards(localPayload.cards, remotePayload.cards, NEWS_SYNC_MAX_CARDS),
    updatedAt: Math.max(timeOf(localPayload), timeOf(remotePayload), now)
  };
  if (prefs) out.prefs = prefs; else delete out.prefs;
  return out;
}

/* ================= v5.50: vocab_triage — знакомые слова и очередь незнакомых ================= */
const VOCAB_KNOWN_LS = "hub_known_words_v1";
const VOCAB_QUEUE_LS = "hub_unknown_queue_v1";
const VOCAB_QUEUE_MAX = 1000;

const vocabLemma = value => {
  const text = String(value ?? "").normalize("NFKC").toLocaleLowerCase("en").replace(/[’‘ʼ]/g, "'").trim();
  const clean = text.replace(/^[-']+|[-']+$/g, "");
  return /^[a-z][a-z'-]{0,39}$/.test(clean) ? clean : "";
};

function vocabKnownOf(payload) {
  const source = plain(payload) ? payload.known : null;
  const lemmas = plain(source) ? list(source.lemmas) : list(payload?.lemmas);
  const out = [];
  const seen = new Set();
  for (const item of lemmas) {
    const lemma = vocabLemma(item);
    if (!lemma || seen.has(lemma)) continue;
    seen.add(lemma);
    out.push(lemma);
  }
  return {
    lemmas: out,
    calibratedCount: Math.max(0, Math.trunc(Number(plain(source) ? source.calibratedCount : payload?.calibratedCount) || 0)),
    updatedAt: Math.max(0, Number(plain(source) ? source.updatedAt : payload?.updatedAt) || 0)
  };
}

function vocabQueueOf(payload) {
  const source = plain(payload) ? payload.queue : null;
  const items = plain(source) ? list(source.items) : list(payload?.items);
  const out = [];
  for (const item of items) {
    if (!plain(item)) continue;
    const lemma = vocabLemma(item.lemma);
    if (!lemma) continue;
    out.push({
      lemma,
      surface: String(item.surface ?? lemma).slice(0, 60),
      sentence: String(item.sentence ?? "").replace(/\s+/g, " ").trim().slice(0, 220),
      occurrences: Math.max(1, Math.trunc(Number(item.occurrences) || 1)),
      rank: Math.max(0, Math.trunc(Number(item.rank) || 0)),
      zipf: Number(item.zipf) || 0,
      corpusCount: Math.max(0, Math.trunc(Number(item.corpusCount) || 0)),
      flags: Math.max(0, Math.trunc(Number(item.flags) || 0)),
      cefr: String(item.cefr ?? "").slice(0, 4),
      score: Number(item.score) || 0,
      addedAt: Math.max(0, Number(item.addedAt) || 0)
    });
  }
  return { items: out, updatedAt: Math.max(0, Number(plain(source) ? source.updatedAt : payload?.updatedAt) || 0) };
}

/* Слияние очереди по лемме: больше вхождений и более ясное предложение побеждают.
   Знакомые слова автоматически вычищаются из очереди — на всех устройствах. */
export function mergeVocabQueueItems(localItems, remoteItems, knownLemmas = []) {
  const known = new Set((list(knownLemmas) || []).map(vocabLemma).filter(Boolean));
  const map = new Map();
  for (const item of [...list(localItems), ...list(remoteItems)]) {
    if (!plain(item)) continue;
    const lemma = vocabLemma(item.lemma);
    if (!lemma || known.has(lemma)) continue;
    const prev = map.get(lemma);
    if (!prev) { map.set(lemma, { ...item, lemma }); continue; }
    const richer = String(item.sentence || "").length > String(prev.sentence || "").length ? item : prev;
    map.set(lemma, {
      ...prev,
      ...richer,
      lemma,
      occurrences: Math.max(Number(prev.occurrences) || 1, Number(item.occurrences) || 1),
      score: Math.max(Number(prev.score) || 0, Number(item.score) || 0),
      addedAt: Math.min(Number(prev.addedAt) || 0, Number(item.addedAt) || 0) || Number(prev.addedAt) || 0
    });
  }
  return [...map.values()].slice(0, VOCAB_QUEUE_MAX);
}

/* ================= v5.84: две базы слов (known / unknown → active) =================
   Слияние без воскрешения: known объединяется по union, если надгробная отметка
   не новее; deleted хранит самый поздний deletedAt и чистится через 90 дней;
   unknown и active сливаются по слову — максимум встреч, валидный Zipf, самый
   богатый перевод. Всё, что попало в known или удалено, из очереди исчезает. */
export const VOCAB_TWO_DB_LS = "hub_vocab_two_db_v1";

const twoDbWordOf = value => vocabLemma(value);

function twoDbRecord(raw, fallback) {
  if (!plain(raw)) return null;
  const word = twoDbWordOf(raw.word || raw.lemma || fallback);
  if (!word) return null;
  const contexts = Array.isArray(raw.contexts) ? raw.contexts.filter(item => typeof item === "string" && item.trim()).slice(0, 8) : [];
  const collocations = Array.isArray(raw.collocations) ? raw.collocations.filter(item => typeof item === "string" && item.trim()).slice(0, 12) : [];
  return {
    ...raw,
    word,
    zipf: Number(raw.zipf) > 0 ? Number(raw.zipf) : 0,
    encounterCount: Math.max(1, Math.trunc(Number(raw.encounterCount) || 1)),
    inNGSLorAWL: Boolean(raw.inNGSLorAWL),
    ru: typeof raw.ru === "string" ? raw.ru.trim() : "",
    enDef: typeof raw.enDef === "string" ? raw.enDef.trim() : "",
    example: typeof raw.example === "string" ? raw.example.trim() : "",
    context: typeof raw.context === "string" ? raw.context.trim() : "",
    contexts,
    collocations,
    addedAt: Math.max(0, Number(raw.addedAt) || 0),
    updatedAt: Math.max(0, Number(raw.updatedAt) || 0)
  };
}

function twoDbPool(pool) {
  const out = {};
  if (!plain(pool)) return out;
  for (const [key, raw] of Object.entries(pool)) {
    const record = twoDbRecord(raw, key);
    if (record) out[record.word] = record;
  }
  return out;
}

/* Два экземпляра одного слова: побеждает более частотный и более обжитый. */
function mergeTwoDbRecord(a, b) {
  if (!a) return b;
  if (!b) return a;
  const richer = (x, y) => (String(y || "").length > String(x || "").length ? y : x);
  return {
    ...a,
    ...b,
    word: a.word,
    zipf: Math.max(Number(a.zipf) || 0, Number(b.zipf) || 0),
    encounterCount: Math.max(Number(a.encounterCount) || 1, Number(b.encounterCount) || 1),
    inNGSLorAWL: Boolean(a.inNGSLorAWL || b.inNGSLorAWL),
    ru: richer(a.ru, b.ru),
    enDef: richer(a.enDef, b.enDef),
    example: richer(a.example, b.example),
    context: richer(a.context, b.context),
    contexts: [...new Set([...(a.contexts || []), ...(b.contexts || [])])].slice(0, 8),
    collocations: (b.collocations || []).length >= (a.collocations || []).length ? (b.collocations || []) : (a.collocations || []),
    source: a.source || b.source,
    addedAt: Math.min(Number(a.addedAt) || 0, Number(b.addedAt) || 0) || Math.max(Number(a.addedAt) || 0, Number(b.addedAt) || 0),
    updatedAt: Math.max(Number(a.updatedAt) || 0, Number(b.updatedAt) || 0),
    tags: [...new Set([...(Array.isArray(a.tags) ? a.tags : []), ...(Array.isArray(b.tags) ? b.tags : [])])],
    ...twoDbStamps(a, b)
  };
}
const TWO_DB_STAMPS = ["promotedAt", "demotedAt", "restoredAt", "markedKnownAt"];
const twoDbStamps = (a, b) => Object.fromEntries(TWO_DB_STAMPS.map(field => [field, Math.max(Number(a[field]) || 0, Number(b[field]) || 0)]));

export function mergeTwoDbVocab(localStore, remoteStore, now = Date.now()) {
  const at = Number(now) || Date.now();
  const cutoff = at - TOMBSTONE_TTL_MS;
  const local = plain(localStore) ? localStore : {};
  const remote = plain(remoteStore) ? remoteStore : {};
  const deleted = {};
  for (const source of [local.deleted, remote.deleted]) {
    if (!plain(source)) continue;
    for (const [key, mark] of Object.entries(source)) {
      const word = twoDbWordOf(mark?.word || key);
      const stamp = Math.max(0, Number(mark?.deletedAt ?? mark?.at) || 0);
      if (!word || !stamp || stamp < cutoff) continue;
      if (!deleted[word] || deleted[word].deletedAt < stamp) deleted[word] = { ...mark, word, deletedAt: stamp };
    }
  }
  /* v5.85: «вернули из Знаю» и «вернули в очередь» — более поздние решения. */
  const latest = (names, field) => {
    const out = new Map();
    for (const side of [local, remote]) for (const name of names) {
      for (const [word, record] of Object.entries(twoDbPool(side[name]))) out.set(word, Math.max(out.get(word) || 0, Number(record[field]) || 0));
    }
    return out;
  };
  const restored = latest(["active", "unknown"], "restoredAt");
  /* v5.87: «Отменить» после удаления сильнее уже уехавшего в облако надгробия. */
  for (const word of Object.keys(deleted)) if ((restored.get(word) || 0) > deleted[word].deletedAt) delete deleted[word];
  const demoted = latest(["unknown"], "demotedAt"), promoted = latest(["active"], "promotedAt");
  const isDemoted = word => (demoted.get(word) || 0) > (promoted.get(word) || 0);
  const known = {};
  for (const source of [twoDbPool(local.known), twoDbPool(remote.known)]) {
    for (const [word, record] of Object.entries(source)) {
      if ((restored.get(word) || 0) >= (Number(record.markedKnownAt) || Number(record.updatedAt) || 0) && restored.get(word) > 0) continue;
      const tomb = deleted[word]?.deletedAt || 0;
      const mark = Math.max(Number(record.markedKnownAt) || 0, Number(record.updatedAt) || 0);
      if (tomb && tomb >= mark) continue;
      known[word] = mergeTwoDbRecord(known[word], record);
    }
  }
  const active = {};
  for (const source of [twoDbPool(local.active), twoDbPool(remote.active)]) {
    for (const [word, record] of Object.entries(source)) {
      if (deleted[word] || known[word] || isDemoted(word)) continue;
      active[word] = mergeTwoDbRecord(active[word], record);
    }
  }
  const unknown = {};
  for (const source of [twoDbPool(local.unknown), twoDbPool(remote.unknown)]) {
    for (const [word, record] of Object.entries(source)) {
      if (deleted[word] || known[word] || active[word]) continue;
      unknown[word] = mergeTwoDbRecord(unknown[word], record);
    }
  }
  /* Данные из устаревшей «активной» копии пересобранного слова не теряем. */
  for (const source of [twoDbPool(local.active), twoDbPool(remote.active)]) {
    for (const [word, record] of Object.entries(source)) {
      if (unknown[word] && isDemoted(word)) unknown[word] = mergeTwoDbRecord(unknown[word], record);
    }
  }
  const meta = plain(local.meta) || plain(remote.meta)
    ? {
        ...(plain(remote.meta) ? remote.meta : {}),
        ...(plain(local.meta) ? local.meta : {}),
        createdAt: Math.min(Number(local.meta?.createdAt) || at, Number(remote.meta?.createdAt) || at),
        updatedAt: Math.max(Number(local.meta?.updatedAt) || 0, Number(remote.meta?.updatedAt) || 0, at)
      }
    : { createdAt: at, updatedAt: at };
  return {
    version: Math.max(1, Math.trunc(Number(local.version) || Number(remote.version) || 1)),
    known, unknown, active, deleted, meta
  };
}

export function mergeVocabTriage(localPayload, remotePayload, now = Date.now()) {
  const localKnown = vocabKnownOf(localPayload);
  const remoteKnown = vocabKnownOf(remotePayload);
  const merged = new Set([...localKnown.lemmas, ...remoteKnown.lemmas]);
  const lemmas = [...merged];
  const queue = mergeVocabQueueItems(vocabQueueOf(localPayload).items, vocabQueueOf(remotePayload).items, lemmas);
  /* v5.84: две базы слов едут в том же срезе vocab_triage. */
  const localTwoDb = plain(localPayload) ? localPayload.twoDb : null;
  const remoteTwoDb = plain(remotePayload) ? remotePayload.twoDb : null;
  const result = {
    known: {
      lemmas,
      calibratedCount: Math.max(localKnown.calibratedCount, remoteKnown.calibratedCount),
      updatedAt: Math.max(localKnown.updatedAt, remoteKnown.updatedAt)
    },
    queue: { items: queue },
    updatedAt: Math.max(timeOf(localPayload), timeOf(remotePayload), now)
  };
  if (plain(localTwoDb) || plain(remoteTwoDb)) result.twoDb = mergeTwoDbVocab(localTwoDb, remoteTwoDb, now);
  return result;
}

/* Детерминированное слияние секции: локальное и облачное объединяются по id/updatedAt,
   надгробия не воскрешают удалённые записи, старые надгробия вычищаются. */
/* ================= v5.67: «Органическая химия (Clayden)» =================
   Прогресс, закладки и заметки сливаются поэлементно: у каждого элемента есть
   время последнего изменения, а удаление хранится пустой отметкой. Поэтому
   снятая закладка или стёртая заметка не «воскресают» с другого устройства.
   Журнал отметок — hub_clayden_stamps_v1; сами ключи clayden.* читает книга. */
export const CLAYDEN_SYNC_KEYS = Object.freeze({
  progress: "clayden.progress.v1",
  bookmarks: "clayden.bookmarks.v1",
  notes: "clayden.notes.v1",
  last: "clayden.last.v1",
  prefs: "clayden.prefs.v1"
});
export const CLAYDEN_STAMPS_LS = "hub_clayden_stamps_v1";
const CLAYDEN_ITEM_ID = /^(?:(?:r|p|bs|bm|n):.+|last|prefs)$/;

const claydenGroupOf = id => {
  if (id === "last" || id === "prefs") return id;
  if (id.startsWith("n:")) return "notes";
  return id.startsWith("r:") || id.startsWith("p:") ? "progress" : "bookmarks";
};

/* Строка с отсортированными ключами: одинаковое содержимое — одинаковая запись. */
function claydenJson(value) {
  if (Array.isArray(value)) return "[" + value.map(claydenJson).join(",") + "]";
  if (plain(value)) {
    return "{" + Object.keys(value).sort().filter(key => value[key] !== undefined)
      .map(key => JSON.stringify(key) + ":" + claydenJson(value[key])).join(",") + "}";
  }
  return JSON.stringify(value === undefined ? null : value);
}

function claydenGroupItems(group, value) {
  const map = (prefix, source, timeField) => Object.entries(plain(source) ? source : {})
    .map(([id, item]) => [prefix + id, item, timeField ? tonumber(item?.[timeField]) : 0]);
  if (group === "progress") return [...map("r:", value.read, ""), ...map("p:", value.problems, "")];
  if (group === "bookmarks") return [...map("bs:", value.sections, "ts"), ...map("bm:", value.schemes, "ts")];
  if (group === "notes") return map("n:", value, "updatedAt");
  return [[group, value, group === "last" ? tonumber(value.ts) : 0]];
}

/* Отсутствующий или повреждённый ключ не попадает в состояние: иначе очищенное
   браузером хранилище превратилось бы в массовое удаление в облаке. */
function readClaydenState(store) {
  const state = {};
  for (const [group, key] of Object.entries(CLAYDEN_SYNC_KEYS)) {
    try {
      const value = JSON.parse(store?.getItem?.(key) ?? "null");
      if (plain(value)) state[group] = value;
    } catch { /* книга сама перепишет повреждённый ключ */ }
  }
  return state;
}

export function parseClaydenItems(source) {
  let data = source;
  if (typeof source === "string") {
    try { data = JSON.parse(source); } catch { data = null; }
  }
  const out = {};
  for (const [id, entry] of Object.entries(plain(data) ? data : {})) {
    if (!CLAYDEN_ITEM_ID.test(id) || !Array.isArray(entry) || !tonumber(entry[0])) continue;
    if (entry[1] !== null && typeof entry[1] !== "string") continue;
    out[id] = [Number(entry[0]), entry[1]];
  }
  return out;
}

/* Поэлементно побеждает более позднее изменение; при равенстве — живая запись. */
export function mergeClaydenItems(localItems, remoteItems, now = Date.now()) {
  const out = { ...parseClaydenItems(localItems) };
  for (const [id, entry] of Object.entries(parseClaydenItems(remoteItems))) {
    const mine = out[id];
    const tie = mine && entry[0] === mine[0] && entry[1] !== null && (mine[1] === null || entry[1] > mine[1]);
    if (!mine || entry[0] > mine[0] || tie) out[id] = entry;
  }
  for (const [id, entry] of Object.entries(out)) {
    if (entry[1] === null && now - entry[0] > TOMBSTONE_TTL_MS) delete out[id];
  }
  return out;
}

/* Сверяет ключи clayden.* с журналом и отмечает всё изменившееся с прошлого раза. */
function stampClaydenLocal(store, now = Date.now()) {
  const saved = readLS(store, CLAYDEN_STAMPS_LS, null);
  const known = saved?.init === true;
  const items = parseClaydenItems(saved?.items);
  const state = readClaydenState(store);
  const present = new Set();
  for (const [group, value] of Object.entries(state)) {
    for (const [id, item, ownTime] of claydenGroupItems(group, value)) {
      if (item === undefined || item === null) continue;
      present.add(id);
      const json = claydenJson(item);
      const previous = items[id];
      if (previous && previous[1] === json) continue;
      /* Первое знакомство с устройством: записи без даты считаются самыми старыми. */
      const stamp = previous
        ? (ownTime > previous[0] ? ownTime : Math.max(now, previous[0] + 1))
        : (ownTime || (known ? now : 1));
      items[id] = [stamp, json];
    }
  }
  for (const [id, entry] of Object.entries(items)) {
    if (entry[1] !== null && !present.has(id) && state[claydenGroupOf(id)]) items[id] = [Math.max(now, entry[0] + 1), null];
  }
  const fresh = mergeClaydenItems(items, {}, now);
  if (!saved || claydenJson(saved.items) !== claydenJson(fresh)) writeLS(store, CLAYDEN_STAMPS_LS, { init: true, items: fresh });
  return fresh;
}

/* Синхронная сборка: успевает встать в очередь даже из pagehide. */
export function collectClaydenSection(storage = null, now = Date.now()) {
  const store = storage || safeStorage(globalThis);
  if (!store) return null;
  const items = stampClaydenLocal(store, now);
  const times = Object.values(items).map(entry => entry[0]);
  return times.length ? { progress: claydenJson(items), updatedAt: Math.max(...times) } : null;
}

/* Локальные ключи заново сверяются прямо перед записью: правки, сделанные в
   открытой книге, пока шёл запрос в облако, не теряются. */
function applyClaydenSection(store, merged, now = Date.now()) {
  if (!store) return false;
  const items = mergeClaydenItems(stampClaydenLocal(store, now), merged?.progress, now);
  const next = {};
  for (const [id, [, json]] of Object.entries(items)) {
    const group = claydenGroupOf(id);
    if (group === "progress") next.progress ||= { read: {}, problems: {} };
    else if (group === "bookmarks") next.bookmarks ||= { sections: {}, schemes: {} };
    else if (group === "notes") next.notes ||= {};
    if (json === null) continue;
    let value;
    try { value = JSON.parse(json); } catch { continue; }
    if (group === "last" || group === "prefs") { next[group] = value; continue; }
    const cut = id.indexOf(":");
    const kind = id.slice(0, cut), name = id.slice(cut + 1);
    if (name === "__proto__") continue;
    if (kind === "r") next.progress.read[name] = value;
    else if (kind === "p") next.progress.problems[name] = value;
    else if (kind === "bs") next.bookmarks.sections[name] = value;
    else if (kind === "bm") next.bookmarks.schemes[name] = value;
    else next.notes[name] = value;
  }
  const current = readClaydenState(store);
  let ok = true;
  for (const [group, value] of Object.entries(next)) {
    if (current[group] && claydenJson(current[group]) === claydenJson(value)) continue;
    if (!writeLS(store, CLAYDEN_SYNC_KEYS[group], value)) ok = false;
  }
  if (!writeLS(store, CLAYDEN_STAMPS_LS, { init: true, items })) ok = false;
  return ok;
}

function mergeClayden(local, remote, now) {
  return {
    progress: claydenJson(mergeClaydenItems(local?.progress, remote?.progress, now)),
    updatedAt: Math.max(timeOf(local), timeOf(remote), now)
  };
}

/* ================= v5.82 (2): постоянные надгробия Задач и Привычек =================
   Симптом: задача «Покупки» (18:30) и вторая привычка «Пропылесосить» с чужой
   чётностью дня возвращались после каждой синхронизации, даже после удаления
   из Корзины навсегда. Причина — у Задач и Привычек не было постоянного
   надгробия: облако отдавало старую копию, а mergeById считал её «просто
   записью» и возвращал в список.

   Теперь удаление — это факт с id и временем. Надгробие живёт, пока живой
   записи новее него не существует, и переживает любое слияние. */

export const TASK_TOMBSTONES_LS = "hub_task_tombstones_v1";
export const HABIT_TOMBSTONES_LS = "hub_habit_tombstones_v1";

/* ===================== v5.94 (2): скидочные карты в облаке =====================
   Отдельная облачная секция «loyalty_cards»: в облако уходят только название,
   номер и штрихкод. Пароль Сейфа не нужен и никогда не спрашивается.
   Слияние — LWW по id+updatedAt, удаления живут надгробиями и не воскресают. */
export const VAULT_CARDS_LS = "hub_vault_cards_v1";
export const VAULT_CARDS_TOMBSTONES_LS = "hub_vault_cards_tombstones_v1";
export const LOYALTY_CARD_FORMATS = Object.freeze(["ean13", "code128", "qr"]);
export const LOYALTY_TOMBSTONE_TTL_MS = 90 * 24 * 3600 * 1000;
export const LOYALTY_QR_MAX_BYTES = 120 * 1024;
export const LOYALTY_PAYLOAD_MAX_BYTES = 850 * 1024;

const loyaltyHex = (value, fallback) => {
  const match = String(value || "").trim().match(/^#?([0-9a-f]{6})$/i);
  return match ? `#${match[1].toLowerCase()}` : fallback;
};
const loyaltyText = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const loyaltyStampOf = value => Math.max(0, Number(value?.updatedAt) || 0, Number(value?.createdAt) || 0);

/* Разрешённая миниатюра QR: только компактный dataURL до 120 КБ. */
export function loyaltyQrPhotoOk(value) {
  const raw = String(value || "");
  if (!raw || raw.length > LOYALTY_QR_MAX_BYTES) return "";
  if (!/^data:image\/(png|jpeg|jpg|webp);base64,[a-z0-9+/=]+$/i.test(raw)) return "";
  return raw;
}

/* Канонический вид карты в облаке: id, название, номер, формат, цвет,
   срок, метки времени и (по желанию) миниатюра QR. Ничего секретного. */
export function normalizeLoyaltyCard(raw, now = Date.now()) {
  if (!raw || typeof raw !== "object") return null;
  const id = loyaltyText(raw.id, 80);
  const title = loyaltyText(raw.title, 80);
  const number = String(raw.number ?? raw.code ?? "").replace(/\s+/g, "").slice(0, 40);
  if (!id || !title || !number) return null;
  const format = LOYALTY_CARD_FORMATS.includes(raw.format) ? raw.format : (/^\d{13}$/.test(number) ? "ean13" : "code128");
  const expiresRaw = String(raw.expiresAt ?? raw.expires ?? "");
  const expiresAt = /^\d{4}-\d{2}-\d{2}$/.test(expiresRaw) ? expiresRaw : "";
  const createdAt = Math.max(0, Number(raw.createdAt) || 0) || now;
  const updatedAt = Math.max(createdAt, Number(raw.updatedAt) || 0);
  const card = {
    id,
    title,
    number,
    format,
    color: loyaltyHex(raw.color, "#4d5565"),
    expiresAt,
    createdAt,
    updatedAt
  };
  const qrPhoto = format === "qr" ? loyaltyQrPhotoOk(raw.qrPhoto) : "";
  if (qrPhoto) card.qrPhoto = qrPhoto;
  return card;
}

/* Слияние карт и надгробий: свежая правка побеждает, удаление не воскресает,
   а карта, отредактированная ПОСЛЕ удаления, честно возвращается. */
export function mergeLoyaltyCards(localCards = [], remoteCards = [], localTombstones = [], remoteTombstones = [], now = Date.now()) {
  const tombBy = new Map();
  for (const raw of [...list(localTombstones), ...list(remoteTombstones)]) {
    const id = String(raw?.id || "").trim();
    const deletedAt = Math.max(0, Number(raw?.deletedAt) || 0);
    if (!id || !deletedAt) continue;
    tombBy.set(id, Math.max(deletedAt, tombBy.get(id) || 0));
  }
  const byId = new Map();
  for (const raw of list(localCards)) {
    const card = normalizeLoyaltyCard(raw, now);
    if (!card) continue;
    const previous = byId.get(card.id);
    if (!previous || loyaltyStampOf(card) > loyaltyStampOf(previous)) byId.set(card.id, card);
  }
  for (const raw of list(remoteCards)) {
    const card = normalizeLoyaltyCard(raw, now);
    if (!card) continue;
    const previous = byId.get(card.id);
    if (!previous || loyaltyStampOf(card) >= loyaltyStampOf(previous)) byId.set(card.id, card);
  }
  /* Надгробие сильнее любой не более новой версии карты. */
  const tombstones = [];
  for (const [id, deletedAt] of tombBy) {
    if (now - deletedAt > LOYALTY_TOMBSTONE_TTL_MS) continue;
    const card = byId.get(id);
    if (card && loyaltyStampOf(card) > deletedAt) continue;
    byId.delete(id);
    tombstones.push({ id, deletedAt });
  }
  const cards = [...byId.values()].sort((left, right) =>
    (left.createdAt - right.createdAt) || String(left.id).localeCompare(String(right.id)));
  return { cards, tombstones };
}

/* Сборка секции: карты уже без пароля, с жёстким потолком 850 КБ. */
export function collectLoyaltyCardsPayload(storage = null, now = Date.now()) {
  const store = storage || safeStorage(globalThis);
  if (!store) return null;
  const rawCards = list(readLS(store, VAULT_CARDS_LS, []));
  const rawTombstones = list(readLS(store, VAULT_CARDS_TOMBSTONES_LS, []));
  const merged = mergeLoyaltyCards(rawCards, [], rawTombstones, [], now);
  if (!merged.cards.length && !merged.tombstones.length) return null;
  const cards = merged.cards.map(card => ({ ...card }));
  const trimToLimit = () => {
    let guard = 0;
    while (cards.some(card => card.qrPhoto) && byteLengthUtf8(cards) > LOYALTY_PAYLOAD_MAX_BYTES && guard < cards.length + 1) {
      let biggest = -1;
      let biggestSize = -1;
      cards.forEach((card, index) => {
        const size = card.qrPhoto ? card.qrPhoto.length : -1;
        if (size > biggestSize) { biggestSize = size; biggest = index; }
      });
      if (biggest < 0) break;
      delete cards[biggest].qrPhoto;
      guard += 1;
    }
    return cards;
  };
  const safeCards = trimToLimit();
  return { cards: safeCards, tombstones: merged.tombstones, updatedAt: now };
}

/* Запись объединённого результата локально — в родном для Сейфа виде карты. */
export function applyLoyaltyCardsPayload(storage, payload, now = Date.now()) {
  const store = storage || safeStorage(globalThis);
  if (!store || !payload || typeof payload !== "object") return false;
  const localCards = list(readLS(store, VAULT_CARDS_LS, []));
  const localTombstones = list(readLS(store, VAULT_CARDS_TOMBSTONES_LS, []));
  const merged = mergeLoyaltyCards(localCards, payload.cards, localTombstones, payload.tombstones, now);
  const previousById = new Map(localCards
    .filter(card => card && card.id)
    .map(card => [String(card.id), card]));
  const next = merged.cards.map(card => {
    const previous = previousById.get(card.id) || {};
    const local = {
      ...previous,
      id: card.id,
      title: card.title,
      code: card.number,
      format: card.format,
      color: card.color,
      expires: card.expiresAt,
      createdAt: card.createdAt,
      updatedAt: card.updatedAt
    };
    if (card.qrPhoto) local.qrPhoto = card.qrPhoto;
    else if (previous.qrPhoto && card.format !== "qr") delete local.qrPhoto;
    return local;
  });
  return writeLS(store, VAULT_CARDS_LS, next) && writeLS(store, VAULT_CARDS_TOMBSTONES_LS, merged.tombstones);
}

export function makeTombstone(id, now = Date.now()) {
  const key = String(id ?? "").trim();
  if (!key) return null;
  return { id: key, deletedAt: Number(now) || Date.now() };
}

/* v5.84: реальные хранилища надгробий Задач и Привычек. Константы
   TASK_TOMBSTONES_LS / HABIT_TOMBSTONES_LS существовали с v5.82, но в них
   никто не писал — поэтому облако воскрешало удалённые «Покупки» и дубль
   «Пропылесосить». Удаление теперь это факт, записанный в localStorage.
   Каждый помощник безопасен без storage (приватный режим, SSR, тесты). */
const readTombstoneList = (key, storage = null, now = Date.now()) => {
  const store = storage || safeStorage(globalThis);
  const stamp = Number(now) || Date.now();
  return list(pruneTombstones(readLS(store, key, []), stamp))
    .filter(item => typeof item === "string" || plain(item));
};
const writeTombstoneList = (key, value = [], storage = null, now = Date.now()) => {
  const store = storage || safeStorage(globalThis);
  const stamp = Number(now) || Date.now();
  return writeLS(store, key, list(pruneTombstones(list(value), stamp)));
};
const normalizeTombstoneList = (value, stamp) => list(value).map(item => {
  if (typeof item === "string") return { id: item.trim(), deletedAt: stamp };
  if (!plain(item)) return null;
  const id = String(item.id ?? item.key ?? "").trim();
  if (!id) return null;
  return { id, deletedAt: tonumber(item.deletedAt ?? item.deleted ?? item.at) || stamp };
}).filter(Boolean);
const recordTombstoneIn = (key, id, storage = null, now = Date.now()) => {
  const stamp = Number(now) || Date.now();
  const clean = String(id ?? "").trim();
  const existing = normalizeTombstoneList(readTombstoneList(key, storage, stamp), stamp);
  if (!clean) return existing;
  const next = existing.filter(item => item.id !== clean);
  next.push({ id: clean, deletedAt: stamp });
  next.sort((a, b) => a.id.localeCompare(b.id));
  writeTombstoneList(key, next, storage, stamp);
  return next;
};
const clearTombstoneIn = (key, id, storage = null, now = Date.now()) => {
  const stamp = Number(now) || Date.now();
  const clean = String(id ?? "").trim();
  const existing = readTombstoneList(key, storage, stamp);
  if (!clean) return existing;
  const next = existing.filter(item => (typeof item === "string" ? item.trim() : String(item?.id ?? "")) !== clean);
  if (next.length !== existing.length) writeTombstoneList(key, next, storage, stamp);
  return next;
};

export const readTaskTombstones = (storage = null, now = Date.now()) => readTombstoneList(TASK_TOMBSTONES_LS, storage, now);
export const writeTaskTombstones = (value = [], storage = null, now = Date.now()) => writeTombstoneList(TASK_TOMBSTONES_LS, value, storage, now);
export const recordTaskTombstone = (id, storage = null, now = Date.now()) => recordTombstoneIn(TASK_TOMBSTONES_LS, id, storage, now);
export const clearTaskTombstone = (id, storage = null, now = Date.now()) => clearTombstoneIn(TASK_TOMBSTONES_LS, id, storage, now);

export const readHabitTombstones = (storage = null, now = Date.now()) => readTombstoneList(HABIT_TOMBSTONES_LS, storage, now);
export const writeHabitTombstones = (value = [], storage = null, now = Date.now()) => writeTombstoneList(HABIT_TOMBSTONES_LS, value, storage, now);
export const recordHabitTombstone = (id, storage = null, now = Date.now()) => recordTombstoneIn(HABIT_TOMBSTONES_LS, id, storage, now);
export const clearHabitTombstone = (id, storage = null, now = Date.now()) => clearTombstoneIn(HABIT_TOMBSTONES_LS, id, storage, now);

export function tombstoneIndex(value) {
  const map = new Map();
  for (const item of list(value)) {
    /* Легаси-формат deletedIds: ["id"] — это удаление без даты, то есть
       «больше никогда». Живая запись не может быть новее такого надгробия. */
    if (typeof item === "string") {
      const id = item.trim();
      if (id) map.set(id, Number.MAX_SAFE_INTEGER);
      continue;
    }
    if (!plain(item)) continue;
    const id = String(item.id ?? item.key ?? "").trim();
    const deletedAt = tonumber(item.deletedAt ?? item.deleted ?? item.at);
    if (!id || deletedAt <= 0) continue;
    map.set(id, Math.max(deletedAt, map.get(id) || 0));
  }
  return map;
}

export function isTombstonedId(id, tombstones, at = 0) {
  const deletedAt = tombstoneIndex(tombstones).get(String(id ?? "")) || 0;
  if (deletedAt <= 0) return false;
  /* Живая запись, изменённая ПОСЛЕ удаления, — это осознанное восстановление. */
  return !(Number(at) > deletedAt);
}

export function filterTombstoned(items, tombstones, { idOf = null } = {}) {
  const index = tombstoneIndex(tombstones);
  if (!index.size) return list(items).slice();
  const keyOf = item => (idOf ? idOf(item) : String(item?.id ?? item?.habitId ?? ""));
  return list(items).filter(item => {
    if (!plain(item)) return false;
    const deletedAt = index.get(keyOf(item)) || 0;
    if (deletedAt <= 0) return true;
    return timeOf(item) > deletedAt;
  });
}

/* Слияние задач/привычек с постоянными надгробиями: надгробия объединяются,
   мёртвые записи вычищаются, а надгробие без живой цели сохраняется. */
export function mergeWithTombstones({
  localItems = [], remoteItems = [], localTombstones = [], remoteTombstones = [],
  section = "planner", now = Date.now(), idOf = null
} = {}) {
  /* Надгробия Задач/Привычек не стареют: mergeById вычищает записи старше
     90 дней, а здесь удаление должно быть постоянным, иначе через квартал
     облако снова воскресит «Покупки» и дубль «Пропылесосить». */
  const tombstoneMap = new Map();
  for (const source of [list(localTombstones), list(remoteTombstones)]) {
    for (const tomb of source) {
      if (typeof tomb === "string") { tombstoneMap.set(tomb, Number.MAX_SAFE_INTEGER); continue; }
      if (!plain(tomb)) continue;
      const id = String(tomb.id ?? tomb.key ?? "").trim();
      if (!id) continue;
      const at = tonumber(tomb.deletedAt ?? tomb.deleted ?? tomb.at);
      tombstoneMap.set(id, Math.max(at > 0 ? at : Number.MAX_SAFE_INTEGER, tombstoneMap.get(id) || 0));
    }
  }
  const tombstones = [...tombstoneMap.entries()]
    .map(([id, deletedAt]) => ({ id, deletedAt }))
    .sort((a, b) => a.id.localeCompare(b.id));
  const keyOf = item => (idOf ? idOf(item) : String(item?.id ?? item?.habitId ?? ""));
  const items = filterTombstoned(
    mergeById(localItems, remoteItems, { section, now, keyOf: item => keyOf(item) }),
    tombstones,
    { idOf: keyOf }
  );
  const liveIds = new Set(items.map(item => keyOf(item)));
  const kept = list(tombstones).filter(tomb => {
    const id = String(tomb?.id ?? "");
    return id && !liveIds.has(id);
  });
  return { items, tombstones: kept };
}

/* «Экран дня за 60 секунд» показывает проекцию Планнера. Legacy-сид «Покупки»
   жил только в проекции, поэтому тап по нему не находил живую задачу и падал
   с «Не удалось отметить дело». Теперь проекция фильтруется по живым id. */
export function reconcileDayScreenTasks({ plannerTasks = [], projections = [], tombstones = [], now = Date.now() } = {}) {
  const alive = new Map();
  for (const task of list(plannerTasks)) {
    if (!plain(task)) continue;
    const id = String(task.id ?? "");
    if (!id) continue;
    alive.set(id, task);
  }
  const out = [];
  const seen = new Set();
  for (const item of list(projections)) {
    if (!plain(item)) continue;
    const id = String(item.id ?? item.taskId ?? "");
    if (!id || seen.has(id)) continue;
    const live = alive.get(id);
    if (!live) continue;
    if (live.deleted === true || tonumber(live.deletedAt) > 0) continue;
    if (isTombstonedId(id, tombstones, timeOf(live))) continue;
    seen.add(id);
    out.push({ ...live, ...item, id });
  }
  return out;
}

/* Две «Пропылесосить» — это дубль одной привычки: старая копия с неверной
   чётностью дня. v5.84: имя берём из name (так пишет habits.js) ИЛИ title (так
   пишут старые записи и тесты), нормализуем регистр и пробелы. Архив и
   удалённые не трогаем; среди живых побеждает та, у кого больше реальных
   отметок, затем свежее updatedAt, затем createdAt. */
const habitLabelOf = habit => String(habit?.name ?? habit?.title ?? "")
  .trim().toLocaleLowerCase("ru").replace(/\s+/g, " ");
const habitIsArchived = habit => !plain(habit)
  || habit.deleted === true || habit.archived === true
  || tonumber(habit.deletedAt) > 0 || tonumber(habit.archivedAt) > 0;
const habitLogCount = (habit, logCounts) => {
  if (!logCounts || !habit) return 0;
  const id = String(habit.id ?? "");
  if (!id) return 0;
  let raw = 0;
  try {
    raw = typeof logCounts.get === "function" ? logCounts.get(id) : logCounts[id];
  } catch { raw = 0; }
  const n = Number(Array.isArray(raw) ? raw.length : plain(raw) ? Object.keys(raw).length : raw);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const habitBeats = (candidate, current, logCounts) => {
  const left = [habitLogCount(candidate, logCounts), tonumber(candidate?.updatedAt) || timeOf(candidate), tonumber(candidate?.createdAt)];
  const right = [habitLogCount(current, logCounts), tonumber(current?.updatedAt) || timeOf(current), tonumber(current?.createdAt)];
  for (let index = 0; index < left.length; index += 1) {
    if ((left[index] || 0) !== (right[index] || 0)) return (left[index] || 0) > (right[index] || 0);
  }
  return false;
};

export function dedupeHabitsWithLosers(habits = [], { logCounts = null } = {}) {
  const source = list(habits);
  const winners = new Map();
  for (const habit of source) {
    if (habitIsArchived(habit)) continue;
    const id = String(habit.id ?? "");
    if (!id) continue;
    const label = habitLabelOf(habit);
    if (!label) continue;
    const prev = winners.get(label);
    if (!prev || habitBeats(habit, prev, logCounts)) winners.set(label, habit);
  }
  const keepIds = new Set([...winners.values()].map(habit => String(habit.id ?? "")));
  const kept = [];
  const removedIds = [];
  const seenLosers = new Set();
  for (const habit of source) {
    if (habitIsArchived(habit)) { kept.push(habit); continue; }
    const id = String(habit.id ?? "");
    if (!id || keepIds.has(id)) { kept.push(habit); continue; }
    /* v5.85 (P0-2): привычку с настоящими отметками не удаляем — «Зарядка»
       утром и вечером с одним названием остаётся двумя привычками. */
    if (habitLogCount(habit, logCounts) > 0) { kept.push(habit); continue; }
    if (!seenLosers.has(id)) { seenLosers.add(id); removedIds.push(id); }
  }
  return { kept, removedIds };
}

/* Совместимость: прежняя сигнатура возвращает массив, а не объект. */
export function dedupeHabits(habits = [], { logCounts = null } = {}) {
  return dedupeHabitsWithLosers(habits, { logCounts }).kept;
}

export function mergeSyncPayload(section, localPayload, remotePayload, now = Date.now()) {
  if (!section) return null;
  if (remotePayload == null) return pruneTombstones(localPayload || {}, now);
  if (localPayload == null) return pruneTombstones(remotePayload || {}, now);
  let merged;
  if (section === "planner") {
    /* v5.82 (2): задачи сливаются вместе с постоянными надгробиями. */
    const mergedTasks = mergeWithTombstones({
      localItems: localPayload.tasks, remoteItems: remotePayload.tasks,
      localTombstones: localPayload.tombstones, remoteTombstones: remotePayload.tombstones,
      section, now
    });
    merged = {
      ...localPayload, ...remotePayload,
      tasks: mergedTasks.items,
      tombstones: mergedTasks.tombstones,
      updatedAt: Math.max(timeOf(localPayload), timeOf(remotePayload), now)
    };
  }
  else if (section === "notes") merged = mergeNotes(localPayload, remotePayload, now);
  else if (section === "roadmap") merged = mergeRoadmap(localPayload, remotePayload, now);
  else if (section === "habits") merged = mergeHabits(localPayload, remotePayload, now);
  else if (section === "expenses_subs") {
    const tombstones = mergeById(localPayload.tombstones, remotePayload.tombstones, { section, now });
    /* v5.41: подписка, восстановленная из корзины (новее надгробия), остаётся живой. */
    const deletedAtById = new Map();
    for (const tomb of list(tombstones)) {
      const id = String(tomb?.id || "");
      const deletedAt = tonumber(tomb?.deletedAt);
      if (id && deletedAt > 0) deletedAtById.set(id, Math.max(deletedAt, deletedAtById.get(id) || 0));
    }
    const subscriptions = mergeById(localPayload.subscriptions, remotePayload.subscriptions, { section, now })
      .filter(sub => {
        const deletedAt = deletedAtById.get(String(sub?.id || "")) || 0;
        return !(deletedAt > 0 && timeOf(sub) <= deletedAt);
      });
    const keptTombstones = list(tombstones).filter(tomb => {
      const id = String(tomb?.id || "");
      const deletedAt = tonumber(tomb?.deletedAt);
      if (!id || deletedAt <= 0) return true;
      return !subscriptions.some(sub => String(sub?.id || "") === id);
    });
    merged = {
      ...localPayload, ...remotePayload,
      subscriptions,
      tombstones: keptTombstones,
      updatedAt: Math.max(timeOf(localPayload), timeOf(remotePayload), now)
    };
    const wsLink = mergeExpensesPrefs(localPayload.wsLink, remotePayload.wsLink);
    if (wsLink) merged.wsLink = wsLink;
  }
  else if (section === "reading_state") merged = mergeReading(localPayload, remotePayload, now);
  else if (section === "srs_summary") merged = mergeSrs(localPayload, remotePayload, now);
  else if (section === "pronunciation") {
    const lTime = timeOf(localPayload), rTime = timeOf(remotePayload);
    merged = {
      ...mergeValue(localPayload, remotePayload, lTime, rTime),
      progress: mergeMaps(localPayload.progress, remotePayload.progress, section, now, lTime, rTime),
      accent: mergeValue(localPayload.accent, remotePayload.accent, lTime, rTime),
      updatedAt: Math.max(lTime, rTime, now)
    };
  }
  else if (section === "news") merged = mergeNews(localPayload, remotePayload, now);
  else if (section === "vocab_triage") merged = mergeVocabTriage(localPayload, remotePayload, now);
  else if (section === "hub_prefs") merged = mergeHubPrefs(localPayload, remotePayload);
  else if (section === "math") merged = mergeMath(localPayload, remotePayload, now);
  else if (section === "clayden") merged = mergeClayden(localPayload, remotePayload, now);
  else if (section === "loyalty_cards") {
    /* v5.94 (2): карты сливаются LWW по id+updatedAt, надгробия не воскресают. */
    const mergedCards = mergeLoyaltyCards(
      localPayload.cards, remotePayload.cards,
      localPayload.tombstones, remotePayload.tombstones, now
    );
    merged = {
      ...localPayload, ...remotePayload,
      cards: mergedCards.cards,
      tombstones: mergedCards.tombstones,
      updatedAt: Math.max(timeOf(localPayload), timeOf(remotePayload), now)
    };
  }
  else if (section === "learning_progress") merged = mergeLearningProgress(localPayload, remotePayload, now, {
    prefer: timeOf(remotePayload) >= timeOf(localPayload) ? "remote" : "local"
  }) || mergeValue(localPayload, remotePayload);
  else merged = mergeValue(localPayload, remotePayload);
  return pruneTombstones(merged, now);
}

/* ---------- IndexedDB-аппликаторы (только локальная запись) ---------- */

const IDB_DB = Object.freeze({
  planner: { name: "hub_planner_db", version: 1, stores: { tasks: "id" } },
  notes: { name: "hub_notes_db", version: 1, stores: { notes: "id", meta: "id" } },
  habits: { name: "hub_habits_db", version: 1, stores: { habits: "id", logs: "id" } },
  expenses: { name: "hub_expenses_db", version: 3, stores: { expenses: "id", fx: "id", queue: "id", meta: "id", subscriptions: "id" } },
  ear: { name: "ear_pwa_db", version: 1, stores: { settings: "key", progress: "key", bookmarks: "key", srs_cards: "key" } }
});

function openLocalDb(spec) {
  return new Promise(resolve => {
    const factory = globalThis.indexedDB;
    if (!factory) { resolve(null); return; }
    let request;
    try { request = factory.open(spec.name, spec.version); } catch { resolve(null); return; }
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const [store, keyPath] of Object.entries(spec.stores)) {
        if (!db.objectStoreNames.contains(store)) db.createObjectStore(store, { keyPath });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}

function idbAll(db, store) {
  return new Promise(resolve => {
    try {
      const request = db.transaction(store, "readonly").objectStore(store).getAll();
      request.onsuccess = () => resolve(Array.isArray(request.result) ? request.result : []);
      request.onerror = () => resolve([]);
    } catch { resolve([]); }
  });
}

function idbApply(db, store, puts, removes = []) {
  return new Promise(resolve => {
    try {
      const tx = db.transaction(store, "readwrite");
      const target = tx.objectStore(store);
      for (const item of list(puts)) if (item && (item.id || item.key)) target.put(item);
      for (const id of list(removes)) target.delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = tx.onabort = () => resolve(false);
    } catch { resolve(false); }
  });
}

function keyOfRecord(section, item) {
  if (section === "srs_summary") return String(item?.key || item?.card_key || item?.id || "");
  if (section === "reading_state") return String(item?.key || item?.book_id || item?.bookId || item?.id || "");
  return String(item?.id || item?.key || "");
}

async function applyEarData(remote, section, now) {
  const spec = IDB_DB.ear;
  const db = await openLocalDb(spec);
  if (!db) return { ok: false, skipped: true };
  const hasStore = store => {
    try { return typeof db.objectStoreNames?.contains !== "function" || db.objectStoreNames.contains(store); }
    catch { return false; }
  };
  try {
    if (section === "srs_summary") {
      if (!hasStore("srs_cards")) return { ok: false, skipped: false };
      const local = await idbAll(db, "srs_cards");
      const cards = mergeById(local, remote.cards, { section, now }).filter(card => !card.deleted);
      const remove = local.filter(card => !cards.some(next => keyOfRecord(section, next) === keyOfRecord(section, card))).map(card => keyOfRecord(section, card));
      return { ok: await idbApply(db, "srs_cards", cards, remove), skipped: false };
    }
    if (section === "reading_state") {
      if (!hasStore("progress") || !hasStore("bookmarks")) return { ok: false, skipped: false };
      const localProgress = await idbAll(db, "progress");
      const localMarks = await idbAll(db, "bookmarks");
      const books = mergeById(localProgress, remote.books, { section, now });
      const marks = mergeById(localMarks, remote.bookmarks, { section, now });
      let ok = await idbApply(db, "progress", books.filter(item => !item.deleted), localProgress.filter(item => !books.some(next => keyOfRecord(section, next) === keyOfRecord(section, item))).map(item => keyOfRecord(section, item)));
      const marksOk = await idbApply(db, "bookmarks", marks.filter(item => !item.deleted), localMarks.filter(item => !marks.some(next => keyOfRecord(section, next) === keyOfRecord(section, item))).map(item => keyOfRecord(section, item)));
      ok = ok && marksOk;
      if (plain(remote.settings)) {
        const rows = await idbAll(db, "settings");
        const current = rows.find(row => row?.key === "app");
        const write = !current
          ? await idbApply(db, "settings", [{ key: "app", value: remote.settings }])
          : await idbApply(db, "settings", [{ ...current, value: mergeValue(current.value, remote.settings, timeOf(current), timeOf(remote)) }]);
        ok = ok && write;
      }
      return { ok, skipped: false };
    }
    return { ok: false, skipped: false };
  } finally { try { db.close(); } catch { /* уже закрыта */ } }
}

/* Записывает результат слияния в локальные хранилища. Не отправляет ничего в сеть.
   v5.13 (I-18): возвращает { applied, failed, degraded } по секциям и умеет
   прерваться, если активный uid сменился во время записи. */
export async function applyPulledSections(pulled = {}, { now = Date.now(), storage = null, isActive = null } = {}) {
  const store = storage || safeStorage(globalThis);
  const applied = [];
  const failed = [];
  const degraded = [];
  const stopped = () => typeof isActive === "function" && !isActive();
  for (const [section, remote] of Object.entries(pulled)) {
    if (remote == null) continue;
    if (stopped()) return { applied, failed, degraded, aborted: true };
    const local = await collectLocalSection(section, { storage: store });
    const merged = mergeSyncPayload(section, local || {}, remote, now);
    let ok = true;
    let soft = false;
    const mark = value => { if (!value) ok = false; };
    try {
      if (section === "planner") {
        const tasks = list(merged.tasks);
        const tombstones = list(merged.tombstones);
        /* v5.84: надгробные id физически вычищаются из IndexedDB, а зеркало
           перезаписывается ТОЛЬКО живыми задачами — даже пустым массивом,
           чтобы призрак «Покупки 18:30» исчез сразу. */
        const deadIds = new Set(tombstones.map(tomb => String(tomb?.id ?? "")).filter(Boolean));
        const liveIds = new Set(tasks.map(task => String(task?.id ?? "")));
        const db = await openLocalDb(IDB_DB.planner);
        if (db) {
          const rows = await idbAll(db, "tasks");
          const removes = rows
            .filter(row => !liveIds.has(String(row?.id ?? "")) || deadIds.has(String(row?.id ?? "")))
            .map(row => row.id);
          mark(await idbApply(db, "tasks", tasks, removes));
          db.close();
        } else soft = true;
        mark(writeLS(store, TASK_TOMBSTONES_LS, tombstones));
        mark(writeLS(store, "hub_planner_mirror_v1", tasks));
      } else if (section === "notes") {
        const live = list(merged.notes).filter(note => note && note.folder !== "secret");
        const db = await openLocalDb(IDB_DB.notes);
        if (db) {
          let hasStore = true;
          try { hasStore = typeof db.objectStoreNames?.contains !== "function" || db.objectStoreNames.contains("notes"); }
          catch { hasStore = false; }
          if (!hasStore) ok = false;
          else {
            const rows = await idbAll(db, "notes");
            mark(await idbApply(db, "notes", live, rows.filter(row => !live.some(note => note.id === row.id)).map(row => row.id)));
          }
          db.close();
        } else if (live.length) soft = true;
        mark(writeLS(store, NOTES_TOMBSTONES_LS, list(merged.tombstones)));
      } else if (section === "roadmap") {
        mark(writeLS(store, "hub_roadmap_v1", merged));
      } else if (section === "learning_progress") {
        mark(applyLearningProgress(merged, { storage: store }));
      } else if (section === "habits") {
        const habits = list(merged.habits);
        const tombstones = list(merged.tombstones);
        /* v5.84: надгробная привычка удаляется из IndexedDB немедленно —
           старый дубль «Пропылесосить» больше не живёт рядом с настоящей. */
        const liveIds = new Set(habits.map(habit => String(habit?.id ?? "")));
        const deadIds = tombstones
          .map(tomb => String(tomb?.id ?? ""))
          .filter(id => id && !liveIds.has(id));
        const db = await openLocalDb(IDB_DB.habits);
        if (db) {
          const habitsOk = await idbApply(db, "habits", habits, deadIds);
          const logsOk = await idbApply(db, "logs", list(merged.logs), []);
          mark(habitsOk && logsOk);
          db.close();
        } else soft = true;
        mark(writeLS(store, HABIT_TOMBSTONES_LS, tombstones));
      } else if (section === "expenses_subs") {
        const subs = list(merged.subscriptions);
        const db = await openLocalDb(IDB_DB.expenses);
        if (db) {
          const rows = await idbAll(db, "subscriptions");
          mark(await idbApply(db, "subscriptions", subs, rows.filter(row => !subs.some(sub => sub.id === row.id)).map(row => row.id)));
          db.close();
        } else soft = true;
        mark(writeLS(store, SUBS_TOMBSTONES_LS, list(merged.tombstones)));
      } else if (section === "reading_state" || section === "srs_summary") {
        const ear = await applyEarData(merged, section, now);
        if (ear.skipped) soft = true; else mark(ear.ok);
        if (section === "srs_summary" && plain(merged.options)) {
          const db = await openLocalDb(IDB_DB.ear);
          if (db) {
            const rows = await idbAll(db, "settings");
            const current = rows.find(row => String(row?.key || "") === "srs");
            const value = { ...(plain(current?.value) ? current.value : {}), ...merged.options };
            mark(await idbApply(db, "settings", [{ key: "srs", value }]));
            db.close();
          } else soft = true;
        }
        if (section === "reading_state" && plain(merged.ru)) {
          mark(writeLS(store, "hub_ru_reader_prefs_v1", plain(merged.ru.prefs) ? merged.ru.prefs : {}));
          mark(writeLS(store, "hub_ru_shelf_v1", normalizeShelf(merged.ru.shelf)));
          mark(writeLS(store, "hub_ru_progress_v1", plain(merged.ru.progress) ? merged.ru.progress : {}));
          mark(writeLS(store, "hub_ru_bookmarks_v1", list(merged.ru.bookmarks)));
          mark(writeLS(store, "hub_ru_quotes_v1", list(merged.ru.quotes)));
        }
        if (section === "reading_state" && !ear.ok && !ear.skipped) {
          const needsEar = list(merged.books).length > 0 || list(merged.bookmarks).length > 0;
          if (needsEar) ok = false;
        }
      } else if (section === "pronunciation") {
        if (plain(merged.progress)) mark(writeLS(store, "hub_pronunciation_progress_v1", merged.progress));
        if (typeof merged.accent === "string" && merged.accent) {
          const prefs = readLS(store, "hub_pronunciation_prefs_v1", {});
          mark(writeLS(store, "hub_pronunciation_prefs_v1", { ...(plain(prefs) ? prefs : {}), accent: merged.accent }));
        }
      } else if (section === "news") {
        /* v5.49 (addendum): облачные карточки добавляются к локальным, а не
           заменяют их: локальный дайджест живёт до 400 карточек и не худеет. */
        const localCards = list(readLS(store, NEWS_DIGEST_LS, []));
        const cards = mergeNewsCards(localCards, list(merged.cards), NEWS_LOCAL_MAX_CARDS);
        if (cards.length || localCards.length) mark(writeLS(store, NEWS_DIGEST_LS, cards));
        if (plain(merged.prefs)) {
          const localPrefs = readLS(store, NEWS_PREFS_LS, null);
          mark(writeLS(store, NEWS_PREFS_LS, mergeNewsPrefs(localPrefs, merged.prefs) || merged.prefs));
        }
      } else if (section === "vocab_triage") {
        /* v5.50: объединённый результат уже содержит только валидные леммы. */
        const known = vocabKnownOf(merged);
        const queue = vocabQueueOf(merged);
        mark(writeLS(store, VOCAB_KNOWN_LS, { lemmas: known.lemmas, calibratedCount: known.calibratedCount, updatedAt: known.updatedAt || now }));
        mark(writeLS(store, VOCAB_QUEUE_LS, { items: mergeVocabQueueItems(queue.items, [], known.lemmas), updatedAt: now }));
        /* v5.84: объединённые две базы сохраняются локально без воскрешения удалённых. */
        if (plain(merged.twoDb)) mark(writeLS(store, VOCAB_TWO_DB_LS, merged.twoDb));
      } else if (section === "hub_prefs") {
        for (const [field,key] of [["typography","hub_typography_v1"],["newsPrefs","hub_news_prefs_v1"],["plannerPrefs","hub_planner_prefs_v1"],["notesPrefs","hub_notes_prefs_v1"]]) {
          if (merged[field] !== undefined) { mark(writeLS(store,key,merged[field])); if(field === "typography") applyTypography(merged[field]); }
        }
        if (merged.moduleThemes !== undefined) mark(writeLS(store, "hub_module_themes_v1", merged.moduleThemes));
        if (merged.moduleModes !== undefined) mark(writeLS(store, "hub_module_modes_v1", merged.moduleModes));
        if (merged.dailyQuotePref !== undefined) mark(writeLS(store, "hub_daily_quote_pref", merged.dailyQuotePref));
        if (merged.inspiration !== undefined) mark(writeLS(store, "hub_inspiration_board_v1", merged.inspiration));
        if (merged.weatherCity !== undefined) mark(writeLS(store, "hub_weather_city_v1", merged.weatherCity));
        for (const [field, target] of [["focusLog", "hub_focus_log_v1"], ["focusAutoplay", "hub_focus_autoplay_v1"], ["ambientFavs", "hub_ambient_favs_v1"], ["gentleEnglish", "hub_gentle_english_v1"]]) {
          if (merged[field] !== undefined) mark(writeLS(store, target, merged[field]));
        }
        if (plain(merged.ambience)) {
          for (const [key, target] of [["presets", "hub_ambience_presets_v1"], ["mix", "hub_ambience_mix_v1"], ["volume", "hub_ambience_volume_v1"], ["duck", "hub_ambience_duck_v1"], ["layerGain", "hub_ambience_layer_gain_v1"], ["customMixes", "hub_ambient_custom_mixes_v1"], ["studioMix", "hub_ambient_studio_mix_v1"]]) {
            if (merged.ambience[key] !== undefined) mark(writeLS(store, target, merged.ambience[key]));
          }
        }
        if (merged.habitsDateMode !== undefined) mark(writeLS(store, "hub_habits_datemode_v1", merged.habitsDateMode));
        if (plain(merged.quietMode)) {
          /* writeLS кодирует в JSON: число 1/0 ложится в ключ ровно как «1»/«0». */
          mark(writeLS(store, "hub_quiet_mode_v1", merged.quietMode.on ? 1 : 0));
          mark(writeLS(store, "hub_quiet_mode_at_v1", Number(merged.quietMode.updatedAt) || 0));
        }
        if (plain(merged.englishReminders)) mark(writeLS(store, "hub_english_reminders_v1", merged.englishReminders));
      } else if (section === "math") {
        const progress = plain(merged.progress) ? merged.progress : {};
        let wrote = true;
        for (const [key, value] of Object.entries(progress)) {
          if (!key.startsWith("perelman.") || typeof value !== "string") continue;
          try { store?.setItem?.(key, value); } catch { wrote = false; }
        }
        mark(wrote);
      } else if (section === "clayden") {
        mark(applyClaydenSection(store, merged, now));
      } else if (section === "loyalty_cards") {
        /* v5.94 (2): облачные карты ложатся в тот же локальный ключ, что и Сейф. */
        mark(applyLoyaltyCardsPayload(store, merged, now));
      }
    } catch { ok = false; }
    if (soft) degraded.push(section);
    if (ok) applied.push(section); else failed.push(section);
  }
  return { applied, failed, degraded, aborted: false };
}

/* Собирает локальную секцию только для непустых данных: пустые массивы/объекты
   никогда не становятся автоматической отправкой поверх непустого облака. */
export async function collectLocalSection(section, { storage = null } = {}) {
  const store = storage || safeStorage(globalThis);
  const notEmpty = value => {
    if (value == null) return null;
    if (Array.isArray(value)) return value.length ? value : null;
    if (plain(value)) return Object.keys(value).length ? value : null;
    return value;
  };
  if (section === "clayden") return collectClaydenSection(store);
  if (section === "loyalty_cards") return collectLoyaltyCardsPayload(store);
  if (section === "learning_progress") return collectLearningProgress({ storage: store });
  if (section === "planner") {
    const spec = IDB_DB.planner, db = await openLocalDb(spec);
    let rows = [];
    if (db) { rows = await idbAll(db, "tasks"); db.close(); }
    if (!rows.length) rows = readLS(store, "hub_planner_mirror_v1", []);
    /* v5.84: в облако уходят только живые задачи + сами надгробия, иначе
       удалённые «Покупки» воскресают на каждом устройстве. */
    const tombstones = readTaskTombstones(store);
    const tasks = filterTombstoned(list(rows).filter(Boolean), tombstones);
    if (!tasks.length && !tombstones.length) return null;
    return { tasks, tombstones };
  }
  if (section === "notes") {
    const spec = IDB_DB.notes, db = await openLocalDb(spec);
    let rows = [];
    if (db) { rows = await idbAll(db, "notes"); db.close(); }
    const notes = list(rows).filter(note => note && !note.deleted && note.folder !== "secret");
    const tombstones = readLS(store, NOTES_TOMBSTONES_LS, []);
    if (!notes.length && !list(tombstones).length) return null;
    return { notes, folders: [], tombstones: list(tombstones) };
  }
  if (section === "roadmap") {
    const data = readLS(store, "hub_roadmap_v1", null);
    return data && list(data.days).length ? data : null;
  }
  if (section === "habits") {
    const spec = IDB_DB.habits, db = await openLocalDb(spec);
    if (!db) {
      const orphanTombstones = readHabitTombstones(store);
      return orphanTombstones.length ? { habits: [], logs: [], tombstones: orphanTombstones } : null;
    }
    const rawHabits = await idbAll(db, "habits");
    const logs = await idbAll(db, "logs");
    db.close();
    /* v5.84: сначала убираем надгробные привычки, затем схлопываем дубли
       («Пропылесосить»): id проигравшей сразу становится надгробием, чтобы
       чистка случилась и в облаке. */
    const tombstones = readHabitTombstones(store);
    const alive = filterTombstoned(list(rawHabits).filter(Boolean), tombstones);
    const deduped = dedupeHabitsWithLosers(alive, { logCounts: habitLogCountsOf(logs) });
    for (const id of deduped.removedIds) recordHabitTombstone(id, store);
    const mergedTombstones = deduped.removedIds.length ? readHabitTombstones(store) : tombstones;
    const habits = deduped.kept;
    if (!habits.length && !list(logs).length && !mergedTombstones.length) return null;
    return { habits, logs, tombstones: mergedTombstones };
  }
  if (section === "expenses_subs") {
    const spec = IDB_DB.expenses, db = await openLocalDb(spec);
    if (!db) return null;
    const subs = await idbAll(db, "subscriptions");
    const records = (await idbAll(db, "expenses")).length + (await idbAll(db, "fx")).length;
    db.close();
    const tombstones = readLS(store, SUBS_TOMBSTONES_LS, []);
    const prefs = readLS(store, EXPENSES_PREFS_SYNC_LS, null);
    const wsLink = normalizeExpensesLink(prefs ? { ...prefs, txCount: records } : null);
    if (!subs.length && !list(tombstones).length && !wsLink) return null;
    return { subscriptions: subs, tombstones: list(tombstones), ...(wsLink ? { wsLink } : {}) };
  }
  if (section === "reading_state") {
    const spec = IDB_DB.ear, db = await openLocalDb(spec);
    let books = [], bookmarks = [], settings = null;
    if (db) {
      books = await idbAll(db, "progress");
      bookmarks = await idbAll(db, "bookmarks");
      const settingRows = await idbAll(db, "settings");
      settings = settingRows.find(row => row?.key === "app")?.value || null;
      db.close();
    }
    const prefsRaw = readLS(store, "hub_ru_reader_prefs_v1", {});
    const shelf = normalizeShelf(readLS(store, "hub_ru_shelf_v1", null));
    const progressRaw = readLS(store, "hub_ru_progress_v1", {});
    const bookmarksRu = readLS(store, "hub_ru_bookmarks_v1", []);
    const quotesRu = readLS(store, "hub_ru_quotes_v1", []);
    const ru = {
      prefs: plain(prefsRaw) ? prefsRaw : {},
      shelf,
      progress: plain(progressRaw) ? progressRaw : {},
      bookmarks: list(bookmarksRu),
      quotes: list(quotesRu)
    };
    const hasRu = shelf.books.length > 0
      || Object.keys(ru.prefs).length > 0
      || Object.keys(ru.progress).length > 0
      || ru.bookmarks.length > 0
      || ru.quotes.length > 0;
    if (!books.length && !bookmarks.length && !hasRu) return null;
    return { books, bookmarks, settings, ru };
  }
  if (section === "srs_summary") {
    const spec = IDB_DB.ear, db = await openLocalDb(spec);
    if (!db) return null;
    const cards = stripInlineImages(await idbAll(db, "srs_cards"));
    const settings = await idbAll(db, "settings");
    db.close();
    const row = settings.find(item => String(item?.key || "") === "srs");
    const options = normalizeSrsOptionsForSync(row?.value);
    if (!cards.length && !options) return null;
    return { cards, ...(options ? { options } : {}) };
  }
  if (section === "pronunciation") {
    const progress = readLS(store, "hub_pronunciation_progress_v1", null);
    const prefs = readLS(store, "hub_pronunciation_prefs_v1", null);
    return progress || prefs ? { progress: progress || {}, accent: prefs?.accent || "" } : null;
  }
  if (section === "news") {
    /* Точные ключи модуля Новостей: hub_news_digest_v1 и hub_news_prefs_v1. */
    const cards = list(readLS(store, NEWS_DIGEST_LS, [])).filter(plain);
    const prefs = readLS(store, NEWS_PREFS_LS, null);
    if (!cards.length && !plain(prefs)) return null;
    const newest = cards.reduce((max, item) => Math.max(max, timeOf(item)), 0);
    const payload = { cards };
    if (plain(prefs)) payload.prefs = prefs;
    payload.updatedAt = Math.max(newest, Number(prefs?.updatedAt) || 0) || Date.now();
    return payload;
  }
  if (section === "vocab_triage") {
    /* v5.50: только леммы и очередь — сам текст пользователя в облако не уходит. */
    const known = vocabKnownOf({ known: readLS(store, VOCAB_KNOWN_LS, null) });
    const queue = vocabQueueOf({ queue: readLS(store, VOCAB_QUEUE_LS, null) });
    const twoDb = readLS(store, VOCAB_TWO_DB_LS, null);
    if (!known.lemmas.length && !queue.items.length && !plain(twoDb)) return null;
    const payload = {
      known: { lemmas: known.lemmas, calibratedCount: known.calibratedCount, updatedAt: known.updatedAt || Date.now() },
      queue: { items: mergeVocabQueueItems(queue.items, [], known.lemmas) },
      updatedAt: Math.max(known.updatedAt, queue.updatedAt) || Date.now()
    };
    /* v5.84: две базы слов — частотная очередь, редкие и «Знаю» — едут вместе. */
    if (plain(twoDb)) payload.twoDb = twoDb;
    return payload;
  }
  if (section === "hub_prefs") {
    const payload = {
      typography: readLS(store, "hub_typography_v1", null),
      newsPrefs: readLS(store, "hub_news_prefs_v1", null),
      plannerPrefs: readLS(store, "hub_planner_prefs_v1", null),
      notesPrefs: readLS(store, "hub_notes_prefs_v1", null),
      moduleThemes: readLS(store, "hub_module_themes_v1", null),
      moduleModes: readLS(store, "hub_module_modes_v1", null),
      dailyQuotePref: readLS(store, "hub_daily_quote_pref", null),
      inspiration: readLS(store, "hub_inspiration_board_v1", null),
      weatherCity: readLS(store, "hub_weather_city_v1", null),
      focusLog: readLS(store, "hub_focus_log_v1", null),
      focusAutoplay: readLS(store, "hub_focus_autoplay_v1", null),
      ambientFavs: readLS(store, "hub_ambient_favs_v1", null),
      gentleEnglish: readLS(store, "hub_gentle_english_v1", null),
      ambience: {
        presets: readLS(store, "hub_ambience_presets_v1", null),
        mix: readLS(store, "hub_ambience_mix_v1", null),
        volume: readLS(store, "hub_ambience_volume_v1", null),
        duck: readLS(store, "hub_ambience_duck_v1", null),
        layerGain: readLS(store, "hub_ambience_layer_gain_v1", null),
        customMixes: readLS(store, "hub_ambient_custom_mixes_v1", null),
        studioMix: readLS(store, "hub_ambient_studio_mix_v1", null)
      },
      habitsDateMode: readLS(store, "hub_habits_datemode_v1", null),
      quietMode: readQuietPref(store),
      englishReminders: readLS(store, "hub_english_reminders_v1", null),
      expensesLink: normalizeExpensesLink(readLS(store, EXPENSES_PREFS_SYNC_LS, null))
    };
    const clean = {};
    for (const [key, value] of Object.entries(payload)) {
      if (key === "ambience") {
        const ambience = notEmpty(Object.fromEntries(Object.entries(value).filter(([, item]) => item != null)));
        if (ambience) clean[key] = ambience;
      } else if (value != null) clean[key] = value;
    }
    return Object.keys(clean).length ? clean : null;
  }
  if (section === "math") {
    const progress = {};
    try {
      for (let i = 0; i < Number(store?.length || 0); i += 1) {
        const key = store.key(i);
        if (!key || !key.startsWith("perelman.")) continue;
        const value = store.getItem(key);
        if (typeof value === "string") progress[key] = value;
      }
    } catch { /* хранилище недоступно */ }
    return Object.keys(progress).length ? { progress } : null;
  }
  return null;
}

/* v5.85 (P0-4): кэши модулей и производные копии данных аккаунта. */
const ACCOUNT_CACHE_RE = /^hub_[a-z0-9_]+_cache_/i;
const ACCOUNT_DERIVED_KEYS = Object.freeze([
  "hub_translator_history_v1", "ear_quick_ru_v1", "ear_exp_join_snapshot_v1", "hub_due_bills_hint_v1", "hub_expenses_prefill_v1"
]);
/* deleteDatabase ждёт закрытия всех соединений, поэтому сначала очищаем
   хранилища: записи пропадают сразу, даже если модуль держит базу открытой. */
function emptyDatabase(name) {
  return new Promise(resolve => {
    let timer = null;
    const done = () => { if (timer) clearTimeout(timer); resolve(true); };
    try {
      if (typeof indexedDB.open !== "function") { done(); return; }
      timer = setTimeout(done, 1500);
      const request = indexedDB.open(name);
      /* Базы не было — не создаём пустую. */
      request.onupgradeneeded = () => { try { request.transaction.abort(); } catch { /* уже отменено */ } };
      request.onerror = request.onblocked = done;
      request.onsuccess = () => {
        const db = request.result;
        try {
          const stores = [...db.objectStoreNames];
          if (!stores.length) { db.close(); done(); return; }
          const tx = db.transaction(stores, "readwrite");
          for (const store of stores) tx.objectStore(store).clear();
          tx.oncomplete = tx.onerror = tx.onabort = () => { db.close(); done(); };
        } catch { db.close(); done(); }
      };
    } catch { done(); }
  });
}

/* Сброс только синхронизируемых локальных данных. Сейф, секретные заметки,
   фото карт, AI-ключи, книги и аудио не входят в этот список по умолчанию. */
export async function clearSyncedLocalData({ includePrivate = false, storage = null } = {}) {
  const store = storage || safeStorage(globalThis);
  for (const key of SAFE_LOCAL_KEYS) {
    if (key.endsWith("_db")) continue;
    try { store?.removeItem?.(key); } catch { /* приватный режим */ }
  }
  try { store?.removeItem?.("hub_cloud_queue_v1"); } catch { /* очередь уже пуста */ }
  for (const key of ACCOUNT_DERIVED_KEYS) { try { store?.removeItem?.(key); } catch { /* защищено */ } }
  if (includePrivate) for (const key of PRIVATE_LOCAL_KEYS) { try { store?.removeItem?.(key); } catch { /* защищено */ } }
  /* v5.49: локальное состояние E2E обнуляется вместе с приватными ключами —
     новый аккаунт не должен унаследовать ни флаг «ждёт сети», ни отметку
     последней синхронизации чужого сейфа. Сами запечатанные конверты в облаке
     не трогаем: они принадлежат аккаунту, а не устройству. */
  if (includePrivate) {
    for (const key of ["hub_e2e_dirty_notes", "hub_e2e_dirty_vault", "hub_e2e_last_notes", "hub_e2e_last_vault"]) {
      try { store?.removeItem?.(key); } catch { /* защищено */ }
    }
  }
  /* v5.41: ключи прогресса Перселя/математики живут вне белого списка — снимаем по префиксу. */
  try {
    const doomed = [];
    for (let i = 0; i < Number(store?.length || 0); i += 1) {
      const key = String(store?.key?.(i) || "");
      if (key.startsWith("perelman.") || key.startsWith("clayden.") || ACCOUNT_CACHE_RE.test(key)) doomed.push(key);
    }
    for (const key of doomed) store?.removeItem?.(key);
  } catch { /* хранилище недоступно */ }
  const databases = ["hub_planner_db", "hub_notes_db", "hub_habits_db", "hub_expenses_db", "ear_pwa_db"];
  /* v5.41: приватные базы — только вместе с приватными ключами. */
  if (includePrivate) databases.push("hub_vault_db", "hub_cards_db", "ear_ai_cache_db", "hub_ru_reader_db", "hub_pron_audio_v1");
  if (typeof indexedDB !== "undefined" && typeof indexedDB.deleteDatabase === "function") {
    for (const name of databases) {
      await emptyDatabase(name);
      await new Promise(resolve => {
        try {
          const request = indexedDB.deleteDatabase(name);
          request.onsuccess = request.onerror = request.onblocked = () => resolve(true);
        } catch { resolve(false); }
      });
    }
  }
  return { cleared: true, includePrivate: Boolean(includePrivate) };
}

/* 30-дневное напоминание: только когда в Сейфе/секретных заметках есть данные,
   а успешного бэкапа давно не было. */
export function backupNudgeDue({ vaultHasData = false, secretHasData = false, lastBackupAt = 0, now = Date.now() } = {}) {
  if (!vaultHasData && !secretHasData) return false;
  const last = Number(lastBackupAt) || 0;
  return !last || now - last >= 30 * 86400000;
}
