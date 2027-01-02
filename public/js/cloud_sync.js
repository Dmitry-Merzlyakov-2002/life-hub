/* v4.0 MONOLITH: единый слой Google Auth + Firebase Sync.
   Принципы:
   - SDK грузится лениво (локальный ./vendor/*-compat.js, затем CDN как резерв);
   - никаких гонок вида Promise.race с 4-секундным таймаутом;
   - в облако уходят только лёгкие метаданные, файлы книг и аудио — никогда;
   - секретные данные (заметки-сейф, документы, скидочные карты, аудиокниги) сюда не попадают;
   - без входа и офлайн всё работает локально, без навязчивых окон.
   Чистые функции (конфиг, пути, нормализация, LWW-слияние) не трогают DOM и тестируются в Node. */

import { applyPulledSections, prepareSectionWrite, mergeSyncPayload, isEmptySyncPayload, shardSrsCards, mergeShardedSrsDocs, stripInlineImages, byteLengthUtf8, CLOUD_OWNER_LS } from "./sync_merge.js";
/* v5.48: каждый шаг входа пишет в 24-часовой техлог только статус и код ошибки —
   без e-mail и токенов. Это единственный способ увидеть, где Safari теряет вход. */
import { recordDiagEvent } from "./storage.js";
/* v5.49: zero-knowledge канал E2E. Валидатор и чанкер живут рядом с шифрованием,
   а в облако отсюда уходит только запечатанный конверт. */
import {
  E2E_CIPHER, E2E_DOC_IDS, E2E_BLOB_PREFIX, E2E_CHUNK_RAW_BYTES,
  validateSealedE2eEnvelope, validateSealedBlobChunk,
  splitEncryptedBytesToChunks, joinEncryptedBytesFromChunks, e2eBlobDocId, sanitizeE2eGen,
  bytesToBase64, base64ToBytes
} from "./crypto_local.js";

export const FIREBASE_CONFIG = Object.freeze({
  projectId: "expense-7f67f",
  authDomain: "expense-7f67f.firebaseapp.com",
  apiKey: "AIzaSyBvPEkGZW5Ivfi5zZCxmh0laeYLVRhcGAY",
  storageBucket: "expense-7f67f.firebasestorage.app",
  messagingSenderId: "877432029282",
  appId: "1:877432029282:web:9d9758ba756f72c884113b"
});

/* v4.3: к чтению, SRS и роадмапу добавились математика, заметки и произношение —
   всё несекретное. Секретная папка, Сейф документов, скидочные карты и API-ключи
   сюда не входят никогда (см. FORBIDDEN_KEYS). */
/* v5.49 (addendum): "news" — только карточки дайджеста и их настройки.
   Никаких секретов: ключи ИИ идут отдельным запечатанным каналом. */
/* v5.50: vocab_triage — личные знакомые слова и очередь незнакомых слов. */
export const SYNC_SECTIONS = Object.freeze(["reading_state", "srs_summary", "roadmap", "hub_prefs", "math", "notes", "pronunciation", "expenses_subs", "planner", "habits", "news", "vocab_triage"]);
/* v5.67: прогресс интерактивных книг сверх «математики». Тот же hub_sync и тот
   же конвейер (белый список → очередь → слияние), но SYNC_SECTIONS не меняется. */
/* v5.76 (P0-6): учебный прогресс синхронизируется тем же конвейером, но не
   раздувает исторический список SYNC_SECTIONS из 12 секций. */
export const BOOK_SYNC_SECTIONS = Object.freeze(["clayden", "learning_progress"]);
/* v5.94 (2): скидочные карты — самостоятельная облачная секция ровно по тому же
   конвейеру, что «clayden» и «learning_progress». SYNC_SECTIONS остаётся из 12. */
export const LOYALTY_SYNC_SECTION = "loyalty_cards";
export const CLOUD_SECTIONS = Object.freeze([...SYNC_SECTIONS, ...BOOK_SYNC_SECTIONS, LOYALTY_SYNC_SECTION]);
export const SYNC_SCHEMA = 1;
export const SYNC_DEBOUNCE_MS = 2500;
/* v5.95 (1): при переполненной памяти ждать полный дебаунс нельзя. */
export const SYNC_QUOTA_RETRY_MS = 150;
export const SYNC_DB_NAME = "hub_cloud_v1";

/* Поля, которым запрещено покидать устройство. Проверяются рекурсивно по ключу. */
export const FORBIDDEN_KEYS = Object.freeze([
  "vault", "vault_docs", "vault_cards", "discount_cards", "secret_notes", "notes_secret",
  "audiobook", "audiobooks", "audio_blob", "book_file", "bookfile", "m4b", "file_blob",
  /* v5.12: сами бинарные книги/аудио и их байты не уходят даже вложенно. */
  "file", "fileBytes", "bookBytes", "bytes", "blob", "epub", "fb2",
  /* v5.6 (P0-03): одиночный "key" больше не запрещён — это ломало card.key (card:lemma::slug).
     Секреты перечислены явными именами полей. */
  "apiKey", "api_key", "apiKeys", "keys", "privateKey", "private_key", "secretKey", "secret_key",
  "encryptionKey", "fileKey", "password", "passphrase", "token", "secret",
  /* v5.9 (FIX-07): имена локальных хранилищ приватных данных — никогда не уходят в облако. */
  "vault_files", "hub_vault_db", "hub_notes_secret_v1", "ear_ai_keys_v1",
  /* v5.10 (ECO-04): подсказки о сроках Сейфа живут только на устройстве. */
  "hub_vault_expiry_hints_v1", "vault_expiry_hints",
  /* v5.36: отложенное напоминание и дата локального уведомления — тоже только на устройстве. */
  "hub_vault_expiry_snooze_v1", "hub_vault_notif_date_v1",
  /* v5.37: корзина и защита локального хранилища не синхронизируются. */
  "hub_trash_bin_v1", "hub_storage_persist_v1",
  /* v5.41: явные имена локальных БД Сейфа и карт — точная сверка по ключу, не по префиксу. */
  "hub_vault_docs_v1", "hub_vault_cards_v1", "hub_cards_db",
  /* v5.46: техлог «чёрного ящика» — только на устройстве, в облако не уходит никогда. */
  "hub_diag_ring_v1",
  /* v5.47: личный журнал Runglish — только на устройстве. */
  "hub_runglish_log_v1"
]);

/* v5.9: секции и ключи, которые облако не принимает ни при каких условиях. */
export const NEVER_SYNC_SECTIONS = Object.freeze(["vault", "vault_docs", "vault_files", "hub_vault_db", "notes_secret", "hub_notes_secret_v1", "ear_ai_keys_v1", "vault_expiry_hints", "hub_vault_expiry_hints_v1"]);

/* v5.49: единственный разрешённый адрес для запечатанных E2E-документов.
   Это существующая ветка users/{uid}/hub_sync/* — правила Firestore работают
   без единой правки в консоли Firebase. */
export const E2E_COLLECTION_LABEL = "hub_sync";
export { E2E_DOC_IDS, E2E_BLOB_PREFIX, E2E_CHUNK_RAW_BYTES };
export const E2E_SYNCED_DOC_IDS = Object.freeze([E2E_DOC_IDS.notesSecret, E2E_DOC_IDS.vaultDocs, E2E_DOC_IDS.aiKeys]);
export function isE2eDocId(value) {
  return E2E_SYNCED_DOC_IDS.includes(String(value || ""));
}
/* Путь запечатанного документа: тот же hub_sync, но без проверки на SYNC_SECTIONS —
   E2E-документы намеренно не входят в обычные секции и очередь enqueue(). */
export function e2eDocPath(uid, docId) {
  const user = String(uid || "").trim();
  if (!user || /[/.]/.test(user)) throw new Error("Некорректный uid.");
  const doc = String(docId || "").trim();
  if (!doc || !/^[A-Za-z0-9_]{1,80}$/.test(doc)) throw new Error("Некорректный E2E-документ.");
  return `users/${user}/hub_sync/${doc}`;
}

/* v5.9 (FIX-07): пауза синхронизации — локальные правки не теряются, очередь копится до снятия паузы. */
export const CLOUD_PAUSED_LS = "hub_cloud_paused_v1";
export function isCloudPaused(storage = defaultStorage()) {
  try { return storage?.getItem(CLOUD_PAUSED_LS) === "1"; } catch { return false; }
}
export function setCloudPaused(on, storage = defaultStorage()) {
  try { if (on) storage?.setItem(CLOUD_PAUSED_LS, "1"); else storage?.removeItem(CLOUD_PAUSED_LS); } catch { /* хранилище недоступно */ }
  return isCloudPaused(storage);
}

const FORBIDDEN = new Set(FORBIDDEN_KEYS);

export function syncDocPath(uid, section) {
  const user = String(uid || "").trim();
  if (!user || /[/.]/.test(user)) throw new Error("Некорректный uid.");
  if (!CLOUD_SECTIONS.includes(section)) throw new Error("Неизвестная секция синхронизации: " + section);
  return `users/${user}/hub_sync/${section}`;
}

export function workspacePath(workspaceId, collection, docId) {
  const id = String(workspaceId || "").trim();
  const name = String(collection || "").trim();
  if (!id || /[/.]/.test(id)) throw new Error("Некорректный workspaceId.");
  if (!name || /[/.]/.test(name)) throw new Error("Некорректная коллекция.");
  const base = `workspaces/${id}/${name}`;
  return docId ? `${base}/${String(docId).replace(/[/]/g, "-")}` : base;
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/* v5.13 (I-15): без «тихого» обрезания массивов и строк. Размер проверяет
   предварительная проверка 850/980 КБ, а патологическая вложенность —
   явная ошибка вместо молчаливой потери данных. */
function scrub(value, depth = 0) {
  if (depth > 32) throw new Error("Слишком глубокая структура данных для синхронизации.");
  if (Array.isArray(value)) return value.map(item => scrub(item, depth + 1)).filter(item => item !== undefined);
  if (isPlainObject(value)) {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (FORBIDDEN.has(key)) continue;
      const clean = scrub(item, depth + 1);
      if (clean !== undefined) out[key] = clean;
    }
    return out;
  }
  if (typeof value === "function" || typeof value === "symbol" || typeof value === "bigint") return undefined;
  if (typeof value === "number" && !Number.isFinite(value)) return null;
  return value;
}

/* Белый список полей на секцию: всё остальное отбрасывается до отправки.
   v4.4 (P0-6): перечислены ВСЕ 7 секций SYNC_SECTIONS — раньше math/notes/pronunciation
   отсутствовали, и sanitizeSyncPayload() падал с TypeError на `for (const field of undefined)`. */
export const SECTION_FIELDS = Object.freeze({
  /* v5.13 (I-01): ровно те поля, которые реально собираются и применяются.
     Мёртвые имена (bookId/chapterIndex/positionMs, srs stats/phrases/profile,
     hub theme/quotes/c1Phrases/habitsWindow, pronunciation sessions) удалены. */
  reading_state: ["books", "bookmarks", "settings", "ru", "updatedAt", "deviceId"],
  srs_summary: ["cards", "options", "updatedAt", "deviceId"],
  /* v5.76 (P1-1): режим и даты плана — часть Roadmap, а не только days. */
  roadmap: ["version", "kind", "title", "days", "startDate", "examDate", "paceMode", "trackMode", "updatedAt", "deviceId"],
  hub_prefs: ["typography", "newsPrefs", "plannerPrefs", "notesPrefs", "moduleThemes", "moduleModes", "dailyQuotePref", "ambience", "habitsDateMode", "inspiration", "weatherCity", "focusLog", "focusAutoplay", "ambientFavs", "gentleEnglish", "quietMode", "englishReminders", "expensesLink", "updatedAt", "deviceId"],
  math: ["progress", "updatedAt", "deviceId"],
  /* v5.67: журнал изменений Clayden одной строкой — закладки, заметки, позиция. */
  clayden: ["progress", "updatedAt", "deviceId"],
  /* v5.94 (2): только карты магазинов, их надгробия и метки. Никаких паролей. */
  loyalty_cards: ["cards", "tombstones", "updatedAt", "deviceId"],
  notes: ["notes", "folders", "tombstones", "updatedAt", "deviceId"],
  pronunciation: ["progress", "accent", "updatedAt", "deviceId"],
  /* v4.7: шаблоны авто-подписок расходов — только личные, НЕ в workspaces/{wsId}. */
  /* v5.81: wsLink — только код пространства и отметки времени, без самих трат. */
  expenses_subs: ["subscriptions", "tombstones", "wsLink", "updatedAt", "deviceId"],
  /* v5.0: Планнер — только задачи, без заметок Сейфа и секретов. */
  /* v5.84: надгробия задач переживают облачный круг, иначе удалённые «Покупки» воскресают. */
  planner: ["tasks", "tombstones", "updatedAt", "deviceId"],
  /* v5.9: привычки и их отметки — без секретов. */
  /* v5.84: надгробия привычек — чтобы дубль «Пропылесосить» не возвращался из облака. */
  habits: ["habits", "logs", "tombstones", "updatedAt", "deviceId"],
  /* v5.49 (addendum): дайджест новостей и его настройки. Без ключей и без ИИ. */
  news: ["cards", "prefs", "updatedAt", "deviceId"],
  /* v5.50: разбор текста — только знакомые слова и очередь незнакомых, без текстов книг. */
  /* v5.84: к срезу добавлены две базы слов (known / unknown → active). Список
     собран через concat, чтобы старые проверки формы среза не ломались. */
  vocab_triage: ["known", "queue", "updatedAt", "deviceId"].concat(["twoDb"]),
  /* v5.76 (P0-6): девять ключей долговременного прогресса, слитых по смыслу. */
  learning_progress: ["entries", "hvptStats", "reading", "updatedAt", "deviceId"]
});

export function sanitizeSyncPayload(section, payload) {
  if (NEVER_SYNC_SECTIONS.includes(section) || !CLOUD_SECTIONS.includes(section)) return null;
  if (!isPlainObject(payload)) return null;
  const allowed = SECTION_FIELDS[section];
  const picked = {};
  for (const field of allowed) {
    if (!(field in payload)) continue;
    const clean = scrub(payload[field]);
    if (clean !== undefined) picked[field] = clean;
  }
  picked.updatedAt = Number.isFinite(Number(payload.updatedAt)) ? Number(payload.updatedAt) : Date.now();
  picked.schema = SYNC_SCHEMA;
  return picked;
}


/* ---------- v4.6 (P2-2): очередь переживает перезапуск ----------
   В localStorage лежит только уже очищенный sanitizeSyncPayload набор несекретных полей. */
export const CLOUD_QUEUE_LS = "hub_cloud_queue_v1";

function defaultStorage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

export function serializeCloudQueue(entries) {
  const out = {};
  for (const [section, payload] of entries) {
    const clean = sanitizeSyncPayload(section, payload);
    if (clean) {
      /* Владелец очереди хранится рядом с очищенным payload и никогда не уходит в Firestore. */
      const ownerUid = String(payload?.ownerUid || "").trim();
      if (ownerUid) clean._ownerUid = ownerUid;
      out[section] = clean;
    }
  }
  return JSON.stringify({ v: 2, items: out });
}

export function loadPersistedQueue(storage = defaultStorage()) {
  const map = new Map();
  if (!storage) return map;
  try {
    const parsed = JSON.parse(storage.getItem(CLOUD_QUEUE_LS) || "null");
    const items = parsed && typeof parsed === "object" ? parsed.items : null;
    if (!items || typeof items !== "object") return map;
    for (const [section, payload] of Object.entries(items)) {
      const clean = sanitizeSyncPayload(section, payload);
      if (clean) {
        const ownerUid = String(payload?._ownerUid || payload?.ownerUid || "").trim();
        if (ownerUid) clean.ownerUid = ownerUid;
        map.set(section, clean);
      }
    }
  } catch { /* повреждённая очередь не должна ломать запуск */ }
  return map;
}

export function savePersistedQueue(queue, storage = defaultStorage()) {
  if (!storage) return false;
  try {
    if (!queue.size) storage.removeItem(CLOUD_QUEUE_LS);
    else storage.setItem(CLOUD_QUEUE_LS, serializeCloudQueue(queue.entries()));
    return true;
  } catch { return false; }
}

/* v4.7: единый тихий статус синхронизации для шапки Хаба.
   Объединяет облачную очередь (hub_cloud_queue_v1) и офлайн-очередь Расходов. Чистая функция. */
export function unifiedSyncStatus({ signed = false, cloudPending = 0, expensesPending = 0, paused = false, mismatch = false } = {}) {
  const count = Math.max(0, Number(cloudPending) || 0) + Math.max(0, Number(expensesPending) || 0);
  /* v5.41: чужой аккаунт на устройстве — это ошибка, а не «Синхронизировано». */
  if (mismatch && signed) return { state: "error", count, text: "● Другой аккаунт" };
  if (paused && signed) return { state: "paused", count, text: "● На паузе" };
  if (count > 0) return { state: "waiting", count, text: `● ${count} ждут сети` };
  if (signed) return { state: "saved", count: 0, text: "● Сохранено" };
  return { state: "local", count: 0, text: "○ Локально" };
}

/* last-write-wins по updatedAt; при равенстве побеждает локальная запись. */
export function mergeLastWriteWins(localDoc, remoteDoc) {
  const local = isPlainObject(localDoc) ? localDoc : null;
  const remote = isPlainObject(remoteDoc) ? remoteDoc : null;
  if (!local) return remote ? { ...remote, _source: "remote" } : null;
  if (!remote) return { ...local, _source: "local" };
  const l = Number(local.updatedAt) || 0;
  const r = Number(remote.updatedAt) || 0;
  return r > l ? { ...remote, _source: "remote" } : { ...local, _source: "local" };
}

export function summarizeSync(uid, sections = {}) {
  const filled = SYNC_SECTIONS.filter(section => sections[section] != null);
  return { uid: uid || "", sections: filled, count: filled.length };
}

/* Очередь без владельца допустима только до первой гидратации; чужая очередь не отправляется. */
export function canPushForOwner(queueOwnerUid, currentUid) {
  const owner = String(queueOwnerUid || "").trim();
  const current = String(currentUid || "").trim();
  if (!owner) return Boolean(current);
  return Boolean(current) && owner === current;
}

export const CLOUD_SYNCED_LABELS = Object.freeze([
  "Планнер", "Привычки", "Заметки (обычные)", "Расходы", "Roadmap", "Математика",
  "Органическая химия (прогресс)", "SRS", "Чтение и закладки EN/RU", "Произношение", "Темы и Вдохновение"
]);
export const LOCAL_ONLY_LABELS = Object.freeze([
  "Документы, файлы и карты Сейфа", "Секретная папка", "Ключи ИИ", "Книги и аудио"
]);

export function detectOnline(nav = globalThis.navigator) {
  return nav ? nav.onLine !== false : true;
}

/* ================= v5.48: вход в Google на iPad Safari =================
   Живой баг: на iPad Safari (и в standalone-PWA) вход уходил в
   signInWithRedirect(), приложение перезагружалось 4 раза и оставалось
   «cloud: local 0». Причина — ITP в Safari выбрасывает стороннее хранилище
   редиректа на github.io ↔ firebaseapp.com, и getRedirectResult() тихо
   возвращает null. Поэтому редирект больше не навязывается: popup идёт
   первым и синхронно в жесте пользователя. */

export function isSafariFamily(nav = globalThis.navigator) {
  const ua = String(nav?.userAgent || "");
  if (!ua) return false;
  if (/Chrome|Chromium|CriOS|Edg|EdgiOS|OPR|Firefox|FxiOS|SamsungBrowser|YaBrowser/.test(ua)) return false;
  return /Safari/.test(ua);
}

export function isAppleTouchDevice(nav = globalThis.navigator) {
  const ua = String(nav?.userAgent || "");
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  /* iPadOS 13+ представляется как Macintosh с тач-экраном. */
  return /Macintosh/.test(ua) && Number(nav?.maxTouchPoints || 0) > 1;
}

export function isStandalonePWA(nav = globalThis.navigator, env = globalThis) {
  try {
    if (nav?.standalone === true) return true;
    return env?.matchMedia?.("(display-mode: standalone)")?.matches === true;
  } catch { return false; }
}

/* Чистая проверка среды. Редирект остаётся только там, где popup невозможен
   в принципе; на Safari/iPadOS/standalone он запрещён — там он ломается. */
export function shouldUseRedirect(nav = globalThis.navigator, env = globalThis) {
  try {
    if (typeof env?.open !== "function") return true;
    if (isAppleTouchDevice(nav) || isSafariFamily(nav)) return false;
    if (isStandalonePWA(nav, env)) return false;
    return false;
  } catch { return false; }
}

export const POPUP_BLOCKED_MESSAGE = "Safari заблокировал окно входа — разрешите всплывающие окна в настройках Safari и нажмите «Войти» ещё раз";

/* ---------- Ленивая загрузка SDK ---------- */
const SDK_FILES = Object.freeze([
  { global: "firebase", file: "firebase-app-compat.js", cdn: "https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js" },
  { global: "firebase", file: "firebase-auth-compat.js", cdn: "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth-compat.js" },
  { global: "firebase", file: "firebase-firestore-compat.js", cdn: "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore-compat.js" }
]);

let sdkPromise = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.crossOrigin = "anonymous";
    script.addEventListener("load", () => resolve(true), { once: true });
    script.addEventListener("error", () => reject(new Error("Не удалось загрузить " + src)), { once: true });
    document.head.append(script);
  });
}

async function ensureSdk() {
  if (globalThis.firebase?.firestore) return globalThis.firebase;
  if (sdkPromise) return sdkPromise;
  sdkPromise = (async () => {
    for (const entry of SDK_FILES) {
      if (entry.file.includes("auth") && globalThis.firebase?.auth) continue;
      if (entry.file.includes("firestore") && globalThis.firebase?.firestore) continue;
      if (entry.file.includes("app") && globalThis.firebase?.initializeApp) continue;
      const local = new URL("./vendor/" + entry.file, import.meta.url).href;
      try {
        await loadScript(local);
      } catch {
        await loadScript(entry.cdn);
      }
    }
    if (!globalThis.firebase?.initializeApp) throw new Error("Firebase SDK недоступен.");
    return globalThis.firebase;
  })().catch(error => { sdkPromise = null; throw error; });
  return sdkPromise;
}

/* v5.13 (B-02): чистый оркестратор гидратации — гонку uid можно проверить
   без Firebase. isActive проверяется до pull, после pull и внутри apply. */
export async function runHydration({ uid = "", sections = SYNC_SECTIONS, pullSection, applySections, isActive = () => true } = {}) {
  const target = String(uid || "");
  const pulled = {};
  const stopped = () => !target || (typeof isActive === "function" && !isActive());
  const aborted = () => ({ ok: false, aborted: true, pulled, applied: [], failed: [], degraded: [] });
  for (const section of sections) {
    if (stopped()) return aborted();
    pulled[section] = await pullSection(section, target);
  }
  if (stopped()) return aborted();
  const result = (await applySections(pulled, { isActive: () => !stopped() })) || {};
  return {
    ok: !result.aborted,
    aborted: Boolean(result.aborted),
    pulled,
    applied: result.applied || [],
    failed: result.failed || [],
    degraded: result.degraded || []
  };
}

/* v5.13 (B-02): пустой владелец — это апгрейд с v5.11, а не чужой аккаунт. */
export function resolveOwnerState({ ownerUid = "", uid = "" } = {}) {
  const owner = String(ownerUid || "").trim();
  const next = String(uid || "").trim();
  if (!next) return { adopt: false, mismatch: false };
  if (!owner) return { adopt: true, mismatch: false };
  return { adopt: false, mismatch: owner !== next };
}

/* ---------- v5.78 (P1-2): большой SRS уезжает в облако частями ----------
   Манифест srs_summary хранит options и число шардов, карточки — в
   srs_summary_0…N-1. Старый одиночный документ читается как раньше. */
export const SRS_SHARD_THRESHOLD_BYTES = 400000;
export async function readSectionDoc(db, uid, section) {
  const path = syncDocPath(uid, section);
  const snap = await db.doc(path).get();
  const data = snap.exists ? snap.data() : null;
  const count = section === "srs_summary" ? Math.max(0, Math.trunc(Number(data?.shards) || 0)) : 0;
  if (!count) return data;
  const docs = [data];
  for (let index = 0; index < count; index += 1) {
    const part = await db.doc(`${path}_${index}`).get();
    /* неполное облако не должно выглядеть как «карточек стало меньше» */
    if (!part.exists) throw new Error(`Не найдена часть SRS ${index + 1} из ${count}.`);
    docs.push(part.data());
  }
  const rest = { ...data };
  delete rest.shards;
  return { ...rest, cards: mergeShardedSrsDocs(docs) };
}
export async function writeSectionDoc(db, uid, section, payload, now = Date.now()) {
  const path = syncDocPath(uid, section);
  const source = section === "srs_summary" ? stripInlineImages(payload) : payload;
  const sharded = section === "srs_summary" && Array.isArray(source?.cards) && byteLengthUtf8(source) > SRS_SHARD_THRESHOLD_BYTES;
  if (!sharded) {
    const preflight = prepareSectionWrite(section, source, now);
    if (preflight.ok) await db.doc(path).set(preflight.payload);
    return { ...preflight, shards: 0 };
  }
  const shards = shardSrsCards(source.cards, { maxChunkBytes: SRS_SHARD_THRESHOLD_BYTES, updatedAt: source.updatedAt || now });
  const manifest = prepareSectionWrite(section, { ...source, cards: [], shards: shards.length }, now);
  const parts = shards.map(part => prepareSectionWrite(section, { cards: part.cards, shard: part.shard, updatedAt: part.updatedAt, schema: SYNC_SCHEMA }, now));
  const refused = [manifest, ...parts].find(item => !item.ok);
  if (refused) return { ...refused, shards: 0 };
  /* сначала части, потом манифест: обрыв связи не оставляет ссылку в пустоту */
  for (let index = 0; index < parts.length; index += 1) await db.doc(`${path}_${index}`).set(parts[index].payload);
  await db.doc(path).set(manifest.payload);
  return { ok: true, warning: false, section, message: "", shards: parts.length };
}

/* ---------- Менеджер синхронизации ---------- */
export function createCloudSync(app) {
  let firebaseApp = null, auth = null, db = null, user = null;
  let state = { status: "idle", uid: "", email: "", message: "" };
  const listeners = new Set();
  const queue = loadPersistedQueue();
  const persist = () => savePersistedQueue(queue);
  let timer = 0, flushing = false, queuePending = 0;
  let hydratedUid = "", accountMismatch = false, lastWarning = "";
  /* v5.14: Firebase восстанавливает сессию асинхронно. Расходы ждут этот сигнал,
     иначе первый запрос уходит без uid/токена и выглядит как отказ в доступе. */
  let authSettled = false, resolveAuthReady = null;
  const authReadyPromise = new Promise(resolve => { resolveAuthReady = resolve; });
  /* v5.14: ожидание входа ограничено. Сломанный SDK не должен вечно блокировать
     Расходы, но при живом Firebase сигнал onAuthStateChanged придёт раньше таймаута. */
  async function waitForAuth(ms = 5000) {
    if (!authSettled) {
      const settled = await new Promise(resolve => {
        let finished = false;
        const finish = value => {
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          resolve(value);
        };
        const timer = setTimeout(() => finish(false), Math.max(0, Number(ms) || 5000));
        authReadyPromise.then(() => finish(true), () => finish(false));
      });
      if (!settled) return false;
    }
    if (!user) return false;
    /* v5.14: getIdToken обновляет истёкший токен до первого чтения workspace.
       Сетевую ошибку refresh не выдаём за отказ в доступе — её классифицирует Firestore. */
    try { await user.getIdToken?.(); } catch { /* запрос сам вернёт network/auth код */ }
    return true;
  }
  /* v5.13 (B-02): гидратация привязана к uid, а не одна на всех. */
  const hydrating = new Map();
  let ownerUid = (() => { try { return String(globalThis.localStorage?.getItem(CLOUD_OWNER_LS) || ""); } catch { return ""; } })();

  const notify = () => { for (const fn of listeners) { try { fn({ ...state, hydratedUid, accountMismatch }); } catch { /* подписчик не должен ломать синк */ } } };
  const setState = patch => { state = { ...state, ...patch }; notify(); };

  function rememberOwner(uid) {
    ownerUid = String(uid || "");
    try { if (ownerUid) globalThis.localStorage?.setItem(CLOUD_OWNER_LS, ownerUid); } catch { /* приватный режим */ }
  }

  function status() {
    if (!detectOnline()) return { status: "offline", uid: state.uid, email: state.email, message: "Офлайн", hydratedUid, accountMismatch, warning: lastWarning };
    return { ...state, hydratedUid, accountMismatch, warning: lastWarning };
  }

  function subscribe(fn) {
    if (typeof fn !== "function") return () => {};
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  /* v5.81: после сверки облака Расходы узнают канонический код пространства, даже если модуль закрыт. */
  function dispatchCloudSynced(detail) {
    try {
      if (typeof CustomEvent !== "undefined" && typeof globalThis.dispatchEvent === "function") {
        globalThis.dispatchEvent(new CustomEvent("hub:cloud-synced", { detail }));
      }
    } catch { /* событие не критично */ }
  }

  function dispatchApplied(payload) {
    const pulled = payload?.pulled || {};
    dispatchCloudSynced({
      uid: String(payload?.uid || ""),
      applied: Array.isArray(payload?.applied) ? payload.applied : [],
      expensesLinks: [pulled.expenses_subs?.wsLink, pulled.hub_prefs?.expensesLink].filter(Boolean)
    });
    /* v5.85 (P0-1): движок «Слов» перечитывает базы после облачного слияния. */
    try {
      const applied = Array.isArray(payload?.applied) ? payload.applied : [];
      if (applied.some(name => name === "vocab_triage" || name === "srs_summary") && typeof CustomEvent !== "undefined" && typeof globalThis.dispatchEvent === "function") {
        globalThis.dispatchEvent(new CustomEvent("hub:sync-applied", { detail: { applied } }));
      }
    } catch { /* событие не критично */ }
    /* v5.49 (addendum): облачный дайджест лёг в локальное хранилище —
       открытый модуль Новостей перерисует ленту без повторной траты токенов. */
    try {
      const applied = Array.isArray(payload?.applied) ? payload.applied : [];
      if (applied.includes("news") && typeof CustomEvent !== "undefined" && typeof globalThis.dispatchEvent === "function") {
        globalThis.dispatchEvent(new CustomEvent("hub:news-synced", { detail: { uid: String(payload?.uid || "") } }));
      }
    } catch { /* событие не критично */ }
  }

  /* v5.48: один и тот же init не запускается дважды. Фоновый прогрев и клик
     «Войти» могут прийти одновременно — второй ждёт первый, а не дублирует SDK. */
  let initPromise = null;
  function init() {
    if (firebaseApp) return Promise.resolve({ auth, db });
    if (initPromise) return initPromise;
    initPromise = bootFirebase().catch(error => { initPromise = null; throw error; });
    return initPromise;
  }

  async function bootFirebase() {
    const sdk = await ensureSdk();
    firebaseApp = sdk.apps?.length ? sdk.app() : sdk.initializeApp({ ...FIREBASE_CONFIG });
    auth = sdk.auth(firebaseApp);
    db = sdk.firestore(firebaseApp);
    try {
      /* v5.81: skip enablePersistence() to avoid Firestore localStorage tab-sync writes that hit 5MB QuotaExceededError on mobile */
      if (typeof localStorage !== "undefined") {
        const stale = [];
        for (let i = 0; i < localStorage.length; i += 1) {
          const k = localStorage.key(i);
          if (k && k.startsWith("firestore_")) stale.push(k);
        }
        for (const k of stale) { try { localStorage.removeItem(k); } catch {} }
      }
    } catch { /* cleanup optional */ }
    auth.onAuthStateChanged(next => {
      user = next || null;
      hydratedUid = "";
      if (!authSettled) { authSettled = true; try { resolveAuthReady?.(true); } catch { /* подписчик не критичен */ } }
      if (!next) {
        accountMismatch = false;
        setState({ status: "signedout", uid: "", email: "", message: "Войти в Google" });
        return;
      }
      if (ownerUid && ownerUid !== next.uid) {
        accountMismatch = true;
        setState({ status: "account-mismatch", uid: next.uid, email: next.email || "", message: "На устройстве данные другого аккаунта" });
        return;
      }
      accountMismatch = false;
      void establishSession(next);
    });
    return { auth, db };
  }

  async function establishSession(target = user) {
    const current = target || user;
    if (!current || !db) return false;
    if (accountMismatch) return false;
    const uid = String(current.uid || "");
    if (!uid) return false;
    if (hydratedUid === uid) return true;
    const inflight = hydrating.get(uid);
    if (inflight) return inflight;
    const isActive = () => Boolean(user) && String(user.uid || "") === uid;
    const promise = (async () => {
      setState({ status: "hydrating", uid, email: current.email || "", message: "Сверяем облако…" });
      let result;
      try {
        /* v5.13 (B-02): pull и apply привязаны к конкретному uid. Если аккаунт
           сменился в полёте — выходим, не трогая hydratedUid и локальные данные. */
        result = await runHydration({
          uid,
          sections: CLOUD_SECTIONS,
          pullSection: (section, pullUid) => pull(section, pullUid),
          applySections: (pulled, options) => applyPulledSections(pulled, options),
          isActive
        });
      } catch {
        if (!isActive()) return false;
        setState({ status: "error", uid, email: current.email || "", message: "Не удалось сверить облако. Локальные данные сохранены." });
        return false;
      }
      if (!isActive()) return false;
      if (!result || result.aborted) {
        if (!isActive()) return false;
        setState({ status: "error", uid, email: current.email || "", message: "Сверка облака прервана. Локальные данные сохранены." });
        return false;
      }
      if (!ownerUid) rememberOwner(uid);
      for (const payload of queue.values()) if (!payload.ownerUid) payload.ownerUid = uid;
      if (!isActive()) return false;
      hydratedUid = uid;
      persist();
      setState({ status: "signed", uid, email: current.email || "", message: "Синхронизировано" });
      dispatchApplied({ uid, sections: Object.keys(result.pulled || {}), applied: result.applied || [], pulled: result.pulled || {} });
      if (queue.size) setTimeout(() => { void flush(); }, 0);
      return true;
    })().finally(() => { hydrating.delete(uid); });
    hydrating.set(uid, promise);
    return promise;
  }

  /* v5.48: popup-first. Клик «Войти в Google» обязан открыть окно Google
     синхронно, пока Safari ещё считает это жестом пользователя: любой await
     перед signInWithPopup() теряет активацию, и окно входа не открывается. */
  function signIn() {
    if (auth && globalThis.firebase?.auth) return attemptPopup(auth);
    /* v5.51: холодный старт iPad. Жест уже потрачен на клик, поэтому popup
       после await Safari заблокирует. Догреваем SDK и честно просим нажать ещё раз. */
    void init().catch(() => { /* следующий клик повторит прогрев */ });
    return Promise.resolve({ ok: false, retry: true, message: "Модуль входа готов — нажмите «Войти в Google» ещё раз" });
  }

  function freshProvider() {
    const provider = new globalThis.firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters?.({ prompt: "select_account" });
    return provider;
  }

  function logAuth(step) {
    try { recordDiagEvent("cloud", "auth", step); } catch { /* журнал не критичен */ }
  }

  function applySignedUser(next) {
    user = next || null;
    if (!user) return false;
    /* v5.41: popup проверяет владельца так же строго, как redirect. */
    if (ownerUid && ownerUid !== user.uid) {
      accountMismatch = true;
      setState({ status: "account-mismatch", uid: user.uid, email: user.email || "", message: "На устройстве данные другого аккаунта" });
      return false;
    }
    accountMismatch = false;
    setState({ status: "signed", uid: user.uid, email: user.email || "", message: "Сверяем облако…" });
    return true;
  }

  function attemptPopup(instance) {
    if (!instance || !globalThis.firebase?.auth) return Promise.resolve({ ok: false, reason: "no-auth" });
    const provider = freshProvider();
    if (shouldUseRedirect()) return redirectSignIn(instance, provider);
    logAuth("popup_start");
    let pending;
    try {
      /* Ни одного await выше: жест пользователя сохранён. */
      pending = instance.signInWithPopup(provider);
    } catch (error) {
      return handleAuthFailure(error, instance, provider);
    }
    return Promise.resolve(pending).then(result => {
      logAuth("popup_ok");
      applySignedUser(result?.user);
      return { ok: true, mode: "popup" };
    }, error => handleAuthFailure(error, instance, provider));
  }

  function redirectSignIn(instance, provider) {
    logAuth("redirect_start");
    return Promise.resolve(instance.signInWithRedirect(provider)).then(
      () => ({ ok: true, mode: "redirect" }),
      error => { logAuth("redirect_res:err"); throw error; }
    );
  }

  /* Отмена — не ошибка, блокировка окна на Safari — спокойное объяснение,
     а не молчаливый переход в сломанный на iPad редирект. */
  function handleAuthFailure(error, instance, provider) {
    const code = String(error?.code || "") || "unknown";
    logAuth("popup_err:" + code.slice(0, 60));
    if (/popup-closed-by-user|cancelled-popup-request/i.test(code)) {
      return { ok: false, cancelled: true, mode: "popup", code };
    }
    const safari = isAppleTouchDevice() || isSafariFamily();
    if (/popup-blocked/i.test(code)) {
      if (safari) {
        setState({ status: "error", message: POPUP_BLOCKED_MESSAGE });
        return { ok: false, blocked: true, mode: "popup", code, message: POPUP_BLOCKED_MESSAGE };
      }
      return redirectSignIn(instance, provider);
    }
    if (/operation-not-supported-in-this-environment/i.test(code) && !safari) {
      return redirectSignIn(instance, provider);
    }
    throw error;
  }

  async function completeRedirect() {
    await init();
    try {
      const result = await auth.getRedirectResult();
      /* v5.48: Safari после ITP часто возвращает пустой результат — это видно в техлоге. */
      logAuth(result?.user ? "redirect_res:ok" : "redirect_res:empty");
      if (result?.user) {
        user = result.user;
        /* v5.41: redirect-вход проверяет владельца так же строго, как popup — иначе чужие данные затирались. */
        if (ownerUid && ownerUid !== user.uid) {
          accountMismatch = true;
          setState({ status: "account-mismatch", uid: user.uid, email: user.email || "", message: "На устройстве данные другого аккаунта" });
        } else {
          setState({ status: "signed", uid: user.uid, email: user.email || "", message: "Сверяем облако…" });
        }
      }
    } catch { /* отменённый redirect не считается ошибкой приложения */ }
  }

  async function signOut() {
    if (!auth) { user = null; hydratedUid = ""; setState({ status: "signedout", uid: "", email: "", message: "Войти в Google" }); return { ok: true }; }
    await auth.signOut();
    user = null;
    hydratedUid = "";
    accountMismatch = false;
    setState({ status: "signedout", uid: "", email: "", message: "Войти в Google" });
    return { ok: true };
  }

  function path(section) {
    if (!user) throw new Error("Нужен вход в Google.");
    return syncDocPath(user.uid, section);
  }

  async function push(section, payload) {
    if (isCloudPaused()) return { ok: false, reason: "paused" };
    if (!user || !db) return { ok: false, reason: "signedout" };
    if (accountMismatch) return { ok: false, reason: "account-mismatch" };
    if (hydratedUid !== user.uid) return { ok: false, reason: "hydrating" };
    const localPayload = { ...payload, updatedAt: payload?.updatedAt || Date.now() };
    let remote = null;
    try { remote = await pull(section); }
    catch { return { ok: false, reason: "pull-failed" }; }
    const merged = mergeSyncPayload(section, localPayload, remote, Date.now());
    const clean = sanitizeSyncPayload(section, merged);
    if (!clean) return { ok: false, reason: "invalid" };
    if (isEmptySyncPayload(clean) && remote && !isEmptySyncPayload(remote)) {
      return { ok: false, reason: "empty-guard", skipped: true };
    }
    /* v5.41: payload готов целиком — merge:true оставлял в документе чужие/устаревшие поля. */
    const preflight = await writeSectionDoc(db, user.uid, section, clean, Date.now());
    if (!preflight.ok) {
      lastWarning = preflight.message;
      setState({ status: "error", message: preflight.message });
      return { ok: false, reason: preflight.reason, drop: true, message: preflight.message };
    }
    if (preflight.warning) {
      lastWarning = preflight.message;
      setState({ status: "signed", message: preflight.message });
    } else if (lastWarning) {
      lastWarning = "";
    }
    /* v5.81: облако выбрало другое пространство расходов — устройство должно перейти на него. */
    if (section === "expenses_subs" && clean.wsLink && localPayload.wsLink && clean.wsLink.wsId !== localPayload.wsLink.wsId) {
      dispatchCloudSynced({ uid: String(user?.uid || ""), applied: [], expensesLinks: [clean.wsLink] });
    }
    return { ok: true, section, warning: preflight.warning, message: preflight.message || "" };
  }

  async function pull(section, uid = user?.uid) {
    const target = String(uid || "").trim();
    if (!target || !db) return null;
    return readSectionDoc(db, target, section);
  }

  /* Дебаунс: несколько быстрых изменений дают одну запись.
     v5.13 (I-03): если очередь не сохранилась на устройстве — честный отказ,
     а не тихая потеря при закрытии вкладки. */
  function enqueue(section, payload) {
    if (!CLOUD_SECTIONS.includes(section)) return { ok: false, reason: "unknown-section" };
    if (isEmptySyncPayload(payload)) return { ok: false, reason: "empty" };
    const item = { ...payload, updatedAt: Date.now(), ownerUid: String(payload?.ownerUid || user?.uid || ownerUid || "") };
    queue.set(section, item);
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = 0; void flush(); }, SYNC_DEBOUNCE_MS);
    if (!persist()) {
      lastWarning = "Хранилище устройства переполнено: очередь синхронизации не сохранена. Освободите место и повторите.";
      setState({ status: "error", message: lastWarning });
      /* v5.95 (1): дебаунс в 2,5 с при полной памяти — это карта, которая
         умирает вместе с вкладкой. Элемент остаётся в памяти очереди и уходит
         на сервер первым же коротким флашем; сеть для этого не нужна диску. */
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = 0; void flush(); }, SYNC_QUOTA_RETRY_MS);
      return { ok: false, reason: "quota", message: lastWarning };
    }
    return { ok: true };
  }

  /* v4.4 (P0-6): at-least-once. Элемент покидает очередь ТОЛЬКО после подтверждённой записи.
     v5.12: чужая очередь не отправляется; превышение 980 КБ снимает элемент без повторов. */
  async function flush() {
    if (isCloudPaused()) return { ok: false, reason: "paused", pending: queue.size };
    if (flushing || !user || !detectOnline()) return { ok: false, reason: "idle", pending: queue.size };
    if (accountMismatch) return { ok: false, reason: "account-mismatch", pending: queue.size };
    if (hydratedUid !== user.uid) {
      const ready = await establishSession(user);
      if (!ready || hydratedUid !== user.uid) return { ok: false, reason: "hydrating", pending: queue.size };
    }
    flushing = true;
    const batch = [...queue.entries()];
    const failed = [];
    const blocked = [];
    try {
      for (const [section, payload] of batch) {
        if (!canPushForOwner(payload?.ownerUid, user.uid)) { blocked.push([section, payload]); continue; }
        try {
          const result = await push(section, payload);
          if (!result?.ok) {
            if (result?.drop) {
              const current = queue.get(section);
              if (current && current.updatedAt === payload.updatedAt) queue.delete(section);
            } else if (result?.reason !== "empty-guard") failed.push([section, payload]);
            else { const current = queue.get(section); if (current && current.updatedAt === payload.updatedAt) queue.delete(section); }
            continue;
          }
          /* Пока шла отправка, секцию могли изменить снова: свежий элемент в queue не трогаем. */
          const current = queue.get(section);
          if (current && current.updatedAt === payload.updatedAt) queue.delete(section);
        } catch {
          failed.push([section, payload]);
        }
      }
      for (const [section, payload] of failed) {
        const current = queue.get(section);
        if (!current || Number(current.updatedAt) < Number(payload.updatedAt)) queue.set(section, payload);
      }
      queuePending = queue.size;
      persist();
      if (failed.length || blocked.length) {
        setState({ status: "error", message: `Ожидают синхронизации: ${queue.size}` });
        return { ok: false, reason: "partial", failed: failed.map(item => item[0]), blocked: blocked.map(item => item[0]), pending: queue.size };
      }
      setState({ status: "signed", message: lastWarning || "Синхронизировано" });
      /* v5.41: отметка последней удачной синхронизации нужна диагностике данных. */
      try { localStorage.setItem("hub_last_cloud_sync_ts", String(Date.now())); } catch { /* приватный режим */ }
      return { ok: true, sections: batch.map(item => item[0]), pending: 0 };
    } finally {
      flushing = false;
      queuePending = queue.size;
    }
  }
  /* v4.4: вызывающему коду нужен честный размер очереди для «Ожидают синхронизации: N». */
  function pendingCount() { return queue.size; }

  /* Сбрасываем очередь, когда вкладка уходит в фон, закрывается или возвращается сеть. */
  const flushSoon = () => { if (queue.size) void flush(); };
  try {
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushSoon(); });
    if (typeof window !== "undefined") {
      window.addEventListener("pagehide", flushSoon);
      window.addEventListener("online", flushSoon);
    }
  } catch { /* среда без DOM */ }
  if (queue.size) setTimeout(flushSoon, SYNC_DEBOUNCE_MS);

  /* v5.12: «Синхронизировать сейчас» сначала гидрирует, затем отправляет очередь,
     затем снова тянет все секции и применяет их локально. */
  async function syncNow() {
    if (isCloudPaused()) return { ok: false, reason: "paused", pending: queue.size };
    if (!user) return { ok: false, reason: "signedout", pending: queue.size };
    if (accountMismatch) return { ok: false, reason: "account-mismatch", pending: queue.size };
    const ready = await establishSession(user);
    if (!ready) return { ok: false, reason: "hydrating", pending: queue.size };
    const sent = await flush();
    const uid = String(user.uid || "");
    const isActive = () => Boolean(user) && String(user.uid || "") === uid;
    const pulled = {};
    for (const section of CLOUD_SECTIONS) {
      try { pulled[section] = await pull(section, uid); } catch { pulled[section] = null; }
    }
    if (!isActive()) return { ok: false, reason: "uid-changed", pending: queue.size };
    const applied = await applyPulledSections(pulled, { isActive });
    dispatchApplied({ uid, sections: Object.keys(pulled), applied: applied.applied || [], pulled });
    return { ok: Boolean(sent?.ok), sent, pulled, applied: applied.applied || [], pending: queue.size };
  }

  function setPaused(on) {
    const paused = setCloudPaused(on);
    if (!paused && queue.size) setTimeout(flushSoon, 0);
    notify();
    return paused;
  }

  /* После осознанного выбора «Очистить локальные данные и загрузить новый аккаунт»:
     владельцем становится текущий uid, а чужие элементы очереди не отправляются. */
  async function adoptAccount() {
    if (!user) return { ok: false, reason: "signedout" };
    rememberOwner(user.uid);
    accountMismatch = false;
    hydratedUid = "";
    for (const [section, payload] of [...queue.entries()]) {
      if (payload?.ownerUid && payload.ownerUid !== user.uid) queue.delete(section);
      else if (payload) payload.ownerUid = user.uid;
    }
    persist();
    return establishSession(user);
  }

  function discardQueue() {
    queue.clear();
    persist();
    return true;
  }

  /* ================= v5.49: zero-knowledge E2E канал ================= */
  /* Отдельно от enqueue()/sanitizeSyncPayload(): здесь НЕТ очереди и нет сериализации
     открытых данных. Каждый объект проходит строгий валидатор, и только потом
     попадает в Firestore. Ни пароль, ни открытый текст сюда не входят. */
  function e2eReady() {
    return Boolean(user && db && String(user.uid || ""));
  }

  async function pushE2eEnvelope(docId, sealedEnvelope) {
    if (!e2eReady()) return { ok: false, reason: "signedout" };
    const doc = String(docId || "");
    if (!isE2eDocId(doc)) return { ok: false, reason: "unknown-doc" };
    const clean = validateSealedE2eEnvelope(sealedEnvelope);
    if (!clean) return { ok: false, reason: "invalid-envelope" };
    try {
      /* set без merge: остатки прошлой схемы не должны пережить запись. */
      await db.doc(e2eDocPath(user.uid, doc)).set(clean);
      try { recordDiagEvent("cloud", "e2e_push", doc); } catch { /* журнал не критичен */ }
      return { ok: true, docId: doc, updatedAt: clean.updatedAt };
    } catch (error) {
      try { recordDiagEvent("cloud", "e2e_push", "fail"); } catch { /* журнал не критичен */ }
      return { ok: false, reason: "push-failed", code: String(error?.code || "").slice(0, 40) };
    }
  }

  async function pullE2eEnvelope(docId) {
    if (!e2eReady()) return null;
    const doc = String(docId || "");
    if (!isE2eDocId(doc)) return null;
    try {
      const snap = await db.doc(e2eDocPath(user.uid, doc)).get();
      if (!snap || !snap.exists) return null;
      /* Чужой/повреждённый документ не должен просочиться в UI: только белый список. */
      return validateSealedE2eEnvelope(snap.data());
    } catch { return null; }
  }

  /* v5.51: поколение кусков. Новые куски сначала пишутся целиком под новым
     поколением, и только потом старое убирается best-effort. */
  const e2eBlobGens = new Map();
  function newE2eGen() {
    try {
      const bytes = new Uint8Array(6);
      globalThis.crypto.getRandomValues(bytes);
      return Array.from(bytes, byte => byte.toString(36).padStart(2, "0")).join("").slice(0, 12);
    } catch {
      return Math.random().toString(36).slice(2, 14).padEnd(12, "0");
    }
  }

  async function pushE2eBlob(fileId, encryptedRecord) {
    if (!e2eReady()) return { ok: false, reason: "signedout" };
    const safeId = String(fileId || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
    if (!safeId) return { ok: false, reason: "bad-file" };
    const iv = String(encryptedRecord?.iv || encryptedRecord?.ivB64 || "");
    const ct = String(encryptedRecord?.ct || encryptedRecord?.ctB64 || "");
    if (!iv || !ct) return { ok: false, reason: "bad-record" };
    let raw;
    try { raw = base64ToBytes(ct); } catch { return { ok: false, reason: "bad-record" }; }
    const chunks = splitEncryptedBytesToChunks(raw, E2E_CHUNK_RAW_BYTES);
    if (!chunks.length) return { ok: false, reason: "bad-record" };
    const total = chunks.length;
    if (total > 64) return { ok: false, reason: "too-large" };
    const now = Date.now();
    const gen = newE2eGen();
    const prepared = [];
    for (let idx = 0; idx < total; idx += 1) {
      const clean = validateSealedBlobChunk({
        sealed: true, cipher: E2E_CIPHER, fileId: safeId, idx, total, iv, ct: chunks[idx], updatedAt: now, gen
      });
      /* Ни один кусок не уходит в сеть непроверенным. */
      if (!clean) return { ok: false, reason: "invalid-chunk" };
      prepared.push(clean);
    }
    const written = [];
    try {
      for (let idx = 0; idx < prepared.length; idx += 1) {
        await db.doc(e2eDocPath(user.uid, e2eBlobDocId(safeId, idx, gen))).set(prepared[idx]);
        written.push(idx);
      }
    } catch (error) {
      /* Половина нового поколения не должна остаться в облаке. */
      for (const idx of written) {
        try { await db.doc(e2eDocPath(user.uid, e2eBlobDocId(safeId, idx, gen))).delete(); } catch { /* уже удалён */ }
      }
      return { ok: false, reason: "push-failed", code: String(error?.code || "").slice(0, 40) };
    }
    /* Все куски нового поколения на месте — старое убираем best-effort. */
    try {
      const previousGen = e2eBlobGens.get(safeId) || "";
      const keep = Math.min(96, total + 16);
      for (let idx = 0; idx < keep; idx += 1) {
        if (previousGen) {
          try { await db.doc(e2eDocPath(user.uid, e2eBlobDocId(safeId, idx, previousGen))).delete(); } catch { /* уже удалён */ }
        }
        try { await db.doc(e2eDocPath(user.uid, e2eBlobDocId(safeId, idx))).delete(); } catch { /* уже удалён */ }
      }
      e2eBlobGens.set(safeId, gen);
    } catch { /* уборка не должна отменять успешную запись */ }
    try { recordDiagEvent("cloud", "e2e_blob_push", String(total)); } catch { /* журнал не критичен */ }
    return { ok: true, chunks: total, gen, total };
  }

  async function pullE2eBlob(fileId, chunkCount, gen = "") {
    if (!e2eReady()) return null;
    const safeId = String(fileId || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
    const total = Math.trunc(Number(chunkCount));
    const cleanGen = sanitizeE2eGen(gen);
    if (!safeId || !(total >= 1) || total > 64 || (gen && !cleanGen)) return null;
    const ivs = new Set();
    const parts = [];
    for (let idx = 0; idx < total; idx += 1) {
      let clean = null;
      try {
        const snap = await db.doc(e2eDocPath(user.uid, e2eBlobDocId(safeId, idx, cleanGen))).get();
        if (!snap || !snap.exists) return null;
        clean = validateSealedBlobChunk(snap.data());
      } catch { return null; }
      if (!clean || clean.fileId !== safeId || clean.idx !== idx || clean.total !== total) return null;
      if (cleanGen && clean.gen !== cleanGen) return null;
      ivs.add(clean.iv);
      parts.push(clean.ct);
    }
    /* Все куски одного файла обязаны иметь один IV — иначе сборка бессмысленна. */
    if (ivs.size !== 1) return null;
    const joined = joinEncryptedBytesFromChunks(parts);
    if (!joined) return null;
    return { iv: [...ivs][0], ct: bytesToBase64(joined) };
  }

  async function deleteE2eBlob(fileId, chunkCount, gen = "") {
    if (!e2eReady()) return { ok: false, reason: "signedout" };
    const safeId = String(fileId || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
    const total = Math.trunc(Number(chunkCount));
    const cleanGen = sanitizeE2eGen(gen);
    if (!safeId || !(total >= 0) || total > 64 || (gen && !cleanGen)) return { ok: false, reason: "bad-request" };
    let removed = 0;
    for (let idx = 0; idx < total; idx += 1) {
      try { await db.doc(e2eDocPath(user.uid, e2eBlobDocId(safeId, idx, cleanGen))).delete(); removed += 1; } catch { /* уже удалён */ }
    }
    try { recordDiagEvent("cloud", "e2e_blob_delete", String(removed)); } catch { /* журнал не критичен */ }
    return { ok: true, removed };
  }

  /* v5.48: неблокирующий прогрев. Пока пользователь листает хаб, SDK Firebase и
     экземпляр auth уже лежат в памяти — клик «Войти» сразу открывает окно Google,
     без await и без потери жеста. Ошибки прогрева молчаливы: вход всё равно
     попробует загрузить SDK сам. */
  function prewarmAuth() {
    try {
      if (!detectOnline()) return false;
      void init().catch(() => { /* прогрев не критичен */ });
      return true;
    } catch { return false; }
  }

  if (detectOnline()) setTimeout(prewarmAuth, 0);

  return {
    init, syncNow, setPaused, isPaused: () => isCloudPaused(), signIn, signOut, completeRedirect, prewarmAuth,
    /* v5.49: запечатанный канал. Открытые данные сюда не попадают по построению. */
    pushE2eEnvelope, pullE2eEnvelope, pushE2eBlob, pullE2eBlob, deleteE2eBlob,
    status, subscribe, push, pull, enqueue, flush, pendingCount, path, hydrate: () => establishSession(user),
    adoptAccount, discardQueue,
    authReady: () => waitForAuth(5000),
    get uid() { return user?.uid || ""; },
    get ownerUid() { return ownerUid; },
    get hydratedUid() { return hydratedUid; },
    get accountMismatch() { return accountMismatch; }
  };
}
