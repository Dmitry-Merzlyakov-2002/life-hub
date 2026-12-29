/* v4.5 MONOLITH: глобальный микшер «Atmosphere» + реактивные визуальные эффекты.
   Zero-XSS: только createElement / createElementNS / textContent, без небезопасной вставки HTML.
   Микшер доступен из Хаба, ридера EN/RU и Заметок: любой элемент с атрибутом
   data-ambience-open открывает лист. Звук живёт в SoundEngine (sound.js). */

import {
  AMBIENCE_CATEGORIES, AMBIENCE_LAYERS, AMBIENCE_PRESETS, AMBIENCE_MAX_LAYERS,
  SLEEP_TIMER_MINUTES, ambienceByCategory, ambienceLayer, sanitizeMix, toggleMix,
  sleepTimerSeconds, sleepTimerLabel, presetSummary, readUserPresets, saveUserPreset,
  deleteUserPreset, AMBIENCE_LAYER_BY_ID
} from "./ambience_catalog.js";
import { natureVisualMood, createSound } from "./sound.js";
import {
  AMBIENT_CATEGORIES, AMBIENT_CHANNELS, AMBIENT_CHANNEL_BY_ID, AMBIENT_SCENES, AMBIENT_MAX_ACTIVE,
  AMBIENT_SLEEP_FADE_SECONDS, sanitizeAmbientMix, ambientMixIds, toggleAmbientChannel,
  setAmbientChannelGain, ambientSnapshotLabel, resolveAmbientPlayMix, ambientSleepPlan,
  sleepCountdownLabel, readAmbientMixes, saveAmbientMix, deleteAmbientMix,
  readStudioMix, writeStudioMix, createAmbientStudio
} from "./ambient.js";
import { playback } from "./playback_controller.js";
import { buildMusicControl } from "./sound_controls.js";
import { createUiIcon, createHubIcon, hasUiIcon } from "./ui_icons.js";
import { THEME_LABELS } from "./storage.js";

const MIX_KEY = "hub_ambience_mix_v1";
const VOLUME_KEY = "hub_ambience_volume_v1";
const DUCK_KEY = "hub_ambience_duck_v1";
const LAYER_GAIN_KEY = "hub_ambience_layer_gain_v1";
const FAV_KEY = "hub_ambient_favs_v1";

/* ---------- чистые помощники (тестируются в Node) ---------- */
export function mixerSleepDelay(minutes) {
  return sleepTimerSeconds(minutes) * 1000;
}

export function sleepTimerRemaining(startedAt, minutes, now = Date.now()) {
  const total = mixerSleepDelay(minutes);
  if (!total) return 0;
  return Math.max(0, total - Math.max(0, Number(now) - Number(startedAt)));
}

export function ambientFxAllowed({ hidden = false, reducedMotion = false, paperMode = false, effectsEnabled = true } = {}) {
  return Boolean(effectsEnabled) && !hidden && !reducedMotion && !paperMode;
}

/* v4.8: Play без выбранных слоёв возвращает последний микс или тихий дождь на 60%. Чистая функция. */
export function resolvePlayMix({ mix = [], lastMix = [], fallback = ["rain"] } = {}) {
  const current = sanitizeMix(mix);
  if (current.length) return { mix: current, started: false };
  const previous = sanitizeMix(lastMix);
  const next = previous.length ? previous : sanitizeMix(fallback);
  return { mix: next.length ? next : ["rain"], started: true, volume: 0.6 };
}

/* v5.27: сырой slug темы превращается в русское имя, не меняя id. */
export function themeDisplayName(slug) {
  const key = String(slug || "").trim();
  if (!key) return "MONOLITH";
  return THEME_LABELS[key] || key;
}

/* v5.45 (TASK 4): единственный источник живого slug темы. Никогда не отдаёт
   undefined — при пустом dataset.theme падаем на «rammstein», как дефолт приложения. */
export function themeSlug(doc = globalThis.document) {
  try {
    const slug = String(doc?.documentElement?.dataset?.theme || "").trim();
    return slug || "rammstein";
  } catch { return "rammstein"; }
}

/* ===== v5.40: чистый фокус-движок, кристалл Монолита и учебный автозапуск ===== */
export const FOCUS_STATE_LS = "hub_focus_state_v1";
export const FOCUS_LOG_LS = "hub_focus_log_v1";
export const FOCUS_AUTOPLAY_LS = "hub_focus_autoplay_v1";
export const FOCUS_EVENT = "hub:focuschange";
export const FOCUS_PRESETS = Object.freeze([
  Object.freeze({ id: "25_5", workMin: 25, breakMin: 5, label: "25 / 5" }),
  Object.freeze({ id: "50_10", workMin: 50, breakMin: 10, label: "50 / 10" }),
  Object.freeze({ id: "custom", workMin: 35, breakMin: 5, label: "Своё" })
]);

export function clampFocusMinutes(value) {
  if (value === undefined || value === null || value === "") return 25;
  const number = Number(value);
  if (!Number.isFinite(number)) return 25;
  return Math.min(120, Math.max(10, Math.round(number)));
}

function clampFocusBreak(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 5;
  return Math.min(30, Math.max(1, Math.round(number)));
}

export function formatFocusClock(ms) {
  const seconds = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
  const minutes = Math.floor(seconds / 60);
  return String(minutes).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
}

export function createFocusSession({ presetId = "25_5", workMin = 25, breakMin = 5, phase = "work", now = Date.now() } = {}) {
  const stamp = Number.isFinite(Number(now)) ? Number(now) : Date.now();
  const cleanPreset = String(presetId || "25_5").trim() || "25_5";
  const cleanWork = clampFocusMinutes(workMin);
  const cleanBreak = clampFocusBreak(breakMin);
  const cleanPhase = phase === "break" ? "break" : "work";
  const totalMs = (cleanPhase === "break" ? cleanBreak : cleanWork) * 60000;
  return {
    id: "focus-" + Math.round(stamp).toString(36),
    presetId: cleanPreset,
    workMin: cleanWork,
    breakMin: cleanBreak,
    phase: cleanPhase,
    startedAt: stamp,
    endsAt: stamp + totalMs,
    totalMs,
    paused: false,
    pausedRemainingMs: 0,
    logged: false
  };
}

export function computeFocusSnapshot(session, now = Date.now()) {
  if (!session || typeof session !== "object") {
    return { active: false, phase: "idle", remainingMs: 0, elapsedMs: 0, totalMs: 0, progress: 0, clock: "00:00", finished: false, paused: false };
  }
  const totalMs = Math.max(0, Number(session.totalMs) || 0);
  const paused = session.paused === true;
  let remainingMs = 0;
  if (paused) {
    remainingMs = Math.max(0, Math.min(totalMs, Number(session.pausedRemainingMs) || 0));
  } else {
    remainingMs = Math.max(0, Number(session.endsAt) - Number(now));
  }
  const elapsedMs = Math.max(0, totalMs - remainingMs);
  const progress = totalMs > 0 ? Math.min(1, Math.max(0, elapsedMs / totalMs)) : 0;
  const finished = !paused && remainingMs === 0;
  return {
    active: !finished,
    phase: session.phase === "break" ? "break" : "work",
    remainingMs,
    elapsedMs,
    totalMs,
    progress,
    clock: formatFocusClock(remainingMs),
    finished,
    paused
  };
}

export function pauseFocusSession(session, now = Date.now()) {
  if (!session || typeof session !== "object") return session;
  if (session.paused) return { ...session };
  const totalMs = Math.max(0, Number(session.totalMs) || 0);
  const remainingMs = Math.max(0, Math.min(totalMs, Number(session.endsAt) - Number(now)));
  return { ...session, paused: true, pausedRemainingMs: remainingMs };
}

export function resumeFocusSession(session, now = Date.now()) {
  if (!session || typeof session !== "object" || !session.paused) return session;
  const stamp = Number.isFinite(Number(now)) ? Number(now) : Date.now();
  const totalMs = Math.max(0, Number(session.totalMs) || 0);
  const remainingMs = Math.max(0, Math.min(totalMs, Number(session.pausedRemainingMs) || 0));
  return { ...session, paused: false, pausedRemainingMs: 0, endsAt: stamp + remainingMs };
}

export function recordFocusCompletion(log, { minutes = 0, todayISO = "" } = {}) {
  const source = log && typeof log === "object" && !Array.isArray(log) ? log : {};
  const clean = {};
  for (const [key, value] of Object.entries(source)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !value || typeof value !== "object") continue;
    clean[key] = {
      sessions: Math.max(0, Math.floor(Number(value.sessions) || 0)),
      minutes: Math.max(0, Math.round(Number(value.minutes) || 0))
    };
  }
  const day = String(todayISO || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    const previous = clean[day] || { sessions: 0, minutes: 0 };
    clean[day] = {
      sessions: previous.sessions + 1,
      minutes: previous.minutes + Math.max(0, Math.round(Number(minutes) || 0))
    };
  }
  const keys = Object.keys(clean).sort();
  const kept = keys.slice(Math.max(0, keys.length - 90));
  return Object.fromEntries(kept.map(key => [key, clean[key]]));
}

function readFocusLog(storage) {
  try {
    const parsed = JSON.parse(storage?.getItem?.(FOCUS_LOG_LS) || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}

export function readTodayFocusStats(todayISO, storage = globalThis.localStorage) {
  const log = readFocusLog(storage);
  const row = log?.[String(todayISO || "")];
  return {
    sessions: Math.max(0, Math.floor(Number(row?.sessions) || 0)),
    minutes: Math.max(0, Math.round(Number(row?.minutes) || 0))
  };
}

export function writeFocusCompletion(minutes, todayISO, storage = globalThis.localStorage) {
  const next = recordFocusCompletion(readFocusLog(storage), { minutes, todayISO });
  try { storage?.setItem?.(FOCUS_LOG_LS, JSON.stringify(next)); } catch { /* приватный режим */ }
  const row = next?.[String(todayISO || "")];
  return {
    sessions: Math.max(0, Math.floor(Number(row?.sessions) || 0)),
    minutes: Math.max(0, Math.round(Number(row?.minutes) || 0))
  };
}

export function formatFocusTodaySummary({ sessions = 0, minutes = 0 } = {}) {
  const count = Math.max(0, Math.floor(Number(sessions) || 0));
  if (!count) return "Сегодня пока без фокус-сессий";
  const mod10 = count % 10, mod100 = count % 100;
  const plural = mod10 === 1 && mod100 !== 11 ? "сессия" : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? "сессии" : "сессий";
  return "Сегодня: " + count + " " + plural + " · " + Math.max(0, Math.round(Number(minutes) || 0)) + " мин";
}

export function renderMonolithCrystalSvg(progress, { phase = "idle", doc = globalThis.document } = {}) {
  const svgNS = "http://www.w3.org/2000/svg";
  const make = (tag, attrs = {}) => {
    const element = doc.createElementNS(svgNS, tag);
    for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, String(value));
    return element;
  };
  const value = Math.min(1, Math.max(0, Number(progress) || 0));
  const phaseValue = String(phase || "idle");
  const svg = make("svg", {
    viewBox: "0 0 220 220", class: "focus-crystal-svg", "data-phase": phaseValue,
    "aria-hidden": "true", focusable: "false"
  });
  const done = value >= 1;
  const haloOpacity = done ? (phaseValue === "break" ? 0.12 : 0.22) : 0;
  svg.append(make("circle", {
    cx: 110, cy: 110, r: 94, fill: "none", stroke: "var(--accent)",
    "stroke-width": 18, "stroke-opacity": haloOpacity, class: "focus-crystal-halo"
  }));
  const radius = 94, circumference = 2 * Math.PI * radius;
  svg.append(make("circle", {
    cx: 110, cy: 110, r: radius, fill: "none", stroke: "var(--border)",
    "stroke-width": 2, class: "focus-crystal-ring-track"
  }));
  svg.append(make("circle", {
    cx: 110, cy: 110, r: radius, fill: "none", stroke: "var(--accent)",
    "stroke-width": 2.5, "stroke-linecap": "round", "stroke-dasharray": String(circumference),
    "stroke-dashoffset": (circumference * (1 - value)).toFixed(3),
    transform: "rotate(-90 110 110)", class: "focus-crystal-ring-progress"
  }));
  const points = [
    [110, 44], [136, 68], [126, 110], [142, 146],
    [110, 178], [78, 146], [94, 110], [84, 68]
  ];
  const center = [110, 116];
  const facetLayer = make("g", { class: "focus-crystal-facets" });
  for (let index = 0; index < 8; index += 1) {
    const a = points[index], b = points[(index + 1) % 8];
    const raw = Math.min(1, Math.max(0, (value - index / 8) * 8));
    const reveal = raw * raw * (3 - 2 * raw);
    const calm = phaseValue === "break" ? 0.68 : 1;
    const fillToken = index % 3 === 0 ? "var(--accent-fill, var(--accent))" : index % 3 === 1 ? "var(--accent)" : "var(--text)";
    facetLayer.append(make("polygon", {
      points: [center, a, b].map(point => point.join(",")).join(" "),
      fill: fillToken, stroke: "var(--text)", "stroke-width": 0.8,
      "fill-opacity": (reveal * 0.52 * calm).toFixed(3),
      "stroke-opacity": ((0.08 + reveal * 0.62) * calm).toFixed(3),
      "data-facet": index, class: "focus-crystal-facet"
    }));
  }
  svg.append(facetLayer);
  const edges = make("g", { class: "focus-crystal-edges", stroke: "var(--border)", "stroke-width": 1, "stroke-opacity": (0.18 + value * 0.38).toFixed(3) });
  for (const point of points) edges.append(make("line", { x1: center[0], y1: center[1], x2: point[0], y2: point[1] }));
  edges.append(make("polygon", { points: points.map(point => point.join(",")).join(" "), fill: "none" }));
  svg.append(edges);
  svg.append(make("polygon", {
    points: "110,91 123,116 110,141 97,116", fill: "var(--accent-fill, var(--accent))",
    stroke: "var(--text)", "stroke-width": 0.9,
    "fill-opacity": (0.12 + value * 0.54).toFixed(3),
    "stroke-opacity": (0.18 + value * 0.58).toFixed(3), class: "focus-crystal-core"
  }));
  return svg;
}

export function normalizeFocusAutoplay(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  return {
    books: source.books === true,
    roadmap: source.roadmap === true,
    mixId: typeof source.mixId === "string" && source.mixId.trim() ? source.mixId.trim().slice(0, 64) : "last"
  };
}

export function readFocusAutoplay(storage = globalThis.localStorage) {
  try { return normalizeFocusAutoplay(JSON.parse(storage?.getItem?.(FOCUS_AUTOPLAY_LS) || "{}")); }
  catch { return normalizeFocusAutoplay({}); }
}

export function writeFocusAutoplay(prefs, storage = globalThis.localStorage) {
  const clean = normalizeFocusAutoplay(prefs);
  try { storage?.setItem?.(FOCUS_AUTOPLAY_LS, JSON.stringify(clean)); } catch { /* приватный режим */ }
  return clean;
}

export function resolveStudyAutoplayMix(prefs, { moduleId, lastMix, scenes = AMBIENT_SCENES, customMixes = [] } = {}) {
  const clean = normalizeFocusAutoplay(prefs);
  const id = String(moduleId || "");
  const enabled = id === "reader_en" || id === "reader_ru" ? clean.books : id === "roadmap" ? clean.roadmap : false;
  if (!enabled) return null;
  const sceneList = Array.isArray(scenes) ? scenes : [];
  const customList = Array.isArray(customMixes) ? customMixes : [];
  if (clean.mixId === "last") {
    const hasLast = Array.isArray(lastMix) ? lastMix.length > 0 : Boolean(lastMix && typeof lastMix === "object" && Object.keys(lastMix).length);
    if (hasLast) return { kind: "last", mix: lastMix };
    const fallback = sceneList.find(scene => scene?.id === "deep_focus") || sceneList.find(scene => scene?.id === "deep-focus") || sceneList[0] || null;
    return fallback ? { kind: "preset", id: String(fallback.id || ""), mix: fallback } : null;
  }
  const scene = sceneList.find(item => item?.id === clean.mixId);
  if (scene) return { kind: "preset", id: String(scene.id || clean.mixId), mix: scene };
  const custom = customList.find(item => item?.id === clean.mixId || item?.name === clean.mixId);
  if (custom) return { kind: "preset", id: String(custom.id || clean.mixId), mix: custom };
  return null;
}

export function clampLayerGain(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 1;
  return Math.min(1, Math.max(0, Math.round(number * 100) / 100));
}

export function readStoredMix(storage) {
  try {
    const raw = storage?.getItem?.(MIX_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return sanitizeMix(parsed);
  } catch { return []; }
}

export function writeStoredMix(storage, ids) {
  const clean = sanitizeMix(ids);
  try { storage?.setItem?.(MIX_KEY, JSON.stringify(clean)); } catch { /* приватный режим */ }
  return clean;
}

/* v5.25: избранное хранится отдельно от микса и переживает перезагрузку. */
export function sanitizeAmbientFavorites(input) {
  const rows = Array.isArray(input) ? input : [];
  return [...new Set(rows.map(String).filter(id => Boolean(AMBIENT_CHANNEL_BY_ID[id])))];
}
export function toggleAmbientFavorite(ids, id) {
  const clean = sanitizeAmbientFavorites(ids);
  if (!AMBIENT_CHANNEL_BY_ID[id]) return clean;
  return clean.includes(id) ? clean.filter(value => value !== id) : [...clean, id];
}
function readFavorites() {
  try { return sanitizeAmbientFavorites(JSON.parse(storage()?.getItem?.(FAV_KEY) ?? "[]")); }
  catch { return []; }
}
function writeFavorites(ids) {
  const clean = sanitizeAmbientFavorites(ids);
  persist(FAV_KEY, clean);
  state.favorites = clean;
  return clean;
}

/* ---------- иконки категорий и слоёв ---------- */
const NS = "http://www.w3.org/2000/svg";
const GLYPHS = {
  rain: ["M7 14a4 4 0 0 1 .6-7.9A5 5 0 0 1 17 7.3 3.4 3.4 0 0 1 17.6 14z", "M8 17l-1 3", "M12 17l-1 3", "M16 17l-1 3"],
  water: ["M3 9c2-1.6 3.4-1.6 5.4 0S12 10.6 14 9s3.6-1.6 5.4 0", "M3 14c2-1.6 3.4-1.6 5.4 0s3.6 1.6 5.6 0 3.6-1.6 5.4 0", "M3 19c2-1.6 3.4-1.6 5.4 0s3.6 1.6 5.6 0 3.6-1.6 5.4 0"],
  forest: ["M12 3l4 6h-2.6l3 5H14v4h-4v-4H7.6l3-5H8z", "M12 18v3"],
  fire: ["M12 3c2.4 3 4.4 5.2 4.4 8.2A4.4 4.4 0 0 1 12 15.6a4.4 4.4 0 0 1-4.4-4.4C7.6 8.2 9.6 6 12 3z", "M12 21v-3.4"],
  road: ["M4 21L9 3", "M20 21L15 3", "M12 5v2.4", "M12 11v2.4", "M12 17v3"],
  mixer: ["M4 7h10", "M18 7h2", "M4 12h4", "M12 12h8", "M4 17h9", "M17 17h3", "M16 5v4", "M10 10v4", "M15 15v4"],
  rain_forest: ["M7 13.8a3.6 3.6 0 0 1 .5-7.2A4.6 4.6 0 0 1 16.8 7a3 3 0 0 1 .6 6.8z", "M8 16.5l-.8 2.4M12 16.5l-.8 2.4M16 16.5l-.8 2.4", "M6 20.5l2.5-4M17 20.5l-2.5-4"],
  winter_blizzard: ["M4 8h11a2.2 2.2 0 1 0-2.2-2.2", "M4 12h14a2.4 2.4 0 1 1-2.4 2.4", "M4 16h8", "M17.5 17.5v3M16 19h3"],
  night_owls: ["M6 9l1.8-4 3.1 2.5h2.2L16.2 5 18 9v4a6 6 0 0 1-12 0z", "M9 11.2h.01M15 11.2h.01", "M10.5 16c.9.8 2.1.8 3 0"],
  cat: ["M5 9l1-5 4 3h4l4-3 1 5v5a7 7 0 0 1-14 0z", "M9 11h.01M15 11h.01", "M10 15c1.2 1 2.8 1 4 0", "M12 15v1.5"],
  wall_clock: ["M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z", "M12 7.5V12l3 2", "M12 2.5v2M12 19.5v2"],
  keyboard: ["M3 7h18v10H3z", "M6 10h2M10 10h2M14 10h2M18 10h1", "M6 13h9M17 13h2"],
  fan: ["M12 12a2 2 0 1 0 0 .1z", "M12 10c-3.8-1-5-4.8-2.5-6.5C12 1.8 13 5 12 10z", "M14 12c1-3.8 4.8-5 6.5-2.5C22.2 12 19 13 14 12z", "M12 14c3.8 1 5 4.8 2.5 6.5C12 22.2 11 19 12 14z", "M10 12c-1 3.8-4.8 5-6.5 2.5C1.8 12 5 11 10 12z"],
  airplane: ["M3 13l18-6-6 6 1.5 6-3.5-4.5L8 17l1-5z", "M9 12l4-2"],
  car: ["M4 15l2-5h12l2 5v4H4z", "M7 10l1.5-3h7L17 10", "M7 19v1.5M17 19v1.5", "M7.5 15h2M14.5 15h2"],
  city: ["M4 20V9h5v11M9 20V4h6v16M15 20v-8h5v8", "M11 7h2M11 10h2M11 13h2M17 14h1M17 17h1", "M3 20h18"],
  library: ["M4 5h5v15H4zM9 5h5v15H9zM15 5l4 1-3 14-4-1z", "M6 8h1M6 11h1M11 8h1M11 11h1"],
  chimes: ["M5 4h14", "M7 4v2M12 4v1M17 4v2", "M7 6l-1.5 12h3zM12 5l-1.3 14h2.6zM17 6l-1.5 12h3z", "M4 20h16"],
  noise_brown: ["M3 12c2-3 3-3 5 0s3 3 5 0 3-3 5 0 2 2 3 0", "M3 16c2-2.4 3-2.4 5 0s3 2.4 5 0 3-2.4 5 0 2 1.6 3 0", "M3 8c2-2.4 3-2.4 5 0s3 2.4 5 0 3-2.4 5 0 2 1.6 3 0"],
  noise_soft: ["M3 10c2-2 3-2 5 0s3 2 5 0 3-2 5 0 2 1.4 3 0", "M3 14c2-1.4 3-1.4 5 0s3 1.4 5 0 3-1.4 5 0 2 1 3 0", "M7 19h10"],
  temple_bell: ["M12 3c1.2 1.8 1.4 3.2 1.4 4.6 3 .8 4.6 3.2 4.6 7.4H6c0-4.2 1.6-6.6 4.6-7.4C10.6 6.2 10.8 4.8 12 3z", "M9 17c.4 2 1.4 3 3 3s2.6-1 3-3", "M12 21v1"],
  stream: ["M3 8.5c2.4-1.8 4.4-1.8 6.8 0s4.4 1.8 6.8 0 3.4-1.4 5.4 0", "M3 13c2.4-1.8 4.4-1.8 6.8 0s4.4 1.8 6.8 0 3.4-1.4 5.4 0", "M3 17.5c2.4-1.8 4.4-1.8 6.8 0s4.4 1.8 6.8 0 3.4-1.4 5.4 0"],
  rain_roof: ["M3 10l9-6 9 6", "M5 10v9h14v-9", "M8 13l-1 3M12 13l-1 3M16 13l-1 3"],
  underwater: ["M3 12c2.2-2 4.2-2 6.4 0s4.2 2 6.4 0 3.2-1.5 5.2 0", "M3 17c2.2-1.5 4.2-1.5 6.4 0s4.2 1.5 6.4 0 3.2-1.2 5.2 0", "M9 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4z", "M14 7l3 2-3 2"],
  frogs_pond: ["M5 16c0-3 2.4-5 5-5s5 2 5 5", "M15 16c0-2.4 1.7-4 4-4", "M7 11l1.5-2M13 11l-1.5-2", "M5 19h14"],
  summer_meadow: ["M12 21V8", "M12 12c-3-1-5-3-5-6 3 0 5 2 5 5", "M12 16c3-1 5-3 5-6-3 0-5 2-5 5", "M8 5l4 3 4-3"],
  page_turns: ["M4 5h7a3 3 0 0 1 3 3v11H7a3 3 0 0 0-3 3z", "M20 5h-3a3 3 0 0 0-3 3v11h3a3 3 0 0 1 3 3z", "M8 9h3M13 9h3"],
  boiling_kettle: ["M5 10h12l2 4-2 5H7l-2-5z", "M9 10V7h6v3", "M17 12h3", "M10 5c-1-1 1-2 0-3M14 5c-1-1 1-2 0-3"],
  harbor_seagulls: ["M3 9c2-2 3.4-2 5.4 0M10 7c2-2 3.4-2 5.4 0M18 10c1.2-1.2 2.2-1.2 3.4 0", "M3 18h18", "M6 18l2-4h8l2 4"],
  city_tram: ["M6 3h12v13H6z", "M6 9h12", "M9 3v6M15 3v6", "M8 19l-2 2M16 19l2 2", "M9 16h.01M15 16h.01"],
  white_velvet: ["M3 8c4-3 6 3 9 0s6 3 9 0", "M3 13c4-2 6 2 9 0s6 2 9 0", "M3 18c4-1 6 1 9 0s6 1 9 0"],
  binaural_focus: ["M5 15a7 7 0 0 1 14 0", "M8 15a4 4 0 0 1 8 0", "M3 19h4M10 19h4M17 19h4"],
  /* v5.27: восемь самостоятельных бинауральных глифов. */
  bin_sleep: ["M16.8 4.8A6.4 6.4 0 1 0 19 14.8 7.4 7.4 0 0 1 16.8 4.8z", "M4 11.5c1.2-1 2.4-1 3.6 0s2.4 1 3.6 0", "M4 15.5c1.2-1 2.4-1 3.6 0s2.4 1 3.6 0"],
  bin_rest: ["M4 16c2.2-3.4 4.4-5 8-5s5.8 1.6 8 5", "M4 19h16", "M7 8.2c1.5-1.8 3.2-2.8 5-2.8s3.5 1 5 2.8"],
  bin_breath: ["M5 16a7 7 0 0 1 14 0", "M7.5 16a4.5 4.5 0 0 1 9 0", "M10 16a2 2 0 0 1 4 0", "M4 20h16"],
  bin_create: ["M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z", "M18.5 16.5l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z", "M5 18h3"],
  bin_calm: ["M4 7c2-1.8 4-1.8 6 0s4 1.8 6 0 3-1.5 4.4 0", "M4 12c2-1.8 4-1.8 6 0s4 1.8 6 0 3-1.5 4.4 0", "M4 17c2-1.8 4-1.8 6 0s4 1.8 6 0 3-1.5 4.4 0"],
  bin_alpha: ["M9 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12z", "M15 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12z", "M12 9v6"],
  bin_clarity: ["M12 3l7 9-7 9-7-9z", "M12 7v10", "M8.5 12h7", "M12 3V1.8M12 22.2V21"],
  bin_focus: ["M4 14a8 8 0 0 1 16 0", "M8 14a4 4 0 0 1 8 0", "M12 14v.01", "M3 18h3M18 18h3M9 20h6"],
  cat_fav: ["M6 3h12v18l-6-3.6L6 21z", "M9 8h6", "M9 11h4"],
  cat_scenes: ["M3 6h18v12H3z", "M7 6v12M17 6v12", "M3 10h4M3 14h4M17 10h4M17 14h4", "M10 13l2-3 2 3"],
  cat_water: ["M12 3s5 5.2 5 9a5 5 0 0 1-10 0c0-3.8 5-9 5-9z", "M5 20c2-1.2 3.4-1.2 5.4 0s3.4 1.2 5.4 0 2.4-1 3.2-.6"],
  cat_nature: ["M12 21V9", "M12 13c0-4 2.8-7 7-7 0 4.2-2.8 7-7 7z", "M12 16c0-3-2.2-5-5.4-5 0 3.2 2.2 5 5.4 5z", "M7 21h10"],
  cat_cozy: ["M5 9h10v7H5z", "M15 10h2.4a2 2 0 0 1 0 4H15", "M8 6c-.8-.8-.8-1.6 0-2.4", "M12 6c-.8-.8-.8-1.6 0-2.4", "M4 20h14"],
  cat_city: ["M3 20V9h5v11M8 20V4h7v16M15 20v-7h6v7", "M10 7h3M10 11h3M18 15h1M18 18h1", "M2 20h20"],
  cat_focus: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z", "M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z"],
  cat_exotic: ["M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z", "M4 12c0-2.4 3.6-4.2 8-4.2s8 1.8 8 4.2-3.6 4.2-8 4.2S4 14.4 4 12z", "M6 5l1.5 2M18 19l-1.5-2"],
  cat_binaural: ["M4 15a8 8 0 0 1 16 0", "M7.5 15a4.5 4.5 0 0 1 9 0", "M3 19h4M17 19h4", "M9.5 18.5c1.6-1.2 3.4-1.2 5 0"],
  distant_thunder: ["M4 8h9a3 3 0 1 0-3-3", "M4 12h12", "M13 10l-4 6h4l-3 5"],
  creek_stones: ["M3 17c3-2 5-2 8 0s5 2 10 0", "M5 13c2-2 4-2 6 0", "M14 12l2-3 2 3-2 2z"],
  bamboo_forest: ["M8 21V4M16 21V6", "M8 9h-3M8 15h-3M16 11h3M16 17h3", "M5 4h6M13 6h6"],
  spaceship_hum: ["M12 3c3 3 4 7 4 12H8c0-5 1-9 4-12z", "M8 15l-3 5M16 15l3 5", "M10 17h4", "M12 8v4"],
  cave_drops: ["M4 4c5 4 10 4 16 0", "M4 4c0 8 2 16 8 17 6-1 8-9 8-17", "M12 8v5", "M12 16a1 1 0 1 0 0-2 1 1 0 0 0 0 2z"],
  desert_wind: ["M3 9h12a3 3 0 1 0-3-3", "M3 14h15a3 3 0 1 1-3 3", "M3 19h7", "M5 5h3"]
};

function glyph(name, { size = 24, strokeWidth = 1.65, duotone = false } = {}) {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", String(strokeWidth));
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  if (duotone) {
    svg.setAttribute("class", "ui-icon ambience-duotone-icon");
    svg.dataset.duotone = "true";
  }
  const shapes = GLYPHS[name] || GLYPHS.mixer;
  for (const [index, d] of shapes.entries()) {
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", d);
    if (duotone && index === 0) { path.setAttribute("fill", "currentColor"); path.setAttribute("fill-opacity", "0.13"); }
    svg.append(path);
  }
  return svg;
}

function node(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") element.className = value;
    else if (key === "text") element.textContent = String(value);
    else if (key === "dataset") Object.assign(element.dataset, value);
    else element.setAttribute(key, String(value));
  }
  for (const child of children.flat()) if (child) element.append(child instanceof Node ? child : document.createTextNode(String(child)));
  return element;
}

/* ---------- состояние и сам микшер ---------- */
const state = {
  mix: [], volume: 0.6, duck: true, sleepMinutes: 0, sleepTimer: null, sleepStartedAt: 0,
  sleepDeadline: 0, fadeTimer: null, lastUserPresetId: "",
  layerGain: {}, dragging: null, sheet: null, built: false, canvas: null, ctx2d: null,
  raf: 0, lastFrame: 0, effects: true, sound: null, win: null, doc: null,
  ambient: null, sceneId: "", customId: "", paused: false, sleepFadeTimer: null,
  sleepTickTimer: null, sleepFading: false, lastMixLayers: [], category: "water",
  favorites: [], mixOpen: false,
  focusSession: null, focusTickTimer: null, focusPresetId: "25_5", focusCustomWork: 35,
  focusCustomBreak: 5, focusSound: true, focusWakeEnabled: false, focusWakeSentinel: null,
  focusUi: null, focusAutoplay: { books: false, roadmap: false, mixId: "last" },
  focusAutoStarted: false, focusAutoManual: false, lastFocusModule: "", focusTab: "atmosphere"
};

function storage() {
  try { return state.win?.localStorage || null; } catch { return null; }
}

function sound() {
  /* v5.43 (AUDIT-W3): колокол фокуса должен идти через настоящий движок приложения —
     иначе он обходил app.sound и режим тишины. */
  return state.win?.earApp?.sound || state.sound || null;
}

/* v5.43 (AUDIT-W3): duck всех 56 каналов — 0 на записи, 0.12 под аудиокнигу. */
function applyAmbientDuck() {
  const engine = state.ambient;
  if (!engine || typeof engine.setDuckMultiplier !== "function") return false;
  let multiplier = 1;
  try {
    if (playback?.isRecording?.()) multiplier = 0;
    else if (playback?.isBookPlaying?.() && state.duck) multiplier = 0.12;
  } catch { multiplier = 1; }
  try { engine.setDuckMultiplier(multiplier); return true; } catch { return false; }
}

/* v5.43 (AUDIT-W3): «реально ли звучит» — по движку, а не по флагу микса. */
function ambienceActuallyPlaying() {
  if (state.paused) return false;
  const active = state.ambient?.active;
  if (Array.isArray(active)) return active.length > 0;
  return state.mix.length > 0;
}

function layersFromMix(mix = state.mix) {
  return sanitizeAmbientMix(mix.map(id => ({ id, gain: state.layerGain[id] ?? 1 })));
}

function syncGainsFromLayers(layers) {
  for (const row of sanitizeAmbientMix(layers)) state.layerGain[row.id] = row.gain;
}

function readNumbers() {
  const store = storage();
  try { state.volume = clampLayerGain(JSON.parse(store?.getItem?.(VOLUME_KEY) ?? "0.6")); } catch { state.volume = 0.6; }
  try { state.duck = JSON.parse(store?.getItem?.(DUCK_KEY) ?? "true") !== false; } catch { state.duck = true; }
  try {
    const gains = JSON.parse(store?.getItem?.(LAYER_GAIN_KEY) ?? "{}");
    state.layerGain = gains && typeof gains === "object" ? { ...gains } : {};
  } catch { state.layerGain = {}; }
}

function persist(key, value) {
  try { storage()?.setItem?.(key, JSON.stringify(value)); } catch { /* приватный режим */ }
}

function ambient() {
  if (state.ambient) return state.ambient;
  try {
    state.ambient = createAmbientStudio({ win: state.win || globalThis });
  } catch { state.ambient = null; }
  return state.ambient;
}

function pushToEngine() {
  const engine = ambient();
  if (!engine) return;
  try {
    engine.sync(layersFromMix());
    engine.setVolume(state.volume);
  } catch { /* звук недоступен — интерфейс остаётся рабочим */ }
}

function applyMix(next) {
  /* v5.43 (AUDIT-W3): отложенный fadeAndClear(3) не должен убить только что
     запущенный микс через три секунды. */
  cancelFade();
  const rows = sanitizeAmbientMix(next);
  syncGainsFromLayers(rows);
  state.mix = rows.map(row => row.id);
  state.paused = false;
  writeStudioMix(storage(), rows);
  writeStoredMix(storage(), state.mix);
  pushToEngine();
  applyAmbientDuck();
  try {
    if (state.sleepFading && state.sleepMinutes) {
      const plan = ambientSleepPlan(state.sleepMinutes, state.sleepStartedAt, Date.now());
      ambient()?.fadeMaster?.(Math.max(0.05, plan.remainingMs / 1000));
    } else {
      ambient()?.cancelFade?.();
    }
  } catch { /* ok */ }
  paintMix();
  paintSleep();
  paintFx();
}

function saveMix(name) {
  const result = saveAmbientMix(storage(), name, layersFromMix());
  if (!result.ok) return false;
  paintPresets();
  return true;
}

/* ===== v5.40: жизненный цикл фокуса, кристалл и мягкий учебный автозапуск ===== */
function focusStore() {
  try { return state.win?.localStorage || globalThis.localStorage || null; } catch { return null; }
}

function focusTodayISO(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return year + "-" + month + "-" + day;
}

function readFocusSessionFromStore() {
  try {
    const raw = JSON.parse(focusStore()?.getItem?.(FOCUS_STATE_LS) || "null");
    if (!raw || typeof raw !== "object") return null;
    const totalMs = Math.max(0, Number(raw.totalMs) || 0);
    if (!totalMs) return null;
    return {
      id: String(raw.id || "focus-stored"),
      presetId: String(raw.presetId || "25_5"),
      workMin: clampFocusMinutes(raw.workMin),
      breakMin: clampFocusBreak(raw.breakMin),
      phase: raw.phase === "break" ? "break" : "work",
      startedAt: Number(raw.startedAt) || Date.now(),
      endsAt: Number(raw.endsAt) || Date.now(),
      totalMs,
      paused: raw.paused === true,
      pausedRemainingMs: Math.max(0, Number(raw.pausedRemainingMs) || 0),
      logged: raw.logged === true
    };
  } catch { return null; }
}

function writeFocusSession(session) {
  try {
    if (session) focusStore()?.setItem?.(FOCUS_STATE_LS, JSON.stringify(session));
    else focusStore()?.removeItem?.(FOCUS_STATE_LS);
  } catch { /* приватный режим */ }
}

function focusSnapshot() {
  return computeFocusSnapshot(state.focusSession);
}

function notifyFocus(snapshot = focusSnapshot()) {
  try {
    const Ctor = state.win?.CustomEvent || globalThis.CustomEvent;
    if (!Ctor || typeof state.win?.dispatchEvent !== "function") return;
    state.win.dispatchEvent(new Ctor(FOCUS_EVENT, { detail: snapshot }));
  } catch { /* событие необязательно */ }
}

function startFocusTicker() {
  if (state.focusTickTimer || !state.focusSession) return;
  if (focusSnapshot().finished) return;
  state.focusTickTimer = setInterval(tickFocus, 1000);
}

function stopFocusTicker() {
  if (!state.focusTickTimer) return;
  clearInterval(state.focusTickTimer);
  state.focusTickTimer = null;
}

function completeFocusPhase(session) {
  if (!session || session.logged) return;
  const next = { ...session, logged: true };
  if (next.phase === "work") writeFocusCompletion(next.workMin, focusTodayISO(), focusStore());
  state.focusSession = next;
  writeFocusSession(next);
  stopFocusTicker();
  releaseFocusWakeLock();
  if (state.focusSound && !focusQuietModeOn()) {
    try { sound()?.playFocusBell?.(); } catch { /* без звука */ }
  }
  paintFocus();
  notifyFocus(computeFocusSnapshot(next));
}

function tickFocus() {
  const session = state.focusSession;
  if (!session) { stopFocusTicker(); notifyFocus(); return; }
  const snapshot = computeFocusSnapshot(session);
  if (snapshot.finished && !session.logged) {
    completeFocusPhase(session);
    return;
  }
  if (snapshot.finished) stopFocusTicker();
  paintFocus();
  notifyFocus(snapshot);
}

function focusPreset(id = state.focusPresetId) {
  return FOCUS_PRESETS.find(preset => preset.id === id) || FOCUS_PRESETS[0];
}

function startFocusSession(presetId = state.focusPresetId) {
  const preset = focusPreset(presetId);
  const workMin = preset.id === "custom" ? clampFocusMinutes(state.focusCustomWork) : preset.workMin;
  const breakMin = preset.id === "custom" ? clampFocusBreak(state.focusCustomBreak) : preset.breakMin;
  state.focusPresetId = preset.id;
  state.focusSession = createFocusSession({ presetId: preset.id, workMin, breakMin, phase: "work" });
  writeFocusSession(state.focusSession);
  startFocusTicker();
  syncFocusWakeLock();
  paintFocus();
  notifyFocus();
}

function startFocusBreak() {
  const previous = state.focusSession;
  const preset = focusPreset(previous?.presetId || state.focusPresetId);
  const workMin = previous?.workMin || (preset.id === "custom" ? clampFocusMinutes(state.focusCustomWork) : preset.workMin);
  const breakMin = previous?.breakMin || (preset.id === "custom" ? clampFocusBreak(state.focusCustomBreak) : preset.breakMin);
  state.focusSession = createFocusSession({ presetId: previous?.presetId || preset.id, workMin, breakMin, phase: "break" });
  writeFocusSession(state.focusSession);
  startFocusTicker();
  syncFocusWakeLock();
  paintFocus();
  notifyFocus();
}

function pauseFocusSessionFromUi() {
  if (!state.focusSession || focusSnapshot().finished) return;
  state.focusSession = pauseFocusSession(state.focusSession);
  writeFocusSession(state.focusSession);
  /* v5.43 (AUDIT-W3): на паузе не перерисовываем SVG каждую секунду. */
  stopFocusTicker();
  releaseFocusWakeLock();
  paintFocus();
  notifyFocus();
}

function resumeFocusSessionFromUi() {
  if (!state.focusSession || !state.focusSession.paused) return;
  state.focusSession = resumeFocusSession(state.focusSession);
  writeFocusSession(state.focusSession);
  startFocusTicker();
  syncFocusWakeLock();
  paintFocus();
  notifyFocus();
}

function toggleFocusPause() {
  if (state.focusSession?.paused) resumeFocusSessionFromUi();
  else pauseFocusSessionFromUi();
}

function stopFocusSessionCalmly() {
  state.focusSession = null;
  writeFocusSession(null);
  stopFocusTicker();
  releaseFocusWakeLock();
  paintFocus();
  notifyFocus();
}

async function requestFocusWakeLock() {
  if (!state.focusWakeEnabled || state.focusWakeSentinel || !state.focusSession || focusSnapshot().finished) return;
  try {
    const lock = await state.win?.navigator?.wakeLock?.request?.("screen");
    if (lock) {
      state.focusWakeSentinel = lock;
      try { lock.addEventListener?.("release", () => { if (state.focusWakeSentinel === lock) state.focusWakeSentinel = null; }); } catch { /* ok */ }
    }
  } catch { /* браузер может не разрешить wake lock */ }
}

function releaseFocusWakeLock() {
  const sentinel = state.focusWakeSentinel;
  state.focusWakeSentinel = null;
  if (!sentinel) return;
  try { sentinel.release?.(); } catch { /* ok */ }
}

function syncFocusWakeLock() {
  const snapshot = focusSnapshot();
  if (!state.focusWakeEnabled || !state.focusSession || snapshot.finished || snapshot.paused) releaseFocusWakeLock();
  else requestFocusWakeLock();
}

function focusQuietModeOn() {
  try { return (state.win?.localStorage || globalThis.localStorage)?.getItem?.("hub_quiet_mode_v1") === "1"; }
  catch { return false; }
}

function focusModuleIdFromEvent(event) {
  const detail = event?.detail;
  if (typeof detail === "string") return detail;
  return String(detail?.id || detail?.moduleId || detail?.module || "");
}

function handleFocusModuleEnter(event) {
  const moduleId = focusModuleIdFromEvent(event);
  if (!moduleId) return;
  state.lastFocusModule = moduleId;
  const plan = resolveStudyAutoplayMix(state.focusAutoplay, {
    moduleId, lastMix: state.lastMixLayers, scenes: AMBIENT_SCENES,
    customMixes: readAmbientMixes(storage())
  });
  if (!plan || ambienceActuallyPlaying() || focusQuietModeOn()) return;
  try { applyMix(plan.mix?.layers || plan.mix || []); } catch { return; }
  state.focusAutoStarted = true;
  state.focusAutoManual = false;
}

function handleFocusModuleLeave() {
  state.lastFocusModule = "";
  if (!state.focusAutoStarted) return;
  if (state.focusAutoManual) { state.focusAutoStarted = false; return; }
  if (state.focusSession && focusSnapshot().active) return;
  state.focusAutoStarted = false;
  fadeAndClear(3);
}

function paintFocus() {
  const ui = state.focusUi;
  if (!ui) return;
  const session = state.focusSession;
  const snapshot = focusSnapshot();
  const preset = focusPreset(state.focusPresetId);
  const idleClock = (preset.id === "custom" ? clampFocusMinutes(state.focusCustomWork) : preset.workMin) * 60000;
  const finished = Boolean(session) && snapshot.finished;
  const phaseLabel = !session ? "Готов к фокусу" : snapshot.finished ? (snapshot.phase === "break" ? "Перерыв завершён" : "Сессия завершена") : snapshot.paused ? "На паузе" : snapshot.phase === "break" ? "Перерыв" : "Глубокий фокус";
  const svgPhase = !session ? "idle" : snapshot.finished ? (snapshot.phase === "break" ? "break" : "done_work") : snapshot.paused ? "paused" : snapshot.phase;
  ui.stage.dataset.phase = svgPhase;
  ui.crystalHost.replaceChildren(renderMonolithCrystalSvg(snapshot.progress, { phase: svgPhase, doc: state.doc || document }));
  ui.clock.textContent = session ? snapshot.clock : formatFocusClock(idleClock);
  ui.phase.textContent = phaseLabel;
  ui.phase.dataset.phase = svgPhase;
  for (const button of ui.presets) {
    const active = button.dataset.preset === state.focusPresetId;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
    button.disabled = Boolean(session && snapshot.active);
  }
  ui.custom.hidden = Boolean(session) || state.focusPresetId !== "custom";
  ui.customWork.textContent = String(clampFocusMinutes(state.focusCustomWork)) + " мин";
  ui.customBreak.textContent = String(clampFocusBreak(state.focusCustomBreak)) + " мин";
  ui.start.hidden = Boolean(session && snapshot.active);
  ui.start.textContent = finished ? "Новая сессия" : "Начать фокус";
  ui.pause.hidden = !session || finished;
  ui.pause.textContent = snapshot.paused ? "Продолжить" : "Пауза";
  ui.stop.hidden = !session || finished;
  ui.banner.hidden = !finished;
  ui.bannerTitle.textContent = snapshot.phase === "break" ? "Перерыв завершён" : "Фокус завершён";
  ui.bannerText.textContent = snapshot.phase === "break" ? "Можно вернуться к делу в своём темпе." : "Фокус завершён · +" + Math.max(0, Math.round(Number(session?.workMin) || 0)) + " мин";
  ui.breakButton.hidden = !finished || snapshot.phase !== "work";
  ui.soundToggle.checked = state.focusSound;
  ui.wakeToggle.checked = state.focusWakeEnabled;
  ui.autoplayBooks.checked = state.focusAutoplay.books;
  ui.autoplayRoadmap.checked = state.focusAutoplay.roadmap;
  ui.autoplayMix.value = state.focusAutoplay.mixId;
  const today = readTodayFocusStats(focusTodayISO(), focusStore());
  ui.stats.textContent = formatFocusTodaySummary(today);
}

function buildFocusPane() {
  const pane = node("section", { class: "ambience-pane focus-pane", "data-pane": "focus", "data-testid": "ambience-pane-focus" });
  pane.hidden = true;
  const intro = node("div", { class: "focus-intro" });
  intro.append(
    node("p", { class: "ambience-section-title", text: "РИТУАЛ ФОКУСА" }),
    node("h3", { class: "focus-title", text: "Кристалл Монолита" }),
    node("p", { class: "focus-subtitle", text: "Тихое время для одной задачи. Кристалл растёт вместе с вниманием, без давления и оценок." })
  );
  const stage = node("div", { class: "focus-crystal-stage", "data-testid": "focus-crystal-stage", "data-phase": "idle" });
  const crystalHost = node("div", { class: "focus-crystal-host" });
  const readout = node("div", { class: "focus-readout" });
  const clock = node("p", { class: "focus-clock", "data-testid": "focus-clock", "aria-label": "Осталось времени", text: "25:00" });
  const phase = node("p", { class: "focus-phase", "data-testid": "focus-phase", "aria-live": "polite", text: "Готов к фокусу" });
  readout.append(clock, phase);
  stage.append(crystalHost, readout);

  const presetBar = node("div", { class: "focus-presets", role: "group", "aria-label": "Длительность фокуса", "data-testid": "focus-presets" });
  const presetButtons = [];
  for (const item of FOCUS_PRESETS) {
    const button = node("button", { type: "button", class: "focus-preset", "data-preset": item.id, "data-testid": "focus-preset-" + item.id, "aria-pressed": "false", text: item.label });
    button.addEventListener("click", () => {
      if (state.focusSession && focusSnapshot().active) return;
      if (state.focusSession?.logged) {
        state.focusSession = null;
        writeFocusSession(null);
        releaseFocusWakeLock();
      }
      state.focusPresetId = item.id;
      paintFocus();
    });
    presetButtons.push(button);
    presetBar.append(button);
  }

  const custom = node("div", { class: "focus-custom", "data-testid": "focus-custom", hidden: true });
  const workStepper = node("div", { class: "focus-stepper", role: "group", "aria-label": "Своя длительность фокуса" });
  const workMinus = node("button", { type: "button", class: "focus-stepper-btn", "data-testid": "focus-custom-work-minus", "aria-label": "Меньше времени фокуса", text: "−" });
  const customWork = node("strong", { class: "focus-stepper-value", "data-testid": "focus-custom-work-value", text: "35 мин" });
  const workPlus = node("button", { type: "button", class: "focus-stepper-btn", "data-testid": "focus-custom-work-plus", "aria-label": "Больше времени фокуса", text: "+" });
  workMinus.addEventListener("click", () => { state.focusCustomWork = clampFocusMinutes(state.focusCustomWork - 5); paintFocus(); });
  workPlus.addEventListener("click", () => { state.focusCustomWork = clampFocusMinutes(state.focusCustomWork + 5); paintFocus(); });
  workStepper.append(node("span", { class: "focus-stepper-label", text: "Фокус" }), workMinus, customWork, workPlus);
  const breakStepper = node("div", { class: "focus-stepper", role: "group", "aria-label": "Своя длительность перерыва" });
  const breakMinus = node("button", { type: "button", class: "focus-stepper-btn", "data-testid": "focus-custom-break-minus", "aria-label": "Меньше времени перерыва", text: "−" });
  const customBreak = node("strong", { class: "focus-stepper-value", "data-testid": "focus-custom-break-value", text: "5 мин" });
  const breakPlus = node("button", { type: "button", class: "focus-stepper-btn", "data-testid": "focus-custom-break-plus", "aria-label": "Больше времени перерыва", text: "+" });
  breakMinus.addEventListener("click", () => { state.focusCustomBreak = clampFocusBreak(state.focusCustomBreak - 5); paintFocus(); });
  breakPlus.addEventListener("click", () => { state.focusCustomBreak = clampFocusBreak(state.focusCustomBreak + 5); paintFocus(); });
  breakStepper.append(node("span", { class: "focus-stepper-label", text: "Перерыв" }), breakMinus, customBreak, breakPlus);
  custom.append(workStepper, breakStepper);

  const actions = node("div", { class: "focus-actions" });
  const start = node("button", { type: "button", class: "focus-start", "data-testid": "focus-start", text: "Начать фокус" });
  const pause = node("button", { type: "button", class: "focus-pause", "data-testid": "focus-pause", text: "Пауза", hidden: true });
  const stop = node("button", { type: "button", class: "focus-stop", "data-testid": "focus-stop", text: "Закончить", hidden: true });
  start.addEventListener("click", () => startFocusSession());
  pause.addEventListener("click", toggleFocusPause);
  stop.addEventListener("click", stopFocusSessionCalmly);
  actions.append(start, pause, stop);

  const banner = node("section", { class: "focus-complete", "data-testid": "focus-complete", "aria-live": "polite", hidden: true });
  const bannerBody = node("div", { class: "focus-complete-copy" });
  const bannerTitle = node("strong", { class: "focus-complete-title", text: "Фокус завершён" });
  const bannerText = node("p", { class: "focus-complete-text", text: "" });
  bannerBody.append(bannerTitle, bannerText);
  const bannerActions = node("div", { class: "focus-complete-actions" });
  const breakButton = node("button", { type: "button", class: "focus-break-start", "data-testid": "focus-start-break", text: "Перерыв" });
  const againButton = node("button", { type: "button", class: "focus-again", "data-testid": "focus-again", text: "Ещё фокус" });
  breakButton.addEventListener("click", startFocusBreak);
  againButton.addEventListener("click", () => startFocusSession());
  bannerActions.append(breakButton, againButton);
  banner.append(bannerBody, bannerActions);

  const stats = node("p", { class: "focus-stats", "data-testid": "focus-stats", text: "Сегодня пока без фокус-сессий" });
  const comfort = node("div", { class: "focus-comfort" });
  const soundLabel = node("label", { class: "focus-toggle" });
  const soundToggle = node("input", { type: "checkbox", "data-testid": "focus-sound-toggle" });
  soundLabel.append(soundToggle, node("span", { text: "Мягкий звонок в конце" }));
  const wakeLabel = node("label", { class: "focus-toggle" });
  const wakeToggle = node("input", { type: "checkbox", "data-testid": "focus-wake-toggle" });
  wakeLabel.append(wakeToggle, node("span", { text: "Не гасить экран" }));
  soundToggle.checked = true;
  soundToggle.addEventListener("change", () => { state.focusSound = soundToggle.checked; });
  wakeToggle.addEventListener("change", () => { state.focusWakeEnabled = wakeToggle.checked; syncFocusWakeLock(); });
  comfort.append(soundLabel, wakeLabel);

  const autoplay = node("section", { class: "focus-autoplay", "data-testid": "focus-autoplay", "aria-label": "Учебный автозапуск атмосферы" });
  autoplay.append(
    node("p", { class: "ambience-section-title", text: "УЧЁБНЫЙ АВТОЗАПУСК" }),
    node("p", { class: "focus-autoplay-copy", text: "Атмосфера может мягко включиться, когда вы открываете книги или план." })
  );
  const autoplayBooksLabel = node("label", { class: "focus-toggle" });
  const autoplayBooks = node("input", { type: "checkbox", "data-testid": "focus-autoplay-books" });
  autoplayBooksLabel.append(autoplayBooks, node("span", { text: "Для книг EN и RU" }));
  const autoplayRoadmapLabel = node("label", { class: "focus-toggle" });
  const autoplayRoadmap = node("input", { type: "checkbox", "data-testid": "focus-autoplay-roadmap" });
  autoplayRoadmapLabel.append(autoplayRoadmap, node("span", { text: "Для плана" }));
  const autoplayMix = node("select", { class: "focus-autoplay-mix", "data-testid": "focus-autoplay-mix", "aria-label": "Микс для учебного автозапуска" });
  autoplayMix.append(node("option", { value: "last", text: "Последний микс" }));
  for (const scene of AMBIENT_SCENES) autoplayMix.append(node("option", { value: scene.id, text: scene.name }));
  for (const mix of readAmbientMixes(storage())) autoplayMix.append(node("option", { value: mix.id, text: "★ " + mix.name }));
  const saveAutoplay = () => {
    state.focusAutoplay = writeFocusAutoplay({
      books: autoplayBooks.checked, roadmap: autoplayRoadmap.checked, mixId: autoplayMix.value
    }, focusStore());
  };
  autoplayBooks.addEventListener("change", saveAutoplay);
  autoplayRoadmap.addEventListener("change", saveAutoplay);
  autoplayMix.addEventListener("change", saveAutoplay);
  autoplay.append(autoplayBooksLabel, autoplayRoadmapLabel, autoplayMix);

  pane.append(intro, stage, presetBar, custom, actions, banner, stats, comfort, autoplay);
  state.focusUi = {
    stage, crystalHost, clock, phase, presets: presetButtons, custom, customWork, customBreak,
    start, pause, stop, banner, bannerTitle, bannerText, breakButton, againButton,
    stats, soundToggle, wakeToggle, autoplayBooks, autoplayRoadmap, autoplayMix
  };
  return pane;
}

/* ---------- разметка листа ---------- */
function buildSheet() {
  if (state.built) return state.sheet;
  readNumbers();
  const initial = readStudioMix(storage());
  syncGainsFromLayers(initial);
  state.mix = ambientMixIds(initial);
  const sheet = node("div", { class: "ambience-sheet", id: "ambience-sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "ambience-title", "data-testid": "ambience-sheet" });
  sheet.hidden = true;

  const panel = node("div", { class: "ambience-panel" });
  const head = node("div", { class: "ambience-head" });
  const titleWrap = node("div", { class: "ambience-title-wrap" });
  const readout = node("p", { class: "ambience-live-readout", "data-testid": "ambience-live-readout", "aria-live": "polite", text: state.mix.length ? "Активный микс" : "Выберите звук" });
  titleWrap.append(node("p", { class: "ambience-kicker", text: "АТМОСФЕРА · ЗВУК" }), node("h2", { class: "ambience-title", id: "ambience-title", text: "Атмосфера" }), readout);
  const mixChip = node("button", { type: "button", class: "ambience-mix-chip", "data-testid": "ambience-mix-chip", "aria-label": "Открыть активный микс", "aria-expanded": "false", text: "Микс: " + state.mix.length + "/" + AMBIENT_MAX_ACTIVE });
  mixChip.addEventListener("click", () => { state.mixOpen = !state.mixOpen; mixChip.setAttribute("aria-expanded", String(state.mixOpen)); paintNowPlaying(); });
  const close = node("button", { type: "button", class: "ambience-close", "aria-label": "Закрыть микшер", text: "✕" });
  close.addEventListener("click", () => closeSheet());
  head.append(titleWrap, mixChip, close);

  const transport = node("div", { class: "ambience-transport ambience-dock-transport", "data-testid": "ambience-transport", "aria-label": "Транспорт атмосферы" });
  const play = node("button", { type: "button", class: "ambience-play", "aria-label": "Играть или пауза", "data-testid": "ambience-play" });
  play.addEventListener("click", () => {
    if (state.mix.length && !state.paused) {
      try { ambient()?.pause?.(); } catch { /* ok */ }
      state.paused = true;
      paintMix();
      return;
    }
    if (state.mix.length && state.paused) {
      try { ambient()?.resume?.(); ambient()?.cancelFade?.(); } catch { /* ok */ }
      state.paused = false;
      paintMix();
      return;
    }
    const plan = resolveAmbientPlayMix({ mix: layersFromMix(), lastMix: state.lastMixLayers });
    applyMix(plan.mix);
  });
  const volume = node("input", { type: "range", min: "0", max: "100", value: String(Math.round(state.volume * 100)), class: "ambience-volume", "aria-label": "Общая громкость микса", "data-testid": "ambience-volume" });
  volume.addEventListener("input", () => {
    state.volume = clampLayerGain(Number(volume.value) / 100);
    persist(VOLUME_KEY, state.volume);
    try { ambient()?.setVolume?.(state.volume); } catch { /* ok */ }
  });
  const duck = node("label", { class: "ambience-duck" });
  const duckInput = node("input", { type: "checkbox", "data-testid": "ambience-duck" });
  duckInput.checked = state.duck;
  duckInput.addEventListener("change", () => {
    state.duck = duckInput.checked; persist(DUCK_KEY, state.duck);
    /* v5.43 (AUDIT-W3): приглушение применяется сразу, без перезапуска микса. */
    if (state.duck) applyAmbientDuck();
    else { try { state.ambient?.setDuckMultiplier?.(playback?.isRecording?.() ? 0 : 1); } catch { /* движок недоступен */ } }
  });
  duck.append(duckInput, node("span", { text: "Приглушать под аудиокнигу" }));

  /* Фиксированный нижний транспорт: Таймер · play/pause · Громкость. */
  const timerBtn = node("button", { type: "button", class: "ambience-dock-btn", "data-testid": "ambience-timer", "aria-expanded": "false", text: "Таймер" });
  const volumeBtn = node("button", { type: "button", class: "ambience-dock-btn", "data-testid": "ambience-volume-btn", "aria-expanded": "false", text: "Громкость" });
  const timerPop = node("div", { class: "ambience-transport-pop ambience-sleep", "data-testid": "ambience-timer-pop", "aria-label": "Таймер сна" });
  timerPop.hidden = true;
  const sleepCountdown = node("span", { class: "ambience-sleep-countdown", "data-testid": "ambience-sleep-countdown", "aria-live": "polite", text: "" });
  const pills = node("div", { class: "ambience-sleep-pills", role: "group", "aria-label": "Таймер сна" });
  for (const minutes of [0, 15, 30, 45, 60]) {
    const pill = node("button", {
      type: "button", class: "ambience-sleep-pill", "aria-pressed": "false",
      "data-minutes": String(minutes), "data-testid": "ambience-sleep-" + minutes,
      text: minutes ? minutes + " м" : "Выкл"
    });
    pill.addEventListener("click", () => setSleepTimer(minutes));
    pills.append(pill);
  }
  const reset = node("button", { type: "button", class: "ambience-reset", "data-testid": "ambience-reset", "aria-label": "Очистить активный микс", text: "Очистить" });
  reset.addEventListener("click", () => {
    state.layerGain = {}; persist(LAYER_GAIN_KEY, state.layerGain);
    setSleepTimer(0);
    try { ambient()?.clear?.(); } catch { /* ok */ }
    applyMix([]);
    stopFx();
  });
  timerPop.append(node("span", { class: "ambience-sleep-label", text: "Таймер сна" }), pills, sleepCountdown, reset);
  const volumePop = node("div", { class: "ambience-transport-pop ambience-volume-pop", "data-testid": "ambience-volume-pop" });
  volumePop.hidden = true;
  volumePop.append(node("span", { class: "ambience-sleep-label", text: "Общая громкость" }), volume);
  timerBtn.addEventListener("click", () => {
    timerPop.hidden = !timerPop.hidden;
    volumePop.hidden = true;
    timerBtn.setAttribute("aria-expanded", String(!timerPop.hidden));
    volumeBtn.setAttribute("aria-expanded", "false");
  });
  volumeBtn.addEventListener("click", () => {
    volumePop.hidden = !volumePop.hidden;
    timerPop.hidden = true;
    volumeBtn.setAttribute("aria-expanded", String(!volumePop.hidden));
    timerBtn.setAttribute("aria-expanded", "false");
  });
  transport.append(timerPop, volumePop, timerBtn, play, volumeBtn);

  const scenes = node("div", { class: "ambience-scenes", "aria-label": "Готовые сцены" });
  const sceneTitle = node("p", { class: "ambience-section-title", text: "Готовые сцены" });
  const sceneRow = node("div", { class: "ambience-scene-row", "data-testid": "ambience-scenes" });
  const sceneSelect = node("select", { class: "ambience-scenes-select", "data-testid": "ambience-scenes-select", "aria-label": "Готовые сцены" });
  sceneSelect.append(node("option", { value: "", text: "Выберите сцену…" }));
  for (const scene of AMBIENT_SCENES) sceneSelect.append(node("option", { value: scene.id, text: scene.name }));
  sceneSelect.addEventListener("change", () => {
    const scene = AMBIENT_SCENES.find(item => item.id === sceneSelect.value);
    if (!scene) return;
    state.lastMixLayers = layersFromMix();
    state.sceneId = scene.id; state.customId = "";
    applyMix(scene.layers);
    if (state.ui?.saveHint) state.ui.saveHint.textContent = "Сцена: " + scene.name;
    paintMix(); paintPresets();
  });
  sceneRow.append(sceneSelect);
  scenes.append(sceneTitle, sceneRow);

  const scenePanel = node("div", { class: "ambience-scene-cards", "data-testid": "ambience-scene-panel" });
  scenePanel.hidden = true;
  const binauralNote = node("p", { class: "ambience-binaural-note", "data-testid": "ambience-binaural-note", text: "Бинауральные ритмы работают в стереонаушниках." });
  binauralNote.hidden = state.category !== "binaural";

  const findRow = node("div", { class: "ambience-find" });
  const count = node("p", { class: "ambience-count", "aria-live": "polite", text: state.mix.length + " / " + AMBIENT_MAX_ACTIVE });
  findRow.append(node("p", { class: "ambience-section-title", text: AMBIENT_CHANNELS.length + " каналов · " + AMBIENT_CATEGORIES.length + " категорий" }), count);

  const categoryTabs = node("div", { class: "ambience-tabs ambience-category-tabs", role: "tablist", "aria-label": "Категории атмосферы", "data-testid": "ambience-category-tabs" });
  const categoryButtons = [];
  const filters = [
    { id: "fav", name: "Избранное", glyph: "cat_fav" },
    { id: "scenes", name: "Сцены", glyph: "cat_scenes" },
    ...AMBIENT_CATEGORIES.map(category => ({ id: category.id, name: category.name, glyph: `cat_${category.id}` }))
  ];
  const categoryGlyph = { fav: "cat_fav", scenes: "cat_scenes", water: "cat_water", nature: "cat_nature", cozy: "cat_cozy", city: "cat_city", focus: "cat_focus", exotic: "cat_exotic", binaural: "cat_binaural" };
  state.favorites = readFavorites();
  for (const filter of filters) {
    const tab = node("button", {
      type: "button", class: "ambience-tab ambience-category-tab", role: "tab",
      "aria-selected": String(filter.id === state.category), "data-category": filter.id,
      "aria-label": filter.name, title: filter.name,
      "data-testid": "ambience-category-" + filter.id
    });
    const icon = glyph(filter.glyph || categoryGlyph[filter.id] || "mixer", { size: 18, duotone: true });
    if (icon) tab.append(icon);
    tab.append(node("span", { class: "ambience-sr-only", text: filter.name }));
    tab.addEventListener("click", () => {
      state.category = filter.id;
      paintCategory();
    });
    categoryButtons.push(tab);
    categoryTabs.append(tab);
  }
  const categoryCaption = node("p", { class: "ambience-category-caption", "data-testid": "ambience-category-caption", "aria-live": "polite" });
  const grid = node("div", { class: "ambience-grid ambience-channel-grid", "data-testid": "ambience-grid" });
  for (const channel of AMBIENT_CHANNELS) grid.append(buildLayerCard(channel));

  const presets = node("div", { class: "ambience-presets", "data-testid": "ambience-presets" });
  const saveRow = node("div", { class: "ambience-save" });
  const nameInput = node("input", { type: "text", class: "ambience-save-input", placeholder: "Название микса", maxlength: "40", "aria-label": "Название микса", "data-testid": "ambience-save-name" });
  const saveBtn = node("button", { type: "button", class: "ambience-save-btn", "data-testid": "ambience-save", text: "+ Сохранить микс" });
  const saveHint = node("p", { class: "ambience-save-hint", text: "" });
  saveBtn.addEventListener("click", () => {
    const name = nameInput.value.trim() || "Мой микс " + (readAmbientMixes(storage()).length + 1);
    saveHint.textContent = saveMix(name) ? "Сохранено: " + name : "Добавьте хотя бы один звук в микс.";
    if (saveHint.textContent.startsWith("Сохранено")) nameInput.value = "";
  });
  saveRow.append(nameInput, saveBtn);

  const nowPlaying = node("section", { class: "ambience-now-playing", id: "ambience-active-dock", "data-testid": "ambience-active-dock", "aria-label": "Сейчас звучит · активный микс" });
  nowPlaying.hidden = true;
  const music = buildMusicControl({ doc: document, getEngine: () => state.win?.earApp?.sound || state.sound, variant: "sheet", testPrefix: "ambience-music" });
  const tabs = node("div", { class: "ambience-top-tabs", role: "tablist", "aria-label": "Атмосфера, фокус или музыка темы", "data-testid": "ambience-top-tabs" });
  const atmosphereTab = node("button", { type: "button", class: "ambience-top-tab is-active", role: "tab", "aria-selected": "true", "data-pane": "atmosphere", "data-testid": "ambience-tab-atmosphere", text: "Атмосфера" });
  const focusTab = node("button", { type: "button", class: "ambience-top-tab", role: "tab", "aria-selected": "false", "data-pane": "focus", "data-testid": "ambience-tab-focus", text: "Фокус" });
  const musicTab = node("button", { type: "button", class: "ambience-top-tab", role: "tab", "aria-selected": "false", "data-pane": "music", "data-testid": "ambience-tab-music", text: "Музыка темы" });
  const atmospherePane = node("section", { class: "ambience-pane", "data-pane": "atmosphere", "data-testid": "ambience-pane-atmosphere" });
  const focusPane = buildFocusPane();
  focusPane.hidden = true;
  const musicPane = node("section", { class: "ambience-pane", "data-pane": "music", "data-testid": "ambience-pane-music" });
  musicPane.hidden = true;
  /* v5.45 (TASK 4): подпись трека всегда читает живую тему — при открытии листа,
     при переключении на «Музыку темы», по MutationObserver и по ear:settingschange.
     Раньше локальная переменная themeSlug перекрывала функцию и метка застревала. */
  const musicTrack = node("p", { class: "ambience-music-track", "data-testid": "ambience-music-track", text: "Тема · " + themeDisplayName(themeSlug()) });
  const syncMusicTrack = () => {
    try { musicTrack.textContent = "Тема · " + themeDisplayName(themeSlug()); } catch { /* тема недоступна */ }
  };
  if (typeof MutationObserver === "function") new MutationObserver(syncMusicTrack).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-mode"] });
  try { document.addEventListener("ear:settingschange", syncMusicTrack); } catch { /* слушатель необязателен */ }
  musicPane.append(musicTrack, music.node, duck);
  const setPane = pane => {
    const nextPane = pane === "focus" || pane === "music" ? pane : "atmosphere";
    const isAtmosphere = nextPane === "atmosphere";
    const isFocus = nextPane === "focus";
    const isMusic = nextPane === "music";
    atmospherePane.hidden = !isAtmosphere;
    focusPane.hidden = !isFocus;
    musicPane.hidden = !isMusic;
    atmosphereTab.classList.toggle("is-active", isAtmosphere);
    focusTab.classList.toggle("is-active", isFocus);
    musicTab.classList.toggle("is-active", isMusic);
    atmosphereTab.setAttribute("aria-selected", String(isAtmosphere));
    focusTab.setAttribute("aria-selected", String(isFocus));
    musicTab.setAttribute("aria-selected", String(isMusic));
    state.focusTab = nextPane;
    if (isFocus) paintFocus();
    if (isMusic) syncMusicTrack();
    try { music.sync(); } catch { /* движок ещё не готов */ }
  };
  atmosphereTab.addEventListener("click", () => setPane("atmosphere"));
  focusTab.addEventListener("click", () => setPane("focus"));
  musicTab.addEventListener("click", () => setPane("music"));
  tabs.append(atmosphereTab, focusTab, musicTab);
  const presetArea = node("div", { class: "ambience-preset-area" }, presets, saveRow, saveHint);
  atmospherePane.append(findRow, categoryTabs, categoryCaption, binauralNote, nowPlaying, scenePanel, grid, presetArea, transport);
  panel.append(head, tabs, atmospherePane, focusPane, musicPane);
  sheet.append(panel);
  sheet.addEventListener("click", event => { if (event.target === sheet) closeSheet(); });
  document.body.append(sheet);

  state.sheet = sheet;
  state.ui = { play, volume, duckInput, sleepPills: pills, sleepCountdown, grid, presets, saveHint, panel, nowPlaying, count, categoryTabs, categoryCaption, categoryButtons, readout, mixChip, scenePanel, timerPop, volumePop, binauralNote, setPane };
  state.built = true;
  paintPresets();
  paintCategory();
  paintMix();
  paintSleep();
  paintFocus();
  return sheet;
}

const V524_LOCAL_GLYPHS = new Set(["stream", "rain_roof", "underwater", "frogs_pond", "summer_meadow", "page_turns", "boiling_kettle", "harbor_seagulls", "city_tram", "white_velvet", "binaural_focus", "distant_thunder", "creek_stones", "bamboo_forest", "spaceship_hum", "cave_drops", "desert_wind", "bin_sleep", "bin_rest", "bin_breath", "bin_create", "bin_calm", "bin_alpha", "bin_clarity", "bin_focus", "cat_fav", "cat_scenes", "cat_water", "cat_nature", "cat_cozy", "cat_city", "cat_focus", "cat_exotic", "cat_binaural"]);
function channelGlyph(channel, size = 26) {
  const name = channel.icon || channel.id;
  if (V524_LOCAL_GLYPHS.has(name)) return glyph(name, { size, duotone: true });
  if (hasUiIcon(name)) return createHubIcon(name, size);
  const catGlyph = { water: "water", nature: "forest", cozy: "fire", city: "road", focus: "mixer", exotic: "distant_thunder" };
  return glyph(name, { size, duotone: true }) || glyph(catGlyph[channel.category] || "mixer", { size, duotone: true });
}

function buildLayerCard(channel) {
  const active = state.mix.includes(channel.id);
  const favorite = state.favorites.includes(channel.id);
  const card = node("div", { class: "ambience-card" + (active ? " is-active" : ""), "data-layer": channel.id, "data-category": channel.category, "data-favorite": String(favorite), "data-testid": "ambience-layer-" + channel.id });
  const button = node("button", { type: "button", class: "ambience-layer-btn", "aria-pressed": String(active), "aria-label": channel.name, title: channel.name });
  const medallion = node("span", { class: "ambience-medallion" });
  medallion.append(channelGlyph(channel, 24));
  if (channel.beatHz) medallion.append(node("span", { class: "ambience-hz", "aria-hidden": "true", text: String(channel.beatHz) + " Гц" }));
  button.append(medallion);
  button.addEventListener("click", () => {
    state.lastMixLayers = layersFromMix();
    const before = state.mix.length;
    const next = toggleAmbientChannel(layersFromMix(), channel.id);
    if (!state.mix.includes(channel.id) && next.length === before) {
      if (state.ui?.saveHint) state.ui.saveHint.textContent = "В миксе уже " + AMBIENT_MAX_ACTIVE + " каналов — сначала уберите один.";
      return;
    }
    if (!state.mix.includes(channel.id)) markLayerLoading(channel.id);
    state.sceneId = ""; state.customId = "";
    applyMix(next);
    showAdjust(channel, Math.round((state.layerGain[channel.id] ?? 1) * 100));
  });
  const slot = node("div", { class: "ambience-card-slot" });
  const name = node("span", { class: "ambience-layer-name", text: channel.name });
  const slider = node("input", {
    type: "range", min: "0", max: "100",
    value: String(Math.round((state.layerGain[channel.id] ?? 1) * 100)),
    class: "ambience-layer-slider", "aria-label": "Громкость: " + channel.name,
    "data-testid": "ambience-slider-" + channel.id
  });
  slider.tabIndex = active ? 0 : -1;
  slider.setAttribute("aria-hidden", String(!active));
  slider.addEventListener("input", () => {
    const value = clampLayerGain(Number(slider.value) / 100);
    state.layerGain[channel.id] = value;
    const rows = setAmbientChannelGain(layersFromMix(), channel.id, value);
    writeStudioMix(storage(), rows);
    scheduleLayerGainPersist();
    try { ambient()?.setLayerGain?.(channel.id, value); } catch { /* ok */ }
    showAdjust(channel, Math.round(value * 100));
    const nowSlider = state.ui?.nowPlaying?.querySelector('[data-layer="' + channel.id + '"] .ambience-now-slider');
    if (nowSlider && nowSlider !== slider) nowSlider.value = slider.value;
  });
  const sliderWrap = node("div", { class: "ambience-slider-wrap" });
  sliderWrap.append(slider);
  slot.append(name, sliderWrap);
  const favButton = node("button", { type: "button", class: "ambience-card-fav", "aria-label": "В избранное: " + channel.name, "aria-pressed": String(favorite), "data-testid": "ambience-fav-" + channel.id });
  const favIcon = createUiIcon("star", 14); if (favIcon) favButton.append(favIcon);
  favButton.addEventListener("click", event => {
    event.stopPropagation();
    writeFavorites(toggleAmbientFavorite(state.favorites, channel.id));
    card.dataset.favorite = String(state.favorites.includes(channel.id));
    favButton.setAttribute("aria-pressed", String(state.favorites.includes(channel.id)));
    paintCategory();
    paintNowPlaying();
  });
  card.append(button, slot, favButton);
  return card;
}

function showAdjust(channel, percent) {
  const label = state.ui?.readout;
  if (label && channel) label.textContent = (channel.short || channel.name) + " · " + Math.round(Number(percent) || 0) + "%";
}

/* v4.8: тонкий индикатор загрузки .m4a — только класс на конкретной плитке. */
function markLayerLoading(id) {
  const card = state.ui?.grid?.querySelector('[data-layer="' + id + '"]');
  if (!card) return;
  card.dataset.loading = "true";
  setTimeout(() => { if (card.isConnected) delete card.dataset.loading; }, 1600);
}

let layerGainTimer = null;
function scheduleLayerGainPersist() {
  if (layerGainTimer) clearTimeout(layerGainTimer);
  layerGainTimer = setTimeout(() => { layerGainTimer = null; persist(LAYER_GAIN_KEY, state.layerGain); }, 200);
}

function paintCategoryMarkers() {
  if (!state.ui) return;
  const activeCategories = new Set();
  for (const id of state.mix || []) {
    const category = AMBIENT_CHANNEL_BY_ID[id]?.category;
    if (category) activeCategories.add(category);
  }
  for (const tab of state.ui.categoryButtons || []) {
    tab.classList.toggle("has-active", activeCategories.has(tab.dataset.category));
  }
  if (state.ui.mixChip) state.ui.mixChip.classList.toggle("has-mix", (state.mix || []).length > 0);
}

function paintCategory() {
  if (!state.ui) return;
  const active = state.category || "fav";
  const scenes = active === "scenes";
  if (state.ui.binauralNote) state.ui.binauralNote.hidden = active !== "binaural";
  if (state.ui.scenePanel) state.ui.scenePanel.hidden = !scenes;
  if (state.ui.grid) state.ui.grid.hidden = scenes;
  for (const card of state.ui.grid?.children || []) {
    const id = card.dataset.layer;
    const category = card.dataset.category;
    const favorite = state.favorites.includes(id);
    card.hidden = scenes || (active === "fav" ? !favorite : active !== "fav" && category !== active);
  }
  for (const tab of state.ui.categoryButtons || []) {
    const selected = tab.dataset.category === active;
    tab.setAttribute("aria-selected", String(selected));
    tab.classList.toggle("is-active", selected);
  }
  if (state.ui.categoryCaption) {
    const category = AMBIENT_CATEGORIES.find(item => item.id === active);
    const title = category?.name || (active === "fav" ? "Избранное" : active === "scenes" ? "Сцены" : "Атмосфера");
    const total = active === "fav"
      ? state.favorites.length
      : active === "scenes"
        ? AMBIENT_SCENES.length + readAmbientMixes(storage()).length
        : AMBIENT_CHANNELS.filter(channel => channel.category === active).length;
    state.ui.categoryCaption.textContent = `${title} · ${total}`;
  }
  paintCategoryMarkers();
  if (scenes) paintScenes();
}

function paintScenes() {
  const host = state.ui?.scenePanel;
  if (!host) return;
  host.replaceChildren();
  for (const scene of AMBIENT_SCENES) {
    const card = node("button", { type: "button", class: "ambience-scene-card", "data-testid": "ambience-scene-" + scene.id });
    card.append(node("strong", { text: scene.name }), node("small", { text: scene.layers.map(row => AMBIENT_CHANNEL_BY_ID[row.id]?.name).filter(Boolean).slice(0, 3).join(" · ") }));
    card.addEventListener("click", () => {
      state.lastMixLayers = layersFromMix();
      state.sceneId = scene.id; state.customId = "";
      applyMix(scene.layers);
      if (state.ui?.saveHint) state.ui.saveHint.textContent = "Сцена: " + scene.name;
      paintMix(); paintPresets();
    });
    host.append(card);
  }
  for (const mix of readAmbientMixes(storage())) {
    const card = node("button", { type: "button", class: "ambience-scene-card is-custom", "data-testid": "ambience-scene-mix-" + mix.id });
    card.append(node("strong", { text: mix.name }), node("small", { text: mix.layers.map(row => AMBIENT_CHANNEL_BY_ID[row.id]?.name).filter(Boolean).slice(0, 3).join(" · ") }));
    card.addEventListener("click", () => {
      state.lastMixLayers = layersFromMix();
      state.sceneId = ""; state.customId = mix.id;
      applyMix(mix.layers);
      if (state.ui?.saveHint) state.ui.saveHint.textContent = "Микс: " + mix.name;
      paintMix();
    });
    host.append(card);
  }
}

function paintMix() {
  if (!state.ui) return;
  const { play, grid } = state.ui;
  const icon = createUiIcon(state.mix.length && !state.paused ? "pause" : "play", 20);
  if (icon) play.replaceChildren(icon);
  play.setAttribute("aria-pressed", String(state.mix.length > 0 && !state.paused));
  play.setAttribute("aria-label", state.mix.length && !state.paused ? "Пауза" : "Играть");
  for (const card of grid.children) {
    const id = card.dataset.layer;
    const active = state.mix.includes(id);
    card.classList.toggle("is-active", active);
    const button = card.querySelector(".ambience-layer-btn");
    button?.setAttribute("aria-pressed", String(active));
    const slider = card.querySelector(".ambience-layer-slider");
    if (slider) {
      slider.tabIndex = active ? 0 : -1;
      slider.setAttribute("aria-hidden", String(!active));
      if (active) slider.value = String(Math.round((state.layerGain[id] ?? 1) * 100));
    }
  }
  const counter = state.sheet?.querySelector(".ambience-count");
  if (counter) counter.textContent = state.mix.length + " / " + AMBIENT_MAX_ACTIVE;
  if (state.ui.mixChip) state.ui.mixChip.textContent = "Микс: " + state.mix.length + "/" + AMBIENT_MAX_ACTIVE;
  paintCategoryMarkers();
  for (const scene of AMBIENT_SCENES) {
    const button = state.sheet?.querySelector('[data-scene="' + scene.id + '"]');
    if (button) button.classList.toggle("is-active", state.sceneId === scene.id);
  }
  paintNowPlaying();
  syncAtmosphereMediaSession();
}

/* v5.31: системные кнопки/локскрин управляют ровно текущей Атмосферой. */
function syncAtmosphereMediaSession() {
  const engine = sound();
  if (typeof engine?.setAtmosphereMediaSession !== "function") return;
  const active = state.mix.length > 0 && !state.paused;
  try {
    engine.setAtmosphereMediaSession({
      active,
      label: active ? ambientSnapshotLabel(layersFromMix()) : "Атмосфера",
      play: () => {
        if (!state.paused && state.mix.length) return true;
        if (state.paused) return resumeAmbience();
        return false;
      },
      pause: () => pauseAmbience(),
      stop: () => pauseAmbience()
    });
  } catch { /* системная сессия необязательна */ }
}

/* v5.0: стеклянная полоса «Сейчас звучит» — все активные слои. */
function paintNowPlaying() {
  const host = state.ui?.nowPlaying;
  if (!host) return;
  host.replaceChildren();
  host.hidden = !state.mixOpen || state.mix.length === 0;
  host.classList.toggle("is-open", state.mixOpen && state.mix.length > 0);
  if (!state.mix.length) return;
  host.dataset.count = String(state.mix.length);
  const sheetHead = node("div", { class: "ambience-mix-head" });
  sheetHead.append(node("strong", { class: "ambience-now-title", text: "Активный микс · " + state.mix.length + "/" + AMBIENT_MAX_ACTIVE }));
  const sheetClose = node("button", { type: "button", class: "ambience-mix-close", "aria-label": "Закрыть активный микс", text: "Готово" });
  sheetClose.addEventListener("click", () => { state.mixOpen = false; if (state.ui?.mixChip) state.ui.mixChip.setAttribute("aria-expanded", "false"); paintNowPlaying(); });
  sheetHead.append(sheetClose);
  host.append(sheetHead, node("span", { class: "ambience-now-hint", text: "Полные названия и громкость каждого канала" }));
  for (const id of state.mix) {
    const channel = AMBIENT_CHANNEL_BY_ID[id];
    if (!channel) continue;
    const row = node("div", { class: "ambience-now-layer", "data-layer": id });
    const top = node("div", { class: "ambience-now-top" });
    const icon = channelGlyph(channel, 18);
    if (icon) top.append(icon);
    top.append(node("span", { class: "ambience-now-name", text: channel.name }));
    const slider = node("input", {
      type: "range", min: "0", max: "100",
      value: String(Math.round((state.layerGain[id] ?? 1) * 100)),
      class: "ambience-now-slider", "aria-label": "Громкость: " + channel.name,
      "data-testid": "ambience-now-slider-" + id
    });
    slider.addEventListener("input", () => {
      const value = clampLayerGain(Number(slider.value) / 100);
      state.layerGain[id] = value;
      writeStudioMix(storage(), layersFromMix());
      scheduleLayerGainPersist();
      try { ambient()?.setLayerGain?.(id, value); } catch { /* ok */ }
      const cardSlider = state.ui?.grid?.querySelector('[data-layer="' + id + '"] .ambience-layer-slider');
      if (cardSlider && cardSlider !== slider) cardSlider.value = slider.value;
    });
    const fav = node("button", { type: "button", class: "ambience-now-fav", "aria-label": "В избранное: " + channel.name, "aria-pressed": String(state.favorites.includes(id)) });
    const star = createUiIcon("star", 16); if (star) fav.append(star);
    fav.addEventListener("click", () => {
      writeFavorites(toggleAmbientFavorite(state.favorites, id));
      paintCategory(); paintNowPlaying();
    });
    const remove = node("button", { type: "button", class: "ambience-now-remove", "aria-label": "Убрать слой: " + channel.name, text: "×" });
    remove.addEventListener("click", () => { state.lastMixLayers = layersFromMix(); state.sceneId = ""; state.customId = ""; applyMix(toggleAmbientChannel(layersFromMix(), id)); });
    top.append(fav, remove);
    row.append(top, slider);
    host.append(row);
  }
  const actions = node("div", { class: "ambience-mix-actions" });
  const save = node("button", { type: "button", class: "ambience-save-btn", "data-testid": "ambience-mix-save", text: "Сохранить микс" });
  save.addEventListener("click", () => {
    const name = "Мой микс " + (readAmbientMixes(storage()).length + 1);
    saveMix(name);
    paintScenes();
  });
  const clear = node("button", { type: "button", class: "ambience-reset", "data-testid": "ambience-mix-clear", text: "Очистить" });
  clear.addEventListener("click", () => { state.mixOpen = false; applyMix([]); stopFx(); });
  actions.append(save, clear);
  host.append(actions);
}

function paintPresets() {
  if (!state.ui) return;
  const { presets, saveHint } = state.ui;
  presets.replaceChildren();
  const custom = readAmbientMixes(storage());
  const select = node("select", { class: "ambience-preset-select", "data-testid": "ambience-preset-select", "aria-label": "Готовый микс или мой микс" });
  select.append(node("option", { value: "", text: "Готовый микс (" + AMBIENT_SCENES.length + ") + мои миксы…" }));
  for (const scene of AMBIENT_SCENES) select.append(node("option", { value: "scene:" + scene.id, text: scene.name }));
  for (const mix of custom) select.append(node("option", { value: "mix:" + mix.id, text: "★ " + mix.name }));
  select.addEventListener("change", () => {
    const value = select.value;
    if (!value) return;
    state.lastMixLayers = layersFromMix();
    if (value.startsWith("scene:")) {
      const scene = AMBIENT_SCENES.find(item => item.id === value.slice(6));
      if (!scene) return;
      state.sceneId = scene.id; state.customId = "";
      applyMix(scene.layers);
      saveHint.textContent = "Сцена: " + scene.name;
    } else if (value.startsWith("mix:")) {
      const mix = custom.find(item => item.id === value.slice(4));
      if (!mix) return;
      state.sceneId = ""; state.customId = mix.id;
      applyMix(mix.layers);
      saveHint.textContent = "Микс: " + mix.name;
    }
    paintPresets();
    select.value = "";
  });
  presets.append(select);
  if (custom.length) {
    const del = node("button", { type: "button", class: "ambience-preset-del", "data-testid": "ambience-preset-delete", text: "Удалить мой микс" });
    del.addEventListener("click", () => {
      const mix = custom.find(item => item.id === state.customId) || custom[0];
      if (!mix) return;
      deleteAmbientMix(storage(), mix.id);
      if (state.customId === mix.id) state.customId = "";
      saveHint.textContent = "Удалён микс: " + mix.name;
      paintPresets();
    });
    presets.append(del);
  }
  paintScenes();
}

function paintSleep() {
  if (!state.ui) return;
  const now = Date.now();
  const plan = state.sleepMinutes ? ambientSleepPlan(state.sleepMinutes, state.sleepStartedAt, now) : null;
  for (const pill of state.ui.sleepPills?.children || []) {
    const active = Boolean(plan && Number(pill.dataset.minutes) === plan.minutes);
    pill.classList.toggle("is-active", active);
    pill.setAttribute("aria-pressed", String(active));
  }
  const countdown = state.ui.sleepCountdown;
  if (!countdown) return;
  countdown.hidden = !plan;
  if (!plan) countdown.textContent = "";
  else if (state.sleepFading) countdown.textContent = "Затухание · " + sleepCountdownLabel(plan.remainingMs);
  else countdown.textContent = "Осталось " + sleepCountdownLabel(plan.remainingMs);
}

function markSleepTimer(on) {
  try { if (on) document.documentElement.dataset.sleepTimer = "on"; else delete document.documentElement.dataset.sleepTimer; } catch { /* нет DOM */ }
}

function clearSleepTimers() {
  if (state.sleepTimer) { clearTimeout(state.sleepTimer); state.sleepTimer = null; }
  if (state.sleepFadeTimer) { clearTimeout(state.sleepFadeTimer); state.sleepFadeTimer = null; }
  if (state.sleepTickTimer) { clearInterval(state.sleepTickTimer); state.sleepTickTimer = null; }
}

function fireSleepTimer() {
  clearSleepTimers();
  try { ambient()?.pause?.(); } catch { /* ok */ }
  state.paused = true; state.sleepFading = false;
  state.sleepTimer = null; state.sleepDeadline = 0; state.sleepMinutes = 0; state.sleepStartedAt = 0;
  markSleepTimer(false);
  paintMix();
  paintSleep();
}

/* v5.22: финальные 15 секунд — master-gain fade, затем пауза; микс остаётся выбранным. */
function startSleepFade() {
  state.sleepFadeTimer = null;
  if (!state.sleepMinutes || !state.mix.length || state.paused) return;
  state.sleepFading = true;
  try { ambient()?.fadeMaster?.(AMBIENT_SLEEP_FADE_SECONDS); } catch { /* ok */ }
  paintSleep();
}

/* v5.6: таймер сна считается по дедлайну, а не по одному setTimeout. */
function armSleepTimer() {
  if (state.sleepTimer) { clearTimeout(state.sleepTimer); state.sleepTimer = null; }
  if (state.sleepFadeTimer) { clearTimeout(state.sleepFadeTimer); state.sleepFadeTimer = null; }
  if (state.sleepTickTimer) { clearInterval(state.sleepTickTimer); state.sleepTickTimer = null; }
  if (!state.sleepDeadline) return;
  const now = Date.now();
  const plan = ambientSleepPlan(state.sleepMinutes, state.sleepStartedAt, now);
  const fadeDelay = plan.fadeAt - now;
  if (plan.fading) startSleepFade();
  else if (fadeDelay > 0) state.sleepFadeTimer = setTimeout(startSleepFade, fadeDelay);
  state.sleepTimer = setTimeout(fireSleepTimer, Math.max(0, state.sleepDeadline - now));
  state.sleepTickTimer = setInterval(() => {
    const live = ambientSleepPlan(state.sleepMinutes, state.sleepStartedAt, Date.now());
    if (!state.sleepFading && live.fading) startSleepFade();
    paintSleep();
  }, 1000);
  paintSleep();
}

export function recheckSleepTimer(now = Date.now()) {
  if (!state.sleepDeadline) return false;
  if (now >= state.sleepDeadline) { fireSleepTimer(); return true; }
  if (!state.sleepFading) {
    const plan = ambientSleepPlan(state.sleepMinutes, state.sleepStartedAt, now);
    if (plan.fading) startSleepFade();
  }
  armSleepTimer();
  return false;
}

function setSleepTimer(minutes) {
  const value = [0, 15, 30, 45, 60].includes(Number(minutes)) ? Number(minutes) : 0;
  state.sleepMinutes = value;
  state.sleepStartedAt = value ? Date.now() : 0;
  state.sleepDeadline = value ? Date.now() + value * 60 * 1000 : 0;
  state.sleepFading = false;
  clearSleepTimers();
  markSleepTimer(Boolean(value));
  if (!value) {
    try { ambient()?.cancelFade?.(); } catch { /* ok */ }
    paintSleep();
    return;
  }
  try { ambient()?.cancelFade?.(); } catch { /* ok */ }
  armSleepTimer();
}

function cancelFade() {
  if (state.fadeTimer) { clearTimeout(state.fadeTimer); state.fadeTimer = null; }
}

function fadeAndClear(seconds = 3) {
  cancelFade();
  try { ambient()?.fadeMaster?.(seconds); } catch { /* ok */ }
  state.fadeTimer = setTimeout(() => {
    state.fadeTimer = null;
    applyMix([]);
    state.lastMix = state.mix.slice();
  }, seconds * 1000 + 120);
}

function openSheet(tab = "atmosphere") {
  buildSheet();
  state.sheet.hidden = false;
  document.body.classList.add("ambience-open");
  state.ui?.setPane?.(tab === "focus" || tab === "music" ? tab : "atmosphere");
  try { document.getElementById("ambience-sheet")?.querySelector(".ambience-close")?.focus(); } catch { /* ignore */ }
  pushToEngine();
  startFx();
}

function closeSheet() {
  if (!state.sheet) return;
  state.sheet.hidden = true;
  document.body.classList.remove("ambience-open");
  paintFx();
}

/* v5.82 (POLISH-1): Escape закрывает только верхний слой Атмосферы — сначала
   всплывающий таймер/громкость или активный микс, затем сам лист. */
function closeTopmostAmbienceLayer() {
  if (!state.sheet || state.sheet.hidden) return false;
  const ui = state.ui;
  if (ui?.timerPop && !ui.timerPop.hidden) {
    ui.timerPop.hidden = true;
    ui.timerPop.setAttribute("aria-expanded", "false");
    return true;
  }
  if (ui?.volumePop && !ui.volumePop.hidden) {
    ui.volumePop.hidden = true;
    ui.volumePop.setAttribute("aria-expanded", "false");
    return true;
  }
  if (state.mixOpen) {
    state.mixOpen = false;
    if (ui?.mixChip) ui.mixChip.setAttribute("aria-expanded", "false");
    paintNowPlaying();
    return true;
  }
  closeSheet();
  return true;
}

/* ---------- реактивное полотно ---------- */
function cssVar(name, fallback) {
  try { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback; } catch { return fallback; }
}

function ensureCanvas() {
  if (state.canvas) return state.canvas;
  const canvas = document.createElement("canvas");
  canvas.className = "ambient-fx-canvas";
  canvas.setAttribute("aria-hidden", "true");
  document.body.append(canvas);
  state.canvas = canvas;
  state.ctx2d = canvas.getContext?.("2d") || null;
  const resize = () => {
    /* v4.8: ограничиваем DPR до 1.5 — полотно не тормозит на плотных экранах. */
    const ratio = Math.min(state.win?.devicePixelRatio || 1, 1.5);
    state.ratio = ratio;
    canvas.width = Math.floor((state.win?.innerWidth || 360) * ratio);
    canvas.height = Math.floor((state.win?.innerHeight || 800) * ratio);
  };
  resize();
  state.win?.addEventListener?.("resize", resize);
  return canvas;
}

function fxAllowed() {
  const paper = document.documentElement.dataset.readingSurface === "paper" || document.body.classList.contains("reading-paper");
  const reduced = state.win?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  return ambientFxAllowed({ hidden: Boolean(document.hidden), reducedMotion: Boolean(reduced), paperMode: paper, effectsEnabled: state.effects });
}

function paintFx() {
  const canvas = state.canvas;
  if (!canvas) return;
  const active = state.mix.length > 0 || Boolean(document.body.classList.contains("ambience-open"));
  canvas.hidden = !(active && fxAllowed());
  canvas.dataset.mood = natureVisualMood(state.mix, Boolean(document.querySelector(".reader-audio, #reader-audio")));
}

/* v4.8: туман замирает, когда вкладка скрыта — ни одного кадра в фоне. */
function syncFogPause() {
  try { document.documentElement.dataset.fogPaused = document.hidden ? "true" : "false"; } catch { /* среда без DOM */ }
}

function stopFx() {
  if (state.raf) { cancelAnimationFrame(state.raf); state.raf = 0; }
  paintFx();
}

function startFx() {
  ensureCanvas();
  paintFx();
  syncFogPause();
  if (!state.fxListening) {
    state.fxListening = true;
    document.addEventListener("visibilitychange", () => { syncFogPause(); paintFx(); });
  }
  if (state.raf) return;
  const loop = time => {
    /* Полотно живёт только когда есть активные слои или открыт лист «Слушать». */
    if (!state.mix.length && !document.body.classList.contains("ambience-open")) {
      state.raf = 0;
      paintFx();
      return;
    }
    state.raf = requestAnimationFrame(loop);
    if (time - state.lastFrame < 33) return;
    state.lastFrame = time;
    if (!state.canvas || state.canvas.hidden) return;
    drawFx(time);
  };
  state.raf = requestAnimationFrame(loop);
}

function drawFx(time) {
  const ctx = state.ctx2d;
  if (!ctx) return;
  const { width, height } = state.canvas;
  ctx.clearRect(0, 0, width, height);
  const accent = cssVar("--accent", "#7fd8d0");
  const text = cssVar("--text", "#ffffff");
  const mood = state.canvas.dataset.mood || "aura";
  const level = (() => { try { return ambient()?.level?.() || sound()?.natureLevel?.() || 0; } catch { return 0; } })();
  ctx.save();
  if (mood === "rain" || mood === "storm") {
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.22;
    for (let i = 0; i < 26; i++) {
      const x = ((i * 137 + time * 0.06) % (width + 80)) - 40;
      const y = ((i * 211 + time * 0.42) % (height + 120)) - 60;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 6, y + 22); ctx.stroke();
    }
  } else if (mood === "fire") {
    for (let i = 0; i < 18; i++) {
      const x = width / 2 + Math.sin(time / 900 + i) * width * 0.18;
      const y = height - ((time * 0.05 + i * 90) % height);
      ctx.fillStyle = i % 2 ? accent : text;
      ctx.globalAlpha = 0.18;
      ctx.beginPath(); ctx.arc(x, y, 1.6 + (i % 3), 0, Math.PI * 2); ctx.fill();
    }
  } else {
    const radius = Math.min(width, height) * (0.28 + level * 0.1);
    const gradient = ctx.createRadialGradient(width / 2, height * 0.42, radius * 0.2, width / 2, height * 0.42, radius);
    gradient.addColorStop(0, accent);
    gradient.addColorStop(1, "transparent");
    ctx.globalAlpha = 0.16 + level * 0.12;
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.restore();
}

/* ---------- глобальная инициализация ---------- */
let initialized = false;
export function initAmbience({ win = globalThis, doc = globalThis.document, sound: engine = null } = {}) {
  if (initialized || !doc) return null;
  initialized = true;
  state.win = win; state.doc = doc;
  /* v4.5: один общий движок природы на всё приложение — звук не прерывается
     при переходе между Хабом, ридером EN/RU и Заметками. */
  state.sound = engine || createSound({ win, doc });
  readNumbers();
  state.focusAutoplay = readFocusAutoplay(focusStore());
  state.focusSession = readFocusSessionFromStore();
  const stored = readStudioMix(win?.localStorage || null);
  syncGainsFromLayers(stored);
  /* v5.43 (AUDIT-W3): на холодном старте звук ещё не запущен — сохранённый микс
     держим как «последний», а не как активный, иначе Play и авто-старт врали. */
  state.lastMixLayers = sanitizeAmbientMix(stored);
  state.lastMix = ambientMixIds(stored);
  state.mix = [];
  state.paused = true;
  /* v4.7: PlaybackController знает об Атмосфере: пилюля в шапке Хаба показывает её и умеет ставить на паузу. */
  playback.registerAmbience({
    setBookActive: () => { try { state.sound?.resyncPlayback?.(); } catch { /* ok */ } applyAmbientDuck(); },
    setSuppressed: () => { try { state.sound?.resyncPlayback?.(); } catch { /* ok */ } applyAmbientDuck(); },
    isActive: () => state.mix.length > 0 && !state.paused,
    pause: () => pauseAmbience(),
    getTitle: () => ambientSnapshotLabel(layersFromMix())
  });
  doc.addEventListener("click", event => {
    const trigger = event.target?.closest?.("[data-ambience-open]");
    if (!trigger) return;
    event.preventDefault();
    const requested = String(trigger.getAttribute("data-ambience-open") || "");
    openSheet(requested === "focus" || requested === "music" ? requested : "atmosphere");
  }, false);
  const openFromHub = event => {
    const detail = event?.detail;
    const requested = typeof detail === "string" ? detail : String(detail?.tab || detail?.pane || "");
    openSheet(requested === "focus" || requested === "music" ? requested : "atmosphere");
  };
  doc.addEventListener("hub:open-ambience", openFromHub);
  try { win?.addEventListener?.("hub:open-ambience", openFromHub); } catch { /* ok */ }
  doc.addEventListener("hub:module-enter", handleFocusModuleEnter);
  doc.addEventListener("hub:module-leave", handleFocusModuleLeave);
  doc.addEventListener("click", event => {
    if (!state.focusAutoStarted) return;
    const control = event.target?.closest?.("button, input, select");
    if (control && state.sheet?.contains(control)) state.focusAutoManual = true;
  }, true);
  doc.addEventListener("keydown", event => {
    /* v5.82 (POLISH-1): capture + stopImmediatePropagation не дают Escape
       добраться до глобального обработчика Хаба. */
    if (event.key !== "Escape" || !state.sheet || state.sheet.hidden) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    closeTopmostAmbienceLayer();
  }, true);
  doc.addEventListener("visibilitychange", () => {
    if (doc.hidden) return;
    recheckSleepTimer();
    if (state.focusSession) tickFocus();
    else notifyFocus();
    syncFocusWakeLock();
    /* v5.20: вернулись из фона/по Back — общий движок звука снова синхронизирован. */
    try { state.sound?.resyncPlayback?.(); } catch { /* звук не критичен */ }
  });
  try { doc.defaultView?.addEventListener?.("pageshow", () => { try { state.sound?.resyncPlayback?.(); } catch { /* ok */ } }); } catch { /* ok */ }
  startFocusTicker();
  if (state.focusSession) tickFocus();
  startFx();
  paintFx();
  return { open: openSheet, close: closeSheet, state };
}

/* v4.7: мгновенная пауза Атмосферы (микс запоминается в lastMix и возвращается из листа). */
export function pauseAmbience() {
  if (!state.mix.length) return false;
  state.lastMixLayers = layersFromMix();
  state.lastMix = state.mix.slice();
  applyMix([]);
  state.paused = true;
  syncAtmosphereMediaSession();
  return true;
}
/* v5.20: возврат в Хаб по Back/Home не должен гасить Атмосферу.
   Возобновляем ровно тот микс, который играл до навигации. */
export function resumeAmbience(mix = null) {
  const source = Array.isArray(mix)
    ? mix.map(row => typeof row === "string" ? { id: row, gain: state.layerGain[row] ?? 1 } : row)
    : state.lastMixLayers;
  const next = sanitizeAmbientMix(source);
  if (!next.length) return false;
  state.lastMixLayers = [];
  state.lastMix = [];
  applyMix(next);
  syncAtmosphereMediaSession();
  return true;
}
export function openAmbience(tab = "atmosphere") { return openSheet(tab); }
export function closeAmbience() { return closeSheet(); }
export function ambienceSnapshot() {
  const layers = layersFromMix();
  return {
    mix: state.mix.slice(), layers, label: ambientSnapshotLabel(layers),
    volume: state.volume, duck: state.duck, sleepMinutes: state.sleepMinutes,
    sceneId: state.sceneId, paused: state.paused
  };
}
export { AMBIENCE_LAYERS, AMBIENCE_CATEGORIES, AMBIENCE_PRESETS, AMBIENCE_MAX_LAYERS, AMBIENCE_LAYER_BY_ID };

/* Мягкая автоинициализация в браузере; в Node модуль остаётся чистым. */
if (typeof document !== "undefined" && typeof window !== "undefined") {
  const boot = () => {
    const api = initAmbience({ win: window, doc: document });
    /* v5.20: маленький мост для hub/app — восстановить микс после Back, не импортируя модуль. */
    try {
      globalThis.earAmbience = {
        snapshot: () => ambienceSnapshot(),
        resume: mix => resumeAmbience(mix),
        pause: () => pauseAmbience()
      };
    } catch { /* глобальный мост необязателен */ }
    return api;
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, { once: true });
  else queueMicrotask(boot);
}















