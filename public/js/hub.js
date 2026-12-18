/* v4.0 Life Hub — лаунчер личного офлайн-комплекса.
   Инварианты:
   - приложение всегда стартует в Английском Ридере; Хаб — отдельный слой поверх;
   - тяжёлые модули подключаются только динамическим import() по клику, с кэшем экземпляра;
   - каждый модуль живёт в своей теме: documentElement.dataset.module + данные из settings.moduleThemes;
   - вся разметка строится через createElement / textContent (Zero-XSS);
   - «Цитата дня» показывается ровно один раз за календарные сутки. */

import {
  THEME_IDS, MODULE_IDS, DEFAULT_MODULE_THEMES, MODULE_THEMES_LS,
  getModuleTheme, setModuleTheme, normalizeModuleThemes
} from "./storage.js";
import { createCloudSync } from "./cloud_sync.js";
import {
  buildBackupEntries, createZipBlob, readUsbBackupState, writeUsbBackupState, usbBackupDue,
  shouldRemindUsbBackup, registerBackupProvider, USB_INTERVAL_OPTIONS, USB_SNOOZE_MS,
  BACKUP_FILENAME, localDayKey, readJsonLS, writeJsonLS
} from "./backup_usb.js";
import { ZipArchive } from "./zip.js";

export { getModuleTheme, setModuleTheme, normalizeModuleThemes, shouldRemindUsbBackup, MODULE_IDS, DEFAULT_MODULE_THEMES };

export const HUB_GROUPS = Object.freeze([
  { id: "daily", title: "Ежедневное" },
  { id: "tools", title: "Инструменты и чтение" },
  { id: "personal", title: "Личное и знания" }
]);

export const HUB_MODULES = Object.freeze([
  { id: "reader_en", icon: "📖", title: "Книги EN", group: "daily", stage: 1, state: "active", kind: "reader", subtitle: "Английский ридер · ежедневный вход" },
  { id: "roadmap", icon: "🗺️", title: "Roadmap", group: "daily", stage: 1, state: "active", kind: "module", entry: "roadmap", subtitle: "Маршрут B2 → C1 · 1–2 дела в день" },
  { id: "expenses", icon: "💳", title: "Расходы", group: "daily", stage: 2, state: "active", kind: "module", entry: "expenses", subtitle: "Кошелёк пары · курсы и статистика" },
  { id: "habits", icon: "✅", title: "Привычки", group: "daily", stage: 2, state: "active", kind: "module", entry: "habits", subtitle: "Серии · теплокарта · фокус дня" },
  { id: "reader_ru", icon: "📚", title: "Книги RU", group: "tools", stage: 3, state: "soon", subtitle: "Русский ридер" },
  { id: "translator", icon: "🔤", title: "Переводчик", group: "tools", stage: 3, state: "soon", subtitle: "Офлайн-словари" },
  { id: "pronunciation", icon: "🎙️", title: "Произношение", group: "tools", stage: 3, state: "soon", subtitle: "Слух и голос" },
  { id: "notes", icon: "📝", title: "Заметки", group: "tools", stage: 4, state: "soon", subtitle: "Секретная папка" },
  { id: "vault", icon: "🔐", title: "Сейф и Карты", group: "personal", stage: 4, state: "soon", subtitle: "Документы и скидки" },
  { id: "news", icon: "🌍", title: "Новости · 10 сфер", group: "personal", stage: 4, state: "soon", subtitle: "Спокойный дайджест" },
  { id: "inspiration", icon: "🖼️", title: "Вдохновение", group: "personal", stage: 4, state: "soon", subtitle: "Сохранённые цитаты" },
  { id: "math", icon: "∑", title: "Живая математика", group: "personal", stage: 1, state: "active", kind: "module", entry: "math", subtitle: "Перельман · офлайн-книга" }
]);

export const HUB_MODULES_BY_ID = Object.freeze(Object.fromEntries(HUB_MODULES.map(m => [m.id, m])));
export const HUB_MODULE_COUNT = HUB_MODULES.length;

/* Тяжёлые модули: только по клику. Ключ — entry из HUB_MODULES. */
const MODULE_LOADERS = Object.freeze({
  roadmap: () => import("./modules/roadmap.js"),
  expenses: () => import("./modules/expenses.js"),
  habits: () => import("./modules/habits.js"),
  math: () => import("./modules/math_embed.js")
});

export const DAILY_QUOTE_DATE_LS = "hub_daily_quote_date";
export const DAILY_QUOTE_PREF_LS = "hub_daily_quote_pref";
export const INSPIRATION_LS = "hub_inspiration_v1";

/* ---------- «Цитата дня»: вшитая офлайн-коллекция ---------- */
export const DAILY_QUOTES = Object.freeze([
  { text: "Лучший способ отомстить — не уподобляться.", author: "Марк Аврелий", source: "Размышления", motif: "engraving" },
  { text: "Не растрачивай остаток жизни на мысли о других людях, если это не служит общему благу.", author: "Марк Аврелий", source: "Размышления", motif: "archive" },
  { text: "Не действуй так, будто тебе предстоит жить тысячу лет.", author: "Марк Аврелий", source: "Размышления", motif: "pda" },
  { text: "Мы страдаем чаще в воображении, чем в реальности.", author: "Сенека", source: "Нравственные письма к Луцилию", motif: "lake" },
  { text: "Пока мы откладываем жизнь, она проходит.", author: "Сенека", source: "Нравственные письма к Луцилию", motif: "archive" },
  { text: "Не потому мы не решаемся, что трудно; потому и трудно, что не решаемся.", author: "Сенека", source: "Нравственные письма к Луцилию", motif: "engraving" },
  { text: "Нет попутного ветра для того, кто не знает, куда плыть.", author: "Сенека", source: "", motif: "lake" },
  { text: "Тот, кто везде, — нигде.", author: "Сенека", source: "Нравственные письма к Луцилию", motif: "pda" },
  { text: "Учимся не для школы, а для жизни.", author: "Сенека", source: "", motif: "archive" },
  { text: "Не события расстраивают людей, а их мнение о событиях.", author: "Эпиктет", source: "Энхиридион", motif: "engraving" },
  { text: "Сначала скажи себе, кем ты хочешь быть, затем делай то, что должен.", author: "Эпиктет", source: "Беседы", motif: "dune" },
  { text: "Нельзя дважды войти в одну и ту же реку.", author: "Гераклит", source: "Фрагменты", motif: "lake" },
  { text: "Характер — это судьба.", author: "Гераклит", source: "Фрагменты", motif: "pda" },
  { text: "Пока дышим — надеемся.", author: "Цицерон", source: "", motif: "archive" },
  { text: "Лови день, меньше всего веря грядущему.", author: "Гораций", source: "Оды", motif: "dune" },
  { text: "Я знаю, что ничего не знаю.", author: "Сократ", source: "по Платону", motif: "engraving" },
  { text: "Учиться и не размышлять — напрасно; размышлять и не учиться — опасно.", author: "Конфуций", source: "Лунь юй", motif: "archive" },
  { text: "Путь в тысячу ли начинается с одного шага.", author: "Лао-цзы", source: "Дао дэ цзин", motif: "lake" },
  { text: "Знающий других — умён; знающий себя — прозорлив.", author: "Лао-цзы", source: "Дао дэ цзин", motif: "engraving" },
  { text: "Все несчастья людей происходят от того, что они не умеют спокойно сидеть в своей комнате.", author: "Блез Паскаль", source: "Мысли", motif: "archive" },
  { text: "Я мыслю, следовательно, существую.", author: "Рене Декарт", source: "Рассуждение о методе", motif: "engraving" },
  { text: "Не плакать, не смеяться, но понимать.", author: "Бенедикт Спиноза", source: "Политический трактат", motif: "pda" },
  { text: "Имей мужество пользоваться собственным умом.", author: "Иммануил Кант", source: "Что такое Просвещение?", motif: "dune" },
  { text: "Талант попадает в цель, в которую никто не может попасть; гений — в цель, которую никто не видит.", author: "Артур Шопенгауэр", source: "Мир как воля и представление", motif: "engraving" },
  { text: "Жизнь можно понять только назад, но жить надо вперёд.", author: "Сёрен Кьеркегор", source: "Дневники", motif: "lake" },
  { text: "Кто сражается с монстрами, пусть следит, чтобы самому не стать монстром.", author: "Фридрих Ницше", source: "По ту сторону добра и зла", motif: "pda" },
  { text: "Тот, у кого есть зачем жить, вынесет почти любое как.", author: "Фридрих Ницше", source: "Сумерки идолов", motif: "engraving" },
  { text: "Моя жизнь была полна несчастий, большинства из которых не случилось.", author: "Мишель Монтень", source: "Опыты", motif: "archive" },
  { text: "Если я видел дальше других, то потому, что стоял на плечах гигантов.", author: "Исаак Ньютон", source: "письмо Роберту Гуку", motif: "orbit" },
  { text: "Невежество чаще порождает уверенность, чем знание.", author: "Чарльз Дарвин", source: "Происхождение человека", motif: "dune" },
  { text: "В жизни нет ничего, чего стоило бы бояться, есть только то, что нужно понять.", author: "Мария Кюри", source: "", motif: "orbit" },
  { text: "Настоящее принадлежит им; будущее, ради которого я действительно работал, — моё.", author: "Никола Тесла", source: "", motif: "orbit" },
  { text: "Первый принцип — вы не должны обманывать себя, а обмануть себя проще всего.", author: "Ричард Фейнман", source: "Речь в Калтехе, 1974", motif: "engraving" },
  { text: "Чего я не могу создать, того я не понимаю.", author: "Ричард Фейнман", source: "запись на доске", motif: "orbit" },
  { text: "Воображение важнее знания.", author: "Альберт Эйнштейн", source: "интервью, 1929", motif: "orbit" },
  { text: "Гений — это один процент вдохновения и девяносто девять процентов пота.", author: "Томас Эдисон", source: "", motif: "pda" },
  { text: "Я не терпел поражений. Я просто нашёл десять тысяч способов, которые не работают.", author: "Томас Эдисон", source: "", motif: "archive" },
  { text: "Границы моего языка — границы моего мира.", author: "Людвиг Витгенштейн", source: "Логико-философский трактат", motif: "engraving" },
  { text: "В глубине зимы я наконец понял, что внутри меня — непобедимое лето.", author: "Альбер Камю", source: "Возвращение в Типасу", motif: "dune" },
  { text: "Нужно представлять себе Сизифа счастливым.", author: "Альбер Камю", source: "Миф о Сизифе", motif: "lake" },
  { text: "Я всегда воображал, что рай будет похож на библиотеку.", author: "Хорхе Луис Борхес", source: "", motif: "archive" },
  { text: "Время — река, унесшая меня, но эта река — я сам.", author: "Хорхе Луис Борхес", source: "Новое опровержение времени", motif: "lake" },
  { text: "Успех — это движение от неудачи к неудаче без потери энтузиазма.", author: "Уинстон Черчилль", source: "", motif: "pda" },
  { text: "Никогда, никогда, никогда не сдавайтесь.", author: "Уинстон Черчилль", source: "речь, 1941", motif: "engraving" },
  { text: "Если вы идёте через ад, продолжайте идти.", author: "Уинстон Черчилль", source: "", motif: "dune" },
  { text: "Пусть всё случится с тобой: красота и ужас. Только иди.", author: "Райнер Мария Рильке", source: "Часослов", motif: "engraving" },
  { text: "Живите вопросами сейчас. Не ищите ответов, которых не можете вынести.", author: "Райнер Мария Рильке", source: "Письма к молодому поэту", motif: "archive" },
  { text: "Весь мир — театр, а люди в нём — актёры.", author: "Уильям Шекспир", source: "Как вам это понравится", motif: "pda" },
  { text: "Это не в наших звёздах, а в нас самих.", author: "Уильям Шекспир", source: "Юлий Цезарь", motif: "orbit" },
  { text: "Краткость — душа ума.", author: "Уильям Шекспир", source: "Гамлет", motif: "archive" },
  { text: "Мы в ответе за тех, кого приручили.", author: "Антуан де Сент-Экзюпери", source: "Маленький принц", motif: "dune" },
  { text: "Мир ломает каждого, но многие становятся сильнее в сломанных местах.", author: "Эрнест Хемингуэй", source: "Прощай, оружие!", motif: "engraving" },
  { text: "Через двадцать лет вы будете больше разочарованы тем, чего не сделали.", author: "Марк Твен", source: "", motif: "pda" },
  { text: "Живи так, будто умрёшь завтра. Учись так, будто будешь жить вечно.", author: "Махатма Ганди", source: "", motif: "lake" },
  { text: "Красота спасёт мир.", author: "Фёдор Достоевский", source: "Идиот", motif: "engraving" },
  { text: "Человек есть тайна. Её надо разгадать, и ежели будешь её разгадывать всю жизнь, не говори, что потерял время.", author: "Фёдор Достоевский", source: "письмо брату", motif: "archive" },
  { text: "Краткость — сестра таланта.", author: "Антон Чехов", source: "письмо брату", motif: "pda" },
  { text: "В человеке всё должно быть прекрасно: и лицо, и одежда, и душа, и мысли.", author: "Антон Чехов", source: "Дядя Ваня", motif: "dune" },
  { text: "Если хочешь, чтобы у тебя было мало времени, — ничего не делай.", author: "Антон Чехов", source: "письмо", motif: "archive" },
  { text: "Все счастливые семьи похожи друг на друга, каждая несчастливая семья несчастлива по-своему.", author: "Лев Толстой", source: "Анна Каренина", motif: "engraving" },
  { text: "И какой же русский не любит быстрой езды?", author: "Николай Гоголь", source: "Мёртвые души", motif: "dune" },
  { text: "Что пройдёт, то будет мило.", author: "Александр Пушкин", source: "Евгений Онегин", motif: "lake" },
  { text: "Нам не дано предугадать, как слово наше отзовётся.", author: "Фёдор Тютчев", source: "стихотворение", motif: "engraving" },
  { text: "Рукописи не горят.", author: "Михаил Булгаков", source: "Мастер и Маргарита", motif: "archive" },
  { text: "Счастье для всех, даром, и пусть никто не уйдёт обиженный.", author: "Аркадий и Борис Стругацкие", source: "Пикник на обочине", motif: "orbit" },
  { text: "Быть знаменитым некрасиво.", author: "Борис Пастернак", source: "стихотворение", motif: "pda" },
  { text: "Не выходи из комнаты, не совершай ошибку.", author: "Иосиф Бродский", source: "стихотворение", motif: "lake" }
]);

export const DAILY_QUOTE_COUNT = DAILY_QUOTES.length;

export function localDayKeyFor(date = new Date()) {
  return localDayKey(date);
}

/* Детерминированный выбор: одна и та же дата — одна и та же цитата. */
export function dailyQuoteIndex(dateKey, length = DAILY_QUOTES.length) {
  const size = Math.max(1, Math.trunc(Number(length) || DAILY_QUOTES.length));
  const raw = String(dateKey ?? "");
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash % size;
}

export function getDailyQuoteForDate(dateKey, quotes = DAILY_QUOTES) {
  const list = Array.isArray(quotes) && quotes.length ? quotes : DAILY_QUOTES;
  const index = dailyQuoteIndex(dateKey, list.length);
  return { date: String(dateKey ?? ""), index, quote: list[index] };
}

export function getDailyQuoteNeighbour(dateKey, offset = 1, quotes = DAILY_QUOTES) {
  const list = Array.isArray(quotes) && quotes.length ? quotes : DAILY_QUOTES;
  const base = dailyQuoteIndex(dateKey, list.length);
  const step = Math.trunc(Number(offset) || 0);
  const index = ((base + step) % list.length + list.length) % list.length;
  return { date: String(dateKey ?? ""), index, quote: list[index] };
}

export function shouldShowDailyQuote(lastShownDate, todayKey) {
  const last = String(lastShownDate ?? "").trim();
  const today = String(todayKey ?? "").trim();
  if (!today) return false;
  return last !== today;
}

/* ---------- Мелкие DOM-утилиты: только createElement и textContent ---------- */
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

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SVG_NS = "http://www.w3.org/2000/svg";
const svg = (name, attrs = {}) => {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
};

/* Процедурная «гравюра»: детерминирована датой и мотивом цитаты, без картинок из сети. */
export function buildQuoteVignette(seed, motif = "engraving") {
  const rnd = mulberry32((Number(seed) || 1) * 2654435761);
  const root = svg("svg", { viewBox: "0 0 320 180", role: "presentation", "aria-hidden": "true", class: "hub-vignette", focusable: "false" });
  const frame = svg("rect", { x: 0.5, y: 0.5, width: 319, height: 179, fill: "none", class: "hub-vignette-frame" });
  root.append(frame);
  const horizon = 118 + Math.round(rnd() * 14);
  root.append(svg("line", { x1: 12, y1: horizon, x2: 308, y2: horizon, class: "hub-vignette-rule" }));
  const rings = 3 + Math.floor(rnd() * 3);
  for (let i = 0; i < rings; i++) {
    const r = 26 + i * (10 + rnd() * 8);
    const cx = 70 + rnd() * 170, cy = horizon - 22 - rnd() * 46;
    root.append(svg("ellipse", { cx: cx.toFixed(1), cy: cy.toFixed(1), rx: r.toFixed(1), ry: (r * (0.34 + rnd() * 0.3)).toFixed(1), class: "hub-vignette-ring", opacity: (0.5 - i * 0.07).toFixed(2) }));
  }
  if (motif === "lake" || motif === "dune") {
    for (let i = 0; i < 5; i++) {
      const y = horizon + 8 + i * (7 + rnd() * 4);
      root.append(svg("path", {
        d: `M 14 ${y.toFixed(1)} q 40 ${(4 + rnd() * 6).toFixed(1)} 78 0 t 78 0 t 78 0 t 52 0`,
        fill: "none", class: "hub-vignette-wave", opacity: (0.55 - i * 0.08).toFixed(2)
      }));
    }
  } else if (motif === "pda") {
    for (let i = 0; i < 9; i++) {
      const y = 24 + i * 15;
      root.append(svg("line", { x1: 18, y1: y, x2: 90 + rnd() * 190, y2: y, class: "hub-vignette-scan", opacity: (0.14 + rnd() * 0.16).toFixed(2) }));
    }
  } else if (motif === "orbit") {
    for (let i = 0; i < 3; i++) {
      root.append(svg("ellipse", { cx: 160, cy: 90, rx: (40 + i * 34).toFixed(0), ry: (16 + i * 13).toFixed(0), fill: "none", class: "hub-vignette-orbit", opacity: (0.5 - i * 0.1).toFixed(2), transform: `rotate(${(-14 + i * 9).toFixed(1)} 160 90)` }));
    }
  } else if (motif === "archive") {
    for (let i = 0; i < 7; i++) {
      const x = 20 + i * 40 + rnd() * 6;
      root.append(svg("rect", { x: x.toFixed(1), y: (24 + rnd() * 16).toFixed(1), width: (18 + rnd() * 12).toFixed(1), height: (70 + rnd() * 30).toFixed(1), class: "hub-vignette-slab", opacity: (0.32 + rnd() * 0.2).toFixed(2) }));
    }
  } else {
    for (let i = 0; i < 12; i++) {
      const x1 = rnd() * 300, y1 = rnd() * 100, x2 = x1 + 12 + rnd() * 70, y2 = y1 + (rnd() - 0.5) * 26;
      root.append(svg("line", { x1: x1.toFixed(1), y1: y1.toFixed(1), x2: x2.toFixed(1), y2: y2.toFixed(1), class: "hub-vignette-hatch", opacity: (0.2 + rnd() * 0.3).toFixed(2) }));
    }
  }
  const moon = svg("circle", { cx: (238 + rnd() * 40).toFixed(1), cy: (34 + rnd() * 18).toFixed(1), r: (9 + rnd() * 7).toFixed(1), class: "hub-vignette-moon" });
  root.append(moon);
  return root;
}

/* ---------- Установка Хаба ---------- */
export function installHub(app, options = {}) {
  const state = {
    themes: normalizeModuleThemes(options.themes || readJsonLS(MODULE_THEMES_LS, {})),
    readerTheme: document.documentElement.dataset.theme || "rammstein",
    open: false,
    moduleId: "",
    quoteShown: false
  };
  const moduleCache = new Map();
  const backdrop = el("div", { id: "hub-root", class: "hub-root", hidden: true, "aria-hidden": "true" });
  const quoteLayer = el("div", { id: "daily-quote-layer", class: "hub-quote-layer", hidden: true });
  const moduleHost = el("div", { id: "hub-module-view", class: "hub-module-view", hidden: true });
  document.body.append(quoteLayer, backdrop, moduleHost);

  const cloud = createCloudSync(app);
  let settingsDialog = null;
  let backupNote = el("p", { class: "hub-muted", text: "" });
  let cloudChip = el("button", { type: "button", class: "hub-cloud-chip" });
  let bannerHost = el("div", { class: "hub-banner-host" });

  const notify = (message, kind) => {
    if (typeof app?.notify === "function") app.notify(message, kind ? { kind } : undefined);
    else if (typeof app?.toast === "function") app.toast(message);
  };

  function applyTheme(moduleId) {
    const theme = getModuleTheme(state.themes, moduleId);
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.module = moduleId;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      const dark = !["rusty-parchment", "editorial-light"].includes(theme);
      meta.setAttribute("content", dark ? "#000000" : "#f3ead8");
    }
    return theme;
  }

  function persistThemes() {
    writeJsonLS(MODULE_THEMES_LS, state.themes);
    try { app?.updateSettings?.({ moduleThemes: state.themes }); } catch { /* настройки сохранятся при следующем изменении */ }
  }

  function setTheme(moduleId, themeId) {
    state.themes = setModuleTheme(state.themes, moduleId, themeId);
    persistThemes();
    if (moduleId === (state.moduleId || "hub")) applyTheme(moduleId);
    return state.themes;
  }

  function cycleTheme(moduleId) {
    const current = getModuleTheme(state.themes, moduleId);
    const next = THEME_IDS[(THEME_IDS.indexOf(current) + 1) % THEME_IDS.length];
    return setTheme(moduleId, next);
  }

  /* ---------- Цитата дня ---------- */
  function quotePrefEnabled() {
    const raw = readJsonLS(DAILY_QUOTE_PREF_LS, true);
    return raw !== false;
  }

  function saveQuoteToInspiration(quote) {
    if (!quote) return false;
    const list = readJsonLS(INSPIRATION_LS, []);
    const items = Array.isArray(list) ? list : [];
    const id = "quote:" + quote.author + ":" + quote.text.slice(0, 40);
    if (items.some(item => item && item.id === id)) return true;
    items.unshift({ id, type: "quote", text: quote.text, author: quote.author, source: quote.source || "", date: new Date().toISOString() });
    return writeJsonLS(INSPIRATION_LS, items.slice(0, 300));
  }

  function renderQuoteLayer(quote, index) {
    const card = el("section", { class: "hub-quote-card", role: "dialog", "aria-modal": "true", "aria-label": "Цитата дня" });
    const art = el("div", { class: "hub-quote-art" });
    art.append(buildQuoteVignette(index + 7, quote.motif));
    const body = el("div", { class: "hub-quote-body" });
    body.append(
      el("p", { class: "hub-quote-kicker", text: "Цитата дня" }),
      el("blockquote", { class: "hub-quote-text", text: quote.text }),
      el("p", { class: "hub-quote-meta" }, el("span", { class: "hub-quote-author", text: quote.author }), quote.source ? el("span", { class: "hub-quote-source", text: quote.source }) : null)
    );
    const actions = el("div", { class: "hub-quote-actions" });
    const more = el("button", { type: "button", class: "hub-quote-ghost", text: "↻ Ещё одну" });
    const save = el("button", { type: "button", class: "hub-quote-ghost", text: "★ Сохранить в Вдохновение" });
    const open = el("button", { type: "button", class: "hub-quote-primary", text: "Открыть Ридер →" });
    actions.append(more, save, open);
    card.append(art, body, actions);

    let offset = 0;
    more.addEventListener("click", () => {
      offset += 1;
      const next = getDailyQuoteNeighbour(localDayKey(), offset);
      const fresh = renderQuoteLayer(next.quote, next.index);
      quoteLayer.replaceChildren(fresh);
      void animateIn(fresh);
    });
    save.addEventListener("click", () => {
      const ok = saveQuoteToInspiration(quote);
      save.textContent = ok ? "★ Сохранено" : "★ Не удалось сохранить";
      save.disabled = ok;
    });
    open.addEventListener("click", () => closeQuote(true));
    card.addEventListener("click", event => { if (event.target === card) closeQuote(true); });

    let touchY = 0;
    card.addEventListener("touchstart", event => { touchY = event.touches?.[0]?.clientY || 0; }, { passive: true });
    card.addEventListener("touchend", event => {
      const endY = event.changedTouches?.[0]?.clientY || 0;
      if (endY - touchY > 70) closeQuote(true);
    }, { passive: true });
    return card;
  }

  function animateIn(node) {
    if (!node?.animate) return Promise.resolve();
    try {
      return node.animate([{ opacity: 0, transform: "translateY(14px) scale(.985)" }, { opacity: 1, transform: "none" }], { duration: 320, easing: "cubic-bezier(.2,.8,.2,1)" }).finished.catch(() => {});
    } catch { return Promise.resolve(); }
  }

  function markQuoteShown() {
    try { localStorage.setItem(DAILY_QUOTE_DATE_LS, localDayKey()); } catch { /* недоступное хранилище */ }
  }

  function closeQuote(seen) {
    if (quoteLayer.hidden) return;
    quoteLayer.hidden = true;
    quoteLayer.replaceChildren();
    state.quoteShown = false;
    if (seen) markQuoteShown();
  }

  function showDailyQuote({ force = false } = {}) {
    if (!force && !quotePrefEnabled()) return false;
    const today = localDayKey();
    let last = "";
    try { last = localStorage.getItem(DAILY_QUOTE_DATE_LS) || ""; } catch { last = ""; }
    if (!force && !shouldShowDailyQuote(last, today)) return false;
    const { quote, index } = getDailyQuoteForDate(today);
    quoteLayer.replaceChildren(renderQuoteLayer(quote, index));
    quoteLayer.hidden = false;
    state.quoteShown = true;
    markQuoteShown();
    void animateIn(quoteLayer.firstElementChild);
    return true;
  }

  /* ---------- Лаунчер ---------- */
  function refreshCloudChip() {
    const info = cloud.status();
    const label = info.status === "signed" ? "● Синхронизировано" : info.status === "offline" ? "Офлайн" : info.status === "error" ? "● Ошибка синхронизации" : "Войти в Google";
    cloudChip.textContent = label;
    cloudChip.dataset.state = info.status;
  }

  function buildTile(module) {
    const tile = el("button", { type: "button", class: "hub-tile", id: "hub-tile-" + module.id, "data-module-id": module.id, "aria-label": module.title });
    tile.dataset.state = module.state;
    tile.append(
      el("span", { class: "hub-tile-icon", "aria-hidden": "true", text: module.icon }),
      el("strong", { class: "hub-tile-title", text: module.title }),
      el("small", { class: "hub-tile-sub", text: module.subtitle })
    );
    if (module.state !== "active") tile.append(el("span", { class: "hub-tile-badge", text: "Этап " + module.stage }));
    tile.addEventListener("click", () => activateTile(module));
    return tile;
  }

  function activateTile(module) {
    if (module.state !== "active") {
      const note = el("p", { class: "hub-inline-note", role: "status", text: `${module.title}: появится в Этапе ${module.stage}. Плитка уже стоит на своём месте.` });
      bannerHost.replaceChildren(note);
      setTimeout(() => { if (note.isConnected) note.remove(); }, 4200);
      return;
    }
    if (module.kind === "reader") { closeHub(); return; }
    void openModule(module.id);
  }

  function buildLauncher() {
    const header = el("div", { class: "hub-header" });
    const titleBlock = el("div", { class: "hub-title-block" });
    const themeBtn = el("button", { type: "button", class: "hub-icon-btn", "aria-label": "Сменить тему Хаба", title: "Тема Хаба", text: "◐" });
    themeBtn.addEventListener("click", () => { cycleTheme("hub"); refreshThemeDots(); });
    titleBlock.append(
      el("p", { class: "hub-kicker", text: "Life Hub · v4.1" }),
      el("h1", { class: "hub-title", text: "Личный офлайн-комплекс" })
    );
    const headActions = el("div", { class: "hub-head-actions" });
    const close = el("button", { type: "button", class: "hub-icon-btn", "aria-label": "Закрыть Хаб", text: "✕" });
    close.addEventListener("click", closeHub);
    headActions.append(themeBtn, close);
    header.append(titleBlock, headActions);

    const statusRow = el("div", { class: "hub-status-row" });
    cloudChip = el("button", { type: "button", class: "hub-cloud-chip" });
    cloudChip.addEventListener("click", async () => {
      try {
        if (cloud.status().status === "signed") { await cloud.signOut(); notify("Вы вышли из Google. Данные остались локально."); }
        else { await cloud.signIn(); notify("Вход выполнен."); }
      } catch (error) {
        notify("Google-вход не удался: " + (error?.message || "неизвестная ошибка"));
      }
      refreshCloudChip();
    });
    const backupBtn = el("button", { type: "button", class: "hub-cloud-chip hub-backup-btn", text: "💾 Бэкап на флешку" });
    backupBtn.addEventListener("click", () => { void runUsbExport(backupBtn); });
    const settingsBtn = el("button", { type: "button", class: "hub-cloud-chip", text: "⚙️ Настройки Хаба" });
    settingsBtn.addEventListener("click", openHubSettings);
    statusRow.append(cloudChip, backupBtn, settingsBtn);
    refreshCloudChip();

    const groups = el("div", { class: "hub-groups" });
    for (const group of HUB_GROUPS) {
      const section = el("section", { class: "hub-group", "aria-label": group.title });
      section.append(el("h2", { class: "hub-group-title", text: group.title }));
      const grid = el("div", { class: "hub-grid" });
      for (const module of HUB_MODULES.filter(item => item.group === group.id)) grid.append(buildTile(module));
      section.append(grid);
      groups.append(section);
    }

    const footer = el("div", { class: "hub-footer" });
    const dots = el("div", { class: "hub-theme-dots", id: "hub-theme-dots", "aria-hidden": "true" });
    dots.dataset.current = getModuleTheme(state.themes, "hub");
    for (const theme of THEME_IDS) { const dot = el("span", { class: "hub-theme-dot" }); dot.dataset.themeId = theme; dots.append(dot); }
    footer.append(dots, el("p", { class: "hub-muted", text: "Все модули работают офлайн. Файлы книг и ключи ИИ не покидают устройство." }));

    const root = el("div", { class: "hub-sheet", role: "dialog", "aria-modal": "true", "aria-label": "Life Hub" });
    root.append(header, statusRow, bannerHost, groups, footer);
    backdrop.replaceChildren(root);
    return root;
  }

  function refreshThemeDots() {
    const dots = document.getElementById("hub-theme-dots");
    if (dots) dots.dataset.current = getModuleTheme(state.themes, "hub");
  }

  function renderBackupBanner() {
    bannerHost.replaceChildren();
    const snapshot = readUsbBackupState();
    if (!usbBackupDue(snapshot, Date.now())) return;
    const days = snapshot.lastAt ? Math.floor((Date.now() - snapshot.lastAt) / 86400000) : null;
    const text = days == null ? "Флешка ещё ни разу не получала копию." : `Пора сохранить копию на флешку (прошло ${days} дн.).`;
    const banner = el("div", { class: "hub-banner", role: "status" });
    const go = el("button", { type: "button", class: "hub-banner-primary", text: "Экспортировать" });
    go.addEventListener("click", () => { void runUsbExport(go); });
    const later = el("button", { type: "button", class: "hub-banner-ghost", text: "Через 3 дня" });
    later.addEventListener("click", () => {
      writeUsbBackupState({ snoozeUntil: Date.now() + USB_SNOOZE_MS });
      banner.remove();
    });
    banner.append(el("p", { text }), go, later);
    bannerHost.append(banner);
  }

  async function runUsbExport(trigger) {
    const label = trigger?.textContent;
    if (trigger) { trigger.disabled = true; trigger.textContent = "Собираю архив…"; }
    try {
      const { entries } = await buildBackupEntries(app);
      const blob = createZipBlob(entries);
      const url = URL.createObjectURL(blob);
      const link = el("a", { href: url, download: BACKUP_FILENAME() });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 20000);
      writeUsbBackupState({ lastAt: Date.now(), snoozeUntil: 0 });
      bannerHost.replaceChildren(el("p", { class: "hub-inline-note", text: "Архив собран: сохраните его на флешку." }));
      notify("Файл .zip готов к сохранению на флешку.");
    } catch (error) {
      notify("Не удалось собрать архив: " + (error?.message || "ошибка"));
    } finally {
      if (trigger) { trigger.disabled = false; trigger.textContent = label || "💾 Бэкап на флешку"; }
    }
  }

  /* ---------- Настройки Хаба ---------- */
  function openHubSettings() {
    if (settingsDialog?.open) { settingsDialog.close(); return; }
    settingsDialog = el("dialog", { class: "hub-settings-dialog", id: "hub-settings-dialog", "aria-label": "Настройки Хаба" });
    const head = el("div", { class: "sheet-heading" });
    const closeBtn = el("button", { type: "button", text: "Закрыть" });
    closeBtn.addEventListener("click", () => settingsDialog.close());
    head.append(el("h2", { text: "Настройки Хаба" }), closeBtn);

    const body = el("div", { class: "hub-settings-body" });
    body.append(el("p", { class: "hub-muted", text: "Тема выбирается отдельно для каждого модуля. Настройка сохраняется в бэкап." }));
    const themeList = el("div", { class: "hub-theme-rows" });
    for (const module of [{ id: "hub", title: "Хаб", icon: "⊞" }, ...HUB_MODULES]) {
      const row = el("label", { class: "hub-theme-row" });
      const select = el("select", { "aria-label": "Тема модуля " + module.title });
      for (const theme of THEME_IDS) {
        const option = el("option", { value: theme, text: theme });
        select.append(option);
      }
      select.value = getModuleTheme(state.themes, module.id);
      select.addEventListener("change", () => { setTheme(module.id, select.value); refreshThemeDots(); });
      row.append(el("span", { class: "hub-theme-row-name", text: `${module.icon} ${module.title}` }), select);
      themeList.append(row);
    }
    body.append(themeList);

    const intervalLabel = el("label", { class: "hub-setting-line" });
    const interval = el("select", { "aria-label": "Напоминание о бэкапе" });
    for (const value of USB_INTERVAL_OPTIONS) {
      const text = value === 0 ? "Выкл" : `${value} дней`;
      interval.append(el("option", { value: String(value), text }));
    }
    interval.value = String(readUsbBackupState().intervalDays);
    interval.addEventListener("change", () => {
      writeUsbBackupState({ intervalDays: Number(interval.value) });
      bannerHost.replaceChildren();
      renderBackupBanner();
    });
    intervalLabel.append(el("span", { text: "Напоминание о бэкапе на флешку" }), interval);

    const quoteLabel = el("label", { class: "hub-setting-check" });
    const quoteToggle = el("input", { type: "checkbox" });
    quoteToggle.checked = quotePrefEnabled();
    quoteToggle.addEventListener("change", () => writeJsonLS(DAILY_QUOTE_PREF_LS, quoteToggle.checked));
    quoteLabel.append(quoteToggle, el("span", { text: "Показывать «Цитату дня» при первом запуске суток" }));

    const aiRow = el("div", { class: "hub-setting-line" });
    const aiBtn = el("button", { type: "button", class: "hub-banner-ghost", text: "Открыть кошелёк ключей ИИ" });
    aiBtn.addEventListener("click", () => {
      settingsDialog?.close();
      document.dispatchEvent(new CustomEvent("ear:opensettings", { detail: { tab: "system" } }));
    });
    aiRow.append(el("span", { text: "BYOK-ключи ИИ (Gemini / Groq / OpenRouter) хранятся только на устройстве" }), aiBtn);

    body.append(intervalLabel, quoteLabel, aiRow);
    const importRow = el("div", { class: "hub-setting-line" });
    const importBtn = el("button", { type: "button", class: "hub-banner-ghost", text: "Импорт из .zip" });
    const fileInput = el("input", { type: "file", accept: ".zip,application/zip", hidden: true });
    importBtn.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", () => { void previewBackupImport(fileInput.files?.[0]); });
    importRow.append(el("span", { text: "Восстановление данных из архива" }), importBtn, fileInput);
    body.append(importRow);

    settingsDialog.append(head, body);
    document.body.append(settingsDialog);
    settingsDialog.addEventListener("close", () => { settingsDialog?.remove(); settingsDialog = null; });
    settingsDialog.showModal();
    return settingsDialog;
  }

  async function previewBackupImport(file) {
    if (!file) return;
    let archive = null;
    try {
      archive = await ZipArchive.open(file);
    } catch (error) {
      notify("Не удалось прочитать архив: " + (error?.message || "ошибка"));
      return;
    }
    const names = [...archive.entries.keys()].filter(name => !name.endsWith("/"));
    const dialog = el("dialog", { class: "hub-settings-dialog", "aria-label": "Импорт архива" });
    const head = el("div", { class: "sheet-heading" });
    const closeBtn = el("button", { type: "button", text: "Закрыть" });
    closeBtn.addEventListener("click", () => dialog.close());
    head.append(el("h2", { text: "Содержимое архива" }), closeBtn);
    const list = el("ul", { class: "hub-zip-list" });
    for (const name of names.slice(0, 24)) list.append(el("li", { text: name }));
    const restore = el("button", { type: "button", class: "hub-quote-primary", text: "Восстановить" });
    restore.addEventListener("click", () => {
      restore.disabled = true;
      restore.textContent = "Восстановлено частично: данные Roadmap и настроек";
      if (names.includes("hub_roadmap.json")) {
        void archive.json("hub_roadmap.json").then(data => { writeJsonLS("hub_roadmap_v1", data); notify("Roadmap восстановлен из архива."); }).catch(() => notify("Roadmap в архиве повреждён."));
      }
      if (names.includes("hub_prefs.json")) {
        void archive.json("hub_prefs.json").then(data => {
          if (data?.moduleThemes) { state.themes = normalizeModuleThemes(data.moduleThemes); persistThemes(); applyTheme(state.moduleId || "hub"); }
        }).catch(() => {});
      }
      if (names.includes("ear_app_data.json")) notify("Данные ридера восстанавливаются через Настройки → Импорт в самом ридере.");
    });
    dialog.append(head, el("p", { class: "hub-muted", text: `Файлов: ${names.length}` }), list, restore);
    document.body.append(dialog);
    dialog.addEventListener("close", () => dialog.remove());
    dialog.showModal();
  }

  /* ---------- Открытие/закрытие ---------- */
  function openHub() {
    if (state.open) return;
    if (document.documentElement.dataset.module !== "hub") state.readerTheme = document.documentElement.dataset.theme || state.readerTheme;
    state.open = true;
    buildLauncher();
    renderBackupBanner();
    applyTheme("hub");
    backdrop.hidden = false;
    backdrop.setAttribute("aria-hidden", "false");
    document.body.classList.add("hub-open");
    void animateIn(backdrop.firstElementChild);
    const first = backdrop.querySelector(".hub-tile");
    if (first instanceof HTMLElement) first.focus({ preventScroll: true });
  }

  function closeHub() {
    if (moduleHost.hidden === false) { void closeModule(); return; }
    state.open = false;
    backdrop.hidden = true;
    backdrop.setAttribute("aria-hidden", "true");
    backdrop.replaceChildren();
    bannerHost = el("div", { class: "hub-banner-host" });
    document.body.classList.remove("hub-open");
    document.documentElement.dataset.module = "reader_en";
    document.documentElement.dataset.theme = state.readerTheme;
  }

  async function openModule(moduleId) {
    const module = HUB_MODULES_BY_ID[moduleId];
    if (!module?.entry || !MODULE_LOADERS[module.entry]) return;
    backdrop.hidden = true;
    state.open = false;
    state.moduleId = moduleId;
    document.body.classList.remove("hub-open");
    applyTheme(moduleId);
    moduleHost.hidden = false;
    const container = el("div", { class: "hub-module-container", id: "hub-module-" + moduleId });
    moduleHost.replaceChildren(container);
    const ctx = {
      app,
      moduleId,
      module,
      hub: api,
      theme: () => getModuleTheme(state.themes, moduleId),
      setTheme: themeId => setTheme(moduleId, themeId),
      cycleTheme: () => cycleTheme(moduleId),
      close: () => closeModule(),
      backToHub: () => closeModule(),
      notify
    };
    try {
      const loader = MODULE_LOADERS[module.entry];
      const mod = moduleCache.get(module.entry) || await loader();
      moduleCache.set(module.entry, mod);
      if (typeof mod.mount !== "function") throw new Error("Модуль не экспортирует mount().");
      await mod.mount(container, ctx);
      state.moduleInstance = { mod, container };
    } catch (error) {
      container.replaceChildren(el("div", { class: "hub-module-error" },
        el("p", { text: "Модуль не открылся: " + (error?.message || "неизвестная ошибка") }),
        el("button", { type: "button", text: "← Хаб", onclick: () => closeModule() })));
    }
  }

  async function closeModule() {
    const instance = state.moduleInstance;
    state.moduleInstance = null;
    try {
      if (instance?.mod?.unmount) await instance.mod.unmount();
    } catch { /* модуль не должен блокировать возврат */ }
    moduleHost.hidden = true;
    moduleHost.replaceChildren();
    state.moduleId = "";
    document.documentElement.dataset.module = "hub";
    document.documentElement.dataset.theme = getModuleTheme(state.themes, "hub");
    state.open = true;
    buildLauncher();
    backdrop.hidden = false;
    backdrop.setAttribute("aria-hidden", "false");
    document.body.classList.add("hub-open");
  }

  /* ---------- Публичный API ---------- */
  const api = {
    open: openHub,
    close: closeHub,
    isOpen: () => state.open,
    modules: HUB_MODULES,
    groups: HUB_GROUPS,
    getModuleTheme: id => getModuleTheme(state.themes, id),
    setModuleTheme: (id, themeId) => setTheme(id, themeId),
    get themes() { return { ...state.themes }; },
    showDailyQuote,
    closeDailyQuote: () => closeQuote(true),
    openModule,
    cloud,
    registerBackupProvider,
    exportBackup: () => runUsbExport(null),
    openSettings: openHubSettings,
    destroy() {
      backdrop.remove();
      quoteLayer.remove();
      moduleHost.remove();
      settingsDialog?.remove();
    }
  };

  cloud.subscribe(() => { if (cloudChip.isConnected) refreshCloudChip(); });
  void cloud.completeRedirect().catch(() => {});

  const trigger = document.getElementById("btn-open-hub");
  if (trigger) trigger.addEventListener("click", () => openHub());

  const onEscape = event => {
    if (event.key !== "Escape") return;
    if (!quoteLayer.hidden) { event.preventDefault(); closeQuote(true); }
    else if (!moduleHost.hidden) { event.preventDefault(); void closeModule(); }
    else if (state.open) { event.preventDefault(); closeHub(); }
  };
  document.addEventListener("keydown", onEscape);

  const onSettingsChange = () => {
    if (document.documentElement.dataset.module && document.documentElement.dataset.module !== "hub") return;
    state.readerTheme = document.documentElement.dataset.theme || state.readerTheme;
  };
  document.addEventListener("ear:settingschange", onSettingsChange);

  /* Первый запуск календарных суток: атмосферная карточка поверх ридера. */
  if (typeof window !== "undefined") {
    setTimeout(() => { try { showDailyQuote(); } catch { /* цитата не должна мешать запуску */ } }, 300);
  }

  return api;
}
