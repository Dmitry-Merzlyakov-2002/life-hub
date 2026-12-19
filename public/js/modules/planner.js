/* v5.0 MONOLITH — Планнер: премиальный ежедневный планировщик.
   Инварианты:
   - Zero-XSS: только createElement / textContent / createElementNS;
   - Calm Tech: никаких очков, рейтингов, штрафов и геймификации;
   - данные: IndexedDB hub_planner_db + облако users/{uid}/hub_sync/planner;
   - тема и режим приходят из общей системы тем (data-module="planner"). */

import { createUiIcon } from "../ui_icons.js";
import { registerBackupProvider } from "../backup_registry.js";

export const PLANNER_TAGS = Object.freeze(["Личное", "Работа", "Учёба", "Дом", "Покупки"]);
export const PLANNER_VIEWS = Object.freeze(["spheres", "list", "calendar"]);
export const PLANNER_DB_NAME = "hub_planner_db";
export const PLANNER_STORE = "tasks";
export const PLANNER_MIRROR_LS = "hub_planner_mirror_v1";

const DAY_MS = 86400000;
const WEEKDAYS = Object.freeze(["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"]);
const MONTHS = Object.freeze(["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"]);

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = String(value);
    else if (key === "text") node.textContent = String(value);
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
    else node.setAttribute(key, String(value));
  }
  for (const child of children.flat(3)) {
    if (child == null || child === false) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

function iconButton(name, label, extraClass = "") {
  const button = el("button", { type: "button", class: "planner-icon-btn " + extraClass, "aria-label": label, title: label });
  const glyph = createUiIcon(name, 20);
  if (glyph) button.append(glyph);
  return button;
}

/* ---------- чистые функции (покрыты unit-тестами) ---------- */

export function plannerIso(date) {
  const value = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(value.getTime())) return "";
  return value.getFullYear() + "-" + String(value.getMonth() + 1).padStart(2, "0") + "-" + String(value.getDate()).padStart(2, "0");
}

export function plannerTodayISO(now = new Date()) {
  return plannerIso(now);
}

export function plannerAddDays(iso, delta) {
  const parts = String(iso || "").split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return "";
  const date = new Date(parts[0], parts[1] - 1, parts[2]);
  date.setDate(date.getDate() + Number(delta || 0));
  return plannerIso(date);
}

export function normalizePlannerTask(raw) {
  if (!raw || typeof raw !== "object") return null;
  const title = typeof raw.title === "string" ? raw.title.trim().slice(0, 240) : "";
  if (!title) return null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(raw.date || "")) ? String(raw.date) : "";
  const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(raw.time || "")) ? String(raw.time) : "";
  return {
    id: typeof raw.id === "string" && raw.id ? raw.id.slice(0, 80) : "pl_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36),
    title,
    date,
    time,
    main: Boolean(raw.main),
    tag: PLANNER_TAGS.includes(raw.tag) ? raw.tag : PLANNER_TAGS[0],
    note: typeof raw.note === "string" ? raw.note.slice(0, 2000) : "",
    done: Boolean(raw.done),
    doneAt: Number.isFinite(Number(raw.doneAt)) ? Number(raw.doneAt) : 0,
    createdAt: Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : Date.now(),
    updatedAt: Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : Date.now(),
    deleted: Boolean(raw.deleted)
  };
}

export function sortPlannerTasks(tasks) {
  return [...(Array.isArray(tasks) ? tasks : [])].sort((a, b) => {
    if (Boolean(a.main) !== Boolean(b.main)) return a.main ? -1 : 1;
    const at = a.time || "99:99", bt = b.time || "99:99";
    if (at !== bt) return at < bt ? -1 : 1;
    return (a.createdAt || 0) - (b.createdAt || 0);
  });
}

export function getPlannerTasksForDate(tasks, dateISO) {
  const list = (Array.isArray(tasks) ? tasks : [])
    .filter((task) => task && !task.deleted && task.date === dateISO);
  return sortPlannerTasks(list);
}

export function plannerDayTitle(iso, todayIso) {
  if (iso === todayIso) return "Сегодня";
  if (iso === plannerAddDays(todayIso, -1)) return "Вчера";
  if (iso === plannerAddDays(todayIso, 1)) return "Завтра";
  const parts = String(iso || "").split("-").map(Number);
  if (parts.length !== 3) return "";
  return parts[2] + " " + MONTHS[parts[1] - 1];
}

export function buildPlannerMonthMatrix(year, month, tasks) {
  const y = Number(year), m = Number(month);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return [];
  const first = new Date(y, m - 1, 1);
  const offset = (first.getDay() + 6) % 7;
  const start = new Date(y, m - 1, 1 - offset);
  const counts = new Map();
  for (const task of Array.isArray(tasks) ? tasks : []) {
    if (!task || task.deleted || !task.date) continue;
    const bucket = counts.get(task.date) || { count: 0, main: false, done: 0 };
    bucket.count += 1;
    if (task.main) bucket.main = true;
    if (task.done) bucket.done += 1;
    counts.set(task.date, bucket);
  }
  const weeks = [];
  for (let w = 0; w < 6; w += 1) {
    const week = [];
    for (let d = 0; d < 7; d += 1) {
      const cellDate = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + d);
      const iso = plannerIso(cellDate);
      const bucket = counts.get(iso) || { count: 0, main: false, done: 0 };
      week.push({ iso, day: cellDate.getDate(), inMonth: cellDate.getMonth() === m - 1, count: bucket.count, main: bucket.main, done: bucket.done });
    }
    weeks.push(week);
  }
  return weeks;
}

export function summarizePlannerPulse(tasks, todayISOValue, days = 7) {
  const span = Math.max(1, Math.min(31, Number(days) || 7));
  const done = new Set();
  const total = new Set();
  let doneCount = 0;
  let totalCount = 0;
  let mainDone = 0;
  for (const task of Array.isArray(tasks) ? tasks : []) {
    if (!task || task.deleted || !task.date) continue;
    if (task.date > todayISOValue) continue;
    if (plannerAddDays(todayISOValue, -(span - 1)) > task.date) continue;
    total.add(task.id || task.date + task.title);
    totalCount += 1;
    if (task.done) {
      done.add(task.id || task.date + task.title);
      doneCount += 1;
      if (task.main) mainDone += 1;
    }
  }
  return { days: span, done: doneCount, total: totalCount, mainDone, unique: done.size };
}

export function plannerProgressLabel(summary) {
  const total = Number(summary?.total) || 0;
  const done = Number(summary?.done) || 0;
  if (!total) return "Пока нет дел";
  return done + " из " + total + " дел закрыто";
}

/* ---------- хранилище: IndexedDB + зеркало ---------- */

function mirrorWrite(tasks) {
  try { globalThis.localStorage?.setItem(PLANNER_MIRROR_LS, JSON.stringify(tasks)); } catch { /* приватный режим */ }
}
function mirrorRead() {
  try {
    const raw = globalThis.localStorage?.getItem(PLANNER_MIRROR_LS);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map(normalizePlannerTask).filter(Boolean) : [];
  } catch { return []; }
}

function openDb() {
  return new Promise((resolve) => {
    try {
      const factory = globalThis.indexedDB;
      if (!factory) return resolve(null);
      const request = factory.open(PLANNER_DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(PLANNER_STORE)) db.createObjectStore(PLANNER_STORE, { keyPath: "id" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}

function idbRequest(db, mode, run) {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(PLANNER_STORE, mode);
      const request = run(tx.objectStore(PLANNER_STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}

export async function readPlannerTasks() {
  const db = await openDb();
  if (!db) return mirrorRead();
  const rows = await idbRequest(db, "readonly", (store) => store.getAll());
  if (!Array.isArray(rows)) return mirrorRead();
  const tasks = rows.map(normalizePlannerTask).filter(Boolean);
  return tasks.length ? tasks : mirrorRead();
}

export async function writePlannerTask(task) {
  const clean = normalizePlannerTask(task);
  if (!clean) return null;
  const db = await openDb();
  if (db) await idbRequest(db, "readwrite", (store) => store.put(clean));
  mirrorWrite([...(await readPlannerTasks()).filter((item) => item.id !== clean.id), clean]);
  return clean;
}

/* ---------- UI ---------- */

let mounted = null;
let sound = null;
function playQuiet(kind = "tap") {
  try {
    if (!sound) {
      const engine = globalThis.__monolithSound;
      if (engine && typeof engine.playUi === "function") sound = engine;
    }
    sound?.playUi?.(kind);
  } catch { /* звук не критичен */ }
}

export async function mount(container, ctx = {}) {
  unmount();
  const root = el("div", { class: "planner-root", "data-testid": "planner-root" });
  let tasks = await readPlannerTasks();
  const todayIso = plannerTodayISO();
  let cursorISO = todayIso;
  let selectedISO = todayIso;
  let view = "spheres";
  let calYear = new Date().getFullYear();
  let calMonth = new Date().getMonth() + 1;
  let editing = null;

  const rerender = () => { if (mounted) paint(); };
  const save = async (task) => {
    const clean = normalizePlannerTask({ ...task, updatedAt: Date.now() });
    if (!clean) return;
    tasks = [...tasks.filter((item) => item.id !== clean.id), clean];
    rerender();
    await writePlannerTask(clean);
    try {
      const api = globalThis.__monolithCloud;
      if (api && typeof api.requestSync === "function") api.requestSync("planner");
    } catch { /* облако недоступно */ }
  };

  const toggleDone = (task) => {
    const next = { ...task, done: !task.done, doneAt: task.done ? 0 : Date.now(), updatedAt: Date.now() };
    void save(next);
    playQuiet(next.done ? "complete" : "tap");
    if (next.done) {
      try { globalThis.dispatchEvent?.(new CustomEvent("hub:activity", { detail: { type: "planner" } })); } catch { /* шина */ }
    }
  };

  const removeTask = (task) => {
    const next = { ...task, deleted: true, updatedAt: Date.now() };
    tasks = [...tasks.filter((item) => item.id !== task.id), next];
    rerender();
    void writePlannerTask(next);
  };

  function header() {
    const bar = el("header", { class: "planner-top" });
    const back = iconButton("home", "На главный экран MONOLITH", "ui-home-btn");
    back.addEventListener("click", () => { if (typeof ctx.close === "function") ctx.close(); });
    const title = el("div", { class: "planner-top-title" });
    title.append(el("strong", { text: "Планнер" }), el("small", { text: "Тихое планирование дня" }));
    const themeBtn = iconButton("moon", "Сменить тему Планнера");
    themeBtn.addEventListener("click", () => { if (typeof ctx.cycleTheme === "function") ctx.cycleTheme(); });
    const add = iconButton("plus", "Новое дело");
    add.addEventListener("click", () => openDialog({ date: cursorISO }));
    bar.append(back, title, themeBtn, add);
    return bar;
  }

  function viewSwitch() {
    const wrap = el("div", { class: "planner-views", role: "tablist", "aria-label": "Вид Планнера" });
    for (const [id, label] of [["spheres", "Сферы"], ["list", "Список"], ["calendar", "Календарь"]]) {
      const button = el("button", {
        type: "button", class: "planner-view-btn" + (view === id ? " is-active" : ""),
        role: "tab", "aria-selected": String(view === id), "data-view": id, text: label
      });
      button.addEventListener("click", () => { view = id; rerender(); });
      wrap.append(button);
    }
    return wrap;
  }

  function sphere(task, big = false) {
    const button = el("button", {
      type: "button",
      class: "planner-sphere" + (big ? " is-main" : "") + (task.done ? " is-done" : ""),
      "data-task-id": task.id,
      "aria-label": (task.done ? "Вернуть дело: " : "Выполнить: ") + task.title
    });
    const glow = el("span", { class: "planner-sphere-glow", "aria-hidden": "true" });
    const body = el("span", { class: "planner-sphere-body" });
    if (big) body.append(el("span", { class: "planner-sphere-kicker", text: "Главное дело дня" }));
    body.append(el("span", { class: "planner-sphere-title", text: task.title }));
    const meta = el("span", { class: "planner-sphere-meta" });
    if (task.time) meta.append(el("span", { text: task.time }));
    meta.append(el("span", { text: task.tag }));
    body.append(meta);
    button.append(glow, body);
    button.addEventListener("click", () => {
      if (task.done) { toggleDone(task); return; }
      button.classList.add("is-pop");
      playQuiet("tap");
      setTimeout(() => toggleDone(task), 240);
    });
    return button;
  }

  function spheresView() {
    const wrap = el("div", { class: "planner-spheres" });
    const nav = el("div", { class: "planner-day-nav" });
    const prev = el("button", { type: "button", class: "planner-day-btn", text: "‹", "aria-label": "Предыдущий день" });
    prev.addEventListener("click", () => { cursorISO = plannerAddDays(cursorISO, -1); rerender(); });
    const label = el("div", { class: "planner-day-label" });
    label.append(
      el("strong", { text: plannerDayTitle(cursorISO, todayIso) }),
      el("small", { text: cursorISO === todayIso ? "Сегодня" : plannerDayTitle(cursorISO, todayIso) })
    );
    const next = el("button", { type: "button", class: "planner-day-btn", text: "›", "aria-label": "Следующий день" });
    next.addEventListener("click", () => { cursorISO = plannerAddDays(cursorISO, 1); rerender(); });
    nav.append(prev, label, next);

    const active = getPlannerTasksForDate(tasks, cursorISO).filter((task) => !task.done);
    const done = getPlannerTasksForDate(tasks, cursorISO).filter((task) => task.done);
    const field = el("div", { class: "planner-sphere-field" });
    if (!active.length) {
      const empty = el("button", { type: "button", class: "planner-empty-sphere" });
      empty.append(el("span", { class: "planner-empty-mark", text: "+" }), el("span", { text: "Добавить первое дело на этот день" }));
      empty.addEventListener("click", () => openDialog({ date: cursorISO }));
      field.append(empty);
    } else {
      const main = active.find((task) => task.main);
      if (main) field.append(sphere(main, true));
      for (const task of active.filter((item) => !item.main)) field.append(sphere(task));
    }
    wrap.append(nav, field);
    if (done.length) {
      const details = el("details", { class: "planner-done" });
      const summary = el("summary", { class: "planner-done-summary" });
      summary.append(el("span", { text: "Выполнено сегодня (" + done.length + ")" }), el("span", { class: "planner-done-caret", text: "▾" }));
      details.append(summary);
      for (const task of done) {
        const row = el("div", { class: "planner-done-row" });
        row.append(el("span", { class: "planner-done-title", text: task.title }));
        const undo = el("button", { type: "button", class: "planner-undo", text: "Вернуть", "aria-label": "Вернуть дело: " + task.title });
        undo.addEventListener("click", () => toggleDone(task));
        row.append(undo);
        details.append(row);
      }
      wrap.append(details);
    }
    return wrap;
  }

  function taskRow(task, withDate = false) {
    const row = el("div", { class: "planner-row", dataset: { done: String(task.done) } });
    const check = el("button", {
      type: "button", class: "planner-check", role: "checkbox",
      "aria-checked": String(task.done), "aria-label": "Отметить: " + task.title
    });
    check.addEventListener("click", () => toggleDone(task));
    const body = el("button", { type: "button", class: "planner-row-body" });
    body.append(el("span", { class: "planner-row-title", text: task.title }));
    const meta = el("span", { class: "planner-row-meta" });
    if (task.main) meta.append(el("span", { class: "planner-row-main", text: "Главное" }));
    if (task.time) meta.append(el("span", { text: task.time }));
    if (withDate && task.date) meta.append(el("span", { text: plannerDayTitle(task.date, todayIso) }));
    meta.append(el("span", { text: task.tag }));
    body.append(meta);
    body.addEventListener("click", () => openDialog(task));
    row.append(check, body);
    return row;
  }

  function listView() {
    const wrap = el("div", { class: "planner-list" });
    const groups = [
      ["Сегодня", getPlannerTasksForDate(tasks, todayIso).filter((task) => !task.done)],
      ["Завтра", getPlannerTasksForDate(tasks, plannerAddDays(todayIso, 1)).filter((task) => !task.done)],
      ["Скоро", sortPlannerTasks(tasks.filter((task) => !task.deleted && !task.done && task.date && task.date > plannerAddDays(todayIso, 1)))],
      ["Без даты", sortPlannerTasks(tasks.filter((task) => !task.deleted && !task.done && !task.date))],
      ["Выполненные", sortPlannerTasks(tasks.filter((task) => !task.deleted && task.done)).slice(0, 40)]
    ];
    for (const [label, items] of groups) {
      if (!items.length && label !== "Сегодня") continue;
      const section = el("section", { class: "planner-group" });
      section.append(el("h3", { class: "planner-group-title", text: label + (items.length ? " · " + items.length : "") }));
      if (!items.length) section.append(el("p", { class: "planner-group-empty", text: "Свободно. Можно добавить дело." }));
      for (const task of items) section.append(taskRow(task, label === "Скоро" || label === "Выполненные"));
      wrap.append(section);
    }
    return wrap;
  }

  function calendarView() {
    const wrap = el("div", { class: "planner-calendar" });
    const head = el("div", { class: "planner-cal-head" });
    const prev = el("button", { type: "button", class: "planner-day-btn", text: "‹", "aria-label": "Предыдущий месяц" });
    prev.addEventListener("click", () => { calMonth -= 1; if (calMonth < 1) { calMonth = 12; calYear -= 1; } rerender(); });
    const next = el("button", { type: "button", class: "planner-day-btn", text: "›", "aria-label": "Следующий месяц" });
    next.addEventListener("click", () => { calMonth += 1; if (calMonth > 12) { calMonth = 1; calYear += 1; } rerender(); });
    head.append(prev, el("strong", { text: MONTHS[calMonth - 1] + " " + calYear }), next);
    wrap.append(head);
    const grid = el("div", { class: "planner-cal-grid", role: "grid", "aria-label": "Календарь дел" });
    for (const day of WEEKDAYS) grid.append(el("span", { class: "planner-cal-weekday", text: day }));
    for (const week of buildPlannerMonthMatrix(calYear, calMonth, tasks)) {
      for (const cell of week) {
        const button = el("button", {
          type: "button",
          class: "planner-cal-day" + (cell.inMonth ? "" : " is-out") + (cell.iso === selectedISO ? " is-selected" : "") + (cell.iso === todayIso ? " is-today" : ""),
          "aria-label": cell.iso + (cell.count ? ", дел: " + cell.count : ""),
          dataset: { iso: cell.iso }
        });
        button.append(el("span", { text: String(cell.day) }));
        if (cell.count) {
          const dots = el("span", { class: "planner-cal-dots" });
          for (let i = 0; i < Math.min(3, cell.count); i += 1) dots.append(el("i", { class: cell.main && i === 0 ? "is-main" : "" }));
          button.append(dots);
        }
        button.addEventListener("click", () => { selectedISO = cell.iso; rerender(); });
        grid.append(button);
      }
    }
    wrap.append(grid);
    const dayList = el("div", { class: "planner-cal-list" });
    const dayHead = el("div", { class: "planner-cal-list-head" });
    dayHead.append(el("strong", { text: plannerDayTitle(selectedISO, todayIso) }));
    const add = el("button", { type: "button", class: "planner-mini-add", text: "+ Дело" });
    add.addEventListener("click", () => openDialog({ date: selectedISO }));
    dayHead.append(add);
    dayList.append(dayHead);
    const items = getPlannerTasksForDate(tasks, selectedISO);
    if (!items.length) dayList.append(el("p", { class: "planner-group-empty", text: "На этот день дел нет." }));
    for (const task of items) dayList.append(taskRow(task));
    wrap.append(dayList);
    return wrap;
  }

  function dialogShell() {
    const dialog = el("dialog", { class: "planner-dialog", "aria-label": "Дело Планнера" });
    const form = el("form", { class: "planner-form", method: "dialog" });
    dialog.append(form);
    return { dialog, form };
  }

  let dialogRefs = null;
  function ensureDialog() {
    if (dialogRefs) return dialogRefs;
    const { dialog, form } = dialogShell();
    const head = el("div", { class: "planner-dialog-head" });
    const heading = el("h2", { text: "Новое дело" });
    const close = iconButton("close", "Закрыть");
    close.addEventListener("click", () => dialog.close());
    head.append(heading, close);
    const title = el("input", { class: "planner-input", type: "text", name: "title", maxlength: "240", placeholder: "Что важно сделать?", "aria-label": "Название дела", required: "required" });
    const chips = el("div", { class: "planner-chips" });
    const dateInput = el("input", { class: "planner-input", type: "date", name: "date", "aria-label": "Дата дела" });
    const timeInput = el("input", { class: "planner-input", type: "time", name: "time", "aria-label": "Время дела" });
    const mainLine = el("label", { class: "planner-toggle-line" });
    const mainInput = el("input", { type: "checkbox", name: "main" });
    mainLine.append(mainInput, el("span", { text: "Главное дело дня" }));
    const tagSelect = el("select", { class: "planner-input", name: "tag", "aria-label": "Тег дела" });
    for (const tag of PLANNER_TAGS) tagSelect.append(el("option", { value: tag, text: tag }));
    const note = el("textarea", { class: "planner-input planner-note", name: "note", rows: "3", maxlength: "2000", placeholder: "Заметка (необязательно)", "aria-label": "Заметка" });
    const actions = el("div", { class: "planner-dialog-actions" });
    const remove = el("button", { type: "button", class: "planner-danger", text: "Удалить" });
    const submit = el("button", { type: "submit", class: "planner-primary", text: "Сохранить" });
    actions.append(remove, submit);
    form.append(head, title, chips, el("div", { class: "planner-row-inputs" }, dateInput, timeInput), mainLine, tagSelect, note, actions);
    document.body.append(dialog);

    for (const [label, offset] of [["Сегодня", 0], ["Завтра", 1]]) {
      const chip = el("button", { type: "button", class: "planner-chip", text: label });
      chip.addEventListener("click", () => { dateInput.value = plannerAddDays(todayIso, offset); });
      chips.append(chip);
    }
    const noDate = el("button", { type: "button", class: "planner-chip", text: "Без даты" });
    noDate.addEventListener("click", () => { dateInput.value = ""; });
    chips.append(noDate);

    remove.addEventListener("click", () => {
      const task = editing;
      dialog.close();
      if (task && task.id) removeTask(task);
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const value = title.value.trim();
      if (!value) { title.focus(); return; }
      const base = editing || { id: "pl_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36), createdAt: Date.now(), done: false, doneAt: 0 };
      void save({ ...base, title: value, date: dateInput.value || "", time: timeInput.value || "", main: mainInput.checked, tag: tagSelect.value, note: note.value.trim() });
      dialog.close();
    });
    dialogRefs = { dialog, heading, title, dateInput, timeInput, mainInput, tagSelect, note, remove };
    return dialogRefs;
  }

  function openDialog(task = {}) {
    const refs = ensureDialog();
    editing = task && task.id ? task : null;
    refs.heading.textContent = editing ? "Дело" : "Новое дело";
    refs.title.value = editing ? editing.title : "";
    refs.dateInput.value = editing ? (editing.date || "") : (task.date || cursorISO || "");
    refs.timeInput.value = editing ? (editing.time || "") : "";
    refs.mainInput.checked = Boolean(editing && editing.main);
    refs.tagSelect.value = editing?.tag || PLANNER_TAGS[0];
    refs.note.value = editing?.note || "";
    refs.remove.hidden = !editing;
    if (typeof refs.dialog.showModal === "function") refs.dialog.showModal();
    else refs.dialog.setAttribute("open", "open");
  }

  function paint() {
    root.replaceChildren(header(), viewSwitch());
    if (view === "spheres") root.append(spheresView());
    else if (view === "list") root.append(listView());
    else root.append(calendarView());
  }

  mounted = root;
  paint();
  container.replaceChildren(root);
  return () => unmount();
}

export async function exportPlannerBackup() {
  return { version: 1, exportedAt: Date.now(), tasks: await readPlannerTasks() };
}

export async function importPlannerBackup(payload) {
  const rows = Array.isArray(payload?.tasks) ? payload.tasks : Array.isArray(payload) ? payload : [];
  let imported = 0;
  for (const row of rows) {
    const clean = normalizePlannerTask(row);
    if (!clean) continue;
    await writePlannerTask(clean);
    imported += 1;
  }
  return { imported };
}

try { registerBackupProvider("planner", exportPlannerBackup, importPlannerBackup); } catch { /* реестр недоступен */ }

export function unmount() {
  if (mounted) mounted.remove();
  mounted = null;
}
