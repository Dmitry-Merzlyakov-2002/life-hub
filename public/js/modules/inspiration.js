/* v4.3 MONOLITH: модуль «🖼️ Вдохновение» — доска личных карточек.
   Три настроения: Rammstein (сила и сталь), Rusty Lake (странность и память),
   Zone (тишина и выживание). Всё хранится только на устройстве.
   Чистое ядро (INSPIRATION_TAGS, normalizeInspirationCard, filterInspirationCards,
   pickRandomCard, groupInspirationCards) не трогает DOM. */

import { registerBackupProvider } from "../backup_registry.js";
import { createUiIcon } from "../ui_icons.js";
import { PACK_FILES, QUOTE_MOODS, loadPackJson, normalizeQuotes, filterQuotesByMood, quoteCaption, isUsableQuote } from "../packs.js";

/* v5.1: 300 проверенных цитат (public/data/quotes_verified.json) — фильтр по настроению и перенос в «★ Мои». */
export { QUOTE_MOODS, filterQuotesByMood };
const MOOD_TO_TAG = Object.freeze({ stoic: "rammstein", science: "zone", classic: "rusty-lake", atmospheric: "rusty-lake" });
export function verifiedQuoteToCard(quote) {
  if (!isUsableQuote(quote)) return null;
  return normalizeInspirationCard({
    id: "vq:" + String(quote.id || quote.text.slice(0, 24)),
    tag: MOOD_TO_TAG[quote.mood] || "rusty-lake",
    text: quote.text,
    source: quoteCaption(quote),
    favorite: true
  });
}

export const INSPIRATION_BOARD_LS = "hub_inspiration_board_v1";
/* v4.4 (P0-2.4): старое хранилище цитат из Хаба. Данные не теряются — они
   автоматически переносятся в доску карточек при первом чтении. */
export const INSPIRATION_QUOTES_LS = "hub_inspiration_v1";
export const INSPIRATION_BACKUP_ID = "inspiration";
export const INSPIRATION_MAX = 300;

export const INSPIRATION_TAGS = Object.freeze([
  { id: "rammstein", title: "Rammstein", hint: "Сталь, ритм, прямота" },
  { id: "rusty-lake", title: "Rusty Lake", hint: "Странность, память, сон" },
  { id: "zone", title: "Zone", hint: "Тишина, дорога, выживание" }
]);

export const INSPIRATION_TAG_IDS = Object.freeze(INSPIRATION_TAGS.map(tag => tag.id));

export const INSPIRATION_SEEDS = Object.freeze([
  /* v5.42 (AUDIT-W2): id фиксированы — «Примеры» больше не плодят дубли. */
  { id: "seed:rammstein:1", tag: "rammstein", text: "Дисциплина — это не наказание. Это способ не врать себе.", source: "Личное правило" },
  { id: "seed:rammstein:2", tag: "rammstein", text: "Громкость не заменяет точность. Работай тихо и точно.", source: "Личное правило" },
  { id: "seed:rusty-lake:3", tag: "rusty-lake", text: "Память хранит не события, а запахи и углы комнат.", source: "Наблюдение" },
  { id: "seed:rusty-lake:4", tag: "rusty-lake", text: "Странность — это деталь, которую ещё не назвали.", source: "Наблюдение" },
  { id: "seed:zone:5", tag: "zone", text: "Хороший день в Зоне — когда вернулся и ничего не принёс зря.", source: "Настроение" },
  { id: "seed:zone:6", tag: "zone", text: "Тишина здесь не пустая. Она просто не для тебя.", source: "Настроение" }
]);

export function inspirationTagTitle(id) {
  return (INSPIRATION_TAGS.find(tag => tag.id === id) || INSPIRATION_TAGS[0]).title;
}

export function normalizeInspirationCard(raw) {
  if (!raw || typeof raw !== "object") return null;
  const text = String(raw.text || "").replace(/\s+/g, " ").trim().slice(0, 600);
  if (!text) return null;
  const tag = INSPIRATION_TAG_IDS.includes(raw.tag) ? raw.tag : "rammstein";
  return {
    id: String(raw.id || `insp_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`),
    tag,
    text,
    source: String(raw.source || "").replace(/\s+/g, " ").trim().slice(0, 120),
    favorite: Boolean(raw.favorite),
    createdAt: Number(raw.createdAt || 0) || Date.now()
  };
}

export function filterInspirationCards(cards, { tag = "", query = "", favoriteOnly = false } = {}) {
  const needle = String(query || "").trim().toLowerCase();
  const wanted = String(tag || "").trim();
  return (Array.isArray(cards) ? cards : []).filter(card => {
    if (!card) return false;
    if (wanted && card.tag !== wanted) return false;
    if (favoriteOnly && !card.favorite) return false;
    if (!needle) return true;
    return `${card.text} ${card.source}`.toLowerCase().includes(needle);
  });
}

export function groupInspirationCards(cards) {
  const list = Array.isArray(cards) ? cards : [];
  return INSPIRATION_TAGS
    .map(tag => ({ id: tag.id, title: tag.title, cards: list.filter(card => card.tag === tag.id) }))
    .filter(group => group.cards.length);
}

/* Детерминированный выбор по зерну — удобно тестировать и не «дрожит» при перерисовке. */
export function pickRandomCard(cards, seed = Date.now()) {
  const list = Array.isArray(cards) ? cards.filter(Boolean) : [];
  if (!list.length) return null;
  const index = Math.abs(Math.floor(Number(seed) || 0)) % list.length;
  return list[index];
}

/* Цитата из Хаба → карточка доски. Один формат хранения вместо двух. */
export function quoteToInspirationCard(raw) {
  if (!raw || typeof raw !== "object") return null;
  const text = String(raw.text || "").replace(/\s+/g, " ").trim();
  if (!text) return null;
  const author = String(raw.author || "").replace(/\s+/g, " ").trim().slice(0, 120);
  const created = Date.parse(String(raw.date || ""));
  return normalizeInspirationCard({
    id: String(raw.id || `quote:${author}:${text.slice(0, 40)}`),
    tag: "rusty-lake",
    text,
    source: author ? "Цитата · " + author : "Цитата дня",
    createdAt: Number.isFinite(created) ? created : Date.now()
  });
}

/* v5.42 (AUDIT-W2): «Сундук Хаба» приносит цитаты без id — сравниваем по
   нормализованному тексту и автору, иначе одна и та же строка живёт дважды. */
export function inspirationQuoteKey(text, author) {
  const clean = value => String(value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  return `${clean(text)}|${clean(author)}`;
}

export function mergeInspirationStorage(board, quotes) {
  const cards = (Array.isArray(board) ? board : []).map(normalizeInspirationCard).filter(Boolean);
  const seen = new Set(cards.map(card => card.id));
  const seenQuotes = new Set(cards.map(card => inspirationQuoteKey(card.text, card.source)));
  for (const raw of Array.isArray(quotes) ? quotes : []) {
    const card = quoteToInspirationCard(raw);
    if (!card) continue;
    const quoteKey = inspirationQuoteKey(raw?.text ?? card.text, raw?.author ?? "");
    if (seen.has(card.id) || seenQuotes.has(quoteKey)) continue;
    seen.add(card.id);
    seenQuotes.add(quoteKey);
    cards.push(card);
  }
  return cards.slice(0, INSPIRATION_MAX);
}

/* v4.7: связка «Книга → Вдохновение». Цитата попадает в «★ Мои» (favorite) с источником «Название — автор · глава». */
export function buildBookInspirationCard({ text = "", bookTitle = "", author = "", chapter = "" } = {}) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim().slice(0, 600);
  if (!clean) return null;
  const title = String(bookTitle || "").replace(/\s+/g, " ").trim();
  const by = String(author || "").replace(/\s+/g, " ").trim();
  const part = String(chapter || "").replace(/\s+/g, " ").trim();
  const source = [[title && `«${title}»`, by].filter(Boolean).join(" — "), part].filter(Boolean).join(" · ").slice(0, 120) || "Книга";
  let hash = 2166136261;
  for (const ch of `${title}|${clean}`) { hash ^= ch.codePointAt(0); hash = Math.imul(hash, 16777619) >>> 0; }
  return normalizeInspirationCard({ id: `book:${hash.toString(36)}`, tag: "rusty-lake", text: clean, source, favorite: true });
}

export function addInspirationFromBook(payload) {
  const card = buildBookInspirationCard(payload);
  if (!card) return null;
  const cards = readCards();
  if (cards.some(item => item.id === card.id)) return { ...card, duplicate: true };
  return writeCards([card, ...cards]) ? card : null;
}

export function seedInspirationCards() {
  return INSPIRATION_SEEDS.map(card => normalizeInspirationCard(card)).filter(Boolean);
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

function readRaw(key) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

function readCards() {
  const board = readRaw(INSPIRATION_BOARD_LS);
  const quotes = readRaw(INSPIRATION_QUOTES_LS);
  const merged = mergeInspirationStorage(board, quotes);
  /* Автомиграция: цитаты перенесены в доску, старый ключ больше не нужен. */
  if (quotes.length && merged.length >= board.length && writeCards(merged)) {
    try { localStorage.removeItem(INSPIRATION_QUOTES_LS); } catch { /* приватный режим */ }
  }
  return merged;
}

function writeCards(cards) {
  try { localStorage.setItem(INSPIRATION_BOARD_LS, JSON.stringify(cards.slice(0, INSPIRATION_MAX))); return true; }
  catch { return false; }
}

let mounted = null;

export async function mount(container, ctx = {}) {
  unmount();
  const notify = message => { try { ctx.notify?.(message); } catch { /* уведомление не критично */ } };
  const state = { tag: "", query: "", favoriteOnly: false, spotlight: null, view: "board", mood: "all", shown: 24, quotes: null, quotesLoading: false };
  /* v5.42 (AUDIT-W2): уборка скроллера чипов между перерисовками и при выходе. */
  let chipScrollerCleanup = null;

  const root = el("div", { class: "insp-root", "data-testid": "inspiration-root" });
  const head = el("header", { class: "insp-top" });
  const back = el("button", { type: "button", class: "insp-btn insp-back ui-home-btn", "aria-label": "На главный экран MONOLITH", title: "На главный экран" });
  const backIcon = createUiIcon("home", 20);
  if (backIcon) back.append(backIcon);
  back.addEventListener("click", () => { try { ctx.close?.(); } catch { /* возврат не критичен */ } });
  head.append(back, el("h2", { class: "insp-title", text: "Вдохновение" }));
  const body = el("div", { class: "insp-body" });
  root.append(head, body);
  container.replaceChildren(root);
  mounted = {
    root,
    cleanup() {
      try { chipScrollerCleanup?.(); } catch { /* уборка не критична */ }
      chipScrollerCleanup = null;
    }
  };

  function save(next) {
    const ok = writeCards(next);
    if (!ok) notify("Не удалось сохранить карточку.");
    return ok;
  }

  /* v5.1: лента проверенных цитат с фильтром по настроению. */
  function ensureQuotes() {
    if (state.quotes || state.quotesLoading) return;
    state.quotesLoading = true;
    loadPackJson(PACK_FILES.quotes).then(raw => { state.quotes = normalizeQuotes(raw); }).catch(() => { state.quotes = []; })
      .finally(() => { state.quotesLoading = false; if (state.view === "quotes" && mounted?.root === root) paintQuotes(); });
  }
  function paintQuotes() {
    ensureQuotes();
    const row = el("div", { class: "insp-tags", role: "group", "aria-label": "Настроение цитат" });
    const backBoard = el("button", { type: "button", class: "insp-chip", text: "← Доска", "data-testid": "insp-board" });
    backBoard.addEventListener("click", () => { state.view = "board"; paint(); });
    row.append(backBoard);
    const moods = [["all", "Все"], ...QUOTE_MOODS];
    for (const [id, title] of moods) {
      const chip = el("button", { type: "button", class: "insp-chip", text: title, "aria-pressed": String(state.mood === id), "data-testid": "insp-mood-" + id });
      chip.addEventListener("click", () => { state.mood = id; state.shown = 24; paintQuotes(); });
      row.append(chip);
    }
    const list = el("div", { class: "insp-list", "data-testid": "insp-quotes" });
    if (!state.quotes) list.append(el("p", { class: "insp-empty-text", text: "Загружаю цитаты…" }));
    else if (!state.quotes.length) list.append(el("p", { class: "insp-empty-text", text: "Пакет цитат пока недоступен. Он появится после первой загрузки с сетью." }));
    else {
      const pool = filterQuotesByMood(state.quotes, state.mood);
      const have = new Set(readCards().map(card => card.id));
      list.append(el("p", { class: "insp-source", text: "Цитат: " + pool.length }));
      for (const quote of pool.slice(0, state.shown)) {
        const item = el("article", { class: "insp-card insp-card-" + (MOOD_TO_TAG[quote.mood] || "rusty-lake") });
        item.append(el("p", { class: "insp-text", text: quote.text }), el("p", { class: "insp-source", text: quoteCaption(quote) }));
        const actions = el("div", { class: "insp-actions" });
        const cardId = "vq:" + quote.id;
        const add = el("button", { type: "button", class: "insp-mini", text: have.has(cardId) ? "★ В «Мои»" : "☆ В «Мои»", "aria-pressed": String(have.has(cardId)) });
        add.addEventListener("click", () => {
          if (readCards().some(card => card.id === cardId)) { notify("Уже в «Мои»."); return; }
          const card = verifiedQuoteToCard(quote);
          if (card && save([card, ...readCards()])) { add.textContent = "★ В «Мои»"; add.setAttribute("aria-pressed", "true"); notify("Цитата добавлена в «Мои»."); }
        });
        actions.append(add);
        item.append(actions);
        list.append(item);
      }
      if (pool.length > state.shown) {
        const more = el("button", { type: "button", class: "insp-secondary", text: "Показать ещё" });
        more.addEventListener("click", () => { state.shown += 24; paintQuotes(); });
        list.append(more);
      }
    }
    body.replaceChildren(row, list);
  }

  function paint() {
    if (state.view === "quotes") { paintQuotes(); return; }
    const cards = readCards();
    const tagsRow = el("div", { class: "insp-tags", role: "group", "aria-label": "Настроения" });
    const allBtn = el("button", { type: "button", class: "insp-chip", text: "Все", "aria-pressed": String(!state.tag) });
    allBtn.addEventListener("click", () => { state.tag = ""; paint(); });
    tagsRow.append(allBtn);
    for (const tag of INSPIRATION_TAGS) {
      const chip = el("button", { type: "button", class: "insp-chip", text: tag.title, "aria-pressed": String(state.tag === tag.id), "data-testid": `insp-tag-${tag.id}` });
      chip.addEventListener("click", () => { state.tag = state.tag === tag.id ? "" : tag.id; paint(); });
      tagsRow.append(chip);
    }

    /* v4.8: настроения и «Мои» — контурные SVG вместо цветных эмодзи. */
    const mineChip = el("button", { type: "button", class: "insp-chip insp-chip-icon", "aria-pressed": String(state.favoriteOnly), "aria-label": "Только мои карточки", "data-testid": "insp-mine" });
    const starIcon = createUiIcon("star", 16);
    if (starIcon) mineChip.append(starIcon);
    mineChip.append(el("span", { text: "Мои" }));
    mineChip.addEventListener("click", () => { state.favoriteOnly = !state.favoriteOnly; paint(); });
    tagsRow.append(mineChip);
    const quotesChip = el("button", { type: "button", class: "insp-chip", text: "Цитаты", "data-testid": "insp-quotes-open" });
    quotesChip.addEventListener("click", () => { state.view = "quotes"; paint(); });
    tagsRow.append(quotesChip);
    chipScrollerCleanup?.();
    chipScrollerCleanup = attachChipScroller(tagsRow, ".insp-chip[aria-pressed=\"true\"]");

    const toolbar = el("div", { class: "insp-toolbar" });
    const search = el("input", { type: "search", class: "insp-search", placeholder: "Поиск по карточкам", "aria-label": "Поиск по карточкам", "data-testid": "insp-search", value: state.query });
    /* v5.42 (AUDIT-W2): перерисовываем только список — поле поиска не теряет фокус. */
    search.addEventListener("input", () => { state.query = search.value; drawBoardList(); });
    const addBtn = el("button", { type: "button", class: "insp-primary", text: "+ Карточка", "data-testid": "insp-add" });
    addBtn.addEventListener("click", () => openCardDialog());
    toolbar.append(search, addBtn);

    const filters = el("div", { class: "insp-filters" });
    const favBtn = el("button", { type: "button", class: "insp-mini", text: state.favoriteOnly ? "★ Только избранное" : "☆ Избранное", "aria-pressed": String(state.favoriteOnly), "data-testid": "insp-favorite" });
    favBtn.addEventListener("click", () => { state.favoriteOnly = !state.favoriteOnly; paint(); });
    const randomBtn = el("button", { type: "button", class: "insp-mini insp-mini-icon", "data-testid": "insp-random", "aria-label": "Случайная карточка" });
    const diceIcon = createUiIcon("dice", 16);
    if (diceIcon) randomBtn.append(diceIcon);
    randomBtn.append(el("span", { text: "Случайная" }));
    randomBtn.addEventListener("click", () => {
      const pool = filterInspirationCards(readCards(), { tag: state.tag, query: state.query, favoriteOnly: state.favoriteOnly });
      const picked = pickRandomCard(pool, Date.now());
      state.spotlight = picked;
      if (!picked) notify("Пока нечего показать — добавьте карточку.");
      paint();
    });
    filters.append(favBtn, randomBtn);

    const list = el("div", { class: "insp-list", "data-testid": "insp-list" });
    const drawBoardList = () => {
      const live = readCards();
      const visible = filterInspirationCards(live, { tag: state.tag, query: state.query, favoriteOnly: state.favoriteOnly });
      const groups = groupInspirationCards(visible);
      list.replaceChildren();
      if (!groups.length) {
        const empty = el("div", { class: "insp-empty" });
        empty.append(el("p", { class: "insp-empty-text", text: live.length ? "Ничего не найдено." : "Доска пуста. Добавьте первую карточку — или возьмите примеры." }));
        if (!live.length) {
          const seedBtn = el("button", { type: "button", class: "insp-secondary", text: "Добавить примеры", "data-testid": "insp-seed" });
          seedBtn.addEventListener("click", () => {
            const existingIds = new Set(readCards().map(card => card.id));
            const fresh = seedInspirationCards().filter(card => !existingIds.has(card.id));
            if (!fresh.length) { notify("Примеры уже добавлены."); return; }
            if (save([...fresh, ...readCards()])) { paint(); notify("Примеры добавлены."); }
          });
          empty.append(seedBtn);
        }
        list.append(empty);
      }
      for (const group of groups) {
        const section = el("section", { class: "insp-group" });
        section.append(el("h3", { class: "insp-group-title", text: group.title }));
        for (const card of group.cards.slice().sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.createdAt - a.createdAt)) {
          const item = el("article", { class: `insp-card insp-card-${card.tag}` });
          item.append(el("p", { class: "insp-text", text: card.text }));
          if (card.source) item.append(el("p", { class: "insp-source", text: card.source }));
          const actions = el("div", { class: "insp-actions" });
          const fav = el("button", { type: "button", class: "insp-mini", text: card.favorite ? "★" : "☆", "aria-label": card.favorite ? "Убрать из избранного" : "В избранное" });
          fav.addEventListener("click", () => {
            const next = readCards().map(entry => entry.id === card.id ? { ...entry, favorite: !entry.favorite } : entry);
            if (save(next)) paint();
          });
          const edit = el("button", { type: "button", class: "insp-mini", text: "Изменить" });
          edit.addEventListener("click", () => openCardDialog(card));
          const remove = el("button", { type: "button", class: "insp-mini", text: "Удалить" });
          remove.addEventListener("click", () => {
            if (save(readCards().filter(entry => entry.id !== card.id))) { paint(); notify("Карточка удалена."); }
          });
          actions.append(fav, edit, remove);
          item.append(actions);
          section.append(item);
        }
        list.append(section);
      }
    };
    drawBoardList();

    body.replaceChildren(tagsRow, toolbar, filters);
    if (state.spotlight) {
      const spot = el("aside", { class: "insp-spotlight", "aria-live": "polite" });
      spot.append(el("p", { class: "insp-spotlight-label", text: "Сейчас" }), el("p", { class: "insp-text", text: state.spotlight.text }));
      if (state.spotlight.source) spot.append(el("p", { class: "insp-source", text: state.spotlight.source }));
      const close = el("button", { type: "button", class: "insp-mini", text: "Скрыть" });
      close.addEventListener("click", () => { state.spotlight = null; paint(); });
      spot.append(close);
      body.append(spot);
    }
    body.append(list);
  }

  function openCardDialog(existing) {
    const dialog = el("dialog", { class: "insp-dialog", "aria-label": "Карточка вдохновения" });
    const headRow = el("div", { class: "sheet-heading" });
    const close = el("button", { type: "button", text: "Закрыть" });
    close.addEventListener("click", () => dialog.close());
    headRow.append(el("h2", { text: existing ? "Изменить карточку" : "Новая карточка" }), close);
    const tag = el("select", { "aria-label": "Настроение", "data-testid": "insp-card-tag" });
    for (const item of INSPIRATION_TAGS) {
      const option = el("option", { value: item.id, text: `${item.title} — ${item.hint}` });
      if ((existing?.tag || "rammstein") === item.id) option.selected = true;
      tag.append(option);
    }
    const text = el("textarea", { rows: 5, placeholder: "Мысль, цитата, правило", "aria-label": "Текст", "data-testid": "insp-card-text" });
    text.value = existing?.text || "";
    const source = el("input", { type: "text", placeholder: "Источник (необязательно)", "aria-label": "Источник", "data-testid": "insp-card-source", value: existing?.source || "" });
    const error = el("p", { class: "insp-error", hidden: true });
    const saveBtn = el("button", { type: "button", class: "insp-primary", text: "Сохранить", "data-testid": "insp-card-save" });
    saveBtn.addEventListener("click", () => {
      const draft = normalizeInspirationCard({ ...existing, tag: tag.value, text: text.value, source: source.value });
      if (!draft) { error.textContent = "Нужен текст карточки."; error.hidden = false; return; }
      const current = readCards();
      const next = existing ? current.map(card => card.id === draft.id ? draft : card) : [draft, ...current];
      if (save(next)) { dialog.close(); paint(); notify("Карточка сохранена."); }
    });
    dialog.append(headRow, tag, text, source, error, saveBtn);
    root.append(dialog);
    dialog.addEventListener("close", () => dialog.remove());
    dialog.showModal();
    setTimeout(() => text.focus({ preventScroll: true }), 40);
  }

  paint();

  return () => unmount();
}

/* v4.4 (P0-2): провайдер на уровне модуля — карточки попадают в бэкап без открытия модуля. */
export const INSPIRATION_BACKUP_TYPE = "hub_inspiration_backup";

export function exportInspirationBackup() {
  return { type: INSPIRATION_BACKUP_TYPE, version: 4.4, exportedAt: new Date().toISOString(), cards: readCards() };
}

export async function importInspirationBackup(payload) {
  const list = Array.isArray(payload?.cards) ? payload.cards.map(normalizeInspirationCard).filter(Boolean) : [];
  if (!list.length) return { imported: 0 };
  const merged = [...list, ...readCards().filter(card => !list.some(entry => entry.id === card.id))];
  writeCards(merged);
  return { imported: list.length };
}

try { registerBackupProvider(INSPIRATION_BACKUP_ID, exportInspirationBackup, importInspirationBackup); }
catch { /* реестр бэкапа недоступен — вдохновение продолжает работать локально */ }

export function unmount() {
  if (!mounted) return;
  try { mounted.cleanup?.(); } catch { /* уборка не критична */ }
  mounted.root.remove();
  mounted = null;
}


/* v5.3 (USR-18/LUX-14): одна строка тегов, затухание по доступному скроллу, активный чип в центре. */
function attachChipScroller(box, activeSel) {
  if (!box) return () => {};
  const paint = () => {
    const max = Math.max(0, box.scrollWidth - box.clientWidth);
    box.dataset.scrollStart = String(box.scrollLeft > 4);
    box.dataset.scrollEnd = String(box.scrollLeft < max - 4);
  };
  const center = () => {
    const active = box.querySelector(activeSel);
    if (active && typeof active.scrollIntoView === "function") active.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
    paint();
  };
  const onClick = () => requestAnimationFrame(center);
  box.addEventListener("scroll", paint, { passive: true });
  box.addEventListener("click", onClick);
  let observer = null;
  if (typeof ResizeObserver === "function") { observer = new ResizeObserver(paint); observer.observe(box); }
  const frame = requestAnimationFrame(() => { center(); paint(); });
  /* v5.42 (AUDIT-W2): возвращаем уборку — наблюдатель и слушатели не живут после экрана. */
  return () => {
    cancelAnimationFrame(frame);
    box.removeEventListener("scroll", paint);
    box.removeEventListener("click", onClick);
    try { observer?.disconnect(); } catch { /* наблюдатель уже отключён */ }
    observer = null;
  };
}


