


import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/* v5.69: «Pronunciation Audio & Tabs Fix, Clean Reader Bottom, Meaningful Cloze &
   Prominent Word Tinder». Тест читает только файлы репозитория — без DOM и без
   сетевых модулей, поэтому работает и в частичной сборке. Windows-safe: fileURLToPath. */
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
/* Правила v5.69 дописаны в конец файла — берём последнее совпадение. */
const cssBlockFor = (src, selector) => {
  const found = cssBlocks(src).filter(block => block.selectors.includes(selector));
  return found.length ? found[found.length - 1] : null;
};

const pronunciationCss = read("public/css/modules/pronunciation.css");
const pronunciationJs = read("public/js/modules/pronunciation.js");
const aiTutor = read("public/js/ai_tutor.js");
const readerCss = read("public/css/reader.css");
const appJs = read("public/js/app.js");
const srsJs = read("public/js/srs.js");
const srsCss = read("public/css/srs.css");
const swJs = read("public/sw.js");
const offlineJs = read("public/js/offline.js");

test("v5.69 ПРОИЗНОШЕНИЕ: панель ракурсов не обрезается, вкладки не режутся", () => {
  const strip = cssBlockFor(pronunciationCss, ".pron-studio-sheet-art .pron-view-switch");
  assert.ok(strip, "нужна панель ракурсов .pron-view-switch");
  assert.match(strip.body, /flex\s*:\s*0 0 auto/);
  assert.match(strip.body, /min-height\s*:\s*48px/);
  assert.match(strip.body, /height\s*:\s*auto/);
  assert.match(strip.body, /overflow-x\s*:\s*auto/);
  assert.match(strip.body, /overflow-y\s*:\s*visible/);
  assert.match(strip.body, /padding\s*:\s*4px/);
  const tab = cssBlockFor(pronunciationCss, ".pron-studio-sheet-art .pron-view-tab");
  assert.ok(tab, "нужна вкладка ракурса .pron-view-tab");
  assert.match(tab.body, /min-height\s*:\s*44px/);
  assert.match(tab.body, /line-height\s*:\s*1\.2/);
  assert.match(tab.body, /white-space\s*:\s*nowrap/);
  const tabs = cssBlockFor(pronunciationCss, ".pron-tabs");
  assert.ok(tabs, "нужна полоса .pron-tabs");
  assert.match(tabs.body, /padding-inline\s*:\s*6px/);
  assert.match(tabs.body, /scroll-padding-inline\s*:\s*8px/);
  /* Арт студии отдаёт панели всю высоту, а не режет её пополам. */
  const art = cssBlockFor(pronunciationCss, ".pron-studio-sheet-art");
  assert.ok(art, "нужен контейнер арта студии");
  assert.match(art.body, /overflow\s*:\s*visible/);
  assert.ok(pronunciationJs.includes("revealActiveModeTab"), "активная вкладка должна подкручиваться");
  assert.ok(pronunciationJs.includes('inline: "nearest"'));
  assert.ok(pronunciationJs.includes('block: "nearest"'));
  /* Двойная точка «45 с..» больше не появляется. */
  assert.ok(pronunciationJs.includes('.replace(/[.\\s]+$/, "")') || pronunciationJs.includes('replace(/[.\\s]+$/, "")'));
});

test("v5.69 АУДИО: быстрые модели, thinkingBudget 0, короткие попытки и терминальный статус", () => {
  assert.ok(aiTutor.includes("AUDIO_MODEL_PREFERENCE"));
  const prefStart = aiTutor.indexOf("AUDIO_MODEL_PREFERENCE");
  const prefEnd = aiTutor.indexOf("]);", prefStart);
  const preference = aiTutor.slice(prefStart, prefEnd);
  const flash = preference.indexOf('"gemini-2.5-flash"');
  const lite = preference.indexOf('"gemini-2.5-flash-lite"');
  assert.ok(flash > 0 && lite > flash, "gemini-2.5-flash должен идти раньше flash-lite");
  assert.match(aiTutor, /AUDIO_ATTEMPT_TIMEOUT_MS = 15000/);
  assert.match(aiTutor, /AUDIO_THINKING_BUDGET = 0/);
  assert.ok(aiTutor.includes("thinkingConfig = { thinkingBudget: AUDIO_THINKING_BUDGET }"));
  assert.ok(aiTutor.includes("export function buildAudioLinks"));
  assert.ok(aiTutor.includes("export function orderAudioLinks"));
  assert.ok(aiTutor.includes("audioAttemptTimeout"));
  /* Любая отмена, ошибка или таймаут завершают строку статуса. */
  assert.ok(aiTutor.includes('phase: "cancel"'));
  assert.ok(aiTutor.includes('phase: "fail"'));
  assert.ok(aiTutor.includes("const settle = (phase, reason)"));
  assert.match(aiTutor, /AI_STATUS_MAX_ACTIVE_MS = 60000/);
  assert.ok(aiTutor.includes("Date.now() - started > AI_STATUS_MAX_ACTIVE_MS"));
  /* Таймаут одной попытки не равен всему бюджету запроса. */
  assert.ok(aiTutor.includes("Math.min(attemptLimit, left)"));
});

test("v5.69 РИДЕР: «Слова главы» без наложения и чистый нижний край", () => {
  const tinder = cssBlockFor(readerCss, "#view-reader .reader-chapter-tinder.is-in-flow");
  assert.ok(tinder, "кнопка «Слова главы» должна переезжать в поток");
  assert.match(tinder.body, /position\s*:\s*static/);
  assert.match(tinder.body, /min-height\s*:\s*44px/);
  const scroll = cssBlockFor(readerCss, "#reader-scroll");
  assert.ok(scroll, "нужен #reader-scroll");
  const tail = cssBlocks(readerCss).filter(block => block.selectors.includes("#reader-scroll"));
  assert.ok(tail.some(block => /padding-bottom\s*:\s*max\(30vh,\s*calc\(var\(--nav-h,\s*84px\)\s*\+\s*56px\)\)/.test(block.body)), "нужен запас 30vh над нижней навигацией");
  const nav = cssBlocks(readerCss).filter(block => block.selectors.includes("#view-reader .bottom-nav"));
  assert.ok(nav.length && nav.some(block => /opacity\s*:\s*1/.test(block.body)), "нижняя навигация должна быть непрозрачной");
  assert.ok(nav.some(block => /z-index\s*:\s*45/.test(block.body)), "у нижней навигации должен быть свой z-index");
  assert.ok(appJs.includes("chapterTinderBtn.classList.add(\"is-in-flow\")"));
  /* v5.77 (P0-7): кнопка живёт в отдельной полосе действий, а не прыгает после скролла. */
  assert.ok(appJs.includes('const actionStrip = $("reader-action-strip")'));
  assert.ok(appJs.includes("if (chapterTinderBtn.parentNode !== actionStrip) actionStrip.append(chapterTinderBtn)"));
  /* Прежние мосты v5.58 остаются на месте. */
  assert.ok(appJs.includes('createUiIcon("book_open", 18)'));
  assert.ok(appJs.includes("service.openChapterTinder"));
  assert.ok(appJs.includes("chapterBarLabel(chapter.m4b_title)"));
});

test("v5.69 SRS CLOZE: значение над пропуском, маска и безопасное падение", () => {
  assert.ok(srsJs.includes("export function buildClozeMeaningCue"));
  assert.ok(srsJs.includes("export function hasClozeBlank"));
  assert.ok(srsJs.includes("export function clozeTargetForms"));
  assert.ok(srsJs.includes("export function stripClozeAnswer"));
  assert.ok(srsJs.includes("card.ru"));
  assert.ok(srsJs.includes("card.translation"));
  assert.ok(srsJs.includes("card.meaning"));
  assert.ok(srsJs.includes('cueEl.setAttribute("data-testid","srs-cloze-cue")'));
  assert.ok(srsJs.includes('"Значение: "+prompt.cue'));
  /* Cloze без настоящего пропуска и без значения не показываем. */
  assert.ok(srsJs.includes("hasClozeBlank(cloze.text)"));
  assert.ok(srsJs.includes("hasClozeBlank(masked.text)"));
  assert.ok(srsJs.includes('return {kind:"recognition",text:"",answer:cloze.answer||card.lemma||"",cue:""}'));
  assert.ok(srsJs.includes('const blind=prompt.kind==="cloze"&&!hasClozeBlank(prompt.text)'));
  /* «Авто-усложнение» гасится одним касанием и живёт в localStorage. */
  assert.ok(srsJs.includes('export const SRS_AUTO_DIFFICULTY_LS = "hub_srs_auto_difficulty_v1"'));
  assert.ok(srsJs.includes("export function readAutoDifficultyPref"));
  assert.ok(srsJs.includes("export function writeAutoDifficultyPref"));
  assert.ok(srsJs.includes('autoToggle.setAttribute("data-testid","srs-auto-difficulty")'));
  const cue = cssBlockFor(srsCss, ".srs-cloze-cue");
  assert.ok(cue, "нужен стиль подсказки значения");
  assert.ok(srsCss.includes(".srs-mode-row"));
  assert.ok(srsCss.includes(".srs-auto-toggle"));
  /* Карточка не обрезает верх: столбец стартует сверху и прокручивается. */
  const card = cssBlockFor(srsCss, ".srs-root .srs-study-card");
  assert.ok(card, "нужна карточка .srs-study-card");
  assert.match(card.body, /justify-content\s*:\s*flex-start/);
  assert.match(card.body, /overflow-y\s*:\s*auto/);
  assert.match(card.body, /padding\s*:/);
});

test("v5.69 WORD TINDER: заметная карточка на «Словах» и пул B2–C1", () => {
  assert.ok(srsJs.includes('wordTinder.setAttribute("data-testid","srs-word-tinder-open")'));
  assert.ok(srsJs.includes('"Свайп слов · Знаю / Учить"'));
  assert.ok(srsJs.includes("`База известных: ${knownCount} слов · листайте вправо/влево`"));
  assert.ok(srsJs.includes("export function buildTinderFrequencyCandidates"));
  assert.ok(srsJs.includes("TINDER_ZIPF_MIN"));
  assert.ok(srsJs.includes("TINDER_ZIPF_MAX"));
  /* База известных слов и SRS-слова пропускаются. */
  assert.ok(srsJs.includes("readKnownWords()"));
  assert.ok(srsJs.includes("srsWords: service.cards"));
  assert.ok(srsJs.includes("service.openWordTinder = openWordTinder"));
  /* Свайп-движок и база известных — из v5.58, без дублей. */
  assert.ok(srsJs.includes("addKnownLemmas([item.lemma])"));
  assert.ok(srsJs.includes("removeKnownLemma(last.lemma)"));
  assert.ok(srsJs.includes("chapterMode ? \"Знаю\" : \"Знаю →\""));
  const card = cssBlockFor(srsCss, ".srs-word-tinder");
  assert.ok(card, "нужен стиль карточки Word Tinder");
  assert.match(card.body, /min-height\s*:\s*44px/);
});

test("v5.69 ГИГИЕНА: версии, оболочка, документация и CI-маркеры", () => {
  assert.ok(read("public/js/profile.js").includes('export const APP_VERSION = "5.84";'));
  assert.ok(offlineJs.includes('export const APP_RELEASE = "5.84";'));
  assert.ok(offlineJs.includes('export const SHELL_CACHE = "ear-shell-v584-1";'));
  assert.ok(swJs.includes('const SHELL_CACHE = "ear-shell-v584-1";'));
  assert.ok(read("public/js/backup_usb.js").includes('export const APP_VERSION = "5.84";'));
  assert.ok(read("public/js/hub.js").includes('text: "MONOLITH v5.84"'));
  const guide = read("public/js/guide.js");
  assert.ok(guide.includes("Что нового в v5.69"));
  assert.equal((guide.match(/^ {2}\{ id: "/gm) || []).length, 5, "в руководстве должно остаться ровно 5 вкладок");
  const spec = read("CURRENT_SPEC.md");
  assert.ok(spec.startsWith("# CURRENT_SPEC — earApp v5.84"), "CURRENT_SPEC.md начинается с заголовка v5.69");
  assert.ok(spec.includes("SHELL_CACHE=ear-shell-v584-1"));
  assert.ok(spec.includes("APP_RELEASE=5.84"));
  assert.ok(spec.includes("tests/v569_pronunciation_reader_srs_tinder.test.mjs"));
  const readme = read("README.md");
  assert.ok(readme.includes("## MONOLITH v5.84"));
  assert.equal((readme.match(/^```/gm) || []).length % 2, 0, "код-фенсы в README должны быть парными");
  const pages = read(".github/workflows/pages.yml");
  assert.ok(pages.includes("MONOLITH v5.84"));
  assert.ok(pages.includes("ear-shell-v584-1"));
  assert.ok(pages.includes("sleep 20"));
  /* Оболочка не выросла: те же 119 путей и ./data/library.json последним. */
  for (const source of [swJs, offlineJs]) {
    const block = (source.match(/const SHELL_PATHS = \[[\s\S]*?\];/) || [""])[0];
    const paths = [...block.matchAll(/"([^"]+)"/g)].map(match => match[1]);
    assert.equal(paths.length, 119);
    assert.equal(paths[paths.length - 1], "./data/library.json");
  }
});

test("v5.69 БЕЗОПАСНОСТЬ: ноль XSS-вызовов, ноль lookbehind, чистый CSS", () => {
  const files = ["public/js/app.js", "public/js/ai_tutor.js", "public/js/srs.js", "public/js/modules/pronunciation.js", "public/js/guide.js", "public/sw.js"];
  const unsafe = /\b(?:innerHTML|outerHTML|insertAdjacentHTML|eval|new\s+Function|document\.write)\b/;
  for (const file of files) {
    const source = read(file);
    assert.equal(unsafe.test(source), false, `${file}: небезопасный HTML/eval, включая комментарии`);
    assert.equal(source.includes("(?<="), false, `${file}: regex lookbehind запрещён`);
    assert.equal(source.includes("(?<!"), false, `${file}: regex lookbehind запрещён`);
  }
  for (const file of ["public/css/modules/pronunciation.css", "public/css/reader.css", "public/css/srs.css", "public/css/hub.css"]) {
    const source = stripCssComments(read(file));
    let depth = 0, min = 0;
    for (const char of source) {
      if (char === "{") depth += 1;
      else if (char === "}") { depth -= 1; if (depth < min) min = depth; }
    }
    assert.equal(depth, 0, `${file}: несбалансированные {}`);
    assert.equal(min, 0, `${file}: лишняя закрывающая скобка`);
    assert.equal(source.includes("system-ui"), false, `${file}: сырой system-ui запрещён`);
    for (const block of cssBlocks(source)) {
      const selectors = block.selectors.join(",");
      if (!/button|btn|tab\b|-tab|chip|pill/i.test(selectors)) continue;
      assert.equal(/background(?:-color)?\s*:\s*var\(--accent\)\s*(?:;|$)/m.test(block.body.trim()), false, `${file}: голый background: var(--accent) у ${selectors.slice(0, 60)}`);
    }
  }
  assert.equal(srsCss.includes("var(--accent) 12%"), false);
});





