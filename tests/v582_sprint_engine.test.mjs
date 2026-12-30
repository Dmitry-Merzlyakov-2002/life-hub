/* v5.85: юнит-тесты спринта. Проверяют чистые ядра: два словаря, формулу
   приоритета, ротацию, лемматизатор, cloze, надгробия и мост Clayden. */
import test from "node:test";
import assert from "node:assert/strict";

import fs from "node:fs";
import { fileURLToPath } from "node:url";

/* Windows-safe: пути только через fileURLToPath(new URL(..., import.meta.url)). */
const repoPath = rel => fileURLToPath(new URL("../" + rel, import.meta.url));

/* v5.85: правила текста, два словаря и ИИ-обогащение влиты в srs.js, чтобы
   SHELL_PATHS остался ровно 119 путей. Тесты исполняют тот же исходник, что и
   приложение: импорты отрезаем, потому что в сниппете нет части пакетов. */
const coreSource = fs.readFileSync(repoPath("public/js/srs.js"), "utf8")
  .replace(/^import[^\n]*\n/gm, "");
const core = await import("data:text/javascript;base64," + Buffer.from(coreSource).toString("base64"));
const {
  createVocabStore, addUnknownWord, fillActive, activeList, markWordKnown, deleteWord,
  rankUnknown, rankRare, priorityOf, utilityScore, isRareRecord, vocabCounters,
  repairLemmaFromContext, DEFAULT_ACTIVE_CAP,
  lemmaCandidatesFor, chooseLemmaByZipf, maskClozeText, acceptedClozeAnswer,
  isPosTagText, isUsableContext, filterCollocationStopwords, splitSentencesSafe,
  contextSnippet, clozeForms,
  parseEnrichmentResponse, applyEnrichment, selectAlignedGloss, chunkForEnrichment, ENRICH_BATCH_MAX
} = core;

import {
  makeTombstone, mergeWithTombstones, reconcileDayScreenTasks, dedupeHabits,
  dedupeHabitsWithLosers, filterTombstoned, tombstoneIndex, mergeSyncPayload,
  mergeTwoDbVocab
} from "../public/js/sync_merge.js";

import {
  lemmaCandidatesFor as dictLemmaCandidatesFor,
  lemmaCandidates as dictLemmaCandidates
} from "../public/js/dictionary.js";

const rec = (word, zipf, extra = {}) => ({ word, zipf, encounterCount: 1, ...extra });
const byWord = list => list.map(item => item.word);

test("v5.82 два словаря: known и unknown не смешиваются", () => {
  let store = createVocabStore();
  store = addUnknownWord(store, { word: "forge", zipf: 3.1, now: 1000 }).store;
  store = addUnknownWord(store, { word: "stage", zipf: 4.8, now: 1001 }).store;
  assert.deepEqual(byWord(rankUnknown(store)).sort(), ["forge", "stage"]);
  const known = markWordKnown(store, "forge", { now: 1002, cap: 10, dailyNewCap: 10 });
  store = known.store;
  assert.ok(store.known.forge);
  assert.equal(store.unknown.forge, undefined);
  assert.equal(store.active.forge, undefined);
  /* «знаю» освобождает место: следующее слово поднимается в активный пул */
  assert.deepEqual(byWord(rankUnknown(store)), []);
  assert.deepEqual(byWord(activeList(store)), ["stage"]);
});

test("v5.82 приоритет: частота важнее даты добавления", () => {
  let store = createVocabStore();
  /* старое, но частое слово должно обгонять свежее редкое */
  store = addUnknownWord(store, { word: "common", zipf: 5.5, now: 1 }).store;
  store = addUnknownWord(store, { word: "obscure", zipf: 1.9, now: 9_999_999 }).store;
  assert.deepEqual(byWord(rankUnknown(store, { includeRare: true })), ["common", "obscure"]);
});

test("v5.82 приоритет: точная формула и потолок бонуса встреч", () => {
  assert.equal(priorityOf(rec("a", 3, { encounterCount: 1 })), 3);
  assert.equal(priorityOf(rec("a", 3, { encounterCount: 2 })), 3.25);
  assert.equal(priorityOf(rec("a", 3, { inNGSLorAWL: true })), 3.4);
  /* бонус встреч не превышает 0.75 даже при 20 встречах */
  assert.equal(utilityScore({ zipf: 2, encounterCount: 20 }), 2.75);
  assert.equal(utilityScore({ zipf: 2, encounterCount: 4, inNGSLorAWL: true }), 3.15);
});

test("v5.82 редкие слова скрыты по умолчанию (Zipf < 2.5)", () => {
  let store = createVocabStore();
  store = addUnknownWord(store, { word: "rare", zipf: 2.1 }).store;
  store = addUnknownWord(store, { word: "plain", zipf: 2.5 }).store;
  assert.equal(isRareRecord(rec("rare", 2.1)), true);
  assert.equal(isRareRecord(rec("plain", 2.5)), false);
  assert.deepEqual(byWord(rankUnknown(store)), ["plain"]);
  assert.deepEqual(byWord(rankRare(store)), ["rare"]);
});

test("v5.82 активный пул ограничен и ротируется при «знаю»", () => {
  let store = createVocabStore();
  for (let i = 0; i < 8; i += 1) {
    store = addUnknownWord(store, { word: "word" + i, zipf: 6 - i * 0.1, now: 1000 + i }).store;
  }
  const filled = fillActive(store, { cap: 3, dailyNewCap: 5, now: 2000 });
  store = filled.store;
  assert.equal(activeList(store).length, 3);
  assert.deepEqual(filled.promoted, ["word0", "word1", "word2"]);
  const rotated = markWordKnown(store, "word0", { cap: 3, dailyNewCap: 5, now: 3000 });
  assert.equal(activeList(rotated.store).length, 3);
  assert.deepEqual(rotated.promoted, ["word3"]);
  assert.ok(rotated.store.known.word0);
});

test("v5.82 удаление освобождает место и не возвращает слово", () => {
  let store = createVocabStore();
  store = addUnknownWord(store, { word: "alpha", zipf: 5 }).store;
  store = addUnknownWord(store, { word: "beta", zipf: 4 }).store;
  store = fillActive(store, { cap: 2, dailyNewCap: 9, now: 10 }).store;
  const out = deleteWord(store, "alpha", { cap: 2, dailyNewCap: 9, now: 20 });
  assert.equal(out.store.active.alpha, undefined);
  assert.equal(out.store.unknown.alpha, undefined);
  assert.ok(out.store.deleted.alpha);
  /* новое осознанное добавление снимает надгробие и снова ставит слово в учёбу */
  const again = addUnknownWord(out.store, { word: "alpha", zipf: 5, now: 30 });
  assert.equal(again.created, true);
  assert.ok(again.store.unknown.alpha || again.store.active.alpha);
});

test("v5.82 счётчики и вкладки очереди согласованы", () => {
  let store = createVocabStore();
  store = addUnknownWord(store, { word: "one", zipf: 5 }).store;
  store = addUnknownWord(store, { word: "two", zipf: 2 }).store;
  store = fillActive(store, { cap: 5, dailyNewCap: 5, now: 5 }).store;
  const counters = vocabCounters(store);
  assert.equal(counters.active, 1);
  assert.equal(counters.queue, 0);
  assert.equal(counters.rare, 1);
  assert.equal(counters.total, counters.known + counters.active + counters.unknown);
});

test("v5.82 лемматизатор: stages → stage, а не stag", () => {
  const candidates = lemmaCandidatesFor("stages");
  assert.equal(candidates[0], "stage");
  assert.ok(candidates.includes("stag"));
  assert.equal(chooseLemmaByZipf(candidates, c => ({ stage: 4.8, stag: 2.4 })[c]), "stage");
  assert.equal(repairLemmaFromContext("stag", "He stages the reaction in three steps."), "stage");
});

test("v5.82 лемматизатор: changes, forged, deprived", () => {
  assert.ok(lemmaCandidatesFor("changes").includes("change"));
  assert.equal(lemmaCandidatesFor("changes")[0], "change");
  assert.ok(lemmaCandidatesFor("forged").includes("forge"));
  assert.ok(lemmaCandidatesFor("deprived").includes("deprive"));
  assert.equal(chooseLemmaByZipf(lemmaCandidatesFor("forged"), c => (c === "forge" ? 3.4 : 0.1)), "forge");
});

test("v5.82 cloze прячет целевую форму и принимает косвенную", () => {
  const card = { word: "dab", lemma: "dab", pos: "verb" };
  assert.ok(clozeForms(card).includes("dabbing"));
  const masked = maskClozeText("She was dabbing the surface gently.", card);
  assert.ok(!/dabbing/i.test(masked.text));
  assert.ok(masked.text.includes("____"));
  assert.equal(masked.masked, 1);
  assert.equal(acceptedClozeAnswer(card, "Dabbing"), true);
  assert.equal(acceptedClozeAnswer(card, " dabbed "), true);
  assert.equal(acceptedClozeAnswer(card, "dabs"), true);
  assert.equal(acceptedClozeAnswer(card, "forging"), false);
});

test("v5.82 cloze скрывает и лемму, и inflected-формы", () => {
  const card = { word: "grand", lemma: "grand" };
  const masked = maskClozeText("The grand cathedral stood there.", card);
  assert.ok(!/grand/i.test(masked.text));
});

test("v5.82 POS-мусор и короткие контексты отфильтрованы", () => {
  assert.equal(isPosTagText("do verb"), true);
  assert.equal(isPosTagText("To forge a bond"), false);
  assert.equal(isUsableContext("too short here"), false);
  assert.equal(isUsableContext("This context has enough words"), true);
});

test("v5.82 коллокации без служебных слов по краям", () => {
  const filtered = filterCollocationStopwords(["the forge", "forge a bond", "of the", "a"]);
  assert.ok(!filtered.includes("the forge"));
  assert.ok(!filtered.includes("of the"));
  assert.ok(filtered.includes("forge a bond"));
});

test("v5.82 парсер текста: перенос строки — граница предложения", () => {
  const parts = splitSentencesSafe("First sentence here.\nSecond heading line\nThird one follows.");
  assert.ok(parts.length >= 3);
  assert.equal(contextSnippet("A long sentence about forging metal in the workshop.", "forge").includes("forging"), true);
});

test("v5.82 AI-обогащение: строгий JSON, партия 5–10, POS-согласование", () => {
  assert.ok(ENRICH_BATCH_MAX >= 5 && ENRICH_BATCH_MAX <= 10);
  const chunks = chunkForEnrichment(Array.from({ length: 12 }, (_, i) => ({ word: "w" + i })));
  assert.ok(chunks.every(chunk => chunk.length <= ENRICH_BATCH_MAX));
  const parsed = parseEnrichmentResponse(JSON.stringify([
    { word: "forge", pos: "verb", ru: "ковать", enDef: "shape metal", example: "They forge steel.", collocations: ["forge a bond"] }
  ]), ["forge"]);
  assert.equal(parsed[0].ru, "ковать");
  assert.equal(selectAlignedGloss([{ pos: "noun", ru: "кузница" }, { pos: "verb", ru: "ковать" }], { pos: "verb" }), "ковать");
  const enriched = applyEnrichment({ word: "forge", pos: "verb" }, parsed[0], { now: 5 });
  assert.equal(enriched.ru, "ковать");
  assert.equal(enriched.needsAiEnrich, false);
});

test("v5.82 надгробия: удалённая задача не воскресает из облака", () => {
  const tomb = makeTombstone("t1", 1000);
  assert.deepEqual(tomb, { id: "t1", deletedAt: 1000 });
  assert.equal(tombstoneIndex(["t2"]).get("t2"), Number.MAX_SAFE_INTEGER);
  const merged = mergeWithTombstones({
    localItems: [{ id: "t1", title: "Покупки", updatedAt: 500 }],
    remoteItems: [{ id: "t1", title: "Покупки", updatedAt: 800 }],
    localTombstones: [tomb],
    remoteTombstones: [tomb],
    now: 10_000
  });
  assert.deepEqual(merged.items, []);
  assert.deepEqual(merged.tombstones, [{ id: "t1", deletedAt: 1000 }]);
});

test("v5.82 надгробия: живая правка после удаления восстанавливает запись", () => {
  const items = filterTombstoned(
    [{ id: "t1", updatedAt: 2000 }, { id: "t2", updatedAt: 500 }],
    [makeTombstone("t1", 1000), makeTombstone("t2", 1000)]
  );
  assert.deepEqual(items.map(item => item.id), ["t1"]);
});

test("v5.82 экран дня: призрак «Покупки» не показывается", () => {
  const out = reconcileDayScreenTasks({
    plannerTasks: [{ id: "a1", title: "Созвон", time: "09:00" }],
    projections: [
      { id: "a1", title: "Созвон", time: "09:00" },
      { id: "ghost", title: "Покупки", time: "18:30" }
    ],
    tombstones: [makeTombstone("ghost", 100)]
  });
  assert.deepEqual(out.map(item => item.id), ["a1"]);
});

test("v5.82 привычки: дубль «Пропылесосить» схлопывается", () => {
  const habits = [
    { id: "h1", title: "Пропылесосить", updatedAt: 10 },
    { id: "h2", title: "Пропылесосить", updatedAt: 20 },
    { id: "h3", title: "Полить цветы", updatedAt: 5 }
  ];
  const out = dedupeHabits(habits);
  assert.deepEqual(out.map(item => item.id).sort(), ["h2", "h3"]);
});

/* ============ v5.85: призраки не воскресают ============ */

test("v5.84 привычки: дубль схлопывается по name (реальная схема habits.js)", () => {
  const habits = [
    { id: "h-old", name: "Пропылесосить", updatedAt: 5000, scheduleDays: [1] },
    { id: "h-real", name: "  пропылесосить  ", updatedAt: 1000 }
  ];
  /* Реальные отметки сильнее свежести: настоящая привычка побеждает. */
  const withLogs = dedupeHabitsWithLosers(habits, { logCounts: new Map([["h-real", 4]]) });
  assert.deepEqual(withLogs.kept.map(habit => habit.id), ["h-real"]);
  assert.deepEqual(withLogs.removedIds, ["h-old"]);
  assert.deepEqual(dedupeHabits(habits, { logCounts: new Map([["h-real", 4]]) }), withLogs.kept);
  /* Без отметок побеждает более свежая запись. */
  assert.deepEqual(dedupeHabits(habits).map(habit => habit.id), ["h-old"]);
});

test("v5.84 привычки: дубль по title, архив и удалённые не схлопываются", () => {
  const byTitle = dedupeHabitsWithLosers([
    { id: "t1", title: "Пропылесосить", updatedAt: 10 },
    { id: "t2", title: "ПРОПЫЛЕСОСИТЬ", updatedAt: 20 }
  ]);
  assert.deepEqual(byTitle.kept.map(habit => habit.id), ["t2"]);
  assert.deepEqual(byTitle.removedIds, ["t1"]);
  const withDead = dedupeHabits([
    { id: "d1", name: "Пропылесосить", deleted: true, updatedAt: 99 },
    { id: "d2", name: "Пропылесосить", updatedAt: 1 }
  ]);
  assert.deepEqual(withDead.map(habit => habit.id), ["d1", "d2"]);
});

test("v5.84 облако: удалённая «Покупки» не воскресает при слиянии", () => {
  const merged = mergeSyncPayload("planner", {
    tasks: [], tombstones: [makeTombstone("p1", 5000)], updatedAt: 5000
  }, {
    tasks: [
      { id: "p1", title: "Покупки", time: "18:30", updatedAt: 100 },
      { id: "p2", title: "Созвон", time: "09:00", updatedAt: 200 }
    ],
    tombstones: [], updatedAt: 200
  }, 9000);
  assert.deepEqual(merged.tasks.map(task => task.id), ["p2"]);
  assert.deepEqual(merged.tombstones, [{ id: "p1", deletedAt: 5000 }]);
});

test("v5.84 облако: удалённая «Пропылесосить» и её дубль не воскресают", () => {
  const merged = mergeSyncPayload("habits", {
    habits: [], logs: [], tombstones: [{ id: "ghost", deletedAt: 5000 }], updatedAt: 5000
  }, {
    habits: [
      { id: "ghost", name: "Пропылесосить", updatedAt: 100 },
      { id: "real", name: "Пропылесосить", updatedAt: 900 }
    ],
    logs: [{ id: "real_2026-12-01", habitId: "real", date: "2026-12-01", count: 1, updatedAt: 800 }],
    tombstones: [], updatedAt: 900
  }, 9000);
  assert.deepEqual(merged.habits.map(habit => habit.id), ["real"]);
  assert.ok(merged.tombstones.some(tomb => tomb.id === "ghost"));
  /* Схлопнутый дубль сам становится надгробием — иначе соседнее устройство
     снова пришлёт старую копию. */
  const dup = mergeSyncPayload("habits", { habits: [], logs: [], tombstones: [], updatedAt: 1 }, {
    habits: [
      { id: "dup-old", name: "Пропылесосить", updatedAt: 50 },
      { id: "dup-new", name: "Пропылесосить", updatedAt: 900 }
    ],
    logs: [], tombstones: [], updatedAt: 900
  }, 9000);
  assert.deepEqual(dup.habits.map(habit => habit.id), ["dup-new"]);
  assert.ok(dup.tombstones.some(tomb => tomb.id === "dup-old"));
});

test("v5.84 облако: SECTION_FIELDS.planner и habits пропускают tombstones", () => {
  const cloud = fs.readFileSync(repoPath("public/js/cloud_sync.js"), "utf8");
  assert.match(cloud, /planner:\s*\[[^\]]*"tombstones"/);
  assert.match(cloud, /habits:\s*\[[^\]]*"tombstones"/);
  /* Расходы-подписки не изменились, а общая семейная коллекция трат не тронута. */
  assert.match(cloud, /expenses_subs:\s*\["subscriptions",\s*"tombstones",\s*"wsLink",\s*"updatedAt",\s*"deviceId"\]/);
  assert.doesNotMatch(cloud, /^\s*expenses:\s*\[/m);
  /* CI-маркер Firestore обязан остаться. */
  assert.match(cloud, /enablePersistence/);
  assert.match(cloud, /card\.key/);
});

test("v5.84 живое подключение: Планнер, Привычки и Хаб вызывают надгробия", () => {
  const planner = fs.readFileSync(repoPath("public/js/modules/planner.js"), "utf8");
  assert.match(planner, /recordTaskTombstone\(task\.id\)/);
  assert.match(planner, /filterTombstoned\(/);
  assert.match(planner, /readTaskTombstones\(/);
  assert.match(planner, /clearTaskTombstone\(task\.id\)/);
  assert.match(planner, /ghostCleaned: true/);
  assert.doesNotMatch(planner, /void writePlannerTask\(next\)/);

  const habits = fs.readFileSync(repoPath("public/js/modules/habits.js"), "utf8");
  assert.match(habits, /recordHabitTombstone\(existing\.id\)/);
  assert.match(habits, /filterTombstoned\(/);
  assert.match(habits, /dedupeHabitsWithLosers\(/);
  assert.match(habits, /clearHabitTombstone\(habit\.id\)/);
  assert.match(habits, /isTombstonedId\(String\(raw\.id\), tombstones\)/);

  const hub = fs.readFileSync(repoPath("public/js/hub.js"), "utf8");
  assert.match(hub, /reconcileDayScreenTasks\(/);
  assert.match(hub, /readTaskTombstones\(/);
  assert.match(hub, /readHabitTombstones\(/);
  /* Главная причина призраков: пустой живой Планнер больше НЕ подменяется зеркалом. */
  assert.doesNotMatch(hub, /Array\.isArray\(rows\) && rows\.length \? rows : rhythmLocalList\("hub_planner_mirror_v1"\)/);
  assert.match(hub, /Array\.isArray\(rows\) \? rows : rhythmLocalList\("hub_planner_mirror_v1"\)/);
});

test("v5.82 Clayden: мост живёт в math_embed, книга не патчится", () => {
  const embed = fs.readFileSync(repoPath("public/js/modules/math_embed.js"), "utf8");
  assert.match(embed, /CLAYDEN_WORD_STYLE_ID/);
  assert.match(embed, /installClaydenReaderBridge/);
  assert.match(embed, /hub:clayden-add/);
  assert.match(embed, /source: CLAYDEN_SOURCE/);
  assert.match(embed, /MAX_PHRASE_WORDS = 5/);
  /* public/apps/clayden/ — .gitignore и на CI отсутствует: проверяем инвариант
     только когда локальная книга установлена, и никогда не падаем с ENOENT. */
  const claydenAppPath = repoPath("public/apps/clayden/js/app.js");
  const claydenCssPath = repoPath("public/apps/clayden/css/app.css");
  if (fs.existsSync(claydenAppPath) && fs.existsSync(claydenCssPath)) {
    const app = fs.readFileSync(claydenAppPath, "utf8");
    const css = fs.readFileSync(claydenCssPath, "utf8");
    /* Книга не должна содержать наших правок: всё приходит из iframe-инъекции. */
    assert.equal(/clayden-word|hub:clayden|clayden-pop/.test(app + css), false);
  }
});

test("v5.82 Clayden: контекст и слово валидируются на стороне хоста", () => {
  const embed = fs.readFileSync(repoPath("public/js/modules/math_embed.js"), "utf8");
  assert.match(embed, /export function parseClaydenWordMessage/);
  assert.match(embed, /export function parseClaydenAddMessage/);
  assert.match(embed, /normalizeClaydenPhrase/);
  assert.match(embed, /function normalizeClaydenPhrase\(value\)/);
  assert.match(embed, /CLAYDEN_MAX_PHRASE_WORDS = 5/);
  assert.match(embed, /contextSnippet/);
});

test("v5.82 Perelman: мост темы и отсутствие дублирующего переключателя", () => {
  const embed = fs.readFileSync(repoPath("public/js/modules/math_embed.js"), "utf8");
  assert.match(embed, /MATH_THEME_MESSAGE\s*=\s*"hub:math-theme"/);
  assert.match(embed, /buildMathThemeMessage/);
  assert.match(embed, /contentWindow\?\.postMessage/);
  const app = fs.readFileSync(repoPath("public/apps/math/js/app.js"), "utf8");
  assert.match(app, /function applyHostTheme/);
  assert.match(app, /addEventListener\(['"]message['"]/);
  const html = fs.readFileSync(repoPath("public/apps/math/index.html"), "utf8");
  assert.equal(/id="theme-btn"/.test(html), false);
});

test("v5.82 Zero-XSS и Safari: без innerHTML и lookbehind в новых модулях", () => {
  const xssRe = /\b(?:innerHTML|outerHTML|insertAdjacentHTML|eval|new\s+Function)\b|document\.write\s*\(/;
  for (const file of ["srs.js", "sync_merge.js", "modules/math_embed.js"]) {
    const source = fs.readFileSync(repoPath("public/js/" + file), "utf8");
    assert.equal(xssRe.test(source), false, file);
    assert.equal(/\(\?<[=!]/.test(source), false, file);
  }
});

test("v5.82 polish: Escape слоёв Атмосферы, архивные запреты и bump тестов", () => {
  const ambient = fs.readFileSync(repoPath("public/js/ambient_fx.js"), "utf8");
  const hub = fs.readFileSync(repoPath("public/js/hub.js"), "utf8");
  /* v5.85 (POLISH-1): capture-обработчик гасит Escape до глобального Хаба. */
  assert.match(ambient, /function closeTopmostAmbienceLayer\(\)/);
  assert.match(ambient, /event\.stopImmediatePropagation\(\)/);
  assert.match(ambient, /closeTopmostAmbienceLayer\(\);[\s\S]*?\}, true\);/);
  /* v5.85 (POLISH-1): onEscape в Хабе видит открытый лист и не закрывает Хаб. */
  assert.match(hub, /const onEscape[\s\S]*?ambience-open[\s\S]*?querySelector/);

  const release = fs.readFileSync(repoPath("scripts/release.mjs"), "utf8");
  assert.match(release, /\^public\\\/apps\\\/clayden\\\//);
  assert.match(release, /\^public\\\/js\\\/vendor\\\//);
  assert.match(release, /SHELL_PATHS=119/);

  const bump = fs.readFileSync(repoPath("scripts/bump_version.mjs"), "utf8");
  assert.match(bump, /\^v5\\d\+_\.\*\\\.test\\\.mjs\$/);
  assert.match(bump, /tests\\\/v5\\d\+_/);
  assert.match(bump, /\(\$\{newCache\}\)\./);
});

test("v5.82 регрессия: лемматизация словаря не падает с «lexText is not defined»", () => {
  const cases = [
    [dictLemmaCandidatesFor, "serendipitously"],
    [dictLemmaCandidatesFor, "stages"],
    [dictLemmaCandidates, "serendipitously"],
    [dictLemmaCandidatesFor, "STAGES"]
  ];
  for (const [fn, word] of cases) {
    const out = fn(word);
    assert.ok(Array.isArray(out) && out.length > 0, `${word}: нет кандидатов`);
    for (const candidate of out) assert.equal(candidate, candidate.toLowerCase(), `${word}: ${candidate}`);
  }
  assert.deepEqual(dictLemmaCandidatesFor(""), []);

  const source = fs.readFileSync(repoPath("public/js/dictionary.js"), "utf8");
  if (/\blexText\s*\(/.test(source)) {
    assert.match(source, /(?:const|function)\s+lexText\b|import\s*\{[^}]*\blexText\b[^}]*\}/, "lexText вызывается без определения");
  }
});

/* ================= v5.85: две базы слов ================= */

test("v5.84 ДВЕ БАЗЫ: редкое слово дня 2 не вытесняет частотное дня 1", () => {
  const day1 = Date.UTC(2026, 0, 5), day2 = day1 + 86400000;
  let store = createVocabStore();
  store = addUnknownWord(store, { word: "abandon", zipf: 4.5, source: "book", now: day1 }).store;
  store = addUnknownWord(store, { word: "brief", zipf: 4.0, source: "book", now: day1 }).store;
  store = addUnknownWord(store, { word: "abattoir", zipf: 1.9, source: "text", now: day2 }).store;
  const filled = fillActive(store, { now: day2, cap: 1, dailyNewCap: 99 });
  assert.deepEqual(byWord(activeList(filled.store)), ["abandon"], "в активное идёт самое частотное слово");
  assert.ok(byWord(rankRare(filled.store)).includes("abattoir"), "редкое слово ждёт во вкладке «Редкие»");
  assert.ok(!byWord(activeList(filled.store)).includes("abattoir"), "редкое не попадает в изучение");
  /* «Знаю» освобождает слот — поднимается следующее по частотности. */
  const known = markWordKnown(filled.store, "abandon", { now: day2, cap: 1, dailyNewCap: 99 });
  assert.deepEqual(known.promoted, ["brief"], "после «Знаю» поднялось следующее частотное слово");
  assert.deepEqual(byWord(activeList(known.store)), ["brief"]);
  assert.ok(known.store.known.abandon, "слово ушло в базу «Знаю»");
  assert.ok(!known.store.unknown.abandon, "из очереди слово убрано");
});

test("v5.84 ОБЛАКО: mergeTwoDbVocab объединяет known, уважает deleted и берёт богаче данные", () => {
  const now = Date.UTC(2026, 0, 10);
  const local = {
    known: { alpha: { word: "alpha", markedKnownAt: now - 1000 } },
    unknown: { gamma: { word: "gamma", encounterCount: 3, zipf: 3.2, ru: "гамма", collocations: ["gamma ray"] } },
    active: {}, deleted: {}, meta: { updatedAt: now }
  };
  const remote = {
    known: { beta: { word: "beta", markedKnownAt: now - 900 } },
    unknown: {
      gamma: { word: "gamma", encounterCount: 5, zipf: 3.4, ru: "гамма-излучение с длинным пояснением", collocations: ["gamma ray", "gamma knife"] },
      delta: { word: "delta", encounterCount: 1, zipf: 4.1 }
    },
    active: {}, deleted: { omega: { at: now - 500 } }, meta: { updatedAt: now }
  };
  const merged = mergeTwoDbVocab(local, remote, now);
  assert.deepEqual(Object.keys(merged.known).sort(), ["alpha", "beta"], "known объединяется по union");
  assert.equal(merged.unknown.gamma.encounterCount, 5, "берём максимум встреч");
  assert.equal(merged.unknown.gamma.zipf, 3.4, "берём валидный Zipf выше");
  assert.match(merged.unknown.gamma.ru, /длинным/, "богатый перевод побеждает");
  assert.equal(merged.unknown.gamma.collocations.length, 2, "коллокации не теряются");
  assert.ok(merged.deleted.omega, "надгробная отметка сохраняется");
  assert.ok(!merged.unknown.omega && !merged.known.omega, "удалённое слово не воскресает");
  const stale = mergeTwoDbVocab(
    { known: { omega: { word: "omega", markedKnownAt: now - 100 } } },
    { deleted: { omega: { at: now - 50 } } },
    now
  );
  assert.ok(!stale.known.omega, "свежая надгробная отметка сильнее старого «Знаю»");
  const pruned = mergeTwoDbVocab({}, { deleted: { old: { at: now - 100 * 86400000 } } }, now);
  assert.deepEqual(Object.keys(pruned.deleted), [], "надгробия старше 90 дней вычищаются");
});

test("v5.84 ПРОВОДКА: две базы подключены к живым путям, облаку и бэкапу", () => {
  const srsSource = fs.readFileSync(repoPath("public/js/srs.js"), "utf8");
  for (const marker of [
    "enqueueUnknownWord", "markVocabKnown", "deleteVocabWord", "runVocabRotation",
    "migrateLegacyVocab", "repairCorruptedLemmas", "enrichRecords", "queueTabs",
    "vocabCounters", "vocab-two-db-panel"
  ]) assert.ok(srsSource.includes(marker), `srs.js не содержит ${marker}`);
  for (const file of ["dictionary.js", "reading.js", "modules/translator.js", "quick_capture.js"]) {
    assert.ok(fs.readFileSync(repoPath("public/js/" + file), "utf8").includes("enqueueUnknownWord"), `${file} не пишет в единую очередь`);
  }
  assert.ok(fs.readFileSync(repoPath("public/js/modules/math_embed.js"), "utf8").includes("\"hub:vocab-changed\""), "Clayden не будит ротацию");
  for (const file of ["cloud_sync.js", "sync_merge.js", "backup_usb.js"]) {
    const source = fs.readFileSync(repoPath("public/js/" + file), "utf8");
    assert.ok(source.includes("twoDb") || source.includes("hub_vocab_two_db_v1"), `${file} не синхронизирует две базы`);
  }
  assert.ok(fs.readFileSync(repoPath("tests/v551_audit_wave1.test.mjs"), "utf8").includes("1300 * 1024"), "v551 не готов к 40k лемм");
});

/* ===================== Sprint v5.85: регрессии ===================== */

const loadApp = rel => import(new URL("../" + rel, import.meta.url).href);
/* srs.js и ai_tutor.js целиком грузятся только из полного репозитория. */
const NEEDS_REPO = ["public/js/playback_controller.js", "public/js/inspector.js"].every(rel => fs.existsSync(repoPath(rel)))
  ? false : "нет части модулей: нужен полный репозиторий";

function memoryLs(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    get length() { return map.size; },
    key: index => [...map.keys()][index] ?? null,
    getItem: key => (map.has(String(key)) ? map.get(String(key)) : null),
    setItem: (key, value) => { map.set(String(key), String(value)); },
    removeItem: key => { map.delete(String(key)); }
  };
}
async function withGlobals(values, fn) {
  const previous = new Map(Object.keys(values).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(values)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  try { return await fn(); } finally {
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
}

/* Частотный словарь теста: [ранг, zipf*10, встречаемость, флаги]. */
const LOW_WORDS = Array.from({ length: 18 }, (_, i) => "lowword" + String.fromCharCode(97 + i));
const FREQ = { version: 1, words: {
  ...Object.fromEntries(LOW_WORDS.map((word, i) => [word, [500 + i, 31, 5, 0]])),
  stage: [10, 54, 9, 0], approach: [11, 50, 9, 0], scrutiny: [900, 39, 4, 0], forge: [901, 37, 4, 0]
} };
const fetchFreq = async () => ({ ok: true, status: 200, json: async () => FREQ });
const VOCAB_KEY = "hub_vocab_two_db_v1";

function serviceHarness(cards = []) {
  const rows = new Map(cards.map(card => [card.key, structuredClone(card)]));
  const notes = [];
  const app = {
    notify: text => notes.push(String(text)),
    storage: {
      get: async (name, key) => (name === "settings" ? null : structuredClone(rows.get(key) ?? null)),
      all: async name => (name === "srs_cards" ? [...rows.values()].map(row => structuredClone(row)) : []),
      put: async (name, value) => { if (name === "srs_cards") rows.set(value.key, structuredClone(value)); }
    },
    dictionary: {
      getCardKey: word => "card:" + word,
      saveCard: async card => {
        const key = "card:" + card.lemma;
        rows.set(key, { due_at: Date.now(), ...(rows.get(key) || {}), ...structuredClone(card), key });
      },
      removeCard: async key => { rows.delete(key); }
    }
  };
  return { app, rows, notes };
}
const vocabJson = ({ known = {}, unknown = {}, active = {} } = {}) =>
  JSON.stringify({ ...core.createVocabStore(), known, unknown, active });
const word = (name, zipf, extra = {}) => ({ word: name, zipf, encounterCount: 1, addedAt: 1, updatedAt: 1, ...extra });

async function withService({ ls = memoryLs(), cards = [] }, fn) {
  return withGlobals({ localStorage: ls, fetch: fetchFreq }, async () => {
    const srs = await loadApp("public/js/srs.js");
    const harness = serviceHarness(cards);
    const service = srs.createSRSService(harness.app);
    await service.ready;
    await service.runVocabRotation();
    return fn({ ...harness, service, srs, ls, read: () => JSON.parse(ls.getItem(VOCAB_KEY)) });
  });
}

test("v5.85 P0-1: внешняя запись в базу слов переживает следующую операцию SRS", { skip: NEEDS_REPO }, async () => {
  await withService({}, async ({ service, ls, read }) => {
    /* «Другая вкладка» дописывает слово уже после загрузки сервиса. */
    const external = JSON.parse(ls.getItem(VOCAB_KEY) || vocabJson());
    external.unknown.scrutiny = word("scrutiny", 3.9);
    ls.setItem(VOCAB_KEY, JSON.stringify(external));
    await service.enqueueUnknownWord({ lemma: "forge", source: "test" });
    const after = read();
    for (const name of ["scrutiny", "forge"]) assert.ok(after.unknown[name] || after.active[name], name);
  });
});

test("v5.85 P2-16: переполненная память сообщает пользователю", { skip: NEEDS_REPO }, async () => {
  const ls = memoryLs();
  await withService({ ls }, async ({ service, notes }) => {
    const save = ls.setItem;
    ls.setItem = () => { throw new Error("QuotaExceededError"); };
    const result = await service.enqueueUnknownWord({ lemma: "forge" });
    ls.setItem = save;
    assert.equal(result.ok, false);
    assert.ok(notes.some(text => text.startsWith("Память устройства заполнена")));
  });
});

test("v5.85 P1-01: старая очередь вливается в непустые базы и актив заполняется", { skip: NEEDS_REPO }, async () => {
  const ls = memoryLs({
    [VOCAB_KEY]: vocabJson({ unknown: { scrutiny: word("scrutiny", 3.9) } }),
    hub_unknown_queue_v1: JSON.stringify({ items: [{ lemma: "stage", surface: "stage", sentence: "On this stage.", occurrences: 1 }] })
  });
  await withService({ ls }, async ({ read }) => {
    const store = read();
    assert.ok(store.active.stage, "слово из старой очереди поднялось в актив");
    assert.ok(store.active.scrutiny);
    const queue = JSON.parse(ls.getItem("hub_unknown_queue_v1") || "{}");
    assert.equal((queue.items || []).length, 0);
  });
});

test("v5.85 P1-04: «Знаю» и «Удалить» дают одну замену сверх дневной нормы", () => {
  const now = Date.now();
  let store = createVocabStore();
  for (let i = 0; i < 12; i += 1) store = addUnknownWord(store, { word: "word" + i, zipf: 6 - i * 0.1, now }).store;
  store = fillActive(store, { cap: DEFAULT_ACTIVE_CAP, dailyNewCap: 8, now }).store;
  assert.deepEqual(Object.values(store.meta.promotionsByDay), [8]);
  const known = markWordKnown(store, "word0", { now });
  assert.deepEqual(known.promoted, ["word8"]);
  const removed = deleteWord(known.store, "word1", { now });
  assert.deepEqual(removed.promoted, ["word9"]);
  assert.equal(Object.keys(removed.store.active).length, 8);
  /* Удаление слова из очереди замену не выдаёт: место не освобождалось. */
  assert.deepEqual(deleteWord(removed.store, "word11", { now }).promoted, []);
});

test("v5.85: «Пересобрать актив» меняет редкие слова на частотные и паркует карточки", { skip: NEEDS_REPO }, async () => {
  const active = Object.fromEntries(LOW_WORDS.map(name => [name, word(name, 3.1, { context: "ctx " + name })]));
  const ls = memoryLs({ [VOCAB_KEY]: vocabJson({ active, unknown: { stage: word("stage", 5.4), approach: word("approach", 5.0) } }) });
  const cards = LOW_WORDS.map(name => ({ key: "card:" + name, lemma: name, status: "active", due_at: 1 }));
  await withService({ ls, cards }, async ({ service, rows, read }) => {
    assert.equal(read().active.stage, undefined, "до пересборки частотные слова ждут в очереди");
    const result = await service.rebuildActiveByFrequency();
    assert.equal(result.ok, true);
    const store = read();
    assert.ok(store.active.stage && store.active.approach);
    assert.equal(Object.keys(store.active).length, DEFAULT_ACTIVE_CAP);
    const demoted = LOW_WORDS.filter(name => store.unknown[name]);
    assert.equal(demoted.length, 2);
    for (const name of demoted) {
      assert.equal(store.unknown[name].context, "ctx " + name);
      assert.equal(rows.get("card:" + name).status, "queued");
      assert.equal(rows.get("card:" + name).due_at, 1, "расписание отложенной карточки сохранено");
    }
    assert.equal(rows.get("card:stage").status, "active");
    assert.equal(service.cards.some(card => card.status === "queued"), false);
  });
});

test("v5.85 P1-02: «Вернуть» снова ставит известную карточку в повторения", { skip: NEEDS_REPO }, async () => {
  const ls = memoryLs({ [VOCAB_KEY]: vocabJson({ known: { forge: word("forge", 3.7, { markedKnownAt: 5 }) } }) });
  const cards = [{ key: "card:forge", lemma: "forge", status: "known", due_at: Date.now() + 9e9, updated_at: 5 }];
  await withService({ ls, cards }, async ({ service, rows, read }) => {
    await service.restoreVocabWord("forge");
    const store = read();
    assert.equal(store.known.forge, undefined);
    assert.ok(store.active.forge);
    assert.equal(rows.get("card:forge").status, "active");
    assert.ok(rows.get("card:forge").due_at <= Date.now());
  });
});

test("v5.85 облако: старая копия не отменяет пересборку и «Вернуть»", () => {
  const merged = mergeTwoDbVocab(
    { known: {}, unknown: { slow: word("slow", 3.1, { demotedAt: 200 }) }, active: { back: word("back", 4, { restoredAt: 300 }) }, deleted: {} },
    { known: { back: word("back", 4, { markedKnownAt: 100 }) }, unknown: {}, active: { slow: word("slow", 3.1, { promotedAt: 100, ru: "медленный" }) }, deleted: {} }
  );
  assert.equal(merged.active.slow, undefined);
  assert.equal(merged.unknown.slow.ru, "медленный");
  assert.equal(merged.known.back, undefined);
  assert.ok(merged.active.back);
});

test("v5.85 P0-2: призрак схлопывается, две «Зарядки» с отметками остаются", () => {
  const habit = (id, name) => ({ id, name, createdAt: 1, updatedAt: 1 });
  const habits = [habit("ghost", "Пропылесосить"), habit("real", "Пропылесосить"), habit("am", "Зарядка"), habit("pm", "Зарядка")];
  const result = dedupeHabitsWithLosers(habits, { logCounts: new Map([["real", 3], ["am", 7], ["pm", 7]]) });
  assert.deepEqual(result.removedIds, ["ghost"]);
  assert.deepEqual(result.kept.map(item => item.id).sort(), ["am", "pm", "real"]);
  const log = (habitId, day) => ({ id: habitId + "_" + day, habitId, date: day, count: 1, updatedAt: 1 });
  const side = { habits, logs: [log("real", "2026-12-01"), log("am", "2026-12-01"), log("pm", "2026-12-01")] };
  const cloud = mergeSyncPayload("habits", side, side);
  assert.deepEqual(cloud.habits.map(item => item.id).sort(), ["am", "pm", "real"]);
  assert.deepEqual(cloud.tombstones.map(item => item.id), ["ghost"]);
});

test("v5.85 P0-3: без согласия фото карты не уходит в сеть", { skip: NEEDS_REPO }, async () => {
  const ls = memoryLs({ ear_ai_keys_v1: JSON.stringify({ geminiKey: "test-key" }) });
  await withGlobals({ localStorage: ls }, async () => {
    const { recognizeLoyaltyCardFromImage } = await loadApp("public/js/ai_tutor.js");
    const calls = [];
    const fetchImpl = async (url, options) => {
      calls.push(options);
      return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"name":"Shop","number":"4006381333931","format":"EAN13"}' }] } }] }) };
    };
    for (const ensureConsent of [async () => false, undefined]) {
      const denied = await recognizeLoyaltyCardFromImage({ base64: "aGVsbG8=", fetchImpl, ensureConsent });
      assert.equal(denied.ok, false);
      assert.equal(denied.consentDeclined, true);
    }
    assert.equal(calls.length, 0);
    const allowed = await recognizeLoyaltyCardFromImage({ base64: "aGVsbG8=", fetchImpl, ensureConsent: async () => true });
    assert.equal(allowed.source, "gemini");
    assert.equal(calls.length, 1);
    const sent = JSON.parse(calls[0].body);
    assert.equal(sent.generationConfig.maxOutputTokens, 1024);
    assert.ok(calls[0].signal instanceof AbortSignal);
  });
});

test("v5.85 P0-4: «Выйти и очистить» не оставляет кэши прошлого аккаунта", async () => {
  const { clearSyncedLocalData } = await loadApp("public/js/sync_merge.js");
  const keys = ["hub_habits_cache_habits", "hub_expenses_cache_queue", "hub_expenses_cache_expenses", "hub_planner_mirror_v1", "hub_vocab_two_db_v1"];
  const ls = memoryLs(Object.fromEntries(keys.map(key => [key, "чужие данные"])));
  ls.setItem("ear_theme_v1", "keep");
  await clearSyncedLocalData({ includePrivate: true, storage: ls });
  for (const key of keys) assert.equal(ls.getItem(key), null, key);
  assert.equal(ls.getItem("ear_theme_v1"), "keep");
});

test("v5.85 P1-05: cloze скрывает и принимает неправильные и фразовые формы", () => {
  for (const [lemma, form, sentence] of [
    ["criterion", "criteria", "The criteria were strict."],
    ["index", "indices", "Both indices fell today."],
    ["undergo", "underwent", "She underwent surgery."],
    ["hack out", "hacked out", "They hacked out a deal."]
  ]) {
    const card = { lemma, word: lemma, context: sentence };
    const masked = maskClozeText(sentence, card);
    assert.equal(masked.masked, 1, lemma);
    assert.ok(!masked.text.includes(form), lemma);
    assert.equal(acceptedClozeAnswer(card, form), true, lemma);
  }
});

test("v5.85 P1-06: общий перевод впереди узкоспециального", async () => {
  const { translationOf } = await loadApp("public/js/dictionary.js");
  const stage = { wd: [["n", "предме́тный сто́лик", "place on a microscope"], ["n", "ста́дия", "phase"]] };
  assert.match(translationOf(stage, null, "noun").normalize("NFD").replace(/\u0301/g, ""), /стадия/);
  const approach = { wd: [["n", "захо́д на поса́дку", "way an aircraft comes in to land at an airport"], ["n", "подхо́д", "manner of solving a problem"]] };
  assert.doesNotMatch(translationOf(approach, null, "noun"), /поса/);
});

test("v5.85 P2-20: ошибка расширенного шарда не стирает базовый перевод", async () => {
  const { createDictionary } = await loadApp("public/js/dictionary.js");
  let extAsked = 0;
  const loadJSON = async path => {
    if (path.endsWith("dict_meta.json")) return { schema_version: "2.0", shards: { ru_core: [["000.json", "a", "z"]], ru_ext: [["000.json", "a", "z"]] } };
    if (path.includes("ru_core")) return { stage: { x: 1, wd: [["n", "стадия", "phase"]] } };
    extAsked += 1;
    throw new Error("404");
  };
  const result = await createDictionary({}, { loadJSON }).loadRussian("stage", { includeExt: true });
  assert.equal(extAsked, 1);
  assert.equal(result.bestTranslation, "стадия");
});

test("v5.85 UI: тема без рекурсии, секретная «+ Заметка», вкладки и кнопки", () => {
  const read = rel => fs.readFileSync(repoPath(rel), "utf8");
  /* Свои сообщения: иначе при падении в отчёт попадает весь файл. */
  const has = (rel, pattern) => assert.ok(pattern.test(read(rel)), rel + " " + pattern);
  has("public/js/hub.js", /lastSettingsTheme = picked;\s*if \([^\n]*\) setThemeEverywhere\(picked\);/);
  has("public/js/hub.js", /state\.applyingTheme/);
  has("public/js/modules/notes.js", /if \(state\.secretUnlocked\) openEditor\(null, true\);/);
  has("public/css/srs.css", /\.srs-root \.srs-vocab-tabs \{ justify-content: flex-start; \}/);
  has("public/css/srs.css", /\.srs-root button\.srs-vocab-act-know \{[^}]*background: var\(--accent-fill, var\(--accent\)\)/);
});
