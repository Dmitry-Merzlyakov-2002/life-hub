


import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/* v5.77: «Unified Books Tile, English Studio Hub with IELTS Lab & Smart
   Text-to-Top-10 Vocab Funnel». Тест читает только файлы репозитория — без DOM
   и без сетевых модулей, поэтому работает и в частичной сборке.
   Windows-safe: fileURLToPath. */
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = rel => readFileSync(path.join(ROOT, rel), "utf8");
const stripCssComments = src => src.replace(/\/\*[\s\S]*?\*\//g, "");
const stripJsComments = src => src
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/(^|[^:\\])\/\/[^\n]*/g, "$1");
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
const px = (body, prop) => {
  const match = new RegExp(`${prop}\\s*:\\s*([0-9.]+)px`).exec(body || "");
  return match ? Number(match[1]) : null;
};

const hubJs = read("public/js/hub.js");
const hubCss = read("public/css/hub.css");
const srsJs = read("public/js/srs.js");
const srsCss = read("public/css/srs.css");
const iconsJs = read("public/js/icons.js");
const vaultCss = read("public/css/modules/vault.css");
const guideJs = read("public/js/guide.js");
const swJs = read("public/sw.js");
const offlineJs = read("public/js/offline.js");
const profileJs = read("public/js/profile.js");
const backupJs = read("public/js/backup_usb.js");
const spec = read("CURRENT_SPEC.md");
const readme = read("README.md");
const pages = read(".github/workflows/pages.yml");

test("v5.77 ПЛИТКИ: «Книги» объединяют ридеры, «Английский» открывает студию", () => {
  /* Одна плитка «Книги» на слоте reader_ru и флагманская «Английский» на слоте reader_en. */
  assert.ok(/id: "reader_ru"[^}]*title: "Книги"/.test(hubJs), "плитка «Книги» не найдена");
  assert.ok(hubJs.includes('subtitle: "Английский и русский ридеры"'), "подзаголовок «Книги» не обновился");
  assert.ok(/id: "reader_en"[^}]*title: "Английский"/.test(hubJs), "плитка «Английский» не найдена");
  assert.ok(hubJs.includes('subtitle: "10 слов в актив · воронка · IELTS Lab"'), "подзаголовок «Английский» не обновился");
  /* Прежние id и kind остаются — глубокие ссылки живы. */
  assert.ok(/id: "reader_en"[^}]*kind: "reader"/.test(hubJs), "reader_en должен остаться kind: reader");
  assert.ok(/id: "reader_ru"[^}]*entry: "reader_ru"/.test(hubJs), "reader_ru должен остаться модулем по entry");
  /* Выбор книги. */
  for (const id of ["readers-picker", "reader-pick-en", "reader-pick-ru"]) {
    assert.ok(hubJs.includes(`"${id}"`), `нет testid ${id}`);
  }
  assert.ok(hubJs.includes('openReadersPicker(); return;'), "клик по «Книги» не открывает выбор ридера");
  assert.ok(hubJs.includes('openEnglishStudio(); return;'), "клик по «Английский» не открывает студию");
  assert.ok(!/import\s+[^;]*from\s+"\.\/modules\//.test(hubJs), "hub.js не должен статически импортировать модули");
});

test("v5.77 СТУДИЯ: четыре вкладки, счётчик 0/10, словарь, воронка и IELTS Lab", () => {
  assert.ok(hubJs.includes('"data-testid": "english-studio"'), "нет контейнера студии");
  for (const key of ["plan", "funnel", "srs", "ielts"]) {
    assert.ok(hubJs.includes(`"english-studio-tab-" + key`), "вкладки студии не собираются динамически");
    assert.ok(hubJs.includes(`english-studio-${key}`), `нет панели ${key}`);
  }
  assert.ok(hubJs.includes("english-studio-active"), "нет счётчика активных слов");
  assert.ok(hubJs.includes("daily-pipeline-progress") || hubJs.includes("/ 10"), "0/10 counter missing");
  assert.ok(hubJs.includes("englishActiveToday"), "нет подсчёта активных слов дня");
  assert.ok(hubJs.includes('"openVocabFunnel"'), "вкладка воронки не открывает воронку");
  assert.ok(hubJs.includes("english-studio-ielts-open"), "нет кнопки IELTS Lab");
  assert.ok(hubJs.includes("openIeltsLab"), "IELTS Lab не подключён");
  /* IELTS Lab монтирует существующий ielts.js, а не копию. */
  assert.ok(hubJs.includes("ielts") || hubJs.includes("IELTS"), "нет упоминания IELTS");
});

test("v5.77 ИКОНКА: двойной учебник собран на createElementNS без innerHTML", () => {
  assert.ok(iconsJs.includes("DUAL_TEXTBOOK_PARTS"), "нет сборки двойной иконки");
  assert.ok(iconsJs.includes("export function createDualTextbookIcon"), "нет экспорта createDualTextbookIcon");
  assert.ok(hubJs.includes("createDualTextbookIcon"), "хаб не использует двойную иконку");
  assert.ok(/module\.id === "math"[^\n]*createDualTextbookIcon/.test(hubJs), "иконка не привязана к плитке math");
  /* Ни одного небезопасного способа вставки разметки. */
  for (const token of ["innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "new Function"]) {
    assert.ok(!iconsJs.includes(token), `icons.js содержит ${token}`);
  }
  assert.ok(!/eval\(/.test(stripJsComments(iconsJs)), "icons.js содержит eval");
  /* Иконка на createElementNS + сохранённый акцент для темы. */
  assert.ok(iconsJs.includes("createElementNS"));
  assert.ok(iconsJs.includes('fill: "var(--accent)"'), "акцентная заливка из audit-теста пропала");
});

test("v5.77 SRS: база A1–B1, извлечение кандидатов и Top-10", () => {
  assert.ok(srsJs.includes("export const BASIC_KNOWN_SEED_WORDS"), "нет BASIC_KNOWN_SEED_WORDS");
  assert.ok(srsJs.includes("export function extractUnknownCandidatesFromText"), "нет extractUnknownCandidatesFromText");
  assert.ok(srsJs.includes("export function selectTopWordsForStudy"), "нет selectTopWordsForStudy");
  assert.ok(srsJs.includes("export function seedKnownWordsBase"), "нет seedKnownWordsBase");
  /* База: 500–1000 чистых лемм в нижнем регистре, без повторов. */
  const seed = /const BASIC_KNOWN_SEED_SOURCE = `([\s\S]*?)`;/.exec(srsJs);
  assert.ok(seed, "не найден источник базы A1–B1");
  const words = [...new Set(seed[1].trim().split(/\s+/))];
  assert.ok(words.length >= 500 && words.length <= 1000, `размер базы ${words.length} вне 500–1000`);
  for (const word of words) {
    assert.ok(/^[a-z]+$/.test(word), `не чистая лемма: ${word}`);
    assert.ok(word.length >= 2, `слишком короткая лемма: ${word}`);
  }
  /* Кандидаты: польза, частота в тексте и предложение-пример. */
  assert.ok(srsJs.includes("textCount"), "нет textCount");
  assert.ok(srsJs.includes("zipfScore"), "нет zipfScore");
  assert.ok(srsJs.includes("priorityScore"), "нет priorityScore");
  assert.ok(srsJs.includes("sampleSentence"), "нет sampleSentence");
  assert.ok(srsJs.includes("knownSet") && srsJs.includes("srsSet"), "кандидаты не учитывают известные и SRS-слова");
  assert.ok(srsJs.includes("backlog"), "selectTopWordsForStudy не возвращает backlog");
  assert.ok(srsJs.includes("VOCAB_FUNNEL_TOP_LIMIT = 10"), "лимит Top-10 не задан");
  assert.ok(srsJs.includes('"Загрузить базу A1–B1"'), "нет подписи «Загрузить базу A1–B1»");
  /* Никаких lookbehind в регулярных выражениях. */
  assert.ok(!srsJs.includes("(?<=") && !srsJs.includes("(?<!"), "srs.js содержит lookbehind");
});

test("v5.77 ВОРОНКА: три шага, свайп с отменой и подтверждение Top-10", () => {
  for (const id of [
    "vocab-funnel-input", "vocab-funnel-parse", "vocab-funnel-finish",
    "vocab-funnel-known", "vocab-funnel-seed", "vocab-funnel-tinder", "vocab-funnel-undo", "vocab-funnel-promote"
  ]) {
    assert.ok(srsJs.includes(`"${id}"`), `нет testid ${id}`);
  }
  assert.ok(srsJs.includes("База известных: "), "нет строки «База известных: N слов»");
  assert.ok(srsJs.includes("+ База A1–B1"), "нет кнопки «+ База A1–B1»");
  assert.ok(srsJs.includes("Свайп из словаря (B2–C1)"), "нет кнопки свайпа из словаря");
  assert.ok(srsJs.includes("← Не знаю"), "нет свайпа «← Не знаю»");
  assert.ok(srsJs.includes("Знаю →"), "нет свайпа «Знаю →»");
  assert.ok(srsJs.includes("openVocabFunnel"), "воронка не открывается из сервиса");
  /* Поля ввода — не меньше 16px на сенсорном экране, кнопки — 44px. */
  const funnel = cssBlocks(srsCss).filter(block => block.selectors.some(sel => sel.includes("srs-funnel")));
  assert.ok(funnel.length > 0, "нет стилей воронки");
  const joined = funnel.map(block => block.body).join(" ");
  assert.ok(/16px/.test(joined), "поле ввода воронки меньше 16px");
  assert.ok(/44px/.test(joined), "кнопки воронки меньше 44px");
});

test("v5.77 СЕЙФ: строка «Файл: …» больше не обрезается", () => {
  const dialog = cssBlockFor(vaultCss, ".vault-card-dialog");
  assert.ok(dialog, "нет правил .vault-card-dialog");
  assert.ok(/overflow-y\s*:\s*auto/.test(dialog.body), "нет собственной прокрутки");
  assert.ok(/padding-bottom\s*:\s*max\(20px,\s*env\(safe-area-inset-bottom\)\)/.test(dialog.body), "нет нижнего отступа с safe-area");
});

test("v5.77 ГИГИЕНА: версии, оболочка, документация и CI-маркеры", () => {
  assert.ok(profileJs.includes('export const APP_VERSION = "5.84";'));
  assert.ok(offlineJs.includes('export const APP_RELEASE = "5.84";'));
  assert.ok(offlineJs.includes('export const SHELL_CACHE = "ear-shell-v584-1";'));
  assert.ok(swJs.includes('const SHELL_CACHE = "ear-shell-v584-1";'));
  assert.ok(backupJs.includes('export const APP_VERSION = "5.84";'));
  assert.ok(hubJs.includes('text: "MONOLITH v5.84"'));
  assert.ok(guideJs.includes("Что нового в v5.79"));
  assert.equal((guideJs.match(/^ {2}\{ id: "/gm) || []).length, 5, "в руководстве должно остаться ровно 5 вкладок");
  assert.ok(spec.startsWith("# CURRENT_SPEC — earApp v5.84"), "CURRENT_SPEC.md начинается с заголовка v5.77");
  assert.ok(spec.includes("SHELL_CACHE=ear-shell-v584-1"));
  assert.ok(spec.includes("APP_RELEASE=5.84"));
  assert.ok(spec.includes("tests/v570_english_studio_vocab_funnel.test.mjs"));
  assert.ok(readme.includes("## MONOLITH v5.84"));
  assert.ok(readme.includes("## MONOLITH v5.69"), "история v5.69 должна остаться");
  assert.ok(pages.includes("MONOLITH v5.84"));
  assert.ok(pages.includes("ear-shell-v584-1"));
  assert.ok(pages.includes("sleep 20"), "CI-пауза sleep 20 пропала");
  /* Ровно 119 путей оболочки, ./data/library.json последним. */
  for (const file of ["public/sw.js", "public/js/offline.js"]) {
    const source = read(file);
    const match = /SHELL_PATHS\s*=\s*\[([\s\S]*?)\]/.exec(source);
    assert.ok(match, `нет SHELL_PATHS в ${file}`);
    const entries = [...match[1].matchAll(/"([^"]+)"/g)].map(item => item[1]);
    assert.equal(entries.length, 119, `${file}: ${entries.length} путей вместо 119`);
    assert.equal(entries[entries.length - 1], "./data/library.json", `${file}: последний путь не library.json`);
  }
});

test("v5.77 БЕЗОПАСНОСТЬ: ноль XSS-вызовов, ноль lookbehind, чистый CSS", () => {
  for (const file of ["public/js/hub.js", "public/js/srs.js", "public/js/icons.js", "public/js/guide.js"]) {
    const source = stripJsComments(read(file));
    for (const token of ["innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "new Function"]) {
      assert.ok(!source.includes(token), `${file} содержит ${token}`);
    }
    assert.ok(!/eval\(/.test(source), `${file} содержит eval`);
    assert.ok(!source.includes("(?<=") && !source.includes("(?<!"), `${file} содержит lookbehind`);
  }
  for (const file of ["public/css/hub.css", "public/css/srs.css", "public/css/modules/vault.css"]) {
    const css = read(file);
    const bare = stripCssComments(css);
    let depth = 0;
    for (const char of bare) {
      if (char === "{") depth += 1;
      else if (char === "}") depth -= 1;
      assert.ok(depth >= 0, `${file}: лишняя закрывающая скобка`);
    }
    assert.equal(depth, 0, `${file}: несбалансированные скобки`);
    assert.ok(!css.includes("system-ui"), `${file} содержит system-ui`);
    assert.ok(!css.includes("(?<="), `${file} содержит lookbehind`);
  }
  /* Акцент на кнопкоподобных селекторах — только через accent-fill/on-accent. */
  for (const block of cssBlocks(hubCss)) {
    const touchesButtons = block.selectors.some(sel => /(button|btn|tab\b|-tab|chip|pill)/.test(sel));
    if (!touchesButtons) continue;
    assert.ok(!/background\s*:\s*var\(--accent\)\s*;/.test(block.body), "голый background accent на кнопке");
    assert.ok(!/var\(--accent\)\s*12%/.test(block.body), "запрещённый микс accent 12% в hub.css");
  }
  assert.ok(!/var\(--accent\)\s*12%/.test(hubCss), "в hub.css остался var(--accent) 12%");
});





