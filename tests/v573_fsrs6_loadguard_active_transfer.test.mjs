


import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, mkdtempSync, writeFileSync, rmSync, existsSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

/* v5.77: «True FSRS-6 Scheduler, Smart Load Guard, Verified Daily Pipeline &
   2-Day Delayed Active Transfer». Тест поднимает чистый srs.js на временных
   заглушках, поэтому работает и в частичной сборке. Windows-safe: только
   fileURLToPath / pathToFileURL, без new URL(...).pathname. */
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = rel => readFileSync(path.join(ROOT, rel), "utf8");
const DAY = 86400000;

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

const STUBS = {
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
  const dir = mkdtempSync(path.join(os.tmpdir(), "ear573-"));
  try {
    for (const [rel, content] of Object.entries(STUBS)) writeFileSync(path.join(dir, rel), content, "utf8");
    const target = path.join(dir, "srs.js");
    writeFileSync(target, read("public/js/srs.js"), "utf8");
    return await import(pathToFileURL(target).href);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const blankCard = () => ({
  key: "card:test", lemma: "focus", word: "focus", status: "active", fsrs_state: "new",
  repetitions: 0, lapses: 0, last_review_at: 0, due_at: 0, created_at: 0,
  stability: 1, difficulty: 5, active_passes: 0
});
function simulate(srs, rating) {
  const start = Date.UTC(2026, 0, 1);
  let card = blankCard();
  let now = start, reviews = 0;
  const intervals = [];
  while (reviews < 40) {
    now = Math.max(now, Number(card.due_at) || 0);
    if (now >= start + 91 * DAY) break;
    card = srs.scheduleCard(card, rating, { desiredRetention: 0.9 }, now);
    reviews += 1;
    intervals.push(Number(card.interval_days));
  }
  return { reviews, intervals, card };
}

test("v5.77 FSRS-6: Good за 91 день — 4–6 повторений, Hard монотонно растёт", async () => {
  const srs = await importSrs();
  assert.deepEqual([...srs.FSRS6_DEFAULT_WEIGHTS], [0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542]);
  assert.equal(srs.FSRS6_DEFAULT_RETENTION, 0.9);
  assert.equal(Object.isFrozen(srs.FSRS6_DEFAULT_WEIGHTS), true);
  assert.ok(Math.abs(srs.fsrs6Retrievability(0, 10) - 1) < 1e-9);
  assert.equal(srs.fsrs6NextInterval(10, 0.9), 10);
  assert.equal(srs.fsrs6NextInterval(0.1, 0.9), 1);
  const good = simulate(srs, "good");
  assert.ok(good.reviews >= 4 && good.reviews <= 6, `Good дал ${good.reviews} повторений вместо 4–6`);
  const hard = simulate(srs, "hard");
  assert.ok(hard.reviews >= 3, "Hard почти не повторялся");
  for (let i = 1; i < hard.intervals.length; i++) {
    assert.ok(hard.intervals[i] > hard.intervals[i - 1], `Hard-интервал не вырос: ${hard.intervals.join(",")}`);
  }
  assert.ok(hard.intervals[hard.intervals.length - 1] > 1, "Hard заперт на одном дне");
});

test("v5.77 АНТИ-ОБМАН: подсказка и подсмотр дают Again, кнопки «Забыл»/«Помню»", async () => {
  const srs = await importSrs();
  assert.equal(srs.verifiedPipelineRating({ typed: "rely", answer: "rely" }), "good");
  assert.equal(srs.verifiedPipelineRating({ typed: "rely", answer: "rely", peeked: true }), "again");
  assert.equal(srs.verifiedPipelineRating({ typed: "", answer: "rely" }), "again");
  assert.equal(srs.verifiedPipelineRating({ typed: "relay", answer: "rely" }), "again");
  const record = srs.recordVerifiedPipelineReview({ cardKey: "card:1", typed: "rely", answer: "rely", peeked: true });
  assert.equal(record.rating, "again");
  assert.equal(record.ratingValue, 1);
  const source = read("public/js/srs.js");
  assert.ok(source.includes("peekedBeforeAnswer"), "нет защиты от подсказки в оценке");
  assert.ok(source.includes('["again","Забыл"]') && source.includes('["good","Помню"]'), "нет кнопок «Забыл»/«Помню»");
  assert.ok(!source.includes("92% · IELTS"), "остался пресет 92% IELTS");
});

test("v5.77 МИГРАЦИЯ: легаси-карточка получает fsrsVersion 6 без потери прогресса", async () => {
  const srs = await importSrs();
  const legacy = { key: "card:old", lemma: "legacy", interval_days: 12, difficulty: 42, due_at: 123456, repetitions: 7, lapses: 2, status: "active" };
  const migrated = srs.migrateLegacyCardToFsrs6(legacy);
  assert.equal(migrated.fsrsVersion, 6);
  assert.equal(migrated.stability, 12);
  assert.equal(migrated.difficulty, 10);
  assert.equal(migrated.due_at, 123456);
  assert.equal(migrated.repetitions, 7);
  assert.equal(migrated.lapses, 2);
  assert.equal(legacy.fsrsVersion, undefined, "миграция мутирует исходную карточку");
  const tiny = srs.migrateLegacyCardToFsrs6({ key: "card:tiny", stability: 0.2, difficulty: 1 });
  assert.equal(tiny.stability, 1);
  assert.equal(tiny.difficulty, 1);
});

test("v5.77 LOAD GUARD: 80% правило, dueCount и тихие метрики", async () => {
  const srs = await importSrs();
  const now = Date.UTC(2026, 11, 26, 12);
  const dueCards = Array.from({ length: 70 }, (_, i) => ({ key: `c${i}`, status: "active", due_at: now - DAY, fsrs_state: "review", reps: 1 }));
  const backlog = srs.evaluateSrsLoadGuard({ cards: dueCards, revlog: [], nowMs: now });
  assert.equal(backlog.pausedNew, true);
  assert.equal(backlog.reason, "due_backlog");
  assert.equal(backlog.dueCount, 70);
  assert.equal(backlog.passRate7d, null);
  assert.equal(backlog.recommendedNewCap, 0);
  const log = [];
  for (let i = 0; i < 12; i++) log.push({ ts: now - i * 3600000, cardKey: `c${i}`, rating: i < 5 ? 3 : 1, elapsedDays: 1, stability: 2, responseMs: 1000 });
  const low = srs.evaluateSrsLoadGuard({ cards: [], revlog: log, nowMs: now });
  assert.equal(low.pausedNew, true);
  assert.equal(low.reason, "low_pass_rate");
  assert.ok(low.passRate7d !== null && Math.abs(low.passRate7d - 5 / 12) < 1e-9);
  const calmLog = log.map(item => ({ ...item, rating: 3 }));
  const calm = srs.evaluateSrsLoadGuard({ cards: [], revlog: calmLog, nowMs: now });
  assert.equal(calm.pausedNew, false);
  assert.equal(calm.reason, "ok");
  assert.equal(calm.passRate7d, 1);
  const few = srs.evaluateSrsLoadGuard({ cards: [], revlog: log.slice(0, 4), nowMs: now });
  assert.equal(few.passRate7d, null);
  assert.equal(few.pausedNew, false);
  let capped = [];
  for (let i = 0; i < 5005; i++) capped = srs.appendReviewLog(capped, { ts: i + 1, cardKey: "c", rating: 3, elapsedDays: 1, stability: 2, responseMs: 900 });
  assert.equal(capped.length, 5000);
  assert.equal(capped[0].ts, 6);
  assert.equal(srs.SRS_REVLOG_LS, "hub_srs_revlog_v1");
  const source = read("public/js/srs.js");
  assert.ok(source.includes("Повторений сегодня:"), "нет тихой статистики");
  assert.ok(source.includes("Всё равно добавить"), "нет ручного обхода");
});

test("v5.77 РОТАЦИЯ: 25 зрелых карточек не липнут к алфавиту и меняются по дням", async () => {
  const srs = await importSrs();
  const cards = Array.from({ length: 25 }, (_, i) => ({
    key: `m${i}`, lemma: `word${String(i).padStart(2, "0")}`, word: `word${String(i).padStart(2, "0")}`,
    status: "active", fsrs_state: "review", lapses: 0, due_at: 0
  }));
  const pick = iso => srs.buildDailyVocabPipeline({ cards, dailyLog: {}, todayIso: iso, limit: 10 }).cohortLemmas;
  const d1 = pick("2026-12-27"), d2 = pick("2026-12-28"), d3 = pick("2026-12-29");
  assert.equal(d1.length, 10);
  assert.deepEqual(pick("2026-12-27"), d1, "ротация не детерминирована");
  assert.notDeepEqual(d1, [...d1].sort(), "когорта отсортирована по алфавиту");
  const rotation = new Set([...d1, ...d2, ...d3]);
  assert.ok(rotation.size > 10, "зрелые карточки не ротируются между днями");
  assert.ok(new Set([d1.join(","), d2.join(","), d3.join(",")]).size > 1, "когорта одинаковая все три дня");
});

test("v5.77 КОГОРТЫ: отложенный перенос важнее новых, забытые — важнее зрелых", async () => {
  const srs = await importSrs();
  const cards = [
    { key: "old", lemma: "zzz_mature", status: "active", fsrs_state: "review", due_at: 0 },
    { key: "delayed", lemma: "aaa_delayed", status: "active", fsrs_state: "review", due_at: 0, activeUseDates: ["2026-12-24"] },
    { key: "recent", lemma: "mmm_recent", status: "active", fsrs_state: "review", due_at: 0, addedDate: "2026-12-26" },
    { key: "lapsed", lemma: "nnn_lapsed", status: "active", fsrs_state: "review", due_at: 0, lapses: 3 }
  ];
  const pipeline = srs.buildDailyVocabPipeline({ cards, dailyLog: {}, todayIso: "2026-12-27", limit: 10 });
  assert.equal(pipeline.cohortLemmas[0], "aaa_delayed", "отложенный перенос не первый");
  assert.ok(pipeline.cohortLemmas.indexOf("mmm_recent") < pipeline.cohortLemmas.indexOf("zzz_mature"), "новое не выше зрелого");
  assert.ok(pipeline.cohortLemmas.indexOf("nnn_lapsed") < pipeline.cohortLemmas.indexOf("zzz_mature"), "забытое не выше зрелого");
  const notDelayed = srs.buildDailyVocabPipeline({ cards: [cards[1]], dailyLog: {}, todayIso: "2026-12-27", limit: 10 });
  assert.equal(notDelayed.cohortLemmas[0], "aaa_delayed");
  assert.ok(!srs.isTrulyActive(cards[1]), "одного дня достаточно для «В активе»");
});

test("v5.77 АКТИВНЫЙ ПЕРЕНОС: два разных дня, дедупликация и честные ярлыки", async () => {
  const srs = await importSrs();
  let card = { key: "card:a", lemma: "transfer", status: "active" };
  card = srs.recordActiveOutputUse(card, "2026-12-26");
  assert.deepEqual(card.activeUseDates, ["2026-12-26"]);
  assert.equal(srs.isTrulyActive(card), false);
  assert.equal(srs.activeTransferLabel(card), "В процессе (1/2 · вернём через 1–3 дн)");
  card = srs.recordActiveOutputUse(card, "2026-12-26");
  assert.deepEqual(card.activeUseDates, ["2026-12-26"], "дата не дедуплицировалась");
  card = srs.recordActiveOutputUse(card, "2026-12-28");
  assert.deepEqual(card.activeUseDates, ["2026-12-26", "2026-12-28"]);
  assert.equal(srs.isTrulyActive(card), true);
  assert.equal(srs.activeTransferLabel(card), "В активе");
  assert.equal(srs.activeUseDatesOf({ activeUseDates: ["2026-12-28", "2026-12-28", "bad"] }).length, 1);
});

test("v5.77 ЧАНКИ И ВОСКРЕСНЫЙ КВИЗ: смысл + пропуск, 8–12 свежих и 3–4 старых", async () => {
  const srs = await importSrs();
  const chunk = srs.buildChunkCardPayload({ lemma: "rely", collocation: "rely on evidence", translation: "полагаться", context: "We rely on evidence daily.", todayIso: "2026-12-26" });
  assert.ok(chunk, "чанк не собрался");
  assert.equal(chunk.chunkAnswer, "rely on evidence");
  assert.ok(chunk.gappedContext.includes("____"), "нет пропуска в контексте");
  assert.ok(chunk.chunkFront.includes("полагаться"), "на лице нет русского смысла");
  assert.equal(srs.buildChunkCardPayload({ lemma: "rely", collocation: "rely", translation: "полагаться" }), null);
  const cards = [];
  for (let i = 0; i < 10; i++) cards.push({ key: `r${i}`, lemma: `recent${i}`, status: "active", fsrs_state: "review", activeUseDates: ["2026-12-25"] });
  for (let i = 0; i < 6; i++) cards.push({ key: `o${i}`, lemma: `older${i}`, status: "active", fsrs_state: "review", activeUseDates: ["2026-11-01", "2026-11-10"] });
  const quiz = srs.buildSundayCumulativeQuiz({ cards, dailyLog: {}, todayIso: "2026-12-27" });
  assert.equal(quiz.isSunday, true);
  assert.ok(quiz.recent.length >= 8 && quiz.recent.length <= 12, `свежих слов ${quiz.recent.length}`);
  assert.ok(quiz.older.length >= 3 && quiz.older.length <= 4, `старых слов ${quiz.older.length}`);
  assert.equal(srs.buildSundayCumulativeQuiz({ cards, dailyLog: {}, todayIso: "2026-12-26" }).isSunday, false);
  assert.ok(quiz.prompt.includes("60 секунд"));
});

test("v5.77 UI: маркеры предохранителя, скрытых целей и воскресного квиза", () => {
  const srsJs = read("public/js/srs.js");
  const hubJs = read("public/js/hub.js");
  assert.ok(srsJs.includes('"data-testid", "srs-load-guard"'), "нет баннера нагрузки в SRS/воронке");
  assert.ok(hubJs.includes('"data-testid": "srs-load-guard"'), "нет баннера нагрузки в «Плане дня»");
  assert.ok(hubJs.includes('"data-testid": "srs-load-guard-stats"'), "нет тихой статистики в Хабе");
  assert.ok(hubJs.includes('"data-testid": "srs-load-guard-override"'), "нет ручного обхода в Хабе");
  assert.ok(srsJs.includes('pipelineFrame("daily-step-4"'), "шаг 4 без data-testid daily-step-4");
  assert.ok(srsJs.includes('"data-testid", "active-hidden-targets"'), "шаг 4 не прячет английские формы");
  assert.ok(srsJs.includes("Подсмотреть"), "нет кнопки «Подсмотреть»");
  assert.ok(hubJs.includes('"data-testid": "sunday-cumulative-quiz"'), "нет воскресного квиза в «Плане дня»");
  assert.ok(hubJs.includes("english-free-sunday"), "воскресный квиз недоступен в «Дополнительно»");
  assert.ok(srsJs.includes("recordVerifiedPipelineReview"), "нет проверяемого моста в FSRS-6");
  assert.ok(srsJs.includes("recordVerifiedPipelineReview") && srsJs.includes("mode: \"active\""), "проверка не кормит FSRS-6");
  assert.ok(srsJs.includes("В процессе (1/2 · вернём через 1–3 дн)"), "нет ярлыка первого дня");
});

test("v5.77 ГИГИЕНА: версии 5.77, 119 путей оболочки и чистый код", () => {
  const hubJs = read("public/js/hub.js");
  const hubCss = read("public/css/hub.css");
  assert.ok(read("public/js/profile.js").includes('export const APP_VERSION = "5.91";'));
  assert.ok(read("public/js/offline.js").includes('export const APP_RELEASE = "5.91";'));
  assert.ok(read("public/js/offline.js").includes('export const SHELL_CACHE = "ear-shell-v591-1";'));
  assert.ok(read("public/sw.js").includes('const SHELL_CACHE = "ear-shell-v591-1";'));
  assert.ok(read("public/js/backup_usb.js").includes('export const APP_VERSION = "5.91";'));
  assert.ok(hubJs.includes('text: "MONOLITH v5.91"'), "подпись версии в Хабе не 5.77");
  assert.ok(read("public/js/guide.js").includes("Что нового в v5.79"), "нет записи в справке");
  assert.equal((read("public/js/guide.js").match(/^  \{ id: "/gm) || []).length, 5, "в справке не 5 вкладок");
  assert.ok(read("public/js/guide.js").includes("FSRS-6"), "справка не описывает FSRS-6");
  const spec = read("CURRENT_SPEC.md");
  assert.ok(spec.startsWith("# CURRENT_SPEC — earApp v5.91"), "CURRENT_SPEC.md начинается не с v5.77");
  assert.ok(spec.includes("SHELL_CACHE=ear-shell-v591-1"));
  assert.ok(read("README.md").includes("## MONOLITH v5.91"), "в README нет v5.77");
  const pages = read(".github/workflows/pages.yml");
  assert.ok(pages.includes("MONOLITH v5.91"), "CI не знает подпись версии");
  assert.ok(pages.includes("ear-shell-v591-1"), "CI не знает версию оболочки");
  assert.ok(pages.includes('APP_VERSION = "5.91"'), "CI не проверяет APP_VERSION");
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





