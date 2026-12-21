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
  readStudioMix, writeStudioMix, saveAmbientCustomLoop, createAmbientStudio
} from "./ambient.js";
import { playback } from "./playback_controller.js";
import { buildMusicControl } from "./sound_controls.js";
import { createUiIcon, createHubIcon, hasUiIcon } from "./ui_icons.js";

const MIX_KEY = "hub_ambience_mix_v1";
const VOLUME_KEY = "hub_ambience_volume_v1";
const DUCK_KEY = "hub_ambience_duck_v1";
const LAYER_GAIN_KEY = "hub_ambience_layer_gain_v1";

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
  temple_bell: ["M12 3c1.2 1.8 1.4 3.2 1.4 4.6 3 .8 4.6 3.2 4.6 7.4H6c0-4.2 1.6-6.6 4.6-7.4C10.6 6.2 10.8 4.8 12 3z", "M9 17c.4 2 1.4 3 3 3s2.6-1 3-3", "M12 21v1"]
};

function glyph(name, { size = 24, strokeWidth = 1.6, duotone = false } = {}) {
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
  sleepTickTimer: null, sleepFading: false, lastMixLayers: [], category: "all"
};

function storage() {
  try { return state.win?.localStorage || null; } catch { return null; }
}

function sound() {
  return state.sound || state.win?.earApp?.sound || null;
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
  const rows = sanitizeAmbientMix(next);
  syncGainsFromLayers(rows);
  state.mix = rows.map(row => row.id);
  state.paused = false;
  writeStudioMix(storage(), rows);
  writeStoredMix(storage(), state.mix);
  pushToEngine();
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
  titleWrap.append(node("p", { class: "ambience-kicker", text: "Atmosphere · Studio" }), node("h2", { class: "ambience-title", id: "ambience-title", text: "Звуки и музыка" }));
  const close = node("button", { type: "button", class: "ambience-close", "aria-label": "Закрыть микшер", text: "✕" });
  close.addEventListener("click", () => closeSheet());
  head.append(titleWrap, close);

  const transport = node("div", { class: "ambience-transport" });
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
  duckInput.addEventListener("change", () => { state.duck = duckInput.checked; persist(DUCK_KEY, state.duck); });
  duck.append(duckInput, node("span", { text: "Приглушать под аудиокнигу" }));
  transport.append(play, volume, duck);

  const sleepRow = node("div", { class: "ambience-sleep" });
  const sleepLabel = node("span", { class: "ambience-sleep-label", text: "Таймер сна" });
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
  const sleepCountdown = node("span", { class: "ambience-sleep-countdown", "data-testid": "ambience-sleep-countdown", "aria-live": "polite", text: "" });
  const reset = node("button", { type: "button", class: "ambience-reset", "data-testid": "ambience-reset", text: "Очистить микс" });
  reset.addEventListener("click", () => {
    state.layerGain = {}; persist(LAYER_GAIN_KEY, state.layerGain);
    setSleepTimer(0);
    try { ambient()?.clear?.(); } catch { /* ok */ }
    applyMix([]);
    stopFx();
  });
  sleepRow.append(sleepLabel, pills, sleepCountdown, reset);

  const scenes = node("div", { class: "ambience-scenes", "aria-label": "Сцены" });
  const sceneTitle = node("p", { class: "ambience-section-title", text: "Сцены" });
  const sceneRow = node("div", { class: "ambience-scene-row", "data-testid": "ambience-scenes" });
  for (const scene of AMBIENT_SCENES) {
    const button = node("button", { type: "button", class: "ambience-scene", "data-scene": scene.id, "data-testid": "ambience-scene-" + scene.id, text: scene.name });
    button.addEventListener("click", () => {
      state.lastMixLayers = layersFromMix();
      state.sceneId = scene.id; state.customId = "";
      applyMix(scene.layers);
      if (state.ui?.saveHint) state.ui.saveHint.textContent = "Сцена: " + scene.name;
      paintMix(); paintPresets();
    });
    sceneRow.append(button);
  }
  scenes.append(sceneTitle, sceneRow);

  const findRow = node("div", { class: "ambience-find" });
  const count = node("p", { class: "ambience-count", "aria-live": "polite", text: state.mix.length + " / " + AMBIENT_MAX_ACTIVE });
  findRow.append(node("p", { class: "ambience-section-title", text: "32 канала · 5 категорий" }), count);

  const categoryTabs = node("div", { class: "ambience-tabs ambience-category-tabs", role: "tablist", "aria-label": "Категории атмосферы", "data-testid": "ambience-category-tabs" });
  const categoryButtons = [];
  const filters = [{ id: "all", name: "Все (" + AMBIENT_CHANNELS.length + ")" }, ...AMBIENT_CATEGORIES.map(category => ({ id: category.id, name: category.name }))];
  for (const filter of filters) {
    const tab = node("button", {
      type: "button", class: "ambience-tab ambience-category-tab", role: "tab",
      "aria-selected": String(filter.id === state.category), "data-category": filter.id,
      "data-testid": "ambience-category-" + filter.id, text: filter.name
    });
    tab.addEventListener("click", () => {
      state.category = filter.id;
      paintCategory();
    });
    categoryButtons.push(tab);
    categoryTabs.append(tab);
  }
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
  panel.append(head, music.node, transport, sleepRow, scenes, findRow, categoryTabs, nowPlaying, grid, presets, saveRow, saveHint);
  sheet.append(panel);
  sheet.addEventListener("click", event => { if (event.target === sheet) closeSheet(); });
  document.body.append(sheet);

  state.sheet = sheet;
  state.ui = { play, volume, duckInput, sleepPills: pills, sleepCountdown, grid, presets, saveHint, panel, nowPlaying, count, categoryTabs, categoryButtons };
  state.built = true;
  paintPresets();
  paintCategory();
  paintMix();
  paintSleep();
  return sheet;
}

function channelGlyph(channel, size = 26) {
  const name = channel.icon || channel.id;
  if (hasUiIcon(name)) return createHubIcon(name, size);
  const catGlyph = { water: "water", nature: "forest", cozy: "fire", city: "road", focus: "mixer" };
  return glyph(name, { size, duotone: true }) || glyph(catGlyph[channel.category] || "mixer", { size, duotone: true });
}

function buildLayerCard(channel) {
  const active = state.mix.includes(channel.id);
  const card = node("div", { class: "ambience-card" + (active ? " is-active" : ""), "data-layer": channel.id, "data-category": channel.category, "data-testid": "ambience-layer-" + channel.id });
  const button = node("button", { type: "button", class: "ambience-layer-btn", "aria-pressed": String(active), title: channel.name });
  button.append(channelGlyph(channel), node("span", { class: "ambience-layer-name", text: channel.name }));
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
  });
  card.append(button);
  const slider = node("input", {
    type: "range", min: "0", max: "100",
    value: String(Math.round((state.layerGain[channel.id] ?? 1) * 100)),
    class: "ambience-layer-slider", "aria-label": "Громкость: " + channel.name,
    "data-testid": "ambience-slider-" + channel.id
  });
  slider.hidden = !active;
  slider.addEventListener("input", () => {
    const value = clampLayerGain(Number(slider.value) / 100);
    state.layerGain[channel.id] = value;
    const rows = setAmbientChannelGain(layersFromMix(), channel.id, value);
    writeStudioMix(storage(), rows);
    scheduleLayerGainPersist();
    try { ambient()?.setLayerGain?.(channel.id, value); } catch { /* ok */ }
    const nowSlider = state.ui?.nowPlaying?.querySelector('[data-layer="' + channel.id + '"] .ambience-now-slider');
    if (nowSlider && nowSlider !== slider) nowSlider.value = slider.value;
  });
  card.append(slider);
  const customRow = node("label", { class: "ambience-custom-loop", title: "Свой луп хранится только на этом устройстве" });
  const customInput = node("input", { type: "file", accept: ".mp3,.ogg,.wav,audio/mpeg,audio/ogg,audio/wav", "aria-label": "Свой луп для " + channel.name, "data-testid": "ambience-custom-" + channel.id });
  const customText = node("span", { text: "Свой луп" });
  customInput.addEventListener("change", async () => {
    const file = customInput.files?.[0];
    if (!file) return;
    customText.textContent = "Сохраняю…";
    try {
      await saveAmbientCustomLoop(channel.id, file, { win: state.win || window });
      customText.textContent = "Свой луп ✓";
      if (state.mix.includes(channel.id)) try { ambient()?.reloadLoop?.(channel.id); } catch { /* ok */ }
    } catch {
      customText.textContent = "Не удалось";
    } finally {
      customInput.value = "";
    }
  });
  customRow.append(customInput, customText);
  card.append(customRow);
  return card;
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

function paintCategory() {
  if (!state.ui) return;
  const active = state.category || "all";
  for (const card of state.ui.grid?.children || []) {
    card.hidden = active !== "all" && card.dataset.category !== active;
  }
  for (const tab of state.ui.categoryButtons || []) {
    const selected = tab.dataset.category === active;
    tab.setAttribute("aria-selected", String(selected));
    tab.classList.toggle("is-active", selected);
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
      slider.hidden = !active;
      if (active) slider.value = String(Math.round((state.layerGain[id] ?? 1) * 100));
    }
  }
  const counter = state.sheet?.querySelector(".ambience-count");
  if (counter) counter.textContent = state.mix.length + " / " + AMBIENT_MAX_ACTIVE;
  for (const scene of AMBIENT_SCENES) {
    const button = state.sheet?.querySelector('[data-scene="' + scene.id + '"]');
    if (button) button.classList.toggle("is-active", state.sceneId === scene.id);
  }
  paintNowPlaying();
}

/* v5.0: стеклянная полоса «Сейчас звучит» — все активные слои. */
function paintNowPlaying() {
  const host = state.ui?.nowPlaying;
  if (!host) return;
  host.replaceChildren();
  host.hidden = state.mix.length === 0;
  if (!state.mix.length) return;
  host.dataset.count = String(state.mix.length);
  host.append(node("span", { class: "ambience-now-title", text: "Сейчас играет (" + state.mix.length + ")" }), node("span", { class: "ambience-now-hint", text: "Активный микс · громкость каждого канала" }));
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
    const remove = node("button", { type: "button", class: "ambience-now-remove", "aria-label": "Убрать слой: " + channel.name, text: "×" });
    remove.addEventListener("click", () => { state.lastMixLayers = layersFromMix(); state.sceneId = ""; state.customId = ""; applyMix(toggleAmbientChannel(layersFromMix(), id)); });
    top.append(remove);
    row.append(top, slider);
    host.append(row);
  }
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

function openSheet() {
  buildSheet();
  state.sheet.hidden = false;
  document.body.classList.add("ambience-open");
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
  const stored = readStudioMix(win?.localStorage || null);
  syncGainsFromLayers(stored);
  state.mix = ambientMixIds(stored);
  /* v4.7: PlaybackController знает об Атмосфере: пилюля в шапке Хаба показывает её и умеет ставить на паузу. */
  playback.registerAmbience({
    setBookActive: () => { try { state.sound?.resyncPlayback?.(); } catch { /* ok */ } },
    setSuppressed: () => { try { state.sound?.resyncPlayback?.(); } catch { /* ok */ } },
    isActive: () => state.mix.length > 0 && !state.paused,
    pause: () => pauseAmbience(),
    getTitle: () => ambientSnapshotLabel(layersFromMix())
  });
  doc.addEventListener("click", event => {
    const trigger = event.target?.closest?.("[data-ambience-open]");
    if (!trigger) return;
    event.preventDefault();
    openSheet();
  }, false);
  doc.addEventListener("keydown", event => {
    if (event.key === "Escape" && state.sheet && !state.sheet.hidden) closeSheet();
  });
  doc.addEventListener("visibilitychange", () => {
    if (doc.hidden) return;
    recheckSleepTimer();
    /* v5.20: вернулись из фона/по Back — общий движок звука снова синхронизирован. */
    try { state.sound?.resyncPlayback?.(); } catch { /* звук не критичен */ }
  });
  try { doc.defaultView?.addEventListener?.("pageshow", () => { try { state.sound?.resyncPlayback?.(); } catch { /* ok */ } }); } catch { /* ok */ }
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
  return true;
}
export function openAmbience() { return openSheet(); }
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




