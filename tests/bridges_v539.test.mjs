import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import {
  TOP14_RU_IPA_TOKENS,
  extractTopRuPhonemesFromIpa,
  buildPronunciationBridgePayload
} from "../public/js/packs.js";
import { PRONUNCIATION_PHONEMES } from "../public/js/modules/pronunciation_data.js";
import { readPronPreload } from "../public/js/modules/pronunciation.js";
import {
  HABIT_HIGHLIGHT_LS,
  findEnglishHabitCandidate
} from "../public/js/modules/habits.js";

const root = new URL("../", import.meta.url);
const read = path => readFile(new URL(path, root), "utf8");

class MemoryStorage {
  constructor(values = {}) { this.values = new Map(Object.entries(values)); }
  getItem(key) { return this.values.has(key) ? this.values.get(key) : null; }
  setItem(key, value) { this.values.set(key, String(value)); }
  removeItem(key) { this.values.delete(key); }
}

const ids = (ipa, options) => extractTopRuPhonemesFromIpa(ipa, options).map(item => item.id);

test("Top-14 token table covers exactly every topRu pronunciation phoneme", () => {
  const topRu = PRONUNCIATION_PHONEMES.filter(item => item.topRu === true).map(item => item.id).sort();
  assert.equal(topRu.length, 14);
  assert.deepEqual(Object.keys(TOP14_RU_IPA_TOKENS).sort(), topRu);
  for (const key of Object.keys(TOP14_RU_IPA_TOKENS)) {
    assert.ok(Array.isArray(TOP14_RU_IPA_TOKENS[key]) && TOP14_RU_IPA_TOKENS[key].length > 0, key);
  }
});

test("IPA extraction strips marks and spaces, then finds unique sounds in appearance order", () => {
  assert.deepEqual(ids("/θɪŋk/"), ["th_voiceless", "ih", "ng"]);
  assert.deepEqual(ids("/ˈwɛðər/"), ["w", "th_voiced", "schwa", "r"]);
  assert.deepEqual(ids("/θriː/"), ["th_voiceless", "r", "ii"]);
  assert.deepEqual(ids("/tʃɜːtʃ/"), ["tch", "er"]);
  assert.deepEqual(ids("/dʒʌdʒ/"), ["dzh"]);
  assert.deepEqual(ids("/ˈæpl/"), ["ae"]);
  assert.deepEqual(ids("/hɑːt/"), ["h"]);
  assert.deepEqual(ids("/væn/"), ["v", "ae"]);
});

test("IPA extraction respects max, invalid input, and the five-item default", () => {
  assert.deepEqual(ids("/θðwvrŋhæ/"), ["th_voiceless", "th_voiced", "w", "v", "r"]);
  assert.deepEqual(ids("/θðwvrŋhæ/", { max: 2 }), ["th_voiceless", "th_voiced"]);
  assert.deepEqual(ids("/θðwvrŋhæ/", { max: 0 }), []);
  assert.deepEqual(ids("/ˈˌ.[]/"), []);
  assert.deepEqual(ids(""), []);
  assert.deepEqual(ids(null), []);
  assert.deepEqual(extractTopRuPhonemesFromIpa("/θ/")[0], { id: "th_voiceless", ipa: "/θ/", label: "/θ/" });
});

test("bridge payload trims fields and only opens a sheet with a real phoneme", () => {
  const plain = buildPronunciationBridgePayload({ word: "  think  ", ipa: " /θɪŋk/ ", openSheet: true });
  assert.equal(plain.text, "think");
  assert.equal(plain.ipa, "/θɪŋk/");
  assert.equal(plain.phonemeId, "");
  assert.equal(plain.openSheet, false);
  assert.equal(plain.mode, "diag");
  assert.equal(typeof plain.at, "number");

  const sound = buildPronunciationBridgePayload({ word: "think", ipa: "/θɪŋk/", phonemeId: "th_voiceless", openSheet: true });
  assert.equal(sound.openSheet, true);
  assert.equal(sound.mode, "sound");
});

test("preload round-trips new deep links and still parses legacy v5.7 payloads", () => {
  const now = 1_700_000_000_000;
  const storage = new MemoryStorage();
  const payload = buildPronunciationBridgePayload({ word: "think", ipa: "/θɪŋk/", phonemeId: "th_voiceless", openSheet: true });
  payload.at = now;
  storage.setItem("hub_pronunciation_preload_v1", JSON.stringify(payload));
  assert.deepEqual(readPronPreload(storage, now + 1000), {
    text: "think", ipa: "/θɪŋk/", audio: null,
    phonemeId: "th_voiceless", openSheet: true, mode: "sound"
  });

  const legacy = new MemoryStorage({
    hub_pronunciation_preload_v1: JSON.stringify({ text: "read", ipa: "/riːd/", audio: { start_ms: 1, end_ms: 2 }, at: now })
  });
  assert.deepEqual(readPronPreload(legacy, now + 1000), {
    text: "read", ipa: "/riːd/", audio: { start_ms: 1, end_ms: 2 }
  });
  assert.equal(legacy.getItem("hub_pronunciation_preload_v1"), null);

  const stale = new MemoryStorage({
    hub_pronunciation_preload_v1: JSON.stringify({ text: "old", ipa: "", audio: null, at: now - 11 * 60 * 1000 })
  });
  assert.equal(readPronPreload(stale, now), null);
});

test("habit candidate prioritizes a reader habit, then the English-name fallback", () => {
  const habits = [
    { id: "named", name: "Английские слова", schedule: { type: "daily" }, goal: 1 },
    { id: "reading", name: "Тихий вечер", schedule: { type: "daily" }, goal: 1, autoEvent: "reader" }
  ];
  assert.deepEqual(findEnglishHabitCandidate(habits, {}, "2026-12-23"), { id: "reading", name: "Тихий вечер", count: 0, goal: 1 });
  assert.deepEqual(findEnglishHabitCandidate(habits, { named: { "2026-12-23": 1 }, reading: { "2026-12-23": 1 } }, "2026-12-23"), null);
  assert.deepEqual(findEnglishHabitCandidate([habits[0]], {}, "2026-12-23"), { id: "named", name: "Английские слова", count: 0, goal: 1 });
});

test("habit candidate excludes archived, unscheduled, completed, and unrelated habits", () => {
  const today = "2026-12-23";
  const habits = [
    { id: "archived", name: "English reading", archived: true, schedule: { type: "daily" }, goal: 1 },
    { id: "off", name: "English words", schedule: { type: "weekdays", days: [1] }, goal: 1 },
    { id: "done", name: "English SRS", schedule: { type: "daily" }, goal: 2 },
    { id: "other", name: "Прогулка", schedule: { type: "daily" }, goal: 1 }
  ];
  assert.equal(findEnglishHabitCandidate(habits, { done: { [today]: 2 } }, today), null);
  assert.equal(findEnglishHabitCandidate(habits.slice(0, 1), {}, today), null);
  assert.equal(findEnglishHabitCandidate(habits.slice(1, 2), {}, today), null);
});

test("Book EN and Translator expose the same bridge contract", async () => {
  const dictionary = await read("public/js/dictionary.js");
  const translator = await read("public/js/modules/translator.js");
  for (const source of [dictionary, translator]) {
    assert.match(source, /pron-bridge-row/);
    assert.match(source, /pron-bridge-chip/);
    assert.match(source, /pron-bridge-link/);
    assert.match(source, /Разобрать звуки →/);
    assert.match(source, /buildPronunciationBridgePayload/);
    assert.match(source, /openSheet: true/);
    assert.match(source, /extractTopRuPhonemesFromIpa/);
    assert.match(source, /hub:open-module/);
  }
  assert.match(dictionary, /bottom-sheet-word/);
  assert.match(dictionary, /sheet\.close\(\)/);
  assert.match(dictionary, /entryDOM\(/);
  assert.match(dictionary, /metaBadges\(/);
  assert.match(translator, /renderEntry\(/);
  assert.doesNotMatch(translator, /renderReverse[\s\S]{0,500}pronunciationBridge/);
});

test("Pronunciation keeps deep-link options and focuses the dictionary word", async () => {
  const source = await read("public/js/modules/pronunciation.js");
  assert.match(source, /hasOwnProperty\.call\(data, "phonemeId"\)/);
  assert.match(source, /out\.openSheet = data\.openSheet/);
  assert.match(source, /function openPhonemeSheet\(phoneme, opts = \{\}\)/);
  assert.match(source, /Из словаря: /);
  assert.match(source, /launchOptions/);
  assert.match(source, /mode = "sound"/);
  assert.match(source, /word: focusWord \|\| phoneme\.anchorWord/);
});

test("SRS offers only a lazy, manual habit transition", async () => {
  const source = await read("public/js/srs.js");
  assert.match(source, /async function mountHabitBridgeSlot\(container\)/);
  assert.match(source, /import\("\.\/modules\/habits\.js"\)/);
  assert.match(source, /Перейти к привычке/);
  assert.match(source, /hub:open-module/);
  assert.match(source, /plan\.state==="done"&&done>0/);
  assert.doesNotMatch(source, /applyHabitActivity/);
  assert.doesNotMatch(source, /hub_habits_db/);
  assert.doesNotMatch(source, /from\s*["']\.\/modules\/habits\.js["']/);
});

test("Hub forwards launch options without static module imports or the guarded word", async () => {
  const source = await read("public/js/hub.js");
  assert.equal(source.toLowerCase().includes("soon"), false);
  assert.doesNotMatch(source, /from\s+["']\.\/modules\//);
  assert.match(source, /launchOptions: options/);
  for (const key of ["tab", "phonemeId", "word", "ipa", "openSheet", "highlightHabitId"]) {
    assert.match(source, new RegExp("detail\\." + key));
  }
  assert.match(source, /moduleHost\.hidden = false/);
});

test("habit icon picker contracts and highlight storage remain intact", async () => {
  const source = await read("public/js/modules/habits.js");
  assert.equal(HABIT_HIGHLIGHT_LS, "hub_habits_highlight_v1");
  assert.match(source, /habits-icon-search/);
  assert.match(source, /habit-icon-cat-/);
  assert.match(source, /export (?:async )?function applyHabitActivity/);
  assert.match(source, /HABIT_AUTO_EVENTS/);
  assert.match(source, /habit-bridge-highlight/);
  assert.match(source, /60 \* 1000/);
  assert.match(source, /2200/);
});

test("modified CSS is balanced and preserves button accent and system-font guards", async () => {
  const paths = [
    "public/css/dictionary.css", "public/css/modules/translator.css",
    "public/css/modules/pronunciation.css", "public/css/srs.css", "public/css/modules/habits.css"
  ];
  for (const path of paths) {
    const source = await read(path);
    const clean = source.replace(/\/\*[\s\S]*?\*\//g, "");
    let depth = 0;
    for (const char of clean) {
      if (char === "{") depth += 1;
      else if (char === "}") depth -= 1;
      assert.ok(depth >= 0, path + " closes an extra brace");
    }
    assert.equal(depth, 0, path + " has unbalanced braces");
    assert.doesNotMatch(clean, /system-ui/);
    const rule = /([^{}]+)\{([^{}]*)\}/g;
    for (const match of clean.matchAll(rule)) {
      const selector = match[1].trim();
      const body = match[2];
      if (!/(button|btn|tab|chip|pill)/i.test(selector)) continue;
      assert.doesNotMatch(body, /background(?:-color)?\s*:\s*var\(--accent\)\s*;/i, selector);
    }
  }
  const pron = await read("public/css/modules/pronunciation.css");
  assert.match(pron, /\.pron-tabs\s*\{[^}]*justify-content:\s*flex-start/);
  assert.match(pron, /\.pron-tabs\s*\{[^}]*scroll-padding-inline:\s*6px/);
  const tab = pron.match(/\.pron-tab\s*\{([^}]*)\}/)?.[1] || "";
  assert.match(tab, /flex:\s*0 0 auto/);
  assert.match(tab, /white-space:\s*nowrap/);
  assert.match(tab, /padding:\s*6px 12px/);
  assert.match(tab, /min-height:\s*4[0-9]px/);
});

test("modified JavaScript remains zero-XSS and dictionary/SRS startup stays lean", async () => {
  const scripts = [
    "public/js/packs.js", "public/js/dictionary.js", "public/js/modules/translator.js",
    "public/js/modules/pronunciation.js", "public/js/srs.js", "public/js/modules/habits.js", "public/js/hub.js"
  ];
  for (const path of scripts) {
    const source = await read(path);
    for (const forbidden of ["innerHTML", "outerHTML", "insertAdjacentHTML", "eval(", "new Function", "document.write"]) {
      assert.equal(source.includes(forbidden), false, path + " contains " + forbidden);
    }
  }
  const dictionary = await read("public/js/dictionary.js");
  const srs = await read("public/js/srs.js");
  for (const source of [dictionary, srs]) {
    assert.doesNotMatch(source, /from\s*["']\.\/modules\/pronunciation\.js["']/);
    assert.doesNotMatch(source, /from\s*["']\.\/modules\/habits\.js["']/);
  }
});
