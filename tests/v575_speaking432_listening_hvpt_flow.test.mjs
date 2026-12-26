
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

/* v5.76: Speaking 4/3/2 Studio, Listening Decoding, HVPT multi-voice и
   Reader Paced Flow. Чистые ядра поднимаются на временных заглушках, поэтому
   тест работает и в частичной сборке. Windows-safe: fileURLToPath/pathToFileURL,
   без new URL(...).pathname. */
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

const PACK_EXPORTS = [
  "PACK_FILES", "loadPackJson", "loadPackAudioUrl", "normalizePart2Bank", "part2Categories",
  "pickPart2Topics", "randomPart2Topic", "filterMarkers", "markerFunctions", "formulasFor",
  "FORMULA_SECTIONS", "collocationsFor", "tatoebaFor", "checkSpellingAnswer", "listeningClips",
  "listeningAudioPath", "checkSelfCorrectionAnswer", "registerUpgradePool", "upgradePosLabel",
  "buildUpgradeRound", "checkUpgradeAnswer"
];
const PACK_STUB = PACK_EXPORTS.map(name => `export const ${name} = ${name === "PACK_FILES" ? "{}" : "() => null"};`).join("\n");

async function importIelts() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "ear575-ielts-"));
  try {
    writeFileSync(path.join(dir, "packs.js"), PACK_STUB, "utf8");
    const target = path.join(dir, "ielts.js");
    writeFileSync(target, read("public/js/ielts.js"), "utf8");
    return await import(pathToFileURL(target).href);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const PRON_DATA_EXPORTS = [
  "PRONUNCIATION_PHONEMES", "PRONUNCIATION_TOP14", "PRONUNCIATION_FILTERS", "phonemesForFilter",
  "nextPhoneme", "renderVocalTractSvg", "renderMirrorMouthSvg", "renderPositionMapSvg",
  "renderPhonemeViews", "selectUkAudioUrl", "dictionaryApiUrl", "uniquePronunciationWords",
  "airflowRuFor", "PRONUNCIATION_AIRFLOW_RU", "L1_RUSSIAN_TRAPS"
];
const PRON_DATA_STUB = PRON_DATA_EXPORTS.map(name => {
  const arrays = ["PRONUNCIATION_PHONEMES", "PRONUNCIATION_TOP14", "PRONUNCIATION_FILTERS", "L1_RUSSIAN_TRAPS"];
  return `export const ${name} = ${arrays.includes(name) ? "[]" : "() => null"};`;
}).join("\n");

async function importPronunciation() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "ear575-pron-"));
  try {
    mkdirSync(path.join(dir, "modules"), { recursive: true });
    writeFileSync(path.join(dir, "backup_registry.js"), "export const registerBackupProvider = () => {};", "utf8");
    writeFileSync(path.join(dir, "playback_controller.js"), "export const playback = { claimFocus() {} };", "utf8");
    writeFileSync(path.join(dir, "ui_icons.js"), "export const createUiIcon = () => null;\nexport const createUiArrowSvg = () => null;", "utf8");
    writeFileSync(path.join(dir, "packs.js"), [
      "export const PACK_FILES = {};",
      "export const loadPackJson = () => null;",
      "export const loadPackAudioUrl = () => null;",
      "export const resolvePronClip = () => null;",
      "export const findPronClipByText = () => null;",
      "export const findPronClipInSound = () => null;"
    ].join("\n"), "utf8");
    writeFileSync(path.join(dir, "modules", "pronunciation_data.js"), PRON_DATA_STUB, "utf8");
    const target = path.join(dir, "modules", "pronunciation.js");
    writeFileSync(target, read("public/js/modules/pronunciation.js"), "utf8");
    return await import(pathToFileURL(target).href);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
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
const wordCount = text => (String(text).match(/[A-Za-z][A-Za-z'’-]*/g) || []).length;

test("v5.76 SPEAKING 4/3/2: пресеты 120/90/60 и консолидация 240/180/120, недельные сеты с transferPrompt", async () => {
  const mod = await importIelts();
  assert.deepEqual(mod.speaking432Rounds("quick"), [120, 90, 60]);
  assert.deepEqual(mod.speaking432Rounds("classic"), [240, 180, 120]);
  assert.equal(mod.SPEAKING_432_PLAN_SECONDS, 120);
  assert.equal(mod.SPEAKING_432_LS, "hub_speaking_432_v1");
  assert.equal(mod.SPEAKING_432_WEEKLY_SETS.length, 7);
  for (const set of mod.SPEAKING_432_WEEKLY_SETS) {
    assert.ok(["Part 1", "Part 3"].includes(set.part), set.part);
    assert.ok(set.questions.length >= 2, "нет двух вопросов в сете");
    assert.ok(set.transferPrompt && /Tomorrow/i.test(set.transferPrompt), "нет переноса на следующий день");
  }
  const set = mod.weeklySpeakingSet("2026-12-26");
  assert.equal(set, mod.SPEAKING_432_WEEKLY_SETS[mod.SPEAKING_432_WEEKLY_SETS.indexOf(set)]);
  assert.ok(set.transferPrompt.length > 20);
});

test("v5.76 SPEAKING: WPM и длинные паузы считаются объективно, микро-фидбек не больше трёх", async () => {
  const mod = await importIelts();
  const text = "one two three four five six seven eight nine ten";
  const metrics = mod.computeSpeakingFluency({ text, seconds: 60, pauses: [1300, 500, 2000] });
  assert.equal(metrics.wordCount, wordCount(text));
  assert.equal(metrics.wpm, wordCount(text));
  assert.equal(metrics.longPauseCount, 2);
  assert.equal(metrics.longPausesPerMin, 2);
  const slow = mod.computeSpeakingFluency({ words: 30, seconds: 120, pauses: [1500, 1500, 1500, 1500] });
  assert.equal(slow.wpm, 15);
  assert.equal(slow.longPausesPerMin, 2);
  const noisy = "alpha alpha alpha beta beta beta gamma gamma gamma delta delta delta";
  const feedback = mod.buildSpeakingMicroFeedback(noisy, { limit: 3 });
  assert.ok(feedback.length > 0 && feedback.length <= 3, `микро-фидбек ${feedback.length}`);
  assert.ok(feedback.every(item => item.message && !/band|балл|оценк/i.test(item.message)), "в фидбеке появилась оценка");
  assert.deepEqual(mod.buildSpeakingMicroFeedback("This is a clean short answer.", { limit: 3 }), []);
  await withStorage(async map => {
    for (let i = 0; i < 45; i += 1) mod.saveSpeaking432Session({ date: `2026-01-${String((i % 28) + 1).padStart(2, "0")}`, avgWpm: 90 + i }, globalThis.localStorage);
    const stored = JSON.parse(map.get("hub_speaking_432_v1"));
    assert.equal(stored.length, mod.SPEAKING_432_SESSION_CAP);
    assert.equal(mod.readSpeaking432Sessions(globalThis.localStorage).length, mod.SPEAKING_432_SESSION_CAP);
  });
});

test("v5.76 LISTENING: classifyDictationDiff делит сцепки, слабые формы, пропуски, орфографию и другие слова", async () => {
  const mod = await importIelts();
  assert.equal(typeof mod.classifyDictationDiff, "function");
  const types = diffs => diffs.map(item => item.type);
  assert.ok(types(mod.classifyDictationDiff("I want to go", "I wanna go")).includes("linking"));
  assert.ok(types(mod.classifyDictationDiff("I have been there", "I has been there")).includes("weak_form"));
  assert.ok(types(mod.classifyDictationDiff("the cat sat", "the sat")).includes("deletion"));
  assert.ok(types(mod.classifyDictationDiff("environment", "enviroment")).includes("spelling"));
  assert.ok(types(mod.classifyDictationDiff("cat", "dog")).includes("unknown_word"));
  assert.equal(mod.levenshteinDistance("environment", "enviroment"), 1);
  assert.equal(mod.levenshteinDistance("sat", "sit"), 1);
  assert.ok(mod.DICTATION_BANK.length >= 5, "мало фраз для диктанта");
  assert.ok(mod.DICTATION_WEAK_FORMS.includes("to") && mod.DICTATION_WEAK_FORMS.includes("been"));
  const source = read("public/js/ielts.js");
  assert.ok(!source.includes("(?<=") && !source.includes("(?<!"), "в ielts.js есть lookbehind");
});

test("v5.76 HVPT: ротация голосов, темп 0.94–1.12 и held-out тестовый голос; слабые контрасты первыми", async () => {
  const pron = await importPronunciation();
  const voices = [
    { name: "Emma", lang: "en-GB", voiceURI: "gb-f" },
    { name: "Daniel", lang: "en-US", voiceURI: "us-m" },
    { name: "Karen", lang: "en-AU", voiceURI: "au-f" },
    { name: "George", lang: "en-GB", voiceURI: "gb-m" },
    { name: "Sonia", lang: "en-GB", voiceURI: "gb-f2" }
  ];
  const profile = pron.selectHvptVoiceProfile({ voices, contrastId: "th-s", trialIndex: 0 });
  assert.ok(profile && profile.voice, "профиль голоса не выбран");
  assert.ok(profile.lang.startsWith("en-"), profile.lang);
  const rotation = new Set();
  for (let i = 0; i < profile.poolSize; i += 1) {
    const item = pron.selectHvptVoiceProfile({ voices, contrastId: "th-s", trialIndex: i });
    rotation.add(item.voiceURI);
    assert.ok(item.rate >= 0.94 && item.rate <= 1.12, `темп ${item.rate}`);
  }
  assert.equal(rotation.size, profile.poolSize, "голоса не ротируются");
  const held = pron.selectHvptVoiceProfile({ voices, contrastId: "th-s", trialIndex: 4, heldOut: true });
  assert.equal(held.heldOut, true);
  assert.equal(held.voiceURI, "gb-f2", "held-out голос не отдельный");
  assert.equal(pron.selectHvptVoiceProfile({ voices: [], contrastId: "x", trialIndex: 0 }), null);
  const contrasts = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.deepEqual(pron.prioritizeWeakContrasts(contrasts, { a: { errorRate: 0.2 }, b: { errorRate: 0.8 } }).map(item => item.id), ["b", "a", "c"]);
  assert.deepEqual(pron.prioritizeWeakContrasts(contrasts, [{ id: "a", attempts: 10, errors: 1 }, { id: "c", attempts: 10, errors: 6 }]).map(item => item.id), ["c", "a", "b"]);
  assert.ok(pron.PROSODY_DRILLS[0].text.includes("↗") && pron.PROSODY_DRILLS[0].text.includes("↘"));
  assert.ok(/[A-Z]{2,}/.test(pron.PROSODY_DRILLS[0].text), "нет капсом ударных слогов");
});

test("v5.76 UI: экраны и маркеры Speaking 4/3/2, Listening Decoding, Prosody и Reader Flow", () => {
  const ielts = read("public/js/ielts.js");
  assert.ok(ielts.includes('"speaking-432-studio"'));
  assert.ok(ielts.includes('"listening-decode-drill"'));
  assert.ok(ielts.includes('"listening-play-once"'));
  assert.ok(ielts.includes('"listening-script"'));
  assert.ok(ielts.includes("SPEAKING_432_PRESET_LIST"));
  assert.ok(ielts.includes("buildSpeakingMicroFeedback(st.text, { limit: 3 })"));
  assert.ok(ielts.includes("computeSpeakingFluency"));
  assert.ok(ielts.includes("hub_speaking_432_v1"));
  assert.ok(ielts.includes("transferPrompt"));
  const pron = read("public/js/modules/pronunciation.js");
  assert.ok(pron.includes('"pron-prosody-drill"'));
  assert.ok(pron.includes("Эталон → Повтор (Shadow) → Сравнить"));
  assert.ok(pron.includes("selectHvptVoiceProfile"));
  const app = read("public/js/app.js");
  assert.ok(app.includes('"reader-flow-toggle"'));
  assert.ok(app.includes('"reader-flow-count"'));
  assert.ok(app.includes("Флажков:"));
  assert.ok(app.includes("extractUnknownCandidatesFromText"));
  assert.ok(app.includes("selectTopWordsForStudy(candidates, { limit: 5 })"));
  assert.ok(app.includes("queueMicrotask(paintFlow)"));
  const apiAt = app.indexOf("const api = {");
  assert.ok(apiAt > 0, "в app.js нет const api");
  assert.equal(app.slice(0, apiAt).includes("api."), false, "синхронный api. до объявления const api");
  const hub = read("public/js/hub.js");
  assert.ok(hub.includes('"english-speaking-432"'));
  assert.ok(hub.includes('"english-listening-decode"'));
});

test("v5.76 CI: 119 SHELL_PATHS, Zero-XSS и комментарии, 0 lookbehind, CSS, версия 5.76", () => {
  const pages = read(".github/workflows/pages.yml");
  assert.ok(pages.includes('APP_VERSION = "5.76"'), "CI не проверяет APP_VERSION 5.76");
  assert.ok(pages.includes("MONOLITH v5.76"), "CI не проверяет MONOLITH v5.76");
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
  const hubJs = read("public/js/hub.js");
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
  const hubCss = read("public/css/hub.css");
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
  assert.equal(read("public/js/profile.js").includes('APP_VERSION = "5.76"'), true);
  assert.equal(read("public/js/offline.js").includes('SHELL_CACHE = "ear-shell-v576-1"'), true);
  assert.equal(read("public/sw.js").includes('SHELL_CACHE = "ear-shell-v576-1"'), true);
  assert.equal(read("public/js/backup_usb.js").includes('APP_VERSION = "5.76"'), true);
  assert.ok(read("public/js/hub.js").includes('text: "MONOLITH v5.76"'));
  assert.ok(read("CURRENT_SPEC.md").startsWith("# CURRENT_SPEC — earApp v5.76"));
  assert.ok(read("README.md").includes("## MONOLITH v5.76"));
  assert.equal((read("README.md").match(/^```/gm) || []).length % 2, 0, "непарные fences в README");
  assert.ok(read("public/js/guide.js").includes("v5.76"));
  assert.equal((read("public/js/guide.js").match(/^  \{ id: "/gm) || []).length, 5, "в guide.js не 5 вкладок");
});


