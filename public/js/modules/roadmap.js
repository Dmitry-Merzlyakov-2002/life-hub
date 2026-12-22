/* v4.0 MONOLITH: модуль «🗺️ Roadmap».
   Ежедневный маршрут: 1–2 дела в фокусе, прогресс всего пути, импорт своего Markdown/JSON.
   Чистое ядро (parseRoadmapMarkdown, getTodayRoadmapTasks, safeHttpUrl) не трогает DOM. */

import { createUiIcon, createUiArrowSvg } from "../ui_icons.js";

export const ROADMAP_LS = "hub_roadmap_v1";
export const ROADMAP_VERSION = 1;
export const ROADMAP_PACE_MODES = Object.freeze(["normal", "catchup"]);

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

/* v5.24: завершение хранится календарным днём YYYY-MM-DD; старые ms читаются мягко. */
export function roadmapCompletedDay(value, done = false) {
  const raw = String(value ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return normalizeIsoDate(raw, "");
  const stamp = Number(raw);
  if (Number.isFinite(stamp) && stamp > 0) return localDayKey(new Date(stamp));
  return done ? localDayKey() : "";
}

/* Только реальная дата завершения. Пустая/битая дата не превращается в «сегодня». */
export function roadmapCompletionDay(value) {
  const raw = String(value ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return normalizeIsoDate(raw, "");
  const stamp = Number(raw);
  if (Number.isFinite(stamp) && stamp > 0) return localDayKey(new Date(stamp));
  return "";
}

function roadmapTaskKey(task, dayIndex = "") {
  const id = String(task?.id || "").trim();
  if (id) return `id:${id}`;
  const title = String(task?.title || "").replace(/\s+/g, " ").trim();
  return `${dayIndex}|${title}`;
}

/* v5.27: статистика считает задачу один раз по id, поэтому перенос между днями
   и повторное сохранение того же дела больше не раздувают знаменатель. */
export function roadmapTaskStats(roadmap) {
  const days = Array.isArray(roadmap?.days) ? roadmap.days.filter(day => day && Array.isArray(day.tasks)) : [];
  const total = new Set();
  const done = new Set();
  for (const day of days) {
    for (const task of day.tasks) {
      if (!task) continue;
      const key = roadmapTaskKey(task, Number(day.dayIndex) || 0);
      total.add(key);
      if (task.done) done.add(key);
    }
  }
  return { total: total.size, done: done.size, percent: total.size ? Math.round((done.size / total.size) * 100) : 0 };
}

/* ---------- «Сегодня»: 1–2 актуальных дела ---------- */
export function getTodayRoadmapTasks(roadmap) {
  const days = Array.isArray(roadmap?.days) ? roadmap.days.filter(day => day && Array.isArray(day.tasks)) : [];
  const stats = roadmapTaskStats(roadmap);
  if (!days.length) return { day: null, tasks: [], done: stats.done, total: stats.total, percent: stats.percent, allDone: false };
  const activeDay = days.find(day => day.tasks.some(task => !task.done)) || days[days.length - 1];
  const seen = new Set();
  const tasks = activeDay.tasks.filter(task => {
    if (!task || task.done) return false;
    const key = roadmapTaskKey(task, activeDay.dayIndex);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 2);
  return { day: activeDay, tasks, done: stats.done, total: stats.total, percent: stats.percent, allDone: stats.done >= stats.total && stats.total > 0 };
}

export function roadmapStreak(roadmap, now = new Date()) {
  const days = Array.isArray(roadmap?.days) ? roadmap.days : [];
  const marks = new Set();
  for (const day of days) for (const task of day.tasks || []) {
    if (task?.done && task.completedAt) {
      const day = roadmapCompletedDay(task.completedAt, false);
      if (day) marks.add(day);
    }
  }
  if (!marks.size) return 0;
  let streak = 0;
  const cursor = new Date(now);
  if (!marks.has(localDayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  while (marks.has(localDayKey(cursor))) { streak += 1; cursor.setDate(cursor.getDate() - 1); }
  return streak;
}


/* ---------- v4.2: календарные даты маршрута ---------- */
/* Стартовая дата хранится как YYYY-MM-DD; каждый день маршрута получает реальную дату
   startDate + (dayIndex - 1). Арифметика — в UTC, чтобы переход на летнее время не сдвигал день. */
export const ROADMAP_START_FALLBACK = "2026-01-05";

export function normalizeIsoDate(value, fallback = "") {
  const raw = String(value ?? "").trim();
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return fallback;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return fallback;
  const stamp = Date.UTC(year, month - 1, day);
  const probe = new Date(stamp);
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return fallback;
  return raw;
}

export function shiftIsoDate(isoDate, days) {
  const base = normalizeIsoDate(isoDate, ROADMAP_START_FALLBACK);
  const [year, month, day] = base.split("-").map(Number);
  const stamp = Date.UTC(year, month - 1, day) + Math.trunc(Number(days) || 0) * 86400000;
  const next = new Date(stamp);
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-${String(next.getUTCDate()).padStart(2, "0")}`;
}

/* Реальная календарная дата дня маршрута: день 1 = startDate. */
export function dateForDayIndex(startDate, dayIndex) {
  const step = Math.max(1, Math.trunc(Number(dayIndex) || 1)) - 1;
  return shiftIsoDate(startDate, step);
}

export function roadmapStartDate(roadmap, fallback = ROADMAP_START_FALLBACK) {
  return normalizeIsoDate(roadmap?.startDate, normalizeIsoDate(fallback, ROADMAP_START_FALLBACK));
}

/* ---------- v5.10 (ECO-02): тихая проекция дня Roadmap в Планнер ---------- */
export const ROADMAP_PLANNER_LS = "hub_roadmap_planner_v1";

/* Флаг вкл/выкл хранится строкой: "1" — показывать (по умолчанию), "0" — не показывать. */
export function roadmapPlannerEnabled(raw) {
  return String(raw ?? "1") !== "0";
}

/* v5.14: полная проекция активных задач дня Roadmap для визуального виджета Планнера.
   Форма маркера стабильна по порядку задачи: квадрат → ромб → треугольник. */
export const ROADMAP_TASK_SHAPES = Object.freeze(["square", "diamond", "triangle"]);
export function roadmapPlannerTasks(roadmap, isoDate, fallbackStart = ROADMAP_START_FALLBACK) {
  const day0 = normalizeIsoDate(isoDate, "");
  if (!day0) return null;
  const days = Array.isArray(roadmap?.days) ? roadmap.days : [];
  if (!days.length) return null;
  const start = roadmapStartDate(roadmap, fallbackStart);
  const day = days.find(item => item && Array.isArray(item.tasks) && dateForDayIndex(start, item.dayIndex) === day0);
  if (!day) return null;
  const items = day.tasks
    .filter(task => task && typeof task === "object")
    .map((task, index) => ({
      id: String(task.id || `rm_${index}`).slice(0, 80),
      title: String(task.title || task.dateLabel || "Дело Roadmap").slice(0, 140),
      done: Boolean(task.done),
      shape: ROADMAP_TASK_SHAPES[index % ROADMAP_TASK_SHAPES.length]
    }));
  if (!items.length) return null;
  const done = items.filter(task => task.done).length;
  return {
    dayIndex: Number(day.dayIndex) || 0,
    date: day0,
    label: String(day.dateLabel || `День ${Number(day.dayIndex) || 1}`).slice(0, 80),
    tasks: items,
    done,
    total: items.length,
    allDone: done === items.length
  };
}

/* v5.27: проекция Планнера идёт по той же очереди, что Today/List. */
export function roadmapQueuePlannerTasks(roadmap, isoDate, {
  todayIso = localDayKey(),
  paceMode = roadmapPaceMode(roadmap),
  examDate = ""
} = {}) {
  const day0 = normalizeIsoDate(isoDate, "");
  if (!day0) return null;
  const schedule = computeRoadmapQueueSchedule(roadmap, { todayIso, paceMode, examDate });
  const bucket = schedule.buckets.get(day0) || [];
  if (!bucket.length) return null;
  const items = bucket.map((entry, index) => ({
    id: String(entry.id || `rm_${index}`).slice(0, 80),
    title: String(entry.title || "Дело Roadmap").slice(0, 140),
    done: Boolean(entry.done),
    shape: ROADMAP_TASK_SHAPES[index % ROADMAP_TASK_SHAPES.length]
  }));
  const done = items.filter(task => task.done).length;
  const first = bucket[0];
  return {
    dayIndex: Number(first?.dayIndex) || 0,
    date: day0,
    label: `Очередь · ${items.length} ${items.length === 1 ? "дело" : "дел"}`,
    tasks: items,
    done,
    total: items.length,
    allDone: done === items.length
  };
}

/* Один тихий якорь дня: первое незакрытое дело, счётчик и общий статус дня. */
export function roadmapPlannerAnchor(roadmap, isoDate, fallbackStart = ROADMAP_START_FALLBACK) {
  const view = roadmapPlannerTasks(roadmap, isoDate, fallbackStart);
  if (!view) return null;
  const pendingTask = view.tasks.find(task => !task.done) || null;
  return {
    dayIndex: view.dayIndex,
    date: view.date,
    done: view.done,
    total: view.total,
    allDone: view.allDone,
    pending: view.allDone ? "" : String(pendingTask?.title || "").slice(0, 120)
  };
}

export function roadmapAnchorLabel(anchor) {
  if (!anchor || !anchor.total) return "";
  const counter = `(${anchor.done}/${anchor.total})`;
  if (anchor.allDone) return `IELTS · все дела дня закрыты ${counter} →`;
  return `IELTS · ${anchor.pending || "дело дня"} ${counter} →`;
}

/* То же, что видит сам модуль: сохранённый маршрут или встроенный план IELTS. */
export function readRoadmapForProjection() {
  try {
    const raw = localStorage.getItem(ROADMAP_LS);
    if (!raw) return buildIeltsRoadmap();
    const saved = normalizeRoadmap(JSON.parse(raw));
    return isUntouchedBuiltInRoadmap(saved) ? buildIeltsRoadmap() : saved;
  } catch { return buildIeltsRoadmap(); }
}

/* v5.20: недельная база 1/2/2/2/2/1/0 и нагон +1 каждый день. */
export const ROADMAP_BASE_QUOTA = Object.freeze([0, 1, 2, 2, 2, 2, 1, 0]);
export function roadmapBaseQuota(isoDate) {
  const iso = normalizeIsoDate(isoDate, "");
  if (!iso) return 0;
  const day = new Date(iso + "T00:00:00Z").getUTCDay(); /* 0=Вс */
  return ROADMAP_BASE_QUOTA[day] ?? 0;
}

export function roadmapPaceMode(roadmap) {
  return roadmap?.paceMode === "catchup" ? "catchup" : "normal";
}

/* v5.27: единая очередь. Выполненные остаются на реальной дате завершения;
   старые отметки без даты и будущие даты мягко уходят во вчера, но никогда в сегодня.
   Незакрытые дела идут от сегодня по недельной квоте — без накопления просрочки. */
function roadmapQueueEntries(roadmap) {
  const out = [];
  const seen = new Set();
  const days = Array.isArray(roadmap?.days) ? roadmap.days : [];
  for (const day of days) {
    if (!day || !Array.isArray(day.tasks)) continue;
    for (const task of day.tasks) {
      if (!task || typeof task !== "object") continue;
      const key = String(task.id || `day:${day.dayIndex}|${String(task.title || "").trim()}`);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ task, day, key });
    }
  }
  return out;
}

function roadmapQueueFinishForK(entries, todayIso, mode, catchUpDays, examIso = "") {
  const doneCounts = new Map();
  for (const entry of entries) {
    if (!entry.task.done) continue;
    const day = roadmapCompletionDay(entry.task.completedAt);
    const iso = day && day <= todayIso ? day : shiftIsoDate(todayIso, -1);
    doneCounts.set(iso, (doneCounts.get(iso) || 0) + 1);
  }
  const pending = entries.filter(entry => !entry.task.done);
  const assigned = new Map();
  let cursor = todayIso;
  let index = 0;
  let offset = 0;
  let lastIso = "";
  const guard = Math.max(400, pending.length * 8 + 370);
  while (index < pending.length && offset < guard) {
    const base = roadmapBaseQuota(cursor);
    let capacity = mode === "catchup" && offset < catchUpDays ? Math.max(1, base + 1) : base;
    if (offset === 0) capacity = Math.max(0, capacity - (doneCounts.get(todayIso) || 0));
    const ids = [];
    for (let slot = 0; slot < capacity && index < pending.length; slot += 1) {
      const entry = pending[index++];
      assigned.set(entry.key, cursor);
      ids.push(entry.key);
      lastIso = cursor;
    }
    if (ids.length) { /* день уже получил свои задачи */ }
    offset += 1;
    if (index < pending.length) cursor = shiftIsoDate(cursor, 1);
  }
  const finishIso = lastIso || "";
  const onTime = !finishIso || !examIso || finishIso <= examIso;
  return { assigned, finishIso, onTime, days: offset, catchUpDays };
}

export function computeRoadmapQueueSchedule(roadmap, {
  todayIso = localDayKey(),
  paceMode = roadmapPaceMode(roadmap),
  examDate = ""
} = {}) {
  const today = normalizeIsoDate(todayIso, localDayKey());
  const mode = paceMode === "catchup" ? "catchup" : "normal";
  const exam = normalizeIsoDate(examDate || roadmap?.examDate, IELTS_PLAN_EXAM);
  const entries = roadmapQueueEntries(roadmap);
  const pending = entries.filter(entry => !entry.task.done);
  let catchUpDays = 0;
  let chosen = roadmapQueueFinishForK(entries, today, mode, 0, exam);
  if (mode === "catchup" && pending.length) {
    if (!exam || exam < today) {
      const all = roadmapQueueFinishForK(entries, today, "catchup", pending.length + 370, exam);
      catchUpDays = Math.max(1, all.days);
      chosen = all;
    } else {
      const at = days => roadmapQueueFinishForK(entries, today, "catchup", days, exam);
      const maxAll = at(pending.length + 370);
      if (maxAll.finishIso && maxAll.finishIso > exam) {
        catchUpDays = pending.length + 370;
        chosen = maxAll;
      } else {
        let low = 0;
        let high = pending.length + 370;
        while (low < high) {
          const mid = Math.floor((low + high) / 2);
          const probe = at(mid);
          if (!probe.finishIso || probe.finishIso <= exam) high = mid;
          else low = mid + 1;
        }
        catchUpDays = low;
        chosen = at(low);
      }
    }
  }
  const doneCounts = new Map();
  const byIso = new Map();
  const push = (iso, entry, completed) => {
    if (!byIso.has(iso)) byIso.set(iso, []);
    byIso.get(iso).push({
      id: String(entry.task.id || entry.key),
      title: String(entry.task.title || "Дело Roadmap"),
      done: Boolean(entry.task.done),
      completedAt: String(entry.task.completedAt || ""),
      dayIndex: Number(entry.day?.dayIndex) || 0,
      iso,
      completed,
      task: entry.task,
      day: entry.day
    });
  };
  let completedToday = 0;
  for (const entry of entries) {
    if (!entry.task.done) continue;
    const real = roadmapCompletionDay(entry.task.completedAt);
    const iso = real && real <= today ? real : shiftIsoDate(today, -1);
    if (iso === today) completedToday += 1;
    doneCounts.set(iso, (doneCounts.get(iso) || 0) + 1);
    push(iso, entry, true);
  }
  let pendingFinish = "";
  for (const entry of pending) {
    const iso = chosen.assigned.get(entry.key);
    if (!iso) continue;
    pendingFinish = iso > pendingFinish ? iso : pendingFinish;
    push(iso, entry, false);
  }
  for (const list of byIso.values()) {
    list.sort((a, b) => (a.done === b.done ? a.dayIndex - b.dayIndex : a.done ? 1 : -1));
  }
  const normal = mode === "catchup" && pending.length
    ? roadmapQueueFinishForK(entries, today, "normal", 0, exam)
    : chosen;
  return {
    todayIso: today,
    mode,
    examIso: exam,
    catchUpDays: mode === "catchup" ? Math.max(0, catchUpDays) : 0,
    finishIso: chosen.finishIso || pendingFinish,
    normalFinishIso: normal.finishIso || "",
    onTime: chosen.onTime,
    completedToday,
    pendingTotal: pending.length,
    total: entries.length,
    buckets: byIso,
    dateForTask: id => {
      for (const [iso, list] of byIso) if (list.some(item => item.id === String(id))) return iso;
      return "";
    }
  };
}

/* Все дела Roadmap с их текущими датами — вход для computeRoadmapCatchUp. */
export function roadmapCatchUpItems(roadmap) {
  const start = roadmapStartDate(roadmap);
  const items = [];
  for (const day of Array.isArray(roadmap?.days) ? roadmap.days : []) {
    if (!day || !Array.isArray(day.tasks)) continue;
    const iso = dateForDayIndex(start, day.dayIndex);
    for (const task of day.tasks) if (task && task.id) items.push({ id: String(task.id), date: iso, done: Boolean(task.done) });
  }
  return items;
}

/* Чистый план нагона: выполненные остаются на своих датах, будущие — тоже.
   Каждое просроченное дело получает свой день начиная со startIso: N дел — N дней
   с квотой base+1, затем обычный ритм с normalResumeIso. */
export function computeRoadmapCatchUp(items, { startIso, completedIds = [] } = {}) {
  const start = normalizeIsoDate(startIso, "");
  if (!start) return { planDatesById: {}, overdueCount: 0, catchUpDays: 0, catchUpEndIso: "", normalResumeIso: "" };
  const completed = new Set((Array.isArray(completedIds) ? completedIds : []).map(String));
  const list = (Array.isArray(items) ? items : [])
    .filter(item => item && item.id != null)
    .map((item, index) => ({
      id: String(item.id),
      date: normalizeIsoDate(item.date || item.iso || "", ""),
      done: Boolean(item.done) || completed.has(String(item.id)),
      index
    }));
  const planDatesById = {};
  const pending = [];
  for (const item of list) {
    if (!item.date) continue;
    if (item.done) { planDatesById[item.id] = item.date; continue; } /* выполненные не трогаем */
    pending.push(item);
  }
  const overdue = pending
    .filter(item => item.date < start)
    .sort((a, b) => (a.date === b.date ? a.index - b.index : a.date < b.date ? -1 : 1));
  const future = pending
    .filter(item => item.date >= start)
    .sort((a, b) => (a.date === b.date ? a.index - b.index : a.date < b.date ? -1 : 1));
  for (const item of future) planDatesById[item.id] = item.date;
  const overdueCount = overdue.length;
  let cursor = start;
  let assigned = 0;
  let catchUpDays = 0;
  while (assigned < overdueCount && catchUpDays < 730) {
    const capacity = Math.max(1, roadmapBaseQuota(cursor) + 1);
    for (let slot = 0; slot < capacity && assigned < overdueCount; slot += 1) {
      planDatesById[overdue[assigned].id] = cursor;
      assigned += 1;
    }
    catchUpDays += 1;
    if (assigned < overdueCount) cursor = shiftIsoDate(cursor, 1);
  }
  return {
    planDatesById,
    overdueCount,
    catchUpDays,
    catchUpEndIso: overdueCount ? cursor : "",
    normalResumeIso: overdueCount ? shiftIsoDate(cursor, 1) : start
  };
}

function moveRoadmapTasks(roadmap, datesById) {
  const start = roadmapStartDate(roadmap);
  const days = (Array.isArray(roadmap?.days) ? roadmap.days : []).map(day => ({ ...day, tasks: Array.isArray(day.tasks) ? [...day.tasks] : [] }));
  const byIso = new Map();
  for (const day of days) {
    const iso = dateForDayIndex(start, day.dayIndex);
    if (!byIso.has(iso)) byIso.set(iso, day);
  }
  for (const day of days) {
    const fromIso = dateForDayIndex(start, day.dayIndex);
    const keep = [];
    for (const task of day.tasks) {
      const target = task && task.id ? datesById[String(task.id)] : "";
      if (!target || target === fromIso) { keep.push(task); continue; }
      const dest = byIso.get(target);
      if (!dest) { keep.push(task); continue; }
      dest.tasks.push(task);
    }
    day.tasks = keep;
  }
  return days;
}

/* Применяет план нагона к дням Roadmap и запоминает исходные даты для «Сбросить сдвиг». */
export function applyRoadmapCatchUp(roadmap, planDatesById, { startIso = "", normalResumeIso = "", overdueCount = 0 } = {}) {
  if (!roadmap || !planDatesById) return roadmap;
  const start = roadmapStartDate(roadmap);
  const originalDatesById = {};
  for (const day of Array.isArray(roadmap.days) ? roadmap.days : []) {
    if (!day || !Array.isArray(day.tasks)) continue;
    const iso = dateForDayIndex(start, day.dayIndex);
    for (const task of day.tasks) {
      if (!task?.id) continue;
      const target = planDatesById[String(task.id)];
      if (target && target !== iso) originalDatesById[String(task.id)] = iso;
    }
  }
  const days = moveRoadmapTasks(roadmap, planDatesById);
  return {
    ...roadmap,
    days,
    catchUp: { appliedAt: Date.now(), startIso, normalResumeIso, overdueCount, originalDatesById }
  };
}

export function resetRoadmapCatchUp(roadmap) {
  if (!roadmap?.catchUp?.originalDatesById) return roadmap;
  const days = moveRoadmapTasks(roadmap, roadmap.catchUp.originalDatesById);
  const next = { ...roadmap, days };
  delete next.catchUp;
  return next;
}

/* Дни, которые остались позади, но не закрыты: компактный блок «Отложенные дела». */
export function getOverdueRoadmapTasks(roadmap, todayISO) {
  const today = normalizeIsoDate(todayISO, "");
  if (!today) return { days: [], count: 0 };
  const start = roadmapStartDate(roadmap);
  const out = [];
  let count = 0;
  for (const day of Array.isArray(roadmap?.days) ? roadmap.days : []) {
    if (!day || !Array.isArray(day.tasks)) continue;
    const iso = dateForDayIndex(start, day.dayIndex);
    if (!(iso < today)) continue;
    const pending = day.tasks.filter(task => task && !task.done);
    if (!pending.length) continue;
    out.push({ iso, day, tasks: pending });
    count += pending.length;
  }
  return { days: out, count };
}

/* Сетка месяца Пн–Вс для календаря: массив недель по 7 ячеек (null — пустая клетка). */
export function buildMonthGrid(year, month) {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7;
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push(null);
  for (let day = 1; day <= daysInMonth; day++) cells.push(`${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`);
  while (cells.length % 7) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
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

/* ---------- v4.2: полный 90-дневный план B2 → C1 (13 недель) ---------- */
/* Ссылки — только на бесплатные авторитетные ресурсы, и каждая совпадает с названием задачи. */
const RES = {
  bcListening: "https://learnenglish.britishcouncil.org/skills/listening",
  bcReading: "https://learnenglish.britishcouncil.org/skills/reading",
  bcWriting: "https://learnenglish.britishcouncil.org/skills/writing",
  bcSpeaking: "https://learnenglish.britishcouncil.org/skills/speaking",
  bcGrammar: "https://learnenglish.britishcouncil.org/grammar",
  bcVocabulary: "https://learnenglish.britishcouncil.org/vocabulary",
  bbcSixMinute: "https://www.bbc.co.uk/learningenglish/english/features/6-minute-english",
  bbcWeSpeak: "https://www.bbc.co.uk/learningenglish/english/features/the-english-we-speak",
  bbcLearning: "https://www.bbc.co.uk/learningenglish/",
  cambridgeB2: "https://www.cambridgeenglish.org/exams-and-tests/first/",
  cambridgeC1: "https://www.cambridgeenglish.org/exams-and-tests/advanced/",
  cambridgeLearn: "https://www.cambridgeenglish.org/learning-english/",
  ielts: "https://ielts.org/",
  oxford: "https://www.oxfordlearnersdictionaries.com/",
  merriam: "https://www.merriam-webster.com/",
  youglish: "https://youglish.com/",
  tedEd: "https://ed.ted.com/lessons",
  economist: "https://www.economist.com/podcasts",
  guardian: "https://www.theguardian.com/podcasts"
};

/* Каждая неделя — 7 дней, каждый день — 1–2 задачи: [название, заметка, ссылка]. */
const PLAN_WEEKS = [
  ["Неделя 1 · диагностика и привычка", [
    [["Cambridge B2 First: изучить формат экзамена", "Что проверяют на каждом модуле, ~40 минут.", RES.cambridgeB2]],
    [["6 Minute English: первое прослушивание", "Слушайте без пауз и запишите 3 незнакомых слова.", RES.bbcSixMinute],
     ["British Council: раздел Listening", "Выберите уровень B2 и пройдите первое задание.", RES.bcListening]],
    [["The English We Speak: идиома дня", "Разберите выражение и придумайте свой пример.", RES.bbcWeSpeak]],
    [["British Council: раздел Reading", "Прочитайте текст B2 и выпишите 5 коллокаций.", RES.bcReading],
     ["YouGlish: проверка произношения слова", "Найдите слово и послушайте 3 носителя.", RES.youglish]],
    [["British Council: раздел Speaking", "Пройдите одно задание вслух, запишите себя.", RES.bcSpeaking]],
    [["6 Minute English: второй выпуск", "Ответьте на вопросы выпуска своими словами.", RES.bbcSixMinute],
     ["Oxford Learner's Dictionaries: карточка слова", "Разберите слово с транскрипцией и примерами.", RES.oxford]],
    [["Неделя 1: разбор ошибок", "Соберите 10 своих ошибок в один список.", RES.bcGrammar]]
  ]],
  ["Неделя 2 · Listening: детали", [
    [["British Council: B2 Listening — детали", "Отмечайте, где теряется смысл и почему.", RES.bcListening]],
    [["6 Minute English: заметки на слух", "Записывайте цифры и имена во время прослушивания.", RES.bbcSixMinute]],
    [["TED-Ed: лекция с субтитрами", "Слушайте без субтитров, потом проверьте себя.", RES.tedEd],
     ["Merriam-Webster: слово недели", "Узнайте этимологию и примеры употребления.", RES.merriam]],
    [["The English We Speak: разговорные связки", "Выпишите 5 связок и вставьте их в свою речь.", RES.bbcWeSpeak]],
    [["BBC Learning English: раздел курсов", "Выберите курс уровня upper-intermediate и начните.", RES.bbcLearning]],
    [["British Council: Listening — второй текст", "Слушайте в 1× и перескажите по-английски.", RES.bcListening],
     ["YouGlish: фраза целиком", "Проверьте связное произношение фразы.", RES.youglish]],
    [["Неделя 2: самодиктант", "Запишите 5 предложений на слух и сверьте.", RES.bbcSixMinute]]
  ]],
  ["Неделя 3 · Listening: числа и связная речь", [
    [["British Council: числа и даты на слух", "Отдельно тренируйте числа, даты и цены.", RES.bcListening]],
    [["BBC 6 Minute English: цифры в тексте", "Выпишите все числа выпуска и проверьте.", RES.bbcSixMinute]],
    [["The English We Speak: слабые формы", "Найдите редукцию служебных слов.", RES.bbcWeSpeak],
     ["Oxford Learner's Dictionaries: произношение", "Сверьте ударение в многосложных словах.", RES.oxford]],
    [["TED-Ed: научная лекция", "Слушайте 6 минут и запишите главный тезис.", RES.tedEd]],
    [["British Council: аудирование с заданием", "Сделайте задание на множественный выбор.", RES.bcListening]],
    [["Economist Podcasts: выпуск 10 минут", "Прослушайте и выделите структуру аргумента.", RES.economist],
     ["Merriam-Webster: слова из подкаста", "Проверьте 3 слова из выпуска.", RES.merriam]],
    [["Неделя 3: пересказ на слух", "Перескажите услышанное за 90 секунд.", RES.bbcLearning]]
  ]],
  ["Неделя 4 · Reading: скорость и Scanning", [
    [["British Council: B2 Reading — скорость", "Прочитайте текст за 6 минут без словаря.", RES.bcReading]],
    [["Cambridge C1 Advanced: формат Reading", "Сравните требования с B2.", RES.cambridgeC1]],
    [["British Council: scanning по ключевым словам", "Найдите 8 ответов за 4 минуты.", RES.bcReading],
     ["Oxford Learner's Dictionaries: слово из текста", "Разберите одно слово глубоко.", RES.oxford]],
    [["The Guardian: короткая статья", "Прочитайте и выпишите 5 синонимов.", RES.guardian]],
    [["British Council: Reading — matching", "Тренируйте сопоставление заголовков.", RES.bcReading]],
    [["Economist Podcasts: текст + аудио", "Слушайте выпуск, читая расшифровку.", RES.economist],
     ["Merriam-Webster: синонимы", "Подберите точный синоним к 3 словам.", RES.merriam]],
    [["Неделя 4: словарь коллокаций", "Соберите 15 коллокаций из прочитанного.", RES.bcVocabulary]]
  ]],
  ["Неделя 5 · Reading: True/False/Not Given", [
    [["British Council: True/False/Not Given", "Разберите логику трёх вариантов ответа.", RES.bcReading]],
    [["British Council: заголовки и главная мысль", "Тренируйте главную мысль абзаца.", RES.bcReading]],
    [["Cambridge B2 First: чтение в формате", "Пройдите официальный образец.", RES.cambridgeB2],
     ["YouGlish: слова из задания", "Проверьте произношение сложных слов.", RES.youglish]],
    [["The Guardian: аналитическая статья", "Найдите аргумент и контраргумент.", RES.guardian]],
    [["British Council: Reading — детали", "Отмечайте, где ответ выводится логически.", RES.bcReading]],
    [["TED-Ed: текст урока", "Прочитайте расшифровку и выпишите тезисы.", RES.tedEd],
     ["Oxford Learner's Dictionaries: коллокации", "Проверьте сочетаемость 5 слов.", RES.oxford]],
    [["Неделя 5: разбор ошибок Reading", "Пересмотрите 10 неверных ответов.", RES.bcReading]]
  ]],
  ["Неделя 6 · Writing Task 1: данные", [
    [["British Council: Writing B2 — структура", "Изучите структуру ответа и критерии.", RES.bcWriting]],
    [["British Council: описание графиков", "Напишите 120 слов про тренд.", RES.bcWriting]],
    [["Cambridge C1 Advanced: критерии письма", "Сверьте свой текст с критериями.", RES.cambridgeC1],
     ["Merriam-Webster: слова для трендов", "Подберите точные глаголы роста и падения.", RES.merriam]],
    [["British Council: связки в письме", "Вставьте 6 связок в свой текст.", RES.bcGrammar]],
    [["Economist Podcasts: язык данных", "Выпишите 5 выражений о статистике.", RES.economist]],
    [["British Council: письмо с сравнением", "Опишите два графика и сравните их.", RES.bcWriting],
     ["Oxford Learner's Dictionaries: предлоги", "Проверьте предлоги при числах и датах.", RES.oxford]],
    [["Неделя 6: редактура текста", "Сократите текст на 15% без потери смысла.", RES.bcWriting]]
  ]],
  ["Неделя 7 · Writing Task 2: аргумент", [
    [["British Council: Writing — эссе", "Разберите структуру эссе-мнения.", RES.bcWriting]],
    [["British Council: план эссе за 5 минут", "Составьте план на 4 абзаца.", RES.bcWriting]],
    [["The Guardian: колонка", "Найдите тезис и три аргумента автора.", RES.guardian],
     ["Oxford Learner's Dictionaries: академические слова", "Выпишите 8 академических выражений.", RES.oxford]],
    [["British Council: эссе 250 слов", "Напишите эссе за 40 минут.", RES.bcWriting]],
    [["Cambridge B2 First: критерии эссе", "Проверьте свой текст по критериям.", RES.cambridgeB2],
     ["Merriam-Webster: точность слова", "Сравните близкие по смыслу слова.", RES.merriam]],
    [["Economist Podcasts: аргументация", "Запишите 5 сильных аргументов из выпуска.", RES.economist]],
    [["Неделя 7: самопроверка эссе", "Найдите 10 ошибок в своём тексте.", RES.bcGrammar]]
  ]],
  ["Неделя 8 · Speaking Part 1–2", [
    [["British Council: Speaking Part 1", "Ответьте на 10 вопросов без подготовки.", RES.bcSpeaking]],
    [["British Council: Speaking Part 2 — карточка", "Говорите 2 минуты по карточке.", RES.bcSpeaking]],
    [["YouGlish: интонация вопросов", "Повторите интонацию трёх вопросов.", RES.youglish],
     ["Oxford Learner's Dictionaries: ударение", "Проверьте ударение в 10 словах.", RES.oxford]],
    [["The English We Speak: разговорные фразы", "Вставьте 4 фразы в свой монолог.", RES.bbcWeSpeak]],
    [["British Council: Speaking — беглость", "Говорите 3 минуты без пауз.", RES.bcSpeaking]],
    [["TED-Ed: риторика", "Разберите, как говорит лектор.", RES.tedEd],
     ["Merriam-Webster: слова-связки", "Подберите связки для перехода между идеями.", RES.merriam]],
    [["Неделя 8: запись монолога", "Запишите ответ и разберите ошибки.", RES.bcSpeaking]]
  ]],
  ["Неделя 9 · Speaking Part 3 и беглость", [
    [["British Council: Speaking Part 3", "Отвечайте развёрнуто на абстрактные вопросы.", RES.bcSpeaking]],
    [["British Council: обсуждение и аргумент", "Потренируйте согласие и возражение.", RES.bcSpeaking]],
    [["Economist Podcasts: дискуссия", "Перенимайте структуру аргументов.", RES.economist],
     ["YouGlish: связная речь", "Повторите фразу целиком за носителем.", RES.youglish]],
    [["The English We Speak: идиомы в речи", "Используйте 3 идиомы в своём ответе.", RES.bbcWeSpeak]],
    [["British Council: Speaking — точность", "Работайте над грамматической точностью.", RES.bcGrammar]],
    [["BBC Learning English: курс разговорного", "Пройдите урок и повторите вслух.", RES.bbcLearning],
     ["Oxford Learner's Dictionaries: словосочетания", "Выпишите 6 полезных словосочетаний.", RES.oxford]],
    [["Неделя 9: интервью с собой", "Ответьте на 15 вопросов подряд.", RES.bcSpeaking]]
  ]],
  ["Неделя 10 · Лексика B2 → C1: коллокации", [
    [["British Council: Vocabulary B2–C1", "Разберите раздел коллокаций.", RES.bcVocabulary]],
    [["British Council: фразовые глаголы", "Выучите 10 фразовых глаголов.", RES.bcVocabulary]],
    [["Oxford Learner's Dictionaries: коллокации", "Проверьте сочетаемость 10 слов.", RES.oxford],
     ["Merriam-Webster: оттенки значения", "Сравните 5 пар синонимов.", RES.merriam]],
    [["The Guardian: язык заголовков", "Найдите 8 идиом и коллокаций.", RES.guardian]],
    [["British Council: словообразование", "Потренируйте суффиксы существительных.", RES.bcGrammar]],
    [["6 Minute English: лексика выпуска", "Выпишите 8 выражений и примеры.", RES.bbcSixMinute],
     ["YouGlish: новые слова вслух", "Проверьте произношение новых слов.", RES.youglish]],
    [["Неделя 10: личный словарь", "Соберите 20 карточек в SRS.", RES.bcVocabulary]]
  ]],
  ["Неделя 11 · Грамматика C1: сложные конструкции", [
    [["British Council: инверсия", "Разберите инверсию после отрицаний.", RES.bcGrammar]],
    [["British Council: условные предложения", "Пройдите смешанные conditionals.", RES.bcGrammar]],
    [["Cambridge C1 Advanced: грамматика в заданиях", "Сверьте требования C1.", RES.cambridgeC1],
     ["Oxford Learner's Dictionaries: предлоги", "Проверьте 8 сложных предлогов.", RES.oxford]],
    [["British Council: пассив и номинализация", "Перепишите 5 фраз академично.", RES.bcGrammar]],
    [["British Council: косвенная речь", "Потренируйте reported speech.", RES.bcGrammar]],
    [["Merriam-Webster: usage notes", "Прочитайте 3 заметки о употреблении.", RES.merriam],
     ["The English We Speak: разговорная грамматика", "Сравните с формальной нормой.", RES.bbcWeSpeak]],
    [["Неделя 11: тест по грамматике", "Пройдите раздел и разберите ошибки.", RES.bcGrammar]]
  ]],
  ["Неделя 12 · Полный mock-тест и разбор", [
    [["Cambridge B2 First: полный образец", "Пройдите Reading и Listening по времени.", RES.cambridgeB2]],
    [["British Council: разбор Reading", "Проверьте ответы и запишите причины ошибок.", RES.bcReading]],
    [["British Council: разбор Listening", "Сверьте ответы и повторите сложные места.", RES.bcListening],
     ["Oxford Learner's Dictionaries: слова из теста", "Разберите 10 слов из заданий.", RES.oxford]],
    [["British Council: эссе по времени", "Напишите Task 2 за 40 минут.", RES.bcWriting]],
    [["British Council: устная часть mock", "Пройдите все три части подряд.", RES.bcSpeaking]],
    [["Economist Podcasts: интенсивное слушание", "20 минут без пауз и пересказ.", RES.economist],
     ["Merriam-Webster: слова из выпуска", "Проверьте 5 новых слов.", RES.merriam]],
    [["Неделя 12: план на финал", "Соберите список слабых мест.", RES.ielts]]
  ]],
  ["Неделя 13 · Финальная полировка", [
    [["British Council: слабое место №1", "Час работы над главной ошибкой.", RES.bcListening]],
    [["British Council: слабое место №2", "Час работы над второй ошибкой.", RES.bcReading]],
    [["Cambridge C1 Advanced: формат C1", "Изучите, что отличает C1 от B2.", RES.cambridgeC1],
     ["YouGlish: сложные слова", "Проверьте произношение 10 слов.", RES.youglish]],
    [["British Council: письмо C1", "Напишите текст уровня C1 за 45 минут.", RES.bcWriting]],
    [["British Council: Speaking C1", "Говорите 10 минут на абстрактную тему.", RES.bcSpeaking]],
    [["TED-Ed: финальное слушание", "Слушайте лекцию и конспектируйте.", RES.tedEd],
     ["Oxford Learner's Dictionaries: финальный список", "Повторите 20 своих слов.", RES.oxford]],
    [["Финал: чек-лист 90 дней", "Отметьте прогресс и поставьте новую цель.", RES.cambridgeLearn]]
  ]]
];

/* 13 недель × 7 дней = 91; в план входят 90 дней (последний резервный день не занимаем). */
export const ROADMAP_PLAN_DAYS = 90;

export function buildPlan90Roadmap(startDate) {
  const days = [];
  let index = 0;
  for (const [phase, weekDays] of PLAN_WEEKS) {
    for (const entries of weekDays) {
      index += 1;
      if (index > ROADMAP_PLAN_DAYS) break;
      days.push({
        dayIndex: index,
        dateLabel: `День ${index}`,
        phase,
        tasks: entries.map(([title, note, url]) => ({ id: nextId(), title, note, url, done: false, completedAt: 0 }))
      });
    }
  }
  return {
    version: ROADMAP_VERSION,
    title: "B2 → C1 · 90 дней",
    startDate: normalizeIsoDate(startDate, ROADMAP_START_FALLBACK),
    source: "Бесплатные ресурсы: Cambridge English, British Council LearnEnglish, BBC Learning English, IELTS.org, Oxford Learner's Dictionaries, Merriam-Webster, YouGlish, TED-Ed, Economist и Guardian Podcasts.",
    days
  };
}


/* ---------- v5.7: реальный 13-недельный план IELTS Advantage VIP (1 дек 2026 → 1 мар 2027) ---------- */
export const IELTS_PLAN_START = "2026-12-01";
export const IELTS_PLAN_EXAM = "2027-03-01";
export const IELTS_PLAN_TARGET = "Band 7.5 (Writing · Speaking · Reading · Listening)";
export const IELTS_PLAN_WEEKLY_HOURS = 10;
export const IELTS_PLAN_TOTAL_HOURS = 130;
export const IELTS_PLAN_TITLE = "IELTS · Band 7.5 · 13 недель";
export const IELTS_PLAN_BUTTON = "Загрузить мой план IELTS (1 дек 2026 → 1 мар 2027)";
export const OVERDUE_LABEL = "Отложенные дела";

const IELTS_SECTIONS = Object.freeze({
  L: "Listening", R: "Reading", S: "Speaking", W2: "Writing Task 2", W1: "Writing Task 1 Academic",
  GM: "Grammar Mastery", AVB: "Advanced Vocabulary Builder", GEC: "General English Course", PE: "Pronunciation Enhancement", X: "Итоги"
});
/* Задача: «Название ~ раздел ~ пояснение ~ минуты»; задачи дня разделены « ;; ». Все занятия по 60 минут, если не указано иное. */
const IELTS_WEEKS = [
  ["Неделя 1 · Listening: основы", [
    ["2026-12-01", "Listening — Are you ready? (self-assessment) ~ L ;; Reading — Are you ready? (self-assessment) ~ R"],
    ["2026-12-02", "Summary Completion ~ L ;; Multiple Choice ~ L"],
    ["2026-12-03", "Table Completion ~ L ;; Sentence Completion ~ L"],
    ["2026-12-04", "Matching ~ L ;; Labelling Maps or Plans ~ L"],
    ["2026-12-05", "Short Answer ~ L"]]],
  ["Неделя 2 · Listening: приёмы", [
    ["2026-12-07", "Form Filling ~ L"],
    ["2026-12-08", "Prediction ~ L ;; Synonyms and Paraphrasing ~ L"],
    ["2026-12-09", "Word Limit ~ L ;; Numbers ~ L"],
    ["2026-12-10", "Letters ~ L ;; Addresses ~ L"],
    ["2026-12-11", "Dates ~ L ;; Connected Speech ~ L"],
    ["2026-12-12", "Signposting ~ L"]]],
  ["Неделя 3 · Listening → Speaking", [
    ["2026-12-14", "Vocabulary ~ L"],
    ["2026-12-15", "Practice ~ L ~ финальный модуль Listening ;; Overview ~ S"],
    ["2026-12-16", "Think Like an Examiner ~ S ;; Everything You Need to Know About Part 1 ~ S"],
    ["2026-12-17", "My Unique Part 2 Strategy ~ S ;; Everything You Need to Know About Part 3 ~ S"],
    ["2026-12-18", "Vocabulary ~ S ;; Grammar ~ S"],
    ["2026-12-19", "Pronunciation ~ S"]]],
  ["Неделя 4 · Speaking → Reading", [
    ["2026-12-21", "Fluency and Coherence ~ S"],
    ["2026-12-22", "Practice and Final Test Day ~ S ~ финальный модуль Speaking ;; Short Answer ~ R"],
    ["2026-12-23", "Matching Headings ~ R ;; Multiple Choice ~ R"],
    ["2026-12-24", "True/False/Not Given ~ R ;; Labelling a Diagram ~ R"],
    ["2026-12-25", "Matching Names ~ R ;; Matching Information ~ R"],
    ["2026-12-26", "Table Completion ~ R"]]],
  ["Неделя 5 · Reading → Writing Task 2", [
    ["2026-12-28", "Yes/No/Not Given ~ R"],
    ["2026-12-29", "Summary Completion ~ R ;; Matching Sentences ~ R"],
    ["2026-12-30", "Sentence Completion ~ R ~ финальный модуль Reading ;; Welcome And Overview ~ W2"],
    ["2026-12-31", "Understand and Analyse ANY Task 2 Question ~ W2 ;; How to Think Like an Examiner ~ W2"],
    ["2027-01-01", "Ideas and Reducing Language Errors ~ W2 ;; Introductions ~ W2 ~ формула из двух предложений"],
    ["2027-01-02", "Main Body Paragraphs ~ W2 ~ Topic → Explanation → Example"]]],
  ["Неделя 6 · Writing Task 2 → Task 1", [
    ["2027-01-04", "Conclusions and Review ~ W2"],
    ["2027-01-05", "Opinion Essays ~ W2 ;; Discussion Essays ~ W2"],
    ["2027-01-06", "Problems/Causes and Solutions ~ W2 ;; Advantages and Disadvantages ~ W2"],
    ["2027-01-07", "Double Questions ~ W2 ~ финальный модуль Writing Task 2 ;; Welcome ~ W1"],
    ["2027-01-08", "Question Types and Marking Criteria ~ W1 ;; Analyse Graphs, Charts and Tables ~ W1"],
    ["2027-01-09", "Planning, Structure and Identifying Key Features ~ W1"]]],
  ["Неделя 7 · Writing Task 1 Academic", [
    ["2027-01-11", "Introductions and Overviews ~ W1"],
    ["2027-01-12", "Details Paragraphs ~ W1 ;; Line Graphs and Bar Charts ~ W1"],
    ["2027-01-13", "Pie Charts and Tables ~ W1 ;; Multiple Graphs ~ W1"],
    ["2027-01-14", "Grammar and Vocabulary Guide ~ W1 ;; Process Questions ~ W1"],
    ["2027-01-15", "Maps Questions ~ W1 ~ финальный модуль Writing Task 1 Academic ;; ★ Writing Feedback Session 1 — Submit Task 1 Academic ~ W1"],
    ["2027-01-16", "Marking Criteria, Common Errors and Proofreading ~ GM"]]],
  ["Неделя 8 · Grammar Mastery", [
    ["2027-01-18", "Simple vs. Complex Sentences ~ GM"],
    ["2027-01-19", "Practice — Complex Sentences 1 ~ GM ;; Practice — Complex Sentences 2 ~ GM"],
    ["2027-01-20", "Relative Clauses ~ GM ;; Practice — Relative Clauses ~ GM"],
    ["2027-01-21", "Conditionals ~ GM ;; Practice — Conditionals ~ GM"],
    ["2027-01-22", "Punctuation ~ GM ;; ★ Writing Feedback Session 2 — Submit Task 2 (Opinion or Discussion) ~ W2"],
    ["2027-01-23", "Practice — Punctuation ~ GM"]]],
  ["Неделя 9 · Grammar Mastery: приоритет №1", [
    ["2027-01-25", "Subject-Verb Agreement ~ GM ~ приоритет №1"],
    ["2027-01-26", "Practice — Subject-Verb Agreement ~ GM ;; Tenses ~ GM"],
    ["2027-01-27", "Practice — Tenses ~ GM ;; -ing or to + infinitive ~ GM"],
    ["2027-01-28", "Practice — -ing or to + infinitive ~ GM ;; Passive vs. Active ~ GM"],
    ["2027-01-29", "Prepositions ~ GM ;; Practice — Prepositions ~ GM"],
    ["2027-01-30", "Nouns ~ GM"]]],
  ["Неделя 10 · Vocabulary", [
    ["2027-02-01", "Practice — Countable and Uncountable Nouns ~ GM"],
    ["2027-02-02", "Articles ~ GM ;; Practice — Articles ~ GM ~ финальный модуль Grammar Mastery"],
    ["2027-02-03", "Improvement Plan ~ AVB ;; Vocabulary Habit ~ AVB"],
    ["2027-02-04", "Paraphrasing ~ AVB ;; Using Higher-Level Vocabulary ~ AVB"],
    ["2027-02-05", "Accuracy ~ AVB ;; ★ Writing Feedback Session 3 — Submit Task 2 (Problems/Solutions or Adv/Disadv) ~ W2"],
    ["2027-02-06", "Collocations ~ AVB"]]],
  ["Неделя 11 · Vocabulary и Speaking", [
    ["2027-02-08", "Reviewing Vocabulary ~ AVB"],
    ["2027-02-09", "Synonyms ~ AVB ;; Keeping It Simple ~ AVB"],
    ["2027-02-10", "★ One-to-One Lesson 1 — Mock Speaking Test ~ S ~ ~ 30 ;; The Environment ~ AVB"],
    ["2027-02-11", "Health ~ AVB ;; Business ~ AVB"],
    ["2027-02-12", "★ Writing Feedback Session 4 — Submit Task 1 Academic (hardest type) ~ W1 ;; Describing Feelings ~ AVB"],
    ["2027-02-13", "Improving Your Vocabulary ~ GEC"]]],
  ["Неделя 12 · Pronunciation", [
    ["2027-02-15", "Improving Your Pronunciation ~ GEC"],
    ["2027-02-16", "Common Mistakes and Useful Resources ~ PE ;; The Individual Sounds of English ~ PE"],
    ["2027-02-17", "Pronouncing Each Sound Correctly ~ PE ;; Sentences and Pronunciation Features ~ PE"],
    ["2027-02-18", "Noticing Pronunciation Features ~ PE ;; ★ Writing Feedback Session 5 — Submit Task 2 (final polish) ~ W2"],
    ["2027-02-19", "Producing Features Accurately ~ PE ;; Grammatical Intonation ~ PE"],
    ["2027-02-20", "Maintaining Improvements and Test Day ~ PE"]]],
  ["Неделя 13 · Повторение и финал", [
    ["2027-02-22", "Paraphrasing in Task 2 Essays ~ GEC"],
    ["2027-02-23", "Formal vs. Informal Language ~ GEC ;; Sounding More Fluent ~ GEC"],
    ["2027-02-24", "★ One-to-One Lesson 2 — Final Mock Speaking Test ~ S ~ ~ 30 ;; Improving Your English Every Day ~ GEC"],
    ["2027-02-25", "Improving Your Speaking ~ GEC ;; Improving Your Writing ~ GEC"],
    ["2027-02-26", "Improving Your Grammar ~ GEC ;; Sentence Stress ~ GEC"],
    ["2027-02-27", "Light review of 5 writing feedback reports & 2 mock Speaking notes ~ X"],
    ["2027-02-28", "День отдыха перед экзаменом (без зубрёжки) ~ X ~ ~ 0"],
    ["2027-03-01", "★ День экзамена IELTS (цель: Band 7.5) ~ X ~ ~ 0"]]]
];

/* Куда ведёт тихая ссылка на задаче: IELTS Lab (письмо, лексика, Listening) или Произношение. */
export function ieltsLinkFor(section, title = "") {
  if (section === "S" || section === "PE") return "pronunciation";
  if (section === "GEC" && /pronunciation|stress|fluent|intonation/i.test(title)) return "pronunciation";
  if (/Connected Speech/i.test(title)) return "pronunciation";
  if (section === "L" || section === "W1" || section === "W2" || section === "GM" || section === "AVB") return "ielts";
  return "";
}

export function parseIeltsTask(raw) {
  const [titleRaw, sec = "", extra = "", mins = ""] = String(raw).split(" ~ ").map(part => part.trim());
  const minutes = mins === "" ? 60 : Number(mins);
  const label = IELTS_SECTIONS[sec] || "";
  const noteParts = [label, extra, minutes ? `${minutes} мин` : ""].filter(Boolean);
  return { title: titleRaw, section: sec, note: noteParts.join(" · "), minutes, link: ieltsLinkFor(sec, titleRaw) };
}

export function buildIeltsRoadmap(previous = null) {
  const doneKey = new Set();
  if (previous && Array.isArray(previous.days) && previous.kind === "ielts") {
    const start = roadmapStartDate(previous, IELTS_PLAN_START);
    for (const day of previous.days) for (const task of day.tasks || []) if (task.done) doneKey.add(dateForDayIndex(start, day.dayIndex) + "|" + task.title);
  }
  const days = [];
  IELTS_WEEKS.forEach(([phase, weekDays], weekIndex) => {
    for (const [iso, tasksRaw] of weekDays) {
      const dayIndex = Math.round((Date.parse(iso + "T00:00:00Z") - Date.parse(IELTS_PLAN_START + "T00:00:00Z")) / 86400000) + 1;
      const [yy, mm, dd] = iso.split("-").map(Number);
      const wd = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"][new Date(Date.UTC(yy, mm - 1, dd)).getUTCDay()];
      const mon = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"][mm - 1];
      days.push({
        dayIndex, dateLabel: `${wd} ${dd} ${mon}`, phase, week: weekIndex + 1,
        tasks: tasksRaw.split(" ;; ").map(parseIeltsTask).map(task => ({
          id: nextId(), title: task.title, note: task.note, url: "", section: task.section, minutes: task.minutes, link: task.link,
          done: doneKey.has(iso + "|" + task.title), completedAt: doneKey.has(iso + "|" + task.title) ? localDayKey() : ""
        }))
      });
    }
  });
  return {
    version: ROADMAP_VERSION, kind: "ielts", title: IELTS_PLAN_TITLE, startDate: IELTS_PLAN_START, examDate: IELTS_PLAN_EXAM,
    target: IELTS_PLAN_TARGET, weeklyHours: IELTS_PLAN_WEEKLY_HOURS, totalHours: IELTS_PLAN_TOTAL_HOURS,
    source: "Личный план Dmitrii по курсу IELTS Advantage VIP. Воскресенья — отдых. Без оценок и серий: просто следующий шаг.",
    days
  };
}

/* «До экзамена: N дн. (1 мар 2027)» — спокойно, без давления. */
export function formatExamChip(todayISO, examISO = IELTS_PLAN_EXAM) {
  const t = normalizeIsoDate(todayISO, ""), e = normalizeIsoDate(examISO, "");
  if (!t || !e) return "";
  const days = Math.round((Date.parse(e + "T00:00:00Z") - Date.parse(t + "T00:00:00Z")) / 86400000);
  const [y, m, d] = e.split("-").map(Number);
  const mon = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"][m - 1];
  const label = `${d} ${mon} ${y}`;
  if (days < 0) return `Экзамен: ${label}`;
  if (days === 0) return `Сегодня экзамен (${label})`;
  return `До экзамена: ${days} дн. (${label})`;
}

/* Встроенные заготовки без личных отметок можно спокойно заменить настоящим планом. */
export function isUntouchedBuiltInRoadmap(roadmap) {
  if (!roadmap || roadmap.kind === "ielts") return false;
  if (!/B2 → C1/.test(String(roadmap.title || ""))) return false;
  return !(roadmap.days || []).some(day => (day.tasks || []).some(task => task.done));
}

/* ---------- Хранилище ---------- */
function normalizeRoadmap(raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.days)) return buildPlan90Roadmap();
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
      completedAt: roadmapCompletedDay(task.completedAt, Boolean(task.done)),
      section: cleanText(task.section || "", 8),
      minutes: Number.isFinite(Number(task.minutes)) ? Number(task.minutes) : undefined,
      link: task.link === "ielts" || task.link === "pronunciation" ? task.link : ""
    })).filter(task => task.title)
  }));
  return {
    version: ROADMAP_VERSION,
    title: cleanText(raw.title || "Roadmap", 90),
    startDate: normalizeIsoDate(raw.startDate, localDayKey()),
    source: cleanText(raw.source || "", 300),
    paceMode: raw.paceMode === "catchup" ? "catchup" : "normal",
    ...(raw.kind === "ielts" ? { kind: "ielts", examDate: normalizeIsoDate(raw.examDate, IELTS_PLAN_EXAM), target: cleanText(raw.target || IELTS_PLAN_TARGET, 120), weeklyHours: Number(raw.weeklyHours) || IELTS_PLAN_WEEKLY_HOURS, totalHours: Number(raw.totalHours) || IELTS_PLAN_TOTAL_HOURS } : {}),
    days,
    ...(raw.catchUp && typeof raw.catchUp === "object" && raw.catchUp.originalDatesById && typeof raw.catchUp.originalDatesById === "object" ? {
      catchUp: {
        appliedAt: Number(raw.catchUp.appliedAt) || 0,
        startIso: normalizeIsoDate(raw.catchUp.startIso, ""),
        normalResumeIso: normalizeIsoDate(raw.catchUp.normalResumeIso, ""),
        overdueCount: Math.max(0, Math.floor(Number(raw.catchUp.overdueCount) || 0)),
        originalDatesById: Object.fromEntries(Object.entries(raw.catchUp.originalDatesById)
          .filter(([key, value]) => typeof key === "string" && key && normalizeIsoDate(value, ""))
          .map(([key, value]) => [key.slice(0, 60), normalizeIsoDate(value, "")]))
      }
    } : {})
  };
}

function readRoadmap() {
  try {
    const raw = localStorage.getItem(ROADMAP_LS);
    if (!raw) return buildIeltsRoadmap();
    const saved = normalizeRoadmap(JSON.parse(raw));
    return isUntouchedBuiltInRoadmap(saved) ? buildIeltsRoadmap() : saved;
  } catch { return buildIeltsRoadmap(); }
}

function writeRoadmap(roadmap) {
  try { localStorage.setItem(ROADMAP_LS, JSON.stringify(roadmap)); return true; }
  catch { return false; }
}

/* v5.21: завершение дела Roadmap из «Сфер» Планнера.
   Ищем по id, затем по названию (встроенный план без сохранения получает новые id). */
export function completeRoadmapTask(taskOrId, { done = true } = {}) {
  const roadmap = readRoadmapForProjection();
  const wantedId = typeof taskOrId === "string" ? taskOrId : String(taskOrId?.id || "");
  const wantedTitle = typeof taskOrId === "object" ? String(taskOrId?.title || "").trim() : "";
  let hit = null;
  for (const day of roadmap.days || []) {
    for (const task of day.tasks || []) {
      if ((wantedId && task.id === wantedId) || (!wantedId && wantedTitle && task.title === wantedTitle) || (wantedId && wantedTitle && task.title === wantedTitle)) {
        hit = task;
        if (task.id === wantedId) break;
      }
    }
    if (hit?.id === wantedId) break;
  }
  if (!hit) return false;
  hit.done = Boolean(done);
  hit.completedAt = done ? localDayKey() : "";
  const ok = writeRoadmap(roadmap);
  if (ok) {
    try { globalThis.dispatchEvent?.(new CustomEvent("hub:activity", { detail: { type: "roadmap" } })); } catch { /* шина */ }
    try { globalThis.__monolithCloud?.requestSync?.("roadmap"); } catch { /* облако недоступно */ }
  }
  return ok;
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
  const todayStamp = new Date();
  let calYear = todayStamp.getFullYear();
  let calMonth = todayStamp.getMonth() + 1;
  let selectedIso = localDayKey(todayStamp);

  const save = () => {
    writeRoadmap(roadmap);
    try {
      const cloud = ctx.hub?.cloud;
      if (cloud && Array.isArray(roadmap?.days) && roadmap.days.length) {
        cloud.enqueue("roadmap", { ...roadmap, updatedAt: Date.now() });
      }
    } catch { /* облако не блокирует локальное сохранение */ }
  };
  const rerender = () => { if (mounted) paint(); };
  const queueSchedule = (mode = roadmapPaceMode(roadmap)) => computeRoadmapQueueSchedule(roadmap, {
    todayIso: localDayKey(), paceMode: mode, examDate: roadmap.examDate || IELTS_PLAN_EXAM
  });

  const header = () => {
    const bar = el("header", { class: "roadmap-top" });
    const back = el("button", { type: "button", class: "roadmap-btn roadmap-back ui-home-btn", "aria-label": "На главный экран MONOLITH", title: "На главный экран" });
  const backIcon = createUiIcon("home", 20);
  if (backIcon) back.append(backIcon);
    back.addEventListener("click", () => { if (typeof ctx.close === "function") ctx.close(); });
    const title = el("div", { class: "roadmap-top-title" });
    title.append(el("strong", { text: "Roadmap" }), el("small", { text: roadmap.title }));
    const examText = roadmap.examDate ? formatExamChip(localDayKey(), roadmap.examDate) : "";
    if (examText) title.append(el("small", { class: "roadmap-exam-chip", "data-testid": "roadmap-exam-chip", text: examText }));
    const manage = el("button", { type: "button", class: "roadmap-btn ui-icon-btn", "aria-label": "Импорт и редактирование" });
    const manageIcon = createUiIcon("settings", 20); if (manageIcon) manage.append(manageIcon);
    manage.addEventListener("click", () => { view = view === "manage" ? "today" : "manage"; rerender(); });
    bar.append(back, title, manage);
    return bar;
  };

  function taskRow(task, day) {
    const row = el("div", { class: "roadmap-task" });
    row.dataset.done = String(Boolean(task.done));
    const check = el("button", { type: "button", class: "roadmap-check", role: "checkbox", "aria-checked": String(Boolean(task.done)), "aria-label": "Отметить: " + task.title });
    check.addEventListener("click", () => {
      task.done = !task.done;
      task.completedAt = task.done ? localDayKey() : "";
      save();
      /* v4.7: закрытое дело → авто-отметка привязанной привычки (hub:activity {type:"roadmap"}). */
      if (task.done && typeof window !== "undefined" && typeof CustomEvent !== "undefined") {
        try { window.dispatchEvent(new CustomEvent("hub:activity", { detail: { type: "roadmap" } })); } catch { /* шина недоступна */ }
        habitPulse = Date.now();
      }
      rerender();
    });
    const body = el("div", { class: "roadmap-task-body" });
    body.append(el("p", { class: "roadmap-task-title", text: task.title }));
    if (task.note) body.append(el("p", { class: "roadmap-task-note", text: task.note }));
    if (task.url) {
      const link = el("a", { class: "roadmap-task-link", href: task.url, target: "_blank", rel: "noopener noreferrer", text: "↗ Открыть материал" });
      body.append(link);
    }
    if (task.link) {
      const deep = el("button", { type: "button", class: "roadmap-task-deeplink", "data-testid": "roadmap-deeplink", text: task.link === "pronunciation" ? "→ Произношение" : "→ IELTS Lab" });
      deep.addEventListener("click", () => {
        if (task.link === "pronunciation") { if (typeof ctx.openModule === "function") ctx.openModule("pronunciation"); return; }
        const lab = ctx.app?.ielts;
        if (lab && typeof lab.open === "function") { try { void ctx.close?.(); } catch { /* модуль уже закрыт */ } setTimeout(() => lab.open(), 120); }
        else ctx.notify?.("IELTS Lab ещё загружается.");
      });
      body.append(deep);
    }
    const actions = el("div", { class: "roadmap-task-actions" });
    const edit = el("button", { type: "button", class: "roadmap-mini", "aria-label": "Изменить задачу" });
    const editIcon = createUiIcon("edit", 15); if (editIcon) edit.append(editIcon);
    edit.addEventListener("click", () => openTaskEditor(day, task));
    const del = el("button", { type: "button", class: "roadmap-mini", "aria-label": "Удалить задачу" });
    const delIcon = createUiIcon("close", 15); if (delIcon) del.append(delIcon);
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

  /* ---------- v4.2: даты, «Сегодня», «Календарь» ---------- */
  const startIso = () => roadmapStartDate(roadmap, localDayKey());

  function isoForDay(day) {
    return dateForDayIndex(startIso(), day?.dayIndex);
  }

  function dayByIso(iso) {
    return roadmap.days.find(day => isoForDay(day) === iso) || null;
  }

  function formatRuDate(iso) {
    const clean = normalizeIsoDate(iso, "");
    if (!clean) return "";
    const [year, month, day] = clean.split("-").map(Number);
    const months = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
    return `${day} ${months[month - 1]} ${year}`;
  }

  function dayDisplayLabel(day) {
    const iso = isoForDay(day);
    const clean = normalizeIsoDate(iso, "");
    if (!clean) return String(day?.dateLabel || "");
    const [year, month, date] = clean.split("-").map(Number);
    const weekdays = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
    const months = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
    const weekday = weekdays[new Date(Date.UTC(year, month - 1, date)).getUTCDay()];
    const weekMatch = String(day?.phase || "").match(/Неделя\s+(\d+)/i);
    const week = Number(day?.week) || (weekMatch ? Number(weekMatch[1]) : 0);
    return `${weekday}, ${date} ${months[month - 1]}${week ? ` · Неделя ${week}` : day?.phase ? ` · ${day.phase}` : ""}`;
  }

  function dayState(day, today) {
    const tasks = Array.isArray(day?.tasks) ? day.tasks : [];
    if (!tasks.length) return "empty";
    const done = tasks.filter(task => task.done).length;
    const iso = isoForDay(day);
    if (done === tasks.length) return "closed";
    if (iso && iso < today) return "overdue";
    if (done > 0) return "partial";
    return "open";
  }

  function taskList(tasks, day) {
    const list = el("div", { class: "roadmap-focus-list" });
    for (const task of tasks) list.append(taskRow(task, day));
    return list;
  }

  function entryList(entries) {
    const list = el("div", { class: "roadmap-focus-list" });
    for (const entry of entries) list.append(taskRow(entry.task, entry.day));
    return list;
  }

  function paceBar() {
    const schedule = queueSchedule();
    const normalSchedule = queueSchedule("normal");
    const wrap = el("section", { class: "roadmap-pace", "data-testid": "roadmap-pace", "aria-label": "Ритм Roadmap" });
    const head = el("div", { class: "roadmap-pace-head" });
    head.append(el("span", { class: "roadmap-pace-label", text: "Ритм" }));
    const buttons = el("div", { class: "roadmap-pace-options", role: "group", "aria-label": "Выберите ритм" });
    for (const [id, label] of [["normal", "Обычный (1–2/день)"], ["catchup", "Нагон (+1/день)"]]) {
      const btn = el("button", {
        type: "button", class: "roadmap-pace-btn", text: label,
        "data-testid": `roadmap-pace-${id}`, "aria-pressed": String(schedule.mode === id)
      });
      if (schedule.mode === id) btn.classList.add("is-active");
      btn.addEventListener("click", () => {
        if (roadmapPaceMode(roadmap) === id) return;
        roadmap.paceMode = id;
        save();
        rerender();
      });
      buttons.append(btn);
    }
    head.append(buttons);
    const status = el("p", { class: "roadmap-pace-status", "data-testid": "roadmap-pace-status" });
    const finish = schedule.finishIso ? formatRuDate(schedule.finishIso) : "";
    if (!schedule.pendingTotal) {
      status.textContent = "Все дела закрыты — очередь пуста.";
    } else if (schedule.mode === "catchup") {
      const days = schedule.catchUpDays ? ` · нагон ${schedule.catchUpDays} дн.` : "";
      const normal = normalSchedule.finishIso ? ` При обычном ритме: ${formatRuDate(normalSchedule.finishIso)}.` : "";
      status.textContent = `Финиш: ${finish || "—"}${days}.${normal}`;
    } else {
      const examHint = schedule.examIso && (!schedule.finishIso || schedule.finishIso > schedule.examIso)
        ? ` · экзамен ${formatRuDate(schedule.examIso)}` : "";
      status.textContent = `Финиш: ${finish || "—"} · очередь ${schedule.pendingTotal} дел${examHint}.`;
    }
    wrap.append(head, status);
    return wrap;
  }

  function startDateRow() {
    const row = el("div", { class: "roadmap-start" });
    const label = el("label", { class: "roadmap-start-label" });
    const input = el("input", { type: "date", class: "roadmap-start-input", "aria-label": "Дата старта плана", value: startIso() });
    input.addEventListener("change", () => {
      const next = normalizeIsoDate(input.value, "");
      if (!next) return;
      roadmap.startDate = next;
      save();
      rerender();
    });
    label.append(el("span", { text: "Старт плана" }), input);
    const shift = el("button", { type: "button", class: "roadmap-btn roadmap-shift", text: "Сдвинуть на сегодня", "aria-label": "Поставить старт на сегодня" });
    shift.addEventListener("click", () => {
      roadmap.startDate = localDayKey();
      save();
      rerender();
    });
    row.append(label, shift);
    return row;
  }

  function overdueBlock(today) {
    const overdue = getOverdueRoadmapTasks(roadmap, today);
    if (!overdue.count) return null;
    const details = el("details", { class: "roadmap-overdue" });
    const summary = el("summary", { class: "roadmap-overdue-summary", text: `${OVERDUE_LABEL} (прошлые дни: ${overdue.count})` });
    details.append(summary);
    const list = el("div", { class: "roadmap-overdue-list" });
    for (const entry of overdue.days) {
      list.append(el("p", { class: "roadmap-overdue-date", text: formatRuDate(entry.iso) }));
      for (const task of entry.tasks) list.append(taskRow(task, entry.day));
    }
    details.append(list);
    details.append(catchUpCard(today));
    return details;
  }

  /* v5.20: «Догнать график (+1/день)» — предпросмотр и применение сдвига. */
  function catchUpCard(today) {
    const startIso = today;
    const plan = computeRoadmapCatchUp(roadmapCatchUpItems(roadmap), { startIso });
    if (!plan.overdueCount) return el("p", { class: "roadmap-catchup-hint", text: "Просроченных дел нет — график ровный." });
    const card = el("section", { class: "roadmap-catchup", "data-testid": "roadmap-catchup" });
    card.append(el("h3", { class: "roadmap-catchup-title", text: "Догнать график (+1/день)" }));
    const total = plan.overdueCount;
    const days = Number(plan.catchUpDays) || 0;
    const preview = `Пропущено дел: ${total} · нагон с сегодня (${formatRuDate(startIso)}) · +1 дело к дневной норме ${days ? `на ${days} дн.` : ""} → обычный ритм с ${formatRuDate(plan.normalResumeIso)}`;
    card.append(el("p", { class: "roadmap-catchup-text", text: preview, "data-testid": "roadmap-catchup-preview" }));
    const apply = el("button", { type: "button", class: "roadmap-btn roadmap-catchup-apply", text: "Применить сдвиг", "data-testid": "roadmap-catchup-apply" });
    apply.addEventListener("click", () => {
      roadmap = applyRoadmapCatchUp(roadmap, plan.planDatesById, {
        startIso, normalResumeIso: plan.normalResumeIso, overdueCount: plan.overdueCount
      });
      save();
      rerender();
      if (typeof ctx.notify === "function") ctx.notify("График сдвинут: +1 дело в день, затем обычный ритм.");
    });
    card.append(apply);
    return card;
  }

  function catchUpResetRow() {
    if (!roadmap?.catchUp) return null;
    const row = el("div", { class: "roadmap-catchup-reset" });
    row.append(el("span", { class: "roadmap-muted", text: "Сдвиг графика применён" }));
    const reset = el("button", { type: "button", class: "roadmap-btn", text: "Сбросить сдвиг", "data-testid": "roadmap-catchup-reset" });
    reset.addEventListener("click", () => {
      roadmap = resetRoadmapCatchUp(roadmap);
      save();
      rerender();
    });
    row.append(reset);
    return row;
  }

  /* v4.7: тихий статус привязанной привычки на «Сегодня» (переход в 1 тап). */
  let habitPulse = 0;
  let linkedHabits = [];
  let linkedLoadedAt = -1;
  function linkedHabitChip() {
    if (linkedLoadedAt !== habitPulse) {
      linkedLoadedAt = habitPulse;
      const mark = habitPulse;
      import("./habits.js").then(async mod => {
        if (mark === habitPulse) await new Promise(resolve => setTimeout(resolve, 250));
        const list = await mod.readLinkedHabits("roadmap");
        const changed = JSON.stringify(list) !== JSON.stringify(linkedHabits);
        linkedHabits = list;
        if (changed && mounted && view === "today") rerender();
      }).catch(() => {});
    }
    if (!linkedHabits.length) return null;
    const done = linkedHabits.filter(item => item.done).length;
    const chip = el("button", { type: "button", class: "roadmap-habit-chip", "data-testid": "roadmap-habit-chip" });
    chip.append(el("span", { text: "🗺️ Привычка" }), el("strong", { text: linkedHabits.length === 1 ? linkedHabits[0].name : `${linkedHabits.length} привычки` }), el("span", { class: "roadmap-habit-state", text: done === linkedHabits.length ? "✓ отмечена" : `${done}/${linkedHabits.length}` }));
    chip.setAttribute("aria-label", "Привязанная привычка: открыть Привычки");
    chip.addEventListener("click", () => { if (typeof ctx.openModule === "function") ctx.openModule("habits"); });
    return chip;
  }

  function todayView() {
    const today = localDayKey();
    const schedule = queueSchedule();
    const entries = schedule.buckets.get(today) || [];
    const card = el("section", { class: "roadmap-focus", "aria-label": "Задачи на сегодня" });
    card.append(el("p", { class: "roadmap-kicker", text: `Сегодня · ${formatRuDate(today)}` }));
    card.append(paceBar());
    const habitChip = linkedHabitChip();
    if (habitChip) card.append(habitChip);
    if (!entries.length) {
      const nextIso = [...schedule.buckets.keys()].filter(iso => iso > today).sort()[0] || "";
      if (!schedule.pendingTotal) {
        card.append(el("h2", { class: "roadmap-focus-day", text: "Очередь закрыта" }));
        card.append(el("p", { class: "roadmap-done-line", text: "Все дела закрыты. Спокойно закрывайте день." }));
      } else if (nextIso) {
        card.append(el("h2", { class: "roadmap-focus-day", text: "Свободный день" }));
        card.append(el("p", { class: "roadmap-muted", text: `Сегодня по квоте задач нет. Следующий шаг: ${formatRuDate(nextIso)}.` }));
      } else {
        card.append(el("h2", { class: "roadmap-focus-day", text: "Свободный день" }));
        card.append(el("p", { class: "roadmap-muted", text: "На сегодня задач нет — можно отдохнуть." }));
      }
      return card;
    }
    const pending = entries.filter(entry => !entry.done);
    card.append(el("h2", { class: "roadmap-focus-day", text: `${entries.length} ${entries.length === 1 ? "дело" : "дел"} в очереди на сегодня` }));
    if (!pending.length) card.append(el("p", { class: "roadmap-done-line", text: "На сегодня всё сделано. Спокойно закрывайте день." }));
    card.append(entryList(entries));
    return card;
  }

  function calendarView() {
    const today = localDayKey();
    const wrap = el("section", { class: "roadmap-calendar-block", "aria-label": "Календарь маршрута" });
    const head = el("div", { class: "roadmap-cal-head" });
    const prev = el("button", { type: "button", class: "roadmap-btn roadmap-cal-nav", "aria-label": "Предыдущий месяц" });
    const prevIcon = createUiArrowSvg("left", 18); if (prevIcon) prev.append(prevIcon);
    const next = el("button", { type: "button", class: "roadmap-btn roadmap-cal-nav", "aria-label": "Следующий месяц" });
    const nextIcon = createUiArrowSvg("right", 18); if (nextIcon) next.append(nextIcon);
    const months = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
    head.append(prev, el("strong", { class: "roadmap-cal-month", text: `${months[calMonth - 1]} ${calYear}` }), next);

    const shiftMonth = delta => {
      const stamp = new Date(Date.UTC(calYear, calMonth - 1 + delta, 1));
      calYear = stamp.getUTCFullYear();
      calMonth = stamp.getUTCMonth() + 1;
      rerender();
    };
    prev.addEventListener("click", () => shiftMonth(-1));
    next.addEventListener("click", () => shiftMonth(1));

    const grid = el("div", { class: "roadmap-cal" });
    for (const label of ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"]) grid.append(el("span", { class: "roadmap-cal-dow", text: label }));
    for (const week of buildMonthGrid(calYear, calMonth)) {
      for (const iso of week) {
        if (!iso) { grid.append(el("span", { class: "roadmap-cal-empty" })); continue; }
        const day = dayByIso(iso);
        const state = dayState(day, today);
        const cell = el("button", { type: "button", class: "roadmap-cal-day", "aria-label": `${formatRuDate(iso)}${day ? " · " + dayDisplayLabel(day) : ""}` });
        cell.dataset.state = state;
        cell.dataset.iso = iso;
        if (iso === today) cell.dataset.today = "true";
        if (iso === selectedIso) cell.dataset.selected = "true";
        cell.append(el("span", { class: "roadmap-cal-num", text: String(Number(iso.slice(8, 10))) }));
        cell.addEventListener("click", () => { selectedIso = iso; rerender(); });
        grid.append(cell);
      }
    }
    wrap.append(head, grid);

    if (selectedIso) {
      const day = dayByIso(selectedIso);
      const panel = el("div", { class: "roadmap-cal-panel" });
      panel.append(el("p", { class: "roadmap-kicker", text: formatRuDate(selectedIso) }));
      if (!day) panel.append(el("p", { class: "roadmap-muted", text: "В этот день по плану задач нет." }));
      else {
        panel.append(el("h3", { class: "roadmap-cal-panel-title", text: dayDisplayLabel(day) }));
        panel.append(taskList(day.tasks, day));
      }
      wrap.append(panel);
    }
    return wrap;
  }

  function listView() {
    const wrap = el("div", { class: "roadmap-list-view" });
    wrap.append(paceBar(), filterBar(), daySections());
    return wrap;
  }

  function viewSwitcher() {
    const bar = el("div", { class: "roadmap-views", role: "tablist", "aria-label": "Вид Roadmap" });
    for (const [id, label] of [["today", "Сегодня"], ["calendar", "Календарь"], ["list", "Список"]]) {
      const btn = el("button", { type: "button", class: "roadmap-view-btn", text: label, role: "tab", "aria-selected": String(view === id) });
      if (view === id) btn.classList.add("is-active");
      btn.addEventListener("click", () => { view = id; rerender(); });
      bar.append(btn);
    }
    return bar;
  }

  function progressBlock() {
    const info = getTodayRoadmapTasks(roadmap);
    const streak = roadmapStreak(roadmap);
    const block = el("section", { class: "roadmap-progress", "aria-label": "Прогресс маршрута" });
    const head = el("div", { class: "roadmap-progress-head" });
    const streakLine = el("span", { class: "roadmap-streak" });
    if (streak) {
      const flame = createUiIcon("flame", 15);
      if (flame) streakLine.append(flame);
      streakLine.append(el("span", { text: `${streak} дн. подряд` }));
    } else streakLine.textContent = "Серия ещё не начата";
    head.append(el("strong", { text: `Выполнено ${info.done} из ${info.total} · ${info.percent}%` }), streakLine);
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
    const schedule = queueSchedule();
    const isos = [...schedule.buckets.keys()].sort();
    for (const iso of isos) {
      const all = schedule.buckets.get(iso) || [];
      const entries = all.filter(entry => filter === "all" || (filter === "done" ? entry.done : !entry.done));
      if (!entries.length) continue;
      const details = el("details", { class: "roadmap-day", id: "roadmap-day-" + iso, "data-iso": iso });
      const doneCount = all.filter(entry => entry.done).length;
      const summary = el("summary", { class: "roadmap-day-summary" });
      summary.append(el("span", { text: formatRuDate(iso) }), el("small", { text: `${doneCount}/${all.length}` }));
      details.append(summary);
      details.append(entryList(entries));
      wrap.append(details);
    }
    if (!wrap.childNodes.length) wrap.append(el("p", { class: "roadmap-muted", text: "В этом фильтре пока нет задач." }));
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
    const flexible = el("section", { class: "roadmap-flexible", "data-testid": "roadmap-flexible", "aria-label": "Гибкий график и праздники" });
    flexible.append(
      el("h3", { class: "roadmap-h3", text: "Гибкий график и праздники" }),
      el("p", { class: "roadmap-muted", text: "Старт плана и сдвиг на сегодня живут здесь, чтобы не сбивать фокус ежедневного экрана." }),
      startDateRow()
    );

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
    const resetPlan = el("button", { type: "button", class: "roadmap-btn", text: "↻ План B2 → C1 · 90 дней" });
    resetPlan.addEventListener("click", () => { roadmap = buildPlan90Roadmap(startIso()); save(); view = "today"; rerender(); });
    const ieltsBtn = el("button", { type: "button", class: "roadmap-btn roadmap-ielts-load", "data-testid": "roadmap-load-ielts", text: IELTS_PLAN_BUTTON });
    ieltsBtn.addEventListener("click", () => { roadmap = buildIeltsRoadmap(roadmap); save(); view = "today"; rerender(); });
    actions.append(ieltsBtn, importBtn, fileBtn, exportBtn, addDay, resetPlan, fileInput);

    /* ---------- v5.10 (ECO-02): тихая связка Roadmap ↔ Планнер и привычка «IELTS Roadmap» ---------- */
    let plannerOn = true;
    try { plannerOn = roadmapPlannerEnabled(localStorage.getItem(ROADMAP_PLANNER_LS)); } catch { /* приватный режим */ }
    const plannerToggle = el("button", { type: "button", class: "roadmap-btn roadmap-planner-toggle", "data-testid": "roadmap-planner-toggle", "aria-pressed": String(plannerOn) });
    const paintPlannerToggle = () => {
      plannerToggle.setAttribute("aria-pressed", String(plannerOn));
      plannerToggle.replaceChildren(
        el("span", { text: "Показывать задачи дня в Планнере" }),
        el("span", { class: "roadmap-planner-state", text: plannerOn ? " · вкл" : " · выкл" })
      );
    };
    paintPlannerToggle();
    plannerToggle.addEventListener("click", () => {
      plannerOn = !plannerOn;
      try { localStorage.setItem(ROADMAP_PLANNER_LS, plannerOn ? "1" : "0"); } catch { /* приватный режим */ }
      paintPlannerToggle();
      if (typeof ctx.notify === "function") ctx.notify(plannerOn ? "Задачи дня вернутся в Планнер." : "Задачи дня больше не показываются в Планнере.");
    });

    const habitBtn = el("button", { type: "button", class: "roadmap-btn roadmap-habit-link", "data-testid": "roadmap-link-habit" });
    const paintHabitButton = (linked) => {
      habitBtn.dataset.linked = String(Boolean(linked));
      habitBtn.replaceChildren(el("span", { text: linked ? "Привычка привязана ✓" : "Привязать привычку „IELTS Roadmap“" }));
    };
    paintHabitButton(false);
    void (async () => {
      try {
        const habits = await import("./habits.js");
        const linked = await habits.hasRoadmapHabit();
        if (habitBtn.isConnected) paintHabitButton(linked);
      } catch { /* привычки недоступны — кнопка остаётся приглашением */ }
    })();
    habitBtn.addEventListener("click", () => {
      void (async () => {
        try {
          const habits = await import("./habits.js");
          const result = await habits.ensureRoadmapHabit();
          paintHabitButton(Boolean(result.id));
          if (typeof ctx.notify === "function") ctx.notify(result.created ? "Привычка „IELTS Roadmap“ создана." : "Привычка „IELTS Roadmap“ уже привязана.");
        } catch {
          if (typeof ctx.notify === "function") ctx.notify("Не удалось привязать привычку — попробуйте позже.");
        }
      })();
    });
    const bridges = el("div", { class: "roadmap-bridges" }, plannerToggle, habitBtn);

    const info = el("p", { class: "roadmap-muted", text: roadmap.source || "Свой маршрут: дни, задачи, заметки и ссылки." });
    wrap.append(flexible, bridges, mdLabel, actions, info);
    return wrap;
  }

  function paint() {
    const body = el("div", { class: "roadmap-body" });
    if (view === "manage") body.append(manageView());
    else if (view === "calendar") body.append(viewSwitcher(), progressBlock(), calendarView());
    else if (view === "list") body.append(viewSwitcher(), progressBlock(), listView());
    else body.append(viewSwitcher(), todayView(), progressBlock());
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







