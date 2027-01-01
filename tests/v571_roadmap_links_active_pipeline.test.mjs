


import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

/* v5.77: «Deduplicated 13-Week Roadmap with Direct Kajabi Links & 4-Step
   Active-Vocab Pipeline». Тест читает файлы репозитория и поднимает чистые
   модули на временных заглушках, поэтому работает и в частичной сборке.
   Windows-safe: только fileURLToPath / pathToFileURL. */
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
const cssBlockFor = (src, selector) => {
  const found = cssBlocks(src).filter(block => block.selectors.includes(selector));
  return found.length ? found[found.length - 1] : null;
};
/* Правило может жить и в @media: берём любое совпадение с нужным минимумом. */
const cssMinHeightOk = (src, selector, min) => cssBlocks(src)
  .filter(block => block.selectors.includes(selector))
  .some(block => {
    const match = /min-height:\s*(\d+)px/.exec(block.body);
    return Boolean(match) && Number(match[1]) >= min;
  });
const jsFiles = dir => readdirSync(path.join(ROOT, dir), { withFileTypes: true })
  .flatMap(entry => entry.isDirectory()
    ? jsFiles(path.join(dir, entry.name)).map(inner => path.join(entry.name, inner))
    : (entry.name.endsWith(".js") ? [entry.name] : []));
const cssFiles = dir => readdirSync(path.join(ROOT, dir), { withFileTypes: true })
  .flatMap(entry => entry.isDirectory()
    ? cssFiles(path.join(dir, entry.name)).map(inner => path.join(entry.name, inner))
    : (entry.name.endsWith(".css") ? [entry.name] : []));

/* Чистые модули: копия файла + заглушки соседних слоёв во временной папке. */
async function importWithStubs(sourceRel, stubs, targetRel = path.basename(sourceRel)) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "ear571-"));
  try {
    for (const [rel, content] of Object.entries(stubs)) {
      const target = path.join(dir, rel);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, content, "utf8");
    }
    const target = path.join(dir, targetRel);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, read(sourceRel), "utf8");
    return await import(pathToFileURL(target).href);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const STUB_UI_ICONS = "export const createUiIcon = () => null;\nexport const createHubIcon = () => null;\nexport const createUiArrowSvg = () => null;\n";
const STUB_STORAGE = `
export const readGentleEnglish = () => true;
export const normalizeSettings = value => value || {};
export const readKnownWords = () => ({ lemmas: [] });
export const addKnownLemmas = () => 0;
export const removeKnownLemma = () => 0;
export const applyFrequencyCalibration = value => value;
export const readUnknownQueue = () => [];
export const upsertUnknownQueueItems = () => 0;
export const removeUnknownQueueLemmas = () => 0;
export const pickTopUnknownForStudy = () => [];
`;
const loadRoadmap = () => importWithStubs("public/js/modules/roadmap.js", { "ui_icons.js": STUB_UI_ICONS, "storage.js": STUB_STORAGE }, path.join("modules", "roadmap.js"));
const loadSrs = () => importWithStubs("public/js/srs.js", {
  "storage.js": STUB_STORAGE,
  "audio.js": "export const audioMimeFor = () => \"audio/mp4\";\n",
  "ielts.js": "export const wordDiff = () => [];\n",
  "dictionary.js": "export " + /function cleanWikiGloss\([\s\S]*?\r?\n}/.exec(read("public/js/dictionary.js"))[0],
  "packs.js": "export const attachSrsPackExtras = () => {};\nexport const createDualVisualNode = () => null;\nexport const resolveDualCodingVisual = () => null;\nexport const loadFreqConsensus = async () => null;\nexport const loadPackJson = async () => null;\nexport const PACK_FILES = {};\n"
});

const roadmapJs = read("public/js/modules/roadmap.js");
const roadmapCss = read("public/css/modules/roadmap.css");
const hubJs = read("public/js/hub.js");
const hubCss = read("public/css/hub.css");
const srsJs = read("public/js/srs.js");
const srsCss = read("public/css/srs.css");

/* Уроки читаем из литерала: без eval и без исполнения модуля. */
const lessonRe = /Object\.freeze\(\{ id: "([^"]+)", week: (\d+), date: "([^"]+)", skill: "([^"]+)", title: "([^"]+)", minutes: (\d+), url: "([^"]+)" \}\)/g;
const lessons = [...roadmapJs.matchAll(lessonRe)].map(match => ({
  id: match[1], week: Number(match[2]), date: match[3], skill: match[4], title: match[5], minutes: Number(match[6]), url: match[7]
}));

test("v5.77 РОАДМАП: 129 уроков, ноль дублей и точные ссылки Kajabi", () => {
  assert.equal(lessons.length, 129, `уроков ${lessons.length} вместо 129`);
  assert.ok(roadmapJs.includes("export const ROADMAP_LESSONS"), "нет ROADMAP_LESSONS");
  assert.ok(roadmapJs.includes("ROADMAP_LESSON_COUNT = ROADMAP_LESSONS.length"), "нет ROADMAP_LESSON_COUNT");
  const ids = new Set(lessons.map(item => item.id));
  assert.equal(ids.size, 129, "есть повторяющиеся id уроков");
  const keys = new Set(lessons.map(item => `${item.week}|${item.skill}|${item.title.toLowerCase()}`));
  assert.equal(keys.size, 129, "есть повторяющиеся (week, skill, title)");
  /* Тройные копии из прошлой сетки больше не встречаются дважды в одной неделе. */
  for (const [week, skill, title] of [
    [1, "Listening", "Summary Completion"],
    [1, "Listening", "Multiple Choice"],
    [1, "Reading", "Sentence Completion"],
    [1, "Listening", "Table Completion"]
  ]) {
    const count = lessons.filter(item => item.week === week && item.skill === skill && item.title === title).length;
    assert.ok(count <= 1, `${title} недели ${week} продублирован ${count} раз`);
  }
  const weeks = new Set(lessons.map(item => item.week));
  assert.deepEqual([...weeks].sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  for (const lesson of lessons) {
    assert.match(lesson.url, /^https:\/\/pellacademy\.mykajabi\.com\/\S+$/, `битая ссылка: ${lesson.url}`);
    assert.ok(!/\s/.test(lesson.url), `пробел или перенос в ссылке ${lesson.id}`);
    assert.match(lesson.date, /^\d{4}-\d{2}-\d{2}$/, `плохая дата у ${lesson.id}`);
    assert.ok(lesson.title.trim().length > 0, `пустой заголовок у ${lesson.id}`);
  }
});

test("v5.77 РОАДМАП: дедуп и перенос отметок сохраняют выполненные уроки", async () => {
  const mod = await loadRoadmap();
  assert.equal(typeof mod.dedupeRoadmapLessons, "function", "нет dedupeRoadmapLessons");
  assert.equal(typeof mod.migrateRoadmapProgress, "function", "нет migrateRoadmapProgress");
  assert.equal(mod.ROADMAP_LESSON_COUNT, 129);
  const canon = mod.dedupeRoadmapLessons(mod.ROADMAP_LESSONS);
  assert.equal(canon.length, 129, "канон после дедупа не 129");
  const doubled = mod.dedupeRoadmapLessons([...mod.ROADMAP_LESSONS, ...mod.ROADMAP_LESSONS.slice(0, 20)]);
  assert.equal(doubled.length, 129, "дедуп не схлопнул копии");
  const legacy = mod.ROADMAP_LESSONS.find(item => item.skill === "Listening" && item.title === "Summary Completion");
  assert.ok(legacy, "нет урока Summary Completion");
  const state = {
    days: [{
      tasks: [
        { title: legacy.title, section: "L", done: true, completedAt: "2026-12-02T10:00:00.000Z" },
        { title: legacy.title, section: "L", done: true, completedAt: "2026-12-04T10:00:00.000Z" },
        { title: "Совсем не из плана", section: "L", done: true, completedAt: "2026-12-05T10:00:00.000Z" },
        { title: legacy.title, section: "L", done: false, completedAt: "" }
      ]
    }]
  };
  const migrated = mod.migrateRoadmapProgress(state, canon);
  assert.equal(migrated.doneCount, 1, "дубли не схлопнулись в один урок");
  assert.deepEqual(migrated.doneIds, [legacy.id]);
  assert.equal(migrated.doneDates[legacy.id], "2026-12-02T10:00:00.000Z");
  const empty = mod.migrateRoadmapProgress({ days: [] }, canon);
  assert.deepEqual(empty.doneIds, []);
  assert.equal(empty.doneCount, 0);
});

test("v5.77 РОАДМАП: у каждого урока ссылка «Открыть ↗» и быстрые ссылки курса", () => {
  assert.ok(roadmapJs.includes('"data-testid": "roadmap-open-link"'), "нет data-testid roadmap-open-link");
  assert.ok(roadmapJs.includes('"target": "_blank"') || roadmapJs.includes('target: "_blank"'), "ссылка не открывается в новой вкладке");
  assert.ok(roadmapJs.includes('"rel": "noopener noreferrer"') || roadmapJs.includes('rel: "noopener noreferrer"'), "нет rel=noopener noreferrer");
  assert.ok(roadmapJs.includes("Открыть ↗"), "нет подписи «Открыть ↗»");
  assert.ok(roadmapJs.includes("roadmap-quick-links") || roadmapJs.includes("roadmap-quicklinks"), "нет блока быстрых ссылок");
  assert.ok(roadmapJs.includes('"data-testid": "roadmap-quick-link"'), "нет ссылок курса");
  assert.ok(cssBlockFor(roadmapCss, ".roadmap-open-link"), "нет стилей .roadmap-open-link");
  assert.ok(cssMinHeightOk(roadmapCss, ".roadmap-open-link", 44), "ссылка урока ниже 44px");
  assert.ok(cssBlockFor(roadmapCss, ".roadmap-quicklink"), "нет стилей .roadmap-quicklink");
  assert.ok(cssMinHeightOk(roadmapCss, ".roadmap-quicklink", 44), "ссылка курса ниже 44px");
});

test("v5.77 СЕТКА: роадмап остаётся отдельной плиткой «Ежедневное»", () => {
  const tile = /id:\s*"roadmap"[^\n]*group:\s*"daily"/.exec(hubJs);
  assert.ok(tile, "плитка roadmap не в группе daily");
  assert.ok(/roadmap:\s*\(\)\s*=>\s*import\("\.\/modules\/roadmap\.js"\)/.test(hubJs), "плитка roadmap не грузит модуль");
  assert.ok(!/id:\s*"roadmap"[\s\S]{0,200}?dependency/.test(hubJs), "плитка roadmap стала зависимостью");
});

test("v5.77 КОНВЕЙЕР: четыре шага, десять слов и честный счётчик актива", async () => {
  const srs = await loadSrs();
  assert.equal(typeof srs.buildDailyVocabPipeline, "function", "нет buildDailyVocabPipeline");
  assert.equal(srs.DAILY_PIPELINE_LIMIT, 10);
  assert.equal(srs.DAILY_PIPELINE_LS, "hub_daily_vocab_pipeline_v1");
  assert.equal(srs.DAILY_PIPELINE_STEPS.length, 4);
  assert.deepEqual(srs.DAILY_PIPELINE_STEPS.map(step => step.id), ["selected", "spoken", "recalled", "activated"]);
  const now = Date.now();
  const cards = [];
  for (let i = 0; i < 14; i += 1) {
    cards.push({
      key: "k" + i,
      lemma: "word" + i,
      translation: "слово" + i,
      context: "We use word" + i + " in a calm sentence.",
      status: "active",
      tags: i < 6 ? ["Из текста"] : [],
      fsrs_state: i % 2 === 0 ? "new" : "learning",
      due_at: now,
      created_at: now - i * 1000
    });
  }
  const first = srs.buildDailyVocabPipeline({ cards, dailyLog: {}, todayIso: "2026-12-26" });
  assert.equal(first.steps.length, 4, "шагов не четыре");
  assert.ok(first.cohort.length <= 10, "в конвейере больше десяти слов");
  assert.equal(first.cohort.length, 10);
  assert.equal(first.activeWordsCount, 0);
  assert.equal(first.currentStep, 2, "после отбора следующий шаг — второй");
  for (const step of first.steps) {
    assert.equal(typeof step.title, "string");
    assert.equal(typeof step.subtitle, "string");
    assert.equal(typeof step.progressLabel, "string");
    assert.equal(typeof step.done, "boolean");
  }
  const picked = first.cohortLemmas.slice(0, 3);
  const partial = srs.buildDailyVocabPipeline({
    cards, todayIso: "2026-12-26",
    dailyLog: { "2026-12-26": { selected: first.cohortLemmas, spoken: picked } }
  });
  assert.equal(partial.spokenLemmas.length, 3, "шаг 2 не запомнил слова");
  assert.equal(partial.currentStep, 2, "незакрытый шаг 2 не держит фокус");
  const afterSpoken = srs.buildDailyVocabPipeline({
    cards, todayIso: "2026-12-26",
    dailyLog: { "2026-12-26": { selected: first.cohortLemmas, spoken: first.cohortLemmas } }
  });
  assert.equal(afterSpoken.currentStep, 3, "после шага 2 идёт шаг 3");
  const afterActive = srs.buildDailyVocabPipeline({
    cards, todayIso: "2026-12-26",
    dailyLog: { "2026-12-26": { selected: first.cohortLemmas, spoken: picked, recalled: picked, activated: picked.slice(0, 2) } }
  });
  assert.equal(afterActive.activeWordsCount, 2, "счётчик актива не вырос");
  assert.equal(afterActive.steps[3].done, false, "шаг 4 закрылся раньше времени");
  const full = srs.buildDailyVocabPipeline({
    cards, todayIso: "2026-12-26",
    dailyLog: { "2026-12-26": { selected: first.cohortLemmas, spoken: first.cohortLemmas, recalled: first.cohortLemmas, activated: first.cohortLemmas } }
  });
  assert.equal(full.activeWordsCount, 10);
  assert.equal(full.steps[3].done, true, "шаг 4 не закрылся");
  assert.equal(full.currentStep, 4);
  /* Дневник: нормализация ключей и объединение без дублей. */
  const log = srs.recordDailyPipelineTouch({}, "2026-12-26", "spoken", ["Word1", "word1", "word2"]);
  assert.deepEqual(log["2026-12-26"].spoken, ["word1", "word2"]);
  assert.deepEqual(srs.findPipelineWordsInText("We mitigate risks", ["mitigate", "risk", "zebra"]), ["mitigate", "risk"]);
  assert.deepEqual(srs.findPipelineWordsInText("", ["mitigate"]), []);
});

test("v5.77 КОНВЕЙЕР: «План дня» показывает прогресс, четыре шага и свободные ссылки", () => {
  assert.ok(hubJs.includes('"data-testid": "daily-pipeline-progress"'), "нет заголовка прогресса");
  assert.ok(hubJs.includes("/ 10 слов в активе"), "нет счётчика «X / 10 слов в активе»");
  assert.ok(hubJs.includes('"data-testid": "daily-step-" + number'), "шаги не собираются динамически");
  for (const n of [1, 2, 3, 4]) {
    assert.ok(hubJs.includes(`daily-step-${n}`) || hubJs.includes('"daily-step-" + number'), `нет шага ${n}`);
  }
  assert.ok(hubJs.includes("openPipelineStep"), "шаги не открываются");
  assert.ok(hubJs.includes('"data-testid": "english-free-extras"'), "нет полосы свободных ссылок");
  /* v5.79: пилюли, дублировавшие вкладки студии, убраны. */
  for (const label of ["Банк ошибок", "Произношение", "Книги EN"]) {
    assert.ok(hubJs.includes(label), `нет ссылки «${label}»`);
  }
  for (const id of ["english-free-ielts", "english-free-funnel", "english-free-swipe"]) {
    assert.ok(!hubJs.includes(id), `дубль вкладки всё ещё в «Дополнительно»: ${id}`);
  }
  assert.ok(cssBlockFor(hubCss, ".hub-studio-step"), "нет стилей шага конвейера");
  assert.ok(cssMinHeightOk(hubCss, ".hub-studio-step", 44), "карточка шага ниже 44px");
  assert.ok(cssBlockFor(hubCss, ".hub-studio-pill"), "нет стилей свободных ссылок");
  assert.ok(cssMinHeightOk(hubCss, ".hub-studio-pill", 44), "пилюля ниже 44px");
  assert.ok(srsJs.includes('"data-testid", "daily-output-active-badge"') || srsJs.includes('"В активе"'), "нет бейджа «В активе»");
  assert.ok(srsJs.includes("srs-cloze-cue"), "в Cloze не показывается значение");
  assert.ok(srsCss.includes(".srs-pipeline-badge"), "нет стилей бейджа актива");
  assert.ok(!/data-testid="srs-grade"/.test(srsJs), "в конвейере появились оценки");
});

test("v5.77 Cloze: значение видно, целевое слово скрыто, оценок нет", async () => {
  const srs = await loadSrs();
  const card = { key: "c1", lemma: "mitigate", ru: "смягчать", translation: "смягчать", context: "We need to mitigate the risk now.", status: "active", tags: ["Из текста"] };
  const prompt = srs.activePrompt(card);
  assert.equal(prompt.kind, "cloze", "Cloze не собрался");
  assert.ok(prompt.cue.includes("смягчать"), "нет значения над пропуском");
  assert.ok(!prompt.text.toLowerCase().includes("mitigate"), "целевое слово не замаскировано");
  assert.ok(/_+/.test(prompt.text), "нет реального пропуска");
  assert.ok(!/grade|band|score/i.test(String(prompt.cue)), "в подсказке появились оценки");
});

test("v5.77 ГИГИЕНА: версии 5.77, 119 путей оболочки и чистый код", () => {
  assert.ok(read("public/js/profile.js").includes('export const APP_VERSION = "5.89";'));
  assert.ok(read("public/js/offline.js").includes('export const APP_RELEASE = "5.89";'));
  assert.ok(read("public/js/offline.js").includes('export const SHELL_CACHE = "ear-shell-v589-1";'));
  assert.ok(read("public/sw.js").includes('const SHELL_CACHE = "ear-shell-v589-1";'));
  assert.ok(read("public/js/backup_usb.js").includes('export const APP_VERSION = "5.89";'));
  assert.ok(hubJs.includes('text: "MONOLITH v5.89"'), "подпись версии в Хабе не 5.77");
  assert.ok(read("public/js/guide.js").includes("Что нового в v5.79"), "нет записи в справке");
  const spec = read("CURRENT_SPEC.md");
  assert.ok(spec.startsWith("# CURRENT_SPEC — earApp v5.89"), "CURRENT_SPEC.md начинается не с v5.77");
  assert.ok(spec.includes("SHELL_CACHE=ear-shell-v589-1"));
  assert.ok(spec.includes("tests/v571_roadmap_links_active_pipeline.test.mjs"));
  assert.ok(read("README.md").includes("## MONOLITH v5.89"), "в README нет v5.77");
  const pages = read(".github/workflows/pages.yml");
  assert.ok(pages.includes("MONOLITH v5.89"), "CI не знает подпись версии");
  assert.ok(pages.includes("ear-shell-v589-1"), "CI не знает версию оболочки");
  assert.ok(pages.includes('APP_VERSION = "5.89"'), "CI не проверяет APP_VERSION");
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
  /* Zero-XSS: даже в комментариях не должно быть опасных вызовов. */
  const jsList = jsFiles("public/js").map(rel => path.join("public/js", rel)).concat(["public/sw.js"]);
  for (const file of jsList) {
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
  for (const block of cssBlocks(hubCss)) {
    const touchesButtons = block.selectors.some(sel => /(button|btn|tab\b|-tab|chip|pill)/.test(sel));
    if (!touchesButtons) continue;
    assert.ok(!/background\s*:\s*var\(--accent\)\s*;/.test(block.body), "голый background accent на кнопке");
    assert.ok(!/var\(--accent\)\s*12%/.test(block.body), "запрещённый микс accent 12% в hub.css");
  }
  assert.ok(!/var\(--accent\)\s*12%/.test(hubCss), "в hub.css остался var(--accent) 12%");
});





