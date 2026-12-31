

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

/* v5.77: P0 Study Blockers, Full Learning-Data Sync/Backup & Real DOM Smoke Gate.
   Тесты поднимают настоящие модули на минимальных заглушках и проверяют
   поведение, а не только строки. Windows-safe: fileURLToPath/pathToFileURL. */
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = rel => readFileSync(path.join(ROOT, rel), "utf8");
const jsFiles = dir => readdirSync(path.join(ROOT, dir), { withFileTypes: true })
  .flatMap(entry => entry.isDirectory()
    ? jsFiles(path.join(dir, entry.name)).map(inner => path.join(entry.name, inner))
    : (entry.name.endsWith(".js") ? [entry.name] : []));
const cssFiles = dir => readdirSync(path.join(ROOT, dir), { withFileTypes: true })
  .flatMap(entry => entry.isDirectory()
    ? cssFiles(path.join(dir, entry.name)).map(inner => path.join(entry.name, inner))
    : (entry.name.endsWith(".css") ? [entry.name] : []));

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

const SRS_STUBS = {
  "storage.js": `export const normalizeSettings = value => value || {};
export const readKnownWords = () => ({ lemmas: new Set() });
export const addKnownLemmas = () => true;
export const removeKnownLemma = () => true;
export const applyFrequencyCalibration = value => value;
export const readUnknownQueue = () => [];
export const upsertUnknownQueueItems = () => true;
export const removeUnknownQueueLemmas = () => true;
export const pickTopUnknownForStudy = (list, limit) => (Array.isArray(list) ? list.slice(0, limit) : []);`,
  "audio.js": `export const audioMimeFor = () => "audio/mp4";`,
  "ielts.js": `export const wordDiff = () => [];`,
  "dictionary.js": "export " + /function cleanWikiGloss\([\s\S]*?\r?\n}/.exec(read("public/js/dictionary.js"))[0],
  "packs.js": `export const attachSrsPackExtras = () => {};
export const createDualVisualNode = () => null;
export const resolveDualCodingVisual = () => null;
export const loadFreqConsensus = () => null;
export const loadPackJson = () => null;
export const PACK_FILES = { cefr: "cefr.json", enForms: "en_forms.json" };`
};
async function importSrs() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "ear576-srs-"));
  try {
    for (const [rel, content] of Object.entries(SRS_STUBS)) writeFileSync(path.join(dir, rel), content, "utf8");
    const target = path.join(dir, "srs.js");
    writeFileSync(target, read("public/js/srs.js"), "utf8");
    return await import(pathToFileURL(target).href);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const PACK_EXPORTS = [
  "PACK_FILES", "loadPackJson", "loadPackAudioUrl", "normalizePart2Bank", "part2Categories",
  "pickPart2Topics", "randomPart2Topic", "filterMarkers", "markerFunctions", "formulasFor",
  "FORMULA_SECTIONS", "collocationsFor", "tatoebaFor", "checkSpellingAnswer", "listeningClips",
  "listeningAudioPath", "checkSelfCorrectionAnswer", "registerUpgradePool", "upgradePosLabel",
  "buildUpgradeRound", "checkUpgradeAnswer"
];
const PACK_STUB = PACK_EXPORTS.map(name => `export const ${name} = ${name === "PACK_FILES" ? "{}" : "() => null"};`).join("\n");
async function importIelts() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "ear576-ielts-"));
  try {
    writeFileSync(path.join(dir, "packs.js"), PACK_STUB, "utf8");
    const target = path.join(dir, "ielts.js");
    writeFileSync(target, read("public/js/ielts.js"), "utf8");
    return await import(pathToFileURL(target).href);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const ROADMAP_STUBS = {
  "ui_icons.js": "export const createUiIcon = () => null;\nexport const createUiArrowSvg = () => null;",
  "storage.js": "export const readGentleEnglish = () => null;"
};
async function importRoadmap() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "ear576-roadmap-"));
  try {
    for (const [name, content] of Object.entries(ROADMAP_STUBS)) writeFileSync(path.join(dir, name), content, "utf8");
    mkdirSync(path.join(dir, "modules"), { recursive: true });
    const target = path.join(dir, "modules", "roadmap.js");
    writeFileSync(target, read("public/js/modules/roadmap.js"), "utf8");
    return await import(pathToFileURL(target).href);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

async function importMerge() {
  return await import(pathToFileURL(path.join(ROOT, "public/js/sync_merge.js")).href);
}

test("v5.77 SRS P0-1: раскрытие без подсказки не наказывает, Good в тот же день не режет стабильность", async () => {
  const srs = await importSrs();
  assert.equal(srs.shouldForceAgainOnReveal({ revealed: true, typed: "answer", typedRu: "ответ", stage: "recall" }), false);
  assert.equal(srs.shouldForceAgainOnReveal({ revealed: true, stage: "recall", peekedBeforeAttempt: true }), true);
  assert.equal(srs.shouldForceAgainOnReveal({ revealed: true, stage: "recall", usedHint: true }), true);
  assert.equal(srs.shouldForceAgainOnReveal({ revealed: false, stage: "recall" }), false);
  assert.equal(srs.shouldForceAgainOnReveal({ revealed: true, typed: "", typedRu: "", stage: "active" }), false);
  assert.equal(srs.shouldForceAgainOnReveal({ revealed: true, typed: "", typedRu: "", stage: "l1_to_l2" }), false);
  assert.equal(srs.shouldForceAgainOnReveal({ revealed: true, typed: "", typedRu: "", stage: "passive" }), false);
  assert.ok(srs.fsrs6SameDayStability({ stability: 10, rating: 1 }) < 10, "Again в тот же день может снижать стабильность");
  assert.ok(srs.fsrs6SameDayStability({ stability: 10, rating: 3 }) >= 10, "Good в тот же день не режет стабильность");
  assert.ok(srs.fsrs6SameDayStability({ stability: 10, rating: 2 }) >= 10, "Hard в тот же день не режет стабильность");
  const src = read("public/js/srs.js");
  assert.ok(src.includes("shouldForceAgainOnReveal({usedHint:hintUsed,revealed,typed,typedRu,stage})"));
  assert.ok(src.includes("await service.ready"), "монтирование должно ждать service.ready");
  assert.ok(src.includes("await service.refresh()"), "монтирование должно обновлять через service.refresh");
});

test("v5.77 P0-2: конвейер слов использует input с 44px и 16px на сенсорных экранах", () => {
  const src = read("public/js/srs.js");
  assert.equal(src.includes('input("", "text")'), false);
  assert.ok(src.includes('input("")'));
  const css = read("public/css/srs.css");
  assert.match(css, /\.srs-pipeline-body input\s*\{[^}]*min-height:\s*44px/s);
  assert.match(css, /\.srs-pipeline-body input\s*\{[^}]*width:\s*100%/s);
  assert.match(css, /@media \(pointer: coarse\)[\s\S]*?\.srs-pipeline-body input[^}]*font-size:\s*16px/);
});

test("v5.77 P0-4: h() вставляет настоящие DOM-узлы и массивы, не превращая их в строку", async () => {
  const created = [];
  const makeNode = (nodeType, text = "") => ({
    nodeType, textContent: text, children: [], className: "",
    appendChild(child) { this.children.push(child); return child; }
  });
  const previous = globalThis.document;
  globalThis.document = {
    createElement: tag => { const node = makeNode(1); node.tagName = String(tag).toUpperCase(); created.push(node); return node; },
    createTextNode: text => makeNode(3, String(text)),
    addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; }
  };
  try {
    const mod = await importIelts();
    const badge = makeNode(1);
    const node = mod.h("button", "primary", "Pass 1", badge, [null, false, " · 40:00"]);
    assert.equal(node.tagName, "BUTTON");
    assert.equal(node.className, "primary");
    const kinds = node.children.map(child => child.nodeType);
    assert.deepEqual(kinds, [3, 1, 3]);
    assert.equal(node.children[0].textContent, "Pass 1");
    assert.equal(node.children[1], badge, "готовый узел должен сохранить идентичность");
    assert.ok(node.children.every(child => typeof child !== "string"));
    assert.equal(node.textContent || "", "", "ни один узел не должен становиться строкой");
    assert.equal(mod.appendChildSafe(node, "x"), node);
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});

test("v5.77 P0-5: фокус Roadmap не стирает отметки вне фокуса", async () => {
  const roadmap = await importRoadmap();
  const full = roadmap.buildIeltsRoadmap(null);
  assert.ok(full.days.length > 10);
  const allTasks = full.days.flatMap(day => day.tasks);
  const focusIds = new Set(roadmap.FOCUS_8020_LESSON_IDS);
  const outside = allTasks.find(task => !focusIds.has(String(task.id)) && task.section !== "X");
  const inside = allTasks.find(task => focusIds.has(String(task.id)));
  assert.ok(outside && inside, "нужны задания внутри и вне фокуса");
  inside.done = true;
  inside.completedAt = "2026-12-01";
  outside.done = true;
  outside.completedAt = "2026-12-02";
  const focused = roadmap.focusRoadmapView(full, "focus8020");
  const focusedIds = new Set(focused.days.flatMap(day => day.tasks.map(task => task.id)));
  assert.ok(focusedIds.has(inside.id));
  assert.equal(focusedIds.has(outside.id), false);
  const fullInside = full.days.flatMap(day => day.tasks).find(task => task.id === inside.id);
  const fullOutside = full.days.flatMap(day => day.tasks).find(task => task.id === outside.id);
  assert.equal(fullInside.done, true);
  assert.equal(fullOutside.done, true, "полная карта обязана сохранить отметку вне фокуса");
  assert.equal(roadmap.focusRoadmapView(full, "full"), full);
});

test("v5.77 P0-6: девять ключей прогресса сливаются по смыслу, а не перезаписываются", async () => {
  const merge = await importMerge();
  assert.deepEqual([...merge.LEARNING_REGISTRY_KEYS], [
    "hub_daily_vocab_pipeline_v1", "hub_srs_revlog_v1", "hub_srs_auto_difficulty_v1",
    "hub_writing_loop_v1", "hub_error_ledger_v1", "hub_speaking_432_v1",
    "ear_ielts_drafts_v1", "hub_roadmap_track_v1", "hub_roadmap_planner_v1"
  ]);
  const local = {
    hub_daily_vocab_pipeline_v1: { "2026-12-27": { selected: ["alpha"], spoken: [], recalled: [], activated: [] } },
    hub_srs_revlog_v1: [{ ts: 20, cardKey: "b", rating: 3 }],
    hub_writing_loop_v1: [{ id: "w1", done: false, updatedAt: 10 }],
    hub_error_ledger_v1: [{ id: "e1", buggy: "He go home.", fixed: "", masteredCount: 1 }],
    hub_speaking_432_v1: [{ id: "s1", savedAt: 10 }],
    ear_ielts_drafts_v1: [{ id: "d1", created_at: 10, mode: "speaking", user_text: "old" }],
    hub_roadmap_planner_v1: { l1: { updatedAt: 10, done: false } },
    hub_srs_auto_difficulty_v1: "0"
  };
  const remote = {
    hub_daily_vocab_pipeline_v1: { "2026-12-27": { selected: ["beta"], spoken: ["beta"], recalled: [], activated: [] } },
    hub_srs_revlog_v1: [{ ts: 10, cardKey: "a", rating: 4 }, { ts: 20, cardKey: "b", rating: 3 }],
    hub_writing_loop_v1: [{ id: "w1", done: true, updatedAt: 20 }],
    hub_error_ledger_v1: [{ id: "e2", buggy: "He go home.", fixed: "He goes home.", masteredCount: 3 }],
    hub_speaking_432_v1: [{ id: "s1", savedAt: 10 }, { id: "s2", savedAt: 30 }],
    ear_ielts_drafts_v1: [{ id: "d1", created_at: 20, mode: "speaking", user_text: "new" }],
    hub_roadmap_planner_v1: { l1: { updatedAt: 20, done: true }, l2: { updatedAt: 5, done: false } },
    hub_srs_auto_difficulty_v1: "1"
  };
  const merged = merge.mergeLearningRegistry(local, remote, { prefer: "remote" });
  assert.deepEqual(merged.hub_daily_vocab_pipeline_v1["2026-12-27"].selected.sort(), ["alpha", "beta"]);
  assert.deepEqual(merged.hub_daily_vocab_pipeline_v1["2026-12-27"].spoken, ["beta"]);
  assert.deepEqual(merged.hub_srs_revlog_v1.map(item => item.ts), [10, 20]);
  assert.equal(merged.hub_writing_loop_v1[0].done, true);
  assert.equal(merged.hub_writing_loop_v1[0].updatedAt, 20);
  assert.equal(merged.hub_error_ledger_v1.length, 1, "нормализованная ошибка должна схлопнуться");
  assert.equal(merged.hub_error_ledger_v1[0].fixed, "He goes home.");
  assert.equal(merged.hub_error_ledger_v1[0].masteredCount, 3);
  assert.deepEqual(merged.hub_speaking_432_v1.map(item => item.id), ["s1", "s2"]);
  assert.equal(merged.ear_ielts_drafts_v1[0].user_text, "new");
  assert.equal(merged.hub_roadmap_planner_v1.l1.done, true);
  assert.equal(merged.hub_roadmap_planner_v1.l2.done, false);
  assert.equal(merged.hub_srs_auto_difficulty_v1, "1");
});

test("v5.77 P0-6: USB/облако/выход используют один реестр и не теряют локальные записи", async () => {
  const merge = await importMerge();
  await withStorage(() => {
    const entries = {
      hub_daily_vocab_pipeline_v1: { "2026-12-27": { selected: ["alpha"], spoken: [], recalled: [], activated: [] } },
      hub_srs_revlog_v1: [{ ts: 1, cardKey: "a", rating: 3 }]
    };
    assert.equal(merge.writeLearningRegistry(entries), true);
    const collected = merge.collectLearningProgress();
    assert.ok(collected && collected.entries.hub_daily_vocab_pipeline_v1);
    assert.ok(merge.LEARNING_REGISTRY_KEYS.every(key => merge.SAFE_LOCAL_KEYS.includes(key)));
    const merged = merge.mergeLearningProgress(collected, {
      entries: {
        hub_daily_vocab_pipeline_v1: { "2026-12-27": { selected: ["beta"], spoken: [], recalled: [], activated: [] } },
        hub_srs_revlog_v1: [{ ts: 2, cardKey: "b", rating: 4 }]
      },
      updatedAt: 5
    }, 7);
    assert.ok(merged.entries.hub_daily_vocab_pipeline_v1["2026-12-27"].selected.includes("beta"));
    assert.equal(merge.applyLearningProgress(merged), true);
    assert.equal(merge.readLearningRegistry().hub_srs_revlog_v1.length, 2);
  });
  const cloud = read("public/js/cloud_sync.js");
  const backup = read("public/js/backup_usb.js");
  assert.ok(cloud.includes('"learning_progress"'));
  assert.ok(cloud.includes("learning_progress: [\"entries\", \"hvptStats\", \"reading\", \"updatedAt\", \"deviceId\"]"));
  assert.ok(backup.includes('"learning_progress"'));
  /* v5.79 (P0-4): дневная норма и время чтения читаются общим помощником из sync_merge. */
  assert.ok(backup.includes("readLearningExtras") && backup.includes("writeLearningExtras"));
  const mergeSource = read("public/js/sync_merge.js");
  assert.ok(mergeSource.includes('"ear_goal_done_v1"') && mergeSource.includes('"ear_last_seen_v1"'));
  assert.ok(read("public/js/sync_merge.js").includes('learning_progress: "Учебный прогресс"'));
});

test("v5.77 P1-3/P1-4: карточка SRS сливается по расписанию и содержимому, 1500 карточек шардируются без потерь", async () => {
  const merge = await importMerge();
  const local = { key: "focus", lemma: "focus", stability: 5, difficulty: 6, last_review_at: 100, updated_at: 100, mnemonic: "old", activeUseDates: ["2026-12-01"] };
  const remote = { key: "focus", lemma: "focus", stability: 9, difficulty: 5, last_review_at: 200, updated_at: 50, mnemonic: "new", activeUseDates: ["2026-12-02"] };
  const card = merge.mergeSrsCard(local, remote);
  assert.equal(card.stability, 9);
  assert.equal(card.difficulty, 5);
  assert.equal(card.mnemonic, "old", "более свежее содержимое локально должно победить");
  assert.deepEqual([...card.activeUseDates].sort(), ["2026-12-01", "2026-12-02"]);
  const cards = Array.from({ length: 1500 }, (_, index) => ({
    key: "card-" + index, lemma: "lemma-" + index, word: "word-" + index,
    stability: index + 1, difficulty: 5, last_review_at: index, updated_at: index,
    example: "Example sentence number " + index + " with enough text to make a realistic card payload."
  }));
  const shards = merge.shardSrsCards(cards, { maxChunkBytes: 60000, updatedAt: 1000 });
  assert.ok(shards.length >= 2, "1500 карточек не помещаются в один безопасный документ");
  assert.equal(shards.reduce((sum, shard) => sum + shard.cards.length, 0), 1500);
  for (const shard of shards) {
    assert.match(shard.id, /^srs_summary_\d+$/);
    assert.equal(shard.section, "srs_summary");
    assert.ok(merge.byteLengthUtf8(shard) <= merge.SYNC_MAX_BYTES);
  }
  const restored = merge.mergeShardedSrsDocs(shards);
  assert.equal(restored.length, 1500);
  assert.equal(restored.find(item => item.key === "card-777").example.includes("777"), true);
  const legacy = merge.mergeShardedSrsDocs({ srs_summary: { cards: cards.slice(0, 2) } });
  assert.equal(legacy.length, 2);
});

test("v5.77 P1-2: ZIP-восстановление Roadmap и произношения сливает свежие записи", () => {
  const hub = read("public/js/hub.js");
  const pron = read("public/js/modules/pronunciation.js");
  assert.ok(hub.includes('mergeSyncPayload("roadmap", localRoadmap, data)'));
  assert.ok(pron.includes("merge") || pron.includes("byAt"));
  assert.match(pron, /new Map\(\)[\s\S]*?sessions[\s\S]*?sort\(\(a, b\) => Number\(b\.at\) - Number\(a\.at\)\)\.slice\(0, 50\)/);
});

test("v5.77 P0-7: нижний ряд действий Ридера стоит в потоке между текстом и плеером", () => {
  const html = read("public/index.html");
  const scroll = html.indexOf('id="reader-scroll"');
  const strip = html.indexOf('id="reader-action-strip"');
  const tinder = html.indexOf('id="reader-chapter-tinder"');
  const ret = html.indexOf('id="return-current"');
  assert.ok(scroll >= 0 && strip > scroll && tinder > strip && ret > strip);
  const css = read("public/css/reader.css");
  assert.match(css, /#view-reader\s*\{[^}]*display:\s*flex/s);
  assert.match(css, /#view-reader\s*\{[^}]*flex-direction:\s*column/s);
  assert.match(css, /\.reader-action-strip\s*\{[^}]*flex:\s*0 0 auto/s);
  assert.match(css, /\.reader-action-strip[^}]*\{[^}]*z-index:\s*34/s);
  const app = read("public/js/app.js");
  assert.ok(app.includes('const actionStrip = $("reader-action-strip")'));
  assert.equal(app.includes("readerScroll.parentNode.insertBefore(chapterTinderBtn"), false);
});

test("v5.77 P2-25: visual audit проверяет плитки, реальные экраны и отсутствие строковых узлов", () => {
  const audit = read("scripts/visual_audit.mjs");
  assert.ok(audit.includes("tiles.length < 12") || audit.includes("tiles.length >= 12"));
  assert.ok(audit.includes("writing-pass1-btn"));
  assert.ok(audit.includes("listening-predict-clock"));
  assert.ok(audit.includes("error-ledger") || audit.includes("open-error-ledger"));
  assert.ok(audit.includes("english-studio"));
  assert.ok(audit.includes("OBJECT_HTML_MARKER"));
  assert.ok(audit.includes("consoleErrors.length"));
});

test("v5.77 CI: 119 путей оболочки, Zero-XSS, 0 lookbehind, CSS и версии 5.77", () => {
  const sw = read("public/sw.js");
  const offline = read("public/js/offline.js");
  const cacheList = src => (src.match(/SHELL_PATHS\s*=\s*\[([\s\S]*?)\]/) || [])[1] || "";
  const paths = cacheList(sw).match(/["'][^"']+["']/g) || [];
  const offPaths = (cacheList(offline).match(/["'][^"']+["']/g) || []);
  assert.equal(paths.length, 119);
  assert.deepEqual(offPaths, paths);
  assert.equal(String(paths[paths.length - 1]).replace(/^["']|["']$/g, ""), "./data/library.json");
  assert.equal(read("public/js/offline.js").includes('SHELL_CACHE = "ear-shell-v588-1"'), true);
  assert.equal(sw.includes('SHELL_CACHE = "ear-shell-v588-1"'), true);
  assert.equal(read("public/js/profile.js").includes('APP_VERSION = "5.88"'), true);
  assert.equal(read("public/js/backup_usb.js").includes('APP_VERSION = "5.88"'), true);
  assert.ok(read("public/js/hub.js").includes('text: "MONOLITH v5.88"'));
  assert.ok(read("CURRENT_SPEC.md").startsWith("# CURRENT_SPEC — earApp v5.88"));
  assert.ok(read("README.md").includes("## MONOLITH v5.88"));
  assert.ok(read("public/js/guide.js").includes("Что нового в v5.79"));
  const pages = read(".github/workflows/pages.yml");
  for (const needle of ["MONOLITH v5.88", "ear-shell-v588-1", 'APP_VERSION = "5.88"', "sleep 20"]) assert.ok(pages.includes(needle), needle);
  for (const file of jsFiles("public/js")) {
    const src = read(path.join("public/js", file));
    for (const banned of ["inner" + "HTML", "outer" + "HTML", "insertAdjacent" + "HTML", "eval(", "new " + "Function", "document." + "write"]) {
      assert.equal(src.includes(banned), false, `${file} содержит запрещённый API ${banned}`);
    }
    assert.equal(src.includes("(?<="), false, `${file} содержит lookbehind`);
    assert.equal(src.includes("(?<!"), false, `${file} содержит lookbehind`);
  }
  for (const file of cssFiles("public/css")) {
    const src = read(path.join("public/css", file));
    let depth = 0;
    for (const char of src.replace(/\/\*[\s\S]*?\*\//g, "")) {
      if (char === "{") depth += 1;
      if (char === "}") depth -= 1;
      assert.ok(depth >= 0, `${file}: лишняя закрывающая скобка`);
    }
    assert.equal(depth, 0, `${file}: несбалансированные скобки`);
    assert.equal(src.includes("system-ui"), false, `${file}: raw system-ui`);
  }
});



