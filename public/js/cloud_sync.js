/* v4.0 Life Hub: единый слой Google Auth + Firebase Sync.
   Принципы:
   - SDK грузится лениво (локальный ./vendor/*-compat.js, затем CDN как резерв);
   - никаких гонок вида Promise.race с 4-секундным таймаутом;
   - в облако уходят только лёгкие метаданные, файлы книг и аудио — никогда;
   - секретные данные (заметки-сейф, документы, скидочные карты, аудиокниги) сюда не попадают;
   - без входа и офлайн всё работает локально, без навязчивых окон.
   Чистые функции (конфиг, пути, нормализация, LWW-слияние) не трогают DOM и тестируются в Node. */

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
export const SYNC_SECTIONS = Object.freeze(["reading_state", "srs_summary", "roadmap", "hub_prefs", "math", "notes", "pronunciation"]);
export const SYNC_SCHEMA = 1;
export const SYNC_DEBOUNCE_MS = 2500;
export const SYNC_DB_NAME = "hub_cloud_v1";

/* Поля, которым запрещено покидать устройство. Проверяются рекурсивно по ключу. */
export const FORBIDDEN_KEYS = Object.freeze([
  "vault", "vault_docs", "vault_cards", "discount_cards", "secret_notes", "notes_secret",
  "audiobook", "audiobooks", "audio_blob", "book_file", "bookfile", "m4b", "file_blob",
  "apiKey", "api_key", "apiKeys", "keys", "key", "password", "passphrase", "token", "secret"
]);

const FORBIDDEN = new Set(FORBIDDEN_KEYS);

export function syncDocPath(uid, section) {
  const user = String(uid || "").trim();
  if (!user || /[/.]/.test(user)) throw new Error("Некорректный uid.");
  if (!SYNC_SECTIONS.includes(section)) throw new Error("Неизвестная секция синхронизации: " + section);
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

function scrub(value, depth = 0) {
  if (depth > 8) return null;
  if (Array.isArray(value)) return value.slice(0, 2000).map(item => scrub(item, depth + 1)).filter(item => item !== undefined);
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
  if (typeof value === "string") return value.slice(0, 20000);
  return value;
}

/* Белый список полей на секцию: всё остальное отбрасывается до отправки. */
const SECTION_FIELDS = Object.freeze({
  reading_state: ["bookId", "bookTitle", "chapterIndex", "positionMs", "bookmarks", "updatedAt", "deviceId"],
  srs_summary: ["cards", "stats", "phrases", "profile", "updatedAt", "deviceId"],
  roadmap: ["version", "title", "days", "updatedAt", "deviceId"],
  hub_prefs: ["moduleThemes", "dailyQuote", "theme", "updatedAt", "deviceId"]
});

export function sanitizeSyncPayload(section, payload) {
  if (!SYNC_SECTIONS.includes(section)) return null;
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

export function detectOnline(nav = globalThis.navigator) {
  return nav ? nav.onLine !== false : true;
}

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

/* ---------- Менеджер синхронизации ---------- */
export function createCloudSync(app) {
  let firebaseApp = null, auth = null, db = null, user = null;
  let state = { status: "idle", uid: "", email: "", message: "" };
  const listeners = new Set();
  const queue = new Map();
  let timer = 0, flushing = false;

  const notify = () => { for (const fn of listeners) { try { fn({ ...state }); } catch { /* подписчик не должен ломать синк */ } } };
  const setState = patch => { state = { ...state, ...patch }; notify(); };

  function status() {
    if (!detectOnline()) return { status: "offline", uid: state.uid, email: state.email, message: "Офлайн" };
    return { ...state };
  }

  function subscribe(fn) {
    if (typeof fn !== "function") return () => {};
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  async function init() {
    if (firebaseApp) return { auth, db };
    const sdk = await ensureSdk();
    firebaseApp = sdk.apps?.length ? sdk.app() : sdk.initializeApp({ ...FIREBASE_CONFIG });
    auth = sdk.auth(firebaseApp);
    db = sdk.firestore(firebaseApp);
    try {
      await db.enablePersistence({ synchronizeTabs: true });
    } catch { /* несколько вкладок или Safari — работаем без persistence */ }
    auth.onAuthStateChanged(next => {
      user = next || null;
      setState(next ? { status: "signed", uid: next.uid, email: next.email || "", message: "Синхронизировано" } : { status: "signedout", uid: "", email: "", message: "Войти в Google" });
    });
    return { auth, db };
  }

  async function signIn() {
    await init();
    const provider = new globalThis.firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters?.({ prompt: "select_account" });
    /* На iPad в режиме PWA (и в Safari на iOS) всплывающее окно почти всегда закрывается —
       сразу идём через redirect, чтобы вход не выглядел «сломанным». */
    if (shouldUseRedirect()) {
      await auth.signInWithRedirect(provider);
      return { ok: true, mode: "redirect" };
    }
    try {
      const result = await auth.signInWithPopup(provider);
      user = result.user;
      setState({ status: "signed", uid: user.uid, email: user.email || "", message: "Синхронизировано" });
      return { ok: true, mode: "popup" };
    } catch (error) {
      const code = String(error?.code || "");
      const needsRedirect = /popup|blocked|cancelled|operation-not-supported/i.test(code);
      if (!needsRedirect) throw error;
      await auth.signInWithRedirect(provider);
      return { ok: true, mode: "redirect" };
    }
  }

  /* Чистая проверка среды: где popup заведомо ненадёжен. */
  function shouldUseRedirect() {
    try {
      if (globalThis.navigator?.standalone === true) return true;
      const ua = String(globalThis.navigator?.userAgent || "");
      const isIOS = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && Number(globalThis.navigator?.maxTouchPoints || 0) > 1);
      if (!isIOS) return false;
      const standalone = globalThis.matchMedia?.("(display-mode: standalone)")?.matches;
      return standalone === true || /Safari/.test(ua);
    } catch { return false; }
  }

  async function completeRedirect() {
    await init();
    try {
      const result = await auth.getRedirectResult();
      if (result?.user) {
        user = result.user;
        setState({ status: "signed", uid: user.uid, email: user.email || "", message: "Синхронизировано" });
      }
    } catch { /* отменённый redirect не считается ошибкой приложения */ }
  }

  async function signOut() {
    if (!auth) return { ok: true };
    await auth.signOut();
    user = null;
    setState({ status: "signedout", uid: "", email: "", message: "Войти в Google" });
    return { ok: true };
  }

  function path(section) {
    if (!user) throw new Error("Нужен вход в Google.");
    return syncDocPath(user.uid, section);
  }

  async function push(section, payload) {
    if (!user || !db) return { ok: false, reason: "signedout" };
    const clean = sanitizeSyncPayload(section, { ...payload, updatedAt: payload?.updatedAt || Date.now() });
    if (!clean) return { ok: false, reason: "invalid" };
    await db.doc(syncDocPath(user.uid, section)).set(clean, { merge: true });
    return { ok: true, section };
  }

  async function pull(section) {
    if (!user || !db) return null;
    const snap = await db.doc(syncDocPath(user.uid, section)).get();
    return snap.exists ? snap.data() : null;
  }

  /* Дебаунс: несколько быстрых изменений дают одну запись. */
  function enqueue(section, payload) {
    if (!SYNC_SECTIONS.includes(section)) return;
    queue.set(section, { ...payload, updatedAt: Date.now() });
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = 0; void flush(); }, SYNC_DEBOUNCE_MS);
  }

  async function flush() {
    if (flushing || !user || !detectOnline()) return { ok: false, reason: "idle" };
    flushing = true;
    const batch = [...queue.entries()];
    queue.clear();
    try {
      for (const [section, payload] of batch) await push(section, payload);
      setState({ status: "signed", message: "Синхронизировано" });
      return { ok: true, sections: batch.map(item => item[0]) };
    } catch (error) {
      setState({ status: "error", message: "Не удалось синхронизировать" });
      return { ok: false, reason: error?.message || "error" };
    } finally {
      flushing = false;
    }
  }

  return { init, signIn, signOut, completeRedirect, status, subscribe, push, pull, enqueue, flush, path, get uid() { return user?.uid || ""; } };
}
