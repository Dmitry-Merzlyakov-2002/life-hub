/* v4.2 MONOLITH: модуль «🔤 Переводчик EN ⇄ RU».
   Два слоя: мгновенный 100% офлайн (локальное ядро + словарь приложения) и
   онлайн-усиление через BYOK-слот ИИ для фраз и ненайденных слов.
   Чистое ядро (detectTextLanguage, swapDirection, normalizeQuery, buildTranslatePrompt,
   parseTranslateResult) не трогает DOM. Разметка — только createElement/textContent. */

import { createUiIcon } from "../ui_icons.js";

import { COLOR_SWATCHES } from "../dictionary.js";
import { registerBackupProvider } from "../backup_registry.js";
import {
  lookupRuEn, lookupRuEnLazy, groupRuEnSenses, splitRuWords, normalizeRuWord,
  extractTopRuPhonemesFromIpa, buildPronunciationBridgePayload
} from "../packs.js";

/* v5.1: чистый поиск RU → EN по офлайн-пакету public/data/dict_ru_en (для unit-тестов). */
export { lookupRuEn, groupRuEnSenses, splitRuWords };

export const TRANSLATOR_HISTORY_LS = "hub_translator_history_v1";
export const TRANSLATOR_PREFS_LS = "hub_translator_prefs_v1";
export const TRANSLATOR_BACKUP_ID = "translator";
export const TRANSLATOR_BACKUP_TYPE = "hub_translator_backup";
export const TRANSLATOR_MAX_HISTORY = 30;
export const TRANSLATOR_DEBOUNCE_MS = 180;
/* v4.4 (P1-4): быстрый профиль, отмена по таймауту и локальный кэш переводов. */
export const TRANSLATOR_CACHE_LS = "hub_translator_cache_v1";
export const TRANSLATOR_CACHE_MAX = 100;
export const TRANSLATOR_TIMEOUT_MS = 20000;

export function translationCacheKey(direction, text) {
  const source = `${String(direction || "en-ru")}|${String(text || "").trim().toLowerCase()}`;
  let hash = 2166136261;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return `tr_${hash.toString(36)}`;
}

const CYRILLIC_RE = /[\u0400-\u04FF]/g;
const LATIN_RE = /[A-Za-z]/g;

/* ---------- Чистое ядро ---------- */

/* Автоопределение языка: кириллица → ru, латиница → en, заметная смесь → mixed. */
export function detectTextLanguage(text) {
  const raw = String(text ?? "");
  const cyr = (raw.match(CYRILLIC_RE) || []).length;
  const lat = (raw.match(LATIN_RE) || []).length;
  if (!cyr && !lat) return "en";
  if (cyr && !lat) return "ru";
  if (lat && !cyr) return "en";
  const minor = Math.min(cyr, lat);
  const major = Math.max(cyr, lat);
  /* Одиночная латинская аббревиатура внутри русской фразы — всё ещё «ru». */
  if (minor / major < 0.25) return cyr > lat ? "ru" : "en";
  return "mixed";
}

export function swapDirection(direction) {
  return direction === "ru-en" ? "en-ru" : "ru-en";
}

export function directionForLanguage(lang) {
  return lang === "ru" ? "ru-en" : "en-ru";
}

export function directionLabel(direction) {
  return direction === "ru-en" ? "RU → EN" : "EN → RU";
}

export function normalizeQuery(text) {
  return String(text ?? "").replace(/\s+/g, " ").trim();
}

export function isPhrase(text) {
  const clean = normalizeQuery(text);
  if (!clean) return false;
  if (/[.!?,;:…]/.test(clean)) return true;
  return clean.split(" ").filter(Boolean).length > 3;
}

/* ---------- Офлайн-ядро: компактный двуязычный словник ----------
   Работает всегда, без сети и без скачанных словарей: первые ответы пользователю
   появляются мгновенно, а полноценные статьи подтягивает словарь приложения. */
export const BILINGUAL_CORE = Object.freeze({
  approve: { ipa: "/əˈpruːv/", zipf: 4.9, senses: ["одобрять", "утверждать", "санкционировать"] },
  mauve: { ipa: "/məʊv/", zipf: 2.6, senses: ["розовато-лиловый", "цвет мальвы"] },
  ship: { ipa: "/ʃɪp/", zipf: 5.1, senses: ["корабль", "судно", "отправлять"] },
  sheep: { ipa: "/ʃiːp/", zipf: 4.2, senses: ["овца", "баран"] },
  wine: { ipa: "/waɪn/", zipf: 4.6, senses: ["вино"] },
  vine: { ipa: "/vaɪn/", zipf: 3.4, senses: ["виноградная лоза", "лоза"] },
  think: { ipa: "/θɪŋk/", zipf: 5.9, senses: ["думать", "считать", "полагать"] },
  thank: { ipa: "/θæŋk/", zipf: 5.2, senses: ["благодарить"] },
  west: { ipa: "/west/", zipf: 5.0, senses: ["запад", "западный"] },
  vest: { ipa: "/vest/", zipf: 3.1, senses: ["жилет", "майка"] },
  river: { ipa: "/ˈrɪvə/", zipf: 4.8, senses: ["река"] },
  reader: { ipa: "/ˈriːdə/", zipf: 4.4, senses: ["читатель", "ридер"] },
  habit: { ipa: "/ˈhæbɪt/", zipf: 4.3, senses: ["привычка", "обыкновение"] },
  expense: { ipa: "/ɪkˈspens/", zipf: 4.0, senses: ["расход", "трата", "издержки"] },
  travel: { ipa: "/ˈtrævl/", zipf: 4.7, senses: ["путешествовать", "поездка"] },
  quiet: { ipa: "/ˈkwaɪət/", zipf: 4.5, senses: ["тихий", "спокойный", "тишина"] },
  light: { ipa: "/laɪt/", zipf: 5.6, senses: ["свет", "лёгкий", "зажигать"] },
  book: { ipa: "/bʊk/", zipf: 5.5, senses: ["книга", "бронировать"] },
  work: { ipa: "/wɜːk/", zipf: 5.8, senses: ["работа", "работать", "произведение"] },
  time: { ipa: "/taɪm/", zipf: 6.0, senses: ["время", "раз"] },
  house: { ipa: "/haʊs/", zipf: 5.3, senses: ["дом", "жилище"] },
  water: { ipa: "/ˈwɔːtə/", zipf: 5.4, senses: ["вода"] },
  friend: { ipa: "/frend/", zipf: 5.0, senses: ["друг", "приятель"] },
  learn: { ipa: "/lɜːn/", zipf: 4.9, senses: ["учиться", "узнавать"] },
  improve: { ipa: "/ɪmˈpruːv/", zipf: 4.2, senses: ["улучшать", "совершенствовать"] },
  careful: { ipa: "/ˈkeəfl/", zipf: 4.1, senses: ["осторожный", "внимательный"] },
  research: { ipa: "/rɪˈsɜːtʃ/", zipf: 4.6, senses: ["исследование", "изучать"] },
  challenge: { ipa: "/ˈtʃælɪndʒ/", zipf: 4.4, senses: ["вызов", "трудность", "оспаривать"] },
  measure: { ipa: "/ˈmeʒə/", zipf: 4.3, senses: ["измерять", "мера"] },
  wander: { ipa: "/ˈwɒndə/", zipf: 3.6, senses: ["бродить", "скитаться"] }
});

const REVERSE_CORE = (() => {
  const map = new Map();
  for (const [en, entry] of Object.entries(BILINGUAL_CORE)) {
    for (const ru of entry.senses) {
      const key = ru.toLowerCase();
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(en);
    }
  }
  return map;
})();

/* RU → EN: ленивый обратный индекс по офлайн-ядру. */
export function reverseLookupCore(word) {
  const key = normalizeQuery(word).toLowerCase();
  if (!key) return [];
  const direct = REVERSE_CORE.get(key);
  if (direct) return direct.slice();
  const loose = [];
  for (const [ru, list] of REVERSE_CORE) {
    if (ru.startsWith(key) && key.length >= 3) loose.push(...list);
  }
  return [...new Set(loose)];
}

export function coreEntry(word) {
  const key = normalizeQuery(word).toLowerCase();
  if (!key) return null;
  if (Object.prototype.hasOwnProperty.call(BILINGUAL_CORE, key)) return { ...BILINGUAL_CORE[key], lemma: key };
  const stem = key.replace(/(?:s|es|ed|ing|d)$/u, "");
  if (stem && stem !== key && Object.prototype.hasOwnProperty.call(BILINGUAL_CORE, stem)) {
    return { ...BILINGUAL_CORE[stem], lemma: stem };
  }
  return null;
}

export function colorSwatchFor(word) {
  const key = normalizeQuery(word).toLowerCase();
  if (!key) return null;
  return Object.prototype.hasOwnProperty.call(COLOR_SWATCHES, key) ? COLOR_SWATCHES[key] : null;
}

/* ---------- Промпт и разбор онлайн-перевода ---------- */
export function buildTranslatePrompt(text, direction = "en-ru") {
  const source = normalizeQuery(text).slice(0, 900);
  const literary = direction !== "ru-en";
  return {
    system: [
      literary
        ? "Ты опытный литературный переводчик, который много лет переводит англоязычную прозу и эссе на русский."
        : "Ты опытный двуязычный редактор-переводчик, который переводит русскую прозу и публицистику на естественный английский.",
      literary
        ? "Передавай смысл, тон, контекст, ритм, подтекст и иронию; пиши идиоматично, без буквальных калек и без канцелярита."
        : "Передавай смысл, тон, регистр и ритм; пиши идиоматично, без буквальных калек с русского.",
      "Не добавляй метавступлений, пояснений о процессе перевода или обращений к читателю.",
      "Отвечай строго JSON-объектом без markdown.",
      "Схема: {\"translation\": string, \"alternative\": string, \"nuance_ru\": string}.",
      "translation — лучший естественный перевод; alternative — другой уместный вариант с иным оттенком.",
      "nuance_ru — 1–2 предложения по-русски только о реальном оттенке, регистре, идиоме или выборе автора. Не выдумывай факты и этимологию."
    ].join(" "),
    user: "Текст: " + source
  };
}

function asString(value, max = 600) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

export function parseTranslateResult(raw) {
  let data = raw;
  if (typeof raw === "string") {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    try { data = JSON.parse(raw.slice(start, end + 1)); } catch { return null; }
  }
  if (!data || typeof data !== "object") return null;
  const translation = asString(data.translation);
  if (!translation) return null;
  return {
    translation,
    alternative: asString(data.alternative),
    nuance: asString(data.nuance_ru || data.nuance, 400)
  };
}

/* ---------- История ---------- */
export function pushHistory(list, item, max = TRANSLATOR_MAX_HISTORY) {
  const items = Array.isArray(list) ? list.filter(entry => entry && typeof entry === "object") : [];
  const query = normalizeQuery(item?.query);
  if (!query) return items.slice(0, max);
  const next = [{ query, direction: item.direction === "ru-en" ? "ru-en" : "en-ru", at: Number(item.at) || Date.now(), result: asString(item.result, 400) }];
  for (const entry of items) {
    if (normalizeQuery(entry.query).toLowerCase() === query.toLowerCase() && entry.direction === item.direction) continue;
    next.push(entry);
  }
  return next.slice(0, max);
}

/* v4.7: связка «Переводчик → Заметка». Всегда обычная заметка (тег #перевод), никогда не Секретная папка. */
export function buildTranslationNote(source, translation, direction = "en-ru") {
  const src = String(source ?? "").trim().slice(0, 1500);
  const dst = String(translation ?? "").trim().slice(0, 1500);
  if (!src || !dst) return null;
  return {
    title: `Перевод: ${src.slice(0, 60)}`,
    body: `${directionLabel(direction)}\n\n${src}\n\n→ ${dst}`,
    tags: ["перевод"],
    folder: "main"
  };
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

/* ---------- Бэкап ---------- */
export async function exportTranslatorBackup() {
  return {
    type: TRANSLATOR_BACKUP_TYPE,
    schema_version: "1.0",
    exported_at: new Date().toISOString(),
    prefs: readJson(TRANSLATOR_PREFS_LS, {}),
    history: readJson(TRANSLATOR_HISTORY_LS, [])
  };
}

export async function importTranslatorBackup(payload) {
  const data = payload && typeof payload === "object" ? payload : null;
  if (!data || data.type !== TRANSLATOR_BACKUP_TYPE) return { history: 0, skipped: true };
  const history = Array.isArray(data.history) ? data.history.slice(0, TRANSLATOR_MAX_HISTORY) : [];
  writeJson(TRANSLATOR_HISTORY_LS, history);
  if (data.prefs && typeof data.prefs === "object") writeJson(TRANSLATOR_PREFS_LS, data.prefs);
  return { history: history.length, skipped: false };
}

try { registerBackupProvider(TRANSLATOR_BACKUP_ID, exportTranslatorBackup, importTranslatorBackup); }
catch { /* реестр бэкапа недоступен — переводчик работает локально */ }

/* ---------- UI ---------- */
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

const PRON_BRIDGE_LS = "hub_pronunciation_preload_v1";
function dispatchPronunciationBridge(payload) {
  try { globalThis.localStorage?.setItem?.(PRON_BRIDGE_LS, JSON.stringify(payload)); } catch { /* приватный режим */ }
  const sheet = document.getElementById("bottom-sheet-word");
  if (sheet?.open) { try { sheet.close(); } catch { /* шторка уже закрыта */ } }
  try {
    window.dispatchEvent(new CustomEvent("hub:open-module", { detail: {
      id: "pronunciation", moduleId: "pronunciation",
      phonemeId: payload.phonemeId, word: payload.text, ipa: payload.ipa,
      openSheet: payload.openSheet, mode: payload.mode
    } }));
  } catch { /* навигация недоступна */ }
}
function pronunciationBridge(word, ipa) {
  const text = String(word || "").trim();
  const cleanIpa = String(ipa || "").trim();
  if (!text || !cleanIpa || !/[\p{Script=Latin}]/u.test(text)) return null;
  const matches = extractTopRuPhonemesFromIpa(cleanIpa);
  if (!matches.length) {
    const link = el("button", { type: "button", class: "pron-bridge-link", text: "Разобрать звуки →" });
    link.addEventListener("click", () => dispatchPronunciationBridge(buildPronunciationBridgePayload({ word: text, ipa: cleanIpa })));
    return link;
  }
  const row = el("div", { class: "pron-bridge-row" });
  row.append(el("span", { class: "pron-bridge-label", text: "Звуки" }));
  for (const phoneme of matches) {
    const chip = el("button", { type: "button", class: "pron-bridge-chip", text: phoneme.ipa });
    chip.setAttribute("aria-label", "Разобрать звук " + phoneme.ipa + " в слове " + text);
    chip.addEventListener("click", () => dispatchPronunciationBridge(buildPronunciationBridgePayload({
      word: text, ipa: cleanIpa, phonemeId: phoneme.id, openSheet: true
    })));
    row.append(chip);
  }
  return row;
}

let mounted = null;

export async function mount(container, ctx = {}) {
  /* v5.5 BUG-01: состояние прогрева инициализируется до первого вызова warmDictionary(). */
  let warmStarted = false;
  let warmPromise = null;
  void warmDictionary();
  unmount();
  const notify = typeof ctx.notify === "function" ? ctx.notify : () => {};
  const root = el("div", { class: "translator-root" });
  let direction = "en-ru";
  let history = readJson(TRANSLATOR_HISTORY_LS, []);
  if (!Array.isArray(history)) history = [];
  let lastQuery = "";
  /* v5.87 (P2-13): найденное без сети за последний поиск — уходит в историю по Enter или кнопке. */
  let lastHit = null;
  let onlineBusy = false;
  let debounceTimer = 0;
  let expanded = new Set();
  let manualDirection = false; /* v5.1: после ручного переключения EN ↔ RU автоопределение языка отключается до очистки поля */

  const header = () => {
    const bar = el("header", { class: "tr-top" });
    const back = el("button", { type: "button", class: "tr-btn tr-back ui-home-btn", "aria-label": "На главный экран MONOLITH", title: "На главный экран" });
  const backIcon = createUiIcon("home", 20);
  if (backIcon) back.append(backIcon);
    back.addEventListener("click", () => { if (typeof ctx.close === "function") ctx.close(); });
    const title = el("div", { class: "tr-title-block" });
    title.append(el("strong", { class: "tr-title", text: "Переводчик" }), el("small", { class: "tr-sub", text: "EN ⇄ RU · словарь и ИИ" }));
    const theme = el("button", { type: "button", class: "tr-btn tr-theme ui-icon-btn", "aria-label": "Сменить тему Переводчик", "data-testid": "tr-theme-cycle" });
    const themeIcon = createUiIcon(typeof ctx?.mode === "function" && ctx.mode() === "dark" ? "sun" : "moon", 20); if (themeIcon) theme.append(themeIcon);
    theme.addEventListener("click", () => { if (typeof ctx.cycleTheme === "function") ctx.cycleTheme(); });
    bar.append(back, title, theme);
    return bar;
  };

  /* v5.7 (LIVE-02): одна тактильная кнопка направления вместо двух «пилюль». */
  const dirPill = el("span", { class: "tr-dir", "data-testid": "tr-direction", text: directionLabel(direction) });
  const swapBtn = el("button", { type: "button", class: "tr-btn tr-swap", "aria-label": "Сменить направление перевода", "aria-live": "polite", "data-testid": "tr-swap" });
  swapBtn.append(dirPill, el("span", { class: "tr-swap-arrow", "aria-hidden": "true", text: "⇄" }));
  const clearBtn = el("button", { type: "button", class: "tr-btn tr-clear", text: "×", "aria-label": "Очистить поле", "data-testid": "tr-clear" });
  const input = el("textarea", {
    class: "tr-input", rows: "3", placeholder: "Введите слово или фразу…",
    "aria-label": "Текст для перевода", "data-testid": "tr-input", spellcheck: "false", autocapitalize: "off"
  });
  const status = el("p", { class: "tr-status", "data-testid": "tr-status", "aria-live": "polite", text: "Поиск по словарю начнётся сразу после ввода." });
  const results = el("div", { class: "tr-results", "data-testid": "tr-results" });
  const onlineBtn = el("button", { type: "button", class: "tr-online", "data-testid": "tr-online", text: "✦ Перевести фразу" });
  const historyHost = el("section", { class: "tr-history", "aria-label": "Последние переводы", "data-testid": "tr-history" });

  const setDirection = next => {
    direction = next === "ru-en" ? "ru-en" : "en-ru";
    dirPill.textContent = directionLabel(direction);
    swapBtn.setAttribute("aria-label", `Направление перевода: ${directionLabel(direction)}. Нажмите, чтобы сменить`);
    if (normalizeQuery(input.value)) runSearch(true);
    else status.textContent = direction === "ru-en" ? "Направление: русский → английский. Введите слово." : "Направление: английский → русский. Введите слово.";
  };

  swapBtn.addEventListener("click", () => {
    manualDirection = true;
    setDirection(swapDirection(direction));
  });
  const syncClear = () => { clearBtn.hidden = !input.value; };
  clearBtn.hidden = true;
  clearBtn.addEventListener("click", () => {
    input.value = "";
    syncClear();
    manualDirection = false;
    lastQuery = "";
    results.replaceChildren();
    status.textContent = "Поле очищено. Введите новое слово или фразу.";
    input.focus();
  });

  function speakWord(word) {
    const api = ctx.app?.dictionary;
    if (api && typeof api.speak === "function") {
      try { void api.speak(word, { rate: 0.9 }); return; } catch { /* озвучка недоступна */ }
    }
    notify("Озвучка недоступна в этом браузере.");
  }

  async function addToSrs(word, translation) {
    const srs = ctx.app?.srs;
    if (srs && typeof srs.openAddWithContext === "function") {
      try {
        /* v5.43 (AUDIT-W3): закрываем Переводчик и передаём полный контекст слова —
           раньше SRS падал на отсутствующем payload.chunk. */
        ctx.close?.();
        await srs.openAddWithContext({ wordText: word, cleanWord: word, translation });
        return;
      } catch { /* переход не удался — покажем подсказку */ }
    }
    notify("Словарь SRS открывается из Ридера: слово «" + word + "» можно добавить там.");
  }

  /* v5.7: «+ В слова» — прямое сохранение карточки: EN-лемма и контекст, RU-перевод. */
  async function addToWords(en, ru, context) {
    const lemma = String(en || "").trim().toLowerCase().replace(/^to\s+/, "");
    const dict = ctx.app?.dictionary;
    if (!lemma || !dict || typeof dict.saveCard !== "function") { notify("Словарь пока недоступен."); return; }
    try {
      const card = { lemma, word: lemma, translation: String(ru || "").trim(), context: String(context || "").trim().slice(0, 240), source: "translator" };
      /* v5.84: перевод идёт в общую очередь двух баз, а не сразу в активное изучение. */
      const enqueue = ctx.app?.srs?.enqueueUnknownWord;
      if (typeof enqueue === "function") {
        const routed = await enqueue.call(ctx.app.srs, {
          lemma, word: lemma, surface: lemma,
          ru: card.translation, context: card.context, source: "translator"
        });
        /* v5.86: отложенное слово не называется добавленным в повторения. */
        notify(routed?.status === "already_known" ? "«" + lemma + "» уже в базе «Знаю»"
          : routed?.status === "queued" || routed?.status === "rare" ? "Слово «" + lemma + "» в очереди по частотности."
          : "Слово «" + lemma + "» добавлено в словарь.");
        return;
      }
      await dict.saveCard(card);
      notify("Слово «" + lemma + "» добавлено в словарь.");
    } catch { notify("Не удалось сохранить слово."); }
  }
  function wordsButton(getPair) {
    const b = el("button", { type: "button", class: "tr-action", "data-testid": "tr-words", text: "+ В слова" });
    b.addEventListener("click", () => { const [en, ru, context] = getPair(); void addToWords(en, ru, context); });
    return b;
  }

  function saveToNote(source, translation) {
    const draft = buildTranslationNote(source, translation, direction);
    if (!draft) { notify("Нет перевода для заметки."); return; }
    const detail = { type: "note", payload: draft, promise: null };
    try { window.dispatchEvent(new CustomEvent("hub:link", { detail })); } catch { /* шина недоступна */ }
    const task = detail.promise || import("./notes.js").then(mod => mod.addNoteFromLink(draft, { cloud: ctx.hub?.cloud || null }));
    Promise.resolve(task).then(note => notify(note ? "Заметка создана во «Входящих»." : "Не удалось создать заметку.")).catch(() => notify("Не удалось создать заметку."));
  }

  function renderSenses(entry) {
    const senses = Array.isArray(entry.senses) ? entry.senses : [];
    const visible = expanded.has(entry.lemma) ? senses : senses.slice(0, 3);
    const list = el("ol", { class: "tr-senses" });
    visible.forEach((sense, index) => {
      list.append(el("li", { class: "tr-sense" }, el("span", { class: "tr-sense-num", text: String(index + 1) + "." }), el("span", { class: "tr-sense-text", text: sense })));
    });
    return list;
  }

  function renderEntry(entry, sourceWord) {
    const card = el("article", { class: "tr-entry", "data-testid": "tr-entry" });
    const head = el("div", { class: "tr-entry-head" });
    const word = el("div", { class: "tr-word-block" });
    word.append(el("strong", { class: "tr-word", text: sourceWord }), el("span", { class: "tr-ipa", text: entry.ipa || "" }));
    const bridge = pronunciationBridge(sourceWord, entry.ipa || "");
    if (bridge) word.append(bridge);
    head.append(word);
    if (Number.isFinite(entry.zipf)) {
      head.append(el("span", { class: "tr-zipf", text: "Zipf " + entry.zipf.toFixed(1) }));
    }
    card.append(head);

    const swatchHex = colorSwatchFor(sourceWord);
    if (swatchHex) {
      const row = el("div", { class: "tr-swatch-row" });
      const dot = el("span", { class: "tr-swatch", "data-testid": "tr-swatch", "aria-label": "Цвет: " + sourceWord });
      dot.style.background = swatchHex;
      row.append(dot, el("span", { class: "tr-swatch-hex", text: swatchHex.toUpperCase() }));
      card.append(row);
    }

    card.append(renderSenses(entry));

    const actions = el("div", { class: "tr-actions" });
    const say = el("button", { type: "button", class: "tr-action", "data-testid": "tr-say", text: "🔊 Озвучить" });
    say.addEventListener("click", () => speakWord(sourceWord));
    const srsBtn = el("button", { type: "button", class: "tr-action", "data-testid": "tr-srs", text: "★ В словарь (SRS)" });
    const firstSense = Array.isArray(entry.senses) && entry.senses.length ? entry.senses[0] : "";
    srsBtn.addEventListener("click", () => addToSrs(sourceWord, firstSense));
    const noteBtn = el("button", { type: "button", class: "tr-action", "data-testid": "tr-note", text: "📝 В Заметку" });
    noteBtn.addEventListener("click", () => saveToNote(sourceWord, (Array.isArray(entry.senses) ? entry.senses : []).slice(0, 3).join("; ")));
    actions.append(say, srsBtn, wordsButton(() => [sourceWord, firstSense, sourceWord]), noteBtn);
    const senses = Array.isArray(entry.senses) ? entry.senses : [];
    if (senses.length > 3 && !expanded.has(entry.lemma)) {
      const more = el("button", { type: "button", class: "tr-action", "data-testid": "tr-more", text: "Показать ещё (" + (senses.length - 3) + ")" });
      more.addEventListener("click", () => { expanded.add(entry.lemma); runSearch(true); });
      actions.append(more);
    }
    card.append(actions);
    return card;
  }

  function renderReverse(words, sourceWord) {
    const card = el("article", { class: "tr-entry", "data-testid": "tr-entry" });
    card.append(el("p", { class: "tr-entry-label", text: "Английские эквиваленты" }));
    const list = el("ul", { class: "tr-reverse" });
    for (const word of words) {
      const entry = BILINGUAL_CORE[word];
      const item = el("li", { class: "tr-reverse-item" });
      const say = el("button", { type: "button", class: "tr-action", "data-testid": "tr-say", text: "🔊" });
      say.setAttribute("aria-label", "Озвучить " + word);
      say.addEventListener("click", () => speakWord(word));
      item.append(el("strong", { class: "tr-word", text: word }), el("span", { class: "tr-ipa", text: entry?.ipa || "" }), say);
      list.append(item);
    }
    card.append(list);
    const actions = el("div", { class: "tr-actions" });
    const srsBtn = el("button", { type: "button", class: "tr-action", "data-testid": "tr-srs", text: "★ В словарь (SRS)" });
    srsBtn.addEventListener("click", () => addToSrs(words[0] || sourceWord, sourceWord));
    actions.append(srsBtn, wordsButton(() => [words[0] || sourceWord, sourceWord, sourceWord]));
    card.append(actions);
    return card;
  }

  function renderMiss(query) {
    const card = el("div", { class: "tr-miss", "data-testid": "tr-miss" });
    card.append(
      el("p", { class: "tr-miss-title", text: "В офлайн-ядре нет «" + query + "»" }),
      el("p", { class: "tr-miss-hint", text: "Без сети поиск идёт только по уже сохранённым частям словаря. Чтобы скачать его целиком, откройте «Настройки → Офлайн-пакеты». Фразу можно перевести через ИИ, если есть сеть и ключ." })
    );
    return card;
  }

  /* v4.3: полный офлайн-словарь (data/dict) подгружается при открытии модуля,
     поэтому hello / approve / mauve находятся сразу — без захода на Полку книг. */
  function dictionaryApi() {
    const api = ctx.app?.dictionary;
    return api && typeof api.lookupWord === "function" ? api : null;
  }
  function warmDictionary() {
    if (warmStarted) return warmPromise;
    warmStarted = true;
    const api = dictionaryApi();
    warmPromise = api ? Promise.resolve(api.lookupWord("hello", { includeRu: true, includeExt: false })).catch(() => null) : Promise.resolve(null);
    return warmPromise;
  }
  function entryFromLookup(result, sourceWord) {
    if (!result || typeof result !== "object") return null;
    const senses = [];
    if (result.bestTranslation) senses.push(String(result.bestTranslation));
    if (result.enDef && !senses.includes(result.enDef)) senses.push(String(result.enDef));
    if (!senses.length) return null;
    return { lemma: result.lemma || sourceWord, ipa: result.ipa || "", senses };
  }

  /* v5.1: офлайн RU → EN по пакету dict_ru_en: точный ключ → ё/е → словоформа (forms.json) → нужный шард. */
  function renderRuEnEntry(found, query) {
    const card = el("article", { class: "tr-entry tr-entry-ruen", "data-testid": "tr-entry" });
    const head = el("div", { class: "tr-entry-head" });
    const wordBlock = el("div", { class: "tr-word-block" });
    wordBlock.append(el("strong", { class: "tr-word", text: found.lemma }));
    if (found.via === "form" || (found.via === "yo" && found.lemma !== query)) wordBlock.append(el("span", { class: "tr-ipa", text: "форма: " + query }));
    head.append(wordBlock);
    if (Number.isFinite(found.zipf)) head.append(el("span", { class: "tr-zipf", text: "Zipf " + found.zipf.toFixed(1) }));
    card.append(head);
    const groupsHost = el("div", { class: "tr-ruen-groups" });
    for (const group of groupRuEnSenses(found.senses)) {
      const row = el("div", { class: "tr-ruen-group" });
      row.append(el("span", { class: "tr-pos", text: group.label }));
      const list = el("div", { class: "tr-ruen-items" });
      for (const item of group.items) {
        const chip = el("button", { type: "button", class: "tr-ruen-chip", "aria-label": "Озвучить " + item, title: "Озвучить", text: item });
        chip.lang = "en";
        chip.addEventListener("click", () => speakWord(item.replace(/^to\s+/i, "")));
        list.append(chip);
      }
      row.append(list);
      groupsHost.append(row);
    }
    card.append(groupsHost);
    const first = groupRuEnSenses(found.senses)[0]?.items[0] || "";
    const actions = el("div", { class: "tr-actions" });
    const srsBtn = el("button", { type: "button", class: "tr-action", "data-testid": "tr-srs", text: "★ В словарь (SRS)" });
    srsBtn.addEventListener("click", () => { if (first) addToSrs(first.replace(/^to\s+/i, ""), found.lemma); });
    const noteBtn = el("button", { type: "button", class: "tr-action", "data-testid": "tr-note", text: "📝 В Заметку" });
    noteBtn.addEventListener("click", () => saveToNote(found.lemma, groupRuEnSenses(found.senses).flatMap(g => g.items).slice(0, 4).join("; ")));
    actions.append(srsBtn, wordsButton(() => [first, found.lemma, found.lemma]), noteBtn);
    card.append(actions);
    return card;
  }

  function markHit(query, result) {
    const text = String(result || "").trim();
    if (text) lastHit = { query, direction, result: text };
  }

  function recordOffline(query) {
    if (!lastHit || lastHit.query !== query) return false;
    history = pushHistory(history, lastHit);
    writeJson(TRANSLATOR_HISTORY_LS, history);
    paintHistory();
    return true;
  }

  async function runRuEn(query, phrase) {
    const words = splitRuWords(query, 8);
    status.textContent = "Ищу в офлайн-словаре RU → EN…";
    try {
      if (!phrase && words.length <= 1) {
        const found = await lookupRuEnLazy(query);
        if (lastQuery !== query) return;
        if (found) {
          results.replaceChildren(renderRuEnEntry(found, normalizeRuWord(query)));
          status.textContent = "Найдено в офлайн-словаре RU → EN · без сети";
          markHit(query, groupRuEnSenses(found.senses).flatMap(group => group.items).slice(0, 4).join("; "));
          return;
        }
        const legacy = reverseLookupCore(query);
        if (legacy.length) {
          results.replaceChildren(renderReverse(legacy, query));
          status.textContent = "Обратный индекс RU → EN · без сети";
          markHit(query, legacy.slice(0, 4).join("; "));
          return;
        }
      } else if (words.length) {
        const rows = await Promise.all(words.map(async w => ({ w, found: await lookupRuEnLazy(w).catch(() => null) })));
        if (lastQuery !== query) return;
        const card = el("article", { class: "tr-entry tr-entry-ruen", "data-testid": "tr-entry" });
        card.append(el("p", { class: "tr-entry-label", text: "Пословный разбор · офлайн" }));
        const list = el("ul", { class: "tr-ruen-words" });
        let hits = 0;
        const glosses = [];
        for (const { w, found } of rows) {
          const li = el("li", { class: "tr-ruen-word" });
          li.append(el("strong", { class: "tr-word", text: w }));
          if (found) {
            hits++;
            const text = groupRuEnSenses(found.senses).slice(0, 2).map(g => g.label + " " + g.items.slice(0, 3).join(", ")).join(" · ");
            li.append(el("span", { class: "tr-ruen-gloss", text }));
            glosses.push(`${w}: ${groupRuEnSenses(found.senses)[0]?.items[0] || ""}`);
          } else li.append(el("span", { class: "tr-muted", text: "нет в офлайн-словаре" }));
          list.append(li);
        }
        card.append(list, el("p", { class: "tr-muted", text: "Целиком фразу переводит кнопка «✦ Перевести фразу» (нужны сеть и ключ ИИ)." }));
        if (hits) {
          results.replaceChildren(card);
          status.textContent = "Пословный офлайн-разбор · найдено слов: " + hits + " из " + rows.length;
          markHit(query, glosses.join("; "));
          return;
        }
      }
    } catch { /* пакет недоступен — спокойно показываем стандартный фолбэк */ }
    if (lastQuery !== query) return;
    const fallback = !phrase ? reverseLookupCore(words[0] || query) : [];
    if (fallback.length) { results.replaceChildren(renderReverse(fallback, query)); status.textContent = "Обратный индекс RU → EN · без сети"; markHit(query, fallback.slice(0, 4).join("; ")); return; }
    results.replaceChildren(renderMiss(query));
    status.textContent = phrase ? "Фраза целиком переводится онлайн-слоем." : "Слово не найдено в офлайн-словаре.";
  }

  async function runSearch(immediate) {
    const query = normalizeQuery(input.value);
    if (!query) {
      results.replaceChildren();
      status.textContent = "Введите слово или фразу — поиск по словарю идёт мгновенно.";
      return;
    }
    lastQuery = query;
    lastHit = null;
    /* Направление подстраивается под ввод, пока пользователь не переключил его вручную. */
    const lang = detectTextLanguage(query);
    if (!manualDirection) {
      if (lang === "ru" || lang === "mixed") {
        if (direction !== "ru-en") { direction = "ru-en"; dirPill.textContent = directionLabel(direction); }
      } else if (direction !== "en-ru") { direction = "en-ru"; dirPill.textContent = directionLabel(direction); }
    }

    const phrase = isPhrase(query);
    const word = query.split(" ")[0];
    if (direction === "en-ru") {
      /* v5.43 (AUDIT-W3): фразу целиком не режем по первому слову — её ведёт онлайн-слой. */
      const entry = !phrase && !query.includes(" ") ? coreEntry(query) : null;
      if (entry) {
        results.replaceChildren(renderEntry(entry, entry.lemma));
        status.textContent = "Найдено в словаре · без сети";
        markHit(query, (entry.senses || []).slice(0, 3).join("; "));
      } else if (phrase) {
        results.replaceChildren(renderMiss(query));
        status.textContent = "Фраза целиком переводится онлайн-слоем.";
      } else {
        const api = dictionaryApi();
        if (api) {
          status.textContent = "Загружаю словарь…";
          results.replaceChildren();
          try {
            const found = entryFromLookup(await api.lookupWord(query, { includeRu: true, includeExt: true }), word);
            if (found && lastQuery === query) {
              results.replaceChildren(renderEntry(found, found.lemma));
              status.textContent = "Найдено в полном офлайн-словаре · без сети";
              markHit(query, found.senses.slice(0, 3).join("; "));
            } else if (lastQuery === query) {
              results.replaceChildren(renderMiss(query));
              status.textContent = "Слово не найдено в словаре.";
            }
          } catch {
            if (lastQuery === query) {
              results.replaceChildren(renderMiss(query));
              status.textContent = "Слово не найдено в словаре.";
            }
          }
        } else {
          results.replaceChildren(renderMiss(query));
          status.textContent = "Слово не найдено в словаре.";
        }
      }
    } else {
      await runRuEn(query, phrase);
    }
    if (immediate) clearTimeout(debounceTimer);
  }

  input.addEventListener("input", () => {
    syncClear();
    if (!input.value.trim()) manualDirection = false;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => runSearch(false), TRANSLATOR_DEBOUNCE_MS);
  });
  input.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      clearTimeout(debounceTimer);
      const query = normalizeQuery(input.value);
      void runSearch(true).then(() => recordOffline(query));
    }
  });

  onlineBtn.addEventListener("click", () => {
    const query = normalizeQuery(input.value);
    if (!query) { notify("Сначала введите слово или фразу."); return; }
    if (onlineBusy) return;
    if (detectTextLanguage(query) === "ru") setDirection("ru-en");
    void (async () => {
      /* Без сети кнопка честно отвечает словарём; готовый ИИ-ответ из кэша важнее. */
      if (globalThis.navigator?.onLine === false && !readCache()[translationCacheKey(direction, query)]) {
        clearTimeout(debounceTimer);
        await runSearch(true);
        if (recordOffline(query)) return;
      }
      await runOnline(query);
    })();
  });

  function readCache() {
    const raw = readJson(TRANSLATOR_CACHE_LS, {});
    return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  }

  function writeCache(key, parsed) {
    const cache = readCache();
    cache[key] = { result: parsed, at: Date.now() };
    const keys = Object.keys(cache).sort((a, b) => Number(cache[b]?.at || 0) - Number(cache[a]?.at || 0));
    for (const extra of keys.slice(TRANSLATOR_CACHE_MAX)) delete cache[extra];
    writeJson(TRANSLATOR_CACHE_LS, cache);
  }

  async function runOnline(query) {
    onlineBusy = true;
    onlineBtn.disabled = true;
    onlineBtn.textContent = "Переводим…";
    const cacheKey = translationCacheKey(direction, query);
    const cached = readCache()[cacheKey];
    if (cached?.result) {
      renderOnlineResult(query, cached.result);
      status.textContent = status.textContent + " · из локального кэша";
      onlineBusy = false;
      onlineBtn.disabled = false;
      onlineBtn.textContent = "✦ Перевести фразу";
      return;
    }
    const controller = new AbortController();
    let timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, TRANSLATOR_TIMEOUT_MS);
    try {
      const ai = ctx.app?.aiTutor;
      if (!ai || typeof ai.callJson !== "function") throw new Error("ИИ-слой ещё не загружен.");
      const prompt = buildTranslatePrompt(query, direction);
      const { data } = await ai.callJson({ system: prompt.system, user: prompt.user, maxTokens: 700, temperature: 0.2, profile: "fast", signal: controller.signal, timeoutMs: TRANSLATOR_TIMEOUT_MS });
      const parsed = parseTranslateResult(data);
      if (!parsed) throw new Error("Ответ ИИ не удалось разобрать.");
      writeCache(cacheKey, parsed);
      renderOnlineResult(query, parsed);
      history = pushHistory(history, { query, direction, result: parsed.translation });
      writeJson(TRANSLATOR_HISTORY_LS, history);
      paintHistory();
    } catch (error) {
      const reason = timedOut || error?.name === "AbortError" ? "ИИ не ответил за 20 секунд" : (error?.message || "нет сети или ключа");
      notify("Онлайн-перевод не удался: " + reason);
      /* Словарный ответ на экране — тоже завершённый перевод. */
      recordOffline(query);
    } finally {
      clearTimeout(timeout);
      onlineBusy = false;
      onlineBtn.disabled = false;
      onlineBtn.textContent = "✦ Перевести фразу";
    }
  }

  function renderOnlineResult(query, parsed) {
    const card = el("article", { class: "tr-online-card", "data-testid": "tr-online-result" });
    card.append(
      el("p", { class: "tr-online-kicker", text: "ИИ-перевод · " + directionLabel(direction) }),
      el("p", { class: "tr-online-main", text: parsed.translation })
    );
    if (parsed.alternative) card.append(el("p", { class: "tr-online-alt", text: "Вариант: " + parsed.alternative }));
    if (parsed.nuance) card.append(el("p", { class: "tr-online-nuance", text: parsed.nuance }));
    const noteBtn = el("button", { type: "button", class: "tr-action", "data-testid": "tr-note-online", text: "📝 В Заметку" });
    noteBtn.addEventListener("click", () => saveToNote(query, parsed.translation));
    card.append(el("div", { class: "tr-actions" }, noteBtn));
    results.replaceChildren(card);
    status.textContent = "Переведено онлайн · «" + query.slice(0, 40) + "»";
  }

  function paintHistory() {
    historyHost.replaceChildren();
    const items = Array.isArray(history) ? history.slice(0, TRANSLATOR_MAX_HISTORY) : [];
    historyHost.append(el("h2", { class: "tr-history-title", text: "Последние переводы" }));
    if (!items.length) {
      historyHost.append(el("p", { class: "tr-muted", text: "Здесь появятся ваши переводы — только на этом устройстве." }));
      return;
    }
    const list = el("ul", { class: "tr-history-list" });
    for (const item of items.slice(0, 12)) {
      const li = el("li", { class: "tr-history-item" });
      const btn = el("button", { type: "button", class: "tr-history-btn" });
      btn.append(
        el("span", { class: "tr-history-query", text: item.query }),
        el("span", { class: "tr-history-result", text: item.result || "" }),
        el("span", { class: "tr-history-dir", text: directionLabel(item.direction) })
      );
      btn.addEventListener("click", () => {
        input.value = item.query;
        manualDirection = true;
        setDirection(item.direction);
        runSearch(true);
      });
      li.append(btn);
      list.append(li);
    }
    historyHost.append(list);
  }

  const panel = el("div", { class: "tr-panel" });
  const dirRow = el("div", { class: "tr-dir-row" });
  dirRow.append(swapBtn, clearBtn);
  panel.append(dirRow, input, status, results, onlineBtn);

  root.append(header(), panel, historyHost);
  container.replaceChildren(root);
  paintHistory();
  mounted = { root };
  return () => unmount();
}

export function unmount() {
  if (!mounted) return;
  mounted.root.remove();
  mounted = null;
}
