/* v4.2 MONOLITH: модуль «🎙️ Произношение» — тренажёр английского произношения.
   Три режима: диагностика текста, прицельная тренировка звука, слова из SRS.
   Запись через MediaRecorder + локальный анализ интонации через Web Audio API,
   слуховой разбор — мультимодальный Gemini Audio (BYOK) по реальной записи; Azure Speech в v4.4 не подключён,
   Чистое ядро (PHONEME_GUIDES, extractPitchContour, buildPronunciationPrompt,
   parsePronunciationFeedback) не трогает DOM. Разметка — только createElement/createElementNS. */

import { registerBackupProvider } from "../backup_registry.js";
import { playback } from "../playback_controller.js";
import { createUiIcon, createUiArrowSvg } from "../ui_icons.js";
import { PACK_FILES, loadPackJson, loadPackAudioUrl, resolvePronClip, findPronClipByText, findPronClipInSound } from "../packs.js";
import {
  PRONUNCIATION_PHONEMES, PRONUNCIATION_TOP14, PRONUNCIATION_FILTERS,
  phonemesForFilter, nextPhoneme, renderVocalTractSvg, renderMirrorMouthSvg,
  renderPositionMapSvg, renderPhonemeViews, selectUkAudioUrl,
  dictionaryApiUrl, uniquePronunciationWords, airflowRuFor, PRONUNCIATION_AIRFLOW_RU
} from "./pronunciation_data.js";

export {
  PRONUNCIATION_PHONEMES, PRONUNCIATION_TOP14, PRONUNCIATION_FILTERS,
  phonemesForFilter, renderVocalTractSvg, renderMirrorMouthSvg, renderPositionMapSvg,
  renderPhonemeViews, selectUkAudioUrl,
  dictionaryApiUrl, uniquePronunciationWords, airflowRuFor, PRONUNCIATION_AIRFLOW_RU
};

/* v5.1: студийные эталоны Kokoro (bf_emma / bm_george) из public/audio/pronunciation; чистые резолверы — для unit-тестов. */
export { resolvePronClip, findPronClipByText, findPronClipInSound };
/* Клип для воспроизведения или null (тогда вызывающий берёт системный TTS / Gemini audio). */
export function pronClipFor(manifest, text, { soundId = "" } = {}) {
  return (soundId ? findPronClipInSound(manifest, soundId, text) : null) || findPronClipByText(manifest, text);
}

export const PRON_PREFS_LS = "hub_pronunciation_prefs_v1";
export const PRON_PROGRESS_LS = "hub_pronunciation_progress_v1";
export const PRON_BACKUP_ID = "pronunciation";
export const PRON_BACKUP_TYPE = "hub_pronunciation_backup";
export const PRON_ACCENTS = Object.freeze([
  { id: "rp", label: "British RP" },
  { id: "ga", label: "General American" }
]);
export const PRON_MODES = Object.freeze([
  { id: "diag", label: "Диагностика" },
  { id: "sound", label: "Звуки" },
  { id: "srs", label: "Слова SRS" },
  { id: "ear", label: "Слух · 60 с" }
]);

/* ---------- v5.7: 60-секундная слепая тренировка минимальных пар (офлайн, студийный пакет Kokoro) ---------- */
export const BLIND_PAIR_SECONDS = 60;
export const BLIND_PAIR_CONTRASTS = Object.freeze([
  { id: "th-s", ipa: "/θ/ — /s/", pairs: [["think", "sink"], ["thick", "sick"], ["thank", "sank"], ["mouth", "mouse"]] },
  { id: "dh-z", ipa: "/ð/ — /z/", pairs: [["breathe", "breeze"], ["clothe", "close"], ["teethe", "tease"], ["seethe", "seize"]] },
  { id: "i-ii", ipa: "/ɪ/ — /iː/", pairs: [["ship", "sheep"], ["sit", "seat"], ["live", "leave"], ["bit", "beat"]] },
  { id: "w-v", ipa: "/w/ — /v/", pairs: [["wine", "vine"], ["west", "vest"], ["wet", "vet"], ["worse", "verse"]] },
  { id: "ng-nk", ipa: "/ŋ/ — /ŋk/", pairs: [["sing", "sink"], ["rang", "rank"], ["wing", "wink"], ["bang", "bank"]] }
]);
const pickIndex = (rng, n) => Math.min(n - 1, Math.floor((Number(rng()) || 0) * n));
/* Один раунд: слово звучит вслепую, показаны оба варианта. */
export function buildBlindPairRound(rng = Math.random, { contrastId = "", exclude = "" } = {}) {
  const pool = BLIND_PAIR_CONTRASTS.filter(c => !contrastId || c.id === contrastId);
  const contrast = pool[pickIndex(rng, pool.length)];
  let pair = contrast.pairs[pickIndex(rng, contrast.pairs.length)];
  for (let guard = 0; guard < 8 && exclude && pair.join("|") === exclude; guard++) pair = contrast.pairs[pickIndex(rng, contrast.pairs.length)];
  const targetIndex = (Number(rng()) || 0) >= 0.5 ? 1 : 0;
  const flip = (Number(rng()) || 0) >= 0.5;
  const options = flip ? [pair[1], pair[0]] : [pair[0], pair[1]];
  return { contrastId: contrast.id, ipa: contrast.ipa, pair: [...pair], pairKey: pair.join("|"), target: pair[targetIndex], options };
}
export function checkBlindPair(round, choice) {
  return Boolean(round) && String(choice || "").toLowerCase() === String(round.target).toLowerCase();
}
/* Раунды идут по кругу через все пять контрастов, чтобы минута охватывала разные звуки. */
export function buildBlindPairSession(rng = Math.random, count = 10) {
  const out = []; let last = "";
  for (let i = 0; i < count; i++) {
    const contrastId = BLIND_PAIR_CONTRASTS[i % BLIND_PAIR_CONTRASTS.length].id;
    const round = buildBlindPairRound(rng, { contrastId, exclude: last });
    last = round.pairKey; out.push(round);
  }
  return out;
}
export const PRON_PRELOAD_LS = "hub_pronunciation_preload_v1";
export function readPronPreload(storage = globalThis.localStorage, now = Date.now()) {
  try {
    const raw = storage?.getItem?.(PRON_PRELOAD_LS);
    if (!raw) return null;
    storage.removeItem?.(PRON_PRELOAD_LS);
    const data = JSON.parse(raw);
    if (!data || typeof data.text !== "string" || !data.text.trim()) return null;
    if (now - Number(data.at || 0) > 10 * 60 * 1000) return null;
    return { text: data.text.trim().slice(0, 300), ipa: String(data.ipa || "").slice(0, 120), audio: data.audio && Number.isFinite(data.audio.start_ms) && Number.isFinite(data.audio.end_ms) ? { start_ms: data.audio.start_ms, end_ms: data.audio.end_ms } : null };
  } catch { return null; }
}

export const WORD_STATUSES = Object.freeze(["good", "attention", "error"]);

/* ---------- 14 ключевых звуков для русскоязычных ----------
   diagram: контур языка в разрезе рта (viewBox 0 0 140 90), раствор губ и поток воздуха. */
export const PHONEME_GUIDES = Object.freeze([
  {
    id: "th_voiceless", ipa: "/θ/", title: "Глухой th — think",
    tip: "Кончик языка между зубами, воздух идёт тонкой струёй. Голос не включается.",
    lipOpen: 6, air: "out", tonguePath: "M30 52 C46 44 60 40 74 44 C84 46 88 50 92 53",
    pairs: [{ a: "think", b: "sink", note: "θ против s" }, { a: "three", b: "tree", note: "θ против t" }],
    twister: "Three thin thinkers thought a thousand thoughts."
  },
  {
    id: "th_voiced", ipa: "/ð/", title: "Звонкий th — this",
    tip: "То же положение языка, но с голосом: вибрация в горле.",
    lipOpen: 6, air: "out", tonguePath: "M30 52 C46 44 60 40 74 44 C84 46 88 50 92 53",
    pairs: [{ a: "this", b: "dis", note: "ð против d" }, { a: "breathe", b: "breed", note: "ð против d" }],
    twister: "Those three brothers gather together."
  },
  {
    id: "w", ipa: "/w/", title: "w — wine",
    tip: "Губы сильно округлены и выдвинуты вперёд, язык уходит назад. Никакого касания зубами.",
    lipOpen: 3, air: "out", tonguePath: "M34 50 C46 42 58 40 72 46 C82 50 86 54 88 56",
    pairs: [{ a: "wine", b: "vine", note: "w против v" }, { a: "west", b: "vest", note: "w против v" }],
    twister: "Which witch wished which wicked wish?"
  },
  {
    id: "v", ipa: "/v/", title: "v — vine",
    tip: "Верхние зубы касаются нижней губы, голос включён.",
    lipOpen: 5, air: "out", tonguePath: "M34 54 C48 50 62 48 76 50 C84 52 86 54 88 55",
    pairs: [{ a: "vine", b: "wine", note: "v против w" }, { a: "very", b: "wery", note: "v против w" }],
    twister: "Vera values very vivid violets."
  },
  {
    id: "r", ipa: "/r/", title: "r — red",
    tip: "Язык поднят и загнут назад, но НЕ касается нёба. Губы слегка округлены.",
    lipOpen: 6, air: "out", tonguePath: "M32 56 C50 54 62 46 70 34 C74 30 78 32 80 36",
    pairs: [{ a: "red", b: "led", note: "r против l" }, { a: "road", b: "load", note: "r против l" }],
    twister: "Really rare red roses grow around here."
  },
  {
    id: "ng", ipa: "/ŋ/", title: "ng — sing",
    tip: "Задняя часть языка поднимается к мягкому нёбу, воздух идёт через нос.",
    lipOpen: 7, air: "nasal", tonguePath: "M30 56 C48 54 66 52 82 46 C90 42 94 40 96 38",
    pairs: [{ a: "sing", b: "sin", note: "ŋ против n" }, { a: "thing", b: "thin", note: "ŋ против n" }],
    twister: "Singing songs brings strong feelings."
  },
  {
    id: "ae", ipa: "/æ/", title: "æ — cat",
    tip: "Рот широко открыт, язык низко и впереди. Между русскими «э» и «а».",
    lipOpen: 12, air: "out", tonguePath: "M30 58 C48 62 64 64 78 60 C86 58 90 56 92 54",
    pairs: [{ a: "cat", b: "ket", note: "æ против e" }, { a: "bad", b: "bed", note: "æ против e" }],
    twister: "A fat cat sat on a flat mat."
  },
  {
    id: "e", ipa: "/e/", title: "e — bed",
    tip: "Рот приоткрыт меньше, язык чуть выше и ближе к нёбу.",
    lipOpen: 8, air: "out", tonguePath: "M30 56 C48 56 64 54 78 52 C86 51 90 50 92 49",
    pairs: [{ a: "bed", b: "bad", note: "e против æ" }, { a: "pen", b: "pan", note: "e против æ" }],
    twister: "Ten red hens rested in the shed."
  },
  {
    id: "ih", ipa: "/ɪ/", title: "ɪ — ship",
    tip: "Короткий и расслабленный: язык чуть выше середины, губы не растянуты.",
    lipOpen: 6, air: "out", tonguePath: "M30 54 C46 50 60 44 74 40 C82 38 86 38 88 38",
    pairs: [{ a: "ship", b: "sheep", note: "ɪ против iː" }, { a: "sit", b: "seat", note: "ɪ против iː" }],
    twister: "Six slim ships sit in the big bay."
  },
  {
    id: "ii", ipa: "/iː/", title: "iː — sheep",
    tip: "Долгий и напряжённый: язык высоко, губы растянуты в улыбку.",
    lipOpen: 9, air: "out", tonguePath: "M30 50 C46 44 60 38 72 32 C78 29 82 30 84 32",
    pairs: [{ a: "sheep", b: "ship", note: "iː против ɪ" }, { a: "seat", b: "sit", note: "iː против ɪ" }],
    twister: "She sees three green trees."
  },
  {
    id: "er", ipa: "/ɜː/", title: "ɜː — bird",
    tip: "Середина рта, язык в нейтральном положении и слегка загнут. Губы нейтральны.",
    lipOpen: 7, air: "out", tonguePath: "M34 52 C48 48 60 46 72 44 C80 43 84 44 86 46",
    pairs: [{ a: "bird", b: "bed", note: "ɜː против e" }, { a: "work", b: "walk", note: "ɜː против ɔː" }],
    twister: "The early bird heard the first word."
  },
  {
    id: "h", ipa: "/h/", title: "h — hat",
    tip: "Лёгкий выдох через открытое горло, язык не мешает. Не «х» с трением.",
    lipOpen: 8, air: "out", tonguePath: "M34 56 C48 54 60 52 72 50 C80 49 84 49 86 50",
    pairs: [{ a: "hat", b: "at", note: "h против нуля" }, { a: "high", b: "eye", note: "h против нуля" }],
    twister: "Harry hurried home happily."
  },
  {
    id: "dark_l", ipa: "/ɫ/", title: "Тёмный l — milk",
    tip: "Кончик языка у альвеол, задняя часть языка поднята. Звук глубже, чем русский «ль».",
    lipOpen: 6, air: "out", tonguePath: "M30 54 C46 52 62 50 76 46 C84 44 88 42 90 40",
    pairs: [{ a: "milk", b: "mick", note: "ɫ против нуля" }, { a: "full", b: "foo", note: "ɫ против нуля" }],
    twister: "Little Lily filled a small bottle."
  },
  {
    id: "schwa", ipa: "/ə/", title: "Редукция — about",
    tip: "Самый частый звук английского: короткий, расслабленный, почти нейтральный.",
    lipOpen: 6, air: "out", tonguePath: "M34 54 C48 52 62 51 74 50 C82 50 86 50 88 50",
    pairs: [{ a: "about", b: "a-bout", note: "первый слог редуцирован" }, { a: "sofa", b: "so-fa", note: "конец слова" }],
    twister: "A cup of tea and a piece of cake."
  }
]);

export const ASPIRATION_NOTE = "Придыхание /pʰ, tʰ, kʰ/: на согласных в начале ударного слога добавьте лёгкий выдох — как будто гасите свечу. Звонкие в конце слова не оглушайте: dog, bed, bag сохраняют голос.";

/* ---------- Чистое ядро ---------- */

/* Контур громкости и основного тона. Всегда конечные числа — без NaN. */
export function extractPitchContour(samples, sampleRate, points = 40) {
  const data = samples && typeof samples.length === "number" ? samples : [];
  const total = data.length;
  const count = Math.max(2, Math.min(240, Math.trunc(Number(points)) || 40));
  const rate = Number(sampleRate) > 0 && Number.isFinite(Number(sampleRate)) ? Number(sampleRate) : 44100;
  if (!total) {
    return Array.from({ length: count }, (_, index) => ({
      t: Number((index / (count - 1)).toFixed(4)), volume: 0, pitch: 0, voiced: false
    }));
  }
  const size = Math.max(1, Math.floor(total / count));
  const out = [];
  for (let index = 0; index < count; index += 1) {
    const start = index * size;
    const end = Math.min(total, start + size);
    let energy = 0;
    let crossings = 0;
    let prevSign = 0;
    for (let j = start; j < end; j += 1) {
      const value = Number(data[j]);
      const safe = Number.isFinite(value) ? value : 0;
      energy += safe * safe;
      const abs = Math.abs(safe);
      const sign = abs > 0.01 ? (safe > 0 ? 1 : -1) : 0;
      if (sign && prevSign && sign !== prevSign) crossings += 1;
      if (sign) prevSign = sign;
    }
    const length = Math.max(1, end - start);
    const rms = Math.sqrt(energy / length);
    const volume = Number.isFinite(rms) ? Math.max(0, Math.min(1, rms)) : 0;
    const seconds = length / rate;
    let pitch = 0;
    if (volume > 0.01 && seconds > 0) pitch = Math.round((crossings / 2) / seconds);
    if (!Number.isFinite(pitch) || pitch < 0) pitch = 0;
    out.push({
      t: Number((index / (count - 1)).toFixed(4)),
      volume: Number(volume.toFixed(4)),
      pitch: Math.min(600, Math.max(0, pitch)),
      voiced: volume > 0.01
    });
  }
  return out;
}

export function accentLabel(accent) {
  const found = PRON_ACCENTS.find(item => item.id === accent);
  return found ? found.label : PRON_ACCENTS[0].label;
}

export function buildPronunciationPrompt(referenceText, accent = "rp", options = {}) {
  const text = String(referenceText ?? "").replace(/\s+/g, " ").trim().slice(0, 900);
  const target = accentLabel(accent);
  const native = String(options.nativeLanguage ?? "русский").slice(0, 40);
  return {
    system: [
      "Ты строгий, но доброжелательный тренер произношения для русскоязычного ученика.",
      "Целевой акцент: " + target + "; родной язык ученика: " + native + ".",
      "Слушай реальное аудио и сравнивай с эталонным текстом. Отвечай строго JSON без markdown.",
      "Схема: {\"overall_clarity\": число 1..100, \"word_scores\": [{\"word\": string, \"status\": \"good|attention|error\",",
      "\"heard_as\": string, \"phoneme_ipa\": string, \"tip_ru\": string}], \"rhythm_intonation_ru\": string,",
      "\"drill_words\": [string]}.",
      "overall_clarity — ориентир, а не экзаменационная оценка: так и объясняй в rhythm_intonation_ru.",
      "Все пояснения — по-русски, кратко и конкретно: куда поставить язык, что изменить.",
      "Без извинений, вежливых вступлений и общих похвал: только наблюдаемая ошибка, причина и одно исправление."
    ].join(" "),
    user: "Эталонный текст: " + text
  };
}

function clampNumber(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function cleanText(value, max = 200) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

export function parsePronunciationFeedback(raw) {
  let data = raw;
  if (typeof raw === "string") {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    try { data = JSON.parse(raw.slice(start, end + 1)); } catch { return null; }
  }
  if (!data || typeof data !== "object") return null;
  const words = [];
  const rawWords = Array.isArray(data.word_scores) ? data.word_scores : [];
  for (const item of rawWords) {
    if (!item || typeof item !== "object") continue;
    const word = cleanText(item.word, 60);
    if (!word) continue;
    const status = WORD_STATUSES.includes(item.status) ? item.status : "attention";
    words.push({
      word,
      status,
      heard_as: cleanText(item.heard_as, 60),
      phoneme_ipa: cleanText(item.phoneme_ipa, 20),
      tip_ru: cleanText(item.tip_ru, 300)
    });
  }
  const drills = (Array.isArray(data.drill_words) ? data.drill_words : [])
    .map(item => cleanText(item, 40)).filter(Boolean).slice(0, 12);
  /* v4.4 (P0-4): если модель не дала overall_clarity — честно null, а не подставные 70. */
  return {
    clarity: clampNumber(data.overall_clarity, 1, 100, null),
    words,
    rhythm: cleanText(data.rhythm_intonation_ru || data.rhythm_intonation, 600),
    drills
  };
}

/* Демо-разбор: детерминированный пример для офлайн-проверки интерфейса. */
export function buildDemoFeedback(referenceText = "Think about this thing") {
  const words = String(referenceText || "Think about this thing").split(/\s+/).filter(Boolean).slice(0, 12);
  const scored = words.map((word, index) => {
    const lower = word.toLowerCase().replace(/[^a-z]/g, "");
    if (/th/.test(lower)) return { word, status: "attention", heard_as: lower.replace(/th/g, "s"), phoneme_ipa: "/θ/", tip_ru: "Кончик языка между зубами, тонкая струя воздуха." };
    if (index % 3 === 1) return { word, status: "good", heard_as: word, phoneme_ipa: "", tip_ru: "" };
    return { word, status: "good", heard_as: word, phoneme_ipa: "", tip_ru: "" };
  });
  return {
    clarity: 78,
    words: scored,
    rhythm: "Ритм ровный. Ориентир по разборчивости — 78 из 100: это подсказка, а не экзаменационная оценка. Добавьте лёгкое придыхание в начале ударных слогов.",
    drills: [...new Set(scored.filter(item => item.status !== "good").map(item => item.word))].slice(0, 6)
  };
}

export function guideForPhoneme(ipa) {
  const key = String(ipa ?? "").trim();
  if (!key) return null;
  return PHONEME_GUIDES.find(guide => guide.ipa === key) || PHONEME_GUIDES.find(guide => guide.ipa.replace(/\u02d0/g, "") === key.replace(/\u02d0/g, "")) || null;
}

/* ---------- Хранилище ---------- */
function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch { return fallback; }
}

function writeJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; }
  catch { return false; }
}

function readPrefs() {
  const raw = readJson(PRON_PREFS_LS, {});
  const prefs = raw && typeof raw === "object" ? raw : {};
  return {
    accent: PRON_ACCENTS.some(item => item.id === prefs.accent) ? prefs.accent : "rp",
    azureKey: typeof prefs.azureKey === "string" ? prefs.azureKey.slice(0, 200) : "",
    azureRegion: typeof prefs.azureRegion === "string" ? prefs.azureRegion.slice(0, 40) : ""
  };
}

function writePrefs(patch) {
  const next = { ...readPrefs(), ...patch };
  writeJson(PRON_PREFS_LS, next);
  return next;
}

/* ---------- Бэкап ---------- */
export async function exportPronunciationBackup() {
  return {
    type: PRON_BACKUP_TYPE,
    schema_version: "1.0",
    exported_at: new Date().toISOString(),
    prefs: { ...readPrefs(), azureKey: "", azureRegion: "" },
    progress: readJson(PRON_PROGRESS_LS, {})
  };
}

export async function importPronunciationBackup(payload) {
  const data = payload && typeof payload === "object" ? payload : null;
  if (!data || data.type !== PRON_BACKUP_TYPE) return { sessions: 0, skipped: true };
  const current = readPrefs();
  if (data.prefs && typeof data.prefs === "object") {
    writeJson(PRON_PREFS_LS, {
      accent: PRON_ACCENTS.some(item => item.id === data.prefs.accent) ? data.prefs.accent : current.accent,
      azureKey: current.azureKey,
      azureRegion: current.azureRegion
    });
  }
  if (data.progress && typeof data.progress === "object") writeJson(PRON_PROGRESS_LS, data.progress);
  return { sessions: 1, skipped: false };
}

try { registerBackupProvider(PRON_BACKUP_ID, exportPronunciationBackup, importPronunciationBackup); }
catch { /* реестр бэкапа недоступен — тренажёр работает локально */ }

/* ---------- UI ---------- */
const SVG_NS = "http://www.w3.org/2000/svg";
function svgEl(name, attrs = {}) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = String(value);
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key === "style" && typeof value === "object") Object.assign(node.style, value);
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (value === true) node.setAttribute(key, "");
    else node.setAttribute(key, String(value));
  }
  for (const child of children.flat(3)) {
    if (child == null || child === false) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

/* Разрез рта: контур, зубы, язык и поток воздуха — по параметрам звука. */
export function buildArticulationSvg(guide) {
  const root = svgEl("svg", { viewBox: "0 0 140 90", class: "pron-mouth", role: "img", "aria-label": "Схема артикуляции " + (guide?.ipa || "") });
  root.append(svgEl("path", {
    d: "M16 45 C16 20 44 12 70 12 C96 12 124 20 124 45 C124 70 96 78 70 78 C44 78 16 70 16 45 Z",
    class: "pron-mouth-outline"
  }));
  root.append(svgEl("rect", { x: "86", y: "30", width: "22", height: "7", rx: "2", class: "pron-teeth" }));
  root.append(svgEl("rect", { x: "86", y: "53", width: "22", height: "7", rx: "2", class: "pron-teeth" }));
  const lipOpen = Math.max(2, Math.min(16, Number(guide?.lipOpen) || 6));
  root.append(svgEl("line", { x1: "86", y1: String(45 - lipOpen / 2), x2: "112", y2: String(45 - lipOpen / 2), class: "pron-lip" }));
  root.append(svgEl("line", { x1: "86", y1: String(45 + lipOpen / 2), x2: "112", y2: String(45 + lipOpen / 2), class: "pron-lip" }));
  root.append(svgEl("path", { d: String(guide?.tonguePath || "M30 54 C48 50 62 48 76 48"), class: "pron-tongue" }));
  if (guide?.air === "nasal") {
    root.append(svgEl("path", { d: "M70 12 C74 6 82 4 88 6", class: "pron-air" }));
    root.append(svgEl("circle", { cx: "92", cy: "7", r: "2.6", class: "pron-air-dot" }));
  } else {
    root.append(svgEl("path", { d: "M112 45 L128 45 M124 41 L128 45 L124 49", class: "pron-air" }));
  }
  return root;
}

let mounted = null;

export async function mount(container, ctx = {}) {
  unmount();
  const notify = typeof ctx.notify === "function" ? ctx.notify : () => {};
  const root = el("div", { class: "pron-root" });
  let prefs = readPrefs();
  let mode = "diag";
  const preload = readPronPreload();
  let activeGuide = PHONEME_GUIDES[0];
  let lastFeedback = null;
  let mediaRecorder = null;
  let mediaStream = null;
  let chunks = [];
  let audioCtx = null;
  let analyser = null;
  let rafHandle = 0;
  let recording = false;
  let playbackAudio = null;
  let playbackUrl = "";
  /* v5.1: манифест студийной озвучки грузится лениво при открытии модуля; один переиспользуемый <audio>. */
  let pronManifest = null;
  let clipAudio = null;
  let clipButton = null;
  let studioChecked = false;
  let studioFilter = "top";
  let studioSheet = null;
  let studioAudio = null;
  let studioAudioUrl = "";
  let studioBadge = null;
  /* v5.2: нет манифеста студийной озвучки — спокойная плашка вместо сообщений об ошибках; произношение озвучивает системный голос. */
  void loadPackJson(PACK_FILES.pronManifest).then(data => { pronManifest = data && typeof data === "object" ? data : null; }).catch(() => {}).finally(() => { studioChecked = true; if (!pronManifest) { try { paint(); } catch { /* модуль закрыт */ } } });
  const idleClip = () => { if (clipButton) { clipButton.classList.remove("is-playing"); clipButton.removeAttribute("aria-pressed"); clipButton = null; } };
  const stopClip = () => { try { clipAudio?.pause(); } catch { /* ok */ } idleClip(); };
  async function playClip(clip, button) {
    try {
      stopClip();
      const url = await loadPackAudioUrl(clip.path);
      if (!url) return false;
      if (!clipAudio) {
        clipAudio = new Audio();
        clipAudio.preload = "auto";
        clipAudio.addEventListener("ended", idleClip);
        clipAudio.addEventListener("error", idleClip);
      }
      clipAudio.src = url;
      clipAudio.currentTime = 0;
      if (button) { clipButton = button; button.classList.add("is-playing"); button.setAttribute("aria-pressed", "true"); }
      await clipAudio.play();
      return true;
    } catch { idleClip(); return false; }
  }

  /* v4.7: эталон и прослушивание записи — один основной источник; не накладывается на книги. */
  const unregisterPlayback = playback.registerSource("pronunciation", {
    pause: () => {
      try { if (playbackAudio) playbackAudio.pause(); } catch { /* уже остановлен */ }
      stopClip();
      try { window.speechSynthesis?.cancel?.(); } catch { /* синтез недоступен */ }
    },
    getTitle: () => "Произношение",
    getKind: () => "voice"
  });
  let lastRecording = null;

  const header = () => {
    const bar = el("header", { class: "pron-top" });
    const back = el("button", { type: "button", class: "pron-btn pron-back ui-home-btn", "aria-label": "На главный экран MONOLITH", title: "На главный экран" });
  const backIcon = createUiIcon("home", 20);
  if (backIcon) back.append(backIcon);
    back.addEventListener("click", () => { stopRecording(); if (typeof ctx.close === "function") ctx.close(); });
    const title = el("div", { class: "pron-title-block" });
    title.append(el("strong", { class: "pron-title", text: "Произношение" }), el("small", { class: "pron-sub", text: accentLabel(prefs.accent) + " · слух и голос" }));
    const theme = el("button", { type: "button", class: "pron-btn ui-icon-btn", "aria-label": "Сменить тему Произношение", "data-testid": "pron-theme-cycle" });
    const themeIcon = createUiIcon(typeof ctx?.mode === "function" && ctx.mode() === "dark" ? "sun" : "moon", 20); if (themeIcon) theme.append(themeIcon);
    theme.addEventListener("click", () => { if (typeof ctx.cycleTheme === "function") ctx.cycleTheme(); });
    const settings = el("button", { type: "button", class: "pron-btn", "data-testid": "pron-settings", "aria-label": "Настройки тренажёра" });
    const settingsIcon = createUiIcon("settings", 20); if (settingsIcon) settings.append(settingsIcon);
    settings.addEventListener("click", openSettings);
    bar.append(back, title, theme, settings);
    return bar;
  };

  function modeTabs() {
    const tabs = el("div", { class: "pron-tabs", role: "tablist", "aria-label": "Режим тренировки" });
    for (const item of PRON_MODES) {
      const btn = el("button", { type: "button", class: "pron-tab", role: "tab", "aria-selected": String(mode === item.id), "data-testid": "pron-mode-" + item.id, text: item.label });
      if (mode === item.id) btn.classList.add("is-active");
      btn.addEventListener("click", () => { mode = item.id; paint(); });
      tabs.append(btn);
    }
    return tabs;
  }

  function diagView() {
    const wrap = el("div", { class: "pron-panel", "data-testid": "pron-diag" });
    wrap.append(el("h2", { class: "pron-h2", text: "Диагностика текста" }));
    wrap.append(el("p", { class: "pron-muted", text: "Прочитайте вслух короткую фразу. Запись остаётся на устройстве; разбор — по кнопке." }));
    const input = el("textarea", { class: "pron-text", rows: "3", "data-testid": "pron-text", "aria-label": "Текст для чтения", placeholder: "Think about this thing, then thank the three thinkers." });
    input.value = preload ? preload.text : "Think about this thing, then thank the three thinkers.";
    wrap.append(input);
    if (preload) {
      const card = el("div", { class: "pron-preload", "data-testid": "pron-preload" });
      card.append(el("p", { class: "pron-muted", text: "Из Беглой речи в книге" }));
      if (preload.ipa) card.append(el("p", { class: "pron-preload-ipa", text: preload.ipa }));
      if (preload.audio) {
        const play = el("button", { type: "button", class: "pron-btn", "data-testid": "pron-preload-play", text: "Голос рассказчика" });
        let rate = 1;
        const ladder = el("button", { type: "button", class: "pron-btn", "data-testid": "pron-preload-rate", text: "1.00×", "aria-label": "Скорость: 0.75×, 1.00×, 1.15×" });
        ladder.addEventListener("click", () => { rate = rate === 0.75 ? 1 : rate === 1 ? 1.15 : 0.75; ladder.textContent = rate.toFixed(2) + "×"; });
        play.addEventListener("click", () => {
          const ai = ctx.app?.aiTutor;
          if (ai && typeof ai.playNarratorSlice === "function") ai.playNarratorSlice({ ...preload.audio, text: preload.text }, rate).catch(() => speakFallback(preload.text));
          else speakFallback(preload.text);
        });
        card.append(el("div", { class: "pron-ref-row" }, play, ladder));
      }
      wrap.append(card);
    }

    const controls = el("div", { class: "pron-record-row" });
    const record = el("button", { type: "button", class: "pron-record", "data-testid": "pron-record", text: "🎙 Записать" });
    const vu = el("div", { class: "pron-vu", "aria-hidden": "true" });
    const vuFill = el("span", { class: "pron-vu-fill" });
    vu.append(vuFill);
    const say = el("button", { type: "button", class: "pron-btn", "data-testid": "pron-reference", text: "🔊 Эталон" });
    say.addEventListener("click", () => speak(input.value));
    record.addEventListener("click", () => {
      if (recording) { stopRecording(); return; }
      /* v4.4: AudioContext создаём синхронно в обработчике клика — иначе браузер
         блокирует звук, потому что жест пользователя уже «истёк» после await getUserMedia. */
      primeAudioContext();
      void startRecording(input.value, record, vuFill);
    });
    controls.append(record, vu, say);
    wrap.append(controls);

    const actions = el("div", { class: "pron-actions" });
    const analyze = el("button", { type: "button", class: "pron-primary", "data-testid": "pron-analyze", text: "✦ Разобрать с ИИ" });
    analyze.addEventListener("click", () => void analyzeCurrent(input.value, wrap));
    const demo = el("button", { type: "button", class: "pron-btn", "data-testid": "pron-demo", text: "◇ Демо-разбор" });
    demo.addEventListener("click", () => { renderFeedback(buildDemoFeedback(input.value), wrap); notify("Демо-разбор: пример интерфейса без обращения к ИИ."); });
    const play = el("button", { type: "button", class: "pron-btn", "data-testid": "pron-mine", text: "🎙 Моя запись" });
    play.addEventListener("click", playRecording);
    actions.append(analyze, demo, play);
    wrap.append(actions);

    const feedbackHost = el("div", { class: "pron-feedback-host", "data-testid": "pron-feedback" });
    wrap.append(feedbackHost);
    if (lastFeedback) renderFeedback(lastFeedback, wrap);
    return wrap;
  }

  function closePhonemeSheet() {
    if (!studioSheet) return;
    try { studioSheet.remove(); } catch { /* уже удалён */ }
    studioSheet = null;
    studioBadge = null;
  }

  function phonemeListForStudio() {
    const rows = phonemesForFilter(studioFilter);
    if (rows.some(item => item.id === activeGuide?.id)) return rows;
    return rows;
  }

  function navChevron(direction) {
    return createUiArrowSvg(direction === "prev" ? "left" : "right", 18);
  }

  function openPhonemeSheet(phoneme) {
    if (!phoneme) return;
    closePhonemeSheet();
    const list = phonemeListForStudio();
    const index = Math.max(0, list.findIndex(item => item.id === phoneme.id));
    const previous = list[(index - 1 + list.length) % list.length] || phoneme;
    const following = list[(index + 1) % list.length] || phoneme;
    const sheet = el("div", { class: "pron-studio-sheet", "data-testid": "pron-studio-sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "pron-studio-title" });
    const panel = el("section", { class: "pron-studio-sheet-panel" });
    const head = el("header", { class: "pron-studio-sheet-head" });
    const identity = el("div", { class: "pron-studio-identity" });
    const ipa = el("strong", { class: "pron-studio-sheet-ipa", id: "pron-studio-title", text: phoneme.ipa });
    const title = el("span", { class: "pron-studio-sheet-title", text: phoneme.titleRu });
    const voicePill = el("span", { class: "pron-studio-voice-pill", "data-voiced": String(phoneme.voiced), text: phoneme.voiced ? "Звонкий" : "Глухой" });
    const badge = el("span", { class: "pron-audio-badge", "data-testid": "pron-audio-badge", "data-source": "tts", text: "Голос устройства" });
    studioBadge = badge;
    identity.append(ipa, title, voicePill, badge);
    const controls = el("div", { class: "pron-studio-sheet-controls" });
    const prev = el("button", { type: "button", class: "pron-studio-nav", "data-testid": "pron-studio-prev", "aria-label": "Предыдущий звук" });
    prev.append(navChevron("prev"));
    prev.addEventListener("click", () => openPhonemeSheet(previous));
    const next = el("button", { type: "button", class: "pron-studio-nav", "data-testid": "pron-studio-next", "aria-label": "Следующий звук" });
    next.append(navChevron("next"));
    next.addEventListener("click", () => openPhonemeSheet(following));
    const close = el("button", { type: "button", class: "pron-studio-close", "data-testid": "pron-studio-close", "aria-label": "Закрыть звук", text: "✕" });
    close.addEventListener("click", closePhonemeSheet);
    controls.append(prev, next, close);
    head.append(identity, controls);
    const body = el("div", { class: "pron-studio-sheet-body" });
    const art = el("div", { class: "pron-studio-sheet-art", "data-testid": "pron-studio-art" });
    const views = renderPhonemeViews(phoneme, { showLabels: true });
    const viewSwitch = el("div", { class: "pron-view-switch", role: "tablist", "aria-label": "Ракурс артикуляции" });
    const viewHost = el("div", { class: "pron-view-host", "data-testid": "pron-view-host" });
    const viewDefs = [
      ["profile", "Профиль", "Профиль", views.profile, ""],
      ["front", "В зеркале", "В зеркале", views.front, phoneme.mirrorCue || ""],
      ["map", "Карта", "Карта", views.map, phoneme.group === "consonant" ? "Место, способ и поток воздуха" : "Позиция на трапеции гласных"]
    ];
    const viewButtons = new Map();
    let activeView = "profile";
    function showStudioView(key) {
      activeView = key;
      while (viewHost.firstChild) viewHost.removeChild(viewHost.firstChild);
      const selected = key === "all" ? viewDefs : viewDefs.filter(def => def[0] === key);
      for (const [id, label, heading, drawing, note] of selected) {
        const card = el("section", { class: "pron-view-card", "data-view": id });
        card.append(el("h3", { class: "pron-view-title", text: heading }));
        if (drawing) card.append(drawing);
        if (note) card.append(el("p", { class: "pron-view-note", text: note }));
        viewHost.append(card);
      }
      for (const [id, button] of viewButtons) {
        const on = id === key;
        button.classList.toggle("is-active", on);
        button.setAttribute("aria-selected", String(on));
        button.tabIndex = on ? 0 : -1;
      }
    }
    for (const [key, label] of [["profile", "Профиль"], ["front", "В зеркале"], ["map", "Карта"], ["all", "Все виды"]]) {
      const button = el("button", { type: "button", class: "pron-view-tab", role: "tab", "aria-selected": "false", "data-view": key, text: label });
      button.addEventListener("click", () => showStudioView(key));
      button.addEventListener("keydown", event => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        const keys = ["profile", "front", "map", "all"];
        const at = keys.indexOf(activeView);
        const nextKey = keys[(at + (event.key === "ArrowRight" ? 1 : keys.length - 1)) % keys.length];
        viewButtons.get(nextKey)?.focus();
        showStudioView(nextKey);
      });
      viewButtons.set(key, button);
      viewSwitch.append(button);
    }
    art.append(viewSwitch, viewHost);
    showStudioView(activeView);
    const legend = el("div", { class: "pron-studio-legend", "aria-label": "Обозначения схемы" });
    for (const [mark, label] of [["tongue", "Язык"], ["air", "Воздух"], ["voice", "Связки"]]) {
      const item = el("span", { class: `pron-studio-legend-item is-${mark}` });
      item.append(el("span", { class: "pron-studio-legend-dot", "aria-hidden": "true" }), el("span", { text: label }));
      legend.append(item);
    }
    art.append(legend);
    const guide = el("section", { class: "pron-studio-guide" });
    guide.append(
      el("h3", { class: "pron-studio-h3", text: "Как ставить звук" }),
      el("p", { class: "pron-studio-guide-text", text: phoneme.guideRu }),
      el("p", { class: "pron-studio-mistake", text: "Частая ошибка: " + phoneme.mistakeRu })
    );
    const anatomy = el("div", { class: "pron-studio-anatomy" });
    for (const [label, value] of [["Язык", phoneme.tonguePose], ["Губы", phoneme.lipShape], ["Поток", airflowRuFor(phoneme)], ["Точка", phoneme.contactPoint]]) {
      const row = el("div", { class: "pron-studio-anatomy-row" });
      row.append(el("span", { class: "pron-studio-anatomy-label", text: label }), el("span", { class: "pron-studio-anatomy-value", text: value }));
      anatomy.append(row);
    }
    guide.append(anatomy);
    const words = el("section", { class: "pron-studio-words" });
    words.append(el("h3", { class: "pron-studio-h3", text: "Слова для тренировки" }));
    const wordRow = el("div", { class: "pron-studio-word-row" });
    for (const word of phoneme.words) {
      const chip = el("button", { type: "button", class: "pron-studio-word", "data-testid": "pron-studio-word-" + word, text: word });
      chip.addEventListener("click", () => void playStudioWord(word, chip, badge));
      wordRow.append(chip);
    }
    words.append(wordRow);
    const pairs = el("section", { class: "pron-studio-pairs" });
    pairs.append(el("h3", { class: "pron-studio-h3", text: "Минимальные пары" }));
    for (const pair of phoneme.pairs) {
      const card = el("div", { class: "pron-studio-pair", "data-testid": "pron-studio-pair" });
      const left = el("button", { type: "button", class: "pron-studio-pair-word is-left", text: pair[0] });
      left.addEventListener("click", () => void playStudioWord(pair[0], left, badge));
      const right = el("button", { type: "button", class: "pron-studio-pair-word is-right", text: pair[1] });
      right.addEventListener("click", () => void playStudioWord(pair[1], right, badge));
      const contrast = el("span", { class: "pron-studio-pair-contrast", text: pair[2] });
      card.append(left, right, contrast);
      pairs.append(card);
    }
    const phrase = el("button", { type: "button", class: "pron-studio-phrase", "data-testid": "pron-studio-phrase", "aria-label": "Прослушать фразу", text: "▶ " + phoneme.sentence });
    phrase.addEventListener("click", () => speakBritish(phoneme.sentence, badge));
    const drill = el("button", { type: "button", class: "pron-primary pron-studio-drill", "data-testid": "pron-studio-drill", text: "▶ Отработать этот звук" });
    drill.addEventListener("click", () => { closePhonemeSheet(); mode = "diag"; lastFeedback = null; paint(); notify("Открыта диагностика: прочитайте фразу вслух."); });
    body.append(art, guide, words, pairs, phrase, drill);
    panel.append(head, body);
    sheet.append(panel);
    sheet.tabIndex = -1;
    sheet.addEventListener("click", event => { if (event.target === sheet) closePhonemeSheet(); });
    sheet.addEventListener("keydown", event => {
      if (event.key === "Escape") { event.preventDefault(); closePhonemeSheet(); }
      if (event.key === "ArrowLeft") { event.preventDefault(); openPhonemeSheet(previous); }
      if (event.key === "ArrowRight") { event.preventDefault(); openPhonemeSheet(following); }
    });
    document.body.append(sheet);
    studioSheet = sheet;
    activeGuide = phoneme;
    try { sheet.focus({ preventScroll: true }); } catch { /* фокус необязателен */ }
  }

  /* v5.31: компактный значок вместо уменьшенной анатомии в сетке.
     Для гласных — точка на квадранте, для дифтонгов — траектория, для согласных — место смычки. */
  const VOWEL_GLYPH_POINTS = Object.freeze({
    ii: [22, 6], ih: [20, 8], uh: [10, 8], uu: [8, 6], e: [20, 13], schwa: [15.5, 13],
    er: [15.5, 11], or: [9, 13], ae: [21, 18], wedge: [16, 16], aa: [8, 19], o_short: [10, 16]
  });
  const DIPHTHONG_GLYPH_POINTS = Object.freeze({
    ear: [[20, 8], [15.5, 13]], ure: [[10, 8], [15.5, 13]], ei: [[18, 13], [22, 7]],
    oi: [[9, 11], [21, 7]], ou: [[15.5, 13], [10, 8]], air: [[20, 14], [15.5, 13]],
    ai: [[21, 18], [22, 6]], au: [[21, 18], [9, 8]]
  });
  const CONSONANT_GLYPH_POINTS = Object.freeze({
    p: [7, 16], b: [7, 16], m: [7, 16], w: [8, 14], f: [9, 16], v: [9, 16],
    th_voiceless: [13, 17], th_voiced: [13, 17], t: [17, 15], d: [17, 15], s: [17, 15],
    z: [17, 15], n: [17, 15], l: [17, 15], r: [18, 14], sh: [19, 13], zh: [19, 13],
    tch: [19, 13], dzh: [19, 13], j: [20, 11], k: [23, 16], g: [23, 16], ng: [23, 16], h: [15, 21]
  });

  function compactPhonemeGlyph(phoneme) {
    const kind = phoneme?.group === "consonant" ? "consonant" : (phoneme?.group === "diphthong" ? "diphthong" : "vowel");
    const svg = svgEl("svg", { viewBox: "0 0 32 26", class: "pron-studio-glyph", "aria-hidden": "true", focusable: "false", "data-kind": kind });
    if (kind === "consonant") {
      svg.append(svgEl("path", { d: "M4 20 Q16 3 28 20", class: "pron-glyph-mouth" }));
      svg.append(svgEl("path", { d: "M4 20 H28", class: "pron-glyph-base" }));
      const point = CONSONANT_GLYPH_POINTS[phoneme?.id] || [16, 16];
      const dot = svgEl("circle", { cx: point[0], cy: point[1], r: "2.6", class: "pron-glyph-dot" + (phoneme?.voiced ? " is-voiced" : "") });
      svg.append(dot);
    } else {
      svg.append(svgEl("path", { d: "M5 4 V22 M5 22 H29", class: "pron-glyph-axis" }));
      svg.append(svgEl("path", { d: "M5 13 H29 M17 4 V22", class: "pron-glyph-axis is-soft" }));
      const points = kind === "diphthong" ? (DIPHTHONG_GLYPH_POINTS[phoneme?.id] || [[20, 16], [10, 8]]) : [VOWEL_GLYPH_POINTS[phoneme?.id] || [16, 13]];
      if (points.length > 1) {
        svg.append(svgEl("path", { d: `M${points[0][0]} ${points[0][1]} L${points[1][0]} ${points[1][1]}`, class: "pron-glyph-glide" }));
      }
      for (const [x, y] of points) svg.append(svgEl("circle", { cx: x, cy: y, r: "2.7", class: "pron-glyph-dot" }));
    }
    return svg;
  }

  function soundView() {
    const wrap = el("div", { class: "pron-panel pron-studio-panel", "data-testid": "pron-sound" });
    wrap.append(el("h2", { class: "pron-h2", text: "Студия произношения" }));
    wrap.append(el("p", { class: "pron-muted", text: "44 звука British RP: анатомия, типичная ошибка, слова и минимальные пары. По умолчанию — топ-14 для русскоязычных." }));
    const tabs = el("div", { class: "pron-studio-filters", role: "tablist", "aria-label": "Фильтр звуков" });
    const grid = el("div", { class: "pron-catalog pron-studio-grid", "data-testid": "pron-catalog" });
    const count = el("p", { class: "pron-muted pron-studio-count", "data-testid": "pron-filter-count", "aria-live": "polite" });
    const filterButtons = new Map();
    const applyFilter = filter => {
      studioFilter = PRONUNCIATION_FILTERS.some(item => item.id === filter) ? filter : "top";
      const visible = new Set(phonemesForFilter(studioFilter).map(item => item.id));
      for (const [id, button] of filterButtons) {
        const active = id === studioFilter;
        button.classList.toggle("is-active", active);
        button.setAttribute("aria-selected", String(active));
      }
      let shown = 0;
      for (const card of grid.children) {
        const isVisible = visible.has(card.dataset.phonemeId || "");
        card.hidden = !isVisible;
        card.dataset.visible = String(isVisible);
        if (isVisible) shown += 1;
      }
      count.textContent = `Показано ${shown} из ${PRONUNCIATION_PHONEMES.length}`;
    };
    for (const filter of PRONUNCIATION_FILTERS) {
      const button = el("button", { type: "button", class: "pron-studio-filter", role: "tab", "aria-selected": "false", "data-testid": "pron-filter-" + filter.id, text: filter.label });
      button.addEventListener("click", () => applyFilter(filter.id));
      filterButtons.set(filter.id, button);
      tabs.append(button);
    }
    for (const phoneme of PRONUNCIATION_PHONEMES) {
      const card = el("button", { type: "button", class: "pron-phoneme pron-studio-tile", "data-testid": "pron-phoneme-" + phoneme.id, "data-phoneme-id": phoneme.id, "data-group": phoneme.group, "aria-label": `${phoneme.ipa} — ${phoneme.anchorWord}` });
      const top = el("span", { class: "pron-studio-tile-top" });
      const dot = el("span", { class: "pron-studio-voiced-dot", "data-voiced": String(phoneme.voiced), "data-group": phoneme.group, "aria-hidden": "true" });
      top.append(dot, compactPhonemeGlyph(phoneme));
      card.append(
        top,
        el("span", { class: "pron-phoneme-ipa pron-studio-ipa", text: phoneme.ipa }),
        el("span", { class: "pron-studio-anchor", text: phoneme.anchorWord }),
        el("span", { class: "pron-studio-cue", text: phoneme.cueRu || "" })
      );
      card.addEventListener("click", () => openPhonemeSheet(phoneme));
      grid.append(card);
    }
    wrap.append(tabs, count, grid, el("p", { class: "pron-muted", text: ASPIRATION_NOTE }));
    applyFilter(studioFilter);
    return wrap;
  }

  function srsView() {
    const wrap = el("div", { class: "pron-panel", "data-testid": "pron-srs" });
    wrap.append(el("h2", { class: "pron-h2", text: "Слова из SRS" }));
    wrap.append(el("p", { class: "pron-muted", text: "Отработка активных слов из словаря: те, что вы учите сейчас." }));
    let words = [];
    try {
      const cards = ctx.app?.srs?.cards;
      const list = Array.isArray(cards) ? cards : [];
      words = list.filter(card => card && card.lemma).slice(0, 20).map(card => String(card.lemma));
    } catch { words = []; }
    if (!words.length) {
      wrap.append(el("p", { class: "pron-muted", text: "Пока нет активных слов SRS. Добавьте слова в Ридере — они появятся здесь." }));
      return wrap;
    }
    const list = el("div", { class: "pron-srs-list" });
    for (const word of words) {
      const btn = el("button", { type: "button", class: "pron-srs-word" });
      const say = el("span", { class: "pron-srs-say", text: "🔊" });
      btn.append(el("span", { text: word }), say);
      btn.addEventListener("click", () => speak(word));
      list.append(btn);
    }
    wrap.append(list);
    return wrap;
  }

  /* v5.1: сначала студийный клип (если текст есть в манифесте), иначе прежний системный TTS / Gemini audio. */
  function speak(text, { soundId = "", clip = null, button = null } = {}) {
    playback.claimFocus("pronunciation");
    const found = clip || pronClipFor(pronManifest, text, { soundId });
    if (found) { void playClip(found, button).then(ok => { if (!ok) speakFallback(text); }); return; }
    speakFallback(text);
  }

  function speakFallback(text) {
    const api = ctx.app?.dictionary;
    if (api && typeof api.speak === "function") { try { void api.speak(String(text || "").slice(0, 300), { rate: 0.86 }); return; } catch { /* нет синтеза */ } }
    notify("Озвучка недоступна в этом браузере.");
  }

  /* v5.22: кэш слов в IndexedDB — сначала локальный blob, затем Dictionary API. */
  function openPronAudioDb() {
    return new Promise((resolve, reject) => {
      const idb = window.indexedDB;
      if (!idb?.open) { reject(new Error("IndexedDB недоступен")); return; }
      const request = idb.open("hub_pron_audio_v1", 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("words")) db.createObjectStore("words");
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("IndexedDB не открылся"));
    });
  }

  async function readCachedPronBlob(word) {
    try {
      const db = await openPronAudioDb();
      const value = await new Promise((resolve, reject) => {
        const tx = db.transaction("words", "readonly");
        const req = tx.objectStore("words").get(String(word || "").toLowerCase());
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
      try { db.close(); } catch { /* уже закрыта */ }
      return value instanceof Blob ? value : (value?.blob instanceof Blob ? value.blob : null);
    } catch { return null; }
  }

  async function saveCachedPronBlob(word, blob, source = "dictionaryapi") {
    if (!(blob instanceof Blob)) return false;
    try {
      const db = await openPronAudioDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction("words", "readwrite");
        tx.objectStore("words").put({ blob, source, savedAt: Date.now() }, String(word || "").toLowerCase());
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      try { db.close(); } catch { /* уже закрыта */ }
      return true;
    } catch { return false; }
  }

  async function fetchDictionaryWordAudio(word) {
    const apiUrl = dictionaryApiUrl(word);
    if (!apiUrl) return { blob: null, url: null };
    try {
      const response = await fetch(apiUrl, { headers: { Accept: "application/json" } });
      if (!response.ok) return { blob: null, url: null };
      const data = await response.json();
      const url = selectUkAudioUrl(data);
      if (!url) return { blob: null, url: null };
      try {
        const audioResponse = await fetch(url, { mode: "cors" });
        if (!audioResponse.ok) return { blob: null, url };
        const blob = await audioResponse.blob();
        if (!blob.size) return { blob: null, url };
        await saveCachedPronBlob(word, blob, "dictionaryapi");
        return { blob, url };
      } catch { return { blob: null, url }; }
    } catch { return { blob: null, url: null }; }
  }

  function setStudioBadge(text, badge = studioBadge) {
    if (!badge || !badge.isConnected) return;
    badge.textContent = String(text || "Голос устройства");
    badge.dataset.source = text === "Британская запись" ? "studio" : "tts";
  }

  function releaseStudioAudio() {
    try { studioAudio?.pause?.(); } catch { /* уже остановлен */ }
    if (studioAudioUrl) { try { URL.revokeObjectURL(studioAudioUrl); } catch { /* уже освобождён */ } }
    studioAudioUrl = "";
    studioAudio = null;
  }

  async function playPronBlob(blob, badge = studioBadge) {
    if (!(blob instanceof Blob)) return false;
    releaseStudioAudio();
    studioAudioUrl = URL.createObjectURL(blob);
    studioAudio = new Audio(studioAudioUrl);
    studioAudio.addEventListener("ended", () => releaseStudioAudio(), { once: true });
    studioAudio.addEventListener("error", () => releaseStudioAudio(), { once: true });
    try { await studioAudio.play(); setStudioBadge("Британская запись", badge); return true; }
    catch { releaseStudioAudio(); return false; }
  }

  function speakBritish(text, badge = studioBadge) {
    playback.claimFocus("pronunciation");
    const phrase = String(text || "").slice(0, 300);
    try {
      const synth = window.speechSynthesis;
      if (!synth) { setStudioBadge("Голос устройства", badge); speakFallback(phrase); return false; }
      synth.cancel();
      const utterance = new SpeechSynthesisUtterance(phrase);
      utterance.lang = "en-GB";
      utterance.rate = 0.88;
      const voices = typeof synth.getVoices === "function" ? synth.getVoices() : [];
      const gb = voices.filter(voice => /^en[-_]GB$/i.test(voice.lang || "") || /^en[-_]GB/i.test(voice.lang || ""));
      const preferred = ["Emma", "George", "Google UK English Female", "Google UK English Male", "Daniel", "Kate", "Serena"];
      const chosen = gb.find(voice => preferred.some(name => String(voice.name || "").includes(name))) || gb[0];
      if (chosen) utterance.voice = chosen;
      setStudioBadge("Голос устройства", badge);
      synth.speak(utterance);
      return true;
    } catch { setStudioBadge("Голос устройства", badge); speakFallback(phrase); return false; }
  }

  async function playStudioWord(word, button = null, badge = studioBadge) {
    const clean = String(word || "").trim();
    if (!clean) return false;
    playback.claimFocus("pronunciation");
    if (button) { button.classList.add("is-playing"); button.setAttribute("aria-pressed", "true"); }
    const done = () => { if (button) { button.classList.remove("is-playing"); button.removeAttribute("aria-pressed"); } };
    try {
      const cached = await readCachedPronBlob(clean);
      if (cached && await playPronBlob(cached, badge)) return true;
      const found = await fetchDictionaryWordAudio(clean);
      if (found.blob && await playPronBlob(found.blob, badge)) return true;
      if (found.url) {
        releaseStudioAudio();
        studioAudio = new Audio(found.url);
        studioAudio.addEventListener("ended", () => releaseStudioAudio(), { once: true });
        studioAudio.addEventListener("error", () => releaseStudioAudio(), { once: true });
        try { await studioAudio.play(); setStudioBadge("Британская запись", badge); return true; } catch { releaseStudioAudio(); }
      }
      const clip = pronClipFor(pronManifest, clean);
      if (clip) {
        const ok = await playClip(clip, button);
        if (ok) { setStudioBadge("Британская запись", badge); return true; }
      }
      setStudioBadge("Голос устройства", badge);
      speakBritish(clean, badge);
      return true;
    } finally { done(); }
  }

  async function downloadPronunciationAudio(onProgress) {
    const words = uniquePronunciationWords(PRONUNCIATION_PHONEMES);
    let saved = 0;
    for (let index = 0; index < words.length; index += 1) {
      const word = words[index];
      const cached = await readCachedPronBlob(word);
      if (cached) saved += 1;
      else {
        const found = await fetchDictionaryWordAudio(word);
        if (found.blob) saved += 1;
      }
      try { onProgress?.(saved, words.length, word); } catch { /* прогресс необязателен */ }
    }
    return { saved, total: words.length };
  }

  async function startRecording(referenceText, button, vuFill) {
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Микрофон не поддерживается");
      mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported?.("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus" : "";
      mediaRecorder = mime ? new MediaRecorder(mediaStream, { mimeType: mime }) : new MediaRecorder(mediaStream);
      chunks = [];
      mediaRecorder.addEventListener("dataavailable", event => { if (event.data && event.data.size) chunks.push(event.data); });
      mediaRecorder.addEventListener("stop", () => {
        lastRecording = new Blob(chunks, { type: mediaRecorder?.mimeType || "audio/webm" });
        notify("Запись готова: послушайте её или отправьте на разбор.");
      });
      mediaRecorder.start();
      recording = true;
      playback.claimRecording(true);
      button.textContent = "■ Стоп";
      startVu(vuFill);
      void referenceText;
    } catch (error) {
      notify("Микрофон недоступен: " + (error?.message || "нет разрешения"));
      recording = false;
      playback.claimRecording(false);
    }
  }

  function primeAudioContext() {
    try {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return null;
      if (!audioCtx) audioCtx = new AudioCtor();
      if (audioCtx.state === "suspended") void audioCtx.resume?.();
      return audioCtx;
    } catch { return null; }
  }

  function startVu(fill) {
    try {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return;
      audioCtx = primeAudioContext() || new AudioCtor();
      const source = audioCtx.createMediaStreamSource(mediaStream);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      const tick = () => {
        if (!analyser) return;
        analyser.getByteTimeDomainData(data);
        let peak = 0;
        for (let index = 0; index < data.length; index += 1) peak = Math.max(peak, Math.abs(data[index] - 128) / 128);
        fill.style.width = Math.round(Math.min(100, peak * 140)) + "%";
        rafHandle = requestAnimationFrame(tick);
      };
      tick();
    } catch { /* визуализация не критична */ }
  }

  function stopRecording() {
    try { if (mediaRecorder && mediaRecorder.state !== "inactive") mediaRecorder.stop(); } catch { /* уже остановлен */ }
    recording = false;
    playback.claimRecording(false);
    if (rafHandle) { cancelAnimationFrame(rafHandle); rafHandle = 0; }
    if (analyser) analyser = null;
    if (audioCtx) { try { audioCtx.close(); } catch { /* контекст уже закрыт */ } audioCtx = null; }
    if (mediaStream) { for (const track of mediaStream.getTracks()) track.stop(); mediaStream = null; }
  }

  function playRecording() {
    if (!lastRecording) { notify("Сначала запишите фразу."); return; }
    /* v5.13 (I-06): прежний blob:-URL освобождается, новый — на ended/error/abort. */
    if (playbackUrl) { try { URL.revokeObjectURL(playbackUrl); } catch { /* уже освобождён */ } playbackUrl = ""; }
    const url = URL.createObjectURL(lastRecording);
    playbackUrl = url;
    const release = () => {
      try { URL.revokeObjectURL(url); } catch { /* уже освобождён */ }
      if (playbackUrl === url) playbackUrl = "";
    };
    playback.claimFocus("pronunciation");
    const audio = new Audio(url);
    playbackAudio = audio;
    audio.addEventListener("ended", release, { once: true });
    audio.addEventListener("error", release, { once: true });
    audio.addEventListener("abort", release, { once: true });
    void audio.play().catch(() => { release(); notify("Не удалось воспроизвести запись."); });
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      try {
        const reader = new FileReader();
        reader.onload = () => {
          const text = String(reader.result || "");
          const comma = text.indexOf(",");
          resolve(comma >= 0 ? text.slice(comma + 1) : "");
        };
        reader.onerror = () => reject(new Error("Не удалось прочитать запись."));
        reader.readAsDataURL(blob);
      } catch (error) { reject(error); }
    });
  }

  async function analyzeCurrent(referenceText, host) {
    const text = String(referenceText || "").trim();
    if (!text) { notify("Введите фразу для разбора."); return; }
    /* v4.4 (P0-4): без записи разбор не запускается — раньше ИИ «разбирал» текст и
       возвращал выдуманную разборчивость. */
    if (!lastRecording) { notify("Сначала запишите фразу: разбор идёт по вашему реальному аудио."); return; }
    const ai = ctx.app?.aiTutor;
    if (!ai || typeof ai.callAudioJson !== "function") { notify("Аудиоразбор недоступен: ИИ-слой не загружен или не поддерживает звук."); return; }
    const prompt = buildPronunciationPrompt(text, prefs.accent);
    const note = el("p", { class: "pron-muted", text: "Слушаю запись…" });
    const feedbackHost = host.querySelector(".pron-feedback-host") || host;
    feedbackHost.replaceChildren(note);
    try {
      const audioBase64 = await blobToBase64(lastRecording);
      if (!audioBase64) throw new Error("запись пустая");
      const { data } = await ai.callAudioJson({
        system: prompt.system,
        user: prompt.user,
        audioBase64,
        mimeType: lastRecording.type || "audio/webm",
        maxTokens: 1200,
        timeoutMs: 45000
      });
      const parsed = parsePronunciationFeedback(data);
      if (!parsed || !parsed.words.length) throw new Error("модель вернула ответ без разбора слов");
      renderFeedback(parsed, host);
      if (Number.isFinite(parsed.clarity)) saveProgress(parsed);
    } catch (error) {
      const reason = error?.name === "AbortError" ? "ИИ не ответил вовремя" : (error?.message || "нет сети или ключа");
      feedbackHost.replaceChildren(el("p", { class: "pron-muted", "data-testid": "pron-error", text: "Разбор не выполнен: " + reason + ". Запись сохранена — можно повторить или послушать её." }));
    }
  }

  function saveProgress(feedback) {
    const progress = readJson(PRON_PROGRESS_LS, {});
    const data = progress && typeof progress === "object" ? progress : {};
    const sessions = Array.isArray(data.sessions) ? data.sessions : [];
    sessions.unshift({ at: Date.now(), clarity: feedback.clarity });
    writeJson(PRON_PROGRESS_LS, { ...data, sessions: sessions.slice(0, 50) });
  }

  /* Микширование каналов в моно: чистый помощник, тестируется без DOM. */
  function mixToMono(channels) {
    const list = Array.isArray(channels) ? channels.filter(item => item && typeof item.length === "number") : [];
    if (!list.length) return new Float32Array(0);
    const length = list[0].length;
    const out = new Float32Array(length);
    for (let index = 0; index < length; index += 1) {
      let sum = 0;
      for (const channel of list) sum += Number(channel[index]) || 0;
      out[index] = sum / list.length;
    }
    return out;
  }

  function contourSvg(feedback) {
    /* v4.4 (P0-4): никакой синтетической синусоиды. Контур строится по РЕАЛЬНОЙ записи,
       декодированной через AudioContext.decodeAudioData; без записи — честная пустота. */
    const host = el("div", { class: "pron-contour-host", "data-testid": "pron-contour-host" });
    void feedback;
    if (!lastRecording) {
      host.append(el("p", { class: "pron-muted", "data-testid": "pron-contour-empty", text: "Запишите голос, чтобы увидеть контур интонации." }));
      return host;
    }
    const build = async () => {
      try {
        const AudioCtor = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtor) throw new Error("AudioContext недоступен");
        const raw = await lastRecording.arrayBuffer();
        const decoder = new AudioCtor();
        const decoded = await decoder.decodeAudioData(raw);
        const channels = [];
        for (let index = 0; index < decoded.numberOfChannels; index += 1) channels.push(decoded.getChannelData(index));
        const samples = mixToMono(channels);
        try { await decoder.close(); } catch { /* контекст уже закрыт */ }
        if (!samples.length) throw new Error("запись пустая");
        host.append(paintContour(extractPitchContour(samples, decoded.sampleRate, 40)));
      } catch (error) {
        host.append(el("p", { class: "pron-muted", "data-testid": "pron-contour-error", text: "Контур не построен: " + (error?.message || "запись не декодирована") + "." }));
      }
    };
    void build();
    return host;
  }

  function paintContour(contour) {
    const root = svgEl("svg", { viewBox: "0 0 320 96", class: "pron-contour", role: "img", "aria-label": "Контур громкости и тона", "data-testid": "pron-contour" });
    root.append(svgEl("line", { x1: "6", y1: "80", x2: "314", y2: "80", class: "pron-contour-axis" }));
    const toX = index => 6 + (index / (contour.length - 1)) * 308;
    const volPath = contour.map((point, index) => (index === 0 ? "M" : "L") + toX(index).toFixed(1) + " " + (80 - point.volume * 64).toFixed(1)).join(" ");
    root.append(svgEl("path", { d: volPath, class: "pron-contour-volume" }));
    const voiced = contour.filter(point => point.voiced && point.pitch > 0);
    if (voiced.length > 1) {
      const max = Math.max(...voiced.map(point => point.pitch));
      const min = Math.min(...voiced.map(point => point.pitch));
      const span = Math.max(1, max - min);
      const pitchPath = contour.map((point, index) => {
        const y = point.pitch > 0 ? 72 - ((point.pitch - min) / span) * 52 : 80;
        return (index === 0 ? "M" : "L") + toX(index).toFixed(1) + " " + y.toFixed(1);
      }).join(" ");
      root.append(svgEl("path", { d: pitchPath, class: "pron-contour-pitch" }));
    }
    return root;
  }

  function renderFeedback(feedback, host) {
    if (!feedback) return;
    lastFeedback = feedback;
    const target = host.querySelector(".pron-feedback-host") || host;
    target.replaceChildren();
    const card = el("section", { class: "pron-result", "data-testid": "pron-result" });
    const score = el("div", { class: "pron-score" });
    if (Number.isFinite(feedback.clarity)) {
      score.append(
        el("span", { class: "pron-score-value", text: String(feedback.clarity) }),
        el("span", { class: "pron-score-label", text: "разборчивость / 100 · ориентир" })
      );
    } else {
      score.append(el("span", { class: "pron-score-label", "data-testid": "pron-no-score", text: "Модель не дала общую оценку разборчивости — смотрите разбор слов ниже." }));
    }
    card.append(score);
    card.append(contourSvg(feedback));

    if (feedback.words.length) {
      const words = el("div", { class: "pron-words" });
      for (const item of feedback.words) {
        const chip = el("button", { type: "button", class: "pron-word", "data-status": item.status, "data-testid": "pron-word-" + item.status });
        chip.append(el("span", { class: "pron-word-text", text: item.word }));
        if (item.phoneme_ipa) chip.append(el("span", { class: "pron-word-ipa", text: item.phoneme_ipa }));
        chip.addEventListener("click", () => showWordTip(item));
        words.append(chip);
      }
      card.append(words);
    }

    if (feedback.rhythm) card.append(el("p", { class: "pron-rhythm", text: feedback.rhythm }));

    if (feedback.drills.length) {
      const drills = el("div", { class: "pron-drills" });
      const go = el("button", { type: "button", class: "pron-primary", "data-testid": "pron-drill-weak", text: "🎯 Отработать слабые звуки" });
      go.addEventListener("click", () => { mode = "sound"; paint(); notify("Открыт каталог звуков: выберите проблемный звук."); });
      drills.append(el("span", { class: "pron-muted", text: feedback.drills.join(" · ") }), go);
      card.append(drills);
    }
    target.append(card);
  }

  function showWordTip(item) {
    const dialog = el("dialog", { class: "pron-dialog", "aria-label": "Разбор слова" });
    const head = el("div", { class: "pron-dialog-head" });
    const close = el("button", { type: "button", text: "Закрыть" });
    close.addEventListener("click", () => dialog.close());
    head.append(el("h2", { text: item.word }), close);
    dialog.append(head);
    if (item.heard_as) dialog.append(el("p", { class: "pron-muted", text: "Прозвучало как: " + item.heard_as }));
    if (item.tip_ru) dialog.append(el("p", { class: "pron-tip", text: item.tip_ru }));
    const guide = guideForPhoneme(item.phoneme_ipa);
    if (guide) {
      const art = el("div", { class: "pron-detail-art" });
      art.append(buildArticulationSvg(guide));
      dialog.append(art, el("p", { class: "pron-muted", text: guide.tip }));
    }
    const again = el("button", { type: "button", class: "pron-primary", text: "🎙 Перезаписать слово" });
    again.addEventListener("click", () => { dialog.close(); speak(item.word); });
    dialog.append(again);
    document.body.append(dialog);
    dialog.addEventListener("close", () => dialog.remove());
    dialog.showModal();
  }

  function openSettings() {
    const dialog = el("dialog", { class: "pron-dialog", "aria-label": "Настройки тренажёра" });
    const head = el("div", { class: "pron-dialog-head" });
    const close = el("button", { type: "button", text: "Закрыть" });
    close.addEventListener("click", () => dialog.close());
    head.append(el("h2", { text: "Настройки произношения" }), close);
    const body = el("div", { class: "pron-settings" });

    const accentRow = el("div", { class: "pron-settings-row" });
    accentRow.append(el("span", { class: "pron-settings-label", text: "Целевой акцент" }));
    const accentChips = el("div", { class: "pron-chips" });
    for (const item of PRON_ACCENTS) {
      const btn = el("button", { type: "button", class: "pron-chip", "data-testid": "pron-accent-" + item.id, text: item.label });
      if (prefs.accent === item.id) btn.classList.add("is-active");
      btn.addEventListener("click", () => { prefs = writePrefs({ accent: item.id }); paint(); });
      accentChips.append(btn);
    }
    accentRow.append(accentChips);
    body.append(accentRow);

    const azureKey = el("input", { type: "password", class: "pron-input", "data-testid": "pron-azure-key", placeholder: "Azure Speech Key (необязательно)", "aria-label": "Azure Speech Key" });
    azureKey.value = prefs.azureKey;
    const azureRegion = el("input", { type: "text", class: "pron-input", "data-testid": "pron-azure-region", placeholder: "Azure Region, например westeurope", "aria-label": "Azure Region" });
    azureRegion.value = prefs.azureRegion;
    const saveAzure = el("button", { type: "button", class: "pron-btn", text: "Сохранить ключ Azure" });
    saveAzure.addEventListener("click", () => { prefs = writePrefs({ azureKey: azureKey.value.trim(), azureRegion: azureRegion.value.trim() }); notify("Ключ Azure сохранён локально."); });
    body.append(
      el("p", { class: "pron-muted", "data-testid": "pron-azure-note", text: "Azure Speech Pronunciation Assessment в этой версии НЕ подключён: ключ сохраняется локально, но разбор всегда идёт через Gemini Audio по вашей записи. Без ключа Gemini доступны запись, прослушивание и локальный контур интонации." }),
      azureKey, azureRegion, saveAzure
    );
    const offlineRow = el("div", { class: "pron-offline-row" });
    const totalWords = uniquePronunciationWords(PRONUNCIATION_PHONEMES).length;
    const offline = el("button", { type: "button", class: "pron-btn", "data-testid": "pron-download-audio", text: "Скачать аудио слов офлайн" });
    const offlineProgress = el("p", { class: "pron-muted", "data-testid": "pron-download-progress", "aria-live": "polite", text: `Скачано: 0 / ${totalWords} слов` });
    offline.addEventListener("click", () => {
      if (offline.disabled) return;
      offline.disabled = true;
      offline.textContent = "Скачиваю…";
      void downloadPronunciationAudio((saved, total) => {
        offlineProgress.textContent = `Скачано: ${saved} / ${total} слов`;
      }).then(result => {
        offline.textContent = "Скачать аудио слов офлайн";
        offlineProgress.textContent = `Скачано: ${result.saved} / ${result.total} слов`;
        notify(`Офлайн-аудио: ${result.saved} из ${result.total} слов готовы.`);
      }).catch(() => {
        offline.disabled = false;
        offline.textContent = "Скачать аудио слов офлайн";
        notify("Не удалось скачать аудио слов. Проверьте сеть и попробуйте снова.");
      }).finally(() => { offline.disabled = false; });
    });
    offlineRow.append(offline, offlineProgress);
    body.append(el("h3", { class: "pron-studio-h3", text: "Офлайн-аудио" }), offlineRow);
    dialog.append(head, body);
    document.body.append(dialog);
    dialog.addEventListener("close", () => dialog.remove());
    dialog.showModal();
  }

  /* v5.7: слепая тренировка минимальных пар на 60 секунд. */
  let earState = null;
  function earView() {
    const wrap = el("div", { class: "pron-panel", "data-testid": "pron-ear" });
    wrap.append(el("h2", { class: "pron-h2", text: "Слух · 60 секунд" }));
    if (!earState) {
      wrap.append(el("p", { class: "pron-muted", text: "Слово звучит вслепую. Выберите, какое вы услышали, и сразу увидите ответ. Можно повторить вслух и сравнить." }));
      const list = el("div", { class: "pron-ear-contrasts" });
      for (const c of BLIND_PAIR_CONTRASTS) list.append(el("span", { class: "pron-ear-chip", text: c.ipa }));
      const start = el("button", { type: "button", class: "pron-primary", "data-testid": "pron-ear-start", text: "Начать минуту" });
      start.addEventListener("click", () => { earState = { rounds: buildBlindPairSession(Math.random, 10), index: 0, score: 0, answered: false, deadline: Date.now() + BLIND_PAIR_SECONDS * 1000, timer: 0 }; paint(); playEarTarget(); });
      wrap.append(list, start);
      return wrap;
    }
    const st = earState;
    clearInterval(st.timer);
    if (st.index >= st.rounds.length || Date.now() >= st.deadline) {
      wrap.append(el("p", { class: "pron-ear-result", text: `Угадано ${st.score} из ${Math.min(st.index + (st.answered ? 0 : 0), st.rounds.length)}` }), el("p", { class: "pron-muted", text: "Короткие ежедневные минуты работают лучше одной длинной." }));
      const again = el("button", { type: "button", class: "pron-primary", text: "Ещё минуту" });
      again.addEventListener("click", () => { earState = null; paint(); });
      wrap.append(again);
      return wrap;
    }
    const round = st.rounds[st.index];
    const left = el("p", { class: "pron-muted", role: "timer" });
    const tick = () => { const sec = Math.max(0, Math.ceil((st.deadline - Date.now()) / 1000)); left.textContent = `Осталось ${sec} с · ${st.index + 1} / ${st.rounds.length}`; if (sec <= 0) { clearInterval(st.timer); if (earState === st) paint(); } };
    tick(); st.timer = setInterval(tick, 1000);
    const listen = el("button", { type: "button", class: "pron-primary", "data-testid": "pron-ear-listen", text: "▶ Слушать вслепую" });
    listen.addEventListener("click", playEarTarget);
    const options = el("div", { class: "pron-ear-options" });
    const fb = el("div", { class: "pron-ear-feedback", "aria-live": "polite" });
    for (const word of round.options) {
      const b = el("button", { type: "button", class: "pron-ear-option", "data-testid": "pron-ear-option", text: word });
      b.addEventListener("click", () => {
        if (st.answered) return; st.answered = true;
        const ok = checkBlindPair(round, word); if (ok) st.score++;
        for (const o of options.children) { o.disabled = true; if (checkBlindPair(round, o.textContent)) o.classList.add("is-correct"); }
        if (!ok) b.classList.add("is-wrong");
        fb.replaceChildren(el("p", { class: "pron-ear-verdict", text: (ok ? "Верно: " : "Звучало: ") + round.target + "  ·  " + round.ipa }));
        const row = el("div", { class: "pron-ref-row" });
        const hear = el("button", { type: "button", class: "pron-btn", text: "🔊 " + round.pair[0] + " / " + round.pair[1] });
        hear.addEventListener("click", () => { speak(round.pair[0]); setTimeout(() => speak(round.pair[1]), 900); });
        const rec = el("button", { type: "button", class: "pron-btn", "data-testid": "pron-ear-record", text: "🎙 Повторить" });
        rec.addEventListener("click", () => { if (recording) { stopRecording(); rec.textContent = "🎙 Повторить"; return; } primeAudioContext(); void startRecording(round.target, rec, { style: {} }); });
        const mine = el("button", { type: "button", class: "pron-btn", text: "🎙 Моя запись" });
        mine.addEventListener("click", playRecording);
        const next = el("button", { type: "button", class: "pron-primary", text: "Дальше" });
        next.addEventListener("click", () => { st.index++; st.answered = false; paint(); if (earState === st && st.index < st.rounds.length && Date.now() < st.deadline) playEarTarget(); });
        row.append(hear, rec, mine);
        fb.append(row, next);
      });
      options.append(b);
    }
    wrap.append(left, listen, options, fb);
    return wrap;
  }
  function playEarTarget() {
    if (!earState || earState.index >= earState.rounds.length) return;
    speak(earState.rounds[earState.index].target);
  }

  function paint() {
    const body = mode === "sound" ? soundView() : mode === "srs" ? srsView() : mode === "ear" ? earView() : diagView();
    const studioNote = studioChecked && !pronManifest
      ? el("p", { class: "pron-muted pron-studio-note", "data-testid": "pron-studio-note", role: "status", text: "Студийные эталоны пока не установлены — слова озвучивает системный голос устройства. Всё остальное работает как обычно." })
      : null;
    root.replaceChildren(...[header(), modeTabs(), studioNote, body].filter(Boolean));
  }

  paint();
  container.replaceChildren(root);
  const cleanup = () => { closePhonemeSheet(); releaseStudioAudio(); stopRecording(); stopClip(); try { playbackAudio?.pause(); } catch { /* ok */ } unregisterPlayback(); };
  mounted = { root, cleanup };
  return () => unmount();
}

export function unmount() {
  if (!mounted) return;
  try { mounted.cleanup?.(); } catch { /* уже остановлено */ }
  mounted.root.remove();
  mounted = null;
}











