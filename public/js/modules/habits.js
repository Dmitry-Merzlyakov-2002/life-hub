

/* v4.1 MONOLITH: модуль «✅ Привычки» — личный трекер в духе минимализма HabitKit.
   Принципы:
   - офлайн-first: изолированная IndexedDB `hub_habits_db`, облако только дополняет
     (`users/{uid}/hub_sync/habits`), без входа всё работает локально;
   - три вида: «Список за N дней», «Теплокарта», «Фокус дня»;
   - гибкое расписание: каждый день, дни недели, X раз в неделю, раз в N дней;
   - серия не сбрасывается из-за НЕзапланированного дня;
   - Zero-XSS: только createElement / createElementNS / textContent;
   - чистые функции расписания, серий, процентов и теплокарты тестируются в Node. */

import { registerBackupProvider } from "../backup_registry.js";
import { createUiIcon } from "../ui_icons.js";
/* v5.84: надгробия привычек и схлопывание дублей — «Пропылесосить» больше не
   возвращается из облака, а старая копия удаляется навсегда. */
import {
  readHabitTombstones, recordHabitTombstone, clearHabitTombstone,
  filterTombstoned, dedupeHabitsWithLosers, isTombstonedId, tombstoneIndex, writeHabitTombstones
} from "../sync_merge.js";
import { addTrashItem } from "../storage.js";
import {
  HABIT_ICON_CATEGORIES, HABIT_ICONS_DATA, HABIT_ICON_IDS, HABIT_ICON_PATHS,
  HABIT_ICON_LABELS, habitIconsByCategory, searchHabitIcons, resolveHabitIcon, suggestHabitIcon
} from "../habit_icons.js";

export const HABITS_DB_NAME = "hub_habits_db";
export const HABITS_DB_VERSION = 1;
export const HABITS_CLOUD_SECTION = "habits";
export const HABITS_SYNC_DOC = uid => `users/${String(uid || "").trim()}/hub_sync/${HABITS_CLOUD_SECTION}`;

/* v4.7: источники авто-отметки; «math» — Живая математика, «roadmap» — дело дня маршрута. */
export const HABIT_AUTO_EVENTS = Object.freeze(["reader", "roadmap", "news", "math"]);
export const HABIT_HIGHLIGHT_LS = "hub_habits_highlight_v1";
const ENGLISH_HABIT_NAME = /англ|english|слов|слова|srs|ielts|чтени|книг|vocab|лексик/i;
export const HABIT_AUTO_LABELS = Object.freeze({ reader: "После чтения книги", roadmap: "После дела Roadmap", news: "После новостей", math: "∑ Живая математика" });
export const HABIT_AUTO_BADGES = Object.freeze({ roadmap: "🗺️", math: "∑" });

export const HABIT_SCHEDULE_TYPES = Object.freeze(["daily", "weekdays", "times_per_week", "every_n_days"]);
export const HABIT_WEEKDAYS = Object.freeze([
  { iso: 1, short: "Пн", label: "Понедельник" },
  { iso: 2, short: "Вт", label: "Вторник" },
  { iso: 3, short: "Ср", label: "Среда" },
  { iso: 4, short: "Чт", label: "Четверг" },
  { iso: 5, short: "Пт", label: "Пятница" },
  { iso: 6, short: "Сб", label: "Суббота" },
  { iso: 7, short: "Вс", label: "Воскресенье" }
]);

export const HABIT_COLORS = Object.freeze([
  { id: "clay", light: "#c9634b", dark: "#e08a72", hex: "#e08a72" },
  { id: "coral", light: "#c96a3a", dark: "#f0a878", hex: "#f0a878" },
  { id: "apricot", light: "#a96524", dark: "#f0b884", hex: "#f0b884" },
  { id: "ocean", light: "#3f7b8c", dark: "#7fb9c9", hex: "#7fb9c9" },
  { id: "sky", light: "#3d7fae", dark: "#8fc4e8", hex: "#8fc4e8" },
  { id: "teal", light: "#2f7f7a", dark: "#7fd8d0", hex: "#7fd8d0" },
  { id: "amber", light: "#a8802a", dark: "#d9b25c", hex: "#d9b25c" },
  { id: "sand", light: "#a08a55", dark: "#ddc99a", hex: "#ddc99a" },
  { id: "moss", light: "#4f8a4a", dark: "#8fc47f", hex: "#8fc47f" },
  { id: "mint", light: "#3f8a72", dark: "#86d6b6", hex: "#86d6b6" },
  { id: "indigo", light: "#4a63b0", dark: "#93a7e6", hex: "#93a7e6" },
  { id: "lilac", light: "#6f5aa8", dark: "#b3a1e6", hex: "#b3a1e6" },
  { id: "plum", light: "#7a4f9e", dark: "#bb96d8", hex: "#bb96d8" },
  { id: "berry", light: "#a8477a", dark: "#e08fb8", hex: "#e08fb8" },
  { id: "rose", light: "#b5527a", dark: "#efa1bd", hex: "#efa1bd" },
  { id: "pine", light: "#3f7b6b", dark: "#7cc0ae", hex: "#7cc0ae" },
  { id: "cocoa", light: "#8a6d3b", dark: "#c9a978", hex: "#c9a978" },
  { id: "slate", light: "#5d6b7a", dark: "#9fb0c0", hex: "#9fb0c0" },
  { id: "stone", light: "#6f6659", dark: "#cfc6b6", hex: "#cfc6b6" },
  { id: "graphite", light: "#4a4d55", dark: "#b4bac4", hex: "#b4bac4" }
]);

/* v4.5: реальные --bg всех 12 вариантов (6 тем x День/Ночь) — нужны, чтобы
   подбирать контрастную пару «иконка/текст на карточке» без чтения CSS из JS. */
export const HABIT_THEME_BG = Object.freeze({
  "rammstein:dark": "#000000", "rammstein:light": "#ece7e1",
  "rusty-parchment:light": "#f2e8d5", "rusty-parchment:dark": "#1a1510",
  "rusty-lake:dark": "#0f1715", "rusty-lake:light": "#e6efe9",
  "midnight-glow:dark": "#0b0c10", "midnight-glow:light": "#e8f1f6",
  "editorial-light:light": "#f6f2ea", "editorial-light:dark": "#14130f",
  "stalker-pda:dark": "#0b0f0c", "stalker-pda:light": "#e7eadc"
});

const HEX_RE = /^#?([0-9a-f]{6})$/i;
function parseHex(hex) {
  const match = HEX_RE.exec(String(hex || "").trim());
  return match ? [parseInt(match[1].slice(0, 2), 16), parseInt(match[1].slice(2, 4), 16), parseInt(match[1].slice(4, 6), 16)] : null;
}
function toHex(rgb) {
  return "#" + rgb.map(value => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0")).join("");
}
export function contrastRatio(a, b) {
  const la = relativeLuminance(a), lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
/* Подтягиваем оттенок к чёрному или белому, пока текст не станет читаемым (WCAG 4.5:1). */
export function ensureContrast(hex, bgHex, min = 4.5) {
  const base = parseHex(hex), bg = parseHex(bgHex);
  if (!base || !bg) return hex;
  const target = relativeLuminance(toHex(bg)) > 0.4 ? [0, 0, 0] : [255, 255, 255];
  let current = base.slice();
  for (let step = 0; step < 24 && contrastRatio(toHex(current), toHex(bg)) < min; step++) {
    current = current.map((value, index) => value + (target[index] - value) * 0.12);
  }
  return toHex(current);
}

export function resolveHabitColor(colorId, themeId = "rammstein", mode = "", bgHex = "") {
  const entry = HABIT_COLORS.find(item => item.id === colorId) || HABIT_COLORS[0];
  const wanted = String(mode || "").toLowerCase();
  const light = wanted === "light" || (!wanted && HABIT_LIGHT_THEMES.includes(String(themeId)));
  const swatch = light ? entry.light : entry.dark;
  const key = `${themeId}:${wanted || (light ? "light" : "dark")}`;
  const bg = String(bgHex || HABIT_THEME_BG[key] || "#000000");
  return ensureContrast(swatch, bg, 4.5);
}

export const HABIT_LIGHT_THEMES = Object.freeze(["editorial-light", "rusty-parchment"]);

/* Палитра адаптивная: на светлых темах берём насыщенный пастельный тон,
   на тёмных — его же, но осветлённый, чтобы остаться читаемым. */


/* v4.5: 74 иконки из каталога habit_icons.js + служебные иконки интерфейса. */
export const HABIT_ICONS = Object.freeze([...HABIT_ICON_IDS]);
export { HABIT_ICON_CATEGORIES, HABIT_ICON_LABELS, HABIT_ICON_PATHS, habitIconsByCategory, searchHabitIcons };


/* v5.30 (Task 4 addendum): компактный выбор иконки и отдельный полноэкранный лист.
   Каталог ниже — данные, а не разметка: SVG собирается только через createElementNS,
   эмодзи хранятся как `emoji:<символ>` и выводятся через textContent. */
const HABIT_PICKER_SEEDS = Object.freeze([
  { id: "toothbrush", cat: "hygiene", label: "Зубная щётка", keywords: "зубы щетка щётка чистить паста рот brush teeth tooth dental toothbrush", reuse: "", paths: ["M15 11c-2 2-4 2-6 4l-7 7", "m22 4l-7.414 7.414l-2-2A2 2 0 0 1 14 6c0-.512.196-1.024.586-1.414A2 2 0 0 1 16 4a2 2 0 0 1 3.262-1.552l2.152 2.138"] },
  { id: "tooth", cat: "hygiene", label: "Зуб", keywords: "зубы зуб щетка паста рот стоматолог brush teeth tooth dental", reuse: "", paths: ["M12 5.5C10.926 4.914 9.417 4 8 4C5.9 4 4 5.247 4 9c0 4.899 1.056 8.41 2.671 10.537c.573.756 1.97.521 2.567-.236q.597-.758 1.262-2.801c.292-.771.892-1.504 1.5-1.5c.602 0 1.21.737 1.5 1.5q.665 2.043 1.262 2.8c.597.759 2 .993 2.567.237C18.944 17.41 20 13.9 20 9c0-3.74-1.908-5-4-5c-1.423 0-2.92.911-4 1.5m0 0L15 7"] },
  { id: "shower", cat: "hygiene", label: "Душ", keywords: "душ помыться мыться shower head hygiene", reuse: "shower", paths: [] },
  { id: "bathtub", cat: "hygiene", label: "Ванна", keywords: "ванна купаться bath bathtub relax", reuse: "", paths: ["M10 4L8 6m9 13v2M2 12h20M7 19v2M9 5L7.621 3.621A2.121 2.121 0 0 0 4 5v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"] },
  { id: "skincare", cat: "hygiene", label: "Уход за кожей", keywords: "кожа крем лицо уход skincare cream face", reuse: "face_cream", paths: [] },
  { id: "shave", cat: "hygiene", label: "Бритьё", keywords: "бритье бритва побриться shave razor", reuse: "razor", paths: [] },
  { id: "soap", cat: "hygiene", label: "Мыло", keywords: "мыло руки мыть soap wash hands", reuse: "", paths: ["M10.5 2v4M14 2H7a2 2 0 0 0-2 2m14.29 10.76A6.67 6.67 0 0 1 17 11a6.6 6.6 0 0 1-2.29 3.76c-1.15.92-1.71 2.04-1.71 3.19c0 2.22 1.8 4.05 4 4.05s4-1.83 4-4.05c0-1.16-.57-2.26-1.71-3.19M9.607 21H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h7V7a1 1 0 0 0-1-1H9a1 1 0 0 0-1 1v3"] },
  { id: "hair", cat: "hygiene", label: "Волосы", keywords: "волосы стрижка расческа hair haircut scissors comb", reuse: "", paths: ["M3 7a3 3 0 1 0 6 0a3 3 0 1 0-6 0m0 10a3 3 0 1 0 6 0a3 3 0 1 0-6 0m5.6-8.4L19 19M8.6 15.4L19 5"] },
  { id: "sauna", cat: "hygiene", label: "Сауна", keywords: "сауна пар баня steam sauna heat", reuse: "", paths: ["M11 4a1 1 0 1 0 2 0a1 1 0 1 0-2 0m-8 8a1 1 0 1 0 2 0a1 1 0 1 0-2 0m16 0a1 1 0 1 0 2 0a1 1 0 1 0-2 0m-8 8a1 1 0 1 0 2 0a1 1 0 1 0-2 0M5.5 5.5l3 3m7 7l3 3m0-13l-3 3m-7 7l-3 3"] },
  { id: "towel", cat: "hygiene", label: "Полотенце", keywords: "полотенце вытереться towel bath dry", reuse: "", paths: ["M22 7h-2M6.5 3h11A2.5 2.5 0 0 1 20 5.5V20a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V5.5a1 1 0 0 0-5 0V17a1 1 0 0 0 1 1h4M9 7H2"] },
  { id: "deodorant", cat: "hygiene", label: "Дезодорант", keywords: "дезодорант спрей свежесть deodorant spray", reuse: "", paths: ["M4 12a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zm2-2V6a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v4m5-3h.01M18 9h.01M18 5h.01M21 3h.01M21 7h.01M21 11h.01M10 7h1"] },
  { id: "pill", cat: "health", label: "Таблетка", keywords: "таблетки лекарство витамины pill medicine tablet", reuse: "pill", paths: [] },
  { id: "med_bottle", cat: "health", label: "Лекарство", keywords: "лекарство бутылочка микстура medicine bottle syrup", reuse: "", paths: ["M18 11h-4a1 1 0 0 0-1 1v5a1 1 0 0 0 1 1h4", "M6 7v13a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7", "M5 2h14a1 1 0 0 1 1 1v3a1 1 0 0 1 -1 1h-14a1 1 0 0 1 -1 -1v-3a1 1 0 0 1 1 -1z"] },
  { id: "first_aid", cat: "health", label: "Аптечка", keywords: "аптечка первая помощь first aid kit", reuse: "", paths: ["M8 8V6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M4 10a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zm6 4h4m-2-2v4"] },
  { id: "stethoscope", cat: "health", label: "Стетоскоп", keywords: "врач стетоскоп здоровье doctor stethoscope", reuse: "", paths: ["M6 4H5a2 2 0 0 0-2 2v3.5a5.5 5.5 0 0 0 11 0V6a2 2 0 0 0-2-2h-1", "M8 15a6 6 0 1 0 12 0v-3m-9-9v2M6 3v2", "M18 10a2 2 0 1 0 4 0a2 2 0 1 0-4 0"] },
  { id: "thermometer", cat: "health", label: "Термометр", keywords: "температура термометр градусник thermometer fever", reuse: "thermometer", paths: [] },
  { id: "scale", cat: "health", label: "Весы", keywords: "весы вес scale weight", reuse: "scale", paths: [] },
  { id: "eye", cat: "health", label: "Глаза", keywords: "глаза зрение eye vision sight", reuse: "", paths: ["M10 12a2 2 0 1 0 4 0a2 2 0 0 0-4 0", "M21 12q-3.6 6-9 6t-9-6q3.6-6 9-6t9 6"] },
  { id: "heart_pulse", cat: "health", label: "Пульс", keywords: "сердце пульс давление health heart pulse", reuse: "", paths: ["M3 5a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zm4 15h10m-8-4v4m6-4v4", "M7 10h2l2 3l2-6l1 3h3"] },
  { id: "spine", cat: "health", label: "Спина", keywords: "спина осанка позвоночник back spine posture", reuse: "", paths: ["M15 3a3 3 0 0 1 3 3a3 3 0 1 1-2.12 5.122l-4.758 4.758a3 3 0 1 1-5.117 2.297V18h-.176a3 3 0 1 1 2.298-5.115l4.758-4.758a3 3 0 0 1 2.12-5.122z"] },
  { id: "drop", cat: "health", label: "Капля", keywords: "капля кровь drop blood", reuse: "", paths: ["M7.502 19.423c2.602 2.105 6.395 2.105 8.996 0s3.262-5.708 1.566-8.546l-4.89-7.26c-.42-.625-1.287-.803-1.936-.397a1.4 1.4 0 0 0-.41.397l-4.893 7.26C4.24 13.715 4.9 17.318 7.502 19.423"] },
  { id: "bandage", cat: "health", label: "Пластырь", keywords: "пластырь рана bandage plaster wound", reuse: "", paths: ["M14 12v.01M10 12v.01M12 10v.01M12 14v.01M4.5 12.5l8-8a4.94 4.94 0 0 1 7 7l-8 8a4.94 4.94 0 0 1-7-7"] },
  { id: "bed", cat: "sleep", label: "Кровать", keywords: "сон кровать лечь спать bed sleep", reuse: "bed", paths: [] },
  { id: "moon", cat: "sleep", label: "Луна", keywords: "сон ночь луна moon night sleep", reuse: "", paths: ["M12 3h.393a7.5 7.5 0 0 0 7.92 12.446A9 9 0 1 1 12 2.992z"] },
  { id: "alarm", cat: "sleep", label: "Будильник", keywords: "будильник встать утро alarm wake", reuse: "alarm", paths: [] },
  { id: "sunrise", cat: "sleep", label: "Рассвет", keywords: "рассвет утро солнце sunrise morning", reuse: "", paths: ["M3 17h1m16 0h1M5.6 10.6l.7.7m12.1-.7l-.7.7M8 17a4 4 0 0 1 8 0M3 21h18M12 9V3l3 3M9 6l3-3"] },
  { id: "lotus", cat: "sleep", label: "Лотос", keywords: "медитация лотос спокойствие lotus meditation calm", reuse: "", paths: ["M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0", "M12 2a3 3 0 0 1 3 3q0 .843-.776 2.64L13.5 9l1.76-1.893q.748-.899 1.27-1.205a2.97 2.97 0 0 1 4.07 1.099a3.01 3.01 0 0 1-1.09 4.098q-.561.326-1.846.535L15 12l2.4.326c1 .145 1.698.337 2.11.576A3.01 3.01 0 0 1 20.6 17a2.97 2.97 0 0 1-4.07 1.098q-.522-.303-1.27-1.205L13.5 15l.724 1.36q.775 1.799.776 2.64a3 3 0 0 1-6 0q0-.843.776-2.64L10.5 15l-1.76 1.893q-.748.9-1.27 1.205A2.97 2.97 0 0 1 3.4 17a3.01 3.01 0 0 1 1.09-4.098q.561-.326 1.846-.536L9 12l-2.4-.325c-1-.145-1.698-.337-2.11-.576A3.01 3.01 0 0 1 3.4 7a2.97 2.97 0 0 1 4.07-1.099q.522.304 1.27 1.205L10.5 9Q9 5.562 9 5a3 3 0 0 1 3-3"] },
  { id: "breath", cat: "sleep", label: "Дыхание", keywords: "дыхание воздух breath breathing wind", reuse: "", paths: ["M5 8h8.5a2.5 2.5 0 1 0-2.34-3.24M3 12h15.5a2.5 2.5 0 1 1-2.34 3.24M4 16h5.5a2.5 2.5 0 1 1-2.34 3.24"] },
  { id: "journal", cat: "sleep", label: "Дневник", keywords: "дневник записать journal diary", reuse: "journal", paths: [] },
  { id: "smile", cat: "sleep", label: "Улыбка", keywords: "улыбка настроение smile mood", reuse: "", paths: ["M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0m6-2h.01M15 10h.01", "M9.5 15a3.5 3.5 0 0 0 5 0"] },
  { id: "brain", cat: "sleep", label: "Мозг", keywords: "мозг мышление brain mind", reuse: "", paths: ["M15.5 13a3.5 3.5 0 0 0-3.5 3.5v1a3.5 3.5 0 0 0 7 0v-1.8M8.5 13a3.5 3.5 0 0 1 3.5 3.5v1a3.5 3.5 0 0 1-7 0v-1.8", "M17.5 16a3.5 3.5 0 0 0 0-7H17", "M19 9.3V6.5a3.5 3.5 0 0 0-7 0M6.5 16a3.5 3.5 0 0 1 0-7H7", "M5 9.3V6.5a3.5 3.5 0 0 1 7 0v10"] },
  { id: "window", cat: "sleep", label: "Окно", keywords: "окно проветрить воздух window fresh air", reuse: "", paths: ["M12 3c-3.866 0-7 3.272-7 7v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V10c0-3.728-3.134-7-7-7M5 13h14M12 3v18"] },
  { id: "night_light", cat: "sleep", label: "Ночник", keywords: "ночник свет лампа night light lamp", reuse: "", paths: ["M3 12h1m8-9v1m8 8h1M5.6 5.6l.7.7m12.1-.7l-.7.7M9 16a5 5 0 1 1 6 0a3.5 3.5 0 0 0-1 3a2 2 0 0 1-4 0a3.5 3.5 0 0 0-1-3m.7 1h4.6"] },
  { id: "no_phone", cat: "detox", label: "Без телефона", keywords: "телефон детокс no phone detox", reuse: "", paths: ["M3 21L21 3M5.831 14.161A15.95 15.95 0 0 1 3 6a2 2 0 0 1 2-2h4l2 5l-2.5 1.5q.162.33.345.645m1.751 2.277A11 11 0 0 0 13.5 15.5L15 13l5 2v4a2 2 0 0 1-2 2a15.96 15.96 0 0 1-10.344-4.657"] },
  { id: "no_screen", cat: "detox", label: "Без экрана", keywords: "экран телевизор no screen tv", reuse: "", paths: ["M11 7h8a2 2 0 0 1 2 2v8m-1.178 2.824c-.25.113-.529.176-.822.176H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h2m9-4l-4 4l-4-4M3 3l18 18"] },
  { id: "no_smoke", cat: "detox", label: "Без курения", keywords: "курение сигарета бросить no smoke smoking", reuse: "", paths: ["M8 13v4m8-12v.5a2 2 0 0 0 2 2a2 2 0 0 1 2 2v.5M3 3l18 18m-4-8h3a1 1 0 0 1 1 1v2c0 .28-.115.533-.3.714M17 17H4a1 1 0 0 1-1-1v-2a1 1 0 0 1 1-1h9"] },
  { id: "no_vape", cat: "detox", label: "Без вейпа", keywords: "вейп электронка бросить vape cigarette no", reuse: "", paths: ["M12 12H3a1 1 0 0 0-1 1v2a1 1 0 0 0 1 1h13m2-8c0-2.5-2-2.5-2-5M2 2l20 20m-1-10a1 1 0 0 1 1 1v2a1 1 0 0 1-.5.866M22 8c0-2.5-2-2.5-2-5M7 12v4"] },
  { id: "no_alcohol", cat: "detox", label: "Без алкоголя", keywords: "алкоголь спиртное бросить no alcohol", reuse: "", paths: ["M8 21h8m-4-5v5m5-16l1 6c0 .887-.233 1.685-.646 2.37m-2.083 1.886c-.941.48-2.064.744-3.271.744c-3.314 0-6-1.988-6-5l.711-4.268", "M10.983 6.959q.494.04 1.017.041c2.761 0 5-.895 5-2s-2.239-2-5-2c-1.716 0-3.23.346-4.13.872M3 3l18 18"] },
  { id: "no_sugar", cat: "detox", label: "Без сахара", keywords: "сахар сладкое no sugar", reuse: "no_sugar", paths: [] },
  { id: "no_coffee", cat: "detox", label: "Без кофе", keywords: "кофе кофеин no coffee caffeine", reuse: "", paths: ["M3 14c.83.642 2.077 1.017 3.5 1c1.423.017 2.67-.358 3.5-1c.73-.565 1.783-.923 3-.99M8 3q-.292.211-.506.49M12 3a2.4 2.4 0 0 0-1 2a2.4 2.4 0 0 0 1 2", "M14 10h3v3m-.257 3.743A6 6 0 0 1 11 21H9a6 6 0 0 1-6-6v-5h7", "M20.116 16.124a3 3 0 0 0-3.118-4.953M3 3l18 18"] },
  { id: "hourglass", cat: "detox", label: "Песочные часы", keywords: "время пауза песочные часы hourglass time", reuse: "", paths: ["M6.5 7h11m-11 10h11M6 20v-2a6 6 0 1 1 12 0v2a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1", "M6 4v2a6 6 0 1 0 12 0V4a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1"] },
  { id: "water_glass", cat: "food", label: "Стакан воды", keywords: "вода пить гидратация стакан water drink glass", reuse: "", paths: ["M8 21h8m-4-6v6m5-18l1 7c0 3.012-2.686 5-6 5s-6-1.988-6-5l1-7z", "M6 10a5 5 0 0 1 6 0a5 5 0 0 0 6 0"] },
  { id: "water_bottle", cat: "food", label: "Бутылка воды", keywords: "вода бутылка пить water bottle drink", reuse: "", paths: ["M10 5h4V3a1 1 0 0 0-1-1h-2a1 1 0 0 0-1 1z", "M14 3.5c0 1.626.507 3.212 1.45 4.537l.05.07a8.1 8.1 0 0 1 1.5 4.694V19a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-6.2c0-1.682.524-3.322 1.5-4.693l.05-.07A7.82 7.82 0 0 0 10 3.5", "M7 14.803A2.4 2.4 0 0 0 8 14a2.4 2.4 0 0 1 2-1a2.4 2.4 0 0 1 2 1a2.4 2.4 0 0 0 2 1a2.4 2.4 0 0 0 2-1a2.4 2.4 0 0 1 1-.805"] },
  { id: "coffee", cat: "food", label: "Кофе", keywords: "кофе caffeine coffee cup", reuse: "coffee", paths: [] },
  { id: "tea", cat: "food", label: "Чай", keywords: "чай напиток tea cup", reuse: "tea", paths: [] },
  { id: "utensils", cat: "food", label: "Приборы", keywords: "вилка ложка еда utensils food fork spoon", reuse: "", paths: ["M19 3v12h-5c-.023-3.681.184-7.406 5-12m0 12v6h-1v-3M8 4v17M5 4v3a3 3 0 1 0 6 0V4"] },
  { id: "chef", cat: "food", label: "Готовка", keywords: "готовить повар кухня cook chef kitchen", reuse: "", paths: ["M12 3c1.918 0 3.52 1.35 3.91 3.151A4 4 0 0 1 18 13.874V21H6v-7.126a4 4 0 1 1 2.092-7.723A4 4 0 0 1 12 3M6.161 17.009L18 17"] },
  { id: "salad", cat: "food", label: "Салат", keywords: "салат овощи зелень salad vegetables", reuse: "", paths: ["M4 11h16a1 1 0 0 1 1 1v.5c0 1.5-2.517 5.573-4 6.5v1a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1v-1c-1.687-1.054-4-5-4-6.5V12a1 1 0 0 1 1-1m14.5 0c.351-1.017.426-2.236.5-3.714V6h-2.256c-2.83 0-4.616.804-5.64 2.076", "M5.255 11.008A12 12 0 0 1 5 9V8h1.755c.98 0 1.801.124 2.479.35M8 8l1-4l4 2.5", "M13 11v-.5a2.5 2.5 0 1 0-5 0v.5"] },
  { id: "apple", cat: "food", label: "Яблоко", keywords: "яблоко фрукт apple fruit", reuse: "apple", paths: [] },
  { id: "avocado", cat: "food", label: "Авокадо", keywords: "авокадо фрукт avocado", reuse: "", paths: ["M17.8 14.04a3.9 3.9 0 0 1 1.337-2.075Q20.929 10.488 21 8.063q-.071-2.145-1.477-3.586Q18.083 3.07 15.938 3q-2.426.07-3.903 1.863q-.843 1.02-2.074 1.336q-1.406.281-2.672.88q-1.266.597-2.144 1.44Q3 10.771 3 13.688q0 2.919 2.145 5.168Q7.395 21 10.313 21q2.917 0 5.167-2.145q.844-.878 1.477-2.144q.597-1.266.844-2.637v-.035z", "M10.87 10.036q-1.413.168-2.556 1.278q-1.11 1.143-1.278 2.556q-.202 1.38.74 2.354q.975.942 2.354.74q1.413-.168 2.556-1.278q1.11-1.143 1.278-2.556q.202-1.38-.74-2.354q-.975-.942-2.354-.74"] },
  { id: "carrot", cat: "food", label: "Морковь", keywords: "морковь овощ carrot vegetable", reuse: "", paths: ["M3 21s9.834-3.489 12.684-6.34a4.487 4.487 0 0 0 0-6.344a4.483 4.483 0 0 0-6.342 0c-2.86 2.861-6.347 12.689-6.347 12.689zm6-8l-1.5-1.5M16 14l-2-2m8-4s-1.14-2-3-2c-1.406 0-3 2-3 2s1.14 2 3 2s3-2 3-2", "M16 2s-2 1.14-2 3s2 3 2 3s2-1.577 2-3c0-1.86-2-3-2-3"] },
  { id: "protein", cat: "food", label: "Белок", keywords: "белок мясо protein meat", reuse: "", paths: ["m13.62 8.382l1.966-1.967A2 2 0 1 1 19 5a2 2 0 1 1-1.413 3.414l-1.82 1.821m-9.863 8.361c2.733 2.734 5.9 4 7.07 2.829c1.172-1.172-.094-4.338-2.828-7.071c-2.733-2.734-5.9-4-7.07-2.829c-1.172 1.172.094 4.338 2.828 7.071M7.5 16l1 1", "M12.975 21.425c3.905-3.906 4.855-9.288 2.121-12.021c-2.733-2.734-8.115-1.784-12.02 2.121"] },
  { id: "soup", cat: "food", label: "Суп", keywords: "суп первое soup", reuse: "", paths: ["M4 11h16a1 1 0 0 1 1 1v.5c0 1.5-2.517 5.573-4 6.5v1a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1v-1c-1.687-1.054-4-5-4-6.5V12a1 1 0 0 1 1-1m8-7a2.4 2.4 0 0 0-1 2a2.4 2.4 0 0 0 1 2m4-4a2.4 2.4 0 0 0-1 2a2.4 2.4 0 0 0 1 2M8 4a2.4 2.4 0 0 0-1 2a2.4 2.4 0 0 0 1 2"] },
  { id: "bread", cat: "food", label: "Хлеб", keywords: "хлеб булка bread", reuse: "", paths: ["M18 4a3 3 0 0 1 2 5.235V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V9.236a3 3 0 0 1 1.824-5.231H18z"] },
  { id: "cookie", cat: "food", label: "Печенье", keywords: "печенье сладкое cookie", reuse: "", paths: ["M8 13v.01M12 17v.01M12 12v.01M16 14v.01M11 8v.01m2.148-4.534l2.667 1.104a4 4 0 0 0 4.656 6.14l.053.132a3 3 0 0 1 0 2.296Q19.779 14.328 19.5 15q-.283.684-.66 2.216a3 3 0 0 1-1.624 1.623q-1.572.394-2.216.661q-.712.295-1.852 1.024a3 3 0 0 1-2.296 0Q9.649 19.77 9 19.5q-.707-.292-2.216-.66a3 3 0 0 1-1.623-1.624Q4.764 15.639 4.5 15q-.298-.718-1.024-1.852a3 3 0 0 1 0-2.296Q4.195 9.736 4.5 9q.257-.62.66-2.216a3 3 0 0 1 1.624-1.623Q8.331 4.777 9 4.5q.687-.285 1.852-1.024a3 3 0 0 1 2.296 0"] },
  { id: "egg", cat: "food", label: "Яйцо", keywords: "яйцо завтрак egg breakfast", reuse: "", paths: ["M19 14.083c0 4.154-2.966 6.74-7 6.917c-4.2 0-7-2.763-7-6.917C5 8.545 8.5 2.993 12 3s7 5.545 7 11.083"] },
  { id: "fish", cat: "food", label: "Рыба", keywords: "рыба омега fish seafood", reuse: "", paths: ["M16.69 7.44A6.97 6.97 0 0 0 15 12a6.97 6.97 0 0 0 1.699 4.571", "M2 9.504c7.715 8.647 14.75 10.265 20 2.498C16.75 4.241 9.715 5.86 2 14.506M18 11v.01", "M11.5 10.5q-1 1.5 0 3"] },
  { id: "sneaker", cat: "sport", label: "Кроссовки", keywords: "шаги прогулка бег ходьба кроссовки walk run steps sneaker shoe", reuse: "", paths: ["M4 6h5.426a1 1 0 0 1 .863.496l1.064 1.823a3 3 0 0 0 1.896 1.407l4.677 1.114A4 4 0 0 1 21 14.73V17a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1m10 7l1-2", "M8 18v-1a4 4 0 0 0-4-4H3m7-1l1.5-3"] },
  { id: "dumbbell", cat: "sport", label: "Гантель", keywords: "зал сила тренировка гантель gym workout dumbbell", reuse: "", paths: ["M4 8h3a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1m4 4h8m4-4h-3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1"] },
  { id: "bike", cat: "sport", label: "Велосипед", keywords: "велосипед поездка bike cycling", reuse: "bike", paths: [] },
  { id: "swim", cat: "sport", label: "Плавание", keywords: "плавание бассейн swim pool", reuse: "swim", paths: [] },
  { id: "yoga", cat: "sport", label: "Йога", keywords: "йога растяжка yoga stretch", reuse: "", paths: ["M4 20h4l1.5-3m7.5 3l-1-5h-5l1-7", "m4 10l4-1l4-1l4 1.5l4 1.5m-9.993-6a2 2 0 1 0 4 0a2 2 0 1 0-4 0"] },
  { id: "mountain", cat: "sport", label: "Горы", keywords: "горы поход hiking mountain", reuse: "hike", paths: [] },
  { id: "boxing", cat: "sport", label: "Бокс", keywords: "бокс драка boxing gloves", reuse: "", paths: ["M12 17h3M5 7a2 2 0 0 0-2 2v2.5a5.5 5.5 0 0 0 4.1 5.32c.501.132.9.554.9 1.072V20a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2v-2a1 1 0 0 1 .293-.707C20.293 16.293 21 14 21 12V7a5 5 0 0 0-5-5h-4a5 5 0 0 0-5 5zm2 0v4"] },
  { id: "basketball", cat: "sport", label: "Баскетбол", keywords: "баскетбол мяч basketball ball", reuse: "", paths: ["M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0m2.65-6.35l12.7 12.7m-12.7 0l12.7-12.7", "M12 3a9 9 0 0 0 9 9M3 12a9 9 0 0 1 9 9"] },
  { id: "pingpong", cat: "sport", label: "Настольный теннис", keywords: "теннис пинг понг pingpong table tennis", reuse: "", paths: ["M12.718 20.713a7.64 7.64 0 0 1-7.48-12.755l.72-.72a7.64 7.64 0 0 1 9.105-1.283L17.45 3.61a2.08 2.08 0 0 1 3.057 2.815l-.116.126l-2.346 2.387a7.64 7.64 0 0 1-1.052 8.864", "M11 18a3 3 0 1 0 6 0a3 3 0 1 0-6 0M9.3 5.3l9.4 9.4"] },
  { id: "ski", cat: "sport", label: "Лыжи", keywords: "лыжи снег ski snow", reuse: "", paths: ["M17 17.5L12 13V7l5 4M7 17.5l5-4.5", "m15.103 21.58l6.762-14.502a2 2 0 0 0-.968-2.657m-12 17.159L2.135 7.077a2 2 0 0 1 .968-2.657M7 11l5-4m-1.993-3a2 2 0 1 0 4 0a2 2 0 1 0-4 0"] },
  { id: "stopwatch", cat: "sport", label: "Секундомер", keywords: "время тренировка секундомер stopwatch timer", reuse: "", paths: ["M5 13a7 7 0 1 0 14 0a7 7 0 0 0-14 0m9.5-2.5L12 13m5-5l1-1m-4-4h-4"] },
  { id: "medal", cat: "sport", label: "Медаль", keywords: "медаль победа medal award", reuse: "", paths: ["M12 4v3M8 4v6m8-6v6m-4 8.5L9 20l.5-3.5l-2-2l3-.5l1.5-3l1.5 3l3 .5l-2 2L15 20z"] },
  { id: "flame_sport", cat: "sport", label: "Огонь", keywords: "энергия огонь flame fire", reuse: "", paths: ["M12 10.941c2.333-3.308.167-7.823-1-8.941c0 3.395-2.235 5.299-3.667 6.706C5.903 10.114 5 12 5 14.294C5 17.998 8.134 21 12 21s7-3.002 7-6.706c0-1.712-1.232-4.403-2.333-5.588c-2.084 3.353-3.257 3.353-4.667 2.235"] },
  { id: "stairs", cat: "sport", label: "Лестница", keywords: "лестница шаги stairs steps", reuse: "", paths: ["M22 5h-5v5h-5v5H7v5H2"] },
  { id: "vacuum", cat: "home", label: "Пылесос", keywords: "уборка пылесос пол vacuum clean", reuse: "vacuum", paths: [] },
  { id: "broom", cat: "home", label: "Швабра", keywords: "уборка пол швабра мыть broom mop floor", reuse: "broom", paths: [] },
  { id: "washing_machine", cat: "home", label: "Стирка", keywords: "стирка машинка белье laundry washing machine", reuse: "laundry", paths: [] },
  { id: "dishes", cat: "home", label: "Посуда", keywords: "посуда мыть dishes wash", reuse: "dishes", paths: [] },
  { id: "trash", cat: "home", label: "Мусор", keywords: "мусор вынести trash garbage", reuse: "trash", paths: [] },
  { id: "plant", cat: "home", label: "Растение", keywords: "растение полить цветок plant water", reuse: "plant", paths: [] },
  { id: "home", cat: "home", label: "Дом", keywords: "дом порядок home house", reuse: "", paths: ["M5 12H3l9-9l9 9h-2M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7", "M9 21v-6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v6"] },
  { id: "cart", cat: "home", label: "Корзина", keywords: "покупки корзина cart shopping", reuse: "", paths: ["M4 19a2 2 0 1 0 4 0a2 2 0 1 0-4 0m11 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0", "M17 17H6V3H4", "m6 5l14 1l-1 7H6"] },
  { id: "wrench", cat: "home", label: "Инструмент", keywords: "ремонт инструмент wrench repair tool", reuse: "", paths: ["M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.106-3.105c.32-.322.863-.22.983.218a6 6 0 0 1-8.259 7.057l-7.91 7.91a1 1 0 0 1-2.999-3l7.91-7.91a6 6 0 0 1 7.057-8.259c.438.12.54.662.219.984z"] },
  { id: "car", cat: "home", label: "Машина", keywords: "машина авто car drive", reuse: "", paths: ["M5 17a2 2 0 1 0 4 0a2 2 0 1 0-4 0m10 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0", "M5 17H3v-6l2-5h9l4 5h1a2 2 0 0 1 2 2v4h-2m-4 0H9m-6-6h15m-6 0V6"] },
  { id: "dog", cat: "home", label: "Собака", keywords: "выгулять собаку пес dog walk pet", reuse: "", paths: ["M11 5h2m6 7q-1 8-5 8h-4q-4 0-5-8", "M11 16q0 1 1 1c1 0 1-.333 1-1zm1 2v2m-2-9v.01m4-.01v.01M5 4l6 .97l-6.238 6.688a1.02 1.02 0 0 1-1.41.111a.95.95 0 0 1-.327-.954zm14 0l-6 .97l6.238 6.688c.358.408.989.458 1.41.111a.95.95 0 0 0 .327-.954z"] },
  { id: "cat", cat: "home", label: "Кошка", keywords: "кошка кот cat pet", reuse: "", paths: ["M20 3v10a8 8 0 1 1-16 0V3l3.432 3.432A7.96 7.96 0 0 1 12 5c1.769 0 3.403.574 4.728 1.546z", "M2 16h5l-4 4m19-4h-5l4 4m-10-4a1 1 0 1 0 2 0a1 1 0 1 0-2 0m-2-5v.01m6-.01v.01"] },
  { id: "paw", cat: "home", label: "Лапа", keywords: "питомец лапа paw pet", reuse: "", paths: ["M14.7 13.5c-1.1-2-1.441-2.5-2.7-2.5s-1.736.755-2.836 2.747c-.942 1.703-2.846 1.845-3.321 3.291c-.097.265-.145.677-.143.962c0 1.176.787 2 1.8 2c1.259 0 3-1 4.5-1s3.241 1 4.5 1c1.013 0 1.8-.823 1.8-2c0-.285-.049-.697-.146-.962c-.475-1.451-2.512-1.835-3.454-3.538m5.488-5.418A1 1 0 0 0 19.782 8h-.015c-.735.012-1.56.75-1.993 1.866c-.519 1.335-.28 2.7.538 3.052q.196.082.406.082c.739 0 1.575-.742 2.011-1.866c.516-1.335.273-2.7-.54-3.052zM9.474 9c.055 0 .109 0 .163-.011c.944-.128 1.533-1.346 1.32-2.722C10.754 4.97 9.91 4 9.025 4c-.055 0-.109 0-.163.011c-.944.128-1.533 1.346-1.32 2.722C7.746 8.026 8.59 9 9.475 9m6.981-2.267c.214-1.376-.375-2.594-1.32-2.722A1 1 0 0 0 14.974 4c-.885 0-1.728.97-1.93 2.267c-.214 1.376.375 2.594 1.32 2.722q.081.01.162.011c.885 0 1.73-.974 1.93-2.267M5.69 12.918c.816-.352 1.054-1.719.536-3.052C5.79 8.742 4.955 8 4.217 8q-.211 0-.407.082c-.816.352-1.054 1.719-.536 3.052C3.71 12.258 4.545 13 5.283 13q.211 0 .407-.082"] },
  { id: "pet_bowl", cat: "home", label: "Миска питомца", keywords: "миска корм питомец bowl pet food", reuse: "", paths: ["M4 8h16a1 1 0 0 1 1 1v.5c0 1.5-2.517 5.573-4 6.5v1a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1v-1c-1.687-1.054-4-5-4-6.5V9a1 1 0 0 1 1-1"] },
  { id: "iron", cat: "home", label: "Глажка", keywords: "глажка утюг iron clothes", reuse: "", paths: ["M9 6h7.459a3 3 0 0 1 2.959 2.507l.577 3.464l.81 4.865A1 1 0 0 1 19.82 18H3a7 7 0 0 1 7-7h9.8"] },
  { id: "book", cat: "study", label: "Книга", keywords: "читать книга book read", reuse: "book", paths: [] },
  { id: "open_book", cat: "study", label: "Открытая книга", keywords: "читать книга учеба open book read study", reuse: "", paths: ["M19 4v16H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z", "M19 16H7a2 2 0 0 0-2 2M9 8h6"] },
  { id: "lang", cat: "study", label: "Язык", keywords: "английский язык ielts language english", reuse: "language", paths: [] },
  { id: "code", cat: "study", label: "Код", keywords: "код программирование code programming", reuse: "code", paths: [] },
  { id: "terminal", cat: "study", label: "Терминал", keywords: "терминал консоль terminal code", reuse: "", paths: ["m5 7l5 5l-5 5m7 2h7"] },
  { id: "math", cat: "study", label: "Математика", keywords: "математика счет math", reuse: "math", paths: [] },
  { id: "mic", cat: "study", label: "Микрофон", keywords: "речь микрофон mic speak", reuse: "microphone", paths: [] },
  { id: "headphones", cat: "study", label: "Наушники", keywords: "аудио наушники headphones listen", reuse: "headphones", paths: [] },
  { id: "target", cat: "study", label: "Цель", keywords: "цель фокус target goal", reuse: "target", paths: [] },
  { id: "laptop", cat: "study", label: "Ноутбук", keywords: "ноутбук работа laptop work", reuse: "", paths: ["M3 19h18M5 7a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"] },
  { id: "mail", cat: "study", label: "Почта", keywords: "почта письмо mail email", reuse: "", paths: ["M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z", "m3 7l9 6l9-6"] },
  { id: "calendar", cat: "study", label: "Календарь", keywords: "календарь план calendar plan", reuse: "", paths: ["M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zm12-4v4M8 3v4m-4 4h16"] },
  { id: "grad_cap", cat: "study", label: "Учёба", keywords: "учеба выпускник курсы study graduation", reuse: "", paths: ["M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0zM22 10v6", "M6 12.5V16a6 3 0 0 0 12 0v-3.5"] },
  { id: "newspaper", cat: "study", label: "Новости", keywords: "новости газета newspaper news", reuse: "", paths: ["M15 18h-5m8-4h-8m-6 8h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-4 0v-9a2 2 0 0 1 2-2h2", "M11 6h6a1 1 0 0 1 1 1v2a1 1 0 0 1 -1 1h-6a1 1 0 0 1 -1 -1v-2a1 1 0 0 1 1 -1z"] },
  { id: "notebook", cat: "study", label: "Тетрадь", keywords: "тетрадь записи notebook notes", reuse: "", paths: ["M6 4h11a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1m3 0v18m4-14h2m-2 4h2"] },
  { id: "wallet", cat: "fin", label: "Кошелёк", keywords: "расходы бюджет кошелек wallet money", reuse: "money", paths: [] },
  { id: "piggy", cat: "fin", label: "Копилка", keywords: "накопления копилка piggy savings", reuse: "piggy_bank", paths: [] },
  { id: "card", cat: "fin", label: "Карта", keywords: "карта оплата bank card", reuse: "", paths: ["M3 8a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3zm0 2h18M7 15h.01M11 15h2"] },
  { id: "coins", cat: "fin", label: "Монеты", keywords: "деньги монеты coins money", reuse: "", paths: ["M9 14c0 1.657 2.686 3 6 3s6-1.343 6-3s-2.686-3-6-3s-6 1.343-6 3", "M9 14v4c0 1.656 2.686 3 6 3s6-1.344 6-3v-4M3 6c0 1.072 1.144 2.062 3 2.598s4.144.536 6 0S15 7.072 15 6s-1.144-2.062-3-2.598s-4.144-.536-6 0S3 4.928 3 6", "M3 6v10c0 .888.772 1.45 2 2", "M3 11c0 .888.772 1.45 2 2"] },
  { id: "chart_up", cat: "fin", label: "График вверх", keywords: "график рост инвестиции chart up growth", reuse: "", paths: ["M4 19h16M4 15l4-6l4 2l4-5l4 4"] },
  { id: "palette", cat: "fin", label: "Палитра", keywords: "рисование палитра palette art", reuse: "palette", paths: [] },
  { id: "brush", cat: "fin", label: "Кисть", keywords: "кисть рисование brush paint", reuse: "", paths: ["M3 21v-4a4 4 0 1 1 4 4z", "M21 3A16 16 0 0 0 8.2 13.2M21 3a16 16 0 0 1-10.2 12.8", "M10.6 9a9 9 0 0 1 4.4 4.4"] },
  { id: "pen", cat: "fin", label: "Ручка", keywords: "ручка письмо pen write", reuse: "", paths: ["m14 6l7 7l-4 4", "M5.828 18.172a2.83 2.83 0 0 0 4 0L20.414 7.586a2 2 0 0 0 0-2.829l-1.171-1.171a2 2 0 0 0-2.829 0L5.828 14.172a2.83 2.83 0 0 0 0 4M4 20l1.768-1.768"] },
  { id: "camera", cat: "fin", label: "Камера", keywords: "фото камера camera photo", reuse: "camera", paths: [] },
  { id: "music", cat: "fin", label: "Музыка", keywords: "музыка нота music note", reuse: "music", paths: [] },
  { id: "guitar", cat: "fin", label: "Гитара", keywords: "гитара музыка guitar music", reuse: "guitar", paths: [] },
  { id: "piano", cat: "fin", label: "Пианино", keywords: "пианино музыка piano music", reuse: "", paths: ["M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zm6 12v-6", "M8 5v8h2V5m5 14v-6m-1-8v8h2V5"] },
  { id: "gamepad", cat: "fin", label: "Игры", keywords: "игры геймпад gamepad game", reuse: "", paths: ["M2 8a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2zm4 4h4m-2-2v4m7-3v.01M18 13v.01"] },
  { id: "chess", cat: "fin", label: "Шахматы", keywords: "шахматы логика chess", reuse: "chess", paths: [] },
  { id: "phone", cat: "fin", label: "Телефон", keywords: "телефон позвонить phone call", reuse: "", paths: ["M5 4h4l2 5l-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"] },
  { id: "hearts", cat: "fin", label: "Сердце", keywords: "любовь сердце heart love", reuse: "", paths: ["M19.5 12.572L12 20l-7.5-7.428A5 5 0 1 1 12 6.006a5 5 0 1 1 7.5 6.572"] },
  { id: "family", cat: "fin", label: "Семья", keywords: "семья люди family people", reuse: "", paths: ["M5 7a4 4 0 1 0 8 0a4 4 0 1 0-8 0M3 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2m1-17.87a4 4 0 0 1 0 7.75M21 21v-2a4 4 0 0 0-3-3.85"] },
  { id: "gift", cat: "fin", label: "Подарок", keywords: "подарок забота gift present", reuse: "gift", paths: [] },
  { id: "globe", cat: "fin", label: "Мир", keywords: "мир глобус путешествие globe world travel", reuse: "", paths: ["M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0", "M12 2a14.5 14.5 0 0 0 0 20a14.5 14.5 0 0 0 0-20M2 12h20"] },
  { id: "rocket", cat: "fin", label: "Ракета", keywords: "ракета запуск цель rocket launch", reuse: "", paths: ["M4 13a8 8 0 0 1 7 7a6 6 0 0 0 3-5a9 9 0 0 0 6-8a3 3 0 0 0-3-3a9 9 0 0 0-8 6a6 6 0 0 0-5 3", "M7 14a6 6 0 0 0-3 6a6 6 0 0 0 6-3m4-8a1 1 0 1 0 2 0a1 1 0 1 0-2 0"] },
]);

export const HABIT_PICKER_CATEGORIES = Object.freeze([
  { id: "hygiene", name: "Гигиена и уход" },
  { id: "health", name: "Здоровье и лекарства" },
  { id: "sleep", name: "Сон, режим и менталка" },
  { id: "detox", name: "Детокс и отказ от вредного" },
  { id: "food", name: "Вода и питание" },
  { id: "sport", name: "Спорт и движение" },
  { id: "home", name: "Дом, быт и питомцы" },
  { id: "study", name: "Учёба, работа и фокус" },
  { id: "fin", name: "Финансы, творчество и люди" }
]);

export const HABIT_PICKER_ICONS = Object.freeze(HABIT_PICKER_SEEDS.map(entry => {
  const paths = entry.paths.length ? entry.paths : (HABIT_ICON_PATHS[entry.reuse] || []);
  return Object.freeze({
    id: entry.id,
    cat: entry.cat,
    label: entry.label,
    keywords: entry.keywords,
    paths: Object.freeze([...paths])
  });
}));
export const HABIT_PICKER_ICON_MAP = new Map(HABIT_PICKER_ICONS.map(entry => [entry.id, entry]));
export const HABIT_PICKER_ICON_COUNT = HABIT_PICKER_ICONS.length;

export const HABIT_EMOJI_GROUPS = Object.freeze([
  { id: "hygiene", name: "Гигиена и уход", keywords: "гигиена уход мыться душ зубы щетка мыло кожа волосы баня hygiene selfcare", emojis: ["🪥", "🦷", "🚿", "🛁", "🧴", "🪒", "🧼", "💇", "🧖", "🧻", "🪞", "🫧"] },
  { id: "health", name: "Здоровье и лекарства", keywords: "здоровье таблетки лекарство врач сердце давление blood health medicine", emojis: ["💊", "🩺", "🌡️", "⚖️", "👁️", "❤️‍🩹", "🩹", "💉", "🧬", "🫀", "🩸", "🏥"] },
  { id: "sleep", name: "Сон, режим и менталка", keywords: "сон ночь режим утро медитация дыхание дневник настроение sleep night calm", emojis: ["🛏️", "🌙", "⏰", "🌅", "🧘", "🌬️", "📓", "😊", "🧠", "🪟", "🌃", "💤"] },
  { id: "detox", name: "Детокс и отказ от вредного", keywords: "детокс отказ телефон экран курение алкоголь сахар кофе vape no detox quit", emojis: ["📵", "📺", "🚭", "🍷", "🍬", "☕", "⏳", "🚫", "🧃", "🍭", "🚬", "📴"] },
  { id: "food", name: "Вода и питание", keywords: "вода пить еда питание гидратация завтрак обед ужин food water meal", emojis: ["💧", "🥤", "☕", "🍵", "🍽️", "👨‍🍳", "🥗", "🍎", "🥑", "🥕", "🍗", "🍲", "🍞", "🍪", "🥚", "🐟"] },
  { id: "sport", name: "Спорт и движение", keywords: "спорт шаги прогулка бег ходьба тренировка зал плавание велосипед sport move walk run", emojis: ["👟", "🏋️", "🚴", "🏊", "🧘", "🏔️", "🥊", "🏀", "🏓", "⛷️", "⏱️", "🏅", "⚡", "🪜"] },
  { id: "home", name: "Дом, быт и питомцы", keywords: "дом быт уборка пол стирка посуда мусор растение питомец собака кошка home clean pet", emojis: ["🧹", "🧺", "🧼", "🍽️", "🗑️", "🪴", "🏠", "🛒", "🔧", "🚗", "🐶", "🐱", "🐾", "🥣", "👕"] },
  { id: "study", name: "Учёба, работа и фокус", keywords: "учеба работа фокус чтение английский язык код математика книга study work read focus", emojis: ["📖", "📚", "🇬🇧", "💻", "⌨️", "🧮", "🎙️", "🎧", "🎯", "💼", "✉️", "📅", "🎓", "📰", "📝"] },
  { id: "fin", name: "Финансы, творчество и люди", keywords: "финансы деньги бюджет расходы творчество музыка люди семья подарок money art music family", emojis: ["💰", "🐷", "💳", "🪙", "📈", "🎨", "🖌️", "🖊️", "📷", "🎵", "🎸", "🎹", "🎮", "♟️", "📞", "❤️", "👨‍👩‍👧", "🎁", "🌍", "🚀"] }
]);

const HABIT_EMOJI_ITEMS_BUILT = [];
const HABIT_EMOJI_SEEN = new Set();
for (const group of HABIT_EMOJI_GROUPS) {
  for (const emoji of group.emojis) {
    if (HABIT_EMOJI_SEEN.has(emoji)) continue;
    HABIT_EMOJI_SEEN.add(emoji);
    HABIT_EMOJI_ITEMS_BUILT.push(Object.freeze({
      emoji, cat: group.id, name: group.name,
      keywords: `${group.keywords} ${emoji}`
    }));
  }
}
export const HABIT_EMOJI_ITEMS = Object.freeze(HABIT_EMOJI_ITEMS_BUILT);
export const HABIT_EMOJI_COUNT = HABIT_EMOJI_ITEMS.length;

const UI_ICON_PATHS = Object.freeze({
  plus: ["M12 5v14", "M5 12h14"],
  check: ["M4 12l5 5L20 6"],
  close: ["M6 6l12 12", "M18 6L6 18"],
  chart: ["M4 20V10", "M10 20V4", "M16 20v-7", "M2 20h20"],
  pencil: ["M4 20h4L20 8l-4-4L4 16z", "M14 6l4 4"],
  arrowUp: ["M12 19V5", "M6 11l6-6 6 6"],
  arrowDown: ["M12 5v14", "M6 13l6 6 6-6"],
  archive: ["M3 5h18v4H3z", "M5 9h14v10H5z", "M10 13h4"],
  search: ["M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z", "M16.2 16.2L21 21"],
  target: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M12 12h.01"]
});

const ICON_PATHS = Object.freeze({ ...HABIT_ICON_PATHS, ...UI_ICON_PATHS });
/* v5.27: два бытовых глифа получают тонкий второй слой — duotone без растровых картинок. */
const DUOTONE_DETAILS = Object.freeze({
  vacuum: ["M8.2 16.2h5.2", "M15.8 9.4a2.1 2.1 0 0 1 .5 3.8", "M6.4 21h7"],
  shower: ["M4.8 10.6h10.6", "M8 16.2v1.1", "M12 16.2v1.1", "M16 16.2v1.1"]
});

export function normalizeHabitEmoji(value) {
  const raw = String(value == null ? "" : value).trim();
  const body = (raw.startsWith("emoji:") ? raw.slice(6) : raw).trim();
  if (!body || body.length > 24) return "";
  if (/[\u0000-\u001f\u007f<>"'`]/.test(body)) return "";
  return body;
}

/* Старые SVG-ID важнее не ломать: неизвестное значение по-прежнему уходит
   в resolveHabitIcon, а emoji: и новые ID каталога сохраняются как есть. */
export function normalizeHabitIconValue(value, name = "") {
  const raw = String(value == null ? "" : value).trim();
  if (raw.startsWith("emoji:")) {
    const emoji = normalizeHabitEmoji(raw);
    if (emoji) return "emoji:" + emoji;
  }
  if (HABIT_PICKER_ICON_MAP.has(raw)) return raw;
  return resolveHabitIcon(raw, name);
}

export function habitGlyphInfo(value) {
  const raw = String(value == null ? "" : value).trim();
  const emoji = raw.startsWith("emoji:") ? normalizeHabitEmoji(raw) : "";
  if (emoji) return { kind: "emoji", id: "emoji:" + emoji, text: emoji, label: emoji, paths: [] };
  const direct = HABIT_PICKER_ICON_MAP.get(raw);
  if (direct) return { kind: "svg", id: direct.id, text: "", label: direct.label, paths: direct.paths };
  const resolved = resolveHabitIcon(raw);
  const entry = HABIT_PICKER_ICON_MAP.get(resolved);
  return {
    kind: "svg", id: resolved, text: "",
    label: entry?.label || HABIT_ICON_LABELS[resolved] || resolved,
    paths: entry?.paths || ICON_PATHS[resolved] || ICON_PATHS.target
  };
}

export function habitGlyphLabel(value) {
  return habitGlyphInfo(value).label;
}

export function renderHabitGlyph(value, { size = 24, className = "" } = {}) {
  const info = habitGlyphInfo(value);
  if (info.kind === "emoji") {
    const span = el("span", { class: ("habits-glyph-emoji " + className).trim(), "aria-hidden": "true" });
    span.textContent = info.text;
    span.style.fontSize = `${Math.max(14, Math.round(size * 0.76))}px`;
    span.style.lineHeight = "1";
    return span;
  }
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  if (className) svg.setAttribute("class", className);
  for (const d of info.paths) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

function pickerHaystack(entry) {
  return `${entry.id} ${entry.label || entry.name || ""} ${entry.keywords || ""}`.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
}
function pickerMatches(entry, query) {
  const text = pickerHaystack(entry);
  return String(query || "").toLowerCase().replace(/ё/g, "е").trim().split(/\s+/).filter(Boolean).every(word => text.includes(word));
}
export function searchHabitPickerIcons(query = "", category = "all") {
  const list = category && category !== "all"
    ? HABIT_PICKER_ICONS.filter(entry => entry.cat === category)
    : HABIT_PICKER_ICONS;
  const q = String(query || "").trim();
  return q ? list.filter(entry => pickerMatches(entry, q)) : [...list];
}
export function searchHabitPickerEmoji(query = "", category = "all") {
  const list = category && category !== "all"
    ? HABIT_EMOJI_ITEMS.filter(entry => entry.cat === category)
    : HABIT_EMOJI_ITEMS;
  const q = String(query || "").trim();
  return q ? list.filter(entry => pickerMatches(entry, q)) : [...list];
}
const SVG_NS = "http://www.w3.org/2000/svg";

/* ---------- Чистое ядро ---------- */

export function habitDateISO(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseISO(dateISO) {
  const text = String(dateISO || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(`${text}T00:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function addDaysISO(dateISO, days) {
  const date = parseISO(dateISO);
  if (!date) return String(dateISO || "");
  date.setDate(date.getDate() + Number(days || 0));
  return habitDateISO(date);
}

/* v5.9 (FIX-06): плавающее окно дат. offset — сдвиг последней ячейки относительно «сегодня» в днях (отрицательный — в прошлое, положительный — в будущее). */
export const HABIT_DATE_MODES = Object.freeze(["both", "dates", "days"]);
export const HABIT_DATE_MODE_LS = "hub_habits_datemode_v1";
/* v5.26: окна 3 / 5 / 7 / 9 дней, сегодня строго в центре. */
export const HABIT_WINDOW_DAYS = Object.freeze([3, 5, 7, 9]);
export const HABIT_WINDOW_DEFAULT = 7;
export const HABIT_WINDOW_LEGACY = Object.freeze({ 2: 3, 10: 9 });
export function normalizeHabitWindow(value) {
  const size = Number(value);
  if (Object.prototype.hasOwnProperty.call(HABIT_WINDOW_LEGACY, size)) return HABIT_WINDOW_LEGACY[size];
  return HABIT_WINDOW_DAYS.includes(size) ? size : HABIT_WINDOW_DEFAULT;
}
/* v5.26: симметричное окно — половина в прошлом, сегодня ровно в центре, половина в будущем. */
export function habitWindowDates(todayISOValue, windowSize = HABIT_WINDOW_DEFAULT, offset = 0) {
  const size = normalizeHabitWindow(windowSize);
  const half = Math.floor(size / 2);
  const startShift = Math.trunc(Number(offset) || 0) - half;
  const out = [];
  for (let step = 0; step < size; step += 1) out.push(addDaysISO(todayISOValue, startShift + step));
  return out;
}
/* v5.27: будущее сильнее любого сохранённого статуса; сегодня — отдельное состояние. */
export function habitHeatmapState(cell = {}, todayISOValue = habitDateISO()) {
  const today = parseISO(todayISOValue) ? todayISOValue : habitDateISO();
  const date = String(cell.date || "");
  if (cell.future === true || (parseISO(date) && date > today)) return "future";
  if (cell.done) return "done";
  if (cell.today === true || date === today) return "today";
  if (cell.scheduled) return "scheduled";
  return "rest";
}

export function isFutureHabitDate(dateISO, todayISOValue = habitDateISO()) {
  const date = parseISO(dateISO);
  const today = parseISO(todayISOValue);
  return Boolean(date && today && String(dateISO) > String(todayISOValue));
}

/* Убираем будущие отметки мягкими надгробиями: облако не вернёт их обратно. */
export function cleanFutureHabitLogs(records, todayISOValue = habitDateISO(), now = Date.now()) {
  const today = parseISO(todayISOValue) ? todayISOValue : habitDateISO();
  const tombstones = [];
  const out = [];
  for (const raw of Array.isArray(records) ? records : []) {
    if (!raw || typeof raw !== "object") continue;
    const date = String(raw.date || "");
    if (date > today && Number(raw.count) > 0 && !raw.deleted) {
      const record = { ...raw, count: 0, deleted: true, updatedAt: Number(now) || Date.now() };
      tombstones.push(record);
      out.push(record);
    } else out.push(raw);
  }
  return { records: out, tombstones, changed: tombstones.length > 0, removed: tombstones.length };
}
export function shiftHabitWindow(offset, windowSize, direction) {
  const size = normalizeHabitWindow(windowSize);
  return Math.trunc(Number(offset) || 0) + (direction < 0 ? -size : size);
}
export function formatHabitDateLabel(dateISO, mode = "both") {
  const date = new Date(`${dateISO}T00:00:00`);
  const weekday = new Intl.DateTimeFormat("ru-RU", { weekday: "short" }).format(date).replace(".", "");
  const day = String(date.getDate());
  const kind = HABIT_DATE_MODES.includes(mode) ? mode : "both";
  const text = kind === "dates" ? day : kind === "days" ? weekday : `${weekday} ${day}`;
  return { weekday, day, text, mode: kind };
}

export function daysBetweenISO(fromISO, toISO) {
  const from = parseISO(fromISO);
  const to = parseISO(toISO);
  if (!from || !to) return 0;
  return Math.round((to.getTime() - from.getTime()) / 86400000);
}

export function isoWeekday(dateISO) {
  const date = parseISO(dateISO);
  if (!date) return 0;
  const day = date.getDay();
  return day === 0 ? 7 : day;
}

function scheduleOf(habit) {
  const raw = habit && typeof habit.schedule === "object" && habit.schedule ? habit.schedule : {};
  const type = HABIT_SCHEDULE_TYPES.includes(raw.type) ? raw.type : "daily";
  const days = Array.isArray(raw.days)
    ? raw.days.map(Number).filter(day => day >= 1 && day <= 7)
    : [];
  return {
    type,
    days: days.length ? [...new Set(days)].sort((a, b) => a - b) : [1, 3, 5],
    times: Math.min(7, Math.max(1, Math.round(Number(raw.times) || 3))),
    every: Math.min(365, Math.max(1, Math.round(Number(raw.every) || 2)))
  };
}

export function habitGoal(habit) {
  return Math.min(20, Math.max(1, Math.round(Number(habit?.goal) || 1)));
}

/* v5.33: нижняя граница проекции привычки в Планнер — дата её создания.
   Валидный startDate главнее, иначе берём createdAt, а самая ранняя реальная
   отметка может опустить границу ниже. Без всех трёх полей — пустая строка,
   чтобы старые записи продолжали проецироваться как раньше. */
function localDayKey(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "";
  return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
}
export function habitStartDateIso(habit) {
  if (!habit || typeof habit !== "object") return "";
  let floor = typeof habit.startDate === "string" && parseISO(habit.startDate) ? habit.startDate : "";
  if (!floor) {
    const created = Number(habit.createdAt);
    if (Number.isFinite(created) && created > 0) floor = localDayKey(new Date(created));
  }
  const logs = habit.logs && typeof habit.logs === "object" && !Array.isArray(habit.logs) ? habit.logs : null;
  if (logs) {
    const days = Object.keys(logs)
      .filter(key => parseISO(key) && Number(logs[key]) > 0)
      .sort();
    if (days.length && (!floor || days[0] < floor)) floor = days[0];
  }
  return floor;
}

/* Запланирована ли привычка на дату. Пропуск НЕзапланированного дня не считается провалом. */
export function isHabitScheduledForDate(habit, dateISO) {
  if (!habit || typeof habit !== "object") return false;
  if (!parseISO(dateISO)) return false;
  const schedule = scheduleOf(habit);
  if (schedule.type === "daily") return true;
  if (schedule.type === "weekdays") return schedule.days.includes(isoWeekday(dateISO));
  if (schedule.type === "times_per_week") return true;
  const anchor = typeof habit.startDate === "string" && parseISO(habit.startDate) ? habit.startDate : dateISO;
  const diff = daysBetweenISO(anchor, dateISO);
  if (diff < 0) return false;
  return diff % schedule.every === 0;
}

function logCountFor(logsMap, habitId, dateISO) {
  const logs = logsMap && typeof logsMap === "object" ? logsMap[habitId] : null;
  if (!logs || typeof logs !== "object") return 0;
  const value = Number(logs[dateISO] ?? 0);
  return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

export function habitLogCount(logsMap, habitId, dateISO) {
  return logCountFor(logsMap, habitId, dateISO);
}

export function isHabitDone(habit, logsMap, dateISO) {
  return logCountFor(logsMap, habit?.id, dateISO) >= habitGoal(habit);
}

/* ---------- v4.6 (P2-7): Calm Tech «Заморозка серии» ----------
   - 2 автоматические заморозки в календарный месяц (0–3, по умолчанию 2 у сохранённой привычки);
   - ручная «❄ Пауза»: дни из habit.frozenDates;
   - замороженный день не увеличивает серию и не обнуляет её;
   - никаких очков, уровней и штрафов. */
export const HABIT_FREEZE_DEFAULT = 2;
export const HABIT_FREEZE_MAX = 3;
const STREAK_WINDOW_DAYS = 730;

/* У «сырого» объекта без поля freezePerMonth автозаморозок нет (старое поведение чистой функции);
   normalizeHabit подставляет 2 каждой сохранённой привычке. */
export function habitFreezeAllowance(habit) {
  if (!habit || typeof habit !== "object" || habit.freezePerMonth === undefined || habit.freezePerMonth === null) return 0;
  const value = Math.round(Number(habit.freezePerMonth));
  return Number.isFinite(value) ? Math.min(HABIT_FREEZE_MAX, Math.max(0, value)) : 0;
}

export function normalizeFrozenDates(list) {
  const out = new Set();
  for (const value of Array.isArray(list) ? list : []) {
    const iso = String(value || "");
    if (parseISO(iso)) out.add(iso);
  }
  return [...out].sort().slice(-400);
}

export function isHabitFrozenDate(habit, dateISO) {
  return normalizeFrozenDates(habit?.frozenDates).includes(String(dateISO));
}

/* Включает/выключает ручную паузу на день. Возвращает НОВЫЙ массив frozenDates. */
export function toggleFrozenDate(habit, dateISO) {
  const current = normalizeFrozenDates(habit?.frozenDates);
  if (!parseISO(dateISO)) return current;
  return current.includes(dateISO) ? current.filter(item => item !== dateISO) : normalizeFrozenDates([...current, dateISO]);
}

/* «Был в отпуске»: замораживает запланированные, но пропущенные дни до вчера (не дальше maxDays назад). */
export function freezeMissedDays(habit, logsMap, todayISO, maxDays = 21) {
  const today = parseISO(todayISO) ? todayISO : habitDateISO();
  const limit = Math.min(60, Math.max(1, Math.round(Number(maxDays) || 21)));
  const goal = habitGoal(habit);
  let frozen = normalizeFrozenDates(habit?.frozenDates);
  for (let step = 1; step <= limit; step += 1) {
    const iso = addDaysISO(today, -step);
    if (!iso || !isHabitScheduledForDate(habit, iso)) continue;
    if (logCountFor(logsMap, habit?.id, iso) >= goal) continue;
    frozen = normalizeFrozenDates([...frozen, iso]);
  }
  return frozen;
}

/* v5.42 (AUDIT-W2): недельная цель «X раз в неделю» уже закрыта на этой ISO-неделе,
   а сегодня ещё не отмечено — значит докучать ежедневно не нужно. */
export function habitWeeklyTargetMet(habit, logsMap, dateISO) {
  if (!habit || typeof habit !== "object") return false;
  const schedule = scheduleOf(habit);
  if (schedule.type !== "times_per_week") return false;
  const iso = parseISO(dateISO) ? dateISO : habitDateISO();
  const goal = habitGoal(habit);
  if (logCountFor(logsMap, habit.id, iso) >= goal) return false;
  const monday = addDaysISO(iso, -((isoWeekday(iso) || 1) - 1));
  let doneDays = 0;
  for (let offset = 0; offset < 7; offset += 1) {
    const day = addDaysISO(monday, offset);
    if (!day) continue;
    if (logCountFor(logsMap, habit.id, day) >= goal) doneDays += 1;
  }
  return doneDays >= schedule.times;
}

/* Единый проход вперёд: текущая и лучшая серия с учётом заморозок.
   Сегодняшний день нейтрален (прощается), незапланированные дни пропускаются. */
export function computeHabitStreaks(habit, logsMap, todayISO) {
  const result = { current: 0, best: 0, freezesUsed: 0 };
  if (!habit || typeof habit !== "object") return result;
  const today = parseISO(todayISO) ? todayISO : habitDateISO();
  const goal = habitGoal(habit);
  /* v5.42 (AUDIT-W2): «X раз в неделю» считаем неделями Пн–Вс, а не днями —
     иначе отдых между тренировками рвал серию. */
  const weeklySchedule = scheduleOf(habit);
  if (weeklySchedule.type === "times_per_week") {
    const target = Math.max(1, Math.round(Number(weeklySchedule.times) || 1));
    const currentMonday = addDaysISO(today, -((isoWeekday(today) || 1) - 1));
    let runWeeks = 0;
    /* Серия считается от последней завершённой недели: первая неудача закрывает
       текущую серию, но более ранние недели всё ещё нужны для «лучшей». */
    let currentClosed = false;
    const weeks = Math.max(1, Math.floor(STREAK_WINDOW_DAYS / 7));
    for (let back = 0; back < weeks; back += 1) {
      const monday = addDaysISO(currentMonday, -7 * back);
      if (!monday) break;
      let doneDays = 0;
      for (let offset = 0; offset < 7; offset += 1) {
        const day = addDaysISO(monday, offset);
        if (!day || day > today) continue;
        if (logCountFor(logsMap, habit.id, day) >= goal) doneDays += 1;
      }
      if (doneDays >= target) {
        runWeeks += 1;
        if (runWeeks > result.best) result.best = runWeeks;
      } else if (back === 0) {
        continue; /* текущая неделя ещё идёт — серию не рвём */
      } else if (!currentClosed) {
        currentClosed = true;
        result.current = runWeeks;
        runWeeks = 0;
      } else {
        runWeeks = 0;
      }
    }
    if (!currentClosed) result.current = runWeeks;
    return result;
  }
  const allowance = habitFreezeAllowance(habit);
  const manual = new Set(normalizeFrozenDates(habit.frozenDates));
  const usedByMonth = new Map();
  let run = 0;
  for (let step = STREAK_WINDOW_DAYS - 1; step >= 0; step -= 1) {
    const iso = addDaysISO(today, -step);
    if (!iso || !isHabitScheduledForDate(habit, iso)) continue;
    if (logCountFor(logsMap, habit.id, iso) >= goal) {
      run += 1;
      if (run > result.best) result.best = run;
    } else if (iso === today || manual.has(iso)) {
      continue; /* нейтральный день: серия не растёт и не рвётся */
    } else if (run > 0 && allowance > 0 && (usedByMonth.get(iso.slice(0, 7)) || 0) < allowance) {
      usedByMonth.set(iso.slice(0, 7), (usedByMonth.get(iso.slice(0, 7)) || 0) + 1);
      result.freezesUsed += 1;
    } else {
      run = 0;
    }
  }
  result.current = run;
  return result;
}

/* Текущая серия: пропуск внутри лимита заморозок и ручные паузы серию не рвут. */
export function calculateHabitStreak(habit, logsMap, todayISO) {
  return computeHabitStreaks(habit, logsMap, todayISO).current;
}

export function calculateBestHabitStreak(habit, logsMap, todayISO) {
  const { best, current } = computeHabitStreaks(habit, logsMap, todayISO);
  return Math.max(best, current);
}

/* Спокойная подпись серии: вместо резкого «серия 0» — «Новая серия · Лучшая: N». */
export function habitStreakLabel(habit, logsMap, todayISO) {
  const { current, best } = computeHabitStreaks(habit, logsMap, todayISO);
  if (current >= 2) return { kind: "active", text: `Серия ${current}`, current, best: Math.max(best, current) };
  if (current < 2 && best >= 3) return { kind: "fresh", text: `Новая серия · Лучшая: ${best}`, current, best };
  return { kind: "none", text: "", current, best: Math.max(best, current) };
}

/* Процент выполнения за окно: только по запланированным дням. */
export function calculateCompletionRate(habit, logsMap, days, todayISO) {
  if (!habit || typeof habit !== "object") return 0;
  const windowDays = Math.min(365, Math.max(1, Math.round(Number(days) || 7)));
  const today = parseISO(todayISO) ? todayISO : habitDateISO();
  const goal = habitGoal(habit);
  /* v5.42 (AUDIT-W2): для «X раз в неделю» процент считаем по ISO-неделям. */
  const weeklySchedule = scheduleOf(habit);
  if (weeklySchedule.type === "times_per_week") {
    const target = Math.max(1, Math.round(Number(weeklySchedule.times) || 1));
    const byWeek = new Map();
    for (let step = 0; step < windowDays; step += 1) {
      const iso = addDaysISO(today, -step);
      if (!iso) continue;
      const monday = addDaysISO(iso, -((isoWeekday(iso) || 1) - 1));
      const bucket = byWeek.get(monday) || { done: 0 };
      if (logCountFor(logsMap, habit.id, iso) >= goal) bucket.done += 1;
      byWeek.set(monday, bucket);
    }
    if (!byWeek.size) return 0;
    let met = 0;
    for (const bucket of byWeek.values()) if (bucket.done >= target) met += 1;
    return Math.round((met / byWeek.size) * 100);
  }
  let scheduled = 0;
  let done = 0;
  for (let step = 0; step < windowDays; step += 1) {
    const iso = addDaysISO(today, -step);
    if (!isHabitScheduledForDate(habit, iso)) continue;
    scheduled += 1;
    if (logCountFor(logsMap, habit.id, iso) >= goal) done += 1;
  }
  if (!scheduled) return 0;
  return Math.round((done / scheduled) * 100);
}

/* Матрица теплокарты: недели по 7 дней (Пн–Вс), последняя неделя содержит todayISO. */
export function buildHabitHeatmapMatrix(habit, logsMap, weeks = 16, todayISO) {
  const total = Math.min(52, Math.max(4, Math.round(Number(weeks) || 16)));
  const today = parseISO(todayISO) ? todayISO : habitDateISO();
  const goal = habitGoal(habit);
  const weekday = isoWeekday(today) || 1;
  const lastMonday = addDaysISO(today, -(weekday - 1));
  const firstMonday = addDaysISO(lastMonday, -(total - 1) * 7);
  const matrix = [];
  for (let week = 0; week < total; week += 1) {
    const column = [];
    for (let day = 0; day < 7; day += 1) {
      const iso = addDaysISO(firstMonday, week * 7 + day);
      const count = logCountFor(logsMap, habit?.id, iso);
      const scheduled = isHabitScheduledForDate(habit, iso);
      const future = iso > today;
      const isToday = iso === today;
      const done = !future && count >= goal;
      const cell = {
        date: iso,
        scheduled,
        count,
        goal,
        done,
        future,
        today: isToday,
        level: future ? 0 : done ? 2 : count > 0 ? 1 : 0
      };
      cell.state = habitHeatmapState(cell, today);
      column.push(cell);
    }
    matrix.push(column);
  }
  return matrix;
}

/* Контрастная галочка для плитки привычки: белая или тёмная, что читаемее. */
export function channelLuminance(channel) {
  const value = Math.min(255, Math.max(0, Number(channel) || 0)) / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex) {
  const text = String(hex || "").replace("#", "");
  if (text.length !== 6) return 0;
  const r = parseInt(text.slice(0, 2), 16);
  const g = parseInt(text.slice(2, 4), 16);
  const b = parseInt(text.slice(4, 6), 16);
  if ([r, g, b].some(value => Number.isNaN(value))) return 0;
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b);
}

export function readableOn(hex) {
  const luminance = relativeLuminance(hex);
  const withWhite = 1.05 / (luminance + 0.05);
  const withBlack = (luminance + 0.05) / 0.05;
  return withBlack >= withWhite ? "#0a0a0a" : "#ffffff";
}

export function habitScheduleLabel(habit) {
  const schedule = scheduleOf(habit);
  if (schedule.type === "daily") return "Каждый день";
  if (schedule.type === "weekdays") {
    const names = HABIT_WEEKDAYS.filter(day => schedule.days.includes(day.iso)).map(day => day.short);
    return names.length ? names.join(", ") : "По дням недели";
  }
  if (schedule.type === "times_per_week") return `${schedule.times} раз в неделю`;
  return schedule.every === 1 ? "Каждый день" : `Раз в ${schedule.every} дн.`;
}

export function buildHabitLogsMap(records) {
  const map = {};
  /* v5.42 (AUDIT-W2): старые записи с id «habit:date» и новые «habit_date» могли
     прийти одновременно — выбираем детерминированно: свежий updatedAt, затем count. */
  const winners = new Map();
  for (const record of Array.isArray(records) ? records : []) {
    if (!record || typeof record !== "object") continue;
    const habitId = String(record.habitId || "");
    const date = String(record.date || "");
    if (!habitId || !parseISO(date)) continue;
    const count = Math.max(0, Math.round(Number(record.count) || 0));
    const updatedAt = Number(record.updatedAt || 0) || 0;
    const key = `${habitId}|${date}`;
    const prev = winners.get(key);
    if (prev) {
      if (updatedAt < prev.updatedAt) continue;
      if (updatedAt === prev.updatedAt && count <= prev.count) continue;
    }
    winners.set(key, { updatedAt, count });
    if (!map[habitId]) map[habitId] = {};
    map[habitId][date] = count;
  }
  return map;
}

export function flattenHabitLogs(logsMap) {
  const records = [];
  for (const [habitId, days] of Object.entries(logsMap || {})) {
    for (const [date, count] of Object.entries(days || {})) {
      /* v5.42 (AUDIT-W2): единый разделитель «_» — иначе дубли «habit:date» и «habit_date». */
      if (Number(count) > 0) records.push({ id: `${habitId}_${date}`, habitId, date, count: Math.round(Number(count)), updatedAt: Date.now(), deleted: false });
    }
  }
  return records;
}

/* ---------- Бэкап на флешку: провайдер «habits» ---------- */
export const HABITS_BACKUP_ID = "habits";
export const HABITS_BACKUP_TYPE = "hub_habits_backup";

export async function exportHabitsBackup() {
  const payload = {
    type: HABITS_BACKUP_TYPE,
    schema_version: "1.0",
    exported_at: new Date().toISOString(),
    habits: [],
    logs: [],
    /* v5.84: надгробия уезжают в архив — удалённое не вернётся с флешки. */
    tombstones: []
  };
  try {
    const db = await openDb();
    const [habits, logs] = await Promise.all([idbAll(db, "habits"), idbAll(db, "logs")]);
    const tombstones = readHabitTombstones();
    payload.tombstones = tombstones;
    payload.habits = filterTombstoned(habits.map(normalizeHabit).filter(Boolean), tombstones);
    payload.logs = logs
      .filter(record => record && typeof record.id === "string" && parseISO(String(record.date || "")))
      .map(record => ({ id: String(record.id), habitId: String(record.habitId || ""), date: String(record.date), count: Math.max(0, Math.round(Number(record.count) || 0)), updatedAt: Number(record.updatedAt || 0) || 0 }))
      .filter(record => record.habitId && record.count > 0);
  } catch { /* без IndexedDB бэкап отдаёт пустой, но валидный набор */ }
  return payload;
}

export async function importHabitsBackup(payload) {
  const data = payload && typeof payload === "object" ? payload : null;
  if (!data || data.type !== HABITS_BACKUP_TYPE) return { habits: 0, logs: 0, skipped: true };
  /* v5.84: старый архив без tombstones читается как раньше, а надгробия
     устройства и архива объединяются — удалённая привычка не воскресает. */
  const archiveTombstones = Array.isArray(data.tombstones) ? data.tombstones : [];
  const tombstoneBag = [...readHabitTombstones(), ...archiveTombstones];
  const habits = filterTombstoned(
    (Array.isArray(data.habits) ? data.habits : []).map(normalizeHabit).filter(Boolean),
    tombstoneBag
  );
  if (archiveTombstones.length) {
    const union = [...tombstoneIndex(tombstoneBag).entries()]
      .map(([id, deletedAt]) => ({ id, deletedAt }));
    writeHabitTombstones(union);
  }
  const logs = (Array.isArray(data.logs) ? data.logs : [])
    .filter(record => record && typeof record === "object" && typeof record.habitId === "string" && parseISO(String(record.date || "")))
    /* v5.42: импорт пишет те же id «habit_date», что и flattenHabitLogs.
       v5.78: запись без времени не новее локальной (updatedAt = 1). */
    .map(record => ({ id: `${record.habitId}_${record.date}`, habitId: record.habitId, date: record.date, count: Math.max(0, Math.round(Number(record.count) || 0)), updatedAt: Number(record.updatedAt || 0) || 1, deleted: false }))
    .filter(record => record.count > 0);
  let written = 0;
  try {
    const db = await openDb();
    /* v5.78: флешка объединяется с тем, что уже есть, а не затирает его. */
    const [localHabits, localLogs] = await Promise.all([idbAll(db, "habits"), idbAll(db, "logs")]);
    const mergedHabits = mergeHabitRecords(localHabits, habits);
    const mergedLogs = cleanFutureHabitLogs(mergeHabitLogRecords(localLogs, logs), habitDateISO(), Date.now()).records;
    for (const habit of mergedHabits) { await idbPut(db, "habits", habit); written += 1; }
    for (const record of mergedLogs) { await idbPut(db, "logs", record); written += 1; }
  } catch (error) {
    console.warn("habits import:", error);
    return { habits: 0, logs: 0, skipped: true };
  }
  return { habits: habits.length, logs: logs.length, written };
}

/* v4.7: чистая сводка привязанных привычек для Roadmap «Сегодня» (без UI и без IndexedDB). */
export function linkedHabitsStatus(habits, logsMap, source, dateISO) {
  const out = [];
  for (const habit of Array.isArray(habits) ? habits : []) {
    if (!habit || habit.archived || habit.deleted || habit.autoEvent !== source) continue;
    if (!isHabitScheduledForDate(habit, dateISO)) continue;
    out.push({ id: habit.id, name: habit.name, done: isHabitDone(habit, logsMap || {}, dateISO), count: habitLogCount(logsMap || {}, habit.id, dateISO), goal: habitGoal(habit) });
  }
  return out;
}

/* v5.39: SRS → Habits bridge only offers a calm manual transition. This lookup is read-only. */
export function findEnglishHabitCandidate(habits, logsMap, todayISO) {
  const today = String(todayISO || "");
  const candidates = (Array.isArray(habits) ? habits : []).filter(habit => {
    if (!habit || typeof habit !== "object" || !habit.id) return false;
    if (habit.archived || habit.deleted) return false;
    if (!isHabitScheduledForDate(habit, today)) return false;
    return !isHabitDone(habit, logsMap || {}, today);
  });
  const match = candidates.find(habit => habit.autoEvent === "reader")
    || candidates.find(habit => ENGLISH_HABIT_NAME.test(String(habit.name || "")));
  if (!match) return null;
  return {
    id: match.id,
    name: String(match.name || ""),
    count: habitLogCount(logsMap || {}, match.id, today),
    goal: habitGoal(match)
  };
}

export async function readUnfinishedEnglishHabit(todayISO = habitDateISO()) {
  try {
    const db = await openDb();
    const [habits, logs] = await Promise.all([idbAll(db, "habits"), idbAll(db, "logs")]);
    const normalized = habits.map(normalizeHabit).filter(Boolean);
    return findEnglishHabitCandidate(normalized, buildHabitLogsMap(activeHabitLogs(logs)), todayISO);
  } catch { return null; }
}

export async function readLinkedHabits(source = "roadmap", dateISO = habitDateISO()) {
  try {
    const db = await openDb();
    const [habits, logs] = await Promise.all([idbAll(db, "habits"), idbAll(db, "logs")]);
    return linkedHabitsStatus(habits.map(normalizeHabit).filter(Boolean), buildHabitLogsMap(activeHabitLogs(logs)), source, dateISO);
  } catch { return []; }
}

/* Безголовая авто-отметка: Хаб вызывает её, когда модуль «Привычки» не открыт. */
export async function applyHabitActivity(source, dateISO = habitDateISO()) {
  if (!HABIT_AUTO_EVENTS.includes(source)) return 0;
  if (isFutureHabitDate(dateISO, habitDateISO())) return 0;
  let applied = 0;
  try {
    const db = await openDb();
    const [habits, logs] = await Promise.all([idbAll(db, "habits"), idbAll(db, "logs")]);
    const map = buildHabitLogsMap(activeHabitLogs(logs));
    for (const habit of habits.map(normalizeHabit).filter(Boolean)) {
      if (habit.archived || habit.deleted || habit.autoEvent !== source) continue;
      if (!isHabitScheduledForDate(habit, dateISO) || isHabitDone(habit, map, dateISO)) continue;
      const count = Math.min(20, habitLogCount(map, habit.id, dateISO) + 1);
      await idbPut(db, "logs", { id: `${habit.id}_${dateISO}`, habitId: habit.id, date: dateISO, count, updatedAt: Date.now(), deleted: false });
      applied += 1;
    }
  } catch { /* привычки продолжают работать вручную */ }
  return applied;
}

try { registerBackupProvider(HABITS_BACKUP_ID, exportHabitsBackup, importHabitsBackup); }
catch { /* реестр бэкапа недоступен — привычки продолжают работать локально */ }

/* ---------- Хранилище ---------- */
function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") { reject(new Error("IndexedDB недоступен")); return; }
    let request;
    try { request = indexedDB.open(HABITS_DB_NAME, HABITS_DB_VERSION); }
    catch (error) { reject(error); return; }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("habits")) db.createObjectStore("habits", { keyPath: "id" });
      if (!db.objectStoreNames.contains("logs")) db.createObjectStore("logs", { keyPath: "id" });
    };
    /* v5.13 (I-11): блокировка/обновление схемы в другой вкладке. */
    const timer = setTimeout(() => reject(new Error("Не удалось открыть базу привычек: другая вкладка блокирует базу.")), 5000);
    request.onsuccess = () => {
      clearTimeout(timer);
      const db = request.result;
      try { db.onversionchange = () => { try { db.close(); } catch { /* уже закрыта */ } }; } catch { /* старый браузер */ }
      resolve(db);
    };
    request.onerror = () => { clearTimeout(timer); reject(request.error || new Error("Не удалось открыть базу привычек")); };
    request.onblocked = () => { clearTimeout(timer); reject(new Error("Не удалось открыть базу привычек: другая вкладка блокирует базу.")); };
  });
}

function idbAll(db, store) {
  return new Promise((resolve, reject) => {
    const request = db.transaction(store, "readonly").objectStore(store).getAll();
    request.onsuccess = () => resolve(Array.isArray(request.result) ? request.result : []);
    request.onerror = () => reject(request.error);
  });
}

function idbPut(db, store, value) {
  return new Promise((resolve, reject) => {
    const request = db.transaction(store, "readwrite").objectStore(store).put(value);
    request.onsuccess = () => resolve(true);
    request.onerror = () => reject(request.error);
  });
}

function idbDelete(db, store, key) {
  return new Promise((resolve, reject) => {
    const request = db.transaction(store, "readwrite").objectStore(store).delete(key);
    request.onsuccess = () => resolve(true);
    request.onerror = () => reject(request.error);
  });
}

/* v5.24: восстановление привычек, которые старый Планнер пометил удалёнными
   или архивными. Обычный архив пользователя не трогаем — только явные маркеры. */
export const PLANNER_HABIT_RESTORE_MIGRATION = "v524_restore_planner_deleted_habits";
export function isPlannerDeletedHabit(raw) {
  if (!raw || typeof raw !== "object") return false;
  return raw.plannerDeleted === true || raw.plannerArchived === true ||
    raw.deletedBy === "planner" || raw.archivedBy === "planner" ||
    raw.deletedSource === "planner" || raw.archivedSource === "planner";
}
export function restorePlannerDeletedHabits(list) {
  const restoredIds = [];
  /* v5.84: удалённую пользователем привычку легаси-миграция не воскрешает —
     надгробие сильнее любого старого флага Планнера. */
  const tombstones = readHabitTombstones();
  const habits = (Array.isArray(list) ? list : []).map(raw => {
    if (!isPlannerDeletedHabit(raw) || !raw?.id) return raw;
    if (isTombstonedId(String(raw.id), tombstones)) return raw;
    restoredIds.push(String(raw.id));
    return {
      ...raw,
      archived: false,
      deleted: false,
      deletedAt: 0,
      plannerDeleted: false,
      plannerArchived: false,
      deletedBy: raw.deletedBy === "planner" ? "" : raw.deletedBy,
      archivedBy: raw.archivedBy === "planner" ? "" : raw.archivedBy,
      deletedSource: raw.deletedSource === "planner" ? "" : raw.deletedSource,
      archivedSource: raw.archivedSource === "planner" ? "" : raw.archivedSource,
      restoredBy: PLANNER_HABIT_RESTORE_MIGRATION,
      updatedAt: Math.max(Date.now(), Number(raw.updatedAt || 0) + 1)
    };
  });
  return { habits, restoredIds };
}

function createStore() {
  let db = null;
  let fallback = false;
  const memory = { habits: new Map(), logs: new Map() };
  const cacheKey = store => `hub_habits_cache_${store}`;
  const mirror = (store) => {
    try { localStorage.setItem(cacheKey(store), JSON.stringify([...memory[store].values()])); } catch { /* приватный режим */ }
  };
  const seed = (store) => {
    if (memory[store].size) return;
    try {
      const raw = localStorage.getItem(cacheKey(store));
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) for (const item of parsed) if (item?.id) memory[store].set(item.id, item);
    } catch { /* кэш недоступен */ }
  };
  return {
    async init() {
      if (db || fallback) return;
      try { db = await openDb(); } catch { fallback = true; }
      if (fallback) { seed("habits"); seed("logs"); }
    },
    async all(store) {
      if (db) {
        try {
          const list = await idbAll(db, store);
          for (const item of list) if (item?.id) memory[store].set(item.id, item);
          mirror(store);
          return list;
        } catch { /* переходим к кэшу */ }
      }
      seed(store);
      return [...memory[store].values()];
    },
    async put(store, value) {
      if (!value?.id) return false;
      memory[store].set(value.id, { ...value });
      if (db) { try { await idbPut(db, store, value); } catch { /* останемся на кэше */ } }
      mirror(store);
      return true;
    },
    async remove(store, id) {
      memory[store].delete(id);
      if (db) { try { await idbDelete(db, store, id); } catch { /* останемся на кэше */ } }
      mirror(store);
      return true;
    },
    async replace(store, values) {
      for (const key of [...memory[store].keys()]) await this.remove(store, key);
      for (const value of values || []) await this.put(store, value);
      return true;
    }
  };
}

/* ---------- v5.10 (ECO-01 / ECO-02): привычки как живые дела Планнера ----------
   Привычка НЕ дублируется в hub_planner_db: Планнер каждый раз читает hub_habits_db
   и проецирует только те привычки, у которых syncToPlanner === true и которые
   запланированы на выбранную дату (daily / weekdays / times_per_week / every_n_days). */

export const HABIT_PLANNER_TAGS = Object.freeze(["Личное", "Работа", "Учёба", "Дом", "Покупки"]);
export const HABIT_PLANNER_CAT_DEFAULT = "Личное";
const HABIT_PLANNER_ALIASES = Object.freeze({ "Здоровье": "Дом" });
export const ROADMAP_HABIT_NAME = "IELTS Roadmap";
const PLANNER_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function normalizePlannerCat(value) {
  const raw = String(value || "").trim();
  const resolved = HABIT_PLANNER_ALIASES[raw] || raw;
  return HABIT_PLANNER_TAGS.includes(resolved) ? resolved : HABIT_PLANNER_CAT_DEFAULT;
}

export function normalizePlannerTime(value) {
  const raw = String(value || "").trim();
  return PLANNER_TIME_RE.test(raw) ? raw : "";
}

/* Сколько отметок писать в лог: выполнение доводит до цели, снятие возвращает к нулю. */
/* v5.35: периодическая привычка, пропустившая последний плановый день, один раз
   «доезжает» на сегодня. daily и times_per_week сюда не попадают. */
export function findPeriodicHabitCarryOverDate(habit, logsMap, todayIso, maxLookbackDays = 14, floorIsoOverride = "") {
  if (!habit || typeof habit !== "object") return "";
  if (habit.archived || habit.deleted || !habit.syncToPlanner) return "";
  const schedule = scheduleOf(habit);
  if (schedule.type !== "every_n_days" && schedule.type !== "weekdays") return "";
  const today = String(todayIso || "");
  if (!parseISO(today)) return "";
  if (isHabitScheduledForDate(habit, today)) return "";
  let startIso = habitStartDateIso(habit);
  /* v5.42 (AUDIT-W2): у старых периодических привычек нет startDate — нижняя
     граница из floors не даёт переносу потеряться. */
  const startOverride = /^\d{4}-\d{2}-\d{2}$/.test(String(floorIsoOverride || "")) ? String(floorIsoOverride) : "";
  if (startOverride && (!startIso || startOverride < startIso)) startIso = startOverride;
  if (!startIso || startIso >= today) return "";
  const lookback = Math.max(1, Math.trunc(Number(maxLookbackDays) || 14));
  const floorIso = addDaysISO(today, -lookback);
  let missedIso = "";
  for (let day = addDaysISO(today, -1); day && day >= floorIso; day = addDaysISO(day, -1)) {
    if (day < startIso) break;
    if (isHabitScheduledForDate(habit, day)) { missedIso = day; break; }
  }
  if (!missedIso) return "";
  const goal = habitGoal(habit);
  /* Закрытая ранее (строго до сегодня) плановая попытка отменяет перенос.
     Отметка/прогресс сегодня сохраняет карточку на сегодня, а не прячет её. */
  for (let day = missedIso; day && day < today; day = addDaysISO(day, 1)) {
    if (logCountFor(logsMap, habit.id, day) >= goal) return "";
  }
  return missedIso;
}

export function plannerHabitLogCount(habit, done) {
  return done ? habitGoal(habit) : 0;
}

/* Чистая проекция для Планнера — без DOM и без IndexedDB. */
export function plannerLinkedHabits(habits, logsMap, dateISO, floors = null, options = {}) {
  const out = [];
  for (const habit of Array.isArray(habits) ? habits : []) {
    if (!habit || typeof habit !== "object") continue;
    if (habit.archived || habit.deleted) continue;
    if (!habit.syncToPlanner) continue;
    const scheduledToday = isHabitScheduledForDate(habit, dateISO);
    /* v5.33: привычка не появляется раньше даты создания, если на этот день нет
       настоящей отметки. Сама дата создания и более поздние дни — норма. */
    const floorIso = floors && typeof floors === "object" && Object.prototype.hasOwnProperty.call(floors, String(habit.id))
      ? String(floors[String(habit.id)] || "")
      : habitStartDateIso(habit);
    let carriedOverFrom = "";
    if (!scheduledToday) {
      if (options?.carryOverToday !== true) continue;
      /* v5.42 (AUDIT-W2): floorIso помогает старым периодическим привычкам без
         явного startDate всё равно получить перенос. */
      carriedOverFrom = findPeriodicHabitCarryOverDate(habit, logsMap, dateISO, 14, floorIso);
      if (!carriedOverFrom) continue;
    }
    if (floorIso && String(dateISO || "") < floorIso && habitLogCount(logsMap || {}, habit.id, dateISO) <= 0) continue;
    const goal = habitGoal(habit);
    const count = habitLogCount(logsMap || {}, habit.id, dateISO);
    /* v5.42 (AUDIT-W2): «3/3 за неделю» уже набрано и сегодня пусто — в Планнер не тянем. */
    if (count < goal && habitWeeklyTargetMet(habit, logsMap || {}, dateISO)) continue;
    const projection = {
      id: "habit:" + habit.id,
      habitId: habit.id,
      date: String(dateISO || ""),
      title: String(habit.name || "Привычка").slice(0, 80),
      time: normalizePlannerTime(habit.plannerTime),
      tag: normalizePlannerCat(habit.plannerCat),
      done: count >= goal,
      count,
      goal
    };
    if (carriedOverFrom) projection.carriedOverFrom = carriedOverFrom;
    out.push(projection);
  }
  return out.sort((a, b) => {
    const at = a.time || "99:99", bt = b.time || "99:99";
    if (at !== bt) return at < bt ? -1 : 1;
    return a.title.localeCompare(b.title, "ru");
  });
}

/* v5.84: сколько РЕАЛЬНЫХ отметок у привычки. По этому счёту дубль
   «Пропылесосить» с настоящими галочками побеждает старую копию с пустым
   журналом и неверной чётностью дня. */
function habitRealLogCounts(logs) {
  const counts = new Map();
  for (const raw of Array.isArray(logs) ? logs : []) {
    const record = normalizeHabitLogRecord(raw);
    if (!record || record.deleted || !(record.count > 0)) continue;
    counts.set(record.habitId, (counts.get(record.habitId) || 0) + 1);
  }
  return counts;
}

/* Живое чтение привычек и отметок для одной даты Планнера. */
export async function readPlannerLinkedHabits(dateISO = habitDateISO()) {
  try {
    const db = await openDb();
    const [habits, logs] = await Promise.all([idbAll(db, "habits"), idbAll(db, "logs")]);
    const map = buildHabitLogsMap(activeHabitLogs(logs));
    /* Границы считаем по СЫРЫМ записям: normalizeHabit подставляет сегодняшнюю
       дату, и по ней нельзя отличить старую привычку от новой. */
    const floors = {};
    for (const raw of habits) {
      if (!raw || typeof raw !== "object" || !raw.id) continue;
      floors[String(raw.id)] = habitStartDateIso(raw);
    }
    /* v5.84: призраки и дубли не доходят до проекции Планнера. */
    const alive = dedupeHabitsWithLosers(
      filterTombstoned(habits.map(normalizeHabit).filter(Boolean), readHabitTombstones()),
      { logCounts: habitRealLogCounts(logs) }
    ).kept;
    return plannerLinkedHabits(alive, map, dateISO, floors, {
      carryOverToday: String(dateISO || "") === habitDateISO()
    });
  } catch { return []; }
}

/* Обратная связь: точный счётчик шага привычки ложится в журнал hub_habits_db. */
export async function setHabitCountForDate(habit, dateISO, nextCount) {
  const habitId = String(habit?.habitId || habit?.id || "");
  const date = String(dateISO || "");
  if (!habitId || !parseISO(date)) return false;
  if (isFutureHabitDate(date, habitDateISO())) return false;
  const count = Math.min(20, Math.max(0, Math.trunc(Number(nextCount) || 0)));
  const record = { id: `${habitId}_${date}`, habitId, date, count, updatedAt: Date.now(), deleted: count <= 0 };
  try {
    const db = await openDb();
    await idbPut(db, "logs", record);
  } catch { return false; }
  /* Планировщик напоминаний читает кэш: без этого он напоминал бы об уже отмеченном. */
  upsertHabitLogCache(record);
  try { globalThis.__monolithCloud?.requestSync?.("habits"); } catch { /* облако недоступно */ }
  try {
    const Bus = globalThis.BroadcastChannel;
    if (typeof Bus === "function") {
      const bus = new Bus("life_hub_sync_v1");
      bus.postMessage({ type: "habits:changed", habitId, date, count });
      bus.close?.();
    }
  } catch { /* канал недоступен */ }
  if (count >= habitGoal(habit)) {
    try { globalThis.dispatchEvent?.(new CustomEvent("hub:activity", { detail: { type: "habits" } })); } catch { /* шина */ }
  }
  return true;
}

/* v5.46: быстрый ввод «отметь воду». Читаем базу привычек, при недоступности —
   локальный кэш hub_habits_cache_*, чтобы превью работало и без IndexedDB. */
function readHabitCacheStore(store) {
  try {
    const raw = globalThis.localStorage?.getItem(`hub_habits_cache_${store}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

function upsertHabitLogCache(record) {
  try {
    const rows = readHabitCacheStore("logs").filter(item => item && item.id !== record.id);
    globalThis.localStorage?.setItem("hub_habits_cache_logs", JSON.stringify([...rows, record]));
    return Boolean(globalThis.localStorage);
  } catch { return false; }
}

/* «Готово» из уведомления: один шаг к цели дня (цель 1 — привычка выполнена). */
export async function completeHabitTodayById(id, { todayISO = habitDateISO() } = {}) {
  const habitId = String(id || "");
  const date = parseISO(String(todayISO || "")) ? String(todayISO) : habitDateISO();
  if (!habitId || isFutureHabitDate(date, habitDateISO())) return { ok: false, error: "привычка не найдена" };
  let habits = [];
  let logs = [];
  let hasDb = true;
  try {
    const db = await openDb();
    [habits, logs] = await Promise.all([idbAll(db, "habits"), idbAll(db, "logs")]);
  } catch { hasDb = false; }
  if (!habits.some(item => item?.id === habitId)) habits = readHabitCacheStore("habits");
  if (!hasDb) logs = readHabitCacheStore("logs");
  const habit = habits.map(normalizeHabit).filter(Boolean).find(item => item.id === habitId);
  if (!habit || habit.archived || habit.deleted) return { ok: false, error: "привычка не найдена" };
  const goal = habitGoal(habit);
  const current = habitLogCount(buildHabitLogsMap(activeHabitLogs(logs)), habitId, date);
  if (current >= goal) return { ok: true, already: true, count: current, goal };
  const count = current + 1;
  const written = hasDb
    ? await setHabitCountForDate(habit, date, count)
    : upsertHabitLogCache({ id: `${habitId}_${date}`, habitId, date, count, updatedAt: Date.now(), deleted: false });
  if (!written) return { ok: false, error: "не удалось сохранить" };
  return { ok: true, count, goal };
}

/* Полный снимок для облачной очереди, включая надгробия. */
export async function collectHabitsCloudPayload() {
  try {
    const db = await openDb();
    const [habits, logs] = await Promise.all([idbAll(db, "habits"), idbAll(db, "logs")]);
    const habitMap = {};
    /* v5.84: в облако не уезжают ни надгробные, ни дублирующиеся привычки. */
    const alive = dedupeHabitsWithLosers(
      filterTombstoned(habits.map(normalizeHabit).filter(Boolean), readHabitTombstones()),
      { logCounts: habitRealLogCounts(logs) }
    ).kept;
    for (const habit of alive) habitMap[habit.id] = habit;
    const logMap = {};
    for (const record of logs.map(normalizeHabitLogRecord).filter(Boolean)) logMap[record.id] = record;
    return { habits: habitMap, logs: logMap };
  } catch { return null; }
}

export async function listActiveHabitsForQuickCapture(todayIso = habitDateISO()) {
  const dateISO = parseISO(String(todayIso || "")) ? String(todayIso) : habitDateISO();
  let habits = [];
  let logs = [];
  try {
    const db = await openDb();
    const [rows, logRows] = await Promise.all([idbAll(db, "habits"), idbAll(db, "logs")]);
    habits = Array.isArray(rows) ? rows : [];
    logs = Array.isArray(logRows) ? logRows : [];
  } catch { /* переходим к кэшу */ }
  if (!habits.length) habits = readHabitCacheStore("habits");
  if (!logs.length) logs = readHabitCacheStore("logs");
  const map = buildHabitLogsMap(activeHabitLogs(logs));
  const out = [];
  for (const habit of habits.map(normalizeHabit).filter(Boolean)) {
    if (!habit || habit.archived || habit.deleted) continue;
    const count = habitLogCount(map, habit.id, dateISO);
    out.push({
      id: habit.id,
      name: String(habit.name || ""),
      count,
      goal: habitGoal(habit),
      done: count >= habitGoal(habit),
      scheduled: isHabitScheduledForDate(habit, dateISO)
    });
  }
  /* Сначала запланированные на сегодня — их чаще всего и отмечают. */
  out.sort((a, b) => (a.scheduled === b.scheduled ? 0 : a.scheduled ? -1 : 1));
  return out;
}

/* Один шаг прогресса из быстрого ввода: без будущих дат и без превышения цели. */
export async function stepHabitProgress(habit, dateISO = habitDateISO(), delta = 1) {
  const date = String(dateISO || "");
  if (!parseISO(date) || isFutureHabitDate(date, habitDateISO())) return { ok: false, error: "будущую дату отмечать нельзя" };
  const habitId = String(habit?.id || habit?.habitId || "");
  if (!habitId) return { ok: false, error: "привычка не найдена" };
  const goal = Math.max(1, habitGoal(habit));
  const current = Math.max(0, Number(habit?.count) || 0);
  const step = Math.trunc(Number(delta) || 1);
  const next = Math.max(0, Math.min(goal, current + step));
  if (next === current) return { ok: true, count: current, goal, unchanged: true };
  const written = await setHabitCountForDate(habit, date, next);
  if (!written) return { ok: false, error: "не удалось сохранить" };
  return { ok: true, count: next, goal };
}

/* Старый контракт сохранён: done=true пишет цель, done=false сбрасывает в ноль. */
export async function setHabitDoneForDate(habit, dateISO, done) {
  return setHabitCountForDate(habit, dateISO, done ? habitGoal(habit) : 0);
}

/* v5.10 (ECO-02): одна привычка «IELTS Roadmap» с autoEvent: "roadmap" — без дублей. */
export async function hasRoadmapHabit() {
  try {
    const db = await openDb();
    const rows = await idbAll(db, "habits");
    return rows.map(normalizeHabit).filter(Boolean).some(habit => !habit.deleted && habit.autoEvent === "roadmap");
  } catch { return false; }
}

export async function ensureRoadmapHabit({ name = ROADMAP_HABIT_NAME } = {}) {
  try {
    const db = await openDb();
    const rows = (await idbAll(db, "habits")).map(normalizeHabit).filter(Boolean);
    const existing = rows.find(habit => !habit.deleted && habit.autoEvent === "roadmap");
    if (existing) return { id: existing.id, created: false };
    const record = normalizeHabit({
      id: "hab_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name,
      note: "Отмечается само, когда закрыто дело дня Roadmap.",
      icon: "book",
      color: "moss",
      schedule: { type: "daily", days: [1, 3, 5], times: 3, every: 2 },
      goal: 1,
      startDate: habitDateISO(),
      createdAt: Date.now(),
      autoEvent: "roadmap"
    });
    if (!record) return { id: "", created: false };
    await idbPut(db, "habits", record);
    return { id: record.id, created: true };
  } catch { return { id: "", created: false }; }
}

export function normalizeHabit(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = String(raw.id || "");
  if (!id) return null;
  const scheduleRaw = raw.schedule && typeof raw.schedule === "object" ? raw.schedule : {};
  const schedule = scheduleOf({ schedule: scheduleRaw });
  return {
    id,
    name: String(raw.name || "").trim().slice(0, 80) || "Привычка",
    note: String(raw.note || "").trim().slice(0, 200),
    icon: normalizeHabitIconValue(raw.icon, raw.name),
    color: HABIT_COLORS.some(entry => entry.id === raw.color) ? raw.color : "clay",
    schedule: { type: schedule.type, days: schedule.days, times: schedule.times, every: schedule.every },
    goal: habitGoal(raw),
    startDate: typeof raw.startDate === "string" && parseISO(raw.startDate) ? raw.startDate : habitDateISO(),
    createdAt: Number(raw.createdAt || 0) || Date.now(),
    order: Number(raw.order || 0) || 0,
    archived: Boolean(raw.archived),
    autoEvent: HABIT_AUTO_EVENTS.includes(raw.autoEvent) ? raw.autoEvent : "",
    /* v5.10 (ECO-01): необязательная проекция в дела Планнера. В hub_planner_db ничего не копируется. */
    syncToPlanner: raw.syncToPlanner === true,
    plannerCat: normalizePlannerCat(raw.plannerCat),
    plannerTime: normalizePlannerTime(raw.plannerTime),
    /* v5.61: необязательное ежедневное напоминание в телефоне — «HH:MM» или пусто. */
    reminderTime: normalizePlannerTime(raw.reminderTime),
    /* v4.6: заморозка серии — ручные дни паузы и число автозаморозок в месяц (0–3, по умолчанию 2). */
    frozenDates: normalizeFrozenDates(raw.frozenDates),
    freezePerMonth: raw.freezePerMonth === undefined || raw.freezePerMonth === null
      ? HABIT_FREEZE_DEFAULT : Math.min(HABIT_FREEZE_MAX, Math.max(0, Math.round(Number(raw.freezePerMonth)) || 0)),
    /* v4.4 (P0-3): версия записи и надгробие — без них синхронизация воскрешала удалённое. */
    updatedAt: Number(raw.updatedAt || 0) || Number(raw.createdAt || 0) || Date.now(),
    deleted: Boolean(raw.deleted),
    deletedAt: Number(raw.deletedAt || 0) || 0
  };
}

/* ---------- Чистое слияние привычек и отметок (P0-3) ---------- */
export function habitRecordTime(record) {
  const value = Number(record?.updatedAt || 0);
  return Number.isFinite(value) ? value : 0;
}

function newerWins(localRecord, remoteRecord) {
  const localTime = habitRecordTime(localRecord);
  const remoteTime = habitRecordTime(remoteRecord);
  return remoteTime > localTime ? remoteRecord : localRecord;
}

/* Слияние по id с учётом updatedAt: удалённая привычка НЕ воскресает более старой записью. */
export function mergeHabitRecords(localList, remoteList) {
  const byId = new Map();
  for (const raw of Array.isArray(localList) ? localList : []) {
    const record = normalizeHabit(raw);
    if (record) byId.set(record.id, record);
  }
  for (const raw of Array.isArray(remoteList) ? remoteList : []) {
    const record = normalizeHabit(raw);
    if (!record) continue;
    const current = byId.get(record.id);
    byId.set(record.id, current ? normalizeHabit(newerWins(current, record)) : record);
  }
  return [...byId.values()];
}

/* v5.37: восстановление привычки и её живых отметок из локальной корзины. */
function broadcastHabitRestore(habit) {
  try { globalThis.__monolithCloud?.requestSync?.("habits"); } catch { /* облако недоступно */ }
  try {
    const Bus = globalThis.BroadcastChannel;
    if (typeof Bus === "function") {
      const bus = new Bus("life_hub_sync_v1");
      bus.postMessage({ type: "habits:changed", habitId: habit.id, restored: true });
      bus.close?.();
    }
  } catch { /* канал недоступен */ }
  try { globalThis.dispatchEvent?.(new CustomEvent("hub:activity", { detail: { type: "habits", action: "restore", id: habit.id } })); }
  catch { /* шина */ }
}

export async function restoreHabitFromTrash(payload) {
  const source = payload?.habit && typeof payload.habit === "object" ? payload.habit : payload;
  if (!source || typeof source !== "object") return null;
  const now = Date.now();
  const habit = normalizeHabit({
    ...source,
    archived: false,
    deleted: false,
    deletedAt: 0,
    updatedAt: Math.max(now, Number(source.updatedAt || 0) + 1),
    createdAt: Number(source.createdAt || 0) || now
  });
  if (!habit) return null;
  /* v5.84: возврат из Корзины снимает надгробие, иначе облако убьёт привычку. */
  clearHabitTombstone(habit.id);
  const logs = (Array.isArray(payload?.logs) ? payload.logs : [])
    .map(normalizeHabitLogRecord)
    .filter(record => record && record.habitId === habit.id && !record.deleted && record.count > 0)
    .map((record, index) => ({ ...record, updatedAt: Math.max(now + index, Number(record.updatedAt || 0) + 1), deleted: false }));
  try {
    const store = createStore();
    await store.init();
    await store.put("habits", habit);
    for (const record of logs) await store.put("logs", record);
  } catch { return null; }
  broadcastHabitRestore(habit);
  return habit;
}

/* Отметка дня: ключ `${habitId}_${dateISO}`, значение { count, updatedAt }.
   Ноль — это надгробие (deleted), а не повод удалить документ и потерять факт удаления. */
export function normalizeHabitLogRecord(raw) {
  if (!raw || typeof raw !== "object") return null;
  const habitId = String(raw.habitId || "").trim();
  const date = String(raw.date || "");
  if (!habitId || !parseISO(date)) return null;
  const count = Math.max(0, Math.min(20, Math.round(Number(raw.count) || 0)));
  return {
    id: `${habitId}_${date}`,
    habitId,
    date,
    count,
    updatedAt: Number(raw.updatedAt || 0) || Date.now(),
    deleted: Boolean(raw.deleted) || count === 0
  };
}

export function mergeHabitLogRecords(localList, remoteList) {
  const byId = new Map();
  for (const raw of Array.isArray(localList) ? localList : []) {
    const record = normalizeHabitLogRecord(raw);
    if (record) byId.set(record.id, record);
  }
  for (const raw of Array.isArray(remoteList) ? remoteList : []) {
    const record = normalizeHabitLogRecord(raw);
    if (!record) continue;
    const current = byId.get(record.id);
    byId.set(record.id, current ? normalizeHabitLogRecord(newerWins(current, record)) : record);
  }
  return [...byId.values()];
}

export function activeHabitLogs(records) {
  return (Array.isArray(records) ? records : []).filter(record => record && !record.deleted && Number(record.count) > 0);
}

let activeThemeId = "rammstein";

function colorHex(colorId) {
  return resolveHabitColor(colorId, activeThemeId, document.documentElement.dataset.mode || "");
}

function svgIcon(name, { size = 20, className = "" } = {}) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.7");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  if (className) svg.setAttribute("class", className);
  for (const d of ICON_PATHS[name] || ICON_PATHS.target) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  for (const d of DUOTONE_DETAILS[name] || []) {
    const detail = document.createElementNS(SVG_NS, "path");
    detail.setAttribute("d", d);
    detail.setAttribute("stroke-width", "1.05");
    detail.setAttribute("opacity", "0.38");
    detail.dataset.detail = "duotone";
    svg.append(detail);
  }
  return svg;
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = String(value);
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key === "style") applySafeStyle(node, value);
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

/* v5.26: MONOLITH duotone fine-line flame for every visible streak. */
function createHabitFlameIcon(size = 13, className = "habits-flame", testId = "") {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", className);
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.7");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  if (testId) svg.setAttribute("data-testid", testId);
  const flame = document.createElementNS(SVG_NS, "path");
  flame.setAttribute("d", "M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5Z");
  flame.setAttribute("fill", "currentColor");
  flame.setAttribute("fill-opacity", "0.16");
  svg.append(flame);
  return svg;
}

function habitStreakWithFlame(text, className = "habits-streak", testId = "") {
  const wrap = el("span", { class: className });
  wrap.append(createHabitFlameIcon(13, "habits-flame", testId), el("span", { class: "habits-streak-text", text }));
  return wrap;
}

function habitSmallWithFlame(text, showFlame = false, testId = "") {
  const small = el("small", { class: "habits-subline" + (showFlame ? " has-flame" : "") });
  if (showFlame) small.append(createHabitFlameIcon(12, "habits-flame", testId));
  small.append(el("span", { text }));
  return small;
}

/* ---------- UI ---------- */
let mounted = null;
/* v5.42 (AUDIT-W2): уборка активного перетаскивания — снимается в unmount(). */
let activeDragCleanup = null;

/* v5.32: чистая перестановка активных привычек. Архив и удалённые не меняются. */
export function reorderHabitsList(habits, draggedId, targetActiveIndex) {
  const list = Array.isArray(habits) ? habits : [];
  const active = list
    .filter(habit => habit && !habit.archived && !habit.deleted)
    .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0) || (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));
  const from = active.findIndex(habit => habit.id === draggedId);
  if (from < 0) return list.map(habit => habit);
  const target = Math.max(0, Math.min(active.length - 1, Math.round(Number(targetActiveIndex) || 0)));
  if (from === target) return list.map(habit => habit);
  const [dragged] = active.splice(from, 1);
  active.splice(target, 0, dragged);
  const orderById = new Map(active.map((habit, index) => [habit.id, index]));
  const now = Date.now();
  return list.map(habit => {
    if (!habit || habit.archived || habit.deleted) return habit;
    const order = orderById.get(habit.id);
    if (!Number.isFinite(order)) return habit;
    if (Number(habit.order) === order && habit.id !== draggedId) return habit;
    return { ...habit, order, updatedAt: now };
  });
}

export async function mount(container, ctx = {}) {
  unmount();
  const store = createStore();
  await store.init();
  const root = el("div", { class: "habits-root", "data-testid": "habits-root" });
  const state = {
    view: "list",
    window: HABIT_WINDOW_DEFAULT,
    offset: 0,
    dateMode: (() => { try { const v = localStorage.getItem(HABIT_DATE_MODE_LS); return HABIT_DATE_MODES.includes(v) ? v : "both"; } catch { return "both"; } })(),
    screen: "board",
    range: 7,
    habits: [],
    logs: {},
    syncing: false
  };
  let todayISOValue = habitDateISO();
  let bridgeHighlightTimer = 0;
  const todayISO = () => {
    const current = habitDateISO();
    if (current) todayISOValue = current;
    return todayISOValue;
  };
  const notify = message => { try { ctx.notify?.(message); } catch { /* уведомление не критично */ } };
  const playSound = type => { try { ctx.app?.sound?.playUi?.(type); } catch { /* звук запрещён настройками */ } };
  const syncTheme = () => {
    try { activeThemeId = typeof ctx.theme === "function" ? (ctx.theme() || "rammstein") : "rammstein"; }
    catch { activeThemeId = "rammstein"; }
  };
  syncTheme();
  const activeHabits = () => state.habits.filter(habit => !habit.archived && !habit.deleted).sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);

  let rerenderTimer = 0;
  const rerender = () => {
    if (!mounted) return;
    if (rerenderTimer) clearTimeout(rerenderTimer);
    rerenderTimer = setTimeout(() => { rerenderTimer = 0; if (mounted) paint(); }, 0);
  };

  function readHabitBridgeHighlight() {
    const fromLaunch = String(ctx.launchOptions?.highlightHabitId || "").trim();
    if (fromLaunch) return fromLaunch;
    try {
      const raw = globalThis.localStorage?.getItem?.(HABIT_HIGHLIGHT_LS);
      if (!raw) return "";
      globalThis.localStorage?.removeItem?.(HABIT_HIGHLIGHT_LS);
      const data = JSON.parse(raw);
      if (!data || typeof data.id !== "string" || !data.id.trim()) return "";
      if (Date.now() - Number(data.at || 0) >= 60 * 1000) return "";
      return data.id.trim();
    } catch { return ""; }
  }

  function revealHabitBridge(id) {
    if (!id) return;
    const exists = state.habits.some(habit => habit.id === id && !habit.archived && !habit.deleted);
    if (!exists) return;
    state.screen = "board";
    state.view = "today";
    paint();
    const card = [...root.querySelectorAll(".habits-today-row[data-id], .habits-card[data-id]")]
      .find(node => node.dataset.id === id);
    if (!card) return;
    card.classList.add("habit-bridge-highlight");
    try { card.scrollIntoView({ block: "center", behavior: "smooth" }); } catch { /* прокрутка необязательна */ }
    if (bridgeHighlightTimer) clearTimeout(bridgeHighlightTimer);
    bridgeHighlightTimer = setTimeout(() => {
      bridgeHighlightTimer = 0;
      card.classList.remove("habit-bridge-highlight");
    }, 2200);
  }

  async function loadAll() {
    const [habits, logs] = await Promise.all([store.all("habits"), store.all("logs")]);
    const tombstones = readHabitTombstones();
    const normalized = habits.map(normalizeHabit).filter(Boolean);
    const alive = filterTombstoned(normalized, tombstones);
    /* v5.84: надгробные привычки вычищаются из базы, иначе они всплывают снова. */
    if (alive.length !== normalized.length) {
      const aliveIds = new Set(alive.map(habit => String(habit.id || "")));
      for (const habit of normalized) {
        if (aliveIds.has(String(habit.id || ""))) continue;
        await store.remove("habits", habit.id);
      }
    }
    /* v5.84: дубль «Пропылесосить» схлопывается при каждом открытии модуля:
       побеждает привычка с реальными отметками, проигравшая уходит в надгробия. */
    const deduped = dedupeHabitsWithLosers(alive, { logCounts: habitRealLogCounts(logs) });
    if (deduped.removedIds.length) {
      for (const id of deduped.removedIds) {
        recordHabitTombstone(id);
        await store.remove("habits", id);
      }
      scheduleCloudSync();
    }
    state.habits = deduped.kept;
    const cleaned = cleanFutureHabitLogs(logs, todayISO(), Date.now());
    if (cleaned.changed) {
      for (const record of cleaned.tombstones) await store.put("logs", record);
      scheduleCloudSync();
    }
    state.logs = buildHabitLogsMap(activeHabitLogs(cleaned.records));
  }

  async function recoverPlannerDeletedHabits() {
    try {
      if (globalThis.localStorage?.getItem("hub_habits_migration_" + PLANNER_HABIT_RESTORE_MIGRATION) === "1") return 0;
      const raw = await store.all("habits");
      const result = restorePlannerDeletedHabits(raw);
      if (!result.restoredIds.length) {
        try { globalThis.localStorage?.setItem("hub_habits_migration_" + PLANNER_HABIT_RESTORE_MIGRATION, "1"); } catch { /* приватный режим */ }
        return 0;
      }
      const byId = new Map(result.habits.map(habit => [habit.id, habit]));
      for (const id of result.restoredIds) await store.put("habits", byId.get(id));
      try { globalThis.localStorage?.setItem("hub_habits_migration_" + PLANNER_HABIT_RESTORE_MIGRATION, "1"); } catch { /* приватный режим */ }
      scheduleCloudSync();
      notify("Восстановлены привычки, скрытые старым Планнером.");
      return result.restoredIds.length;
    } catch { return 0; }
  }

  function saveHabitRecord(habit) {
    return store.put("habits", { ...habit });
  }

  async function saveHabit(habit) {
    const record = normalizeHabit({ ...habit, updatedAt: Date.now() });
    if (!record) return null;
    const index = state.habits.findIndex(item => item.id === record.id);
    if (index >= 0) state.habits.splice(index, 1, record);
    else state.habits.push(record);
    await saveHabitRecord(record);
    scheduleCloudSync();
    paint();
    return record;
  }

  async function setLog(habit, dateISO, count) {
    if (isFutureHabitDate(dateISO, todayISO())) return false;
    const habitId = habit.id;
    const value = Math.max(0, Math.min(20, Math.round(Number(count) || 0)));
    if (!state.logs[habitId]) state.logs[habitId] = {};
    if (value === 0) delete state.logs[habitId][dateISO];
    else state.logs[habitId][dateISO] = value;
    /* v4.4 (P0-3): ноль пишется надгробием, а не удаляется — иначе pull возвращал снятую отметку. */
    const record = { id: `${habitId}_${dateISO}`, habitId, date: dateISO, count: value, updatedAt: Date.now(), deleted: value === 0 };
    await store.put("logs", record);
    scheduleCloudSync();
    paint();
  }

  /* v5.26: фейерверк живёт в fixed-слое document.body, поэтому paint() его не стирает. */
  function triggerHabitFirework(anchor, color = "#d8b46a") {
    try {
      const rect = anchor?.getBoundingClientRect?.();
      const visible = rect && (rect.width > 0 || rect.height > 0);
      const cx = visible ? rect.left + rect.width / 2 : globalThis.innerWidth / 2;
      const cy = visible ? rect.top + rect.height / 2 : globalThis.innerHeight / 2;
      const reduced = Boolean(globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
      const host = el("div", {
        class: "habits-firework-layer" + (reduced ? " is-reduced" : ""),
        "aria-hidden": "true",
        "data-testid": "habit-firework-layer"
      });
      host.style.setProperty("--fx-accent", color);
      if (reduced) {
        const halo = el("span", { class: "habits-firework-halo" });
        halo.style.left = `${cx}px`;
        halo.style.top = `${cy}px`;
        host.append(halo);
        document.body.append(host);
        setTimeout(() => host.remove(), 290);
        return host;
      }
      const ring = el("span", { class: "habits-firework-ring" });
      ring.style.left = `${cx}px`;
      ring.style.top = `${cy}px`;
      if (typeof ring.animate === "function") {
        ring.animate([
          { transform: "scale(1)", opacity: .86 },
          { transform: "scale(4.22)", opacity: 0 }
        ], { duration: 760, easing: "cubic-bezier(.12,.68,.22,1)", fill: "forwards" });
      } else ring.classList.add("is-css-fallback");
      host.append(ring);
      const palette = [color, "#E6C27A", "#FFF7E8", "#F6DF9E"];
      for (let i = 0; i < 20; i += 1) {
        const star = i % 3 === 0;
        const particle = el(star ? "i" : "span", {
          class: "habits-firework-particle " + (star ? "is-star" : "is-spark"),
          "data-kind": star ? "star" : "spark"
        });
        const angle = (Math.PI * 2 * i) / 20 + (Math.random() - .5) * .34;
        const distance = 36 + Math.random() * 52;
        const dx = Math.cos(angle) * distance;
        const dy = Math.sin(angle) * distance;
        const gravity = 12 + Math.random() * 12;
        particle.style.left = `${cx}px`;
        particle.style.top = `${cy}px`;
        particle.style.background = palette[i % palette.length];
        particle.style.color = palette[i % palette.length];
        particle.style.setProperty("--fx-x", `${dx.toFixed(1)}px`);
        particle.style.setProperty("--fx-y", `${(dy + gravity).toFixed(1)}px`);
        particle.style.setProperty("--fx-mx", `${(dx * .32).toFixed(1)}px`);
        particle.style.setProperty("--fx-my", `${(dy * .32).toFixed(1)}px`);
        const duration = 750 + Math.random() * 80;
        const delay = Math.random() * 35;
        if (typeof particle.animate === "function") {
          particle.animate([
            { transform: "translate(0, 0) scale(.34)", opacity: 0, offset: 0 },
            { transform: `translate(${(dx * .32).toFixed(1)}px, ${(dy * .32).toFixed(1)}px) scale(1)`, opacity: 1, offset: .14 },
            { transform: `translate(${dx.toFixed(1)}px, ${(dy + gravity).toFixed(1)}px) scale(.16)`, opacity: 0, offset: 1 }
          ], { duration, delay, easing: "cubic-bezier(.14,.72,.2,1)", fill: "forwards" });
        } else particle.classList.add("is-css-fallback");
        host.append(particle);
      }
      document.body.append(host);
      setTimeout(() => host.remove(), 900);
      return host;
    } catch { return null; }
  }

  async function toggleHabit(habit, dateISO, anchor = null) {
    if (isFutureHabitDate(dateISO, todayISO())) { notify("Будущий день ещё не наступил."); return false; }
    const count = habitLogCount(state.logs, habit.id, dateISO);
    const goal = habitGoal(habit);
    if (count >= goal) await setLog(habit, dateISO, 0);
    else {
      const completes = count + 1 >= goal;
      if (completes) triggerHabitFirework(anchor, colorHex(habit.color));
      await setLog(habit, dateISO, count + 1);
      if (completes) playSound("good");
      else playSound("tap");
    }
  }

  /* ---------- Облако: личная секция users/{uid}/hub_sync/habits ---------- */
  let cloudTimer = 0;
  function scheduleCloudSync() {
    let status;
    try { status = ctx.hub?.cloud?.status?.() || {}; } catch { status = {}; }
    if (status.status !== "signed") return;
    try { if (ctx.hub?.cloud?.isPaused?.()) return; } catch { /* без паузы */ }
    if (cloudTimer) clearTimeout(cloudTimer);
    cloudTimer = setTimeout(() => { cloudTimer = 0; void pushCloud(); }, 1500);
  }

  async function pushCloud() {
    let cloud = null;
    try { cloud = ctx.hub?.cloud; } catch { return; }
    if (!cloud) return;
    try {
      state.syncing = true;
      /* v5.42 (AUDIT-W2): читаем ВСЕ записи из IndexedDB, включая tombstone-ы —
         иначе удалённые привычки воскресали после pullCloud. */
      const allHabits = (await store.all("habits")).map(normalizeHabit).filter(Boolean);
      const habitMap = {};
      for (const habit of allHabits) habitMap[habit.id] = habit;
      const logRecords = (await store.all("logs")).map(normalizeHabitLogRecord).filter(Boolean);
      const logMap = {};
      for (const record of logRecords) logMap[record.id] = record;
      /* v5.12: единый путь через очередь. Облачный слой сам делает pull → merge → push
         и не пропускает запись до гидратации аккаунта. */
      const queued = cloud.enqueue("habits", { habits: habitMap, logs: logMap });
      if (!queued?.ok) throw new Error(queued?.reason || "enqueue");
      const result = await cloud.flush();
      if (result && result.ok === false && result.reason !== "idle" && result.reason !== "paused") {
        notify(`Не удалось синхронизировать привычки: ${result.reason === "hydrating" ? "ждём сверку облака" : "повторим позже"}.`);
      }
    } catch { notify("Не удалось сохранить привычки в облако. Локальные данные сохранены."); }
    finally { state.syncing = false; }
  }

  async function pullCloud(trigger) {
    let cloud = null;
    try { cloud = ctx.hub?.cloud; } catch { return; }
    if (!cloud) return;
    const status = (() => { try { return cloud.status(); } catch { return {}; } })();
    if (status.status !== "signed") { notify("Привычки синхронизируются после входа в Google."); return; }
    if (trigger) trigger.disabled = true;
    try {
      const data = await cloud.pull("habits");
      if (data) {
        /* v4.4 (P0-3): слияние по id и updatedAt. Поддержаны и старые массивы (schema 1),
           и новые карты (schema 2), поэтому обновление не теряет данные. */
        const remoteHabits = Array.isArray(data.habits)
          ? data.habits
          : Object.values(data.habits && typeof data.habits === "object" ? data.habits : {});
        const remoteLogs = Array.isArray(data.logs)
          ? data.logs
          : Object.values(data.logs && typeof data.logs === "object" ? data.logs : {});
        const localHabits = await store.all("habits");
        const localLogs = await store.all("logs");
        const mergedHabits = mergeHabitRecords(localHabits, remoteHabits);
        const cleanedLogs = cleanFutureHabitLogs(mergeHabitLogRecords(localLogs, remoteLogs), todayISO(), Date.now());
        state.habits = mergedHabits.filter(habit => !habit.deleted);
        state.logs = buildHabitLogsMap(activeHabitLogs(cleanedLogs.records));
        await store.replace("habits", mergedHabits);
        await store.replace("logs", cleanedLogs.records);
        if (cleanedLogs.changed) scheduleCloudSync();
        notify("Привычки синхронизированы.");
      } else {
        await pushCloud();
        notify("Привычки сохранены в облако.");
      }
    } catch { notify("Не удалось синхронизировать привычки."); }
    finally {
      if (trigger) trigger.disabled = false;
      paint();
    }
  }

  /* ---------- Диалог привычки ---------- */
  function openHabitDialog(existing = null) {
    const draft = existing
      ? { ...existing, schedule: { ...existing.schedule } }
      : {
        id: `hab_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        name: "", note: "", icon: "target", color: "moss",
        schedule: { type: "daily", days: [1, 3, 5], times: 3, every: 3 },
        goal: 1, startDate: habitDateISO(), createdAt: Date.now(), order: activeHabits().length, archived: false, autoEvent: "",
        syncToPlanner: false, plannerCat: HABIT_PLANNER_CAT_DEFAULT, plannerTime: "", reminderTime: "",
        frozenDates: [], freezePerMonth: HABIT_FREEZE_DEFAULT
      };
    let icon = draft.icon;
    let iconTouched = false;
    let color = draft.color;
    let scheduleType = draft.schedule.type;
    let scheduleDays = [...draft.schedule.days];
    let scheduleTimes = draft.schedule.times;
    let scheduleEvery = draft.schedule.every;
    let goal = draft.goal;
    let autoEvent = draft.autoEvent || "";
    /* v5.10 (ECO-01): тихая проекция в дела Планнера — по желанию, по умолчанию выключена. */
    let syncToPlanner = draft.syncToPlanner === true;
    let plannerCat = normalizePlannerCat(draft.plannerCat);
    let plannerTime = normalizePlannerTime(draft.plannerTime);
    let reminderTime = normalizePlannerTime(draft.reminderTime);
    let frozenDates = normalizeFrozenDates(draft.frozenDates);
    let freezePerMonth = Number.isFinite(Number(draft.freezePerMonth)) ? Math.min(HABIT_FREEZE_MAX, Math.max(0, Number(draft.freezePerMonth))) : HABIT_FREEZE_DEFAULT;

    const dialog = el("dialog", { class: "habits-dialog", "aria-label": "Привычка" });
    const head = el("div", { class: "sheet-heading" });
    const closeBtn = el("button", { type: "button", text: "Закрыть" });
    closeBtn.addEventListener("click", () => dialog.close());
    const existingStreak = existing ? calculateHabitStreak(existing, state.logs, todayISO()) : 0;
    if (existing && existingStreak >= 1) {
      head.append(
        el("h2", { text: "Изменить привычку" }),
        habitStreakWithFlame(`Серия ${existingStreak}`, "habits-dialog-streak", "habit-dialog-flame"),
        closeBtn
      );
    } else head.append(el("h2", { text: existing ? "Изменить привычку" : "Новая привычка" }), closeBtn);

    const nameInput = el("input", { type: "text", placeholder: "Например: вода 8 стаканов", "aria-label": "Название привычки", "data-testid": "habit-name", value: draft.name });
    const noteInput = el("input", { type: "text", placeholder: "Заметка (необязательно)", "aria-label": "Заметка", value: draft.note });

    /* v5.30: в форме только компактная строка, весь каталог живёт в отдельном листе. */
    const iconPreview = el("span", { class: "habits-icon-preview", "aria-hidden": "true" });
    const iconCurrent = el("span", { class: "habits-icon-current" });
    const iconOpen = el("button", {
      type: "button", class: "habits-icon-open", "data-testid": "habit-icon-open", text: "Выбрать →"
    });
    const iconRow = el("div", { class: "habits-icon-row", "data-testid": "habit-icon-row" },
      iconPreview, iconCurrent, iconOpen);
    let pickerSheet = null;

    const updateIconPreview = () => {
      iconPreview.replaceChildren(renderHabitGlyph(icon, { size: 28 }));
      iconCurrent.textContent = "Иконка · " + habitGlyphLabel(icon);
    };
    updateIconPreview();

    function closeIconPicker({ focus = false } = {}) {
      if (!pickerSheet) return;
      const node = pickerSheet;
      pickerSheet = null;
      node.remove();
      if (focus) iconOpen.focus({ preventScroll: true });
    }

    function pickIconValue(value) {
      icon = normalizeHabitIconValue(value);
      iconTouched = true;
      updateIconPreview();
      closeIconPicker({ focus: true });
    }

    function openIconPicker() {
      if (pickerSheet) return;
      let pickerTab = "icons";
      let pickerQuery = "";
      let pickerCat = "all";

      const sheet = el("div", {
        class: "habits-picker-sheet", role: "dialog", "aria-modal": "true",
        "aria-label": "Выбор иконки", "data-testid": "habit-picker"
      });
      const top = el("div", { class: "habits-picker-top" });
      const back = el("button", {
        type: "button", class: "habits-picker-back", "data-testid": "habit-picker-back", text: "< Назад"
      });
      const tabs = el("div", { class: "habits-picker-tabs", role: "tablist", "aria-label": "Иконки или эмодзи" });
      const tabIcons = el("button", {
        type: "button", class: "habits-picker-tab", role: "tab", "aria-selected": "true",
        "data-testid": "habit-picker-tab-icons", text: "Иконки"
      });
      const tabEmoji = el("button", {
        type: "button", class: "habits-picker-tab", role: "tab", "aria-selected": "false",
        "data-testid": "habit-picker-tab-emoji", text: "Эмодзи"
      });
      tabs.append(tabIcons, tabEmoji);
      top.append(back, tabs);

      const search = el("input", {
        type: "search", class: "habits-picker-search", autocomplete: "off",
        placeholder: "Поиск: зубы, душ, вода, сон, уборка, спорт…",
        "aria-label": "Поиск иконки или эмодзи", name: "habits-icon-search", "data-testid": "habit-picker-search"
      });
      const body = el("div", { class: "habits-picker-body" });
      const cats = el("div", { class: "habits-picker-cats", role: "tablist", "aria-label": "Категории" });
      const grid = el("div", { class: "habits-picker-grid", role: "listbox", "aria-label": "Иконка" });
      const customInput = el("input", {
        type: "text", class: "habits-picker-custom-input", autocomplete: "off",
        placeholder: "Свой символ / эмодзи", "aria-label": "Свой символ или эмодзи",
        "data-testid": "habit-picker-custom"
      });
      const customBtn = el("button", {
        type: "button", class: "habits-picker-custom-btn", text: "Использовать",
        "data-testid": "habit-picker-custom-use"
      });
      const customBox = el("div", { class: "habits-picker-custom" },
        el("span", { class: "habits-picker-custom-label", text: "Свой символ / эмодзи" }),
        el("div", { class: "habits-picker-custom-row" }, customInput, customBtn));
      customBox.hidden = true;

      function renderCats() {
        cats.replaceChildren();
        const source = pickerTab === "icons" ? HABIT_PICKER_CATEGORIES : HABIT_EMOJI_GROUPS;
        for (const category of [{ id: "all", name: "Все" }, ...source]) {
          const chip = el("button", {
            type: "button", class: "habits-picker-cat", role: "tab",
            "aria-selected": String(category.id === pickerCat),
            "data-icon-cat": "habit-icon-cat-" + category.id, "data-testid": "habit-picker-cat-" + pickerTab + "-" + category.id,
            text: category.name
          });
          chip.addEventListener("click", () => {
            pickerCat = category.id;
            renderCats();
            renderGrid();
          });
          cats.append(chip);
        }
      }

      function renderGrid() {
        grid.replaceChildren();
        if (pickerTab === "icons") {
          const list = searchHabitPickerIcons(pickerQuery, pickerCat);
          for (const entry of list) {
            const tile = el("button", {
              type: "button", class: "habits-picker-tile", role: "option", title: entry.label,
              "aria-label": entry.label, "aria-selected": String(entry.id === icon),
              "data-testid": "habit-picker-icon-" + entry.id
            });
            tile.append(renderHabitGlyph(entry.id, { size: 26 }));
            tile.addEventListener("click", () => pickIconValue(entry.id));
            grid.append(tile);
          }
        } else {
          const list = searchHabitPickerEmoji(pickerQuery, pickerCat);
          for (const entry of list) {
            const tile = el("button", {
              type: "button", class: "habits-picker-tile habits-picker-tile-emoji", role: "option",
              "aria-label": "Эмодзи " + entry.emoji, "aria-selected": "false",
              "data-emoji": entry.emoji, "data-testid": "habit-picker-emoji-" + entry.emoji,
              text: entry.emoji
            });
            tile.addEventListener("click", () => pickIconValue("emoji:" + entry.emoji));
            grid.append(tile);
          }
        }
        if (!grid.children.length) {
          grid.append(el("p", { class: "habits-picker-empty", text: "Ничего не найдено — попробуйте другое слово." }));
        }
      }

      function setTab(next) {
        pickerTab = next;
        pickerCat = "all";
        tabIcons.setAttribute("aria-selected", String(next === "icons"));
        tabEmoji.setAttribute("aria-selected", String(next === "emoji"));
        customBox.hidden = next !== "emoji";
        renderCats();
        renderGrid();
        search.focus({ preventScroll: true });
      }

      tabIcons.addEventListener("click", () => setTab("icons"));
      tabEmoji.addEventListener("click", () => setTab("emoji"));
      back.addEventListener("click", () => closeIconPicker({ focus: true }));
      search.addEventListener("input", () => {
        pickerQuery = search.value.trim();
        renderGrid();
      });
      const useCustom = () => {
        const emoji = normalizeHabitEmoji(customInput.value);
        if (emoji) pickIconValue("emoji:" + emoji);
        else customInput.focus();
      };
      customBtn.addEventListener("click", useCustom);
      customInput.addEventListener("keydown", event => {
        if (event.key === "Enter") { event.preventDefault(); useCustom(); }
      });
      sheet.addEventListener("keydown", event => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        closeIconPicker({ focus: true });
      });

      body.append(cats, grid, customBox);
      sheet.append(top, search, body);
      pickerSheet = sheet;
      dialog.append(sheet);
      renderCats();
      renderGrid();
      setTimeout(() => search.focus({ preventScroll: true }), 20);
    }

    iconOpen.addEventListener("click", openIconPicker);
    /* v5.9: пока иконку не выбрали вручную, она подбирается по названию («Пропылесосить» → пылесос). */
    nameInput.addEventListener("input", () => {
      if (iconTouched) return;
      const guess = suggestHabitIcon(nameInput.value);
      if (guess && guess !== icon) { icon = guess; updateIconPreview(); }
    });

    const colorGrid = el("div", { class: "habits-color-grid", role: "radiogroup", "aria-label": "Цвет" });
    for (const entry of HABIT_COLORS) {
      const btn = el("button", { type: "button", class: "habits-color-btn", role: "radio", "aria-checked": String(entry.id === color), "aria-label": entry.id, "data-testid": "habit-color-" + entry.id });
      /* v5.42 (AUDIT-W2): цвет берём с учётом дня/ночи. */
      const swatch = colorHex(entry.id);
      btn.style.background = swatch;
      btn.style.color = readableOn(swatch);
      btn.append(svgIcon("check", { size: 14 }));
      btn.addEventListener("click", () => {
        color = entry.id;
        for (const other of colorGrid.children) other.setAttribute("aria-checked", "false");
        btn.setAttribute("aria-checked", "true");
      });
      colorGrid.append(btn);
    }

    const scheduleRow = el("div", { class: "habits-seg", role: "radiogroup", "aria-label": "Расписание" });
    const scheduleLabels = [["daily", "Каждый день"], ["weekdays", "По дням"], ["times_per_week", "X в неделю"], ["every_n_days", "Раз в N"]];
    const params = el("div", { class: "habits-params" });
    const renderParams = () => {
      params.replaceChildren();
      if (scheduleType === "weekdays") {
        const row = el("div", { class: "habits-weekdays", role: "group", "aria-label": "Дни недели" });
        for (const day of HABIT_WEEKDAYS) {
          const btn = el("button", { type: "button", class: "habits-weekday", "aria-pressed": String(scheduleDays.includes(day.iso)), text: day.short, "data-testid": "habit-day-" + day.iso });
          btn.addEventListener("click", () => {
            scheduleDays = scheduleDays.includes(day.iso) ? scheduleDays.filter(value => value !== day.iso) : [...scheduleDays, day.iso].sort((a, b) => a - b);
            btn.setAttribute("aria-pressed", String(scheduleDays.includes(day.iso)));
          });
          row.append(btn);
        }
        params.append(row);
      } else if (scheduleType === "times_per_week") {
        const input = el("input", { type: "number", min: "1", max: "7", value: String(scheduleTimes), "aria-label": "Сколько раз в неделю" });
        input.addEventListener("input", () => { scheduleTimes = Math.min(7, Math.max(1, Number(input.value) || 1)); });
        params.append(el("label", { class: "habits-inline" }, el("span", { text: "Раз в неделю" }), input));
      } else if (scheduleType === "every_n_days") {
        const input = el("input", { type: "number", min: "1", max: "60", value: String(scheduleEvery), "aria-label": "Раз в сколько дней" });
        input.addEventListener("input", () => { scheduleEvery = Math.min(60, Math.max(1, Number(input.value) || 1)); });
        params.append(el("label", { class: "habits-inline" }, el("span", { text: "Раз в N дней" }), input));
      }
    };
    for (const [value, label] of scheduleLabels) {
      const btn = el("button", { type: "button", role: "radio", "aria-checked": String(value === scheduleType), text: label, "data-testid": "habit-sched-" + value });
      btn.addEventListener("click", () => {
        scheduleType = value;
        for (const other of scheduleRow.children) other.setAttribute("aria-checked", "false");
        btn.setAttribute("aria-checked", "true");
        renderParams();
      });
      scheduleRow.append(btn);
    }
    renderParams();

    const goalInput = el("input", { type: "number", min: "1", max: "20", value: String(goal), "aria-label": "Цель на день", "data-testid": "habit-goal" });
    goalInput.addEventListener("input", () => { goal = Math.min(20, Math.max(1, Number(goalInput.value) || 1)); });

    const autoSel = el("select", { "aria-label": "Авто-отметка по событию Хаба" });
    for (const [value, label] of [["", "Выключено"], ["reader", HABIT_AUTO_LABELS.reader], ["roadmap", "🗺️ Привязать к Roadmap (дело дня)"], ["news", HABIT_AUTO_LABELS.news], ["math", HABIT_AUTO_LABELS.math]]) {
      autoSel.append(el("option", { value, text: label }));
    }
    autoSel.value = autoEvent;
    autoSel.addEventListener("change", () => { autoEvent = autoSel.value; });

    /* ---------- v5.10 (ECO-01): «Показывать в делах (Планнере)» ---------- */
    const syncInput = el("input", { type: "checkbox", id: "habit-sync-planner", "data-testid": "habit-sync-planner", checked: syncToPlanner });
    const syncRow = el("label", { class: "habits-planner-toggle", for: "habit-sync-planner" },
      el("span", { class: "habits-planner-toggle-text", text: "Показывать в делах (Планнере)" }),
      syncInput, el("span", { class: "habits-planner-pill", "aria-hidden": "true" }));

    const plannerCatSel = el("select", { "aria-label": "Сфера в Планнере", "data-testid": "habit-planner-cat" });
    for (const tag of HABIT_PLANNER_TAGS) plannerCatSel.append(el("option", { value: tag, text: tag }));
    plannerCatSel.value = plannerCat;
    plannerCatSel.addEventListener("change", () => { plannerCat = normalizePlannerCat(plannerCatSel.value); });

    const plannerTimeInput = el("input", { type: "time", value: plannerTime, "aria-label": "Время (необязательно)", "data-testid": "habit-planner-time" });
    plannerTimeInput.addEventListener("input", () => { plannerTime = normalizePlannerTime(plannerTimeInput.value); });
    plannerTimeInput.addEventListener("change", () => { plannerTime = normalizePlannerTime(plannerTimeInput.value); });

    /* v5.61: ежедневное напоминание в телефоне — независимо от проекции в Планнер. */
    const reminderTimeInput = el("input", { type: "time", value: reminderTime, "aria-label": "Напоминание в телефоне", "data-testid": "habit-reminder-time" });
    reminderTimeInput.addEventListener("input", () => { reminderTime = normalizePlannerTime(reminderTimeInput.value); });
    reminderTimeInput.addEventListener("change", () => {
      reminderTime = normalizePlannerTime(reminderTimeInput.value);
      if (!reminderTime) return;
      /* Разрешение — только по явному выбору времени, без спама при загрузке. */
      try { document.dispatchEvent(new CustomEvent("ear:reminder-permission")); } catch { /* без разрешения */ }
    });
    const reminderField = el("label", { class: "habits-field" },
      el("span", { class: "habits-label", text: "🔔 Напоминание в телефоне" }), reminderTimeInput);
    /* v5.80: повторяющееся событие календаря напоминает и тогда, когда приложение выгружено. */
    const habitIcs = el("button", { type: "button", class: "habits-secondary habits-ics", text: "В календарь (.ics)", "data-testid": "habit-ics" });
    habitIcs.addEventListener("click", () => {
      const habit = {
        ...draft, name: String(nameInput.value || draft.name || "").trim(),
        schedule: { type: scheduleType, days: scheduleDays, times: scheduleTimes, every: scheduleEvery }, reminderTime
      };
      try { document.dispatchEvent(new CustomEvent("ear:habit-ics", { detail: { habit } })); } catch { /* без события */ }
    });

    const plannerFields = el("div", { class: "habits-planner-fields", hidden: !syncToPlanner },
      el("label", { class: "habits-field" }, el("span", { class: "habits-label", text: "Сфера в Планнере" }), plannerCatSel),
      el("label", { class: "habits-field" }, el("span", { class: "habits-label", text: "Время (необязательно)" }), plannerTimeInput));
    const syncPlannerState = () => {
      syncToPlanner = Boolean(syncInput.checked);
      plannerFields.hidden = !syncToPlanner;
      plannerFields.classList.toggle("is-revealed", syncToPlanner);
    };
    syncInput.addEventListener("change", syncPlannerState);
    syncPlannerState();

    const plannerBox = el("div", { class: "habits-planner-box" }, syncRow, plannerFields);

    /* v4.6: «Заморозка серии» — спокойная защита без очков и штрафов. */
    const freezeSel = el("select", { "aria-label": "Автозаморозок в месяц", "data-testid": "habit-freeze-per-month" });
    for (let n = 0; n <= HABIT_FREEZE_MAX; n += 1) freezeSel.append(el("option", { value: String(n), text: n === 0 ? "Выключены" : `${n} в месяц` }));
    freezeSel.value = String(freezePerMonth);
    freezeSel.addEventListener("change", () => { freezePerMonth = Number(freezeSel.value) || 0; });
    const freezeNote = el("p", { class: "habits-freeze-note", role: "status" });
    const refreshFreezeNote = () => {
      const todayFrozen = frozenDates.includes(todayISO());
      freezeToday.textContent = todayFrozen ? "❄ Снять паузу с сегодня" : "❄ Пауза на сегодня";
      freezeToday.setAttribute("aria-pressed", String(todayFrozen));
      freezeNote.textContent = frozenDates.length ? `Дней паузы: ${frozenDates.length}. Они не растят серию и не рвут её.` : "Дни паузы не растят серию и не рвут её.";
    };
    const freezeToday = el("button", { type: "button", class: "habits-secondary", "data-testid": "habit-freeze-today" });
    freezeToday.addEventListener("click", () => { frozenDates = toggleFrozenDate({ frozenDates }, todayISO()); refreshFreezeNote(); });
    const freezeVacation = el("button", { type: "button", class: "habits-secondary", text: "Был в отпуске: заморозить пропуски", "data-testid": "habit-freeze-vacation" });
    freezeVacation.addEventListener("click", () => { frozenDates = freezeMissedDays({ ...draft, frozenDates }, state.logs, todayISO()); refreshFreezeNote(); });
    refreshFreezeNote();
    const freezeBox = el("div", { class: "habits-field habits-freeze" },
      el("span", { class: "habits-label", text: "❄ Заморозка серии" }), freezeSel, freezeToday, freezeVacation, freezeNote);

    const error = el("p", { class: "habits-error", hidden: true });
    const submit = el("button", { type: "button", class: "habits-primary", text: existing ? "Сохранить" : "Создать привычку", "data-testid": "habit-save" });
    submit.addEventListener("click", () => {
      const name = String(nameInput.value || "").trim();
      if (!name) { error.textContent = "Дайте привычке название."; error.hidden = false; nameInput.focus(); return; }
      if (scheduleType === "weekdays" && !scheduleDays.length) { error.textContent = "Выберите хотя бы один день."; error.hidden = false; return; }
      void saveHabit({
        ...draft, name, note: String(noteInput.value || "").trim(), icon: iconTouched ? icon : (existing ? normalizeHabitIconValue(icon, name) : (suggestHabitIcon(name) || (icon === "target" ? "checklist" : icon))), color,
        schedule: { type: scheduleType, days: scheduleDays, times: scheduleTimes, every: scheduleEvery },
        goal, autoEvent, syncToPlanner, plannerCat, plannerTime, reminderTime, frozenDates, freezePerMonth
      }).then(() => { dialog.close(); notify(existing ? "Привычка обновлена." : "Привычка создана."); });
    });

    const actions = el("div", { class: "habits-dialog-actions" });
    if (existing) {
      const archive = el("button", { type: "button", class: "habits-secondary", text: existing.archived ? "Восстановить" : "В архив" });
      archive.addEventListener("click", () => {
        void saveHabit({ ...draft, icon, name: String(nameInput.value || draft.name).trim() || draft.name, archived: !existing.archived })
          .then(() => { dialog.close(); notify(existing.archived ? "Привычка возвращена." : "Привычка в архиве."); });
      });
      /* v5.42 (AUDIT-W2): никакого блокирующего окна подтверждения — двухшаговая кнопка. */
      const remove = el("button", { type: "button", class: "habits-secondary habits-danger", text: "Удалить", "data-testid": "habit-delete" });
      let removeArmed = false;
      let removeTimer = 0;
      const disarmRemove = () => {
        removeArmed = false;
        if (removeTimer) clearTimeout(removeTimer);
        removeTimer = 0;
        if (remove.isConnected) remove.textContent = "Удалить";
      };
      remove.addEventListener("blur", disarmRemove);
      remove.addEventListener("click", () => {
        if (!removeArmed) {
          removeArmed = true;
          remove.textContent = "Точно удалить?";
          if (removeTimer) clearTimeout(removeTimer);
          removeTimer = setTimeout(disarmRemove, 5000);
          return;
        }
        disarmRemove();
        void (async () => {
          let logs = [];
          try {
            logs = (await store.all("logs"))
              .map(normalizeHabitLogRecord)
              .filter(record => record && record.habitId === existing.id && !record.deleted && record.count > 0);
          } catch { logs = []; }
          const snapshot = normalizeHabit({ ...existing, archived: false, deleted: false, deletedAt: 0 });
          const trashed = snapshot ? addTrashItem({
            kind: "habit",
            title: snapshot.name,
            meta: habitScheduleLabel(snapshot),
            payload: { habit: snapshot, logs }
          }) : null;
          /* v5.84: удаление — это надгробие. Без него облако возвращало
             старый дубль «Пропылесосить» на следующем устройстве. */
          recordHabitTombstone(existing.id);
          await saveHabit({ ...draft, icon, deleted: true, deletedAt: Date.now() });
          dialog.close();
          notify(trashed ? "Привычка удалена · в корзине 7 дн." : "Привычка удалена.");
        })();
      });
      const order = el("div", { class: "habits-order" });
      const up = el("button", { type: "button", class: "habits-mini", "aria-label": "Выше" });
      up.append(svgIcon("arrowUp", { size: 16 }));
      up.addEventListener("click", () => { void shiftHabit(existing, -1).then(() => dialog.close()); });
      const down = el("button", { type: "button", class: "habits-mini", "aria-label": "Ниже" });
      down.append(svgIcon("arrowDown", { size: 16 }));
      down.addEventListener("click", () => { void shiftHabit(existing, 1).then(() => dialog.close()); });
      order.append(up, down);
      actions.append(archive, remove, order);
    }
    const dialogBody = el("div", { class: "habits-dialog-body" });
    dialogBody.append(
      el("label", { class: "habits-field" }, el("span", { class: "habits-label", text: "Название" }), nameInput),
      el("label", { class: "habits-field" }, el("span", { class: "habits-label", text: "Заметка" }), noteInput),
      el("div", { class: "habits-field habits-icon-field" }, iconRow),
      el("div", { class: "habits-field" }, el("span", { class: "habits-label", text: "Цвет" }), colorGrid),
      el("div", { class: "habits-field" }, el("span", { class: "habits-label", text: "Расписание" }), scheduleRow, params),
      el("label", { class: "habits-field" }, el("span", { class: "habits-label", text: "Цель на день" }), goalInput),
      el("label", { class: "habits-field" }, el("span", { class: "habits-label", text: "Авто-отметка" }), autoSel),
      plannerBox,
      reminderField, habitIcs,
      freezeBox
    );
    const footer = el("div", { class: "habits-dialog-footer" }, error, submit, actions);
    dialog.append(head, dialogBody, footer);
    root.append(dialog);
    dialog.addEventListener("close", () => { pickerSheet = null; dialog.remove(); });
    dialog.showModal();
    setTimeout(() => nameInput.focus({ preventScroll: true }), 40);
  }

  /* v5.32: долгое нажатие 320 мс — перетаскивание без открытия диалога. */
  let dragState = null;
  let dragFrame = 0;
  const clearDropMarks = () => {
    for (const node of root.querySelectorAll(".habits-card")) node.classList.remove("is-drop-before", "is-drop-after");
  };
  const activeCards = () => [...root.querySelectorAll('[data-testid="habit-card"]')].filter(node => !node.classList.contains("is-dragging"));
  const dropTargetAt = (clientY, draggedId) => {
    const cards = activeCards();
    const active = activeHabits().filter(habit => habit.id !== draggedId);
    const order = active.map(habit => habit.id);
    for (const node of cards) {
      const id = node.dataset.id;
      if (!order.includes(id)) continue;
      const rect = node.getBoundingClientRect();
      if (clientY < rect.top + rect.height / 2) return { index: order.indexOf(id), node, after: false };
    }
    return { index: order.length, node: cards[cards.length - 1] || null, after: true };
  };
  const commitHabitOrder = async (draggedId, targetIndex) => {
    const next = reorderHabitsList(state.habits, draggedId, targetIndex);
    const before = new Map(state.habits.map(habit => [habit.id, habit]));
    const changed = next.filter(habit => {
      const old = before.get(habit.id);
      return old && !habit.archived && !habit.deleted && (old.order !== habit.order || old.updatedAt !== habit.updatedAt);
    });
    if (!changed.length) return;
    state.habits = next;
    for (const habit of changed) { try { await store.put("habits", { ...habit }); } catch { /* локальная запись не критична */ } }
    scheduleCloudSync();
    paint();
  };
  function bindHabitDrag(card, habit) {
    let timer = 0;
    let startX = 0;
    let startY = 0;
    let moved = false;
    let pointerId = null;
    let suppressClick = false;
    let scrollExtra = 0;
    const scroller = () => root.querySelector(".habits-body") || root;
    const resetVisual = () => {
      if (dragFrame) cancelAnimationFrame(dragFrame);
      dragFrame = 0;
      card.classList.remove("is-dragging");
      clearDropMarks();
      if (card.isConnected) card.style.transform = "";
    };
    const frame = () => {
      if (!dragState || dragState.card !== card) return;
      const y = dragState.clientY;
      const host = scroller();
      const rect = host.getBoundingClientRect();
      const edge = 42;
      if (y < rect.top + edge) {
        const before = host.scrollTop;
        host.scrollTop = Math.max(0, before - 9);
        scrollExtra += before - host.scrollTop;
      } else if (y > rect.bottom - edge) {
        const before = host.scrollTop;
        host.scrollTop = Math.min(host.scrollHeight - host.clientHeight, before + 9);
        scrollExtra += host.scrollTop - before;
      }
      card.style.transform = `translateY(${(y - dragState.startY + scrollExtra).toFixed(1)}px)`;
      const target = dropTargetAt(y, habit.id);
      clearDropMarks();
      if (target.node) target.node.classList.add(target.after ? "is-drop-after" : "is-drop-before");
      dragState.targetIndex = target.index;
      dragFrame = requestAnimationFrame(frame);
    };
    const activate = () => {
      timer = 0;
      suppressClick = true;
      dragState = { card, habitId: habit.id, startY, clientY: startY, targetIndex: null };
      scrollExtra = 0;
      card.classList.add("is-dragging");
      try { navigator.vibrate?.(16); } catch { /* вибрация необязательна */ }
      if (suppressClick) card.addEventListener("click", blockClick, true);
      dragFrame = requestAnimationFrame(frame);
    };
    const blockClick = event => {
      event.preventDefault();
      event.stopPropagation();
      card.removeEventListener("click", blockClick, true);
    };
    const onMove = event => {
      if (event.pointerId !== pointerId && pointerId !== null) return;
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      if (!dragState) {
        if (Math.hypot(dx, dy) > 10) { if (timer) clearTimeout(timer); timer = 0; moved = true; cleanup(); }
        return;
      }
      event.preventDefault?.();
      dragState.clientY = event.clientY;
    };
    const onEnd = () => {
      if (dragState) {
        const target = dragState.targetIndex;
        resetVisual();
        dragState = null;
        if (Number.isFinite(target)) void commitHabitOrder(habit.id, target);
        /* v5.42 (AUDIT-W2): снимаем перехватчик клика по таймауту — иначе
           отпускание пальца съедало следующий тап по карточке. */
        setTimeout(() => {
          suppressClick = false;
          card.removeEventListener("click", blockClick, true);
        }, 60);
      }
      cleanup();
    };
    const cleanup = () => {
      if (timer) clearTimeout(timer);
      timer = 0;
      if (dragFrame) cancelAnimationFrame(dragFrame);
      dragFrame = 0;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      if (activeDragCleanup === cleanup) activeDragCleanup = null;
    };
    card.addEventListener("pointerdown", event => {
      if (event.button !== undefined && event.button > 0) return;
      const target = event.target;
      if (target?.closest?.("button, .habit-day-btn, input, select, textarea, a")) return;
      pointerId = event.pointerId;
      startX = event.clientX;
      startY = event.clientY;
      moved = false;
      timer = setTimeout(activate, 320);
      window.addEventListener("pointermove", onMove, { passive: false });
      window.addEventListener("pointerup", onEnd);
      window.addEventListener("pointercancel", onEnd);
      /* v5.42 (AUDIT-W2): уборка активного drag доступна unmount(). */
      activeDragCleanup = cleanup;
    });
    card.addEventListener("contextmenu", event => { if (dragState || suppressClick) event.preventDefault(); });
  }

  /* v4.4 (P0-3): честный обмен order. Раньше вторая строка ставила orderA обеим привычкам
     (orderA === orderA), поэтому порядок не менялся или ломался. */
  async function shiftHabit(habit, delta) {
    const list = activeHabits();
    const index = list.findIndex(item => item.id === habit.id);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= list.length) return;
    const other = list[target];
    let orderA = Number(habit.order) || 0;
    let orderB = Number(other.order) || 0;
    if (orderA === orderB) {
      const base = index;
      orderA = base;
      orderB = target;
      if (orderA === orderB) orderB = orderA + (target > index ? 1 : -1);
    }
    await saveHabit({ ...habit, order: orderB });
    await saveHabit({ ...other, order: orderA });
  }

  /* ---------- Экраны ---------- */
  function headerBar() {
    const bar = el("header", { class: "habits-top" });
    /* v4.8: единая шапка — 44×44 с центрированной иконкой дома. */
    const back = el("button", { type: "button", class: "habits-btn habits-back", "aria-label": "На главный экран MONOLITH" });
    const homeIcon = createUiIcon("home", 20);
    if (homeIcon) back.append(homeIcon);
    back.addEventListener("click", () => {
      if (state.screen === "analytics") { state.screen = "board"; paint(); return; }
      try { ctx.close?.(); } catch { /* возврат не критичен */ }
    });
    const title = el("div", { class: "habits-top-title" });
    const list = activeHabits();
    const today = todayISO();
    const streakTotal = list.reduce((max, habit) => Math.max(max, calculateHabitStreak(habit, state.logs, today)), 0);
    const scheduledToday = list.filter(habit => isHabitScheduledForDate(habit, today));
    const doneToday = scheduledToday.filter(habit => isHabitDone(habit, state.logs, today)).length;
    const subtitle = streakTotal
      ? `Лучшая серия · ${streakTotal} дн.`
      : scheduledToday.length ? `Сегодня ${doneToday} из ${scheduledToday.length}` : "На сегодня нет привычек";
    title.append(
      el("strong", { text: state.screen === "analytics" ? "Аналитика" : "Привычки" }),
      habitSmallWithFlame(subtitle, streakTotal > 0, "habit-header-flame")
    );
    const themeBtn = el("button", { type: "button", class: "habits-btn", "aria-label": "День или ночь", "data-testid": "habit-theme-cycle" });
    const modeIcon = createUiIcon(ctx.mode?.() === "dark" ? "sun" : "moon", 20);
    if (modeIcon) themeBtn.append(modeIcon);
    themeBtn.addEventListener("click", () => {
      try { ctx.toggleMode?.(); } catch { /* тема не критична */ }
      themeBtn.replaceChildren(createUiIcon(ctx.mode?.() === "dark" ? "sun" : "moon", 20));
    });
    const sync = el("button", { type: "button", class: "habits-btn", "aria-label": "Синхронизировать привычки", "data-testid": "habit-sync" });
    const syncIcon = createUiIcon("refresh", 20);
    if (syncIcon) sync.append(syncIcon);
    sync.addEventListener("click", () => { void pullCloud(sync); });
    const chart = el("button", { type: "button", class: "habits-btn", "aria-label": "Аналитика привычек", "data-testid": "habit-analytics" });
    const chartIcon = createUiIcon("chart", 20);
    if (chartIcon) chart.append(chartIcon);
    chart.addEventListener("click", () => { state.screen = state.screen === "analytics" ? "board" : "analytics"; paint(); });
    bar.append(back, title, themeBtn, sync, chart);
    return bar;
  }

  function habitCard(habit, days) {
    const windowDates = habitWindowDates(todayISO(), normalizeHabitWindow(days), 0);
    const color = colorHex(habit.color);
    const streak = calculateHabitStreak(habit, state.logs, todayISO());
    const card = el("div", { class: "habits-card", "data-testid": "habit-card", "data-id": habit.id });
    card.style.setProperty("--habit-color", color);
    const icon = el("button", { type: "button", class: "habits-badge", "aria-label": "Изменить привычку " + habit.name });
    icon.append(renderHabitGlyph(habit.icon, { size: 24 }));
    icon.addEventListener("click", () => openHabitDialog(habit));
    const strip = el("button", { type: "button", class: "habits-strip", "aria-label": "Открыть привычку " + habit.name });
    const stripTitle = el("span", { class: "habits-strip-title", text: habit.name });
    strip.append(stripTitle);
    const autoBadge = HABIT_AUTO_BADGES[habit.autoEvent];
    if (autoBadge) strip.append(el("span", { class: "habits-auto-badge", "data-testid": "habit-auto-badge", title: HABIT_AUTO_LABELS[habit.autoEvent] || "", "aria-label": HABIT_AUTO_LABELS[habit.autoEvent] || "Авто-отметка", text: autoBadge }));
    const streakInfo = habitStreakLabel(habit, state.logs, todayISO());
    if (streakInfo.kind === "active") strip.append(habitStreakWithFlame(streakInfo.text, "habits-streak", "habit-streak-flame"));
    else if (streakInfo.kind === "fresh") strip.append(habitStreakWithFlame(streakInfo.text, "habits-streak habits-streak-calm", "habit-streak-flame"));
    strip.addEventListener("click", () => openHabitDialog(habit));
    const cells = el("div", { class: "habits-cells", "data-testid": "habit-cells" });
    cells.dataset.window = String(normalizeHabitWindow(days));
    const today = todayISO();
    for (const iso of windowDates) {
      const future = iso > today;
      const count = habitLogCount(state.logs, habit.id, iso);
      const goal = habitGoal(habit);
      const done = count >= goal;
      const scheduled = isHabitScheduledForDate(habit, iso);
      const cell = el("button", {
        type: "button", class: "habits-cell", "data-testid": "habit-cell", "data-date": iso,
        "aria-label": `${habit.name}: ${formatHabitDateLabel(iso, "both").text}${scheduled ? ", по расписанию" : ""}`, "aria-pressed": String(done)
      });
      if (iso === today) cell.dataset.center = "true";
      if (iso === today && scheduled) cell.dataset.today = "true";
      cell.dataset.done = String(done);
      cell.dataset.scheduled = String(future ? false : scheduled);
      if (future) { cell.dataset.future = "true"; cell.disabled = true; }
      if (!scheduled) cell.dataset.off = "true";
      if (!done && isHabitFrozenDate(habit, iso)) cell.dataset.frozen = "true";
      /* v5.11 (POL-05): день недели и число живут внутри самой ячейки, статус — отдельной меткой. */
      const label = formatHabitDateLabel(iso, state.dateMode);
      const cellLabel = el("span", { class: "habits-cell-label", "aria-hidden": "true" });
      if (label.mode === "both") cellLabel.append(el("b", { class: "habits-cell-wd", text: label.weekday }), el("i", { class: "habits-cell-n", text: label.day }));
      else if (label.mode === "dates") cellLabel.append(el("b", { class: "habits-cell-n", text: label.day }));
      else cellLabel.append(el("b", { class: "habits-cell-wd", text: label.weekday }));
      cell.append(cellLabel);
      cell.dataset.labelMode = label.mode;
      if (done) {
        const mark = el("span", { class: "habits-cell-mark", "aria-hidden": "true" });
        mark.append(svgIcon("check", { size: 12 }));
        cell.append(mark);
        cell.style.background = color;
        cell.style.color = readableOn(color);
      } else if (count > 0) {
        cell.append(el("span", { class: "habits-cell-count", text: `${count}/${goal}` }));
      }
      cell.addEventListener("click", (event) => { if (future || isFutureHabitDate(iso, today)) { notify("Будущий день ещё не наступил."); return; } void toggleHabit(habit, iso, event.currentTarget); });
      cells.append(cell);
    }
    const daysWrap = el("div", { class: "habits-days-wrap" });
    const centerIndex = Math.max(0, windowDates.indexOf(today));
    const marker = el("div", { class: "habits-center-marker", "data-testid": "habits-center-marker", "aria-hidden": "true" });
    marker.style.gridTemplateColumns = `repeat(${windowDates.length}, minmax(0, 1fr))`;
    const markerText = el("span", { class: "habits-center-marker-text", text: "сегодня" });
    markerText.style.gridColumn = String(centerIndex + 1);
    marker.append(markerText);
    daysWrap.append(marker, cells);
    card.append(icon, strip, daysWrap);
    bindHabitDrag(card, habit);
    return card;
  }

  function listView() {
    const wrap = el("div", { class: "habits-list" });
    /* v5.26: одна сегментная полоса окон 3/5/7/9; сегодня ровно в центре каждой полосы.
       Стрелки и отдельная полоса дней недели убраны. */
    const toolbar = el("div", { class: "habits-toolbar habits-toolbar-v511" });
    const windowSwitch = el("div", { class: "habits-window habits-window-segmented", role: "radiogroup", "aria-label": "Окно дней", "data-testid": "habit-window-bar" });
    for (const value of HABIT_WINDOW_DAYS) {
      const btn = el("button", { type: "button", class: "habits-window-btn", role: "radio", text: `${value} дн.`, "aria-checked": String(normalizeHabitWindow(state.window) === value), "data-testid": "habit-window-" + value });
      btn.addEventListener("click", () => { state.window = normalizeHabitWindow(value); state.offset = 0; paint(); });
      windowSwitch.append(btn);
    }
    const todayFull = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" }).format(new Date(`${todayISO()}T00:00:00`));
    const todayLabel = el("span", { class: "sr-only", "data-testid": "habits-today-label", text: "Сегодня: " + todayFull });
    const modeSel = el("select", { class: "habits-datemode", "aria-label": "Как показывать даты", "data-testid": "habit-datemode" });
    for (const [value, text] of [["both", "Дни и даты"], ["dates", "Только даты"], ["days", "Только дни"]]) modeSel.append(el("option", { value, text }));
    modeSel.value = state.dateMode;
    modeSel.addEventListener("change", () => { state.dateMode = HABIT_DATE_MODES.includes(modeSel.value) ? modeSel.value : "both"; try { localStorage.setItem(HABIT_DATE_MODE_LS, state.dateMode); } catch { /* не критично */ } paint(); });
    const formatRow = el("div", { class: "habits-format-row" },
      el("span", { class: "habits-format-label", text: "Формат дат" }),
      modeSel
    );
    toolbar.append(windowSwitch, formatRow, todayLabel);
    wrap.append(toolbar);
    const habits = activeHabits();
    if (!habits.length) {
      wrap.append(emptyState());
      return wrap;
    }
    for (const habit of habits) wrap.append(habitCard(habit, state.window));
    return wrap;
  }

  function heatmapCard(habit) {
    const color = colorHex(habit.color);
    const streak = calculateHabitStreak(habit, state.logs, todayISO());
    const best = calculateBestHabitStreak(habit, state.logs, todayISO());
    const today = todayISO();
    const card = el("section", { class: "habits-heat-card", "data-testid": "habit-heat" });
    card.style.setProperty("--habit-color", color);
    const head = el("div", { class: "habits-heat-head" });
    const badge = el("span", { class: "habits-badge habits-badge-small" });
    badge.append(renderHabitGlyph(habit.icon, { size: 24 }));
    const title = el("div", { class: "habits-heat-title" });
    title.append(
      el("strong", { text: habit.name }),
      habitSmallWithFlame(
        streak >= 1 || best < 3 ? `${habitScheduleLabel(habit)} · сейчас ${streak} · рекорд ${best}` : `${habitScheduleLabel(habit)} · Новая серия · Лучшая: ${best}`,
        streak >= 1,
        "habit-heat-flame"
      )
    );
    head.append(badge, title);
    const matrix = buildHabitHeatmapMatrix(habit, state.logs, 16, today);
    const months = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
    const layout = el("div", { class: "habits-heat-layout" });
    const monthRow = el("div", { class: "habits-heat-months", "data-testid": "habits-heat-months" });
    monthRow.append(el("span", { class: "habits-heat-month-spacer", "aria-hidden": "true" }));
    const monthGrid = el("div", { class: "habits-heat-month-grid" });
    monthGrid.style.gridTemplateColumns = `repeat(${matrix.length}, minmax(0, 1fr))`;
    let lastMonth = "";
    for (const week of matrix) {
      const first = week[0]?.date || "";
      const month = first.slice(5, 7);
      const label = month && month !== lastMonth ? months[Number(month) - 1] || "" : "";
      monthGrid.append(el("span", { class: "habits-heat-month", text: label }));
      if (month) lastMonth = month;
    }
    monthRow.append(monthGrid);
    const body = el("div", { class: "habits-heat-body" });
    const weekdays = el("div", { class: "habits-heat-weekdays", "data-testid": "habits-heat-weekdays", "aria-hidden": "true" });
    for (const label of ["Пн", "", "Ср", "", "Пт", "", "Вс"]) weekdays.append(el("span", { text: label }));
    const scroller = el("div", { class: "habits-heat-scroll" });
    const grid = el("div", { class: "habits-heat-grid" });
    grid.style.gridTemplateColumns = `repeat(${matrix.length}, minmax(0, 1fr))`;
    grid.style.setProperty("--heat-weeks", String(matrix.length));
    for (const week of matrix) {
      const column = el("div", { class: "habits-heat-col" });
      for (const cell of week) {
        const future = cell.future || cell.date > today;
        const sq = el("button", { type: "button", class: "habits-heat-cell", "data-testid": "habit-heat-cell", "data-date": cell.date, "aria-label": `${habit.name}: ${cell.date}` });
        sq.dataset.level = String(cell.level);
        sq.dataset.off = String(!cell.scheduled);
        sq.dataset.state = habitHeatmapState({ ...cell, future }, today);
        if (future) { sq.dataset.future = "true"; sq.disabled = true; }
        if (cell.date === today) sq.dataset.today = "true";
        if (cell.state === "done") sq.style.background = color;
        else if (cell.level === 1 && !future) { sq.style.background = color; sq.style.opacity = "0.45"; }
        sq.addEventListener("click", (event) => { if (future) return; void toggleHabit(habit, cell.date, event.currentTarget); });
        column.append(sq);
      }
      grid.append(column);
    }
    scroller.append(grid);
    body.append(weekdays, scroller);
    layout.append(monthRow, body);
    card.append(head, layout);
    return card;
  }

  function gridView() {
    const wrap = el("div", { class: "habits-heats" });
    const legend = el("div", { class: "habits-heat-legend", "data-testid": "habits-heat-legend" });
    for (const [mark, label, state] of [["■", "выполнено", "done"], ["□", "по плану", "scheduled"], ["·", "отдых / будущее", "rest"], ["◯", "сегодня", "today"]]) {
      const item = el("span", { class: "habits-heat-legend-item", "data-state": state });
      item.append(el("b", { "aria-hidden": "true", text: mark }), el("span", { text: label }));
      legend.append(item);
    }
    wrap.append(legend);
    const habits = activeHabits();
    if (!habits.length) { wrap.append(emptyState()); return wrap; }
    for (const habit of habits) wrap.append(heatmapCard(habit));
    return wrap;
  }

  function todayView() {
    const wrap = el("div", { class: "habits-today" });
    const today = todayISO();
    /* v5.42 (AUDIT-W2): недельная цель уже закрыта — не показываем как долг дня. */
    const habits = activeHabits().filter(habit => isHabitScheduledForDate(habit, today) && !habitWeeklyTargetMet(habit, state.logs, today));
    const done = habits.filter(habit => isHabitDone(habit, state.logs, today));
    const pending = habits.filter(habit => !isHabitDone(habit, state.logs, today));
    const percent = habits.length ? Math.round((done.length / habits.length) * 100) : 0;
    const summary = el("section", { class: "habits-today-card" });
    summary.append(el("p", { class: "habits-kicker", text: "Фокус дня" }));
    summary.append(el("h2", { class: "habits-today-title", text: `Выполнено ${done.length} из ${habits.length}` }));
    const bar = el("div", { class: "habits-bar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(percent) });
    const fill = el("span", { class: "habits-bar-fill" });
    fill.style.width = `${percent}%`;
    bar.append(fill);
    summary.append(bar);
    wrap.append(summary);
    if (!habits.length) {
      wrap.append(el("p", { class: "habits-muted", text: "Сегодня по расписанию ничего нет. Хороший день, чтобы выдохнуть." }));
      return wrap;
    }
    for (const habit of pending) wrap.append(todayRow(habit, today));
    if (done.length) {
      wrap.append(el("h3", { class: "habits-done-title", text: "Выполнено" }));
      for (const habit of done) wrap.append(todayRow(habit, today));
    }
    return wrap;
  }

  function todayRow(habit, dateISO) {
    const color = colorHex(habit.color);
    const count = habitLogCount(state.logs, habit.id, dateISO);
    const goal = habitGoal(habit);
    const isDone = count >= goal;
    const row = el("button", { type: "button", class: "habits-today-row", "data-testid": "habit-today-row", "aria-pressed": String(isDone) });
    row.dataset.id = habit.id;
    row.dataset.done = String(isDone);
    row.style.setProperty("--habit-color", color);
    const circle = el("span", { class: "habits-today-check" });
    if (isDone) { circle.append(svgIcon("check", { size: 16 })); circle.style.background = color; circle.style.color = readableOn(color); }
    const body = el("span", { class: "habits-today-body" });
    body.append(el("span", { class: "habits-today-name", text: habit.name }));
    const meta = [habitScheduleLabel(habit)];
    if (habit.reminderTime) meta.push("🔔 " + habit.reminderTime);
    if (goal > 1) meta.push(`${count}/${goal}`);
    if (habit.note) meta.push(habit.note);
    body.append(el("span", { class: "habits-today-meta", text: meta.join(" · ") }));
    row.append(circle, body);
    row.addEventListener("click", (event) => { void toggleHabit(habit, dateISO, event.currentTarget); });
    return row;
  }

  function analyticsView() {
    const wrap = el("div", { class: "habits-analytics" });
    const today = todayISO();
    const habits = activeHabits();
    const rangeSwitch = el("div", { class: "habits-window", role: "radiogroup", "aria-label": "Окно аналитики" });
    for (const value of [7, 30, 90]) {
      const btn = el("button", { type: "button", class: "habits-window-btn", role: "radio", text: `${value} дн.`, "aria-checked": String(state.range === value), "data-testid": "habit-range-" + value });
      btn.addEventListener("click", () => { state.range = value; paint(); });
      rangeSwitch.append(btn);
    }
    wrap.append(rangeSwitch);
    if (!habits.length) { wrap.append(emptyState()); return wrap; }
    const overall = Math.round(habits.reduce((sum, habit) => sum + calculateCompletionRate(habit, state.logs, state.range, today), 0) / habits.length);
    const summary = el("section", { class: "habits-panel habits-summary" });
    summary.append(
      el("p", { class: "habits-kicker", text: `Выполнение за ${state.range} дн.` }),
      el("h2", { class: "habits-big", text: `${overall}%`, "data-testid": "habit-overall" }),
      el("p", { class: "habits-muted", text: `${habits.length} привычек · цель — спокойный ритм, а не рекорд` })
    );
    wrap.append(summary);
    const list = el("section", { class: "habits-panel" });
    list.append(el("h2", { class: "habits-h2", text: "По привычкам" }));
    for (const habit of habits) {
      const rate = calculateCompletionRate(habit, state.logs, state.range, today);
      const best = calculateBestHabitStreak(habit, state.logs, today);
      const row = el("div", { class: "habits-analytics-row" });
      const head = el("div", { class: "habits-analytics-head" });
      head.append(el("span", { text: habit.name }), el("span", { text: `${rate}%` }));
      const bar = el("div", { class: "habits-bar" });
      const fill = el("span", { class: "habits-bar-fill" });
      fill.style.width = `${Math.max(rate, 2)}%`;
      fill.style.background = colorHex(habit.color);
      bar.append(fill);
      row.append(head, bar, el("small", { class: "habits-analytics-meta", text: `Рекорд серии ${best} · ${habitScheduleLabel(habit)}` }));
      list.append(row);
    }
    wrap.append(list);
    const weekdays = el("section", { class: "habits-panel" });
    weekdays.append(el("h2", { class: "habits-h2", text: "Активность по дням недели" }));
    const stats = HABIT_WEEKDAYS.map(day => {
      let scheduled = 0, completed = 0;
      for (let step = 0; step < 84; step += 1) {
        const iso = addDaysISO(today, -step);
        if (isoWeekday(iso) !== day.iso) continue;
        for (const habit of habits) {
          if (!isHabitScheduledForDate(habit, iso)) continue;
          scheduled += 1;
          if (isHabitDone(habit, state.logs, iso)) completed += 1;
        }
      }
      return { day, percent: scheduled ? Math.round((completed / scheduled) * 100) : 0 };
    });
    const maxPercent = Math.max(1, ...stats.map(entry => entry.percent));
    const bars = el("div", { class: "habits-week-bars" });
    for (const entry of stats) {
      const column = el("div", { class: "habits-week-col" });
      const bar = el("div", { class: "habits-week-bar" });
      const fill = el("span", { class: "habits-week-fill" });
      fill.style.height = `${Math.round((entry.percent / maxPercent) * 100)}%`;
      fill.style.background = "var(--accent)";
      bar.append(fill);
      column.append(el("span", { class: "habits-week-value", text: `${entry.percent}%` }), bar, el("span", { class: "habits-week-label", text: entry.day.short }));
      bars.append(column);
    }
    weekdays.append(bars);
    wrap.append(weekdays);
    return wrap;
  }

  function emptyState() {
    const box = el("div", { class: "habits-empty" });
    box.append(
      svgIcon("target", { size: 34 }),
      el("p", { text: "Пока нет привычек. Начните с одной — воды, прогулки или десяти страниц." }),
      el("button", { type: "button", class: "habits-primary", text: "+ Первая привычка", "data-testid": "habit-empty-add", onclick: () => openHabitDialog() })
    );
    return box;
  }

  /* v4.4 (P0-3): архив стал доступным экраном, а не только кнопкой в диалоге. */
  function archiveView() {
    const box = el("div", { class: "habits-archive", "data-testid": "habits-archive" });
    const archived = state.habits.filter(habit => habit.archived && !habit.deleted);
    if (!archived.length) {
      box.append(el("p", { class: "habits-empty", text: "Архив пуст. Привычки попадают сюда по кнопке «В архив»." }));
      return box;
    }
    box.append(el("h2", { class: "habits-archive-title", text: `Архив · ${archived.length}` }));
    for (const habit of archived) {
      const row = el("div", { class: "habit-archive-card" });
      const lead = el("div", { class: "habits-archive-lead" });
      const medallion = el("span", { class: "habits-archive-medallion", "aria-hidden": "true" });
      medallion.append(renderHabitGlyph(habit.icon, { size: 22 }));
      const title = el("div", { class: "habits-archive-name" },
        el("strong", { class: "habits-archive-title-text", text: habit.name }),
        el("small", { class: "habits-archive-schedule", text: habitScheduleLabel(habit) })
      );
      lead.append(medallion, title);
      const back = el("button", { type: "button", class: "habits-primary habits-archive-restore", text: "Восстановить", "data-testid": "habit-restore-" + habit.id });
      back.addEventListener("click", () => { void saveHabit({ ...habit, archived: false, deleted: false }).then(() => notify("Привычка восстановлена из архива.")); });
      row.append(lead, back);
      box.append(row);
    }
    return box;
  }

  function viewSwitch() {
    const bar = el("div", { class: "habits-views", role: "tablist", "aria-label": "Вид привычек" });
    /* v4.8: четыре режима в одну строку — 18px SVG + подпись 11px. */
    for (const [id, label, iconName] of [["list", "Список", "view_list"], ["grid", "Сетка", "view_grid"], ["today", "Сегодня", "view_today"], ["archive", "Архив", "view_archive"]]) {
      const btn = el("button", { type: "button", class: "habits-view-btn", role: "tab", "aria-selected": String(state.view === id), "aria-label": label, "data-testid": "habit-view-" + id });
      const icon = createUiIcon(iconName, 18);
      if (icon) btn.append(icon);
      btn.append(el("span", { class: "habits-view-label", text: label }));
      btn.addEventListener("click", () => { state.view = id; paint(); });
      bar.append(btn);
    }
    return bar;
  }

  function paint() {
    syncTheme();
    const shell = el("div", { class: "habits-shell" });
    const scroll = el("div", { class: "habits-body" });
    if (state.screen === "analytics") scroll.append(analyticsView());
    else if (state.view === "grid") scroll.append(gridView());
    else if (state.view === "today") scroll.append(todayView());
    else if (state.view === "archive") scroll.append(archiveView());
    else scroll.append(listView());
    shell.append(headerBar(), scroll);
    if (state.screen !== "analytics") {
      const footer = el("div", { class: "habits-footer" });
      const add = el("button", { type: "button", class: "habits-add", "data-testid": "habit-add", "aria-label": "Добавить привычку" });
      add.append(svgIcon("plus", { size: 22 }));
      add.addEventListener("click", () => openHabitDialog());
      footer.append(viewSwitch(), add);
      shell.append(footer);
    }
    root.replaceChildren(shell);
  }

  paint();
  container.replaceChildren(root);

  const onActivity = event => {
    const source = String(event?.detail?.type || event?.detail?.module || event?.detail?.source || "");
    if (!source) return;
    const today = todayISO();
    let changed = false;
    for (const habit of activeHabits()) {
      if (!habit.autoEvent || habit.autoEvent !== source) continue;
      if (!isHabitScheduledForDate(habit, today)) continue;
      if (isHabitDone(habit, state.logs, today)) continue;
      const count = habitLogCount(state.logs, habit.id, today);
      void setLog(habit, today, count + 1);
      changed = true;
    }
    if (changed) notify("Привычка отмечена по событию Хаба.");
  };
  if (typeof window !== "undefined") window.addEventListener("hub:activity", onActivity);
  const onDayChange = event => {
    const next = String(event?.detail?.today || "");
    if (next) todayISOValue = next;
    paint();
  };
  if (typeof window !== "undefined") window.addEventListener("hub:daychange", onDayChange);

  mounted = {
    root,
    cleanup() {
      if (typeof window !== "undefined") window.removeEventListener("hub:activity", onActivity);
      if (typeof window !== "undefined") window.removeEventListener("hub:daychange", onDayChange);
      if (rerenderTimer) clearTimeout(rerenderTimer);
      if (cloudTimer) clearTimeout(cloudTimer);
      if (bridgeHighlightTimer) clearTimeout(bridgeHighlightTimer);
    }
  };

  await recoverPlannerDeletedHabits();
  await loadAll();
  paint();
  revealHabitBridge(readHabitBridgeHighlight());
  try {
    if (ctx.hub?.cloud?.status?.().status === "signed") void pullCloud(null);
  } catch { /* облако не блокирует открытие привычек */ }
  return () => unmount();
}

export function unmount() {
  if (!mounted) return;
  /* v5.42 (AUDIT-W2): без этого window-слушатели drag оставались после ухода с экрана. */
  try { activeDragCleanup?.(); } catch { /* очистка не критична */ }
  try { mounted.cleanup?.(); } catch { /* очистка не критична */ }
  mounted.root.remove();
  mounted = null;
}


/* v5.3 (USR-24): стили только по белому списку, без url()/expression. */
const SAFE_STYLE_PROPS = new Set(["width", "height", "min-height", "max-height", "left", "top", "right", "bottom", "transform", "opacity", "flex", "flex-basis", "gap", "margin", "margin-top", "margin-bottom", "margin-left", "margin-right", "padding", "padding-left", "padding-right", "font-size", "color", "background", "background-color", "border-radius", "z-index"]);
function setSafeStyleProp(node, prop, raw) {
  const name = String(prop || "").trim().toLowerCase();
  const value = String(raw ?? "").trim();
  if (!name || !SAFE_STYLE_PROPS.has(name) || /url\s*\(|expression|javascript:|@import/i.test(value)) return;
  try { node.style.setProperty(name, value); } catch { /* игнорируем */ }
}
function applySafeStyle(node, value) {
  if (value && typeof value === "object") { for (const [k, v] of Object.entries(value)) setSafeStyleProp(node, k, v); return; }
  for (const part of String(value ?? "").split(";")) {
    const idx = part.indexOf(":");
    if (idx < 0) continue;
    setSafeStyleProp(node, part.slice(0, idx), part.slice(idx + 1));
  }
}
