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


