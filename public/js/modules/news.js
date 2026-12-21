/* v4.3 MONOLITH: модуль «🌍 Новости · 10 сфер».
   Спокойный дайджест: десять сфер, ручные заметки и разбор ответа ИИ.
   Никаких внешних запросов и парсеров лент: пользователь сам решает, что сохранить.
   Чистое ядро (DEFAULT_NEWS_SPHERES, parseNewsDigestResponse, buildNewsDigestPrompt,
   groupDigestBySphere) не трогает DOM; разметка — только createElement/textContent. */

import { registerBackupProvider } from "../backup_registry.js";
import { createUiIcon } from "../ui_icons.js";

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

/* v5.7 (UI-01): компактные подписи для одной горизонтальной ленты сфер. */
export const NEWS_SPHERE_SHORT = Object.freeze({
  world: "Мир", ai: "ИИ", tech: "Техно", science: "Наука", economy: "Экономика",
  serbia: "Сербия", russia: "Россия", health: "Биотех", culture: "Культура", unexpected: "Неожиданное"
});
/* Чистая логика ленты: «Все» → все сферы; тап по сфере при «Все» оставляет только её, иначе переключает. */
export function toggleNewsSphere(selected, id, allIds) {
  const all = allIds || Object.keys(NEWS_SPHERE_SHORT);
  if (id === "all") return [...all];
  const current = (Array.isArray(selected) ? selected : []).filter(item => all.includes(item));
  if (current.length === all.length) return [id];
  const next = current.includes(id) ? current.filter(item => item !== id) : [...current, id];
  return next.length ? next : [...all];
}
/* Деталь для «В Заметки» (шина hub:link). */
export function buildNewsNoteLink(item) {
  const lines = [item.summary, item.source ? `Источник: ${item.source}` : "", item.url || ""].filter(Boolean);
  return { type: "note", payload: { title: item.title, body: lines.join("\n"), folder: "main", tags: ["новости"] }, folder: "main", tags: ["новости"] };
}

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

export function buildNewsDigestPrompt(items, question, sphereIds = null) {
  const allowed = Array.isArray(sphereIds) && sphereIds.length ? new Set(sphereIds) : null;
  const groups = groupDigestBySphere(items).filter(group => !allowed || allowed.has(group.id));
  const lines = ["Дайджест пользователя (только эти материалы, ничего не выдумывай):"];
  if (allowed) {
    const names = DEFAULT_NEWS_SPHERES.filter(sphere => allowed.has(sphere.id)).map(sphere => sphere.title);
    lines.push(`Сферы этого блока: ${names.join(", ")}.`);
  }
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

/* v5.14: каскад 10 → 5 → 2 → 1 сфера. Уровни идут от сильной модели к лёгкой,
   внутри уровня перебираются все ключи; 429 не глушит остальные модели ключа. */
export const NEWS_CASCADE_LEVELS = Object.freeze([
  Object.freeze({ provider: "gemini", model: "gemini-2.5-pro", batchSize: 10, label: "Gemini 2.5 Pro", short: "Pro" }),
  Object.freeze({ provider: "gemini", model: "gemini-3.8-flash", batchSize: 5, label: "Flash", short: "Flash" }),
  Object.freeze({ provider: "gemini", model: "gemini-2.5-flash-lite", batchSize: 2, label: "Flash-Lite", short: "Flash-Lite" }),
  Object.freeze({ provider: "groq", model: "", batchSize: 2, label: "Groq", short: "Groq" }),
  Object.freeze({ provider: "openrouter", model: "", batchSize: 2, label: "OpenRouter", short: "OpenRouter" }),
  Object.freeze({ provider: "gemini", model: "gemini-2.5-flash-lite", batchSize: 1, label: "Flash-Lite", short: "Flash-Lite" })
]);
export const NEWS_CASCADE_BATCHES = Object.freeze([10, 5, 2, 2, 2, 1]);
export function newsCascadePlan(total = 10) {
  const count = Math.max(1, Math.floor(Number(total) || 10));
  return NEWS_CASCADE_LEVELS.map(level => ({ ...level, total: count, batches: Math.ceil(count / level.batchSize) }));
}
/* Одна живая строка статуса. Примеры:
   «Gemini 2.5 Pro · все 10 сфер · 4 с»
   «Лимит Pro, переходим на Flash · блок 1/2 (5 сфер) · 9 с»
   «Flash-Lite · сфера 3/10 · 14 с» */
export function newsStatusText({
  model = "", short = "", all = false, total = 10, seconds = 0,
  limitFrom = "", nextModel = "", batchIndex = 1, batchCount = 1, batchSize = 0, sphereIndex = 0
} = {}) {
  const label = String(model || short || "ИИ");
  const sec = `${Math.max(0, Math.floor(Number(seconds) || 0))} с`;
  if (limitFrom && nextModel) return `Лимит ${limitFrom}, переходим на ${nextModel} · блок ${batchIndex}/${batchCount} (${batchSize} сфер) · ${sec}`;
  if (sphereIndex > 0 && batchSize === 1) return `${label} · сфера ${sphereIndex}/${total} · ${sec}`;
  if (all) return `${label} · все ${total} сфер · ${sec}`;
  return `${label} · блок ${batchIndex}/${batchCount} (${batchSize} сфер) · ${sec}`;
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
/* v5.2 (USR-12): дата новости — по локальному времени, а не UTC (после полуночи не «вчера»). */
export function newsLocalDateISO(now = new Date()) {
  const pad = n => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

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
    chatLog: [],
    summary: "",
    summaryBusy: false,
    summaryStatus: null,
    summaryStartedAt: 0
  };

  const root = el("div", { class: "news-root", "data-testid": "news-root" });
  const head = el("header", { class: "news-top" });
  const back = el("button", { type: "button", class: "news-btn news-back ui-home-btn", "aria-label": "На главный экран MONOLITH", title: "На главный экран" });
  const backIcon = createUiIcon("home", 20);
  if (backIcon) back.append(backIcon);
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

  function runSummary() {
    if (state.summaryBusy) return;
    const ai = ctx.app?.aiTutor || ctx.hub?.ai;
    if (!ai || typeof ai.callGroundedText !== "function") { notify("Сводка недоступна: ИИ-слой не загружен или ключ Gemini не добавлен."); return; }
    state.summaryBusy = true;
    state.summaryStartedAt = Date.now();
    state.summaryStatus = { model: "Gemini 2.5 Pro", all: true, total: NEWS_SPHERE_IDS.length, seconds: 0 };
    paint();
    const statusTimer = setInterval(() => {
      try {
        const node = root.querySelector('[data-testid="news-summary-status"]');
        if (!node || !state.summaryStatus) return;
        node.textContent = newsStatusText({ ...state.summaryStatus, seconds: (Date.now() - state.summaryStartedAt) / 1000 });
      } catch { /* статус не должен ломать сводку */ }
    }, 1000);
    void (async () => {
      const started = Date.now();
      const elapsed = () => (Date.now() - started) / 1000;
      const sphereIds = DEFAULT_NEWS_SPHERES.map(sphere => sphere.id).filter(id => state.spheres.includes(id));
      const active = sphereIds.length ? sphereIds : [...NEWS_SPHERE_IDS];
      const question = "Собери короткую сводку по всем десяти сферам.";
      const system = "Ты редактор спокойного новостного дайджеста. Собери сводку по десяти сферам, опираясь на материалы пользователя и свежие данные поиска Google. Пиши по-русски, коротко, без выдумок; если данных нет — так и скажи.";
      const plan = newsCascadePlan(active.length);
      let previous = null, lastError = null, finalText = "";
      for (const level of plan) {
        const chunks = [];
        for (let index = 0; index < level.batches; index++) {
          const ids = active.slice(index * level.batchSize, (index + 1) * level.batchSize);
          if (!ids.length) break;
          const first = index === 0;
          state.summaryStatus = {
            model: level.label, short: level.short, total: active.length, batchSize: level.batchSize,
            batchIndex: index + 1, batchCount: level.batches,
            limitFrom: first && previous ? previous.short : "", nextModel: first && previous ? level.short : "",
            all: level.batchSize >= active.length,
            sphereIndex: level.batchSize === 1 ? index + 1 : 0
          };
          paint();
          try {
            const result = await ai.callGroundedText({
              system,
              user: buildNewsDigestPrompt(state.items, level.batchSize === 1 ? `${question} Сфера: ${sphereTitle(ids[0])}.` : question, ids),
              maxTokens: level.batchSize === 1 ? 500 : 1400,
              timeoutMs: level.batchSize === 1 ? 20000 : 30000,
              provider: level.provider,
              model: level.model
            });
            const text = String(result?.text || "").trim();
            if (text) chunks.push(text);
          } catch (error) {
            lastError = error;
            chunks.length = 0;
            break;
          }
        }
        if (chunks.length) { finalText = chunks.join("\n\n"); break; }
        previous = level;
      }
      if (!finalText && lastError) throw lastError;
      state.summary = finalText.slice(0, 4000);
      if (!state.summary) notify("Сводка пустая: модель не вернула текст.");
    })().catch(error => {
      const reason = error?.name === "AbortError" ? "ИИ не ответил за 30 секунд" : (error?.message || "нет сети или ключа");
      /* v4.6 (P1-4): 429/403 от поиска Google — объясняем причину (лимит бесплатного поиска или ключ). */
      if (error?.status === 429 || error?.status === 403) notify(reason);
      else notify("Сводка не собрана: " + reason.replace(/\.$/, "") + ".");
    }).finally(() => {
      clearInterval(statusTimer);
      state.summaryBusy = false;
      state.summaryStatus = null;
      paint();
    });
  }

  function paint() {
    const sphereRow = el("div", { class: "news-spheres", role: "group", "aria-label": "Сферы" });
    const allOn = state.spheres.length === NEWS_SPHERE_IDS.length;
    const allChip = el("button", { type: "button", class: "news-sphere", text: "Все", "aria-pressed": String(allOn), "data-testid": "news-sphere-all" });
    allChip.addEventListener("click", () => { state.spheres = toggleNewsSphere(state.spheres, "all", NEWS_SPHERE_IDS); writeJson(NEWS_PREFS_LS, { spheres: state.spheres }); paint(); });
    sphereRow.append(allChip);
    for (const sphere of DEFAULT_NEWS_SPHERES) {
      const on = !allOn && state.spheres.includes(sphere.id);
      const chip = el("button", {
        type: "button", class: "news-sphere", text: NEWS_SPHERE_SHORT[sphere.id] || sphere.title,
        "aria-pressed": String(on), "aria-label": `${sphere.title}: ${sphere.hint}`,
        "data-testid": `news-sphere-${sphere.id}`
      });
      chip.addEventListener("click", () => {
        state.spheres = toggleNewsSphere(state.spheres, sphere.id, NEWS_SPHERE_IDS);
        writeJson(NEWS_PREFS_LS, { spheres: state.spheres });
        paint();
      });
      sphereRow.append(chip);
    }

    const searchRow = el("div", { class: "news-search-row" });
    const search = el("input", { type: "search", class: "news-search", placeholder: "Поиск по дайджесту…", "aria-label": "Поиск по дайджесту", "data-testid": "news-search", value: state.query });
    search.addEventListener("input", () => { state.query = search.value; paint(); setTimeout(() => search.focus({ preventScroll: true }), 0); });
    searchRow.append(search);
    const toolbar = el("div", { class: "news-toolbar" });
    const sparkle = () => {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("width", "16"); svg.setAttribute("height", "16"); svg.setAttribute("aria-hidden", "true");
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"); path.setAttribute("fill", "currentColor");
      svg.append(path); return svg;
    };
    /* v4.4 (P1-4): сводка 10 сфер с настоящим поиском Google (Gemini grounding). */
    const summaryBtn = el("button", { type: "button", class: "news-primary news-tool", "data-testid": "news-summary" });
    summaryBtn.append(sparkle(), el("span", { text: state.summaryBusy ? "Собираю…" : "Сводка дня" }));
    summaryBtn.disabled = state.summaryBusy;
    summaryBtn.addEventListener("click", () => runSummary());
    const chatBtn = el("button", { type: "button", class: "news-secondary news-tool", "data-testid": "news-chat-toggle" });
    chatBtn.append(el("span", { text: "ИИ-чат" }));
    chatBtn.setAttribute("aria-pressed", String(state.chatOpen));
    chatBtn.addEventListener("click", () => { state.chatOpen = !state.chatOpen; paint(); });
    const addBtn = el("button", { type: "button", class: "news-secondary news-tool", "data-testid": "news-add" });
    addBtn.append(el("span", { text: "+ Заметка" }));
    addBtn.addEventListener("click", () => openItemDialog());
    toolbar.append(summaryBtn, chatBtn, addBtn);

    const visible = filterNews(state.items, { sphereIds: state.spheres, query: state.query });
    const summaryNodes = [];
    if (state.summaryBusy && state.summaryStatus) {
      const statusCard = el("p", { class: "news-summary-status", "data-testid": "news-summary-status", "aria-live": "polite" });
      statusCard.textContent = newsStatusText({ ...state.summaryStatus, seconds: (Date.now() - state.summaryStartedAt) / 1000 });
      summaryNodes.push(statusCard);
    }
    if (state.summary) {
      const summaryCard = el("section", { class: "news-group", "data-testid": "news-summary-card" });
      summaryCard.append(
        el("h3", { class: "news-group-title", text: "Сводка 10 сфер · поиск Google" }),
        el("p", { class: "news-card-summary", text: state.summary })
      );
      summaryNodes.push(summaryCard);
    }
    const groups = groupDigestBySphere(visible);
    const list = el("div", { class: "news-list", "data-testid": "news-list" });
    if (!groups.length) {
      const empty = el("div", { class: "news-empty-card", "data-testid": "news-empty" });
      empty.append(el("p", { class: "news-empty", text: state.items.length ? "По выбранным сферам пока пусто." : "Дайджест пока пуст. Соберите сводку или добавьте первую заметку." }));
      const cta = el("button", { type: "button", class: "news-primary news-empty-cta", text: "Собрать сводку за 24 ч" });
      cta.addEventListener("click", () => runSummary());
      empty.append(cta);
      list.append(empty);
    }
    for (const group of groups) {
      const section = el("section", { class: "news-group" });
      section.append(el("h3", { class: "news-group-title", text: group.title }));
      for (const item of group.items.slice().sort((a, b) => b.createdAt - a.createdAt)) {
        const card = el("article", { class: "news-card" });
        card.append(el("span", { class: "news-pill", text: NEWS_SPHERE_SHORT[item.sphereId] || sphereTitle(item.sphereId) }));
        card.append(el("h4", { class: "news-card-title", text: item.title }));
        if (item.summary) card.append(el("p", { class: "news-card-summary", text: item.summary }));
        const meta = [item.source, item.date].filter(Boolean).join(" · ");
        if (meta) card.append(el("p", { class: "news-meta", text: meta }));
        if (item.url) {
          const link = el("a", { class: "news-link", href: item.url, text: "Открыть источник", rel: "noopener noreferrer", target: "_blank" });
          card.append(link);
        }
        const actions = el("div", { class: "news-actions" });
        const toNote = el("button", { type: "button", class: "news-mini", text: "В Заметки", "data-testid": "news-to-note" });
        toNote.addEventListener("click", () => {
          try { window.dispatchEvent(new CustomEvent("hub:link", { detail: buildNewsNoteLink(item) })); notify("Сохранено в Заметки."); } catch { /* шина недоступна */ }
        });
        actions.append(toNote);
        const remove = el("button", { type: "button", class: "news-mini", text: "Удалить" });
        remove.addEventListener("click", () => { saveItems(state.items.filter(entry => entry.id !== item.id)); paint(); });
        actions.append(remove);
        card.append(actions);
        section.append(card);
      }
      list.append(section);
    }

    body.replaceChildren(sphereRow, toolbar, ...summaryNodes);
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
      /* v4.4 (P1-4): настоящий вызов ИИ вместо мёртвого askText. */
      const ai = ctx.app?.aiTutor || ctx.hub?.ai;
      state.chatLog.push({ role: "user", text: question });
      input.value = "";
      if (!ai || typeof ai.callJson !== "function") {
        state.chatLog.push({ role: "ai", text: "ИИ-чат недоступен: ИИ-слой не загружен. Проверьте ключи в настройках ИИ." });
        paint();
        return;
      }
      send.disabled = true;
      void (async () => {
        const controller = new AbortController();
        let timedOut = false;
        const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, 30000);
        try {
          const prompt = buildNewsDigestPrompt(state.items, question);
          const { data } = await ai.callJson({
            system: "Ты отвечаешь на вопрос по личному дайджесту пользователя. Опирайся только на материалы дайджеста, не выдумывай факты. Отвечай по-русски, коротко.",
            user: prompt,
            profile: "fast",
            maxTokens: 900,
            signal: controller.signal,
            timeoutMs: 30000
          });
          const answer = typeof data === "string" ? data : (data?.answer || data?.text || "");
          state.chatLog.push({ role: "ai", text: String(answer || "Пустой ответ.").slice(0, 4000) });
        } catch (error) {
          const reason = timedOut || error?.name === "AbortError" ? "ИИ не ответил за 30 секунд" : (error?.message || "нет сети или ключа");
          state.chatLog.push({ role: "ai", text: "Ответ не получен: " + reason + "." });
        } finally {
          clearTimeout(timeout);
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
        source: source.value, url: url.value, date: newsLocalDateISO()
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

  return () => unmount();
}

/* v4.4 (P0-2): провайдер живёт на уровне модуля — экспорт из Хаба не требует открытия новостей. */
export const NEWS_BACKUP_TYPE = "hub_news_backup";

export function exportNewsBackup() {
  const items = (readJson(NEWS_LS, []) || []).map(normalizeNewsItem).filter(Boolean);
  return { type: NEWS_BACKUP_TYPE, version: 4.4, exportedAt: new Date().toISOString(), items };
}

export async function importNewsBackup(payload) {
  const list = Array.isArray(payload?.items) ? payload.items.map(normalizeNewsItem).filter(Boolean) : [];
  if (!list.length) return { imported: 0 };
  const local = (readJson(NEWS_LS, []) || []).map(normalizeNewsItem).filter(Boolean);
  const merged = [...list, ...local.filter(item => !list.some(entry => entry.id === item.id))];
  writeJson(NEWS_LS, merged.slice(0, 800));
  return { imported: list.length };
}

try { registerBackupProvider(NEWS_BACKUP_ID, exportNewsBackup, importNewsBackup); }
catch { /* реестр бэкапа недоступен — новости продолжают работать локально */ }

export function unmount() {
  if (!mounted) return;
  mounted.root.remove();
  mounted = null;
}



