


import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

/* v5.77: «2×5 Text Funnel with Auto-Collocations & Up-to-5/Day Book Quota».
   Тест читает файлы репозитория и поднимает чистый srs.js на временных
   заглушках, поэтому работает и в частичной сборке (без data/ и vendor/).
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
const jsFiles = dir => readdirSync(path.join(ROOT, dir), { withFileTypes: true })
  .flatMap(entry => entry.isDirectory()
    ? jsFiles(path.join(dir, entry.name)).map(inner => path.join(entry.name, inner))
    : (entry.name.endsWith(".js") ? [entry.name] : []));
const cssFiles = dir => readdirSync(path.join(ROOT, dir), { withFileTypes: true })
  .flatMap(entry => entry.isDirectory()
    ? cssFiles(path.join(dir, entry.name)).map(inner => path.join(entry.name, inner))
    : (entry.name.endsWith(".css") ? [entry.name] : []));

/* Чистые модули: копия srs.js + заглушки соседних слоёв во временной папке. */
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
  const dir = mkdtempSync(path.join(os.tmpdir(), "ear572-"));
  try {
    for (const [rel, content] of Object.entries(STUBS)) writeFileSync(path.join(dir, rel), content, "utf8");
    const target = path.join(dir, "srs.js");
    writeFileSync(target, read("public/js/srs.js"), "utf8");
    return await import(pathToFileURL(target).href);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const TODAY = "2026-12-26";
const TEXT_SENTENCE = "Governments must tackle crime and address the root cause of reoffending, rather than rely on harsh penalties.";

test("v5.77 ВОРОНКА: по умолчанию берём до 5 слов, кастомный лимит сохраняется", async () => {
  const srs = await importSrs();
  assert.equal(srs.TEXT_FUNNEL_DEFAULT_LIMIT, 5);
  assert.equal(srs.VOCAB_FUNNEL_TOP_LIMIT, 10, "старый лимит должен остаться для совместимости");
  const many = Array.from({ length: 9 }, (_, index) => ({
    lemma: "word" + index,
    textCount: 1 + (index % 3),
    zipfScore: 3 + (index % 2) * 0.4
  }));
  const top = srs.selectTopWordsForStudy(many);
  assert.equal(top.selected.length, 5, "по умолчанию должно быть ровно 5 слов");
  assert.equal(top.backlog.length, 4, "остальные уходят в запас");
  const few = srs.selectTopWordsForStudy(many.slice(0, 3));
  assert.equal(few.selected.length, 3, "если слов меньше — берём все");
  assert.equal(few.backlog.length, 0);
  const wide = srs.selectTopWordsForStudy(many, { limit: 10 });
  assert.equal(wide.selected.length, 9, "кастомный лимит 10 должен работать");
  for (const item of top.selected) assert.equal(typeof item.studyScore, "number");
});

test("v5.77 ВОРОНКА: композитный ранг любит коллокации и не теряет частоту", async () => {
  const srs = await importSrs();
  const plain = { lemma: "alpha", textCount: 2, zipfScore: 4 };
  const rich = { lemma: "omega", textCount: 2, zipfScore: 4, collocations: ["rely on", "rely upon", "rely heavily"] };
  const result = srs.selectTopWordsForStudy([plain, rich]);
  assert.equal(result.selected[0].lemma, "omega", "слово с коллокациями должно подняться выше");
  const empty = srs.selectTopWordsForStudy([plain]);
  assert.equal(empty.selected[0].studyScore, empty.selected[0].priorityScore, "без коллокаций бонуса нет");
});

test("v5.77 ЗНАЮ: правое свайп-слово уходит в базу Known-Words навсегда", () => {
  const source = read("public/js/srs.js");
  assert.ok(source.includes('if (kind === "know")'), "нет ветки «Знаю» в свайпе");
  assert.ok(source.includes("addKnownLemmas([item.lemma])"), "слово не пишется в базу «Знаю»");
  assert.ok(source.includes("removeUnknownQueueLemmas([item.lemma])"), "слово не убирается из очереди");
  assert.ok(source.includes("state.knownN += 1"), "свайп «Знаю» не считается");
  assert.ok(source.includes("state.unknownN += 1"), "свайп «Не знаю» не считается");
});

test("v5.77 ИЗВЛЕЧЕНИЕ: Known-Words DB отсекается до свайпа", async () => {
  const srs = await importSrs();
  const all = srs.extractUnknownCandidatesFromText(TEXT_SENTENCE, { knownSet: new Set() });
  assert.ok(Array.isArray(all) && all.length > 0, "текст должен дать кандидатов");
  const lemmas = all.map(item => item.lemma);
  assert.ok(lemmas.length > 1, "нужно несколько кандидатов для проверки отсечения");
  const filtered = srs.extractUnknownCandidatesFromText(TEXT_SENTENCE, { knownSet: new Set([lemmas[0]]) });
  assert.ok(!filtered.some(item => item.lemma === lemmas[0]), "знакомое слово не должно попасть в свайп");
  for (const item of all) {
    assert.equal(typeof item.sampleSentence, "string");
    assert.ok(Array.isArray(item.collocations), "у кандидата нет collocations");
    assert.ok(item.collocations.length <= 3, "коллокаций больше трёх");
  }
});

test("v5.77 КОЛЛОКАЦИИ: живые куски из текста, ноль lookbehind", async () => {
  const srs = await importSrs();
  const tackle = srs.extractTextCollocations(TEXT_SENTENCE, "tackle");
  assert.ok(tackle.includes("tackle crime"), "не нашлась коллокация «tackle crime»: " + tackle.join(" | "));
  const rely = srs.extractTextCollocations(TEXT_SENTENCE, "rely");
  assert.ok(rely.includes("rely on"), "не нашлась коллокация «rely on»: " + rely.join(" | "));
  assert.ok(tackle.length <= 3 && rely.length <= 3, "коллокаций должно быть не больше трёх");
  const root = srs.extractTextCollocations(TEXT_SENTENCE, "root");
  assert.ok(root.includes("root cause"), "не нашлась коллокация «root cause»: " + root.join(" | "));
  const chunk = srs.extractTextCollocations("Many families cope with pressure and lead to change under pressure.", "cope");
  assert.ok(chunk.includes("cope with"), "не нашлась коллокация «cope with»: " + chunk.join(" | "));
  assert.deepEqual(srs.extractTextCollocations("", "tackle"), []);
  assert.deepEqual(srs.extractTextCollocations(TEXT_SENTENCE, ""), []);
  for (const phrase of [...tackle, ...rely, ...root]) assert.equal(phrase, phrase.toLowerCase());
  const source = read("public/js/srs.js");
  assert.ok(!source.includes("(?<"), "в srs.js появился lookbehind");
});

test("v5.77 НОРМЫ: тексты 10 (2 × 5) и книги 5, считаем по карточкам", async () => {
  const srs = await importSrs();
  assert.equal(srs.DAILY_TEXT_QUOTA, 10);
  assert.equal(srs.DAILY_BOOK_QUOTA, 5);
  assert.equal(srs.DAILY_TEXT_PER_BATCH, 5);
  const cards = [
    { lemma: "tackle", intakeSource: "text", addedDate: TODAY },
    { lemma: "crime", intakeSource: "text", addedDate: TODAY },
    { lemma: "root", intakeSource: "book", addedDate: TODAY },
    { lemma: "cause", tags: ["Из книги"], addedDate: TODAY },
    { lemma: "rely", tags: ["Из текста"], addedDate: TODAY },
    { lemma: "old", intakeSource: "book", addedDate: "2026-12-25" }
  ];
  const summary = srs.summarizeDailyIntake(cards, TODAY);
  assert.equal(summary.textCount, 3, "текстовые карточки считаются по intakeSource и тегу");
  assert.equal(summary.bookCount, 2, "книжные карточки считаются по intakeSource и тегу");
  assert.equal(summary.textQuota, 10);
  assert.equal(summary.bookQuota, 5);
  assert.equal(summary.totalAdded, 5);
  assert.equal(summary.textRemaining, 7);
  assert.equal(summary.bookRemaining, 3);
  const full = srs.summarizeDailyIntake(
    Array.from({ length: 12 }, (_, i) => ({ lemma: "t" + i, intakeSource: "text", addedDate: TODAY }))
      .concat(Array.from({ length: 6 }, (_, i) => ({ lemma: "b" + i, intakeSource: "book", addedDate: TODAY }))),
    TODAY
  );
  assert.equal(full.textCount, 12);
  assert.equal(full.bookCount, 6);
  assert.equal(full.textRemaining, 0, "остаток не уходит в минус");
  assert.equal(full.bookRemaining, 0, "остаток не уходит в минус");
  assert.equal(srs.bookQuotaLabel({ bookCount: 2 }), "Из книг сегодня: 2 / 5");
  assert.equal(srs.dailyIntakeSplitLabel({ textCount: 5, bookCount: 2 }), "Тексты: 5 / 10 (2 × 5) · Книги: 2 / 5");
  assert.equal(srs.bookQuotaReached({ bookCount: 5 }), true);
  assert.ok(srs.BOOK_QUOTA_HINT.includes("можно продолжать чтение без перегруза"));
});

test("v5.77 UI: копия воронки, пилюли коллокаций и обе нормы в «Плане дня»", () => {
  const srsJs = read("public/js/srs.js");
  const hubJs = read("public/js/hub.js");
  const appJs = read("public/js/app.js");
  for (const marker of ["Завершить и взять до 5 слов", "Взять 5 самых полезных", "Взять 3 слова", "Скрыто из базы «Знаю»"]) {
    assert.ok(srsJs.includes(marker), "нет копии: " + marker);
  }
  assert.ok(srsJs.includes('"data-testid", "srs-collocations"'), "нет пилюль коллокаций");
  assert.ok(srsJs.includes('"data-testid", "book-daily-quota"'), "нет счётчика книжной нормы в «Словах главы»");
  assert.ok(srsJs.includes("intakeSource"), "карточки не помечаются источником");
  assert.ok(srsJs.includes("addedDate"), "карточки не помечаются датой");
  assert.ok(srsJs.includes("collocations: collocationPillList"), "коллокации не сохраняются в карточку");
  assert.ok(appJs.includes('"data-testid", "book-daily-quota"'), "в Ридере нет счётчика книжной нормы");
  assert.ok(appJs.includes("bookQuota"), "Ридер не спрашивает книжную норму");
  assert.ok(hubJs.includes('"data-testid": "daily-intake-split"'), "в «Плане дня» нет разбивки норм");
  assert.ok(hubJs.includes("Тексты: ${intakeText}"), "в «Плане дня» нет пометки текстовой нормы");
  assert.ok(hubJs.includes("Книги: ${intakeBook} / 5"), "в «Плане дня» нет книжной нормы");
  assert.ok(hubJs.includes("План дня · ${active} / 10 слов в активе"), "сломана прежняя полоса плана");
});

test("v5.77 ГИГИЕНА: версии 5.77, 119 путей оболочки и чистый код", () => {
  const hubJs = read("public/js/hub.js");
  const hubCss = read("public/css/hub.css");
  assert.ok(read("public/js/profile.js").includes('export const APP_VERSION = "5.93";'));
  assert.ok(read("public/js/offline.js").includes('export const APP_RELEASE = "5.93";'));
  assert.ok(read("public/js/offline.js").includes('export const SHELL_CACHE = "ear-shell-v593-1";'));
  assert.ok(read("public/sw.js").includes('const SHELL_CACHE = "ear-shell-v593-1";'));
  assert.ok(read("public/js/backup_usb.js").includes('export const APP_VERSION = "5.93";'));
  assert.ok(hubJs.includes('text: "MONOLITH v5.93"'), "подпись версии в Хабе не 5.77");
  assert.ok(read("public/js/guide.js").includes("Что нового в v5.79"), "нет записи в справке");
  const spec = read("CURRENT_SPEC.md");
  assert.ok(spec.startsWith("# CURRENT_SPEC — earApp v5.93"), "CURRENT_SPEC.md начинается не с v5.77");
  assert.ok(spec.includes("SHELL_CACHE=ear-shell-v593-1"));
  assert.ok(read("README.md").includes("## MONOLITH v5.93"), "в README нет v5.77");
  const pages = read(".github/workflows/pages.yml");
  assert.ok(pages.includes("MONOLITH v5.93"), "CI не знает подпись версии");
  assert.ok(pages.includes("ear-shell-v593-1"), "CI не знает версию оболочки");
  assert.ok(pages.includes('APP_VERSION = "5.93"'), "CI не проверяет APP_VERSION");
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





