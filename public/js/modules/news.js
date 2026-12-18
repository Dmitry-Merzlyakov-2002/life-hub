/* v4.3 Life Hub: модуль «🌍 Новости · 10 сфер».
   Спокойный дайджест: десять сфер, ручные заметки и разбор ответа ИИ.
   Никаких внешних запросов и парсеров лент: пользователь сам решает, что сохранить.
   Чистое ядро (DEFAULT_NEWS_SPHERES, parseNewsDigestResponse, buildNewsDigestPrompt,
   groupDigestBySphere) не трогает DOM; разметка — только createElement/textContent. */

import { registerBackupProvider } from "../backup_usb.js";

export const NEWS_LS = "hub_news_digest_v1";
export const NEWS_PREFS_LS = "hub_news_prefs_v1";
export const NEWS_BACKUP_ID = "news";
export const NEWS_MAX_ITEMS = 400;
export const NEWS_ITEMS_PER_SPHERE = 6;

export const DEFAULT_NEWS_SPHERES = Object.freeze([
  { id: "world", title: "Мир", hint: "Главное из Европы и мира" },
  { id: "ai", title: "ИИ", hint: "Модели, агенты, исследования" },
  { id: "tech", title: "Технологии", hint: "Устройства, софт, разработка" },
  { id: "science", title: "Наука", hint: "Физика, космос, открытия" },
  { id: "economy", title: "Экономика", hint: "Курсы, банки, рынки" },
  { id: "serbia", title: "Сербия", hint: "Белград, законы, быт" },
  { id: "russia", title: "Россия", hint: "Политика, общество, экономика" },
  { id: "health", title: "Медицина / Биотех", hint: "Здоровье, лекарства, биоtech" },
  { id: "culture", title: "Культура / Кино / Игры", hint: "Премьеры, релизы, выставки" },
  { id: "unexpected", title: "Неожиданное", hint: "Странное и удивительное" }
]);

export const NEWS_SPHERE_IDS = Object.freeze(DEFAULT_NEWS_SPHERES.map(sphere => sphere.id));

export function sphereTitle(id) {
  return (DEFAULT_NEWS_SPHERES.find(sphere => sphere.id === id) || {}).title || "Прочее";
}

const clampText = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function normalizeNewsItem(raw) {
  if (!raw || typeof raw !== "object") return null;
  const title = clampText(raw.title || raw.headline, 160);
  if (!title) return null;
  const sphereId = NEWS_SPHERE_IDS.includes(raw.sphereId) ? raw.sphereId : (NEWS_SPHERE_IDS.includes(raw.sphere) ? raw.sphere : "world");
  const url = String(raw.url || "").trim();
  return {
    id: String(raw.id || `news_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`),
    sphereId,
    title,
    summary: clampText(raw.summary || raw.text || "", 600),
    source: clampText(raw.source || "", 80),
    url: /^https?:\/\//i.test(url) ? url.slice(0, 500) : "",
    date: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.date || "")) ? raw.date : "",
    createdAt: Number(raw.createdAt || 0) || Date.now()
  };
}

function stripCodeFence(text) {
  const source = String(text ?? "").trim();
  const fenced = source.match(/^```(?:json)?\s*([\s\S]*?)```$/i);
  return fenced ? fenced[1].trim() : source;
}

/* Разбор ответа ИИ: принимает JSON (строкой, в ```-блоке или объектом) и приводит
   его к строгому виду. Неизвестные сферы отбрасываются, лишнее обрезается. */
export function parseNewsDigestResponse(raw, groundingChunks = []) {
  let data = raw;
  if (typeof raw === "string") {
    try { data = JSON.parse(stripCodeFence(raw)); } catch { return []; }
  }
  const rows = Array.isArray(data) ? data : Array.isArray(data?.spheres) ? data.spheres : Array.isArray(data?.items) ? data.items : [];
  const out = [];
  const flat = [];
  const pushItem = item => {
    const existing = out.find(group => group.id === item.sphereId);
    if (existing) {
      if (existing.items.length < NEWS_ITEMS_PER_SPHERE) existing.items.push(item);
      return;
    }
    out.push({ id: item.sphereId, title: sphereTitle(item.sphereId), items: [item] });
  };
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    /* Плоский элемент: {title, sphere, summary} без вложенного списка. */
    if (!Array.isArray(row.items) && !Array.isArray(row.news) && (row.title || row.headline)) {
      const single = normalizeNewsItem(row);
      if (single) flat.push(single);
      continue;
    }
    const sphereId = String(row.sphereId || row.sphere || row.id || "").trim();
    if (!NEWS_SPHERE_IDS.includes(sphereId)) continue;
    const list = Array.isArray(row.items) ? row.items : Array.isArray(row.news) ? row.news : [];
    for (const item of list) {
      const normalized = normalizeNewsItem({ ...item, sphereId: item?.sphereId || sphereId });
      if (!normalized) continue;
      pushItem(normalized);
      if ((out.find(group => group.id === normalized.sphereId)?.items.length || 0) >= NEWS_ITEMS_PER_SPHERE) break;
    }
  }
  for (const item of flat) pushItem(item);
  /* v4.3: реальные ссылки из groundingMetadata.groundingChunks — только http/https.
     Они подставляются в материалы без собственного URL, по порядку. */
  const links = [];
  for (const chunk of Array.isArray(groundingChunks) ? groundingChunks : []) {
    const uri = String(chunk?.web?.uri || chunk?.uri || chunk?.url || "").trim();
    if (/^https?:\/\//i.test(uri) && !links.includes(uri)) links.push(uri.slice(0, 500));
  }
  if (links.length) {
    let cursor = 0;
    for (const group of out) {
      for (const item of group.items) {
        if (!item.url && cursor < links.length) item.url = links[cursor++];
      }
    }
  }
  return out;
}

export function groupDigestBySphere(items) {
  const map = new Map();
  for (const item of Array.isArray(items) ? items : []) {
    if (!item || !NEWS_SPHERE_IDS.includes(item.sphereId)) continue;
    if (!map.has(item.sphereId)) map.set(item.sphereId, []);
    map.get(item.sphereId).push(item);
  }
  return DEFAULT_NEWS_SPHERES
    .filter(sphere => map.has(sphere.id))
    .map(sphere => ({ id: sphere.id, title: sphere.title, items: map.get(sphere.id) }));
}

export function buildNewsDigestPrompt(items, question) {
  const groups = groupDigestBySphere(items);
  const lines = ["Дайджест пользователя (только эти материалы, ничего не выдумывай):"];
  for (const group of groups.slice(0, 10)) {
    lines.push(`\n[${group.title}]`);
    for (const item of group.items.slice(0, NEWS_ITEMS_PER_SPHERE)) {
      lines.push(`- ${item.title}${item.summary ? `: ${item.summary}` : ""}${item.source ? ` (${item.source})` : ""}`);
    }
  }
  if (!groups.length) lines.push("(пусто)");
  lines.push(`\nВопрос: ${clampText(question, 500) || "Что здесь важно и что стоит проверить?"}`);
  lines.push("Ответь по-русски, 3–5 предложений, без списков и без выдуманных фактов.");
  return lines.join("\n");
}

export function filterNews(items, { sphereIds = null, query = "" } = {}) {
  const allowed = Array.isArray(sphereIds) && sphereIds.length ? new Set(sphereIds) : null;
  const needle = String(query || "").trim().toLowerCase();
  return (Array.isArray(items) ? items : []).filter(item => {
    if (!item) return false;
    if (allowed && !allowed.has(item.sphereId)) return false;
    if (!needle) return true;
    return `${item.title} ${item.summary} ${item.source}`.toLowerCase().includes(needle);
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
  const state = {
    items: (readJson(NEWS_LS, []) || []).map(normalizeNewsItem).filter(Boolean),
    spheres: (() => {
      const stored = readJson(NEWS_PREFS_LS, null);
      const list = Array.isArray(stored?.spheres) ? stored.spheres.filter(id => NEWS_SPHERE_IDS.includes(id)) : [];
      return list.length ? list : [...NEWS_SPHERE_IDS];
    })(),
    query: "",
    chatOpen: false,
    chatLog: []
  };

  const root = el("div", { class: "news-root", "data-testid": "news-root" });
  const head = el("header", { class: "news-top" });
  const back = el("button", { type: "button", class: "news-btn news-back", text: "← Хаб", "aria-label": "Вернуться в Хаб" });
  back.addEventListener("click", () => { try { ctx.close?.(); } catch { /* возврат не критичен */ } });
  head.append(back, el("h2", { class: "news-title", text: "Новости · 10 сфер" }));
  const body = el("div", { class: "news-body" });
  root.append(head, body);
  container.replaceChildren(root);
  mounted = { root };

  function saveItems(next) {
    state.items = next.slice(0, NEWS_MAX_ITEMS);
    if (!writeJson(NEWS_LS, state.items)) notify("Не удалось сохранить заметку.");
  }

  function paint() {
    const sphereRow = el("div", { class: "news-spheres", role: "group", "aria-label": "Сферы" });
    for (const sphere of DEFAULT_NEWS_SPHERES) {
      const on = state.spheres.includes(sphere.id);
      const chip = el("button", {
        type: "button", class: "news-sphere", text: sphere.title,
        "aria-pressed": String(on), "aria-label": `${sphere.title}: ${sphere.hint}`,
        "data-testid": `news-sphere-${sphere.id}`
      });
      chip.addEventListener("click", () => {
        state.spheres = on ? state.spheres.filter(id => id !== sphere.id) : [...state.spheres, sphere.id];
        writeJson(NEWS_PREFS_LS, { spheres: state.spheres });
        paint();
      });
      sphereRow.append(chip);
    }

    const toolbar = el("div", { class: "news-toolbar" });
    const search = el("input", { type: "search", class: "news-search", placeholder: "Поиск по дайджесту", "aria-label": "Поиск по дайджесту", "data-testid": "news-search", value: state.query });
    search.addEventListener("input", () => { state.query = search.value; paint(); setTimeout(() => search.focus({ preventScroll: true }), 0); });
    const addBtn = el("button", { type: "button", class: "news-primary", text: "＋ Заметка", "data-testid": "news-add" });
    addBtn.addEventListener("click", () => openItemDialog());
    const chatBtn = el("button", { type: "button", class: "news-secondary", text: state.chatOpen ? "Скрыть ИИ-чат" : "✦ ИИ-чат", "data-testid": "news-chat-toggle" });
    chatBtn.addEventListener("click", () => { state.chatOpen = !state.chatOpen; paint(); });
    toolbar.append(search, addBtn, chatBtn);

    const visible = filterNews(state.items, { sphereIds: state.spheres, query: state.query });
    const groups = groupDigestBySphere(visible);
    const list = el("div", { class: "news-list", "data-testid": "news-list" });
    if (!groups.length) {
      list.append(el("p", { class: "news-empty", text: state.items.length ? "По выбранным сферам пока пусто." : "Добавьте первую заметку — дайджест соберётся здесь." }));
    }
    for (const group of groups) {
      const section = el("section", { class: "news-group" });
      section.append(el("h3", { class: "news-group-title", text: group.title }));
      for (const item of group.items.slice().sort((a, b) => b.createdAt - a.createdAt)) {
        const card = el("article", { class: "news-card" });
        card.append(el("h4", { class: "news-card-title", text: item.title }));
        if (item.summary) card.append(el("p", { class: "news-card-summary", text: item.summary }));
        const meta = [item.source, item.date].filter(Boolean).join(" · ");
        if (meta) card.append(el("p", { class: "news-meta", text: meta }));
        if (item.url) {
          const link = el("a", { class: "news-link", href: item.url, text: "Открыть источник", rel: "noopener noreferrer", target: "_blank" });
          card.append(link);
        }
        const actions = el("div", { class: "news-actions" });
        const remove = el("button", { type: "button", class: "news-mini", text: "Удалить" });
        remove.addEventListener("click", () => { saveItems(state.items.filter(entry => entry.id !== item.id)); paint(); });
        actions.append(remove);
        card.append(actions);
        section.append(card);
      }
      list.append(section);
    }

    body.replaceChildren(sphereRow, toolbar);
    if (state.chatOpen) body.append(chatPanel());
    body.append(list);
  }

  function chatPanel() {
    const panel = el("section", { class: "news-chat", "aria-label": "ИИ-чат по дайджесту", "data-testid": "news-chat" });
    panel.append(el("p", { class: "news-hint", text: "Вопрос уходит только вместе с вашими сохранёнными заметками. Ничего лишнего не отправляется." }));
    const log = el("div", { class: "news-chat-log" });
    if (!state.chatLog.length) log.append(el("p", { class: "news-hint", text: "Например: «Что из этого стоит проверить?»" }));
    for (const entry of state.chatLog) {
      log.append(el("p", { class: `news-bubble news-bubble-${entry.role}`, text: entry.text }));
    }
    const input = el("textarea", { rows: 2, placeholder: "Спросить по дайджесту", "aria-label": "Вопрос по дайджесту", "data-testid": "news-chat-input" });
    const send = el("button", { type: "button", class: "news-primary", text: "Спросить ИИ", "data-testid": "news-chat-send" });
    send.addEventListener("click", () => {
      const question = String(input.value || "").trim();
      if (!question) return;
      const ask = ctx.hub?.ai?.askText || ctx.app?.ai?.askText;
      state.chatLog.push({ role: "user", text: question });
      input.value = "";
      if (typeof ask !== "function") {
        state.chatLog.push({ role: "ai", text: "ИИ-чат включится, когда в Ридере будут добавлены API-ключи нейросетей." });
        paint();
        return;
      }
      send.disabled = true;
      void (async () => {
        try {
          const prompt = buildNewsDigestPrompt(state.items, question);
          const answer = await ask(prompt);
          state.chatLog.push({ role: "ai", text: String(answer || "Пустой ответ.") });
        } catch {
          state.chatLog.push({ role: "ai", text: "Не удалось получить ответ. Проверьте ключи и сеть." });
        } finally {
          send.disabled = false;
          paint();
        }
      })();
    });
    panel.append(log, input, send);
    return panel;
  }

  function openItemDialog() {
    const dialog = el("dialog", { class: "news-dialog", "aria-label": "Заметка дайджеста" });
    const headRow = el("div", { class: "sheet-heading" });
    const close = el("button", { type: "button", text: "Закрыть" });
    close.addEventListener("click", () => dialog.close());
    headRow.append(el("h2", { text: "Новая заметка" }), close);
    const sphere = el("select", { "aria-label": "Сфера", "data-testid": "news-item-sphere" });
    for (const item of DEFAULT_NEWS_SPHERES) sphere.append(el("option", { value: item.id, text: item.title }));
    const title = el("input", { type: "text", placeholder: "Заголовок", "aria-label": "Заголовок", "data-testid": "news-item-title" });
    const summary = el("textarea", { rows: 3, placeholder: "Коротко: о чём это", "aria-label": "Кратко", "data-testid": "news-item-summary" });
    const source = el("input", { type: "text", placeholder: "Источник (необязательно)", "aria-label": "Источник", "data-testid": "news-item-source" });
    const url = el("input", { type: "url", placeholder: "https://… (необязательно)", "aria-label": "Ссылка", "data-testid": "news-item-url" });
    const error = el("p", { class: "news-error", hidden: true });
    const save = el("button", { type: "button", class: "news-primary", text: "Сохранить", "data-testid": "news-item-save" });
    save.addEventListener("click", () => {
      const draft = normalizeNewsItem({
        sphereId: sphere.value, title: title.value, summary: summary.value,
        source: source.value, url: url.value, date: new Date().toISOString().slice(0, 10)
      });
      if (!draft) { error.textContent = "Нужен хотя бы заголовок."; error.hidden = false; return; }
      saveItems([draft, ...state.items]);
      dialog.close();
      if (!state.spheres.includes(draft.sphereId)) state.spheres = [...state.spheres, draft.sphereId];
      paint();
      notify("Заметка добавлена в дайджест.");
    });
    dialog.append(headRow, sphere, title, summary, source, url, error, save);
    root.append(dialog);
    dialog.addEventListener("close", () => dialog.remove());
    dialog.showModal();
    setTimeout(() => title.focus({ preventScroll: true }), 40);
  }

  paint();

  try {
    registerBackupProvider(NEWS_BACKUP_ID, () => ({
      type: "hub_news_backup",
      version: 4.3,
      exportedAt: new Date().toISOString(),
      items: state.items,
      spheres: state.spheres
    }), async payload => {
      const list = Array.isArray(payload?.items) ? payload.items.map(normalizeNewsItem).filter(Boolean) : [];
      if (!list.length) return { imported: 0 };
      saveItems([...list, ...state.items.filter(item => !list.some(entry => entry.id === item.id))]);
      paint();
      return { imported: list.length };
    });
  } catch { /* реестр бэкапа недоступен */ }

  return () => unmount();
}

export function unmount() {
  if (!mounted) return;
  mounted.root.remove();
  mounted = null;
}
