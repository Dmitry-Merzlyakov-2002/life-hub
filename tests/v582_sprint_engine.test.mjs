/* v5.83: юнит-тесты спринта. Проверяют чистые ядра: два словаря, формулу
   приоритета, ротацию, лемматизатор, cloze, надгробия и мост Clayden. */
import test from "node:test";
import assert from "node:assert/strict";

import fs from "node:fs";
import { fileURLToPath } from "node:url";

/* Windows-safe: пути только через fileURLToPath(new URL(..., import.meta.url)). */
const repoPath = rel => fileURLToPath(new URL("../" + rel, import.meta.url));

/* v5.83: правила текста, два словаря и ИИ-обогащение влиты в srs.js, чтобы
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
  filterTombstoned, tombstoneIndex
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
  /* v5.83 (POLISH-1): capture-обработчик гасит Escape до глобального Хаба. */
  assert.match(ambient, /function closeTopmostAmbienceLayer\(\)/);
  assert.match(ambient, /event\.stopImmediatePropagation\(\)/);
  assert.match(ambient, /closeTopmostAmbienceLayer\(\);[\s\S]*?\}, true\);/);
  /* v5.83 (POLISH-1): onEscape в Хабе видит открытый лист и не закрывает Хаб. */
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
