/* v4.0 Life Hub: модуль «🗺️ Roadmap».
   Ежедневный маршрут: 1–2 дела в фокусе, прогресс всего пути, импорт своего Markdown/JSON.
   Чистое ядро (parseRoadmapMarkdown, getTodayRoadmapTasks, safeHttpUrl) не трогает DOM. */

export const ROADMAP_LS = "hub_roadmap_v1";
export const ROADMAP_VERSION = 1;

const ALLOWED_PROTOCOLS = new Set(["http:", "https:"]);

export function safeHttpUrl(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  try {
    const url = new URL(raw, "https://example.invalid/");
    if (url.protocol === "javascript:" || url.protocol === "data:" || url.protocol === "vbscript:") return "";
    if (!/^https?:\/\//i.test(raw)) return "";
    if (!ALLOWED_PROTOCOLS.has(url.protocol)) return "";
    return url.href;
  } catch { return ""; }
}

let uid = 0;
const nextId = () => `t${Date.now().toString(36)}${(uid++).toString(36)}`;

function cleanText(value, max = 400) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

/* ---------- Импорт Markdown ---------- */
export function parseRoadmapMarkdown(mdText) {
  const lines = String(mdText ?? "").replace(/\r\n?/g, "\n").split("\n");
  const days = [];
  let title = "";
  let phase = "";
  let current = null;
  let dayCounter = 0;

  const pushDay = (label, explicitIndex) => {
    dayCounter += 1;
    const index = Number.isFinite(explicitIndex) && explicitIndex > 0 ? explicitIndex : dayCounter;
    const day = { dayIndex: index, dateLabel: cleanText(label || `День ${index}`, 80), phase, tasks: [] };
    days.push(day);
    return day;
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    const dayMatch = line.match(/^(?:#{1,6}\s*)?(?:\*\*)?(?:день|day)\s*#?\s*(\d+)\s*[:.·—-]?\s*(.*)$/i);
    if (dayMatch) {
      const rest = cleanText(dayMatch[2].replace(/\*\*/g, ""), 70);
      current = pushDay(rest ? `День ${dayMatch[1]} · ${rest}` : `День ${dayMatch[1]}`, Number(dayMatch[1]));
      continue;
    }

    const weekMatch = line.match(/^(?:#{1,6}\s*)?(?:\*\*)?(?:неделя|week)\s*#?\s*(\d+)\s*[:.·—-]?\s*(.*)$/i);
    if (weekMatch) {
      phase = cleanText(`Неделя ${weekMatch[1]}${weekMatch[2] ? " · " + weekMatch[2].replace(/\*\*/g, "") : ""}`, 80);
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const text = cleanText(heading[2].replace(/\*\*/g, ""), 90);
      if (!days.length && !title) title = text;
      else phase = text;
      continue;
    }

    const checkbox = line.match(/^[-*+•]\s*\[( |x|X)\]\s*(.+)$/);
    const bullet = line.match(/^[-*+•]\s+(.+)$/);
    const numbered = line.match(/^\d+[.)]\s+(.+)$/);
    const body = checkbox ? checkbox[2] : bullet ? bullet[1] : numbered ? numbered[1] : "";
    if (body) {
      if (!current) current = pushDay("День 1", days.length + 1);
      const task = buildTask(body, Boolean(checkbox && checkbox[1].toLowerCase() === "x"));
      if (task) current.tasks.push(task);
      continue;
    }

    if (/^>/.test(line) && current?.tasks.length) {
      const last = current.tasks[current.tasks.length - 1];
      const note = cleanText(line.replace(/^>\s*/, ""), 300);
      last.note = last.note ? `${last.note} ${note}`.slice(0, 300) : note;
      continue;
    }
  }

  return {
    version: ROADMAP_VERSION,
    title: title || "Roadmap",
    importedAt: Date.now(),
    days: days.filter(day => day.tasks.length > 0)
  };
}

function buildTask(text, done) {
  let body = String(text ?? "").trim();
  if (!body) return null;
  let url = "";
  const mdLink = body.match(/\[([^\]]+)\]\(([^)\s]+)\)/);
  if (mdLink) {
    const candidate = safeHttpUrl(mdLink[2]);
    if (candidate) { url = candidate; body = body.replace(mdLink[0], mdLink[1]).trim(); }
    else body = body.replace(mdLink[0], mdLink[1]).trim();
  }
  const bare = body.match(/https?:\/\/[^\s)<>"']+/i);
  if (!url && bare) {
    const candidate = safeHttpUrl(bare[0]);
    if (candidate) { url = candidate; body = body.replace(bare[0], "").trim(); }
  }
  const title = cleanText(body, 160) || (url ? "Открыть материал" : "");
  if (!title) return null;
  return { id: nextId(), title, note: "", url, done, completedAt: done ? Date.now() : 0 };
}

export function localDayKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/* ---------- «Сегодня»: 1–2 актуальных дела ---------- */
export function getTodayRoadmapTasks(roadmap) {
  const days = Array.isArray(roadmap?.days) ? roadmap.days.filter(day => day && Array.isArray(day.tasks)) : [];
  const total = days.reduce((sum, day) => sum + day.tasks.length, 0);
  const done = days.reduce((sum, day) => sum + day.tasks.filter(task => task?.done).length, 0);
  const percent = total ? Math.round((done / total) * 100) : 0;
  if (!days.length) return { day: null, tasks: [], done, total, percent, allDone: false };
  const activeDay = days.find(day => day.tasks.some(task => !task.done)) || days[days.length - 1];
  const tasks = activeDay.tasks.filter(task => !task.done).slice(0, 2);
  return { day: activeDay, tasks, done, total, percent, allDone: done >= total && total > 0 };
}

export function roadmapStreak(roadmap, now = new Date()) {
  const days = Array.isArray(roadmap?.days) ? roadmap.days : [];
  const marks = new Set();
  for (const day of days) for (const task of day.tasks || []) {
    if (task?.done && task.completedAt) marks.add(localDayKey(new Date(task.completedAt)));
  }
  if (!marks.size) return 0;
  let streak = 0;
  const cursor = new Date(now);
  if (!marks.has(localDayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  while (marks.has(localDayKey(cursor))) { streak += 1; cursor.setDate(cursor.getDate() - 1); }
  return streak;
}

/* ---------- Стартовый демо-маршрут ---------- */
const VIP = "https://pellacademy.mykajabi.com/products/the-complete-vip-system-library/categories";
const TASK = (title, note, url) => ({ title, note, url });

const DEMO_DAYS = [
  ["Неделя 1 · диагностика и Listening", [
    TASK("Listening — Are you ready? (self-assessment)", "Отчёт: начните с базовой диагностики слуха, ~60 минут.", `${VIP}/2157696740/posts/2187902458`),
    TASK("Reading — Are you ready? (self-assessment)", "Вторая базовая проверка — чтение, ~60 минут.", `${VIP}/2157710113/posts/2187903611`)
  ]],
  ["Неделя 1 · диагностика и Listening", [
    TASK("Summary Completion (Listening)", "Тип задания, где теряются детали. ~60 минут.", `${VIP}/2157696733/posts/2187901573`),
    TASK("Multiple Choice (Listening)", "Варианты-ловушки на слух. ~60 минут.", `${VIP}/2157696733/posts/2187901597`)
  ]],
  ["Неделя 1 · диагностика и Listening", [
    TASK("Table Completion (Listening)", "Таблицы: числа и порядок. ~60 минут.", `${VIP}/2157696733/posts/2187901621`),
    TASK("Sentence Completion (Listening)", "Дословное совпадение границ. ~60 минут.", `${VIP}/2157696733/posts/2187901693`)
  ]],
  ["Неделя 1 · диагностика и Listening", [
    TASK("Matching (Listening)", "Сопоставление вариантов на слух. ~60 минут.", `${VIP}/2157696733/posts/2187901711`),
    TASK("Labelling Maps or Plans (Listening)", "Карты и планы — ориентация в речи. ~60 минут.", `${VIP}/2157696733/posts/2187901774`)
  ]],
  ["Неделя 1 · диагностика и Listening", [
    TASK("Short Answer (Listening)", "Короткие ответы без лишних слов. ~60 минут.", `${VIP}/2157696733/posts/2187901784`)
  ]],
  ["Неделя 2 · Listening", [
    TASK("Form Filling (Listening)", "Формы: имена, адреса, числа. ~60 минут.", `${VIP}/2157696733/posts/2187901816`)
  ]],
  ["Неделя 2 · Listening", [
    TASK("Prediction (Listening)", "Прогноз до прослушивания. ~60 минут.", `${VIP}/2157696738/posts/2187901849`),
    TASK("Synonyms and Paraphrasing (Listening)", "Перефраз — главный источник потерь. ~60 минут.", `${VIP}/2157696738/posts/2187902002`)
  ]],
  ["Неделя 2 · Listening", [
    TASK("Word Limit (Listening)", "Лимит слов и штрафы. ~60 минут.", `${VIP}/2157696738/posts/2187902028`),
    TASK("Numbers (Listening)", "Числа на слух без кальки. ~60 минут.", `${VIP}/2157696738/posts/2187902047`)
  ]],
  ["Неделя 2 · Listening", [
    TASK("Letters (Listening)", "Буквы в именах и кодах. ~60 минут.", `${VIP}/2157696738/posts/2187902075`),
    TASK("Addresses (Listening)", "Адреса и порядок элементов. ~60 минут.", `${VIP}/2157696738/posts/2187902087`)
  ]],
  ["Неделя 2 · Listening", [
    TASK("Dates (Listening)", "Даты и форматы. ~60 минут.", `${VIP}/2157696738/posts/2187902121`),
    TASK("Connected Speech (Listening)", "Связная речь: элизия и слабые формы. ~60 минут.", `${VIP}/2157696738/posts/2187902185`)
  ]],
  ["Неделя 2 · Listening", [
    TASK("Signposting (Listening)", "Маркеры структуры лекции. ~60 минут.", `${VIP}/2157696738/posts/2187902194`)
  ]],
  ["Неделя 3 · Listening → Speaking", [
    TASK("Vocabulary (Listening)", "Лексика для аудирования. ~60 минут.", `${VIP}/2157696738/posts/2187902211`)
  ]],
  ["Неделя 3 · Listening → Speaking", [
    TASK("Practice (Listening — финальный модуль)", "Закрываем весь Listening-блок. ~60 минут.", `${VIP}/2157696740/posts/2187902274`),
    TASK("Overview (Speaking)", "Первый вход в Speaking. ~60 минут.", `${VIP}/2157697520/posts/2187903119`)
  ]],
  ["Неделя 3 · Listening → Speaking", [
    TASK("Think Like an Examiner (Speaking)", "Как экзаменатор слышит ответ. ~60 минут.", `${VIP}/2157697522/posts/2187903189`),
    TASK("Everything You Need to Know About Part 1 (Speaking)", "Part 1 без заученных шаблонов. ~60 минут.", `${VIP}/2157697523/posts/2187903226`)
  ]]
];

export function buildDemoRoadmap() {
  return {
    version: ROADMAP_VERSION,
    title: "B2 → C1 · 14 дней",
    source: "Названия модулей — из отчёта Dmitrii's Feedback Report, ссылки — из IELTS-Advantage VIP 3.0 Course Direct Links.",
    days: DEMO_DAYS.map(([phase, tasks], index) => ({
      dayIndex: index + 1,
      dateLabel: `День ${index + 1}`,
      phase,
      tasks: tasks.map(task => ({ id: nextId(), title: task.title, note: task.note, url: task.url, done: false, completedAt: 0 }))
    }))
  };
}

/* ---------- Хранилище ---------- */
function normalizeRoadmap(raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.days)) return buildDemoRoadmap();
  const days = raw.days.filter(day => day && typeof day === "object").map((day, index) => ({
    dayIndex: Number.isFinite(Number(day.dayIndex)) ? Number(day.dayIndex) : index + 1,
    dateLabel: cleanText(day.dateLabel || `День ${index + 1}`, 80),
    phase: cleanText(day.phase || "", 80),
    tasks: (Array.isArray(day.tasks) ? day.tasks : []).filter(task => task && typeof task === "object").map(task => ({
      id: typeof task.id === "string" && task.id ? task.id.slice(0, 60) : nextId(),
      title: cleanText(task.title, 160),
      note: cleanText(task.note, 300),
      url: safeHttpUrl(task.url),
      done: Boolean(task.done),
      completedAt: Number(task.completedAt) || 0
    })).filter(task => task.title)
  }));
  return { version: ROADMAP_VERSION, title: cleanText(raw.title || "Roadmap", 90), source: cleanText(raw.source || "", 300), days };
}

function readRoadmap() {
  try {
    const raw = localStorage.getItem(ROADMAP_LS);
    if (!raw) return buildDemoRoadmap();
    return normalizeRoadmap(JSON.parse(raw));
  } catch { return buildDemoRoadmap(); }
}

function writeRoadmap(roadmap) {
  try { localStorage.setItem(ROADMAP_LS, JSON.stringify(roadmap)); return true; }
  catch { return false; }
}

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

let mounted = null;

export async function mount(container, ctx = {}) {
  unmount();
  const root = el("div", { class: "roadmap-root" });
  let roadmap = readRoadmap();
  let filter = "all";
  let view = "today";

  const save = () => { writeRoadmap(roadmap); };
  const rerender = () => { if (mounted) paint(); };

  const header = () => {
    const bar = el("header", { class: "roadmap-top" });
    const back = el("button", { type: "button", class: "roadmap-btn roadmap-back", text: "← Хаб", "aria-label": "Вернуться в Хаб" });
    back.addEventListener("click", () => { if (typeof ctx.close === "function") ctx.close(); });
    const title = el("div", { class: "roadmap-top-title" });
    title.append(el("strong", { text: "Roadmap" }), el("small", { text: roadmap.title }));
    const themeBtn = el("button", { type: "button", class: "roadmap-btn", text: "◐", "aria-label": "Сменить тему Roadmap" });
    themeBtn.addEventListener("click", () => { if (typeof ctx.cycleTheme === "function") ctx.cycleTheme(); });
    const manage = el("button", { type: "button", class: "roadmap-btn", text: "⋯", "aria-label": "Импорт и редактирование" });
    manage.addEventListener("click", () => { view = view === "manage" ? "today" : "manage"; rerender(); });
    bar.append(back, title, themeBtn, manage);
    return bar;
  };

  function taskRow(task, day) {
    const row = el("div", { class: "roadmap-task" });
    row.dataset.done = String(Boolean(task.done));
    const check = el("button", { type: "button", class: "roadmap-check", role: "checkbox", "aria-checked": String(Boolean(task.done)), "aria-label": "Отметить: " + task.title });
    check.addEventListener("click", () => {
      task.done = !task.done;
      task.completedAt = task.done ? Date.now() : 0;
      save();
      rerender();
    });
    const body = el("div", { class: "roadmap-task-body" });
    body.append(el("p", { class: "roadmap-task-title", text: task.title }));
    if (task.note) body.append(el("p", { class: "roadmap-task-note", text: task.note }));
    if (task.url) {
      const link = el("a", { class: "roadmap-task-link", href: task.url, target: "_blank", rel: "noopener noreferrer", text: "↗ Открыть материал" });
      body.append(link);
    }
    const actions = el("div", { class: "roadmap-task-actions" });
    const edit = el("button", { type: "button", class: "roadmap-mini", text: "✎", "aria-label": "Изменить задачу" });
    edit.addEventListener("click", () => openTaskEditor(day, task));
    const del = el("button", { type: "button", class: "roadmap-mini", text: "✕", "aria-label": "Удалить задачу" });
    del.addEventListener("click", () => {
      const index = day.tasks.indexOf(task);
      if (index >= 0) day.tasks.splice(index, 1);
      save();
      rerender();
    });
    actions.append(edit, del);
    row.append(check, body, actions);
    return row;
  }

  function focusCard() {
    const info = getTodayRoadmapTasks(roadmap);
    const card = el("section", { class: "roadmap-focus", "aria-label": "Фокус на сегодня" });
    card.append(el("p", { class: "roadmap-kicker", text: "Фокус на сегодня" }));
    if (!info.day) {
      card.append(el("p", { class: "roadmap-muted", text: "Маршрут пуст. Импортируйте Markdown или добавьте день в редакторе." }));
      return card;
    }
    card.append(el("h2", { class: "roadmap-focus-day", text: `${info.day.dateLabel}${info.day.phase ? " · " + info.day.phase : ""}` }));
    if (!info.tasks.length) {
      card.append(el("p", { class: "roadmap-done-line", text: "На сегодня всё сделано. Спокойно закрывайте день." }));
    } else {
      const list = el("div", { class: "roadmap-focus-list" });
      for (const task of info.tasks) list.append(taskRow(task, info.day));
      card.append(list);
    }
    const quick = el("div", { class: "roadmap-focus-actions" });
    const next = el("button", { type: "button", class: "roadmap-btn", text: "Следующий день →" });
    next.addEventListener("click", () => {
      const index = roadmap.days.indexOf(info.day);
      const target = document.getElementById("roadmap-day-" + (roadmap.days[index + 1]?.dayIndex ?? ""));
      if (target instanceof HTMLElement) { target.open = true; target.scrollIntoView({ block: "start", behavior: "smooth" }); }
      else if (typeof ctx.notify === "function") ctx.notify("Это последний день маршрута.");
    });
    quick.append(next);
    card.append(quick);
    return card;
  }

  function progressBlock() {
    const info = getTodayRoadmapTasks(roadmap);
    const streak = roadmapStreak(roadmap);
    const block = el("section", { class: "roadmap-progress", "aria-label": "Прогресс маршрута" });
    const head = el("div", { class: "roadmap-progress-head" });
    head.append(
      el("strong", { text: `Выполнено ${info.done} из ${info.total} · ${info.percent}%` }),
      el("span", { class: "roadmap-streak", text: streak ? `🔥 ${streak} дн. подряд` : "Серия ещё не начата" })
    );
    const bar = el("div", { class: "roadmap-bar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(info.percent) });
    const fill = el("span", { class: "roadmap-bar-fill" });
    fill.style.width = info.percent + "%";
    bar.append(fill);
    block.append(head, bar);
    return block;
  }

  function filterBar() {
    const bar = el("div", { class: "roadmap-filter", role: "radiogroup", "aria-label": "Фильтр задач" });
    for (const [id, label] of [["all", "Все"], ["active", "Активные"], ["done", "Выполненные"]]) {
      const btn = el("button", { type: "button", class: "roadmap-filter-btn", text: label, role: "radio", "aria-checked": String(filter === id) });
      if (filter === id) btn.classList.add("is-active");
      btn.addEventListener("click", () => { filter = id; rerender(); });
      bar.append(btn);
    }
    return bar;
  }

  function daySections() {
    const wrap = el("div", { class: "roadmap-days" });
    let lastPhase = "";
    for (const day of roadmap.days) {
      const tasks = day.tasks.filter(task => filter === "all" || (filter === "done" ? task.done : !task.done));
      if (!tasks.length) continue;
      if (day.phase && day.phase !== lastPhase) {
        wrap.append(el("h3", { class: "roadmap-phase", text: day.phase }));
        lastPhase = day.phase;
      }
      const details = el("details", { class: "roadmap-day", id: "roadmap-day-" + day.dayIndex });
      const doneCount = day.tasks.filter(task => task.done).length;
      const summary = el("summary", { class: "roadmap-day-summary" });
      summary.append(el("span", { text: day.dateLabel }), el("small", { text: `${doneCount}/${day.tasks.length}` }));
      details.append(summary);
      const list = el("div", { class: "roadmap-day-tasks" });
      for (const task of tasks) list.append(taskRow(task, day));
      const add = el("button", { type: "button", class: "roadmap-mini roadmap-add-task", text: "+ задача" });
      add.addEventListener("click", () => openTaskEditor(day, null));
      details.append(list, add);
      wrap.append(details);
    }
    return wrap;
  }

  function openTaskEditor(day, task) {
    const dialog = el("dialog", { class: "roadmap-dialog", "aria-label": "Задача Roadmap" });
    const head = el("div", { class: "sheet-heading" });
    const closeBtn = el("button", { type: "button", text: "Закрыть" });
    closeBtn.addEventListener("click", () => dialog.close());
    head.append(el("h2", { text: task ? "Изменить задачу" : "Новая задача" }), closeBtn);
    const titleInput = el("input", { type: "text", value: task?.title || "", placeholder: "Название задачи", "aria-label": "Название" });
    const noteInput = el("textarea", { placeholder: "Заметка (необязательно)", "aria-label": "Заметка" });
    noteInput.value = task?.note || "";
    const urlInput = el("input", { type: "url", value: task?.url || "", placeholder: "https://… (необязательно)", "aria-label": "Ссылка" });
    const error = el("p", { class: "roadmap-error", hidden: true });
    const submit = el("button", { type: "button", class: "roadmap-primary", text: task ? "Сохранить" : "Добавить" });
    submit.addEventListener("click", () => {
      const title = cleanText(titleInput.value, 160);
      if (!title) { error.hidden = false; error.textContent = "Нужно название задачи."; return; }
      const rawUrl = urlInput.value.trim();
      const url = rawUrl ? safeHttpUrl(rawUrl) : "";
      if (rawUrl && !url) { error.hidden = false; error.textContent = "Ссылка должна начинаться с http:// или https://."; return; }
      if (task) { task.title = title; task.note = cleanText(noteInput.value, 300); task.url = url; }
      else day.tasks.push({ id: nextId(), title, note: cleanText(noteInput.value, 300), url, done: false, completedAt: 0 });
      save();
      dialog.close();
      rerender();
    });
    dialog.append(head, el("label", { class: "roadmap-field" }, el("span", { text: "Название" }), titleInput),
      el("label", { class: "roadmap-field" }, el("span", { text: "Заметка" }), noteInput),
      el("label", { class: "roadmap-field" }, el("span", { text: "Ссылка" }), urlInput), error, submit);
    document.body.append(dialog);
    dialog.addEventListener("close", () => dialog.remove());
    dialog.showModal();
    return dialog;
  }

  function manageView() {
    const wrap = el("div", { class: "roadmap-manage" });
    wrap.append(el("h2", { class: "roadmap-h2", text: "Импорт и редактирование" }));

    const mdLabel = el("label", { class: "roadmap-field" });
    const md = el("textarea", { class: "roadmap-md", placeholder: "Вставьте Markdown: # Неделя 1, День 1, - [ ] Задача [ссылка](https://…)", "aria-label": "Markdown маршрута" });
    mdLabel.append(el("span", { text: "Markdown маршрута" }), md);

    const actions = el("div", { class: "roadmap-actions" });
    const importBtn = el("button", { type: "button", class: "roadmap-primary", text: "Импортировать Markdown" });
    importBtn.addEventListener("click", () => {
      const parsed = parseRoadmapMarkdown(md.value);
      if (!parsed.days.length) {
        if (typeof ctx.notify === "function") ctx.notify("В тексте не нашлось ни одного дня с задачами.");
        return;
      }
      roadmap = parsed;
      save();
      view = "today";
      rerender();
    });
    const fileInput = el("input", { type: "file", accept: ".md,.markdown,.txt,.json,application/json,text/markdown", hidden: true });
    const fileBtn = el("button", { type: "button", class: "roadmap-btn", text: "Загрузить файл" });
    fileBtn.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      const text = await file.text();
      if (/\.json$/i.test(file.name)) {
        try {
          roadmap = normalizeRoadmap(JSON.parse(text));
          save(); view = "today"; rerender();
        } catch {
          if (typeof ctx.notify === "function") ctx.notify("JSON не разобран.");
        }
      } else {
        const parsed = parseRoadmapMarkdown(text);
        if (parsed.days.length) { roadmap = parsed; save(); view = "today"; rerender(); }
        else if (typeof ctx.notify === "function") ctx.notify("В файле не нашлось дней с задачами.");
      }
    });
    const exportBtn = el("button", { type: "button", class: "roadmap-btn", text: "Экспорт JSON" });
    exportBtn.addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(roadmap, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = el("a", { href: url, download: "roadmap.json" });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    });
    const addDay = el("button", { type: "button", class: "roadmap-btn", text: "+ День" });
    addDay.addEventListener("click", () => {
      const index = roadmap.days.length + 1;
      roadmap.days.push({ dayIndex: index, dateLabel: `День ${index}`, phase: roadmap.days.at(-1)?.phase || "", tasks: [] });
      save();
      rerender();
    });
    const resetDemo = el("button", { type: "button", class: "roadmap-btn", text: "↻ Демо-маршрут 14 дней" });
    resetDemo.addEventListener("click", () => { roadmap = buildDemoRoadmap(); save(); rerender(); });
    actions.append(importBtn, fileBtn, exportBtn, addDay, resetDemo, fileInput);

    const info = el("p", { class: "roadmap-muted", text: roadmap.source || "Свой маршрут: дни, задачи, заметки и ссылки." });
    wrap.append(mdLabel, actions, info);
    return wrap;
  }

  function paint() {
    const body = el("div", { class: "roadmap-body" });
    if (view === "manage") body.append(manageView());
    else body.append(focusCard(), progressBlock(), filterBar(), daySections());
    root.replaceChildren(header(), body);
  }

  paint();
  container.replaceChildren(root);
  mounted = { root };
  return () => unmount();
}

export function unmount() {
  if (!mounted) return;
  mounted.root.remove();
  mounted = null;
}
