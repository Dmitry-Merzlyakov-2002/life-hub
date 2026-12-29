/* v5.34: Quick Capture — «Быстрый ввод за 5 секунд».
   Один текстовый разбор для трёх модулей: Расходы, Планнер, Заметки.
   Никаких side-effects на импорте: файл можно безопасно импортировать в Node (тесты).
   Zero-XSS: весь DOM строится через document.createElement/textContent, SVG — через createElementNS.
   Ленивая загрузка: expenses.js / planner.js / notes.js подтягиваются динамически только в момент сохранения. */

/* v5.47: «мягкая практика английского» (hub_gentle_english_v1) меняет только плейсхолдер.
   Читаем ключ напрямую, чтобы файл оставался без импортов и без side-effects. */
function gentleEnglishOn() {
  try {
    const raw = globalThis.localStorage?.getItem("hub_gentle_english_v1");
    return raw === null || raw === undefined ? true : raw !== "0" && raw !== "false";
  } catch { return true; }
}

/* ---------------- константы ---------------- */

export const CURRENCY_CODES = ["RSD", "EUR", "RUB", "USD", "GEL"];

export const CURRENCY_LABELS = {
  RSD: "дин",
  EUR: "€",
  RUB: "₽",
  USD: "$",
  GEL: "лари"
};

export const CURRENCY_ALIASES = {
  RSD: ["rsd", "дин", "динар", "динара", "динаров", "din", "dinar", "dinars", "рсд"],
  EUR: ["eur", "евро", "euro", "евра", "евр", "€"],
  RUB: ["rub", "руб", "рубль", "рубля", "рублей", "₽"],
  USD: ["usd", "доллар", "доллара", "долларов", "бакс", "бакса", "баксов", "$"],
  GEL: ["gel", "лари", "лар", "₾"]
};

const CURRENCY_SYMBOLS = { "€": "EUR", "$": "USD", "₽": "RUB", "₾": "GEL" };

export const CASH_WORDS = ["нал", "наличные", "наличкой", "наличными", "налом", "кэш", "кеш", "cash"];
export const CARD_WORDS = ["карта", "картой", "карточкой", "безнал", "безналом", "card"];

export const NOTE_FOLDERS = ["main", "books", "movies", "series", "music", "wild_ideas"];

export const NOTE_FOLDER_LABELS = {
  main: "Входящие",
  books: "Книги",
  movies: "Фильмы",
  series: "Сериалы",
  music: "Музыка",
  wild_ideas: "Бредовые идеи"
};

/* «inbox» / «ideas» — дружественные псевдонимы; реальные id берём из notes.js. */
export const NOTE_FOLDER_ALIASES = {
  inbox: "main",
  main: "main",
  ideas: "wild_ideas",
  wild_ideas: "wild_ideas",
  books: "books",
  movies: "movies",
  series: "series",
  music: "music"
};

export const PLANNER_TAG_LIST = ["Личное", "Работа", "Учёба", "Дом", "Покупки"];

/* v5.62: спокойные подсказки валюты для превью, когда курсы ещё не загружены.
   Значение — сколько единиц базовой валюты (RSD) стоит одна единица валюты. */
export const PREVIEW_FALLBACK_RATES = Object.freeze({ RSD: 1, EUR: 117.2, USD: 108.5, RUB: 1.35, GEL: 40 });
export const PREVIEW_RATES_LS = "hub_expenses_rates_v1";

/* v5.62: умная категория — только валидные id категорий Расходов.
   Ключи совпадают с expenses.js: visas, transport_intl, housing, food, furniture,
   connectivity, medical, local_transport, other. */
const EXPENSE_CATEGORY_WORDS = Object.freeze({
  food: ["кофе", "кафе", "еда", "продукт", "продукты", "обед", "ужин", "завтрак", "ресторан", "пицца", "суши", "макси", "maxi", "lidl", "idea", "идея", "маркет", "market", "grocer", "grocery", "food", "coffee", "lunch", "dinner", "хлеб", "молоко", "овощ", "фрукт", "мясо"],
  local_transport: ["такси", "taxi", "автобус", "bus", "трамвай", "метро", "бензин", "топливо", "fuel", "парковка", "каршеринг", "bolt", "yandex"],
  transport_intl: ["билет", "билеты", "самолёт", "самолет", "поезд", "авиа", "plane", "train", "flight", "рейс"],
  housing: ["аренда", "аренду", "квартира", "жильё", "жилье", "rent", "инфостан", "infostan", "коммунал", "электричеств", "electricity", "отопление", "счёт", "счет"],
  connectivity: ["интернет", "internet", "связь", "телефон", "мобильный", "wifi", "подписка", "subscription", "netflix", "spotify", "ai", "chatgpt", "icloud", "google"],
  medical: ["аптека", "pharmacy", "врач", "doctor", "лекарств", "медиц", "клиника", "стоматолог", "анализ"],
  furniture: ["мебель", "техника", "ikea", "икеа", "диван", "стол", "стул", "лампа", "холодильник", "пылесос"],
  visas: ["виза", "визы", "visa", "документ", "паспорт", "mup", "муп", "внж", "permit", "нотариус"]
});

function escapeCategoryWord(value) {
  return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/* Чистая функция: по тексту траты возвращает id категории из expenses.js. */
export function inferExpenseCategory(text) {
  const low = String(text || "").toLowerCase();
  if (!low.trim()) return "other";
  for (const [catId, words] of Object.entries(EXPENSE_CATEGORY_WORDS)) {
    for (const word of words) {
      const re = new RegExp("(?:^|[^\\p{L}])" + escapeCategoryWord(word) + "(?![\\p{L}])", "u");
      if (re.test(low)) return catId;
    }
  }
  return "other";
}

function normalizePreviewRates(rates) {
  const table = rates && typeof rates === "object" ? (rates.rates || rates) : null;
  const out = {};
  for (const code of CURRENCY_CODES) {
    const value = Number(table?.[code]);
    if (Number.isFinite(value) && value > 0) out[code] = value;
  }
  for (const code of CURRENCY_CODES) if (!out[code] && PREVIEW_FALLBACK_RATES[code]) out[code] = PREVIEW_FALLBACK_RATES[code];
  return out;
}

/* Чистая функция: пересчёт суммы в базовую валюту по кэшу курсов Расходов.
   Возвращает число (в единицах валюты) или null, если пересчёт невозможен. */
export function convertPreviewAmount(amount, fromCurrency, baseCurrency, rates) {
  const value = Number(amount);
  if (!Number.isFinite(value)) return null;
  const from = String(fromCurrency || "").toUpperCase();
  const base = String(baseCurrency || "").toUpperCase();
  if (!CURRENCY_CODES.includes(from) || !CURRENCY_CODES.includes(base)) return null;
  if (from === base) return Math.round(value * 100) / 100;
  const table = normalizePreviewRates(rates);
  if (!(table[from] > 0) || !(table[base] > 0)) return null;
  const converted = (value * table[from]) / table[base];
  if (!Number.isFinite(converted)) return null;
  return Math.round(converted * 100) / 100;
}

/* Курсы из кэша Расходов; при отсутствии — спокойные значения по умолчанию. */
export function readPreviewRates(storage) {
  const store = storage || (typeof localStorage !== "undefined" ? localStorage : null);
  if (!store) return { ...PREVIEW_FALLBACK_RATES };
  try {
    const parsed = JSON.parse(store.getItem(PREVIEW_RATES_LS) || "null");
    if (parsed && typeof parsed === "object") return normalizePreviewRates(parsed);
  } catch { /* приватный режим — остаются спокойные курсы */ }
  return { ...PREVIEW_FALLBACK_RATES };
}

export function formatPreviewNumber(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "";
  const rounded = Math.round(number * 100) / 100;
  const text = Number.isInteger(rounded) ? String(rounded) : String(rounded);
  const [whole, cents] = text.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return cents ? `${grouped},${cents}` : grouped;
}

export const BASE_CATEGORY_NAMES = {
  food: "Еда",
  local_transport: "Транспорт",
  transport_intl: "Транспорт",
  housing: "Жильё",
  connectivity: "Связь",
  medical: "Здоровье",
  furniture: "Мебель",
  visas: "Визы",
  other: "Прочее"
};

export const CAPTURE_MODULE_IDS = [
  "reader_en", "planner", "habits", "roadmap", "reader_ru", "translator",
  "pronunciation", "math", "expenses", "notes", "vault", "news", "inspiration"
];

/* ---------------- мелкие утилиты ---------------- */

const MONTHS = {
  января: 1, январь: 1,
  февраля: 2, февраль: 2,
  марта: 3, март: 3,
  апреля: 4, апрель: 4,
  мая: 5, май: 5,
  июня: 6, июнь: 6,
  июля: 7, июль: 7,
  августа: 8, август: 8,
  сентября: 9, сентябрь: 9,
  октября: 10, октябрь: 10,
  ноября: 11, ноябрь: 11,
  декабря: 12, декабрь: 12
};

const MONTH_RE = "января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря";

const UNIT_RE = "г|гр|грамм[\\p{L}]*|кг|килограмм[\\p{L}]*|мг|мл|л|литр[\\p{L}]*|шт|штук[\\p{L}]*|пачк[\\p{L}]*|упаковк[\\p{L}]*|бутылк[\\p{L}]*|банк[\\p{L}]*|коробк[\\p{L}]*|плитк[\\p{L}]*|рулон[\\p{L}]*|мин[\\p{L}]*|час[\\p{L}]*|км|километр[\\p{L}]*|метр[\\p{L}]*|раз|раза|процент[\\p{L}]*|%|стр[\\p{L}]*|страниц[\\p{L}]*";

/* Слова, которые превращают число в единицу измерения/время, а не в сумму. */
const UNIT_TRAP_RE = new RegExp("^\\s*(?:" + UNIT_RE + ")(?![\\p{L}])", "u");
const TIME_TAIL_RE = /^\s*(?:утра|вечера|дня|ночи|час[\p{L}]*)(?![\p{L}])/u;
const TIME_PREV_RE = /(?:^|\s)(?:в|во|около|к|после|at|around|by)\s*$/u;
const INDEX_PREV_RE = /(?:^|\s)(?:глава|главе|урок|урока|том|томе|часть|части|страница|странице|квартал|этаж|подъезд|вариант|номер)\s*$/u;
const MEDIA_AFTER = new Set(["книга", "книги", "книгу", "фильм", "фильма", "фильме", "сериал", "сериала", "альбом", "альбома", "трек", "песня", "песни"]);

function escapeRe(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function wordsRe(words) {
  return new RegExp("(?:^|[^\\p{L}\\p{N}])(?:" + words.map(escapeRe).join("|") + ")(?![\\p{L}\\p{N}])", "u");
}

const CURRENCY_WORD_RE = (() => {
  const all = [];
  for (const list of Object.values(CURRENCY_ALIASES)) for (const word of list) if (/^[\p{L}]+$/u.test(word)) all.push(word);
  all.sort((a, b) => b.length - a.length);
  return wordsRe(all);
})();

const CASH_RE = wordsRe(CASH_WORDS);
const CARD_RE = wordsRe(CARD_WORDS);

function pad2(value) {
  return String(value).padStart(2, "0");
}

export function localISODate(date) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function shiftDays(date, days) {
  const d = new Date(date.getTime());
  d.setDate(d.getDate() + days);
  return d;
}

function capitalize(text) {
  const value = String(text || "").trim();
  if (!value) return "";
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function collapse(text) {
  return String(text || "").replace(/\s+/g, " ").trim();
}

function trimPunct(text) {
  return String(text || "")
    .replace(/^[\s,.;:!?·•–—-]+/u, "")
    .replace(/[\s,.;:·•–—-]+$/u, "")
    .trim();
}

/* ---------------- нормализация произнесённых чисел ---------------- */

const CARDINALS = {
  ноль: 0, один: 1, одна: 1, одно: 1, два: 2, две: 2, три: 3, четыре: 4, пять: 5,
  шесть: 6, семь: 7, восемь: 8, девять: 9,
  десять: 10, одиннадцать: 11, двенадцать: 12, тринадцать: 13, четырнадцать: 14,
  пятнадцать: 15, шестнадцать: 16, семнадцать: 17, восемнадцать: 18, девятнадцать: 19,
  двадцать: 20, тридцать: 30, сорок: 40, пятьдесят: 50, шестьдесят: 60,
  семьдесят: 70, восемьдесят: 80, девяносто: 90,
  сто: 100, двести: 200, триста: 300, четыреста: 400, пятьсот: 500,
  шестьсот: 600, семьсот: 700, восемьсот: 800, девятьсот: 900
};

const THOUSAND_WORDS = new Set(["тысяча", "тысячи", "тысяч", "тыща", "тыщи"]);
const HALF_WORDS = new Set(["половиной", "половина"]);
const TIME_GUARD_WORDS = new Set([
  "час", "часа", "часов", "минута", "минуты", "минут", "день", "дня", "дней",
  "неделя", "недели", "недель", "месяц", "месяца", "месяцев", "год", "года", "лет",
  "раз", "раза", "утра", "вечера", "ночи", "мая", "января", "февраля", "марта",
  "апреля", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"
]);

/* Слова-маркеры даты и времени: после них число читается как «пять», а не как «пять часов». */
const DATE_CUE_WORDS = new Set(["день", "дня", "дней", "неделю", "утра", "вечера", "ночи"]);

function expandShorthand(text) {
  /* v5.60: «1,5 к» с пробелом — тоже тысячи, но только при явной дроби.
     Целое число + предлог «к» («в 5 к врачу») остаётся предлогом. */
  let value = String(text || "").replace(/(\d+[.,]\d+)\s+[кk](?![а-яёa-z])/giu, (match, number) => {
    const num = Number(String(number).replace(",", "."));
    if (!Number.isFinite(num)) return match;
    return String(Math.round(num * 1000 * 100) / 100);
  });
  /* v5.41: «к» — тысячное сокращение только вплотную к числу; «в 5 к врачу» — это предлог. */
  value = value.replace(/(\d+(?:[.,]\d+)?)[кk](?![а-яёa-z])/giu, (match, number) => {
    const num = Number(String(number).replace(",", "."));
    if (!Number.isFinite(num)) return match;
    const scaled = Math.round(num * 1000 * 100) / 100;
    return String(scaled);
  });
  return value;
}

function tokenNumber(token) {
  return Object.prototype.hasOwnProperty.call(CARDINALS, token) ? CARDINALS[token] : null;
}

function groupValue(tokens) {
  let total = 0;
  let current = 0;
  let touched = false;
  let half = false;
  for (const token of tokens) {
    if (THOUSAND_WORDS.has(token)) {
      const base = current || 1;
      total += base * 1000;
      current = 0;
      touched = true;
      continue;
    }
    if (HALF_WORDS.has(token)) { half = true; continue; }
    const value = tokenNumber(token);
    if (value == null) return null;
    current += value;
    touched = true;
  }
  if (!touched) return null;
  let value = total + current;
  if (half) value += 0.5;
  return value;
}

function formatNumber(value) {
  if (!Number.isFinite(value)) return "";
  if (Math.abs(value - Math.round(value)) < 1e-9) return String(Math.round(value));
  return String(Math.round(value * 100) / 100);
}

export function normalizeSpokenNumbers(text) {
  let prepared = expandShorthand(String(text ?? ""));
  /* «полторы тысячи» и «N с половиной» — устойчивые идиомы речи. */
  prepared = prepared.replace(/полтор[аы]\s+тысяч[а-яё]*/giu, "1500");
  prepared = prepared.replace(/\s+с\s+половиной/giu, " половиной");
  const source = prepared;
  const tokens = source.split(/(\s+)/);
  const out = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    const word = token.toLowerCase().replace(/[^\p{L}]/gu, "");
    if (!word) { out.push(token); continue; }
    const isNumberWord = tokenNumber(word) != null || THOUSAND_WORDS.has(word);
    if (!isNumberWord) { out.push(token); continue; }
    /* Собираем последовательность числительных (с «с половиной»). */
    const seq = [];
    let j = i;
    while (j < tokens.length) {
      const candidate = tokens[j];
      const cword = candidate.toLowerCase().replace(/[^\p{L}]/gu, "");
      if (!cword) { break; }
      if (tokenNumber(cword) != null || THOUSAND_WORDS.has(cword) || (HALF_WORDS.has(cword) && seq.length)) {
        seq.push({ raw: candidate, word: cword });
        j += 1;
        if (j < tokens.length && /^\s+$/.test(tokens[j])) {
          const next = (tokens[j + 1] || "").toLowerCase().replace(/[^\p{L}]/gu, "");
          if (tokenNumber(next) != null || THOUSAND_WORDS.has(next) || HALF_WORDS.has(next)) { j += 1; continue; }
        }
        break;
      }
      break;
    }
    if (!seq.length) { out.push(token); continue; }
    const nextIndex = j;
    const following = (tokens[nextIndex + 1] || "").toLowerCase().replace(/[^\p{L}]/gu, "");
    const previous = [...out].reverse().join("").toLowerCase().replace(/[^\p{L}]/gu, "");
    /* v5.41: перед датой/временем числительное произносят словами — «завтра в пять вечера», «через два дня». */
    const guardNext = TIME_GUARD_WORDS.has(following) && !DATE_CUE_WORDS.has(following);
    const guardTime = guardNext && /(?:^|[^\p{L}])в$/u.test(previous);
    const value = groupValue(seq.map(item => item.word));
    if (value == null || guardNext || guardTime) {
      out.push(token);
      continue;
    }
    out.push(formatNumber(value));
    if (nextIndex < tokens.length && /^\s+$/.test(tokens[nextIndex])) out.push(tokens[nextIndex]);
    i = nextIndex;
  }
  return collapse(out.join("")).replace(/\s+/g, " ").trim() || source.trim();
}

/* ---------------- разбор суммы/валюты/способа/даты ---------------- */

function mergeThousands(text) {
  let value = String(text || "");
  /* v5.60: европейские разделители тысяч из голосового ввода —
     «1.500» → 1500, «12.500» → 12500, «1.200.000» → 1200000,
     «1.500,50» → 1500.50. Группы строго по три цифры, поэтому
     десятичные «1.5», «12.50», даты «25.12» и суммы «45,90» не трогаются. */
  value = value.replace(/(^|[^\d.,])(\d{1,3}(?:\.\d{3})+)(?:,(\d{1,2}))?(?!\d)/gu,
    (match, lead, group, cents) => lead + group.replace(/\./g, "") + (cents ? "." + cents : ""));
  /* v5.60: то же для запятой-разделителя тысяч — «1,500» → 1500, «12,500.50» → 12500.50. */
  value = value.replace(/(^|[^\d.,])(\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?(?!\d)/gu,
    (match, lead, group, cents) => lead + group.replace(/,/g, "") + (cents ? "." + cents : ""));
  for (let i = 0; i < 3; i += 1) value = value.replace(/(\d)[ \u00a0](?=\d{3}(?!\d))/g, "$1");
  return value;
}

function currencyFromWord(word) {
  const low = String(word || "").toLowerCase();
  if (!low) return "";
  for (const [code, list] of Object.entries(CURRENCY_ALIASES)) {
    if (list.includes(low)) return code;
  }
  return "";
}

function numberCandidates(text) {
  const re = /\d+(?:[.,]\d+)?/g;
  const out = [];
  let match;
  while ((match = re.exec(text)) !== null) {
    const raw = match[0];
    const start = match.index;
    const end = start + raw.length;
    const before = text.slice(Math.max(0, start - 16), start).toLowerCase();
    const after = text.slice(end, end + 16).toLowerCase();
    const nextWord = (after.match(/^\s*([\p{L}%]+)/u) || [])[1] || "";
    const prevWord = (before.match(/([\p{L}]+)\s*$/u) || [])[1] || "";
    const gluedAfter = /^\s*[€$₽₾]/u.test(after);
    const gluedBefore = /[€$₽₾]\s*$/u.test(before);
    const currencyAdjacent = Boolean(
      gluedAfter || gluedBefore ||
      currencyFromWord(nextWord) || currencyFromWord(prevWord)
    );
    const value = Number(raw.replace(",", "."));
    let trap = "";
    /* v5.60: датой считаем только двузначную пару «25.12»; «1.5» — это сумма. */
    if (!currencyAdjacent && /^\d{2}\.\d{2}$/u.test(raw)) {
      const [dayPart, monthPart] = raw.split(".").map(Number);
      if (dayPart >= 1 && dayPart <= 31 && monthPart >= 1 && monthPart <= 12) trap = "date";
    }
    if (trap) { /* дата DD.MM уже распознана */ }
    else if (/^\s*[:\u2236]/u.test(after) || /[:\u2236]\s*$/u.test(before)) trap = "time";
    /* v5.46: «tomorrow 10am dentist» — это время, а не сумма. */
    else if (/^\s*(?:am|pm)(?![\p{L}])/iu.test(after)) trap = "time";
    else if (UNIT_TRAP_RE.test(after) || TIME_TAIL_RE.test(after)) trap = "unit";
    else if (TIME_PREV_RE.test(before) && value <= 24 && Number.isInteger(value) && !currencyAdjacent) trap = "time";
    else if (INDEX_PREV_RE.test(before)) trap = "index";
    else if (/^\s*[./]\d{1,2}(?![0-9])/u.test(after)) trap = "date";
    else if (MONTHS[nextWord]) trap = "date";
    else if (value >= 1000 && value <= 2099 && MEDIA_AFTER.has(nextWord)) trap = "year";
    out.push({ raw, value, start, end, nextWord, prevWord, currencyAdjacent, trap, before, after });
  }
  return out;
}

function pickAmount(candidates) {
  const free = candidates.filter(item => !item.trap);
  if (!free.length) return null;
  const withCurrency = free.filter(item => item.currencyAdjacent);
  return withCurrency[0] || free[0];
}

function detectCurrency(text, candidate) {
  if (candidate) {
    if (/^\s*[€$₽₾]/u.test(candidate.after)) {
      const symbol = candidate.after.trim().charAt(0);
      if (CURRENCY_SYMBOLS[symbol]) return CURRENCY_SYMBOLS[symbol];
    }
    if (/[€$₽₾]\s*$/u.test(candidate.before)) {
      const symbol = candidate.before.trim().slice(-1);
      if (CURRENCY_SYMBOLS[symbol]) return CURRENCY_SYMBOLS[symbol];
    }
    const near = currencyFromWord(candidate.nextWord) || currencyFromWord(candidate.prevWord);
    if (near) return near;
  }
  const low = String(text || "").toLowerCase();
  for (const [code, list] of Object.entries(CURRENCY_ALIASES)) {
    for (const word of list) {
      if (word.length === 1 && /[€$₽₾]/u.test(word)) {
        if (low.includes(word)) return code;
        continue;
      }
      if (new RegExp("(?:^|[^\\p{L}])" + escapeRe(word) + "(?![\\p{L}])", "u").test(low)) return code;
    }
  }
  return "";
}

function detectMethod(text, fallback) {
  const low = String(text || "").toLowerCase();
  if (CASH_RE.test(low)) return "cash";
  if (CARD_RE.test(low)) return "card";
  return fallback === "cash" ? "cash" : "card";
}

function dateFromDigits(text, now) {
  const dot = text.match(/(?:^|\s)(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?(?![0-9])/u);
  if (dot) {
    const day = Number(dot[1]);
    const month = Number(dot[2]);
    let year = dot[3] ? Number(dot[3]) : now.getFullYear();
    if (dot[3] && dot[3].length === 2) year += 2000;
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      const date = new Date(year, month - 1, day);
      if (!Number.isNaN(date.getTime())) return localISODate(date);
    }
  }
  const monthMatch = text.match(new RegExp("(?:^|\\s)(\\d{1,2})\\s+(" + MONTH_RE + ")(?![\\p{L}])", "u"));
  if (monthMatch) {
    const day = Number(monthMatch[1]);
    const month = MONTHS[monthMatch[2]];
    if (day >= 1 && day <= 31 && month) {
      const date = new Date(now.getFullYear(), month - 1, day);
      if (!Number.isNaN(date.getTime())) return localISODate(date);
    }
  }
  return "";
}

function relativeExpenseDate(text, now) {
  if (/(?:^|\s)позавчера(?![а-яё])/iu.test(text)) return localISODate(shiftDays(now, -2));
  if (/(?:^|\s)вчера(?![а-яё])/iu.test(text)) return localISODate(shiftDays(now, -1));
  if (/(?:^|\s)сегодня(?![а-яё])/iu.test(text)) return localISODate(now);
  /* v5.46: английский ввод — «450 rsd taxi yesterday». */
  if (/(?:^|\s)yesterday(?![\p{L}])/iu.test(text)) return localISODate(shiftDays(now, -1));
  if (/(?:^|\s)today(?![\p{L}])/iu.test(text)) return localISODate(now);
  return "";
}

/* ---------------- категории расходов ---------------- */

const CUSTOM_SYNONYMS = [
  { re: /свадьб|брак|кольц|невест|жених/u, words: ["свадьб", "брак", "кольц", "букет", "невест", "жених", "декор"] },
  { re: /бытов|хоз|уборк|чист/u, words: ["бытов", "хоз", "уборк", "чист", "порошок", "стирк", "губк", "мыло", "бумаг", "dm", "химия"] },
  { re: /одежд|обув|гардероб/u, words: ["одежд", "обув", "гардероб", "кроссовк", "футболк", "джинс", "куртк", "рубашк", "носк", "шапк", "zara", "h&m"] },
  { re: /развлеч|досуг|кино|отдых/u, words: ["развлеч", "досуг", "кино", "отдых", "билет", "концерт", "игр"] },
  { re: /кафе|кофе/u, words: ["кафе", "кофе", "кофейн", "латте", "бариста", "чай"] },
  { re: /подар|праздн|цвет/u, words: ["подар", "праздн", "цвет", "букет"] },
  { re: /спорт|зал|фитнес/u, words: ["спорт", "зал", "фитнес", "трениров", "бассейн", "йог"] },
  { re: /красот|стрижк|салон/u, words: ["красот", "стрижк", "салон", "маникюр", "космет"] },
  { re: /питом|кот|собак/u, words: ["питом", "кот", "собак", "корм", "ветеринар"] }
];

const BASE_CATEGORY_KEYWORDS = {
  food: ["coffee", "lunch", "dinner", "breakfast", "groceries", "grocery", "food", "restaurant", "cafe", "pizza", "sushi", "bread", "milk", "cheese", "meat", "chicken", "fish", "vegetables", "fruit", "apple", "banana", "sugar", "yogurt", "juice", "chocolate", "snack", "bakery", "supermarket", "market", "продукт", "еда", "кофе", "чай", "хлеб", "молоко", "сыр", "мясо", "куриц", "рыба", "овощ", "фрукт", "яблок", "банан", "картош", "макарон", "рис", "гречк", "сахар", "соль", "масло", "йогурт", "творог", "яйц", "лидл", "lidl", "меркатор", "maxi", "idea", "идея", "aroma", "univerexport", "дис", "магазин", "супермаркет", "пекарн", "пицц", "суши", "ресторан", "обед", "ужин", "завтрак", "вода", "сок", "шоколад", "печень", "слад", "морожен", "колбас", "сосиск", "соус", "специи", "мука", "овсян", "каш", "батон", "булк", "кефир", "сметан", "сливк", "орех", "изюм", "мед"],
  local_transport: ["taxi", "bus", "uber", "train", "metro", "parking", "scooter", "такси", "автобус", "трамвай", "троллейбус", "метро", "маршрутк", "проезд", "парковк", "самокат", "каршеринг", "bolt", "car:go", "электричк", "билет"],
  transport_intl: ["flight", "ticket", "airport", "airline", "hotel", "hostel", "luggage", "booking", "самолет", "авиабилет", "аэропорт", "вокзал", "авиакомпан", "ryanair", "wizz", "airserbia", "чемодан", "поезд", "гостиниц", "хостел", "отел", "страховк"],
  housing: ["rent", "apartment", "utilities", "electricity", "mortgage", "аренда", "квартплат", "коммунал", "электричеств", "жкх", "ипотек", "жилье", "ремонт", "счет", "счёт"],
  connectivity: ["internet", "sim", "phone", "mobile", "wifi", "tariff", "интернет", "мобильн", "связь", "телефон", "тариф", "пополн", "sim", "a1", "mts", "telekom", "yettel", "wifi", "подписк"],
  medical: ["pharmacy", "doctor", "meds", "medicine", "clinic", "hospital", "dentist", "pills", "vitamins", "аптека", "лекарств", "таблетк", "врач", "доктор", "клиник", "больниц", "анализ", "медиц", "витамин", "рецепт", "стоматолог", "зуб"],
  furniture: ["ikea", "furniture", "sofa", "table", "chair", "bed", "wardrobe", "mattress", "lamp", "carpet", "мебель", "диван", "стол", "стул", "кроват", "шкаф", "полк", "матрас", "икеа", "ikea", "ламп", "ковер", "тумб"],
  visas: ["visa", "passport", "embassy", "consulate", "documents", "residence", "виза", "визы", "визов", "паспорт", "консульств", "посольств", "документ", "внж", "разрешение", "сбор"],
  other: []
};

function keywordCount(text, keywords) {
  let count = 0;
  for (const keyword of keywords) {
    if (new RegExp("(?:^|[^\\p{L}])" + escapeRe(keyword), "u").test(text)) count += 1;
  }
  return count;
}

export function matchExpenseCategory(text, categories = []) {
  const low = String(text || "").toLowerCase();
  const list = Array.isArray(categories) ? categories.filter(item => item && item.id) : [];
  let best = null;
  for (const category of list) {
    const name = String(category.name || "").toLowerCase();
    let score = 0;
    if (name && low.includes(name)) score += 2;
    for (const group of CUSTOM_SYNONYMS) {
      if (!group.re.test(name)) continue;
      for (const word of group.words) if (low.includes(word)) score += 1;
    }
    if (score > 0 && (!best || score > best.score)) best = { id: String(category.id), score };
  }
  if (best) return best.id;

  let baseBest = null;
  for (const [id, keywords] of Object.entries(BASE_CATEGORY_KEYWORDS)) {
    if (!keywords.length) continue;
    const score = keywordCount(low, keywords);
    if (score > 0 && (!baseBest || score > baseBest.score)) baseBest = { id, score };
  }
  if (baseBest) return baseBest.id;

  const fallback = list.find(item => /проч|друг|other/i.test(String(item.id) + " " + String(item.name || "")));
  return fallback ? String(fallback.id) : "other";
}

function categoryName(catId, categories = []) {
  const list = Array.isArray(categories) ? categories : [];
  const custom = list.find(item => item && String(item.id) === catId);
  if (custom && custom.name) return String(custom.name);
  return BASE_CATEGORY_NAMES[catId] || catId;
}

function cleanExpenseComment(text, amountRaw) {
  let value = " " + String(text || "") + " ";
  value = value.replace(CURRENCY_WORD_RE, " ");
  value = value.replace(/[€$₽]/gu, " ");
  value = value.replace(CASH_RE, " ");
  value = value.replace(CARD_RE, " ");
  value = value.replace(/(?:^|[^\p{L}])(?:сегодня|вчера|позавчера)(?![\p{L}])/giu, " ");
  value = value.replace(/(?:^|[^\p{L}])(?:yesterday|today|last\s+night)(?![\p{L}])/giu, " ");
  value = value.replace(/(?:^|\s)\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?(?![0-9])/gu, " ");
  value = value.replace(new RegExp("(?:^|\\s)\\d{1,2}\\s+(?:" + MONTH_RE + ")(?![\\p{L}])", "gu"), " ");
  if (amountRaw) value = value.replace(String(amountRaw), " ");
  return trimPunct(collapse(value));
}

export function parseQuickExpense(rawText, options = {}) {
  const text = mergeThousands(String(rawText || ""));
  const now = options.now instanceof Date ? options.now : new Date();
  const baseCurrency = CURRENCY_CODES.includes(options.baseCurrency) ? options.baseCurrency : "EUR";
  const categories = Array.isArray(options.categories) ? options.categories : [];
  const lastMethod = options.lastMethod === "cash" ? "cash" : "card";
  const candidates = numberCandidates(text);
  const picked = pickAmount(candidates);
  const value = picked ? picked.value : 0;
  const amountCents = picked ? Math.round(value * 100) : 0;
  const currency = detectCurrency(text, picked) || baseCurrency;
  const method = detectMethod(text, lastMethod);
  const date = relativeExpenseDate(text, now) || dateFromDigits(text, now) || localISODate(now);
  const comment = cleanExpenseComment(text, picked ? picked.raw : "");
  const catId = matchExpenseCategory(comment + " " + text, categories);
  return {
    amountCents,
    amount: picked ? value : 0,
    currency,
    catId,
    catName: categoryName(catId, categories),
    method,
    date,
    comment,
    hasAmount: Boolean(picked) && amountCents > 0
  };
}

/* ---------------- задачи ---------------- */

const ACTION_VERBS = [
  "позвонить", "позвони", "написать", "напиши", "купить", "купи", "оплатить", "оплати",
  "сходить", "сходи", "записаться", "запишись", "сделать", "сделай", "отправить", "отправь",
  "проверить", "проверь", "забрать", "забери", "починить", "почини", "заказать", "закажи",
  "встретить", "встреть", "подготовить", "подготовь", "прочитать", "прочитай", "убрать",
  "убери", "помыть", "помой", "постирать", "постирай", "сдать", "сдай", "узнать", "узнай",
  "найти", "найди", "повторить", "повтори", "дописать", "допиши", "созвониться", "встретиться",
  /* v5.46: английские глаголы — «buy milk», «call mom», «see doctor». */
  "buy", "call", "book", "pay", "visit", "send", "check", "fix", "clean", "pick", "meet", "renew", "order", "return", "see", "write", "read", "finish"
];

const ACTION_RE = wordsRe(ACTION_VERBS.map(word => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));

const WEEKDAYS = [
  { re: /(?:^|\s)(?:в\s+)?(?:понедельник[\p{L}]*|пн)(?![\p{L}])/iu, day: 1 },
  { re: /(?:^|\s)(?:в\s+)?(?:вторник[\p{L}]*|вт)(?![\p{L}])/iu, day: 2 },
  { re: /(?:^|\s)(?:в\s+)?(?:среду|среда|среды|ср)(?![\p{L}])/iu, day: 3 },
  { re: /(?:^|\s)(?:в\s+)?(?:четверг[\p{L}]*|чт)(?![\p{L}])/iu, day: 4 },
  { re: /(?:^|\s)(?:в\s+)?(?:пятниц[\p{L}]*|пт)(?![\p{L}])/iu, day: 5 },
  { re: /(?:^|\s)(?:в\s+)?(?:суббот[\p{L}]*|сб)(?![\p{L}])/iu, day: 6 },
  { re: /(?:^|\s)(?:в\s+)?(?:воскресень[\p{L}]*|вс)(?![\p{L}])/iu, day: 0 },
  /* v5.46: английские дни недели — «next monday dentist». */
  { re: /(?:^|\s)(?:next\s+)?(?:monday|mon)(?![\p{L}])/iu, day: 1 },
  { re: /(?:^|\s)(?:next\s+)?(?:tuesday|tue)(?![\p{L}])/iu, day: 2 },
  { re: /(?:^|\s)(?:next\s+)?(?:wednesday|wed)(?![\p{L}])/iu, day: 3 },
  { re: /(?:^|\s)(?:next\s+)?(?:thursday|thu)(?![\p{L}])/iu, day: 4 },
  { re: /(?:^|\s)(?:next\s+)?(?:friday|fri)(?![\p{L}])/iu, day: 5 },
  { re: /(?:^|\s)(?:next\s+)?(?:saturday|sat)(?![\p{L}])/iu, day: 6 },
  { re: /(?:^|\s)(?:next\s+)?(?:sunday|sun)(?![\p{L}])/iu, day: 0 }
];

const TAG_KEYWORDS = {
  "Работа": ["работ", "проект", "созвон", "встреч", "офис", "клиент", "митинг", "отчет", "отчёт", "дедлайн", "коллег", "начальник", "собеседован", "презентац", "смена", "work", "job", "office", "client", "meeting", "deadline", "boss", "shift"],
  "Учёба": ["учёб", "учеб", "ielts", "экзамен", "урок", "курс", "лекци", "домашк", "английск", "слова", "конспект", "задани", "тест", "повторить", "повтори", "study", "exam", "lesson", "course", "homework", "lecture", "test", "practice"],
  "Дом": ["дом", "уборк", "помыть", "постирать", "посуд", "пылесос", "ремонт", "готовк", "приготов", "мусор", "полить", "кот", "собак", "clean", "laundry", "dishes", "vacuum", "repair", "cook", "trash", "water"],
  "Покупки": ["купить", "покупк", "магазин", "продукт", "заказать", "заказ", "аптек", "buy", "shop", "shopping", "groceries", "market", "store", "order", "pharmacy"]
};

/* v5.46: явные хештеги английского ввода важнее догадок по словам. */
const TAG_HASHTAGS = Object.freeze({ work: "Работа", job: "Работа", study: "Учёба", school: "Учёба", home: "Дом", house: "Дом", buy: "Покупки", shopping: "Покупки", groceries: "Покупки", personal: "Личное" });

function tagForTask(text) {
  const low = String(text || "").toLowerCase();
  const hashRe = /#([\p{L}\p{N}_-]{1,32})/gu;
  let hashMatch;
  while ((hashMatch = hashRe.exec(low)) !== null) {
    const mapped = TAG_HASHTAGS[hashMatch[1]];
    if (mapped) return mapped;
  }
  for (const tag of PLANNER_TAG_LIST) {
    const keywords = TAG_KEYWORDS[tag];
    if (!keywords) continue;
    for (const keyword of keywords) {
      if (new RegExp("(?:^|[^\\p{L}])" + escapeRe(keyword), "u").test(low)) return tag;
    }
  }
  return "Личное";
}

function weekdayDate(text, now) {
  for (const item of WEEKDAYS) {
    if (!item.re.test(text)) continue;
    const delta = (item.day - now.getDay() + 7) % 7;
    return localISODate(shiftDays(now, delta));
  }
  return "";
}

function taskDate(text, now) {
  if (/(?:^|\s)послезавтра(?![\p{L}])/iu.test(text)) return localISODate(shiftDays(now, 2));
  if (/(?:^|\s)завтра(?![\p{L}])/iu.test(text)) return localISODate(shiftDays(now, 1));
  if (/(?:^|\s)сегодня(?![\p{L}])/iu.test(text)) return localISODate(now);
  const throughWeek = text.match(/через\s+неделю/iu);
  if (throughWeek) return localISODate(shiftDays(now, 7));
  /* v5.46: «in 2 days», «in 3 weeks», «next week». */
  const inDays = text.match(/(?:^|\s)in\s+(\d+)\s*(day|days|week|weeks)(?![\p{L}])/iu);
  if (inDays) {
    const count = Number(inDays[1]) || 0;
    const weeks = /^week/iu.test(inDays[2]);
    return localISODate(shiftDays(now, weeks ? count * 7 : count));
  }
  if (/(?:^|\s)next\s+week(?![\p{L}])/iu.test(text)) return localISODate(shiftDays(now, 7));
  if (/(?:^|\s)tomorrow(?![\p{L}])/iu.test(text)) return localISODate(shiftDays(now, 1));
  if (/(?:^|\s)today(?![\p{L}])/iu.test(text)) return localISODate(now);
  const through = text.match(/через\s+(\d+)\s*(день|дня|дней|недел[\p{L}]*)/iu);
  if (through) {
    const count = Number(through[1]);
    const unit = through[2].toLowerCase();
    const days = unit.startsWith("недел") ? count * 7 : count;
    return localISODate(shiftDays(now, days));
  }
  const weekday = weekdayDate(text, now);
  if (weekday) return weekday;
  const digits = dateFromDigits(text, now);
  if (digits) return digits;
  return localISODate(now);
}

export function extractQuickTime(text) {
  const source = String(text || "");
  /* v5.46: «10am», «9:30 pm» — английский формат времени. */
  const meridiem = source.match(/(?:^|\s)(\d{1,2})(?::(\d{2}))?\s*(am|pm)(?![\p{L}])/iu);
  if (meridiem) {
    let hour = Number(meridiem[1]);
    const minute = Number(meridiem[2] || 0);
    const tail = String(meridiem[3]).toLowerCase();
    if (tail === "pm" && hour < 12) hour += 12;
    if (tail === "am" && hour === 12) hour = 0;
    if (hour <= 23 && minute <= 59) return `${pad2(hour)}:${pad2(minute)}`;
  }
  const colon = source.match(/(?:^|\s)(\d{1,2}):(\d{2})(?=\s|$|\s*(?:am|pm))/u);
  if (colon) {
    const hour = Number(colon[1]);
    const minute = Number(colon[2]);
    if (hour <= 23 && minute <= 59) return `${pad2(hour)}:${pad2(minute)}`;
  }
  const dotted = source.match(/(?:^|\s)в\s+(\d{1,2})[.](\d{2})(?=\s|$)/u);
  if (dotted) {
    const hour = Number(dotted[1]);
    const minute = Number(dotted[2]);
    if (hour <= 23 && minute <= 59) return `${pad2(hour)}:${pad2(minute)}`;
  }
  const worded = source.match(/(?:^|\s)(?:в|at)\s+(\d{1,2})(?:\s*(?:часов|часа|час))?(?:\s*(утра|вечера|дня|ночи))?(?=\s|$)/iu);
  if (worded) {
    let hour = Number(worded[1]);
    const tail = worded[2] || "";
    if ((tail === "вечера" || tail === "дня") && hour < 12) hour += 12;
    if (tail === "ночи" && hour === 12) hour = 0;
    if (hour <= 23) return `${pad2(hour)}:00`;
  }
  return "";
}

function stripTaskTokens(text) {
  let value = " " + String(text || "") + " ";
  value = value.replace(/(?:^|[^\p{L}])(?:главное|важно)(?![\p{L}])/giu, " ");
  value = value.replace(/[!]+/g, " ");
  value = value.replace(/(?:^|[^\p{L}])(?:послезавтра|завтра|сегодня)(?![\p{L}])/giu, " ");
  /* v5.46: английские служебные слова не попадают в заголовок дела. */
  value = value.replace(/(?:^|[^\p{L}])(?:today|tomorrow|tonight|yesterday)(?![\p{L}])/giu, " ");
  value = value.replace(/(?:^|[^\p{L}])(?:main|important|urgent)(?![\p{L}])/giu, " ");
  value = value.replace(/(?:^|\s)in\s+\d+\s*(?:day|days|week|weeks)(?![\p{L}])/giu, " ");
  value = value.replace(/(?:^|\s)next\s+(?:week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun)(?![\p{L}])/giu, " ");
  value = value.replace(/(?:^|\s)\d{1,2}(?::\d{2})?\s*(?:am|pm)(?![\p{L}])/giu, " ");
  value = value.replace(/(?:^|\s)at\s+\d{1,2}(?::\d{2})?(?![0-9])/giu, " ");
  value = value.replace(/#[\p{L}\p{N}_-]{1,32}/gu, " ");
  value = value.replace(/через\s+неделю/giu, " ");
  value = value.replace(/через\s+\d+\s*(?:день|дня|дней|недел[\p{L}]*)/giu, " ");
  for (const item of WEEKDAYS) value = value.replace(item.re, " ");
  value = value.replace(/(?:^|\s)(?:в\s+)?\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?(?![0-9])/gu, " ");
  value = value.replace(new RegExp("(?:^|\\s)(?:в\\s+)?\\d{1,2}\\s+(?:" + MONTH_RE + ")(?![\\p{L}])", "gu"), " ");
  value = value.replace(/(?:^|\s)в\s+\d{1,2}[:.]\d{2}(?![0-9])/gu, " ");
  value = value.replace(/(?:^|\s)\d{1,2}:\d{2}(?![0-9])/gu, " ");
  value = value.replace(/(?:^|\s)в\s+\d{1,2}(?:\s*(?:часов|часа|час))?(?:\s*(?:утра|вечера|дня|ночи))?(?![0-9])/gu, " ");
  return trimPunct(collapse(value));
}

export function parseQuickTask(rawText, options = {}) {
  const text = String(rawText || "");
  const now = options.now instanceof Date ? options.now : new Date();
  const title = capitalize(stripTaskTokens(text)) || "Дело";
  const isMain = /!|(?:^|[^\p{L}])(?:главное|важно|main|important|urgent)(?![\p{L}])/iu.test(text);
  return {
    title,
    date: taskDate(text, now),
    time: extractQuickTime(text),
    tag: tagForTask(text),
    isMain
  };
}

/* ---------------- заметки ---------------- */

const FOLDER_KEYWORDS = [
  { folder: "series", re: /(?:^|[^\p{L}])(?:сериал[\p{L}]*|аниме|series|tv\s+show)(?![\p{L}])/iu },
  { folder: "movies", re: /(?:^|[^\p{L}])(?:фильм[\p{L}]*|кино|посмотреть|movie|movies|film|films)(?![\p{L}])/iu },
  { folder: "books", re: /(?:^|[^\p{L}])(?:книг[\p{L}]*|почитать|роман|автор|book|books|novel|author)(?![\p{L}])/iu },
  { folder: "music", re: /(?:^|[^\p{L}])(?:музык[\p{L}]*|трек|песн[\p{L}]*|альбом|послушать|music|song|album|track)(?![\p{L}])/iu },
  { folder: "wild_ideas", re: /(?:^|[^\p{L}])(?:идея|идеи|мысль|бредов[\p{L}]*|idea|ideas|thought)(?![\p{L}])/iu }
];

function noteFolder(text) {
  for (const item of FOLDER_KEYWORDS) if (item.re.test(text)) return item.folder;
  return "main";
}

function extractTags(text) {
  const tags = [];
  const re = /#([\p{L}\p{N}_-]{1,32})/gu;
  let match;
  while ((match = re.exec(String(text || ""))) !== null) {
    const tag = match[1].toLowerCase();
    if (tag && !tags.includes(tag)) tags.push(tag);
  }
  return tags;
}

/* v5.41: Safari < 16.4 не поддерживает lookbehind — режем границы предложений вручную. */
function splitSentenceParts(text) {
  const marked = String(text || "").replace(/([.!?;])\s+/gu, "$1\u0001");
  return marked.split(/[\u0001\n]+/u).filter(part => part !== "");
}

function noteTitleAndBody(text) {
  const withoutTags = String(text || "").replace(/#[\p{L}\p{N}_-]{1,32}/gu, " ");
  const clean = collapse(withoutTags);
  if (!clean) return { title: "Заметка", body: "" };
  const first = splitSentenceParts(clean)[0] || clean;
  const title = first.length > 80 ? first.slice(0, 80).trim() : first;
  const body = clean.slice(first.length).trim();
  return { title: title || "Заметка", body };
}

export function parseQuickNote(rawText, options = {}) {
  const text = String(rawText || "");
  const folderSource = String(options.rawText || text);
  const { title, body } = noteTitleAndBody(text);
  let folder = NOTE_FOLDER_ALIASES[noteFolder(folderSource)] || "main";
  if (!NOTE_FOLDERS.includes(folder)) folder = "main";
  if (folder === "secret") folder = "main";
  return {
    title: title || "Заметка",
    body,
    folder,
    tags: extractTags(text).concat(extractTags(folderSource).filter(tag => !extractTags(text).includes(tag)))
  };
}

/* ---------------- определение режима ---------------- */

const MODE_PREFIXES = [
  { mode: "word", re: /^(?:слово|перевод|word|define|translate)(?![\p{L}])[\s:,-]+/iu },
  { mode: "habit", re: /^(?:отметь|отметить|привычка|привычку|сделал[аи]?|выполнил[аи]?|выпил[аи]?|habit|done|check)(?![\p{L}])[\s:,-]*/iu },
  { mode: "note", re: /^(?:бредовая\s+идея|посмотреть\s+фильм|заметка|запиши|мысль|идея|книга|почитать|фильм|кино|сериал|музыка|трек|песня|альбом|послушать)(?![\p{L}])[\s:,-]*/iu },
  /* v5.46: английские префиксы заметок требуют двоеточия — «book a flight» остаётся делом. */
  { mode: "note", re: /^(?:note|idea|movie|film|book|quote)\s*:\s*/iu },
  { mode: "expense", re: /^(?:расход[ыа]?|трата|потратил[аи]?|заплатил[аи]?|купил[аи]?\s+за|чек)(?![\p{L}])[\s:,-]*/iu },
  { mode: "task", re: /^(?:в\s+планнер|дело|задача|напомни(?:ть)?|надо|нужно|план|сделать)(?![\p{L}])[\s:,-]*/iu }
];

function matchPrefix(text) {
  const source = String(text || "").trim();
  let best = null;
  for (const item of MODE_PREFIXES) {
    const match = source.match(item.re);
    if (!match) continue;
    const length = match[0].length;
    if (!best || length > best.length) best = { mode: item.mode, length, text: source.slice(length).trim() };
  }
  return best || { mode: "", length: 0, text: source };
}

function hasTaskTimeCue(text) {
  /* v5.46: английские маркеры времени превращают фразу в дело, а не в расход. */
  if (/(?:^|\s)(?:today|tomorrow|tonight|yesterday)(?![\p{L}])/iu.test(text)) return true;
  if (/(?:^|\s)in\s+\d+\s*(?:day|days|week|weeks)(?![\p{L}])/iu.test(text)) return true;
  if (/(?:^|\s)next\s+(?:week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun)(?![\p{L}])/iu.test(text)) return true;
  if (/(?:^|\s)\d{1,2}(?::\d{2})?\s*(?:am|pm)(?![\p{L}])/iu.test(text)) return true;
  if (/(?:^|\s)at\s+\d{1,2}(?::\d{2})?(?![0-9])/u.test(text)) return true;
  if (/(?:^|\s)в\s+\d{1,2}(?:[:.]\d{1,2})?/u.test(text)) return true;
  if (/(?:^|\s)\d{1,2}:\d{2}(?=\s|$)/u.test(text)) return true;
  if (/(?:^|\s)(?:сегодня|завтра|послезавтра)(?![\p{L}])/iu.test(text)) return true;
  if (/через\s+\d+\s*(?:день|дня|дней|недел[\p{L}]*)|через\s+неделю/iu.test(text)) return true;
  for (const item of WEEKDAYS) if (item.re.test(text)) return true;
  if (/(?:^|\s)\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?(?![0-9])/u.test(text)) return true;
  if (new RegExp("(?:^|\\s)\\d{1,2}\\s+(?:" + MONTH_RE + ")(?![\\p{L}])", "u").test(text)) return true;
  return false;
}

export function detectCaptureMode(rawText, options = {}) {
  const forced = String(options.forcedMode || "");
  if (forced === "expense" || forced === "task" || forced === "note" || forced === "habit" || forced === "word") return forced;
  const text = String(rawText || "").trim();
  if (!text) return "note";
  const prefix = options.prefixInfo || matchPrefix(text);
  if (prefix.mode) return prefix.mode;
  const candidates = numberCandidates(mergeThousands(text));
  const free = candidates.filter(item => !item.trap);
  if (free.length) {
    const withCurrency = free.some(item => item.currencyAdjacent);
    if (withCurrency) return "expense";
    /* v5.41: «завтра в 10 врач» — дело: маркер времени без валюты больше не даёт расход. */
    if (hasTaskTimeCue(text)) return "task";
    const verb = ACTION_RE.test(text.toLowerCase());
    if (verb) return "task";
    return "expense";
  }
  if (hasTaskTimeCue(text) || ACTION_RE.test(text.toLowerCase())) return "task";
  if (/#[\p{L}\p{N}_-]{1,32}/u.test(text)) return "note";
  if (FOLDER_KEYWORDS.some(item => item.re.test(text))) return "note";
  return "note";
}

function confidenceFor(mode, text) {
  const prefix = matchPrefix(text);
  if (prefix.mode === mode) return 0.95;
  if (mode === "expense") {
    const candidates = numberCandidates(mergeThousands(text));
    return candidates.some(item => !item.trap && item.currencyAdjacent) ? 0.85 : 0.6;
  }
  if (mode === "task") return hasTaskTimeCue(text) ? 0.75 : 0.55;
  if (mode === "habit" || mode === "word") return 0.9;
  return /#[\p{L}\p{N}_-]{1,32}/u.test(text) ? 0.7 : 0.45;
}

/* ---------------- v5.46: режим «Привычка» ---------------- */

export const HABIT_TRIGGERS = [
  "отметь", "отметить", "отмечаю", "привычка", "привычку", "привычки",
  "сделал", "сделала", "сделали", "выполнил", "выполнила", "выпил", "выпила",
  "habit", "done", "check"
];

const HABIT_TRIGGER_RE = new RegExp("^(?:" + HABIT_TRIGGERS.join("|") + ")(?![\\p{L}])[\\s:,-]*", "iu");

export function queryFromHabitText(rawText) {
  let value = String(rawText ?? "").trim();
  for (let guard = 0; guard < 4; guard += 1) {
    const match = value.match(HABIT_TRIGGER_RE);
    if (!match || !match[0]) break;
    value = value.slice(match[0].length);
  }
  return collapse(value).replace(/^[«"']+|[»"']+$/gu, "").trim();
}

export function parseQuickHabit(rawText) {
  const query = queryFromHabitText(rawText);
  return { query, hasQuery: Boolean(query), label: "Привычка" };
}

const RU_ENDINGS_RE = /(?:ами|ями|ого|его|ому|ему|ыми|ими|ах|ях|ов|ев|ой|ей|ый|ий|ая|яя|ое|ее|ые|ие|ам|ям|ом|ем|а|я|о|е|ы|и|у|ю|ь)$/u;

function stemOf(value) {
  const word = String(value || "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  if (word.length <= 3) return word;
  const stem = word.replace(RU_ENDINGS_RE, "");
  return stem.length >= 3 ? stem : word;
}

/* Мягкое сопоставление: «воду» находит «Вода». */
export function matchHabitQuery(query, habits = []) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return null;
  const qStem = stemOf(q);
  let best = null;
  let bestScore = 0;
  for (const habit of Array.isArray(habits) ? habits : []) {
    if (!habit || !habit.name) continue;
    const name = String(habit.name).toLowerCase();
    const nStem = stemOf(name);
    let score = 0;
    if (name === q) score = 100;
    else if (name.startsWith(q) || q.startsWith(name)) score = 80 + Math.min(name.length, q.length);
    else if (name.includes(q) || q.includes(name)) score = 60 + Math.min(name.length, q.length);
    else if (qStem && nStem && (nStem.startsWith(qStem) || qStem.startsWith(nStem))) score = 40 + Math.min(nStem.length, qStem.length);
    if (score > bestScore) {
      bestScore = score;
      best = habit;
    }
  }
  return best;
}

/* ---------------- v5.46: режим «Слово» ---------------- */

const WORD_PREFIX_RE = /^(?:слово|перевод|word|define|translate)(?![\p{L}])[\s:,-]+/iu;

export function parseQuickWord(rawText) {
  const source = String(rawText ?? "").trim().replace(WORD_PREFIX_RE, "");
  const cleaned = source.replace(/[«»"'`]/g, " ").replace(/\s+/g, " ").trim();
  const first = cleaned.split(/[\s,;.!?]+/u).filter(Boolean)[0] || "";
  return { query: first, text: cleaned, hasQuery: Boolean(first), label: "Слово" };
}

export function parseQuickInput(rawText, options = {}) {
  const raw = String(rawText ?? "").trim();
  const normalized = normalizeSpokenNumbers(raw);
  const prefix = matchPrefix(normalized);
  const mode = detectCaptureMode(normalized, { ...options, prefixInfo: prefix });
  const workText = prefix.text;
  const expense = parseQuickExpense(workText, options);
  const task = parseQuickTask(workText, options);
  const note = parseQuickNote(workText, { ...options, rawText: normalized });
  /* v5.46: новые режимы разбираются тем же проходом. */
  const habit = parseQuickHabit(prefix.mode === "habit" ? normalized : workText);
  const word = parseQuickWord(prefix.mode === "word" ? normalized : workText);
  return {
    mode,
    raw,
    confidence: Math.max(0, Math.min(1, Number(confidenceFor(mode, normalized).toFixed(2)))),
    expense,
    task,
    note,
    habit,
    word
  };
}

export function detectCaptureModeText(rawText, options = {}) {
  return detectCaptureMode(normalizeSpokenNumbers(String(rawText ?? "")), options);
}

/* ---------------- launch actions (Android shortcuts / manifest) ---------------- */

const QUICK_MODES = new Set(["expense", "task", "note", "habit", "word"]);
const MODULE_IDS = new Set(CAPTURE_MODULE_IDS);

function readParam(params, key) {
  try { return params.get(key) || ""; } catch { return ""; }
}

export function parseLaunchAction(search) {
  let params;
  if (search instanceof URLSearchParams) params = search;
  else {
    const raw = String(search ?? "").trim();
    if (!raw) return null;
    try { params = new URLSearchParams(raw.replace(/^\?/, "")); } catch { return null; }
  }
  const quick = readParam(params, "quick").toLowerCase();
  if (QUICK_MODES.has(quick)) return { type: "quick", mode: quick };
  const moduleId = readParam(params, "module").toLowerCase();
  if (MODULE_IDS.has(moduleId)) {
    const tabRaw = readParam(params, "tab").toLowerCase();
    const tab = /^[a-z0-9_-]{1,24}$/.test(tabRaw) ? tabRaw : "";
    return { type: "module", moduleId, tab };
  }
  return null;
}

/* ---------------- быстрый формат для тостов ---------------- */

export function formatQuickMoney(amountCents, currency) {
  const cents = Number(amountCents);
  if (!Number.isFinite(cents)) return "";
  const value = cents / 100;
  const text = Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100);
  return `${text} ${CURRENCY_LABELS[currency] || currency || ""}`.trim();
}

export function readCaptureOptions(storage) {
  const store = storage || (typeof localStorage !== "undefined" ? localStorage : null);
  const fallback = { baseCurrency: "EUR", categories: [], lastMethod: "card" };
  if (!store) return fallback;
  try {
    const prefs = JSON.parse(store.getItem("hub_expenses_prefs_v1") || "null") || {};
    const method = store.getItem("hub_quick_last_method_v1") || prefs.lastMethod || "card";
    return {
      baseCurrency: CURRENCY_CODES.includes(prefs.baseCurrency) ? prefs.baseCurrency : fallback.baseCurrency,
      categories: Array.isArray(prefs.categories) ? prefs.categories : [],
      lastMethod: method === "cash" ? "cash" : "card"
    };
  } catch { return fallback; }
}

/* ---------------- UI-контроллер ---------------- */

const UI_EXAMPLES = "Примеры: «450 дин кофе», «завтра в 14 врач», «фильм Сталкер»";

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = String(value);
    else if (key === "text") node.textContent = String(value);
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key === "on") for (const [name, handler] of Object.entries(value)) node.addEventListener(name, handler);
    else if (typeof value === "boolean") { if (value) node.setAttribute(key, ""); }
    else node.setAttribute(key, String(value));
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function iconNode(iconFactory, name, size) {
  try {
    const icon = typeof iconFactory === "function" ? iconFactory(name, size) : null;
    if (icon) return icon;
  } catch { /* иконка не критична */ }
  return null;
}

function parseAmountInput(value) {
  const clean = String(value || "").replace(/\s+/g, "").replace(",", ".");
  if (!clean) return null;
  const num = Number(clean);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num * 100);
}

function relativeWord(iso, now) {
  const today = localISODate(now);
  if (iso === today) return "сегодня";
  if (iso === localISODate(shiftDays(now, 1))) return "завтра";
  if (iso === localISODate(shiftDays(now, 2))) return "послезавтра";
  return iso.split("-").reverse().slice(0, 2).join(".");
}

export function mountQuickCapture(host, deps = {}) {
  if (!host || typeof document === "undefined") return { open() {}, close() {}, focus() {}, destroy() {}, refresh() {} };
  const notify = typeof deps.notify === "function" ? deps.notify : () => {};
  const onSaved = typeof deps.onSaved === "function" ? deps.onSaved : () => {};
  const iconFactory = deps.icon || null;
  const restingPlaceholder = "Трата, дело, заметка или слово…";

  const state = {
    text: "",
    mode: "",
    forcedMode: "",
    parsed: null,
    listening: false,
    rec: null,
    overrides: {},
    amountDraft: "",
    open: false,
    saving: false,
    /* v5.46: кэш привычек и словаря, чтобы превью не мигало при каждом вводе. */
    habitCache: null,
    habitReady: false,
    habitGen: 0,
    habitPick: "",
    wordQuery: "",
    wordData: null,
    wordReady: false,
    wordGen: 0,
    wordSaving: false,
    wordSaved: false
  };

  const input = el("input", {
    type: "text",
    class: "hub-quick-input",
    id: "hub-quick-input",
    "data-testid": "hub-quick-input",
    placeholder: restingPlaceholder,
    autocomplete: "off",
    "aria-label": "Быстрый ввод"
  });
  const clearBtn = el("button", { type: "button", class: "hub-quick-clear", "data-testid": "hub-quick-clear", "aria-label": "Очистить", text: "×" });
  clearBtn.hidden = true;
  const micBtn = el("button", { type: "button", class: "hub-quick-mic", "data-testid": "hub-quick-mic", "aria-label": "Голосовой ввод", "aria-pressed": "false" });
  const micIcon = iconNode(iconFactory, "mic", 18);
  if (micIcon) micBtn.append(micIcon);
  const row = el("div", { class: "hub-quick-row" }, input, clearBtn, micBtn);
  const preview = el("div", { class: "hub-quick-preview", "data-testid": "hub-quick-preview" });
  preview.hidden = true;
  const root = el("div", { class: "hub-quick-bar" }, row, preview);
  host.append(root);

  const SR = typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition || null) : null;
  if (!SR) micBtn.hidden = true;

  function currentOptions() {
    const options = readCaptureOptions(deps.storage || undefined);
    return { ...options, now: new Date(), forcedMode: state.forcedMode || null, baseCurrency: deps.baseCurrency || options.baseCurrency };
  }

  function currentParsed() {
    if (!state.text.trim()) return null;
    return parseQuickInput(state.text, currentOptions());
  }

  function effectiveMode(parsed) {
    if (!parsed) return state.mode || "note";
    return state.forcedMode || (QUICK_MODES.has(state.mode) ? state.mode : parsed.mode);
  }

  function expenseView(parsed) {
    const exp = { ...parsed.expense };
    if (state.overrides.currency) exp.currency = state.overrides.currency;
    if (state.overrides.method) exp.method = state.overrides.method;
    if (state.overrides.date) exp.date = state.overrides.date;
    if (state.overrides.catId) { exp.catId = state.overrides.catId; const custom = (currentOptions().categories || []).find(item => String(item.id) === exp.catId); exp.catName = custom?.name || BASE_CATEGORY_NAMES[exp.catId] || exp.catId; }
    if (state.overrides.amountCents) { exp.amountCents = state.overrides.amountCents; exp.amount = exp.amountCents / 100; exp.hasAmount = true; }
    /* v5.62: если парсер не узнал категорию — спокойно уточняем её по словам
       траты, оставаясь только на валидных id категорий Расходов. */
    if (String(exp.catId || "") === "other") {
      const inferred = inferExpenseCategory(exp.comment || state.text);
      if (inferred && inferred !== "other") {
        exp.catId = inferred;
        const custom = (currentOptions().categories || []).find(item => String(item.id) === inferred);
        exp.catName = custom?.name || BASE_CATEGORY_NAMES[inferred] || inferred;
      }
    }
    return exp;
  }

  /* v5.62: живая строка превью — сумма, валютная подсказка и категория. */
  function previewMetaLine(parsed) {
    const exp = expenseView(parsed);
    if (!exp.hasAmount || !Number.isFinite(Number(exp.amountCents))) return null;
    const currency = String(exp.currency || "").toUpperCase();
    const base = String(currentOptions().baseCurrency || currency || "RSD").toUpperCase();
    const amount = Number(exp.amountCents) / 100;
    const parts = [`${formatPreviewNumber(amount)} ${currency}`.trim()];
    if (currency && base && currency !== base) {
      const converted = convertPreviewAmount(amount, currency, base, readPreviewRates());
      if (converted !== null) parts.push(`≈ ${formatPreviewNumber(converted)} ${base}`);
    }
    const catName = String(exp.catName || BASE_CATEGORY_NAMES[exp.catId] || "").trim();
    if (catName) parts.push(catName);
    return el("p", {
      class: "hub-quick-preview-meta",
      "data-testid": "hub-quick-preview-meta",
      text: parts.join(" · ")
    });
  }

  function taskView(parsed) {
    const task = { ...parsed.task };
    if (state.overrides.date) task.date = state.overrides.date;
    if (state.overrides.time != null) task.time = state.overrides.time;
    if (state.overrides.tag) task.tag = state.overrides.tag;
    if (state.overrides.isMain != null) task.isMain = state.overrides.isMain;
    return task;
  }

  function noteView(parsed) {
    const note = { ...parsed.note, tags: [...parsed.note.tags] };
    if (state.overrides.folder && state.overrides.folder !== "secret") note.folder = state.overrides.folder;
    return note;
  }

  function modeButtons() {
    const modes = [["expense", "Расход"], ["task", "Дело"], ["note", "Заметка"], ["habit", "Привычка"], ["word", "Слово"]];
    const wrap = el("div", { class: "hub-quick-modes", role: "tablist", "aria-label": "Тип записи" });
    const active = state.forcedMode || (state.parsed ? state.parsed.mode : "note");
    for (const [mode, label] of modes) {
      const btn = el("button", {
        type: "button",
        class: "hub-quick-mode" + (mode === active ? " is-active" : ""),
        role: "tab",
        "aria-selected": mode === active ? "true" : "false",
        "data-mode": mode,
        text: label,
        on: { click: () => { state.forcedMode = mode; state.overrides = {}; state.amountDraft = ""; render(); input.focus(); } }
      });
      wrap.append(btn);
    }
    return wrap;
  }

  function chip(label, handler, extra = "") {
    return el("button", {
      type: "button",
      class: "hub-quick-chip" + (extra ? " " + extra : ""),
      text: label,
      on: { click: handler }
    });
  }

  function renderExpense(parsed) {
    const exp = expenseView(parsed);
    const chips = el("div", { class: "hub-quick-chips", role: "group", "aria-label": "Расход" });
    const moneyLabel = exp.hasAmount ? formatQuickMoney(exp.amountCents, exp.currency) : "Сумма";
    if (exp.hasAmount) {
      chips.append(chip(moneyLabel, () => {
        const index = CURRENCY_CODES.indexOf(exp.currency);
        state.overrides.currency = CURRENCY_CODES[(index + 1) % CURRENCY_CODES.length];
        render();
      }, "hub-quick-amount"));
    } else {
      const amountInput = el("input", {
        type: "text",
        inputmode: "decimal",
        class: "hub-quick-amount-input",
        "data-testid": "hub-quick-amount-input",
        "aria-label": "Сумма расхода",
        placeholder: "Сумма",
        value: state.amountDraft,
        on: {
          input: event => {
            state.amountDraft = event.target.value;
            const cents = parseAmountInput(state.amountDraft);
            if (cents) state.overrides.amountCents = cents; else delete state.overrides.amountCents;
            /* Поле суммы не перерисовываем: иначе фокус терялся бы на каждой цифре. */
          }
        }
      });
      chips.append(amountInput);
      /* v5.41: валюту можно сменить и при ручном вводе суммы — раньше выбора не было. */
      chips.append(chip(CURRENCY_LABELS[exp.currency] || exp.currency || "RSD", () => {
        const index = CURRENCY_CODES.indexOf(exp.currency);
        state.overrides.currency = CURRENCY_CODES[(index + 1) % CURRENCY_CODES.length];
        render();
      }, "hub-quick-currency"));
    }
    chips.append(chip(exp.catName || "Категория", () => {
      const options = currentOptions();
      const list = options.categories && options.categories.length ? options.categories : Object.keys(BASE_CATEGORY_NAMES).map(id => ({ id, name: BASE_CATEGORY_NAMES[id] }));
      const index = Math.max(0, list.findIndex(item => String(item.id) === exp.catId));
      const next = list[(index + 1) % list.length];
      if (next) state.overrides.catId = String(next.id);
      render();
    }, "hub-quick-cat"));
    chips.append(chip(exp.method === "cash" ? "Наличные" : "Карта", () => {
      state.overrides.method = exp.method === "cash" ? "card" : "cash";
      render();
    }, "hub-quick-method"));
    const dateLabel = exp.date === localISODate(new Date()) ? "Сегодня" : relativeWord(exp.date, new Date());
    chips.append(chip(dateLabel, () => {
      const today = localISODate(new Date());
      const yesterday = localISODate(shiftDays(new Date(), -1));
      state.overrides.date = exp.date === today ? yesterday : today;
      render();
    }, "hub-quick-date"));
    const comment = exp.comment ? el("p", { class: "hub-quick-comment", text: exp.comment }) : null;
    const meta = previewMetaLine(parsed);
    return [chips, meta, comment].filter(Boolean);
  }

  function renderTask(parsed) {
    const task = taskView(parsed);
    const chips = el("div", { class: "hub-quick-chips", role: "group", "aria-label": "Дело" });
    const now = new Date();
    const dateLabel = relativeWord(task.date, now);
    chips.append(chip(dateLabel, () => {
      const today = localISODate(now);
      const tomorrow = localISODate(shiftDays(now, 1));
      const plus2 = localISODate(shiftDays(now, 2));
      /* v5.41: без дублей — «сегодня» больше не залипает на одном значении. */
      const order = [...new Set([today, tomorrow, plus2, task.date])];
      const index = order.indexOf(task.date);
      state.overrides.date = order[(index + 1) % order.length];
      render();
    }, "hub-quick-date"));
    if (task.time) chips.append(chip(task.time, () => { state.overrides.time = ""; render(); }, "hub-quick-time"));
    chips.append(chip(task.tag || "Личное", () => {
      const index = PLANNER_TAG_LIST.indexOf(task.tag);
      state.overrides.tag = PLANNER_TAG_LIST[(index + 1) % PLANNER_TAG_LIST.length];
      render();
    }, "hub-quick-tag"));
    chips.append(chip(task.isMain ? "Главное" : "Обычное", () => {
      state.overrides.isMain = !task.isMain;
      render();
    }, "hub-quick-main"));
    return [chips, el("p", { class: "hub-quick-comment", text: task.title })];
  }

  function renderNote(parsed) {
    const note = noteView(parsed);
    const wrap = el("div", { class: "hub-quick-folders", role: "group", "aria-label": "Папка заметки" });
    for (const folder of NOTE_FOLDERS) {
      const btn = el("button", {
        type: "button",
        class: "hub-quick-chip" + (folder === note.folder ? " is-active" : ""),
        text: NOTE_FOLDER_LABELS[folder],
        on: { click: () => { state.overrides.folder = folder; render(); } }
      });
      wrap.append(btn);
    }
    const parts = [wrap];
    if (note.tags.length) {
      const tags = el("div", { class: "hub-quick-chips" });
      for (const tag of note.tags) tags.append(el("span", { class: "hub-quick-tag-chip", text: "#" + tag }));
      parts.push(tags);
    }
    parts.push(el("p", { class: "hub-quick-comment", text: note.title }));
    if (note.body) parts.push(el("p", { class: "hub-quick-body", text: note.body }));
    return parts;
  }

  /* ---------- v5.46: привычки и слова ---------- */

  function habitList() {
    if (state.habitCache) return state.habitCache;
    state.habitCache = [];
    const loader = deps.listHabits;
    if (typeof loader !== "function") {
      state.habitReady = true;
      return state.habitCache;
    }
    const gen = (state.habitGen || 0) + 1;
    state.habitGen = gen;
    Promise.resolve()
      .then(() => loader(localISODate(new Date())))
      .then(list => {
        if (state.habitGen !== gen || !host.isConnected) return;
        state.habitCache = Array.isArray(list) ? list : [];
        state.habitReady = true;
        render();
      })
      .catch(() => {
        if (state.habitGen !== gen) return;
        state.habitCache = [];
        state.habitReady = true;
        render();
      });
    return state.habitCache;
  }

  function habitView(parsed) {
    const list = habitList();
    const picked = state.habitPick ? list.find(item => String(item.id) === String(state.habitPick)) : null;
    const query = parsed && parsed.habit ? parsed.habit.query : "";
    const match = picked || matchHabitQuery(query, list);
    return { list, match, ready: Boolean(state.habitReady), query };
  }

  function renderHabit(parsed) {
    const view = habitView(parsed);
    if (!view.ready) return [el("p", { class: "hub-quick-hint", text: "Загружаю привычки…" })];
    if (!view.match) return [el("p", { class: "hub-quick-hint", text: "Подходящая привычка не найдена" })];
    const habit = view.match;
    const count = Number(habit.count) || 0;
    const goal = Math.max(1, Number(habit.goal) || 1);
    const next = Math.min(goal, count + 1);
    const chips = el("div", { class: "hub-quick-chips", role: "group", "aria-label": "Привычка" });
    chips.append(chip(`${habit.name} · ${count}/${goal} → ${next}/${goal}`, () => {
      const index = view.list.findIndex(item => String(item.id) === String(habit.id));
      const nextHabit = view.list[(index + 1) % view.list.length];
      if (nextHabit) state.habitPick = String(nextHabit.id);
      render();
    }, "hub-quick-habit"));
    if (!habit.scheduled) chips.append(el("span", { class: "hub-quick-tag-chip", text: "вне расписания" }));
    const parts = [chips];
    parts.push(el("p", { class: "hub-quick-comment", text: habit.name }));
    return parts;
  }

  function wordView(parsed) {
    const query = parsed && parsed.word ? String(parsed.word.query || "") : "";
    if (!query) return { query, ready: true, data: null };
    if (state.wordQuery === query) return { query, ready: Boolean(state.wordReady), data: state.wordData || null };
    state.wordQuery = query;
    state.wordData = null;
    state.wordReady = false;
    const loader = deps.lookupWord;
    if (typeof loader !== "function") {
      state.wordReady = true;
      return { query, ready: true, data: null };
    }
    const gen = (state.wordGen || 0) + 1;
    state.wordGen = gen;
    Promise.resolve()
      .then(() => loader(query))
      .then(result => {
        if (state.wordGen !== gen || !host.isConnected) return;
        state.wordData = result || null;
        state.wordReady = true;
        render();
      })
      .catch(() => {
        if (state.wordGen !== gen) return;
        state.wordData = null;
        state.wordReady = true;
        render();
      });
    return { query, ready: false, data: null };
  }

  function renderWord(parsed) {
    const view = wordView(parsed);
    if (!view.query) return [el("p", { class: "hub-quick-hint", text: "Например: «слово mitigate»" })];
    if (!view.ready) return [el("p", { class: "hub-quick-hint", text: "Ищу в словаре…" })];
    const data = view.data;
    if (!data) return [el("p", { class: "hub-quick-hint", text: "Слово не найдено в офлайн-словаре" })];
    const parts = [];
    const head = el("div", { class: "hub-quick-chips", role: "group", "aria-label": "Слово" });
    head.append(el("span", { class: "hub-quick-tag-chip", text: String(data.lemma || view.query) }));
    if (data.ipa) head.append(el("span", { class: "hub-quick-tag-chip", text: String(data.ipa) }));
    parts.push(head);
    const translation = data.bestTranslation || data.ruTranslation || data.translation || "";
    if (translation) parts.push(el("p", { class: "hub-quick-comment", text: String(translation) }));
    if (data.enDef) parts.push(el("p", { class: "hub-quick-body", text: String(data.enDef) }));
    const actions = el("div", { class: "hub-quick-chips" });
    const saveLabel = state.wordSaved ? "★ В словаре" : "★ В словарь (SRS)";
    const srsBtn = el("button", {
      type: "button",
      class: "hub-quick-chip" + (state.wordSaved ? " is-active" : ""),
      "data-testid": "hub-quick-word-srs",
      text: saveLabel,
      on: {
        click: () => {
          void (async () => {
            if (state.wordSaving || state.wordSaved) return;
            state.wordSaving = true;
            try {
              /* v5.84: «Слово» из быстрого захвата идёт в единую очередь двух баз. */
              const enqueue = deps.enqueueUnknownWord;
              if (typeof enqueue === "function") await enqueue({ lemma: data.lemma || view.query, word: data.lemma || view.query, ru: translation, translation, source: "quick_capture", intakeSource: "quick_capture" });
              else if (typeof deps.saveWordCard === "function") await deps.saveWordCard({ lemma: data.lemma || view.query, word: data.lemma || view.query, translation, tags: ["quick_capture"] });
              state.wordSaved = true;
              notify("Слово добавлено в словарь");
            } catch (error) {
              notify("Не удалось добавить: " + (error?.message || "попробуйте позже"));
            } finally {
              state.wordSaving = false;
              render();
            }
          })();
        }
      }
    });
    actions.append(srsBtn);
    actions.append(el("button", {
      type: "button",
      class: "hub-quick-chip",
      "data-testid": "hub-quick-word-open",
      text: "Открыть в Переводчике →",
      on: {
        click: () => {
          const query = String(data.lemma || view.query);
          if (typeof deps.openTranslator === "function") { deps.openTranslator(query); return; }
          try { window.location.hash = "#translator?q=" + encodeURIComponent(query); } catch { /* переход не критичен */ }
        }
      }
    }));
    parts.push(actions);
    return parts;
  }

  function renderHint() {
    return el("p", { class: "hub-quick-hint", text: UI_EXAMPLES });
  }

  function renderActions() {
    const cancel = el("button", { type: "button", class: "hub-quick-cancel", "data-testid": "hub-quick-cancel", text: "Отмена", on: { click: () => reset(true) } });
    const save = el("button", { type: "button", class: "hub-quick-save", "data-testid": "hub-quick-save", text: "Записать", on: { click: () => { void submit(); } } });
    save.disabled = state.saving;
    return el("div", { class: "hub-quick-actions" }, cancel, save);
  }

  function render() {
    state.parsed = currentParsed();
    const hasText = Boolean(state.text.trim());
    clearBtn.hidden = !hasText;
    const expanded = hasText || state.open || state.listening;
    preview.hidden = !expanded;
    if (!expanded) { preview.replaceChildren(); return; }
    const children = [];
    if (!hasText) {
      if (state.listening) {
        children.push(el("p", { class: "hub-quick-voice-status", "data-testid": "hub-quick-voice-status", text: "Слушаю… скажите трату, дело или заметку" }));
      } else {
        if (state.forcedMode) children.push(modeButtons());
        children.push(renderHint());
      }
    } else {
      const mode = effectiveMode(state.parsed);
      children.push(modeButtons());
      if (mode === "expense") children.push(...renderExpense(state.parsed));
      else if (mode === "task") children.push(...renderTask(state.parsed));
      else if (mode === "habit") children.push(...renderHabit(state.parsed));
      else if (mode === "word") children.push(...renderWord(state.parsed));
      else children.push(...renderNote(state.parsed));
    }
    children.push(renderActions());
    preview.replaceChildren(...children);
  }

  /* v5.55: сохранение и «Отмена» могут закрыть внешний лист, а очистка поля — нет. */
  function reset(blur = false, requestClose = true) {
    state.text = "";
    state.forcedMode = "";
    state.mode = "";
    state.overrides = {};
    state.amountDraft = "";
    state.open = false;
    state.habitPick = "";
    state.wordQuery = "";
    state.wordData = null;
    state.wordReady = false;
    state.wordSaved = false;
    input.value = "";
    if (blur) input.blur();
    render();
    if (requestClose) { try { deps.onClose?.(); } catch { /* закрытие не критично */ } }
  }

  function focus() {
    state.open = true;
    render();
    try { input.focus({ preventScroll: true }); } catch { input.focus(); }
  }

  function open(mode) {
    if (QUICK_MODES.has(mode)) { state.forcedMode = mode; state.mode = mode; }
    focus();
  }

  async function submit() {
    if (state.saving) return;
    const parsed = state.parsed || currentParsed();
    if (!parsed) return;
    const mode = effectiveMode(parsed);
    state.saving = true;
    try {
      if (mode === "expense") {
        const exp = expenseView(parsed);
        if (!exp.hasAmount) { notify("Добавьте сумму расхода"); return; }
        const { addQuickExpense } = await import("./modules/expenses.js");
        const result = await addQuickExpense({
          amountCents: exp.amountCents,
          currency: exp.currency,
          catId: exp.catId,
          date: exp.date,
          comment: exp.comment,
          method: exp.method,
          type: "one"
        });
        if (result && result.ok === false) { notify("Расход не записан: " + (result.error || "попробуйте ещё раз")); return; }
        notify(`Расход записан: ${formatQuickMoney(exp.amountCents, exp.currency)} · ${exp.catName}`);
      } else if (mode === "task") {
        const task = taskView(parsed);
        const { addQuickPlannerTask } = await import("./modules/planner.js");
        const result = await addQuickPlannerTask({ title: task.title, date: task.date, time: task.time, tag: task.tag, isMain: task.isMain });
        if (result && result.ok === false) { notify("Дело не добавлено: " + (result.error || "попробуйте ещё раз")); return; }
        notify(`Дело добавлено на ${relativeWord(task.date, new Date())}`);
      } else if (mode === "habit") {
        const view = habitView(parsed);
        if (!view.match) { notify("Подходящая привычка не найдена"); return; }
        const habit = view.match;
        if (typeof deps.stepHabit !== "function") { notify("Привычки недоступны"); return; }
        const result = await deps.stepHabit(habit, 1);
        if (result && result.ok === false) { notify("Привычка не отмечена: " + (result.error || "попробуйте ещё раз")); return; }
        const count = Math.min(Math.max(1, Number(habit.goal) || 1), (Number(habit.count) || 0) + 1);
        notify(`${habit.name} · ${count}/${Math.max(1, Number(habit.goal) || 1)}`);
        state.habitCache = null;
        state.habitReady = false;
      } else if (mode === "word") {
        const word = parsed.word || { query: "" };
        const data = state.wordData || null;
        if (!word.query) { notify("Введите слово"); return; }
        if (typeof deps.saveWordCard === "function") {
          try {
            const quickLemma = (data && data.lemma) || word.query, quickRu = (data && (data.bestTranslation || data.ruTranslation)) || "";
            const enqueueQuick = deps.enqueueUnknownWord;
            if (typeof enqueueQuick === "function") await enqueueQuick({ lemma: quickLemma, word: quickLemma, ru: quickRu, translation: quickRu, source: "quick_capture", intakeSource: "quick_capture" });
            else await deps.saveWordCard({ lemma: quickLemma, word: quickLemma, translation: quickRu, tags: ["quick_capture"] });
            notify("Слово добавлено в словарь");
          } catch (error) {
            notify("Не удалось добавить: " + (error?.message || "попробуйте позже"));
            return;
          }
        }
      } else {
        const note = noteView(parsed);
        const { addQuickNote } = await import("./modules/notes.js");
        const result = await addQuickNote({ title: note.title, body: note.body, folder: note.folder, tags: note.tags });
        if (result && result.ok === false) { notify("Заметка не сохранена: " + (result.error || "попробуйте ещё раз")); return; }
        notify(`Заметка сохранена · ${NOTE_FOLDER_LABELS[note.folder] || "Входящие"}`);
      }
      reset(false);
      try { onSaved(); } catch { /* обновление Хаба не критично */ }
    } catch (error) {
      notify("Не удалось записать: " + (error?.message || "попробуйте позже"));
    } finally {
      state.saving = false;
      render();
    }
  }

  /* ---------- голос ---------- */

  function stopVoice() {
    if (state.rec) {
      try { state.rec.abort(); } catch { /* уже остановлен */ }
      state.rec = null;
    }
    state.listening = false;
    input.placeholder = restingPlaceholder;
    micBtn.setAttribute("aria-pressed", "false");
    micBtn.classList.remove("is-listening");
    root.classList.remove("is-listening");
    render();
  }

  function voiceDiag(code) {
    try { deps.diag?.("voice", "err", String(code || "unknown")); } catch { /* журнал не критичен */ }
  }
  function voiceErrorMessage(code) {
    if (code === "not-allowed" || code === "service-not-allowed") return "Нет доступа к микрофону — разрешите его в настройках сайта Chrome";
    if (code === "audio-capture") return "Микрофон занят или недоступен";
    if (code === "network") return "Для голосового ввода нужен интернет";
    if (code === "no-speech") return "Речь не распознана — попробуйте ещё раз";
    return "Голосовой ввод недоступен (" + code + ")";
  }
  function pausePlaybackForVoice() {
    const pb = deps.playback;
    if (!pb) return;
    try { if (typeof pb.duck === "function") pb.duck(true); } catch { /* звук не блокирует голос */ }
    try {
      if (typeof pb.pause === "function") pb.pause();
      else if (typeof pb.pauseAll === "function") pb.pauseAll();
    } catch { /* звук не блокирует голос */ }
  }
  async function warmMicForVoice() {
    try {
      const getUserMedia = globalThis.navigator?.mediaDevices?.getUserMedia;
      if (typeof getUserMedia !== "function") return false;
      const stream = await getUserMedia.call(globalThis.navigator.mediaDevices, { audio: true });
      if (!stream) return false;
      for (const track of stream.getTracks?.() || []) { try { track.stop(); } catch { /* дорожка уже закрыта */ } }
      return true;
    } catch { return false; }
  }

  function startVoice(retry = false) {
    if (!SR) { notify("Голосовой ввод недоступен в этом браузере"); return; }
    if (state.listening) { stopVoice(); return; }
    try {
      const rec = new SR();
      rec.lang = "ru-RU";
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.continuous = false;
      const base = state.text.trim();
      rec.onresult = event => {
        if (!host.isConnected) return;
        let finalText = "";
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          if (result.isFinal) finalText += result[0].transcript;
          else interim += result[0].transcript;
        }
        const spoken = collapse(base + " " + (finalText || interim));
        state.text = spoken;
        input.value = spoken;
        render();
      };
      rec.onerror = event => {
        const code = String(event?.error || "unknown");
        voiceDiag(code);
        const message = voiceErrorMessage(code);
        stopVoice();
        if (!retry && (code === "not-allowed" || code === "service-not-allowed")) {
          void warmMicForVoice().then(ok => {
            if (ok) startVoice(true);
            else notify(message);
          });
          return;
        }
        notify(message);
      };
      rec.onend = () => { stopVoice(); };
      state.rec = rec;
      state.listening = true;
      input.placeholder = "Слушаю… скажите трату, дело или заметку";
      micBtn.setAttribute("aria-pressed", "true");
      micBtn.classList.add("is-listening");
      root.classList.add("is-listening");
      pausePlaybackForVoice();
      render();
      rec.start();
    } catch {
      stopVoice();
      if (!retry) {
        void warmMicForVoice().then(ok => {
          if (ok) startVoice(true);
          else notify("Голосовой ввод не запустился");
        });
      } else {
        notify("Голосовой ввод не запустился");
      }
    }
  }

  /* ---------- события ---------- */

  const onInput = () => {
    state.text = input.value;
    state.overrides = {};
    /* v5.41: ручная сумма не должна становиться «призраком» после правки текста. */
    if (!String(input.value || "").trim()) {
      state.amountDraft = "";
    } else if (state.amountDraft) {
      const cents = parseAmountInput(state.amountDraft);
      if (cents) state.overrides.amountCents = cents;
      else state.amountDraft = "";
    }
    const parsed = currentParsed();
    state.mode = parsed ? parsed.mode : "";
    render();
  };
  const onKeyDown = event => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submit();
    } else if (event.key === "Escape") {
      stopVoice();
      reset(true);
    }
  };
  const onClear = () => reset(false, false);
  const onMic = () => startVoice();
  const onFocus = () => { state.open = true; render(); };
  const onBlur = () => {
    state.open = false;
    setTimeout(() => { if (state.listening) { render(); return; } if (!input.matches(":focus")) render(); }, 120);
  };
  const onPageHide = () => stopVoice();

  input.addEventListener("input", onInput);
  input.addEventListener("keydown", onKeyDown);
  input.addEventListener("focus", onFocus);
  input.addEventListener("blur", onBlur);
  clearBtn.addEventListener("click", onClear);
  micBtn.addEventListener("click", onMic);
  if (typeof window !== "undefined") window.addEventListener("pagehide", onPageHide);

  render();

  return {
    open,
    focus,
    close: () => reset(true),
    refresh: render,
    stopVoice,
    startVoice,
    get mode() { return state.forcedMode || ""; },
    destroy() {
      stopVoice();
      input.removeEventListener("input", onInput);
      input.removeEventListener("keydown", onKeyDown);
      input.removeEventListener("focus", onFocus);
      input.removeEventListener("blur", onBlur);
      clearBtn.removeEventListener("click", onClear);
      micBtn.removeEventListener("click", onMic);
      if (typeof window !== "undefined") window.removeEventListener("pagehide", onPageHide);
      root.remove();
    }
  };
}
