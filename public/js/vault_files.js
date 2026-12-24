
/* v4.6 MONOLITH: локальное зашифрованное хранилище файлов Сейфа документов (P1-1).
   - Файлы (фото/сканы/PDF) шифруются AES-256-GCM (encryptBytes, случайный IV) ДО записи.
   - Шифротекст лежит в IndexedDB `hub_vault_db`, store `encrypted_files` (по одной записи на файл).
     В localStorage файлы НЕ кладутся.
   - Ключ каждого файла — случайный 256-бит, хранится только внутри шифроконтейнера документов
     (под Паролем №2). Без пароля файл не расшифровать даже с флешки.
   - СТРОГАЯ ПРИВАТНОСТЬ: модуль не делает сетевых запросов; файлы не уходят ни в Firebase, ни в ИИ.
   - Фото скидочных карт — отдельная база `hub_cards_db` (без пароля, только на устройстве).
   Ядро (pack/unpack, in-memory запасной стор) работает и в Node для тестов. */

import { encryptBytes, decryptBytes, importAesKey, randomFileKeyBytes, bytesToBase64, base64ToBytes, IV_BYTES } from "./crypto_local.js";

export const VAULT_DB_NAME = "hub_vault_db";
export const VAULT_FILES_STORE = "encrypted_files";
export const CARDS_DB_NAME = "hub_cards_db";
export const CARDS_IMAGES_STORE = "card_images";
export const VAULT_FILES_BACKUP_DIR = "vault_files";
export const VAULT_FILE_MAX_BYTES = 20 * 1024 * 1024;
/* v5.49: облачные границы. Фото до 1 МБ уходят БЕЗ пережатия — пользователь
   просил сохранять высокое качество. Пережатие включается только выше 1 МБ
   и идёт мягко, без «убийства» картинки до 650 КБ. */
export const VAULT_CLOUD_IMAGE_TARGET_BYTES = 1024 * 1024;
export const VAULT_CLOUD_MAX_FILE_BYTES = 3 * 1024 * 1024;
/* Лестница мягкого сжатия: сначала качество, потом уже размер стороны. */
export const VAULT_CLOUD_IMAGE_STEPS = Object.freeze([
  { maxEdge: 2400, quality: 0.92 },
  { maxEdge: 2400, quality: 0.86 },
  { maxEdge: 2400, quality: 0.80 },
  { maxEdge: 1800, quality: 0.82 }
]);
export const VAULT_FILE_MIME_RE = /^(image\/[a-z0-9.+-]+|application\/pdf)$/i;

/* ---------- Формат .enc: 12 байт IV + шифротекст (AES-GCM с тегом) ---------- */
export function packEncrypted(payload) {
  const iv = base64ToBytes(payload?.ivB64);
  const ct = base64ToBytes(payload?.ctB64);
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv, 0);
  out.set(ct, iv.length);
  return out;
}

export function unpackEncrypted(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (data.length <= IV_BYTES + 16) throw new Error("Файл Сейфа повреждён.");
  return { ivB64: bytesToBase64(data.subarray(0, IV_BYTES)), ctB64: bytesToBase64(data.subarray(IV_BYTES)) };
}

export function normalizeFileMeta(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = String(raw.id || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
  const keyB64 = String(raw.keyB64 || "");
  if (!id || !keyB64) return null;
  const mime = String(raw.mime || "application/octet-stream").slice(0, 80);
  return {
    id,
    keyB64,
    name: String(raw.name || "файл").slice(0, 120),
    mime,
    size: Math.max(0, Number(raw.size) || 0),
    kind: /^image\//i.test(mime) ? "image" : (/pdf/i.test(mime) ? "pdf" : "file"),
    createdAt: Number(raw.createdAt || 0) || Date.now(),
    /* v5.49: сколько запечатанных кусков файла лежит в облаке. Само число
       хранится только внутри шифроконтейнера документов. */
    cloudChunks: Math.max(0, Math.trunc(Number(raw.cloudChunks)) || 0)
  };
}

export function newFileId() {
  return `vf_${Date.now().toString(36)}${Array.from(randomFileKeyBytes().subarray(0, 4), b => b.toString(16).padStart(2, "0")).join("")}`;
}

/* ---------- Низкоуровневый key-value поверх IndexedDB (с запасным in-memory) ---------- */
function createStore(dbName, storeName) {
  const memory = new Map();
  let dbPromise = null;
  const hasIdb = () => typeof indexedDB !== "undefined" && indexedDB;
  function open() {
    if (!hasIdb()) return Promise.resolve(null);
    if (dbPromise) return dbPromise;
    /* v5.41: неудачное/просроченное открытие больше не кэшируется навсегда — иначе Сейф «умирал» до перезагрузки. */
    let expired = false;
    const attempt = new Promise(resolve => {
      const settle = value => { if (!expired) { expired = true; resolve(value); } };
      try {
        const req = indexedDB.open(dbName, 1);
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains(storeName)) req.result.createObjectStore(storeName, { keyPath: "id" });
        };
        const timer = setTimeout(() => {
          expired = true;
          try { req.result?.close?.(); } catch { /* открытие ещё не завершилось */ }
          resolve(null);
        }, 5000);
        req.onsuccess = () => {
          clearTimeout(timer);
          if (expired) { try { req.result?.close?.(); } catch { /* уже закрыта */ } return; }
          expired = true;
          const db = req.result;
          /* v5.13 (I-11): чужая вкладка обновила схему — закрываем свою копию. */
          try {
            db.onversionchange = () => { try { db.close(); } catch { /* уже закрыта */ } dbPromise = null; };
            db.onclose = () => { dbPromise = null; };
          } catch { /* старый браузер */ }
          resolve(db);
        };
        req.onerror = () => { clearTimeout(timer); dbPromise = null; settle(null); };
        req.onblocked = () => { clearTimeout(timer); dbPromise = null; settle(null); };
      } catch { dbPromise = null; settle(null); }
    });
    dbPromise = attempt;
    attempt.catch(() => { if (dbPromise === attempt) dbPromise = null; });
    return attempt;
  }
  async function run(mode, fn) {
    const db = await open();
    if (!db) return null;
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(storeName, mode);
        const req = fn(tx.objectStore(storeName));
        tx.oncomplete = () => resolve(req?.result ?? true);
        tx.onerror = () => reject(tx.error || new Error("IndexedDB: ошибка записи."));
        tx.onabort = () => reject(tx.error || new Error("IndexedDB: транзакция отменена."));
      } catch (error) { reject(error); }
    });
  }
  return {
    async put(record) {
      const db = await open();
      /* v5.13 (B-08): без IndexedDB НЕ притворяемся, что файл сохранён —
         иначе вызывающий код создал бы метаданные без байтов (сирота). */
      if (!db) throw new Error("IndexedDB недоступна: файл не сохранён на устройстве.");
      return run("readwrite", store => store.put(record));
    },
    async get(id) {
      const db = await open();
      if (!db) return memory.get(id) || null;
      return (await run("readonly", store => store.get(id))) || null;
    },
    async remove(id) {
      const db = await open();
      if (!db) { memory.delete(id); return true; }
      return run("readwrite", store => store.delete(id));
    },
    async keys() {
      const db = await open();
      if (!db) return [...memory.keys()];
      const list = await run("readonly", store => store.getAllKeys());
      return Array.isArray(list) ? list.map(String) : [];
    },
    async clear() {
      const db = await open();
      if (!db) { memory.clear(); return true; }
      return run("readwrite", store => store.clear());
    }
  };
}

const vaultStore = createStore(VAULT_DB_NAME, VAULT_FILES_STORE);
const cardsStore = createStore(CARDS_DB_NAME, CARDS_IMAGES_STORE);

/* ---------- Файлы Сейфа ---------- */
/* Шифрует байты и пишет в IndexedDB. Возвращает метаданные (с ключом — их кладут В ШИФРОКОНТЕЙНЕР). */
export async function storeEncryptedFile(bytes, { name = "файл", mime = "application/octet-stream" } = {}) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (!data.length) throw new Error("Файл пустой.");
  if (data.length > VAULT_FILE_MAX_BYTES) throw new Error("Файл больше 20 МБ.");
  if (!VAULT_FILE_MIME_RE.test(String(mime))) throw new Error("Допустимы только фото и PDF.");
  const keyBytes = randomFileKeyBytes();
  const key = await importAesKey(keyBytes);
  const sealed = await encryptBytes(data, key);
  const id = newFileId();
  const packed = packEncrypted(sealed);
  await vaultStore.put({ id, blob: packed, size: packed.length, createdAt: Date.now() });
  return normalizeFileMeta({ id, keyB64: bytesToBase64(keyBytes), name, mime, size: data.length });
}

export async function loadDecryptedFile(meta) {
  const info = normalizeFileMeta(meta);
  if (!info) throw new Error("Нет данных о файле.");
  const record = await vaultStore.get(info.id);
  if (!record?.blob) throw new Error("Файл не найден на этом устройстве.");
  const key = await importAesKey(base64ToBytes(info.keyB64));
  return decryptBytes(unpackEncrypted(record.blob), key);
}

export async function deleteEncryptedFile(id) {
  try { await vaultStore.remove(String(id)); return true; } catch { return false; }
}

export async function listEncryptedFileIds() {
  try { return await vaultStore.keys(); } catch { return []; }
}

/* Удаляет «осиротевшие» шифрофайлы, на которые не ссылается ни один документ. */
export async function purgeOrphans(keepIds) {
  const keep = new Set((keepIds || []).map(String));
  let removed = 0;
  for (const id of await listEncryptedFileIds()) {
    if (keep.has(id)) continue;
    if (await deleteEncryptedFile(id)) removed += 1;
  }
  return removed;
}

/* ---------- USB-бэкап: СЫРОЙ шифротекст (vault_files/<id>.enc) + метаданные ---------- */
export function vaultFileEntryName(id) { return `${VAULT_FILES_BACKUP_DIR}/${String(id).replace(/[^A-Za-z0-9_-]/g, "")}.enc`; }
export const VAULT_FILES_INDEX = `${VAULT_FILES_BACKUP_DIR}/index.json`;

export async function exportEncryptedFilesForBackup() {
  const entries = [];
  const index = { kind: "vault_files", cipher: "AES-256-GCM", format: "iv12+ciphertext", files: [] };
  for (const id of await listEncryptedFileIds()) {
    try {
      const record = await vaultStore.get(id);
      if (!record?.blob) continue;
      const bytes = record.blob instanceof Uint8Array ? record.blob : new Uint8Array(record.blob);
      entries.push({ name: vaultFileEntryName(id), data: bytes });
      index.files.push({ id, bytes: bytes.length, createdAt: record.createdAt || 0 });
    } catch { /* один файл не ломает бэкап */ }
  }
  if (!entries.length) return [];
  entries.unshift({ name: VAULT_FILES_INDEX, data: JSON.stringify(index, null, 2) });
  return entries;
}

/* Восстановление: archive — ZipArchive (entries/blob/json). Возвращает число файлов. */
/* v5.42 (AUDIT-W2): восстановление понимает и ZipArchive с blob(), и простую карту
   с готовыми байтами — раньше второй вариант молча ничего не восстанавливал. */
async function readArchiveEntryBytes(archive, name) {
  if (typeof archive?.blob === "function") {
    const file = await archive.blob(name);
    if (file && typeof file.arrayBuffer === "function") return new Uint8Array(await file.arrayBuffer());
  }
  const direct = archive?.entries instanceof Map ? archive.entries.get(name) : archive?.entries?.[name];
  if (!direct) return null;
  if (direct instanceof Uint8Array) return direct;
  if (direct instanceof ArrayBuffer) return new Uint8Array(direct);
  if (typeof direct.arrayBuffer === "function") return new Uint8Array(await direct.arrayBuffer());
  return null;
}

export async function restoreEncryptedFilesFromArchive(archive) {
  let restored = 0;
  const names = archive?.entries instanceof Map
    ? [...archive.entries.keys()]
    : (archive?.entries ? Object.keys(archive.entries) : []);
  for (const name of names) {
    const m = /^vault_files\/([A-Za-z0-9_-]+)\.enc$/.exec(name);
    if (!m) continue;
    try {
      const raw = await readArchiveEntryBytes(archive, name);
      if (!raw || !raw.length) continue;
      const bytes = raw;
      unpackEncrypted(bytes); /* валидация формата */
      await vaultStore.put({ id: m[1], blob: bytes, size: bytes.length, createdAt: Date.now() });
      restored += 1;
    } catch { /* повреждённый файл пропускаем */ }
  }
  return restored;
}

/* ---------- Фото скидочных карт (без пароля, только на устройстве) ---------- */
export async function putCardImage(id, bytes, mime = "image/jpeg") {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (!data.length || data.length > VAULT_FILE_MAX_BYTES) throw new Error("Фото карты слишком большое.");
  if (!/^image\//i.test(String(mime))) throw new Error("Нужно изображение.");
  await cardsStore.put({ id: String(id), bytes: data, mime: String(mime), createdAt: Date.now() });
  return true;
}
export async function getCardImage(id) {
  try { return await cardsStore.get(String(id)); } catch { return null; }
}
export async function deleteCardImage(id) {
  try { await cardsStore.remove(String(id)); return true; } catch { return false; }
}

/* v5.41: фото скидочных карт едут в USB-бэкап (card_images/*.img) — раньше терялись. */
export async function exportCardImagesForBackup() {
  const out = [];
  try {
    for (const id of await cardsStore.keys()) {
      const record = await cardsStore.get(id);
      if (!record?.bytes) continue;
      const bytes = record.bytes instanceof Uint8Array ? record.bytes : new Uint8Array(record.bytes);
      if (!bytes.length) continue;
      out.push({ id: String(id), mime: String(record.mime || "image/jpeg"), bytes });
    }
  } catch { return []; }
  return out;
}

export async function importCardImagesFromBackup(items) {
  let restored = 0;
  for (const item of Array.isArray(items) ? items : []) {
    const id = String(item?.id || "");
    if (!id) continue;
    try {
      await putCardImage(id, item.bytes, item.mime || "image/jpeg");
      restored += 1;
    } catch { /* одно повреждённое фото не ломает восстановление */ }
  }
  return restored;
}

/* ---------- v5.49: сырой шифротекст для E2E-облака ---------- */
/* Только локальное чтение/запись IndexedDB: никакой сети, никакого Firebase —
   правило CI для этого файла остаётся в силе. Координацию с облаком делает vault.js. */
export async function readEncryptedBlobRecord(fileId) {
  const id = String(fileId || "").replace(/[^A-Za-z0-9_-]/g, "");
  if (!id) return null;
  try {
    const record = await vaultStore.get(id);
    if (!record?.blob) return null;
    const bytes = record.blob instanceof Uint8Array ? record.blob : new Uint8Array(record.blob);
    if (bytes.length <= IV_BYTES + 16) return null;
    return {
      id,
      iv: bytesToBase64(bytes.subarray(0, IV_BYTES)),
      ct: bytesToBase64(bytes.subarray(IV_BYTES))
    };
  } catch { return null; }
}

export async function writeEncryptedBlobRecord(fileId, payload) {
  const id = String(fileId || "").replace(/[^A-Za-z0-9_-]/g, "");
  if (!id) return false;
  let iv;
  let ct;
  try {
    iv = base64ToBytes(payload?.iv);
    ct = base64ToBytes(payload?.ct);
  } catch { return false; }
  if (iv.length !== IV_BYTES || !ct.length) return false;
  const packed = new Uint8Array(iv.length + ct.length);
  packed.set(iv, 0);
  packed.set(ct, iv.length);
  try {
    await vaultStore.put({ id, blob: packed, size: packed.length, createdAt: Number(payload?.createdAt) || Date.now() });
    return true;
  } catch { return false; }
}

export async function hasEncryptedBlobRecord(fileId) {
  const id = String(fileId || "").replace(/[^A-Za-z0-9_-]/g, "");
  if (!id) return false;
  try {
    const record = await vaultStore.get(id);
    return Boolean(record?.blob);
  } catch { return false; }
}

/* ---------- v5.49: подготовка фото к облаку ---------- */
/* Фото <= 1 МБ не трогаем вовсе: качественный оригинал дороже пары лишних килобайт. */
export async function prepareCloudImage(file) {
  if (!file || !/^image\//i.test(file.type)) return file;
  const size = Number(file.size) || 0;
  if (size > 0 && size <= VAULT_CLOUD_IMAGE_TARGET_BYTES) return file;
  if (typeof document === "undefined") return file;
  let bitmap = null;
  let best = file;
  try {
    bitmap = typeof createImageBitmap === "function" ? await createImageBitmap(file) : null;
    if (!bitmap) return file;
    for (const step of VAULT_CLOUD_IMAGE_STEPS) {
      const { width, height } = fitSize(bitmap.width, bitmap.height, step.maxEdge);
      const canvas = document.createElement("canvas");
      canvas.width = width; canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return best;
      ctx.drawImage(bitmap, 0, 0, width, height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", step.quality));
      if (!blob || !blob.size) continue;
      if (blob.size < (Number(best.size) || Infinity)) best = blob;
      if (blob.size <= VAULT_CLOUD_IMAGE_TARGET_BYTES) return blob;
    }
    return best;
  } catch { return best; }
  finally { try { bitmap?.close?.(); } catch { /* не критично */ } }
}

/* ---------- Сжатие фото через canvas (браузер) ---------- */
export function fitSize(width, height, maxSide = 1600) {
  const w = Math.max(1, Number(width) || 1), h = Math.max(1, Number(height) || 1);
  const scale = Math.min(1, maxSide / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

export async function compressImageFile(file, { maxSide = 1600, quality = 0.82 } = {}) {
  if (!file || !/^image\//i.test(file.type) || typeof document === "undefined") return file;
  let bitmap = null;
  try {
    bitmap = typeof createImageBitmap === "function" ? await createImageBitmap(file) : null;
    if (!bitmap) return file;
    const { width, height } = fitSize(bitmap.width, bitmap.height, maxSide);
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", quality));
    return blob && blob.size > 0 && blob.size < file.size ? blob : file;
  } catch { return file; }
  finally { try { bitmap?.close?.(); } catch { /* не критично */ } }
}



