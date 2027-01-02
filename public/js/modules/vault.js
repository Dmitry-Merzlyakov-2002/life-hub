






/* v4.3 MONOLITH: модуль «🔐 Сейф и Карты».
   Две независимые зоны:
   - «Сейф документов» под Паролем №2 (AES-256-GCM, PBKDF2 600 000 итераций для новых контейнеров; старые открываются по header.iterations);
   - «Скидочные карты» — без пароля, но с локальным штрихкодом (EAN-13 / Code 128).
   Открытыми документы и карты не уходят в Firebase и не отправляются в ИИ. Документы
   могут покидать устройство только запечатанным E2E-контейнером под Паролем №2, а карты
   остаются локальными. В бэкап на флешку документы попадают строго зашифрованным контейнером.
   v4.6: фото и PDF документов шифруются по одному (AES-256-GCM, случайный IV) и лежат в IndexedDB
   hub_vault_db/encrypted_files; ключ файла хранится ТОЛЬКО внутри зашифрованного контейнера.
   Фото скидочных карт — локально в hub_cards_db, без пароля и без сети.
   Чистое ядро (encodeEan13Bits, encodeCode128Bits, daysUntilExpiry, normalizeCard)
   не трогает DOM; разметка строится через createElement / createElementNS. */

import { createUiIcon } from "../ui_icons.js";
/* v5.95 (1): журнал диагностики нужен, чтобы «карта сохранилась без миниатюры»
   было видно в техлоге, а не только в ощущениях. */
import { recordDiagEvent } from "../storage.js";
import { recognizeLoyaltyCardFromImage } from "../ai_tutor.js";

import { sealWithPassword, openSealed, sealE2eEnvelope, openE2eEnvelope, mergeE2eRecords, E2E_DOC_IDS } from "../crypto_local.js";
import { registerBackupProvider } from "../backup_registry.js";
import {
  storeEncryptedFile, loadDecryptedFile, deleteEncryptedFile, normalizeFileMeta,
  putCardImage, getCardImage, deleteCardImage, compressImageFile, VAULT_FILE_MAX_BYTES,
  readEncryptedBlobRecord, writeEncryptedBlobRecord, hasEncryptedBlobRecord, prepareCloudImage
} from "../vault_files.js";

export const VAULT_LS = "hub_vault_docs_v1";
/* v5.10 (ECO-04): только сроки, без названий, номеров, заметок и id файлов. */
export const VAULT_EXPIRY_LS = "hub_vault_expiry_hints_v1";
export const VAULT_EXPIRY_WARN_DAYS = 30;
export const VAULT_REMIND_PRESETS = Object.freeze([7, 14, 30, 60, 90, 180]);

const EXPIRY_ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const RU_MONTHS_SHORT = Object.freeze(["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"]);

function padDatePart(value) {
  return String(value).padStart(2, "0");
}

function isoFromLocalDate(date) {
  return `${date.getFullYear()}-${padDatePart(date.getMonth() + 1)}-${padDatePart(date.getDate())}`;
}

function localTodayISO(date = new Date()) {
  return isoFromLocalDate(date);
}

function isIsoDate(value) {
  const text = String(value || "");
  if (!EXPIRY_ISO_RE.test(text)) return false;
  const [year, month, day] = text.split("-").map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

/* Локальная календарная арифметика без UTC-сдвига. */
function shiftIsoDate(iso, deltaDays) {
  if (!isIsoDate(iso)) return "";
  const [year, month, day] = String(iso).split("-").map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + Number(deltaDays || 0));
  return isoFromLocalDate(date);
}

function formatVaultShortDate(iso, withYear = true) {
  if (!isIsoDate(iso)) return "";
  const [year, month, day] = String(iso).split("-").map(Number);
  const label = `${day} ${RU_MONTHS_SHORT[month - 1] || ""}`.trim();
  return withYear ? `${label} ${year}` : label;
}

function normalizeRemindDays(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return VAULT_EXPIRY_WARN_DAYS;
  return Math.min(365, Math.max(1, Math.round(number)));
}

/* v5.36: срок напоминания конкретного документа. Старые документы без полей
   остаются на прежних 30 днях — контейнер и схема не ломаются. */
export function computeDocRemindDate(doc) {
  if (!doc || doc.remindMode === "off") return "";
  if (doc.remindMode === "date" && isIsoDate(doc.remindDate)) return String(doc.remindDate);
  if (!isIsoDate(doc.expires)) return "";
  const days = normalizeRemindDays(doc.remindDays ?? VAULT_EXPIRY_WARN_DAYS);
  return shiftIsoDate(String(doc.expires), -days);
}

/* v5.10 (ECO-04): только сроки, без названий, номеров, заметок и id файлов.
   v5.36: документы со своим графиком добавляют только дату напоминания. */
export function buildVaultExpiryHints(docs) {
  const items = new Map();
  for (const doc of Array.isArray(docs) ? docs : []) {
    if (!doc || doc.remindMode === "off") continue;
    let expires = isIsoDate(doc.expires) ? String(doc.expires) : "";
    const legacyDefault = (!doc.remindMode || doc.remindMode === "days")
      && (!doc.remindDays || Number(doc.remindDays) === VAULT_EXPIRY_WARN_DAYS);
    if (!expires && doc.remindMode === "date") {
      const custom = computeDocRemindDate(doc);
      if (isIsoDate(custom)) expires = custom;
    }
    if (!isIsoDate(expires)) continue;
    if (legacyDefault) {
      /* v5.42 (AUDIT-W2): одинаковые сроки считаем, а не теряем. */
      const key = `${expires}|`;
      const prev = items.get(key);
      if (prev) prev.count = (Number(prev.count) || 1) + 1;
      else items.set(key, { expires, count: 1 });
      continue;
    }
    const remindAt = computeDocRemindDate(doc);
    const hint = isIsoDate(remindAt) ? { expires, remindAt: String(remindAt) } : { expires };
    const key = `${expires}|${hint.remindAt || ""}`;
    const prev = items.get(key);
    if (prev) prev.count = (Number(prev.count) || 1) + 1;
    else items.set(key, { ...hint, count: 1 });
  }
  return [...items.values()]
    .sort((left, right) => left.expires.localeCompare(right.expires)
      || String(left.remindAt || "").localeCompare(String(right.remindAt || "")))
    .slice(0, 120);
}

export function writeVaultExpiryHints(docs) {
  try { localStorage.setItem(VAULT_EXPIRY_LS, JSON.stringify(buildVaultExpiryHints(docs))); return true; }
  catch { return false; }
}

export function readVaultExpiryHints() {
  try {
    const raw = JSON.parse(localStorage.getItem(VAULT_EXPIRY_LS) || "[]");
    const list = Array.isArray(raw) ? raw : [];
    return list.map(item => {
      const expires = String(item?.expires || "");
      if (!isIsoDate(expires)) return null;
      const remindAt = String(item?.remindAt || "");
      return isIsoDate(remindAt) ? { expires, remindAt } : { expires };
    }).filter(Boolean);
  } catch { return []; }
}

/* ---------- v5.62: радар сроков 90/30/7 ---------- */
export const HUB_EXPIRY_RADAR_LS = "hub_vault_expiry_radar_v1";

/* Только безопасные метаданные: id, вид, короткая подпись и дата. */
export function buildExpiryRadarItems(docs, cards) {
  const items = [];
  const push = (kind, raw) => {
    if (!raw || typeof raw !== "object") return;
    const expiresAt = isIsoDate(raw.expires) ? String(raw.expires) : "";
    if (!expiresAt) return;
    const label = String(raw.title || raw.label || "").replace(/\s+/g, " ").trim().slice(0, 80);
    const id = String(raw.id || "").slice(0, 80);
    if (!label || !id) return;
    items.push({ id, kind, label, expiresAt });
  };
  for (const doc of Array.isArray(docs) ? docs : []) push("doc", doc);
  for (const card of Array.isArray(cards) ? cards : []) push("card", card);
  return items;
}

export function writeExpiryRadarHints(docs, cards) {
  const items = buildExpiryRadarItems(docs, cards).slice(0, 120);
  try { localStorage.setItem(HUB_EXPIRY_RADAR_LS, JSON.stringify(items)); return true; }
  catch { return false; }
}

export function readExpiryRadarHints() {
  try {
    const parsed = JSON.parse(localStorage.getItem(HUB_EXPIRY_RADAR_LS) || "[]");
    const list = Array.isArray(parsed) ? parsed : [];
    return list.map(item => {
      const expiresAt = String(item?.expiresAt || item?.expires || "");
      if (!isIsoDate(expiresAt)) return null;
      const label = String(item?.label || item?.title || "").trim().slice(0, 80);
      if (!label) return null;
      return { id: String(item?.id || ""), kind: String(item?.kind || "doc"), label, expiresAt };
    }).filter(Boolean);
  } catch { return []; }
}

/* Чистая функция: раскладывает сроки по корзинам, ближайшие — первыми.
   Всё, что дальше 90 дней, в радар не попадает. */
export function classifyExpiryRadar(items, now = new Date()) {
  const buckets = { expired: [], urgent: [], soon: [], upcoming: [] };
  const date = now instanceof Date ? now : new Date(now);
  const today = Number.isNaN(date.getTime()) ? localTodayISO() : localTodayISO(date);
  for (const item of Array.isArray(items) ? items : []) {
    if (!item || typeof item !== "object") continue;
    const expiresAt = String(item.expiresAt || item.expires || "");
    if (!isIsoDate(expiresAt)) continue;
    const days = daysUntilExpiry(expiresAt, today);
    if (days === null || days > 90) continue;
    const entry = {
      id: String(item.id || ""),
      kind: String(item.kind || "doc"),
      label: String(item.label || item.title || "").trim().slice(0, 80),
      expiresAt,
      daysUntil: days
    };
    if (days < 0) buckets.expired.push(entry);
    else if (days <= 7) buckets.urgent.push(entry);
    else if (days <= 30) buckets.soon.push(entry);
    else buckets.upcoming.push(entry);
  }
  for (const key of Object.keys(buckets)) {
    buckets[key].sort((left, right) => left.daysUntil - right.daysUntil || left.label.localeCompare(right.label));
  }
  return buckets;
}

export function expiryRadarBadge(days) {
  const value = Number(days);
  if (!Number.isFinite(value)) return "";
  if (value < 0) return "просрочен";
  if (value <= 7) return "7 дн.";
  if (value <= 30) return "30 дн.";
  return "90 дн.";
}

export function expiryRadarFlat(buckets) {
  if (!buckets || typeof buckets !== "object") return [];
  return [...(buckets.expired || []), ...(buckets.urgent || []), ...(buckets.soon || []), ...(buckets.upcoming || [])];
}

/* v5.36: единая оценка сроков и для Сейфа, и для Планнера, и для Хаба. */
export function evaluateVaultExpiryHints(hints, todayISO, defaultDays = VAULT_EXPIRY_WARN_DAYS) {
  const limit = Number.isFinite(Number(defaultDays)) ? Number(defaultDays) : VAULT_EXPIRY_WARN_DAYS;
  const today = isIsoDate(todayISO) ? String(todayISO) : localTodayISO();
  const dueHints = [];
  let expiredCount = 0;
  let soonestDays = null;
  for (const hint of Array.isArray(hints) ? hints : []) {
    const expires = String(hint?.expires || "");
    if (!isIsoDate(expires)) continue;
    const remindAt = String(hint?.remindAt || "");
    const left = daysUntilExpiry(expires, today);
    /* v5.42 (AUDIT-W2): просроченный документ показываем всегда, даже если
       собственный график напоминания ещё не наступил. */
    const expired = left !== null && left < 0;
    let due = expired;
    if (!due) {
      if (isIsoDate(remindAt)) {
        due = today >= remindAt || today >= expires;
      } else {
        due = left !== null && left <= limit;
      }
    }
    if (!due) continue;
    dueHints.push(hint);
    const repeat = Math.max(1, Math.trunc(Number(hint?.count) || 1));
    if (expired) expiredCount += repeat;
    if (left !== null && (soonestDays === null || left < soonestDays)) soonestDays = left;
  }
  let dueCount = 0;
  for (const hint of dueHints) dueCount += Math.max(1, Math.trunc(Number(hint?.count) || 1));
  return { dueCount, expiredCount, soonestDays, dueHints };
}

/* Есть ли срок в ближайшие days дней или уже истёкший. */
export function hasVaultExpirySoon(hints, todayISO, days = VAULT_EXPIRY_WARN_DAYS) {
  return evaluateVaultExpiryHints(hints, todayISO, days).dueCount > 0;
}

/* v5.36: приватный .ics без названия, номера и заметок документа. */
export function buildDocReminderIcs(doc) {
  if (!doc || doc.remindMode === "off") return "";
  const computed = computeDocRemindDate(doc);
  const expiry = isIsoDate(doc.expires) ? String(doc.expires) : "";
  const start = isIsoDate(computed) ? computed : expiry;
  if (!isIsoDate(start)) return "";
  const end = shiftIsoDate(start, 1);
  if (!isIsoDate(end)) return "";
  const compact = start.replace(/-/g, "");
  const endCompact = end.replace(/-/g, "");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//MONOLITH//Vault Reminder//RU",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:monolith-vault-${compact}@local`,
    `DTSTAMP:${compact}T000000Z`,
    `DTSTART;VALUE=DATE:${compact}`,
    `DTEND;VALUE=DATE:${endCompact}`,
    "SUMMARY:Сейф MONOLITH — проверить срок документа",
    `DESCRIPTION:Срок действия до: ${expiry || start}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "DESCRIPTION:Сейф MONOLITH",
    "TRIGGER:PT9H",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR"
  ];
  return lines.join("\r\n") + "\r\n";
}


/* v5.36: маленький контроллер Screen Wake Lock для режима кассы.
   В браузере без поддержки или при отказе — тихий no-op. */
export function createCashierWakeLock(nav = globalThis.navigator) {
  let sentinel = null;
  let active = false;
  /* v5.42 (AUDIT-W2): поколение запросов — поздний лок от закрытой кассы не удерживаем. */
  let generation = 0;
  const listeners = new Set();
  const notify = () => {
    for (const listener of [...listeners]) {
      try { listener(active); } catch { /* подписчик не должен ломать кассу */ }
    }
  };
  const supported = () => Boolean(nav?.wakeLock?.request);
  async function acquire() {
    if (active && sentinel) return true;
    if (!supported()) { active = false; notify(); return false; }
    const token = generation;
    try {
      const lock = await nav.wakeLock.request("screen");
      if (token !== generation) {
        try { await lock?.release?.(); } catch { /* уже отпущен */ }
        return false;
      }
      sentinel = lock || null;
      active = Boolean(sentinel);
      try {
        sentinel?.addEventListener?.("release", () => {
          if (sentinel !== lock) return;
          sentinel = null;
          active = false;
          notify();
        });
      } catch { /* старый браузер без addEventListener на sentinel */ }
      notify();
      return active;
    } catch {
      sentinel = null;
      active = false;
      notify();
      return false;
    }
  }
  async function release() {
    generation += 1;
    const current = sentinel;
    sentinel = null;
    active = false;
    if (current) { try { await current.release?.(); } catch { /* уже отпущен системой */ } }
    notify();
  }
  function isActive() { return active && Boolean(sentinel); }
  function subscribe(listener) {
    if (typeof listener !== "function") return () => {};
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }
  return { acquire, release, isActive, subscribe };
}

export const VAULT_CARDS_LS = "hub_vault_cards_v1";
/* v5.94 (2): карты магазинов синхронизируются с аккаунтом без пароля.
   Удаления живут надгробиями, чтобы карта не воскресала с другого устройства. */
export const VAULT_CARDS_TOMBSTONES_LS = "hub_vault_cards_tombstones_v1";
export const CARD_TOMBSTONE_TTL_MS = 90 * 24 * 3600 * 1000;

function readCardTombstones() {
  const raw = readJson(VAULT_CARDS_TOMBSTONES_LS, []);
  if (!Array.isArray(raw)) return [];
  const now = Date.now();
  return raw
    .filter(item => item && typeof item === "object")
    .map(item => ({ id: String(item.id || ""), deletedAt: Math.max(0, Number(item.deletedAt) || 0) }))
    .filter(item => item.id && item.deletedAt && now - item.deletedAt <= CARD_TOMBSTONE_TTL_MS);
}

function recordCardTombstone(id, now = Date.now()) {
  const key = String(id || "").trim();
  if (!key) return;
  const stamps = new Map(readCardTombstones().map(item => [item.id, item.deletedAt]));
  stamps.set(key, Math.max(now, stamps.get(key) || 0));
  writeJson(VAULT_CARDS_TOMBSTONES_LS, [...stamps].map(([cardId, deletedAt]) => ({ id: cardId, deletedAt })));
}

function clearCardTombstone(id) {
  const key = String(id || "").trim();
  if (!key) return;
  const kept = readCardTombstones().filter(item => item.id !== key);
  writeJson(VAULT_CARDS_TOMBSTONES_LS, kept);
}

/* Живой сигнал облаку: правка карт не ждёт двадцатисекундного таймера. */
function notifyCardsSync() {
  try {
    const stored = readJson(VAULT_CARDS_LS, []);
    const count = Array.isArray(stored) ? stored.length : 0;
    globalThis.dispatchEvent?.(new CustomEvent("hub:loyalty-cards", { detail: { count } }));
  } catch { /* шина недоступна — сработает периодический синк */ }
}
export const VAULT_BACKUP_ID = "vault_docs";
/* v5.13 (B-05): карты и фото — отдельная несекретная секция бэкапа. */
export const VAULT_CARDS_BACKUP_ID = "vault_cards";
export const VAULT_PASSWORD_HINT = "Пароль №2";
/* v5.49: границы облака. Фото до 1 МБ уходят оригиналом, PDF/сканы — до 3 МБ.
   Значения совпадают с vault_files.js один в один (там же подготовка фото). */
export const VAULT_CLOUD_IMAGE_TARGET_BYTES = 1024 * 1024;
export const VAULT_CLOUD_MAX_FILE_BYTES = 3 * 1024 * 1024;

/* ================= v5.49 (addendum): ключи ИИ под Паролём №2 ================= */
/* Ключи ИИ уходят в облако только запечатанными Паролём №2 из Сейфа.
   Открытый текст не покидает устройство, а слияние неразрушающее: пустое
   значение никогда не затирает действующий ключ, а списки ключей
   объединяются без дублей и с сохранением порядка. */
export const AI_KEYS_LS = "ear_ai_keys_v1";
export const AI_KEY_LIST_FIELDS = Object.freeze(["geminiKey", "groqKey", "openrouterKey", "cohereKey", "huggingfaceKey", "apiKey", "keys"]);
export const AI_KEY_SCALAR_FIELDS = Object.freeze(["customBaseUrl", "customUrl", "customApiKey", "customKey", "customModel"]);

function aiPlainObject(value) { return Boolean(value) && typeof value === "object" && !Array.isArray(value); }
function aiKeyLines(value) {
  if (typeof value !== "string") return [];
  return value.split("\n").map(line => line.trim()).filter(Boolean);
}
function aiScalarEmpty(value) {
  if (value == null) return true;
  if (typeof value === "string") return !value.trim();
  return false;
}

/* Чистое слияние двух наборов ключей: без сети, без DOM, без утечек. */
export function mergeAiKeysObjects(localKeys, remoteKeys) {
  const local = aiPlainObject(localKeys) ? localKeys : {};
  const remote = aiPlainObject(remoteKeys) ? remoteKeys : {};
  const localTime = Number(local.updatedAt) || 0;
  const remoteTime = Number(remote.updatedAt) || 0;
  const remoteNewer = remoteTime > localTime;
  const fields = [...new Set([...Object.keys(local), ...Object.keys(remote)])].sort();
  const out = {};
  for (const field of fields) {
    const left = local[field];
    const right = remote[field];
    if (field === "updatedAt" || field.endsWith("UpdatedAt")) {
      const stamp = Math.max(Number(left) || 0, Number(right) || 0);
      if (stamp > 0) out[field] = stamp;
      continue;
    }
    if (AI_KEY_LIST_FIELDS.includes(field)) {
      /* Несколько ключей одного провайдера живут строками через \n. */
      const seen = new Set();
      const lines = [];
      for (const line of [...aiKeyLines(left), ...aiKeyLines(right)]) {
        if (seen.has(line)) continue;
        seen.add(line);
        lines.push(line);
      }
      if (lines.length) out[field] = lines.join("\n");
      continue;
    }
    const leftEmpty = aiScalarEmpty(left);
    const rightEmpty = aiScalarEmpty(right);
    if (leftEmpty && rightEmpty) continue;
    if (leftEmpty) { out[field] = right; continue; }
    if (rightEmpty) { out[field] = left; continue; }
    out[field] = remoteNewer ? right : left;
  }
  return out;
}

/* Сколько провайдеров реально настроено — для компактной строки статуса. */
export function countAiKeyProviders(keys) {
  const source = aiPlainObject(keys) ? keys : {};
  let count = 0;
  for (const field of ["geminiKey", "groqKey", "openrouterKey", "cohereKey", "huggingfaceKey"]) {
    if (aiKeyLines(source[field]).length) count += 1;
  }
  if (typeof source.customApiKey === "string" && source.customApiKey.trim()) count += 1;
  return count;
}
/* v4.4 (P0-5): автозакрытие сейфа, как у секретной папки заметок. */
export const VAULT_IDLE_LS = "hub_vault_idle_min_v1";
export const VAULT_IDLE_OPTIONS = Object.freeze([1, 2, 5]);
export const VAULT_IDLE_DEFAULT = 2;

export function normalizeIdleMinutes(value) {
  const num = Number(value);
  return VAULT_IDLE_OPTIONS.includes(num) ? num : VAULT_IDLE_DEFAULT;
}

/* Пора ли закрывать сейф: прошло ли с момента ухода с экрана больше выбранного интервала. */
export function shouldAutolock(hiddenSince, now, minutes) {
  const since = Number(hiddenSince) || 0;
  if (!since) return false;
  const limit = normalizeIdleMinutes(minutes) * 60000;
  return Number(now) - since >= limit;
}
/* v5.32: пока открыт документ или выбор файла, автозакрытие ждёт. */
export function shouldHoldVaultAutolock({ dialogOpen = false, pickerActive = false, saving = false } = {}) {
  return Boolean(dialogOpen || pickerActive || saving);
}
export const MIN_VAULT_PASSWORD = 8;

/* Мягкий индикатор надёжности: подсказка, а не запрет (запрещает только длина < 8). */
export function passwordStrength(password) {
  const text = String(password || "");
  if (!text) return { level: 0, label: "", score: 0 };
  let score = 0;
  if (text.length >= MIN_VAULT_PASSWORD) score += 1;
  if (text.length >= 12) score += 1;
  if (/[a-zа-яё]/.test(text) && /[A-ZА-ЯЁ]/.test(text)) score += 1;
  if (/\d/.test(text)) score += 1;
  if (/[^A-Za-zА-Яа-яЁё0-9]/.test(text)) score += 1;
  if (text.length < MIN_VAULT_PASSWORD) return { level: 1, label: "слабый", score: Math.min(score, 1) };
  if (score >= 4) return { level: 3, label: "надёжный", score };
  if (score >= 3) return { level: 2, label: "нормальный", score };
  return { level: 1, label: "слабый", score };
}

export const CARD_FORMATS = Object.freeze(["ean13", "ean8", "code128", "qr", "text"]);
export const EXPIRY_WARN_DAYS = 30;

/* ---------- EAN-13 ---------- */
const EAN_L = Object.freeze(["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"]);
const EAN_G = Object.freeze(["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"]);
const EAN_R = Object.freeze(["1110010", "1100110", "1101100", "1000010", "1011100", "1001110", "1010000", "1000100", "1001000", "1110100"]);
const EAN_PARITY = Object.freeze(["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"]);

export function ean13Checksum(digits12) {
  const text = String(digits12 ?? "").replace(/\D/g, "");
  if (text.length !== 12) return -1;
  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += Number(text[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10;
}

export function isValidEan13(code) {
  const text = String(code ?? "").replace(/\D/g, "");
  if (text.length !== 13) return false;
  return ean13Checksum(text.slice(0, 12)) === Number(text[12]);
}

export const EAN13_WARN_TEXT = "Контрольная цифра EAN-13 не совпадает — проверьте номер карты";

/* v5.87 (P2-14): тихое предупреждение только для полного 13-значного номера. */
export function ean13Warning(code, format) {
  const text = String(code ?? "").replace(/\s+/g, "");
  return format === "ean13" && /^\d{13}$/.test(text) && !isValidEan13(text) ? EAN13_WARN_TEXT : "";
}

/* ---------- v5.87: квадрат вокруг QR на фото карты ---------- */
export const QR_PHOTO_MAX = 420;
export const QR_PHOTO_QUIET = 0.1;

export function qrCropGeometry(width, height, box = null, max = QR_PHOTO_MAX) {
  const w = Math.max(1, Math.floor(Number(width) || 0));
  const h = Math.max(1, Math.floor(Number(height) || 0));
  const found = Boolean(box && box.width > 0 && box.height > 0);
  const side = Math.max(1, Math.min(w, h, found ? Math.ceil(Math.max(box.width, box.height)) : Math.min(w, h)));
  const centerX = found ? box.x + box.width / 2 : w / 2;
  const centerY = found ? box.y + box.height / 2 : h / 2;
  const sx = Math.max(0, Math.min(w - side, Math.round(centerX - side / 2)));
  const sy = Math.max(0, Math.min(h - side, Math.round(centerY - side / 2)));
  /* Белое «тихое поле» нужно сканеру — только вокруг найденного кода. */
  const quiet = found ? QR_PHOTO_QUIET : 0;
  const size = Math.max(1, Math.min(max, Math.round(side * (1 + quiet * 2))));
  const inset = Math.round(size * quiet / (1 + quiet * 2));
  return { sx, sy, side, size, inset, draw: size - inset * 2 };
}

const QR_PHOTO_RE = /^data:image\/(?:png|webp|jpeg);base64,[A-Za-z0-9+/=]+$/;
export const QR_PHOTO_LIMIT = 400000;

export function cleanQrPhoto(value) {
  const text = typeof value === "string" ? value : "";
  return text.length <= QR_PHOTO_LIMIT && QR_PHOTO_RE.test(text) ? text : "";
}

async function findQrBox(bitmap) {
  try {
    if (!("BarcodeDetector" in globalThis)) return null;
    const detector = new globalThis.BarcodeDetector({ formats: ["qr_code"] });
    return (await detector.detect(bitmap))?.[0]?.boundingBox || null;
  } catch { return null; }
}

/* Компактный dataURL для localStorage: сторона не больше 320 px, вес — до 75 КБ.
   v5.95 (1): прежний вырез весил 160–400 КБ и вместе с очередью облака выбивал
   квоту устройства. Полное фото и так лежит в IndexedDB (hub_cards_db), а сам
   QR рисуется вектором из card.code — миниатюре достаточно быть узнаваемой. */
export const QR_PHOTO_MAX_SIDE = 320;
export const QR_PHOTO_TARGET_BYTES = 75 * 1024;

export async function buildQrPhoto(file) {
  if (!file || typeof createImageBitmap !== "function" || typeof document === "undefined") return "";
  let bitmap = null;
  try {
    bitmap = await createImageBitmap(file);
    const crop = qrCropGeometry(bitmap.width, bitmap.height, await findQrBox(bitmap));
    const fit = Math.min(1, QR_PHOTO_MAX_SIDE / Math.max(1, crop.size));
    const attempts = [
      { scale: fit, type: "image/webp", quality: 0.82 },
      { scale: fit * 0.8, type: "image/webp", quality: 0.72 },
      { scale: fit * 0.62, type: "image/jpeg", quality: 0.72 }
    ];
    let fallback = "";
    for (const attempt of attempts) {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = Math.max(1, Math.round(crop.size * attempt.scale));
      const context = canvas.getContext("2d");
      if (!context) return "";
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      const scale = canvas.width / Math.max(1, crop.size);
      context.drawImage(bitmap, crop.sx, crop.sy, crop.side, crop.side, crop.inset * scale, crop.inset * scale, crop.draw * scale, crop.draw * scale);
      let url = canvas.toDataURL(attempt.type, attempt.quality);
      /* Safari не умеет webp в canvas — честно падаем в png того же размера. */
      if (attempt.type === "image/webp" && !url.startsWith("data:image/webp")) url = canvas.toDataURL("image/png");
      const clean = cleanQrPhoto(url);
      if (!clean) continue;
      if (clean.length <= QR_PHOTO_TARGET_BYTES) return clean;
      if (!fallback || clean.length < fallback.length) fallback = clean;
    }
    return fallback;
  } catch { return ""; }
  finally { try { bitmap?.close?.(); } catch { /* уже закрыт */ } }
}

/* Возвращает 95 модулей «0/1» или пустую строку, если код не EAN-13. */
export function encodeEan13Bits(code) {
  const text = String(code ?? "").replace(/\D/g, "");
  if (text.length !== 13) return "";
  const first = Number(text[0]);
  const parity = EAN_PARITY[first];
  if (!parity) return "";
  let bits = "101";
  for (let i = 0; i < 6; i += 1) {
    const digit = Number(text[i + 1]);
    bits += parity[i] === "L" ? EAN_L[digit] : EAN_G[digit];
  }
  bits += "01010";
  for (let i = 0; i < 6; i += 1) bits += EAN_R[Number(text[i + 7])];
  bits += "101";
  return bits.length === 95 ? bits : "";
}

/* ---------- EAN-8 ----------
   v5.42 (AUDIT-W2): 67 модулей (3 + 4×7 + 5 + 4×7 + 3) — кассы читают такой код. */
export function ean8Checksum(digits7) {
  const text = String(digits7 ?? "").replace(/\D/g, "");
  if (text.length !== 7) return -1;
  let sum = 0;
  for (let i = 0; i < 7; i += 1) sum += Number(text[i]) * (i % 2 === 0 ? 3 : 1);
  return (10 - (sum % 10)) % 10;
}

export function isValidEan8(code) {
  const text = String(code ?? "").replace(/\D/g, "");
  if (text.length !== 8) return false;
  return ean8Checksum(text.slice(0, 7)) === Number(text[7]);
}

/* Возвращает 67 модулей «0/1» или пустую строку, если код не EAN-8. */
export function encodeEan8Bits(code) {
  const text = String(code ?? "").replace(/\D/g, "");
  if (text.length !== 8) return "";
  let bits = "101";
  for (let i = 0; i < 4; i += 1) bits += EAN_L[Number(text[i])];
  bits += "01010";
  for (let i = 4; i < 8; i += 1) bits += EAN_R[Number(text[i])];
  bits += "101";
  return bits.length === 67 ? bits : "";
}

/* ---------- Code 128 (набор B) ---------- */
const CODE128_WIDTHS = Object.freeze([
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112"
]);

function widthsToBits(widths) {
  let bits = "";
  for (let i = 0; i < widths.length; i += 1) {
    const count = Number(widths[i]) || 0;
    bits += (i % 2 === 0 ? "1" : "0").repeat(count);
  }
  return bits;
}

export function code128Values(text) {
  const source = String(text ?? "");
  const values = [];
  for (const char of source) {
    const code = char.codePointAt(0);
    if (code < 32 || code > 126) return [];
    values.push(code - 32);
  }
  return values;
}

export function encodeCode128Bits(text) {
  const values = code128Values(text);
  if (!values.length || String(text).length > 40) return "";
  const START_B = 104;
  let checksum = START_B;
  for (let i = 0; i < values.length; i += 1) checksum += values[i] * (i + 1);
  const check = checksum % 103;
  const patterns = [START_B, ...values, check, 106].map(value => CODE128_WIDTHS[value]).filter(Boolean);
  return patterns.map(widthsToBits).join("");
}

/* ---------- Сроки ---------- */
export function daysUntilExpiry(dateISO, todayISO) {
  const text = String(dateISO || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const target = new Date(`${text}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  const today = String(todayISO || "") || (() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  })();
  const base = new Date(`${today}T00:00:00`);
  if (Number.isNaN(base.getTime())) return null;
  return Math.round((target.getTime() - base.getTime()) / 86400000);
}

export function expiryLabel(days) {
  if (days === null || days === undefined) return "";
  if (days < 0) return `просрочен ${Math.abs(days)} дн. назад`;
  if (days === 0) return "истекает сегодня";
  if (days <= EXPIRY_WARN_DAYS) return `осталось ${days} дн.`;
  return `до ${new Date(Date.now() + days * 86400000).toLocaleDateString("ru-RU")}`;
}

function cardHex(value, fallback = "") {
  const match = String(value || "").trim().match(/^#?([0-9a-f]{6})$/i);
  return match ? `#${match[1].toLowerCase()}` : fallback;
}

export function normalizeCard(raw) {
  if (!raw || typeof raw !== "object") return null;
  const code = String(raw.code || "").replace(/\s+/g, "").slice(0, 40);
  const title = String(raw.title || "").trim().slice(0, 80);
  if (!code || !title) return null;
  const format = CARD_FORMATS.includes(raw.format) ? raw.format : (/^\d{13}$/.test(code) ? "ean13" : "code128");
  const createdAt = Number(raw.createdAt || 0) || Date.now();
  return {
    id: String(raw.id || `card_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`),
    title,
    code,
    format,
    note: String(raw.note || "").slice(0, 160),
    expires: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.expires || "")) ? raw.expires : "",
    color: cardHex(raw.color, "#4d5565"),
    accentColor: cardHex(raw.accentColor, "#d8b46a"),
    photo: Boolean(raw.photo),
    ...(format === "qr" && cleanQrPhoto(raw.qrPhoto) ? { qrPhoto: cleanQrPhoto(raw.qrPhoto) } : {}),
    createdAt,
    /* v5.95 (1): метка правки переживает каждое чтение и сохранение. Без неё
       облачное слияние сравнивало только дату создания, и карта, добавленная
       минуту назад, проигрывала старой копии с другого устройства. */
    updatedAt: Math.max(createdAt, Number(raw.updatedAt || 0) || 0)
  };
}

export function normalizeDoc(raw) {
  if (!raw || typeof raw !== "object") return null;
  const title = String(raw.title || "").trim().slice(0, 120);
  if (!title) return null;
  const remindMode = raw.remindMode === "date" || raw.remindMode === "off" ? raw.remindMode : "days";
  return {
    id: String(raw.id || `doc_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`),
    title,
    number: String(raw.number || "").slice(0, 80),
    note: String(raw.note || "").slice(0, 400),
    expires: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.expires || "")) ? raw.expires : "",
    remindMode,
    remindDays: normalizeRemindDays(raw.remindDays ?? VAULT_EXPIRY_WARN_DAYS),
    remindDate: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.remindDate || "")) ? String(raw.remindDate) : "",
    files: (Array.isArray(raw.files) ? raw.files : []).map(normalizeFileMeta).filter(Boolean).slice(0, 12),
    createdAt: Number(raw.createdAt || 0) || Date.now(),
    /* v5.49: отметка времени нужна для слияния облачной и локальной копий. */
    updatedAt: Number(raw.updatedAt || 0) || Number(raw.createdAt || 0) || Date.now()
  };
}

export function sortByExpiry(items, todayISO) {
  return (Array.isArray(items) ? items : []).slice().sort((a, b) => {
    const left = a?.expires ? daysUntilExpiry(a.expires, todayISO) : null;
    const right = b?.expires ? daysUntilExpiry(b.expires, todayISO) : null;
    if (left === null && right === null) return 0;
    if (left === null) return 1;
    if (right === null) return -1;
    return left - right;
  });
}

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

const SVG_NS = "http://www.w3.org/2000/svg";

/* v5.32: отдельные SVG-значки для Галереи, Камеры и PDF — без эмодзи. */
function vaultActionIcon(kind) {
  const root = document.createElementNS(SVG_NS, "svg");
  root.setAttribute("viewBox", "0 0 24 24");
  root.setAttribute("class", "vault-action-icon");
  root.setAttribute("aria-hidden", "true");
  root.setAttribute("focusable", "false");
  const paths = {
    gallery: ["M4 5h16v14H4z", "M4 15l4.5-4.5L13 15l3-3 4 4", "M9 9.5h.01"],
    camera: ["M4 7.5h3l1.5-2h7L17 7.5h3v11H4z", "M12 10a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"],
    file: ["M6 3.5h8l4 4v13H6z", "M14 3.5v4h4", "M9 12h6M9 15.5h6"]
  };
  for (const d of paths[kind] || paths.file) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.7");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    root.append(path);
  }
  return root;
}

/* ---------- v5.32: офлайн QR (Model 2, байтовый режим, ECC M, версии 1–10) ---------- */
const QR_ECC_PER_BLOCK_M = Object.freeze([-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26]);
const QR_BLOCKS_M = Object.freeze([-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5]);
const QR_ALIGNMENT = Object.freeze([[], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]]);
const QR_FORMAT_M = 0;

function qrRawDataModules(version) {
  let result = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const align = Math.floor(version / 7) + 2;
    result -= (25 * align - 10) * align - 55;
    if (version >= 7) result -= 36;
  }
  return result;
}

function qrUtf8(text) {
  const value = String(text ?? "");
  if (typeof TextEncoder === "function") return Array.from(new TextEncoder().encode(value));
  const bytes = [];
  for (const char of value) {
    let code = char.codePointAt(0) || 0;
    if (code < 0x80) bytes.push(code);
    else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 63));
    else if (code < 0x10000) bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    else bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 63), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
  }
  return bytes;
}

function qrGfMul(a, b) {
  let product = 0;
  for (let i = 7; i >= 0; i -= 1) {
    product = (product << 1) ^ ((product >>> 7) * 0x11D);
    product ^= ((b >>> i) & 1) * a;
  }
  return product & 0xff;
}

function qrReedSolomon(data, degree) {
  const generator = new Array(degree).fill(0);
  generator[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i += 1) {
    for (let j = 0; j < generator.length; j += 1) {
      generator[j] = qrGfMul(generator[j], root);
      if (j + 1 < generator.length) generator[j] ^= generator[j + 1];
    }
    root = qrGfMul(root, 0x02);
  }
  const result = new Array(degree).fill(0);
  for (const byte of data) {
    const factor = byte ^ (result.shift() || 0);
    result.push(0);
    for (let i = 0; i < degree; i += 1) result[i] ^= qrGfMul(generator[i], factor);
  }
  return result;
}

function qrPushBits(bits, value, length) {
  for (let i = length - 1; i >= 0; i -= 1) bits.push((value >>> i) & 1);
}

/* v5.61: чистые цифры кодируем Numeric-режимом (0001) по ISO/IEC 18004 —
   3 цифры в 10 битах, 2 в 7, 1 в 4. Так 17-значный код карты помещается в
   компактную Version 1 (21×21), а не раздувается байтовым режимом до V2. */
function qrIsNumericText(text) {
  return /^\d+$/.test(String(text ?? ""));
}

function qrNumericGroups(text) {
  const digits = String(text ?? "");
  const groups = [];
  let i = 0;
  for (; i + 3 <= digits.length; i += 3) groups.push({ value: Number(digits.slice(i, i + 3)), bits: 10 });
  const rest = digits.length - i;
  if (rest === 2) groups.push({ value: Number(digits.slice(i, i + 2)), bits: 7 });
  else if (rest === 1) groups.push({ value: Number(digits.slice(i, i + 1)), bits: 4 });
  return groups;
}

function qrNumericBitLength(text) {
  return qrNumericGroups(text).reduce((sum, group) => sum + group.bits, 0);
}

function qrCharCountBits(version, mode) {
  if (mode === 0b0001) return version <= 9 ? 10 : version <= 26 ? 12 : 14;
  return version <= 9 ? 8 : 16;
}

function qrChooseVersion(text) {
  const numeric = qrIsNumericText(text);
  const mode = numeric ? 0b0001 : 0b0100;
  const payloadBits = numeric ? qrNumericBitLength(text) : qrUtf8(text).length * 8;
  for (let version = 1; version <= 10; version += 1) {
    const raw = qrRawDataModules(version);
    const capacity = Math.floor(raw / 8) - QR_ECC_PER_BLOCK_M[version] * QR_BLOCKS_M[version];
    const countBits = qrCharCountBits(version, mode);
    if (4 + countBits + payloadBits <= capacity * 8) return { version, capacity };
  }
  return null;
}

function qrCodewords(text) {
  const value = String(text ?? "");
  const numeric = qrIsNumericText(value);
  const picked = qrChooseVersion(value);
  if (!picked) return null;
  const { version, capacity } = picked;
  const bits = [];
  if (numeric) {
    qrPushBits(bits, 0b0001, 4);
    qrPushBits(bits, value.length, qrCharCountBits(version, 0b0001));
    for (const group of qrNumericGroups(value)) qrPushBits(bits, group.value, group.bits);
  } else {
    const bytes = qrUtf8(value);
    qrPushBits(bits, 0b0100, 4);
    qrPushBits(bits, bytes.length, qrCharCountBits(version, 0b0100));
    for (const byte of bytes) qrPushBits(bits, byte, 8);
  }
  const capacityBits = capacity * 8;
  qrPushBits(bits, 0, Math.min(4, capacityBits - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j += 1) byte = (byte << 1) | (bits[i + j] || 0);
    data.push(byte);
  }
  for (let pad = 0xEC; data.length < capacity; pad ^= 0xEC ^ 0x11) data.push(pad);

  const blocks = QR_BLOCKS_M[version];
  const eccLen = QR_ECC_PER_BLOCK_M[version];
  const rawCodewords = Math.floor(qrRawDataModules(version) / 8);
  const shortBlockLen = Math.floor(rawCodewords / blocks);
  const shortBlocks = blocks - (rawCodewords % blocks);
  const shortDataLen = shortBlockLen - eccLen;
  const dataBlocks = [];
  const eccBlocks = [];
  let offset = 0;
  for (let i = 0; i < blocks; i += 1) {
    const length = shortDataLen + (i < shortBlocks ? 0 : 1);
    const block = data.slice(offset, offset + length);
    offset += length;
    dataBlocks.push(block);
    eccBlocks.push(qrReedSolomon(block, eccLen));
  }
  const out = [];
  for (let i = 0; i <= shortDataLen; i += 1) {
    for (let b = 0; b < blocks; b += 1) {
      if (i < dataBlocks[b].length) out.push(dataBlocks[b][i]);
    }
  }
  for (let i = 0; i < eccLen; i += 1) for (let b = 0; b < blocks; b += 1) out.push(eccBlocks[b][i]);
  return { version, codewords: out };
}

function qrMaskBit(mask, x, y) {
  switch (mask) {
    case 0: return (x + y) % 2 === 0;
    case 1: return y % 2 === 0;
    case 2: return x % 3 === 0;
    case 3: return (x + y) % 3 === 0;
    case 4: return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0;
    case 5: return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6: return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    case 7: return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
    default: return false;
  }
}

function qrFormatBits(mask) {
  const data = (QR_FORMAT_M << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i += 1) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}

function qrVersionBits(version) {
  let rem = version;
  for (let i = 0; i < 12; i += 1) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
  return (version << 12) | rem;
}

function qrPenalty(modules) {
  const size = modules.length;
  let score = 0;
  const linePenalty = line => {
    let run = 1;
    for (let i = 1; i <= line.length; i += 1) {
      if (i < line.length && line[i] === line[i - 1]) run += 1;
      else { if (run >= 5) score += 3 + (run - 5); run = 1; }
    }
    for (let i = 0; i + 10 < line.length; i += 1) {
      const bits = line.slice(i, i + 11).join("");
      if (bits === "00001011101" || bits === "10111010000") score += 40;
    }
  };
  for (let y = 0; y < size; y += 1) linePenalty(modules[y]);
  for (let x = 0; x < size; x += 1) linePenalty(modules.map(row => row[x]));
  for (let y = 0; y + 1 < size; y += 1) {
    for (let x = 0; x + 1 < size; x += 1) {
      const value = modules[y][x];
      if (value === modules[y][x + 1] && value === modules[y + 1][x] && value === modules[y + 1][x + 1]) score += 3;
    }
  }
  let dark = 0;
  for (const row of modules) for (const value of row) if (value) dark += 1;
  const total = size * size;
  score += Math.floor(Math.abs(dark * 20 - total * 10) / total) * 10;
  return score;
}

/* Возвращает квадратную матрицу boolean[][] с размерами в size/version/mask. */
export function encodeQrMatrix(text) {
  const encoded = qrCodewords(text);
  if (!encoded) return null;
  const { version, codewords } = encoded;
  const size = version * 4 + 17;
  const modules = Array.from({ length: size }, () => new Array(size).fill(false));
  const reserved = Array.from({ length: size }, () => new Array(size).fill(false));
  const setFunction = (x, y, dark) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    modules[y][x] = Boolean(dark);
    reserved[y][x] = true;
  };
  for (let i = 0; i < size; i += 1) {
    setFunction(6, i, i % 2 === 0);
    setFunction(i, 6, i % 2 === 0);
  }
  const drawFinder = (cx, cy) => {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const distance = Math.max(Math.abs(dx), Math.abs(dy));
        setFunction(cx + dx, cy + dy, distance !== 2 && distance !== 4);
      }
    }
  };
  drawFinder(3, 3); drawFinder(size - 4, 3); drawFinder(3, size - 4);
  for (const cx of QR_ALIGNMENT[version]) {
    for (const cy of QR_ALIGNMENT[version]) {
      if ((cx === 6 && cy === 6) || (cx === 6 && cy === size - 7) || (cx === size - 7 && cy === 6)) continue;
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          setFunction(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      }
    }
  }
  const writeFormat = mask => {
    const bits = qrFormatBits(mask);
    for (let i = 0; i <= 5; i += 1) setFunction(8, i, ((bits >>> i) & 1) !== 0);
    setFunction(8, 7, ((bits >>> 6) & 1) !== 0);
    setFunction(8, 8, ((bits >>> 7) & 1) !== 0);
    setFunction(7, 8, ((bits >>> 8) & 1) !== 0);
    for (let i = 9; i < 15; i += 1) setFunction(14 - i, 8, ((bits >>> i) & 1) !== 0);
    for (let i = 0; i < 8; i += 1) setFunction(size - 1 - i, 8, ((bits >>> i) & 1) !== 0);
    for (let i = 8; i < 15; i += 1) setFunction(8, size - 15 + i, ((bits >>> i) & 1) !== 0);
    setFunction(8, size - 8, true);
  };
  writeFormat(0);
  if (version >= 7) {
    const bits = qrVersionBits(version);
    for (let i = 0; i < 18; i += 1) {
      const bit = ((bits >>> i) & 1) !== 0;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunction(a, b, bit);
      setFunction(b, a, bit);
    }
  }
  let bitIndex = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert += 1) {
      for (let j = 0; j < 2; j += 1) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (reserved[y][x]) continue;
        let bit = false;
        if (bitIndex < codewords.length * 8) bit = ((codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1) !== 0;
        bitIndex += 1;
        modules[y][x] = bit;
      }
    }
  }
  let bestMask = 0;
  let bestScore = Infinity;
  let bestModules = null;
  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = modules.map((row, y) => row.map((value, x) => (reserved[y][x] ? value : value !== qrMaskBit(mask, x, y))));
    const holder = { modules: candidate, reserved, size, setFunction: (x, y, dark) => { candidate[y][x] = dark; } };
    const bits = qrFormatBits(mask);
    for (let i = 0; i <= 5; i += 1) holder.setFunction(8, i, ((bits >>> i) & 1) !== 0);
    holder.setFunction(8, 7, ((bits >>> 6) & 1) !== 0);
    holder.setFunction(8, 8, ((bits >>> 7) & 1) !== 0);
    holder.setFunction(7, 8, ((bits >>> 8) & 1) !== 0);
    for (let i = 9; i < 15; i += 1) holder.setFunction(14 - i, 8, ((bits >>> i) & 1) !== 0);
    for (let i = 0; i < 8; i += 1) holder.setFunction(size - 1 - i, 8, ((bits >>> i) & 1) !== 0);
    for (let i = 8; i < 15; i += 1) holder.setFunction(8, size - 15 + i, ((bits >>> i) & 1) !== 0);
    holder.setFunction(8, size - 8, true);
    const score = qrPenalty(candidate);
    if (score < bestScore) { bestScore = score; bestMask = mask; bestModules = candidate; }
  }
  const matrix = bestModules || modules;
  matrix.size = size;
  matrix.version = version;
  matrix.mask = bestMask;
  return matrix;
}

export function buildQrSvg(code) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "vault-barcode vault-qr");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `QR-код ${code}`);
  const matrix = encodeQrMatrix(code);
  if (!matrix) {
    svg.setAttribute("viewBox", "0 0 100 100");
    const text = document.createElementNS(SVG_NS, "text");
    text.setAttribute("x", "50"); text.setAttribute("y", "52");
    text.setAttribute("text-anchor", "middle");
    text.setAttribute("class", "vault-barcode-fallback");
    text.textContent = String(code || "");
    svg.append(text);
    return svg;
  }
  const quiet = 4;
  const total = matrix.size + quiet * 2;
  svg.setAttribute("viewBox", `0 0 ${total} ${total}`);
  svg.setAttribute("shape-rendering", "crispEdges");
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  svg.dataset.qrVersion = String(matrix.version || "");
  for (let y = 0; y < matrix.length; y += 1) {
    for (let x = 0; x < matrix.length; x += 1) {
      if (!matrix[y][x]) continue;
      const rect = document.createElementNS(SVG_NS, "rect");
      rect.setAttribute("x", String(x + quiet));
      rect.setAttribute("y", String(y + quiet));
      rect.setAttribute("width", "1");
      rect.setAttribute("height", "1");
      rect.setAttribute("class", "vault-qr-module");
      svg.append(rect);
    }
  }
  return svg;
}

/* Обрезка фото: прямоугольник всегда внутри изображения и не меньше 24×24. */
export function clampCropRect(rect, imgW, imgH) {
  const width = Math.max(1, Number(imgW) || 0);
  const height = Math.max(1, Number(imgH) || 0);
  const minSize = Math.min(24, width, height);
  const source = rect && typeof rect === "object" ? rect : {};
  let w = Math.max(minSize, Math.min(width, Number(source.w ?? source.width) || width));
  let h = Math.max(minSize, Math.min(height, Number(source.h ?? source.height) || height));
  w = Math.min(w, width);
  h = Math.min(h, height);
  const x = Math.max(0, Math.min(width - w, Number(source.x) || 0));
  const y = Math.max(0, Math.min(height - h, Number(source.y) || 0));
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}


/* Штрихкод рисуем сами: никаких библиотек и никаких внешних запросов. */
export function buildBarcodeSvg(code, format) {
  if (format === "qr") return buildQrSvg(code);
  /* v5.42 (AUDIT-W2): текстовый формат — просто подпись, без полос. */
  if (format === "text") {
    const textSvg = document.createElementNS(SVG_NS, "svg");
    textSvg.setAttribute("class", "vault-barcode vault-barcode-text");
    textSvg.setAttribute("role", "img");
    textSvg.setAttribute("aria-label", `Код ${code}`);
    textSvg.setAttribute("viewBox", "0 0 200 60");
    const label = document.createElementNS(SVG_NS, "text");
    label.setAttribute("x", "100"); label.setAttribute("y", "34");
    label.setAttribute("text-anchor", "middle");
    label.setAttribute("class", "vault-barcode-label");
    label.textContent = String(code ?? "");
    textSvg.append(label);
    return textSvg;
  }
  /* v5.42 (AUDIT-W2): EAN-8 больше не падал в Code 128 и не требовал ИИ. */
  const bits = format === "ean13"
    ? encodeEan13Bits(code)
    : format === "ean8"
      ? encodeEan8Bits(code)
      : encodeCode128Bits(code);
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "vault-barcode");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `Штрихкод ${code}`);
  if (!bits) {
    svg.setAttribute("viewBox", "0 0 100 40");
    const text = document.createElementNS(SVG_NS, "text");
    text.setAttribute("x", "50"); text.setAttribute("y", "24");
    text.setAttribute("text-anchor", "middle");
    text.setAttribute("class", "vault-barcode-fallback");
    text.textContent = code;
    svg.append(text);
    return svg;
  }
  const moduleWidth = 2;
  svg.setAttribute("viewBox", `0 0 ${bits.length * moduleWidth} 60`);
  svg.setAttribute("preserveAspectRatio", "none");
  let index = 0;
  while (index < bits.length) {
    if (bits[index] !== "1") { index += 1; continue; }
    let run = 1;
    while (bits[index + run] === "1") run += 1;
    const rect = document.createElementNS(SVG_NS, "rect");
    rect.setAttribute("x", String(index * moduleWidth));
    rect.setAttribute("y", "4");
    rect.setAttribute("width", String(run * moduleWidth));
    rect.setAttribute("height", "44");
    rect.setAttribute("class", "vault-barcode-bar");
    svg.append(rect);
    index += run;
  }
  /* v5.55: номер карты живёт только в .vault-scan-number под полосами.
     Внутри SVG текста нет — цифры больше не наезжают на чёрные штрихи. */
  return svg;
}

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

let mounted = null;

export async function mount(container, ctx = {}) {
  unmount();
  const notify = message => { try { ctx.notify?.(message); } catch { /* уведомление не критично */ } };
  const state = {
    tab: "cards", docsUnlocked: false, docsPassword: "", docs: [], cards: [],
    /* v5.49: надгробия и состояние E2E-канала документов. */
    docsTombstones: [], docsCloud: "local", docsConflict: null,
    /* v5.49 (addendum): ключи ИИ синхронизируются тем же Паролём №2. */
    aiKeys: null, aiKeysCloud: "local", aiKeysConflict: false
  };
  /* v5.34/v5.36: ярлыки и уведомления открывают Сейф сразу на нужной вкладке. */
  try {
    const wantedTab = ctx?.launchTab || globalThis.__hubVaultTab;
    if (wantedTab === "cards" || wantedTab === "docs") state.tab = wantedTab;
    globalThis.__hubVaultTab = "";
  } catch { /* ярлык не критичен */ }
  /* v5.36: Screen Wake Lock живёт только пока открыт режим кассы. */
  const cashierWake = createCashierWakeLock();
  const cashierDialogs = new Set();
  /* v4.4 (P0-5): сейф закрывается сам — по уходу из модуля, при скрытии вкладки и по простою. */
  const readIdleMinutes = () => {
    try { return normalizeIdleMinutes(localStorage.getItem(VAULT_IDLE_LS)); } catch { return VAULT_IDLE_DEFAULT; }
  };
  let idleTimer = 0;
  let hiddenAt = 0;
  /* v4.6: все blob:-ссылки на расшифрованные файлы отслеживаются и гарантированно освобождаются. */
  const objectUrls = new Set();
  const openViewers = new Set();
  const makeUrl = (bytes, mime) => {
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    objectUrls.add(url);
    return url;
  };
  const revokeUrl = url => { if (objectUrls.delete(url)) { try { URL.revokeObjectURL(url); } catch { /* уже освобождён */ } } };
  let docGuardCount = 0;
  let pickerGuard = 0;
  let pickerTouchedAt = 0;
  let deferredDocsLock = false;
  const docsAutolockHeld = () => shouldHoldVaultAutolock({ dialogOpen: docGuardCount > 0, pickerActive: pickerGuard > 0, saving: docGuardCount > 0 });
  const releaseDeferredLock = () => {
    if (!deferredDocsLock || docsAutolockHeld()) return;
    deferredDocsLock = false;
    lockDocs();
  };
  const attachCashierWake = (dialog, caption) => {
    cashierDialogs.add(dialog);
    let closed = false;
    const update = active => { if (caption) caption.hidden = !active; };
    const unsubscribe = cashierWake.subscribe(update);
    update(cashierWake.isActive());
    void cashierWake.acquire().then(() => { if (closed && !cashierDialogs.size) void cashierWake.release(); }).catch(() => {});
    dialog.addEventListener("close", () => {
      closed = true;
      cashierDialogs.delete(dialog);
      unsubscribe();
      if (!cashierDialogs.size) void cashierWake.release();
      update(false);
    });
  };
  const closeViewers = () => {
    for (const dialog of [...openViewers]) { try { dialog.close(); } catch { /* уже закрыт */ } try { dialog.remove(); } catch { /* уже убран */ } }
    openViewers.clear();
    for (const url of [...objectUrls]) revokeUrl(url);
  };
  const lockDocs = () => {
    if (docsAutolockHeld()) { deferredDocsLock = true; return; }
    closeViewers();
    if (!state.docsUnlocked) return;
    state.docsUnlocked = false;
    state.docsPassword = "";
    state.docs = [];
    /* v5.49 (addendum): набор ключей ИИ в памяти живёт только пока открыт сейф. */
    state.aiKeys = null;
    state.aiKeysCloud = "local";
    state.aiKeysConflict = false;
    if (root.isConnected) paint();
  };
  const scheduleIdleLock = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = 0;
    if (!state.docsUnlocked) return;
    idleTimer = setTimeout(lockDocs, readIdleMinutes() * 60000);
  };
  const onVaultVisibility = () => {
    if (document.visibilityState === "hidden") {
      hiddenAt = Date.now();
      closeViewers();
      if (idleTimer) { clearTimeout(idleTimer); idleTimer = 0; }
      return;
    }
    if (shouldAutolock(hiddenAt, Date.now(), readIdleMinutes())) lockDocs();
    hiddenAt = 0;
    scheduleIdleLock();
  };
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVaultVisibility);
  const onCashierVisibility = () => {
    if (typeof document !== "undefined" && document.visibilityState === "visible" && cashierDialogs.size) void cashierWake.acquire();
  };
  const onCashierPageHide = () => { void cashierWake.release(); };
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", onCashierVisibility);
  if (typeof window !== "undefined") window.addEventListener("pagehide", onCashierPageHide);
  const onVaultActivity = () => scheduleIdleLock();
  const onVaultFocus = () => {
    if (!pickerGuard) return;
    pickerGuard = 0;
    pickerTouchedAt = Date.now();
    scheduleIdleLock();
    releaseDeferredLock();
  };
  if (typeof window !== "undefined") window.addEventListener("focus", onVaultFocus);
  state.cards = (readJson(VAULT_CARDS_LS, []) || []).map(normalizeCard).filter(Boolean);
  /* v5.95 (1): карты, которые приехали из облака, появляются в открытом Сейфе
     без перезагрузки — pull происходит на возврате фокуса и после flush. */
  const onCardsCloudSynced = () => {
    try {
      const stored = (readJson(VAULT_CARDS_LS, []) || []).map(normalizeCard).filter(Boolean);
      if (JSON.stringify(stored) === JSON.stringify(state.cards)) return;
      state.cards = stored;
      if (root.isConnected) paint();
    } catch { /* перерисовка не критична — данные уже на диске */ }
  };
  if (typeof window !== "undefined") window.addEventListener("hub:cloud-synced", onCardsCloudSynced);

  const root = el("div", { class: "vault-root", "data-testid": "vault-root" });
  root.addEventListener("pointerdown", onVaultActivity);
  root.addEventListener("keydown", onVaultActivity);
  const head = el("header", { class: "vault-top" });
  const back = el("button", { type: "button", class: "vault-btn vault-back ui-home-btn", "aria-label": "На главный экран MONOLITH", title: "На главный экран" });
  const backIcon = createUiIcon("home", 20);
  if (backIcon) back.append(backIcon);
  back.addEventListener("click", () => { try { ctx.close?.(); } catch { /* возврат не критичен */ } });
  /* v5.42 (AUDIT-W2): короткие подписи — селект больше не разъезжается с заголовком. */
  const idleSelect = el("select", { class: "vault-idle", "aria-label": "Автозакрытие сейфа", title: "Автозакрытие сейфа", "data-testid": "vault-idle" });
  for (const minutes of VAULT_IDLE_OPTIONS) idleSelect.append(el("option", { value: String(minutes), text: `${minutes} мин` }));
  idleSelect.value = String(readIdleMinutes());
  idleSelect.addEventListener("change", () => {
    try { localStorage.setItem(VAULT_IDLE_LS, String(normalizeIdleMinutes(idleSelect.value))); } catch { /* приватный режим */ }
    scheduleIdleLock();
  });
  head.append(back, el("h2", { class: "vault-title", text: "Сейф и Карты" }), idleSelect);
  const body = el("div", { class: "vault-body" });
  root.append(head, body);
  container.replaceChildren(root);
  mounted = {
    root,
    cleanup() {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = 0;
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVaultVisibility);
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onCashierVisibility);
      if (typeof window !== "undefined") window.removeEventListener("pagehide", onCashierPageHide);
      root.removeEventListener("pointerdown", onVaultActivity);
      root.removeEventListener("keydown", onVaultActivity);
      if (typeof window !== "undefined") window.removeEventListener("focus", onVaultFocus);
      cashierDialogs.clear();
      void cashierWake.release();
      /* v5.95 (1): подписка на облако живёт ровно столько же, сколько модуль. */
      if (typeof window !== "undefined") window.removeEventListener("hub:cloud-synced", onCardsCloudSynced);
      /* v4.4: при уходе из модуля открытый сейф закрывается, пароль и документы стираются. */
      lockDocs();
    }
  };

  /* v5.95 (1): сохранение карт отвечает ДА или НЕТ. Раньше функция молча
     глотала QuotaExceededError и возвращала undefined, а экран всё равно
     показывал «Карта сохранена.» — карта исчезала после перезагрузки. */
  function commitCards(cards) {
    state.cards = cards;
    writeExpiryRadarHints(state.docs, cards);
    notifyCardsSync();
    paint();
  }
  function saveCards(next) {
    const cards = (Array.isArray(next) ? next : []).map(normalizeCard).filter(Boolean);
    if (writeJson(VAULT_CARDS_LS, cards)) { commitCards(cards); return true; }
    /* Квота: полное фото уже в IndexedDB, а QR рисуется из кода — жертвуем
       миниатюрой, но не картой. Начинаем с самой тяжёлой. */
    const stripped = cards.map(card => ({ ...card }));
    while (stripped.some(card => card.qrPhoto)) {
      let heaviest = -1;
      let weight = -1;
      stripped.forEach((card, index) => {
        const size = card.qrPhoto ? card.qrPhoto.length : -1;
        if (size > weight) { weight = size; heaviest = index; }
      });
      if (heaviest < 0) break;
      delete stripped[heaviest].qrPhoto;
      if (writeJson(VAULT_CARDS_LS, stripped)) {
        try { recordDiagEvent("vault", "card_save", "stripped_qr"); } catch { /* журнал не критичен */ }
        commitCards(stripped);
        return true;
      }
    }
    /* Память переполнена по-настоящему: возвращаем то, что реально лежит
       на устройстве, и честно говорим об этом. */
    state.cards = (readJson(VAULT_CARDS_LS, []) || []).map(normalizeCard).filter(Boolean);
    notify("Память браузера переполнена — карта не сохранилась.");
    paint();
    return false;
  }

  async function persistDocs(next) {
    /* v5.49: надгробия удалённых документов едут внутри того же шифроконтейнера,
       чтобы удаление на телефоне удаляло документ и на планшете. */
    const payload = [...next, ...state.docsTombstones];
    const containerData = await sealWithPassword(payload, state.docsPassword);
    if (!writeJson(VAULT_LS, containerData)) { notify("Не удалось сохранить документы."); return false; }
    state.docs = next;
    /* v5.10 (ECO-04): обновляем только сроки — для тихой подсказки в Планнере.
       v5.49: подсказки остаются строго локальными и в облако не уходят. */
    writeVaultExpiryHints(next);
    /* v5.62: радар сроков — только id, вид, подпись и дата. */
    writeExpiryRadarHints(next, state.cards);
    await pushDocsToCloud(next, state.docsTombstones);
    return true;
  }

  /* ================= v5.49: E2E-канал документов ================= */
  const DOCS_DIRTY_LS = "hub_e2e_dirty_vault";
  const DOCS_LAST_LS = "hub_e2e_last_vault";
  const DOCS_CLOUD_SYNCED = "🔒 Облако E2E ·";
  const vaultCloud = () => {
    try { return ctx?.hub?.cloud || globalThis.__monolithCloud || null; } catch { return null; }
  };
  const vaultSigned = cloud => {
    try {
      const info = cloud?.status?.();
      return info?.status === "signed" && Boolean(info?.uid || cloud?.uid);
    } catch { return false; }
  };
  const readDocsFlag = key => { try { return String(localStorage.getItem(key) || ""); } catch { return ""; } };
  const writeDocsFlag = (key, value) => {
    try {
      if (value) localStorage.setItem(key, String(value));
      else localStorage.removeItem(key);
      return true;
    } catch { return false; }
  };

  /* Наружу уходит только запечатанный конверт: пароль №2 остаётся на устройстве. */
  async function pushDocsToCloud(docs, tombstones) {
    const cloud = vaultCloud();
    if (!cloud || typeof cloud.pushE2eEnvelope !== "function" || !vaultSigned(cloud)) { state.docsCloud = "local"; return false; }
    if (!state.docsPassword) { state.docsCloud = "local"; return false; }
    try {
      const sealed = await sealE2eEnvelope([...docs, ...tombstones], state.docsPassword, { headerId: "vault_docs_v1", updatedAt: Date.now() });
      const result = await cloud.pushE2eEnvelope(E2E_DOC_IDS.vaultDocs, sealed);
      if (result?.ok) {
        state.docsCloud = "synced";
        writeDocsFlag(DOCS_DIRTY_LS, "");
        writeDocsFlag(DOCS_LAST_LS, String(Date.now()));
        return true;
      }
    } catch { /* ниже честный флаг ожидания */ }
    state.docsCloud = "pending";
    writeDocsFlag(DOCS_DIRTY_LS, "1");
    return false;
  }

  function splitDocsPayload(value) {
    const list = Array.isArray(value) ? value : [];
    const live = [];
    const tombstones = [];
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      if (item.deleted === true) { tombstones.push({ id: String(item.id || ""), deleted: true, updatedAt: Number(item.updatedAt) || 0 }); continue; }
      live.push(item);
    }
    return { live: live.filter(item => item.id), tombstones: tombstones.filter(item => item.id) };
  }

  async function mergeDocsWithCloud(password, cloudPayload) {
    const merged = mergeE2eRecords([...state.docs, ...state.docsTombstones], Array.isArray(cloudPayload) ? cloudPayload : []);
    state.docs = merged.live.map(normalizeDoc).filter(Boolean);
    state.docsTombstones = merged.tombstones;
    writeExpiryRadarHints(state.docs, state.cards);
    const containerData = await sealWithPassword([...merged.live, ...merged.tombstones], password);
    writeJson(VAULT_LS, containerData);
    writeVaultExpiryHints(state.docs);
    state.docsConflict = null;
    await pushDocsToCloud(merged.live, merged.tombstones);
    return true;
  }

  async function syncDocsFromCloud(password) {
    const cloud = vaultCloud();
    if (!cloud || typeof cloud.pullE2eEnvelope !== "function" || !vaultSigned(cloud)) { state.docsCloud = "local"; return; }
    let envelope = null;
    try { envelope = await cloud.pullE2eEnvelope(E2E_DOC_IDS.vaultDocs); } catch { envelope = null; }
    if (!envelope) {
      state.docsCloud = "local";
      await pushDocsToCloud(state.docs, state.docsTombstones);
      return;
    }
    const opened = await openE2eEnvelope(envelope, password);
    if (Array.isArray(opened)) { await mergeDocsWithCloud(password, opened); return; }
    /* Другой Пароль №2 в облаке: тихий баннер, облако не трогаем. */
    state.docsConflict = envelope;
    state.docsCloud = "pending";
  }

  /* Ленивая догрузка файла, пришедшего с другого устройства: тянем
     запечатанные куски, кладём шифротекст в локальную базу и расшифровываем
     уже существующим ключом из документа. */
  async function ensureCloudFile(meta) {
    const chunks = Math.trunc(Number(meta?.cloudChunks)) || 0;
    if (!chunks) return true;
    const cloud = vaultCloud();
    if (!cloud || typeof cloud.pullE2eBlob !== "function" || !vaultSigned(cloud)) return true;
    try { if (await hasEncryptedBlobRecord(meta.id)) return true; } catch { /* ниже пробуем облако */ }
    try {
      const record = await cloud.pullE2eBlob(meta.id, chunks, meta.cloudGen || "");
      if (!record) return false;
      return await writeEncryptedBlobRecord(meta.id, record);
    } catch { return false; }
  }

  async function uploadDocFile(meta) {
    const cloud = vaultCloud();
    if (!cloud || typeof cloud.pushE2eBlob !== "function" || !vaultSigned(cloud)) return 0;
    try {
      const record = await readEncryptedBlobRecord(meta.id);
      if (!record) { meta.cloudPending = true; return 0; }
      const result = await cloud.pushE2eBlob(meta.id, record);
      const chunks = result?.ok ? Math.trunc(Number(result.total ?? result.chunks)) || 0 : 0;
      if (!chunks) { meta.cloudPending = true; return 0; }
      /* v5.51: успешная загрузка снимает локальный флаг и запоминает поколение. */
      meta.cloudPending = false;
      meta.cloudChunks = chunks;
      meta.cloudGen = String(result.gen || "");
      return chunks;
    } catch {
      meta.cloudPending = true;
      return 0;
    }
  }

  /* v5.51: тихая повторная загрузка при следующем открытии сейфа, если сеть есть. */
  async function retryPendingDocFiles() {
    try { if (globalThis.navigator?.onLine === false) return 0; } catch { /* среда без navigator */ }
    const cloud = vaultCloud();
    if (!cloud || typeof cloud.pushE2eBlob !== "function" || !vaultSigned(cloud)) return 0;
    let uploaded = 0;
    for (const doc of state.docs) {
      for (const meta of doc.files || []) {
        if (!meta?.cloudPending) continue;
        const chunks = await uploadDocFile(meta);
        if (chunks) { meta.cloudChunks = chunks; uploaded += 1; }
      }
    }
    if (uploaded) {
      try { await persistDocs(state.docs); } catch { /* повторим в следующий раз */ }
    }
    return uploaded;
  }

  /* ================= v5.49 (addendum): ключи ИИ через Пароль №2 ================= */
  function readAiKeys() {
    try {
      const raw = JSON.parse(localStorage.getItem(AI_KEYS_LS) || "{}");
      return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    } catch { return {}; }
  }
  function writeAiKeys(value) {
    try { localStorage.setItem(AI_KEYS_LS, JSON.stringify(value)); return true; } catch { return false; }
  }
  /* Модуль ИИ узнаёт об обновлении, не перезапуская приложение. */
  function dispatchAiKeysUpdated() {
    try {
      if (typeof CustomEvent !== "undefined" && typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("ear:ai-keys-updated"));
      }
    } catch { /* событие не критично */ }
  }

  async function pushAiKeysToCloud(keys, password) {
    const cloud = vaultCloud();
    const pass = String(password || state.docsPassword || "");
    if (!cloud || typeof cloud.pushE2eEnvelope !== "function" || !vaultSigned(cloud)) { state.aiKeysCloud = "local"; return false; }
    /* Пароль №2 уже в памяти: повторно спрашивать его не нужно никогда. */
    if (!pass) { state.aiKeysCloud = "local"; return false; }
    try {
      const sealed = await sealE2eEnvelope({ keys: keys || {}, updatedAt: Date.now() }, pass, { headerId: "ai_keys_v1", updatedAt: Date.now() });
      const result = await cloud.pushE2eEnvelope(E2E_DOC_IDS.aiKeys, sealed);
      if (result?.ok) { state.aiKeysCloud = "synced"; state.aiKeysConflict = false; return true; }
    } catch { /* ниже честный флаг ожидания сети */ }
    state.aiKeysCloud = "pending";
    return false;
  }

  async function syncAiKeysFromCloud(password) {
    const cloud = vaultCloud();
    state.aiKeysConflict = false;
    const localKeys = readAiKeys();
    state.aiKeys = localKeys;
    if (!cloud || typeof cloud.pullE2eEnvelope !== "function" || !vaultSigned(cloud)) { state.aiKeysCloud = "local"; return; }
    let envelope = null;
    try { envelope = await cloud.pullE2eEnvelope(E2E_DOC_IDS.aiKeys); } catch { envelope = null; }
    if (!envelope) {
      /* Облако пусто: первый, у кого есть ключи, запечатывает их сам. */
      if (countAiKeyProviders(localKeys)) await pushAiKeysToCloud(localKeys, password);
      else state.aiKeysCloud = "local";
      return;
    }
    const opened = await openE2eEnvelope(envelope, password);
    const remoteKeys = opened && typeof opened === "object" && !Array.isArray(opened) && opened.keys
      && typeof opened.keys === "object" && !Array.isArray(opened.keys) ? opened.keys : null;
    if (!remoteKeys) {
      /* Другой Пароль №2 в облаке: спокойное предупреждение, облако не трогаем. */
      state.aiKeysConflict = true;
      state.aiKeysCloud = "pending";
      return;
    }
    const merged = mergeAiKeysObjects(localKeys, remoteKeys);
    state.aiKeys = merged;
    const mergedJson = JSON.stringify(merged);
    if (mergedJson !== JSON.stringify(localKeys) && writeAiKeys(merged)) dispatchAiKeysUpdated();
    if (countAiKeyProviders(merged) && mergedJson !== JSON.stringify(remoteKeys)) await pushAiKeysToCloud(merged, password);
    else state.aiKeysCloud = "synced";
  }

  /* Компактная строка статуса ключей ИИ: без паники и без открытых значений. */
  function aiKeysRow() {
    const current = state.aiKeys || readAiKeys();
    const count = countAiKeyProviders(current);
    const tone = state.aiKeysCloud === "synced" ? "synced" : state.aiKeysCloud === "pending" ? "pending" : "local";
    const box = el("div", { class: "vault-e2e-keys", "data-testid": "vault-ai-keys" });
    box.append(el("p", {
      class: "vault-e2e-pill", "data-state": tone, "data-testid": "vault-ai-keys-status",
      role: "status", text: `🔑 Ключи ИИ (E2E): ${count} пров.`
    }));
    const sync = el("button", { type: "button", class: "vault-mini vault-e2e-sync", text: "Синхронизировать ключи", "data-testid": "vault-ai-keys-sync" });
    sync.addEventListener("click", () => {
      sync.disabled = true;
      void (async () => {
        try {
          const ok = await pushAiKeysToCloud(readAiKeys(), state.docsPassword);
          notify(ok ? "Ключи ИИ отправлены в облако." : "Ключи ИИ останутся на устройстве до появления сети.");
          paint();
        } finally { sync.disabled = false; }
      })();
    });
    box.append(sync);
    if (state.aiKeysConflict) {
      box.append(el("p", { class: "vault-e2e-conflict-title", "data-testid": "vault-ai-keys-conflict", text: "В облаке сохранены ключи ИИ с другим Паролём №2" }));
    }
    return box;
  }

  /* v5.62: спокойный радар сроков — 90/30/7, без паники и без секретов. */
  function expiryRadarStrip() {
    const items = readExpiryRadarHints();
    if (!items.length) return null;
    const flat = expiryRadarFlat(classifyExpiryRadar(items, new Date()));
    if (!flat.length) return null;
    const strip = el("section", { class: "vault-radar", "data-testid": "vault-expiry-radar", "aria-label": "Сроки документов и карт" });
    strip.append(el("p", { class: "vault-radar-title", text: "Сроки рядом" }));
    for (const item of flat.slice(0, 4)) {
      const row = el("div", { class: "vault-radar-row" });
      const badge = expiryRadarBadge(item.daysUntil);
      row.append(
        el("span", { class: "vault-radar-label", text: item.label }),
        el("span", { class: "vault-radar-badge", text: badge }),
        el("span", { class: "vault-radar-date", text: formatVaultShortDate(item.expiresAt, false) })
      );
      const plan = el("button", { type: "button", class: "vault-mini vault-radar-plan", text: "В Планнер", "data-testid": "expiry-to-planner" });
      plan.addEventListener("click", () => {
        plan.disabled = true;
        const [, month, day] = item.expiresAt.split("-");
        const title = `Продлить: ${item.label} (до ${day}.${month})`;
        void import("./planner.js")
          .then(mod => (typeof mod.addQuickPlannerTask === "function"
            ? mod.addQuickPlannerTask({ title, date: localTodayISO(), tag: "Дом", sourceRef: `vault_expiry:${item.id}` })
            : null))
          .then(result => {
            if (result && result.ok) notify(result.duplicate ? "Это дело уже есть в Планнере." : "Дело добавлено в Планнер.");
            else notify("Не удалось добавить дело.");
          })
          .catch(() => notify("Не удалось добавить дело."))
          .finally(() => { plan.disabled = false; });
      });
      row.append(plan);
      strip.append(row);
    }
    return strip;
  }

  function paint() {
    /* v5.42 (AUDIT-W2): автозакрытие относится только к секретным документам. */
    idleSelect.hidden = state.tab !== "docs";
    const tabs = el("div", { class: "vault-tabs", role: "tablist", "aria-label": "Разделы сейфа" });
    for (const [id, label] of [["cards", "Скидочные карты"], ["docs", "Документы"]]) {
      const tab = el("button", { type: "button", class: "vault-tab", role: "tab", "aria-selected": String(state.tab === id), "data-testid": `vault-tab-${id}` });
      const tabIcon = createUiIcon(id === "cards" ? "vault" : "lock", 18);
      if (tabIcon) { tabIcon.classList.add("vault-tab-icon"); tab.append(tabIcon); }
      tab.append(el("span", { text: label }));
      tab.addEventListener("click", () => { state.tab = id; paint(); });
      tabs.append(tab);
    }
    const radar = expiryRadarStrip();
    if (radar) body.replaceChildren(tabs, radar);
    else body.replaceChildren(tabs);
    if (state.tab === "docs") body.append(docsView());
    else body.append(cardsView());
  }

  /* v5.49: спокойный статус E2E-канала документов. */
  function docsCloudLabel() {
    if (state.docsCloud === "synced") return `${DOCS_CLOUD_SYNCED} ${state.docs.length} док.`;
    if (state.docsCloud === "pending" || readDocsFlag(DOCS_DIRTY_LS)) return "🔒 Офлайн · ждёт сети";
    const cloud = vaultCloud();
    const signed = Boolean(cloud && vaultSigned(cloud));
    /* v5.55: прошлая E2E-синхронизация при живом входе — это облако, не «локально». */
    if (signed && readDocsFlag(DOCS_LAST_LS)) return `${DOCS_CLOUD_SYNCED} ${state.docs.length} док.`;
    return "🔒 Только локально";
  }

  function docsCloudPill() {
    const label = docsCloudLabel();
    const tone = label.startsWith(DOCS_CLOUD_SYNCED) ? "synced" : label.includes("Офлайн") ? "pending" : "local";
    return el("p", { class: "vault-e2e-pill", "data-state": tone, "data-testid": "vault-docs-cloud", role: "status", text: label });
  }

  /* Другой Пароль №2 в облаке: без паники и без перезаписи. */
  function docsConflictBanner() {
    if (!state.docsConflict) return null;
    const box = el("div", { class: "vault-e2e-conflict", "data-testid": "vault-docs-conflict" });
    box.append(el("p", { class: "vault-e2e-conflict-title", text: "В облаке сохранён сейф документов с другим Паролем №2" }));
    const input = el("input", { type: "password", placeholder: "Пароль №2 из облака", "aria-label": "Пароль облачного сейфа документов", "data-testid": "vault-docs-conflict-pass", autocomplete: "off" });
    input.setAttribute("inputmode", "numeric");
    const row = el("div", { class: "vault-actions" });
    const merge = el("button", { type: "button", class: "vault-primary", text: "Объединить", "data-testid": "vault-docs-conflict-merge" });
    const replace = el("button", { type: "button", class: "vault-mini", text: "Заменить облако текущей копией", "data-testid": "vault-docs-conflict-replace" });
    const fail = el("p", { class: "vault-error", hidden: true });
    merge.addEventListener("click", () => {
      const cloudPassword = input.value || "";
      if (!cloudPassword) { fail.textContent = "Введите пароль облачного сейфа."; fail.hidden = false; return; }
      merge.disabled = true;
      void (async () => {
        try {
          const envelope = state.docsConflict;
          const openedCloud = envelope ? await openE2eEnvelope(envelope, cloudPassword) : null;
          if (!Array.isArray(openedCloud)) { fail.textContent = "Неверный пароль облачного сейфа."; fail.hidden = false; return; }
          await mergeDocsWithCloud(state.docsPassword, openedCloud);
          input.value = "";
          paint();
          notify("Сейфы документов объединены.");
        } finally { merge.disabled = false; }
      })();
    });
    replace.addEventListener("click", () => {
      replace.disabled = true;
      void (async () => {
        try {
          state.docsConflict = null;
          const pushed = await pushDocsToCloud(state.docs, state.docsTombstones);
          paint();
          notify(pushed ? "Облако заменено текущей копией." : "Отправим, когда появится сеть.");
        } finally { replace.disabled = false; }
      })();
    });
    row.append(merge, replace);
    box.append(input, row, fail);
    return box;
  }

  function docsView() {
    const wrap = el("div", { class: "vault-panel" });
    /* v5.49: документы уходят в облако только запечатанными Паролем №2. */
    wrap.append(el("p", { class: "vault-hint", text: "Документы шифруются Паролем №2 на этом устройстве. Фото до 1 МБ уходят в облако оригиналом, крупнее — мягко сжимаются; в ИИ не уходит ничего." }));
    wrap.append(docsCloudPill());
    if (!state.docsUnlocked) {
      const open = el("button", { type: "button", class: "vault-primary", text: readJson(VAULT_LS, null) ? "🔓 Открыть сейф · Пароль №2" : "🔒 Задать Пароль №2", "data-testid": "vault-unlock" });
      open.addEventListener("click", openUnlockDialog);
      wrap.append(open);
      return wrap;
    }
    const add = el("button", { type: "button", class: "vault-primary", text: "＋ Документ", "data-testid": "vault-add-doc" });
    add.addEventListener("click", () => openDocDialog(null));
    wrap.append(add);
    const conflictBox = docsConflictBanner();
    if (conflictBox) wrap.append(conflictBox);
    /* v5.49 (addendum): ключи ИИ — одна спокойная строка внутри открытого сейфа. */
    wrap.append(aiKeysRow());
    const list = el("div", { class: "vault-list", "data-testid": "vault-docs" });
    if (!state.docs.length) list.append(el("p", { class: "vault-empty", text: "Сейф пуст. Добавьте первый документ." }));
    for (const doc of sortByExpiry(state.docs)) {
      const card = el("article", { class: "vault-card" });
      card.append(el("h3", { class: "vault-card-title", text: doc.title }));
      if (doc.number) card.append(el("p", { class: "vault-mono", text: doc.number }));
      if (doc.expires) {
        const days = daysUntilExpiry(doc.expires);
        const remindAt = computeDocRemindDate(doc);
        const remindDue = doc.remindMode !== "off" && Boolean(remindAt) && localTodayISO() >= remindAt;
        card.append(el("p", { class: `vault-expiry${remindDue ? " vault-expiry-warn" : ""}`, text: `${doc.expires} · ${expiryLabel(days)}` }));
      }
      const remindMeta = doc.remindMode === "off"
        ? "Без напоминания"
        : doc.remindMode === "date" && isIsoDate(doc.remindDate)
          ? `Напомнить ${formatVaultShortDate(doc.remindDate, false)}`
          : Number(doc.remindDays) !== VAULT_EXPIRY_WARN_DAYS ? `Напомнить за ${normalizeRemindDays(doc.remindDays)} дн.` : "";
      if (remindMeta) card.append(el("p", { class: "vault-remind-meta", text: remindMeta }));
      if (doc.note) card.append(el("p", { class: "vault-note", text: doc.note }));
      if (doc.files?.length) {
        const fileList = el("div", { class: "vault-files", "data-testid": "vault-doc-files" });
        for (const meta of doc.files) {
          const open = el("button", { type: "button", class: "vault-file-chip", text: `${meta.kind === "pdf" ? "PDF" : "Фото"} · ${meta.name}`, "aria-label": `Открыть ${meta.name}` });
          open.addEventListener("click", () => { void openViewer(meta, doc); });
          fileList.append(open);
          if (meta.cloudPending) {
            const pending = el("div", { class: "vault-cloud-pending", "data-testid": "vault-cloud-pending" });
            pending.append(el("span", { class: "vault-cloud-pending-text", text: "Сохранено локально · не загружено в облако" }));
            const retry = el("button", { type: "button", class: "vault-mini vault-retry-upload", text: "Повторить загрузку", "aria-label": `Повторить загрузку ${meta.name}` });
            retry.style.minHeight = "44px";
            retry.addEventListener("click", () => {
              retry.disabled = true;
              void (async () => {
                const chunks = await uploadDocFile(meta);
                if (!chunks) { notify("Пока не удалось загрузить файл. Повторим при следующем открытии сейфа."); retry.disabled = false; return; }
                meta.cloudChunks = chunks;
                try { await persistDocs(state.docs); } catch { /* локальная копия уже на месте */ }
                paint();
                notify("Файл загружен в облако.");
              })();
            });
            pending.append(retry);
            fileList.append(pending);
          }
        }
        card.append(fileList);
      }
      const actions = el("div", { class: "vault-actions" });
      const edit = el("button", { type: "button", class: "vault-mini", text: "Изменить" });
      edit.addEventListener("click", () => openDocDialog(doc));
      const remove = el("button", { type: "button", class: "vault-mini", text: "Удалить" });
      remove.addEventListener("click", () => {
        void (async () => {
          /* v5.49: надгробие, иначе облачная копия воскресит документ. */
          state.docsTombstones = [...state.docsTombstones.filter(item => item.id !== doc.id), { id: doc.id, deleted: true, updatedAt: Date.now() }];
          if (await persistDocs(state.docs.filter(item => item.id !== doc.id))) {
            const cloud = vaultCloud();
            const online = cloud && typeof cloud.deleteE2eBlob === "function" && vaultSigned(cloud);
            for (const file of doc.files || []) {
              try { await deleteEncryptedFile(file.id); } catch { /* файл уже удалён */ }
              if (online) { try { await cloud.deleteE2eBlob(file.id, Math.trunc(Number(file.cloudChunks)) || 0, file.cloudGen || ""); } catch { /* недоступно */ } }
            }
            paint(); notify("Документ удалён.");
          }
        })();
      });
      actions.append(edit, remove);
      card.append(actions);
      list.append(card);
    }
    wrap.append(list);
    return wrap;
  }

  function formatCardLabel(format) {
    return ({ ean13: "EAN-13", ean8: "EAN-8", code128: "Code 128", qr: "QR", text: "Текст" })[format] || "Code 128";
  }

  function cardMask(code) {
    const value = String(code || "").replace(/\s+/g, "");
    return `•••• ${value.slice(-4) || "····"}`;
  }

  /* v5.50: «На кассе» на телефоне. Полноэкранный лист в три ряда:
     верхняя панель (название + ✕ 44×44), центр (белая карточка со сканом), низ (Wake Lock + «Закрыть»).
     UA-умолчания <dialog> перекрыты в CSS (.vault-checkout-pass), разметка — только createElement. */
  function buildScanCode(card) {
    const svg = buildBarcodeSvg(card.code, card.format);
    /* v5.50: код никогда не растягивается и не уезжает вбок — пропорции держит meet. */
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    if (!svg.getAttribute("viewBox")) svg.setAttribute("viewBox", "0 0 100 60");
    return svg;
  }

  async function openCheckoutPass(card) {
    const dialog = el("dialog", { class: "vault-dialog vault-checkout-pass", "aria-label": `Карта: ${card.title}`, "data-testid": "vault-checkout-pass" });
    const bar = el("div", { class: "vault-checkout-bar" });
    const title = el("h2", { class: "vault-checkout-title", text: card.title });
    const close = el("button", { type: "button", class: "vault-checkout-close", text: "✕", "aria-label": "Закрыть карту", "data-testid": "vault-checkout-close" });
    close.addEventListener("click", () => dialog.close());
    bar.append(title, close);

    const stage = el("div", { class: "vault-checkout-stage" });
    const scan = el("div", { class: "vault-scan-card", "data-testid": "vault-scan-card" });
    const codeView = el("div", { class: "vault-scan-code" });
    codeView.append(el("span", { class: "vault-scan-kicker", text: formatCardLabel(card.format) }));
    const plate = el("div", { class: "vault-scan-plate", "data-testid": "vault-scan-plate" }, buildScanCode(card));
    const number = el("p", { class: "vault-scan-number", "data-testid": "vault-scan-number", text: String(card.code || "").replace(/(.{4})/g, "$1 ").trim() });
    codeView.append(plate, number);
    /* v5.87: вектор по умолчанию; вырезанный оригинал — по отдельной кнопке. */
    if (card.format === "qr" && cleanQrPhoto(card.qrPhoto)) {
      const vector = plate.firstElementChild;
      const original = el("img", { class: "vault-qr-original", src: card.qrPhoto, alt: `QR с фото карты ${card.title}` });
      const switcher = el("button", { type: "button", class: "vault-mini vault-qr-original-toggle", text: "Оригинал с фото", "aria-pressed": "false", "data-testid": "vault-qr-original-toggle" });
      switcher.addEventListener("click", event => {
        event.stopPropagation();
        const showOriginal = switcher.getAttribute("aria-pressed") !== "true";
        switcher.setAttribute("aria-pressed", String(showOriginal));
        switcher.textContent = showOriginal ? "Векторный QR" : "Оригинал с фото";
        plate.replaceChildren(showOriginal ? original : vector);
      });
      /* Клавиши на кнопке не должны заодно переворачивать всю карту. */
      switcher.addEventListener("keydown", event => event.stopPropagation());
      codeView.append(switcher);
    }
    if (card.note) codeView.append(el("p", { class: "vault-scan-holder", text: card.note }));
    scan.append(codeView);

    /* v5.42/v5.55: фото карты — локально, с освобождением blob и тихим переключением. */
    let photoUrl = "";
    let photoImg = null;
    if (card.photo) {
      try {
        const record = await getCardImage(card.id);
        if (record?.bytes) {
          photoUrl = makeUrl(record.bytes, record.mime || "image/jpeg");
          photoImg = el("img", { class: "vault-scan-photo", src: photoUrl, alt: `Фото карты ${card.title}`, hidden: true });
          scan.append(photoImg);
        }
      } catch { /* без фото карта всё равно работает */ }
    }
    let modeToggle = null;
    if (photoImg) {
      const hint = el("p", { class: "vault-scan-flip-hint", "data-testid": "vault-scan-hint", text: "Нажмите на карту — оригинал" });
      scan.append(hint);
      scan.classList.add("is-flippable");
      scan.setAttribute("role", "button");
      scan.setAttribute("tabindex", "0");
      scan.setAttribute("aria-label", "Переключить штрихкод и оригинал");
      const codeMode = el("button", { type: "button", class: "vault-card-mode-btn is-active", "data-testid": "vault-card-mode-code", text: "Код", "aria-pressed": "true" });
      const photoMode = el("button", { type: "button", class: "vault-card-mode-btn", "data-testid": "vault-card-mode-photo", text: "Оригинал", "aria-pressed": "false" });
      modeToggle = el("div", {
        class: "vault-card-mode-toggle",
        "data-testid": "vault-card-mode-toggle",
        role: "group",
        "aria-label": "Показать код или оригинал карты"
      }, codeMode, photoMode);
      let showingPhoto = false;
      const applyMode = showPhoto => {
        showingPhoto = showPhoto;
        scan.classList.toggle("is-photo", showingPhoto);
        codeView.hidden = showingPhoto;
        photoImg.hidden = !showingPhoto;
        hint.textContent = showingPhoto ? "Нажмите на карту — штрихкод" : "Нажмите на карту — оригинал";
        codeMode.classList.toggle("is-active", !showingPhoto);
        photoMode.classList.toggle("is-active", showingPhoto);
        codeMode.setAttribute("aria-pressed", String(!showingPhoto));
        photoMode.setAttribute("aria-pressed", String(showingPhoto));
      };
      const flip = () => applyMode(!showingPhoto);
      codeMode.addEventListener("click", () => applyMode(false));
      photoMode.addEventListener("click", () => applyMode(true));
      scan.addEventListener("click", flip);
      scan.addEventListener("keydown", event => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        flip();
      });
    }
    stage.append(scan);
    if (modeToggle) stage.append(modeToggle);

    const tools = el("div", { class: "vault-checkout-tools" });
    const edit = el("button", { type: "button", class: "vault-mini", text: "Изменить", "data-testid": "vault-pass-edit" });
    edit.addEventListener("click", () => { dialog.close(); openCardDialog(card); });
    const remove = el("button", { type: "button", class: "vault-mini", text: "Удалить", "data-testid": "vault-pass-delete" });
    remove.addEventListener("click", () => {
      dialog.close();
      void deleteCardImage(card.id);
      recordCardTombstone(card.id);
      saveCards(state.cards.filter(entry => entry.id !== card.id));
      notify("Карта удалена.");
    });
    tools.append(edit, remove);
    stage.append(tools);

    const foot = el("div", { class: "vault-checkout-foot" });
    const wakeCaption = el("p", { class: "vault-cashier-caption", "data-testid": "vault-cashier-wake", text: "Экран не гаснет", hidden: true });
    const done = el("button", { type: "button", class: "vault-primary vault-checkout-done", text: "Закрыть", "data-testid": "vault-checkout-done" });
    done.addEventListener("click", () => dialog.close());
    foot.append(wakeCaption, done);

    dialog.append(bar, stage, foot);
    /* v5.50: касса живёт прямо в body — полноэкранный fixed не зависит от трансформаций предков. */
    document.body.append(dialog);
    openViewers.add(dialog);
    attachCashierWake(dialog, wakeCaption);
    dialog.addEventListener("close", () => {
      openViewers.delete(dialog);
      if (photoUrl) revokeUrl(photoUrl);
      dialog.remove();
    });
    dialog.showModal();
  }

  function cardsView() {
    const wrap = el("div", { class: "vault-panel" });
    wrap.append(el("p", { class: "vault-hint", "data-testid": "vault-cards-sync-note", text: "Карты магазинов синхронизируются с вашим аккаунтом (название, номер и штрихкод). Пароль не нужен — покажите штрихкод на кассе." }));
    const search = el("input", { type: "search", class: "vault-card-search", placeholder: "Поиск карты по названию", "aria-label": "Поиск карты по названию", "data-testid": "vault-card-search", autocomplete: "off" });
    wrap.append(search);
    const add = el("button", { type: "button", class: "vault-primary", text: "＋ Карта", "data-testid": "vault-add-card" });
    add.addEventListener("click", () => openCardDialog(null));
    wrap.append(add);
    const list = el("div", { class: "vault-list", "data-testid": "vault-cards" });
    const draw = () => {
      const q = String(search.value || "").trim().toLowerCase();
      const cards = sortByExpiry(state.cards).filter(card => !q || `${card.title} ${card.code} ${card.note}`.toLowerCase().includes(q));
      list.replaceChildren();
      if (!cards.length) {
        list.append(el("p", { class: "vault-empty", text: state.cards.length ? "Поиск ничего не нашёл." : "Пока нет карт. Добавьте номер — штрихкод соберётся сам." }));
        return;
      }
      const stack = el("div", { class: "vault-wallet-stack", "data-testid": "vault-wallet-stack" });
      cards.forEach((card, index) => {
        const item = el("button", { type: "button", class: "vault-wallet-card", "data-testid": "vault-wallet-card", "data-card-id": card.id });
        item.style.setProperty("--wallet-index", String(index));
        item.style.setProperty("--wallet-color", card.color || "#4d5565");
        item.style.setProperty("--wallet-accent", card.accentColor || "#d8b46a");
        const brand = el("span", { class: "vault-wallet-brand", "aria-hidden": "true", text: String(card.title || "?").trim().charAt(0).toUpperCase() });
        const body = el("span", { class: "vault-wallet-body" });
        body.append(
          el("strong", { class: "vault-wallet-title", text: card.title }),
          el("span", { class: "vault-wallet-meta", text: `${formatCardLabel(card.format)} · ${cardMask(card.code)}` })
        );
        if (card.expires) body.append(el("span", { class: "vault-wallet-expiry", text: `до ${card.expires}` }));
        item.append(brand, body, el("span", { class: "vault-wallet-chevron", text: "›", "aria-hidden": "true" }));
        item.addEventListener("click", () => { void openCheckoutPass(card); });
        stack.append(item);
      });
      list.append(stack);
    };
    search.addEventListener("input", draw);
    draw();
    wrap.append(list);
    return wrap;
  }

  function openUnlockDialog() {
    const hasVault = Boolean(readJson(VAULT_LS, null));
    const dialog = el("dialog", { class: "vault-dialog", "aria-label": "Сейф документов" });
    const headRow = el("div", { class: "sheet-heading" });
    const close = el("button", { type: "button", text: "Закрыть" });
    close.addEventListener("click", () => dialog.close());
    headRow.append(el("h2", { text: "Сейф документов" }), close);
    const passInput = el("input", { type: "password", placeholder: "Пароль №2", "aria-label": "Пароль сейфа", "data-testid": "vault-pass", autocomplete: "new-password" });
    const repeat = hasVault ? null : el("input", { type: "password", placeholder: "Повторите пароль", "aria-label": "Повтор пароля", "data-testid": "vault-pass-repeat", autocomplete: "new-password" });
    /* v5.20: Пароль №2 — цифровая клавиатура; ключ и шифрование без изменений. */
    for (const input of [passInput, repeat]) {
      if (!input) continue;
      input.setAttribute("inputmode", "numeric");
      input.setAttribute("pattern", "[0-9]*");
      input.setAttribute("autocomplete", "off");
    }
    const error = el("p", { class: "vault-error", hidden: true });
    /* v5.49: сейф мог быть создан на другом устройстве. Тогда локального
       контейнера нет, а в облаке лежит запечатанный сейф — предлагаем его
       открыть существующим Паролем №2 и не заводим новый пустой. */
    let cloudOnlyEnvelope = null;
    const hint = el("p", { class: "vault-hint", text: "Пароль №2 не связан с Паролем №1 из Заметок. Восстановить его нельзя." });
    if (!hasVault) {
      void (async () => {
        const cloud = vaultCloud();
        if (!cloud || typeof cloud.pullE2eEnvelope !== "function" || !vaultSigned(cloud)) return;
        try {
          const envelope = await cloud.pullE2eEnvelope(E2E_DOC_IDS.vaultDocs);
          if (envelope) {
            cloudOnlyEnvelope = envelope;
            hint.textContent = "Найден зашифрованный сейф документов в облаке · введите ваш существующий Пароль №2";
            hint.dataset.cloud = "found";
            passInput.placeholder = "Существующий Пароль №2";
            submit.textContent = "Открыть сейф из облака";
          }
        } catch { /* нет сети — обычный локальный сценарий */ }
      })();
    }
    const meter = el("div", { class: "vault-strength", "data-level": "0", role: "status", "aria-live": "polite", hidden: hasVault }, el("span", { class: "vault-strength-bar" }), el("span", { class: "vault-strength-label" }));
    if (!hasVault) {
      passInput.addEventListener("input", () => {
        const result = passwordStrength(passInput.value);
        meter.dataset.level = String(result.level);
        meter.querySelector(".vault-strength-label").textContent = result.label ? `Пароль: ${result.label}` : "";
      });
    }
    const submit = el("button", { type: "button", class: "vault-primary", text: hasVault ? "Открыть" : "Задать Пароль №2", "data-testid": "vault-unlock-submit" });
    submit.addEventListener("click", () => {
      const password = passInput.value || "";
      /* Минимум 8 символов — только при создании: уже созданные сейфы с короткими паролями продолжают открываться. */
      if (!hasVault && !cloudOnlyEnvelope && password.length < MIN_VAULT_PASSWORD) { error.textContent = `Пароль должен быть не короче ${MIN_VAULT_PASSWORD} символов.`; error.hidden = false; return; }
      if (hasVault && !password) { error.textContent = "Введите пароль."; error.hidden = false; return; }
      if (!hasVault && repeat && repeat.value !== password) { error.textContent = "Пароли не совпадают."; error.hidden = false; return; }
      submit.disabled = true;
      void (async () => {
        try {
          if (!hasVault && cloudOnlyEnvelope) {
            const openedCloud = await openE2eEnvelope(cloudOnlyEnvelope, password);
            if (!Array.isArray(openedCloud)) { error.textContent = "Неверный пароль облачного сейфа."; error.hidden = false; return; }
            const split = splitDocsPayload(openedCloud);
            const created = await sealWithPassword([...split.live, ...split.tombstones], password);
            if (!writeJson(VAULT_LS, created)) { error.textContent = "Не удалось сохранить сейф."; error.hidden = false; return; }
            state.docsUnlocked = true; state.docsPassword = password;
            state.docs = split.live.map(normalizeDoc).filter(Boolean);
            state.docsTombstones = split.tombstones;
            state.docsCloud = "synced";
            writeVaultExpiryHints(state.docs);
            /* v5.49 (addendum): ключи ИИ тянем тем же Паролём №2. */
            await syncAiKeysFromCloud(password);
            dialog.close(); paint(); notify("Сейф документов открыт из облака.");
            return;
          }
          if (!hasVault) {
            const created = await sealWithPassword([], password);
            if (!writeJson(VAULT_LS, created)) { error.textContent = "Не удалось создать сейф."; error.hidden = false; return; }
            state.docsUnlocked = true; state.docsPassword = password; state.docs = [];
            writeVaultExpiryHints(state.docs);
            /* v5.49 (addendum): новый сейф сразу подхватывает облачные ключи ИИ. */
            await syncAiKeysFromCloud(password);
            dialog.close(); paint(); notify("Сейф документов создан.");
            return;
          }
          const opened = await openSealed(readJson(VAULT_LS, null), password);
          if (!Array.isArray(opened)) { error.textContent = "Неверный пароль."; error.hidden = false; return; }
          const split = splitDocsPayload(opened);
          state.docsUnlocked = true; state.docsPassword = password;
          state.docs = split.live.map(normalizeDoc).filter(Boolean);
          state.docsTombstones = split.tombstones;
          writeVaultExpiryHints(state.docs);
          /* v5.49: тянем облачную копию тем же Паролем №2 и сливаем по updatedAt. */
          await syncDocsFromCloud(password);
          /* v5.51: если прошлая загрузка файла не дошла до облака — пробуем снова. */
          await retryPendingDocFiles();
          /* v5.49 (addendum): ключи ИИ — тем же Паролём №2, без второго вопроса. */
          await syncAiKeysFromCloud(password);
          dialog.close(); paint(); notify("Сейф открыт.");
        } finally { submit.disabled = false; }
      })();
    });
    dialog.append(headRow, hint, passInput);
    if (repeat) dialog.append(repeat);
    dialog.append(meter, error, submit);
    root.append(dialog);
    /* v5.13 (C-02): пароль не остаётся в DOM после закрытия диалога. */
    dialog.addEventListener("close", () => {
      try { passInput.value = ""; if (repeat) repeat.value = ""; } catch { /* поле уже удалено */ }
      dialog.remove();
    });
    dialog.showModal();
    setTimeout(() => passInput.focus({ preventScroll: true }), 40);
  }

  function canvasBlob(canvas, type = "image/jpeg", quality = 0.9) {
    return new Promise((resolve, reject) => {
      if (typeof canvas.toBlob !== "function") { reject(new Error("Canvas недоступен.")); return; }
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Не удалось обработать фото.")), type, quality);
    });
  }

  function loadImageElement(src) {
    return new Promise((resolve, reject) => {
      const image = el("img", { alt: "" });
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Не удалось открыть фото."));
      image.src = src;
    });
  }

  function openCropDialog(source, { title = "Обрезка фото", onApply = null } = {}) {
    return new Promise(resolve => {
      const dialog = el("dialog", { class: "vault-dialog vault-crop-dialog", "aria-label": title, "data-testid": "vault-crop-dialog" });
      const headRow = el("div", { class: "sheet-heading" });
      const close = el("button", { type: "button", text: "Закрыть" });
      headRow.append(el("h2", { text: title }), close);
      const stage = el("div", { class: "vault-crop-stage", "data-testid": "vault-crop-stage" });
      const image = el("img", { class: "vault-crop-img", alt: "Фото для обрезки" });
      const box = el("div", { class: "vault-crop-box" });
      const mask = el("div", { class: "vault-crop-mask", "aria-hidden": "true" });
      const dims = el("p", { class: "vault-hint vault-crop-dims", "data-testid": "vault-crop-dims" });
      const handles = ["nw", "ne", "sw", "se"].map(corner => {
        const handle = el("button", { type: "button", class: `vault-crop-handle is-${corner}`, "data-corner": corner, "aria-label": `Угол ${corner}` });
        box.append(handle);
        return handle;
      });
      stage.append(image, mask, box);
      const controls = el("div", { class: "vault-actions vault-crop-actions" });
      const rotate = el("button", { type: "button", class: "vault-mini", text: "Повернуть 90°", "data-testid": "vault-crop-rotate" });
      const cancel = el("button", { type: "button", class: "vault-mini", text: "Отмена", "data-testid": "vault-crop-cancel" });
      const apply = el("button", { type: "button", class: "vault-primary", text: "Применить", "data-testid": "vault-crop-apply" });
      controls.append(rotate, cancel, apply);
      dialog.append(headRow, stage, dims, controls);
      const owned = new Set();
      const remember = url => { if (url) { owned.add(url); } return url; };
      let currentUrl = typeof source === "string" ? source : remember(makeUrl(source, source?.type || "image/jpeg"));
      const crop = { x: 0.06, y: 0.06, w: 0.88, h: 0.88 };
      let drag = null;
      let rotation = 0;

      const renderBox = () => {
        const width = image.naturalWidth || image.width || 1;
        const height = image.naturalHeight || image.height || 1;
        box.style.left = `${crop.x * 100}%`;
        box.style.top = `${crop.y * 100}%`;
        box.style.width = `${crop.w * 100}%`;
        box.style.height = `${crop.h * 100}%`;
        dims.textContent = `${Math.round(crop.w * width)} × ${Math.round(crop.h * height)} px`;
      };
      const reset = async () => {
        image.src = currentUrl;
        try { await image.decode?.(); } catch { /* decode необязателен */ }
        crop.x = 0.06; crop.y = 0.06; crop.w = 0.88; crop.h = 0.88;
        renderBox();
      };
      for (const handle of handles) {
        handle.addEventListener("pointerdown", event => {
          event.preventDefault();
          event.stopPropagation();
          const rect = stage.getBoundingClientRect();
          drag = { corner: handle.dataset.corner, startX: event.clientX, startY: event.clientY, rect, base: { ...crop } };
          try { handle.setPointerCapture?.(event.pointerId); } catch { /* захват необязателен */ }
        });
      }
      const onMove = event => {
        if (!drag || !drag.rect.width || !drag.rect.height) return;
        const dx = (event.clientX - drag.startX) / drag.rect.width;
        const dy = (event.clientY - drag.startY) / drag.rect.height;
        let left = drag.base.x;
        let top = drag.base.y;
        let right = drag.base.x + drag.base.w;
        let bottom = drag.base.y + drag.base.h;
        const min = 0.04;
        if (drag.corner.includes("w")) left = Math.min(right - min, Math.max(0, left + dx));
        if (drag.corner.includes("e")) right = Math.max(left + min, Math.min(1, right + dx));
        if (drag.corner.includes("n")) top = Math.min(bottom - min, Math.max(0, top + dy));
        if (drag.corner.includes("s")) bottom = Math.max(top + min, Math.min(1, bottom + dy));
        crop.x = left; crop.y = top; crop.w = right - left; crop.h = bottom - top;
        renderBox();
      };
      const onUp = () => { drag = null; };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);

      rotate.addEventListener("click", () => {
        void (async () => {
          try {
            const width = image.naturalWidth || image.width;
            const height = image.naturalHeight || image.height;
            const canvas = document.createElement("canvas");
            canvas.width = height; canvas.height = width;
            const context = canvas.getContext("2d");
            if (!context) return;
            context.translate(height / 2, width / 2);
            context.rotate(Math.PI / 2);
            context.drawImage(image, -width / 2, -height / 2);
            const blob = await canvasBlob(canvas, "image/jpeg", 0.92);
            currentUrl = remember(makeUrl(blob, blob.type || "image/jpeg"));
            rotation = (rotation + 90) % 360;
            await reset();
            apply.dataset.rotation = String(rotation);
          } catch (failure) {
            dims.textContent = String(failure?.message || "Не удалось повернуть фото.");
          }
        })();
      });
      apply.addEventListener("click", () => {
        void (async () => {
          try {
            const width = image.naturalWidth || image.width;
            const height = image.naturalHeight || image.height;
            const safe = clampCropRect({ x: crop.x * width, y: crop.y * height, w: crop.w * width, h: crop.h * height }, width, height);
            const canvas = document.createElement("canvas");
            canvas.width = safe.w; canvas.height = safe.h;
            const context = canvas.getContext("2d");
            if (!context) throw new Error("Canvas недоступен.");
            context.drawImage(image, safe.x, safe.y, safe.w, safe.h, 0, 0, safe.w, safe.h);
            const blob = await canvasBlob(canvas, "image/jpeg", 0.92);
            if (typeof onApply === "function") await onApply(blob, { width: safe.w, height: safe.h, rotation });
            apply.dataset.applied = "true";
            dialog.close();
          } catch (failure) {
            dims.textContent = String(failure?.message || "Не удалось обрезать фото.");
          }
        })();
      });
      cancel.addEventListener("click", () => dialog.close());
      close.addEventListener("click", () => dialog.close());
      const cleanup = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
        /* v5.42 (AUDIT-W2): ссылки обрезки идут через общий реестр blob-ссылок. */
        for (const item of [...owned]) { owned.delete(item); revokeUrl(item); }
        openViewers.delete(dialog);
        dialog.remove();
        resolve({ cropped: Boolean(apply.dataset.applied) });
      };
      dialog.addEventListener("close", cleanup);
      root.append(dialog);
      openViewers.add(dialog);
      dialog.showModal();
      image.addEventListener("load", renderBox, { once: true });
      image.src = currentUrl;
      setTimeout(renderBox, 20);
    });
  }

  function openDocDialog(existing) {
    const dialog = el("dialog", { class: "vault-dialog", "aria-label": "Документ" });
    docGuardCount += 1;
    const headRow = el("div", { class: "sheet-heading" });
    const close = el("button", { type: "button", text: "Закрыть" });
    close.addEventListener("click", () => dialog.close());
    headRow.append(el("h2", { text: existing ? "Изменить документ" : "Новый документ" }), close);
    const title = el("input", { type: "text", placeholder: "Например, медстраховка", "aria-label": "Название документа", "data-testid": "vault-doc-title", value: existing?.title || "" });
    const number = el("input", { type: "text", placeholder: "Номер или серия", "aria-label": "Номер или серия", "data-testid": "vault-doc-number", value: existing?.number || "" });
    const expires = el("input", { type: "date", "aria-label": "Действует до", "data-testid": "vault-doc-expires", value: existing?.expires || "" });
    const note = el("textarea", { rows: 3, placeholder: "Заметка", "aria-label": "Заметка", "data-testid": "vault-doc-note" });
    note.value = existing?.note || "";
    /* v5.36: свой график напоминания для каждого документа. */
    const remindState = {
      mode: existing?.remindMode || "days",
      days: normalizeRemindDays(existing?.remindDays ?? VAULT_EXPIRY_WARN_DAYS),
      date: existing?.remindDate || ""
    };
    const remindChips = el("div", { class: "vault-remind-chips", role: "group", "aria-label": "Напомнить заранее" });
    const remindDateInput = el("input", { type: "date", class: "vault-remind-date", "aria-label": "Дата напоминания", "data-testid": "vault-remind-date", value: remindState.date });
    const remindHelp = el("p", { class: "vault-remind-help", "data-testid": "vault-remind-helper" });
    const remindIcs = el("button", { type: "button", class: "vault-mini vault-remind-ics", text: "В календарь (.ics)", "data-testid": "vault-remind-ics", hidden: true });
    const remindSection = el("section", { class: "vault-remind", "aria-label": "Напомнить" },
      el("span", { class: "vault-label", text: "Напомнить" }), remindChips, remindDateInput, remindHelp, remindIcs);
    const remindDraft = () => ({
      expires: expires.value, remindMode: remindState.mode,
      remindDays: remindState.days, remindDate: remindState.date
    });
    const remindChipButtons = [];
    const addRemindChip = (label, testId, isActive, select) => {
      const chip = el("button", { type: "button", class: "vault-remind-chip", text: label, "data-testid": testId, "aria-pressed": "false" });
      chip.addEventListener("click", () => { select(); refreshRemind(); });
      remindChipButtons.push({ chip, isActive });
      remindChips.append(chip);
    };
    for (const days of VAULT_REMIND_PRESETS) {
      addRemindChip(`${days} дн.`, `vault-remind-chip-${days}`,
        () => remindState.mode === "days" && remindState.days === days,
        () => { remindState.mode = "days"; remindState.days = days; });
    }
    addRemindChip("Своя дата", "vault-remind-custom",
      () => remindState.mode === "date",
      () => {
        remindState.mode = "date";
        if (!isIsoDate(remindState.date)) {
          const fallback = computeDocRemindDate({ expires: expires.value, remindMode: "days", remindDays: VAULT_EXPIRY_WARN_DAYS });
          remindState.date = isIsoDate(fallback) ? fallback : "";
        }
      });
    addRemindChip("Выкл", "vault-remind-off",
      () => remindState.mode === "off",
      () => { remindState.mode = "off"; });
    function refreshRemind() {
      remindDateInput.value = remindState.date;
      remindDateInput.hidden = remindState.mode !== "date";
      for (const item of remindChipButtons) {
        const active = Boolean(item.isActive());
        item.chip.classList.toggle("is-active", active);
        item.chip.setAttribute("aria-pressed", String(active));
      }
      const remindDate = computeDocRemindDate(remindDraft());
      const off = remindState.mode === "off" || !isIsoDate(remindDate);
      remindHelp.textContent = off ? "Напоминание выключено" : `Напомнит: ${formatVaultShortDate(remindDate)}`;
      remindIcs.hidden = off;
    }
    remindDateInput.addEventListener("change", () => { remindState.date = remindDateInput.value || ""; refreshRemind(); });
    expires.addEventListener("change", refreshRemind);
    remindIcs.addEventListener("click", () => {
      const date = computeDocRemindDate(remindDraft());
      const body = buildDocReminderIcs(remindDraft());
      if (!isIsoDate(date) || !body) return;
      const blob = new Blob([body], { type: "text/calendar;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = el("a", { href: url, download: `monolith-vault-reminder-${date}.ics` });
      root.append(link);
      link.click();
      link.remove();
      /* v5.42 (AUDIT-W2): 10 секунд — Safari не успевал забрать файл за 0 мс. */
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch { /* уже освобождён */ } }, 10000);
    });
    /* v4.6: фото и PDF. Шифруются на устройстве до записи в IndexedDB. */
    let keptFiles = [...(existing?.files || [])];
    const pendingFiles = [];
    const filesBox = el("div", { class: "vault-files", "data-testid": "vault-doc-filelist" });
    const drawFiles = () => {
      filesBox.replaceChildren();
      const rows = [...keptFiles.map(meta => ({ meta })), ...pendingFiles.map(file => ({ file }))];
      if (!rows.length) { filesBox.append(el("p", { class: "vault-hint", text: "Файлы не добавлены." })); return; }
      for (const row of rows) {
        const name = row.meta ? row.meta.name : row.file.name;
        const chip = el("span", { class: "vault-file-row" }, el("span", { class: "vault-file-name", text: name }));
        const drop = el("button", { type: "button", class: "vault-mini", text: "Убрать", "aria-label": `Убрать ${name}` });
        drop.addEventListener("click", () => {
          if (row.meta) keptFiles = keptFiles.filter(item => item.id !== row.meta.id);
          else pendingFiles.splice(pendingFiles.indexOf(row.file), 1);
          drawFiles();
        });
        chip.append(drop);
        const isImage = !row.meta && /^image\//i.test(row.file.type || "");
        if (isImage) {
          const cropBtn = el("button", { type: "button", class: "vault-mini", text: "Обрезать", "data-testid": "vault-doc-crop" });
          cropBtn.addEventListener("click", () => {
            const url = URL.createObjectURL(row.file);
            void openCropDialog(url, {
              title: `Обрезка: ${name}`,
              onApply: blob => {
                const index = pendingFiles.indexOf(row.file);
                if (index < 0) return;
                const cleanName = String(row.file.name || "photo").replace(/\.[^.]+$/, "");
                pendingFiles[index] = new File([blob], `${cleanName}.jpg`, { type: "image/jpeg", lastModified: Date.now() });
                drawFiles();
              }
            }).finally(() => { try { URL.revokeObjectURL(url); } catch { /* уже освобождён */ } });
          });
          chip.append(cropBtn);
        }
        filesBox.append(chip);
      }
    };
    const addFiles = list => {
      for (const file of Array.from(list || [])) {
        const isAllowed = /^image\//i.test(file.type || "") || file.type === "application/pdf" || /\.pdf$/i.test(file.name || "");
        if (!isAllowed) { error.textContent = "Допустимы только фото и PDF."; error.hidden = false; continue; }
        if (file.size > VAULT_FILE_MAX_BYTES) { error.textContent = "Файл больше 20 МБ."; error.hidden = false; continue; }
        pendingFiles.push(file);
      }
      drawFiles();
    };
    const galleryInput = el("input", { type: "file", accept: "image/*", multiple: true, class: "vault-file-input", "aria-label": "Галерея", "data-testid": "vault-gallery-input" });
    const cameraInput = el("input", { type: "file", accept: "image/*", capture: "environment", class: "vault-file-input", "aria-label": "Камера", "data-testid": "vault-camera-input" });
    const fileInput = el("input", { type: "file", accept: "application/pdf,.pdf", multiple: true, class: "vault-file-input", "aria-label": "PDF или файл", "data-testid": "vault-file-input" });
    const beginPick = input => {
      pickerGuard += 1;
      pickerTouchedAt = Date.now();
      input.click();
    };
    const endPick = (input, list) => {
      addFiles(list);
      input.value = "";
      pickerGuard = Math.max(0, pickerGuard - 1);
      pickerTouchedAt = Date.now();
      scheduleIdleLock();
      releaseDeferredLock();
    };
    galleryInput.addEventListener("change", () => endPick(galleryInput, galleryInput.files));
    galleryInput.addEventListener("cancel", () => { pickerGuard = Math.max(0, pickerGuard - 1); releaseDeferredLock(); });
    cameraInput.addEventListener("change", () => endPick(cameraInput, cameraInput.files));
    cameraInput.addEventListener("cancel", () => { pickerGuard = Math.max(0, pickerGuard - 1); releaseDeferredLock(); });
    fileInput.addEventListener("change", () => endPick(fileInput, fileInput.files));
    fileInput.addEventListener("cancel", () => { pickerGuard = Math.max(0, pickerGuard - 1); releaseDeferredLock(); });
    const galleryBtn = el("button", { type: "button", class: "vault-mini vault-attach", "data-testid": "vault-gallery-button" });
    galleryBtn.append(vaultActionIcon("gallery"), el("span", { text: "Галерея" }));
    galleryBtn.addEventListener("click", () => beginPick(galleryInput));
    const cameraBtn = el("button", { type: "button", class: "vault-mini vault-attach", "data-testid": "vault-camera-button" });
    cameraBtn.append(vaultActionIcon("camera"), el("span", { text: "Камера" }));
    cameraBtn.addEventListener("click", () => beginPick(cameraInput));
    const fileBtn = el("button", { type: "button", class: "vault-mini vault-attach", "data-testid": "vault-file-button" });
    fileBtn.append(vaultActionIcon("file"), el("span", { text: "PDF / Файл" }));
    fileBtn.addEventListener("click", () => beginPick(fileInput));
    const compress = el("input", { type: "checkbox", id: "vault-compress", checked: true, "data-testid": "vault-compress" });
    const compressLabel = el("label", { class: "vault-check", for: "vault-compress" }, compress, el("span", { text: "Сжать для экономии (иначе — оригинал)" }));
    const error = el("p", { class: "vault-error", hidden: true });
    const recovery = el("div", { class: "vault-recovery", hidden: true, "data-testid": "vault-doc-recovery" });
    const recoveryInput = el("input", { type: "password", inputmode: "numeric", autocomplete: "off", placeholder: "Пароль №2", "aria-label": "Пароль №2 для продолжения", "data-testid": "vault-doc-password" });
    const recoveryBtn = el("button", { type: "button", class: "vault-primary", text: "Продолжить сохранение", "data-testid": "vault-doc-password-submit" });
    const recoveryError = el("p", { class: "vault-error", hidden: true });
    recovery.append(el("p", { class: "vault-hint", text: "Сейф закрылся, но текст и файлы сохранены в форме. Введите Пароль №2 — сохранение продолжится." }), recoveryInput, recoveryBtn, recoveryError);
    const waitForPassword = () => new Promise(resolve => {
      recovery.hidden = false;
      recoveryInput.value = "";
      recoveryInput.focus({ preventScroll: true });
      const onSubmit = () => {
        void (async () => {
          const password = recoveryInput.value || "";
          if (!password) { recoveryError.textContent = "Введите пароль."; recoveryError.hidden = false; return; }
          recoveryBtn.disabled = true;
          try {
            const opened = await openSealed(readJson(VAULT_LS, null), password);
            if (!Array.isArray(opened)) { recoveryError.textContent = "Неверный пароль."; recoveryError.hidden = false; return; }
            state.docsUnlocked = true; state.docsPassword = password;
            state.docs = opened.map(normalizeDoc).filter(Boolean);
            recovery.hidden = true; recoveryError.hidden = true;
            scheduleIdleLock();
            resolve(true);
          } catch {
            recoveryError.textContent = "Неверный пароль."; recoveryError.hidden = false;
          } finally { recoveryBtn.disabled = false; recoveryInput.value = ""; }
        })();
      };
      recoveryBtn.addEventListener("click", onSubmit);
      recoveryInput.addEventListener("keydown", event => { if (event.key === "Enter") { event.preventDefault(); onSubmit(); } });
    });
    const save = el("button", { type: "button", class: "vault-primary", text: "Сохранить", "data-testid": "vault-doc-save" });
    save.addEventListener("click", () => {
      const draft = normalizeDoc({
        ...existing, title: title.value, number: number.value, note: note.value,
        expires: expires.value, remindMode: remindState.mode,
        remindDays: remindState.days, remindDate: remindState.date, files: keptFiles
      });
      if (!draft) { error.textContent = "Нужно название документа."; error.hidden = false; return; }
      save.disabled = true;
      void (async () => {
        const stored = [];
        if (!state.docsUnlocked || !state.docsPassword) {
          const resumed = await waitForPassword();
          if (!resumed) { save.disabled = false; return; }
        }
        try {
          for (const file of pendingFiles) {
            const isImage = /^image\//i.test(file.type || "");
            /* v5.49: фото до 1 МБ уходят в облако оригиналом, крупнее — мягкое
               сжатие до 2400px (0.92 → 0.86 → 0.80), затем 1800px/0.82. */
            const base = compress.checked && isImage ? await compressImageFile(file) : file;
            const source = isImage ? await prepareCloudImage(base) : base;
            if (!isImage && (Number(source.size) || 0) > VAULT_CLOUD_MAX_FILE_BYTES) {
              throw new Error("Файл больше 3 МБ — облако его не примет. Выберите файл поменьше.");
            }
            const bytes = new Uint8Array(await source.arrayBuffer());
            const mime = source.type || file.type;
            const meta = await storeEncryptedFile(bytes, { name: file.name || "файл", mime });
            /* Сколько кусков уедет в облако, решает размер шифротекста. */
            const chunks = await uploadDocFile(meta);
            if (chunks) meta.cloudChunks = chunks;
            stored.push(meta);
          }
          draft.files = [...keptFiles, ...stored].slice(0, 12);
          const next = existing ? state.docs.map(item => item.id === draft.id ? draft : item) : [...state.docs, draft];
          if (await persistDocs(next)) {
            const removed = (existing?.files || []).filter(meta => !draft.files.some(item => item.id === meta.id));
            for (const meta of removed) {
              try { await deleteEncryptedFile(meta.id); } catch { /* уже удалён */ }
              const cloud = vaultCloud();
              if (cloud && typeof cloud.deleteE2eBlob === "function" && vaultSigned(cloud)) {
                try { await cloud.deleteE2eBlob(meta.id, Math.trunc(Number(meta.cloudChunks)) || 0, meta.cloudGen || ""); } catch { /* недоступно */ }
              }
            }
            dialog.close(); paint(); notify("Документ сохранён.");
          } else {
            for (const meta of stored) { try { await deleteEncryptedFile(meta.id); } catch { /* уже удалён */ } }
          }
        } catch (failure) {
          for (const meta of stored) { try { await deleteEncryptedFile(meta.id); } catch { /* уже удалён */ } }
          error.textContent = String(failure?.message || "Не удалось сохранить файл."); error.hidden = false;
        } finally { save.disabled = false; }
      })();
    });
    drawFiles();
    refreshRemind();
    dialog.append(headRow,
      el("label", { class: "vault-label", text: "Название документа" }), title,
      el("label", { class: "vault-label", text: "Номер или серия" }), number,
      el("label", { class: "vault-label", text: "Действует до" }), expires,
      remindSection,
      el("label", { class: "vault-label", text: "Заметка" }), note,
      el("span", { class: "vault-label", text: "Фото и PDF (шифруются на устройстве, в сеть не уходят)" }),
      filesBox, el("div", { class: "vault-actions vault-attach-row" }, galleryBtn, cameraBtn, fileBtn), galleryInput, cameraInput, fileInput, compressLabel, recovery, error, save);
    root.append(dialog);
    dialog.addEventListener("close", () => {
      docGuardCount = Math.max(0, docGuardCount - 1);
      dialog.remove();
      releaseDeferredLock();
    });
    dialog.showModal();
    setTimeout(() => title.focus({ preventScroll: true }), 40);
  }

  function openCardDialog(existing) {
    const dialog = el("dialog", { class: "vault-dialog vault-card-dialog", "aria-label": "Скидочная карта" });
    const headRow = el("div", { class: "sheet-heading" });
    const close = el("button", { type: "button", text: "Закрыть" });
    close.addEventListener("click", () => dialog.close());
    headRow.append(el("h2", { text: existing ? "Изменить карту" : "Новая карта" }), close);
    const title = el("input", { type: "text", placeholder: "Магазин (например, Maxi)", "aria-label": "Название магазина", "data-testid": "vault-card-title", value: existing?.title || "" });
    const code = el("input", { type: "text", placeholder: "Номер карты или код", "aria-label": "Номер карты или код", "data-testid": "vault-card-code", value: existing?.code || "" });
    const format = el("select", { "aria-label": "Формат кода", "data-testid": "vault-card-format" });
    for (const [value, label] of [["ean13", "EAN-13 (13 цифр)"], ["ean8", "EAN-8 (8 цифр)"], ["code128", "Code 128 (буквы и цифры)"], ["qr", "QR"], ["text", "Текст"]]) {
      const option = el("option", { value, text: label });
      if ((existing?.format || "ean13") === value) option.selected = true;
      format.append(option);
    }
    const expires = el("input", { type: "date", "aria-label": "Действует до", "data-testid": "vault-card-expires", value: existing?.expires || "" });
    const note = el("input", { type: "text", placeholder: "Владелец или заметка", "aria-label": "Владелец или заметка", "data-testid": "vault-card-note", value: existing?.note || "" });
    let cardPhoto = null;
    let dropPhoto = false;
    let draftColor = existing?.color || "#4d5565";
    let draftAccent = existing?.accentColor || "#d8b46a";
    const photoInput = el("input", { type: "file", accept: "image/*", class: "vault-file-input", "aria-label": "Фото карты", "data-testid": "vault-card-photo" });
    const photoNote = el("p", { class: "vault-hint", text: existing?.photo ? "Фото карты сохранено на устройстве." : "Фото или скриншот карты — необязательно." });
    const statusPill = el("p", { class: "vault-recognize-status", role: "status", hidden: true, "data-testid": "vault-recognize-status" });
    let statusTimer = 0;
    const setStatus = text => {
      if (!text) return;
      statusPill.textContent = text;
      statusPill.hidden = false;
      if (statusTimer) clearTimeout(statusTimer);
      statusTimer = setTimeout(() => { statusPill.hidden = true; statusTimer = 0; }, 5000);
    };
    const eanWarn = el("p", { class: "vault-ean13-warn", role: "status", hidden: true, "data-testid": "vault-ean13-warn" });
    const refresh = () => {
      const warning = ean13Warning(code.value, format.value);
      eanWarn.textContent = warning;
      eanWarn.hidden = !warning;
      const draft = normalizeCard({ title: title.value || "—", code: code.value, format: format.value, color: draftColor, accentColor: draftAccent });
      if (!draft) {
        preview.replaceChildren(el("p", { class: "vault-hint", text: "Введите номер карты — покажу штрихкод." }));
        return;
      }
      const live = el("div", { class: "vault-loyalty-preview", "data-testid": "vault-loyalty-preview" });
      live.style.setProperty("--pass-color", draft.color);
      live.style.setProperty("--pass-accent", draft.accentColor);
      live.append(
        el("span", { class: "vault-loyalty-brand", text: draft.title }),
        el("span", { class: "vault-loyalty-format", text: formatCardLabel(draft.format) }),
        el("div", { class: "vault-loyalty-plate" }, buildBarcodeSvg(draft.code, draft.format))
      );
      preview.replaceChildren(live);
    };
    const cardFormatFromBarcode = value => {
      const key = String(value || "").toLowerCase().replace(/_/g, "");
      if (key === "ean13") return "ean13";
      if (key === "ean8") return "ean8";
      if (key === "code128") return "code128";
      if (key === "qrcode" || key === "qr") return "qr";
      return "";
    };
    const applyRecognition = (data, lockedBarcode = null) => {
      if (!data) return;
      if (data.name) title.value = data.name;
      if (lockedBarcode?.rawValue) {
        /* Нативный декодер — источник истины: ИИ не перезаписывает номер и формат. */
        code.value = String(lockedBarcode.rawValue);
        const lockedFormat = cardFormatFromBarcode(lockedBarcode.format);
        if (lockedFormat) format.value = lockedFormat;
      } else {
        if (data.number) code.value = data.number;
        const nextFormat = String(data.format || "").toLowerCase();
        if (CARD_FORMATS.includes(nextFormat)) format.value = nextFormat;
      }
      if (data.expires) expires.value = data.expires;
      if (data.note) note.value = data.note;
      if (data.color) draftColor = data.color;
      if (data.accentColor) draftAccent = data.accentColor;
      refresh();
    };
    const detectBarcodeFromSource = async (detector, source) => {
      const found = await detector.detect(source);
      const first = found?.[0];
      return first?.rawValue ? { rawValue: first.rawValue, format: first.format } : null;
    };
    const contrastCanvas = bitmap => {
      try {
        const scale = 2;
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round((bitmap.width || 1) * scale));
        canvas.height = Math.max(1, Math.round((bitmap.height || 1) * scale));
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) return null;
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const image = context.getImageData(0, 0, canvas.width, canvas.height);
        const pixels = image.data;
        for (let i = 0; i < pixels.length; i += 4) {
          const gray = (pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114);
          const boosted = Math.max(0, Math.min(255, (gray - 128) * 1.45 + 128));
          pixels[i] = boosted; pixels[i + 1] = boosted; pixels[i + 2] = boosted;
        }
        context.putImageData(image, 0, 0);
        return canvas;
      } catch { return null; }
    };
    const detectLocalBarcode = async file => {
      try {
        if (!("BarcodeDetector" in window) || typeof createImageBitmap !== "function") return null;
        const detector = new window.BarcodeDetector({ formats: ["qr_code", "ean_13", "ean_8", "code_128"] });
        const bitmap = await createImageBitmap(file);
        try {
          const first = await detectBarcodeFromSource(detector, bitmap);
          if (first) return first;
          const enlarged = contrastCanvas(bitmap);
          if (enlarged) return await detectBarcodeFromSource(detector, enlarged);
          return null;
        } finally { bitmap.close?.(); }
      } catch { return null; }
    };
    const fileBase64 = file => new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || "").replace(/^data:[^;]+;base64,/, ""));
      reader.onerror = () => reject(reader.error || new Error("Не удалось прочитать фото."));
      reader.readAsDataURL(file);
    });
    const recognizePhoto = async file => {
      if (!file || !/^image\//i.test(file.type)) return;
      cardPhoto = file;
      dropPhoto = false;
      syncPhotoActions();
      photoNote.textContent = `Файл: ${file.name}`;
      setStatus("Смотрю штрихкод на устройстве…");
      const localBarcode = await detectLocalBarcode(file);
      if (localBarcode) {
        applyRecognition({}, localBarcode);
        /* v5.42 (AUDIT-W2): код уже прочитан на устройстве — фото никуда не отправляем.
           v5.64: спокойно объясняем, почему валидный QR может выглядеть иначе по маске. */
        const qrLocked = /qr/i.test(String(localBarcode.format || ""));
        setStatus(qrLocked
          ? "Код считан точно на устройстве — рисунок QR может отличаться маской, но сканер читает те же цифры."
          : "Штрихкод распознан на устройстве — номер и формат закреплены");
        return;
      }
      try {
        const base64 = await fileBase64(file);
        const result = await recognizeLoyaltyCardFromImage({
          base64, mimeType: file.type || "image/jpeg", localBarcode,
          onStatus: event => setStatus(String(event?.message || (event?.phase === "run" ? "Распознаю…" : "")))
        });
        if (result?.consentDeclined) {
          if (result.data) applyRecognition(result.data, localBarcode);
          setStatus(localBarcode ? "Штрихкод распознан на устройстве. Фото не отправлено: нет согласия на ИИ." : "Фото не отправлено: нет согласия на ИИ. Введите номер вручную.");
        } else if (result?.data) {
          applyRecognition(result.data, localBarcode);
          setStatus(localBarcode ? "Штрихкод и поля карты готовы" : (result.source === "local" ? "Штрихкод распознан на устройстве" : "Поля заполнены — проверьте номер"));
        } else if (localBarcode) {
          setStatus("Штрихкод распознан — остальные поля заполните вручную.");
        } else if (result?.refused) {
          setStatus("Это не похоже на карту лояльности. Банковские карты и документы не распознаются.");
        } else {
          setStatus("Не распознал. Введите номер вручную — фото сохранится.");
        }
      } catch {
        setStatus(localBarcode ? "Штрихкод распознан на устройстве." : "ИИ недоступен. Введите номер вручную или попробуйте фото ещё раз.");
      }
    };
    photoInput.addEventListener("change", () => {
      const file = photoInput.files?.[0];
      photoInput.value = "";
      if (file) void recognizePhoto(file);
    });
    const recognizeBtn = el("button", { type: "button", class: "vault-primary vault-recognize-cta", text: "Распознать карту по фото", "data-testid": "vault-card-recognize" });
    recognizeBtn.addEventListener("click", () => photoInput.click());
    const photoDrop = el("button", { type: "button", class: "vault-mini", text: "Убрать фото", "data-testid": "vault-card-photo-remove" });
    const syncPhotoActions = () => {
      const hasPhoto = Boolean(cardPhoto || existing?.photo) && !dropPhoto;
      photoDrop.hidden = !hasPhoto;
      photoDrop.disabled = !hasPhoto;
    };
    photoDrop.addEventListener("click", () => { cardPhoto = null; dropPhoto = true; photoNote.textContent = "Фото будет удалено при сохранении."; syncPhotoActions(); });
    syncPhotoActions();
    const preview = el("div", { class: "vault-preview" });
    code.addEventListener("input", refresh);
    format.addEventListener("change", refresh);
    refresh();
    const error = el("p", { class: "vault-error", hidden: true });
    const save = el("button", { type: "button", class: "vault-primary", text: "Сохранить", "data-testid": "vault-card-save" });
    save.addEventListener("click", () => {
      const draft = normalizeCard({ ...existing, title: title.value, code: code.value, format: format.value, expires: expires.value, note: note.value, color: draftColor, accentColor: draftAccent });
      if (!draft) { error.textContent = "Нужны название и номер карты."; error.hidden = false; return; }
      void (async () => {
        draft.photo = Boolean(existing?.photo) && !dropPhoto;
        /* Старый вырез не подходит, если фото убрали или номер переписали. */
        if (dropPhoto || (existing && existing.code !== draft.code)) delete draft.qrPhoto;
        if (cardPhoto && draft.format === "qr") {
          const cut = await buildQrPhoto(cardPhoto);
          if (cut) draft.qrPhoto = cut; else delete draft.qrPhoto;
        }
        try {
          if (cardPhoto) {
            const source = await compressImageFile(cardPhoto, { maxSide: 1800, quality: 0.85 });
            await putCardImage(draft.id, new Uint8Array(await source.arrayBuffer()), source.type || cardPhoto.type || "image/jpeg");
            draft.photo = true;
          } else if (dropPhoto) await deleteCardImage(draft.id);
        } catch (failure) { notify(String(failure?.message || "Не удалось сохранить фото карты.")); }
        /* v5.94 (2): каждая правка получает метку — по ней облако решает, чья версия свежее. */
        draft.updatedAt = Date.now();
        const next = existing ? state.cards.map(item => item.id === draft.id ? draft : item) : [...state.cards, draft];
        clearCardTombstone(draft.id);
        /* v5.95 (1): сначала честное сохранение, и только потом закрытие окна
           и «Карта сохранена.». Если память отказала — окно остаётся открытым
           с введёнными данными, чтобы человек не потерял труд. */
        if (!saveCards(next)) {
          error.textContent = "Память браузера переполнена — карта не сохранилась.";
          error.hidden = false;
          return;
        }
        dialog.close();
        const warning = ean13Warning(draft.code, draft.format);
        notify(warning ? `Карта сохранена. ${warning}.` : "Карта сохранена.");
      })();
    });
    const photoActions = el("div", { class: "vault-actions vault-card-photo-actions" }, photoDrop);
    dialog.append(headRow, recognizeBtn,
      el("label", { class: "vault-label", text: "Название магазина" }), title,
      el("label", { class: "vault-label", text: "Номер карты или код" }), code, eanWarn,
      el("label", { class: "vault-label", text: "Формат кода" }), format,
      el("label", { class: "vault-label", text: "Действует до" }), expires,
      el("label", { class: "vault-label", text: "Владелец или заметка" }), note,
      preview, statusPill, photoNote, photoActions, photoInput, error, save);
    root.append(dialog);
    dialog.addEventListener("close", () => { if (statusTimer) clearTimeout(statusTimer); dialog.remove(); });
    dialog.showModal();
    setTimeout(() => title.focus({ preventScroll: true }), 40);
  }

  /* Полноэкранный просмотр: название документа, файл подзаголовком, зум, поворот, обрезка. */
  async function openViewer(meta, doc = null) {
    let bytes;
    try {
      /* v5.49: файл, приехавший с другого устройства, догружаем из облака. */
      await ensureCloudFile(meta);
      bytes = await loadDecryptedFile(meta);
    }
    catch (failure) { notify(String(failure?.message || "Не удалось открыть файл.")); return; }
    const url = makeUrl(bytes, meta.mime);
    let currentUrl = url;
    let editedBlob = null;
    /* v5.42 (AUDIT-W2): все blob-ссылки просмотрщика (поворот, обрезка, скачивание)
       освобождаются при закрытии — раньше они жили до ухода из модуля. */
    const viewerUrls = new Set([url]);
    const makeViewerUrl = (data, mime) => {
      const next = makeUrl(data, mime);
      viewerUrls.add(next);
      return next;
    };
    const dialog = el("dialog", { class: "vault-dialog vault-viewer", "aria-label": `Просмотр: ${meta.name}`, "data-testid": "vault-viewer" });
    const headRow = el("div", { class: "sheet-heading vault-viewer-head" });
    const close = el("button", { type: "button", text: "Закрыть", "data-testid": "vault-viewer-close" });
    close.addEventListener("click", () => dialog.close());
    const heading = el("div", { class: "vault-viewer-heading" });
    heading.append(
      el("h2", { text: String(doc?.title || meta.name || "Документ") }),
      el("p", { class: "vault-viewer-subtitle", text: String(meta.name || "") })
    );
    headRow.append(heading, close);
    const stage = el("div", { class: "vault-viewer-stage" });
    let zoom = 1;
    let image = null;
    const zoomLabel = el("span", { class: "vault-zoom-label", "data-testid": "vault-viewer-zoom", text: "100%" });
    const tools = el("div", { class: "vault-actions vault-viewer-tools" });
    const zoomRow = el("div", { class: "vault-viewer-zoom", "data-testid": "vault-viewer-zoom-row" });
    const actionRow = el("div", { class: "vault-viewer-actions", "data-testid": "vault-viewer-actions-row" });
    tools.append(zoomRow, actionRow);
    const applyZoom = () => {
      zoom = Math.max(1, Math.min(5, zoom));
      if (image) {
        image.style.width = zoom === 1 ? "100%" : `${zoom * 100}%`;
        image.style.maxWidth = "none";
      }
      zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
    };
    const setEdited = (blob, mime = "image/jpeg") => {
      void (async () => {
        editedBlob = blob;
        currentUrl = makeViewerUrl(new Uint8Array(await blob.arrayBuffer()), mime);
        saveEdits.hidden = false;
        if (image) image.src = currentUrl;
        zoom = 1; applyZoom();
      })();
    };
    if (meta.kind === "image") {
      image = el("img", { class: "vault-viewer-img", src: currentUrl, alt: String(doc?.title || meta.name || "Документ") });
      image.style.width = "100%";
      const zoomIn = el("button", { type: "button", class: "vault-mini vault-zoom-btn", text: "＋", "aria-label": "Увеличить" });
      const zoomOut = el("button", { type: "button", class: "vault-mini vault-zoom-btn", text: "−", "aria-label": "Уменьшить" });
      zoomIn.addEventListener("click", () => { zoom += 0.5; applyZoom(); });
      zoomOut.addEventListener("click", () => { zoom -= 0.5; applyZoom(); });
      const rotate = el("button", { type: "button", class: "vault-mini", text: "Повернуть", title: "Повернуть 90°", "data-testid": "vault-viewer-rotate" });
      rotate.addEventListener("click", () => {
        void (async () => {
          try {
            const source = await loadImageElement(currentUrl);
            const canvas = document.createElement("canvas");
            canvas.width = source.naturalHeight || source.height;
            canvas.height = source.naturalWidth || source.width;
            const context = canvas.getContext("2d");
            if (!context) throw new Error("Canvas недоступен.");
            context.translate(canvas.width / 2, canvas.height / 2);
            context.rotate(Math.PI / 2);
            context.drawImage(source, -(source.naturalWidth || source.width) / 2, -(source.naturalHeight || source.height) / 2);
            setEdited(await canvasBlob(canvas, "image/jpeg", 0.92));
          } catch (failure) { notify(String(failure?.message || "Не удалось повернуть фото.")); }
        })();
      });
      const crop = el("button", { type: "button", class: "vault-mini", text: "Обрезать", "data-testid": "vault-viewer-crop" });
      crop.addEventListener("click", () => {
        void openCropDialog(currentUrl, {
          title: `Обрезка: ${meta.name}`,
          onApply: blob => setEdited(blob)
        });
      });
      stage.append(image);
      zoomRow.append(zoomOut, zoomLabel, zoomIn);
      actionRow.append(rotate, crop);
      /* Pinch и перетаскивание без внешних библиотек. */
      const points = new Map();
      let pinchStart = 0;
      let pinchZoom = 1;
      let last = null;
      const distance = () => {
        const values = [...points.values()];
        if (values.length < 2) return 0;
        return Math.hypot(values[0].x - values[1].x, values[0].y - values[1].y);
      };
      stage.addEventListener("touchstart", event => {
        for (const touch of event.changedTouches) points.set(touch.identifier, { x: touch.clientX, y: touch.clientY });
        if (points.size === 2) { pinchStart = distance(); pinchZoom = zoom; }
        if (points.size === 1) last = { x: event.touches[0].clientX, y: event.touches[0].clientY };
      }, { passive: true });
      stage.addEventListener("touchmove", event => {
        if (points.size === 2 && pinchStart) {
          event.preventDefault();
          for (const touch of event.changedTouches) points.set(touch.identifier, { x: touch.clientX, y: touch.clientY });
          zoom = pinchZoom * (distance() / pinchStart);
          applyZoom();
          return;
        }
        if (zoom > 1 && last) {
          event.preventDefault();
          const touch = event.touches[0];
          stage.scrollLeft += last.x - touch.clientX;
          stage.scrollTop += last.y - touch.clientY;
          last = { x: touch.clientX, y: touch.clientY };
        }
      }, { passive: false });
      stage.addEventListener("touchend", event => {
        for (const touch of event.changedTouches) points.delete(touch.identifier);
        if (points.size < 2) pinchStart = 0;
        if (!points.size) last = null;
      }, { passive: true });
      image.addEventListener("dblclick", () => { zoom = zoom > 1 ? 1 : 2.5; applyZoom(); });
    } else if (meta.kind === "pdf") {
      stage.append(el("iframe", { class: "vault-viewer-pdf", src: currentUrl, title: String(meta.name || "PDF") }));
    } else stage.append(el("p", { class: "vault-hint", text: "Предпросмотр недоступен — используйте «Скачать»." }));
    const download = el("button", { type: "button", class: "vault-mini", text: "Скачать", "data-testid": "vault-viewer-download" });
    download.addEventListener("click", () => {
      void (async () => {
        let href = currentUrl;
        if (editedBlob) {
          try { href = makeViewerUrl(new Uint8Array(await editedBlob.arrayBuffer()), editedBlob.type || meta.mime); }
          catch { href = currentUrl; }
        }
        const link = el("a", { href, download: meta.name || "документ" });
        root.append(link); link.click(); link.remove();
        /* v5.42 (AUDIT-W2): ссылка на скачивание живёт не вечно. */
        setTimeout(() => { if (href !== currentUrl) { viewerUrls.delete(href); revokeUrl(href); } }, 10000);
      })();
    });
    /* v5.42 (AUDIT-W2): правки (поворот/обрезка) можно не только скачать, но и сохранить. */
    const saveEdits = el("button", { type: "button", class: "vault-mini", text: "Сохранить правки", "data-testid": "vault-viewer-save", hidden: true });
    saveEdits.addEventListener("click", () => {
      void (async () => {
        if (!editedBlob || !doc) { notify("Нечего сохранять."); return; }
        try {
          const bytesNext = new Uint8Array(await editedBlob.arrayBuffer());
          const metaNext = await storeEncryptedFile(bytesNext, { name: meta.name, mime: editedBlob.type || meta.mime });
          const nextDocs = state.docs.map(entry => (entry && entry.id === doc.id
            ? { ...entry, files: (Array.isArray(entry.files) ? entry.files : []).map(item => (item && item.id === meta.id ? metaNext : item)) }
            : entry));
          const saved = await persistDocs(nextDocs);
          if (!saved) {
            try { await deleteEncryptedFile(metaNext.id); } catch { /* уже удалён */ }
            notify("Не удалось сохранить правки.");
            return;
          }
          try { await deleteEncryptedFile(meta.id); } catch { /* уже удалён */ }
          editedBlob = null;
          saveEdits.hidden = true;
          notify("Правки сохранены.");
        } catch (failure) {
          notify(String(failure?.message || "Не удалось сохранить правки."));
        }
      })();
    });
    actionRow.append(download, saveEdits);
    if (!zoomRow.childElementCount) zoomRow.hidden = true;
    dialog.append(headRow, tools, stage);
    root.append(dialog);
    openViewers.add(dialog);
    dialog.addEventListener("close", () => {
      openViewers.delete(dialog);
      for (const item of [...viewerUrls]) { viewerUrls.delete(item); revokeUrl(item); }
      dialog.remove();
    });
    dialog.showModal();
    applyZoom();
  }

  /* v5.42 (AUDIT-W2): удалён мёртвый дубль режима кассы — единственный показ карты
     это openCheckoutPass, он же держит vault-cashier-wake и Wake Lock. */
  paint();

  return () => unmount();
}

/* v4.4 (P0-2): зашифрованный контейнер сейфа попадает в бэкап без открытия модуля.
   v5.12: вместе с ним сохраняются карты и их локальные фото — но только в файл бэкапа,
   никогда в Firebase. В архив не уходят ни пароль, ни открытые документы. */
function bytesToB64(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < data.length; i += step) binary += String.fromCharCode(...data.subarray(i, i + step));
  try { return btoa(binary); } catch { return ""; }
}

function b64ToBytes(text) {
  try {
    const binary = atob(String(text || ""));
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
  } catch { return null; }
}

/* v5.13 (B-06): строгая проверка шифроконверта ПЕРЕД записью hub_vault_docs_v1.
   Битый base64, чужой алгоритм, мало итераций или неверные длины IV/соли/ct —
   отказ с понятным русским сообщением, без порчи существующего контейнера. */
const SEALED_CIPHER_RE = /aes-256-gcm/i;
export const MIN_SEALED_ITERATIONS = 100000;

function envelopeIv(payload) {
  return payload?.iv ?? payload?.ivB64 ?? payload?.body?.ivB64;
}

function envelopeCt(payload) {
  return payload?.ct ?? payload?.ctB64 ?? payload?.body?.ctB64;
}

export function validateSealedBackupEnvelope(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, error: "Архив Сейфа повреждён: нет зашифрованного контейнера." };
  }
  if (payload.sealed !== true) return { ok: false, error: "Контейнер Сейфа не помечен как зашифрованный." };
  if (typeof payload.cipher !== "string" || !SEALED_CIPHER_RE.test(payload.cipher)) {
    return { ok: false, error: "Контейнер Сейфа: неизвестный алгоритм шифрования." };
  }
  const version = Number(payload.version);
  if (!Number.isFinite(version) || version < 1) {
    return { ok: false, error: "Контейнер Сейфа: некорректная версия." };
  }
  const iterations = Number(payload.iterations);
  if (!Number.isFinite(iterations) || iterations < MIN_SEALED_ITERATIONS) {
    return { ok: false, error: "Контейнер Сейфа: слишком мало итераций PBKDF2." };
  }
  const salt = b64ToBytes(payload.saltB64);
  if (!salt || salt.length < 16) return { ok: false, error: "Контейнер Сейфа: повреждена соль." };
  const iv = b64ToBytes(envelopeIv(payload));
  if (!iv || iv.length !== 12) return { ok: false, error: "Контейнер Сейфа: повреждён IV (нужно 12 байт)." };
  const ct = b64ToBytes(envelopeCt(payload));
  if (!ct || ct.length < 16) return { ok: false, error: "Контейнер Сейфа: повреждён шифротекст." };
  return { ok: true, error: "", version, iterations };
}

/* v5.13 (B-05): карты и их фото — отдельная НЕсекретная секция vault_cards.
   Документы Сейфа уходят в архив только запечатанным контейнером. */
export async function exportVaultBackup() {
  const containerData = readJson(VAULT_LS, null);
  const hasDocs = Boolean(containerData && containerData.body?.ivB64 && containerData.body?.ctB64);
  if (!hasDocs) return null;
  return {
    sealed: true,
    cipher: "AES-256-GCM",
    kind: "vault_docs",
    version: containerData.version,
    iterations: containerData.iterations,
    saltB64: containerData.saltB64,
    canary: containerData.canary,
    iv: containerData.body.ivB64,
    ct: containerData.body.ctB64,
    updatedAt: Date.now()
  };
}

export async function exportVaultCardsBackup() {
  const cards = (readJson(VAULT_CARDS_LS, []) || []).map(normalizeCard).filter(Boolean);
  const cardImages = [];
  for (const card of cards) {
    if (!card.photo) continue;
    try {
      const record = await getCardImage(card.id);
      if (record?.bytes) cardImages.push({ id: card.id, mime: record.mime || "image/jpeg", b64: bytesToB64(record.bytes) });
    } catch { /* одно фото не ломает бэкап */ }
  }
  if (!cards.length && !cardImages.length) return null;
  return { kind: "vault_cards", sealed: false, cards, cardImages, updatedAt: Date.now() };
}

async function restoreCardsFromPayload(payload) {
  let cardsAdded = 0, imagesAdded = 0;
  const importedCards = (Array.isArray(payload?.cards) ? payload.cards : []).map(normalizeCard).filter(Boolean);
  if (importedCards.length) {
    const localCards = (readJson(VAULT_CARDS_LS, []) || []).map(normalizeCard).filter(Boolean);
    const ids = new Set(localCards.map(card => card.id));
    const merged = [...localCards];
    for (const card of importedCards) if (!ids.has(card.id)) { merged.push(card); ids.add(card.id); cardsAdded += 1; }
    if (cardsAdded) writeJson(VAULT_CARDS_LS, merged);
  }
  for (const image of Array.isArray(payload?.cardImages) ? payload.cardImages : []) {
    if (!image?.id || !image?.b64) continue;
    try {
      if (await getCardImage(image.id)) continue;
      const bytes = b64ToBytes(image.b64);
      if (!bytes?.length) continue;
      await putCardImage(image.id, bytes, image.mime || "image/jpeg");
      imagesAdded += 1;
    } catch { /* повреждённое фото пропускаем */ }
  }
  return { cards: cardsAdded, images: imagesAdded };
}

/* Восстановление карт отдельным провайдером: работает даже при пустом Сейфе. */
export async function importVaultCardsBackup(payload) {
  if (!payload || typeof payload !== "object") return { imported: 0, cards: 0, images: 0 };
  const restored = await restoreCardsFromPayload(payload);
  return { imported: restored.cards + restored.images, cards: restored.cards, images: restored.images };
}

/* Восстановление на чистом устройстве. Существующий локальный Сейф не перезаписываем:
   иначе импорт старого архива молча уничтожил бы более новые документы.
   v5.13: конверт валидируется до записи; карты из старых архивов тоже принимаются. */
export async function importVaultBackup(payload) {
  let docs = 0;
  let error = "";
  if (!payload || typeof payload !== "object") return { imported: 0, docs: 0, cards: 0, images: 0, error };
  const existingContainer = readJson(VAULT_LS, null);
  const hasEnvelope = payload.sealed === true || Boolean(envelopeIv(payload)) || Boolean(envelopeCt(payload)) || Boolean(payload.body);
  if (!existingContainer && hasEnvelope) {
    const check = validateSealedBackupEnvelope(payload);
    if (!check.ok) {
      error = check.error;
    } else {
      const container = {
        version: check.version,
        saltB64: payload.saltB64,
        iterations: check.iterations,
        canary: payload.canary,
        body: { ivB64: envelopeIv(payload), ctB64: envelopeCt(payload) }
      };
      if (writeJson(VAULT_LS, container)) docs = 1;
      else error = "Не удалось записать контейнер Сейфа.";
    }
  }
  const restored = await restoreCardsFromPayload(payload);
  return { imported: docs + restored.cards + restored.images, docs, cards: restored.cards, images: restored.images, error };
}

try { registerBackupProvider(VAULT_BACKUP_ID, exportVaultBackup, importVaultBackup); }
catch { /* реестр бэкапа недоступен — сейф продолжает работать локально */ }

try { registerBackupProvider(VAULT_CARDS_BACKUP_ID, exportVaultCardsBackup, importVaultCardsBackup); }
catch { /* реестр бэкапа недоступен — карты продолжают работать локально */ }

export function unmount() {
  if (!mounted) return;
  try { mounted.cleanup?.(); } catch { /* очистка не критична */ }
  mounted.root.remove();
  mounted = null;
}






















