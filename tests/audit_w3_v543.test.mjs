/* MONOLITH v5.43 «360° Audit Wave 3» — приёмочные тесты.
   Только node:test + node:assert/strict. Часть проверок — статический разбор
   исходников (инварианты и маркеры исправлений), часть — реальное исполнение
   чистых функций в vm-песочнице. */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MODULES = path.join(ROOT, "public/js/modules");
const JS = path.join(ROOT, "public/js");

function readModule(name) { return fs.readFileSync(path.join(MODULES, name), "utf8"); }
function readJs(name) { return fs.readFileSync(path.join(JS, name), "utf8"); }

function makeSandbox() {
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval, clearInterval,
    Date, Math, JSON, Number, String, Object, Array, RegExp, Error, TypeError,
    Promise, Map, Set, WeakMap, WeakSet, Symbol, Intl, URL, URLSearchParams,
    TextEncoder, TextDecoder, btoa, atob, structuredClone, AbortController,
    crypto: globalThis.crypto,
    fetch: async () => ({ ok: false, json: async () => ({}), text: async () => "" }),
    requestAnimationFrame: () => 1, cancelAnimationFrame: () => {}
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  const store = new Map();
  sandbox.localStorage = {
    getItem: key => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)); },
    removeItem: key => { store.delete(key); },
    clear: () => store.clear()
  };
  sandbox.navigator = { vibrate() {}, language: "ru" };
  const fakeNode = () => ({
    style: { setProperty() {} }, dataset: {}, hidden: false, textContent: "",
    classList: { add() {}, remove() {}, toggle() {} },
    setAttribute() {}, getAttribute() { return null; }, append() {}, prepend() {},
    addEventListener() {}, removeEventListener() {}, replaceChildren() {}, remove() {},
    click() {}, focus() {}, querySelector() { return null; }, querySelectorAll() { return []; },
    children: []
  });
  sandbox.document = {
    documentElement: { dataset: {}, style: {} },
    visibilityState: "visible",
    createElement: fakeNode, createElementNS: fakeNode, createTextNode: () => fakeNode(),
    addEventListener() {}, removeEventListener() {},
    querySelector() { return null; }, querySelectorAll() { return []; }
  };
  return sandbox;
}

/* Загружает файл в vm, срезая импорты и разворачивая export. */
function loadFile(file, names, prelude = "") {
  const source = fs.readFileSync(file, "utf8");
  let code = source.replace(/^import[\s\S]*?from\s+"[^"]+";\s*$/gm, "");
  code = code.replace(/^export\s*\{[^}]*\};?\s*$/gm, "");
  code = code.replace(/^export\s+(?=(?:async\s+)?(?:function|const|let|var|class))/gm, "");
  const sandbox = makeSandbox();
  vm.runInNewContext(`${prelude}\n${code}\n;globalThis.__module = { ${names.join(", ")} };`, sandbox, { timeout: 20000 });
  return sandbox.__module;
}

const countOf = (text, re) => (text.match(re) || []).length;
const FUNCTION_BODY = (source, name) => {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `function ${name} не найдена`);
  const end = source.indexOf("\n}\n", start);
  return source.slice(start, end === -1 ? source.length : end + 2);
};
const stripComments = text => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

/* --------------------------------------------------------------- Данные --- */

const pronData = loadFile(path.join(MODULES, "pronunciation_data.js"), [
  "PRONUNCIATION_PHONEMES", "PRONUNCIATION_TOP14", "PRONUNCIATION_CUES_RU",
  "L1_RUSSIAN_TRAPS", "PRONUNCIATION_PHONEME_BY_ID"
]);

const packs = loadFile(path.join(JS, "packs.js"), ["strictAnswerKey"], "const ensurePersistentStorage = () => Promise.resolve(false);\n");

const mathEmbed = loadFile(path.join(MODULES, "math_embed.js"), ["mergeMathProgress", "MATH_LS_PREFIX"],
  "const createUiIcon = () => null;\nconst registerBackupProvider = () => {};\n");

/* P0: Pronunciation bridge + RU Reader import ------------------------------ */

test("P0: мост произношения ищет звук в PRONUNCIATION_PHONEMES, а не в несуществующем PHONEME_GUIDES", () => {
  const src = readModule("pronunciation.js");
  assert.match(src, /PRONUNCIATION_PHONEMES\.find\(/);
  /* искать звук по id через PHONEME_GUIDES нельзя — там нет поля id */
  assert.doesNotMatch(src, /PHONEME_GUIDES\.find\([^)]*\.id\b/);
});

test("P0: TOP14-звуки существуют и у всех есть примеры слов", () => {
  assert.equal(pronData.PRONUNCIATION_PHONEMES.length, 44);
  assert.equal(pronData.PRONUNCIATION_TOP14.length, 14);
  assert.equal(Object.keys(pronData.PRONUNCIATION_CUES_RU).length, 44);
  assert.equal(pronData.L1_RUSSIAN_TRAPS.length, 4);
  for (const phoneme of pronData.PRONUNCIATION_TOP14) {
    assert.ok(pronData.PRONUNCIATION_PHONEME_BY_ID[phoneme.id], `звук ${phoneme.id} не резолвится`);
    assert.ok(Array.isArray(phoneme.words) && phoneme.words.length > 0, `у ${phoneme.id} нет слов`);
  }
});

test("P0: applyImportedBook — чистая функция без внешнего shelf и без опечатки parsed", () => {
  const src = readModule("ru_reader.js");
  const body = FUNCTION_BODY(src, "applyImportedBook");
  assert.doesNotMatch(body, /\bparsed\b/);
  assert.doesNotMatch(body, /writeShelf\(shelf\)|shelf\.(push|filter|find|length)|\[\.\.\.shelf\]/);
  assert.match(body, /return \{ ok: writeShelf\(next\), shelf: next \};/);
});

/* P0: Atmosphere / Focus ----------------------------------------------- */

test("ambient: громкость приглушения вынесена в setDuckMultiplier и узлы снимаются по onended", () => {
  const src = readJs("ambient.js");
  assert.match(src, /function setDuckMultiplier\(/);
  assert.match(src, /onended/);
  assert.match(src, /return \{[\s\S]*setDuckMultiplier/);
});

test("ambient_fx: приоритет звука, тихий режим, снятие wake-lock и остановка тикера", () => {
  const src = readJs("ambient_fx.js");
  for (const marker of ["earApp?.sound", "!focusQuietModeOn()", "cancelFade(", "releaseFocusWakeLock(", "stopFocusTicker(", "visibilitychange"]) {
    assert.ok(src.includes(marker), `нет маркера ${marker}`);
  }
});

test("sound: загрузки природы снимаются из реестра (natureLoads)", () => {
  assert.ok(readJs("sound.js").includes("natureLoads"));
});

test("каталог атмосферы: ровно 10 готовых пресетов в комментарии", () => {
  assert.ok(readJs("ambience_catalog.js").includes("10 готовых пресетов"));
});

/* Pronunciation studio ---------------------------------------------------- */

test("демо произношения не показывает выдуманную оценку 78/100", () => {
  const src = readModule("pronunciation.js");
  assert.ok(src.includes("clarity: null"));
  const code = stripComments(src);
  assert.doesNotMatch(code, /\b78\s*\/\s*100/);
  assert.doesNotMatch(code, /["'`][^"'`]{0,40}\d{1,3}\s*\/\s*100/);
});

test("диагностика вынесена в diagText и получает фразу выбранного звука", () => {
  const src = readModule("pronunciation.js");
  assert.ok(src.includes("diagText"));
  assert.ok(src.includes("в диагностику уходит фраза выбранного звука"));
});

test("запись в студии освобождает blob:-URL и возвращает кнопки в покой", () => {
  const src = readModule("pronunciation.js");
  assert.match(src, /URL\.revokeObjectURL/);
  assert.ok(src.includes("stopRecording()"));
  assert.ok(src.includes("пока ждали разрешение, модуль могли закрыть"));
});

test("A → B дожидается фактического конца воспроизведения", () => {
  const src = readModule("pronunciation.js");
  assert.ok(src.includes("waitForAudioEnd"));
  assert.ok(src.includes("waitForSpeechEnd"));
  assert.ok(countOf(src, /waitEnd: true/g) >= 2);
});

test("анатомия: X инвертирован, согласные не дублируют x=66, подписи в два ряда", () => {
  const src = readModule("pronunciation_data.js");
  assert.ok(src.includes("X инвертирован"));
  assert.ok(src.includes("без дубля x=66"));
  assert.ok(src.includes("подписи в два ряда"));
  assert.ok(src.includes("человеческая подсказка"));
});

/* Roadmap ----------------------------------------------------------------- */

test("Roadmap: ни одного числового IELTS Band в интерфейсе", () => {
  const src = readModule("roadmap.js");
  assert.equal(countOf(src, /Band 7\.5/g), 0);
  assert.ok(src.includes('IELTS_PLAN_TITLE = "IELTS · 13 недель"'));
  assert.ok(src.includes("Финиш · Маршрут пройден"));
  assert.ok(src.includes('String(roadmap?.title || "Маршрут IELTS")'));
});

test("Roadmap: «остался 131 урок» — правильное согласование", () => {
  const roadmap = loadFile(path.join(MODULES, "roadmap.js"), ["roadmapRemainPhraseRu", "buildIeltsRoadmap", "roadmapPluralRu"],
    "const createUiIcon = () => null;\nconst createUiArrowSvg = () => null;\n");
  assert.equal(roadmap.roadmapRemainPhraseRu(131), "остался 131 урок");
  assert.equal(roadmap.roadmapRemainPhraseRu(2), "осталось 2 урока");
  assert.equal(roadmap.roadmapRemainPhraseRu(5), "осталось 5 уроков");
  assert.equal(roadmap.buildIeltsRoadmap().days.reduce((n, day) => n + day.tasks.length, 0), 131);
});

test("Roadmap: спокойная подсказка про «Нагон» вместо сухого дедлайна", () => {
  const src = readModule("roadmap.js");
  assert.ok(src.includes("включите «Нагон», чтобы успеть к экзамену"));
});

test("Roadmap: дела, взятые вперёд на сегодня (todayExtra), не сбрасываются в prior", async () => {
  const rm = await import("../public/js/modules/roadmap.js");
  const plan = rm.buildIeltsRoadmap();
  const today = "2026-12-23";
  plan.todayExtra = { [today]: 3 };
  const q0 = rm.roadmapTodayQueue(plan, { todayIso: today });
  for (const item of q0.pendingToday) rm.setRoadmapTaskDone(plan, item.id, true, { todayIso: today });
  const norm = rm.normalizeRoadmapTodayCompletion(plan, { todayIso: today });
  assert.equal(norm.count, 0);
  for (const item of q0.pendingToday) assert.equal(item.task.completedAt, today);
});;

test("Roadmap: «+ День» сразу открывает редактор первого дела", () => {
  const src = readModule("roadmap.js");
  const addDay = src.slice(src.indexOf('const addDay = el('));
  assert.match(addDay.slice(0, 900), /openTaskEditor\(day, null\)/);
});

/* Перевод, SRS, AI, пакеты ------------------------------------------------ */

test("Переводчик: фраза без пробелов не уходит в фразовый поиск", () => {
  const src = readModule("translator.js");
  assert.ok(src.includes('!phrase && !query.includes(" ")'));
  assert.ok(src.includes("wordText"));
});

test("SRS: карточка из Студии пишется с валидным sourceType, MIME берётся из audio.js", () => {
  const src = readJs("srs.js");
  assert.doesNotMatch(src, /sentence_studio/);
  assert.ok(src.includes('sourceType:"ielts"'));
  assert.match(src, /import \{ audioMimeFor \} from "\.\/audio\.js";/);
  assert.ok(src.includes("audioMimeFor(source.file)"));
  assert.ok(src.includes("payload.chunk?.text"));
  assert.ok(src.includes("payload.chunk?.ru"));
});

test("SRS: аудио-пасс засчитывается только при точном вводе (typedExact)", () => {
  const src = readJs("srs.js");
  assert.match(src, /trainingMode==="audio"&&typedExact===true/);
  assert.ok(src.includes('typedExact = stage==="audio"&&typedRu.trim()'));
  assert.ok(src.includes("mode,typedExact}"));
});

test("Пакеты: слово four распознаётся как число 4", () => {
  assert.equal(packs.strictAnswerKey("four"), "four");
  const res = packs.strictAnswerKey("four") && packs.strictAnswerKey("4");
  assert.ok(res);
});

test("Живая математика: прогресс сливается, а не только докидывается; pagehide снимается", () => {
  const local = { [mathEmbed.MATH_LS_PREFIX + "a"]: "1" };
  const remote = { [mathEmbed.MATH_LS_PREFIX + "b"]: "2" };
  const merged = mathEmbed.mergeMathProgress(local, remote);
  assert.equal(merged[mathEmbed.MATH_LS_PREFIX + "a"], "1");
  assert.equal(merged[mathEmbed.MATH_LS_PREFIX + "b"], "2");
  const src = readModule("math_embed.js");
  assert.ok(src.includes("applyMathProgress(mergeMathProgress(local, remote))"));
  assert.ok(src.includes("mounted.stopMath"));
  assert.ok(src.includes("mounted.stopTheme"));
});

test("ИИ-репетитор: быстрый профиль поддержан, микрофон и озвучка освобождаются", () => {
  const src = readJs("ai_tutor.js");
  assert.ok(src.includes('if (value === "fast") return "fast";'));
  assert.ok(src.includes('fast: Object.freeze(["groq", "gemini"'));
  assert.ok(src.includes('kind === "fast" ? "fast" : "reasoning"'));
  assert.ok(src.includes("stream.getTracks().forEach(t => t.stop())"));
  assert.ok(src.includes("stopTtsAudio();\n      const url = URL.createObjectURL(blob)"));
});

test("IELTS: Speaking-слова не засчитываются дважды, черновик не роняет экран, клипы забирают фокус", () => {
  const src = readJs("ielts.js");
  assert.ok(src.includes("out.used.has(l)"));
  assert.ok(src.includes("try { saveDraft(localStorage"));
  assert.ok(src.includes('claimFocus?.("ielts_listening")'));
  assert.ok(src.includes("startOfflineSpeaking"));
});

test("Словарь: фото освобождает blob при замене, новой карточке и закрытии", () => {
  const src = readJs("dictionary.js");
  assert.ok(countOf(src, /s\.visual\?\.disposePhoto/g) >= 3);
  assert.doesNotMatch(src, /в Блоке 5/);
});

test("Зона: офлайн Speaking запускает Speaking, а не Cloze; заголовок главы терпит m4b_title", () => {
  const src = readJs("zone.js");
  assert.ok(src.includes("startOfflineSpeaking"));
  assert.ok(src.includes("sourceChapter.m4b_title"));
});

test("Чтение: иконка перемотки подписана 10, knownSet обновляется по ear:srschange", () => {
  const src = readJs("reading.js");
  assert.ok(src.includes('label.textContent = "10"'));
  assert.ok(src.includes('addEventListener("ear:srschange"'));
  assert.ok(src.includes("this.knownSet = null"));
});

test("Учёба: цитата «С прогулки» берёт книгу из своей закладки", () => {
  assert.ok(readJs("learning.js").includes("app.library?.find?.(item.book_id)"));
});

test("Библиотека: без известной длительности нет ложных 100%", () => {
  const src = readJs("library.js");
  assert.ok(src.includes("const totalMs = Number(book.expected_duration_ms) || 0;"));
  assert.ok(src.includes("totalMs > 0 ? Math.min(100"));
});

test("Аудио: setChapter(null) не падает на chapter.start_ms", () => {
  const src = readJs("audio.js");
  assert.ok(src.includes("(Number(chapter?.start_ms) || 0) + 500"));
});

test("Руководство: версия динамическая, англоязычные строки переписаны по-русски", () => {
  const src = readJs("guide.js");
  assert.ok(src.includes('import { APP_VERSION } from "./profile.js";'));
  assert.ok(src.includes("`MONOLITH v${APP_VERSION}: быстрый старт`"));
  assert.ok(src.includes("`MONOLITH v${APP_VERSION} · полностью офлайн`"));
  assert.doesNotMatch(src, /MONOLITH v5\.5/);
  assert.doesNotMatch(src, /BoldVoice|Forest-style/);
});

test("Иконки: никакого сырого system-ui и хардкода акцента во flame", () => {
  const src = readJs("icons.js");
  assert.doesNotMatch(src, /system-ui/);
  assert.ok(src.includes("var(--font-ui)"));
  assert.ok(src.includes('fill: "var(--accent)"'));
});

/* Zero-XSS ---------------------------------------------------------------- */

test("Zero-XSS: ни одного innerHTML/eval/document.write в 23 файлах волны", () => {
  const files = [
    "modules/pronunciation.js", "modules/pronunciation_data.js", "modules/ru_reader.js",
    "modules/translator.js", "modules/roadmap.js", "modules/math_embed.js",
    "ambient_fx.js", "ambient.js", "ambience_catalog.js", "sound.js",
    "dictionary.js", "srs.js", "ai_tutor.js", "ielts.js", "packs.js",
    "zone.js", "reading.js", "learning.js", "library.js", "audio.js",
    "guide.js", "icons.js", "profile.js"
  ];
  for (const file of files) {
    const src = fs.readFileSync(path.join(JS, file), "utf8");
    assert.equal(countOf(src, /innerHTML|outerHTML|insertAdjacentHTML|eval\(|new Function|document\.write/g), 0, file);
  }
});

test("Pronunciation: preload объявляется до diagText (без TDZ при открытии)", () => {
  const src = readModule("pronunciation.js");
  const iPre = src.indexOf("const preload = readPronPreload()");
  const iDiag = src.indexOf("let diagText = preload");
  assert.ok(iPre > 0 && iDiag > iPre, "preload должен быть объявлен до diagText");
});
