// Release v2.4: IELTS Lab — Academic Collocation Cloze & Paraphrase Match.
// Весь DOM строится через createElement / textContent / createTextNode. Без небезопасной HTML-вставки.

import { PACK_FILES, loadPackJson, loadPackAudioUrl, normalizePart2Bank, part2Categories, pickPart2Topics, randomPart2Topic, filterMarkers, markerFunctions, formulasFor, FORMULA_SECTIONS, collocationsFor, tatoebaFor, checkSpellingAnswer, listeningClips, listeningAudioPath, checkSelfCorrectionAnswer, registerUpgradePool, upgradePosLabel, buildUpgradeRound, checkUpgradeAnswer } from "./packs.js";
export { checkSpellingAnswer, pickPart2Topics, randomPart2Topic, normalizePart2Bank, registerUpgradePool, buildUpgradeRound, checkUpgradeAnswer, checkSelfCorrectionAnswer, filterMarkers };

/* v2.6: бюджеты запросов — скрытые токены рассуждений не должны обрезать JSON. */
export const GEN_MAX_TOKENS = 8192, GEN_TIMEOUT_MS = 105000, GEN_TEMPERATURE = 0.25;
export const JUDGE_MAX_TOKENS = 6144, JUDGE_TIMEOUT_MS = 95000;
export const OUTPUT_GEN_MAX_TOKENS = 6144, OUTPUT_GEN_TIMEOUT_MS = 95000;
export const OUTPUT_CHECK_MAX_TOKENS = 6144, OUTPUT_CHECK_TIMEOUT_MS = 85000, OUTPUT_CHECK_TEMPERATURE = 0.15;
export const DRILL_TTL_MS = 45 * 24 * 3600 * 1000;
export const DRILL_TYPES = Object.freeze(["collocation_cloze", "paraphrase_match", "speaking_prompt", "register_upgrade"]);
export const TRAP_LABELS = Object.freeze({ quantifier: "Подмена квантора", reverse_cause: "Обратная причина", not_given: "Not Given", false: "False" });
export const drillKey = (type, cardKey, senseId) => `drill:${type}:${cardKey}:${senseId || "main"}:v1`;

export const SPEAKING_432_PRESETS = Object.freeze({
  quick: Object.freeze({ id: "quick", label: "Быстрый: 2 → 1.5 → 1 мин", seconds: Object.freeze([120, 90, 60]) }),
  classic: Object.freeze({ id: "classic", label: "Классика: 4 → 3 → 2 мин", seconds: Object.freeze([240, 180, 120]) })
});
export const SPEAKING_432_PRESET_LIST = Object.freeze([SPEAKING_432_PRESETS.quick, SPEAKING_432_PRESETS.classic]);
export function speaking432Rounds(preset = "quick") { return [...(SPEAKING_432_PRESETS[preset] || SPEAKING_432_PRESETS.quick).seconds]; }
export function wordDiff(beforeText, afterText) {
  const a = String(beforeText ?? "").trim() ? String(beforeText).trim().split(/\s+/u) : [];
  const b = String(afterText ?? "").trim() ? String(afterText).trim().split(/\s+/u) : [];
  const dp = Array.from({ length: a.length + 1 }, () => Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--)
    dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = []; let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { out.push({ kind: "same", text: a[i] }); i++; j++; }
    else if (j < b.length && (i >= a.length || dp[i][j + 1] > dp[i + 1][j])) { out.push({ kind: "add", text: b[j++] }); }
    else { out.push({ kind: "del", text: a[i++] }); }
  }
  return out;
}

const norm = s => String(s ?? "").normalize("NFKC").toLocaleLowerCase("en").replace(/[’‘ʼ]/g, "'").replace(/\s+/g, " ").trim();
const wordsOf = s => norm(s).split(/[^\p{L}\p{N}']+/u).filter(Boolean);
const strOf = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const isObj = v => v && typeof v === "object" && !Array.isArray(v);
const stripTo = s => norm(s).replace(/^to\s+(?=\S)/, "");
const blanks = stem => (String(stem).match(/_{3,}/g) || []).length;

export function shuffle(list, rng = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/* ---------------- отбор целевых слов ---------------- */
export function cardRegister(card) {
  const raw = [card?.register_tag, ...(Array.isArray(card?.tags) ? card.tags : [])].map(x => norm(x).replace(/^register[_:\s-]*/, ""));
  if (raw.some(x => x === "slang" || x === "сленг")) return "slang";
  if (raw.some(x => x === "literary" || x === "книжное")) return "literary";
  return "";
}
const TEMPLATE_LEMMA_RE = /\.\.\.|…|\[|\]|\bsomeone\b|\bsomebody\b|\bone's\b|\bsth\b|\bsb\b/i;
const longestRun = (a, b) => {
  let best = 0; const prev = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) for (let j = b.length; j >= 1; j--) { prev[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : 0; if (prev[j] > best) best = prev[j]; }
  return best;
};
export function selectTargets(pool, type, limit = 8, { drills = [], now = Date.now(), ttl = DRILL_TTL_MS } = {}) {
  const fresh = new Set(drills.filter(d => d?.verified === true && d.type === type && now - (d.created_at || 0) < ttl).map(d => d.key));
  const entries = [];
  for (const c of Array.isArray(pool) ? pool : []) {
    if (!c || c.status === "known" || !c.key || !c.lemma) continue;
    if (type === "collocation_cloze" && TEMPLATE_LEMMA_RE.test(String(c.lemma))) continue;
    if (type === "register_upgrade" || type === "speaking_prompt") {
      const reg = cardRegister(c);
      if (reg === "literary" || (type === "register_upgrade" && reg === "slang")) continue;
    }
    const base = { cardKey: c.key, lemma: String(c.lemma), pos: strOf(c.pos, 20), en_def: strOf(c.en_def, 300) };
    const hint = strOf(c.en_example, 140);
    const variants = [{ senseId: "", meaning_ru: strOf(c.translation, 200) }];
    for (const s of Array.isArray(c.senses) ? c.senses.slice(0, 2) : []) if (s?.id && s.meaning_ru) variants.push({ senseId: String(s.id), meaning_ru: strOf(s.meaning_ru, 200) });
    for (const v of variants) {
      if (!v.meaning_ru && !base.en_def) continue;
      if (fresh.has(drillKey(type, c.key, v.senseId))) continue;
      const zipf = Number.isFinite(c.zipf) ? c.zipf : null;
      const bucket = zipf !== null && zipf >= 2.0 && zipf <= 4.6 ? 0 : (c.fsrs_state && c.fsrs_state !== "new") ? 1 : 2;
      const item = { ...base, senseId: v.senseId, meaning_ru: v.meaning_ru };
      if (hint) item.col_hint = hint;
      entries.push({ item, bucket, due: Number(c.due_at) || 0 });
    }
  }
  entries.sort((a, b) => a.bucket - b.bucket || a.due - b.due || a.item.cardKey.localeCompare(b.item.cardKey));
  return entries.slice(0, Math.max(0, limit)).map(e => e.item);
}

/* ---------------- слой 1: промпты ---------------- */
export function buildClozePrompt(items) {
  const system = [
    "You are an IELTS Academic Reading/Writing item writer. Return ONLY one JSON object: {\"items\": [...]}.",
    "For EACH target create ONE natural academic or journalistic sentence (B2–C1, 12–24 words) with EXACTLY ONE blank written as ____ . The answer word must NOT appear anywhere else in the sentence.",
    "Each item: {\"cardKey\",\"senseId\",\"stem\",\"answer\",\"collocation_anchor\",\"distractors\":[{\"word\",\"why_wrong_ru\"}],\"explanation_ru\",\"paraphrase_en\"}. Copy cardKey and senseId exactly from the target.",
    "EXACTLY 3 distractors: same part of speech and the SAME grammatical form as the answer (all infinitives, or all -ed participles, etc.), semantically close or collocational/register traps. Good trap sets: conduct / make / do / produce research; mitigate / abolish / cure / erase the impact. Never use a set where two options both fit (e.g. mitigate / diminish without a decisive anchor).",
    "The collocation_anchor (a preposition, object noun or sentence logic) must make EXACTLY ONE of the four words correct. Distractors must clearly NOT fit. why_wrong_ru is a short Russian explanation.",
    "SELF-CHECK before output: mentally test all 4 options in the blank. If ANY distractor is also grammatically and collocationally acceptable in natural C1 English, strengthen the collocation_anchor (preposition, verb-noun partner, or logical contrast) or replace the distractor.",
    "answer must be the target lemma or its natural inflected form required by the sentence. No personal data."
  ].join("\n");
  return { system, user: `TARGETS:\n${JSON.stringify(items)}\n\nReturn JSON: {"items": [ ... ]}` };
}
export function buildParaphrasePrompt(items) {
  const system = [
    "You are an IELTS Academic Reading item writer. Return ONLY one JSON object: {\"items\": [...]}.",
    "For EACH target write a short academic micro-passage (2–3 sentences, 35–65 words) that naturally contains the target word or collocation, and EXACTLY 3 options (ids A, B, C): ONE accurate paraphrase of a sentence from the passage and TWO classic IELTS traps (quantifier swap some/all/only; reversed cause; Not Given — not stated; False — contradiction).",
    "Each item: {\"cardKey\",\"senseId\",\"passage\",\"target_word\",\"proof_sentence\",\"options\":[{\"id\",\"text\",\"is_correct\",\"trap_type\",\"why_ru\"}]}. proof_sentence must be copied verbatim from the passage. Exactly one option has is_correct true; trap_type for wrong options is one of quantifier, reverse_cause, not_given, false (use \"\" for the correct one). why_ru is a short Russian explanation.",
    "EXAM RULES: the correct paraphrase must change the vocabulary and/or syntax — never copy more than 4 consecutive words from proof_sentence (otherwise it can be matched by eye without understanding). All three options A / B / C must be of comparable length (within ±25%) so the correct one is not the longest.",
    "Copy cardKey and senseId exactly from the target."
  ].join("\n");
  return { system, user: `TARGETS:\n${JSON.stringify(items)}\n\nReturn JSON: {"items": [ ... ]}` };
}

/* ---------------- слой 2: локальные валидаторы ---------------- */
/* v3.1: регулярные и нерегулярные формы не должны давать ложные answer_mismatch. */
export const IRREGULAR_FORMS = Object.freeze({
  be: ["am", "is", "are", "was", "were", "been", "being"], have: ["has", "had", "having"], do: ["does", "did", "done", "doing"],
  go: ["goes", "went", "gone", "going"], say: ["says", "said", "saying"], make: ["made", "making"], know: ["knew", "known", "knowing"],
  think: ["thought", "thinking"], take: ["took", "taken", "taking"], see: ["saw", "seen", "seeing"], come: ["came", "coming"],
  get: ["got", "gotten", "getting"], give: ["gave", "given", "giving"], find: ["found", "finding"], tell: ["told", "telling"],
  become: ["became", "becoming"], show: ["shown", "showing"], leave: ["left", "leaving"], feel: ["felt", "feeling"],
  put: ["putting"], bring: ["brought", "bringing"], begin: ["began", "begun", "beginning"], keep: ["kept", "keeping"],
  hold: ["held", "holding"], write: ["wrote", "written", "writing"], stand: ["stood", "standing"], hear: ["heard", "hearing"],
  let: ["letting"], mean: ["meant", "meaning"], set: ["setting"], meet: ["met", "meeting"], run: ["ran", "running"],
  pay: ["paid", "paying"], sit: ["sat", "sitting"], speak: ["spoke", "spoken", "speaking"], lie: ["lay", "lain", "lying"],
  lead: ["led", "leading"], read: ["reading"], grow: ["grew", "grown", "growing"], lose: ["lost", "losing"],
  fall: ["fell", "fallen", "falling"], send: ["sent", "sending"], build: ["built", "building"], understand: ["understood", "understanding"],
  draw: ["drew", "drawn", "drawing"], break: ["broke", "broken", "breaking"], spend: ["spent", "spending"], cut: ["cutting"],
  rise: ["rose", "risen", "rising"], drive: ["drove", "driven", "driving"], buy: ["bought", "buying"], wear: ["wore", "worn", "wearing"],
  choose: ["chose", "chosen", "choosing"], seek: ["sought", "seeking"], throw: ["threw", "thrown", "throwing"], catch: ["caught", "catching"],
  deal: ["dealt", "dealing"], win: ["won", "winning"], forget: ["forgot", "forgotten", "forgetting"], eat: ["ate", "eaten", "eating"],
  drink: ["drank", "drunk", "drinking"], sleep: ["slept", "sleeping"], swim: ["swam", "swum", "swimming"], fly: ["flew", "flown", "flying"],
  teach: ["taught", "teaching"], fight: ["fought", "fighting"], strike: ["struck", "striking"], hang: ["hung", "hanging"],
  shake: ["shook", "shaken", "shaking"], sing: ["sang", "sung", "singing"], ring: ["rang", "rung", "ringing"], sink: ["sank", "sunk", "sinking"],
  spring: ["sprang", "sprung", "springing"], steal: ["stole", "stolen", "stealing"], bear: ["bore", "borne", "bearing"], beat: ["beaten", "beating"],
  bend: ["bent", "bending"], bite: ["bit", "bitten", "biting"], blow: ["blew", "blown", "blowing"], burn: ["burnt", "burning"],
  cost: ["costing"], dig: ["dug", "digging"], feed: ["fed", "feeding"], hide: ["hid", "hidden", "hiding"], hit: ["hitting"],
  hurt: ["hurting"], lend: ["lent", "lending"], light: ["lit", "lighting"], ride: ["rode", "ridden", "riding"], sell: ["sold", "selling"],
  shut: ["shutting"], spread: ["spreading"], stick: ["stuck", "sticking"], tear: ["tore", "torn", "tearing"], wake: ["woke", "woken", "waking"],
  child: ["children"], person: ["people"], man: ["men"], woman: ["women"], mouse: ["mice"], goose: ["geese"], foot: ["feet"], tooth: ["teeth"],
  ox: ["oxen"], datum: ["data"], criterion: ["criteria"], phenomenon: ["phenomena"], analysis: ["analyses"], thesis: ["theses"], crisis: ["crises"],
  index: ["indices", "indexes"], matrix: ["matrices"], leaf: ["leaves"], life: ["lives"], knife: ["knives"], wife: ["wives"], wolf: ["wolves"],
  half: ["halves"], shelf: ["shelves"], self: ["selves"], thief: ["thieves"], loaf: ["loaves"], calf: ["calves"], good: ["better", "best"],
  bad: ["worse", "worst"], far: ["farther", "farthest", "further", "furthest"]
});
const vowel = ch => "aeiou".includes(ch);
const addS = w => /(?:s|x|z|ch|sh|o)$/.test(w) ? w + "es" : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + "ies" : w + "s";
const addEd = w => w.endsWith("e") ? w + "d" : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + "ied" : (w.length > 2 && !vowel(w.at(-3)) && vowel(w.at(-2)) && !vowel(w.at(-1)) && !"wxy".includes(w.at(-1)) ? w + w.at(-1) : w) + "ed";
const addIng = w => w.endsWith("ie") ? w.slice(0, -2) + "ying" : w.endsWith("e") && !w.endsWith("ee") ? w.slice(0, -1) + "ing" : (w.length > 2 && !vowel(w.at(-3)) && vowel(w.at(-2)) && !vowel(w.at(-1)) && !"wxy".includes(w.at(-1)) ? w + w.at(-1) : w) + "ing";
const addVes = w => w.endsWith("fe") ? w.slice(0, -2) + "ves" : w.endsWith("f") ? w.slice(0, -1) + "ves" : "";
const addEr = w => w.endsWith("e") ? w + "r" : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + "ier" : (w.length > 2 && !vowel(w.at(-3)) && vowel(w.at(-2)) && !vowel(w.at(-1)) && !"wxy".includes(w.at(-1)) ? w + w.at(-1) : w) + "er";
const addEst = w => w.endsWith("e") ? w + "st" : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + "iest" : (w.length > 2 && !vowel(w.at(-3)) && vowel(w.at(-2)) && !vowel(w.at(-1)) && !"wxy".includes(w.at(-1)) ? w + w.at(-1) : w) + "est";
function formsFromMap(formsMap, lemma) {
  if (!formsMap) return [];
  try {
    const value = formsMap instanceof Map ? formsMap.get(lemma) : (formsMap && typeof formsMap === "object" ? formsMap[lemma] : null);
    return Array.isArray(value) ? value.map(stripTo).filter(Boolean) : [];
  } catch { return []; }
}
export function inflectionOk(answer, card = {}, formsMap = null) {
  const a = stripTo(answer), l = stripTo(card?.lemma || ""), s = stripTo(card?.surface || "");
  if (!a || !l) return false;
  if (a === l || a === s) return true;
  if (/\s/.test(l)) return a === l;
  const irregular = [...(IRREGULAR_FORMS[l] || []), ...formsFromMap(formsMap, l), ...formsFromMap(card?.formsMap, l)].map(stripTo);
  if (irregular.includes(a)) return true;
  const regular = [addS(l), addEd(l), addIng(l), addVes(l), addEr(l), addEst(l), addS(addEd(l))].filter(Boolean);
  return regular.includes(a);
};
const wholeWordIn = (text, word) => {
  const w = norm(word); if (!w) return false;
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=$|[^\\p{L}\\p{N}])`, "iu");
  return re.test(norm(text));
};
export function validateClozeDrill(item, card = {}, meta = {}) {
  const fail = reason => ({ ok: false, reason });
  if (!isObj(item)) return fail("not_object");
  const stem = strOf(item.stem, 400), answer = strOf(item.answer, 80), anchor = strOf(item.collocation_anchor, 160);
  if (!stem || blanks(stem) !== 1) return fail("blank_count");
  const wc = wordsOf(stem.replace(/_{3,}/g, " ")).length;
  if (wc < 7 || wc > 40) return fail("stem_length");
  if (!answer || !inflectionOk(answer, card, meta.formsMap)) return fail("answer_mismatch");
  if (wholeWordIn(stem.replace(/_{3,}/g, " "), answer) || wholeWordIn(stem.replace(/_{3,}/g, " "), card.lemma || "")) return fail("answer_in_stem");
  if (!anchor) return fail("no_anchor");
  if (!Array.isArray(item.distractors) || item.distractors.length !== 3) return fail("distractor_count");
  const syn = new Set((Array.isArray(card.synonyms_en) ? card.synonyms_en : []).map(stripTo));
  const seen = new Set([stripTo(answer)]);
  const distractors = [];
  for (const d of item.distractors) {
    const word = strOf(d?.word, 80), why = strOf(d?.why_wrong_ru, 300), n = stripTo(word);
    if (!word || !why) return fail("distractor_incomplete");
    if (seen.has(n)) return fail("duplicate_option");
    if (syn.has(n)) return fail("distractor_is_synonym");
    seen.add(n); distractors.push({ word, why_wrong_ru: why });
  }
  const type = "collocation_cloze", cardKey = strOf(item.cardKey, 300) || card.key, senseId = strOf(item.senseId, 120);
  if (!cardKey || (card.key && cardKey !== card.key)) return fail("card_mismatch");
  return { ok: true, drill: { key: drillKey(type, cardKey, senseId), type, card_key: cardKey, sense_id: senseId, verified: false, created_at: meta.now ?? Date.now(), last_used_at: 0, provider: meta.provider || "", model: meta.model || "",
    payload: { stem, answer, collocation_anchor: anchor, distractors, explanation_ru: strOf(item.explanation_ru, 400), paraphrase_en: strOf(item.paraphrase_en, 240) } } };
}
export function validateParaphraseDrill(item, card = {}, meta = {}) {
  const fail = reason => ({ ok: false, reason });
  if (!isObj(item)) return fail("not_object");
  const passage = strOf(item.passage, 900), proof = strOf(item.proof_sentence, 400), target = strOf(item.target_word, 80);
  const wc = wordsOf(passage).length;
  if (wc < 25 || wc > 100) return fail("passage_length");
  if (!target) return fail("no_target");
  const pw = new Set(wordsOf(passage)), proofWords = wordsOf(proof);
  if (proofWords.length < 4) return fail("proof_short");
  const inText = norm(passage).includes(norm(proof)), overlap = proofWords.filter(w => pw.has(w)).length / proofWords.length;
  if (!inText && overlap < 0.75) return fail("proof_not_in_passage");
  if (!Array.isArray(item.options) || item.options.length !== 3) return fail("option_count");
  const ids = ["A", "B", "C"], seen = new Set(), options = [];
  let correct = 0;
  for (let i = 0; i < 3; i++) {
    const o = item.options[i];
    if (!isObj(o)) return fail("option_shape");
    const text = strOf(o.text, 300), why = strOf(o.why_ru, 300), n = norm(text);
    if (!text || !why) return fail("option_incomplete");
    if (typeof o.is_correct !== "boolean") return fail("is_correct_type");
    if (seen.has(n)) return fail("duplicate_option");
    seen.add(n);
    if (o.is_correct) correct++;
    options.push({ id: ids[i], text, is_correct: o.is_correct, trap_type: o.is_correct ? "" : (Object.keys(TRAP_LABELS).includes(strOf(o.trap_type, 30)) ? strOf(o.trap_type, 30) : "false"), why_ru: why });
  }
  if (correct !== 1) return fail("correct_count");
  {
    const right = options.find(o => o.is_correct), wrong = options.filter(o => !o.is_correct);
    const rw = wordsOf(right.text);
    if (proofWords.length >= 8 && longestRun(rw, proofWords) >= 6) return fail("verbatim_copy");
    const avgWrong = wrong.reduce((n, o) => n + wordsOf(o.text).length, 0) / wrong.length;
    if (avgWrong > 0 && rw.length > avgWrong * 1.75) return fail("length_bias");
  }
  const type = "paraphrase_match", cardKey = strOf(item.cardKey, 300) || card.key, senseId = strOf(item.senseId, 120);
  if (!cardKey || (card.key && cardKey !== card.key)) return fail("card_mismatch");
  return { ok: true, drill: { key: drillKey(type, cardKey, senseId), type, card_key: cardKey, sense_id: senseId, verified: false, created_at: meta.now ?? Date.now(), last_used_at: 0, provider: meta.provider || "", model: meta.model || "",
    payload: { passage, target_word: target, proof_sentence: proof, options } } };
}

/* ---------------- слой 3: батч-судья однозначности ---------------- */
const validIndices = (v, n) => (Array.isArray(v) ? [...new Set(v.filter(i => Number.isInteger(i) && i >= 0 && i < n))] : null);
async function judgeBatch(drills, callJson, { signal, rng = Math.random, build, correctOf, optionsOf, system }) {
  if (!drills.length) return { accepted: [], rejected: 0, judged: true, unverified: [] };
  const prepared = drills.map((d, id) => {
    const opts = shuffle(optionsOf(d), rng);
    return { id, drill: d, opts, correctIndex: opts.findIndex(o => o.correct) };
  });
  let res;
  try {
    res = await callJson({ system, user: JSON.stringify({ items: prepared.map(p => build(p)) }), signal, profile: "deep", temperature: 0, timeoutMs: JUDGE_TIMEOUT_MS, maxTokens: JUDGE_MAX_TOKENS });
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    return { accepted: [], rejected: 0, judged: false, error, unverified: drills };
  }
  const list = Array.isArray(res?.data?.results) ? res.data.results : null;
  if (!list) return { accepted: [], rejected: 0, judged: false, error: new Error("Судья вернул неверный формат"), unverified: drills };
  const byId = new Map(list.filter(r => isObj(r)).map(r => [r.id, r]));
  const accepted = [];
  for (const p of prepared) {
    const valid = validIndices(byId.get(p.id)?.valid_indices, p.opts.length);
    if (valid && valid.length === 1 && valid[0] === p.correctIndex) accepted.push({ ...p.drill, verified: true, provider: res.provider || p.drill.provider, model: res.model || p.drill.model });
  }
  return { accepted, rejected: drills.length - accepted.length, judged: true, unverified: [] };
}
export function judgeClozeBatch(drills, callJson, opts = {}) {
  return judgeBatch(drills, callJson, { ...opts,
    system: "You are a strict English grammar and collocation judge. For each item, decide which options fit the blank grammatically AND naturally in meaning/collocation. Mark an option valid if a C1 native speaker would accept it in an academic text without strain. Do not guess an intended answer: list ALL acceptable options, so ambiguous items are exposed. Return ONLY JSON: {\"results\":[{\"id\":number,\"valid_indices\":[numbers]}]}.",
    optionsOf: d => [{ text: d.payload.answer, correct: true }, ...d.payload.distractors.map(x => ({ text: x.word, correct: false }))],
    build: p => ({ id: p.id, sentence: p.drill.payload.stem, options: p.opts.map(o => o.text) }) });
}
export function judgeParaphraseBatch(drills, callJson, opts = {}) {
  return judgeBatch(drills, callJson, { ...opts,
    system: "You are a strict IELTS Reading judge. For each item, decide which options are an ACCURATE paraphrase fully supported by the passage (True). Reject Not Given (extra information that does not follow from the text), quantifier swaps (some/many to all/only), reversed cause and effect, and contradictions. List ALL valid options. Return ONLY JSON: {\"results\":[{\"id\":number,\"valid_indices\":[numbers]}]}.",
    optionsOf: d => d.payload.options.map(o => ({ text: o.text, correct: o.is_correct })),
    build: p => ({ id: p.id, passage: p.drill.payload.passage, options: p.opts.map(o => o.text) }) });
}

/* ---------------- офлайн-база (без ИИ) ---------------- */
export function buildOfflineClozes(pool, count = 8, rng = Math.random) {
  const cards = (Array.isArray(pool) ? pool : []).filter(c => c?.lemma && !/\s/.test(c.lemma));
  const out = [];
  for (const c of shuffle(cards, rng)) {
    if (out.length >= count) break;
    const text = [c.en_example, c.context].find(t => typeof t === "string" && wholeWordIn(t, c.lemma));
    if (!text) continue;
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${c.lemma.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})(?=$|[^\\p{L}\\p{N}])`, "iu");
    const stem = text.replace(re, (_, p) => p + "____");
    if (blanks(stem) !== 1) continue;
    const syn = new Set((c.synonyms_en || []).map(stripTo));
    const others = shuffle(cards.filter(o => o.key !== c.key && o.pos && o.pos === c.pos && stripTo(o.lemma) !== stripTo(c.lemma) && !syn.has(stripTo(o.lemma))), rng);
    const dis = []; const seen = new Set([stripTo(c.lemma)]);
    for (const o of others) { const n = stripTo(o.lemma); if (seen.has(n)) continue; seen.add(n); dis.push({ word: o.lemma, why_wrong_ru: "Не подходит по смыслу или сочетаемости в этом предложении." }); if (dis.length === 3) break; }
    if (dis.length < 3) continue;
    out.push({ key: drillKey("collocation_cloze", c.key, ""), type: "collocation_cloze", card_key: c.key, sense_id: "", verified: false, offline: true, created_at: Date.now(), last_used_at: 0,
      payload: { stem: stem.slice(0, 400), answer: c.lemma, collocation_anchor: "Контекст из вашей карточки", distractors: dis, explanation_ru: c.translation ? `Перевод: ${c.translation}` : "", paraphrase_en: c.en_def || "" } });
  }
  return out;
}

/* ---------------- пакетная подготовка ---------------- */
export function isFresh(d, now = Date.now()) { return d?.verified === true && now - (d.created_at || 0) < DRILL_TTL_MS; }
export async function prepareBatchWith({ pool, cache, callJson, type, count = 8, signal, onStatus = () => {}, now = Date.now(), rng = Math.random }) {
  const n = Math.min(8, Math.max(1, Math.floor(count)));
  const q = Math.max(1, Math.ceil(n / 4));
  const types = type === "mix" ? [["collocation_cloze", q], ["paraphrase_match", q], ["speaking_prompt", q], ["register_upgrade", q]] : [[type, n]];
  const total = { requested: 0, generated: 0, valid: 0, verified: 0, rejected: 0, unjudged: 0, judged: true };
  for (const [t, c] of types) {
    const byKey = new Map(pool.map(p => [p.key, p]));
    if (t === "speaking_prompt") {
      const groups = buildSpeakingGroups(pool, c, rng, now); if (!groups.length) continue;
      total.requested += groups.length; onStatus("Генерация пакета… (Deep)");
      const p = buildSpeakingPrompt(groups);
      const res = await callJson({ system: p.system, user: p.user, signal, profile: "deep", timeoutMs: OUTPUT_GEN_TIMEOUT_MS, maxTokens: OUTPUT_GEN_MAX_TOKENS });
      const raw = Array.isArray(res?.data?.items) ? res.data.items : [];
      total.generated += raw.length;
      const valid = raw.map(it => validateSpeakingPrompt(it, groups, { now, provider: res.provider, model: res.model })).filter(r => r.ok).map(r => r.drill);
      total.valid += valid.length; total.rejected += raw.length - valid.length;
      if (valid.length) { await cache.putDrills(valid); total.verified += valid.length; }
      continue;
    }
    const drills = await cache.listDrills();
    const targets = selectTargets(pool, t, c, { drills, now });
    if (!targets.length) continue;
    total.requested += targets.length;
    onStatus("Генерация пакета… (Deep)");
    const p = t === "collocation_cloze" ? buildClozePrompt(targets) : t === "paraphrase_match" ? buildParaphrasePrompt(targets) : buildRegisterPrompt(targets);
    const res = await callJson(t === "register_upgrade" ? { system: p.system, user: p.user, signal, profile: "deep", timeoutMs: OUTPUT_GEN_TIMEOUT_MS, maxTokens: OUTPUT_GEN_MAX_TOKENS } : { system: p.system, user: p.user, signal, profile: "deep", temperature: GEN_TEMPERATURE, timeoutMs: GEN_TIMEOUT_MS, maxTokens: GEN_MAX_TOKENS });
    const raw = Array.isArray(res?.data?.items) ? res.data.items : Array.isArray(res?.data) ? res.data : [];
    total.generated += raw.length;
    const allowed = new Set(targets.map(x => `${x.cardKey}|${x.senseId}`));
    const validator = t === "collocation_cloze" ? validateClozeDrill : t === "paraphrase_match" ? validateParaphraseDrill : validateRegisterDrill;
    const valid = [];
    for (const item of raw) {
      if (!isObj(item) || !allowed.has(`${strOf(item.cardKey, 300)}|${strOf(item.senseId, 120)}`)) continue;
      const card = byKey.get(strOf(item.cardKey, 300)); if (!card) continue;
      const r = validator(item, card, { now, provider: res.provider, model: res.model });
      if (r.ok) valid.push(r.drill);
    }
    total.valid += valid.length;
    if (t === "register_upgrade") { if (valid.length) { await cache.putDrills(valid); total.verified += valid.length; } total.rejected += raw.length - valid.length; continue; }
    onStatus(`Проверка однозначности… (Deep${res.model ? " · " + res.model : ""})`);
    const j = await (t === "collocation_cloze" ? judgeClozeBatch : judgeParaphraseBatch)(valid, callJson, { signal, rng });
    if (!j.judged) { total.judged = false; total.unjudged += j.unverified.length; }
    total.rejected += j.rejected;
    if (j.accepted.length) { await cache.putDrills(j.accepted); total.verified += j.accepted.length; }
  }
  return total;
}
export function describeBatch(r) {
  if (!r.requested) return "Новых слов для заданий пока нет: добавьте карточки или дождитесь окончания срока кэша.";
  if (!r.judged) return `Проверка однозначности недоступна (сбой ИИ): ${r.unjudged} из ${r.valid} заданий не сохранены как проверенные. Повторите позже.`;
  return `Готово: ${r.verified} из ${r.requested} заданий прошли проверку.`;
}

/* ---------------- сессия (без записи в SRS без явной кнопки) ---------------- */
export class IeltsSession {
  constructor({ drills, cache = null, srs = null, rng = Math.random }) {
    this.items = drills; this.cache = cache; this.srs = srs; this.rng = rng;
    this.index = 0; this.results = []; this.choicesShown = false; this.alwaysChoices = false; this.answered = false; this.current = null;
    this.prepare();
  }
  get total() { return this.items.length; }
  get drill() { return this.items[this.index] || null; }
  get finished() { return this.index >= this.items.length; }
  prepare() {
    const d = this.drill; this.choicesShown = this.alwaysChoices && d?.type === "collocation_cloze"; this.answered = false; this.current = null;
    if (!d) return;
    if (d.type === "collocation_cloze") {
      const p = d.payload;
      this.options = shuffle([{ text: p.answer, correct: true }, ...p.distractors.map(x => ({ text: x.word, correct: false, why: x.why_wrong_ru }))], this.rng);
    } else this.options = shuffle(d.payload.options.map(o => ({ ...o, text: o.text, correct: o.is_correct })), this.rng);
  }
  showChoices() { this.choicesShown = true; }
  answerTyped(text) {
    const d = this.drill; if (!d || this.answered || d.type !== "collocation_cloze") return null;
    const a = stripTo(text), want = stripTo(d.payload.answer);
    const correct = a === want;
    const close = !correct && a.length >= 4 && want.length >= 4 && Math.abs(a.length - want.length) <= 1 && levenshtein(a, want) <= 1;
    this.answered = true; this.current = { key: d.key, cardKey: d.card_key, mode: this.choicesShown ? "choice" : "typed", selfRecalled: correct && !this.choicesShown, correct, close };
    this.results.push(this.current); return this.current;
  }
  answerChoice(index) {
    const d = this.drill, o = this.options?.[index]; if (!d || this.answered || !o) return null;
    this.answered = true;
    this.current = { key: d.key, cardKey: d.card_key, mode: "choice", selfRecalled: false, correct: o.correct === true, chosen: index };
    this.results.push(this.current); return this.current;
  }
  async dispute() {
    const d = this.drill; if (!d) return false;
    if (this.current) { const i = this.results.indexOf(this.current); if (i >= 0) this.results.splice(i, 1); }
    this.results.push({ key: d.key, cardKey: d.card_key, disputed: true, correct: null });
    if (!d.offline && this.cache) await this.cache.deleteDrill(d.key);
    this.items.splice(this.index, 1); this.answered = false; this.current = null; this.prepare();
    return true;
  }
  next() { this.index++; this.prepare(); }
  /* Только по явному нажатию пользователя. Угадывание из 4 вариантов не засчитывается никогда. */
  async creditSrs() {
    const r = this.current; if (!r || !r.selfRecalled || !r.correct || !this.srs?.rate) return false;
    await this.srs.rate(r.cardKey, "good", { mode: "active" }); return true;
  }
  async requeueSrs() {
    const r = this.current; if (!r || r.correct) return false;
    if (this.srs?.flagOutputWeak) return this.srs.flagOutputWeak(r.cardKey);
    if (!this.srs?.rate) return false;
    await this.srs.rate(r.cardKey, "again", { mode: "active" }); return true;
  }
  summary() {
    const done = this.results.filter(r => !r.disputed);
    return { total: done.length, firstTry: done.filter(r => r.correct).length, selfRecalled: done.filter(r => r.selfRecalled).length, wrong: done.filter(r => !r.correct), disputed: this.results.filter(r => r.disputed).length };
  }
  async markUsed(now = Date.now()) {
    if (!this.cache) return 0;
    const used = new Set(this.results.filter(r => !r.disputed).map(r => r.key));
    const recs = this.items.filter(d => used.has(d.key) && !d.offline).map(d => ({ ...d, last_used_at: now }));
    return recs.length ? this.cache.putDrills(recs) : 0;
  }
}
function levenshtein(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}
export const pickSessionDrills = (drills, type, n = 8, now = Date.now()) =>
  drills.filter(d => d.type === type && isFresh(d, now)).sort((a, b) => (a.last_used_at || 0) - (b.last_used_at || 0) || (b.created_at || 0) - (a.created_at || 0)).slice(0, n);
export function countDrills(drills, now = Date.now()) {
  const c = { total: 0, collocation_cloze: 0, paraphrase_match: 0, speaking_prompt: 0, register_upgrade: 0 };
  for (const d of drills) if (isFresh(d, now) && DRILL_TYPES.includes(d.type)) { c[d.type]++; if (d.type === "collocation_cloze" || d.type === "paraphrase_match") c.total++; }
  return c;
}


/* ================= v2.5: Speaking 45s + Register Upgrade ================= */
export const DRAFTS_KEY = "ear_ielts_drafts_v1", DRAFTS_MAX = 30, SPEAKING_SECONDS = 45;
export const OFFLINE_QUESTIONS = Object.freeze([
  { id: "q01", part: "Part 2", topic_en: "technology", question_en: "Describe a piece of technology that you find very useful. You should say what it is, how often you use it, and explain why it is useful to you.", cues_ru: ["что это за устройство", "как часто пользуетесь", "чем оно полезно"] },
  { id: "q02", part: "Part 3", topic_en: "technology", question_en: "How has technology changed the way people communicate with each other, and are all of these changes positive?", cues_ru: ["плюсы и минусы", "личное общение vs онлайн"] },
  { id: "q03", part: "Part 2", topic_en: "education", question_en: "Describe a teacher who has had a strong influence on you. You should say who the teacher was, what they taught, and explain how they influenced you.", cues_ru: ["кто этот человек", "чему учил", "как повлиял"] },
  { id: "q04", part: "Part 3", topic_en: "education", question_en: "Should university education be free for everyone, or should students contribute to the cost?", cues_ru: ["доступность", "качество и ответственность"] },
  { id: "q05", part: "Part 2", topic_en: "work", question_en: "Describe a job that you would like to do in the future. You should say what the job is, what skills it requires, and explain why it appeals to you.", cues_ru: ["что за работа", "какие навыки", "почему привлекает"] },
  { id: "q06", part: "Part 3", topic_en: "work", question_en: "What makes a job satisfying, and is a high salary the most important factor for most people?", cues_ru: ["деньги vs смысл", "баланс жизни и работы"] },
  { id: "q07", part: "Part 2", topic_en: "cities", question_en: "Describe a place in your city that you enjoy visiting. You should say where it is, what you do there, and explain why you like it.", cues_ru: ["где находится", "что делаете там", "почему нравится"] },
  { id: "q08", part: "Part 3", topic_en: "cities", question_en: "Is it better to live in a large city or in a small town? Why do you think so?", cues_ru: ["возможности", "стоимость и качество жизни"] },
  { id: "q09", part: "Part 2", topic_en: "environment", question_en: "Describe something you do to help protect the environment. You should say what you do, how often you do it, and explain why it matters.", cues_ru: ["что делаете", "как часто", "почему это важно"] },
  { id: "q10", part: "Part 3", topic_en: "environment", question_en: "Who should take more responsibility for protecting the environment: governments, companies or individuals?", cues_ru: ["роль государства", "роль бизнеса и людей"] },
  { id: "q11", part: "Part 2", topic_en: "habits", question_en: "Describe a good habit that you have. You should say what it is, when you developed it, and explain how it benefits you.", cues_ru: ["какая привычка", "как появилась", "чем полезна"] },
  { id: "q12", part: "Part 3", topic_en: "habits", question_en: "Why do many people find it difficult to change their habits, even when they know the change would be good for them?", cues_ru: ["мотивация", "окружение и усталость"] },
  { id: "q13", part: "Part 2", topic_en: "culture", question_en: "Describe a traditional festival or celebration in your country. You should say when it takes place, what people do, and explain what it means to you.", cues_ru: ["когда проходит", "что делают люди", "что значит для вас"] },
  { id: "q14", part: "Part 3", topic_en: "culture", question_en: "Do traditions still matter in modern society, or are they becoming less important?", cues_ru: ["идентичность", "изменения у молодёжи"] },
  { id: "q15", part: "Part 2", topic_en: "health", question_en: "Describe a time when you tried to improve your health. You should say what you did, how long you did it, and explain how it affected you.", cues_ru: ["что делали", "как долго", "какой эффект"] },
  { id: "q16", part: "Part 3", topic_en: "health", question_en: "What can governments do to encourage people to adopt healthier lifestyles?", cues_ru: ["налоги и реклама", "школы и спорт"] },
  { id: "q17", part: "Part 2", topic_en: "education", question_en: "Describe a skill that you have learned recently. You should say what the skill is, how you learned it, and explain why you wanted to learn it.", cues_ru: ["какой навык", "как учились", "зачем нужен"] },
  { id: "q18", part: "Part 3", topic_en: "work", question_en: "How is automation likely to change the kinds of jobs that are available in the future?", cues_ru: ["какие профессии исчезнут", "новые навыки"] }
]);

export function wordForms(b) {
  const f = new Set([b]);
  if (/[^aeiou]y$/.test(b)) { const x = b.slice(0, -1); f.add(x + "ies"); f.add(x + "ied"); f.add(b + "ing"); f.add(b + "s"); }
  else {
    f.add(b + "s"); f.add(b + "es"); f.add(b + "ed"); f.add(b + "ing"); f.add(b + "d");
    if (b.endsWith("e")) f.add(b.slice(0, -1) + "ing");
    if (/[^aeiou][aeiou][^aeiouwxy]$/.test(b)) { const l = b.slice(-1); f.add(b + l + "ed"); f.add(b + l + "ing"); }
  }
  return [...f];
}
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function usesLemma(text, lemma) {
  const words = norm(lemma).replace(/^to\s+(?=\S)/, "").split(/\s+/).filter(Boolean); if (!words.length) return false;
  const first = words[0], forms = /^[a-z]+$/.test(first) ? wordForms(first).sort((a, b) => b.length - a.length) : [first];
  const rest = words.slice(1).map(w => "\\s+" + reEsc(w));
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])(?:${forms.map(reEsc).join("|")})${rest.join("")}(?=$|[^\\p{L}\\p{N}])`, "iu");
  return re.test(norm(text));
}
export function detectUsedWords(text, lemmas) { const out = {}; for (const l of lemmas || []) out[l] = usesLemma(text, l); return out; }

export function pickSpeakingTargets(pool, n = 3, { now = Date.now(), rng = Math.random } = {}) {
  const rows = [];
  for (const c of Array.isArray(pool) ? pool : []) {
    if (!c?.key || !c.lemma || c.status === "known" || /\s/.test(c.lemma) || !(c.translation || c.en_def)) continue;
    const zipf = Number.isFinite(c.zipf) ? c.zipf : null, learned = c.fsrs_state && c.fsrs_state !== "new";
    const mature = (Number(c.repetitions) >= 2 || Number(c.stability) >= 5) && zipf !== null && zipf >= 2.0 && zipf <= 4.6;
    const bucket = learned && Number(c.due_at) <= now ? 0 : mature ? 1 : 2;
    rows.push({ bucket, r: rng(), t: { cardKey: c.key, lemma: String(c.lemma), meaning_ru: strOf(c.translation, 120), pos: strOf(c.pos, 20) } });
  }
  rows.sort((a, b) => a.bucket - b.bucket || a.r - b.r);
  const out = rows.slice(0, Math.max(0, Math.min(3, n))).map(x => x.t);
  return out.length >= 2 ? out : [];
}
export function buildSpeakingGroups(pool, count, rng = Math.random, now = Date.now()) {
  const groups = [], used = new Set();
  for (let i = 0; i < count; i++) {
    const left = pool.filter(c => !used.has(c.key)), t = pickSpeakingTargets(left, 3, { now, rng });
    if (!t.length) break; t.forEach(x => used.add(x.cardKey)); groups.push({ id: groups.length, targets: t });
  }
  return groups;
}
export function buildSpeakingPrompt(groups) {
  const system = [
    "You write IELTS Speaking prompts. Return ONLY one JSON object: {\"items\": [...]}.",
    "For EACH group create ONE question: either Part 2 (a cue-card style 'Describe ...' task with 'You should say ...') or Part 3 (an abstract discussion question). Pick a natural IELTS topic where the group's target words could be used organically; never force them. Part 2 cue-card questions must sound like everyday spoken English: if a target word is academic or bookish, build an analytical Part 3 question instead of a conversational Part 2 one.",
    "Each item: {\"group\": number, \"part\": \"Part 2\"|\"Part 3\", \"question_en\": string, \"cues_ru\": [2-3 short Russian cues], \"topic_en\": string, \"follow_up_hint_ru\": string}. Do not mention scores or bands."
  ].join("\n");
  return { system, user: `GROUPS:\n${JSON.stringify(groups)}\n\nReturn JSON: {"items": [ ... ]}` };
}
const hash8 = s => { let h = 5381; for (const ch of String(s)) h = ((h << 5) + h + ch.charCodeAt(0)) | 0; return (h >>> 0).toString(36); };
export const hasBandScore = s => /\b(?:ielts\s*)?band\b[^.\n]{0,12}\d|\b[4-9](?:\.5)?\s*\/\s*9\b|\bbands?\s+score|(?:оценк[аи]|балл[ао]?в?)\s*[:—-]?\s*[0-9](?:[.,][05])?(?:\s*(?:из|\/)\s*9)?/i.test(String(s || ""));
export function validateSpeakingPrompt(item, groups, meta = {}) {
  const fail = reason => ({ ok: false, reason });
  if (!isObj(item)) return fail("not_object");
  const g = groups.find(x => x.id === item.group); if (!g) return fail("group");
  const part = strOf(item.part, 10), q = strOf(item.question_en, 320);
  if (!["Part 2", "Part 3"].includes(part)) return fail("part");
  if (q.length < 20 || wordsOf(q).length < 6) return fail("question_short");
  const cues = (Array.isArray(item.cues_ru) ? item.cues_ru : []).map(x => strOf(x, 80)).filter(Boolean).slice(0, 4);
  if ([q, ...cues, strOf(item.topic_en, 80), strOf(item.follow_up_hint_ru, 200)].some(hasBandScore)) return fail("band_score");
  const lemmas = g.targets.map(t => t.lemma), keys = g.targets.map(t => t.cardKey);
  return { ok: true, drill: { key: drillKey("speaking_prompt", keys[0], hash8(q)), type: "speaking_prompt", card_key: keys[0], sense_id: "", verified: true, created_at: meta.now ?? Date.now(), last_used_at: 0, provider: meta.provider || "", model: meta.model || "",
    payload: { part, question_en: q, cues_ru: cues, target_lemmas: lemmas, target_keys: keys, topic_en: strOf(item.topic_en, 80), follow_up_hint_ru: strOf(item.follow_up_hint_ru, 200) } } };
}

export function buildRegisterPrompt(items) {
  const system = [
    "You are an IELTS Writing Task 2 coach. Return ONLY one JSON object: {\"items\": [...]}.",
    "For EACH target write: b1_sentence — a plain, conversational B1-level sentence (10–20 words) on a typical IELTS Task 2 topic that the learner must rewrite into precise, natural academic C1 (NOT merely longer or more bureaucratic), organically using the target word AND a hedging device (may, tends to, is likely to, in many contexts).",
    "Each item: {\"cardKey\",\"senseId\",\"target_lemma\",\"b1_sentence\",\"task_hint_ru\",\"hedging_cue_en\",\"model_c1\",\"checklist_ru\":[2-4 short Russian checks]}. model_c1 must contain the target word (any natural form) and exactly one clear hedging device; no bloated legalese — aim for concise, natural Academic C1 (never longer or more bureaucratic just for show). Copy cardKey and senseId exactly. Never mention scores or bands."
  ].join("\n");
  return { system, user: `TARGETS:\n${JSON.stringify(items)}\n\nReturn JSON: {"items": [ ... ]}` };
}
const HEDGE_RE = /\b(may|might|could|can|tends?|tend|likely|unlikely|often|generally|largely|arguably|appears?|seems?|suggests?|perhaps|probably|to some extent|in many (?:contexts|cases)|in some cases|typically|usually)\b/i;
export function validateRegisterDrill(item, card = {}, meta = {}) {
  const fail = reason => ({ ok: false, reason });
  if (!isObj(item)) return fail("not_object");
  const b1 = strOf(item.b1_sentence, 300), c1 = strOf(item.model_c1, 400), lemma = strOf(item.target_lemma, 80) || card.lemma || "";
  const bw = wordsOf(b1).length; if (bw < 8 || bw > 28) return fail("b1_length");
  if (!c1 || norm(c1) === norm(b1)) return fail("c1_same");
  if (!usesLemma(c1, card.lemma || lemma)) return fail("c1_no_target");
  if (!HEDGE_RE.test(c1)) return fail("c1_no_hedge");
  const checklist = (Array.isArray(item.checklist_ru) ? item.checklist_ru : []).map(x => strOf(x, 160)).filter(Boolean);
  if (checklist.length < 2 || checklist.length > 4) return fail("checklist");
  const cue = strOf(item.hedging_cue_en, 160); if (!cue) return fail("no_cue");
  const hint = strOf(item.task_hint_ru, 200);
  if ([b1, c1, cue, hint, ...checklist].some(hasBandScore)) return fail("band_score");
  const cardKey = strOf(item.cardKey, 300) || card.key, senseId = strOf(item.senseId, 120);
  if (!cardKey || (card.key && cardKey !== card.key)) return fail("card_mismatch");
  return { ok: true, drill: { key: drillKey("register_upgrade", cardKey, senseId), type: "register_upgrade", card_key: cardKey, sense_id: senseId, verified: true, created_at: meta.now ?? Date.now(), last_used_at: 0, provider: meta.provider || "", model: meta.model || "",
    payload: { target_lemma: card.lemma || lemma, b1_sentence: b1, task_hint_ru: hint, hedging_cue_en: cue, model_c1: c1, checklist_ru: checklist } } };
}

/* Цитата правки обязана быть подстрокой текста пользователя; иначе quote_fix отбрасывается. */
export function verifyQuoteFix(qf, userText) {
  if (!isObj(qf)) return null;
  const bad = strOf(qf.bad_quote, 200), better = strOf(qf.better, 240), why = strOf(qf.why_ru, 300);
  if (bad.length < 3 || !better || norm(bad) === norm(better)) return null;
  if (!norm(userText).includes(norm(bad))) return null;
  if (hasBandScore(bad + better + why)) return null;
  return { bad_quote: bad, better, why_ru: why };
}
const clean = s => { const t = strOf(s, 500); return hasBandScore(t) ? "" : t; };
export function buildSpeakingCheckPrompt({ question, part, targets, text }) {
  const system = [
    "You are an English speaking coach reviewing a learner's answer to an IELTS Speaking question. The text is an automatic speech transcript or typed text.",
    "Do NOT assess pronunciation or fluency of sound. Do NOT give an IELTS Band or any numeric score. Review ONLY word choice, collocations, naturalness for spoken English.",
    "Return ONLY JSON: {\"verdict_ru\": string, \"naturalness_ru\": string, \"target_usage\": [{\"lemma\": string, \"used\": boolean, \"natural\": boolean, \"note_ru\": string}], \"quote_fix\": {\"bad_quote\": string, \"better\": string, \"why_ru\": string} | null, \"stronger_phrase_en\": string}.",
    "bad_quote MUST be copied verbatim from the learner's text. If nothing needs fixing set quote_fix to null. Write explanations in Russian."
  ].join("\n");
  return { system, user: JSON.stringify({ part, question, target_words: targets, learner_text: String(text).slice(0, 2000) }) };
}
export function parseSpeakingCheck(data, userText, lemmas = []) {
  if (!isObj(data)) throw new Error("Невалидный ответ модели: ожидался объект");
  const hasUsage = Array.isArray(data.target_usage) && data.target_usage.some(isObj);
  if (!strOf(data.verdict_ru, 500) || !(strOf(data.naturalness_ru, 500) || hasUsage)) throw new Error("Невалидный ответ модели: нет вердикта");
  const d = data, usage = [];
  const byLemma = new Map((Array.isArray(d.target_usage) ? d.target_usage : []).filter(isObj).map(u => [norm(u.lemma), u]));
  for (const lemma of lemmas) {
    const m = byLemma.get(norm(lemma)), used = usesLemma(userText, lemma);
    usage.push({ lemma, used, natural: used && m?.natural === true, note_ru: clean(m?.note_ru) });
  }
  return { verdict_ru: clean(d.verdict_ru), naturalness_ru: clean(d.naturalness_ru), target_usage: usage, quote_fix: verifyQuoteFix(d.quote_fix, userText), stronger_phrase_en: clean(d.stronger_phrase_en) };
}
export function buildRegisterCheckPrompt({ b1, target, text, hint, attempt = 1 }) {
  const system = [
    "You are an academic writing coach (IELTS Task 2, B1 to C1 register upgrade). Judge ONE rewritten sentence. Do NOT give an IELTS Band or any numeric score.",
    "Return ONLY JSON: {\"verdict_ru\": string, \"target_used\": boolean, \"register_ok\": boolean, \"hedging_ok\": boolean, \"good_ru\": string, \"quote_fix\": {\"bad_quote\": string, \"better\": string, \"why_ru\": string} | null}.",
    "register_ok = precise, natural academic C1 (not just longer). bad_quote MUST be copied verbatim from the learner's sentence; otherwise null. Write explanations in Russian."
  ].join("\n");
  return { system, user: JSON.stringify({ original_b1: b1, target_word: target, hedging_hint: hint, attempt, learner_text: String(text).slice(0, 1000) }) };
}
export function parseRegisterCheck(data, userText, lemma) {
  if (!isObj(data) || !strOf(data.verdict_ru, 500) || typeof data.target_used !== "boolean" || typeof data.register_ok !== "boolean") throw new Error("Невалидный ответ модели: неполная проверка");
  const d = data, used = usesLemma(userText, lemma);
  return { verdict_ru: clean(d.verdict_ru), target_used: used && d.target_used === true, register_ok: d.register_ok === true, hedging_ok: d.hedging_ok === true, good_ru: clean(d.good_ru), quote_fix: verifyQuoteFix(d.quote_fix, userText) };
}

/* ---- v4.7: Speaking Part 2 (2 минуты) — встроенные cue cards и разбор по 4 критериям, без Band score ---- */
export const PART2_SECONDS = 120, PART2_PREP_SECONDS = 60;
export const PART2_CRITERIA = Object.freeze([
  Object.freeze({ id: "fluency", name: "Fluency & Coherence" }),
  Object.freeze({ id: "lexical", name: "Lexical Resource" }),
  Object.freeze({ id: "grammar", name: "Grammatical Range & Accuracy" }),
  Object.freeze({ id: "task", name: "Task Coverage" })
]);
export const PART2_CUE_CARDS = Object.freeze([
  Object.freeze({ id: "p2-person", topic: "Describe a person who has influenced you.", points: Object.freeze(["who this person is", "how you know them", "what they did or said", "and explain why they influenced you"]) }),
  Object.freeze({ id: "p2-place", topic: "Describe a place you visited that you would like to go back to.", points: Object.freeze(["where it is", "when you went there", "what you did there", "and explain why you want to return"]) }),
  Object.freeze({ id: "p2-skill", topic: "Describe a skill you learned that was difficult at first.", points: Object.freeze(["what the skill is", "how you learned it", "what was difficult about it", "and explain how you feel about it now"]) }),
  Object.freeze({ id: "p2-book", topic: "Describe a book you read that you found useful.", points: Object.freeze(["what the book is", "when you read it", "what it is about", "and explain why it was useful to you"]) }),
  Object.freeze({ id: "p2-event", topic: "Describe an important event in your life.", points: Object.freeze(["what the event was", "when and where it happened", "who was there", "and explain why it was important"]) }),
  Object.freeze({ id: "p2-gift", topic: "Describe a gift you gave to someone.", points: Object.freeze(["what the gift was", "who you gave it to", "why you chose it", "and explain how the person reacted"]) }),
  Object.freeze({ id: "p2-tech", topic: "Describe a piece of technology you use every day.", points: Object.freeze(["what it is", "how often you use it", "what you use it for", "and explain how your life would change without it"]) }),
  Object.freeze({ id: "p2-weather", topic: "Describe a time when you had to wait for something.", points: Object.freeze(["what you were waiting for", "where you were", "how long you waited", "and explain how you felt while waiting"]) })
]);
export function pickPart2Card(rng = Math.random, excludeId = "") {
  const list = PART2_CUE_CARDS.filter(card => card.id !== excludeId);
  const pool = list.length ? list : PART2_CUE_CARDS;
  return pool[Math.min(pool.length - 1, Math.floor((Number(rng()) || 0) * pool.length))];
}
export function buildPart2CheckPrompt({ card, text, targets = [] }) {
  const system = [
    "You are an IELTS Speaking Part 2 coach reviewing a learner's long turn (automatic transcript or typed text, about 2 minutes).",
    "Do NOT give an IELTS Band, a numeric score, or any grade. Do NOT judge pronunciation of sounds.",
    "Review exactly four criteria: Fluency & Coherence, Lexical Resource, Grammatical Range & Accuracy, Task Coverage (did the answer cover all four cue-card points).",
    "Return ONLY JSON: {\"summary_ru\": string, \"criteria\": [{\"id\": \"fluency\"|\"lexical\"|\"grammar\"|\"task\", \"comment_ru\": string}], \"improvements\": [{\"bad_quote\": string, \"better\": string, \"why_ru\": string}]}.",
    "Give 2 or 3 improvements. bad_quote MUST be copied verbatim from the learner's text. Write comments in Russian."
  ].join("\n");
  const list = (Array.isArray(targets) ? targets : []).map(item => String(item || "").trim()).filter(Boolean).slice(0, 3);
  const hint = list.length ? " If the learner used the target words (" + list.join(", ") + "), say briefly in Russian whether the usage sounded natural." : "";
  return { system: system + hint, user: JSON.stringify({ cue_card: { topic: card?.topic || "", points: card?.points || [] }, target_words: list, learner_text: String(text || "").slice(0, 3000) }) };
}
export function parsePart2Check(data, userText = "") {
  if (!isObj(data)) throw new Error("Невалидный ответ модели: ожидался объект");
  const byId = new Map((Array.isArray(data.criteria) ? data.criteria : []).filter(isObj).map(c => [String(c.id || "").toLowerCase(), c]));
  const criteria = PART2_CRITERIA.map(c => ({ id: c.id, name: c.name, comment_ru: clean(byId.get(c.id)?.comment_ru) }));
  if (!criteria.some(c => c.comment_ru)) throw new Error("Невалидный ответ модели: нет разбора по критериям");
  const improvements = [];
  for (const raw of Array.isArray(data.improvements) ? data.improvements : []) {
    if (!isObj(raw)) continue;
    const fix = verifyQuoteFix(raw, userText);
    if (fix) improvements.push(fix);
    if (improvements.length >= 3) break;
  }
  return { summary_ru: clean(data.summary_ru), criteria, improvements };
}

/* ---- черновики на отложенную проверку (localStorage, ≤30) ---- */
export function readDrafts(storage) {
  try {
    const list = JSON.parse(storage.getItem(DRAFTS_KEY) || "[]");
    return (Array.isArray(list) ? list : []).filter(d => isObj(d) && typeof d.id === "string" && ["speaking", "register"].includes(d.mode) && typeof d.user_text === "string").slice(-DRAFTS_MAX);
  } catch { return []; }
}
export function saveDraft(storage, draft, now = Date.now()) {
  const rec = { id: strOf(draft.id, 60) || `d${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`, mode: draft.mode === "register" ? "register" : "speaking", created_at: now,
    question_en: strOf(draft.question_en, 400), target_keys: (draft.target_keys || []).map(x => strOf(x, 300)).filter(Boolean).slice(0, 3), target_lemmas: (draft.target_lemmas || []).map(x => strOf(x, 80)).filter(Boolean).slice(0, 3), user_text: strOf(draft.user_text, 2000) };
  if (draft.b1_sentence) rec.b1_sentence = strOf(draft.b1_sentence, 300);
  const list = readDrafts(storage).filter(d => d.id !== rec.id); list.push(rec);
  storage.setItem(DRAFTS_KEY, JSON.stringify(list.slice(-DRAFTS_MAX))); return rec;
}
export function removeDraft(storage, id) { storage.setItem(DRAFTS_KEY, JSON.stringify(readDrafts(storage).filter(d => d.id !== id))); }

/* ---- учёт применённых слов: профиль или событие ---- */
export function reportOutputUsage(app, payload, doc = globalThis.document) {
  const lemmas = [...new Set((payload?.lemmas || []).filter(Boolean))]; if (!lemmas.length) return false;
  const detail = { lemmas, cardKeys: lemmas.map(l => (payload.cardKeys || [])[(payload.lemmas || []).indexOf(l)] || ""), mode: payload.mode || "" };
  if (typeof app?.profile?.recordOutputUsage === "function") { Promise.resolve(app.profile.recordOutputUsage(detail)).catch(() => {}); return true; }
  doc?.dispatchEvent?.(new CustomEvent("ear:outputused", { detail })); return true;
}

/* ---- обратный отсчёт (без DOM) ---- */
export class Countdown {
  constructor({ seconds = SPEAKING_SECONDS, now = () => Date.now(), setInterval: si = globalThis.setInterval.bind(globalThis), clearInterval: ci = globalThis.clearInterval.bind(globalThis), onTick = () => {}, onDone = () => {} } = {}) {
    Object.assign(this, { seconds, now, si, ci, onTick, onDone }); this.state = "idle"; this.activeMs = 0; this.since = 0; this.timer = null;
  }
  get elapsedSec() { return (this.activeMs + (this.state === "running" ? this.now() - this.since : 0)) / 1000; }
  get remainingSec() { return Math.max(0, this.seconds - this.elapsedSec); }
  start() { if (this.state === "running") return; if (this.state === "done") this.reset(); this.since = this.now(); this.state = "running"; this.timer = this.si(() => this.tick(), 250); this.onTick(this); }
  tick() { if (this.state !== "running") return; if (this.remainingSec <= 0) { this.stopTimer(); this.state = "done"; this.activeMs = this.seconds * 1000; this.onTick(this); this.onDone(this); } else this.onTick(this); }
  pause() { if (this.state !== "running") return; this.activeMs += this.now() - this.since; this.state = "paused"; this.stopTimer(); this.onTick(this); }
  reset() { this.stopTimer(); this.state = "idle"; this.activeMs = 0; this.onTick(this); }
  stopTimer() { if (this.timer !== null) { this.ci(this.timer); this.timer = null; } }
  destroy() { this.stopTimer(); this.state = "idle"; }
}

/* ---------------- UI ---------------- */
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const btn = (text, cls, fn) => { const b = h("button", cls, text); b.type = "button"; if (fn) b.addEventListener("click", fn); return b; };


/* ================= v5.47: Runglish Detox 50+ (офлайн, без Band score) ================= */
/* Русские кальки уровня B2→C1. `pattern` — короткий шаблон для тихого сканера,
   `wrong`/`right` — контрастная пара предложений для тренажёра. */
const RUNGLISH_TRAP_SEED = Object.freeze([
  { id: "depend-from", cat: "preposition", pattern: "depend from", replacement: "depend on", wrong: "Many outcomes depend from small daily decisions.", right: "Many outcomes depend on small daily decisions.", whyRu: "«Зависеть от» — это depend on; предлог from здесь не работает.", exampleEn: "The result depends on funding." },
  { id: "depends-from", cat: "preposition", pattern: "depends from", replacement: "depends on", wrong: "The result depends from many factors.", right: "The result depends on many factors.", whyRu: "По-русски «зависит от», но по-английски depends on, не from.", exampleEn: "Success depends on preparation." },
  { id: "depends-of", cat: "preposition", pattern: "depends of", replacement: "depends on", wrong: "It depends of the weather.", right: "It depends on the weather.", whyRu: "Устойчивый предлог после depend — только on.", exampleEn: "The plan depends on the budget." },
  { id: "explain-me", cat: "preposition", pattern: "explain me", replacement: "explain to me", wrong: "Could you explain me this rule?", right: "Could you explain this rule to me?", whyRu: "Explain требует to перед адресатом: explain to me.", exampleEn: "She explained the task to me." },
  { id: "suggest-me-to", cat: "grammar", pattern: "suggest me to", replacement: "suggest that I", wrong: "They suggest me to start earlier.", right: "They suggest that I start earlier.", whyRu: "После suggest не ставят объект с инфинитивом: нужен that и целое предложение.", exampleEn: "I suggest that we wait." },
  { id: "make-accent-on", cat: "collocation", pattern: "make an accent on", replacement: "place emphasis on", wrong: "The author makes an accent on detail.", right: "The author places emphasis on detail.", whyRu: "«Делать акцент» — это place emphasis on, а не make an accent.", exampleEn: "Schools place emphasis on reading." },
  { id: "actual-problem", cat: "calque", pattern: "actual problem", replacement: "pressing issue", wrong: "This is an actual problem for big cities.", right: "This is a pressing issue for big cities.", whyRu: "Actual значит «фактический». Для «актуальный» подходят pressing или relevant.", exampleEn: "Housing is a pressing issue." },
  { id: "perspective-job", cat: "calque", pattern: "perspective job", replacement: "promising career", wrong: "She wants a perspective job in IT.", right: "She wants a promising career in IT.", whyRu: "Perspective — «перспектива» как взгляд, а не «перспективный». Для карьеры — promising.", exampleEn: "He built a promising career in design." },
  { id: "nearest-future", cat: "collocation", pattern: "in the nearest future", replacement: "in the near future", wrong: "We will move in the nearest future.", right: "We will move in the near future.", whyRu: "По-русски «в ближайшем будущем», по-английски — in the near future.", exampleEn: "Prices may fall in the near future." },
  { id: "nowadays-people", cat: "register", pattern: "nowadays people", replacement: "in contemporary society", wrong: "Nowadays people spend too much time online.", right: "In contemporary society, people spend too much time online.", whyRu: "Nowadays в начале фразы звучит по-школьному. Для эссе — in contemporary society или today.", exampleEn: "Today, remote work is common." },
  { id: "on-the-other-hand", cat: "register", pattern: "on the other hand", replacement: "by contrast", wrong: "On the other hand, this approach costs more.", right: "By contrast, this approach costs more.", whyRu: "On the other hand уместно только в паре с on the one hand. Иначе — by contrast или however.", exampleEn: "By contrast, the second option is cheaper." },
  { id: "discuss-about", cat: "preposition", pattern: "discuss about", replacement: "discuss", wrong: "They discuss about the new policy.", right: "They discuss the new policy.", whyRu: "Discuss не требует предлога: discuss the policy, не discuss about.", exampleEn: "We discussed the schedule." },
  { id: "consist-from", cat: "preposition", pattern: "consist from", replacement: "consist of", wrong: "The course consists from four modules.", right: "The course consists of four modules.", whyRu: "Устойчивое сочетание: consist of.", exampleEn: "The team consists of five people." },
  { id: "according-to-my-opinion", cat: "calque", pattern: "according to my opinion", replacement: "in my view", wrong: "According to my opinion, this is wrong.", right: "In my view, this is wrong.", whyRu: "According to вводят чужой источник, а не свою точку зрения. Своя — in my view.", exampleEn: "In my view, the plan works." },
  { id: "huge-amount-of-people", cat: "collocation", pattern: "huge amount of people", replacement: "a large number of people", wrong: "A huge amount of people support it.", right: "A large number of people support it.", whyRu: "People считаются, поэтому number, а не amount.", exampleEn: "A large number of people voted." },
  { id: "good-possibilities", cat: "calque", pattern: "good possibilities", replacement: "good opportunities", wrong: "Graduates have good possibilities here.", right: "Graduates have good opportunities here.", whyRu: "Possibility — «вероятность». Для «возможностей» в смысле шансов — opportunities.", exampleEn: "There are good opportunities abroad." },
  { id: "control-the-results", cat: "calque", pattern: "control the results", replacement: "monitor the results", wrong: "We need to control the results monthly.", right: "We need to monitor the results monthly.", whyRu: "Control — «управлять». Для «проверять, отслеживать» — monitor или check.", exampleEn: "The team monitors the results weekly." },
  { id: "feel-myself", cat: "calque", pattern: "feel myself", replacement: "feel", wrong: "I feel myself tired today.", right: "I feel tired today.", whyRu: "По-русски «чувствую себя», по-английски feel не требует myself.", exampleEn: "I feel much better now." },
  { id: "take-a-decision", cat: "collocation", pattern: "take a decision", replacement: "make a decision", wrong: "They took a decision to invest.", right: "They made a decision to invest.", whyRu: "Устойчивое сочетание: make a decision.", exampleEn: "We made a difficult decision." },
  { id: "do-a-mistake", cat: "collocation", pattern: "do a mistake", replacement: "make a mistake", wrong: "Many students do a mistake here.", right: "Many students make a mistake here.", whyRu: "Ошибку «делают» через make: make a mistake.", exampleEn: "I made a mistake in the form." },
  { id: "give-an-advice", cat: "article", pattern: "give an advice", replacement: "give advice", wrong: "Teachers should give an advice gently.", right: "Teachers should give advice gently.", whyRu: "Advice неисчисляемое: без артикля и без множественного числа.", exampleEn: "She gave me good advice." },
  { id: "an-information", cat: "article", pattern: "an information", replacement: "information", wrong: "He shared an information about the course.", right: "He shared information about the course.", whyRu: "Information неисчисляемое: артикль an невозможен.", exampleEn: "The information is useful." },
  { id: "many-researches", cat: "collocation", pattern: "many researches", replacement: "extensive research", wrong: "Many researches confirm this effect.", right: "Extensive research confirms this effect.", whyRu: "Research в значении «исследования» обычно неисчисляемое: extensive research.", exampleEn: "Extensive research supports the claim." },
  { id: "arrive-to", cat: "preposition", pattern: "arrive to", replacement: "arrive at", wrong: "They arrive to the station at nine.", right: "They arrive at the station at nine.", whyRu: "Arrive требует in для города и at для места: arrive at the station.", exampleEn: "We arrived at the airport early." },
  { id: "influence-on-verb", cat: "grammar", pattern: "influence on people", replacement: "influence people", wrong: "Advertising can influence on people.", right: "Advertising can influence people.", whyRu: "Глагол influence не требует on; предлог нужен только существительному influence on.", exampleEn: "Media influence public opinion." },
  { id: "pay-attention-on", cat: "preposition", pattern: "pay attention on", replacement: "pay attention to", wrong: "Governments must pay attention on this problem.", right: "Governments must pay attention to this problem.", whyRu: "Устойчивое сочетание: pay attention to.", exampleEn: "Pay attention to the details." },
  { id: "at-the-end-we", cat: "preposition", pattern: "at the end we", replacement: "in the end we", wrong: "At the end we chose the cheaper plan.", right: "In the end we chose the cheaper plan.", whyRu: "At the end — о конце объекта. «В итоге» — in the end.", exampleEn: "In the end, it worked out." },
  { id: "in-general", cat: "register", pattern: "in general", replacement: "broadly speaking", wrong: "In general, this trend is positive.", right: "Broadly speaking, this trend is positive.", whyRu: "In general встречается в каждом втором эссе. Разнообразьте: broadly speaking, overall.", exampleEn: "Broadly speaking, the idea holds." },
  { id: "very-important", cat: "register", pattern: "very important", replacement: "crucial", wrong: "Sleep is very important for memory.", right: "Sleep is crucial for memory.", whyRu: "Very + прилагательное звучит слабо. Точнее: crucial, pivotal, vital.", exampleEn: "Trust is crucial in teams." },
  { id: "very-big", cat: "register", pattern: "very big", replacement: "substantial", wrong: "The company faces a very big risk.", right: "The company faces a substantial risk.", whyRu: "Вместо very big лучше substantial или considerable.", exampleEn: "They made a substantial investment." },
  { id: "make-a-research", cat: "collocation", pattern: "make a research", replacement: "conduct research", wrong: "Scientists make a research on sleep.", right: "Scientists conduct research on sleep.", whyRu: "Исследование «проводят»: conduct research, не make a research.", exampleEn: "They conduct research every year." },
  { id: "strong-argument", cat: "collocation", pattern: "strong argument", replacement: "compelling argument", wrong: "She gave a strong argument for reform.", right: "She gave a compelling argument for reform.", whyRu: "Strong argument понятно, но для C1 точнее compelling argument.", exampleEn: "That is a compelling argument." },
  { id: "solve-a-question", cat: "collocation", pattern: "solve a question", replacement: "address an issue", wrong: "The law solves a question of safety.", right: "The law addresses an issue of safety.", whyRu: "Вопрос «рассматривают»: address an issue. Solve — про задачу с решением.", exampleEn: "The report addresses an issue of cost." },
  { id: "on-the-picture", cat: "preposition", pattern: "on the picture", replacement: "in the picture", wrong: "On the picture we see a quiet street.", right: "In the picture we see a quiet street.", whyRu: "По-русски «на картинке», по-английски in the picture.", exampleEn: "In the picture, the room is empty." },
  { id: "in-the-same-time", cat: "preposition", pattern: "in the same time", replacement: "at the same time", wrong: "In the same time, costs are rising.", right: "At the same time, costs are rising.", whyRu: "Устойчивое сочетание: at the same time.", exampleEn: "At the same time, demand grew." },
  { id: "tired-from", cat: "preposition", pattern: "tired from", replacement: "tired of", wrong: "People are tired from noise.", right: "People are tired of noise.", whyRu: "Tired of — «устал от чего-то»; tired from — про физическую усталость.", exampleEn: "I am tired of waiting." },
  { id: "listen-music", cat: "preposition", pattern: "listen music", replacement: "listen to music", wrong: "Teenagers listen music while studying.", right: "Teenagers listen to music while studying.", whyRu: "Listen требует to: listen to music.", exampleEn: "She listens to podcasts daily." },
  { id: "wait-me", cat: "preposition", pattern: "wait me", replacement: "wait for me", wrong: "Please wait me near the entrance.", right: "Please wait for me near the entrance.", whyRu: "Wait требует for перед объектом: wait for me.", exampleEn: "We waited for the bus." },
  { id: "married-with", cat: "preposition", pattern: "married with", replacement: "married to", wrong: "He is married with a doctor.", right: "He is married to a doctor.", whyRu: "Устойчивое сочетание: married to.", exampleEn: "She is married to an engineer." },
  { id: "afraid-from", cat: "preposition", pattern: "afraid from", replacement: "afraid of", wrong: "Children are afraid from the dark.", right: "Children are afraid of the dark.", whyRu: "Прилагательное afraid требует of.", exampleEn: "Many people are afraid of change." },
  { id: "good-in", cat: "preposition", pattern: "good in", replacement: "good at", wrong: "She is very good in maths.", right: "She is very good at maths.", whyRu: "Навык описывается через good at.", exampleEn: "He is good at explaining." },
  { id: "interested-by", cat: "preposition", pattern: "interested by", replacement: "interested in", wrong: "Students are interested by history.", right: "Students are interested in history.", whyRu: "Интерес к теме — interested in.", exampleEn: "I am interested in design." },
  { id: "the-most-of-people", cat: "grammar", pattern: "the most of people", replacement: "most people", wrong: "The most of people prefer flexible hours.", right: "Most people prefer flexible hours.", whyRu: "«Большинство людей» — most people, без the и of.", exampleEn: "Most people agree with this." },
  { id: "one-of-the-reason", cat: "grammar", pattern: "one of the reason", replacement: "one of the reasons", wrong: "One of the reason is cost.", right: "One of the reasons is cost.", whyRu: "После one of the — множественное число: reasons.", exampleEn: "One of the reasons is timing." },
  { id: "less-people", cat: "grammar", pattern: "less people", replacement: "fewer people", wrong: "Less people use cash today.", right: "Fewer people use cash today.", whyRu: "Исчисляемое — fewer; less только для неисчисляемого.", exampleEn: "Fewer people commute by car." },
  { id: "amount-of-students", cat: "grammar", pattern: "amount of students", replacement: "number of students", wrong: "The amount of students doubled.", right: "The number of students doubled.", whyRu: "Студенты считаются: the number of students.", exampleEn: "The number of students grew." },
  { id: "advices", cat: "grammar", pattern: "advices", replacement: "advice", wrong: "He gave me several advices.", right: "He gave me some advice.", whyRu: "Advice неисчисляемое: без -s и без several.", exampleEn: "That was useful advice." },
  { id: "equipments", cat: "grammar", pattern: "equipments", replacement: "equipment", wrong: "The lab bought new equipments.", right: "The lab bought new equipment.", whyRu: "Equipment неисчисляемое: без множественного числа.", exampleEn: "The equipment is expensive." },
  { id: "informations", cat: "grammar", pattern: "informations", replacement: "information", wrong: "These informations are outdated.", right: "This information is outdated.", whyRu: "Information неисчисляемое: нет -s и глагол в единственном.", exampleEn: "The information is accurate." },
  { id: "staffs-are", cat: "grammar", pattern: "staffs are", replacement: "staff is", wrong: "The staffs are friendly here.", right: "The staff is friendly here.", whyRu: "Staff — собирательное: the staff is, без -s.", exampleEn: "The staff is well trained." },
  { id: "criteria-is", cat: "grammar", pattern: "criteria is", replacement: "criterion is", wrong: "The main criteria is clarity.", right: "The main criterion is clarity.", whyRu: "Criteria — множественное число; один критерий — criterion.", exampleEn: "The criterion is simple." },
  { id: "datas", cat: "grammar", pattern: "datas", replacement: "data", wrong: "The datas show a clear trend.", right: "The data show a clear trend.", whyRu: "Data уже множественное число: без -s.", exampleEn: "The data show a shift." },
  { id: "there-is-many-reasons", cat: "grammar", pattern: "there is many reasons", replacement: "there are many reasons", wrong: "There is many reasons to try.", right: "There are many reasons to try.", whyRu: "С многими reasons согласование во множественном: there are.", exampleEn: "There are many reasons to wait." },
  { id: "each-of-them-have", cat: "grammar", pattern: "each of them have", replacement: "each of them has", wrong: "Each of them have a role.", right: "Each of them has a role.", whyRu: "Each — единственное число: each of them has.", exampleEn: "Each of them has a task." },
  { id: "majority-thinks", cat: "grammar", pattern: "the majority of people thinks", replacement: "the majority of people think", wrong: "The majority of people thinks so.", right: "The majority of people think so.", whyRu: "После the majority of people глагол во множественном: think.", exampleEn: "The majority of people agree." },
  { id: "spend-time-to", cat: "preposition", pattern: "spend time to", replacement: "spend time on", wrong: "Students spend time to prepare.", right: "Students spend time on preparation.", whyRu: "Время «тратят на»: spend time on + существительное.", exampleEn: "We spend time on research." },
  { id: "the-reason-of", cat: "preposition", pattern: "the reason of", replacement: "the reason for", wrong: "The reason of delay was weather.", right: "The reason for the delay was weather.", whyRu: "Устойчивое сочетание: the reason for.", exampleEn: "The reason for the change is clear." },
  { id: "complain-on", cat: "preposition", pattern: "complain on", replacement: "complain about", wrong: "Residents complain on noise.", right: "Residents complain about noise.", whyRu: "Complain требует about: complain about noise.", exampleEn: "They complained about delays." },
  { id: "rely-from", cat: "preposition", pattern: "rely from", replacement: "rely on", wrong: "Teams rely from clear rules.", right: "Teams rely on clear rules.", whyRu: "Устойчивый предлог после rely — on.", exampleEn: "We rely on feedback." },
  { id: "in-the-last-years", cat: "register", pattern: "in the last years", replacement: "in recent years", wrong: "In the last years prices grew fast.", right: "In recent years prices have grown fast.", whyRu: "Для «в последние годы» естественнее in recent years.", exampleEn: "In recent years, costs have risen." },
  { id: "on-my-opinion", cat: "calque", pattern: "on my opinion", replacement: "in my opinion", wrong: "On my opinion, this is fair.", right: "In my opinion, this is fair.", whyRu: "По-русски «по моему мнению», по-английски in my opinion.", exampleEn: "In my opinion, it works." },
  { id: "very-much-important", cat: "register", pattern: "very much important", replacement: "essential", wrong: "This detail is very much important.", right: "This detail is essential.", whyRu: "Very much не ставится перед важным прилагательным: essential, vital.", exampleEn: "Clarity is essential here." },
  { id: "in-the-modern-world", cat: "register", pattern: "in the modern world", replacement: "today", wrong: "In the modern world, technology rules.", right: "Today, technology shapes daily life.", whyRu: "Шаблон «in the modern world» ослабляет вступление. Начните конкретнее.", exampleEn: "Today, remote work is normal." },
  { id: "it-is-well-known-that", cat: "register", pattern: "it is well known that", replacement: "research suggests that", wrong: "It is well known that sleep matters.", right: "Research suggests that sleep matters.", whyRu: "Общая фраза «it is well known» звучит пусто. Ссылка на исследования точнее.", exampleEn: "Research suggests that habits stick slowly." },
  { id: "the-society", cat: "article", pattern: "the society", replacement: "society", wrong: "The society needs new rules.", right: "Society needs new rules.", whyRu: "Society как общность — без артикля.", exampleEn: "Society changes slowly." },
  { id: "an-advice", cat: "article", pattern: "an advice", replacement: "advice", wrong: "She offered an advice politely.", right: "She offered advice politely.", whyRu: "Advice неисчисляемое: артикль an невозможен.", exampleEn: "He asked for advice." }
]);
/* Совместимость со старой колодой: `type` и `why_ru` остаются на месте. */
const TRAP_TYPE_BY_CAT = Object.freeze({ preposition: "calque", calque: "calque", article: "grammar", collocation: "calque", register: "register", grammar: "sva" });
export const RUNGLISH_TRAPS = Object.freeze(RUNGLISH_TRAP_SEED.map(trap => Object.freeze({
  ...trap,
  type: TRAP_TYPE_BY_CAT[trap.cat] || "calque",
  why_ru: trap.whyRu
})));

const REGEX_SPECIALS = /[.*+?^${}()|[\]\\]/g;
function trapMatcher(pattern) {
  const words = String(pattern || "").toLowerCase().split(/\s+/).filter(Boolean).map(word => word.replace(REGEX_SPECIALS, "\\$&"));
  if (!words.length) return null;
  try { return new RegExp("\\b" + words.join("\\s+") + "\\b", "i"); } catch { return null; }
}
/* Тихий офлайн-сканер: до 3 спокойных подсказок, без lookbehind, без ложных срабатываний на русском. */
export function scanEnglishQuietly(text, { registerPairs = [] } = {}) {
  const source = String(text ?? "");
  if (!source.trim()) return [];
  const latinWords = source.match(/[A-Za-z][A-Za-z'-]+/g) || [];
  if (latinWords.length < 2) return [];
  const out = [];
  const overlap = (start, end) => out.some(item => start < item.end && end > item.start);
  for (const trap of RUNGLISH_TRAPS) {
    const re = trapMatcher(trap.pattern);
    if (!re) continue;
    const match = re.exec(source);
    if (!match) continue;
    const start = match.index, end = match.index + match[0].length;
    if (overlap(start, end)) continue;
    out.push({ id: trap.id, cat: trap.cat, matched: match[0], replacement: trap.replacement, whyRu: trap.whyRu, start, end });
    if (out.length >= 40) break;
  }
  for (const pair of Array.isArray(registerPairs) ? registerPairs : []) {
    const re = trapMatcher(pair?.wrong);
    if (!re) continue;
    const match = re.exec(source);
    if (!match) continue;
    const start = match.index, end = match.index + match[0].length;
    if (overlap(start, end)) continue;
    out.push({ id: "register:" + String(pair.wrong).toLowerCase(), cat: "register", matched: match[0], replacement: String(pair.right || ""), whyRu: String(pair.whyRu || pair.why_ru || ""), start, end });
  }
  out.sort((a, b) => a.start - b.start || a.end - b.end);
  return out.slice(0, 3);
}

/* ================= v5.47: личный журнал Runglish ================= */
export const RUNGLISH_LOG_LS = "hub_runglish_log_v1";
export const RUNGLISH_LOG_MAX_EXAMPLES = 40;
const RUNGLISH_LOG_CATS = Object.freeze(["preposition", "calque", "article", "collocation", "register", "grammar"]);
const runglishCat = value => (RUNGLISH_LOG_CATS.includes(value) ? value : "calque");
const runglishShort = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
function runglishStore(store) {
  if (store && typeof store.getItem === "function") return store;
  try { return globalThis.localStorage || null; } catch { return null; }
}
export function normalizeRunglishLog(raw) {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const cats = {};
  for (const cat of RUNGLISH_LOG_CATS) {
    const value = Math.max(0, Math.round(Number(src.cats?.[cat]) || 0));
    if (value > 0) cats[cat] = value;
  }
  const examples = (Array.isArray(src.examples) ? src.examples : [])
    .filter(item => item && typeof item === "object")
    .map(item => ({
      cat: runglishCat(item.cat),
      wrong: runglishShort(item.wrong, 60),
      right: runglishShort(item.right, 60),
      noteRu: runglishShort(item.noteRu, 140),
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(item.date || "")) ? String(item.date) : ""
    }))
    .filter(item => item.wrong || item.right)
    .slice(0, RUNGLISH_LOG_MAX_EXAMPLES);
  return { cats, examples, updatedAt: Math.max(0, Number(src.updatedAt) || 0) };
}
export function readRunglishLog(store) {
  const target = runglishStore(store);
  if (!target) return normalizeRunglishLog(null);
  try { return normalizeRunglishLog(JSON.parse(target.getItem(RUNGLISH_LOG_LS) || "null")); } catch { return normalizeRunglishLog(null); }
}
function runglishIsoDate(now) {
  const date = new Date(Number(now) || Date.now());
  if (Number.isNaN(date.getTime())) return "";
  return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
}
export function recordRunglishHit({ cat, wrong, right, noteRu, now = Date.now() } = {}, store) {
  const key = runglishCat(cat);
  const log = readRunglishLog(store);
  log.cats[key] = Math.max(0, Number(log.cats[key]) || 0) + 1;
  const example = { cat: key, wrong: runglishShort(wrong, 60), right: runglishShort(right, 60), noteRu: runglishShort(noteRu, 140), date: runglishIsoDate(now) };
  if (example.wrong || example.right) {
    const same = item => item.cat === example.cat && item.wrong === example.wrong && item.right === example.right;
    log.examples = [example, ...log.examples.filter(item => !same(item))].slice(0, RUNGLISH_LOG_MAX_EXAMPLES);
  }
  log.updatedAt = Number(now) || Date.now();
  const target = runglishStore(store);
  if (target) { try { target.setItem(RUNGLISH_LOG_LS, JSON.stringify(log)); } catch { /* место кончилось — журнал не критичен */ } }
  return log;
}
export function topRunglishPatterns(log, limit = 5) {
  const source = normalizeRunglishLog(log);
  const rows = Object.keys(source.cats)
    .map(cat => ({ cat, count: source.cats[cat] }))
    .sort((a, b) => b.count - a.count || a.cat.localeCompare(b.cat))
    .slice(0, Math.max(0, Math.round(Number(limit) || 5)));
  return rows.map(row => {
    const example = source.examples.find(item => item.cat === row.cat) || null;
    return { cat: row.cat, count: row.count, wrong: example?.wrong || "", right: example?.right || "", noteRu: example?.noteRu || "", date: example?.date || "" };
  });
}
export function clearRunglishLog(store) {
  const target = runglishStore(store);
  if (target) { try { target.removeItem(RUNGLISH_LOG_LS); } catch { /* уже пусто */ } }
  return normalizeRunglishLog(null);
}
/* Приоритет колоды: сначала категории, где пользователь чаще спотыкается. */
export function prioritizeTrapsByCategories(traps, cats = []) {
  const order = Array.isArray(cats) ? cats.map(runglishCat) : [];
  const rank = trap => { const i = order.indexOf(trap?.cat); return i < 0 ? order.length + 1 : i; };
  return [...(Array.isArray(traps) ? traps : [])].sort((a, b) => rank(a) - rank(b));
}

/* ================= v5.47: Writing C1–C2 · каркасы и трансформация ================= */
export const WRITING_C1_BLUEPRINTS = Object.freeze([
  { id: "op-remote-work", type: "opinion", typeRu: "Мнение (agree/disagree)", promptEn: "Some believe remote work harms team spirit. To what extent do you agree?", thesisFrame: "While remote work can weaken informal ties, I would argue that deliberate rituals preserve collaboration.", bodyFrames: ["Concede the loss of corridor conversations.", "Show how structured check-ins rebuild trust.", "Illustrate with a distributed team that kept mentoring."], c1Lexis: ["deliberate rituals", "informal ties", "arguably", "preserve collaboration", "erode gradually"], runglishWatchRu: "Не «I think that very important», а arguably точнее: arguably + tends to.", b2Draft: "I think remote work is good but people lose contact.", c1Model: "Remote work arguably erodes informal ties, yet deliberate rituals tend to preserve collaboration.", whyC1Ru: "Хеджирование (arguably, tends to) и точная лексика заменяют категоричное «I think»." },
  { id: "op-uniforms", type: "opinion", typeRu: "Мнение (agree/disagree)", promptEn: "School uniforms should be mandatory. Do you agree?", thesisFrame: "Uniforms are a modest tool: they soften visible inequality without improving teaching.", bodyFrames: ["Acknowledge the symbolic value of dress codes.", "Question the assumption that uniforms raise results.", "Offer a balanced conclusion about priorities."], c1Lexis: ["modest tool", "visible inequality", "question the assumption", "symbolic value", "balanced conclusion"], runglishWatchRu: "«actual problem» → pressing issue; «very important» → pivotal.", b2Draft: "Uniforms are good because everyone looks the same.", c1Model: "Uniforms soften visible inequality; nevertheless, they hardly substitute for teaching quality.", whyC1Ru: "Концессия с nevertheless делает тезис взрослым, без лозунгов." },
  { id: "op-tech-attention", type: "opinion", typeRu: "Мнение (agree/disagree)", promptEn: "Technology has shortened our attention spans. Do you agree?", thesisFrame: "The claim is partly true: tools shape habits, but attention remains trainable.", bodyFrames: ["Separate correlation from causation.", "Name one mechanism behind fragmented focus.", "Propose a practical countermeasure."], c1Lexis: ["correlation from causation", "fragmented focus", "trainable", "countermeasure", "partly true"], runglishWatchRu: "Вместо «nowadays people» — today или in contemporary society.", b2Draft: "Nowadays people cannot focus because of phones.", c1Model: "Today, fragmented focus is common, yet attention remains trainable with deliberate practice.", whyC1Ru: "Причинность названа точно (mechanism), а не бытовым «because of phones»." },
  { id: "op-public-transport", type: "opinion", typeRu: "Мнение (agree/disagree)", promptEn: "Public transport should be free for students. Do you agree?", thesisFrame: "Free fares for students are a targeted subsidy with measurable social returns.", bodyFrames: ["Frame the policy as investment, not gift.", "Anticipate the funding objection.", "Close with a proportionate recommendation."], c1Lexis: ["targeted subsidy", "measurable returns", "anticipate the objection", "proportionate", "investment"], runglishWatchRu: "«perspective job» → promising career; «solve a question» → address an issue.", b2Draft: "Free buses are good for students and bad for budget.", c1Model: "Free fares act as a targeted subsidy; the funding objection is real, yet proportionate.", whyC1Ru: "Тезис назван термином (subsidy) и сразу ставит возражение в рамку." },
  { id: "disc-ai-education", type: "discussion", typeRu: "Обсуждение двух взглядов", promptEn: "Some see AI as a tutor; others see it as a shortcut. Discuss both views.", thesisFrame: "Both readings capture half of the picture: the outcome hinges on how the tool is framed.", bodyFrames: ["Present the tutoring view fairly.", "Present the shortcut worry fairly.", "Weigh them with one criterion."], c1Lexis: ["hinges on", "captures half of the picture", "weigh the views", "framed", "one criterion"], runglishWatchRu: "Не «on the other hand» без пары — by contrast или however.", b2Draft: "Some people like AI, other people do not like it.", c1Model: "The tutoring view is plausible; by contrast, the shortcut worry is equally grounded.", whyC1Ru: "Симметричное изложение с by contrast вместо механического перечисления." },
  { id: "disc-homework", type: "discussion", typeRu: "Обсуждение двух взглядов", promptEn: "Homework is either essential practice or wasted evenings. Discuss both views.", thesisFrame: "Homework works when it is short, purposeful and reviewed; otherwise it is ritual.", bodyFrames: ["State the practice argument with evidence language.", "State the burden argument with empathy.", "Resolve with a design condition."], c1Lexis: ["purposeful", "ritual", "design condition", "evidence suggests", "burden"], runglishWatchRu: "«make a research» → conduct research; «many researches» → extensive research.", b2Draft: "Homework helps but sometimes it is too much.", c1Model: "Evidence suggests that brief, purposeful homework consolidates learning; beyond that, it becomes ritual.", whyC1Ru: "Одно условие (design condition) заменяет расплывчатое «sometimes too much»." },
  { id: "disc-tourism", type: "discussion", typeRu: "Обсуждение двух взглядов", promptEn: "Tourism brings income and damage. Discuss both sides.", thesisFrame: "Tourism is an export industry whose costs are local and whose gains are uneven.", bodyFrames: ["Quantify the income side in language of distribution.", "Describe the local cost side concretely.", "Suggest a management lever."], c1Lexis: ["uneven gains", "local costs", "management lever", "export industry", "concretely"], runglishWatchRu: "«huge amount of people» → a large number of people.", b2Draft: "Tourism gives money but a lot of people suffer.", c1Model: "Tourism generates income, yet its costs concentrate locally and its gains remain uneven.", whyC1Ru: "Противопоставление через yet и точные существительные вместо «a lot of»." },
  { id: "disc-online-learning", type: "discussion", typeRu: "Обсуждение двух взглядов", promptEn: "Online learning is flexible but isolating. Discuss both views.", thesisFrame: "Flexibility and isolation are two faces of the same design choice: asynchronous study.", bodyFrames: ["Explain the flexibility gain.", "Explain the isolation mechanism.", "Propose a hybrid safeguard."], c1Lexis: ["two faces of the same choice", "asynchronous", "safeguard", "mechanism", "hybrid"], runglishWatchRu: "«very big» → substantial; «in general» → broadly speaking.", b2Draft: "Online study is comfortable but lonely.", c1Model: "Asynchronous study delivers flexibility and, by the same design, risks isolation.", whyC1Ru: "Одна причина объясняет оба эффекта — это уровень C2." },
  { id: "ps-congestion", type: "problem_solution", typeRu: "Проблема и решение", promptEn: "Traffic congestion is worsening in many cities. What problems does it cause and how can it be solved?", thesisFrame: "Congestion is a pricing and planning problem before it is a road-capacity problem.", bodyFrames: ["Name two concrete harms.", "Reframe the cause as incentives.", "Propose one feasible measure with a caveat."], c1Lexis: ["reframe", "incentives", "feasible measure", "with a caveat", "capacity"], runglishWatchRu: "«control the results» → monitor the results; «take a decision» → make a decision.", b2Draft: "Traffic is bad and we must build more roads.", c1Model: "Congestion stems largely from pricing incentives; a feasible measure is a modest cordon charge, with a caveat for low-income drivers.", whyC1Ru: "Причина переформулирована, мера названа с оговоркой — это зрелая аргументация." },
  { id: "ps-loneliness", type: "problem_solution", typeRu: "Проблема и решение", promptEn: "Loneliness among older people is rising. What causes it and what could help?", thesisFrame: "The causes are structural — mobility, retirement and dispersed families — so the fixes must be structural too.", bodyFrames: ["Separate structural from personal causes.", "Describe one low-cost intervention.", "Note what success would look like."], c1Lexis: ["structural causes", "dispersed families", "low-cost intervention", "what success looks like", "mobility"], runglishWatchRu: "«feel myself lonely» → feel lonely.", b2Draft: "Old people are lonely because children live far away.", c1Model: "Loneliness has structural roots: retirement removes routine, and dispersed families thin out daily contact.", whyC1Ru: "Причины названы механизмами, а не бытовым «дети далеко»." },
  { id: "ps-food-waste", type: "problem_solution", typeRu: "Проблема и решение", promptEn: "Food waste is high in wealthy countries. What problems does it create and how can it be reduced?", thesisFrame: "Waste is a logistics and labelling problem, not a moral failing of shoppers.", bodyFrames: ["Link waste to a measurable harm.", "Identify one labelling practice.", "Recommend a realistic change."], c1Lexis: ["measurable harm", "labelling practice", "realistic change", "logistics", "moral failing"], runglishWatchRu: "«consist from» → consist of; «according to my opinion» → in my view.", b2Draft: "People throw away a lot of food and it is bad.", c1Model: "Much food waste traces to labelling practice; clearer date wording would be a realistic change.", whyC1Ru: "Проблема привязана к конкретной практике, а не к осуждению людей." },
  { id: "ps-screen-time", type: "problem_solution", typeRu: "Проблема и решение", promptEn: "Children spend too long on screens. What problems arise and how can parents respond?", thesisFrame: "The problem is less the screen than the absence of an alternative that competes for attention.", bodyFrames: ["Name a developmental risk without alarmism.", "Explain the competing-alternative idea.", "Offer a household rule that scales."], c1Lexis: ["without alarmism", "competing for attention", "developmental risk", "household rule", "scales"], runglishWatchRu: "«do a mistake» → make a mistake; «give an advice» → give advice.", b2Draft: "Screens are bad for children and parents must forbid them.", c1Model: "Screens displace alternatives rather than simply harm; parents who offer a competing activity change the balance.", whyC1Ru: "Механизм замещения вместо запрета — спокойный и точный взгляд." },
  { id: "ad-city-life", type: "advantages_disadvantages", typeRu: "Плюсы и минусы", promptEn: "More people move to big cities. What are the advantages and disadvantages?", thesisFrame: "Cities concentrate opportunity and cost in the same square kilometre.", bodyFrames: ["State the opportunity advantage.", "State the cost disadvantage.", "Weigh with a time horizon."], c1Lexis: ["concentrate", "time horizon", "square kilometre", "cost of agglomeration", "opportunity"], runglishWatchRu: "«in the nearest future» → in the near future.", b2Draft: "Big cities have many jobs but life is expensive.", c1Model: "Cities concentrate opportunity and, within the same square kilometre, the cost of agglomeration.", whyC1Ru: "Одна метафора удерживает оба полюса — это приём C1–C2." },
  { id: "ad-gap-year", type: "advantages_disadvantages", typeRu: "Плюсы и минусы", promptEn: "Taking a gap year before university has advantages and disadvantages. Discuss.", thesisFrame: "A gap year rewards those who plan it and penalises those who drift.", bodyFrames: ["Describe the planning advantage.", "Describe the drift risk.", "Conclude conditionally."], c1Lexis: ["rewards those who", "drift", "conditionally", "momentum", "structured"], runglishWatchRu: "«lose a year» звучит как калка — talk about momentum instead.", b2Draft: "Gap year is good for travel but you can forget studying.", c1Model: "A structured gap year builds momentum; an unplanned one risks drift.", whyC1Ru: "Условие в одном предложении заменяет два общих утверждения." },
  { id: "ad-tourism-local", type: "advantages_disadvantages", typeRu: "Плюсы и минусы", promptEn: "Local tourism has grown quickly. What are its advantages and disadvantages?", thesisFrame: "Local tourism spreads income geographically while testing the very places it celebrates.", bodyFrames: ["Name the distribution advantage.", "Name the carrying-capacity risk.", "Close with a management note."], c1Lexis: ["carrying capacity", "distribution advantage", "celebrates", "geographically", "management note"], runglishWatchRu: "«on the picture» → in the picture; «at the end we» → in the end we.", b2Draft: "Local tourism helps small towns but roads become busy.", c1Model: "Local tourism distributes income widely, yet it strains carrying capacity in the same places it celebrates.", whyC1Ru: "Точный термин carrying capacity делает вывод профессиональным." },
  { id: "ad-university-fees", type: "advantages_disadvantages", typeRu: "Плюсы и минусы", promptEn: "Universities charge high tuition fees. What are the advantages and disadvantages?", thesisFrame: "Fees buy institutional capacity and sell access, so the design question is who pays when.", bodyFrames: ["State the capacity advantage.", "State the access disadvantage.", "Propose a condition for fairness."], c1Lexis: ["institutional capacity", "access", "who pays when", "design question", "fairness"], runglishWatchRu: "«an information» → information; «many researches» → extensive research.", b2Draft: "Fees give money to universities but poor students cannot pay.", c1Model: "Fees sustain institutional capacity while rationing access; the design question is who pays when.", whyC1Ru: "Вопрос переформулирован как условие справедливости — это C2-ход." },
  { id: "transform-nominalisation", type: "opinion", typeRu: "Трансформация: номинализация", promptEn: "Transform a plain claim into academic prose.", thesisFrame: "Nominalisation turns actions into nouns, so the sentence can carry judgement.", bodyFrames: ["Find the verb that hides the judgement.", "Turn it into a noun phrase.", "Check the sentence still has an agent."], c1Lexis: ["nominalisation", "judgement", "agent", "noun phrase", "compressed"], runglishWatchRu: "Не превращайте всё в существительные: нужен агент действия.", b2Draft: "Governments spend more money, so schools improve.", c1Model: "Increased public spending on schools has improved outcomes.", whyC1Ru: "Номинализация сжимает причинность, но агент (public spending) остаётся." },
  { id: "transform-concession", type: "discussion", typeRu: "Трансформация: уступка", promptEn: "Add a concession without weakening the thesis.", thesisFrame: "Concession signals maturity: concede the point, then keep your claim.", bodyFrames: ["Name the opposing fact precisely.", "Use albeit or notwithstanding.", "Return to the main claim."], c1Lexis: ["albeit", "notwithstanding", "concede", "maturity", "main claim"], runglishWatchRu: "«although but» — двойная уступка; нужен один маркер.", b2Draft: "Although it is expensive but it is useful.", c1Model: "Albeit costly, the scheme remains useful.", whyC1Ru: "Albeit + прилагательное даёт компактную уступку без двойного союза." },
  { id: "transform-hedging", type: "opinion", typeRu: "Трансформация: хеджирование", promptEn: "Soften a claim so it sounds evidence-based.", thesisFrame: "Hedging is not weakness: it signals calibration.", bodyFrames: ["Spot the absolute claim.", "Add arguably or tends to.", "Keep one clear commitment."], c1Lexis: ["calibration", "arguably", "tends to", "absolute claim", "commitment"], runglishWatchRu: "«all people think» → most people tend to think.", b2Draft: "All people think money is the main thing.", c1Model: "Most people arguably prioritise income, though priorities tend to shift with age.", whyC1Ru: "Два хеджа и одна оговорка — заявление становится защищаемым." }
]);
/* ================= v5.47: вечерняя рефлексия на английском (2 минуты) ================= */
export const EVENING_REFLECTION_PROMPTS = Object.freeze([
  "What was one small thing that went smoothly today?",
  "What took more energy than expected today, and why?",
  "What is one thing you want to keep simple tomorrow?",
  "Which conversation stayed with you today, and what made it memorable?",
  "What did you notice today that you usually walk past?",
  "Where did you hesitate today, and what would help next time?",
  "What did you finish today that you had postponed for a while?",
  "What felt easier than you expected?",
  "What did you learn about your own pace today?",
  "Which small decision made the rest of the day lighter?",
  "What would you like to thank yourself for today?",
  "What was one moment of quiet today?",
  "Who helped you today, even in a small way?",
  "What did you avoid today, and was that the right call?",
  "What is one thing you would repeat tomorrow?",
  "What surprised you today?",
  "What did your body ask for today?",
  "Which task gave you more satisfaction than you predicted?",
  "What did you say no to today, and how did it feel?",
  "What is one detail from today you want to remember?",
  "Where did you make progress you cannot see yet?",
  "What did you read or hear today that stayed with you?",
  "What would make tomorrow's morning calmer?",
  "Which habit helped you today?",
  "What did you do differently today compared with last week?",
  "What is one thing you are looking forward to?",
  "What did you let go of today?",
  "Which moment today felt like enough?",
  "What would you tell a friend about your day?",
  "What is one word that describes today, and why?"
]);
/* Детерминированный выбор: одна и та же дата — один и тот же вопрос. */
export function getReflectionPromptForDate(dateIso) {
  const raw = String(dateIso ?? "");
  const key = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : "";
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) % 1000003;
  const index = EVENING_REFLECTION_PROMPTS.length ? hash % EVENING_REFLECTION_PROMPTS.length : 0;
  return EVENING_REFLECTION_PROMPTS[index];
}
/* Живая подсветка целевых слов: чип становится зелёным, как только слово появилось в тексте. */
export function detectUsedTargetWords(text, words = []) {
  const source = String(text ?? "");
  const out = {};
  for (const word of Array.isArray(words) ? words : []) {
    const lemma = String(word || "").trim();
    if (lemma) out[lemma] = usesLemma(source, lemma);
  }
  return out;
}
export function validateRunglishItem(item) {
  if (!item || typeof item !== "object") return false;
  const wrong = String(item.wrong || "").trim(), right = String(item.right || "").trim(), why = String(item.why_ru || "").trim();
  if (!wrong || !right || !why || wrong.toLowerCase() === right.toLowerCase()) return false;
  if ([wrong, right, why].some(hasBandScore)) return false;
  return /[а-яё]/i.test(why);
}
/* Колода на 2 минуты: n контрастных пар + (если пакет ielts_pro есть) раунды Register Upgrade. */
export function buildRunglishDetox(pool = [], rng = Math.random, { traps = 6, upgrades = 2, priorityCats = [] } = {}) {
  const bag = RUNGLISH_TRAPS.filter(validateRunglishItem).slice();
  for (let i = bag.length - 1; i > 0; i--) { const j = Math.min(i, Math.floor((Number(rng()) || 0) * (i + 1))); [bag[i], bag[j]] = [bag[j], bag[i]]; }
  /* v5.47: сначала те категории, где пользователь чаще спотыкался в своих правках. */
  const ordered = prioritizeTrapsByCategories(bag, priorityCats);
  const out = ordered.slice(0, traps).map(item => {
    const flip = (Number(rng()) || 0) >= 0.5;
    const options = flip ? [item.right, item.wrong] : [item.wrong, item.right];
    return { kind: "trap", id: item.id, type: item.type, options, correct: item.right, wrong: item.wrong, why_ru: item.why_ru };
  });
  const used = new Set();
  for (let guard = 0; guard < 12 && out.filter(x => x.kind === "register").length < upgrades && Array.isArray(pool) && pool.length; guard++) {
    const round = buildUpgradeRound(pool, rng, { excludeBase: [...used].pop() || "" });
    if (!round || used.has(round.base)) continue;
    used.add(round.base);
    out.push({ kind: "register", id: "up-" + round.base, base: round.base, pos: round.pos, options: round.options, accepted: round.accepted, correct: round.correct });
  }
  return out;
}
export function checkRunglishAnswer(item, answer) {
  const a = String(answer ?? "").trim().toLowerCase();
  if (!item || !a) return { ok: false };
  if (item.kind === "register") return { ok: (item.accepted || []).some(w => String(w).toLowerCase() === a) };
  return { ok: a === String(item.correct).toLowerCase() };
}
export const RUNGLISH_SECONDS = 120;

/* Три приоритета письма от Dmitrii — в чек-листе проверки Writing/Register. Никаких численных Band. */
export const WRITING_PRIORITY_CHECKPOINTS = Object.freeze([
  "Вступление из двух предложений, без фоновой фразы о «современном мире».",
  "Два основных абзаца: Topic Sentence → Explanation → Example.",
  "Subject-Verb Agreement и точная часть речи у каждого ключевого слова."
]);
function writingCheckpointsBlock() {
  const box = h("div", "ielts-checkpoints");
  box.append(h("p", "ielts-verdict", "3 приоритета письма"));
  const ul = h("ul", "ielts-why");
  for (const line of WRITING_PRIORITY_CHECKPOINTS) ul.append(h("li", "", line));
  box.append(ul);
  return box;
}

export function installIelts(app) {
  if (app.ielts) return app.ielts;
  let snapshot = { total: 0, collocation_cloze: 0, paraphrase_match: 0, speaking_prompt: 0, register_upgrade: 0 };
  const cache = () => app.aiTutor?.ieltsCache || null;
  const status = async () => {
    const c = cache(); if (!c) return snapshot;
    try { snapshot = countDrills(await c.listDrills()); } catch { /* кэш недоступен */ }
    document.dispatchEvent(new CustomEvent("ear:ieltsstatus", { detail: { ...snapshot } }));
    return snapshot;
  };
  const dlg = h("dialog", "bottom-sheet ielts-dialog"); dlg.id = "dialog-ielts-lab"; dlg.setAttribute("aria-label", "IELTS Lab");
  document.body.append(dlg);
  let session = null, out = null, dict = null, countdown = null, genCtl = null, running = false, genText = "", lastResult = "";
  const disposeOutput = () => { try { dict?.dispose?.(); } catch { /* ok */ } dict = null; countdown?.destroy(); countdown = null; stopTrapAudio(); };

  let checkCtl = null, checkSeq = 0;
  const cancelChecks = () => { checkCtl?.abort(); checkSeq++; checkCtl = null; };
  const beginCheck = () => { cancelChecks(); checkCtl = new AbortController(); return { seq: checkSeq, signal: checkCtl.signal }; };
  const alive = seq => seq === checkSeq && dlg.open;
  const stopGen = () => { genCtl?.abort(); genCtl = null; };
  const close = () => { try { dlg.close(); } catch { /* уже закрыт */ } };
  dlg.addEventListener("close", () => { cancelChecks(); stopGen(); disposeOutput(); running = false; session = null; out = null; });
  window.addEventListener("pagehide", () => { cancelChecks(); stopGen(); disposeOutput(); });

  function header(counter) {
    const head = h("div", "ielts-head");
    head.append(h("h2", "ielts-title", "IELTS Lab"));
    if (counter) head.append(h("span", "ielts-counter", counter));
    const x = btn("×", "ielts-close", close); x.setAttribute("aria-label", "Закрыть"); head.append(x);
    return head;
  }
  function hub() {
    const body = h("div", "ielts-body");
    const tiles = h("div", "ielts-tiles");
    for (const [type, title, sub] of [["collocation_cloze", "Academic Collocation Cloze", "Reading / Writing · Ввод → 1 из 4"], ["paraphrase_match", "Paraphrase Match", "Reading T/F/NG & Headings"], ["speaking_prompt", "Speaking 45s", "Part 2 / Part 3 · 2–3 слова дня"], ["register_upgrade", "Register Upgrade", "Writing Task 2 · B1 → C1 + hedging"]]) {
      const t = btn("", "ielts-tile", () => (type === "speaking_prompt" ? startSpeaking() : type === "register_upgrade" ? startRegister() : startType(type)).catch(e => app.notify(e.message)));
      t.append(h("strong", "", title), h("span", "ielts-sub", sub), h("span", "ielts-count", type === "speaking_prompt" ? `Готово: ${snapshot[type]} · офлайн-вопросов: ${OFFLINE_QUESTIONS.length}` : `Готово офлайн: ${snapshot[type]}`));
      tiles.append(t);
    }
    const part2 = btn("", "ielts-tile", () => startPart2());
    part2.dataset.testid = "ielts-part2-tile"; part2.setAttribute("data-testid", "ielts-part2-tile");
    part2.append(h("strong", "", "Speaking Part 2 (2 мин)"), h("span", "ielts-sub", "Cue card · 60 с подготовки · разбор по 4 критериям"), h("span", "ielts-count", `Карточек: ${PART2_CUE_CARDS.length} · без Band score`));
    tiles.append(part2);
    for (const [id, title, sub, fn] of [
      ["bank", "Part 2 · банк 60 тем", "8 категорий · шпаргалка C1 · случайная тема", () => startBank()],
      ["ref", "Связки и формулы", "60 discourse markers · академические формулы", () => startRef()],
      ["upgrade", "Register Upgrade B1 → C1", "Офлайн: выбери академичный эквивалент", () => startUpgrade()],
      ["runglish", "Runglish Detox · 2 мин", "Офлайн: русские кальки и ошибки согласования", () => startRunglish()],
      ["writing", "✍️ Writing C1–C2", "Каркасы эссе · B2 → C1 · 100% офлайн", () => startWriting()],
      ["traps", "Listening Traps", "Диктант · омофоны и UK · Self-Correction", () => startTraps()]
    ]) {
      const t = btn("", "ielts-tile", () => { Promise.resolve(fn()).catch(e => app.notify(e?.message || "Раздел недоступен")); });
      t.setAttribute("data-testid", "ielts-pack-" + id);
      t.append(h("strong", "", title), h("span", "ielts-sub", sub));
      tiles.append(t);
    }
    body.append(tiles);
    const prep = h("section", "ielts-prep");
    prep.append(h("h3", "", "Офлайн-запас"));
    const sel = h("select", "ielts-select"); sel.setAttribute("aria-label", "Тип заданий");
    for (const [v, t] of [["collocation_cloze", "Коллокации"], ["paraphrase_match", "Перефраз"], ["speaking_prompt", "Speaking"], ["register_upgrade", "Writing B1→C1"], ["mix", "Микс (по 2)"]]) { const o = h("option", "", t); o.value = v; sel.append(o); }
    const go = btn("⚡ Подготовить пакет (8 заданий)", "ielts-primary"), cancel = btn("Отменить", "ielts-secondary"), st = h("p", "ielts-status", genText || lastResult); st.setAttribute("aria-live", "polite");
    cancel.hidden = !running; go.disabled = running;
    go.addEventListener("click", async () => {
      const type = sel.value; running = true; go.disabled = true; cancel.hidden = false; genCtl = new AbortController();
      try {
        const r = await prepareBatchWith({ pool: app.srs?.getIeltsPool?.() || [], cache: cache(), callJson: o => app.aiTutor.callJson(o), type: type === "mix" ? "mix" : type, count: 8, signal: genCtl.signal, onStatus: t => { genText = t; st.textContent = t; } });
        lastResult = describeBatch(r);
      } catch (e) { lastResult = e?.name === "AbortError" ? "Генерация отменена." : "Не удалось подготовить пакет: " + (e?.message || e); }
      running = false; genText = ""; genCtl = null; await status(); if (dlg.open && !session) render();
    });
    cancel.addEventListener("click", stopGen);
    const row = h("div", "ielts-row"); row.append(sel, go, cancel);
    prep.append(row, st);
    if (!app.aiTutor?.hasKeys?.()) prep.append(h("p", "ielts-note", "Для генерации нужен API-ключ ИИ (Настройки → Система и ИИ)."));
    else if (typeof app.aiTutor?.usageLine === "function") prep.append(h("p", "ielts-note ielts-quota", app.aiTutor.usageLine()));
    body.append(prep);
    const drafts = readDrafts(localStorage);
    if (drafts.length) body.append(draftsPanel(drafts));
    if (snapshot.total === 0) {
      const empty = h("section", "ielts-empty");
      empty.append(h("p", "", "Подключите сеть и нажмите «Подготовить пакет», чтобы задания работали в метро офлайн."),
        btn("Быстрый офлайн-режим (без ИИ)", "ielts-secondary", () => startOffline()));
      body.append(empty);
    }
    dlg.replaceChildren(header(""), body);
  }
  /* ---------- v2.5: Output (Speaking 45s / Register Upgrade) ---------- */
  const online = () => globalThis.navigator?.onLine !== false;
  const canAi = () => online() && Boolean(app.aiTutor?.hasKeys?.()) && typeof app.aiTutor?.callJson === "function";
  const poolNow = () => app.srs?.getIeltsPool?.() || [];
  const meaningOf = key => (poolNow().find(c => c.key === key)?.translation) || "";
  function archiveOutputButton(getPayload) {
    const button = btn("★ В Архив фраз", "ielts-archive-phrase", async () => {
      if (!app.zone?.savePhrase) { app.notify("Архив фраз ещё загружается."); return; }
      const payload = getPayload();
      if (!String(payload?.text || "").trim()) { app.notify("Сначала сохраните свой ответ."); return; }
      button.disabled = true;
      try { await app.zone.savePhrase({ sourceType: "ielts", ...payload }); }
      catch (error) { app.notify("Не удалось сохранить фразу: " + error.message); }
      finally { button.disabled = false; }
    });
    return button;
  }
  function draftsPanel(drafts) {
    const box = h("details", "ielts-drafts"); box.append(h("summary", "", `Черновики на проверку: ${drafts.length}`));
    for (const d of drafts) {
      const row = h("div", "ielts-draft"); row.append(h("p", "ielts-muted", `${d.mode === "speaking" ? "Speaking" : "Register"} · ${(d.question_en || d.b1_sentence || "").slice(0, 90)}`));
      const res = h("p", "ielts-status", ""); res.setAttribute("aria-live", "polite");
      const go = btn("✦ Проверить в ИИ", "ielts-secondary", async () => {
        if (!canAi()) { res.textContent = "Нужна сеть и API-ключ ИИ."; return; }
        go.disabled = true; res.textContent = "Проверяю…";
        const { seq, signal } = beginCheck(), submittedText = String(d.user_text || "").trim();
        try {
          if (d.mode === "speaking") {
            const p = buildSpeakingCheckPrompt({ question: d.question_en, part: "", targets: d.target_lemmas, text: submittedText }), r = await app.aiTutor.callJson({ system: p.system, user: p.user, signal, profile: "deep", temperature: OUTPUT_CHECK_TEMPERATURE, timeoutMs: OUTPUT_CHECK_TIMEOUT_MS, maxTokens: OUTPUT_CHECK_MAX_TOKENS });
            if (!alive(seq)) return;
            const c = parseSpeakingCheck(r.data, submittedText, d.target_lemmas); res.textContent = [c.verdict_ru, c.naturalness_ru, c.quote_fix ? `«${c.quote_fix.bad_quote}» → «${c.quote_fix.better}»` : ""].filter(Boolean).join(" · ");
            const good = c.target_usage.filter(u => u.used && u.natural).map(u => u.lemma); if (good.length) reportOutputUsage(app, { lemmas: good, cardKeys: d.target_keys, mode: "speaking" });
          } else {
            const lemma = d.target_lemmas[0] || "", p = buildRegisterCheckPrompt({ b1: d.b1_sentence, target: lemma, text: submittedText, hint: "" }), r = await app.aiTutor.callJson({ system: p.system, user: p.user, signal, profile: "deep", temperature: OUTPUT_CHECK_TEMPERATURE, timeoutMs: OUTPUT_CHECK_TIMEOUT_MS, maxTokens: OUTPUT_CHECK_MAX_TOKENS });
            if (!alive(seq)) return;
            const c = parseRegisterCheck(r.data, submittedText, lemma); res.textContent = [c.verdict_ru, c.good_ru, c.quote_fix ? `«${c.quote_fix.bad_quote}» → «${c.quote_fix.better}»` : ""].filter(Boolean).join(" · ");
            if (c.target_used && c.register_ok) reportOutputUsage(app, { lemmas: [lemma], cardKeys: d.target_keys, mode: "register" });
          }
          if (!alive(seq)) return;
          removeDraft(localStorage, d.id);
        } catch (e) {
          if (e?.name === "AbortError" || !alive(seq)) return;
          res.textContent = "Не удалось проверить (черновик сохранён): " + (e?.message || e); go.disabled = false;
        }
      });
      if (!online()) go.disabled = true;
      row.append(go, btn("Удалить", "ielts-secondary", () => { removeDraft(localStorage, d.id); render(); }), res); box.append(row);
    }
    return box;
  }
  async function startSpeaking() {
    const pool = poolNow(), items = [];
    let cached = []; try { cached = pickSessionDrills(await cache().listDrills(), "speaking_prompt", 3); } catch { /* кэш недоступен */ }
    for (const d of cached) items.push({ id: d.key, drill: d, part: d.payload.part, question_en: d.payload.question_en, cues_ru: d.payload.cues_ru || [], offline: false,
      targets: d.payload.target_lemmas.map((lemma, i) => ({ lemma, cardKey: d.payload.target_keys[i] || "", meaning_ru: meaningOf(d.payload.target_keys[i]) })) });
    if (items.length < 3) {
      const used = new Set(items.flatMap(x => x.targets.map(t => t.cardKey))), left = pool.filter(c => !used.has(c.key));
      for (const q of shuffle(OFFLINE_QUESTIONS).slice(0, 3 - items.length)) {
        const t = pickSpeakingTargets(left.filter(c => !items.some(x => x.targets.some(y => y.cardKey === c.key))), 3); if (!t.length) break;
        items.push({ id: q.id, part: q.part, question_en: q.question_en, cues_ru: q.cues_ru, offline: true, targets: t });
      }
    }
    if (!items.length) { app.notify("Нужно минимум 2 слова в колоде IELTS/книг для Speaking."); return; }
    out = { kind: "speaking", items, index: 0, used: new Set(), keys: new Map() }; render();
  }
  function startPart2() {
    let targets = [];
    try { targets = pickSpeakingTargets(poolNow(), 3); } catch { targets = []; }
    out = { kind: "part2", items: [pickPart2Card()], index: 0, used: new Set(), keys: new Map(), targets }; render();
  }
  function renderPart2() {
    const card = out.items[out.index], body = h("div", "ielts-body");
    body.append(h("span", "ielts-badge", "Speaking Part 2"), h("p", "ielts-stem", card.topic));
    /* v5.47: 2–3 слова дня из SRS — спокойные чипы, нажатие показывает подсказку. */
    const targetChips = [];
    const targets = Array.isArray(out.targets) ? out.targets : [];
    if (targets.length) {
      const tbox = h("div", "ielts-targets");
      tbox.setAttribute("data-testid", "ielts-part2-targets");
      tbox.append(h("p", "ielts-muted", "Слова дня — по желанию:"));
      const peek = h("p", "ielts-anchor ielts-target-peek", "");
      const row = h("div", "ielts-chips");
      for (const item of targets) {
        const chip = btn(item.lemma, "ielts-chip", () => { peek.textContent = item.meaning_ru ? item.lemma + " — " + item.meaning_ru : item.lemma; });
        chip.setAttribute("data-testid", "ielts-target-" + item.lemma);
        targetChips.push({ chip, lemma: item.lemma });
        row.append(chip);
      }
      tbox.append(row, peek);
      body.append(tbox);
    }
    body.append(h("p", "ielts-muted", "You should say:"));
    const ul = h("ul", "ielts-why"); for (const point of card.points) ul.append(h("li", "", point)); body.append(ul);
    appendCheatSheet(body, card);
    const clock = h("span", "ielts-clock", fmt(PART2_PREP_SECONDS)), phase = h("p", "ielts-status", "Подготовка: 60 секунд на заметки. Можно начать сразу."); phase.setAttribute("aria-live", "polite");
    const trow = h("div", "ielts-row ielts-timer");
    const ta = h("textarea", "ielts-input ielts-textarea"); ta.rows = 7; ta.maxLength = 3000; ta.placeholder = "Говорите или печатайте ответ (EN)"; ta.setAttribute("autocapitalize", "none"); ta.spellcheck = false; ta.hidden = true;
    const { mic, supported } = micFor(ta, true); mic.hidden = true;
    /* v5.47: слово дня подсвечивается, как только появляется в ответе. */
    const syncTargets = () => {
      if (!targetChips.length) return;
      const used = detectUsedTargetWords(ta.value, targetChips.map(item => item.lemma));
      for (const item of targetChips) item.chip.classList.toggle("is-used", Boolean(used[item.lemma]));
    };
    ta.addEventListener("input", syncTargets);
    const note = h("p", "ielts-status", ""); note.setAttribute("aria-live", "polite");
    const result = h("div", "ielts-feedback"); result.hidden = true;
    const actions = h("div", "ielts-row");
    let stage = "prep";
    const startSpeech = () => {
      stage = "speak"; countdown?.destroy();
      ta.hidden = false; mic.hidden = false; skipB.hidden = true;
      phase.textContent = "Говорите 2 минуты: таймер идёт, текст сохраняется.";
      clock.textContent = fmt(PART2_SECONDS);
      countdown = new Countdown({ seconds: PART2_SECONDS, onTick: c => { clock.textContent = fmt(c.remainingSec); toggleB.textContent = c.state === "running" ? "Пауза" : c.state === "paused" ? "Дальше" : "Старт"; },
        onDone: () => { try { dict?.stop?.(); } catch { /* ok */ } phase.textContent = "Время вышло — текст сохранён, можно дописать или проверить."; } });
      toggleB.textContent = "Пауза"; countdown.start();
      if (!supported) note.textContent = "Голосовой ввод недоступен — используйте клавиатуру или диктовку Android.";
    };
    const skipB = btn("Начать сразу", "ielts-secondary", () => startSpeech());
    const toggleB = btn("Старт", "ielts-primary", () => {
      if (countdown?.state === "running") countdown.pause(); else countdown?.start();
    });
    countdown = new Countdown({ seconds: PART2_PREP_SECONDS, onTick: c => { clock.textContent = fmt(c.remainingSec); toggleB.textContent = c.state === "running" ? "Пауза" : c.state === "paused" ? "Дальше" : "Старт подготовки"; },
      onDone: () => { if (stage === "prep") startSpeech(); } });
    toggleB.textContent = "Старт подготовки";
    trow.append(clock, toggleB, skipB);
    const needText = () => { if (ta.value.trim().length < 20) { note.textContent = "Сначала скажите или напишите ответ."; return false; } return true; };
    if (canAi()) {
      const check = btn("✦ Разобрать ответ", "ielts-primary", async () => {
        if (!needText()) return; try { dict?.stop?.(); } catch { /* ok */ } countdown?.pause(); check.disabled = true; note.textContent = "Разбираю…";
        const submitted = ta.value.trim(), { seq, signal } = beginCheck();
        try {
          const p = buildPart2CheckPrompt({ card, text: submitted, targets: targets.map(item => item.lemma) });
          const r = await app.aiTutor.callJson({ system: p.system, user: p.user, signal, profile: "deep", temperature: OUTPUT_CHECK_TEMPERATURE, timeoutMs: OUTPUT_GEN_TIMEOUT_MS, maxTokens: OUTPUT_GEN_MAX_TOKENS });
          if (!alive(seq)) return;
          const c = parsePart2Check(r.data, submitted), nodes = [];
          if (c.summary_ru) nodes.push(h("p", "ielts-verdict", c.summary_ru));
          for (const crit of c.criteria) { const row = h("p", "ielts-anchor"); row.append(h("strong", "", crit.name + ": "), document.createTextNode(crit.comment_ru || "без замечаний")); nodes.push(row); }
          if (c.improvements.length) {
            nodes.push(h("p", "ielts-muted", "Что улучшить:"));
            const list = h("ul", "ielts-why");
            for (const fix of c.improvements) { const li = h("li"); li.append(document.createTextNode("«" + fix.bad_quote + "» → "), h("strong", "", "«" + fix.better + "»"), document.createTextNode(fix.why_ru ? " — " + fix.why_ru : "")); list.append(li); }
            nodes.push(list);
          }
          const usedTargets = targets.filter(item => detectUsedTargetWords(submitted, [item.lemma])[item.lemma]);
          if (usedTargets.length) {
            nodes.push(h("p", "ielts-anchor", "Слова дня в ответе: " + usedTargets.map(item => item.lemma).join(", ")));
            reportOutputUsage(app, { lemmas: usedTargets.map(item => item.lemma), cardKeys: usedTargets.map(item => item.cardKey), mode: "speaking" });
          }
          nodes.push(h("p", "ielts-muted", "Общий балл не выставляется: разбор идёт по четырём критериям."));
          note.textContent = ""; result.hidden = false; result.replaceChildren(...nodes); check.disabled = false;
        } catch (e) { if (e?.name === "AbortError" || !alive(seq)) return; check.disabled = false; note.textContent = "Не удалось разобрать: " + (e?.message || e); }
      });
      actions.append(mic, check);
    } else {
      note.textContent = online() ? "Нет API-ключа ИИ — можно потренироваться с таймером без разбора." : "Офлайн: разбор ИИ появится, когда будет сеть и ключ.";
      actions.append(mic);
    }
    actions.append(btn(card.fromBank ? "К банку тем" : "Другая карточка", "ielts-secondary", () => { if (card.fromBank) { void startBank(out.category || "all").catch(() => { out = null; render(); }); return; } out.items = [pickPart2Card(Math.random, card.id)]; out.index = 0; render(); }), btn("Закрыть", "ielts-secondary", close));
    body.append(phase, trow, ta, actions, note, result);
    return body;
  }
  /* ================= v5.47: Writing C1–C2 · каркасы и трансформация (офлайн) ================= */
  let writing = null;
  const WRITING_TYPE_LABELS = Object.freeze({ opinion: "Мнение", discussion: "Обсуждение", problem_solution: "Проблема → решение", advantages_disadvantages: "Плюсы и минусы" });
  function writingDiff(beforeText, afterText) {
    const box = h("p", "ielts-diff");
    for (const part of wordDiff(beforeText, afterText)) {
      const span = h("span", part.kind === "add" ? "ielts-diff-add" : part.kind === "del" ? "ielts-diff-del" : "ielts-diff-same", part.text);
      box.append(span, document.createTextNode(" "));
    }
    return box;
  }
  function writingReviewCard(data, original, submitted) {
    const box = h("div", "ielts-feedback");
    const review = data && typeof data === "object" ? data : {};
    const verdict = hasBandScore(review.verdict_ru) ? "" : String(review.verdict_ru || "").trim();
    if (verdict) box.append(h("p", "ielts-verdict", verdict));
    const natural = hasBandScore(review.natural_en) ? "" : String(review.natural_en || "").trim();
    if (natural) { box.append(h("p", "ielts-muted", "Естественнее:"), writingDiff(submitted || original, natural)); }
    const fixes = (Array.isArray(review.fixes) ? review.fixes : [])
      .map(fix => ({ wrong: String(fix?.wrong || "").trim(), right: String(fix?.right || "").trim(), cat: String(fix?.cat || "calque"), why_ru: String(fix?.why_ru || "").trim() }))
      .filter(fix => fix.wrong && fix.right && !hasBandScore(fix.wrong + fix.right + fix.why_ru)).slice(0, 3);
    if (fixes.length) {
      const list = h("ul", "ielts-why");
      for (const fix of fixes) {
        const li = h("li");
        li.append(document.createTextNode("«" + fix.wrong + "» → "), h("strong", "", fix.right), document.createTextNode(fix.why_ru ? " — " + fix.why_ru : ""));
        const star = btn("★ В Слова (SRS)", "ielts-chip", async () => {
          star.disabled = true;
          try { await app.dictionary?.saveCard?.({ lemma: fix.right, translation: fix.why_ru || fix.right, context: natural || submitted, tags: ["Корректор"] }); app.notify("Слово сохранено в SRS."); }
          catch (error) { app.notify("Не удалось сохранить: " + (error?.message || error)); star.disabled = false; }
        });
        li.append(star);
        list.append(li);
        try { recordRunglishHit({ cat: fix.cat, wrong: fix.wrong, right: fix.right, noteRu: fix.why_ru }); } catch { /* журнал не критичен */ }
      }
      box.append(list);
    }
    const candidates = (Array.isArray(review.save_candidates) ? review.save_candidates : [])
      .map(item => ({ phrase: String(item?.phrase || "").trim(), meaning_ru: String(item?.meaning_ru || "").trim() }))
      .filter(item => item.phrase && !hasBandScore(item.phrase)).slice(0, 3);
    if (candidates.length) {
      const row = h("div", "ielts-chips");
      for (const item of candidates) {
        const chip = btn("★ " + item.phrase, "ielts-chip", async () => {
          chip.disabled = true;
          try { await app.dictionary?.saveCard?.({ lemma: item.phrase, translation: item.meaning_ru, context: natural || submitted, tags: ["Корректор"] }); app.notify("Фраза сохранена в SRS."); }
          catch (error) { app.notify("Не удалось сохранить: " + (error?.message || error)); chip.disabled = false; }
        });
        row.append(chip);
      }
      box.append(h("p", "ielts-muted", "Забрать в SRS:"), row);
    }
    box.append(h("p", "ielts-muted", "Оценка не выставляется: это спокойный разбор, а не экзамен."));
    return box;
  }
  function renderWriting() {
    const body = h("div", "ielts-body"), state = writing || { type: "all", id: "" };
    body.append(h("span", "ielts-badge", "Writing C1–C2"), h("p", "ielts-verdict", "Каркасы и трансформация · офлайн"), h("p", "ielts-muted", "Смотрите, как один и тот же тезис звучит на B2 и на C1. Пишите свой абзац — радар подскажет кальки без оценок."));
    const filters = h("div", "ielts-chips");
    const filterDefs = [["all", "Все"]].concat(Object.keys(WRITING_TYPE_LABELS).map(key => [key, WRITING_TYPE_LABELS[key]]));
    for (const [value, label] of filterDefs) {
      const chip = btn(label, "ielts-chip" + (state.type === value ? " is-active" : ""), () => { writing = { type: value, id: "" }; renderWriting(); });
      chip.setAttribute("aria-pressed", String(state.type === value));
      filters.append(chip);
    }
    body.append(filters);
    const list = WRITING_C1_BLUEPRINTS.filter(item => state.type === "all" || item.type === state.type);
    const listBox = h("div", "ielts-writing-list");
    for (const item of list) {
      const tile = btn("", "ielts-writing-item" + (state.id === item.id ? " is-active" : ""), () => { writing = { type: state.type, id: item.id }; renderWriting(); });
      tile.setAttribute("data-testid", "ielts-writing-" + item.id);
      tile.append(h("strong", "", item.promptEn), h("span", "ielts-sub", (WRITING_TYPE_LABELS[item.type] || item.typeRu) + " · " + item.c1Lexis.slice(0, 2).join(", ")));
      listBox.append(tile);
    }
    body.append(listBox);
    const chosen = list.find(item => item.id === state.id) || list[0];
    if (chosen) {
      const card = h("section", "ielts-writing-card");
      card.setAttribute("data-testid", "ielts-writing-detail");
      card.append(h("span", "ielts-badge", WRITING_TYPE_LABELS[chosen.type] || chosen.typeRu), h("p", "ielts-stem", chosen.promptEn));
      card.append(h("p", "ielts-verdict", "Тезис-каркас"), h("p", "ielts-anchor", chosen.thesisFrame));
      card.append(h("p", "ielts-verdict", "Каркас абзацев"));
      const frames = h("ol", "ielts-why");
      for (const frame of chosen.bodyFrames) frames.append(h("li", "", frame));
      card.append(frames);
      card.append(h("p", "ielts-verdict", "C1-лексика"));
      const lexis = h("div", "ielts-chips");
      for (const word of chosen.c1Lexis) lexis.append(h("span", "ielts-chip is-static", word));
      card.append(lexis);
      card.append(h("p", "ielts-anchor", "Следите за: " + chosen.runglishWatchRu));
      card.append(h("p", "ielts-verdict", "B2 → C1"), writingDiff(chosen.b2Draft, chosen.c1Model));
      card.append(h("p", "ielts-muted", chosen.whyC1Ru));
      body.append(card);

      const draft = h("textarea", "ielts-input ielts-textarea");
      draft.rows = 5; draft.maxLength = 1600; draft.setAttribute("aria-label", "Ваш абзац на английском");
      draft.setAttribute("data-testid", "ielts-writing-draft");
      draft.placeholder = "Ваш абзац на английском (1–3 предложения)…";
      const radar = h("div", "ielts-radar"); radar.setAttribute("data-testid", "ielts-writing-radar"); radar.hidden = true;
      let radarTimer = 0;
      const paintRadar = () => {
        const suggestions = scanEnglishQuietly(draft.value);
        radar.replaceChildren();
        if (!suggestions.length) { radar.hidden = true; return; }
        const top = suggestions[0];
        radar.hidden = false;
        radar.append(h("span", "ielts-radar-text", "💡 " + top.matched + " → " + top.replacement));
        radar.append(btn("Заменить", "ielts-chip", () => {
          draft.value = draft.value.slice(0, top.start) + top.replacement + draft.value.slice(top.end);
          try { recordRunglishHit({ cat: top.cat, wrong: top.matched, right: top.replacement, noteRu: top.whyRu }); } catch { /* журнал не критичен */ }
          paintRadar();
        }));
        radar.append(h("span", "ielts-radar-why", top.whyRu));
      };
      draft.addEventListener("input", () => { clearTimeout(radarTimer); radarTimer = setTimeout(paintRadar, 350); });
      const note = h("p", "ielts-status", ""); note.setAttribute("aria-live", "polite");
      const review = h("div", "ielts-feedback"); review.hidden = true;
      const check = btn("✦ Проверить абзац (ИИ)", "ielts-primary", async () => {
        const text = draft.value.trim();
        if (text.split(/\s+/).filter(Boolean).length < 5) { note.textContent = "Напишите хотя бы одно предложение на английском."; return; }
        if (!canAi()) { note.textContent = "Нужна сеть и ключ ИИ — офлайн-радар работает и без них."; return; }
        check.disabled = true; note.textContent = "Разбираю…";
        const { seq, signal } = beginCheck();
        try {
          const system = ["You are a calm C1–C2 editor for a Russian-speaking writer of IELTS essays.", "Return strict JSON: {\"verdict_ru\": string, \"natural_en\": string, \"fixes\": [{\"wrong\": string, \"right\": string, \"cat\": \"preposition|calque|article|collocation|register|grammar\", \"why_ru\": string}], \"save_candidates\": [{\"phrase\": string, \"meaning_ru\": string}]}.", "verdict_ru: one short encouraging Russian sentence about the paragraph, no scores, no bands, no numbers like 7/9.", "natural_en: the same paragraph rewritten naturally at C1, English only, same meaning, similar length.", "fixes: 1–3 concrete Russian-L1 corrections with short Russian explanations.", "save_candidates: 0–3 short phrases worth keeping in SRS with Russian meaning.", "Never mention band scores, points or grades."].join("\n");
          const r = await app.aiTutor.callJson({ system, user: "Paragraph:\n" + text, signal, profile: "deep", temperature: OUTPUT_CHECK_TEMPERATURE, timeoutMs: OUTPUT_GEN_TIMEOUT_MS, maxTokens: OUTPUT_GEN_MAX_TOKENS });
          if (!alive(seq)) return;
          note.textContent = "";
          review.hidden = false;
          review.replaceChildren(writingReviewCard(r.data, text, text));
          check.disabled = false;
        } catch (error) {
          if (error?.name === "AbortError" || !alive(seq)) return;
          check.disabled = false;
          note.textContent = "Не удалось проверить: " + (error?.message || error);
        }
      });
      body.append(h("p", "ielts-muted", "Свой абзац"), draft, radar, h("div", "ielts-row", check), note, review);
    }
    body.append(btn("К режимам", "ielts-secondary", () => { writing = null; render(); }));
    dlg.replaceChildren(header(""), body);
  }
  function startWriting() { writing = { type: "all", id: "" }; renderWriting(); }
  async function startRegister() {
    let list = []; try { list = pickSessionDrills(await cache().listDrills(), "register_upgrade", 5); } catch { /* кэш недоступен */ }
    if (!list.length) { app.notify("Нет заданий Writing B1→C1: подготовьте пакет (нужны сеть и ключ ИИ)."); return; }
    out = { kind: "register", items: list, index: 0, used: new Set(), keys: new Map() }; render();
  }
  function weakChip(cardKey) {
    const b = btn("↺ В повтор SRS", "ielts-chip", async () => { b.disabled = true; try { const ok = await app.srs?.flagOutputWeak?.(cardKey); app.notify(ok ? "Слово вернётся в ближайший повтор" : "Слово уже в очереди повторов"); } catch (e) { app.notify(e.message); } });
    return b;
  }
  function micFor(textarea, continuous) {
    const mic = btn("🎤 Надиктовать (EN)", "ielts-secondary"), SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (app.aiTutor?.attachDictation && SR) { try { dict?.dispose?.(); } catch { /* ok */ } dict = app.aiTutor.attachDictation(mic, textarea, { lang: "en-US", continuous, dialogEl: dlg, maxMs: 120000 }); }
    else { mic.disabled = true; mic.title = "Голосовой ввод недоступен"; }
    return { mic, supported: Boolean(SR && app.aiTutor?.attachDictation) };
  }
  const outputNext = () => { out.index++; render(); };
  function renderSpeaking() {
    const it = out.items[out.index], body = h("div", "ielts-body");
    body.append(h("span", "ielts-badge", it.part)); if (it.offline) body.append(h("span", "ielts-badge", "Офлайн-вопрос"));
    body.append(h("p", "ielts-stem", it.question_en));
    if (it.cues_ru?.length) body.append(h("p", "ielts-muted", it.cues_ru.join(" · ")));
    const chips = h("div", "ielts-chips"), chipEls = new Map();
    for (const t of it.targets) {
      const c = btn(t.lemma, "ielts-chip"), hint = h("span", "ielts-chip-hint", t.meaning_ru || ""); hint.hidden = true;
      c.addEventListener("click", () => { if (t.meaning_ru) hint.hidden = !hint.hidden; });
      const wrap = h("span", "ielts-chipwrap"); wrap.append(c, hint); chips.append(wrap); chipEls.set(t.lemma, c);
    }
    body.append(chips, h("p", "ielts-note", "Постарайся вплести 2–3 слова органично — если какое-то не ложится в мысль, лучше не натягивать его искусственно."));
    const clock = h("span", "ielts-clock", "00:45"), trow = h("div", "ielts-row ielts-timer");
    const ta = h("textarea", "ielts-input ielts-textarea"); ta.rows = 5; ta.maxLength = 1500; ta.placeholder = "Говорите или печатайте ответ (EN)"; ta.setAttribute("autocapitalize", "none"); ta.spellcheck = false;
    const startB = btn("Старт", "ielts-primary"), resetB = btn("Сброс", "ielts-secondary");
    const note = h("p", "ielts-status", ""); note.setAttribute("aria-live", "polite");
    countdown = new Countdown({ seconds: SPEAKING_SECONDS, onTick: c => { clock.textContent = fmt(c.remainingSec); startB.textContent = c.state === "running" ? "Пауза" : c.state === "paused" ? "Дальше" : "Старт"; },
      onDone: () => { try { dict?.stop?.(); } catch { /* ok */ } note.textContent = "Время вышло — текст сохранён, можно дописать или проверить."; } });
    startB.addEventListener("click", () => { if (countdown.state === "running") countdown.pause(); else countdown.start(); });
    resetB.addEventListener("click", () => { countdown.reset(); clock.textContent = "00:45"; });
    trow.append(clock, startB, resetB);
    const { mic, supported } = micFor(ta, true);
    if (!supported) note.textContent = "Голосовой ввод недоступен (офлайн или браузер) — используйте клавиатуру или диктовку Android.";
    const markUsed = () => { const det = detectUsedWords(ta.value, it.targets.map(t => t.lemma)); for (const [l, el] of chipEls) el.classList.toggle("ielts-chip-used", Boolean(det[l])); return det; };
    ta.addEventListener("input", markUsed); ta.addEventListener("focus", () => { try { ta.scrollIntoView({ block: "center", behavior: "smooth" }); } catch { /* ok */ } });
    const actions = h("div", "ielts-row"); body.append(trow, ta, actions, note);
    actions.append(mic);
    const result = h("div", "ielts-feedback"); result.hidden = true; body.append(result);
    const lemmas = it.targets.map(t => t.lemma), keys = it.targets.map(t => t.cardKey);
    let firstAttempt = "";
    const archive = () => archiveOutputButton(() => ({ text: ta.value.trim(), firstAttempt: firstAttempt || ta.value.trim(), source: "IELTS Speaking 45s", note: it.question_en, targetLemmas: lemmas }));
    const showResult = (nodes) => { result.hidden = false; result.replaceChildren(...nodes, h("p", "ielts-muted", "Распознавание речи автокорректирует текст — проверяем выбор слов, сочетаемость и естественность устной речи, а не произношение."), archive(), btn(out.index + 1 >= out.items.length ? "Завершить" : "Дальше", "ielts-primary", outputNext)); result.scrollIntoView?.({ block: "nearest", behavior: "smooth" }); };
    const needText = () => { if (ta.value.trim().length < 8) { note.textContent = "Сначала скажите или напишите ответ."; return false; } return true; };
    const selfCheck = btn("Самопроверка слов", "ielts-secondary", () => {
      if (!needText()) return; try { dict?.stop?.(); } catch { /* ok */ } countdown.pause(); if (!firstAttempt) firstAttempt = ta.value.trim();
      const det = markUsed(), nodes = [h("p", "ielts-verdict", "Какие слова вы применили естественно?")], boxes = [];
      for (const t of it.targets) {
        const row = h("label", "ielts-toggle"), cb = h("input"); cb.type = "checkbox"; cb.disabled = !det[t.lemma]; boxes.push([t, cb]);
        row.append(cb, document.createTextNode(` ${t.lemma} — ${det[t.lemma] ? "найдено в тексте" : "не найдено"}`)); nodes.push(row);
        if (!det[t.lemma]) nodes.push(weakChip(t.cardKey));
      }
      nodes.push(btn("Засчитать выбранные", "ielts-secondary", () => { const ls = boxes.filter(([, c]) => c.checked).map(([t]) => t).filter(t => !out.used.has(t.lemma)); if (ls.length) { ls.forEach(t => out.used.add(t.lemma)); reportOutputUsage(app, { lemmas: ls.map(t => t.lemma), cardKeys: ls.map(t => t.cardKey), mode: "speaking" }); app.notify("Слова учтены в профиле"); } }));
      showResult(nodes);
    });
    actions.append(selfCheck);
    if (canAi()) {
      const check = btn("✦ Проверить естественность", "ielts-primary", async () => {
        if (!needText()) return; try { dict?.stop?.(); } catch { /* ok */ } countdown.pause(); check.disabled = true; note.textContent = "Проверяю…";
        const submittedText = ta.value.trim(), { seq, signal } = beginCheck(); if (!firstAttempt) firstAttempt = submittedText;
        try {
          const p = buildSpeakingCheckPrompt({ question: it.question_en, part: it.part, targets: lemmas, text: submittedText }), r = await app.aiTutor.callJson({ system: p.system, user: p.user, signal, profile: "deep", temperature: OUTPUT_CHECK_TEMPERATURE, timeoutMs: OUTPUT_CHECK_TIMEOUT_MS, maxTokens: OUTPUT_CHECK_MAX_TOKENS });
          if (!alive(seq)) return;
          const c = parseSpeakingCheck(r.data, submittedText, lemmas), nodes = [];
          if (c.verdict_ru) nodes.push(h("p", "ielts-verdict", c.verdict_ru)); if (c.naturalness_ru) nodes.push(h("p", "ielts-muted", c.naturalness_ru));
          const ul = h("ul", "ielts-why"); const good = [];
          for (const u of c.target_usage) { const li = h("li"), ok = u.used && u.natural; li.append(h("strong", ok ? "ielts-ok" : "", `${ok ? "✓" : "○"} ${u.lemma}`), document.createTextNode(u.note_ru ? " — " + u.note_ru : u.used ? "" : " — не использовано")); if (!ok) li.append(weakChip(it.targets.find(t => t.lemma === u.lemma)?.cardKey || "")); else good.push(u.lemma); ul.append(li); }
          nodes.push(ul);
          if (c.quote_fix) { const q = h("p", "ielts-anchor"); q.append(document.createTextNode("«" + c.quote_fix.bad_quote + "» → "), h("strong", "", "«" + c.quote_fix.better + "»"), document.createTextNode(c.quote_fix.why_ru ? " — " + c.quote_fix.why_ru : "")); nodes.push(q); }
          if (c.stronger_phrase_en) nodes.push(h("p", "ielts-anchor", "Сильнее: " + c.stronger_phrase_en));
          /* v5.43 (AUDIT-W3): уже засчитанные слова не отправляем в профиль повторно. */
          const fresh = good.filter(l => !out.used.has(l)); fresh.forEach(l => out.used.add(l));
          if (fresh.length) reportOutputUsage(app, { lemmas: fresh, cardKeys: fresh.map(l => keys[lemmas.indexOf(l)]), mode: "speaking" });
          note.textContent = ""; showResult(nodes);
        } catch (e) { if (e?.name === "AbortError" || !alive(seq)) return; check.disabled = false; note.textContent = "Не удалось проверить: " + (e?.message || e); }
      });
      actions.append(check);
    } else {
      note.textContent ||= online() ? "Нет API-ключа ИИ — можно сохранить черновик или сделать самопроверку." : "Офлайн: сохраните черновик — проверка в ИИ позже, когда появится сеть.";
      actions.append(btn("💾 Сохранить черновик", "ielts-secondary", () => { if (!needText()) return; /* v5.43 (AUDIT-W3): квота/приватный режим не должны ронять экран. */ try { saveDraft(localStorage, { mode: "speaking", question_en: it.question_en, target_keys: keys, target_lemmas: lemmas, user_text: ta.value }); note.textContent = "Черновик сохранён."; app.notify("Черновик сохранён"); } catch { note.textContent = "Не удалось сохранить черновик: хранилище недоступно."; } }));
    }
    actions.append(btn("Пропустить", "ielts-secondary", outputNext));
    return body;
  }
  const fmt = sec => { const s = Math.max(0, Math.ceil(sec)); return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };
  function renderRegister() {
    const d = out.items[out.index], p = d.payload, lemma = p.target_lemma, body = h("div", "ielts-body");
    let attempt = 1, revealed = false, lastFix = null, firstAttempt = "";
    body.append(h("span", "ielts-badge", "Writing Task 2 · B1 → C1"), h("p", "ielts-stem", p.b1_sentence));
    if (p.task_hint_ru) body.append(h("p", "ielts-muted", p.task_hint_ru));
    const chipRow = h("div", "ielts-chips"), chip = btn(lemma, "ielts-chip"), hint = h("span", "ielts-chip-hint", meaningOf(d.card_key)); hint.hidden = true;
    chip.addEventListener("click", () => { if (hint.textContent) hint.hidden = !hint.hidden; }); const wrap = h("span", "ielts-chipwrap"); wrap.append(chip, hint); chipRow.append(wrap); body.append(chipRow);
    const cue = h("p", "ielts-hint", "Hedging: " + p.hedging_cue_en); cue.hidden = true; body.append(btn("Подсказка по hedging", "ielts-secondary", () => { cue.hidden = !cue.hidden; }), cue);
    const lab = h("label", "ielts-label", "Перепиши в точный академический C1 (EN)"), ta = h("textarea", "ielts-input ielts-textarea"); ta.rows = 4; ta.maxLength = 600; ta.spellcheck = false; ta.setAttribute("enterkeyhint", "done"); ta.setAttribute("autocapitalize", "none"); lab.append(ta); body.append(lab);
    ta.addEventListener("focus", () => { try { ta.scrollIntoView({ block: "center", behavior: "smooth" }); } catch { /* ok */ } });
    const note = h("p", "ielts-status", ""); note.setAttribute("aria-live", "polite"); const actions = h("div", "ielts-row"), result = h("div", "ielts-feedback"); result.hidden = true;
    const { mic } = micFor(ta, false); actions.append(mic);
    const reveal = () => { revealed = true; const nodes = [h("p", "ielts-verdict", "Эталон C1"), h("p", "ielts-anchor", p.model_c1)]; const ul = h("ul", "ielts-why"); for (const c of p.checklist_ru) ul.append(h("li", "", c)); nodes.push(ul, writingCheckpointsBlock()); return nodes; };
    const finishRow = () => btn(out.index + 1 >= out.items.length ? "Завершить" : "Дальше", "ielts-primary", outputNext);
    const archive = () => archiveOutputButton(() => ({ text: ta.value.trim(), firstAttempt: firstAttempt || ta.value.trim(), source: "IELTS Register Upgrade", note: p.b1_sentence, targetLemmas: [lemma], cardKey: d.card_key }));
    const show = nodes => { result.hidden = false; result.replaceChildren(...nodes, archive()); result.scrollIntoView?.({ block: "nearest", behavior: "smooth" }); };
    const needText = () => { if (ta.value.trim().length < 8) { note.textContent = "Сначала напишите свой вариант."; return false; } return true; };
    const rewrite = () => btn("↻ Переписать с учётом правки (2-я попытка)", "ielts-primary", () => { attempt = 2; result.hidden = true; note.textContent = "Доработайте вариант с учётом правки."; ta.focus(); });
    if (canAi()) {
      const check = btn("✦ Проверить", "ielts-primary", async () => {
        if (!needText()) return; check.disabled = true; note.textContent = "Проверяю…";
        const submittedText = ta.value.trim(), { seq, signal } = beginCheck(); if (!firstAttempt) firstAttempt = submittedText;
        try {
          const pr = buildRegisterCheckPrompt({ b1: p.b1_sentence, target: lemma, text: submittedText, hint: p.hedging_cue_en, attempt }), r = await app.aiTutor.callJson({ system: pr.system, user: pr.user, signal, profile: "deep", temperature: OUTPUT_CHECK_TEMPERATURE, timeoutMs: OUTPUT_CHECK_TIMEOUT_MS, maxTokens: OUTPUT_CHECK_MAX_TOKENS });
          if (!alive(seq)) return;
          const c = parseRegisterCheck(r.data, submittedText, lemma), nodes = [];
          if (c.verdict_ru) nodes.push(h("p", "ielts-verdict", c.verdict_ru));
          nodes.push(h("p", c.target_used ? "ielts-ok" : "ielts-muted", (c.target_used ? "✓ " : "○ ") + `слово ${lemma}`), h("p", c.register_ok ? "ielts-ok" : "ielts-muted", (c.register_ok ? "✓ " : "○ ") + "регистр C1"), h("p", c.hedging_ok ? "ielts-ok" : "ielts-muted", (c.hedging_ok ? "✓ " : "○ ") + "hedging"));
          if (c.good_ru) nodes.push(h("p", "ielts-muted", c.good_ru));
          if (c.target_used && c.register_ok && !out.used.has(d.key)) { out.used.add(d.key); reportOutputUsage(app, { lemmas: [lemma], cardKeys: [d.card_key], mode: "register" }); }
          if (!c.target_used) nodes.push(weakChip(d.card_key));
          lastFix = c.quote_fix;
          if (c.quote_fix) { const q = h("p", "ielts-anchor"); q.append(document.createTextNode("«" + c.quote_fix.bad_quote + "» → "), h("strong", "", "«" + c.quote_fix.better + "»"), document.createTextNode(c.quote_fix.why_ru ? " — " + c.quote_fix.why_ru : "")); nodes.push(q); }
          if (c.quote_fix && attempt === 1) nodes.push(rewrite()); else { nodes.push(...reveal(), finishRow()); }
          note.textContent = ""; check.disabled = false; show(nodes);
        } catch (e) { if (e?.name === "AbortError" || !alive(seq)) return; check.disabled = false; note.textContent = "Не удалось проверить: " + (e?.message || e); }
      });
      actions.append(check);
    } else {
      note.textContent = online() ? "Нет API-ключа ИИ — доступны самопроверка и черновик." : "Офлайн: сохраните черновик или сделайте самопроверку.";
      actions.append(btn("💾 Сохранить черновик", "ielts-secondary", () => { if (!needText()) return; try { saveDraft(localStorage, { mode: "register", question_en: p.b1_sentence, b1_sentence: p.b1_sentence, target_keys: [d.card_key], target_lemmas: [lemma], user_text: ta.value }); note.textContent = "Черновик сохранён."; app.notify("Черновик сохранён"); } catch { note.textContent = "Не удалось сохранить черновик: хранилище недоступно."; } }));
    }
    actions.append(btn("Самопроверка", "ielts-secondary", () => {
      if (!needText()) return; if (!firstAttempt) firstAttempt = ta.value.trim(); const nodes = [...reveal()], det = usesLemma(ta.value, lemma);
      const row = h("label", "ielts-toggle"), cb = h("input"); cb.type = "checkbox"; cb.disabled = !det; row.append(cb, document.createTextNode(` ${lemma} — ${det ? "применено; естественно ли?" : "не найдено в тексте"}`)); nodes.push(row);
      if (!det) nodes.push(weakChip(d.card_key));
      nodes.push(btn("Засчитать", "ielts-secondary", () => { if (cb.checked && !out.used.has(d.key)) { out.used.add(d.key); reportOutputUsage(app, { lemmas: [lemma], cardKeys: [d.card_key], mode: "register" }); app.notify("Слово учтено в профиле"); } }), finishRow()); show(nodes);
    }));
    body.append(actions, note, result);
    return body;
  }
  async function finishOutput() {
    const o = out, body = h("div", "ielts-body"); disposeOutput();
    const cached = o.items.filter(x => x.drill || x.payload).map(x => x.drill || x);
    if (cached.length && cache()) await cache().putDrills(cached.map(x => ({ ...x, last_used_at: Date.now() }))).catch(() => {});
    await status();
    document.dispatchEvent(new CustomEvent("ear:ieltscomplete", { detail: { mode: "speaking", used: o.used.size } }));
    body.append(h("h3", "", "Готово"), h("p", "", `Слов применено в ответах: ${o.used.size}`), h("p", "ielts-muted", "Итог по критериям — в разборах; общий балл не выставляется."));
    const endRow = h("div", "ielts-row"); endRow.append(btn("К словам", "ielts-secondary", close)); body.append(endRow);
    dlg.replaceChildren(header(""), body);
  }
  async function startType(type) {
    const all = await cache().listDrills(), list = pickSessionDrills(all, type);
    if (!list.length) { app.notify("Нет готовых заданий этого типа: подготовьте пакет."); return; }
    begin(list);
  }
  function startOffline() {
    const list = buildOfflineClozes(app.srs?.getIeltsPool?.() || [], 8);
    if (!list.length) { app.notify("Недостаточно карточек с примерами и однотипными словами для офлайн-режима."); return; }
    begin(list);
  }
  function begin(list) { out = null; session = new IeltsSession({ drills: list, cache: cache(), srs: app.srs }); render(); }

  function blankParts(stem) {
    const p = h("p", "ielts-stem"); const parts = String(stem).split(/_{3,}/);
    p.append(document.createTextNode(parts[0]), h("span", "ielts-blank", "____"), document.createTextNode(parts[1] || ""));
    return p;
  }
  function flash(el, cls) { el.classList.add(cls); }
  function renderCloze() {
    const s = session, d = s.drill, p = d.payload, body = h("div", "ielts-body");
    if (d.offline) body.append(h("span", "ielts-badge", "Офлайн-база"));
    body.append(blankParts(p.stem));
    const hintBox = h("p", "ielts-hint", p.paraphrase_en || "Подсказки нет."); hintBox.hidden = true;
    if (p.paraphrase_en) { const hb = btn("Подсказка (смысл)", "ielts-secondary", () => { hintBox.hidden = !hintBox.hidden; }); body.append(hb); }
    body.append(hintBox);
    const area = h("div", "ielts-answer"); body.append(area);
    const feedback = h("div", "ielts-feedback"); feedback.hidden = true; body.append(feedback);
    const toggle = h("label", "ielts-toggle"); const cb = h("input"); cb.type = "checkbox"; cb.checked = s.alwaysChoices;
    cb.addEventListener("change", () => { s.alwaysChoices = cb.checked; if (!s.answered && cb.checked) { s.showChoices(); drawInput(); } });
    toggle.append(cb, document.createTextNode(" Сразу 4 варианта")); body.append(toggle);
    function review(res) {
      area.querySelectorAll("button,input").forEach(x => { x.disabled = true; });
      feedback.hidden = false; feedback.replaceChildren();
      const v = h("p", res.correct ? "ielts-verdict ielts-ok" : "ielts-verdict ielts-bad", res.correct ? "Верно!" : (res.close ? `Почти — правильно: ${p.answer}` : `Не то — правильно: ${p.answer}`));
      feedback.append(v, h("p", "ielts-anchor", "Якорь сочетаемости: " + p.collocation_anchor));
      if (p.explanation_ru) feedback.append(h("p", "ielts-muted", p.explanation_ru));
      const ul = h("ul", "ielts-why");
      for (const x of p.distractors) { const li = h("li"); li.append(h("strong", "", x.word), document.createTextNode(" — " + x.why_wrong_ru)); ul.append(li); }
      feedback.append(ul);
      const row = h("div", "ielts-row");
      row.append(btn("⚑ Спорно (подходит другой вариант)", "ielts-secondary", async () => { await s.dispute(); render(); }));
      if (res.selfRecalled && res.correct && !d.offline) { const b = btn("Засчитать как повтор SRS", "ielts-secondary", async () => { b.disabled = true; try { await s.creditSrs(); app.notify("Повтор записан в SRS"); } catch (e) { app.notify(e.message); } }); row.append(b); }
      if (!res.correct && !d.offline) { const b = btn("Вернуть слово в ближайший повтор", "ielts-secondary", async () => { b.disabled = true; try { await s.requeueSrs(); app.notify("Слово вернётся в ближайший повтор"); } catch (e) { app.notify(e.message); } }); row.append(b); }
      row.append(btn(s.index + 1 >= s.total ? "Завершить" : "Дальше", "ielts-primary", () => { s.next(); render(); }));
      feedback.append(row);
      feedback.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    }
    function drawInput() {
      area.replaceChildren();
      if (s.choicesShown) {
        const grid = h("div", "ielts-choices");
        s.options.forEach((o, i) => { const b = btn(o.text, "ielts-choice", () => { const r = s.answerChoice(i); grid.querySelectorAll("button").forEach((x, k) => { x.disabled = true; if (s.options[k].correct) flash(x, "ielts-choice-ok"); else if (k === i) flash(x, "ielts-choice-bad"); }); review(r); }); grid.append(b); });
        area.append(grid); return;
      }
      const lab = h("label", "ielts-label", "Попробуй вспомнить сам (EN)"), input = h("input", "ielts-input"); input.type = "text"; input.autocomplete = "off"; input.spellcheck = false; input.maxLength = 80;
      input.setAttribute("enterkeyhint", "done"); input.setAttribute("autocapitalize", "none"); lab.append(input);
      const check = () => { const r = s.answerTyped(input.value); if (r) { input.blur(); review(r); } };
      input.addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); check(); } });
      input.addEventListener("focus", () => { try { input.scrollIntoView({ block: "center", behavior: "smooth" }); } catch { /* ok */ } });
      const row = h("div", "ielts-row"); row.append(btn("Проверить", "ielts-primary", check), btn("Показать 4 варианта", "ielts-secondary", () => { s.showChoices(); drawInput(); }));
      area.append(lab, row);
    }
    drawInput();
    return body;
  }
  function passageNode(d, mark) {
    const p = h("p", "ielts-passage"), text = d.payload.passage, proof = d.payload.proof_sentence;
    const at = mark ? text.toLocaleLowerCase().indexOf(proof.toLocaleLowerCase()) : -1;
    if (at < 0) { p.append(document.createTextNode(text)); return p; }
    const m = h("mark", "ielts-proof", text.slice(at, at + proof.length));
    p.append(document.createTextNode(text.slice(0, at)), m, document.createTextNode(text.slice(at + proof.length)));
    return p;
  }
  function renderParaphrase() {
    const s = session, d = s.drill, body = h("div", "ielts-body");
    let pn = passageNode(d, false); body.append(pn, h("p", "ielts-question", "Какая перефразировка точно соответствует тексту?"));
    const list = h("div", "ielts-options"), feedback = h("div", "ielts-feedback"); feedback.hidden = true;
    s.options.forEach((o, i) => {
      const b = btn("", "ielts-option", () => {
        const r = s.answerChoice(i); if (!r) return;
        const np = passageNode(d, true); pn.replaceWith(np); pn = np;
        list.querySelectorAll("button").forEach((x, k) => {
          x.disabled = true; const oo = s.options[k];
          if (oo.correct) flash(x, "ielts-choice-ok"); else if (k === i) flash(x, "ielts-choice-bad");
          const note = h("span", "ielts-opt-note", oo.correct ? oo.why_ru : `${TRAP_LABELS[oo.trap_type] || "Ловушка"}: ${oo.why_ru}`); x.append(note);
        });
        feedback.hidden = false; feedback.replaceChildren();
        feedback.append(h("p", r.correct ? "ielts-verdict ielts-ok" : "ielts-verdict ielts-bad", r.correct ? "Верно!" : "Не то"));
        if (!np.querySelector("mark")) feedback.append(h("p", "ielts-anchor", "Доказательство: " + d.payload.proof_sentence));
        const row = h("div", "ielts-row");
        row.append(btn("⚑ Спорно", "ielts-secondary", async () => { await s.dispute(); render(); }), btn(s.index + 1 >= s.total ? "Завершить" : "Дальше", "ielts-primary", () => { s.next(); render(); }));
        feedback.append(row); feedback.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
      });
      b.append(h("strong", "ielts-letter", o.id || "ABC"[i]), h("span", "ielts-opt-text", o.text));
      list.append(b);
    });
    body.append(list, feedback);
    return body;
  }
  async function finish() {
    const s = session, sum = s.summary(); await s.markUsed().catch(() => {}); await status();
    document.dispatchEvent(new CustomEvent("ear:ieltscomplete", { detail: { mode: "drill", total: sum.total } }));
    const body = h("div", "ielts-body");
    body.append(h("h3", "", "Готово"), h("p", "", `Верно: ${sum.firstTry} из ${sum.total}`), h("p", "ielts-muted", `Самостоятельно (без 4 вариантов): ${sum.selfRecalled}${sum.disputed ? ` · Спорных исключено: ${sum.disputed}` : ""}`));
    if (sum.wrong.length) {
      const ul = h("ul", "ielts-why"); const keys = new Set();
      for (const r of sum.wrong) { if (keys.has(r.cardKey)) continue; keys.add(r.cardKey); const c = (app.srs?.cards || []).find(x => x.key === r.cardKey); ul.append(h("li", "", c?.lemma || r.cardKey)); }
      body.append(h("p", "ielts-muted", "Слова для повторения:"), ul);
    }
    const row = h("div", "ielts-row"), retry = sum.wrong.map(r => r.key);
    if (retry.length) row.append(btn("Повторить", "ielts-primary", () => { const again = s.items.filter(d => retry.includes(d.key)); if (again.length) begin(again); }));
    row.append(btn("К словам", "ielts-secondary", close)); body.append(row);
    dlg.replaceChildren(header(""), body);
  }
  /* ---------- v5.1: офлайн-пакеты IELTS (банк Part 2, связки/формулы, Register Upgrade B1→C1, Listening Traps) ---------- */
  const packMemo = {};
  const packData = async (key, file, normalize) => {
    if (packMemo[key] !== undefined) return packMemo[key];
    let raw = null; try { raw = await loadPackJson(file); } catch { raw = null; }
    packMemo[key] = raw ? (normalize ? normalize(raw) : raw) : null;
    return packMemo[key];
  };
  const getBank = () => packData("bank", PACK_FILES.part2, normalizePart2Bank);
  const getLexicon = () => packData("lex", PACK_FILES.lexicon);
  const getFormulas = () => packData("coll", PACK_FILES.collocations);
  const getListening = () => packData("listen", PACK_FILES.listeningManifest);
  const packUnavailable = (what) => {
    const body = h("div", "ielts-body");
    body.append(h("p", "ielts-note", `${what} пока недоступен. Откройте раздел один раз с сетью или скачайте пакеты в Настройках → офлайн.`), btn("К режимам", "ielts-secondary", () => { out = null; render(); }));
    return body;
  };
  const showPack = (node) => { dlg.replaceChildren(header(""), node); dlg.querySelector(".ielts-body")?.scrollTo?.(0, 0); };
  async function toSrs(word, context = "") {
    if (!app.dictionary?.saveCard) { app.notify("Колода ещё загружается."); return false; }
    try { await app.dictionary.saveCard({ lemma: word, translation: "", tags: ["IELTS C1"], context }); app.notify("«" + word + "» добавлено в SRS"); return true; }
    catch (e) { app.notify("Не удалось добавить: " + (e?.message || e)); return false; }
  }
  const srsBtn = (word, context) => { const b = btn("+ В SRS", "ielts-secondary", async () => { b.disabled = true; const ok = await toSrs(word, context); b.disabled = ok; if (ok) b.textContent = "В SRS"; }); return b; };
  const chipRow = (items, current, onPick, label) => {
    const row = h("div", "ielts-row ielts-chips"); row.setAttribute("role", "group"); row.setAttribute("aria-label", label);
    for (const [id, title] of items) { const c = btn(title, "ielts-chip", () => onPick(id)); c.setAttribute("aria-pressed", String(current === id)); row.append(c); }
    return row;
  };

  /* Банк Speaking Part 2 */
  const bankToCard = c => ({ id: c.id, topic: c.prompt, points: c.bullets, vocab: c.c1_vocab, openers: c.openers, category: c.category, fromBank: true });
  function appendCheatSheet(body, card) {
    if (!card.vocab?.length && !card.openers?.length) return;
    const det = h("details", "ielts-cheat"); det.append(h("summary", "", "Шпаргалка C1"));
    if (card.vocab?.length) { const ul = h("ul", "ielts-why"); for (const v of card.vocab) ul.append(h("li", "", v.ru ? `${v.en} — ${v.ru}` : v.en)); det.append(h("p", "ielts-muted", "Коллокации:"), ul); }
    if (card.openers?.length) { const ul = h("ul", "ielts-why"); for (const o of card.openers) ul.append(h("li", "", o)); det.append(h("p", "ielts-muted", "Начала ответа:"), ul); }
    body.append(det);
  }
  async function startBank(category = "all", cardId = "") {
    const bank = await getBank();
    if (!bank?.cards?.length) { out = { kind: "pack", items: [1], index: 0, view: () => packUnavailable("Банк тем Part 2") }; render(); return; }
    out = { kind: "pack", items: [1], index: 0, view: () => {
      const cats = part2Categories(bank.cards);
      const cur = bank.cards.find(c => c.id === (out.cardId || cardId)) || randomPart2Topic(bank.cards, out.category || category);
      out.cardId = cur?.id || "";
      const body = h("div", "ielts-body");
      body.append(h("span", "ielts-badge", "Speaking Part 2 · банк тем"), h("p", "ielts-muted", `Тем: ${bank.cards.length}`));
      body.append(chipRow([["all", "Все"], ...cats.map(c => [c.id, c.label])], out.category || category, id => { out.category = id; out.cardId = ""; showPack(out.view()); }, "Категория"));
      const rnd = btn("Случайная тема", "ielts-primary", () => { const n = randomPart2Topic(bank.cards, out.category || category, Math.random, out.cardId); out.cardId = n?.id || ""; showPack(out.view()); });
      body.append(rnd);
      if (cur) {
        body.append(h("p", "ielts-stem", cur.prompt), h("p", "ielts-muted", "You should say:"));
        const ul = h("ul", "ielts-why"); for (const b of cur.bullets) ul.append(h("li", "", b)); body.append(ul);
        appendCheatSheet(body, bankToCard(cur));
        body.append(btn("Начать с таймером (1 мин + 2 мин)", "ielts-primary", () => { out = { kind: "part2", items: [bankToCard(cur)], index: 0, used: new Set(), keys: new Map(), category: out.category || category }; render(); }));
        const list = pickPart2Topics(bank.cards, out.category || category);
        const sel = h("select", "ielts-select"); sel.setAttribute("aria-label", "Выбрать тему");
        for (const c of list) { const o = h("option", "", c.prompt.slice(0, 80)); o.value = c.id; if (c.id === cur.id) o.selected = true; sel.append(o); }
        sel.addEventListener("change", () => { out.cardId = sel.value; showPack(out.view()); });
        body.append(sel);
      }
      body.append(btn("К режимам", "ielts-secondary", () => { out = null; render(); }));
      return body;
    } };
    render();
  }

  /* Связки и формулы */
  async function startRef() {
    const [bank, coll] = await Promise.all([getBank(), getFormulas()]);
    const markers = bank?.markers || [], hasFormulas = formulasFor(coll, "all").length > 0;
    if (!markers.length && !hasFormulas) { out = { kind: "pack", items: [1], index: 0, view: () => packUnavailable("Справочник связок и формул") }; render(); return; }
    const st = { tab: markers.length ? "markers" : "formulas", fn: "all", sec: "all", q: "" };
    out = { kind: "pack", items: [1], index: 0, view: () => {
      const body = h("div", "ielts-body");
      body.append(h("span", "ielts-badge", "Связки и формулы"));
      body.append(chipRow([...(markers.length ? [["markers", "Связки"]] : []), ...(hasFormulas ? [["formulas", "Формулы"]] : [])], st.tab, id => { st.tab = id; showPack(out.view()); }, "Раздел"));
      const search = h("input", "ielts-input"); search.type = "search"; search.placeholder = "Поиск"; search.setAttribute("aria-label", "Поиск"); search.value = st.q;
      const list = h("div", "ielts-ref-list");
      const fill = () => {
        list.replaceChildren();
        if (st.tab === "markers") for (const m of filterMarkers(markers, st.fn, st.q)) { const r = h("p", "ielts-anchor"); r.append(h("strong", "", m.marker), document.createTextNode((m.ru ? " — " + m.ru : "") + (m.example ? " · " + m.example : ""))); list.append(r); }
        else for (const f of formulasFor(coll, st.sec, st.q)) { const r = h("p", "ielts-anchor"); r.append(h("strong", "", f.formula), document.createTextNode(f.note ? " — " + f.note : "")); list.append(r); }
        if (!list.childNodes.length) list.append(h("p", "ielts-muted", "Ничего не найдено."));
      };
      search.addEventListener("input", () => { st.q = search.value; fill(); });
      body.append(st.tab === "markers"
        ? chipRow([["all", "Все"], ...markerFunctions(markers).map(f => [f, f])], st.fn, id => { st.fn = id; showPack(out.view()); }, "Функция")
        : chipRow([["all", "Все"], ...FORMULA_SECTIONS], st.sec, id => { st.sec = id; showPack(out.view()); }, "Секция"), search, list);
      fill();
      body.append(btn("К режимам", "ielts-secondary", () => { out = null; render(); }));
      return body;
    } };
    render();
  }

  /* Register Upgrade B1 → C1 */
  async function startUpgrade() {
    const lex = await getLexicon(), pool = registerUpgradePool(lex);
    if (!pool.length) { out = { kind: "pack", items: [1], index: 0, view: () => packUnavailable("Тренажёр Register Upgrade") }; render(); return; }
    const st = { round: null, answered: false, score: 0, total: 0 };
    out = { kind: "pack", items: [1], index: 0, view: () => {
      if (!st.round) st.round = buildUpgradeRound(pool, Math.random, { excludeBase: out.last || "" });
      const r = st.round; out.last = r.base;
      const body = h("div", "ielts-body");
      body.append(h("span", "ielts-badge", "Register Upgrade · B1 → C1"), h("p", "ielts-muted", `Счёт: ${st.score} / ${st.total}`));
      body.append(h("p", "ielts-stem", r.base), h("p", "ielts-muted", `${upgradePosLabel(r.pos)} · выберите более академичный вариант`));
      const fb = h("div", "ielts-feedback"); fb.setAttribute("aria-live", "polite"); fb.hidden = true;
      const opts = h("div", "ielts-options");
      const answer = async (word, btnEl) => {
        if (st.answered) return; st.answered = true; st.total++;
        const res = checkUpgradeAnswer(r, word); if (res.ok) st.score++;
        for (const b of opts.children) { b.disabled = true; if (r.accepted.some(w => w.toLowerCase() === b.textContent.toLowerCase())) b.classList.add("is-correct"); }
        if (btnEl && !res.ok) btnEl.classList.add("is-wrong");
        fb.hidden = false;
        fb.replaceChildren(h("p", "ielts-verdict", res.ok ? "Верно." : "Нужно: " + r.accepted.join(", ")));
        const target = res.ok ? word : r.correct;
        const [coll, tat] = await Promise.all([getFormulas(), packData("tat", PACK_FILES.tatoeba)]);
        const cols = collocationsFor(target, coll, 5), ex = tatoebaFor(target, tat || {}, 2);
        if (cols.length) fb.append(h("p", "ielts-anchor", "Коллокации: " + cols.join(" · ")));
        if (ex.length) fb.append(h("p", "ielts-anchor", ex[0].en + " — " + ex[0].ru));
        const row = h("div", "ielts-row"); row.append(srsBtn(target, ex[0]?.en || cols[0] || r.base), btn("Дальше", "ielts-primary", () => { st.round = null; st.answered = false; showPack(out.view()); }));
        fb.append(row);
      };
      for (const o of r.options) { const b = btn(o, "ielts-option", () => answer(o, b)); opts.append(b); }
      body.append(opts, btn("Не знаю", "ielts-secondary", () => answer("", null)), fb, btn("К режимам", "ielts-secondary", () => { out = null; render(); }));
      return body;
    } };
    render();
  }

  /* v5.7: Runglish Detox — 2 минуты контрастных пар, офлайн. */
  async function startRunglish(skipIntro = false) {
    /* v5.47: «Мои частые грабли» — спокойный обзор своих повторов перед колодой. */
    const tops = topRunglishPatterns(readRunglishLog(), 3);
    const priorityCats = tops.map(item => item.cat);
    if (tops.length && !skipIntro) {
      const intro = h("div", "ielts-body");
      intro.setAttribute("data-testid", "ielts-runglish-intro");
      intro.append(h("span", "ielts-badge", "Runglish Detox"), h("p", "ielts-verdict", "Мои частые грабли"), h("p", "ielts-muted", "Собрано из ваших правок: только то, на что стоит смотреть. Без оценок."));
      const list = h("ul", "ielts-why");
      for (const item of tops) {
        const li = h("li");
        li.append(document.createTextNode(item.wrong || item.cat));
        if (item.right) li.append(document.createTextNode(" → " + item.right));
        if (item.noteRu) li.append(document.createTextNode(" — " + item.noteRu));
        list.append(li);
      }
      intro.append(list, h("div", "ielts-row", btn("Начать 2 минуты", "ielts-primary", () => { void startRunglish(true); }), btn("К режимам", "ielts-secondary", () => { out = null; render(); })));
      dlg.replaceChildren(header(""), intro);
      return;
    }
    let pool = []; try { pool = registerUpgradePool(await getLexicon()); } catch { /* пакет ielts_pro не загружен — остаются кальки */ }
    const deck = buildRunglishDetox(pool, Math.random, { priorityCats });
    const st = { index: 0, score: 0, answered: false, deadline: Date.now() + RUNGLISH_SECONDS * 1000, timer: 0 };
    const finishView = () => {
      const body = h("div", "ielts-body");
      body.append(h("span", "ielts-badge", "Runglish Detox"), h("p", "ielts-verdict", `Готово: ${st.score} из ${Math.min(st.index, deck.length)}`), h("p", "ielts-muted", "Разбирайте кальки не спеша: достаточно замечать их в своих текстах."));
      body.append(btn("Ещё раз", "ielts-primary", () => { void startRunglish(); }), btn("К режимам", "ielts-secondary", () => { out = null; render(); }));
      return body;
    };
    out = { kind: "pack", items: [1], index: 0, view: () => {
      clearInterval(st.timer);
      if (st.index >= deck.length || Date.now() >= st.deadline) return finishView();
      const item = deck[st.index];
      const body = h("div", "ielts-body"), left = h("p", "ielts-muted", "");
      const tick = () => { const sec = Math.max(0, Math.ceil((st.deadline - Date.now()) / 1000)); left.textContent = `Осталось ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")} · ${st.index + 1} / ${deck.length}`; };
      tick(); st.timer = setInterval(() => { if (!dlg.open) { clearInterval(st.timer); return; } tick(); }, 1000);
      body.append(h("span", "ielts-badge", "Runglish Detox · 2 мин"), left);
      body.append(h("p", "ielts-stem", item.kind === "register" ? item.base : "Какой вариант звучит естественно?"), h("p", "ielts-muted", item.kind === "register" ? `${upgradePosLabel(item.pos)} · выберите более академичный вариант` : "Один из вариантов — русская калька."));
      const fb = h("div", "ielts-feedback"); fb.setAttribute("aria-live", "polite"); fb.hidden = true;
      const opts = h("div", "ielts-options");
      const answer = (value, btnEl) => {
        if (st.answered) return; st.answered = true;
        const res = checkRunglishAnswer(item, value); if (res.ok) st.score++;
        for (const b of opts.children) { b.disabled = true; if (checkRunglishAnswer(item, b.textContent).ok) b.classList.add("is-correct"); }
        if (btnEl && !res.ok) btnEl.classList.add("is-wrong");
        fb.hidden = false;
        fb.replaceChildren(h("p", "ielts-verdict", res.ok ? "Верно." : "Лучше так: " + (item.kind === "register" ? item.accepted.join(", ") : item.correct)));
        if (item.kind === "trap") fb.append(h("p", "ielts-anchor", item.why_ru));
        fb.append(btn("Дальше", "ielts-primary", () => { st.index++; st.answered = false; showPack(out.view()); }));
      };
      for (const o of item.options) { const b = btn(o, "ielts-option", () => answer(o, b)); opts.append(b); }
      body.append(opts, btn("Не знаю", "ielts-secondary", () => answer("", null)), fb, btn("К режимам", "ielts-secondary", () => { clearInterval(st.timer); out = null; render(); }));
      return body;
    } };
    render();
  }

  /* Listening Traps */
  let trapAudio = null;
  const stopTrapAudio = () => { try { trapAudio?.pause(); } catch { /* ok */ } trapAudio = null; };
  async function playClip(file, rate, note) {
    const path = listeningAudioPath(file); const url = path ? await loadPackAudioUrl(path) : "";
    if (!url) { if (note) note.textContent = "Аудиофайл недоступен офлайн."; return false; }
    /* v5.43 (AUDIT-W3): клип Listening Traps забирает звук у книги и озвучки. */
    try { app.playback?.claimFocus?.("ielts_listening"); } catch { /* контроллер не поднят */ }
    stopTrapAudio(); trapAudio = new Audio(url); trapAudio.playbackRate = rate; try { trapAudio.preservesPitch = true; } catch { /* ok */ }
    try { await trapAudio.play(); if (note) note.textContent = ""; return true; } catch { if (note) note.textContent = "Не удалось воспроизвести."; return false; }
  }
  function clipControls(getFile, st, note) {
    const row = h("div", "ielts-row");
    const play = btn("Слушать", "ielts-primary", () => playClip(getFile(), st.rate, note));
    const rep = btn("Повтор", "ielts-secondary", () => playClip(getFile(), st.rate, note));
    const sp = btn(st.rate === 1 ? "Скорость 1.0×" : "Скорость 0.85×", "ielts-chip", () => { st.rate = st.rate === 1 ? 0.85 : 1; sp.textContent = st.rate === 1 ? "Скорость 1.0×" : "Скорость 0.85×"; if (trapAudio) trapAudio.playbackRate = st.rate; });
    row.append(play, rep, sp); return row;
  }
  async function startTraps(mode = "spelling") {
    const man = await getListening();
    const lists = { spelling: listeningClips(man, "spelling"), homophones: listeningClips(man, "homophones"), self: listeningClips(man, "self_correction") };
    if (!lists.spelling.length && !lists.homophones.length && !lists.self.length) { out = { kind: "pack", items: [1], index: 0, view: () => packUnavailable("Пакет Listening Traps") }; render(); return; }
    const st = { mode, rate: 1, i: 0, order: {} };
    for (const k of Object.keys(lists)) st.order[k] = shuffle(lists[k]);
    out = { kind: "pack", items: [1], index: 0, view: () => {
      const body = h("div", "ielts-body"); body.append(h("span", "ielts-badge", "Listening Traps"));
      const modes = [["spelling", `Орфография (${lists.spelling.length})`], ["homophones", `Омофоны и UK (${lists.homophones.length})`], ["self", `Self-Correction (${lists.self.length})`]].filter(([id]) => lists[id].length);
      body.append(chipRow(modes, st.mode, id => { st.mode = id; st.i = 0; stopTrapAudio(); showPack(out.view()); }, "Режим"));
      const list = st.order[st.mode], item = list[st.i % list.length];
      const note = h("p", "ielts-status", ""); note.setAttribute("aria-live", "polite");
      const next = btn("Дальше", "ielts-secondary", () => { st.i++; stopTrapAudio(); showPack(out.view()); });
      const fb = h("div", "ielts-feedback"); fb.setAttribute("aria-live", "polite"); fb.hidden = true;
      if (st.mode === "spelling") {
        body.append(h("p", "ielts-muted", "Прослушайте слово и впишите его."), clipControls(() => item.file, st, note));
        const inp = h("input", "ielts-input"); inp.type = "text"; inp.autocomplete = "off"; inp.spellcheck = false; inp.setAttribute("autocapitalize", "none"); inp.setAttribute("aria-label", "Слово");
        const check = btn("Проверить", "ielts-primary", () => {
          const r = checkSpellingAnswer(inp.value, item.word); fb.hidden = false;
          if (r.status === "empty") { fb.replaceChildren(h("p", "ielts-muted", "Введите слово.")); return; }
          const word = h("p", "ielts-stem ielts-mask");
          for (const m of r.mask) word.append(h("span", m.ok ? "ielts-letter-ok" : "ielts-letter-bad", m.ch));
          const row = h("div", "ielts-row"); row.append(srsBtn(item.word, ""), next);
          fb.replaceChildren(h("p", "ielts-verdict", r.ok ? "Верно." : r.status === "typo" ? "Почти: опечатка." : "Неверно."), word, row);
        });
        inp.addEventListener("keydown", e => { if (e.key === "Enter") check.click(); });
        body.append(inp, check, note, fb);
      } else if (st.mode === "homophones") {
        body.append(h("p", "ielts-muted", item.type === "british" ? "Британская ловушка: слушайте произношение." : "Пара омофонов или близких звуков."));
        for (const w of item.words || []) { const row = h("div", "ielts-row"); row.append(btn("▶ " + w.word, "ielts-secondary", () => playClip(w.file, st.rate, note)), srsBtn(w.word, "")); body.append(row); }
        const sp = btn(st.rate === 1 ? "Скорость 1.0×" : "Скорость 0.85×", "ielts-chip", () => { st.rate = st.rate === 1 ? 0.85 : 1; sp.textContent = st.rate === 1 ? "Скорость 1.0×" : "Скорость 0.85×"; });
        body.append(sp, note);
        if (item.note) body.append(h("p", "ielts-anchor", item.note));
        body.append(next);
      } else {
        body.append(h("p", "ielts-muted", "Слушайте внимательно: говорящий может поправить себя."), clipControls(() => item.file, st, note), h("p", "ielts-stem", item.question || ""));
        const inp = h("input", "ielts-input"); inp.type = "text"; inp.autocomplete = "off"; inp.spellcheck = false; inp.setAttribute("aria-label", "Ответ");
        const check = btn("Проверить", "ielts-primary", () => {
          const r = checkSelfCorrectionAnswer(inp.value, item); fb.hidden = false;
          const row = h("div", "ielts-row"); row.append(next);
          fb.replaceChildren(h("p", "ielts-verdict", r.ok ? "Верно." : r.status === "trap" ? "Это ловушка: слово уже исправлено." : r.status === "empty" ? "Введите ответ." : r.level === "partial" ? "Похоже, но форма не точная — сравните с ответом." : "Неверно."),
            h("p", "ielts-anchor", "Ответ: " + item.answer), h("p", "ielts-anchor", "Ловушка: " + item.distractor), h("p", "ielts-muted", item.text || ""), row);
        });
        inp.addEventListener("keydown", e => { if (e.key === "Enter") check.click(); });
        body.append(inp, check, note, fb);
      }
      body.append(btn("К режимам", "ielts-secondary", () => { stopTrapAudio(); out = null; render(); }));
      return body;
    } };
    render();
  }

  function render() {
    cancelChecks();
    disposeOutput();
    if (out) {
      if (out.index >= out.items.length) { void finishOutput(); return; }
      if (out.kind === "pack") { showPack(out.view()); return; }
      dlg.replaceChildren(header(`${out.index + 1} / ${out.items.length}`), out.kind === "speaking" ? renderSpeaking() : out.kind === "part2" ? renderPart2() : renderRegister()); return;
    }
    if (!session) return hub();
    if (session.finished) { void finish(); return; }
    const s = session, body = s.drill.type === "collocation_cloze" ? renderCloze() : renderParaphrase();
    dlg.replaceChildren(header(`${s.index + 1} / ${s.total}`), body);
    dlg.querySelector(".ielts-body")?.scrollTo?.(0, 0);
  }
  const api = {
    async open() { session = null; out = null; await status(); render(); if (!dlg.open) dlg.showModal(); },
    getStatus: status, statusSnapshot: () => ({ ...snapshot }),
    selectTargets: (pool, type, limit, opts) => selectTargets(pool, type, limit, opts),
    async prepareBatch({ type = "collocation_cloze", count = 8, signal, onStatus } = {}) {
      return prepareBatchWith({ pool: app.srs?.getIeltsPool?.() || [], cache: cache(), callJson: o => app.aiTutor.callJson(o), type, count, signal, onStatus });
    },
    startOfflineBase: startOffline,
    /* v5.43 (AUDIT-W3): отдельный вход в «Офлайн Speaking 45 сек» из Зоны. */
    async startOfflineSpeaking() { session = null; await status(); if (!dlg.open) dlg.showModal(); await startSpeaking(); },
    startSession: list => { begin(list); if (!dlg.open) dlg.showModal(); }
  };
  app.ielts = api;
  document.addEventListener("ear:aitutorready", () => { void status(); });
  void status();
  document.dispatchEvent(new CustomEvent("ear:ieltsready", { detail: api }));
  return api;
}

function boot(app) { try { installIelts(app); } catch (error) { app?.notify?.("IELTS Lab: " + error.message); } }
if (globalThis.window?.earApp) boot(window.earApp);
else if (globalThis.document) document.addEventListener("ear:ready", e => boot(e.detail || window.earApp), { once: true });
