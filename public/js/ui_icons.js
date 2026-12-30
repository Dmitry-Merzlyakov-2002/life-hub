
/* v4.8 MONOLITH: единый набор тонких монохромных SVG-иконок.
   Инварианты:
   - только контурные иконки 24×24, fill="none", stroke="currentColor", stroke-width 1.75;
   - разметка строится исключительно через document.createElementNS (Zero-XSS);
   - каталог — чистые данные, поэтому модуль импортируется и в Node-тестах;
   - ни одной цветной эмодзи: цвет берётся из currentColor родителя. */

const SVG_NS = "http://www.w3.org/2000/svg";

/* v5.0.1: единый общий источник двух ключевых иконок — «Шестерёнка» и «Домик».
   Их рисунок описан один раз и используется на каждом экране (icons.js импортирует отсюда же).
   Шестерёнка: 8 ровных зубцов строго вокруг (12, 12) + круг cx=12 cy=12 r=3, stroke-width 1.7.
   Домик: двускатная крыша, труба с дымком, крыльцо-лестница сбоку: 3 ступени в профиль
   (проступь + подступенок) от правой стены к земле, с лёгким основанием, stroke-width 1.6. */
const GEAR_OUTLINE = "M10.19 4.72L10.63 2.80L13.37 2.80L13.81 4.72A7.5 7.5 0 0 1 15.86 5.57L17.53 4.52L19.48 6.47L18.43 8.14A7.5 7.5 0 0 1 19.28 10.19L21.20 10.63L21.20 13.37L19.28 13.81A7.5 7.5 0 0 1 18.43 15.86L19.48 17.53L17.53 19.48L15.86 18.43A7.5 7.5 0 0 1 13.81 19.28L13.37 21.20L10.63 21.20L10.19 19.28A7.5 7.5 0 0 1 8.14 18.43L6.47 19.48L4.52 17.53L5.57 15.86A7.5 7.5 0 0 1 4.72 13.81L2.80 13.37L2.80 10.63L4.72 10.19A7.5 7.5 0 0 1 5.57 8.14L4.52 6.47L6.47 4.52L8.14 5.57A7.5 7.5 0 0 1 10.19 4.72Z";
const HOME_PATHS = Object.freeze([
  "M3.25 12.2 9.75 6l6.5 6.2",
  "M4.95 10.7V21h9.6V10.7",
  "M8.55 21v-4.4h2.4V21",
  "M5.95 9.6V5.6h1.8v2.1",
  "M6.85 4.2c.9-.6-.9-1.2 0-2",
  "M14.55 16.2h1.9v1.6h1.9v1.6h1.9v1.6",
  "M14.55 21h6.2"
]);
/* v5.4: крыльцо из 3 ступеней в профиль читается как ступени, а не лестница/забор; дымок тоньше (stroke 1.2). */
const HOME_SMOKE_INDEX = 4;
/* Фигуры в порядке рисования: ["path", {d}] / ["circle", {cx, cy, r}]. */
/* v5.11 (POL-01): «Сундук знаний» — узнаваемый кованый сундук, а не чизбургер:
   арочная выпуклая крышка, отдельный корпус, две вертикальные железные полосы насквозь
   и заметный центральный замок-щиток с замочной скважиной. stroke-width 1.7. */
const CHEST_PATHS = Object.freeze([
  "M4.6 10.4V8.7a3.9 3.9 0 0 1 3.9-3.9h7a3.9 3.9 0 0 1 3.9 3.9v1.7",
  "M4.6 10.4h14.8v9.1a1.6 1.6 0 0 1-1.6 1.6H6.2a1.6 1.6 0 0 1-1.6-1.6z",
  "M4.6 12.6h14.8",
  "M8.6 4.9v16.2",
  "M15.4 4.9v16.2",
  "M12 10.9l2.3 1.3v2.8L12 16.3l-2.3-1.3v-2.8z",
  "M12 12.9v1.5"
]);
export const UI_SHARED_SHAPES = Object.freeze({
  settings: Object.freeze([["path", Object.freeze({ d: GEAR_OUTLINE })], ["circle", Object.freeze({ cx: 12, cy: 12, r: 3 })]]),
  home: Object.freeze(HOME_PATHS.map((d, i) => Object.freeze(["path", Object.freeze(i === HOME_SMOKE_INDEX ? { d, "stroke-width": "1.2" } : { d })]))),
  chest: Object.freeze(CHEST_PATHS.map(d => Object.freeze(["path", Object.freeze({ d, "stroke-width": "1.7" })])))
});
export const UI_ICON_STROKE = Object.freeze({ settings: "1.7", home: "1.6", chest: "1.7", "weather-sun": "1.6", "weather-moon": "1.6", "weather-partly": "1.6", "weather-cloud": "1.6", "weather-fog": "1.6", "weather-rain": "1.6", "weather-snow": "1.6", "weather-storm": "1.6" });
export const UI_DEFAULT_STROKE = "1.75";
export function uiIconStrokeWidth(name) { return UI_ICON_STROKE[String(name)] || UI_DEFAULT_STROKE; }
export function uiIconShapes(name) {
  const shared = UI_SHARED_SHAPES[String(name)];
  if (shared) return shared;
  return uiIconPaths(name).map(d => ["path", { d }]);
}

/* d-пути для каждой иконки. Один и тот же набор координат 24×24. */
export const UI_ICON_PATHS = Object.freeze({
  /* --- 12 модулей Хаба --- */
  book_en: ["M12 6.3C10.6 4.8 8.6 4.1 5 4.1v13.6c3.6 0 5.6.7 7 2.2", "M12 6.3c1.4-1.5 3.4-2.2 7-2.2v13.6c-3.6 0-5.6.7-7 2.2", "M12 6.3v13.6", "M8 8.5h2M8 11h2M15 8.5h2M15 11h2"],
  roadmap: ["M9 4 3 6.5v13L9 17l6 2.5 6-2.5v-13L15 6.5z", "M9 4v13", "M15 6.5v13"],
  expenses: ["M3 7.5h18v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z", "M3 7.5A2 2 0 0 1 5 5.5h14a2 2 0 0 1 2 2", "M3 11.5h18", "M6.5 16h4"],
  habits: ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", "M8 12.2l2.6 2.6L16 9.4"],
  book_ru: ["M5 4.5A1.5 1.5 0 0 1 6.5 3H18a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6.5A1.5 1.5 0 0 1 5 19.5z", "M9 3v18", "M12.5 8h4M12.5 12h4"],
  translator: ["M4 5.5h8.5v7H8L5 15v-2.5H4z", "M11.5 10.5H20v6h-2v2.5l-3-2.5h-3.5z"],
  pronunciation: ["M12 4a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V7a3 3 0 0 1 3-3z", "M6 11.5a6 6 0 0 0 12 0", "M12 17.5V21", "M9 21h6"],
  notes: ["M5.5 4.5h9L19 9v10.5H5.5z", "M14.5 4.5V9H19", "M8.5 12h5M8.5 15h5", "M13 17.5h2"],
  vault: ["M4 6h16v13H4z", "M9 6V3.5h6V6", "M12 10a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8z", "M12 14.8v2.2"],
  news: ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", "M3.5 9.5h17M3.5 14.5h17", "M12 3c2.6 2.5 4 5.6 4 9s-1.4 6.5-4 9c-2.6-2.5-4-5.6-4-9s1.4-6.5 4-9z"],
  inspiration: ["M4.5 4.5h15v15h-15z", "M12 7.5l1.3 3.2 3.2 1.3-3.2 1.3L12 16.5l-1.3-3.2L7.5 12l3.2-1.3z"],
  math: ["M18 5.5H6.5l5.8 6.5-5.8 6.5H18"],
  planner: ["M4 5h16v14H4z", "M4 8.5h16", "M8 12.4a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2z", "M12 11.5l1.7 2.9h-3.4z", "M14.9 13.2h2.3v2.3h-2.3z"],

  /* --- системная навигация --- */
  home: HOME_PATHS,
  /* v5.41: settings и chest больше не дублируются — канона живёт в UI_SHARED_SHAPES. */
  sun: ["M12 8.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6z", "M12 3v2M12 19v2M3 12h2M19 12h2", "M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4"],
  moon: ["M15.5 4.5a7.5 7.5 0 1 0 4 12.5A8.5 8.5 0 0 1 15.5 4.5z"],
  /* v5.57: тонкие погодные глифы без цветных эмодзи. */
  "weather-sun": ["M12 7.4a4.6 4.6 0 1 0 0 9.2 4.6 4.6 0 0 0 0-9.2z", "M12 2.6v2M12 19.4v2M2.6 12h2M19.4 12h2", "M5.4 5.4 6.8 6.8M17.2 17.2l1.4 1.4M18.6 5.4 17.2 6.8M6.8 17.2l-1.4 1.4"],
  "weather-moon": ["M16 4.2a8 8 0 1 0 3.8 13.5A8.8 8.8 0 0 1 16 4.2z", "M18.3 5.2l.5 1.2 1.2.5-1.2.5-.5 1.2-.5-1.2-1.2-.5 1.2-.5z"],
  "weather-partly": ["M8.2 8.8a3.4 3.4 0 1 0 0 6.8", "M8.2 3.8v1.7M3.2 8.8h1.7M4.7 5.3l1.2 1.2", "M9.4 17.3a3.5 3.5 0 0 1 .5-6.9 4.4 4.4 0 0 1 8.3 1.9 3 3 0 0 1 .5 5.9H9.4z"],
  "weather-cloud": ["M6.8 18.2a4 4 0 0 1 .6-7.9 5 5 0 0 1 9.4.2 3.4 3.4 0 0 1 .6 7.7z"],
  "weather-fog": ["M5.8 13.2a3.8 3.8 0 0 1 .5-7.5 4.8 4.8 0 0 1 9 .2 3.3 3.3 0 0 1 .6 7.3H5.8z", "M5 17h14", "M7.5 20h9"],
  "weather-rain": ["M6.8 13.2a4 4 0 0 1 .6-7.9A5 5 0 0 1 17 5.5a3.4 3.4 0 0 1 .6 7.7z", "M8.4 16.5l-1 2.6", "M12 16.5l-1 2.6", "M15.6 16.5l-1 2.6"],
  "weather-snow": ["M6.8 12.8a4 4 0 0 1 .6-7.9A5 5 0 0 1 17 5.1a3.4 3.4 0 0 1 .6 7.7z", "M8.5 16.5v3", "M7.2 17.2l2.6 1.6", "M9.8 17.2l-2.6 1.6", "M15.5 16.5v3", "M14.2 17.2l2.6 1.6", "M16.8 17.2l-2.6 1.6"],
  "weather-storm": ["M6.8 12.8a4 4 0 0 1 .6-7.9A5 5 0 0 1 17 5.1a3.4 3.4 0 0 1 .6 7.7z", "M12.8 14.8 10 18.4h3l-1.4 3.2 4.2-4.6h-2.8l1-2.2z"],
  leaf_ambience: ["M5 19c0-8 5-13 14-13 0 9-5 14-13 14", "M5 19c3.5-4.5 7-7 11-9"],
  mic: ["M12 4.2a2.6 2.6 0 0 0-2.6 2.6v4.6a2.6 2.6 0 0 0 5.2 0V6.8A2.6 2.6 0 0 0 12 4.2z", "M6.4 11.4a5.6 5.6 0 0 0 11.2 0", "M12 17v3", "M9.2 20h5.6"],
  search: ["M10.8 4.5a6.3 6.3 0 1 0 0 12.6 6.3 6.3 0 0 0 0-12.6z", "M15.4 15.4 20 20"],
  bookmark: ["M7 4h10v16l-5-3.6L7 20z"],
  sparkle: ["M12 3.5 13.6 9 19 10.6 13.6 12.2 12 17.7 10.4 12.2 5 10.6 10.4 9z", "M18.5 16.5l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z"],
  trash: ["M4.5 7h15", "M9.5 7V4.5h5V7", "M6.5 7l1 12.5h9L17.5 7", "M10.5 10.5v6M13.5 10.5v6"],
  plus: ["M12 5v14", "M5 12h14"],
  close: ["M6 6l12 12", "M18 6 6 18"],
  chevron_down: ["M6 9.5 12 15.5 18 9.5"],
  chevron_left: ["M14.5 6 8.5 12l6 6"],
  chevron_right: ["M9.5 6l6 6-6 6"],
  flame: ["M12 3.5c2.5 2.8 4.1 5 4.1 7.5a4.1 4.1 0 1 1-8.2 0c0-1.7.7-3.1 2-4.8.2 1.4.8 2.2 1.8 2.8.6-1.8 1.1-3.5.3-5.5z", "M12 18.4c-1.1-1.2-1.7-2.1-1.7-3.1a1.7 1.7 0 0 1 3.4 0c0 1-.6 1.9-1.7 3.1z"],
  edit: ["M5 16.5 16.8 4.7l2.5 2.5L7.5 19H5z", "M14.8 6.7l2.5 2.5"],
  eye: ["M2.5 12S6 6.5 12 6.5 21.5 12 21.5 12 18 17.5 12 17.5 2.5 12 2.5 12z", "M12 9.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2z"],
  eye_off: ["M4 4l16 16", "M9.9 5.2A9.9 9.9 0 0 1 12 5c6 0 9.5 7 9.5 7a17 17 0 0 1-3.3 4.1", "M6.4 7.3A16.6 16.6 0 0 0 2.5 12S6 19 12 19a9.6 9.6 0 0 0 4.4-1.1", "M10 10.2a2.6 2.6 0 0 0 3.6 3.6"],
  refresh: ["M20 12a8 8 0 1 1-2.4-5.7", "M20 4.5V9h-4.5"],
  chart: ["M4 20V4", "M4 20h16", "M7.5 16.5V12M11.5 16.5V8M15.5 16.5v-6M19 16.5V6"],
  headphones: ["M4.5 15v-3a7.5 7.5 0 0 1 15 0v3", "M4.5 14.5h2.2a1 1 0 0 1 1 1v3.2a1 1 0 0 1-1 1H5.7a1.2 1.2 0 0 1-1.2-1.2z", "M19.5 14.5h-2.2a1 1 0 0 0-1 1v3.2a1 1 0 0 0 1 1h1a1.2 1.2 0 0 0 1.2-1.2z"],
  book_open: ["M12 6.3C10.6 4.8 8.6 4.1 5 4.1v13.6c3.6 0 5.6.7 7 2.2", "M12 6.3c1.4-1.5 3.4-2.2 7-2.2v13.6c-3.6 0-5.6.7-7 2.2", "M12 6.3v13.6"],
  check: ["M5 12.5 10 17.5 19 6.5"],
  play: ["M8 5.5 19 12 8 18.5z"],
  pause: ["M9 5.5v13", "M15 5.5v13"],
  lock: ["M6 10.5h12v9.5H6z", "M8.8 10.5V8a3.2 3.2 0 0 1 6.4 0v2.5", "M12 14v2.5"],
  cloud: ["M7 18a4 4 0 0 1 .6-7.9A5 5 0 0 1 17 10.3 3.4 3.4 0 0 1 17.6 18z"],
  /* v5.87: камера и буфер обмена вместо цветных эмодзи в формах. */
  camera: ["M4 8h3.5L9 5.5h6L16.5 8H20v11H4z", "M15.2 13.3a3.2 3.2 0 1 1-6.4 0 3.2 3.2 0 0 1 6.4 0z"],
  clipboard: ["M8.5 5.5H6v15h12v-15h-2.5", "M9 4h6v3H9z", "M9 11.5h6", "M9 15h4"],
  filter: ["M4 6h16", "M7 12h10", "M10 18h4"],
  dice: ["M5 5h14v14H5z", "M9 9h.01", "M15 9h.01", "M12 12h.01", "M9 15h.01", "M15 15h.01"],
  star: ["M12 4l2.5 5.2 5.5.8-4 3.9 1 5.6-5-2.7-5 2.7 1-5.6-4-3.9 5.5-.8z"],

  /* --- 7 папок Заметок --- */
  inbox: ["M4 13.5 6 5h12l2 8.5V19H4z", "M4 13.5h4l1 2.5h6l1-2.5h4"],
  books: ["M4.5 5h5v14h-5z", "M10.5 5h5v14h-5z", "M16.5 6l3.5 1-3 13-3.5-1z"],
  movies: ["M4 5h16v14H4z", "M4 9h16M4 15h16", "M8 5v4M16 5v4M8 15v4M16 15v4"],
  series: ["M3.5 5h17v10.5h-17z", "M10 8.5l4.5 2.5-4.5 2.5z", "M9 19h6"],
  music: ["M9.5 17.5a2.4 2.4 0 1 0 0-4.8 2.4 2.4 0 0 0 0 4.8z", "M11.9 15.1V4.5l7.6-1.6v10.2", "M19.5 13.1a2.4 2.4 0 1 0 0-4.8 2.4 2.4 0 0 0 0 4.8z"],
  ideas: ["M12 3.5a5.5 5.5 0 0 1 3.3 9.9c-.5.4-.8 1-.8 1.6v.5H9.5V15c0-.6-.3-1.2-.8-1.6A5.5 5.5 0 0 1 12 3.5z", "M9.8 18.2h4.4", "M10.5 20.8h3"],
  secret_lock: ["M5.5 11h13v9h-13z", "M8.5 11V8.2a3.5 3.5 0 0 1 7 0V11", "M12 14.5v2"],

  /* --- 4 вида Привычек --- */
  view_list: ["M4 7h16", "M4 12h16", "M4 17h10"],
  view_grid: ["M4 4h7v7H4z", "M13 4h7v7h-7z", "M4 13h7v7H4z", "M13 13h7v7h-7z"],
  view_today: ["M4 6h16v14H4z", "M4 10h16", "M8 3.5V7M16 3.5V7", "M12 13.2a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2z"],
  view_archive: ["M3.5 5h17v4h-17z", "M5 9v10.5h14V9", "M9.5 12.5h5"],

  /* --- 18 слоёв Атмосферы (у каждого свой рисунок) --- */
  rain: ["M7 14.5a4 4 0 0 1 .6-7.9A5 5 0 0 1 17 7.8 3.4 3.4 0 0 1 17.6 14.5z", "M9 17l-1.4 3", "M13 17l-1.4 3", "M17 17l-1.4 3"],
  heavy_rain: ["M7 13.5a4 4 0 0 1 .6-7.9A5 5 0 0 1 17 6.8 3.4 3.4 0 0 1 17.6 13.5z", "M8.5 16v4", "M12 16v4", "M15.5 16v4", "M10.2 16v2.6", "M13.8 16v2.6"],
  thunder: ["M7 13.5a4 4 0 0 1 .6-7.9A5 5 0 0 1 17 6.8 3.4 3.4 0 0 1 17.6 13.5z", "M12.6 15.5 10 19h3l-1.4 3 4-4.4h-2.7l1-2.1z"],
  tent_rain: ["M12 8l7 12H5z", "M12 8v12", "M12 8l-2.5 4", "M8 19l-1 2", "M16 19l1 2"],
  waves: ["M3 9c1.8-1.6 3.2-1.6 5 0s3.2 1.6 5 0 3.2-1.6 5 0", "M3 14c1.8-1.6 3.2-1.6 5 0s3.2 1.6 5 0 3.2-1.6 5 0", "M3 19c1.8-1.6 3.2-1.6 5 0s3.2 1.6 5 0 3.2-1.6 5 0"],
  seagulls: ["M3 9c2.2-2.6 4.6-2.6 6.8 0", "M14.2 9c2.2-2.6 4.6-2.6 6.8 0", "M7.5 15.5c1.8-2 3.6-2 5.4 0", "M15.5 16.5c1.4-1.6 2.9-1.6 4.3 0"],
  stream: ["M6 3c0 4 6 4 6 8s-6 4-6 8", "M18 3c0 4-6 4-6 8s6 4 6 8", "M9 20h6"],
  waterfall: ["M4 5h16", "M9 5c0 6 1 11 3 16", "M15 5c0 6-1 11-3 16", "M6 9h2M16 9h2"],
  forest_wind: ["M9 21v-4H6l3-5H6.5L12 3l5.5 9H15l3 5h-3v4", "M3 8h3M2 12h2"],
  birds: ["M4 8l3-3 3 3", "M13 12l3-3 3 3", "M7 18l2.5-2.5L12 18"],
  crickets: ["M9 9a3 3 0 0 1 6 0v4a3 3 0 0 1-6 0z", "M9 11H6M15 11h3", "M9 14l-2.5 2.5M15 14l2.5 2.5", "M12 16v4"],
  leaves: ["M7 17c-2-5 1-10 6-11 2 5-1 10-6 11z", "M7 17c1-4 3-6.5 6-8", "M14 20c-1-3.5.6-7 4-8 1.4 3.5-.2 6.9-4 8z"],
  campfire: ["M5 19l14-3", "M5 16l14 3", "M12 4c2.2 2.6 3.6 4.4 3.6 6.8a3.6 3.6 0 0 1-7.2 0C8.4 8.4 9.8 6.6 12 4z"],
  fireplace: ["M4 20V9a8 8 0 0 1 16 0v11", "M8 20v-8a4 4 0 0 1 8 0v8", "M12 12c1 1.4 1.6 2.3 1.6 3.4a1.6 1.6 0 0 1-3.2 0c0-1.1.6-2 1.6-3.4z"],
  coffee_shop: ["M5 10h11v5a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z", "M16 11h1.8a2.2 2.2 0 0 1 0 4.4H16", "M9 4.5c-.8 1.4.8 2.2 0 3.6M12.5 4c-.8 1.4.8 2.2 0 3.6"],
  vinyl: ["M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z", "M12 8.8a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4z", "M12 11.7h.01"],
  train: ["M7 4h10a2 2 0 0 1 2 2v9H5V6a2 2 0 0 1 2-2z", "M5 15l-2 4M19 15l2 4", "M9 8h6M9 11.5h6", "M7 19h10"],
  zone_drone: ["M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z", "M12 5.5V3", "M4.8 16.2l-2 1.6M19.2 16.2l2 1.6", "M4.8 7.8 3 6.2M19.2 7.8 21 6.2"]
});

const FALLBACK_ICON = ["M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z"];

/* v5.41: общие фигуры (settings, home, chest) остаются доступными по имени. */
export const UI_ICON_NAMES = Object.freeze([...new Set([...Object.keys(UI_ICON_PATHS), ...Object.keys(UI_SHARED_SHAPES)])]);

export const UI_MODULE_ICON_IDS = Object.freeze([
  "book_en", "roadmap", "expenses", "habits", "book_ru", "translator",
  "pronunciation", "notes", "vault", "news", "inspiration", "math", "planner"
]);

export const UI_NOTE_FOLDER_ICON_IDS = Object.freeze([
  "inbox", "books", "movies", "series", "music", "ideas", "secret_lock"
]);

export const UI_HABIT_VIEW_ICON_IDS = Object.freeze(["view_list", "view_grid", "view_today", "view_archive"]);

export const UI_AMBIENCE_ICON_IDS = Object.freeze([
  "rain", "heavy_rain", "thunder", "tent_rain", "waves", "seagulls", "stream", "waterfall",
  "forest_wind", "birds", "crickets", "leaves", "campfire", "fireplace", "coffee_shop",
  "vinyl", "train", "zone_drone"
]);

export function hasUiIcon(name) {
  const key = String(name);
  return Object.hasOwn(UI_ICON_PATHS, key) || Object.hasOwn(UI_SHARED_SHAPES, key);
}

export function uiIconPaths(name) {
  return UI_ICON_PATHS[String(name)] || FALLBACK_ICON;
}

/* Единая сигнатура иконки: тонкий контур, currentColor, без заливок. */
export function uiIconSignature(name) {
  return Object.freeze({
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": uiIconStrokeWidth(name),
    "stroke-linecap": "round",
    "stroke-linejoin": "round"
  });
}

/* createUiIcon — единственная точка создания SVG в интерфейсе.
   Возвращает null, если DOM недоступен (например, в Node-тестах). */
/* v5.21: Duotone Fine-Line — та же геометрия, но 1.65 и одна мягкая грань. */
export const HUB_DUOTONE_ICON_IDS = Object.freeze([
  "book_en", "planner", "habits", "roadmap", "book_ru", "translator", "pronunciation", "math",
  "news", "notes", "expenses", "vault", "chest"
]);

export function createHubIcon(name, size = 24) {
  const svg = createUiIcon(name, size);
  if (!svg) return null;
  svg.setAttribute("class", "ui-icon hub-duotone-icon");
  svg.setAttribute("stroke-width", "1.65");
  svg.dataset.duotone = "true";
  const shapes = [...svg.children];
  for (const shape of shapes) shape.setAttribute("stroke-width", "1.65");
  const facet = shapes.find(shape => shape.tagName?.toLowerCase() === "path") || shapes[0];
  if (facet) {
    facet.setAttribute("fill", "currentColor");
    facet.setAttribute("fill-opacity", "0.13");
  }
  return svg;
}

/* v5.25: единая стрелка навигации 24×24 для всех модулей.
   direction: left | right | up | down. Геометрия и вес не зависят от размера кнопки. */
export function createUiArrowSvg(direction = "right", size = 18) {
  if (typeof document === "undefined" || typeof document.createElementNS !== "function") return null;
  const dir = ["left", "right", "up", "down"].includes(direction) ? direction : "right";
  const px = Math.max(10, Math.min(48, Math.round(Number(size) || 18)));
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(px));
  svg.setAttribute("height", String(px));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.65");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.setAttribute("class", "ui-icon ui-arrow");
  svg.dataset.arrow = dir;
  const path = document.createElementNS(SVG_NS, "path");
  const d = {
    right: "M4.5 12h14M13 6.5l5.5 5.5-5.5 5.5",
    left: "M19.5 12h-14M11 6.5 5.5 12l5.5 5.5",
    up: "M12 19.5v-14M6.5 11 12 5.5l5.5 5.5",
    down: "M12 4.5v14M6.5 13l5.5 5.5 5.5-5.5"
  }[dir];
  path.setAttribute("d", d);
  svg.append(path);
  return svg;
}

export function createUiIcon(name, size = 20) {
  if (typeof document === "undefined" || typeof document.createElementNS !== "function") return null;
  const px = Math.max(8, Math.min(96, Math.round(Number(size) || 20)));
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(px));
  svg.setAttribute("height", String(px));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", uiIconStrokeWidth(name));
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.setAttribute("class", "ui-icon");
  svg.dataset.icon = String(name);
  for (const [tag, attrs] of uiIconShapes(name)) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    svg.append(node);
  }
  return svg;
}


