


import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

/* v5.77: «Timed IELTS Writing Loop, Personal Error Ledger with Interleaved
   Grammar Drill & Roadmap Focus 80/20». Чистые ядра поднимаются на временных
   заглушках, поэтому тест работает и в частичной сборке. Windows-safe:
   только fileURLToPath / pathToFileURL, без new URL(...).pathname. */
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = rel => readFileSync(path.join(ROOT, rel), "utf8");

const stripCssComments = src => src.replace(/\/\*[\s\S]*?\*\//g, "");
const cssBlocks = src => {
  const out = [];
  for (const match of stripCssComments(src).matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    const selectors = match[1].split(",").map(part => part.trim()).filter(Boolean);
    out.push({ selectors, body: match[2] });
  }
  return out;
};
const jsFiles = dir => readdirSync(path.join(ROOT, dir), { withFileTypes: true })
  .flatMap(entry => entry.isDirectory()
    ? jsFiles(path.join(dir, entry.name)).map(inner => path.join(entry.name, inner))
    : (entry.name.endsWith(".js") ? [entry.name] : []));
const cssFiles = dir => readdirSync(path.join(ROOT, dir), { withFileTypes: true })
  .flatMap(entry => entry.isDirectory()
    ? cssFiles(path.join(dir, entry.name)).map(inner => path.join(entry.name, inner))
    : (entry.name.endsWith(".css") ? [entry.name] : []));

const PACK_EXPORTS = [
  "PACK_FILES", "loadPackJson", "loadPackAudioUrl", "normalizePart2Bank", "part2Categories",
  "pickPart2Topics", "randomPart2Topic", "filterMarkers", "markerFunctions", "formulasFor",
  "FORMULA_SECTIONS", "collocationsFor", "tatoebaFor", "checkSpellingAnswer", "listeningClips",
  "listeningAudioPath", "checkSelfCorrectionAnswer", "registerUpgradePool", "upgradePosLabel",
  "buildUpgradeRound", "checkUpgradeAnswer"
];
const PACK_STUB = PACK_EXPORTS.map(name => `export const ${name} = ${name === "PACK_FILES" ? "{}" : "() => null"};`).join("\n");

async function importIelts() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "ear574-ielts-"));
  try {
    writeFileSync(path.join(dir, "packs.js"), PACK_STUB, "utf8");
    const target = path.join(dir, "ielts.js");
    writeFileSync(target, read("public/js/ielts.js"), "utf8");
    return await import(pathToFileURL(target).href);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const ROADMAP_STUBS = {
  "ui_icons.js": "export const createUiIcon = () => null;\nexport const createUiArrowSvg = () => null;",
  "storage.js": "export const readGentleEnglish = () => null;"
};
async function importRoadmap() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "ear574-roadmap-"));
  try {
    for (const [name, content] of Object.entries(ROADMAP_STUBS)) writeFileSync(path.join(dir, name), content, "utf8");
    const modules = path.join(dir, "modules");
    mkdirSync(modules, { recursive: true });
    const target = path.join(modules, "roadmap.js");
    writeFileSync(target, read("public/js/modules/roadmap.js"), "utf8");
    return await import(pathToFileURL(target).href);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
async function withStorage(fn) {
  const previous = globalThis.localStorage;
  const map = new Map();
  globalThis.localStorage = {
    getItem: key => (map.has(String(key)) ? map.get(String(key)) : null),
    setItem: (key, value) => { map.set(String(key), String(value)); },
    removeItem: key => { map.delete(String(key)); }
  };
  try { return await fn(map); } finally {
    if (previous === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previous;
  }
}
const words = text => (String(text).match(/[A-Za-z][A-Za-z'’-]*/g) || []).length;

test("v5.77 ДИАГНОСТИКА: слова, ошибки на 100 слов по категориям, повторяющиеся леммы", async () => {
  const mod = await importIelts();
  assert.deepEqual([...mod.WRITING_ERROR_CATEGORIES], ["article", "agreement", "verb_form", "preposition", "word_choice", "repetition", "structure"]);
  assert.equal(mod.WRITING_LOOP_LS, "hub_writing_loop_v1");
  const plain = mod.computeWritingDiagnostics("one two three four five six seven eight nine ten", [{ category: "article" }, { category: "agreement" }]);
  assert.equal(plain.wordCount, 10);
  assert.equal(plain.byCategory.article, 10);
  assert.equal(plain.byCategory.agreement, 10);
  assert.equal(plain.errorsPer100, 20);
  assert.equal(plain.byCategory.structure, 0);
  const essay = "Crime is a serious problem. Crime affects people in cities. People fear crime every day. Prison does not solve crime, and prison costs money. People need prevention, not only prison. People worry about safety.";
  const diag = mod.computeWritingDiagnostics(essay);
  assert.equal(diag.wordCount, words(essay));
  assert.ok(diag.repeatedLemmas.includes("crime"), "не найден повтор crime");
  assert.ok(diag.repeatedLemmas.includes("people"), "не найден повтор people");
  assert.ok(!diag.repeatedLemmas.includes("prison"), "prison не должен считаться повтором при 3 употреблениях");
  assert.equal(diag.errorsPer100, 0);
});

test("v5.77 ПАМЯТКА ТЕМ: пять типов Task 2 с parallelPrompt и Task 1 Academic", async () => {
  const mod = await importIelts();
  const bank = mod.WRITING_PROMPTS_BANK;
  assert.equal(bank.task2.length, 5);
  assert.equal(bank.task1.length >= 3, true);
  for (const item of [...bank.task2, ...bank.task1]) {
    assert.ok(item.prompt && item.parallelPrompt && item.model, `тема ${item.id} неполная`);
    assert.notEqual(item.prompt, item.parallelPrompt, `тема ${item.id}: parallelPrompt совпадает с prompt`);
  }
  assert.deepEqual(bank.task2.map(item => item.type), ["Opinion", "Discussion", "Problems/Solutions", "Advantages/Disadvantages", "Double Question"]);
});

test("v5.77 ПОВТОР +7 ДНЕЙ: scheduleWritingRedo, потолок 50 и dueWritingRedos", async () => {
  await withStorage(async () => {
    const mod = await importIelts();
    const record = mod.scheduleWritingRedo({ taskType: "task2", prompt: "Some people think X.", parallelPrompt: "Some people think Y.", essayText: "Short essay about cities and transport.", structureChecklist: [{ id: "length", done: false }] }, "2026-12-26", 7);
    assert.equal(record.dueDate, "2027-01-02");
    assert.equal(record.done, false);
    assert.equal(record.persisted, true);
    assert.equal(record.diagnostics.wordCount > 0, true);
    const stored = JSON.parse(globalThis.localStorage.getItem("hub_writing_loop_v1"));
    assert.equal(stored.length, 1, "сессия не сохранена");
    assert.deepEqual(mod.dueWritingRedos(stored, "2026-12-26"), []);
    assert.equal(mod.dueWritingRedos(stored, "2027-01-02").length, 1);
    assert.equal(mod.dueWritingRedos([{ ...stored[0], done: true }], "2027-01-02").length, 0);
    for (let i = 0; i < 55; i += 1) mod.scheduleWritingRedo({ prompt: `Topic ${i}` }, "2026-12-26", 7);
    assert.equal(JSON.parse(globalThis.localStorage.getItem("hub_writing_loop_v1")).length, 50, "нет потолка 50 сессий");
  });
});

test("v5.77 БАНК ОШИБОК: 16 стартовых русскоязычных ошибок с приоритетом артиклей и согласования", async () => {
  const mod = await importIelts();
  assert.equal(mod.ERROR_LEDGER_LS, "hub_error_ledger_v1");
  const pool = mod.RUSSIAN_L1_STARTER_ERRORS;
  assert.equal(pool.length, 16);
  const count = category => pool.filter(item => item.category === category).length;
  assert.equal(count("article"), 6);
  assert.equal(count("agreement"), 4);
  assert.equal(count("verb_form"), 3);
  assert.equal(count("preposition"), 2);
  assert.equal(count("word_choice"), 1);
  for (const item of pool) {
    assert.ok(item.id && item.buggy && item.fixed && item.rule, `стартовая ошибка ${item.id} неполная`);
    assert.equal(item.source, "starter");
    assert.notEqual(item.buggy, item.fixed);
  }
  assert.ok(pool.some(item => item.buggy === "One of the biggest problem is air pollution."), "нет one of the biggest problem");
  const agreement = pool.filter(item => item.category === "agreement");
  assert.ok(agreement.some(item => /one of the biggest problem/i.test(item.buggy)));
});

test("v5.77 ЖУРНАЛ: appendErrorLedger дедуплицирует, приоритет новым и пользовательским, потолок 200", async () => {
  const mod = await importIelts();
  const starter = { id: "s1", category: "article", buggy: "Government should act.", fixed: "The government should act.", rule: "the", source: "starter" };
  const existing = [starter, { id: "s2", category: "agreement", buggy: "People lives here.", fixed: "People live here.", rule: "plural", source: "starter" }];
  const merged = mod.appendErrorLedger(existing, [{ id: "u1", category: "verb_form", buggy: "Have began", fixed: "Have begun", rule: "V3", source: "user" }], "2026-12-26");
  assert.equal(merged.length, 3);
  assert.equal(merged[0].id, "u1", "новая пользовательская ошибка не первая");
  assert.equal(merged[0].addedDate, "2026-12-26");
  const deduped = mod.appendErrorLedger(existing, [{ id: "u2", category: "article", buggy: "  Government   should act. ", fixed: "The government should act.", rule: "the", source: "user" }], "2026-12-26");
  assert.equal(deduped.length, 2, "дубль по normalised buggy не схлопнулся");
  assert.equal(deduped[0].id, "u2", "пользовательская версия не приоритетнее стартовой");
  const many = Array.from({ length: 210 }, (_, i) => ({ id: `m${i}`, category: "article", buggy: `Sentence number ${i} is here.`, fixed: `Fixed sentence number ${i}.`, rule: "r" }));
  assert.equal(mod.appendErrorLedger([], many, "2026-12-26").length, 200);
});

test("v5.77 ТРЕНИРОВКА: вперемешку 2–3 категории без повторов подряд, blocked только focusCategory", async () => {
  const mod = await importIelts();
  const ledger = mod.RUSSIAN_L1_STARTER_ERRORS.map(item => ({ ...item }));
  const drill = mod.buildInterleavedGrammarDrill(ledger, { mode: "interleaved", count: 5, seed: "s" });
  assert.equal(drill.length, 5);
  assert.ok(new Set(drill.map(item => item.category)).size >= 3, "меньше трёх категорий вперемешку");
  for (let i = 1; i < drill.length; i += 1) assert.notEqual(drill[i].category, drill[i - 1].category, "одна категория подряд");
  const article = mod.buildInterleavedGrammarDrill(ledger, { mode: "blocked", focusCategory: "article", count: 5, seed: "s" });
  assert.equal(article.length, 5);
  assert.ok(article.every(item => item.category === "article"), "blocked протёк в другую категорию");
  const agreement = mod.buildInterleavedGrammarDrill(ledger, { mode: "blocked", focusCategory: "agreement", count: 5, seed: "s" });
  assert.equal(agreement.length, 4);
  assert.ok(agreement.every(item => item.category === "agreement"));
  const user = mod.buildInterleavedGrammarDrill([...ledger, { id: "mine", category: "word_choice", buggy: "The amount of people", fixed: "The number of people", rule: "countable", source: "user" }], { mode: "interleaved", count: 3, seed: "s" });
  assert.equal(user[0].id, "mine", "пользовательская ошибка не выходит вперёд");
});

test("v5.77 ROADMAP: полный план 129, фокус 37–41 урок (~39 ч) с артиклями, согласованием, Task 2 и моками", async () => {
  const mod = await importRoadmap();
  assert.equal(mod.ROADMAP_TRACK_LS, "hub_roadmap_track_v1");
  assert.equal(mod.ROADMAP_LESSON_COUNT, 129);
  const full = mod.filterRoadmapLessons(mod.ROADMAP_LESSONS, "full");
  assert.equal(full.length, 129, "полный план потерял уроки");
  const focus = mod.filterRoadmapLessons(mod.ROADMAP_LESSONS, "focus8020");
  assert.ok(focus.length >= 37 && focus.length <= 41, `фокус: ${focus.length} уроков`);
  const hours = focus.reduce((sum, item) => sum + (Number(item.minutes) || 0), 0) / 60;
  assert.ok(hours >= 37 && hours <= 41, `фокус: ${hours} ч`);
  assert.ok(focus.some(item => item.title === "Articles"), "в фокусе нет Articles");
  assert.ok(focus.some(item => item.title === "Subject-Verb Agreement"), "в фокусе нет Subject-Verb Agreement");
  assert.equal(focus.filter(item => item.skill === "Writing Task 2").length, 12, "в фокусе не все 12 Writing Task 2");
  assert.equal(focus.filter(item => item.skill === "Speaking Mock").length, 2, "в фокусе не оба мока");
  assert.ok(focus.filter(item => item.skill === "Writing Task 1 Academic").length >= 8, "мало Writing Task 1 Academic");
  for (const item of focus) assert.match(item.url, /^https:\/\/pellacademy\.mykajabi\.com\//, `битая ссылка ${item.id}`);
  assert.equal(new Set(focus.map(item => item.id)).size, focus.length, "дубли в фокусе");
  assert.equal(mod.isFocus8020Lesson(mod.ROADMAP_LESSONS.find(item => item.skill === "Listening")), false);
  assert.equal(mod.isFocus8020Lesson(focus[0]), true);
  assert.deepEqual(mod.filterRoadmapLessons(mod.ROADMAP_LESSONS, "unknown"), full);
});

test("v5.77 UI-МАРКЕРЫ: Writing Loop, Банк ошибок и переключатель Roadmap", async () => {
  const ielts = read("public/js/ielts.js");
  for (const marker of ["writing-loop", "writing-loop-editor", "writing-pass1-btn", "writing-self-edit", "error-ledger-drill"]) {
    assert.ok(ielts.includes(marker), `ielts.js: нет ${marker}`);
  }
  assert.ok(ielts.includes('setAttribute("spellcheck", "false")'), "редактор без spellcheck=false");
  assert.ok(ielts.includes('setAttribute("autocorrect", "off")'), "редактор без autocorrect=off");
  assert.ok(ielts.includes('setAttribute("autocapitalize", "off")'), "редактор без autocapitalize=off");
  assert.ok(ielts.includes("Проход 1 · Найти ошибки"), "нет кнопки Проход 1");
  assert.ok(ielts.includes("writing-pass2-btn"), "нет кнопки Проход 2");
  assert.ok(ielts.includes("hub_writing_loop_v1") && ielts.includes("hub_error_ledger_v1"), "нет ключей localStorage");
  const hub = read("public/js/hub.js");
  assert.ok(hub.includes('"open-error-ledger"'), "в English Studio нет карточки банка ошибок");
  assert.ok(hub.includes("openErrorLedger"), "hub не открывает банк ошибок");
  const roadmap = read("public/js/modules/roadmap.js");
  /* v5.95: переключатель «Фокус 80/20» убран из UI — чистые хелперы остались. */
  assert.ok(!roadmap.includes('"roadmap-track-focus"') && !roadmap.includes('"roadmap-today-track-focus"'), "переключатель треков вернулся в UI");
  assert.ok(roadmap.includes("export const ROADMAP_TRACK_MODES") && roadmap.includes("export function filterRoadmapLessons"), "потеряны чистые хелперы треков");
  assert.ok(roadmap.includes("Осталось:"), "нет остатка часов");
});

test("v5.77 ВЕРСИИ И CI: 5.77 / ear-shell-v577-1, 119 путей, Zero-XSS, CSS, анти-акцент", () => {
  const hubJs = read("public/js/hub.js");
  assert.ok(read("public/js/profile.js").includes('export const APP_VERSION = "5.95";'));
  assert.ok(read("public/js/offline.js").includes('export const APP_RELEASE = "5.95";'));
  assert.ok(read("public/js/offline.js").includes('export const SHELL_CACHE = "ear-shell-v595-1";'));
  assert.ok(read("public/sw.js").includes('const SHELL_CACHE = "ear-shell-v595-1";'));
  assert.ok(read("public/js/backup_usb.js").includes('export const APP_VERSION = "5.95";'));
  assert.ok(hubJs.includes('text: "MONOLITH v5.95"'), "подпись версии в Хабе не 5.77");
  assert.ok(read("public/js/guide.js").includes("Что нового в v5.79"), "нет записи в справке");
  assert.equal((read("public/js/guide.js").match(/^  \{ id: "/gm) || []).length, 5, "в справке не 5 вкладок");
  const spec = read("CURRENT_SPEC.md");
  assert.ok(spec.startsWith("# CURRENT_SPEC — earApp v5.95"), "CURRENT_SPEC.md начинается не с v5.77");
  assert.ok(spec.includes("SHELL_CACHE=ear-shell-v595-1"));
  assert.ok(read("README.md").includes("## MONOLITH v5.95"), "в README нет v5.77");
  const pages = read(".github/workflows/pages.yml");
  assert.ok(pages.includes("MONOLITH v5.95"), "CI не знает подпись версии");
  assert.ok(pages.includes("ear-shell-v595-1"), "CI не знает версию оболочки");
  assert.ok(pages.includes('APP_VERSION = "5.95"'), "CI не проверяет APP_VERSION");
  assert.ok(pages.includes("sleep 20"), "CI-пауза sleep 20 пропала");
  for (const file of ["public/sw.js", "public/js/offline.js"]) {
    const source = read(file);
    const match = /SHELL_PATHS\s*=\s*\[([\s\S]*?)\]/.exec(source);
    assert.ok(match, `нет SHELL_PATHS в ${file}`);
    const entries = [...match[1].matchAll(/"([^"]+)"/g)].map(item => item[1]);
    assert.equal(entries.length, 119, `${file}: ${entries.length} путей вместо 119`);
    assert.equal(entries[entries.length - 1], "./data/library.json", `${file}: последний путь не library.json`);
  }
  const swPaths = [.../SHELL_PATHS\s*=\s*\[([\s\S]*?)\]/.exec(read("public/sw.js"))[1].matchAll(/"([^"]+)"/g)].map(item => item[1]);
  const offlinePaths = [.../SHELL_PATHS\s*=\s*\[([\s\S]*?)\]/.exec(read("public/js/offline.js"))[1].matchAll(/"([^"]+)"/g)].map(item => item[1]);
  assert.deepEqual(swPaths, offlinePaths, "SHELL_PATHS в sw.js и offline.js разошлись");
  if (existsSync(path.join(ROOT, ".gitignore"))) {
    assert.ok(read(".gitignore").includes("public/apps/clayden/"), "в .gitignore пропал clayden");
  }
  assert.ok(!/from\s+"\.\/modules\//.test(hubJs), "hub.js статически импортирует модули");
  for (const file of jsFiles("public/js").map(rel => path.join("public/js", rel)).concat(["public/sw.js"])) {
    const source = read(file);
    for (const token of ["innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "new Function"]) {
      assert.ok(!source.includes(token), `${file} содержит ${token}`);
    }
    assert.ok(!/eval\(/.test(source), `${file} содержит eval`);
    assert.ok(!source.includes("(?<=") && !source.includes("(?<!"), `${file} содержит lookbehind`);
  }
  for (const rel of cssFiles("public/css").map(item => path.join("public/css", item))) {
    const css = read(rel);
    let depth = 0;
    for (const char of stripCssComments(css)) {
      if (char === "{") depth += 1;
      else if (char === "}") depth -= 1;
      assert.ok(depth >= 0, `${rel}: лишняя закрывающая скобка`);
    }
    assert.equal(depth, 0, `${rel}: несбалансированные скобки`);
    assert.ok(!css.includes("system-ui"), `${rel} содержит system-ui`);
  }
  const hubCss = read("public/css/hub.css");
  for (const block of cssBlocks(hubCss)) {
    const touchesButtons = block.selectors.some(sel => /(button|btn|tab\b|-tab|chip|pill)/.test(sel));
    if (!touchesButtons) continue;
    assert.ok(!/background\s*:\s*var\(--accent\)\s*;/.test(block.body), "голый background accent на кнопке");
    assert.ok(!/var\(--accent\)\s*12%/.test(block.body), "запрещённый микс accent 12% в hub.css");
  }
  assert.ok(!/var\(--accent\)\s*12%/.test(hubCss), "в hub.css остался var(--accent) 12%");
});





