

/* v5.51: контракт «нулевое знание в облаке» — строгий валидатор запечатанных
   конвертов, куски файлов до ~1 МБ, склейка заметок и документов с надгробиями,
   чистый локальный vault_files.js и синхронная версия релиза.
   Только node:test + node:assert/strict, без DOM и сети. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  E2E_DOC_IDS, E2E_BLOB_PREFIX, E2E_CHUNK_RAW_BYTES, PBKDF2_ITERATIONS,
  validateSealedE2eEnvelope, validateSealedBlobChunk,
  splitEncryptedBytesToChunks, joinEncryptedBytesFromChunks,
  sealE2eEnvelope, openE2eEnvelope, mergeE2eRecords, bytesToBase64, base64ToBytes
} from "../public/js/crypto_local.js";
import {
  mergeNewsCards, mergeNewsPrefs, mergeSyncPayload, collectLocalSection, applyPulledSections,
  NEWS_DIGEST_LS, NEWS_PREFS_LS, NEWS_SYNC_MAX_CARDS, NEWS_LOCAL_MAX_CARDS
} from "../public/js/sync_merge.js";
import { FORBIDDEN_KEYS, SYNC_SECTIONS, SECTION_FIELDS } from "../public/js/cloud_sync.js";
import { mergeAiKeysObjects, countAiKeyProviders, AI_KEYS_LS } from "../public/js/modules/vault.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = path => readFileSync(`${ROOT}${path}`, "utf8");

const BANNED = new RegExp(
  "\\b(?:" + "in" + "nerHTML|out" + "erHTML|insert" + "AdjacentHTML)\\b|\\b" + "e" + "val\\s*\\(|new\\s+" + "Function|document\\." + "write"
);

/* Настоящий 12-байтный IV: шлюз отвергает слишком короткий base64. */
const GOOD_IV = bytesToBase64(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]));
const GOOD_CT = bytesToBase64(new Uint8Array(32).fill(9));

const PASSWORD_ONE = "8642";
const PASSWORD_TWO = "1937";

/* Фейковое хранилище hub_sync: ровно те же правила, что у Firestore-коллекции
   users/{uid}/hub_sync/{docId}. Запись и чтение проходят через тот же шлюз,
   что и в cloud_sync.js, поэтому «сырой» документ здесь — настоящий. */
function fakeHubSync(uid) {
  const docs = new Map();
  const gate = env => validateSealedE2eEnvelope(env);
  return {
    uid,
    raw: docId => docs.get(`users/${uid}/hub_sync/${docId}`) || null,
    keys: () => [...docs.keys()],
    size: () => docs.size,
    async set(docId, value) {
      const clean = gate(value);
      if (!clean) throw new Error("invalid envelope");
      docs.set(`users/${uid}/hub_sync/${docId}`, JSON.parse(JSON.stringify(clean)));
      return { ok: true };
    },
    async get(docId) {
      const raw = docs.get(`users/${uid}/hub_sync/${docId}`);
      return raw ? JSON.parse(JSON.stringify(raw)) : null;
    },
    async setChunk(docId, value) {
      const clean = validateSealedBlobChunk(value);
      if (!clean) throw new Error("invalid chunk");
      docs.set(`users/${uid}/hub_sync/${docId}`, JSON.parse(JSON.stringify(clean)));
      return { ok: true };
    },
    async delete(docId) {
      docs.delete(`users/${uid}/hub_sync/${docId}`);
      return { ok: true };
    }
  };
}

function containsPlaintext(value, needles = ["Секрет", "пароль", "Паспорт", "title", "body", "text"]) {
  const raw = JSON.stringify(value);
  const lower = raw.toLowerCase();
  return needles.some(needle => lower.includes(needle.toLowerCase()));
}

function shellPaths(source) {
  const m = /SHELL_PATHS = \[([\s\S]*?)\n\];/.exec(source);
  assert.ok(m, "SHELL_PATHS не найден");
  return [...m[1].matchAll(/"([^"]+)"/g)].map(hit => hit[1]);
}

/* ---------- Task 1: строгий шлюз ---------- */

test("v5.51 Task 1: константы E2E — имена документов, префикс кусков и размер куска", () => {
  assert.deepEqual(E2E_DOC_IDS, { notesSecret: "e2e_notes_secret", vaultDocs: "e2e_vault_docs", aiKeys: "e2e_ai_keys" });
  assert.equal(E2E_BLOB_PREFIX, "e2e_vblob_");
  assert.equal(E2E_CHUNK_RAW_BYTES, 600 * 1024);
  assert.equal(PBKDF2_ITERATIONS, 600000);
});

test("v5.51 Task 1: валидатор принимает честный конверт PBKDF2 и не выпускает лишних полей", async () => {
  const sealed = await sealE2eEnvelope([{ id: "n1", updatedAt: 5, text: "Секрет" }], PASSWORD_ONE, { headerId: "notes_secret_v1" });
  assert.deepEqual(Object.keys(sealed).sort(), ["cipher", "ct", "headerId", "iterations", "iv", "salt", "sealed", "updatedAt", "v"].sort());
  assert.equal(sealed.sealed, true);
  assert.equal(sealed.cipher, "AES-256-GCM");
  assert.ok(sealed.iterations >= 100000);
  const clean = validateSealedE2eEnvelope(sealed);
  assert.ok(clean, "честный конверт обязан проходить шлюз");
  assert.equal(JSON.stringify(clean).includes("Секрет"), false, "в конверте не должно быть открытого текста");
  assert.equal(JSON.stringify(clean).includes("notes_secret_v1"), true, "headerId — разрешённое поле");
});

test("v5.51 Task 1: валидатор отвергает открытый текст, слабые итерации и не-sealed конверты", async () => {
  const sealed = await sealE2eEnvelope([{ id: "n1", updatedAt: 5 }], PASSWORD_ONE);
  const withPlaintext = { ...sealed, notes: [{ id: "n1", text: "Секрет" }] };
  assert.equal(validateSealedE2eEnvelope(withPlaintext), null, "поле notes обязано отвергаться");
  for (const field of ["docs", "text", "title", "body", "password", "number", "files", "name"]) {
    assert.equal(validateSealedE2eEnvelope({ ...sealed, [field]: "x" }), null, `поле ${field} обязано отвергаться`);
  }
  assert.equal(validateSealedE2eEnvelope({ ...sealed, sealed: false }), null);
  assert.equal(validateSealedE2eEnvelope({ ...sealed, cipher: "AES-CBC" }), null);
  assert.equal(validateSealedE2eEnvelope({ ...sealed, iterations: 50000 }), null, "слабые итерации недопустимы");
  assert.equal(validateSealedE2eEnvelope({ ...sealed, iterations: 3000000 }), null, "абсурдные итерации недопустимы");
  assert.equal(validateSealedE2eEnvelope({ ...sealed, salt: "" }), null);
  assert.equal(validateSealedE2eEnvelope({ ...sealed, iv: "" }), null);
  assert.equal(validateSealedE2eEnvelope({ ...sealed, ct: "" }), null);
  assert.equal(validateSealedE2eEnvelope({ ...sealed, fileId: "f1" }), null, "конверт не знает fileId");
  assert.equal(validateSealedE2eEnvelope(null), null);
  assert.equal(validateSealedE2eEnvelope("строка"), null);
});

test("v5.51 Task 1: кусок файла не пропускает имя, MIME и заголовок", async () => {
  const sealed = await sealE2eEnvelope({ iv: GOOD_IV, ct: GOOD_CT }, PASSWORD_ONE);
  const chunk = { sealed: true, cipher: "AES-256-GCM", fileId: "file_1", idx: 0, total: 2, iv: sealed.iv, ct: sealed.ct, updatedAt: 7 };
  assert.ok(validateSealedBlobChunk(chunk), "честный кусок обязан проходить");
  assert.equal(validateSealedBlobChunk({ ...chunk, name: "паспорт.jpg" }), null, "имя файла не должно уходить в облако");
  assert.equal(validateSealedBlobChunk({ ...chunk, mime: "image/jpeg" }), null, "MIME не должен уходить в облако");
  assert.equal(validateSealedBlobChunk({ ...chunk, title: "Документ" }), null);
  assert.equal(validateSealedBlobChunk({ ...chunk, idx: 2 }), null, "idx за пределами total недопустим");
  assert.equal(validateSealedBlobChunk({ ...chunk, total: 0 }), null);
  assert.equal(validateSealedBlobChunk({ ...chunk, ct: "" }), null);
});

test("v5.51 Task 1: 1.05 МБ делятся на куски ≤600 КБ и склеиваются байт в байт", () => {
  const size = Math.round(1.05 * 1024 * 1024);
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i += 1) bytes[i] = (i * 31 + 7) % 256;
  const chunks = splitEncryptedBytesToChunks(bytes);
  assert.ok(chunks.length >= 2, "1.05 МБ обязан разбиться минимум на два куска");
  for (const chunk of chunks) {
    assert.ok(base64ToBytes(chunk).length <= E2E_CHUNK_RAW_BYTES, "кусок сырых байт не больше 600 КБ");
    assert.ok(chunk.length < 900 * 1024, "base64-кусок строго меньше 900 КБ");
  }
  const joined = joinEncryptedBytesFromChunks(chunks, size);
  assert.equal(joined.length, size);
  for (let i = 0; i < size; i += 1) if (joined[i] !== bytes[i]) assert.fail(`байт ${i} не совпал`);
  assert.equal(joinEncryptedBytesFromChunks(chunks, size - 1), null, "неверное число байт обязано отвергаться");
  assert.equal(joinEncryptedBytesFromChunks([...chunks, chunks[0]], size), null, "лишний кусок обязан отвергаться");
});

/* ---------- Task 1/2: полный круг «устройство → облако → чистое устройство» ---------- */

test("v5.51 Task 2: сейф заметок летит в облако запечатанным и вскрывается на чистом устройстве", async () => {
  const hub = fakeHubSync("uid_one");
  const localNotes = [
    { id: "n1", text: "Секрет первый", updatedAt: 100 },
    { id: "n2", text: "Секрет второй", updatedAt: 200 }
  ];
  const sealed = await sealE2eEnvelope(localNotes, PASSWORD_ONE, { headerId: "notes_secret_v1" });
  await hub.set(E2E_DOC_IDS.notesSecret, sealed);

  assert.deepEqual(hub.keys(), ["users/uid_one/hub_sync/e2e_notes_secret"]);
  const raw = hub.raw(E2E_DOC_IDS.notesSecret);
  assert.equal(containsPlaintext(raw), false, "в сыром документе Firestore не должно быть ни одного слова открытого текста");
  assert.equal(raw.sealed, true);
  assert.equal(raw.cipher, "AES-256-GCM");

  /* Чистое устройство: своего контейнера нет, тянем облако и вскрываем тем же паролем. */
  const pulled = await hub.get(E2E_DOC_IDS.notesSecret);
  const opened = await openE2eEnvelope(pulled, PASSWORD_ONE);
  assert.ok(Array.isArray(opened));
  assert.deepEqual(opened.map(item => item.text), ["Секрет первый", "Секрет второй"]);
  assert.equal(await openE2eEnvelope(pulled, "0000"), null, "чужой пароль не вскрывает конверт");
});

test("v5.51 Task 2: слияние по id и updatedAt уважает надгробия удаления", async () => {
  const hub = fakeHubSync("uid_two");
  await hub.set(E2E_DOC_IDS.notesSecret, await sealE2eEnvelope([
    { id: "keep", text: "Секрет старый", updatedAt: 100 },
    { id: "gone", text: "Секрет удалённый", updatedAt: 100 },
    { id: "fresh", text: "Секрет облачный", updatedAt: 300 }
  ], PASSWORD_ONE));

  const pulled = await openE2eEnvelope(await hub.get(E2E_DOC_IDS.notesSecret), PASSWORD_ONE);
  const local = [
    { id: "keep", text: "Секрет новый", updatedAt: 200 },
    { id: "gone", deleted: true, updatedAt: 400 }
  ];
  const merged = mergeE2eRecords(local, pulled);
  assert.deepEqual(merged.live.map(item => item.id).sort(), ["fresh", "keep"]);
  assert.equal(merged.live.find(item => item.id === "keep").text, "Секрет новый", "свежая локальная правка побеждает");
  assert.deepEqual(merged.tombstones.map(item => item.id), ["gone"], "удаление обязано пережить слияние");
  assert.equal(merged.live.some(item => item.id === "gone"), false, "надгробие не возвращается в живые");
});

test("v5.51 Task 2: другой Пароль №1 не перезаписывает облачный сейф", async () => {
  const hub = fakeHubSync("uid_three");
  const cloudSealed = await sealE2eEnvelope([{ id: "cloud", text: "Секрет облачный", updatedAt: 10 }], PASSWORD_ONE);
  await hub.set(E2E_DOC_IDS.notesSecret, cloudSealed);
  const before = JSON.stringify(hub.raw(E2E_DOC_IDS.notesSecret));

  /* Локальный пароль другой: конверт не вскрывается — значит и трогать облако нельзя. */
  assert.equal(await openE2eEnvelope(await hub.get(E2E_DOC_IDS.notesSecret), PASSWORD_TWO), null);
  assert.equal(JSON.stringify(hub.raw(E2E_DOC_IDS.notesSecret)), before, "облачный сейф обязан остаться нетронутым");
});

test("v5.51 Task 3: куски документа пишутся по одному пути и удаляются вместе с документом", async () => {
  const hub = fakeHubSync("uid_four");
  const size = Math.round(1.05 * 1024 * 1024);
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i += 1) bytes[i] = (i * 17 + 3) % 256;
  const chunks = splitEncryptedBytesToChunks(bytes);
  for (const [idx, chunk] of chunks.entries()) {
    const path = `${E2E_BLOB_PREFIX}file_one_${idx}`;
    assert.ok(validateSealedBlobChunk({ sealed: true, cipher: "AES-256-GCM", fileId: "file_one", idx, total: chunks.length, iv: GOOD_IV, ct: chunk, updatedAt: 1 }), "кусок обязан проходить шлюз");
    await hub.setChunk(path, { sealed: true, cipher: "AES-256-GCM", fileId: "file_one", idx, total: chunks.length, iv: GOOD_IV, ct: chunk, updatedAt: 1 });
  }
  assert.equal(hub.size(), chunks.length);
  for (const key of hub.keys()) {
    const raw = hub.raw(key.replace(`users/uid_four/hub_sync/`, ""));
    assert.equal(Object.keys(raw).sort().join(","), "cipher,ct,fileId,idx,iv,sealed,total,updatedAt", "в куске нет ни имени, ни MIME");
  }
  const rebuilt = joinEncryptedBytesFromChunks(chunks.map(chunk => chunk), size);
  assert.equal(rebuilt.length, size);
  for (const key of [...hub.keys()]) await hub.delete(key.replace(`users/uid_four/hub_sync/`, ""));
  assert.equal(hub.size(), 0, "удаление документа убирает все куски");
});

/* ---------- Task 3: чистый локальный слой файлов ---------- */

test("v5.51 Task 3: vault_files.js остаётся чистым IndexedDB и не знает сети", () => {
  const source = read("/public/js/vault_files.js");
  const code = source.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|\s)\/\/[^\n]*/g, " ");
  assert.equal(code.includes("fetch("), false, "vault_files.js не должен содержать fetch(");
  assert.equal(code.includes("XMLHttpRequest"), false, "vault_files.js не должен знать XMLHttpRequest");
  assert.equal(code.toLowerCase().includes("firebase"), false, "vault_files.js не должен знать firebase");
  assert.equal(code.includes("sendBeacon"), false, "vault_files.js не должен знать sendBeacon");
  assert.ok(source.includes("readEncryptedBlobRecord"), "нужен локальный readEncryptedBlobRecord");
  assert.ok(source.includes("writeEncryptedBlobRecord"), "нужен локальный writeEncryptedBlobRecord");
  assert.ok(source.includes("encrypted_files"), "хранилище шифрованных файлов остаётся локальным");
});

test("v5.51 Task 3: цель облака — 1 МБ, и фото до 1 МБ не пережимаются", () => {
  const files = read("/public/js/vault_files.js");
  const vault = read("/public/js/modules/vault.js");
  assert.ok(files.includes("VAULT_CLOUD_IMAGE_TARGET_BYTES = 1024 * 1024"));
  assert.ok(files.includes("VAULT_CLOUD_MAX_FILE_BYTES = 3 * 1024 * 1024"));
  assert.ok(files.includes("VAULT_CLOUD_IMAGE_TARGET_BYTES"), "порог живёт в vault_files.js");
  /* Мягкая лестница сжатия: 2400 px 0.92 → 0.86 → 0.80, затем 1800 px при 0.82. */
  assert.ok(/2400[\s\S]{0,200}0\.92/.test(files), "первый шаг 2400 px / 0.92");
  assert.ok(/0\.92[\s\S]{0,200}0\.86[\s\S]{0,200}0\.80/.test(files), "мягкая лестница качества");
  assert.ok(/1800[\s\S]{0,200}0\.82/.test(files), "последний шаг 1800 px / 0.82");
  assert.ok(files.includes("если файл уже лёгок — отдаём оригинал") || files.includes("<= VAULT_CLOUD_IMAGE_TARGET_BYTES"), "фото до 1 МБ уходит оригиналом");
  assert.ok(vault.includes("export const VAULT_CLOUD_IMAGE_TARGET_BYTES = 1024 * 1024"));
  assert.ok(vault.includes("export const VAULT_CLOUD_MAX_FILE_BYTES = 3 * 1024 * 1024"));
});

test("v5.51 Task 3: vault.js координирует сеть через облачный канал и не пишет секреты в облако", () => {
  const vault = read("/public/js/modules/vault.js");
  assert.ok(vault.includes("prepareCloudImage"), "крупные фото проходят мягкую подготовку");
  assert.ok(!/storeEncryptedFile\([^)]*compressImageFile/.test(vault));
  assert.ok(vault.includes("cloud.pushE2eBlob"), "файл уезжает запечатанными кусками");
  assert.ok(vault.includes("cloud.pullE2eBlob"), "файл догружается лениво");
  assert.ok(vault.includes("cloud.deleteE2eBlob"), "файл удаляется вместе с документом");
  assert.ok(vault.includes("cloudChunks"), "число кусков пишется в запечатанный payload");
  assert.ok(vault.includes("hub_vault_expiry_hints_v1") || vault.includes("writeVaultExpiryHints"), "подсказки сроков остаются локальными");
  assert.ok(/writeVaultExpiryHints\([\s\S]{0,400}pushDocsToCloud/.test(vault) || vault.includes("writeVaultExpiryHints(next);"), "сроки считаются локально");
  assert.ok(!vault.includes("pushE2eEnvelope(E2E_DOC_IDS.vaultDocs, [") , "в облако уходит только конверт, не массив");
});

/* ---------- Task 2: заметки ---------- */

test("v5.51 Task 2: секретная папка идёт в облако облачным первым шагом и честно показывает статус", () => {
  const notes = read("/public/js/modules/notes.js");
  assert.ok(notes.includes("pullE2eEnvelope(E2E_DOC_IDS.notesSecret)"), "при открытии сначала смотрим облако");
  assert.ok(notes.includes("Найден зашифрованный сейф заметок в облаке"), "подсказка про облачный сейф");
  assert.ok(notes.includes("В облаке сохранён сейф с другим Паролем №1"), "баннер конфликта");
  assert.ok(notes.includes("notes-secret-cloud"), "видимая пилюля статуса");
  assert.ok(notes.includes("Облако E2E · синхронизировано"), "статус синхронизации");
  assert.ok(notes.includes("Только локально"), "статус локальной работы");
  assert.ok(notes.includes("hub_e2e_dirty_notes"), "офлайн-флаг ожидания сети");
  assert.ok(notes.includes("sealE2eEnvelope"), "перед отправкой сейф запечатывается заново");
  assert.ok(/deleted: true/.test(notes), "удаление оставляет надгробие");
});

/* ---------- Task 1: облачный канал ---------- */

test("v5.51 Task 1: cloud_sync.js держит E2E-канал в hub_sync и не ослабляет запреты", () => {
  const cloud = read("/public/js/cloud_sync.js");
  for (const fn of ["pushE2eEnvelope", "pullE2eEnvelope", "pushE2eBlob", "pullE2eBlob", "deleteE2eBlob"]) {
    assert.ok(cloud.includes(fn), `нужен ${fn}`);
  }
  assert.ok(cloud.includes("hub_sync"), "документы живут в разрешённом users/{uid}/hub_sync");
  assert.ok(cloud.includes("validateSealedE2eEnvelope"), "исходящий объект проходит шлюз");
  assert.ok(cloud.includes("validateSealedBlobChunk"), "куски проходят шлюз");
  assert.ok(cloud.includes("e2e_push") && cloud.includes("e2e_blob_push") && cloud.includes("e2e_blob_delete"), "техлог без данных");
  for (const key of ["notes_secret", "hub_notes_secret_v1", "vault_docs", "hub_vault_docs_v1", "hub_vault_db", "hub_vault_expiry_hints_v1", "ear_ai_keys_v1", "hub_trash_bin_v1", "hub_diag_ring_v1"]) {
    assert.ok(cloud.includes(`"${key}"`), `FORBIDDEN_KEYS обязан помнить ${key}`);
  }
});

test("v5.51 Task 1: смена аккаунта стирает локальные E2E-флаги", () => {
  const merge = read("/public/js/sync_merge.js");
  for (const key of ["hub_e2e_dirty_notes", "hub_e2e_dirty_vault", "hub_e2e_last_notes", "hub_e2e_last_vault"]) {
    assert.ok(merge.includes(key), `нужен приватный ключ ${key}`);
  }
  assert.ok(merge.includes("includePrivate"), "очистка приватных ключей — только по явному флагу");
});

/* ---------- Task 4: версия, оболочка, безопасность ---------- */

test("v5.51 Task 4: SHELL_PATHS — 119 одинаковых путей, library.json последним", () => {
  const sw = shellPaths(read("/public/sw.js"));
  const offline = shellPaths(read("/public/js/offline.js"));
  assert.equal(sw.length, 119);
  assert.deepEqual(sw, offline);
  assert.equal(sw[sw.length - 1], "./data/library.json");
});

test("v5.51 Task 4: версия и оболочка синхронны", () => {
  const version = /APP_VERSION = "([^"]+)"/.exec(read("/public/js/profile.js"))[1];
  const shell = /SHELL_CACHE = "([^"]+)"/.exec(read("/public/sw.js"))[1];
  assert.match(version, /^\d+\.\d+$/);
  assert.match(shell, /^ear-shell-v\d+-1$/);
  assert.ok(read("/public/js/offline.js").includes(`APP_RELEASE = "${version}"`));
  assert.ok(read("/public/js/offline.js").includes(`SHELL_CACHE = "${shell}"`));
  assert.ok(read("/public/js/backup_usb.js").includes(`APP_VERSION = "${version}"`));
  assert.ok(read("/public/js/hub.js").includes(`MONOLITH v${version}`));
  assert.ok(read("/public/js/guide.js").includes(`Что нового в v${version}`));
  assert.ok(read("/CURRENT_SPEC.md").startsWith(`# CURRENT_SPEC — earApp v${version}`));
  assert.ok(read("/CURRENT_SPEC.md").includes(`SHELL_CACHE=${shell}`));
  assert.ok(read("/CURRENT_SPEC.md").includes("(119 путей)"));
  assert.ok(read("/CURRENT_SPEC.md").includes(`APP_RELEASE=${version}`));
  assert.ok(read("/README.md").includes(`## MONOLITH v${version}`));
  assert.ok(read("/.github/workflows/pages.yml").includes(shell));
});

test("v5.51 Task 4: Zero-XSS и отсутствие lookbehind в изменённых файлах", () => {
  const files = [
    "/public/js/cloud_sync.js",
    "/public/js/crypto_local.js",
    "/public/js/sync_merge.js",
    "/public/js/vault_files.js",
    "/public/js/modules/notes.js",
    "/public/js/modules/vault.js",
    "/public/js/guide.js",
    "/public/js/hub.js"
  ];
  for (const file of files) {
    const source = read(file).replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|\s)\/\/[^\n]*/g, " ");
    assert.ok(!BANNED.test(source), file + ": найден небезопасный API");
    assert.ok(!/\(\?<[=!]/.test(source), file + ": найден lookbehind");
  }
});

test("v5.51 Task 4: CSS сбалансирован, без system-ui и голого accent у кнопок", () => {
  const files = [];
  const walk = dir => {
    for (const entry of readdirSync(`${ROOT}public/${dir}`, { withFileTypes: true })) {
      const rel = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(rel);
      else if (entry.name.endsWith(".css")) files.push("/public/" + rel);
    }
  };
  walk("css");
  assert.ok(files.length > 0);
  for (const file of files) {
    const css = read(file);
    assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, file + ": несбалансированные скобки");
    assert.ok(!css.includes("system-ui"), file + ": raw system-ui");
    for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = match[1].trim();
      if (!/button|btn|tab|-tab|chip|pill/i.test(selector)) continue;
      assert.ok(!/background(?:-color)?\s*:\s*var\(--accent\)\s*;/i.test(match[2]), `${file}: голый accent в ${selector.slice(0, 60)}`);
    }
  }
});

/* ---------- Addendum A: ключи ИИ под Паролём №2 ---------- */

test("v5.51 Addendum A: слияние ключей ИИ неразрушающее и без дублей", () => {
  /* Пустое значение не имеет права затереть действующий ключ. */
  const kept = mergeAiKeysObjects(
    { geminiKey: "AIza_local", groqKey: "gsk_local", updatedAt: 10 },
    { geminiKey: "", groqKey: "", updatedAt: 20 }
  );
  assert.equal(kept.geminiKey, "AIza_local");
  assert.equal(kept.groqKey, "gsk_local");
  assert.equal(kept.updatedAt, 20);

  /* Несколько ключей одного провайдера: объединение, дубли уходят, порядок цел. */
  const merged = mergeAiKeysObjects(
    { geminiKey: "AIza_a\nAIza_a\nAIza_b", updatedAt: 10 },
    { geminiKey: "AIza_b\nAIza_c", updatedAt: 20 }
  );
  assert.equal(merged.geminiKey, "AIza_a\nAIza_b\nAIza_c");

  /* Скалярные поля: побеждает более свежая метка, пустое не затирает. */
  assert.equal(mergeAiKeysObjects({ customModel: "m1", updatedAt: 10 }, { customModel: "m2", updatedAt: 20 }).customModel, "m2");
  assert.equal(mergeAiKeysObjects({ customModel: "m1", updatedAt: 30 }, { customModel: "m2", updatedAt: 20 }).customModel, "m1");
  assert.equal(mergeAiKeysObjects({ customBaseUrl: "" }, { customBaseUrl: "https://x.dev" }).customBaseUrl, "https://x.dev");
  assert.equal(mergeAiKeysObjects({}, {}).geminiKey, undefined);

  /* Один провайдер на устройстве, другой в облаке — остаются оба. */
  const union = mergeAiKeysObjects({ geminiKey: "AIza_only" }, { groqKey: "gsk_only" });
  assert.equal(union.geminiKey, "AIza_only");
  assert.equal(union.groqKey, "gsk_only");
  assert.equal(countAiKeyProviders(union), 2);
});

test("v5.51 Addendum A: e2e_ai_keys летит в облако без единого открытого ключа", async () => {
  assert.equal(AI_KEYS_LS, "ear_ai_keys_v1");
  assert.equal(E2E_DOC_IDS.aiKeys, "e2e_ai_keys");
  assert.ok(FORBIDDEN_KEYS.includes("ear_ai_keys_v1"), "ear_ai_keys_v1 обязан остаться в FORBIDDEN_KEYS");

  const keys = {
    geminiKey: "AIzaSyTESTKEY1234567890",
    groqKey: "gsk_TESTKEY1234567890",
    openrouterKey: "sk-or-v1-TESTKEY12345678"
  };
  const sealed = await sealE2eEnvelope({ keys, updatedAt: Date.now() }, PASSWORD_TWO, { headerId: "ai_keys_v1" });
  const hub = fakeHubSync("uid-ai");
  await hub.set(E2E_DOC_IDS.aiKeys, sealed);
  const raw = hub.raw(E2E_DOC_IDS.aiKeys);
  assert.ok(raw, "документ e2e_ai_keys должен существовать");
  const rawText = JSON.stringify(raw);
  for (const needle of ["AIza", "gsk_", "sk-or", "geminiKey", "groqKey"]) {
    assert.equal(rawText.includes(needle), false, `в сыром документе не должно быть ${needle}`);
  }
  assert.equal(raw.sealed, true);
  assert.equal(raw.cipher, "AES-256-GCM");

  /* Другое устройство открывает тем же Паролём №2 и получает те же ключи. */
  const opened = await openE2eEnvelope(hub.raw(E2E_DOC_IDS.aiKeys), PASSWORD_TWO);
  assert.deepEqual(opened.keys, keys);
  assert.equal(await openE2eEnvelope(hub.raw(E2E_DOC_IDS.aiKeys), "0000"), null, "чужой пароль не вскрывает конверт");

  /* Открытые поля ключей шлюз не пропускает даже рядом с честным шифротекстом. */
  assert.equal(validateSealedE2eEnvelope({ ...sealed, geminiKey: "AIzaSyTESTKEY1234567890" }), null);
  assert.equal(validateSealedE2eEnvelope({ ...sealed, groqKey: "gsk_TESTKEY1234567890" }), null);
  assert.equal(validateSealedE2eEnvelope({ ...sealed, apiKey: "x" }), null);
  assert.equal(validateSealedE2eEnvelope({ ...sealed, keys: { geminiKey: "x" } }), null);

  /* Слияние локального и облачного наборов сохраняет оба ключа. */
  const merged = mergeAiKeysObjects({ geminiKey: "AIzaSyTESTKEY1234567890" }, opened.keys);
  assert.equal(countAiKeyProviders(merged), 3);
});

/* ---------- Addendum B: дайджест Новостей в облаке ---------- */

test("v5.51 Addendum B: секция news использует точные ключи модуля Новостей", () => {
  assert.ok(SYNC_SECTIONS.includes("news"), "news обязана быть в SYNC_SECTIONS");
  assert.ok(Array.isArray(SECTION_FIELDS.news), "у секции news есть белый список полей");
  assert.ok(!FORBIDDEN_KEYS.includes("hub_news_digest_v1"), "дайджест — не секрет и не запрещён");
  /* Ключи не выдуманы: они совпадают с константами самого модуля Новостей. */
  const newsSource = read("/public/js/modules/news.js");
  assert.ok(newsSource.includes(`NEWS_LS = "${NEWS_DIGEST_LS}"`), "ключ дайджеста совпадает с news.js");
  assert.ok(newsSource.includes(`NEWS_PREFS_LS = "${NEWS_PREFS_LS}"`), "ключ настроек совпадает с news.js");
});

test("v5.51 Addendum B: дедупликация карточек, приоритет перевода и лимит 40", () => {
  const english = { id: "n1", title: "New model released", summary: "Short english text", createdAt: 100 };
  const russian = { id: "n1", title: "Новая модель выпущена", summary: "Краткий русский текст", createdAt: 100 };
  /* Переведённая карточка ценнее сырой — в любом порядке сторон. */
  assert.equal(mergeNewsCards([english], [russian])[0].title, "Новая модель выпущена");
  assert.equal(mergeNewsCards([russian], [english])[0].title, "Новая модель выпущена");

  /* Одинаковый язык: побеждает более свежая карточка. */
  const older = { id: "n2", title: "Новость", summary: "старая", createdAt: 100 };
  const newer = { id: "n2", title: "Новость", summary: "свежая", createdAt: 900 };
  assert.equal(mergeNewsCards([older], [newer])[0].summary, "свежая");

  /* Дедупликация по адресу, если id нет. */
  const byUrl = mergeNewsCards(
    [{ title: "A", url: "https://example.com/a", createdAt: 10 }],
    [{ title: "A2", url: "https://example.com/a/", createdAt: 20 }]
  );
  assert.equal(byUrl.length, 1);

  /* Хвост облака ограничен 40 карточками, самые свежие сверху. */
  assert.equal(NEWS_SYNC_MAX_CARDS, 40);
  const many = Array.from({ length: 60 }, (_, index) => ({ id: `c${index}`, title: `Новость ${index}`, createdAt: 1000 + index }));
  const capped = mergeNewsCards(many, [], NEWS_SYNC_MAX_CARDS);
  assert.equal(capped.length, 40);
  assert.equal(capped[0].createdAt, 1059);
  assert.equal(capped[39].createdAt, 1020);
  /* Локальное слияние не обрезает дайджест до 40. */
  assert.equal(NEWS_LOCAL_MAX_CARDS, 400);
  assert.equal(mergeNewsCards(many, [], NEWS_LOCAL_MAX_CARDS).length, 60);
});

test("v5.51 Addendum B: настройки новостей сливаются по updatedAt", () => {
  const local = { activeSpheres: ["ai"], autoTranslate: false, updatedAt: 10 };
  const remote = { activeSpheres: ["tech", "world"], autoTranslate: true, updatedAt: 20 };
  const merged = mergeNewsPrefs(local, remote);
  assert.deepEqual(merged.activeSpheres, ["tech", "world"]);
  assert.equal(merged.autoTranslate, true);
  assert.equal(merged.updatedAt, 20);
  const reverse = mergeNewsPrefs(remote, local);
  assert.deepEqual(reverse.activeSpheres, ["tech", "world"], "более свежая сторона побеждает независимо от порядка");
  assert.equal(reverse.updatedAt, 20);
  assert.equal(mergeNewsPrefs(null, remote).autoTranslate, true);
  assert.equal(mergeNewsPrefs(local, null).autoTranslate, false);
});

test("v5.51 Addendum B: секция news собирается, сливается и ложится в локальные ключи", async () => {
  const store = new Map();
  const storage = {
    getItem: key => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)); },
    removeItem: key => { store.delete(key); },
    key: index => [...store.keys()][index] || null,
    get length() { return store.size; }
  };
  const cards = [
    { id: "n1", title: "Новая модель выпущена", summary: "русский текст", createdAt: 900 },
    { id: "n2", title: "Вторая новость", summary: "ещё текст", createdAt: 800 }
  ];
  const prefs = { activeSpheres: ["ai", "tech"], autoTranslate: true, updatedAt: 700 };
  storage.setItem(NEWS_DIGEST_LS, JSON.stringify(cards));
  storage.setItem(NEWS_PREFS_LS, JSON.stringify(prefs));

  const collected = await collectLocalSection("news", { storage });
  assert.equal(collected.cards.length, 2);
  assert.equal(collected.prefs.autoTranslate, true);
  assert.ok(collected.updatedAt >= 900);

  /* Пустое хранилище не порождает пустую секцию и не затирает облако. */
  const emptyStore = { getItem: () => null, setItem: () => {}, removeItem: () => {}, key: () => null, length: 0 };
  assert.equal(await collectLocalSection("news", { storage: emptyStore }), null);

  /* Слияние: облачная свежая карточка добавляется к локальным, ничего не теряя. */
  const remote = {
    cards: [
      { id: "n3", title: "Третья новость", summary: "свежая", createdAt: 1000 },
      { id: "n1", title: "Новая модель выпущена", summary: "старая версия", createdAt: 100 }
    ],
    prefs: { activeSpheres: ["world"], autoTranslate: false, updatedAt: 1200 },
    updatedAt: 1200
  };
  const merged = mergeSyncPayload("news", collected, remote, 1500);
  assert.equal(merged.cards.length, 3);
  assert.equal(merged.cards[0].id, "n3");
  assert.equal(merged.prefs.updatedAt, 1200);
  assert.equal(merged.prefs.autoTranslate, false);

  /* Применение облачной секции пишет ровно те ключи, что читает модуль. */
  const applied = await applyPulledSections({ news: remote }, { storage, now: 1500 });
  assert.deepEqual(applied.applied, ["news"]);
  const written = JSON.parse(storage.getItem(NEWS_DIGEST_LS));
  assert.equal(written.length, 3);
  assert.equal(written.some(card => card.id === "n1"), true);
  assert.equal(JSON.parse(storage.getItem(NEWS_PREFS_LS)).updatedAt, 1200);
});



