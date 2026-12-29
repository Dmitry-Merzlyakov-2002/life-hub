


import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync, readdirSync } from "node:fs";

const readSource = path => readFileSync(new URL("../public/" + path, import.meta.url), "utf8");
const readText = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

function stripImports(source) {
  return source.replace(/^import[\s\S]*?from\s+["'][^"']+["'];\s*/gm, "");
}

async function loadPure(path, transform = source => source) {
  const source = transform(stripImports(readSource(path)));
  return import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
}

const memoryStorage = () => {
  const map = new Map();
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: key => { map.delete(key); },
    key: index => Array.from(map.keys())[index] ?? null,
    get length() { return map.size; }
  };
};

let srsModule = null;
const loadSrs = async () => {
  if (!srsModule) srsModule = await loadPure("js/srs.js");
  return srsModule;
};

let storageModule = null;
const loadStorage = async () => {
  if (!storageModule) storageModule = await loadPure("js/storage.js");
  return storageModule;
};

let mergeModule = null;
const loadMerge = async () => {
  if (!mergeModule) mergeModule = await loadPure("js/sync_merge.js");
  return mergeModule;
};

const freqPath = new URL("../public/data/freq_consensus.json", import.meta.url);
const readFreq = () => JSON.parse(readFileSync(freqPath, "utf8"));

test("v5.51 FREQ: freq_consensus.json существует, валиден и компактен", () => {
  const size = statSync(freqPath).size;
  assert.ok(size > 0, "файл не пустой");
  assert.ok(size <= 1300 * 1024, `freq_consensus.json должен быть <= 1300 КБ, сейчас ${size}`);
  const data = readFreq();
  assert.equal(data.version, 2);
  assert.ok(Array.isArray(data.sources) && data.sources.length >= 3, "минимум 3 корпуса");
  assert.equal(data.top500.length, 500);
  assert.equal(data.top1000.length, 1000);
  assert.equal(new Set(data.top500).size, 500, "top500 без дублей");
  assert.equal(new Set(data.top1000).size, 1000, "top1000 без дублей");
  const lemmas = Object.keys(data.words);
  assert.ok(lemmas.length >= 14000, `нужно >= 14000 лемм, сейчас ${lemmas.length}`);
  for (const lemma of lemmas.slice(0, 4000)) {
    assert.match(lemma, /^[a-z][a-z'-]{0,39}$/, `лемма «${lemma}» должна быть строчной латиницей`);
    const tuple = data.words[lemma];
    assert.ok(Array.isArray(tuple) && tuple.length === 4, `кортеж «${lemma}» из 4 чисел`);
    assert.ok(tuple[0] > 0, `rank «${lemma}» больше нуля`);
  }
  assert.ok(data.words.the && data.words.the[0] === 1, "the — первое слово консенсуса");
  for (const lemma of data.top500) assert.ok(data.words[lemma], `top500 «${lemma}» есть в words`);
});

test("v5.51 EXTRACT: знакомое, словоизменение и точный контекст", async () => {
  const srs = await loadSrs();
  const freq = readFreq();
  const text = "The team mitigated the risk after the audit. It is ubiquitous in modern offices.";
  const open = srs.extractUnknownWordsFromText(text, { freqData: freq });
  const lemmas = open.map(item => item.lemma);
  assert.ok(lemmas.includes("mitigate"), "mitigate найден без базы знаний");
  assert.ok(!lemmas.includes("mitigated"), "митигейтед приводится к лемме");
  assert.ok(lemmas.includes("ubiquitous"));
  assert.ok(!lemmas.includes("is"), "короткие служебные слова не попадают");
  assert.ok(!lemmas.includes("it"), "it отсекается как слишком короткое");

  const known = new Set(["mitigate", "the", "team", "after", "risk", "audit"]);
  const filtered = srs.extractUnknownWordsFromText(text, { knownSet: known, freqData: freq }).map(item => item.lemma);
  assert.ok(!filtered.includes("mitigate"), "известная лемма исключена");
  assert.ok(!filtered.includes("mitigated"), "известная словоформа excluded");

  const srsSet = new Set(["ubiquitous"]);
  const withSrs = srs.extractUnknownWordsFromText(text, { knownSet: known, srsSet, freqData: freq }).map(item => item.lemma);
  assert.ok(!withSrs.includes("ubiquitous"), "слово из SRS не попадает в разбор");

  const exact = srs.extractUnknownWordsFromText(text, { freqData: freq }).find(item => item.lemma === "audit");
  assert.ok(exact, "audit есть в кандидатах");
  assert.equal(exact.sentence, "The team mitigated the risk after the audit.", "контекст — точное предложение");
  assert.ok(exact.sentence.length <= 220);
  assert.equal(exact.occurrences, 1);
  const parts = srs.splitForHighlight(exact.sentence, exact.surface);
  assert.ok(parts.some(part => part.hit), "подсветка находит слово");
  assert.equal(parts.filter(part => part.hit).map(part => part.text.toLowerCase()).join(""), "audit");
});

test("v5.51 EXTRACT: консенсус NGSL/AWL/среднечастотное выше редкого", async () => {
  const srs = await loadSrs();
  const freq = readFreq();
  const significant = freq.words.significant;
  assert.ok(significant, "significant есть в консенсусе");
  const awlWord = ["significant", "hypothesis", "framework", "constrain", "notion"].find(word => {
    const tuple = freq.words[word];
    return tuple && tuple[0] >= 501 && tuple[0] <= 6000 && (tuple[3] & 2);
  });
  assert.ok(awlWord, "нужно среднечастотное AWL-слово в консенсусе");
  const text = `The ${awlWord} matters here. Scientists measure the zyxquorum threshold too.`;
  const items = srs.extractUnknownWordsFromText(text, { freqData: freq });
  const strong = items.find(item => item.lemma === awlWord);
  assert.ok(strong, "сильное слово найдено");
  assert.ok(strong.rank >= 501 && strong.rank <= 6000, "среднечастотный диапазон");
  assert.ok(strong.corpusCount >= 2, "подтверждено несколькими корпусами");
  assert.equal(strong.flags & 2, 2, "флаг AWL/NAWL выставлен");
  const rare = items.find(item => item.lemma === "zyxquorum");
  assert.ok(rare, "неизвестное слово найдено");
  assert.equal(rare.rank, 0, "вне корпусов ранг отсутствует");
  assert.equal(srs.consensusBadge(rare), "Редкое");
  assert.ok(strong.score > rare.score, "полезное слово строго выше редкого");
  assert.ok(srs.consensusBadge(strong).startsWith("Топ-"));
  assert.match(srs.consensusBadge(strong), /AWL/, "бейдж показывает AWL");
});

test("v5.51 CALIBRATION: applyFrequencyCalibration добавляет 500 и не удаляет ручное", async () => {
  const storage = await loadStorage();
  const store = memoryStorage();
  storage.addKnownLemmas(["mitigate", "exacerbate"], store);
  const freq = readFreq();
  const after = storage.applyFrequencyCalibration(freq.top500, 500, store);
  assert.equal(after.calibratedCount, 500);
  assert.ok(after.lemmas.includes("mitigate"), "ручная отметка сохранилась");
  assert.ok(after.lemmas.includes("exacerbate"), "вторая ручная отметка сохранилась");
  for (const lemma of freq.top500) assert.ok(after.lemmas.includes(lemma), `калибровка добавила «${lemma}»`);
  assert.ok(after.lemmas.length >= 502, "добавлено ещё минимум 500 слов");
  const again = storage.applyFrequencyCalibration(freq.top500, 500, store);
  assert.equal(again.calibratedCount, 1000, "повторная калибровка прирастает, а не перезаписывает");
  assert.equal(again.lemmas.length, after.lemmas.length, "повтор не создаёт дублей");
  storage.removeKnownLemma("mitigate", store);
  assert.ok(!storage.readKnownWords(store).lemmas.includes("mitigate"), "ручное удаление работает");
});

test("v5.51 QUEUE: pickTopUnknownForStudy берёт 10 самых полезных, очередь помнит контекст", async () => {
  const storage = await loadStorage();
  const store = memoryStorage();
  const incoming = [];
  for (let i = 0; i < 14; i += 1) {
    incoming.push({
      lemma: "word" + String.fromCharCode(97 + i),
      surface: "Word" + String.fromCharCode(97 + i),
      sentence: `A short clear sentence number ${i}.`,
      occurrences: i % 3 === 0 ? 3 : 1,
      rank: 1000 + i * 700,
      zipf: 4,
      corpusCount: 3,
      flags: 1,
      cefr: "B1",
      score: 10 + i,
      addedAt: 1000 + i
    });
  }
  const state = storage.upsertUnknownQueueItems(incoming, store);
  assert.equal(state.items.length, 14, "все слова в очереди");
  const top = storage.pickTopUnknownForStudy(state, 10);
  assert.equal(top.length, 10);
  const scores = top.map(item => item.score);
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a), "сортировка по полезности");
  const short = storage.pickTopUnknownForStudy({ items: state.items }, 5);
  assert.equal(short.length, 5);
  const merged = storage.upsertUnknownQueueItems([{ lemma: "worda", sentence: "A much longer and clearer sentence for the same word.", occurrences: 9, score: 99 }], store);
  const wordA = merged.items.find(item => item.lemma === "worda");
  assert.equal(wordA.occurrences, 9, "большее число вхождений побеждает");
  assert.match(wordA.sentence, /much longer and clearer/, "более ясное предложение сохраняется");
  const cleaned = storage.removeUnknownQueueLemmas(["worda", "wordb"], store);
  assert.ok(!cleaned.items.some(item => item.lemma === "worda" || item.lemma === "wordb"), "удаление из очереди");
  assert.equal(storage.readUnknownQueue(store).items.length, cleaned.items.length, "очередь сохранена в хранилище");
});

test("v5.51 SRS BRIDGE: очередь убирает переведённые слова, карточка получает EN–EN, EN–RU и контекст", async () => {
  const srs = readSource("js/srs.js");
  const storage = await loadStorage();
  const store = memoryStorage();
  storage.upsertUnknownQueueItems([
    { lemma: "mitigate", surface: "mitigated", sentence: "The team mitigated the risk after the audit.", occurrences: 1, rank: 6313, corpusCount: 2, score: 48 },
    { lemma: "ubiquitous", surface: "ubiquitous", sentence: "It is ubiquitous in modern offices.", occurrences: 1, rank: 9000, corpusCount: 3, score: 40 }
  ], store);
  const picked = storage.pickTopUnknownForStudy(storage.readUnknownQueue(store), 10);
  assert.equal(picked.length, 2);
  const promo = srs.slice(srs.indexOf("async function promote("), srs.indexOf("/* ---------- Клавиатура ---------- */"));
  assert.match(promo, /app\.dictionary\.lookupWord\(item\.lemma,\s*\{\s*includeRu:\s*true,\s*includeExt:\s*false\s*\}\)/, "перевод берётся из словаря приложения");
  for (const needle of ["en_def", "en:", "ru:", "translation:", "example: item.sentence", "context: item.sentence", "\"Из текста\""]) {
    assert.ok(promo.includes(needle), `карточка SRS заполняет ${needle}`);
  }
  assert.match(promo, /removeUnknownQueueLemmas\(added\)/, "переведённые слова уходят из очереди");
  assert.match(promo, /app\.dictionary\.saveCard\(record\)/, "карточка сохраняется в SRS");
  assert.match(promo, /Добавлено в Слова \(SRS\)/, "спокойный тост");
  assert.match(promo, /srs_summary/, "после перевода уходит синхронизация SRS");
  const after = storage.removeUnknownQueueLemmas(["mitigate"], store);
  assert.deepEqual(after.items.map(item => item.lemma), ["ubiquitous"], "осталось только непереведённое слово");
});

test("v5.51 SYNC: vocab_triage объединяет знакомое по union и чистит очередь", async () => {
  const merge = await loadMerge();
  const cloud = readSource("js/cloud_sync.js");
  assert.match(cloud, /"vocab_triage"/);
  assert.match(cloud, /vocab_triage:\s*\[\s*"known",\s*"queue",\s*"updatedAt",\s*"deviceId"\s*\]/);
  const local = {
    known: { lemmas: ["alpha", "beta"], calibratedCount: 500, updatedAt: 10 },
    queue: { items: [ { lemma: "gamma", occurrences: 1, sentence: "short", score: 10 }, { lemma: "alpha", occurrences: 2, sentence: "dup", score: 5 } ] },
    updatedAt: 10
  };
  const remote = {
    known: { lemmas: ["beta", "delta"], calibratedCount: 1000, updatedAt: 20 },
    queue: { items: [ { lemma: "gamma", occurrences: 3, sentence: "a much longer and clearer sentence", score: 8 }, { lemma: "epsilon", occurrences: 1, sentence: "e", score: 30 } ] },
    updatedAt: 20
  };
  const merged = merge.mergeVocabTriage(local, remote, 30);
  assert.deepEqual(merged.known.lemmas, ["alpha", "beta", "delta"], "знакомые слова объединены и не теряются");
  assert.equal(merged.known.calibratedCount, 1000, "калибровка берёт максимум");
  const lemmas = merged.queue.items.map(item => item.lemma).sort();
  assert.deepEqual(lemmas, ["epsilon", "gamma"], "из очереди убрано знакомое, дубли слиты");
  const gamma = merged.queue.items.find(item => item.lemma === "gamma");
  assert.equal(gamma.occurrences, 3, "побеждает большее число вхождений");
  assert.match(gamma.sentence, /much longer and clearer/, "побеждает более ясное предложение");
  assert.equal(merged.updatedAt, 30);
  const merged2 = merge.mergeSyncPayload("vocab_triage", local, remote, 40);
  assert.ok(merged2.known.lemmas.includes("delta"), "mergeSyncPayload знает секцию");
});

test("v5.51 CHECKOUT: мобильный диалог «На кассе» переопределяет UA-умолчания", () => {
  const css = readSource("css/modules/vault.css");
  const js = readSource("js/modules/vault.js");
  const block = css.slice(css.indexOf("v5.51"));
  assert.ok(block.length > 0, "блок v5.51 в vault.css есть");
  for (const needle of ["max-width: none", "max-height: none", "100dvw", "100dvh", "grid-template-rows: auto minmax(0, 1fr) auto", "box-sizing: border-box"]) {
    assert.ok(block.includes(needle), `vault.css: ${needle}`);
  }
  assert.match(block, /min\(100%,\s*420px\)/, "карточка скана ограничена 420px");
  assert.match(block, /max-height:\s*150px/, "высота SVG ограничена");
  assert.match(block, /aspect-ratio:\s*1\s*\/\s*1/, "QR держит квадрат");
  assert.match(block, /font-variant-numeric:\s*tabular-nums/, "номер карты табличными цифрами");
  assert.match(block, /min-height:\s*44px/, "кнопки не меньше 44px");
  assert.match(js, /preserveAspectRatio/, "SVG-штрихкод с preserveAspectRatio");
  assert.match(js, /vault-scan-plate/);
  assert.match(js, /vault-checkout-close/);
  assert.doesNotMatch(js, /dialog\.addEventListener\("click"[^\n]*dialog\.close/, "клик по фону не закрывает чек-аут");
  assert.match(js, /vault-cashier-caption/, "подпись wake-lock сохранена");
  assert.match(js, /Экран не гаснет/, "текст подписи сохранён");
});

test("v5.51 SHELL: 119 путей, library.json последним, без новых JS/CSS", () => {
  const sw = readSource("sw.js");
  const offline = readSource("js/offline.js");
  for (const source of [sw, offline]) {
    const block = (source.match(/const SHELL_PATHS = \[[\s\S]*?\];/) || [""])[0];
    assert.equal(block.split('"./').length - 1, 119);
    assert.match(block, /\.\/data\/library\.json"\s*\n\];/);
    assert.ok(!block.includes("freq_consensus"), "freq_consensus не в SHELL_PATHS");
  }
  const packs = readSource("js/packs.js");
  assert.match(packs, /freqConsensus:\s*"\.\/data\/freq_consensus\.json"/);
  assert.match(packs, /export async function loadFreqConsensus/);
  assert.match(packs, /PACK_FILES\.freqConsensus/, "файл в наборе офлайн-пакетов");
  const cssFiles = new Set(readdirSync(new URL("../public/css", import.meta.url), { recursive: true }).filter(name => String(name).endsWith(".css")).map(name => String(name).replace(/\\/g, "/")));
  for (const name of ["srs.css", "modules/vault.css"]) assert.ok(cssFiles.has(name), `${name} на месте`);
});

test("v5.51 GUARDS: Zero-XSS, CSS-баланс, accent-fill, lookbehind и версии", () => {
  const files = [
    "js/srs.js", "js/storage.js", "js/packs.js", "js/cloud_sync.js", "js/sync_merge.js", "js/hub.js",
    "js/profile.js", "js/offline.js", "js/backup_usb.js", "js/guide.js", "js/modules/vault.js", "sw.js"
  ];
  for (const path of files) {
    const source = readSource(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/[^\n]*/g, "$1");
    assert.doesNotMatch(source, /\b(?:innerHTML|outerHTML|insertAdjacentHTML|eval|new\s+Function)\b/, `${path}: Zero-XSS`);
    assert.doesNotMatch(source, /(?<=\(\?<=)|\(\?<[=!]/, `${path}: без lookbehind`);
  }
  for (const path of ["css/srs.css", "css/modules/vault.css", "css/dictionary.css"]) {
    const css = readSource(path);
    assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, `${path}: баланс скобок`);
    assert.ok(!css.includes("system-ui"), `${path}: без system-ui`);
    assert.doesNotMatch(css, /(?:button|btn|tab|-tab|chip|pill)[^{}{\n]*\{[^{}]*background(?:-color)?:\s*var\(--accent\)\s*;/i, `${path}: accent-fill`);
    assert.doesNotMatch(css, /accent-contrast/, `${path}: без accent-contrast`);
  }
  const profile = readSource("js/profile.js");
  const version = /APP_VERSION = "([^"]+)"/.exec(profile)[1];
  const offline = readSource("js/offline.js");
  const shell = /SHELL_CACHE = "([^"]+)"/.exec(offline)[1];
  assert.ok(profile.includes(`APP_VERSION = "${version}"`));
  assert.ok(offline.includes(`APP_RELEASE = "${version}"`));
  assert.ok(offline.includes(`SHELL_CACHE = "${shell}"`));
  assert.ok(readSource("sw.js").includes(`SHELL_CACHE = "${shell}"`));
  assert.ok(readSource("js/backup_usb.js").includes(`APP_VERSION = "${version}"`));
  assert.ok(readSource("js/hub.js").includes(`MONOLITH v${version}`));
  const guide = readSource("js/guide.js");
  for (const needle of ["v5.9", "v5.49", "v5.51", "v5.52", "CC0", "CREDITS", "Адаптивное повторение"]) assert.ok(guide.includes(needle), `guide.js: ${needle}`);
  const spec = readText("CURRENT_SPEC.md");
  assert.ok(spec.startsWith(`# CURRENT_SPEC — earApp v${version}`));
  assert.ok(spec.includes(`SHELL_CACHE=${shell}`));
  assert.ok(spec.includes(`APP_RELEASE=${version}`));
  assert.ok(spec.includes("(119 путей)"));
  const workflow = readText(".github/workflows/pages.yml");
  assert.ok(workflow.includes(shell));
  assert.ok(workflow.includes(`APP_VERSION = "${version}"`));
  assert.ok(workflow.includes(`MONOLITH v${version}`));
});



