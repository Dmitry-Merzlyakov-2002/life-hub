
﻿/* v5.47: контракт «мягкая практика английского, тихий корректор, журнал Runglish,
   вечерняя рефлексия и Writing C1–C2». Только node:test + node:assert/strict. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  RUNGLISH_TRAPS,
  scanEnglishQuietly,
  RUNGLISH_LOG_LS,
  readRunglishLog,
  recordRunglishHit,
  topRunglishPatterns,
  clearRunglishLog,
  prioritizeTrapsByCategories,
  buildRunglishDetox,
  WRITING_C1_BLUEPRINTS,
  EVENING_REFLECTION_PROMPTS,
  getReflectionPromptForDate,
  detectUsedTargetWords,
  hasBandScore
} from "../public/js/ielts.js";
import { readGentleEnglish, writeGentleEnglish, GENTLE_ENGLISH_LS } from "../public/js/storage.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = path => readFileSync(`${ROOT}${path}`, "utf8");

const BANNED = new RegExp(
  "\\b(?:" + "in" + "nerHTML|out" + "erHTML|insert" + "AdjacentHTML)\\b|\\b" + "e" + "val\\s*\\(|new\\s+" + "Function|document\\." + "write"
);

function fakeStore() {
  const data = new Map();
  return {
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: key => { data.delete(key); }
  };
}

function shePaths(source) {
  const m = /SHELL_PATHS = \[([\s\S]*?)\n\];/.exec(source);
  assert.ok(m, "SHELL_PATHS не найден");
  return [...m[1].matchAll(/"([^"]+)"/g)].map(hit => hit[1]);
}

/* ---------- Task 1: ловушки и тихий сканер ---------- */

test("v5.47 Task 1: RUNGLISH_TRAPS — 50+ уникальных валидных ловушек", () => {
  assert.ok(Array.isArray(RUNGLISH_TRAPS), "RUNGLISH_TRAPS должен быть массивом");
  assert.ok(RUNGLISH_TRAPS.length >= 50, "нужно не меньше 50 ловушек, есть " + RUNGLISH_TRAPS.length);
  const cats = new Set(["preposition", "calque", "article", "collocation", "register", "grammar"]);
  const ids = new Set();
  for (const trap of RUNGLISH_TRAPS) {
    assert.ok(trap && typeof trap === "object", "ловушка должна быть объектом");
    for (const field of ["id", "cat", "wrong", "right", "pattern", "whyRu", "exampleEn"]) {
      assert.equal(typeof trap[field], "string", `${trap.id || "?"}: поле ${field} должно быть строкой`);
      assert.ok(trap[field].trim().length > 0, `${trap.id || "?"}: поле ${field} не должно быть пустым`);
    }
    assert.ok(cats.has(trap.cat), `${trap.id}: неизвестная категория ${trap.cat}`);
    assert.ok(!ids.has(trap.id), "дубль id: " + trap.id);
    ids.add(trap.id);
    assert.ok(!/\(\?<[=!]/.test(trap.pattern), `${trap.id}: lookbehind запрещён`);
    assert.doesNotThrow(() => new RegExp(trap.pattern, "i"), `${trap.id}: шаблон не компилируется`);
  }
});

test("v5.47 Task 1: scanEnglishQuietly ловит depend from и actual problem с точными индексами", () => {
  const text = "This issue will depend from the actual problem";
  const hits = scanEnglishQuietly(text);
  assert.ok(hits.length >= 2, "должно быть минимум два попадания");
  assert.ok(hits.length <= 3, "не больше трёх попаданий");
  const depend = hits.find(hit => hit.matched === "depend from");
  assert.ok(depend, "пропущено «depend from»");
  assert.equal(depend.replacement, "depend on");
  assert.equal(text.slice(depend.start, depend.end), "depend from");
  assert.equal(depend.start, text.indexOf("depend from"));
  const actual = hits.find(hit => /actual problem/.test(hit.matched));
  assert.ok(actual, "пропущено «actual problem»");
  assert.equal(text.slice(actual.start, actual.end), actual.matched);
  for (const hit of hits) {
    for (const field of ["id", "cat", "matched", "replacement", "whyRu"]) {
      assert.equal(typeof hit[field], "string", "поле " + field + " должно быть строкой");
      assert.ok(hit[field].length > 0, "поле " + field + " пустое");
    }
    assert.ok(Number.isInteger(hit.start) && Number.isInteger(hit.end));
    assert.ok(hit.start < hit.end);
  }
});

test("v5.47 Task 1: сканер молчит на русском и на одном латинском слове", () => {
  assert.deepEqual(scanEnglishQuietly("Купить хлеб и молоко завтра утром"), []);
  assert.deepEqual(scanEnglishQuietly(""), []);
  assert.deepEqual(scanEnglishQuietly("depend"), []);
  assert.deepEqual(scanEnglishQuietly(null), []);
});

test("v5.47 Task 1: режим registerPairs не ломает базовый контракт", () => {
  const hits = scanEnglishQuietly("Please utilize this option", { registerPairs: [["utilize", "use"]] });
  assert.ok(Array.isArray(hits));
  assert.ok(hits.length <= 3);
});

/* ---------- Task 1: личный журнал Runglish ---------- */

test("v5.47 Task 1: журнал Runglish хранится локально, копится по категориям и чистится", () => {
  const store = fakeStore();
  assert.equal(RUNGLISH_LOG_LS, "hub_runglish_log_v1");
  assert.equal(readRunglishLog(store).examples.length, 0);
  recordRunglishHit({ cat: "preposition", wrong: "depend from", right: "depend on", noteRu: "depend + on", now: Date.UTC(2026, 11, 23) }, store);
  recordRunglishHit({ cat: "preposition", wrong: "listen music", right: "listen to music", noteRu: "listen + to", now: Date.UTC(2026, 11, 23) }, store);
  recordRunglishHit({ cat: "calque", wrong: "actual problem", right: "current problem", noteRu: "actual = реальный", now: Date.UTC(2026, 11, 23) }, store);
  const log = readRunglishLog(store);
  assert.equal(log.cats.preposition, 2);
  assert.equal(log.cats.calque, 1);
  assert.equal(log.examples.length, 3);
  assert.equal(log.examples[0].wrong, "actual problem");
  assert.ok(store.getItem(RUNGLISH_LOG_LS).includes("depend from"), "журнал должен лежать в localStorage");
  const top = topRunglishPatterns(log, 2);
  assert.equal(top[0].cat, "preposition");
  assert.equal(top[0].count, 2);
  assert.equal(top[0].wrong, "listen music");
  assert.equal(top.length, 2);
  const cleared = clearRunglishLog(store);
  assert.equal(cleared.examples.length, 0);
  assert.equal(readRunglishLog(store).examples.length, 0);
});

test("v5.47 Task 1: журнал хранит только 40 последних уникальных примеров", () => {
  const store = fakeStore();
  for (let i = 0; i < 60; i++) {
    recordRunglishHit({ cat: "grammar", wrong: "wrong " + i, right: "right " + i, noteRu: "n" + i, now: Date.UTC(2026, 11, 23) }, store);
  }
  const log = readRunglishLog(store);
  assert.equal(log.examples.length, 40);
  assert.equal(log.examples[0].wrong, "wrong 59");
  assert.equal(log.cats.grammar, 60);
});

test("v5.47 Task 1: Detox ставит частые категории первыми", () => {
  const traps = prioritizeTrapsByCategories(RUNGLISH_TRAPS, ["grammar", "preposition"]);
  assert.equal(traps[0].cat, "grammar");
  assert.equal(traps.filter(trap => trap.cat === "preposition")[0].cat, "preposition");
  assert.equal(traps.length, RUNGLISH_TRAPS.length);
  const deck = buildRunglishDetox([], Math.random, { traps: 6, upgrades: 2, priorityCats: ["grammar"] });
  assert.ok(Array.isArray(deck) && deck.length > 0);
  assert.equal(deck[0].kind, "trap");
  const first = RUNGLISH_TRAPS.find(trap => trap.id === deck[0].id);
  assert.ok(first, "ловушка из колоды должна быть известна");
  assert.equal(first.cat, "grammar", "первой идёт приоритетная категория");
  assert.ok(deck[0].why_ru.length > 0);
});

/* ---------- Task 1: Writing C1–C2 ---------- */

test("v5.47 Task 1: WRITING_C1_BLUEPRINTS — 16+ каркасов четырёх типов без Band score", () => {
  assert.ok(Array.isArray(WRITING_C1_BLUEPRINTS));
  assert.ok(WRITING_C1_BLUEPRINTS.length >= 16, "нужно 16+ каркасов, есть " + WRITING_C1_BLUEPRINTS.length);
  const types = new Set(WRITING_C1_BLUEPRINTS.map(item => item.type));
  assert.deepEqual([...types].sort(), ["advantages_disadvantages", "discussion", "opinion", "problem_solution"]);
  const ids = new Set();
  for (const item of WRITING_C1_BLUEPRINTS) {
    assert.ok(!ids.has(item.id), "дубль id: " + item.id);
    ids.add(item.id);
    for (const field of ["id", "type", "typeRu", "promptEn", "thesisFrame", "runglishWatchRu", "b2Draft", "c1Model", "whyC1Ru"]) {
      assert.equal(typeof item[field], "string", `${item.id}: ${field} должен быть строкой`);
      assert.ok(item[field].trim().length > 0, `${item.id}: ${field} пуст`);
      assert.ok(!hasBandScore(item[field]), `${item.id}: ${field} содержит Band score`);
    }
    assert.ok(Array.isArray(item.bodyFrames) && item.bodyFrames.length >= 3, `${item.id}: нужно 3+ bodyFrames`);
    assert.ok(Array.isArray(item.c1Lexis) && item.c1Lexis.length >= 4, `${item.id}: нужно 4+ c1Lexis`);
    assert.notEqual(item.b2Draft.trim(), item.c1Model.trim(), `${item.id}: B2 и C1 должны различаться`);
  }
});

/* ---------- Task 3: вечерняя рефлексия ---------- */

test("v5.47 Task 3: 30 спокойных вопросов и детерминированный выбор по дате", () => {
  assert.ok(Array.isArray(EVENING_REFLECTION_PROMPTS));
  assert.ok(EVENING_REFLECTION_PROMPTS.length >= 30, "нужно 30+ вопросов, есть " + EVENING_REFLECTION_PROMPTS.length);
  for (const prompt of EVENING_REFLECTION_PROMPTS) {
    assert.equal(typeof prompt, "string");
    assert.ok(prompt.trim().length > 10);
    assert.ok(!hasBandScore(prompt));
  }
  assert.equal(getReflectionPromptForDate("2026-12-24"), getReflectionPromptForDate("2026-12-24"));
  assert.equal(getReflectionPromptForDate("2026-12-25"), getReflectionPromptForDate("2026-12-25"));
  assert.ok(EVENING_REFLECTION_PROMPTS.includes(getReflectionPromptForDate("2026-12-24")));
  assert.match(getReflectionPromptForDate("2026-12-24"), /\?$/, "вопрос дня должен быть вопросом");
});

test("v5.47 Task 1: detectUsedTargetWords подсвечивает только реально использованные слова", () => {
  const used = detectUsedTargetWords("Mitigated risk matters here, and mitigate again", ["mitigate", "resilient"]);
  assert.equal(used.mitigate, true);
  assert.equal(used.resilient, false);
  assert.deepEqual(detectUsedTargetWords("", ["mitigate"]), { mitigate: false });
});

/* ---------- Task 2: мягкая практика ---------- */

test("v5.47 Task 2: gentleEnglish по умолчанию включён и сохраняется", () => {
  const store = fakeStore();
  assert.equal(GENTLE_ENGLISH_LS, "hub_gentle_english_v1");
  assert.equal(readGentleEnglish(store), true);
  assert.equal(writeGentleEnglish(false, store), false);
  assert.equal(store.getItem(GENTLE_ENGLISH_LS), "0");
  assert.equal(readGentleEnglish(store), false);
  assert.equal(writeGentleEnglish(true, store), true);
  assert.equal(readGentleEnglish(store), true);
});

test("v5.47 Task 2: gentleEnglish в HUB_PREFS_FIELDS, журнал Runglish — только локально", () => {
  const merge = read("/public/js/sync_merge.js");
  const cloud = read("/public/js/cloud_sync.js");
  const prefs = /HUB_PREFS_FIELDS = Object\.freeze\(\[([\s\S]*?)\]\);/.exec(merge);
  assert.ok(prefs, "HUB_PREFS_FIELDS не найден");
  assert.ok(prefs[1].includes('"gentleEnglish"'), "gentleEnglish должен быть в HUB_PREFS_FIELDS");
  const privateKeys = /PRIVATE_LOCAL_KEYS = Object\.freeze\(\[([\s\S]*?)\]\);/.exec(merge);
  assert.ok(privateKeys, "PRIVATE_LOCAL_KEYS не найден");
  assert.ok(privateKeys[1].includes('"hub_runglish_log_v1"'), "журнал должен быть в PRIVATE_LOCAL_KEYS");
  const forbidden = /FORBIDDEN_KEYS = Object\.freeze\(\[([\s\S]*?)\]\);/.exec(cloud);
  assert.ok(forbidden, "FORBIDDEN_KEYS не найден");
  assert.ok(forbidden[1].includes('"hub_runglish_log_v1"'), "журнал должен быть в FORBIDDEN_KEYS");
  assert.ok(read("/public/js/storage.js").includes("GENTLE_ENGLISH_LS"));
});

test("v5.47 Task 2: мягкие плейсхолдеры и пилюля → EN есть в трёх модулях", () => {
  const capture = read("/public/js/quick_capture.js");
  const planner = read("/public/js/modules/planner.js");
  const notes = read("/public/js/modules/notes.js");
  assert.ok(capture.includes("Трата, дело, заметка или слово"), "плейсхолдер быстрого ввода");
  assert.ok(planner.includes("Quick task for today (EN or RU)…"), "плейсхолдер планнера");
  assert.ok(notes.includes("Заголовок на английском (или по-русски)…"), "плейсхолдер заголовка заметки");
  assert.ok(notes.includes("→ EN") && planner.includes("→ EN"), "пилюля → EN");
  assert.ok(notes.includes("✦ Проверить слог"), "Tier 2 в заметках");
  assert.ok(notes.includes("readGentleEnglish"), "мягкая практика читается из storage.js");
});

/* ---------- SACRED PRIVACY ---------- */

test("v5.47: секретная папка полностью отключает английские функции", () => {
  const notes = read("/public/js/modules/notes.js");
  assert.ok(notes.includes("const coachAllowed = () => !secret && !secretMode && readGentleEnglish();"), "нужен строгий гвард coachAllowed");
  /* Панель мягкой практики добавляется только для обычной заметки. */
  assert.ok(/if \(!secret\) dialogBody\.append\(coachBar, enPill, enPanel, coachCheck, coachReview\);/.test(notes), "панель должна монтироваться только вне секрета");
  /* Переключение в секретный режим мгновенно гасит подсказки, ИИ и журнал. */
  assert.ok(/if \(secretMode\) \{ hideCoachBar\(\); hideEn\(\); coachCheck\.hidden = true; coachReview\.hidden = true;/.test(notes), "секретный режим должен гасить корректор");
  /* v5.61: полоска «2 мин на английском» больше не монтируется в списке заметок —
     микро-практика переезжает в Roadmap (v5.63), помощник остаётся в модуле. */
  assert.equal(/body\.append\(buildReflectionStrip\(\)\)/.test(notes), false, "рефлексия ушла из списка заметок");
  assert.ok(notes.includes("function buildReflectionStrip()"), "помощник рефлексии остаётся доступным");
  /* Вызовы ИИ и журнала в редакторе стоят рядом с гвардом coachAllowed.
     Помощники (до первого coachAllowed) и вечерняя рефлексия — вне секретного пути по построению. */
  const firstGuard = notes.indexOf("coachAllowed");
  assert.ok(firstGuard > 0, "гвард coachAllowed должен существовать");
  const calls = [...notes.matchAll(/recordRunglishHit|coachRequestCheck\(/g)].map(hit => hit.index);
  assert.ok(calls.length >= 3, "ожидались вызовы корректора");
  for (const index of calls) {
    if (index < firstGuard) continue;
    const before = notes.slice(Math.max(0, index - 1200), index);
    assert.ok(before.includes("coachAllowed"), "вызов вне гварда coachAllowed: " + notes.slice(index - 60, index + 40).trim());
  }
});

/* ---------- Task 4: версии, оболочка, безопасность ---------- */

test("v5.47 Task 4: SHELL_PATHS — 119 одинаковых путей, library.json последним", () => {
  const sw = shePaths(read("/public/sw.js"));
  const offline = shePaths(read("/public/js/offline.js"));
  assert.equal(sw.length, 119);
  assert.deepEqual(sw, offline);
  assert.equal(sw[sw.length - 1], "./data/library.json");
});

test("v5.47 Task 4: версия релиза синхронна во всех точках", () => {
  /* Версия читается из кода: тест не устаревает на каждом шаге релиза. */
  const version = /APP_VERSION = "([^"]+)"/.exec(read("/public/js/profile.js"))[1];
  const shell = /SHELL_CACHE = "([^"]+)"/.exec(read("/public/sw.js"))[1];
  assert.ok(read("/public/js/offline.js").includes(`APP_RELEASE = "${version}"`));
  assert.ok(read("/public/js/offline.js").includes(`SHELL_CACHE = "${shell}"`));
  assert.ok(read("/public/js/backup_usb.js").includes(`APP_VERSION = "${version}"`));
  assert.ok(read("/public/js/hub.js").includes(`MONOLITH v${version}`));
  assert.ok(read("/public/js/guide.js").includes(`Что нового в v${version}`));
  assert.ok(read("/CURRENT_SPEC.md").startsWith(`# CURRENT_SPEC — earApp v${version}`));
  assert.ok(read("/CURRENT_SPEC.md").includes(`SHELL_CACHE=${shell}`));
  assert.ok(read("/CURRENT_SPEC.md").includes("(119 путей)"));
  assert.ok(read("/CURRENT_SPEC.md").includes(`APP_RELEASE=${version}`));
  assert.ok(read("/README.md").includes(`## MONOLITH v${version}`));
  assert.ok(read("/.github/workflows/pages.yml").includes(shell));
});

test("v5.47 Task 4: Zero-XSS — в изменённых файлах нет опасных DOM-примитивов", () => {
  const files = [
    "/public/js/ielts.js",
    "/public/js/storage.js",
    "/public/js/hub.js",
    "/public/js/quick_capture.js",
    "/public/js/cloud_sync.js",
    "/public/js/sync_merge.js",
    "/public/js/modules/notes.js",
    "/public/js/modules/planner.js",
    "/public/sw.js"
  ];
  for (const file of files) {
    const source = read(file).replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|\s)\/\/[^\n]*/g, " ");
    assert.ok(!BANNED.test(source), file + ": найден небезопасный API");
    assert.ok(!/\(\?<[=!]/.test(source), file + ": найден lookbehind");
  }
});

test("v5.47 Task 4: CSS сбалансирован, без system-ui и голого accent у кнопок", () => {
  const files = [];
  const walk = dir => {
    for (const entry of readdirSync(`${ROOT}public/${dir}`, { withFileTypes: true })) {
      const rel = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(rel);
      else if (entry.name.endsWith(".css")) files.push("/public/" + rel);
    }
  };
  walk("css");
  assert.ok(files.length > 0);
  for (const file of files) {
    const css = read(file);
    assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, file + ": несбалансированные скобки");
    assert.ok(!css.includes("system-ui"), file + ": raw system-ui");
    for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = match[1].trim();
      if (!/button|btn|tab|-tab|chip|pill/i.test(selector)) continue;
      assert.ok(!/background(?:-color)?\s*:\s*var\(--accent\)\s*;/i.test(match[2]), `${file}: голый accent в ${selector.slice(0, 60)}`);
    }
  }
});

test("v5.47 Task 4: тач-зоны новых пилюль и чипов не меньше 44px", () => {
  const css = read("/public/css/modules/notes.css") + read("/public/css/ielts.css") + read("/public/css/modules/planner.css");
  for (const selector of [".notes-coach-act", ".notes-reflect-chip", ".notes-reflect-summary", ".planner-en-pill", ".planner-en-act", ".ielts-writing-item", ".ielts-chip"]) {
    const block = new RegExp(selector.replace(/\./g, "\\.") + "\\s*\\{([^}]*)\\}").exec(css);
    assert.ok(block, "нет стилей для " + selector);
    assert.ok(/min-height:\s*(?:4[4-9]|[5-9]\d)px/.test(block[1]), selector + ": тач-зона меньше 44px");
  }
});


