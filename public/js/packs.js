





/* v5.1: офлайн-пакеты данных — общий ленивый менеджер и чистые помощники.
   Ничего из public/data/ и public/audio/ не входит в SHELL_PATHS: каждый файл грузится по первому обращению,
   живёт в памяти модуля (без повторных fetch) и кэшируется Service Worker-ом в ear-packs-*.
   Любая ошибка (нет файла, нет сети) превращается в null — вызывающий код тихо скрывает блок или берёт фолбэк.
   Разметка — только createElement/textContent (Zero-XSS). */

import { ensurePersistentStorage } from "./storage.js";

export const PACKS_VERSION = 2;
export const PACKS_CACHE = "ear-packs-v2";
/* v5.51: пакетные JSON живут в том же DATA_CACHE, что и данные оболочки. */
export const DATA_CACHE = "ear-data-v551-1";

export const PACK_FILES = Object.freeze({
  ruEnMeta: "./data/dict_ru_en/ru_en_meta.json",
  ruEnForms: "./data/dict_ru_en/forms.json",
  cefr: "./data/ielts_pro/cefr_levels.json",
  britfone: "./data/ielts_pro/britfone_ipa.json",
  nuance: "./data/ielts_pro/en_nuance.json",
  collocations: "./data/ielts_pro/collocations_formulas.json",
  tatoeba: "./data/ielts_pro/tatoeba_examples.json",
  lexicon: "./data/ielts/ielts_c1_lexicon.json",
  part2: "./data/ielts/ielts_part2_bank.json",
  dualIndex: "./data/dual_coding/index.json",
  /* v5.79: Dual Coding v2 — атлас 254 листов. Индекс (~391 КБ) грузится один раз
     за сессию, а кредиты (~120 КБ) — строго по требованию (кнопка © или зум фото). */
  dualV2Manifest: "./data/dual_coding/v2/manifest.json",
  dualV2Index: "./data/dual_coding/v2/index.json",
  dualV2Credits: "./data/dual_coding/v2/CREDITS_VISUALS.json",
  quotes: "./data/quotes_verified.json",
  /* v5.50: консенсус частотности — компактный файл (~364 КБ), только лениво. */
  freqConsensus: "./data/freq_consensus.json",
  /* v5.50: словоформы EN для лемматизации в «Разборе текста» (лениво, по требованию). */
  enForms: "./data/dict/forms.json",
  pronManifest: "./audio/pronunciation/manifest.json",
  listeningManifest: "./audio/ielts_listening/manifest.json"
});

const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const hasOwn = (o, k) => isObj(o) && Object.prototype.hasOwnProperty.call(o, k);
const str = (v, max = 400) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/* ---------- безопасные пути и ленивая загрузка ---------- */
const SAFE_PACK_PATH = /^\.\/(?:data|audio)\/[A-Za-z0-9_%-]+(?:\/[A-Za-z0-9_%-]+)*\.(?:json|webp|m4a)$/;
export function safePackPath(path) {
  return typeof path === "string" && SAFE_PACK_PATH.test(path) && !path.includes("..") && !path.includes("%2F") && !path.includes("%2f");
}

const jsonMemo = new Map();   // path → Promise<data|null>
const jsonValue = new Map();  // path → data (синхронный peek)

export function resetPackMemo() { jsonMemo.clear(); jsonValue.clear(); for (const url of audioMemo.values()) { try { globalThis.URL?.revokeObjectURL?.(url); } catch { /* не критично */ } } audioMemo.clear(); }
export function peekPackJson(path) { return jsonValue.has(path) ? jsonValue.get(path) : null; }

export async function loadPackJson(path, fetchImpl = globalThis.fetch?.bind(globalThis)) {
  if (!safePackPath(path) || typeof fetchImpl !== "function") return null;
  if (jsonMemo.has(path)) return jsonMemo.get(path);
  const task = (async () => {
    try {
      const response = await fetchImpl(path);
      if (!response || !response.ok) { return { __miss: response?.status === 404 }; }
      const data = await response.json();
      return { data };
    } catch { return { __miss: false }; }
  })().then(result => {
    if (result && "data" in result) { jsonValue.set(path, result.data); return result.data; }
    /* 404 запоминаем (файла нет — не долбим сервер), сетевую ошибку — нет: повторим позже. */
    if (!result?.__miss) jsonMemo.delete(path);
    return null;
  });
  jsonMemo.set(path, task);
  return task;
}

/* Аудио пакетов грузится целиком (без Range) и играет из blob: так работает офлайн и не зависит от Range в Service Worker. */
const audioMemo = new Map();
const AUDIO_LIMIT = 48;
export async function loadPackAudioUrl(path, fetchImpl = globalThis.fetch?.bind(globalThis)) {
  if (!safePackPath(path) || !path.endsWith(".m4a") || typeof fetchImpl !== "function") return "";
  if (audioMemo.has(path)) { const url = audioMemo.get(path); audioMemo.delete(path); audioMemo.set(path, url); return url; }
  try {
    const response = await fetchImpl(path);
    if (!response?.ok) return "";
    const blob = await response.blob();
    if (!blob.size || !globalThis.URL?.createObjectURL) return "";
    const url = URL.createObjectURL(new Blob([blob], { type: "audio/mp4" }));
    audioMemo.set(path, url);
    while (audioMemo.size > AUDIO_LIMIT) {
      const [oldPath, oldUrl] = audioMemo.entries().next().value;
      audioMemo.delete(oldPath);
      try { URL.revokeObjectURL(oldUrl); } catch { /* не критично */ }
    }
    return url;
  } catch { return ""; }
}

/* ---------- ПАКЕТ 1: RU → EN ---------- */
export const RU_EN_POS_LABELS = Object.freeze({ n: "сущ.", v: "глаг.", adj: "прил.", adv: "нареч.", phr: "фраза", prep: "предлог", conj: "союз", pron: "местоим.", num: "числит.", intj: "межд.", part: "частица", det: "опред.", art: "артикль" });
export function ruEnPosLabel(pos) { const key = String(pos ?? "").toLowerCase(); return RU_EN_POS_LABELS[key] || key || ""; }

export function normalizeRuWord(word) { return String(word ?? "").normalize("NFC").trim().toLowerCase().replace(/\s+/g, " "); }
export function ruShardLetter(lemma) { const ch = Array.from(normalizeRuWord(lemma))[0] || ""; return /^[\u0400-\u04FF]$/.test(ch) ? ch : ""; }
export function ruShardPath(letter) { return /^[\u0400-\u04FF]$/.test(letter || "") ? "./data/dict_ru_en/shards/" + encodeURIComponent(letter) + ".json" : ""; }

/* Чистый поиск. shardMap: { "к": { "книга": { s: [["n","book"]], z: 5.4 } } } (подгруженные шарды), formsMap: { "книгой": "книга" }. */
export function lookupRuEn(word, shardMap, formsMap) {
  const query = normalizeRuWord(word);
  if (!query || !isObj(shardMap)) return null;
  const yo = query.replace(/ё/g, "е");
  const candidates = [...new Set([query, yo])];
  const fromShard = (lemma) => {
    const letter = ruShardLetter(lemma);
    const shard = letter && hasOwn(shardMap, letter) ? shardMap[letter] : null;
    if (!hasOwn(shard, lemma)) return null;
    const entry = shard[lemma];
    const senses = (Array.isArray(entry?.s) ? entry.s : []).filter(row => Array.isArray(row) && typeof row[1] === "string" && row[1].trim()).map(row => [String(row[0] || ""), String(row[1]).trim()]);
    if (!senses.length) return null;
    return { lemma, senses, zipf: Number.isFinite(entry.z) ? entry.z : null };
  };
  for (const key of candidates) {
    const hit = fromShard(key);
    if (hit) return { query, ...hit, via: key === query ? "direct" : "yo" };
  }
  if (isObj(formsMap)) {
    for (const key of candidates) {
      if (!hasOwn(formsMap, key) || typeof formsMap[key] !== "string") continue;
      const hit = fromShard(normalizeRuWord(formsMap[key]));
      if (hit) return { query, ...hit, via: "form" };
    }
  }
  return null;
}

/* Группировка значений по частям речи для показа: [{ pos, label, items: ["book", "volume"] }]. */
export function groupRuEnSenses(senses) {
  const groups = [];
  for (const [pos, text] of Array.isArray(senses) ? senses : []) {
    let group = groups.find(g => g.pos === pos);
    if (!group) { group = { pos, label: ruEnPosLabel(pos), items: [] }; groups.push(group); }
    for (const item of String(text).split(/\s*[;,]\s*/).map(x => x.trim()).filter(Boolean)) if (!group.items.includes(item)) group.items.push(item);
  }
  return groups;
}

/* Слова русской фразы (для пословного разбора). */
export function splitRuWords(text, max = 12) {
  const found = String(text ?? "").match(/[\u0400-\u04FF]+(?:-[\u0400-\u04FF]+)*/g) || [];
  const out = [];
  for (const word of found) { const key = normalizeRuWord(word); if (key && !out.includes(key)) out.push(key); if (out.length >= max) break; }
  return out;
}

/* Ленивая обёртка: грузит только нужные шарды (по одному на слово) и forms.json — только если прямого попадания нет. */
export async function lookupRuEnLazy(word, { loadJson = loadPackJson } = {}) {
  const query = normalizeRuWord(word);
  if (!query) return null;
  const shardMap = {};
  const need = async lemma => {
    const letter = ruShardLetter(lemma);
    if (!letter || hasOwn(shardMap, letter)) return;
    const data = await loadJson(ruShardPath(letter));
    if (isObj(data)) shardMap[letter] = data;
  };
  for (const key of new Set([query, query.replace(/ё/g, "е")])) await need(key);
  const direct = lookupRuEn(query, shardMap, null);
  if (direct) return direct;
  const forms = await loadJson(PACK_FILES.ruEnForms);
  if (!isObj(forms)) return null;
  for (const key of new Set([query, query.replace(/ё/g, "е")])) {
    if (hasOwn(forms, key) && typeof forms[key] === "string") await need(normalizeRuWord(forms[key]));
  }
  return lookupRuEn(query, shardMap, forms);
}

/* ---------- ПАКЕТЫ 2 и 7: обогащение слова ---------- */
const CEFR_LEVELS = new Set(["A1", "A2", "B1", "B2", "C1", "C2"]);
const LIST_LABELS = Object.freeze({ AWL: "AWL", NAWL: "NAWL", SPOKEN: "Spoken" });
export function parseCefrTags(raw) {
  const tags = (Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : []).map(t => String(t).trim().toUpperCase()).filter(Boolean);
  const level = tags.find(t => CEFR_LEVELS.has(t)) || "";
  const lists = [...new Set(tags.filter(t => hasOwn(LIST_LABELS, t)))].map(t => LIST_LABELS[t]);
  return level || lists.length ? { level, lists } : null;
}
export function cefrBadges(raw) {
  const parsed = parseCefrTags(raw);
  if (!parsed) return [];
  const out = [];
  if (parsed.level) out.push({ text: parsed.level, kind: "level" });
  for (const list of parsed.lists) out.push({ text: list, kind: "list" });
  return out;
}
const REGISTER_LABELS = Object.freeze({ uk: "UK", us: "US", formal: "formal", informal: "informal", literary: "literary", slang: "slang", archaic: "archaic", dated: "dated", technical: "technical", spoken: "spoken" });
export function registerBadges(nuanceEntry) {
  const list = Array.isArray(nuanceEntry?.r) ? nuanceEntry.r : [];
  return [...new Set(list.map(x => String(x).toLowerCase().trim()).filter(x => hasOwn(REGISTER_LABELS, x)))].map(x => ({ text: REGISTER_LABELS[x], kind: "register" }));
}

export function pickIpa(word, britfone, fallback = "") {
  const key = String(word ?? "").trim().toLowerCase();
  const raw = hasOwn(britfone, key) && typeof britfone[key] === "string" ? britfone[key].trim() : "";
  if (raw) return { ipa: /^\/.*\/$/.test(raw) ? raw : "/" + raw.replace(/^\/|\/$/g, "") + "/", source: "britfone" };
  const alt = str(fallback, 120);
  return { ipa: alt, source: alt ? "fallback" : "" };
}

const DUAL_FILE = /^[A-Za-z0-9_-]{1,80}\.webp$/;
export function dualCodingUrl(word, index) {
  const key = String(word ?? "").trim().toLowerCase();
  if (!key || !hasOwn(index, key)) return "";
  const file = index[key]?.file;
  return typeof file === "string" && DUAL_FILE.test(file) ? "./data/dual_coding/" + file : "";
}
export function dualCodingCredit(word, index) {
  const entry = hasOwn(index, String(word ?? "").toLowerCase()) ? index[String(word).toLowerCase()] : null;
  return entry ? [str(entry.author, 80), str(entry.license, 60)].filter(Boolean).join(" · ") : "";
}

/* ---------- v5.79: чистый гибридный резолвер Dual Coding v2 + legacy ---------- */
const DUAL_POS_ALIASES = Object.freeze({
  noun: "n", "noun.": "n", n: "n", "n.": "n", "сущ": "n", "сущ.": "n", "существительное": "n",
  verb: "v", "verb.": "v", v: "v", "v.": "v", "глаг": "v", "глаг.": "v", "глагол": "v",
  adjective: "adj", "adjective.": "adj", adj: "adj", "adj.": "adj", "прил": "adj", "прил.": "adj", "прилагательное": "adj",
  adverb: "adv", "adverb.": "adv", adv: "adv", "adv.": "adv", "нареч": "adv", "нареч.": "adv", "наречие": "adv"
});
export function normalizeDualPos(pos) {
  const key = String(pos ?? "").trim().toLowerCase();
  return hasOwn(DUAL_POS_ALIASES, key) ? DUAL_POS_ALIASES[key] : "";
}
/* Лист атласа: строго целое 0..999, иначе пустая строка (без path traversal). */
export function dualV2SheetUrl(sheet) {
  const valid = typeof sheet === "number" || (typeof sheet === "string" && /^\d{1,4}$/.test(sheet));
  if (!valid) return "";
  const value = Number(sheet);
  if (!Number.isInteger(value) || value < 0 || value > 999) return "";
  return "./data/dual_coding/v2/sheets/s_" + String(value).padStart(3, "0") + ".webp";
}

/* Гибрид: v2 точный key|pos → v2 defaults[key] → legacy 349 слов. Всё чисто и без DOM. */
export function resolveDualCodingVisual(lemma, { pos = "", v2Index = null, legacyIndex = null } = {}) {
  const key = String(lemma ?? "").trim().toLowerCase();
  if (!key) return null;
  const posNorm = normalizeDualPos(pos);
  const items = isObj(v2Index) && isObj(v2Index.items) ? v2Index.items : null;
  if (items) {
    let itemKey = "";
    if (posNorm && hasOwn(items, key + "|" + posNorm)) itemKey = key + "|" + posNorm;
    if (!itemKey) {
      const defaults = isObj(v2Index.defaults) ? v2Index.defaults : null;
      const target = defaults && typeof defaults[key] === "string" ? defaults[key] : "";
      if (target && hasOwn(items, target)) itemKey = target;
    }
    if (itemKey) {
      const tuple = items[itemKey];
      const grid = Number(v2Index.grid) || 4;
      if (Array.isArray(tuple) && tuple.length >= 4) {
        const sheet = Number(tuple[0]), row = Number(tuple[1]), col = Number(tuple[2]);
        const url = dualV2SheetUrl(sheet);
        if (url && Number.isInteger(sheet) && Number.isInteger(row) && Number.isInteger(col) &&
          row >= 0 && row < grid && col >= 0 && col < grid) {
          return {
            kind: "atlas", key: itemKey, lemma: key, sheet, row, col, grid,
            tileSize: Number(v2Index.tileSize) || 256, url,
            tier: String(tuple[3] || ""), style: String(tuple[4] || ""), gloss: String(tuple[5] || "")
          };
        }
      }
    }
  }
  const url = dualCodingUrl(key, legacyIndex);
  if (url) return { kind: "legacy", key, lemma: key, url, credit: dualCodingCredit(key, legacyIndex), tier: "photo", style: "", gloss: "" };
  return null;
}

/* Кредиты фото по ключу элемента v2. Британское licence — основное, license — запасное. */
const creditLookup = new WeakMap();
export function creditForVisualKey(itemKey, creditsJson) {
  if (!isObj(creditsJson)) return null;
  let map = creditLookup.get(creditsJson);
  if (!map) {
    map = new Map();
    for (const photo of Array.isArray(creditsJson.photos) ? creditsJson.photos : []) {
      if (isObj(photo) && typeof photo.key === "string" && !map.has(photo.key)) map.set(photo.key, photo);
    }
    creditLookup.set(creditsJson, map);
  }
  const photo = map.get(String(itemKey ?? ""));
  if (!photo) return null;
  return {
    author: str(photo.author, 120),
    licence: str(photo.licence ?? photo.license, 90),
    title: str(photo.title, 180),
    filePage: str(photo.file_page, 400),
    licenceUrl: str(photo.licence_url ?? photo.license_url, 400)
  };
}

export function collocationsFor(word, data, max = 5) {
  const key = String(word ?? "").trim().toLowerCase();
  const map = data?.collocations;
  if (!key || !hasOwn(map, key) || !Array.isArray(map[key])) return [];
  return [...new Set(map[key].filter(x => typeof x === "string" && x.trim()).map(x => x.trim()))].slice(0, Math.max(0, max));
}
export const FORMULA_SECTIONS = Object.freeze([["core", "Ядро"], ["written", "Письменные"], ["spoken", "Устные"]]);
export function formulasFor(data, section = "all", query = "") {
  const block = isObj(data?.formulas) ? data.formulas : {};
  const q = String(query ?? "").trim().toLowerCase();
  const out = [];
  for (const [id] of FORMULA_SECTIONS) {
    if (section !== "all" && section !== id) continue;
    for (const item of Array.isArray(block[id]) ? block[id] : []) {
      const formula = str(item?.formula), note = str(item?.note);
      if (!formula) continue;
      if (q && !(formula + " " + note).toLowerCase().includes(q)) continue;
      out.push({ section: id, formula, note });
    }
  }
  return out;
}
export function tatoebaFor(word, data, max = 2) {
  const key = String(word ?? "").trim().toLowerCase();
  if (!key || !hasOwn(data, key) || !Array.isArray(data[key])) return [];
  return data[key].filter(p => Array.isArray(p) && typeof p[0] === "string" && typeof p[1] === "string" && p[0].trim() && p[1].trim()).slice(0, Math.max(0, max)).map(p => ({ en: p[0].trim(), ru: p[1].trim() }));
}
const upWord = u => (typeof u === "string" ? u : u?.word);
/* v5.86 (P1-07): служебные основы и неверно переведённые пары не показываются ученику. */
const UPGRADE_NOISY_BASES = new Set(["all", "one", "can"]);
const UPGRADE_BROKEN_PAIRS = new Set(["big>expectant", "campaign>safari", "sick>gruesome", "make>shuffle", "make>shuffling"]);
export function isBrokenUpgrade(base, word) {
  const b = String(base ?? "").trim().toLowerCase();
  return UPGRADE_NOISY_BASES.has(b) || UPGRADE_BROKEN_PAIRS.has(b + ">" + String(word ?? "").trim().toLowerCase());
}
export function upgradesFor(word, lexicon, max = 4) {
  const key = String(word ?? "").trim().toLowerCase();
  const list = Array.isArray(lexicon?.register_upgrade) ? lexicon.register_upgrade : [];
  const out = [];
  for (const entry of list) {
    if (String(entry?.base ?? "").toLowerCase() !== key) continue;
    const ups = (Array.isArray(entry.upgrades) ? entry.upgrades : []).map(u => ({ word: str(upWord(u), 60), zipf: Number.isFinite(u?.zipf) ? u.zipf : null })).filter(u => u.word && u.word.toLowerCase() !== key && !isBrokenUpgrade(key, u.word));
    if (ups.length) out.push({ base: key, pos: str(entry.pos, 12), upgrades: ups.slice(0, max) });
  }
  return out;
}
export function familyFor(word, lexicon) {
  const key = String(word ?? "").trim().toLowerCase();
  const list = Array.isArray(lexicon?.families) ? lexicon.families : [];
  for (const fam of list) {
    const members = (Array.isArray(fam?.members) ? fam.members : []).map(m => str(typeof m === "string" ? m : m?.word, 60)).filter(Boolean);
    if (String(fam?.base ?? "").toLowerCase() === key || members.some(m => m.toLowerCase() === key)) {
      const rest = [...new Set([str(fam.base, 60), ...members].filter(m => m && m.toLowerCase() !== key))];
      if (rest.length) return { base: str(fam.base, 60), pos: str(fam.pos, 12), members: rest.slice(0, 10), ru: (Array.isArray(fam.ru) ? fam.ru : []).map(x => str(x, 80)).filter(Boolean).slice(0, 4) };
    }
  }
  return null;
}
export function nuanceFor(word, data) {
  const key = String(word ?? "").trim().toLowerCase();
  if (!key || !hasOwn(data, key) || !isObj(data[key])) return null;
  const e = data[key];
  const list = v => (Array.isArray(v) ? v.map(x => str(x, 40)).filter(Boolean).slice(0, 8) : []);
  return { register: registerBadges(e), synonyms: list(e.sy), antonyms: list(e.an), etymology: str(e.et, 320) };
}
export function isAcademicLevel(raw) { const p = parseCefrTags(raw); return Boolean(p && (p.level === "C1" || p.level === "C2" || p.lists.includes("AWL") || p.lists.includes("NAWL"))); }

/* ---------- ПАКЕТ 2/7 (Б): IELTS Lab ---------- */
export const PART2_CATEGORY_ORDER = Object.freeze(["people", "places", "events", "technology", "work_study", "books_media", "habits_health", "society"]);
export const PART2_CATEGORY_LABELS = Object.freeze({
  people: "Люди", places: "Места", events: "События", technology: "Технологии", work_study: "Работа и учёба",
  books_media: "Книги и медиа", habits_health: "Привычки и здоровье", society: "Общество"
});
const CATEGORY_ALIASES = Object.freeze({
  tech: "technology", technologies: "technology", work: "work_study", study: "work_study", work_and_study: "work_study", work_education: "work_study", education: "work_study",
  media: "books_media", books: "books_media", book_media: "books_media", books_and_media: "books_media", health: "habits_health", habits: "habits_health", habits_and_health: "habits_health",
  place: "places", event: "events", person: "people"
});
export function normalizeCategoryId(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return "";
  const byLabel = Object.entries(PART2_CATEGORY_LABELS).find(([, label]) => label.toLowerCase() === text.toLowerCase());
  if (byLabel) return byLabel[0];
  const id = text.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  return hasOwn(PART2_CATEGORY_LABELS, id) ? id : (CATEGORY_ALIASES[id] || id || text);
}
export const part2CategoryLabel = id => PART2_CATEGORY_LABELS[normalizeCategoryId(id)] || String(id || "Другое");

const firstArray = (...c) => c.find(Array.isArray) || [];
function pairOf(item) {
  if (typeof item === "string") return item.trim() ? { en: item.trim(), ru: "" } : null;
  if (Array.isArray(item)) return typeof item[0] === "string" && item[0].trim() ? { en: item[0].trim(), ru: str(item[1], 200) } : null;
  if (isObj(item)) { const en = str(item.en || item.phrase || item.collocation || item.text || item.term, 200); return en ? { en, ru: str(item.ru || item.translation || item.tr, 200) } : null; }
  return null;
}
export function normalizePart2Bank(raw) {
  const src = isObj(raw) ? raw : {};
  const cardsRaw = Array.isArray(raw) ? raw : firstArray(src.cards, src.part2, src.topics, src.items, src.cue_cards);
  const cards = [];
  for (const [i, c] of cardsRaw.entries()) {
    if (!isObj(c)) continue;
    const prompt = str(c.prompt || c.topic || c.title, 300);
    if (!prompt) continue;
    const bullets = (Array.isArray(c.bullets) ? c.bullets : Array.isArray(c.points) ? c.points : []).map(b => str(b, 200)).filter(Boolean).slice(0, 6);
    cards.push({
      id: str(c.id, 40) || "p2_" + String(i + 1).padStart(2, "0"),
      category: normalizeCategoryId(c.category || c.cat),
      prompt, bullets,
      c1_vocab: (Array.isArray(c.c1_vocab) ? c.c1_vocab : []).map(pairOf).filter(Boolean).slice(0, 10),
      openers: (Array.isArray(c.openers) ? c.openers : []).map(o => str(typeof o === "string" ? o : o?.text || o?.en, 240)).filter(Boolean).slice(0, 6)
    });
  }
  const markers = [];
  for (const m of firstArray(src.discourse_markers, src.markers)) {
    const o = typeof m === "string" ? { marker: m } : m;
    if (!isObj(o)) continue;
    const marker = str(o.marker || o.phrase || o.text || o.en, 120);
    if (!marker) continue;
    markers.push({ marker, fn: str(o.function || o.func || o.type || o.category || o.fn, 60), ru: str(o.ru || o.translation || o.note, 200), example: str(o.example || o.ex, 240) });
  }
  return { cards, markers };
}
export function part2Categories(cards) {
  const present = new Set((cards || []).map(c => c.category).filter(Boolean));
  const known = PART2_CATEGORY_ORDER.filter(id => present.has(id));
  const other = [...present].filter(id => !PART2_CATEGORY_ORDER.includes(id));
  return [...known, ...other].map(id => ({ id, label: part2CategoryLabel(id) }));
}
export function pickPart2Topics(cards, category = "all") {
  const id = category === "all" || !category ? "all" : normalizeCategoryId(category);
  return (Array.isArray(cards) ? cards : []).filter(c => id === "all" || c.category === id);
}
export function randomPart2Topic(cards, category = "all", rng = Math.random, excludeId = "") {
  const pool = pickPart2Topics(cards, category);
  const list = pool.filter(c => c.id !== excludeId);
  const use = list.length ? list : pool;
  if (!use.length) return null;
  return use[Math.min(use.length - 1, Math.floor((Number(rng()) || 0) * use.length))];
}
export function filterMarkers(markers, fn = "all", query = "") {
  const q = String(query ?? "").trim().toLowerCase();
  return (Array.isArray(markers) ? markers : []).filter(m => (fn === "all" || m.fn === fn) && (!q || (m.marker + " " + m.ru + " " + m.fn).toLowerCase().includes(q)));
}
export const markerFunctions = markers => [...new Set((markers || []).map(m => m.fn).filter(Boolean))];

/* Listening Traps */
const spellNorm = s => String(s ?? "").normalize("NFKC").toLowerCase().replace(/[’‘ʼ]/g, "'").replace(/\s+/g, "").trim();
export function checkSpellingAnswer(input, target) {
  const a = spellNorm(input), b = spellNorm(target);
  if (!a) return { ok: false, status: "empty", mask: [] };
  const mask = Array.from(b).map((ch, i) => ({ ch, ok: Array.from(a)[i] === ch }));
  if (a === b) return { ok: true, status: "exact", mask };
  const typo = Math.abs(a.length - b.length) <= 1 && editDistance(a, b) <= 1;
  return { ok: false, status: typo ? "typo" : "wrong", mask };
}
function editDistance(a, b) {
  const x = Array.from(a), y = Array.from(b);
  let prev = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[y.length];
}
export function listeningClips(manifest, kind) {
  const list = Array.isArray(manifest?.[kind]) ? manifest[kind] : [];
  return list.filter(item => isObj(item) && typeof item.id === "string");
}
export function listeningAudioPath(file) {
  return typeof file === "string" && /^[A-Za-z0-9_-]{1,80}\.m4a$/.test(file) ? "./audio/ielts_listening/" + file : "";
}
const NUMBER_WORDS = Object.freeze({ zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, thousand: 1000 });
export function strictAnswerKey(value) {
  return String(value ?? "").toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();
}
export function strictDistance(a, b) {
  const m = b.length;
  let prev = Array.from({ length: m + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    for (let j = 1; j <= m; j += 1) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[m];
}
/* v5.3 (EDU-04): строгие 5 уровней exact / normalized / typo / partial / wrong.
   Ловушка проверяется ДО мягких совпадений; числа и числительные сравниваются как значения,
   подстрочное совпадение даёт лишь подсказку partial и никогда не ok: true. */
export function checkSelfCorrectionAnswer(input, item) {
  const raw = String(input ?? "").trim();
  const answerRaw = String(item?.answer ?? "").trim();
  const a = strictAnswerKey(raw), answer = strictAnswerKey(answerRaw), distractor = strictAnswerKey(item?.distractor);
  if (!a) return { ok: false, level: "empty", status: "empty" };
  if (distractor && a === distractor) return { ok: false, level: "trap", status: "trap" };
  if (!answer) return { ok: false, level: "wrong", status: "wrong" };
  if (String(input ?? "") === answerRaw) return { ok: true, level: "exact", status: "correct" };
  if (a === answer) return { ok: true, level: "normalized", status: "correct" };
  const numeric = value => /^\d+$/.test(value) || Object.prototype.hasOwnProperty.call(NUMBER_WORDS, value);
  if (numeric(a) && numeric(answer)) {
    const asNumber = value => /^\d+$/.test(value) ? value.replace(/^0+(?=\d)/, "") : String(NUMBER_WORDS[value]);
    if (asNumber(a) === asNumber(answer)) return { ok: true, level: "normalized", status: "correct" };
    return { ok: false, level: "wrong", status: "wrong" };
  }
  if (numeric(answer) && !numeric(a) && /^\d+$/.test(answer)) return { ok: false, level: "wrong", status: "wrong" };
  if (answer.length >= 4 && strictDistance(a, answer) === 1) return { ok: true, level: "typo", status: "correct" };
  if (a.length >= 3 && answer.length >= 3 && (answer.includes(a) || a.includes(answer))) return { ok: false, level: "partial", status: "partial" };
  return { ok: false, level: "wrong", status: "wrong" };
}

/* Register Upgrade B1 → C1 */
export function registerUpgradePool(lexicon) {
  const list = (Array.isArray(lexicon?.register_upgrade) ? lexicon.register_upgrade : []).map(e => ({
    base: str(e?.base, 40), pos: str(e?.pos, 12), zipf: Number.isFinite(e?.zipf_base) ? e.zipf_base : 0,
    upgrades: (Array.isArray(e?.upgrades) ? e.upgrades : []).map(u => ({ word: str(upWord(u), 60), zipf: Number.isFinite(u?.zipf) ? u.zipf : null })).filter(u => u.word && u.word.toLowerCase() !== str(e?.base, 40).toLowerCase() && !isBrokenUpgrade(e?.base, u.word))
  })).filter(e => e.base && e.upgrades.length);
  const common = list.filter(e => e.zipf >= 4);
  return common.length >= 20 ? common : list;
}
const POS_RU = Object.freeze({ n: "сущ.", v: "глаг.", a: "прил.", adj: "прил.", r: "нареч.", adv: "нареч." });
export const upgradePosLabel = pos => POS_RU[String(pos || "").toLowerCase()] || String(pos || "");
export function buildUpgradeRound(pool, rng = Math.random, { excludeBase = "", optionCount = 4 } = {}) {
  const list = (Array.isArray(pool) ? pool : []).filter(e => e.base !== excludeBase);
  if (!list.length) return null;
  const pick = arr => arr[Math.min(arr.length - 1, Math.floor((Number(rng()) || 0) * arr.length))];
  const entry = pick(list);
  const accepted = entry.upgrades.map(u => u.word);
  const correct = pick(entry.upgrades).word;
  const taken = new Set([...accepted, entry.base].map(w => w.toLowerCase()));
  const distractors = [];
  const add = word => { if (distractors.length < optionCount - 1 && !taken.has(word.toLowerCase())) { taken.add(word.toLowerCase()); distractors.push(word); } };
  /* v5.86 (P1-07): отвлекающие варианты — той же части речи; другие берутся, только если своих меньше нужного. */
  const others = list.filter(e => e !== entry);
  const samePos = others.filter(e => e.pos === entry.pos);
  const source = samePos.length >= optionCount - 1 ? samePos : others;
  for (let guard = 0; guard < 80 && distractors.length < optionCount - 1 && source.length; guard++) add(pick(pick(source).upgrades).word);
  for (const e of [...samePos, ...others]) for (const u of e.upgrades) add(u.word);
  const options = [correct, ...distractors];
  for (let i = options.length - 1; i > 0; i--) { const j = Math.min(i, Math.floor((Number(rng()) || 0) * (i + 1))); [options[i], options[j]] = [options[j], options[i]]; }
  return { base: entry.base, pos: entry.pos, accepted, correct, options };
}
export function checkUpgradeAnswer(round, answer) {
  const a = String(answer ?? "").trim().toLowerCase();
  if (!a || !round) return { ok: false };
  return { ok: round.accepted.some(w => w.toLowerCase() === a) };
}

/* ---------- ПАКЕТ 3: произношение Kokoro ---------- */
export const PRON_SOUND_IDS = Object.freeze(["th_voiceless", "th_voiced", "w", "v", "r", "ng", "ae", "e", "ih", "ii", "er", "h", "dark_l", "schwa"]);
export function pronAudioPath(file) {
  return typeof file === "string" && /^[A-Za-z0-9_-]{1,80}\.m4a$/.test(file) ? "./audio/pronunciation/" + file : "";
}
const clipOf = (c, voiceDefault) => {
  if (!isObj(c)) return null;
  const path = pronAudioPath(c.file);
  return path ? { text: str(c.text, 200), file: c.file, path, ms: Number.isFinite(c.ms) ? c.ms : 0, voice: str(c.voice, 20) || voiceDefault } : null;
};
/* kind: "example" | "male" | "twister" | "pair" (index = номер пары, side = "a"|"b"). Возвращает null → вызывающий берёт TTS. */
export function resolvePronClip(manifest, soundId, kind = "example", { index = 0, side = "a" } = {}) {
  const sound = hasOwn(manifest?.sounds, soundId) ? manifest.sounds[soundId] : null;
  if (!isObj(sound)) return null;
  if (kind === "example") return clipOf(sound.example, "bf_emma");
  if (kind === "male") return clipOf(sound.male, "bm_george");
  if (kind === "twister") return clipOf(sound.twister, "bf_emma");
  if (kind === "pair") {
    const pair = Array.isArray(sound.pairs) ? sound.pairs[index] : null;
    return isObj(pair) ? clipOf(pair[side === "b" ? "b" : "a"], "bf_emma") : null;
  }
  return null;
}
/* Клип внутри конкретного звука по тексту (пара/пример/скороговорка); null → фолбэк на TTS. */
export function findPronClipInSound(manifest, soundId, text) {
  const t = String(text ?? "").trim().toLowerCase();
  const sound = hasOwn(manifest?.sounds, soundId) ? manifest.sounds[soundId] : null;
  if (!t || !isObj(sound)) return null;
  for (const kind of ["example", "twister"]) if (String(sound[kind]?.text ?? "").trim().toLowerCase() === t) return resolvePronClip(manifest, soundId, kind);
  for (const [i, pair] of (Array.isArray(sound.pairs) ? sound.pairs : []).entries()) for (const side of ["a", "b"]) if (String(pair?.[side]?.text ?? "").trim().toLowerCase() === t) return resolvePronClip(manifest, soundId, "pair", { index: i, side });
  return null;
}
export function findPronClipByText(manifest, text) {
  const t = String(text ?? "").trim().toLowerCase();
  if (!t || !isObj(manifest?.sounds)) return null;
  for (const [id, sound] of Object.entries(manifest.sounds)) {
    for (const kind of ["example", "twister"]) if (String(sound?.[kind]?.text ?? "").trim().toLowerCase() === t) return resolvePronClip(manifest, id, kind);
    for (const [i, pair] of (Array.isArray(sound?.pairs) ? sound.pairs : []).entries()) for (const side of ["a", "b"]) if (String(pair?.[side]?.text ?? "").trim().toLowerCase() === t) return resolvePronClip(manifest, id, "pair", { index: i, side });
  }
  return null;
}
export function pronunciationFiles(manifest) {
  const out = new Set(); const add = c => { const p = pronAudioPath(c?.file); if (p) out.add(p); };
  for (const sound of Object.values(isObj(manifest?.sounds) ? manifest.sounds : {})) {
    add(sound?.example); add(sound?.male); add(sound?.twister);
    for (const pair of Array.isArray(sound?.pairs) ? sound.pairs : []) { add(pair?.a); add(pair?.b); }
  }
  return [...out];
}
export function listeningFiles(manifest) {
  const out = new Set(); const add = f => { const p = listeningAudioPath(f); if (p) out.add(p); };
  for (const item of listeningClips(manifest, "spelling")) add(item.file);
  for (const item of listeningClips(manifest, "homophones")) for (const w of Array.isArray(item.words) ? item.words : []) add(w?.file);
  for (const item of listeningClips(manifest, "self_correction")) add(item.file);
  return [...out];
}

/* ---------- ПАКЕТ 4: цитаты ---------- */
export const QUOTE_MOODS = Object.freeze([["stoic", "Стоицизм"], ["science", "Наука"], ["classic", "Классика"], ["atmospheric", "Атмосфера"]]);
/* v5.4: runtime-фильтр цитат. В проверенном JSON могли остаться wiki-обрывки
   («См.», «:Категория:», ссылки) и служебные разделы источников; они не должны
   попадать ни в «Цитату дня», ни в «Вдохновение». */
const QUOTE_JUNK_TEXT = /(?:См\.|Категория:|Викитека|Википедия|https?:\/\/|\[\[|\{\{)/i;
const QUOTE_SERVICE_SOURCE = /^(?:статьи о|см\.?\s*также|ссылки|библиография|примечания|литература|о нём|о нем|произведения)(?=$|[\s:—–·.,;])/i;
export function isUsableQuote(quote) {
  if (!isObj(quote)) return false;
  const text = str(quote.text, 700).trim();
  const source = str(quote.source, 220).trim();
  if (text.length < 30) return false;
  if (QUOTE_JUNK_TEXT.test(text)) return false;
  if (source && QUOTE_SERVICE_SOURCE.test(source)) return false;
  return true;
}
export function normalizeQuotes(raw) {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.quotes) ? raw.quotes : [];
  const seen = new Set(), out = [];
  for (const q of list) {
    if (!isObj(q)) continue;
    const text = str(q.text, 700), author = str(q.author, 120), source = str(q.source, 220);
    if (!text || !author || !isUsableQuote({ text, source })) continue;
    const id = str(q.id, 60) || "q_" + out.length;
    if (seen.has(id)) continue; seen.add(id);
    out.push({ id, text, author, source, mood: QUOTE_MOODS.some(([m]) => m === q.mood) ? q.mood : "classic" });
  }
  return out;
}
export function filterQuotesByMood(list, mood = "all") { return (Array.isArray(list) ? list : []).filter(q => isUsableQuote(q) && (mood === "all" || !mood || q.mood === mood)); }
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
/* Детерминированно: индекс = (dayNumber · step) mod n, step взаимно прост с n — соседние дни никогда не совпадают, цикл проходит все цитаты. */
export function pickDailyQuote(list, dayNumber) {
  const usable = (Array.isArray(list) ? list : []).filter(isUsableQuote);
  const n = usable.length;
  if (!n) return null;
  if (n === 1) return usable[0];
  let step = 7; while (gcd(step, n) !== 1) step++;
  const day = Math.floor(Number(dayNumber) || 0);
  return usable[((day % n) * step % n + n) % n];
}
/* Не повторять цитату двух дней подряд, даже если вчера показывали встроенную (lastId приходит из localStorage). */
export function pickDailyQuoteAvoiding(list, dayNumber, lastId = "") {
  const first = pickDailyQuote(list, dayNumber);
  if (!first || !lastId || first.id !== lastId || list.length < 2) return first;
  return pickDailyQuote(list, Number(dayNumber) + 1) || first;
}
export function dayNumberFromKey(key) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key ?? ""));
  return m ? Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000) : Math.floor(Date.now() / 86400000);
}
export function quoteCaption(q) { return q ? (q.author + (q.source ? " · " + q.source : "")) : ""; }

/* ---------- v5.50: консенсус частотности (мультикорпусный) ----------
   Файл большой, поэтому грузим один раз и держим в памяти модуля. Любая проблема
   (нет сети, файла нет, кривой JSON) → null, и вызывающий код тихо уходит на фолбэк:
   Zipf из en_core, CEFR и AWL, которые уже есть в офлайн-наборе. */
const FREQ_FLAGS = Object.freeze({ ngsl: 1, awl: 2, top1000: 4, mid: 8 });
let freqConsensus = null;
let freqConsensusTask = null;

function normalizeFreqConsensus(raw) {
  if (!isObj(raw) || !isObj(raw.words)) return null;
  const words = {};
  for (const [key, tuple] of Object.entries(raw.words)) {
    if (!/^[a-z][a-z'-]{0,39}$/.test(key) || !Array.isArray(tuple) || tuple.length < 4) continue;
    const rank = Math.trunc(Number(tuple[0]) || 0);
    if (rank <= 0) continue;
    words[key] = [rank, Math.trunc(Number(tuple[1]) || 0), Math.trunc(Number(tuple[2]) || 0), Math.trunc(Number(tuple[3]) || 0)];
  }
  if (!Object.keys(words).length) return null;
  const clean = value => (Array.isArray(value) ? value.map(item => str(item, 40).toLowerCase()).filter(word => hasOwn(words, word)) : []);
  return {
    version: Math.trunc(Number(raw.version) || 1),
    sources: Array.isArray(raw.sources) ? raw.sources.map(item => str(item, 24)).filter(Boolean).slice(0, 8) : [],
    top500: clean(raw.top500).slice(0, 500),
    top1000: clean(raw.top1000).slice(0, 1000),
    words,
    flags: FREQ_FLAGS
  };
}

export async function loadFreqConsensus({ loadJson = loadPackJson } = {}) {
  if (freqConsensus) return freqConsensus;
  if (freqConsensusTask) return freqConsensusTask;
  freqConsensusTask = (async () => {
    try {
      const data = await loadJson(PACK_FILES.freqConsensus);
      const normalized = normalizeFreqConsensus(data);
      if (normalized) freqConsensus = normalized;
      return normalized;
    } catch { return null; }
  })().then(result => { freqConsensusTask = null; return result; });
  return freqConsensusTask;
}

export function peekFreqConsensus() { return freqConsensus; }
export function resetFreqConsensus() { freqConsensus = null; freqConsensusTask = null; return null; }

/* Ранг/частотность одного слова из консенсуса; null, если слова нет в файле. */
export function freqConsensusEntry(lemma, data = freqConsensus) {
  if (!isObj(data) || !isObj(data.words)) return null;
  const word = str(lemma, 40).toLowerCase();
  if (!word || !hasOwn(data.words, word)) return null;
  const tuple = data.words[word];
  if (!Array.isArray(tuple) || tuple.length < 4) return null;
  return { lemma: word, rank: Math.trunc(Number(tuple[0]) || 0), zipf: (Number(tuple[1]) || 0) / 10, corpusCount: Math.trunc(Number(tuple[2]) || 0), flags: Math.trunc(Number(tuple[3]) || 0) };
}

/* ---------- Групповая подгрузка для карточки слова ---------- */
export const WORD_BASE_KEYS = Object.freeze(["cefr", "britfone", "nuance", "dualIndex", "dualV2Index"]);
export const WORD_DEEP_KEYS = Object.freeze(["collocations", "tatoeba", "lexicon"]);
export async function loadPackGroup(keys, loadJson = loadPackJson) {
  const entries = await Promise.all(keys.map(async key => [key, await loadJson(PACK_FILES[key])]));
  return Object.fromEntries(entries);
}

/* ---------- Предзагрузка для Настроек ---------- */
export const PACK_GROUPS = Object.freeze([
  { id: "study", label: "Словари IELTS и цитаты", hint: "CEFR, IPA, коллокации, примеры, Part 2, цитаты, частотность 15 000 лемм, индекс картинок (~3 МБ)" },
  { id: "ruen", label: "Словарь RU → EN", hint: "30 шардов и словоформы (~4,4 МБ)" },
  { id: "pron", label: "Аудио: произношение Kokoro", hint: "492 клипа (~3,8 МБ)" },
  { id: "listening", label: "Аудио: IELTS Listening Traps", hint: "284 клипа (~6,2 МБ)" },
  { id: "thumbs", label: "Миниатюры Dual Coding", hint: "4 369 слов: 4 052 карточки атласа (254 листа, ~36 МБ) и 349 базовых картинок" }
]);
export async function packGroupFiles(groupId, loadJson = loadPackJson) {
  if (groupId === "study") return [PACK_FILES.cefr, PACK_FILES.britfone, PACK_FILES.nuance, PACK_FILES.collocations, PACK_FILES.tatoeba, PACK_FILES.lexicon, PACK_FILES.part2, PACK_FILES.dualIndex, PACK_FILES.quotes, PACK_FILES.freqConsensus, PACK_FILES.pronManifest, PACK_FILES.listeningManifest];
  if (groupId === "ruen") {
    const meta = await loadJson(PACK_FILES.ruEnMeta);
    const shards = (Array.isArray(meta?.shards) ? meta.shards : []).map(ruShardPath).filter(Boolean);
    return meta ? [PACK_FILES.ruEnMeta, PACK_FILES.ruEnForms, ...shards] : [];
  }
  if (groupId === "pron") return pronunciationFiles(await loadJson(PACK_FILES.pronManifest));
  if (groupId === "listening") return listeningFiles(await loadJson(PACK_FILES.listeningManifest));
  if (groupId === "thumbs") {
    /* v5.79: гибридный пакет — манифест, индекс и кредиты v2, все 254 листа s_000..s_253,
       затем legacy-индекс и его 349 картинок. Кредиты не грузятся при чтении слова,
       но нужны офлайн для подписи фото. */
    const [manifest, index, legacyIndex] = await Promise.all([
      loadJson(PACK_FILES.dualV2Manifest),
      loadJson(PACK_FILES.dualV2Index),
      loadJson(PACK_FILES.dualIndex)
    ]);
    const fromIndex = Number(index?.sheetCount) || 0;
    const fromManifest = Number(manifest?.sheetCount) || 0;
    const sheetCount = Math.max(fromIndex, fromManifest, 0);
    const sheets = [];
    for (let sheet = 0; sheet < sheetCount; sheet++) {
      const url = dualV2SheetUrl(sheet);
      if (url) sheets.push(url);
    }
    const legacy = [...new Set(Object.keys(isObj(legacyIndex) ? legacyIndex : {}).map(k => dualCodingUrl(k, legacyIndex)).filter(Boolean))];
    return [...new Set([
      PACK_FILES.dualV2Manifest, PACK_FILES.dualV2Index, PACK_FILES.dualV2Credits,
      ...sheets, PACK_FILES.dualIndex, ...legacy
    ])];
  }
  return [];
}
/* Фоновая предзагрузка: пропускает уже кэшированное, считает прогресс, отменяется через signal. Ошибки отдельных файлов не прерывают работу. */
export function isQuotaError(error) {
  const name = String(error?.name || ""), text = String(error?.message || "");
  return name === "QuotaExceededError" || error?.code === 22 || error?.code === 1014 || /quota|storage.*full|not enough space/i.test(text);
}
/* Человеческое резюме скачивания для UI. */
export function packResultMessage(result) {
  if (result.cancelled) return `Отменено: ${result.done} из ${result.total}.`;
  const ok = result.total - result.failed;
  if (!result.failed) return `Готово: ${ok} из ${result.total}.`;
  const why = result.quotaFailed ? "не хватило памяти" : "не хватило сети";
  return `Скачано частично · ${why}: ${ok} из ${result.total}.`;
}
export async function precachePackFiles(paths, { signal, onProgress = () => {}, concurrency = 4, cacheStorage = globalThis.caches, fetchImpl = globalThis.fetch?.bind(globalThis) } = {}) {
  const files = [...new Set((paths || []).filter(safePackPath))];
  if (files.length > 0) {
    try { void Promise.resolve(ensurePersistentStorage()).catch(() => {}); }
    catch { /* защита хранилища не должна ломать скачивание */ }
  }
  let done = 0, failed = 0, quotaFailed = 0, networkFailed = 0;
  const packsCache = cacheStorage ? await cacheStorage.open(PACKS_CACHE).catch(() => null) : null;
  const dataCache = cacheStorage ? await cacheStorage.open(DATA_CACHE).catch(() => null) : null;
  let cursor = 0;
  const worker = async () => {
    while (cursor < files.length && !signal?.aborted) {
      const path = files[cursor++];
      try {
        const url = new URL(path, globalThis.document?.baseURI || globalThis.location?.href).href;
        /* v5.51: данные — в ear-data, аудио — в ear-packs; манифесты всегда свежие. */
        const cache = path.startsWith("./data/") ? dataCache : packsCache;
        const manifest = path.endsWith("manifest.json");
        /* Манифест перепроверяем всегда: без no-cache старый список файлов
           пакета пережил бы обновление и новые главы не скачались бы. */
        if (manifest || !(cache && await cache.match(url))) {
          const options = manifest ? { signal, cache: "no-cache" } : { signal };
          const response = await fetchImpl(path, options);
          if (!response?.ok) throw new Error("HTTP " + response?.status);
          /* v5.2 (DEV-14): ошибка записи (квота/сеть) больше не глотается — файл не считается скачанным. */
          if (cache) await cache.put(url, response.clone());
        }
      } catch (error) {
        if (signal?.aborted) break;
        failed++;
        if (isQuotaError(error)) quotaFailed++; else networkFailed++;
      }
      done++; onProgress({ done, total: files.length, failed });
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, files.length) }, worker));
  return { done, total: files.length, failed, quotaFailed, networkFailed, partial: failed > 0, cancelled: Boolean(signal?.aborted) };
}
export async function countPacksCache(cacheStorage = globalThis.caches) {
  try { const cache = await cacheStorage.open(PACKS_CACHE); return (await cache.keys()).length; } catch { return 0; }
}

/* ---------- DOM: блок пакетов в карточке слова ---------- */
function node(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
function pill(b) { return node("span", "pk-pill pk-pill-" + b.kind + (b.kind === "level" ? " pk-lv-" + b.text.toLowerCase() : ""), b.text); }

export function thumbNode(lemma, index, { size = 72 } = {}) {
  const url = dualCodingUrl(lemma, index);
  if (!url) return null;
  const fig = node("figure", "pk-thumb");
  const img = node("img", "pk-thumb-img");
  img.width = size; img.height = size; img.loading = "lazy"; img.decoding = "async"; img.alt = ""; img.setAttribute("aria-hidden", "true");
  img.addEventListener("error", () => fig.remove(), { once: true });
  img.src = url;
  fig.append(img);
  const credit = dualCodingCredit(lemma, index);
  if (credit) fig.title = credit;
  return fig;
}

/* ---------- v5.79: спрайт-рендер атласа, зум и ленивые кредиты ---------- */
const DUAL_ZOOM_ID = "pk-dual-zoom";
function zoomDialog() {
  let dialog = document.getElementById(DUAL_ZOOM_ID);
  if (dialog) return dialog;
  dialog = node("dialog", "pk-dual-dialog");
  dialog.id = DUAL_ZOOM_ID;
  dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener("cancel", event => { event.preventDefault?.(); dialog.close(); });
  dialog.addEventListener("keydown", event => { if (event.key === "Escape") { event.preventDefault?.(); dialog.close(); } });
  document.body.append(dialog);
  return dialog;
}
export async function dualVisualCreditText(visual, { creditsLoader = null } = {}) {
  if (!isObj(visual)) return "";
  if (typeof visual.credit === "string" && visual.credit) return visual.credit;
  if (visual.tier !== "photo" || !visual.key) return "";
  try {
    const load = creditsLoader || (() => loadPackJson(PACK_FILES.dualV2Credits));
    const credits = await load();
    const hit = creditForVisualKey(visual.key, credits);
    return hit ? [hit.author, hit.licence].filter(Boolean).join(" · ") : "";
  } catch { return ""; }
}
/* v5.81: в индексе глоссы обрезаны ровно по 40 символам, часто посреди слова.
   Такой хвост откатываем до последнего целого слова и честно ставим «…». */
export function cleanDualGloss(gloss) {
  const raw = String(gloss ?? "");
  const text = raw.replace(/\s+/g, " ").trim();
  const hardCut = raw.length >= 39 && raw.length <= 41 && !/[.!?…)\]»"]$/.test(text);
  if (!hardCut) return text;
  const space = text.lastIndexOf(" ");
  const whole = /\s$/.test(raw) || space < 0 ? text : text.slice(0, space);
  return whole.replace(/[\s,;:(\[«"'–—-]+$/, "") + "…";
}
function fillZoom(dialog, visual, { label = "", creditsLoader = null } = {}) {
  const close = node("button", "pk-dual-close", "×");
  close.type = "button"; close.setAttribute("aria-label", "Закрыть");
  close.addEventListener("click", () => dialog.close());
  const box = node("section", "pk-dual-zoom");
  /* Шапка целиком над картинкой: слово слева, «×» справа — поверх арта ничего не лежит. */
  const head = node("header", "pk-dual-zoom-head");
  head.append(node("p", "pk-dual-zoom-word", label), close);
  box.append(head);
  const art = createDualVisualNode({ ...visual, credit: "" }, { size: 256, zoomable: false, label, showCredit: false });
  if (art) box.append(art);
  const gloss = cleanDualGloss(visual.gloss);
  if (gloss) box.append(node("p", "pk-dual-zoom-gloss", gloss));
  const credit = node("p", "pk-dual-zoom-credit");
  box.append(credit);
  dialog.replaceChildren(box);
  void dualVisualCreditText(visual, { creditsLoader }).then(text => { if (text && credit.isConnected) credit.textContent = text; });
}
export function openDualZoom(visual, { label = "", creditsLoader = null } = {}) {
  if (!isObj(visual) || typeof document === "undefined") return false;
  const dialog = zoomDialog();
  fillZoom(dialog, visual, { label, creditsLoader });
  if (typeof dialog.showModal === "function") { try { if (!dialog.open) dialog.showModal(); return true; } catch { /* уже открыт */ } }
  dialog.setAttribute("open", "");
  return true;
}
/* Спрайт Safari-safe: <img> внутри обрезанной рамки, сдвиг считается в JS (без background-position). */
export function createDualVisualNode(visual, { size = 104, zoomable = false, label = "", creditsLoader = null, showCredit = true } = {}) {
  if (!isObj(visual) || typeof document === "undefined") return null;
  const px = Math.max(44, Math.min(320, Math.trunc(Number(size) || 104)));
  const url = typeof visual.url === "string" ? visual.url : "";
  if (!url) return null;
  const fig = node("figure", "pk-dual");
  if (visual.kind === "atlas") {
    const grid = Math.max(1, Math.trunc(Number(visual.grid) || 4));
    const col = Math.max(0, Math.trunc(Number(visual.col) || 0));
    const row = Math.max(0, Math.trunc(Number(visual.row) || 0));
    const frame = node("div", "pk-atlas-frame");
    frame.style.setProperty("--dc-size", px + "px");
    const img = node("img", "pk-atlas-img");
    img.style.setProperty("--dc-scale", (grid * 100) + "%");
    img.style.setProperty("--dc-tx", (-(col * 100 / grid)) + "%");
    img.style.setProperty("--dc-ty", (-(row * 100 / grid)) + "%");
    img.loading = "lazy"; img.decoding = "async"; img.alt = ""; img.setAttribute("aria-hidden", "true");
    img.addEventListener("error", () => fig.remove(), { once: true });
    frame.append(img); fig.append(frame);
    img.src = url;
  } else {
    const img = node("img", "pk-thumb-img pk-dual-img");
    img.width = px; img.height = px;
    img.style.setProperty("--dc-size", px + "px");
    img.loading = "lazy"; img.decoding = "async"; img.alt = ""; img.setAttribute("aria-hidden", "true");
    img.addEventListener("error", () => fig.remove(), { once: true });
    img.src = url; fig.append(img);
    if (typeof visual.credit === "string" && visual.credit) fig.title = visual.credit;
  }
  /* v5.81: на миниатюрах нет кнопки «©». Атрибуция фото живёт в увеличенном виде,
     поэтому фото (кроме квиза, где showCredit: false) всегда открывается по нажатию. */
  if (zoomable || (visual.tier === "photo" && showCredit)) {
    fig.tabIndex = 0;
    fig.setAttribute("role", "button");
    fig.setAttribute("aria-label", "Открыть картинку" + (label ? " " + label : ""));
    const open = () => openDualZoom(visual, { label, creditsLoader });
    fig.addEventListener("click", open);
    fig.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault?.(); open(); } });
  }
  return fig;
}

/* Компактный блок: пилюли + миниатюра; «Глубже · C1» раскрывается лениво. opts.onAddUpgrade(word) — добавить слово в SRS. */
export async function buildWordPackNode(lemma, { showThumb = true, pos = "", size = 72, zoomable = false, deep = true, onAddWord = null, loadJson = loadPackJson } = {}) {
  const key = String(lemma ?? "").trim().toLowerCase();
  if (!key || key.length > 60 || typeof document === "undefined") return null;
  const base = await loadPackGroup(WORD_BASE_KEYS, loadJson);
  const nuance = nuanceFor(key, base.nuance);
  const badges = [...cefrBadges(hasOwn(base.cefr, key) ? base.cefr[key] : null), ...(nuance?.register || [])];
  const visual = showThumb ? resolveDualCodingVisual(key, { pos, v2Index: base.dualV2Index, legacyIndex: base.dualIndex }) : null;
  const thumb = visual ? createDualVisualNode(visual, { size, zoomable, label: key }) : null;
  const root = node("section", "pk-block"); root.lang = "en";
  root.setAttribute("aria-label", "Учебные пакеты IELTS");
  if (thumb || badges.length) {
    const top = node("div", "pk-top");
    if (thumb) top.append(thumb);
    if (badges.length) { const row = node("div", "pk-pills"); for (const b of badges) row.append(pill(b)); top.append(row); }
    root.append(top);
  }
  if (deep) {
    const details = node("details", "pk-deep");
    details.append(node("summary", "pk-deep-sum", "Глубже · C1"));
    const body = node("div", "pk-deep-body");
    details.append(body);
    let loaded = false;
    details.addEventListener("toggle", async () => {
      if (!details.open || loaded) return;
      loaded = true;
      body.replaceChildren(node("p", "pk-muted", "Загружаю…"));
      const more = await loadPackGroup(WORD_DEEP_KEYS, loadJson);
      const sections = buildDeepSections(key, { nuance, ...more }, { onAddWord });
      body.replaceChildren(...(sections.length ? sections : [node("p", "pk-muted", "Для этого слова нет дополнительных материалов.")]));
    });
    root.append(details);
  }
  return root.childNodes.length ? root : null;
}
function section(title, ...kids) { const s = node("div", "pk-sec"); s.append(node("h4", "pk-sec-title", title), ...kids); return s; }
export function buildDeepSections(key, data, { onAddWord = null } = {}) {
  const out = [];
  const colls = collocationsFor(key, data.collocations, 5);
  if (colls.length) { const ul = node("ul", "pk-chips"); for (const c of colls) ul.append(node("li", "pk-chip", c)); out.push(section("Коллокации IELTS", ul)); }
  const ups = upgradesFor(key, data.lexicon, 3);
  if (ups.length) {
    const ul = node("ul", "pk-chips");
    for (const u of ups) for (const w of u.upgrades) {
      const li = node("li", "pk-chip pk-chip-up", key + " → " + w.word);
      if (typeof onAddWord === "function") { const add = node("button", "pk-mini", "★"); add.type = "button"; add.setAttribute("aria-label", "Добавить " + w.word + " в SRS"); add.addEventListener("click", () => onAddWord(w.word)); li.append(add); }
      ul.append(li);
    }
    out.push(section("Апгрейд B1 → C1", ul));
  }
  const ex = tatoebaFor(key, data.tatoeba, 2);
  if (ex.length) { const box = node("div", "pk-examples"); for (const p of ex) { const row = node("p", "pk-ex"); row.append(node("span", "pk-ex-en", p.en), node("span", "pk-ex-ru", p.ru)); box.append(row); } out.push(section("Живые примеры", box)); }
  const fam = familyFor(key, data.lexicon);
  if (fam) out.push(section("Однокоренные", node("p", "pk-line", fam.members.join(" · ") + (fam.ru.length ? " — " + fam.ru.join(", ") : ""))));
  const n = data.nuance;
  if (n?.synonyms.length) out.push(section("Синонимы", node("p", "pk-line", n.synonyms.join(", "))));
  if (n?.antonyms.length) out.push(section("Антонимы", node("p", "pk-line", n.antonyms.join(", "))));
  if (n?.etymology) out.push(section("Этимология", node("p", "pk-line", n.etymology)));
  return out;
}

/* SRS: миниатюра и пилюли на обороте — только после раскрытия ответа. */
export function buildSrsC1Block(key, data = {}) {
  const colls = collocationsFor(key, data.collocations, 3);
  const ups = upgradesFor(key, data.lexicon, 1);
  if (colls.length < 2 && !ups.length) return null;
  const root = node("section", "srs-c1");
  root.append(node("h4", "srs-c1-title", "C1 на обороте"));
  if (colls.length >= 2) {
    const ul = node("ul", "srs-c1-list");
    for (const c of colls.slice(0, 3)) ul.append(node("li", "srs-c1-chip", c));
    root.append(ul);
  }
  if (ups.length) {
    const words = (ups[0].upgrades || []).slice(0, 1).map(w => w.word).filter(Boolean);
    if (words.length) root.append(node("p", "srs-c1-up", `${key} → ${words[0]} · B1 → C1`));
  }
  return root;
}
export async function attachSrsPackExtras(back, lemma, { loadJson = loadPackJson, showThumb = false } = {}) {
  try {
    if (!back || back.querySelector?.(".pk-block, .srs-c1")) return;
    /* v5.79: отдельная крупная картинка Dual Coding живёт на обороте сама,
       поэтому миниатюра внутри блока не дублируется. */
    const block = await buildWordPackNode(lemma, { showThumb, deep: false, loadJson });
    if (block && back.isConnected !== false && !back.querySelector(".pk-block")) {
      const anchor = back.querySelector(".srs-verdict");
      if (anchor?.nextSibling) back.insertBefore(block, anchor.nextSibling); else back.append(block);
    }
    const extras = await loadPackGroup(["collocations", "lexicon"], loadJson);
    const c1 = buildSrsC1Block(lemma, extras || {});
    if (c1 && back.isConnected !== false && !back.querySelector(".srs-c1")) back.append(c1);
  } catch { /* украшение не должно ломать повтор */ }
}





/* v5.39: English ecosystem bridge — Top-14 Russian-L1 sounds extracted from IPA.
   The table intentionally ships with the lazy packs layer so Book EN and Translator
   never need a startup import of the full Pronunciation inventory. */
export const TOP14_RU_IPA_TOKENS = Object.freeze({
  ii: Object.freeze(["iː", "i:", "i"]),
  ih: Object.freeze(["ɪ"]),
  schwa: Object.freeze(["ə"]),
  er: Object.freeze(["ɜː", "ɜ:", "ɝː", "ɝ:", "əː", "ə:", "ɝ", "ɚ"]),
  ae: Object.freeze(["æ"]),
  th_voiceless: Object.freeze(["θ"]),
  th_voiced: Object.freeze(["ð"]),
  w: Object.freeze(["w"]),
  v: Object.freeze(["v"]),
  r: Object.freeze(["r", "ɹ"]),
  ng: Object.freeze(["ŋ"]),
  h: Object.freeze(["h"]),
  tch: Object.freeze(["t͡ʃ", "tʃ", "ʧ"]),
  dzh: Object.freeze(["d͡ʒ", "dʒ", "ʤ"])
});

const TOP14_RU_IPA_META = Object.freeze({
  ii: Object.freeze({ ipa: "/iː/", label: "/iː/" }),
  ih: Object.freeze({ ipa: "/ɪ/", label: "/ɪ/" }),
  schwa: Object.freeze({ ipa: "/ə/", label: "/ə/" }),
  er: Object.freeze({ ipa: "/ɜː/", label: "/ɜː/" }),
  ae: Object.freeze({ ipa: "/æ/", label: "/æ/" }),
  th_voiceless: Object.freeze({ ipa: "/θ/", label: "/θ/" }),
  th_voiced: Object.freeze({ ipa: "/ð/", label: "/ð/" }),
  w: Object.freeze({ ipa: "/w/", label: "/w/" }),
  v: Object.freeze({ ipa: "/v/", label: "/v/" }),
  r: Object.freeze({ ipa: "/r/", label: "/r/" }),
  ng: Object.freeze({ ipa: "/ŋ/", label: "/ŋ/" }),
  h: Object.freeze({ ipa: "/h/", label: "/h/" }),
  tch: Object.freeze({ ipa: "/tʃ/", label: "/tʃ/" }),
  dzh: Object.freeze({ ipa: "/dʒ/", label: "/dʒ/" })
});

const TOP14_RU_SCAN = Object.freeze(Object.entries(TOP14_RU_IPA_TOKENS)
  .flatMap(([id, tokens]) => tokens.map(token => Object.freeze({ id, token })))
  .sort((a, b) => b.token.length - a.token.length || a.id.localeCompare(b.id)));

export function extractTopRuPhonemesFromIpa(ipa, { max = 5 } = {}) {
  if (typeof ipa !== "string") return [];
  const capValue = Number(max);
  const cap = Number.isFinite(capValue) ? Math.min(20, Math.max(0, Math.trunc(capValue))) : 5;
  if (!cap) return [];
  const clean = ipa.replace(/[\/\[\]ˈˌ.\s]/g, "");
  if (!clean) return [];
  const out = [];
  const seen = new Set();
  for (let at = 0; at < clean.length;) {
    const hit = TOP14_RU_SCAN.find(item => clean.startsWith(item.token, at));
    if (!hit) { at += 1; continue; }
    if (!seen.has(hit.id)) {
      const meta = TOP14_RU_IPA_META[hit.id];
      out.push({ id: hit.id, ipa: meta.ipa, label: meta.label });
      seen.add(hit.id);
      if (out.length >= cap) break;
    }
    at += hit.token.length;
  }
  return out;
}

export function buildPronunciationBridgePayload({ word, ipa = "", phonemeId = "", openSheet = false } = {}) {
  const cleanWord = String(word ?? "").trim().slice(0, 300);
  const cleanIpa = String(ipa ?? "").trim().slice(0, 120);
  const cleanPhoneme = String(phonemeId ?? "").trim().slice(0, 80);
  return {
    text: cleanWord,
    ipa: cleanIpa,
    phonemeId: cleanPhoneme,
    openSheet: Boolean(openSheet && cleanPhoneme),
    mode: cleanPhoneme ? "sound" : "diag",
    at: Date.now()
  };
}






