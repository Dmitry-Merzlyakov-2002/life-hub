




import { normalizeModulePrefs, readPreference, applyModulePrefs, settingsButton, openModuleSettings } from "../module_settings.js";
/* v5.0 MONOLITH — Планнер: премиальный ежедневный планировщик.
   Инварианты:
   - Zero-XSS: только createElement / textContent / createElementNS;
   - Calm Tech: никаких очков, рейтингов, штрафов и геймификации;
   - данные: IndexedDB hub_planner_db + облако users/{uid}/hub_sync/planner;
   - тема и режим приходят из общей системы тем (data-module="planner"). */

import { createUiIcon, createUiArrowSvg } from "../ui_icons.js";
/* v5.84: надгробия задач — удаление переживает облако, зеркало и перезапуск. */
import {
  readTaskTombstones, recordTaskTombstone, clearTaskTombstone, filterTombstoned,
  mergeWithTombstones, writeTaskTombstones
} from "../sync_merge.js";
import { registerBackupProvider } from "../backup_registry.js";
import { addTrashItem, removeTrashItem, readGentleEnglish, wrapAiData, AI_DATA_GUARD_TAIL } from "../storage.js";
/* v5.10 (ECO-01): привычки читаются живыми — в hub_planner_db ничего не копируется. */
import {
  readPlannerLinkedHabits,
  setHabitDoneForDate,
  setHabitCountForDate,
  findPeriodicHabitCarryOverDate as findPeriodicHabitCarryOverDateBase
} from "./habits.js";
/* v5.10 (ECO-02): тихий якорь дня Roadmap. */
import { readRoadmapForProjection, roadmapQueuePlannerTasks, ROADMAP_PLANNER_LS, completeRoadmapTask } from "./roadmap.js";

export const PLANNER_TAGS = Object.freeze(["Личное", "Работа", "Учёба", "Дом", "Покупки"]);
export const PLANNER_VIEWS = Object.freeze(["spheres", "list", "calendar"]);
/* v5.25: спокойная пастель, детерминированная по id, а не по случайному цвету. */
export const PLANNER_PASTELS = Object.freeze(["#C9BDF4", "#B9D6F2", "#F2D6A8", "#BFE3CF", "#F2C7D5", "#CFD8F2", "#E4D2C3", "#C8E4E8"]);
export function plannerPastelFor(id = "") {
  const text = String(id || "");
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619) >>> 0;
  return PLANNER_PASTELS[hash % PLANNER_PASTELS.length];
}
/* v5.94 (7): четыре оттенка на сферу — цвет дела стабилен и различим, но
   остаётся внутри палитры своей категории. */
export const PLANNER_CAT_SHADES = Object.freeze({
  personal: Object.freeze(["#9B86F5", "#E07AA8", "#6EA8E8", "#D9945E"]),
  work: Object.freeze(["#3E8FE0", "#3CA3B8", "#5A7BE6", "#4F9A8A"]),
  study: Object.freeze(["#D9962B", "#E07A48", "#B89A34", "#C9755C"]),
  home: Object.freeze(["#2FA67C", "#52A868", "#359E9A", "#78A64E"]),
  shop: Object.freeze(["#E0597F", "#D9754E", "#C46AC9", "#E0874B"])
});
/* v5.94 (7): десять цветов привычек — по одному на устойчивый хеш привычки. */
export const PLANNER_HABIT_PALETTE = Object.freeze([
  "#2FA67C", "#3E8FE0", "#D9962B", "#E06C75", "#2A9D9F",
  "#E08B4F", "#68A357", "#D46A9E", "#BFA038", "#5686D6"
]);

function plannerHash(text) {
  const value = String(text || "");
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619) >>> 0;
  return hash;
}

/* Цвет дела: оттенок категории по хешу id (или названия, если id ещё нет). */
export function plannerColorForTask(task) {
  const text = String(task?.id || task?.title || "");
  const category = PLANNER_CAT[String(task?.tag || "")] || "";
  if (!category) return plannerPastelFor(text);
  const shades = PLANNER_CAT_SHADES[category] || PLANNER_CAT_SHADES.personal;
  return shades[plannerHash(text || category) % shades.length];
}

/* Цвет привычки: явный пользовательский цвет важнее, дефолтный фиолетовый — нет. */
export function plannerColorForHabit(projection) {
  const explicit = String(projection?.color || "").trim();
  if (/^#[0-9a-f]{6}$/i.test(explicit) && explicit.toUpperCase() !== "#8E7CF5") return explicit;
  const text = String(projection?.habitId || projection?.id || projection?.title || "");
  return PLANNER_HABIT_PALETTE[plannerHash(text) % PLANNER_HABIT_PALETTE.length];
}

export const PLANNER_DB_NAME = "hub_planner_db";
export const PLANNER_STORE = "tasks";
export const PLANNER_MIRROR_LS = "hub_planner_mirror_v1";
/* v5.10 (ECO-03 / ECO-04): мосты наружу. Ключи совпадают с модулями Расходов и Сейфа. */
export const PLANNER_PURCHASE_TAG = "Покупки";
export const PLANNER_EXPENSES_PREFILL_LS = "hub_expenses_prefill_v1";
export const PLANNER_VAULT_HINTS_LS = "hub_vault_expiry_hints_v1";
export const PLANNER_VAULT_WARN_DAYS = 30;
export const PLANNER_SUBS_ROW_LABEL = "Подписка";
export const PLANNER_VAULT_ROW_LABEL = "Сейф: проверьте срок действия документа";
export const PLANNER_ROADMAP_LS_KEY = ROADMAP_PLANNER_LS;

/* v5.35: пошаговые обновления привычек доступны и потребителям Планнера. */
export { setHabitCountForDate, setHabitDoneForDate };

const DAY_MS = 86400000;
const WEEKDAYS = Object.freeze(["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"]);
const MONTHS = Object.freeze(["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"]);
const SHORT_MONTHS = Object.freeze(["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"]);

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

/* v5.35: один шаг привычки. Частичный шаг не закрывает цель, а полный сброс
   возвращает журнал в 0. Чистая функция без DOM и хранилища. */
export function stepHabitProgress(currentCount, goal) {
  const g = Math.max(1, Math.trunc(Number(goal) || 1));
  const c = Math.max(0, Math.trunc(Number(currentCount) || 0));
  if (c < g) {
    const count = c + 1;
    const done = count >= g;
    return { count, done, completedNow: done, stepped: true };
  }
  return { count: 0, done: false, completedNow: false, stepped: false };
}

/* v5.35: делегирующий чистый помощник живёт рядом с Планнером, логика — в habits.js. */
export function findPeriodicCarryOverDate(habit, logsMap, todayIso, maxLookbackDays = 14) {
  return findPeriodicHabitCarryOverDateBase(habit, logsMap, todayIso, maxLookbackDays);
}

function shortRolloverDate(iso) {
  const parts = String(iso || "").split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return "";
  const month = SHORT_MONTHS[parts[1] - 1];
  return month ? `${parts[2]} ${month}` : "";
}

/* v5.35: спокойный бейдж «Перенесено» с понятной датой источника. */
export function formatRolloverBadge(originalDate, todayIso) {
  const original = String(originalDate || "");
  const today = String(todayIso || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(original) || !/^\d{4}-\d{2}-\d{2}$/.test(today)) return "";
  if (original >= today) return "";
  const label = original === plannerAddDays(today, -1) ? "вчера" : shortRolloverDate(original);
  return label ? "Перенесено · " + label : "";
}

/* +n месяцев с корректным концом месяца: 31 янв + 1 мес = 28/29 фев. */
export function plannerAddMonths(iso, delta) {
  const parts = String(iso || "").split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return "";
  const total = parts[0] * 12 + (parts[1] - 1) + Number(delta || 0);
  const year = Math.floor(total / 12), month = ((total % 12) + 12) % 12;
  const last = new Date(year, month + 1, 0).getDate();
  return plannerIso(new Date(year, month, Math.min(parts[2], last)));
}

export const PLANNER_DATE_CHIPS = Object.freeze(["Сегодня", "Завтра", "Через неделю", "Через месяц", "Своя дата", "Без даты"]);

export function plannerChipDate(label, todayIso) {
  switch (label) {
    case "Сегодня": return todayIso;
    case "Завтра": return plannerAddDays(todayIso, 1);
    case "Через неделю": return plannerAddDays(todayIso, 7);
    case "Через месяц": return plannerAddMonths(todayIso, 1);
    default: return null;
  }
}

const PLANNER_CAT = Object.freeze({ "Личное": "personal", "Работа": "work", "Учёба": "study", "Дом": "home", "Покупки": "shop" });

export function normalizePlannerTask(raw) {
  if (!raw || typeof raw !== "object") return null;
  const title = typeof raw.title === "string" ? raw.title.trim().slice(0, 240) : "";
  if (!title) return null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(raw.date || "")) ? String(raw.date) : "";
  const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(raw.time || "")) ? String(raw.time) : "";
  /* v5.61: необязательное напоминание в телефоне — то же «HH:MM», старые записи без поля в порядке. */
  const reminderTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(raw.reminderTime || "")) ? String(raw.reminderTime) : "";
  return {
    id: typeof raw.id === "string" && raw.id ? raw.id.slice(0, 80) : "pl_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36),
    title,
    date,
    time,
    reminderTime,
    main: Boolean(raw.main),
    tag: PLANNER_TAGS.includes(raw.tag) ? raw.tag : PLANNER_TAGS[0],
    note: typeof raw.note === "string" ? raw.note.slice(0, 2000) : "",
    done: Boolean(raw.done),
    doneAt: Number.isFinite(Number(raw.doneAt)) ? Number(raw.doneAt) : 0,
    createdAt: Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : Date.now(),
    updatedAt: Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : Date.now(),
    deleted: Boolean(raw.deleted),
    deletedAt: Number.isFinite(Number(raw.deletedAt)) ? Number(raw.deletedAt) : 0,
    /* v5.42 (AUDIT-W2): валидная originalDate переживает перезагрузку и правку,
       иначе бейдж «Перенесено» пропадает после reload. */
    originalDate: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.originalDate || "")) ? String(raw.originalDate) : "",
    /* v5.62: мягкая ссылка на источник (срок Сейфа и т.п.) — только для дедупликации. */
    sourceRef: typeof raw.sourceRef === "string" ? raw.sourceRef.slice(0, 120) : ""
  };
}

/* v5.7 (LIVE-06): на дату может приходиться только одно «Главное дело». */
export function findPlannerMainConflict(tasks, candidate) {
  if (!candidate || !candidate.main || !candidate.date) return null;
  return (Array.isArray(tasks) ? tasks : []).find(task => task && !task.deleted && task.main && task.date === candidate.date && task.id !== candidate.id) || null;
}
/* choice: "keep-old" — новое дело сохраняется обычным; "make-new" — главным становится новое, старое остаётся в списке. */
export function resolvePlannerMainConflict(tasks, candidate, choice) {
  const existing = findPlannerMainConflict(tasks, candidate);
  if (!existing) return { saves: [candidate] };
  if (choice === "make-new") return { saves: [{ ...existing, main: false }, { ...candidate, main: true }] };
  return { saves: [{ ...candidate, main: false }] };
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

/* v5.20: незакрытые ручные дела из прошлого переезжают на сегодня.
   Привычки и Roadmap не трогаем, выполненные и отменённые — тоже.
   originalDate запоминается один раз, чтобы в списке было видно «перенесено». */
export function rolloverOverdueTasks(tasks, todayIso) {
  const today = /^\d{4}-\d{2}-\d{2}$/.test(String(todayIso || "")) ? String(todayIso) : plannerTodayISO();
  const moved = [];
  const next = (Array.isArray(tasks) ? tasks : []).map((task) => {
    if (!task || typeof task !== "object") return task;
    if (task.done || task.deleted || !task.date) return task;
    if (task.habit || task.habitId || task.roadmap || task.roadmapId || task.source === "roadmap" || task.source === "habit" || task.kind === "roadmap" || task.kind === "habit") return task;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(task.date))) return task;
    if (!(String(task.date) < today)) return task;
    moved.push({ id: task.id, from: task.date });
    return { ...task, originalDate: task.originalDate || task.date, date: today, updatedAt: Date.now() };
  });
  return { tasks: next, moved };
}

/* v5.62: одно касание «На завтра» — переносим только незакрытые ручные дела
   выбранного дня. Привычки, Roadmap, выполненные и удалённые не трогаем.
   Заголовок, сфера (tag), напоминание и заметки сохраняются как есть. */
export function rolloverUnfinishedTasks(tasks, fromDateIso, toDateIso) {
  const ISO = /^\d{4}-\d{2}-\d{2}$/;
  const from = ISO.test(String(fromDateIso || "")) ? String(fromDateIso) : "";
  const to = ISO.test(String(toDateIso || "")) ? String(toDateIso) : "";
  const list = Array.isArray(tasks) ? tasks : [];
  if (!from || !to) return { tasks: [...list], movedIds: [], movedCount: 0 };
  const movedIds = [];
  const next = list.map(task => {
    if (!task || typeof task !== "object") return task;
    if (task.done || task.deleted) return task;
    if (task.habit || task.habitId || task.roadmap || task.roadmapId
      || task.source === "roadmap" || task.source === "habit"
      || task.kind === "roadmap" || task.kind === "habit") return task;
    if (String(task.date || "") !== from) return task;
    movedIds.push(task.id);
    return { ...task, originalDate: task.originalDate || from, date: to, updatedAt: Date.now() };
  });
  return { tasks: next, movedIds, movedCount: movedIds.length };
}

/* v5.64: «Со вчера на сегодня» — один тап возвращает незакрытые хвосты в сегодня.
   Двигаем только ручные незавершённые дела со строго прошлой датой; привычки,
   Roadmap, выполненные и удалённые остаются на месте. Поля и заметки сохраняем. */
export function pullOverdueTasksToToday(tasks, todayIso) {
  const today = /^\d{4}-\d{2}-\d{2}$/.test(String(todayIso || "")) ? String(todayIso) : "";
  const list = Array.isArray(tasks) ? tasks : [];
  if (!today) return { tasks: [...list], movedIds: [], movedCount: 0 };
  const movedIds = [];
  const next = list.map(task => {
    if (!task || typeof task !== "object") return task;
    if (task.done || task.deleted || !task.date) return task;
    if (task.habit || task.habitId || task.roadmap || task.roadmapId
      || task.source === "roadmap" || task.source === "habit"
      || task.kind === "roadmap" || task.kind === "habit") return task;
    const date = String(task.date || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !(date < today)) return task;
    movedIds.push(task.id);
    return { ...task, originalDate: task.originalDate || date, date: today, updatedAt: Date.now() };
  });
  return { tasks: next, movedIds, movedCount: movedIds.length };
}

/* v5.24: одинаковые ручные дела не размножаются от двойного тапа.
   Ключ ровно (title, time, date); completedAt и служебные поля не влияют. */
export function plannerTaskIdentity(task = {}) {
  return [String(task.title || "").trim().toLocaleLowerCase("ru"), String(task.time || ""), String(task.date || "")].join("\u0001");
}
export function dedupePlannerTasks(tasks) {
  const out = new Map();
  for (const raw of Array.isArray(tasks) ? tasks : []) {
    if (!raw || typeof raw !== "object") continue;
    const key = plannerTaskIdentity(raw);
    const prev = out.get(key);
    if (!prev) { out.set(key, raw); continue; }
    if (prev.deleted && !raw.deleted) { out.set(key, raw); continue; }
    if (raw.deleted) continue;
    out.set(key, {
      ...prev,
      ...raw,
      id: prev.id || raw.id,
      done: Boolean(prev.done || raw.done),
      main: Boolean(prev.main || raw.main),
      createdAt: Math.min(Number(prev.createdAt) || Infinity, Number(raw.createdAt) || Infinity) || Date.now()
    });
  }
  return [...out.values()];
}
export function findPlannerDuplicate(tasks, candidate) {
  if (!candidate) return null;
  const key = plannerTaskIdentity(candidate);
  return (Array.isArray(tasks) ? tasks : []).find(task => task && !task.deleted && task.id !== candidate.id && plannerTaskIdentity(task) === key) || null;
}

/* v5.24: спокойная магнитная физика без CSS-дрейфа.
   Позиции и скорости независимы; пары мягко расталкиваются на r1+r2+18 px,
   стены возвращают внутрь поля, удержанная пальцем фигура заморожена. */
export const PLANNER_MAGNETIC_GAP = 18;
export const PLANNER_MAGNETIC_PADDING = 12;
export const PLANNER_MAGNETIC_MAX_SPEED = 46;
export function plannerMagneticStep(items, bounds = {}, dt = 1 / 60, options = {}) {
  const width = Math.max(120, Number(bounds.width) || 360);
  const height = Math.max(160, Number(bounds.height) || 420);
  const padding = Math.max(0, Number(options.padding ?? PLANNER_MAGNETIC_PADDING));
  const gap = Math.max(0, Number(options.gap ?? PLANNER_MAGNETIC_GAP));
  const step = Math.max(1 / 240, Math.min(1 / 20, Number(dt) || 1 / 60));
  const time = Number(options.time) || 0;
  const friction = Math.max(0.82, Math.min(0.99, Number(options.friction) || 0.94));
  const wander = Math.max(0, Number(options.wander) || 5.2);
  const wall = Math.max(0, Number(options.wall) || 38);
  const list = (Array.isArray(items) ? items : []).filter(item => item && typeof item === "object").map((item, index) => {
    const r = Math.max(8, Number(item.r) || 54);
    const minX = r + padding, maxX = Math.max(minX, width - r - padding);
    const minY = r + padding, maxY = Math.max(minY, height - r - padding);
    return {
      ...item,
      index,
      r,
      x: Math.max(minX, Math.min(maxX, Number(item.x) || minX)),
      y: Math.max(minY, Math.min(maxY, Number(item.y) || minY)),
      vx: Number(item.vx) || 0,
      vy: Number(item.vy) || 0,
      frozen: Boolean(item.frozen),
      phase: Number.isFinite(Number(item.phase)) ? Number(item.phase) : index * 1.37
    };
  });
  let collisions = 0;
  for (let i = 0; i < list.length; i += 1) {
    const a = list[i];
    if (a.frozen) continue;
    const phase = a.phase + time * 0.00034;
    a.vx += Math.cos(phase * 1.91) * wander * step;
    a.vy += Math.sin(phase * 1.43) * wander * step;
    const minX = a.r + padding, maxX = width - a.r - padding;
    const minY = a.r + padding, maxY = height - a.r - padding;
    if (a.x - minX < wall) a.vx += (wall - (a.x - minX)) * 0.012 * step * 60;
    if (maxX - a.x < wall) a.vx -= (wall - (maxX - a.x)) * 0.012 * step * 60;
    if (a.y - minY < wall) a.vy += (wall - (a.y - minY)) * 0.012 * step * 60;
    if (maxY - a.y < wall) a.vy -= (wall - (maxY - a.y)) * 0.012 * step * 60;
    a.vx *= Math.pow(friction, step * 60);
    a.vy *= Math.pow(friction, step * 60);
    const speed = Math.hypot(a.vx, a.vy);
    if (speed > PLANNER_MAGNETIC_MAX_SPEED) {
      a.vx = (a.vx / speed) * PLANNER_MAGNETIC_MAX_SPEED;
      a.vy = (a.vy / speed) * PLANNER_MAGNETIC_MAX_SPEED;
    }
    a.x += a.vx * step;
    a.y += a.vy * step;
  }
  for (let pass = 0; pass < 2; pass += 1) {
    for (let i = 0; i < list.length; i += 1) {
      const a = list[i];
      for (let j = i + 1; j < list.length; j += 1) {
        const b = list[j];
        const minDist = a.r + b.r + gap;
        let dx = b.x - a.x, dy = b.y - a.y;
        let dist = Math.hypot(dx, dy);
        if (dist >= minDist) continue;
        collisions += pass === 0 ? 1 : 0;
        if (dist < 0.0001) {
          const angle = ((i + 1) * 2.399 + (j + 1) * 1.117);
          dx = Math.cos(angle) * 0.01; dy = Math.sin(angle) * 0.01; dist = 0.01;
        }
        const nx = dx / dist, ny = dy / dist;
        const overlap = minDist - dist;
        const aShare = a.frozen ? 0 : b.frozen ? 1 : 0.5;
        const bShare = b.frozen ? 0 : a.frozen ? 1 : 0.5;
        a.x -= nx * overlap * aShare; a.y -= ny * overlap * aShare;
        b.x += nx * overlap * bShare; b.y += ny * overlap * bShare;
        if (!a.frozen) { a.vx -= nx * 2.8; a.vy -= ny * 2.8; }
        if (!b.frozen) { b.vx += nx * 2.8; b.vy += ny * 2.8; }
      }
    }
    for (const item of list) {
      const minX = item.r + padding, maxX = width - item.r - padding;
      const minY = item.r + padding, maxY = height - item.r - padding;
      if (item.x < minX) { item.x = minX; item.vx = Math.abs(item.vx) * 0.42; }
      if (item.x > maxX) { item.x = maxX; item.vx = -Math.abs(item.vx) * 0.42; }
      if (item.y < minY) { item.y = minY; item.vy = Math.abs(item.vy) * 0.42; }
      if (item.y > maxY) { item.y = maxY; item.vy = -Math.abs(item.vy) * 0.42; }
    }
  }
  return { items: list, collisions, bounds: { width, height, padding, gap } };
}

/* ---------- v5.81: невесомые сферы ----------
   Чистые функции: раскладка по золотому углу и шаг спокойного дрейфа 10–22 px/с.
   Сферы мягко отворачивают от стен и упруго расходятся друг с другом, не слипаясь. */
export const PLANNER_FLOAT_MIN_SPEED = 10;
export const PLANNER_FLOAT_MAX_SPEED = 22;
export const PLANNER_FLOAT_GAP = 12;
/* v5.91: просвет между крупными формами и поля у краёв на реальном экране. */
export const PLANNER_FIELD_SPACING = 14;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

function floatLimits(item, width, height, padding) {
  const minX = item.r + padding, minY = item.r + padding;
  return { minX, maxX: Math.max(minX, width - item.r - padding), minY, maxY: Math.max(minY, height - item.r - padding) };
}

/* Разводит пересечения. Остановленная (paused) сфера стоит на месте, уступает только свободная. */
function separateFloat(list, width, height, padding, gap, passes, bounce) {
  let worst = 0;
  for (let pass = 0; pass < passes; pass += 1) {
    worst = 0;
    for (let i = 0; i < list.length; i += 1) {
      const a = list[i];
      for (let j = i + 1; j < list.length; j += 1) {
        const b = list[j];
        let dx = b.x - a.x, dy = b.y - a.y, dist = Math.hypot(dx, dy);
        const minDist = a.r + b.r + gap;
        if (dist >= minDist) continue;
        if (dist < 0.001) { dx = Math.cos((i + j + 1) * GOLDEN_ANGLE); dy = Math.sin((i + j + 1) * GOLDEN_ANGLE); dist = 1; }
        const nx = dx / dist, ny = dy / dist, overlap = minDist - Math.hypot(b.x - a.x, b.y - a.y);
        worst = Math.max(worst, overlap);
        const aShare = a.paused === b.paused ? 0.5 : a.paused ? 0 : 1;
        a.x -= nx * overlap * aShare; a.y -= ny * overlap * aShare;
        b.x += nx * overlap * (1 - aShare); b.y += ny * overlap * (1 - aShare);
        if (bounce && pass === 0) {
          const closing = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
          if (closing < 0) {
            if (!a.paused && !b.paused) { a.vx += closing * nx; a.vy += closing * ny; b.vx -= closing * nx; b.vy -= closing * ny; }
            else if (!a.paused) { const v = a.vx * nx + a.vy * ny; if (v > 0) { a.vx -= 2 * v * nx; a.vy -= 2 * v * ny; } }
            else if (!b.paused) { const v = b.vx * nx + b.vy * ny; if (v < 0) { b.vx -= 2 * v * nx; b.vy -= 2 * v * ny; } }
          }
        }
      }
    }
    for (const item of list) {
      const { minX, maxX, minY, maxY } = floatLimits(item, width, height, padding);
      if (item.x < minX) { item.x = minX; if (bounce) item.vx = Math.abs(item.vx); }
      else if (item.x > maxX) { item.x = maxX; if (bounce) item.vx = -Math.abs(item.vx); }
      if (item.y < minY) { item.y = minY; if (bounce) item.vy = Math.abs(item.vy); }
      else if (item.y > maxY) { item.y = maxY; if (bounce) item.vy = -Math.abs(item.vy); }
    }
    if (worst < 0.25) break;
  }
  return worst;
}

/* radii — радиусы в px; seeds — прежние позиции (после перерисовки сферы не прыгают). */
export function plannerFloatLayout(radii = [], { width = 360, minHeight = 360, padding = PLANNER_MAGNETIC_PADDING, gap = PLANNER_FLOAT_GAP, seeds = [] } = {}) {
  const list = (Array.isArray(radii) ? radii : []).map(value => Math.max(8, Number(value) || 56));
  const count = list.length;
  const area = list.reduce((sum, r) => sum + (2 * r + gap) ** 2, 0);
  let height = Math.max(minHeight, Math.ceil(area * 1.7 / Math.max(120, width - padding * 2)));
  let items = [];
  /* v5.91: потолка высоты нет — растим поле, пока формы не разойдутся.
     Счётчик лишь страхует от вечного цикла на заведомо невозможной ширине. */
  for (let attempt = 0; attempt < 400; attempt += 1) {
    items = list.map((r, index) => {
      const seed = seeds[index];
      const angle = index * GOLDEN_ANGLE - Math.PI / 2;
      const rho = count < 2 ? 0 : Math.sqrt((index + 0.6) / count);
      const heading = index * GOLDEN_ANGLE * 1.7 + 0.6;
      const cruise = PLANNER_FLOAT_MIN_SPEED + 1 + ((index * 5) % 10);
      return {
        r, paused: false, cruise, phase: index * 1.37,
        x: seed ? seed.x : width / 2 + Math.cos(angle) * rho * Math.max(0, width / 2 - r - padding),
        y: seed ? seed.y : height / 2 + Math.sin(angle) * rho * Math.max(0, height / 2 - r - padding),
        vx: seed ? seed.vx : Math.cos(heading) * cruise,
        vy: seed ? seed.vy : Math.sin(heading) * cruise
      };
    });
    if (separateFloat(items, width, height, padding, gap, 240, false) < 0.5) break;
    height += 96;
  }
  return { width, height, padding, gap, items };
}

export function plannerFloatStep(items, bounds = {}, dt = 1 / 60, { time = 0, padding = PLANNER_MAGNETIC_PADDING, gap = PLANNER_FLOAT_GAP } = {}) {
  const width = Math.max(120, Number(bounds.width) || 360);
  const height = Math.max(160, Number(bounds.height) || 420);
  const step = Math.max(1 / 240, Math.min(1 / 20, Number(dt) || 1 / 60));
  const soft = 26;
  const list = (Array.isArray(items) ? items : []).map(item => ({ ...item }));
  for (const item of list) {
    if (item.paused) {
      const damp = Math.pow(0.82, step * 60);
      item.vx *= damp; item.vy *= damp;
      if (Math.hypot(item.vx, item.vy) < 0.6) { item.vx = 0; item.vy = 0; }
    } else {
      let speed = Math.hypot(item.vx, item.vy);
      let heading = speed > 0.01 ? Math.atan2(item.vy, item.vx) : (item.phase || 0) * 2.4;
      heading += Math.sin(time * 0.00027 + (item.phase || 0) * 3.1) * 0.22 * step;
      speed += ((item.cruise || 14) - speed) * Math.min(1, step * 1.2);
      item.vx = Math.cos(heading) * speed; item.vy = Math.sin(heading) * speed;
      const { minX, maxX, minY, maxY } = floatLimits(item, width, height, padding);
      if (item.x - minX < soft) item.vx += (soft - (item.x - minX)) * 0.9 * step;
      if (maxX - item.x < soft) item.vx -= (soft - (maxX - item.x)) * 0.9 * step;
      if (item.y - minY < soft) item.vy += (soft - (item.y - minY)) * 0.9 * step;
      if (maxY - item.y < soft) item.vy -= (soft - (maxY - item.y)) * 0.9 * step;
      const next = Math.hypot(item.vx, item.vy);
      if (next > PLANNER_FLOAT_MAX_SPEED) { item.vx *= PLANNER_FLOAT_MAX_SPEED / next; item.vy *= PLANNER_FLOAT_MAX_SPEED / next; }
    }
    item.x += item.vx * step;
    item.y += item.vy * step;
  }
  separateFloat(list, width, height, padding, gap, 8, true);
  return { items: list, bounds: { width, height, padding, gap } };
}

/* v5.14: раскладка виджета Roadmap. Одна задача — одна широкая карточка,
   две — ровно 2×1 без сжатия текста. */
export function roadmapWidgetLayout(count = 0) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  const columns = n === 2 ? 2 : 1;
  return { count: n, columns, template: columns === 2 ? "repeat(2, minmax(0, 1fr))" : "minmax(0, 1fr)" };
}

/* v5.15: плотность поля сфер. Считаем видимые дела, привычки и призмы Roadmap;
   при 9+ не скрываем и не сжимаем дела — поле становится вертикально прокручиваемым. */
export function plannerDensity(itemCount = 0) {
  const n = Math.max(0, Math.floor(Number(itemCount) || 0));
  if (n >= 9) return "dense";
  if (n >= 5) return "balanced";
  return "airy";
}

/* v5.20: 0, 1, 2 или 3 призмы Roadmap в день — третья не обрезается. */
export function roadmapPrismPlan(count = 0) {
  const requested = Math.max(0, Math.floor(Number(count) || 0));
  const n = Math.min(3, requested);
  return {
    count: n,
    requested,
    columns: n,
    template: n > 1 ? `repeat(${n}, minmax(0, 1fr))` : "minmax(0, 1fr)",
    size: n >= 2 ? 126 : 130,
    truncated: requested > 3
  };
}

export function plannerDayTitle(iso, todayIso) {
  if (iso === todayIso) return "Сегодня";
  if (iso === plannerAddDays(todayIso, -1)) return "Вчера";
  if (iso === plannerAddDays(todayIso, 1)) return "Завтра";
  const parts = String(iso || "").split("-").map(Number);
  if (parts.length !== 3) return "";
  return parts[2] + " " + MONTHS[parts[1] - 1];
}

const WEEKDAYS_SHORT = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
const MONTHS_GEN = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
/* v5.2 (USR-10-like): заголовок «Сегодня» + подзаголовок с датой, без дубля «Сегодня/Сегодня». */
export function plannerDaySubtitle(iso, todayIso) {
  const parts = String(iso || "").split("-").map(Number);
  if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) return "";
  const date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  const WEEKDAYS_FULL = ["воскресенье", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота"];
  if (plannerDayTitle(iso, todayIso) === parts[2] + " " + MONTHS[parts[1] - 1]) return WEEKDAYS_FULL[date.getUTCDay()];
  const text = `${WEEKDAYS_SHORT[date.getUTCDay()]}, ${parts[2]} ${MONTHS_GEN[parts[1] - 1]}`;
  return text;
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

/* v5.10 (ECO-03): что подставить в «+ Расход» после «Покупка закрыта». Схема Firestore та же. */
export function purchaseExpensePrefill(task, todayISO = "") {
  if (!task || typeof task !== "object") return null;
  if (String(task.tag || "") !== PLANNER_PURCHASE_TAG) return null;
  const comment = String(task.title || "").replace(/\s+/g, " ").trim().slice(0, 160);
  if (!comment) return null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(todayISO || "")) ? String(todayISO) : plannerTodayISO();
  return { comment, date };
}

/* v5.10 (ECO-04): есть ли в подсказках Сейфа срок в ближайшие days дней или уже прошедший.
   v5.36: свой remindAt уважается так же, как в Сейфе; старые { expires } — 30 дней. */
export function plannerVaultExpiryDue(hints, todayISO, days = PLANNER_VAULT_WARN_DAYS) {
  const today = /^\d{4}-\d{2}-\d{2}$/.test(String(todayISO || "")) ? String(todayISO) : plannerTodayISO();
  const base = Date.parse(today + "T00:00:00");
  if (Number.isNaN(base)) return false;
  const limit = Number.isFinite(Number(days)) ? Number(days) : PLANNER_VAULT_WARN_DAYS;
  for (const hint of Array.isArray(hints) ? hints : []) {
    const expires = String(hint?.expires || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expires)) continue;
    const target = Date.parse(expires + "T00:00:00");
    if (Number.isNaN(target)) continue;
    const remindAt = String(hint?.remindAt || "");
    if (/^\d{4}-\d{2}-\d{2}$/.test(remindAt) && !Number.isNaN(Date.parse(remindAt + "T00:00:00"))) {
      if (today >= remindAt || today >= expires) return true;
      continue;
    }
    if (Math.round((target - base) / DAY_MS) <= limit) return true;
  }
  return false;
}

/* Тихая строка подписки: «Подписка: <title> · <сумма> →». */
export function plannerSubscriptionLabel(reminder) {
  const title = String(reminder?.title || "").trim();
  const amount = String(reminder?.amountText || "").trim();
  if (!title) return "";
  return amount ? `${PLANNER_SUBS_ROW_LABEL}: ${title} · ${amount} →` : `${PLANNER_SUBS_ROW_LABEL}: ${title} →`;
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
    return Array.isArray(parsed) ? dedupePlannerTasks(parsed.map(normalizePlannerTask).filter(Boolean)) : [];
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
      const timer = setTimeout(() => resolve(null), 5000);
      request.onsuccess = () => {
        clearTimeout(timer);
        const db = request.result;
        try { db.onversionchange = () => { try { db.close(); } catch { /* уже закрыта */ } }; } catch { /* старый браузер */ }
        resolve(db);
      };
      request.onerror = () => { clearTimeout(timer); resolve(null); };
      request.onblocked = () => { clearTimeout(timer); resolve(null); };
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

/* v5.84: призрак не должен переживать чтение. Надгробный id физически
   вычищается из IndexedDB, а зеркало перезаписывается только живыми делами —
   даже пустым массивом, иначе «Покупки 18:30» возвращаются при первом открытии. */
const taskIdOf = (item) => String(item?.id ?? "");
export async function readPlannerTasks() {
  const tombstones = readTaskTombstones();
  const cleanMirror = (source) => {
    const items = (Array.isArray(source) ? source : []).filter(Boolean);
    const alive = filterTombstoned(items, tombstones, { idOf: taskIdOf });
    if (alive.length !== items.length) mirrorWrite(alive);
    return alive;
  };
  const db = await openDb();
  if (!db) return cleanMirror(mirrorRead());
  const rows = await idbRequest(db, "readonly", (store) => store.getAll());
  if (!Array.isArray(rows)) return cleanMirror(mirrorRead());
  const live = dedupePlannerTasks(rows.map(normalizePlannerTask).filter(Boolean));
  const alive = filterTombstoned(live, tombstones, { idOf: taskIdOf });
  if (alive.length !== live.length) {
    const aliveIds = new Set(alive.map(taskIdOf));
    for (const item of live) {
      if (aliveIds.has(taskIdOf(item))) continue;
      await idbRequest(db, "readwrite", (store) => store.delete(item.id));
    }
    mirrorWrite(alive);
  }
  return alive.length ? alive : cleanMirror(mirrorRead());
}

/* v5.84: удаление записи из базы — надгробие заменяет мягкую пометку. */
async function deletePlannerTaskRecord(id) {
  const key = String(id || "");
  if (!key) return false;
  const db = await openDb();
  if (!db) return false;
  await idbRequest(db, "readwrite", (store) => store.delete(key));
  return true;
}

/* v5.84: тап по призраку из старого зеркала или уведомления. */
function plannerMirrorHasId(id) {
  const key = String(id || "");
  if (!key) return false;
  return mirrorRead().some((item) => item && String(item.id || "") === key);
}

export async function writePlannerTask(task) {
  const clean = normalizePlannerTask(task);
  if (!clean) return null;
  const db = await openDb();
  if (db) await idbRequest(db, "readwrite", (store) => store.put(clean));
  mirrorWrite([...(await readPlannerTasks()).filter((item) => item.id !== clean.id), clean]);
  return clean;
}

/* «Готово» из уведомления: отметить дело, не открывая интерфейс Планнера. */
export async function completeTaskById(id, { now = Date.now() } = {}) {
  const taskId = String(id || "");
  if (!taskId) return { ok: false, error: "дело не найдено" };
  const task = (await readPlannerTasks()).find(item => item && item.id === taskId);
  if (!task || task.deleted) {
    /* v5.84: призрак живёт только в старом зеркале или уведомлении. Тап по
       нему больше не падает с «Не удалось отметить дело»: id становится
       надгробием, зеркало чистится, облако получает сигнал. */
    if (!task && plannerMirrorHasId(taskId)) {
      recordTaskTombstone(taskId);
      mirrorWrite(filterTombstoned(mirrorRead(), readTaskTombstones(), { idOf: taskIdOf }));
      void deletePlannerTaskRecord(taskId);
      try { globalThis.__monolithCloud?.requestSync?.("planner"); } catch { /* облако недоступно */ }
      return { ok: true, ghostCleaned: true };
    }
    return { ok: false, error: "дело не найдено" };
  }
  if (task.done) return { ok: true, already: true, task };
  await writePlannerTask({ ...task, done: true, doneAt: now, updatedAt: Math.max(now, Number(task.updatedAt || 0) + 1) });
  const saved = (await readPlannerTasks()).find(item => item && item.id === taskId);
  if (!saved?.done) return { ok: false, error: "дело не записалось" };
  quickPlannerBus({ action: "done", id: taskId });
  return { ok: true, task: saved };
}

/* v5.37: восстановление ручного дела из локальной корзины. */
function broadcastPlannerRestore(task) {
  try {
    if (typeof globalThis.BroadcastChannel === "function") {
      const channel = new globalThis.BroadcastChannel("life_hub_sync_v1");
      channel.postMessage({ type: "planner", action: "restore", id: task.id });
      channel.close();
    }
  } catch { /* шина недоступна */ }
  try {
    if (typeof globalThis.dispatchEvent === "function" && typeof globalThis.CustomEvent === "function") {
      globalThis.dispatchEvent(new CustomEvent("hub:activity", { detail: { type: "planner", action: "restore", id: task.id } }));
    }
  } catch { /* шина недоступна */ }
  try { globalThis.__monolithCloud?.requestSync?.("planner"); } catch { /* облако недоступно */ }
}

export async function restorePlannerTaskFromTrash(payload) {
  if (!payload || typeof payload !== "object") return null;
  const now = Date.now();
  const task = normalizePlannerTask({
    ...payload,
    deleted: false,
    deletedAt: 0,
    updatedAt: now,
    createdAt: Number(payload.createdAt || 0) || now
  });
  if (!task) return null;
  /* v5.84: возврат из Корзины — осознанное восстановление: надгробие снимается,
     а updatedAt (выше) новее удаления, поэтому облако не убьёт дело. */
  clearTaskTombstone(task.id);
  const written = await writePlannerTask(task);
  if (!written) return null;
  const all = await readPlannerTasks();
  const merged = all.some(item => item.id === written.id)
    ? all.map(item => item.id === written.id ? written : item)
    : [...all, written];
  mirrorWrite(merged);
  broadcastPlannerRestore(written);
  return written;
}

/* ---------- v5.34: Quick Capture → дело ---------- */

function quickPlannerBus(payload = {}) {
  try {
    if (typeof globalThis.BroadcastChannel === "function") {
      const channel = new globalThis.BroadcastChannel("life_hub_sync_v1");
      channel.postMessage({ type: "planner", action: "quick-add", ...payload });
      channel.close();
    }
  } catch { /* шина недоступна */ }
  try {
    if (typeof globalThis.dispatchEvent === "function" && typeof globalThis.CustomEvent === "function") {
      globalThis.dispatchEvent(new CustomEvent("hub:activity", { detail: { type: "planner", action: "quick-add", ...payload } }));
    }
  } catch { /* шина недоступна */ }
  try { globalThis.__monolithCloud?.requestSync?.("planner"); } catch { /* облако недоступно */ }
}

export async function addQuickPlannerTask(input = {}) {
  const title = String(input.title || "").replace(/\s+/g, " ").trim();
  if (!title) return { ok: false, error: "Пустое дело" };
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(input.date || "")) ? String(input.date) : plannerTodayISO();
  const tag = PLANNER_TAGS.includes(input.tag) ? input.tag : PLANNER_TAGS[0];
  const candidate = normalizePlannerTask({
    title,
    date,
    time: input.time || "",
    main: Boolean(input.isMain),
    tag,
    note: typeof input.note === "string" ? input.note : "",
    sourceRef: typeof input.sourceRef === "string" ? input.sourceRef : ""
  });
  if (!candidate) return { ok: false, error: "Дело не собралось" };
  const tasks = await readPlannerTasks();
  /* v5.62: одно и то же дело из Сейфа не размножается — сверяем sourceRef. */
  if (candidate.sourceRef) {
    const linked = tasks.find(task => task && !task.deleted && task.sourceRef === candidate.sourceRef);
    if (linked) return { ok: true, duplicate: true, task: linked };
  }
  const duplicate = findPlannerDuplicate(tasks, candidate);
  if (duplicate) return { ok: true, duplicate: true, task: duplicate };
  /* На дату — только одно «Главное»: новое дело сохраняется обычным, чужое не ломаем. */
  const conflict = findPlannerMainConflict(tasks, candidate);
  const saves = conflict ? resolvePlannerMainConflict(tasks, candidate, "keep-old").saves : [candidate];
  let saved = null;
  for (const task of saves) {
    const written = await writePlannerTask(task);
    if (written && written.id === candidate.id) saved = written;
  }
  if (!saved) return { ok: false, error: "Дело не записалось" };
  quickPlannerBus({ id: saved.id });
  return { ok: true, task: saved, mainDowngraded: Boolean(conflict) };
}

/* ---------- UI ---------- */

let mounted = null;
/* v5.42 (AUDIT-W2): ссылки на диалог и уборку тоста живут на уровне модуля,
   чтобы unmount() мог их закрыть и снять. */
let dialogRefs = null;
let uiCleanup = null;
let dayChangeCleanup = null;
/* v5.10: снятие слушателя видимости при любом способе размонтирования. */
let visibilityCleanup = null;
let audioCtx = null;
let clickBuf = null;

/* Синтез «лопанья» без файлов: sine-свип 220→780 Гц + полосовой микро-щелчок 12 мс на 1.8 кГц.
   Контекст создаётся и resume() вызывается синхронно внутри обработчика клика/тапа. */
/* v5.2 (DEV-16/LUX-07): громкость «лопанья» уважает тихий режим и таймер сна. 0 — полностью без звука. */
export function plannerPopGain({ quiet = false, quietMode = false, sleeping = false, uiEnabled = true, uiVolume = 1 } = {}) {
  if (quiet || quietMode || uiEnabled === false) return 0;
  const volume = Number.isFinite(Number(uiVolume)) ? Math.max(0, Math.min(1, Number(uiVolume))) : 1;
  return (sleeping ? 0.3 : 1) * volume;
}
/* v5.3 (DEV-31/47): вибрация «лопанья» молчит в тихом режиме, при выключенной тактильности и во время сна. */
export function plannerPopVibrate({ quietMode = false, hapticsEnabled = true, sleeping = false, gain = 1 } = {}) {
  return Boolean(gain > 0 && hapticsEnabled !== false && !quietMode && !sleeping);
}
function readPopContext() {
  let quiet = false, sleeping = false;
  try { quiet = globalThis.localStorage?.getItem("hub_quiet_mode_v1") === "1"; } catch { /* нет хранилища */ }
  try { sleeping = globalThis.document?.documentElement?.dataset?.sleepTimer === "on"; } catch { /* нет DOM */ }
  return { quiet, quietMode: quiet, sleeping, uiVolume: 1, hapticsEnabled: true };
}
/* Нет вибрации (iOS Safari, десктоп) или включён тихий режим — короткий визуальный импульс вместо тактильного отклика. */
function visualPulse(target) {
  if (!target?.classList || prefersReducedMotion()) return;
  target.classList.remove("is-pulse");
  void target.offsetWidth;
  target.classList.add("is-pulse");
  setTimeout(() => target.classList.remove("is-pulse"), 220);
}
function bubbleVoice(ctx, t, { from = 170, to = 960, duration = 0.048, type = "sine", level = 0.24 } = {}) {
  const osc = ctx.createOscillator(), gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), t + duration);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, level), t + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t); osc.stop(t + duration + 0.005);
}
/* v5.24: «водяной шарик» — три слоя вместо одного щелчка:
   sine+triangle 170→960 Гц / 48 мс, шумовой bandpass 2.8 кГц / 12 мс,
   и три капли 1100–1900 Гц на 28/58/92 мс. */
export function playWaterPopSound(target, options = {}) {
  /* v5.42 (AUDIT-W2): вызывающая сторона может передать prefs.completionSound —
     отдельный грубый осциллятор в toggleDone больше не нужен. */
  const extra = options && typeof options === "object" ? options : {};
  const settings = { ...readPopContext(), ...extra };
  const gainScale = plannerPopGain(settings);
  const canVibrate = typeof globalThis.navigator?.vibrate === "function" && plannerPopVibrate({ ...settings, gain: gainScale });
  if (gainScale <= 0 || !canVibrate) visualPulse(target);
  try {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (AC && gainScale > 0) {
      if (!audioCtx) audioCtx = new AC({ latencyHint: "interactive" });
      const ctx = audioCtx;
      if (ctx.state === "suspended") void ctx.resume();
      const t = ctx.currentTime + 0.002;
      bubbleVoice(ctx, t, { from: 170, to: 960, duration: 0.048, type: "sine", level: 0.25 * gainScale });
      bubbleVoice(ctx, t, { from: 170, to: 960, duration: 0.048, type: "triangle", level: 0.11 * gainScale });
      if (!clickBuf || clickBuf.sampleRate !== ctx.sampleRate) {
        const len = Math.max(1, Math.ceil(ctx.sampleRate * 0.012));
        clickBuf = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = clickBuf.getChannelData(0);
        for (let i = 0; i < len; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      }
      const src = ctx.createBufferSource(), band = ctx.createBiquadFilter(), cg = ctx.createGain();
      src.buffer = clickBuf;
      band.type = "bandpass"; band.frequency.value = 2800; band.Q.value = 2.1;
      cg.gain.setValueAtTime(0.42 * gainScale, t);
      cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.014);
      src.connect(band).connect(cg).connect(ctx.destination);
      src.start(t);
      const droplets = [[0.028, 1100], [0.058, 1500], [0.092, 1900]];
      droplets.forEach(([offset, freq], index) => {
        bubbleVoice(ctx, t + offset, { from: freq, to: freq * 1.34, duration: 0.026, type: "sine", level: (0.11 - index * 0.02) * gainScale });
      });
    }
  } catch { /* звук не критичен */ }
  /* v5.42: вибрация подчиняется plannerPopVibrate (тихий режим, сон, тактильность). */
  if (canVibrate) { try { globalThis.navigator?.vibrate?.(15); } catch { /* вибрация не критична */ } }
}
function popSound(target) { return playWaterPopSound(target); }

function prefersReducedMotion() {
  try { return Boolean(globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches); } catch { return false; }
}

const POP_MS = 300;

/* v5.9 (NEW-03): тап открывает дело, удержание 3 секунд лопает пузырёк. */
export const HOLD_POP_MS = 3000;
export const HOLD_CANCEL_PX = 12;
export const HOLD_VIBRATION = Object.freeze([18, 28, 26]);
export function plannerHoldProgress(elapsedMs) {
  const value = Number(elapsedMs);
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(1, value / HOLD_POP_MS);
}
/* Чистое решение: что делать с жестом. "hold" — ждём; "pop" — выполнить; "cancel" — сорвано сдвигом; "tap" — отпустили раньше (открыть дело). */
export function plannerHoldDecision({ elapsed = 0, dragPx = 0, released = false } = {}) {
  if (Number(dragPx) > HOLD_CANCEL_PX) return "cancel";
  if (Number(elapsed) >= HOLD_POP_MS) return "pop";
  return released ? "tap" : "hold";
}

/* v5.21: единый контур формы для 3-секундного удержания.
   pathLength="100" делает прогресс одинаковым для круга, квадрата и треугольника. */
export function plannerShapePerimeter(shape = "circle") {
  if (shape === "triangle") return "M 50 6 L 94 90 Q 96 96 90 96 H 10 Q 4 96 6 90 Z";
  if (shape === "square") return "M 50 5 H 90 Q 96 5 96 11 V 89 Q 96 95 90 95 H 10 Q 4 95 4 89 V 11 Q 4 5 10 5 Z";
  return "M 50 4 A 46 46 0 1 1 49.99 4 Z";
}

function holdPerimeterSvg(shape) {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "planner-hold-perimeter");
  svg.setAttribute("data-hold-perimeter", shape || "circle");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  const track = document.createElementNS(NS, "path");
  track.setAttribute("class", "planner-hold-track");
  track.setAttribute("d", plannerShapePerimeter(shape));
  track.setAttribute("pathLength", "100");
  const arc = document.createElementNS(NS, "path");
  arc.setAttribute("class", "planner-hold-arc");
  arc.setAttribute("d", plannerShapePerimeter(shape));
  arc.setAttribute("pathLength", "100");
  arc.setAttribute("stroke-dasharray", "100");
  arc.setAttribute("stroke-dashoffset", "100");
  arc.setAttribute("fill", "none");
  svg.append(track, arc);
  svg.__arc = arc;
  return svg;
}

function attachShapeHold(button, { shape = "circle", onPop, onTap, enabled = true } = {}) {
  let hold = null;
  let suppressClick = false;
  let pointerSeen = false;
  let tapCandidate = false;
  let raf = 0;
  let pulse = null;
  const clear = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    try { pulse?.cancel?.(); } catch { /* Web Animations необязательны */ }
    pulse = null;
    button.classList.remove("is-holding");
    button.querySelector(".planner-hold-perimeter")?.remove();
  };
  const cancel = () => {
    if (!hold) return;
    if (hold.timer) clearTimeout(hold.timer);
    hold = null;
    clear();
  };
  const complete = () => {
    if (!hold) return;
    hold = null;
    clear();
    suppressClick = true;
    tapCandidate = false;
    setTimeout(() => { suppressClick = false; }, 650);
    let outcome = null;
    try { outcome = onPop?.(); } catch { /* выполнение важнее анимации */ }
    if (outcome && typeof outcome === "object" && outcome.preventPop) return;
    button.classList.add("is-popping");
    try { popSound(button); } catch { /* звук необязателен */ }
    if (!prefersReducedMotion()) burst(button);
  };
  if (enabled) {
    button.addEventListener("contextmenu", event => event.preventDefault());
    button.addEventListener("pointerdown", event => {
      if (event.button != null && event.button > 0) return;
      if (button.classList.contains("is-popping")) return;
      /* v5.53: на касании не блокируем нативный вертикальный скролл. */
      const touchPointer = event.pointerType === "touch" || event.pointerType === "pen";
      if (!touchPointer) event.preventDefault();
      pointerSeen = true;
      tapCandidate = false;
      cancel();
      const ring = holdPerimeterSvg(shape);
      button.append(ring);
      button.classList.add("is-holding");
      if (!prefersReducedMotion()) {
        /* v5.81: пульс на внутреннем слое — transform кнопки занят физикой (translate3d). */
        const face = button.querySelector(".planner-sphere-orb, .planner-prism-svg") || button;
        try { pulse = face.animate([{ transform: "scale(1)" }, { transform: "scale(1.035)" }, { transform: "scale(1)" }], { duration: 900, iterations: Infinity, easing: "ease-in-out" }); } catch { pulse = null; }
      }
      const startTs = performance.now();
      const arc = ring.__arc;
      const tick = now => {
        if (!hold) return;
        const elapsed = Math.max(0, Number(now) - startTs);
        const progress = Math.min(1, elapsed / HOLD_POP_MS);
        arc.setAttribute("stroke-dashoffset", String(100 - progress * 100));
        if (progress < 1) raf = requestAnimationFrame(tick);
      };
      hold = {
        x: event.clientX, y: event.clientY, start: Date.now(), startTs, ring, raf, touch: touchPointer,
        timer: setTimeout(complete, HOLD_POP_MS)
      };
      raf = requestAnimationFrame(tick);
    });
    button.addEventListener("pointermove", event => {
      if (!hold) return;
      const dx = event.clientX - hold.x, dy = event.clientY - hold.y;
      /* v5.53: явный вертикальный жест уступает нативной прокрутке сфер.
         v5.91: на касании любой сдвиг дальше 10px сразу снимает удержание. */
      if (hold.touch && ((Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 10) || Math.hypot(dx, dy) > 10)) {
        pointerSeen = true; tapCandidate = false; suppressClick = true;
        setTimeout(() => { suppressClick = false; }, 400);
        cancel();
        return;
      }
      const drag = Math.hypot(dx, dy);
      if (plannerHoldDecision({ elapsed: Date.now() - hold.start, dragPx: drag }) === "cancel") {
        pointerSeen = true; tapCandidate = false; suppressClick = true;
        setTimeout(() => { suppressClick = false; }, 400);
        cancel();
      }
    });
    const release = event => {
      if (!hold) return;
      const elapsed = Date.now() - hold.start;
      const drag = Math.hypot((event?.clientX ?? hold.x) - hold.x, (event?.clientY ?? hold.y) - hold.y);
      tapCandidate = elapsed < 350 && drag <= HOLD_CANCEL_PX;
      cancel();
    };
    button.addEventListener("pointerup", release);
    button.addEventListener("pointercancel", release);
    button.addEventListener("pointerleave", () => { if (hold) { tapCandidate = false; cancel(); } });
  }
  button.addEventListener("click", () => {
    if (suppressClick || button.classList.contains("is-popping")) return;
    if (!pointerSeen || tapCandidate) { tapCandidate = false; onTap?.(); }
  });
  return { cancel, complete };
}

/* v5.81: один requestAnimationFrame на поле; позиция только через translate3d.
   Цикл гаснет при уходе из модуля, pagehide и скрытой вкладке. env подменяется в тестах. */
let magneticCleanup = null;
const floatMemory = new Map();
export function startPlannerFloatField(field, { motion = true, reducedMotion = prefersReducedMotion(), memory = null, env = globalThis } = {}) {
  if (!field || typeof field.querySelectorAll !== "function") return null;
  const nodes = [...field.querySelectorAll("[data-shape]")];
  if (!nodes.length) return null;
  const doc = env.document, raf_ = callback => env.requestAnimationFrame(callback), caf_ = id => env.cancelAnimationFrame?.(id);
  field.classList.add("is-magnetic");
  field.style.height = "";
  field.style.minHeight = "";
  const moving = motion !== false && !reducedMotion && typeof env.requestAnimationFrame === "function";
  field.classList.toggle("is-still", !moving);
  const sizes = nodes.map(node => {
    const w = Math.max(46, node.offsetWidth || 112), h = Math.max(46, node.offsetHeight || 112);
    const shape = node.dataset?.shape;
    /* квадрат привычки и треугольник Roadmap выступают за вписанный круг */
    const r = Math.max(w, h) * (shape === "square" ? 0.58 : shape === "triangle" ? 0.55 : 0.5);
    const key = String(node.dataset?.taskId || node.dataset?.habitId || node.dataset?.focusTitle || node.getAttribute?.("aria-label") || "");
    return { node, w, h, r, key };
  });
  const measure = () => ({ width: Math.max(200, field.clientWidth || 320), minHeight: Math.max(240, field.clientHeight || 360) });
  let { width, minHeight } = measure();
  const place = seeds => plannerFloatLayout(sizes.map(item => item.r), { width, minHeight, seeds, padding: PLANNER_FIELD_SPACING, gap: PLANNER_FIELD_SPACING + 0.5 });
  let layout = place(sizes.map(item => memory?.get(item.key) || null));
  let items = layout.items;
  const render = () => {
    for (let i = 0; i < items.length; i += 1) {
      const { node, w, h, key } = sizes[i];
      node.style.transform = `translate3d(${(items[i].x - w / 2).toFixed(2)}px, ${(items[i].y - h / 2).toFixed(2)}px, 0)`;
      memory?.set(key, { x: items[i].x, y: items[i].y, vx: items[i].vx, vy: items[i].vy });
    }
  };
  const applyHeight = () => {
    field.style.height = Math.ceil(layout.height) + "px";
    field.style.minHeight = Math.ceil(layout.height) + "px";
  };
  for (const { node } of sizes) { node.style.position = "absolute"; node.style.left = "0"; node.style.top = "0"; node.style.margin = "0"; }
  applyHeight();
  render();

  /* Пауза отдельной сферы: курсор, палец или фокус — чтобы спокойно читать и удерживать. */
  const offs = [];
  const listen = (target, type, handler, options) => {
    if (!target?.addEventListener) return;
    target.addEventListener(type, handler, options);
    offs.push(() => target.removeEventListener(type, handler, options));
  };
  sizes.forEach(({ node }, index) => {
    const reasons = new Set();
    const set = (reason, on) => () => {
      if (on) reasons.add(reason); else reasons.delete(reason);
      items[index].paused = reasons.size > 0;
    };
    listen(node, "pointerenter", set("hover", true));
    listen(node, "pointerleave", () => { set("hover", false)(); set("press", false)(); });
    listen(node, "pointerdown", set("press", true), { capture: true });
    listen(node, "pointerup", set("press", false), { capture: true });
    listen(node, "pointercancel", set("press", false), { capture: true });
    listen(node, "focus", set("focus", true));
    listen(node, "blur", set("focus", false));
  });

  let raf = 0, last = 0, live = true;
  const tick = now => {
    raf = 0;
    if (!live || doc?.hidden) return;
    if (field.isConnected !== false) {
      const dt = last ? (now - last) / 1000 : 1 / 60;
      items = plannerFloatStep(items, layout, dt, { time: now, padding: layout.padding, gap: layout.gap }).items;
      render();
    }
    last = now;
    raf = raf_(tick);
  };
  const resume = () => { if (live && moving && !raf && !doc?.hidden) { last = 0; raf = raf_(tick); } };
  const halt = () => { if (raf) caf_(raf); raf = 0; };
  listen(doc, "visibilitychange", () => { if (doc.hidden) halt(); else resume(); });
  listen(env, "pagehide", halt);
  listen(env, "pageshow", resume);
  listen(env, "resize", () => {
    const next = measure().width;
    if (Math.abs(next - width) < 2) return;
    width = next;
    layout = place(items.map(item => ({ x: item.x, y: item.y, vx: item.vx, vy: item.vy })));
    const paused = items.map(item => item.paused);
    items = layout.items.map((item, i) => ({ ...item, paused: paused[i] }));
    applyHeight();
    render();
  }, { passive: true });
  resume();
  return {
    moving,
    running: () => Boolean(raf),
    items: () => items,
    stop() {
      live = false;
      halt();
      for (const off of offs.splice(0)) off();
      field.classList.remove("is-magnetic");
    }
  };
}

/* Разрыв: кольцо-волна (≈2×) + 12 капель радиально; только transform/opacity. */
function burst(button) {
  const box = el("span", { class: "planner-burst", "aria-hidden": "true" });
  box.append(el("span", { class: "planner-burst-ring" }));
  const radius = (button.offsetWidth || 112) / 2, count = 12;
  for (let i = 0; i < count; i += 1) {
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
    const dist = radius * (1.05 + Math.random() * 0.55);
    const drop = el("span", { class: "planner-burst-drop" });
    drop.style.setProperty("--tx", Math.round(Math.cos(angle) * dist) + "px");
    drop.style.setProperty("--ty", Math.round(Math.sin(angle) * dist) + "px");
    box.append(drop);
  }
  button.append(box);
}

export async function mount(container, ctx = {}) {
  unmount();
  const root = el("div", { class: "planner-root", "data-testid": "planner-root" });
  let prefs=normalizeModulePrefs("planner",readPreference("hub_planner_prefs_v1"));
  applyModulePrefs("planner",prefs,root);
  let todayIso = plannerTodayISO();
  let tasks = await readPlannerTasks();
  let cursorISO = todayIso;
  let selectedISO = todayIso;
  let view = "spheres";
  let calYear = new Date().getFullYear();
  let calMonth = new Date().getMonth() + 1;
  let editing = null;

  /* v5.24: rolloverMode "ask" показывает мягкий выбор, "auto" переносит сразу. */
  const dismissedRollover = new Set();
  const rolloverCandidates = (today = plannerTodayISO()) => {
    const rolled = rolloverOverdueTasks(tasks, today);
    return rolled.moved.map(entry => {
      const source = tasks.find(item => item && item.id === entry.id);
      const moved = rolled.tasks.find(item => item && item.id === entry.id);
      return source ? { source, moved, from: entry.from } : null;
    }).filter(Boolean).filter(entry => !dismissedRollover.has(entry.source.id));
  };
  const applyRollover = async (entries, { silent = false } = {}) => {
    if (!Array.isArray(entries) || !entries.length) return false;
    const byId = new Map(entries.map(entry => [entry.source.id, entry.moved]));
    tasks = tasks.map(item => byId.get(item?.id) || item);
    /* v5.42 (AUDIT-W2): пишем последовательно — параллельные записи затирали
       PLANNER_MIRROR_LS и теряли часть перенесённых дел. */
    for (const entry of entries) {
      const moved = byId.get(entry.source.id);
      if (moved) await writePlannerTask(moved);
      dismissedRollover.delete(entry.source.id);
    }
    try {
      const api = globalThis.__monolithCloud;
      if (api && typeof api.requestSync === "function") api.requestSync("planner");
    } catch { /* облако недоступно */ }
    if (!silent) rerender();
    return true;
  };
  const rolloverNow = (today = plannerTodayISO()) => {
    const entries = rolloverCandidates(today);
    if (!entries.length) return false;
    if (prefs.rolloverMode === "auto") return applyRollover(entries, { silent: true });
    return false;
  };
  rolloverNow(todayIso);

  /* v5.64: «Со вчера на сегодня · N» — только для реальных прошлых хвостов.
     Кнопки «На завтра» в дне больше нет: сегодняшний экран не подталкивает откладывать. */
  function pullOverdueButton() {
    const result = pullOverdueTasksToToday(tasks, todayIso);
    if (!result.movedCount) return null;
    const button = el("button", {
      type: "button",
      class: "planner-pull-today",
      "data-testid": "planner-pull-today",
      text: `Со вчера на сегодня · ${result.movedCount}`,
      "aria-label": `Перенести незакрытые прошлые дела на сегодня: ${result.movedCount}`
    });
    button.addEventListener("click", () => {
      const planned = pullOverdueTasksToToday(tasks, todayIso);
      if (!planned.movedCount) return;
      const before = new Map((Array.isArray(tasks) ? tasks : []).map(task => [task?.id, task]));
      tasks = planned.tasks;
      const writes = planned.movedIds
        .map(id => tasks.find(task => task?.id === id))
        .filter(Boolean)
        .map(task => writePlannerTask(task));
      void Promise.all(writes).then(() => {
        try {
          const api = globalThis.__monolithCloud;
          if (api && typeof api.requestSync === "function") api.requestSync("planner");
        } catch { /* облако недоступно */ }
        rerender();
        showToast({
          message: `Перенесено на сегодня: ${planned.movedCount}`,
          testid: "planner-pull-toast",
          actions: [{
            label: "Отменить",
            run: () => {
              const originals = planned.movedIds.map(id => before.get(id)).filter(Boolean);
              tasks = tasks.map(task => (planned.movedIds.includes(task?.id) ? before.get(task.id) : task));
              void Promise.all(originals.map(task => writePlannerTask(task))).then(() => {
                try { globalThis.__monolithCloud?.requestSync?.("planner"); } catch { /* облако недоступно */ }
                rerender();
                showToast({ message: "Перенос отменён", testid: "planner-pull-undo-toast" });
              });
            }
          }]
        });
      });
    });
    return button;
  }

  /* v5.62: тихая полоска близких счетов. Данные читаем только из подсказки
     Расходов, без статических импортов модулей. */
  const PLANNER_DUE_BILLS_LS = "hub_due_bills_hint_v1";
  function readDueBillsHint() {
    try {
      const parsed = JSON.parse(localStorage.getItem(PLANNER_DUE_BILLS_LS) || "[]");
      return Array.isArray(parsed) ? parsed.filter(bill => bill && bill.id) : [];
    } catch { return []; }
  }
  function dropDueBillHint(id) {
    try {
      const rest = readDueBillsHint().filter(bill => String(bill.id) !== String(id));
      localStorage.setItem(PLANNER_DUE_BILLS_LS, JSON.stringify(rest));
    } catch { /* приватный режим */ }
  }
  function dueBillsStrip() {
    const bills = readDueBillsHint();
    if (!bills.length) return null;
    const strip = el("section", { class: "planner-bills", "data-testid": "planner-bills", "aria-label": "Близкие счета" });
    for (const bill of bills.slice(0, 2)) {
      const row = el("div", { class: "planner-bill-row" });
      const when = bill.daysUntil < 0 ? `просрочен на ${Math.abs(bill.daysUntil)} дн.`
        : bill.daysUntil === 0 ? "сегодня" : `через ${bill.daysUntil} дн.`;
      const amount = `${formatPlannerBillAmount(bill.amount)} ${bill.currency || ""}`.trim();
      row.append(el("span", { class: "planner-bill-text", text: `Счёт ${when}: ${bill.title} · ${amount}` }));
      const pay = el("button", { type: "button", class: "planner-bill-pay", text: "Оплачено", "data-testid": "planner-bill-pay" });
      pay.addEventListener("click", () => {
        pay.disabled = true;
        void import("./expenses.js")
          .then(mod => (typeof mod.payRegularBillFromHint === "function" ? mod.payRegularBillFromHint(bill) : null))
          .then(result => {
            if (!result || result.ok === false) { pay.disabled = false; showToast({ message: "Не удалось записать платёж", testid: "planner-bill-toast" }); return; }
            dropDueBillHint(bill.id);
            rerender();
            showToast({ message: `Записано: ${bill.title}`, testid: "planner-bill-toast" });
          })
          .catch(() => { pay.disabled = false; showToast({ message: "Не удалось записать платёж", testid: "planner-bill-toast" }); });
      });
      row.append(pay);
      strip.append(row);
    }
    return strip;
  }
  function formatPlannerBillAmount(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return "";
    const rounded = Math.round(number * 100) / 100;
    const [whole, cents] = String(rounded).split(".");
    const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
    return cents ? `${grouped},${cents}` : grouped;
  }

  function rolloverCard() {
    if (prefs.rolloverMode !== "ask") return null;
    const entries = rolloverCandidates(todayIso);
    if (!entries.length) return null;
    const card = el("section", { class: "planner-rollover", "data-testid": "planner-rollover-ask", "aria-label": "Невыполненные дела" });
    const head = el("div", { class: "planner-rollover-head" });
    head.append(el("strong", { text: "Невыполненные дела (" + entries.length + ")" }));
    const all = el("button", { type: "button", class: "planner-rollover-all", text: "Перенести все" });
    all.addEventListener("click", () => applyRollover(entries));
    head.append(all);
    card.append(head);
    for (const entry of entries) {
      const row = el("div", { class: "planner-rollover-row" });
      const originBadge = formatRolloverBadge(entry.from, todayIso);
      const originLabel = originBadge ? originBadge.replace("Перенесено · ", "") : entry.from;
      const main = el("div", { class: "planner-rollover-main" });
      main.append(el("span", { class: "planner-rollover-title", text: entry.source.title || "Дело" }), el("span", { class: "planner-rollover-from", text: originLabel }));
      const actions = el("div", { class: "planner-rollover-actions" });
      const today = el("button", { type: "button", class: "planner-rollover-today", text: "На сегодня" });
      today.addEventListener("click", () => applyRollover([entry]));
      const cancel = el("button", { type: "button", class: "planner-rollover-cancel", text: "Скрыть", title: "Убрать из предложения на сегодня" });
      cancel.addEventListener("click", () => { dismissedRollover.add(entry.source.id); rerender(); });
      actions.append(today, cancel);
      row.append(main, actions);
      card.append(row);
    }
    return card;
  }

  /* ---------- v5.10: живые данные привычек, подписок и сроков Сейфа ---------- */
  const habitCache = new Map();
  const habitAt = new Map();
  const habitPending = new Set();
  const subsLabelCache = new Map();
  let quietRoadmap = null;
  let subsRemind = null;
  let subsPending = false;

  function habitsFor(iso) {
    const cached = habitCache.get(iso);
    if (!cached || Date.now() - (habitAt.get(iso) || 0) > 5000) ensureHabits(iso, Boolean(cached));
    return cached || [];
  }

  function ensureHabits(iso, refresh = false) {
    if (habitPending.has(iso)) return;
    if (habitCache.has(iso) && !refresh) return;
    habitPending.add(iso);
    void readPlannerLinkedHabits(iso).then((list) => {
      habitPending.delete(iso);
      const next = Array.isArray(list) ? list : [];
      const prev = habitCache.get(iso) || null;
      habitCache.set(iso, next);
      habitAt.set(iso, Date.now());
      if (JSON.stringify(prev) !== JSON.stringify(next)) rerender();
    }).catch(() => { habitPending.delete(iso); habitCache.set(iso, []); habitAt.set(iso, Date.now()); });
  }

  function dropHabitCache(iso) {
    habitCache.delete(iso);
    habitAt.delete(iso);
  }

  /* v5.10 (ECO-02): Roadmap остаётся источником правды — Планнер только показывает тихий якорь. */
  function roadmapAnchorFor(iso) {
    try {
      let flag = "1";
      try { flag = localStorage.getItem(ROADMAP_PLANNER_LS); } catch { flag = "1"; }
      if (String(flag ?? "1") === "0") return null;
      if (!quietRoadmap) quietRoadmap = readRoadmapForProjection();
      return roadmapQueuePlannerTasks(quietRoadmap, iso, { paceMode: quietRoadmap?.paceMode, todayIso: plannerTodayISO() });
    } catch { return null; }
  }

  /* v5.10 (ECO-04): подсказка Сейфа — только по датам, без названий документов. */
  function vaultHints() {
    try {
      const raw = JSON.parse(localStorage.getItem(PLANNER_VAULT_HINTS_LS) || "[]");
      return Array.isArray(raw) ? raw : [];
    } catch { return []; }
  }

  function vaultDue() {
    return plannerVaultExpiryDue(vaultHints(), plannerTodayISO());
  }

  function subsFor(iso) {
    if (!subsRemind) { ensureSubs(); return []; }
    if (subsLabelCache.has(iso)) return subsLabelCache.get(iso);
    let list = [];
    try { list = subsRemind(iso); } catch { list = []; }
    const safe = Array.isArray(list) ? list : [];
    subsLabelCache.set(iso, safe);
    return safe;
  }

  function ensureSubs() {
    if (subsPending || subsRemind) return;
    subsPending = true;
    void import("./expenses.js").then(async (module) => {
      const subs = typeof module.readLocalSubscriptions === "function" ? await module.readLocalSubscriptions() : [];
      if (typeof module.subscriptionRemindersForDate === "function") subsRemind = (iso) => module.subscriptionRemindersForDate(subs, iso);
      subsPending = false;
      if (subsRemind) rerender();
    }).catch(() => { subsPending = false; });
  }

  async function toggleHabitProjection(projection) {
    const next = !projection.done;
    const ok = await setHabitDoneForDate(projection, projection.date, next);
    if (!ok) return;
    try { globalThis.dispatchEvent?.(new CustomEvent("hub:activity", { detail: { type: "planner" } })); } catch { /* шина */ }
    try { globalThis.__monolithCloud?.requestSync?.("habits"); } catch { /* облако недоступно */ }
    dropHabitCache(projection.date);
    rerender();
  }

  function habitStepPulse(button) {
    if (!button?.classList) return;
    button.classList.remove("is-stepping");
    void button.offsetWidth;
    button.classList.add("is-stepping");
    setTimeout(() => button.classList.remove("is-stepping"), 260);
    /* v5.42 (AUDIT-W2): тактильный шаг уважает тихий режим и сон. */
    if (plannerPopVibrate(readPopContext())) { try { globalThis.navigator?.vibrate?.(8); } catch { /* вибрация недоступна */ } }
  }

  async function stepHabitProjection(projection, { announce = false } = {}) {
    const step = stepHabitProgress(projection.count, projection.goal);
    const ok = await setHabitCountForDate(projection, projection.date, step.count);
    if (!ok) return null;
    /* Оптимистично обновляем кэш: квадрат не исчезает между шагами 0/2 → 1/2. */
    const cached = habitCache.get(projection.date);
    if (Array.isArray(cached)) {
      habitCache.set(projection.date, cached.map(item => item.id === projection.id
        ? { ...item, count: step.count, done: step.done }
        : item));
    }
    habitAt.set(projection.date, Date.now());
    rerender();
    ensureHabits(projection.date, true);
    if (announce && step.stepped && !step.done) {
      showToast({ message: `${projection.title} · ${step.count}/${projection.goal}`, testid: "planner-habit-step", ms: 1600 });
    }
    return step;
  }

  function openHabitDialog(projection) {
    const dialog = el("dialog", { class: "planner-dialog", "aria-label": "Привычка в Планнере" });
    const form = el("div", { class: "planner-form" });
    const head = el("div", { class: "planner-dialog-head" });
    const close = iconButton("close", "Закрыть");
    close.addEventListener("click", () => dialog.close());
    head.append(el("h2", { text: projection.title }), close);
    const meta = el("p", {
      class: "planner-habit-dialog-meta",
      text: `${projection.tag}${projection.time ? " · " + projection.time : ""} · ${projection.count}/${projection.goal}`
    });
    const actions = el("div", { class: "planner-dialog-actions" });
    const nextStep = stepHabitProgress(projection.count, projection.goal);
    let completeLabel = "Сбросить отметку";
    if (!projection.done && projection.count < projection.goal) {
      completeLabel = nextStep.done
        ? `Завершить (${projection.goal}/${projection.goal})`
        : `Отметить (+1 · ${nextStep.count}/${projection.goal})`;
    }
    const complete = el("button", { type: "button", class: "planner-primary", "data-testid": "planner-habit-toggle", text: completeLabel });
    complete.addEventListener("click", () => { dialog.close(); void stepHabitProjection(projection, { announce: true }); });
    const openHabits = el("button", { type: "button", class: "planner-secondary", "data-testid": "planner-habit-open", text: "Открыть в Привычках" });
    openHabits.addEventListener("click", () => { dialog.close(); openModule("habits"); });
    actions.append(complete, openHabits);
    form.append(head, meta, actions);
    dialog.append(form);
    dialog.addEventListener("close", () => dialog.remove());
    root.append(dialog);
    dialog.showModal();
  }

  /* v5.21: привычка — матовый скруглённый квадрат (rx=24), а не круг. */
  function habitBubble(projection) {
    const button = el("button", {
      type: "button",
      class: "planner-sphere is-habit" + (projection.done ? " is-done" : ""),
      "data-habit-id": projection.habitId,
      "data-testid": "planner-habit-bubble",
      "data-shape": "square",
      "data-cat": PLANNER_CAT[projection.tag] || "personal",
      "data-partial": String(projection.count > 0 && projection.count < projection.goal),
      "aria-label": (projection.done ? "Привычка выполнена: " : "Привычка: ") + projection.title + ". Удерживайте 3 секунды, чтобы отметить шаг"
    });
    /* v5.94 (7): привычки получают цвет из своей палитры, явный выбор не перебиваем. */
    const habitColor = plannerColorForHabit(projection);
    button.style.setProperty("--pl-c", habitColor);
    button.style.setProperty("--habit-color", habitColor);
    const orb = el("span", { class: "planner-sphere-orb" });
    const body = el("span", { class: "planner-sphere-body" });
    body.append(el("span", { class: "planner-sphere-title", text: projection.title }));
    if (projection.time) body.append(el("span", { class: "planner-sphere-time", text: projection.time }));
    body.append(el("span", { class: "planner-habit-count", text: `${projection.count}/${projection.goal}` }));
    if (projection.carriedOverFrom) {
      const carried = projection.carriedOverFrom === plannerAddDays(todayIso, -1)
        ? "со вчера"
        : "с " + shortRolloverDate(projection.carriedOverFrom);
      if (carried.trim()) body.append(el("span", { class: "planner-sphere-rollover", text: carried }));
    }
    const badge = el("span", { class: "planner-habit-badge", "aria-hidden": "true" });
    orb.append(body, badge);
    button.append(orb);
    attachShapeHold(button, {
      shape: "square",
      enabled: !projection.done,
      onTap: () => openHabitDialog(projection),
      onPop: () => {
        const step = stepHabitProgress(projection.count, projection.goal);
        if (!step.done) {
          /* Промежуточный шаг: тихий импульс, квадрат остаётся на «Сферах». */
          habitStepPulse(button);
          void stepHabitProjection(projection, { announce: true });
          return { preventPop: true };
        }
        button.style.setProperty("--pl-c", "var(--habit-color, var(--accent))");
        setTimeout(() => {
          button.classList.remove("is-popping");
          void stepHabitProjection(projection, { announce: true });
        }, prefersReducedMotion() ? 40 : POP_MS);
      }
    });
    return button;
  }

  function habitListRow(projection) {
    const partial = projection.count > 0 && projection.count < projection.goal;
    const row = el("div", {
      class: "planner-row planner-habit-row",
      dataset: { done: String(projection.done), partial: String(partial) }
    });
    const check = el("button", {
      type: "button", class: "planner-check", role: "checkbox",
      "aria-checked": String(projection.done), "aria-label": "Отметить привычку: " + projection.title,
      "data-testid": "planner-habit-check", "data-progress": `${projection.count}/${projection.goal}`
    });
    check.addEventListener("click", () => { void stepHabitProjection(projection); });
    const body = el("button", { type: "button", class: "planner-row-body" });
    body.append(el("span", { class: "planner-row-title", text: projection.title }));
    const meta = el("span", { class: "planner-row-meta" });
    if (projection.time) meta.append(el("span", { text: projection.time }));
    if (projection.carriedOverFrom) {
      const badgeText = formatRolloverBadge(projection.carriedOverFrom, todayIso);
      if (badgeText) meta.append(el("span", { class: "planner-rollover-badge", text: badgeText }));
    }
    meta.append(el("span", { text: projection.tag }), el("span", { text: `${projection.count}/${projection.goal}` }));
    body.append(meta);
    body.addEventListener("click", () => openHabitDialog(projection));
    row.append(check, body);
    return row;
  }

  /* v5.15: день Roadmap — мягкие треугольные призмы внутри поля сфер.
     Чистый SVG, без HTML-строк и внешних картинок; текст лежит ниже вершины. */
  function roadmapPrism(task, pair = false, index = 0) {
    const button = el("button", {
      type: "button",
      class: "planner-prism" + (pair ? " is-pair" : "") + (task.done ? " is-done" : ""),
      "data-testid": "planner-roadmap-prism",
      "data-shape": "triangle",
      "data-done": String(Boolean(task.done)),
      "data-legacy-testid": "planner-roadmap-anchor",
      "data-focus-title": String(task.title || ""),
      "aria-label": `${task.title}: ${task.done ? "готово" : "открыть в Roadmap. Удерживайте 3 секунды, чтобы выполнить"}`
    });
    const SVG = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("class", "planner-prism-svg");
    svg.setAttribute("viewBox", "0 0 140 132");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    const defs = document.createElementNS(SVG, "defs");
    const gradient = document.createElementNS(SVG, "linearGradient");
    const gid = `plannerPrismGrad${Date.now().toString(36)}${index}`;
    gradient.setAttribute("id", gid);
    gradient.setAttribute("x1", "0");
    gradient.setAttribute("y1", "0");
    gradient.setAttribute("x2", "0.72");
    gradient.setAttribute("y2", "1");
    const pastel = plannerPastelFor(task.id || task.title);
    button.style.setProperty("--pl-c", pastel);
    const stops = [
      ["0", "planner-prism-stop-top", "#FBF8F1"],
      [".5", "planner-prism-stop-mid", pastel],
      ["1", "planner-prism-stop-base", `color-mix(in srgb, ${pastel} 78%, #8d7b61)`]
    ];
    for (const [offset, cls, color] of stops) {
      const stop = document.createElementNS(SVG, "stop");
      stop.setAttribute("offset", offset);
      stop.setAttribute("class", cls);
      stop.setAttribute("style", `stop-color:${color}`);
      gradient.append(stop);
    }
    defs.append(gradient);
    const shape = document.createElementNS(SVG, "path");
    shape.setAttribute("class", "planner-prism-shape");
    shape.setAttribute("d", "M70 9 C76 9 81 12 85 19 L128 95 C133 104 127 118 116 121 L24 121 C13 118 7 104 12 95 L55 19 C59 12 64 9 70 9 Z");
    shape.setAttribute("fill", `url(#${gid})`);
    shape.setAttribute("style", `stroke:color-mix(in srgb, ${pastel} 55%, #8d7b61)`);
    const sheen = document.createElementNS(SVG, "path");
    sheen.setAttribute("class", "planner-prism-sheen");
    sheen.setAttribute("d", "M61 19 C68 14 78 17 81 24 C71 26 62 32 54 44 C52 34 55 25 61 19 Z");
    svg.append(defs, shape, sheen);
    if (task.done) {
      const badge = document.createElementNS(SVG, "g");
      badge.setAttribute("class", "planner-prism-check");
      const disc = document.createElementNS(SVG, "circle");
      disc.setAttribute("cx", "70");
      disc.setAttribute("cy", "108");
      disc.setAttribute("r", "9");
      const tick = document.createElementNS(SVG, "path");
      tick.setAttribute("d", "M65.8 108.2 L68.8 111.1 L74.4 105.2");
      badge.append(disc, tick);
      svg.append(badge);
    }
    const body = el("span", { class: "planner-prism-text" });
    body.append(
      el("span", { class: "planner-prism-kicker", text: "IELTS" }),
      el("span", { class: "planner-prism-title", text: task.title })
    );
    button.append(svg, body);
    attachShapeHold(button, {
      shape: "triangle",
      enabled: !task.done,
      onTap: () => openModule("roadmap"),
      onPop: () => {
        if (!completeRoadmapTask(task)) ctx.notify?.("Не удалось сохранить: не хватает места в хранилище браузера");
        /* v5.42 (AUDIT-W2): кэш Roadmap сбрасываем сразу — иначе лопнувшая
           призма воскресает на следующей перерисовке. */
        quietRoadmap = null;
        setTimeout(() => { try { rerender(); } catch { /* экран уже закрыт */ } }, prefersReducedMotion() ? 40 : POP_MS);
      }
    });
    return button;
  }

  function roadmapPrisms(day) {
    const plan = roadmapPrismPlan(day?.tasks?.length || 0);
    if (!day || !plan.count) return [];
    return day.tasks.slice(0, plan.count).map((task, index) => roadmapPrism(task, plan.count === 2, index));
  }

  /* Тихие строки дня: виджет Roadmap, долг по подписке, срок Сейфа. Никаких счётчиков и вины. */
  function quietRows(iso) {
    const rows = [];
    for (const reminder of subsFor(iso)) {
      const label = plannerSubscriptionLabel(reminder);
      if (!label) continue;
      const row = el("button", { type: "button", class: "planner-quiet-row is-sub", "data-testid": "planner-sub-reminder", text: label });
      row.addEventListener("click", () => openModule("expenses"));
      rows.push(row);
    }
    if (vaultDue()) {
      const row = el("button", { type: "button", class: "planner-quiet-row is-vault", "data-testid": "planner-vault-hint", text: PLANNER_VAULT_ROW_LABEL + " →" });
      row.addEventListener("click", () => openModule("vault"));
      rows.push(row);
    }
    if (!rows.length) return null;
    const wrap = el("div", { class: "planner-quiet", "aria-label": "Тихие напоминания" });
    for (const row of rows) wrap.append(row);
    return wrap;
  }

  const rerender = () => { if (mounted) paint(); };
  const save = async (task) => {
    const clean = normalizePlannerTask({ ...task, updatedAt: Date.now() });
    if (!clean) return;
    /* v5.24: второй тап/второй submit не создаёт дело-близнеца. */
    const duplicate = findPlannerDuplicate(tasks, clean);
    if (duplicate) { rerender(); return duplicate; }
    tasks = dedupePlannerTasks([...tasks.filter((item) => item.id !== clean.id), clean]);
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
    if (next.done) {
      /* v5.42 (AUDIT-W2): единственный звук завершения — водяной поп,
         дублирующий сырой осциллятор 660 Гц убран. */
      if (prefs.completionSound) {
        try { playWaterPopSound(null, { completionSound: true }); } catch { /* optional sound */ }
      }
      try { globalThis.dispatchEvent?.(new CustomEvent("hub:activity", { detail: { type: "planner" } })); } catch { /* шина */ }
      /* v5.10 (ECO-03): закрытая «Покупка» предлагает записать расход — Undo остаётся рядом. */
      if (String(task.tag || "") === PLANNER_PURCHASE_TAG) showPurchaseToast(task);
    }
  };

  let undoTimer = 0;
  function clearToast() {
    root.querySelector(".planner-undo-toast")?.remove();
    clearTimeout(undoTimer);
  }

  /* Один тост на экране: тихое сообщение + до двух действий в ряд. */
  function showToast({ message, testid = "planner-undo-toast", ms = 5000, actions = [] }) {
    clearToast();
    const toastEl = el("div", {
      class: "planner-undo-toast" + (actions.length > 1 ? " is-action" : ""),
      role: "status",
      "data-testid": testid
    }, el("span", { class: "planner-toast-text", text: message }));
    if (actions.length) {
      const row = el("div", { class: "planner-toast-actions" });
      for (const action of actions) {
        const btn = el("button", { type: "button", class: "planner-undo-btn" + (action.primary ? " is-primary" : ""), text: action.label });
        if (action.testid) btn.setAttribute("data-testid", action.testid);
        btn.addEventListener("click", () => { clearToast(); if (typeof action.run === "function") action.run(); });
        row.append(btn);
      }
      toastEl.append(row);
    }
    root.append(toastEl);
    undoTimer = setTimeout(() => toastEl.remove(), ms);
  }

  function showUndoToast(message, undo, label = "Отменить") {
    showToast({ message, actions: [{ label, run: undo }] });
  }

  /* v5.10 (ECO-03): «Записать» ведёт в Расходы, «Отменить» возвращает дело — обе кнопки живы. */
  function showPurchaseToast(task) {
    showToast({
      message: "Покупка закрыта · Записать в Расходы?",
      testid: "planner-purchase-toast",
      ms: 4500,
      actions: [
        { label: "Записать", primary: true, testid: "planner-to-expenses", run: () => openExpensesFromTask(task) },
        { label: "Отменить", run: () => toggleDone({ ...task, done: true }) }
      ]
    });
  }

  function openModule(moduleId) {
    try { document.dispatchEvent(new CustomEvent("ear:openmodule", { detail: { moduleId } })); } catch { /* шина недоступна */ }
  }

  function openExpensesFromTask(task) {
    const prefill = purchaseExpensePrefill(task, plannerTodayISO());
    if (prefill) {
      try { localStorage.setItem(PLANNER_EXPENSES_PREFILL_LS, JSON.stringify({ ...prefill, at: Date.now() })); } catch { /* приватный режим */ }
    }
    openModule("expenses");
  }

  /* v5.10 (ECO-04): если предзаполнение не забрали за 10 минут — не мешает следующему разу. */
  function dropStaleExpensesPrefill() {
    try {
      const raw = JSON.parse(localStorage.getItem(PLANNER_EXPENSES_PREFILL_LS) || "null");
      if (raw && Number(raw.at) && Date.now() - Number(raw.at) > 600000) localStorage.removeItem(PLANNER_EXPENSES_PREFILL_LS);
    } catch { /* приватный режим */ }
  }

  const removeTask = (item, { undo = false } = {}) => {
    if (item.source === "habit") return;
    if (item.source === "roadmap" || item.habitId || item.habit || item.roadmapId || item.roadmap || item.kind === "habit" || item.kind === "roadmap") return;
    const task = item;
    const now = Date.now();
    const trashed = addTrashItem({
      kind: "task",
      title: task.title,
      meta: [task.date || "Без даты", task.tag || ""].filter(Boolean).join(" · "),
      payload: task
    });
    const next = { ...task, deleted: true, deletedAt: now, updatedAt: now };
    /* v5.84: удаление — это надгробие. Без него облако и зеркало возвращали
       «Покупки 18:30» на следующем устройстве. */
    recordTaskTombstone(task.id);
    tasks = [...tasks.filter((item) => item.id !== task.id), next];
    rerender();
    void (async () => {
      await deletePlannerTaskRecord(task.id);
      /* Зеркало пересобирается из живых дел Планнера — даже пустым списком. */
      const alive = tasks.filter((item) => item && item.deleted !== true);
      mirrorWrite(filterTombstoned(alive, readTaskTombstones(), { idOf: taskIdOf }));
    })();
    /* v5.42 (AUDIT-W2): удаление должно улетать в облако сразу. */
    try { globalThis.__monolithCloud?.requestSync?.("planner"); } catch { /* облако недоступно */ }
    /* v5.20: «Отменить дело» можно вернуть в течение 5 секунд. */
    if (undo) showUndoToast("Дело отменено · в корзине 7 дн.", () => {
      if (trashed?.trashId) removeTrashItem(trashed.trashId);
      /* v5.84: осознанный возврат снимает надгробие, иначе дело умрёт при слиянии. */
      clearTaskTombstone(task.id);
      return save({ ...task, deleted: false, deletedAt: 0 });
    }, "Вернуть");
  };

  function header() {
    const bar = el("header", { class: "planner-top" });
    const back = iconButton("home", "На главный экран MONOLITH", "ui-home-btn");
    back.addEventListener("click", () => { if (typeof ctx.close === "function") ctx.close(); });
    const title = el("div", { class: "planner-top-title" });
    title.append(el("strong", { text: "Планнер" }), el("small", { text: "План дня" }));
    const themeBtn = iconButton(typeof ctx?.mode === "function" && ctx.mode() === "dark" ? "sun" : "moon", "Сменить тему Планнера");
    themeBtn.addEventListener("click", () => { if (typeof ctx.cycleTheme === "function") ctx.cycleTheme(); });
    const add = iconButton("plus", "Новое дело");
    add.addEventListener("click", () => openDialog({ date: cursorISO }));
    const settings=settingsButton("planner",()=>openModuleSettings("planner",{root,onChange:next=>{prefs=next;if(prefs.rolloverMode==="auto") rolloverNow(todayIso);rerender();}}));
    bar.append(back, title, settings, themeBtn, add);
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
      "data-shape": "circle",
      "data-cat": PLANNER_CAT[task.tag] || "personal"
    });
    /* v5.94 (7): свой оттенок категории у каждого дела — «Сферы» перестали быть монохромными. */
    const taskColor = plannerColorForTask(task);
    button.style.setProperty("--pl-c", taskColor);
    button.dataset.magnetic = "true";
    const orb = el("span", { class: "planner-sphere-orb" });
    const body = el("span", { class: "planner-sphere-body" });
    body.append(el("span", { class: "planner-sphere-title", text: task.title }));
    if (task.time) body.append(el("span", { class: "planner-sphere-time", text: task.time }));
    if (task.reminderTime) body.append(el("span", { class: "planner-sphere-reminder", text: "🔔 " + task.reminderTime, "data-testid": "planner-sphere-reminder" }));
    if (!task.done && formatRolloverBadge(task.originalDate, todayIso)) {
      body.append(el("span", { class: "planner-sphere-rollover", text: "перенесено" }));
    }
    orb.append(body);
    button.append(orb);
    button.setAttribute("aria-label", (task.done ? "Вернуть дело: " : "Открыть дело: ") + task.title + (task.done ? "" : ". Удерживайте 3 секунды, чтобы выполнить"));
    button.addEventListener("contextmenu", (event) => event.preventDefault());
    attachShapeHold(button, {
      shape: "circle",
      enabled: !task.done,
      onTap: () => { if (task.done) toggleDone(task); else openDialog(task); },
      onPop: () => {
        setTimeout(() => {
          toggleDone(task);
          if (String(task.tag || "") !== PLANNER_PURCHASE_TAG) showUndoToast("Выполнено", () => toggleDone({ ...task, done: true }));
        }, prefersReducedMotion() ? 40 : POP_MS);
      }
    });
    return button;
  }

  function spheresView() {
    const wrap = el("div", { class: "planner-spheres" });
    const nav = el("div", { class: "planner-day-nav" });
    const prev = el("button", { type: "button", class: "planner-day-btn", "aria-label": "Предыдущий день" });
    prev.append(createUiArrowSvg("left"));
    prev.addEventListener("click", () => { cursorISO = plannerAddDays(cursorISO, -1); rerender(); });
    const label = el("div", { class: "planner-day-label" });
    label.append(
      el("strong", { text: plannerDayTitle(cursorISO, todayIso) }),
      el("small", { text: plannerDaySubtitle(cursorISO, todayIso) })
    );
    const next = el("button", { type: "button", class: "planner-day-btn", "aria-label": "Следующий день" });
    next.append(createUiArrowSvg("right"));
    next.addEventListener("click", () => { cursorISO = plannerAddDays(cursorISO, 1); rerender(); });
    nav.append(prev, label, next);
    wrap.append(nav);

    if (cursorISO === todayIso) {
      const rollover = rolloverCard();
      if (rollover) wrap.append(rollover);
      const pull = pullOverdueButton();
      if (pull) wrap.append(pull);
      const bills = dueBillsStrip();
      if (bills) wrap.append(bills);
    }

    const active = getPlannerTasksForDate(tasks, cursorISO).filter((task) => !task.done);
    const done = getPlannerTasksForDate(tasks, cursorISO).filter((task) => task.done);
    const focusTitles = new Set(active.filter(task => task.main).map(task => String(task.title || "").trim().toLocaleLowerCase("ru")));
    const linked = (prefs.showHabits ? habitsFor(cursorISO) : []).filter(projection => !projection.done && !focusTitles.has(String(projection.title || "").trim().toLocaleLowerCase("ru")));
    const prisms = (prefs.showRoadmap ? roadmapPrisms(roadmapAnchorFor(cursorISO)) : []).filter(prism => prism?.dataset?.done !== "true" && !focusTitles.has(String(prism?.dataset?.focusTitle || "").trim().toLocaleLowerCase("ru")));
    const density = plannerDensity(active.length + linked.length + prisms.length);
    const field = el("div", { class: "planner-sphere-field", "data-density": density });
    if (!active.length && !linked.length && !prisms.length) {
      const empty = el("button", { type: "button", class: "planner-empty-sphere" });
      empty.append(el("span", { class: "planner-empty-mark", text: "+" }), el("span", { text: "Добавить первое дело на этот день" }));
      empty.addEventListener("click", () => openDialog({ date: cursorISO }));
      field.append(empty);
    } else {
      const main = active.find((task) => task.main);
      if (main) field.append(sphere(main, true));
      for (const task of active.filter((item) => !item.main)) field.append(sphere(task));
    }
    for (const projection of linked) field.append(habitBubble(projection));
    for (const prism of prisms) field.append(prism);
    wrap.append(field);
    /* v5.42 (AUDIT-W2): физику запускаем только когда поле реально в DOM —
       иначе замеры clientWidth и радиусы сфер были нулевыми. */
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => {
        try {
          if (!field.isConnected) return;
          magneticCleanup?.();
          const handle = startPlannerFloatField(field, { motion: prefs.sphereMotion !== false, memory: floatMemory });
          magneticCleanup = handle ? () => { handle.stop(); magneticCleanup = null; } : null;
        } catch { /* физика не критична */ }
      });
    }
    const quiet = quietRows(cursorISO);
    if (quiet) wrap.append(quiet);
    return wrap;
  }

  function taskRow(task, withDate = false) {
    const row = el("div", { class: "planner-row", dataset: { done: String(task.done) } });
    const check = el("button", {
      type: "button", class: "planner-check", role: "checkbox",
      "aria-checked": String(task.done), "aria-label": "Отметить: " + task.title
    });
    check.addEventListener("click", () => { if (!task.done) popSound(check); toggleDone(task); });
    const body = el("button", { type: "button", class: "planner-row-body" });
    body.append(el("span", { class: "planner-row-title", text: task.title }));
    const meta = el("span", { class: "planner-row-meta" });
    if (task.main) meta.append(el("span", { class: "planner-row-main", text: "Главное" }));
    if (!task.done && task.originalDate && task.date && task.originalDate < task.date) {
      const badgeText = formatRolloverBadge(task.originalDate, todayIso);
      if (badgeText) {
        const badge = el("span", { class: "planner-rollover-badge", text: badgeText, "data-testid": "planner-rolled" });
        badge.title = "Было на " + task.originalDate;
        meta.append(badge);
      }
    }
    if (task.time) meta.append(el("span", { text: task.time }));
    if (task.reminderTime) {
      const bell = el("span", { class: "planner-reminder-badge", text: "🔔 " + task.reminderTime, "data-testid": "planner-reminder-badge" });
      bell.title = "Напоминание в телефоне в " + task.reminderTime;
      meta.append(bell);
    }
    if (withDate && task.date) meta.append(el("span", { text: plannerDayTitle(task.date, todayIso) }));
    meta.append(el("span", { text: task.tag }));
    body.append(meta);
    body.addEventListener("click", () => openDialog(task));
    row.append(check, body);
    if (!task.note) return row;
    /* v5.6 (P1-10): заметка дела раскрывается на месте, без открытия диалога. */
    const wrap = el("div", { class: "planner-row-wrap" });
    const details = el("details", { class: "planner-row-details" });
    details.append(el("summary", { class: "planner-row-details-summary", text: "Заметка" }), el("p", { class: "planner-row-note", text: task.note }));
    wrap.append(row, details);
    return wrap;
  }

  function listView() {
    const wrap = el("div", { class: "planner-list" });
    const rollover = rolloverCard();
    if (rollover) wrap.append(rollover);
    const appendGroup = (label, items) => {
      if (!items.length && label !== "Сегодня") return;
      const section = el("section", { class: "planner-group" });
      section.append(el("h3", { class: "planner-group-title", text: label + (items.length ? " · " + items.length : "") }));
      if (!items.length) section.append(el("p", { class: "planner-group-empty", text: "Свободно. Можно добавить дело." }));
      for (const task of items) section.append(taskRow(task, label === "Скоро" || label === "Выполненные"));
      wrap.append(section);
    };
    appendGroup("Сегодня", getPlannerTasksForDate(tasks, todayIso).filter((task) => !task.done));
    const habitsToday = prefs.showHabits ? habitsFor(todayIso) : [];
    if (habitsToday.length) {
      const habitSection = el("section", { class: "planner-group planner-habits-today", "data-testid": "planner-habits-today" });
      habitSection.append(el("h3", { class: "planner-group-title", text: "Привычки на сегодня · " + habitsToday.length }));
      for (const projection of habitsToday) habitSection.append(habitListRow(projection));
      wrap.append(habitSection);
    }
    const quietToday = quietRows(todayIso);
    if (quietToday) wrap.append(quietToday);
    for (const [label, items] of [
      ["Завтра", getPlannerTasksForDate(tasks, plannerAddDays(todayIso, 1)).filter((task) => !task.done)],
      ["Скоро", sortPlannerTasks(tasks.filter((task) => !task.deleted && !task.done && task.date && task.date > plannerAddDays(todayIso, 1)))],
      ["Без даты", sortPlannerTasks(tasks.filter((task) => !task.deleted && !task.done && !task.date))],
      ["Прошедшие", sortPlannerTasks(tasks.filter((task) => !task.deleted && !task.done && task.date && task.date < todayIso)).slice(0, 40)],
      ["Выполненные", sortPlannerTasks(tasks.filter((task) => !task.deleted && task.done)).slice(0, 40)]
    ]) appendGroup(label, items);

    /* v5.6 (P1-10): быстрое добавление в зоне большого пальца — без диалога и выбора даты. */
    const quick = el("form", { class: "planner-quick", "data-testid": "planner-quick" });
    const quickPlaceholder = readGentleEnglish() ? "Quick task for today (EN or RU)…" : "Быстрое дело на сегодня";
    const quickInput = el("input", { class: "planner-input planner-quick-input", type: "text", maxlength: "240", placeholder: quickPlaceholder, "aria-label": "Быстрое дело на сегодня" });
    const quickSubmit = el("button", { type: "submit", class: "planner-primary planner-quick-btn", text: "+" , "aria-label": "Добавить быстрое дело" });
    quick.append(quickInput, quickSubmit);
    quick.addEventListener("submit", event => {
      event.preventDefault();
      const value = quickInput.value.trim();
      if (!value) { quickInput.focus(); return; }
      void save({ id: "pl_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36), createdAt: Date.now(), done: false, doneAt: 0, title: value, date: todayIso, time: "", main: false, tag: PLANNER_TAGS[0], note: "" });
      quickInput.value = "";
    });
    wrap.append(quick);
    return wrap;
  }

  function calendarView() {
    const wrap = el("div", { class: "planner-calendar" });
    const head = el("div", { class: "planner-cal-head" });
    const prev = el("button", { type: "button", class: "planner-day-btn", "aria-label": "Предыдущий месяц" });
    prev.append(createUiArrowSvg("left"));
    prev.addEventListener("click", () => { calMonth -= 1; if (calMonth < 1) { calMonth = 12; calYear -= 1; } rerender(); });
    const next = el("button", { type: "button", class: "planner-day-btn", "aria-label": "Следующий месяц" });
    next.append(createUiArrowSvg("right"));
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


  function ensureDialog() {
    if (dialogRefs) return dialogRefs;
    const { dialog, form } = dialogShell();
    const head = el("div", { class: "planner-dialog-head" });
    const heading = el("h2", { text: "Новое дело" });
    const close = iconButton("close", "Закрыть");
    close.addEventListener("click", () => dialog.close());
    head.append(heading, close);
    const title = el("input", { class: "planner-input", type: "text", name: "title", maxlength: "240", placeholder: "Что важно сделать?", "aria-label": "Название дела", required: "required" });
    /* v5.47: мягкая подсказка → EN в диалоге дела. Только по желанию, русский ввод не блокируется. */
    const gentle = readGentleEnglish();
    if (gentle) title.placeholder = "Что важно сделать? (EN или RU)";
    const enPill = el("button", { type: "button", class: "planner-en-pill", text: "→ EN", hidden: true, "data-testid": "planner-en-pill" });
    const enPanel = el("div", { class: "planner-en-panel", hidden: true, "data-testid": "planner-en-panel" });
    const enText = el("span", { class: "planner-en-text" });
    const enApply = el("button", { type: "button", class: "planner-en-act", text: "Заменить" });
    const enCancel = el("button", { type: "button", class: "planner-en-act planner-en-quiet", text: "Отмена" });
    enPanel.append(enText, enApply, enCancel);
    let enDraft = "";
    const offerEn = () => {
      const show = gentle && /[а-яё]{3,}/i.test(String(title.value || ""));
      enPill.hidden = !show;
      if (!show) { enDraft = ""; enPanel.hidden = true; }
    };
    title.addEventListener("input", () => { clearTimeout(offerEn.timer); offerEn.timer = setTimeout(offerEn, 350); });
    enPill.addEventListener("click", () => {
      const source = String(title.value || "").trim();
      if (!source) return;
      enPill.hidden = true;
      enText.textContent = "Перевожу…";
      enPanel.hidden = false;
      void (async () => {
        let english = "";
        try {
          const ai = ctx.app?.aiTutor;
          if (ai && typeof ai.callText === "function") {
            const res = await ai.callText({
              system: "Translate the Russian task inside <data>...</data> into a concise imperative English task title. Keep names, numbers, dates and times unchanged. Return only the title, no quotes. " + AI_DATA_GUARD_TAIL,
              user: wrapAiData(source),
              plain: true,
              profile: "fast",
              thinking: "fast",
              temperature: 0,
              maxTokens: 512,
              timeoutMs: 25000
            });
            english = String(typeof res === "string" ? res : (res?.text || "")).replace(/<\/?data>/gi, "").trim().split("\n")[0];
          } else if (!/\s/.test(source)) {
            const hit = await ctx.app?.dictionary?.lookupWord?.(source, { includeRu: false, includeExt: false });
            const lemma = String(hit?.lemma || hit?.word || "").trim();
            if (lemma && /^[A-Za-z][A-Za-z' -]*$/.test(lemma)) english = lemma;
          }
        } catch { english = ""; }
        if (!english) { enText.textContent = "Не получилось перевести — можно оставить по-русски."; enApply.hidden = true; return; }
        enDraft = english;
        enApply.hidden = false;
        enText.textContent = english;
      })();
    });
    enApply.addEventListener("click", () => {
      if (!enDraft) return;
      title.value = enDraft;
      enDraft = "";
      enPanel.hidden = true;
      enPill.hidden = true;
      title.focus({ preventScroll: true });
    });
    enCancel.addEventListener("click", () => { enDraft = ""; enPanel.hidden = true; enPill.hidden = true; });
    const chips = el("div", { class: "planner-chips" });
    const dateInput = el("input", { class: "planner-input", type: "date", name: "date", "aria-label": "Дата дела" });
    const timeInput = el("input", { class: "planner-input", type: "time", name: "time", "aria-label": "Время дела" });
    /* v5.61: «Напоминание в телефоне» — нативный time-инпут, 16px и 44px на мобиле. */
    const reminderInput = el("input", { class: "planner-input", type: "time", name: "reminderTime", "aria-label": "Напоминание в телефоне", "data-testid": "planner-reminder-time" });
    reminderInput.addEventListener("change", () => {
      if (!reminderInput.value) return;
      /* Разрешение спрашиваем только здесь — по явному выбору времени. */
      try { document.dispatchEvent(new CustomEvent("ear:reminder-permission")); } catch { /* без разрешения */ }
    });
    const mainLine = el("label", { class: "planner-toggle-line" });
    const mainInput = el("input", { type: "checkbox", name: "main" });
    mainLine.append(mainInput, el("span", { text: "Главное дело дня" }));
    const tagSelect = el("select", { class: "planner-input", name: "tag", "aria-label": "Тег дела" });
    for (const tag of PLANNER_TAGS) tagSelect.append(el("option", { value: tag, text: tag }));
    const note = el("textarea", { class: "planner-input planner-note", name: "note", rows: "3", maxlength: "2000", placeholder: "Заметка (необязательно)", "aria-label": "Заметка" });
    const actions = el("div", { class: "planner-dialog-actions" });
    const remove = el("button", { type: "button", class: "planner-danger", text: "Отменить дело", "data-testid": "planner-cancel-task" });
    const submit = el("button", { type: "submit", class: "planner-primary", text: "Сохранить" });
    const doneBtn = el("button", { type: "button", class: "planner-secondary", text: "Выполнить", "data-testid": "planner-done" });
    actions.append(remove, doneBtn, submit);
    /* v5.87 (P3-06): .ics живёт в карточке дела — строки списка остаются чистыми.
       Файл берёт то, что сейчас в полях, чтобы новое напоминание не потерялось. */
    const icsBtn = el("button", { type: "button", class: "planner-ics-btn planner-dialog-ics", text: "В календарь (.ics)", "aria-label": "В календарь (.ics)", "data-testid": "planner-ics" });
    const syncIcs = () => { icsBtn.hidden = !(editing && dateInput.value); };
    icsBtn.addEventListener("click", () => {
      if (!editing || !dateInput.value) return;
      const task = { ...editing, title: title.value.trim() || editing.title, date: dateInput.value, time: timeInput.value || "", reminderTime: reminderInput.value || "", note: note.value.trim() };
      try { document.dispatchEvent(new CustomEvent("ear:task-ics", { detail: { task } })); } catch { /* без календаря */ }
    });
    dateInput.addEventListener("change", syncIcs);
    chips.addEventListener("click", syncIcs);
    form.append(
      head, title, enPill, enPanel, chips,
      el("div", { class: "planner-row-inputs" }, dateInput, timeInput),
      el("label", { class: "planner-field planner-reminder-field" }, el("span", { class: "planner-label", text: "Напоминание в телефоне" }), reminderInput),
      mainLine, tagSelect, note, icsBtn, actions
    );
    document.body.append(dialog);

    const chipButtons = new Map();
    const syncChips = () => {
      const value = dateInput.value;
      let active = "Своя дата";
      if (!value) active = "Без даты";
      else for (const label of PLANNER_DATE_CHIPS) { if (plannerChipDate(label, todayIso) === value) { active = label; break; } }
      for (const [label, chip] of chipButtons) {
        chip.classList.toggle("is-active", label === active);
        chip.setAttribute("aria-pressed", String(label === active));
      }
    };
    for (const label of PLANNER_DATE_CHIPS) {
      const chip = el("button", { type: "button", class: "planner-chip", text: label });
      chip.addEventListener("click", () => {
        if (label === "Своя дата") {
          if (!dateInput.value) dateInput.value = todayIso;
          dateInput.focus();
          try { dateInput.showPicker?.(); } catch { /* нужен жест пользователя */ }
        } else if (label === "Без даты") dateInput.value = "";
        else dateInput.value = plannerChipDate(label, todayIso);
        syncChips();
      });
      chipButtons.set(label, chip);
      chips.append(chip);
    }
    dateInput.addEventListener("change", syncChips);

    doneBtn.addEventListener("click", () => {
      const task = editing;
      dialog.close();
      if (task && task.id) { toggleDone(task); if (!task.done && String(task.tag || "") !== PLANNER_PURCHASE_TAG) showUndoToast("Выполнено", () => toggleDone({ ...task, done: true })); }
    });
    remove.addEventListener("click", () => {
      const task = editing;
      dialog.close();
      if (task && task.id) removeTask(task, { undo: true });
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const value = title.value.trim();
      if (!value) { title.focus(); return; }
      const base = editing || { id: "pl_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36), createdAt: Date.now(), done: false, doneAt: 0 };
      const draft = { ...base, title: value, date: dateInput.value || "", time: timeInput.value || "", reminderTime: reminderInput.value || "", main: mainInput.checked, tag: tagSelect.value, note: note.value.trim() };
      const existingMain = findPlannerMainConflict(tasks, draft);
      if (existingMain) { openConflictDialog(existingMain, draft, dialog); return; }
      void save(draft);
      dialog.close();
    });
    dialogRefs = { syncChips, syncIcs, dialog, heading, title, dateInput, timeInput, reminderInput, mainInput, tagSelect, note, remove, doneBtn };
    return dialogRefs;
  }

  /* v5.7 (LIVE-06): спокойный выбор, какое дело остаётся главным; ничего не теряется. */
  function openConflictDialog(existingMain, draft, formDialog) {
    const dlg = el("dialog", { class: "planner-dialog planner-conflict", "aria-label": "Главное дело дня уже выбрано", "data-testid": "planner-main-conflict" });
    const box = el("div", { class: "planner-form" });
    const keepOld = el("button", { type: "button", class: "planner-conflict-btn", "data-testid": "planner-conflict-keep" });
    keepOld.append(el("span", { class: "planner-conflict-btn-text", text: "Оставить: " + existingMain.title }));
    const makeNew = el("button", { type: "button", class: "planner-conflict-btn is-primary", "data-testid": "planner-conflict-new" });
    makeNew.append(el("span", { class: "planner-conflict-btn-text", text: "Сделать главным: " + draft.title }));
    const cancel = el("button", { type: "button", class: "planner-conflict-cancel", text: "Отмена" });
    box.append(
      el("h2", { text: "Главное дело дня уже выбрано" }),
      el("p", { class: "planner-conflict-text", text: "На этот день уже стоит главное дело. Какое оставить главным?" }),
      keepOld, makeNew, cancel
    );
    dlg.append(box);
    document.body.append(dlg);
    const finish = choice => {
      const plan = resolvePlannerMainConflict(tasks, draft, choice);
      dlg.close();
      try { formDialog?.close(); } catch { /* форма уже закрыта */ }
      /* v5.42 (AUDIT-W2): последовательные записи без гонки за зеркало. */
      void (async () => { for (const item of plan.saves) await save(item); })();
    };
    keepOld.addEventListener("click", () => finish("keep-old"));
    makeNew.addEventListener("click", () => finish("make-new"));
    cancel.addEventListener("click", () => dlg.close());
    dlg.addEventListener("close", () => dlg.remove());
    if (typeof dlg.showModal === "function") dlg.showModal(); else dlg.setAttribute("open", "open");
    return dlg;
  }

  function openDialog(task = {}) {
    const refs = ensureDialog();
    editing = task && task.id ? task : null;
    refs.heading.textContent = editing ? "Дело" : "Новое дело";
    refs.title.value = editing ? editing.title : "";
    refs.dateInput.value = editing ? (editing.date || "") : (task.date || cursorISO || "");
    refs.syncChips();
    refs.timeInput.value = editing ? (editing.time || "") : "";
    refs.reminderInput.value = editing ? (editing.reminderTime || "") : "";
    refs.mainInput.checked = Boolean(editing && editing.main);
    refs.tagSelect.value = editing?.tag || PLANNER_TAGS[0];
    refs.note.value = editing?.note || "";
    refs.syncIcs?.();
    refs.remove.hidden = !editing;
    refs.doneBtn.hidden = !editing;
    refs.doneBtn.textContent = editing && editing.done ? "Вернуть в работу" : "Выполнить";
    if (typeof refs.dialog.showModal === "function") refs.dialog.showModal();
    else refs.dialog.setAttribute("open", "open");
  }

  function paint() {
    /* v5.42 (AUDIT-W2): гасим физику до пересборки вида — иначе rAF-цикл на 60 fps
       продолжал жить на вкладках «Список» и «Календарь». */
    if (typeof magneticCleanup === "function") { magneticCleanup(); magneticCleanup = null; }
    root.replaceChildren(header(), viewSwitch());
    if (view === "spheres") root.append(spheresView());
    else if (view === "list") root.append(listView());
    else root.append(calendarView());
  }

  mounted = root;
  uiCleanup = () => {
    try { if (undoTimer) clearTimeout(undoTimer); } catch { /* таймер уже снят */ }
    try { clearToast(); } catch { /* тост уже убран */ }
  };
  dropStaleExpensesPrefill();
  /* v5.10: вернулись из Привычек — перечитываем живые данные без перезапуска модуля. */
  const onVisible = () => {
    if (typeof document === "undefined" || document.visibilityState !== "visible") return;
    habitCache.clear();
    habitAt.clear();
    subsLabelCache.clear();
    /* v5.42 (AUDIT-W2): после возврата на вкладку кэш Roadmap недействителен. */
    quietRoadmap = null;
    /* Пока вкладка была скрыта, мог наступить новый день — обрабатываем как daychange. */
    const actualToday = plannerTodayISO();
    if (actualToday !== todayIso) { onDayChange({ detail: { today: actualToday } }); return; }
    rolloverNow();
    rerender();
  };
  document.addEventListener("visibilitychange", onVisible);
  visibilityCleanup = () => document.removeEventListener("visibilitychange", onVisible);
  const onDayChange = event => {
    const next = String(event?.detail?.today || plannerTodayISO());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(next)) return;
    const wasViewingToday = selectedISO === todayIso;
    const wasCursorToday = cursorISO === todayIso;
    todayIso = next;
    habitCache.clear();
    habitAt.clear();
    subsLabelCache.clear();
    quietRoadmap = null;
    if (wasViewingToday) {
      selectedISO = next;
      calYear = Number(next.slice(0, 4));
      calMonth = Number(next.slice(5, 7));
    }
    /* v5.42 (AUDIT-W2): перенос дня и курсор не зависят от выбранного дня в
       календаре — иначе сферы замирали на «вчера» после выбора другой даты. */
    if (wasCursorToday) cursorISO = next;
    rolloverNow(next);
    rerender();
  };
  if (typeof window !== "undefined") window.addEventListener("hub:daychange", onDayChange);
  dayChangeCleanup = () => {
    if (typeof window !== "undefined") window.removeEventListener("hub:daychange", onDayChange);
  };
  paint();
  container.replaceChildren(root);
  return () => unmount();
}

export async function exportPlannerBackup() {
  /* v5.84: надгробия едут вместе с архивом — восстановление с флешки не
     воскрешает удалённые дела. readPlannerTasks() уже отфильтрован. */
  return {
    version: 2,
    exportedAt: Date.now(),
    tasks: await readPlannerTasks(),
    tombstones: readTaskTombstones()
  };
}

export async function importPlannerBackup(payload) {
  const rows = Array.isArray(payload?.tasks) ? payload.tasks : Array.isArray(payload) ? payload : [];
  /* v5.84: старый архив без tombstones читается как раньше, а свежие
     надгробия устройства сильнее содержимого архива. */
  const archiveTombstones = Array.isArray(payload?.tombstones) ? payload.tombstones : [];
  const merged = mergeWithTombstones({
    localItems: await readPlannerTasks(),
    remoteItems: rows,
    localTombstones: readTaskTombstones(),
    remoteTombstones: archiveTombstones,
    section: "planner",
    now: Date.now()
  });
  let imported = 0;
  for (const row of merged.items) {
    const clean = normalizePlannerTask(row);
    if (!clean) continue;
    await writePlannerTask(clean);
    imported += 1;
  }
  writeTaskTombstones(merged.tombstones);
  return { imported };
}

try { registerBackupProvider("planner", exportPlannerBackup, importPlannerBackup); } catch { /* реестр недоступен */ }

export function unmount() {
  if (typeof magneticCleanup === "function") magneticCleanup();
  floatMemory.clear();
  /* v5.42 (AUDIT-W2): открытый диалог не должен переживать уход из модуля. */
  try {
    const dlg = dialogRefs?.dialog;
    if (dlg) {
      try { dlg.close(); } catch { /* уже закрыт */ }
      dlg.remove();
    }
  } catch { /* разметка недоступна */ }
  dialogRefs = null;
  try { uiCleanup?.(); } catch { /* уборка не критична */ }
  uiCleanup = null;
  if (typeof visibilityCleanup === "function") { visibilityCleanup(); visibilityCleanup = null; }
  if (typeof dayChangeCleanup === "function") { dayChangeCleanup(); dayChangeCleanup = null; }
  if (mounted) mounted.remove();
  mounted = null;
}
