/* v5.35: пошаговые привычки, бейджи переноса и периодический carry-over.
   Чистые функции проверяются через реальный модуль; статические проверки
   читают исходники рядом с тестом. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  stepHabitProgress,
  formatRolloverBadge,
  findPeriodicCarryOverDate
} from "../public/js/modules/planner.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = path => readFileSync(`${ROOT}${path}`, "utf8");

const habit = (extra = {}) => ({
  id: "h1",
  name: "Пропылесосить",
  syncToPlanner: true,
  startDate: "2026-12-18",
  createdAt: Date.UTC(2026, 11, 18),
  goal: 1,
  schedule: { type: "every_n_days", every: 3, days: [1, 3, 5], times: 3 },
  ...extra
});

test("stepHabitProgress: goal=2 — шаг, закрытие, сброс", () => {
  assert.deepEqual(stepHabitProgress(0, 2), { count: 1, done: false, completedNow: false, stepped: true });
  assert.deepEqual(stepHabitProgress(1, 2), { count: 2, done: true, completedNow: true, stepped: true });
  assert.deepEqual(stepHabitProgress(2, 2), { count: 0, done: false, completedNow: false, stepped: false });
});

test("stepHabitProgress: goal=1", () => {
  assert.deepEqual(stepHabitProgress(0, 1), { count: 1, done: true, completedNow: true, stepped: true });
  assert.deepEqual(stepHabitProgress(1, 1), { count: 0, done: false, completedNow: false, stepped: false });
});

test("stepHabitProgress: goal=3 и защита от мусорных значений", () => {
  let current = 0;
  const counts = [];
  for (let i = 0; i < 4; i += 1) {
    const step = stepHabitProgress(current, 3);
    counts.push(step.count);
    current = step.count;
  }
  assert.deepEqual(counts, [1, 2, 3, 0]);
  assert.deepEqual(stepHabitProgress(-5, 0), { count: 1, done: true, completedNow: true, stepped: true });
});

test("formatRolloverBadge: вчера, короткая дата и пустые случаи", () => {
  assert.equal(formatRolloverBadge("2026-12-22", "2026-12-23"), "Перенесено · вчера");
  assert.equal(formatRolloverBadge("2026-12-20", "2026-12-23"), "Перенесено · 20 дек");
  assert.equal(formatRolloverBadge("", "2026-12-23"), "");
  assert.equal(formatRolloverBadge("2026-12-23", "2026-12-23"), "");
  assert.equal(formatRolloverBadge("2026-12-24", "2026-12-23"), "");
});

test("findPeriodicCarryOverDate: every_n_days возвращает один пропущенный день", () => {
  assert.equal(findPeriodicCarryOverDate(habit(), {}, "2026-12-23"), "2026-12-21");
});

test("findPeriodicCarryOverDate: закрытие 22-го отменяет перенос", () => {
  const logs = { h1: { "2026-12-22": 1 } };
  assert.equal(findPeriodicCarryOverDate(habit(), logs, "2026-12-23"), "");
});

test("findPeriodicCarryOverDate: прогресс сегодня сохраняет карточку, завтра — нет", () => {
  const logs = { h1: { "2026-12-23": 1 } };
  assert.equal(findPeriodicCarryOverDate(habit(), logs, "2026-12-23"), "2026-12-21");
  assert.equal(findPeriodicCarryOverDate(habit(), logs, "2026-12-24"), "");
});

test("findPeriodicCarryOverDate: weekdays ловит понедельник во вторник", () => {
  const weekdays = habit({
    startDate: "2026-12-01",
    schedule: { type: "weekdays", every: 2, days: [1, 3, 5], times: 3 }
  });
  assert.equal(findPeriodicCarryOverDate(weekdays, {}, "2026-12-22"), "2026-12-21");
});

test("findPeriodicCarryOverDate: daily никогда не переносится", () => {
  const daily = habit({ startDate: "2026-12-01", schedule: { type: "daily", every: 2, days: [1, 3, 5], times: 3 } });
  assert.equal(findPeriodicCarryOverDate(daily, {}, "2026-12-23"), "");
});

test("findPeriodicCarryOverDate: legacy без даты старта и уже запланированная сегодня", () => {
  const legacy = { id: "old", syncToPlanner: true, goal: 1, schedule: { type: "every_n_days", every: 3 } };
  assert.equal(findPeriodicCarryOverDate(legacy, {}, "2026-12-23"), "");
  assert.equal(findPeriodicCarryOverDate(habit(), {}, "2026-12-21"), "");
});

/* ---------- статические контракты ---------- */

const cssRule = (css, selector) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(new RegExp(escaped + "\\s*\\{([^}]*)\\}"));
  return match ? match[1] : "";
};

test("planner.css: центрированная галочка, единая карточка и защитные инварианты", () => {
  const css = read("/public/css/modules/planner.css");
  const check = cssRule(css, ".planner-check");
  for (const needle of ["display: inline-flex", "align-items: center", "justify-content: center", "line-height: 1", "text-align: center"]) {
    assert.ok(check.includes(needle), `.planner-check без ${needle}`);
  }
  assert.match(css, /\.planner-row\[data-done="true"\] \.planner-check::after\s*\{[^}]*font-size:\s*18px[^}]*font-weight:\s*700/);
  assert.ok(css.includes('.planner-row[data-partial="true"] .planner-check::after'));
  const wrap = cssRule(css, ".planner-row-wrap");
  for (const needle of ["border:", "border-radius: 12px", "background:", "overflow: hidden"]) {
    assert.ok(wrap.includes(needle), `.planner-row-wrap без ${needle}`);
  }
  const details = cssRule(css, ".planner-row-details");
  assert.ok(details.includes("border-top:"), "заметка без верхней линии");
  assert.ok(details.includes("padding: 0 12px 0 60px"), "заметка без внутреннего отступа");
  assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length);
  assert.ok(!css.includes("system-ui"));
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = match[1].trim();
    if (!/button|btn|tab|-tab|chip|pill/i.test(selector)) continue;
    assert.ok(!/background(?:-color)?\s*:\s*var\(--accent\)\s*;/i.test(match[2]), `голый accent: ${selector.slice(0, 60)}`);
  }
  assert.ok(css.includes(".planner-rollover-badge"));
  assert.ok(css.includes(".planner-sphere-rollover"));
});

test("planner.js: rolloverCard в обоих видах, шаг подключён к удержанию и списку", () => {
  const source = read("/public/js/modules/planner.js");
  const spheres = source.slice(source.indexOf("function spheresView()"), source.indexOf("function taskRow("));
  const list = source.slice(source.indexOf("function listView()"), source.indexOf("function calendarView()"));
  assert.ok(spheres.includes("rolloverCard()"), "Сферы без rolloverCard");
  assert.ok(list.includes("rolloverCard()"), "Список без rolloverCard");
  const bubble = source.slice(source.indexOf("function habitBubble("), source.indexOf("function habitListRow("));
  assert.ok(bubble.includes("stepHabitProgress("));
  assert.ok(bubble.includes("stepHabitProjection("));
  const row = source.slice(source.indexOf("function habitListRow("), source.indexOf("function roadmapPrism("));
  assert.ok(row.includes("stepHabitProjection("));
  assert.ok(row.includes('data-progress'));
});

test("quick_capture.js: короткий плейсхолдер", () => {
  const source = read("/public/js/quick_capture.js");
  assert.ok((source.includes('Трата, дело, заметка или слово') || source.includes('450 rsd')));
});

test("Zero-XSS в изменённых JS и сохранённые маркеры habits.js", () => {
  const forbidden = /\b(?:innerHTML|outerHTML|insertAdjacentHTML)\b|\beval\s*\(|new\s+Function|document\.write/;
  for (const file of ["/public/js/modules/planner.js", "/public/js/modules/habits.js", "/public/js/quick_capture.js"]) {
    assert.ok(!forbidden.test(read(file)), `${file}: небезопасный API`);
  }
  const habits = read("/public/js/modules/habits.js");
  assert.ok(habits.includes("habits-icon-search"));
  assert.ok(habits.includes("habit-icon-cat-"));
});
