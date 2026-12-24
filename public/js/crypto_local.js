

/* Локальное шифрование MONOLITH: AES-256-GCM + PBKDF2-HMAC-SHA256.
   Только нативный WebCrypto: работает в браузере и в Node 20+ для тестов.
   Пароли нигде не хранятся — в контейнере лежат лишь соль, итерации и canary. */

export const CRYPTO_VERSION = 1;
/* v4.6 (P1-5): 600 000 итераций (рекомендация OWASP) для ВСЕХ НОВЫХ контейнеров.
   Старые контейнеры (250 000) продолжают открываться: итерации читаются из header.iterations. */
export const PBKDF2_ITERATIONS = 600000;
export const LEGACY_PBKDF2_ITERATIONS = 250000;
export const FILE_KEY_BYTES = 32;
export const IV_BYTES = 12;
export const SALT_BYTES = 16;
export const CANARY_TEXT = "life-hub-vault-canary-v1";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function subtle() {
  const api = globalThis.crypto?.subtle;
  if (!api) throw new Error("WebCrypto недоступен в этом окружении.");
  return api;
}

export function randomBytes(length = 16) {
  const size = Math.max(1, Math.trunc(Number(length)) || 1);
  const out = new Uint8Array(size);
  globalThis.crypto.getRandomValues(out);
  return out;
}

export function bytesToBase64(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < data.length; i += chunk) {
    binary += String.fromCharCode(...data.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(text) {
  const raw = atob(String(text ?? ""));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

export function textToBytes(text) {
  return encoder.encode(String(text ?? ""));
}

export function bytesToText(bytes) {
  return decoder.decode(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []));
}

/* PBKDF2 → AES-GCM 256. Соль обязательна: без неё одинаковые пароли давали бы один ключ. */
export const PBKDF2_MIN_ITERATIONS = 1000;
export const PBKDF2_MAX_ITERATIONS = 2000000;
export async function deriveAesKey(password, saltBytes, iterations = PBKDF2_ITERATIONS) {
  const pass = String(password ?? "");
  if (!pass) throw new Error("Пароль не может быть пустым.");
  const salt = saltBytes instanceof Uint8Array ? saltBytes : new Uint8Array(saltBytes || []);
  if (!salt.length) throw new Error("Нужна соль для вывода ключа.");
  /* v5.2 (DEV-15): чужой/повреждённый контейнер не должен подвесить устройство огромным числом итераций. */
  const rounds = Math.trunc(Number(iterations)) || PBKDF2_ITERATIONS;
  if (!(rounds >= PBKDF2_MIN_ITERATIONS && rounds <= PBKDF2_MAX_ITERATIONS)) throw new Error("Недопустимое число итераций PBKDF2.");
  const material = await subtle().importKey("raw", encoder.encode(pass), "PBKDF2", false, ["deriveKey"]);
  return subtle().deriveKey(
    { name: "PBKDF2", salt, iterations: rounds, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

/* v4.6: случайный ключ AES-256 для отдельного файла Сейфа (хранится только внутри шифроконтейнера). */
export function randomFileKeyBytes() {
  return randomBytes(FILE_KEY_BYTES);
}

export async function importAesKey(rawBytes) {
  const raw = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes || []);
  if (raw.length !== FILE_KEY_BYTES) throw new Error("Некорректный ключ файла.");
  return subtle().importKey("raw", raw, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function encryptBytes(plainUint8, key) {
  if (!key) throw new Error("Ключ шифрования не задан.");
  const plain = plainUint8 instanceof Uint8Array ? plainUint8 : new Uint8Array(plainUint8 || []);
  const iv = randomBytes(IV_BYTES);
  const cipher = await subtle().encrypt({ name: "AES-GCM", iv }, key, plain);
  return { ivB64: bytesToBase64(iv), ctB64: bytesToBase64(new Uint8Array(cipher)) };
}

export async function decryptBytes(payload, key) {
  if (!key) throw new Error("Ключ шифрования не задан.");
  const iv = base64ToBytes(payload?.ivB64);
  const ct = base64ToBytes(payload?.ctB64);
  if (!iv.length || !ct.length) throw new Error("Контейнер повреждён.");
  try {
    const plain = await subtle().decrypt({ name: "AES-GCM", iv }, key, ct);
    return new Uint8Array(plain);
  } catch {
    throw new Error("Не удалось расшифровать: неверный пароль или повреждённые данные.");
  }
}

export async function encryptJson(value, key) {
  return encryptBytes(textToBytes(JSON.stringify(value ?? null)), key);
}

export async function decryptJson(payload, key) {
  const bytes = await decryptBytes(payload, key);
  try {
    return JSON.parse(bytesToText(bytes));
  } catch {
    throw new Error("Расшифрованные данные не являются JSON.");
  }
}

/* ================= v5.49: zero-knowledge E2E (облако) ================= */
/* Запечатанный конверт для облака: только AES-256-GCM и PBKDF2, ни одного
   открытого поля. Сервер видит лишь соль, IV и шифротекст. */
export const E2E_ENVELOPE_VERSION = 1;
export const E2E_CIPHER = "AES-256-GCM";
export const E2E_MIN_ITERATIONS = 100000;
export const E2E_MAX_ITERATIONS = 2000000;
/* v5.49 (addendum): ключи ИИ синхронизируются тем же запечатанным каналом,
   но под Паролём №2 из Сейфа. Открытых ключей сервер не видит никогда. */
export const E2E_DOC_IDS = Object.freeze({ notesSecret: "e2e_notes_secret", vaultDocs: "e2e_vault_docs", aiKeys: "e2e_ai_keys" });
export const E2E_BLOB_PREFIX = "e2e_vblob_";
/* 600 КБ сырых байт → ~800 КБ base64: с запасом ниже лимита документа Firestore 1 МиБ. */
export const E2E_CHUNK_RAW_BYTES = 600 * 1024;
/* Поля, которых в запечатанном конверте быть не может ни при каких условиях. */
const E2E_PLAINTEXT_FIELDS = Object.freeze([
  /* fileId — единственное «имя» куска файла: сам файл зашифрован, а без id
     нельзя собрать цепочку кусков. Ни имени, ни MIME здесь нет. */
  "notes", "docs", "text", "title", "body", "password", "number", "files", "name",
  "mime", "filename", "content", "payload", "data", "value", "cards", "secret",
  /* v5.49 (addendum): ни одно имя поля с ключом ИИ не имеет права оказаться
     в конверте — только шифротекст. */
  "geminiKey", "groqKey", "openrouterKey", "cohereKey", "huggingfaceKey",
  "customKey", "keys", "apiKey"
]);
const E2E_ENVELOPE_FIELDS = Object.freeze(["sealed", "v", "cipher", "iterations", "salt", "iv", "ct", "updatedAt", "headerId"]);
const E2E_CHUNK_FIELDS = Object.freeze(["sealed", "cipher", "fileId", "idx", "total", "iv", "ct", "updatedAt", "gen"]);
/* v5.51: поколение кусков — короткий безопасный токен, не имя и не метаданные файла. */
export function sanitizeE2eGen(value) {
  const text = String(value ?? "").trim();
  return /^[A-Za-z0-9]{8,16}$/.test(text) ? text : "";
}

function e2eBase64(value, minLength) {
  if (typeof value !== "string") return "";
  const clean = value.trim();
  if (clean.length < minLength || !/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) return "";
  return clean;
}

/* Строгий белый список: лишнее поле — отказ, а не «почистим и отправим».
   Иначе один неосторожный вызов унёс бы открытые заметки в Firestore. */
export function validateSealedE2eEnvelope(env) {
  if (!env || typeof env !== "object" || Array.isArray(env)) return null;
  if (env.sealed !== true || env.cipher !== E2E_CIPHER) return null;
  const iterations = Math.trunc(Number(env.iterations));
  if (!(iterations >= E2E_MIN_ITERATIONS && iterations <= E2E_MAX_ITERATIONS)) return null;
  const salt = e2eBase64(env.salt, 16);
  const iv = e2eBase64(env.iv, 12);
  const ct = e2eBase64(env.ct, 24);
  if (!salt || !iv || !ct) return null;
  for (const key of Object.keys(env)) {
    if (!E2E_ENVELOPE_FIELDS.includes(key)) return null;
    if (E2E_PLAINTEXT_FIELDS.includes(key)) return null;
  }
  const version = Math.trunc(Number(env.v));
  const out = {
    sealed: true,
    v: version >= 1 && version <= 9 ? version : E2E_ENVELOPE_VERSION,
    cipher: E2E_CIPHER,
    iterations,
    salt,
    iv,
    ct,
    updatedAt: Number(env.updatedAt) > 0 ? Number(env.updatedAt) : 0
  };
  out.headerId = typeof env.headerId === "string" ? env.headerId.slice(0, 64) : "";
  return out;
}

/* Файл Сейфа: в облако уходят только куски шифротекста. Ни имени, ни MIME,
   ни названия документа — сервер не должен знать даже, что это фото. */
export function validateSealedBlobChunk(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  if (raw.sealed !== true || raw.cipher !== E2E_CIPHER) return null;
  const fileId = String(raw.fileId || "").replace(/[^A-Za-z0-9_-]/g, "");
  if (!fileId || fileId.length > 64) return null;
  const idx = Math.trunc(Number(raw.idx));
  const total = Math.trunc(Number(raw.total));
  if (!(idx >= 0) || !(total >= 1) || idx >= total || total > 64) return null;
  const iv = e2eBase64(raw.iv, 12);
  const ct = e2eBase64(raw.ct, 24);
  if (!iv || !ct) return null;
  for (const key of Object.keys(raw)) {
    if (!E2E_CHUNK_FIELDS.includes(key)) return null;
    if (E2E_PLAINTEXT_FIELDS.includes(key)) return null;
  }
  const hasGen = Object.prototype.hasOwnProperty.call(raw, "gen");
  const gen = hasGen ? sanitizeE2eGen(raw.gen) : "";
  if (hasGen && !gen) return null;
  const clean = {
    sealed: true,
    cipher: E2E_CIPHER,
    fileId,
    idx,
    total,
    iv,
    ct,
    updatedAt: Number(raw.updatedAt) > 0 ? Number(raw.updatedAt) : 0
  };
  if (gen) clean.gen = gen;
  return clean;
}

/* Шифротекст → массив base64-кусков не длиннее 600 КБ сырых байт. */
export function splitEncryptedBytesToChunks(bytes, chunkSize = E2E_CHUNK_RAW_BYTES) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (!data.length) return [];
  const size = Math.max(1024, Math.trunc(Number(chunkSize)) || E2E_CHUNK_RAW_BYTES);
  const chunks = [];
  for (let offset = 0; offset < data.length; offset += size) {
    chunks.push(bytesToBase64(data.subarray(offset, Math.min(data.length, offset + size))));
  }
  return chunks;
}

/* Обратная сборка с точной проверкой длины: молча «почти собрали» нельзя. */
export function joinEncryptedBytesFromChunks(chunks, expectedBytes = 0) {
  const list = Array.isArray(chunks) ? chunks : [];
  if (!list.length) return null;
  const parts = [];
  let total = 0;
  for (const chunk of list) {
    if (typeof chunk !== "string" || !chunk) return null;
    let part;
    try { part = base64ToBytes(chunk); } catch { return null; }
    if (!part.length) return null;
    parts.push(part);
    total += part.length;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  const expected = Math.trunc(Number(expectedBytes));
  if (expected > 0 && expected !== total) return null;
  return out;
}

export function e2eBlobDocId(fileId, idx, gen = "") {
  const safe = String(fileId || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
  const index = Math.trunc(Number(idx));
  if (!safe || !(index >= 0)) return "";
  const cleanGen = sanitizeE2eGen(gen);
  return cleanGen ? `${E2E_BLOB_PREFIX}${safe}_${cleanGen}_${index}` : `${E2E_BLOB_PREFIX}${safe}_${index}`;
}

/* Печать конверта паролем: ключ PBKDF2 выводится заново, наружу уходит только шифротекст. */
export async function sealE2eEnvelope(value, password, { updatedAt = Date.now(), headerId = "" } = {}) {
  const salt = randomBytes(SALT_BYTES);
  const iterations = PBKDF2_ITERATIONS;
  const key = await deriveAesKey(password, salt, iterations);
  const body = await encryptJson(value, key);
  const sealed = validateSealedE2eEnvelope({
    sealed: true,
    v: E2E_ENVELOPE_VERSION,
    cipher: E2E_CIPHER,
    iterations,
    salt: bytesToBase64(salt),
    iv: body.ivB64,
    ct: body.ctB64,
    updatedAt,
    headerId
  });
  if (!sealed) throw new Error("Не удалось запечатать конверт для облака.");
  return sealed;
}

/* Вскрытие: null означает «пароль не тот» или «конверт повреждён» — тихо, без исключений. */
export async function openE2eEnvelope(envelope, password) {
  const clean = validateSealedE2eEnvelope(envelope);
  if (!clean) return null;
  try {
    const key = await deriveAesKey(password, base64ToBytes(clean.salt), clean.iterations);
    return await decryptJson({ ivB64: clean.iv, ctB64: clean.ct }, key);
  } catch { return null; }
}

/* Слияние по id + updatedAt с уважением к надгробиям `deleted`:
   удаление на телефоне обязано удалить и на планшете. */
export function mergeE2eRecords(localList, remoteList) {
  const map = new Map();
  const absorb = item => {
    if (!item || typeof item !== "object") return;
    const id = String(item.id || "");
    if (!id) return;
    const current = map.get(id);
    const stamp = Number(item.updatedAt) || 0;
    if (!current || stamp >= (Number(current.updatedAt) || 0)) map.set(id, { ...item, id });
  };
  for (const item of Array.isArray(localList) ? localList : []) absorb(item);
  for (const item of Array.isArray(remoteList) ? remoteList : []) absorb(item);
  const live = [];
  const tombstones = [];
  for (const item of map.values()) {
    if (item.deleted === true) tombstones.push({ id: item.id, deleted: true, updatedAt: Number(item.updatedAt) || 0 });
    else live.push(item);
  }
  return { live, tombstones };
}

/* Заголовок контейнера: версия, соль, итерации и canary для проверки пароля.
   Сам пароль не сохраняется ни в каком виде. */
export async function createVaultHeader(password) {
  const salt = randomBytes(SALT_BYTES);
  const iterations = PBKDF2_ITERATIONS;
  const key = await deriveAesKey(password, salt, iterations);
  const canary = await encryptBytes(textToBytes(CANARY_TEXT), key);
  return {
    version: CRYPTO_VERSION,
    saltB64: bytesToBase64(salt),
    iterations,
    canary
  };
}

export async function unlockVaultHeader(header, password) {
  try {
    if (!header || typeof header !== "object") return null;
    const salt = base64ToBytes(header.saltB64);
    if (!salt.length) return null;
    const key = await deriveAesKey(password, salt, header.iterations || PBKDF2_ITERATIONS);
    const bytes = await decryptBytes(header.canary, key);
    return bytesToText(bytes) === CANARY_TEXT ? key : null;
  } catch {
    return null;
  }
}

/* Хелперы для модулей: контейнер «заголовок + данные» в одном объекте. */
export async function sealWithPassword(value, password) {
  /* v4.4 (P1-10): ключ PBKDF2 выводится РОВНО ОДИН раз на печать контейнера.
     Раньше ключ считался дважды (createVaultHeader + unlockVaultHeader) — 500 000 итераций
     вместо 250 000 и двойная задержка на каждом сохранении. */
  const salt = randomBytes(SALT_BYTES);
  const iterations = PBKDF2_ITERATIONS;
  const key = await deriveAesKey(password, salt, iterations);
  const canary = await encryptBytes(textToBytes(CANARY_TEXT), key);
  const body = await encryptJson(value, key);
  return {
    version: CRYPTO_VERSION,
    saltB64: bytesToBase64(salt),
    iterations,
    canary,
    body
  };
}

export async function openSealed(container, password) {
  const key = await unlockVaultHeader(container, password);
  if (!key) return null;
  try {
    return await decryptJson(container.body, key);
  } catch {
    return null;
  }
}





