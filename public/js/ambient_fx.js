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
import { playback } from "./playback_controller.js";
import { buildMusicControl } from "./sound_controls.js";
import { createUiIcon } from "./ui_icons.js";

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
  mixer: ["M4 7h10", "M18 7h2", "M4 12h4", "M12 12h8", "M4 17h9", "M17 17h3", "M16 5v4", "M10 10v4", "M15 15v4"]
};

function glyph(name, { size = 24, strokeWidth = 1.6 } = {}) {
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
  for (const d of GLYPHS[name] || GLYPHS.mixer) {
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", d);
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
  raf: 0, lastFrame: 0, effects: true, sound: null, win: null, doc: null
};

function storage() {
  try { return state.win?.localStorage || null; } catch { return null; }
}

function sound() {
  return state.sound || state.win?.earApp?.sound || null;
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

function pushToEngine() {
  const engine = sound();
  if (!engine?.setNature) return;
  try {
    engine.unlock?.();
    engine.setNature(state.mix);
    if (typeof engine.setNatureVolume === "function") engine.setNatureVolume(state.volume);
    for (const id of state.mix) if (typeof engine.setNatureLayerGain === "function") engine.setNatureLayerGain(id, state.layerGain[id] ?? 1);
    engine.setOptions?.({ duckDuringBook: state.duck });
  } catch { /* звук недоступен — интерфейс остаётся рабочим */ }
}

function applyMix(next) {
  state.mix = sanitizeMix(next);
  writeStoredMix(storage(), state.mix);
  pushToEngine();
  paintMix();
  paintFx();
}

function saveMix(name) {
  const result = saveUserPreset(storage(), name, state.mix);
  if (!result.ok) return false;
  paintPresets();
  return true;
}

/* ---------- разметка листа ---------- */
function buildSheet() {
  if (state.built) return state.sheet;
  readNumbers();
  state.mix = readStoredMix(storage());
  const sheet = node("div", { class: "ambience-sheet", id: "ambience-sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "ambience-title", "data-testid": "ambience-sheet" });
  sheet.hidden = true;

  const panel = node("div", { class: "ambience-panel" });
  const head = node("div", { class: "ambience-head" });
  const titleWrap = node("div", { class: "ambience-title-wrap" });
  titleWrap.append(node("p", { class: "ambience-kicker", text: "Atmosphere" }), node("h2", { class: "ambience-title", id: "ambience-title", text: "Звуки и музыка" }));
  const close = node("button", { type: "button", class: "ambience-close", "aria-label": "Закрыть микшер", text: "✕" });
  close.addEventListener("click", () => closeSheet());
  head.append(titleWrap, close);

  const transport = node("div", { class: "ambience-transport" });
  const play = node("button", { type: "button", class: "ambience-play", "aria-label": "Играть или пауза", "data-testid": "ambience-play" });
  play.addEventListener("click", () => {
    /* v5.6 (P1-03): во время затухания Play возвращает микс, а не запускает второе затухание. */
    if (state.fadeTimer) { cancelFade(); pushToEngine(); return; }
    if (state.mix.length) { fadeAndClear(); return; }
    /* v4.8: без выбранных слоёв Play поднимает последний микс или дождь на 60%. */
    const plan = resolvePlayMix({ mix: state.mix, lastMix: state.lastMix || [] });
    if (plan.volume && typeof plan.volume === "number") {
      state.volume = clampLayerGain(plan.volume);
      persist(VOLUME_KEY, state.volume);
      if (state.ui?.volume) state.ui.volume.value = String(Math.round(state.volume * 100));
    }
    applyMix(plan.mix);
  });
  const volume = node("input", { type: "range", min: "0", max: "100", value: String(Math.round(state.volume * 100)), class: "ambience-volume", "aria-label": "Общая громкость природы", "data-testid": "ambience-volume" });
  volume.addEventListener("input", () => {
    state.volume = clampLayerGain(Number(volume.value) / 100);
    persist(VOLUME_KEY, state.volume);
    const engine = sound();
    try { engine?.setNatureVolume?.(state.volume); } catch { /* ignore */ }
  });
  const duck = node("label", { class: "ambience-duck" });
  const duckInput = node("input", { type: "checkbox", "data-testid": "ambience-duck" });
  duckInput.checked = state.duck;
  duckInput.addEventListener("change", () => { state.duck = duckInput.checked; persist(DUCK_KEY, state.duck); pushToEngine(); });
  duck.append(duckInput, node("span", { text: "Приглушать под аудиокнигу" }));
  transport.append(play, volume, duck);

  const sleepRow = node("div", { class: "ambience-sleep" });
  const sleepLabel = node("span", { class: "ambience-sleep-label", text: "Таймер сна" });
  const sleep = node("select", { class: "ambience-sleep-select", "aria-label": "Таймер сна", "data-testid": "ambience-sleep" });
  for (const minutes of SLEEP_TIMER_MINUTES) {
    const option = node("option", { value: String(minutes), text: minutes ? sleepTimerLabel(minutes) : "Выкл" });
    sleep.append(option);
  }
  sleep.value = "0";
  sleep.addEventListener("change", () => setSleepTimer(Number(sleep.value)));
  const reset = node("button", { type: "button", class: "ambience-reset", "data-testid": "ambience-reset", text: "Сбросить все" });
  reset.addEventListener("click", () => {
    /* v4.8: «Сбросить все» мгновенно гасит слои, UI и полотно. */
    state.layerGain = {}; persist(LAYER_GAIN_KEY, state.layerGain);
    setSleepTimer(0); sleep.value = "0";
    for (const id of state.mix.slice()) { try { sound()?.stopNatureLayer?.(id); } catch { /* слой уже остановлен */ } }
    applyMix([]);
    stopFx();
  });
  sleepRow.append(sleepLabel, sleep, reset);

  const tabs = node("div", { class: "ambience-tabs", role: "tablist", "aria-label": "Категории звуков" });
  const grid = node("div", { class: "ambience-grid", "data-testid": "ambience-grid" });
  let activeCat = AMBIENCE_CATEGORIES[0].id;
  const paintGrid = () => {
    grid.replaceChildren();
    for (const layer of ambienceByCategory(activeCat)) grid.append(buildLayerCard(layer));
    for (const category of AMBIENCE_CATEGORIES) {
      const tab = tabs.querySelector(`[data-cat="${category.id}"]`);
      if (tab) tab.setAttribute("aria-selected", String(category.id === activeCat));
    }
  };
  for (const category of AMBIENCE_CATEGORIES) {
    const tab = node("button", { type: "button", class: "ambience-tab", role: "tab", "aria-selected": "false", "data-cat": category.id, "data-testid": "ambience-cat-" + category.id }, category.name);
    tab.addEventListener("click", () => { activeCat = category.id; paintGrid(); });
    tabs.append(tab);
  }
  paintGrid();

  const presets = node("div", { class: "ambience-presets", "data-testid": "ambience-presets" });
  const saveRow = node("div", { class: "ambience-save" });
  const nameInput = node("input", { type: "text", class: "ambience-save-input", placeholder: "Название микса", maxlength: "40", "aria-label": "Название микса", "data-testid": "ambience-save-name" });
  const saveBtn = node("button", { type: "button", class: "ambience-save-btn", "data-testid": "ambience-save", text: "+ Сохранить микс" });
  const saveHint = node("p", { class: "ambience-save-hint", text: "" });
  saveBtn.addEventListener("click", () => {
    const name = nameInput.value.trim() || `Микс ${readUserPresets(storage()).length + 1}`;
    saveHint.textContent = saveMix(name) ? `Сохранено: ${name}` : "Добавьте хотя бы один звук в микс.";
    if (saveHint.textContent.startsWith("Сохранено")) nameInput.value = "";
  });
  saveRow.append(nameInput, saveBtn);

  const nowPlaying = node("section", { class: "ambience-now-playing", "data-testid": "ambience-now-playing", "aria-label": "Сейчас звучит" });
  nowPlaying.hidden = true;
  const music = buildMusicControl({ doc: document, getEngine: () => state.win?.earApp?.sound || state.sound, variant: "sheet", testPrefix: "ambience-music" });
  panel.append(head, music.node, transport, sleepRow, nowPlaying, tabs, grid, presets, saveRow, saveHint);
  sheet.append(panel);
  sheet.addEventListener("click", event => { if (event.target === sheet) closeSheet(); });
  document.body.append(sheet);

  state.sheet = sheet;
  state.ui = { play, volume, duckInput, sleep, tabs, grid, presets, saveHint, panel, nowPlaying };
  state.built = true;
  paintPresets();
  paintMix();
  return sheet;
}

function buildLayerCard(layer) {
  const active = state.mix.includes(layer.id);
  const card = node("div", { class: "ambience-card" + (active ? " is-active" : ""), "data-layer": layer.id, "data-testid": "ambience-layer-" + layer.id });
  const button = node("button", { type: "button", class: "ambience-layer-btn", "aria-pressed": String(active), title: layer.name });
  /* v4.8: у каждого из 18 слоёв свой узнаваемый контурный SVG (раньше было 4 облака). */
  const icon = createUiIcon(layer.id, 26) || createUiIcon(layer.cat, 26) || glyph(layer.cat, { size: 26 });
  button.append(icon, node("span", { class: "ambience-layer-name", text: layer.name }));
  button.addEventListener("click", () => {
    state.lastMix = state.mix.slice();
    const willStart = !state.mix.includes(layer.id);
    if (willStart) markLayerLoading(layer.id);
    applyMix(toggleMix(state.mix, layer.id));
  });
  card.append(button);
  const slider = node("input", {
    type: "range", min: "0", max: "100",
    value: String(Math.round((state.layerGain[layer.id] ?? 1) * 100)),
    class: "ambience-layer-slider", "aria-label": "Громкость: " + layer.name,
    "data-testid": "ambience-slider-" + layer.id
  });
  /* v4.8: ползунок живёт в карточке постоянно — input обновляет только свой слой, без перерисовки листа. */
  slider.hidden = !active;
  slider.addEventListener("input", () => {
    const value = clampLayerGain(Number(slider.value) / 100);
    state.layerGain[layer.id] = value;
    scheduleLayerGainPersist();
    try { sound()?.setNatureLayerGain?.(layer.id, value); } catch { /* звук недоступен */ }
  });
  card.append(slider);
  return card;
}

/* v4.8: тонкий индикатор загрузки .m4a — только класс на конкретной плитке. */
function markLayerLoading(id) {
  const card = state.ui?.grid?.querySelector(`[data-layer="${id}"]`);
  if (!card) return;
  card.dataset.loading = "true";
  setTimeout(() => { if (card.isConnected) delete card.dataset.loading; }, 1600);
}

let layerGainTimer = null;
function scheduleLayerGainPersist() {
  if (layerGainTimer) clearTimeout(layerGainTimer);
  layerGainTimer = setTimeout(() => { layerGainTimer = null; persist(LAYER_GAIN_KEY, state.layerGain); }, 200);
}

function paintMix() {
  if (!state.ui) return;
  const { play, grid } = state.ui;
  const icon = createUiIcon(state.mix.length ? "pause" : "play", 20);
  if (icon) play.replaceChildren(icon);
  play.setAttribute("aria-pressed", String(state.mix.length > 0));
  for (const card of grid.children) {
    const id = card.dataset.layer;
    const active = state.mix.includes(id);
    card.classList.toggle("is-active", active);
    const button = card.querySelector(".ambience-layer-btn");
    button?.setAttribute("aria-pressed", String(active));
    const slider = card.querySelector(".ambience-layer-slider");
    /* Никаких replaceWith: ползунок просто появляется/скрывается, карточка остаётся той же. */
    if (slider) slider.hidden = !active;
  }
  const counter = state.sheet?.querySelector(".ambience-count");
  if (counter) counter.textContent = `${state.mix.length} / ${AMBIENCE_MAX_LAYERS}`;
  paintNowPlaying();
  for (const category of AMBIENCE_CATEGORIES) {
    const tab = state.ui?.tabs?.querySelector(`[data-cat="${category.id}"]`);
    if (!tab) continue;
    const hasActive = state.mix.some(id => AMBIENCE_LAYER_BY_ID[id]?.cat === category.id);
    tab.classList.toggle("has-active", hasActive);
    tab.dataset.active = hasActive ? "true" : "false";
  }
}

/* v5.0: стеклянная полоса «Сейчас звучит» — все активные слои из всех категорий. */
function paintNowPlaying() {
  const host = state.ui?.nowPlaying;
  if (!host) return;
  host.replaceChildren();
  host.hidden = state.mix.length === 0;
  if (!state.mix.length) return;
  host.append(node("span", { class: "ambience-now-title", text: "Сейчас звучит" }));
  for (const id of state.mix) {
    const layer = ambienceLayer(id);
    if (!layer) continue;
    const row = node("div", { class: "ambience-now-layer", "data-layer": id });
    const top = node("div", { class: "ambience-now-top" });
    const glyph = createUiIcon(layer.id, 18) || createUiIcon(layer.cat, 18);
    if (glyph) top.append(glyph);
    top.append(node("span", { class: "ambience-now-name", text: layer.name }));
    const slider = node("input", {
      type: "range", min: "0", max: "100",
      value: String(Math.round((state.layerGain[id] ?? 1) * 100)),
      class: "ambience-now-slider", "aria-label": "Громкость: " + layer.name,
      "data-testid": "ambience-now-slider-" + id
    });
    slider.addEventListener("input", () => {
      const value = clampLayerGain(Number(slider.value) / 100);
      state.layerGain[id] = value;
      scheduleLayerGainPersist();
      /* Точечно, без перерисовки DOM: setTargetAtTime внутри движка. */
      try { sound()?.setNatureLayerGain?.(id, value); } catch { /* звук недоступен */ }
      const cardSlider = state.ui?.grid?.querySelector(`[data-layer="${id}"] .ambience-layer-slider`);
      if (cardSlider && cardSlider !== slider) cardSlider.value = slider.value;
    });
    const remove = node("button", { type: "button", class: "ambience-now-remove", "aria-label": "Убрать слой: " + layer.name, text: "×" });
    remove.addEventListener("click", () => { state.lastMix = state.mix.slice(); applyMix(toggleMix(state.mix, id)); });
    top.append(remove);
    row.append(top, slider);
    host.append(row);
  }
}

function paintPresets() {
  if (!state.ui) return;
  const { presets, saveHint } = state.ui;
  presets.replaceChildren();
  const userPresets = readUserPresets(storage());
  const select = node("select", { class: "ambience-preset-select", "data-testid": "ambience-preset-select", "aria-label": "Готовый микс" });
  select.append(node("option", { value: "", text: "Готовый микс (" + AMBIENCE_PRESETS.length + ") + мои миксы…" }));
  for (const preset of AMBIENCE_PRESETS) select.append(node("option", { value: preset.id, text: preset.name }));
  for (const preset of userPresets) select.append(node("option", { value: preset.id, text: "★ " + preset.name }));
  select.addEventListener("change", () => {
    const id = select.value;
    if (!id) return;
    const preset = AMBIENCE_PRESETS.find(item => item.id === id) || userPresets.find(item => item.id === id);
    if (!preset) return;
    state.lastMix = state.mix.slice();
    applyMix(preset.layers);
    saveHint.textContent = "Микс: " + preset.name;
    if (preset.user) state.lastUserPresetId = preset.id;
    select.value = "";
  });
  presets.append(select);
  /* v5.6 (P1-03): свои миксы можно удалять — обещание «мои миксы» больше не односторонее. */
  if (userPresets.length) {
    const del = node("button", { type: "button", class: "ambience-preset-del", "data-testid": "ambience-preset-delete", text: "Удалить мой микс" });
    del.addEventListener("click", () => {
      const preset = userPresets.find(item => item.id === state.lastUserPresetId) || userPresets[0];
      if (!preset) return;
      deleteUserPreset(storage(), preset.id);
      if (state.lastUserPresetId === preset.id) state.lastUserPresetId = "";
      saveHint.textContent = "Удалён микс: " + preset.name;
      paintPresets();
    });
    presets.append(del);
  }
}

function markSleepTimer(on) {
  try { if (on) document.documentElement.dataset.sleepTimer = "on"; else delete document.documentElement.dataset.sleepTimer; } catch { /* нет DOM */ }
}

function fireSleepTimer() {
  state.sleepTimer = null; state.sleepDeadline = 0; state.sleepMinutes = 0;
  markSleepTimer(false);
  fadeAndClear(3);
  if (state.ui?.sleep) state.ui.sleep.value = "0";
}

/* v5.6 (P1-03): таймер сна считается по дедлайну, а не по одному setTimeout — вкладка в фоне не съедает минуты. */
function armSleepTimer() {
  if (state.sleepTimer) { clearTimeout(state.sleepTimer); state.sleepTimer = null; }
  if (!state.sleepDeadline) return;
  state.sleepTimer = setTimeout(fireSleepTimer, Math.max(0, state.sleepDeadline - Date.now()));
}

export function recheckSleepTimer(now = Date.now()) {
  if (!state.sleepDeadline) return false;
  if (now >= state.sleepDeadline) { fireSleepTimer(); return true; }
  armSleepTimer();
  return false;
}

function setSleepTimer(minutes) {
  state.sleepMinutes = Number(minutes) || 0;
  state.sleepStartedAt = Date.now();
  state.sleepDeadline = state.sleepMinutes ? Date.now() + mixerSleepDelay(state.sleepMinutes) : 0;
  markSleepTimer(Boolean(state.sleepMinutes));
  if (!state.sleepMinutes) { if (state.sleepTimer) { clearTimeout(state.sleepTimer); state.sleepTimer = null; } return; }
  armSleepTimer();
}

function cancelFade() {
  if (state.fadeTimer) { clearTimeout(state.fadeTimer); state.fadeTimer = null; }
}

function fadeAndClear(seconds = 3) {
  cancelFade();
  const engine = sound();
  try {
    if (engine?.natureBus && engine?.ramp && engine.ctx) engine.ramp(engine.natureBus.gain, 0, seconds);
  } catch { /* ignore */ }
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
  const level = (() => { try { return sound()?.natureLevel?.() || 0; } catch { return 0; } })();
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
  state.mix = readStoredMix(win?.localStorage || null);
  /* v4.7: PlaybackController знает об Атмосфере: пилюля в шапке Хаба показывает её и умеет ставить на паузу. */
  playback.registerAmbience({
    setBookActive: () => { try { state.sound?.resyncPlayback?.(); } catch { /* ok */ } },
    setSuppressed: () => { try { state.sound?.resyncPlayback?.(); } catch { /* ok */ } },
    isActive: () => state.mix.length > 0,
    pause: () => pauseAmbience(),
    getTitle: () => "Атмосфера"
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
  state.lastMix = state.mix.slice();
  applyMix([]);
  return true;
}
/* v5.20: возврат в Хаб по Back/Home не должен гасить Атмосферу.
   Возобновляем ровно тот микс, который играл до навигации. */
export function resumeAmbience(mix = null) {
  const next = Array.isArray(mix)
    ? mix.filter(id => typeof id === "string" && id)
    : (Array.isArray(state.lastMix) ? state.lastMix.slice() : []);
  if (!next.length) return false;
  state.lastMix = [];
  applyMix(next);
  return true;
}
export function openAmbience() { return openSheet(); }
export function closeAmbience() { return closeSheet(); }
export function ambienceSnapshot() { return { mix: state.mix.slice(), volume: state.volume, duck: state.duck, sleepMinutes: state.sleepMinutes }; }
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



