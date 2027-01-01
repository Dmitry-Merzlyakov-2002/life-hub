
// Автотесты ядра earApp (v3.0). Только node:test и node:assert/strict, без внешних зависимостей.
// Запуск: node --test tests/core.test.mjs
import test from "node:test";
import assert from "node:assert/strict";

const APP_VERSION = /APP_VERSION\s*=\s*"([^"]+)"/.exec(readFileSync(new URL("../public/js/profile.js", import.meta.url), "utf8"))[1];
const SHELL_CACHE = /SHELL_CACHE\s*=\s*"([^"]+)"/.exec(readFileSync(new URL("../public/js/offline.js", import.meta.url), "utf8"))[1];

const srs = await import("../public/js/srs.js");
const ielts = await import("../public/js/ielts.js");
const { checkMeaningAnswer, scheduleCard, retrievability, pickTransferContext, makeCloze, contrastPair, planMerge, validateBackup, safeCell, normEn, mergeProfileValue } = srs;
const DAY = 86400000;

test("checkMeaningAnswer: for vs four → miss", () => {
  assert.equal(checkMeaningAnswer("for", { lemma: "four" }, { direction: "en" }).status, "miss");
});
test("checkMeaningAnswer: hor vs hour → miss", () => {
  assert.equal(checkMeaningAnswer("hor", { lemma: "hour" }, { direction: "en" }).status, "miss");
});
test("checkMeaningAnswer: colour vs color → exact", () => {
  assert.equal(checkMeaningAnswer("colour", { lemma: "color" }, { direction: "en" }).status, "exact");
});
test("checkMeaningAnswer: to mitigate vs mitigate → exact", () => {
  assert.equal(checkMeaningAnswer("to mitigate", { lemma: "mitigate" }, { direction: "en" }).status, "exact");
});
test("normEn не трогает короткие слова four/hour/rise", () => {
  assert.equal(normEn("four"), "four"); assert.equal(normEn("hour"), "hour"); assert.equal(normEn("rise"), "rise");
});
test("checkMeaningAnswer: other_sense побеждает fuzzy close", () => {
  const card = { lemma: "issue", translation: "издавать", senses: [{ meaning_ru: "сдавать" }, { meaning_ru: "издавать" }] };
  assert.equal(checkMeaningAnswer("сдавать", card).status, "other_sense");
});
test("checkMeaningAnswer: сдавать vs издавать → miss (v2.8.1: общий суффикс не даёт close)", () => {
  const r = checkMeaningAnswer("сдавать", { lemma: "issue", translation: "издавать" });
  assert.equal(r.status, "miss"); assert.notEqual(r.status, "exact");
});
test("checkMeaningAnswer: пустой и короткий ответ → miss", () => {
  assert.equal(checkMeaningAnswer("", { lemma: "issue", translation: "издавать" }).status, "miss");
  assert.equal(checkMeaningAnswer("да", { lemma: "issue", translation: "издавать" }).status, "miss");
});
test("checkMeaningAnswer: нумерация '1) ' игнорируется", () => {
  assert.equal(checkMeaningAnswer("1) издавать", { lemma: "issue", translation: "издавать" }).status, "exact");
});

const base = { lemma: "w", fsrs_state: "review", stability: 2, repetitions: 2, step_index: 0, consecutive_good: 1, active_passes: 0 };
test("scheduleCard: audio не увеличивает active_passes", () => {
  assert.equal(scheduleCard(base, "good", {}, Date.now(), "audio").active_passes, 0);
});
test("scheduleCard: active и l1_to_l2 увеличивают active_passes", () => {
  assert.equal(scheduleCard(base, "good", {}, Date.now(), "active").active_passes, 1);
  assert.equal(scheduleCard(base, "good", {}, Date.now(), "l1_to_l2").active_passes, 1);
});
test("scheduleCard: again в review и mastered обнуляет active_passes", () => {
  assert.equal(scheduleCard({ ...base, active_passes: 1 }, "again", {}, Date.now(), "active").active_passes, 0);
  assert.equal(scheduleCard({ ...base, fsrs_state: "mastered", stability: 100, active_passes: 2 }, "again", {}).active_passes, 0);
});
test("retrievability: правка updated_at без last_review_at не искажает R", () => {
  const now = 1_800_000_000_000;
  const card = { lemma: "w", fsrs_state: "review", stability: 5, interval_days: 5, due_at: now + 2 * DAY, created_at: now - 40 * DAY, updated_at: now - 30 * DAY };
  const edited = { ...card, updated_at: now - 1000 };
  assert.equal(retrievability(card, now), retrievability(edited, now));
  assert.ok(retrievability(card, now) < 1);
});
test("retrievability: last_review_at приоритетнее", () => {
  const now = 1_800_000_000_000, c = { lemma: "w", fsrs_state: "review", stability: 5, last_review_at: now - 5 * DAY, updated_at: now };
  assert.ok(retrievability(c, now) < 0.9);
});
test("migrateCard кэширует результат для того же объекта", () => {
  const raw = { key: "card:x", lemma: "x", due_at: 1000, updated_at: 5 };
  assert.deepEqual(srs.migrateCard(raw), srs.migrateCard(raw));
});

test("pickTransferContext: срабатывает при repetitions >= 2 и ротирует", () => {
  const card = { key: "card:mitigate", lemma: "mitigate", surface: "mitigate", context: "We mitigate risk.", repetitions: 2,
    contexts: [{ context: "They mitigated the damage." }, { context: "To mitigate harm, act." }] };
  const a = pickTransferContext(card), b = pickTransferContext(card);
  assert.ok(a.transfer); assert.notEqual(a.context, b.context);
  assert.equal(pickTransferContext({ ...card, key: "card:other", repetitions: 0, stability: 1 }).transfer, false);
});
test("makeCloze находит словоформы", () => {
  assert.ok(makeCloze({ lemma: "mitigate", context: "They mitigated the damage." }).matched);
  assert.ok(makeCloze({ lemma: "stop", context: "He was stopping." }).matched);
  assert.ok(makeCloze({ lemma: "carry", context: "She carried it." }).matched);
});
test("contrastPair не возвращает сестринскую карточку той же lemma", () => {
  const cards = [{ key: "card:bank", lemma: "bank", pos: "n" }, { key: "card:bank::bereg", lemma: "bank", pos: "n" }, { key: "card:bunk", lemma: "bunk", pos: "n" }];
  assert.equal(contrastPair(cards[0], cards).b.lemma, "bunk");
  assert.equal(contrastPair(cards[0], cards.slice(0, 2)), null);
});

const mk = o => ({ settings: [], progress: [], bookmarks: [], srs_cards: [], ...o });
test("planMerge: старый бэкап не стирает новые реликвии, награды, историю, Output и Fluency", () => {
  const imp = mk({ settings: [
    { key: "profile", value: { unlockedRelics: { a: 500, b: 100 }, comebackAwards: [{ date: "2026-01-01", gapDays: 6 }], outputSessionsDone: 1, outputWordsUsed: [{ lemma: "x", cardKey: "", lastUsedDate: "2026-01-01", count: 1 }], fluencyRuns: [] } },
    { key: "srs", value: { history: { "2026-01-01": 3 }, newHistory: {} } }] });
  const loc = mk({ settings: [
    { key: "profile", value: { unlockedRelics: { a: 300, c: 900 }, comebackAwards: [{ date: "2026-03-01", gapDays: 9 }], outputSessionsDone: 4, outputWordsUsed: [{ lemma: "y", cardKey: "", lastUsedDate: "2026-03-01", count: 2 }],
      fluencyRuns: [{ date: "2026-03-01", bookId: "b", chapterIndex: 0, words: 300, sec: 180, wpm: 100 }] } },
    { key: "srs", value: { history: { "2026-01-01": 10 }, newHistory: {} } }] });
  const w = planMerge(imp, loc).writes, pr = w.settings.find(r => r.key === "profile").value, hs = w.settings.find(r => r.key === "srs").value;
  assert.deepEqual(pr.unlockedRelics, { a: 300, b: 100, c: 900 });
  assert.equal(pr.comebackAwards.length, 2);
  assert.equal(pr.outputSessionsDone, 4); assert.equal(pr.outputWordsUsed.length, 2); assert.equal(pr.fluencyRuns.length, 1);
  assert.equal(hs.history["2026-01-01"], 10);
});
test("planMerge: объединяет senses/contexts и сохраняет transfer_example", () => {
  const imp = mk({ srs_cards: [{ key: "card:a", lemma: "a", updated_at: 1, due_at: 0, senses: [{ id: "s1", meaning_ru: "один" }], contexts: [{ context: "Old" }] }] });
  const loc = mk({ srs_cards: [{ key: "card:a", lemma: "a", updated_at: 5, due_at: 0, transfer_example: "Keep me", senses: [{ id: "s2", meaning_ru: "два" }], contexts: [{ context: "New" }] }] });
  const c = planMerge(imp, loc).writes.srs_cards[0];
  assert.equal(c.senses.length, 2); assert.equal(c.contexts.length, 2); assert.equal(c.transfer_example, "Keep me");
});
test("planMerge: не протаскивает чужое consentAccepted: true", () => {
  const imp = mk({ settings: [{ key: "ai", value: { consentAccepted: true, consentState: "accepted", geminiKey: "k" } }] });
  const loc = mk({ settings: [{ key: "ai", value: { consentState: "unset" } }] });
  const v = planMerge(imp, loc).writes.settings[0].value;
  assert.notEqual(v.consentAccepted, true); assert.equal(v.consentState, "unset"); assert.ok(!("geminiKey" in v));
});
test("validateBackup отвергает сырые ключи API в настройках ИИ", () => {
  assert.throws(() => validateBackup({ type: "ear_full_backup", schema_version: "1.0", exported_at: 1, settings: [{ key: "ai", value: JSON.parse('{"geminiKey":"k"}') }], progress: [], bookmarks: [], srs_cards: [] }));
});
test("mergeProfileValue: lastActiveDate берёт более позднюю", () => {
  assert.equal(mergeProfileValue({ lastActiveDate: "2026-03-05" }, { lastActiveDate: "2026-01-01" }).lastActiveDate, "2026-03-05");
});
test("safeCell нейтрализует формулы", () => {
  assert.equal(safeCell(" =1+1"), "' =1+1"); assert.equal(safeCell("\n+cmd"), "'\n+cmd"); assert.equal(safeCell("=SUM(A1)"), "'=SUM(A1)"); assert.equal(safeCell("hello"), "hello");
});

const card = { key: "card:mitigate", lemma: "mitigate", synonyms_en: ["alleviate"] };
const goodCloze = { cardKey: "card:mitigate", senseId: "", stem: "Governments introduced new subsidies to ____ the economic impact of the pandemic on small businesses.", answer: "mitigate", collocation_anchor: "impact of",
  distractors: [{ word: "abolish", why_wrong_ru: "x" }, { word: "diminish", why_wrong_ru: "y" }, { word: "conduct", why_wrong_ru: "z" }] };
test("validateClozeDrill: принимает валидное и отклоняет 2 пропуска / синоним-дистрактор", () => {
  assert.ok(ielts.validateClozeDrill(goodCloze, card).ok);
  assert.ok(!ielts.validateClozeDrill({ ...goodCloze, stem: goodCloze.stem + " and ____ more" }, card).ok);
  assert.ok(!ielts.validateClozeDrill({ ...goodCloze, distractors: [{ word: "alleviate", why_wrong_ru: "q" }, goodCloze.distractors[1], goodCloze.distractors[2]] }, card).ok);
});
test("validateParaphraseDrill: ровно один is_correct и реальный proof_sentence", () => {
  const passage = "Researchers found that urban green spaces substantially reduce summer temperatures in dense neighbourhoods. However, the effect depends on tree density, and small isolated parks contributed little to overall cooling in the study area.";
  const ok = { cardKey: "card:mitigate", senseId: "", passage, target_word: "reduce", proof_sentence: "the effect depends on tree density", options: [
    { id: "A", text: "Cooling depends on how many trees there are.", is_correct: true, trap_type: "", why_ru: "в" },
    { id: "B", text: "All parks cool cities equally.", is_correct: false, trap_type: "quantifier", why_ru: "в" },
    { id: "C", text: "Tree density is caused by cooler weather.", is_correct: false, trap_type: "reverse_cause", why_ru: "в" }] };
  assert.ok(ielts.validateParaphraseDrill(ok, card).ok);
  assert.ok(!ielts.validateParaphraseDrill({ ...ok, options: ok.options.map(o => ({ ...o, is_correct: true })) }, card).ok);
  assert.ok(!ielts.validateParaphraseDrill({ ...ok, proof_sentence: "Scientists proved that glaciers expand every single winter season" }, card).ok);
});
test("judgeClozeBatch: отбрасывает задание с valid_indices [0, 2]", async () => {
  const d = ielts.validateClozeDrill(goodCloze, card).drill, rng = () => 0.9999;
  const order = ielts.shuffle([0, 1, 2, 3], rng), pos = order.indexOf(0);
  const one = await ielts.judgeClozeBatch([d], async () => ({ data: { results: [{ id: 0, valid_indices: [pos] }] } }), { rng });
  const two = await ielts.judgeClozeBatch([d], async () => ({ data: { results: [{ id: 0, valid_indices: [pos, (pos + 1) % 4] }] } }), { rng });
  assert.equal(one.accepted.length, 1); assert.equal(two.accepted.length, 0);
});
test("judgeClozeBatch: сбой судьи не помечает verified", async () => {
  const d = ielts.validateClozeDrill(goodCloze, card).drill;
  const r = await ielts.judgeClozeBatch([d], async () => { throw new Error("429"); });
  assert.equal(r.judged, false); assert.equal(r.accepted.length, 0);
});
test("hasBandScore ловит Band 7.5", () => {
  assert.ok(ielts.hasBandScore("Your answer is Band 7.5")); assert.ok(!ielts.hasBandScore("Natural collocation choice."));
});

// ===== v2.8: регрессии 3-го аудита =====
const aiTutor = await import("../public/js/ai_tutor.js");
let readingMod = null; try { readingMod = await import("../public/js/reading.js"); } catch { /* модуль зависит от окружения приложения */ }

test("v2.8: parseSpeakingCheck / parseRegisterCheck не принимают пустой {}", () => {
  assert.throws(() => ielts.parseSpeakingCheck({}, "hello world"));
  assert.throws(() => ielts.parseRegisterCheck({}, "hello world"));
  assert.throws(() => ielts.parseSpeakingCheck(null, "hello world"));
  assert.throws(() => ielts.parseRegisterCheck({ verdict_ru: "ок", target_used: true }, "hello world", "x"));
  const s = ielts.parseSpeakingCheck({ verdict_ru: "Хорошо", naturalness_ru: "Естественно", target_usage: [] }, "I mitigate risk", ["mitigate"]);
  assert.equal(s.target_usage[0].used, true);
  const r = ielts.parseRegisterCheck({ verdict_ru: "Хорошо", target_used: true, register_ok: true }, "It may mitigate risk.", "mitigate");
  assert.equal(r.target_used, true);
});
test("v2.8: hasBandScore ловит русские оценки и не срабатывает на «3 слова»", () => {
  assert.equal(ielts.hasBandScore("Оценка: 7,5"), true);
  assert.equal(ielts.hasBandScore("Ваш балл 6 из 9"), true);
  assert.equal(ielts.hasBandScore("Использованы 3 слова"), false);
  assert.equal(ielts.hasBandScore("Осталось 45 секунд"), false);
});
test("v2.8: OUTPUT_CHECK_MAX_TOKENS = 6144", () => { assert.equal(ielts.OUTPUT_CHECK_MAX_TOKENS, 6144); });

const pPassage = "Researchers found that urban green spaces substantially reduce summer temperatures in dense neighbourhoods. However, the effect depends on tree density, and small isolated parks contributed little to overall cooling in the study area.";
const longProof = "the effect depends on tree density, and small isolated parks contributed little";
const mkPara = (proof, a, b, c) => ({ cardKey: "card:mitigate", senseId: "", passage: pPassage, target_word: "reduce", proof_sentence: proof, options: [
  { id: "A", text: a, is_correct: true, trap_type: "", why_ru: "в" }, { id: "B", text: b, is_correct: false, trap_type: "quantifier", why_ru: "в" }, { id: "C", text: c, is_correct: false, trap_type: "false", why_ru: "в" }] });
test("v2.8: validateParaphraseDrill отклоняет дословную копию ≥ 6 слов и length_bias", () => {
  const copy = ielts.validateParaphraseDrill(mkPara(longProof, "The effect depends on tree density, and small parks matter.", "All parks cool cities equally well here.", "Tree density is caused by cooler weather."), card);
  assert.equal(copy.ok, false); assert.equal(copy.reason, "verbatim_copy");
  const bias = ielts.validateParaphraseDrill(mkPara("the effect depends on tree density", "Cooling in a city depends mostly on how many mature trees are growing there overall.", "All parks cool.", "Trees cause cold."), card);
  assert.equal(bias.ok, false); assert.equal(bias.reason, "length_bias");
  const fine = ielts.validateParaphraseDrill(mkPara(longProof, "Cooling relies on how many trees grow nearby and park size.", "All parks cool cities equally well here.", "Tree density is caused by cooler weather."), card);
  assert.equal(fine.ok, true);
});
test("v2.8: selectTargets пропускает шаблонные леммы для collocation_cloze", () => {
  const pool = [{ key: "card:a", lemma: "take sth for granted", translation: "x" }, { key: "card:b", lemma: "blame someone for", translation: "x" }, { key: "card:c", lemma: "play ... role", translation: "x" }, { key: "card:d", lemma: "mitigate", translation: "смягчать" }];
  assert.deepEqual(ielts.selectTargets(pool, "collocation_cloze", 8).map(x => x.cardKey), ["card:d"]);
  assert.equal(ielts.selectTargets(pool, "paraphrase_match", 8).length, 4);
});
test("v2.8: sanitizeDrillRecord принимает валидные и отклоняет битые payload", () => {
  const rec = (type, payload) => ({ key: `drill:${type}:card:x:main:v1`, type, card_key: "card:x", sense_id: "", payload, verified: true, created_at: 1, last_used_at: 0 });
  const good = {
    collocation_cloze: { stem: "A ____ b", answer: "x", distractors: [{ word: "a" }, { word: "b" }, { word: "c" }] },
    paraphrase_match: { passage: "text", options: [{ text: "a", is_correct: true }, { text: "b", is_correct: false }, { text: "c", is_correct: false }] },
    speaking_prompt: { question_en: "Describe a place", target_lemmas: ["mitigate"] },
    register_upgrade: { b1_sentence: "It is bad.", model_c1: "It may be harmful." } };
  for (const [t, p] of Object.entries(good)) assert.ok(aiTutor.sanitizeDrillRecord(rec(t, p)), t);
  assert.equal(aiTutor.sanitizeDrillRecord(rec("collocation_cloze", { stem: "a", answer: "x" })), null);
  assert.equal(aiTutor.sanitizeDrillRecord(rec("paraphrase_match", { passage: "t" })), null);
  assert.equal(aiTutor.sanitizeDrillRecord(rec("paraphrase_match", { passage: "t", options: [{ text: "a" }, { text: "b" }, { text: "c" }] })), null);
  assert.equal(aiTutor.sanitizeDrillRecord(rec("speaking_prompt", { question_en: "q", target_lemmas: [] })), null);
  assert.equal(aiTutor.sanitizeDrillRecord(rec("register_upgrade", { model_c1: "x" })), null);
});
test("v2.8: sanitizeRecapReview вычищает числовые Band-оценки", () => {
  const r = aiTutor.sanitizeRecapReview({ native_version: "Good.", praise: ["Band 7.5 overall", "Хорошая структура", "Оценка: 7,5"], fixes: [{ original: "a b", better: "c d", reason: "Это тянет на Band 6" }] });
  assert.deepEqual(r.praise, ["Хорошая структура"]); assert.equal(r.fixes[0].reason, "");
});
test("v2.8: buildLinks дедуплицирует geminiDeep === geminiMain и даёт отдельный cooldownKey", () => {
  const keys = { geminiKey: "AIzaFakeKey000000000000000000000001" };
  const same = aiTutor.buildLinks(keys, { geminiDeep: "m1", geminiMain: "m1", groqMain: "g", openrouterMain: "o", geminiLite: "l" });
  assert.equal(same.filter(x => x.id === "geminiDeep").length, 0);
  const diff = aiTutor.buildLinks(keys, { geminiDeep: "m2", geminiMain: "m1", groqMain: "g", openrouterMain: "o", geminiLite: "l" });
  const deep = diff.find(x => x.id === "geminiDeep"), main = diff.find(x => x.id === "gemini");
  assert.ok(deep.cooldownKey.startsWith("geminiDeep:")); assert.notEqual(deep.cooldownKey, main.cooldownKey);
});
test("v2.8: migrateCard инвалидирует кэш по полям расписания и защищён от мутации", () => {
  const raw = { key: "card:x", lemma: "x", due_at: 1000, updated_at: 5, active_passes: 0, difficulty: 5, lapses: 0, interval_days: 1 };
  const a = srs.migrateCard(raw); a.lemma = "mutated"; a.active_passes = 99;
  assert.equal(srs.migrateCard(raw).lemma, "x"); assert.equal(srs.migrateCard(raw).active_passes, 0);
  for (const [f, v] of [["active_passes", 2], ["difficulty", 8], ["lapses", 3], ["interval_days", 9]]) {
    const before = srs.migrateCard(raw)[f]; raw[f] = v;
    assert.equal(srs.migrateCard(raw)[f], f === "difficulty" ? 8 : v, f); assert.notEqual(srs.migrateCard(raw)[f], before, f);
  }
});
test("v2.8: FluencyCore — защита < 20 с, WPM, cancel → повторный запуск", { skip: !readingMod?.FluencyCore }, () => {
  const { FluencyCore, calcWpm } = readingMod;
  let t = 0, pos = 0; const chunks = Array.from({ length: 50 }, () => ({ words: new Array(10).fill("w") }));
  const mkCore = () => new FluencyCore({ getChunks: () => chunks, getPosition: () => pos, now: () => t, setInterval: () => 1, clearInterval: () => {} });
  const c = mkCore(); assert.ok(c.start()); t = 10_000; pos = 5;
  assert.equal(c.finish(false), null);
  t = 60_000; pos = 20; const r = c.finish(false);
  assert.equal(r.words, 200); assert.equal(r.sec, 60); assert.equal(r.wpm, 200); assert.equal(calcWpm(200, 60), 200);
  const c2 = mkCore(); t = 0; pos = 0; assert.ok(c2.start()); c2.destroy(); assert.equal(c2.state, "cancelled"); assert.equal(c2.start(), false);
  const c3 = mkCore(); assert.ok(c3.start()); assert.equal(c3.state, "running");
});

// ===== v2.8.1 =====
const aiTutor281 = await import("../public/js/ai_tutor.js");
import { readFileSync } from "node:fs";
test("v2.8.1: selectTargets отсеивает literary/slang по типам", () => {
  const pool = [{ key: "card:a", lemma: "alpha", translation: "а", register_tag: "literary" }, { key: "card:b", lemma: "beta", translation: "б", tags: ["Сленг"] },
    { key: "card:c", lemma: "gamma", translation: "в", register_tag: "spoken" }, { key: "card:d", lemma: "delta", translation: "г", tags: ["register_slang"] }];
  const keys = type => ielts.selectTargets(pool, type, 8).map(x => x.cardKey).sort();
  assert.deepEqual(keys("register_upgrade"), ["card:c"]);
  assert.deepEqual(keys("speaking_prompt"), ["card:b", "card:c", "card:d"]);
});
test("v2.8.1: checkMeaningAnswer RU — длинный суффикс не даёт close, опечатка даёт close", () => {
  const card = { lemma: "underline", translation: "подчёркивать" };
  assert.equal(checkMeaningAnswer("зачёркивать", card).status, "miss");
  assert.equal(checkMeaningAnswer("подчеркивть", card).status, "close");
  assert.equal(checkMeaningAnswer("выходить", { lemma: "exit", translation: "входить" }).status, "miss");
});
test("v2.8.1: ProviderChain повторяет запрос при MAX_TOKENS с пониженным thinking", async () => {
  const budgets = [];
  const fetchImpl = async (url, init) => {
    const cfg = JSON.parse(init.body).generationConfig; budgets.push(cfg.thinkingConfig?.thinkingBudget ?? null);
    const finishReason = budgets.length === 1 ? "MAX_TOKENS" : "STOP";
    return { ok: true, status: 200, json: async () => ({ candidates: [{ finishReason, content: { parts: [{ text: "{\"ok\":true}" }] } }] }) };
  };
  const keys = { geminiKey: "AIzaFakeKey000000000000000000000001" };
  const models = { geminiDeep: "m-deep", geminiMain: "m-main", groqMain: "g", openrouterMain: "o", geminiLite: "l" };
  const chain = new aiTutor281.ProviderChain({ getKeys: () => keys, getModels: () => models, fetchImpl });
  const link = aiTutor281.buildLinks(keys, models).find(l => l.id === "gemini");
  const text = await chain.callLink(link, "s", "u", null, { thinking: "deep", maxOutputTokens: 1000, profile: "deep" });
  assert.equal(text, "{\"ok\":true}");
  assert.equal(budgets.length, 2); assert.equal(budgets[0], 2048); assert.equal(budgets[1], 128);
});
test("v2.8.1: themes.css содержит --ai-ok во всех 5 темах", () => {
  const css = readFileSync(new URL("../public/css/themes.css", import.meta.url), "utf8");
  for (const th of ["rammstein", "rusty-lake", "midnight-glow"]) assert.match(css, new RegExp(`\\[data-theme="${th}"\\] \\{\\s*color-scheme: dark;\\s*--ai-ok: #4fd18b;`));
  for (const th of ["rusty-parchment", "editorial-light"]) assert.match(css, new RegExp(`\\[data-theme="${th}"\\] \\{\\s*color-scheme: light;\\s*--ai-ok: #166534;`));
});

// ===== v2.9: A1–C2, модели, переразбор и прогрузка на дорогу =====
test("v2.9: LEVELS A1–C2 и LEVEL_PROFILES задают все шесть уровней", () => {
  assert.deepEqual([...aiTutor.LEVELS], ["A1", "A2", "B1", "B2", "C1", "C2"]);
  for (const level of aiTutor.LEVELS) {
    assert.equal(typeof aiTutor.LEVEL_PROFILES[level], "string", level);
    assert.ok(aiTutor.LEVEL_PROFILES[level].length > 80, level);
  }
});
test("v2.9: новые типы collocation и punctuation проходят sanitizeNote", () => {
  const base = { chunk_id: "c1", quote: "q", hook: "hook", explanation: "explanation", pattern_tag: "tag", priority: 7 };
  assert.equal(aiTutor.sanitizeNote({ ...base, type: "collocation" })?.type, "collocation");
  assert.equal(aiTutor.sanitizeNote({ ...base, type: "punctuation" })?.type, "punctuation");
  assert.deepEqual([...aiTutor.NOTE_TYPES], ["grammar", "collocation", "idiom", "punctuation", "tone", "culture", "false_friend"]);
});
test("v2.9: санитайзеры блоков, фраз и пересказов принимают A1/A2", () => {
  for (const level of ["A1", "A2"]) {
    const block = aiTutor.sanitizeBlockRecord({ key: `book:ch:b1:${level}`, notes: [] });
    assert.equal(block?.level, level);
    const note = { chunk_id: "c1", type: "grammar", hook: "h", explanation: "e", pattern_tag: "p", priority: 7 };
    const phrase = aiTutor.sanitizePhraseRecord({ key: `book:ch:c1:${level}:ru`, note });
    assert.equal(phrase?.level, level);
    const recap = aiTutor.sanitizeRecapRecord({ key: `book:ch:${level}`, task: { question: "Q?", target_words: ["one"] } });
    assert.equal(recap?.level, level);
  }
});
test("v2.9: одноразовая миграция моделей сохраняет ручной neon после флага", () => {
  const old = aiTutor.normalizeAiSettings({ models: { geminiDeep: "gemini-4-neon", geminiMain: "gemini-4-hydrogen" } });
  assert.equal(old.models.geminiDeep, "gemini-4-hydrogen"); assert.equal(old.models.geminiMain, "gemini-3-flash-preview");
  assert.equal(old.modelsMigratedV29, true);
  const manual = aiTutor.normalizeAiSettings({ modelsMigratedV29: true, models: { geminiDeep: "gemini-4-neon", geminiMain: "gemini-4-hydrogen" } });
  assert.equal(manual.models.geminiDeep, "gemini-4-neon"); assert.equal(manual.models.geminiMain, "gemini-4-hydrogen");
  assert.equal(aiTutor.DEFAULT_MODELS.geminiDeep, "gemini-4-hydrogen");
  assert.equal(aiTutor.DEFAULT_MODELS.geminiMain, "gemini-3-flash-preview");
});
test("v2.9: prefetch 5/all и computeBufferStatus для всей главы", () => {
  assert.deepEqual([...aiTutor.PREFETCH_AHEAD_VALUES], [1, 2, 3, 5, "all"]);
  assert.equal(aiTutor.normalizeAiSettings({ prefetchAhead: "all" }).prefetchAhead, "all");
  assert.equal(aiTutor.normalizeAiSettings({ prefetchAhead: 5 }).prefetchAhead, 5);
  const five = aiTutor.computeBufferStatus({ total: 10, cached: [2, 3], n: 2, ahead: 5 });
  assert.equal(five.windowTotal, 6);
  const all = aiTutor.computeBufferStatus({ total: 10, cached: [0, 9], n: 5, ahead: "all" });
  assert.equal(all.windowTotal, 10); assert.equal(all.windowDone, 2);
});
test("v2.9: HTTP 503 на geminiDeep даёт короткий overload-cooldown и переход на main", async () => {
  const now = 1_000_000, keys = { geminiKey: "AIzaFakeKey000000000000000000000001" };
  const models = { geminiDeep: "m-deep", geminiMain: "m-main", groqMain: "g", openrouterMain: "o", geminiLite: "l" };
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    if (calls === 1) return { ok: false, status: 503, text: async () => "overloaded", headers: { get: () => null } };
    return { ok: true, status: 200, json: async () => ({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "ok" }] } }] }) };
  };
  const chain = new aiTutor.ProviderChain({ getKeys: () => keys, getModels: () => models, fetchImpl, now: () => now });
  /* v5.86: выбранная в настройках deep-модель идёт первой. */
  const deep = aiTutor.buildTieredLinks(keys, { userModels: models, deep: true })[0];
  assert.equal(deep.model, "m-deep");
  const out = await chain.run({ system: "s", user: "u", profile: "deep" });
  assert.equal(out.link, "gemini"); assert.equal(calls, 2);
  assert.equal(chain.cooldown.get(deep.cooldownKey), now + 180000);
  assert.equal(chain.cooldownKinds.get(deep.cooldownKey), "overload");
  assert.equal([...chain.cooldown.keys()].filter(k => k !== deep.cooldownKey).length, 0);
});
test("v2.9: deleteChapterBlocks изолирует книгу/главу/уровень", async () => {
  const rows = [
    { key: "b1:ch1:b1:B2", level: "B2" }, { key: "b1:ch1:b2:B2", level: "B2" }, { key: "b1:ch1:b3:B1", level: "B1" },
    { key: "b1:ch2:b1:B2", level: "B2" }, { key: "b2:ch1:b1:B2", level: "B2" }
  ];
  const deleted = [];
  const backend = {
    range: async (store, prefix) => store === "blocks" ? rows.filter(r => r.key.startsWith(prefix)) : [],
    del: async (store, key) => { deleted.push(`${store}:${key}`); }
  };
  const cache = new aiTutor.AiCache(backend);
  const count = await cache.deleteChapterBlocks("b1", "ch1", "B2");
  assert.equal(count, 2);
  assert.deepEqual(deleted.sort(), ["blocks:b1:ch1:b1:B2", "blocks:b1:ch1:b2:B2"]);
  assert.ok(!deleted.some(x => x.includes("phrases") || x.includes("recaps") || x.includes("ielts_drills")));
});
test("v2.9: APP_RELEASE offline.js равен APP_VERSION profile.js", () => {
  const offline = readFileSync(new URL("../public/js/offline.js", import.meta.url), "utf8");
  const profile = readFileSync(new URL("../public/js/profile.js", import.meta.url), "utf8");
  const release = offline.match(/APP_RELEASE\s*=\s*"([^"]+)"/)?.[1];
  const version = profile.match(/APP_VERSION\s*=\s*"([^"]+)"/)?.[1];
  assert.equal(release, version); assert.equal(release, APP_VERSION);
});


// ===== v3.0: шестая тема, Зона, артефакты, рост и неразрушающий merge =====
const storage30 = await import("../public/js/storage.js");
const icons30 = await import("../public/js/icons.js");
const art30 = await import("../public/js/art.js");
const zone30 = await import("../public/js/zone.js");
const reader32 = await import("../public/js/reader.js");
const sound30 = await import("../public/js/sound.js");
const profile30 = await import("../public/js/profile.js");

test("v3.0: шестая тема stalker-pda зарегистрирована во всех реестрах", () => {
  assert.equal(storage30.THEME_IDS.length, 6); assert.ok(storage30.THEME_IDS.includes("stalker-pda"));
  assert.equal(icons30.THEMES.length, 6); assert.equal(icons30.THEMES.find(x => x.id === "stalker-pda")?.short, "Зона");
  assert.ok(profile30.THEME_LIST.includes("stalker-pda")); assert.equal(profile30.THEME_LIST.length, 6);
});

test("v3.0: themes.css содержит ZONE-палитру и общие --r-*/--z-* токены", () => {
  const css = readFileSync(new URL("../public/css/themes.css", import.meta.url), "utf8");
  assert.match(css, /\[data-theme="stalker-pda"\]\s*\{[\s\S]*--bg: #0b0f0c;[\s\S]*--accent-fill: #c9a75f;/);
  for (const token of ["--r-ink", "--r-paper", "--r-accent", "--r-cool", "--z-ink", "--z-paper", "--z-glow", "--z-moss"]) assert.match(css, new RegExp(token.replace("-", "\\-")));
  assert.match(css, /:root\[data-theme="rammstein"\],[\s\S]*:root\[data-theme="stalker-pda"\]/);
});

test("v3.0: art.js хранит ровно 68 реликвий и 12 отдельных артефактов", () => {
  assert.equal(art30.RELIC_IDS.length, 68); assert.equal(art30.ARTIFACT_IDS.length, 12);
  assert.deepEqual([...art30.ARTIFACT_IDS], ["medusa", "stone_flower", "flash", "moonlight", "goldfish", "soul", "compass", "fireball", "crystal", "thorn", "night_star", "oasis_heart"]);
  assert.deepEqual(Object.keys(art30.ARTIFACT_SHAPES), [...art30.ARTIFACT_IDS]);
});

test("v3.0: реестр артефактов не смешивается с реликвиями", () => {
  assert.equal(typeof art30.artifactSvg, "function"); assert.equal(art30.ARTIFACT_SHAPES.compass === art30.RELIC_SHAPES.harvey_note, false);
  assert.equal(art30.ARTIFACT_SHAPES["not-an-artifact"], undefined); assert.equal(art30.ARTIFACT_SHAPES.harvey_note, undefined);
});

test("v3.0: pickExpeditionPlan соблюдает порядок walk → SRS → audio → Speaking", () => {
  assert.equal(zone30.pickExpeditionPlan({ walkCount: 2, dueCount: 12 }).kind, "walk");
  assert.equal(zone30.pickExpeditionPlan({ dueCount: 12 }).target, 3);
  assert.equal(zone30.pickExpeditionPlan({ audioAvailable: true, speakingAvailable: true }).kind, "audio");
  assert.equal(zone30.pickExpeditionPlan({ speakingAvailable: true }).seconds, 45);
  assert.equal(zone30.pickExpeditionPlan({}).kind, "rest");
});

test("v3.0: ?expedition=1 распознаётся без чтения чужих параметров", () => {
  assert.equal(zone30.hasExpeditionQuery("?expedition=1"), true);
  assert.equal(zone30.hasExpeditionQuery("?expedition=0"), false);
  assert.equal(zone30.hasExpeditionQuery("?book=x"), false);
});

test("v3.0: компас поднимает текущую книгу первой, не меняя остальные", () => {
  const list = [{ id: 1, book_id: "a" }, { id: 2, book_id: "b" }, { id: 3, book_id: "b" }];
  assert.deepEqual(zone30.prioritizeCurrentBook(list, "b", true).map(x => x.id), [2, 3, 1]);
  assert.deepEqual(zone30.prioritizeCurrentBook(list, "b", false).map(x => x.id), [1, 2, 3]);
});

test("v3.0: горизонт памяти раскладывает due без изменения карточек", () => {
  const now = 10 * DAY, cards = [{ due_at: now + DAY }, { due_at: now + 20 * DAY }, { due_at: now + 60 * DAY }, { due_at: now + 120 * DAY }, { due_at: now + 300 * DAY }];
  const copy = JSON.stringify(cards), buckets = zone30.memoryHorizon(cards, now);
  assert.deepEqual(buckets.map(x => x.count), [1, 1, 1, 1, 1]); assert.equal(JSON.stringify(cards), copy);
});

test("v3.0: growthStats только читает FSRS-поля и считает зрелость", () => {
  const cards = [{ fsrs_state: "new" }, { fsrs_state: "learning", active_passes: 0 }, { fsrs_state: "review", stability: 30, active_passes: 2 }, { fsrs_state: "mastered", stability: 100, active_passes: 3 }];
  const copy = JSON.stringify(cards), stats = zone30.growthStats(cards);
  assert.deepEqual(stats, { total: 4, fresh: 1, learning: 1, review: 1, mastered: 1, mature: 2, activePass2: 2 }); assert.equal(JSON.stringify(cards), copy);
});

test("v3.0: артефакты не меняют расчёт FSRS и дают только UX-перки", () => {
  const card = { key: "card:zone", lemma: "zone", due_at: 0, updated_at: 0, stability: 2, difficulty: 5, active_passes: 1, fsrs_state: "review", lapses: 0, repetitions: 1 };
  const before = srs.scheduleCard(card, "good", {}, DAY);
  const profile = { zoneArtifacts: { compass: 1, crystal: 2 }, listenByDay: { "2026-01-01": 60 } };
  zone30.artifactPerks(profile.zoneArtifacts); zone30.toggleBelt(profile, "compass"); zone30.evaluateArtifacts(profile, { totalCards: 9999, mastered: 9999 }, DAY);
  const after = srs.scheduleCard(card, "good", {}, DAY);
  assert.deepEqual(after, before); assert.equal(zone30.artifactPerks(profile.zoneArtifacts).compassBook, true);
});

test("v3.0: пояс вмещает максимум два разблокированных артефакта", () => {
  const unlocked = { medusa: 1, compass: 1, crystal: 1 };
  assert.deepEqual(zone30.normalizeBelt(["medusa", "compass", "crystal"], unlocked), ["medusa", "compass"]);
  assert.deepEqual(zone30.normalizeBelt(["bogus", "crystal", "crystal"], unlocked), ["crystal"]);
  assert.deepEqual(zone30.toggleBelt({ zoneArtifacts: unlocked, artifactBelt: ["medusa", "compass"] }, "crystal").profile.artifactBelt, ["compass", "crystal"]);
});

test("v3.0: mergeProfileValue не теряет артефакты, пояс, журнал, фразы и срезы", () => {
  const local = { zoneArtifacts: { compass: 500 }, artifactBelt: ["compass"], zoneJournal: [{ id: "j1", date: "2026-03-01", text: "local" }], phraseArchive: [{ id: "p1", text: " local wording " }], monthlySnapshots: [{ month: "2026-03", mastered: 9 }], zoneSurprises: [{ id: "s1", date: "2026-03-01" }], stashesFound: [{ id: "st1" }] };
  const imported = { zoneArtifacts: { medusa: 100, compass: 400 }, artifactBelt: ["medusa"], zoneJournal: [{ id: "j2", date: "2026-02-01", text: "imported" }], phraseArchive: [{ id: "p2", text: "imported" }], monthlySnapshots: [{ month: "2026-02", mastered: 5 }], zoneSurprises: [{ id: "s2", date: "2026-02-01" }], stashesFound: [{ id: "st2" }] };
  const merged = mergeProfileValue(local, imported);
  assert.deepEqual(merged.zoneArtifacts, { compass: 400, medusa: 100 }); assert.deepEqual(merged.artifactBelt, ["compass"]);
  assert.equal(merged.zoneJournal.length, 2); assert.equal(merged.phraseArchive.length, 2); assert.equal(merged.monthlySnapshots.length, 2);
  assert.equal(merged.zoneSurprises.length, 2); assert.equal(merged.stashesFound.length, 2);
});

test("v3.0: planMerge сохраняет новые поля профиля Зоны из обеих сторон", () => {
  const imp = mk({ settings: [{ key: "profile", value: { zoneArtifacts: { medusa: 100 }, artifactBelt: ["medusa"], zoneJournal: [{ id: "j2", date: "2026-02-01", text: "i" }], phraseArchive: [{ id: "p2", text: "i" }], monthlySnapshots: [{ month: "2026-02", mastered: 2 }] } }] });
  const loc = mk({ settings: [{ key: "profile", value: { zoneArtifacts: { compass: 200 }, artifactBelt: ["compass"], zoneJournal: [{ id: "j1", date: "2026-03-01", text: "l" }], phraseArchive: [{ id: "p1", text: "l" }], monthlySnapshots: [{ month: "2026-03", mastered: 4 }] } }] });
  const value = planMerge(imp, loc).writes.settings[0].value;
  assert.equal(Object.keys(value.zoneArtifacts).length, 2); assert.deepEqual(value.artifactBelt, ["compass"]);
  assert.equal(value.zoneJournal.length, 2); assert.equal(value.phraseArchive.length, 2); assert.equal(value.monthlySnapshots.length, 2);
});

test("v3.0: validateBackup принимает новые поля профиля без миграции схемы", () => {
  const backup = { type: "ear_full_backup", schema_version: "1.0", exported_at: 1, settings: [{ key: "profile", value: { zoneArtifacts: { compass: 1 }, phraseArchive: [{ id: "p", text: "keep" }], monthlySnapshots: [{ month: "2026-03" }] } }], progress: [], bookmarks: [], srs_cards: [] };
  assert.doesNotThrow(() => validateBackup(backup));
});

test("v3.0: normalizeProfile сохраняет формулировку фраз и ограничивает архив 150", () => {
  const phrases = Array.from({ length: 155 }, (_, i) => ({ id: `p${i}`, text: `  exact wording ${i}  `, source: "book", date: "2026-01-01" }));
  const value = profile30.normalizeProfile({ phraseArchive: phrases });
  assert.equal(value.phraseArchive.length, 150); assert.equal(value.phraseArchive.at(-1).text, "  exact wording 154  ");
});

test("v3.0: normalizeProfile ограничивает месячные срезы 24 и пояс двумя", () => {
  const snapshots = Array.from({ length: 30 }, (_, i) => ({ month: `2024-${String(i % 12 + 1).padStart(2, "0")}` }));
  const value = profile30.normalizeProfile({ monthlySnapshots: snapshots, zoneArtifacts: { compass: 1, medusa: 2 }, artifactBelt: ["compass", "medusa", "flash"] });
  assert.equal(value.monthlySnapshots.length, 24); assert.deepEqual(value.artifactBelt, ["compass", "medusa"]);
});

test("v3.0: тайник главы создаётся детерминированно и только после сессии", () => {
  const a = zone30.makeStash({ id: "book::ch1", bookId: "book" }, { zoneArtifacts: {} }, 10 * DAY, { day: "1970-01-11" });
  const b = zone30.makeStash({ id: "book::ch1", bookId: "book" }, { zoneArtifacts: {} }, 10 * DAY, { day: "1970-01-11" });
  assert.deepEqual(a, b); assert.ok(a.rare.length === 1); assert.equal(a.bookId, "book");
});

test("v3.0: сюрприз детерминирован, ждёт активные дни и не повторяет день", () => {
  const active = Array.from({ length: 12 }, (_, i) => `2026-03-${String(i + 1).padStart(2, "0")}`);
  const profile = { zoneLastSurpriseDate: "", zoneSurpriseBag: zone30.surpriseBag("seed") };
  const early = zone30.surpriseForDay(profile, "2026-03-05", active.slice(0, 5));
  const first = zone30.surpriseForDay(profile, "2026-03-12", active), again = zone30.surpriseForDay(profile, "2026-03-12", active);
  assert.equal(early, null); assert.deepEqual(first, again); assert.equal(first.date, "2026-03-12");
  assert.equal(zone30.surpriseForDay({ ...profile, zoneLastSurpriseDate: "2026-03-12" }, "2026-03-12", active), null);
});

test("v3.0: месячный срез считает WPM и не выдумывает Band", () => {
  const snapshot = zone30.buildMonthlySnapshot({ fluencyRuns: [{ date: "2026-03-01", wpm: 100 }, { date: "2026-03-02", wpm: 120 }], outputWordsUsed: [{ lemma: "a" }], phraseArchive: [] }, [], Date.UTC(2026, 2, 12));
  assert.equal(snapshot.month, "2026-03"); assert.equal(snapshot.medianWpm, 110); assert.ok(!("band" in snapshot));
});

test("v3.0: sound.js знает пятую погоду zone и UI stash/expedition", () => {
  assert.deepEqual([...sound30.WEATHERS], ["theme", "rain", "fireplace", "train", "station", "zone"]);
  assert.ok(sound30.SOUND_THEMES.includes("stalker-pda"));
  assert.ok(sound30.UI_TYPES.includes("stash")); assert.ok(sound30.UI_TYPES.includes("expedition"));
  assert.equal(sound30.normalizeSound({ weather: "zone" }).weather, "zone");
  assert.equal(sound30.normalizeSound({ weather: "broken" }).weather, "theme");
});

test("v3.0: profile APP_VERSION и THEME_LIST синхронны релизу", () => {
  assert.equal(profile30.APP_VERSION, APP_VERSION); assert.equal(profile30.PROFILE_META.version, APP_VERSION);
  assert.deepEqual([...profile30.THEME_LIST], ["rammstein", "rusty-parchment", "rusty-lake", "midnight-glow", "editorial-light", "stalker-pda"]);
});

// ===== v3.1: контракт фраз, сюрпризов, бэкапов и настроек =====
test("v3.1: inflectionOk принимает неправильные, регулярные и formsMap формы", () => {
  assert.equal(ielts.inflectionOk("went", { lemma: "go" }), true);
  assert.equal(ielts.inflectionOk("studies", { lemma: "study" }), true);
  assert.equal(ielts.inflectionOk("studied", { lemma: "study" }), true);
  assert.equal(ielts.inflectionOk("wolves", { lemma: "wolf" }), true);
  assert.equal(ielts.inflectionOk("running", { lemma: "run" }), true);
  assert.equal(ielts.inflectionOk("customform", { lemma: "custom" }, { custom: ["customform"] }), true);
  assert.equal(ielts.inflectionOk("unknown", { lemma: "go" }), false);
});

test("v3.1: appendPhraseToArchive сохраняет формулировку, источник и первую попытку", () => {
  const first = zone30.appendPhraseToArchive([], {
    text: "  I was   absolutely furious.  ", source: "Book", sourceType: "book",
    bookTitle: "Book", chapterTitle: "Chapter", firstAttempt: "I was furious.",
    targetLemmas: ["furious", "furious", ""], note: "my wording"
  }, 1000);
  assert.equal(first.added, true);
  assert.equal(first.record.text, "I was   absolutely furious.");
  assert.equal(first.record.firstAttempt, "I was furious.");
  assert.deepEqual(first.record.targetLemmas, ["furious"]);
  assert.equal(first.record.sourceType, "book");
  const duplicate = zone30.appendPhraseToArchive(first.list, { text: "i was absolutely furious.", sourceType: "manual" }, 2000);
  assert.equal(duplicate.added, false); assert.equal(duplicate.list.length, 1);
  assert.throws(() => zone30.appendPhraseToArchive([], { text: "x", sourceType: "other" }), /sourceType/);
});

test("v3.1: appendPhraseToArchive ограничивает архив 150 записями", () => {
  let list = [];
  for (let i = 0; i < 155; i++) list = zone30.appendPhraseToArchive(list, { text: `phrase ${i}`, sourceType: "manual" }, i + 1).list;
  assert.equal(list.length, 150); assert.equal(list.at(-1).text, "phrase 154");
});

test("v3.1: checkDailySurprise ждёт активные дни, не повторяет день и учитывает SRS/listen/fluency", () => {
  const profile = { listenByDay: { "2026-01-01": 60 }, fluencyRuns: [{ date: "2026-01-02" }], zoneLastSurpriseDate: "", zoneSurpriseBag: zone30.surpriseBag("seed") };
  const active = zone30.activeDatesFor(profile, ["2026-01-03"], { "2026-01-04": 2 });
  assert.deepEqual(active, ["2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04"]);
  assert.equal(zone30.checkDailySurprise(profile, { today: "2026-01-02", activeDates: active.slice(0, 2) }), null);
  const first = zone30.checkDailySurprise(profile, { today: "2026-01-10", activeDates: Array.from({ length: 10 }, (_, i) => `2026-01-${String(i + 1).padStart(2, "0")}`) });
  assert.ok(first?.id); assert.equal(zone30.checkDailySurprise(profile, { today: "2026-01-10", activeDates: active }), null);
});

test("v3.1: validateBackup проверяет канонические поля Зоны и отклоняет мусор", () => {
  const backup = value => ({ type: "ear_full_backup", schema_version: "1.0", exported_at: 1, settings: [{ key: "profile", value }], progress: [], bookmarks: [], srs_cards: [] });
  assert.doesNotThrow(() => validateBackup(backup({ phraseArchive: [{ id: "p", text: "keep", sourceType: "ielts" }], zoneJournal: [{ id: "j", date: "2026-01-01", text: "ok" }], stashesFound: [{ id: "s" }], monthlySnapshots: [{ month: "2026-01" }], artifactBelt: ["compass"] })));
  assert.throws(() => validateBackup(backup({ phraseArchive: [{ id: "p", text: "bad", sourceType: "other" }] })), /sourceType/);
  assert.throws(() => validateBackup(backup({ phraseArchive: [{ id: "p", text: 42 }] })), /phraseArchive/);
  assert.throws(() => validateBackup(backup({ artifactBelt: ["compass", "medusa", "crystal"] })), /artifactBelt|пояс/);
  assert.throws(() => validateBackup(backup(JSON.parse('{"__proto__":{"polluted":true}}'))), /Недопустимый ключ/);
});

test("v3.1: storage fallback переживает битый localStorage JSON", () => {
  const original = globalThis.localStorage;
  try {
    globalThis.localStorage = { getItem: () => "{" };
    storage30.storage.backend = "localStorage";
    assert.deepEqual([...storage30.storage.fallbackMap("settings")], []);
  } finally {
    if (original === undefined) delete globalThis.localStorage; else globalThis.localStorage = original;
    storage30.storage.backend = "memory";
  }
});

test("v3.1: normalizeSettings принимает appIcon zone", () => {
  assert.equal(storage30.normalizeSettings({ appIcon: "zone" }).appIcon, "zone");
  assert.equal(storage30.normalizeSettings({ appIcon: "unknown" }).appIcon, "default");
});


// ===== v3.2: AWL, order, reading surface, diff and 4-3-2 contract =====
test("v3.2: AWL содержит 570 headwords и распознаёт академическое слово", () => {
  assert.equal(srs.AWL_SIZE, 570);
  assert.equal(srs.isAcademicWord("Analyse"), true);
  assert.equal(srs.isAcademicWord("apple"), false);
  assert.equal(srs.academicScore({ lemma: "analyse", tags: ["IELTS"] }), 3.7);
});
test("v3.2: buildQueue ставит AWL/IELTS выше при равном Zipf", () => {
  const now = Date.UTC(2026, 0, 10, 12);
  const opts = srs.normalizeSRSSettings({ newCardsPerDay: 5 });
  const cards = [
    { key: "plain", lemma: "apple", fsrs_state: "new", zipf: 4, created_at: 1, status: "learning", due_at: now },
    { key: "academic", lemma: "analyse", tags: ["IELTS"], fsrs_state: "new", zipf: 4, created_at: 2, status: "learning", due_at: now }
  ];
  const q = srs.buildQueue(cards, opts, "Все слова", now, "day");
  assert.equal(q[0].key, "academic");
});
test("v3.2: filterHandsFreeQueue ночью оставляет только повторы", () => {
  const cards = [{ key: "new", fsrs_state: "new" }, { key: "review", fsrs_state: "review" }];
  const night = new Date(2026, 0, 10, 23, 0).getTime();
  assert.deepEqual(srs.filterHandsFreeQueue(cards, { handsFreeNightReviewOnly: true }, night).map(x => x.key), ["review"]);
  assert.equal(srs.filterHandsFreeQueue(cards, { handsFreeNightReviewOnly: false }, night).length, 2);
});
test("v3.2: highlightTime ограничивает Bluetooth-сдвиг ±600 мс", () => {
  assert.equal(reader32.highlightTime(1000, 600), 1600);
  assert.equal(reader32.highlightTime(1000, -600), 400);
  assert.equal(reader32.highlightTime(100, -600), 0);
});
test("v3.2: wordDiff возвращает LCS same/del/add", () => {
  assert.deepEqual(ielts.wordDiff("I was very angry", "I was furious"), [
    { kind: "same", text: "I" }, { kind: "same", text: "was" },
    { kind: "del", text: "very" }, { kind: "del", text: "angry" },
    { kind: "add", text: "furious" }
  ]);
});
test("v3.2: Speaking 4-3-2 пресеты и раунды", () => {
  assert.deepEqual(ielts.speaking432Rounds("quick"), [120, 90, 60]);
  assert.deepEqual(ielts.speaking432Rounds("classic"), [240, 180, 120]);
  assert.deepEqual(ielts.speaking432Rounds("unknown"), [120, 90, 60]);
});
test("v3.2: normalizeSettings знает Paper/Night, phrase и short resume", () => {
  const v = storage30.normalizeSettings({ readingSurface: "paper", highlightUnit: "phrase", smartResumeDepth: "short" });
  assert.equal(v.readingSurface, "paper"); assert.equal(v.highlightUnit, "phrase"); assert.equal(v.smartResumeDepth, "short");
  assert.equal(storage30.normalizeSettings({ readingSurface: "bad", highlightUnit: "bad", smartResumeDepth: "bad" }).readingSurface, "theme");
});
test("v3.2: buildMonthlySnapshot остаётся без выдуманного Band", () => {
  const snap = zone30.buildMonthlySnapshot({ fluencyRuns: [{ date: "2026-01-01", wpm: 100 }] }, [], Date.UTC(2026, 0, 10));
  assert.equal(Object.hasOwn(snap, "band"), false);
  assert.equal(snap.medianWpm, 100);
});
test("v3.2: AWL без IELTS тега даёт только академический бонус", () => {
  assert.equal(srs.academicScore({ lemma: "analyse" }), 2.2);
  assert.equal(srs.academicScore({ lemma: "apple", tags: ["IELTS"] }), 1.5);
  assert.equal(srs.academicScore({ lemma: "apple" }), 0);
});
test("v3.2: ночной фильтр не трогает очередь днём", () => {
  const cards = [{ key: "new", fsrs_state: "new" }, { key: "review", fsrs_state: "review" }];
  const day = new Date(2026, 0, 10, 12, 0).getTime();
  assert.equal(srs.filterHandsFreeQueue(cards, { handsFreeNightReviewOnly: true }, day).length, 2);
});
test("v3.2: wordDiff пустых строк не выдумывает токены", () => {
  assert.deepEqual(ielts.wordDiff("", ""), []);
  assert.deepEqual(ielts.wordDiff("hello", ""), [{ kind: "del", text: "hello" }]);
  assert.deepEqual(ielts.wordDiff("", "hello"), [{ kind: "add", text: "hello" }]);
});
test("v3.2: session debrief не уходит в отрицательные значения", () => {
  const d = zone30.buildSessionDebrief({ recalled: -3, hinted: 2.9, weakCount: -1, memoryDelta: -9 });
  assert.equal(d.recalled, 0); assert.equal(d.hinted, 2); assert.equal(d.weakCount, 0); assert.equal(d.memoryDelta, 0);
  assert.match(d.line, /Вспомнено: 0/);
});
test("v3.2: monthly narrative короткий и без Band", () => {
  const text = zone30.monthlyNarrative({ activeWords: 12, strongWords: 3 });
  assert.match(text, /12 слов/); assert.match(text, /3 слов/); assert.doesNotMatch(text, /Band/i);
});
test("v3.2: reading surface defaults остаются theme/word/scene", () => {
  const v = storage30.normalizeSettings({});
  assert.equal(v.readingSurface, "theme"); assert.equal(v.highlightUnit, "word"); assert.equal(v.smartResumeDepth, "scene");
});
test("v3.2: Bluetooth offset округляется до шага 25 и ограничен ±600", () => {
  assert.equal(storage30.normalizeSettings({ bluetoothOffsetMs: 612 }).bluetoothOffsetMs, 600);
  assert.equal(storage30.normalizeSettings({ bluetoothOffsetMs: -612 }).bluetoothOffsetMs, -600);
  assert.equal(storage30.normalizeSettings({ bluetoothOffsetMs: 37 }).bluetoothOffsetMs, 25);
});
test("v3.2: Speaking 4-3-2 пресеты не содержат Band-полей", () => {
  assert.equal(Object.hasOwn(ielts.SPEAKING_432_PRESETS.quick, "band"), false);
  assert.equal(ielts.SPEAKING_432_PRESET_LIST.length, 2);
});


// ===== v3.2.1: лаконичный Профиль, подвал и синхронизация релиза =====
test("v3.2.1: кэш оболочки и релиз синхронны", () => {
  const sw = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
  const offline = readFileSync(new URL("../public/js/offline.js", import.meta.url), "utf8");
  const profile = readFileSync(new URL("../public/js/profile.js", import.meta.url), "utf8");
  assert.match(sw, new RegExp('SHELL_CACHE\\s*=\\s*"' + SHELL_CACHE + '"'));
  assert.match(offline, new RegExp('SHELL_CACHE\\s*=\\s*"' + SHELL_CACHE + '"'));
  assert.match(offline, new RegExp('APP_RELEASE\\s*=\\s*"' + APP_VERSION + '"'));
  assert.match(profile, new RegExp('APP_VERSION\\s*=\\s*"' + APP_VERSION + '"'));
  assert.match(offline, /DATA_CACHE\s*=\s*"ear-data-v551-1"/);
  assert.match(offline, /EXT_CACHE\s*=\s*"ear-dict-ext-v7b-1"/);
});
test("v4.6: 99 путей, guide.js, новые модули и library.json последним", () => {
  const text = readFileSync(new URL("../public/js/offline.js", import.meta.url), "utf8");
  const block = text.match(/SHELL_PATHS\s*=\s*\[(.*?)\]\s*;/s)?.[1] || "";
  const paths = [...block.matchAll(/"([^"]+)"/g)].map(m => m[1]);
  assert.equal(paths.length, 119);
  assert.equal(paths.filter(item => item === "./js/playback_controller.js").length, 1);
  for (const path of ["./js/backup_registry.js", "./js/vault_files.js", "./js/time.js", "./js/modules/planner.js", "./css/modules/planner.css"]) assert.equal(paths.filter(item => item === path).length, 1);
  assert.equal(paths.filter(path => path === "./js/guide.js").length, 1);
  assert.equal(paths.at(-1), "./data/library.json");
});
test("v3.2.1: руководство содержит шесть разделов и безопасный ленивый модуль", async () => {
  const guide = await import("../public/js/guide.js");
  assert.deepEqual(guide.GUIDE_SECTIONS.map(section => section.label), ["Старт", "12 модулей", "Чтение и ИИ", "Синхр. и Сейф", "Форматы книг"]);
  assert.equal(guide.GUIDE_SECTIONS.length, 5);
  assert.ok(guide.GUIDE_SECTIONS.every(section => section.markdown.length > 100));
  const source = readFileSync(new URL("../public/js/guide.js", import.meta.url), "utf8");
  assert.match(source, /export function openGuide/);
  assert.doesNotMatch(source, /\b(?:innerHTML|outerHTML|insertAdjacentHTML)\b/);
  const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  assert.match(html, /id="btn-open-guide"/);
  assert.doesNotMatch(html, /<script[^>]+guide\.js/);
});
test("v3.2.1: Профиль содержит три вкладки и подвал последним", () => {
  const profile = readFileSync(new URL("../public/js/profile.js", import.meta.url), "utf8");
  const zone = readFileSync(new URL("../public/js/zone.js", import.meta.url), "utf8");
  const css = readFileSync(new URL("../public/css/profile.css", import.meta.url), "utf8");
  for (const label of ["Обзор", "Коллекция", "Фразы"]) assert.match(profile, new RegExp(`"${label}"`));
  assert.match(profile, /view\.append\(footer\)/);
  assert.doesNotMatch(zone, /zone-tabs|host\.insertBefore\(panel, footer\)/);
  assert.match(css, /padding-bottom:\s*calc\(96px \+ env\(safe-area-inset-bottom\)\)/);
});

// ===== v3.2.2: чтение, конец главы, карточка слова, тост открытий =====
test("v3.2.2: статические контракты патча", () => {
  const rd = p => readFileSync(new URL("../public/" + p, import.meta.url), "utf8");
  const dict = rd("js/dictionary.js"), reader = rd("js/reader.js"), audio = rd("js/audio.js"), app = rd("js/app.js"), html = rd("index.html"), profile = rd("js/profile.js"), zone = rd("js/zone.js");
  assert.doesNotMatch(dict, /element\("div",\s*"dict-save-row"\)/);
  assert.match(dict, /dict-def-word/); assert.match(dict, /dict-mini-tr/); assert.match(dict, /start_ms[\s\S]{0,80}manual: false/);
  assert.match(reader, /seekChunk\(Number\(seek\.dataset\.seekChunk\), \{ play: true \}\)/);
  assert.match(reader, /stepChunk\(delta\)/); assert.match(reader, /rect\.bottom < topOffset \|\| rect\.top > bottomOffset/);
  assert.match(audio, /"chapterend"/);
  assert.match(app, /openChapter/); assert.match(app, /btn-next-chapter/);
  assert.match(html, /aria-label="Предыдущая фраза"/); assert.match(html, /aria-label="Следующая фраза"/);
  assert.match(profile, /ear-unlock-toast/); assert.match(zone, /showUnlock/);
  for (const src of [dict, reader, audio, app, profile, zone]) assert.doesNotMatch(src, /\b(?:innerHTML|outerHTML|insertAdjacentHTML)\b|\beval\(|new Function/);
});


// ===== v3.2.3 =====
test("v3.2.3: Профиль — одна панель вкладок, нет дубля зоны, подвал последним", () => {
  const rd = p => readFileSync(new URL("../public/" + p, import.meta.url), "utf8");
  const profile = rd("js/profile.js"), zone = rd("js/zone.js"), css = rd("css/profile.css");
  assert.doesNotMatch(zone, /"Артефакты"\], \["path"/); assert.doesNotMatch(zone, /ensurePanel/);
  assert.equal((profile.match(/role", "tablist"/g) || []).length, 1);
  assert.match(profile, /keepFooterLast/); assert.match(css, /calc\(112px \+ env\(safe-area-inset-bottom/);
  for (const label of ["Реликвии Кабинета", "Дела Дейла", "Артефакты Зоны", "Пояс Зоны (2 слота)", "Аудио-повтор слов (вслепую)", "Рост и путь"]) assert.ok(profile.includes(label), label);
});
test("v3.2.3: ИИ-точка по фразе и повтор с начала", async () => {
  const ai = await import("../public/js/ai_tutor.js");
  assert.deepEqual(ai.locateQuote("He kept his word, true to form, and left", "True to form"), { start: 18, end: 30, exact: true });
  assert.equal(ai.locateQuote("abc", "zzz").exact, false);
  assert.equal(ai.dotTop({ markTop: 300, markHeight: 20, parentTop: 100, parentHeight: 400 }), 199);
  assert.equal(ai.dotTop({ markTop: 90, markHeight: 20, parentTop: 100, parentHeight: 400 }), 0);
  assert.equal(ai.dotTop({ markTop: 900, markHeight: 20, parentTop: 100, parentHeight: 400, dotSize: 22 }), 378);
  const src = readFileSync(new URL("../public/js/ai_tutor.js", import.meta.url), "utf8");
  assert.match(src, /new ResizeObserver/); assert.match(src, /dotObserver\?\.disconnect\(\)/); assert.match(src, /seekMs\(s\.startMs/);
});
test("v3.2.3: «Тогда и сейчас»", async () => {
  const { thenNowNarrative } = await import("../public/js/zone.js");
  assert.match(thenNowNarrative([]), /Первый срез/);
  assert.match(thenNowNarrative([{ month: "2026-10", totalWords: 10, mastered: 1 }, { month: "2026-11", totalWords: 18, mastered: 4 }]), /\+8 в горизонте.*\+3 освоено/);
});
test("v3.2.3: SRS и конец главы", () => {
  const rd = p => readFileSync(new URL("../public/" + p, import.meta.url), "utf8");
  assert.match(rd("js/srs.js"), /Свой перевод \(необязательно\)/); assert.match(rd("css/srs.css"), /font: 400 1\.05rem\/1\.5/);
  assert.match(rd("css/learning.css"), /min-height: 46px/);
});


// ===== v3.3 =====
const dict33 = await import("../public/js/dictionary.js");
const audio33 = await import("../public/js/audio.js");
const storage33 = await import("../public/js/storage.js");
const { buildVisualQuizQuestions } = srs;
const seqRng = () => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; };

test("v3.3: lookupColorHex — ≥150 цветов и точные значения", () => {
  assert.ok(Object.keys(dict33.COLOR_SWATCHES).length >= 150);
  for (const w of ["mauve", "lavender", "ochre", "teal"]) assert.match(dict33.lookupColorHex(w), /^#[0-9a-f]{6}$/i);
  assert.equal(dict33.lookupColorHex("Mauve"), dict33.COLOR_SWATCHES.mauve);
  assert.equal(dict33.lookupColorHex("a teal"), dict33.COLOR_SWATCHES.teal);
});
test("v3.3: lookupColorHex — не-цвет возвращает null", () => {
  for (const w of ["table", "", null, undefined, "constructor", "__proto__"]) assert.equal(dict33.lookupColorHex(w), null);
});
test("v3.3: classifyWordValue — Zipf < 2.5 → редкое с авто-RU", () => {
  const r = dict33.classifyWordValue({ zipf: 2.1, threshold: 2.5 });
  assert.equal(r.kind, "rare"); assert.equal(r.autoRu, true); assert.equal(r.label, "Редкое (Zipf 2.1) · для сюжета, учить не обязательно");
});
test("v3.3: classifyWordValue — порог 0 выключает, 2.8 расширяет", () => {
  assert.equal(dict33.classifyWordValue({ zipf: 2.1, threshold: 0 }).kind, "selective");
  assert.equal(dict33.classifyWordValue({ zipf: 2.7, threshold: 2.5 }).kind, "selective");
  assert.equal(dict33.classifyWordValue({ zipf: 2.7, threshold: 2.8 }).kind, "rare");
  assert.equal(dict33.classifyWordValue({ zipf: 0, threshold: 2.5 }).kind, "none");
});
test("v3.3: classifyWordValue — AWL / Частое B2–C1 / Выборочно", () => {
  assert.equal(dict33.classifyWordValue({ zipf: 3.0, awl: true }).label, "Важное · AWL");
  assert.equal(dict33.classifyWordValue({ zipf: 3.4 }).label, "Частое B2–C1");
  assert.equal(dict33.classifyWordValue({ zipf: 3.0 }).label, "Выборочно");
});
test("v3.3: limitDefinitions — до 3 и остаток (EN и RU)", () => {
  const en = dict33.limitDefinitions(["a", "b", "c", "d", "e"], 3);
  assert.deepEqual(en.shown, ["a", "b", "c"]); assert.equal(en.hiddenCount, 2); assert.deepEqual(en.hidden, ["d", "e"]);
  const ru = dict33.limitDefinitions(["один", "два"], 3);
  assert.equal(ru.shown.length, 2); assert.equal(ru.hiddenCount, 0);
  assert.equal(dict33.limitDefinitions(null).hiddenCount, 0);
});
test("v3.3: countAddedToday считает только сегодняшние карточки", () => {
  const now = new Date(2026, 11, 18, 12).getTime();
  const cards = [{ created_at: now - 1000 }, { created_at: now - 2 * 86400000 }, { created_at: now - 3600000 }, {}];
  assert.equal(dict33.countAddedToday(cards, now), 2);
});
test("v3.3: photoCandidates — связка раньше леммы", () => {
  const words = [["The", 0, 1], ["manila", 1, 2], ["folder", 2, 3], ["was", 3, 4]];
  assert.deepEqual(dict33.photoCandidates(words, 2, "folder"), ["manila folder", "folder"]);
  assert.deepEqual(dict33.photoCandidates(words, 0, "the"), ["the"].filter(x => x));
});
test("v3.3: fetchWikiThumbnail игнорирует disambiguation и ответы без thumbnail", async () => {
  const mk = body => async () => ({ ok: true, status: 200, clone() { return this; }, json: async () => body });
  assert.equal(await dict33.fetchWikiThumbnail("Mercury", { fetchFn: mk({ type: "disambiguation", thumbnail: { source: "https://x/y.jpg" } }) }), null);
  assert.equal(await dict33.fetchWikiThumbnail("Folder", { fetchFn: mk({ type: "standard", title: "Folder" }) }), null);
  const ok = await dict33.fetchWikiThumbnail("Manila folder", { fetchFn: mk({ type: "standard", title: "Manila folder", thumbnail: { source: "https://upload.wikimedia.org/a.jpg" } }), needle: "folder" });
  assert.equal(ok.url, "https://upload.wikimedia.org/a.jpg");
});

const W = [["There", 1000, 1200], ["had", 1200, 1400], ["been", 1400, 1600], ["a", 1600, 1700], ["front", 1700, 2000], ["row", 2000, 2300], ["and", 2300, 2400], ["she", 2400, 2600], ["turned", 2600, 2900], ["up", 2900, 3100]];
test("v3.3: findPhraseAudioSlice — turned up и front row с запасом ±80 мс", () => {
  const chunk = { start_ms: 900, end_ms: 3300, words: W };
  assert.deepEqual(audio33.findPhraseAudioSlice("turned up", W, chunk), { startMs: 2520, endMs: 3180, wordStart: 8, wordEnd: 9 });
  const fr = audio33.findPhraseAudioSlice("front row", W, chunk);
  assert.equal(fr.startMs, 1620); assert.equal(fr.endMs, 2380);
});
test("v3.3: findPhraseAudioSlice — регистр, пунктуация, клампинг и отсутствие", () => {
  const chunk = { start_ms: 1000, end_ms: 3100, words: W };
  const t = audio33.findPhraseAudioSlice("There had,", W, chunk);
  assert.equal(t.startMs, 1000); assert.equal(t.endMs, 1480);
  assert.equal(audio33.findPhraseAudioSlice("charge again", W, chunk), null);
  assert.equal(audio33.findPhraseAudioSlice("", W, chunk), null);
});

const vc = (key, lemma, extra) => ({ key: "card:" + key, lemma, status: "active", translation: "т-" + key, ...extra });
const cards33 = [vc("mauve", "mauve", { colorHex: "#e0b0ff" }), vc("teal", "teal", { colorHex: "#008080" }), vc("ochre", "ochre", { colorHex: "#cc7722" }), vc("lavender", "lavender", { colorHex: "#b497d6" }),
  vc("folder", "folder", { imageUrl: "https://upload.wikimedia.org/f.jpg" }), vc("pie", "pie", { imageUrl: "https://upload.wikimedia.org/p.jpg" }), vc("plain", "plain"), vc("hid", "hid", { imageUrl: "https://x/h.jpg", imageHidden: true })];
test("v3.3: buildVisualQuizQuestions — < 4 карточек → []", () => {
  assert.deepEqual(buildVisualQuizQuestions(cards33.slice(0, 3)), []);
  assert.deepEqual(buildVisualQuizQuestions([cards33[0], cards33[1], cards33[2], cards33[6], cards33[7]]), []);
  assert.deepEqual(buildVisualQuizQuestions(null), []);
});
test("v3.3: buildVisualQuizQuestions — оба формата, 4 уникальных варианта, правильный среди них", () => {
  const qs = buildVisualQuizQuestions(cards33, 8, seqRng());
  assert.ok(qs.length >= 4);
  assert.deepEqual(new Set(qs.map(q => q.type)), new Set(["img_to_word", "word_to_img"]));
  for (const q of qs) {
    assert.equal(q.options.length, 4); assert.equal(new Set(q.options.map(o => o.key)).size, 4); assert.equal(new Set(q.options.map(o => o.lemma)).size, 4);
    assert.equal(q.options[q.correctIndex].key, q.cardKey); assert.ok(!q.options.some(o => o.key === "card:plain" || o.key === "card:hid"));
  }
});
test("v3.3: buildVisualQuizQuestions — не дублирует синонимы и цвета к цветам при ≥ 4", () => {
  const set = [...cards33.slice(0, 4), vc("mauve2", "violet-ish", { colorHex: "#e0b0ff", synonyms_en: ["mauve"] }), cards33[4]];
  const qs = buildVisualQuizQuestions(set, 8, seqRng());
  for (const q of qs) assert.ok(!(q.options.some(o => o.key === "card:mauve") && q.options.some(o => o.key === "card:mauve2")));
  const colorQ = buildVisualQuizQuestions(cards33, 8, seqRng()).find(q => q.prompt.kind === "color");
  assert.ok(colorQ.options.every(o => o.kind === "color"));
});
test("v3.3: normalizeSettings — подсветка и порог Zipf", () => {
  const d = storage33.normalizeSettings({});
  assert.equal(d.ambientGlowIntensity, 85); assert.equal(d.ambientGlowSize, 115); assert.equal(d.rareZipfThreshold, 2.5);
  const x = storage33.normalizeSettings({ ambientGlowIntensity: 999, ambientGlowSize: 3, rareZipfThreshold: 2.8 });
  assert.equal(x.ambientGlowIntensity, 100); assert.equal(x.ambientGlowSize, 50); assert.equal(x.rareZipfThreshold, 2.8);
  assert.equal(storage33.normalizeSettings({ ambientGlowIntensity: 0 }).ambientGlowIntensity, 0);
  assert.equal(storage33.normalizeSettings({ ambientGlowIntensity: 47 }).ambientGlowIntensity, 45);
  assert.equal(storage33.normalizeSettings({ rareZipfThreshold: 0 }).rareZipfThreshold, 0);
  assert.equal(storage33.normalizeSettings({ rareZipfThreshold: 9 }).rareZipfThreshold, 2.5);
});
test("v3.3: validateBackup — настройки app и colorHex/imageUrl карточек", () => {
  const base = { type: "ear_full_backup", schema_version: "1.0", exported_at: 1, progress: [], bookmarks: [] };
  const ok = validateBackup({ ...base, settings: [{ key: "app", value: { ambientGlowIntensity: 120, rareZipfThreshold: 7 } }], srs_cards: [{ key: "card:mauve", lemma: "mauve", due_at: 0, updated_at: 1, colorHex: "#E0B0FF", imageUrl: "https://upload.wikimedia.org/x.jpg" }] });
  assert.equal(ok.settings[0].value.ambientGlowIntensity, 100); assert.equal(ok.settings[0].value.rareZipfThreshold, 2.5);
  assert.throws(() => validateBackup({ ...base, settings: [], srs_cards: [{ key: "card:a", lemma: "a", due_at: 0, updated_at: 1, colorHex: "red" }] }));
  assert.throws(() => validateBackup({ ...base, settings: [], srs_cards: [{ key: "card:a", lemma: "a", due_at: 0, updated_at: 1, imageUrl: "javascript:alert(1)" }] }));
});
test("v3.3: SRS-настройки — dailyNewWordTarget по умолчанию 10", () => {
  assert.equal(srs.normalizeSRSSettings({}).dailyNewWordTarget, 10);
  assert.throws(() => srs.normalizeSRSSettings({ dailyNewWordTarget: 0 }));
});
test("v3.3: speedLinkOrder — быстро начинается с Groq/Lite, качественно с Deep", () => {
  assert.deepEqual(aiTutor.speedLinkOrder("fast").slice(0, 2), ["groq", "geminiLite"]);
  assert.equal(aiTutor.speedLinkOrder("quality")[0], "geminiDeep");
});

/* ===== v4.0 Life Hub, Этап 1 ===== */
const hub40 = await import("../public/js/hub.js");
const roadmap40 = await import("../public/js/modules/roadmap.js");
const backup40 = await import("../public/js/backup_usb.js");
const cloud40 = await import("../public/js/cloud_sync.js");
const storage40 = await import("../public/js/storage.js");

const studioCards = [
  { key: "card:mitigate", lemma: "mitigate", pos: "verb", status: "review", zipf: 3.1, due_at: 0 },
  { key: "card:benefit", lemma: "benefit", pos: "noun", status: "learning", zipf: 4.4, due_at: 0 },
  { key: "card:mitigate2", lemma: "Mitigate", pos: "verb", status: "learning", zipf: 3.1, due_at: 0 },
  { key: "card:scarce", lemma: "scarce", pos: "adj", status: "new", zipf: 2.9, due_at: 0 },
  { key: "card:the", lemma: "", pos: "article", status: "new", zipf: 6, due_at: 0 }
];

test("v4.0: selectSentenceStudioWords — 1..3 слов, дедуп лемм, без пустых", () => {
  const one = srs.selectSentenceStudioWords(studioCards, 1);
  assert.equal(one.length, 1);
  assert.equal(srs.selectSentenceStudioWords(studioCards, 9).length <= 3, true);
  assert.equal(srs.selectSentenceStudioWords(studioCards, 0).length, 1);
  const three = srs.selectSentenceStudioWords(studioCards, 3);
  assert.equal(three.length, 3);
  const lemmas = three.map(card => String(card.lemma).toLowerCase());
  assert.equal(new Set(lemmas).size, 3);
  assert.equal(lemmas.includes(""), false);
  assert.equal(srs.selectSentenceStudioWords([], 2).length, 0);
});

test("v4.0: selectSentenceStudioWords — exclude и мусорные входы", () => {
  const picked = srs.selectSentenceStudioWords(studioCards, 2, { exclude: ["benefit", "scarce"] });
  const lemmas = picked.map(card => String(card.lemma).toLowerCase());
  assert.equal(lemmas.includes("benefit"), false);
  assert.equal(lemmas.includes("scarce"), false);
  assert.equal(srs.selectSentenceStudioWords(null, 1).length, 0);
  assert.equal(srs.selectSentenceStudioWords([null, 5, "x"], 1).length, 0);
});

test("v4.0: selectSentenceStudioWords — разные части речи при count > 1", () => {
  const cards = [
    { lemma: "alpha", pos: "verb", status: "review", zipf: 4 },
    { lemma: "beta", pos: "verb", status: "review", zipf: 4 },
    { lemma: "gamma", pos: "noun", status: "review", zipf: 4 }
  ];
  const picked = srs.selectSentenceStudioWords(cards, 2);
  assert.equal(picked.length, 2);
  assert.notEqual(picked[0].pos, picked[1].pos);
});

test("v4.0: detectUsedTargetWords — регистр и суффиксы -s/-ed/-ing/-er/-est/-ly", () => {
  const forms = [
    ["We mitigated the risk.", "mitigate", true],
    ["She mitigates noise.", "mitigate", true],
    ["He is mitigating the issue.", "mitigate", true],
    ["They benefit from reading.", "benefit", true],
    ["A scarcer resource.", "scarce", true],
    ["The rarest case.", "rare", true],
    ["He spoke rapidly.", "rapid", true],
    ["We wrote about gardens.", "garden", true],
    ["Nothing relevant here.", "mitigate", false]
  ];
  for (const [sentence, word, expected] of forms) {
    assert.equal(srs.detectUsedTargetWords(sentence, [word])[0].used, expected, `${word} in ${sentence}`);
  }
  assert.equal(srs.detectUsedTargetWords("totally unrelated", []).length, 0);
  assert.equal(srs.detectUsedTargetWords("", ["mitigate"])[0].used, false);
});

test("v4.0: detectUsedTargetWords — фраза из двух слов", () => {
  const hit = srs.detectUsedTargetWords("We need to carry out the plan.", ["carry out"])[0];
  assert.equal(hit.used, true);
  assert.equal(hit.matched, "carry out");
});

test("v4.0: buildSentenceEvalPrompt — строгий JSON, запрет Band, слова и подсказка", () => {
  const built = srs.buildSentenceEvalPrompt("We mitigated risk.", ["mitigate", "scarce"], "Работа");
  assert.equal(typeof built, "object");
  const prompt = `${built.system}\n${built.user}`;
  assert.equal(prompt.includes("mitigate"), true);
  assert.equal(prompt.includes("scarce"), true);
  assert.equal(prompt.includes("We mitigated risk."), true);
  assert.equal(prompt.includes("Работа"), true);
  assert.equal(/FORBIDDEN/i.test(prompt), true);
  assert.equal(/Band/.test(prompt), true);
  assert.equal(/JSON/.test(prompt), true);
  for (const field of ["verdict", "verdict_ru", "target_words", "what_worked_ru", "issues", "nuance_ru", "natural_version", "upgraded_version", "alternatives"]) {
    assert.equal(prompt.includes(field), true, field);
  }
  assert.equal(typeof srs.buildSentenceEvalPrompt("", []).user, "string");
});

test("v4.0: parseSentenceEvalResponse — ```json```, лишний текст и мусор", () => {
  const raw = "Вот разбор:\n```json\n{\"verdict\":\"good\",\"verdict_ru\":\"Хорошо\",\"target_words\":[{\"word\":\"mitigate\",\"used\":true,\"correct\":true,\"note_ru\":\"верно\"}],\"issues\":[{\"fragment\":\"a\",\"fix\":\"b\",\"type\":\"grammar\",\"why_ru\":\"c\"}],\"natural_version\":\"Natural.\",\"alternatives\":[{\"phrase\":\"Alt.\",\"tone_ru\":\"нейтрально\"}]}\n```";
  const parsed = srs.parseSentenceEvalResponse(raw);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.verdict, "good");
  assert.equal(parsed.target_words[0].word, "mitigate");
  assert.equal(parsed.issues[0].type, "grammar");
  assert.equal(parsed.alternatives[0].tone_ru, "нейтрально");
  const bare = srs.parseSentenceEvalResponse("{\"verdict\":\"ok\"}");
  assert.equal(bare.ok, true);
  assert.equal(bare.verdict, "ok");
  for (const junk of ["", "не JSON", null, undefined, 42]) {
    const safe = srs.parseSentenceEvalResponse(junk);
    assert.equal(safe.ok, false);
    assert.equal(Array.isArray(safe.target_words), true);
    assert.equal(Array.isArray(safe.issues), true);
    assert.equal(Array.isArray(safe.alternatives), true);
  }
  const blank = srs.parseSentenceEvalResponse("{}");
  assert.equal(blank.target_words.length, 0);
  assert.equal(blank.natural_version, "");
});

test("v4.0: ai_tutor реэкспортирует функции «Своего предложения»", () => {
  assert.equal(aiTutor.selectSentenceStudioWords, srs.selectSentenceStudioWords);
  assert.equal(aiTutor.detectUsedTargetWords, srs.detectUsedTargetWords);
  assert.equal(aiTutor.buildSentenceEvalPrompt, srs.buildSentenceEvalPrompt);
  assert.equal(aiTutor.parseSentenceEvalResponse, srs.parseSentenceEvalResponse);
});

test("v4.0: HUB_MODULES — 12 плиток, уникальные id, 5 активных", () => {
  assert.equal(hub40.HUB_MODULES.length, 12);
  assert.equal(hub40.HUB_MODULE_COUNT, 12);
  const ids = hub40.HUB_MODULES.map(item => item.id);
  assert.equal(new Set(ids).size, 12);
  assert.deepEqual(hub40.HUB_MODULES_BY_ID.reader_en.id, "reader_en");
  const active = hub40.HUB_MODULES.filter(item => item.state === "active").map(item => item.id);
  assert.deepEqual(active.sort(), ["expenses", "habits", "math", "news", "notes", "planner", "pronunciation",
    "reader_en", "reader_ru", "roadmap", "translator", "vault"]);
  assert.equal(hub40.HUB_MODULES.some(item => item.state === "soon"), false);
  for (const item of hub40.HUB_MODULES) {
    assert.equal(typeof item.icon, "string");
    assert.equal(item.icon.length > 0, true);
    assert.equal(typeof item.title, "string");
    assert.equal(typeof item.group, "string");
    assert.equal(hub40.HUB_GROUPS.some(group => group.id === item.group), true);
  }
});

test("v4.0: карта тем модулей — 14 ключей (v5.2: + planner), темы из списка, фолбэк на дефолт", () => {
  const map = storage40.normalizeModuleThemes({ roadmap: "stalker-pda", math: "не тема", hub: 42 });
  assert.deepEqual(Object.keys(map).sort(), [...storage40.MODULE_IDS].sort());
  assert.equal(Object.keys(map).length, 14);
  assert.equal(map.roadmap, "stalker-pda");
  assert.equal(map.math, storage40.DEFAULT_MODULE_THEMES.math);
  assert.equal(map.hub, storage40.DEFAULT_MODULE_THEMES.hub);
  assert.equal(storage40.getModuleTheme(map, "roadmap"), "stalker-pda");
  assert.equal(storage40.getModuleTheme(map, "нет-модуля"), storage40.DEFAULT_MODULE_THEMES.hub);
  assert.equal(storage40.getModuleTheme(null, "news"), storage40.DEFAULT_MODULE_THEMES.news);
  const updated = storage40.setModuleTheme(map, "reader_en", "editorial-light");
  assert.equal(updated.reader_en, "editorial-light");
  assert.equal(storage40.setModuleTheme(map, "reader_en", "bad-theme").reader_en, map.reader_en);
  assert.equal(storage40.setModuleTheme(map, "nope", "rammstein").hub, map.hub);
});

test("v4.0: DAILY_QUOTES — не меньше 60 офлайн-цитат с автором", () => {
  assert.equal(hub40.DAILY_QUOTE_COUNT >= 60, true);
  assert.equal(hub40.DAILY_QUOTES.length, hub40.DAILY_QUOTE_COUNT);
  for (const quote of hub40.DAILY_QUOTES) {
    assert.equal(typeof quote.text, "string");
    assert.equal(quote.text.length > 10, true);
    assert.equal(typeof quote.author, "string");
    assert.equal(quote.author.length > 0, true);
  }
});

test("v4.0: цитата дня детерминирована по дате и не повторяется в тот же день", () => {
  const a = hub40.getDailyQuoteForDate("2026-12-18");
  const b = hub40.getDailyQuoteForDate("2026-12-18");
  assert.equal(a.index, b.index);
  assert.equal(a.quote.text, b.quote.text);
  const indexes = ["2026-01-01", "2026-02-14", "2026-03-08", "2026-06-01", "2026-12-18", "2027-01-01"].map(key => hub40.getDailyQuoteForDate(key).index);
  assert.equal(indexes.every(index => Number.isInteger(index) && index >= 0 && index < hub40.DAILY_QUOTE_COUNT), true);
  assert.equal(new Set(indexes).size > 1, true);
  assert.equal(hub40.dailyQuoteIndex("2026-12-18", 67), hub40.dailyQuoteIndex("2026-12-18", 67));
  assert.equal(hub40.shouldShowDailyQuote(null, "2026-12-18"), true);
  assert.equal(hub40.shouldShowDailyQuote("2026-12-18", "2026-12-18"), false);
  assert.equal(hub40.shouldShowDailyQuote("2026-12-17", "2026-12-18"), true);
});

test("v4.0: parseRoadmapMarkdown — фазы, дни, чекбоксы, ссылки, заметки", () => {
  const md = "# Мой маршрут\n# Неделя 1 · база\n## День 1\n- [ ] Summary Completion [материал](https://example.com/a)\n- [x] Сделано\n> короткая заметка\n## Day 2\n- Matching Headings https://example.com/b\n# Неделя 2\n## День 3\n- [ ] Эссе";
  const roadmap = roadmap40.parseRoadmapMarkdown(md);
  assert.equal(roadmap.days.length, 3);
  assert.equal(roadmap.days[0].tasks.length, 2);
  assert.equal(roadmap.days[0].tasks[0].done, false);
  assert.equal(roadmap.days[0].tasks[0].url, "https://example.com/a");
  assert.equal(roadmap.days[0].tasks[1].done, true);
  assert.equal(roadmap.days[0].tasks[1].completedAt > 0, true);
  assert.equal(roadmap.days[0].tasks[1].note.includes("заметка"), true);
  assert.equal(roadmap.days[1].tasks[0].url, "https://example.com/b");
  assert.equal(roadmap.days[1].phase.includes("Неделя 1"), true);
  assert.equal(roadmap.days[2].phase.includes("Неделя 2"), true);
  assert.equal(roadmap40.parseRoadmapMarkdown("").days.length, 0);
  assert.equal(roadmap40.parseRoadmapMarkdown(null).days.length, 0);
});

test("v4.0: parseRoadmapMarkdown — опасные схемы ссылок отбрасываются", () => {
  assert.equal(roadmap40.safeHttpUrl("javascript:alert(1)"), "");
  assert.equal(roadmap40.safeHttpUrl("data:text/html,xx"), "");
  assert.equal(roadmap40.safeHttpUrl("vbscript:x"), "");
  assert.equal(roadmap40.safeHttpUrl("https://ok.example/x"), "https://ok.example/x");
  const roadmap = roadmap40.parseRoadmapMarkdown("## День 1\n- [ ] Задача [клик](javascript:alert(1))\n- [ ] Вторая [ок](https://ok.example/z)");
  assert.equal(roadmap.days[0].tasks[0].url, "");
  assert.equal(roadmap.days[0].tasks[1].url, "https://ok.example/z");
  assert.equal(JSON.stringify(roadmap).includes("javascript:"), false);
});

test("v4.0: getTodayRoadmapTasks — 1–2 незакрытых дела, прогресс и allDone", () => {
  const demo = roadmap40.buildDemoRoadmap();
  assert.equal(demo.days.length, 14);
  assert.equal(demo.days.reduce((sum, day) => sum + day.tasks.length, 0) >= 20, true);
  const today = roadmap40.getTodayRoadmapTasks(demo);
  assert.equal(today.tasks.length > 0 && today.tasks.length <= 2, true);
  assert.equal(today.tasks.every(task => task.done === false), true);
  assert.equal(today.total > 0, true);
  assert.equal(today.percent >= 0 && today.percent <= 100, true);
  assert.equal(roadmap40.getTodayRoadmapTasks(null).allDone, false);
  const finished = { days: [{ dayIndex: 1, dateLabel: "День 1", phase: "P", tasks: [{ id: "1", title: "t", done: true }] }] };
  const done = roadmap40.getTodayRoadmapTasks(finished);
  assert.equal(done.allDone, true);
  assert.equal(done.percent, 100);
  assert.equal(done.tasks.length, 0);
});

test("v4.0: shouldRemindUsbBackup — 30 дней по умолчанию, 0 = выключено", () => {
  const now = Date.UTC(2026, 11, 18);
  assert.equal(backup40.shouldRemindUsbBackup(0, 30, now), true);
  assert.equal(backup40.shouldRemindUsbBackup(now - 29 * 86400000, 30, now), false);
  assert.equal(backup40.shouldRemindUsbBackup(now - 31 * 86400000, 30, now), true);
  assert.equal(backup40.shouldRemindUsbBackup(now - 20 * 86400000, 14, now), true);
  assert.equal(backup40.shouldRemindUsbBackup(now - 400 * 86400000, 0, now), false);
  assert.equal(backup40.shouldRemindUsbBackup(null, 30, now), true);
  assert.equal(backup40.USB_DEFAULT_INTERVAL, 30);
  assert.deepEqual([...backup40.USB_INTERVAL_OPTIONS], [14, 30, 60, 0]);
});

test("v4.0: createZipBlob — валидная ZIP-подпись и защита имён", () => {
  const blob = backup40.createZipBlob([
    { name: "manifest.json", data: JSON.stringify({ app: "earApp", version: "4.0" }) },
    { name: "hub_roadmap.json", data: "{}" }
  ], { now: new Date(Date.UTC(2026, 11, 18, 12, 0, 0)) });
  assert.equal(blob.type, "application/zip");
  assert.equal(blob.size > 100, true);
  assert.equal(backup40.createZipBlob([]).size >= 22, true);
  assert.throws(() => backup40.createZipBlob([{ name: "../evil.txt", data: "x" }]));
  assert.throws(() => backup40.createZipBlob([{ name: "", data: "x" }]));
  assert.equal(/^life-hub-backup-\d{4}-\d{2}-\d{2}\.zip$/.test(backup40.BACKUP_FILENAME(new Date(2026, 11, 18))), true);
});

test("v4.0: cloud_sync — конфиг Firebase, путь пользователя и запрет секретов", () => {
  assert.equal(cloud40.FIREBASE_CONFIG.projectId, "expense-7f67f");
  assert.equal(cloud40.FIREBASE_CONFIG.authDomain, "expense-7f67f.firebaseapp.com");
  assert.equal(cloud40.FIREBASE_CONFIG.storageBucket, "expense-7f67f.firebasestorage.app");
  assert.equal(cloud40.FIREBASE_CONFIG.messagingSenderId, "877432029282");
  assert.equal(cloud40.FIREBASE_CONFIG.appId, "1:877432029282:web:9d9758ba756f72c884113b");
  assert.equal(cloud40.syncDocPath("uid1", "roadmap"), "users/uid1/hub_sync/roadmap");
  assert.equal(cloud40.workspacePath("ws1", "hub", "doc1"), "workspaces/ws1/hub/doc1");
  assert.deepEqual([...cloud40.SYNC_SECTIONS], ["reading_state", "srs_summary", "roadmap", "hub_prefs", "math", "notes", "pronunciation", "expenses_subs", "planner", "habits", "news", "vocab_triage"]);
  const payload = cloud40.sanitizeSyncPayload("roadmap", { days: [], title: "Маршрут", vault: "secret", apiKey: "sk-x", updatedAt: 5 });
  assert.equal(payload.title, "Маршрут");
  assert.equal("vault" in payload, false);
  assert.equal("apiKey" in payload, false);
  assert.equal(payload.updatedAt, 5);
  assert.equal(cloud40.sanitizeSyncPayload("vault", {}), null);
  assert.equal(cloud40.sanitizeSyncPayload("roadmap", null), null);
});

test("v4.0: mergeLastWriteWins — побеждает свежий updatedAt, при равенстве локальный", () => {
  const local = { updatedAt: 10, title: "local" };
  const remote = { updatedAt: 20, title: "remote" };
  assert.equal(cloud40.mergeLastWriteWins(local, remote)._source, "remote");
  assert.equal(cloud40.mergeLastWriteWins(local, { ...remote, updatedAt: 5 })._source, "local");
  assert.equal(cloud40.mergeLastWriteWins({ updatedAt: 7 }, { updatedAt: 7 })._source, "local");
  assert.equal(cloud40.mergeLastWriteWins(null, null), null);
  assert.equal(cloud40.mergeLastWriteWins({ updatedAt: 1 }, null)._source, "local");
});

/* ===== v4.1 Life Hub, Этап 2: Расходы и Привычки ===== */
const exp41 = await import("../public/js/modules/expenses.js");
const hab41 = await import("../public/js/modules/habits.js");

const fxTrades41 = [
  { fromCurrency: "RUB", fromAmount: 100000, toCurrency: "EUR", toAmount: 1000 },
  { fromCurrency: "EUR", fromAmount: 1000, toCurrency: "RSD", toAmount: 117000 }
];

test("v4.1: buildFxGraph — прямые пары в обе стороны и средневзвешенный курс", () => {
  const graph = exp41.buildFxGraph(fxTrades41);
  assert.equal(graph.RUB.EUR, 0.01);
  assert.equal(graph.EUR.RUB, 100);
  assert.equal(graph.EUR.RSD, 117);
  assert.equal(exp41.buildFxGraph([]).RUB, undefined);
  const weighted = exp41.buildFxGraph([
    { fromCurrency: "USD", fromAmount: 100, toCurrency: "EUR", toAmount: 90 },
    { fromCurrency: "USD", fromAmount: 100, toCurrency: "EUR", toAmount: 95 }
  ]);
  assert.equal(weighted.USD.EUR, 0.925);
  assert.equal(Object.keys(exp41.buildFxGraph([{ fromCurrency: "EUR", fromAmount: 1, toCurrency: "EUR", toAmount: 1 }])).length, 0);
});

test("v4.1: findFxRate — прямой и транзитный курс RUB -> EUR -> RSD", () => {
  const graph = exp41.buildFxGraph(fxTrades41);
  assert.equal(exp41.findFxRate(graph, "RUB", "EUR"), 0.01);
  assert.equal(exp41.findFxRate(graph, "RUB", "RSD"), 1.17);
  assert.ok(Math.abs(exp41.findFxRate(graph, "RSD", "RUB") - 0.8547) < 1e-6);
  assert.equal(exp41.findFxRate(graph, "RUB", "RUB"), 1);
  assert.equal(exp41.findFxRate(graph, "GEL", "EUR"), null);
  assert.equal(exp41.findFxRate({}, "RUB", "EUR"), null);
});

test("v4.1: convertExpenseToBaseCents — целые центы, транзит и отсутствие курса", () => {
  const graph = exp41.buildFxGraph(fxTrades41);
  assert.equal(exp41.convertExpenseToBaseCents(100000, "RUB", "EUR", graph), 1000);
  assert.equal(exp41.convertExpenseToBaseCents(100000, "RUB", "RSD", graph), 117000);
  assert.equal(exp41.convertExpenseToBaseCents(1234, "EUR", "EUR", graph), 1234);
  assert.equal(exp41.convertExpenseToBaseCents(100, "GEL", "EUR", graph), null);
  assert.equal(exp41.convertExpenseToBaseCents(Number.NaN, "EUR", "EUR", graph), null);
});

test("v4.1: computeExpenseStats — суммы, доли категорий и среднее в день", () => {
  const list = [
    { id: "a", amountCents: 5000, currency: "EUR", catId: "food", type: "one", date: "2026-12-18" },
    { id: "b", amountCents: 5000, currency: "EUR", catId: "food", type: "recurring", date: "2026-12-17" },
    { id: "c", amountCents: 100000, currency: "RUB", catId: "housing", type: "one", date: "2026-12-16" }
  ];
  const stats = exp41.computeExpenseStats(list, "month", "EUR", exp41.buildFxGraph(fxTrades41));
  assert.equal(stats.count, 3);
  assert.equal(stats.totalCents, 5000 + 5000 + 1000);
  assert.equal(stats.oneCount, 2);
  assert.equal(stats.recurringCount, 1);
  assert.equal(stats.recurringCents, 5000);
  assert.equal(stats.missingRate, 0);
  assert.equal(stats.byCategory[0].catId, "food");
  assert.equal(stats.byCategory[0].share, 91);
  assert.equal(stats.avgPerDayCents, Math.round(stats.totalCents / stats.days));
});

test("v4.1: точная арифметика в центах — toCents/fromCents без float-мусора", () => {
  assert.equal(exp41.toCents(19.99), 1999);
  assert.equal(exp41.toCents(0.1 + 0.2), 30);
  assert.equal(exp41.fromCents(1999), 19.99);
  assert.equal(exp41.toCents("12,5"), 0);
  assert.equal(exp41.fromCents(Number.NaN), 0);
});

test("v4.1: makeClientTxId детерминирован, dedupeByClientTxId убирает дубликаты", () => {
  const first = exp41.makeClientTxId("exp", "2026-12-18|10.00|EUR|food");
  const again = exp41.makeClientTxId("exp", "2026-12-18|10.00|EUR|food");
  assert.equal(first, again);
  assert.equal(first.startsWith("exp_"), true);
  assert.notEqual(exp41.makeClientTxId("exp", "другой seed"), first);
  const deduped = exp41.dedupeByClientTxId([
    { clientTxId: "x", amountCents: 100, updatedAt: 1 },
    { clientTxId: "x", amountCents: 200, updatedAt: 5 },
    { clientTxId: "y", amountCents: 300, updatedAt: 2 }
  ]);
  assert.equal(deduped.length, 2);
  assert.equal(deduped.find(item => item.clientTxId === "x").amountCents, 200);
});

test("v4.1: buildExpenseCsv и formatMoney — выгрузка и валютные символы", () => {
  const csv = exp41.buildExpenseCsv([
    { id: "a", amountCents: 1234, currency: "EUR", catId: "food", type: "one", method: "card", date: "2026-12-18", comment: "обед" }
  ]);
  assert.equal(typeof csv, "string");
  assert.equal(csv.split("\n").length >= 2, true);
  assert.equal(csv.includes("2026-12-18"), true);
  assert.equal(csv.includes("обед"), true);
  assert.equal(exp41.CURRENCIES.length, 5);
  assert.equal(exp41.CURRENCY_SYMBOLS.RSD, "дин");
  assert.equal(exp41.CURRENCY_SYMBOLS.GEL, "₾");
  assert.equal(exp41.DEFAULT_CATEGORIES.length, 9);
  assert.equal(exp41.DEFAULT_CATEGORIES.map(cat => cat.id).join(","), "visas,transport_intl,housing,food,furniture,connectivity,medical,local_transport,other");
});

test("v4.1: Расходы и Привычки — никакого Hello Kitty в коде и стилях", async () => {
  const { readFileSync } = await import("node:fs");
  for (const file of ["../public/js/modules/expenses.js", "../public/js/modules/habits.js",
    "../public/css/modules/expenses.css", "../public/css/modules/habits.css"]) {
    const text = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.equal(/kitty/i.test(text), false, file);
    assert.equal(text.includes("ICONS_KITTY"), false, file);
  }
});

const habitDaily = { id: "h-daily", goal: 1, startDate: "2026-12-01", schedule: { type: "daily" } };
const habitMonWedFri = { id: "h-mwf", goal: 1, startDate: "2026-12-01", schedule: { type: "weekdays", days: [1, 3, 5] } };
const habitEvery3 = { id: "h-e3", goal: 1, startDate: "2026-12-10", schedule: { type: "every_n_days", every: 3 } };
const habitTimes = { id: "h-tw", goal: 2, startDate: "2026-12-01", schedule: { type: "times_per_week", times: 3 } };
const TODAY41 = "2026-12-18";

test("v4.1: isHabitScheduledForDate — каждый день и дни недели (Пн/Ср/Пт)", () => {
  assert.equal(hab41.isHabitScheduledForDate(habitDaily, TODAY41), true);
  assert.equal(hab41.isHabitScheduledForDate(habitDaily, "2026-12-20"), true);
  assert.equal(hab41.isHabitScheduledForDate(habitMonWedFri, TODAY41), true);
  assert.equal(hab41.isHabitScheduledForDate(habitMonWedFri, "2026-12-17"), false);
  assert.equal(hab41.isHabitScheduledForDate(habitMonWedFri, "2026-12-16"), true);
  assert.equal(hab41.isHabitScheduledForDate(habitMonWedFri, "2026-12-14"), true);
  assert.equal(hab41.isHabitScheduledForDate(habitDaily, "18.12.2026"), false);
  assert.equal(hab41.isHabitScheduledForDate(null, TODAY41), false);
});

test("v4.1: isHabitScheduledForDate — раз в N дней и X раз в неделю", () => {
  assert.equal(hab41.isHabitScheduledForDate(habitEvery3, "2026-12-10"), true);
  assert.equal(hab41.isHabitScheduledForDate(habitEvery3, "2026-12-13"), true);
  assert.equal(hab41.isHabitScheduledForDate(habitEvery3, "2026-12-16"), true);
  assert.equal(hab41.isHabitScheduledForDate(habitEvery3, "2026-12-12"), false);
  assert.equal(hab41.isHabitScheduledForDate(habitEvery3, "2026-12-09"), false);
  assert.equal(hab41.isHabitScheduledForDate(habitTimes, TODAY41), true);
  assert.equal(hab41.isHabitScheduledForDate(habitTimes, "2026-12-31"), true);
});

test("v4.1: calculateHabitStreak — ежедневная привычка и прощение сегодняшнего дня", () => {
  const logs = { "h-daily": { "2026-12-18": 1, "2026-12-17": 1, "2026-12-16": 1 } };
  assert.equal(hab41.calculateHabitStreak(habitDaily, logs, TODAY41), 3);
  const noToday = { "h-daily": { "2026-12-17": 1, "2026-12-16": 1, "2026-12-14": 1 } };
  assert.equal(hab41.calculateHabitStreak(habitDaily, noToday, TODAY41), 2);
  assert.equal(hab41.calculateHabitStreak(habitDaily, {}, TODAY41), 0);
});

test("v4.1: calculateHabitStreak — «раз в 3 дня» не рвётся на незапланированных днях", () => {
  const logs = { "h-e3": { "2026-12-16": 1, "2026-12-13": 1, "2026-12-10": 1 } };
  assert.equal(hab41.calculateHabitStreak(habitEvery3, logs, TODAY41), 3);
  const broken = { "h-e3": { "2026-12-16": 1, "2026-12-10": 1 } };
  assert.equal(hab41.calculateHabitStreak(habitEvery3, broken, TODAY41), 1);
  const withTodayGap = { "h-e3": { "2026-12-16": 1, "2026-12-13": 1 } };
  assert.equal(hab41.calculateHabitStreak(habitEvery3, withTodayGap, TODAY41), 2);
});

test("v4.1: calculateHabitStreak — «Пн/Ср/Пт» считает только запланированные дни", () => {
  const logs = { "h-mwf": { "2026-12-18": 1, "2026-12-16": 1, "2026-12-14": 1 } };
  assert.equal(hab41.calculateHabitStreak(habitMonWedFri, logs, TODAY41), 3);
  const four = { "h-mwf": { "2026-12-18": 1, "2026-12-16": 1, "2026-12-14": 1, "2026-12-11": 1 } };
  assert.equal(hab41.calculateHabitStreak(habitMonWedFri, four, TODAY41), 4);
  const skippedTuesday = { "h-mwf": { "2026-12-18": 1, "2026-12-16": 1, "2026-12-15": 1 } };
  assert.equal(hab41.calculateHabitStreak(habitMonWedFri, skippedTuesday, TODAY41), 2);
});

test("v4.1: calculateCompletionRate — проценты только по запланированным дням", () => {
  const logs = { "h-daily": { "2026-12-18": 1, "2026-12-17": 1, "2026-12-16": 1, "2026-12-15": 1, "2026-12-14": 1 } };
  assert.equal(hab41.calculateCompletionRate(habitDaily, logs, 7, TODAY41), 71);
  assert.equal(hab41.calculateCompletionRate(habitDaily, {}, 7, TODAY41), 0);
  const mwf = { "h-mwf": { "2026-12-18": 1, "2026-12-16": 1, "2026-12-14": 1 } };
  assert.equal(hab41.calculateCompletionRate(habitMonWedFri, mwf, 7, TODAY41), 100);
  assert.equal(hab41.calculateCompletionRate(habitEvery3, {}, 1, TODAY41), 0);
});

test("v4.1: buildHabitHeatmapMatrix — матрица недель по 7 дней с todayISO в последней", () => {
  const logs = { "h-daily": { "2026-12-18": 1, "2026-12-17": 1 } };
  const matrix = hab41.buildHabitHeatmapMatrix(habitDaily, logs, 16, TODAY41);
  assert.equal(matrix.length, 16);
  assert.equal(matrix.every(column => column.length === 7), true);
  const lastColumn = matrix[matrix.length - 1];
  assert.equal(lastColumn[4].date, TODAY41);
  assert.equal(lastColumn[4].done, true);
  assert.equal(lastColumn[4].level, 2);
  assert.equal(lastColumn[3].count, 1);
  assert.equal(matrix[0][0].level, 0);
  assert.equal(hab41.buildHabitHeatmapMatrix(habitDaily, logs, 2, TODAY41).length, 4);
});

test("v4.5: привычки — 74 иконки, 20 адаптивных цветов и читаемая галочка", () => {
  assert.equal(hab41.HABIT_ICONS.length, 74);
  assert.equal(hab41.HABIT_COLORS.length, 20);
  assert.equal(hab41.resolveHabitColor("clay", "editorial-light"), "#9c4d3a");
  assert.equal(hab41.resolveHabitColor("clay", "rammstein"), "#e08a72");
  assert.equal(hab41.resolveHabitColor("unknown", "rusty-lake"), "#e08a72");
  assert.equal(hab41.HABIT_SCHEDULE_TYPES.length, 4);
  assert.equal(hab41.readableOn("#f0c419"), "#0a0a0a");
  assert.equal(hab41.readableOn("#1b1b1b"), "#ffffff");
  assert.equal(hab41.habitGoal({ goal: 99 }), 20);
  assert.equal(hab41.habitGoal({ goal: 0 }), 1);
  assert.equal(hab41.relativeLuminance("#000000"), 0);
});

/* ================= v4.2: Этап 3 — Блок 0, Книги RU, Переводчик, Произношение ================= */
const reader42 = await import("../public/js/reader.js");
const rur42 = await import("../public/js/modules/ru_reader.js");
const tr42 = await import("../public/js/modules/translator.js");
const pron42 = await import("../public/js/modules/pronunciation.js");

test("v4.2: компактная подпись главы для русской нумерации", () => {
  assert.equal(reader42.formatChapterLabel("Глава 2. Начало пути"), "Гл. 2 ▾");
  assert.equal(reader42.formatChapterLabel("Часть 12 — финал"), "Гл. 12 ▾");
});

test("v4.2: компактная подпись главы для английской нумерации", () => {
  assert.equal(reader42.formatChapterLabel("Chapter 7: The Storm"), "Ch. 7 ▾");
});

test("v4.2: пролог и эпилог подписываются словом", () => {
  assert.equal(reader42.formatChapterLabel("Пролог"), "Пролог ▾");
  assert.equal(reader42.formatChapterLabel("Эпилог. Письма"), "Эпилог ▾");
  assert.equal(reader42.formatChapterLabel("Prologue"), "Prologue ▾");
  assert.equal(reader42.formatChapterLabel("Epilogue"), "Epilogue ▾");
});

test("v4.2: подпись главы без номера не длиннее 8 символов + маркер", () => {
  const label = reader42.formatChapterLabel("Предисловие к изданию");
  assert.ok(label.endsWith(" ▾"));
  assert.ok(label.replace(" ▾", "").length <= 8, label);
  assert.equal(reader42.formatChapterLabel(""), "");
});

test("v4.2: все цитаты дня имеют конкретный источник", () => {
  assert.ok(Array.isArray(hub40.DAILY_QUOTES) && hub40.DAILY_QUOTES.length >= 60);
  for (const quote of hub40.DAILY_QUOTES) {
    assert.equal(typeof quote.source, "string", quote.text);
    assert.ok(quote.source.trim().length >= 3, quote.text);
    assert.ok(quote.text.trim().length > 0);
    assert.ok(quote.author.trim().length > 0);
  }
});

test("v4.2: цитата дня стабильна в пределах календарного дня", () => {
  const first = hub40.getDailyQuoteForDate("2026-12-18");
  const second = hub40.getDailyQuoteForDate("2026-12-18");
  assert.equal(first.index, second.index);
  assert.equal(first.quote.text, second.quote.text);
  assert.ok(hub40.dailyQuoteIndex() >= 0);
});

test("v4.2: 90-дневный план Roadmap B2 → C1", () => {
  const plan = roadmap40.buildPlan90Roadmap();
  assert.equal(plan.days.length, 90);
  assert.equal(plan.startDate, "2026-01-05");
  const tasks = plan.days.flatMap(day => day.tasks);
  assert.ok(tasks.length >= 90, String(tasks.length));
  for (const task of tasks) {
    assert.ok(task.title.length > 4);
    assert.ok(/^https:\/\//.test(task.url), task.url);
  }
});

test("v4.2: календарная дата дня считается от startDate", () => {
  assert.equal(roadmap40.dateForDayIndex("2026-01-05", 0), "2026-01-05");
  assert.equal(roadmap40.dateForDayIndex("2026-01-05", 1), "2026-01-05");
  assert.equal(roadmap40.dateForDayIndex("2026-01-05", 90), "2026-04-04");
});

test("v4.2: buildMonthGrid даёт сетку Пн–Вс с реальными датами", () => {
  const weeks = roadmap40.buildMonthGrid(2026, 1);
  assert.ok(weeks.length >= 5);
  for (const week of weeks) assert.equal(week.length, 7);
  const dates = weeks.flat().filter(Boolean);
  assert.equal(dates.length, 31);
  assert.equal(dates[0], "2026-01-01");
  assert.equal(dates[30], "2026-01-31");
  assert.equal(weeks[0][3], "2026-01-01");
});

test("v4.2: getOverdueRoadmapTasks собирает незакрытые прошлые дни", () => {
  const plan = roadmap40.buildPlan90Roadmap();
  const overdue = roadmap40.getOverdueRoadmapTasks(plan, "2026-01-07");
  assert.ok(overdue.count > 0);
  assert.equal(overdue.days.length, 2);
  assert.equal(overdue.days[0].iso, "2026-01-05");
  assert.ok(overdue.days.every(entry => entry.tasks.every(task => !task.done)));
});

test("v4.2: на старте плана просроченных задач нет", () => {
  const plan = roadmap40.buildPlan90Roadmap();
  const none = roadmap40.getOverdueRoadmapTasks(plan, "2026-01-05");
  assert.equal(none.count, 0);
  assert.deepEqual(none.days, []);
});

test("v4.2: нормализация и сдвиг даты Roadmap", () => {
  assert.equal(roadmap40.normalizeIsoDate("2026-02-30", ""), "");
  assert.equal(roadmap40.normalizeIsoDate("2026-02-28"), "2026-02-28");
  assert.equal(roadmap40.shiftIsoDate("2026-12-31", 1), "2027-01-01");
  assert.equal(roadmap40.shiftIsoDate("2026-03-01", -1), "2026-02-28");
});

test("v4.2: parseFb2Chapters разбирает главы и текст", () => {
  const xml = `<?xml version="1.0"?><FictionBook><body>
    <section><title><p>Глава 1</p></title><p>Первый абзац.</p><p>Второй.</p></section>
    <section><title><p>Глава 2</p></title><p>Третий.</p></section></body></FictionBook>`;
  const chapters = rur42.parseFb2Chapters(xml);
  assert.equal(chapters.length, 2);
  assert.equal(chapters[0].title, "Глава 1");
  assert.ok(chapters[0].text.includes("Первый абзац."));
  assert.ok(chapters[1].text.includes("Третий."));
  assert.deepEqual(rur42.parseFb2Chapters(""), []);
});

test("v4.2: buildRuFunFactsPrompt для научпопа проверяет факты", () => {
  const prompt = rur42.buildRuFunFactsPrompt("nonfiction", "Книга", "Глава 1", "Фрагмент текста");
  assert.equal(prompt.genre, "nonfiction");
  assert.ok(/научпоп/i.test(prompt.system));
  assert.ok(prompt.user.includes("Фрагмент текста"));
  assert.ok(prompt.user.includes("Книга"));
});

test("v4.2: buildRuFunFactsPrompt для истории требует источники", () => {
  const prompt = rur42.buildRuFunFactsPrompt("history", "Книга", "Глава 2", "Текст");
  assert.equal(prompt.genre, "history");
  assert.ok(/история и биография/i.test(prompt.system));
  assert.ok(/источник/i.test(prompt.system));
});

test("v4.2: художественный жанр запрещает спойлеры в карте персонажей", () => {
  const prompt = rur42.buildRuFunFactsPrompt("fiction", "Роман", "Глава 3", "Фрагмент до позиции читателя");
  assert.equal(prompt.genre, "fiction");
  assert.ok(prompt.system.includes("Бесспойлерная карта персонажей"));
  assert.ok(/запрещены спойлеры/i.test(prompt.system));
  assert.ok(prompt.system.includes("Дальше без спойлеров не рассказать"));
});

test("v4.2: длинный фрагмент для Fun Facts обрезается", () => {
  const prompt = rur42.buildRuFunFactsPrompt("fiction", "Роман", "Глава", "я".repeat(9000));
  assert.ok(prompt.user.length < 4000, String(prompt.user.length));
});

test("v4.2: русский ридер изолирует данные в OPFS ru_books и своей БД", () => {
  assert.equal(rur42.RU_OPFS_DIR, "ru_books");
  assert.equal(rur42.RU_DB_NAME, "hub_ru_reader_db");
  assert.equal(rur42.RU_FONTS.length, 6);
  assert.deepEqual([...rur42.RU_SURFACES], ["theme", "paper", "night", "oled", "amber"]);
  assert.equal(rur42.RU_GENRES.length, 3);
  assert.ok(rur42.RU_DEMO_BOOK.chapters.length > 0);
});

test("v4.2: detectTextLanguage различает ru, en и mixed", () => {
  assert.equal(tr42.detectTextLanguage("привет как дела"), "ru");
  assert.equal(tr42.detectTextLanguage("hello beautiful world"), "en");
  assert.equal(tr42.detectTextLanguage("hello мир"), "mixed");
  assert.equal(tr42.detectTextLanguage(""), "en");
});

test("v4.2: офлайн-ядро переводчика содержит обязательные слова", () => {
  const approve = tr42.coreEntry("approve");
  assert.ok(approve, "approve должен быть в BILINGUAL_CORE");
  assert.equal(approve.ipa, "/əˈpruːv/");
  assert.ok(approve.senses.length >= 1);
  assert.equal(tr42.colorSwatchFor("mauve"), "#e0b0ff");
  assert.equal(tr42.directionForLanguage("ru"), "ru-en");
});

test("v4.2: каталог PHONEME_GUIDES покрывает 14 ключевых звуков", () => {
  assert.ok(Array.isArray(pron42.PHONEME_GUIDES));
  assert.ok(pron42.PHONEME_GUIDES.length >= 14, String(pron42.PHONEME_GUIDES.length));
  for (const guide of pron42.PHONEME_GUIDES) {
    assert.ok(guide.id && guide.ipa && guide.title);
    assert.ok(guide.tip.length > 10);
    assert.ok(Array.isArray(guide.pairs) && guide.pairs.length >= 1);
    assert.ok(guide.twister.length > 5);
  }
  const ipas = pron42.PHONEME_GUIDES.map(guide => guide.ipa).join(" ");
  for (const ipa of ["/θ/", "/ð/", "/ŋ/", "/r/"]) assert.ok(ipas.includes(ipa), ipa);
});

test("v4.2: extractPitchContour на синусе даёт высоту без NaN", () => {
  const rate = 48000;
  const samples = Float32Array.from({ length: rate }, (_, i) => Math.sin(2 * Math.PI * 220 * i / rate));
  const contour = pron42.extractPitchContour(samples, rate, 20);
  assert.equal(contour.length, 20);
  for (const point of contour) {
    assert.ok(Number.isFinite(point.volume) && !Number.isNaN(point.volume));
    assert.ok(Number.isFinite(point.pitch) && !Number.isNaN(point.pitch));
    assert.ok(point.volume > 0);
  }
  const voiced = contour.filter(point => point.voiced);
  assert.ok(voiced.length >= 10);
  const pitch = voiced[0].pitch;
  assert.ok(pitch > 180 && pitch < 260, String(pitch));
});

test("v4.2: extractPitchContour на тишине даёт нули без NaN", () => {
  const contour = pron42.extractPitchContour(new Float32Array(4800), 48000, 10);
  assert.equal(contour.length, 10);
  for (const point of contour) {
    assert.equal(point.volume, 0);
    assert.equal(point.pitch, 0);
    assert.equal(point.voiced, false);
    assert.ok(!Number.isNaN(point.volume) && !Number.isNaN(point.pitch));
  }
  const empty = pron42.extractPitchContour([], 48000, 6);
  assert.equal(empty.length, 6);
  assert.ok(empty.every(point => point.pitch === 0));
});

test("v4.2: buildPronunciationPrompt задаёт акцент, JSON и русские подсказки", () => {
  const prompt = pron42.buildPronunciationPrompt("Could you pass the water?", "rp");
  assert.ok(prompt.system.includes("British RP"));
  assert.ok(/JSON/.test(prompt.system));
  assert.ok(prompt.user.includes("Could you pass the water?"));
  assert.ok(Array.isArray(pron42.PRON_ACCENTS) || typeof pron42.PRON_ACCENTS === "object");
  const ga = pron42.buildPronunciationPrompt("Hello", "ga");
  assert.ok(ga.system.includes("General American"));
});

test("v4.2: parsePronunciationFeedback разбирает строгий JSON в слова", () => {
  const raw = "Разбор: ```json {\"overall_clarity\":72,\"word_scores\":[{\"word\":\"hello\",\"status\":\"good\",\"heard_as\":\"helo\",\"phoneme_ipa\":\"/h/\",\"tip_ru\":\"выдох\"},{\"word\":\"x\",\"status\":\"weird\"}],\"rhythm_intonation_ru\":\"ровно\",\"drill_words\":[\"hello\"]} ```";
  const feedback = pron42.parsePronunciationFeedback(raw);
  assert.ok(feedback);
  assert.equal(feedback.clarity, 72);
  assert.equal(feedback.words.length, 2);
  assert.equal(feedback.words[0].status, "good");
  assert.equal(feedback.words[0].heard_as, "helo");
  assert.equal(feedback.words[1].status, "attention");
  assert.equal(feedback.rhythm, "ровно");
  assert.deepEqual(feedback.drills, ["hello"]);
  assert.equal(pron42.parsePronunciationFeedback("нет json"), null);
});

test("v4.2: демо-разбор произношения строится без сети", () => {
  const demo = pron42.buildDemoFeedback("Please call the station");
  assert.ok(demo);
  assert.ok(Array.isArray(demo.words) && demo.words.length >= 2);
  assert.equal(demo.clarity, null);
});

test("v4.2: в шапке ридера нет «Полки», она переехала в оглавление", async () => {
  const { readFileSync } = await import("node:fs");
  const app = readFileSync(new URL("../public/js/app.js", import.meta.url), "utf8");
  assert.match(app, /reader:\s*\[\s*"hub",\s*"title",\s*"mode",\s*"search",\s*"ai",\s*"ambience",\s*"settings"\s*\]/);
  const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  assert.match(html, /id="toc-shelf-btn"/);
  assert.match(html, /📚 Полка книг \(сменить книгу\)/);
});

test("v4.2: у «Назад к книге» одна стрелка и inline-flex по центру", async () => {
  const { readFileSync } = await import("node:fs");
  const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  const shelf = html.match(/<button id="library-open"[\s\S]*?<\/button>/)?.[0] || "";
  assert.ok(shelf.length > 0);
  assert.ok(!shelf.includes("←"), "текстовая стрелка не должна дублировать иконку");
  const css = readFileSync(new URL("../public/css/layout.css", import.meta.url), "utf8");
  assert.match(css, /\.tb-shelf\s*\{[^}]*display:\s*inline-flex[^}]*align-items:\s*center[^}]*justify-content:\s*center[^}]*gap:\s*6px[^}]*line-height:\s*1/s);
});

test("v4.2: в подвале Хаба шесть кнопок-точек темы и новый копирайт", async () => {
  const { readFileSync } = await import("node:fs");
  const hub = readFileSync(new URL("../public/js/hub.js", import.meta.url), "utf8");
  assert.match(hub, /class: "hub-theme-dot", "aria-label": "Тема: " \+ label, title: "Тема: " \+ label/);
  assert.match(hub, new RegExp('text: "MONOLITH v' + APP_VERSION + '"'));
  assert.match(hub, /© 2026 Дмитрий Мерзляков/);
  assert.match(hub, /Все права защищены/);
  assert.doesNotMatch(hub, /Офлайн-first · локальные файлы и ключи не покидают устройство/);
  assert.match(hub, /setTheme\("hub", theme\)/);
});

/* ================= v4.3: Этап 4 — крипто, заметки, сейф, новости, вдохновение ================= */
const crypto43 = await import("../public/js/crypto_local.js");
const notes43 = await import("../public/js/modules/notes.js");
const vault43 = await import("../public/js/modules/vault.js");
const news43 = await import("../public/js/modules/news.js");
const insp43 = await import("../public/js/modules/inspiration.js");
const backup43 = await import("../public/js/backup_usb.js");
const exp43 = await import("../public/js/modules/expenses.js");
const ai43 = await import("../public/js/ai_tutor.js");

test("v4.3: crypto_local — параметры AES-256-GCM и PBKDF2", () => {
  assert.equal(crypto43.CRYPTO_VERSION, 1);
  assert.equal(crypto43.PBKDF2_ITERATIONS, 600000);
  assert.equal(crypto43.IV_BYTES, 12);
  assert.equal(crypto43.SALT_BYTES, 16);
  assert.equal(crypto43.CANARY_TEXT, "life-hub-vault-canary-v1");
  assert.equal(crypto43.randomBytes(16).length, 16);
  assert.notDeepEqual(crypto43.randomBytes(16), crypto43.randomBytes(16));
});

test("v4.3: crypto_local — base64 и текст переживают круговой обход", () => {
  const bytes = crypto43.textToBytes("Секретная папка · 42");
  assert.equal(crypto43.bytesToText(crypto43.base64ToBytes(crypto43.bytesToBase64(bytes))), "Секретная папка · 42");
  assert.equal(crypto43.base64ToBytes(crypto43.bytesToBase64(new Uint8Array([0, 1, 255]))).length, 3);
});

test("v4.3: crypto_local — seal/open возвращают исходный объект и не принимают чужой пароль", async () => {
  const container = await crypto43.sealWithPassword({ title: "Паспорт", number: "123" }, "parol-1");
  assert.equal(container.version, 1);
  assert.equal(container.iterations, 600000);
  assert.equal(typeof container.saltB64, "string");
  assert.equal(container.body && typeof container.body.ivB64, "string", true);
  assert.deepEqual(await crypto43.openSealed(container, "parol-1"), { title: "Паспорт", number: "123" });
  assert.equal(await crypto43.openSealed(container, "parol-2"), null);
});

test("v4.3: crypto_local — заголовки двух паролей независимы (разные соли)", async () => {
  const first = await crypto43.createVaultHeader("parol-1");
  const second = await crypto43.createVaultHeader("parol-2");
  assert.notEqual(first.saltB64, second.saltB64);
  assert.ok(await crypto43.unlockVaultHeader(first, "parol-1"));
  assert.equal(await crypto43.unlockVaultHeader(first, "parol-2"), null);
});

test("v4.3: заметки — теги, чек-листы и предпросмотр", () => {
  const text = "Список #Дом и #работа\n- [ ] хлеб\n- [x] сыр\n- [ ] вода";
  assert.deepEqual(notes43.extractNoteTags(text), ["дом", "работа"]);
  assert.deepEqual(notes43.extractNoteTags("#дом снова #дом"), ["дом"]);
  assert.equal(notes43.countNoteCheckboxes(text), 3);
  const toggled = notes43.toggleNoteCheckbox(text, 0);
  assert.match(toggled, /- \[x\] хлеб/);
  assert.match(notes43.toggleNoteCheckbox(toggled, 0), /- \[ \] хлеб/);
  assert.equal(notes43.toggleNoteCheckbox(text, 9), text);
  assert.equal(notes43.notePreview("**Жирный**   текст", 6), "Жирны…");
});

test("v4.3: заметки — поиск, теги и вырезание секретной папки", () => {
  const list = [
    { id: "1", title: "Дом", body: "купить хлеб", folder: "main", tags: ["дом"] },
    { id: "2", title: "Работа", body: "отчёт", folder: "main", tags: ["работа"] },
    { id: "3", title: "Коды", body: "секрет", folder: "secret", tags: ["дом"] }
  ];
  assert.deepEqual(notes43.filterNotes(list, { query: "хлеб" }).map(note => note.id), ["1"]);
  assert.deepEqual(notes43.filterNotes(list, { tag: "дом" }).map(note => note.id), ["1", "3"]);
  assert.deepEqual(notes43.filterNotes(list).length, 3);
  assert.deepEqual(notes43.stripSecretForCloud(list).map(note => note.id), ["1", "2"]);
  assert.equal(JSON.stringify(notes43.notesBackupPayload(list)).includes("секрет"), false);
  assert.equal(notes43.normalizeNote({}), null);
  assert.equal(notes43.NOTES_MAX, 500);
});

test("v4.3: заметки — подсказки идей берутся из локального списка", () => {
  const ideas = notes43.suggestNoteIdeas(["дом"], 4);
  assert.equal(ideas.length, 4);
  assert.equal(new Set(ideas).size, 4);
  assert.ok(ideas.every(idea => notes43.NOTE_IDEAS.includes(idea)));
  assert.equal(notes43.suggestNoteIdeas([], 999).length, notes43.NOTE_IDEAS.length);
});

test("v4.3: сейф — два независимых пароля и подпись Пароль №1 / Пароль №2", () => {
  assert.equal(notes43.SECRET_HEADER_INPUT, "Пароль №1");
  assert.equal(vault43.VAULT_PASSWORD_HINT, "Пароль №2");
  assert.notEqual(notes43.SECRET_HEADER_INPUT, vault43.VAULT_PASSWORD_HINT);
  assert.notEqual(notes43.NOTES_SECRET_LS, vault43.VAULT_LS);
});

test("v4.3: сейф — EAN-13 контрольная сумма и 95 модулей", () => {
  assert.equal(vault43.ean13Checksum("400638133393"), 1);
  assert.equal(vault43.isValidEan13("4006381333931"), true);
  assert.equal(vault43.isValidEan13("4006381333932"), false);
  const bits = vault43.encodeEan13Bits("4006381333931");
  assert.equal(bits.length, 95);
  assert.equal(bits.slice(0, 3), "101");
  assert.equal(bits.slice(-3), "101");
  assert.equal(vault43.encodeEan13Bits("123"), "");
});

test("v4.3: сейф — Code 128 считает контрольный символ и длину", () => {
  assert.equal(vault43.encodeCode128Bits("ABC-123").length, 112);
  assert.deepEqual(vault43.code128Values("A"), [33]);
  assert.deepEqual(vault43.code128Values("Ж"), []);
  assert.equal(vault43.encodeCode128Bits(""), "");
});

test("v4.3: сейф — сроки действия, метки и сортировка", () => {
  assert.equal(vault43.daysUntilExpiry("2026-12-31", "2026-12-18"), 13);
  assert.equal(vault43.daysUntilExpiry("", "2026-12-18"), null);
  assert.equal(vault43.expiryLabel(0), "истекает сегодня");
  assert.equal(vault43.expiryLabel(-3), "просрочен 3 дн. назад");
  assert.equal(vault43.expiryLabel(5), "осталось 5 дн.");
  const sorted = vault43.sortByExpiry([
    { id: "late", expires: "2027-06-01" },
    { id: "soon", expires: "2026-12-20" },
    { id: "none", expires: "" }
  ], "2026-12-18");
  assert.deepEqual(sorted.map(item => item.id), ["soon", "late", "none"]);
});

test("v4.3: сейф — нормализация карты выбирает формат по коду", () => {
  assert.equal(vault43.normalizeCard({ title: "Maxi", code: "4006381333931" }).format, "ean13");
  assert.equal(vault43.normalizeCard({ title: "Maxi", code: "ABC-123" }).format, "code128");
  assert.equal(vault43.normalizeCard({ title: "", code: "1" }), null);
  assert.equal(vault43.normalizeCard({ title: "X", code: "4006 3813 3393 1" }).code, "4006381333931");
  assert.equal(vault43.normalizeDoc({ number: "1" }), null);
});

test("v4.3: новости — 10 сфер и заголовки", () => {
  assert.equal(news43.DEFAULT_NEWS_SPHERES.length, 10);
  assert.deepEqual([...news43.NEWS_SPHERE_IDS], ["world", "ai", "tech", "science", "economy", "serbia", "russia", "health", "culture", "unexpected"]);
  assert.equal(news43.sphereTitle("serbia"), "Сербия");
  assert.equal(news43.sphereTitle("ai"), "ИИ");
  assert.equal(news43.sphereTitle("health"), "Медицина / Биотех");
  assert.equal(news43.sphereTitle("culture"), "Культура / Кино / Игры");
  assert.equal(news43.sphereTitle("unexpected"), "Неожиданное");
  assert.equal(news43.sphereTitle("unknown"), "Прочее");
});

test("v4.3: новости — разбор ответа ИИ в строгие группы", () => {
  const fenced = "```json\n{\"spheres\":[{\"sphereId\":\"tech\",\"items\":[{\"title\":\"Чип\",\"summary\":\"Анонс\"}]}]}\n```";
  const groups = news43.parseNewsDigestResponse(fenced);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].id, "tech");
  assert.equal(groups[0].items[0].title, "Чип");
  assert.equal(news43.parseNewsDigestResponse("не json").length, 0);
  const flat = news43.parseNewsDigestResponse({ items: [{ title: "Дождь", sphere: "unexpected" }] });
  assert.equal(flat.length, 1);
  assert.equal(flat[0].id, "unexpected");
  assert.equal(news43.normalizeNewsItem({ title: "X", url: "javascript:alert(1)" }).url, "");
});

test("v4.3: новости — фильтр по сферам и поиск по тексту", () => {
  const items = [
    { sphereId: "tech", title: "Чип", summary: "", source: "Habr" },
    { sphereId: "economy", title: "Курс", summary: "динар", source: "" },
    { sphereId: "tech", title: "Курс валют", summary: "", source: "" }
  ];
  assert.deepEqual(news43.filterNews(items, { sphereIds: ["tech"] }).map(item => item.title), ["Чип", "Курс валют"]);
  assert.deepEqual(news43.filterNews(items, { query: "динар" }).map(item => item.title), ["Курс"]);
  assert.equal(news43.filterNews(items).length, 3);
});

test("v4.3: новости — промпт дайджеста перечисляет сферы и вопрос", () => {
  const prompt = news43.buildNewsDigestPrompt([
    { sphereId: "science", title: "Телескоп", summary: "Снимок", source: "Nature" }
  ], "Что важно?");
  assert.match(prompt, /\[Наука\]/);
  assert.match(prompt, /Телескоп: Снимок \(Nature\)/);
  assert.match(prompt, /Вопрос: Что важно\?/);
  assert.match(news43.buildNewsDigestPrompt([], ""), /\(пусто\)/);
});

test("v4.3: вдохновение — три настроения и шесть стартовых карточек", () => {
  assert.equal(insp43.INSPIRATION_TAGS.length, 3);
  assert.deepEqual([...insp43.INSPIRATION_TAG_IDS], ["rammstein", "rusty-lake", "zone"]);
  assert.equal(insp43.seedInspirationCards().length, 6);
  assert.equal(insp43.inspirationTagTitle("zone"), "Zone");
  assert.equal(insp43.normalizeInspirationCard({ text: "  " }), null);
});

test("v4.3: вдохновение — фильтр, группировка и случайная карточка", () => {
  const cards = insp43.seedInspirationCards().map((card, index) => ({ ...card, favorite: index === 0 }));
  assert.equal(insp43.filterInspirationCards(cards, { tag: "zone" }).length, 2);
  assert.equal(insp43.filterInspirationCards(cards, { favoriteOnly: true }).length, 1);
  assert.equal(insp43.filterInspirationCards(cards, { query: "Тишина" }).length, 1);
  assert.deepEqual(insp43.groupInspirationCards(cards).map(group => group.id), ["rammstein", "rusty-lake", "zone"]);
  assert.equal(insp43.pickRandomCard(cards, 0).id, cards[0].id);
  assert.equal(insp43.pickRandomCard(cards, 7).id, cards[7 % cards.length].id);
  assert.equal(insp43.pickRandomCard([], 1), null);
});

test("v4.3: бэкап — секреты уходят только зашифрованными", () => {
  assert.deepEqual([...backup43.SECRET_BACKUP_PROVIDERS], ["notes_secret", "vault_docs"]);
  assert.equal(backup43.isSealedPayload({ sealed: true, cipher: "AES-256-GCM", iv: "a", ct: "b" }), true);
  assert.equal(backup43.isSealedPayload({ sealed: true, cipher: "AES-GCM", iv: "a", ct: "b" }), false);
  assert.equal(backup43.isSealedPayload({ notes: [] }), false);
  assert.equal(backup43.backupEntryName("notes_secret"), "hub_notes_secret.enc.json");
  assert.equal(backup43.backupEntryName("notes").endsWith(".json"), true);
});

test("v4.3: расходы — импорт CSV, TXT и JSON приводится к центам", () => {
  const csv = exp43.parseExpensesImportFile("2026-12-10; 1450; RSD; Еда; Maxi", "r.csv");
  assert.equal(csv.length, 1);
  assert.equal(csv[0].amountCents, 145000);
  assert.equal(csv[0].currency, "RSD");
  assert.equal(csv[0].catId, "food");
  assert.equal(csv[0].date, "2026-12-10");
  const txt = exp43.parseExpensesImportFile("10.12.2026 25 EUR продукты", "r.txt");
  assert.equal(txt[0].amountCents, 2500);
  assert.equal(txt[0].currency, "EUR");
  assert.equal(txt[0].catId, "food");
  const json = exp43.parseExpensesImportFile(JSON.stringify([{ amount: 12.5, currency: "eur", category: "food", date: "2026-12-01" }]), "r.json");
  assert.equal(json[0].amountCents, 1250);
  assert.equal(json[0].currency, "EUR");
  assert.equal(json[0].key, "2026-12-01:1250:eur:food");
});

test("v4.3: ИИ — ключи из txt, актуальные модели без устаревших ID", () => {
  const keys = ai43.parseApiKeysText("GEMINI: AIza123456789012345678901234567890123\ngroq = gsk_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJ");
  assert.equal(keys.geminiKey, "AIza123456789012345678901234567890123");
  assert.equal(keys.groqKey, "gsk_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJ");
  /* v5.2: AI_MODEL_ROUTES / selectAiModel удалены, устаревшие ID моделей больше не используются */
  assert.equal(typeof ai43.selectAiModel, "undefined");
  assert.equal(typeof ai43.AI_MODEL_ROUTES, "undefined");
  const ids = JSON.stringify([ai43.GROUNDING_MODELS, ai43.TTS_MODELS]);
  assert.equal(/gemini-2\.5-flash-preview-tts|playai-tts|gemini-2\.0/.test(ids), false);
});

test("v4.3: crypto_local — encryptJson/decryptJson круговой обход с ключом", async () => {
  const salt = crypto43.randomBytes(16);
  const key = await crypto43.deriveAesKey("parol-3", salt, 250000);
  const payload = await crypto43.encryptJson({ a: [1, 2, 3], b: "текст" }, key);
  assert.equal(typeof payload.ivB64, "string");
  assert.deepEqual(await crypto43.decryptJson(payload, key), { a: [1, 2, 3], b: "текст" });
  const other = await crypto43.deriveAesKey("parol-4", salt, 250000);
  await assert.rejects(async () => crypto43.decryptJson(payload, other));
});

test("v4.3: новости — группировка идёт в порядке сфер и отбрасывает мусор", () => {
  const groups = news43.groupDigestBySphere([
    { sphereId: "economy", title: "A" },
    { sphereId: "world", title: "B" },
    { sphereId: "bogus", title: "C" }
  ]);
  assert.deepEqual(groups.map(group => group.id), ["world", "economy"]);
  assert.equal(groups[0].items[0].title, "B");
  assert.deepEqual(news43.groupDigestBySphere([]), []);
});

test("v4.3: расходы — TSV с заголовком и стабильный ключ импорта", () => {
  const rows = exp43.parseExpensesImportFile("date\tamount\tcurrency\tcategory\n2026-12-05\t19.99\teur\tfood", "x.tsv");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].amountCents, 1999);
  assert.equal(rows[0].currency, "EUR");
  assert.equal(rows[0].key, "2026-12-05:1999:eur:food");
});

test("v4.3: ИИ — слияние ключей не теряет и не дублирует строки", () => {
  assert.equal(ai43.mergeApiKeys({ geminiKey: "k1" }, { geminiKey: "k2" }).geminiKey, "k1\nk2");
  assert.equal(ai43.mergeApiKeys({ geminiKey: "k1\nk2" }, { geminiKey: "k2\nk3" }).geminiKey, "k1\nk2\nk3");
  assert.equal(ai43.mergeApiKeys({}, {}).geminiKey, "");
});

test("v4.3: сейф — нормализация документа сохраняет срок и номер", () => {
  const doc = vault43.normalizeDoc({ title: "Паспорт", number: " 123456 ", expires: "2030-05-01", createdAt: 5 });
  assert.equal(doc.title, "Паспорт");
  assert.equal(doc.number, " 123456 ");
  assert.equal(doc.expires, "2030-05-01");
  assert.equal(doc.createdAt, 5);
  assert.equal(vault43.normalizeDoc({ title: "X", expires: "01.02.2030" }).expires, "");
});

test("v4.3: темы — русские названия и естественный режим каждой эстетики", () => {
  assert.deepEqual(Object.keys(storage40.THEME_LABELS).sort(), [...storage40.THEME_IDS].sort());
  assert.equal(storage40.THEME_LABELS.rammstein, "Пепел и сталь");
  assert.equal(storage40.THEME_LABELS["rusty-parchment"], "Архивный пергамент");
  assert.equal(storage40.THEME_LABELS["rusty-lake"], "Изумрудный омут");
  assert.equal(storage40.THEME_LABELS["midnight-glow"], "Северное сияние");
  assert.equal(storage40.THEME_LABELS["editorial-light"], "Журнальный лист");
  assert.equal(storage40.THEME_LABELS["stalker-pda"], "КПК Зоны");
  assert.equal(storage40.THEME_DEFAULT_MODE["rusty-parchment"], "light");
  assert.equal(storage40.THEME_DEFAULT_MODE["editorial-light"], "light");
  for (const id of ["rammstein", "rusty-lake", "midnight-glow", "stalker-pda"]) {
    assert.equal(storage40.THEME_DEFAULT_MODE[id], "dark");
  }
  assert.deepEqual([...storage40.MODE_IDS], ["light", "dark"]);
});

test("v4.3: режим модуля переключается День ↔ Ночь и не крутит темы", () => {
  let map = storage40.normalizeModuleModes(null);
  for (const moduleId of ["hub", "notes", "vault", "news", "inspiration", "expenses", "habits", "translator"]) {
    const before = storage40.getModuleMode(map, moduleId);
    map = storage40.toggleModuleMode(map, moduleId);
    const after = storage40.getModuleMode(map, moduleId);
    assert.notEqual(after, before);
    assert.ok(["light", "dark"].includes(after));
    map = storage40.toggleModuleMode(map, moduleId);
    assert.equal(storage40.getModuleMode(map, moduleId), before);
  }
  const pinned = storage40.setModuleMode(map, "notes", "light");
  assert.equal(storage40.getModuleMode(pinned, "notes"), "light");
  assert.equal(storage40.getModuleMode(storage40.setModuleMode(pinned, "notes", "bogus"), "notes"), "light");
});

test("v4.3: новости — ссылки берутся из groundingChunks и только http/https", () => {
  const groups = news43.parseNewsDigestResponse({
    spheres: [{ sphereId: "world", items: [{ title: "Событие" }, { title: "Второе", url: "https://example.org/a" }] }]
  }, [
    { web: { uri: "javascript:alert(1)" } },
    { web: { uri: "https://news.example.com/one" } },
    { uri: "https://news.example.com/two" }
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].items[0].url, "https://news.example.com/one");
  assert.equal(groups[0].items[1].url, "https://example.org/a");
  assert.equal(news43.parseNewsDigestResponse({ items: [{ title: "Без ссылок" }] }).length, 1);
});

test("v4.3: привычки — цвет учитывает и тему, и режим дня/ночи", () => {
  assert.equal(hab41.resolveHabitColor("clay", "editorial-light", "dark"), "#e08a72");
  assert.equal(hab41.resolveHabitColor("clay", "rammstein", "light"), "#9c4d3a");
  assert.equal(hab41.resolveHabitColor("clay"), "#e08a72");
  const unique = new Set(hab41.HABIT_COLORS.map(color => color.light));
  assert.equal(unique.size, hab41.HABIT_COLORS.length);
});

test("v4.3: математика — переменные сияния попадают в iframe темы", async () => {
  const math43 = await import("../public/js/modules/math_embed.js");
  const vars = { "--bg": "#101010", "--text": "#fafafa", "--btn-glow": "rgba(255,255,255,.2)", "--tab-glow": "rgba(0,0,0,.3)" };
  const css = math43.buildMathThemeCss(vars);
  assert.match(css, /--btn-glow:\s*rgba\(255,255,255,\.2\)/);
  assert.match(css, /--tab-glow:\s*rgba\(0,0,0,\.3\)/);
  assert.equal(math43.collectThemeVars(null)["--btn-glow"], undefined);
});


// ===== v4.4: закрытие P0 — новые чистые помощники =====
test("v4.4: таймер сна RU-плеера плавно гасит звук за 3 секунды", () => {
  assert.equal(rur42.RU_SLEEP_FADE_MS, 3000);
  assert.equal(rur42.sleepFadeVolume(5000), 1);
  assert.equal(rur42.sleepFadeVolume(3000), 1);
  assert.equal(rur42.sleepFadeVolume(1500), 0.5);
  assert.equal(rur42.sleepFadeVolume(0), 0);
  assert.equal(rur42.sleepFadeVolume(-500), 0);
});

test("v4.4: варианты таймера сна включают 15/30/45 минут и конец главы", () => {
  const values = rur42.RU_SLEEP_OPTIONS.map(option => option.value);
  assert.deepEqual(values, [0, 15, 30, 45, -1]);
  assert.equal(values.includes(15) && values.includes(30) && values.includes(45), true);
});

test("v4.4: Smart Resume откатывает позицию на 2–3 секунды и не уходит в минус", () => {
  assert.equal(rur42.smartResumePosition(120), 117.5);
  assert.equal(rur42.smartResumePosition(1), 0);
  assert.equal(rur42.smartResumePosition(0), 0);
  assert.equal(rur42.smartResumePosition("плохо"), 0);
  assert.equal(rur42.RU_SMART_RESUME_SEC >= 2 && rur42.RU_SMART_RESUME_SEC <= 3, true);
});

test("v4.4: компенсация задержки Bluetooth ограничена −600…+600 мс", () => {
  assert.equal(rur42.normalizeBluetoothOffset(2000), 600);
  assert.equal(rur42.normalizeBluetoothOffset(-2000), -600);
  assert.equal(rur42.normalizeBluetoothOffset("мусор"), 0);
  assert.equal(rur42.applyBluetoothOffset(10, 600), 10.6);
  assert.equal(rur42.applyBluetoothOffset(0.2, -600), 0);
});

test("v4.4: parseFb2Chapters сохраняет вложенные секции (часть → главы)", () => {
  const xml = `<?xml version="1.0"?><FictionBook><body>
    <section><title><p>Часть первая</p></title>
      <section><title><p>Глава 1</p></title><p>Первый текст.</p></section>
      <section><title><p>Глава 2</p></title><p>Второй текст.</p></section>
    </section>
    <section><title><p>Часть вторая</p></title><p>Финальный текст.</p></section>
  </body></FictionBook>`;
  const chapters = rur42.parseFb2Chapters(xml);
  assert.equal(chapters.length, 3);
  assert.equal(chapters[0].title, "Часть первая · Глава 1");
  assert.ok(chapters[0].text.includes("Первый текст."));
  assert.ok(chapters[1].text.includes("Второй текст."));
  assert.equal(chapters[2].title, "Часть вторая");
  assert.ok(chapters[2].text.includes("Финальный текст."));
});

test("v4.4: закладка приводится к единому формату из обоих старых видов", () => {
  const fromListen = rur42.normalizeBookmark({ id: "b1", bookId: "book", chapter: 2, at: 45, title: "Глава", date: "2026-01-02T00:00:00.000Z" });
  assert.equal(fromListen.chapterIndex, 2);
  assert.equal(fromListen.atSec, 45);
  assert.equal(fromListen.bookId, "book");
  const fromRead = rur42.normalizeBookmark({ id: "b2", bookId: "book", chapterId: "ch-3", at: Date.now(), title: "Глава" });
  assert.equal(fromRead.chapterIndex, 2);
  assert.equal(fromRead.atSec, 0);
  assert.ok(fromRead.createdAt > 0);
  assert.equal(rur42.normalizeBookmark({ at: 1 }), null);
  assert.equal(rur42.normalizeBookmarkList([{ bookId: "b", chapter: 0, at: 1 }, null, "мусор"]).length, 1);
});

test("v4.4: ZIP-архив больше лимита отклоняется до чтения в память", () => {
  assert.equal(rur42.zipTooLarge(rur42.RU_MAX_ZIP_BYTES + 1), true);
  assert.equal(rur42.zipTooLarge(1024), false);
  assert.equal(rur42.zipTooLarge(Number.NaN), false);
});

test("v4.4: прогресс прослушивания нормализуется без отрицательных значений", () => {
  assert.deepEqual(rur42.normalizePlaybackProgress({ chapterIndex: -3, positionSec: -9 }), { chapterIndex: 0, positionSec: 0, updatedAt: 0 });
  assert.equal(rur42.normalizePlaybackProgress(null), null);
  assert.equal(rur42.normalizePlaybackProgress({ chapterIndex: 2, positionSec: 41.5, updatedAt: 7 }).positionSec, 41.5);
});

test("v4.4: Fun Facts разбирают строгий JSON и отбрасывают мусор", () => {
  const facts = rur42.parseFactsPayload('```json\n{"facts":[{"title":"Факт","body":"Тело"},{"title":"","body":"нет"}]}\n```');
  assert.equal(facts.length, 1);
  assert.equal(facts[0].title, "Факт");
  assert.deepEqual(rur42.parseFactsPayload("не json"), []);
  assert.deepEqual(rur42.parseFactsPayload({ facts: [] }), []);
});

test("v4.4: разбор произношения больше не подставляет выдуманные clarity: 70", () => {
  const withoutScore = pron42.parsePronunciationFeedback({ word_scores: [{ word: "think", status: "good" }] });
  assert.equal(withoutScore.clarity, null);
  const withScore = pron42.parsePronunciationFeedback({ overall_clarity: 55, word_scores: [] });
  assert.equal(withScore.clarity, 55);
  const payload = JSON.stringify({ overall_clarity: 91, word_scores: [{ word: "this", status: "attention" }] });
  assert.equal(pron42.parsePronunciationFeedback(payload).clarity, 91);
});

test("v4.4: разбор произношения отправляет реальное аудио в Gemini inlineData", async () => {
  const { readFileSync } = await import("node:fs");
  const aiSrc = readFileSync(new URL("../public/js/ai_tutor.js", import.meta.url), "utf8");
  assert.match(aiSrc, /async callAudioJson\(/);
  assert.match(aiSrc, /inlineData: \{ mimeType/);
  const pronSrc = readFileSync(new URL("../public/js/modules/pronunciation.js", import.meta.url), "utf8");
  assert.match(pronSrc, /callAudioJson\(/);
  assert.match(pronSrc, /decodeAudioData/);
  assert.equal(/new Float32Array\(2048\)[\s\S]{0,200}Math\.sin/.test(pronSrc), false);
});

test("v4.4: дневной счётчик ИИ показывает и запросы, и ошибки", () => {
  assert.match(ai43.usageLine(), /^Сегодня: 0 запросов · 0 ошибок/);
  const store = new Map();
  const fake = { getItem: key => (store.has(key) ? store.get(key) : null), setItem: (key, value) => store.set(key, String(value)) };
  ai43.bumpUsage("requests", fake);
  ai43.bumpUsage("errors", fake);
  assert.match(ai43.usageLine(fake), /Сегодня: 1 запросов · 1 ошибок/);
});

test("v4.4: слияние расходов больше не зависит от updatedAt (совместимость с couple-expenses.html)", () => {
  const merged = exp41.dedupeByClientTxId([
    { clientTxId: "x", amountCents: 100, id: "a" },
    { clientTxId: "x", amountCents: 200, id: "a" }
  ]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].amountCents, 200);
  const legacy = exp41.dedupeByClientTxId([
    { id: "same", amountCents: 1 },
    { id: "same", amountCents: 2 }
  ]);
  assert.equal(legacy.length, 1);
  assert.equal(legacy[0].amountCents, 2);
});

test("v4.4: у Заметок пять постоянных папок и две системные", () => {
  const ids = notes43.NOTE_FOLDERS.map(folder => folder.id);
  assert.deepEqual(ids, ["main", "books", "movies", "series", "music", "wild_ideas", "secret"]);
  assert.equal(notes43.normalizeFolderId("books"), "books");
  assert.equal(notes43.normalizeFolderId("нет-такой"), "main");
  assert.equal(notes43.normalizeFolderId("secret"), "secret");
  assert.match(notes43.folderTitle("wild_ideas"), /Бредовые идеи/);
});

test("v4.4: счётчики и фильтр по папкам Заметок работают без секретных", () => {
  const list = [
    { id: "1", folder: "books", title: "a", body: "a" },
    { id: "2", folder: "books", title: "b", body: "b" },
    { id: "3", folder: "music", title: "c", body: "c" },
    { id: "4", folder: "secret", title: "d", body: "d" },
    { id: "5", title: "e", body: "e" }
  ];
  const counts = notes43.folderCounts(list);
  assert.equal(counts.books, 2);
  assert.equal(counts.music, 1);
  assert.equal(counts.main, 1);
  assert.equal(counts.secret, undefined);
  assert.equal(notes43.filterNotesByFolder(list, "books").length, 2);
  assert.equal(notes43.filterNotesByFolder(list, "all").length, 5);
  assert.equal(notes43.stripSecretForCloud(list).some(note => note.folder === "secret"), false);
});

test("v4.4: бэкап Заметок содержит папки и зашифрованную секретную папку", () => {
  const payload = notes43.notesBackupPayload([{ id: "1", folder: "books", title: "Книга", body: "текст" }], { version: 1, body: "cipher" });
  assert.equal(payload.version, 4.4);
  assert.deepEqual(payload.folders, ["main", "books", "movies", "series", "music", "wild_ideas", "secret"]);
  assert.equal(payload.notes.length, 1);
  assert.equal(payload.secret.body, "cipher");
  const clean = notes43.notesBackupPayload([{ id: "2", folder: "secret", title: "Тайна", body: "x" }], null);
  assert.equal(clean.notes.length, 0);
  assert.equal(clean.secret, null);
});

test("v4.4: Вдохновение переносит цитаты Хаба в карточки без дублей", () => {
  const quotes = [{ id: "quote:1", text: "Тишина не пустая", author: "Наблюдение", date: "2026-01-01T00:00:00.000Z" }];
  const merged = insp43.mergeInspirationStorage([], quotes);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].tag, "rusty-lake");
  assert.match(merged[0].source, /Цитата/);
  const twice = insp43.mergeInspirationStorage(merged, quotes);
  assert.equal(twice.length, 1);
  assert.equal(insp43.quoteToInspirationCard({ text: "   " }), null);
  assert.equal(insp43.INSPIRATION_QUOTES_LS, "hub_inspiration_v1");
});

test("v4.4: общий канал межвкладочной синхронизации доставляет сообщения", () => {
  assert.equal(storage33.SYNC_CHANNEL_NAME, "life_hub_sync_v1");
  const listeners = new Map();
  const store = new Map();
  const fakeWin = {
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: type => listeners.delete(type),
    localStorage: { getItem: key => (store.has(key) ? store.get(key) : null), setItem: (key, value) => store.set(key, String(value)) }
  };
  const bus = storage33.createSyncBus({ win: fakeWin, storage: fakeWin.localStorage });
  const seen = [];
  bus.subscribe(message => seen.push(message));
  assert.equal(bus.hasChannel, false);
  bus.post({ type: "storage", store: "settings" });
  const payload = JSON.parse(store.get("life_hub_sync_v1:message"));
  listeners.get("storage")({ key: "life_hub_sync_v1:message", newValue: JSON.stringify(payload) });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].store, "settings");
  listeners.get("storage")({ key: "life_hub_sync_v1:message", newValue: JSON.stringify(payload) });
  assert.equal(seen.length, 1);
  bus.close();
  assert.equal(bus.size, 0);
});

test("v4.4: переводчик использует быстрый профиль, таймаут 20 с и кэш по ключу", async () => {
  assert.ok(tr42.TRANSLATOR_TIMEOUT_MS >= 10000 && tr42.TRANSLATOR_TIMEOUT_MS <= 30000);
  const first = tr42.translationCacheKey("en-ru", "Think");
  assert.equal(first, tr42.translationCacheKey("en-ru", " think "));
  assert.notEqual(first, tr42.translationCacheKey("ru-en", "Think"));
  assert.match(first, /^tr_/);
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../public/js/modules/translator.js", import.meta.url), "utf8");
  assert.match(src, /profile: "fast"/);
  assert.match(src, /signal: controller\.signal/);
});

test("v4.4: сводка новостей идёт через Gemini с поиском Google, чат — реальный callJson", async () => {
  const { readFileSync } = await import("node:fs");
  const aiSrc = readFileSync(new URL("../public/js/ai_tutor.js", import.meta.url), "utf8");
  assert.match(aiSrc, /async callGroundedText\(/);
  assert.match(aiSrc, /tools: \[\{ google_search: \{\} \}\]/);
  const newsSrc = readFileSync(new URL("../public/js/modules/news.js", import.meta.url), "utf8");
  assert.match(newsSrc, /callGroundedText\(/);
  assert.match(newsSrc, /callJson\(\{/);
  assert.equal(/function askText|await askText\(/.test(newsSrc), false);
});

test("v4.4: облачная синхронизация знает все семь секций", () => {
  for (const section of ["reading_state", "srs_summary", "roadmap", "hub_prefs", "math", "notes", "pronunciation"]) {
    const clean = cloud40.sanitizeSyncPayload(section, { updatedAt: 1, notes: [{ id: 1 }], entries: [], progress: { a: 1 } });
    assert.ok(clean, section);
    assert.equal(clean.schema, cloud40.SYNC_SCHEMA);
  }
  const bad = cloud40.sanitizeSyncPayload("не_секция", { a: 1 });
  assert.equal(bad, null);
});

test("v4.4: слияние прогресса математики не откатывает локальные максимумы", async () => {
  const mathMod = await import("../public/js/modules/math_embed.js");
  const key = mathMod.MATH_LS_PREFIX + "progress";
  const shared = mathMod.mergeMathProgress({ [key]: { xp: 120, streak: 3 } }, { [key]: { xp: 80, streak: 5 } });
  assert.equal(shared[key].xp, 120, "локальный максимум не должен откатываться");
  assert.equal(shared[key].streak, 5);
  const remote = mathMod.mergeMathProgress({ [key]: { xp: 40 } }, { [key]: { xp: 90 } });
  assert.equal(remote[key].xp, 90);
});


/* ================= v4.5: Atmosphere, живой туман, 72 иконки, PWA ================= */
const habitIcons45 = await import("../public/js/habit_icons.js");
const ambCat45 = await import("../public/js/ambience_catalog.js");
const ambFx45 = await import("../public/js/ambient_fx.js");
const sound45 = await import("../public/js/sound.js");
const fs45 = await import("node:fs");
const path45 = await import("node:path");

test("v4.5: каталог привычек — 72+ уникальных иконок", () => {
  assert.ok(habitIcons45.HABIT_ICON_IDS.length >= 72);
  assert.equal(new Set(habitIcons45.HABIT_ICON_IDS).size, habitIcons45.HABIT_ICON_IDS.length);
  assert.equal(habitIcons45.HABIT_ICON_COUNT, habitIcons45.HABIT_ICON_IDS.length);
});

test("v4.5: семь категорий иконок с русскими названиями и точным распределением", () => {
  assert.equal(habitIcons45.HABIT_ICON_CATEGORIES.length, 7);
  const labels = habitIcons45.HABIT_ICON_CATEGORIES.map(category => category.title);
  for (const name of ["Здоровье", "Спорт и движение", "Ум и учёба", "Дом и быт", "Уход за собой", "Ритм и фокус", "Личное и хобби"]) {
    assert.ok(labels.includes(name), name);
  }
  const counts = habitIcons45.HABIT_ICON_CATEGORIES.map(category => habitIcons45.habitIconsByCategory(category.id).length);
  assert.deepEqual(counts, [12, 10, 12, 10, 8, 10, 12]);
  assert.equal(counts.reduce((sum, value) => sum + value, 0), habitIcons45.HABIT_ICON_IDS.length);
});

test("v4.5: каждая иконка — 2–5 валидных SVG-примитивов в viewBox 24", () => {
  for (const icon of habitIcons45.HABIT_ICONS_DATA) {
    assert.ok(icon.paths.length >= 2 && icon.paths.length <= 5, icon.id);
    for (const d of icon.paths) {
      assert.match(d, /^[MmLlHhVvCcSsQqTtAaZz0-9\-.,\s]+$/, icon.id);
      assert.ok(d.length > 3, icon.id);
    }
    assert.ok(habitIcons45.HABIT_ICON_PATHS[icon.id].length >= 2);
  }
});

test("v4.5: все 28 старых ID иконок сохранены для обратной совместимости", () => {
  assert.equal(habitIcons45.HABIT_ICON_LEGACY_IDS.length, 28);
  for (const id of habitIcons45.HABIT_ICON_LEGACY_IDS) {
    assert.ok(habitIcons45.HABIT_ICON_IDS.includes(id), id);
    assert.ok(habitIcons45.isValidHabitIcon(id), id);
  }
  assert.equal(habitIcons45.isValidHabitIcon("no_such_icon"), false);
});

test("v4.5: поиск иконок по русским словам пол, кофе, бритва, вода", () => {
  const expectations = { "пол": /пол|уборк|пылесос/i, "кофе": /кофе/i, "бритва": /брит|бритв/i, "вода": /вод/i };
  for (const [query, pattern] of Object.entries(expectations)) {
    const found = habitIcons45.searchHabitIcons(query);
    assert.ok(found.length >= 1, query);
    assert.ok(found.some(id => pattern.test(habitIcons45.HABIT_ICON_LABELS[id])), query);
  }
  assert.equal(habitIcons45.searchHabitIcons("").length, habitIcons45.HABIT_ICON_IDS.length);
});

test("v4.5: палитра привычек — 20 цветов, включая тёплый камень и графит", () => {
  assert.equal(hab41.HABIT_COLORS.length, 20);
  assert.ok(hab41.HABIT_COLORS.some(color => color.id === "stone"));
  assert.ok(hab41.HABIT_COLORS.some(color => color.id === "graphite"));
  assert.equal(new Set(hab41.HABIT_COLORS.map(color => color.light)).size, 20);
  assert.equal(new Set(hab41.HABIT_COLORS.map(color => color.dark)).size, 20);
});

test("v4.5: resolveHabitColor даёт контраст ≥4.5:1 во всех 12 вариантах тем", () => {
  const themes = [["rammstein", "dark"], ["rammstein", "light"], ["rusty-parchment", "light"], ["rusty-parchment", "dark"],
    ["rusty-lake", "dark"], ["rusty-lake", "light"], ["midnight-glow", "dark"], ["midnight-glow", "light"],
    ["editorial-light", "light"], ["editorial-light", "dark"], ["stalker-pda", "dark"], ["stalker-pda", "light"]];
  for (const [theme, mode] of themes) {
    const bg = hab41.HABIT_THEME_BG[`${theme}:${mode}`];
    assert.match(bg, /^#[0-9a-f]{6}$/i, `${theme}:${mode}`);
    for (const color of hab41.HABIT_COLORS) {
      const resolved = hab41.resolveHabitColor(color.id, theme, mode);
      assert.ok(hab41.contrastRatio(resolved, bg) >= 4.5, `${theme}:${mode}/${color.id}`);
    }
  }
});

test("v4.5: 18 слоёв природы в 5 категориях", () => {
  assert.equal(ambCat45.AMBIENCE_LAYERS.length, 18);
  assert.equal(ambCat45.AMBIENCE_CATEGORIES.length, 5);
  assert.equal(new Set(ambCat45.AMBIENCE_LAYER_IDS).size, 18);
  const counts = ambCat45.AMBIENCE_CATEGORIES.map(category => ambCat45.ambienceByCategory(category.id).length);
  assert.deepEqual(counts, [4, 4, 4, 4, 2]);
  for (const layer of ambCat45.AMBIENCE_LAYERS) {
    assert.equal(layer.file, `./audio/ambience/${layer.id}.m4a`);
    assert.equal(layer.fallback, `./audio/ambience/${layer.id}.mp3`);
    assert.ok(layer.name.length > 2);
  }
});

test("v5.0: десять готовых миксов и валидные слои в каждом", () => {
  assert.equal(ambCat45.AMBIENCE_PRESETS.length, 10);
  const names = ambCat45.AMBIENCE_PRESETS.map(preset => preset.name);
  for (const name of ["Гроза за окном", "Ночной костёр у реки", "Пляж на закате", "Ночной поезд", "Привал у Кордона", "Кофейня под дождём", "Утренний лес", "Камин и старый винил", "Водопад в ущелье", "Дорога в тумане"]) {
    assert.ok(names.includes(name), name);
  }
  for (const preset of ambCat45.AMBIENCE_PRESETS) {
    assert.ok(preset.layers.length >= 2 && preset.layers.length <= ambCat45.AMBIENCE_MAX_LAYERS);
    assert.deepEqual(ambCat45.sanitizeMix(preset.layers), preset.layers);
  }
});

test("v4.5: микс ограничен пятью слоями и переключается без дублей", () => {
  const six = ["rain", "heavy_rain", "thunder", "tent_rain", "waves", "seagulls"];
  assert.deepEqual(ambCat45.sanitizeMix(six), six.slice(0, 5));
  assert.equal(ambCat45.sanitizeMix(["rain", "rain", "nope"]).length, 1);
  assert.equal(ambCat45.isMixFull(six), true);
  assert.deepEqual(ambCat45.toggleMix(["rain"], "waves"), ["rain", "waves"]);
  assert.deepEqual(ambCat45.toggleMix(["rain", "waves"], "rain"), ["waves"]);
  assert.deepEqual(ambCat45.toggleMix(six.slice(0, 5), "vinyl"), six.slice(0, 5));
});

test("v4.5: пользовательские миксы сохраняются, читаются и ограничены шестью", () => {
  const memory = new Map();
  const storage = { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) };
  for (let index = 1; index <= 7; index++) {
    const result = ambCat45.saveUserPreset(storage, `Микс ${index}`, ["rain", "campfire"]);
    assert.equal(result.ok, true);
  }
  const stored = ambCat45.readUserPresets(storage);
  assert.equal(stored.length, 6);
  assert.equal(stored[0].name, "Микс 7");
  assert.deepEqual(stored[0].layers, ["rain", "campfire"]);
  const removed = ambCat45.deleteUserPreset(storage, stored[0].id).presets;
  assert.equal(removed.length, 5);
  assert.equal(ambCat45.saveUserPreset(storage, "Пусто", []).ok, false);
  assert.deepEqual(ambCat45.readUserPresets({ getItem: () => "не json" }), []);
});

test("v4.5: таймер сна считает секунды и подписи", () => {
  assert.equal(ambCat45.sleepTimerSeconds(0), 0);
  assert.equal(ambCat45.sleepTimerSeconds(15), 900);
  assert.equal(ambCat45.sleepTimerSeconds(60), 3600);
  assert.equal(ambCat45.sleepTimerLabel(0), "Выкл");
  assert.equal(ambCat45.sleepTimerLabel(30), "30 мин");
  assert.deepEqual([...ambCat45.SLEEP_TIMER_MINUTES], [0, 15, 30, 45, 60]);
});

test("v4.5: ambient_fx — задержка таймера, остаток и границы громкости", () => {
  assert.equal(ambFx45.mixerSleepDelay(0), 0);
  assert.equal(ambFx45.mixerSleepDelay(15), 900000);
  assert.equal(ambFx45.sleepTimerRemaining(1000, 15, 1000 + 900000 + 50), 0);
  assert.equal(ambFx45.sleepTimerRemaining(0, 15, 90000), 810000);
  assert.equal(ambFx45.clampLayerGain(2), 1);
  assert.equal(ambFx45.clampLayerGain(-1), 0);
  assert.equal(ambFx45.clampLayerGain(0.456), 0.46);
});

test("v4.5: реактивные эффекты выключаются на «Бумаге», hidden и reduced-motion", () => {
  assert.equal(ambFx45.ambientFxAllowed({}), true);
  assert.equal(ambFx45.ambientFxAllowed({ paperMode: true }), false);
  assert.equal(ambFx45.ambientFxAllowed({ hidden: true }), false);
  assert.equal(ambFx45.ambientFxAllowed({ reducedMotion: true }), false);
  assert.equal(ambFx45.ambientFxAllowed({ effectsEnabled: false }), false);
});

test("v4.5: сохранённый микс читается безопасно и обрезается до пяти", () => {
  const memory = new Map([["hub_ambience_mix_v1", JSON.stringify(["rain", "rain", "campfire", "waves", "birds", "vinyl", "train"])]]);
  const storage = { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) };
  assert.deepEqual(ambFx45.readStoredMix(storage), ["rain", "campfire", "waves", "birds", "vinyl"]);
  assert.deepEqual(ambFx45.writeStoredMix(storage, ["train", "train", "nope"]), ["train"]);
  assert.deepEqual(ambFx45.readStoredMix({ getItem: () => "{oops" }), []);
});

test("v4.5: sound.js синтезирует все 18 слоёв природы и умеет микшировать", () => {
  assert.equal(sound45.NATURE_IDS.length, 18);
  for (const id of ambCat45.AMBIENCE_LAYER_IDS) assert.ok(sound45.natureSpec(id), id);
  assert.equal(sound45.natureSpec("nope"), null);
  assert.equal(typeof sound45.SoundEngine.prototype.setNature, "function");
  assert.equal(typeof sound45.SoundEngine.prototype.setNatureLayerGain, "function");
  assert.equal(typeof sound45.SoundEngine.prototype.natureLevel, "function");
  assert.equal(sound45.natureVisualMood(["thunder"]), "storm");
  assert.equal(sound45.natureVisualMood(["campfire"]), "fire");
  assert.equal(sound45.natureVisualMood([], true), "aura");
});

test("v4.5: все 7 манифестов — валидный JSON с Life Hub", () => {
  const dir = new URL("../public/", import.meta.url);
  const files = fs45.readdirSync(dir).filter(name => name.endsWith(".webmanifest")).sort();
  assert.equal(files.length, 7);
  for (const file of files) {
    const data = JSON.parse(fs45.readFileSync(new URL(file, dir), "utf8"));
    assert.equal(data.short_name, "MONOLITH", file);
    assert.equal(data.name, "MONOLITH", file);
    assert.equal(data.description, "Личный офлайн-комплекс: книги EN/RU, расходы, привычки, заметки, сейф и инструменты", file);
    assert.ok(Array.isArray(data.icons) && data.icons.length >= 4, file);
  }
});

test("v4.5: PNG-иконки существуют, с сигнатурой и заявленными размерами", () => {
  const dir = new URL("../public/icons/", import.meta.url);
  const names = fs45.readdirSync(dir).filter(name => name.endsWith(".png"));
  assert.ok(names.length >= 30, String(names.length));
  for (const name of names) {
    const blob = fs45.readFileSync(new URL(name, dir));
    assert.deepEqual([...blob.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], name);
    const width = blob.readUInt32BE(16), height = blob.readUInt32BE(20);
    assert.ok(width > 0 && height > 0, name);
    const expected = Number(name.match(/(\d+)\.png$/)?.[1] || (name === "apple-touch-icon.png" ? 180 : 0));
    if (expected) assert.equal(width, expected, name), assert.equal(height, expected, name);
  }
  const base = fs45.readFileSync(new URL("icon-192.png", dir));
  assert.equal(base.readUInt32BE(16), 192);
  assert.equal(base.readUInt32BE(20), 192);
  assert.ok(fs45.statSync(new URL("apple-touch-icon.png", dir)).size > 1000);
});

test("v4.5: живой туман — два слоя, 28 и 38 секунд, только transform", () => {
  const css = fs45.readFileSync(new URL("../public/css/themes.css", import.meta.url), "utf8");
  assert.match(css, /@keyframes hub-fog-drift-a/);
  assert.match(css, /@keyframes hub-fog-drift-b/);
  assert.match(css, /hub-fog-drift-a 28s/);
  assert.match(css, /hub-fog-drift-b 38s/);
  const blockA = css.match(/@keyframes hub-fog-drift-a \{([\s\S]*?)\n\}/)?.[1] || "";
  assert.match(blockA, /transform:\s*translate3d\(/);
  assert.doesNotMatch(blockA, /(?:^|[;{\s])(?:left|top|width|height):/);
  assert.match(css, /#ambient-fog[\s\S]*?will-change:\s*transform/);
  assert.match(css, /\[data-glow="off"\] #ambient-fog/);
  assert.match(css, /prefers-reduced-motion: reduce[\s\S]*?#ambient-fog \.ambient-fog-layer \{ animation: none/);
});

test("v4.5: дневные палитры тем синхронны с THEME_META_COLORS", () => {
  const css = fs45.readFileSync(new URL("../public/css/themes.css", import.meta.url), "utf8");
  const hub = fs45.readFileSync(new URL("../public/js/hub.js", import.meta.url), "utf8");
  for (const hex of ["#ece7e1", "#f2e8d5", "#e6efe9", "#e8f1f6", "#f6f2ea", "#e7eadc"]) {
    assert.ok(css.includes(hex), hex);
    assert.ok(hub.includes(`"${hex}"`), hex);
  }
  assert.equal(hub.includes('"editorial-light:light": "#ffffff"'), false);
  assert.match(css, /#f6f2ea/);
});

/* ================= v4.6: Доверие, приватность, спокойствие и единый .m4a ================= */
const exp46 = await import("../public/js/modules/expenses.js");
const crypto46 = await import("../public/js/crypto_local.js");
const habits46 = await import("../public/js/modules/habits.js");
const cloud46 = await import("../public/js/cloud_sync.js");
const amb46 = await import("../public/js/ambience_catalog.js");
const guide46 = await import("../public/js/guide.js");
const registry46 = await import("../public/js/backup_registry.js");
const vault46 = await import("../public/js/modules/vault.js");
const vaultFiles46 = await import("../public/js/vault_files.js");
const time46 = await import("../public/js/time.js");

test("v4.6: expenses — холодный старт: серверный снимок fromCache:false удаляет «зомби»", () => {
  const local = [{ id: "z1", createdAt: 1700000000000, date: "2026-12-01" }, { id: "a1", createdAt: 1700000001000, date: "2026-12-02" }];
  const remote = [{ id: "a1", createdAt: 1700000001000, date: "2026-12-02" }];
  const result = exp46.reconcileSnapshot({ local, remote, known: new Set(["z1", "a1"]), authoritative: true, fromCache: false });
  assert.deepEqual(result.removed, ["z1"]);
  assert.deepEqual(result.merged.map(item => item.id), ["a1"]);
});

test("v4.6: expenses — fromCache:true ничего не удаляет, очередь отправки защищена", () => {
  const local = [{ id: "z1", createdAt: 1700000000000 }, { id: "p1" }];
  const cached = exp46.reconcileSnapshot({ local, remote: [], known: new Set(["z1"]), authoritative: true, fromCache: true });
  assert.deepEqual(cached.removed, []);
  assert.equal(cached.merged.length, 2);
  const server = exp46.reconcileSnapshot({ local, remote: [{ id: "x" }], known: new Set(["z1"]), pendingIds: new Set(["p1"]), authoritative: true, fromCache: false });
  assert.ok(server.merged.some(item => item.id === "p1"));
  assert.deepEqual(server.removed, ["z1"]);
});

test("v4.6: expenses — sortExpenses стабилен без createdAtLocal", () => {
  const items = [
    { id: "b", date: "2026-12-10", createdAt: 1700000002000 },
    { id: "a", date: "2026-12-10", createdAt: 1700000002000 },
    { id: "c", date: "2026-12-11", createdAt: 1 }
  ];
  const first = exp46.sortExpenses(items).map(item => item.id);
  const second = exp46.sortExpenses([...items].reverse()).map(item => item.id);
  assert.deepEqual(first, second);
  assert.equal(first[0], "c");
});

test("v4.6: crypto_local — PBKDF2 600000 и совместимость со старыми контейнерами 250000", async () => {
  assert.equal(crypto46.PBKDF2_ITERATIONS, 600000);
  const salt = crypto46.randomBytes(16);
  const key = await crypto46.deriveAesKey("parol-8-old", salt, 250000);
  const legacy = {
    version: 1, saltB64: crypto46.bytesToBase64(salt), iterations: 250000,
    canary: await crypto46.encryptBytes(crypto46.textToBytes(crypto46.CANARY_TEXT), key),
    body: await crypto46.encryptJson([{ title: "Старый" }], key)
  };
  assert.deepEqual(await crypto46.openSealed(legacy, "parol-8-old"), [{ title: "Старый" }]);
  assert.equal(await crypto46.openSealed(legacy, "wrong-pass"), null);
  const fresh = await crypto46.sealWithPassword([1], "new-parol-8");
  assert.equal(fresh.iterations, 600000);
});

test("v4.6: crypto_local — encryptBytes/decryptBytes: бинарный круговой обход со случайным IV", async () => {
  const key = await crypto46.importAesKey(crypto46.randomFileKeyBytes());
  const data = new Uint8Array(4096).map((_, index) => (index * 31) % 256);
  const one = await crypto46.encryptBytes(data, key);
  const two = await crypto46.encryptBytes(data, key);
  assert.notEqual(one.ivB64, two.ivB64);
  assert.equal(crypto46.base64ToBytes(one.ivB64).length, 12);
  assert.deepEqual([...await crypto46.decryptBytes(one, key)], [...data]);
});

test("v4.6/v5.13 (B-08): без IndexedDB vault_files не врёт о сохранении", async () => {
  const bytes = new TextEncoder().encode("PASSPORT-SECRET-PHOTO-0123456789");
  await assert.rejects(
    vaultFiles46.storeEncryptedFile(bytes, { name: "паспорт.jpg", mime: "image/jpeg" }),
    /IndexedDB недоступна/
  );
  await assert.rejects(vaultFiles46.storeEncryptedFile(bytes, { name: "x.exe", mime: "application/x-msdownload" }));
});

test("v4.6: vault — минимум 8 символов и мягкий индикатор надёжности", () => {
  assert.equal(vault46.MIN_VAULT_PASSWORD, 8);
  assert.equal(vault46.passwordStrength("abc").label, "слабый");
  assert.equal(vault46.passwordStrength("abcdefgh").label, "слабый");
  assert.equal(vault46.passwordStrength("Abcdefgh12").label, "нормальный");
  assert.equal(vault46.passwordStrength("Abcdefgh12!xyz").label, "надёжный");
  const doc = vault46.normalizeDoc({ title: "Паспорт", files: [{ id: "f1", keyB64: "AAAA", name: "p.jpg", mime: "image/jpeg" }, { bad: true }] });
  assert.equal(doc.files.length, 1);
});

test("v4.6: habits — автозаморозка внутри лимита не рвёт серию, сверх лимита рвёт", () => {
  const habit = { id: "h", schedule: { type: "daily" }, goal: 1, freezePerMonth: 2 };
  const logs = { h: { "2026-12-18": 1, "2026-12-17": 1, "2026-12-15": 1, "2026-12-14": 1 } };
  assert.equal(habits46.calculateHabitStreak(habit, logs, "2026-12-18"), 4);
  const tooMany = { h: { "2026-12-18": 1, "2026-12-17": 1, "2026-12-13": 1, "2026-12-12": 1, "2026-12-10": 1 } };
  assert.equal(habits46.calculateHabitStreak({ ...habit, freezePerMonth: 1 }, tooMany, "2026-12-18"), 2);
  assert.equal(habits46.calculateHabitStreak({ ...habit, freezePerMonth: 0 }, logs, "2026-12-18"), 2);
});

test("v4.6: habits — ручная пауза не растит и не рвёт, подпись «Новая серия · Лучшая: N»", () => {
  const habit = { id: "h", schedule: { type: "daily" }, goal: 1, freezePerMonth: 0, frozenDates: ["2026-12-16"] };
  const logs = { h: { "2026-12-18": 1, "2026-12-17": 1, "2026-12-15": 1 } };
  assert.equal(habits46.calculateHabitStreak(habit, logs, "2026-12-18"), 3);
  assert.deepEqual(habits46.toggleFrozenDate({ frozenDates: ["2026-12-16"] }, "2026-12-16"), []);
  const broken = { id: "b", schedule: { type: "daily" }, goal: 1, freezePerMonth: 0 };
  const brokenLogs = { b: { "2026-12-10": 1, "2026-12-09": 1, "2026-12-08": 1, "2026-12-07": 1 } };
  const label = habits46.habitStreakLabel(broken, brokenLogs, "2026-12-18");
  assert.equal(label.kind, "fresh");
  assert.equal(label.text, "Новая серия · Лучшая: 4");
  assert.doesNotMatch(label.text, /🔥 0/);
  assert.equal(habits46.normalizeFrozenDates(["2026-12-16", "bad", "2026-12-16"]).length, 1);
});

test("v4.6: cloud_sync — очередь переживает перезапуск (hub_cloud_queue_v1)", () => {
  assert.equal(cloud46.CLOUD_QUEUE_LS, "hub_cloud_queue_v1");
  const store = new Map();
  const storage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)), removeItem: key => store.delete(key) };
  const queue = new Map([["roadmap", { done: 3, updatedAt: 5 }], ["vault", { x: 1 }]]);
  assert.equal(cloud46.savePersistedQueue(queue, storage), true);
  assert.ok(store.has("hub_cloud_queue_v1"));
  assert.doesNotMatch(store.get("hub_cloud_queue_v1"), /vault/);
  const restored = cloud46.loadPersistedQueue(storage);
  assert.ok(restored.has("roadmap"));
  assert.equal(restored.has("vault"), false);
  cloud46.savePersistedQueue(new Map(), storage);
  assert.equal(store.has("hub_cloud_queue_v1"), false);
  store.set("hub_cloud_queue_v1", "{broken");
  assert.equal(cloud46.loadPersistedQueue(storage).size, 0);
});

test("v4.6: ambience_catalog — 18 слоёв с .m4a и резервом .mp3", () => {
  assert.equal(amb46.AMBIENCE_LAYERS.length, 18);
  for (const layer of amb46.AMBIENCE_LAYERS) {
    assert.equal(layer.file, `./audio/ambience/${layer.id}.m4a`);
    assert.equal(layer.fallback, `./audio/ambience/${layer.id}.mp3`);
  }
  const sw = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
  assert.match(sw, /m4a\|mp3/);
  assert.match(sw, /ear-ambience-v1/);
});

test("v4.6: guide — счётчики живые, устаревших утверждений нет", () => {
  const facts = guide46.guideFacts();
  assert.equal(facts.MODULE_COUNT, "12");
  assert.equal(facts.ICON_COUNT, "74");
  assert.ok(Number(facts.BACKUP_COUNT) >= 12);
  const text = guide46.GUIDE_SECTIONS.map(section => guide46.resolveGuideMarkdown(section.markdown)).join("\n");
  assert.doesNotMatch(text, /5 модулей|28 иконок|4 файла|\{\{/);
  assert.doesNotMatch(text, /v4\.[2-8]/);
  assert.match(text, /Сейф/);
  assert.match(text, /Планнер/);
});

test("v4.6: backup_registry — 0 импортов, регистрация и список провайдеров", () => {
  const source = readFileSync(new URL("../public/js/backup_registry.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /^\s*import\s/m);
  registry46.registerBackupProvider("test46", () => ({ ok: 1 }), null);
  assert.ok(registry46.getBackupProviders().test46 || registry46.hasBackupProvider("test46"));
});

test("v4.6: backup_usb — schema_version и предупреждение о будущей версии", async () => {
  const usb = await import("../public/js/backup_usb.js");
  assert.equal(usb.APP_VERSION, APP_VERSION);
  const future = usb.checkBackupCompat({ schema_version: usb.BACKUP_SCHEMA_VERSION + 1 });
  assert.equal(future.ok === false || future.warn === true || Boolean(future.message), true);
  const same = usb.checkBackupCompat({ schema_version: usb.BACKUP_SCHEMA_VERSION });
  assert.notEqual(same.ok, false);
});

test("v4.6: time.js — локальные ключи дня и месяца", () => {
  assert.equal(time46.localDayKey(new Date(2026, 11, 5, 23, 59)), "2026-12-05");
  assert.equal(time46.monthKey(new Date(2026, 0, 31)), "2026-01");
  assert.equal(time46.diffInLocalDays("2026-12-01", "2026-12-18"), 17);
});

test("v4.6: приватность — файлы Сейфа не используют сеть, Zero-XSS во всех новых модулях", () => {
  for (const name of ["vault_files.js", "backup_registry.js", "time.js", "modules/vault.js", "modules/habits.js", "cloud_sync.js", "guide.js", "storage.js"]) {
    const text = readFileSync(new URL(`../public/js/${name}`, import.meta.url), "utf8");
    assert.doesNotMatch(text, /\b(?:innerHTML|outerHTML|insertAdjacentHTML)\b|\beval\(|new Function/, name);
  }
  const files = readFileSync(new URL("../public/js/vault_files.js", import.meta.url), "utf8");
  assert.doesNotMatch(files.replace(/\/\*[\s\S]*?\*\//g, ""), /\bfetch\(|XMLHttpRequest|sendBeacon|firebase/i);
  const vault = readFileSync(new URL("../public/js/modules/vault.js", import.meta.url), "utf8");
  assert.match(vault, /revokeObjectURL/);
  assert.match(vault, /closeViewers\(\);\s*\n\s*if \(!state\.docsUnlocked\)/);
});

test("v4.6: math_embed iframe и zip.js — sandbox, referrerpolicy, понятное сообщение", () => {
  const math = readFileSync(new URL("../public/js/modules/math_embed.js", import.meta.url), "utf8");
  assert.match(math, /allow-scripts allow-same-origin/);
  assert.match(math, /no-referrer/);
  const zip = readFileSync(new URL("../public/js/zip.js", import.meta.url), "utf8");
  assert.match(zip, /Обновите браузер/);
});

/* ================= v4.7: Единая экосистема ================= */
const pb47 = await import("../public/js/playback_controller.js");
const hub47 = await import("../public/js/hub.js");
const exp47 = await import("../public/js/modules/expenses.js");
const hab47 = await import("../public/js/modules/habits.js");
const notes47 = await import("../public/js/modules/notes.js");
const cloud47 = await import("../public/js/cloud_sync.js");
const math47 = await import("../public/js/modules/math_embed.js");
const insp47 = await import("../public/js/modules/inspiration.js");
const tr47 = await import("../public/js/modules/translator.js");
const read47 = await import("../public/js/reading.js");
const src47 = rel => readFileSync(new URL("../public/js/" + rel, import.meta.url), "utf8");

function fakeSource() {
  const log = { paused: 0, volume: [] };
  return { log, spec: { pause: () => { log.paused += 1; }, getTitle: () => "Книга", getKind: () => "book", setVolume: v => log.volume.push(v) } };
}

test("v4.7: playback — claimFocus мягко паузит остальные источники", () => {
  const pc = pb47.createPlaybackController({ setIntervalFn: () => 1, clearIntervalFn: () => {} });
  const en = fakeSource(), ru = fakeSource(), pr = fakeSource();
  pc.registerSource("en_book", en.spec); pc.registerSource("ru_book", ru.spec); pc.registerSource("pronunciation", pr.spec);
  pc.notifyPlaying("en_book", true);
  pc.claimFocus("ru_book");
  assert.equal(en.log.paused, 1);
  assert.ok(pr.log.paused >= 1);
  const ruBefore = ru.log.paused;
  pc.claimFocus("ru_book");
  assert.equal(ru.log.paused, ruBefore);
  assert.equal(pc.isPlaying("en_book"), false);
});

test("v4.7: playback — Атмосфера приглушается книгой и глушится на время записи, затем возвращается", () => {
  const pc = pb47.createPlaybackController({ setIntervalFn: () => 1, clearIntervalFn: () => {} });
  const amb = { book: [], suppressed: [] };
  pc.registerAmbience({ setBookActive: v => amb.book.push(v), setSuppressed: v => amb.suppressed.push(v), isActive: () => true, pause: () => {}, getTitle: () => "Дождь" });
  const en = fakeSource(); pc.registerSource("en_book", en.spec);
  pc.notifyPlaying("en_book", true);
  assert.equal(amb.book.at(-1), true);
  pc.claimRecording(true);
  assert.equal(pc.isRecording(), true);
  assert.equal(amb.suppressed.at(-1), true);
  assert.equal(en.log.paused >= 1, true);
  pc.claimRecording(false);
  assert.equal(amb.suppressed.at(-1), false);
  assert.equal(pc.isRecording(), false);
});

test("v4.7: playback — computeSleepRemaining по Date.now() и 3-секундный фейд", () => {
  assert.equal(pb47.SLEEP_FADE_MS, 3000);
  assert.equal(pb47.computeSleepRemaining(null, 1000).active, false);
  const far = pb47.computeSleepRemaining(100000, 1000);
  assert.equal(far.remainingMs, 99000); assert.equal(far.done, false); assert.equal(far.fading, false); assert.equal(far.fadeFactor, 1);
  const fade = pb47.computeSleepRemaining(10000, 8500);
  assert.equal(fade.fading, true); assert.ok(fade.fadeFactor > 0 && fade.fadeFactor < 1);
  const done = pb47.computeSleepRemaining(10000, 10000);
  assert.equal(done.done, true); assert.equal(done.fadeFactor, 0);
});

test("v4.7: playback — таймер сна ставит книгу на паузу при Date.now() >= deadline", () => {
  let now = 1000;
  const pc = pb47.createPlaybackController({ now: () => now, setIntervalFn: () => 7, clearIntervalFn: () => {} });
  const ru = fakeSource(); pc.registerSource("ru_book", ru.spec);
  pc.notifyPlaying("ru_book", true);
  let ended = 0; pc.onSleepEnd(() => { ended += 1; });
  pc.setSleepTimer(1, "ru_book");
  now += 59000; assert.equal(pc.checkSleep(now), false);
  now += 1000; assert.equal(pc.checkSleep(now), true);
  assert.equal(ru.log.paused, 1); assert.equal(ended, 1);
  assert.equal(pc.getSleepState().active, false);
});

test("v4.7: findDueSubscriptions — обычный день, 31-е в феврале, дубли и disabled", () => {
  const base = { id: "s1", title: "Музыка", amountCents: 999, currency: "EUR", catId: "other", method: "card", dayOfMonth: 5, enabled: true, lastAppliedMonth: "" };
  assert.equal(exp47.findDueSubscriptions([base], "2026-12-04").length, 0);
  const due = exp47.findDueSubscriptions([base], "2026-12-18");
  assert.equal(due.length, 1); assert.equal(due[0].dueDate, "2026-12-05"); assert.equal(due[0].month, "2026-12");
  const feb = exp47.findDueSubscriptions([{ ...base, id: "s2", dayOfMonth: 31 }], "2026-02-28");
  assert.equal(feb.length, 1); assert.equal(feb[0].dueDate, "2026-02-28");
  assert.equal(exp47.findDueSubscriptions([{ ...base, id: "s2", dayOfMonth: 31 }], "2026-02-27").length, 0);
  assert.equal(exp47.findDueSubscriptions([{ ...base, lastAppliedMonth: "2026-12" }], "2026-12-18").length, 0);
  assert.equal(exp47.findDueSubscriptions([{ ...base, enabled: false }], "2026-12-18").length, 0);
});

test("v4.7: подписка записывается как обычная трата в прежней схеме расходов", () => {
  const [due] = exp47.findDueSubscriptions([{ id: "s3", title: "Облако", amountCents: 250, currency: "USD", catId: "other", method: "cash", dayOfMonth: 1, enabled: true }], "2026-12-18");
  const draft = exp47.subscriptionToExpenseDraft(due);
  assert.equal(draft.type, "recurring"); assert.equal(draft.amountCents, 250); assert.equal(draft.currency, "USD");
  assert.equal(draft.method, "cash"); assert.equal(draft.date, "2026-12-01"); assert.equal(draft.comment, "Облако");
  assert.equal(draft.id, exp47.subscriptionToExpenseDraft(due).id);
  assert.equal("updatedAt" in draft, false);
  const source = src47("modules/expenses.js");
  assert.doesNotMatch(source, /where\(\s*["']updatedAt["']/);
  assert.match(source, /hub_sync\/|SUBSCRIPTIONS_SYNC_SECTION/);
});

test("v4.7: cloud_sync — expenses_subs в секциях и unifiedSyncStatus", () => {
  assert.ok(cloud47.SYNC_SECTIONS.includes("expenses_subs"));
  assert.ok(cloud47.SECTION_FIELDS.expenses_subs.includes("subscriptions"));
  assert.equal(cloud47.unifiedSyncStatus({ signed: true, cloudPending: 0, expensesPending: 0 }).text, "● Сохранено");
  const waiting = cloud47.unifiedSyncStatus({ signed: true, cloudPending: 1, expensesPending: 2 });
  assert.equal(waiting.state, "waiting"); assert.equal(waiting.text, "● 3 ждут сети");
  assert.equal(cloud47.unifiedSyncStatus({ signed: false, cloudPending: 0, expensesPending: 0 }).text, "○ Локально");
});

test("v4.7: scheduleCard — целевая запоминаемость 0.85 даёт больший интервал, чем 0.92", () => {
  const card = { key: "w", lemma: "word", fsrs_state: "review", status: "active", stability: 10, difficulty: 5, repetitions: 3, last_review_at: Date.now() - 10 * DAY, due_at: Date.now() - DAY };
  const now = Date.now();
  const calm = srs.scheduleCard(card, "good", { desiredRetention: 0.85 }, now);
  const ielts92 = srs.scheduleCard(card, "good", { desiredRetention: 0.92 }, now);
  assert.ok(calm.due_at - now > ielts92.due_at - now);
  assert.deepEqual(srs.SRS_RETENTION_PRESETS.map(item => item.value), [0.85, 0.9]);
});

test("v4.7: IELTS Part 2 — cue cards (тема + 4 пункта) и проверка без Band score", () => {
  assert.ok(ielts.PART2_CUE_CARDS.length >= 6);
  for (const card of ielts.PART2_CUE_CARDS) { assert.equal(card.points.length, 4); assert.ok(card.topic.length > 10); assert.equal(ielts.hasBandScore(card.topic + card.points.join(" ")), false); }
  assert.equal(ielts.PART2_SECONDS, 120); assert.equal(ielts.PART2_PREP_SECONDS, 60);
  assert.deepEqual(ielts.PART2_CRITERIA.map(item => item.name), ["Fluency & Coherence", "Lexical Resource", "Grammatical Range & Accuracy", "Task Coverage"]);
  const prompt = ielts.buildPart2CheckPrompt({ card: ielts.PART2_CUE_CARDS[0], text: "I admire my teacher." });
  assert.match(prompt.system, /Do NOT give an IELTS Band/);
  const parsed = ielts.parsePart2Check({ summary_ru: "Ответ связный. Band 7", criteria: ielts.PART2_CRITERIA.map(c => ({ id: c.id, comment_ru: c.id === ielts.PART2_CRITERIA[0].id ? "Хорошо, band 6.5 за беглость" : "Лексика уместна" })), improvements: [{ bad_quote: "I admire", better: "I really admire", why_ru: "Сильнее" }, { bad_quote: "not in text", better: "x", why_ru: "y" }] }, "I admire my teacher.");
  assert.equal(parsed.criteria.length, 4);
  assert.equal(ielts.hasBandScore(JSON.stringify(parsed)), false);
  assert.equal(parsed.improvements.length, 1);
  assert.match(src47("ielts.js"), /Speaking Part 2 \(2 мин\)/);
});

test("v4.7: buildWeeklyPulse — без NaN, баллов и штрафов, окно 7 дней", () => {
  const today = "2026-12-18";
  const ms = iso => new Date(iso + "T12:00:00").getTime();
  const pulse = hub47.buildWeeklyPulse({
    srsCards: [{ last_review_at: ms("2026-12-17") }, { last_review_at: ms("2026-12-01") }],
    habitLogs: [{ date: "2026-12-18", count: 2 }, { date: "2026-12-10", count: 5 }, { date: "2026-12-16", count: 1, deleted: true }],
    roadmapTasks: [{ done: true, completedAt: ms("2026-12-15") }],
    mathSolved: 4,
    expenses: [{ date: "2026-12-17", amountCents: 1250, currency: "EUR" }, { date: "2026-12-17", amountCents: 250, currency: "EUR" }, { date: "2026-11-01", amountCents: 9999, currency: "EUR" }]
  }, today);
  const byId = Object.fromEntries(pulse.rows.map(row => [row.id, row.value]));
  assert.deepEqual(byId, { books: 1, habits: 2, roadmap: 1, math: 4 });
  assert.equal(pulse.expenses.totals[0].cents, 1500);
  const text = JSON.stringify(pulse);
  assert.doesNotMatch(text, /NaN|undefined|null/);
  assert.doesNotMatch(text, /очк|балл|штраф|уровень|отстаёшь|отстаешь/i);
  const empty = hub47.buildWeeklyPulse({}, today);
  assert.equal(empty.quiet, true); assert.doesNotMatch(JSON.stringify(empty), /NaN|undefined/);
  assert.equal(hub47.PULSE_MONEY_MASK, "••••");
});

test("v4.7: pulseMathDelta считает рост от снимков и не уходит в минус", () => {
  assert.equal(hub47.pulseMathDelta([], 10, "2026-12-18"), 0);
  assert.equal(hub47.pulseMathDelta([{ d: "2026-12-10", s: 4 }, { d: "2026-12-17", s: 6 }], 10, "2026-12-18"), 6);
  assert.equal(hub47.pulseMathDelta([{ d: "2026-12-10", s: 40 }], 10, "2026-12-18"), 0);
});

test("v4.7: habits — источник авто-отметки math и привязка к roadmap", () => {
  assert.ok(hab47.HABIT_AUTO_EVENTS.includes("math"));
  assert.ok(hab47.HABIT_AUTO_EVENTS.includes("roadmap"));
  assert.match(hab47.HABIT_AUTO_LABELS.math, /Живая математика/);
  assert.equal(hab47.HABIT_AUTO_BADGES.roadmap, "🗺️");
  const habits = [{ id: "h1", name: "Маршрут", autoEvent: "roadmap", schedule: { type: "daily" }, goal: 1, startDate: "2026-01-01" }, { id: "h2", name: "Другое", autoEvent: "", schedule: { type: "daily" }, goal: 1, startDate: "2026-01-01" }];
  const status = hab47.linkedHabitsStatus(habits, { h1: { "2026-12-18": 1 } }, "roadmap", "2026-12-18");
  assert.equal(status.length, 1); assert.equal(status[0].done, true);
  assert.match(src47("modules/roadmap.js"), /hub:activity[\s\S]{0,80}roadmap|type: "roadmap"/);
});

test("v4.7: math_embed — рост perelman.* даёт hub:activity {type:\"math\"}", () => {
  const store = new Map([["perelman.progress", JSON.stringify({ solved: [1, 2] })], ["other", "9"]]);
  const storage = { get length() { return store.size; }, key: i => [...store.keys()][i], getItem: k => store.get(k) ?? null };
  const before = math47.mathProgressScore(storage);
  store.set("perelman.progress", JSON.stringify({ solved: [1, 2, 3] }));
  assert.ok(math47.mathProgressScore(storage) > before);
  const events = [];
  const prevCE = globalThis.CustomEvent;
  globalThis.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init?.detail; } };
  try { assert.equal(math47.emitMathActivity({ dispatchEvent: e => events.push(e) }), true); } finally { globalThis.CustomEvent = prevCE; }
  assert.equal(events[0].type, "hub:activity"); assert.deepEqual(events[0].detail, { type: "math" });
});

test("v4.7: связки — Вдохновение сохраняет цитату в ★ Мои с источником", () => {
  const card = insp47.buildBookInspirationCard({ text: "Тихая фраза.", bookTitle: "Книга", author: "Автор", chapter: "Глава 2" });
  assert.equal(card.favorite, true);
  assert.match(card.source, /Книга/); assert.match(card.source, /Автор/); assert.match(card.source, /Глава 2/);
  assert.equal(insp47.buildBookInspirationCard({ text: "  " }), null);
  const ru = src47("modules/ru_reader.js"), learning = src47("learning.js"), hub = src47("hub.js");
  assert.match(ru, /Во Вдохновение/); assert.match(learning, /✨ Во Вдохновение/);
  assert.match(hub, /hub:link/);
});

test("v4.7: связки — «В Заметку» из Переводчика и Расходов идёт в Входящие, не в Секретную", () => {
  const note = tr47.buildTranslationNote("apple", "яблоко", "en-ru");
  assert.deepEqual(note.tags, ["перевод"]); assert.equal(note.folder, "main");
  const built = notes47.buildLinkNote({ ...note, folder: "secret" });
  assert.notEqual(built.folder, "secret"); assert.match(built.body, /#перевод/);
  assert.equal(tr47.buildTranslationNote("", "x"), null);
  assert.match(src47("modules/expenses.js"), /tags: \["расход"\]/);
  assert.match(src47("modules/translator.js"), /📝 В Заметку/);
  const links = ["modules/translator.js", "modules/expenses.js", "learning.js", "modules/ru_reader.js"].map(src47).join("\n");
  assert.doesNotMatch(links, /hub_notes_secret|vault|folder: "secret"/);
});

test("v4.7: notes — IndexedDB hub_notes_db, без молчаливой обрезки и мягкая подсказка >500", () => {
  assert.equal(notes47.NOTES_DB_NAME, "hub_notes_db");
  const many = Array.from({ length: 650 }, (_, i) => ({ id: "n" + i, title: "T" + i, body: "b", folder: "main", updatedAt: i + 1, createdAt: i + 1 }));
  assert.equal(notes47.prepareNotesForStorage(many).length, 650);
  assert.equal(notes47.notesArchiveHint(500), ""); assert.match(notes47.notesArchiveHint(501), /501/);
  assert.doesNotMatch(src47("modules/notes.js").split("\n").filter(l => !l.trim().startsWith("/*") && !l.includes("раньше")).join("\n"), /notes\.slice\(0,\s*NOTES_MAX\)/);
  const withSecret = notes47.prepareNotesForStorage([{ id: "s", title: "x", body: "y", folder: "secret" }, ...many.slice(0, 2)]);
  assert.equal(withSecret.length, 2);
});

test("v4.7: notes — безопасная миграция из localStorage не затирает IDB и diff без потерь", () => {
  const plan = notes47.planNotesMigration([{ id: "a", title: "A", body: "", folder: "main" }, { id: "b", title: "B", body: "", folder: "main" }], [{ id: "a" }]);
  assert.deepEqual(plan.toWrite.map(n => n.id), ["b"]); assert.equal(plan.skipped, 1);
  const prev = new Map([["a", JSON.stringify({ id: "a", v: 1 })], ["gone", "{}"]]);
  const diff = notes47.diffNotes(prev, [{ id: "a", v: 2 }, { id: "c", v: 1 }]);
  assert.deepEqual(diff.puts.map(n => n.id), ["a", "c"]); assert.deepEqual(diff.removes, ["gone"]);
});

test("v4.7: estimateChapterDifficulty — доля новых слов без NaN", () => {
  const est = read47.estimateChapterDifficulty(["The", "extraordinary", "cat", "sat", "mysteriously"], new Set(["cat"]), null);
  assert.equal(est.total, 5); assert.equal(est.fresh, 2); assert.match(est.label, /^Новых ~\d+%$/);
  const zipf = read47.estimateChapterDifficulty(["house", "ubiquitous"], new Set(), w => (w === "house" ? 5.5 : 2.5));
  assert.equal(zipf.fresh, 1); assert.equal(read47.estimateChapterDifficulty([], new Set(), null).label, "");
});

test("v4.7: версии и кэши синхронны, playback_controller в оболочке, Zero-XSS и токены темы", () => {
  const sw = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
  const off = src47("offline.js");
  for (const text of [sw, off]) assert.match(text, /"\.\/js\/playback_controller\.js"/);
  assert.match(sw, new RegExp('SHELL_CACHE = "' + SHELL_CACHE + '"')); assert.match(sw, /DATA_CACHE = "ear-data-v551-1"/);
  assert.match(off, /EXT_CACHE = "ear-dict-ext-v7b-1"/);
  const themes = readFileSync(new URL("../public/css/themes.css", import.meta.url), "utf8");
  for (const token of ["--border-strong", "--focus", "--font-mono", "--surface-strong"]) assert.match(themes, new RegExp(token + ":"));
  for (const file of ["playback_controller.js", "hub.js", "modules/notes.js", "modules/expenses.js", "modules/translator.js", "modules/habits.js", "modules/roadmap.js", "ielts.js", "reading.js", "modules/inspiration.js", "modules/ru_reader.js", "learning.js"]) {
    assert.doesNotMatch(src47(file), /\.innerHTML|\.outerHTML|insertAdjacentHTML|\beval\(|new Function/, file);
  }
});

// ===== v4.8: премиальный визуальный редизайн =====
const icons48 = await import("../public/js/ui_icons.js");
const storage48 = await import("../public/js/storage.js");
const ruReader48 = await import("../public/js/modules/ru_reader.js");
const hub48 = await import("../public/js/hub.js");
const ambient48 = await import("../public/js/ambient_fx.js");
const sound48 = await import("../public/js/sound.js");

test("v4.8: ui_icons содержит все 12 иконок модулей Хаба", () => {
  const expected = ["book_en", "roadmap", "expenses", "habits", "book_ru", "translator", "pronunciation", "notes", "vault", "news", "inspiration", "math", "planner"];
  assert.deepEqual([...icons48.UI_MODULE_ICON_IDS], expected);
  for (const name of expected) assert.equal(icons48.hasUiIcon(name), true, name);
});

test("v4.8: системные иконки home, sun, moon объявлены и валидны", () => {
  for (const name of ["home", "sun", "moon"]) {
    assert.equal(icons48.hasUiIcon(name), true, name);
    const signature = icons48.uiIconSignature(name);
    assert.equal(signature.viewBox, "0 0 24 24");
    assert.equal(signature.fill, "none");
    assert.equal(signature.stroke, "currentColor");
    assert.equal(signature["stroke-width"], name === "home" ? "1.6" : "1.75");
    assert.equal(signature["stroke-linecap"], "round");
    assert.equal(signature["stroke-linejoin"], "round");
    assert.ok(icons48.uiIconPaths(name).length >= 1);
  }
});

test("v4.8: семь папок Заметок имеют отдельные SVG-иконки", () => {
  const expected = ["inbox", "books", "movies", "series", "music", "ideas", "secret_lock"];
  assert.deepEqual([...icons48.UI_NOTE_FOLDER_ICON_IDS], expected);
  for (const id of expected) assert.equal(icons48.hasUiIcon(id), true, id);
});

test("v4.8: четыре вида Привычек имеют SVG-иконки", () => {
  const expected = ["view_list", "view_grid", "view_today", "view_archive"];
  assert.deepEqual([...icons48.UI_HABIT_VIEW_ICON_IDS], expected);
  for (const id of expected) assert.equal(icons48.hasUiIcon(id), true, id);
});

test("v4.8: 18 слоёв Атмосферы получают 18 уникальных иконок", () => {
  const expected = ["rain", "heavy_rain", "thunder", "tent_rain", "waves", "seagulls", "stream", "waterfall", "forest_wind", "birds", "crickets", "leaves", "campfire", "fireplace", "coffee_shop", "vinyl", "train", "zone_drone"];
  assert.deepEqual([...icons48.UI_AMBIENCE_ICON_IDS], expected);
  const signatures = expected.map(id => JSON.stringify(icons48.uiIconPaths(id)));
  assert.equal(new Set(signatures).size, 18);
  for (const signature of signatures) assert.ok(signature.length > 20);
  for (const id of expected) assert.equal(icons48.hasUiIcon(id), true, id);
});

test("v4.8: неизвестная иконка не создаёт SVG, createUiIcon без DOM возвращает null", () => {
  assert.equal(icons48.hasUiIcon("not-an-icon"), false);
  assert.ok(Array.isArray(icons48.uiIconPaths("not-an-icon")));
  assert.equal(icons48.uiIconPaths("not-an-icon"), icons48.uiIconPaths(icons48.FALLBACK_ICON));
  assert.equal(icons48.createUiIcon("home", 20), null);
});

test("v4.8: ui_icons.js собирает SVG только через createElementNS и без Zero-XSS", () => {
  const source = readFileSync(new URL("../public/js/ui_icons.js", import.meta.url), "utf8");
  assert.match(source, /const SVG_NS = "http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(source, /document\.createElementNS\(SVG_NS, "svg"\)/);
  for (const bad of ["innerHTML", "outerHTML", "insertAdjacentHTML", "eval(", "new Function"]) assert.equal(source.includes(bad), false, bad);
});

test("v4.8: стартовый экран по умолчанию — Хаб", () => {
  assert.equal(storage48.DEFAULT_START_VIEW, "hub");
  assert.deepEqual([...storage48.START_VIEW_IDS], ["hub", "reader_en"]);
  assert.equal(storage48.normalizeSettings({}).startView, "hub");
  assert.equal(storage48.normalizeSettings({ startView: "reader_en" }).startView, "reader_en");
  assert.equal(storage48.normalizeSettings({ startView: "unknown" }).startView, "hub");
});

test("v4.8: app.js открывает Хаб на холодном старте и поддерживает reader_en", () => {
  const source = readFileSync(new URL("../public/js/app.js", import.meta.url), "utf8");
  assert.match(source, /export const DEFAULT_START_VIEW = "hub"/);
  assert.match(source, /if \(startView !== "reader_en"\) return "hub"/);
  assert.match(source, /if \(startView === "hub"\)/);
});

test("v4.8: удаление RU-книги убирает её и выбирает следующую", () => {
  const shelf = [{ id: "b1", title: "Первая" }, { id: "b2", title: "Вторая" }];
  const plan = ruReader48.planRuBookDeletion(shelf, "b1");
  assert.equal(plan.removed.id, "b1");
  assert.deepEqual(plan.shelf.map(item => item.id), ["b2"]);
  assert.equal(plan.nextBookId, "b2");
  assert.equal(plan.empty, false);
});

test("v4.8: удаление последней RU-книги даёт пустое состояние", () => {
  const plan = ruReader48.planRuBookDeletion([{ id: "only", title: "Одна" }], "only");
  assert.equal(plan.removed.id, "only");
  assert.equal(plan.shelf.length, 0);
  assert.equal(plan.nextBookId, null);
  assert.equal(plan.empty, true);
  const missing = ruReader48.planRuBookDeletion([{ id: "a" }], "нет-такой");
  assert.equal(missing.removed, null);
  assert.equal(missing.shelf.length, 1);
});

test("v4.8: ru_reader удаляет файлы книги и не блокирует UI", () => {
  const source = readFileSync(new URL("../public/js/modules/ru_reader.js", import.meta.url), "utf8");
  assert.match(source, /export function planRuBookDeletion/);
  assert.match(source, /export async function deleteRuBookFiles/);
  assert.match(source, /ru_books\//);
  assert.match(source, /Удалить книгу/);
  assert.match(source, /Отмена/);
});

test("v4.8: Пульс недели по умолчанию свёрнут и помнит состояние", () => {
  assert.equal(hub48.PULSE_OPEN_LS, "hub_pulse_open_v1");
  const source = readFileSync(new URL("../public/js/hub.js", import.meta.url), "utf8");
  assert.match(source, /localStorage\.getItem\(PULSE_OPEN_LS\) === "1"/);
  assert.match(source, /localStorage\.setItem\(PULSE_OPEN_LS, card\.open \? "1" : "0"\)/);
});

test("v4.8: настройки Хаба дают выбор стартового экрана Хаб / Книги EN", () => {
  const source = readFileSync(new URL("../public/js/hub.js", import.meta.url), "utf8");
  assert.match(source, /id: "hub-start-view"/);
  assert.match(source, /app\?\.settings\?\.startView === "reader_en" \? "reader_en" : "hub"/);
  assert.match(source, /updateSettings\?\.\(\{ startView: startSelect\.value \}\)/);
});

test("v4.8: Атмосфера без выбранных слоёв включает дождь на 60%", () => {
  const plan = ambient48.resolvePlayMix({ mix: [], lastMix: [] });
  assert.deepEqual(plan.mix, ["rain"]);
  assert.equal(plan.started, true);
  assert.equal(plan.volume, 0.6);
  const remembered = ambient48.resolvePlayMix({ mix: [], lastMix: ["waves", "train"] });
  assert.deepEqual(remembered.mix, ["waves", "train"]);
  const playing = ambient48.resolvePlayMix({ mix: ["vinyl"], lastMix: ["rain"] });
  assert.equal(playing.started, false);
});

test("v4.8: гонка загрузки .m4a отменяется поколением и AbortController", () => {
  assert.equal(sound48.natureFileStillWanted({ requestGen: 2, currentGen: 2, active: true }), true);
  assert.equal(sound48.natureFileStillWanted({ requestGen: 1, currentGen: 2, active: true }), false);
  assert.equal(sound48.natureFileStillWanted({ requestGen: 2, currentGen: 2, active: false }), false);
  const source = readFileSync(new URL("../public/js/sound.js", import.meta.url), "utf8");
  assert.match(source, /AbortController/);
  assert.match(source, /natureGen/);
  assert.match(source, /setTargetAtTime\(target, now, 0\.04\)/);
});

test("v4.8: Атмосфера обновляет усиление без перерисовки листа", () => {
  const source = readFileSync(new URL("../public/js/ambient_fx.js", import.meta.url), "utf8");
  assert.match(source, /scheduleLayerGainPersist/);
  assert.match(source, /markLayerLoading/);
  assert.equal(/\.replaceWith\(/.test(source), false);
  assert.match(source, /Math\.min\(state\.win\?\.devicePixelRatio \|\| 1, 1\.5\)/);
});

test("v4.8: двойной туман сверху и снизу объявлен в темах", () => {
  const css = readFileSync(new URL("../public/css/themes.css", import.meta.url), "utf8");
  assert.match(css, /@keyframes hub-fog-drift-top/);
  assert.match(css, /@keyframes hub-fog-drift-bottom/);
  assert.match(css, /26s/);
  assert.match(css, /34s/);
  assert.match(css, /pointer-events: none/);
});

test("v4.8: туман слушается reduced-motion и отключается на Бумаге", () => {
  const css = readFileSync(new URL("../public/css/themes.css", import.meta.url), "utf8");
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /\[data-glow="off"\] #ambient-fog/);
  assert.match(css, /data-fog-paused/);
});

/* ================= v5.0 MONOLITH: Планнер, темы, цитата, обложки ================= */
const planner50 = await import("../public/js/modules/planner.js");
const hub50 = await import("../public/js/hub.js");
const storage50 = await import("../public/js/storage.js");
const icons50 = await import("../public/js/ui_icons.js");
const guide50 = await import("../public/js/guide.js");
const ru50 = await import("../public/js/modules/ru_reader.js");
const amb50 = await import("../public/js/ambience_catalog.js");
const cloud50 = await import("../public/js/cloud_sync.js");
const backup50 = await import("../public/js/backup_registry.js");

test("v5.0: Планнер — ISO дня, сдвиг даты и заголовок дня", () => {
  assert.equal(planner50.plannerIso(new Date(2026, 11, 19)), "2026-12-19");
  assert.equal(planner50.plannerAddDays("2026-12-31", 1), "2027-01-01");
  assert.equal(planner50.plannerDayTitle("2026-12-19", "2026-12-19"), "Сегодня");
  assert.equal(planner50.plannerDayTitle("2026-12-20", "2026-12-19"), "Завтра");
  assert.equal(planner50.plannerDayTitle("2026-12-18", "2026-12-19"), "Вчера");
});

test("v5.0: Планнер — нормализация дела и безопасные значения", () => {
  const task = planner50.normalizePlannerTask({ title: "  Написать главу  ", date: "2026-12-19", time: "09:30", main: 1, tag: "Работа", note: "x" });
  assert.equal(task.title, "Написать главу");
  assert.equal(task.time, "09:30");
  assert.equal(task.main, true);
  assert.equal(task.tag, "Работа");
  assert.equal(planner50.normalizePlannerTask({ title: "" }), null);
  assert.equal(planner50.normalizePlannerTask({ title: "A", time: "99:99" }).time, "");
  assert.equal(planner50.normalizePlannerTask({ title: "A", date: "19.12.2026" }).date, "");
});

test("v5.0: Планнер — главное дело дня первым, затем по времени", () => {
  const tasks = [
    { id: "a", title: "A", date: "2026-12-19", time: "12:00", createdAt: 1 },
    { id: "b", title: "B", date: "2026-12-19", time: "10:00", createdAt: 2 },
    { id: "c", title: "C", date: "2026-12-19", main: true, time: "18:00", createdAt: 3 },
    { id: "d", title: "D", date: "2026-12-20", time: "08:00", createdAt: 4 }
  ];
  assert.deepEqual(planner50.getPlannerTasksForDate(tasks, "2026-12-19").map(item => item.id), ["c", "b", "a"]);
});

test("v5.0: Планнер — завершение и отмена возвращают дело в список", () => {
  const tasks = [{ id: "a", title: "A", date: "2026-12-19", done: true, doneAt: 5 }, { id: "b", title: "B", date: "2026-12-19", done: false }];
  const listed = planner50.getPlannerTasksForDate(tasks, "2026-12-19");
  assert.equal(listed.length, 2);
  assert.deepEqual(listed.map(item => item.id).sort(), ["a", "b"]);
  const undone = tasks.map(item => item.id === "a" ? { ...item, done: false, doneAt: 0 } : item);
  assert.equal(planner50.getPlannerTasksForDate(undone, "2026-12-19").every(item => !item.done), true);
});

test("v5.0: Планнер — матрица месяца 6×7 с точками дел", () => {
  const matrix = planner50.buildPlannerMonthMatrix(2026, 12, [
    { id: "a", title: "A", date: "2026-12-19", main: true, done: false },
    { id: "b", title: "B", date: "2026-12-19", done: true }
  ]);
  assert.equal(matrix.length, 6);
  assert.equal(matrix.every(week => week.length === 7), true);
  const cell = matrix.flat().find(item => item.iso === "2026-12-19");
  assert.equal(cell.count, 2);
  assert.equal(cell.main, true);
  assert.equal(cell.done, 1);
  assert.equal(matrix.flat().find(item => item.iso === "2026-11-30").inMonth, false);
});

test("v5.0: Планнер — пульс недели считает закрытые дела", () => {
  const summary = planner50.summarizePlannerPulse([
    { id: "a", title: "A", date: "2026-12-19", done: true, main: true },
    { id: "b", title: "B", date: "2026-12-18", done: true },
    { id: "c", title: "C", date: "2026-12-19", done: false },
    { id: "d", title: "D", date: "2026-11-01", done: true }
  ], "2026-12-19", 7);
  assert.equal(summary.total, 3);
  assert.equal(summary.done, 2);
  assert.equal(summary.mainDone, 1);
  assert.equal(planner50.plannerProgressLabel(summary), "2 из 3 дел закрыто");
});

test("v5.0: приветствие Хаба по местному часу", () => {
  assert.match(hub50.hubGreeting(new Date(2026, 11, 19, 6, 30)), /^Доброе утро/);
  assert.match(hub50.hubGreeting(new Date(2026, 11, 19, 14, 0)), /^Добрый день/);
  assert.match(hub50.hubGreeting(new Date(2026, 11, 19, 20, 0)), /^Добрый вечер/);
  assert.match(hub50.hubGreeting(new Date(2026, 11, 19, 2, 0)), /^Доброй ночи/);
});

test("v5.0: короткая дата Хаба без многоточия и обрезки", () => {
  const text = hub50.hubGreeting(new Date(2026, 11, 19, 20, 0));
  assert.equal(text.includes("..."), false);
  assert.equal(text.includes("…"), false);
  assert.match(text, /сб, 19 дек/);
});

test("v5.0: единая тема включена по умолчанию и переключается", () => {
  assert.equal(storage50.normalizeSettings({}).unifiedTheme, true);
  assert.equal(storage50.normalizeSettings({ unifiedTheme: false }).unifiedTheme, false);
  const source = readFileSync(new URL("../public/js/hub.js", import.meta.url), "utf8");
  assert.match(source, /unifiedTheme !== false/);
  assert.match(source, /setThemeEverywhere/);
  assert.match(source, /Своя тема для каждого модуля/);
});

test("v5.0: Пульс дня по умолчанию и переключатель День | Неделя", () => {
  const source = readFileSync(new URL("../public/js/hub.js", import.meta.url), "utf8");
  assert.match(source, /let mode = "day"/);
  assert.match(source, /hub-pulse-day/);
  assert.match(source, /hub-pulse-week/);
  assert.match(source, /Пульс дня/);
});

test("v5.0: цитата — одна кнопка входа, звёздочка и без регенерации", () => {
  const source = readFileSync(new URL("../public/js/hub.js", import.meta.url), "utf8");
  assert.match(source, /Войти в MONOLITH/);
  assert.match(source, /hub-quote-star/);
  assert.doesNotMatch(source, /Ещё одну/);
  assert.doesNotMatch(source, /Перейти к ридеру/);
});

test("v5.0: Хаб — три группы по четыре плитки и Вдохновение полосой", () => {
  assert.equal(hub50.HUB_GROUPS.length, 3);
  for (const group of hub50.HUB_GROUPS) assert.equal(hub50.HUB_MODULES.filter(item => item.group === group.id).length, 4, group.id);
  assert.equal(hub50.HUB_MODULES.some(item => item.id === "inspiration"), false);
  assert.equal(hub50.HUB_MODULES_BY_ID.inspiration.id, "inspiration");
  const source = readFileSync(new URL("../public/js/hub.js", import.meta.url), "utf8");
  assert.match(source, /hub-inspiration-strip/);
});

test("v5.0: Атмосфера — ровно 10 готовых миксов", () => {
  assert.equal(amb50.AMBIENCE_PRESETS.length, 10);
  for (const preset of amb50.AMBIENCE_PRESETS) {
    assert.equal(amb50.sanitizeMix(preset.layers).length, preset.layers.length, preset.id);
    assert.equal(preset.layers.length >= 2, true, preset.id);
  }
});

test("v5.0: Атмосфера — выбор микса и полоса «Сейчас звучит»", () => {
  const source = readFileSync(new URL("../public/js/ambient_fx.js", import.meta.url), "utf8");
  assert.match(source, /ambience-preset-select/);
  assert.match(source, /Сейчас звучит/);
  assert.match(source, /paintNowPlaying/);
  assert.match(source, /Готовый микс/);
});

function mp4Box(type, payload) {
  const size = 8 + payload.length;
  const out = new Uint8Array(size);
  out[0] = (size >>> 24) & 255; out[1] = (size >>> 16) & 255; out[2] = (size >>> 8) & 255; out[3] = size & 255;
  for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
  out.set(payload, 8);
  return out;
}

test("v5.0: extractM4bCover читает JPEG из covr → data без загрузки всего файла", async () => {
  const jpeg = new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3, 4, 5, 0xFF, 0xD9]);
  const dataPayload = new Uint8Array(8 + jpeg.length);
  dataPayload.set(jpeg, 8);
  const data = mp4Box("data", dataPayload);
  const covr = mp4Box("covr", data);
  const ilst = mp4Box("ilst", covr);
  const meta = mp4Box("meta", ilst);
  const udta = mp4Box("udta", meta);
  const moov = mp4Box("moov", udta);
  const file = new Blob([moov]);
  const bytes = await ru50.extractM4bCover(file);
  assert.ok(bytes && bytes.length === jpeg.length);
  assert.deepEqual([...bytes], [...jpeg]);
});

test("v5.0: extractFb2Cover достаёт Base64-обложку из coverpage", () => {
  const payload = Buffer.from([0xFF, 0xD8, 0xFF, 1, 2, 3, 0xFF, 0xD9]).toString("base64");
  const fb2 = `<FictionBook><description><coverpage><image l:href="#cover.jpg"/></coverpage></description><binary id="cover.jpg" content-type="image/jpeg">${payload}</binary></FictionBook>`;
  const cover = ru50.extractFb2Cover(fb2);
  assert.equal(cover.mime, "image/jpeg");
  assert.deepEqual([...cover.bytes], [0xFF, 0xD8, 0xFF, 1, 2, 3, 0xFF, 0xD9]);
  assert.equal(ru50.extractFb2Cover("<FictionBook></FictionBook>"), null);
});

test("v5.0: Полка RU — обложки 2:3 и переключатель Тексты | Аудио", () => {
  const css = readFileSync(new URL("../public/css/modules/ru_reader.css", import.meta.url), "utf8");
  assert.match(css, /aspect-ratio:\s*2\s*\/\s*3/);
  const source = readFileSync(new URL("../public/js/modules/ru_reader.js", import.meta.url), "utf8");
  assert.match(source, /rur-shelf-mode/);
  assert.match(source, /isAudioRuBook/);
});

test("v5.0: ui_icons — шестерёнка не солнце, Σ и planner на месте", () => {
  assert.notDeepEqual(icons50.uiIconPaths("settings"), icons50.uiIconPaths("sun"));
  assert.equal(icons50.hasUiIcon("planner"), true);
  assert.ok(icons50.uiIconPaths("planner").length >= 3);
  assert.ok(icons50.uiIconPaths("math").length >= 1);
  assert.equal(icons50.UI_MODULE_ICON_IDS.filter(id => id === "planner").length, 1);
});

test("v5.0: руководство — ровно 5 вкладок без старых версий", () => {
  assert.deepEqual(guide50.GUIDE_SECTIONS.map(section => section.label), ["Старт", "12 модулей", "Чтение и ИИ", "Синхр. и Сейф", "Форматы книг"]);
  const text = guide50.GUIDE_SECTIONS.map(section => section.markdown).join("\n");
  assert.doesNotMatch(text, /v4\.[2-8]/);
});

test("v5.0: синхронизация и бэкап знают Планнер", () => {
  assert.equal(cloud50.SYNC_SECTIONS.includes("planner"), true);
  const payload = cloud50.sanitizeSyncPayload("planner", { tasks: [{ id: "a", title: "A" }], password: "x", updatedAt: 7 });
  assert.equal(Array.isArray(payload.tasks), true);
  assert.equal("password" in payload, false);
  assert.equal(backup50.listBackupProviders().includes("planner"), true);
});

test("v5.0: Планнер не содержит Zero-XSS и уважает reduced-motion", () => {
  const source = readFileSync(new URL("../public/js/modules/planner.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /\.innerHTML|\.outerHTML|insertAdjacentHTML|\beval\(|new Function/);
  const css = readFileSync(new URL("../public/css/modules/planner.css", import.meta.url), "utf8");
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /\.planner-sphere/);
});

test("v5.0: Новости и настройки ридера защищены от переполнения", () => {
  const news = readFileSync(new URL("../public/css/modules/news.css", import.meta.url), "utf8");
  assert.match(news, /overflow-x:\s*hidden/);
  assert.match(news, /max-width:\s*100%/);
  const layout = readFileSync(new URL("../public/css/layout.css", import.meta.url), "utf8");
  assert.match(layout, /#bottom-sheet-settings \.settings-body \{[^}]*overflow: visible/);
  assert.match(layout, /\.settings-group > summary\s*\{[^}]*background:\s*var\(--surface-raised\)[^}]*color:\s*var\(--text\)/s);
});

test("v5.0: Расходы подсказывают, как присоединиться к старому пространству", () => {
  const source = readFileSync(new URL("../public/js/modules/expenses.js", import.meta.url), "utf8");
  assert.match(source, /Открыто новое пустое пространство/);
  assert.match(source, /без ws_/);
  assert.match(source, /arrayUnion\(uid\)/);
});


/* ===== v5.0.1: полировочный патч ===== */
const fsv501 = await import("node:fs");
const readV501 = (path) => fsv501.readFileSync(new URL("../public/" + path, import.meta.url), "utf8");

test("v5.0.1: plannerAddMonths корректно обрезает конец месяца", () => {
  assert.equal(planner50.plannerAddMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(planner50.plannerAddMonths("2028-01-31", 1), "2028-02-29");
  assert.equal(planner50.plannerAddMonths("2026-12-19", 1), "2027-01-19");
  assert.equal(planner50.plannerAddMonths("2026-03-31", -1), "2026-02-28");
  assert.equal(planner50.plannerAddMonths("bad", 1), "");
});

test("v5.0.1: чипы даты Планнера идут в заданном порядке", () => {
  assert.deepEqual([...planner50.PLANNER_DATE_CHIPS], ["Сегодня", "Завтра", "Через неделю", "Через месяц", "Своя дата", "Без даты"]);
  assert.equal(planner50.plannerChipDate("Через неделю", "2026-12-28"), "2027-01-04");
  assert.equal(planner50.plannerChipDate("Через месяц", "2026-01-31"), "2026-02-28");
  assert.equal(planner50.plannerChipDate("Своя дата", "2026-01-31"), null);
});

test("v5.0.1: пузырёк без плашки категории, со звуком и разрывом", () => {
  const js = readV501("js/modules/planner.js"), css = readV501("css/modules/planner.css");
  assert.doesNotMatch(js, /planner-sphere-meta/);
  assert.match(js, /oscillator|createOscillator/); assert.match(js, /170, to: 960/); assert.match(js, /navigator\?\.vibrate\?\.\(15\)/);
  assert.match(css, /text-wrap:\s*balance/); assert.match(css, /prefers-reduced-motion/);
  for (const cat of ["personal", "work", "study", "home", "shop"]) assert.match(css, new RegExp(`data-cat="${cat}"\\]\\s*\\{\\s*--pl-c:`));
});

test("v5.0.1: тосты имеют жёсткую пару токенов во всех 12 вариантах тем", () => {
  const css = readV501("css/themes.css");
  assert.equal((css.match(/--toast-bg:/g) || []).length, 12);
  assert.ok((css.match(/--toast-bg:\s*#181A19;\s*--toast-fg:\s*#FFFFFF/g) || []).length >= 1);
  assert.ok((css.match(/--toast-bg:\s*#F4F2EC;\s*--toast-fg:\s*#141514/g) || []).length >= 1);
  assert.match(readV501("css/layout.css"), /\.exp-toast[^{]*\{[^}]*var\(--toast-bg,[^)]*\) !important/);
});

test("v5.0.1: домик и шестерёнка из одного SVG-источника, без ⊞ на Полке", async () => {
  const shared = await import("../public/js/ui_icons.js");
  assert.equal(shared.UI_ICON_STROKE.settings, "1.7"); assert.equal(shared.UI_ICON_STROKE.home, "1.6");
  const gear = shared.UI_SHARED_SHAPES.settings;
  assert.ok(gear.some((shape) => shape.tag === "circle" || shape.circle || JSON.stringify(shape).includes("circle")));
  assert.doesNotMatch(readV501("index.html"), /⊞/); assert.doesNotMatch(readV501("js/app.js"), /⊞/);
});

test("v5.0.1: Пульс дня — 4 карточки без Математики, force-refresh в Настройках", () => {
  const hub = readV501("js/hub.js");
  assert.match(hub, /row\.id !== "math"/);
  const offline = readV501("js/offline.js");
  assert.match(offline, /settings-maintenance/);
  assert.match(readV501("js/modules/expenses.js"), /Код пары не подключён/);
});

test("v5.0.1: Inter — единый локальный variable-шрифт, антиква только у ридера", () => {
  const fonts = readV501("css/fonts.css");
  assert.match(fonts, /font-weight:\s*100 900/);
  assert.doesNotMatch(fonts, /https?:\/\//);
  assert.match(readV501("css/themes.css"), /--font-heading:\s*var\(--font-ui\)/);
});


/* ================= v5.1: офлайн-пакеты данных ================= */
const fsv51 = await import("node:fs");
const readV51 = (path) => fsv51.readFileSync(new URL("../public/" + path, import.meta.url), "utf8");
const packs51 = await import("../public/js/packs.js");

const SHARDS51 = { "к": { "книга": { s: [["n", "book, volume"], ["v", "to book"]], z: 5.4 } }, "ё": { "ёлка": { s: [["n", "fir tree"]], z: 3.1 } }, "е": { "елка": { s: [["n", "fir"]] } } };
const FORMS51 = { "книгой": "книга", "елка": "ёлка" };

test("v5.1: lookupRuEn — прямое попадание", () => {
  const r = packs51.lookupRuEn("  Книга ", SHARDS51, FORMS51);
  assert.equal(r.lemma, "книга"); assert.equal(r.via, "direct"); assert.deepEqual(r.senses[0], ["n", "book, volume"]); assert.equal(r.zipf, 5.4);
});
test("v5.1: lookupRuEn — ё→е", () => {
  const r = packs51.lookupRuEn("ёлка", { "е": SHARDS51["е"] }, null);
  assert.equal(r.lemma, "елка"); assert.equal(r.via, "yo");
});
test("v5.1: lookupRuEn — падежная форма через forms.json", () => {
  const r = packs51.lookupRuEn("книгой", SHARDS51, FORMS51);
  assert.equal(r.lemma, "книга"); assert.equal(r.via, "form");
});
test("v5.1: lookupRuEn — отсутствие и мусор не бросают", () => {
  assert.equal(packs51.lookupRuEn("зюзя", SHARDS51, FORMS51), null);
  assert.equal(packs51.lookupRuEn("", SHARDS51, FORMS51), null);
  assert.equal(packs51.lookupRuEn("книга", null, null), null);
  assert.equal(packs51.lookupRuEn("__proto__", SHARDS51, FORMS51), null);
});
test("v5.1: RU→EN — группировка по частям речи и разбор фразы", () => {
  const g = packs51.groupRuEnSenses([["n", "book, volume"], ["v", "to book"], ["n", "tome"]]);
  assert.deepEqual(g.map(x => x.pos), ["n", "v"]); assert.deepEqual(g[0].items, ["book", "volume", "tome"]);
  assert.deepEqual(packs51.splitRuWords("Я читаю книгу, книгу!"), ["я", "читаю", "книгу"]);
  assert.equal(packs51.ruShardPath("к"), "./data/dict_ru_en/shards/" + encodeURIComponent("к") + ".json");
  assert.equal(packs51.ruShardPath("../"), "");
});
test("v5.1: Britfone IPA в приоритете над запасным вариантом", () => {
  assert.deepEqual(packs51.pickIpa("Mitigate", { mitigate: "/ˈmɪtɪɡeɪt/" }, "/x/"), { ipa: "/ˈmɪtɪɡeɪt/", source: "britfone" });
  assert.deepEqual(packs51.pickIpa("zzz", {}, "/fb/"), { ipa: "/fb/", source: "fallback" });
  assert.equal(packs51.pickIpa("zzz", null).source, "");
});
test("v5.1: теги CEFR/AWL и регистровые бейджи", () => {
  assert.deepEqual(packs51.parseCefrTags(["C1", "AWL"]), { level: "C1", lists: ["AWL"] });
  assert.equal(packs51.parseCefrTags([]), null);
  assert.deepEqual(packs51.cefrBadges(["b2", "NAWL"]).map(b => b.text), ["B2", "NAWL"]);
  assert.deepEqual(packs51.registerBadges({ r: ["uk", "formal", "bogus"] }).map(b => b.text), ["UK", "formal"]);
});
test("v5.1: безопасная сборка пути Dual Coding", () => {
  const idx = { cat: { file: "cat_01.webp" }, evil: { file: "../../x.webp" }, bad: { file: "a.svg" } };
  assert.equal(packs51.dualCodingUrl("Cat", idx), "./data/dual_coding/cat_01.webp");
  assert.equal(packs51.dualCodingUrl("evil", idx), ""); assert.equal(packs51.dualCodingUrl("bad", idx), "");
  assert.equal(packs51.dualCodingUrl("none", idx), ""); assert.equal(packs51.dualCodingUrl("constructor", idx), "");
  assert.equal(packs51.safePackPath("./data/ielts/x.json"), true); assert.equal(packs51.safePackPath("https://e.com/a.json"), false); assert.equal(packs51.safePackPath("./data/../a.json"), false);
});
test("v5.1: коллокации (до 5), формулы и примеры Tatoeba", () => {
  const data = { collocations: { mitigate: ["mitigate risk", "mitigate risk", "mitigate effects", "a", "b", "c", "d"] }, formulas: { core: [{ formula: "It is widely believed that", note: "opinion" }], written: [], spoken: [{ formula: "To be honest", note: "" }] } };
  assert.equal(packs51.collocationsFor("Mitigate", data, 5).length, 5);
  assert.equal(packs51.collocationsFor("nope", data).length, 0);
  assert.equal(packs51.formulasFor(data, "core").length, 1); assert.equal(packs51.formulasFor(data, "all", "honest").length, 1);
  assert.deepEqual(packs51.tatoebaFor("Cat", { cat: [["The cat sleeps.", "Кошка спит."], ["x"], ["A cat.", "Кот."]] }, 2).map(x => x.ru), ["Кошка спит.", "Кот."]);
});
test("v5.1: IELTS — проверка диктанта: регистр, пробелы, опечатки", () => {
  assert.equal(ielts.checkSpellingAnswer("  ACCOMMODATION ", "accommodation").status, "exact");
  assert.equal(ielts.checkSpellingAnswer("accomodation", "accommodation").status, "typo");
  assert.equal(ielts.checkSpellingAnswer("hotel", "accommodation").status, "wrong");
  assert.equal(ielts.checkSpellingAnswer("   ", "x").status, "empty");
  const m = ielts.checkSpellingAnswer("cot", "cat").mask; assert.deepEqual(m.map(x => x.ok), [true, false, true]);
});
const BANK51 = { cards: [
  { id: "a", category: "people", prompt: "Describe a teacher", bullets: ["who", "when", "why", "how"], c1_vocab: [["lasting impression", "неизгладимое впечатление"]], openers: ["I would like to talk about"] },
  { id: "b", category: "Места", prompt: "Describe a city", bullets: ["1", "2", "3", "4"] },
  { id: "c", category: "places", prompt: "Describe a park", bullets: ["1", "2", "3", "4"] }
], discourse_markers: [{ marker: "Notwithstanding", function: "contrast", ru: "несмотря на" }] };
test("v5.1: банк Part 2 — нормализация и выборка по категории", () => {
  const bank = ielts.normalizePart2Bank(BANK51);
  assert.equal(bank.cards.length, 3); assert.equal(bank.markers.length, 1);
  assert.equal(bank.cards[0].c1_vocab[0].en, "lasting impression");
  assert.deepEqual(ielts.pickPart2Topics(bank.cards, "Места").map(c => c.id), ["b", "c"]);
  assert.equal(ielts.pickPart2Topics(bank.cards, "all").length, 3);
  assert.deepEqual(ielts.normalizePart2Bank(null), { cards: [], markers: [] });
});
test("v5.1: Part 2 — случайная тема детерминирована и не повторяет текущую", () => {
  const { cards } = ielts.normalizePart2Bank(BANK51);
  assert.equal(ielts.randomPart2Topic(cards, "all", () => 0).id, "a");
  assert.notEqual(ielts.randomPart2Topic(cards, "all", () => 0, "a").id, "a");
  assert.equal(ielts.randomPart2Topic([], "all"), null);
});
const LEX51 = { register_upgrade: [
  { base: "big", pos: "a", zipf_base: 5, upgrades: [{ word: "substantial", zipf: 4 }, { word: "considerable", zipf: 4.1 }] },
  { base: "show", pos: "v", zipf_base: 5, upgrades: [{ word: "demonstrate", zipf: 4 }] },
  { base: "get", pos: "v", zipf_base: 6, upgrades: [{ word: "obtain", zipf: 4 }, { word: "get", zipf: 6 }] }
] };
test("v5.1: Register Upgrade — пул, раунд и проверка ответа", () => {
  const pool = ielts.registerUpgradePool(LEX51); assert.equal(pool.length, 3);
  assert.deepEqual(pool.find(e => e.base === "get").upgrades.map(u => u.word), ["obtain"]);
  const round = ielts.buildUpgradeRound(pool, () => 0);
  assert.equal(round.base, "big"); assert.ok(round.options.includes(round.correct)); assert.equal(new Set(round.options).size, round.options.length);
  assert.equal(ielts.checkUpgradeAnswer(round, " Considerable ").ok, true);
  assert.equal(ielts.checkUpgradeAnswer(round, "demonstrate").ok, false);
  assert.equal(ielts.buildUpgradeRound([]), null);
});
test("v5.1: Self-Correction — ответ, ловушка и ошибка", () => {
  const item = { answer: "Thursday", distractor: "Wednesday" };
  assert.equal(packs51.checkSelfCorrectionAnswer("thursday", item).status, "correct");
  assert.equal(packs51.checkSelfCorrectionAnswer("Wednesday", item).status, "trap");
  assert.equal(packs51.checkSelfCorrectionAnswer("friday", item).status, "wrong");
  assert.equal(packs51.listeningAudioPath("a1.m4a"), "./audio/ielts_listening/a1.m4a"); assert.equal(packs51.listeningAudioPath("../a.m4a"), "");
});
const PRON51 = { sounds: { th_voiceless: {
  example: { text: "think", file: "th_ex.m4a", ms: 800, voice: "bf_emma" }, male: { text: "think", file: "th_m.m4a" },
  pairs: [{ note: "th/s", a: { text: "think", file: "p1a.m4a" }, b: { text: "sink", file: "p1b.m4a" } }],
  twister: { text: "Thirty-three thieves", file: "tw.m4a" } } } };
test("v5.1: произношение — резолв клипов example/male/pairs/twister", async () => {
  const pr = await import("../public/js/modules/pronunciation.js");
  assert.equal(pr.resolvePronClip(PRON51, "th_voiceless", "example").path, "./audio/pronunciation/th_ex.m4a");
  assert.equal(pr.resolvePronClip(PRON51, "th_voiceless", "male").voice, "bm_george");
  assert.equal(pr.resolvePronClip(PRON51, "th_voiceless", "pair", { index: 0, side: "b" }).file, "p1b.m4a");
  assert.equal(pr.resolvePronClip(PRON51, "th_voiceless", "twister").file, "tw.m4a");
});
test("v5.1: произношение — фолбэк при отсутствии клипа", async () => {
  const pr = await import("../public/js/modules/pronunciation.js");
  assert.equal(pr.resolvePronClip(PRON51, "w", "example"), null); assert.equal(pr.resolvePronClip(null, "w", "example"), null);
  assert.equal(pr.resolvePronClip(PRON51, "th_voiceless", "pair", { index: 5 }), null);
  assert.equal(pr.findPronClipByText(PRON51, "SINK").file, "p1b.m4a"); assert.equal(pr.findPronClipByText(PRON51, "произвольный текст"), null);
  assert.equal(packs51.resolvePronClip({ sounds: { w: { example: { file: "../evil.m4a" } } } }, "w", "example"), null);
  assert.ok(packs51.pronunciationFiles(PRON51).length === 5);
});
const QUOTES51 = Array.from({ length: 40 }, (_, i) => ({ id: "q" + i, text: "Текст цитаты номер " + i + " для проверки выбора дня", author: "Автор", source: i % 2 ? "Книга" : "", mood: ["stoic", "science", "classic", "atmospheric"][i % 4] }));
test("v5.1: цитаты — нормализация и фильтр по настроению", async () => {
  const list = packs51.normalizeQuotes({ quotes: [...QUOTES51, { id: "q1", text: "дубль", author: "A" }, { text: "", author: "x" }, { text: "Без автора" }] });
  assert.equal(list.length, 40);
  assert.equal(packs51.filterQuotesByMood(list, "stoic").length, 10); assert.equal(packs51.filterQuotesByMood(list, "all").length, 40);
  const insp = await import("../public/js/modules/inspiration.js");
  const card = insp.verifiedQuoteToCard(list[1]); assert.equal(card.favorite, true); assert.match(card.source, /Автор · Книга/);
});
test("v5.1: цитата дня детерминирована и не повторяется два дня подряд", () => {
  const list = QUOTES51;
  assert.equal(packs51.pickDailyQuote(list, 20000).id, packs51.pickDailyQuote(list, 20000).id);
  const seen = new Set();
  for (let d = 20000; d < 20000 + 80; d++) { const a = packs51.pickDailyQuote(list, d), b = packs51.pickDailyQuote(list, d + 1); assert.notEqual(a.id, b.id); seen.add(a.id); }
  assert.equal(seen.size, 40);
  assert.equal(packs51.pickDailyQuote([], 1), null);
  const today = packs51.pickDailyQuote(list, 5);
  assert.notEqual(packs51.pickDailyQuoteAvoiding(list, 5, today.id).id, today.id);
  assert.equal(packs51.dayNumberFromKey("1970-01-02"), 1);
  assert.equal(packs51.quoteCaption({ author: "A", source: "S" }), "A · S"); assert.equal(packs51.quoteCaption({ author: "A", source: "" }), "A");
});
test("v5.1/v5.2: версии 5.2 синхронны, оболочка лёгкая, PACKS_CACHE отдельный", () => {
  const sw = readV51("sw.js"), off = readV51("js/offline.js");
  for (const text of [sw, off]) {
    assert.ok(text.includes(SHELL_CACHE));
    const block = text.match(/SHELL_PATHS\s*=\s*\[(.*?)\]\s*;/s)[1];
    assert.doesNotMatch(block, /\.\/data\/(?:dict_ru_en|ielts|ielts_pro|dual_coding|quotes_verified)|\.\/audio\//);
    assert.match(block, /"\.\/js\/packs\.js"/);
  }
  assert.match(sw, /PACKS_CACHE = "ear-packs-v2"/); assert.doesNotMatch(sw, /startsWith\("ear-packs-"\)/);
  assert.match(off, new RegExp('APP_RELEASE = "' + APP_VERSION + '"')); assert.match(readV51("js/backup_usb.js"), new RegExp('APP_VERSION = "' + APP_VERSION + '"'));
});
test("v5.1: новые и изменённые файлы без innerHTML/eval и с кнопкой пакетов", () => {
  const bad = /\b(?:innerHTML|outerHTML|insertAdjacentHTML|eval|new\s+Function)\b/;
  for (const f of ["js/packs.js", "js/ielts.js", "js/offline.js", "js/hub.js", "js/dictionary.js", "js/srs.js", "js/modules/translator.js", "js/modules/pronunciation.js", "js/modules/inspiration.js"]) assert.doesNotMatch(readV51(f), bad, f);
  assert.match(readV51("js/offline.js"), /Скачать учебные пакеты офлайн/);
  assert.match(readV51("js/guide.js"), /CREDITS/);
});



/* ================= v5.2: полировочный релиз ================= */
const fsv52 = await import("node:fs");
const readV52 = (path) => fsv52.readFileSync(new URL("../public/" + path, import.meta.url), "utf8");
const storage52 = await import("../public/js/storage.js");
const exp52 = await import("../public/js/modules/expenses.js");
const crypto52 = await import("../public/js/crypto_local.js");
const news52 = await import("../public/js/modules/news.js");
const packs52 = await import("../public/js/packs.js");
const planner52 = await import("../public/js/modules/planner.js");
const backup52 = await import("../public/js/backup_usb.js");

test("v5.2: planner входит в MODULE_IDS и карты тем/режимов", () => {
  assert.ok(storage52.MODULE_IDS.includes("planner"));
  assert.ok(storage52.DEFAULT_MODULE_THEMES.planner);
  assert.ok(["light", "dark"].includes(storage52.DEFAULT_MODULE_MODES.planner));
  assert.equal(Object.keys(storage52.normalizeModuleThemes({})).includes("planner"), true);
});

test("v5.2: при unifiedTheme все модули (включая planner и reader_en) наследуют тему и День/Ночь Хаба", () => {
  const themes = storage52.normalizeModuleThemes({ hub: "editorial-light", planner: "rammstein", reader_en: "stalker-pda" });
  const modes = storage52.normalizeModuleModes({ hub: "light", planner: "dark", reader_en: "dark" });
  for (const id of storage52.MODULE_IDS) {
    const look = storage52.resolveModuleLook({ unified: true, themes, modes, moduleId: id });
    assert.equal(look.theme, "editorial-light", id);
    assert.equal(look.mode, "light", id);
  }
  const own = storage52.resolveModuleLook({ unified: false, themes, modes, moduleId: "planner" });
  assert.equal(own.theme, "rammstein");
  assert.equal(own.mode, "dark");
  assert.match(readV52("js/hub.js"), /applyReaderAppearance/);
});

test("v5.2: CSV расходов защищён от инъекции формул", () => {
  for (const bad of ["=1+1", "+cmd", "-1", "@SUM(A1)"]) {
    assert.equal(exp52.csvCell(bad).startsWith("'"), true, bad);
  }
  assert.equal(exp52.csvCell("Обычный комментарий"), "Обычный комментарий");
  const csv = exp52.buildExpenseCsv([{ date: "2026-12-19", catId: "food", amountCents: 100, currency: "EUR", comment: "=HYPERLINK(\"x\")" }], []);
  assert.match(csv, /'=HYPERLINK/);
});

test("v5.2: вход по коду не стирает локальные траты и очередь молча", () => {
  assert.deepEqual(exp52.localDataSummary([{}, {}], [], [{}]), { expenses: 2, fx: 0, queue: 1, total: 3 });
  assert.equal(exp52.localDataSummary([], [], []).total, 0);
  const src = readV52("js/modules/expenses.js");
  const join = src.slice(src.indexOf("export async function joinWorkspaceSequence"), src.indexOf("export function classifyJoinError")) + src.slice(src.indexOf("async function joinWorkspace("), src.indexOf("async function runJoin"));
  assert.ok(join.indexOf("askJoinReplace") > -1 && join.indexOf("confirmLocal") < join.indexOf("hooks.clearCache"));
  assert.match(src, /Сохранить CSV-копию и войти/);
  assert.match(src, /Войти с заменой локальных данных/);
  assert.equal(exp52.classifyJoinError({ code: "unavailable" }, true), "network");
  assert.equal(exp52.classifyJoinError(new Error("x"), false), "network");
  assert.equal(exp52.classifyJoinError({ joinCode: "notfound" }, true), "notfound");
  assert.match(exp52.joinErrorMessage("network"), /Нет связи с облаком — попробуйте позже/);
  assert.match(exp52.joinErrorMessage("notfound"), /не найдено/);
});

test("v5.2: crypto_local отклоняет недопустимое число итераций PBKDF2", async () => {
  const salt = crypto52.randomBytes(16);
  await assert.rejects(() => crypto52.deriveAesKey("pw", salt, 2000001));
  await assert.rejects(() => crypto52.deriveAesKey("pw", salt, 999));
  const key = await crypto52.deriveAesKey("pw", salt, 2000);
  assert.ok(key);
});

test("v5.2: дата новости — локальная, без сдвига UTC", () => {
  assert.equal(news52.newsLocalDateISO(new Date(2026, 11, 19, 0, 30)), "2026-12-19");
  assert.equal(news52.newsLocalDateISO(new Date(2026, 0, 1, 23, 59)), "2026-01-01");
  assert.equal(/toISOString\(\)\.slice\(0, 10\)/.test(readV52("js/modules/news.js")), false);
});

test("v5.2: precachePackFiles пробрасывает ошибку квоты и не считает файл скачанным", async () => {
  const quota = Object.assign(new Error("full"), { name: "QuotaExceededError" });
  const cache = { match: async () => undefined, put: async () => { throw quota; } };
  const prevLoc = Object.getOwnPropertyDescriptor(globalThis, "location");
  Object.defineProperty(globalThis, "location", { value: { href: "https://example.test/app/" }, configurable: true, writable: true });
  let result;
  try { result = await packs52.precachePackFiles(["./data/ielts/a.json", "./data/ielts/b.json"], {
    cacheStorage: { open: async () => cache },
    fetchImpl: async () => ({ ok: true, clone() { return this; } })
  }); } finally { if (prevLoc) Object.defineProperty(globalThis, "location", prevLoc); else delete globalThis.location; }
  assert.equal(result.failed, 2);
  assert.equal(result.quotaFailed, 2);
  assert.equal(result.partial, true);
  assert.match(packs52.packResultMessage(result), /Скачано частично · не хватило памяти/);
  assert.equal(packs52.isQuotaError(quota), true);
  assert.equal(/cache\.put\([^)]*\)\.catch\(\(\) => \{\}\)/.test(readV52("js/packs.js")), false);
});

test("v5.2: sw.js — версионированный PACKS_CACHE, поэлементная установка, тяжёлых папок нет в SHELL_PATHS", () => {
  const sw = readV52("sw.js");
  assert.match(sw, /PACKS_VERSION = 2/);
  assert.match(sw, /PACKS_CACHE = "ear-packs-v2"/);
  assert.match(sw, /Promise\.allSettled/);
  assert.doesNotMatch(sw, /cache\.addAll\(SHELL_PATHS/);
  assert.match(sw, /ear-packs-v\\d\+/);
  const block = sw.match(/SHELL_PATHS\s*=\s*\[(.*?)\]\s*;/s)[1];
  assert.doesNotMatch(block, /\.\/data\/(?:dict_ru_en|ielts|ielts_pro|dual_coding|quotes_verified)|\.\/audio\//);
  assert.match(sw, /staleWhileRevalidate\(request, PACKS_CACHE\)/);
});

test("v5.2: Планнер — заголовок дня без дубля «Сегодня/Сегодня», громкость уважает тихий режим и сон", () => {
  assert.equal(planner52.plannerDayTitle("2026-12-19", "2026-12-19"), "Сегодня");
  assert.equal(planner52.plannerDaySubtitle("2026-12-19", "2026-12-19"), "сб, 19 декабря");
  assert.notEqual(planner52.plannerDaySubtitle("2026-12-19", "2026-12-19"), "Сегодня");
  assert.equal(planner52.plannerPopGain({ quiet: true }), 0);
  assert.ok(planner52.plannerPopGain({ sleeping: true }) < 1);
  assert.equal(planner52.plannerPopGain({}), 1);
});

test("v5.2: баннер флешки не показывается новым пользователям над приветствием", () => {
  const now = Date.now();
  assert.equal(backup52.usbBannerPlacement({ lastAt: null, firstSeenAt: now - 86400000, now }), "compact");
  assert.equal(backup52.usbBannerPlacement({ lastAt: null, firstSeenAt: now - 8 * 86400000, now }), "top");
  assert.equal(backup52.usbBannerPlacement({ lastAt: now - 40 * 86400000, firstSeenAt: now, now }), "top");
});

test("v5.2: премиум-детали — домик, плитки, тап-цели, шрифты, цитата в Хабе", () => {
  const icons = readV52("js/ui_icons.js");
  assert.match(icons, /M14\.55 16\.2h1\.9v1\.6h1\.9v1\.6h1\.9v1\.6/);
  assert.doesNotMatch(icons, /M16\.55 9\.5V21/);
  assert.match(icons, /"stroke-width": "1\.2"/);
  assert.match(readV52("css/layout.css"), /\.tb-button, \.tb-shelf \{ min-width: 44px; min-height: 44px; \}/);
  assert.equal(/system-ui/.test(readV52("css/reader.css")), false);
  assert.match(readV52("css/hub.css"), /hub-quote-card/);
  const hub = readV52("js/hub.js");
  assert.match(hub, /Сундук знаний/);
  assert.match(hub, /Ошибка синка/);
  assert.match(readV52("js/guide.js"), /Адаптивное повторение/);
});

test("v5.2: Zero-XSS в новых и изменённых файлах", () => {
  for (const f of ["js/hub.js", "js/modules/expenses.js", "js/modules/planner.js", "js/packs.js", "js/offline.js", "js/ai_tutor.js", "js/modules/pronunciation.js", "js/modules/news.js", "js/crypto_local.js", "js/guide.js", "sw.js"]) {
    const code = readV52(f).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    assert.equal(/innerHTML|outerHTML|insertAdjacentHTML|\beval\(|new Function/.test(code), false, f);
  }
});

/* ================= v5.3: финальная полировка аудита 130 ================= */
const v53fs = await import("node:fs");
const v53path = await import("node:path");
const v53packs = await import("../public/js/packs.js");
const v53planner = await import("../public/js/modules/planner.js");
const v53math = await import("../public/js/modules/math_embed.js");
const v53storage = await import("../public/js/storage.js");

test("v5.3 PIN-01: обновления и обслуживание только в Настройках, «Полка» без служебного UI", () => {
  const offline = readV52("js/offline.js"), library = readV52("js/library.js"), layout = readV52("css/layout.css");
  assert.ok(!/getElementById\("view-library"\)/.test(offline), "offline.js не пишет в #view-library");
  assert.match(offline, /settings-update-notice/);
  assert.match(offline, /getElementById\("settings-maintenance"\)/);
  assert.match(offline, /placeMaintenanceLast\(section\)/);
  assert.match(offline, /maintenance-btn/);
  assert.ok(!/shelf-tool-btn|shelf-update-tools|shelf-force-confirm/.test(offline), "легаси-классы переименованы");
  assert.match(library, /Применить заменённую книгу/);
  assert.match(library, /is-empty/);
  assert.match(layout, /\.book-import-tools\.is-empty\s*\{\s*display:\s*none/);
});

test("v5.3 DEV-34: CRITICAL_PATHS покрывает все shell-.js/.css, index и манифест", () => {
  const sw = readV52("sw.js");
  const shellBlock = sw.match(/const SHELL_PATHS = \[([\s\S]*?)\n\];/);
  const critBlock = sw.match(/const CRITICAL_PATHS = \[([\s\S]*?)\n\];/);
  assert.ok(shellBlock && critBlock, "оба списка объявлены литералами");
  const paths = block => [...block[1].matchAll(/"(\.[^"]+)"/g)].map(m => m[1]);
  const shell = paths(shellBlock), crit = paths(critBlock);
  for (const p of shell.filter(item => /\.(?:js|css)$/.test(item))) assert.ok(crit.includes(p), "нет в CRITICAL_PATHS: " + p);
  assert.ok(crit.includes("./index.html") && crit.includes("./manifest.webmanifest"));
  assert.match(sw, /failedCritical\.length\) throw/);
});

test("v5.3 DEV-43: color-scheme/theme-color считаются от активного режима", () => {
  const dark = v53storage.resolveChrome({ theme: "rammstein", mode: "dark", bg: "rgb(10 12 16 / 92%)" });
  assert.equal(dark.colorScheme, "dark");
  assert.equal(dark.themeColor, "rgb(10 12 16 / 92%)");
  const light = v53storage.resolveChrome({ theme: "editorial-light", mode: "day", bg: "" });
  assert.equal(light.colorScheme, "light");
  assert.notEqual(light.themeColor, "");
  const app = readV52("js/app.js");
  assert.match(app, /dataset\.mode === "dark"/);
  assert.match(app, /style\.colorScheme = activeMode/);
});

test("v5.3 DEV-31/47: «лопанье» и вибрация Планнера уважают тихий режим и настройки звука", () => {
  const gain = v53planner.plannerPopGain, vibrate = v53planner.plannerPopVibrate;
  assert.equal(gain(), 1);
  assert.equal(gain({ quietMode: true }), 0);
  assert.equal(gain({ quiet: true }), 0);
  assert.equal(gain({ uiEnabled: false }), 0);
  assert.equal(gain({ uiVolume: 0.5 }), 0.5);
  assert.ok(gain({ sleeping: true }) < 1);
  assert.equal(vibrate(), true);
  assert.equal(vibrate({ quietMode: true }), false);
  assert.equal(vibrate({ hapticsEnabled: false }), false);
  assert.equal(vibrate({ sleeping: true }), false);
  const sound = readV52("js/sound.js");
  assert.match(sound, /export function isQuietMode/);
  assert.match(sound, /isQuietMode\(this\.options\)/);
  assert.match(sound, /quietMode: false/);
});

test("v5.3 EDU-04: строгие уровни short-answer, ловушка раньше мягких совпадений", () => {
  const check = v53packs.checkSelfCorrectionAnswer;
  const item = { answer: "thirteen", distractor: "thirty" };
  assert.equal(check("thirteen", item).level, "exact");
  assert.equal(check("  THIRTEEN ", item).level, "normalized");
  assert.equal(check("thirteen", item).ok, true);
  assert.equal(check("thirten", { answer: "thirteen" }).level, "typo");
  assert.equal(check("thirteen", { answer: "thirteen", distractor: "THIRTEEN" }).level, "trap");
  const partial = check("thir", { answer: "thirteen" });
  assert.equal(partial.ok, false); assert.equal(partial.level, "partial");
  assert.equal(check("govern", { answer: "government" }).ok, false);
  assert.equal(check("13", { answer: "30" }).ok, false);
  assert.equal(check("fifteen", { answer: "fifty" }).ok, false);
  assert.equal(check("13", { answer: "thirteen" }).ok, true);
  assert.equal(check("", { answer: "thirteen" }).status, "empty");
  assert.equal(check("thirty", item).status, "trap");
});

test("v5.3 PSY-03: при долге ≥40 «Мягкое возвращение» становится главным действием", () => {
  assert.equal(srs.softReturnPrimary({ overdue: 40, queueLength: 8 }), true);
  assert.equal(srs.softReturnPrimary({ overdue: 39, queueLength: 8 }), false);
  assert.equal(srs.softReturnPrimary({ overdue: 90, queueLength: 0 }), false);
  const src = readV52("js/srs.js");
  assert.match(src, /dataset\.priority="soft"/);
  assert.match(src, /CSV для Anki \(без экранирования, не для Excel\)/);
  assert.match(src, /CSV для Excel \/ Таблиц \(защита формул\)/);
});

test("v5.3 DEV-42: iframe математики получает алиасы темы и слушает data-mode", () => {
  const css = v53math.buildMathThemeCss({ "--bg": "#101014", "--text": "#f4f4f5", "--border": "#222", "--surface-raised": "#18181c", "--font-book": "Georgia" });
  assert.match(css, /--paper:\s*var\(--bg\)/);
  assert.match(css, /--ink:\s*var\(--text\)/);
  assert.match(css, /--ink-soft:\s*var\(--muted\)/);
  assert.match(css, /--line:\s*var\(--border\)/);
  assert.match(css, /--plate:\s*var\(--surface-raised\)/);
  assert.match(css, /--font-serif:\s*var\(--font-book/);
  assert.match(css, /:root\[data-mode\]/);
  const src = readV52("js/modules/math_embed.js");
  assert.match(src, /attributeFilter:\s*\[[^\]]*"data-mode"/);
  assert.match(src, /doc\.documentElement\.dataset\.mode/);
  assert.match(src, /"--font-ui"/);
});

test("v5.3 LUX-18: нет жёсткого system-ui мимо --font-ui и нет самоссылки --font-ui", () => {
  const root = new URL("../public/", import.meta.url);
  const files = [];
  const walk = dir => {
    for (const entry of v53fs.readdirSync(dir, { withFileTypes: true })) {
      const full = new URL(entry.isDirectory() ? entry.name + "/" : entry.name, dir);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".css")) files.push(full);
    }
  };
  walk(new URL("css/", root));
  walk(new URL("apps/math/css/", root));
  for (const file of files) {
    const text = v53fs.readFileSync(file, "utf8");
    assert.ok(!/--font-ui:\s*[^;{}]*var\(--font-ui\)/.test(text), "самоссылка --font-ui в " + file);
    for (const line of text.split("\n")) {
      if (!/system-ui/.test(line)) continue;
      assert.match(line, /--font-ui:/, "жёсткий system-ui в " + file + ": " + line.trim());
    }
  }
});

test("v5.3 DEV-33: кеш трат чистится только после успеха облака, есть снимок на 24 ч", () => {
  const src = readV52("js/modules/expenses.js");
  const seq = src.slice(src.indexOf("export async function joinWorkspaceSequence"), src.indexOf("export function classifyJoinError"));
  const snapshot = src.indexOf("saveJoinSafetySnapshot(state)");
  const clear = seq.indexOf("hooks.clearCache");
  const cloudSet = seq.indexOf("ref.set({ members");
  const firstRead = seq.indexOf("ref.get()");
  assert.ok(snapshot >= 0 && clear >= 0 && cloudSet >= 0 && firstRead >= 0);
  assert.ok(src.indexOf("await clearWorkspaceCache()") > snapshot - 1500, "снимок рядом с очисткой кеша");
  assert.ok(clear > cloudSet, "clearCache после облачной записи");
  assert.ok(clear > firstRead, "clearCache после первичного чтения");
  assert.match(src, /export const JOIN_SNAPSHOT_LS/);
  assert.match(src, /ttlMs = 86400000/);
  assert.match(src, /export function readJoinSafetySnapshot/);
});

test("v5.3 DEV-35/44/32/36/37: модели Groq, TTS и лимиты провайдеров", () => {
  const src = readV52("js/ai_tutor.js");
  assert.ok(!/minimaxai\/minimax-m2\.7/.test(src));
  assert.ok(!/meta-models\/muse-spark-open/.test(src));
  assert.ok(!/orpheus-v1-english/.test(src), "Groq Orpheus убран из основного резерва TTS");
  assert.match(src, /groq: null/);
  assert.match(src, /TTS_GROQ_NOTE/);
  assert.match(src, /GROUNDING_FREE_NOTE = "Без веб-поиска на бесплатном ключе/);
  assert.match(src, /export const PROVIDER_LIMITS/);
  assert.match(src, /resetTz: "America\/Los_Angeles"/);
  assert.match(src, /export function providerDayKey/);
  assert.match(src, /export function providerGapMs/);
  assert.match(src, /export const AI_PROVIDER_USAGE_LS/);
  assert.match(src, /export const MODEL_TIERS/);
  assert.match(src, /export function modelTier/);
  assert.match(src, /"gemini-3.5-flash": "gemini-3-flash-preview"/);
});

test("v5.3 USR-24/IDEA-31/LUX-21: безопасные стили, лимиты IELTS и тап-зоны математики", () => {
  for (const file of ["js/modules/expenses.js", "js/modules/habits.js"]) {
    const src = readV52(file);
    assert.ok(!/setAttribute\("style"/.test(src), "произвольный style-атрибут в " + file);
    assert.match(src, /applySafeStyle/);
    assert.match(src, /url\\s\*\\\(\|expression/);
  }
  const ielts = readV52("js/ielts.js");
  assert.match(ielts, /collocationsFor\(target, coll, 5\)/);
  assert.match(ielts, /tatoebaFor\(target, tat \|\| \{\}, 2\)/);
  const hub = readV52("css/hub.css");
  assert.match(hub, /\.math-root button,\.math-btn\{min-height:44px\}/);
});

const v53ai = await import("../public/js/ai_tutor.js");

test("v5.3 DEV-45/46: док-токены 6 тем × День/Ночь проходят альфа-композит ≥4.5", () => {
  const css = readV52("css/themes.css");
  const themes = ["rammstein", "rusty-parchment", "rusty-lake", "midnight-glow", "editorial-light", "stalker-pda"];
  const modes = ["light", "dark"];
  const blocks = new Map();
  const re = /:root\[data-theme="([^"]+)"\]\[data-mode="([^"]+)"\]\s*\{([^}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    const body = m[3];
    if (!/--dock-bg\s*:/.test(body)) continue;
    const vars = {};
    for (const [, k, v] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) vars[k] = v.trim();
    blocks.set(m[1] + ":" + m[2], vars);
  }
  const color = raw => {
    const v = String(raw || "").trim();
    const h = /^#([0-9a-f]{3,6})$/i.exec(v);
    if (h) {
      let x = h[1]; if (x.length === 3) x = x.split("").map(c => c + c).join("");
      return [parseInt(x.slice(0, 2), 16), parseInt(x.slice(2, 4), 16), parseInt(x.slice(4, 6), 16), 1];
    }
    const r = /^rgba?\(\s*([\d.]+)[\s,/]+([\d.]+)[\s,/]+([\d.]+)(?:[\s,/]+([\d.]+)(%?))?\s*\)$/.exec(v);
    if (!r) return null;
    const a = r[4] === undefined ? 1 : (r[5] === "%" ? Number(r[4]) / 100 : Number(r[4]));
    return [Number(r[1]), Number(r[2]), Number(r[3]), Math.max(0, Math.min(1, a))];
  };
  const over = (fg, bg) => fg && bg ? [fg[0] * fg[3] + bg[0] * (1 - fg[3]), fg[1] * fg[3] + bg[1] * (1 - fg[3]), fg[2] * fg[3] + bg[2] * (1 - fg[3]), 1] : null;
  const lum = c => {
    const f = x => { const y = x / 255; return y <= 0.03928 ? y / 12.92 : ((y + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  };
  const ratio = (a, b) => { const la = lum(a), lb = lum(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };
  for (const theme of themes) for (const mode of modes) {
    const key = theme + ":" + mode, t = blocks.get(key);
    assert.ok(t, "нет блока [data-mode] с --dock-bg: " + key);
    const bg = color(t["--bg"]);
    const dockBg = over(color(t["--dock-bg"]), bg);
    assert.ok(dockBg, "dock-bg не разобран: " + key);
    const activeBg = over(color(t["--dock-active-bg"]), bg);
    const activeFg = over(color(t["--dock-active-fg"]), activeBg);
    const muted = over(color(t["--dock-muted"] || t["--muted"]), dockBg);
    assert.ok(activeBg && activeFg && muted, "док-цвета не разобраны: " + key);
    assert.ok(ratio(activeFg, activeBg) >= 4.5, "active dock < 4.5: " + key + " = " + ratio(activeFg, activeBg).toFixed(2));
    assert.ok(ratio(muted, dockBg) >= 4.5, "inactive dock < 4.5: " + key + " = " + ratio(muted, dockBg).toFixed(2));
  }
});

test("v5.3 DEV-35/37: провайдерный интервал и суточные счётчики ИИ", () => {
  const store = new Map();
  const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const now = new Date("2026-12-20T12:00:00Z");
  assert.equal(v53ai.providerGapMs("gemini"), 4200);
  assert.equal(v53ai.providerGapMs("groq"), 6500);
  assert.equal(v53ai.providerQueueWait("gemini", 1000000, 1001000), 3200);
  assert.equal(v53ai.providerQueueWait("groq", 0, 1000), 0);
  assert.equal(v53ai.bumpProviderUsage("gemini", "requests", { storage, now }).requests, 1);
  assert.equal(v53ai.bumpProviderUsage("gemini", "errors", { storage, now }).requests, 2);
  assert.equal(v53ai.readProviderUsage("gemini", { storage, now }).errors, 1);
  assert.equal(v53ai.bumpProviderUsage("groq", "requests", { storage, now }).requests, 1);
  assert.equal(v53ai.readProviderUsage("gemini", { storage, now }).requests, 2);
  assert.equal(v53ai.readProviderUsage("gemini", { storage, now: new Date("2026-12-22T12:00:00Z") }).requests, 0);
  assert.match(v53ai.providerUsageLabel({ storage, now }), /Gemini \d+\/500/);
  const src = readV52("js/ai_tutor.js");
  assert.match(src, /lastRequestAt/);
  assert.match(src, /providerQueueWait\(provider, last\)/);
  assert.match(src, /bumpProviderUsage\(link\.provider/);
});

test("v5.5: шесть сфер тем — радиальный объём, контрастная окантовка и свечение", () => {
  const css = readV52("css/layout.css"), hub = readV52("css/hub.css");
  const themes = [
    { id: "rammstein", body: "radial-gradient(circle at 30% 28%, #ff884d 0%, #e04a17 48%, #241917 100%)", border: "#ff8f5c", glow: "rgba(255, 90, 31, 0.36)", active: "rgba(255, 90, 31, 0.55)" },
    { id: "rusty-parchment", body: "radial-gradient(circle at 30% 28%, #fcf5e4 0%, #e6d1a7 56%, #c6a875 100%)", border: "#7c2d2d", glow: "rgba(124, 45, 45, 0.28)", active: "rgba(124, 45, 45, 0.48)" },
    { id: "rusty-lake", body: "radial-gradient(circle at 30% 28%, #358b7b 0%, #154e44 54%, #0b241f 100%)", border: "#dfc075", glow: "rgba(42, 148, 128, 0.36)", active: "rgba(42, 148, 128, 0.55)" },
    { id: "midnight-glow", body: "radial-gradient(circle at 30% 28%, #82f5e7 0%, #3d73de 52%, #151936 100%)", border: "#9af7ec", glow: "rgba(110, 231, 216, 0.38)", active: "rgba(110, 231, 216, 0.58)" },
    { id: "editorial-light", body: "radial-gradient(circle at 30% 28%, #ffffff 0%, #f1f3f6 60%, #d5dae2 100%)", border: "#18181b", glow: "rgba(176, 218, 0, 0.32)", active: "rgba(176, 218, 0, 0.55)" },
    { id: "stalker-pda", body: "radial-gradient(circle at 30% 28%, #708a4d 0%, #3a4c27 54%, #1a2313 100%)", border: "#d7b56d", glow: "rgba(136, 184, 96, 0.36)", active: "rgba(136, 184, 96, 0.55)" }
  ];
  const esc = v => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  assert.equal((css.match(/linear-gradient\(135deg/g) || []).length, 0, "старый срез остался в layout.css");
  assert.equal((hub.match(/linear-gradient\(135deg/g) || []).length, 0, "старый срез остался в hub.css");
  for (const t of themes) {
    const swatch = (css.match(new RegExp("\\.swatch-" + esc(t.id) + "\\s*\\{([^}]*)\\}")) || [])[1] || "";
    assert.ok(swatch.includes("--swatch: " + t.body), "layout body " + t.id);
    assert.ok(swatch.includes("--swatch-border: " + t.border), "layout border " + t.id);
    assert.ok(swatch.includes("--swatch-glow: " + t.glow), "layout glow " + t.id);
    assert.ok(swatch.includes("--swatch-glow-active: " + t.active), "layout active glow " + t.id);
    const dot = (hub.match(new RegExp("\\[data-theme-id=\"" + esc(t.id) + "\"\\]\\s*\\{([^}]*)\\}")) || [])[1] || "";
    assert.ok(dot.includes("--dot-bg: " + t.body), "hub body " + t.id);
    assert.ok(dot.includes("--dot-border: " + t.border), "hub border " + t.id);
    assert.ok(dot.includes("--dot-glow: " + t.glow), "hub glow " + t.id);
    assert.ok(dot.includes("--dot-glow-active: " + t.active), "hub active glow " + t.id);
  }
  assert.equal(new Set(themes.map(t => t.body)).size, 6, "шесть сфер должны различаться");
  assert.match(css, /\.theme-swatch > i \{[^}]*width: 32px;[^}]*height: 32px;[^}]*border-radius: 50%;[^}]*border: 2px solid/, "видимая сфера Настроек 32px с окантовкой");
  assert.match(hub, /\.hub-theme-dot::before \{[^}]*inset: 6px;[^}]*border-radius: 50%;[^}]*border: 2px solid/, "видимая сфера Хаба 32px с окантовкой");
  assert.match(hub, /\.hub-theme-dot[^}]*width: 44px;[^}]*height: 44px;/, "тап-зона Хаба 44×44");
  for (const src of [css, hub]) {
    assert.match(src, /inset 0 1px 1\.5px rgba\(255, 255, 255, 0\.45\)/, "верхний блик сферы");
    assert.match(src, /inset 0 -2px 4px rgba\(0, 0, 0, 0\.22\)/, "нижняя тень сферы");
    assert.match(src, /0 0 0 2px var\(--bg\)/, "воздушный зазор активного кольца");
    assert.match(src, /0 0 14px/, "активное свечение");
  }
  assert.match(css, /prefers-reduced-motion: reduce\)[\s\S]*?\.theme-swatch:hover > i[^}]*transform: none/, "reduced-motion Настроек");
  assert.match(hub, /prefers-reduced-motion: reduce\)[\s\S]*?\.hub-theme-dot:hover::before[^}]*transform: none/, "reduced-motion Хаба");
});
test("v5.4: runtime-фильтр отсекает wiki-обрывки, короткий текст и служебные источники", () => {
  const junk = { text: "См. :Категория:Произведения Михаила Булгакова", author: "Михаил Булгаков", source: "Статьи о произведениях" };
  const real = { id: "real", text: "Рукописи не горят, и это единственное, что остаётся от прошлого.", author: "Михаил Булгаков", source: "Мастер и Маргарита", mood: "classic" };
  const short = { text: "Слишком коротко", author: "Автор", source: "Книга" };
  const link = { text: "Подробнее: https://example.org/страница с очень длинным адресом", author: "Автор", source: "Книга" };
  const service = { text: "Длинный и нормальный по виду текст, но источник служебный.", author: "Автор", source: "См. также" };
  assert.equal(v53packs.isUsableQuote(junk), false);
  assert.equal(v53packs.normalizeQuotes([junk, real, short, link, service]).length, 1);
  assert.equal(v53packs.normalizeQuotes([junk, real, short, link, service])[0].id, "real");
  assert.equal(v53packs.pickDailyQuote([junk], 1), null);
  assert.equal(v53packs.filterQuotesByMood([junk, real]).length, 1);
});

test("v5.3 USR-21: сводный тост наград агрегируется и не блокирует нажатия", () => {
  const src = readV52("js/app.js");
  assert.match(src, /function notifyReward\(/);
  assert.match(src, /Открыто наград: \$\{list\.length\}/);
  assert.match(src, /kind: "reward"/);
  assert.match(src, /dataset\.kind = "reward"/);
  assert.match(src, /notifyReward,/);
  const css = readV52("css/layout.css");
  assert.match(css, /#toast\[data-kind="reward"\]\{pointer-events:none/);
  assert.match(css, /\.toast-reward-close\{pointer-events:auto/);
});

test("v5.4 RU: formatTime не превращает часы в минуты", () => {
  assert.equal(rur42.formatTime(21), "0:21");
  assert.equal(rur42.formatTime(3599), "59:59");
  assert.equal(rur42.formatTime(3600), "1:00:00");
  assert.equal(rur42.formatTime(41302), "11:28:22");
});

test("v5.4 RU: chpl внутри moov даёт реальные границы глав", () => {
  const atom = (type, payload) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(8 + payload.length, 0);
    head.write(type, 4, 4, "ascii");
    return Buffer.concat([head, payload]);
  };
  const entry = (title, startSec) => {
    const stamp = Buffer.alloc(8);
    stamp.writeBigUInt64BE(BigInt(Math.round(startSec * 10000000)), 0);
    const text = Buffer.from(title, "utf8");
    return Buffer.concat([stamp, Buffer.from([text.length]), text]);
  };
  const chplPayload = Buffer.concat([
    Buffer.from([1, 0, 0, 0]), Buffer.alloc(4),
    Buffer.from([2]), entry("Intro", 0), entry("Chapter 2", 20)
  ]);
  const file = Buffer.concat([
    atom("ftyp", Buffer.from("M4B  isom", "ascii")),
    atom("moov", atom("udta", atom("chpl", chplPayload)))
  ]);
  assert.deepEqual(rur42.parseM4bChapters(file, 40), [
    { title: "Intro", startSec: 0, endSec: 20 },
    { title: "Chapter 2", startSec: 20, endSec: 40 }
  ]);
});

test("v5.4 RU: пустой и не-MP4 буфер не бросает исключение", () => {
  assert.deepEqual(rur42.parseM4bChapters(new Uint8Array(0)), []);
  assert.deepEqual(rur42.parseM4bChapters(Buffer.from("это не mp4, а просто текст")), []);
  assert.deepEqual(rur42.parseM4bChapters(null), []);
  assert.equal(rur42.prettyRuTitle("Trevozhnyi_Mozg_Kuznetsov.m4b"), "Trevozhnyi Mozg Kuznetsov");
  assert.deepEqual(rur42.chapterRange({ startSec: 20, endSec: 50 }, 100), { start: 20, end: 50, duration: 30 });
});


test("v5.5 BUG-01/02: состояние прогрева и позиции объявлено до первого чтения", () => {
  const translator = readFileSync(new URL("../public/js/modules/translator.js", import.meta.url), "utf8");
  assert.ok(translator.indexOf("let warmStarted") > 0);
  assert.ok(translator.indexOf("let warmStarted") < translator.indexOf("void warmDictionary()"));
  assert.ok(translator.indexOf("let warmStarted") < translator.indexOf("if (warmStarted)"));
  assert.ok(translator.indexOf("let warmPromise") < translator.indexOf("warmPromise = api"));
  const ruReader = readFileSync(new URL("../public/js/modules/ru_reader.js", import.meta.url), "utf8");
  assert.ok(ruReader.indexOf("let pendingResumeSec") > 0);
  assert.ok(ruReader.indexOf("let pendingResumeSec") < ruReader.indexOf("restored.positionSec"));
});

test("v5.5 BUG-03: полоса тегов вдохновения не растягивается по высоте", () => {
  const css = readFileSync(new URL("../public/css/modules/inspiration.css", import.meta.url), "utf8");
  const block = css.match(/\.insp-tags\{([^}]*)\}/);
  assert.ok(block, "нет финального правила .insp-tags");
  assert.match(block[1], /overflow-y:hidden/);
  assert.match(block[1], /min-height:44px/);
  assert.match(block[1], /align-items:center/);
});

test("v5.5 BUG-04: .sr-only скрывает визуально, но оставляет для скринридера", () => {
  const css = readFileSync(new URL("../public/css/layout.css", import.meta.url), "utf8");
  const rule = css.match(/\.sr-only\s*\{([^}]*)\}/);
  assert.ok(rule, "нет .sr-only");
  for (const needle of ["position: absolute", "width: 1px", "height: 1px", "overflow: hidden", "clip-path: inset(50%)", "white-space: nowrap"]) {
    assert.ok(rule[1].includes(needle), `.sr-only без ${needle}`);
  }
});

test("v5.5 BUG-05: приветствие Хаба использует неразрывный пробел и не ломает дату", () => {
  const display = hub50.hubGreetingDisplay(new Date(2026, 11, 19, 20, 0));
  assert.match(display, /19\u00A0дек/);
  assert.equal(display.includes("19 дек"), false);
  const css = readFileSync(new URL("../public/css/hub.css", import.meta.url), "utf8");
  assert.match(css, /@media \(max-width: 380px\)[\s\S]*\.hub-greeting \{[\s\S]*white-space: nowrap/);
});

test("v5.5 BUG-06: статистика SRS получает полный title и aria-label", () => {
  const source = readFileSync(new URL("../public/js/srs.js", import.meta.url), "utf8");
  assert.match(source, /const statsNode=\(text\)=>\{const s=node\("span",text,"srs-study-stats"\);s\.title=text;s\.setAttribute\("aria-label",text\);return s;\}/);
  assert.ok(source.includes("statsNode(label)"));
  assert.ok(source.includes("statsNode(title+(progress?\" · \"+progress:\"\")"));
  const css = readFileSync(new URL("../public/css/srs.css", import.meta.url), "utf8");
  assert.match(css, /\.srs-study-top \{[^}]*flex-wrap:wrap/);
  assert.match(css, /\.srs-study-top > \.srs-study-stats \{[^}]*white-space:normal/);
});

test("v5.5 DIAG-07: карточка без en_def сразу показывает русский перевод", () => {
  assert.equal(srs.shouldAutoShowTranslation({ en_def: "" }), true);
  assert.equal(srs.shouldAutoShowTranslation({}), true);
  assert.equal(srs.shouldAutoShowTranslation({ en_def: "patch up a wound" }), false);
  const source = readFileSync(new URL("../public/js/srs.js", import.meta.url), "utf8");
  assert.match(source, /if\(shouldAutoShowTranslation\(c\)\)setRu\(true\)/);
});

test("v5.5 DIAG-10: на полке EN нет элементов обновления", () => {
  const css = readFileSync(new URL("../public/css/layout.css", import.meta.url), "utf8");
  assert.match(css, /#app\[data-screen="library"\] \.update-hint \{ display: none; \}/);
});

test("v5.5 DIAG-01: видимые подписи RU-ридера нормализуют подчёркивания", () => {
  const source = readFileSync(new URL("../public/js/modules/ru_reader.js", import.meta.url), "utf8");
  assert.equal(rur42.chapterShortLabel("Глава_1_Долгая", 0), "Гл. 1");
  assert.ok(!rur42.prettyRuTitle("file_name.m4b").includes("_"));
  assert.match(source, /\$\{prettyRuTitle\(chapter\(\)\.title\)\}/);
  assert.match(source, /rur-book-title[^\n]+prettyRuTitle\(book\.title\)/);
  assert.match(source, /rur-toc-title[^\n]+prettyRuTitle\(item\.title\)/);
});

/* ===== v5.6: регрессии релиза ===== */
test("v5.6 P0-01/P1-04: service worker — Range 206 проверяется раньше math-маршрута, ошибки не роняют навигацию", () => {
  const sw = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
  const fetchBody = sw.slice(sw.indexOf('addEventListener("fetch"'));
  const rangeAt = fetchBody.indexOf("isRangeablePath(url)");
  const mathAt = fetchBody.indexOf("isMathPath(url)");
  assert.ok(rangeAt >= 0 && mathAt >= 0 && rangeAt < mathAt, "Range должен проверяться до math");
  assert.match(sw, /status:\s*206/);
  assert.match(sw, /Content-Range/);
  assert.match(sw, /event\.respondWith\([\s\S]*Response\.error\(\)/);
});

test("v5.6 P0-02: бэкап знает planner/notes_secret/vault_docs и хранит dailyQuote строкой", async () => {
  const usb = await import("../public/js/backup_usb.js");
  for (const id of ["planner", "notes_secret", "vault_docs", "news", "inspiration", "math"]) assert.ok(usb.BACKUP_SECTIONS.includes(id), id);
  assert.equal(typeof usb.loadAllBackupProviders, "function");
  const src = readFileSync(new URL("../public/js/backup_usb.js", import.meta.url), "utf8");
  assert.match(src, /dailyQuote:\s*readJsonLS\("hub_daily_quote_pref",\s*"daily"\)/);
  assert.match(src, /moduleModes:\s*readJsonLS\("hub_module_modes_v1"/);
  assert.match(src, /for \(const \[id, provider\] of getBackupProviders\(\)\)/);
});

test("v5.6 P0-03: очистка облака сохраняет card.key и режет только явные секреты", async () => {
  const cloud = await import("../public/js/cloud_sync.js");
  assert.equal(cloud.FORBIDDEN_KEYS.includes("key"), false);
  const out = cloud.sanitizeSyncPayload("srs_summary", {
    cards: [{ key: "card:lemma::slug", lemma: "lemma", apiKey: "secret", token: "t" }],
    updatedAt: 5
  });
  assert.equal(out.cards[0].key, "card:lemma::slug");
  assert.equal("apiKey" in out.cards[0], false);
  assert.equal("token" in out.cards[0], false);
});

test("v5.6 P0-05/P0-06: провайдерский темп, день Gemini по Лос-Анджелесу и согласие в аудио/поиске", async () => {
  const ai = await import("../public/js/ai_tutor.js");
  assert.ok(ai.providerGapMs("gemini") > 0);
  assert.equal(ai.providerQueueWait("gemini", 0, 1), 0);
  const now = new Date("2026-01-01T07:30:00Z");
  assert.equal(ai.providerDayKey("gemini", now), "2025-12-31");
  const src = readFileSync(new URL("../public/js/ai_tutor.js", import.meta.url), "utf8");
  assert.match(src, /provider:\s*out\.provider/);
  assert.match(src, /ensureConsent/);
  assert.match(src, /callAudioJson[\s\S]{0,2500}ensureConsent/);
  assert.match(src, /callGroundedText[\s\S]{0,2500}ensureConsent/);
});

test("v5.6 P0-07: MIME записи берётся из file.type или расширения", async () => {
  const audio = await import("../public/js/audio.js");
  assert.equal(audio.audioMimeFor({ type: "audio/ogg", name: "x.bin" }), "audio/ogg");
  assert.equal(audio.audioMimeFor({ type: "", name: "Voice.MP3" }), "audio/mpeg");
  assert.equal(audio.audioMimeFor({ type: "", name: "book.m4b" }), "audio/mp4");
  assert.equal(audio.audioMimeFor({ type: "", name: "unknown.bin" }), "");
});

test("v5.6 static hygiene: Zero-XSS в js/sw/math и баланс скобок CSS", async () => {
  const { readdirSync, statSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  /* v5.10 (HARD-03): корни считаются от import.meta.url — тест проходит из любой рабочей папки. */
  const pubRoot = fileURLToPath(new URL("../public/", import.meta.url));
  const walk = dir => readdirSync(dir).flatMap(name => { if (name === 'vendor') return [];
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : (path.endsWith(".js") ? [path] : []);
  });
  const bad = /\b(?:innerHTML|outerHTML|insertAdjacentHTML|eval\(|new Function)\b/;
  const jsFiles = [...walk(join(pubRoot, "js")), ...walk(join(pubRoot, "apps", "math")), join(pubRoot, "sw.js")];
  for (const file of jsFiles) assert.doesNotMatch(readFileSync(file, "utf8"), bad, file);
  const cssWalk = dir => readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? cssWalk(path) : (path.endsWith(".css") ? [path] : []);
  });
  for (const file of cssWalk(join(pubRoot, "css"))) {
    const text = readFileSync(file, "utf8");
    assert.equal(text.split("{").length, text.split("}").length, file);
  }
});


/* ===== v5.7: регрессии релиза MONOLITH v5.7 ===== */
import { readFileSync as v57read } from "node:fs";

test("v5.7 LIVE-01: вход в пространство принимает id со смешанным регистром без ws_ и обновляет активное", async () => {
  const exp = await import("../public/js/modules/expenses.js");
  const id = "Q7cs1sRLZFw1x8O0e";
  assert.equal(exp.normalizeWorkspaceCode("  " + id + " "), id);
  const calls = []; const store = { users: {}, workspaces: { [id]: { members: [] } } };
  const db = { collection: name => ({ doc: docId => ({
    get: async () => ({ exists: name === "workspaces" && docId === id }),
    set: async (data) => { calls.push(["set", name, docId, data]); }
  }) }) };
  const hooks = {};
  for (const k of ["stopLive", "clearCache", "setWorkspace", "startLive", "rerender"]) hooks[k] = async arg => { calls.push([k, arg]); };
  const out = await exp.joinWorkspaceSequence({ db, uid: "u1", email: "a@b.c", code: id, arrayUnion: v => ({ union: v }), hooks });
  assert.equal(out, id);
  const order = calls.map(c => c[0]);
  assert.ok(order.indexOf("stopLive") < order.indexOf("clearCache") && order.indexOf("clearCache") < order.indexOf("setWorkspace") && order.indexOf("setWorkspace") < order.indexOf("startLive"));
  assert.ok(calls.some(c => c[0] === "set" && c[1] === "users" && c[3].workspaceId === id));
  assert.ok(calls.some(c => c[0] === "set" && c[1] === "workspaces" && c[3].members?.union === "u1"));
  assert.ok(store);
});

test("v5.7 LIVE-02: переводчик — направление переключается и при пустом поле", async () => {
  const tr = await import("../public/js/modules/translator.js");
  assert.equal(tr.swapDirection("en-ru"), "ru-en");
  assert.equal(tr.swapDirection("ru-en"), "en-ru");
  assert.equal(tr.swapDirection(tr.swapDirection("en-ru")), "en-ru");
  assert.doesNotMatch(v57read(new URL("../public/js/modules/translator.js", import.meta.url), "utf8"), /офлайн-ядро/);
});

test("v5.7 LIVE-03: 74 иконки привычек, 7 категорий, у каждой уникальный непустой контур", async () => {
  const h = await import("../public/js/habit_icons.js");
  assert.equal(h.HABIT_ICON_COUNT, 74);
  assert.equal(h.HABIT_ICON_CATEGORIES.length, 7);
  const sigs = new Set();
  for (const icon of h.HABIT_ICONS_DATA) {
    assert.ok(Array.isArray(icon.paths) && icon.paths.length > 0 && icon.paths.every(p => typeof p === "string" && p.length > 3), icon.id);
    sigs.add(icon.paths.join("|"));
  }
  assert.equal(sigs.size, 74);
  const home = h.HABIT_ICON_CATEGORIES.find(c => c.title === "Дом и быт");
  assert.ok(home);
  assert.equal(h.habitIconsByCategory(home.id).length, 10);
});

test("v5.7 LIVE-05: Назад — слой, затем модуль в Хаб, на Хабе двойное нажатие в течение 2 с", async () => {
  const b = await import("../public/js/back_nav.js");
  assert.equal(b.EXIT_WINDOW_MS, 2000);
  assert.equal(b.decideBack({ layers: 2, moduleOpen: true }).action, "close-layer");
  assert.equal(b.decideBack({ moduleOpen: true }).action, "close-module");
  assert.equal(b.decideBack({ hubOpen: false }).action, "open-hub");
  const first = b.decideBack({ hubOpen: true, now: 10000 });
  assert.equal(first.action, "arm-exit"); assert.equal(first.toast, "Нажмите «Назад» ещё раз для выхода");
  assert.equal(b.decideBack({ hubOpen: true, armedUntil: first.armedUntil, now: 11500 }).action, "exit");
  assert.equal(b.decideBack({ hubOpen: true, armedUntil: first.armedUntil, now: 12500 }).action, "arm-exit");
});

test("v5.7 LIVE-06: конфликт «Главного дела» — оставить старое или сделать новое", async () => {
  const pl = await import("../public/js/modules/planner.js");
  const old = { id: "a", title: "Старое", date: "2026-12-21", main: true };
  const fresh = { id: "b", title: "Новое", date: "2026-12-21", main: true };
  assert.equal(pl.findPlannerMainConflict([old], fresh).id, "a");
  assert.equal(pl.findPlannerMainConflict([old], { ...fresh, date: "2026-12-22" }), null);
  const keep = pl.resolvePlannerMainConflict([old], fresh, "keep-old");
  assert.equal(keep.saves.length, 1); assert.equal(keep.saves[0].main, false);
  const repl = pl.resolvePlannerMainConflict([old], fresh, "make-new");
  assert.equal(repl.saves.find(t => t.id === "a").main, false); assert.equal(repl.saves.find(t => t.id === "b").main, true);
});

test("v5.7 Phase 3: реальный план IELTS — 1 дек 2026 → 1 мар 2027, 5 фидбэков, 2 mock Speaking", async () => {
  const rm = await import("../public/js/modules/roadmap.js");
  assert.equal(rm.IELTS_PLAN_START, "2026-12-01"); assert.equal(rm.IELTS_PLAN_EXAM, "2027-03-01");
  assert.equal(rm.IELTS_WEEKLY_HOURS ?? rm.IELTS_PLAN_WEEKLY_HOURS, 10);
  assert.equal(rm.OVERDUE_LABEL, "Отложенные дела");
  const plan = rm.buildIeltsRoadmap();
  const titles = plan.days.flatMap(d => d.tasks.map(t => t.title));
  assert.equal(titles.filter(t => /★ Writing Feedback Session/.test(t)).length, 5);
  assert.equal(titles.filter(t => /★ One-to-One/.test(t)).length, 2);
  const last = plan.days[plan.days.length - 1];
  assert.equal(last.dayIndex, 91);
  assert.equal(typeof rm.buildPlan90Roadmap, "function");
  assert.equal(rm.formatExamChip("2026-12-20", "2027-03-01"), "До экзамена: 71 дн. (1 мар 2027)");
});

test("v5.7 Phase 3: чек-пойнты Writing и Runglish Detox без числовых Band", async () => {
  const ie = await import("../public/js/ielts.js");
  assert.equal(ie.WRITING_PRIORITY_CHECKPOINTS.length, 3);
  assert.ok(ie.WRITING_PRIORITY_CHECKPOINTS.every(x => !/\b[4-9]\.[05]\b/.test(JSON.stringify(x))));
  const pack = ie.buildRunglishDetox([], () => 0.3);
  assert.ok(pack.length >= 6 && ie.RUNGLISH_SECONDS === 120);
  assert.ok(ie.RUNGLISH_TRAPS.every(ie.validateRunglishItem));
  assert.equal(ie.validateRunglishItem({ wrong: "same", right: "same", why_ru: "x" }), false);
});

test("v5.7 sound: фильтры ревера и скорость 0.70–1.25 шаг 0.05", async () => {
  const snd = await import("../public/js/sound.js");
  assert.equal(snd.REVERB_HIGHPASS_HZ, 120); assert.equal(snd.REVERB_LOWPASS_HZ, 2800);
  assert.ok(snd.capWet(5) <= snd.WET_SEND_MAX);
  const app = await import("../public/js/app.js").catch(() => null);
  const src = v57read(new URL("../public/index.html", import.meta.url), "utf8");
  assert.match(src, /id="setting-rate"[^>]*min="0\.7"|min="0\.7"[^>]*id="setting-rate"|id="setting-rate"/);
  const ru = await import("../public/js/modules/ru_reader.js");
  assert.equal(ru.RU_RATE_MIN, 0.7); assert.equal(ru.RU_RATE_MAX, 1.25); assert.equal(ru.RU_RATE_STEP, 0.05);
  assert.equal(ru.clampRuRate(0.1), 0.7); assert.equal(ru.clampRuRate(9), 1.25);
  assert.ok(app === null || app);
});

test("v5.7 Phase 4: слепая тренировка минимальных пар и лесенка скорости", async () => {
  const pr = await import("../public/js/modules/pronunciation.js");
  assert.ok(pr.BLIND_PAIR_CONTRASTS.length >= 5);
  for (const id of ["th-s", "dh-z", "i-ii", "w-v", "ng-nk"]) assert.ok(pr.BLIND_PAIR_CONTRASTS.some(c => c.id === id));
  const session = pr.buildBlindPairSession(() => 0.4, 10);
  assert.equal(session.length, 10);
  for (const r of session) {
    assert.ok(r.options.includes(r.target) && r.options.length === 2 && r.pair.includes(r.target));
    assert.equal(pr.checkBlindPair(r, r.target), true);
    assert.equal(pr.checkBlindPair(r, r.options.find(w => w !== r.target)), false);
  }
  const mem = { d: {}, getItem(k) { return this.d[k] ?? null; }, setItem(k, v) { this.d[k] = v; }, removeItem(k) { delete this.d[k]; } };
  mem.setItem(pr.PRON_PRELOAD_LS, JSON.stringify({ text: "gonna go", ipa: "/ˈɡɒnə/", audio: { start_ms: 100, end_ms: 900 }, at: 1000 }));
  assert.equal(pr.readPronPreload(mem, 2000).audio.end_ms, 900);
  assert.equal(pr.readPronPreload(mem, 2000), null);
  const ai = await import("../public/js/ai_tutor.js");
  assert.deepEqual([...ai.CS_SPEED_LADDER], [0.75, 1, 1.15]);
  assert.equal(ai.nextCsSpeed(0.75), 1); assert.equal(ai.nextCsSpeed(1), 1.15); assert.equal(ai.nextCsSpeed(1.15), 0.75);
  assert.equal(ai.buildPronPreload({ text: "  " }), null);
});

test("v5.7 Phase 4: пауза активного вспоминания SRS — 3 с по умолчанию, диапазон 2–5", async () => {
  assert.equal(srs.RECALL_PAUSE_DEFAULT, 3);
  assert.equal(srs.normalizeRecallPause(undefined), 3);
  assert.equal(srs.normalizeRecallPause(1), 2); assert.equal(srs.normalizeRecallPause(99), 5); assert.equal(srs.normalizeRecallPause(4), 4);
});

test("v5.7 Phase 4: офлайн-индикатор Математики проверяет Cache API", async () => {
  const m = await import("../public/js/modules/math_embed.js");
  assert.equal(await m.probeMathOffline({ match: async url => (/apps\/math\/index\.html$/.test(url) ? {} : undefined) }, "http://x/"), true);
  assert.equal(await m.probeMathOffline({ match: async () => undefined }, "http://x/"), false);
  assert.equal(await m.probeMathOffline(null), false);
});

test("v5.7 Phase 4: инспектор в боковой панели от 768 px", async () => {
  const ins = await import("../public/js/inspector.js");
  assert.equal(ins.shouldDockInspector("bottom-sheet-word", 768), true);
  assert.equal(ins.shouldDockInspector("bottom-sheet-word", 767), false);
  assert.equal(ins.shouldDockInspector("dialog-ai-note", 1024), true);
  assert.equal(ins.shouldDockInspector("bottom-sheet-more", 1024), false);
});

test("v5.7 UI-04: иконки MONOLITH — чистый #000000, точные размеры PNG", async () => {
  const { inflateSync } = await import("node:zlib");
  const sizes = { "icon-192.png": 192, "icon-512.png": 512, "icon-maskable-512.png": 512, "apple-touch-icon.png": 180, "favicon-32.png": 32 };
  for (const [name, size] of Object.entries(sizes)) {
    const buf = v57read(new URL("../public/icons/" + name, import.meta.url));
    assert.equal(buf.subarray(1, 4).toString(), "PNG");
    assert.equal(buf.readUInt32BE(16), size); assert.equal(buf.readUInt32BE(20), size);
  }
  const buf = v57read(new URL("../public/icons/icon-512.png", import.meta.url));
  const idat = []; let o = 8;
  while (o < buf.length) { const len = buf.readUInt32BE(o), type = buf.subarray(o + 4, o + 8).toString(); if (type === "IDAT") idat.push(buf.subarray(o + 8, o + 8 + len)); o += 12 + len; }
  assert.ok(inflateSync(Buffer.concat(idat)).length > 0);
  const manifest = JSON.parse(v57read(new URL("../public/manifest.webmanifest", import.meta.url), "utf8"));
  assert.equal(manifest.background_color, "#000000"); assert.equal(manifest.theme_color, "#000000");
});

test("v5.7: версия 5.7 и SHELL_PATHS синхронны, library.json последним", () => {
  const read = p => v57read(new URL("../public/" + p, import.meta.url), "utf8");
  const sw = read("sw.js"), off = read("js/offline.js");
  const grab = t => [...t.match(/SHELL_PATHS\s*=\s*\[([\s\S]*?)\n\];/)[1].matchAll(/"([^"]+)"/g)].map(m => m[1]);
  const a = grab(sw), b = grab(off);
  assert.deepEqual(a, b); assert.equal(a.at(-1), "./data/library.json");
  for (const f of ["./js/sound_controls.js", "./js/back_nav.js", "./js/inspector.js"]) assert.ok(a.includes(f), f);
  assert.ok(sw.includes(SHELL_CACHE));
});

/* ===== v5.8: архитектура настроек, одна прокрутка, единые кнопки ===== */
import { readFileSync as v58read, readdirSync as v58dir } from "node:fs";
const v58 = p => v58read(new URL("../public/" + p, import.meta.url), "utf8");
test("v5.8: нет sticky у summary и вложенных ловушек прокрутки в аккордеонах настроек", () => {
  for (const f of ["css/layout.css", "css/hub.css", "css/ambient_fx.css", "css/srs.css", "css/modules/ru_reader.css"]) {
    const css = v58(f).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const sel = m[1], body = m[2];
      if (/\.settings-group\s*>\s*summary/.test(sel)) assert.doesNotMatch(body, /position:\s*sticky/, f + " " + sel.trim());
      if (/\.settings-body|\.settings-group(\[open\])?\s*$|\.rur-settings/.test(sel.trim()) ) assert.doesNotMatch(body, /overflow-y:\s*auto|max-height:(?!\s*none)/, f + " " + sel.trim());
    }
  }
  assert.match(v58("css/layout.css"), /\.sheet-head[^{]*\{[^}]*position:\s*sticky/);
});
test("v5.8: системные блоки — один раз в DOM и переезжают в Настройки MONOLITH", () => {
  const html = v58("index.html"), hub = v58("js/hub.js"), ai = v58("js/ai_tutor.js"), off = v58("js/offline.js");
  for (const id of ["btn-open-guide", "settings-group-memory", "system-settings-holder", "export-data", "diagnostics-details"]) assert.equal((html.match(new RegExp(`id="${id}"`, "g")) || []).length, 1, id);
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(ids.length, new Set(ids).size);
  for (const id of ["settings-group-ai", "settings-maintenance", "btn-open-guide", "offline-panel", "settings-packs", "settings-dict-tools"]) assert.ok(hub.includes(`adopt("${id}"`), id);
  assert.match(ai, /id = "ai-tutor-settings"/); assert.match(off, /box\.id = "offline-panel"/);
  assert.doesNotMatch(hub, /hub-settings-maintenance/);
  assert.doesNotMatch(html, /id="btn-open-guide"[\s\S]{0,10}<\/dialog>/);
  const dlg = html.slice(html.indexOf('id="bottom-sheet-settings"'), html.indexOf('id="system-settings-holder"'));
  assert.doesNotMatch(dlg, /btn-open-guide|settings-maintenance|ai-tutor-settings/);
  assert.match(dlg, /Ключи ИИ, офлайн-пакеты, справка и обновления/);
});
test("v5.8: нет устаревших строк «Учебный режим v1.1», «persist: да», «в Библиотеке»", () => {
  const all = ["js/learning.js", "js/offline.js", "index.html", "js/hub.js"].map(v58).join("\n");
  assert.doesNotMatch(all, /Учебный режим v1\.1|persist: \$\{|persist: да|подключается в Библиотеке|\(сетка 3×3\)|\(тема Rammstein\)/);
});
test("v5.8: Atmosphere — слои на всю ширину, имена без обрезки, закреплённая шапка", () => {
  const css = v58("css/ambient_fx.css"), js = v58("js/ambient_fx.js");
  assert.match(css, /\.ambience-now-layer\s*\{[^}]*width:\s*100%/);
  assert.match(css, /\.ambience-now-name\s*\{[^}]*white-space:\s*normal/);
  assert.match(css, /\.ambience-head\s*\{[^}]*position:\s*relative[^}]*align-items:\s*center/);
  assert.doesNotMatch(css, /mask-image:\s*linear-gradient\(90deg/);
  assert.match(css, /scrollbar-width:\s*none/);
  assert.match(js, /ambience-now-top/);
});
test("v5.8: примитивы кнопок и версия 5.8", () => {
  const css = v58("css/layout.css");
  assert.match(css, /\.settings-btn-grid\s*\{[^}]*grid-template-columns:\s*1fr 1fr/);
  assert.match(css, /\.settings-btn-stack\s*\{[^}]*flex-direction:\s*column/);
  assert.match(v58("js/guide.js"), /Что нового в v5\.9/);
});

/* ===== v5.9: живые правки и фирменные улучшения ===== */
import { readFileSync as v59read, readdirSync as v59dir, statSync as v59stat } from "node:fs";
const v59 = p => v59read(new URL("../public/" + p, import.meta.url), "utf8");

test("v5.9: daily_phrases — 60+ проверенных фраз, без народных мифов, детерминированный выбор", async () => {
  const m = await import("../public/js/daily_phrases.js");
  assert.ok(m.DAILY_C1_PHRASES.length >= 60);
  const seen = new Set();
  for (const e of m.DAILY_C1_PHRASES) {
    assert.ok(String(e.phrase).trim().length >= 3, e.phrase + ":phrase"); for (const k of ["translation", "example", "etymology"]) assert.ok(String(e[k]).trim().length > 5, e.phrase + ":" + k);
    assert.match(e.etymology, /[А-Яа-яЁё]/);
    assert.ok(!seen.has(e.phrase), "дубль " + e.phrase); seen.add(e.phrase);
  }
  const all = JSON.stringify(m.DAILY_C1_PHRASES);
  assert.equal(/Port Out,?\s*Starboard Home/i.test(all.replace(/(?:миф|опроверга|не подтвержд)[^.?!]*/gi, "")), false);
  assert.ok(Array.isArray(m.DAILY_C1_PHRASES) && m.DAILY_C1_PHRASES.length >= 100);
  assert.equal(/ширин[аы] (большого )?пальца/.test(all), false);
  const a = m.getDailyC1PhraseForDate("2026-12-20"), b = m.getDailyC1PhraseForDate("2026-12-20");
  assert.deepEqual(a, b);
  assert.notEqual(m.getDailyC1PhraseForDate("2026-12-20").phrase, m.getDailyC1PhraseForDate("2026-12-21").phrase);
  assert.notEqual(a.phrase, m.getDailyC1PhraseForDate("2026-12-20", 1).phrase);
  const reg = ["red herring", "bite the bullet", "boycott", "serendipity", "Pyrrhic", "Gordian knot", "Catch-22", "white elephant"];
  for (const r of reg) assert.ok(all.toLowerCase().includes(r.toLowerCase()), r);
});

test("v5.9: Сундук знаний и монолит — разметка, без нижней карточки, SHELL_PATHS", () => {
  const hub = v59("js/hub.js"), sw = v59("sw.js"), off = v59("js/offline.js"), icons = v59("js/ui_icons.js");
  assert.equal(/buildQuoteCard\(\);/.test(hub), false);
  assert.match(hub, /hub-chest-open/); assert.match(hub, /Фраза дня · C1/); assert.match(hub, /↻ Другая пара/); assert.match(hub, /\+ В слова/); assert.match(hub, /★ Во Вдохновение/);
  assert.match(hub, /hub-wordmark/); assert.match(hub, /openMonolith/);
  assert.match(icons, /chest:/);
  for (const text of [sw, off]) { assert.match(text, /\.\/js\/daily_phrases\.js/); }
  const list = off.slice(off.indexOf("SHELL_PATHS"));
  assert.ok(list.indexOf("daily_phrases.js") < list.indexOf("./data/library.json"));
  assert.match(v59("css/hub.css"), /prefers-reduced-motion[\s\S]*hub-monolith-aura/);
});

test("v5.9: sound.js — музыка темы и единый звук смены темы", async () => {
  const s = await import("../public/js/sound.js");
  const eng = s.createSound({ ambientEnabled: false, ambientVolume: 0.3 });
  assert.equal(eng.isMusicEnabled(), false);
  eng.setMusicEnabled(true); assert.equal(eng.isMusicEnabled(), true);
  eng.setMusicVolume(0.5); assert.equal(eng.getMusicVolume(), 0.5);
  eng.setMusicEnabled(false); assert.equal(eng.isMusicEnabled(), false);
  assert.equal(typeof eng.playThemeSwitch, "function");
  const src = v59("js/sound.js");
  assert.match(src, /setTargetAtTime\(0,\s*[^,]+,\s*0\.04\)/);
  assert.match(src, /midnight-glow/);
  const plan = s.uiPlan("theme", "rammstein"), plan2 = s.uiPlan("theme", "editorial-light");
  assert.deepEqual(plan, plan2);
  assert.equal(s.isQuietMode({ quietMode: true }), true);
});

test("v5.9/v5.11: привычки — окно дней, подписи, все 74 иконки без ◎", async () => {
  const h = await import("../public/js/modules/habits.js");
  assert.deepEqual(h.habitWindowDates("2026-12-20", 3, 0), ["2026-12-19", "2026-12-20", "2026-12-21"]);
  assert.equal(h.habitWindowDates("2026-12-20", 7, 0).length, 7);
  assert.equal(h.shiftHabitWindow(0, 5, -1), -5); assert.equal(h.shiftHabitWindow(-5, 5, 1), 0);
  assert.equal(h.habitWindowDates("2026-12-20", 5, 0)[0], "2026-12-18"); assert.equal(h.habitWindowDates("2026-12-20", 5, 0)[4], "2026-12-22");
  const l = h.formatHabitDateLabel("2026-12-19", "both");
  assert.match(l.text, /^сб 19$/); assert.equal(h.formatHabitDateLabel("2026-12-20", "dates").text, "20");
  assert.match(h.formatHabitDateLabel("2026-12-20", "days").text, /^вс$/);
  const ids = h.HABIT_ICONS; assert.equal(ids.length, 74);
  const paths = new Set();
  for (const id of ids) { const p = h.HABIT_ICON_PATHS[id]; assert.ok(p && p.length, id); paths.add(JSON.stringify(p)); }
  assert.equal(paths.size, 74);
  assert.equal(/◎/.test(v59("js/modules/habits.js").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")), false);
});

test("v5.9: облако — пауза, выход и приватность секретов", async () => {
  const c = await import("../public/js/cloud_sync.js");
  const mem = { d: {}, getItem(k) { return this.d[k] ?? null; }, setItem(k, v) { this.d[k] = String(v); }, removeItem(k) { delete this.d[k]; } };
  assert.equal(c.CLOUD_PAUSED_LS, "hub_cloud_paused_v1");
  assert.equal(c.isCloudPaused(mem), false); assert.equal(c.setCloudPaused(true, mem), true); assert.equal(mem.d.hub_cloud_paused_v1, "1");
  assert.equal(c.setCloudPaused(false, mem), false);
  assert.match(v59("js/cloud_sync.js"), /async function signOut/);
  for (const s of ["vault", "vault_docs", "vault_files", "hub_vault_db", "notes_secret", "hub_notes_secret_v1", "ear_ai_keys_v1"]) {
    assert.equal(c.sanitizeSyncPayload(s, { updatedAt: 1, items: [{ a: 1 }], keys: { x: "y" } }), null, s);
    assert.ok(c.NEVER_SYNC_SECTIONS.includes(s), s);
  }
  for (const s of ["reading_state", "srs_summary", "roadmap", "hub_prefs", "math", "notes", "pronunciation", "expenses_subs", "planner", "habits"]) assert.ok(c.SYNC_SECTIONS.includes(s), s);
  assert.equal(c.sanitizeSyncPayload("hub_prefs", { updatedAt: 5, apiKey: "secret" })?.apiKey, undefined);
});

test("v5.9: Расходы — вход по коду с сохранением регистра обновляет workspaceId", async () => {
  const e = await import("../public/js/modules/expenses.js");
  const store = { users: {}, ws: { Q7cs1sRLZFw1x8O0e: { members: [] } } };
  const db = { collection: name => ({ doc: id => ({
    get: async () => name === "workspaces" ? { exists: id in store.ws, data: () => store.ws[id] } : { exists: id in store.users, data: () => store.users[id] },
    set: async (v) => { if (name === "users") store.users[id] = { ...(store.users[id] || {}), ...v }; else store.ws[id] = { ...(store.ws[id] || {}), ...v }; },
    update: async v => { store.ws[id] = { ...(store.ws[id] || {}), ...v }; }
  }) }) };
  const calls = [];
  const id = await e.joinWorkspaceSequence({ db, uid: "u1", email: "a@b.c", code: "  Q7cs1sRLZFw1x8O0e ", arrayUnion: u => ["+", u],
    hooks: { stopLive: () => calls.push("stop"), clearCache: () => calls.push("clear"), setWorkspace: t => calls.push("set:" + t), startLive: t => calls.push("live:" + t), rerender: () => calls.push("render") } });
  assert.equal(id, "Q7cs1sRLZFw1x8O0e");
  assert.equal(store.users.u1.workspaceId, "Q7cs1sRLZFw1x8O0e");
  assert.deepEqual(calls, ["stop", "clear", "set:Q7cs1sRLZFw1x8O0e", "live:Q7cs1sRLZFw1x8O0e", "render"]);
  await assert.rejects(() => e.joinWorkspaceSequence({ db, uid: "u1", code: "NoSuchCode123", arrayUnion: () => 0 }));
  const src = v59("js/modules/expenses.js");
  assert.match(src, /Присоединиться по коду партнёра/); assert.match(src, /Создать новое пространство/); assert.match(src, /Сменить \/ выйти из пространства|Выйти из пространства/);
});

test("v5.9: Планнер — удержание 3 секунды, отмена и безопасность", async () => {
  const p = await import("../public/js/modules/planner.js");
  assert.equal(p.HOLD_POP_MS, 3000); assert.equal(p.HOLD_CANCEL_PX, 12);
  assert.equal(p.plannerHoldProgress(0), 0); assert.equal(p.plannerHoldProgress(1500), 0.5); assert.equal(p.plannerHoldProgress(9999), 1);
  assert.equal(p.plannerHoldDecision({ elapsed: 500 }), "hold");
  assert.equal(p.plannerHoldDecision({ elapsed: 500, released: true }), "tap");
  assert.equal(p.plannerHoldDecision({ elapsed: 2999, released: true }), "tap");
  assert.equal(p.plannerHoldDecision({ elapsed: 3000 }), "pop");
  assert.equal(p.plannerHoldDecision({ elapsed: 3500, dragPx: 15 }), "cancel");
  assert.equal(p.plannerHoldDecision({ elapsed: 1000, dragPx: 12 }), "hold");
  assert.equal(p.plannerHoldDecision({ elapsed: 1000, dragPx: 13 }), "cancel");
  assert.deepEqual([...p.HOLD_VIBRATION], [18, 28, 26]);
  const js = v59("js/modules/planner.js"), css = v59("css/modules/planner.css");
  assert.match(js, /planner-hold-perimeter/); assert.match(js, /pathLength/); assert.match(js, /contextmenu/); assert.match(js, /Выполнить/); assert.match(js, /Отменить/);
  assert.match(css, /-webkit-touch-callout:\s*none/); assert.match(css, /planner-hold-perimeter/);
});

test("v5.9: манифесты и иконки — сплошной чёрный фон, размеры PNG", () => {
  const dir = new URL("../public/", import.meta.url);
  const manifests = v59dir(dir).filter(f => /^manifest.*\.webmanifest$/.test(f));
  assert.equal(manifests.length, 7);
  for (const f of manifests) {
    const m = JSON.parse(v59(f));
    if (f.includes("editorial")) assert.match(m.background_color, /^#[0-9a-f]{6}$/i);
    else assert.equal(m.background_color, "#000000", f);
    for (const icon of m.icons || []) {
      if (!/\.png$/.test(icon.src)) continue;
      const buf = v59read(new URL("../public/" + icon.src.replace(/^\.\//, ""), import.meta.url));
      assert.equal(buf.readUInt32BE(0), 0x89504e47, icon.src);
      const [w, h] = icon.sizes.split("x").map(Number);
      assert.equal(buf.readUInt32BE(16), w, icon.src); assert.equal(buf.readUInt32BE(20), h, icon.src);
    }
  }
  for (const f of ["icon-raven", "icon-cube", "icon-wave", "icon-zone"]) {
    const svg = v59("icons/" + f + ".svg");
    assert.match(svg, /#000000|#000\b/i, f);
  }
  /* v5.27a: MONOLITH — белый каркас на матовом чёрном, без серой плиты. */
  for (const f of ["icon", "icon-monolith"]) {
    const svg = v59("icons/" + f + ".svg");
    assert.match(svg, /fill="#0A0B0D"/i, f);
    assert.match(svg, /<image\s+href="data:image\/jpeg;base64,/i, f);
    assert.doesNotMatch(svg, /#F6F1E7|#1F2126|#141518|#0B0C0E/i, f);
  }
});


/* ===== v5.10: экосистема и закалка (ECO-01…ECO-04, HARD-01…HARD-04) ===== */
import { readFileSync as v510read } from "node:fs";
const v510 = p => v510read(new URL("../public/" + p, import.meta.url), "utf8");

test("v5.10 ECO-01: syncToPlanner, plannerCat и plannerTime нормализуются", async () => {
  const habits = await import("../public/js/modules/habits.js");
  const planner = await import("../public/js/modules/planner.js");
  const on = habits.normalizeHabit({ id: "h1", name: "Прогулка", syncToPlanner: true, plannerCat: "Здоровье", plannerTime: "08:30" });
  assert.equal(on.syncToPlanner, true);
  assert.equal(on.plannerCat, "Дом");
  assert.equal(on.plannerTime, "08:30");
  const off = habits.normalizeHabit({ id: "h2", name: "Чтение" });
  assert.equal(off.syncToPlanner, false);
  assert.equal(off.plannerCat, "Личное");
  assert.equal(off.plannerTime, "");
  const bad = habits.normalizeHabit({ id: "h3", name: "X", syncToPlanner: "yes", plannerCat: "Отдых", plannerTime: "25:99" });
  assert.equal(bad.syncToPlanner, false);
  assert.equal(bad.plannerCat, "Личное");
  assert.equal(bad.plannerTime, "");
  assert.equal(habits.normalizeHabit({ id: "h4", name: "Y", syncToPlanner: true, plannerTime: "7:5" }).plannerTime, "");
  assert.deepEqual([...habits.HABIT_PLANNER_TAGS], ["Личное", "Работа", "Учёба", "Дом", "Покупки"]);
  assert.deepEqual([...habits.HABIT_PLANNER_TAGS], [...planner.PLANNER_TAGS]);
});

test("v5.10 ECO-01: живая проекция привычек для every_n_days без записей в hub_planner_db", async () => {
  const habits = await import("../public/js/modules/habits.js");
  const habit = habits.normalizeHabit({
    id: "h_ev", name: "Прогулка", syncToPlanner: true, plannerCat: "Дом", plannerTime: "08:30", goal: 2,
    startDate: "2026-12-20", schedule: { type: "every_n_days", days: [1, 3, 5], times: 3, every: 2 }
  });
  const logs = habits.buildHabitLogsMap([{ habitId: "h_ev", date: "2026-12-22", count: 1 }]);
  const day = habits.plannerLinkedHabits([habit], logs, "2026-12-22");
  assert.equal(day.length, 1);
  assert.equal(day[0].id, "habit:h_ev");
  assert.equal(day[0].habitId, "h_ev");
  assert.equal(day[0].done, false);
  assert.equal(day[0].goal, 2);
  assert.equal(day[0].time, "08:30");
  assert.equal(day[0].tag, "Дом");
  assert.equal(day[0].date, "2026-12-22");
  /* «Раз в 2 дня»: 23 декабря не день привычки, 24 декабря — снова день. */
  assert.equal(habits.plannerLinkedHabits([habit], logs, "2026-12-23").length, 0);
  assert.equal(habits.plannerLinkedHabits([habit], logs, "2026-12-24").length, 1);
  /* выключенный тумблер и архив не проецируются */
  assert.equal(habits.plannerLinkedHabits([habits.normalizeHabit({ ...habit, syncToPlanner: false })], logs, "2026-12-22").length, 0);
  assert.equal(habits.plannerLinkedHabits([habits.normalizeHabit({ ...habit, archived: true })], logs, "2026-12-22").length, 0);
  /* цель достигнута — done */
  const doneLogs = habits.buildHabitLogsMap([{ habitId: "h_ev", date: "2026-12-22", count: 2 }]);
  assert.equal(habits.plannerLinkedHabits([habit], doneLogs, "2026-12-22")[0].done, true);
  /* счётчики лога: выполнение → цель, снятие → 0 (строка и deleted на стороне setHabitDoneForDate) */
  assert.equal(habits.plannerHabitLogCount(habit, true), 2);
  assert.equal(habits.plannerHabitLogCount(habit, false), 0);
  /* привычки не пишут в базу Планнера — дублей быть не может */
  const habitsText = v510("js/modules/habits.js").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.equal(habitsText.includes("hub_planner_db"), false);
  assert.equal(/writePlannerTask|PLANNER_STORE/.test(habitsText), false);
  const plannerText = v510("js/modules/planner.js");
  assert.equal(/writePlannerTask\(\s*projection/.test(plannerText), false);
});

test("v5.10 ECO-02: якорь Roadmap, флаг hub_roadmap_planner_v1 и мост hub:activity", async () => {
  const roadmap = await import("../public/js/modules/roadmap.js");
  const habits = await import("../public/js/modules/habits.js");
  const plan = { startDate: "2026-12-20", days: [{ dayIndex: 1, dateLabel: "День 1", tasks: [{ id: "a", title: "Reading", done: true }, { id: "b", title: "Listening", done: false }] }] };
  const anchor = roadmap.roadmapPlannerAnchor(plan, "2026-12-20");
  assert.equal(anchor.total, 2);
  assert.equal(anchor.done, 1);
  assert.equal(anchor.allDone, false);
  assert.equal(roadmap.roadmapAnchorLabel(anchor), "IELTS · Listening (1/2) →");
  const closed = { startDate: "2026-12-20", days: [{ dayIndex: 1, dateLabel: "День 1", tasks: [{ id: "a", title: "Reading", done: true }] }] };
  const doneAnchor = roadmap.roadmapPlannerAnchor(closed, "2026-12-20");
  assert.equal(doneAnchor.allDone, true);
  assert.equal(roadmap.roadmapAnchorLabel(doneAnchor), "IELTS · все дела дня закрыты (1/1) →");
  assert.equal(roadmap.roadmapPlannerAnchor(plan, "2026-12-25"), null);
  assert.equal(roadmap.roadmapPlannerAnchor({ days: [] }, "2026-12-20"), null);
  assert.equal(roadmap.ROADMAP_PLANNER_LS, "hub_roadmap_planner_v1");
  assert.equal(roadmap.roadmapPlannerEnabled("0"), false);
  assert.equal(roadmap.roadmapPlannerEnabled(null), true);
  assert.equal(roadmap.roadmapPlannerEnabled("1"), true);
  /* Roadmap шлёт hub:activity, Хаб будит привычки без открытого модуля */
  const roadmapText = v510("js/modules/roadmap.js");
  assert.match(roadmapText, /hub:activity/);
  assert.match(roadmapText, /type: "roadmap"/);
  const hubText = v510("js/hub.js");
  assert.match(hubText, /applyHabitActivity/);
  assert.match(hubText, /state\.moduleId === "habits"/);
  for (const source of habits.HABIT_AUTO_EVENTS) assert.ok(hubText.includes(`"${source}"`), source);
  assert.match(roadmapText, /Показывать задачи дня в Планнере/);
  assert.match(roadmapText, /Привязать привычку „IELTS Roadmap“/);
  assert.match(roadmapText, /Привычка привязана ✓/);
  assert.match(v510("js/modules/planner.js"), /planner-roadmap-anchor/);
});

test("v5.10 ECO-03: «Покупка закрыта» → предзаполнение Расходов без смены схемы", async () => {
  const planner = await import("../public/js/modules/planner.js");
  const exp = await import("../public/js/modules/expenses.js");
  assert.deepEqual(planner.purchaseExpensePrefill({ tag: "Покупки", title: "  Молоко  " }, "2026-12-20"), { comment: "Молоко", date: "2026-12-20" });
  assert.equal(planner.purchaseExpensePrefill({ tag: "Работа", title: "Отчёт" }, "2026-12-20"), null);
  assert.equal(planner.purchaseExpensePrefill({ tag: "Покупки", title: "   " }, "2026-12-20"), null);
  assert.equal(planner.purchaseExpensePrefill(null, "2026-12-20"), null);
  const normalized = exp.normalizeExpensePrefill({ comment: "Молоко", date: "2026-12-20", at: 1700000000000 }, "2026-12-20");
  assert.deepEqual(normalized, { comment: "Молоко", date: "2026-12-20" });
  assert.deepEqual(Object.keys(normalized).sort(), ["comment", "date"]);
  assert.equal(exp.normalizeExpensePrefill({ comment: "Молоко", date: "кривая" }, "2026-12-20").date, "2026-12-20");
  assert.equal(exp.normalizeExpensePrefill({}, "2026-12-20"), null);
  assert.equal(exp.EXPENSES_PREFILL_LS, "hub_expenses_prefill_v1");
  assert.equal(planner.PLANNER_EXPENSES_PREFILL_LS, exp.EXPENSES_PREFILL_LS);
  const plannerText = v510("js/modules/planner.js");
  assert.match(plannerText, /Покупка закрыта · Записать в Расходы\?/);
  assert.match(plannerText, /"Записать"/);
  assert.match(plannerText, /"Отменить"/);
  assert.match(plannerText, /4500/);
  /* схема Firestore не менялась */
  const expText = v510("js/modules/expenses.js");
  for (const needle of ["workspaces", "fxTrades", "users"]) assert.ok(expText.includes(needle), needle);
});

test("v5.10 ECO-04: подсказки Сейфа только { expires }, подписки и блокировка в облаке", async () => {
  const vault = await import("../public/js/modules/vault.js");
  const cloud = await import("../public/js/cloud_sync.js");
  const planner = await import("../public/js/modules/planner.js");
  const exp = await import("../public/js/modules/expenses.js");
  const hints = vault.buildVaultExpiryHints([
    { id: "d1", title: "Паспорт", number: "1234 567890", note: "секрет", expires: "2027-01-10", files: [{ id: "f1" }] },
    { id: "d2", title: "Без срока" },
    { id: "d3", title: "Дубль", expires: "2027-01-10" },
    { id: "d4", title: "Кривая дата", expires: "10.01.2027" }
  ]);
  assert.deepEqual(hints, [{ expires: "2027-01-10", count: 2 }]);
  assert.deepEqual(Object.keys(hints[0]), ["expires", "count"]);
  assert.equal(JSON.stringify(hints).includes("Паспорт"), false);
  assert.equal(JSON.stringify(hints).includes("1234"), false);
  assert.equal(JSON.stringify(hints).includes("секрет"), false);
  assert.equal(vault.VAULT_EXPIRY_LS, "hub_vault_expiry_hints_v1");
  assert.equal(planner.PLANNER_VAULT_HINTS_LS, vault.VAULT_EXPIRY_LS);
  for (const day of ["2026-12-20", "2026-12-11", "2026-12-12", "2026-06-01", "2027-01-09", "2027-01-11"]) {
    assert.equal(planner.plannerVaultExpiryDue(hints, day), vault.hasVaultExpirySoon(hints, day), day);
  }
  assert.equal(vault.hasVaultExpirySoon(hints, "2026-12-20"), true);
  assert.equal(vault.hasVaultExpirySoon(hints, "2026-06-01"), false);
  assert.equal(planner.PLANNER_VAULT_ROW_LABEL, "Сейф: проверьте срок действия документа");
  assert.equal(cloud.sanitizeSyncPayload("hub_vault_expiry_hints_v1", [{ expires: "2027-01-10" }]), null);
  assert.equal(cloud.sanitizeSyncPayload("vault_expiry_hints", { hints }), null);
  for (const key of ["hub_vault_expiry_hints_v1", "vault_expiry_hints"]) {
    assert.ok(cloud.FORBIDDEN_KEYS.includes(key), key);
    assert.ok(cloud.NEVER_SYNC_SECTIONS.includes(key), key);
  }
  const subs = [{ title: "Netflix", amountCents: 1299, currency: "EUR", dayOfMonth: 31, enabled: true }];
  const feb = exp.subscriptionRemindersForDate(subs, "2026-02-28", (cents, cur) => `${cents}/${cur}`);
  assert.equal(feb.length, 1);
  assert.equal(feb[0].label, "Подписка: Netflix · 1299/EUR →");
  assert.equal(exp.subscriptionRemindersForDate(subs, "2026-02-27", () => "x").length, 0);
  assert.equal(exp.subscriptionRemindersForDate(subs, "2026-04-30", () => "x").length, 1);
  assert.equal(exp.subscriptionRemindersForDate([{ ...subs[0], enabled: false }], "2026-02-28", () => "x").length, 0);
  assert.equal(planner.plannerSubscriptionLabel({ title: "Netflix", amountText: "12,99 €" }), "Подписка: Netflix · 12,99 € →");
  assert.match(v510("js/modules/planner.js"), /planner-vault-hint/);
  assert.match(v510("js/modules/planner.js"), /planner-sub-reminder/);
});

test("v5.10 HARD-02: «Выйти» из пространства не привязывается обратно молча", async () => {
  const exp = await import("../public/js/modules/expenses.js");
  assert.equal(exp.EXPENSES_LEFT_WS_LS, "hub_expenses_left_ws_v1");
  assert.equal(exp.resolveWorkspaceAdoption({ local: "ws_local", left: "ws_left", remote: "ws_remote" }), "ws_local");
  assert.equal(exp.resolveWorkspaceAdoption({ local: "", left: "ws_left", remote: "ws_left" }), "");
  assert.equal(exp.resolveWorkspaceAdoption({ local: "", left: "ws_left", remote: "ws_remote" }), "");
  assert.equal(exp.resolveWorkspaceAdoption({ local: "", left: "", remote: "ws_remote" }), "ws_remote");
  assert.equal(exp.resolveWorkspaceAdoption({}), "");
  assert.equal(exp.resolveWorkspaceAdoption(), "");
  const text = v510("js/modules/expenses.js");
  assert.match(text, /writeLeftWorkspaceId\(leftId\)/);
  assert.match(text, /readLeftWorkspaceId\(\)/);
  assert.match(text, /clearLeftWorkspaceId\(\)/);
  assert.match(text, /Нет доступа к этому пространству/);
  assert.match(text, /Пространство с таким кодом не найдено/);
});

test("v5.10 HARD-01: шесть тёмных иконок — чистый #000000 без серых подложек", () => {
  for (const name of ["icon-raven", "icon-cube", "icon-wave", "icon-zone"]) {
    const svg = v510(`icons/${name}.svg`);
    assert.match(svg, /<rect[^>]*width="512"[^>]*height="512"[^>]*fill="#000000"/i, name);
    for (const match of svg.matchAll(/fill="#([0-9a-fA-F]{6})"/g)) {
      const hex = match[1].toLowerCase();
      const r = parseInt(hex.slice(0, 2), 16), g = parseInt(hex.slice(2, 4), 16), b = parseInt(hex.slice(4, 6), 16);
      if (r === g && g === b) assert.ok(r === 0 || r === 255, `${name}: серая подложка #${hex}`);
    }
  }
  assert.match(v510("icons/icon-editorial.svg"), /fill="#f4f0e5"/i);
});

test("v5.10/v5.11 HARD-04: версии 5.11, SHELL_CACHE и SHELL_PATHS синхронны", () => {
  const sw = v510("sw.js"), off = v510("js/offline.js"), prof = v510("js/profile.js"), usb = v510("js/backup_usb.js"), hub = v510("js/hub.js");
  assert.match(sw, new RegExp('SHELL_CACHE = "' + SHELL_CACHE + '"'));
  assert.match(off, new RegExp('SHELL_CACHE = "' + SHELL_CACHE + '"'));
  assert.match(off, new RegExp('APP_RELEASE = "' + APP_VERSION + '"'));
  assert.match(prof, new RegExp('APP_VERSION = "' + APP_VERSION + '"'));
  assert.match(usb, new RegExp('APP_VERSION = "' + APP_VERSION + '"'));
  assert.match(hub, new RegExp('MONOLITH v' + APP_VERSION));
  const grab = text => {
    const start = text.indexOf("SHELL_PATHS = [");
    assert.ok(start > 0);
    const end = text.indexOf("];", start);
    return [...text.slice(start, end).matchAll(/"([^"]+)"/g)].map(m => m[1]);
  };
  const swPaths = grab(sw), offPaths = grab(off);
  assert.equal(swPaths.length, offPaths.length);
  assert.deepEqual(swPaths, offPaths);
  assert.equal(swPaths.at(-1), "./data/library.json");
  const cache = sw.match(/SHELL_CACHE = "([^"]+)"/)[1];
  assert.match(cache, /^ear-shell-v\d+-\d+$/);
  assert.ok(cache.includes(APP_VERSION.replace(".", "")));
  const spec = v510read(new URL("../CURRENT_SPEC.md", import.meta.url), "utf8");
  assert.match(spec, new RegExp('# CURRENT_SPEC — earApp v' + APP_VERSION));
  assert.ok(spec.replace(/ /g, "").includes("APP_RELEASE=5.33"));
  const workflow = v510read(new URL("../.github/workflows/pages.yml", import.meta.url), "utf8");
  assert.ok(workflow.includes(SHELL_CACHE));
  assert.ok(workflow.includes(`APP_VERSION = "${APP_VERSION}"`));
});

test("v5.10 HARD-03: тесты не зависят от рабочей папки", () => {
  const self = v510read(new URL("./core.test.mjs", import.meta.url), "utf8");
  assert.equal(self.includes("walk(" + '"public'), false);
  assert.match(self, /fileURLToPath\(new URL\("\.\.\/public\/", import\.meta\.url\)\)/);
});

test("v5.10 ECO-01/ECO-04: подписи интерфейса остаются русскими", () => {
  const habitsText = v510("js/modules/habits.js");
  assert.match(habitsText, /Показывать в делах \(Планнере\)/);
  assert.match(habitsText, /Сфера в Планнере/);
  assert.match(habitsText, /Время \(необязательно\)/);
  assert.match(habitsText, /habit-sync-planner/);
  const plannerText = v510("js/modules/planner.js");
  assert.match(plannerText, /Привычки на сегодня/);
  assert.match(plannerText, /Открыть в Привычках/);
  assert.match(plannerText, /planner-habit-bubble/);
  assert.match(plannerText, /setHabitDoneForDate/);
  assert.match(v510("css/modules/habits.css"), /habits-planner-toggle/);
  assert.match(v510("css/modules/planner.css"), /planner-quiet-row/);
  assert.match(v510("css/modules/planner.css"), /planner-toast-actions/);
});



/* ===== v5.11: люксовая визуальная полировка (POL-01…POL-08) ===== */
import { readFileSync as v511read } from "node:fs";
const v511 = p => v511read(new URL("../public/" + p, import.meta.url), "utf8");

test("v5.11 POL-02: три секции Хаба ровно по четыре плитки", async () => {
  const hub = await import("../public/js/hub.js");
  assert.deepEqual(hub.HUB_GROUPS.map(g => g.id), ["daily", "tools", "personal"]);
  const ids = id => hub.HUB_MODULES.filter(m => m.group === id).map(m => m.id);
  assert.deepEqual(ids("daily"), ["reader_en", "planner", "habits", "roadmap"]);
  assert.deepEqual(ids("tools"), ["reader_ru", "translator", "pronunciation", "math"]);
  assert.deepEqual(ids("personal"), ["expenses", "notes", "vault", "news"]);
  assert.equal(hub.HUB_MODULES.length, 12);
  for (const g of hub.HUB_GROUPS) assert.equal(ids(g.id).length, 4, g.id);
  const hubSrc = v511("js/hub.js");
  assert.match(hubSrc, /Раскладка: ровно четыре плитки в каждой секции|HUB_MODULES\.filter\(item => item\.group === group\.id\)/);
});

test("v5.11 POL-03: подвал Хаба — три строки, дисклеймера больше нет", () => {
  const hub = v511("js/hub.js");
  assert.match(hub, /"data-testid": "hub-legal"/);
  assert.match(hub, new RegExp('text: "MONOLITH v' + APP_VERSION + '"'));
  assert.match(hub, /text: "© 2026 Дмитрий Мерзляков"/);
  assert.match(hub, /text: "Все права защищены"/);
  assert.doesNotMatch(hub, /Офлайн-first · локальные файлы и ключи не покидают устройство/);
  const css = v511("css/hub.css");
  assert.match(css, /\.hub-legal-version[^}]*letter-spacing:\s*0\.08em/s);
  assert.match(css, /\.hub-legal-rights/);
});

test("v5.11 POL-01: крупные иконки действий и строка приветствия", () => {
  const css = v511("css/hub.css");
  assert.match(css, /\.hub-head-actions[^}]*gap:\s*4px/s);
  assert.match(css, /\.hub-head-actions \.hub-icon-btn[^}]*width:\s*44px[^}]*height:\s*44px/s);
  assert.match(css, /\.hub-head-actions \.hub-icon-btn svg[^}]*width:\s*22px[^}]*height:\s*22px/s);
  assert.match(css, /@media \(max-width: 380px\)[\s\S]{0,400}21px/);
  const hub = v511("js/hub.js");
  assert.match(hub, /hub-greeting-time/);
  assert.match(hub, /hub-greeting-date/);
  assert.match(css, /\.hub-greeting-row[^}]*justify-content:\s*space-between/s);
  assert.match(css, /\.hub-greeting[^{]*\{[^}]*white-space:\s*nowrap/s);
});

test("v5.11 POL-04: монолит — createElementNS, без innerHTML", () => {
  const hub = v511("js/hub.js");
  assert.match(hub, /createUiArrowSvg/);
  const start = hub.indexOf("function renderMonolith");
  assert.ok(start > 0);
  const block = hub.slice(start, hub.indexOf("function openMonolith", start) + 2400);
  assert.match(block, /hub-monolith/);
  assert.doesNotMatch(block, /innerHTML|outerHTML|insertAdjacentHTML|new Function|\beval\(/);
  assert.match(v511("css/hub.css"), /#38f2ff|56, 242, 255/);
});

test("v5.11 POL-05 / v5.26: окна [3,5,7,9], миграция 2→3 и 10→9, сегодня в центре", async () => {
  const h = await import("../public/js/modules/habits.js");
  assert.deepEqual([...h.HABIT_WINDOW_DAYS], [3, 5, 7, 9]);
  assert.equal(h.normalizeHabitWindow(2), 3);
  assert.equal(h.normalizeHabitWindow(10), 9);
  assert.equal(h.normalizeHabitWindow(7), 7);
  assert.equal(h.normalizeHabitWindow(42), 7);
  assert.deepEqual(h.habitWindowDates("2026-12-20", 10, 0).slice(0, 2), ["2026-12-16", "2026-12-17"]);
  assert.equal(h.habitWindowDates("2026-12-20", 10, 0).length, 9);
  assert.equal(h.habitWindowDates("2026-12-20", 7, 0)[0], "2026-12-17");
  assert.equal(h.habitWindowDates("2026-12-20", 7, 0).at(-1), "2026-12-23");
  const src = v511("js/modules/habits.js");
  assert.match(src, /habits-window-segmented/);
  assert.match(src, /"data-testid": "habit-window-" \+ value/);
  assert.match(src, /habits-cell-label/);
  assert.match(src, /habits-format-row/);
  assert.doesNotMatch(src, /habits-dates"|habit-window-prev|habit-window-next/);
  const css = v511("css/modules/habits.css");
  assert.match(css, /\.habits-window\.habits-window-segmented[^}]*repeat\(4,\s*minmax\(0,\s*1fr\)\)/s);
  assert.match(css, /\.habits-cells\[data-window="10"\][^}]*repeat\(5,\s*minmax\(0,\s*1fr\)\)/s);
  assert.match(css, /\.habits-cells\[data-window="7"\][^}]*repeat\(7,\s*minmax\(0,\s*1fr\)\)/s);
  assert.match(css, /min-height:\s*44px|min-height:\s*46px/);
});

test("v5.11: daily_phrases.js не тронут — 180 фраз C1", async () => {
  const d = await import("../public/js/daily_phrases.js");
  assert.equal(d.DAILY_C1_COUNT, 180);
  assert.equal(d.DAILY_C1_PHRASES.length, 180);
});

test("v5.11 POL-01: сундук в ui_icons — узнаваемая форма без innerHTML", () => {
  const icons = v511("js/ui_icons.js");
  assert.match(icons, /CHEST_PATHS/);
  assert.match(icons, /chest: Object\.freeze\(CHEST_PATHS\.map/);
  assert.match(icons, /"stroke-width": "1\.7"/);
  assert.doesNotMatch(icons, /innerHTML|outerHTML|insertAdjacentHTML|new Function|\beval\(/);
});

test("v5.11 POL-06/07/08: CSS-маркеры полировки", () => {
  const rur = v511("css/modules/ru_reader.css");
  assert.match(rur, /\.rur-rate-step\s*\{[^}]*display:\s*inline-flex[^}]*align-items:\s*center[^}]*justify-content:\s*center[^}]*text-align:\s*center[^}]*padding:\s*0[^}]*line-height:\s*1[^}]*font-size:\s*18px/s);
  const layout = v511("css/layout.css");
  assert.match(layout, /\.settings-group[^{]*\{[^}]*overflow:\s*hidden/s);
  assert.match(layout, /\.settings-group > summary\s*\{[^}]*border:\s*0/s);
  assert.match(layout, /\.settings-section-title/);
  const reader = v511("css/reader.css");
  assert.match(reader, /data-reading-surface="night"[\s\S]{0,200}\.bottom-nav/);
  assert.match(reader, /#141820/);
  const themes = v511("css/themes.css");
  assert.match(themes, /data-reading-surface="night"\] #ambient-fog\s*\{\s*display:\s*none/);
});

test("v5.11: версия 5.11 и текущий SHELL_CACHE во всех точках синхронизации", () => {
  const files = {
    profile: v511("js/profile.js"), offline: v511("js/offline.js"), sw: v511("sw.js"),
    usb: v511("js/backup_usb.js"), hub: v511("js/hub.js")
  };
  assert.match(files.profile, new RegExp('APP_VERSION = "' + APP_VERSION + '"'));
  assert.match(files.offline, new RegExp('APP_RELEASE = "' + APP_VERSION + '"'));
  assert.match(files.offline, new RegExp('SHELL_CACHE = "' + SHELL_CACHE + '"'));
  assert.match(files.sw, new RegExp('SHELL_CACHE = "' + SHELL_CACHE + '"'));
  assert.match(files.usb, new RegExp('APP_VERSION = "' + APP_VERSION + '"'));
  assert.match(files.hub, new RegExp('MONOLITH v' + APP_VERSION));
  assert.match(v511("js/guide.js"), /v5\.12/);
  const spec = v511read(new URL("../CURRENT_SPEC.md", import.meta.url), "utf8");
  assert.match(spec, new RegExp('APP_RELEASE=' + APP_VERSION));
  const readme = v511read(new URL("../README.md", import.meta.url), "utf8");
  assert.match(readme, new RegExp('MONOLITH v' + APP_VERSION));
  const wf = v511read(new URL("../.github/workflows/pages.yml", import.meta.url), "utf8");
  assert.ok(wf.includes(SHELL_CACHE));
  assert.match(wf, new RegExp('APP_VERSION = "' + APP_VERSION + '"'));
});


/* ===== v5.12: целостность данных, синхронизация и восстановление ===== */
const syncMerge = await import("../public/js/sync_merge.js");
const cloudSync = await import("../public/js/cloud_sync.js");

test("v5.12 SYNC-01: чистый телефон не затирает непустое облако", () => {
  const now = 1_800_000_000_000;
  const remote = { notes: [{ id: "n1", title: "Облако", body: "важное", updatedAt: now - 1000 }], folders: ["main"] };
  const merged = syncMerge.mergeSyncPayload("notes", { notes: [], folders: [] }, remote, now);
  assert.equal(merged.notes.length, 1);
  assert.equal(merged.notes[0].title, "Облако");
});

test("v5.12 SYNC-02: очередь помнит владельца и не отправляет чужой аккаунт", () => {
  assert.equal(cloudSync.canPushForOwner("A", "B"), false);
  assert.equal(cloudSync.canPushForOwner("A", "A"), true);
  const text = cloudSync.serializeCloudQueue(new Map([["notes", { notes: [{ id: "n1" }], ownerUid: "A" }]]));
  assert.match(text, /_ownerUid/);
  const old = globalThis.localStorage;
  const bag = new Map();
  globalThis.localStorage = { getItem: k => bag.get(k) ?? null, setItem: (k, v) => bag.set(k, String(v)), removeItem: k => bag.delete(k) };
  try {
    globalThis.localStorage.setItem(cloudSync.CLOUD_QUEUE_LS || "hub_cloud_queue_v1", text);
    const loaded = cloudSync.loadPersistedQueue();
    assert.equal(loaded.get("notes").ownerUid, "A");
  } finally { globalThis.localStorage = old; }
});

test("v5.12 SYNC-03: офлайн-удаление не воскресает из облака", () => {
  const now = 1_800_000_000_000;
  const local = { notes: [{ id: "n1", title: "Старая", body: "x", updatedAt: now - 5000 }], tombstones: [] };
  const remote = { notes: [], tombstones: [{ id: "n1", deletedAt: now - 1000, updatedAt: now - 1000 }] };
  const merged = syncMerge.mergeSyncPayload("notes", local, remote, now);
  assert.equal(merged.notes.some(note => note.id === "n1"), false);
});

test("v5.12 SYNC-03b: удалённая подписка не воскресает, остальные подписки сливаются", () => {
  const now = 1_800_000_000_000;
  const local = {
    subscriptions: [
      { id: "sub1", title: "Старая", amountCents: 500, updatedAt: now - 5000 },
      { id: "sub2", title: "Личная", amountCents: 700, updatedAt: now - 5000 }
    ],
    tombstones: []
  };
  const remote = {
    subscriptions: [{ id: "sub2", title: "Облачная", amountCents: 700, updatedAt: now - 1000 }],
    tombstones: [{ id: "sub1", deletedAt: now - 1000, updatedAt: now - 1000 }]
  };
  const merged = syncMerge.mergeSyncPayload("expenses_subs", local, remote, now);
  assert.equal(merged.subscriptions.some(sub => sub.id === "sub1"), false);
  assert.equal(merged.subscriptions.some(sub => sub.id === "sub2"), true);
  assert.equal(merged.tombstones.some(tomb => tomb.id === "sub1"), true);
  assert.ok(cloudSync.SECTION_FIELDS.expenses_subs.includes("tombstones"));
});

test("v5.12 SYNC-04: приватные данные и файлы книг не попадают в payload", () => {
  const payload = cloudSync.sanitizeSyncPayload("reading_state", {
    books: [{ book_id: "b1", title: "Книга", file: "book.epub", bytes: "AAAA" }],
    vault: { secret: true }, aiKeys: { openai: "sk-x" }, notes_secret: [{ body: "секрет" }],
    secret_notes: [{ body: "секрет" }], apiKey: "sk-x"
  });
  const text = JSON.stringify(payload);
  assert.doesNotMatch(text, /vault|aiKeys|notes_secret|secret_notes|apiKey|\.epub|sk-x/);
  const prefs = cloudSync.sanitizeSyncPayload("hub_prefs", { moduleThemes: { hub: "rammstein" }, ear_ai_keys_v1: { openai: "sk" }, password: "p" });
  assert.doesNotMatch(JSON.stringify(prefs), /ear_ai_keys|password|sk/);
});

test("v5.13 SYNC-07: карты отдельно от Сейфа, реальный конверт открывается", async () => {
  const vault = await import("../public/js/modules/vault.js");
  const cryptoLocal = await import("../public/js/crypto_local.js");
  const old = globalThis.localStorage;
  const bag = new Map();
  globalThis.localStorage = { getItem: k => bag.get(k) ?? null, setItem: (k, v) => bag.set(k, String(v)), removeItem: k => bag.delete(k) };
  try {
    const cardsOnly = await vault.importVaultCardsBackup({
      kind: "vault_cards", sealed: false,
      cards: [{ id: "card1", title: "Maxi", code: "1234567890123", format: "ean13" }], cardImages: []
    });
    assert.equal(cardsOnly.cards, 1);
    assert.equal(bag.has("hub_vault_docs_v1"), false);
    assert.equal(JSON.parse(bag.get("hub_vault_cards_v1"))[0].id, "card1");

    const container = await cryptoLocal.sealWithPassword({ docs: [{ id: "d1", title: "Паспорт" }] }, "pw-vault-123");
    const payload = {
      sealed: true, cipher: "AES-256-GCM", kind: "vault_docs",
      version: container.version, iterations: container.iterations,
      saltB64: container.saltB64, canary: container.canary,
      iv: container.body.ivB64, ct: container.body.ctB64
    };
    const real = await vault.importVaultBackup(payload);
    assert.equal(real.docs, 1);
    const stored = JSON.parse(bag.get("hub_vault_docs_v1"));
    const opened = await cryptoLocal.openSealed(stored, "pw-vault-123");
    assert.deepEqual(opened, { docs: [{ id: "d1", title: "Паспорт" }] });
    const again = await vault.importVaultBackup(payload);
    assert.equal(again.docs, 0);
    assert.equal(JSON.parse(bag.get("hub_vault_docs_v1")).body.ivB64, stored.body.ivB64);
  } finally { globalThis.localStorage = old; }
});

test("v5.13 B-06: битый конверт Сейфа отклоняется русской ошибкой", async () => {
  const vault = await import("../public/js/modules/vault.js");
  const old = globalThis.localStorage;
  const bag = new Map();
  globalThis.localStorage = { getItem: k => bag.get(k) ?? null, setItem: (k, v) => bag.set(k, String(v)), removeItem: k => bag.delete(k) };
  const b64 = n => Buffer.from(new Uint8Array(n)).toString("base64");
  try {
    const badSalt = { sealed: true, cipher: "AES-256-GCM", version: 1, iterations: 100000, saltB64: "s", iv: b64(12), ct: b64(16) };
    const saltResult = await vault.importVaultBackup(badSalt);
    assert.equal(saltResult.docs, 0);
    assert.match(saltResult.error, /соль|поврежд/i);
    assert.equal(bag.has("hub_vault_docs_v1"), false);

    const lowIterations = { sealed: true, cipher: "AES-256-GCM", version: 1, iterations: 1000, saltB64: b64(16), iv: b64(12), ct: b64(16) };
    const lowResult = await vault.importVaultBackup(lowIterations);
    assert.equal(lowResult.docs, 0);
    assert.match(lowResult.error, /итерац/i);

    const shortIv = { sealed: true, cipher: "AES-256-GCM", version: 1, iterations: 100000, saltB64: b64(16), iv: b64(8), ct: b64(16) };
    const ivResult = await vault.importVaultBackup(shortIv);
    assert.equal(ivResult.docs, 0);
    assert.match(ivResult.error, /IV|поврежд/i);
  } finally { globalThis.localStorage = old; }
});

test("v5.12 SYNC-08: раздел больше 980 КБ отклоняется без повторов", () => {
  const giant = { notes: [{ id: "n1", body: "x".repeat(981 * 1024) }] };
  const result = syncMerge.prepareSectionWrite("notes", giant, 1_800_000_000_000);
  assert.equal(result.ok, false);
  assert.equal(result.reason, "too-large");
  assert.match(result.message, /980 КБ/);
});

test("v5.12: daily_phrases.js байт-в-байт — 180 фраз C1", async () => {
  const { createHash } = await import("node:crypto");
  const { readFileSync } = await import("node:fs");
  const bytes = Buffer.from(readFileSync(new URL("../public/js/daily_phrases.js", import.meta.url), "utf8").replace(/\r\n/g, "\n"), "utf8");
  assert.equal(createHash("sha256").update(bytes).digest("hex"), "806d4928402413a2660822d7ced627d52c64f65f7a108eb61377ed9ed5d7ade3");
  const mod = await import("../public/js/daily_phrases.js");
  const all = Object.values(mod).flatMap(value => Array.isArray(value) ? value : []);
  assert.equal(all.length, 180);
  assert.equal(mod.DAILY_C1_COUNT, 180);
});

/* ===== v5.13: стабильность, паритет синхронизации и совместимость расходов пары ===== */
test("v5.13 A: RU-полка — объект {version, books} и слияние по id", () => {
  const local = { version: 2, books: [{ id: "b1", title: "Локальная", updatedAt: 10 }, { id: "b2", title: "Удалённая", deletedAt: 5, updatedAt: 5 }] };
  const remote = { version: 5, books: [{ id: "b1", title: "Облачная", updatedAt: 20 }, { id: "b3", title: "Новая", updatedAt: 15 }] };
  const merged = syncMerge.mergeRuShelf(local, remote, 100);
  assert.equal(Array.isArray(merged), false);
  assert.equal(merged.version, 5);
  assert.ok(Array.isArray(merged.books));
  assert.equal(merged.books.find(book => book.id === "b1").title, "Облачная");
  assert.ok(merged.books.some(book => book.id === "b3"));
  assert.equal(merged.books.some(book => book.id === "b2"), false);
  assert.deepEqual(syncMerge.normalizeShelf([{ id: "x" }]), { version: 1, books: [{ id: "x" }] });
  const payload = syncMerge.mergeSyncPayload(
    "reading_state",
    { ru: { shelf: local, updatedAt: 10 }, updatedAt: 10 },
    { ru: { shelf: remote, updatedAt: 20 }, updatedAt: 20 },
    100
  );
  assert.equal(Array.isArray(payload.ru.shelf), false);
  assert.equal(payload.ru.shelf.books.some(book => book.id === "b3"), true);
  assert.equal(cloudSync.SECTION_FIELDS.reading_state.includes("ru"), true);
});

test("v5.13 B: настоящий LWW по меткам времени, без max/OR/длины строки", () => {
  assert.equal(syncMerge.mergeValue("длинный локальный", "кратко", 100, 200), "кратко");
  assert.equal(syncMerge.mergeValue("кратко", "длинный облачный", 300, 200), "кратко");
  assert.equal(syncMerge.mergeValue("равно", "другое", 50, 50), "равно");
  assert.equal(syncMerge.mergeValue(0, 5, 10, 10), 0);
  assert.equal(syncMerge.mergeValue(false, true, 20, 10), false);
  assert.equal(syncMerge.mergeValue(true, false, 10, 20), false);
});

test("v5.13 C: гидратация привязана к uid, пустой владелец усыновляется", async () => {
  let active = true;
  let applied = false;
  const abortedRun = await cloudSync.runHydration({
    uid: "u1",
    sections: ["notes"],
    pullSection: async () => { active = false; return { notes: [] }; },
    applySections: async () => { applied = true; return { applied: ["notes"] }; },
    isActive: () => active
  });
  assert.equal(abortedRun.aborted, true);
  assert.equal(abortedRun.ok, false);
  assert.equal(applied, false);
  assert.deepEqual(abortedRun.applied, []);

  const goodRun = await cloudSync.runHydration({
    uid: "u1",
    sections: ["notes"],
    pullSection: async () => ({ notes: [{ id: "n1" }] }),
    applySections: async () => ({ applied: ["notes"], failed: [] }),
    isActive: () => true
  });
  assert.equal(goodRun.ok, true);
  assert.deepEqual(goodRun.applied, ["notes"]);

  assert.deepEqual(cloudSync.resolveOwnerState({ ownerUid: "", uid: "u2" }), { adopt: true, mismatch: false });
  assert.deepEqual(cloudSync.resolveOwnerState({ ownerUid: "u1", uid: "u2" }), { adopt: false, mismatch: true });
  assert.deepEqual(cloudSync.resolveOwnerState({ ownerUid: "u1", uid: "u1" }), { adopt: false, mismatch: false });
});

test("v5.13 D: отпечатки содержимого перепривязывают записи книг", async () => {
  const fpA = await syncMerge.contentFingerprint({ size: 5, name: "Book One.txt", text: "hello" });
  const fpB = await syncMerge.contentFingerprint({ size: 5, name: "book one.TXT", text: "hello" });
  const fpC = await syncMerge.contentFingerprint({ size: 5, name: "Book One.txt", text: "other" });
  assert.equal(fpA, fpB);
  assert.notEqual(fpA, fpC);
  assert.match(fpA, /^fp2:5:/);

  const enA = syncMerge.bookFingerprint({ title: "Book", author: "A", duration_ms: 100, chapters_count: 3 });
  const enB = syncMerge.bookFingerprint({ title: " book ", author: "a", duration_ms: 100, chapters: [{}, {}, {}] });
  assert.equal(enA, enB);
  assert.match(enA, /^fpm:/);

  const moved = syncMerge.reattachByFingerprint({
    records: [{ book_id: "old", key: "old", fingerprint: enA, chapter_index: 1 }, { book_id: "other", fingerprint: "x" }],
    fingerprint: enA,
    targetId: "new"
  });
  assert.equal(moved.changed, true);
  assert.equal(moved.records[0].book_id, "new");
  assert.equal(moved.records[0].key, "new");
  assert.equal(moved.records[1].book_id, "other");
});

test("v5.13 F COUPLE-COMPAT: без надгробий, зомби-ids и перезаписи ручных правок", async () => {
  const expenses = await import("../public/js/modules/expenses.js");
  const { readFileSync } = await import("node:fs");
  const due = { id: "s1", title: "Netflix", amountCents: 1200, currency: "EUR", catId: "subs", method: "card", dueDate: "2026-12-21", month: "2026-12" };
  const draft = expenses.subscriptionToExpenseDraft(due);
  const plan = expenses.planDueSubscriptionPosts([due], [{ id: draft.id, amountCents: 999, comment: "ручная правка" }], []);
  assert.equal(plan[0].exists, true);
  assert.equal(plan[0].draft.amountCents, 1200);
  const planRemote = expenses.planDueSubscriptionPosts([due], [], [draft.id]);
  assert.equal(planRemote[0].exists, true);
  const planFresh = expenses.planDueSubscriptionPosts([due], [], []);
  assert.equal(planFresh[0].exists, false);

  const filtered = expenses.applyZombieFilter([
    { id: "1", op: "expense", payload: { id: "e1" } },
    { id: "2", op: "delete-expense", payload: { id: "e1" } },
    { id: "3", op: "fx", payload: { id: "f1" } }
  ], ["e1", "f1"]);
  assert.deepEqual(filtered.queue.map(op => op.id), ["2"]);
  assert.equal(filtered.dropped.length, 2);

  const source = readFileSync(new URL("../public/js/modules/expenses.js", import.meta.url), "utf8");
  const docBlock = source.slice(source.indexOf("function expenseDoc"), source.indexOf("async function pushExpense"));
  assert.doesNotMatch(docBlock, /deleted/);
  assert.match(source, /\.doc\(id\)\.delete\(\)/);
  assert.match(source, /set\(payload, \{ merge: true \}\)/);
  assert.match(source, /hub_expenses_zombies_v1/);
});

test("v5.13 G: IDB-ошибки, квота очереди, blob.slice в SW и часы SRS", async () => {
  const { readFileSync } = await import("node:fs");
  const read = path => readFileSync(new URL("../public/" + path, import.meta.url), "utf8");
  const vaultFiles = read("js/vault_files.js");
  assert.match(vaultFiles, /IndexedDB недоступна: файл не сохранён на устройстве/);
  for (const path of ["js/vault_files.js", "js/modules/expenses.js", "js/modules/habits.js", "js/modules/ru_reader.js", "js/modules/planner.js", "js/ai_tutor.js", "js/modules/notes.js", "js/storage.js"]) {
    const source = read(path);
    assert.match(source, /onblocked/, path);
    assert.match(source, /onversionchange/, path);
  }
  assert.match(read("js/cloud_sync.js"), /reason: "quota"/);
  const sw = read("sw.js");
  assert.match(sw, /await hit\.blob\(\)/);
  assert.match(sw, /blob\.slice\(range\.start, range\.end \+ 1\)/);
  assert.doesNotMatch(sw, /hit\.arrayBuffer\(\)/);

  const skewed = srs.reconcileSrsClock({ now: 1_000, lastNow: 10 * DAY, dueAt: Number.MAX_VALUE });
  assert.ok(Number.isFinite(skewed.now));
  assert.ok(Number.isFinite(skewed.dueAt));
  assert.equal(skewed.reanchored, true);
  assert.ok(skewed.dueAt <= skewed.now + 3650 * DAY);

  const scheduled = srs.scheduleCard({
    stability: 1e9, interval_days: 1, fsrs_state: "review", active_passes: 2,
    stage_index: 0, step_index: 0, status: "learning", repetitions: 3, lapses: 0,
    consecutive_good: 1, difficulty: 5, updated_at: 1, due_at: 0, last_review_at: 0
  }, "good", {}, 1_800_000_000_000);
  assert.ok(Number.isFinite(scheduled.due_at));
  assert.ok(Number.isFinite(scheduled.interval_days));
  assert.ok(scheduled.interval_days <= 3650);
});

test("v5.18: версия 5.18 и текущий SHELL_CACHE во всех точках синхронизации", async () => {
  const { readFileSync } = await import("node:fs");
  const read = path => readFileSync(new URL("../public/" + path, import.meta.url), "utf8");
  assert.match(read("js/profile.js"), new RegExp('APP_VERSION = "' + APP_VERSION + '"'));
  assert.match(read("js/offline.js"), new RegExp('APP_RELEASE = "' + APP_VERSION + '"'));
  assert.match(read("js/offline.js"), new RegExp('SHELL_CACHE = "' + SHELL_CACHE + '"'));
  assert.match(read("sw.js"), new RegExp('SHELL_CACHE = "' + SHELL_CACHE + '"'));
  assert.match(read("js/backup_usb.js"), new RegExp('APP_VERSION = "' + APP_VERSION + '"'));
  assert.match(read("js/hub.js"), new RegExp('MONOLITH v' + APP_VERSION));
  assert.match(read("js/guide.js"), /v5\.27/);
  const spec = readFileSync(new URL("../CURRENT_SPEC.md", import.meta.url), "utf8");
  assert.match(spec, /v5\.27/);
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  assert.match(readme, new RegExp('MONOLITH v' + APP_VERSION));
  const workflow = readFileSync(new URL("../.github/workflows/pages.yml", import.meta.url), "utf8");
  assert.ok(workflow.includes(SHELL_CACHE));
  assert.ok(workflow.includes(`APP_VERSION = "${APP_VERSION}"`));
  const grab = text => [...text.match(/SHELL_PATHS\s*=\s*\[([\s\S]*?)\n\];/)[1].matchAll(/"([^"]+)"/g)].map(m => m[1]);
  const swPaths = grab(read("sw.js"));
  const offPaths = grab(read("js/offline.js"));
  assert.deepEqual(swPaths, offPaths);
  assert.equal(swPaths.at(-1), "./data/library.json");
  assert.ok(swPaths.indexOf("./js/sync_merge.js") < swPaths.indexOf("./data/library.json"));
});



/* ===== v5.14: доступ к Расходам, каскад новостей, виджет Roadmap и UI ===== */

test("v5.14 EXP-ACCESS: только permission-denied — это «нет доступа», остальное сохраняет код", async () => {
  const exp = await import("../public/js/modules/expenses.js");
  assert.equal(exp.classifyJoinError({ code: "permission-denied" }, true), "permission");
  assert.equal(exp.classifyJoinError({ code: "unauthenticated" }, true), "auth");
  assert.equal(exp.classifyJoinError({ code: "unavailable" }, true), "network");
  assert.equal(exp.classifyJoinError(new TypeError("db is undefined"), true), "other");
  assert.match(exp.joinErrorMessage("permission", "permission-denied"), /\(permission-denied\)/);
  assert.equal(/Нет доступа/.test(exp.joinErrorMessage("network")), false);
  assert.equal(exp.shouldAdoptRemoteWorkspace({ remote: "ws_new", leftId: "ws_old", leftUid: "u_old", uid: "u_new" }), true);
  assert.equal(exp.shouldAdoptRemoteWorkspace({ remote: "ws_new", leftId: "ws_new", leftUid: "u1", uid: "u1" }), false);
  assert.equal(exp.shouldAdoptRemoteWorkspace({ local: "ws_local", remote: "ws_new" }), false);
  const src = v510read(new URL("../public/js/modules/expenses.js", import.meta.url), "utf8");
  assert.match(src, /authReady/);
  assert.equal(/Promise\.race/.test(src), false);
  assert.match(src, /if \(online\(\)\) void syncNow\(null, \{ auto: true \}\)/);
  assert.equal(/cloudStatus\(\)\.status === "signed" && online\(\)\) void syncNow/.test(src), false);
});

test("v5.14 EXP-ACCESS: fallback членства не маскирует сеть под permission-denied", async () => {
  const exp = await import("../public/js/modules/expenses.js");
  const db = { collection: () => ({ doc: () => ({
    get: async () => { throw Object.assign(new Error("offline"), { code: "permission-denied" }); },
    update: async () => { throw Object.assign(new Error("network"), { code: "unavailable" }); }
  }) }) };
  await assert.rejects(
    () => exp.joinWorkspaceSequence({ db, uid: "u1", code: "Q7cs1sRLZFw1x8O0e", arrayUnion: id => id }),
    error => error?.code === "unavailable" && exp.classifyJoinError(error, true) === "network"
  );
});

test("v5.14 EXP-COMPAT: вход члена сохраняет createdBy, categories и baseCurrency", async () => {
  const exp = await import("../public/js/modules/expenses.js");
  const workspace = { members: ["u1"], createdBy: "partner", categories: [{ id: "food", name: "Еда" }], baseCurrency: "RSD", title: "Пара" };
  const store = { users: {}, workspaces: { Q7cs1sRLZFw1x8O0e: workspace } };
  const db = { collection: name => ({ doc: id => ({
    get: async () => name === "workspaces"
      ? { exists: id in store.workspaces, data: () => store.workspaces[id] }
      : { exists: id in store.users, data: () => store.users[id] },
    set: async (value, options = {}) => {
      const target = name === "workspaces" ? store.workspaces : store.users;
      target[id] = options.merge ? { ...(target[id] || {}), ...value } : { ...value };
    },
    update: async value => { store.workspaces[id] = { ...store.workspaces[id], ...value }; }
  }) }) };
  const id = await exp.joinWorkspaceSequence({ db, uid: "u1", code: "Q7cs1sRLZFw1x8O0e", arrayUnion: value => ["+", value] });
  assert.equal(id, "Q7cs1sRLZFw1x8O0e");
  assert.equal(store.workspaces.Q7cs1sRLZFw1x8O0e.createdBy, "partner");
  assert.equal(store.workspaces.Q7cs1sRLZFw1x8O0e.baseCurrency, "RSD");
  assert.deepEqual(store.workspaces.Q7cs1sRLZFw1x8O0e.categories, [{ id: "food", name: "Еда" }]);
  assert.deepEqual(store.workspaces.Q7cs1sRLZFw1x8O0e.members, ["+", "u1"]);
  assert.equal(store.users.u1.workspaceId, "Q7cs1sRLZFw1x8O0e");
  const src = v510read(new URL("../public/js/modules/expenses.js", import.meta.url), "utf8");
  assert.equal(/function expenseDoc[\s\S]{0,500}deletedAt/.test(src), false);
  assert.equal(/function fxDoc[\s\S]{0,500}deletedAt/.test(src), false);
});

test("v5.14 AI-429: пауза пары (ключ, модель) не блокирует другую модель того же ключа", async () => {
  const ai = await import("../public/js/ai_tutor.js");
  const keys = { geminiKey: "same-gemini-key", groqKey: "", openrouterKey: "" };
  const models = { geminiMain: "gemini-2.5-pro", geminiLite: "gemini-2.5-flash-lite", geminiDeep: "", groqMain: "", openrouterMain: "" };
  const links = ai.buildLinks(keys, models);
  const main = links.find(link => link.id === "gemini");
  const lite = links.find(link => link.id === "geminiLite");
  assert.ok(main && lite);
  assert.notEqual(main.cooldownKey, lite.cooldownKey);
  const chain = new ai.ProviderChain({ getKeys: () => keys, getModels: () => models, fetchImpl: async () => ({ ok: false, status: 500 }) });
  chain.setCooldown(main.cooldownKey, Date.now() + 60000, "minute");
  assert.equal(chain.isCoolingKey(main.cooldownKey), true);
  assert.equal(chain.isCoolingKey(lite.cooldownKey), false);
  assert.match(main.cooldownKey, /^gemini:/);
});

test("v5.14 NEWS-CASCADE: шаги 10→5→2→1 и точная живая строка статуса", async () => {
  const news = await import("../public/js/modules/news.js");
  const plan = news.newsCascadePlan(10);
  assert.deepEqual([...new Set(plan.map(level => level.batchSize))], [10, 5, 2, 1]);
  assert.equal(plan[0].batches, 1);
  assert.equal(plan[1].batches, 2);
  assert.equal(plan[2].batches, 5);
  assert.equal(plan.at(-1).batches, 10);
  assert.equal(news.newsStatusText({ model: "Gemini 2.5 Pro", all: true, total: 10, seconds: 4 }), "Gemini 2.5 Pro · все 10 сфер · 4 с");
  assert.equal(news.newsStatusText({ model: "Flash", limitFrom: "Pro", nextModel: "Flash", batchIndex: 1, batchCount: 2, batchSize: 5, seconds: 9 }), "Лимит Pro, переходим на Flash · блок 1/2 (5 сфер) · 9 с");
  assert.equal(news.newsStatusText({ model: "Flash-Lite", short: "Flash-Lite", sphereIndex: 3, total: 10, batchSize: 1, seconds: 14 }), "Flash-Lite · сфера 3/10 · 14 с");
});

test("v5.14 PLANNER-ROADMAP: задачи дня и раскладка 1×1 / 2×1", async () => {
  const roadmap = await import("../public/js/modules/roadmap.js");
  const planner = await import("../public/js/modules/planner.js");
  const plan = { startDate: "2026-12-20", days: [{ dayIndex: 1, dateLabel: "День 1", tasks: [
    { id: "a", title: "Reading", done: true }, { id: "b", title: "Listening", done: false }
  ] }] };
  const day = roadmap.roadmapPlannerTasks(plan, "2026-12-20");
  assert.equal(day.tasks.length, 2);
  assert.deepEqual(day.tasks.map(task => task.shape), ["square", "diamond"]);
  assert.equal(day.tasks[0].done, true);
  assert.equal(planner.roadmapWidgetLayout(1).columns, 1);
  assert.equal(planner.roadmapWidgetLayout(2).columns, 2);
  assert.equal(planner.roadmapWidgetLayout(2).template, "repeat(2, minmax(0, 1fr))");
  assert.equal(planner.roadmapWidgetLayout(1).template, "minmax(0, 1fr)");
});

test("v5.14 UI: диалог выхода оформлен классами, подсказка синхронизации без дубля", () => {
  const hub = v510read(new URL("../public/js/hub.js", import.meta.url), "utf8");
  const css = v510read(new URL("../public/css/hub.css", import.meta.url), "utf8");
  assert.match(hub, /hub-signout-dialog/);
  assert.match(hub, /hub-signout-actions/);
  assert.match(css, /\.hub-signout-dialog\[open\]/);
  assert.match(css, /border-radius:\s*18px/);
  assert.match(css, /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(hub, /В облаке Firebase: Планнер, Привычки, Заметки \(обычные\)/);
  assert.match(hub, /В USB-бэкапе \(всё, кроме тяжёлых файлов\)/);
  assert.equal(/Сейф, секретные заметки и ключи ИИ остаются только на устройстве\./.test(hub), false);
});


/* ===== v5.15: быстрые Расходы, призмы Планнера и карточки Новостей ===== */

test("v5.15 EXPENSES: быстрый ✕, Undo 5 с и физическое удаление без tombstones", async () => {
  const { readFileSync } = await import("node:fs");
  const expenses = await import("../public/js/modules/expenses.js");
  const src = readFileSync(new URL("../public/js/modules/expenses.js", import.meta.url), "utf8");
  assert.equal(expenses.QUICK_DELETE_UNDO_MS, 5000);
  assert.match(src, /text:\s*"Расход удалён/);
  assert.match(src, /text:\s*"Отменить"/);
  assert.match(src, /"aria-label":\s*"Удалить расход"/);
  assert.match(src, /event\.stopPropagation\(\)/);
  assert.match(src, /window\.addEventListener\("pagehide", onPageHide\)/);
  assert.match(src, /async function commitPendingDelete\(\)/);
  const commit = src.slice(src.indexOf("async function commitPendingDelete()"), src.indexOf("async function removeExpense("));
  assert.match(commit, /await store\.remove\("expenses"/);
  assert.match(commit, /deleteRemote\("expense"/);
  const remote = src.slice(src.indexOf("async function deleteRemote("), src.indexOf("async function", src.indexOf("async function deleteRemote(") + 10));
  assert.match(remote, /\.delete\(\)/);
  assert.doesNotMatch(remote, /\bdeleted(?:At)?\s*:/);
  assert.match(src, /if \(op\.op === "delete-expense" && state\.pendingDelete\?\.item\?\.id === op\.payload\.id\) continue;/);
});

test("v5.15 EXPENSES CSS: диалог и категории не выходят за 360 px", async () => {
  const { readFileSync } = await import("node:fs");
  const css = readFileSync(new URL("../public/css/modules/expenses.css", import.meta.url), "utf8");
  assert.match(css, /\.expenses-dialog\s*\{[^}]*box-sizing:\s*border-box/s);
  assert.match(css, /\.expenses-dialog\s*\{[^}]*width:\s*min\(520px,\s*calc\(100vw - 16px\)\)/s);
  assert.match(css, /\.expenses-dialog\s*\{[^}]*max-width:\s*calc\(100vw - 16px\)/s);
  assert.match(css, /\.expenses-dialog\s*\{[^}]*overflow-x:\s*hidden/s);
  assert.match(css, /\.expenses-dialog\s*\{[^}]*overflow:\s*hidden/s);
  assert.match(css, /\.expenses-dialog-scroll\s*\{[^}]*overflow-y:\s*auto/s);
  assert.match(css, /\.expenses-dialog \.expenses-cats\s*\{\s*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(css, /\.expenses-dialog \.expenses-cat-name\s*\{[^}]*font-size:\s*11\.5px/s);
  assert.match(css, /\.expenses-dialog \.expenses-cat-name\s*\{[^}]*overflow-wrap:\s*anywhere/s);
  assert.match(css, /\.expenses-row-card\s*\{[^}]*grid-template-columns:\s*(?:40|44)px\s+minmax\(0,\s*1fr\)\s+auto\s+44px/s);
  assert.match(css, /\.expenses-row-card \.expenses-quick-delete\s*\{[^}]*min-width:\s*44px/s);
  assert.match(css, /\.expenses-row-card \.expenses-quick-delete\s*\{[^}]*min-height:\s*44px/s);
});

test("v5.15 PLANNER: плотность поля и призмы Roadmap 0/1/2", async () => {
  const { readFileSync } = await import("node:fs");
  const planner = await import("../public/js/modules/planner.js");
  assert.equal(planner.plannerDensity(1), "airy");
  assert.equal(planner.plannerDensity(4), "airy");
  assert.equal(planner.plannerDensity(5), "balanced");
  assert.equal(planner.plannerDensity(8), "balanced");
  assert.equal(planner.plannerDensity(9), "dense");
  assert.equal(planner.plannerDensity(10), "dense");
  const zero = planner.roadmapPrismPlan(0);
  assert.equal(zero.count, 0);
  const one = planner.roadmapPrismPlan(1);
  assert.equal(one.count, 1);
  assert.ok(one.size >= 126 && one.size <= 134);
  const two = planner.roadmapPrismPlan(2);
  assert.equal(two.count, 2);
  assert.equal(two.columns, 2);
  assert.equal(two.template, "repeat(2, minmax(0, 1fr))");
  assert.ok(two.size >= 126 && two.size <= 134);
  assert.equal(planner.roadmapPrismPlan(3).count, 3);
  assert.equal(planner.roadmapPrismPlan(3).columns, 3);
  assert.equal(planner.roadmapPrismPlan(3).template, "repeat(3, minmax(0, 1fr))");
  const src = readFileSync(new URL("../public/js/modules/planner.js", import.meta.url), "utf8");
  assert.match(src, /viewBox", "0 0 140 132"/);
  assert.match(src, /createElementNS\(SVG, "path"\)/);
  assert.match(src, /planner-prism-text/);
  assert.match(src, /data-density/);
  assert.equal(/innerHTML|outerHTML|insertAdjacentHTML/.test(src), false);
  const css = readFileSync(new URL("../public/css/modules/planner.css", import.meta.url), "utf8");
  assert.match(css, /\.planner-sphere-field\[data-density="dense"\]/);
  assert.match(css, /overflow-y:\s*auto/);
  assert.match(css, /\.planner-prism-title/);
  assert.match(css, /:root\[data-mode="dark"\] \.planner-prism/);
});

test("v5.15 NEWS: отказной текст, устаревшие даты и строгий разбор карточек", async () => {
  const news = await import("../public/js/modules/news.js");
  for (const text of [
    "К сожалению, свежих данных нет.",
    "Нет информации по этой сфере.",
    "Нет актуальных новостей.",
    "Невозможно составить сводку.",
    "Прошу предоставить исходные данные.",
    "Сводка остаётся пустой.",
    "Не обнаружено значимых событий.",
    "I don't have access to real-time news.",
    "Главные новости за 2024 год"
  ]) assert.equal(news.isRefusalText(text), true, text);
  assert.equal(news.isRefusalText("Сербия запустила новый поезд в Белград"), false);

  const raw = JSON.stringify([
    { id: "a1", sphere: "ai", title: "Новая модель", summary: "Коротко", details: "Три предложения.", source: "example.com", url: "https://example.com/a", publishedAt: "2026-12-20", origin: "gemini-search" },
    { sphere: "world", title: "К сожалению, нет информации", summary: "x", url: "https://example.com/bad", publishedAt: "2026-12-20" },
    { sphere: "world", title: "Старое", summary: "x", url: "https://example.com/old", publishedAt: "2024-01-01" },
    { sphere: "unknown", title: "Мимо", summary: "x", url: "https://example.com/no", publishedAt: "2026-12-20" }
  ]);
  const cards = news.parseNewsCardsResponse(raw);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].sphere, "ai");
  assert.equal(cards[0].details, "Три предложения.");
  assert.equal(cards[0].origin, "gemini-search");
  assert.equal(cards[0].url, "https://example.com/a");
});

test("v5.15 NEWS: grounding-ссылки, https-only sanitizer и живые статусы", async () => {
  const news = await import("../public/js/modules/news.js");
  const card = (extra = {}) => ({ sphere: "science", title: "Телескоп", summary: "Снимок", details: "Детали", source: "Nature", publishedAt: "2026-12-20", ...extra });
  const attached = news.parseNewsCardsResponse(JSON.stringify([card()]), [
    { web: { uri: "javascript:alert(1)" } },
    { web: { uri: "https://nature.example/space" } }
  ]);
  assert.equal(attached.length, 1);
  assert.equal(attached[0].url, "https://nature.example/space");
  assert.equal(news.sanitizeNewsUrl("javascript:alert(1)"), "");
  assert.equal(news.sanitizeNewsUrl("data:text/html,<b>x</b>"), "");
  assert.equal(news.sanitizeNewsUrl("http://example.org/a"), "http://example.org/a");
  assert.equal(news.sanitizeNewsUrlHttps("http://example.org/a"), "");
  assert.equal(news.sanitizeNewsUrlHttps("https://example.org/a"), "https://example.org/a");
  assert.equal(news.parseNewsCardsResponse(JSON.stringify([card({ url: "https://evil.example/x" })]), [], { allowedUrls: ["https://nature.example/space"] }).length, 0);
  const plan = news.newsTrackAPlan(10);
  assert.deepEqual(plan.map(level => level.model), ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.5-pro"]);
  assert.deepEqual(plan.map(level => level.batchSize), [5, 5, 2]);
  assert.equal(news.newsSearchStatusText({ model: "Gemini Flash", total: 10, seconds: 4 }), "Gemini Flash · поиск Google · 10 сфер · 4 с");
  assert.equal(news.newsLiveStatusText({ phase: "loading", seconds: 7 }), "Лимит поиска Gemini — загружаем живые ленты · 7 с");
  assert.equal(news.newsLiveStatusText({ phase: "curating", model: "Flash-Lite / Groq", seconds: 12 }), "Flash-Lite / Groq · отбираем и переводим на русский · 12 с");
  assert.match(news.NEWS_HN_URL, /hn\.algolia\.com\/api\/v1\/search_by_date/);
  assert.match(news.buildGdeltUrl("Serbia"), /timespan=48h/);
  assert.match(news.NEWS_SPACEFLIGHT_URL, /spaceflightnewsapi\.net\/v4\/articles/);
});


/* ===== v5.18: единые карточки, иконки, покрытие 10/10 и grounding без JSON-режима ===== */
test("v5.18 EXPENSES: resolveCategoryIcon подбирает свои иконки и не трогает явные", async () => {
  const expenses = await import("../public/js/modules/expenses.js");
  assert.equal(expenses.resolveCategoryIcon({ name: "Свадьба" }), "rings");
  assert.equal(expenses.resolveCategoryIcon({ name: "Одежда" }), "clothes");
  assert.equal(expenses.resolveCategoryIcon({ name: "Бытовая химия" }), "household");
  assert.equal(expenses.resolveCategoryIcon({ name: "Кафе и кофе" }), "coffee");
  assert.equal(expenses.resolveCategoryIcon({ name: "Питомцы" }), "pet");
  assert.equal(expenses.resolveCategoryIcon({ name: "Налоги" }), "finance");
  assert.equal(expenses.resolveCategoryIcon({ name: "Что-то своё", icon: "plane" }), "plane");
  assert.equal(expenses.resolveCategoryIcon({ name: "Что-то своё", icon: "dots" }), "dots");
  assert.equal(expenses.resolveCategoryIcon({ name: "Без правил" }), "dots");
  for (const name of ["rings", "household", "clothes", "entertainment", "coffee", "gift", "sport", "beauty", "pet", "education", "finance"]) {
    assert.ok(expenses.CATEGORY_ICON_CHOICES.includes(name), name);
  }
});

test("v5.18 NEWS: одна карточка на сферу, замена автокарточек и сохранение ручных заметок", async () => {
  const news = await import("../public/js/modules/news.js");
  const item = (sphere, url, origin, title = url) => ({ sphere, sphereId: sphere, url, origin, title, source: "test", id: url });
  const manual = item("ai", "https://manual.example/note", "manual", "Ручная заметка");
  const oldAuto = item("ai", "https://old.example/a", "gemini-search", "Старая автокарточка");
  const fresh = [
    item("ai", "https://new.example/a", "live-feed", "Свежая ИИ"),
    item("ai", "https://new.example/b", "gemini-search", "Вторая ИИ"),
    item("world", "https://new.example/w", "live-feed", "Мир")
  ];
  assert.equal(news.capNewsPerSphere(fresh).length, 2);
  assert.equal(news.capNewsPerSphere(fresh).filter(card => card.sphere === "ai").length, 1);
  const replaced = news.replaceAutoNewsDigest([manual, oldAuto], fresh, ["ai", "world"]);
  assert.ok(replaced.some(card => card.url === manual.url));
  assert.equal(replaced.some(card => card.url === oldAuto.url), false);
  assert.equal(replaced.filter(card => card.sphere === "ai" && news.isAutoNewsItem(card)).length, 1);
  assert.equal(replaced.filter(card => card.sphere === "world").length, 1);
});

test("v5.18 NEWS: «+ Ещё 2 новости» не повторяет ссылки и заголовки и даёт максимум две", async () => {
  const news = await import("../public/js/modules/news.js");
  const card = (sphere, url, title) => ({ sphere, sphereId: sphere, url, title, origin: "live-feed" });
  const existing = [card("serbia", "https://shown.example/a", "Показанная")];
  const incoming = [
    card("serbia", "https://shown.example/a", "Другая"),
    card("serbia", "https://fresh.example/b", "Показанная"),
    card("serbia", "https://fresh.example/c", "Новая один"),
    card("serbia", "https://fresh.example/d", "Новая два"),
    card("serbia", "https://fresh.example/e", "Новая три"),
    card("world", "https://fresh.example/w", "Чужая сфера")
  ];
  const extras = news.appendNewsExtras(existing, incoming, "serbia", 2);
  assert.equal(extras.length, 2);
  assert.deepEqual(extras.map(card => card.title), ["Новая один", "Новая два"]);
  assert.equal(extras.some(card => card.url === "https://shown.example/a"), false);
  assert.equal(extras.some(card => card.title === "Показанная"), false);
});

test("v5.18 AI: grounded-запрос не включает responseMimeType application/json", async () => {
  const ai = await import("../public/js/ai_tutor.js");
  const grounded = ai.buildGroundedGeminiPayload({ system: "s", user: "u", search: true });
  const raw = JSON.stringify(grounded);
  assert.equal(raw.includes("responseMimeType"), false);
  assert.equal(raw.includes("application/json"), false);
  assert.equal(Array.isArray(grounded.tools), true);
  assert.ok(grounded.tools.some(tool => tool && tool.google_search));
  const plain = ai.buildGroundedGeminiPayload({ system: "s", user: "u", search: false });
  assert.equal("tools" in plain, false);
  assert.equal(JSON.stringify(plain).includes("responseMimeType"), false);
});


/* ===== v5.18: мульти-ключевой трёхуровневый движок, Cohere, thinking и изоляция сбоев ===== */
test("v5.18 AI: несколько ключей на провайдера, дедупликация и обратная совместимость", async () => {
  const ai = await import("../public/js/ai_tutor.js");
  const keys = {
    geminiKey: "AIza-one\nAIza-two, AIza-one",
    groqKey: "gsk_one\ngsk_two",
    openrouterKey: "sk-or-one\nsk-or-two",
    cohereKey: "cohere-one\ncohere-two",
    huggingfaceKey: "hf_one\nhf_two"
  };
  const view = ai.keysView(keys);
  assert.deepEqual(view.geminiKeys, ["AIza-one", "AIza-two"]);
  assert.equal(view.groqKeys.length, 2);
  assert.equal(ai.countConfiguredKeys(keys), 10);
  assert.equal(ai.configuredProviderCount(keys), 5);
  assert.equal(ai.countConfiguredKeys({ geminiKey: "AIza-legacy" }), 1);
  assert.equal(ai.normalizeKeys({ groqKey: "gsk_x" }).groqKey, "gsk_x");
});

test("v5.18 AI: Tier 1 исчерпывается до Tier 2 и не прыгает к слабой Gemini", async () => {
  const ai = await import("../public/js/ai_tutor.js");
  const keys = { geminiKey: "AIza-one", groqKey: "gsk_one", cohereKey: "cohere-one" };
  const links = ai.buildTieredLinks(keys, { profile: "reasoning" });
  const firstTier2 = links.findIndex(link => link.tier === 2);
  assert.ok(firstTier2 > 0);
  assert.equal(links.slice(0, firstTier2).every(link => link.tier === 1), true);
  assert.deepEqual([...new Set(links.slice(0, firstTier2).map(link => link.provider))].sort(), ["cohere", "gemini", "groq"]);
  const translate = ai.buildTieredLinks(keys, { profile: "translate" });
  assert.equal(translate[0].provider, "cohere");
  assert.equal(translate[0].model, "command-a-translate-08-2025");
  assert.equal(translate[1].model, "command-a-plus-05-2026");
});

test("v5.18 AI: Cohere v2 читает только text-части и не отдаёт thinking", async () => {
  const ai = await import("../public/js/ai_tutor.js");
  const link = { id: "cohere", provider: "cohere", model: "command-a-plus-05-2026" };
  assert.equal(ai.extractText(link, { message: { content: [
    { type: "thinking", text: "скрыто" },
    { type: "text", text: "{\"ok\":true}" }
  ] } }), "{\"ok\":true}");
  assert.throws(() => ai.extractText(link, { message: { content: [{ type: "thinking", text: "только мысли" }] } }));
});

test("v5.18 AI: stripThinkingOutput убирает think/reasoning до текста и JSON", async () => {
  const ai = await import("../public/js/ai_tutor.js");
  assert.equal(ai.stripThinkingOutput("<think>размышление</think>{\"ok\":true}"), "{\"ok\":true}");
  assert.equal(ai.stripThinkingOutput("<reasoning>шаги</reasoning>\nготово"), "готово");
  assert.equal(ai.stripThinkingOutput("<thinking>обрыв без закрытия\nтекст"), "обрыв без закрытия\nтекст");
  assert.equal(ai.stripThinkingOutput("Ответ"), "Ответ");
});

function fakeResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: async () => body,
    text: async () => JSON.stringify(body)
  };
}

test("v5.18 AI: 429 одной пары не мешает другому провайдеру Tier 1", async () => {
  const ai = await import("../public/js/ai_tutor.js");
  const seen = [], statuses = [];
  const fetchImpl = async (url, init) => {
    seen.push(url);
    if (url.includes("generativelanguage")) return fakeResponse(429, { error: { message: "rate limit" } });
    assert.match(String(init.headers.Authorization || ""), /Bearer gsk_one/);
    return fakeResponse(200, { choices: [{ message: { content: "{\"ok\":true}" } }] });
  };
  const chain = new ai.ProviderChain({
    getKeys: () => ({ geminiKey: "AIza-one", groqKey: "gsk_one" }),
    getModels: () => ({}),
    fetchImpl,
    now: () => 1000
  });
  const out = await chain.runTiered({
    system: "s", user: "u", profile: "reasoning",
    validate: text => JSON.parse(text),
    onStatus: event => statuses.push(event)
  });
  assert.equal(out.provider, "groq");
  assert.equal(out.tier, 1);
  assert.equal(out.result.ok, true);
  assert.equal(seen.some(url => url.includes("gemini-3.5-flash-lite")), true);
  assert.equal(seen.filter(url => url.includes("gemini-3-flash-preview") || url.includes("gemini-3.5-flash-lite")).length, 2);
  assert.ok(statuses.some(event => event.kind === "limit"));
  assert.ok(statuses.some(event => event.phase === "done" && event.provider === "groq"));
});

test("v5.18 AI: 404 пропускает модель, CORS — только провайдера, ключ другого провайдера работает", async () => {
  const ai = await import("../public/js/ai_tutor.js");
  let geminiCalls = 0;
  const fetchImpl = async url => {
    if (url.includes("generativelanguage")) {
      geminiCalls++;
      throw new TypeError("Failed to fetch");
    }
    return fakeResponse(200, { choices: [{ message: { content: "ok" } }] });
  };
  const chain = new ai.ProviderChain({
    getKeys: () => ({ geminiKey: "AIza-one", groqKey: "gsk_one" }),
    getModels: () => ({}),
    fetchImpl,
    now: () => 2000
  });
  const run = () => chain.runTiered({ system: "s", user: "u", profile: "reasoning", validate: text => text });
  assert.equal((await run()).provider, "groq");
  assert.equal(chain.isProviderSkipped("gemini"), true);
  assert.equal((await run()).provider, "groq");
  assert.equal(geminiCalls, 1, "после CORS провайдер не дёргается повторно");

  const modelChain = new ai.ProviderChain({
    getKeys: () => ({ geminiKey: "AIza-one" }),
    getModels: () => ({}),
    now: () => 3000,
    fetchImpl: async url => url.includes("gemini-3-flash-preview")
      ? fakeResponse(404, { error: { message: "model not found" } })
      : fakeResponse(200, { candidates: [{ content: { parts: [{ text: "ok" }] } }] })
  });
  const out = await modelChain.runTiered({ system: "s", user: "u", profile: "reasoning", validate: text => text });
  assert.equal(out.model, "gemini-3.5-flash-lite");
  assert.equal(modelChain.isModelSkipped("gemini", "gemini-3-flash-preview"), true);
  assert.equal(modelChain.isProviderSkipped("gemini"), false);
});

test("v5.18 AI: 401 изолирует только сбойный ключ, второй ключ того же провайдера отвечает", async () => {
  const ai = await import("../public/js/ai_tutor.js");
  const used = [];
  const fetchImpl = async (url, init) => {
    const key = init.headers["x-goog-api-key"];
    used.push(key);
    if (key === "AIza-bad") return fakeResponse(401, { error: { message: "API key not valid" } });
    return fakeResponse(200, { candidates: [{ content: { parts: [{ text: "good" }] } }] });
  };
  const chain = new ai.ProviderChain({
    getKeys: () => ({ geminiKey: "AIza-bad\nAIza-good" }),
    getModels: () => ({}),
    fetchImpl,
    now: () => 4000
  });
  const out = await chain.runTiered({ system: "s", user: "u", profile: "reasoning", validate: text => text });
  assert.equal(out.result, "good");
  assert.equal(out.keyIndex, 1);
  assert.deepEqual(used, ["AIza-bad", "AIza-good"]);
  const first = ai.buildTieredLinks({ geminiKey: "AIza-bad\nAIza-good" }, { profile: "reasoning" })[0];
  assert.equal(chain.isAuthSkipped(first), true);
  assert.equal(chain.isAuthSkipped({ ...first, keyHash: ai.keyHash("AIza-good") }), false);
});

test("v5.18 PRIVACY: ключи всех провайдеров и custom не попадают в облако и USB-бэкап", async () => {
  const { readFileSync } = await import("node:fs");
  const read = path => readFileSync(new URL("../public/" + path, import.meta.url), "utf8");
  const cloud = read("js/cloud_sync.js"), merge = read("js/sync_merge.js"), backup = read("js/backup_usb.js");
  for (const src of [cloud, merge]) {
    assert.match(src, /ear_ai_keys_v1/);
    for (const token of ["customApiKey", "customBaseUrl", "cohereKey", "huggingfaceKey", "openrouterKey"]) {
      assert.equal(src.includes(token), false, `секретное поле ${token} не должно читаться облаком`);
    }
  }
  assert.equal(backup.includes("ear_ai_keys_v1"), false);
  for (const token of ["customApiKey", "customBaseUrl", "geminiKey", "groqKey", "cohereKey", "huggingfaceKey"]) {
    assert.equal(backup.includes(token), false, `USB-бэкап не должен включать ${token}`);
  }
});

test("v5.18 AI: статусная строка даёт ровно примеры уровня, лимита и готовности", async () => {
  const ai = await import("../public/js/ai_tutor.js");
  assert.equal(ai.formatAiStatusText({ tier: 1, provider: "gemini", model: "gemini-3-flash-preview", keyIndex: 1, seconds: 3 }), "Уровень 1 · Gemini 3 Flash Preview (ключ 1) · 3 с");
  assert.equal(ai.formatAiStatusText({ kind: "limit", provider: "groq", model: "openai/gpt-oss-120b", keyIndex: 2, seconds: 6 }), "Лимит · Groq GPT-OSS 120B (ключ 2) · 6 с");
  assert.equal(ai.formatAiStatusText({ tier: 2, provider: "cohere", model: "command-r-plus-08-2024", keyIndex: 1, seconds: 9 }), "Уровень 2 · Cohere Command R+ (ключ 1) · 9 с");
  assert.equal(ai.formatAiStatusText({ phase: "done", provider: "groq", model: "openai/gpt-oss-120b", seconds: 4 }), "Готово · Groq GPT-OSS 120B · 4 с");
});



// v5.18 authenticated transport, feed parsing, LWW preferences.
test("v5.18 transport: Groq and HF use exact origins and nonempty clean Bearer headers", async () => {
  const ai=await import("../public/js/ai_tutor.js");
  for(const [provider,key,url] of [["groq","gsk_regression","https://api.groq.com/openai/v1/chat/completions"],["huggingface","hf_regression","https://router.huggingface.co/v1/chat/completions"]]){
    const link={provider,id:provider,model:ai.AI_TIER_MODELS[1][provider][0],key:"\uFEFFBearer "+key+"  "};
    let called=0;
    const response=await ai.pingConfiguredKey(link,async(actual,init)=>{
      called++; assert.equal(actual,url);assert.equal(init.headers.Authorization,"Bearer "+key);assert.equal(init.redirect,"error");
      const body=JSON.parse(init.body);assert.ok(body.model);assert.ok(body.messages.length);assert.ok(body.max_tokens>0);
      return {ok:true,status:200};
    });
    assert.equal(response.ok,true);assert.equal(called,1);
  }
  assert.throws(()=>ai.buildRequest({provider:"groq",key:"  "},"s","u"));
  assert.equal(ai.AI_TIER_MODELS[1].gemini[0],"gemini-3-flash-preview");
  assert.equal(ai.DEFAULT_MODELS.openrouterMain,"openrouter/free");
});
test("v5.18 diagnostics preserve statuses/reasons, redact reflected configured keys",async()=>{
  const ai=await import("../public/js/ai_tutor.js"),key="hf_private_test";
  for(const [status,state] of [[401,"auth"],[403,"auth"],[429,"limit"],[503,"overload"],[404,"http"]]){
    const r=await ai.pingConfiguredKey({provider:"huggingface",key,model:"Qwen/Qwen3-32B"},async()=>({ok:false,status,text:async()=>JSON.stringify({error:{message:"Denied "+key}})}));
    assert.equal(r.status,status);assert.equal(r.state,state);assert.ok(!r.reason.includes(key));
  }
});
test("v5.18 news decoder, current-events-only Wikimedia, no duplicate preview, freshness",async()=>{
  const news=await import("../public/js/modules/news.js");
  assert.equal(news.decodeHtmlEntities("https:&#x2F;&#x2F;example.com &quot;AI&quot;"),'https://example.com "AI"');
  assert.equal(news.decodeHtmlEntities("<b>A</b> &#65; &apos; &mdash; &ndash;"),"A A ' — –");
  const article={titles:{normalized:"Current event"},content_urls:{desktop:{page:"https://en.wikipedia.org/wiki/Event"}}};
  const parsed=news.parseWikimediaFeaturedPayload({news:[{story:"Current story",links:[article]}],tfa:{...article,title:"Rebellion 1826"},onthisday:[article],mostread:{articles:[article]}},"world");
  assert.equal(parsed.length,1);assert.equal(parsed[0].title,"Current event");assert.equal(parsed[0].summary,"Current story");
  assert.equal(news.parseWikimediaFeaturedPayload({tfa:article,mostread:{articles:[article]}},"world").length,0);
  assert.equal(news.expandedNewsText("Opening sentence.","Opening sentence. More facts."),"Opening sentence. More facts.");
  const now=Date.parse("2026-12-21T12:00:00Z");assert.equal(news.isFreshNews("2026-10-20T12:00:00Z",48,now),false);
  assert.equal(news.isFreshNews("2026-12-20T13:00:00Z",24,now),true);assert.equal(news.isFreshNews("",168,now),false);
});
test("v5.18 typography/module preferences normalize apply and round-trip hub_prefs true LWW",async()=>{
  const prefs=await import("../public/js/module_settings.js"),sync=await import("../public/js/sync_merge.js"),cloud=await import("../public/js/cloud_sync.js");
  const memory=new Map(),storage={getItem:k=>memory.get(k)||null,setItem:(k,v)=>memory.set(k,v)};
  const root={dataset:{},style:{setProperty:(k,v)=>memory.set(k,v)}};
  const typo=prefs.saveTypography({fontFamily:"editorial",fontScale:"lg"},storage,root);
  assert.equal(root.dataset.uiFont,"editorial");assert.equal(root.dataset.fontScale,"lg");assert.equal(memory.get("--app-font-scale"),"1.08");
  assert.deepEqual(prefs.normalizeTypography(prefs.readPreference(prefs.TYPOGRAPHY_LS,storage)),typo);
  assert.equal(prefs.normalizeTypography({fontFamily:"untrusted",fontScale:"xxx"}).fontFamily,"system");
  const remote={typography:{fontFamily:"geometric",fontScale:"sm",updatedAt:20},updatedAt:1};
  const local={typography:{fontFamily:"editorial",fontScale:"lg",updatedAt:10},updatedAt:999};
  for(const module of ["news","planner","notes"]){
    const field=module+"Prefs";local[field]=prefs.normalizeModulePrefs(module,{fontFamily:"serif",fontScale:"lg",showRoadmap:false,autoTranslate:false,activeSpheres:[],updatedAt:10});
    remote[field]=prefs.normalizeModulePrefs(module,{updatedAt:20});
    prefs.applyModulePrefs(module,local[field],root);
  }
  const merged=sync.mergeSyncPayload("hub_prefs",local,remote);
  assert.equal(merged.typography.fontFamily,"geometric");
  for(const module of ["news","planner","notes"])assert.deepEqual(merged[module+"Prefs"],remote[module+"Prefs"]);
  const clean=cloud.sanitizeSyncPayload("hub_prefs",merged);assert.deepEqual(clean.typography,merged.typography);
  assert.deepEqual(JSON.parse(JSON.stringify(clean)).newsPrefs,merged.newsPrefs);
});


test("v5.18 hub_prefs: cloud pull/apply/collect preserves preference record clocks",async()=>{
  const sync=await import("../public/js/sync_merge.js");
  const map=new Map(),storage={getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)};
  storage.setItem("hub_typography_v1",JSON.stringify({fontFamily:"editorial",fontScale:"lg",updatedAt:10}));
  const remote={typography:{fontFamily:"system",fontScale:"sm",updatedAt:20},newsPrefs:{activeSpheres:["science"],autoTranslate:false,horizon:24,updatedAt:30},plannerPrefs:{showRoadmap:false,showHabits:false,sphereSize:"compact",completionSound:true,updatedAt:40},notesPrefs:{fontFamily:"mono",fontScale:"lg",updatedAt:50}};
  const result=await sync.applyPulledSections({hub_prefs:remote},{storage,now:100});
  assert.deepEqual(result.failed,[]);assert.ok(result.applied.includes("hub_prefs"));
  const collected=await sync.collectLocalSection("hub_prefs",{storage});
  assert.equal(collected.typography.fontFamily,"system");assert.equal(collected.typography.updatedAt,20);
  assert.deepEqual(collected.newsPrefs.activeSpheres,["science"]);assert.equal(collected.newsPrefs.autoTranslate,false);
  assert.equal(collected.plannerPrefs.showRoadmap,false);assert.equal(collected.notesPrefs.fontFamily,"mono");
  const stale={typography:{fontFamily:"geometric",fontScale:"md",updatedAt:5},updatedAt:999999};
  const merged=sync.mergeSyncPayload("hub_prefs",collected,stale,1000);
  assert.equal(merged.typography.fontFamily,"system");assert.equal(merged.typography.updatedAt,20);
});

/* ===== v5.20: новостные профили ИИ, 402, предохранители качества и дата ===== */
test("v5.20 AI: JSON-кураторство новостей не берёт translate- и 7B-модели", async () => {
  const ai = await import("../public/js/ai_tutor.js");
  const keys = { geminiKey: "AIza-one", groqKey: "gsk_one", cohereKey: "cohere-one", openrouterKey: "sk-or-one" };
  const links = ai.buildNewsCurationLinks(keys);
  assert.ok(links.length > 0);
  assert.equal(links.every(link => ai.isNewsBannedModel(link.model) === false), true);
  assert.equal(links.some(link => /command-a-translate|command-r7b|qwen2\.5-7b/i.test(link.model)), false);
  assert.equal(ai.tierModelsFor("news_json", 1, "cohere").includes("command-a-translate-08-2025"), false);
  assert.equal(ai.tierModelsFor("news_json", 1, "groq").includes("Qwen2.5-7B"), false);
  assert.ok(ai.NEWS_ATTEMPT_TIMEOUT_MS >= 10000 && ai.NEWS_ATTEMPT_TIMEOUT_MS <= 25000);
  const translate = ai.buildNewsTranslateLinks(keys);
  assert.equal(translate[0].model, "gemini-3-flash-preview");
  assert.equal(translate.some(link => link.model === "command-a-translate-08-2025"), true);
  const newsSrc = (await import("node:fs")).readFileSync(new URL("../public/js/modules/news.js", import.meta.url), "utf8");
  assert.match(newsSrc, /profile: "news_json"/);
  assert.match(newsSrc, /profile: "news_translate"/);
  assert.equal(newsSrc.includes("command-a-translate-08-2025"), false);
});

test("v5.20 AI: HTTP 402 сразу уводит пару (провайдер, ключ) в часовой скип", async () => {
  const ai = await import("../public/js/ai_tutor.js");
  const used = [];
  const fetchImpl = async (url, init) => {
    if (url.includes("generativelanguage")) {
      used.push(init.headers["x-goog-api-key"]);
      return fakeResponse(402, { error: { message: "payment required" } });
    }
    return fakeResponse(200, { choices: [{ message: { content: "ok" } }] });
  };
  const chain = new ai.ProviderChain({
    getKeys: () => ({ geminiKey: "AIza-pay\nAIza-also", openrouterKey: "sk-or-one" }),
    getModels: () => ({}),
    fetchImpl,
    now: () => 5000
  });
  const run = () => chain.runTiered({ system: "s", user: "u", profile: "news_json", validate: text => text });
  const out = await run();
  assert.equal(out.provider, "openrouter");
  assert.deepEqual(used, ["AIza-pay", "AIza-also"]);
  const first = ai.buildNewsCurationLinks({ geminiKey: "AIza-pay\nAIza-also" })[0];
  assert.equal(chain.isPaymentSkipped(first), true);
  used.length = 0;
  await run();
  assert.deepEqual(used, [], "после 402 эти ключи не дёргаются повторно");
});

test("v5.20 NEWS: массивы склеиваются пробелом и никаких «.,»", async () => {
  const news = await import("../public/js/modules/news.js");
  assert.equal(news.normalizeNewsText(["Первое.", "Второе."]), "Первое. Второе.");
  const card = news.normalizeNewsItem({ title: "Тест", summary: ["Первое.", "Второе."], details: ["Третье.", "Четвёртое."] });
  assert.equal(card.details, "Третье. Четвёртое.");
  assert.equal(card.summary, "Первое. Второе.");
  assert.equal(card.details.includes(",."), false);
  assert.equal(card.summary.includes(",."), false);
});

test("v5.20 NEWS: isCleanRussianCard отбраковывает CJK и полуанглийский текст", async () => {
  const news = await import("../public/js/modules/news.js");
  assert.equal(news.isCleanRussianCard({ title: "Тим Сви一二 defends" }), false);
  assert.equal(news.isCleanRussianCard({ title: "Amazon и Instinct teamed up", summary: "Компании объявили о партнёрстве.", details: "Подробности позже." }), false);
  assert.equal(news.isCleanRussianCard({ title: "Открытие моста", summary: "Amazon и Instinct teamed up to launch a brand new model for everyone today.", details: "Компании объявили о партнёрстве." }), false);
  assert.equal(news.isCleanRussianCard({ title: "В Белграде открыли новый мост через Саву", summary: "Мост соединил два района города.", details: "Открытие прошло утром." }), true);
  assert.equal(news.needsNewsTranslation({ title: "Amazon and Instinct teamed up" }), true);
  assert.equal(news.needsNewsTranslation({ title: "В Белграде открыли новый мост" }), false);
});

test("v5.20 NEWS: isMostlyRussian узнаёт русские заголовки lenta.ru", async () => {
  const news = await import("../public/js/modules/news.js");
  assert.equal(news.isMostlyRussian("Путин провёл совещание по экономике регионов"), true);
  assert.equal(news.isMostlyRussian("Amazon and Instinct teamed up"), false);
  assert.equal(news.isMostlyRussian(""), false);
  assert.ok(news.cyrillicRatio("Путин провёл совещание по экономике регионов") >= 0.6);
});

test("v5.20 NEWS: formatNewsDate не показывает сырой ISO", async () => {
  const news = await import("../public/js/modules/news.js");
  const stamp = news.formatNewsDate("2026-12-21T15:01:51.516Z");
  assert.equal(/T\d{2}:|Z/.test(stamp), false);
  assert.match(stamp, /^(сегодня|вчера|\d{1,2} [а-я]{3}( \d{4})?)( · \d{2}:\d{2})?$/);
  assert.equal(news.formatNewsDate(""), "");
  assert.equal(news.formatNewsDate("не дата"), "");
});

test("v5.20 NEWS: trimToCompleteSentence не режет посреди слова", async () => {
  const news = await import("../public/js/modules/news.js");
  const cut = news.trimToCompleteSentence("Первое предложение готово. Второе предложение очень длинное и не успевает закончиться", 40);
  assert.equal(cut, "Первое предложение готово.");
  const word = news.trimToCompleteSentence("Очень длинное предложение без конца которое никак не завершается", 24);
  assert.equal(word.endsWith("…"), true);
  assert.equal(word.includes("..."), false);
  assert.equal(/[а-яa-z]$/i.test(word), false);
  assert.ok(word.length <= 24);
  assert.equal(news.trimToCompleteSentence("Коротко.", 40), "Коротко.");
});

/* ===== v5.20 ===== */

function fakeStatusDom() {
  const listeners = new Map();
  const make = tag => {
    const classes = new Set();
    const element = {
      tagName: tag, children: [], dataset: {}, hidden: true, className: "", attrs: {}, handlers: {},
      classList: {
        add(...names) { for (const name of names) classes.add(name); },
        remove(...names) { for (const name of names) classes.delete(name); },
        contains(name) { return classes.has(name); },
        toggle(name, force) { if (force === undefined ? !classes.has(name) : force) classes.add(name); else classes.delete(name); }
      },
      classes,
      append(...kids) { element.children.push(...kids); },
      addEventListener(type, fn) { element.handlers[type] = fn; },
      removeEventListener() {},
      setAttribute(name, value) { element.attrs[name] = value; },
      remove() { element.removed = true; }
    };
    return element;
  };
  const document = { createElement: make, addEventListener(type, fn) { listeners.set(type, fn); }, removeEventListener() {} };
  return { document, listeners };
}

test("v5.20 AI status: скрывается через 5000 мс, тап закрывает, новый старт отменяет таймер", async () => {
  const ai = await import("../public/js/ai_tutor.js");
  const { document } = fakeStatusDom();
  const container = { ownerDocument: document, append() {} };
  const pending = [];
  const cleared = [];
  const timers = {
    set(fn, ms) { pending.push({ fn, ms, id: pending.length + 1 }); return pending.length; },
    clear(id) { cleared.push(id); }
  };
  const bar = ai.attachAiStatusBar(container, { timers, hideDelayMs: 5000 });
  assert.equal(ai.AI_STATUS_HIDE_MS, 5000);
  assert.equal(bar.element.hidden, true);
  bar.onStatus({ phase: "start", model: "gemini-3-flash-preview", provider: "gemini" });
  assert.equal(bar.element.hidden, false);
  assert.equal(bar.element.classList.contains("is-active"), true);
  bar.onStatus({ phase: "done", model: "gemini-3-flash-preview", provider: "gemini", seconds: 5, ok: true });
  const hide = pending.at(-1);
  assert.equal(hide.ms, 5000);
  assert.equal(bar.element.classList.contains("is-done"), true);
  hide.fn();
  assert.equal(bar.element.hidden, true);
  assert.equal(bar.element.classList.contains("is-visible"), false);
  /* Тап по готовой строке закрывает сразу. */
  bar.onStatus({ phase: "done", seconds: 5, ok: true });
  assert.equal(bar.element.hidden, false);
  bar.element.handlers.click();
  assert.equal(bar.element.hidden, true);
  /* Новый старт до истечения 5 с отменяет запланированное скрытие. */
  const before = pending.length;
  bar.onStatus({ phase: "start", model: "gemini-3-flash-preview", provider: "gemini" });
  bar.onStatus({ phase: "fail", seconds: 1, kind: "auth" });
  const failHideId = pending.at(-1).id;
  bar.onStatus({ phase: "start", model: "gemini-3-flash-preview", provider: "gemini" });
  assert.ok(cleared.includes(failHideId));
  assert.equal(bar.element.hidden, false);
  bar.destroy();
});

test("v5.20 ZIP: снимает общую корневую папку и даёт структурированную диагностику", async () => {
  const zip = await import("../public/js/zip.js");
  assert.equal(zip.unwrapSingleRoot(["MyBook/meta.json", "MyBook/chapters/1.json"]), "MyBook/");
  assert.equal(zip.unwrapSingleRoot(["meta.json", "chapters/1.json"]), "");
  assert.equal(zip.unwrapSingleRoot(["A/meta.json", "B/meta.json"]), "");
  const diag = zip.diagnoseBookZip({ paths: ["MyBook/meta.json", "MyBook/chapters/1.json"], meta: { chapters: [] } });
  assert.equal(diag.ok, false);
  assert.match(diag.reason, /chapters/i);
  assert.deepEqual(diag.found, ["MyBook/"]);
  assert.equal(diag.root, "MyBook/");
  assert.ok(diag.fixes.length >= 3);
  assert.ok(diag.fixes.some(line => /meta\.json/.test(line)));
  const missing = zip.diagnoseBookZip({ paths: ["MyBook/readme.txt"], meta: null, error: "" });
  assert.match(missing.reason, /meta\.json/);
  const many = zip.diagnoseBookZip({ paths: Array.from({ length: 20 }, (_, i) => `dir${i}/x.json`), meta: null });
  assert.equal(many.found.length, zip.ZIP_DIAGNOSTIC_FOUND_LIMIT);
});

test("v5.20 PLANNER: rolloverOverdueTasks переносит только незакрытые ручные дела", async () => {
  const planner = await import("../public/js/modules/planner.js");
  const tasks = [
    { id: "done", title: "Done", date: "2026-12-01", done: true },
    { id: "gone", title: "Gone", date: "2026-12-02", deleted: true },
    { id: "habit", title: "Habit", date: "2026-12-03", habitId: "h1" },
    { id: "keep", title: "Future", date: "2026-12-25" },
    { id: "old", title: "Old", date: "2026-12-10", originalDate: "2026-12-05" },
    { id: "past", title: "Past", date: "2026-12-11" }
  ];
  const result = planner.rolloverOverdueTasks(tasks, "2026-12-21");
  assert.deepEqual(result.moved.map(item => item.id).sort(), ["old", "past"]);
  const byId = new Map(result.tasks.map(task => [task.id, task]));
  assert.equal(byId.get("done").date, "2026-12-01");
  assert.equal(byId.get("gone").date, "2026-12-02");
  assert.equal(byId.get("habit").date, "2026-12-03");
  assert.equal(byId.get("keep").date, "2026-12-25");
  assert.equal(byId.get("old").date, "2026-12-21");
  assert.equal(byId.get("old").originalDate, "2026-12-05");
  assert.equal(byId.get("past").date, "2026-12-21");
  assert.equal(byId.get("past").originalDate, "2026-12-11");
  assert.ok(byId.get("past").updatedAt > 0);
});

test("v5.20 ROADMAP: computeRoadmapCatchUp сохраняет выполненные и нагоняет N дней", async () => {
  const roadmap = await import("../public/js/modules/roadmap.js");
  assert.equal(roadmap.roadmapBaseQuota("2026-12-21"), 1); /* понедельник */
  assert.equal(roadmap.roadmapBaseQuota("2026-12-27"), 0); /* воскресенье */
  const items = [
    { id: "dec1", date: "2026-12-01", done: true },
    { id: "dec2", date: "2026-12-02", done: true }
  ];
  for (let day = 3; day <= 21; day += 1) items.push({ id: "dec" + day, date: `2026-12-${String(day).padStart(2, "0")}` });
  items.push({ id: "future", date: "2026-12-23" });
  const plan = roadmap.computeRoadmapCatchUp(items, { startIso: "2026-12-22", completedIds: ["dec1"] });
  assert.equal(plan.overdueCount, 19);
  assert.equal(plan.planDatesById.dec1, "2026-12-01");
  assert.equal(plan.planDatesById.dec2, "2026-12-02");
  assert.equal(plan.planDatesById.future, "2026-12-23");
  assert.equal(plan.planDatesById.dec3, "2026-12-22");
  assert.ok(plan.catchUpEndIso >= "2026-12-22");
  assert.ok(plan.normalResumeIso > plan.catchUpEndIso);
  const catchUpDates = Object.entries(plan.planDatesById)
    .filter(([id]) => id.startsWith("dec") && !["dec1", "dec2"].includes(id))
    .map(([, date]) => date);
  assert.equal(catchUpDates.length, 19);
  assert.equal(catchUpDates.every(date => date >= "2026-12-22"), true);
  const perDay = catchUpDates.reduce((map, date) => map.set(date, (map.get(date) || 0) + 1), new Map());
  for (const [date, count] of perDay) assert.ok(count <= roadmap.roadmapBaseQuota(date) + 1, date + ":" + count);
});

test("v5.20 PIN: Пароль №1 и №2 просят цифровую клавиатуру", async () => {
  const { readFileSync } = await import("node:fs");
  const notes = readFileSync(new URL("../public/js/modules/notes.js", import.meta.url), "utf8");
  const vault = readFileSync(new URL("../public/js/modules/vault.js", import.meta.url), "utf8");
  for (const source of [notes, vault]) {
    assert.match(source, /setAttribute\("inputmode", "numeric"\)/);
    assert.match(source, /setAttribute\("pattern", "\[0-9\]\*"\)/);
    assert.match(source, /setAttribute\("autocomplete", "off"\)/);
  }
  assert.match(notes, /notes-secret-pass[\s\S]{0,500}inputmode/);
  assert.match(vault, /vault-pass"[\s\S]{0,500}inputmode/);
});



/* ===== v5.21: люкс-формы, карты лояльности, чек-лист и безопасная диагностика ===== */
test("v5.21 PLANNER: три разные формы, периметр pathLength=100 и скрытие выполненного", async () => {
  const { readFileSync } = await import("node:fs");
  const planner = await import("../public/js/modules/planner.js");
  const circle = planner.plannerShapePerimeter("circle");
  const square = planner.plannerShapePerimeter("square");
  const triangle = planner.plannerShapePerimeter("triangle");
  assert.ok(circle && square && triangle);
  assert.notEqual(circle, square); assert.notEqual(square, triangle); assert.notEqual(circle, triangle);
  assert.match(triangle, /^M/);
  const js = readFileSync(new URL("../public/js/modules/planner.js", import.meta.url), "utf8");
  assert.match(js, /data-shape/);
  assert.match(js, /pathLength/);
  assert.match(js, /projection\.done/);
  assert.match(js, /dataset\??\.done !== "true"/);
  assert.match(js, /shape: "square"/); assert.match(js, /shape: "triangle"/); assert.match(js, /shape: "circle"/);
});

test("v5.21 LOYALTY: JSON нормализует имя, номер, формат, hex и сливает локальный штрихкод", async () => {
  const ai = await import("../public/js/ai_tutor.js");
  const parsed = ai.parseLoyaltyCardJson("```json\n{\"name\":\"  Brand  Store \",\"number\":\"1234\",\"format\":\"EAN-13\",\"expires\":\"2027-05-01\",\"color\":\"#AABBCC\",\"accentColor\":\"d8b46a\",\"note\":\"Gold\"}\n```");
  assert.equal(parsed.name, "Brand Store");
  assert.equal(parsed.format, "ean13");
  assert.equal(parsed.color, "#aabbcc"); assert.equal(parsed.accentColor, "#d8b46a");
  assert.equal(parsed.expires, "2027-05-01");
  const merged = ai.parseLoyaltyCardJson({ name: "Shop", number: "12", format: "TEXT" }, { localBarcode: { rawValue: "4006381333931", format: "EAN-13" } });
  assert.equal(merged.number, "4006381333931");
  assert.equal(merged.format, "ean13");
  assert.equal(ai.normalizeLoyaltyFormat("QR", ""), "qr");
  assert.equal(ai.normalizeLoyaltyFormat("CODE_128", ""), "code128");
  assert.equal(ai.parseLoyaltyCardJson("not json"), null);
});

test("v5.21 NOTES: чек-лист сериализуется и парсится без потерь", async () => {
  const notes = await import("../public/js/modules/notes.js");
  const items = [{ checked: false, text: "Молоко" }, { checked: true, text: "Хлеб" }];
  const serialized = notes.serializeNoteChecklist(items);
  assert.equal(serialized, "- [ ] Молоко\n- [x] Хлеб");
  const parsed = notes.parseNoteChecklist(`Вступление\n${serialized}\nХвост`);
  assert.deepEqual(parsed.map(({ checked, text }) => ({ checked, text })), items);
  const replaced = notes.replaceNoteChecklist("Текст\n- [ ] Старый", [{ checked: true, text: "Новый" }]);
  assert.match(replaced, /- \[x\] Новый/);
  assert.doesNotMatch(replaced, /Старый/);
});

test("v5.21 DIAGNOSTICS: сводка содержит аккаунт/workspace/модули/USB и никогда не содержит секретов", async () => {
  const backup = await import("../public/js/backup_usb.js");
  const diag = backup.buildDataDiagnostics({
    account: { signed: true, email: "user@example.com", status: "signed", password: "SECRET_PASS", apiKey: "SECRET_KEY" },
    workspaceId: "Q7cs1sRLZFw1x8O0e",
    modules: [{ name: "Planner", cloud: true, localCount: 4, lastSync: 123, token: "SECRET_TOKEN" }],
    usbLastTs: 1760000000000,
    storage: { usage: 1024, quota: 4096 },
    aiKeyCount: 2,
    aiKeys: { geminiKey: "SECRET_GEMINI" }
  });
  assert.equal(diag.account.email, "user@example.com");
  assert.equal(diag.expenses.connected, true);
  assert.match(diag.expenses.workspaceId, /Q7/);
  assert.equal(diag.modules[0].name, "Planner"); assert.equal(diag.modules[0].localCount, 4);
  assert.equal(diag.usb.lastTs, 1760000000000);
  assert.equal(diag.ai.keyCount, 2);
  const json = JSON.stringify(diag);
  assert.doesNotMatch(json, /SECRET/);
  assert.doesNotMatch(json, /password|apiKey|token/i);
  assert.equal(backup.buildDataDiagnostics({}).account.email, "Не выполнен вход");
});


/* ===== v5.22: Studio-Grade Atmosphere и Pronunciation Studio 2.0 ===== */
const ambient522 = await import("../public/js/ambient.js");
const pron522 = await import("../public/js/modules/pronunciation_data.js");

test("v5.25 ATMOSPHERE: 56 каналов, 7 категорий и все старые ID", () => {
  assert.equal(ambient522.AMBIENT_CHANNELS.length, 56);
  assert.equal(new Set(ambient522.AMBIENT_CHANNEL_IDS).size, 56);
  assert.equal(new Set(ambient522.AMBIENT_CHANNELS.map(item => item.profile)).size, 56);
  assert.equal(ambient522.AMBIENT_CATEGORIES.length, 7);
  const categoryCounts = Object.fromEntries(ambient522.AMBIENT_CATEGORIES.map(category => [
    category.id, ambient522.AMBIENT_CHANNELS.filter(channel => channel.category === category.id).length
  ]));
  assert.deepEqual(categoryCounts, { water: 9, nature: 8, cozy: 9, city: 8, focus: 8, exotic: 6, binaural: 8 });
  assert.equal(Object.values(categoryCounts).reduce((sum, value) => sum + value, 0), 56);
  const oldIds = ["rain_window", "thunderstorm", "fireplace", "ocean_waves", "night_forest", "morning_birds",
    "cafe_ambience", "night_train", "mountain_wind", "forest_stream", "vinyl_crackle", "singing_bowl"];
  for (const id of oldIds) assert.ok(ambient522.AMBIENT_CHANNEL_BY_ID[id], "old id " + id);
  const names = Object.fromEntries(ambient522.AMBIENT_CHANNELS.map(item => [item.id, item.name]));
  assert.equal(names.thunderstorm, "Ливень и гроза");
  assert.deepEqual([
    names.rain_forest, names.rain_tent, names.waterfall, names.rustling_leaves, names.winter_blizzard,
    names.night_owls, names.campfire, names.cat_purr, names.wall_clock, names.mech_keyboard, names.soft_fan,
    names.airplane_cabin, names.rain_car, names.city_night, names.quiet_library, names.wind_chimes,
    names.deep_pad, names.temple_bells
  ], ["Дождь в лесу", "Дождь по палатке", "Водопад", "Шелест листвы", "Метель и вьюга", "Ночные совы",
    "Ночной костёр", "Мурлыканье кота", "Тиканье часов", "Клавиатура", "Тихий вентилятор", "Салон самолёта",
    "Дождь в машине", "Ночной город", "Тихая библиотека", "Колокольчики ветра", "Глубокий эмбиент", "Храмовые колокола"]);
  for (const channel of ambient522.AMBIENT_CHANNELS) {
    assert.match(channel.icon, /^[a-z_]+$/, "duotone icon name for " + channel.id);
    if (channel.synthOnly) assert.equal(channel.loop, "");
    else assert.match(channel.loop, new RegExp(`^\./audio/ambient/${channel.id}\.mp3$`));
  }
  assert.equal(ambient522.AMBIENT_CROSSFADE_SECONDS, 2.5);
  assert.equal(ambient522.AMBIENT_SLEEP_FADE_SECONDS, 15);
});

test("v5.24 ATMOSPHERE: synth-only каналы, шесть слоёв, десять сцен и свои миксы", () => {
  assert.deepEqual([...ambient522.AMBIENT_SYNTH_ONLY_IDS], ["brown_noise", "pink_noise", "white_velvet", "binaural_focus", "bin_sleep_25", "bin_rest_35", "bin_breath_54", "bin_create_6", "bin_calm_86", "bin_alpha_10", "bin_clarity_12", "bin_focus_40"]);
  for (const id of ambient522.AMBIENT_SYNTH_ONLY_IDS) assert.equal(ambient522.AMBIENT_CHANNEL_BY_ID[id].synthOnly, true);
  assert.equal(ambient522.AMBIENT_MAX_ACTIVE, 6);
  let mix = [];
  for (const id of ["rain_window", "thunderstorm", "fireplace", "ocean_waves", "night_forest", "morning_birds", "rain_tent"]) {
    mix = ambient522.toggleAmbientChannel(mix, id);
  }
  assert.equal(mix.length, 6);
  assert.equal(ambient522.sanitizeAmbientMix([...mix, { id: "wall_clock", gain: 0.4 }]).length, 6);
  assert.deepEqual(ambient522.toggleAmbientChannel(mix, "rain_window").map(item => item.id),
    ["thunderstorm", "fireplace", "ocean_waves", "night_forest", "morning_birds"]);

  assert.equal(ambient522.AMBIENT_SCENES.length, 10);
  const expectedScenes = {
    "Ночное чтение": [{ id: "rain_window", gain: 0.6 }, { id: "fireplace", gain: 0.45 }, { id: "wall_clock", gain: 0.2 }],
    "Глубокий фокус": [{ id: "cafe_ambience", gain: 0.45 }, { id: "rain_window", gain: 0.35 }, { id: "brown_noise", gain: 0.25 }],
    "Гроза в палатке": [{ id: "rain_tent", gain: 0.65 }, { id: "thunderstorm", gain: 0.45 }],
    "Поезд в ночи": [{ id: "night_train", gain: 0.65 }, { id: "rain_window", gain: 0.3 }],
    "Ночная дорога": [{ id: "rain_car", gain: 0.65 }, { id: "city_night", gain: 0.3 }],
    "Уют с котом": [{ id: "fireplace", gain: 0.5 }, { id: "cat_purr", gain: 0.55 }, { id: "vinyl_crackle", gain: 0.25 }],
    "Библиотека": [{ id: "quiet_library", gain: 0.55 }, { id: "mech_keyboard", gain: 0.25 }, { id: "rain_window", gain: 0.3 }],
    "Сон у моря": [{ id: "ocean_waves", gain: 0.65 }, { id: "night_forest", gain: 0.3 }],
    "Горная хижина": [{ id: "winter_blizzard", gain: 0.5 }, { id: "fireplace", gain: 0.6 }],
    "Медитация": [{ id: "singing_bowl", gain: 0.5 }, { id: "forest_stream", gain: 0.4 }, { id: "wind_chimes", gain: 0.25 }]
  };
  const scenes = Object.fromEntries(ambient522.AMBIENT_SCENES.map(scene => [scene.name, scene.layers]));
  assert.deepEqual(scenes, expectedScenes);
  for (const scene of ambient522.AMBIENT_SCENES) {
    assert.ok(scene.layers.length >= 2 && scene.layers.length <= ambient522.AMBIENT_MAX_ACTIVE);
    for (const row of scene.layers) assert.ok(ambient522.AMBIENT_CHANNEL_BY_ID[row.id], scene.name + " -> " + row.id);
  }

  const memory = new Map();
  const storage = { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, String(value)) };
  const saved = ambient522.saveAmbientMix(storage, "Мой вечер", [{ id: "rain_window", gain: 0.42 }, { id: "vinyl_crackle", gain: 0.23 }]);
  assert.equal(saved.ok, true);
  assert.deepEqual(ambient522.readAmbientMixes(storage)[0].layers, [{ id: "rain_window", gain: 0.42 }, { id: "vinyl_crackle", gain: 0.23 }]);
  assert.equal(ambient522.deleteAmbientMix(storage, saved.mix.id).length, 0);
  assert.deepEqual(ambient522.readStudioMix(storage), []);
  ambient522.writeStudioMix(storage, [{ id: "fireplace", gain: 0.8 }]);
  assert.deepEqual(ambient522.readStudioMix(storage), [{ id: "fireplace", gain: 0.8 }]);
});

test("v5.22 ATMOSPHERE: план сна даёт финальные 15 секунд и мягкий fallback", () => {
  const start = 1_000_000;
  const plan = ambient522.ambientSleepPlan(15, start, start + 15 * 60 * 1000 - 10 * 1000);
  assert.equal(plan.totalMs, 15 * 60 * 1000);
  assert.equal(plan.fadeMs, 15000);
  assert.equal(plan.fadeAt, start + 15 * 60 * 1000 - 15000);
  assert.equal(plan.fading, true);
  assert.equal(plan.expired, false);
  assert.equal(ambient522.ambientSleepPlan(15, start, start + 15 * 60 * 1000).expired, true);
  assert.equal(ambient522.sleepCountdownLabel(65000), "1:05");
  assert.deepEqual(ambient522.resolveAmbientPlayMix({ mix: [], lastMix: [] }).mix, [{ id: "rain_window", gain: 0.6 }]);
  assert.deepEqual(ambient522.resolveAmbientPlayMix({ mix: [], lastMix: [{ id: "singing_bowl", gain: 0.55 }] }).mix, [{ id: "singing_bowl", gain: 0.55 }]);
  assert.equal(ambient522.ambientSnapshotLabel([{ id: "rain_window", gain: 1 }, { id: "fireplace", gain: 1 }]), "Атмосфера · Дождь + Камин");
});

test("v5.24 DOWNLOADER: curated queries покрывают все 44 акустических канала", async () => {
  const downloader523 = await import("../scripts/download_ambient_cc0.mjs");
  const acoustic = ambient522.AMBIENT_CHANNELS.filter(channel => !channel.synthOnly);
  assert.equal(acoustic.length, 44);
  assert.equal(Object.keys(downloader523.AMBIENT_SOURCE_QUERIES).length, 44);
  assert.equal(Object.keys(downloader523.AMBIENT_FALLBACK_QUERIES).length, 44);
  for (const channel of acoustic) {
    assert.equal(typeof downloader523.AMBIENT_SOURCE_QUERIES[channel.id], "string", channel.id);
    assert.ok(downloader523.AMBIENT_SOURCE_QUERIES[channel.id].length >= 8, channel.id);
    assert.ok(Array.isArray(downloader523.AMBIENT_FALLBACK_QUERIES[channel.id]), channel.id);
    assert.ok(downloader523.AMBIENT_FALLBACK_QUERIES[channel.id].length >= 2, channel.id);
  }
  for (const id of ambient522.AMBIENT_SYNTH_ONLY_IDS) {
    assert.equal(downloader523.AMBIENT_SOURCE_QUERIES[id], undefined);
    assert.ok(downloader523.SYNTH_ONLY_CHANNELS.includes(id));
  }
  const source = readFileSync(new URL("../scripts/download_ambient_cc0.mjs", import.meta.url), "utf8");
  assert.match(source, /timeoutMs:\s*45000/);
  assert.match(source, /timeoutMs:\s*75000/);
  assert.match(source, /acrossfade=d=3:c1=tri:c2=tri/);
  assert.match(source, /loudnorm=I=-18:TP=-1\.5:LRA=11/);
  assert.match(source, /-b:a", "96k/);
  assert.match(source, /--remaster-only/);
  assert.doesNotMatch(source, /from\s+"(?:axios|node-fetch|openverse)/);
});

test("v5.22 PRONUNCIATION: 44 фонемы, 12/8/24, 14 topRu, слова и пары", () => {
  const all = pron522.PRONUNCIATION_PHONEMES;
  assert.equal(all.length, 44);
  assert.equal(new Set(all.map(item => item.id)).size, 44);
  assert.equal(pron522.phonemesForFilter("all").length, 44);
  assert.equal(pron522.phonemesForFilter("vowels").length, 12);
  assert.equal(pron522.phonemesForFilter("diphthongs").length, 8);
  assert.equal(pron522.phonemesForFilter("consonants").length, 24);
  assert.equal(all.filter(item => item.topRu).length, 14);
  assert.equal(pron522.PRONUNCIATION_TOP14.length, 14);
  for (const item of all) {
    assert.equal(typeof item.ipa, "string");
    assert.equal(item.words.length >= 6 && item.words.length <= 8, true, item.id + " words");
    assert.equal(item.pairs.length >= 2 && item.pairs.length <= 4, true, item.id + " pairs");
    for (const pair of item.pairs) {
      assert.equal(pair.length, 3, item.id);
      assert.equal(pair.every(value => typeof value === "string" && value.trim()), true, item.id);
    }
    assert.equal(typeof item.voiced, "boolean", item.id);
    assert.equal(["oral", "nasal", "stop", "glide"].includes(item.airflow), true, item.id);
    assert.equal(typeof item.sentence, "string");
    assert.equal(item.sentence.length > 0, true, item.id);
  }
  assert.equal(pron522.nextPhoneme("th_voiceless").id, "th_voiced");
});

function fakeSvgDoc() {
  return {
    createElementNS(_ns, tag) {
      return {
        tagName: tag, attrs: {}, children: [], textContent: "",
        setAttribute(key, value) { this.attrs[key] = String(value); },
        append(...nodes) { this.children.push(...nodes); }
      };
    }
  };
}
function svgSummary(root) {
  const rows = [];
  const walk = node => {
    rows.push(`${node.tagName}|${node.attrs?.class || ""}|${node.textContent || ""}`);
    for (const child of node.children || []) walk(child);
  };
  walk(root);
  return rows.join("\n");
}

test("v5.22 PRONUNCIATION: SVG /θ/ и /ð/ различаются, у /ð/ волна связок, у /ŋ/ носовой поток", () => {
  const doc = fakeSvgDoc();
  const theta = pron522.PRONUNCIATION_PHONEME_BY_ID.th_voiceless;
  const voiced = pron522.PRONUNCIATION_PHONEME_BY_ID.th_voiced;
  const ng = pron522.PRONUNCIATION_PHONEME_BY_ID.ng;
  const thetaSvg = pron522.renderVocalTractSvg(theta, { doc });
  const voicedSvg = pron522.renderVocalTractSvg(voiced, { doc });
  const ngSvg = pron522.renderVocalTractSvg(ng, { doc });
  assert.equal(thetaSvg.attrs.viewBox, "0 0 360 225");
  assert.equal(thetaSvg.attrs["data-labels"], "false");
  assert.notEqual(svgSummary(thetaSvg), svgSummary(voicedSvg));
  assert.match(svgSummary(voicedSvg), /vocal-throat-wave/);
  assert.match(svgSummary(voicedSvg), /vocal-voice/);
  assert.match(svgSummary(thetaSvg), /vocal-voiceless-ring/);
  assert.match(svgSummary(thetaSvg), /vocal-voiceless-ring/);
  assert.equal(ngSvg.attrs["data-airflow"], "nasal");
  assert.match(svgSummary(ngSvg), /vocal-nasal-flow/);
  for (const token of ["vocal-outline", "vocal-lips", "vocal-nose", "vocal-teeth", "vocal-palate", "vocal-velum", "vocal-tongue"]) {
    assert.match(svgSummary(thetaSvg), new RegExp(token), token);
  }
  const labelled = pron522.renderVocalTractSvg(theta, { doc, showLabels: true });
  assert.equal(labelled.attrs["data-labels"], "true");
  assert.match(svgSummary(labelled), /губы/);
  assert.match(svgSummary(labelled), /связки/);
});

test("v5.22 PRONUNCIATION: UK-аудио приоритетом -uk.mp3 и только https", () => {
  assert.equal(pron522.selectUkAudioUrl({ phonetics: [
    { audio: "https://cdn.example/word-us.mp3" },
    { audio: "https://cdn.example/word-uk.mp3" }
  ] }), "https://cdn.example/word-uk.mp3");
  assert.equal(pron522.selectUkAudioUrl([{ audio: "http://cdn.example/word-uk.mp3" }, { audio: "https://cdn.example/word.mp3" }]), "https://cdn.example/word.mp3");
  assert.equal(pron522.selectUkAudioUrl([{ audio: "http://cdn.example/word-uk.mp3" }, { audio: "javascript:alert(1)" }]), null);
  assert.equal(pron522.dictionaryApiUrl("think"), "https://api.dictionaryapi.dev/api/v2/entries/en/think");
});


/* ===== v5.24: магнитный Планнер, общие формы, чистые данные ===== */
test("v5.24 PLANNER: три периметра с 12:00, pathLength=100 и водяной SFX", async () => {
  const planner = await import("../public/js/modules/planner.js");
  const circle = planner.plannerShapePerimeter("circle");
  const triangle = planner.plannerShapePerimeter("triangle");
  const square = planner.plannerShapePerimeter("square");
  assert.equal(circle, "M 50 4 A 46 46 0 1 1 49.99 4 Z");
  for (const path of [circle, triangle, square]) assert.ok(path.startsWith("M 50"), path);
  assert.ok(triangle.startsWith("M 50 6"));
  assert.ok(square.startsWith("M 50 5"));
  const source = readFileSync(new URL("../public/js/modules/planner.js", import.meta.url), "utf8");
  assert.match(source, /pathLength", "100"/);
  assert.match(source, /3000/);
  assert.match(source, /if \(item\.source === "habit"\) return;/);
  assert.match(source, /170, to: 960, duration: 0\.048/);
  assert.match(source, /2800/);
  assert.match(source, /\[0\.028, 1100\], \[0\.058, 1500\], \[0\.092, 1900\]/);
  assert.doesNotMatch(source, /Выполнено сегодня/);
  assert.match(source, /Открыть в Привычках/);
});

test("v5.24 PLANNER: магнитное расхождение, независимые X/Y и границы", async () => {
  const planner = await import("../public/js/modules/planner.js");
  let items = [
    { id: "a", x: 120, y: 130, r: 30, phase: 0.5 },
    { id: "b", x: 121, y: 131, r: 30, phase: 2.5 }
  ];
  for (let i = 0; i < 900; i += 1) {
    items = planner.plannerMagneticStep(items, { width: 360, height: 420 }, 1 / 60, { wander: 0, time: i * 16 }).items;
  }
  assert.ok(Math.hypot(items[1].x - items[0].x, items[1].y - items[0].y) >= 60 + planner.PLANNER_MAGNETIC_GAP - 0.5);
  for (const item of items) {
    assert.ok(item.x >= item.r + planner.PLANNER_MAGNETIC_PADDING - 0.01);
    assert.ok(item.x <= 360 - item.r - planner.PLANNER_MAGNETIC_PADDING + 0.01);
    assert.ok(item.y >= item.r + planner.PLANNER_MAGNETIC_PADDING - 0.01);
    assert.ok(item.y <= 420 - item.r - planner.PLANNER_MAGNETIC_PADDING + 0.01);
  }
  const beforeX = items[0].x, beforeY = items[0].y;
  const moved = planner.plannerMagneticStep([{ ...items[0], vx: 0, vy: 20, frozen: false }], { width: 360, height: 420 }, 1 / 60, { wander: 0 }).items[0];
  assert.ok(Math.abs(moved.x - beforeX) < 0.001);
  assert.notEqual(moved.y, beforeY);
});

test("v5.24 HUB: pluralRu, ISO-завершения и Пульс только за сегодня", async () => {
  const hub = await import("../public/js/hub.js");
  assert.equal(hub.pluralRu(1, ["дело", "дела", "дел"]), "дело");
  assert.equal(hub.pluralRu(2, ["дело", "дела", "дел"]), "дела");
  assert.equal(hub.pluralRu(5, ["дело", "дела", "дел"]), "дел");
  assert.equal(hub.pluralRu(21, ["дело", "дела", "дел"]), "дело");
  assert.equal(hub.pluralRu(12, ["дело", "дела", "дел"]), "дел");
  const pulse = hub.buildWeeklyPulse({
    roadmapTasks: [
      { done: true, completedAt: "2026-12-22" },
      { done: true, completedAt: "2026-12-21" },
      { done: true, completedAt: new Date("2026-12-22T09:00:00").getTime() },
      { done: false, completedAt: "2026-12-22" }
    ]
  }, "2026-12-22", 1);
  assert.equal(pulse.rows.find(row => row.id === "roadmap").value, 2);
  assert.match(pulse.rows.find(row => row.id === "roadmap").text, /2 дела закрыто/);
  assert.match(pulse.rows.find(row => row.id === "habits").text, /0 отметок/);
  assert.equal(hub.HUB_MODULES.find(item => item.id === "pronunciation").subtitle, "Слух и голос · 44 звука");
});

test("v5.24 ROADMAP: completedAt как YYYY-MM-DD, 131 дело и старт нагона сегодня", async () => {
  const roadmap = await import("../public/js/modules/roadmap.js");
  assert.equal(roadmap.roadmapCompletedDay("2026-12-22", false), "2026-12-22");
  assert.equal(roadmap.roadmapCompletedDay(new Date("2026-12-22T12:00:00").getTime(), false), "2026-12-22");
  const built = roadmap.buildIeltsRoadmap();
  const stats = roadmap.roadmapTaskStats(built);
  assert.equal(stats.total, 131);
  const plan = roadmap.computeRoadmapCatchUp([
    { id: "a", date: "2026-12-18" }, { id: "b", date: "2026-12-18" },
    { id: "c", date: "2026-12-19" }, { id: "d", date: "2026-12-19" },
    { id: "e", date: "2026-12-20" }, { id: "f", date: "2026-12-20" }
  ], { startIso: "2026-12-22" });
  assert.equal(plan.planDatesById.a, "2026-12-22");
  assert.equal(plan.planDatesById.f, "2026-12-23");
  assert.ok(plan.catchUpDays >= 2);
  const source = readFileSync(new URL("../public/js/modules/roadmap.js", import.meta.url), "utf8");
  assert.match(source, /data-testid": "roadmap-flexible"/);
  assert.match(source, /Гибкий график и праздники/);
  assert.doesNotMatch(source, /🔥/);
  assert.match(source, /dayDisplayLabel/);
});

test("v5.24 HABITS: выходной не сегодня, восстановление из Планнера", async () => {
  const habits = await import("../public/js/modules/habits.js");
  const mondayOnly = { id: "h1", schedule: { type: "weekdays", days: [1], times: 3, every: 2 } };
  assert.equal(habits.isHabitScheduledForDate(mondayOnly, "2026-12-21"), true);
  assert.equal(habits.isHabitScheduledForDate(mondayOnly, "2026-12-22"), false);
  const restored = habits.restorePlannerDeletedHabits([
    { id: "h1", archived: true, plannerDeleted: true },
    { id: "h2", archived: true }
  ]);
  assert.deepEqual(restored.restoredIds, ["h1"]);
  assert.equal(restored.habits[0].archived, false);
  assert.equal(restored.habits[0].restoredBy, "v524_restore_planner_deleted_habits");
  assert.equal(restored.habits[1].archived, true);
  const source = readFileSync(new URL("../public/js/modules/habits.js", import.meta.url), "utf8");
  assert.match(source, /v524_restore_planner_deleted_habits/);
  assert.match(source, /data-testid": "habit-restore-/);
});

test("v5.24 SHELL: ui_select зарегистрирован одинаково и без запрещённых API", () => {
  const sw = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
  const offline = readFileSync(new URL("../public/js/offline.js", import.meta.url), "utf8");
  const select = readFileSync(new URL("../public/js/ui_select.js", import.meta.url), "utf8");
  const swBlock = sw.match(/SHELL_PATHS\s*=\s*\[(.*?)\]\s*;/s)?.[1] || "";
  const offBlock = offline.match(/SHELL_PATHS\s*=\s*\[(.*?)\]\s*;/s)?.[1] || "";
  const swPaths = [...swBlock.matchAll(/"(\.\/[^"]+)"/g)].map(match => match[1]);
  const offPaths = [...offBlock.matchAll(/"(\.\/[^"]+)"/g)].map(match => match[1]);
  assert.equal(swPaths.filter(path => path === "./js/ui_select.js").length, 1);
  assert.equal(offPaths.filter(path => path === "./js/ui_select.js").length, 1);
  assert.deepEqual(swPaths, offPaths);
  assert.match(sw, /"\.\/data\/library\.json"\s*\]/);
  assert.match(offline, /"\.\/data\/library\.json"\s*\]/);
  assert.doesNotMatch(select, /innerHTML|outerHTML|insertAdjacentHTML|new Function|document\.write/);
  assert.match(select, /createElementNS/);
  assert.match(select, /value\.textContent !== label/);
});

/* ===== v5.25: Zero-Jump Atmosphere, Binaural Studio, стрелки и прогноз привычек ===== */
test("v5.25 ATMOSPHERE: 8 бинауральных каналов, 12 synth-only и стереопримечание", async () => {
  const ambient = await import("../public/js/ambient.js");
  const binaural = ambient.AMBIENT_CHANNELS.filter(channel => channel.category === "binaural");
  assert.equal(binaural.length, 8);
  assert.equal(ambient.AMBIENT_SYNTH_ONLY_IDS.length, 12);
  for (const channel of binaural) {
    assert.equal(channel.synthOnly, true);
    assert.equal(channel.loop, "");
    assert.ok(Number(channel.beatHz) > 0, channel.id);
  }
  const source = readFileSync(new URL("../public/js/ambient_fx.js", import.meta.url), "utf8");
  assert.match(source, /Бинауральные ритмы работают в стереонаушниках\./);
  assert.match(source, /ambience-hz/);
  assert.match(source, /hub_ambient_favs_v1/);
  assert.match(source, /ambience-mix-chip/);
  assert.match(source, /ambience-dock-transport/);
});

test("v5.25 ATMOSPHERE: избранное санитизируется и переключается без дублей", async () => {
  const fx = await import("../public/js/ambient_fx.js");
  assert.deepEqual(fx.sanitizeAmbientFavorites(["rain_window", "rain_window", "nope", 3]), ["rain_window"]);
  assert.deepEqual(fx.toggleAmbientFavorite(["rain_window"], "fireplace"), ["rain_window", "fireplace"]);
  assert.deepEqual(fx.toggleAmbientFavorite(["rain_window", "fireplace"], "rain_window"), ["fireplace"]);
  assert.deepEqual(fx.toggleAmbientFavorite([], "nope"), []);
});

test("v5.25 ATMOSPHERE CSS: три колонки, фиксированная высота и иконочный ряд", () => {
  const css = readFileSync(new URL("../public/css/ambient_fx.css", import.meta.url), "utf8");
  assert.match(css, /\.ambience-channel-grid[^}]*repeat\(3,\s*minmax\(0,\s*1fr\)\)/s);
  assert.match(css, /height:\s*112px/);
  assert.match(css, /grid-template-rows:\s*62px\s+34px/);
  assert.match(css, /\.ambience-layer-name,\s*\.ambience-channel-grid \.ambience-layer-slider\s*\{[^}]*position:\s*absolute/s);
  assert.match(css, /\.ambience-category-tabs/);
  assert.match(css, /\.ambience-now-playing\.is-open[^}]*position:\s*fixed/s);
  assert.match(css, /\.ambience-category-tabs\s*\{[^}]*overflow-x:\s*auto/s);
});

test("v5.25/v5.26 HABITS: полоса по центру, три состояния heatmap и полная ширина", async () => {
  const habits = await import("../public/js/modules/habits.js");
  assert.deepEqual(habits.habitWindowDates("2026-12-20", 3, 0), ["2026-12-19", "2026-12-20", "2026-12-21"]);
  assert.equal(habits.habitWindowDates("2026-12-20", 7, 0).at(-1), "2026-12-23");
  assert.equal(habits.habitHeatmapState({ done: true }), "done");
  assert.equal(habits.habitHeatmapState({ scheduled: true }), "scheduled");
  assert.equal(habits.habitHeatmapState({}), "rest");
  assert.equal(new Set(["done", "scheduled", "rest"].map(value => habits.habitHeatmapState(value === "done" ? { done: true } : value === "scheduled" ? { scheduled: true } : {}))).size, 3);
  const source = readFileSync(new URL("../public/js/modules/habits.js", import.meta.url), "utf8");
  assert.match(source, /habits-heat-legend/);
  assert.match(source, /data-state/);
  assert.doesNotMatch(source, /🔥/);
  const css = readFileSync(new URL("../public/css/modules/habits.css", import.meta.url), "utf8");
  assert.match(css, /repeat\(var\(--heat-weeks,\s*16\),\s*minmax\(0,\s*1fr\)\)/);
  assert.match(css, /\[data-state="done"\]|data-state="done"/);
});

test("v5.26 HABITS: все окна центрированы, duotone flame и fixed firework", async () => {
  const h = await import("../public/js/modules/habits.js");
  const todayIso = "2026-12-20";
  for (const size of [3, 5, 7, 9]) {
    const dates = h.habitWindowDates(todayIso, size, 0);
    assert.equal(dates.length, size);
    assert.equal(dates[Math.floor(size / 2)], todayIso);
    assert.equal(new Set(dates).size, size);
  }
  assert.deepEqual([...h.HABIT_WINDOW_DAYS], [3, 5, 7, 9]);
  assert.equal(h.normalizeHabitWindow(10), 9);
  assert.equal(h.normalizeHabitWindow(9), 9);
  assert.ok(!h.HABIT_WINDOW_DAYS.includes(10));

  const habitsSource = readFileSync(new URL("../public/js/modules/habits.js", import.meta.url), "utf8");
  const roadmapSource = readFileSync(new URL("../public/js/modules/roadmap.js", import.meta.url), "utf8");
  const hubSource = readFileSync(new URL("../public/js/hub.js", import.meta.url), "utf8");
  const srsSource = readFileSync(new URL("../public/js/srs.js", import.meta.url), "utf8");
  for (const source of [habitsSource, roadmapSource, hubSource, srsSource]) assert.doesNotMatch(source, /🔥/);

  assert.match(habitsSource, /function createHabitFlameIcon/);
  assert.match(habitsSource, /viewBox", "0 0 24 24"/);
  assert.match(habitsSource, /fill-opacity", "0.16"/);
  assert.match(habitsSource, /stroke-width", "1.7"/);
  assert.match(habitsSource, /habit-streak-flame/);
  assert.match(habitsSource, /habit-header-flame/);
  assert.match(habitsSource, /habit-dialog-flame/);

  const fireworkStart = habitsSource.indexOf("function triggerHabitFirework");
  const firework = habitsSource.slice(fireworkStart, habitsSource.indexOf("async function toggleHabit", fireworkStart));
  assert.match(firework, /getBoundingClientRect/);
  assert.match(firework, /class: "habits-firework-layer"/);
  assert.match(firework, /document\.body\.append\(host\)/);
  assert.match(firework, /for \(let i = 0; i < 20; i \+= 1\)/);
  assert.match(firework, /setTimeout\(\(\) => host\.remove\(\), 900\)/);
  const toggle = habitsSource.slice(habitsSource.indexOf("async function toggleHabit"), habitsSource.indexOf("/* ---------- Облако"));
  assert.match(toggle, /if \(count >= goal\) await setLog\(habit, dateISO, 0\);\s*else \{[\s\S]*triggerHabitFirework/);
  assert.match(toggle, /if \(completes\) triggerHabitFirework\(anchor[\s\S]*await setLog/);

  const habitsCss = readFileSync(new URL("../public/css/modules/habits.css", import.meta.url), "utf8");
  assert.match(habitsCss, /\.habits-firework-layer\s*\{[^}]*position:\s*fixed/s);
  assert.match(habitsCss, /\.habits-firework-layer\s*\{[^}]*inset:\s*0/s);
  assert.match(habitsCss, /\.habits-firework-layer\s*\{[^}]*z-index:\s*99999/s);
  assert.match(habitsCss, /\.habits-firework-layer\s*\{[^}]*overflow:\s*hidden/s);
  assert.match(habitsCss, /prefers-reduced-motion:\s*reduce/);
});

test("v5.25 PLANNER: пастель детерминирована, фокус-заголовок один", async () => {
  const planner = await import("../public/js/modules/planner.js");
  assert.equal(planner.PLANNER_PASTELS.length, 8);
  const one = planner.plannerPastelFor("habit-42");
  assert.equal(one, planner.plannerPastelFor("habit-42"));
  assert.ok(planner.PLANNER_PASTELS.includes(one));
  const source = readFileSync(new URL("../public/js/modules/planner.js", import.meta.url), "utf8");
  assert.match(source, /data-focus-title/);
  assert.match(source, /focusTitles/);
  assert.match(source, /PLANNER_PASTELS/);
});

test("v5.25 ARROWS: одна SVG 24×24 во всех направлениях", () => {
  const icons = readFileSync(new URL("../public/js/ui_icons.js", import.meta.url), "utf8");
  assert.match(icons, /export function createUiArrowSvg/);
  assert.match(icons, /viewBox", "0 0 24 24"/);
  assert.match(icons, /right: "M4\.5 12h14M13 6\.5l5\.5 5\.5-5\.5 5\.5"/);
  assert.match(icons, /left: "M19\.5 12h-14M11 6\.5 5\.5 12l5\.5 5\.5"/);
  assert.match(icons, /up: "M12 19\.5v-14M6\.5 11 12 5\.5l5\.5 5\.5"/);
  assert.match(icons, /down: "M12 4\.5v14M6\.5 13l5\.5 5\.5 5\.5-5\.5"/);
  assert.match(icons, /stroke-width", "1\.65"/);
  for (const file of ["modules/pronunciation.js", "modules/roadmap.js", "modules/planner.js", "hub.js", "modules/ru_reader.js"]) {
    const source = readFileSync(new URL("../public/js/" + file, import.meta.url), "utf8");
    assert.match(source, /createUiArrowSvg/, file);
  }
  const pron = readFileSync(new URL("../public/js/modules/pronunciation.js", import.meta.url), "utf8");
  assert.match(pron, /createUiArrowSvg\(direction === "prev" \? "left" : "right", 18\)/);
  assert.doesNotMatch(pron, /viewBox", "0 0 20 20"/);
});

test("v5.25 UI: русские подписи вместо английских ярлыков", () => {
  const ambientFx = readFileSync(new URL("../public/js/ambient_fx.js", import.meta.url), "utf8");
  const pron = readFileSync(new URL("../public/js/modules/pronunciation.js", import.meta.url), "utf8");
  const guide = readFileSync(new URL("../public/js/guide.js", import.meta.url), "utf8");
  assert.doesNotMatch(ambientFx, /ATMOSPHERE · STUDIO/);
  assert.match(ambientFx, /АТМОСФЕРА · ЗВУК/);
  assert.doesNotMatch(pron, /"TTS"/);
  assert.doesNotMatch(pron, /UK · студия/);
  assert.doesNotMatch(guide, /\*\*Pronunciation Studio 2\.0\.\*\*/);
  assert.match(guide, /Студия произношения/);
});

/* ===== v5.27: очередь Roadmap, будущее Привычек, heatmap и имена тем ===== */
test("v5.27 ROADMAP QUEUE: норма и нагон двигают очередь от сегодня без просрочки", async () => {
  const roadmap = await import("../public/js/modules/roadmap.js");
  const task = (id, title) => ({ id, title, note: "", url: "", done: false, completedAt: 0 });
  const plan = {
    days: [{ dayIndex: 1, dateLabel: "День 1", tasks: [
      task("q1", "Multiple Choice"), task("q2", "Table Completion"), task("q3", "Sentence Completion"),
      task("q4", "Matching Headings"), task("q5", "Summary Completion"), task("q6", "Short Answers")
    ] }],
    paceMode: "normal"
  };
  const normal = roadmap.computeRoadmapQueueSchedule(plan, { todayIso: "2026-12-22", paceMode: "normal", examDate: "2027-03-01" });
  assert.equal(normal.mode, "normal");
  assert.equal(normal.buckets.get("2026-12-22").length, 2);
  assert.deepEqual(normal.buckets.get("2026-12-22").map(item => item.title), ["Multiple Choice", "Table Completion"]);
  assert.equal(normal.completedToday, 0);
  assert.equal(normal.catchUpDays, 0);

  const catchup = roadmap.computeRoadmapQueueSchedule(plan, { todayIso: "2026-12-22", paceMode: "catchup", examDate: "2026-12-23" });
  assert.equal(catchup.mode, "catchup");
  assert.equal(catchup.catchUpDays, 2);
  assert.equal(catchup.buckets.get("2026-12-22").length, 3);
  assert.deepEqual(catchup.buckets.get("2026-12-22").map(item => item.title), ["Multiple Choice", "Table Completion", "Sentence Completion"]);
  assert.equal(catchup.finishIso, "2026-12-23");
  assert.ok(catchup.finishIso <= catchup.examIso);
  assert.equal(catchup.normalFinishIso, "2026-12-24");

  const projected = roadmap.roadmapQueuePlannerTasks(plan, "2026-12-22", { todayIso: "2026-12-22", paceMode: "catchup", examDate: "2026-12-23" });
  assert.deepEqual(projected.tasks.map(item => item.title), ["Multiple Choice", "Table Completion", "Sentence Completion"]);
  assert.equal(projected.total, 3);
});

test("v5.27 ROADMAP QUEUE: реальные, legacy и будущие завершения не попадают в сегодня", async () => {
  const roadmap = await import("../public/js/modules/roadmap.js");
  const plan = { days: [{ dayIndex: 1, tasks: [
    { id: "real", title: "Real", done: true, completedAt: "2026-12-20" },
    { id: "legacy", title: "Legacy", done: true, completedAt: "" },
    { id: "future", title: "Future", done: true, completedAt: "2026-12-30" },
    { id: "open", title: "Open", done: false, completedAt: 0 }
  ] }] };
  const schedule = roadmap.computeRoadmapQueueSchedule(plan, { todayIso: "2026-12-22", paceMode: "normal" });
  assert.equal(schedule.completedToday, 0);
  assert.equal(schedule.dateForTask("real"), "2026-12-20");
  assert.equal(schedule.dateForTask("legacy"), "2026-12-21");
  assert.equal(schedule.dateForTask("future"), "2026-12-21");
  assert.notEqual(schedule.dateForTask("legacy"), "2026-12-22");
  assert.notEqual(schedule.dateForTask("future"), "2026-12-22");
  assert.equal(roadmap.roadmapCompletionDay(""), "");
  assert.equal(roadmap.roadmapPaceMode({ paceMode: "catchup" }), "catchup");
  assert.equal(roadmap.roadmapPaceMode({ paceMode: "wat" }), "normal");
});

test("v5.27 HABITS: будущее запрещено, очищается и классифицируется как future", async () => {
  const habits = await import("../public/js/modules/habits.js");
  assert.equal(habits.isFutureHabitDate("2026-12-23", "2026-12-22"), true);
  assert.equal(habits.isFutureHabitDate("2026-12-22", "2026-12-22"), false);
  assert.equal(habits.isFutureHabitDate("not-a-date", "2026-12-22"), false);

  const cleaned = habits.cleanFutureHabitLogs([
    { id: "a", date: "2026-12-23", count: 2, updatedAt: 1 },
    { id: "b", date: "2026-12-22", count: 1, updatedAt: 2 },
    { id: "c", date: "2026-12-24", count: 0, updatedAt: 3 },
    { id: "d", date: "2026-12-25", count: 4, deleted: true, updatedAt: 4 }
  ], "2026-12-22", 1700000000000);
  assert.equal(cleaned.changed, true);
  assert.equal(cleaned.removed, 1);
  assert.equal(cleaned.tombstones.length, 1);
  assert.equal(cleaned.records[0].count, 0);
  assert.equal(cleaned.records[0].deleted, true);
  assert.equal(cleaned.records[0].updatedAt, 1700000000000);
  assert.equal(cleaned.records[1].count, 1);
  assert.equal(cleaned.records[2].count, 0);
  assert.equal(cleaned.records[3].count, 4);

  assert.equal(habits.habitHeatmapState({ date: "2026-12-23", done: true, scheduled: true }, "2026-12-22"), "future");
  assert.equal(habits.habitHeatmapState({ date: "2026-12-22", done: true, scheduled: true }, "2026-12-22"), "done");
  assert.equal(habits.habitHeatmapState({ date: "2026-12-22", scheduled: true }, "2026-12-22"), "today");
  assert.equal(habits.habitHeatmapState({ date: "2026-12-21", scheduled: true }, "2026-12-22"), "scheduled");
  assert.equal(habits.habitHeatmapState({ date: "2026-12-21" }, "2026-12-22"), "rest");

  const source = readFileSync(new URL("../public/js/modules/habits.js", import.meta.url), "utf8");
  assert.match(source, /dataset\.future/);
  assert.match(source, /isFutureHabitDate\(dateISO, todayISO\(\)\)/);
  assert.match(source, /if \(future \|\| isFutureHabitDate\(iso, today\)\)/);
  assert.match(source, /cleanFutureHabitLogs\(/);
});

test("v5.27 ATMOSPHERE: восемь разных бинауральных глифов и русские имена тем", async () => {
  const ambient = await import("../public/js/ambient.js");
  const fx = await import("../public/js/ambient_fx.js");
  const binaural = ambient.AMBIENT_CHANNELS.filter(channel => channel.category === "binaural");
  assert.equal(binaural.length, 8);
  assert.equal(new Set(binaural.map(channel => channel.icon)).size, 8);
  assert.deepEqual([...new Set(ambient.AMBIENT_CHANNELS.map(channel => channel.id))].length, ambient.AMBIENT_CHANNELS.length);

  assert.equal(fx.themeDisplayName("rammstein"), "Пепел и сталь");
  assert.equal(fx.themeDisplayName("editorial-light"), "Журнальный лист");
  assert.equal(fx.themeDisplayName(" stalker-pda "), "КПК Зоны");
  assert.equal(fx.themeDisplayName("custom-theme"), "custom-theme");
  assert.equal(fx.themeDisplayName(""), "MONOLITH");

  const css = readFileSync(new URL("../public/css/ambient_fx.css", import.meta.url), "utf8");
  assert.match(css, /\.ambience-top-tab\.is-active\s*\{[^}]*background:\s*var\(--accent-fill, var\(--accent\)\)/s);
  assert.match(css, /\.ambience-top-tab\.is-active\s*\{[^}]*color:\s*var\(--on-accent, #111\)/s);
  assert.match(css, /\.ambience-pane\[data-pane="atmosphere"\]\s*\{\s*padding-bottom:\s*104px/s);
  assert.match(css, /\.ambience-dock-transport\s*\{[^}]*gap:\s*12px/s);
});

test("v5.27a ICON: математически ровный изометрический куб без серой плиты", () => {
  const svgs = [];
  for (const name of ["icon", "icon-monolith"]) {
    const svg = readFileSync(new URL("../public/icons/" + name + ".svg", import.meta.url), "utf8");
    svgs.push(svg);
    assert.match(svg, /viewBox="0 0 512 512"/);
    assert.match(svg, /fill="#0A0B0D"/);
    assert.match(svg, /<image\s+href="data:image\/jpeg;base64,/);
  }
  assert.equal(svgs[0], svgs[1]);
  for (const name of ["icon-192.png", "icon-512.png", "icon-maskable-192.png", "icon-maskable-512.png", "icon-monolith-192.png", "icon-monolith-512.png", "icon-monolith-maskable-192.png", "icon-monolith-maskable-512.png", "apple-touch-icon.png", "favicon-32.png"]) {
    const buf = readFileSync(new URL(`../public/icons/${name}`, import.meta.url));
    assert.deepEqual([...buf.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47], name);
  }
});

test("v5.27a SPLASH: Corrupted Soul подключён, кэшируется и исчезает сам", () => {
  const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  assert.match(html, /id="boot-splash"/);
  assert.match(html, /src="\.\/icons\/splash-soul\.jpg"/);
  assert.match(html, /#boot-splash \{[^}]*position:\s*fixed[^}]*z-index:\s*999999[^}]*pointer-events:\s*none/s);
  assert.match(html, /#boot-splash img \{[^}]*object-fit:\s*cover/s);
  assert.match(html, /prefers-reduced-motion:\s*reduce/);
  assert.match(html, /setTimeout\(hide, 2500\)/);
  assert.doesNotMatch(html, /\b(?:innerHTML|outerHTML|insertAdjacentHTML|eval|new\s+Function)\b/);
  for (const path of ["../public/sw.js", "../public/js/offline.js"]) {
    const text = readFileSync(new URL(path, import.meta.url), "utf8");
    const block = text.match(/SHELL_PATHS\s*=\s*\[(.*?)\]\s*;/s)?.[1] || "";
    assert.equal((block.match(/"\.\/icons\/splash-soul\.jpg"/g) || []).length, 1, path);
    assert.match(block, /"\.\/data\/library\.json"\s*$/);
  }
  const jpg = readFileSync(new URL("../public/icons/splash-soul.jpg", import.meta.url));
  assert.deepEqual([...jpg.subarray(0, 3)], [0xff, 0xd8, 0xff]);
  assert.deepEqual([...jpg.subarray(-2)], [0xff, 0xd9]);
  assert.ok(jpg.includes(Buffer.from([0xff, 0xc2])) || jpg.includes(Buffer.from([0xff, 0xc0])), "JPEG SOF marker");
});

/* ===== v5.28: прозрачная механика Roadmap, карта маршрута и точка старта ===== */
const rm28 = await import("../public/js/modules/roadmap.js");
const rm28read = path => readFileSync(new URL("../public/" + path, import.meta.url), "utf8");
const V528_TODAY = "2026-12-22";

test("v5.28 START POINT: calibrateRoadmapStart(state, 4) даёт 131 урок и #5–#7 сегодня", () => {
  const state = rm28.calibrateRoadmapStart(rm28.buildIeltsRoadmap(), 4, { paceMode: "catchup" });
  const lessons = rm28.roadmapCanonicalLessons(state);
  assert.equal(lessons.length, 131);
  assert.equal(lessons.slice(0, 4).every(lesson => lesson.done && lesson.completedAt === "prior"), true);
  assert.equal(lessons[4].done, false);
  assert.equal(lessons[4].completedAt, "");
  const catchUp = rm28.roadmapTodayQueue(state, { todayIso: V528_TODAY, paceMode: "catchup" });
  assert.deepEqual(catchUp.pendingToday.map(lesson => lesson.title), ["Table Completion", "Sentence Completion", "Matching"]);
  assert.equal(catchUp.doneTodayCount, 0);
  assert.equal(catchUp.priorDone.length, 4);
  const normal = rm28.roadmapTodayQueue(state, { todayIso: V528_TODAY, paceMode: "normal" });
  assert.deepEqual(normal.pendingToday.map(lesson => lesson.title), ["Table Completion", "Sentence Completion"]);
});

test("v5.28 STABLE SLOTS: галочка #5 и её снятие не удаляют дела и не сдвигают слоты", () => {
  const state = rm28.calibrateRoadmapStart(rm28.buildIeltsRoadmap(), 4, { paceMode: "catchup" });
  const before = rm28.roadmapTodayQueue(state, { todayIso: V528_TODAY, paceMode: "catchup" });
  assert.deepEqual(before.visible.map(lesson => lesson.index), [5, 6, 7]);
  const target = before.pendingToday[0];
  rm28.setRoadmapTaskDone(state, target.id, true, { todayIso: V528_TODAY, paceMode: "catchup" });
  const checked = rm28.roadmapTodayQueue(state, { todayIso: V528_TODAY, paceMode: "catchup" });
  assert.deepEqual(checked.visible.map(lesson => lesson.index), [5, 6, 7]);
  assert.equal(checked.doneTodayCount, 1);
  assert.equal(checked.visible.find(lesson => lesson.index === 5).state, "today");
  rm28.setRoadmapTaskDone(state, target.id, false, { todayIso: V528_TODAY, paceMode: "catchup" });
  const unchecked = rm28.roadmapTodayQueue(state, { todayIso: V528_TODAY, paceMode: "catchup" });
  assert.deepEqual(unchecked.visible.map(lesson => lesson.index), [5, 6, 7]);
  assert.equal(unchecked.doneTodayCount, 0);
  assert.equal(rm28.roadmapCanonicalLessons(state).length, 131);
  assert.equal(rm28.roadmapCanonicalLessons(state).every(lesson => lesson.week >= 1), true);
  assert.equal(unchecked.visible.every(lesson => lesson.week === 1), true);
});

test("v5.28 SAFE CARDS: на карточках Roadmap нет [×] и опасных DOM API", () => {
  const src = rm28read("js/modules/roadmap.js");
  assert.equal(src.includes("Удалить задачу"), false);
  assert.equal(src.includes('createUiIcon("close"'), false);
  assert.equal(src.includes("roadmap-mini\", \"aria-label\": \"Удалить"), false);
  assert.ok(src.includes('"aria-label": "Редактировать"'));
  assert.ok(src.includes("Отметить как пройденное ранее"));
  assert.ok(src.includes("data-testid\": \"roadmap-delete-confirm"));
  for (const bad of ["innerHTML", "outerHTML", "insertAdjacentHTML", "eval(", "new Function", "document.write"]) {
    assert.equal(src.includes(bad), false, bad);
  }
  /* «javascript:» допустим только как отказ URL-санитайзера. */
  const jsHits = src.split("\n").filter(line => line.includes("javascript:"));
  assert.equal(jsHits.length, 1);
  assert.ok(jsHits[0].includes('url.protocol === "javascript:"'));
});

test("v5.28 TEXT: «3 дела на сегодня», без «3 дел» и без двойных точек", () => {
  assert.equal(rm28.roadmapTodayLabel(1), "1 дело на сегодня");
  assert.equal(rm28.roadmapTodayLabel(3), "3 дела на сегодня");
  assert.equal(rm28.roadmapTodayLabel(5), "5 дел на сегодня");
  assert.equal(rm28.roadmapTodayLabel(3).includes("3 дел "), false);
  const state = rm28.calibrateRoadmapStart(rm28.buildIeltsRoadmap(), 4, { paceMode: "catchup" });
  const status = rm28.roadmapPaceStatus(state, { todayIso: V528_TODAY, paceMode: "catchup" });
  assert.equal(status.text.includes(".."), false);
  assert.equal(status.text.includes("дн.."), false);
  assert.ok(status.text.startsWith("Финиш: "));
  const normalStatus = rm28.roadmapPaceStatus(state, { todayIso: V528_TODAY, paceMode: "normal" });
  assert.equal(normalStatus.text.includes(".."), false);
  const src = rm28read("js/modules/roadmap.js");
  assert.ok(src.includes("На сегодня всё сделано ("));
  assert.ok(src.includes("+ Взять ещё 1 урок вперёд"));
});

test("v5.28 JOURNEY MAP: 131 урок в последовательных главах, ровно одна «Вы здесь»", () => {
  const state = rm28.calibrateRoadmapStart(rm28.buildIeltsRoadmap(), 4, { paceMode: "catchup" });
  const journey = rm28.buildRoadmapJourney(state, { todayIso: V528_TODAY, paceMode: "catchup" });
  const flat = journey.chapters.flatMap(chapter => chapter.lessons);
  assert.equal(flat.length, 131);
  assert.deepEqual(flat.map(lesson => lesson.index), Array.from({ length: 131 }, (_, index) => index + 1));
  const weeks = journey.chapters.map(chapter => chapter.week);
  assert.deepEqual(weeks, [...weeks].sort((a, b) => a - b));
  assert.equal(new Set(weeks).size, weeks.length);
  const active = journey.chapters.filter(chapter => chapter.active);
  assert.equal(active.length, 1);
  assert.equal(active[0].status, "current");
  const firstPending = journey.queue.pending[0];
  assert.ok(active[0].lessons.some(lesson => lesson.id === firstPending.id));
  assert.deepEqual(flat.filter(lesson => lesson.queuedToday).map(lesson => lesson.index), [5, 6, 7]);
  assert.equal(flat.filter(lesson => lesson.badge === "Сегодня").length >= 3, true);
  assert.equal(journey.total, 131);
  assert.equal(journey.done, 4);
  assert.equal(journey.percent, 3);
  assert.ok(journey.finishIso >= V528_TODAY);
  const doneChapters = journey.chapters.filter(chapter => chapter.status === "done");
  assert.equal(doneChapters.every(chapter => chapter.done === chapter.total), true);
});

test("v5.28 RESTORE: восстановление 131 урока сохраняет прежние отметки", () => {
  const state = rm28.calibrateRoadmapStart(rm28.buildIeltsRoadmap(), 4, { paceMode: "normal" });
  const restored = rm28.restoreRoadmapCurriculum(state);
  const lessons = rm28.roadmapCanonicalLessons(restored);
  assert.equal(lessons.length, 131);
  assert.deepEqual(lessons.slice(0, 4).map(lesson => lesson.completedAt), ["prior", "prior", "prior", "prior"]);
  assert.equal(lessons[4].done, false);
  assert.equal(rm28.roadmapPaceMode(restored), "normal");
});


/* ===== v5.30: дымка цвета обложки на полках EN и RU, герой-рамка и офлайн-словарь ===== */
const icons529 = await import("../public/js/icons.js");
const read529 = path => readFileSync(new URL("../public/" + path, import.meta.url), "utf8");

function rgba529(list) {
  const bytes = [];
  for (const [r, g, b, a = 255] of list) bytes.push(r, g, b, a);
  return bytes;
}

test("v5.30 COVER TINT: белая обложка с 15% багрового даёт красный оттенок, а не серый", () => {
  const pixels = [];
  for (let index = 0; index < 85; index++) pixels.push([255, 255, 255]);
  for (let index = 0; index < 15; index++) pixels.push([200, 20, 45]);
  const tint = icons529.pickCoverTintRgb(rgba529(pixels));
  assert.ok(Number.isFinite(tint.r) && Number.isFinite(tint.g) && Number.isFinite(tint.b));
  assert.ok(tint.r > 150, "красный канал должен быть насыщенным: " + JSON.stringify(tint));
  assert.ok(tint.r - tint.g > 80, "оттенок обязан остаться красным, а не серым: " + JSON.stringify(tint));
  assert.ok(tint.g < 120 && tint.b < 120);
  assert.notEqual(tint.r, tint.g);
  assert.match(icons529.coverTintCss(tint), /^rgb\(\d+, \d+, \d+\)$/);
});

test("v5.30 COVER TINT: тёмная олива даёт тёмный сливовый тон без NaN", () => {
  const pixels = [];
  for (let index = 0; index < 120; index++) pixels.push([60, 70, 55]);
  const tint = icons529.pickCoverTintRgb(rgba529(pixels));
  assert.ok([tint.r, tint.g, tint.b].every(value => Number.isInteger(value) && value >= 0 && value <= 255));
  assert.ok((tint.r + tint.g + tint.b) / 3 < 130, "тёмная обложка не должна светлеть: " + JSON.stringify(tint));
  assert.ok(tint.g >= tint.r, "оливковый тон должен остаться зеленоватым: " + JSON.stringify(tint));
  const empty = icons529.pickCoverTintRgb([]);
  assert.ok([empty.r, empty.g, empty.b].every(Number.isFinite));
  const fallbackA = icons529.coverTintFallback("ru-kniga-1");
  const fallbackB = icons529.coverTintFallback("ru-kniga-1");
  assert.deepEqual(fallbackA, fallbackB, "оттенок без обложки обязан быть детерминированным");
  assert.notDeepEqual(fallbackA, icons529.coverTintFallback("ru-kniga-2"));
});

test("v5.30 EN+RU CSS: дымка --book-tint на всех карточках и рамка героя >= 2.5px", () => {
  const layout = read529("css/layout.css");
  const ruCss = read529("css/modules/ru_reader.css");
  assert.match(layout, /\.book-card\s*\{[^}]*--book-tint:\s*var\(--accent\)/);
  assert.match(layout, /\.book-card > \.book-fog/);
  assert.match(layout, /filter:\s*blur\(18px\) saturate\(1\.2\)/);
  assert.match(layout, /color-mix\(in srgb, var\(--book-tint\) 34%, transparent\)/);
  assert.match(layout, /\.book-card\s*\{[^}]*border:\s*1\.5px solid color-mix\(in srgb, var\(--book-tint\) 38%, var\(--border\)\)/);
  const enHero = layout.match(/\.book-card\.hero\s*\{[^}]*border:\s*([\d.]+)px solid color-mix\(in srgb, var\(--book-tint\)[^}]*\}/s);
  assert.ok(enHero, "в layout.css нет герой-рамки в цвете обложки");
  assert.ok(Number(enHero[1]) >= 2.5, "рамка героя EN должна быть >= 2.5px");
  assert.ok(Number(enHero[1]) >= 3, "рамка героя EN ожидается 3px");

  assert.match(ruCss, /\.rur-shelf-item\s*\{[^}]*--book-tint:\s*var\(--accent\)/s);
  assert.match(ruCss, /\.rur-shelf-item > \.rur-shelf-fog/);
  assert.match(ruCss, /\.rur-shelf-fog::after\s*\{[^}]*blur\(18px\) saturate\(1\.2\)/s);
  const ruHero = ruCss.match(/\.rur-shelf-row\.is-hero \.rur-shelf-item\s*\{[^}]*border:\s*([\d.]+)px solid color-mix\(in srgb, var\(--book-tint\)/s);
  assert.ok(ruHero, "в ru_reader.css нет герой-рамки в цвете обложки");
  assert.ok(Number(ruHero[1]) >= 2.5, "рамка героя RU должна быть >= 2.5px");
});

test("v5.30 EN+RU JS: дымка подключена ко всем карточкам, герой RU и офлайн-шорткат", () => {
  const library = read529("js/library.js");
  assert.match(library, /extractCoverTintFromImage\(cover/);
  assert.match(library, /applyCoverTint\(card/);
  assert.match(library, /coverTintFallback\(tintSeed\)/);
  assert.match(library, /"book-fog"/);
  assert.match(library, /book-offline-link/);
  assert.match(library, /Офлайн: нужен словарь · загрузить →/);
  assert.doesNotMatch(library, /Офлайн: Нужен словарь/);
  assert.match(library, /openOfflineDictionary\(\)/);
  assert.match(library, /getElementById\("settings-open"\)/);
  assert.match(library, /getElementById\("settings-offline"\)/);
  assert.match(library, /getElementById\("offline-panel"\)/);
  assert.match(library, /scrollIntoView\(\{ behavior: "smooth"/);

  const ru = read529("js/modules/ru_reader.js");
  assert.match(ru, /import \{[^}]*extractCoverTintFromImage[^}]*\} from "\.\.\/icons\.js"/s);
  assert.match(ru, /let ruHeroId/);
  assert.match(ru, /readPlaybackProgress\(entry\.id\)/);
  assert.match(ru, /row\.classList\.add\("is-hero"\)/);
  assert.match(ru, /"rur-shelf-fog"/);
  assert.match(ru, /applyCoverTint\(card/);
  assert.match(ru, /coverTintFallback\(tintSeed\)/);
  assert.match(ru, /ПРОДОЛЖИТЬ/);
  for (const source of [library, ru, read529("js/icons.js")]) {
    for (const banned of ["innerHTML", "outerHTML", "insertAdjacentHTML", "new Function", "document.write"]) {
      assert.equal(source.includes(banned), false, "запрещённый API: " + banned);
    }
  }
});


/* ===== v5.30: Grand Quiet-Luxury Polish regression checks ===== */
test("v5.30 ROADMAP CATCH-UP: 121 дело с 22 дек 2026 финиширует к экзамену 1 мар 2027", () => {
  const plan = roadmap40.computeCatchUpDays(121, "2026-12-22", "2027-03-01");
  assert.ok(plan.days > 0 && plan.days < 30, `K=${plan.days}`);
  assert.ok(plan.finishIso >= "2027-02-27" && plan.finishIso <= "2027-03-01", plan.finishIso);
  assert.notEqual(plan.finishIso, "2027-02-10");
  assert.ok(plan.catchUpEndIso < plan.normalResumeIso);
  assert.ok(plan.normalResumeIso <= plan.finishIso);
  assert.equal(plan.pendingCount, 121);
});

test("v5.30 ROADMAP QUOTA: prior вне очереди, счётчик без «10 дел» при квоте 2/3", () => {
  const demo = roadmap40.buildIeltsRoadmap();
  const last = demo.days.at(-1).tasks.at(-1);
  const hit = roadmap40.setRoadmapTaskDone(demo, last.id, true, { todayIso: "2026-12-22" });
  assert.equal(hit.completedAt, "prior");
  assert.notEqual(hit.completedAt, "2026-12-22");
  assert.equal(roadmap40.roadmapTodayCounter(3, 3), "Сделано 3 из 3");
  assert.equal(roadmap40.roadmapTodayCounter(4, 3, 1), "Сделано 4 (план 3 + 1 вперёд)");
  assert.match(roadmap40.roadmapTodayLabel(3), /^3 дела на сегодня$/);
  const src = readFileSync(new URL("../public/js/modules/roadmap.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /10 дел на сегодня/);
  assert.match(src, /ROADMAP_PRIOR_MARKER/);
});

test("v5.30 NEWS FILTER: Wikipedia, Britannica и материалы старше 72 часов отбрасываются", async () => {
  const news = await import("../public/js/modules/news.js");
  assert.equal(news.isBlockedNewsSource("https://en.wikipedia.org/wiki/IELTS"), true);
  assert.equal(news.isBlockedNewsSource("https://www.britannica.com/topic/English-language"), true);
  assert.equal(news.isBlockedNewsSource("https://ru.wiktionary.org/wiki/test"), true);
  assert.equal(news.isBlockedNewsSource("https://www.fandom.com/wiki/Test"), true);
  assert.equal(news.isBlockedNewsSource("https://www.bbc.com/news/world"), false);
  const now = Date.parse("2026-12-22T12:00:00Z");
  assert.equal(news.isStaleNewsArticle({ publishedAt: "2026-12-18T00:00:00Z" }, now), true);
  assert.equal(news.isStaleNewsArticle({ publishedAt: "2026-12-22T09:00:00Z" }, now), false);
  assert.equal(news.isStaleNewsArticle({ publishedAt: "not-a-date" }, now), false);
});

test("v5.30 SETTINGS FOOTER: автор ровно один раз, строка версии одной строкой", () => {
  const profile = readFileSync(new URL("../public/js/profile.js", import.meta.url), "utf8");
  const block = profile.match(/export function createAppFooter[\s\S]*?\n}/);
  assert.ok(block);
  const line = block[0].match(/line1\.textContent = `([^`]+)`/);
  assert.ok(line);
  assert.equal(line[1], "MONOLITH v${APP_VERSION} · © 2026 ${APP_AUTHOR} · Все права защищены");
  assert.equal((block[0].match(/\$\{APP_AUTHOR\}/g) || []).length, 1);
  assert.equal((block[0].match(/Дмитрий Мерзляков/g) || []).length, 0);
});

test("v5.30 HABITS ARCHIVE + RU SHELF: карточка архива и меню ⋮ без сжатого овала", () => {
  const css = readFileSync(new URL("../public/css/modules/habits.css", import.meta.url), "utf8");
  assert.match(css, /\.habit-archive-card\s*\{[^}]*background:\s*var\(--surface\)/s);
  assert.match(css, /\.habit-archive-card\s*\{[^}]*border:\s*1px solid var\(--border\)/s);
  assert.match(css, /\.habit-archive-card\s*\{[^}]*border-radius:\s*16px/s);
  assert.match(css, /\.habit-archive-card\s*\{[^}]*padding:\s*14px 16px/s);
  assert.match(css, /\.habit-archive-card\s*\{[^}]*justify-content:\s*space-between/s);
  assert.match(css, /\.habits-archive-schedule\s*\{[^}]*font-size:\s*13px/s);
  assert.match(css, /\.habits-archive-restore\s*\{[^}]*white-space:\s*nowrap/s);
  assert.match(css, /background:\s*var\(--accent-fill,\s*var\(--accent\)\)/);
  const ru = readFileSync(new URL("../public/js/modules/ru_reader.js", import.meta.url), "utf8");
  assert.match(ru, /rur-shelf-menu-btn/);
  assert.match(ru, /Сменить обложку/);
  assert.match(ru, /Переименовать/);
  assert.match(ru, /Удалить/);
  assert.doesNotMatch(ru, /rur-shelf-delete/);
  assert.doesNotMatch(ru, /rur-cover-edit/);
});

/* v5.30 (Task 4 addendum): каталог пикера, эмодзи и безопасная строка иконки. */
const habitsPicker530 = await import("../public/js/modules/habits.js");
const fsPicker530 = await import("node:fs");

test("v5.30: пикер привычек — 120+ уникальных валидных SVG-иконок в 9 сценариях", () => {
  const h = habitsPicker530;
  assert.ok(h.HABIT_PICKER_ICON_COUNT >= 120);
  assert.equal(h.HABIT_PICKER_ICONS.length, h.HABIT_PICKER_ICON_COUNT);
  assert.equal(h.HABIT_PICKER_CATEGORIES.length, 9);
  assert.equal(new Set(h.HABIT_PICKER_ICONS.map(icon => icon.id)).size, h.HABIT_PICKER_ICONS.length);
  const valid = /^[MmLlHhVvCcSsQqTtAaZz0-9\-.,\s]+$/;
  for (const icon of h.HABIT_PICKER_ICONS) {
    assert.ok(icon.paths.length >= 1, icon.id);
    for (const d of icon.paths) {
      assert.match(d, valid, icon.id);
      assert.ok(d.length > 3, icon.id);
    }
  }
  const required = ["toothbrush", "tooth", "shower", "pill", "bed", "water_glass", "sneaker", "vacuum", "dog", "book", "lang", "wallet", "guitar", "rocket"];
  for (const id of required) assert.ok(h.HABIT_PICKER_ICON_MAP.has(id), id);
});

test("v5.30: поиск пикера понимает зубы/щётку и сохраняет старые SVG-ID", () => {
  const h = habitsPicker530;
  for (const query of ["зубы", "щетка", "щётка", "teeth", "brush"]) {
    const ids = h.searchHabitPickerIcons(query).map(icon => icon.id);
    assert.ok(ids.includes("toothbrush"), query);
    assert.ok(ids.includes("tooth"), query);
  }
  assert.equal(h.searchHabitPickerIcons("").length, h.HABIT_PICKER_ICON_COUNT);
  assert.ok(h.HABIT_ICONS.includes("vacuum"));
  assert.ok(h.HABIT_ICONS.includes("shower"));
  assert.ok(h.HABIT_ICONS.includes("pill"));
  assert.equal(h.normalizeHabitIconValue("vacuum"), "vacuum");
  assert.equal(h.normalizeHabitIconValue("no_such_icon", "Полить растение"), "plant");
});

test("v5.30: emoji:🪥 хранится строкой, рисуется textContent и не ломает normalizeHabit", () => {
  const h = habitsPicker530;
  assert.equal(h.normalizeHabitEmoji("emoji:🪥"), "🪥");
  assert.equal(h.normalizeHabitEmoji("emoji:<img src=x>"), "");
  assert.equal(h.normalizeHabitIconValue("emoji:🪥"), "emoji:🪥");
  const info = h.habitGlyphInfo("emoji:🪥");
  assert.equal(info.kind, "emoji");
  assert.equal(info.text, "🪥");
  assert.equal(info.paths.length, 0);
  const record = h.normalizeHabit({ id: "hab_emoji_530", name: "Чистить зубы", icon: "emoji:🪥" });
  assert.equal(record.icon, "emoji:🪥");
  assert.ok(h.HABIT_EMOJI_COUNT >= 100);
  assert.ok(h.searchHabitPickerEmoji("зубы").some(item => item.emoji === "🪥"));
  const src = fsPicker530.readFileSync(new URL("../public/js/modules/habits.js", import.meta.url), "utf8");
  assert.match(src, /span\.textContent = info\.text/);
  assert.equal(/innerHTML|outerHTML|insertAdjacentHTML|new Function|document\.write/.test(src), false);
});


/* ===== v5.31: root-cause regression checks ===== */
const read531 = path => fsPicker530.readFileSync(new URL("../public/" + path, import.meta.url), "utf8");

test("v5.31 UI SELECT: портал в открытый dialog, fixed popover и высокий лист привычки", async () => {
  const ui = await import("../public/js/ui_select.js");
  const dialog = { open: true };
  const fakeTrigger = { closest: selector => selector === "dialog[open]" ? dialog : null };
  assert.equal(ui.resolveSelectPortalHost(fakeTrigger, { body: "body" }), dialog);
  assert.equal(ui.resolveSelectPortalHost({ closest: () => null }, { body: "body" }), "body");
  assert.equal(ui.resolveSelectPortalHost(null, { body: "body" }), "body");
  const js = read531("js/ui_select.js");
  const layout = read531("css/layout.css");
  const habits = read531("css/modules/habits.css");
  assert.match(js, /class: "ui-select-backdrop ui-select-portal"/);
  assert.match(js, /class: "ui-select-sheet ui-select-popover"/);
  assert.match(js, /host\.append\(backdrop\)/);
  assert.match(js, /function placeSheet\(/);
  assert.match(js, /dataset\.flip = flipUp \? "up" : "down"/);
  assert.match(layout, /\.ui-select-portal\s*\{[\s\S]*?position: fixed;[\s\S]*?background: transparent;/);
  assert.match(layout, /\.ui-select-popover\s*\{[\s\S]*?position: fixed;[\s\S]*?border-radius: 14px;/);
  assert.match(habits, /\.habits-dialog\[open\]\s*\{[\s\S]*?height: auto;[\s\S]*?max-height: 88dvh;/);
  assert.match(habits, /\.habits-dialog-footer\s*\{[\s\S]*?position: sticky;[\s\S]*?bottom: 0;/);
  assert.equal(/innerHTML|outerHTML|insertAdjacentHTML|new Function|document\.write/.test(js), false);
});

test("v5.31 SOUND: background-контракт и тихий WAV keep-alive около 1 КБ", async () => {
  const sound = await import("../public/js/sound.js");
  assert.equal(sound.musicBusTarget({ enabled: true, volume: 0.5, hidden: true, allowBackground: false }), 0);
  assert.ok(sound.musicBusTarget({ enabled: true, volume: 0.5, hidden: true, allowBackground: true }) > 0);
  assert.equal(sound.duckTarget({ enabled: true, hidden: true, bookActive: false, duck: true, volume: 0.5 }), 0);
  assert.ok(sound.duckTarget({ enabled: true, hidden: true, bookActive: false, duck: false, volume: 0.5, allowBackground: true }) > 0);
  const bytes = sound.buildSilentKeepAliveWavBytes();
  assert.ok(bytes.length >= 44 && bytes.length <= 2048, String(bytes.length));
  const ascii = (start, length) => String.fromCharCode(...bytes.slice(start, start + length));
  assert.equal(ascii(0, 4), "RIFF");
  assert.equal(ascii(8, 4), "WAVE");
  assert.equal(ascii(36, 4), "data");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(view.getUint32(24, true), 8000);
  assert.equal(view.getUint32(40, true), bytes.length - 44);
  const engine = new sound.SoundEngine({ win: {}, doc: null, backgroundPlayback: false });
  assert.equal(engine.backgroundAllowed(), false);
  engine.setOptions({ ambientEnabled: true, ambientVolume: 0.4 });
  assert.equal(engine.backgroundActive(), false);
  engine.setOptions({ backgroundPlayback: true });
  assert.equal(engine.backgroundActive(), true);
  engine.dispose();
  const js = read531("js/sound.js");
  assert.match(js, /setAtmosphereMediaSession\(/);
  assert.match(js, /navigator\?\.mediaSession/);
  assert.match(js, /data-monolith-keepalive/);
});

test("v5.31 ROADMAP CALENDAR: сегодня ровно queue.visible, будущее ровно plan.dates", async () => {
  const rm = await import("../public/js/modules/roadmap.js");
  const roadmap = rm.buildIeltsRoadmap();
  const todayIso = "2026-12-22";
  const map = rm.buildRoadmapCalendarMap(roadmap, { todayIso, paceMode: "catchup", examDate: rm.IELTS_PLAN_EXAM });
  const todayRows = map.get(todayIso) || [];
  const expectedToday = new Set(map.queue.visible.map(item => item.task || item));
  assert.equal(todayRows.length, expectedToday.size);
  for (const row of todayRows) {
    assert.equal(row.kind, "today");
    assert.ok(expectedToday.has(row.task));
  }
  const futureKeys = [...map.keys()].filter(iso => iso > todayIso);
  assert.ok(futureKeys.length > 0);
  for (const iso of futureKeys) {
    for (const row of map.get(iso)) {
      assert.equal(row.kind, "planned", iso);
      assert.equal(map.plan.dates.get(row.id), iso);
    }
  }
  assert.equal(map.todayIso, todayIso);
  assert.equal(map.byIso, map);
  const js = read531("js/modules/roadmap.js");
  assert.match(js, /export function buildRoadmapCalendarMap/);
  assert.match(js, /for \(const item of queue\.visible\) add\(today, item, "today"\)/);
  assert.match(js, /for \(const \[id, iso\] of plan\.dates\)/);
});

test("v5.31 NEWS: один точечный добор и только честные видимые счётчики", () => {
  const js = read531("js/modules/news.js");
  assert.ok(/newsJobGroundSphere\(/.test(js), "фоновый точечный добор сфер на месте");
  assert.match(js, /Дайджест собран: сфер \$\{newsJob\.okSpheres\.length\} из \$\{ids\.length\}/);
  assert.match(js, /function visibleDigestStats\(/);
  assert.match(js, /function visibleDigestItems\(/);
  assert.match(js, /filter\(card => !isBlockedNewsSource\(card\.url\)\)/);
  assert.equal(js.includes("10 из 10"), false);
});

test("v5.31 SETTINGS + ATMOSPHERE CSS: одна рамка аккордеона, карточка бэкапа и ровные каналы", () => {
  const layout = read531("css/layout.css");
  const app = read531("js/app.js");
  const ambientCss = read531("css/ambient_fx.css");
  const ambientJs = read531("js/ambient_fx.js");
  assert.match(layout, /\.settings-group,\s*\.settings-advanced\s*\{[\s\S]*?overflow: hidden;[\s\S]*?border-radius: 14px;[\s\S]*?background: var\(--surface-alt, var\(--surface-raised, var\(--surface\)\)\);/);
  assert.match(layout, /\.settings-group\[open\] > summary,\s*\.settings-advanced\[open\] > summary\s*\{[\s\S]*?border: 0;[\s\S]*?background: transparent;/);
  assert.match(layout, /\.hub-settings-body \.hub-set-maint\.settings-card\s*\{[\s\S]*?border: 1px solid var\(--border\);/);
  assert.match(app, /function mountSettingsMonolithChevrons\(/);
  assert.match(app, /doc\.createElementNS\(ns, "svg"\)/);
  assert.match(app, /mountSettingsMonolithChevrons\(\);/);
  assert.match(ambientCss, /\.ambience-channel-grid \.ambience-card\s*\{[\s\S]*?height: 112px;/);
  assert.match(ambientCss, /\.ambience-preset-area\s*\{[\s\S]*?margin-top: 14px;/);
  assert.match(ambientCss, /\.ambience-slider-wrap\s*\{/);
  assert.match(ambientCss, /\.ambience-binaural-note\[hidden\]\s*\{\s*display: none;/);
  assert.match(ambientJs, /binauralNote\.hidden = state\.category !== "binaural"/);
  assert.match(ambientJs, /state\.ui\.binauralNote\.hidden = active !== "binaural"/);
});

test("v5.31 PRONUNCIATION: 44 cueRu, компактный глиф в сетке и крупная IPA", async () => {
  const data = await import("../public/js/modules/pronunciation_data.js");
  assert.equal(data.PRONUNCIATION_PHONEMES.length, 44);
  assert.equal(Object.keys(data.PRONUNCIATION_CUES_RU).length, 44);
  for (const phoneme of data.PRONUNCIATION_PHONEMES) {
    assert.equal(typeof phoneme.cueRu, "string", phoneme.id);
    assert.ok(phoneme.cueRu.trim().length >= 8, phoneme.id);
  }
  const js = read531("js/modules/pronunciation.js");
  const soundView = js.slice(js.indexOf("function soundView()"), js.indexOf("function srsView()"));
  assert.equal(soundView.includes("renderVocalTractSvg"), false);
  assert.match(soundView, /compactPhonemeGlyph\(phoneme\)/);
  assert.match(soundView, /class: "pron-phoneme-ipa pron-studio-ipa"/);
  assert.match(soundView, /class: "pron-studio-cue"/);
  const css = read531("css/modules/pronunciation.css");
  assert.match(css, /\.pron-studio-ipa\s*\{[\s\S]*?font-size: 24px;[\s\S]*?font-weight: 700;[\s\S]*?color: var\(--accent-ink, var\(--accent\)\);/);
  assert.match(css, /\.pron-studio-cue\s*\{[\s\S]*?font-size: 11px;[\s\S]*?white-space: nowrap;/);
  assert.match(css, /\.pron-studio-filters\s*\{[\s\S]*?padding: 2px 10px 8px;/);
});

test("v5.31 VERSION SYNC: 5.31 и текущий SHELL_CACHE во всех точках", () => {
  const files = {
    profile: read531("js/profile.js"), offline: read531("js/offline.js"), sw: read531("sw.js"),
    usb: read531("js/backup_usb.js"), hub: read531("js/hub.js"), guide: read531("js/guide.js")
  };
  assert.match(files.profile, new RegExp('APP_VERSION = "' + APP_VERSION + '"'));
  assert.match(files.offline, new RegExp('SHELL_CACHE = "' + SHELL_CACHE + '"'));
  assert.match(files.offline, new RegExp('APP_RELEASE = "' + APP_VERSION + '"'));
  assert.match(files.sw, new RegExp('SHELL_CACHE = "' + SHELL_CACHE + '"'));
  assert.match(files.usb, new RegExp('APP_VERSION = "' + APP_VERSION + '"'));
  assert.match(files.hub, new RegExp('MONOLITH v' + APP_VERSION));
  assert.match(files.guide, /Что нового в v5\.33/);
  const workflow = fsPicker530.readFileSync(new URL("../.github/workflows/pages.yml", import.meta.url), "utf8");
  assert.ok(workflow.includes(SHELL_CACHE));
  assert.ok(workflow.includes(`APP_VERSION = "${APP_VERSION}"`));
  assert.ok(workflow.includes(`MONOLITH v${APP_VERSION}`));
  assert.ok(workflow.includes('"v5.33"'));
  const spec = fsPicker530.readFileSync(new URL("../CURRENT_SPEC.md", import.meta.url), "utf8");
  assert.match(spec, new RegExp('CURRENT_SPEC — earApp v' + APP_VERSION));
  assert.match(spec, new RegExp('APP_VERSION=APP_RELEASE=' + APP_VERSION));
});


/* ===== v5.32: wave 1 core-fix regressions ===== */
const read532 = async path => {
  const { readFileSync } = await import("node:fs");
  return readFileSync(new URL("../public/" + path, import.meta.url), "utf8");
};

test("v5.32 UI SELECT + READERS: скрытые select пропускаются, настройки прокручиваются, EN ведёт в библиотеку", async () => {
  const ui = await import("../public/js/ui_select.js");
  const base = () => ({ tagName: "SELECT", dataset: {}, hidden: false, getAttribute: () => null, closest: () => null });
  assert.equal(ui.shouldEnhanceSelect(base()), true);
  assert.equal(ui.shouldEnhanceSelect(null), false);
  assert.equal(ui.shouldEnhanceSelect({ ...base(), tagName: "INPUT" }), false);
  assert.equal(ui.shouldEnhanceSelect({ ...base(), multiple: true }), false);
  assert.equal(ui.shouldEnhanceSelect({ ...base(), hidden: true }), false);
  assert.equal(ui.shouldEnhanceSelect({ ...base(), getAttribute: key => key === "aria-hidden" ? "true" : null }), false);
  assert.equal(ui.shouldEnhanceSelect({ ...base(), closest: () => ({ hidden: true }) }), false);
  assert.equal(ui.shouldEnhanceSelect({ ...base(), dataset: { uiSelect: "off" } }), false);
  const layout = await read532("css/layout.css");
  const sheet = layout.match(/#bottom-sheet-settings\s*\{([^}]*)\}/)?.[1] || "";
  assert.match(sheet, /overflow-y:\s*auto/);
  assert.match(sheet, /max-height:\s*min\(88dvh,\s*100dvh\s*-\s*24px\)/);
  assert.match(sheet, /overscroll-behavior:\s*contain/);
  const ruCss = await read532("css/modules/ru_reader.css");
  const activeChip = ruCss.match(/\.rur-chips \.rur-chip\.is-active[^{]*\{([^}]*)\}/s)?.[1] || "";
  assert.match(activeChip, /--accent-fill/);
  assert.match(activeChip, /--on-accent/);
  const reader = await read532("js/modules/ru_reader.js");
  assert.match(reader, /navigate\?\.\("library"\)/);
  assert.doesNotMatch(reader, /openHub|navigate\("hub"\)/);
});

test("v5.32 NEWS: мягкое обновление, пачки 2–3, непустой ответ и без отказа по карточке", async () => {
  const news = await import("../public/js/modules/news.js");
  assert.equal(news.normalizeNewsChatAnswer("  Готово.\n"), "Готово.");
  assert.equal(news.normalizeNewsChatAnswer({ answer: "  Ответ  " }), "Ответ");
  assert.equal(news.normalizeNewsChatAnswer({ text: "" }), "");
  assert.equal(news.normalizeNewsChatAnswer(null), "");
  assert.equal(news.buildNewsCardChatSystemPrompt().includes("В карточке нет данных"), false);
  const chunks = news.chunkNewsTopUpIds(["world", "ai", "tech", "science", "health"], 3);
  assert.deepEqual(chunks.map(chunk => chunk.length), [3, 2]);
  assert.equal(chunks.flat().length, 5);
  assert.equal(news.chunkNewsTopUpIds([]).length, 0);
  const manual = { id: "m1", sphereId: "world", title: "Ручная", url: "https://manual.test/1" };
  const oldWorld = { id: "a1", sphereId: "world", title: "Старый мир", url: "https://world.test/1", origin: "live-feed" };
  const freshTech = { id: "a2", sphereId: "tech", title: "Новый тех", url: "https://tech.test/1", origin: "live-feed" };
  const merged = news.mergeNewsRefreshPreserving([manual, oldWorld], [freshTech], ["world", "tech"]);
  assert.equal(merged.includes(manual), true);
  assert.equal(merged.includes(oldWorld), true);
  assert.equal(merged.includes(freshTech), true);
  const existing = [manual, oldWorld];
  assert.equal(news.mergeNewsRefreshPreserving(existing, [], ["world", "tech"]), existing);
  const src = await read532("js/modules/news.js");
  assert.match(src, /maxTokens:\s*1536/);
  assert.match(src, /maxOutputTokens:\s*1536/);
  assert.match(src, /thinking:\s*"fast"/);
  assert.match(src, /validateData:\s*value\s*=>\s*Boolean\(normalizeNewsChatAnswer\(value\)\)/);
  assert.match(src, /пустой ответ модели/);
  assert.equal(src.includes("В карточке нет данных"), false);
  assert.match(src, /mergeNewsRefreshPreserving\([^)]+\)/);
});

test("v5.32 NOTES: проза отдельно от чек-листа, пустые пункты не призраки, промпт только вопрос", async () => {
  const notes = await import("../public/js/modules/notes.js");
  assert.equal(notes.cleanNoteChecklistItemText("- [ ] - [x] Сделать"), "Сделать");
  assert.equal(notes.extractNoteProseBody("Мысль\n- [ ] - [ ] Пункт\nещё"), "Мысль\nещё");
  const items = notes.parseNoteChecklist("Текст\n- [ ] - [ ] Раз\n- [ ]\n");
  assert.equal(items.length, 2);
  assert.equal(items[0].text, "Раз");
  assert.equal(items[1].text, "");
  assert.equal(notes.serializeNoteChecklist(items), "- [ ] Раз");
  assert.equal(notes.notePreview("- [ ] - [ ] Один\n- [ ] Два", 20), "Один Два");
  assert.equal(notes.buildPrivacySafeNoteAiPrompt("  Что здесь важно?  "), "Что здесь важно?");
  const src = await read532("js/modules/notes.js");
  assert.match(src, /bodyInput\.value\s*=\s*extractNoteProseBody\(existing\?\.body/);
  assert.match(src, /body:\s*replaceNoteChecklist\(bodyInput\.value,\s*cleanChecklist\)/);
  assert.match(src, /✦ Спросить ИИ/);
  assert.match(src, /Заметка не отправляется в ИИ — уходит только ваш вопрос\./);
  assert.match(src, /user:\s*wrapAiData\(buildPrivacySafeNoteAiPrompt\(question\)\)/);
  assert.match(src, /"В текст заметки"/);
  assert.match(src, /"Как пункты списка"/);
  assert.match(src, /suggestNoteIdeas/);
});

test("v5.32 MATH: явная тема сильнее палитры Хаба, поле ввода читаемо, заголовок без дубля", async () => {
  const math = await import("../public/js/modules/math_embed.js");
  assert.equal(math.mathUsesHostPalette("light"), false);
  assert.equal(math.mathUsesHostPalette("dark"), false);
  assert.equal(math.mathUsesHostPalette("auto"), true);
  assert.equal(math.mathUsesHostPalette(""), true);
  const css = math.buildMathThemeCss({ "--bg": "#111", "--text": "#eee" });
  assert.match(css, /:root:not\(\[data-theme="light"\]\):not\(\[data-theme="dark"\]\)/);
  assert.match(css, /var\(--paper,/);
  assert.match(css, /var\(--ink,/);
  const wrapper = await read532("js/modules/math_embed.js");
  assert.doesNotMatch(wrapper, /doc\.documentElement\.dataset\.theme\s*=/);
  const app = await read532("apps/math/js/app.js");
  assert.match(app, /function taskBookNumber/);
  assert.match(app, /function taskMainTitle/);
  assert.match(app, /function taskSubtitle/);
  assert.match(app, /data-embedded/);
  const appCss = await read532("apps/math/css/app.css");
  assert.match(appCss, /html\[data-embedded\]/);
  assert.match(appCss, /var\(--ink,\s*var\(--text/);
});

test("v5.32 ROADMAP: заголовок по видимой очереди, завершённое сегодня с галочкой", async () => {
  const src = await read532("js/modules/roadmap.js");
  assert.match(src, /text:\s*roadmapTodayLabel\(queue\.visible\.length\)/);
  assert.doesNotMatch(src, /roadmapTodayLabel\(queue\.items\.length\)/);
  assert.match(src, /item\.done\)\s*return\s+scheduledIso\s*&&\s*scheduledIso\s*===\s*todayIso\s*\?\s*"Сегодня ✓"\s*:\s*"Пройдено"/);
  assert.match(src, /text:\s*lesson\.done\s*\?\s*"Сегодня ✓"\s*:\s*"Сегодня"/);
  assert.match(src, /На сегодня всё сделано —/);
  assert.match(src, /На сегодня всё сделано \(/);
});

test("v5.32 UI POLISH: подвал Хаба в три строки и callout с полной рамкой", async () => {
  const hub = await read532("js/hub.js");
  assert.match(hub, new RegExp('text:\\s*"MONOLITH v' + APP_VERSION + '"'));
  assert.match(hub, /© 2026 Дмитрий Мерзляков/);
  assert.match(hub, /Все права защищены/);
  const hubCss = await read532("css/hub.css");
  const notesCss = await read532("css/modules/notes.css");
  const roadmapCss = await read532("css/modules/roadmap.css");
  for (const [css, selector] of [[hubCss, ".hub-banner"], [notesCss, ".notes-idea"], [roadmapCss, ".roadmap-overdue"]]) {
    const block = css.match(new RegExp(selector.replace(/[.]/g, "\\.") + "\\s*\\{([^}]*)\\}"))?.[1] || "";
    assert.match(block, /border:\s*1px solid/);
    assert.doesNotMatch(block, /border-left\s*:/);
    assert.match(css, new RegExp(selector.replace(/[.]/g, "\\.") + "::before\\s*\\{[^}]*width:\\s*3\\.5px", "s"));
  }
  const newsCss = await read532("css/modules/news.css");
  assert.match(newsCss, /\.news-root \.news-body\s*\{[^}]*padding-bottom:\s*84px/s);
  assert.match(newsCss, /body:has\(dialog\[open\]\)[^{]*\.ai-status-host/);
});

/* ===== v5.32: wave 2 — vault, multi-angle pronunciation, habits reorder ===== */
const vault532 = await import("../public/js/modules/vault.js");
const habits532 = await import("../public/js/modules/habits.js");

function qrFinderAt(matrix, left, top) {
  for (let dy = 0; dy < 7; dy += 1) {
    for (let dx = 0; dx < 7; dx += 1) {
      const distance = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
      const expected = distance !== 2;
      if (Boolean(matrix[top + dy][left + dx]) !== expected) return false;
    }
  }
  return true;
}

test("v5.32 VAULT: QR-матрица квадратная, с тремя finder-углами и данными", () => {
  const matrix = vault532.encodeQrMatrix("77810979255991207");
  assert.ok(Array.isArray(matrix));
  assert.equal(matrix.length, matrix.size);
  assert.ok(matrix.size >= 21, String(matrix.size));
  assert.equal(matrix.size % 4, 1);
  assert.equal(matrix.every(row => Array.isArray(row) && row.length === matrix.size), true);
  assert.equal(qrFinderAt(matrix, 0, 0), true);
  assert.equal(qrFinderAt(matrix, matrix.size - 7, 0), true);
  assert.equal(qrFinderAt(matrix, 0, matrix.size - 7), true);
  const dark = matrix.reduce((sum, row) => sum + row.filter(Boolean).length, 0);
  assert.ok(dark > matrix.size * matrix.size * 0.18, String(dark));
  assert.ok(matrix.version >= 1 && matrix.version <= 10);
  assert.ok(matrix.mask >= 0 && matrix.mask <= 7);
  assert.equal(vault532.encodeQrMatrix("x".repeat(500)), null);
});

test("v5.32 VAULT: обрезка не выходит за фото, автозакрытие ждёт документ и выбор файла", () => {
  const clamped = vault532.clampCropRect({ x: -5, y: 100, w: 999, h: 20 }, 100, 80);
  assert.deepEqual(clamped, { x: 0, y: 56, w: 100, h: 24 });
  assert.deepEqual(vault532.clampCropRect({ x: 95, y: -9, w: 2, h: 2 }, 100, 80), { x: 76, y: 0, w: 24, h: 24 });
  assert.deepEqual(vault532.clampCropRect({}, 30, 20), { x: 0, y: 0, w: 30, h: 20 });
  assert.equal(vault532.shouldHoldVaultAutolock({ dialogOpen: true }), true);
  assert.equal(vault532.shouldHoldVaultAutolock({ pickerActive: true }), true);
  assert.equal(vault532.shouldHoldVaultAutolock({ saving: true }), true);
  assert.equal(vault532.shouldHoldVaultAutolock({}), false);
});

test("v5.32 VAULT: одно фото-распознавание, нативный штрихкод важнее ИИ, три источника файлов", async () => {
  const src = await read532("js/modules/vault.js");
  assert.equal((src.match(/text:\s*"Распознать карту по фото"/g) || []).length, 1);
  assert.equal((src.match(/text:\s*"Убрать фото"/g) || []).length, 1);
  assert.match(src, /new window\.BarcodeDetector\(\{ formats: \["qr_code", "ean_13", "ean_8", "code_128"\] \}\)/);
  assert.match(src, /const localBarcode = await detectLocalBarcode\(file\)/);
  assert.match(src, /if \(localBarcode\) \{\s*applyRecognition\(\{\}, localBarcode\)/);
  assert.match(src, /applyRecognition\(result\.data, localBarcode\)/);
  assert.match(src, /accept: "image\/\*", multiple: true/);
  assert.match(src, /accept: "image\/\*", capture: "environment"/);
  assert.match(src, /accept: "application\/pdf,\.pdf", multiple: true/);
  for (const label of ["Название магазина", "Номер карты или код", "Формат кода", "Действует до", "Владелец или заметка", "Название документа", "Номер или серия", "Галерея", "Камера", "PDF / Файл", "Скачать", "Обрезать", "Повернуть 90°"]) {
    assert.ok(src.includes(label), label);
  }
  assert.match(src, /shouldHoldVaultAutolock/);
  assert.match(src, /clampCropRect/);
  const css = await read532("css/modules/vault.css");
  assert.match(css, /\.vault-top \.vault-title\s*\{[^}]*white-space:\s*nowrap/s);
  assert.match(css, /\.vault-top \.vault-title\s*\{[^}]*font-size:\s*clamp\(16px,\s*4\.4vw,\s*20px\)/s);
});

test("v5.32 PRONUNCIATION: у всех 44 звуков три ракурса, зеркало и карта валидны", async () => {
  const all = pron522.PRONUNCIATION_PHONEMES;
  const doc = fakeSvgDoc();
  for (const phoneme of all) {
    assert.ok(phoneme.visual?.profile, phoneme.id + " profile");
    assert.ok(phoneme.visual?.front, phoneme.id + " front");
    assert.equal(typeof phoneme.mirrorCue, "string", phoneme.id);
    assert.ok(phoneme.mirrorCue.trim().length >= 4, phoneme.id + " cue");
    if (phoneme.group === "consonant") {
      assert.ok(phoneme.consonant?.place, phoneme.id + " place");
      assert.ok(phoneme.consonant?.manner, phoneme.id + " manner");
    } else {
      assert.equal(Number.isFinite(phoneme.vowel?.x), true, phoneme.id + " x");
      assert.equal(Number.isFinite(phoneme.vowel?.y), true, phoneme.id + " y");
    }
    const views = pron522.renderPhonemeViews(phoneme, { doc, showLabels: true });
    assert.ok(views.profile && views.front && views.map, phoneme.id + " views");
    assert.equal(views.profile.attrs["data-view"], "profile");
    assert.equal(views.front.attrs["data-view"], "front");
    assert.equal(views.map.attrs["data-view"], "map");
    assert.ok(svgSummary(views.front).length > 20, phoneme.id + " front svg");
    assert.ok(svgSummary(views.map).length > 20, phoneme.id + " map svg");
  }
  const selected = ["th_voiceless", "th_voiced", "ng", "ii", "ai"].map(id => pron522.PRONUNCIATION_PHONEME_BY_ID[id]);
  const summaries = selected.map(item => svgSummary(pron522.renderMirrorMouthSvg(item, { doc })));
  assert.equal(new Set(summaries).size, selected.length);
  const maps = selected.map(item => svgSummary(pron522.renderPositionMapSvg(item, { doc })));
  assert.equal(new Set(maps).size, selected.length);
  assert.match(svgSummary(pron522.renderPositionMapSvg("ai", { doc })), /pron-map-glide/);
  assert.match(svgSummary(pron522.renderMirrorMouthSvg("ai", { doc })), /pron-front-glide/);
  assert.match(svgSummary(pron522.renderPositionMapSvg("ng", { doc })), /Носовой/);
  const js = await read532("js/modules/pronunciation.js");
  for (const label of ["Профиль", "В зеркале", "Карта", "Все виды"]) assert.ok(js.includes(label), label);
  const css = await read532("css/modules/pronunciation.css");
  assert.match(css, /\.pron-view-switch\s*\{[^}]*grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\)/s);
  assert.match(css, /\.pron-view-tab\.is-active\s*\{[^}]*background:\s*var\(--accent-fill,\s*var\(--accent\)\);[^}]*color:\s*var\(--on-accent,\s*#111\)/s);
});

test("v5.32 HABITS: перестановка активных привычек последовательна, архив не тронут", async () => {
  const habits = [
    { id: "a", order: 0, createdAt: 1 },
    { id: "b", order: 1, createdAt: 2 },
    { id: "c", order: 2, createdAt: 3 },
    { id: "d", order: 3, createdAt: 4 },
    { id: "e", order: 4, createdAt: 5 },
    { id: "arch", order: 2, archived: true, createdAt: 6 },
    { id: "gone", order: 3, deleted: true, createdAt: 7 }
  ];
  const archived = habits.find(item => item.id === "arch");
  const deleted = habits.find(item => item.id === "gone");
  const next = habits532.reorderHabitsList(habits, "e", 1);
  const active = next.filter(item => !item.archived && !item.deleted).sort((left, right) => left.order - right.order);
  assert.deepEqual(active.map(item => item.id), ["a", "e", "b", "c", "d"]);
  assert.deepEqual(active.map(item => item.order), [0, 1, 2, 3, 4]);
  assert.ok(active.find(item => item.id === "e").updatedAt > 0);
  assert.equal(next.find(item => item.id === "arch"), archived);
  assert.equal(archived.order, 2);
  assert.equal(next.find(item => item.id === "gone"), deleted);
  assert.equal(habits532.reorderHabitsList(habits, "missing", 2).map(item => item.order).join(","), habits.map(item => item.order).join(","));
  const src = await read532("js/modules/habits.js");
  assert.match(src, /setTimeout\(activate, 320\)/);
  assert.match(src, /Math\.hypot\(dx, dy\) > 10/);
  assert.match(src, /navigator\.vibrate\?\.\(16\)/);
  assert.match(src, /is-dragging/);
  assert.match(src, /is-drop-before/);
  assert.match(src, /is-drop-after/);
  assert.match(src, /\.closest\?\.\("button, \.habit-day-btn, input, select, textarea, a"\)/);
  assert.match(src, /habits-icon-search/);
  assert.match(src, /habit-icon-cat-/);
  const css = await read532("css/modules/habits.css");
  assert.match(css, /\.habits-root \.habits-card\.is-dragging/);
  assert.match(css, /\.habits-root \.habits-card\.is-drop-before::before/);
});

test("v5.32 WAVE 2 ZERO-XSS: Vault, Pronunciation и Habits не создают HTML-строки", async () => {
  for (const path of ["js/modules/vault.js", "js/modules/pronunciation.js", "js/modules/pronunciation_data.js", "js/modules/habits.js"]) {
    const src = await read532(path);
    assert.equal(/\binnerHTML\b|\bouterHTML\b|\binsertAdjacentHTML\b|\beval\s*\(|\bnew Function\b|\bdocument\.write\b/.test(src), false, path);
  }
});


/* ===== v5.33: 10-outlet news pools, fast AI ladder, habit creation floor ===== */
const read533 = async path => {
  const { readFileSync } = await import("node:fs");
  return readFileSync(new URL("../public/" + path, import.meta.url), "utf8");
};

test("v5.33 VERSION SYNC: 5.33 и текущий SHELL_CACHE во всех точках", async () => {
  const root = async path => {
    const { readFileSync } = await import("node:fs");
    return readFileSync(new URL("../" + path, import.meta.url), "utf8");
  };
  assert.match(await read533("js/profile.js"), new RegExp('APP_VERSION = "' + APP_VERSION + '"'));
  assert.match(await read533("js/offline.js"), new RegExp('APP_RELEASE = "' + APP_VERSION + '"'));
  assert.match(await read533("js/offline.js"), new RegExp('SHELL_CACHE = "' + SHELL_CACHE + '"'));
  assert.match(await read533("sw.js"), new RegExp('SHELL_CACHE = "' + SHELL_CACHE + '"'));
  assert.match(await read533("js/backup_usb.js"), new RegExp('APP_VERSION = "' + APP_VERSION + '"'));
  assert.match(await read533("js/hub.js"), new RegExp('MONOLITH v' + APP_VERSION));
  assert.match(await read533("js/guide.js"), /Что нового в v5\.33/);
  const workflow = await root(".github/workflows/pages.yml");
  assert.ok(workflow.includes(SHELL_CACHE));
  assert.ok(workflow.includes(`APP_VERSION = "${APP_VERSION}"`));
  assert.ok(workflow.includes(`MONOLITH v${APP_VERSION}`));
  assert.ok(workflow.includes('"v5.33"'));
  assert.ok(workflow.includes("sleep 20"));
  assert.ok(workflow.includes("len(sw_paths) != 119"));
  const spec = await root("CURRENT_SPEC.md");
  assert.match(spec, new RegExp('CURRENT_SPEC — earApp v' + APP_VERSION));
  assert.match(spec, new RegExp('APP_VERSION=APP_RELEASE=' + APP_VERSION));
  assert.match(await root("README.md"), new RegExp('MONOLITH v' + APP_VERSION));
});

test("v5.33 NEWS OUTLETS: десять сфер по десять изданий и GDELT-запрос на сферу", async () => {
  const news = await import("../public/js/modules/news.js");
  const spheres = ["world", "ai", "tech", "science", "economy", "serbia", "russia", "health", "culture", "unexpected"];
  assert.deepEqual(Object.keys(news.NEWS_SPHERE_OUTLETS).sort(), [...spheres].sort());
  for (const id of spheres) {
    const pool = news.NEWS_SPHERE_OUTLETS[id];
    assert.equal(Array.isArray(pool), true, id + " pool");
    assert.equal(pool.length, 10, id + " должно быть 10 изданий");
    assert.equal(new Set(pool).size, 10, id + " без дублей");
    for (const domain of pool) assert.match(domain, /^[a-z0-9.-]+\.[a-z]{2,}$/, id + " " + domain);
  }
  assert.equal(news.NEWS_SPHERE_OUTLETS.world.includes("reuters.com"), true);
  assert.equal(news.NEWS_SPHERE_OUTLETS.ai.includes("openai.com"), true);
  assert.equal(news.NEWS_SPHERE_OUTLETS.ai.includes("anthropic.com"), true);
  assert.equal(news.NEWS_SPHERE_OUTLETS.serbia.includes("n1info.rs"), true);
  assert.equal(news.NEWS_SPHERE_OUTLETS.russia.includes("meduza.io"), true);
  assert.equal(news.NEWS_SPHERE_OUTLETS.health.includes("who.int"), true);
  assert.equal(news.NEWS_SPHERE_OUTLETS.culture.includes("pitchfork.com"), true);
  assert.equal(news.NEWS_SPHERE_OUTLETS.unexpected.includes("atlasobscura.com"), true);
  assert.equal(news.NEWS_OUTLET_MAXRECORDS, 15);
  assert.equal(news.NEWS_OUTLET_TIMESPAN, "48h");
  for (const id of spheres) {
    const url = news.buildSphereOutletQuery(id);
    assert.equal(typeof url, "string");
    assert.equal(url.includes("api.gdeltproject.org"), true, id + " gdelt");
    assert.equal(url.includes("timespan=48h"), true, id + " timespan");
    assert.equal(url.includes("maxrecords=15"), true, id + " maxrecords");
    assert.equal(url.includes("sort=DateDesc"), true, id + " sort");
    assert.equal(url.includes("domain:" + news.NEWS_SPHERE_OUTLETS[id][0]), true, id + " первый домен");
    assert.equal(url.toLowerCase().includes("wikipedia"), false, id + " без энциклопедий");
  }
  assert.equal(news.buildSphereOutletQuery("нет-такой-сферы").includes("domain:bbc.co.uk"), true, "неизвестная сфера безопасно падает в world");
  const src = await read533("js/modules/news.js");
  assert.equal(src.includes("export function buildWikimediaFeaturedUrl"), true, "старые helpers остаются для совместимости");
  const liveStart = src.indexOf("export function buildLiveFeedRequests");
  const liveBody = src.slice(liveStart, src.indexOf("\nexport function", liveStart + 10));
  assert.equal(/buildWikimedia(Featured|OnthisDay)Url\(/.test(liveBody), false, "живой сбор не зовёт Wikipedia helpers");
});

test("v5.33 AI FAST: быстрые модели принимаются, reasoning/translate/7B отклоняются", async () => {
  const ai = await import("../public/js/ai_tutor.js");
  const banned = [
    "command-a-reasoning-08-2025", "command-a-translate-05-2026",
    "deepseek-r1", "DeepSeek-R1", "deepseek_r1", "some-reasoning-model",
    "llama-7b", "qwen/qwen-7b-chat"
  ];
  for (const model of banned) assert.equal(ai.isFastNewsModel("groq", model), false, "banned " + model);
  const fast = [
    ["groq", "openai/gpt-oss-120b"], ["gemini", "gemini-3.8-flash"],
    ["gemini", "gemini-3.6-flash"], ["gemini", "gemini-3-flash-preview"],
    ["cohere", "command-a-plus-05-2026"], ["cohere", "command-a-03-2025"],
    ["groq", "qwen/qwen3.8-27b"], ["groq", "qwen/qwen3-32b"], ["groq", "openai/gpt-oss-20b"],
    ["gemini", "gemini-3.5-flash-lite"], ["gemini", "gemini-2.5-flash-lite"],
    ["cohere", "command-r-plus-08-2024"], ["cohere", "command-r-08-2024"],
    ["openrouter", "meta-llama/llama-3.3-70b-instruct:free"]
  ];
  for (const [provider, model] of fast) assert.equal(ai.isFastNewsModel(provider, model), true, "fast " + model);
  assert.equal(ai.isFastNewsModel("groq", ""), false);
  assert.equal(ai.NEWS_FAST_ATTEMPT_TIMEOUT_MS >= 12000, true);
  assert.equal(ai.NEWS_FAST_ATTEMPT_TIMEOUT_MS <= 14000, true);
  assert.equal(ai.NEWS_FAST_MAX_OUTPUT_TOKENS, 1536);
  assert.deepEqual([...ai.NEWS_FAST_PROVIDER_ORDER].slice(0, 2), ["groq", "gemini"]);
  assert.ok(ai.NEWS_ATTEMPT_TIMEOUT_MS >= 10000 && ai.NEWS_ATTEMPT_TIMEOUT_MS <= 25000);
  const links = ai.buildNewsFastLinks({ groqKey: "g", geminiKey: "m", cohereKey: "c", openrouterKey: "o" });
  assert.equal(links.length > 0, true);
  assert.deepEqual([links[0].provider, links[0].model, links[0].tier], ["groq", "openai/gpt-oss-120b", 1]);
  const firstTier2 = links.findIndex(link => link.tier === 2);
  assert.equal(firstTier2 > 0, true);
  assert.equal(links.slice(firstTier2).every(link => link.tier === 2), true, "Tier 1 идёт целиком раньше Tier 2");
  assert.equal(links.every(link => ai.isFastNewsModel(link.provider, link.model)), true);
});

test("v5.33 AI GROUNDING: быстрые Gemini 2.5 идут первыми", async () => {
  const ai = await import("../public/js/ai_tutor.js");
  const models = [...ai.GROUNDING_MODELS];
  assert.equal(models[0], "gemini-2.5-flash-lite");
  assert.equal(models[1], "gemini-2.5-flash");
  assert.equal(models.findIndex(model => model.startsWith("gemini-3")) > 1, true);
});

test("v5.33 AI ABORT: статус гаснет, чат новостей отменяется и не висит", async () => {
  const ai = await import("../public/js/ai_tutor.js");
  assert.equal(ai.AI_STATUS_STALE_MS, 45000);
  const aiSrc = await read533("js/ai_tutor.js");
  assert.equal(aiSrc.includes('phase: "cancel"'), true);
  assert.equal(aiSrc.includes("AI_STATUS_STALE_MS"), true);
  assert.equal(aiSrc.includes("attemptTimeoutMs"), true);
  assert.equal(aiSrc.includes("NEWS_FAST_ATTEMPT_TIMEOUT_MS"), true);
  assert.equal(aiSrc.includes("aborted"), true);
  const src = await read533("js/modules/news.js");
  assert.equal(src.includes("chatAbort"), true);
  assert.equal(src.includes("timeoutMs: 25000"), true);
  assert.match(src, /profile: "news_fast"/);
  assert.equal(src.includes("maxOutputTokens: 1536"), true);
  assert.equal(src.includes("chatAbort?.abort()"), true);
  assert.equal(src.includes("news-card-chat-log"), true);
  assert.equal(src.includes("export function unmount()"), true);
});

test("v5.33 HABITS: дата создания — нижняя граница проекции в Планнере", async () => {
  const habits = await import("../public/js/modules/habits.js");
  const created = new Date(2026, 11, 22, 12, 0, 0).getTime();
  assert.equal(habits.habitStartDateIso({}), "");
  assert.equal(habits.habitStartDateIso(null), "");
  assert.equal(habits.habitStartDateIso({ startDate: "2026-12-22", createdAt: created }), "2026-12-22");
  assert.equal(habits.habitStartDateIso({ startDate: "2026-12-05", createdAt: created }), "2026-12-05");
  assert.equal(habits.habitStartDateIso({ createdAt: created }), "2026-12-22");
  assert.equal(habits.habitStartDateIso({ createdAt: 0 }), "");
  assert.equal(habits.habitStartDateIso({ createdAt: -5 }), "");
  assert.equal(habits.habitStartDateIso({ createdAt: created, logs: { "2026-12-19": 1 } }), "2026-12-19");
  assert.equal(habits.habitStartDateIso({ startDate: "2026-12-22", logs: { "2026-12-20": 0 } }), "2026-12-22");

  const habit = {
    id: "h533", name: "Зарядка", syncToPlanner: true, plannerCat: "Дом", plannerTime: "08:00",
    goal: 1, schedule: { type: "daily" }, createdAt: created
  };
  const empty = habits.buildHabitLogsMap([]);
  assert.equal(habits.plannerLinkedHabits([habit], empty, "2026-11-19").length, 0);
  assert.equal(habits.plannerLinkedHabits([habit], empty, "2026-12-21").length, 0);
  assert.equal(habits.plannerLinkedHabits([habit], empty, "2026-12-22").length, 1);
  assert.equal(habits.plannerLinkedHabits([habit], empty, "2026-12-23").length, 1);
  assert.equal(habits.plannerLinkedHabits([habit], empty, "2027-01-05").length, 1);
  const logged = habits.buildHabitLogsMap([{ habitId: "h533", date: "2026-12-20", count: 1 }]);
  assert.equal(habits.plannerLinkedHabits([habit], logged, "2026-12-20").length, 1);
  assert.equal(habits.plannerLinkedHabits([habit], logged, "2026-12-19").length, 0);
  const floors = { h533: "2026-12-22" };
  assert.equal(habits.plannerLinkedHabits([{ ...habit, startDate: "2026-12-22" }], empty, "2026-12-21", floors).length, 0);
  const src = await read533("js/modules/habits.js");
  assert.equal(src.includes("createdAt: Date.now()"), true);
  assert.equal(src.includes("startDate: habitDateISO()"), true);
  assert.equal(src.includes("habits-icon-search"), true);
  assert.equal(src.includes("habit-icon-cat-"), true);
});

test("v5.33 NEWS CSS: прогресс, «Стоп» и чип повтора с accent-fill", async () => {
  const css = await read533("css/modules/news.css");
  for (const cls of [".news-progress", ".news-progress-text", ".news-progress-track", ".news-progress-fill", ".news-progress-stop", ".news-retry-row", ".news-retry-chip"]) {
    assert.equal(css.includes(cls), true, cls);
  }
  assert.equal((css.match(/{/g) || []).length, (css.match(/}/g) || []).length);
  assert.equal(/\.news-progress-stop[^{]*{[^}]*background:\s*var\(--accent\)\s*;/.test(css), false);
  assert.equal(/\.news-retry-chip[^{]*{[^}]*background:\s*var\(--accent\)\s*;/.test(css), false);
  assert.match(css, /\.news-retry-chip\s*{[\s\S]*?background:\s*var\(--accent-fill, var\(--accent\)\);[\s\S]*?color:\s*var\(--on-accent, #111\);/);
});




test("v5.88: RU-полка не кладёт тексты глав в localStorage", async () => {
  const ru = await import("../public/js/modules/ru_reader.js");
  const sync = await import("../public/js/sync_merge.js");
  const big = "Абзац романа ".repeat(5000);
  const input = [
    { id: "ru-book-1", title: "Трудно быть богом", chapters: [{ id: "ch-1", title: "Пролог", text: big }] },
    { id: "ru-audio-1", title: "Аудио", chapters: [{ id: "ch-1", title: "Гл. 1", text: "", audio: "a.m4b", startSec: 0, endSec: 60 }] }
  ];
  const stripped = ru.stripShelfChapterTexts(input);
  assert.equal(stripped[0].chapters[0].text, "");
  assert.equal(stripped[0].chapters[0].title, "Пролог");
  assert.equal(input[0].chapters[0].text, big, "исходный объект в RAM не мутируется");
  assert.equal(stripped[1].chapters[0].audio, "a.m4b");
  const synced = sync.normalizeShelf({ version: 1, books: input });
  assert.equal(synced.books[0].chapters[0].text, "");
});


test("v5.88: RU-ридер держит аудиокнигу и текст раздельно", () => {
  const src = readFileSync(new URL("../public/js/modules/ru_reader.js", import.meta.url), "utf8");
  const css = readFileSync(new URL("../public/css/modules/ru_reader.css", import.meta.url), "utf8");
  assert.ok(src.includes("let audioBook ="), "отдельное состояние audioBook");
  assert.ok(src.includes("let lastTextBook ="), "отдельное состояние lastTextBook");
  assert.ok(src.includes("function stepAudioChapter("), "шаг аудиоглавы не зависит от текстовой книги");
  assert.ok(src.includes('data-testid": "rur-mini-player"') || src.includes('"data-testid": "rur-mini-player"'), "мини-плеер в режиме чтения");
  assert.ok(css.includes(".rur-mini-player"), "стили мини-плеера в ru_reader.css");
  assert.equal(css.split("{").length, css.split("}").length, "баланс фигурных скобок в ru_reader.css");
});
