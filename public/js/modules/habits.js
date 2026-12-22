/* v4.1 MONOLITH: модуль «✅ Привычки» — личный трекер в духе минимализма HabitKit.
   Принципы:
   - офлайн-first: изолированная IndexedDB `hub_habits_db`, облако только дополняет
     (`users/{uid}/hub_sync/habits`), без входа всё работает локально;
   - три вида: «Список за N дней», «Теплокарта», «Фокус дня»;
   - гибкое расписание: каждый день, дни недели, X раз в неделю, раз в N дней;
   - серия не сбрасывается из-за НЕзапланированного дня;
   - Zero-XSS: только createElement / createElementNS / textContent;
   - чистые функции расписания, серий, процентов и теплокарты тестируются в Node. */

import { registerBackupProvider } from "../backup_registry.js";
import { createUiIcon } from "../ui_icons.js";
import {
  HABIT_ICON_CATEGORIES, HABIT_ICONS_DATA, HABIT_ICON_IDS, HABIT_ICON_PATHS,
  HABIT_ICON_LABELS, habitIconsByCategory, searchHabitIcons, resolveHabitIcon, suggestHabitIcon
} from "../habit_icons.js";

export const HABITS_DB_NAME = "hub_habits_db";
export const HABITS_DB_VERSION = 1;
export const HABITS_CLOUD_SECTION = "habits";
export const HABITS_SYNC_DOC = uid => `users/${String(uid || "").trim()}/hub_sync/${HABITS_CLOUD_SECTION}`;

/* v4.7: источники авто-отметки; «math» — Живая математика, «roadmap» — дело дня маршрута. */
export const HABIT_AUTO_EVENTS = Object.freeze(["reader", "roadmap", "news", "math"]);
export const HABIT_AUTO_LABELS = Object.freeze({ reader: "После чтения книги", roadmap: "После дела Roadmap", news: "После новостей", math: "∑ Живая математика" });
export const HABIT_AUTO_BADGES = Object.freeze({ roadmap: "🗺️", math: "∑" });

export const HABIT_SCHEDULE_TYPES = Object.freeze(["daily", "weekdays", "times_per_week", "every_n_days"]);
export const HABIT_WEEKDAYS = Object.freeze([
  { iso: 1, short: "Пн", label: "Понедельник" },
  { iso: 2, short: "Вт", label: "Вторник" },
  { iso: 3, short: "Ср", label: "Среда" },
  { iso: 4, short: "Чт", label: "Четверг" },
  { iso: 5, short: "Пт", label: "Пятница" },
  { iso: 6, short: "Сб", label: "Суббота" },
  { iso: 7, short: "Вс", label: "Воскресенье" }
]);

export const HABIT_COLORS = Object.freeze([
  { id: "clay", light: "#c9634b", dark: "#e08a72", hex: "#e08a72" },
  { id: "coral", light: "#c96a3a", dark: "#f0a878", hex: "#f0a878" },
  { id: "apricot", light: "#a96524", dark: "#f0b884", hex: "#f0b884" },
  { id: "ocean", light: "#3f7b8c", dark: "#7fb9c9", hex: "#7fb9c9" },
  { id: "sky", light: "#3d7fae", dark: "#8fc4e8", hex: "#8fc4e8" },
  { id: "teal", light: "#2f7f7a", dark: "#7fd8d0", hex: "#7fd8d0" },
  { id: "amber", light: "#a8802a", dark: "#d9b25c", hex: "#d9b25c" },
  { id: "sand", light: "#a08a55", dark: "#ddc99a", hex: "#ddc99a" },
  { id: "moss", light: "#4f8a4a", dark: "#8fc47f", hex: "#8fc47f" },
  { id: "mint", light: "#3f8a72", dark: "#86d6b6", hex: "#86d6b6" },
  { id: "indigo", light: "#4a63b0", dark: "#93a7e6", hex: "#93a7e6" },
  { id: "lilac", light: "#6f5aa8", dark: "#b3a1e6", hex: "#b3a1e6" },
  { id: "plum", light: "#7a4f9e", dark: "#bb96d8", hex: "#bb96d8" },
  { id: "berry", light: "#a8477a", dark: "#e08fb8", hex: "#e08fb8" },
  { id: "rose", light: "#b5527a", dark: "#efa1bd", hex: "#efa1bd" },
  { id: "pine", light: "#3f7b6b", dark: "#7cc0ae", hex: "#7cc0ae" },
  { id: "cocoa", light: "#8a6d3b", dark: "#c9a978", hex: "#c9a978" },
  { id: "slate", light: "#5d6b7a", dark: "#9fb0c0", hex: "#9fb0c0" },
  { id: "stone", light: "#6f6659", dark: "#cfc6b6", hex: "#cfc6b6" },
  { id: "graphite", light: "#4a4d55", dark: "#b4bac4", hex: "#b4bac4" }
]);

/* v4.5: реальные --bg всех 12 вариантов (6 тем x День/Ночь) — нужны, чтобы
   подбирать контрастную пару «иконка/текст на карточке» без чтения CSS из JS. */
export const HABIT_THEME_BG = Object.freeze({
  "rammstein:dark": "#000000", "rammstein:light": "#ece7e1",
  "rusty-parchment:light": "#f2e8d5", "rusty-parchment:dark": "#1a1510",
  "rusty-lake:dark": "#0f1715", "rusty-lake:light": "#e6efe9",
  "midnight-glow:dark": "#0b0c10", "midnight-glow:light": "#e8f1f6",
  "editorial-light:light": "#f6f2ea", "editorial-light:dark": "#14130f",
  "stalker-pda:dark": "#0b0f0c", "stalker-pda:light": "#e7eadc"
});

const HEX_RE = /^#?([0-9a-f]{6})$/i;
function parseHex(hex) {
  const match = HEX_RE.exec(String(hex || "").trim());
  return match ? [parseInt(match[1].slice(0, 2), 16), parseInt(match[1].slice(2, 4), 16), parseInt(match[1].slice(4, 6), 16)] : null;
}
function toHex(rgb) {
  return "#" + rgb.map(value => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0")).join("");
}
export function contrastRatio(a, b) {
  const la = relativeLuminance(a), lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
/* Подтягиваем оттенок к чёрному или белому, пока текст не станет читаемым (WCAG 4.5:1). */
export function ensureContrast(hex, bgHex, min = 4.5) {
  const base = parseHex(hex), bg = parseHex(bgHex);
  if (!base || !bg) return hex;
  const target = relativeLuminance(toHex(bg)) > 0.4 ? [0, 0, 0] : [255, 255, 255];
  let current = base.slice();
  for (let step = 0; step < 24 && contrastRatio(toHex(current), toHex(bg)) < min; step++) {
    current = current.map((value, index) => value + (target[index] - value) * 0.12);
  }
  return toHex(current);
}

export function resolveHabitColor(colorId, themeId = "rammstein", mode = "", bgHex = "") {
  const entry = HABIT_COLORS.find(item => item.id === colorId) || HABIT_COLORS[0];
  const wanted = String(mode || "").toLowerCase();
  const light = wanted === "light" || (!wanted && HABIT_LIGHT_THEMES.includes(String(themeId)));
  const swatch = light ? entry.light : entry.dark;
  const key = `${themeId}:${wanted || (light ? "light" : "dark")}`;
  const bg = String(bgHex || HABIT_THEME_BG[key] || "#000000");
  return ensureContrast(swatch, bg, 4.5);
}

export const HABIT_LIGHT_THEMES = Object.freeze(["editorial-light", "rusty-parchment"]);

/* Палитра адаптивная: на светлых темах берём насыщенный пастельный тон,
   на тёмных — его же, но осветлённый, чтобы остаться читаемым. */


/* v4.5: 74 иконки из каталога habit_icons.js + служебные иконки интерфейса. */
export const HABIT_ICONS = Object.freeze([...HABIT_ICON_IDS]);
export { HABIT_ICON_CATEGORIES, HABIT_ICON_LABELS, HABIT_ICON_PATHS, habitIconsByCategory, searchHabitIcons };

const UI_ICON_PATHS = Object.freeze({
  plus: ["M12 5v14", "M5 12h14"],
  check: ["M4 12l5 5L20 6"],
  close: ["M6 6l12 12", "M18 6L6 18"],
  chart: ["M4 20V10", "M10 20V4", "M16 20v-7", "M2 20h20"],
  pencil: ["M4 20h4L20 8l-4-4L4 16z", "M14 6l4 4"],
  arrowUp: ["M12 19V5", "M6 11l6-6 6 6"],
  arrowDown: ["M12 5v14", "M6 13l6 6 6-6"],
  archive: ["M3 5h18v4H3z", "M5 9h14v10H5z", "M10 13h4"],
  search: ["M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z", "M16.2 16.2L21 21"],
  target: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M12 12h.01"]
});

const ICON_PATHS = Object.freeze({ ...HABIT_ICON_PATHS, ...UI_ICON_PATHS });
/* v5.27: два бытовых глифа получают тонкий второй слой — duotone без растровых картинок. */
const DUOTONE_DETAILS = Object.freeze({
  vacuum: ["M8.2 16.2h5.2", "M15.8 9.4a2.1 2.1 0 0 1 .5 3.8", "M6.4 21h7"],
  shower: ["M4.8 10.6h10.6", "M8 16.2v1.1", "M12 16.2v1.1", "M16 16.2v1.1"]
});
const SVG_NS = "http://www.w3.org/2000/svg";

/* ---------- Чистое ядро ---------- */

export function habitDateISO(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseISO(dateISO) {
  const text = String(dateISO || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(`${text}T00:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function addDaysISO(dateISO, days) {
  const date = parseISO(dateISO);
  if (!date) return String(dateISO || "");
  date.setDate(date.getDate() + Number(days || 0));
  return habitDateISO(date);
}

/* v5.9 (FIX-06): плавающее окно дат. offset — сдвиг последней ячейки относительно «сегодня» в днях (отрицательный — в прошлое, положительный — в будущее). */
export const HABIT_DATE_MODES = Object.freeze(["both", "dates", "days"]);
export const HABIT_DATE_MODE_LS = "hub_habits_datemode_v1";
/* v5.26: окна 3 / 5 / 7 / 9 дней, сегодня строго в центре. */
export const HABIT_WINDOW_DAYS = Object.freeze([3, 5, 7, 9]);
export const HABIT_WINDOW_DEFAULT = 7;
export const HABIT_WINDOW_LEGACY = Object.freeze({ 2: 3, 10: 9 });
export function normalizeHabitWindow(value) {
  const size = Number(value);
  if (Object.prototype.hasOwnProperty.call(HABIT_WINDOW_LEGACY, size)) return HABIT_WINDOW_LEGACY[size];
  return HABIT_WINDOW_DAYS.includes(size) ? size : HABIT_WINDOW_DEFAULT;
}
/* v5.26: симметричное окно — половина в прошлом, сегодня ровно в центре, половина в будущем. */
export function habitWindowDates(todayISOValue, windowSize = HABIT_WINDOW_DEFAULT, offset = 0) {
  const size = normalizeHabitWindow(windowSize);
  const half = Math.floor(size / 2);
  const startShift = Math.trunc(Number(offset) || 0) - half;
  const out = [];
  for (let step = 0; step < size; step += 1) out.push(addDaysISO(todayISOValue, startShift + step));
  return out;
}
/* v5.27: будущее сильнее любого сохранённого статуса; сегодня — отдельное состояние. */
export function habitHeatmapState(cell = {}, todayISOValue = habitDateISO()) {
  const today = parseISO(todayISOValue) ? todayISOValue : habitDateISO();
  const date = String(cell.date || "");
  if (cell.future === true || (parseISO(date) && date > today)) return "future";
  if (cell.done) return "done";
  if (cell.today === true || date === today) return "today";
  if (cell.scheduled) return "scheduled";
  return "rest";
}

export function isFutureHabitDate(dateISO, todayISOValue = habitDateISO()) {
  const date = parseISO(dateISO);
  const today = parseISO(todayISOValue);
  return Boolean(date && today && String(dateISO) > String(todayISOValue));
}

/* Убираем будущие отметки мягкими надгробиями: облако не вернёт их обратно. */
export function cleanFutureHabitLogs(records, todayISOValue = habitDateISO(), now = Date.now()) {
  const today = parseISO(todayISOValue) ? todayISOValue : habitDateISO();
  const tombstones = [];
  const out = [];
  for (const raw of Array.isArray(records) ? records : []) {
    if (!raw || typeof raw !== "object") continue;
    const date = String(raw.date || "");
    if (date > today && Number(raw.count) > 0 && !raw.deleted) {
      const record = { ...raw, count: 0, deleted: true, updatedAt: Number(now) || Date.now() };
      tombstones.push(record);
      out.push(record);
    } else out.push(raw);
  }
  return { records: out, tombstones, changed: tombstones.length > 0, removed: tombstones.length };
}
export function shiftHabitWindow(offset, windowSize, direction) {
  const size = normalizeHabitWindow(windowSize);
  return Math.trunc(Number(offset) || 0) + (direction < 0 ? -size : size);
}
export function formatHabitDateLabel(dateISO, mode = "both") {
  const date = new Date(`${dateISO}T00:00:00`);
  const weekday = new Intl.DateTimeFormat("ru-RU", { weekday: "short" }).format(date).replace(".", "");
  const day = String(date.getDate());
  const kind = HABIT_DATE_MODES.includes(mode) ? mode : "both";
  const text = kind === "dates" ? day : kind === "days" ? weekday : `${weekday} ${day}`;
  return { weekday, day, text, mode: kind };
}

export function daysBetweenISO(fromISO, toISO) {
  const from = parseISO(fromISO);
  const to = parseISO(toISO);
  if (!from || !to) return 0;
  return Math.round((to.getTime() - from.getTime()) / 86400000);
}

export function isoWeekday(dateISO) {
  const date = parseISO(dateISO);
  if (!date) return 0;
  const day = date.getDay();
  return day === 0 ? 7 : day;
}

function scheduleOf(habit) {
  const raw = habit && typeof habit.schedule === "object" && habit.schedule ? habit.schedule : {};
  const type = HABIT_SCHEDULE_TYPES.includes(raw.type) ? raw.type : "daily";
  const days = Array.isArray(raw.days)
    ? raw.days.map(Number).filter(day => day >= 1 && day <= 7)
    : [];
  return {
    type,
    days: days.length ? [...new Set(days)].sort((a, b) => a - b) : [1, 3, 5],
    times: Math.min(7, Math.max(1, Math.round(Number(raw.times) || 3))),
    every: Math.min(365, Math.max(1, Math.round(Number(raw.every) || 2)))
  };
}

export function habitGoal(habit) {
  return Math.min(20, Math.max(1, Math.round(Number(habit?.goal) || 1)));
}

/* Запланирована ли привычка на дату. Пропуск НЕзапланированного дня не считается провалом. */
export function isHabitScheduledForDate(habit, dateISO) {
  if (!habit || typeof habit !== "object") return false;
  if (!parseISO(dateISO)) return false;
  const schedule = scheduleOf(habit);
  if (schedule.type === "daily") return true;
  if (schedule.type === "weekdays") return schedule.days.includes(isoWeekday(dateISO));
  if (schedule.type === "times_per_week") return true;
  const anchor = typeof habit.startDate === "string" && parseISO(habit.startDate) ? habit.startDate : dateISO;
  const diff = daysBetweenISO(anchor, dateISO);
  if (diff < 0) return false;
  return diff % schedule.every === 0;
}

function logCountFor(logsMap, habitId, dateISO) {
  const logs = logsMap && typeof logsMap === "object" ? logsMap[habitId] : null;
  if (!logs || typeof logs !== "object") return 0;
  const value = Number(logs[dateISO] ?? 0);
  return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

export function habitLogCount(logsMap, habitId, dateISO) {
  return logCountFor(logsMap, habitId, dateISO);
}

export function isHabitDone(habit, logsMap, dateISO) {
  return logCountFor(logsMap, habit?.id, dateISO) >= habitGoal(habit);
}

/* ---------- v4.6 (P2-7): Calm Tech «Заморозка серии» ----------
   - 2 автоматические заморозки в календарный месяц (0–3, по умолчанию 2 у сохранённой привычки);
   - ручная «❄ Пауза»: дни из habit.frozenDates;
   - замороженный день не увеличивает серию и не обнуляет её;
   - никаких очков, уровней и штрафов. */
export const HABIT_FREEZE_DEFAULT = 2;
export const HABIT_FREEZE_MAX = 3;
const STREAK_WINDOW_DAYS = 730;

/* У «сырого» объекта без поля freezePerMonth автозаморозок нет (старое поведение чистой функции);
   normalizeHabit подставляет 2 каждой сохранённой привычке. */
export function habitFreezeAllowance(habit) {
  if (!habit || typeof habit !== "object" || habit.freezePerMonth === undefined || habit.freezePerMonth === null) return 0;
  const value = Math.round(Number(habit.freezePerMonth));
  return Number.isFinite(value) ? Math.min(HABIT_FREEZE_MAX, Math.max(0, value)) : 0;
}

export function normalizeFrozenDates(list) {
  const out = new Set();
  for (const value of Array.isArray(list) ? list : []) {
    const iso = String(value || "");
    if (parseISO(iso)) out.add(iso);
  }
  return [...out].sort().slice(-400);
}

export function isHabitFrozenDate(habit, dateISO) {
  return normalizeFrozenDates(habit?.frozenDates).includes(String(dateISO));
}

/* Включает/выключает ручную паузу на день. Возвращает НОВЫЙ массив frozenDates. */
export function toggleFrozenDate(habit, dateISO) {
  const current = normalizeFrozenDates(habit?.frozenDates);
  if (!parseISO(dateISO)) return current;
  return current.includes(dateISO) ? current.filter(item => item !== dateISO) : normalizeFrozenDates([...current, dateISO]);
}

/* «Был в отпуске»: замораживает запланированные, но пропущенные дни до вчера (не дальше maxDays назад). */
export function freezeMissedDays(habit, logsMap, todayISO, maxDays = 21) {
  const today = parseISO(todayISO) ? todayISO : habitDateISO();
  const limit = Math.min(60, Math.max(1, Math.round(Number(maxDays) || 21)));
  const goal = habitGoal(habit);
  let frozen = normalizeFrozenDates(habit?.frozenDates);
  for (let step = 1; step <= limit; step += 1) {
    const iso = addDaysISO(today, -step);
    if (!iso || !isHabitScheduledForDate(habit, iso)) continue;
    if (logCountFor(logsMap, habit?.id, iso) >= goal) continue;
    frozen = normalizeFrozenDates([...frozen, iso]);
  }
  return frozen;
}

/* Единый проход вперёд: текущая и лучшая серия с учётом заморозок.
   Сегодняшний день нейтрален (прощается), незапланированные дни пропускаются. */
export function computeHabitStreaks(habit, logsMap, todayISO) {
  const result = { current: 0, best: 0, freezesUsed: 0 };
  if (!habit || typeof habit !== "object") return result;
  const today = parseISO(todayISO) ? todayISO : habitDateISO();
  const goal = habitGoal(habit);
  const allowance = habitFreezeAllowance(habit);
  const manual = new Set(normalizeFrozenDates(habit.frozenDates));
  const usedByMonth = new Map();
  let run = 0;
  for (let step = STREAK_WINDOW_DAYS - 1; step >= 0; step -= 1) {
    const iso = addDaysISO(today, -step);
    if (!iso || !isHabitScheduledForDate(habit, iso)) continue;
    if (logCountFor(logsMap, habit.id, iso) >= goal) {
      run += 1;
      if (run > result.best) result.best = run;
    } else if (iso === today || manual.has(iso)) {
      continue; /* нейтральный день: серия не растёт и не рвётся */
    } else if (run > 0 && allowance > 0 && (usedByMonth.get(iso.slice(0, 7)) || 0) < allowance) {
      usedByMonth.set(iso.slice(0, 7), (usedByMonth.get(iso.slice(0, 7)) || 0) + 1);
      result.freezesUsed += 1;
    } else {
      run = 0;
    }
  }
  result.current = run;
  return result;
}

/* Текущая серия: пропуск внутри лимита заморозок и ручные паузы серию не рвут. */
export function calculateHabitStreak(habit, logsMap, todayISO) {
  return computeHabitStreaks(habit, logsMap, todayISO).current;
}

export function calculateBestHabitStreak(habit, logsMap, todayISO) {
  const { best, current } = computeHabitStreaks(habit, logsMap, todayISO);
  return Math.max(best, current);
}

/* Спокойная подпись серии: вместо резкого «серия 0» — «Новая серия · Лучшая: N». */
export function habitStreakLabel(habit, logsMap, todayISO) {
  const { current, best } = computeHabitStreaks(habit, logsMap, todayISO);
  if (current >= 2) return { kind: "active", text: `Серия ${current}`, current, best: Math.max(best, current) };
  if (current < 2 && best >= 3) return { kind: "fresh", text: `Новая серия · Лучшая: ${best}`, current, best };
  return { kind: "none", text: "", current, best: Math.max(best, current) };
}

/* Процент выполнения за окно: только по запланированным дням. */
export function calculateCompletionRate(habit, logsMap, days, todayISO) {
  if (!habit || typeof habit !== "object") return 0;
  const windowDays = Math.min(365, Math.max(1, Math.round(Number(days) || 7)));
  const today = parseISO(todayISO) ? todayISO : habitDateISO();
  const goal = habitGoal(habit);
  let scheduled = 0;
  let done = 0;
  for (let step = 0; step < windowDays; step += 1) {
    const iso = addDaysISO(today, -step);
    if (!isHabitScheduledForDate(habit, iso)) continue;
    scheduled += 1;
    if (logCountFor(logsMap, habit.id, iso) >= goal) done += 1;
  }
  if (!scheduled) return 0;
  return Math.round((done / scheduled) * 100);
}

/* Матрица теплокарты: недели по 7 дней (Пн–Вс), последняя неделя содержит todayISO. */
export function buildHabitHeatmapMatrix(habit, logsMap, weeks = 16, todayISO) {
  const total = Math.min(52, Math.max(4, Math.round(Number(weeks) || 16)));
  const today = parseISO(todayISO) ? todayISO : habitDateISO();
  const goal = habitGoal(habit);
  const weekday = isoWeekday(today) || 1;
  const lastMonday = addDaysISO(today, -(weekday - 1));
  const firstMonday = addDaysISO(lastMonday, -(total - 1) * 7);
  const matrix = [];
  for (let week = 0; week < total; week += 1) {
    const column = [];
    for (let day = 0; day < 7; day += 1) {
      const iso = addDaysISO(firstMonday, week * 7 + day);
      const count = logCountFor(logsMap, habit?.id, iso);
      const scheduled = isHabitScheduledForDate(habit, iso);
      const future = iso > today;
      const isToday = iso === today;
      const done = !future && count >= goal;
      const cell = {
        date: iso,
        scheduled,
        count,
        goal,
        done,
        future,
        today: isToday,
        level: future ? 0 : done ? 2 : count > 0 ? 1 : 0
      };
      cell.state = habitHeatmapState(cell, today);
      column.push(cell);
    }
    matrix.push(column);
  }
  return matrix;
}

/* Контрастная галочка для плитки привычки: белая или тёмная, что читаемее. */
export function channelLuminance(channel) {
  const value = Math.min(255, Math.max(0, Number(channel) || 0)) / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex) {
  const text = String(hex || "").replace("#", "");
  if (text.length !== 6) return 0;
  const r = parseInt(text.slice(0, 2), 16);
  const g = parseInt(text.slice(2, 4), 16);
  const b = parseInt(text.slice(4, 6), 16);
  if ([r, g, b].some(value => Number.isNaN(value))) return 0;
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b);
}

export function readableOn(hex) {
  const luminance = relativeLuminance(hex);
  const withWhite = 1.05 / (luminance + 0.05);
  const withBlack = (luminance + 0.05) / 0.05;
  return withBlack >= withWhite ? "#0a0a0a" : "#ffffff";
}

export function habitScheduleLabel(habit) {
  const schedule = scheduleOf(habit);
  if (schedule.type === "daily") return "Каждый день";
  if (schedule.type === "weekdays") {
    const names = HABIT_WEEKDAYS.filter(day => schedule.days.includes(day.iso)).map(day => day.short);
    return names.length ? names.join(", ") : "По дням недели";
  }
  if (schedule.type === "times_per_week") return `${schedule.times} раз в неделю`;
  return schedule.every === 1 ? "Каждый день" : `Раз в ${schedule.every} дн.`;
}

export function buildHabitLogsMap(records) {
  const map = {};
  for (const record of Array.isArray(records) ? records : []) {
    if (!record || typeof record !== "object") continue;
    const habitId = String(record.habitId || "");
    const date = String(record.date || "");
    if (!habitId || !parseISO(date)) continue;
    if (!map[habitId]) map[habitId] = {};
    map[habitId][date] = Math.max(0, Math.round(Number(record.count) || 0));
  }
  return map;
}

export function flattenHabitLogs(logsMap) {
  const records = [];
  for (const [habitId, days] of Object.entries(logsMap || {})) {
    for (const [date, count] of Object.entries(days || {})) {
      if (Number(count) > 0) records.push({ id: `${habitId}:${date}`, habitId, date, count: Math.round(Number(count)) });
    }
  }
  return records;
}

/* ---------- Бэкап на флешку: провайдер «habits» ---------- */
export const HABITS_BACKUP_ID = "habits";
export const HABITS_BACKUP_TYPE = "hub_habits_backup";

export async function exportHabitsBackup() {
  const payload = {
    type: HABITS_BACKUP_TYPE,
    schema_version: "1.0",
    exported_at: new Date().toISOString(),
    habits: [],
    logs: []
  };
  try {
    const db = await openDb();
    const [habits, logs] = await Promise.all([idbAll(db, "habits"), idbAll(db, "logs")]);
    payload.habits = habits.map(normalizeHabit).filter(Boolean);
    payload.logs = logs
      .filter(record => record && typeof record.id === "string" && parseISO(String(record.date || "")))
      .map(record => ({ id: String(record.id), habitId: String(record.habitId || ""), date: String(record.date), count: Math.max(0, Math.round(Number(record.count) || 0)) }))
      .filter(record => record.habitId && record.count > 0);
  } catch { /* без IndexedDB бэкап отдаёт пустой, но валидный набор */ }
  return payload;
}

export async function importHabitsBackup(payload) {
  const data = payload && typeof payload === "object" ? payload : null;
  if (!data || data.type !== HABITS_BACKUP_TYPE) return { habits: 0, logs: 0, skipped: true };
  const habits = (Array.isArray(data.habits) ? data.habits : []).map(normalizeHabit).filter(Boolean);
  const logs = (Array.isArray(data.logs) ? data.logs : [])
    .filter(record => record && typeof record === "object" && typeof record.habitId === "string" && parseISO(String(record.date || "")))
    .map(record => ({ id: `${record.habitId}:${record.date}`, habitId: record.habitId, date: record.date, count: Math.max(0, Math.round(Number(record.count) || 0)) }))
    .filter(record => record.count > 0);
  let written = 0;
  try {
    const db = await openDb();
    for (const habit of habits) { await idbPut(db, "habits", habit); written += 1; }
    for (const record of logs) { await idbPut(db, "logs", record); written += 1; }
  } catch { return { habits: 0, logs: 0, skipped: true }; }
  return { habits: habits.length, logs: logs.length, written };
}

/* v4.7: чистая сводка привязанных привычек для Roadmap «Сегодня» (без UI и без IndexedDB). */
export function linkedHabitsStatus(habits, logsMap, source, dateISO) {
  const out = [];
  for (const habit of Array.isArray(habits) ? habits : []) {
    if (!habit || habit.archived || habit.deleted || habit.autoEvent !== source) continue;
    if (!isHabitScheduledForDate(habit, dateISO)) continue;
    out.push({ id: habit.id, name: habit.name, done: isHabitDone(habit, logsMap || {}, dateISO), count: habitLogCount(logsMap || {}, habit.id, dateISO), goal: habitGoal(habit) });
  }
  return out;
}

export async function readLinkedHabits(source = "roadmap", dateISO = habitDateISO()) {
  try {
    const db = await openDb();
    const [habits, logs] = await Promise.all([idbAll(db, "habits"), idbAll(db, "logs")]);
    return linkedHabitsStatus(habits.map(normalizeHabit).filter(Boolean), buildHabitLogsMap(activeHabitLogs(logs)), source, dateISO);
  } catch { return []; }
}

/* Безголовая авто-отметка: Хаб вызывает её, когда модуль «Привычки» не открыт. */
export async function applyHabitActivity(source, dateISO = habitDateISO()) {
  if (!HABIT_AUTO_EVENTS.includes(source)) return 0;
  if (isFutureHabitDate(dateISO, habitDateISO())) return 0;
  let applied = 0;
  try {
    const db = await openDb();
    const [habits, logs] = await Promise.all([idbAll(db, "habits"), idbAll(db, "logs")]);
    const map = buildHabitLogsMap(activeHabitLogs(logs));
    for (const habit of habits.map(normalizeHabit).filter(Boolean)) {
      if (habit.archived || habit.deleted || habit.autoEvent !== source) continue;
      if (!isHabitScheduledForDate(habit, dateISO) || isHabitDone(habit, map, dateISO)) continue;
      const count = Math.min(20, habitLogCount(map, habit.id, dateISO) + 1);
      await idbPut(db, "logs", { id: `${habit.id}_${dateISO}`, habitId: habit.id, date: dateISO, count, updatedAt: Date.now(), deleted: false });
      applied += 1;
    }
  } catch { /* привычки продолжают работать вручную */ }
  return applied;
}

try { registerBackupProvider(HABITS_BACKUP_ID, exportHabitsBackup, importHabitsBackup); }
catch { /* реестр бэкапа недоступен — привычки продолжают работать локально */ }

/* ---------- Хранилище ---------- */
function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") { reject(new Error("IndexedDB недоступен")); return; }
    let request;
    try { request = indexedDB.open(HABITS_DB_NAME, HABITS_DB_VERSION); }
    catch (error) { reject(error); return; }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("habits")) db.createObjectStore("habits", { keyPath: "id" });
      if (!db.objectStoreNames.contains("logs")) db.createObjectStore("logs", { keyPath: "id" });
    };
    /* v5.13 (I-11): блокировка/обновление схемы в другой вкладке. */
    const timer = setTimeout(() => reject(new Error("Не удалось открыть базу привычек: другая вкладка блокирует базу.")), 5000);
    request.onsuccess = () => {
      clearTimeout(timer);
      const db = request.result;
      try { db.onversionchange = () => { try { db.close(); } catch { /* уже закрыта */ } }; } catch { /* старый браузер */ }
      resolve(db);
    };
    request.onerror = () => { clearTimeout(timer); reject(request.error || new Error("Не удалось открыть базу привычек")); };
    request.onblocked = () => { clearTimeout(timer); reject(new Error("Не удалось открыть базу привычек: другая вкладка блокирует базу.")); };
  });
}

function idbAll(db, store) {
  return new Promise((resolve, reject) => {
    const request = db.transaction(store, "readonly").objectStore(store).getAll();
    request.onsuccess = () => resolve(Array.isArray(request.result) ? request.result : []);
    request.onerror = () => reject(request.error);
  });
}

function idbPut(db, store, value) {
  return new Promise((resolve, reject) => {
    const request = db.transaction(store, "readwrite").objectStore(store).put(value);
    request.onsuccess = () => resolve(true);
    request.onerror = () => reject(request.error);
  });
}

function idbDelete(db, store, key) {
  return new Promise((resolve, reject) => {
    const request = db.transaction(store, "readwrite").objectStore(store).delete(key);
    request.onsuccess = () => resolve(true);
    request.onerror = () => reject(request.error);
  });
}

/* v5.24: восстановление привычек, которые старый Планнер пометил удалёнными
   или архивными. Обычный архив пользователя не трогаем — только явные маркеры. */
export const PLANNER_HABIT_RESTORE_MIGRATION = "v524_restore_planner_deleted_habits";
export function isPlannerDeletedHabit(raw) {
  if (!raw || typeof raw !== "object") return false;
  return raw.plannerDeleted === true || raw.plannerArchived === true ||
    raw.deletedBy === "planner" || raw.archivedBy === "planner" ||
    raw.deletedSource === "planner" || raw.archivedSource === "planner";
}
export function restorePlannerDeletedHabits(list) {
  const restoredIds = [];
  const habits = (Array.isArray(list) ? list : []).map(raw => {
    if (!isPlannerDeletedHabit(raw) || !raw?.id) return raw;
    restoredIds.push(String(raw.id));
    return {
      ...raw,
      archived: false,
      deleted: false,
      deletedAt: 0,
      plannerDeleted: false,
      plannerArchived: false,
      deletedBy: raw.deletedBy === "planner" ? "" : raw.deletedBy,
      archivedBy: raw.archivedBy === "planner" ? "" : raw.archivedBy,
      deletedSource: raw.deletedSource === "planner" ? "" : raw.deletedSource,
      archivedSource: raw.archivedSource === "planner" ? "" : raw.archivedSource,
      restoredBy: PLANNER_HABIT_RESTORE_MIGRATION,
      updatedAt: Math.max(Date.now(), Number(raw.updatedAt || 0) + 1)
    };
  });
  return { habits, restoredIds };
}

function createStore() {
  let db = null;
  let fallback = false;
  const memory = { habits: new Map(), logs: new Map() };
  const cacheKey = store => `hub_habits_cache_${store}`;
  const mirror = (store) => {
    try { localStorage.setItem(cacheKey(store), JSON.stringify([...memory[store].values()])); } catch { /* приватный режим */ }
  };
  const seed = (store) => {
    if (memory[store].size) return;
    try {
      const raw = localStorage.getItem(cacheKey(store));
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) for (const item of parsed) if (item?.id) memory[store].set(item.id, item);
    } catch { /* кэш недоступен */ }
  };
  return {
    async init() {
      if (db || fallback) return;
      try { db = await openDb(); } catch { fallback = true; }
      if (fallback) { seed("habits"); seed("logs"); }
    },
    async all(store) {
      if (db) {
        try {
          const list = await idbAll(db, store);
          for (const item of list) if (item?.id) memory[store].set(item.id, item);
          mirror(store);
          return list;
        } catch { /* переходим к кэшу */ }
      }
      seed(store);
      return [...memory[store].values()];
    },
    async put(store, value) {
      if (!value?.id) return false;
      memory[store].set(value.id, { ...value });
      if (db) { try { await idbPut(db, store, value); } catch { /* останемся на кэше */ } }
      mirror(store);
      return true;
    },
    async remove(store, id) {
      memory[store].delete(id);
      if (db) { try { await idbDelete(db, store, id); } catch { /* останемся на кэше */ } }
      mirror(store);
      return true;
    },
    async replace(store, values) {
      for (const key of [...memory[store].keys()]) await this.remove(store, key);
      for (const value of values || []) await this.put(store, value);
      return true;
    }
  };
}

/* ---------- v5.10 (ECO-01 / ECO-02): привычки как живые дела Планнера ----------
   Привычка НЕ дублируется в hub_planner_db: Планнер каждый раз читает hub_habits_db
   и проецирует только те привычки, у которых syncToPlanner === true и которые
   запланированы на выбранную дату (daily / weekdays / times_per_week / every_n_days). */

export const HABIT_PLANNER_TAGS = Object.freeze(["Личное", "Работа", "Учёба", "Дом", "Покупки"]);
export const HABIT_PLANNER_CAT_DEFAULT = "Личное";
const HABIT_PLANNER_ALIASES = Object.freeze({ "Здоровье": "Дом" });
export const ROADMAP_HABIT_NAME = "IELTS Roadmap";
const PLANNER_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function normalizePlannerCat(value) {
  const raw = String(value || "").trim();
  const resolved = HABIT_PLANNER_ALIASES[raw] || raw;
  return HABIT_PLANNER_TAGS.includes(resolved) ? resolved : HABIT_PLANNER_CAT_DEFAULT;
}

export function normalizePlannerTime(value) {
  const raw = String(value || "").trim();
  return PLANNER_TIME_RE.test(raw) ? raw : "";
}

/* Сколько отметок писать в лог: выполнение доводит до цели, снятие возвращает к нулю. */
export function plannerHabitLogCount(habit, done) {
  return done ? habitGoal(habit) : 0;
}

/* Чистая проекция для Планнера — без DOM и без IndexedDB. */
export function plannerLinkedHabits(habits, logsMap, dateISO) {
  const out = [];
  for (const habit of Array.isArray(habits) ? habits : []) {
    if (!habit || typeof habit !== "object") continue;
    if (habit.archived || habit.deleted) continue;
    if (!habit.syncToPlanner) continue;
    if (!isHabitScheduledForDate(habit, dateISO)) continue;
    const goal = habitGoal(habit);
    const count = habitLogCount(logsMap || {}, habit.id, dateISO);
    out.push({
      id: "habit:" + habit.id,
      habitId: habit.id,
      date: String(dateISO || ""),
      title: String(habit.name || "Привычка").slice(0, 80),
      time: normalizePlannerTime(habit.plannerTime),
      tag: normalizePlannerCat(habit.plannerCat),
      done: count >= goal,
      count,
      goal
    });
  }
  return out.sort((a, b) => {
    const at = a.time || "99:99", bt = b.time || "99:99";
    if (at !== bt) return at < bt ? -1 : 1;
    return a.title.localeCompare(b.title, "ru");
  });
}

/* Живое чтение привычек и отметок для одной даты Планнера. */
export async function readPlannerLinkedHabits(dateISO = habitDateISO()) {
  try {
    const db = await openDb();
    const [habits, logs] = await Promise.all([idbAll(db, "habits"), idbAll(db, "logs")]);
    const map = buildHabitLogsMap(activeHabitLogs(logs));
    return plannerLinkedHabits(habits.map(normalizeHabit).filter(Boolean), map, dateISO);
  } catch { return []; }
}

/* Обратная связь: отметка привычки из Планнера сразу ложится в журнал hub_habits_db. */
export async function setHabitDoneForDate(habit, dateISO, done) {
  const habitId = String(habit?.habitId || habit?.id || "");
  const date = String(dateISO || "");
  if (!habitId || !parseISO(date)) return false;
  const count = Math.min(20, Math.max(0, plannerHabitLogCount(habit, Boolean(done))));
  const record = { id: `${habitId}_${date}`, habitId, date, count, updatedAt: Date.now(), deleted: count === 0 };
  try {
    const db = await openDb();
    await idbPut(db, "logs", record);
    return true;
  } catch { return false; }
}

/* v5.10 (ECO-02): одна привычка «IELTS Roadmap» с autoEvent: "roadmap" — без дублей. */
export async function hasRoadmapHabit() {
  try {
    const db = await openDb();
    const rows = await idbAll(db, "habits");
    return rows.map(normalizeHabit).filter(Boolean).some(habit => !habit.deleted && habit.autoEvent === "roadmap");
  } catch { return false; }
}

export async function ensureRoadmapHabit({ name = ROADMAP_HABIT_NAME } = {}) {
  try {
    const db = await openDb();
    const rows = (await idbAll(db, "habits")).map(normalizeHabit).filter(Boolean);
    const existing = rows.find(habit => !habit.deleted && habit.autoEvent === "roadmap");
    if (existing) return { id: existing.id, created: false };
    const record = normalizeHabit({
      id: "hab_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name,
      note: "Отмечается само, когда закрыто дело дня Roadmap.",
      icon: "book",
      color: "moss",
      schedule: { type: "daily", days: [1, 3, 5], times: 3, every: 2 },
      goal: 1,
      startDate: habitDateISO(),
      createdAt: Date.now(),
      autoEvent: "roadmap"
    });
    if (!record) return { id: "", created: false };
    await idbPut(db, "habits", record);
    return { id: record.id, created: true };
  } catch { return { id: "", created: false }; }
}

export function normalizeHabit(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = String(raw.id || "");
  if (!id) return null;
  const scheduleRaw = raw.schedule && typeof raw.schedule === "object" ? raw.schedule : {};
  const schedule = scheduleOf({ schedule: scheduleRaw });
  return {
    id,
    name: String(raw.name || "").trim().slice(0, 80) || "Привычка",
    note: String(raw.note || "").trim().slice(0, 200),
    icon: resolveHabitIcon(raw.icon, raw.name),
    color: HABIT_COLORS.some(entry => entry.id === raw.color) ? raw.color : "clay",
    schedule: { type: schedule.type, days: schedule.days, times: schedule.times, every: schedule.every },
    goal: habitGoal(raw),
    startDate: typeof raw.startDate === "string" && parseISO(raw.startDate) ? raw.startDate : habitDateISO(),
    createdAt: Number(raw.createdAt || 0) || Date.now(),
    order: Number(raw.order || 0) || 0,
    archived: Boolean(raw.archived),
    autoEvent: HABIT_AUTO_EVENTS.includes(raw.autoEvent) ? raw.autoEvent : "",
    /* v5.10 (ECO-01): необязательная проекция в дела Планнера. В hub_planner_db ничего не копируется. */
    syncToPlanner: raw.syncToPlanner === true,
    plannerCat: normalizePlannerCat(raw.plannerCat),
    plannerTime: normalizePlannerTime(raw.plannerTime),
    /* v4.6: заморозка серии — ручные дни паузы и число автозаморозок в месяц (0–3, по умолчанию 2). */
    frozenDates: normalizeFrozenDates(raw.frozenDates),
    freezePerMonth: raw.freezePerMonth === undefined || raw.freezePerMonth === null
      ? HABIT_FREEZE_DEFAULT : Math.min(HABIT_FREEZE_MAX, Math.max(0, Math.round(Number(raw.freezePerMonth)) || 0)),
    /* v4.4 (P0-3): версия записи и надгробие — без них синхронизация воскрешала удалённое. */
    updatedAt: Number(raw.updatedAt || 0) || Number(raw.createdAt || 0) || Date.now(),
    deleted: Boolean(raw.deleted),
    deletedAt: Number(raw.deletedAt || 0) || 0
  };
}

/* ---------- Чистое слияние привычек и отметок (P0-3) ---------- */
export function habitRecordTime(record) {
  const value = Number(record?.updatedAt || 0);
  return Number.isFinite(value) ? value : 0;
}

function newerWins(localRecord, remoteRecord) {
  const localTime = habitRecordTime(localRecord);
  const remoteTime = habitRecordTime(remoteRecord);
  return remoteTime > localTime ? remoteRecord : localRecord;
}

/* Слияние по id с учётом updatedAt: удалённая привычка НЕ воскресает более старой записью. */
export function mergeHabitRecords(localList, remoteList) {
  const byId = new Map();
  for (const raw of Array.isArray(localList) ? localList : []) {
    const record = normalizeHabit(raw);
    if (record) byId.set(record.id, record);
  }
  for (const raw of Array.isArray(remoteList) ? remoteList : []) {
    const record = normalizeHabit(raw);
    if (!record) continue;
    const current = byId.get(record.id);
    byId.set(record.id, current ? normalizeHabit(newerWins(current, record)) : record);
  }
  return [...byId.values()];
}

/* Отметка дня: ключ `${habitId}_${dateISO}`, значение { count, updatedAt }.
   Ноль — это надгробие (deleted), а не повод удалить документ и потерять факт удаления. */
export function normalizeHabitLogRecord(raw) {
  if (!raw || typeof raw !== "object") return null;
  const habitId = String(raw.habitId || "").trim();
  const date = String(raw.date || "");
  if (!habitId || !parseISO(date)) return null;
  const count = Math.max(0, Math.min(20, Math.round(Number(raw.count) || 0)));
  return {
    id: `${habitId}_${date}`,
    habitId,
    date,
    count,
    updatedAt: Number(raw.updatedAt || 0) || Date.now(),
    deleted: Boolean(raw.deleted) || count === 0
  };
}

export function mergeHabitLogRecords(localList, remoteList) {
  const byId = new Map();
  for (const raw of Array.isArray(localList) ? localList : []) {
    const record = normalizeHabitLogRecord(raw);
    if (record) byId.set(record.id, record);
  }
  for (const raw of Array.isArray(remoteList) ? remoteList : []) {
    const record = normalizeHabitLogRecord(raw);
    if (!record) continue;
    const current = byId.get(record.id);
    byId.set(record.id, current ? normalizeHabitLogRecord(newerWins(current, record)) : record);
  }
  return [...byId.values()];
}

export function activeHabitLogs(records) {
  return (Array.isArray(records) ? records : []).filter(record => record && !record.deleted && Number(record.count) > 0);
}

let activeThemeId = "rammstein";

function colorHex(colorId) {
  return resolveHabitColor(colorId, activeThemeId, document.documentElement.dataset.mode || "");
}

function svgIcon(name, { size = 20, className = "" } = {}) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.7");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  if (className) svg.setAttribute("class", className);
  for (const d of ICON_PATHS[name] || ICON_PATHS.target) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  for (const d of DUOTONE_DETAILS[name] || []) {
    const detail = document.createElementNS(SVG_NS, "path");
    detail.setAttribute("d", d);
    detail.setAttribute("stroke-width", "1.05");
    detail.setAttribute("opacity", "0.38");
    detail.dataset.detail = "duotone";
    svg.append(detail);
  }
  return svg;
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = String(value);
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key === "style") applySafeStyle(node, value);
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

/* v5.26: MONOLITH duotone fine-line flame for every visible streak. */
function createHabitFlameIcon(size = 13, className = "habits-flame", testId = "") {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", className);
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.7");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  if (testId) svg.setAttribute("data-testid", testId);
  const flame = document.createElementNS(SVG_NS, "path");
  flame.setAttribute("d", "M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5Z");
  flame.setAttribute("fill", "currentColor");
  flame.setAttribute("fill-opacity", "0.16");
  svg.append(flame);
  return svg;
}

function habitStreakWithFlame(text, className = "habits-streak", testId = "") {
  const wrap = el("span", { class: className });
  wrap.append(createHabitFlameIcon(13, "habits-flame", testId), el("span", { class: "habits-streak-text", text }));
  return wrap;
}

function habitSmallWithFlame(text, showFlame = false, testId = "") {
  const small = el("small", { class: "habits-subline" + (showFlame ? " has-flame" : "") });
  if (showFlame) small.append(createHabitFlameIcon(12, "habits-flame", testId));
  small.append(el("span", { text }));
  return small;
}

/* ---------- UI ---------- */
let mounted = null;

export async function mount(container, ctx = {}) {
  unmount();
  const store = createStore();
  await store.init();
  const root = el("div", { class: "habits-root", "data-testid": "habits-root" });
  const state = {
    view: "list",
    window: HABIT_WINDOW_DEFAULT,
    offset: 0,
    dateMode: (() => { try { const v = localStorage.getItem(HABIT_DATE_MODE_LS); return HABIT_DATE_MODES.includes(v) ? v : "both"; } catch { return "both"; } })(),
    screen: "board",
    range: 7,
    habits: [],
    logs: {},
    syncing: false
  };
  const todayISO = () => habitDateISO();
  const notify = message => { try { ctx.notify?.(message); } catch { /* уведомление не критично */ } };
  const playSound = type => { try { ctx.app?.sound?.playUi?.(type); } catch { /* звук запрещён настройками */ } };
  const syncTheme = () => {
    try { activeThemeId = typeof ctx.theme === "function" ? (ctx.theme() || "rammstein") : "rammstein"; }
    catch { activeThemeId = "rammstein"; }
  };
  syncTheme();
  const activeHabits = () => state.habits.filter(habit => !habit.archived && !habit.deleted).sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);

  let rerenderTimer = 0;
  const rerender = () => {
    if (!mounted) return;
    if (rerenderTimer) clearTimeout(rerenderTimer);
    rerenderTimer = setTimeout(() => { rerenderTimer = 0; if (mounted) paint(); }, 0);
  };

  async function loadAll() {
    const [habits, logs] = await Promise.all([store.all("habits"), store.all("logs")]);
    state.habits = habits.map(normalizeHabit).filter(Boolean);
    const cleaned = cleanFutureHabitLogs(logs, todayISO(), Date.now());
    if (cleaned.changed) {
      for (const record of cleaned.tombstones) await store.put("logs", record);
      scheduleCloudSync();
    }
    state.logs = buildHabitLogsMap(activeHabitLogs(cleaned.records));
  }

  async function recoverPlannerDeletedHabits() {
    try {
      if (globalThis.localStorage?.getItem("hub_habits_migration_" + PLANNER_HABIT_RESTORE_MIGRATION) === "1") return 0;
      const raw = await store.all("habits");
      const result = restorePlannerDeletedHabits(raw);
      if (!result.restoredIds.length) {
        try { globalThis.localStorage?.setItem("hub_habits_migration_" + PLANNER_HABIT_RESTORE_MIGRATION, "1"); } catch { /* приватный режим */ }
        return 0;
      }
      const byId = new Map(result.habits.map(habit => [habit.id, habit]));
      for (const id of result.restoredIds) await store.put("habits", byId.get(id));
      try { globalThis.localStorage?.setItem("hub_habits_migration_" + PLANNER_HABIT_RESTORE_MIGRATION, "1"); } catch { /* приватный режим */ }
      scheduleCloudSync();
      notify("Восстановлены привычки, скрытые старым Планнером.");
      return result.restoredIds.length;
    } catch { return 0; }
  }

  function saveHabitRecord(habit) {
    return store.put("habits", { ...habit });
  }

  async function saveHabit(habit) {
    const record = normalizeHabit({ ...habit, updatedAt: Date.now() });
    if (!record) return null;
    const index = state.habits.findIndex(item => item.id === record.id);
    if (index >= 0) state.habits.splice(index, 1, record);
    else state.habits.push(record);
    await saveHabitRecord(record);
    scheduleCloudSync();
    paint();
    return record;
  }

  async function setLog(habit, dateISO, count) {
    if (isFutureHabitDate(dateISO, todayISO())) return false;
    const habitId = habit.id;
    const value = Math.max(0, Math.min(20, Math.round(Number(count) || 0)));
    if (!state.logs[habitId]) state.logs[habitId] = {};
    if (value === 0) delete state.logs[habitId][dateISO];
    else state.logs[habitId][dateISO] = value;
    /* v4.4 (P0-3): ноль пишется надгробием, а не удаляется — иначе pull возвращал снятую отметку. */
    const record = { id: `${habitId}_${dateISO}`, habitId, date: dateISO, count: value, updatedAt: Date.now(), deleted: value === 0 };
    await store.put("logs", record);
    scheduleCloudSync();
    paint();
  }

  /* v5.26: фейерверк живёт в fixed-слое document.body, поэтому paint() его не стирает. */
  function triggerHabitFirework(anchor, color = "#d8b46a") {
    try {
      const rect = anchor?.getBoundingClientRect?.();
      const visible = rect && (rect.width > 0 || rect.height > 0);
      const cx = visible ? rect.left + rect.width / 2 : globalThis.innerWidth / 2;
      const cy = visible ? rect.top + rect.height / 2 : globalThis.innerHeight / 2;
      const reduced = Boolean(globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
      const host = el("div", {
        class: "habits-firework-layer" + (reduced ? " is-reduced" : ""),
        "aria-hidden": "true",
        "data-testid": "habit-firework-layer"
      });
      host.style.setProperty("--fx-accent", color);
      if (reduced) {
        const halo = el("span", { class: "habits-firework-halo" });
        halo.style.left = `${cx}px`;
        halo.style.top = `${cy}px`;
        host.append(halo);
        document.body.append(host);
        setTimeout(() => host.remove(), 290);
        return host;
      }
      const ring = el("span", { class: "habits-firework-ring" });
      ring.style.left = `${cx}px`;
      ring.style.top = `${cy}px`;
      if (typeof ring.animate === "function") {
        ring.animate([
          { transform: "scale(1)", opacity: .86 },
          { transform: "scale(4.22)", opacity: 0 }
        ], { duration: 760, easing: "cubic-bezier(.12,.68,.22,1)", fill: "forwards" });
      } else ring.classList.add("is-css-fallback");
      host.append(ring);
      const palette = [color, "#E6C27A", "#FFF7E8", "#F6DF9E"];
      for (let i = 0; i < 20; i += 1) {
        const star = i % 3 === 0;
        const particle = el(star ? "i" : "span", {
          class: "habits-firework-particle " + (star ? "is-star" : "is-spark"),
          "data-kind": star ? "star" : "spark"
        });
        const angle = (Math.PI * 2 * i) / 20 + (Math.random() - .5) * .34;
        const distance = 36 + Math.random() * 52;
        const dx = Math.cos(angle) * distance;
        const dy = Math.sin(angle) * distance;
        const gravity = 12 + Math.random() * 12;
        particle.style.left = `${cx}px`;
        particle.style.top = `${cy}px`;
        particle.style.background = palette[i % palette.length];
        particle.style.color = palette[i % palette.length];
        particle.style.setProperty("--fx-x", `${dx.toFixed(1)}px`);
        particle.style.setProperty("--fx-y", `${(dy + gravity).toFixed(1)}px`);
        particle.style.setProperty("--fx-mx", `${(dx * .32).toFixed(1)}px`);
        particle.style.setProperty("--fx-my", `${(dy * .32).toFixed(1)}px`);
        const duration = 750 + Math.random() * 80;
        const delay = Math.random() * 35;
        if (typeof particle.animate === "function") {
          particle.animate([
            { transform: "translate(0, 0) scale(.34)", opacity: 0, offset: 0 },
            { transform: `translate(${(dx * .32).toFixed(1)}px, ${(dy * .32).toFixed(1)}px) scale(1)`, opacity: 1, offset: .14 },
            { transform: `translate(${dx.toFixed(1)}px, ${(dy + gravity).toFixed(1)}px) scale(.16)`, opacity: 0, offset: 1 }
          ], { duration, delay, easing: "cubic-bezier(.14,.72,.2,1)", fill: "forwards" });
        } else particle.classList.add("is-css-fallback");
        host.append(particle);
      }
      document.body.append(host);
      setTimeout(() => host.remove(), 900);
      return host;
    } catch { return null; }
  }

  async function toggleHabit(habit, dateISO, anchor = null) {
    if (isFutureHabitDate(dateISO, todayISO())) { notify("Будущий день ещё не наступил."); return false; }
    const count = habitLogCount(state.logs, habit.id, dateISO);
    const goal = habitGoal(habit);
    if (count >= goal) await setLog(habit, dateISO, 0);
    else {
      const completes = count + 1 >= goal;
      if (completes) triggerHabitFirework(anchor, colorHex(habit.color));
      await setLog(habit, dateISO, count + 1);
      if (completes) playSound("good");
      else playSound("tap");
    }
  }

  /* ---------- Облако: личная секция users/{uid}/hub_sync/habits ---------- */
  let cloudTimer = 0;
  function scheduleCloudSync() {
    let status;
    try { status = ctx.hub?.cloud?.status?.() || {}; } catch { status = {}; }
    if (status.status !== "signed") return;
    try { if (ctx.hub?.cloud?.isPaused?.()) return; } catch { /* без паузы */ }
    if (cloudTimer) clearTimeout(cloudTimer);
    cloudTimer = setTimeout(() => { cloudTimer = 0; void pushCloud(); }, 1500);
  }

  async function pushCloud() {
    let cloud = null;
    try { cloud = ctx.hub?.cloud; } catch { return; }
    if (!cloud) return;
    try {
      state.syncing = true;
      const habitMap = {};
      for (const habit of state.habits) habitMap[habit.id] = habit;
      const logRecords = (await store.all("logs")).map(normalizeHabitLogRecord).filter(Boolean);
      const logMap = {};
      for (const record of logRecords) logMap[record.id] = record;
      /* v5.12: единый путь через очередь. Облачный слой сам делает pull → merge → push
         и не пропускает запись до гидратации аккаунта. */
      const queued = cloud.enqueue("habits", { habits: habitMap, logs: logMap });
      if (!queued?.ok) throw new Error(queued?.reason || "enqueue");
      const result = await cloud.flush();
      if (result && result.ok === false && result.reason !== "idle" && result.reason !== "paused") {
        notify(`Не удалось синхронизировать привычки: ${result.reason === "hydrating" ? "ждём сверку облака" : "повторим позже"}.`);
      }
    } catch { notify("Не удалось сохранить привычки в облако. Локальные данные сохранены."); }
    finally { state.syncing = false; }
  }

  async function pullCloud(trigger) {
    let cloud = null;
    try { cloud = ctx.hub?.cloud; } catch { return; }
    if (!cloud) return;
    const status = (() => { try { return cloud.status(); } catch { return {}; } })();
    if (status.status !== "signed") { notify("Привычки синхронизируются после входа в Google."); return; }
    if (trigger) trigger.disabled = true;
    try {
      const data = await cloud.pull("habits");
      if (data) {
        /* v4.4 (P0-3): слияние по id и updatedAt. Поддержаны и старые массивы (schema 1),
           и новые карты (schema 2), поэтому обновление не теряет данные. */
        const remoteHabits = Array.isArray(data.habits)
          ? data.habits
          : Object.values(data.habits && typeof data.habits === "object" ? data.habits : {});
        const remoteLogs = Array.isArray(data.logs)
          ? data.logs
          : Object.values(data.logs && typeof data.logs === "object" ? data.logs : {});
        const localHabits = await store.all("habits");
        const localLogs = await store.all("logs");
        const mergedHabits = mergeHabitRecords(localHabits, remoteHabits);
        const cleanedLogs = cleanFutureHabitLogs(mergeHabitLogRecords(localLogs, remoteLogs), todayISO(), Date.now());
        state.habits = mergedHabits.filter(habit => !habit.deleted);
        state.logs = buildHabitLogsMap(activeHabitLogs(cleanedLogs.records));
        await store.replace("habits", mergedHabits);
        await store.replace("logs", cleanedLogs.records);
        if (cleanedLogs.changed) scheduleCloudSync();
        notify("Привычки синхронизированы.");
      } else {
        await pushCloud();
        notify("Привычки сохранены в облако.");
      }
    } catch { notify("Не удалось синхронизировать привычки."); }
    finally {
      if (trigger) trigger.disabled = false;
      paint();
    }
  }

  /* ---------- Диалог привычки ---------- */
  function openHabitDialog(existing = null) {
    const draft = existing
      ? { ...existing, schedule: { ...existing.schedule } }
      : {
        id: `hab_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        name: "", note: "", icon: "target", color: "moss",
        schedule: { type: "daily", days: [1, 3, 5], times: 3, every: 3 },
        goal: 1, startDate: habitDateISO(), createdAt: Date.now(), order: activeHabits().length, archived: false, autoEvent: "",
        syncToPlanner: false, plannerCat: HABIT_PLANNER_CAT_DEFAULT, plannerTime: "",
        frozenDates: [], freezePerMonth: HABIT_FREEZE_DEFAULT
      };
    let icon = draft.icon;
    let iconTouched = false;
    let color = draft.color;
    let scheduleType = draft.schedule.type;
    let scheduleDays = [...draft.schedule.days];
    let scheduleTimes = draft.schedule.times;
    let scheduleEvery = draft.schedule.every;
    let goal = draft.goal;
    let autoEvent = draft.autoEvent || "";
    /* v5.10 (ECO-01): тихая проекция в дела Планнера — по желанию, по умолчанию выключена. */
    let syncToPlanner = draft.syncToPlanner === true;
    let plannerCat = normalizePlannerCat(draft.plannerCat);
    let plannerTime = normalizePlannerTime(draft.plannerTime);
    let frozenDates = normalizeFrozenDates(draft.frozenDates);
    let freezePerMonth = Number.isFinite(Number(draft.freezePerMonth)) ? Math.min(HABIT_FREEZE_MAX, Math.max(0, Number(draft.freezePerMonth))) : HABIT_FREEZE_DEFAULT;

    const dialog = el("dialog", { class: "habits-dialog", "aria-label": "Привычка" });
    const head = el("div", { class: "sheet-heading" });
    const closeBtn = el("button", { type: "button", text: "Закрыть" });
    closeBtn.addEventListener("click", () => dialog.close());
    const existingStreak = existing ? calculateHabitStreak(existing, state.logs, todayISO()) : 0;
    if (existing && existingStreak >= 1) {
      head.append(
        el("h2", { text: "Изменить привычку" }),
        habitStreakWithFlame(`Серия ${existingStreak}`, "habits-dialog-streak", "habit-dialog-flame"),
        closeBtn
      );
    } else head.append(el("h2", { text: existing ? "Изменить привычку" : "Новая привычка" }), closeBtn);

    const nameInput = el("input", { type: "text", placeholder: "Например: вода 8 стаканов", "aria-label": "Название привычки", "data-testid": "habit-name", value: draft.name });
    const noteInput = el("input", { type: "text", placeholder: "Заметка (необязательно)", "aria-label": "Заметка", value: draft.note });

    /* v4.5: 74 иконки в 7 категориях + поиск по русскому названию. */
    const iconTools = el("div", { class: "habits-icon-tools" });
    const iconSearch = el("input", {
      type: "search", class: "habits-icon-search", placeholder: "Поиск иконки: пол, кофе, бритва, вода…",
      "aria-label": "Поиск иконки", "data-testid": "habit-icon-search", autocomplete: "off"
    });
    const iconChips = el("div", { class: "habits-icon-chips", role: "tablist", "aria-label": "Категории иконок" });
    const iconGrid = el("div", { class: "habits-icon-grid", role: "radiogroup", "aria-label": "Иконка" });
    let activeCat = "all";
    let query = "";

    const catChips = [{ id: "all", name: "Все" }, ...HABIT_ICON_CATEGORIES];
    for (const category of catChips) {
      const chip = el("button", {
        type: "button", class: "habits-icon-chip", role: "tab",
        "aria-selected": String(category.id === "all"),
        "data-cat": category.id,
        "data-testid": "habit-icon-cat-" + category.id
      }, category.name);
      chip.addEventListener("click", () => {
        activeCat = category.id;
        for (const other of iconChips.children) other.setAttribute("aria-selected", String(other === chip));
        renderIcons();
      });
      iconChips.append(chip);
    }

    function pickIcon(name, button) {
      icon = name; iconTouched = true;
      for (const other of iconGrid.children) other.setAttribute("aria-checked", "false");
      button.setAttribute("aria-checked", "true");
    }

    function renderIcons() {
      iconGrid.replaceChildren();
      const list = query
        ? searchHabitIcons(query)
        : (activeCat === "all" ? HABIT_ICONS : habitIconsByCategory(activeCat).map(item => (typeof item === "string" ? item : item?.id)).filter(Boolean));
      for (const name of list) {
        const label = HABIT_ICON_LABELS[name] || name;
        const btn = el("button", {
          type: "button", class: "habits-icon-btn", role: "radio", title: label,
          "aria-checked": String(name === icon), "aria-label": label,
          "data-testid": "habit-icon-" + name
        });
        btn.append(svgIcon(name, { size: 28 }));
        btn.addEventListener("click", () => pickIcon(name, btn));
        iconGrid.append(btn);
      }
      if (!iconGrid.children.length) {
        iconGrid.append(el("p", { class: "habits-icon-empty" }, "Ничего не найдено — попробуйте другое слово."));
      }
    }

    iconSearch.addEventListener("input", () => {
      query = iconSearch.value.trim();
      renderIcons();
    });
    iconTools.append(iconSearch, iconChips);
    renderIcons();
    /* v5.9: пока иконку не выбрали вручную, она подбирается по названию («Пропылесосить» → пылесос). */
    nameInput.addEventListener("input", () => {
      if (iconTouched) return;
      const guess = suggestHabitIcon(nameInput.value);
      if (guess && guess !== icon) { icon = guess; renderIcons(); }
    });

    const colorGrid = el("div", { class: "habits-color-grid", role: "radiogroup", "aria-label": "Цвет" });
    for (const entry of HABIT_COLORS) {
      const btn = el("button", { type: "button", class: "habits-color-btn", role: "radio", "aria-checked": String(entry.id === color), "aria-label": entry.id, "data-testid": "habit-color-" + entry.id });
      const swatch = resolveHabitColor(entry.id, activeThemeId);
      btn.style.background = swatch;
      btn.style.color = readableOn(swatch);
      btn.append(svgIcon("check", { size: 14 }));
      btn.addEventListener("click", () => {
        color = entry.id;
        for (const other of colorGrid.children) other.setAttribute("aria-checked", "false");
        btn.setAttribute("aria-checked", "true");
      });
      colorGrid.append(btn);
    }

    const scheduleRow = el("div", { class: "habits-seg", role: "radiogroup", "aria-label": "Расписание" });
    const scheduleLabels = [["daily", "Каждый день"], ["weekdays", "По дням"], ["times_per_week", "X в неделю"], ["every_n_days", "Раз в N"]];
    const params = el("div", { class: "habits-params" });
    const renderParams = () => {
      params.replaceChildren();
      if (scheduleType === "weekdays") {
        const row = el("div", { class: "habits-weekdays", role: "group", "aria-label": "Дни недели" });
        for (const day of HABIT_WEEKDAYS) {
          const btn = el("button", { type: "button", class: "habits-weekday", "aria-pressed": String(scheduleDays.includes(day.iso)), text: day.short, "data-testid": "habit-day-" + day.iso });
          btn.addEventListener("click", () => {
            scheduleDays = scheduleDays.includes(day.iso) ? scheduleDays.filter(value => value !== day.iso) : [...scheduleDays, day.iso].sort((a, b) => a - b);
            btn.setAttribute("aria-pressed", String(scheduleDays.includes(day.iso)));
          });
          row.append(btn);
        }
        params.append(row);
      } else if (scheduleType === "times_per_week") {
        const input = el("input", { type: "number", min: "1", max: "7", value: String(scheduleTimes), "aria-label": "Сколько раз в неделю" });
        input.addEventListener("input", () => { scheduleTimes = Math.min(7, Math.max(1, Number(input.value) || 1)); });
        params.append(el("label", { class: "habits-inline" }, el("span", { text: "Раз в неделю" }), input));
      } else if (scheduleType === "every_n_days") {
        const input = el("input", { type: "number", min: "1", max: "60", value: String(scheduleEvery), "aria-label": "Раз в сколько дней" });
        input.addEventListener("input", () => { scheduleEvery = Math.min(60, Math.max(1, Number(input.value) || 1)); });
        params.append(el("label", { class: "habits-inline" }, el("span", { text: "Раз в N дней" }), input));
      }
    };
    for (const [value, label] of scheduleLabels) {
      const btn = el("button", { type: "button", role: "radio", "aria-checked": String(value === scheduleType), text: label, "data-testid": "habit-sched-" + value });
      btn.addEventListener("click", () => {
        scheduleType = value;
        for (const other of scheduleRow.children) other.setAttribute("aria-checked", "false");
        btn.setAttribute("aria-checked", "true");
        renderParams();
      });
      scheduleRow.append(btn);
    }
    renderParams();

    const goalInput = el("input", { type: "number", min: "1", max: "20", value: String(goal), "aria-label": "Цель на день", "data-testid": "habit-goal" });
    goalInput.addEventListener("input", () => { goal = Math.min(20, Math.max(1, Number(goalInput.value) || 1)); });

    const autoSel = el("select", { "aria-label": "Авто-отметка по событию Хаба" });
    for (const [value, label] of [["", "Выключено"], ["reader", HABIT_AUTO_LABELS.reader], ["roadmap", "🗺️ Привязать к Roadmap (дело дня)"], ["news", HABIT_AUTO_LABELS.news], ["math", HABIT_AUTO_LABELS.math]]) {
      autoSel.append(el("option", { value, text: label }));
    }
    autoSel.value = autoEvent;
    autoSel.addEventListener("change", () => { autoEvent = autoSel.value; });

    /* ---------- v5.10 (ECO-01): «Показывать в делах (Планнере)» ---------- */
    const syncInput = el("input", { type: "checkbox", id: "habit-sync-planner", "data-testid": "habit-sync-planner", checked: syncToPlanner });
    const syncRow = el("label", { class: "habits-planner-toggle", for: "habit-sync-planner" },
      el("span", { class: "habits-planner-toggle-text", text: "Показывать в делах (Планнере)" }),
      syncInput, el("span", { class: "habits-planner-pill", "aria-hidden": "true" }));

    const plannerCatSel = el("select", { "aria-label": "Сфера в Планнере", "data-testid": "habit-planner-cat" });
    for (const tag of HABIT_PLANNER_TAGS) plannerCatSel.append(el("option", { value: tag, text: tag }));
    plannerCatSel.value = plannerCat;
    plannerCatSel.addEventListener("change", () => { plannerCat = normalizePlannerCat(plannerCatSel.value); });

    const plannerTimeInput = el("input", { type: "time", value: plannerTime, "aria-label": "Время (необязательно)", "data-testid": "habit-planner-time" });
    plannerTimeInput.addEventListener("input", () => { plannerTime = normalizePlannerTime(plannerTimeInput.value); });
    plannerTimeInput.addEventListener("change", () => { plannerTime = normalizePlannerTime(plannerTimeInput.value); });

    const plannerFields = el("div", { class: "habits-planner-fields", hidden: !syncToPlanner },
      el("label", { class: "habits-field" }, el("span", { class: "habits-label", text: "Сфера в Планнере" }), plannerCatSel),
      el("label", { class: "habits-field" }, el("span", { class: "habits-label", text: "Время (необязательно)" }), plannerTimeInput));
    const syncPlannerState = () => {
      syncToPlanner = Boolean(syncInput.checked);
      plannerFields.hidden = !syncToPlanner;
      plannerFields.classList.toggle("is-revealed", syncToPlanner);
    };
    syncInput.addEventListener("change", syncPlannerState);
    syncPlannerState();

    const plannerBox = el("div", { class: "habits-planner-box" }, syncRow, plannerFields);

    /* v4.6: «Заморозка серии» — спокойная защита без очков и штрафов. */
    const freezeSel = el("select", { "aria-label": "Автозаморозок в месяц", "data-testid": "habit-freeze-per-month" });
    for (let n = 0; n <= HABIT_FREEZE_MAX; n += 1) freezeSel.append(el("option", { value: String(n), text: n === 0 ? "Выключены" : `${n} в месяц` }));
    freezeSel.value = String(freezePerMonth);
    freezeSel.addEventListener("change", () => { freezePerMonth = Number(freezeSel.value) || 0; });
    const freezeNote = el("p", { class: "habits-freeze-note", role: "status" });
    const refreshFreezeNote = () => {
      const todayFrozen = frozenDates.includes(todayISO());
      freezeToday.textContent = todayFrozen ? "❄ Снять паузу с сегодня" : "❄ Пауза на сегодня";
      freezeToday.setAttribute("aria-pressed", String(todayFrozen));
      freezeNote.textContent = frozenDates.length ? `Дней паузы: ${frozenDates.length}. Они не растят серию и не рвут её.` : "Дни паузы не растят серию и не рвут её.";
    };
    const freezeToday = el("button", { type: "button", class: "habits-secondary", "data-testid": "habit-freeze-today" });
    freezeToday.addEventListener("click", () => { frozenDates = toggleFrozenDate({ frozenDates }, todayISO()); refreshFreezeNote(); });
    const freezeVacation = el("button", { type: "button", class: "habits-secondary", text: "Был в отпуске: заморозить пропуски", "data-testid": "habit-freeze-vacation" });
    freezeVacation.addEventListener("click", () => { frozenDates = freezeMissedDays({ ...draft, frozenDates }, state.logs, todayISO()); refreshFreezeNote(); });
    refreshFreezeNote();
    const freezeBox = el("div", { class: "habits-field habits-freeze" },
      el("span", { class: "habits-label", text: "❄ Заморозка серии" }), freezeSel, freezeToday, freezeVacation, freezeNote);

    const error = el("p", { class: "habits-error", hidden: true });
    const submit = el("button", { type: "button", class: "habits-primary", text: existing ? "Сохранить" : "Создать привычку", "data-testid": "habit-save" });
    submit.addEventListener("click", () => {
      const name = String(nameInput.value || "").trim();
      if (!name) { error.textContent = "Дайте привычке название."; error.hidden = false; nameInput.focus(); return; }
      if (scheduleType === "weekdays" && !scheduleDays.length) { error.textContent = "Выберите хотя бы один день."; error.hidden = false; return; }
      void saveHabit({
        ...draft, name, note: String(noteInput.value || "").trim(), icon: iconTouched ? icon : (existing ? resolveHabitIcon(icon, name) : (suggestHabitIcon(name) || (icon === "target" ? "checklist" : icon))), color,
        schedule: { type: scheduleType, days: scheduleDays, times: scheduleTimes, every: scheduleEvery },
        goal, autoEvent, syncToPlanner, plannerCat, plannerTime, frozenDates, freezePerMonth
      }).then(() => { dialog.close(); notify(existing ? "Привычка обновлена." : "Привычка создана."); });
    });

    const actions = el("div", { class: "habits-dialog-actions" });
    if (existing) {
      const archive = el("button", { type: "button", class: "habits-secondary", text: existing.archived ? "Восстановить" : "В архив" });
      archive.addEventListener("click", () => {
        void saveHabit({ ...draft, name: String(nameInput.value || draft.name).trim() || draft.name, archived: !existing.archived })
          .then(() => { dialog.close(); notify(existing.archived ? "Привычка возвращена." : "Привычка в архиве."); });
      });
      const order = el("div", { class: "habits-order" });
      const up = el("button", { type: "button", class: "habits-mini", "aria-label": "Выше" });
      up.append(svgIcon("arrowUp", { size: 16 }));
      up.addEventListener("click", () => { void shiftHabit(existing, -1).then(() => dialog.close()); });
      const down = el("button", { type: "button", class: "habits-mini", "aria-label": "Ниже" });
      down.append(svgIcon("arrowDown", { size: 16 }));
      down.addEventListener("click", () => { void shiftHabit(existing, 1).then(() => dialog.close()); });
      order.append(up, down);
      actions.append(archive, order);
    }
    const dialogBody = el("div", { class: "habits-dialog-body" });
    dialogBody.append(
      el("label", { class: "habits-field" }, el("span", { class: "habits-label", text: "Название" }), nameInput),
      el("label", { class: "habits-field" }, el("span", { class: "habits-label", text: "Заметка" }), noteInput),
      el("div", { class: "habits-field" }, el("span", { class: "habits-label", text: "Иконка" }), iconTools, iconGrid),
      el("div", { class: "habits-field" }, el("span", { class: "habits-label", text: "Цвет" }), colorGrid),
      el("div", { class: "habits-field" }, el("span", { class: "habits-label", text: "Расписание" }), scheduleRow, params),
      el("label", { class: "habits-field" }, el("span", { class: "habits-label", text: "Цель на день" }), goalInput),
      el("label", { class: "habits-field" }, el("span", { class: "habits-label", text: "Авто-отметка" }), autoSel),
      plannerBox,
      freezeBox,
      error, submit, actions
    );
    dialog.append(head, dialogBody);
    root.append(dialog);
    dialog.addEventListener("close", () => dialog.remove());
    dialog.showModal();
    setTimeout(() => nameInput.focus({ preventScroll: true }), 40);
  }

  /* v4.4 (P0-3): честный обмен order. Раньше вторая строка ставила orderA обеим привычкам
     (orderA === orderA), поэтому порядок не менялся или ломался. */
  async function shiftHabit(habit, delta) {
    const list = activeHabits();
    const index = list.findIndex(item => item.id === habit.id);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= list.length) return;
    const other = list[target];
    let orderA = Number(habit.order) || 0;
    let orderB = Number(other.order) || 0;
    if (orderA === orderB) {
      const base = index;
      orderA = base;
      orderB = target;
      if (orderA === orderB) orderB = orderA + (target > index ? 1 : -1);
    }
    await saveHabit({ ...habit, order: orderB });
    await saveHabit({ ...other, order: orderA });
  }

  /* ---------- Экраны ---------- */
  function headerBar() {
    const bar = el("header", { class: "habits-top" });
    /* v4.8: единая шапка — 44×44 с центрированной иконкой дома. */
    const back = el("button", { type: "button", class: "habits-btn habits-back", "aria-label": "На главный экран MONOLITH" });
    const homeIcon = createUiIcon("home", 20);
    if (homeIcon) back.append(homeIcon);
    back.addEventListener("click", () => {
      if (state.screen === "analytics") { state.screen = "board"; paint(); return; }
      try { ctx.close?.(); } catch { /* возврат не критичен */ }
    });
    const title = el("div", { class: "habits-top-title" });
    const list = activeHabits();
    const today = todayISO();
    const streakTotal = list.reduce((max, habit) => Math.max(max, calculateHabitStreak(habit, state.logs, today)), 0);
    const scheduledToday = list.filter(habit => isHabitScheduledForDate(habit, today));
    const doneToday = scheduledToday.filter(habit => isHabitDone(habit, state.logs, today)).length;
    const subtitle = streakTotal
      ? `Лучшая серия · ${streakTotal} дн.`
      : scheduledToday.length ? `Сегодня ${doneToday} из ${scheduledToday.length}` : habitScheduleLabel(list[0] || {});
    title.append(
      el("strong", { text: state.screen === "analytics" ? "Аналитика" : "Привычки" }),
      habitSmallWithFlame(subtitle, streakTotal > 0, "habit-header-flame")
    );
    const themeBtn = el("button", { type: "button", class: "habits-btn", "aria-label": "День или ночь", "data-testid": "habit-theme-cycle" });
    const modeIcon = createUiIcon(ctx.mode?.() === "dark" ? "sun" : "moon", 20);
    if (modeIcon) themeBtn.append(modeIcon);
    themeBtn.addEventListener("click", () => {
      try { ctx.toggleMode?.(); } catch { /* тема не критична */ }
      themeBtn.replaceChildren(createUiIcon(ctx.mode?.() === "dark" ? "sun" : "moon", 20));
    });
    const sync = el("button", { type: "button", class: "habits-btn", "aria-label": "Синхронизировать привычки", "data-testid": "habit-sync" });
    const syncIcon = createUiIcon("refresh", 20);
    if (syncIcon) sync.append(syncIcon);
    sync.addEventListener("click", () => { void pullCloud(sync); });
    const chart = el("button", { type: "button", class: "habits-btn", "aria-label": "Аналитика привычек", "data-testid": "habit-analytics" });
    const chartIcon = createUiIcon("chart", 20);
    if (chartIcon) chart.append(chartIcon);
    chart.addEventListener("click", () => { state.screen = state.screen === "analytics" ? "board" : "analytics"; paint(); });
    bar.append(back, title, themeBtn, sync, chart);
    return bar;
  }

  function habitCard(habit, days) {
    const windowDates = habitWindowDates(todayISO(), normalizeHabitWindow(days), 0);
    const color = colorHex(habit.color);
    const streak = calculateHabitStreak(habit, state.logs, todayISO());
    const card = el("div", { class: "habits-card", "data-testid": "habit-card", "data-id": habit.id });
    card.style.setProperty("--habit-color", color);
    const icon = el("button", { type: "button", class: "habits-badge", "aria-label": "Изменить привычку " + habit.name });
    icon.append(svgIcon(habit.icon, { size: 24 }));
    icon.addEventListener("click", () => openHabitDialog(habit));
    const strip = el("button", { type: "button", class: "habits-strip", "aria-label": "Открыть привычку " + habit.name });
    const stripTitle = el("span", { class: "habits-strip-title", text: habit.name });
    strip.append(stripTitle);
    const autoBadge = HABIT_AUTO_BADGES[habit.autoEvent];
    if (autoBadge) strip.append(el("span", { class: "habits-auto-badge", "data-testid": "habit-auto-badge", title: HABIT_AUTO_LABELS[habit.autoEvent] || "", "aria-label": HABIT_AUTO_LABELS[habit.autoEvent] || "Авто-отметка", text: autoBadge }));
    const streakInfo = habitStreakLabel(habit, state.logs, todayISO());
    if (streakInfo.kind === "active") strip.append(habitStreakWithFlame(streakInfo.text, "habits-streak", "habit-streak-flame"));
    else if (streakInfo.kind === "fresh") strip.append(habitStreakWithFlame(streakInfo.text, "habits-streak habits-streak-calm", "habit-streak-flame"));
    strip.addEventListener("click", () => openHabitDialog(habit));
    const cells = el("div", { class: "habits-cells", "data-testid": "habit-cells" });
    cells.dataset.window = String(normalizeHabitWindow(days));
    const today = todayISO();
    for (const iso of windowDates) {
      const future = iso > today;
      const count = habitLogCount(state.logs, habit.id, iso);
      const goal = habitGoal(habit);
      const done = count >= goal;
      const scheduled = isHabitScheduledForDate(habit, iso);
      const cell = el("button", {
        type: "button", class: "habits-cell", "data-testid": "habit-cell", "data-date": iso,
        "aria-label": `${habit.name}: ${formatHabitDateLabel(iso, "both").text}${scheduled ? ", по расписанию" : ""}`, "aria-pressed": String(done)
      });
      if (iso === today) cell.dataset.center = "true";
      if (iso === today && scheduled) cell.dataset.today = "true";
      cell.dataset.done = String(done);
      cell.dataset.scheduled = String(future ? false : scheduled);
      if (future) { cell.dataset.future = "true"; cell.disabled = true; }
      if (!scheduled) cell.dataset.off = "true";
      if (!done && isHabitFrozenDate(habit, iso)) cell.dataset.frozen = "true";
      /* v5.11 (POL-05): день недели и число живут внутри самой ячейки, статус — отдельной меткой. */
      const label = formatHabitDateLabel(iso, state.dateMode);
      const cellLabel = el("span", { class: "habits-cell-label", "aria-hidden": "true" });
      if (label.mode === "both") cellLabel.append(el("b", { class: "habits-cell-wd", text: label.weekday }), el("i", { class: "habits-cell-n", text: label.day }));
      else if (label.mode === "dates") cellLabel.append(el("b", { class: "habits-cell-n", text: label.day }));
      else cellLabel.append(el("b", { class: "habits-cell-wd", text: label.weekday }));
      cell.append(cellLabel);
      cell.dataset.labelMode = label.mode;
      if (done) {
        const mark = el("span", { class: "habits-cell-mark", "aria-hidden": "true" });
        mark.append(svgIcon("check", { size: 12 }));
        cell.append(mark);
        cell.style.background = color;
        cell.style.color = readableOn(color);
      } else if (count > 0) {
        cell.append(el("span", { class: "habits-cell-count", text: `${count}/${goal}` }));
      }
      cell.addEventListener("click", (event) => { if (future || isFutureHabitDate(iso, today)) { notify("Будущий день ещё не наступил."); return; } void toggleHabit(habit, iso, event.currentTarget); });
      cells.append(cell);
    }
    const daysWrap = el("div", { class: "habits-days-wrap" });
    const centerIndex = Math.max(0, windowDates.indexOf(today));
    const marker = el("div", { class: "habits-center-marker", "data-testid": "habits-center-marker", "aria-hidden": "true" });
    marker.style.gridTemplateColumns = `repeat(${windowDates.length}, minmax(0, 1fr))`;
    const markerText = el("span", { class: "habits-center-marker-text", text: "сегодня" });
    markerText.style.gridColumn = String(centerIndex + 1);
    marker.append(markerText);
    daysWrap.append(marker, cells);
    card.append(icon, strip, daysWrap);
    return card;
  }

  function listView() {
    const wrap = el("div", { class: "habits-list" });
    /* v5.26: одна сегментная полоса окон 3/5/7/9; сегодня ровно в центре каждой полосы.
       Стрелки и отдельная полоса дней недели убраны. */
    const toolbar = el("div", { class: "habits-toolbar habits-toolbar-v511" });
    const windowSwitch = el("div", { class: "habits-window habits-window-segmented", role: "radiogroup", "aria-label": "Окно дней", "data-testid": "habit-window-bar" });
    for (const value of HABIT_WINDOW_DAYS) {
      const btn = el("button", { type: "button", class: "habits-window-btn", role: "radio", text: `${value} дн.`, "aria-checked": String(normalizeHabitWindow(state.window) === value), "data-testid": "habit-window-" + value });
      btn.addEventListener("click", () => { state.window = normalizeHabitWindow(value); state.offset = 0; paint(); });
      windowSwitch.append(btn);
    }
    const todayFull = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" }).format(new Date(`${todayISO()}T00:00:00`));
    const todayLabel = el("span", { class: "sr-only", "data-testid": "habits-today-label", text: "Сегодня: " + todayFull });
    const modeSel = el("select", { class: "habits-datemode", "aria-label": "Как показывать даты", "data-testid": "habit-datemode" });
    for (const [value, text] of [["both", "Дни и даты"], ["dates", "Только даты"], ["days", "Только дни"]]) modeSel.append(el("option", { value, text }));
    modeSel.value = state.dateMode;
    modeSel.addEventListener("change", () => { state.dateMode = HABIT_DATE_MODES.includes(modeSel.value) ? modeSel.value : "both"; try { localStorage.setItem(HABIT_DATE_MODE_LS, state.dateMode); } catch { /* не критично */ } paint(); });
    const formatRow = el("div", { class: "habits-format-row" },
      el("span", { class: "habits-format-label", text: "Формат дат" }),
      modeSel
    );
    toolbar.append(windowSwitch, formatRow, todayLabel);
    wrap.append(toolbar);
    const habits = activeHabits();
    if (!habits.length) {
      wrap.append(emptyState());
      return wrap;
    }
    for (const habit of habits) wrap.append(habitCard(habit, state.window));
    return wrap;
  }

  function heatmapCard(habit) {
    const color = colorHex(habit.color);
    const streak = calculateHabitStreak(habit, state.logs, todayISO());
    const best = calculateBestHabitStreak(habit, state.logs, todayISO());
    const today = todayISO();
    const card = el("section", { class: "habits-heat-card", "data-testid": "habit-heat" });
    card.style.setProperty("--habit-color", color);
    const head = el("div", { class: "habits-heat-head" });
    const badge = el("span", { class: "habits-badge habits-badge-small" });
    badge.append(svgIcon(habit.icon, { size: 24 }));
    const title = el("div", { class: "habits-heat-title" });
    title.append(
      el("strong", { text: habit.name }),
      habitSmallWithFlame(
        streak >= 1 || best < 3 ? `${habitScheduleLabel(habit)} · сейчас ${streak} · рекорд ${best}` : `${habitScheduleLabel(habit)} · Новая серия · Лучшая: ${best}`,
        streak >= 1,
        "habit-heat-flame"
      )
    );
    head.append(badge, title);
    const matrix = buildHabitHeatmapMatrix(habit, state.logs, 16, today);
    const months = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
    const layout = el("div", { class: "habits-heat-layout" });
    const monthRow = el("div", { class: "habits-heat-months", "data-testid": "habits-heat-months" });
    monthRow.append(el("span", { class: "habits-heat-month-spacer", "aria-hidden": "true" }));
    const monthGrid = el("div", { class: "habits-heat-month-grid" });
    monthGrid.style.gridTemplateColumns = `repeat(${matrix.length}, minmax(0, 1fr))`;
    let lastMonth = "";
    for (const week of matrix) {
      const first = week[0]?.date || "";
      const month = first.slice(5, 7);
      const label = month && month !== lastMonth ? months[Number(month) - 1] || "" : "";
      monthGrid.append(el("span", { class: "habits-heat-month", text: label }));
      if (month) lastMonth = month;
    }
    monthRow.append(monthGrid);
    const body = el("div", { class: "habits-heat-body" });
    const weekdays = el("div", { class: "habits-heat-weekdays", "data-testid": "habits-heat-weekdays", "aria-hidden": "true" });
    for (const label of ["Пн", "", "Ср", "", "Пт", "", "Вс"]) weekdays.append(el("span", { text: label }));
    const scroller = el("div", { class: "habits-heat-scroll" });
    const grid = el("div", { class: "habits-heat-grid" });
    grid.style.gridTemplateColumns = `repeat(${matrix.length}, minmax(0, 1fr))`;
    grid.style.setProperty("--heat-weeks", String(matrix.length));
    for (const week of matrix) {
      const column = el("div", { class: "habits-heat-col" });
      for (const cell of week) {
        const future = cell.future || cell.date > today;
        const sq = el("button", { type: "button", class: "habits-heat-cell", "data-testid": "habit-heat-cell", "data-date": cell.date, "aria-label": `${habit.name}: ${cell.date}` });
        sq.dataset.level = String(cell.level);
        sq.dataset.off = String(!cell.scheduled);
        sq.dataset.state = habitHeatmapState({ ...cell, future }, today);
        if (future) { sq.dataset.future = "true"; sq.disabled = true; }
        if (cell.date === today) sq.dataset.today = "true";
        if (cell.state === "done") sq.style.background = color;
        else if (cell.level === 1 && !future) { sq.style.background = color; sq.style.opacity = "0.45"; }
        sq.addEventListener("click", (event) => { if (future) return; void toggleHabit(habit, cell.date, event.currentTarget); });
        column.append(sq);
      }
      grid.append(column);
    }
    scroller.append(grid);
    body.append(weekdays, scroller);
    layout.append(monthRow, body);
    card.append(head, layout);
    return card;
  }

  function gridView() {
    const wrap = el("div", { class: "habits-heats" });
    const legend = el("div", { class: "habits-heat-legend", "data-testid": "habits-heat-legend" });
    for (const [mark, label, state] of [["■", "выполнено", "done"], ["□", "по плану", "scheduled"], ["·", "отдых / будущее", "rest"], ["◯", "сегодня", "today"]]) {
      const item = el("span", { class: "habits-heat-legend-item", "data-state": state });
      item.append(el("b", { "aria-hidden": "true", text: mark }), el("span", { text: label }));
      legend.append(item);
    }
    wrap.append(legend);
    const habits = activeHabits();
    if (!habits.length) { wrap.append(emptyState()); return wrap; }
    for (const habit of habits) wrap.append(heatmapCard(habit));
    return wrap;
  }

  function todayView() {
    const wrap = el("div", { class: "habits-today" });
    const today = todayISO();
    const habits = activeHabits().filter(habit => isHabitScheduledForDate(habit, today));
    const done = habits.filter(habit => isHabitDone(habit, state.logs, today));
    const pending = habits.filter(habit => !isHabitDone(habit, state.logs, today));
    const percent = habits.length ? Math.round((done.length / habits.length) * 100) : 0;
    const summary = el("section", { class: "habits-today-card" });
    summary.append(el("p", { class: "habits-kicker", text: "Фокус дня" }));
    summary.append(el("h2", { class: "habits-today-title", text: `Выполнено ${done.length} из ${habits.length}` }));
    const bar = el("div", { class: "habits-bar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(percent) });
    const fill = el("span", { class: "habits-bar-fill" });
    fill.style.width = `${percent}%`;
    bar.append(fill);
    summary.append(bar);
    wrap.append(summary);
    if (!habits.length) {
      wrap.append(el("p", { class: "habits-muted", text: "Сегодня по расписанию ничего нет. Хороший день, чтобы выдохнуть." }));
      return wrap;
    }
    for (const habit of pending) wrap.append(todayRow(habit, today));
    if (done.length) {
      wrap.append(el("h3", { class: "habits-done-title", text: "Выполнено" }));
      for (const habit of done) wrap.append(todayRow(habit, today));
    }
    return wrap;
  }

  function todayRow(habit, dateISO) {
    const color = colorHex(habit.color);
    const count = habitLogCount(state.logs, habit.id, dateISO);
    const goal = habitGoal(habit);
    const isDone = count >= goal;
    const row = el("button", { type: "button", class: "habits-today-row", "data-testid": "habit-today-row", "aria-pressed": String(isDone) });
    row.dataset.done = String(isDone);
    row.style.setProperty("--habit-color", color);
    const circle = el("span", { class: "habits-today-check" });
    if (isDone) { circle.append(svgIcon("check", { size: 16 })); circle.style.background = color; circle.style.color = readableOn(color); }
    const body = el("span", { class: "habits-today-body" });
    body.append(el("span", { class: "habits-today-name", text: habit.name }));
    const meta = [habitScheduleLabel(habit)];
    if (goal > 1) meta.push(`${count}/${goal}`);
    if (habit.note) meta.push(habit.note);
    body.append(el("span", { class: "habits-today-meta", text: meta.join(" · ") }));
    row.append(circle, body);
    row.addEventListener("click", (event) => { void toggleHabit(habit, dateISO, event.currentTarget); });
    return row;
  }

  function analyticsView() {
    const wrap = el("div", { class: "habits-analytics" });
    const today = todayISO();
    const habits = activeHabits();
    const rangeSwitch = el("div", { class: "habits-window", role: "radiogroup", "aria-label": "Окно аналитики" });
    for (const value of [7, 30, 90]) {
      const btn = el("button", { type: "button", class: "habits-window-btn", role: "radio", text: `${value} дн.`, "aria-checked": String(state.range === value), "data-testid": "habit-range-" + value });
      btn.addEventListener("click", () => { state.range = value; paint(); });
      rangeSwitch.append(btn);
    }
    wrap.append(rangeSwitch);
    if (!habits.length) { wrap.append(emptyState()); return wrap; }
    const overall = Math.round(habits.reduce((sum, habit) => sum + calculateCompletionRate(habit, state.logs, state.range, today), 0) / habits.length);
    const summary = el("section", { class: "habits-panel habits-summary" });
    summary.append(
      el("p", { class: "habits-kicker", text: `Выполнение за ${state.range} дн.` }),
      el("h2", { class: "habits-big", text: `${overall}%`, "data-testid": "habit-overall" }),
      el("p", { class: "habits-muted", text: `${habits.length} привычек · цель — спокойный ритм, а не рекорд` })
    );
    wrap.append(summary);
    const list = el("section", { class: "habits-panel" });
    list.append(el("h2", { class: "habits-h2", text: "По привычкам" }));
    for (const habit of habits) {
      const rate = calculateCompletionRate(habit, state.logs, state.range, today);
      const best = calculateBestHabitStreak(habit, state.logs, today);
      const row = el("div", { class: "habits-analytics-row" });
      const head = el("div", { class: "habits-analytics-head" });
      head.append(el("span", { text: habit.name }), el("span", { text: `${rate}%` }));
      const bar = el("div", { class: "habits-bar" });
      const fill = el("span", { class: "habits-bar-fill" });
      fill.style.width = `${Math.max(rate, 2)}%`;
      fill.style.background = colorHex(habit.color);
      bar.append(fill);
      row.append(head, bar, el("small", { class: "habits-analytics-meta", text: `Рекорд серии ${best} · ${habitScheduleLabel(habit)}` }));
      list.append(row);
    }
    wrap.append(list);
    const weekdays = el("section", { class: "habits-panel" });
    weekdays.append(el("h2", { class: "habits-h2", text: "Активность по дням недели" }));
    const stats = HABIT_WEEKDAYS.map(day => {
      let scheduled = 0, completed = 0;
      for (let step = 0; step < 84; step += 1) {
        const iso = addDaysISO(today, -step);
        if (isoWeekday(iso) !== day.iso) continue;
        for (const habit of habits) {
          if (!isHabitScheduledForDate(habit, iso)) continue;
          scheduled += 1;
          if (isHabitDone(habit, state.logs, iso)) completed += 1;
        }
      }
      return { day, percent: scheduled ? Math.round((completed / scheduled) * 100) : 0 };
    });
    const maxPercent = Math.max(1, ...stats.map(entry => entry.percent));
    const bars = el("div", { class: "habits-week-bars" });
    for (const entry of stats) {
      const column = el("div", { class: "habits-week-col" });
      const bar = el("div", { class: "habits-week-bar" });
      const fill = el("span", { class: "habits-week-fill" });
      fill.style.height = `${Math.round((entry.percent / maxPercent) * 100)}%`;
      fill.style.background = "var(--accent)";
      bar.append(fill);
      column.append(el("span", { class: "habits-week-value", text: `${entry.percent}%` }), bar, el("span", { class: "habits-week-label", text: entry.day.short }));
      bars.append(column);
    }
    weekdays.append(bars);
    wrap.append(weekdays);
    return wrap;
  }

  function emptyState() {
    const box = el("div", { class: "habits-empty" });
    box.append(
      svgIcon("target", { size: 34 }),
      el("p", { text: "Пока нет привычек. Начните с одной — воды, прогулки или десяти страниц." }),
      el("button", { type: "button", class: "habits-primary", text: "+ Первая привычка", "data-testid": "habit-empty-add", onclick: () => openHabitDialog() })
    );
    return box;
  }

  /* v4.4 (P0-3): архив стал доступным экраном, а не только кнопкой в диалоге. */
  function archiveView() {
    const box = el("div", { class: "habits-archive", "data-testid": "habits-archive" });
    const archived = state.habits.filter(habit => habit.archived && !habit.deleted);
    if (!archived.length) {
      box.append(el("p", { class: "habits-empty", text: "Архив пуст. Привычки попадают сюда по кнопке «В архив»." }));
      return box;
    }
    for (const habit of archived) {
      const row = el("div", { class: "habits-archive-row" });
      const title = el("div", { class: "habits-archive-name" }, el("strong", { text: habit.name }), el("small", { text: habitScheduleLabel(habit) }));
      const back = el("button", { type: "button", class: "habits-primary habits-archive-restore", text: "Восстановить", "data-testid": "habit-restore-" + habit.id });
      back.addEventListener("click", () => { void saveHabit({ ...habit, archived: false, deleted: false }).then(() => notify("Привычка восстановлена из архива.")); });
      row.append(title, back);
      box.append(row);
    }
    return box;
  }

  function viewSwitch() {
    const bar = el("div", { class: "habits-views", role: "tablist", "aria-label": "Вид привычек" });
    /* v4.8: четыре режима в одну строку — 18px SVG + подпись 11px. */
    for (const [id, label, iconName] of [["list", "Список", "view_list"], ["grid", "Сетка", "view_grid"], ["today", "Сегодня", "view_today"], ["archive", "Архив", "view_archive"]]) {
      const btn = el("button", { type: "button", class: "habits-view-btn", role: "tab", "aria-selected": String(state.view === id), "aria-label": label, "data-testid": "habit-view-" + id });
      const icon = createUiIcon(iconName, 18);
      if (icon) btn.append(icon);
      btn.append(el("span", { class: "habits-view-label", text: label }));
      btn.addEventListener("click", () => { state.view = id; paint(); });
      bar.append(btn);
    }
    return bar;
  }

  function paint() {
    syncTheme();
    const shell = el("div", { class: "habits-shell" });
    const scroll = el("div", { class: "habits-body" });
    if (state.screen === "analytics") scroll.append(analyticsView());
    else if (state.view === "grid") scroll.append(gridView());
    else if (state.view === "today") scroll.append(todayView());
    else if (state.view === "archive") scroll.append(archiveView());
    else scroll.append(listView());
    shell.append(headerBar(), scroll);
    if (state.screen !== "analytics") {
      const footer = el("div", { class: "habits-footer" });
      const add = el("button", { type: "button", class: "habits-add", "data-testid": "habit-add", "aria-label": "Добавить привычку" });
      add.append(svgIcon("plus", { size: 22 }));
      add.addEventListener("click", () => openHabitDialog());
      footer.append(viewSwitch(), add);
      shell.append(footer);
    }
    root.replaceChildren(shell);
  }

  paint();
  container.replaceChildren(root);

  const onActivity = event => {
    const source = String(event?.detail?.type || event?.detail?.module || event?.detail?.source || "");
    if (!source) return;
    const today = todayISO();
    let changed = false;
    for (const habit of activeHabits()) {
      if (!habit.autoEvent || habit.autoEvent !== source) continue;
      if (!isHabitScheduledForDate(habit, today)) continue;
      if (isHabitDone(habit, state.logs, today)) continue;
      const count = habitLogCount(state.logs, habit.id, today);
      void setLog(habit, today, count + 1);
      changed = true;
    }
    if (changed) notify("Привычка отмечена по событию Хаба.");
  };
  if (typeof window !== "undefined") window.addEventListener("hub:activity", onActivity);

  mounted = {
    root,
    cleanup() {
      if (typeof window !== "undefined") window.removeEventListener("hub:activity", onActivity);
      if (rerenderTimer) clearTimeout(rerenderTimer);
      if (cloudTimer) clearTimeout(cloudTimer);
    }
  };

  await recoverPlannerDeletedHabits();
  await loadAll();
  paint();
  try {
    if (ctx.hub?.cloud?.status?.().status === "signed") void pullCloud(null);
  } catch { /* облако не блокирует открытие привычек */ }
  return () => unmount();
}

export function unmount() {
  if (!mounted) return;
  try { mounted.cleanup?.(); } catch { /* очистка не критична */ }
  mounted.root.remove();
  mounted = null;
}


/* v5.3 (USR-24): стили только по белому списку, без url()/expression. */
const SAFE_STYLE_PROPS = new Set(["width", "height", "min-height", "max-height", "left", "top", "right", "bottom", "transform", "opacity", "flex", "flex-basis", "gap", "margin", "margin-top", "margin-bottom", "margin-left", "margin-right", "padding", "padding-left", "padding-right", "font-size", "color", "background", "background-color", "border-radius", "z-index"]);
function setSafeStyleProp(node, prop, raw) {
  const name = String(prop || "").trim().toLowerCase();
  const value = String(raw ?? "").trim();
  if (!name || !SAFE_STYLE_PROPS.has(name) || /url\s*\(|expression|javascript:|@import/i.test(value)) return;
  try { node.style.setProperty(name, value); } catch { /* игнорируем */ }
}
function applySafeStyle(node, value) {
  if (value && typeof value === "object") { for (const [k, v] of Object.entries(value)) setSafeStyleProp(node, k, v); return; }
  for (const part of String(value ?? "").split(";")) {
    const idx = part.indexOf(":");
    if (idx < 0) continue;
    setSafeStyleProp(node, part.slice(0, idx), part.slice(idx + 1));
  }
}





