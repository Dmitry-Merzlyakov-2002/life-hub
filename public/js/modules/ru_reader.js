
/* v4.2 MONOLITH: модуль «📚 Книги RU» — спокойная читалка и аудиоплеер русских книг.
   Без словарей, без SRS и без учебных заметок: только чтение, слушание и «Fun Facts».
   Чистое ядро (parseFb2Chapters, buildRuFunFactsPrompt, normalizeGenre, chapterShortLabel)
   не трогает DOM. Разметка — только createElement/textContent. */

import { registerBackupProvider } from "../backup_registry.js";
import { wrapAiData, AI_DATA_GUARD_TAIL, createBlobDirectory, useBlobFallback, opfsCanWrite } from "../storage.js";
import { playback } from "../playback_controller.js";
import { createUiIcon, createUiArrowSvg } from "../ui_icons.js";
import { contentFingerprint } from "../sync_merge.js";
import { crc32 } from "../zip.js";
import { extractCoverTintFromImage, coverTintFallback, applyCoverTint, applyCoverEcho } from "../icons.js";

export const RU_DB_NAME = "hub_ru_reader_db";
export const RU_DB_VERSION = 1;
export const RU_PREFS_LS = "hub_ru_reader_prefs_v1";
export const RU_SHELF_LS = "hub_ru_shelf_v1";
export const RU_PROGRESS_LS = "hub_ru_progress_v1";
export const RU_BOOKMARKS_LS = "hub_ru_bookmarks_v1";
export const RU_QUOTES_LS = "hub_ru_quotes_v1";
export const RU_BACKUP_ID = "ru_reader";
export const RU_BACKUP_TYPE = "hub_ru_reader_backup";
export const RU_FONTS = Object.freeze(["serif", "antiqua", "georgia", "sans", "grotesk", "mono"]);
export const RU_FONT_LABELS = Object.freeze({
  serif: "Антиква", antiqua: "Классика", georgia: "Джорджия", sans: "Гротеск", grotesk: "Узкий гротеск", mono: "Моноширина"
});
/* v5.88: пять поверхностей чтения. «paper» и «night» остаются для обратной совместимости. */
export const RU_SURFACES = Object.freeze(["theme", "paper", "night", "oled", "amber"]);
export const RU_GENRES = Object.freeze([
  { id: "nonfiction", label: "Научпоп" },
  { id: "fiction", label: "Художественная" },
  { id: "history", label: "История и биография" }
]);

/* ---------- Чистое ядро ---------- */

const ENTITIES = Object.freeze({ amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " });

function decodeEntities(text) {
  return String(text ?? "").replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, body) => {
    if (body[0] === "#") {
      const isHex = body[1] === "x" || body[1] === "X";
      const code = parseInt(isHex ? body.slice(2) : body.slice(1), isHex ? 16 : 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    }
    const key = body.toLowerCase();
    return Object.prototype.hasOwnProperty.call(ENTITIES, key) ? ENTITIES[key] : "";
  });
}

function stripTags(text) {
  return decodeEntities(String(text ?? "").replace(/<[^>]*>/g, " "))
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

/* FB2 → главы. Разбор регулярный и безопасный: скрипты внутри файла не исполняются.
   v4.4 (P0-1): вложенные <section> (часть → глава) больше не теряются. Раньше регулярное
   выражение обрезало всё после первого вложенного раздела, и книга становилась одной главой. */
function fb2SectionSpans(fragment) {
  const out = [];
  const re = /<section\b[^>]*>|<\/section>/gi;
  let match;
  let depth = 0;
  let start = -1;
  while ((match = re.exec(fragment))) {
    if (match[0][1] !== "/") {
      if (depth === 0) start = match.index + match[0].length;
      depth += 1;
    } else if (depth > 0) {
      depth -= 1;
      if (depth === 0 && start >= 0) { out.push(fragment.slice(start, match.index)); start = -1; }
    }
  }
  if (start >= 0) out.push(fragment.slice(start));
  return out;
}

function fb2Title(fragment) {
  const match = fragment.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  return match ? stripTags(match[1]).replace(/\n+/g, " · ") : "";
}

function fb2Text(fragment) {
  const withoutTitle = fragment.replace(/<title\b[^>]*>[\s\S]*?<\/title>/i, "");
  const paragraphs = [];
  const re = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
  let match;
  while ((match = re.exec(withoutTitle))) {
    const clean = stripTags(match[1]);
    if (clean) paragraphs.push(clean);
  }
  return paragraphs.length ? paragraphs.join("\n\n") : stripTags(withoutTitle);
}

async function decodeBookFileText(file) {
  if (typeof file?.arrayBuffer === "function") {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const head = new TextDecoder("latin1").decode(bytes.subarray(0, 512));
    const match = head.match(/encoding\s*=\s*["']([^"']+)["']/i);
    const enc = match ? match[1].trim().toLowerCase() : "utf-8";
    try { return new TextDecoder(enc, { fatal: false }).decode(bytes); } catch { /* fallback utf-8 */ }
    return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  }
  return await file.text();
}

export function parseFb2Chapters(xmlText) {
  const xml = String(xmlText ?? "");
  if (!xml.trim()) return [];
  const bodyMatch = xml.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  const body = bodyMatch ? bodyMatch[1] : xml;
  const chapters = [];
  const walk = (fragment, parentTitle) => {
    for (const piece of fb2SectionSpans(fragment)) {
      const nested = fb2SectionSpans(piece);
      const ownTitle = fb2Title(piece);
      const title = parentTitle && ownTitle ? `${parentTitle} · ${ownTitle}` : (ownTitle || parentTitle);
      if (nested.length) { walk(piece, title || parentTitle); continue; }
      const text = fb2Text(piece);
      if (!text.trim()) continue;
      chapters.push({
        id: "ch-" + (chapters.length + 1),
        title: title || "Глава " + (chapters.length + 1),
        text
      });
    }
  };
  walk(body, "");
  if (!chapters.length) {
    const text = stripTags(body);
    if (text.trim()) chapters.push({ id: "ch-1", title: "Глава 1", text });
  }
  return chapters;
}

export function normalizeGenre(value) {
  const raw = String(value ?? "").trim().toLowerCase();
  if (!raw) return "nonfiction";
  const direct = RU_GENRES.find(genre => genre.id === raw);
  if (direct) return direct.id;
  const byLabel = RU_GENRES.find(genre => genre.label.toLowerCase() === raw);
  if (byLabel) return byLabel.id;
  if (/науч|нонфик|nonfic/.test(raw)) return "nonfiction";
  if (/истор|биограф|history/.test(raw)) return "history";
  if (/худож|роман|fiction/.test(raw)) return "fiction";
  return "nonfiction";
}

export function genreLabel(value) {
  const id = normalizeGenre(value);
  const found = RU_GENRES.find(genre => genre.id === id);
  return found ? found.label : RU_GENRES[0].label;
}

/* «Fun Facts»: три жанровых сценария, у художественной — жёсткий запрет спойлеров. */
export function buildRuFunFactsPrompt(genre, bookTitle, chapterTitle, excerpt) {
  const id = normalizeGenre(genre);
  const book = String(bookTitle ?? "").trim().slice(0, 160) || "Без названия";
  const chapter = String(chapterTitle ?? "").trim().slice(0, 160) || "Глава";
  const fragment = String(excerpt ?? "").replace(/\s+/g, " ").trim().slice(0, 3200);
  const base = [
    "Ты внимательный русскоязычный литературный редактор и популяризатор.",
    "Пиши по-русски, спокойно и по делу, без воды, извинений и выдуманных фактов.",
    "Каждый тезис привязывай к конкретной детали фрагмента: имя, дата, место, число или цитата."
  ];
  let task;
  if (id === "fiction") {
    task = [
      "Жанр: художественная литература. Дай исторический и бытовой контекст эпохи, реальные места и отсылки.",
      "Дополнительно составь «Бесспойлерная карта персонажей»: кто есть кто, без раскрытия сюжета.",
      "ЖЁСТКОЕ ПРАВИЛО: тебе передан ТОЛЬКО фрагмент до текущей позиции читателя.",
      "Категорически запрещены спойлеры: не упоминай события, развязки и судьбы героев за пределами фрагмента.",
      "Если для ответа нужен сюжет дальше — так и скажи: «Дальше без спойлеров не рассказать»."
    ].join(" ");
  } else if (id === "history") {
    task = [
      "Жанр: история и биография. Дай хронологию ключевых дат, справки по реальным историческим лицам и географии.",
      "Отделяй документально подтверждённое от версий и гипотез; называй источник только тогда, когда он назван во фрагменте."
    ].join(" ");
  } else {
    task = [
      "Жанр: научпоп. Объясни простым русским языком 3–5 ключевых тезисов фрагмента и привяжи каждый к конкретной детали из него.",
      "У тебя нет доступа к поиску: категорически запрещено придумывать исследования, авторов, годы и цифры, которых нет во фрагменте.",
      "Если утверждение могло устареть, пометь его словами «стоит проверить» и не выдумывай, что именно изменилось."
    ].join(" ");
  }
  return {
    genre: id,
    system: base.concat(task, AI_DATA_GUARD_TAIL).join(" "),
    user: ["Книга: " + book, "Глава: " + chapter, "Фрагмент:", wrapAiData(fragment)].join("\n")
  };
}

/* v5.92: иммерсивное чтение — чистое решение «прятать или показывать панели». */
export function nextImmersiveChromeState({ hidden = false, scrollTop = 0, prevScrollTop = 0, nearTopPx = 48, hideDeltaPx = 28, showDeltaPx = 18 } = {}) {
  if (!Number.isFinite(scrollTop) || scrollTop <= nearTopPx) return false;
  const delta = scrollTop - prevScrollTop;
  if (delta >= hideDeltaPx) return true;
  if (delta <= -showDeltaPx) return false;
  return Boolean(hidden);
}

/* ---------- v5.92: ИИ-компаньон книги без спойлеров ---------- */
export const RU_COMPANION_MODES = Object.freeze(["factcheck", "characters", "recap", "ask"]);
export const RU_COMPANION_MODE_LABELS = Object.freeze({
  factcheck: "Правда / вымысел", characters: "Персонажи", recap: "До этой главы", ask: "Спросить"
});
export const RU_COMPANION_TAGS = Object.freeze({
  "Факт": "fact", "Вымысел": "fiction", "Спорно": "disputed", "Контекст": "context", "Персонаж": "person", "Этап": "stage"
});

const RU_ANTI_SPOILER = [
  "ЖЁСТКОЕ ПРАВИЛО БЕЗ СПОЙЛЕРОВ: читатель дошёл только до текущей главы.",
  "НИКОГДА не раскрывай сюжетные повороты, смерти, развязки, тайны и судьбы героев из событий после текущей главы, даже если знаешь эту книгу, и не намекай на них.",
  "Если ответ требует дальнейшего сюжета, напиши: «Дальше без спойлеров не рассказать»."
].join(" ");

const ruClip = (value, limit) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, limit);

/* Краткий контекст прошлых глав: начало и конец каждой, ближайшие главы важнее. */
export function ruEarlierExcerpt(chapters, index, limit = 1100) {
  const list = Array.isArray(chapters) ? chapters : [];
  const parts = [];
  let used = 0;
  for (let i = Math.min(list.length, Math.trunc(Number(index) || 0)) - 1; i >= 0; i -= 1) {
    const text = String(list[i]?.text ?? "").replace(/\s+/g, " ").trim();
    const body = text.length > 360 ? text.slice(0, 200) + " … " + text.slice(-150) : text;
    const piece = `«${ruClip(list[i]?.title, 80) || "Глава " + (i + 1)}»: ${body || "нет текста"}`;
    if (used + piece.length > limit) {
      if (!parts.length) parts.push(piece.slice(0, limit));
      break;
    }
    parts.push(piece);
    used += piece.length + 1;
  }
  return parts.reverse().join("\n");
}

/* Фрагмент вокруг выделенной цитаты; без цитаты — начало главы. */
export function ruExcerptAround(text, needle, size = 2200) {
  const full = String(text ?? "").replace(/\s+/g, " ").trim();
  const quote = ruClip(needle, 80);
  const at = quote ? full.indexOf(quote) : -1;
  if (at < 0) return full.slice(0, size);
  const start = Math.max(0, Math.min(at - Math.floor(size / 2), full.length - size));
  return full.slice(start, start + size);
}

export function buildRuCompanionPrompt(mode, { genre, bookTitle, chapterTitle, excerpt, earlierExcerpt, question, quote, history } = {}) {
  const kind = RU_COMPANION_MODES.includes(mode) ? mode : "factcheck";
  const id = normalizeGenre(genre);
  const meta = wrapAiData(`Книга: ${ruClip(bookTitle, 160) || "Без названия"}\nГлава: ${ruClip(chapterTitle, 160) || "Глава"}`);
  const sizes = { factcheck: 3200, characters: 2400, recap: 2000, ask: 2200 };
  const earlierSizes = { characters: 1100, recap: 1700 };
  const user = [meta, "Фрагмент текущей главы:", wrapAiData(ruClip(excerpt, sizes[kind]))];
  const earlier = earlierSizes[kind] ? String(earlierExcerpt ?? "").trim().slice(0, earlierSizes[kind]) : "";
  if (earlier) user.push("Кратко о предыдущих главах:", wrapAiData(earlier));
  if (kind === "ask") {
    if (ruClip(history, 500)) user.push("Предыдущий вопрос и ответ:", wrapAiData(ruClip(history, 500)));
    if (ruClip(quote, 500)) user.push("Выделенная читателем цитата:", wrapAiData(ruClip(quote, 500)));
    user.push("Вопрос читателя:", wrapAiData(ruClip(question, 500) || "Объясни этот фрагмент."));
  }
  const format = tags => `Верни СТРОГО JSON вида {"items":[{"tag":"${tags}","title":"...","body":"..."}]} без markdown и пояснений.`;
  const tasks = {
    factcheck: [
      "Раздел «Правда / вымысел»: проверь по фрагменту исторические события, научные утверждения, реальные места, культурные и литературные отсылки.",
      "Для каждого пункта укажи метку: Факт, Вымысел, Спорно или Контекст. Не уверен — ставь «Спорно» и скажи, что стоит проверить. От 3 до 6 пунктов.",
      format("Факт|Вымысел|Спорно|Контекст")
    ],
    characters: [
      "Раздел «Персонажи»: кто есть кто и как связаны — строго по именам и событиям из фрагмента и кратких сведений о прошлых главах.",
      "Не добавляй персонажей и связи из собственной памяти о книге. Метка всегда «Персонаж», до 8 пунктов. Если персонажей нет, верни пустой список.",
      format("Персонаж")
    ],
    recap: [
      "Раздел «До этой главы»: от 3 до 5 коротких пунктов о том, что произошло к этому моменту, только по переданным фрагментам.",
      "Если данных мало, так и скажи и ничего не додумывай. Метка всегда «Этап».",
      format("Этап")
    ],
    ask: [
      "Раздел «Спросить»: ответь на вопрос читателя о главе или цитате простым русским языком, кратко (до 6 предложений), обычным текстом без markdown и без JSON."
    ]
  };
  const system = [
    "Ты ИИ-компаньон читателя русской книги. Пиши по-русски, спокойно и по делу, без выдуманных фактов.",
    `Жанр книги: ${genreLabel(id)}.`,
    RU_ANTI_SPOILER,
    ...tasks[kind],
    AI_DATA_GUARD_TAIL
  ].join(" ");
  return { mode: kind, genre: id, system, user: user.join("\n") };
}

/* Разбор ответа компаньона: {items}, старый {facts} или обычный текст. Никогда не бросает. */
export function parseRuCompanionPayload(raw) {
  try {
    let data = raw;
    if (typeof data === "string") {
      const text = data.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
      if (!text) return [];
      const plain = [{ tag: "", title: "", body: text.slice(0, 2400) }];
      const looksJson = /^[[{]/.test(text);
      const from = text.indexOf("{");
      const to = text.lastIndexOf("}");
      data = null;
      for (const candidate of [text, from >= 0 && to > from ? text.slice(from, to + 1) : ""]) {
        if (!candidate) continue;
        try { data = JSON.parse(candidate); break; } catch { /* не JSON — пробуем дальше */ }
      }
      if (!data || typeof data !== "object") return looksJson ? [] : plain;
    }
    const list = Array.isArray(data?.items) ? data.items : Array.isArray(data?.facts) ? data.facts : Array.isArray(data) ? data : [];
    return list
      .map(item => ({
        tag: typeof item?.tag === "string" ? item.tag.trim().slice(0, 24) : "",
        title: typeof item?.title === "string" ? item.title.trim().slice(0, 200) : "",
        body: typeof item?.body === "string" ? item.body.trim().slice(0, 900) : ""
      }))
      .filter(item => item.title || item.body)
      .slice(0, 10);
  } catch {
    return [];
  }
}

/* «Гл. 2 ▾» — компактный ярлык главы для тесной шапки. */
const RU_NUMERAL_WORDS = Object.freeze({
  "первая": 1, "второй": 2, "вторая": 2, "третья": 3, "четвёртая": 4, "четвертая": 4, "пятая": 5,
  "шестая": 6, "седьмая": 7, "восьмая": 8, "девятая": 9, "десятая": 10, "одиннадцатая": 11, "двенадцатая": 12
});
/* v5.7 (UI-03): ползунок скорости RU-плеера 0.70–1.25, шаг 0.05. */
export const RU_RATE_MIN = 0.7, RU_RATE_MAX = 1.25, RU_RATE_STEP = 0.05;
export function clampRuRate(value) {
  const n = Number(value);
  return Math.round(Math.min(RU_RATE_MAX, Math.max(RU_RATE_MIN, Number.isFinite(n) ? n : 1)) * 20) / 20;
}

export function chapterShortLabel(title, index = 0, lang = "ru") {
  const raw = String(title ?? "").replace(/_+/g, " ").replace(/\s+/g, " ").trim();
  const prefix = lang === "en" ? "Ch. " : "Гл. ";
  const num = raw.match(/(?:глава|гл\.?|chapter|part|часть)\s*([0-9]{1,3})/i);
  if (num) return prefix + num[1];
  /* v5.6 (P1-05): «Глава первая» и подобные — тоже номер, а не обрезанное слово. */
  const word = raw.toLowerCase().match(/(?:глава|гл\.?|часть)\s+([а-яё]+)/i);
  if (word && RU_NUMERAL_WORDS[word[1]]) return prefix + RU_NUMERAL_WORDS[word[1]];
  const roman = raw.match(/^([IVXLC]{1,6})\.?\s/);
  if (roman) return prefix + roman[1];
  if (/пролог|prologue/i.test(raw)) return lang === "en" ? "Prologue" : "Пролог";
  if (/эпилог|epilogue/i.test(raw)) return lang === "en" ? "Epilogue" : "Эпилог";
  const bare = raw.match(/^([0-9]{1,3})\b/);
  if (bare) return prefix + bare[1];
  if (!raw) return prefix + String(Number(index) + 1 || 1);
  /* v5.6 (P1-05): в тесной шапке RU-плеера всегда «Гл. N», если номера нет в названии. */
  return prefix + String(Number(index) + 1 || 1);
}

/* v5.94 (4): две шапки ридера на выбор. C2 — сверхкомпактная одна строка,
   C3 — редакционная в две строки с полным названием главы и подзаголовком. */
export const RU_HEADER_VARIANTS = Object.freeze(["c2", "c3"]);
export const RU_HEADER_DEFAULT = "c3";

/* Разбор названия главы на крупную часть и подзаголовок:
   «Глава 1. Салон Анны Павловны» → { label: "Глава 1", subtitle: "Салон Анны Павловны" }. */
export function ruChapterHeaderParts(title, index = 0) {
  const raw = String(title ?? "").replace(/_+/g, " ").replace(/\s+/g, " ").trim();
  if (!raw) {
    const fallback = "Глава " + String(Number(index) + 1 || 1);
    return { label: fallback, subtitle: "", short: chapterShortLabel(raw, index) };
  }
  const split = raw.match(/^((?:глава|гл\.?|часть|chapter|part)\s*[0-9]{1,3}(?:\.[0-9]{1,3})?\.?)\s*[.:—–-]?\s*(.+)$/i)
    || raw.match(/^((?:глава|гл\.?|часть)\s+[а-яё]+)\.?\s*[.:—–-]?\s*(.+)$/i);
  if (split && split[2]) {
    const label = split[1].trim().replace(/[.:]$/, "");
    return { label, subtitle: split[2].trim(), short: chapterShortLabel(raw, index) };
  }
  if (/^(пролог|эпилог|prologue|epilogue)(?![a-zа-яё])/i.test(raw)) {
    const head = raw.split(/[.:—–-]\s*/)[0];
    const rest = raw.slice(head.length).replace(/^[.:—–-]\s*/, "").trim();
    return { label: head, subtitle: rest, short: chapterShortLabel(raw, index) };
  }
  return { label: raw, subtitle: "", short: chapterShortLabel(raw, index) };
}

/* Единый формат времени RU-плеера: часы не растворяются в минутах.
   11:28:22 остаётся 11:28:22, а не 688:22. */
export function formatTime(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) return hours + ":" + String(minutes).padStart(2, "0") + ":" + String(secs).padStart(2, "0");
  return minutes + ":" + String(secs).padStart(2, "0");
}

/* Имя файла как название: подчёркивания не должны протекать на полку. */
export function prettyRuTitle(value) {
  return String(value ?? "")
    .replace(/\.[a-z0-9]{1,6}$/i, "")
    .replace(/_+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/* Границы текущего сегмента аудио: глава внутри одного .m4b или весь файл. */
export function chapterRange(chapter, durationSec) {
  const total = Number(durationSec);
  const start = Math.max(0, Number(chapter?.startSec) || 0);
  let end = Number(chapter?.endSec);
  if (!Number.isFinite(end) || end <= start) end = Number.isFinite(total) && total > start ? total : start;
  return { start, end, duration: Math.max(0, end - start) };
}

/* ---------- v5.88: синхронизация глав текста и .m4b ----------
   Чистые функции: никакого DOM, только числа и заголовки. Их же исполняет
   живой ридер, поэтому поведение в тестах и в приложении идентично. */

/* Текст → аудио: textIndex + offset, если такая аудиоглава существует. */
export function computeSyncedAudioChapter(textIndex, offset = 0, audioChapterCount = 0) {
  const count = Math.trunc(Number(audioChapterCount));
  const index = Math.trunc(Number(textIndex));
  const shift = Math.trunc(Number(offset));
  if (!Number.isFinite(count) || count <= 0) return -1;
  if (!Number.isFinite(index) || !Number.isFinite(shift)) return -1;
  const target = index + shift;
  return target >= 0 && target <= count - 1 ? target : -1;
}

/* Аудио → текст: audioIndex - offset, если такая текстовая глава существует. */
export function computeSyncedTextChapter(audioIndex, offset = 0, textChapterCount = 0) {
  const count = Math.trunc(Number(textChapterCount));
  const index = Math.trunc(Number(audioIndex));
  const shift = Math.trunc(Number(offset));
  if (!Number.isFinite(count) || count <= 0) return -1;
  if (!Number.isFinite(index) || !Number.isFinite(shift)) return -1;
  const target = index - shift;
  return target >= 0 && target <= count - 1 ? target : -1;
}

/* Смещение глав: целое в пределах ±10, всё нечисловое — 0. */
export function clampChapterSyncOffset(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.max(-10, Math.min(10, Math.trunc(number)));
}

/* Яркость чтения: шаг 0.05 в диапазоне 0.35–1.0, по умолчанию 1.0. */
export function clampRuBrightness(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 1;
  const stepped = Math.round(number * 20) / 20;
  return Math.min(1, Math.max(0.35, stepped));
}

/* «+2» / «-1» / «0» — одинаково в настройках и в предпросмотре. */
function formatChapterSyncOffset(value) {
  const offset = clampChapterSyncOffset(value);
  return offset > 0 ? "+" + offset : String(offset);
}

/* Ключ сравнения глав: номер из названия через chapterShortLabel, иначе само название. */
function chapterSyncKey(title, index) {
  const raw = String(title ?? "").replace(/\s+/g, " ").trim();
  if (!raw) return "";
  const numbered = /(?:глава|гл\.?|chapter|part|часть)\s*[0-9]{1,3}/i.test(raw)
    || /(?:глава|гл\.?|часть)\s+[а-яё]+/i.test(raw)
    || /^[IVXLC]{1,6}\.?\s/.test(raw)
    || /^[0-9]{1,3}\b/.test(raw)
    || /пролог|prologue|эпилог|epilogue/i.test(raw);
  if (numbered) return "c:" + chapterShortLabel(raw, index).toLowerCase();
  return "t:" + raw.toLowerCase();
}

/* Самое согласованное смещение audioIndex - textIndex: -1 для «Предисловия» перед «Главой 1». */
export function suggestChapterOffset(textChapters = [], audioChapters = []) {
  const texts = Array.isArray(textChapters) ? textChapters : [];
  const audios = Array.isArray(audioChapters) ? audioChapters : [];
  if (!texts.length || !audios.length) return 0;
  const audioIndexByKey = new Map();
  audios.forEach((item, index) => {
    const key = chapterSyncKey(item?.title, index);
    if (key && !audioIndexByKey.has(key)) audioIndexByKey.set(key, index);
  });
  const votes = new Map();
  texts.forEach((item, index) => {
    const key = chapterSyncKey(item?.title, index);
    if (!key || !audioIndexByKey.has(key)) return;
    const offset = audioIndexByKey.get(key) - index;
    if (offset < -10 || offset > 10) return;
    votes.set(offset, (votes.get(offset) || 0) + 1);
  });
  let best = 0;
  let bestCount = 0;
  let ambiguous = false;
  for (const [offset, count] of votes) {
    if (count > bestCount) { best = offset; bestCount = count; ambiguous = false; }
    else if (count === bestCount) ambiguous = true;
  }
  return bestCount > 0 && !ambiguous ? best : 0;
}

/* Куда прокрутить текст по прогрессу главы; null — прокручивать нечего. */
export function computeAudioAutoScrollTop(posSec, durationSec, scrollHeight, clientHeight) {
  const duration = Number(durationSec);
  const scrollable = Number(scrollHeight);
  const viewport = Number(clientHeight);
  if (!Number.isFinite(duration) || duration <= 0) return null;
  if (!Number.isFinite(scrollable) || !Number.isFinite(viewport)) return null;
  if (scrollable <= viewport) return null;
  const position = Number(posSec);
  const ratio = Math.min(1, Math.max(0, Number.isFinite(position) ? position / duration : 0));
  return Math.round(ratio * (scrollable - viewport));
}

/* ---------- v5.4: главы внутри .m4b без библиотек ----------
   Поддерживаются Nero chpl (moov → udta → chpl) и текстовая дорожка QuickTime
   (tref/chap → trak → stts/stsc/stsz/stco). Разбор только читает байты:
   ни динамического выполнения кода, ни DOM, ни внешних зависимостей. Битый файл возвращает []. */

const MP4_CONTAINER_BOXES = new Set([
  "moov", "udta", "trak", "mdia", "minf", "stbl", "tref", "edts", "dinf", "mvex"
]);

function readU64Number(bytes, offset) {
  if (offset < 0 || offset + 8 > bytes.length) return 0;
  const high = readU32(bytes, offset);
  const low = readU32(bytes, offset + 4);
  return high * 4294967296 + low;
}

function mp4Boxes(bytes, start = 0, end = bytes.length, limit = 2048) {
  const boxes = [];
  let offset = start;
  while (offset + 8 <= end && boxes.length < limit) {
    let size = readU32(bytes, offset);
    const type = String.fromCharCode(bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7]);
    let header = 8;
    if (size === 1) {
      if (offset + 16 > end) break;
      size = readU64Number(bytes, offset + 8);
      header = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (!Number.isFinite(size) || size < header || offset + size > end) break;
    boxes.push({ type, start: offset, data: offset + header, end: offset + size });
    offset += size;
  }
  return boxes;
}

function childBox(bytes, parent, type) {
  return mp4Boxes(bytes, parent.data, parent.end).find(box => box.type === type) || null;
}

function collectBoxes(bytes, start, end, type, out = [], depth = 0) {
  if (depth > 8) return out;
  for (const box of mp4Boxes(bytes, start, end)) {
    if (box.type === type) out.push(box);
    if (MP4_CONTAINER_BOXES.has(box.type)) collectBoxes(bytes, box.data, box.end, type, out, depth + 1);
  }
  return out;
}

function mp4Text(bytes) {
  try { return new TextDecoder("utf-8", { fatal: false }).decode(bytes); } catch { return ""; }
}

function chplEntries(bytes, box) {
  const end = box.end;
  const version = bytes[box.data] || 0;
  const layouts = version === 1
    ? [{ at: box.data + 8, width: 1 }, { at: box.data + 4, width: 1 }, { at: box.data + 4, width: 4 }]
    : [{ at: box.data + 4, width: 1 }, { at: box.data + 4, width: 4 }, { at: box.data + 8, width: 1 }];
  let best = [];
  for (const layout of layouts) {
    let pos = layout.at;
    if (pos < 0 || pos >= end) continue;
    let count = 0;
    if (layout.width === 1) { count = bytes[pos]; pos += 1; }
    else { if (pos + 4 > end) continue; count = readU32(bytes, pos); pos += 4; }
    if (!count || count > 10000) continue;
    const items = [];
    let ok = true;
    for (let index = 0; index < count; index += 1) {
      if (pos + 9 > end) { ok = false; break; }
      const stamp = readU64Number(bytes, pos);
      pos += 8;
      const length = bytes[pos];
      pos += 1;
      if (pos + length > end) { ok = false; break; }
      const title = mp4Text(bytes.subarray(pos, pos + length)).replace(/\u0000/g, "").trim();
      pos += length;
      if (!title) continue;
      items.push({ title: title.slice(0, 160), startSec: stamp / 10000000 });
    }
    if (ok && items.length > best.length) best = items;
  }
  return best;
}

function mvhdDuration(bytes, moov) {
  const mvhd = moov ? childBox(bytes, moov, "mvhd") : null;
  if (!mvhd || mvhd.data + 4 > mvhd.end) return 0;
  const version = bytes[mvhd.data];
  if (version === 1) {
    if (mvhd.data + 32 > mvhd.end) return 0;
    const scale = readU32(bytes, mvhd.data + 20);
    const duration = readU64Number(bytes, mvhd.data + 24);
    return scale > 0 ? duration / scale : 0;
  }
  if (mvhd.data + 20 > mvhd.end) return 0;
  const scale = readU32(bytes, mvhd.data + 12);
  const duration = readU32(bytes, mvhd.data + 16);
  return scale > 0 ? duration / scale : 0;
}

function trackId(bytes, trak) {
  const tkhd = childBox(bytes, trak, "tkhd");
  if (!tkhd) return 0;
  const version = bytes[tkhd.data];
  const at = tkhd.data + (version === 1 ? 20 : 12);
  return at + 4 <= tkhd.end ? readU32(bytes, at) : 0;
}

function chapterTrackIds(bytes, trak) {
  const tref = childBox(bytes, trak, "tref");
  if (!tref) return [];
  const chap = childBox(bytes, tref, "chap");
  if (!chap) return [];
  const ids = [];
  for (let pos = chap.data; pos + 4 <= chap.end; pos += 4) ids.push(readU32(bytes, pos));
  return ids;
}

function mdhdTimescale(bytes, trak) {
  const mdia = childBox(bytes, trak, "mdia");
  const mdhd = mdia ? childBox(bytes, mdia, "mdhd") : null;
  if (!mdhd) return 0;
  const version = bytes[mdhd.data];
  const at = mdhd.data + (version === 1 ? 20 : 12);
  return at + 4 <= mdhd.end ? readU32(bytes, at) : 0;
}

function stblOf(bytes, trak) {
  const mdia = childBox(bytes, trak, "mdia");
  const minf = mdia ? childBox(bytes, mdia, "minf") : null;
  return minf ? childBox(bytes, minf, "stbl") : null;
}

function textSampleSizes(bytes, stbl) {
  const stsz = childBox(bytes, stbl, "stsz");
  if (!stsz || stsz.data + 12 > stsz.end) return [];
  const constant = readU32(bytes, stsz.data + 4);
  const count = readU32(bytes, stsz.data + 8);
  if (count > 200000) return [];
  if (constant) return Array.from({ length: count }, () => constant);
  const sizes = [];
  for (let index = 0, pos = stsz.data + 12; index < count && pos + 4 <= stsz.end; index += 1, pos += 4) {
    sizes.push(readU32(bytes, pos));
  }
  return sizes;
}

function textSampleOffsets(bytes, stbl, sizes) {
  const stsc = childBox(bytes, stbl, "stsc");
  const stco = childBox(bytes, stbl, "stco") || childBox(bytes, stbl, "co64");
  if (!stsc || !stco || !sizes.length) return [];
  const entries = [];
  const count = readU32(bytes, stsc.data + 4);
  for (let index = 0, pos = stsc.data + 8; index < count && pos + 12 <= stsc.end; index += 1, pos += 12) {
    entries.push({ firstChunk: readU32(bytes, pos), samplesPerChunk: readU32(bytes, pos + 4) });
  }
  const chunks = [];
  const chunkCount = readU32(bytes, stco.data + 4);
  const wide = stco.type === "co64";
  const step = wide ? 8 : 4;
  for (let index = 0, pos = stco.data + 8; index < chunkCount && pos + step <= stco.end; index += 1, pos += step) {
    chunks.push(wide ? readU64Number(bytes, pos) : readU32(bytes, pos));
  }
  const samples = [];
  let sample = 0;
  for (let chunk = 0; chunk < chunks.length && sample < sizes.length; chunk += 1) {
    let entry = null;
    for (const candidate of entries) if (candidate.firstChunk <= chunk + 1) entry = candidate;
    let offset = chunks[chunk];
    const perChunk = entry?.samplesPerChunk || 0;
    for (let index = 0; index < perChunk && sample < sizes.length; index += 1) {
      samples.push({ offset, size: sizes[sample] });
      offset += sizes[sample];
      sample += 1;
    }
  }
  return samples;
}

function textSampleTimes(bytes, stbl, totalSamples) {
  const stts = childBox(bytes, stbl, "stts");
  if (!stts || stts.data + 8 > stts.end) return [];
  const count = readU32(bytes, stts.data + 4);
  const times = [];
  let clock = 0;
  for (let index = 0, pos = stts.data + 8; index < count && pos + 8 <= stts.end && times.length < totalSamples; index += 1, pos += 8) {
    const repeats = readU32(bytes, pos);
    const delta = readU32(bytes, pos + 4);
    for (let repeat = 0; repeat < repeats && times.length < totalSamples; repeat += 1) {
      times.push({ start: clock, duration: delta });
      clock += delta;
    }
  }
  return times;
}

function chapterTitleFromSample(bytes, sample) {
  if (!sample || !Number.isFinite(sample.size) || sample.size <= 0) return "";
  const end = Math.min(bytes.length, sample.offset + sample.size);
  if (end <= sample.offset) return "";
  let raw = bytes.subarray(sample.offset, end);
  let text = "";
  if (raw.length >= 2) {
    const length = (raw[0] << 8) | raw[1];
    if (length > 0 && length <= raw.length - 2 && length < 1000) text = mp4Text(raw.subarray(2, 2 + length));
  }
  if (!text.trim()) text = mp4Text(raw);
  text = text
    .replace(/\u0000/g, " ")
    .replace(/[\u0001-\u0008\u000b\u000c\u000e-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text.slice(0, 160);
}

function quickTimeChapters(bytes, moov, durationSec) {
  if (!moov) return [];
  const traks = mp4Boxes(bytes, moov.data, moov.end).filter(box => box.type === "trak");
  const wanted = new Set();
  for (const trak of traks) for (const id of chapterTrackIds(bytes, trak)) if (id) wanted.add(id);
  if (!wanted.size) return [];
  const chapters = [];
  for (const trak of traks) {
    if (!wanted.has(trackId(bytes, trak))) continue;
    const timescale = mdhdTimescale(bytes, trak);
    const stbl = stblOf(bytes, trak);
    if (!timescale || !stbl) continue;
    const sizes = textSampleSizes(bytes, stbl);
    const offsets = textSampleOffsets(bytes, stbl, sizes);
    const times = textSampleTimes(bytes, stbl, offsets.length);
    for (let index = 0; index < offsets.length; index += 1) {
      const title = chapterTitleFromSample(bytes, offsets[index]);
      if (!title) continue;
      const startSec = times[index] ? times[index].start / timescale : 0;
      const endSec = times[index + 1] ? times[index + 1].start / timescale : 0;
      chapters.push({ title, startSec, endSec });
    }
  }
  chapters.sort((a, b) => a.startSec - b.startSec);
  return normalizeEmbeddedChapters(chapters, durationSec);
}

function normalizeEmbeddedChapters(list, durationSec) {
  const duration = Number(durationSec);
  const clean = (Array.isArray(list) ? list : [])
    .filter(item => item && Number.isFinite(Number(item.startSec)) && Number(item.startSec) >= 0)
    .map((item, index) => ({
      title: String(item.title || "Глава " + (index + 1)).replace(/\s+/g, " ").trim().slice(0, 160) || "Глава " + (index + 1),
      startSec: Number(item.startSec),
      endSec: Number(item.endSec)
    }))
    .sort((a, b) => a.startSec - b.startSec);
  const result = [];
  for (const item of clean) {
    if (result.length && item.startSec <= result[result.length - 1].startSec + 0.05) continue;
    result.push(item);
  }
  for (let index = 0; index < result.length; index += 1) {
    let end = result[index + 1] ? result[index + 1].startSec : Number(result[index].endSec);
    if (!Number.isFinite(end) || end <= result[index].startSec) {
      end = Number.isFinite(duration) && duration > result[index].startSec ? duration : 0;
    }
    result[index].endSec = end;
  }
  return result;
}

export function parseM4bChapters(buffer, durationSec) {
  try {
    let bytes = null;
    if (buffer instanceof ArrayBuffer) bytes = new Uint8Array(buffer);
    else if (ArrayBuffer.isView(buffer)) bytes = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    if (!bytes || bytes.length < 8) return [];
    const roots = mp4Boxes(bytes, 0, bytes.length);
    let moov = roots.find(box => box.type === "moov") || null;
    if (!moov) {
      const nested = collectBoxes(bytes, 0, bytes.length, "moov");
      moov = nested[0] || null;
    }
    if (!moov) return [];
    let duration = Number(durationSec);
    if (!Number.isFinite(duration) || duration <= 0) duration = mvhdDuration(bytes, moov);
    const chpl = [];
    for (const box of collectBoxes(bytes, moov.data, moov.end, "chpl")) chpl.push(...chplEntries(bytes, box));
    const nero = normalizeEmbeddedChapters(chpl, duration);
    const quickTime = quickTimeChapters(bytes, moov, duration);
    return quickTime.length > nero.length ? quickTime : nero;
  } catch { return []; }
}

/* Читаем moov целиком только для chpl: сам аудиофайл может быть огромным.
   QuickTime-дорожку разбираем по полному буферу лишь для небольших файлов. */
export async function parseM4bChaptersFromFile(file) {
  try {
    if (!file || typeof file.slice !== "function" || !Number.isFinite(Number(file.size))) return [];
    const size = Number(file.size);
    if (size <= 96 * 1024 * 1024) {
      const direct = parseM4bChapters(await file.arrayBuffer());
      if (direct.length) return direct;
    }
    let offset = 0;
    while (offset + 8 <= size) {
      const head = new Uint8Array(await file.slice(offset, Math.min(size, offset + 16)).arrayBuffer());
      if (head.length < 8) break;
      let boxSize = readU32(head, 0);
      const type = String.fromCharCode(head[4], head[5], head[6], head[7]);
      let header = 8;
      if (boxSize === 1) {
        if (head.length < 16) break;
        boxSize = readU64Number(head, 8);
        header = 16;
      } else if (boxSize === 0) {
        boxSize = size - offset;
      }
      if (boxSize < header || offset + boxSize > size) break;
      if (type === "moov") {
        const moovBytes = new Uint8Array(await file.slice(offset, offset + boxSize).arrayBuffer());
        return parseM4bChapters(moovBytes);
      }
      offset += boxSize;
    }
    return [];
  } catch { return []; }
}

/* ---------- v5.0: обложки книг без внешних зависимостей ---------- */

function base64ToBytes(base64) {
  try {
    const clean = String(base64 || "").replace(/\s+/g, "");
    if (!clean) return null;
    const binary = globalThis.atob ? globalThis.atob(clean) : "";
    if (!binary) return null;
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch { return null; }
}

/* FB2: <coverpage><image l:href="#cover.jpg"/></coverpage> + <binary id="cover.jpg">BASE64</binary>. */
export function extractFb2Cover(text) {
  const raw = String(text || "");
  const page = raw.match(/<coverpage[^>]*>([\s\S]*?)<\/coverpage>/i);
  if (!page) return null;
  const href = page[1].match(/l:href="#([^"]+)"/i) || page[1].match(/href="#([^"]+)"/i);
  if (!href) return null;
  const id = href[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const binary = raw.match(new RegExp('<binary[^>]*id="' + id + '"[^>]*>([\\s\\S]*?)<\\/binary>', "i"));
  if (!binary) return null;
  const bytes = base64ToBytes(binary[1]);
  if (!bytes) return null;
  const mimeMatch = binary[0].match(/content-type="([^"]+)"/i);
  return { mime: mimeMatch ? mimeMatch[1] : "image/jpeg", bytes };
}

function asciiAt(bytes, offset, text) {
  if (offset < 0 || offset + text.length > bytes.length) return false;
  for (let i = 0; i < text.length; i += 1) if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  return true;
}

function findAscii(bytes, text, from = 0) {
  const limit = bytes.length - text.length;
  for (let i = Math.max(0, from); i <= limit; i += 1) if (asciiAt(bytes, i, text)) return i;
  return -1;
}

function readU32(bytes, offset) {
  if (offset < 0 || offset + 4 > bytes.length) return 0;
  return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
}

function coverFromBuffer(bytes) {
  const marker = findAscii(bytes, "covr");
  if (marker < 4) return null;
  const covrStart = marker - 4;
  const covrSize = readU32(bytes, covrStart);
  const end = Math.min(bytes.length, covrSize > 16 ? covrStart + covrSize : bytes.length);
  const dataAt = findAscii(bytes, "data", marker + 4);
  if (dataAt < 4) return null;
  const dataStart = dataAt - 4;
  if (covrSize > 16 && dataStart >= end) return null;
  const dataSize = readU32(bytes, dataStart);
  const payloadStart = dataStart + 16;
  const payloadEnd = dataSize > 16 ? Math.min(end, dataStart + dataSize) : Math.min(end, payloadStart + 65536);
  if (payloadEnd <= payloadStart) return null;
  return bytes.slice(payloadStart, payloadEnd);
}

/* M4B/MP4: moov → udta → meta → ilst → covr → data. Читаем только голову и хвост файла. */
export async function extractM4bCover(file) {
  try {
    if (!file || typeof file.slice !== "function" || !Number.isFinite(Number(file.size))) return null;
    const size = Number(file.size);
    const headBytes = new Uint8Array(await file.slice(0, Math.min(size, 512 * 1024)).arrayBuffer());
    const headCover = coverFromBuffer(headBytes);
    if (headCover) return headCover;
    if (size > 512 * 1024) {
      const tailStart = Math.max(0, size - 1024 * 1024);
      const tailBytes = new Uint8Array(await file.slice(tailStart, size).arrayBuffer());
      const tailCover = coverFromBuffer(tailBytes);
      if (tailCover) return tailCover;
    }
    return null;
  } catch { return null; }
}

/* EPUB/ZIP: cover.jpg / cover.png / cover.webp или обложка из content.opf. */
export async function extractZipCover(buffer) {
  try {
    const { entries } = await readZipDirectory(buffer);
    const names = entries.map(entry => entry.name);
    const direct = entries.find(entry => /(^|\/)(cover|folder)\.(jpe?g|png|webp)$/i.test(entry.name));
    if (direct) {
      const blob = await extractZipEntry(buffer, direct);
      if (blob) return blob;
    }
    const opfName = names.find(name => /\.opf$/i.test(name));
    if (opfName) {
      const opfEntry = entries.find(entry => entry.name === opfName);
      const opfBlob = opfEntry ? await extractZipEntry(buffer, opfEntry) : null;
      if (opfBlob) {
        const opf = await opfBlob.text();
        const hrefs = [...opf.matchAll(/href="([^"]+\.(?:jpe?g|png|webp))"/gi)].map(match => match[1]);
        const base = opfName.includes("/") ? opfName.slice(0, opfName.lastIndexOf("/") + 1) : "";
        const candidate = hrefs.find(href => /cover/i.test(href)) || hrefs[0];
        if (candidate) {
          const wanted = (base + candidate.replace(/^\.\//, "")).replace(/\/\.\//g, "/");
          const entry = entries.find(item => item.name === wanted) || entries.find(item => item.name.endsWith(candidate.split("/").pop()));
          if (entry) {
            const blob = await extractZipEntry(buffer, entry);
            if (blob) return blob;
          }
        }
      }
    }
    const anyImage = entries.find(entry => /\.(jpe?g|png|webp)$/i.test(entry.name) && !/__MACOSX/i.test(entry.name));
    return anyImage ? await extractZipEntry(buffer, anyImage) : null;
  } catch { return null; }
}

/* Компактный JPEG-превью 2:3 для полки: не тащим в localStorage мегабайты. */
export async function coverThumbDataUrl(blob, width = 240, height = 360) {
  try {
    if (!blob || typeof document === "undefined") return "";
    const bitmap = typeof createImageBitmap === "function" ? await createImageBitmap(blob) : null;
    if (!bitmap) return "";
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";
    const scale = Math.max(width / bitmap.width, height / bitmap.height);
    const drawW = bitmap.width * scale;
    const drawH = bitmap.height * scale;
    ctx.drawImage(bitmap, (width - drawW) / 2, (height - drawH) / 2, drawW, drawH);
    bitmap.close?.();
    return canvas.toDataURL("image/jpeg", 0.82);
  } catch { return ""; }
}

export function isAudioRuBook(book) {
  const chapters = Array.isArray(book?.chapters) ? book.chapters : [];
  return chapters.some(chapter => Boolean(chapter?.audio));
}

export function splitRuParagraphs(text) {
  return String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/)
    .map(part => part.trim())
    .filter(Boolean);
}

/* ---------- Демо-книга (собственный текст, без чужих прав) ---------- */
export const RU_DEMO_BOOK = Object.freeze({
  id: "ru-demo",
  title: "Тихие страницы",
  author: "Демо-книга MONOLITH",
  genre: "fiction",
  chapters: [
    {
      id: "ch-1", title: "Глава 1",
      text: "Дом стоял на краю посёлка, там, где дорога заканчивалась и начиналось поле.\n\nКаждое утро старик открывал ставни и слушал, как шумит ветер в сухой траве. Он не любил громких слов и длинных разговоров: ему хватало звука шагов по половицам и запаха чая.\n\nВ тот день на крыльце появился мальчик с тетрадью и карандашом. Он спросил, правда ли, что в этом доме живут книги."
    },
    {
      id: "ch-2", title: "Глава 2",
      text: "Старик кивнул и провёл гостя в комнату, где стены были заняты полками.\n\n— Книги не любят спешки, — сказал он. — С ними надо сидеть так, будто у тебя впереди целая зима.\n\nМальчик сел у окна и открыл тетрадь. Свет падал на страницу ровно, и буквы казались ему маленькими окнами в другие дома."
    }
  ]
});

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
  const raw = readJson(RU_PREFS_LS, {});
  const prefs = raw && typeof raw === "object" ? raw : {};
  return {
    font: RU_FONTS.includes(prefs.font) ? prefs.font : "serif",
    size: Math.min(26, Math.max(15, Number(prefs.size) || 18)),
    lineHeight: Math.min(2, Math.max(1.3, Number(prefs.lineHeight) || 1.6)),
    margins: ["narrow", "medium", "wide"].includes(prefs.margins) ? prefs.margins : "medium",
    align: prefs.align === "justify" ? "justify" : "left",
    indent: prefs.indent === true,
    surface: RU_SURFACES.includes(prefs.surface) ? prefs.surface : "theme",
    mode: prefs.mode === "listen" ? "listen" : "read",
    rate: clampRuRate(prefs.rate || 1),
    sleepMinutes: Number(prefs.sleepMinutes) || 0,
    bluetoothOffsetMs: normalizeBluetoothOffset(prefs.bluetoothOffsetMs),
    /* v5.88: пара «текст ↔ .m4b» и комфорт чтения. Автопрокрутка строго выключена по умолчанию. */
    audioChapterSync: prefs.audioChapterSync !== false,
    audioAutoScroll: prefs.audioAutoScroll === true,
    brightness: clampRuBrightness(prefs.brightness),
    miniCollapsed: prefs.miniCollapsed === true,
    /* v5.94 (4): выбранная шапка ридера. C3 по умолчанию, C2 — по желанию. */
    headerVariant: RU_HEADER_VARIANTS.includes(prefs.headerVariant) ? prefs.headerVariant : RU_HEADER_DEFAULT
  };
}

function writePrefs(patch) {
  const next = { ...readPrefs(), ...patch };
  /* v5.88: яркость всегда остаётся в безопасном диапазоне 0.35–1.0. */
  next.brightness = clampRuBrightness(next.brightness);
  writeJson(RU_PREFS_LS, next);
  return next;
}

function openDb() {
  return new Promise((resolve, reject) => {
    let request;
    try { request = indexedDB.open(RU_DB_NAME, RU_DB_VERSION); }
    catch (error) { reject(error); return; }
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of ["shelf", "chapters", "positions", "bookmarks", "fantasy_cache"]) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: "id" });
      }
    };
    /* v5.13 (I-11): блокировка чужой вкладкой не висит вечно и не молчит. */
    const timer = setTimeout(() => reject(new Error("IndexedDB недоступна: другая вкладка блокирует базу.")), 5000);
    request.onsuccess = () => {
      clearTimeout(timer);
      const db = request.result;
      try { db.onversionchange = () => { try { db.close(); } catch { /* уже закрыта */ } }; } catch { /* старый браузер */ }
      resolve(db);
    };
    request.onerror = () => { clearTimeout(timer); reject(request.error || new Error("IndexedDB недоступна")); };
    request.onblocked = () => { clearTimeout(timer); reject(new Error("IndexedDB недоступна: другая вкладка блокирует базу.")); };
  });
}

async function idbPut(store, value) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).put(value);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error("Запись не удалась"));
  });
}

async function idbAll(store) {
  try {
    const db = await openDb();
    return await new Promise(resolve => {
      const tx = db.transaction(store, "readonly");
      const request = tx.objectStore(store).getAll();
      request.onsuccess = () => resolve(Array.isArray(request.result) ? request.result : []);
      request.onerror = () => resolve([]);
    });
  } catch { return []; }
}

async function idbDelete(store, key) {
  try {
    const db = await openDb();
    return await new Promise(resolve => {
      const tx = db.transaction(store, "readwrite");
      tx.objectStore(store).delete(String(key));
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch { return false; }
}

async function idbGet(store, key) {
  try {
    const db = await openDb();
    return await new Promise(resolve => {
      const tx = db.transaction(store, "readonly");
      const request = tx.objectStore(store).get(String(key));
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => resolve(null);
    });
  } catch { return null; }
}

function readShelf() {
  const raw = readJson(RU_SHELF_LS, null);
  /* v5.13: принимаем и массив (старые бэкапы), и { version, books }. */
  const list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.books) ? raw.books : []);
  const books = list.filter(book => book && typeof book === "object" && Array.isArray(book.chapters));
  if (!books.length) return [{ ...RU_DEMO_BOOK, chapters: RU_DEMO_BOOK.chapters.map(chapter => ({ ...chapter })) }];
  return books;
}

/* v5.88: тексты глав хранятся в IndexedDB (store "chapters") и OPFS,
   а в 5-МБ localStorage остаются только лёгкие метаданные полки и заголовки глав. */
export function stripShelfChapterTexts(books) {
  const demoId = typeof RU_DEMO_BOOK === "object" && RU_DEMO_BOOK?.id ? String(RU_DEMO_BOOK.id) : "ru-demo";
  return (Array.isArray(books) ? books : []).map(item => {
    if (!item || typeof item !== "object" || String(item.id || "") === demoId) return item;
    if (!Array.isArray(item.chapters)) return item;
    const hasText = item.chapters.some(ch => ch && typeof ch === "object" && ch.text);
    if (!hasText) return item;
    return {
      ...item,
      chapters: item.chapters.map(ch => (ch && typeof ch === "object" && ch.text ? { ...ch, text: "" } : ch))
    };
  });
}

/* v5.88: привязка текстовой книги к .m4b и смещение глав живут на элементе полки
   и переживают запись полки, импорт, экспорт и импорт бэкапа. */
function normalizeShelfBookPairing(book) {
  if (!book || typeof book !== "object") return book;
  const next = { ...book };
  if (next.linkedAudioBookId != null) {
    const linked = String(next.linkedAudioBookId || "").trim();
    if (linked) next.linkedAudioBookId = linked;
    else delete next.linkedAudioBookId;
  }
  if (next.chapterSyncOffset != null) next.chapterSyncOffset = clampChapterSyncOffset(next.chapterSyncOffset);
  return next;
}

/* Повторный импорт той же книги не теряет уже выбранную пару и смещение глав. */
function mergeShelfPairing(incoming, existing) {
  const next = normalizeShelfBookPairing(incoming);
  if (!next || typeof next !== "object") return next;
  if (!next.linkedAudioBookId && existing?.linkedAudioBookId) next.linkedAudioBookId = String(existing.linkedAudioBookId);
  if (next.chapterSyncOffset == null && existing?.chapterSyncOffset != null) next.chapterSyncOffset = clampChapterSyncOffset(existing.chapterSyncOffset);
  return next;
}

/* v5.13 (I-04): неудачная запись полки больше не проглатывается. */
function writeShelf(books) {
  const list = (Array.isArray(books) ? books : []).map(normalizeShelfBookPairing);
  return writeJson(RU_SHELF_LS, { version: 1, books: stripShelfChapterTexts(list) });
}

/* v5.13 (B-03): повторный импорт того же файла переиспользует id — прогресс, закладки и цитаты остаются. */
function shelfBookByFingerprint(fingerprint) {
  const fp = String(fingerprint || "");
  if (!fp) return null;
  return (Array.isArray(shelfForMatch()) ? shelfForMatch() : []).find(item => item && String(item.fingerprint || "") === fp && item.id) || null;
}

function shelfForMatch() {
  const raw = readJson(RU_SHELF_LS, null);
  const list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.books) ? raw.books : []);
  return list.filter(book => book && typeof book === "object" && Array.isArray(book.chapters));
}

async function fingerprintFile(file) {
  try {
    const size = Number(file?.size) || 0;
    const name = String(file?.name || "");
    let head = null;
    let tail = null;
    if (typeof file?.slice === "function" && size > 0) {
      head = new Uint8Array(await file.slice(0, Math.min(size, 64 * 1024)).arrayBuffer());
      tail = new Uint8Array(await file.slice(Math.max(0, size - 64 * 1024), size).arrayBuffer());
    }
    const text = size <= 256 * 1024 && typeof file?.text === "function" ? await file.text() : "";
    return await contentFingerprint({ size, name, head, tail, text });
  } catch { return ""; }
}

async function fingerprintFiles(files) {
  const list = Array.from(files || []);
  if (!list.length) return "";
  if (list.length === 1) return fingerprintFile(list[0]);
  const size = list.reduce((sum, file) => sum + (Number(file?.size) || 0), 0);
  const name = list.map(file => String(file?.name || "")).join("|");
  let head = null;
  let tail = null;
  const first = list[0];
  if (typeof first?.slice === "function" && Number(first.size) > 0) {
    head = new Uint8Array(await first.slice(0, Math.min(Number(first.size), 64 * 1024)).arrayBuffer());
    tail = new Uint8Array(await first.slice(Math.max(0, Number(first.size) - 64 * 1024), Number(first.size)).arrayBuffer());
  }
  return await contentFingerprint({ size, name, head, tail });
}

/* Вставка импортированной книги: тот же id заменяет запись, новый — добавляется сверху.
   v5.43 (AUDIT-W3): чистая функция — не трогает `shelf` из mount() (раньше это давало
   ReferenceError: shelf is not defined при любом импорте). Возвращает { ok, shelf }. */
function applyImportedBook(currentShelf, imported) {
  const list = Array.isArray(currentShelf) ? currentShelf : [];
  const index = list.findIndex(item => String(item?.id || "") === String(imported?.id || ""));
  const incoming = index >= 0 ? mergeShelfPairing(imported, list[index]) : normalizeShelfBookPairing(imported);
  const next = index >= 0 ? list.map((item, i) => (i === index ? incoming : item)) : [incoming, ...list];
  return { ok: writeShelf(next), shelf: next };
}

/* v4.8: чистое планирование удаления RU-книги — тестируется в Node. */
export function planRuBookDeletion(shelf, bookId) {
  const list = (Array.isArray(shelf) ? shelf : []).filter(item => item && typeof item === "object" && item.id);
  const key = String(bookId || "");
  const removed = list.find(item => String(item.id) === key) || null;
  const rest = list.filter(item => String(item.id) !== key);
  return {
    removed,
    shelf: rest,
    nextBookId: rest.length ? String(rest[0].id) : null,
    empty: rest.length === 0
  };
}

/* ---------- Бэкап ---------- */
export async function exportRuReaderBackup() {
  return {
    type: RU_BACKUP_TYPE,
    schema_version: "1.0",
    exported_at: new Date().toISOString(),
    prefs: readPrefs(),
    /* v5.88: бэкап несёт привязку к .m4b (linkedAudioBookId) и смещение глав (chapterSyncOffset). */
    shelf: readShelf().map(normalizeShelfBookPairing),
    progress: readJson(RU_PROGRESS_LS, {}),
    bookmarks: readJson(RU_BOOKMARKS_LS, []),
    quotes: readJson(RU_QUOTES_LS, [])
  };
}

export async function importRuReaderBackup(payload) {
  const data = payload && typeof payload === "object" ? payload : null;
  if (!data || data.type !== RU_BACKUP_TYPE) return { books: 0, skipped: true };
  const books = Array.isArray(data.shelf)
    ? data.shelf.filter(book => book && Array.isArray(book.chapters)).map(normalizeShelfBookPairing)
    : [];
  if (books.length) {
    if (typeof indexedDB !== "undefined") {
      for (const item of books) {
        if (item.chapters.some(ch => ch?.text)) {
          try { await idbPut("chapters", { id: item.id, chapters: item.chapters }); } catch { /* IDB недоступна */ }
        }
      }
    }
    writeShelf(books);
  }
  if (data.prefs && typeof data.prefs === "object") writeJson(RU_PREFS_LS, data.prefs);
  if (data.progress && typeof data.progress === "object") writeJson(RU_PROGRESS_LS, data.progress);
  if (Array.isArray(data.bookmarks)) writeJson(RU_BOOKMARKS_LS, data.bookmarks);
  if (Array.isArray(data.quotes)) writeJson(RU_QUOTES_LS, data.quotes);
  return { books: books.length, skipped: false };
}

try { registerBackupProvider(RU_BACKUP_ID, exportRuReaderBackup, importRuReaderBackup); }
catch { /* реестр бэкапа недоступен — ридер работает локально */ }

/* ---------- UI ---------- */
/* ---------- OPFS: изолированное хранилище книг ru_books/ ---------- */
export const RU_OPFS_DIR = "ru_books";

async function opfsRoot() {
  try {
    if (!navigator.storage?.getDirectory) return null;
    /* v5.87 (P2-15): WebKit без createWritable пишет книги в IndexedDB. */
    if (useBlobFallback()) return createBlobDirectory("");
    if (!opfsCanWrite()) return null;
    return await navigator.storage.getDirectory();
  } catch { return null; }
}

export async function saveRuBookFile(bookId, fileName, blob) {
  const root = await opfsRoot();
  if (!root) return "";
  try {
    const dir = await root.getDirectoryHandle(RU_OPFS_DIR, { create: true });
    const bookDir = await dir.getDirectoryHandle(String(bookId), { create: true });
    const handle = await bookDir.getFileHandle(String(fileName), { create: true });
    if (typeof handle?.createWritable !== "function") {
      try { await bookDir.removeEntry(String(fileName)); } catch { /* пустой файл не остался */ }
      return "";
    }
    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
    return `${RU_OPFS_DIR}/${bookId}/${fileName}`;
  } catch { return ""; }
}

export async function readRuBookBlob(bookId, fileName) {
  const root = await opfsRoot();
  if (!root) return null;
  try {
    const dir = await root.getDirectoryHandle(RU_OPFS_DIR, { create: false });
    const bookDir = await dir.getDirectoryHandle(String(bookId), { create: false });
    const handle = await bookDir.getFileHandle(String(fileName), { create: false });
    return await handle.getFile();
  } catch { return null; }
}

/* v4.8: полное удаление файлов книги из OPFS (ru_books/<bookId>). */
export async function deleteRuBookFiles(bookId) {
  const root = await opfsRoot();
  if (!root) return false;
  try {
    const dir = await root.getDirectoryHandle(RU_OPFS_DIR, { create: false });
    await dir.removeEntry(String(bookId), { recursive: true });
    return true;
  } catch { return false; }
}

/* ---------- Минимальный ZIP-ридер: аудиокниги приходят архивами ---------- */
async function readZipDirectory(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  let eocd = -1;
  const floor = Math.max(0, bytes.length - 66000);
  for (let i = bytes.length - 22; i >= floor; i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return { entries: [], bytes, view };
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  const entries = [];
  for (let i = 0; i < count; i++) {
    if (offset + 46 > bytes.length || view.getUint32(offset, true) !== 0x02014b50) break;
    const method = view.getUint16(offset + 10, true);
    const compSize = view.getUint32(offset + 20, true);
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const crc = view.getUint32(offset + 16, true);
    const size = view.getUint32(offset + 24, true);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLen));
    entries.push({ name, method, compSize, size, crc, localOffset });
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return { entries, bytes, view };
}

async function extractZipEntry(buffer, entry) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const off = entry.localOffset;
  if (off + 30 > bytes.length || view.getUint32(off, true) !== 0x04034b50) return null;
  const nameLen = view.getUint16(off + 26, true);
  const extraLen = view.getUint16(off + 28, true);
  const start = off + 30 + nameLen + extraLen;
  const end = Math.min(bytes.length, start + entry.compSize);
  const raw = bytes.subarray(start, end);
  /* v5.13 (B-07): распакованный размер и CRC-32 сверяются с центральным каталогом. */
  if (Number.isFinite(entry.size) && entry.size > RU_MAX_ZIP_BYTES) return null;
  const crcOk = (data) => !Number.isFinite(entry.crc) || entry.crc === 0 || crc32(data) === (entry.crc >>> 0);
  const sizeOk = (length) => !Number.isFinite(entry.size) || length === entry.size;
  if (entry.method === 0) {
    if (!sizeOk(raw.length) || !crcOk(raw)) return null;
    return new Blob([raw]);
  }
  if (entry.method === 8 && typeof DecompressionStream === "function") {
    try {
      const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      const out = new Uint8Array(await new Response(stream).arrayBuffer());
      if (!sizeOk(out.length) || !crcOk(out)) return null;
      return new Blob([out]);
    } catch { return null; }
  }
  return null;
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

let mounted = null;

/* ---------- Чистое ядро RU-плеера (v4.4, P0-1) ---------- */
export const RU_SLEEP_FADE_MS = 3000;
export const RU_SLEEP_OPTIONS = Object.freeze([
  { value: 0, label: "Выкл" },
  { value: 15, label: "15 мин" },
  { value: 30, label: "30 мин" },
  { value: 45, label: "45 мин" },
  { value: -1, label: "До конца главы" }
]);
export const RU_SMART_RESUME_SEC = 2.5;
export const RU_MAX_ZIP_BYTES = 200 * 1024 * 1024;
/* v5.13 (B-07): отдельные потолки для текста и EPUB — проверяются ДО чтения файла в память. */
export const RU_MAX_TEXT_BYTES = 50 * 1024 * 1024;
export const RU_MAX_EPUB_BYTES = 100 * 1024 * 1024;
export function textTooLarge(bytes, limit = RU_MAX_TEXT_BYTES) { return Number(bytes) > limit; }
export function epubTooLarge(bytes, limit = RU_MAX_EPUB_BYTES) { return Number(bytes) > limit; }
export const RU_BLUETOOTH_LIMIT_MS = 600;
/* v5.88: автопрокрутка текста — не чаще 900 мс, пауза после ручного скролла 8 с. */
export const RU_AUTO_SCROLL_THROTTLE_MS = 900;
export const RU_AUTO_SCROLL_COOLDOWN_MS = 8000;

/* Громкость в последние 3 секунды таймера сна: плавное затухание вместо резкого стопа. */
export function sleepFadeVolume(remainingMs) {
  const left = Number(remainingMs);
  if (!Number.isFinite(left)) return 1;
  if (left >= RU_SLEEP_FADE_MS) return 1;
  if (left <= 0) return 0;
  return Math.max(0, Math.min(1, left / RU_SLEEP_FADE_MS));
}

/* Smart Resume: откат на 2–3 секунды назад, чтобы не потерять начало фразы. */
export function smartResumePosition(positionSec, rollback = RU_SMART_RESUME_SEC) {
  const position = Number(positionSec);
  if (!Number.isFinite(position) || position <= 0) return 0;
  const back = Number.isFinite(Number(rollback)) ? Math.max(2, Math.min(3, Number(rollback))) : RU_SMART_RESUME_SEC;
  return Math.max(0, position - back);
}

/* Компенсация задержки Bluetooth-наушников: −600…+600 мс. */
export function normalizeBluetoothOffset(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(-RU_BLUETOOTH_LIMIT_MS, Math.min(RU_BLUETOOTH_LIMIT_MS, Math.round(num)));
}

export function applyBluetoothOffset(positionSec, offsetMs) {
  const position = Number(positionSec);
  if (!Number.isFinite(position)) return 0;
  const offset = normalizeBluetoothOffset(offsetMs) / 1000;
  return Math.max(0, position + offset);
}

export function normalizePlaybackProgress(raw) {
  if (!raw || typeof raw !== "object") return null;
  const chapterIndex = Math.max(0, Math.trunc(Number(raw.chapterIndex) || 0));
  const position = Number(raw.positionSec);
  return {
    chapterIndex,
    positionSec: Number.isFinite(position) && position > 0 ? position : 0,
    updatedAt: Number(raw.updatedAt) || 0
  };
}

/* Единый формат закладки: и «читать», и «слушать» пишут одно и то же.
   Раньше в хранилище лежали два несовместимых вида: {chapterId, at: ms} и {chapter, at: sec}. */
export function normalizeBookmark(raw) {
  if (!raw || typeof raw !== "object") return null;
  const bookId = String(raw.bookId || "").trim();
  if (!bookId) return null;
  let chapterIndex = Number(raw.chapterIndex);
  if (!Number.isFinite(chapterIndex)) chapterIndex = Number(raw.chapter);
  if (!Number.isFinite(chapterIndex) && typeof raw.chapterId === "string") {
    const digits = raw.chapterId.match(/(\d+)$/);
    chapterIndex = digits ? Number(digits[1]) - 1 : 0;
  }
  chapterIndex = Math.max(0, Math.trunc(Number.isFinite(chapterIndex) ? chapterIndex : 0));
  let atSec = Number(raw.atSec);
  let createdAt = Number(raw.createdAt) || 0;
  if (!Number.isFinite(atSec)) {
    const at = Number(raw.at);
    if (Number.isFinite(at)) {
      if (at > 100000) { atSec = 0; createdAt = createdAt || at; }
      else atSec = at;
    } else atSec = 0;
  }
  if (!createdAt) {
    const date = Date.parse(String(raw.date || ""));
    createdAt = Number.isFinite(date) ? date : Date.now();
  }
  return {
    id: String(raw.id || `bm-${bookId}-${chapterIndex}-${Math.round(atSec * 1000)}`),
    bookId,
    chapterIndex,
    atSec: Math.max(0, atSec),
    title: String(raw.title || "").slice(0, 160),
    createdAt
  };
}

export function normalizeBookmarkList(list) {
  return (Array.isArray(list) ? list : []).map(normalizeBookmark).filter(Boolean);
}

/* Проверка размера ZIP до arrayBuffer(): гигантский архив не должен ронять вкладку. */
export function zipTooLarge(bytes, limit = RU_MAX_ZIP_BYTES) {
  const size = Number(bytes);
  if (!Number.isFinite(size)) return false;
  return size > limit;
}

/* Строгий разбор ответа Fun Facts: { facts: [{ title, body }] }. Мусор отбрасывается. */
export function parseFactsPayload(raw) {
  let data = raw;
  if (typeof data === "string") {
    const text = data.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    try { data = JSON.parse(text); } catch { return []; }
  }
  const list = Array.isArray(data?.facts) ? data.facts : [];
  return list
    .map(item => ({ title: String(item?.title || "").trim().slice(0, 200), body: String(item?.body || "").trim().slice(0, 800) }))
    .filter(item => item.title && item.body);
}

export function readPlaybackProgress(bookId) {
  const map = readJson(RU_PROGRESS_LS, {});
  const raw = map && typeof map === "object" ? map[String(bookId || "")] : null;
  return normalizePlaybackProgress(raw);
}

export function writePlaybackProgress(bookId, chapterIndex, positionSec, now = Date.now()) {
  const key = String(bookId || "");
  if (!key) return false;
  const map = readJson(RU_PROGRESS_LS, {});
  const store = map && typeof map === "object" ? { ...map } : {};
  store[key] = { chapterIndex: Math.max(0, Math.trunc(Number(chapterIndex) || 0)), positionSec: Math.max(0, Number(positionSec) || 0), updatedAt: now };
  return writeJson(RU_PROGRESS_LS, store);
}

export async function mount(container, ctx = {}) {
  unmount();
  const notify = typeof ctx.notify === "function" ? ctx.notify : () => {};
  const root = el("div", { class: "rur-root" });
  /* v5.92: иммерсивное чтение. Панели прячутся прокруткой вниз или коротким тапом по тексту.
     Меняется только data-атрибут: ни перерисовки, ни касания playerAudio. */
  let chromeHidden = false;
  let chromeAnchor = 0;
  let chromeKey = "";
  function toolsOpen() {
    const panel = root.querySelector("#rur-tool-panel");
    return Boolean(panel && !panel.hidden);
  }
  function setChromeHidden(next) {
    chromeHidden = Boolean(next) && view === "read" && !toolsOpen();
    root.dataset.chromeHidden = chromeHidden ? "true" : "false";
    chromeAnchor = root.scrollTop || 0;
  }
  const onImmersiveScroll = () => {
    const top = root.scrollTop;
    /* Тики автопрокрутки под аудио — не жест читателя. */
    const programmatic = Date.now() - lastAutoScrollAt < 700 && lastUserScrollAt <= lastAutoScrollAt;
    if (programmatic || view !== "read" || toolsOpen()) { chromeAnchor = top; return; }
    /* Копим путь от крайней точки: медленный палец тоже прячет и открывает панели. */
    chromeAnchor = chromeHidden ? Math.max(chromeAnchor, top) : Math.min(chromeAnchor, top);
    const next = nextImmersiveChromeState({ hidden: chromeHidden, scrollTop: top, prevScrollTop: chromeAnchor });
    if (next !== chromeHidden) setChromeHidden(next);
  };
  const onChromeFocus = event => {
    if (chromeHidden && event.target?.closest?.(".rur-top, .rur-mini-player")) setChromeHidden(false);
  };
  root.addEventListener("scroll", onImmersiveScroll, { passive: true });
  root.addEventListener("focusin", onChromeFocus);
  const detachImmersive = () => {
    root.removeEventListener("scroll", onImmersiveScroll);
    root.removeEventListener("focusin", onChromeFocus);
  };
  /* v5.88: ручной скролл сильнее автопрокрутки — запоминаем время касания/колеса. */
  const markUserScroll = () => { lastUserScrollAt = Date.now(); };
  const detachScrollWatch = () => {
    root.removeEventListener("wheel", markUserScroll);
    root.removeEventListener("touchstart", markUserScroll);
    root.removeEventListener("pointerdown", markUserScroll);
  };
  root.addEventListener("wheel", markUserScroll, { passive: true });
  root.addEventListener("touchstart", markUserScroll, { passive: true });
  root.addEventListener("pointerdown", markUserScroll, { passive: true });
  let prefs = readPrefs();
  let shelf = readShelf();
  let book = shelf[0];
  let chapterIndex = 0;
  /* v5.88: аудиокнига и текстовая книга живут независимо — можно слушать .m4b и одновременно читать .fb2. */
  let audioBook = isAudioRuBook(book) ? book : null;
  let audioChapterIndex = 0;
  let lastTextBook = book && !isAudioRuBook(book) ? book : null;
  let lastTextChapterIndex = 0;
  let view = "read";
  let searchTerm = "";
  let progressWarned = false;
  let playing = false;
  let sleepUntil = 0;
  const bookmarks = readJson(RU_BOOKMARKS_LS, []);
  let marks = normalizeBookmarkList(bookmarks);
  /* v5.5 BUG-02: позиция восстановления объявлена до чтения сохранённого прогресса. */
  let pendingResumeSec = null;
  /* v4.4: при открытии книги возвращаемся на главу и позицию, где остановились. */
  const restored = book ? readPlaybackProgress(book.id) : null;
  if (restored && restored.chapterIndex < (book?.chapters?.length || 0)) {
    chapterIndex = restored.chapterIndex;
    if (restored.positionSec > 0) pendingResumeSec = restored.positionSec;
  }
  if (audioBook) audioChapterIndex = chapterIndex;
  if (lastTextBook) lastTextChapterIndex = chapterIndex;

  const chapter = () => book?.chapters?.[chapterIndex] || { title: "Глава", text: "" };
  const activeAudioBook = () => (audioBook && isAudioRuBook(audioBook) ? audioBook : (isAudioRuBook(book) ? book : null));
  const audioChapter = () => {
    const ab = activeAudioBook();
    return ab?.chapters?.[audioChapterIndex] || chapter();
  };
  const currentRange = (duration = playerAudio?.duration) => chapterRange(audioChapter(), duration);
  const positionInChapter = () => {
    if (!playerAudio) return 0;
    const range = currentRange();
    /* v5.43 (AUDIT-W3): позиция учитывает задержку Bluetooth-наушников. */
    const position = Math.max(0, applyBluetoothOffset(playerAudio.currentTime, prefs.bluetoothOffsetMs) - range.start);
    return range.duration > 0 ? Math.min(range.duration, position) : position;
  };

  /* ---------- Аудио-движок v4.4 (P0-1/P1-2): один <audio> на книгу ----------
     Элемент НЕ пересоздаётся при смене скорости или таймера сна: раньше paint() строил новый
     <audio>, терял позицию и оставлял висящие blob-URL. */
  let playerAudio = null;
  let playerUrl = "";
  let playerKey = "";
  let sleepTimer = 0;
  let savedAt = 0;
  let mediaStamp = 0;
  let playerTick = null;
  /* v5.88: синхронизация глав «текст ↔ .m4b», автопрокрутка и защита от пинг-понга. */
  let syncingChapter = false;
  let lastUserScrollAt = 0;
  let lastAutoScrollAt = 0;

  /* v4.7: RU-книга — источник основного аудио; claimFocus гасит EN-книгу и Произношение. */
  const unregisterPlayback = playback.registerSource("ru_book", {
    pause: () => { if (playing) setPlaying(false); },
    getTitle: () => String((activeAudioBook() || book)?.title || "Книга RU"),
    getKind: () => "book",
    setVolume: value => { if (playerAudio) playerAudio.volume = Math.max(0, Math.min(1, Number(value) || 0)); },
    getChapterRemainingMs: () => {
      if (!playerAudio) return 0;
      const range = currentRange();
      if (!range.duration) return 0;
      return Math.max(0, (range.duration - positionInChapter()) * 1000 / (playerAudio.playbackRate || 1));
    }
  });
  const unsubscribeSleepEnd = playback.onSleepEnd(({ target }) => {
    if (target !== "ru_book") return;
    playing = false;
    sleepUntil = 0;
    if (view === "read" && playerAudio) playerTick?.();
    else paint();
    notify("Таймер сна выключил воспроизведение.");
  });

  const chapterKey = () => {
    const ab = activeAudioBook();
    const ch = ab?.chapters?.[audioChapterIndex];
    return `${ab?.id || book?.id || ""}:${ch?.id || audioChapterIndex}`;
  };

  function releasePlayer() {
    if (playerAudio) {
      try { playerAudio.pause(); } catch { /* уже остановлен */ }
      try { playerAudio.removeAttribute("src"); playerAudio.load(); } catch { /* элемент отвязывается */ }
    }
    if (playerUrl) { try { URL.revokeObjectURL(playerUrl); } catch { /* URL уже освобождён */ } playerUrl = ""; }
    playerKey = "";
  }

  function savePosition(force = false) {
    if (!book && !audioBook) return;
    const now = Date.now();
    if (!force && now - savedAt < 5000) return;
    savedAt = now;
    const ab = activeAudioBook();
    if (playerAudio && ab) {
      const range = currentRange();
      const seconds = range.duration > 0 ? Math.min(range.duration, positionInChapter()) : positionInChapter();
      if (!writePlaybackProgress(ab.id, audioChapterIndex, seconds, now) && !progressWarned) {
        progressWarned = true;
        notify("Не удалось сохранить прогресс прослушивания на устройстве.");
      }
    }
    if (book && (!playerAudio || !ab || String(book.id) !== String(ab.id))) {
      if (!writePlaybackProgress(book.id, chapterIndex, 0, now) && !progressWarned) {
        progressWarned = true;
        notify("Не удалось сохранить прогресс чтения на устройстве.");
      }
    }
  }

  /* v5.6 (P1-05): позиция сохраняется и при уходе со страницы / сворачивании вкладки, а не только на паузе. */
  /* v5.43 (AUDIT-W3): именованные слушатели — их можно снять в cleanup(). */
  const onVisibility = () => {
    if (document.visibilityState !== "hidden") return;
    try { savePosition(true); updatePositionState(); } catch { /* плеер ещё не готов */ }
  };
  const onPageHide = () => { try { savePosition(true); } catch { /* плеер ещё не готов */ } };
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pagehide", onPageHide);
  const detachLifecycle = () => {
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pagehide", onPageHide);
  };

  function updatePositionState() {
    if (!playerAudio || !("mediaSession" in navigator)) return;
    const now = Date.now();
    if (now - mediaStamp < 1000) return;
    mediaStamp = now;
    try {
      const duration = Number(playerAudio.duration);
      if (!Number.isFinite(duration) || duration <= 0) return;
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate: playerAudio.playbackRate || 1,
        position: Math.min(duration, Math.max(0, playerAudio.currentTime))
      });
    } catch { /* старые браузеры без setPositionState */ }
  }

  /* v4.7: таймер сна живёт в едином PlaybackController (реальные часы + timeupdate + 3 с фейд). */
  function clearSleep() {
    playback.clearSleepTimer();
    sleepUntil = 0;
    if (playerAudio) playerAudio.volume = 1;
  }

  function checkSleep() {
    if (!sleepUntil) return;
    playback.checkSleep();
    if (sleepUntil && !playback.getSleepState().active) sleepUntil = 0;
  }

  function startSleep(minutes) {
    clearSleep();
    const value = Number(minutes) || 0;
    if (!value) return;
    if (value === -1) {
      const duration = currentRange().duration;
      if (!duration) { notify("«До конца главы» работает для аудиокниг с известной длительностью главы."); return; }
    }
    const state = playback.setSleepTimer(value === -1 ? "chapter" : value, "ru_book");
    sleepUntil = state.deadline || 0;
  }

  /* seconds — позиция внутри текущей главы, а не во всём файле .m4b. */
  function seekTo(seconds) {
    if (!playerAudio) { notify("Перемотка доступна для аудиокниг."); return; }
    const range = currentRange();
    const relative = Math.max(0, Number(seconds) || 0);
    const bounded = range.duration > 0 ? Math.min(range.duration, relative) : relative;
    const absoluteMax = Number.isFinite(playerAudio.duration) && playerAudio.duration > 0
      ? Math.max(0, playerAudio.duration - 0.05)
      : range.start + bounded;
    const target = Math.max(0, Math.min(absoluteMax, range.start + bounded));
    try { playerAudio.currentTime = target; } catch { /* метаданные ещё не готовы */ }
    playerTick?.();
    updatePositionState();
  }

  function setPlaying(next) {
    playing = Boolean(next);
    if (playing) playback.claimFocus("ru_book");
    if (playerAudio) {
      if (playing) void playerAudio.play().catch(() => { playing = false; paint(); notify("Аудио не воспроизвелось."); });
      else { playerAudio.pause(); savePosition(true); }
    } else if (playing) {
      const synth = window.speechSynthesis;
      if (!synth) { playing = false; notify("Речь устройства недоступна."); return; }
      const utterance = new SpeechSynthesisUtterance(chapter().text || chapter().title);
      utterance.lang = "ru-RU";
      utterance.rate = Number(prefs.rate) || 1;
      utterance.onend = () => { if (playing && !playerAudio) { playing = false; paint(); } };
      synth.cancel();
      synth.speak(utterance);
    } else {
      try { window.speechSynthesis?.cancel?.(); } catch { /* синтез недоступен */ }
      savePosition(true);
    }
    if ("mediaSession" in navigator) {
      try { navigator.mediaSession.playbackState = playing ? "playing" : "paused"; } catch { /* не критично */ }
    }
    playback.notifyPlaying("ru_book", playing);
    if (view === "read" && playerAudio && root.querySelector('[data-testid="rur-mini-player"]')) playerTick?.();
    else paint();
    if (playing && Number(prefs.sleepMinutes)) startSleep(prefs.sleepMinutes);
  }

  function stepAudioChapter(delta, autoPlay = false) {
    const ab = activeAudioBook();
    if (!ab) { stepChapter(delta); return; }
    const next = audioChapterIndex + delta;
    if (!ab.chapters?.[next]) { notify(delta > 0 ? "Это последняя глава." : "Это первая глава."); return; }
    const shouldResume = Boolean(autoPlay || playing);
    savePosition(true);
    releasePlayer();
    audioBook = ab;
    audioChapterIndex = next;
    if (book === ab) chapterIndex = next;
    pendingResumeSec = 0;
    playing = false;
    if (!writePlaybackProgress(ab.id, audioChapterIndex, 0) && !progressWarned) {
      progressWarned = true;
      notify("Не удалось сохранить прогресс прослушивания на устройстве.");
    }
    /* v5.88: шаг аудиоглвы вручную тоже двигает открытый текст (computeSyncedTextChapter). */
    if (view === "read") followAudioChapterInText();
    if (shouldResume) {
      void loadChapterAudio().then(audio => {
        if (audio) void audio.play().catch(() => {});
        if (view === "listen" && book === ab) paint();
        else playerTick?.();
      });
    }
    if (view === "listen" && book === ab) paint();
    else playerTick?.();
  }

  function stepChapter(delta) {
    if (isAudioRuBook(book)) { stepAudioChapter(delta); return; }
    const next = chapterIndex + delta;
    if (!book?.chapters?.[next]) { notify(delta > 0 ? "Это последняя глава." : "Это первая глава."); return; }
    savePosition(true);
    chapterIndex = next;
    lastTextBook = book;
    lastTextChapterIndex = next;
    if (!writePlaybackProgress(book.id, chapterIndex, 0) && !progressWarned) {
      progressWarned = true;
      notify("Не удалось сохранить прогресс чтения на устройстве.");
    }
    /* v5.88: текст → аудио. computeSyncedAudioChapter считает главу .m4b внутри
       followTextChapterInAudio, звук при этом не прерывается. */
    followTextChapterInAudio();
    paint();
  }

  /* ---------- v5.88: двусторонняя синхронизация глав «текст ↔ .m4b» ---------- */

  /* Связанная аудиокнига: явная привязка полки, иначе текущее фоновое аудио. */
  function linkedAudioBookFor(textBook) {
    if (!textBook || isAudioRuBook(textBook)) return null;
    const linkedId = String(textBook.linkedAudioBookId || "");
    if (linkedId) {
      const found = shelf.find(item => String(item.id) === linkedId && isAudioRuBook(item));
      if (found) return found;
    }
    const active = activeAudioBook();
    return active && String(active.id) !== String(textBook.id) ? active : null;
  }

  function chapterSyncOffsetFor(textBook) {
    return clampChapterSyncOffset(textBook?.chapterSyncOffset);
  }

  /* Один флаг на оба направления: без него главы гоняют друг друга по кругу. */
  function withChapterSync(action) {
    if (syncingChapter) return false;
    syncingChapter = true;
    try { return action(); } finally { syncingChapter = false; }
  }

  /* Открыли текст, а .m4b уже играет — тихо связываем пару и считаем смещение. */
  function ensureAudioPairing(textBook) {
    if (!textBook || isAudioRuBook(textBook)) return;
    const active = activeAudioBook();
    if (!active || String(active.id) === String(textBook.id)) return;
    if (!playerAudio && !playing) return;
    if (String(textBook.linkedAudioBookId || "") === String(active.id)) return;
    textBook.linkedAudioBookId = String(active.id);
    if (textBook.chapterSyncOffset == null) textBook.chapterSyncOffset = suggestChapterOffset(textBook.chapters, active.chapters);
    writeShelf(shelf);
  }

  /* Перескок аудиоглвы: внутри одного .m4b — бесшовный seek, звук продолжается. */
  function jumpAudioToChapter(target) {
    const ab = linkedAudioBookFor(book) || activeAudioBook();
    if (!ab || !Array.isArray(ab.chapters)) return false;
    if (!Number.isInteger(target) || target < 0 || target >= ab.chapters.length) return false;
    const previous = playerAudio;
    const wasPlaying = Boolean(playing) || Boolean(previous && !previous.paused);
    const currentAudio = ab.chapters[audioChapterIndex]?.audio;
    const sameFile = Boolean(previous && currentAudio && currentAudio === ab.chapters[target]?.audio);
    audioBook = ab;
    audioChapterIndex = target;
    if (!writePlaybackProgress(ab.id, audioChapterIndex, 0) && !progressWarned) {
      progressWarned = true;
      notify("Не удалось сохранить прогресс прослушивания на устройстве.");
    }
    if (sameFile) {
      const range = chapterRange(ab.chapters[target], previous.duration);
      playerKey = chapterKey();
      try { previous.currentTime = Math.max(0, range.start); } catch { /* метаданные ещё не готовы */ }
      if (wasPlaying && previous.paused) void previous.play().catch(() => {});
      playerTick?.();
      return true;
    }
    releasePlayer();
    pendingResumeSec = 0;
    playing = false;
    if (wasPlaying) {
      void loadChapterAudio().then(audio => {
        if (audio) void audio.play().catch(() => {});
        playerTick?.();
      });
    }
    playerTick?.();
    return true;
  }

  /* Аудио → текст: перерисовать главу и поднять текст наверх, НЕ трогая playerAudio. */
  function jumpTextToChapter(target) {
    if (!book || isAudioRuBook(book)) return false;
    if (!Number.isInteger(target) || target < 0 || target >= (book.chapters?.length || 0)) return false;
    if (target === chapterIndex) return false;
    chapterIndex = target;
    lastTextBook = book;
    lastTextChapterIndex = target;
    if (!writePlaybackProgress(book.id, chapterIndex, 0) && !progressWarned) {
      progressWarned = true;
      notify("Не удалось сохранить прогресс чтения на устройстве.");
    }
    paintText();
    const label = root.querySelector('[data-testid="rur-chapter"]');
    if (label) {
      label.textContent = chapterShortLabel(chapter().title, chapterIndex) + " ▾";
      label.setAttribute("aria-label", "Оглавление книги: " + (chapter().title || ""));
    }
    root.scrollTop = 0;
    setChromeHidden(false);
    playerTick?.();
    return true;
  }

  /* Текст → аудио: считаем целевую главу и мягко перескакиваем. */
  function followTextChapterInAudio() {
    if (view !== "read" || prefs.audioChapterSync !== true) return false;
    if (!book || isAudioRuBook(book)) return false;
    const ab = linkedAudioBookFor(book);
    if (!ab || (ab.chapters?.length || 0) < 2) return false;
    const target = computeSyncedAudioChapter(chapterIndex, chapterSyncOffsetFor(book), ab.chapters.length);
    if (target < 0 || target === audioChapterIndex) return false;
    return withChapterSync(() => jumpAudioToChapter(target));
  }

  /* Аудио → текст: та же проверка, но в обратную сторону. */
  function followAudioChapterInText() {
    if (view !== "read" || prefs.audioChapterSync !== true) return false;
    if (!book || isAudioRuBook(book)) return false;
    if (syncingChapter) return false;
    const ab = activeAudioBook();
    if (!ab || String(ab.id) === String(book.id)) return false;
    const target = computeSyncedTextChapter(audioChapterIndex, chapterSyncOffsetFor(book), book.chapters?.length || 0);
    if (target < 0 || target === chapterIndex) return false;
    return withChapterSync(() => jumpTextToChapter(target));
  }

  /* Старые сохранённые .m4b лежали одной «главой». При первом открытии
     дочитываем главы из самого файла в OPFS, не заставляя импортировать заново. */
  async function hydrateBookChapters(item) {
    try {
      if (!item || item.embeddedChecked || !Array.isArray(item.chapters) || item.chapters.length !== 1) return false;
      const first = item.chapters[0];
      if (!first?.audio || !/\.m4b$/i.test(first.audio)) return false;
      if (Number(first.endSec) > Number(first.startSec || 0)) return false;
      const blob = await readRuBookBlob(item.id, first.audio);
      if (!blob) return false;
      const parsed = await parseM4bChaptersFromFile(blob);
      item.embeddedChecked = true;
      if (parsed.length < 2) { writeShelf(shelf); return false; }
      item.chapters = parsed.map((part, index) => ({
        id: `${item.id}-ch-${index + 1}`,
        title: String(part.title || `Глава ${index + 1}`).slice(0, 90),
        text: "",
        audio: first.audio,
        startSec: part.startSec,
        endSec: part.endSec
      }));
      item.embeddedChapters = true;
      writeShelf(shelf);
      if (book === item && chapterIndex >= item.chapters.length) chapterIndex = 0;
      return true;
    } catch { return false; }
  }

  async function hydrateBookText(item) {
    try {
      if (!item || isAudioRuBook(item) || !Array.isArray(item.chapters) || !item.chapters.length) return false;
      if (item.chapters.some(ch => typeof ch?.text === "string" && ch.text.trim().length > 0)) return false;
      const stored = await idbGet("chapters", item.id);
      if (Array.isArray(stored?.chapters) && stored.chapters.some(ch => typeof ch?.text === "string" && ch.text.trim().length > 0)) {
        item.chapters = stored.chapters;
        if (book === item && chapterIndex >= item.chapters.length) chapterIndex = 0;
        return true;
      }
      const opfsName = typeof item.opfsPath === "string" && item.opfsPath ? item.opfsPath.split("/").pop() : "";
      if (!opfsName) return false;
      const blob = await readRuBookBlob(item.id, opfsName);
      if (!blob) return false;
      let parsed = [];
      if (/\.fb2(\.xml)?$/i.test(opfsName)) {
        parsed = parseFb2Chapters(await decodeBookFileText(blob));
      } else if (/\.txt$/i.test(opfsName)) {
        const parts = splitRuParagraphs(await decodeBookFileText(blob));
        parsed = parts.length ? [{ id: "ch-1", title: "Глава 1", text: parts.join("\n\n") }] : [];
      } else if (/\.epub$/i.test(opfsName)) {
        const buf = await blob.arrayBuffer();
        const { entries } = await readZipDirectory(buf);
        const pages = entries
          .filter(entry => /\.(x?html?)$/i.test(entry.name) && !/__MACOSX/i.test(entry.name))
          .sort((a, b) => a.name.localeCompare(b.name, "ru"));
        for (const entry of pages) {
          const pageBlob = await extractZipEntry(buf, entry);
          if (!pageBlob) continue;
          const raw = await pageBlob.text();
          const doc = typeof DOMParser === "function" ? new DOMParser().parseFromString(raw, "text/html") : null;
          const txt = (doc?.body?.textContent || raw.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
          if (!txt) continue;
          const ttl = (doc?.querySelector("h1,h2,title")?.textContent || entry.name.split("/").pop() || "").trim();
          parsed.push({ id: "ch-" + (parsed.length + 1), title: ttl.slice(0, 120) || "Глава " + (parsed.length + 1), text: txt });
        }
      }
      if (!parsed.length) return false;
      item.chapters = parsed;
      void idbPut("chapters", { id: item.id, chapters: parsed }).catch(() => {});
      if (book === item && chapterIndex >= item.chapters.length) chapterIndex = 0;
      return true;
    } catch { return false; }
  }

  async function migrateLegacyShelfTexts() {
    try {
      const demoId = typeof RU_DEMO_BOOK === "object" && RU_DEMO_BOOK?.id ? String(RU_DEMO_BOOK.id) : "ru-demo";
      const bloated = shelf.filter(item => item && String(item.id || "") !== demoId && !isAudioRuBook(item) && Array.isArray(item.chapters) && item.chapters.some(ch => ch?.text));
      if (!bloated.length) return;
      for (const item of bloated) {
        await idbPut("chapters", { id: item.id, chapters: item.chapters });
      }
      writeShelf(shelf);
    } catch { /* миграция повторится при следующем открытии */ }
  }

  function ensureAudio() {
    const ab = activeAudioBook();
    const ch = audioChapter();
    if (!ab || !ch?.audio) return null;
    audioBook = ab;
    const key = chapterKey();
    if (playerAudio && playerKey === key) return playerAudio;
    releasePlayer();
    const audio = document.createElement("audio");
    audio.preload = "metadata";
    audio.hidden = true;
    audio.playbackRate = Number(prefs.rate) || 1;
    audio.volume = 1;
    audio.addEventListener("timeupdate", () => {
      const range = currentRange(audio.duration);
      if (range.end > range.start && !audio.paused && audio.currentTime >= range.end - 0.05) {
        const curBook = activeAudioBook();
        const nextCh = curBook?.chapters?.[audioChapterIndex + 1];
        if (nextCh && nextCh.audio === audioChapter().audio) {
          /* Та же .m4b: переходим к следующей главе бесшовно, не прерывая звук. */
          audioChapterIndex += 1;
          if (book === curBook) chapterIndex = audioChapterIndex;
          playerKey = chapterKey();
          writePlaybackProgress(curBook.id, audioChapterIndex, 0);
          /* v5.88: аудио → текст — читатель видит ту же главу, звук не прерывается
             (computeSyncedTextChapter живёт в followAudioChapterInText). */
          if (view === "read") followAudioChapterInText();
          if ("mediaSession" in navigator && typeof MediaMetadata === "function") {
            try { navigator.mediaSession.metadata = new MediaMetadata({ title: audioChapter().title, artist: curBook.author || curBook.title, album: curBook.title }); } catch { /* не критично */ }
          }
          if (view === "listen" && book === curBook) paint();
          else playerTick?.();
          return;
        }
        audio.pause();
        if (nextCh) stepAudioChapter(1, true);
        else { savePosition(true); playerTick?.(); }
        return;
      }
      /* v5.88: необязательная автопрокрутка текста по прогрессу аудио — не чаще 900 мс
         и только если человек не листал текст последние 8 секунд. */
      if (view === "read" && !audio.paused && prefs.audioAutoScroll === true && playerAudio && activeAudioBook()) {
        const now = Date.now();
        if (now - lastAutoScrollAt >= RU_AUTO_SCROLL_THROTTLE_MS && now - lastUserScrollAt >= RU_AUTO_SCROLL_COOLDOWN_MS) {
          const target = computeAudioAutoScrollTop(positionInChapter(), currentRange().duration, root.scrollHeight, root.clientHeight);
          if (target !== null) {
            lastAutoScrollAt = now;
            root.scrollTop = target;
          }
        }
      }
      playerTick?.(); updatePositionState(); savePosition(); checkSleep();
    });
    audio.addEventListener("loadedmetadata", () => {
      const range = chapterRange(audioChapter(), audio.duration);
      const resume = pendingResumeSec != null ? smartResumePosition(pendingResumeSec) : 0;
      const absoluteMax = range.end > range.start
        ? Math.max(range.start, range.end - 0.05)
        : Math.max(0, (Number(audio.duration) || 0) - 0.5);
      const target = range.start + Math.max(0, resume);
      try { audio.currentTime = Math.max(range.start, Math.min(absoluteMax, target)); } catch { /* метаданные без длительности */ }
      pendingResumeSec = null;
      playerTick?.();
      updatePositionState();
    });
    audio.addEventListener("play", () => { playing = true; playback.claimFocus("ru_book"); playback.notifyPlaying("ru_book", true); if ("mediaSession" in navigator) { try { navigator.mediaSession.playbackState = "playing"; } catch { /* не критично */ } } playerTick?.(); });
    audio.addEventListener("pause", () => { playing = false; playback.notifyPlaying("ru_book", false); savePosition(true); if ("mediaSession" in navigator) { try { navigator.mediaSession.playbackState = "paused"; } catch { /* не критично */ } } playerTick?.(); });
    audio.addEventListener("ended", () => { savePosition(true); const curBook = activeAudioBook(); if (curBook?.chapters?.[audioChapterIndex + 1]) stepAudioChapter(1, true); });
    audio.addEventListener("error", () => { notify("Аудио этой главы недоступно офлайн."); });
    playerAudio = audio;
    playerKey = key;
    return audio;
  }

  async function loadChapterAudio() {
    const ab = activeAudioBook();
    const ch = audioChapter();
    if (!ab || !ch?.audio) return null;
    const audio = ensureAudio();
    if (!audio) return null;
    if (!playerUrl) {
      const blob = await readRuBookBlob(ab.id, ch.audio);
      if (!blob) { notify("Аудиофайл не найден в OPFS: импортируйте книгу заново."); return audio; }
      playerUrl = URL.createObjectURL(blob);
      audio.src = playerUrl;
    }
    if ("mediaSession" in navigator && typeof MediaMetadata === "function") {
      try { navigator.mediaSession.metadata = new MediaMetadata({ title: audioChapter().title, artist: ab.author || ab.title, album: ab.title }); } catch { /* метаданные не критичны */ }
    }
    return audio;
  }

  function installMediaSessionHandlers() {
    if (!("mediaSession" in navigator)) return;
    const handlers = {
      play: () => setPlaying(true),
      pause: () => setPlaying(false),
      seekbackward: details => seekTo(positionInChapter() - (details?.seekOffset || 15)),
      seekforward: details => seekTo(positionInChapter() + (details?.seekOffset || 15)),
      previoustrack: () => stepAudioChapter(-1),
      nexttrack: () => stepAudioChapter(1),
      stop: () => setPlaying(false)
    };
    for (const [action, handler] of Object.entries(handlers)) {
      try { navigator.mediaSession.setActionHandler(action, handler); } catch { /* действие не поддерживается */ }
    }
  }
  installMediaSessionHandlers();


  const applyPrefs = () => {
    root.dataset.surface = prefs.surface;
    root.dataset.font = prefs.font;
    root.style.setProperty("--rur-size", prefs.size + "px");
    root.style.setProperty("--rur-leading", String(prefs.lineHeight));
    root.dataset.margins = prefs.margins;
    root.dataset.align = prefs.align;
    root.dataset.indent = prefs.indent ? "on" : "off";
    /* v5.88: диммер — непрозрачность вуали .rur-root::after, без filter на корне. */
    root.style.setProperty("--rur-dim-opacity", (1 - prefs.brightness).toFixed(2));
  };

  function iconButton(name, label, extra = {}) {
    const btn = el("button", { type: "button", class: "rur-btn rur-icon-btn" + (extra.class ? " " + extra.class : ""), "aria-label": label, ...(extra.attrs || {}) });
    const icon = createUiIcon(name, 20);
    if (icon) btn.append(icon);
    return btn;
  }

  /* v4.8: компактная панель инструментов вместо тяжёлой строки над текстом. */
  function toggleTools(trigger, force) {
    const panel = root.querySelector("#rur-tool-panel");
    if (!panel) return;
    const open = typeof force === "boolean" ? force : panel.hidden;
    panel.hidden = !open;
    if (open) setChromeHidden(false);
    const btn = root.querySelector('[data-testid="rur-tools-toggle"]');
    btn?.setAttribute("aria-expanded", String(open));
    if (open) { try { panel.querySelector(".rur-search")?.focus?.({ preventScroll: true }); } catch { /* не критично */ } }
  }

  function header() {
    /* v5.94 (4): две равноправные шапки. C2 — всё в одну строку, C3 — редакционная
       в две строки с полным названием главы. Выбор хранится в prefs.headerVariant. */
    const variant = prefs.headerVariant === "c2" ? "c2" : "c3";
    const bar = el("header", { class: "rur-top", "data-testid": "rur-top", "data-header": variant });
    /* v4.8: кнопка «домой» — 44×44 с центрированной иконкой вместо текста «← Хаб». */
    const back = iconButton("home", "На главный экран MONOLITH", { class: "rur-back" });
    back.addEventListener("click", () => { if (typeof ctx.close === "function") ctx.close(); });
    const chapterTitle = chapter().title || "";
    const parts = ruChapterHeaderParts(chapterTitle, chapterIndex);
    const tocChildren = variant === "c2"
      ? []
      : [
        el("span", { class: "rur-chapter-main", text: parts.label + " ▾" }),
        parts.subtitle ? el("span", { class: "rur-chapter-sub", text: parts.subtitle }) : null
      ].filter(Boolean);
    const toc = variant === "c2"
      ? el("button", {
        type: "button", class: "rur-btn rur-chapter-label rur-chapter-compact", "data-testid": "rur-chapter",
        text: parts.short + " ▾", "aria-label": "Оглавление книги: " + chapterTitle
      })
      : el("button", {
        type: "button", class: "rur-btn rur-chapter-editorial", "data-testid": "rur-chapter",
        "aria-label": "Оглавление книги: " + chapterTitle
      }, ...tocChildren);
    toc.addEventListener("click", openToc);
    const modes = el("div", { class: "rur-modes", role: "radiogroup", "aria-label": "Режим чтения" });
    for (const [id, iconName, label, short] of [["read", "book_open", "Читать текст", "Читать"], ["listen", "headphones", "Слушать аудио", "Слушать"]]) {
      const btn = el("button", { type: "button", class: "rur-mode", role: "radio", "aria-checked": String(view === id), "aria-label": label, title: label, "data-testid": "rur-mode-" + id });
      const icon = createUiIcon(iconName, 20);
      if (icon) btn.append(icon);
      btn.append(el("span", { class: "rur-mode-label", text: short }));
      if (view === id) btn.classList.add("is-active");
      btn.addEventListener("click", () => {
        if (id === view) return;
        savePosition(true);
        if (id === "read") {
          if (isAudioRuBook(book)) {
            audioBook = book;
            audioChapterIndex = chapterIndex;
            const targetText = (lastTextBook && shelf.find(item => item.id === lastTextBook.id))
              || shelf.find(item => !isAudioRuBook(item) && String(item.id) !== "ru-demo")
              || shelf.find(item => !isAudioRuBook(item));
            if (targetText) {
              book = targetText;
              const saved = readPlaybackProgress(targetText.id);
              chapterIndex = targetText === lastTextBook
                ? Math.min(lastTextChapterIndex, Math.max(0, (targetText.chapters?.length || 1) - 1))
                : (saved && saved.chapterIndex < (targetText.chapters?.length || 0) ? saved.chapterIndex : 0);
              lastTextBook = targetText;
              lastTextChapterIndex = chapterIndex;
              void hydrateBookText(targetText).then(changed => { if (changed && root.isConnected) paint(); });
            }
          }
        } else if (id === "listen") {
          if (!isAudioRuBook(book)) {
            lastTextBook = book;
            lastTextChapterIndex = chapterIndex;
            const targetAudio = (audioBook && shelf.find(item => item.id === audioBook.id))
              || shelf.find(isAudioRuBook);
            if (targetAudio) {
              if (!audioBook || String(audioBook.id) !== String(targetAudio.id)) {
                audioBook = targetAudio;
                const saved = readPlaybackProgress(targetAudio.id);
                audioChapterIndex = saved && saved.chapterIndex < (targetAudio.chapters?.length || 0) ? saved.chapterIndex : 0;
                pendingResumeSec = saved && saved.positionSec > 0 ? saved.positionSec : null;
              }
              book = audioBook;
              chapterIndex = audioChapterIndex;
            }
          }
        }
        view = id;
        prefs = writePrefs({ mode: id });
        paint();
      });
      modes.append(btn);
    }
    const searchBtn = iconButton("search", "Поиск и закладки по главе", { class: "rur-tools-toggle", attrs: { "data-testid": "rur-tools-toggle", "aria-expanded": "false" } });
    const settings = iconButton("settings", "Настройки чтения", { attrs: { "data-testid": "rur-settings" } });
    settings.addEventListener("click", openSettings);
    searchBtn.addEventListener("click", () => toggleTools(searchBtn));
    /* v5.92: ИИ-компаньон в одно касание; выделение запоминаем до того, как тап его снимет. */
    const aiBtn = iconButton("sparkle", "ИИ-компаньон книги", { class: "rur-ai-btn", attrs: { "data-testid": "rur-ai-btn" } });
    let touchedQuote = "";
    aiBtn.addEventListener("pointerdown", () => { touchedQuote = selectedBookText(); });
    aiBtn.addEventListener("click", () => {
      const quote = selectedBookText() || touchedQuote;
      touchedQuote = "";
      openItems(quote ? "ask" : "factcheck", quote);
    });
    const actions = el("div", { class: "rur-top-actions" }, aiBtn, searchBtn, settings);
    if (variant === "c2") {
      /* C2: одна строка — домой, номер главы, режимы иконками, сервисные кнопки. */
      bar.append(el("div", { class: "rur-top-compact" }, back, toc, modes, actions));
    } else {
      /* C3: редакционная строка с полным названием главы и слим-пилюля режимов. */
      bar.append(el("div", { class: "rur-top-bar" }, back, toc, actions), modes);
    }
    return bar;
  }

  /* v5.94 (4): аудиокнига без текста — карточка с двумя честными действиями. */
  function audioOnlyCard() {
    const card = el("section", { class: "rur-audio-only-card", "data-testid": "rur-audio-only-card" });
    card.append(
      el("h2", { class: "rur-audio-only-title", text: "У этой аудиокниги пока нет текста" }),
      el("p", { class: "rur-audio-only-hint", text: "Привяжите .fb2, .epub или .txt — главы будут идти синхронно с аудио." })
    );
    const listen = el("button", {
      type: "button", class: "rur-btn rur-audio-only-primary", "data-testid": "rur-go-listen",
      text: "Перейти в «Слушать»"
    });
    listen.addEventListener("click", () => {
      if (isAudioRuBook(book)) { audioBook = book; audioChapterIndex = chapterIndex; }
      view = "listen";
      prefs = writePrefs({ mode: "listen" });
      paint();
    });
    const link = el("button", {
      type: "button", class: "rur-btn rur-audio-only-secondary", "data-testid": "rur-link-text-book",
      text: "Привязать текст (.fb2/.epub)"
    });
    link.addEventListener("click", () => openLinkTextBookPicker(book));
    card.append(listen, link);
    return card;
  }

  /* Выбор существующей текстовой книги или импорт нового файла — без ухода с экрана. */
  function openLinkTextBookPicker(audioBookRef) {
    const dialog = el("dialog", { class: "rur-dialog", "aria-label": "Привязать текст к аудиокниге" });
    const head = el("div", { class: "rur-dialog-head" });
    const close = el("button", { type: "button", text: "Закрыть" });
    close.addEventListener("click", () => dialog.close());
    head.append(el("h2", { text: "Привязать текст" }), close);
    const body = el("div", { class: "rur-settings" });
    body.append(el("p", {
      class: "rur-muted",
      text: "Выберите книгу с текстом на полке или добавьте новый файл — главы пойдут синхронно с аудио."
    }));
    const list = el("div", { class: "rur-link-list", "data-testid": "rur-link-text-list" });
    const textBooks = shelf.filter(item => !isAudioRuBook(item) && String(item.id) !== "ru-demo");
    for (const candidate of textBooks.slice(0, 40)) {
      const option = el("button", {
        type: "button", class: "rur-btn rur-link-option",
        "data-testid": "rur-link-text-" + String(candidate.id),
        text: prettyRuTitle(candidate.title) || "Без названия"
      });
      option.addEventListener("click", () => {
        candidate.linkedAudioBookId = String(audioBookRef.id);
        writeShelf(shelf);
        book = candidate;
        view = "read";
        chapterIndex = 0;
        prefs = writePrefs({ mode: "read" });
        dialog.close();
        paint();
        void hydrateBookText(candidate).then(changed => { if (changed && root.isConnected) paint(); });
        notify("Текст привязан к аудиокниге.");
      });
      list.append(option);
    }
    if (!textBooks.length) {
      list.append(el("p", { class: "rur-muted", text: "На полке пока нет книг с текстом — добавьте .fb2, .epub или .txt." }));
    }
    body.append(list);
    const fileInput = el("input", { type: "file", accept: ".txt,.fb2,.epub", hidden: true, "data-testid": "rur-link-text-file" });
    const importBtn = el("button", { type: "button", class: "rur-btn", "data-testid": "rur-link-text-import", text: "＋ Добавить файл текста" });
    importBtn.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", async () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      await importTextBook(file, dialog);
      if (!isAudioRuBook(book)) {
        book.linkedAudioBookId = String(audioBookRef.id);
        writeShelf(shelf);
        paint();
      }
    });
    body.append(importBtn, fileInput);
    dialog.append(head, body);
    document.body.append(dialog);
    dialog.addEventListener("close", () => dialog.remove());
    dialog.showModal();
  }

  function readView() {
    const wrap = el("div", { class: "rur-read", "data-testid": "rur-read" });
    const head = el("div", { class: "rur-read-head" });
    head.append(
      el("h1", { class: "rur-book-title", text: prettyRuTitle(book.title) }),
      el("p", { class: "rur-book-meta", text: (prettyRuTitle(book.author) || "") + " · " + genreLabel(book.genre) })
    );
    wrap.append(head);
    /* v5.94 (4): в «Читать» аудиокнига без текста показывает карточку, а не пустоту. */
    if (isAudioRuBook(book)) {
      wrap.append(audioOnlyCard());
      return wrap;
    }

    /* v4.8: чистое полотно чтения — поиск, закладки и «Во Вдохновение» живут в компактной панели. */
    const tools = el("div", { class: "rur-tool-panel", id: "rur-tool-panel", hidden: true });
    const search = el("input", { type: "search", class: "rur-search", placeholder: "Поиск по главе", "aria-label": "Поиск по главе", "data-testid": "rur-search" });
    search.value = searchTerm;
    search.addEventListener("input", () => { searchTerm = search.value; paintText(); });
    const mark = el("button", { type: "button", class: "rur-btn rur-mark", "data-testid": "rur-bookmark", text: "◈ Закладка" });
    mark.addEventListener("click", () => {
      /* v4.4: единый формат закладки для чтения и прослушивания. */
      const at = view === "listen" ? positionInChapter() : 0;
      const fresh = normalizeBookmark({ id: "bm-" + Date.now().toString(36), bookId: book.id, chapterIndex, atSec: at, title: chapter().title, createdAt: Date.now() });
      marks = marks.filter(item => !(item.bookId === fresh.bookId && item.chapterIndex === fresh.chapterIndex && Math.abs(item.atSec - fresh.atSec) < 1));
      marks.unshift(fresh);
      marks = normalizeBookmarkList(marks).slice(0, 300);
      writeJson(RU_BOOKMARKS_LS, marks);
      notify("Закладка сохранена.");
    });
    /* v4.7: «Книга → Вдохновение» — выделенный абзац или первые строки текущей главы. */
    const inspire = el("button", { type: "button", class: "rur-btn rur-inspire", "data-testid": "rur-inspire", text: "Во Вдохновение" });
    inspire.addEventListener("click", () => {
      let text = "";
      try { text = String(window.getSelection?.()?.toString() || "").trim(); } catch { text = ""; }
      if (!text) text = String(chapter()?.text || "").split(/\n\s*\n/).map(part => part.trim()).find(Boolean) || "";
      text = text.slice(0, 600);
      if (!text) { notify("Выделите фразу или откройте главу с текстом."); return; }
      const detail = { type: "inspiration", payload: { text, bookTitle: book.title || "", author: book.author || "", chapter: chapter()?.title || "" }, promise: null };
      try { window.dispatchEvent(new CustomEvent("hub:link", { detail })); } catch { /* шина недоступна */ }
      Promise.resolve(detail.promise).then(card => notify(card ? "Сохранено во Вдохновение (★ Мои)." : "Вдохновение недоступно.")).catch(() => notify("Вдохновение недоступно."));
    });
    const facts = iconButton("sparkle", "Fun Facts о главе", { class: "rur-facts", attrs: { "data-testid": "rur-facts" } });
    facts.addEventListener("click", () => { const quote = selectedBookText(); openItems(quote ? "ask" : "factcheck", quote); });
    const closeTools = el("button", { type: "button", class: "rur-btn rur-tools-close", text: "Скрыть", "aria-label": "Скрыть панель инструментов" });
    closeTools.addEventListener("click", () => toggleTools(null, false));
    tools.append(search, mark, inspire, facts, closeTools);
    wrap.append(tools);

    const body = el("article", { class: "rur-text", "data-testid": "rur-text", lang: "ru" });
    body.id = "rur-text-body";
    /* Долгий тап/двойной клик по абзацу открывает панель инструментов. */
    body.addEventListener("dblclick", () => toggleTools(null, true));
    /* v5.92: чистый короткий тап по тексту прячет или возвращает панели. */
    let tap = null;
    body.addEventListener("pointerdown", event => {
      tap = { x: event.clientX, y: event.clientY, time: Date.now(), selected: Boolean(selectedText()) };
    });
    body.addEventListener("click", event => {
      const start = tap;
      tap = null;
      if (!start || start.selected || selectedText()) return;
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10 || Date.now() - start.time > 600) return;
      if (event.target?.closest?.("button, a, input, select, textarea, summary")) return;
      setChromeHidden(!chromeHidden);
    });
    wrap.append(body);
    paintText(body);

    /* v5.88: если .m4b уже играет, текст тихо привязывается к нему. */
    ensureAudioPairing(book);
    const bgAudio = activeAudioBook();
    if (bgAudio && playerAudio) {
      wrap.classList.add("has-mini-player");
      const mini = el("div", { class: "rur-mini-player" + (prefs.miniCollapsed ? " is-collapsed" : ""), "data-testid": "rur-mini-player", role: "region", "aria-label": "Фоновое воспроизведение аудиокниги" });
      const infoBtn = el("button", { type: "button", class: "rur-mini-info", "aria-label": "Открыть полный аудиоплеер" });
      const titleSpan = el("span", { class: "rur-mini-title" });
      const timeSpan = el("span", { class: "rur-mini-time" });
      infoBtn.append(titleSpan, timeSpan);
      infoBtn.addEventListener("click", () => {
        if (!isAudioRuBook(book)) {
          lastTextBook = book;
          lastTextChapterIndex = chapterIndex;
          savePosition(true);
        }
        book = bgAudio;
        chapterIndex = audioChapterIndex;
        view = "listen";
        prefs = writePrefs({ mode: "listen" });
        paint();
      });
      const rwBtn = el("button", { type: "button", class: "rur-btn rur-mini-btn", text: "−15", "aria-label": "Назад 15 секунд" });
      const playBtn = el("button", { type: "button", class: "rur-mini-play", "data-testid": "rur-mini-play", "aria-label": playing ? "Пауза" : "Слушать" });
      const fwBtn = el("button", { type: "button", class: "rur-btn rur-mini-btn", text: "+15", "aria-label": "Вперёд 15 секунд" });
      const miniGlyph = isPlaying => {
        const node = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        node.setAttribute("viewBox", "0 0 24 24");
        node.setAttribute("width", "18");
        node.setAttribute("height", "18");
        node.setAttribute("aria-hidden", "true");
        if (isPlaying) {
          for (const x of [7.5, 13.5]) {
            const bar = document.createElementNS("http://www.w3.org/2000/svg", "rect");
            bar.setAttribute("x", String(x)); bar.setAttribute("y", "5");
            bar.setAttribute("width", "3"); bar.setAttribute("height", "14");
            bar.setAttribute("rx", "1"); bar.setAttribute("fill", "currentColor");
            node.append(bar);
          }
        } else {
          const tri = document.createElementNS("http://www.w3.org/2000/svg", "path");
          tri.setAttribute("d", "M8 5.2v13.6c0 .9 1 1.4 1.7.9l10-6.8a1 1 0 0 0 0-1.7l-10-6.8c-.7-.5-1.7 0-1.7.8Z");
          tri.setAttribute("fill", "currentColor");
          node.append(tri);
        }
        return node;
      };
      const paintMini = () => {
        const ch = audioChapter();
        titleSpan.textContent = prettyRuTitle(ch.title || bgAudio.title);
        const range = currentRange();
        const pos = positionInChapter();
        const time = range.duration > 0 ? `${formatTime(pos)} / ${formatTime(range.duration)}` : formatTime(pos);
        const rate = (Number(prefs.rate) || 1).toFixed(2).replace(/0$/, "") + "×";
        /* v5.88: «Гл. 3 · 04:12 / 18:40 · 1.0×» и тихая метка активной синхронизации. */
        timeSpan.textContent = mini.classList.contains("is-collapsed")
          ? time
          : chapterShortLabel(ch.title, audioChapterIndex) + " · " + time + " · " + rate;
        timeSpan.dataset.sync = prefs.audioChapterSync === true && book && !isAudioRuBook(book) ? "on" : "off";
        playBtn.replaceChildren(miniGlyph(playing));
        playBtn.setAttribute("aria-label", playing ? "Пауза" : "Слушать");
        playBtn.dataset.playing = String(playing);
      };
      /* v5.88: 44×44 — свернуть мини-плеер в компактную пилюлю у правого края. */
      const collapseBtn = el("button", {
        type: "button", class: "rur-btn rur-mini-collapse", "data-testid": "rur-mini-collapse",
        "aria-expanded": String(!prefs.miniCollapsed),
        "aria-label": prefs.miniCollapsed ? "Развернуть мини-плеер" : "Свернуть мини-плеер",
        text: prefs.miniCollapsed ? "▴" : "▾"
      });
      collapseBtn.addEventListener("click", () => {
        const collapsed = !mini.classList.contains("is-collapsed");
        mini.classList.toggle("is-collapsed", collapsed);
        collapseBtn.setAttribute("aria-expanded", String(!collapsed));
        collapseBtn.setAttribute("aria-label", collapsed ? "Развернуть мини-плеер" : "Свернуть мини-плеер");
        collapseBtn.textContent = collapsed ? "▴" : "▾";
        prefs = writePrefs({ miniCollapsed: collapsed });
        paintMini();
      });
      rwBtn.addEventListener("click", () => seekTo(positionInChapter() - 15));
      playBtn.addEventListener("click", () => setPlaying(!playing));
      fwBtn.addEventListener("click", () => seekTo(positionInChapter() + 15));
      const ctrls = el("div", { class: "rur-mini-controls" }, rwBtn, playBtn, fwBtn);
      mini.append(infoBtn, ctrls, collapseBtn);
      wrap.append(mini);
      playerTick = paintMini;
      paintMini();
    } else {
      playerTick = null;
      /* v5.88: тихий вход в аудио прямо из режима чтения — без ухода из текста. */
      const attachTarget = linkedAudioBookFor(book) || shelf.find(isAudioRuBook) || null;
      if (attachTarget && !isAudioRuBook(book)) {
        const listened = readPlaybackProgress(attachTarget.id);
        const resumed = listened && (Number(listened.chapterIndex) > 0 || Number(listened.positionSec) > 0);
        const attachLabel = resumed ? "Продолжить аудио" : "Слушать .m4b";
        const attach = el("button", {
          type: "button", class: "rur-btn rur-attach-audio", "data-testid": "rur-attach-audio",
          text: attachLabel, "aria-label": attachLabel + ": " + (prettyRuTitle(attachTarget.title) || "аудиокнига")
        });
        attach.addEventListener("click", () => { void startLinkedAudio(attachTarget); });
        wrap.append(attach);
      }
    }
    return wrap;
  }

  /* v5.88: запуск связанного .m4b из режима чтения — текст остаётся открытым. */
  async function startLinkedAudio(target) {
    if (!target || !isAudioRuBook(target)) { notify("Аудиокнига не найдена на полке."); return; }
    if (book && !isAudioRuBook(book)) {
      book.linkedAudioBookId = String(target.id);
      if (book.chapterSyncOffset == null) book.chapterSyncOffset = suggestChapterOffset(book.chapters, target.chapters);
      writeShelf(shelf);
    }
    audioBook = target;
    const saved = readPlaybackProgress(target.id);
    const synced = computeSyncedAudioChapter(chapterIndex, chapterSyncOffsetFor(book), target.chapters?.length || 0);
    audioChapterIndex = synced >= 0
      ? synced
      : (saved && saved.chapterIndex < (target.chapters?.length || 0) ? saved.chapterIndex : 0);
    pendingResumeSec = synced >= 0 ? 0 : (saved && saved.positionSec > 0 ? saved.positionSec : null);
    playing = false;
    const audio = await loadChapterAudio();
    if (audio) { try { await audio.play(); } catch { notify("Аудио не воспроизвелось."); } }
    if (root.isConnected) {
      paint();
      /* v5.92: только что включили звук — мини-плеер должен быть на виду. */
      setChromeHidden(false);
    }
  }

  function selectedText() {
    try { return String(window.getSelection?.()?.toString() || "").trim(); } catch { return ""; }
  }

  /* Цитата для компаньона — только из текста книги. */
  function selectedBookText() {
    const text = selectedText();
    if (!text) return "";
    const anchor = window.getSelection?.()?.anchorNode;
    const body = root.querySelector("#rur-text-body");
    return body && anchor && body.contains(anchor) ? text.slice(0, 500) : "";
  }

  function paintText(target) {
    const body = target || root.querySelector("#rur-text-body");
    if (!body) return;
    body.replaceChildren();
    const paragraphs = splitRuParagraphs(chapter().text);
    const needle = searchTerm.trim().toLowerCase();
    if (needle) {
      const found = paragraphs.filter(part => part.toLowerCase().includes(needle));
      if (!found.length) body.append(el("p", { class: "rur-muted", text: "В этой главе ничего не найдено." }));
      for (const part of found) body.append(el("p", { class: "rur-para is-hit" }, highlight(part, needle)));
      return;
    }
    for (const part of paragraphs) body.append(el("p", { class: "rur-para", text: part }));
  }

  function highlight(text, needle) {
    const frag = document.createDocumentFragment();
    const lower = text.toLowerCase();
    let index = 0;
    let at = lower.indexOf(needle);
    while (at >= 0) {
      if (at > index) frag.append(document.createTextNode(text.slice(index, at)));
      frag.append(el("mark", { class: "rur-hit", text: text.slice(at, at + needle.length) }));
      index = at + needle.length;
      at = lower.indexOf(needle, index);
    }
    if (index < text.length) frag.append(document.createTextNode(text.slice(index)));
    return frag;
  }

  function listenView() {
    if (isAudioRuBook(book)) {
      audioBook = book;
      audioChapterIndex = chapterIndex;
    }
    const wrap = el("div", { class: "rur-listen", "data-testid": "rur-listen" });
    const card = el("section", { class: "rur-player" });
    const current = chapter();
    card.append(
      el("p", { class: "rur-player-kicker", text: "Слушать · " + prettyRuTitle(book.title) }),
      el("h2", { class: "rur-player-chapter", text: prettyRuTitle(current.title) }),
      el("p", { class: "rur-player-author", text: prettyRuTitle(book.author) })
    );

    const hasAudio = Boolean(current.audio);
    if (hasAudio) void loadChapterAudio();

    const progress = el("p", { class: "rur-muted", "data-testid": "rur-progress", text: hasAudio ? "Загрузка аудио…" : "Текстовая озвучка через речь устройства." });
    const seekBar = el("input", { type: "range", class: "rur-seek", min: "0", max: "1000", value: "0", "aria-label": "Позиция в главе", "data-testid": "rur-seek" });
    seekBar.addEventListener("input", () => {
      if (!playerAudio) return;
      const range = currentRange();
      if (!range.duration) return;
      seekTo((Number(seekBar.value) / 1000) * range.duration);
    });

    const controls = el("div", { class: "rur-player-controls" });
    const rewind = el("button", { type: "button", class: "rur-btn", "data-testid": "rur-rewind", text: "−15 с", "aria-label": "Назад 15 секунд" });
    const playGlyph = isPlaying => {
      const node = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      node.setAttribute("viewBox", "0 0 24 24");
      node.setAttribute("width", "22");
      node.setAttribute("height", "22");
      node.setAttribute("aria-hidden", "true");
      node.setAttribute("focusable", "false");
      node.setAttribute("class", "rur-play-glyph");
      if (isPlaying) {
        for (const x of [7.5, 13.5]) {
          const bar = document.createElementNS("http://www.w3.org/2000/svg", "rect");
          bar.setAttribute("x", String(x)); bar.setAttribute("y", "5");
          bar.setAttribute("width", "3"); bar.setAttribute("height", "14");
          bar.setAttribute("rx", "1"); bar.setAttribute("fill", "currentColor");
          node.append(bar);
        }
      } else {
        const tri = document.createElementNS("http://www.w3.org/2000/svg", "path");
        tri.setAttribute("d", "M8 5.2v13.6c0 .9 1 1.4 1.7.9l10-6.8a1 1 0 0 0 0-1.7l-10-6.8c-.7-.5-1.7 0-1.7.8Z");
        tri.setAttribute("fill", "currentColor");
        node.append(tri);
      }
      return node;
    };
    const paintPlay = () => {
      play.replaceChildren(playGlyph(playing));
      play.setAttribute("aria-label", playing ? "Пауза" : "Слушать");
      play.dataset.playing = String(playing);
    };
    const play = el("button", { type: "button", class: "rur-play", "data-testid": "rur-play", "aria-label": playing ? "Пауза" : "Слушать" });
    paintPlay();
    const forward = el("button", { type: "button", class: "rur-btn", "data-testid": "rur-forward", text: "+15 с", "aria-label": "Вперёд 15 секунд" });
    const prevChapter = el("button", { type: "button", class: "rur-btn rur-step", "data-testid": "rur-prev", "aria-label": "Предыдущая глава" }); { const arrow = createUiArrowSvg("left", 18); if (arrow) prevChapter.append(arrow); }
    const nextChapter = el("button", { type: "button", class: "rur-btn rur-step", "data-testid": "rur-next", "aria-label": "Следующая глава" }); { const arrow = createUiArrowSvg("right", 18); if (arrow) nextChapter.append(arrow); }
    prevChapter.disabled = chapterIndex <= 0;
    nextChapter.disabled = chapterIndex >= (book.chapters?.length || 1) - 1;

    /* Тик обновляет только текст и ползунок: вся карточка не перерисовывается,
       поэтому <audio> не пересоздаётся и позиция не теряется. */
    const paintProgress = () => {
      if (!playerAudio) return;
      const range = currentRange();
      const position = positionInChapter();
      progress.textContent = range.duration > 0
        ? `${formatTime(position)} / ${formatTime(range.duration)} · ${prettyRuTitle(chapter().title)}`
        : `Позиция ${formatTime(position)} · ${prettyRuTitle(chapter().title)}`;
      if (range.duration > 0 && document.activeElement !== seekBar) {
        seekBar.value = String(Math.round((position / range.duration) * 1000));
      }
      paintSleepBadge();
    };
    playerTick = () => { paintProgress(); paintPlay(); };

    play.addEventListener("click", () => setPlaying(!playing));
    rewind.addEventListener("click", () => seekTo(positionInChapter() - 15));
    forward.addEventListener("click", () => seekTo(positionInChapter() + 15));
    prevChapter.addEventListener("click", () => stepAudioChapter(-1));
    nextChapter.addEventListener("click", () => stepAudioChapter(1));
    controls.append(prevChapter, rewind, play, forward, nextChapter);
    card.append(controls, seekBar, progress);

    /* v5.4: скорость и таймер сна — одна компактная строка из двух <select>. */
    const selects = el("div", { class: "rur-selects" });
    const rateField = el("div", { class: "rur-select-field rur-rate-field" });
    rateField.append(el("span", { class: "rur-select-label", text: "Скорость" }));
    const rateRow = el("div", { class: "rur-rate-row" });
    const rateSlider = el("input", { type: "range", class: "rur-rate-slider", min: String(RU_RATE_MIN), max: String(RU_RATE_MAX), step: String(RU_RATE_STEP), "data-testid": "rur-rate-slider", "aria-label": "Скорость воспроизведения" });
    const rateBadge = el("button", { type: "button", class: "rur-rate-badge", "data-testid": "rur-rate-badge", "aria-label": "Сбросить скорость до 1.00×" });
    const rateMinus = el("button", { type: "button", class: "rur-rate-step", text: "−", "aria-label": "Медленнее на 0.05×" });
    const ratePlus = el("button", { type: "button", class: "rur-rate-step", text: "+", "aria-label": "Быстрее на 0.05×" });
    const applyRate = value => {
      const rate = clampRuRate(value);
      rateSlider.value = rate.toFixed(2);
      rateBadge.textContent = rate.toFixed(2) + "×";
      prefs = writePrefs({ rate });
      if (playerAudio) playerAudio.playbackRate = rate;
    };
    rateSlider.value = clampRuRate(prefs.rate).toFixed(2);
    rateBadge.textContent = clampRuRate(prefs.rate).toFixed(2) + "×";
    rateSlider.addEventListener("input", () => applyRate(Number(rateSlider.value)));
    rateBadge.addEventListener("click", () => applyRate(1));
    rateMinus.addEventListener("click", () => applyRate(Number(rateSlider.value) - RU_RATE_STEP));
    ratePlus.addEventListener("click", () => applyRate(Number(rateSlider.value) + RU_RATE_STEP));
    rateRow.append(rateMinus, rateSlider, ratePlus, rateBadge);
    rateField.append(rateRow);

    const sleepField = el("label", { class: "rur-select-field" });
    sleepField.append(el("span", { class: "rur-select-label", text: "Таймер сна" }));
    const sleepSelect = el("select", { class: "rur-select", "data-testid": "rur-sleep-select", "aria-label": "Таймер сна" });
    for (const option of RU_SLEEP_OPTIONS) {
      const node = el("option", { value: String(option.value), text: option.label });
      if (Number(prefs.sleepMinutes) === option.value) node.selected = true;
      sleepSelect.append(node);
    }
    const sleepBadge = el("span", { class: "rur-sleep-badge", "data-testid": "rur-sleep-badge", hidden: true });
    sleepSelect.addEventListener("change", () => {
      const value = Number(sleepSelect.value) || 0;
      prefs = writePrefs({ sleepMinutes: value });
      startSleep(value);
      paintSleepBadge();
      if (value === 0) notify("Таймер сна выключен.");
      else if (value === -1) notify("Таймер сна: до конца главы.");
      else notify(`Таймер сна: ${sleepSelect.options[sleepSelect.selectedIndex]?.text || value + " мин"}.`);
    });
    sleepField.append(sleepSelect, sleepBadge);
    selects.append(rateField, sleepField);
    card.append(selects);

    function paintSleepBadge() {
      const value = Number(prefs.sleepMinutes) || 0;
      if (!value) { sleepBadge.hidden = true; sleepBadge.textContent = ""; return; }
      sleepBadge.hidden = false;
      if (value === -1) {
        const range = currentRange();
        const left = Math.max(0, range.duration - positionInChapter());
        sleepBadge.textContent = range.duration > 0 ? "до конца главы · " + formatTime(left) : "до конца главы";
        return;
      }
      if (sleepUntil > 0) {
        const left = Math.max(0, Math.round((sleepUntil - Date.now()) / 1000));
        sleepBadge.textContent = "осталось " + formatTime(left);
        return;
      }
      sleepBadge.textContent = value + " мин";
    }

    const bookmarkBtn = el("button", { type: "button", class: "rur-btn", "data-testid": "rur-bookmark-time", text: "🔖 Закладка по времени", "aria-label": "Сохранить закладку по времени" });
    bookmarkBtn.addEventListener("click", () => {
      const at = positionInChapter();
      marks = marks.filter(item => !(item.bookId === book.id && item.chapterIndex === chapterIndex && Math.abs(item.atSec - at) < 2));
      marks.unshift({ id: "bm-" + Date.now().toString(36), bookId: book.id, chapterIndex, atSec: at, title: chapter().title, createdAt: Date.now() });
      marks = normalizeBookmarkList(marks).slice(0, 300);
      writeJson(RU_BOOKMARKS_LS, marks);
      paint();
      notify("Закладка сохранена: " + formatTime(at));
    });
    card.append(bookmarkBtn);

    /* Список закладок с переходом по нажатию: раньше закладку можно было только создать. */
    const ownMarks = marks.filter(item => item.bookId === book.id);
    const bookmarkList = el("div", { class: "rur-bookmarks", "data-testid": "rur-bookmark-list" });
    bookmarkList.append(el("p", { class: "rur-rate-label", text: ownMarks.length ? "Закладки: " + ownMarks.length : "Закладок пока нет" }));
    for (const mark of ownMarks) {
      const row = el("button", { type: "button", class: "rur-chip", "data-testid": "rur-bookmark-item", text: `${mark.title || "Глава"} · ${formatTime(mark.atSec)}` });
      row.addEventListener("click", () => {
        if (mark.chapterIndex !== chapterIndex) {
          savePosition(true);
          releasePlayer();
          chapterIndex = Math.min(mark.chapterIndex, (book.chapters?.length || 1) - 1);
          if (isAudioRuBook(book)) { audioBook = book; audioChapterIndex = chapterIndex; }
          pendingResumeSec = mark.atSec;
          paint();
          return;
        }
        seekTo(mark.atSec);
        notify("Перешли к закладке: " + formatTime(mark.atSec));
      });
      bookmarkList.append(row);
    }
    card.append(bookmarkList);

    wrap.append(card);
    if (!hasAudio) wrap.append(el("p", { class: "rur-muted", text: "Текст читается речью устройства." }));
    paintSleepBadge();
    if (playerAudio) paintProgress();
    return wrap;
  }

  async function importAudioFiles(files, dialog, options = {}) {
    const list = Array.from(files || []).filter(file => /\.(mp3|m4b|audio)$/i.test(file.name) || /^audio\//i.test(file.type));
    if (!list.length) { notify("Выберите аудиофайлы .mp3 или .m4b."); return; }
    list.sort((a, b) => a.name.localeCompare(b.name, "ru"));
    const fingerprint = options.fingerprint || await fingerprintFiles(list);
    const matched = shelfBookByFingerprint(fingerprint);
    const bookId = matched ? String(matched.id) : "ru-" + Date.now().toString(36);
    const chapters = [];
    let saved = 0;
    let embedded = false;
    for (let index = 0; index < list.length; index++) {
      const file = list[index];
      const stored = await saveRuBookFile(bookId, file.name, file);
      if (!stored) {
        /* v5.13 (I-16): без файла в OPFS аудиокнига не добавляется. */
        void deleteRuBookFiles(bookId).catch(() => {});
        notify(`Не удалось сохранить «${file.name}» в OPFS — книга не добавлена.`);
        return;
      }
      saved += 1;
      const parsed = list.length === 1 && /\.m4b$/i.test(file.name)
        ? await parseM4bChaptersFromFile(file)
        : [];
      if (parsed.length >= 2) {
        embedded = true;
        parsed.forEach((part, partIndex) => {
          chapters.push({
            id: `${bookId}-ch-${partIndex + 1}`,
            title: String(part.title || `Глава ${partIndex + 1}`).slice(0, 90),
            text: "",
            audio: file.name,
            startSec: part.startSec,
            endSec: part.endSec
          });
        });
      } else {
        chapters.push({
          id: `${bookId}-ch-${index + 1}`,
          title: prettyRuTitle(file.name).slice(0, 90) || `Глава ${index + 1}`,
          text: "",
          audio: file.name
        });
      }
    }
    let audioCover = "";
    const m4bFile = list.find(file => /\.m4b$/i.test(file.name)) || list[0];
    if (m4bFile && /\.(m4b|mp4)$/i.test(m4bFile.name)) {
      const bytes = await extractM4bCover(m4bFile);
      if (bytes && bytes.length) audioCover = await coverThumbDataUrl(new Blob([bytes], { type: "image/jpeg" }));
    }
    const imported = {
      id: bookId,
      fingerprint,
      title: prettyRuTitle(list[0].name.split(" - ")[0] || "Аудиокнига").slice(0, 90),
      author: "Аудиокнига",
      genre: "fiction",
      cover: audioCover,
      chapters,
      embeddedChecked: true,
      embeddedChapters: embedded
    };
    const applied = applyImportedBook(shelf, imported);
    if (!applied.ok) { notify("Не удалось сохранить Полку RU — книга не добавлена."); return; }
    releasePlayer();
    playing = false;
    shelf = applied.shelf;
    audioBook = imported;
    audioChapterIndex = 0;
    book = imported;
    chapterIndex = 0;
    view = "listen";
    dialog?.close();
    paint();
    notify(saved ? `Аудиокнига добавлена: ${saved} файл(ов) в ru_books/.` : "Файлы не удалось сохранить в OPFS — аудио будет недоступно после перезагрузки.");
  }

  async function importZipBook(file, dialog) {
    try {
      /* v4.4 (P0-1): проверяем размер ДО arrayBuffer(): архив на гигабайт вешал вкладку. */
      if (zipTooLarge(file.size)) {
        notify(`Архив больше ${Math.round(RU_MAX_ZIP_BYTES / (1024 * 1024))} МБ — распакуйте его и импортируйте главы по отдельности.`);
        return;
      }
      const buffer = await file.arrayBuffer();
      const { entries } = await readZipDirectory(buffer);
      const fingerprint = await fingerprintFile(file);
      const audioEntries = entries.filter(entry => /\.(mp3|m4b)$/i.test(entry.name) && !/__MACOSX/i.test(entry.name));
      if (audioEntries.length) {
        const matched = shelfBookByFingerprint(fingerprint);
        const bookId = matched ? String(matched.id) : "ru-" + Date.now().toString(36);
        const chapters = [];
        let embeddedZip = false;
        for (let index = 0; index < audioEntries.length; index++) {
          const entry = audioEntries[index];
          const blob = await extractZipEntry(buffer, entry);
          const base = entry.name.split("/").pop() || `Глава ${index + 1}`;
          /* v5.13 (I-16): элемент архива обязан лечь в OPFS, иначе книга не добавляется. */
          if (!blob) { notify(`Не удалось распаковать «${base}» — книга не добавлена.`); return; }
          const stored = await saveRuBookFile(bookId, base, blob);
          if (!stored) {
            void deleteRuBookFiles(bookId).catch(() => {});
            notify(`Не удалось сохранить «${base}» в OPFS — книга не добавлена.`);
            return;
          }
          const parsed = audioEntries.length === 1 && blob && /\.m4b$/i.test(base)
            ? await parseM4bChaptersFromFile(blob)
            : [];
          if (parsed.length >= 2) {
            embeddedZip = true;
            parsed.forEach((part, partIndex) => {
              chapters.push({
                id: `${bookId}-ch-${partIndex + 1}`,
                title: String(part.title || `Глава ${partIndex + 1}`).slice(0, 90),
                text: "",
                audio: base,
                startSec: part.startSec,
                endSec: part.endSec
              });
            });
          } else {
            chapters.push({ id: `${bookId}-ch-${index + 1}`, title: prettyRuTitle(base).slice(0, 90), text: "", audio: base });
          }
        }
        let zipCover = "";
        const coverBlob = await extractZipCover(buffer);
        if (coverBlob) zipCover = await coverThumbDataUrl(coverBlob);
        const imported = {
          id: bookId,
          fingerprint,
          title: prettyRuTitle(file.name).slice(0, 90),
          author: "Аудиокнига",
          genre: "fiction",
          cover: zipCover,
          chapters,
          embeddedChecked: true,
          embeddedChapters: embeddedZip
        };
        const applied = applyImportedBook(shelf, imported);
        if (!applied.ok) { notify("Не удалось сохранить Полку RU — книга не добавлена."); return; }
        releasePlayer();
        playing = false;
        shelf = applied.shelf;
        audioBook = imported;
        audioChapterIndex = 0;
        book = imported;
        chapterIndex = 0;
        view = "listen";
        dialog?.close();
        paint();
        notify(`Аудиокнига из архива: ${chapters.length} глав(ы).`);
        return;
      }
      const textEntry = entries.find(entry => /\.(fb2|txt)$/i.test(entry.name) && !/__MACOSX/i.test(entry.name));
      if (!textEntry) { notify("В архиве нет ни аудио .mp3/.m4b, ни текста .fb2/.txt."); return; }
      const blob = await extractZipEntry(buffer, textEntry);
      if (!blob) { notify("Не удалось распаковать архив."); return; }
      if (textTooLarge(blob.size)) { notify(`Текст в архиве больше ${Math.round(RU_MAX_TEXT_BYTES / (1024 * 1024))} МБ — не открыт.`); return; }
      const pseudo = { name: textEntry.name.split("/").pop(), size: blob.size, text: () => blob.text() };
      await importTextBook(pseudo, dialog, { fingerprint });
    } catch (error) {
      notify("Архив не разобран: " + (error?.message || "ошибка"));
    }
  }

  function emptyShelfView() {
    const wrap = el("div", { class: "rur-empty", "data-testid": "rur-empty" });
    wrap.append(
      el("h1", { class: "rur-empty-title", text: "Полка RU пуста" }),
      el("p", { class: "rur-empty-text", text: "Добавьте книгу .fb2, .txt или аудио .mp3/.m4b — всё останется на устройстве." }),
      (() => {
        const btn = el("button", { type: "button", class: "rur-btn rur-empty-import", text: "＋ Импорт книги", "data-testid": "rur-empty-import" });
        btn.addEventListener("click", () => openShelf());
        return btn;
      })()
    );
    return wrap;
  }

  /* v4.8: удаление книги со всеми следами — IDB, OPFS, прогресс, закладки, цитаты. */
  async function deleteBook(bookId, { skipConfirm = false } = {}) {
    const plan = planRuBookDeletion(shelf, bookId);
    if (!plan.removed) return false;
    if (!skipConfirm) {
      const ok = await confirmBookDeletion(plan.removed);
      if (!ok) return false;
    }
    shelf = plan.shelf;
    writeShelf(shelf);
    void idbDelete("chapters", plan.removed.id).catch(() => {});
    void idbDelete("shelf", plan.removed.id).catch(() => {});
    void idbDelete("bookmarks", plan.removed.id).catch(() => {});
    try {
      const store = readJson(RU_PROGRESS_LS, {});
      if (store && typeof store === "object" && Object.hasOwn(store, plan.removed.id)) {
        const next = { ...store };
        delete next[plan.removed.id];
        writeJson(RU_PROGRESS_LS, next);
      }
    } catch { /* прогресс перезапишется */ }
    try { marks = normalizeBookmarkList(marks.filter(item => String(item.bookId) !== String(plan.removed.id))); writeJson(RU_BOOKMARKS_LS, marks); } catch { /* закладки не критичны */ }
    try {
      const quotes = readJson(RU_QUOTES_LS, []);
      if (Array.isArray(quotes)) writeJson(RU_QUOTES_LS, quotes.filter(item => String(item?.bookId || "") !== String(plan.removed.id)));
    } catch { /* цитаты не критичны */ }
    void deleteRuBookFiles(plan.removed.id).catch(() => {});
    if (String(audioBook?.id || "") === String(plan.removed.id)) {
      releasePlayer();
      audioBook = null;
      audioChapterIndex = 0;
      playing = false;
    }
    if (String(lastTextBook?.id || "") === String(plan.removed.id)) {
      lastTextBook = null;
      lastTextChapterIndex = 0;
    }
    if (String(book?.id || "") === String(plan.removed.id)) {
      const nextBook = plan.nextBookId ? shelf.find(item => String(item.id) === plan.nextBookId) || null : null;
      book = nextBook;
      chapterIndex = 0;
      pendingResumeSec = null;
      view = nextBook && isAudioRuBook(nextBook) ? "listen" : "read";
    }
    paint();
    notify(plan.empty ? "Книга удалена. Полка пуста." : "Книга удалена с устройства.");
    return true;
  }

  function confirmBookDeletion(target) {
    return new Promise(resolve => {
      const dialog = el("dialog", { class: "rur-dialog rur-confirm", "aria-label": "Удалить книгу" });
      const text = el("p", { class: "rur-confirm-text", text: `Удалить книгу „${target.title || "Без названия"}“ с устройства?` });
      const actions = el("div", { class: "rur-confirm-actions" });
      const yes = el("button", { type: "button", class: "rur-btn rur-danger", text: "Удалить", "data-testid": "rur-delete-confirm" });
      const no = el("button", { type: "button", class: "rur-btn", text: "Отмена", "data-testid": "rur-delete-cancel" });
      const done = value => { try { dialog.close(); } catch { /* уже закрыт */ } dialog.remove(); resolve(value); };
      yes.addEventListener("click", () => done(true));
      no.addEventListener("click", () => done(false));
      dialog.addEventListener("cancel", event => { event.preventDefault(); done(false); });
      actions.append(yes, no);
      dialog.append(text, actions);
      document.body.append(dialog);
      dialog.showModal();
    });
  }

  function paint() {
    applyPrefs();
    /* v5.92: смена режима, книги или главы всегда возвращает панели. */
    const key = `${view}:${book?.id || ""}:${chapterIndex}`;
    if (key !== chromeKey) { chromeKey = key; chromeHidden = false; }
    if (!book) { setChromeHidden(false); root.replaceChildren(emptyShelfView()); return; }
    root.replaceChildren(header(), view === "listen" ? listenView() : readView());
    setChromeHidden(chromeHidden);
  }

  function openToc() {
    const dialog = el("dialog", { class: "rur-dialog", "aria-label": "Оглавление" });
    const head = el("div", { class: "rur-dialog-head" });
    const close = el("button", { type: "button", text: "Закрыть" });
    close.addEventListener("click", () => dialog.close());
    head.append(el("h2", { text: "Оглавление" }), close);
    const shelfBtn = el("button", { type: "button", class: "rur-shelf-btn", "data-testid": "rur-shelf", text: "📚 Полка книг (сменить книгу)" });
    shelfBtn.addEventListener("click", () => { dialog.close(); openShelf(); });
    const list = el("div", { class: "rur-toc-list" });
    book.chapters.forEach((item, index) => {
      const btn = el("button", { type: "button", class: "rur-toc-item" });
      if (index === chapterIndex) btn.classList.add("is-active");
      btn.append(el("span", { class: "rur-toc-num", text: String(index + 1) }), el("span", { class: "rur-toc-title", text: prettyRuTitle(item.title) }));
      btn.addEventListener("click", () => {
        savePosition(true); if (isAudioRuBook(book)) { releasePlayer(); audioBook = book; audioChapterIndex = index; playing = false; } else { lastTextBook = book; lastTextChapterIndex = index; }
        chapterIndex = index; pendingResumeSec = 0;
        /* v5.43 (AUDIT-W3): переход по оглавлению сразу фиксирует главу. */
        writePlaybackProgress(book.id, chapterIndex, 0);
        /* v5.88: выбор главы в оглавлении тоже ведёт .m4b (computeSyncedAudioChapter). */
        if (!isAudioRuBook(book) && view === "read") followTextChapterInAudio();
        dialog.close(); paint();
      });
      list.append(btn);
    });
    dialog.append(head, shelfBtn, list);
    document.body.append(dialog);
    dialog.addEventListener("close", () => dialog.remove());
    dialog.showModal();
  }

  function openShelf() {
    const dialog = el("dialog", { class: "rur-dialog", "aria-label": "Полка книг RU" });
    const head = el("div", { class: "rur-dialog-head" });
    const close = el("button", { type: "button", text: "Закрыть" });
    close.addEventListener("click", () => dialog.close());
    head.append(el("h2", { text: "Полка книг RU" }), close);
    let shelfMode = view === "listen" ? "audio" : "text";
    const modeSwitch = el("div", { class: "rur-shelf-modes", role: "tablist", "aria-label": "Тексты или аудио" });
    const list = el("div", { class: "rur-shelf-list", "data-testid": "rur-shelf-list" });
    /* v5.30: шесть детерминированных «тканевых» палитр для книг без обложки. */
    const RU_CLOTH_PALETTES = [
      { id: "terracotta", tint: { r: 165, g: 92, b: 69 } },
      { id: "forest-sage", tint: { r: 95, g: 122, b: 99 } },
      { id: "slate-indigo", tint: { r: 88, g: 104, b: 135 } },
      { id: "warm-ochre", tint: { r: 169, g: 128, b: 63 } },
      { id: "plum", tint: { r: 124, g: 85, b: 112 } },
      { id: "deep-teal", tint: { r: 63, g: 116, b: 114 } }
    ];
    const clothFor = seed => {
      const text = String(seed || "ru-book");
      let hash = 2166136261;
      for (let index = 0; index < text.length; index++) {
        hash ^= text.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
      }
      return RU_CLOTH_PALETTES[(hash >>> 0) % RU_CLOTH_PALETTES.length];
    };
    const paintShelfList = () => {
      list.replaceChildren();
      for (const button of modeSwitch.children) {
        const active = button.dataset.mode === shelfMode;
        button.classList.toggle("is-active", active);
        button.setAttribute("aria-selected", String(active));
      }
      const items = shelf.filter(item => isAudioRuBook(item) === (shelfMode === "audio"));
      if (!items.length) {
        list.append(el("p", { class: "rur-shelf-empty", text: shelfMode === "audio" ? "Аудиокниг пока нет — добавьте .mp3 или .m4b." : "Текстов пока нет — добавьте .fb2, .epub или .txt." }));
        return;
      }
      /* v5.29: последняя читаемая RU-книга получает герой-рамку, как EN «Продолжить». */
      const progressById = new Map();
      let ruHeroId = "";
      let ruHeroAt = -1;
      for (const entry of items) {
        let saved = null;
        try { saved = readPlaybackProgress(entry.id); } catch { saved = null; }
        progressById.set(String(entry.id), saved);
        const at = Number(saved?.updatedAt || 0);
        if (at > ruHeroAt) { ruHeroAt = at; ruHeroId = String(entry.id); }
      }
      if (ruHeroAt <= 0) {
        const activeId = String(book?.id || "");
        const activeSaved = progressById.get(activeId);
        ruHeroId = activeSaved && (Number(activeSaved.chapterIndex) > 0 || Number(activeSaved.positionSec) > 0) ? activeId : "";
      }
      for (const item of items) {
        const row = el("div", { class: "rur-shelf-row", "data-book": String(item.id) });
        const card = el("button", { type: "button", class: "rur-shelf-item" });
        const displayTitle = prettyRuTitle(item.title) || "Без названия";
        if (String(item.id) === String(book?.id)) card.classList.add("is-active");
        const isRuHero = Boolean(ruHeroId) && String(item.id) === ruHeroId;
        if (isRuHero) { row.classList.add("is-hero"); row.dataset.hero = "1"; }
        const tintSeed = String(item.id || item.title || "");
        const cloth = clothFor(tintSeed);
        const coverWrap = el("span", { class: "rur-cover" });
        let coverImg = null;
        if (item.cover) {
          coverImg = el("img", { class: "rur-cover-img", src: item.cover, alt: "Обложка: " + displayTitle, loading: "lazy" });
          coverWrap.append(coverImg);
        } else {
          const fallback = el("span", { class: "rur-cover-fallback", "data-cloth": cloth.id });
          fallback.append(
            el("span", { class: "rur-cover-ornament", "aria-hidden": "true", text: "❖" }),
            el("span", { class: "rur-cover-title", text: displayTitle }),
            el("span", { class: "rur-cover-author", text: prettyRuTitle(item.author) })
          );
          coverWrap.append(fallback);
        }
        const progress = progressById.get(String(item.id)) || null;
        const percent = progress && item.chapters.length
          ? Math.min(100, Math.round(((Number(progress.chapterIndex) || 0) / item.chapters.length) * 100))
          : 0;
        const meta = el("span", { class: "rur-shelf-meta" },
          el("span", { class: "rur-shelf-category", text: genreLabel(item.genre) }),
          el("span", { class: "rur-shelf-count", text: item.chapters.length + " гл." })
        );
        const body = el("span", { class: "rur-shelf-body" },
          el("strong", { class: "rur-shelf-title", text: displayTitle }),
          el("span", { class: "rur-shelf-author", text: prettyRuTitle(item.author) }),
          meta
        );
        if (percent > 0) {
          const bar = el("span", { class: "rur-shelf-progress", "aria-label": "Прогресс: " + percent + "%" });
          const fill = el("i", { style: { width: percent + "%" } });
          bar.append(fill);
          body.append(bar);
        }
        if (isRuHero) {
          const heroLabel = el("span", { class: "rur-shelf-hero-label", text: "ПРОДОЛЖИТЬ" });
          heroLabel.setAttribute("data-testid", "rur-shelf-hero");
          body.prepend(heroLabel);
        }
        /* v5.29: дымка цвета обложки на каждой RU-карточке; без обложки — тихий детерминированный тон. */
        const fog = el("span", { class: "rur-shelf-fog", "aria-hidden": "true" });
        card.append(fog, coverWrap, body);
        if (!coverImg) card.dataset.cloth = cloth.id;
        /* v5.30: синхронный оттенок — дымка видна в первом же кадре. */
        applyCoverTint(card, coverImg ? coverTintFallback(tintSeed) : cloth.tint);
        if (coverImg) {
          applyCoverEcho(card, item.cover);
          extractCoverTintFromImage(coverImg, "ru:" + tintSeed, { fallbackSeed: tintSeed })
            .then(tint => { if (card.isConnected) applyCoverTint(card, tint); })
            .catch(() => { if (card.isConnected) applyCoverTint(card, coverTintFallback(tintSeed)); });
        }
        card.addEventListener("click", () => {
          savePosition(true);
          const savedProgress = readPlaybackProgress(item.id);
          if (isAudioRuBook(item)) {
            const sameAudio = audioBook && String(audioBook.id) === String(item.id);
            if (!sameAudio) {
              releasePlayer();
              playing = false;
              audioBook = item;
              audioChapterIndex = 0;
              pendingResumeSec = null;
              if (savedProgress && savedProgress.chapterIndex < (item.chapters?.length || 0)) {
                audioChapterIndex = savedProgress.chapterIndex;
                if (savedProgress.positionSec > 0) pendingResumeSec = savedProgress.positionSec;
              }
            }
            book = item;
            chapterIndex = audioChapterIndex;
            view = "listen";
          } else {
            /* Текстовая книга открывается поверх фонового аудио без остановки плеера. */
            book = item;
            chapterIndex = savedProgress && savedProgress.chapterIndex < (item.chapters?.length || 0)
              ? savedProgress.chapterIndex
              : 0;
            lastTextBook = item;
            lastTextChapterIndex = chapterIndex;
            view = "read";
          }
          dialog.close(); paint();
          void hydrateBookChapters(item).then(changed => { if (changed && root.isConnected) paint(); });
          void hydrateBookText(item).then(changed => { if (changed && root.isConnected) paint(); });
        });
        const coverInput = el("input", { type: "file", accept: "image/jpeg,image/png,image/webp", hidden: true });
        const menu = el("div", { class: "rur-shelf-menu" });
        const menuBtn = el("button", {
          type: "button", class: "rur-shelf-menu-btn", text: "⋮",
          "aria-label": "Действия с книгой „" + displayTitle + "“", "aria-expanded": "false",
          "data-testid": "rur-menu-" + item.id
        });
        const menuPanel = el("div", { class: "rur-shelf-menu-panel", hidden: true });
        const closeMenu = () => { menuPanel.hidden = true; menuBtn.setAttribute("aria-expanded", "false"); };
        const renameItem = el("button", { type: "button", class: "rur-shelf-menu-item", text: "Переименовать" });
        renameItem.addEventListener("click", () => {
          closeMenu();
          const next = globalThis.prompt?.("Новое название книги", displayTitle);
          if (next === null || next === undefined) return;
          const title = String(next).trim();
          if (!title) return;
          item.title = title;
          writeShelf(shelf);
          paintShelfList();
          notify("Название обновлено.");
        });
        const changeCover = el("button", { type: "button", class: "rur-shelf-menu-item", text: "Сменить обложку" });
        changeCover.addEventListener("click", () => { closeMenu(); coverInput.click(); });
        const removeItem = el("button", { type: "button", class: "rur-shelf-menu-item is-danger", text: "Удалить" });
        removeItem.addEventListener("click", () => { closeMenu(); void deleteBook(item.id); });
        coverInput.addEventListener("change", async () => {
          const picked = coverInput.files?.[0];
          if (!picked) return;
          const dataUrl = await coverThumbDataUrl(picked);
          if (!dataUrl) { notify("Не удалось прочитать изображение."); return; }
          item.cover = dataUrl;
          writeShelf(shelf);
          paintShelfList();
          notify("Обложка обновлена.");
        });
        menuBtn.addEventListener("click", () => {
          const open = menuPanel.hidden;
          menuPanel.hidden = !open;
          menuBtn.setAttribute("aria-expanded", String(open));
        });
        menuPanel.append(renameItem, changeCover, removeItem);
        menu.append(menuBtn, menuPanel, coverInput);
        row.append(card, menu);
        list.append(row);
      }
    };
    for (const [mode, label] of [["text", "Тексты"], ["audio", "Аудио"]]) {
      const button = el("button", { type: "button", class: "rur-shelf-mode", role: "tab", "data-mode": mode, "data-testid": "rur-shelf-mode-" + mode, text: label });
      button.addEventListener("click", () => { shelfMode = mode; view = mode === "audio" ? "listen" : "read"; paintShelfList(); });
      modeSwitch.append(button);
    }
    paintShelfList();
    const importRow = el("div", { class: "rur-shelf-actions" });
    const fileInput = el("input", { type: "file", accept: ".txt,.fb2,.epub,.mp3,.m4b,.zip", multiple: true, hidden: true, "data-testid": "rur-file" });
    const importBtn = el("button", { type: "button", class: "rur-btn", "data-testid": "rur-import", text: "＋ Импорт книги" });
    importBtn.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", async () => {
      const files = Array.from(fileInput.files || []);
      if (!files.length) return;
      const audioOnly = files.every(file => /\.(mp3|m4b)$/i.test(file.name));
      if (audioOnly) { await importAudioFiles(files, dialog); return; }
      const first = files[0];
      if (/\.zip$/i.test(first.name)) { await importZipBook(first, dialog); return; }
      if (/\.epub$/i.test(first.name)) { await importEpubBook(first, dialog); return; }
      await importTextBook(first, dialog);
    });
    importRow.append(importBtn, fileInput);
    dialog.append(head, modeSwitch, list, importRow);
    document.body.append(dialog);
    dialog.addEventListener("close", () => dialog.remove());
    dialog.showModal();
  }

  async function importTextBook(file, dialog, options = {}) {
    try {
      /* v5.13 (B-07): потолок текста проверяется до чтения в память. */
      if ((typeof file.arrayBuffer === "function" || Number(file.size) > 0) && textTooLarge(file.size)) {
        notify(`Файл больше ${Math.round(RU_MAX_TEXT_BYTES / (1024 * 1024))} МБ — текстовые книги такого размера не открываются.`);
        return;
      }
      const text = await decodeBookFileText(file);
      let chapters;
      if (/\.fb2(\.xml)?$/i.test(file.name)) chapters = parseFb2Chapters(text);
      else {
        const parts = splitRuParagraphs(text);
        chapters = parts.length ? [{ id: "ch-1", title: "Глава 1", text: parts.join("\n\n") }] : [];
      }
      if (!chapters.length) { notify("В файле не нашлось текста."); return; }
      const fingerprint = options.fingerprint || await fingerprintFile(file);
      const matched = shelfBookByFingerprint(fingerprint);
      const bookId = matched ? String(matched.id) : "ru-" + Date.now().toString(36);
      const stored = typeof file.arrayBuffer === "function"
        ? await saveRuBookFile(bookId, file.name || "book.txt", file)
        : "";
      if (typeof file.arrayBuffer === "function" && !stored) {
        notify("Не удалось сохранить файл книги на устройстве — книга не добавлена.");
        return;
      }
      let cover = "";
      if (/\.fb2(\.xml)?$/i.test(file.name)) {
        const found = extractFb2Cover(text);
        if (found) cover = await coverThumbDataUrl(new Blob([found.bytes], { type: found.mime }));
      }
      const imported = {
        id: bookId,
        fingerprint,
        title: (file.name || "Книга").replace(/\.[^.]+$/, "").slice(0, 90),
        author: "Импорт",
        genre: "nonfiction",
        opfsPath: stored,
        cover,
        chapters
      };
      if (typeof indexedDB !== "undefined") {
        try {
          await idbPut("chapters", { id: bookId, chapters });
        } catch {
          void deleteRuBookFiles(bookId).catch(() => {});
          notify("Не удалось сохранить главы книги в базе устройства — книга не добавлена.");
          return;
        }
      }
      const applied = applyImportedBook(shelf, imported);
      if (!applied.ok) { notify("Не удалось сохранить Полку RU — книга не добавлена."); return; }
      shelf = applied.shelf;
      book = imported;
      lastTextBook = imported;
      lastTextChapterIndex = 0;
      chapterIndex = 0;
      view = "read";
      dialog?.close();
      paint();
      notify("Книга добавлена на Полку RU.");
    } catch (error) {
      notify("Импорт не удался: " + (error?.message || "ошибка"));
    }
  }

  /* v5.0: EPUB — главы из XHTML, обложка из content.opf / cover.*. */
  async function importEpubBook(file, dialog, options = {}) {
    try {
      /* v5.13 (B-07): EPUB-потолок до arrayBuffer(). */
      if (epubTooLarge(file.size)) {
        notify(`EPUB больше ${Math.round(RU_MAX_EPUB_BYTES / (1024 * 1024))} МБ — не открыт.`);
        return;
      }
      const buffer = await file.arrayBuffer();
      const { entries } = await readZipDirectory(buffer);
      const pages = entries
        .filter(entry => /\.(x?html?)$/i.test(entry.name) && !/__MACOSX/i.test(entry.name))
        .sort((a, b) => a.name.localeCompare(b.name, "ru"));
      const chapters = [];
      for (const entry of pages) {
        const blob = await extractZipEntry(buffer, entry);
        if (!blob) continue;
        const raw = await blob.text();
        const parsed = typeof DOMParser === "function" ? new DOMParser().parseFromString(raw, "text/html") : null;
        const text = (parsed?.body?.textContent || raw.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
        if (!text) continue;
        const title = (parsed?.querySelector("h1,h2,title")?.textContent || entry.name.split("/").pop() || "").trim();
        chapters.push({ id: "ch-" + (chapters.length + 1), title: title.slice(0, 120) || "Глава " + (chapters.length + 1), text });
      }
      if (!chapters.length) { notify("В EPUB не нашлось текста."); return; }
      const fingerprint = options.fingerprint || await fingerprintFile(file);
      const matched = shelfBookByFingerprint(fingerprint);
      const bookId = matched ? String(matched.id) : "ru-" + Date.now().toString(36);
      const storedEpub = await saveRuBookFile(bookId, file.name || "book.epub", file);
      if (!storedEpub) {
        notify("Не удалось сохранить EPUB на устройстве — книга не добавлена.");
        return;
      }
      const coverBlob = await extractZipCover(buffer);
      const cover = coverBlob ? await coverThumbDataUrl(coverBlob) : "";
      const imported = {
        id: bookId,
        fingerprint,
        title: (file.name || "Книга").replace(/\.[^.]+$/, "").slice(0, 90),
        author: "EPUB",
        genre: "fiction",
        opfsPath: storedEpub,
        cover,
        chapters
      };
      if (typeof indexedDB !== "undefined") {
        try {
          await idbPut("chapters", { id: bookId, chapters });
        } catch {
          void deleteRuBookFiles(bookId).catch(() => {});
          notify("Не удалось сохранить главы EPUB в базе устройства — книга не добавлена.");
          return;
        }
      }
      const applied = applyImportedBook(shelf, imported);
      if (!applied.ok) { notify("Не удалось сохранить Полку RU — книга не добавлена."); return; }
      shelf = applied.shelf;
      book = imported;
      lastTextBook = imported;
      lastTextChapterIndex = 0;
      chapterIndex = 0;
      view = "read";
      dialog?.close();
      paint();
      notify("EPUB добавлен на Полку RU.");
    } catch (error) {
      notify("EPUB не разобран: " + (error?.message || "ошибка"));
    }
  }

  function openSettings() {
    const dialog = el("dialog", { class: "rur-dialog settings-sheet", "aria-label": "Настройки чтения" });
    const head = el("div", { class: "rur-dialog-head sheet-head" });
    const close = el("button", { type: "button", text: "Закрыть" });
    close.addEventListener("click", () => dialog.close());
    head.append(el("h2", { text: "Настройки чтения" }), close);
    const body = el("div", { class: "rur-settings" });

    const fontRow = el("div", { class: "rur-settings-row" });
    fontRow.append(el("span", { class: "rur-settings-label", text: "Шрифт" }));
    const fontWrap = el("div", { class: "rur-chips" });
    for (const font of RU_FONTS) {
      const btn = el("button", { type: "button", class: "rur-chip", "data-testid": "rur-font-" + font, text: font });
      if (prefs.font === font) btn.classList.add("is-active");
      btn.addEventListener("click", () => { prefs = writePrefs({ font }); paint(); refreshActive(fontWrap, "rur-font-" + font); });
      fontWrap.append(btn);
    }
    fontRow.append(fontWrap);
    /* v5.11 (POL-07): секционные заголовки как в остальных настройках MONOLITH. */
    body.append(el("h3", { class: "settings-section-title", "data-testid": "rur-settings-text", text: "Текст и чтение" }), fontRow);

    const sizeRow = el("div", { class: "rur-settings-row" });
    const sizeLabel = el("span", { class: "rur-settings-label", text: "Размер: " + prefs.size + "px" });
    const sizeInput = el("input", { type: "range", min: "15", max: "26", step: "1", value: String(prefs.size), "aria-label": "Размер шрифта", "data-testid": "rur-size" });
    sizeInput.addEventListener("input", () => {
      prefs = writePrefs({ size: Number(sizeInput.value) });
      sizeLabel.textContent = "Размер: " + prefs.size + "px";
      applyPrefs();
    });
    sizeRow.append(sizeLabel, sizeInput);
    body.append(sizeRow);

    const leadRow = el("div", { class: "rur-settings-row" });
    const leadLabel = el("span", { class: "rur-settings-label", text: "Межстрочный: " + prefs.lineHeight.toFixed(1) });
    const leadInput = el("input", { type: "range", min: "1.3", max: "2", step: "0.1", value: String(prefs.lineHeight), "aria-label": "Межстрочный интервал", "data-testid": "rur-leading" });
    leadInput.addEventListener("input", () => {
      prefs = writePrefs({ lineHeight: Number(leadInput.value) });
      leadLabel.textContent = "Межстрочный: " + prefs.lineHeight.toFixed(1);
      applyPrefs();
    });
    leadRow.append(leadLabel, leadInput);
    body.append(leadRow);

    for (const [key, label, options] of [
      ["margins", "Поля", [["narrow", "Узкие"], ["medium", "Средние"], ["wide", "Широкие"]]],
      ["align", "Выравнивание", [["left", "Левый"], ["justify", "По ширине"]]]
    ]) {
      const row = el("div", { class: "rur-settings-row" });
      row.append(el("span", { class: "rur-settings-label", text: label }));
      const chips = el("div", { class: "rur-chips" });
      for (const [value, text] of options) {
        const btn = el("button", { type: "button", class: "rur-chip", "data-testid": "rur-" + key + "-" + value, text });
        if (prefs[key] === value) btn.classList.add("is-active");
        btn.addEventListener("click", () => { prefs = writePrefs({ [key]: value }); applyPrefs(); refreshActive(chips, "rur-" + key + "-" + value); });
        chips.append(btn);
      }
      row.append(chips);
      body.append(row);
    }

    /* v5.88: пять поверхностей чтения — явные data-testid, чтобы аудит видел их в исходнике. */
    const surfaceRow = el("div", { class: "rur-settings-row" });
    surfaceRow.append(el("span", { class: "rur-settings-label", text: "Поверхность" }));
    const surfaceChips = el("div", { class: "rur-chips" });
    for (const [value, text, testId] of [
      ["theme", "Как в теме", "rur-surface-theme"],
      ["paper", "Бумага", "rur-surface-paper"],
      ["night", "Ночь · Уголь", "rur-surface-night"],
      ["oled", "OLED · Чернила", "rur-surface-oled"],
      ["amber", "Тёплая лампа", "rur-surface-amber"]
    ]) {
      const btn = el("button", { type: "button", class: "rur-chip", "data-testid": testId, text });
      if (prefs.surface === value) btn.classList.add("is-active");
      btn.addEventListener("click", () => { prefs = writePrefs({ surface: value }); applyPrefs(); refreshActive(surfaceChips, testId); });
      surfaceChips.append(btn);
    }
    surfaceRow.append(surfaceChips);
    body.append(surfaceRow);

    /* v5.88: диммер чтения — только в настройках, не в шапке. Вуаль ::after, без filter. */
    const brightRow = el("div", { class: "rur-settings-row" });
    const brightLabel = el("span", { class: "rur-settings-label", text: "Яркость чтения: " + Math.round(prefs.brightness * 100) + "%" });
    const brightInput = el("input", {
      type: "range", min: "35", max: "100", step: "5", value: String(Math.round(prefs.brightness * 100)),
      "aria-label": "Яркость чтения", "data-testid": "rur-brightness"
    });
    brightInput.addEventListener("input", () => {
      prefs = writePrefs({ brightness: clampRuBrightness(Number(brightInput.value) / 100) });
      brightLabel.textContent = "Яркость чтения: " + Math.round(prefs.brightness * 100) + "%";
      applyPrefs();
    });
    brightRow.append(brightLabel, brightInput);
    body.append(brightRow);

    const indentRow = el("label", { class: "rur-settings-row rur-check" });
    const indentInput = el("input", { type: "checkbox", "data-testid": "rur-indent" });
    indentInput.checked = prefs.indent;
    indentInput.addEventListener("change", () => { prefs = writePrefs({ indent: indentInput.checked }); applyPrefs(); });
    indentRow.append(indentInput, el("span", { class: "rur-settings-label", text: "Красная строка" }));
    body.append(el("h3", { class: "settings-section-title", "data-testid": "rur-settings-behaviour", text: "Поведение" }), indentRow);

    /* v5.94 (4): переключатель шапки — C2 «Компактная» / C3 «Редакционная». */
    const headerRow = el("div", { class: "rur-settings-row" });
    headerRow.append(el("span", { class: "rur-settings-label", text: "Шапка ридера" }));
    const headerChips = el("div", { class: "rur-chips", "data-testid": "rur-header-variant" });
    for (const [id, label] of [["c2", "Компактная"], ["c3", "Редакционная"]]) {
      const testId = "rur-header-" + id;
      const chip = el("button", { type: "button", class: "rur-chip", "data-testid": testId, text: label });
      if (prefs.headerVariant === id) chip.classList.add("is-active");
      chip.addEventListener("click", () => {
        prefs = writePrefs({ headerVariant: id });
        refreshActive(headerChips, testId);
        paint();
      });
      headerChips.append(chip);
    }
    headerRow.append(headerChips);
    body.append(headerRow);

    /* v5.43 (AUDIT-W3): компенсация задержки Bluetooth-наушников — раньше prefs
       существовали, но выбрать смещение было негде. */
    const btRow = el("div", { class: "rur-settings-row" });
    btRow.append(el("span", { class: "rur-settings-label", text: "Задержка Bluetooth" }));
    const btChips = el("div", { class: "rur-chips" });
    for (const ms of [-300, -150, 0, 150, 300]) {
      const testId = "rur-bt-" + (ms > 0 ? "plus" : ms < 0 ? "minus" : "") + Math.abs(ms);
      const text = ms === 0 ? "0 мс" : (ms > 0 ? "+" : "−") + Math.abs(ms) + " мс";
      const btn = el("button", { type: "button", class: "rur-chip", "data-testid": testId, text });
      if (Number(prefs.bluetoothOffsetMs) === ms) btn.classList.add("is-active");
      btn.addEventListener("click", () => {
        prefs = writePrefs({ bluetoothOffsetMs: ms });
        refreshActive(btChips, testId);
      });
      btChips.append(btn);
    }
    btRow.append(btChips);
    body.append(btRow);

    /* v5.88: «Аудио и синхронизация» — пара «текст ↔ .m4b», смещение глав и автопрокрутка. */
    body.append(el("h3", { class: "settings-section-title", "data-testid": "rur-settings-audio", text: "Аудио и синхронизация" }));

    const syncRow = el("label", { class: "rur-settings-row rur-check" });
    const syncInput = el("input", { type: "checkbox", "data-testid": "rur-audio-sync" });
    syncInput.checked = prefs.audioChapterSync;
    syncInput.addEventListener("change", () => { prefs = writePrefs({ audioChapterSync: syncInput.checked }); });
    syncRow.append(syncInput, el("span", { class: "rur-settings-label", text: "Синхронизировать главы с аудио" }));
    body.append(syncRow);

    const autoRow = el("label", { class: "rur-settings-row rur-check" });
    const autoInput = el("input", { type: "checkbox", "data-testid": "rur-auto-scroll" });
    autoInput.checked = prefs.audioAutoScroll;
    autoInput.addEventListener("change", () => { prefs = writePrefs({ audioAutoScroll: autoInput.checked }); });
    autoRow.append(autoInput, el("span", { class: "rur-settings-label", text: "Автопрокрутка текста по аудио" }));
    body.append(autoRow);

    const audioOptions = shelf.filter(isAudioRuBook);
    if (audioOptions.length && book && !isAudioRuBook(book)) {
      const linkRow = el("div", { class: "rur-settings-row" });
      linkRow.append(el("span", { class: "rur-settings-label", text: "Аудиокнига для синхронизации" }));
      const select = el("select", { class: "rur-select", "data-testid": "rur-linked-audio", "aria-label": "Связанная аудиокнига" });
      select.append(el("option", { value: "", text: "Авто (текущее аудио)" }));
      for (const item of audioOptions) {
        select.append(el("option", { value: String(item.id), text: prettyRuTitle(item.title) || "Аудиокнига" }));
      }
      select.value = String(book.linkedAudioBookId || "");
      if (select.value !== String(book.linkedAudioBookId || "")) select.value = "";
      linkRow.append(select);
      body.append(linkRow);

      const offsetRow = el("div", { class: "rur-settings-row" });
      offsetRow.append(el("span", { class: "rur-settings-label", text: "Смещение глав" }));
      const stepper = el("div", { class: "rur-sync-stepper" });
      const minus = el("button", { type: "button", class: "rur-btn rur-sync-step", "data-testid": "rur-sync-offset-minus", text: "−", "aria-label": "Уменьшить смещение глав" });
      const valueText = el("span", { class: "rur-sync-offset", "data-testid": "rur-sync-offset-value", text: formatChapterSyncOffset(book.chapterSyncOffset) });
      const plus = el("button", { type: "button", class: "rur-btn rur-sync-step", "data-testid": "rur-sync-offset-plus", text: "+", "aria-label": "Увеличить смещение глав" });
      const autoBtn = el("button", { type: "button", class: "rur-btn rur-sync-auto", "data-testid": "rur-sync-offset-auto", text: "Авто", "aria-label": "Определить смещение глав автоматически" });
      const preview = el("p", { class: "rur-sync-preview", "data-testid": "rur-sync-preview" });

      const paintOffsetPreview = () => {
        const paired = linkedAudioBookFor(book);
        const audioIndex = computeSyncedAudioChapter(chapterIndex, chapterSyncOffsetFor(book), paired?.chapters?.length || 0);
        const textLabel = chapterShortLabel(book.chapters?.[chapterIndex]?.title, chapterIndex);
        const audioLabel = audioIndex >= 0 ? chapterShortLabel(paired.chapters[audioIndex]?.title, audioIndex) : "—";
        preview.textContent = "Текст " + textLabel + " ↔ Аудио " + audioLabel;
      };
      const applyOffset = next => {
        book.chapterSyncOffset = clampChapterSyncOffset(next);
        writeShelf(shelf);
        valueText.textContent = formatChapterSyncOffset(book.chapterSyncOffset);
        paintOffsetPreview();
      };

      minus.addEventListener("click", () => applyOffset(chapterSyncOffsetFor(book) - 1));
      plus.addEventListener("click", () => applyOffset(chapterSyncOffsetFor(book) + 1));
      autoBtn.addEventListener("click", () => {
        const paired = linkedAudioBookFor(book);
        applyOffset(suggestChapterOffset(book.chapters, paired?.chapters || []));
      });
      select.addEventListener("change", () => {
        const chosen = audioOptions.find(item => String(item.id) === select.value) || null;
        if (chosen) {
          book.linkedAudioBookId = String(chosen.id);
          if (book.chapterSyncOffset == null) book.chapterSyncOffset = suggestChapterOffset(book.chapters, chosen.chapters);
        } else {
          delete book.linkedAudioBookId;
        }
        writeShelf(shelf);
        paintOffsetPreview();
      });

      stepper.append(minus, valueText, plus, autoBtn);
      offsetRow.append(stepper, preview);
      body.append(offsetRow);
      paintOffsetPreview();
    }

    const switchRow = el("div", { class: "rur-settings-row" });
    switchRow.append(el("span", { class: "rur-settings-label", text: "Язык чтения" }));
    const switchChips = el("div", { class: "rur-chips settings-segmented" });
    const enBtn = el("button", { type: "button", class: "rur-chip", "data-testid": "rur-lang-en", text: "EN" });
    enBtn.addEventListener("click", () => {
      dialog.close();
      /* v5.32: EN-чип ведёт в английскую библиотеку, а не обратно в Hub:
         закрываем модуль, затем Hub, как тайл reader_en, и открываем library. */
      void (async () => {
        try { if (typeof ctx.close === "function") await ctx.close(); } catch { /* модуль уже закрыт */ }
        try { if (typeof ctx.hub?.close === "function") ctx.hub.close(); } catch { /* Hub уже закрыт */ }
        try { ctx.app?.navigate?.("library"); } catch { /* навигация недоступна */ }
      })();
    });
    const ruBtn = el("button", { type: "button", class: "rur-chip is-active", "data-testid": "rur-lang-ru", text: "RU" });
    switchChips.append(enBtn, ruBtn);
    switchRow.append(switchChips);
    body.append(switchRow);
    const bridge = el("button", { type: "button", class: "settings-bridge-btn", "data-testid": "rur-settings-bridge" });
    bridge.append(el("span", { text: "Ключи ИИ, офлайн-пакеты, справка и обновления" }), el("span", { class: "settings-bridge-arrow", "aria-hidden": "true", text: "→" }));
    bridge.addEventListener("click", () => { dialog.close(); window.dispatchEvent(new CustomEvent("hub:open-settings", { detail: { section: "hub-sec-ai" } })); });
    body.append(bridge);

    dialog.append(head, body);
    document.body.append(dialog);
    dialog.addEventListener("close", () => dialog.remove());
    dialog.showModal();
  }

  function refreshActive(host, testid) {
    for (const chip of host.querySelectorAll(".rur-chip")) {
      chip.classList.toggle("is-active", chip.getAttribute("data-testid") === testid);
    }
  }

  const factsCache = new Map();
  const askThreads = new Map();
  let closeCompanion = null;

  /* Отмена и таймаут срабатывают, даже если провайдер сам не слушает signal. */
  function abortable(promise, signal) {
    return new Promise((resolve, reject) => {
      const fail = () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
      if (signal.aborted) { fail(); return; }
      signal.addEventListener("abort", fail, { once: true });
      Promise.resolve(promise).then(resolve, reject).finally(() => signal.removeEventListener("abort", fail));
    });
  }

  async function callCompanion(prompt, profile, controllers) {
    const controller = new AbortController();
    let timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, 30000);
    controllers.add(controller);
    try {
      const ai = ctx.app?.aiTutor;
      const plain = prompt.mode === "ask";
      const request = { system: prompt.system, user: prompt.user, maxTokens: profile === "deep" ? 3000 : 1800, thinking: profile === "deep" ? undefined : "fast", profile, signal: controller.signal, timeoutMs: 30000 };
      if (typeof ai?.callText === "function") {
        const answer = await abortable(ai.callText({ ...request, plain }), controller.signal);
        return parseRuCompanionPayload(String(answer?.text ?? ""));
      }
      if (typeof ai?.callJson === "function") {
        const user = plain ? prompt.user + '\n\nВерни JSON {"items":[{"tag":"","title":"","body":"ответ"}]}.' : prompt.user;
        const answer = await abortable(ai.callJson({ ...request, user }), controller.signal);
        return parseRuCompanionPayload(answer?.data ?? "");
      }
      throw new Error("ИИ-слой ещё не загружен.");
    } catch (error) {
      if (timedOut) throw new Error("ИИ не ответил за 30 секунд.");
      throw error;
    } finally {
      clearTimeout(timeout);
      controllers.delete(controller);
    }
  }

  function openItems(initialMode = "factcheck", quoteText = "") {
    closeCompanion?.();
    const target = book;
    const index = chapterIndex;
    const current = { ...chapter() };
    const chapterText = String(current.text || "").trim();
    let genre = normalizeGenre(target.genre);
    let active = RU_COMPANION_MODES.includes(initialMode) ? initialMode : "factcheck";
    let quote = String(quoteText || "").trim().slice(0, 500);
    const controllers = new Set();
    const threadKey = `${target.id}:${index}`;

    const dialog = el("dialog", { class: "rur-dialog rur-companion-dialog", "aria-label": "ИИ-компаньон" });
    const head = el("div", { class: "rur-dialog-head" });
    const close = el("button", { type: "button", "data-testid": "rur-ai-close", text: "Закрыть" });
    head.append(el("h2", { text: "✦ ИИ-компаньон" }), close);
    const context = el("p", { class: "rur-ai-context", text: prettyRuTitle(target.title) + " · " + chapterShortLabel(current.title, index) });

    const tabs = el("div", { class: "rur-ai-tabs", role: "tablist", "aria-label": "Режим компаньона" });
    const genres = el("div", { class: "rur-ai-genres", role: "radiogroup", "aria-label": "Жанр книги" });
    const badge = el("p", { class: "rur-ai-badge", text: "Без спойлеров дальше текущей главы" });
    const host = el("div", { class: "rur-ai-host", "data-testid": "rur-facts-panel" });
    const panels = new Map();
    const tabButtons = new Map();

    const shutdown = () => {
      for (const controller of controllers) controller.abort();
      controllers.clear();
      if (closeCompanion === shutdown) closeCompanion = null;
      if (dialog.open) dialog.close();
      dialog.remove();
    };
    close.addEventListener("click", shutdown);
    dialog.addEventListener("close", shutdown);

    function showError(box, error) {
      const reason = String(error?.message || "нет сети или ключа ИИ.");
      const settingsBtn = el("button", { type: "button", class: "rur-btn", "data-testid": "rur-ai-settings", text: "Настройки ИИ" });
      settingsBtn.addEventListener("click", () => {
        shutdown();
        window.dispatchEvent(new CustomEvent("hub:open-settings", { detail: { section: "hub-sec-ai" } }));
      });
      box.replaceChildren(el("p", { class: "rur-ai-error", role: "alert", text: "Компаньон сейчас недоступен: " + reason + " Проверьте сеть и ключ ИИ." }), settingsBtn);
    }

    function cards(items) {
      const list = el("ul", { class: "rur-ai-cards" });
      for (const item of items) {
        const card = el("li", { class: "rur-ai-card" });
        if (item.tag) card.append(el("span", { class: "rur-ai-tag is-" + (RU_COMPANION_TAGS[item.tag] || "context"), text: item.tag }));
        if (item.title) card.append(el("strong", { class: "rur-ai-card-title", text: item.title }));
        if (item.body) card.append(el("p", { class: "rur-ai-card-body", text: item.body }));
        list.append(card);
      }
      return list;
    }

    function promptFor(mode, extra = {}) {
      return buildRuCompanionPrompt(mode, {
        genre, bookTitle: target.title, chapterTitle: current.title,
        excerpt: mode === "ask" ? ruExcerptAround(chapterText, extra.quote) : chapterText,
        earlierExcerpt: ruEarlierExcerpt(target.chapters, index), ...extra
      });
    }

    function itemsPanel(mode) {
      const panel = el("div", { class: "rur-ai-panel", role: "tabpanel", "data-mode": mode });
      const hints = {
        factcheck: "Проверка событий, мест, научных утверждений и отсылок по началу главы.",
        characters: "Кто есть кто — по этой главе и фрагментам предыдущих.",
        recap: "Сводка по фрагментам предыдущих глав и началу текущей, это не полный пересказ."
      };
      const fast = el("button", { type: "button", class: "rur-btn", "data-testid": "rur-facts-fast", text: "Быстро" });
      const deep = el("button", { type: "button", class: "rur-btn", "data-testid": "rur-facts-deep", text: "✦ Глубоко" });
      const result = el("div", { class: "rur-ai-result", "aria-live": "polite" });
      const keyFor = profile => `${target.id}:${index}:${mode}:${genre}:${profile}`;
      const ready = factsCache.get(keyFor("deep")) || factsCache.get(keyFor("fast"));
      if (ready) result.append(cards(ready));
      const run = async profile => {
        if (!chapterText) {
          result.replaceChildren(el("p", { class: "rur-ai-error", role: "alert", text: "В этой главе нет текста для разбора. Откройте текстовую книгу или другую главу." }));
          return;
        }
        const key = keyFor(profile);
        const cached = factsCache.get(key);
        if (cached) { result.replaceChildren(cards(cached)); return; }
        fast.disabled = deep.disabled = true;
        result.replaceChildren(el("p", { class: "rur-muted", text: "Собираю ответ…" }));
        try {
          const items = await callCompanion(promptFor(mode), profile, controllers);
          if (items.length) { factsCache.set(key, items); result.replaceChildren(cards(items)); }
          else result.replaceChildren(el("p", { class: "rur-muted", text: mode === "characters" ? "В этом фрагменте персонажи не названы." : "ИИ вернул пустой ответ. Попробуйте ещё раз." }));
        } catch (error) {
          if (dialog.isConnected) showError(result, error);
        } finally {
          fast.disabled = deep.disabled = false;
        }
      };
      fast.addEventListener("click", () => void run("fast"));
      deep.addEventListener("click", () => void run("deep"));
      panel.append(el("p", { class: "rur-muted", text: hints[mode] }), el("div", { class: "rur-ai-actions" }, fast, deep), result);
      return panel;
    }

    function askPanel() {
      const panel = el("div", { class: "rur-ai-panel", role: "tabpanel", "data-mode": "ask" });
      const quoteBox = el("div", { class: "rur-ai-quote", "data-testid": "rur-ai-quote" });
      if (quote) {
        const drop = el("button", { type: "button", class: "rur-ai-quote-drop", "aria-label": "Убрать цитату", text: "×" });
        drop.addEventListener("click", () => { quote = ""; quoteBox.remove(); });
        quoteBox.append(el("blockquote", { text: quote }), drop);
        panel.append(quoteBox);
      }
      const thread = el("div", { class: "rur-ai-thread", "aria-live": "polite" });
      const history = askThreads.get(threadKey) || [];
      askThreads.set(threadKey, history);
      const entry = (question, items) => {
        const answer = items.map(item => [item.title, item.body].filter(Boolean).join(": ")).join("\n\n");
        return el("div", { class: "rur-ai-turn" },
          el("p", { class: "rur-ai-q", text: question }),
          el("p", { class: "rur-ai-a", text: answer }));
      };
      for (const turn of history) thread.append(entry(turn.question, turn.items));
      const input = el("textarea", { class: "rur-ai-question", "data-testid": "rur-ai-question", rows: "3", maxlength: "500", placeholder: "Спросите о термине, эпохе, отсылке или сцене…", "aria-label": "Вопрос по главе" });
      const chips = el("div", { class: "rur-ai-quick" });
      for (const [label, text] of [
        ["Объясни термин", "Объясни непонятный термин из этого фрагмента."],
        ["Исторический контекст", "Какой исторический контекст у этой сцены?"],
        ["Скрытые отсылки", "Есть ли здесь скрытые отсылки или цитаты?"]
      ]) {
        const chip = el("button", { type: "button", class: "rur-chip", text: label });
        chip.addEventListener("click", () => { input.value = text; input.focus(); });
        chips.append(chip);
      }
      const send = el("button", { type: "button", class: "rur-btn rur-ai-send", "data-testid": "rur-ai-send", text: "Спросить" });
      const status = el("div", { class: "rur-ai-result", "aria-live": "polite" });
      send.addEventListener("click", async () => {
        const question = input.value.trim() || (quote ? "Объясни эту цитату." : "");
        if (!question) { status.replaceChildren(el("p", { class: "rur-muted", text: "Напишите вопрос или выберите подсказку." })); input.focus(); return; }
        if (!chapterText) {
          status.replaceChildren(el("p", { class: "rur-ai-error", role: "alert", text: "В этой главе нет текста для разбора. Откройте текстовую книгу или другую главу." }));
          return;
        }
        send.disabled = true;
        status.replaceChildren(el("p", { class: "rur-muted", text: "Думаю над ответом…" }));
        const last = history[history.length - 1];
        const previous = last ? `${last.question} — ${last.items.map(item => item.body || item.title).join(" ")}` : "";
        try {
          const items = await callCompanion(promptFor("ask", { question, quote, history: previous }), "fast", controllers);
          if (!items.length) { status.replaceChildren(el("p", { class: "rur-muted", text: "ИИ вернул пустой ответ. Попробуйте ещё раз." })); return; }
          history.push({ question, items });
          thread.append(entry(question, items));
          input.value = "";
          status.replaceChildren();
        } catch (error) {
          if (dialog.isConnected) showError(status, error);
        } finally {
          send.disabled = false;
        }
      });
      panel.append(thread, input, chips, send, status);
      return panel;
    }

    function selectTab(mode) {
      active = mode;
      for (const [id, btn] of tabButtons) {
        btn.setAttribute("aria-selected", String(id === mode));
        btn.classList.toggle("is-active", id === mode);
      }
      if (!panels.has(mode)) {
        const panel = mode === "ask" ? askPanel() : itemsPanel(mode);
        panels.set(mode, panel);
        host.append(panel);
      }
      for (const [id, panel] of panels) panel.hidden = id !== mode;
    }

    for (const mode of RU_COMPANION_MODES) {
      const btn = el("button", { type: "button", class: "rur-ai-tab", role: "tab", "data-testid": "rur-ai-tab-" + mode, text: RU_COMPANION_MODE_LABELS[mode] });
      btn.addEventListener("click", () => selectTab(mode));
      tabButtons.set(mode, btn);
      tabs.append(btn);
    }

    const genreButtons = [];
    for (const [id, label] of [["fiction", "Художественная"], ["nonfiction", "Научпоп"], ["history", "История"]]) {
      const btn = el("button", { type: "button", class: "rur-chip", role: "radio", "data-testid": "rur-ai-genre-" + id, "aria-checked": String(genre === id), text: label });
      if (genre === id) btn.classList.add("is-active");
      btn.addEventListener("click", () => {
        if (genre === id) return;
        genre = id;
        target.genre = id;
        writeShelf(shelf);
        const meta = root.querySelector(".rur-book-meta");
        if (meta) meta.textContent = (prettyRuTitle(target.author) || "") + " · " + genreLabel(id);
        for (const other of genreButtons) {
          const on = other === btn;
          other.classList.toggle("is-active", on);
          other.setAttribute("aria-checked", String(on));
        }
        /* Ответы зависят от жанра: панели пересобираются из кэша нового жанра. */
        for (const controller of controllers) controller.abort();
        for (const panel of panels.values()) panel.remove();
        panels.clear();
        selectTab(active);
      });
      genreButtons.push(btn);
      genres.append(btn);
    }

    dialog.append(head, context, tabs, genres, badge, host);
    document.body.append(dialog);
    closeCompanion = shutdown;
    selectTab(active);
    dialog.showModal();
  }

  paint();
  container.replaceChildren(root);
  void hydrateBookChapters(book).then(changed => { if (changed && root.isConnected) paint(); });
  mounted = {
    root,
    cleanup: () => {
      savePosition(true);
      detachLifecycle();
      detachScrollWatch();
      detachImmersive();
      closeCompanion?.();
      clearSleep();
      playback.notifyPlaying("ru_book", false);
      unsubscribeSleepEnd();
      unregisterPlayback();
      releasePlayer();
      playerTick = null;
      try { window.speechSynthesis?.cancel?.(); } catch { /* синтез недоступен */ }
    }
  };
  void idbPut("positions", { id: "last", bookId: book.id, chapterIndex, at: Date.now() }).catch(() => {});
  void migrateLegacyShelfTexts();
  if (book && !isAudioRuBook(book)) {
    void hydrateBookText(book).then(changed => { if (changed && root.isConnected) paint(); });
  }
  return () => unmount();
}

export function unmount() {
  if (!mounted) return;
  try { mounted.cleanup?.(); } catch { /* плеер уже остановлен */ }
  mounted.root.remove();
  mounted = null;
}










