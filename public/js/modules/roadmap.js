/* v4.0 Life Hub: модуль «🗺️ Roadmap».
   Ежедневный маршрут: 1–2 дела в фокусе, прогресс всего пути, импорт своего Markdown/JSON.
   Чистое ядро (parseRoadmapMarkdown, getTodayRoadmapTasks, safeHttpUrl) не трогает DOM. */

import { createUiIcon } from "../ui_icons.js";

export const ROADMAP_LS = "hub_roadmap_v1";
export const ROADMAP_VERSION = 1;

const ALLOWED_PROTOCOLS = new Set(["http:", "https:"]);

export function safeHttpUrl(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  try {
    const url = new URL(raw, "https://example.invalid/");
    if (url.protocol === "javascript:" || url.protocol === "data:" || url.protocol === "vbscript:") return "";
    if (!/^https?:\/\//i.test(raw)) return "";
    if (!ALLOWED_PROTOCOLS.has(url.protocol)) return "";
    return url.href;
  } catch { return ""; }
}

let uid = 0;
const nextId = () => `t${Date.now().toString(36)}${(uid++).toString(36)}`;

function cleanText(value, max = 400) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

/* ---------- Импорт Markdown ---------- */
export function parseRoadmapMarkdown(mdText) {
  const lines = String(mdText ?? "").replace(/\r\n?/g, "\n").split("\n");
  const days = [];
  let title = "";
  let phase = "";
  let current = null;
  let dayCounter = 0;

  const pushDay = (label, explicitIndex) => {
    dayCounter += 1;
    const index = Number.isFinite(explicitIndex) && explicitIndex > 0 ? explicitIndex : dayCounter;
    const day = { dayIndex: index, dateLabel: cleanText(label || `День ${index}`, 80), phase, tasks: [] };
    days.push(day);
    return day;
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    const dayMatch = line.match(/^(?:#{1,6}\s*)?(?:\*\*)?(?:день|day)\s*#?\s*(\d+)\s*[:.·—-]?\s*(.*)$/i);
    if (dayMatch) {
      const rest = cleanText(dayMatch[2].replace(/\*\*/g, ""), 70);
      current = pushDay(rest ? `День ${dayMatch[1]} · ${rest}` : `День ${dayMatch[1]}`, Number(dayMatch[1]));
      continue;
    }

    const weekMatch = line.match(/^(?:#{1,6}\s*)?(?:\*\*)?(?:неделя|week)\s*#?\s*(\d+)\s*[:.·—-]?\s*(.*)$/i);
    if (weekMatch) {
      phase = cleanText(`Неделя ${weekMatch[1]}${weekMatch[2] ? " · " + weekMatch[2].replace(/\*\*/g, "") : ""}`, 80);
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const text = cleanText(heading[2].replace(/\*\*/g, ""), 90);
      if (!days.length && !title) title = text;
      else phase = text;
      continue;
    }

    const checkbox = line.match(/^[-*+•]\s*\[( |x|X)\]\s*(.+)$/);
    const bullet = line.match(/^[-*+•]\s+(.+)$/);
    const numbered = line.match(/^\d+[.)]\s+(.+)$/);
    const body = checkbox ? checkbox[2] : bullet ? bullet[1] : numbered ? numbered[1] : "";
    if (body) {
      if (!current) current = pushDay("День 1", days.length + 1);
      const task = buildTask(body, Boolean(checkbox && checkbox[1].toLowerCase() === "x"));
      if (task) current.tasks.push(task);
      continue;
    }

    if (/^>/.test(line) && current?.tasks.length) {
      const last = current.tasks[current.tasks.length - 1];
      const note = cleanText(line.replace(/^>\s*/, ""), 300);
      last.note = last.note ? `${last.note} ${note}`.slice(0, 300) : note;
      continue;
    }
  }

  return {
    version: ROADMAP_VERSION,
    title: title || "Roadmap",
    importedAt: Date.now(),
    days: days.filter(day => day.tasks.length > 0)
  };
}

function buildTask(text, done) {
  let body = String(text ?? "").trim();
  if (!body) return null;
  let url = "";
  const mdLink = body.match(/\[([^\]]+)\]\(([^)\s]+)\)/);
  if (mdLink) {
    const candidate = safeHttpUrl(mdLink[2]);
    if (candidate) { url = candidate; body = body.replace(mdLink[0], mdLink[1]).trim(); }
    else body = body.replace(mdLink[0], mdLink[1]).trim();
  }
  const bare = body.match(/https?:\/\/[^\s)<>"']+/i);
  if (!url && bare) {
    const candidate = safeHttpUrl(bare[0]);
    if (candidate) { url = candidate; body = body.replace(bare[0], "").trim(); }
  }
  const title = cleanText(body, 160) || (url ? "Открыть материал" : "");
  if (!title) return null;
  return { id: nextId(), title, note: "", url, done, completedAt: done ? Date.now() : 0 };
}

export function localDayKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/* ---------- «Сегодня»: 1–2 актуальных дела ---------- */
export function getTodayRoadmapTasks(roadmap) {
  const days = Array.isArray(roadmap?.days) ? roadmap.days.filter(day => day && Array.isArray(day.tasks)) : [];
  const total = days.reduce((sum, day) => sum + day.tasks.length, 0);
  const done = days.reduce((sum, day) => sum + day.tasks.filter(task => task?.done).length, 0);
  const percent = total ? Math.round((done / total) * 100) : 0;
  if (!days.length) return { day: null, tasks: [], done, total, percent, allDone: false };
  const activeDay = days.find(day => day.tasks.some(task => !task.done)) || days[days.length - 1];
  const tasks = activeDay.tasks.filter(task => !task.done).slice(0, 2);
  return { day: activeDay, tasks, done, total, percent, allDone: done >= total && total > 0 };
}

export function roadmapStreak(roadmap, now = new Date()) {
  const days = Array.isArray(roadmap?.days) ? roadmap.days : [];
  const marks = new Set();
  for (const day of days) for (const task of day.tasks || []) {
    if (task?.done && task.completedAt) marks.add(localDayKey(new Date(task.completedAt)));
  }
  if (!marks.size) return 0;
  let streak = 0;
  const cursor = new Date(now);
  if (!marks.has(localDayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  while (marks.has(localDayKey(cursor))) { streak += 1; cursor.setDate(cursor.getDate() - 1); }
  return streak;
}


/* ---------- v4.2: календарные даты маршрута ---------- */
/* Стартовая дата хранится как YYYY-MM-DD; каждый день маршрута получает реальную дату
   startDate + (dayIndex - 1). Арифметика — в UTC, чтобы переход на летнее время не сдвигал день. */
export const ROADMAP_START_FALLBACK = "2026-01-05";

export function normalizeIsoDate(value, fallback = "") {
  const raw = String(value ?? "").trim();
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return fallback;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return fallback;
  const stamp = Date.UTC(year, month - 1, day);
  const probe = new Date(stamp);
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return fallback;
  return raw;
}

export function shiftIsoDate(isoDate, days) {
  const base = normalizeIsoDate(isoDate, ROADMAP_START_FALLBACK);
  const [year, month, day] = base.split("-").map(Number);
  const stamp = Date.UTC(year, month - 1, day) + Math.trunc(Number(days) || 0) * 86400000;
  const next = new Date(stamp);
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-${String(next.getUTCDate()).padStart(2, "0")}`;
}

/* Реальная календарная дата дня маршрута: день 1 = startDate. */
export function dateForDayIndex(startDate, dayIndex) {
  const step = Math.max(1, Math.trunc(Number(dayIndex) || 1)) - 1;
  return shiftIsoDate(startDate, step);
}

export function roadmapStartDate(roadmap, fallback = ROADMAP_START_FALLBACK) {
  return normalizeIsoDate(roadmap?.startDate, normalizeIsoDate(fallback, ROADMAP_START_FALLBACK));
}

/* Дни, которые остались позади, но не закрыты: компактный блок «⏳ Дозакрыть». */
export function getOverdueRoadmapTasks(roadmap, todayISO) {
  const today = normalizeIsoDate(todayISO, "");
  if (!today) return { days: [], count: 0 };
  const start = roadmapStartDate(roadmap);
  const out = [];
  let count = 0;
  for (const day of Array.isArray(roadmap?.days) ? roadmap.days : []) {
    if (!day || !Array.isArray(day.tasks)) continue;
    const iso = dateForDayIndex(start, day.dayIndex);
    if (!(iso < today)) continue;
    const pending = day.tasks.filter(task => task && !task.done);
    if (!pending.length) continue;
    out.push({ iso, day, tasks: pending });
    count += pending.length;
  }
  return { days: out, count };
}

/* Сетка месяца Пн–Вс для календаря: массив недель по 7 ячеек (null — пустая клетка). */
export function buildMonthGrid(year, month) {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7;
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push(null);
  for (let day = 1; day <= daysInMonth; day++) cells.push(`${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`);
  while (cells.length % 7) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/* ---------- Стартовый демо-маршрут ---------- */
const VIP = "https://pellacademy.mykajabi.com/products/the-complete-vip-system-library/categories";
const TASK = (title, note, url) => ({ title, note, url });

const DEMO_DAYS = [
  ["Неделя 1 · диагностика и Listening", [
    TASK("Listening — Are you ready? (self-assessment)", "Отчёт: начните с базовой диагностики слуха, ~60 минут.", `${VIP}/2157696740/posts/2187902458`),
    TASK("Reading — Are you ready? (self-assessment)", "Вторая базовая проверка — чтение, ~60 минут.", `${VIP}/2157710113/posts/2187903611`)
  ]],
  ["Неделя 1 · диагностика и Listening", [
    TASK("Summary Completion (Listening)", "Тип задания, где теряются детали. ~60 минут.", `${VIP}/2157696733/posts/2187901573`),
    TASK("Multiple Choice (Listening)", "Варианты-ловушки на слух. ~60 минут.", `${VIP}/2157696733/posts/2187901597`)
  ]],
  ["Неделя 1 · диагностика и Listening", [
    TASK("Table Completion (Listening)", "Таблицы: числа и порядок. ~60 минут.", `${VIP}/2157696733/posts/2187901621`),
    TASK("Sentence Completion (Listening)", "Дословное совпадение границ. ~60 минут.", `${VIP}/2157696733/posts/2187901693`)
  ]],
  ["Неделя 1 · диагностика и Listening", [
    TASK("Matching (Listening)", "Сопоставление вариантов на слух. ~60 минут.", `${VIP}/2157696733/posts/2187901711`),
    TASK("Labelling Maps or Plans (Listening)", "Карты и планы — ориентация в речи. ~60 минут.", `${VIP}/2157696733/posts/2187901774`)
  ]],
  ["Неделя 1 · диагностика и Listening", [
    TASK("Short Answer (Listening)", "Короткие ответы без лишних слов. ~60 минут.", `${VIP}/2157696733/posts/2187901784`)
  ]],
  ["Неделя 2 · Listening", [
    TASK("Form Filling (Listening)", "Формы: имена, адреса, числа. ~60 минут.", `${VIP}/2157696733/posts/2187901816`)
  ]],
  ["Неделя 2 · Listening", [
    TASK("Prediction (Listening)", "Прогноз до прослушивания. ~60 минут.", `${VIP}/2157696738/posts/2187901849`),
    TASK("Synonyms and Paraphrasing (Listening)", "Перефраз — главный источник потерь. ~60 минут.", `${VIP}/2157696738/posts/2187902002`)
  ]],
  ["Неделя 2 · Listening", [
    TASK("Word Limit (Listening)", "Лимит слов и штрафы. ~60 минут.", `${VIP}/2157696738/posts/2187902028`),
    TASK("Numbers (Listening)", "Числа на слух без кальки. ~60 минут.", `${VIP}/2157696738/posts/2187902047`)
  ]],
  ["Неделя 2 · Listening", [
    TASK("Letters (Listening)", "Буквы в именах и кодах. ~60 минут.", `${VIP}/2157696738/posts/2187902075`),
    TASK("Addresses (Listening)", "Адреса и порядок элементов. ~60 минут.", `${VIP}/2157696738/posts/2187902087`)
  ]],
  ["Неделя 2 · Listening", [
    TASK("Dates (Listening)", "Даты и форматы. ~60 минут.", `${VIP}/2157696738/posts/2187902121`),
    TASK("Connected Speech (Listening)", "Связная речь: элизия и слабые формы. ~60 минут.", `${VIP}/2157696738/posts/2187902185`)
  ]],
  ["Неделя 2 · Listening", [
    TASK("Signposting (Listening)", "Маркеры структуры лекции. ~60 минут.", `${VIP}/2157696738/posts/2187902194`)
  ]],
  ["Неделя 3 · Listening → Speaking", [
    TASK("Vocabulary (Listening)", "Лексика для аудирования. ~60 минут.", `${VIP}/2157696738/posts/2187902211`)
  ]],
  ["Неделя 3 · Listening → Speaking", [
    TASK("Practice (Listening — финальный модуль)", "Закрываем весь Listening-блок. ~60 минут.", `${VIP}/2157696740/posts/2187902274`),
    TASK("Overview (Speaking)", "Первый вход в Speaking. ~60 минут.", `${VIP}/2157697520/posts/2187903119`)
  ]],
  ["Неделя 3 · Listening → Speaking", [
    TASK("Think Like an Examiner (Speaking)", "Как экзаменатор слышит ответ. ~60 минут.", `${VIP}/2157697522/posts/2187903189`),
    TASK("Everything You Need to Know About Part 1 (Speaking)", "Part 1 без заученных шаблонов. ~60 минут.", `${VIP}/2157697523/posts/2187903226`)
  ]]
];

export function buildDemoRoadmap() {
  return {
    version: ROADMAP_VERSION,
    title: "B2 → C1 · 14 дней",
    source: "Названия модулей — из отчёта Dmitrii's Feedback Report, ссылки — из IELTS-Advantage VIP 3.0 Course Direct Links.",
    days: DEMO_DAYS.map(([phase, tasks], index) => ({
      dayIndex: index + 1,
      dateLabel: `День ${index + 1}`,
      phase,
      tasks: tasks.map(task => ({ id: nextId(), title: task.title, note: task.note, url: task.url, done: false, completedAt: 0 }))
    }))
  };
}

/* ---------- v4.2: полный 90-дневный план B2 → C1 (13 недель) ---------- */
/* Ссылки — только на бесплатные авторитетные ресурсы, и каждая совпадает с названием задачи. */
const RES = {
  bcListening: "https://learnenglish.britishcouncil.org/skills/listening",
  bcReading: "https://learnenglish.britishcouncil.org/skills/reading",
  bcWriting: "https://learnenglish.britishcouncil.org/skills/writing",
  bcSpeaking: "https://learnenglish.britishcouncil.org/skills/speaking",
  bcGrammar: "https://learnenglish.britishcouncil.org/grammar",
  bcVocabulary: "https://learnenglish.britishcouncil.org/vocabulary",
  bbcSixMinute: "https://www.bbc.co.uk/learningenglish/english/features/6-minute-english",
  bbcWeSpeak: "https://www.bbc.co.uk/learningenglish/english/features/the-english-we-speak",
  bbcLearning: "https://www.bbc.co.uk/learningenglish/",
  cambridgeB2: "https://www.cambridgeenglish.org/exams-and-tests/first/",
  cambridgeC1: "https://www.cambridgeenglish.org/exams-and-tests/advanced/",
  cambridgeLearn: "https://www.cambridgeenglish.org/learning-english/",
  ielts: "https://ielts.org/",
  oxford: "https://www.oxfordlearnersdictionaries.com/",
  merriam: "https://www.merriam-webster.com/",
  youglish: "https://youglish.com/",
  tedEd: "https://ed.ted.com/lessons",
  economist: "https://www.economist.com/podcasts",
  guardian: "https://www.theguardian.com/podcasts"
};

/* Каждая неделя — 7 дней, каждый день — 1–2 задачи: [название, заметка, ссылка]. */
const PLAN_WEEKS = [
  ["Неделя 1 · диагностика и привычка", [
    [["Cambridge B2 First: изучить формат экзамена", "Что проверяют на каждом модуле, ~40 минут.", RES.cambridgeB2]],
    [["6 Minute English: первое прослушивание", "Слушайте без пауз и запишите 3 незнакомых слова.", RES.bbcSixMinute],
     ["British Council: раздел Listening", "Выберите уровень B2 и пройдите первое задание.", RES.bcListening]],
    [["The English We Speak: идиома дня", "Разберите выражение и придумайте свой пример.", RES.bbcWeSpeak]],
    [["British Council: раздел Reading", "Прочитайте текст B2 и выпишите 5 коллокаций.", RES.bcReading],
     ["YouGlish: проверка произношения слова", "Найдите слово и послушайте 3 носителя.", RES.youglish]],
    [["British Council: раздел Speaking", "Пройдите одно задание вслух, запишите себя.", RES.bcSpeaking]],
    [["6 Minute English: второй выпуск", "Ответьте на вопросы выпуска своими словами.", RES.bbcSixMinute],
     ["Oxford Learner's Dictionaries: карточка слова", "Разберите слово с транскрипцией и примерами.", RES.oxford]],
    [["Неделя 1: разбор ошибок", "Соберите 10 своих ошибок в один список.", RES.bcGrammar]]
  ]],
  ["Неделя 2 · Listening: детали", [
    [["British Council: B2 Listening — детали", "Отмечайте, где теряется смысл и почему.", RES.bcListening]],
    [["6 Minute English: заметки на слух", "Записывайте цифры и имена во время прослушивания.", RES.bbcSixMinute]],
    [["TED-Ed: лекция с субтитрами", "Слушайте без субтитров, потом проверьте себя.", RES.tedEd],
     ["Merriam-Webster: слово недели", "Узнайте этимологию и примеры употребления.", RES.merriam]],
    [["The English We Speak: разговорные связки", "Выпишите 5 связок и вставьте их в свою речь.", RES.bbcWeSpeak]],
    [["BBC Learning English: раздел курсов", "Выберите курс уровня upper-intermediate и начните.", RES.bbcLearning]],
    [["British Council: Listening — второй текст", "Слушайте в 1× и перескажите по-английски.", RES.bcListening],
     ["YouGlish: фраза целиком", "Проверьте связное произношение фразы.", RES.youglish]],
    [["Неделя 2: самодиктант", "Запишите 5 предложений на слух и сверьте.", RES.bbcSixMinute]]
  ]],
  ["Неделя 3 · Listening: числа и связная речь", [
    [["British Council: числа и даты на слух", "Отдельно тренируйте числа, даты и цены.", RES.bcListening]],
    [["BBC 6 Minute English: цифры в тексте", "Выпишите все числа выпуска и проверьте.", RES.bbcSixMinute]],
    [["The English We Speak: слабые формы", "Найдите редукцию служебных слов.", RES.bbcWeSpeak],
     ["Oxford Learner's Dictionaries: произношение", "Сверьте ударение в многосложных словах.", RES.oxford]],
    [["TED-Ed: научная лекция", "Слушайте 6 минут и запишите главный тезис.", RES.tedEd]],
    [["British Council: аудирование с заданием", "Сделайте задание на множественный выбор.", RES.bcListening]],
    [["Economist Podcasts: выпуск 10 минут", "Прослушайте и выделите структуру аргумента.", RES.economist],
     ["Merriam-Webster: слова из подкаста", "Проверьте 3 слова из выпуска.", RES.merriam]],
    [["Неделя 3: пересказ на слух", "Перескажите услышанное за 90 секунд.", RES.bbcLearning]]
  ]],
  ["Неделя 4 · Reading: скорость и Scanning", [
    [["British Council: B2 Reading — скорость", "Прочитайте текст за 6 минут без словаря.", RES.bcReading]],
    [["Cambridge C1 Advanced: формат Reading", "Сравните требования с B2.", RES.cambridgeC1]],
    [["British Council: scanning по ключевым словам", "Найдите 8 ответов за 4 минуты.", RES.bcReading],
     ["Oxford Learner's Dictionaries: слово из текста", "Разберите одно слово глубоко.", RES.oxford]],
    [["The Guardian: короткая статья", "Прочитайте и выпишите 5 синонимов.", RES.guardian]],
    [["British Council: Reading — matching", "Тренируйте сопоставление заголовков.", RES.bcReading]],
    [["Economist Podcasts: текст + аудио", "Слушайте выпуск, читая расшифровку.", RES.economist],
     ["Merriam-Webster: синонимы", "Подберите точный синоним к 3 словам.", RES.merriam]],
    [["Неделя 4: словарь коллокаций", "Соберите 15 коллокаций из прочитанного.", RES.bcVocabulary]]
  ]],
  ["Неделя 5 · Reading: True/False/Not Given", [
    [["British Council: True/False/Not Given", "Разберите логику трёх вариантов ответа.", RES.bcReading]],
    [["British Council: заголовки и главная мысль", "Тренируйте главную мысль абзаца.", RES.bcReading]],
    [["Cambridge B2 First: чтение в формате", "Пройдите официальный образец.", RES.cambridgeB2],
     ["YouGlish: слова из задания", "Проверьте произношение сложных слов.", RES.youglish]],
    [["The Guardian: аналитическая статья", "Найдите аргумент и контраргумент.", RES.guardian]],
    [["British Council: Reading — детали", "Отмечайте, где ответ выводится логически.", RES.bcReading]],
    [["TED-Ed: текст урока", "Прочитайте расшифровку и выпишите тезисы.", RES.tedEd],
     ["Oxford Learner's Dictionaries: коллокации", "Проверьте сочетаемость 5 слов.", RES.oxford]],
    [["Неделя 5: разбор ошибок Reading", "Пересмотрите 10 неверных ответов.", RES.bcReading]]
  ]],
  ["Неделя 6 · Writing Task 1: данные", [
    [["British Council: Writing B2 — структура", "Изучите структуру ответа и критерии.", RES.bcWriting]],
    [["British Council: описание графиков", "Напишите 120 слов про тренд.", RES.bcWriting]],
    [["Cambridge C1 Advanced: критерии письма", "Сверьте свой текст с критериями.", RES.cambridgeC1],
     ["Merriam-Webster: слова для трендов", "Подберите точные глаголы роста и падения.", RES.merriam]],
    [["British Council: связки в письме", "Вставьте 6 связок в свой текст.", RES.bcGrammar]],
    [["Economist Podcasts: язык данных", "Выпишите 5 выражений о статистике.", RES.economist]],
    [["British Council: письмо с сравнением", "Опишите два графика и сравните их.", RES.bcWriting],
     ["Oxford Learner's Dictionaries: предлоги", "Проверьте предлоги при числах и датах.", RES.oxford]],
    [["Неделя 6: редактура текста", "Сократите текст на 15% без потери смысла.", RES.bcWriting]]
  ]],
  ["Неделя 7 · Writing Task 2: аргумент", [
    [["British Council: Writing — эссе", "Разберите структуру эссе-мнения.", RES.bcWriting]],
    [["British Council: план эссе за 5 минут", "Составьте план на 4 абзаца.", RES.bcWriting]],
    [["The Guardian: колонка", "Найдите тезис и три аргумента автора.", RES.guardian],
     ["Oxford Learner's Dictionaries: академические слова", "Выпишите 8 академических выражений.", RES.oxford]],
    [["British Council: эссе 250 слов", "Напишите эссе за 40 минут.", RES.bcWriting]],
    [["Cambridge B2 First: критерии эссе", "Проверьте свой текст по критериям.", RES.cambridgeB2],
     ["Merriam-Webster: точность слова", "Сравните близкие по смыслу слова.", RES.merriam]],
    [["Economist Podcasts: аргументация", "Запишите 5 сильных аргументов из выпуска.", RES.economist]],
    [["Неделя 7: самопроверка эссе", "Найдите 10 ошибок в своём тексте.", RES.bcGrammar]]
  ]],
  ["Неделя 8 · Speaking Part 1–2", [
    [["British Council: Speaking Part 1", "Ответьте на 10 вопросов без подготовки.", RES.bcSpeaking]],
    [["British Council: Speaking Part 2 — карточка", "Говорите 2 минуты по карточке.", RES.bcSpeaking]],
    [["YouGlish: интонация вопросов", "Повторите интонацию трёх вопросов.", RES.youglish],
     ["Oxford Learner's Dictionaries: ударение", "Проверьте ударение в 10 словах.", RES.oxford]],
    [["The English We Speak: разговорные фразы", "Вставьте 4 фразы в свой монолог.", RES.bbcWeSpeak]],
    [["British Council: Speaking — беглость", "Говорите 3 минуты без пауз.", RES.bcSpeaking]],
    [["TED-Ed: риторика", "Разберите, как говорит лектор.", RES.tedEd],
     ["Merriam-Webster: слова-связки", "Подберите связки для перехода между идеями.", RES.merriam]],
    [["Неделя 8: запись монолога", "Запишите ответ и разберите ошибки.", RES.bcSpeaking]]
  ]],
  ["Неделя 9 · Speaking Part 3 и беглость", [
    [["British Council: Speaking Part 3", "Отвечайте развёрнуто на абстрактные вопросы.", RES.bcSpeaking]],
    [["British Council: обсуждение и аргумент", "Потренируйте согласие и возражение.", RES.bcSpeaking]],
    [["Economist Podcasts: дискуссия", "Перенимайте структуру аргументов.", RES.economist],
     ["YouGlish: связная речь", "Повторите фразу целиком за носителем.", RES.youglish]],
    [["The English We Speak: идиомы в речи", "Используйте 3 идиомы в своём ответе.", RES.bbcWeSpeak]],
    [["British Council: Speaking — точность", "Работайте над грамматической точностью.", RES.bcGrammar]],
    [["BBC Learning English: курс разговорного", "Пройдите урок и повторите вслух.", RES.bbcLearning],
     ["Oxford Learner's Dictionaries: словосочетания", "Выпишите 6 полезных словосочетаний.", RES.oxford]],
    [["Неделя 9: интервью с собой", "Ответьте на 15 вопросов подряд.", RES.bcSpeaking]]
  ]],
  ["Неделя 10 · Лексика B2 → C1: коллокации", [
    [["British Council: Vocabulary B2–C1", "Разберите раздел коллокаций.", RES.bcVocabulary]],
    [["British Council: фразовые глаголы", "Выучите 10 фразовых глаголов.", RES.bcVocabulary]],
    [["Oxford Learner's Dictionaries: коллокации", "Проверьте сочетаемость 10 слов.", RES.oxford],
     ["Merriam-Webster: оттенки значения", "Сравните 5 пар синонимов.", RES.merriam]],
    [["The Guardian: язык заголовков", "Найдите 8 идиом и коллокаций.", RES.guardian]],
    [["British Council: словообразование", "Потренируйте суффиксы существительных.", RES.bcGrammar]],
    [["6 Minute English: лексика выпуска", "Выпишите 8 выражений и примеры.", RES.bbcSixMinute],
     ["YouGlish: новые слова вслух", "Проверьте произношение новых слов.", RES.youglish]],
    [["Неделя 10: личный словарь", "Соберите 20 карточек в SRS.", RES.bcVocabulary]]
  ]],
  ["Неделя 11 · Грамматика C1: сложные конструкции", [
    [["British Council: инверсия", "Разберите инверсию после отрицаний.", RES.bcGrammar]],
    [["British Council: условные предложения", "Пройдите смешанные conditionals.", RES.bcGrammar]],
    [["Cambridge C1 Advanced: грамматика в заданиях", "Сверьте требования C1.", RES.cambridgeC1],
     ["Oxford Learner's Dictionaries: предлоги", "Проверьте 8 сложных предлогов.", RES.oxford]],
    [["British Council: пассив и номинализация", "Перепишите 5 фраз академично.", RES.bcGrammar]],
    [["British Council: косвенная речь", "Потренируйте reported speech.", RES.bcGrammar]],
    [["Merriam-Webster: usage notes", "Прочитайте 3 заметки о употреблении.", RES.merriam],
     ["The English We Speak: разговорная грамматика", "Сравните с формальной нормой.", RES.bbcWeSpeak]],
    [["Неделя 11: тест по грамматике", "Пройдите раздел и разберите ошибки.", RES.bcGrammar]]
  ]],
  ["Неделя 12 · Полный mock-тест и разбор", [
    [["Cambridge B2 First: полный образец", "Пройдите Reading и Listening по времени.", RES.cambridgeB2]],
    [["British Council: разбор Reading", "Проверьте ответы и запишите причины ошибок.", RES.bcReading]],
    [["British Council: разбор Listening", "Сверьте ответы и повторите сложные места.", RES.bcListening],
     ["Oxford Learner's Dictionaries: слова из теста", "Разберите 10 слов из заданий.", RES.oxford]],
    [["British Council: эссе по времени", "Напишите Task 2 за 40 минут.", RES.bcWriting]],
    [["British Council: устная часть mock", "Пройдите все три части подряд.", RES.bcSpeaking]],
    [["Economist Podcasts: интенсивное слушание", "20 минут без пауз и пересказ.", RES.economist],
     ["Merriam-Webster: слова из выпуска", "Проверьте 5 новых слов.", RES.merriam]],
    [["Неделя 12: план на финал", "Соберите список слабых мест.", RES.ielts]]
  ]],
  ["Неделя 13 · Финальная полировка", [
    [["British Council: слабое место №1", "Час работы над главной ошибкой.", RES.bcListening]],
    [["British Council: слабое место №2", "Час работы над второй ошибкой.", RES.bcReading]],
    [["Cambridge C1 Advanced: формат C1", "Изучите, что отличает C1 от B2.", RES.cambridgeC1],
     ["YouGlish: сложные слова", "Проверьте произношение 10 слов.", RES.youglish]],
    [["British Council: письмо C1", "Напишите текст уровня C1 за 45 минут.", RES.bcWriting]],
    [["British Council: Speaking C1", "Говорите 10 минут на абстрактную тему.", RES.bcSpeaking]],
    [["TED-Ed: финальное слушание", "Слушайте лекцию и конспектируйте.", RES.tedEd],
     ["Oxford Learner's Dictionaries: финальный список", "Повторите 20 своих слов.", RES.oxford]],
    [["Финал: чек-лист 90 дней", "Отметьте прогресс и поставьте новую цель.", RES.cambridgeLearn]]
  ]]
];

/* 13 недель × 7 дней = 91; в план входят 90 дней (последний резервный день не занимаем). */
export const ROADMAP_PLAN_DAYS = 90;

export function buildPlan90Roadmap(startDate) {
  const days = [];
  let index = 0;
  for (const [phase, weekDays] of PLAN_WEEKS) {
    for (const entries of weekDays) {
      index += 1;
      if (index > ROADMAP_PLAN_DAYS) break;
      days.push({
        dayIndex: index,
        dateLabel: `День ${index}`,
        phase,
        tasks: entries.map(([title, note, url]) => ({ id: nextId(), title, note, url, done: false, completedAt: 0 }))
      });
    }
  }
  return {
    version: ROADMAP_VERSION,
    title: "B2 → C1 · 90 дней",
    startDate: normalizeIsoDate(startDate, ROADMAP_START_FALLBACK),
    source: "Бесплатные ресурсы: Cambridge English, British Council LearnEnglish, BBC Learning English, IELTS.org, Oxford Learner's Dictionaries, Merriam-Webster, YouGlish, TED-Ed, Economist и Guardian Podcasts.",
    days
  };
}

/* ---------- Хранилище ---------- */
function normalizeRoadmap(raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.days)) return buildPlan90Roadmap();
  const days = raw.days.filter(day => day && typeof day === "object").map((day, index) => ({
    dayIndex: Number.isFinite(Number(day.dayIndex)) ? Number(day.dayIndex) : index + 1,
    dateLabel: cleanText(day.dateLabel || `День ${index + 1}`, 80),
    phase: cleanText(day.phase || "", 80),
    tasks: (Array.isArray(day.tasks) ? day.tasks : []).filter(task => task && typeof task === "object").map(task => ({
      id: typeof task.id === "string" && task.id ? task.id.slice(0, 60) : nextId(),
      title: cleanText(task.title, 160),
      note: cleanText(task.note, 300),
      url: safeHttpUrl(task.url),
      done: Boolean(task.done),
      completedAt: Number(task.completedAt) || 0
    })).filter(task => task.title)
  }));
  return {
    version: ROADMAP_VERSION,
    title: cleanText(raw.title || "Roadmap", 90),
    startDate: normalizeIsoDate(raw.startDate, localDayKey()),
    source: cleanText(raw.source || "", 300),
    days
  };
}

function readRoadmap() {
  try {
    const raw = localStorage.getItem(ROADMAP_LS);
    if (!raw) return buildPlan90Roadmap();
    return normalizeRoadmap(JSON.parse(raw));
  } catch { return buildPlan90Roadmap(); }
}

function writeRoadmap(roadmap) {
  try { localStorage.setItem(ROADMAP_LS, JSON.stringify(roadmap)); return true; }
  catch { return false; }
}

/* ---------- UI ---------- */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = String(value);
    else if (key === "dataset") Object.assign(node.dataset, value);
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

export async function mount(container, ctx = {}) {
  unmount();
  const root = el("div", { class: "roadmap-root" });
  let roadmap = readRoadmap();
  let filter = "all";
  let view = "today";
  const todayStamp = new Date();
  let calYear = todayStamp.getFullYear();
  let calMonth = todayStamp.getMonth() + 1;
  let selectedIso = localDayKey(todayStamp);

  const save = () => { writeRoadmap(roadmap); };
  const rerender = () => { if (mounted) paint(); };

  const header = () => {
    const bar = el("header", { class: "roadmap-top" });
    const back = el("button", { type: "button", class: "roadmap-btn roadmap-back ui-home-btn", "aria-label": "На главный экран Life Hub", title: "На главный экран" });
  const backIcon = createUiIcon("home", 20);
  if (backIcon) back.append(backIcon);
    back.addEventListener("click", () => { if (typeof ctx.close === "function") ctx.close(); });
    const title = el("div", { class: "roadmap-top-title" });
    title.append(el("strong", { text: "Roadmap" }), el("small", { text: roadmap.title }));
    const themeBtn = el("button", { type: "button", class: "roadmap-btn ui-icon-btn", "aria-label": "Сменить тему Roadmap" });
    const themeIcon = createUiIcon("moon", 20); if (themeIcon) themeBtn.append(themeIcon);
    themeBtn.addEventListener("click", () => { if (typeof ctx.cycleTheme === "function") ctx.cycleTheme(); });
    const manage = el("button", { type: "button", class: "roadmap-btn ui-icon-btn", "aria-label": "Импорт и редактирование" });
    const manageIcon = createUiIcon("settings", 20); if (manageIcon) manage.append(manageIcon);
    manage.addEventListener("click", () => { view = view === "manage" ? "today" : "manage"; rerender(); });
    bar.append(back, title, themeBtn, manage);
    return bar;
  };

  function taskRow(task, day) {
    const row = el("div", { class: "roadmap-task" });
    row.dataset.done = String(Boolean(task.done));
    const check = el("button", { type: "button", class: "roadmap-check", role: "checkbox", "aria-checked": String(Boolean(task.done)), "aria-label": "Отметить: " + task.title });
    check.addEventListener("click", () => {
      task.done = !task.done;
      task.completedAt = task.done ? Date.now() : 0;
      save();
      /* v4.7: закрытое дело → авто-отметка привязанной привычки (hub:activity {type:"roadmap"}). */
      if (task.done && typeof window !== "undefined" && typeof CustomEvent !== "undefined") {
        try { window.dispatchEvent(new CustomEvent("hub:activity", { detail: { type: "roadmap" } })); } catch { /* шина недоступна */ }
        habitPulse = Date.now();
      }
      rerender();
    });
    const body = el("div", { class: "roadmap-task-body" });
    body.append(el("p", { class: "roadmap-task-title", text: task.title }));
    if (task.note) body.append(el("p", { class: "roadmap-task-note", text: task.note }));
    if (task.url) {
      const link = el("a", { class: "roadmap-task-link", href: task.url, target: "_blank", rel: "noopener noreferrer", text: "↗ Открыть материал" });
      body.append(link);
    }
    const actions = el("div", { class: "roadmap-task-actions" });
    const edit = el("button", { type: "button", class: "roadmap-mini", text: "✎", "aria-label": "Изменить задачу" });
    edit.addEventListener("click", () => openTaskEditor(day, task));
    const del = el("button", { type: "button", class: "roadmap-mini", text: "✕", "aria-label": "Удалить задачу" });
    del.addEventListener("click", () => {
      const index = day.tasks.indexOf(task);
      if (index >= 0) day.tasks.splice(index, 1);
      save();
      rerender();
    });
    actions.append(edit, del);
    row.append(check, body, actions);
    return row;
  }

  /* ---------- v4.2: даты, «Сегодня», «Календарь» ---------- */
  const startIso = () => roadmapStartDate(roadmap, localDayKey());

  function isoForDay(day) {
    return dateForDayIndex(startIso(), day?.dayIndex);
  }

  function dayByIso(iso) {
    return roadmap.days.find(day => isoForDay(day) === iso) || null;
  }

  function formatRuDate(iso) {
    const clean = normalizeIsoDate(iso, "");
    if (!clean) return "";
    const [year, month, day] = clean.split("-").map(Number);
    const months = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
    return `${day} ${months[month - 1]} ${year}`;
  }

  function dayState(day, today) {
    const tasks = Array.isArray(day?.tasks) ? day.tasks : [];
    if (!tasks.length) return "empty";
    const done = tasks.filter(task => task.done).length;
    const iso = isoForDay(day);
    if (done === tasks.length) return "closed";
    if (iso && iso < today) return "overdue";
    if (done > 0) return "partial";
    return "open";
  }

  function taskList(tasks, day) {
    const list = el("div", { class: "roadmap-focus-list" });
    for (const task of tasks) list.append(taskRow(task, day));
    return list;
  }

  function startDateRow() {
    const row = el("div", { class: "roadmap-start" });
    const label = el("label", { class: "roadmap-start-label" });
    const input = el("input", { type: "date", class: "roadmap-start-input", "aria-label": "Дата старта плана", value: startIso() });
    input.addEventListener("change", () => {
      const next = normalizeIsoDate(input.value, "");
      if (!next) return;
      roadmap.startDate = next;
      save();
      rerender();
    });
    label.append(el("span", { text: "Старт плана" }), input);
    const shift = el("button", { type: "button", class: "roadmap-btn roadmap-shift", text: "Сдвинуть на сегодня", "aria-label": "Поставить старт на сегодня" });
    shift.addEventListener("click", () => {
      roadmap.startDate = localDayKey();
      save();
      rerender();
    });
    row.append(label, shift);
    return row;
  }

  function overdueBlock(today) {
    const overdue = getOverdueRoadmapTasks(roadmap, today);
    if (!overdue.count) return null;
    const details = el("details", { class: "roadmap-overdue" });
    const summary = el("summary", { class: "roadmap-overdue-summary", text: `⏳ Дозакрыть (прошлые дни: ${overdue.count})` });
    details.append(summary);
    const list = el("div", { class: "roadmap-overdue-list" });
    for (const entry of overdue.days) {
      list.append(el("p", { class: "roadmap-overdue-date", text: formatRuDate(entry.iso) }));
      for (const task of entry.tasks) list.append(taskRow(task, entry.day));
    }
    details.append(list);
    return details;
  }

  /* v4.7: тихий статус привязанной привычки на «Сегодня» (переход в 1 тап). */
  let habitPulse = 0;
  let linkedHabits = [];
  let linkedLoadedAt = -1;
  function linkedHabitChip() {
    if (linkedLoadedAt !== habitPulse) {
      linkedLoadedAt = habitPulse;
      const mark = habitPulse;
      import("./habits.js").then(async mod => {
        if (mark === habitPulse) await new Promise(resolve => setTimeout(resolve, 250));
        const list = await mod.readLinkedHabits("roadmap");
        const changed = JSON.stringify(list) !== JSON.stringify(linkedHabits);
        linkedHabits = list;
        if (changed && mounted && view === "today") rerender();
      }).catch(() => {});
    }
    if (!linkedHabits.length) return null;
    const done = linkedHabits.filter(item => item.done).length;
    const chip = el("button", { type: "button", class: "roadmap-habit-chip", "data-testid": "roadmap-habit-chip" });
    chip.append(el("span", { text: "🗺️ Привычка" }), el("strong", { text: linkedHabits.length === 1 ? linkedHabits[0].name : `${linkedHabits.length} привычки` }), el("span", { class: "roadmap-habit-state", text: done === linkedHabits.length ? "✓ отмечена" : `${done}/${linkedHabits.length}` }));
    chip.setAttribute("aria-label", "Привязанная привычка: открыть Привычки");
    chip.addEventListener("click", () => { if (typeof ctx.openModule === "function") ctx.openModule("habits"); });
    return chip;
  }

  function todayView() {
    const today = localDayKey();
    const card = el("section", { class: "roadmap-focus", "aria-label": "Задачи на сегодня" });
    card.append(el("p", { class: "roadmap-kicker", text: `Сегодня · ${formatRuDate(today)}` }));
    const habitChip = linkedHabitChip();
    if (habitChip) card.append(habitChip);
    const day = dayByIso(today);
    if (!day) {
      const upcoming = roadmap.days.find(item => isoForDay(item) >= today && item.tasks.some(task => !task.done));
      card.append(el("h2", { class: "roadmap-focus-day", text: upcoming ? `Ближайший день: ${formatRuDate(isoForDay(upcoming))}` : "Свободный день" }));
      card.append(el("p", { class: "roadmap-muted", text: upcoming ? "На сегодня задач нет — впереди ближайший учебный день." : "На сегодня задач нет. Можно отдохнуть или сдвинуть старт плана." }));
      if (upcoming) {
        card.append(el("p", { class: "roadmap-focus-day", text: upcoming.dateLabel + (upcoming.phase ? " · " + upcoming.phase : "") }));
        card.append(taskList(upcoming.tasks, upcoming));
      }
      card.append(startDateRow());
      return card;
    }
    card.append(el("h2", { class: "roadmap-focus-day", text: `${day.dateLabel}${day.phase ? " · " + day.phase : ""}` }));
    const pending = day.tasks.filter(task => !task.done);
    if (!pending.length) card.append(el("p", { class: "roadmap-done-line", text: "На сегодня всё сделано. Спокойно закрывайте день." }));
    else card.append(taskList(day.tasks, day));
    const overdue = overdueBlock(today);
    if (overdue) card.append(overdue);
    card.append(startDateRow());
    return card;
  }

  function calendarView() {
    const today = localDayKey();
    const wrap = el("section", { class: "roadmap-calendar-block", "aria-label": "Календарь маршрута" });
    const head = el("div", { class: "roadmap-cal-head" });
    const prev = el("button", { type: "button", class: "roadmap-btn roadmap-cal-nav", text: "←", "aria-label": "Предыдущий месяц" });
    const next = el("button", { type: "button", class: "roadmap-btn roadmap-cal-nav", text: "→", "aria-label": "Следующий месяц" });
    const months = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
    head.append(prev, el("strong", { class: "roadmap-cal-month", text: `${months[calMonth - 1]} ${calYear}` }), next);

    const shiftMonth = delta => {
      const stamp = new Date(Date.UTC(calYear, calMonth - 1 + delta, 1));
      calYear = stamp.getUTCFullYear();
      calMonth = stamp.getUTCMonth() + 1;
      rerender();
    };
    prev.addEventListener("click", () => shiftMonth(-1));
    next.addEventListener("click", () => shiftMonth(1));

    const grid = el("div", { class: "roadmap-cal" });
    for (const label of ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"]) grid.append(el("span", { class: "roadmap-cal-dow", text: label }));
    for (const week of buildMonthGrid(calYear, calMonth)) {
      for (const iso of week) {
        if (!iso) { grid.append(el("span", { class: "roadmap-cal-empty" })); continue; }
        const day = dayByIso(iso);
        const state = dayState(day, today);
        const cell = el("button", { type: "button", class: "roadmap-cal-day", "aria-label": `${formatRuDate(iso)}${day ? " · " + day.dateLabel : ""}` });
        cell.dataset.state = state;
        cell.dataset.iso = iso;
        if (iso === today) cell.dataset.today = "true";
        if (iso === selectedIso) cell.dataset.selected = "true";
        cell.append(el("span", { class: "roadmap-cal-num", text: String(Number(iso.slice(8, 10))) }));
        cell.addEventListener("click", () => { selectedIso = iso; rerender(); });
        grid.append(cell);
      }
    }
    wrap.append(head, grid);

    if (selectedIso) {
      const day = dayByIso(selectedIso);
      const panel = el("div", { class: "roadmap-cal-panel" });
      panel.append(el("p", { class: "roadmap-kicker", text: formatRuDate(selectedIso) }));
      if (!day) panel.append(el("p", { class: "roadmap-muted", text: "В этот день по плану задач нет." }));
      else {
        panel.append(el("h3", { class: "roadmap-cal-panel-title", text: `${day.dateLabel}${day.phase ? " · " + day.phase : ""}` }));
        panel.append(taskList(day.tasks, day));
      }
      wrap.append(panel);
    }
    return wrap;
  }

  function listView() {
    const wrap = el("div", { class: "roadmap-list-view" });
    wrap.append(filterBar(), daySections());
    return wrap;
  }

  function viewSwitcher() {
    const bar = el("div", { class: "roadmap-views", role: "tablist", "aria-label": "Вид Roadmap" });
    for (const [id, label] of [["today", "Сегодня"], ["calendar", "Календарь"], ["list", "Список"]]) {
      const btn = el("button", { type: "button", class: "roadmap-view-btn", text: label, role: "tab", "aria-selected": String(view === id) });
      if (view === id) btn.classList.add("is-active");
      btn.addEventListener("click", () => { view = id; rerender(); });
      bar.append(btn);
    }
    return bar;
  }

  function progressBlock() {
    const info = getTodayRoadmapTasks(roadmap);
    const streak = roadmapStreak(roadmap);
    const block = el("section", { class: "roadmap-progress", "aria-label": "Прогресс маршрута" });
    const head = el("div", { class: "roadmap-progress-head" });
    head.append(
      el("strong", { text: `Выполнено ${info.done} из ${info.total} · ${info.percent}%` }),
      el("span", { class: "roadmap-streak", text: streak ? `🔥 ${streak} дн. подряд` : "Серия ещё не начата" })
    );
    const bar = el("div", { class: "roadmap-bar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(info.percent) });
    const fill = el("span", { class: "roadmap-bar-fill" });
    fill.style.width = info.percent + "%";
    bar.append(fill);
    block.append(head, bar);
    return block;
  }

  function filterBar() {
    const bar = el("div", { class: "roadmap-filter", role: "radiogroup", "aria-label": "Фильтр задач" });
    for (const [id, label] of [["all", "Все"], ["active", "Активные"], ["done", "Выполненные"]]) {
      const btn = el("button", { type: "button", class: "roadmap-filter-btn", text: label, role: "radio", "aria-checked": String(filter === id) });
      if (filter === id) btn.classList.add("is-active");
      btn.addEventListener("click", () => { filter = id; rerender(); });
      bar.append(btn);
    }
    return bar;
  }

  function daySections() {
    const wrap = el("div", { class: "roadmap-days" });
    let lastPhase = "";
    for (const day of roadmap.days) {
      const tasks = day.tasks.filter(task => filter === "all" || (filter === "done" ? task.done : !task.done));
      if (!tasks.length) continue;
      if (day.phase && day.phase !== lastPhase) {
        wrap.append(el("h3", { class: "roadmap-phase", text: day.phase }));
        lastPhase = day.phase;
      }
      const details = el("details", { class: "roadmap-day", id: "roadmap-day-" + day.dayIndex });
      const doneCount = day.tasks.filter(task => task.done).length;
      const summary = el("summary", { class: "roadmap-day-summary" });
      summary.append(el("span", { text: day.dateLabel }), el("small", { text: `${doneCount}/${day.tasks.length}` }));
      details.append(summary);
      const list = el("div", { class: "roadmap-day-tasks" });
      for (const task of tasks) list.append(taskRow(task, day));
      const add = el("button", { type: "button", class: "roadmap-mini roadmap-add-task", text: "+ задача" });
      add.addEventListener("click", () => openTaskEditor(day, null));
      details.append(list, add);
      wrap.append(details);
    }
    return wrap;
  }

  function openTaskEditor(day, task) {
    const dialog = el("dialog", { class: "roadmap-dialog", "aria-label": "Задача Roadmap" });
    const head = el("div", { class: "sheet-heading" });
    const closeBtn = el("button", { type: "button", text: "Закрыть" });
    closeBtn.addEventListener("click", () => dialog.close());
    head.append(el("h2", { text: task ? "Изменить задачу" : "Новая задача" }), closeBtn);
    const titleInput = el("input", { type: "text", value: task?.title || "", placeholder: "Название задачи", "aria-label": "Название" });
    const noteInput = el("textarea", { placeholder: "Заметка (необязательно)", "aria-label": "Заметка" });
    noteInput.value = task?.note || "";
    const urlInput = el("input", { type: "url", value: task?.url || "", placeholder: "https://… (необязательно)", "aria-label": "Ссылка" });
    const error = el("p", { class: "roadmap-error", hidden: true });
    const submit = el("button", { type: "button", class: "roadmap-primary", text: task ? "Сохранить" : "Добавить" });
    submit.addEventListener("click", () => {
      const title = cleanText(titleInput.value, 160);
      if (!title) { error.hidden = false; error.textContent = "Нужно название задачи."; return; }
      const rawUrl = urlInput.value.trim();
      const url = rawUrl ? safeHttpUrl(rawUrl) : "";
      if (rawUrl && !url) { error.hidden = false; error.textContent = "Ссылка должна начинаться с http:// или https://."; return; }
      if (task) { task.title = title; task.note = cleanText(noteInput.value, 300); task.url = url; }
      else day.tasks.push({ id: nextId(), title, note: cleanText(noteInput.value, 300), url, done: false, completedAt: 0 });
      save();
      dialog.close();
      rerender();
    });
    dialog.append(head, el("label", { class: "roadmap-field" }, el("span", { text: "Название" }), titleInput),
      el("label", { class: "roadmap-field" }, el("span", { text: "Заметка" }), noteInput),
      el("label", { class: "roadmap-field" }, el("span", { text: "Ссылка" }), urlInput), error, submit);
    document.body.append(dialog);
    dialog.addEventListener("close", () => dialog.remove());
    dialog.showModal();
    return dialog;
  }

  function manageView() {
    const wrap = el("div", { class: "roadmap-manage" });
    wrap.append(el("h2", { class: "roadmap-h2", text: "Импорт и редактирование" }));

    const mdLabel = el("label", { class: "roadmap-field" });
    const md = el("textarea", { class: "roadmap-md", placeholder: "Вставьте Markdown: # Неделя 1, День 1, - [ ] Задача [ссылка](https://…)", "aria-label": "Markdown маршрута" });
    mdLabel.append(el("span", { text: "Markdown маршрута" }), md);

    const actions = el("div", { class: "roadmap-actions" });
    const importBtn = el("button", { type: "button", class: "roadmap-primary", text: "Импортировать Markdown" });
    importBtn.addEventListener("click", () => {
      const parsed = parseRoadmapMarkdown(md.value);
      if (!parsed.days.length) {
        if (typeof ctx.notify === "function") ctx.notify("В тексте не нашлось ни одного дня с задачами.");
        return;
      }
      roadmap = parsed;
      save();
      view = "today";
      rerender();
    });
    const fileInput = el("input", { type: "file", accept: ".md,.markdown,.txt,.json,application/json,text/markdown", hidden: true });
    const fileBtn = el("button", { type: "button", class: "roadmap-btn", text: "Загрузить файл" });
    fileBtn.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      const text = await file.text();
      if (/\.json$/i.test(file.name)) {
        try {
          roadmap = normalizeRoadmap(JSON.parse(text));
          save(); view = "today"; rerender();
        } catch {
          if (typeof ctx.notify === "function") ctx.notify("JSON не разобран.");
        }
      } else {
        const parsed = parseRoadmapMarkdown(text);
        if (parsed.days.length) { roadmap = parsed; save(); view = "today"; rerender(); }
        else if (typeof ctx.notify === "function") ctx.notify("В файле не нашлось дней с задачами.");
      }
    });
    const exportBtn = el("button", { type: "button", class: "roadmap-btn", text: "Экспорт JSON" });
    exportBtn.addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(roadmap, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = el("a", { href: url, download: "roadmap.json" });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    });
    const addDay = el("button", { type: "button", class: "roadmap-btn", text: "+ День" });
    addDay.addEventListener("click", () => {
      const index = roadmap.days.length + 1;
      roadmap.days.push({ dayIndex: index, dateLabel: `День ${index}`, phase: roadmap.days.at(-1)?.phase || "", tasks: [] });
      save();
      rerender();
    });
    const resetPlan = el("button", { type: "button", class: "roadmap-btn", text: "↻ План B2 → C1 · 90 дней" });
    resetPlan.addEventListener("click", () => { roadmap = buildPlan90Roadmap(startIso()); save(); view = "today"; rerender(); });
    actions.append(importBtn, fileBtn, exportBtn, addDay, resetPlan, fileInput);

    const info = el("p", { class: "roadmap-muted", text: roadmap.source || "Свой маршрут: дни, задачи, заметки и ссылки." });
    wrap.append(mdLabel, actions, info);
    return wrap;
  }

  function paint() {
    const body = el("div", { class: "roadmap-body" });
    if (view === "manage") body.append(manageView());
    else if (view === "calendar") body.append(viewSwitcher(), progressBlock(), calendarView());
    else if (view === "list") body.append(viewSwitcher(), progressBlock(), listView());
    else body.append(viewSwitcher(), todayView(), progressBlock());
    root.replaceChildren(header(), body);
  }

  paint();
  container.replaceChildren(root);
  mounted = { root };
  return () => unmount();
}

export function unmount() {
  if (!mounted) return;
  mounted.root.remove();
  mounted = null;
}
