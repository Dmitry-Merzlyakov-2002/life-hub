



/* Release v1.3 (расширение v1.2) — выход в актив, Connected Speech 0.80×, культурные сноски, Colab-импорт.
   Release v1.2 — «ИИ-репетитор на полях». Изолированный ES-модуль: BYOK, фиксированные блоки, кэш ear_ai_cache_db.
   Работает только через публичный window.earApp. Весь текст ИИ вставляется через createElement/textContent. */

import { openInspector } from "./inspector.js";
import { resolvePath, fetchJSON, recordDiagEvent, stripExamScores, AI_DATA_GUARD_TAIL, wrapAiData } from "./storage.js";
import { findPhraseAudioSlice, pcm16ToWav } from "./audio.js";
import { playback } from "./playback_controller.js";

/* v5.80: единая качественная планка английских проверок (копия одинакова во всех модулях,
   проверяется тестом): только критерии, без чисел и оценок. */
const BAND8_RUBRIC = [
  "Judge against one qualitative standard, the IELTS band-eight level, with exactly four criteria:",
  "(1) Task Response: every part of the task or both views answered, a clear position, developed support (if no task is given, whether the text makes its point completely);",
  "(2) Coherence & Cohesion: paragraph logic, precise referencing with this/such/these, no mechanical linkers;",
  "(3) Lexical Resource: precise collocation and register, no B1 verb+noun calques such as 'do a decision';",
  "(4) Grammatical Range & Accuracy: articles, subject-verb agreement, controlled complex clauses.",
  "Never state a band or any numeric score. No empty praise."
].join(" ");
export { findPhraseAudioSlice };

export const AI_KEYS_LS = "ear_ai_keys_v1";
export const AI_DB_NAME = "ear_ai_cache_db";
export const AI_DB_VERSION = 3;
export const AI_STORES = Object.freeze(["blocks", "phrases", "recaps", "ielts_drills"]);
export const DRILL_TYPES = Object.freeze(["collocation_cloze", "paraphrase_match", "speaking_prompt", "register_upgrade"]);
export const CS_TYPES = Object.freeze(["linking", "elision", "assimilation", "weak_form"]);
export const SLOW_RATE = 0.8;
/* v5.7: лесенка шэдоуинга Connected Speech: 0.75× → 1.00× → 1.15×. */
export const CS_SPEED_LADDER = Object.freeze([0.75, 1, 1.15]);
export function nextCsSpeed(current = 1) {
  const i = CS_SPEED_LADDER.findIndex(v => Math.abs(v - Number(current)) < 0.001);
  return CS_SPEED_LADDER[(i + 1) % CS_SPEED_LADDER.length];
}
export const PRON_PRELOAD_LS = "hub_pronunciation_preload_v1";
export function buildPronPreload({ text = "", ipa = "", slice = null, bookId = "", source = "connected-speech" } = {}) {
  const clean = String(text).replace(/\s+/g, " ").trim().slice(0, 300);
  if (!clean) return null;
  const hasSlice = slice && Number.isFinite(Number(slice.start_ms ?? slice.startMs)) && Number.isFinite(Number(slice.end_ms ?? slice.endMs));
  return { text: clean, ipa: String(ipa || "").slice(0, 120), source, bookId: String(bookId || ""), audio: hasSlice ? { start_ms: Number(slice.start_ms ?? slice.startMs), end_ms: Number(slice.end_ms ?? slice.endMs) } : null, at: Date.now() };
}
export const SLOW_TAIL_MS = 80;
export const LEVELS = Object.freeze(["A1", "A2", "B1", "B2", "C1", "C2"]);
export const NOTE_TYPES = Object.freeze(["grammar", "collocation", "idiom", "punctuation", "tone", "culture", "false_friend"]);
export const REGISTER_TAGS = Object.freeze(["academic", "neutral", "spoken", "literary", "slang"]);
export const REGISTER_LABELS = Object.freeze({ academic: "академ.", neutral: "нейтр.", spoken: "разг.", literary: "книжн.", slang: "сленг" });
/* v5.2 (DEV-05): модели для Google Search Grounding (проверено по ai.google.dev на 19.12.2026).
   gemini-2.5-flash с 1.12.2026 маршрутизируется в 3.5-flash-lite; gemini-2.5-flash-lite доступен без дедлайна,
   но только проектам с прежним использованием 2.5 (там бесплатно ≈500 запросов/сутки).
   Модели 3.x с поиском на бесплатном ключе недоступны (нужен платный проект) — они идут вторым и третьим звеном. */
export const GROUNDING_MODELS = Object.freeze(["gemini-2.5-flash-lite", "gemini-2.5-flash", "gemini-3.5-flash-lite", "gemini-3-flash-preview"]);
export function groundingErrorMessage(status, detail = "") {
  const tail = String(detail || "").trim().slice(0, 160);
  if (Number(status) === 429) return "Лимит поиска Google исчерпан или поиск недоступен на бесплатном ключе (для моделей Gemini 3.x нужен платный проект; на 2.5-flash-lite бесплатно около 500 запросов в сутки). Попробуйте завтра или подключите платный ключ." + (tail ? " · " + tail : "");
  return "Сводка с поиском Google недоступна для этого ключа Gemini: проверьте, что ключ действителен и поиск разрешён в вашем проекте." + (tail ? " · " + tail : "");
}
export const TTS_MODELS = Object.freeze({ gemini: Object.freeze(["gemini-3.8-flash-lite-tts", "gemini-3.8-flash-tts"]), groq: null });
/* v5.3 (DEV-44): Groq Orpheus не работает на бесплатном ключе без принятия условий модели — только локальный голос. */
export const GROUNDING_FREE_NOTE = "Без веб-поиска на бесплатном ключе — ответ по базе модели";
export const TTS_GROQ_NOTE = "Groq Orpheus недоступен на бесплатном ключе — читает голос устройства.";
export const DEFAULT_MODELS = Object.freeze({
  geminiDeep: "gemini-4-hydrogen", geminiMain: "gemini-3-flash-preview", groqMain: "openai/gpt-oss-120b",
  openrouterMain: "openrouter/free", geminiLite: "gemini-3.5-flash-lite"
});
/* v1.6: проверенные модели провайдеров для выпадающих списков (id + короткая пометка). */
export const CUSTOM_MODEL_VALUE = "__custom__";
export const CUSTOM_MODEL_LABEL = "Своё имя модели...";
/* v1.7: ТОЛЬКО текстовые chat/reasoning-модели (сверено по документации Gemini API, Groq и OpenRouter, декабрь 2026). */
export const NON_TEXT_MODEL_RE = /(?:^|[\/\-_.:~])(?:tts|image|imagen|veo|lyria|nano-banana|whisper|toolcall|embed|embedding|embeddings|aqa|orpheus|playai|guard|safeguard|rerank|transcribe|live|genie|omni|audio|speech|vision-only)(?:$|[\/\-_.:])|nano-banana|safeguard|-image|-tts|toolcall/i;
export const isTextModelId = id => typeof id === "string" && id.trim().length > 0 && !NON_TEXT_MODEL_RE.test(id.trim());
const GEMINI_PRESETS = Object.freeze([
    { id: "gemini-4-hydrogen", note: "основной по умолчанию (Google)" },
    { id: "gemini-3.5-flash-lite", note: "лёгкий: быстро и дёшево" },
    { id: "gemini-3-flash-preview", note: "стабильный Flash, может думать долго" },
    { id: "gemini-3.6-flash", note: "предыдущий Flash" },
    { id: "gemini-3.1-flash-lite", note: "стабильный lite" },
    { id: "gemini-4-carbon", note: "флагман, рассуждения" },
    { id: "gemini-4-neon", note: "флагман" },
    { id: "gemini-3.1-pro-preview", note: "Pro, preview" },
    { id: "gemini-flash-latest", note: "алиас на последний Flash" },
    { id: "gemini-flash-lite-latest", note: "алиас на последний Flash-Lite" },
    { id: "gemini-pro-latest", note: "алиас на последний Pro" },
    { id: "gemini-2.5-flash-lite", note: "нужен прежний доступ к 2.5" },
    { id: "gemma-4-26b-a4b-it", note: "открытая Gemma 4, MoE" },
    { id: "gemma-4-31b-it", note: "открытая Gemma 4" }
  ].map(Object.freeze));
export const MODEL_PRESETS = Object.freeze({
  geminiDeep: GEMINI_PRESETS,
  geminiMain: GEMINI_PRESETS,
  geminiLite: GEMINI_PRESETS,
  groqMain: Object.freeze([
    { id: "openai/gpt-oss-120b", note: "по умолчанию, ~500 tok/s" },
    { id: "openai/gpt-oss-20b", note: "самая быстрая, ~1000 tok/s" },
    { id: "qwen/qwen3.8-27b", note: "free-план Groq, 10 RPM / 100 RPD" },
    /* v5.3 (DEV-35): enterprise-модели miniMax/Muse Spark убраны — на free-плане Groq их нет. */
  ].map(Object.freeze)),
  openrouterMain: Object.freeze([
    { id: "openrouter/free", note: "по умолчанию, авто-выбор" },
    { id: "z-ai/glm-5.3:free", note: "GLM 5.3, reasoning" },
    { id: "nvidia/nemotron-3.5-lightning:free", note: "Nemotron 3.5 Lightning" },
    { id: "recursive/flint-v1.1:free", note: "Flint 1.1" },
    { id: "meta/muse-ember-1.1:free", note: "Muse Ember 1.1" },
    { id: "google/gemma-4-26b-a4b-it:free", note: "Gemma 4 26B" },
    { id: "google/gemma-4-31b-it:free", note: "Gemma 4 31B" },
    { id: "liquid/lfm-3-1.7b:free", note: "LFM3 1.7B, компактная" }
  ].map(Object.freeze))
});
/* v1.7: сохранённые модели, снятые с обслуживания или не работавшие, мягко заменяются при загрузке настроек.
   v5.3 (DEV-32): gemini-3.5-flash → стабильный 3.8-flash; «lite» остаётся lite-веткой. */
export const LEGACY_MODEL_FIXES = Object.freeze({
  geminiMain: { "gemini-2.5-flash": "gemini-4-hydrogen", "gemini-2.5-pro": "gemini-3-flash-preview", "gemini-4-argon": "gemini-4-carbon", "gemini-3.7-flash": "gemini-3-flash-preview", "gemini-3.5-flash": "gemini-3-flash-preview", "gemini-3.1-flash-lite-preview": "gemini-3.1-flash-lite", "gemini-3.1-pro-preview-customtools": "gemini-3.1-pro-preview", "gemini-2.0-flash": "gemini-3-flash-preview", "gemini-2.0-flash-lite": "gemini-3.5-flash-lite" },
  geminiLite: { "gemini-2.5-flash-lite": "gemini-3.5-flash-lite", "gemini-2.5-flash": "gemini-3.5-flash-lite", "gemini-3.1-flash-lite-preview": "gemini-3.1-flash-lite", "gemini-3.5-flash": "gemini-3-flash-preview", "gemini-4-argon": "gemini-4-carbon" },
  groqMain: { "llama-3.3-70b-versatile": "openai/gpt-oss-120b", "openai/gpt-oss-safeguard-20b": "openai/gpt-oss-120b", "qwen/qwen3-32b": "openai/gpt-oss-120b", "qwen/qwen3.6-27b": "qwen/qwen3.8-27b", "llama-3.1-8b-instant": "openai/gpt-oss-20b" },
  openrouterMain: { "z-ai/glm-latest:free": "openrouter/free", "~z-ai/glm-latest:free": "openrouter/free", "recursive/flint-latest:free": "openrouter/free", "~recursive/flint-latest:free": "openrouter/free", "deepseek/deepseek-r1:free": "openrouter/free", "qwen/qwen3-235b-a22b:free": "openrouter/free", "meta-llama/llama-3.3-70b-instruct:free": "openrouter/free", "google/gemma-3-27b-it:free": "openrouter/free" }
});
export const DEFAULT_AI = Object.freeze({
  enabled: true, consentAccepted: false, consentState: "unset", level: "B2", minPriority: 7, nightHide: false, explainLang: "ru",
  geminiThinking: "balanced", prefetchAhead: 2,
  models: DEFAULT_MODELS, ignoredPatterns: []
});
export const BLOCK_MAX_CHUNKS = 12;
export const BLOCK_MAX_WORDS = 420;
export const CONTEXT_CHUNKS = 4;
export const CONTEXT_AFTER_CHUNKS = 2;
export const REQUEST_TIMEOUT_MS = 32000;
/* v1.8: reasoning-модели Gemini получают больше времени в фоне; ping диагностики — короткий и отдельный. */
export const HOLD_MAX_MS = 120000;
export const PING_TIMEOUT_MS = 30000;
export const PING_TIMEOUT_GEMINI_MS = 48000;
/* v5.86: у thinking-моделей 256 токенов могли целиком уйти в рассуждения. */
export const PING_MAX_OUTPUT_TOKENS = 512;
export const MAIN_ANALYSIS_TIMEOUT_MS = 70000;
/* v2.6: профиль deep — скрытые токены рассуждений не должны обрезать JSON, поэтому таймаут и лимиты токенов больше. */
export const DEEP_ANALYSIS_TIMEOUT_MS = 105000;
export const DEFAULT_TEMPERATURE = 0.3;
export const MODEL_COOLDOWN_MS = 6 * 3600 * 1000;
export const GEMINI_THINKING_MODES = Object.freeze(["fast", "balanced", "deep", "auto"]);
export const THINKING_BUDGETS = Object.freeze({ fast: 0, balanced: 512, deep: 2048 });
/* Профиль запроса: deep (IELTS, разбор фразы, проверки) использует «deep» thinking, если пользователь не выбрал «fast»/«auto». */
export function effectiveThinking(profile = "fast", userMode = "balanced") {
  if (userMode === "fast" || userMode === "auto") return userMode;
  return profile === "deep" ? "deep" : "balanced";
}
export const THINKING_FALLBACK_BUDGET = 128;
/* v5.86: «размышление» настраивается строго по семейству модели.
   Gemini 3.x / 4 принимают thinkingLevel, Gemini 2.5 — thinkingBudget.
   Оба поля вместе не отправляются никогда. */
export function geminiThinkingFamily(model = "") {
  const id = String(model || "").trim().toLowerCase().replace(/^models\//, "");
  if (/^gemini-(?:[34](?!\d)|helium|flash-latest|flash-lite-latest|pro-latest)/.test(id)) return "level";
  if (/^gemini-2\.5/.test(id)) return "budget";
  return "";
}
/* По таблице ai.google.dev: Gemini 4, 3.7/3.8 Flash и Pro не знают «minimal» — для них минимум «low». */
export function minimalThinkingLevel(model = "") {
  const id = String(model || "").trim().toLowerCase().replace(/^models\//, "");
  return /^gemini-(?:4(?!\d)|3\.[78](?!\d)|3\.1-pro|3-pro|flash-latest|pro-latest)/.test(id) ? "low" : "minimal";
}
export function normalizeThinkingMode(value) {
  const mode = String(value ?? "").trim().toLowerCase();
  if (["off", "none", "min", "minimal", "fast"].includes(mode)) return "fast";
  if (mode === "balanced" || mode === "medium") return "balanced";
  if (mode === "deep" || mode === "high") return "deep";
  return mode === "auto" ? "auto" : "";
}
export const SHORT_TASK_MAX_TOKENS = 1536;
/* Явный thinking и явный профиль главнее; короткий интерактивный ответ без профиля идёт без рассуждений. */
export function resolveThinkingMode({ thinking, profile, maxOutputTokens, userMode = "balanced" } = {}) {
  const explicit = normalizeThinkingMode(thinking);
  if (explicit) return explicit;
  if (profile === "fast") return "fast";
  if (profile === "deep") return effectiveThinking("deep", userMode);
  const cap = Number(maxOutputTokens) || 0;
  if (profile !== "balanced" && cap > 0 && cap <= SHORT_TASK_MAX_TOKENS) return "fast";
  return effectiveThinking("balanced", userMode);
}
/* v5.86: общий потолок всей цепочки ключей и моделей, чтобы сбои не тянулись минутами. */
export const CHAIN_DEADLINE_FAST_MS = 45000;
export const CHAIN_DEADLINE_DEEP_MS = 120000;
/* v5.86: фильтр оценок и <data>-обёртка живут в storage.js — им пользуются все модули. */
export { stripExamScores, AI_DATA_GUARD_TAIL, wrapAiData };
/* v5.69 (TASK 1): разбор произношения — это звук, а не рассуждение.
   Порядок моделей фиксирован: сначала быстрый Flash, затем его лёгкая версия,
   и только потом остальные Gemini-модели ключа. Одна попытка не дольше 15 с,
   чтобы «задумавшаяся» модель не съедала весь 45-секундный бюджет запроса. */
export const AUDIO_MODEL_PREFERENCE = Object.freeze([
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  /* v5.86: 2.0-модели выключены — вместо них действующие аудио-модели. */
  "gemini-3-flash-preview",
  "gemini-3.5-flash-lite"
]);
export const AUDIO_ATTEMPT_TIMEOUT_MS = 15000;
export const AUDIO_MAX_ATTEMPTS = 3;
/* v5.69: thinkingBudget 0 для аудио — ответ приходит без скрытых рассуждений. */
export const AUDIO_THINKING_BUDGET = 0;
export function audioAttemptTimeout(totalMs = AUDIO_ATTEMPT_TIMEOUT_MS) {
  const total = Number(totalMs);
  const budget = Number.isFinite(total) && total > 0 ? total : 45000;
  return Math.max(5000, Math.min(AUDIO_ATTEMPT_TIMEOUT_MS, Math.round(budget)));
}
export function audioModelRank(model = "") {
  const at = AUDIO_MODEL_PREFERENCE.indexOf(String(model || ""));
  return at < 0 ? AUDIO_MODEL_PREFERENCE.length : at;
}
export function orderAudioLinks(links = []) {
  const list = Array.isArray(links) ? links.filter(item => item && typeof item === "object") : [];
  return list
    .map((link, index) => ({ link, index }))
    .sort((a, b) => audioModelRank(a.link.model) - audioModelRank(b.link.model) || a.index - b.index)
    .map(item => item.link);
}
/* v5.69: аудио-ссылки строятся из пула ключей Gemini, а приоритетные модели
   добавляются даже если в настройках выбрана другая модель. */
export function buildAudioLinks(baseLinks = []) {
  const list = Array.isArray(baseLinks) ? baseLinks.filter(link => link && link.provider === "gemini") : [];
  const seed = list[0] || null;
  const out = [];
  const seen = new Set();
  for (const model of AUDIO_MODEL_PREFERENCE) {
    const existing = list.find(link => String(link.model || "") === model);
    if (existing) { if (!seen.has(model)) { seen.add(model); out.push(existing); } continue; }
    if (!seed) continue;
    seen.add(model);
    out.push({ ...seed, id: "gemini", model, cooldownKey: modelCooldownKey("gemini", seed.keyHash, model) });
  }
  for (const link of orderAudioLinks(list)) {
    const model = String(link.model || "");
    if (seen.has(model)) continue;
    seen.add(model);
    out.push(link);
  }
  return out;
}
export const PREFETCH_AHEAD_VALUES = Object.freeze([1, 2, 3, 5, "all"]);
export const COOLDOWN_MS = 60000;
export const COOLDOWN_AUTH_MS = 300000;
export const OVERLOAD_COOLDOWN_MS = 180000;
export const MAX_KEYS_PER_PROVIDER = 20;
/* v5.3 (DEV-37/36): лимиты бесплатных планов по провайдерам вместо одного QUEUE_GAP_MS.
   Gemini — 15 RPM / 500 RPD, сутки по America/Los_Angeles; Groq free — 10 RPM / 100 RPD;
   OpenRouter free — консервативно 20 RPM / 50 RPD (значения ориентировочные, проверяйте в консоли). */
export const PROVIDER_LIMITS = Object.freeze({
  gemini: Object.freeze({ minGapMs: 4200, rpm: 15, rpd: 500, resetTz: "America/Los_Angeles" }),
  groq: Object.freeze({ minGapMs: 6500, rpm: 10, rpd: 100, resetTz: "UTC" }),
  openrouter: Object.freeze({ minGapMs: 4000, rpm: 20, rpd: 50, resetTz: "UTC" })
});
export function providerQueueWait(provider, lastAt, now = Date.now()) {
  const last = Number(lastAt) || 0;
  if (!last) return 0;
  return Math.max(0, providerGapMs(provider) - Math.max(0, now - last));
}
export function providerUsageLabel({ storage = globalThis.localStorage, now = new Date() } = {}) {
  return ["gemini", "groq", "openrouter"].map(provider => {
    const limit = PROVIDER_LIMITS[provider], usage = readProviderUsage(provider, { storage, now });
    return limit ? `${provider === "gemini" ? "Gemini" : provider === "groq" ? "Groq" : "OpenRouter"} ${Math.max(0, limit.rpd - usage.requests)}/${limit.rpd}` : "";
  }).filter(Boolean).join(" · ");
}
export function providerGapMs(provider) {
  const row = PROVIDER_LIMITS[String(provider || "").toLowerCase()];
  return row ? row.minGapMs : QUEUE_GAP_MS;
}
export function providerDayKey(provider, now = new Date()) {
  const key = String(provider || "").toLowerCase();
  const tz = PROVIDER_LIMITS[key]?.resetTz || "UTC";
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now).map(part => [part.type, part.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  } catch { return new Date(now).toISOString().slice(0, 10); }
}
export const AI_PROVIDER_USAGE_LS = "ear_ai_provider_usage_v1";
export function readProviderUsage(provider, { storage = globalThis.localStorage, now = new Date() } = {}) {
  const key = String(provider || "").toLowerCase(), day = providerDayKey(key, now);
  let all = {};
  try { all = JSON.parse(storage?.getItem(AI_PROVIDER_USAGE_LS) || "{}") || {}; } catch { all = {}; }
  const row = all[key];
  if (!row || row.day !== day) return { day, requests: 0, errors: 0 };
  return { day, requests: Math.max(0, row.requests | 0), errors: Math.max(0, row.errors | 0) };
}
export function bumpProviderUsage(provider, kind = "requests", { storage = globalThis.localStorage, now = new Date() } = {}) {
  const key = String(provider || "").toLowerCase();
  const usage = readProviderUsage(key, { storage, now });
  usage.requests += 1;
  if (kind === "errors") usage.errors += 1;
  try {
    let all = JSON.parse(storage?.getItem(AI_PROVIDER_USAGE_LS) || "{}") || {};
    all[key] = usage; storage.setItem(AI_PROVIDER_USAGE_LS, JSON.stringify(all));
  } catch { /* хранилище недоступно */ }
  return usage;
}
export const QUEUE_GAP_MS = 3500;
export const SCROLL_DEBOUNCE_MS = 2000;
export const MAX_IMPORT_BYTES = 25 * 1024 * 1024;
export const MAX_IGNORED = 300;
export const PROMPT_IGNORED = 20;
export const AI_USAGE_LS = "ear_ai_usage_v1";
const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
/* v5.2: ориентир бесплатного дневного лимита тяжёлой модели Gemini (3.8-flash / 4-hydrogen ≈ 20 запросов/сутки). */
export const HEAVY_DAILY_LIMIT = 20;
export const HEAVY_MODEL_RE = /^gemini-(?!.*lite)/i;
/* v5.3 (DEV-32): явный реестр классов моделей вместо одного регулярного выражения. */
export const MODEL_TIERS = Object.freeze({
  gemini: Object.freeze({
    heavy: Object.freeze(["gemini-4-hydrogen", "gemini-4-carbon", "gemini-4-neon", "gemini-3-flash-preview", "gemini-3.6-flash", "gemini-3.1-pro-preview"]),
    standard: Object.freeze(["gemini-3.1-flash", "gemini-3.1-pro"]),
    lite: Object.freeze(["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.1-flash-lite-preview", "gemini-2.5-flash-lite", "gemini-2.5-flash"])
  }),
  groq: Object.freeze({ heavy: Object.freeze(["openai/gpt-oss-120b"]), standard: Object.freeze(["qwen/qwen3.8-27b", "openai/gpt-oss-20b"]), lite: Object.freeze([]) }),
  openrouter: Object.freeze({ heavy: Object.freeze(["openrouter/free"]), standard: Object.freeze([]), lite: Object.freeze([]) })
});
export function modelTier(provider, model) {
  const p = String(provider || "").toLowerCase(), id = String(model || "");
  const row = MODEL_TIERS[p];
  if (row) {
    if (row.heavy.includes(id)) return "heavy";
    if (row.lite.includes(id)) return "lite";
    if (row.standard.includes(id)) return "standard";
  }
  if (p === "gemini") return /lite/i.test(id) ? "lite" : "heavy";
  return "standard";
}
export function isHeavyModel(provider, model) { return modelTier(provider, model) === "heavy"; }
export function readUsage(storage = globalThis.localStorage) {
  /* v5.6 (P0-05): тяжёлая модель Gemini квотируется по America/Los_Angeles, а не по локальной полуночи. */
  const local = todayKey(), geminiDay = providerDayKey("gemini");
  let v = null;
  try { v = JSON.parse(storage.getItem(AI_USAGE_LS) || "null"); } catch { v = null; }
  if (!v || typeof v !== "object") return { date: local, heavyDate: geminiDay, requests: 0, errors: 0, heavy: 0 };
  const sameLocal = v.date === local, sameHeavy = (v.heavyDate || v.date) === geminiDay;
  return {
    date: local,
    heavyDate: geminiDay,
    requests: sameLocal ? Math.max(0, v.requests | 0) : 0,
    errors: sameLocal ? Math.max(0, v.errors | 0) : 0,
    heavy: sameHeavy ? Math.max(0, v.heavy | 0) : 0
  };
}
export function bumpUsage(kind = "requests", storage = globalThis.localStorage) {
  const u = readUsage(storage); const k = kind === "errors" ? "errors" : kind === "heavy" ? "heavy" : "requests"; u[k] += 1;
  try { storage.setItem(AI_USAGE_LS, JSON.stringify(u)); } catch {}
  return u;
}
/* v4.4 (P1-4): компактная строка дневного счётчика для диагностики ИИ. */
export function usageLine(storage = globalThis.localStorage) {
  const usage = readUsage(storage);
  const left = Math.max(0, HEAVY_DAILY_LIMIT - usage.heavy);
  return `Сегодня: ${usage.requests} запросов · ${usage.errors} ошибок · тяжёлая модель Gemini: осталось ≈${left} из ${HEAVY_DAILY_LIMIT}`;
}
export const CONSENT_TEXT = "Текст читаемых фрагментов и ваши пересказы будут отправляться напрямую в выбранный вами API (Gemini, Groq, OpenRouter, Cohere или Hugging Face) по вашим ключам. Файл книги целиком никуда не загружается.";
export const CONSENT_DICTATION_TEXT = "При использовании голосового ввода 🎤 браузер может отправлять аудио на сервер распознавания речи ОС/Google.";
export const CONSENT_STATES = Object.freeze(["unset", "accepted", "declined"]);
/* v2.2: при старте автоматически принимаем ТОЛЬКО для старых пользователей с ключами, у которых состояние ещё не задано; явный отказ уважается. */
export function resolveStartupConsent(options, hasKeys) {
  return options?.consentState === "unset" && Boolean(hasKeys) ? "accepted" : (options?.consentState || "unset");
}
export function locateQuote(chunkText, quote) {
  const text = String(chunkText || ""), q = String(quote || "").trim();
  if (q) { const i = text.toLowerCase().indexOf(q.toLowerCase()); if (i >= 0) return { start: i, end: i + q.length, exact: true }; }
  return { start: 0, end: text.length, exact: false };
}
export function dotTop({ markTop, markHeight, parentTop, parentHeight, dotSize = 22 }) {
  const raw = markTop - parentTop + markHeight / 2 - dotSize / 2;
  return Math.min(Math.max(0, parentHeight - dotSize), Math.max(0, raw));
}
export function quoteInChunk(quote, chunkText) {
  const norm = s => String(s || "").toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}' ]+/gu, " ").replace(/\s+/g, " ").trim();
  const q = norm(quote), t = norm(chunkText);
  if (!q) return true;
  if (!t) return false;
  if (t.includes(q)) return true;
  const all = q.split(" ").filter(Boolean);
  /* Короткие фразы/идиомы из 1–2-буквенных слов («in on it») проверяем только как целое нормализованное вхождение. */
  if (all.length && all.every(w => w.length <= 2)) return (" " + t + " ").includes(" " + q + " ");
  const words = all.filter(w => w.length > 2);
  if (!words.length) return false;
  const set = new Set(t.split(" "));
  return words.filter(w => set.has(w)).length / words.length >= 0.6;
}
export const MAX_NOTES_PER_BLOCK = 6;
/* v5.60: новостной журналистике нужен нейтральный порог — BLOCK_ONLY_HIGH
   не глушит фактические объяснения мировых событий пустым телом ответа. */
export const GEMINI_SAFETY = Object.freeze([
  "HARM_CATEGORY_HARASSMENT", "HARM_CATEGORY_HATE_SPEECH",
  "HARM_CATEGORY_SEXUALLY_EXPLICIT", "HARM_CATEGORY_DANGEROUS_CONTENT"
].map(category => Object.freeze({ category, threshold: "BLOCK_ONLY_HIGH" })));

const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const isObj = v => v && typeof v === "object" && !Array.isArray(v);

/* ---------------- нормализация ---------------- */
export function normalizeTag(tag) {
  return String(tag ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60);
}

export function normalizeAiSettings(value = {}) {
  const v = isObj(value) ? value : {};
  const models = {};
  for (const k of Object.keys(DEFAULT_MODELS)) { const raw = str(v.models?.[k], 120) || DEFAULT_MODELS[k]; models[k] = LEGACY_MODEL_FIXES[k]?.[raw] ?? raw; }
  /* v2.9: одноразовая мягкая миграция. После флага ручной выбор любой модели (включая neon) сохраняется. */
  const modelsMigratedV29 = v.modelsMigratedV29 === true;
  if (!modelsMigratedV29) {
    if (models.geminiDeep === "gemini-4-neon") models.geminiDeep = "gemini-4-hydrogen";
    if (models.geminiMain === "gemini-4-hydrogen") models.geminiMain = "gemini-3-flash-preview";
  }
  const seen = new Set(), ignored = [];
  for (const raw of Array.isArray(v.ignoredPatterns) ? v.ignoredPatterns : []) {
    const tag = normalizeTag(raw);
    if (tag && !seen.has(tag)) { seen.add(tag); ignored.push(tag); }
  }
  const mp = Math.round(Number(v.minPriority));
  const consentState = CONSENT_STATES.includes(v.consentState) ? v.consentState : (v.consentAccepted === true ? "accepted" : "unset");
  const aheadNum = Math.round(Number(v.prefetchAhead));
  const prefetchAhead = v.prefetchAhead === "all" ? "all" : PREFETCH_AHEAD_VALUES.includes(aheadNum) ? aheadNum : DEFAULT_AI.prefetchAhead;
  return {
    enabled: typeof v.enabled === "boolean" ? v.enabled : DEFAULT_AI.enabled,
    consentAccepted: consentState === "accepted",
    consentState,
    level: LEVELS.includes(v.level) ? v.level : DEFAULT_AI.level,
    minPriority: Number.isFinite(mp) ? Math.min(10, Math.max(1, mp)) : DEFAULT_AI.minPriority,
    nightHide: v.nightHide === true,
    explainLang: v.explainLang === "en" ? "en" : "ru",
    geminiThinking: GEMINI_THINKING_MODES.includes(v.geminiThinking) ? v.geminiThinking : DEFAULT_AI.geminiThinking,
    prefetchAhead,
    models,
    modelsMigratedV29: true,
    ignoredPatterns: ignored.slice(-MAX_IGNORED)
  };
}

/* v1.5: пул ключей. Строка поля может содержать несколько ключей через \n , ; (хранится как есть, по одному на строку). */
export function redactConfiguredSecrets(value, secrets = []) {
  let text = String(value ?? "");
  for (const secret of secrets) for (const key of [String(secret || ""), cleanApiKey(secret)]) {
    if (key) text = text.split(key).join("[REDACTED]");
  }
  return text.replace(/(?:gsk_|hf_|sk-or-v1-|AIza)[A-Za-z0-9_-]+/g, "[REDACTED]").slice(0, 240);
}
export function cleanApiKey(value) {
  return String(value ?? "").replace(/[\uFEFF\u200B-\u200D\u2060]/g, "").trim()
    .replace(/^(?:authorization\s*:\s*)?bearer\s+/i, "")
    .replace(/^(?:groq|hugging\s*face|hf|gemini|openrouter|cohere)(?:_api)?(?:_key)?\s*[:=]\s*/i, "")
    .replace(/^["']|["']$/g, "").trim().slice(0, 300);
}
export function parseKeyList(raw, limit = MAX_KEYS_PER_PROVIDER) {
  const parts = Array.isArray(raw) ? raw : String(raw ?? "").split(/[\n\r,;]+/);
  const out = [], seen = new Set();
  for (const part of parts) {
    const key = cleanApiKey(part);
    if (!key || seen.has(key)) continue;
    seen.add(key); out.push(key);
    if (out.length >= limit) break;
  }
  return out;
}
export function keyHash(key) {
  let h = 2166136261;
  for (const ch of String(key)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(36);
}
export const AI_KEY_FIELDS = Object.freeze(["geminiKey", "groqKey", "openrouterKey", "cohereKey", "huggingfaceKey"]);
export const AI_PROVIDER_KEY_FIELDS = Object.freeze({
  gemini: "geminiKey", groq: "groqKey", openrouter: "openrouterKey", cohere: "cohereKey", huggingface: "huggingfaceKey"
});
const cleanCustomValue = (value, max = 500) => String(value ?? "").trim().slice(0, max);
const cleanBaseUrl = value => cleanCustomValue(value, 500).replace(/\/+$/, "");
export function normalizeKeys(value = {}) {
  const v = isObj(value) ? value : {};
  const out = {};
  for (const field of AI_KEY_FIELDS) out[field] = parseKeyList(v[field]).join("\n");
  out.customBaseUrl = cleanBaseUrl(v.customBaseUrl);
  out.customApiKey = parseKeyList(v.customApiKey, 1).join("");
  out.customModel = cleanCustomValue(v.customModel, 160);
  return out;
}
export function expandKeys(keys) {
  const k = normalizeKeys(keys);
  return {
    gemini: parseKeyList(k.geminiKey), groq: parseKeyList(k.groqKey), openrouter: parseKeyList(k.openrouterKey),
    cohere: parseKeyList(k.cohereKey), huggingface: parseKeyList(k.huggingfaceKey),
    custom: k.customApiKey ? [k.customApiKey] : [], customBaseUrl: k.customBaseUrl, customModel: k.customModel
  };
}
export const customAiReady = (keys) => {
  const k = normalizeKeys(keys);
  return Boolean(k.customBaseUrl && k.customApiKey && k.customModel);
};
export function keysView(keys) {
  const k = normalizeKeys(keys), e = expandKeys(k);
  const totalCount = e.gemini.length + e.groq.length + e.openrouter.length + e.cohere.length + e.huggingface.length + (customAiReady(k) ? 1 : 0);
  return {
    ...k, geminiKeys: e.gemini, groqKeys: e.groq, openrouterKeys: e.openrouter,
    cohereKeys: e.cohere, huggingfaceKeys: e.huggingface, customKeys: e.custom,
    totalCount
  };
}
export function countConfiguredKeys(keys) { return keysView(keys).totalCount; }
export function configuredProviderCount(keys) {
  const e = expandKeys(keys);
  return ["gemini", "groq", "openrouter", "cohere", "huggingface"].filter(p => e[p].length > 0).length + (customAiReady(keys) ? 1 : 0);
}
export function loadKeys(ls = globalThis.localStorage) {
  try { return normalizeKeys(JSON.parse(ls?.getItem(AI_KEYS_LS) || "{}")); } catch { return normalizeKeys(); }
}
export function saveKeys(keys, ls = globalThis.localStorage) {
  const clean = normalizeKeys(keys);
  ls.setItem(AI_KEYS_LS, JSON.stringify(clean));
  return clean;
}
export const hasAnyKey = keys => keysView(keys).totalCount > 0;

/* v4.3: загрузка ключей из обычного .txt — по одному на строку, с префиксом провайдера или без.
   Понимает «GEMINI: AIza…», «groq = gsk_…», «OpenRouter sk-or-v1-…» и голые ключи. */
const KEY_PROVIDER_ALIASES = Object.freeze({
  gemini: "geminiKey", google: "geminiKey", "google ai": "geminiKey", "google ai studio": "geminiKey", гугл: "geminiKey", гемини: "geminiKey",
  groq: "groqKey", грок: "groqKey",
  openrouter: "openrouterKey", "open router": "openrouterKey", or: "openrouterKey", опенроутер: "openrouterKey",
  cohere: "cohereKey", command: "cohereKey", "cohere ai": "cohereKey", когер: "cohereKey",
  huggingface: "huggingfaceKey", "hugging face": "huggingfaceKey", hf: "huggingfaceKey", "hf router": "huggingfaceKey", хаггингфейс: "huggingfaceKey"
});

function guessKeyProvider(key) {
  if (/^AIza[0-9A-Za-z_\-]{10,}$/.test(key)) return "geminiKey";
  if (/^gsk_[0-9A-Za-z]{10,}$/.test(key)) return "groqKey";
  if (/^sk-or-v1-[0-9A-Za-z]{8,}$/.test(key)) return "openrouterKey";
  if (/^hf_[0-9A-Za-z]{10,}$/.test(key)) return "huggingfaceKey";
  return "";
}

export function parseApiKeysText(rawText) {
  const pool = { geminiKey: [], groqKey: [], openrouterKey: [], cohereKey: [], huggingfaceKey: [] };
  const lines = String(rawText ?? "").replace(/\r\n?/g, "\n").split("\n");
  for (const line of lines) {
    const text = line.trim();
    if (!text || text.startsWith("#") || text.startsWith("//")) continue;
    let provider = "";
    let value = text;
    const match = text.match(/^([A-Za-zА-Яа-я ]{2,20})\s*[:=]\s*(.+)$/);
    if (match) {
      const alias = KEY_PROVIDER_ALIASES[match[1].trim().toLowerCase()];
      if (alias) { provider = alias; value = match[2].trim(); }
    }
    if (!provider) {
      const words = value.split(/\s+/);
      if (words.length > 1 && KEY_PROVIDER_ALIASES[words[0].toLowerCase()]) {
        provider = KEY_PROVIDER_ALIASES[words[0].toLowerCase()];
        value = words.slice(1).join(" ").trim();
      }
    }
    for (const key of parseKeyList(value)) {
      const target = provider || guessKeyProvider(key);
      if (!target) continue;
      if (!pool[target].includes(key)) pool[target].push(key);
    }
  }
  return normalizeKeys({
    geminiKey: pool.geminiKey.join("\n"),
    groqKey: pool.groqKey.join("\n"),
    openrouterKey: pool.openrouterKey.join("\n"),
    cohereKey: pool.cohereKey.join("\n"),
    huggingfaceKey: pool.huggingfaceKey.join("\n")
  });
}

export function mergeApiKeys(current, incoming) {
  const base = normalizeKeys(current);
  const add = normalizeKeys(incoming);
  const merged = {};
  for (const field of AI_KEY_FIELDS) merged[field] = [...new Set([...parseKeyList(base[field]), ...parseKeyList(add[field])])].join("\n");
  for (const field of ["customBaseUrl", "customApiKey", "customModel"]) merged[field] = add[field] || base[field];
  return normalizeKeys(merged);
}

export function apiKeysTemplate() {
  return [
    "# MONOLITH — ключи нейросетей",
    "# По одному ключу на строку. Префикс провайдера можно не писать: он определяется по виду ключа.",
    "# Строки, начинающиеся с #, игнорируются.",
    "GEMINI=AIzaSy...ваш_ключ_Google_AI_Studio",
    "GROQ=gsk_...ваш_ключ_Groq",
    "OPENROUTER=sk-or-v1-...ваш_ключ_OpenRouter",
    "COHERE=...ваш_ключ_Cohere",
    "HUGGINGFACE=hf_...ваш_ключ_Hugging_Face",
    ""
  ].join("\n");
}

/* Роутер: какую модель взять под задачу, если известны доступные ключи. */
const SPEED_SLOT = Object.freeze({ fast: "geminiLite", balanced: "geminiMain", deep: "geminiDeep" });

/* v5.2 (DEV-06): устаревшая таблица AI_MODEL_ROUTES / selectAiModel (llama-3.3-70b-versatile, gemini-2.5-*,
   gemini-2.5-flash-preview-tts) удалена: она нигде не использовалась в приложении, только в тестах.
   Актуальные идентификаторы живут в DEFAULT_MODELS и TTS_MODELS. */

/* ---------------- блоки главы ---------------- */
const wordCount = text => (String(text || "").match(/\S+/g) || []).length;

/* Детерминированные блоки: зависят только от структуры главы (chapter_header пропускается). */
export function buildChapterBlocks(chunks, { maxChunks = BLOCK_MAX_CHUNKS, maxWords = BLOCK_MAX_WORDS } = {}) {
  const blocks = [];
  let current = null;
  (Array.isArray(chunks) ? chunks : []).forEach((chunk, ci) => {
    if (!chunk || chunk.type === "chapter_header") return;
    const w = wordCount(chunk.text);
    if (current && (current.items.length >= maxChunks || (current.words + w > maxWords && current.items.length))) {
      blocks.push(current); current = null;
    }
    if (!current) current = { index: blocks.length, items: [], words: 0 };
    current.items.push({ ci, id: chunk.id, chunk });
    current.words += w;
  });
  if (current) blocks.push(current);
  return blocks.map((b, i) => ({ ...b, index: i }));
}

export function blockContext(chunks, block, n = CONTEXT_CHUNKS) {
  if (!block?.items?.length) return [];
  const first = block.items[0].ci, out = [];
  for (let i = first - 1; i >= 0 && out.length < n; i--) {
    if (chunks[i] && chunks[i].type !== "chapter_header") out.unshift({ ci: i, id: chunks[i].id, chunk: chunks[i] });
  }
  return out;
}
export function blockContextAfter(chunks, block, n = CONTEXT_AFTER_CHUNKS) {
  if (!block?.items?.length) return [];
  const last = block.items[block.items.length - 1].ci, out = [];
  for (let i = last + 1; i < chunks.length && out.length < n; i++) {
    if (chunks[i] && chunks[i].type !== "chapter_header") out.push({ ci: i, id: chunks[i].id, chunk: chunks[i] });
  }
  return out;
}
/* v1.9: отпечаток текста главы (число чанков + хеш id/текста) — защита кэша при замене текста книги с тем же book_id. */
export function chapterRevision(chapter) {
  const chunks = Array.isArray(chapter?.chunks) ? chapter.chunks : [];
  let h = 2166136261 >>> 0;
  for (const c of chunks) {
    const s = String(c?.id ?? "") + "|" + String(c?.text ?? "") + "|" + String(c?.type ?? "");
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  }
  return `${chunks.length}:${h.toString(36)}`;
}
export function isFreshBlock(rec, revision, chunkIds) {
  if (!rec) return false;
  if (rec.revision) return rec.revision === revision;
  return Array.isArray(rec.notes) && rec.notes.every(n => chunkIds?.has?.(n.chunk_id));
}
export const blockKey = (bookId, chapterId, blockIndex, level) => `${bookId}:${chapterId}:b${blockIndex}:${level}`;
export const phraseKey = (bookId, chapterId, chunkId, level, lang) => `${bookId}:${chapterId}:${chunkId}:${level}:${lang}`;

export function blockIndexForChunk(blocks, ci) {
  for (const b of blocks) if (b.items.some(it => it.ci === ci)) return b.index;
  let best = -1;
  for (const b of blocks) if (b.items[0].ci <= ci) best = b.index;
  return Math.max(0, best);
}

/* ---------------- промпт ---------------- */
export const LEVEL_PROFILES = Object.freeze({
  A1: "CATCH: SVO word order; be / have got / there is; Present Simple vs Present Continuous; basic Past Simple; can; basic articles a/an/the and prepositions of time/place; high-frequency everyday collocations (make breakfast, do homework); literal phrasal verbs (sit down, come in); basic contractions and sentence punctuation. IGNORE: rare idioms and literary syntax.",
  A2: "CATCH: Past Continuous vs Past Simple; will vs going to; introductory Present Perfect (ever/never/just/yet); comparatives and superlatives; must / have to / should; countable and uncountable nouns; easily confused core verbs (say/tell, borrow/lend); frequent everyday phrasal verbs (look for, find out, turn off); possessive apostrophe (Tom's vs friends'); basic connectors (because, so, although). IGNORE: A1 basics.",
  B1: "CATCH: Present Perfect vs Past Simple/Continuous; Past Perfect; Conditionals 0/1/2; core Passive; Reported Speech; used to; Gerund vs Infinitive (stop doing/to do); relative clauses; common verb-noun collocations (make a decision, take advantage); frequent figurative phrasal verbs (give up, run out of, put up with); commas in introductory clauses and direct speech quotes; discourse connectors (however, in fact, by the way). IGNORE: A1–A2 basics.",
  B2: "CATCH: Past modals (must have / should have / can't have); 3rd and Mixed Conditionals; passive with modals/reporting (is said to); wish / if only / would rather; participle clauses; precise academic and book collocations and preposition patterns; idiomatic phrasal verbs (come off as, make do with, stumble upon); meaning-changing punctuation (restrictive vs non-restrictive commas, colon vs semicolon, em-dash); discourse markers (whereas, nonetheless, mind you, sentence-final though); register contrasts and false friends. IGNORE: B1 and below.",
  C1: "CATCH: negative inversion (Rarely have…, Not only…); cleft sentences (What strikes me is…); formal conditionals (Were they to…, Had it not been for…); subjunctive; ellipsis and substitution (does so); hedging (tend to, arguably, is liable to, may well); fine synonym distinctions; rare idioms and figurative senses of common words (settle, charge, mean, fabric); semicolon for contrast and rhetorical dash; pragmatics, indirect politeness, irony and register shifts. IGNORE: standard B2 grammar and everyday idioms.",
  C2: "CATCH: authorial syntax; fronting; complex appositions; historic present and distancing past; archaisms and dialect/literary lexis; wordplay, puns and double irony; literary allusions; stylistic punctuation (ironic quotes, rhythmic pacing); deep implicature (what is left unsaid); British understatement and subtle cultural realia. IGNORE: anything a fluent C1 reader processes effortlessly."
});
export const CATEGORY_RULES = [
  "TWO SPECIAL CATEGORIES — hunt for them actively at every level:",
  "type=\"culture\" (editor's cultural footnote): British everyday, education, legal and cultural realia, brands and places (Waitrose, cattle grid, A-levels, car-boot sale, pub quiz, Guy Fawkes, parish council…), puns and hidden references when the context does not explain them. Explain in 2–3 lively sentences (up to ~340 characters), no encyclopedic filler.",
  "type=\"false_friend\" (figurative meaning / false friends): familiar-looking words used in a rare, idiomatic or deceptive sense (actually, eventually, pretty, mean, settle, charge, sympathetic, accurate, fabric, trivial…) where a literal translation would distort the scene. Say what the word means HERE and what it does NOT mean."
].join("\n");

/* v1.8: «полуучебник» — живые фишки английского вместо дубля словаря. */
export const TEXTBOOK_RULES = [
  "ROLE: you are a perceptive native-speaker teacher reading this book with the learner. The built-in dictionary already covers single-word translations, so you add what a dictionary cannot.",
  "WHAT TO LOOK FOR (only at or above the learner level):",
  "1) Non-obvious phrasal verbs, idioms and fixed collocations whose meaning is not the sum of the words (stumble upon, come off as, make do with).",
  "2) collocation — stable word partnerships and governed prepositions that matter for natural English and IELTS (make a decision, take advantage of, depend on, a heavy responsibility). Give the whole pattern, not a lone synonym.",
  "3) Living spoken and written grammar in action: discourse markers (\"now that's usually the hard part\", sentence-final \"though\"), ellipsis, inversion, modal shades (must have / would rather), subtle tense choice.",
  "4) punctuation — ONLY meaningful or stylistic punctuation: commas that change meaning (restrictive vs non-restrictive), semicolon vs colon, rhetorical dashes, British quotation marks. NEVER spend a note on an ordinary full stop or basic capitalisation.",
  "5) Tone, irony, British understatement, wordplay and the hidden subtext of dialogue.",
  "6) Translator's false friends and unexpected contextual meanings of familiar words (actually, eventually, pretty, mean).",
  "7) Cultural and everyday realia (Waitrose, cattle grid and the like).",
  "8) A practical speech frame: pattern.template plus 1–2 FRESH everyday examples (pattern.examples_en) that are NOT taken from the book and that the learner can reuse in speech and IELTS.",
  "ANTI-NOISE: NEVER spend a note on the literal translation of a single word (the tap-to-translate dictionary does that) and NEVER on basic school grammar below the learner level. Skip anything the learner would understand without effort.",
  "PRIORITY SCALE (honest, 5–9; do not output notes below 5):",
  "9 = a critical meaning trap, false friend or idiom that changes the scene (usually only 0–1 per block).",
  "7–8 = the main useful constructions of this level: key grammar shades, strong collocations and speech frames.",
  "5–6 = subtle details and meaningful punctuation; useful polish, never filler.",
  "Use the full scale so the reader's density slider (5–9) works on top of one cached result."
].join("\n");

export function buildSystemPrompt({ level = "B2", explainLang = "ru", ignored = [], mode = "block" } = {}) {
  const ru = explainLang !== "en";
  const tags = ignored.slice(-PROMPT_IGNORED);
  return [
    "You are an English tutor annotating an audiobook for a learner. Return ONLY one JSON object, no prose, no markdown.",
    `Learner level: ${level}. ${LEVEL_PROFILES[level] || LEVEL_PROFILES.B2}`,
    TEXTBOOK_RULES,
    mode === "block"
      ? `Find at most ${MAX_NOTES_PER_BLOCK} genuinely valuable items for this level in the TARGET BLOCK chunks. If there is nothing worthwhile, return {"notes": []}. Never invent items to fill space. Chunks under CONTEXT BEFORE and CONTEXT AFTER are only context for dialogue, jokes and references that cross block borders; every chunk_id in the output MUST be a chunk id from the TARGET BLOCK.`
      : "Analyse the single TARGET chunk in depth and return exactly one note in {\"notes\":[...]}. Always include contrast, xray when the sentence is longer than 18 words, simplify_en and pattern when a reusable frame exists. Dig into subtext, register and what a native speaker would feel here.",
    (mode === "block" ? "BREVITY (background mode): hook ≤ 90 characters, explanation ≤ 220 characters (type=culture may use up to 340 characters), contrast ≤ 140 characters. No filler: exact quote → what it does in this line → what not to confuse it with → a short frame. Full X-ray, simplify and extended examples are only for the on-demand deep dive." : ""),
    "QUOTE RULE: quote MUST be a verbatim, continuous substring of the TARGET chunk text — copy it character by character; never paraphrase, never join words from different chunks, never repair punctuation or spelling.",
    "Note schema: {chunk_id, quote (verbatim continuous substring of the chunk), type (grammar|collocation|idiom|punctuation|tone|culture|false_friend), pattern_tag (snake_case id of the construction), priority (5..9 per the scale above), tone_tag? (one or two words), hook (short catchy title), explanation, contrast? (how a different wording would change meaning/tone), simplify_en? (A2/B1 paraphrase), xray?: {core, modifiers: []} (only for sentences longer than 18 words), pattern?: {template, examples_en: [2 fresh examples that are NOT from the book: 1 natural spoken + 1 neutral/academic usable in IELTS]}, register_tag? (academic|neutral|spoken|literary|slang — the register of the quoted item itself; use literary for archaic or bookish wording and slang for informal slang, so the learner does not carry them into IELTS Writing)}.",
    ru
      ? "LANGUAGE: simplify_en, pattern.template and pattern.examples_en MUST be in English. hook, explanation, contrast and tone_tag MUST be in Russian."
      : "LANGUAGE: write every field in English (learner is C1–C2).",
    CATEGORY_RULES,
    tags.length ? `DO NOT explain these already mastered constructions (pattern_tag): ${tags.join(", ")}.` : ""
  ].filter(Boolean).join("\n");
}

const fmtChunk = it => `[${it.id}] (${it.chunk.speaker || "NARRATOR"}): ${it.chunk.text}`;

export function buildBlockUserPrompt(chunks, block) {
  const before = blockContext(chunks, block), after = blockContextAfter(chunks, block);
  const parts = [];
  if (before.length) parts.push("CONTEXT BEFORE — DO NOT ANNOTATE:", ...before.map(fmtChunk), "");
  parts.push("TARGET BLOCK — ANNOTATE ONLY THESE CHUNK IDs:", ...block.items.map(fmtChunk), "");
  if (after.length) parts.push("CONTEXT AFTER — DO NOT ANNOTATE:", ...after.map(fmtChunk), "");
  parts.push("Return JSON: {\"notes\": [...]}");
  return parts.join("\n");
}

export function buildPhraseUserPrompt(chunks, ci, tappedWord = "") {
  const lo = Math.max(0, ci - 2), hi = Math.min(chunks.length - 1, ci + 2);
  const mk = i => ({ id: chunks[i].id, chunk: chunks[i] });
  const parts = ["CONTEXT ONLY — DO NOT ANNOTATE:"];
  for (let i = lo; i <= hi; i++) if (i !== ci && chunks[i].type !== "chapter_header") parts.push(fmtChunk(mk(i)));
  parts.push("", "TARGET CHUNK:", fmtChunk(mk(ci)));
  if (tappedWord) parts.push("", `The reader tapped the word: ${tappedWord}`);
  parts.push("", "Return JSON: {\"notes\": [one note]}");
  return parts.join("\n");
}

/* ---------------- парсер ---------------- */
export class AiParseError extends Error {}

/* v5.80: похоже ли на начало JSON (а не на фигурную скобку в обычной фразе). */
const JSON_OPENING_RE = /^(?:\{\s*(?:"|\}|$)|\[\s*(?:[\[{"\]\-\d]|true\b|false\b|null\b|$))/;
/* v5.80: лишняя запятая перед } или ] — единственный дефект, который чинится
   без потери данных. Строки не трогаем. */
function stripTrailingCommas(json) {
  let out = "", inStr = false, esc = false;
  for (let i = 0; i < json.length; i++) {
    const c = json[i];
    if (inStr) { out += c; if (esc) esc = false; else if (c === "\\") esc = true; else if (c === "\"") inStr = false; continue; }
    if (c === "\"") inStr = true;
    else if (c === ",") {
      let j = i + 1;
      while (j < json.length && /\s/.test(json[j])) j++;
      if (json[j] === "}" || json[j] === "]") continue;
    }
    out += c;
  }
  return out;
}
/* Конец сбалансированной конструкции, начатой в start, или -1, если ответ оборван. */
function jsonEndIndex(src, start) {
  const stack = [];
  let inStr = false, esc = false;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === "\"") inStr = false; continue; }
    if (c === "\"") inStr = true;
    else if (c === "{") stack.push("}");
    else if (c === "[") stack.push("]");
    else if (c === "}" || c === "]") {
      if (stack.pop() !== c) return i;
      if (!stack.length) return i;
    }
  }
  return -1;
}
const parsesAsJson = text => { try { JSON.parse(text); return true; } catch { return false; } };

/* v5.80 (P1-1): корневой объект либо читается целиком, либо ответ считается
   испорченным. Вложенный объект из оборванного или битого корня не берём. */
export function extractJsonText(text) {
  const src = String(text ?? "").replace(/^\uFEFF/, "").trim();
  if (parsesAsJson(src)) return src;
  const fence = src.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence && parsesAsJson(fence[1].trim())) return fence[1].trim();
  let from = 0;
  while (from < src.length) {
    const offset = src.slice(from).search(/[\[{]/);
    if (offset < 0) break;
    const start = from + offset;
    const looksJson = JSON_OPENING_RE.test(src.slice(start));
    const end = jsonEndIndex(src, start);
    if (end < 0) {
      if (looksJson) break;
      from = start + 1;
      continue;
    }
    const cand = src.slice(start, end + 1);
    if (parsesAsJson(cand)) return cand;
    if (looksJson) {
      const repaired = stripTrailingCommas(cand);
      if (parsesAsJson(repaired)) return repaired;
      break;
    }
    from = end + 1;
  }
  throw new AiParseError("В ответе нет валидного JSON.");
}

/* v5.80: модель упёрлась в лимит длины — у каждого провайдера своё имя признака. */
export function isTruncatedResponse(link, data) {
  if (link?.provider === "gemini") return data?.candidates?.[0]?.finishReason === "MAX_TOKENS";
  if (link?.provider === "cohere") return data?.finish_reason === "MAX_TOKENS";
  return data?.choices?.[0]?.finish_reason === "length";
}
/* Оборванный JSON — повод перейти к следующей модели, а не вернуть обрезок. */
export function isClippedJson(text) {
  const body = stripThinkingOutput(text).replace(/^```(?:json)?\s*/i, "");
  if (!JSON_OPENING_RE.test(body)) return false;
  const end = jsonEndIndex(body, 0);
  return end < 0 || !parsesAsJson(stripTrailingCommas(body.slice(0, end + 1)));
}

/* v5.21: строгий JSON карты лояльности. Никаких лишних полей и HTML. */
export function normalizeLoyaltyFormat(value, number = "") {
  const raw = String(value || "").trim().toLowerCase().replace(/[-_\s]/g, "");
  if (["ean13", "ean-13", "ean 13"].includes(String(value || "").trim().toLowerCase())) return "ean13";
  if (raw === "ean13") return "ean13";
  if (raw === "ean8") return "ean8";
  if (raw === "code128") return "code128";
  if (raw === "qr" || raw === "qrcode") return "qr";
  if (raw === "text") return "text";
  const digits = String(number || "").replace(/\D/g, "");
  if (digits.length === 13) return "ean13";
  if (digits.length === 8) return "ean8";
  return "code128";
}

export function parseLoyaltyCardJson(raw, { localBarcode = null } = {}) {
  let data = raw;
  if (typeof raw === "string") {
    const text = raw.replace(/^\s*```(?:json)?/i, "").replace(/```\s*$/i, "").trim();
    const start = text.indexOf("{"), end = text.lastIndexOf("}");
    if (start < 0 || end <= start) data = null;
    else { try { data = JSON.parse(text.slice(start, end + 1)); } catch { data = null; } }
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) data = {};
  const localValue = String(localBarcode?.rawValue || localBarcode?.number || "").replace(/\s+/g, "");
  const localFormat = localBarcode ? normalizeLoyaltyFormat(localBarcode.format, localValue) : "";
  let number = String(data.number ?? data.code ?? "").replace(/\s+/g, "").slice(0, 80);
  /* v5.61: локальный декодер читает настоящий код, а зрение иногда дописывает
     лишнюю цифру. Поэтому номер от BarcodeDetector побеждает всегда, а Vision
     уточняет только магазин, владельца, цвет, срок и заполняет номер, если
     локального значения не было вовсе. */
  if (localValue) number = localValue;
  if (!number) number = localValue;
  const name = String(data.name ?? data.store ?? data.title ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (!name && !number) return null;
  const hex = value => {
    const match = String(value || "").trim().match(/^#?([0-9a-f]{6})$/i);
    return match ? `#${match[1].toLowerCase()}` : "";
  };
  const expiresRaw = String(data.expires || "").trim();
  const expires = /^\d{4}-\d{2}-\d{2}$/.test(expiresRaw) && !Number.isNaN(new Date(`${expiresRaw}T00:00:00`).getTime()) ? expiresRaw : "";
  return {
    name: name || "Скидочная карта",
    number,
    format: localFormat || normalizeLoyaltyFormat(data.format, number) || "code128",
    expires,
    color: hex(data.color) || "#4d5565",
    accentColor: hex(data.accentColor) || "#d8b46a",
    note: String(data.note || "").replace(/\s+/g, " ").trim().slice(0, 160)
  };
}

function loyaltyStatus(onStatus, phase, message) {
  const detail = { phase, message, kind: "loyalty-card" };
  try { onStatus?.(detail); } catch { /* статус не ломает распознавание */ }
  try { document.dispatchEvent(new CustomEvent("ear:aistatus", { detail })); } catch { /* DOM недоступен */ }
}

/* Фото/скриншот → точный JSON. Локальный BarcodeDetector уже мог дать rawValue;
   Gemini получает inlineData и обязан вернуть только JSON карты.
   v5.85 (P0-3): фото уходит в сеть только после согласия на ИИ. */
export const LOYALTY_OCR_TIMEOUT_MS = 20000;
export async function recognizeLoyaltyCardFromImage({
  base64, mimeType = "image/jpeg", localBarcode = null, onStatus = null, fetchImpl = globalThis.fetch,
  ensureConsent = globalThis.earApp?.aiTutor?.ensureConsent, timeoutMs = LOYALTY_OCR_TIMEOUT_MS
} = {}) {
  const localFallback = localBarcode ? parseLoyaltyCardJson({ name: "", number: localBarcode.rawValue || "", format: localBarcode.format, note: "Локальный штрихкод" }, { localBarcode }) : null;
  const source = String(base64 || "").replace(/^data:[^;]+;base64,/, "").trim();
  if (!source) { loyaltyStatus(onStatus, "fail", "Нет изображения карты"); return { data: localFallback, source: "local", error: true }; }
  let gemini = [];
  try { gemini = parseKeyList(loadKeys().geminiKey); } catch { gemini = []; }
  if (!gemini.length || typeof fetchImpl !== "function") {
    loyaltyStatus(onStatus, "done", localFallback ? "Штрихкод распознан на устройстве" : "Добавьте ключ Gemini или введите номер");
    return { data: localFallback, source: "local", error: !localFallback };
  }
  let consented = false;
  try { consented = typeof ensureConsent === "function" && (await ensureConsent()) === true; }
  catch { consented = false; }
  if (!consented) {
    loyaltyStatus(onStatus, "fail", "Фото не отправлено: нет согласия на ИИ");
    return { ok: false, consentDeclined: true, data: localFallback, source: "local", error: true };
  }
  const prompt = `Ты распознаёшь ТОЛЬКО карту лояльности (скидочную карту магазина) по фото. Верни СТРОГО один JSON без markdown:
{"name":"Store/Brand Name","number":"digits/code","format":"EAN13|EAN8|CODE128|QR|TEXT","expires":"YYYY-MM-DD or empty","color":"#hex brand primary","accentColor":"#hex brand secondary","note":"tier/short note"}
Если на фото банковская или платёжная карта (номер карты, CVV/CVC, срок действия банка), паспорт, удостоверение личности, водительские права или другой государственный документ — ничего с него не переписывай и верни ровно {"number":""}.
Номер переписывай только если он виден целиком: никогда не дописывай и не угадывай недостающие цифры, в сомнении верни пустую строку. format — самый вероятный тип кода.`;
  const requestBody = minimalThinking => JSON.stringify({
    contents: [{ role: "user", parts: [{ text: prompt }, { inlineData: { mimeType: String(mimeType || "image/jpeg"), data: source } }] }],
    generationConfig: { temperature: 0.1, responseMimeType: "application/json", maxOutputTokens: 1024, ...(minimalThinking ? { thinkingConfig: { thinkingLevel: "minimal" } } : {}) }
  });
  loyaltyStatus(onStatus, "start", "Распознаю карту по фото…");
  for (const model of ["gemini-3-flash-preview", "gemini-3.5-flash-lite"]) {
    for (const minimalThinking of [true, false]) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": gemini[0] },
          body: requestBody(minimalThinking),
          signal: controller.signal
        });
        /* Модель не знает thinkingLevel — повторяем без него. */
        if (response.status === 400 && minimalThinking) continue;
        if (!response.ok) break;
        const payload = await response.json();
        const text = (payload?.candidates?.[0]?.content?.parts || []).map(part => part?.text || "").join("\n");
        let answer = null;
        try { answer = JSON.parse(extractJsonText(text)); } catch { answer = null; }
        if (answer && answer.number === "" && !answer.name) {
          /* Отказ (банковская карта, документ) окончателен: вторую модель не спрашиваем. */
          loyaltyStatus(onStatus, "fail", "Это не похоже на карту лояльности — введите номер вручную");
          return { data: localFallback, source: "local", error: !localFallback, refused: true };
        }
        const data = parseLoyaltyCardJson(text, { localBarcode });
        if (!data) break;
        loyaltyStatus(onStatus, "done", "Карта распознана");
        return { data, source: "gemini", model };
      } catch { break; /* пробуем следующую модель */ }
      finally { clearTimeout(timer); }
    }
  }
  loyaltyStatus(onStatus, "fail", "ИИ не распознал — можно поправить вручную");
  return { data: localFallback, source: "local", error: true };
}

export function sanitizeNote(raw, allowedIds = null) {
  if (!isObj(raw)) return null;
  const chunk_id = str(raw.chunk_id, 80);
  if (!chunk_id || (allowedIds && !allowedIds.has(chunk_id))) return null;
  const type = str(raw.type, 20).toLowerCase();
  const hook = str(raw.hook, 140), explanation = str(raw.explanation, 900);
  const pattern_tag = normalizeTag(raw.pattern_tag);
  const prio = Math.round(Number(raw.priority));
  if (!NOTE_TYPES.includes(type) || !hook || !explanation || !pattern_tag || !Number.isFinite(prio)) return null;
  const note = { chunk_id, quote: str(raw.quote, 240), type, pattern_tag, priority: Math.min(10, Math.max(1, prio)), hook, explanation };
  const reg = str(raw.register_tag, 20).toLowerCase();
  if (REGISTER_TAGS.includes(reg)) note.register_tag = reg;
  const tone = str(raw.tone_tag, 60), contrast = str(raw.contrast, 500), simplify = str(raw.simplify_en, 300);
  if (tone) note.tone_tag = tone;
  if (contrast) note.contrast = contrast;
  if (simplify) note.simplify_en = simplify;
  if (isObj(raw.xray) && str(raw.xray.core, 240)) {
    note.xray = { core: str(raw.xray.core, 240),
      modifiers: (Array.isArray(raw.xray.modifiers) ? raw.xray.modifiers : []).map(m => str(m, 160)).filter(Boolean).slice(0, 6) };
  }
  if (isObj(raw.pattern) && str(raw.pattern.template, 140)) {
    const examples = (Array.isArray(raw.pattern.examples_en) ? raw.pattern.examples_en : []).map(e => str(e, 200)).filter(Boolean).slice(0, 3);
    note.pattern = { template: str(raw.pattern.template, 140), examples_en: examples };
  }
  return note;
}

export function parseAiJson(text, { allowedIds = null, max = MAX_NOTES_PER_BLOCK, chunkTexts = null } = {}) {
  const data = JSON.parse(extractJsonText(text));
  let list;
  if (Array.isArray(data)) list = data;
  else if (isObj(data) && Array.isArray(data.notes)) list = data.notes;
  else if (isObj(data) && isObj(data.note)) list = [data.note];
  else throw new AiParseError("В JSON нет поля notes.");
  const out = [];
  for (const raw of list) { const n = sanitizeNote(raw, allowedIds); if (n && (!chunkTexts || !chunkTexts.has(n.chunk_id) || quoteInChunk(n.quote, chunkTexts.get(n.chunk_id)))) out.push(n); }
  return out.sort((a, b) => b.priority - a.priority).slice(0, max);
}

/* ---------------- фильтрация (без сети) ---------------- */
export function filterNotes(notes, minPriority, ignored) {
  const skip = new Set(ignored || []);
  return (notes || []).filter(n => n.priority >= minPriority && !skip.has(n.pattern_tag));
}

export function shouldSleep({ readingMode, enabled, nightHide, view, hasKeys, online, nightPeek = false, paused = false }) {
  return paused || readingMode === "listen" || !enabled || nightHide || view !== "reader" || nightPeek || !hasKeys || !online;
}
export function markersVisible({ readingMode, enabled, nightHide, nightPeek = false }) {
  return Boolean(enabled) && !nightHide && readingMode !== "listen" && !nightPeek;
}

/* ---------------- провайдеры ---------------- */
export class AiError extends Error {
  constructor(message, status = 0, link = "") { super(message); this.status = status; this.link = link; }
}

export const COOLDOWN_STORAGE_KEY = "ear_ai_cooldowns_v1";
export function parseRetryAfter(value, now = Date.now()) {
  if (value === null || value === undefined || value === "") return 0;
  const text = String(value).trim();
  if (/^\d+(?:\.\d+)?$/.test(text)) { const sec = Number.parseFloat(text); return Number.isFinite(sec) && sec > 0 ? Math.round(sec * 1000) : 0; }
  const when = Date.parse(text);
  return Number.isFinite(when) && when > now ? when - now : 0;
}
/* Ближайшая полночь America/Los_Angeles (00:00 PT) в мс epoch; fallback — 08:00 UTC (PST). */
export function nextPacificMidnight(now = Date.now()) {
  try {
    const fmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hourCycle: "h23", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    const parts = Object.fromEntries(fmt.formatToParts(new Date(now)).map(p => [p.type, p.value]));
    const elapsed = (((Number(parts.hour) % 24) * 60 + Number(parts.minute)) * 60 + Number(parts.second)) * 1000 + (((now % 1000) + 1000) % 1000);
    if (Number.isFinite(elapsed)) return now + (86400000 - elapsed);
  } catch { /* ниже — запасной расчёт */ }
  const d = new Date(now); d.setUTCHours(8, 0, 0, 0);
  if (d.getTime() <= now) d.setUTCDate(d.getUTCDate() + 1);
  return d.getTime();
}
export function classify429(detail = "", retryAfter = null, now = Date.now(), provider = "gemini") {
  const text = String(detail || "").toLowerCase();
  const minuteHint = /per\s*minute|perminute|rpm|requests per min|tokens per min|\btpm\b/.test(text);
  const daily = /per\s*day|perday|daily|requests_per_day|generaterequestsperday|\brpd\b|limit:\s*0/.test(text);
  const ra = parseRetryAfter(retryAfter, now), DAYMS = 24 * 3600000;
  if (daily && !minuteHint) {
    let reset;
    if (provider === "gemini") reset = nextPacificMidnight(now) + 5000 - now;
    else { const d = new Date(now); d.setHours(24, 0, 5, 0); reset = d.getTime() - now; }
    const ms = Math.min(DAYMS, Math.max(30000, reset, ra));
    return { kind: "daily", ms, label: "Дневная квота исчерпана" };
  }
  if (minuteHint) {
    const ms = ra > 0 && ra <= 3600000 ? ra : (60 + Math.floor(Math.random() * 31)) * 1000;
    return { kind: "minute", ms: Math.max(ms, 1000), label: "Минутный лимит" };
  }
  /* Неоднозначный 429 (в т.ч. просто слово quota): короткая консервативная пауза 90–120 с. */
  const ms = ra > 0 && ra <= 3600000 ? ra : (90 + Math.floor(Math.random() * 31)) * 1000;
  return { kind: "minute", ms: Math.max(ms, 1000), label: "Лимит запросов (пауза)" };
}
export function loadCooldowns(storage = globalThis.localStorage, now = Date.now()) {
  const out = new Map(), kinds = new Map();
  try {
    const data = JSON.parse(storage?.getItem(COOLDOWN_STORAGE_KEY) || "{}");
    for (const [k, v] of Object.entries(data || {})) if (/^[a-zA-Z]+:[\w-]+(?::[\w-]+)*$/.test(k) && Number.isFinite(v?.until) && v.until > now) { out.set(k, v.until); kinds.set(k, String(v.kind || "")); }
  } catch { /* повреждённое хранилище игнорируем */ }
  return { out, kinds };
}
export const LINK_ORDER_FAST = Object.freeze(["gemini", "groq", "cohere", "openrouter", "huggingface", "custom", "geminiLite"]);
export const LINK_ORDER_DEEP = Object.freeze(["geminiDeep", "gemini", "groq", "cohere", "openrouter", "huggingface", "custom", "geminiLite"]);
export const LINK_ORDER = LINK_ORDER_FAST;
export const linkOrderFor = profile => (profile === "deep" ? LINK_ORDER_DEEP : LINK_ORDER_FAST);
/* v3.3: две явные скорости разбора. «Быстро» — Groq / Flash-Lite первыми; «Качественно» — Deep → Main. */
export const LINK_ORDER_SPEED_FAST = Object.freeze(["groq", "geminiLite", "gemini", "cohere", "openrouter", "huggingface", "custom"]);
export const speedLinkOrder = speed => (speed === "fast" ? LINK_ORDER_SPEED_FAST : LINK_ORDER_DEEP);
/* v5.14: пауза 429 относится к паре (ключ, модель), а не ко всему ключу.
   Другая модель того же ключа продолжает работать. */
export function modelCooldownKey(group = "", keyHashValue = "", model = "") {
  const prefix = String(group || "provider").trim();
  return `${prefix}:${String(keyHashValue || "")}:${keyHash(model)}`;
}
export function buildLinks(keys, models) {
  const e = expandKeys(keys), links = [];
  const add = (id, provider, model, list) => list.forEach((key, index) => {
    const hash = keyHash(key);
    const group = id === "geminiLite" || id === "geminiDeep" ? id : provider;
    links.push({ id, provider, model, key, index, keyHash: hash, cooldownKey: modelCooldownKey(group, hash, model) });
  });
  /* geminiDeep: тот же пул ключей, но отдельный cooldownKey; при совпадении модели с geminiMain дубль не создаётся. */
  const deep = String(models.geminiDeep || "").trim();
  if (deep && deep !== String(models.geminiMain || "").trim()) add("geminiDeep", "gemini", deep, e.gemini);
  add("gemini", "gemini", models.geminiMain, e.gemini);
  add("groq", "groq", models.groqMain, e.groq);
  add("openrouter", "openrouter", models.openrouterMain, e.openrouter);
  add("geminiLite", "gemini", models.geminiLite, e.gemini);
  add("cohere", "cohere", tierModelsFor("reasoning",1,"cohere")[0], e.cohere);
  add("huggingface", "huggingface", tierModelsFor("reasoning",1,"huggingface")[0], e.huggingface);
  return links;
}


/* v5.17: трёхуровневый реестр моделей и порядок провайдеров под задачу. */
export const AI_TIER_MODELS = Object.freeze({
  1: Object.freeze({
    gemini: Object.freeze(["gemini-3-flash-preview", "gemini-3.5-flash-lite"]),
    groq: Object.freeze(["openai/gpt-oss-120b", "qwen/qwen3.8-27b"]),
    cohere: Object.freeze(["command-a-plus-05-2026", "command-a-reasoning-08-2025", "command-a-03-2025"]),
    openrouter: Object.freeze(["openrouter/free"]),
    huggingface: Object.freeze(["Qwen/Qwen3-32B", "meta-llama/Llama-3.3-70B-Instruct", "Qwen/Qwen2.5-72B-Instruct", "openai/gpt-oss-120b"]),
    custom: Object.freeze([])
  }),
  2: Object.freeze({
    gemini: Object.freeze(["gemini-3.5-flash-lite", "gemini-4-hydrogen", "gemini-2.5-flash-lite", "gemma-3-27b-it"]),
    groq: Object.freeze(["openai/gpt-oss-20b"]),
    cohere: Object.freeze(["command-r-plus-08-2024", "command-r-08-2024"]),
    openrouter: Object.freeze([]),
    huggingface: Object.freeze(["Qwen/Qwen2.5-72B-Instruct", "meta-llama/Llama-3.3-70B-Instruct"]),
    custom: Object.freeze([])
  }),
  3: Object.freeze({
    gemini: Object.freeze(["gemini-2.5-flash-lite", "gemma-3-27b-it"]),
    groq: Object.freeze(["openai/gpt-oss-20b"]),
    cohere: Object.freeze(["command-r7b-12-2024"]),
    openrouter: Object.freeze(["openrouter/free"]),
    huggingface: Object.freeze(["Qwen/Qwen2.5-7B-Instruct"]),
    custom: Object.freeze([])
  })
});
export const AI_TIER_PROVIDER_ORDER = Object.freeze({
  reasoning: Object.freeze(["gemini", "groq", "cohere", "openrouter", "huggingface", "custom"]),
  translate: Object.freeze(["cohere", "gemini", "groq", "openrouter", "huggingface", "custom"]),
  /* v5.43 (AUDIT-W3): быстрые провайдеры идут первыми — короткий ответ не ждёт Gemini. */
  fast: Object.freeze(["groq", "gemini", "cohere", "openrouter", "huggingface", "custom"]),
  search: Object.freeze(["gemini", "groq", "cohere", "openrouter", "huggingface", "custom"])
});
const AI_TRANSLATE_COHERE_TIER1 = Object.freeze(["command-a-translate-08-2025", "command-a-plus-05-2026"]);
/* v5.19: новости идут отдельными профилями. JSON-кураторство никогда не берёт
   plain-text translate-модель и 7B-модели: они либо не отдают JSON, либо
   перемешивают русский с английским и CJK. */
export const NEWS_JSON_PROVIDER_ORDER = Object.freeze(["groq", "gemini", "cohere", "openrouter"]);
export const NEWS_JSON_TIER1 = Object.freeze({
  gemini: Object.freeze(["gemini-3-flash-preview", "gemini-2.5-flash-lite", "gemini-3.8-flash", "gemini-3.6-flash"]),
  groq: Object.freeze(["openai/gpt-oss-120b"]),
  cohere: Object.freeze(["command-a-plus-05-2026", "command-a-03-2025"]),
  openrouter: Object.freeze(["openrouter/free"])
});
export const NEWS_JSON_TIER2 = Object.freeze([
  Object.freeze({ provider: "gemini", model: "gemini-3.5-flash-lite" }),
  Object.freeze({ provider: "gemini", model: "gemini-2.5-flash-lite" }),
  Object.freeze({ provider: "cohere", model: "command-r-plus-08-2024" }),
  Object.freeze({ provider: "cohere", model: "command-r-08-2024" }),
  Object.freeze({ provider: "groq", model: "qwen/qwen3.8-27b" }),
  Object.freeze({ provider: "groq", model: "openai/gpt-oss-20b" })
]);
/* v5.33: быстрый профиль новостей — сначала Groq GPT-OSS 120B, затем Gemini 3.x
   с thinkingBudget 0, Cohere A+ и быстрые :free модели OpenRouter. Медленные
   reasoning-модели и 7B сюда не попадают никогда. */
export const NEWS_FAST_PROVIDER_ORDER = Object.freeze(["groq", "gemini", "cohere", "openrouter"]);
export const NEWS_TRANSLATE_MODELS = Object.freeze([
  Object.freeze({ provider: "gemini", model: "gemini-3-flash-preview" }),
  Object.freeze({ provider: "groq", model: "openai/gpt-oss-120b" }),
  Object.freeze({ provider: "cohere", model: "command-a-plus-05-2026" }),
  Object.freeze({ provider: "cohere", model: "command-a-translate-08-2025" })
]);
/* v5.19: жёсткие потолки новостей — одна застрявшая модель не съедает минуты. */
export const NEWS_ATTEMPT_TIMEOUT_MS = 16000;
/* v5.48: кураторство новостей не может тянуться дольше 22 с на попытку —
   живой лог показывал зависание одного вызова на 118 273 мс. */
export const NEWS_JSON_ATTEMPT_TIMEOUT_MS = 16000;
/* v5.33: быстрый новостной профиль обрывает одну попытку за 13 с и всегда
   отменяет реальный fetch, а не только ждёт ответа. */
export const NEWS_FAST_ATTEMPT_TIMEOUT_MS = 13000;
export const NEWS_FAST_MAX_OUTPUT_TOKENS = 1536;
export function isFastNewsProfile(profile = "") {
  return String(profile || "") === "news_fast";
}
/* v5.33: медленные и «переводящие» модели не годятся для новостного JSON:
   reasoning-варианты думают десятки секунд, 7B путают языки. */
export function isFastNewsModel(provider, model) {
  const id = String(model || "").trim().toLowerCase();
  if (!id) return false;
  if (provider === "custom") return true;
  if (/command-a-reasoning/.test(id)) return false;
  if (/command-a-translate/.test(id)) return false;
  if (/deepseek[-_/.]?r1/.test(id)) return false;
  if (/(?:^|[\/_\-.])reasoning(?:$|[\/_\-.:])/.test(id) || /-reasoning/.test(id)) return false;
  if (/(?:^|[\/_\-])7b(?:$|[\/_\-.:])/.test(id)) return false;
  return true;
}
export const NEWS_CURATION_MAX_TOKENS = 2400;
export const NEWS_TRANSLATE_MAX_TOKENS = 1200;
export const PAYMENT_SKIP_MS = 60 * 60000;
export const NEWS_BANNED_MODELS = Object.freeze(["command-a-translate-08-2025", "command-r7b-12-2024", "qwen/qwen2.5-7b-instruct"]);
export function isNewsBannedModel(model) {
  const id = String(model || "").trim().toLowerCase();
  if (!id) return false;
  if (NEWS_BANNED_MODELS.includes(id)) return true;
  if (/command-a-translate/.test(id)) return true;
  if (/command-r7b/.test(id)) return true;
  return /(?:^|[/\-_.])qwen2\.5-7b/.test(id);
}
export function tierModelsFor(profile, tier, provider) {
  if (provider === "custom") return [];
  if (profile === "news_json") {
    if (tier === 1) return [...(NEWS_JSON_TIER1[provider] || [])].filter(model => !isNewsBannedModel(model));
    if (tier === 2) return NEWS_JSON_TIER2.filter(row => row.provider === provider).map(row => row.model).filter(model => !isNewsBannedModel(model));
    return [];
  }
  if (profile === "news_fast") {
    if (tier === 1) return [...(NEWS_JSON_TIER1[provider] || [])].filter(model => isFastNewsModel(provider, model));
    if (tier === 2) return NEWS_JSON_TIER2.filter(row => row.provider === provider).map(row => row.model).filter(model => isFastNewsModel(provider, model));
    return [];
  }
  if (profile === "news_translate") {
    if (tier !== 1) return [];
    return NEWS_TRANSLATE_MODELS.filter(row => row.provider === provider).map(row => row.model).filter(model => !isNewsBannedModel(model) || model === "command-a-translate-08-2025");
  }
  if (profile === "translate" && tier === 1 && provider === "cohere") return [...AI_TRANSLATE_COHERE_TIER1];
  return [...(AI_TIER_MODELS[tier]?.[provider] || [])];
}
/* v5.19: профиль запроса к ИИ. Новости получают свои собственные имена,
   остальные задачи — прежние translate/reasoning. */
export function tierProfileFor(profile = "reasoning") {
  const value = String(profile || "reasoning");
  if (value === "translate") return "translate";
  if (value === "news_json") return "news_json";
  if (value === "news_fast") return "news_fast";
  if (value === "news_translate") return "news_translate";
  /* v5.43 (AUDIT-W3): быстрый профиль больше не проваливается в «reasoning». */
  if (value === "fast") return "fast";
  return "reasoning";
}
function pushNewsLinks(links, buckets, tier, provider, model, { allowTranslateModel = false } = {}) {
  if (!model) return;
  if (isNewsBannedModel(model) && !(allowTranslateModel && model === "command-a-translate-08-2025")) return;
  const list = buckets[provider] || [];
  for (let index = 0; index < list.length; index++) {
    const key = list[index], hash = keyHash(key);
    links.push({
      id: provider, provider, model, key, index, keyHash: hash, tier,
      cooldownKey: modelCooldownKey(provider, hash, model), custom: null
    });
  }
}
/* Порядок: все ключи Gemini Flash, затем Flash-Lite, затем Groq 120B, Qwen,
   Cohere A+, OpenRouter; и только после полного провала — Tier 2. */
export function buildNewsCurationLinks(keys) {
  const buckets = expandKeys(keysView(keys)), links = [];
  for (const provider of NEWS_JSON_PROVIDER_ORDER) {
    for (const model of tierModelsFor("news_json", 1, provider)) pushNewsLinks(links, buckets, 1, provider, model);
  }
  for (const row of NEWS_JSON_TIER2) pushNewsLinks(links, buckets, 2, row.provider, row.model);
  return links;
}
/* v5.33: порядок быстрого новостного профиля — Groq, затем Gemini 3.x, Cohere A+
   и быстрые :free модели OpenRouter; Tier 2 идёт после полного Tier 1. */
export function buildNewsFastLinks(keys) {
  const buckets = expandKeys(keysView(keys)), links = [];
  for (const provider of NEWS_FAST_PROVIDER_ORDER) {
    for (const model of tierModelsFor("news_fast", 1, provider)) pushNewsLinks(links, buckets, 1, provider, model);
  }
  const tier2 = [...new Set(NEWS_JSON_TIER2.map(row => row.provider))];
  for (const provider of tier2) {
    for (const model of tierModelsFor("news_fast", 2, provider)) pushNewsLinks(links, buckets, 2, provider, model);
  }
  return links;
}
export function buildNewsTranslateLinks(keys) {
  const buckets = expandKeys(keysView(keys)), links = [];
  for (const row of NEWS_TRANSLATE_MODELS) pushNewsLinks(links, buckets, 1, row.provider, row.model, { allowTranslateModel: true });
  return links;
}
/* v5.86 (P1-11): модель, выбранная в настройках, всегда первая у своего провайдера;
   модели уровней остаются резервом за ней. */
export function userModelsFor(provider, userModels = null, deep = false) {
  const slots = provider === "gemini" ? (deep ? ["geminiDeep", "geminiMain", "geminiLite"] : ["geminiMain", "geminiLite"])
    : provider === "groq" ? ["groqMain"] : provider === "openrouter" ? ["openrouterMain"] : [];
  return [...new Set(slots.map(slot => String(userModels?.[slot] || "").trim()).filter(isTextModelId))];
}
export function buildTieredLinks(keys, { profile = "reasoning", customModel = "", userModels = null, deep = false } = {}) {
  const view = keysView(keys), e = expandKeys(view), links = [];
  const order = AI_TIER_PROVIDER_ORDER[profile] || AI_TIER_PROVIDER_ORDER.reasoning;
  const customReady = customAiReady(view);
  for (const tier of [1, 2, 3]) {
    for (const provider of order) {
      const list = provider === "custom" ? (tier === 1 && customReady ? [view.customApiKey] : []) : (e[provider] || []);
      if (!list.length) continue;
      const chosen = userModelsFor(provider, userModels, deep);
      const tiered = provider === "custom" ? [] : tierModelsFor(profile, tier, provider).filter(model => !chosen.includes(model));
      const models = provider === "custom" ? [String(customModel || view.customModel || "").trim()].filter(Boolean) : tier === 1 ? [...chosen, ...tiered] : tiered;
      for (const model of models) {
        for (let index = 0; index < list.length; index++) {
          const key = list[index], hash = keyHash(key);
          links.push({
            id: provider, provider, model, key, index, keyHash: hash, tier,
            cooldownKey: modelCooldownKey(provider, hash, model),
            custom: provider === "custom" ? { baseUrl: view.customBaseUrl, apiKey: view.customApiKey, model } : null
          });
        }
      }
    }
  }
  return links;
}

export function stripThinkingOutput(rawText) {
  let text = String(rawText ?? "").replace(/\r\n?/g, "\n");
  text = text.replace(/<\s*think(?:ing)?\s*>[\s\S]*?<\s*\/\s*think(?:ing)?\s*>/gi, "");
  text = text.replace(/<\s*reasoning\s*>[\s\S]*?<\s*\/\s*reasoning\s*>/gi, "");
  text = text.replace(/^\s*<\s*(?:think(?:ing)?|reasoning)\b[^>]*>\s*/i, "");
  text = text.replace(/^\s*<\s*\/\s*(?:think(?:ing)?|reasoning)\s*>\s*/i, "");
  return text.trim();
}
export function isAiRefusalText(rawText) {
  const text = stripThinkingOutput(rawText).replace(/\s+/g, " ").trim();
  if (!text) return true;
  return text.length < 420 && /^(?:извините|к сожалению|я не могу|не могу (?:помочь|выполнить|ответить)|i(?:'m| am) sorry|i cannot|i can't|as an ai|я — ии|я как ии)/i.test(text);
}

export const AI_PROVIDER_LABELS = Object.freeze({ gemini: "Gemini", groq: "Groq", openrouter: "OpenRouter", cohere: "Cohere", huggingface: "Hugging Face", custom: "Свой API" });
const capToken = token => /^\d/.test(token) || /^[a-z]+\d/i.test(token) ? token.replace(/^([a-z]+)/i, (m, w) => w === "gpt" ? "GPT" : w === "oss" ? "OSS" : w === "qwen" ? "Qwen" : w.toUpperCase()) : token.charAt(0).toUpperCase() + token.slice(1);
export function aiModelLabel(provider, model) {
  const id = String(model || "").trim();
  if (!id) return AI_PROVIDER_LABELS[provider] || "ИИ";
  if (provider === "gemini") {
    if (/^gemma-/i.test(id)) return "Gemma " + id.replace(/^gemma-/i, "").replace(/-it$/i, "").split("-").map(capToken).join(" ");
    return "Gemini " + id.replace(/^gemini-/i, "").split("-").filter(x => x && x !== "it").map(capToken).join(" ");
  }
  if (provider === "cohere") {
    const base = id.replace(/-\d{2}-\d{4}$/, "").replace(/^command-/, "Command ").replace(/-/g, " ").replace(/\bplus\b/i, "+");
    return "Cohere " + base.replace(/\b([a-z])/gi, m => m.toUpperCase()).replace(/A \+/g, "A+").replace(/R \+/g, "R+");
  }
  let name = id.replace(/^openrouter\//, "").replace(/:free$/, "").replace(/^openai\//, "").replace(/^deepseek-ai\//, "DeepSeek-").replace(/^meta-llama\//, "").replace(/^Qwen\//, "Qwen-");
  name = name.split("/").pop().replace(/-/g, " ").replace(/\b(\d+)b\b/gi, (m, n) => n.toUpperCase() + "B").replace(/\b(\d+)b(?=-|$)/gi, (m, n) => n.toUpperCase() + "B");
  if (/^gpt oss/i.test(name)) name = name.replace(/^gpt oss/i, "GPT-OSS").replace(/\b(\d+)b\b/gi, (m, n) => n + "B");
  if (/^qwen/i.test(name)) name = name.replace(/^qwen/i, "Qwen");
  if (/^deepseek/i.test(name)) name = name.replace(/^deepseek/i, "DeepSeek");
  if (/^llama/i.test(name)) name = name.replace(/^llama/i, "Llama");
  if (/^gemma/i.test(name)) name = name.replace(/^gemma/i, "Gemma");
  if (/^command/i.test(name)) name = name.replace(/^command/i, "Command");
  name = name.replace(/\b([a-z]{3,})\b/gi, m => /^(and|the|for|instruct|it|free)$/i.test(m) ? "" : m.charAt(0).toUpperCase() + m.slice(1)).replace(/\s+/g, " ").trim();
  if (!name) name = "Free";
  return `${AI_PROVIDER_LABELS[provider] || ""} ${name}`.trim();
}
export function formatAiStatusText(event = {}) {
  const sec = `${Math.max(0, Math.floor(Number(event.seconds) || 0))} с`;
  const label = aiModelLabel(event.provider, event.model);
  const key = Number(event.keyIndex) > 0 ? ` (ключ ${Number(event.keyIndex)})` : "";
  if (event.phase === "done") return `Готово · ${label} · ${sec}`;
  if (event.phase === "fail") return `Не удалось · ${String(event.reason || "все ключи недоступны")} · ${sec}`;
  const prefix = event.kind === "limit" ? "Лимит" : event.kind === "cors" ? "Сеть / CORS" : event.kind === "model" ? "Модель недоступна" : event.kind === "auth" ? "Ключ не принят" : event.kind === "payment" ? "Нужна оплата" : `Уровень ${Number(event.tier) || 1}`;
  return `${prefix} · ${label}${key} · ${sec}`;
}
function dispatchAiStatus(event) {
  try {
    const doc = globalThis.document;
    if (doc?.dispatchEvent && typeof globalThis.CustomEvent === "function") doc.dispatchEvent(new CustomEvent("ear:aistatus", { detail: event }));
  } catch { /* статус не должен ломать запрос */ }
}
export const AI_STATUS_HIDE_MS = 5000;
/* v5.33: без свежего heartbeat активная строка живёт не дольше 45 с. */
export const AI_STATUS_STALE_MS = 45000;
/* v5.69 (TASK 1): жёсткий потолок жизни строки статуса. Даже если провайдер
   замолчал и терминального события не было, счётчик останавливается сам. */
export const AI_STATUS_MAX_ACTIVE_MS = 60000;
export const AI_STATUS_ACTIVE_PHASES = Object.freeze(["start", "run"]);
export const AI_STATUS_FINAL_PHASES = Object.freeze(["done", "fail"]);
/* v5.20: готовая строка ИИ живёт 5 секунд, плавно гаснет и полностью скрывается,
   чтобы не перекрывать нижнюю навигацию и не висеть на Хабе. Клик/тап скрывает сразу;
   новый запуск отменяет запланированное скрытие. */
export function attachAiStatusBar(container, options = {}) {
  const doc = container?.ownerDocument || globalThis.document;
  if (!container || !doc?.createElement) return { element: null, onStatus() {}, dismiss() {}, destroy() {} };
  const hideDelayMs = Number.isFinite(Number(options.hideDelayMs)) ? Math.max(0, Number(options.hideDelayMs)) : AI_STATUS_HIDE_MS;
  const timers = options.timers || { set: (fn, ms) => setTimeout(fn, ms), clear: id => clearTimeout(id) };
  const root = doc.createElement("div");
  root.className = "ai-status-bar ai-status-line";
  root.setAttribute("role", "status");
  root.setAttribute("aria-live", "polite");
  root.dataset.state = "idle";
  root.hidden = true;
  const dot = doc.createElement("span"); dot.className = "ai-status-dot"; dot.setAttribute("aria-hidden", "true");
  const text = doc.createElement("span"); text.className = "ai-status-text";
  root.append(dot, text);
  container.append(root);
  let started = 0, timer = null, hideTimer = null, last = null, lastAt = 0;
  const clearHide = () => { if (hideTimer) { timers.clear(hideTimer); hideTimer = null; } };
  const paint = event => {
    last = event;
    const seconds = event.seconds != null ? event.seconds : Math.max(0, Math.round((Date.now() - started) / 1000));
    root.hidden = false;
    root.classList.add("is-visible");
    root.dataset.state = event.phase || "run";
    if (event.kind) root.dataset.kind = String(event.kind); else delete root.dataset.kind;
    text.textContent = formatAiStatusText({ ...event, seconds });
  };
  const stop = () => { if (timer) clearInterval(timer); timer = null; };
  const dismiss = () => {
    clearHide(); stop();
    root.classList.remove("is-visible", "is-active", "is-done", "is-fail");
    root.dataset.state = "idle";
    root.hidden = true;
    return true;
  };
  const onStatus = event => {
    if (!event || typeof event !== "object") return;
    if (event.phase === "cancel") { dismiss(); return; }
    lastAt = Date.now();
    if (event.phase === "start") { started = Date.now(); clearHide(); stop(); root.dataset.state = "run"; }
    if (!started) started = Date.now();
    paint(event);
    if (AI_STATUS_ACTIVE_PHASES.includes(event.phase)) {
      root.classList.add("is-active"); root.classList.remove("is-done", "is-fail");
      clearHide();
    }
    if (AI_STATUS_FINAL_PHASES.includes(event.phase)) {
      root.classList.remove("is-active");
      root.classList.add(event.phase === "done" ? "is-done" : "is-fail");
      stop(); clearHide();
      hideTimer = timers.set(() => { hideTimer = null; dismiss(); }, hideDelayMs);
      return;
    }
    if (!timer) timer = setInterval(() => {
      if (!last) return;
      if (Date.now() - lastAt > AI_STATUS_STALE_MS || Date.now() - started > AI_STATUS_MAX_ACTIVE_MS) { stop(); dismiss(); return; }
      paint({ ...last, seconds: Math.max(0, Math.round((Date.now() - started) / 1000)) });
    }, 1000);
  };
  /* v5.33: тап закрывает строку в любом состоянии, включая забытую активную. */
  const onClick = () => { dismiss(); };
  root.addEventListener("click", onClick);
  const handler = event => onStatus(event?.detail);
  doc.addEventListener("ear:aistatus", handler);
  return { element: root, onStatus, dismiss, destroy() { clearHide(); stop(); doc.removeEventListener("ear:aistatus", handler); root.removeEventListener?.("click", onClick); root.remove(); } };
}

/* v5.14: каскад сводки новостей — от сильной модели к лёгкой.
   batchSize — сколько сфер уходит в один запрос на этом уровне. */
export const NEWS_CASCADE_TIERS = Object.freeze([
  Object.freeze({ id: "pro", provider: "gemini", model: "gemini-2.5-pro", batchSize: 10, label: "Gemini 2.5 Pro", short: "Pro" }),
  Object.freeze({ id: "flash", provider: "gemini", model: "gemini-3-flash-preview", batchSize: 5, label: "Flash", short: "Flash" }),
  Object.freeze({ id: "lite", provider: "gemini", model: "gemini-2.5-flash-lite", batchSize: 2, label: "Flash-Lite", short: "Flash-Lite" }),
  Object.freeze({ id: "groq", provider: "groq", model: "", batchSize: 2, label: "Groq", short: "Groq" }),
  Object.freeze({ id: "openrouter", provider: "openrouter", model: "", batchSize: 2, label: "OpenRouter", short: "OpenRouter" }),
  Object.freeze({ id: "single", provider: "gemini", model: "gemini-2.5-flash-lite", batchSize: 1, label: "Одна сфера", short: "Flash-Lite" })
]);
export function newsCascadeSteps(total = 10) {
  const count = Math.max(1, Math.floor(Number(total) || 10));
  return NEWS_CASCADE_TIERS.map(tier => ({ ...tier, batches: Math.ceil(count / tier.batchSize) }));
}

/* v1.9: краткая сырая причина ошибки API: «HTTP 401 · API_KEY_INVALID» / «HTTP 400 · thinkingBudget not supported». Ключи вырезаются. */
export function rawApiError(status, bodyText) {
  let reason = "";
  const text = String(bodyText || "");
  try {
    const parsed = JSON.parse(text);
    const err = parsed?.error ?? parsed;
    const details = Array.isArray(err?.details) ? err.details : [];
    const info = details.find(d => d?.reason) || null;
    const msg = typeof err?.message === "string" ? err.message : (typeof err === "string" ? err : "");
    reason = info?.reason || "";
    if (!reason) reason = [err?.status, msg].filter(Boolean).join(": ");
  } catch { reason = text.replace(/\s+/g, " ").trim(); }
  reason = String(reason).replace(/(key=|AIza)[\w-]+/g, "$1***").replace(/\s+/g, " ").trim().slice(0, 140);
  return `HTTP ${status || 0}` + (reason ? " · " + reason : "");
}

/* v1.8: thinkingConfig. override: "min" (бюджет 128) или "none" (без поля) — запоминается на сессию после HTTP 400 про thinking. */
export const isNoThinkingModel = model => /lite|gemma/i.test(String(model || ""));
export function resolveThinkingConfig(mode = "balanced", override = null, model = "", { noMinimal = false } = {}) {
  if (override === "none") return null;
  mode = normalizeThinkingMode(mode) || mode;
  const family = geminiThinkingFamily(model);
  if (family === "level") {
    const floor = noMinimal ? "low" : minimalThinkingLevel(model);
    if (override === "min" || mode === "fast") return { thinkingLevel: floor };
    if (mode === "balanced") return { thinkingLevel: "medium" };
    return mode === "deep" ? { thinkingLevel: "high" } : null;
  }
  if (override === "min") return /gemma/i.test(String(model || "")) ? null : { thinkingBudget: family === "budget" ? THINKING_BUDGETS.fast : THINKING_FALLBACK_BUDGET };
  /* v5.53: fast — это явный zero-thinking, даже для lite-моделей. */
  if (mode === "fast") return { thinkingBudget: THINKING_BUDGETS.fast };
  if (family !== "budget" && isNoThinkingModel(model)) return null;
  if (mode === "balanced") return { thinkingBudget: THINKING_BUDGETS.balanced };
  if (mode === "deep") return { thinkingBudget: THINKING_BUDGETS.deep };
  return null;
}
export const isAuthKeyError = text => /API_KEY_INVALID|INVALID_API_KEY|API key not valid|key not valid|permission[\s_]denied/i.test(String(text || ""));
export const isThinkingError = text => /thinking(?:config|budget)?/i.test(String(text || ""));

/* v5.16: payload для Gemini с google_search. responseMimeType здесь запрещён:
   grounding и строгий JSON-режим несовместимы, иначе API отвечает 400 INVALID_ARGUMENT. */
export function buildGroundedGeminiPayload({ system = "", user = "", search = true, maxTokens = 1200, temperature = 0.3, model = "" } = {}) {
  return {
    systemInstruction: { parts: [{ text: String(system || "") }] },
    contents: [{ role: "user", parts: [{ text: String(user || "") }] }],
    ...(search ? { tools: [{ google_search: {} }] } : {}),
    generationConfig: {
      temperature: Number.isFinite(temperature) ? Math.min(2, Math.max(0, temperature)) : 0.3,
      maxOutputTokens: Math.max(128, Math.floor(Number(maxTokens) || 1200)),
      /* v5.86: поиск — интерактивный ответ, скрытые рассуждения не должны съедать его. */
      ...(geminiThinkingFamily(model) === "level" ? { thinkingConfig: { thinkingLevel: minimalThinkingLevel(model) } } : {})
    }
  };
}

export function buildRequest(link, system, user, opts = {}) {
  link = { ...link, key: cleanApiKey(link.key) };
  if (!link.key || /\s/.test(link.key)) throw new AiError("Пустой или некорректный ключ API", 401, link.id);
  if (link.provider === "gemini") {
    const temperature = Number.isFinite(opts.temperature) ? Math.min(2, Math.max(0, opts.temperature)) : DEFAULT_TEMPERATURE;
    const generationConfig = { ...(opts.plain ? {} : { responseMimeType: "application/json" }), temperature };
    const thinking = resolveThinkingConfig(opts.thinking, opts.thinkingOverride, link.model, { noMinimal: opts.noMinimal === true });
    if (thinking) generationConfig.thinkingConfig = thinking;
    if (Number.isFinite(opts.maxOutputTokens) && opts.maxOutputTokens > 0) generationConfig.maxOutputTokens = Math.floor(opts.maxOutputTokens);
    return {
      url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(link.model)}:generateContent`,
      init: { method: "POST", redirect: "error", headers: { "Content-Type": "application/json", "x-goog-api-key": link.key }, body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig,
        safetySettings: GEMINI_SAFETY.map(s => ({ ...s }))
      }) }
    };
  }
  const temperature = Number.isFinite(opts.temperature) ? Math.min(2, Math.max(0, opts.temperature)) : DEFAULT_TEMPERATURE;
  const maxTokens = Number.isFinite(opts.maxOutputTokens) && opts.maxOutputTokens > 0 ? Math.floor(opts.maxOutputTokens) : 0;
  if (link.provider === "cohere") {
    const body = {
      model: link.model,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
      temperature,
      ...(maxTokens ? { max_tokens: maxTokens } : {})
    };
    return {
      url: "https://api.cohere.com/v2/chat",
      init: { method: "POST", redirect: "error", headers: { "Content-Type": "application/json", Authorization: `Bearer ${link.key}` }, body: JSON.stringify(body) }
    };
  }
  const body = { model: link.model, temperature, messages: [{ role: "system", content: system }, { role: "user", content: user }] };
  if (link.provider === "groq" && !opts.plain) body.response_format = { type: "json_object" };
  if (maxTokens) body.max_tokens = maxTokens;
  let url = "https://openrouter.ai/api/v1/chat/completions";
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${link.key}` };
  if (link.provider === "groq") url = "https://api.groq.com/openai/v1/chat/completions";
  if (link.provider === "huggingface") body.max_tokens = maxTokens || 1200;
  if (link.provider === "huggingface") url = "https://router.huggingface.co/v1/chat/completions";
  if (link.provider === "custom") {
    const base = String(link.custom?.baseUrl || link.baseUrl || "").replace(/\/+$/, "");
    if (!base) throw new AiError("Не задан Base URL своего API.", 0, link.id);
    url = /\/chat\/completions$/i.test(base) ? base : base + "/chat/completions";
  }
  if (link.provider === "openrouter") {
    headers["HTTP-Referer"] = "https://monolith.local";
    headers["X-Title"] = "MONOLITH";
  }
  return { url, init: { method: "POST", redirect: "error", headers, body: JSON.stringify(body) } };
}

export const isMaxTokens = (link, data) => link?.provider === "gemini" && data?.candidates?.[0]?.finishReason === "MAX_TOKENS";
/* v5.60: у thinking-моделей (Gemini 2.5 / 3 Preview) часть ответа — внутренние
   рассуждения с флагом thought. Они не являются видимым текстом и не должны
   ни подменять ответ, ни обнулять его. */
export function geminiVisibleParts(data) {
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return [];
  return parts.filter(part => part && part.thought !== true && typeof part.text === "string" && part.text !== "");
}
export function hasVisibleGeminiText(data) {
  return geminiVisibleParts(data).some(part => String(part.text).trim() !== "");
}
export function extractText(link, data) {
  if (link.provider === "gemini") {
    const text = geminiVisibleParts(data).map(part => part.text).join("");
    if (!text) {
      const finish = String(data?.candidates?.[0]?.finishReason || data?.promptFeedback?.blockReason || "");
      throw new AiError("Пустой ответ Gemini" + (finish ? ": " + finish : ""), 0, link.id);
    }
    return text;
  }
  if (link.provider === "cohere") {
    const content = data?.message?.content;
    const text = typeof content === "string"
      ? content
      : (Array.isArray(content) ? content.filter(part => part?.type === "text" && part?.type !== "thinking").map(part => part?.text || "").join("") : "");
    if (!text) throw new AiError("Пустой ответ Cohere", 0, link.id);
    return text;
  }
  const text = data?.choices?.[0]?.message?.content;
  if (typeof text !== "string" || !text) throw new AiError("Пустой ответ модели", 0, link.id);
  return text;
}

export class ProviderChain {
  constructor({ getKeys, getModels, fetchImpl, now = () => Date.now(), timeoutMs = REQUEST_TIMEOUT_MS, mainTimeoutMs = MAIN_ANALYSIS_TIMEOUT_MS, deepTimeoutMs = DEEP_ANALYSIS_TIMEOUT_MS, getThinking = () => DEFAULT_AI.geminiThinking, onAttempt = null, cooldownMs = COOLDOWN_MS, authCooldownMs = COOLDOWN_AUTH_MS }) {
    this.getKeys = getKeys; this.getModels = getModels; this.fetchImpl = fetchImpl || ((...a) => globalThis.fetch(...a));
    this.now = now; this.timeoutMs = timeoutMs; this.cooldownMs = cooldownMs; this.authCooldownMs = authCooldownMs;
    const loaded = loadCooldowns(globalThis.localStorage, this.now());
    this.cooldown = loaded.out; this.cooldownKinds = loaded.kinds; this.rr = new Map();
    this.mainTimeoutMs = mainTimeoutMs; this.deepTimeoutMs = deepTimeoutMs; this.getThinking = getThinking; this.onAttempt = onAttempt;
    this.thinkingOverride = new Map(); this.noThinkingModels = new Set(); this.noMinimalModels = new Set(); this.current = null;
    this.authSkips = new Map(); this.modelSkips = new Map(); this.providerSkips = new Map(); this.paymentSkips = new Map();
    this.lastOk = null; this.lastError = null;
  }
  links() { return buildLinks(this.getKeys(), this.getModels()); }
  persistCooldowns() {
    try {
      const data = {}, t = this.now();
      for (const [k, until] of this.cooldown) if (until > t) data[k] = { until, kind: this.cooldownKinds.get(k) || "" };
      globalThis.localStorage?.setItem(COOLDOWN_STORAGE_KEY, JSON.stringify(data));
    } catch { /* квота/приватный режим */ }
  }
  setCooldown(key, until, kind = "") { this.cooldown.set(key, until); this.cooldownKinds.set(key, kind); this.persistCooldowns(); }
  resetCooldowns() {
    this.cooldown.clear(); this.cooldownKinds.clear(); this.authSkips.clear(); this.modelSkips.clear(); this.providerSkips.clear(); this.paymentSkips.clear();
    try { globalThis.localStorage?.removeItem(COOLDOWN_STORAGE_KEY); } catch { /* ok */ }
  }
  isCoolingKey(cooldownKey) { return (this.cooldown.get(cooldownKey) || 0) > this.now(); }
  authSkipKey(provider, keyHashValue) { return `${provider}:${keyHashValue}`; }
  modelSkipKey(provider, model) { return `${provider}:${keyHash(model)}`; }
  isAuthSkipped(link) { return (this.authSkips.get(this.authSkipKey(link.provider, link.keyHash)) || 0) > this.now(); }
  isModelSkipped(provider, model) { return (this.modelSkips.get(this.modelSkipKey(provider, model)) || 0) > this.now(); }
  isProviderSkipped(provider) { return (this.providerSkips.get(String(provider)) || 0) > this.now(); }
  markAuthSkip(link, ms = 15 * 60000) { this.authSkips.set(this.authSkipKey(link.provider, link.keyHash), this.now() + ms); }
  /* v5.19: HTTP 402 (billing gate) — пауза 60 минут на пару (провайдер, ключ).
     Повторные попытки этим ключом в сессии не тратят время. */
  paymentSkipKey(provider, keyHashValue) { return `pay:${provider}:${keyHashValue}`; }
  isPaymentSkipped(link) { return (this.paymentSkips.get(this.paymentSkipKey(link.provider, link.keyHash)) || 0) > this.now(); }
  markPaymentSkip(link, ms = PAYMENT_SKIP_MS) { this.paymentSkips.set(this.paymentSkipKey(link.provider, link.keyHash), this.now() + ms); }
  markModelSkip(provider, model, ms = 30 * 60000) { this.modelSkips.set(this.modelSkipKey(provider, model), this.now() + ms); }
  markProviderSkip(provider, ms = 10 * 60000) { this.providerSkips.set(String(provider), this.now() + ms); }
  /* Принимает cooldownKey (provider:hash) или id группы (тогда true, если ВСЕ ключи группы на паузе). */
  isCooling(id) {
    if (this.cooldown.has(id)) return this.isCoolingKey(id);
    const group = this.links().filter(l => l.id === id);
    return group.length > 0 && group.every(l => this.isCoolingKey(l.cooldownKey));
  }

  async callLink(link, system, user, signal, opts = {}) {
    const deepProfile = opts.profile === "deep";
    const ownTimeout = opts.timeoutMs ?? (link.id === "geminiDeep" ? this.deepTimeoutMs : link.id === "gemini" ? (deepProfile ? this.deepTimeoutMs : this.mainTimeoutMs) : this.timeoutMs);
    /* v5.86: попытка не может пережить общий лимит цепочки. */
    const timeoutMs = Number.isFinite(opts.deadlineAt) ? Math.max(1, Math.min(ownTimeout, opts.deadlineAt - this.now())) : ownTimeout;
    const mode = resolveThinkingMode({ thinking: opts.thinking, profile: opts.profile, maxOutputTokens: opts.maxOutputTokens, userMode: this.getThinking() });
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
    const onAbort = () => controller.abort();
    if (signal) { if (signal.aborted) controller.abort(); else signal.addEventListener("abort", onAbort, { once: true }); }
    try {
      let override = link.provider === "gemini" ? (this.noThinkingModels.has(link.model) ? "none" : (this.thinkingOverride.get(link.model) || null)) : null;
      let probing = false, truncRetried = false, emptyRetried = false;
      let maxOutput = opts.maxOutputTokens;
      for (let attempt = 0; ; attempt++) {
        const noMinimal = this.noMinimalModels.has(link.model);
        const { url, init } = buildRequest(link, system, user, { thinking: mode, thinkingOverride: override, noMinimal, maxOutputTokens: maxOutput, temperature: opts.temperature, plain: opts.plain });
        const response = await this.fetchImpl(url, { ...init, signal: controller.signal });
        /* Модель запоминается как «без thinking» только после того, как повтор без thinkingConfig не вернул HTTP 400. */
        if (probing) {
          probing = false;
          if (response.status !== 400) { this.noThinkingModels.add(link.model); this.thinkingOverride.set(link.model, "none"); }
        }
        if (response.ok) {
          const data = await response.json();
          /* v2.8.1: обрезка по MAX_TOKENS — один повтор на той же модели с минимальным thinking.
             v5.86: thinkingConfig не выбрасывается (иначе Gemini 3/4 думают на «high»), а потолок растёт. */
          if (!truncRetried && isMaxTokens(link, data)) {
            const config = resolveThinkingConfig(mode, override, link.model, { noMinimal });
            const thinkingOn = (config?.thinkingBudget || 0) > 0 || ["low", "medium", "high"].includes(config?.thinkingLevel);
            const family = geminiThinkingFamily(link.model);
            const cramped = Boolean(family) && Number(maxOutput) > 0 && Number(maxOutput) < 2048;
            if (thinkingOn || cramped) {
              truncRetried = true;
              if (override !== "none") override = "min";
              if (family && !opts.plain) maxOutput = Math.max(2048, Math.floor(Number(maxOutput) || 0));
              else if (cramped) maxOutput = 2048;
              continue;
            }
          }
          /* v5.60: thinking-модель потратила весь бюджет на рассуждения и не
             оставила видимого текста. Один честный повтор: минимальный thinking
             и расширенный потолок, чтобы ответ гарантированно поместился. */
          if (!emptyRetried && link.provider === "gemini" && !hasVisibleGeminiText(data)) {
            emptyRetried = true;
            if (override !== "none") override = "min";
            maxOutput = Math.max(2048, Math.floor(Number(opts.maxOutputTokens) || 0));
            continue;
          }
          const answer = extractText(link, data);
          if (!opts.plain && isTruncatedResponse(link, data) && isClippedJson(answer)) {
            throw Object.assign(new AiError("Ответ обрезан по лимиту длины (MAX_TOKENS)", 0, link.id), { truncated: true });
          }
          return answer;
        }
        let detail = ""; try { detail = await response.text(); } catch { /* тело недоступно */ }
        const raw = rawApiError(response.status, detail);
        const authKey = response.status === 400 && link.provider === "gemini" && isAuthKeyError(detail + " " + raw);
        /* v5.6 (P0-05): повтор без thinkingConfig только если 400 действительно про thinking. */
        if (response.status === 400 && link.provider === "gemini" && !authKey && attempt < 3 && isThinkingError(detail + " " + raw)) {
          const had = resolveThinkingConfig(mode, override, link.model, { noMinimal });
          if (had?.thinkingLevel === "minimal") { this.noMinimalModels.add(link.model); continue; }
          if (had) { override = "none"; probing = true; continue; }
        }
        /* v1.9: статус не маскируется — 400/403/404 остаются собой, сырая причина уходит в диагностику. */
        throw Object.assign(new AiError("HTTP " + response.status, response.status, link.id), { detail: String(detail).slice(0, 300), raw, authKey, retryAfter: response.headers?.get?.("Retry-After") || null });
      }
    } catch (error) {
      if (signal?.aborted) throw Object.assign(new Error("aborted"), { name: "AbortError" });
      if (timedOut) throw Object.assign(new AiError("Таймаут", 0, link.id), { timeoutMs });
      if (error instanceof AiError) throw error;
      throw new AiError(String(error?.message || error), 0, link.id);
    } finally { clearTimeout(timer); signal?.removeEventListener?.("abort", onAbort); }
  }

  /* Каскад: все ключи Gemini Main → Groq → OpenRouter → Gemini Lite. Cooldown привязан к конкретному ключу. */
  async run(options = {}) {
    return this.runTiered({ ...options, requestProfile: options.requestProfile ?? options.profile, profile: tierProfileFor(options.profile) });
  }

  async runTiered({ system, user, validate, signal, timeoutMs, thinking, maxOutputTokens, temperature, profile = "reasoning", requestProfile = "", deadlineMs, onStatus = null, plain = false } = {}) {
    const keys = this.getKeys();
    const view = keysView(keys);
    const models = this.getModels() || {};
    const kind = tierProfileFor(profile);
    const isFastNews = kind === "news_fast";
    const isNews = kind === "news_json" || kind === "news_translate" || isFastNews;
    /* v5.19: у новостей свой каскад моделей — без plain-text translate и 7B.
       v5.33: у быстрого профиля свой порядок провайдеров и свои потолки времени. */
    /* v5.86 (P1-09): «deep» — только когда его явно просят; короткие ответы идут без рассуждений. */
    const wanted = String(requestProfile || profile || "");
    const shortTask = Number(maxOutputTokens) > 0 && Number(maxOutputTokens) <= SHORT_TASK_MAX_TOKENS;
    const linkProfile = isNews ? "fast" : ["fast", "balanced", "deep"].includes(wanted) ? wanted : shortTask ? "fast" : "balanced";
    const links = isFastNews ? buildNewsFastLinks(keys)
      : kind === "news_json" ? buildNewsCurationLinks(keys)
      : kind === "news_translate" ? buildNewsTranslateLinks(keys)
      : buildTieredLinks(keys, { profile: kind === "translate" ? "translate" : kind === "fast" ? "fast" : "reasoning", customModel: view.customModel || models.customModel, userModels: models, deep: linkProfile === "deep" });
    /* v5.19: попытка новостей не может длиться дольше 18 с.
       v5.33: быстрая новостная попытка обрывается за 13 с и не тянет thinking. */
    /* v5.48: у news_json свой жёсткий потолок попытки — 22 с и ни секунды больше. */
    const newsJsonCap = Math.min(NEWS_ATTEMPT_TIMEOUT_MS, NEWS_JSON_ATTEMPT_TIMEOUT_MS);
    const attemptTimeoutMs = isFastNews
      ? Math.min(NEWS_FAST_ATTEMPT_TIMEOUT_MS, Math.max(5000, Number(timeoutMs) || NEWS_FAST_ATTEMPT_TIMEOUT_MS))
      : isNews
        ? Math.min(kind === "news_json" ? newsJsonCap : NEWS_ATTEMPT_TIMEOUT_MS, Math.max(5000, Number(timeoutMs) || NEWS_ATTEMPT_TIMEOUT_MS))
        : timeoutMs;
    /* v5.53: любой новостной профиль идёт без скрытых thinking-токенов. */
    const newsThinking = isNews ? "fast" : thinking;
    const t0 = this.now();
    /* v5.86 (P2-02): общий дедлайн всей цепочки. Крупные ответы (4096+) получают «глубокий» лимит. */
    const heavy = linkProfile === "deep" || Number(maxOutputTokens) >= 4096;
    const chainMs = Number(deadlineMs) > 0 ? Number(deadlineMs) : Math.max(heavy ? CHAIN_DEADLINE_DEEP_MS : CHAIN_DEADLINE_FAST_MS, Number(timeoutMs) || 0);
    const deadlineAt = t0 + chainMs;
    let expired = false;
    const emit = (event, kind = "") => {
      const payload = { ...event, kind, seconds: Math.max(0, Math.floor((this.now() - t0) / 1000)) };
      dispatchAiStatus(payload);
      try { onStatus?.(payload); } catch { /* UI не должен ломать запрос */ }
    };
    if (!links.length) {
      const error = new AiError("Нет API-ключей", 0);
      emit({ phase: "fail", reason: "нет настроенных ключей" });
      throw error;
    }
    let last = null, limitHits = 0, authHits = 0, networkHits = 0, modelHits = 0;
    for (const link of links) {
      const base = { tier: link.tier, provider: link.provider, model: link.model, keyIndex: link.index + 1 };
      if (this.isCoolingKey(link.cooldownKey)) { last = last || new AiError("429 cooldown", 429, link.id); limitHits++; emit({ ...base, phase: "run" }, "limit"); continue; }
      /* v5.19: 402 — платный гейт, этот ключ больше не дёргаем 60 минут. */
      if (this.isPaymentSkipped(link)) { last = last || new AiError("HTTP 402 оплата", 402, link.id); emit({ ...base, phase: "run" }, "payment"); continue; }
      if (this.isAuthSkipped(link)) { last = last || new AiError("Ключ на паузе после 401/403", 401, link.id); authHits++; emit({ ...base, phase: "run" }, "auth"); continue; }
      if (this.isProviderSkipped(link.provider)) { last = last || new AiError("Провайдер на паузе после сетевой ошибки", 0, link.id); networkHits++; emit({ ...base, phase: "run" }, "cors"); continue; }
      if (this.isModelSkipped(link.provider, link.model)) { last = last || new AiError("Модель пропущена после 404/400", 404, link.id); modelHits++; emit({ ...base, phase: "run" }, "model"); continue; }
      const started = this.now();
      if (deadlineAt - started < 250) { expired = true; break; }
      this.current = { provider: link.provider, model: link.model, link: link.id, since: started, tier: link.tier };
      try { this.onAttempt?.(this.current); } catch { /* UI не должен ломать запрос */ }
      emit({ ...base, phase: "run" });
      try {
        const raw = await this.callLink(link, system, user, signal, {
          timeoutMs: attemptTimeoutMs, thinking: newsThinking, maxOutputTokens, temperature,
          profile: linkProfile, plain, deadlineAt
        });
        const text = stripThinkingOutput(raw);
        if (!text || isAiRefusalText(text)) throw new AiError("Модель вернула пустой или отказной ответ.", 0, link.id);
        const result = validate ? validate(text) : text;
        bumpProviderUsage(link.provider);
        this.current = null;
        this.lastOk = { provider: link.provider, model: link.model, link: link.id, at: this.now(), ms: this.now() - started, tier: link.tier };
        emit({ phase: "done", provider: link.provider, model: link.model, keyIndex: link.index + 1, tier: link.tier });
        return { result, provider: link.provider, model: link.model, link: link.id, keyIndex: link.index, tier: link.tier };
      } catch (error) {
        this.current = null;
        bumpProviderUsage(link.provider, "errors");
        if (error?.name === "AbortError" || signal?.aborted) {
          /* v5.33: отмена тоже закрывает активный статус — пилюля не висит вечно. */
          emit({ ...base, phase: "cancel", reason: "запрос отменён" });
          throw error;
        }
        this.lastError = { provider: link.provider, model: link.model, link: link.id, status: error?.status || 0, message: String(error?.message || error).slice(0, 160), raw: error?.raw || "", timeoutMs: error?.timeoutMs || 0, at: this.now(), tier: link.tier };
        last = error;
        const status = Number(error?.status) || 0;
        const detail = `${error?.detail || ""} ${error?.raw || ""} ${error?.message || ""}`;
        if (status === 429) {
          const c = classify429(error.detail || error.raw, error.retryAfter, this.now(), link.provider);
          /* v5.17: без Retry-After держим пару ключ+модель не меньше 90 с. */
          const retryMs = parseRetryAfter(error.retryAfter, this.now());
          const waitMs = retryMs > 0 ? c.ms : Math.max(90000, c.ms);
          this.setCooldown(link.cooldownKey, this.now() + waitMs, c.kind);
          limitHits++; emit({ ...base, phase: "run" }, "limit");
        } else if (status === 402) {
          /* v5.19: оплата нужна — ключ (и только он) уходит в 60-минутный скип. */
          this.markPaymentSkip(link);
          emit({ ...base, phase: "run" }, "payment");
          continue;
        } else if (status === 503) {
          this.setCooldown(link.cooldownKey,this.now()+OVERLOAD_COOLDOWN_MS,"overload");
          emit({...base,phase:"run"},"overload");
        } else if (status === 404 || (status === 400 && /model|not found|not exist|unsupported|decommission|no longer|does not support/i.test(detail))) {
          this.markModelSkip(link.provider, link.model);
          modelHits++; emit({ ...base, phase: "run" }, "model");
        } else if (status === 401 || status === 403 || error?.authKey === true) {
          if (status === 403 && /model\b|enterprise|entitlement|not available|does not have access|access to (?:the )?model/i.test(detail)) {
            this.markModelSkip(link.provider, link.model);
            modelHits++; emit({ ...base, phase: "run" }, "model");
          } else {
            this.markAuthSkip(link);
            authHits++; emit({ ...base, phase: "run" }, "auth");
          }
        } else if (status === 0 && !error?.timeoutMs && /fetch|network|cors|failed|load failed|networkerror/i.test(String(error?.message || ""))) {
          this.markProviderSkip(link.provider);
          networkHits++; emit({ ...base, phase: "run" }, "cors");
        }
        if (error?.status === 429) continue;
      }
    }
    if (expired) {
      emit({ phase: "fail", reason: "истёк общий лимит времени" });
      throw Object.assign(new AiError(`ИИ не ответил за ${Math.round(chainMs / 1000)} с — истёк общий лимит цепочки`, Number(last?.status) || 0), { deadline: true });
    }
    const reason = limitHits && !authHits && !networkHits && !modelHits ? "все ключи упёрлись в лимит"
      : authHits && !networkHits ? "ключи не приняты провайдерами"
      : networkHits ? "сеть или CORS не пропустили запрос"
      : modelHits && !limitHits ? "модели недоступны на этих ключах"
      : "все доступные ключи не дали ответ";
    emit({ phase: "fail", reason });
    throw last || new AiError("Все провайдеры недоступны", 0);
  }
}

/* ---------------- v1.6: диагностика и модели аккаунта ---------------- */
export function describeAiError(status, message, timeoutMs = REQUEST_TIMEOUT_MS) {
  const sec = Math.round(timeoutMs / 1000);
  if (status === 404) return { short: "404 Нет доступа к модели или модель не найдена", hint: "Выберите другую модель из списка или нажмите «Обновить модели из API»." };
  if (status === 402) return { short: "402 Провайдер требует оплату", hint: "Этот ключ пропускается на 60 минут — добавьте другой ключ или смените провайдера." };
  if (status === 429) return { short: "429 Лимит или квота исчерпаны", hint: "Подождите минуту, добавьте ещё один ключ или выберите другую модель." };
  if (status === 401 || status === 403) return { short: `${status} Ключ не принят или нет доступа`, hint: "Проверьте ключ провайдера и права проекта на выбранную модель." };
  if (status === 400) return { short: "400 Запрос отклонён", hint: "Для Gemini это часто неверный ключ или неподдерживаемая модель." };
  if (status >= 500) return { short: `${status} Сбой на стороне провайдера`, hint: "Повторите позже или переключитесь на другую модель." };
  if (/^Таймаут/i.test(String(message || ""))) return { short: `Таймаут ${sec} с`, hint: "Модель долго рассуждает: в настройках ИИ выберите «Рассуждения Gemini» → «Быстро» или flash/lite-модель." };
  return { short: String(message || "Ошибка").slice(0, 160), hint: "" };
}

export function mergeModelOptions(presetIds, extraIds = []) {
  const seen = new Set(), out = [];
  for (const raw of [...presetIds, ...extraIds]) {
    const id = typeof raw === "string" ? raw.trim() : "";
    if (id && !seen.has(id)) { seen.add(id); out.push(id); }
  }
  return out;
}

const GROQ_NON_CHAT = /whisper|tts|orpheus|playai|prompt-guard|embed/i;
export async function fetchProviderModels(provider, key, fetchImpl) {
  key = cleanApiKey(key);
  const f = fetchImpl || ((...a) => globalThis.fetch(...a));
  if (!key) return [];
  if (provider === "gemini") {
    const r = await f("https://generativelanguage.googleapis.com/v1beta/models", { headers: { "x-goog-api-key": key } });
    if (!r.ok) throw new AiError("HTTP " + r.status, r.status, "gemini");
    const data = await r.json();
    return mergeModelOptions((data.models || []).filter(m => (m.supportedGenerationMethods || []).includes("generateContent"))
      .map(m => String(m.name || "").replace(/^models\//, "")).filter(id => /^(?:gemini|gemma)-/.test(id) && isTextModelId(id)));
  }
  if (provider === "groq") {
    const r = await f("https://api.groq.com/openai/v1/models", { headers: { Authorization: `Bearer ${key}` } });
    if (!r.ok) throw new AiError("HTTP " + r.status, r.status, "groq");
    const data = await r.json();
    return mergeModelOptions((data.data || []).map(m => String(m.id || "")).filter(id => id && !GROQ_NON_CHAT.test(id) && isTextModelId(id)));
  }
  return [];
}

/* ---------------- v1.7: живая диагностика репетитора ---------------- */
export function describeLiveStatus({ enabled, nightHide, nightPeek = false, readingMode, view, hasKeys, online, cachedBlocks = 0, pending = 0, paused = false }) {
  let code, label;
  if (!enabled) { code = "off"; label = "выключен тумблером"; }
  else if (paused) { code = "paused"; label = "пауза предзагрузки"; }
  else if (!hasKeys) { code = "nokeys"; label = "нет ключей"; }
  else if (!online) { code = "offline"; label = "офлайн"; }
  else if (nightHide || nightPeek) { code = "night"; label = "скрыто «Ночное чтение»"; }
  else if (readingMode === "listen") { code = "listen"; label = "пауза: режим «Слушать»"; }
  else if (view !== "reader") { code = "idle"; label = "пауза: книга не открыта"; }
  else { code = "active"; label = "активен"; }
  return { code, label, line: `${label} · кэшировано блоков: ${cachedBlocks}` + (pending ? ` · в очереди: ${pending}` : "") };
}
/* v1.8: буфер N..N+ahead и вид кнопки ✦ (чистые функции, без DOM и сети). */
export function computeBufferStatus({ total = 0, cached = [], n = 0, ahead = DEFAULT_AI.prefetchAhead } = {}) {
  const have = cached instanceof Set ? cached : new Set(cached);
  let doneInChapter = 0; for (let i = 0; i < total; i++) if (have.has(i)) doneInChapter++;
  const windowIdx = [];
  if (ahead === "all") { for (let i = 0; i < total; i++) windowIdx.push(i); }
  else { for (let i = n; i <= n + ahead && i < total; i++) windowIdx.push(i); }
  const windowDone = windowIdx.filter(i => have.has(i)).length;
  let readyAhead = 0; for (let i = n + 1; i < total && have.has(i); i++) readyAhead++;
  let allAheadReady = total > 0; for (let i = n; i < total; i++) if (!have.has(i)) { allAheadReady = false; break; }
  return { total, doneInChapter, windowDone, windowTotal: windowIdx.length, readyAhead, allAheadReady };
}
export function buildStatusButtonView({ liveCode = "off", buffer, busy = false, hasError = false } = {}) {
  /* v4.5: в шапке живёт только предупреждение; обычный статус — в ⚙️ и фразовой панели. */
  if (hasError) return { state: "warn", count: "!", text: "✦ !" };
  if (liveCode !== "active") return { state: "off", count: "", text: "✦" };
  if (busy) { const c = buffer ? `${buffer.windowDone}/${buffer.windowTotal}` : ""; return { state: "busy", count: c, text: c ? `✦ ${c}` : "✦" }; }
  if (buffer?.allAheadReady) return { state: "ready", count: "✓", text: "✦ ✓" };
  if (buffer?.readyAhead > 0) return { state: "ready", count: "+" + buffer.readyAhead, text: "✦ +" + buffer.readyAhead };
  return { state: "idle", count: "", text: "✦" };
}
export function describeLastRun(chain, now = Date.now()) {
  const ago = at => { const s = Math.max(0, Math.round((now - at) / 1000)); return s < 90 ? `${s} с назад` : `${Math.round(s / 60)} мин назад`; };
  const ok = chain?.lastOk, err = chain?.lastError;
  return {
    ok: ok ? `${ok.provider} · ${ok.model} (${ago(ok.at)})` : "ещё не было успешных запросов",
    error: err ? `${err.provider} · ${err.model}: ${describeAiError(err.status, err.message, err.timeoutMs || chain.timeoutMs).short}${err.raw ? " [" + err.raw + "]" : ""} (${ago(err.at)})` : "ошибок нет"
  };
}
export const DIAG_SAMPLE_CHUNK = Object.freeze({ id: "diag_1", speaker: "NARRATOR", type: "narration", text: "She had a lot on her plate, so she decided to call it a day." });
export const AI_ACTIVATION_HELP = Object.freeze({
  enable: "Включение: включите тумблер «ИИ-репетитор», выберите уровень (B1–C2) и добавьте хотя бы один рабочий API-ключ — проверьте его кнопкой «Проверить ключи».",
  activate: "Активация: откройте книгу в режиме «Вместе» или «Читать» (в режиме «Слушать» и при «Ночном чтении» маркеры скрыты) и прокрутите или остановитесь на блоке текста — фоновый анализ разберёт блоки и поставит маркеры справа; тап по маркеру откроет карточку разбора."
});

export function buildDiagnosticReport(items, { timeoutMs = REQUEST_TIMEOUT_MS, when = new Date() } = {}) {
  const lines = [`Ear PWA · отчёт диагностики ИИ · ${when.toISOString()}`, `Таймаут запроса: ${Math.round(timeoutMs / 1000)} с`];
  for (const it of items) {
    lines.push(`- ${it.label}${it.model ? " · " + it.model : ""}: ${it.ok ? "OK" : "ОШИБКА"} — ${it.text}`);
    if (it.raw) lines.push(`  Ответ API: ${it.raw}`);
    if (it.hint) lines.push(`  Подсказка: ${it.hint}`);
    if (it.suggestions?.length) lines.push(`  Доступные модели: ${it.suggestions.join(", ")}`);
  }
  lines.push("Ключи в отчёт не включаются.");
  return lines.join("\n");
}

export const pingTimeoutFor = link => (link?.provider === "gemini" ? PING_TIMEOUT_GEMINI_MS : PING_TIMEOUT_MS);
export async function pingConfiguredKey(link, fetchImpl, { timeoutMs = 8000, now = () => Date.now() } = {}) {
  if (!link?.key) return { state: "auth", status: 0, ms: 0, ok: false };
  const t0 = now(), fn = fetchImpl || ((...a) => globalThis.fetch(...a));
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), Math.max(2000, Number(timeoutMs) || 8000));
  try {
    const { url, init } = buildRequest(link, "Reply OK", "Reply OK", { maxOutputTokens: PING_MAX_OUTPUT_TOKENS, temperature: 0, plain: true, thinking: "fast" });
    const res = await fn(url, { ...init, signal: ctl.signal });
    const ms = Math.max(0, Math.round(now() - t0));
    if (res.ok) return { state: "ok", status: res.status, ms, ok: true };
    const status = Number(res.status) || 0;
    const state = status === 429 ? "limit" : status === 503 ? "overload" : status === 401 || status === 403 ? "auth" : "http";
    const reason = rawApiError(status, redactConfiguredSecrets(await res.text(), [link.key]));
    return { state, status, reason, ms, ok: false };
  } catch (error) {
    const ms = Math.max(0, Math.round(now() - t0));
    if (error?.name === "AbortError") return { state: "cors", status: 0, ms, ok: false };
    return { state: "cors", status: 0, ms, ok: false };
  } finally { clearTimeout(timer); }
}

export async function checkLink(link, chain, fetchImpl, now = () => Date.now()) {
  if (!link.key) return { id: link.id, ok: false, label: "Нет ключа", hint: "" };
  const t0 = now();
  try {
    await chain.callLink(link, "Reply with the JSON object {\"ok\":true}.", "ping JSON", null, { timeoutMs: pingTimeoutFor(link), thinking: "fast", maxOutputTokens: PING_MAX_OUTPUT_TOKENS });
    return { id: link.id, ok: true, label: `OK · ${((now() - t0) / 1000).toFixed(1)} с`, hint: "" };
  } catch (error) {
    const s = error?.status;
    const info = describeAiError(s, error?.message, error?.timeoutMs || pingTimeoutFor(link));
    const raw = error?.raw || (s ? `HTTP ${s}` : String(error?.message || "").slice(0, 140));
    const out = { id: link.id, ok: false, status: s || 0, label: info.short, hint: info.hint, raw };
    if (s === 400 && /API_KEY_INVALID|API key not valid/i.test(raw)) out.hint = "Ключ Gemini отклонён API: проверьте, что он скопирован целиком и проект Google AI Studio активен.";
    if (s === 404 && link.provider === "gemini") {
      try {
        const r = await fetchImpl("https://generativelanguage.googleapis.com/v1beta/models", { headers: { "x-goog-api-key": link.key } });
        if (r.ok) {
          const data = await r.json();
          out.suggestions = (data.models || []).filter(m => /flash/i.test(m.name) && (m.supportedGenerationMethods || []).includes("generateContent"))
            .map(m => String(m.name).replace(/^models\//, "")).slice(0, 8);
        }
      } catch { /* подсказка необязательна */ }
    }
    return out;
  }
}

/* ---------------- хранилище кэша ---------------- */
export class MemoryBackend {
  constructor() { this.stores = { blocks: new Map(), phrases: new Map(), recaps: new Map(), ielts_drills: new Map() }; }
  async get(s, k) { return this.stores[s].get(k); }
  async put(s, rec) { this.stores[s].set(rec.key, structuredClone(rec)); }
  async putMany(s, recs) { for (const r of recs) this.stores[s].set(r.key, structuredClone(r)); return recs.length; }
  async del(s, k) { this.stores[s].delete(k); }
  async range(s, prefix) { return [...this.stores[s].values()].filter(r => r.key.startsWith(prefix)); }
  async all(s) { return [...this.stores[s].values()]; }
  async count(s) { return this.stores[s].size; }
  async clear() { for (const m of Object.values(this.stores)) m.clear(); }
}

/* v1 -> v2 -> v3: существующие blocks/phrases/recaps НЕ трогаем, только создаём недостающие stores (recaps, ielts_drills). */
export function upgradeAiDb(db, oldVersion = 0) {
  for (const name of AI_STORES) {
    if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: "key" });
  }
  return { oldVersion, stores: [...AI_STORES] };
}

export class IdbBackend {
  constructor(factory = globalThis.indexedDB) {
    this.db = new Promise((resolve, reject) => {
      const req = factory.open(AI_DB_NAME, AI_DB_VERSION);
      req.onupgradeneeded = event => upgradeAiDb(req.result, event?.oldVersion ?? 0);
      const timer = setTimeout(() => reject(new Error("IndexedDB недоступна: другая вкладка блокирует базу.")), 5000);
      req.onsuccess = () => {
        clearTimeout(timer);
        const db = req.result;
        try { db.onversionchange = () => { try { db.close(); } catch { /* уже закрыта */ } }; } catch { /* старый браузер */ }
        resolve(db);
      };
      req.onerror = () => { clearTimeout(timer); reject(req.error); };
      req.onblocked = () => { clearTimeout(timer); reject(new Error("IndexedDB недоступна: другая вкладка блокирует базу.")); };
    });
  }
  async tx(store, mode, fn) {
    const db = await this.db;
    return new Promise((resolve, reject) => {
      const t = db.transaction(store, mode), s = t.objectStore(store);
      let result;
      const req = fn(s);
      if (req) req.onsuccess = () => { result = req.result; };
      t.oncomplete = () => resolve(result);
      t.onerror = t.onabort = () => reject(t.error);
    });
  }
  get(s, k) { return this.tx(s, "readonly", st => st.get(k)); }
  put(s, rec) { return this.tx(s, "readwrite", st => st.put(rec)); }
  async putMany(s, recs) {
    const db = await this.db;
    return new Promise((resolve, reject) => {
      const t = db.transaction(s, "readwrite"), st = t.objectStore(s);
      for (const r of recs) st.put(r);
      t.oncomplete = () => resolve(recs.length); t.onerror = t.onabort = () => reject(t.error);
    });
  }
  del(s, k) { return this.tx(s, "readwrite", st => st.delete(k)); }
  range(s, prefix) { return this.tx(s, "readonly", st => st.getAll(IDBKeyRange.bound(prefix, prefix + "\uffff"))); }
  all(s) { return this.tx(s, "readonly", st => st.getAll()); }
  count(s) { return this.tx(s, "readonly", st => st.count()); }
  async clear() { for (const name of AI_STORES) await this.tx(name, "readwrite", s => s.clear()); }
}

export function sanitizeBlockRecord(r) {
  if (!isObj(r) || typeof r.key !== "string" || r.key.length > 300) return null;
  const m = r.key.match(/^(.+):([^:]+):b(\d+):(A1|A2|B1|B2|C1|C2)$/);
  if (!m || !Array.isArray(r.notes)) return null;
  const notes = r.notes.map(n => sanitizeNote(n)).filter(Boolean).slice(0, 12);
  return { key: r.key, book_id: m[1], chapter_id: m[2], block_index: Number(m[3]), level: m[4], notes,
    provider: str(r.provider, 40), model: str(r.model, 120), created_at: Number.isFinite(r.created_at) ? r.created_at : Date.now() };
}
export function sanitizePhraseRecord(r) {
  if (!isObj(r) || typeof r.key !== "string" || r.key.length > 300) return null;
  if (r.key.startsWith("scene:")) {
    const m = r.key.match(/^scene:(.+):([^:]+):([^:]+):(ru|en)$/), scene = sanitizeScene(r.scene);
    if (!m || !scene) return null;
    return { key: r.key, book_id: m[1], chapter_id: m[2], chunk_id: m[3], explain_lang: m[4], scene, created_at: Number.isFinite(r.created_at) ? r.created_at : Date.now() };
  }
  if (r.key.startsWith("cs:")) {
    const m = r.key.match(/^cs:(.+):([^:]+):([^:]+):(ru|en)$/), cs = sanitizeConnected(r.cs);
    if (!m || !cs) return null;
    return { key: r.key, book_id: m[1], chapter_id: m[2], chunk_id: m[3], explain_lang: m[4], cs, created_at: Number.isFinite(r.created_at) ? r.created_at : Date.now() };
  }
  const m = r.key.match(/^(.+):([^:]+):([^:]+):(A1|A2|B1|B2|C1|C2):(ru|en)$/);
  const note = sanitizeNote(r.note);
  if (!m || !note) return null;
  return { key: r.key, book_id: m[1], chapter_id: m[2], chunk_id: m[3], level: m[4], note, created_at: Number.isFinite(r.created_at) ? r.created_at : Date.now() };
}


/* ---------------- v2.2: пример для тренажёра переноса и ключ кэша разбора фразы ---------------- */
export function sentenceHasTarget(sentence, word) {
  const w = String(word || "").trim();
  if (!w) return false;
  const esc = w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (new RegExp("(^|[^\\p{L}\\p{N}])" + esc + "(?=$|[^\\p{L}\\p{N}])", "iu").test(sentence)) return true;
  if (/\s/.test(w) || w.length < 5) return false;
  const stem = w.slice(0, Math.max(4, w.length - 2)).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp("(^|[^\\p{L}\\p{N}])" + stem + "[\\p{L}']*", "iu").test(sentence);
}
export function parseTransferJson(text, word) {
  const data = JSON.parse(extractJsonText(text));
  const s = isObj(data) && typeof data.sentence === "string" ? data.sentence.replace(/\s+/g, " ").trim() : "";
  const words = (s.match(/\S+/g) || []).length;
  if (s.length < 12 || s.length > 240) throw new AiParseError("Длина примера вне 12–240 символов.");
  if (words < 6 || words > 26) throw new AiParseError("Пример должен содержать 6–26 слов.");
  if (!sentenceHasTarget(s, word)) throw new AiParseError("Пример не содержит слово в нужной форме");
  return s;
}
export function phraseWordSlug(word) {
  const slug = String(word || "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}']+/gu, "_").replace(/^_+|_+$/g, "").slice(0, 40);
  return slug || "_full";
}
export const phraseCacheChunkId = (chunkId, word) => `${chunkId}~${phraseWordSlug(word)}`;

/* ---------------- v5.7: мост «Говорение ↔ Произношение» — голосовой ответ в конце главы ---------------- */
export const VOICE_BRIDGE_MIN_SEC = 45, VOICE_BRIDGE_MAX_SEC = 60;
/* v5.80: тот же строгий фильтр баллов, что и в IELTS Lab (ielts.js). */
const BAND_SCORE_RE = /\b(?:ielts\s*)?band\b[^.\n]{0,12}\d|\b[4-9](?:[.,]5)?\s*\/\s*9\b|\bbands?\s+score|(?:оценк[аи]|балл[ао]?в?)\s*[:—-]?\s*[0-9](?:[.,][05])?(?:\s*(?:из|\/)\s*9)?|(?:уров(?:ень|ня|не|ню|нем)|балл(?:а|ом|у|ы)?|оцен[а-яё]+|б[эе]нд[а-яё]*)[^.\n]{0,24}?[\s:—–-][4-9](?:[.,]5)?\s*(?:из|\/)\s*9(?!\d)|(?:уров(?:ень|ня|не|ню|нем)|б[эе]нд[а-яё]*)\s*[:—–-]?\s*[4-9][.,]5(?!\d)|(?:^|[\s(])[4-9][.,]5\s*из\s*9(?!\d)/i;
export const hasBandScore = text => BAND_SCORE_RE.test(String(text || ""));
const voiceNoBand = text => !hasBandScore(text);
export function buildVoiceBridgePrompts({ question = "", targets = [], level = "B2", explainLang = "ru" } = {}) {
  const words = (Array.isArray(targets) ? targets : []).map(w => String(w).trim()).filter(Boolean).slice(0, 6);
  const system = [
    "You are a calm speaking coach for a Russian-speaking learner (" + level + "). You hear a real 45-60 second spoken answer.",
    "Give QUALITATIVE feedback only. Do NOT give an IELTS band, grade, percentage or any numeric score.",
    "Return ONLY JSON: {\"coherence\": string, \"lexical_upgrade\": string, \"pronunciation\": string, \"next_step\": string}.",
    "coherence: how the ideas connect (1-2 sentences). lexical_upgrade: ONE concrete word or phrase the learner could upgrade, with a better option. pronunciation: 1-2 sounds or stress patterns actually heard. next_step: one small action.",
    explainLang === "en" ? "Write in English." : "Write the explanations in natural, calm Russian; quote English words as they are."
  ].join("\n");
  const user = `Question: ${String(question).slice(0, 300)}\nTarget words: ${words.join(", ") || "none"}\nListen to the attached audio and return the JSON.`;
  return { system, user };
}
export function parseVoiceBridgeFeedback(data) {
  const o = data && typeof data === "object" ? data : null;
  if (!o) return null;
  const pick = key => String(o[key] ?? "").replace(/\s+/g, " ").trim().slice(0, 400);
  const out = { coherence: pick("coherence"), lexical_upgrade: pick("lexical_upgrade"), pronunciation: pick("pronunciation"), next_step: pick("next_step") };
  if (!out.coherence && !out.lexical_upgrade && !out.pronunciation) return null;
  for (const key of Object.keys(out)) if (!voiceNoBand(out[key])) out[key] = "";
  return out;
}
export function voiceBridgeBlobToBase64(blob) {
  return new Promise((resolve, reject) => {
    try {
      const reader = new FileReader();
      reader.onload = () => { const text = String(reader.result || ""); const i = text.indexOf(","); resolve(i >= 0 ? text.slice(i + 1) : ""); };
      reader.onerror = () => reject(new Error("Не удалось прочитать запись."));
      reader.readAsDataURL(blob);
    } catch (error) { reject(error); }
  });
}

/* ---------------- Connected Speech ---------------- */
export function sanitizeConnected(raw) {
  if (!isObj(raw)) return null;
  const connected_text = str(raw.connected_text, 500);
  const items = [];
  for (const it of Array.isArray(raw.items) ? raw.items : []) {
    if (!isObj(it)) continue;
    const type = str(it.type, 20).toLowerCase(), fragment = str(it.fragment, 120), note = str(it.note, 240);
    if (!CS_TYPES.includes(type) || !fragment || !note) continue;
    items.push({ type, fragment, ipa: str(it.ipa, 120), note });
  }
  if (!connected_text || !items.length) return null;
  const stress_words = (Array.isArray(raw.stress_words) ? raw.stress_words : []).map(w => str(w, 40)).filter(Boolean).slice(0, 8);
  return stress_words.length ? { connected_text, items: items.slice(0, 5), stress_words } : { connected_text, items: items.slice(0, 5) };
}
export function parseConnectedJson(text) {
  const data = JSON.parse(extractJsonText(text));
  const cs = sanitizeConnected(isObj(data?.connected_speech) ? data.connected_speech : data);
  if (!cs) throw new AiParseError("Нет данных о беглой речи.");
  return cs;
}
export const csKey = (bookId, chapterId, chunkId, lang) => `cs:${bookId}:${chapterId}:${chunkId}:${lang}`;
export function buildConnectedSystemPrompt({ explainLang = "ru" } = {}) {
  return [
    "You are a British English phonetics coach. Return ONLY one JSON object, no prose, no markdown.",
    "Describe how the TARGET sentence is actually pronounced in natural connected British speech (RP / Modern RP), not citation forms.",
    "Schema: {\"connected_text\": the sentence with visible markup (pick‿it‿up, nex(t) day, did‿you → /dɪdʒu/), \"items\": [1 to 4 genuine phenomena {type: linking|elision|assimilation|weak_form, fragment, ipa: /.../, note: one short line}], \"stress_words\": [the key content words that carry sentence stress, in order]}.",
    "Never invent assimilation or elision if the sentence is short; only list real Modern RP phenomena. If the sentence has fewer real phenomena, return fewer items.",
    "type meanings: linking = sounds joined across words; elision = a sound dropped; assimilation = a sound changes under a neighbour; weak_form = function word reduced (schwa etc).",
    "Optional field \"l1_watchout\": at most ONE short line (in the requested language) about a likely Russian-L1 habit in THIS sentence (final devoicing, /θ/ /ð/ /ŋ/ /w/ /r/, aspiration, vowel length). Omit it if nothing applies.",
    explainLang === "en" ? "Write note in English." : "Write note in Russian; connected_text, fragment and ipa stay in English/IPA."
  ].join("\n");
}
export function buildConnectedUserPrompt(chunk) { return `TARGET sentence:\n${chunk.text}\n\nReturn JSON: {"connected_text": "...", "items": [...]}`; }

/* Проигрывание фразы на 0.80× с гарантированным восстановлением скорости. */
export function createSlowPlayback({ audio, dictionary, hasAudio, rate = SLOW_RATE, tailMs = SLOW_TAIL_MS, setIntervalFn = setInterval, clearIntervalFn = clearInterval }) {
  let run = null;
  const api = {
    get active() { return Boolean(run); },
    stop() {
      const r = run; if (!r) return false;
      run = null;
      clearIntervalFn(r.timer);
      r.el?.removeEventListener?.("timeupdate", r.tick);
      for (const [ev, fn] of r.guards) r.el?.removeEventListener?.(ev, fn);
      try { audio.pause(); } catch { /* уже на паузе */ }
      try { audio.setRate(r.prevRate); } catch { /* ниже — прямой откат */ }
      if (r.el && r.el.playbackRate !== r.prevRate) r.el.playbackRate = r.prevRate;
      return true;
    },
    async start(chunk, opts = {}) {
      const useRate = Number.isFinite(opts.rate) ? opts.rate : rate, useTail = Number.isFinite(opts.tailMs) ? opts.tailMs : tailMs;
      api.stop(); dictionary?.cancelSpeech?.();
      const ok = typeof hasAudio === "function" ? await hasAudio() : true;
      if (!ok || !Number.isFinite(chunk?.start_ms) || !Number.isFinite(chunk?.end_ms)) {
        await dictionary?.speak?.(opts.ttsText || chunk.text, { rate: useRate }); return "tts";
      }
      const el = audio.el, prevRate = el.playbackRate;
      const r = { el, prevRate, timer: 0, guards: [], tick: null };
      run = r;
      const end = chunk.end_ms + useTail;
      r.tick = () => { if (run === r && audio.timeMs >= end) api.stop(); };
      try {
        audio.setRate(useRate);
        audio.seekMs(chunk.start_ms, { manual: false });
        r.timer = setIntervalFn(r.tick, 25);
        el.addEventListener?.("timeupdate", r.tick);
        await audio.play();
        /* внешняя пауза/перемотка — только откат скорости */
        const external = () => { if (run === r) api.stop(); };
        for (const ev of ["pause", "emptied"]) { el.addEventListener?.(ev, external); r.guards.push([ev, external]); }
      } catch (error) { api.stop(); throw error; }
      return "audio";
    }
  };
  return api;
}

/* ---------------- Микро-пересказ ---------------- */
export const recapKey = (bookId, chapterId, level) => `${bookId}:${chapterId}:${level}`;
export function countWords(text) { return (String(text || "").match(/[\p{L}\p{N}'’-]+/gu) || []).length; }

export function buildChapterDigest(chunks, maxWords = 380) {
  const list = (Array.isArray(chunks) ? chunks : []).filter(c => c && c.type !== "chapter_header" && c.text);
  const total = list.reduce((n, c) => n + countWords(c.text), 0);
  let picked = list;
  if (total > maxWords && list.length > 6) {
    const step = Math.ceil(total / maxWords), tail = new Set(list.slice(-3));
    picked = list.filter((c, i) => i % step === 0 || tail.has(c));
  }
  const out = []; let used = 0;
  for (const c of picked) { const w = countWords(c.text); if (used + w > maxWords * 1.3) break; out.push(c.text); used += w; }
  return out.join(" ");
}

export function pickRecapTargets({ cards = [], notes = [], bookId, chapterId, max = 3 }) {
  const out = [], seen = new Set();
  const add = w => { const v = str(w, 60), k = v.toLowerCase(); if (v && !seen.has(k) && out.length < max) { seen.add(k); out.push(v); } };
  const mine = cards.filter(c => c && c.book_id === bookId && c.status !== "known" && c.status !== "queued" && !(c.tags || []).includes("IELTS-recap-skip"))
    .sort((a, b) => (Number(b.chapter_id === chapterId) - Number(a.chapter_id === chapterId)) || ((b.updated_at || 0) - (a.updated_at || 0)));
  for (const c of mine.slice(0, 2)) add(c.lemma || c.surface);
  for (const n of [...notes].sort((a, b) => b.priority - a.priority)) { add(n.pattern?.template || n.quote); }
  for (const c of mine.slice(2)) add(c.lemma || c.surface);
  return out;
}

export function buildRecapTaskPrompts({ level, digest, targets }) {
  return {
    system: ["You are an English speaking coach. Return ONLY one JSON object, no markdown.",
      `Learner level: ${level}. Ask ONE short analytical question in the style of IELTS Speaking Part 3 about the chapter digest (why did it happen / how does a character feel or change / what might happen if…), not a plain recall of facts. It must be answerable in 2–4 English sentences and be written in English.`,
      "Schema: {\"question\": string, \"target_words\": [2-3 words or sentence frames the learner should try to use]}.",
      targets.length ? `Prefer these targets if they fit: ${targets.join(", ")}.` : "Choose 2–3 useful words/frames from the digest."].join("\n"),
    user: `CHAPTER DIGEST:\n${digest}\n\nReturn JSON.`
  };
}
export function buildRecapReviewPrompts({ level, explainLang, digest, question, targets, answer }) {
  const ru = explainLang !== "en";
  return {
    system: ["You are a kind but precise English coach. Return ONLY one JSON object, no markdown.",
      `Learner level: ${level}. Judge the answer for meaning against the chapter digest, and for language at that level.`,
      "Schema: {\"praise\": [0-2 specific strengths, only if real], \"native_version\": how a native speaker would say it (natural, not formal), \"fixes\": [0-3 of {original, better, reason}], \"upgrade\"?: string, \"useful_pattern\"?: {template, examples_en: [2 items]}}.",
      BAND8_RUBRIC,
      "Do not add praise for its own sake. If the answer has no errors, keep fixes empty and put into upgrade ONE specific Band 8.0 range or collocation improvement for this answer.",
      ru ? "LANGUAGE: praise, upgrade and fixes[].reason in Russian; native_version, fixes[].original/better, useful_pattern in English."
        : "LANGUAGE: everything in English.",
      "Russian-L1 lens: watch for omitted articles (a/the), literal calques (actual, depends from, explain me, make a photo, feel myself), unhedged categorical claims, and filler overload (like, you know, basically). Mention them only if they really appear.",
      "Never invent errors; if the answer is fine, fixes may be empty. Each fixes[].original MUST be an exact, continuous substring of the learner's answer.",
      "Do NOT give any IELTS band score, grade or numeric rating anywhere in the output. Judge word choice, collocations and naturalness; be specific and brief."].join("\n"),
    user: `CHAPTER DIGEST:\n${digest}\n\nQUESTION: ${question}\nTARGETS: ${targets.join(", ")}\nLEARNER ANSWER:\n${answer}\n\nReturn JSON.`
  };
}

export function sanitizeRecapTask(raw) {
  if (!isObj(raw)) return null;
  const question = str(raw.question, 320);
  const words = (Array.isArray(raw.target_words) ? raw.target_words : []).map(w => str(w, 60)).filter(Boolean).slice(0, 4);
  return question && words.length ? { question, target_words: words } : null;
}
const BAND_EN_RE = /\b(?:ielts\s*)?band(?:\s*score)?\s*[:—-]?\s*[0-9](?:[.,][05])?/i;
const hasBandText = s => BAND_EN_RE.test(s) || hasBandScore(s);
const normApos = text => String(text || "").replace(/[’‘]/g, "'");
export function sanitizeRecapReview(raw, answer = null) {
  if (!isObj(raw)) return null;
  /* v5.6 (P0-05): типографические апострофы не должны ломать поиск цитаты — как в quoteInChunk(). */
  const haystack = typeof answer === "string" && answer.trim() ? normApos(answer).replace(/\s+/g, " ").toLocaleLowerCase() : null;
  const native_version = str(raw.native_version, 800);
  if (!native_version) return null;
  const praiseSrc = Array.isArray(raw.praise) ? raw.praise : (raw.praise ? [raw.praise] : []);
  const fixes = [];
  for (const f of Array.isArray(raw.fixes) ? raw.fixes : []) {
    if (!isObj(f)) continue;
    const original = str(f.original, 300), better = str(f.better, 300);
    if (original && better && (!haystack || haystack.includes(normApos(original).replace(/\s+/g, " ").toLocaleLowerCase()))) { const reason = str(f.reason, 300); fixes.push({ original, better, reason: hasBandText(reason) ? "" : reason }); }
  }
  const review = { praise: praiseSrc.map(p => str(p, 320)).filter(p => p && !hasBandText(p)).slice(0, 2), native_version, fixes: fixes.slice(0, 3) };
  const upgrade = str(raw.upgrade, 320);
  if (upgrade && !hasBandText(upgrade)) review.upgrade = upgrade;
  if (isObj(raw.useful_pattern) && str(raw.useful_pattern.template, 140)) {
    review.useful_pattern = { template: str(raw.useful_pattern.template, 140),
      examples_en: (Array.isArray(raw.useful_pattern.examples_en) ? raw.useful_pattern.examples_en : []).map(e => str(e, 200)).filter(Boolean).slice(0, 3) };
  }
  return review;
}
export function parseRecapTask(text) {
  const v = sanitizeRecapTask(JSON.parse(extractJsonText(text)));
  if (!v) throw new AiParseError("Нет вопроса в ответе."); return v;
}
export function parseRecapReview(text, answer = null) {
  const v = sanitizeRecapReview(JSON.parse(extractJsonText(text)), answer);
  if (!v) throw new AiParseError("Нет разбора ответа."); return v;
}
export function sanitizeRecapRecord(r) {
  if (!isObj(r) || typeof r.key !== "string" || r.key.length > 300) return null;
  const m = r.key.match(/^(.+):([^:]+):(A1|A2|B1|B2|C1|C2)$/);
  const task = sanitizeRecapTask(r.task);
  if (!m || !task) return null;
  const rec = { key: r.key, book_id: m[1], chapter_id: m[2], level: m[3], task, answer: str(r.answer, 1200),
    created_at: Number.isFinite(r.created_at) ? r.created_at : Date.now(), updated_at: Number.isFinite(r.updated_at) ? r.updated_at : Date.now() };
  const review = sanitizeRecapReview(r.review, rec.answer); if (review) rec.review = review;
  if (r.explain_lang === "en" || r.explain_lang === "ru") rec.explain_lang = r.explain_lang;
  return rec;
}
export function buildRecapIeltsCard(pattern, { bookId, chapterId, lastChunk, nativeVersion }) {
  return {
    lemma: pattern.template, surface: pattern.template, en_def: nativeVersion || pattern.template,
    en_example: pattern.examples_en?.[0] || "", context: lastChunk?.text || "", context_ru: lastChunk?.ru || "", translation: "",
    book_id: bookId, chapter_id: chapterId, chunk_id: lastChunk?.id || "",
    audio_start_ms: lastChunk?.start_ms || 0, audio_end_ms: lastChunk?.end_ms || 0, tags: ["IELTS"]
  };
}

/* ---------------- Импорт: собственный формат + Colab ai_notes/ch_XXX.json ---------------- */
export function normalizeNotesPackage(obj, defaultLevel = "B2") {
  if (!isObj(obj)) return [];
  const lvl = v => (LEVELS.includes(v) ? v : defaultLevel);
  const out = [];
  if (isObj(obj.chapters)) {
    for (const [chapterId, body] of Object.entries(obj.chapters)) {
      const notes = Array.isArray(body) ? body : body?.notes;
      if (Array.isArray(notes)) out.push({ bookId: str(obj.book_id, 80), chapterId, level: lvl(body?.level ?? obj.level), notes });
    }
  } else if (Array.isArray(obj.notes) && obj.chapter_id) {
    out.push({ bookId: str(obj.book_id, 80), chapterId: str(obj.chapter_id, 60), level: lvl(obj.level), notes: obj.notes });
  }
  return out.filter(p => p.bookId && /^[A-Za-z0-9_-]+$/.test(p.chapterId));
}

export async function importColabPackage(cache, obj, { resolveChunks, defaultLevel = "B2" } = {}) {
  const pk = normalizeNotesPackage(obj, defaultLevel);
  const res = { blocks: 0, phrases: 0, recaps: 0, skipped: 0, chapters: 0, missingChapters: [], touched: [] };
  if (!pk.length) throw new Error("Файл не похож на пакет ИИ-заметок.");
  for (const p of pk) {
    const chunks = await resolveChunks?.(p.bookId, p.chapterId);
    if (!chunks?.length) { res.missingChapters.push(`${p.bookId}/${p.chapterId}`); continue; }
    const blocks = buildChapterBlocks(chunks), where = new Map();
    for (const b of blocks) for (const it of b.items) where.set(it.id, b.index);
    const per = new Map(blocks.map(b => [b.index, []]));
    for (const raw of p.notes) {
      const n = sanitizeNote(raw);
      if (!n || !where.has(n.chunk_id)) { res.skipped++; continue; }
      per.get(where.get(n.chunk_id)).push(n);
    }
    for (const [idx, list] of per) {
      const key = blockKey(p.bookId, p.chapterId, idx, p.level), ex = await cache.getBlock(key);
      const merged = [...(ex?.notes || [])];
      for (const n of list) if (!merged.some(x => x.chunk_id === n.chunk_id && x.pattern_tag === n.pattern_tag)) merged.push(n);
      await cache.putBlock({ bookId: p.bookId, chapterId: p.chapterId, blockIndex: idx, level: p.level, notes: merged.sort((a, b) => b.priority - a.priority).slice(0, 12), provider: ex?.provider || "colab", model: ex?.model || "import" });
      res.blocks++;
    }
    res.chapters++; res.touched.push({ bookId: p.bookId, chapterId: p.chapterId, level: p.level });
  }
  return res;
}


/* ---------------- v1.4Б: «Напомнить сцену» ---------------- */
export const SCENE_CONTEXT_CHUNKS = 12;
export const sceneKey = (bookId, chapterId, chunkId, lang) => `scene:${bookId}:${chapterId}:${chunkId}:${lang}`;
export function sanitizeScene(raw) {
  if (!isObj(raw)) return null;
  const summary = str(raw.summary, 600);
  return summary ? { summary } : null;
}
export function parseSceneJson(text) {
  const data = JSON.parse(extractJsonText(text));
  const scene = sanitizeScene(data);
  if (!scene) throw new AiParseError("Нет поля summary.");
  return scene;
}
export function buildSceneSystemPrompt({ explainLang = "ru" } = {}) {
  return [
    "You help a reader who returns to an audiobook after a long break. Return ONLY one JSON object: {\"summary\": string}.",
    "Using ONLY the preceding chunks, write 1–2 short, clear sentences reminding what is happening in the scene right now: who is present, what they are doing or discussing.",
    "NO spoilers: never speculate about or reveal anything beyond the given text. No quotes, no lists.",
    "Keep character names exactly as written in the book text: never translate, transliterate or alter them.",
    explainLang === "en" ? "Write the summary in simple English." : "Write the summary in Russian."
  ].join("\n");
}
export function sceneContext(chunks, chunkIndex, limit = SCENE_CONTEXT_CHUNKS) {
  const list = Array.isArray(chunks) ? chunks : [], out = [];
  for (let i = Math.min(chunkIndex, list.length) - 1; i >= 0 && out.length < limit; i--) {
    if (list[i] && list[i].type !== "chapter_header" && list[i].text) out.unshift(list[i]);
  }
  if (!out.length && list[chunkIndex]?.text) out.push(list[chunkIndex]);
  return out;
}
export function buildSceneUserPrompt(chunks, chunkIndex) {
  const ctx = sceneContext(chunks, chunkIndex);
  return `PRECEDING CHUNKS (oldest first):\n${ctx.map(c => `(${c.speaker || "NARRATOR"}): ${c.text}`).join("\n")}\n\nReturn JSON: {"summary": "..."}`;
}

/* v2.4: записи IELTS-тренажёра (ielts_drills). Только белый список полей, без ключей и личных заметок. */
export function sanitizeDrillRecord(r) {
  if (!isObj(r) || typeof r.key !== "string" || r.key.length > 300) return null;
  const m = r.key.match(/^drill:(collocation_cloze|paraphrase_match|speaking_prompt|register_upgrade):(.+):v1$/);
  if (!m || r.type !== m[1] || !isObj(r.payload)) return null;
  const ne = v => typeof v === "string" && v.trim().length > 0, p = r.payload;
  const okPayload = r.type === "collocation_cloze" ? ne(p.stem) && ne(p.answer) && Array.isArray(p.distractors) && p.distractors.length === 3 && p.distractors.every(d => isObj(d) && ne(d.word))
    : r.type === "paraphrase_match" ? ne(p.passage) && Array.isArray(p.options) && p.options.length === 3 && p.options.every(o => isObj(o) && ne(o.text) && typeof o.is_correct === "boolean")
    : r.type === "speaking_prompt" ? ne(p.question_en) && Array.isArray(p.target_lemmas) && p.target_lemmas.length > 0 && p.target_lemmas.every(ne)
    : ne(p.b1_sentence) && ne(p.model_c1);
  if (!okPayload) return null;
  let size = 0; try { size = JSON.stringify(r.payload).length; } catch { return null; }
  if (size > 8000) return null;
  const ts = v => (Number.isFinite(v) && v >= 0 ? v : 0);
  return { key: r.key, type: r.type, card_key: str(r.card_key, 300), sense_id: str(r.sense_id, 120), payload: JSON.parse(JSON.stringify(r.payload)),
    verified: r.verified === true, provider: str(r.provider, 60), model: str(r.model, 120), created_at: ts(r.created_at), last_used_at: ts(r.last_used_at) };
}

export class AiCache {
  constructor(backend) { this.backend = backend; }
  getBlock(key) { return this.backend.get("blocks", key); }
  async putBlock({ bookId, chapterId, blockIndex, level, notes, provider, model, revision = "" }) {
    const rec = { key: blockKey(bookId, chapterId, blockIndex, level), book_id: bookId, chapter_id: chapterId, block_index: blockIndex, level, notes, provider, model, revision, created_at: Date.now() };
    await this.backend.put("blocks", rec); return rec;
  }
  getPhrase(key) { return this.backend.get("phrases", key); }
  async putPhrase({ bookId, chapterId, chunkId, level, explainLang, note }) {
    const rec = { key: phraseKey(bookId, chapterId, chunkId, level, explainLang), book_id: bookId, chapter_id: chapterId, chunk_id: chunkId, level, note, created_at: Date.now() };
    await this.backend.put("phrases", rec); return rec;
  }
  async chapterBlocks(bookId, chapterId, level) {
    const rows = await this.backend.range("blocks", `${bookId}:${chapterId}:b`);
    return rows.filter(r => r.level === level);
  }
  /* v2.9: точечно удаляет блоки только этой книги/главы/уровня; phrases, recaps и IELTS не затрагивает. */
  async deleteChapterBlocks(bookId, chapterId, level) {
    const rows = await this.chapterBlocks(bookId, chapterId, level);
    for (const r of rows) await this.backend.del("blocks", r.key);
    return rows.length;
  }
  getCs(key) { return this.backend.get("phrases", key); }
  async putCs({ bookId, chapterId, chunkId, explainLang, cs }) {
    const rec = { key: csKey(bookId, chapterId, chunkId, explainLang), book_id: bookId, chapter_id: chapterId, chunk_id: chunkId, explain_lang: explainLang, cs, created_at: Date.now() };
    await this.backend.put("phrases", rec); return rec;
  }
  getScene(key) { return this.backend.get("phrases", key); }
  async putScene({ bookId, chapterId, chunkId, explainLang, scene }) {
    const rec = { key: sceneKey(bookId, chapterId, chunkId, explainLang), book_id: bookId, chapter_id: chapterId, chunk_id: chunkId, explain_lang: explainLang, scene, created_at: Date.now() };
    await this.backend.put("phrases", rec); return rec;
  }
  getRecap(key) { return this.backend.get("recaps", key); }
  async putRecap(rec) {
    const clean = sanitizeRecapRecord({ ...rec, updated_at: Date.now() });
    if (!clean) throw new Error("Некорректная запись пересказа.");
    await this.backend.put("recaps", clean); return clean;
  }
  async listDrills() { return (await this.backend.all("ielts_drills")).map(sanitizeDrillRecord).filter(Boolean); }
  async putDrills(items) { const recs = (Array.isArray(items) ? items : []).map(sanitizeDrillRecord).filter(Boolean); if (!recs.length) return 0; return this.backend.putMany("ielts_drills", recs); }
  async deleteDrill(key) { await this.backend.del("ielts_drills", String(key)); }
  async clearDrills() { for (const r of await this.backend.all("ielts_drills")) await this.backend.del("ielts_drills", r.key); }
  async stats() { return { blocks: await this.backend.count("blocks"), phrases: await this.backend.count("phrases"), recaps: await this.backend.count("recaps"), ielts_drills: await this.backend.count("ielts_drills") }; }
  async exportData() {
    return { schema: "ear_ai_notes", version: 3, exported_at: new Date().toISOString(),
      ielts_drills: (await this.backend.all("ielts_drills")).map(sanitizeDrillRecord).filter(Boolean),
      recaps: (await this.backend.all("recaps")).map(sanitizeRecapRecord).filter(Boolean),
      blocks: (await this.backend.all("blocks")).map(sanitizeBlockRecord).filter(Boolean),
      phrases: (await this.backend.all("phrases")).map(sanitizePhraseRecord).filter(Boolean) };
  }
  async importData(obj) {
    if (!isObj(obj) || obj.schema !== "ear_ai_notes" || !Array.isArray(obj.blocks || []) || !Array.isArray(obj.phrases || [])) throw new Error("Файл не похож на экспорт ИИ-заметок.");
    let blocks = 0, phrases = 0, recaps = 0, skipped = 0, ielts_drills = 0;
    if (obj.version !== undefined && ![1, 2, 3].includes(obj.version)) throw new Error("Неподдерживаемая версия файла ИИ-заметок.");
    for (const raw of Array.isArray(obj.ielts_drills) ? obj.ielts_drills : []) {
      const rec = sanitizeDrillRecord(raw); if (!rec) { skipped++; continue; }
      const ex = await this.backend.get("ielts_drills", rec.key);
      if (!ex || Math.max(ex.created_at || 0, ex.last_used_at || 0) <= Math.max(rec.created_at, rec.last_used_at)) { await this.backend.put("ielts_drills", rec); ielts_drills++; }
    }
    for (const raw of Array.isArray(obj.recaps) ? obj.recaps : []) {
      const rec = sanitizeRecapRecord(raw); if (!rec) { skipped++; continue; }
      const ex = await this.backend.get("recaps", rec.key);
      if (!ex || ex.updated_at <= rec.updated_at) { await this.backend.put("recaps", rec); recaps++; }
    }
    for (const raw of obj.blocks || []) {
      const rec = sanitizeBlockRecord(raw); if (!rec) { skipped++; continue; }
      const ex = await this.backend.get("blocks", rec.key);
      if (!ex || ex.created_at <= rec.created_at) { await this.backend.put("blocks", rec); blocks++; }
    }
    for (const raw of obj.phrases || []) {
      const rec = sanitizePhraseRecord(raw); if (!rec) { skipped++; continue; }
      const ex = await this.backend.get("phrases", rec.key);
      if (!ex || ex.created_at <= rec.created_at) { await this.backend.put("phrases", rec); phrases++; }
    }
    return { blocks, phrases, recaps, ielts_drills, skipped };
  }
  /* Оба формата: ear_ai_notes и пакет Colab (ai_notes/ch_XXX.json). */
  async importNotes(obj, opts = {}) {
    if (isObj(obj) && obj.schema === "ear_ai_notes") return { format: "ear_ai_notes", ...(await this.importData(obj)) };
    return { format: "colab", ...(await importColabPackage(this, obj, opts)) };
  }
  clear() { return this.backend.clear(); }
}

/* ---------------- последовательная очередь ---------------- */
export const delay = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
  const t = setTimeout(resolve, ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); reject(Object.assign(new Error("aborted"), { name: "AbortError" })); }, { once: true });
});

export class PrefetchQueue {
  constructor({ isAsleep, gapMs = QUEUE_GAP_MS, sleep = delay, onChange = null }) {
    this.isAsleep = isAsleep; this.gapMs = gapMs; this.sleep = sleep; this.onChange = onChange;
    this.lastRequestAt = new Map();
    this.jobs = []; this.keys = new Set(); this.running = false; this.controller = new AbortController();
    this.current = null; this.idle = Promise.resolve();
    this.holds = 0; this.waiters = new Set();
  }
  /* v1.9: ручной запрос пользователя ставит фон на паузу (текущая задача дорабатывает, новые не стартуют). Возвращает release(). */
  hold() {
    this.holds++; let done = false;
    return () => {
      if (done) return; done = true; this.holds = Math.max(0, this.holds - 1);
      if (!this.holds) for (const w of [...this.waiters]) w();
    };
  }
  waitHolds(signal, maxMs = HOLD_MAX_MS) {
    if (!this.holds) return Promise.resolve();
    return new Promise(resolve => {
      let timer = 0;
      const finish = () => { clearTimeout(timer); this.waiters.delete(finish); signal?.removeEventListener?.("abort", finish); resolve(); };
      timer = setTimeout(() => { this.holds = 0; finish(); }, maxMs);
      this.waiters.add(finish); signal?.addEventListener?.("abort", finish, { once: true });
    });
  }
  get held() { return this.holds > 0; }
  emit() { try { this.onChange?.(); } catch { /* UI не ломает очередь */ } }
  enqueue(key, run, meta = null) {
    if (this.isAsleep() || this.keys.has(key)) return false;
    this.keys.add(key); this.jobs.push({ key, run, meta });
    if (!this.running) this.idle = this.loop();
    this.emit();
    return true;
  }
  /* Оставляет в очереди только ждущие задачи из keep (текущая выполняется до конца). */
  retain(keep) {
    this.jobs = this.jobs.filter(j => keep.has(j.key));
    this.keys = new Set(this.jobs.map(j => j.key)); if (this.current) this.keys.add(this.current.key);
    this.emit();
  }
  abort() {
    this.controller.abort(); this.controller = new AbortController();
    this.jobs = []; this.keys.clear(); this.current = null; this.emit();
  }
  async loop() {
    this.running = true;
    const { signal } = this.controller;
    try {
      while (this.jobs.length) {
        if (this.isAsleep()) { this.jobs = []; this.keys.clear(); break; }
        if (this.holds) { await this.waitHolds(signal); if (signal.aborted) break; if (!this.jobs.length) break; }
        const job = this.jobs.shift();
        this.current = job; this.emit();
        let network = false, provider = "";
        try {
          const result = await job.run(signal);
          network = result?.network === true;
          provider = String(result?.provider || job.meta?.provider || "");
        } catch (error) { if (error?.name === "AbortError") break; network = true; provider = String(job.meta?.provider || ""); }
        finally { this.keys.delete(job.key); this.current = null; this.emit(); }
        if (network && this.jobs.length) {
          const last = this.lastRequestAt.get(provider) || 0;
          const wait = provider ? providerQueueWait(provider, last) : (last ? Math.max(0, this.gapMs - (Date.now() - last)) : 0);
          if (wait > 0) await this.sleep(wait, signal);
          this.lastRequestAt.set(provider, Date.now());
        }
      }
    } catch { /* abort */ }
    finally { this.running = false; this.current = null; this.emit(); }
  }
}

/* ---------------- IELTS-карточка ---------------- */
export function buildIeltsCard(note, { bookId, chapterId, chunk }) {
  const p = note.pattern;
  return {
    lemma: p.template, surface: note.quote || p.template, en_def: note.explanation || note.hook,
    en_example: p.examples_en?.[0] || "", context: chunk.text, context_ru: chunk.ru || "", translation: note.hook,
    book_id: bookId, chapter_id: chapterId, chunk_id: chunk.id,
    audio_start_ms: chunk.start_ms || 0, audio_end_ms: chunk.end_ms || 0, tags: ["IELTS"]
  };
}

/* ---------------- Store настроек ---------------- */
export class AiStore {
  constructor(storage) {
    this.storage = storage; this.options = normalizeAiSettings(); this.queue = Promise.resolve(); this.listeners = new Set();
    this.ready = storage.get("settings", "ai").then(r => { this.options = normalizeAiSettings(r?.value); }).catch(() => {});
  }
  subscribe(cb) { this.listeners.add(cb); return () => this.listeners.delete(cb); }
  update(patch) {
    this.queue = this.queue.catch(() => {}).then(async () => {
      await this.ready;
      const current = normalizeAiSettings((await this.storage.get("settings", "ai"))?.value || this.options);
      let p = typeof patch === "function" ? patch(current) : patch;
      if (isObj(p) && "consentAccepted" in p && !("consentState" in p)) p = { ...p, consentState: p.consentAccepted === true ? "accepted" : "unset" };
      const next = normalizeAiSettings({ ...current, ...p });
      await this.storage.put("settings", { key: "ai", value: next });
      this.options = next;
      for (const l of this.listeners) l(next);
      return next;
    });
    return this.queue;
  }
  async reload() {
    await this.queue.catch(() => {});
    this.options = normalizeAiSettings((await this.storage.get("settings", "ai"))?.value);
    for (const l of this.listeners) l(this.options);
    return this.options;
  }
}

/* ======================= UI ======================= */
const $el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const TYPE_LABELS = { grammar: "Грамматика", collocation: "Сочетаемость", idiom: "Идиома", punctuation: "Пунктуация", tone: "Тон", culture: "Культура", false_friend: "Ложный друг" };
const LEVEL_LABELS = {
  A1: "A1 — Начальный", A2: "A2 — Элементарный", B1: "B1 — Средний",
  B2: "B2 — Выше среднего", C1: "C1 — Продвинутый (ориентир под IELTS)", C2: "C2 — Мастер / Литература"
};


/* ---------------- v2.0: голосовой микро-Output ---------------- */
export const PRACTICE_VERDICTS = Object.freeze({ natural: "Естественный вариант", bookish: "Допустимо, но звучит книжно", error: "Есть ошибка" });
export function buildPracticePrompts({ level = "B2", explainLang = "ru", template = "", quote = "", sentence = "" } = {}) {
  const ru = explainLang !== "en";
  return {
    system: [
      "You are a strict but kind English tutor. Return ONLY one JSON object, no prose, no markdown.",
      `Learner level: ${level}. The learner wrote ONE own sentence using the frame given. Judge only that sentence.`,
      'Schema: {"verdict": "natural" | "bookish" | "error", "good": "one short line about what works", "fix": "one minimal targeted correction (quote the fragment and the better version) or empty string if natural"}.',
      "Explicitly judge register fit: does the sentence sound natural in speech, or too bookish / bureaucratic (verdict \"bookish\")? A grammatical error means \"error\".",
      "Russian-L1 lens: article omission (a/the), calques (actual, depends from, explain me, make a photo, feel myself), categorical claims without hedging, filler overload (like, you know, basically). Use it only when visible.",
      "In fix, quote the exact problematic fragment copied verbatim from the learner sentence, then the better version. Do NOT rewrite the whole thought. Do NOT give any IELTS band score or numeric grade.",
      ru ? '"good" and "fix" explanations MUST be in Russian; English fragments stay in English.' : '"good" and "fix" MUST be in English.'
    ].join("\n"),
    user: `FRAME: ${str(template, 140)}\nORIGINAL QUOTE (context): ${str(quote, 240)}\nLEARNER SENTENCE: ${str(sentence, 400)}`
  };
}
export function parsePracticeReview(text) {
  const v = JSON.parse(extractJsonText(text));
  if (!isObj(v)) throw new AiParseError("Нет разбора.");
  const verdict = ["natural", "bookish", "error"].includes(v.verdict) ? v.verdict : "";
  if (!verdict) throw new AiParseError("Нет вердикта.");
  return { verdict, good: str(v.good, 240), fix: str(v.fix, 300) };
}
export const DICTATION_FALLBACK = "Используйте микрофон на клавиатуре Android для диктовки на английском";
export const DICTATION_MESSAGES = Object.freeze({
  denied: "Нет доступа к микрофону: разрешите его для сайта в настройках Chrome или диктуйте микрофоном клавиатуры Android.",
  "no-speech": "Речь не услышана. Попробуйте ещё раз ближе к микрофону.",
  network: "Нет сети для распознавания речи. " + DICTATION_FALLBACK,
  unsupported: DICTATION_FALLBACK,
  error: DICTATION_FALLBACK
});
export function dictationErrorKind(code) {
  if (code === "not-allowed" || code === "service-not-allowed") return "denied";
  if (code === "no-speech") return "no-speech";
  if (code === "network") return "network";
  return "error";
}
/* v2.2: единый адаптер диктовки. attachDictation(btn, input, { lang, continuous, onState, onText, dialogEl, status, win, maxMs }).
   Старая форма attachDictation({ textarea, button, status }) тоже поддерживается. Экспортируется как earApp.aiTutor.attachDictation. */
/* v2.5: Android Chrome в continuous-режиме нередко повторяет уже финализированный текст внутри следующего сегмента:
   если новый сегмент начинается с предыдущего, предыдущий заменяется, а не дописывается. */
export function joinTranscripts(parts) {
  const out = [];
  for (const raw of parts || []) {
    const seg = String(raw || "").trim(); if (!seg) continue;
    const prev = out[out.length - 1];
    if (prev && prev.length >= 4 && seg.toLocaleLowerCase().startsWith(prev.toLocaleLowerCase())) out[out.length - 1] = seg;
    else if (prev && seg.length >= 4 && prev.toLocaleLowerCase().endsWith(seg.toLocaleLowerCase())) continue;
    else out.push(seg);
  }
  return out.join(" ");
}
export function attachDictation(arg1, arg2, arg3 = {}) {
  let btn = arg1, input = arg2, opts = arg3 || {};
  if (arg1 && typeof arg1.addEventListener !== "function" && (arg1.button || arg1.textarea)) { opts = arg1; btn = arg1.button; input = arg1.textarea; }
  const win = opts.win || globalThis.window;
  const doc = win?.document || globalThis.document;
  const Ctor = win?.SpeechRecognition || win?.webkitSpeechRecognition;
  const lang = opts.lang || "en-US", continuous = opts.continuous === true, maxMs = Number.isFinite(opts.maxMs) ? opts.maxMs : 120000;
  const label = btn.textContent;
  let rec = null, base = "", on = false, userStop = false, fatal = false, noSpeech = 0, restartTimer = 0, limitTimer = 0, session = 0;
  const bound = new Set();
  const cap = text => text.slice(0, input.maxLength > 0 ? input.maxLength : 1200);
  const emit = (state, info = {}) => { try { opts.onState?.(state, info); } catch { /* UI не ломает диктовку */ } };
  const say = (kind) => {
    const text = DICTATION_MESSAGES[kind] || DICTATION_FALLBACK;
    if (opts.status) opts.status.textContent = text;
    emit("error", { kind, message: text });
  };
  const paint = active => {
    btn.textContent = active ? "⏹ Остановить" : label;
    btn.setAttribute("aria-pressed", String(active));
    /* v5.6 (P1-08): Android continuous перезапускается и затирал ручной ввод — на время слушания поле только для чтения. */
    try { input.readOnly = Boolean(active); } catch { /* поле без readOnly */ }
  };
  const release = () => {
    on = false; userStop = false; session++;
    clearTimeout(restartTimer); restartTimer = 0; clearTimeout(limitTimer); limitTimer = 0;
    const r = rec; rec = null;
    if (r) { r.onresult = r.onerror = r.onend = null; try { r.abort?.(); } catch { /* уже остановлено */ } }
    paint(false);
  };
  const finish = () => { const was = on; release(); if (was) emit("idle"); };
  const abort = () => { if (rec || on) finish(); };
  const bindDialog = () => {
    const dlg = opts.dialogEl || btn.closest?.("dialog");
    if (!dlg || bound.has(dlg)) return;
    bound.add(dlg); dlg.addEventListener("close", abort);
  };
  const begin = () => {
    const mySession = session;
    const r = new Ctor(); rec = r;
    r.lang = lang; r.interimResults = true; r.continuous = continuous;
    r.onresult = e => {
      if (mySession !== session) return;
      const segs = [];
      for (let i = 0; i < e.results.length; i++) segs.push(e.results[i][0]?.transcript || "");
      const t = continuous ? joinTranscripts(segs) : segs.join("");
      if (t.trim()) noSpeech = 0;
      input.value = cap(base + t.replace(/^\s+/, ""));
      input.dispatchEvent(new Event("input"));
      try { opts.onText?.(input.value, { final: Boolean(e.results[e.results.length - 1]?.isFinal) }); } catch { /* ok */ }
    };
    r.onerror = e => {
      if (mySession !== session) return;
      const kind = dictationErrorKind(e?.error);
      if (e?.error === "aborted") return;
      if (kind === "no-speech" && continuous && !userStop && ++noSpeech < 3) return;
      fatal = true; finish(); say(kind);
      try { input.focus(); } catch { /* ok */ }
    };
    r.onend = () => {
      if (mySession !== session) return;
      if (continuous && on && !userStop && !fatal) {
        /* Android Chrome обрывает continuous после коротких пауз: берём накопленный текст как новую основу и перезапускаем. */
        base = input.value ? input.value.replace(/\s+$/, "") + " " : "";
        rec = null; clearTimeout(restartTimer);
        restartTimer = setTimeout(() => {
          restartTimer = 0;
          if (!on || userStop || mySession !== session) return;
          try { begin(); } catch { finish(); say("error"); }
        }, 200);
        return;
      }
      finish();
    };
    r.start();
  };
  btn.addEventListener("click", () => {
    bindDialog();
    if (on) { userStop = true; clearTimeout(restartTimer); try { rec ? rec.stop() : finish(); } catch { finish(); } return; }
    const offline = win?.navigator && win.navigator.onLine === false;
    if (!Ctor) { say("unsupported"); try { input.focus(); } catch { /* ok */ } return; }
    if (offline) { say("network"); try { input.focus(); } catch { /* ok */ } return; }
    try {
      fatal = false; userStop = false; noSpeech = 0;
      base = input.value ? input.value.replace(/\s+$/, "") + " " : "";
      if (opts.status) opts.status.textContent = "";
      on = true; paint(true); emit("listening");
      begin();
      if (continuous && maxMs > 0) limitTimer = setTimeout(() => { limitTimer = 0; if (on) { userStop = true; try { rec ? rec.stop() : finish(); } catch { finish(); } } }, maxMs);
    } catch { finish(); say("error"); try { input.focus(); } catch { /* ok */ } }
  });
  bindDialog();
  const onHide = () => abort();
  win?.addEventListener?.("pagehide", onHide);
  const onVis = () => { if (doc?.hidden) abort(); };
  doc?.addEventListener?.("visibilitychange", onVis);
  return {
    stop: abort, abort,
    get active() { return on; },
    dispose() { abort(); win?.removeEventListener?.("pagehide", onHide); doc?.removeEventListener?.("visibilitychange", onVis); for (const d of bound) d.removeEventListener("close", abort); bound.clear(); }
  };
}

function renderNote(app, note, ctx, { onIgnore, onPractice, onDispose } = {}) {
  const card = $el("article", "ai-note-card");
  card.dataset.type = note.type;
  const top = $el("div", "ai-note-top");
  top.append($el("span", "ai-badge", TYPE_LABELS[note.type] || note.type));
  if (note.tone_tag) top.append($el("span", "ai-tone", "◔ " + note.tone_tag));
  if (note.register_tag) { const rg = $el("span", "ai-register", REGISTER_LABELS[note.register_tag] || note.register_tag); rg.dataset.register = note.register_tag; rg.title = "Регистр"; top.append(rg); }
  card.append(top, $el("h3", "ai-note-hook", note.hook));
  if (note.quote) {
    const q = $el("blockquote", "ai-quote");
    q.lang = "en";
    const text = ctx.chunk?.text || "";
    const pos = note.quote && text ? text.toLowerCase().indexOf(note.quote.toLowerCase()) : -1;
    if (pos >= 0) {
      q.append(document.createTextNode(text.slice(0, pos)), $el("mark", "ai-quote-mark", text.slice(pos, pos + note.quote.length)), document.createTextNode(text.slice(pos + note.quote.length)));
    } else q.textContent = note.quote;
    card.append(q);
  }
  card.append($el("p", "ai-explain", note.explanation));
  if (note.contrast) {
    const b = $el("section", "ai-block ai-contrast");
    b.append($el("h4", undefined, "А если сказать иначе?"), $el("p", undefined, note.contrast));
    card.append(b);
  }
  if (note.xray) {
    const b = $el("section", "ai-block ai-xray");
    b.append($el("h4", undefined, "Рентген фразы"));
    const core = $el("p", "ai-xray-core"); core.lang = "en";
    core.append($el("span", "ai-xray-label", "Основа: "), document.createTextNode(note.xray.core));
    b.append(core);
    if (note.xray.modifiers.length) {
      const ul = $el("ul", "ai-xray-mods");
      for (const m of note.xray.modifiers) { const li = $el("li", undefined, m); li.lang = "en"; ul.append(li); }
      b.append($el("span", "ai-xray-label", "Пояснения и обороты:"), ul);
    }
    card.append(b);
  }
  if (note.simplify_en) {
    const b = $el("section", "ai-block ai-simplify");
    const p = $el("p", undefined, note.simplify_en); p.lang = "en";
    b.append($el("h4", undefined, "Проще на английском (A2/B1)"), p);
    card.append(b);
  }
  if (note.pattern) {
    const b = $el("section", "ai-block ai-pattern");
    const tpl = $el("p", "ai-template", note.pattern.template); tpl.lang = "en";
    b.append($el("h4", undefined, "Речевой каркас"), tpl);
    const ul = $el("ul", "ai-examples");
    for (const ex of note.pattern.examples_en.slice(0, 2)) { const li = $el("li", undefined, ex); li.lang = "en"; ul.append(li); }
    b.append(ul);
    const add = $el("button", "ai-add-ielts", "+ В колоду IELTS");
    add.type = "button";
    const done = () => { add.textContent = "✓ В колоде IELTS"; add.disabled = true; };
    try {
      const d = app.dictionary, key = d?.getCardKey?.(note.pattern.template);
      Promise.resolve(key && d.hasCard?.(key)).then(v => { if (v) done(); }).catch(() => {});
    } catch { /* не критично */ }
    add.addEventListener("click", async () => {
      if (!app.dictionary?.saveCard || !ctx.chunk) return app.notify("Словарь недоступен.");
      add.disabled = true;
      try {
        const card = buildIeltsCard(note, ctx), risky = note.register_tag === "literary" || note.register_tag === "slang";
        if (risky) { card.tags = [...new Set([...(card.tags || []), "register_" + note.register_tag])]; app.notify(note.register_tag === "slang" ? "Это сленг: в IELTS Writing Task 2 лучше нейтральный вариант." : "Это книжный оборот: в IELTS Writing Task 2 он может звучать неестественно."); }
        await app.dictionary.saveCard(card); done();
      }
      catch (error) { add.disabled = false; app.notify("Не удалось сохранить: " + error.message); }
    });
    const archive = $el("button", "ai-archive-phrase", "★ В Архив фраз");
    archive.type = "button";
    archive.addEventListener("click", async () => {
      const text = String(note.quote || note.pattern?.template || "").trim();
      if (!text) { app.notify("Нет фразы для Архива."); return; }
      if (!app.zone?.savePhrase) { app.notify("Архив фраз ещё загружается."); return; }
      archive.disabled = true;
      try { await app.zone.savePhrase({ text, source: "ИИ-заметка", sourceType: "ai", bookTitle: app.reader?.book?.title || app.reader?.book?.name || "", chapterTitle: app.reader?.chapter?.title || app.reader?.chapter?.name || "", note: note.hook || "" }); }
      catch (error) { app.notify("Не удалось сохранить фразу: " + error.message); }
      finally { archive.disabled = false; }
    });
    const acts = $el("div", "ai-pattern-actions"); acts.append(add, archive); b.append(acts);
    card.append(b);
    if (onPractice) {
      const det = $el("details", "ai-practice");
      det.append($el("summary", undefined, "💬 Попробовать в своей фразе"));
      const ta = $el("textarea", "ai-practice-input"); ta.rows = 2; ta.maxLength = 300; ta.lang = "en"; ta.placeholder = "Write ONE sentence of your own with this frame…";
      const mic = $el("button", "ai-mic", "🎤 Надиктовать (EN)"); mic.type = "button";
      const go = $el("button", "ai-practice-check", "Проверить"); go.type = "button";
      const st = $el("p", "ai-recap-status muted small"), out = $el("div", "ai-practice-result");
      const dict = attachDictation(mic, ta, { status: st, lang: "en-US" });
      onDispose?.(dict.stop);
      go.addEventListener("click", async () => {
        const sentence = ta.value.trim();
        if (sentence.split(/\s+/).filter(Boolean).length < 3) { st.textContent = "Напишите одно целое предложение (минимум 3 слова)."; return; }
        go.disabled = true; st.textContent = "Проверяю…";
        try {
          const rv = await onPractice(note, sentence);
          const v = $el("p", "ai-practice-verdict", "Вердикт: " + PRACTICE_VERDICTS[rv.verdict]);
          const parts = [v];
          if (rv.good) parts.push($el("p", undefined, "Что хорошо: " + rv.good));
          if (rv.fix) parts.push($el("p", undefined, "Точечная правка: " + rv.fix));
          out.replaceChildren(...parts); st.textContent = "";
        } catch (e) { st.textContent = "Не удалось проверить: " + (e.message || e); }
        finally { go.disabled = false; }
      });
      const row = $el("div", "button-row"); row.append(mic, go);
      det.append(ta, row, st, out); card.append(det);
    }
  }
  if (onIgnore) {
    const know = $el("button", "ai-know", "Я это знаю (не показывать)");
    know.type = "button";
    know.addEventListener("click", () => onIgnore(note));
    card.append(know);
  }
  return card;
}

export function installAiTutor(app) {
  if (app.aiTutor) return app.aiTutor;
  const store = new AiStore(app.storage);
  const cache = new AiCache(new IdbBackend());
  let keys = loadKeys();
  const chain = new ProviderChain({ getKeys: () => keys, getModels: () => store.options.models, getThinking: () => store.options.geminiThinking, onAttempt: () => paintStatus() });
  /* v5.51: ключи обновились из Сейфа или настроек — снимаем старые auth-паузы
     у провайдеров, где появился новый ключ, и сразу обновляем статус. */
  function dropAuthCooldownsForNewProviders(previous, next) {
    try {
      const before = keysView(previous), after = keysView(next);
      const providers = [["gemini", "geminiKeys"], ["groq", "groqKeys"], ["openrouter", "openrouterKeys"], ["cohere", "cohereKeys"], ["huggingface", "huggingfaceKeys"]];
      let changed = false;
      for (const [provider, field] of providers) {
        const fresh = Array.isArray(after[field]) ? after[field] : [];
        const old = Array.isArray(before[field]) ? before[field] : [];
        if (fresh.length <= old.length) continue;
        for (const key of fresh) chain.authSkips.delete(chain.authSkipKey(provider, keyHash(key)));
        for (const [cooldownKey] of [...chain.cooldown]) {
          if (String(cooldownKey).startsWith(`${provider}:`) && chain.cooldownKinds.get(cooldownKey) === "auth") chain.cooldown.delete(cooldownKey);
        }
        changed = true;
      }
      if (changed) chain.persistCooldowns();
    } catch { /* обновление ключей не должно ломать репетитора */ }
  }
  function onAiKeysUpdated() {
    try {
      const previous = keys;
      keys = loadKeys();
      dropAuthCooldownsForNewProviders(previous, keys);
      refreshSettings();
      paintStatus();
    } catch { /* панель обновится при следующем действии */ }
  }
  try { window.addEventListener("ear:ai-keys-updated", onAiKeysUpdated); } catch { /* среда без window */ }
  const reader = app.reader;
  const state = { notes: new Map(), blocks: [], chapter: null, bookId: "", pending: new Set(), lastWord: null, generation: 0, userPaused: false, cachedIdx: new Set(), lastBlock: 0, chapterModel: "", chapterLite: false };
  const content = document.getElementById("reader-content");
  const scroll = document.getElementById("reader-scroll");
  const ui = { btn: null, panel: null };
  const online = () => globalThis.navigator?.onLine !== false;
  const mode = () => app.settings.readingMode;
  const nightPeek = () => { const n = document.getElementById("night-peek"); return Boolean(n && !n.hidden); };
  const sleepInput = () => ({ readingMode: mode(), enabled: store.options.enabled, nightHide: store.options.nightHide, view: app.view, hasKeys: hasAnyKey(keys), online: online(), nightPeek: nightPeek(), paused: state.userPaused || !store.options.consentAccepted });
  const isAsleep = () => shouldSleep(sleepInput());
  const queue = new PrefetchQueue({ isAsleep, onChange: () => paintStatus() });
  /* v1.9: ручные запросы (фраза, Connected Speech, микро-пересказ, тест разбора, сцена) имеют приоритет над фоном. */
  const waits = { ctls: new Set(), t0: 0, timer: 0 };
  const paintWait = () => {
    const p = ui.panel; if (!p?.wait) return;
    const active = waits.ctls.size > 0;
    p.wait.hidden = !active; p.cancel.hidden = !active;
    if (active) p.wait.textContent = `Ожидание ответа ИИ: ${Math.max(0, Math.round((Date.now() - waits.t0) / 1000))} с`;
  };
  const cancelCurrent = () => { for (const ctl of [...waits.ctls]) ctl.abort(); queue.abort(); waits.ctls.clear(); clearInterval(waits.timer); waits.timer = 0; paintWait(); };
  const countedRun = async options => {
    bumpUsage("requests"); paintUsage();
    const ctl = new AbortController(), ext = options?.signal;
    if (ext) { if (ext.aborted) ctl.abort(); else ext.addEventListener("abort", () => ctl.abort(), { once: true }); }
    if (!waits.ctls.size) { waits.t0 = Date.now(); waits.timer = setInterval(paintWait, 1000); }
    waits.ctls.add(ctl); paintWait();
    try {
      const out = options?.tiered ? await chain.runTiered({ ...options, signal: ctl.signal }) : await chain.run({ ...options, signal: ctl.signal });
      if (isHeavyModel(out?.provider, out?.model)) bumpUsage("heavy");
      return out;
    } catch (e) { if (e?.name !== "AbortError") bumpUsage("errors"); throw e; }
    finally { waits.ctls.delete(ctl); if (!waits.ctls.size) { clearInterval(waits.timer); waits.timer = 0; } paintUsage(); paintWait(); }
  };
  const paintUsage = () => { if (ui.panel?.usage) ui.panel.usage.textContent = usageLine(); };
  /* v2.2: согласие — нативный <dialog> в top-layer (поверх любой открытой шторки); закрытие/Android Back = отказ. */
  const consentDialog = $el("dialog", "bottom-sheet ai-consent-dialog");
  consentDialog.id = "dialog-ai-consent"; consentDialog.setAttribute("aria-labelledby", "ai-consent-title");
  const consentTitle = $el("h2", undefined, "Отправка текста в ИИ"); consentTitle.id = "ai-consent-title";
  const consentOk = $el("button", "ai-consent-ok", "Понятно, включить"); consentOk.type = "button";
  const consentNo = $el("button", "ai-consent-no", "Отмена"); consentNo.type = "button";
  const consentRow = $el("div", "ai-consent-actions"); consentRow.append(consentOk, consentNo);
  consentDialog.append(consentTitle, $el("p", undefined, CONSENT_TEXT), $el("p", "ai-consent-dictation", CONSENT_DICTATION_TEXT), consentRow);
  document.body.append(consentDialog);
  try {
    const statusHost = $el("div", "ai-status-host");
    document.body.append(statusHost);
    attachAiStatusBar(statusHost);
  } catch { /* статус необязателен */ }
  let consentPromise = null, consentResolve = null, consentChoice = "declined";
  consentOk.addEventListener("click", () => { consentChoice = "accepted"; consentDialog.close(); });
  consentNo.addEventListener("click", () => { consentChoice = "declined"; consentDialog.close(); });
  consentDialog.addEventListener("close", async () => {
    const accepted = consentChoice === "accepted", resolve = consentResolve;
    consentResolve = null; consentPromise = null; consentChoice = "declined";
    try { await store.update({ consentState: accepted ? "accepted" : "declined" }); }
    catch { resolve?.(false); return; }
    if (accepted) schedule(200); else queue.abort();
    resolve?.(accepted);
  });
  const ensureConsent = () => {
    if (store.options.consentState === "accepted") return Promise.resolve(true);
    if (consentPromise) return consentPromise;
    consentChoice = "declined";
    consentPromise = new Promise(resolve => { consentResolve = resolve; });
    try { if (!consentDialog.open) consentDialog.showModal(); }
    catch { const r = consentResolve; consentResolve = null; consentPromise = null; r?.(false); return Promise.resolve(false); }
    return consentPromise;
  };
  /* v2.2: у каждой шторки/ручного запроса свой AbortController + requestId: закрытие шторки или «Отменить» прерывает именно его. */
  const scopes = new Map(); let requestSeq = 0;
  const beginScope = owner => {
    scopes.get(owner)?.ctl.abort();
    const ctl = new AbortController(), scope = { id: ++requestSeq, owner, ctl, signal: ctl.signal, alive: () => scopes.get(owner) === scope && !ctl.signal.aborted };
    scopes.set(owner, scope); return scope;
  };
  const endScope = owner => { const s = scopes.get(owner); if (s) { s.ctl.abort(); scopes.delete(owner); } };
  const manualRun = async options => {
    if (!await ensureConsent()) throw new AiError("Для отправки текста нужно согласие.", 0);
    const release = queue.hold(); try { return await countedRun(options); } finally { release(); }
  };

  /* ---- точки ---- */
  function visibleByChunk() {
    const out = new Map();
    for (const [id, notes] of state.notes) {
      const list = filterNotes(notes, store.options.minPriority, store.options.ignoredPatterns);
      if (list.length) out.set(id, list.sort((a, b) => b.priority - a.priority));
    }
    return out;
  }
  const DOT_SIZE = 22;
  let placeRaf = 0, dotObserver = null, resizeTimer = 0, dotsOn = false;
  function clearDots() { content.querySelectorAll(".ai-margin-dot, .ai-mark").forEach(d => d.remove()); }
  function stopDotObserver() { dotObserver?.disconnect(); dotObserver = null; clearTimeout(resizeTimer); cancelAnimationFrame(placeRaf); }
  function startDotObserver() {
    if (dotObserver || typeof ResizeObserver !== "function") return;
    dotObserver = new ResizeObserver(() => placeDots());
    dotObserver.observe(content);
  }
  function renderDots() {
    if (reader.chapter && reader.book && state.chapter?.chapter_id !== reader.chapter.chapter_id) { loadChapterCache(); return; }
    const on = markersVisible({ readingMode: mode(), enabled: store.options.enabled, nightHide: store.options.nightHide, nightPeek: nightPeek() });
    content.classList.toggle("ai-gutter-on", on);
    clearDots();
    dotsOn = Boolean(on && state.chapter && app.view === "reader" && visibleByChunk().size);
    if (!dotsOn) { stopDotObserver(); return; }
    startDotObserver();
    placeDots();
  }
  /* v3.2.3: точка стоит напротив самой фразы (.ai-mark), а не абзаца целиком. */
  function quoteRects(el, quote) {
    const text = el.textContent || "", span = locateQuote(text, quote);
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node, pos = 0, startNode = null, startOff = 0, endNode = null, endOff = 0;
    while ((node = walker.nextNode())) {
      const len = node.nodeValue.length;
      if (!startNode && span.start < pos + len) { startNode = node; startOff = span.start - pos; }
      if (startNode && span.end <= pos + len) { endNode = node; endOff = span.end - pos; break; }
      pos += len;
    }
    if (!startNode || !endNode) return [...el.getClientRects()];
    const range = document.createRange();
    try { range.setStart(startNode, Math.max(0, startOff)); range.setEnd(endNode, Math.max(0, endOff)); } catch { return [...el.getClientRects()]; }
    const raw = [...range.getClientRects()].filter(r => r.width > 1 && r.height > 1).sort((x, y) => x.top - y.top || x.left - y.left), rects = [];
    for (const r of raw) {
      const last = rects.at(-1);
      if (last && Math.abs(r.top - last.top) < 4) { const left = Math.min(last.left, r.left), right = Math.max(last.right, r.right); rects[rects.length - 1] = { top: Math.min(last.top, r.top), bottom: Math.max(last.bottom, r.bottom), height: Math.max(last.bottom, r.bottom) - Math.min(last.top, r.top), left, right, width: right - left }; }
      else rects.push(r);
    }
    return rects.length ? rects : [...el.getClientRects()];
  }
  function placeDots() {
    cancelAnimationFrame(placeRaf);
    placeRaf = requestAnimationFrame(() => {
      if (!dotsOn || !state.chapter) return;
      clearDots();
      const byId = visibleByChunk(), perP = new Map();
      state.chapter.chunks.forEach((chunk, ci) => {
        const list = byId.get(chunk.id), el = reader.chunkElements?.[ci], p = el?.parentElement;
        if (!list || !p) return;
        const pRect = p.getBoundingClientRect(), group = perP.get(p) || { p, pRect, items: [] };
        perP.set(p, group);
        for (const note of list) {
          const rects = quoteRects(el, note.quote);
          if (!rects.length) continue;
          const first = rects[0], center = first.top - pRect.top + first.height / 2;
          for (const r of rects) {
            const mark = $el("button", "ai-mark"); mark.type = "button"; mark.tabIndex = -1; mark.dataset.ci = String(ci); mark.dataset.type = note.type;
            mark.setAttribute("aria-label", "ИИ-заметка: " + note.hook);
            mark.style.left = (r.left - pRect.left) + "px"; mark.style.top = (r.bottom - pRect.top - 3) + "px"; mark.style.width = r.width + "px";
            p.append(mark);
          }
          group.items.push({ ci, list, note, center });
        }
      });
      for (const { p, pRect, items } of perP.values()) {
        const clusters = [];
        for (const item of items.sort((x, y) => x.center - y.center)) {
          const last = clusters.at(-1);
          if (last && item.center - last.center < 24) last.items.push(item); else clusters.push({ center: item.center, items: [item] });
        }
        let prevTop = -Infinity; const maxTop = Math.max(0, pRect.height - DOT_SIZE);
        for (const cluster of clusters) {
          let top = Math.min(maxTop, Math.max(0, cluster.center - DOT_SIZE / 2));
          if (top - prevTop < 24) top = Math.min(maxTop, prevTop + 24);
          prevTop = top;
          const lead = cluster.items[0], own = cluster.items.map(it => it.note);
          const dot = $el("button", "ai-margin-dot");
          dot.type = "button"; dot.dataset.ci = String(lead.ci); dot.dataset.type = own[0].type;
          if (own.length > 1) dot.dataset.count = String(Math.min(own.length, 9));
          dot.setAttribute("aria-label", "ИИ-заметка: " + own[0].hook);
          dot.addEventListener("click", event => { event.stopPropagation(); event.preventDefault(); openNotes(lead.ci, own); });
          dot.style.top = top + "px";
          p.append(dot);
        }
      }
    });
  }
  window.addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(placeDots, 120); });
  document.addEventListener("ear:chapterchange", stopDotObserver);
  document.addEventListener("ear:bookchange", stopDotObserver);

  /* ---- карточки ---- */
  const dialog = $el("dialog", "bottom-sheet ai-note-dialog");
  dialog.id = "dialog-ai-note";
  dialog.setAttribute("aria-label", "ИИ-разбор");
  document.body.append(dialog);
  dialog.addEventListener("click", e => { if (e.target === dialog) dialog.close(); });
  const session = { startMs: NaN, wasPlaying: false, pausedByMe: false, allowResume: false, expectedPause: 0, bookId: "", src: "" };
  const el = app.audio?.el;
  const onAudioPause = () => { if (session.expectedPause > 0) { session.expectedPause--; return; } session.allowResume = false; };
  const stopResume = () => { session.allowResume = false; };
  if (el) for (const [ev, fn] of [["pause", onAudioPause], ["play", stopResume], ["seeking", stopResume], ["emptied", stopResume]]) el.addEventListener(ev, fn);
  app.audio?.addEventListener?.("sleepchange", stopResume);
  document.addEventListener("ear:chapterchange", stopResume);
  document.addEventListener("ear:bookchange", stopResume);

  const practiceStops = [];
  const stopPractice = () => { while (practiceStops.length) { try { practiceStops.pop()(); } catch {} } };
  async function runPractice(note, sentence) {
    if (!hasAnyKey(keys)) throw new AiError("Добавьте API-ключ в настройках ИИ.", 0);
    if (!online()) throw new AiError("Нет сети.", 0);
    const p = buildPracticePrompts({ level: store.options.level, explainLang: store.options.explainLang, template: note.pattern?.template, quote: note.quote, sentence });
    const scope = beginScope("practice");
    try {
      const res = await manualRun({ system: p.system, user: p.user, validate: parsePracticeReview, signal: scope.signal, profile: "deep", maxOutputTokens: 4096 });
      if (!scope.alive()) throw Object.assign(new Error("Проверка отменена."), { name: "AbortError" });
      return res.result;
    } finally { if (scopes.get("practice") === scope) scopes.delete("practice"); }
  }
  const practiceOpts = { onPractice: runPractice, onDispose: fn => practiceStops.push(fn) };
  function ignorePattern(note) {
    store.update(cur => ({ ignoredPatterns: [...cur.ignoredPatterns.filter(t => t !== note.pattern_tag), note.pattern_tag] }))
      .then(() => { renderDots(); refreshSettings(); }).catch(e => app.notify(e.message));
    dialog.close();
  }
  function openNotes(ci, list) {  /* v3.2.3: пауза на время заметки; при закрытии — повтор фразы с начала */
    const chunk = state.chapter.chunks[ci];
    const head = $el("div", "sheet-heading");
    const close = $el("button", undefined, "Закрыть"); close.type = "button";
    close.addEventListener("click", () => dialog.close());
    head.append($el("h2", undefined, "ИИ-репетитор"), close);
    const body = $el("div", "ai-note-body");
    const ctx = { bookId: state.bookId, chapterId: state.chapter.chapter_id, chunk };
    stopPractice();
    for (const n of list) body.append(renderNote(app, n, ctx, { onIgnore: ignorePattern, ...practiceOpts }));
    dialog.replaceChildren(head, body);
    session.wasPlaying = Boolean(app.audio?.playing);
    session.pausedByMe = false; session.allowResume = true;
    session.bookId = state.bookId; session.src = el?.getAttribute("src") || "";
    session.startMs = Number.isFinite(chunk?.start_ms) ? chunk.start_ms : NaN;
    if (session.wasPlaying) {
      session.pausedByMe = true; session.expectedPause++; app.audio.pause();
    }
    openInspector(dialog);
    body.scrollTop = 0;
  }
  dialog.addEventListener("close", () => {
    stopPractice(); endScope("note"); endScope("practice");
    const s = { ...session };
    session.allowResume = false;
    if (!s.wasPlaying || !s.pausedByMe || !s.allowResume) return;
    if (s.bookId !== state.bookId || s.src !== (el?.getAttribute("src") || "")) return;
    queueMicrotask(() => {
      if (dialog.open || app.audio.playing || document.getElementById("bottom-sheet-word")?.open) return;
      if (Number.isFinite(s.startMs)) { try { app.audio.seekMs(s.startMs, { manual: false }); } catch { /* позиция не критична */ } }
      app.audio.play().catch(e => app.notify("Нажмите Play для продолжения: " + e.message));
    });
  });

  /* ---- анализ блоков ---- */
  async function loadChapterCache() {
    const chapter = reader.chapter, book = reader.book;
    if (!chapter || !book) return;
    state.notes = new Map(); state.chapter = chapter; state.bookId = book.book_id; state.cachedIdx = new Set();
    state.chapterModel = ""; state.chapterLite = false;
    state.blocks = buildChapterBlocks(chapter.chunks);
    state.revision = chapterRevision(chapter); state.chunkIds = new Set(chapter.chunks.map(c => c.id));
    const gen = ++state.generation, revision = state.revision, chunkIds = state.chunkIds;
    try {
      const rows = await cache.chapterBlocks(state.bookId, chapter.chapter_id, store.options.level);
      if (gen !== state.generation) return;
      const models = new Map();
      for (const r of rows) {
        if (!isFreshBlock(r, revision, chunkIds)) continue;
        if (Number.isInteger(r.block_index)) state.cachedIdx.add(r.block_index);
        if (r.model) { models.set(r.model, (models.get(r.model) || 0) + 1); if (/lite/i.test(r.model)) state.chapterLite = true; }
        for (const n of r.notes) { const a = state.notes.get(n.chunk_id) || []; a.push(n); state.notes.set(n.chunk_id, a); }
      }
      state.chapterModel = [...models.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "";
    } catch { /* кэш недоступен */ }
    renderDots(); refreshSettings(); ensureRecap(); paintStatus(); schedule(400);
  }
  function addNotes(notes) {
    for (const n of notes) { const a = state.notes.get(n.chunk_id) || []; if (!a.some(x => x.pattern_tag === n.pattern_tag && x.quote === n.quote)) a.push(n); state.notes.set(n.chunk_id, a); }
  }
  async function analyseBlock(block, gen, signal) {
    const chapter = state.chapter, bookId = state.bookId, level = store.options.level, lang = store.options.explainLang;
    const revision = state.revision, chunkIds = state.chunkIds, chapterId = chapter.chapter_id;
    /* v1.9: токен сессии — поздний ответ после смены книги/главы/текста, выключения ИИ или режима ничего не рисует. */
    const alive = () => gen === state.generation && state.bookId === bookId && state.chapter?.chapter_id === chapterId && state.revision === revision && !isAsleep();
    const key = blockKey(bookId, chapterId, block.index, level);
    if (isFreshBlock(await cache.getBlock(key), revision, chunkIds)) { if (alive()) state.cachedIdx.add(block.index); return { network: false }; }
    if (!alive()) return { network: false };
    const allowed = new Set(block.items.map(i => i.id));
    const out = await countedRun({
      system: buildSystemPrompt({ level, explainLang: lang, ignored: store.options.ignoredPatterns }),
      user: buildBlockUserPrompt(chapter.chunks, block), signal,
      validate: text => parseAiJson(text, { allowedIds: allowed, chunkTexts: new Map(block.items.map(i => [i.id, i.chunk.text])) })
    });
    if (!alive()) return { network: true, provider: out.provider };
    await cache.putBlock({ bookId, chapterId, blockIndex: block.index, level, notes: out.result, provider: out.provider, model: out.model, revision });
    if (!alive()) return { network: true, provider: out.provider };
    state.cachedIdx.add(block.index); state.lastBlockDone = block.index;
    addNotes(out.result); renderDots(); refreshSettings(); paintStatus();
    /* v5.6 (P0-05): провайдер возвращается наверх — очередь ждёт по его живому лимиту. */
    return { network: true, provider: out.provider };
  }
  function currentChunkIndex() {
    if (!state.chapter) return -1;
    if (mode() === "sync" && app.audio?.playing && reader.chunkIndex >= 0) return reader.chunkIndex;
    const top = scroll.getBoundingClientRect().top + 70, els = reader.chunkElements || [];
    for (let i = 0; i < els.length; i++) {
      const e = els[i]; if (!e) continue;
      const rects = e.getClientRects(), r = rects[rects.length - 1];
      if (r && r.bottom > top) return i;
    }
    return els.length - 1;
  }
  /* v2.9: буфер N…N+ahead или вся глава; «вся» идёт от текущего блока вперёд, затем добирает пропущенное позади. */
  async function pump({ force = false } = {}) {
    if (isAsleep() || !state.chapter) return;
    const ci = currentChunkIndex(); if (ci < 0) return;
    const n = blockIndexForChunk(state.blocks, ci), gen = state.generation;
    state.lastBlock = n;
    const ahead = store.options.prefetchAhead, keep = new Set(), wanted = [], indices = [];
    if (ahead === "all") {
      for (let idx = n; idx < state.blocks.length; idx++) indices.push(idx);
      for (let idx = 0; idx < n; idx++) indices.push(idx);
    } else {
      for (let idx = n; idx <= n + ahead; idx++) indices.push(idx);
    }
    for (const idx of indices) {
      const block = state.blocks[idx]; if (!block) continue;
      const key = blockKey(state.bookId, state.chapter.chapter_id, idx, store.options.level);
      keep.add(key);
      if (state.cachedIdx.has(idx)) continue;
      if (isFreshBlock(await cache.getBlock(key).catch(() => null), state.revision, state.chunkIds)) { state.cachedIdx.add(idx); continue; }
      wanted.push({ idx, block, key });
    }
    queue.retain(keep);
    for (const w of wanted) queue.enqueue(w.key, signal => analyseBlock(w.block, gen, signal), { index: w.idx });
    paintStatus();
  }
  let timer = 0;
  function schedule(ms = SCROLL_DEBOUNCE_MS) { clearTimeout(timer); timer = setTimeout(() => { pump().catch(() => {}); }, ms); }
  scroll.addEventListener("scroll", () => schedule(), { passive: true });
  let pollTimer = 0;
  const poll = () => { if (!document.hidden && !isAsleep() && mode() === "sync" && app.audio?.playing) schedule(300); };
  const startPoll = () => { if (!pollTimer && !document.hidden) pollTimer = setInterval(poll, 5000); };
  const stopPoll = () => { clearInterval(pollTimer); pollTimer = 0; };
  document.addEventListener("visibilitychange", () => { if (document.hidden) stopPoll(); else { startPoll(); poll(); } });
  startPoll();
  const resetQueue = () => { queue.abort(); state.generation++; state.revision = ""; };
  document.addEventListener("ear:chapterchange", () => { resetQueue(); loadChapterCache(); });
  document.addEventListener("ear:bookchange", () => { resetQueue(); state.chapter = null; state.notes = new Map(); state.cachedIdx = new Set(); state.blocks = []; clearDots(); paintStatus(); });
  document.addEventListener("ear:navigate", event => {
    if (event.detail?.view !== "reader") { queue.abort(); clearDots(); closePanel(); } else { renderDots(); schedule(600); }
    paintStatus();
  });
  document.addEventListener("ear:settingschange", () => { applyAll(); });
  window.addEventListener("online", () => schedule(500));
  window.addEventListener("offline", () => queue.abort());
  /* v5.6 (P1-08): необдуманный resize-слушатель и «вечный» ResizeObserver убраны — точек достаточно при рендере. */
  document.addEventListener("ear:wordtap", e => { state.lastWord = e.detail; });
  let lastNight = nightPeek();
  new MutationObserver(() => { if (!dialogHasNightChange()) return; applyAll(); }).observe(document.getElementById("night-peek") || document.body, { attributes: true, attributeFilter: ["hidden"] });
  function dialogHasNightChange() { const n = nightPeek(); const ch = n !== lastNight; lastNight = n; return ch; }

  function applyAll() {
    if (isAsleep()) queue.abort();
    ensureRecap();
    renderDots();
    if (!isAsleep()) schedule(600);
    syncQuick(); paintStatus();
  }
  store.subscribe(() => { applyAll(); refreshSettings(); });
  document.addEventListener("ear:settingschange", () => refreshSettings());

  /* chunks любой главы открытой книги для раскладки импортируемых заметок по блокам */
  async function resolveChunks(bookId, chapterId) {
    if (reader.book?.book_id !== bookId) return null;
    if (reader.chapter?.chapter_id === chapterId) return reader.chapter.chunks;
    const idx = (app.meta?.chapters || []).findIndex(c => c.chapter_id === chapterId);
    if (idx < 0) return null;
    try { return (await reader.loadChapter(idx))?.chunks || null; } catch { return null; }
  }

  /* ---- v1.8: живая кнопка ✦ и мини-панель ---- */
  const PROVIDER_NAMES = { gemini: "Gemini", groq: "Groq", openrouter: "OpenRouter" };
  const runLabel = r => `${PROVIDER_NAMES[r?.provider] || r?.provider || "ИИ"} (${r?.model || "?"})`;
  function bufferNow() {
    return computeBufferStatus({ total: state.blocks.length, cached: state.cachedIdx, n: Math.max(0, state.lastBlock || 0), ahead: store.options.prefetchAhead });
  }
  function liveNow() {
    return describeLiveStatus({ enabled: store.options.enabled, nightHide: store.options.nightHide, nightPeek: nightPeek(), readingMode: mode(), view: app.view, hasKeys: hasAnyKey(keys), online: online(), paused: state.userPaused, pending: queue.jobs.length });
  }
  function paintStatus() {
    const btn = ui.btn; if (!btn) return;
    const live = liveNow(), buffer = bufferNow(), busy = Boolean(queue.current) || (queue.running && queue.jobs.length > 0);
    const hasError = Boolean(chain.lastError && (!chain.lastOk || chain.lastError.at > chain.lastOk.at));
    const v = buildStatusButtonView({ liveCode: live.code, buffer, busy, hasError });
    btn.dataset.aiState = v.state;
    const count = btn.querySelector(".ai-st-count"); if (count && count.textContent !== v.count) count.textContent = v.count;
    const label = `ИИ-репетитор: ${live.label}` + (v.count ? ` (${v.count})` : "");
    if (btn.getAttribute("aria-label") !== label) btn.setAttribute("aria-label", label);
    if (ui.panel && !ui.panel.hidden) paintPanel(live, buffer, busy);
  }
  function paintPanel(live, buffer, busy) {
    const p = ui.panel;
    p.toggle.textContent = state.userPaused ? "Запустить предзагрузку" : "Пауза предзагрузки";
    p.toggle.setAttribute("aria-pressed", String(state.userPaused));
    p.progress.textContent = `Готово в главе: ${buffer.doneInChapter} из ${buffer.total} блоков · буфер впереди: +${buffer.readyAhead}`;
    p.bar.style.width = (buffer.total ? Math.round(buffer.doneInChapter / buffer.total * 100) : 0) + "%";
    const ahead = store.options.prefetchAhead;
    p.now.textContent = `Сейчас ${live.label}. Остаток сегодня: ${providerUsageLabel()}.`;
    if (busy && queue.current) {
      const idx = queue.current.meta?.index, via = chain.current ? ` через ${runLabel(chain.current)}` : "";
      p.action.textContent = `Анализирую блок ${Number.isInteger(idx) ? idx + 1 : "…"}${via}…`; p.action.className = "ai-mp-line";
    } else if (chain.lastError && (!chain.lastOk || chain.lastError.at > chain.lastOk.at)) {
      const e = chain.lastError; p.action.textContent = `Последняя ошибка: ${runLabel(e)}: ${describeAiError(e.status, e.message, e.timeoutMs || chain.timeoutMs).short}`; p.action.className = "ai-mp-line ai-mp-err";
    } else if (chain.lastOk) {
      p.action.textContent = `Последний ответ: ${runLabel(chain.lastOk)}${Number.isFinite(chain.lastOk.ms) ? " · " + (chain.lastOk.ms / 1000).toFixed(1) + " с" : ""}`; p.action.className = "ai-mp-line";
    } else { p.action.textContent = "Запросов в этой сессии ещё не было."; p.action.className = "ai-mp-line"; }
    p.load.textContent = ahead === "all" ? "Прогрузить всю главу" : `Прогрузить сейчас (+${ahead} вперёд)`;
    const allNotes = [...state.notes.values()].flat();
    const shownNotes = filterNotes(allNotes, store.options.minPriority, store.options.ignoredPatterns).length;
    p.filterStat.textContent = `Показано в главе: ${shownNotes} из ${allNotes.length} заметок (в кэше)` + (allNotes.length > 0 && shownNotes === 0 ? ` · все заметки ниже порога ${store.options.minPriority}, сдвиньте фильтр влево` : "");
    p.chapterModel.textContent = state.chapterModel ? `Модель главы: ${state.chapterModel}${state.chapterLite ? " (можно улучшить)" : ""}` : "";
    p.chapterModel.hidden = !state.chapterModel;
    if (document.activeElement !== p.range) { p.range.value = String(Math.min(9, Math.max(5, store.options.minPriority))); p.rangeOut.textContent = p.range.value; }
  }
  let paintTimer = 0;
  function openPanel() {
    if (!ui.panel) return;
    ui.panel.hidden = false; ui.btn?.setAttribute("aria-expanded", "true");
    clearInterval(paintTimer); paintTimer = document.hidden ? 0 : setInterval(paintStatus, 1000);
    paintStatus(); pump().catch(() => {});
  }
  document.addEventListener("visibilitychange", () => {
    clearInterval(paintTimer); paintTimer = 0;
    if (!document.hidden && ui.panel && !ui.panel.hidden) { paintTimer = setInterval(paintStatus, 1000); paintStatus(); }
  });
  function closePanel() {
    if (!ui.panel || ui.panel.hidden) return;
    ui.panel.hidden = true; ui.btn?.setAttribute("aria-expanded", "false"); clearInterval(paintTimer);
  }
  async function reanalyseChapter() {
    if (reader.chapter && state.chapter?.chapter_id !== reader.chapter.chapter_id) await loadChapterCache();
    if (!state.chapter || !state.bookId) throw new Error("Сначала откройте главу.");
    if (state.cachedIdx.size > 0 && !globalThis.confirm("Удалить кэш блоков этой главы для текущего уровня и разобрать её заново?")) return { cancelled: true };
    const bookId = state.bookId, chapterId = state.chapter.chapter_id, level = store.options.level;
    const deleted = await cache.deleteChapterBlocks(bookId, chapterId, level);
    state.notes = new Map(); state.cachedIdx = new Set(); state.chapterModel = ""; state.chapterLite = false;
    renderDots(); paintStatus();
    await loadChapterCache();
    await pump({ force: true });
    app.notify(`Глава переразобрана: удалено блоков ${deleted}, запущен новый разбор.`);
    return { deleted };
  }
  const road = { ctl: null, running: false, progress: null, start: null, cancel: null };
  function roadProgress(text) { if (road.progress) road.progress.textContent = text; }
  function setRoadBusy(busy) {
    road.running = busy;
    if (road.start) road.start.disabled = busy;
    if (road.cancel) road.cancel.hidden = !busy;
  }
  function abortRoad(show = true) {
    if (road.ctl) { road.ctl.abort(); road.ctl = null; }
    if (road.running && show) roadProgress("Прогрузка отменена.");
    setRoadBusy(false);
  }
  async function preloadChapters(count = 3) {
    const n = count === 5 ? 5 : 3;
    if (road.running) throw new Error("Прогрузка уже идёт.");
    if (!await ensureConsent()) return { cancelled: true, blocks: 0, chapters: 0 };
    if (!online()) throw new Error("Нет сети для прогрузки глав.");
    const current = app.currentBook || reader.book;
    const bookId = current?.book_id || reader.book?.book_id;
    const catalog = Array.isArray(app.meta?.chapters) ? app.meta.chapters : [];
    const currentId = reader.chapter?.chapter_id;
    let idx = catalog.findIndex(c => c.chapter_id === currentId);
    if (idx < 0 && Number.isInteger(reader.chapter?.chapter_index)) idx = reader.chapter.chapter_index;
    if (!bookId || idx < 0) throw new Error("Не удалось определить текущую книгу и главу.");
    const planned = catalog.slice(idx + 1, idx + 1 + n).filter(c => c?.file);
    if (!planned.length) throw new Error("В этой книге нет следующих глав для прогрузки.");
    const metaUrl = app.currentBook?.meta_url || reader.book?.meta_url || current?.meta_url;
    if (!metaUrl) throw new Error("Не найден адрес метаданных книги.");
    const level = store.options.level, lang = store.options.explainLang;
    road.ctl = new AbortController();
    const signal = road.ctl.signal;
    setRoadBusy(true);
    let newBlocks = 0, cached = 0, chaptersWithNew = 0, lastNetwork = false, lastProvider = "";
    try {
      for (let ci = 0; ci < planned.length; ci++) {
        if (signal.aborted) throw Object.assign(new Error("aborted"), { name: "AbortError" });
        if (!online()) throw new Error("Сеть пропала: прогрузка остановлена.");
        const ch = planned[ci];
        if (lastNetwork) { await delay(providerGapMs(lastProvider), signal); lastNetwork = false; }
        roadProgress(`Глава ${ci + 1} из ${planned.length} · блок 0 из … (кэшировано: ${cached})`);
        const raw = await fetchJSON(resolvePath(ch.file, metaUrl));
        lastNetwork = true;
        if (signal.aborted) throw Object.assign(new Error("aborted"), { name: "AbortError" });
        const chapterData = raw?.chapter && Array.isArray(raw.chapter.chunks) ? raw.chapter : raw;
        if (!chapterData?.chunks?.length) continue;
        const chapterId = chapterData.chapter_id || ch.chapter_id;
        if (!chapterId) continue;
        const blocks = buildChapterBlocks(chapterData.chunks);
        const revision = chapterRevision(chapterData), chunkIds = new Set(chapterData.chunks.map(c => c.id));
        let chapterNew = 0;
        for (let bi = 0; bi < blocks.length; bi++) {
          if (signal.aborted) throw Object.assign(new Error("aborted"), { name: "AbortError" });
          if (!online()) throw new Error("Сеть пропала: прогрузка остановлена.");
          const block = blocks[bi], key = blockKey(bookId, chapterId, block.index, level);
          roadProgress(`Глава ${ci + 1} из ${planned.length} · блок ${bi + 1} из ${blocks.length} (кэшировано: ${cached})`);
          if (isFreshBlock(await cache.getBlock(key).catch(() => null), revision, chunkIds)) { cached++; continue; }
          if (lastNetwork) { await delay(providerGapMs(lastProvider), signal); lastNetwork = false; }
          const allowed = new Set(block.items.map(i => i.id));
          const out = await manualRun({
            system: buildSystemPrompt({ level, explainLang: lang, ignored: store.options.ignoredPatterns }),
            user: buildBlockUserPrompt(chapterData.chunks, block), signal, profile: "fast",
            validate: text => parseAiJson(text, { allowedIds: allowed, chunkTexts: new Map(block.items.map(i => [i.id, i.chunk.text])) })
          });
          lastNetwork = true; lastProvider = out.provider || "";
          await cache.putBlock({ bookId, chapterId, blockIndex: block.index, level, notes: out.result, provider: out.provider, model: out.model, revision });
          newBlocks++; chapterNew++; cached++;
        }
        if (chapterNew > 0) chaptersWithNew++;
      }
      const result = { blocks: newBlocks, chapters: chaptersWithNew };
      roadProgress(`Готово для офлайна: прогружено ${newBlocks} новых блоков в ${chaptersWithNew} главах`);
      app.notify(`Готово для офлайна: прогружено ${newBlocks} новых блоков в ${chaptersWithNew} главах`);
      return result;
    } catch (error) {
      if (error?.name !== "AbortError") { app.notify("Прогрузка на дорогу: " + (error.message || error)); throw error; }
      return { cancelled: true, blocks: newBlocks, chapters: chaptersWithNew };
    } finally {
      road.ctl = null; setRoadBusy(false);
    }
  }
  window.addEventListener("pagehide", () => abortRoad(false));
  window.addEventListener("offline", () => abortRoad(false));
  document.addEventListener("ear:bookchange", () => abortRoad(false));
  function buildPanel() {
    const btn = document.getElementById("ai-status-open"), host = document.getElementById("app");
    if (!btn || !host || document.getElementById("ai-mini-panel")) return;
    ui.btn = btn;
    const panel = $el("section", undefined); panel.id = "ai-mini-panel"; panel.hidden = true; panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", "ИИ-репетитор · Глава");
    const head = $el("div", "ai-mp-head"), close = $el("button", "ai-mp-close", "Закрыть"); close.type = "button";
    head.append($el("h2", undefined, "ИИ-репетитор · Глава"), close);
    const now = $el("p", "ai-mp-line");
    const toggle = $el("button", "ai-mp-toggle"); toggle.type = "button";
    const progress = $el("p", "ai-mp-line"), bar = $el("div", "ai-mp-bar"), fill = $el("i"); bar.append(fill);
    const chapterModel = $el("p", "ai-mp-chapter-model"); chapterModel.hidden = true;
    const action = $el("p", "ai-mp-line");
    const load = $el("button", "ai-mp-load"); load.type = "button";
    const reanalyse = $el("button", "ai-mp-reanalyse", "↻ Переразобрать главу"); reanalyse.type = "button";
    const actions = $el("div", "ai-mp-actions"); actions.append(load, reanalyse);
    const range = $el("input"); range.type = "range"; range.min = "5"; range.max = "9"; range.step = "1";
    const rangeOut = $el("output"), rl = $el("label"); rl.append(document.createTextNode("Фильтр показа (из кэша): 5 подробнее — 9 главное "), rangeOut, range);
    const filterStat = $el("p", "ai-mp-filter-stat");
    const roadBox = $el("details", "ai-mp-road"), roadSum = $el("summary", undefined, "📦 Прогрузить главы на дорогу");
    const roadBody = $el("div", "ai-mp-road-body"), roadCount = $el("select", "ai-mp-road-count");
    for (const n of [3, 5]) { const op = $el("option", undefined, `+${n} главы`); op.value = String(n); roadCount.append(op); }
    const roadStart = $el("button", "ai-mp-road-start", "Начать прогрузку"); roadStart.type = "button";
    const roadCancel = $el("button", "ai-mp-road-cancel", "Отменить"); roadCancel.type = "button"; roadCancel.hidden = true;
    const roadActions = $el("div", "button-row"); roadActions.append(roadStart, roadCancel);
    const roadProgressEl = $el("p", "ai-mp-road-progress");
    roadBody.append(roadCount, roadActions, roadProgressEl); roadBox.append(roadSum, roadBody);
    road.progress = roadProgressEl; road.start = roadStart; road.cancel = roadCancel;
    const all = $el("button", "ai-mp-all", "Все настройки ИИ…"); all.type = "button";
    const usage = $el("p", "ai-mp-usage", usageLine());
    const wait = $el("p", "ai-mp-line ai-mp-wait"); wait.hidden = true; wait.setAttribute("aria-live", "polite");
    const cancel = $el("button", "ai-mp-cancel", "Отменить"); cancel.type = "button"; cancel.hidden = true;
    cancel.addEventListener("click", () => cancelCurrent());
    panel.append(head, now, toggle, progress, bar, chapterModel, action, wait, cancel, actions, rl, filterStat, roadBox, usage, all);
    Object.assign(panel, { wait, cancel, usage, toggle, progress, bar: fill, now, action, load, range, rangeOut, filterStat, chapterModel, reanalyse });
    host.append(panel); ui.panel = panel;
    btn.addEventListener("click", () => { if (panel.hidden) openPanel(); else closePanel(); });
    close.addEventListener("click", closePanel);
    toggle.addEventListener("click", () => {
      if (!store.options.consentAccepted) { ensureConsent(); return; }
      state.userPaused = !state.userPaused;
      if (state.userPaused) queue.abort(); else { schedule(100); pump({ force: true }).catch(() => {}); }
      paintStatus();
    });
    load.addEventListener("click", () => {
      if (!store.options.consentAccepted) { ensureConsent(); return; }
      state.userPaused = false;
      const live = liveNow();
      if (live.code !== "active") { app.notify("Предзагрузка сейчас спит: " + live.label + "."); paintStatus(); return; }
      pump({ force: true }).catch(() => {}); paintStatus();
    });
    reanalyse.addEventListener("click", () => { reanalyseChapter().catch(e => app.notify("Переразбор: " + e.message)); });
    roadStart.addEventListener("click", () => { preloadChapters(Number(roadCount.value)).catch(() => {}); });
    roadCancel.addEventListener("click", () => abortRoad());
    range.addEventListener("input", () => { rangeOut.textContent = range.value; store.options.minPriority = Number(range.value); renderDots(); });
    range.addEventListener("change", () => store.update({ minPriority: Number(range.value) }));
    all.addEventListener("click", () => {
      closePanel(); document.dispatchEvent(new CustomEvent("ear:opensettings", { detail: { tab: "system", scroll: "settings-group-ai" } }));
    });
    document.addEventListener("pointerdown", e => { if (!panel.hidden && !panel.contains(e.target) && !btn.contains(e.target)) closePanel(); });
    document.addEventListener("keydown", e => { if (e.key === "Escape") closePanel(); });
    paintStatus();
  }

  /* ---- настройки ---- */
  const refreshers = [];
  function refreshSettings() { for (const f of refreshers) f(); }
  function row(labelText, input) { const l = $el("label"); l.append(document.createTextNode(labelText), input); return l; }
  function check(labelText, getter, setter) {
    const l = $el("label", "check"), i = $el("input"); i.type = "checkbox";
    i.addEventListener("change", () => setter(i.checked));
    l.append(i, document.createTextNode(labelText)); refreshers.push(() => { i.checked = getter(); });
    return l;
  }
  function buildSettings() {
    const grid = document.getElementById("sys-ai") || document.getElementById("settings-grid");
    const readGrid = document.getElementById("settings-grid");
    if (!grid || document.getElementById("settings-group-ai")) return;
    const g = $el("details", "settings-group"); g.id = "settings-group-ai";
    const keysSummary = $el("small", "ai-keys-summary");
    const sum = $el("summary"); sum.append($el("span", undefined, "✦ "), document.createTextNode("ИИ-репетитор и ключи"), keysSummary);
    const body = $el("div", "settings-body ai-settings"); body.id = "ai-tutor-settings";
    const rg = $el("details", "settings-group"); rg.id = "settings-group-ai-reading"; rg.open = true;
    const rsum = $el("summary"); rsum.append($el("span", undefined, "✦ "), document.createTextNode("ИИ-разбор в книге"));
    const rbody = $el("div", "settings-body ai-settings"); rg.append(rsum, rbody);
    const paintKeysSummary = () => {
      const n = countConfiguredKeys(keys), providers = configuredProviderCount(keys);
      keysSummary.textContent = n > 0 ? `Подключено ключей: ${n} · ${providers} пров.` : "Ключи не заданы";
      keysSummary.hidden = false;
    };
    const o = () => store.options;
    body.append(
      check("Включить ИИ-репетитора", () => o().enabled, v => store.update({ enabled: v })),
      check("Ночное чтение (скрыть маркеры)", () => o().nightHide, v => store.update({ nightHide: v }))
    );
    const level = $el("select"); for (const l of LEVELS) { const op = $el("option", undefined, LEVEL_LABELS[l] || l); op.value = l; level.append(op); }
    level.addEventListener("change", () => store.update({ level: level.value }).then(() => loadChapterCache()));
    refreshers.push(() => { level.value = o().level; });
    rbody.append(row("Уровень английского", level));
    const range = $el("input"); range.type = "range"; range.min = "5"; range.max = "9"; range.step = "1";
    const out = $el("output");
    range.addEventListener("input", () => { out.textContent = range.value; store.options.minPriority = Number(range.value); renderDots(); });
    range.addEventListener("change", () => store.update({ minPriority: Number(range.value) }));
    refreshers.push(() => { range.value = String(Math.min(9, Math.max(5, o().minPriority))); out.textContent = range.value; });
    const rl = row("Фильтр показа (из кэша): 5 подробнее — 9 главное ", range); rl.append(out); rbody.append(rl);
    const lang = $el("select");
    for (const [v, t] of [["ru", "Русский (упрощение и каркасы — EN)"], ["en", "Только английский (C1–C2)"]]) { const op = $el("option", undefined, t); op.value = v; lang.append(op); }
    lang.addEventListener("change", () => store.update({ explainLang: lang.value }));
    refreshers.push(() => { lang.value = o().explainLang; });
    body.append(row("Язык объяснений", lang));
    const think = $el("select"); think.id = "ai-gemini-thinking";
    for (const [v, t] of [["fast", "Быстро — без рассуждений"], ["balanced", "Сбалансированно — средние рассуждения (по умолчанию)"], ["deep", "Глубоко — для IELTS и разбора фразы"], ["auto", "Авто — решает модель"]]) { const op = $el("option", undefined, t); op.value = v; think.append(op); }
    think.addEventListener("change", () => store.update({ geminiThinking: think.value }));
    refreshers.push(() => { think.value = o().geminiThinking; });
    body.append(row("Рассуждения Gemini", think), $el("p", "muted small", "Короткие ответы (перевод, задачи, чаты) всегда идут почти без рассуждений. Если модель не принимает настройку (HTTP 400), приложение само повторит запрос и запомнит это до перезапуска."));
    const ahead = $el("select"); ahead.id = "ai-prefetch-ahead";
    for (const n of PREFETCH_AHEAD_VALUES) {
      const op = $el("option", undefined, n === "all" ? "Вся глава" : `+${n} ${n === 1 ? "блок" : "блока"}${n === 2 ? " (по умолчанию)" : ""}`);
      op.value = String(n); ahead.append(op);
    }
    ahead.addEventListener("change", () => store.update({ prefetchAhead: ahead.value === "all" ? "all" : Number(ahead.value) }).then(() => schedule(200)));
    refreshers.push(() => { ahead.value = String(o().prefetchAhead); });
    rbody.append(row("Запас предзагрузки вперёд: +1 / +2 / +3 / +5 / вся глава", ahead));
    const keyFields = {};
    const keyMeta = [
      ["geminiKey", "Google Gemini API Key", "AIza…", "Gemini"],
      ["groqKey", "Groq API Key", "gsk_…", "Groq"],
      ["openrouterKey", "OpenRouter API Key", "sk-or-…", "OpenRouter"],
      ["cohereKey", "Cohere API Key", "Cohere", "Cohere"],
      ["huggingfaceKey", "Hugging Face API Key", "hf_…", "Hugging Face"]
    ];
    for (const [prop, label, prefix, providerName] of keyMeta) {
      const wrap = $el("div", "ai-key-row"), input = $el("textarea", "ai-key-input ai-key-masked");
      input.rows = 2; input.placeholder = "По одному ключу на строку"; input.autocomplete = "off"; input.spellcheck = false;
      input.setAttribute("autocapitalize", "off"); input.setAttribute("autocorrect", "off");
      const eye = $el("button", "ai-eye", "Показать"); eye.type = "button";
      eye.addEventListener("click", () => { const hidden = input.classList.toggle("ai-key-masked"); eye.textContent = hidden ? "Показать" : "Скрыть"; });
      const count = $el("p", "muted small ai-key-count"), hint = $el("p", "muted small", `${providerName}: ${prefix} · можно несколько ключей — по одному на строку или через запятую`);
      const updateCount = () => { count.textContent = "Ключей: " + parseKeyList(input.value).length; paintKeysSummary(); };
      input.addEventListener("input", updateCount);
      input.addEventListener("change", () => { keys = saveKeys({ ...keys, [prop]: input.value }); applyAll(); updateCount(); if (hasAnyKey(keys) && store.options.consentState === "unset") ensureConsent(); });
      keyFields[prop] = input; refreshers.push(() => { input.value = keys[prop] || ""; updateCount(); });
      const l = $el("label"); l.append(document.createTextNode(label), input); wrap.append(l, eye); body.append(wrap, count, hint);
    }
    const customBox = $el("details", "ai-custom-api");
    customBox.append($el("summary", undefined, "Свой OpenAI-совместимый API / прокси"));
    const customGrid = $el("div", "ai-custom-grid");
    const customFields = [
      ["customBaseUrl", "Base URL", "https://api.example.com/v1"],
      ["customApiKey", "API Key", "sk-…"],
      ["customModel", "Model ID", "model-id"]
    ];
    for (const [prop, label, placeholder] of customFields) {
      const input = $el("input", "ai-custom-input"); input.type = prop === "customApiKey" ? "password" : "text";
      input.placeholder = placeholder; input.autocomplete = "off"; input.spellcheck = false;
      input.setAttribute("autocapitalize", "off"); input.setAttribute("autocorrect", "off");
      const l = $el("label"); l.append(document.createTextNode(label), input); customGrid.append(l);
      refreshers.push(() => { input.value = keys[prop] || ""; });
      input.addEventListener("change", () => { keys = saveKeys({ ...keys, [prop]: input.value }); applyAll(); paintKeysSummary(); });
    }
    customBox.append(customGrid, $el("p", "muted small", "Для прокси без CORS: Base URL заканчивается на /v1 или на /chat/completions."));
    body.append(customBox);
    paintKeysSummary();
    body.append($el("p", "muted small", "По умолчанию ключи остаются на этом устройстве и не попадают в USB-бэкап или открытый Firebase. При желании их можно синхронизировать между своими устройствами только внутри зашифрованного E2E-конверта Сейфа (AES-256-GCM, Пароль №2)."));
    /* v4.3: ключи можно залить одним .txt-файлом или скачать шаблон. */
    const keysTools = $el("div", "ai-keys-tools");
    const keysFile = $el("input", "ai-keys-file"); keysFile.type = "file";
    keysFile.accept = ".txt,text/plain"; keysFile.hidden = true;
    const loadKeysBtn = $el("button", "ai-keys-load", "📄 Загрузить ключи из .txt"); loadKeysBtn.type = "button";
    const templateBtn = $el("button", "ai-keys-template", "⬇ Скачать шаблон keys.txt"); templateBtn.type = "button";
    const keysNote = $el("p", "muted small ai-keys-note");
    loadKeysBtn.addEventListener("click", () => { keysFile.value = ""; keysFile.click(); });
    keysFile.addEventListener("change", () => {
      const file = keysFile.files && keysFile.files[0];
      if (!file) return;
      void (async () => {
        try {
          const parsed = parseApiKeysText(await file.text());
          const merged = mergeApiKeys(keys, parsed);
          const added = keysView(merged).totalCount - keysView(keys).totalCount;
          keys = saveKeys(merged);
          applyAll(); paintKeysSummary();
          keysNote.textContent = added > 0 ? `Добавлено ключей: ${added}.` : "Новых ключей в файле не нашлось.";
          if (hasAnyKey(keys) && store.options.consentState === "unset") ensureConsent();
          app.notify(added > 0 ? "Ключи загружены" : "Новых ключей нет");
        } catch { app.notify("Не удалось прочитать файл с ключами"); }
      })();
    });
    templateBtn.addEventListener("click", () => {
      try {
        const url = URL.createObjectURL(new Blob([apiKeysTemplate()], { type: "text/plain;charset=utf-8" }));
        const link = document.createElement("a");
        link.href = url; link.download = "keys.txt";
        document.body.append(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        app.notify("Шаблон keys.txt скачан");
      } catch { app.notify("Скачивание недоступно"); }
    });
    keysTools.append(loadKeysBtn, templateBtn);
    body.append(keysTools, keysFile, keysNote);
    const consentLine = $el("p", "muted small ai-consent-status"), consentBtn = $el("button", "ai-consent-toggle"); consentBtn.type = "button";
    refreshers.push(() => {
      const st = o().consentState;
      consentLine.textContent = "Согласие на отправку текста в ИИ: " + ({ accepted: "дано", declined: "отклонено", unset: "не задано" })[st];
      consentBtn.textContent = st === "accepted" ? "Отозвать согласие" : "Включить согласие…";
    });
    consentBtn.addEventListener("click", () => {
      if (o().consentState === "accepted") { queue.abort(); store.update({ consentState: "declined" }).catch(e => app.notify(e.message)); }
      else ensureConsent();
    });
    body.append(consentLine, consentBtn);
    const models = $el("details", "ai-models"); models.append($el("summary", undefined, "Модели и порядок резерва"));
    const mInputs = {}, mSelects = {}, accountModels = { gemini: [], groq: [] };
    const SLOT_PROVIDER = { geminiDeep: "gemini", geminiMain: "gemini", geminiLite: "gemini", groqMain: "groq", openrouterMain: "openrouter" };
    const fillSelect = k => {
      const sel = mSelects[k], current = (mInputs[k].value || "").trim();
      const ids = mergeModelOptions(MODEL_PRESETS[k].map(p => p.id), accountModels[SLOT_PROVIDER[k]] || []);
      const options = ids.map(id => {
        const preset = MODEL_PRESETS[k].find(p => p.id === id);
        const op = $el("option", undefined, preset?.note ? `${id} — ${preset.note}` : id); op.value = id; return op;
      });
      const custom = $el("option", undefined, CUSTOM_MODEL_LABEL); custom.value = CUSTOM_MODEL_VALUE;
      sel.replaceChildren(...options, custom);
      sel.value = ids.includes(current) ? current : CUSTOM_MODEL_VALUE;
    };
    const saveModel = (k, value) => store.update(cur => ({ models: { ...cur.models, [k]: value || DEFAULT_MODELS[k] } }));
    for (const [k, t] of [["geminiDeep", "0. Gemini Deep — сложные задачи и IELTS"], ["geminiMain", "1. Gemini (основная)"], ["groqMain", "2. Groq"], ["openrouterMain", "3. OpenRouter"], ["geminiLite", "4. Gemini Lite (в последнюю очередь)"]]) {
      const i = $el("input", "ai-model-input"); i.type = "text"; i.spellcheck = false; i.placeholder = "ID модели"; mInputs[k] = i;
      i.setAttribute("autocapitalize", "off"); i.setAttribute("autocorrect", "off");
      const sel = $el("select", "ai-model-select"); sel.id = "ai-model-select-" + k; sel.setAttribute("aria-label", t + ": выбрать модель"); mSelects[k] = sel;
      i.id = "ai-model-input-" + k;
      sel.addEventListener("change", () => {
        if (sel.value === CUSTOM_MODEL_VALUE) { i.focus(); i.select?.(); return; }
        i.value = sel.value; saveModel(k, sel.value);
      });
      i.addEventListener("change", () => { i.value = i.value.trim(); saveModel(k, i.value); fillSelect(k); });
      const wrap = $el("div", "ai-model-row"); wrap.dataset.slot = k;
      wrap.append($el("span", "ai-model-label", t), sel, i);
      models.append(wrap);
      fillSelect(k);
    }
    refreshers.push(() => { for (const k in mInputs) { mInputs[k].value = o().models[k]; fillSelect(k); } });
    const modelStatus = $el("p", "muted small ai-model-status");
    const refreshModels = async () => {
      const pool = expandKeys(keys), parts = [];
      for (const [prov, name] of [["gemini", "Gemini"], ["groq", "Groq"]]) {
        if (!pool[prov].length) { parts.push(`${name}: нет ключа`); continue; }
        let lastErr = null, found = null;
        for (const key of pool[prov]) {
          try { found = await fetchProviderModels(prov, key, (...a) => fetch(...a)); break; } catch (e) { lastErr = e; }
        }
        if (found) { accountModels[prov] = found; parts.push(`${name}: ${found.length} моделей`); }
        else parts.push(`${name}: ${describeAiError(lastErr?.status, lastErr?.message, chain.timeoutMs).short}`);
      }
      for (const k in mSelects) fillSelect(k);
      return parts.join(" · ");
    };
    const refreshBtn = $el("button", "ai-refresh-models", "Обновить модели из API"); refreshBtn.type = "button";
    refreshBtn.addEventListener("click", async () => {
      refreshBtn.disabled = true; modelStatus.textContent = "Запрашиваю список моделей…";
      try { modelStatus.textContent = await refreshModels(); } catch (e) { modelStatus.textContent = "Не удалось обновить: " + e.message; }
      refreshBtn.disabled = false;
    });
    const reset = $el("button", undefined, "Сбросить модели по умолчанию"); reset.type = "button";
    reset.addEventListener("click", () => store.update({ models: { ...DEFAULT_MODELS } }));
    models.append(refreshBtn, modelStatus, reset); body.append(models);
    const diag = $el("details", "ai-diag"); diag.append($el("summary", undefined, "Проверка ключей и диагностика"));
    const copyBtn = $el("button", "ai-copy-report", "Копировать отчёт"); copyBtn.type = "button"; copyBtn.hidden = true;
    let lastReport = "";
    copyBtn.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(lastReport); }
      catch {
        const ta = $el("textarea"); ta.value = lastReport; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.append(ta); ta.select(); try { document.execCommand("copy"); } catch { /* буфер недоступен */ } ta.remove();
      }
      app.notify("Отчёт скопирован");
    });

    const cdStatus = $el("p", "muted small ai-cooldown-status"), cdReset = $el("button", "ai-cooldown-reset", "Сбросить паузы ключей"); cdReset.type = "button";
    const paintCd = () => {
      const t = Date.now(), act = [...chain.cooldown].filter(([, until]) => until > t);
      cdStatus.textContent = act.length ? act.map(([k, until]) => `${k.split(":")[0]}: ${({ daily: "дневная квота", minute: "минутный лимит", auth: "ключ не принят" })[chain.cooldownKinds.get(k)] || "пауза"}, ещё ${Math.ceil((until - t) / 60000)} мин`).join(" · ") : "Паузы ключей: нет";
    };
    cdReset.addEventListener("click", () => { chain.resetCooldowns(); paintCd(); app.notify("Паузы ключей сброшены"); });
    diag.addEventListener("toggle", paintCd); paintCd();
    const keyCheck = $el("button", "ai-check-keys", "Проверить ключи"); keyCheck.type = "button";
    const keyCheckList = $el("ul", "ai-key-check-list");
    keyCheck.addEventListener("click", async () => {
      keyCheck.disabled = true; copyBtn.hidden = true; const report = []; keyCheckList.replaceChildren($el("li", undefined, "Проверяю…"));
      const view = keysView(keys), plan = [];
      for (const provider of ["gemini", "groq", "openrouter", "cohere", "huggingface"]) {
        const model = tierModelsFor("reasoning", 1, provider)[0] || "";
        for (const [index] of view[provider + "Keys"].entries()) plan.push({ id: provider, provider, model, key: view[provider + "Keys"][index], index });
      }
      if (customAiReady(view)) plan.push({ id: "custom", provider: "custom", model: view.customModel, key: view.customApiKey, index: 0, custom: { baseUrl: view.customBaseUrl, apiKey: view.customApiKey, model: view.customModel } });
      const rows = [];
      for (const item of plan) {
        const link = { ...item, keyHash: keyHash(item.key), cooldownKey: modelCooldownKey(item.provider, keyHash(item.key), item.model) };
        const r = await pingConfiguredKey(link, (...a) => fetch(...a));
        r.reason = redactConfiguredSecrets(r.reason, Object.values(expandKeys(keys)).flat().filter(v => typeof v === "string" && v.length > 10));
        const mark = r.state === "ok" ? "✓ OK" : r.state === "limit" ? "⏳ 429 Лимит" : r.state === "overload" ? "⚠ 503 Перегружен" : r.state === "cors" ? "⚠ CORS / сеть" : `✕ ${r.reason || "HTTP " + r.status + " · Отказ API"}`;
        const li = $el("li", r.state === "ok" ? "ok" : "bad", `${AI_PROVIDER_LABELS[item.provider]} · ключ ${item.index + 1} · ${mark}${r.state === "ok" ? ` · ${item.model} · ${r.ms} мс` : ""}`);
        if (r.state === "cors") li.append($el("div", "muted small", "Если сеть работает, подключите CORS-прокси в «Свой OpenAI-совместимый API / прокси»."));
        report.push(li.textContent); rows.push(li); keyCheckList.replaceChildren(...rows);
      }
      if (!plan.length) keyCheckList.replaceChildren($el("li", "bad", "Нет ключей"));
      lastReport = redactConfiguredSecrets(report.join("\n"), Object.values(expandKeys(keys)).flat().filter(v => typeof v === "string" && v.length > 10)); copyBtn.hidden = false;
      keyCheck.disabled = false;
    });
    diag.append(keyCheck, keyCheckList, copyBtn, cdStatus, cdReset); body.append(diag);
    const help = $el("div", "ai-help"); help.append($el("p", "muted small", AI_ACTIVATION_HELP.enable), $el("p", "muted small", AI_ACTIVATION_HELP.activate));
    body.insertBefore(help, body.firstChild);
    const live = $el("details", "ai-live"); live.id = "ai-live-diag"; live.append($el("summary", undefined, "Диагностика работы репетитора"));
    const liveStatus = $el("p", "ai-stat ai-live-status"), liveOk = $el("p", "ai-stat ai-live-ok"), liveErr = $el("p", "ai-stat ai-live-err");
    const liveOut = $el("div", "ai-live-result"); liveOut.setAttribute("aria-live", "polite");
    let cachedBlocks = 0;
    const paintLive = () => {
      const st = describeLiveStatus({ enabled: o().enabled, nightHide: o().nightHide, nightPeek: nightPeek(), readingMode: mode(), view: app.view, hasKeys: hasAnyKey(keys), online: online(), cachedBlocks, pending: queue.jobs.length });
      liveStatus.textContent = "Статус: " + st.line; liveStatus.dataset.state = st.code;
      const last = describeLastRun(chain);
      liveOk.textContent = "Последний успех: " + last.ok; liveErr.textContent = "Последняя ошибка: " + last.error;
    };
    refreshers.push(() => { cache.stats().then(s => { cachedBlocks = s.blocks || 0; paintLive(); }).catch(paintLive); });
    live.addEventListener("toggle", () => { if (live.open) refreshSettings(); });
    const liveTest = $el("button", "ai-live-test", "Тест разбора на фрагменте"); liveTest.type = "button";
    liveTest.addEventListener("click", async () => {
      liveTest.disabled = true; liveOut.replaceChildren($el("p", "muted small", "Отправляю фрагмент через каскад…"));
      const t0 = Date.now(), chunk = DIAG_SAMPLE_CHUNK, block = { index: 0, items: [{ ci: 0, id: chunk.id, chunk }] };
      try {
        if (!hasAnyKey(keys)) throw new AiError("Нет API-ключей", 0);
        if (!online()) throw new AiError("Нет сети", 0);
        const res = await manualRun({ system: buildSystemPrompt({ level: o().level, explainLang: o().explainLang, ignored: [] }), user: buildBlockUserPrompt([chunk], block), validate: text => parseAiJson(text, { allowedIds: new Set([chunk.id]), chunkTexts: new Map([[chunk.id, chunk.text]]) }) });
        const sec = ((Date.now() - t0) / 1000).toFixed(1), first = res.result[0];
        const items = [$el("p", "ok", `OK · ${sec} с · ${res.provider} · ${res.model} · заметок: ${res.result.length}`)];
        if (first) { const q = $el("p", "muted small", `«${first.quote}» — ${first.hook}`); q.lang = "ru"; items.push(q); }
        else items.push($el("p", "muted small", "Модель ответила корректным JSON без заметок — разбор работает."));
        liveOut.replaceChildren(...items);
      } catch (error) {
        const info = describeAiError(error?.status, error?.message, error?.timeoutMs || chain.timeoutMs);
        liveOut.replaceChildren($el("p", "bad", `Ошибка · ${((Date.now() - t0) / 1000).toFixed(1)} с · ${info.short}`), $el("p", "muted small", info.hint || String(error?.message || "")));
      }
      paintLive(); liveTest.disabled = false;
    });
    live.append(liveStatus, liveOk, liveErr, liveTest, liveOut); body.append(live);
    const ignoredLine = $el("p", "ai-stat"), reIgn = $el("button", undefined, "Сбросить скрытые темы"); reIgn.type = "button";
    reIgn.addEventListener("click", () => store.update({ ignoredPatterns: [] }).then(() => renderDots()));
    refreshers.push(() => { ignoredLine.textContent = `Я это знаю: ${o().ignoredPatterns.length} тем`; });
    const cacheLine = $el("p", "ai-stat");
    refreshers.push(() => { cache.stats().then(s => { cacheLine.textContent = `Сохранено блоков: ${s.blocks}` + (s.recaps ? ` · пересказов: ${s.recaps}` : ""); }).catch(() => {}); });
    const exp = $el("button", undefined, "Экспорт ИИ-заметок (.json)"); exp.type = "button";
    exp.addEventListener("click", async () => {
      try {
        const data = await cache.exportData();
        const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
        const a = $el("a"); a.href = URL.createObjectURL(blob); a.download = `ear_ai_notes_${new Date().toISOString().slice(0, 10)}.json`;
        document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      } catch (e) { app.notify("Экспорт не удался: " + e.message); }
    });
    const file = $el("input"); file.type = "file"; file.accept = ".json,application/json"; file.multiple = true; file.hidden = true;
    const imp = $el("button", undefined, "Импорт ИИ-заметок (.json)"); imp.type = "button";
    imp.addEventListener("click", () => file.click());
    file.addEventListener("change", async () => {
      const files = [...(file.files || [])]; file.value = ""; if (!files.length) return;
      /* v5.45 (TASK 7): ielts_drills импортируется с v2.4, но в сводке не считался — теперь в отчёте. */
      const sum = { blocks: 0, phrases: 0, recaps: 0, ielts_drills: 0, skipped: 0, missing: 0 };
      try {
        for (const f of files) {
          if (f.size > MAX_IMPORT_BYTES) { app.notify(`Файл ${f.name} больше 25 МБ.`); continue; }
          const r = await cache.importNotes(JSON.parse(await f.text()), { resolveChunks, defaultLevel: store.options.level });
          for (const k of ["blocks", "phrases", "recaps", "ielts_drills", "skipped"]) sum[k] += r[k] || 0;
          sum.missing += r.missingChapters?.length || 0;
        }
        app.notify(`Импортировано блоков: ${sum.blocks}, фраз: ${sum.phrases}, пересказов: ${sum.recaps}` + (sum.ielts_drills ? `, IELTS-тренировок: ${sum.ielts_drills}` : "") + (sum.skipped ? `, пропущено: ${sum.skipped}` : "") + (sum.missing ? `; глав без текста: ${sum.missing} (откройте нужную книгу)` : ""));
        await loadChapterCache();
      } catch (e) { app.notify("Импорт не удался: " + e.message); }
    });
    const clr = $el("button", undefined, "Очистить кэш ИИ"); clr.type = "button";
    clr.addEventListener("click", async () => {
      if (!globalThis.confirm("Удалить все сохранённые ИИ-заметки на этом устройстве?")) return;
      await cache.clear(); state.notes = new Map(); renderDots(); refreshSettings(); app.notify("Кэш ИИ очищен.");
    });
    const rowBtns = $el("div", "button-row"); rowBtns.append(exp, imp, clr, file);
    body.append(ignoredLine, reIgn, cacheLine, rowBtns);
    g.append(sum, body); grid.append(g);
    if (readGrid && readGrid !== grid) readGrid.append(rg);
    paintKeysSummary(); g.open = keysView(keys).totalCount === 0;
    refreshers.push(paintKeysSummary);
    refreshSettings();
  }

  /* ---- быстрый переключатель в «Ещё» ---- */
  let quick = null;
  function syncQuick() { if (quick) quick.querySelector("input").checked = store.options.enabled; }
  function buildQuick() {
    const grid = document.getElementById("more-grid");
    if (!grid || (quick && grid.contains(quick))) return;
    quick = $el("label", "check ai-quick");
    const i = $el("input"); i.type = "checkbox"; i.checked = store.options.enabled;
    i.addEventListener("change", () => store.update({ enabled: i.checked }));
    quick.append(i, document.createTextNode("✦ ИИ-пометки на полях"));
    grid.append(quick);
  }
  const more = document.getElementById("bottom-sheet-more");
  if (more) new MutationObserver(() => { if (more.open) { buildQuick(); syncQuick(); } }).observe(more, { attributes: true, attributeFilter: ["open"] });

  /* ---- выход в актив: микро-пересказ в конце главы ---- */
  const recap = { box: null, chapterId: "" };
  const recapAllowed = () => store.options.enabled && !store.options.nightHide && mode() !== "listen" && Boolean(state.chapter);
  function recapInPlace() {
    const box = recap.box; if (!box || box.parentElement !== content) return false;
    const ritual = content.querySelector(".learning-ritual");
    return ritual ? box.previousElementSibling === ritual : content.lastElementChild === box;
  }
  function placeRecap() {
    const box = recap.box; if (!box || recapInPlace()) return;
    const ritual = content.querySelector(".learning-ritual");
    if (ritual) ritual.after(box); else content.append(box);
  }
  function lastChunkOf(chapter) { return [...chapter.chunks].reverse().find(c => c.type !== "chapter_header") || null; }
  function ensureRecap() {
    if (!recapAllowed()) { recap.box?._stopDictation?.(); recap.box?.remove(); recap.box = null; return; }
    if (recap.box && recap.chapterId === state.chapter.chapter_id && recap.box.isConnected) { placeRecap(); return; }
    recap.box?._stopDictation?.();
    recap.box?.remove();
    recap.chapterId = state.chapter.chapter_id;
    recap.box = buildRecapBox(state.chapter, state.bookId);
    placeRecap();
  }
  if (globalThis.MutationObserver) new MutationObserver(() => { if (recap.box && !recapInPlace()) placeRecap(); }).observe(content, { childList: true });

  function buildRecapBox(chapter, bookId) {
    const box = $el("section", "ai-recap-box"); box.dataset.chapterId = chapter.chapter_id;
    const head = $el("div", "ai-recap-head");
    head.append($el("span", "ai-recap-title", "✦ Выход в актив: 2–3 предложения по главе"));
    const start = $el("button", "ai-recap-start", "Начать практику"); start.type = "button";
    head.append(start);
    const body = $el("div", "ai-recap-body"); body.hidden = true;
    box.append(head, body);
    let rec = null, busy = false, opened = false;
    const level = () => store.options.level, lang = () => store.options.explainLang;
    const key = () => recapKey(bookId, chapter.chapter_id, level());
    const status = $el("p", "ai-recap-status muted small");
    const alive = () => box.isConnected && recap.box === box;

    function renderReview(holder, review) {
      const out = [];
      if (review.praise.length) {
        const b = $el("section", "ai-block ai-praise"); b.append($el("h4", undefined, "Что получилось"));
        const ul = $el("ul"); for (const p of review.praise) ul.append($el("li", undefined, p)); b.append(ul); out.push(b);
      }
      if (review.upgrade) {
        const b = $el("section", "ai-block ai-upgrade"); b.append($el("h4", undefined, "Следующий шаг"), $el("p", undefined, review.upgrade)); out.push(b);
      }
      const nv = $el("section", "ai-block ai-native"); const np = $el("p", undefined, review.native_version); np.lang = "en";
      nv.append($el("h4", undefined, "Как сказал бы носитель"), np); out.push(nv);
      if (review.fixes.length) {
        const b = $el("section", "ai-block ai-fixes"); b.append($el("h4", undefined, "Точечные правки"));
        for (const f of review.fixes) {
          const item = $el("div", "ai-fix");
          const line = $el("p"); line.lang = "en";
          line.append($el("span", "ai-fix-old", f.original), document.createTextNode(" → "), $el("span", "ai-fix-new", f.better));
          item.append(line); if (f.reason) item.append($el("p", "muted small", f.reason)); b.append(item);
        }
        out.push(b);
      }
      if (review.useful_pattern) {
        const b = $el("section", "ai-block ai-pattern"), up = review.useful_pattern;
        const tpl = $el("p", "ai-template", up.template); tpl.lang = "en"; b.append($el("h4", undefined, "Полезный каркас"), tpl);
        const ul = $el("ul", "ai-examples"); for (const ex of up.examples_en.slice(0, 2)) { const li = $el("li", undefined, ex); li.lang = "en"; ul.append(li); }
        b.append(ul);
        const add = $el("button", "ai-add-ielts", "+ В колоду IELTS"); add.type = "button";
        add.addEventListener("click", async () => {
          if (!app.dictionary?.saveCard) return app.notify("Словарь недоступен.");
          add.disabled = true;
          try { await app.dictionary.saveCard(buildRecapIeltsCard(up, { bookId, chapterId: chapter.chapter_id, lastChunk: lastChunkOf(chapter), nativeVersion: review.native_version })); add.textContent = "✓ В колоде IELTS"; }
          catch (e) { add.disabled = false; app.notify("Не удалось сохранить: " + e.message); }
        });
        b.append(add); out.push(b);
      }
      holder.replaceChildren(...out);
    }

    /* v5.7: реальная запись голоса → callAudioJson (с согласием). Только качественный разбор, без Band. */
    async function runVoiceAnswer(button, holder, task) {
      if (button._rec) { button._rec.stop(); return; }
      if (!hasAnyKey(keys)) { holder.replaceChildren($el("p", "muted small", "Для разбора голоса нужен ключ Gemini (настройки → ИИ-репетитор).")); return; }
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") { holder.replaceChildren($el("p", "muted small", "Запись голоса недоступна в этом браузере.")); return; }
      let stream = null;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
      catch { holder.replaceChildren($el("p", "muted small", "Нет доступа к микрофону. Его можно включить в настройках сайта.")); return; }
      const mime = MediaRecorder.isTypeSupported?.("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "";
      const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      const chunks = []; const started = Date.now();
      const idle = button.textContent;
      const tick = setInterval(() => { const sec = Math.floor((Date.now() - started) / 1000); button.textContent = `Стоп · ${sec} с (достаточно ${VOICE_BRIDGE_MIN_SEC}–${VOICE_BRIDGE_MAX_SEC})`; if (sec >= VOICE_BRIDGE_MAX_SEC) recorder.stop(); }, 500);
      recorder.addEventListener("dataavailable", event => { if (event.data?.size) chunks.push(event.data); });
      recorder.addEventListener("stop", async () => {
        clearInterval(tick); stream.getTracks().forEach(t => t.stop()); button._rec = null; button.textContent = idle;
        const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        if (blob.size < 2000) { holder.replaceChildren($el("p", "muted small", "Запись получилась слишком короткой. Попробуйте ещё раз.")); return; }
        holder.replaceChildren($el("p", "muted small", "Слушаю запись…"));
        try {
          const p = buildVoiceBridgePrompts({ question: task.question, targets: task.target_words, level: store.options.level, explainLang: store.options.explainLang });
          const res = await api.callAudioJson({ system: p.system, user: p.user, audioBase64: await voiceBridgeBlobToBase64(blob), mimeType: blob.type, maxTokens: 900, timeoutMs: 45000 });
          const fb = parseVoiceBridgeFeedback(res.data);
          if (!fb) throw new Error("модель не вернула разбор");
          const box2 = $el("section", "ai-block ai-voice-feedback");
          for (const [title, text] of [["Связность", fb.coherence], ["Апгрейд лексики", fb.lexical_upgrade], ["Произношение", fb.pronunciation], ["Следующий шаг", fb.next_step]]) {
            if (text) box2.append($el("h4", undefined, title), $el("p", undefined, text));
          }
          const toPron = $el("button", "ai-add-ielts", "Отработать в Произношении"); toPron.type = "button";
          toPron.addEventListener("click", () => openPronunciationWith({ text: task.question, source: "voice-bridge" }));
          box2.append(toPron);
          holder.replaceChildren(box2);
        } catch (e) { holder.replaceChildren($el("p", "muted small", "Разбор не выполнен: " + (e?.message || e) + ". Можно ответить письменно выше.")); }
      });
      button._rec = recorder;
      try { recorder.start(); } catch {
        /* v5.43 (AUDIT-W3): неудачный старт записи отпускает микрофон. */
        clearInterval(tick); try { stream.getTracks().forEach(t => t.stop()); } catch { /* уже закрыт */ }
        button._rec = null; button.textContent = idle;
        holder.replaceChildren($el("p", "muted small", "Не удалось начать запись. Попробуйте ещё раз."));
        return;
      }
      tick;
    }

    function renderTask() {
      const q = $el("p", "ai-recap-q", rec.task.question); q.lang = "en";
      const chips = $el("div", "ai-recap-chips"); chips.append($el("span", "muted small", "Опорные слова: "));
      for (const w of rec.task.target_words) { const c = $el("span", "ai-chip", w); c.lang = "en"; chips.append(c); }
      const ta = $el("textarea", "ai-recap-input"); ta.rows = 4; ta.maxLength = 800; ta.lang = "en"; ta.spellcheck = true;
      ta.placeholder = "Write 2–3 sentences in English…"; ta.value = rec.answer || "";
      const counter = $el("span", "ai-recap-count muted small");
      const upd = () => { counter.textContent = "Слов: " + countWords(ta.value); };
      ta.addEventListener("input", upd); upd();
      const result = $el("div", "ai-recap-result");
      const check = $el("button", "ai-recap-check", "Проверить ответ"); check.type = "button";
      const retry = $el("button", "ai-recap-retry", "Повторить"); retry.type = "button"; retry.hidden = true;
      const mic = $el("button", "ai-mic", "🎤 Надиктовать (EN)"); mic.type = "button";
      const dict = attachDictation(mic, ta, { status, lang: "en-US", continuous: true });
      box._stopDictation?.(); box._stopDictation = dict.stop;
      const row = $el("div", "button-row"); row.append(mic, check, retry, counter);
      status.textContent = "";
      const voice = $el("button", "ai-recap-voice", "Ответить голосом (45–60 с)"); voice.type = "button";
      const voiceOut = $el("div", "ai-recap-voice-out");
      voice.addEventListener("click", () => { void runVoiceAnswer(voice, voiceOut, rec.task); });
      body.replaceChildren(q, chips, ta, row, voice, voiceOut, status, result);
      if (rec.review) renderReview(result, rec.review);
      const run = async () => {
        if (busy) return;
        const answer = ta.value.trim();
        if (countWords(answer) < 3) { status.textContent = "Напишите хотя бы 2–3 коротких предложения (минимум 3 слова)."; return; }
        if (!hasAnyKey(keys)) { status.textContent = "Добавьте API-ключ в настройках ИИ."; return; }
        if (!online()) { status.textContent = "Нет сети."; retry.hidden = false; return; }
        busy = true; check.disabled = retry.disabled = true; retry.hidden = true; status.textContent = "Проверяю…";
        try {
          const p = buildRecapReviewPrompts({ level: level(), explainLang: lang(), digest: buildChapterDigest(chapter.chunks), question: rec.task.question, targets: rec.task.target_words, answer });
          const res = await manualRun({ system: p.system, user: p.user, validate: text => parseRecapReview(text, answer), profile: "deep", maxOutputTokens: 4096 });
          rec = await cache.putRecap({ ...rec, answer, review: res.result, explain_lang: lang() });
          if (alive()) { status.textContent = ""; renderReview(result, rec.review); }
        } catch (e) { if (alive()) { status.textContent = "Не удалось проверить: " + (e.message || e); retry.hidden = false; } }
        finally { busy = false; check.disabled = retry.disabled = false; }
      };
      check.addEventListener("click", run); retry.addEventListener("click", run);
    }

    async function begin() {
      if (busy) return;
      opened = !opened || !rec;
      if (!opened) { body.hidden = true; start.textContent = "Начать практику"; return; }
      body.hidden = false; start.textContent = "Свернуть";
      if (!rec) {
        try { rec = (await cache.getRecap(key())) || null; } catch { rec = null; }
        if (rec && !sanitizeRecapTask(rec.task)) rec = null;
      }
      if (!rec) {
        if (!hasAnyKey(keys)) { body.replaceChildren($el("p", "muted", "Для задания нужен API-ключ (настройки → ИИ-репетитор).")); return; }
        if (!online()) { body.replaceChildren($el("p", "muted", "Нет сети: задание ещё не сохранено в кэше.")); return; }
        busy = true; start.disabled = true; body.replaceChildren($el("p", "muted", "Готовлю вопрос…"));
        try {
          const cards = Array.isArray(app.srs?.cards) ? app.srs.cards : [];
          const notes = [...state.notes.values()].flat();
          const targets = pickRecapTargets({ cards, notes, bookId, chapterId: chapter.chapter_id });
          const p = buildRecapTaskPrompts({ level: level(), digest: buildChapterDigest(chapter.chunks), targets });
          const res = await manualRun({ system: p.system, user: p.user, validate: parseRecapTask });
          rec = await cache.putRecap({ key: key(), book_id: bookId, chapter_id: chapter.chapter_id, level: level(), task: res.result, answer: "", explain_lang: lang(), created_at: Date.now() });
        } catch (e) {
          if (alive()) { const retry = $el("button", undefined, "Получить задание"); retry.type = "button"; retry.addEventListener("click", () => { opened = false; begin(); });
            body.replaceChildren($el("p", "muted", "Не удалось получить задание: " + (e.message || e)), retry); }
          opened = false; return;
        } finally { busy = false; start.disabled = false; }
      }
      if (alive()) renderTask();
    }
    start.addEventListener("click", () => { begin(); });
    return box;
  }

  /* ---- запасной разбор в карточке слова ---- */
  const wordSheet = document.getElementById("bottom-sheet-word");
  const PROVIDER_LABEL = { gemini: "Gemini", groq: "Groq", openrouter: "OpenRouter" };
  async function analysePhrase(box, payload, owner = "word", opts = {}) {
    const speed = opts.speed === "fast" ? "fast" : "quality";
    const out = $el("div", "ai-phrase-out"); box.replaceChildren(out);
    const scope = beginScope(owner), live = () => scope.alive() && out.isConnected;
    const chapter = payload.chapter || reader.chapter, book = reader.book;
    const ci = chapter?.chunks.findIndex(c => c.id === payload.chunk.id) ?? -1;
    if (ci < 0) { out.textContent = "Фраза не найдена в текущей главе."; return; }
    const o = store.options, bookId = payload.bookId || book?.book_id, chunk = chapter.chunks[ci];
    if (!bookId) { out.textContent = "Книга не определена."; return; }
    const wordText = String(payload.wordText || "").trim();
    const cacheChunkId = phraseCacheChunkId(chunk.id, wordText);
    const key = phraseKey(bookId, chapter.chapter_id, cacheChunkId, o.level, o.explainLang);
    const t0 = Date.now(), statusEl = $el("p", "ai-phrase-status muted small"), liveBox = $el("div", "ai-phrase-live");
    const statusText = () => { const c = chain.current, name = PROVIDER_LABEL[c?.provider] || (speed === "fast" ? "Быстрый слот" : "ИИ"); return `${name} · ${Math.floor((Date.now() - t0) / 1000)} с…`; };
    statusEl.textContent = statusText(); statusEl.setAttribute("role", "status"); liveBox.append(statusEl);
    if (speed !== "fast" && hasAnyKey(keys)) {
      const faster = $el("button", "ai-phrase-faster", "⚡ Быстрее"); faster.type = "button";
      faster.addEventListener("click", () => { if (live()) analysePhrase(box, payload, owner, { speed: "fast" }); });
      liveBox.append(faster);
    }
    out.replaceChildren(liveBox);
    const tick = setInterval(() => { if (!live() || !statusEl.isConnected) { clearInterval(tick); return; } statusEl.textContent = statusText(); }, 1000);
    try {
      let rec = await cache.getPhrase(key), note = rec?.note;
      if (!live()) return;
      if (!note) {
        if (!online()) throw new Error("Нет сети, а в кэше разбора ещё нет.");
        const res = await manualRun({
          system: buildSystemPrompt({ level: o.level, explainLang: o.explainLang, ignored: [], mode: "phrase" }),
          user: buildPhraseUserPrompt(chapter.chunks, ci, wordText), signal: scope.signal, profile: speed === "fast" ? "fast" : "deep", order: speedLinkOrder(speed), maxOutputTokens: 6144,
          validate: text => {
            const n = parseAiJson(text, { allowedIds: new Set([chunk.id]), max: 1 });
            if (!n.length) throw new AiParseError("Пустой разбор");
            const note0 = n[0];
            /* Цитата, которой нет в тексте фрагмента, — возможная галлюцинация: отбрасываем её, а не подменяем. */
            if (note0.quote && !quoteInChunk(note0.quote, chunk.text)) note0.quote = "";
            return note0;
          }
        });
        if (!live()) return;
        note = res.result;
        await cache.putPhrase({ bookId, chapterId: chapter.chapter_id, chunkId: cacheChunkId, level: o.level, explainLang: o.explainLang, note });
      }
      if (!live()) return;
      out.replaceChildren(renderNote(app, note, { bookId, chapterId: chapter.chapter_id, chunk }, practiceOpts));
    } catch (e) { if (live()) out.textContent = e?.name === "AbortError" ? "Запрос отменён." : "Не удалось разобрать: " + e.message; }
    finally { clearInterval(tick); if (scopes.get(owner) === scope && !scope.alive()) scopes.delete(owner); }
  }
  /* ---- Connected Speech + 0.80× ---- */
  const slow = createSlowPlayback({
    audio: app.audio,
    dictionary: { cancelSpeech: () => app.dictionary?.cancelSpeech?.(), speak: (...a) => app.dictionary?.speak?.(...a) },
    hasAudio: async () => {
      if (!app.audio?.loaded || !state.bookId) return false;
      try { return (await app.storage.audioStatus(state.bookId)) !== "none"; } catch { return true; }
    }
  });
  window.addEventListener("pagehide", () => slow.stop());
  const CS_LABELS = { linking: "Слияние", elision: "Выпадение звука", assimilation: "Ассимиляция", weak_form: "Редукция слабой формы" };
  /* v3.3: «🎧 Из книги» (отрезок голосом диктора, офлайн) и «🎙 Вариант ИИ» (BYOK TTS, кэш). */
  const AI_VOICES = ["Kore", "Puck", "Charon", "Aoede", "Fenrir", "Zephyr"], ttsMem = new Map(); let ttsVoiceIdx = 0, ttsAudio = null, ttsUrl = "";
  /* v5.6 (P1-08): озвучка ИИ — полноценный источник PlaybackController, URL освобождается и при перезаписи, и при ошибке. */
  let aiTtsSource = null;
  function ensureAiTtsSource() {
    if (aiTtsSource) return;
    aiTtsSource = playback.registerSource("ai_tts", {
      pause: () => { if (ttsAudio) { try { ttsAudio.pause(); } catch { /* уже на паузе */ } } },
      getTitle: () => "Озвучка ИИ",
      getKind: () => "voice"
    });
  }
  function stopTtsAudio() {
    if (ttsAudio) { try { ttsAudio.pause(); } catch { /* уже на паузе */ } ttsAudio = null; }
    if (ttsUrl) { try { URL.revokeObjectURL(ttsUrl); } catch { /* уже освобождён */ } ttsUrl = ""; }
    try { playback.notifyPlaying("ai_tts", false); } catch { /* контроллер ещё не поднят */ }
  }
  const ttsCacheReq = (voice, text) => "https://ear.local/tts/" + voice + "/" + encodeURIComponent(text.slice(0, 200));
  async function ttsCache() { try { return globalThis.caches ? await caches.open("ear-dict-ext-v7b-1") : null; } catch { return null; } }
  /* v5.2 (DEV-03/04): TTS-превью gemini-2.5-flash-preview-tts отключается (официально 30.01.2027, часть источников называет 18.12.2026),
     Groq playai-tts снят. Актуально: gemini-3.8-flash-lite-tts / gemini-3.8-flash-tts (бесплатно в AI Studio, v1beta)
     и Groq Orpheus (WAV). v5.3 (DEV-44): Groq Orpheus убран из основного резерва — на бесплатном ключе не работает без принятия условий, мгновенный откат на голос устройства.
     Модели 3.8 читают text дословно: стиль передаётся только через speech_metadata, а не префиксом в тексте. */
  const GROQ_VOICES = ["hannah", "diana", "autumn", "austin", "daniel", "troy"];
  async function fetchAiVoice(text, voice, signal) {
    const e = expandKeys(keys), gem = e.gemini[0], groqKey = e.groq[0], groq = null;
    if (!gem) throw new Error(groqKey ? TTS_GROQ_NOTE : "Добавьте ключ Gemini в настройках ИИ.");
    if (!online()) throw new Error("Нет сети: вариант ИИ можно получить только онлайн.");
    /* v5.6 (P0-05): озвучка не обходит паузу ключа после лимита и считается в дневной расход провайдера. */
    const gemLink = buildLinks(keys, store.options.models).find(link => link.provider === "gemini" && link.key === gem);
    if (gemLink && chain.isCoolingKey(gemLink.cooldownKey)) throw new Error("Ключ Gemini на паузе после лимита. Попробуйте позже или голос устройства.");
    let lastErr = null;
    if (gem) {
      for (const model of TTS_MODELS.gemini) {
        try {
          const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: "POST", signal,
            headers: { "Content-Type": "application/json", "x-goog-api-key": gem },
            body: JSON.stringify({ contents: [{ parts: [{ text, speech_metadata: { style: "Natural British English, calm natural pace" } }] }], generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } } }) });
          if (!r.ok) {
            lastErr = new Error("Gemini TTS: HTTP " + r.status);
            if (r.status === 429) {
              bumpProviderUsage("gemini", "errors");
              if (gemLink) chain.setCooldown(gemLink.cooldownKey, Date.now() + COOLDOWN_MS, "minute");
              break;
            }
            continue;
          }
          const j = await r.json(), part = j?.candidates?.[0]?.content?.parts?.find(p => p.inlineData?.data), b64 = part?.inlineData?.data;
          if (!b64) { lastErr = new Error("Gemini TTS не вернул аудио."); continue; }
          bumpProviderUsage("gemini");
          const bin = atob(b64), pcm = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) pcm[i] = bin.charCodeAt(i);
          const rate = Number(/rate=(\d+)/.exec(part.inlineData.mimeType || "")?.[1]) || 24000;
          return new Blob([pcm16ToWav(pcm, rate)], { type: "audio/wav" });
        } catch (err) { if (err?.name === "AbortError") throw err; lastErr = err; }
      }
    }
    if (groq) {
      try {
        const gv = GROQ_VOICES[Math.max(0, AI_VOICES.indexOf(voice)) % GROQ_VOICES.length];
        const r = await fetch("https://api.groq.com/openai/v1/audio/speech", { method: "POST", signal, headers: { "Content-Type": "application/json", Authorization: "Bearer " + groq },
          body: JSON.stringify({ model: TTS_MODELS.groq, input: text.slice(0, 200), voice: gv, response_format: "wav" }) });
        if (r.ok) return await r.blob();
        lastErr = new Error("Groq TTS: HTTP " + r.status + (r.status === 400 || r.status === 403 ? " (примите условия модели Orpheus в консоли Groq)" : ""));
      } catch (err) { if (err?.name === "AbortError") throw err; lastErr = err; }
    }
    throw lastErr || new Error("Облачная озвучка недоступна.");
  }
  async function playAiVoice(text, btn, again) {
    const clean = String(text || "").replace(/\s+/g, " ").trim().slice(0, 200); if (!clean) return;
    stopTtsAudio(); ensureAiTtsSource();
    slow.stop(); try { app.audio?.pause?.(); } catch {}
    playback.claimFocus("ai_tts");
    const voice = AI_VOICES[(again ? ++ttsVoiceIdx : ttsVoiceIdx) % AI_VOICES.length], key = voice + "|" + clean, label = btn.textContent;
    btn.disabled = true; btn.textContent = "🎙 Генерирую…";
    try {
      let blob = ttsMem.get(key);
      if (!blob) {
        const c = await ttsCache(), req = ttsCacheReq(voice, clean), hit = c ? await c.match(req) : null;
        if (hit) blob = await hit.blob();
        else { blob = await fetchAiVoice(clean, voice, undefined); try { await c?.put(req, new Response(blob, { headers: { "Content-Type": blob.type || "audio/wav" } })); } catch {} }
        ttsMem.set(key, blob); if (ttsMem.size > 20) ttsMem.delete(ttsMem.keys().next().value);
      }
      /* v5.43 (AUDIT-W3): новый блоб освобождает предыдущий, иначе двойное аудио и утечка. */
      stopTtsAudio();
      const url = URL.createObjectURL(blob), a = new Audio(url); ttsAudio = a; ttsUrl = url;
      const release = () => {
        try { URL.revokeObjectURL(url); } catch { /* уже освобождён */ }
        if (ttsUrl === url) ttsUrl = "";
        if (ttsAudio === a) ttsAudio = null;
        try { playback.notifyPlaying("ai_tts", false); } catch { /* контроллер не поднят */ }
      };
      a.addEventListener("ended", release, { once: true });
      a.addEventListener("error", release, { once: true });
      await a.play();
      playback.notifyPlaying("ai_tts", true);
    } catch (e) {
      stopTtsAudio();
      if (e?.name === "AbortError") return;
      /* v5.2: мгновенный локальный фолбэк на голос устройства (Web Speech), без краша. */
      const spoke = (() => { try { return typeof app.dictionary?.speak === "function" ? (app.dictionary.speak(clean), true) : false; } catch { return false; } })();
      app.notify((spoke ? "Облачная озвучка недоступна — читает голос устройства. " : "Вариант ИИ недоступен: ") + String(e?.message || e).slice(0, 70));
    }
    finally { btn.disabled = false; btn.textContent = label; }
  }
  function openPronunciationWith(payload) {
    const data = buildPronPreload(payload);
    if (!data) { app.notify("Нет фразы для Произношения."); return; }
    try { localStorage.setItem(PRON_PRELOAD_LS, JSON.stringify(data)); } catch { /* память переполнена — откроем модуль без подстановки */ }
    try { if (wordSheet?.open) wordSheet.close(); } catch { /* лист уже закрыт */ }
    try { window.dispatchEvent(new CustomEvent("hub:open-module", { detail: { id: "pronunciation" } })); } catch { app.notify("Произношение откроется из Хаба."); }
  }
  function csAudioRow(phrase, slice, chunk) {
    const row = $el("div", "ai-cs-audio"), book = $el("button", "ai-cs-sub ai-cs-book", "🎧 Из книги"), slowBtn = $el("button", "ai-cs-sub ai-cs-slow", "1.00×"), ai = $el("button", "ai-cs-sub ai-cs-ai", "🎙 Вариант ИИ");
    for (const b of [book, slowBtn, ai]) b.type = "button";
    let ladderRate = 1;
    slowBtn.setAttribute("aria-pressed", "false"); slowBtn.title = "Лесенка скорости: 0.75× → 1.00× → 1.15×"; slowBtn.dataset.rate = "1";
    slowBtn.addEventListener("click", () => { ladderRate = nextCsSpeed(ladderRate); slowBtn.textContent = ladderRate.toFixed(2) + "×"; slowBtn.dataset.rate = String(ladderRate); slowBtn.setAttribute("aria-pressed", String(ladderRate !== 1)); });
    book.addEventListener("click", async () => {
      if (slow.active) { slow.stop(); book.textContent = "🎧 Из книги"; return; }
      if (ttsAudio) { try { ttsAudio.pause(); } catch {} ttsAudio = null; }
      const rate = ladderRate;
      const src = slice ? { start_ms: slice.startMs, end_ms: slice.endMs, text: phrase } : chunk;
      book.textContent = "⏹ Стоп";
      try { await slow.start(src, { rate, tailMs: 0, ttsText: phrase }); }
      catch (e) { app.notify("Не удалось воспроизвести: " + e.message); }
      const poll = setInterval(() => { if (!slow.active || !book.isConnected) { clearInterval(poll); book.textContent = "🎧 Из книги"; } }, 200);
    });
    let n = 0; ai.addEventListener("click", () => playAiVoice(phrase, ai, n++ > 0));
    row.append(book, slowBtn, ai); return row;
  }
  function renderConnected(holder, cs, chunk) {
    const text = $el("p", "ai-cs-text", cs.connected_text); text.lang = "en";
    const ul = $el("ul", "ai-cs-items");
    let stress = null;
    if (cs.stress_words?.length) { stress = $el("p", "ai-cs-stress"); stress.lang = "en"; stress.append($el("span", "ai-cs-stress-label", "Ударные слова: "), document.createTextNode(cs.stress_words.join(" · "))); }
    for (const it of cs.items) {
      const li = $el("li", "ai-cs-item"); li.dataset.type = it.type;
      const frag = $el("strong", "ai-cs-frag", it.fragment); frag.lang = "en";
      li.append($el("span", "ai-cs-badge", CS_LABELS[it.type]), document.createTextNode(" "), frag);
      if (it.ipa) { li.append(document.createTextNode(" ")); const ipa = $el("span", "ai-cs-ipa", it.ipa); ipa.lang = "en"; li.append(ipa); }
      li.append($el("div", "ai-cs-note", it.note)); ul.append(li);
    }
    const practice = (phrase, ipa, slice) => { const b = $el("button", "ai-cs-practice", "Отработать в Произношении"); b.type = "button"; b.addEventListener("click", () => openPronunciationWith({ text: phrase, ipa, slice, bookId: reader.book?.book_id })); return b; };
    const mkAudio = (phrase, slice) => csAudioRow(phrase, slice, chunk);
    ul.querySelectorAll(".ai-cs-item").forEach((li, n) => {
      const fragText = String(cs.items[n]?.fragment || "").replace(/[…/|]+/g, " ");
      const slice = findPhraseAudioSlice(fragText, chunk.words, chunk);
      li.append(mkAudio(fragText, slice), practice(fragText, cs.items[n]?.ipa || "", slice));
    });
    const whole = csAudioRow(chunk.text, { startMs: chunk.start_ms, endMs: chunk.end_ms }, chunk);
    holder.replaceChildren(...[text, stress, ul, whole, practice(chunk.text, "", { startMs: chunk.start_ms, endMs: chunk.end_ms })].filter(Boolean));
  }
  async function analyseConnected(holder, payload) {
    const out = $el("div", "ai-phrase-out"); holder.replaceChildren(out);
    const scope = beginScope("word"), live = () => scope.alive() && out.isConnected;
    const chapter = reader.chapter, book = reader.book;
    const chunk = chapter?.chunks.find(c => c.id === payload.chunk.id);
    if (!chunk) { out.textContent = "Фраза не найдена в текущей главе."; return; }
    const bookId = book.book_id, lang = store.options.explainLang;
    out.textContent = "Разбираю произношение…";
    try {
      const rec = await cache.getCs(csKey(bookId, chapter.chapter_id, chunk.id, lang));
      let cs = rec?.cs;
      if (!live()) return;
      if (!cs) {
        if (!online()) throw new Error("Нет сети, а в кэше разбора ещё нет.");
        const res = await manualRun({ system: buildConnectedSystemPrompt({ explainLang: lang }), user: buildConnectedUserPrompt(chunk), validate: parseConnectedJson, signal: scope.signal });
        if (!live()) return;
        cs = res.result;
        await cache.putCs({ bookId, chapterId: chapter.chapter_id, chunkId: chunk.id, explainLang: lang, cs });
      }
      if (live()) renderConnected(out, cs, chunk);
    } catch (e) { if (live()) out.textContent = e?.name === "AbortError" ? "Запрос отменён." : "Не удалось разобрать: " + e.message; }
  }
  function wordInsideMark(el) {
    try {
      const p = el?.closest?.("p"); if (!p) return false; const w = el.getBoundingClientRect(), cx = (w.left + w.right) / 2;
      for (const m of p.querySelectorAll(".ai-mark")) { const r = m.getBoundingClientRect(); if (cx >= r.left - 1 && cx <= r.right + 1 && Math.abs(r.top - w.bottom) <= Math.max(10, w.height * 0.6)) return true; }
    } catch { /* геометрия недоступна */ }
    return false;
  }
  function decorateWordSheet() {
    if (!wordSheet?.open || wordSheet.querySelector(".ai-phrase-box")) return;
    const payload = state.lastWord;
    if (!payload?.chunk || !store.options.enabled || !wordSheet.querySelector(".dictionary-card")) return;
    const box = $el("div", "ai-phrase-box"), actions = $el("div", "ai-phrase-actions"), result = $el("div", "ai-phrase-result");
    box.append(actions, result); wordSheet.append(box);
    try {
      const ci = state.chapter?.chunks?.findIndex(c => c.id === payload.chunk.id) ?? -1, list = visibleByChunk().get(payload.chunk.id);
      if (ci >= 0 && list?.length && wordInsideMark(payload.targetEl)) {
        const link = $el("button", "ai-note-link", "✦ Заметка ИИ по этой фразе →"); link.type = "button";
        link.addEventListener("click", () => { wordSheet.close(); openNotes(ci, list); });
        box.prepend(link);
      }
    } catch { /* ссылка необязательна */ }
    const addCs = () => {
      if (actions.querySelector(".ai-cs-btn")) return;
      const b = $el("button", "ai-phrase-btn ai-cs-btn", "🎧 Беглая речь (Connected Speech)"); b.type = "button";
      b.addEventListener("click", () => analyseConnected(result, payload)); actions.append(b);
    };
    if (hasAnyKey(keys)) {
      const row = $el("div", "ai-speed-row");
      const fast = $el("button", "ai-phrase-btn ai-speed-btn", "⚡ Быстро"), deep = $el("button", "ai-phrase-btn ai-speed-btn", "✦ Качественно");
      fast.type = deep.type = "button"; fast.title = "Groq / Flash-Lite — самый быстрый слот"; deep.title = "Основной / глубокий слот (Gemini)";
      fast.addEventListener("click", () => analysePhrase(result, payload, "word", { speed: "fast" }));
      deep.addEventListener("click", () => analysePhrase(result, payload, "word", { speed: "quality" }));
      row.append(fast, deep); actions.append(row); addCs();
    } else if (reader.book && reader.chapter) {
      cache.getCs(csKey(reader.book.book_id, reader.chapter.chapter_id, payload.chunk.id, store.options.explainLang))
        .then(r => { if (r?.cs) addCs(); }).catch(() => {});
    }
  }
  if (wordSheet) {
    new MutationObserver(decorateWordSheet).observe(wordSheet, { childList: true, attributes: true, attributeFilter: ["open"] });
    wordSheet.addEventListener("close", () => { state.lastWord = null; slow.stop(); endScope("word"); });
  }

  document.addEventListener("ear:srschange", e => { if (e.detail?.action === "import") store.reload().then(() => { loadChapterCache(); }); });

  const api = {
    ready: store.ready, ensureConsent: () => ensureConsent(), store, cache, chain, queue, get options() { return { ...store.options, models: { ...store.options.models } }; },
    setOptions: patch => store.update(patch), getKeys: () => keysView(keys),
    attachAiStatusBar, countConfiguredKeys: () => countConfiguredKeys(keys), configuredProviderCount: () => configuredProviderCount(keys),
    setKeys: next => { keys = saveKeys({ ...keys, ...next }); applyAll(); return keysView(keys); },
    isAsleep, refresh: () => { renderDots(); ensureRecap(); schedule(300); },
    reanalyseChapter, preloadChapters,
    importNotes: (obj, opts = {}) => cache.importNotes(obj, { resolveChunks, defaultLevel: store.options.level, ...opts }), slowPlayback: slow,
    hasKeys: () => hasAnyKey(keys), attachDictation,
    ieltsCache: { listDrills: () => cache.listDrills(), putDrills: items => cache.putDrills(items), deleteDrill: key => cache.deleteDrill(key), clearDrills: () => cache.clearDrills() },
    /* v2.4: публичный JSON-шлюз (каскад провайдеров, cooldown, счётчик, согласие, пауза фона). */
    async callText({system,user,timeoutMs,signal,maxTokens,profile="reasoning",thinking,temperature,deadlineMs,validate=null,onStatus=null,plain=false} = {}) {
      if (!String(system || "").trim() || !String(user || "").trim()) throw new AiError("Пустой запрос к ИИ.",0);
      if (!hasAnyKey(keys)) throw new AiError("Добавьте API-ключ в настройках ИИ.",0);
      if (!online()) throw new AiError("Нет сети.",0);
      /* v5.19: профиль доходит до каскада как есть — у новостей свои модели. */
      const tierProfile = tierProfileFor(profile);
      /* v5.46: техлог фиксирует только провайдера, модель, задержку и флаг формата. */
      const diagT0 = Date.now();
      let out;
      try {
        /* v5.86 (P1-10): короткий текст по умолчанию без скрытых рассуждений. */
        const mode = thinking ?? (profile === "deep" ? undefined : "fast");
        out = await manualRun({system,user,timeoutMs,signal,maxOutputTokens:maxTokens,profile:tierProfile,tierProfile,requestProfile:profile,thinking:mode,temperature,deadlineMs,validate,tiered:true,onStatus,plain});
      } catch (error) {
        try { recordDiagEvent("ai", "call", `fail ${Date.now() - diagT0}ms text${plain ? " plain" : ""}`); } catch { /* журнал не критичен */ }
        throw error;
      }
      try { recordDiagEvent("ai", "call", `${out.provider}/${out.model} ok ${Date.now() - diagT0}ms text${plain ? " plain" : ""}`); } catch { /* журнал не критичен */ }
      return {text:out.result,provider:out.provider,model:out.model};
    },
    async callJson({ system, user, timeoutMs, signal, maxTokens, profile = "reasoning", temperature, thinking, deadlineMs, validateData = null, onStatus = null } = {}) {
      if (!String(system || "").trim() || !String(user || "").trim()) throw new AiError("Пустой запрос к ИИ.", 0);
      if (!hasAnyKey(keys)) throw new AiError("Добавьте API-ключ в настройках ИИ.", 0);
      if (!online()) throw new AiError("Нет сети.", 0);
      const t0 = Date.now();
      const tierProfile = tierProfileFor(profile);
      /* v5.46: JSON-вызов тоже попадает в техлог — без текста запроса и ответа. */
      let res;
      try {
      res = await manualRun({
        system, user, signal, timeoutMs, maxOutputTokens: maxTokens, temperature, thinking, tiered: true,
        tierProfile, onStatus, profile: tierProfile, requestProfile: profile, deadlineMs,
        validate: text => {
          let data;
          try { data = JSON.parse(extractJsonText(text)); } catch { throw new AiParseError("Ответ ИИ не JSON."); }
          /* v5.19: проверка качества JSON. false = «пусть попробует следующая модель». */
          if (typeof validateData === "function") {
            const checked = validateData(data);
            if (checked === false) throw new AiParseError("Ответ ИИ не прошёл проверку качества.");
            if (checked && typeof checked === "object") return checked;
          }
          return data;
        }
      });
      } catch (error) {
        try { recordDiagEvent("ai", "call", `fail ${Date.now() - t0}ms json`); } catch { /* журнал не критичен */ }
        throw error;
      }
      try { recordDiagEvent("ai", "call", `${res.provider}/${res.model} ok ${Date.now() - t0}ms json`); } catch { /* журнал не критичен */ }
      return { data: res.result, provider: res.provider, model: res.model, ms: Date.now() - t0 };
    },
    /* v4.4 (P0-4): честный разбор произношения по РЕАЛЬНОМУ аудио.
       Только Gemini принимает звук (inlineData), поэтому остальные провайдеры здесь не участвуют. */
    /* v5.7: фрагмент голоса рассказчика для Произношения (start_ms..end_ms) со скоростью лесенки. */
    async playNarratorSlice(src, rate = 1) { if (slow.active) slow.stop(); return slow.start({ start_ms: Number(src.start_ms), end_ms: Number(src.end_ms), text: String(src.text || "") }, { rate: Number(rate) || 1, tailMs: 0, ttsText: String(src.text || "") }); },
    stopNarratorSlice() { try { slow.stop(); } catch { /* уже остановлено */ } },
    async callAudioJson({ system, user, audioBase64, mimeType = "audio/webm", timeoutMs = 45000, signal, maxTokens = 1200, onStatus = null } = {}) {
      const audioT0 = Date.now();
      let settled = false;
      const audioStatus = (event, kind = "") => {
        const payload = { ...event, kind, seconds: Math.max(0, Math.floor((Date.now() - audioT0) / 1000)) };
        if (payload.phase === "done" || payload.phase === "fail" || payload.phase === "cancel") settled = true;
        dispatchAiStatus(payload); try { onStatus?.(payload); } catch { /* статус не ломает запрос */ }
      };
      /* v5.69 (TASK 1): любой выход — отмена, сбой или таймаут — обязан прислать
         терминальное событие `ear:aistatus`, иначе строка статуса продолжает
         считать секунды и доживает до «203 с» после 45-секундного таймаута. */
      const settle = (phase, reason) => {
        if (settled) return;
        audioStatus(phase === "cancel" ? { phase: "cancel", reason } : { phase: "fail", reason });
      };
      try {
        if (!String(system || "").trim() || !String(user || "").trim()) throw new AiError("Пустой запрос к ИИ.", 0);
        const audio = String(audioBase64 || "").trim();
        if (!audio) throw new AiError("Нет аудиозаписи для разбора.", 0);
        if (!hasAnyKey(keys)) throw new AiError("Добавьте API-ключ Gemini в настройках ИИ.", 0);
        if (!online()) throw new AiError("Нет сети.", 0);
        /* v5.6 (P0-06): отправка аудио требует того же явного согласия, что и текст. */
        if (!await ensureConsent()) throw new AiError("Без согласия на отправку данных разбор аудио невозможен.", 0);
        const links = buildAudioLinks(buildLinks(keys, store.options.models));
        if (!links.length) throw new AiError("Разбор аудио возможен только через Gemini: у других провайдеров нет приёма звука.", 0);
        const total = Math.max(5000, Number(timeoutMs) || 45000);
        const deadline = audioT0 + total;
        /* v5.69: каждая попытка короткая, весь запрос остаётся в рамках timeoutMs. */
        const attemptLimit = audioAttemptTimeout(total);
        let lastError = null;
        for (const link of links.slice(0, AUDIO_MAX_ATTEMPTS)) {
          audioStatus({ phase: "run", provider: "gemini", model: link.model, keyIndex: link.index + 1, tier: 1 });
          /* v5.6 (P0-05): пауза ключа соблюдается и здесь, а не только в ProviderChain. */
          if (chain.isCoolingKey(link.cooldownKey)) { lastError = new AiError("Ключ Gemini на паузе после лимита (429).", 429, link.id); continue; }
          const left = deadline - Date.now();
          if (left < 2000) { lastError = lastError || new AiError("ИИ не ответил за " + Math.round(total / 1000) + " с.", 0); break; }
          const limit = Math.max(2000, Math.min(attemptLimit, left));
          const ctl = new AbortController();
          const timer = setTimeout(() => ctl.abort(), limit);
          const relay = () => ctl.abort();
          try {
            if (signal) {
              if (signal.aborted) throw new AiError("Запрос отменён.", 0);
              signal.addEventListener("abort", relay, { once: true });
            }
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(link.model)}:generateContent`;
            /* v5.69: сначала thinkingBudget 0. Если конкретная модель не принимает
               настройку рассуждений (400), запрос повторяется без неё. */
            let withThinking = true;
            for (let attempt = 0; attempt < 2; attempt += 1) {
              const generationConfig = { responseMimeType: "application/json", temperature: 0.2, maxOutputTokens: Math.max(64, Math.floor(Number(maxTokens) || 1200)) };
              if (withThinking) {
                /* v5.86: Gemini 3/4 — thinkingLevel, 2.5 — thinkingBudget 0. */
                if (geminiThinkingFamily(link.model) === "level") generationConfig.thinkingConfig = { thinkingLevel: minimalThinkingLevel(link.model) };
                else generationConfig.thinkingConfig = { thinkingBudget: AUDIO_THINKING_BUDGET };
              }
              const res = await fetch(url, {
                method: "POST",
                signal: ctl.signal,
                headers: { "Content-Type": "application/json", "x-goog-api-key": link.key },
                body: JSON.stringify({
                  systemInstruction: { parts: [{ text: system }] },
                  contents: [{ role: "user", parts: [{ text: user }, { inlineData: { mimeType: String(mimeType || "audio/webm"), data: audio } }] }],
                  generationConfig,
                  safetySettings: GEMINI_SAFETY.map(item => ({ ...item }))
                })
              });
              if (res.ok) {
                const data = await res.json();
                const text = extractText(link, data);
                const parsed = JSON.parse(extractJsonText(text));
                bumpUsage("requests"); bumpProviderUsage("gemini");
                audioStatus({ phase: "done", provider: "gemini", model: link.model, keyIndex: link.index + 1, tier: 1 });
                return { data: parsed, provider: "gemini", model: link.model };
              }
              const raw = rawApiError(res.status, await res.text());
              if (withThinking && res.status === 400 && /thinking/i.test(String(raw || ""))) { withThinking = false; continue; }
              lastError = new AiError("Gemini: " + raw, res.status, link.id);
              bumpProviderUsage("gemini", "errors");
              if (res.status === 429) { chain.setCooldown(link.cooldownKey, Date.now() + COOLDOWN_MS, "minute"); audioStatus({ phase: "run", provider: "gemini", model: link.model, keyIndex: link.index + 1, tier: 1 }, "limit"); }
              break;
            }
          } catch (error) {
            const aborted = error?.name === "AbortError";
            if (aborted) {
              lastError = new AiError("ИИ не ответил за " + Math.max(1, Math.round((Date.now() - audioT0) / 1000)) + " с.", 0);
              break;
            }
            lastError = error;
          } finally {
            clearTimeout(timer);
            if (signal) signal.removeEventListener("abort", relay);
          }
        }
        bumpUsage("errors");
        const cancelled = Boolean(signal && signal.aborted);
        settle(cancelled ? "cancel" : "fail", cancelled ? "Запрос отменён" : "Gemini не принял аудио");
        throw lastError || new AiError("Разбор аудио не удался.", 0);
      } catch (error) {
        settle(error?.name === "AbortError" ? "cancel" : "fail", String(error?.message || "Разбор аудио не удался").replace(/\s+/g, " ").slice(0, 120));
        throw error;
      }
    },
    /* v5.46: фото (чек) → строгий JSON. Принимает картинки только Gemini,
       поэтому пул ключей, паузы 429, счётчики и согласие — те же, что у аудио. */
    async callImageJson({ system, user, mimeType = "image/jpeg", base64 = "", timeoutMs = 45000, signal = null } = {}) {
      if (!String(system || "").trim() || !String(user || "").trim()) throw new AiError("Пустой запрос к ИИ.", 0);
      const image = String(base64 || "").replace(/^data:[^;]+;base64,/, "").trim();
      if (!image) throw new AiError("Нет изображения для распознавания.", 0);
      if (!hasAnyKey(keys)) throw new AiError("Добавьте API-ключ Gemini в настройках ИИ.", 0);
      if (!online()) throw new AiError("Нет сети.", 0);
      /* Отправка фото наружу — только после того же явного согласия, что и текст. */
      if (!await ensureConsent()) throw new AiError("Без согласия на отправку данных распознавание фото невозможно.", 0);
      const links = buildLinks(keys, store.options.models).filter(link => link.provider === "gemini");
      if (!links.length) throw new AiError("Распознавание фото возможно только через Gemini.", 0);
      const imageT0 = Date.now();
      let lastError = null;
      for (const link of links.slice(0, 3)) {
        if (chain.isCoolingKey(link.cooldownKey)) { lastError = new AiError("Ключ Gemini на паузе после лимита (429).", 429, link.id); continue; }
        const ctl = new AbortController();
        const limit = Math.max(5000, Number(timeoutMs) || 45000);
        const timer = setTimeout(() => ctl.abort(), limit);
        const relay = () => ctl.abort();
        try {
          if (signal) {
            if (signal.aborted) throw new AiError("Запрос отменён.", 0);
            signal.addEventListener("abort", relay, { once: true });
          }
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(link.model)}:generateContent`;
          /* v5.86 (P2-01): чек читается без долгих рассуждений и с запасом под JSON. */
          const send = withThinking => fetch(url, {
            method: "POST",
            signal: ctl.signal,
            headers: { "Content-Type": "application/json", "x-goog-api-key": link.key },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: system }] },
              contents: [{ role: "user", parts: [{ text: user }, { inlineData: { mimeType: String(mimeType || "image/jpeg"), data: image } }] }],
              generationConfig: {
                responseMimeType: "application/json", temperature: 0.1, maxOutputTokens: 2048,
                ...(withThinking ? { thinkingConfig: resolveThinkingConfig("fast", null, link.model) } : {})
              },
              safetySettings: GEMINI_SAFETY.map(item => ({ ...item }))
            })
          });
          let res = await send(true);
          if (res.status === 400 && /thinking/i.test(await res.clone?.().text?.().catch(() => "") || "")) res = await send(false);
          if (!res.ok) {
            lastError = new AiError("Gemini: " + rawApiError(res.status, await res.text()), res.status, link.id);
            bumpProviderUsage("gemini", "errors");
            if (res.status === 429) chain.setCooldown(link.cooldownKey, Date.now() + COOLDOWN_MS, "minute");
            continue;
          }
          const data = await res.json();
          const parsed = JSON.parse(extractJsonText(extractText(link, data)));
          bumpUsage("requests"); bumpProviderUsage("gemini");
          try { recordDiagEvent("ai", "image", `gemini/${link.model} ok ${Date.now() - imageT0}ms`); } catch { /* журнал не критичен */ }
          return { data: parsed, provider: "gemini", model: link.model };
        } catch (error) {
          const aborted = error?.name === "AbortError";
          lastError = aborted ? new AiError("ИИ не ответил за " + Math.round(limit / 1000) + " с.", 0) : error;
          if (aborted) break;
        } finally {
          clearTimeout(timer);
          if (signal) signal.removeEventListener("abort", relay);
        }
      }
      bumpUsage("errors");
      try { recordDiagEvent("ai", "image", `fail ${Date.now() - imageT0}ms`); } catch { /* журнал не критичен */ }
      throw lastError || new AiError("Распознавание фото не удалось.", 0);
    },
    /* v4.4 (P1-4): настоящий веб-поиск Google для сводки новостей.
       v5.14: один вызов = один уровень каскада (provider/model). Внутри уровня
       перебираются ВСЕ ключи, а 429 ставит на паузу только пару (ключ, модель).
       Отдаёт обычный текст, а не JSON: grounding и строгий JSON-режим несовместимы. */
    async callGroundedText({ system, user, timeoutMs = 30000, signal, maxTokens = 1200, provider = "gemini", model = "", search = true, profile = "translate", validate = null, onStatus = null } = {}) {
      if (!search) return api.callText({system,user,timeoutMs,signal,maxTokens,profile,validate,onStatus});
      const groundedT0 = Date.now();
      const groundedStatus = (event, kind = "") => {
        const payload = { ...event, kind, seconds: Math.max(0, Math.floor((Date.now() - groundedT0) / 1000)) };
        dispatchAiStatus(payload); try { onStatus?.(payload); } catch { /* статус не ломает запрос */ }
      };
      if (!String(system || "").trim() || !String(user || "").trim()) throw new AiError("Пустой запрос к ИИ.", 0);
      if (!hasAnyKey(keys)) throw new AiError("Добавьте API-ключ Gemini в настройках ИИ.", 0);
      if (!online()) throw new AiError("Нет сети: сводка с поиском недоступна офлайн.", 0);
      /* v5.6 (P0-06): веб-поиск отправляет запрос наружу — только после согласия. */
      if (!await ensureConsent()) throw new AiError("Без согласия на отправку данных сводка с поиском недоступна.", 0);
      const links = buildLinks(keys, store.options.models).filter(link => link.provider === provider);
      if (!links.length) throw new AiError(provider === "gemini" ? "Для сводки с поиском Google нужен ключ Gemini." : `Нет ключа ${provider}.`, 0);
      const wanted = String(model || "").trim();
      const models = wanted ? [wanted] : (provider === "gemini" ? [...GROUNDING_MODELS] : [""]);
      let lastError = null;
      for (const currentModel of models) {
        for (const link of links) {
          const modelId = currentModel || link.model;
          if (!modelId) continue;
          groundedStatus({ phase: "run", provider: link.provider, model: modelId, keyIndex: link.index + 1, tier: 1 });
          const ck = modelCooldownKey(link.provider, link.keyHash, modelId);
          if (chain.isCoolingKey(ck)) { lastError = lastError || new AiError("Пара ключ+модель на паузе после лимита (429).", 429, link.id); continue; }
          /* v5.19: 402 по этому ключу — сразу дальше, без повторов. */
          if (chain.isPaymentSkipped(link)) { lastError = lastError || new AiError("Ключ на паузе: провайдер требует оплату (402).", 402, link.id); continue; }
          const ctl = new AbortController();
          const limit = Math.max(5000, Number(timeoutMs) || 30000);
          const timer = setTimeout(() => ctl.abort(), limit);
          const relay = () => ctl.abort();
          try {
            if (signal) { if (signal.aborted) throw new AiError("Запрос отменён.", 0); signal.addEventListener("abort", relay, { once: true }); }
            const gemini = link.provider === "gemini";
            const url = gemini
              ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent`
              : (link.provider === "groq" ? "https://api.groq.com/openai/v1/chat/completions" : "https://openrouter.ai/api/v1/chat/completions");
            const init = gemini ? {
              method: "POST",
              signal: ctl.signal,
              headers: { "Content-Type": "application/json", "x-goog-api-key": link.key },
              body: JSON.stringify(buildGroundedGeminiPayload({ system, user, search, maxTokens, model: modelId }))
            } : {
              method: "POST",
              signal: ctl.signal,
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${link.key}` },
              body: JSON.stringify({
                model: modelId,
                temperature: 0.3,
                max_tokens: Math.max(128, Math.floor(Number(maxTokens) || 1200)),
                messages: [{ role: "system", content: system }, { role: "user", content: user }]
              })
            };
            const res = await fetch(url, init);
            if (!res.ok) {
              const body = await res.text();
              bumpProviderUsage(link.provider, "errors");
              if (res.status === 402) chain.markPaymentSkip(link);
              if (res.status === 429) {
                const c = classify429(body, res.headers?.get?.("Retry-After") || null, Date.now(), link.provider);
                chain.setCooldown(ck, Date.now() + c.ms, c.kind);
                groundedStatus({ phase: "run", provider: link.provider, model: modelId, keyIndex: link.index + 1, tier: 1 }, "limit");
              }
              lastError = new AiError((gemini ? "Gemini: " : link.provider + ": ") + rawApiError(res.status, body), res.status, link.id);
              /* Следующий ключ того же уровня может быть свободен. */
              continue;
            }
            const data = await res.json();
            if (gemini) {
              if (data?.candidates?.[0]?.finishReason === "MAX_TOKENS") throw Object.assign(new AiError("Ответ обрезан", 0, link.id), { truncated: true });
            } else if (data?.choices?.[0]?.finish_reason === "length") {
              throw Object.assign(new AiError("Ответ обрезан", 0, link.id), { truncated: true });
            }
            const text = extractText({ ...link, model: modelId }, data);
            /* v5.15: настоящие ссылки поиска Google нужны карточкам Новостей. */
            const groundingChunks = gemini
              ? (Array.isArray(data?.candidates?.[0]?.groundingMetadata?.groundingChunks) ? data.candidates[0].groundingMetadata.groundingChunks : [])
              : [];
            bumpUsage("requests"); bumpProviderUsage(link.provider);
            groundedStatus({ phase: "done", provider: link.provider, model: modelId, keyIndex: link.index + 1, tier: 1 });
            return { text, provider: link.provider, model: modelId, groundingChunks, searched: Boolean(gemini && search) };
          } catch (error) {
            const aborted = error?.name === "AbortError";
            lastError = aborted ? new AiError("ИИ не ответил за " + Math.round(limit / 1000) + " с.", 0) : error;
            if (aborted) break;
            if (error?.truncated) throw error;
          } finally {
            clearTimeout(timer);
            if (signal) signal.removeEventListener("abort", relay);
          }
        }
      }
      bumpUsage("errors");
      groundedStatus({ phase: "fail", reason: "поиск и ленты не дали проверяемых карточек" });
      throw lastError || new AiError("Сводка не получена.", 0);
    },
    /* v2.1: один короткий новый пример для тренажёра переноса (кэшируется в карточке вызывающим кодом). */
    async generateTransferExample({ lemma, meaning = "", pos = "", avoidContext = "" } = {}) {
      const word = String(lemma || "").trim().slice(0, 80);
      if (!word) throw new AiError("Нет слова для примера.", 0);
      if (!store.options.enabled) throw new AiError("ИИ-репетитор выключен.", 0);
      if (!hasAnyKey(keys)) throw new AiError("Добавьте API-ключ в настройках ИИ.", 0);
      if (!online()) throw new AiError("Нет сети.", 0);
      const res = await manualRun({
        system: ["You write one natural English example sentence for a language learner (level B2–C1).",
          "Use the target word EXACTLY in the given base form (or its regular inflection), in the given meaning. 10–20 words, no translation, no explanations.",
          "Make the context rich and disambiguating: a reader who does not see the target word must be able to infer which meaning is meant (critical for polysemous words and homonyms). Do not reuse the situation, nouns or wording of the AVOID sentence.",
          'Return ONLY a JSON object of the form {"sentence": "..."} — valid JSON, nothing else.'].join("\n"),
        user: `Target word: ${word}\nMeaning (Russian): ${String(meaning).slice(0, 120)}\nPart of speech: ${String(pos).slice(0, 20) || "any"}${avoidContext ? `\nAVOID (do not resemble): ${String(avoidContext).slice(0, 300)}` : ""}\n\nReturn JSON: {"sentence": "..."}`,
        profile: "fast", maxOutputTokens: 1024,
        validate: text => parseTransferJson(text, word)
      });
      return res.result;
    },
    /* v2.1: разбор конкретной фразы (очередь «С прогулки»). */
    async openPhrase({ bookId, chapterIndex, chunkId, chapter: givenChapter, chunk: givenChunk, readOnly = false } = {}) {
      let chapter, chunk;
      if (givenChapter && givenChunk) {
        /* v2.3: read-only разбор — без reader.loadChapter / openBook, позиция чтения не двигается. */
        chapter = givenChapter; chunk = givenChunk;
        if (!bookId) throw new AiError("Не указана книга для разбора фразы.", 0);
      } else {
        if (!reader.book || reader.book.book_id !== bookId) throw new AiError("Откройте эту книгу, чтобы разобрать фразу с ИИ.", 0);
        chapter = reader.chapter?.chapter_index === chapterIndex ? reader.chapter : await reader.loadChapter(chapterIndex);
        chunk = chapter?.chunks?.find(x => x.id === chunkId);
      }
      if (!chunk) throw new AiError("Фраза не найдена в главе.", 0);
      const head = $el("div", "sheet-heading"), close = $el("button", undefined, "Закрыть"); close.type = "button";
      close.addEventListener("click", () => dialog.close());
      head.append($el("h2", undefined, "ИИ-разбор фразы"), close);
      const body = $el("div", "ai-note-body"), box = $el("div");
      body.append($el("blockquote", "ai-quote", chunk.text), box);
      dialog.replaceChildren(head, body);
      session.wasPlaying = false; session.pausedByMe = false; session.allowResume = false;
      if (!dialog.open) dialog.showModal();
      await analysePhrase(box, { chunk, wordText: "", chapter, bookId, readOnly }, "note");
    },
    /* v1.4Б: короткое напоминание сцены перед текущей точкой (кэш phrases → каскад провайдеров). */
    async recapScene({ bookId, chapter, chunkIndex } = {}) {
      const chunks = chapter?.chunks, chunk = chunks?.[chunkIndex];
      if (!bookId || !chapter?.chapter_id || !chunk?.id) throw new Error("Нет данных о текущей сцене.");
      const lang = store.options.explainLang, key = sceneKey(bookId, chapter.chapter_id, chunk.id, lang);
      const hit = await cache.getScene(key).catch(() => null);
      if (hit?.scene?.summary) return { summary: hit.scene.summary, fromCache: true };
      if (!store.options.enabled) throw new Error("ИИ-репетитор выключен.");
      if (!hasAnyKey(keys)) throw new Error("Добавьте API-ключ в настройках ИИ.");
      if (!online()) throw new Error("Нет сети: напоминание ещё не сохранено в кэше.");
      const res = await manualRun({ system: buildSceneSystemPrompt({ explainLang: lang }), user: buildSceneUserPrompt(chunks, chunkIndex), validate: parseSceneJson });
      await cache.putScene({ bookId, chapterId: chapter.chapter_id, chunkId: chunk.id, explainLang: lang, scene: res.result });
      return { summary: res.result.summary, fromCache: false };
    }
  };
  api.usageLine = () => usageLine();
  app.aiTutor = api;
  store.ready.then(() => {
    if (resolveStartupConsent(store.options, hasAnyKey(keys)) === "accepted" && store.options.consentState !== "accepted") { store.update({ consentState: "accepted" }).catch(() => {}); app.notify("ИИ отправляет читаемые фрагменты в ваш API (Gemini, Groq, OpenRouter, Cohere или Hugging Face) по вашим ключам; книга целиком не загружается."); }
    buildSettings(); buildQuick(); buildPanel(); applyAll();
    if (reader.chapter) loadChapterCache();
    document.dispatchEvent(new CustomEvent("ear:aitutorready", { detail: api }));
  });
  return api;
}

function boot(app) { try { installAiTutor(app); } catch (error) { app?.notify?.("ИИ-репетитор: " + error.message); } }
if (globalThis.window?.earApp) boot(window.earApp);
else if (globalThis.document) document.addEventListener("ear:ready", e => boot(e.detail || window.earApp), { once: true });

/* v4.0 Stage 1: «✍️ Своё предложение» — чистые помощники редактора предложений (реэкспорт из srs.js). */
export { selectSentenceStudioWords, detectUsedTargetWords, buildSentenceEvalPrompt, parseSentenceEvalResponse } from "./srs.js";





