

/* v4.0 MONOLITH: «∑ Живая математика».
   Модуль — тонкая обёртка: компактная полоса сверху и полноэкранный iframe с офлайн-книгой.
   Никаких CSS/JS-конфликтов с ридером: всё живёт внутри своего контейнера. */

import { createUiIcon } from "../ui_icons.js";

import { registerBackupProvider } from "../backup_registry.js";

export const MATH_APP_PATH = "./apps/math/index.html";
export const MATH_TOP_HEIGHT = 48;
export const MATH_THEME_STYLE_ID = "hub-math-theme";
export const MATH_LS_PREFIX = "perelman.";
export const MATH_SYNC_SECTION = "math";
export const MATH_SYNC_DOC = uid => `users/${String(uid || "").trim()}/hub_sync/${MATH_SYNC_SECTION}`;

/* v5.7: индикатор офлайн-готовности — проверяем Cache API на ./apps/math/index.html. */
export async function probeMathOffline(cachesApi = globalThis.caches, base = globalThis.location?.href || "http://localhost/") {
  try {
    if (!cachesApi || typeof cachesApi.match !== "function") return false;
    const hit = await cachesApi.match(new URL(MATH_APP_PATH, base).href);
    return Boolean(hit);
  } catch { return false; }
}
export function extractMathAssets(html, base = "http://localhost/apps/math/index.html") {
  const out = new Set();
  const re = /(?:src|href)\s*=\s*["']([^"'#?]+\.(?:js|css|json|svg|png|woff2?))["']/gi;
  let m;
  while ((m = re.exec(String(html || "")))) {
    try { const u = new URL(m[1], base); if (u.origin === new URL(base).origin) out.add(u.href); } catch { /* пропускаем кривой адрес */ }
  }
  return [...out];
}
export async function saveMathOffline({ fetchFn = globalThis.fetch?.bind(globalThis), cachesApi = globalThis.caches, base = globalThis.location?.href || "http://localhost/" } = {}) {
  if (!fetchFn || !cachesApi) return false;
  const indexUrl = new URL(MATH_APP_PATH, base).href;
  const res = await fetchFn(indexUrl, { cache: "reload" });
  if (!res.ok) return false;
  const html = await res.clone().text();
  const cache = await cachesApi.open("ear-data-math-offline");
  await cache.put(indexUrl, res);
  for (const url of extractMathAssets(html, indexUrl)) {
    try { const r = await fetchFn(url); if (r.ok) await cache.put(url, r); } catch { /* ресурс догрузится при открытии */ }
  }
  return true;
}

const MATH_THEME_VARS = Object.freeze([
  "--bg", "--surface", "--surface-raised", "--text", "--muted",
  "--accent", "--accent-fill", "--on-accent", "--border", "--ai-ok",
  "--btn-glow", "--tab-glow", "--glow", "--glow-intensity",
  "--font-ui", "--font-book"
]);
const MATH_ALIASES = Object.freeze({
  "--paper": "var(--bg)", "--paper-2": "var(--surface)", "--ink": "var(--text)", "--ink-soft": "var(--muted)", "--line": "var(--border)", "--plate": "var(--surface-raised)",
  "--font-serif": "var(--font-book, Georgia, serif)", "--font-text": "var(--font-book, Georgia, serif)"
});

/* Собираем реальные значения CSS-переменных активной темы Хаба. */
export function collectThemeVars(style) {
  const out = {};
  if (!style || typeof style.getPropertyValue !== "function") return out;
  for (const name of MATH_THEME_VARS) {
    const value = String(style.getPropertyValue(name) || "").trim();
    if (value) out[name] = value;
  }
  return out;
}

/* v5.32: явный выбор «Галерея» / «Ночной зал» внутри книги сильнее
   палитры Хаба. Хост-токены применяются только к auto/без явной темы. */
export function mathUsesHostPalette(theme) {
  const value = String(theme || "");
  return value !== "light" && value !== "dark";
}

/* Чистая функция: по набору переменных строим CSS для iframe. */
export function buildMathThemeCss(vars = {}) {
  const lines = [];
  for (const [name, value] of Object.entries(vars || {})) {
    if (!/^--[a-z-]+$/.test(name)) continue;
    const safe = String(value).replace(/[;{}<>]/g, "").trim();
    if (safe) lines.push(`  ${name}: ${safe};`);
  }
  for (const [name, value] of Object.entries(MATH_ALIASES)) lines.push(`  ${name}: ${value};`);
  const scope = ':root:not([data-theme="light"]):not([data-theme="dark"]), :root[data-theme="auto"], :root[data-mode]:not([data-theme="light"]):not([data-theme="dark"])';
  const body = lines.length ? `${scope} {\n${lines.join("\n")}\n}` : "";
  return [
    body,
    "html, body { background: var(--paper, var(--bg, #121214)); color: var(--ink, var(--text, #f2f2f3)); }",
    "body { accent-color: var(--accent, #d8b45a); }",
    "a { color: var(--accent, #d8b45a); }",
    "::selection { background: var(--accent-fill, var(--accent, #d8b45a)); color: var(--on-accent, #111); }",
    /* v5.45 (TASK 7): нативные контролы iframe больше не «белые в темноте»:
       color-scheme следует режиму Хаба, а поля берут бумажную поверхность темы. */
    ':root[data-mode="dark"] { color-scheme: dark; }',
    ':root[data-mode="light"] { color-scheme: light; }',
    "input, select, textarea, button { color: var(--ink, var(--text, #f2f2f3)); background-color: var(--paper-2); border-color: var(--line, var(--border)); }",
    "input::placeholder, textarea::placeholder { color: var(--ink-soft, var(--muted)); opacity: 1; }",
    "input:focus-visible, select:focus-visible, textarea:focus-visible { outline: 2px solid var(--accent, #d8b45a); outline-offset: 2px; }"
  ].filter(Boolean).join("\n");
}

/* Прогресс «Живой математики» живёт в localStorage с префиксом perelman. */
export function collectMathProgress(storage) {
  const out = {};
  const store = storage || (typeof localStorage === "undefined" ? null : localStorage);
  if (!store || typeof store.length !== "number") return out;
  for (let i = 0; i < store.length; i += 1) {
    const key = store.key(i);
    if (!key || !key.startsWith(MATH_LS_PREFIX)) continue;
    const value = store.getItem(key);
    if (typeof value === "string" && value.length <= 20000) out[key] = value;
  }
  return out;
}

/* v4.7: оценка прогресса «Живой математики» — число решённых/пройденных элементов в perelman.*. */
function mathLeafScore(value, depth = 0) {
  if (depth > 6 || value == null) return 0;
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : 0;
  if (value === true) return 1;
  if (Array.isArray(value)) return value.reduce((sum, item) => sum + mathLeafScore(item, depth + 1), 0);
  if (typeof value === "object") return Object.values(value).reduce((sum, item) => sum + mathLeafScore(item, depth + 1), 0);
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return 0;
    try { return mathLeafScore(JSON.parse(trimmed), depth + 1); } catch { return 0; }
  }
  return 0;
}

export function mathProgressScore(storage) {
  const progress = collectMathProgress(storage);
  let score = 0;
  for (const value of Object.values(progress)) score += mathLeafScore(value);
  return score;
}

export function emitMathActivity(target = typeof window === "undefined" ? null : window) {
  if (!target || typeof target.dispatchEvent !== "function" || typeof CustomEvent === "undefined") return false;
  target.dispatchEvent(new CustomEvent("hub:activity", { detail: { type: "math" } }));
  return true;
}

/* v4.4: слияние по максимуму/объединению, а не «локальное всегда главнее».
   Раньше локальный устаревший ноль затирал реальный прогресс с другого устройства.
   Для числовых значений берём максимум, для объектов — рекурсивное объединение,
   для строк — более длинную (она содержит больше пройденного материала). */
function mergeMathValue(localValue, remoteValue) {
  if (localValue == null) return remoteValue;
  if (remoteValue == null) return localValue;
  if (typeof localValue === "number" && typeof remoteValue === "number") return Math.max(localValue, remoteValue);
  if (typeof localValue === "string" && typeof remoteValue === "string") return localValue.length >= remoteValue.length ? localValue : remoteValue;
  if (typeof localValue === "object" && typeof remoteValue === "object") {
    const out = { ...remoteValue };
    for (const [key, value] of Object.entries(localValue)) out[key] = mergeMathValue(value, remoteValue[key]);
    return out;
  }
  return localValue;
}

export function mergeMathProgress(localProgress, remoteProgress) {
  const local = localProgress && typeof localProgress === "object" ? localProgress : {};
  const remote = remoteProgress && typeof remoteProgress === "object" ? remoteProgress : {};
  const merged = { ...remote };
  for (const [key, value] of Object.entries(local)) {
    if (!key.startsWith(MATH_LS_PREFIX)) continue;
    merged[key] = mergeMathValue(value, merged[key]);
  }
  return merged;
}

/* ---------- Бэкап на флешку: провайдер «math» ---------- */
export const MATH_BACKUP_ID = "math";
export const MATH_BACKUP_TYPE = "hub_math_backup";

export function exportMathBackup(storage) {
  return {
    type: MATH_BACKUP_TYPE,
    schema_version: "1.0",
    exported_at: new Date().toISOString(),
    progress: collectMathProgress(storage)
  };
}

export function importMathBackup(payload, storage) {
  const data = payload && typeof payload === "object" ? payload : null;
  if (!data || data.type !== MATH_BACKUP_TYPE) return { imported: 0, skipped: true };
  const progress = data.progress && typeof data.progress === "object" ? data.progress : {};
  const written = applyMathProgress(progress, storage);
  return { imported: written };
}

try { registerBackupProvider(MATH_BACKUP_ID, () => exportMathBackup(), payload => importMathBackup(payload)); }
catch { /* реестр бэкапа недоступен — математика продолжает работать локально */ }

export function applyMathProgress(progress, storage) {
  const store = storage || (typeof localStorage === "undefined" ? null : localStorage);
  if (!store) return 0;
  let written = 0;
  for (const [key, value] of Object.entries(progress || {})) {
    if (!key.startsWith(MATH_LS_PREFIX) || typeof value !== "string") continue;
    try { store.setItem(key, value); written += 1; } catch { /* квота — не критично */ }
  }
  return written;
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = String(value);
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

/* v4.2: миниатюрная геометрическая эмблема рядом с названием — в стиле активной темы. */
function buildMathEmblem() {
  const NS = "http://www.w3.org/2000/svg";
  const make = (name, attrs = {}) => {
    const node = document.createElementNS(NS, name);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    return node;
  };
  const root = make("svg", { viewBox: "0 0 24 24", class: "math-emblem", role: "presentation", "aria-hidden": "true", focusable: "false" });
  root.append(
    make("circle", { cx: 12, cy: 12, r: 10.5, class: "math-emblem-ring" }),
    make("path", { d: "M7 8.5 L12 17 L17 8.5", class: "math-emblem-glyph" }),
    make("line", { x1: 8.5, y1: 5.5, x2: 15.5, y2: 5.5, class: "math-emblem-glyph" })
  );
  return root;
}

let mounted = null;

async function appAvailable(path) {
  try {
    const response = await fetch(path, { method: "GET", cache: "no-store" });
    if (!response.ok) return false;
    const type = (response.headers.get("content-type") || "").toLowerCase();
    if (type && !type.includes("html")) return false;
    const text = await response.text();
    return text.trim().length > 40;
  } catch {
    return false;
  }
}

export async function mount(container, ctx = {}) {
  unmount();
  const root = el("div", { class: "math-root" });
  root.style.display = "flex";
  root.style.flexDirection = "column";
  root.style.height = "100%";
  root.style.minHeight = "0";

  const bar = el("header", { class: "math-top" });
  const back = el("button", { type: "button", class: "math-btn math-back ui-home-btn", "aria-label": "На главный экран MONOLITH", title: "На главный экран" });
  const backIcon = createUiIcon("home", 20);
  if (backIcon) back.append(backIcon);
  back.addEventListener("click", () => { if (typeof ctx.close === "function") ctx.close(); });
  const title = el("strong", { class: "math-title", text: "Живая математика" });
  const reload = el("button", { type: "button", class: "math-btn", text: "↻", "aria-label": "Перезагрузить приложение" });
  const titleWrap = el("div", { class: "math-title-wrap" }, buildMathEmblem(), title);
  const offline = el("button", { type: "button", class: "math-btn math-offline", "data-testid": "math-offline", text: "…", "aria-live": "polite" });
  offline.hidden = true;
  const paintOffline = ready => {
    offline.hidden = false; offline.dataset.state = ready ? "ready" : "idle";
    offline.textContent = ready ? "Офлайн готов" : "Сохранить офлайн";
    offline.disabled = ready;
  };
  offline.addEventListener("click", async () => {
    offline.disabled = true; offline.textContent = "Сохраняю…";
    let ok = false;
    try { ok = await saveMathOffline(); } catch { ok = false; }
    if (ok) { paintOffline(await probeMathOffline()); ctx.notify?.("Живая математика сохранена для работы без сети."); }
    else { paintOffline(false); ctx.notify?.("Не удалось сохранить: проверьте сеть."); }
  });
  void probeMathOffline().then(paintOffline);
  bar.append(back, titleWrap, offline, reload);

  const stage = el("div", { class: "math-stage" });
  root.append(bar, stage);
  container.replaceChildren(root);
  mounted = { root, stage };

  /* v4.7: рост perelman.* → hub:activity {type:"math"} (авто-отметка привычки). */
  let mathScore = 0;
  try { mathScore = mathProgressScore(); } catch { mathScore = 0; }
  const onMathStorage = event => {
    if (event && event.key && !String(event.key).startsWith(MATH_LS_PREFIX)) return;
    let next = mathScore;
    try { next = mathProgressScore(); } catch { return; }
    if (next > mathScore) emitMathActivity();
    mathScore = next;
  };
  if (typeof window !== "undefined") window.addEventListener("storage", onMathStorage);
  const mathPoll = typeof setInterval === "function" ? setInterval(onMathStorage, 15000) : 0;
  mounted.stopActivity = () => { if (typeof window !== "undefined") window.removeEventListener("storage", onMathStorage); if (mathPoll) clearInterval(mathPoll); };

  const showHint = () => {
    stage.replaceChildren(el("div", { class: "math-hint" },
      el("p", { class: "math-hint-title", text: "«Живая математика» пока недоступна" }),
      el("p", { text: "Эта книга ещё не установлена на устройстве. Остальные разделы работают как обычно, а прогресс математики сохранится, когда книга появится." }),
      el("p", { class: "math-hint-meta", text: "Администратору: сборку нужно положить в public/apps/math/." })
    ));
  };

  const paintThemeInto = frame => {
    try {
      const doc = frame.contentDocument;
      if (!doc || !doc.head) return false;
      const style = getComputedStyle(document.documentElement);
      const css = buildMathThemeCss(collectThemeVars(style));
      if (!css) return false;
      let node = doc.getElementById(MATH_THEME_STYLE_ID);
      if (!node) {
        node = doc.createElement("style");
        node.id = MATH_THEME_STYLE_ID;
        doc.head.append(node);
      }
      node.textContent = css;
      /* v5.3 (DEV-42) + v5.32: режим Хаба переносим, но data-theme книги
         не перезаписываем — «Галерея» и «Ночной зал» остаются главными. */
      try {
        const host = document.documentElement;
        const mode = host.dataset.mode === "dark" ? "dark" : "light";
        if (doc.documentElement.dataset.mode !== mode) doc.documentElement.dataset.mode = mode;
      } catch { /* доступ к iframe может быть закрыт */ }
      return true;
    } catch { return false; }
  };

  let themeObserver = null;
  const watchTheme = frame => {
    try { themeObserver?.disconnect(); } catch { /* нет наблюдателя */ }
    try {
      themeObserver = new MutationObserver(() => { paintThemeInto(frame); });
      themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme", "data-mode"] });
      /* v5.43 (AUDIT-W3): наблюдатель живёт на mounted и снимается в unmount(). */
      if (mounted) mounted.stopTheme = () => { try { themeObserver?.disconnect(); } catch { /* уже отключён */ } };
    } catch { themeObserver = null; }
  };

  const renderFrame = () => {
    const frame = el("iframe", {
      class: "math-frame",
      src: MATH_APP_PATH,
      title: "Живая математика",
      loading: "eager",
      allow: "fullscreen",
      sandbox: "allow-scripts allow-same-origin",
      referrerpolicy: "no-referrer"
    });
    frame.style.width = "100%";
    frame.style.border = "0";
    frame.style.display = "block";
    frame.style.flex = "1 1 auto";
    frame.style.background = "var(--bg)";
    /* v4.4 (P0-2.4): сначала fallback на svh/старые браузеры, затем точный dvh. */
    frame.style.height = "calc(100vh - " + MATH_TOP_HEIGHT + "px)";
    frame.style.height = "calc(100svh - " + MATH_TOP_HEIGHT + "px)";
    frame.style.height = "calc(100dvh - " + MATH_TOP_HEIGHT + "px)";
    frame.addEventListener("load", () => {
      paintThemeInto(frame);
      watchTheme(frame);
    });
    stage.replaceChildren(frame);
    return frame;
  };

  reload.addEventListener("click", () => {
    void (async () => {
      if (await appAvailable(MATH_APP_PATH)) renderFrame();
      else showHint();
    })();
  });

  /* Прогресс «Живой математики»: тянем облако один раз, локальное не затираем. */
  const syncMath = async mode => {
    try {
      const cloud = ctx.hub?.cloud;
      if (!cloud || typeof cloud.status !== "function") return;
      const status = cloud.status();
      if (status?.status !== "signed") return;
      if (mode === "pull") {
        /* v5.43 (AUDIT-W3): не «докидываем отсутствующее», а сливаем прогресс,
           иначе облако и локальная копия расходились по разным ключам. */
        const remote = (await cloud.pull("math"))?.progress || {};
        const local = collectMathProgress();
        applyMathProgress(mergeMathProgress(local, remote));
      }
      /* v5.12: не пишем в Firestore напрямую — только через очередь и общий merge. */
      const progress = collectMathProgress();
      if (Object.keys(progress).length) {
        const queued = cloud.enqueue("math", { progress, updatedAt: Date.now() });
        if (queued?.ok) await cloud.flush();
      }
    } catch { /* синхронизация прогресса не блокирует книгу */ }
  };;

  if (await appAvailable(MATH_APP_PATH)) {
    await syncMath("pull");
    renderFrame();
  } else showHint();

  const flush = () => { void syncMath("push"); };
  try { window.addEventListener("pagehide", flush); } catch { /* среда без window */ }
  /* v5.43 (AUDIT-W3): pagehide снимается в unmount(), иначе висящий flush. */
  if (mounted) mounted.stopMath = () => { try { window.removeEventListener("pagehide", flush); } catch { /* уже снят */ } };

  return () => {
    try { themeObserver?.disconnect(); } catch { /* уже отключён */ }
    themeObserver = null;
    try { window.removeEventListener("pagehide", flush); } catch { /* уже снят */ }
    flush();
    unmount();
  };
}

export function unmount() {
  if (!mounted) return;
  const frame = mounted.stage.querySelector("iframe");
  if (frame) frame.setAttribute("src", "about:blank");
  try { mounted.observer?.disconnect?.(); } catch { /* наблюдателя нет */ }
  try { mounted.stopActivity?.(); } catch { /* слушатель уже снят */ }
  try { mounted.stopTheme?.(); } catch { /* тема уже отключена */ }
  try { mounted.stopMath?.(); } catch { /* pagehide уже снят */ }
  mounted.root.remove();
  mounted = null;
}







