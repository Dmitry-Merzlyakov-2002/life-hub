/* v4.3 MONOLITH: модуль «🔐 Сейф и Карты».
   Две независимые зоны:
   - «Сейф документов» под Паролем №2 (AES-256-GCM, PBKDF2 600 000 итераций для новых контейнеров; старые открываются по header.iterations);
   - «Скидочные карты» — без пароля, но с локальным штрихкодом (EAN-13 / Code 128).
   Ни документы, ни карты НИКОГДА не уходят в Firebase и НИКОГДА не отправляются в ИИ.
   В бэкап на флешку документы попадают строго зашифрованным контейнером.
   v4.6: фото и PDF документов шифруются по одному (AES-256-GCM, случайный IV) и лежат в IndexedDB
   hub_vault_db/encrypted_files; ключ файла хранится ТОЛЬКО внутри зашифрованного контейнера.
   Фото скидочных карт — локально в hub_cards_db, без пароля и без сети.
   Чистое ядро (encodeEan13Bits, encodeCode128Bits, daysUntilExpiry, normalizeCard)
   не трогает DOM; разметка строится через createElement / createElementNS. */

import { createUiIcon } from "../ui_icons.js";
import { recognizeLoyaltyCardFromImage } from "../ai_tutor.js";

import { sealWithPassword, openSealed } from "../crypto_local.js";
import { registerBackupProvider } from "../backup_registry.js";
import {
  storeEncryptedFile, loadDecryptedFile, deleteEncryptedFile, normalizeFileMeta,
  putCardImage, getCardImage, deleteCardImage, compressImageFile, VAULT_FILE_MAX_BYTES
} from "../vault_files.js";

export const VAULT_LS = "hub_vault_docs_v1";
/* v5.10 (ECO-04): только сроки, без названий, номеров, заметок и id файлов. */
export const VAULT_EXPIRY_LS = "hub_vault_expiry_hints_v1";
export const VAULT_EXPIRY_WARN_DAYS = 30;

const EXPIRY_ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

/* Только действующие даты — ни одного другого поля из документов. */
export function buildVaultExpiryHints(docs) {
  const seen = new Set();
  for (const doc of Array.isArray(docs) ? docs : []) {
    const expires = String(doc?.expires || "");
    if (!EXPIRY_ISO_RE.test(expires)) continue;
    if (Number.isNaN(new Date(`${expires}T00:00:00`).getTime())) continue;
    seen.add(expires);
  }
  return [...seen].sort().slice(0, 120).map(expires => ({ expires }));
}

export function writeVaultExpiryHints(docs) {
  try { localStorage.setItem(VAULT_EXPIRY_LS, JSON.stringify(buildVaultExpiryHints(docs))); return true; }
  catch { return false; }
}

export function readVaultExpiryHints() {
  try {
    const raw = JSON.parse(localStorage.getItem(VAULT_EXPIRY_LS) || "[]");
    const list = Array.isArray(raw) ? raw : [];
    return list.map(item => (item && EXPIRY_ISO_RE.test(String(item.expires || "")) ? { expires: String(item.expires) } : null)).filter(Boolean);
  } catch { return []; }
}

/* Есть ли срок в ближайшие days дней или уже истёкший. */
export function hasVaultExpirySoon(hints, todayISO, days = VAULT_EXPIRY_WARN_DAYS) {
  const limit = Number.isFinite(Number(days)) ? Number(days) : VAULT_EXPIRY_WARN_DAYS;
  for (const hint of Array.isArray(hints) ? hints : []) {
    const left = daysUntilExpiry(hint?.expires, todayISO);
    if (left === null) continue;
    if (left <= limit) return true;
  }
  return false;
}
export const VAULT_CARDS_LS = "hub_vault_cards_v1";
export const VAULT_BACKUP_ID = "vault_docs";
/* v5.13 (B-05): карты и фото — отдельная несекретная секция бэкапа. */
export const VAULT_CARDS_BACKUP_ID = "vault_cards";
export const VAULT_PASSWORD_HINT = "Пароль №2";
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
    createdAt: Number(raw.createdAt || 0) || Date.now()
  };
}

export function normalizeDoc(raw) {
  if (!raw || typeof raw !== "object") return null;
  const title = String(raw.title || "").trim().slice(0, 120);
  if (!title) return null;
  return {
    id: String(raw.id || `doc_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`),
    title,
    number: String(raw.number || "").slice(0, 80),
    note: String(raw.note || "").slice(0, 400),
    expires: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.expires || "")) ? raw.expires : "",
    files: (Array.isArray(raw.files) ? raw.files : []).map(normalizeFileMeta).filter(Boolean).slice(0, 12),
    createdAt: Number(raw.createdAt || 0) || Date.now()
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

/* Штрихкод рисуем сами: никаких библиотек и никаких внешних запросов. */
export function buildBarcodeSvg(code, format) {
  const bits = format === "ean13" ? encodeEan13Bits(code) : encodeCode128Bits(code);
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
  const label = document.createElementNS(SVG_NS, "text");
  label.setAttribute("x", String((bits.length * moduleWidth) / 2));
  label.setAttribute("y", "57");
  label.setAttribute("text-anchor", "middle");
  label.setAttribute("class", "vault-barcode-label");
  label.textContent = code;
  svg.append(label);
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
  const state = { tab: "cards", docsUnlocked: false, docsPassword: "", docs: [], cards: [] };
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
  const closeViewers = () => {
    for (const dialog of [...openViewers]) { try { dialog.close(); } catch { /* уже закрыт */ } try { dialog.remove(); } catch { /* уже убран */ } }
    openViewers.clear();
    for (const url of [...objectUrls]) revokeUrl(url);
  };
  const lockDocs = () => {
    closeViewers();
    if (!state.docsUnlocked) return;
    state.docsUnlocked = false;
    state.docsPassword = "";
    state.docs = [];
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
  const onVaultActivity = () => scheduleIdleLock();
  state.cards = (readJson(VAULT_CARDS_LS, []) || []).map(normalizeCard).filter(Boolean);

  const root = el("div", { class: "vault-root", "data-testid": "vault-root" });
  root.addEventListener("pointerdown", onVaultActivity);
  root.addEventListener("keydown", onVaultActivity);
  const head = el("header", { class: "vault-top" });
  const back = el("button", { type: "button", class: "vault-btn vault-back ui-home-btn", "aria-label": "На главный экран MONOLITH", title: "На главный экран" });
  const backIcon = createUiIcon("home", 20);
  if (backIcon) back.append(backIcon);
  back.addEventListener("click", () => { try { ctx.close?.(); } catch { /* возврат не критичен */ } });
  const idleSelect = el("select", { class: "vault-idle", "aria-label": "Автозакрытие сейфа", "data-testid": "vault-idle" });
  for (const minutes of VAULT_IDLE_OPTIONS) idleSelect.append(el("option", { value: String(minutes), text: `Автозакрытие: ${minutes} мин` }));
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
      root.removeEventListener("pointerdown", onVaultActivity);
      root.removeEventListener("keydown", onVaultActivity);
      /* v4.4: при уходе из модуля открытый сейф закрывается, пароль и документы стираются. */
      lockDocs();
    }
  };

  function saveCards(next) {
    state.cards = next;
    if (!writeJson(VAULT_CARDS_LS, next)) notify("Не удалось сохранить карту.");
    paint();
  }

  async function persistDocs(next) {
    const containerData = await sealWithPassword(next, state.docsPassword);
    if (!writeJson(VAULT_LS, containerData)) { notify("Не удалось сохранить документы."); return false; }
    state.docs = next;
    /* v5.10 (ECO-04): обновляем только сроки — для тихой подсказки в Планнере. */
    writeVaultExpiryHints(next);
    return true;
  }

  function paint() {
    const tabs = el("div", { class: "vault-tabs", role: "tablist", "aria-label": "Разделы сейфа" });
    for (const [id, label] of [["cards", "Скидочные карты"], ["docs", "Документы"]]) {
      const tab = el("button", { type: "button", class: "vault-tab", role: "tab", "aria-selected": String(state.tab === id), "data-testid": `vault-tab-${id}` });
      const tabIcon = createUiIcon(id === "cards" ? "vault" : "lock", 18);
      if (tabIcon) { tabIcon.classList.add("vault-tab-icon"); tab.append(tabIcon); }
      tab.append(el("span", { text: label }));
      tab.addEventListener("click", () => { state.tab = id; paint(); });
      tabs.append(tab);
    }
    body.replaceChildren(tabs);
    if (state.tab === "docs") body.append(docsView());
    else body.append(cardsView());
  }

  function docsView() {
    const wrap = el("div", { class: "vault-panel" });
    wrap.append(el("p", { class: "vault-hint", text: "Документы шифруются Паролем №2 на этом устройстве. В облако и в ИИ они не уходят." }));
    if (!state.docsUnlocked) {
      const open = el("button", { type: "button", class: "vault-primary", text: readJson(VAULT_LS, null) ? "🔓 Открыть сейф · Пароль №2" : "🔒 Задать Пароль №2", "data-testid": "vault-unlock" });
      open.addEventListener("click", openUnlockDialog);
      wrap.append(open);
      return wrap;
    }
    const add = el("button", { type: "button", class: "vault-primary", text: "＋ Документ", "data-testid": "vault-add-doc" });
    add.addEventListener("click", () => openDocDialog(null));
    wrap.append(add);
    const list = el("div", { class: "vault-list", "data-testid": "vault-docs" });
    if (!state.docs.length) list.append(el("p", { class: "vault-empty", text: "Сейф пуст. Добавьте первый документ." }));
    for (const doc of sortByExpiry(state.docs)) {
      const card = el("article", { class: "vault-card" });
      card.append(el("h3", { class: "vault-card-title", text: doc.title }));
      if (doc.number) card.append(el("p", { class: "vault-mono", text: doc.number }));
      if (doc.expires) {
        const days = daysUntilExpiry(doc.expires);
        card.append(el("p", { class: `vault-expiry${days !== null && days <= EXPIRY_WARN_DAYS ? " vault-expiry-warn" : ""}`, text: `${doc.expires} · ${expiryLabel(days)}` }));
      }
      if (doc.note) card.append(el("p", { class: "vault-note", text: doc.note }));
      if (doc.files?.length) {
        const fileList = el("div", { class: "vault-files", "data-testid": "vault-doc-files" });
        for (const meta of doc.files) {
          const open = el("button", { type: "button", class: "vault-file-chip", text: `${meta.kind === "pdf" ? "PDF" : "Фото"} · ${meta.name}`, "aria-label": `Открыть ${meta.name}` });
          open.addEventListener("click", () => { void openViewer(meta); });
          fileList.append(open);
        }
        card.append(fileList);
      }
      const actions = el("div", { class: "vault-actions" });
      const edit = el("button", { type: "button", class: "vault-mini", text: "Изменить" });
      edit.addEventListener("click", () => openDocDialog(doc));
      const remove = el("button", { type: "button", class: "vault-mini", text: "Удалить" });
      remove.addEventListener("click", () => {
        void (async () => {
          if (await persistDocs(state.docs.filter(item => item.id !== doc.id))) {
            for (const file of doc.files || []) { try { await deleteEncryptedFile(file.id); } catch { /* файл уже удалён */ } }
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

  function openCheckoutPass(card) {
    const dialog = el("dialog", { class: "vault-dialog vault-checkout-pass", "aria-label": `Карта: ${card.title}`, "data-testid": "vault-checkout-pass" });
    const headRow = el("div", { class: "sheet-heading" });
    const close = el("button", { type: "button", text: "Закрыть" });
    close.addEventListener("click", () => dialog.close());
    headRow.append(el("h2", { text: card.title }), close);
    const pass = el("div", { class: "vault-pass-card" });
    pass.style.setProperty("--pass-color", card.color || "#4d5565");
    pass.style.setProperty("--pass-accent", card.accentColor || "#d8b46a");
    const plate = el("div", { class: "vault-pass-plate" }, buildBarcodeSvg(card.code, card.format));
    const number = el("p", { class: "vault-pass-number", text: String(card.code || "").replace(/(.{4})/g, "$1 ").trim() });
    pass.append(el("span", { class: "vault-pass-kicker", text: formatCardLabel(card.format) }), plate, number);
    if (card.expires) pass.append(el("p", { class: "vault-pass-meta", text: `Действует до ${card.expires}` }));
    if (card.note) pass.append(el("p", { class: "vault-pass-meta", text: card.note }));
    const actions = el("div", { class: "vault-actions vault-pass-actions" });
    const edit = el("button", { type: "button", class: "vault-mini", text: "Изменить", "data-testid": "vault-pass-edit" });
    edit.addEventListener("click", () => { dialog.close(); openCardDialog(card); });
    const remove = el("button", { type: "button", class: "vault-mini", text: "Удалить", "data-testid": "vault-pass-delete" });
    remove.addEventListener("click", () => {
      dialog.close();
      void deleteCardImage(card.id);
      saveCards(state.cards.filter(entry => entry.id !== card.id));
      notify("Карта удалена.");
    });
    actions.append(edit, remove);
    dialog.append(headRow, pass, actions);
    root.append(dialog);
    dialog.addEventListener("close", () => dialog.remove());
    dialog.showModal();
  }

  function cardsView() {
    const wrap = el("div", { class: "vault-panel" });
    wrap.append(el("p", { class: "vault-hint", text: "Карты магазинов хранятся только на устройстве. Пароль не нужен — покажите штрихкод на кассе." }));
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
        item.addEventListener("click", () => openCheckoutPass(card));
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
      if (!hasVault && password.length < MIN_VAULT_PASSWORD) { error.textContent = `Пароль должен быть не короче ${MIN_VAULT_PASSWORD} символов.`; error.hidden = false; return; }
      if (hasVault && !password) { error.textContent = "Введите пароль."; error.hidden = false; return; }
      if (!hasVault && repeat && repeat.value !== password) { error.textContent = "Пароли не совпадают."; error.hidden = false; return; }
      submit.disabled = true;
      void (async () => {
        try {
          if (!hasVault) {
            const created = await sealWithPassword([], password);
            if (!writeJson(VAULT_LS, created)) { error.textContent = "Не удалось создать сейф."; error.hidden = false; return; }
            state.docsUnlocked = true; state.docsPassword = password; state.docs = [];
            writeVaultExpiryHints(state.docs);
            dialog.close(); paint(); notify("Сейф документов создан.");
            return;
          }
          const opened = await openSealed(readJson(VAULT_LS, null), password);
          if (!Array.isArray(opened)) { error.textContent = "Неверный пароль."; error.hidden = false; return; }
          state.docsUnlocked = true; state.docsPassword = password;
          state.docs = opened.map(normalizeDoc).filter(Boolean);
          writeVaultExpiryHints(state.docs);
          dialog.close(); paint(); notify("Сейф открыт.");
        } finally { submit.disabled = false; }
      })();
    });
    dialog.append(headRow, el("p", { class: "vault-hint", text: "Пароль №2 не связан с Паролем №1 из Заметок. Восстановить его нельзя." }), passInput);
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

  function openDocDialog(existing) {
    const dialog = el("dialog", { class: "vault-dialog", "aria-label": "Документ" });
    const headRow = el("div", { class: "sheet-heading" });
    const close = el("button", { type: "button", text: "Закрыть" });
    close.addEventListener("click", () => dialog.close());
    headRow.append(el("h2", { text: existing ? "Изменить документ" : "Новый документ" }), close);
    const title = el("input", { type: "text", placeholder: "Название (например, медстраховка)", "aria-label": "Название", "data-testid": "vault-doc-title", value: existing?.title || "" });
    const number = el("input", { type: "text", placeholder: "Номер или серия", "aria-label": "Номер", "data-testid": "vault-doc-number", value: existing?.number || "" });
    const expires = el("input", { type: "date", "aria-label": "Действует до", "data-testid": "vault-doc-expires", value: existing?.expires || "" });
    const note = el("textarea", { rows: 3, placeholder: "Заметка", "aria-label": "Заметка", "data-testid": "vault-doc-note" });
    note.value = existing?.note || "";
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
        filesBox.append(chip);
      }
    };
    const addFiles = list => {
      for (const file of Array.from(list || [])) {
        if (!/^(image\/|application\/pdf$)/i.test(file.type || "")) { error.textContent = "Допустимы только фото и PDF."; error.hidden = false; continue; }
        if (file.size > VAULT_FILE_MAX_BYTES) { error.textContent = "Файл больше 20 МБ."; error.hidden = false; continue; }
        pendingFiles.push(file);
      }
      drawFiles();
    };
    const pickInput = el("input", { type: "file", accept: "image/*,application/pdf", multiple: true, class: "vault-file-input", "aria-label": "Выбрать фото или PDF", "data-testid": "vault-file-input" });
    const camInput = el("input", { type: "file", accept: "image/*", capture: "environment", class: "vault-file-input", "aria-label": "Сфотографировать документ", "data-testid": "vault-camera-input" });
    pickInput.addEventListener("change", () => { addFiles(pickInput.files); pickInput.value = ""; });
    camInput.addEventListener("change", () => { addFiles(camInput.files); camInput.value = ""; });
    const pickBtn = el("button", { type: "button", class: "vault-mini vault-attach", text: "＋ Фото или PDF" });
    pickBtn.addEventListener("click", () => pickInput.click());
    const camBtn = el("button", { type: "button", class: "vault-mini vault-attach", text: "📷 Камера" });
    camBtn.addEventListener("click", () => camInput.click());
    const compress = el("input", { type: "checkbox", id: "vault-compress", checked: true, "data-testid": "vault-compress" });
    const compressLabel = el("label", { class: "vault-check", for: "vault-compress" }, compress, el("span", { text: "Сжать для экономии (иначе — оригинал)" }));
    const error = el("p", { class: "vault-error", hidden: true });
    const save = el("button", { type: "button", class: "vault-primary", text: "Сохранить", "data-testid": "vault-doc-save" });
    save.addEventListener("click", () => {
      const draft = normalizeDoc({ ...existing, title: title.value, number: number.value, note: note.value, expires: expires.value, files: keptFiles });
      if (!draft) { error.textContent = "Нужно название документа."; error.hidden = false; return; }
      save.disabled = true;
      void (async () => {
        const stored = [];
        try {
          for (const file of pendingFiles) {
            const source = compress.checked && /^image\//i.test(file.type) ? await compressImageFile(file) : file;
            const bytes = new Uint8Array(await source.arrayBuffer());
            const mime = source.type || file.type;
            stored.push(await storeEncryptedFile(bytes, { name: file.name || "файл", mime }));
          }
          draft.files = [...keptFiles, ...stored].slice(0, 12);
          const next = existing ? state.docs.map(item => item.id === draft.id ? draft : item) : [...state.docs, draft];
          if (await persistDocs(next)) {
            const removed = (existing?.files || []).filter(meta => !draft.files.some(item => item.id === meta.id));
            for (const meta of removed) { try { await deleteEncryptedFile(meta.id); } catch { /* уже удалён */ } }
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
    dialog.append(headRow, title, number, el("label", { class: "vault-label", text: "Действует до" }), expires, note,
      el("span", { class: "vault-label", text: "Фото и PDF (шифруются на устройстве, в сеть не уходят)" }),
      filesBox, el("div", { class: "vault-actions" }, pickBtn, camBtn), pickInput, camInput, compressLabel, error, save);
    root.append(dialog);
    dialog.addEventListener("close", () => dialog.remove());
    dialog.showModal();
    setTimeout(() => title.focus({ preventScroll: true }), 40);
  }

  function openCardDialog(existing) {
    const dialog = el("dialog", { class: "vault-dialog vault-card-dialog", "aria-label": "Скидочная карта" });
    const headRow = el("div", { class: "sheet-heading" });
    const close = el("button", { type: "button", text: "Закрыть" });
    close.addEventListener("click", () => dialog.close());
    headRow.append(el("h2", { text: existing ? "Изменить карту" : "Новая карта" }), close);
    const title = el("input", { type: "text", placeholder: "Магазин (например, Maxi)", "aria-label": "Магазин", "data-testid": "vault-card-title", value: existing?.title || "" });
    const code = el("input", { type: "text", inputmode: "numeric", placeholder: "Номер карты", "aria-label": "Номер карты", "data-testid": "vault-card-code", value: existing?.code || "" });
    const format = el("select", { "aria-label": "Формат штрихкода", "data-testid": "vault-card-format" });
    for (const [value, label] of [["ean13", "EAN-13 (13 цифр)"], ["ean8", "EAN-8 (8 цифр)"], ["code128", "Code 128 (буквы и цифры)"], ["qr", "QR"], ["text", "Текст"]]) {
      const option = el("option", { value, text: label });
      if ((existing?.format || "ean13") === value) option.selected = true;
      format.append(option);
    }
    const expires = el("input", { type: "date", "aria-label": "Действует до", "data-testid": "vault-card-expires", value: existing?.expires || "" });
    const note = el("input", { type: "text", placeholder: "Заметка (необязательно)", "aria-label": "Заметка", "data-testid": "vault-card-note", value: existing?.note || "" });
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
    const refresh = () => {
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
    const applyRecognition = data => {
      if (!data) return;
      if (data.name) title.value = data.name;
      if (data.number) code.value = data.number;
      const nextFormat = String(data.format || "").toLowerCase();
      if (CARD_FORMATS.includes(nextFormat)) format.value = nextFormat;
      if (data.expires) expires.value = data.expires;
      if (data.note) note.value = data.note;
      if (data.color) draftColor = data.color;
      if (data.accentColor) draftAccent = data.accentColor;
      refresh();
    };
    const detectLocalBarcode = async file => {
      try {
        if (!("BarcodeDetector" in window) || typeof createImageBitmap !== "function") return null;
        const detector = new window.BarcodeDetector({ formats: ["ean_13", "ean_8", "code_128", "qr_code"] });
        const bitmap = await createImageBitmap(file);
        try {
          const found = await detector.detect(bitmap);
          const first = found?.[0];
          return first?.rawValue ? { rawValue: first.rawValue, format: first.format } : null;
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
      photoNote.textContent = `Распознаю: ${file.name}`;
      setStatus("Смотрю штрихкод на устройстве…");
      const localBarcode = await detectLocalBarcode(file);
      if (localBarcode) setStatus("Штрихкод найден — сверяю с ИИ…");
      try {
        const base64 = await fileBase64(file);
        const result = await recognizeLoyaltyCardFromImage({
          base64, mimeType: file.type || "image/jpeg", localBarcode,
          onStatus: event => setStatus(String(event?.message || (event?.phase === "run" ? "Распознаю…" : "")))
        });
        if (result?.data) {
          applyRecognition(result.data);
          setStatus(result.source === "local" ? "Штрихкод распознан на устройстве" : "Поля заполнены — проверьте номер");
        } else {
          setStatus("Не распознал. Введите номер вручную — фото сохранится.");
        }
      } catch {
        setStatus("ИИ недоступен. Введите номер вручную или попробуйте фото ещё раз.");
      }
    };
    photoInput.addEventListener("change", () => {
      const file = photoInput.files?.[0];
      photoInput.value = "";
      if (file) void recognizePhoto(file);
    });
    const recognizeBtn = el("button", { type: "button", class: "vault-primary vault-recognize-cta", text: "Распознать карту по фото", "data-testid": "vault-card-recognize" });
    recognizeBtn.addEventListener("click", () => photoInput.click());
    const photoBtn = el("button", { type: "button", class: "vault-mini vault-attach", text: "＋ Фото", "data-testid": "vault-card-photo-button" });
    photoBtn.addEventListener("click", () => photoInput.click());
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
        try {
          if (cardPhoto) {
            const source = await compressImageFile(cardPhoto, { maxSide: 1800, quality: 0.85 });
            await putCardImage(draft.id, new Uint8Array(await source.arrayBuffer()), source.type || cardPhoto.type || "image/jpeg");
            draft.photo = true;
          } else if (dropPhoto) await deleteCardImage(draft.id);
        } catch (failure) { notify(String(failure?.message || "Не удалось сохранить фото карты.")); }
        const next = existing ? state.cards.map(item => item.id === draft.id ? draft : item) : [...state.cards, draft];
        dialog.close();
        saveCards(next);
        notify("Карта сохранена.");
      })();
    });
    const photoActions = el("div", { class: "vault-actions vault-card-photo-actions" }, photoBtn, photoDrop);
    dialog.append(headRow, recognizeBtn, title, code, format, el("label", { class: "vault-label", text: "Действует до" }), expires, note, preview, statusPill, photoNote, photoActions, photoInput, error, save);
    root.append(dialog);
    dialog.addEventListener("close", () => { if (statusTimer) clearTimeout(statusTimer); dialog.remove(); });
    dialog.showModal();
    setTimeout(() => title.focus({ preventScroll: true }), 40);
  }

  /* Полноэкранный просмотр: фото с увеличением, PDF и «Скачать». */
  async function openViewer(meta) {
    let bytes;
    try { bytes = await loadDecryptedFile(meta); }
    catch (failure) { notify(String(failure?.message || "Не удалось открыть файл.")); return; }
    const url = makeUrl(bytes, meta.mime);
    const dialog = el("dialog", { class: "vault-dialog vault-viewer", "aria-label": `Просмотр: ${meta.name}`, "data-testid": "vault-viewer" });
    const headRow = el("div", { class: "sheet-heading" });
    const close = el("button", { type: "button", text: "Закрыть", "data-testid": "vault-viewer-close" });
    close.addEventListener("click", () => dialog.close());
    headRow.append(el("h2", { text: meta.name }), close);
    const stage = el("div", { class: "vault-viewer-stage" });
    let zoom = 1;
    const tools = el("div", { class: "vault-actions" });
    if (meta.kind === "image") {
      const img = el("img", { class: "vault-viewer-img", src: url, alt: meta.name });
      const apply = () => { img.style.transform = `scale(${zoom})`; img.style.transformOrigin = "top left"; };
      const zoomIn = el("button", { type: "button", class: "vault-mini", text: "＋", "aria-label": "Увеличить" });
      const zoomOut = el("button", { type: "button", class: "vault-mini", text: "－", "aria-label": "Уменьшить" });
      zoomIn.addEventListener("click", () => { zoom = Math.min(5, zoom + 0.5); apply(); });
      zoomOut.addEventListener("click", () => { zoom = Math.max(1, zoom - 0.5); apply(); });
      img.addEventListener("dblclick", () => { zoom = zoom > 1 ? 1 : 2.5; apply(); });
      stage.append(img);
      tools.append(zoomOut, zoomIn);
    } else if (meta.kind === "pdf") {
      stage.append(el("iframe", { class: "vault-viewer-pdf", src: url, title: meta.name }));
    } else stage.append(el("p", { class: "vault-hint", text: "Предпросмотр недоступен — используйте «Скачать»." }));
    const download = el("button", { type: "button", class: "vault-mini", text: "Скачать", "data-testid": "vault-viewer-download" });
    download.addEventListener("click", () => {
      const link = el("a", { href: url, download: meta.name });
      root.append(link); link.click(); link.remove();
    });
    tools.append(download);
    dialog.append(headRow, tools, stage);
    root.append(dialog);
    openViewers.add(dialog);
    dialog.addEventListener("close", () => { openViewers.delete(dialog); revokeUrl(url); dialog.remove(); });
    dialog.showModal();
  }

  /* Режим кассы: белая подложка, крупный штрихкод и (если есть) фото карты. */
  async function openCashier(card) {
    const dialog = el("dialog", { class: "vault-dialog vault-cashier", "aria-label": `Касса: ${card.title}`, "data-testid": "vault-cashier-dialog" });
    const headRow = el("div", { class: "sheet-heading" });
    const close = el("button", { type: "button", text: "Закрыть" });
    close.addEventListener("click", () => dialog.close());
    headRow.append(el("h2", { text: card.title }), close);
    const code = el("div", { class: "vault-barcode-cashier" }, buildBarcodeSvg(card.code, card.format));
    dialog.append(headRow, code, el("p", { class: "vault-mono vault-cashier-code", text: card.code }));
    let url = "";
    if (card.photo) {
      const record = await getCardImage(card.id);
      if (record?.bytes) {
        url = makeUrl(record.bytes, record.mime || "image/jpeg");
        dialog.append(el("img", { class: "vault-cashier-photo", src: url, alt: `Фото карты ${card.title}` }));
      }
    }
    root.append(dialog);
    openViewers.add(dialog);
    dialog.addEventListener("close", () => { openViewers.delete(dialog); if (url) revokeUrl(url); dialog.remove(); });
    dialog.showModal();
  }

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





