import { recordDiagEvent } from "./storage.js";
/* v5.25 MONOLITH — Binaural Studio.
   Zero-XSS: этот модуль не трогает DOM. Микшер строит ambient_fx.js только через createElement.
   Звук: 56 каналов в 7 категориях. Восемь бинауральных каналов — чистые стерео-синусы Web Audio
   без файлов и запросов; 44 акустических канала по-прежнему берут CC0-луп или процедурную модель. */

export const AMBIENT_CACHE = "ear-ambient-v1";
export const AMBIENT_CUSTOM_DB = "hub_ambient_custom_v1";
export const AMBIENT_MIXES_LS = "hub_ambient_custom_mixes_v1";
export const AMBIENT_MIX_LS = "hub_ambient_studio_mix_v1";
export const AMBIENT_GAIN_LS = "hub_ambient_studio_gain_v1";
export const AMBIENT_MAX_ACTIVE = 6;
export const AMBIENT_CROSSFADE_SECONDS = 2.5;
export const AMBIENT_SLEEP_FADE_SECONDS = 15;

export const AMBIENT_CATEGORIES = Object.freeze([
  { id: "water", name: "Вода и дождь" },
  { id: "nature", name: "Природа" },
  { id: "cozy", name: "Уют и дом" },
  { id: "city", name: "Город и дорога" },
  { id: "focus", name: "Фокус" },
  { id: "exotic", name: "Далёкие миры" },
  { id: "binaural", name: "Бинауральные ритмы" }
]);

const acoustic = (id, name, short, profile, category, icon) => Object.freeze({
  id, name, short, profile, category, icon, loop: `./audio/ambient/${id}.mp3`
});
const synth = (id, name, short, profile, category, icon, beatHz = 0) => Object.freeze({
  id, name, short, profile, category, icon, synthOnly: true, loop: "", beatHz
});
const binaural = (id, name, short, beatHz, icon) => synth(id, name, short, `binaural-${beatHz}hz`, "binaural", icon || "binaural_focus", beatHz);
export const AMBIENT_BINAURAL_BEATS = Object.freeze({
  bin_sleep_25: 2.5, bin_rest_35: 3.5, bin_breath_54: 5.4, bin_create_6: 6,
  bin_calm_86: 8.6, bin_alpha_10: 10, bin_clarity_12: 12, bin_focus_40: 40
});
/* Чистая функция для тестов и аудио: два синуса расходятся ровно на beatHz. */
export function binauralPairFrequencies(beatHz, carrier = 200) {
  const beat = Math.min(40, Math.max(0.1, Number(beatHz) || 10));
  const base = Math.min(220, Math.max(180, Number(carrier) || 200));
  return { left: Math.round((base - beat / 2) * 1000) / 1000, right: Math.round((base + beat / 2) * 1000) / 1000, beat };
}

export const AMBIENT_CHANNELS = Object.freeze([
  acoustic("rain_window", "Дождь по стеклу", "Дождь", "droplet-plinks", "water", "rain"),
  acoustic("thunderstorm", "Ливень и гроза", "Гроза", "rain-rolling-thunder", "water", "thunder"),
  acoustic("rain_forest", "Дождь в лесу", "Лесной дождь", "forest-canopy-drips", "water", "rain_forest"),
  acoustic("rain_tent", "Дождь по палатке", "Палатка", "tent-canvas-drum", "water", "tent_rain"),
  acoustic("ocean_waves", "Морской прибой", "Прибой", "asymmetric-surf", "water", "waves"),
  acoustic("forest_stream", "Лесной ручей", "Ручей", "bubble-chirps", "water", "stream"),
  acoustic("waterfall", "Водопад", "Водопад", "roaring-cascade", "water", "waterfall"),
  acoustic("rain_roof", "Дождь по крыше", "Крыша", "roof-tin-droplet-mesh", "water", "rain_roof"),
  acoustic("underwater", "Под водой", "Под водой", "submerged-pressure-bubbles", "water", "underwater"),

  acoustic("night_forest", "Ночной лес", "Ночной лес", "cricket-phrases", "nature", "crickets"),
  acoustic("morning_birds", "Утренние птицы", "Птицы", "fm-bird-song", "nature", "birds"),
  acoustic("mountain_wind", "Горный ветер", "Ветер", "drifting-formants", "nature", "forest_wind"),
  acoustic("rustling_leaves", "Шелест листвы", "Листва", "leaf-rustle-bursts", "nature", "leaves"),
  acoustic("winter_blizzard", "Метель и вьюга", "Метель", "blizzard-whistles", "nature", "winter_blizzard"),
  acoustic("night_owls", "Ночные совы", "Совы", "owl-hoot-phrases", "nature", "night_owls"),
  acoustic("frogs_pond", "Пруд и лягушки", "Пруд", "frog-pond-croaks", "nature", "frogs_pond"),
  acoustic("summer_meadow", "Летний луг и пчёлы", "Луг", "meadow-bee-drone", "nature", "summer_meadow"),

  acoustic("fireplace", "Живой камин", "Камин", "hearth-snaps", "cozy", "fireplace"),
  acoustic("campfire", "Ночной костёр", "Костёр", "campfire-quick-snaps", "cozy", "campfire"),
  acoustic("vinyl_crackle", "Старый винил", "Винил", "sparse-vinyl-pops", "cozy", "vinyl"),
  acoustic("cat_purr", "Мурлыканье кота", "Кот", "purr-breathing", "cozy", "cat"),
  acoustic("wall_clock", "Тиканье часов", "Часы", "clock-tick-tock", "cozy", "wall_clock"),
  acoustic("mech_keyboard", "Клавиатура", "Клавиатура", "tactile-key-clicks", "cozy", "keyboard"),
  acoustic("soft_fan", "Тихий вентилятор", "Вентилятор", "fan-hum", "cozy", "fan"),
  acoustic("page_turns", "Шелест страниц", "Страницы", "paper-page-flutter", "cozy", "page_turns"),
  acoustic("boiling_kettle", "Уютный чайник", "Чайник", "kettle-rolling-boil", "cozy", "boiling_kettle"),

  acoustic("cafe_ambience", "Уютная кофейня", "Кофейня", "murmur-ceramic", "city", "coffee_shop"),
  acoustic("night_train", "Поезд в ночи", "Поезд", "rail-clack-hum", "city", "train"),
  acoustic("airplane_cabin", "Салон самолёта", "Самолёт", "cabin-low-resonance", "city", "airplane"),
  acoustic("rain_car", "Дождь в машине", "Машина", "car-roof-droplets", "city", "car"),
  acoustic("city_night", "Ночной город", "Город", "urban-night-rumble", "city", "city"),
  acoustic("quiet_library", "Тихая библиотека", "Библиотека", "hushed-room-pages", "city", "library"),
  acoustic("harbor_seagulls", "Порт и чайки", "Порт", "harbor-gull-calls", "city", "harbor_seagulls"),
  acoustic("city_tram", "Вечерний трамвай", "Трамвай", "tram-rail-rattle", "city", "city_tram"),

  acoustic("singing_bowl", "Тибетская чаша", "Чаша", "bowl-partials", "focus", "zone_drone"),
  acoustic("wind_chimes", "Колокольчики ветра", "Колокольчики", "pentatonic-chimes", "focus", "chimes"),
  acoustic("deep_pad", "Глубокий эмбиент", "Эмбиент", "fifth-ninth-drone", "focus", "zone_drone"),
  synth("brown_noise", "Бархатный шум", "Бархат", "velvet-brown-noise", "focus", "noise_brown"),
  synth("pink_noise", "Мягкий шум", "Мягкий шум", "kellet-pink-noise", "focus", "noise_soft"),
  acoustic("temple_bells", "Храмовые колокола", "Колокола", "bronze-bell-partials", "focus", "temple_bell"),
  synth("white_velvet", "Белый шёлк", "Шёлк", "white-velvet-air", "focus", "white_velvet"),
  synth("binaural_focus", "Альфа-фокус 10 Гц", "Альфа 10 Гц", "binaural-alpha-10hz", "focus", "binaural_focus"),

  binaural("bin_sleep_25", "Глубокий сон", "Сон", 2.5, "bin_sleep"),
  binaural("bin_rest_35", "Отдых и покой", "Покой", 3.5, "bin_rest"),
  binaural("bin_breath_54", "Ровное дыхание", "Дыхание", 5.4, "bin_breath"),
  binaural("bin_create_6", "Творчество", "Творчество", 6, "bin_create"),
  binaural("bin_calm_86", "Снятие напряжения", "Покой", 8.6, "bin_calm"),
  binaural("bin_alpha_10", "Альфа-спокойствие", "Альфа", 10, "bin_alpha"),
  binaural("bin_clarity_12", "Ясность ума", "Ясность", 12, "bin_clarity"),
  binaural("bin_focus_40", "Концентрация", "Фокус", 40, "bin_focus"),

  acoustic("distant_thunder", "Далёкая гроза", "Далёкая гроза", "far-thunder-roll", "exotic", "distant_thunder"),
  acoustic("creek_stones", "Ручей среди камней", "Камни и вода", "stone-creek-gurgle", "exotic", "creek_stones"),
  acoustic("bamboo_forest", "Бамбуковый лес", "Бамбук", "bamboo-hollow-knocks", "exotic", "bamboo_forest"),
  acoustic("spaceship_hum", "Гул корабля", "Корабль", "starship-deep-hum", "exotic", "spaceship_hum"),
  acoustic("cave_drops", "Капли в пещере", "Пещера", "cave-cavern-drips", "exotic", "cave_drops"),
  acoustic("desert_wind", "Пустынный ветер", "Пустыня", "dry-dune-wind", "exotic", "desert_wind")
]);

export const AMBIENT_CHANNEL_IDS = Object.freeze(AMBIENT_CHANNELS.map(channel => channel.id));
export const AMBIENT_CHANNEL_BY_ID = Object.freeze(Object.fromEntries(AMBIENT_CHANNELS.map(channel => [channel.id, channel])));
export const AMBIENT_SYNTH_ONLY_IDS = Object.freeze(AMBIENT_CHANNELS.filter(channel => channel.synthOnly).map(channel => channel.id));

export const AMBIENT_SCENES = Object.freeze([
  { id: "night-reading", name: "Ночное чтение", layers: [{ id: "rain_window", gain: 0.6 }, { id: "fireplace", gain: 0.45 }, { id: "wall_clock", gain: 0.2 }] },
  { id: "deep-focus", name: "Глубокий фокус", layers: [{ id: "cafe_ambience", gain: 0.45 }, { id: "rain_window", gain: 0.35 }, { id: "brown_noise", gain: 0.25 }] },
  { id: "storm-tent", name: "Гроза в палатке", layers: [{ id: "rain_tent", gain: 0.65 }, { id: "thunderstorm", gain: 0.45 }] },
  { id: "night-train", name: "Поезд в ночи", layers: [{ id: "night_train", gain: 0.65 }, { id: "rain_window", gain: 0.3 }] },
  { id: "night-road", name: "Ночная дорога", layers: [{ id: "rain_car", gain: 0.65 }, { id: "city_night", gain: 0.3 }] },
  { id: "cozy-cat", name: "Уют с котом", layers: [{ id: "fireplace", gain: 0.5 }, { id: "cat_purr", gain: 0.55 }, { id: "vinyl_crackle", gain: 0.25 }] },
  { id: "library", name: "Библиотека", layers: [{ id: "quiet_library", gain: 0.55 }, { id: "mech_keyboard", gain: 0.25 }, { id: "rain_window", gain: 0.3 }] },
  { id: "sea-sleep", name: "Сон у моря", layers: [{ id: "ocean_waves", gain: 0.65 }, { id: "night_forest", gain: 0.3 }] },
  { id: "mountain-cabin", name: "Горная хижина", layers: [{ id: "winter_blizzard", gain: 0.5 }, { id: "fireplace", gain: 0.6 }] },
  { id: "meditation", name: "Медитация", layers: [{ id: "singing_bowl", gain: 0.5 }, { id: "forest_stream", gain: 0.4 }, { id: "wind_chimes", gain: 0.25 }] }
]);

export const AMBIENT_SCENE_BY_ID = Object.freeze(Object.fromEntries(AMBIENT_SCENES.map(scene => [scene.id, scene])));

const clamp01 = value => Math.min(1, Math.max(0, Number.isFinite(Number(value)) ? Number(value) : 0));
const roundGain = value => Math.round(clamp01(value) * 100) / 100;

/* Единственный формат состояния микшера — [{id, gain}], не больше шести каналов. */
export function sanitizeAmbientMix(input, max = AMBIENT_MAX_ACTIVE) {
  const rows = Array.isArray(input) ? input : [];
  const out = [];
  const seen = new Set();
  for (const row of rows) {
    const id = typeof row === "string" ? row : String(row?.id || "");
    if (!AMBIENT_CHANNEL_BY_ID[id] || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, gain: roundGain(typeof row === "object" && row ? (row.gain ?? 1) : 1) });
    if (out.length >= Math.max(1, Math.min(AMBIENT_MAX_ACTIVE, Number(max) || AMBIENT_MAX_ACTIVE))) break;
  }
  return out;
}

export function ambientMixIds(mix) {
  return sanitizeAmbientMix(mix).map(row => row.id);
}

export function toggleAmbientChannel(mix, id) {
  const clean = sanitizeAmbientMix(mix);
  const found = clean.some(row => row.id === id);
  if (found) return clean.filter(row => row.id !== id);
  if (!AMBIENT_CHANNEL_BY_ID[id] || clean.length >= AMBIENT_MAX_ACTIVE) return clean;
  return [...clean, { id, gain: 1 }];
}

export function setAmbientChannelGain(mix, id, gain) {
  const clean = sanitizeAmbientMix(mix);
  return clean.map(row => row.id === id ? { ...row, gain: roundGain(gain) } : row);
}

export function ambientMixLabel(mix, maxNames = 2) {
  const rows = sanitizeAmbientMix(mix);
  if (!rows.length) return "";
  const names = rows.slice(0, maxNames).map(row => AMBIENT_CHANNEL_BY_ID[row.id]?.short || row.id);
  const rest = rows.length - names.length;
  return names.join(" + ") + (rest > 0 ? ` + ещё ${rest}` : "");
}

export function ambientSnapshotLabel(mix) {
  const label = ambientMixLabel(mix);
  return label ? `Атмосфера · ${label}` : "Атмосфера";
}

export function resolveAmbientPlayMix({ mix = [], lastMix = [] } = {}) {
  const current = sanitizeAmbientMix(mix);
  if (current.length) return { mix: current, started: false };
  const previous = sanitizeAmbientMix(lastMix);
  return previous.length
    ? { mix: previous, started: true }
    : { mix: [{ id: "rain_window", gain: 0.6 }], started: true };
}

export function ambientSleepPlan(minutes, startedAt = Date.now(), now = Date.now()) {
  const mins = [0, 15, 30, 45, 60].includes(Number(minutes)) ? Number(minutes) : 0;
  const totalMs = mins * 60 * 1000;
  const start = Number(startedAt) || 0;
  const current = Number(now) || 0;
  const deadline = totalMs ? start + totalMs : 0;
  const fadeAt = totalMs ? deadline - AMBIENT_SLEEP_FADE_SECONDS * 1000 : 0;
  const elapsed = Math.max(0, current - start);
  const remainingMs = totalMs ? Math.max(0, deadline - current) : 0;
  return {
    minutes: mins, totalMs, fadeMs: totalMs ? AMBIENT_SLEEP_FADE_SECONDS * 1000 : 0,
    deadline, fadeAt, remainingMs,
    fading: Boolean(totalMs && current >= fadeAt && current < deadline),
    expired: Boolean(totalMs && current >= deadline)
  };
}

export function sleepCountdownLabel(remainingMs) {
  const seconds = Math.max(0, Math.ceil((Number(remainingMs) || 0) / 1000));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

export function readAmbientMixes(storage) {
  try {
    const parsed = JSON.parse(storage?.getItem?.(AMBIENT_MIXES_LS) || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item, index) => ({
      id: String(item?.id || `mix-${index + 1}`),
      name: String(item?.name || "Мой микс").slice(0, 40),
      layers: sanitizeAmbientMix(item?.layers)
    })).filter(item => item.layers.length).slice(0, 10);
  } catch { return []; }
}

export function saveAmbientMix(storage, name, mix) {
  const layers = sanitizeAmbientMix(mix);
  if (!layers.length) return { ok: false, mixes: readAmbientMixes(storage) };
  const cleanName = String(name || "").trim().slice(0, 40) || "Мой микс";
  const mixes = readAmbientMixes(storage);
  const row = { id: `mix-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, name: cleanName, layers };
  const next = [row, ...mixes.filter(item => item.name !== cleanName)].slice(0, 10);
  try { storage?.setItem?.(AMBIENT_MIXES_LS, JSON.stringify(next)); } catch { /* приватный режим */ }
  return { ok: true, mix: row, mixes: next };
}

export function deleteAmbientMix(storage, id) {
  const next = readAmbientMixes(storage).filter(item => item.id !== id);
  try { storage?.setItem?.(AMBIENT_MIXES_LS, JSON.stringify(next)); } catch { /* приватный режим */ }
  return next;
}

export function readStudioMix(storage) {
  try {
    const parsed = JSON.parse(storage?.getItem?.(AMBIENT_MIX_LS) || "[]");
    return sanitizeAmbientMix(parsed);
  } catch { return []; }
}

export function writeStudioMix(storage, mix) {
  const clean = sanitizeAmbientMix(mix);
  try { storage?.setItem?.(AMBIENT_MIX_LS, JSON.stringify(clean)); } catch { /* приватный режим */ }
  return clean;
}

/* ---------- IndexedDB: пользовательские лупы ---------- */
function openAmbientDb(win) {
  return new Promise((resolve, reject) => {
    const idb = win?.indexedDB;
    if (!idb?.open) { reject(new Error("IndexedDB недоступен")); return; }
    const request = idb.open(AMBIENT_CUSTOM_DB, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("loops")) db.createObjectStore("loops");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("IndexedDB не открылся"));
  });
}

export async function readAmbientCustomLoop(id, { win = globalThis } = {}) {
  try {
    const db = await openAmbientDb(win);
    const value = await new Promise((resolve, reject) => {
      const tx = db.transaction("loops", "readonly");
      const req = tx.objectStore("loops").get(String(id));
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    try { db.close(); } catch { /* уже закрыта */ }
    if (!value) return null;
    const blob = value.blob || value;
    return blob instanceof Blob ? blob : null;
  } catch { return null; }
}

export async function saveAmbientCustomLoop(id, file, { win = globalThis, name = "", savedAt = 0 } = {}) {
  if (!AMBIENT_CHANNEL_BY_ID[id] || !file || !(file instanceof Blob)) return false;
  const fileName = String(file.name || name || "");
  if (!/^audio\/(?:mpeg|mp3|ogg|wav|x-wav|wave)$/i.test(String(file.type || "")) && !/\.(?:mp3|ogg|wav)$/i.test(fileName)) return false;
  try {
    const db = await openAmbientDb(win);
    await new Promise((resolve, reject) => {
      const tx = db.transaction("loops", "readwrite");
      tx.objectStore("loops").put({ blob: file, name: fileName, savedAt: Number(savedAt) || Date.now() }, String(id));
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    try { db.close(); } catch { /* уже закрыта */ }
    return true;
  } catch { return false; }
}

/* v5.87 (P1-17): свои лупы уезжают в USB-архив и возвращаются из него. */
export async function listAmbientCustomLoops({ win = globalThis } = {}) {
  try {
    const db = await openAmbientDb(win);
    const rows = await new Promise((resolve, reject) => {
      const tx = db.transaction("loops", "readonly");
      const store = tx.objectStore("loops");
      const keys = store.getAllKeys();
      const values = store.getAll();
      tx.oncomplete = () => resolve((keys.result || []).map((key, index) => [String(key), values.result?.[index]]));
      tx.onerror = () => reject(tx.error);
    });
    try { db.close(); } catch { /* уже закрыта */ }
    return rows.flatMap(([id, value]) => {
      const blob = value?.blob || value;
      if (!AMBIENT_CHANNEL_BY_ID[id] || !(blob instanceof Blob) || !blob.size) return [];
      return [{ id, blob, name: String(value?.name || ""), type: String(blob.type || ""), savedAt: Number(value?.savedAt) || 0 }];
    });
  } catch { return []; }
}

/* Восстановление не затирает звук, который на устройстве не старее архивного. */
export async function importAmbientCustomLoops(items = [], { win = globalThis } = {}) {
  const existing = new Map((await listAmbientCustomLoops({ win })).map(loop => [loop.id, loop.savedAt]));
  let restored = 0;
  for (const item of Array.isArray(items) ? items : []) {
    const id = String(item?.id || "");
    const savedAt = Number(item?.savedAt) || 0;
    if (existing.has(id) && existing.get(id) >= savedAt) continue;
    const blob = item?.blob;
    if (!(blob instanceof Blob) || !blob.size) continue;
    if (await saveAmbientCustomLoop(id, blob, { win, name: item.name, savedAt })) restored += 1;
  }
  return restored;
}

async function loopArrayBuffer(id, win, fetchImpl) {
  const custom = await readAmbientCustomLoop(id, { win });
  if (custom) { try { return await custom.arrayBuffer(); } catch { /* битый файл */ } }
  const url = new URL(AMBIENT_CHANNEL_BY_ID[id]?.loop || `./audio/ambient/${id}.mp3`, win?.location?.href || "https://local.invalid/").href;
  let cache = null;
  try { cache = await win?.caches?.open?.(AMBIENT_CACHE); } catch { cache = null; }
  try {
    const hit = await cache?.match?.(url);
    if (hit?.ok) return await hit.arrayBuffer();
  } catch { /* кэш недоступен */ }
  try {
    const response = await (fetchImpl || win?.fetch)?.(url, { cache: "force-cache" });
    if (!response?.ok) return null;
    try { await cache?.put?.(url, response.clone()); } catch { /* кэш только при возможности */ }
    return await response.arrayBuffer();
  } catch { return null; }
}

/* ---------- Web Audio: процессорный движок ---------- */
function makeNoiseBuffer(ctx, kind = "white") {
  /* v5.23: synth-only шум всегда строится в 48 кГц; Web Audio мягко ресемплирует при необходимости. */
  const rate = kind === "pink" || kind === "brown" ? 48000 : ctx.sampleRate;
  const length = Math.max(1, Math.floor(rate * 2));
  const channels = 2;
  /* v5.45 (TASK 5.1): сначала считаем сырые каналы, потом запекаем шов —
     brown/pink мягко ограничиваем tanh, иначе пики уходят за ±1 и клиппуют на стыке. */
  const frames = [];
  for (let channel = 0; channel < channels; channel += 1) {
    const data = new Float32Array(length);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    let last = 0;
    for (let index = 0; index < length; index += 1) {
      const white = Math.random() * 2 - 1;
      if (kind === "pink") {
        b0 = 0.99886 * b0 + white * 0.0555179; b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520; b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522; b5 = -0.7616 * b5 - white * 0.0168980;
        data[index] = Math.tanh((b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11) * 0.9;
        b6 = white * 0.115926;
      } else if (kind === "brown") {
        last = (last + white * 0.02) / 1.02;
        data[index] = Math.tanh(last * 3.5) * 0.9;
      } else data[index] = white * 0.8;
    }
    frames.push(data);
  }
  /* v5.45 (TASK 5.1): шов 50 мс — equal-power кроссфейд хвост→голова (как в sound.js noiseData),
     поэтому 2-секундный loop зацикливается без периодического щелчка. */
  const seam = Math.min(Math.floor(rate * 0.05), Math.floor(length / 8), 4096);
  const outLength = Math.max(1, length - seam);
  const buffer = ctx.createBuffer(channels, outLength, rate);
  for (let channel = 0; channel < channels; channel += 1) {
    const src = frames[channel];
    const dst = buffer.getChannelData(channel);
    dst.set(src.subarray(0, outLength));
    for (let index = 0; index < seam; index += 1) {
      const t = index / seam;
      const fadeIn = Math.sin(t * Math.PI / 2);
      const fadeOut = Math.cos(t * Math.PI / 2);
      dst[index] = src[index] * fadeIn + src[length - seam + index] * fadeOut;
    }
  }
  return buffer;
}

const rnd = (min, max) => min + Math.random() * (max - min);
const exp = value => Math.max(0.0001, value);

export function createAmbientStudio({ win = globalThis, fetchImpl = null, onState = null } = {}) {
  let ctx = null, master = null, duckGain = null, fadeGain = null, analyser = null, volume = 0.7;
  let layers = new Map();
  let disposed = false;
  const noiseBuffers = new Map();

  function state() {
    const rows = [...layers.entries()].map(([id, layer]) => ({ id, gain: layer.gain, mode: layer.mode }));
    try { onState?.({ active: rows, volume }); } catch { /* наблюдатель необязателен */ }
  }

  function ensure() {
    if (disposed) return null;
    if (!ctx) {
      const AudioCtor = win?.AudioContext || win?.webkitAudioContext;
      if (!AudioCtor) return null;
      try {
        ctx = new AudioCtor();
        master = ctx.createGain();
        /* v5.43 (AUDIT-W3): отдельный duck-узел между master и fade — диктофон и
           аудиокнига приглушают все 56 каналов, не ломая пользовательскую громкость. */
        duckGain = ctx.createGain();
        fadeGain = ctx.createGain();
        analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        master.gain.value = volume;
        duckGain.gain.value = 1;
        fadeGain.gain.value = 1;
        master.connect(duckGain);
        duckGain.connect(fadeGain);
        fadeGain.connect(analyser);
        analyser.connect(ctx.destination);
      } catch { ctx = null; master = null; duckGain = null; fadeGain = null; analyser = null; return null; }
    }
    try { if (ctx.state === "suspended") void ctx.resume(); } catch { /* жест ещё не был */ }
    return ctx;
  }

  function buffer(kind) {
    if (!ctx) return null;
    const key = String(kind || "white");
    if (!noiseBuffers.has(key)) noiseBuffers.set(key, makeNoiseBuffer(ctx, key));
    return noiseBuffers.get(key);
  }

  function noiseNode(kind, { type = "bandpass", freq = 1000, q = 0.7, gain = 0.1, target = null } = {}) {
    if (!ctx) return [];
    const src = ctx.createBufferSource();
    src.buffer = buffer(kind); src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type; filter.frequency.value = freq; filter.Q.value = q;
    const amp = ctx.createGain(); amp.gain.value = gain;
    src.connect(filter); filter.connect(amp);
    if (target) amp.connect(target);
    try { src.start(); } catch { /* контекст закрыт */ }
    return [src, filter, amp];
  }

  function binauralPair(beatHz, { target = null, gain = 0.014, carrier = 200 } = {}) {
    if (!ctx) return [];
    const pair = binauralPairFrequencies(beatHz, carrier);
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass"; filter.frequency.value = 1400; filter.Q.value = 0.45;
    const amp = ctx.createGain(); amp.gain.value = gain;
    filter.connect(amp); if (target) amp.connect(target);
    const nodes = [filter, amp];
    for (const [freq, pan] of [[pair.left, -1], [pair.right, 1]]) {
      const osc = ctx.createOscillator(); osc.type = "sine"; osc.frequency.value = freq;
      const stereo = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      if (stereo) { stereo.pan.value = pan; osc.connect(stereo); stereo.connect(filter); nodes.push(stereo); }
      else osc.connect(filter);
      try { osc.start(); } catch { /* контекст закрыт */ }
      nodes.push(osc);
    }
    return nodes;
  }

  function sine(freq, { target = null, gain = 0.03, type = "sine", detune = 0 } = {}) {
    if (!ctx) return [];
    const osc = ctx.createOscillator(); osc.type = type; osc.frequency.value = freq; osc.detune.value = detune;
    const amp = ctx.createGain(); amp.gain.value = gain;
    osc.connect(amp); if (target) amp.connect(target);
    try { osc.start(); } catch { /* контекст закрыт */ }
    return [osc, amp];
  }

  function envelope(amp, at, peak, attack, endAt) {
    try {
      const end = Math.max(at + Math.max(0.003, attack) + 0.002, Number(endAt) || at + 0.08);
      amp.gain.cancelScheduledValues?.(at);
      amp.gain.setValueAtTime(0.0001, at);
      amp.gain.exponentialRampToValueAtTime(exp(peak), at + Math.max(0.001, attack));
      amp.gain.exponentialRampToValueAtTime(0.0001, end);
    } catch { /* огибающая best-effort */ }
  }

  /* v5.43 (AUDIT-W3): одноразовые узлы (капли, птицы, чаши) живут до onended и
     затем отключаются и выпадают из layer.nodes — иначе за час дождя в графе
     копились тысячи Gain/Oscillator и Web Audio постепенно деградировал. */
  function trackOnce(layer, source, nodes) {
    for (const node of nodes) { if (node) layer.nodes.push(node); }
    if (!source || typeof source !== "object") return;
    source.onended = () => {
      for (const node of nodes) {
        if (!node) continue;
        try { node.disconnect?.(); } catch { /* уже отключён */ }
        const index = layer.nodes.indexOf(node);
        if (index >= 0) layer.nodes.splice(index, 1);
      }
    };
  }

  function eventNoise(layer, at, { dur = 0.1, gain = 0.1, type = "bandpass", freq = 2000, q = 1, pan = 0, kind = "white" } = {}) {
    if (!ctx || layer.stopped) return;
    const src = ctx.createBufferSource(); src.buffer = buffer(kind);
    const filter = ctx.createBiquadFilter(); filter.type = type; filter.frequency.value = freq; filter.Q.value = q;
    const amp = ctx.createGain(); const panner = ctx.createStereoPanner?.();
    src.connect(filter); filter.connect(amp);
    if (panner) { panner.pan.value = Math.max(-1, Math.min(1, pan)); amp.connect(panner); panner.connect(layer.proc); }
    else amp.connect(layer.proc);
    envelope(amp, at, gain, 0.004, at + dur);
    try { src.start(at); src.stop(at + dur + 0.02); } catch { /* уже остановлен */ }
    trackOnce(layer, src, [src, filter, amp, ...(panner ? [panner] : [])]);
  }

  function eventTone(layer, at, { freq = 1000, endFreq = 0, dur = 0.12, gain = 0.05, type = "sine", pan = 0, attack = 0.004 } = {}) {
    if (!ctx || layer.stopped) return;
    const osc = ctx.createOscillator(); osc.type = type; osc.frequency.setValueAtTime(freq, at);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(exp(endFreq), at + dur);
    const amp = ctx.createGain(); const panner = ctx.createStereoPanner?.();
    osc.connect(amp);
    if (panner) { panner.pan.value = Math.max(-1, Math.min(1, pan)); amp.connect(panner); panner.connect(layer.proc); }
    else amp.connect(layer.proc);
    envelope(amp, at, gain, attack, at + dur);
    try { osc.start(at); osc.stop(at + dur + 0.03); } catch { /* уже остановлен */ }
    trackOnce(layer, osc, [osc, amp, ...(panner ? [panner] : [])]);
  }

  function droplet(layer) {
    const at = ctx.currentTime + 0.01;
    const pan = rnd(-0.85, 0.85);
    eventTone(layer, at, { freq: rnd(900, 3800), endFreq: rnd(520, 1900), dur: rnd(0.035, 0.09), gain: rnd(0.018, 0.052), pan });
    eventNoise(layer, at, { dur: rnd(0.018, 0.05), gain: 0.028, freq: rnd(1500, 4200), q: 8, pan, kind: "white" });
  }

  function thunder(layer) {
    const at = ctx.currentTime + 0.02;
    const base = rnd(35, 110);
    eventTone(layer, at, { freq: base * 1.6, endFreq: base, dur: rnd(2.2, 4.5), gain: 0.16, type: "sine", attack: 0.2 });
    eventNoise(layer, at, { dur: rnd(2, 4.2), gain: 0.11, type: "lowpass", freq: rnd(70, 160), q: 0.9, kind: "brown" });
  }

  function snap(layer) {
    const at = ctx.currentTime + 0.005;
    eventNoise(layer, at, { dur: rnd(0.004, 0.018), gain: rnd(0.04, 0.12), type: "highpass", freq: rnd(1800, 6200), q: 0.8, pan: rnd(-0.65, 0.65) });
    if (Math.random() > 0.55) eventTone(layer, at, { freq: rnd(180, 1100), endFreq: rnd(90, 340), dur: rnd(0.01, 0.03), gain: 0.025 });
  }

  function cricket(layer) {
    if (!ctx) return;
    const at = ctx.currentTime + 0.01;
    const carrier = rnd(4100, 4500);
    const phrases = Math.floor(rnd(3, 5));
    const panner = ctx.createStereoPanner?.();
    const amp = ctx.createGain(); amp.gain.value = 0.0001;
    const osc = ctx.createOscillator(); osc.frequency.value = carrier; osc.type = "sine";
    osc.connect(amp);
    if (panner) { panner.pan.value = rnd(-0.9, 0.9); amp.connect(panner); panner.connect(layer.proc); }
    else amp.connect(layer.proc);
    /* v5.45 (TASK 5.2): частота пульсаций фиксируется один раз на вызов, иначе
       pulse / rnd(25,35) немонотонен и setValueAtTime уходил в прошлое → щелчки. */
    const rate = rnd(25, 35);
    for (let phrase = 0; phrase < phrases; phrase += 1) {
      const start = at + phrase * rnd(0.17, 0.24);
      const pulses = Math.floor(rnd(3, 6));
      for (let pulse = 0; pulse < pulses; pulse += 1) {
        const p = start + pulse / rate;
        try {
          amp.gain.setValueAtTime(0.0001, p);
          amp.gain.linearRampToValueAtTime(0.035, p + 0.004);
          amp.gain.linearRampToValueAtTime(0.0001, p + 0.012);
        } catch { /* огибающая best-effort */ }
      }
    }
    try { osc.start(at); osc.stop(at + phrases * 0.27 + 0.12); } catch { /* уже остановлен */ }
    trackOnce(layer, osc, [osc, amp, ...(panner ? [panner] : [])]);
  }

  function bird(layer) {
    if (!ctx) return;
    const at = ctx.currentTime + 0.01;
    const pan = rnd(-0.75, 0.75);
    const notes = Math.floor(rnd(2, 5));
    for (let index = 0; index < notes; index += 1) {
      const start = at + index * rnd(0.07, 0.16);
      const base = rnd(2200, 4800);
      const osc = ctx.createOscillator(); osc.type = "sine";
      const mod = ctx.createOscillator(); mod.type = "sine"; mod.frequency.value = rnd(7, 18);
      const modAmp = ctx.createGain(); modAmp.gain.value = rnd(80, 420);
      const amp = ctx.createGain(); const panner = ctx.createStereoPanner?.();
      mod.connect(modAmp); modAmp.connect(osc.frequency);
      osc.connect(amp);
      if (panner) { panner.pan.value = pan; amp.connect(panner); panner.connect(layer.proc); }
      else amp.connect(layer.proc);
      try {
        osc.frequency.setValueAtTime(base, start);
        osc.frequency.exponentialRampToValueAtTime(exp(rnd(2400, 5200)), start + rnd(0.045, 0.11));
      } catch { /* частота best-effort */ }
      envelope(amp, start, rnd(0.025, 0.065), 0.006, start + rnd(0.06, 0.16));
      try { osc.start(start); mod.start(start); osc.stop(start + 0.2); mod.stop(start + 0.2); } catch { /* уже остановлен */ }
      trackOnce(layer, osc, [osc, mod, modAmp, amp, ...(panner ? [panner] : [])]);
    }
  }

  function clink(layer) {
    const at = ctx.currentTime + 0.01;
    const first = rnd(2600, 4400);
    eventTone(layer, at, { freq: first, endFreq: first * 0.94, dur: rnd(0.05, 0.11), gain: 0.025, pan: rnd(-0.4, 0.4) });
    eventTone(layer, at + rnd(0.04, 0.09), { freq: first * rnd(1.18, 1.42), dur: rnd(0.04, 0.08), gain: 0.016 });
  }

  function rail(layer) {
    if (!ctx) return;
    const at = ctx.currentTime + 0.01;
    for (const offset of [0, 0.18]) {
      eventNoise(layer, at + offset, { dur: 0.055, gain: 0.09, type: "bandpass", freq: rnd(700, 1400), q: 2.4, kind: "brown" });
      eventTone(layer, at + offset, { freq: rnd(72, 105), endFreq: 55, dur: 0.08, gain: 0.045, type: "triangle" });
    }
  }

  function bubble(layer) {
    const at = ctx.currentTime + 0.005;
    eventTone(layer, at, { freq: rnd(500, 900), endFreq: rnd(1050, 1400), dur: rnd(0.015, 0.035), gain: rnd(0.018, 0.055), pan: rnd(-0.5, 0.5) });
  }

  function vinylPop(layer) {
    const at = ctx.currentTime + 0.01;
    eventNoise(layer, at, { dur: rnd(0.003, 0.014), gain: rnd(0.02, 0.08), type: "bandpass", freq: rnd(900, 5200), q: 1.2, pan: rnd(-0.5, 0.5) });
    if (Math.random() > 0.82) eventTone(layer, at, { freq: rnd(60, 180), dur: rnd(0.02, 0.06), gain: 0.02 });
  }

  function bowl(layer) {
    if (!ctx) return;
    const at = ctx.currentTime + 0.02;
    const f = rnd(190, 240);
    for (const ratio of [1, 2.76, 5.4]) {
      for (const beat of [-0.75, 0.75]) {
        const osc = ctx.createOscillator(); osc.type = "sine";
        osc.frequency.value = f * ratio + beat;
        const amp = ctx.createGain();
        const panner = ctx.createStereoPanner?.();
        osc.connect(amp);
        if (panner) { panner.pan.value = rnd(-0.35, 0.35); amp.connect(panner); panner.connect(layer.proc); }
        else amp.connect(layer.proc);
        envelope(amp, at, ratio === 1 ? 0.055 : ratio < 3 ? 0.025 : 0.012, 0.015, at + rnd(3.8, 6.5));
        try { osc.start(at); osc.stop(at + 7); } catch { /* уже остановлен */ }
        trackOnce(layer, osc, [osc, amp, ...(panner ? [panner] : [])]);
      }
    }
  }


  /* v5.23: discrete-event / physical-model voices для новых каналов. */
  function tentDrip(layer) {
    const at = ctx.currentTime + 0.008;
    const pan = rnd(-0.7, 0.7);
    eventNoise(layer, at, { dur: rnd(0.035, 0.075), gain: rnd(0.02, 0.045), type: "lowpass", freq: rnd(480, 920), q: 1.1, pan, kind: "brown" });
    eventTone(layer, at, { freq: rnd(120, 190), endFreq: rnd(72, 105), dur: rnd(0.035, 0.07), gain: 0.018, type: "triangle", pan });
  }

  function forestDrip(layer) {
    const at = ctx.currentTime + 0.006;
    const pan = rnd(-0.9, 0.9);
    eventTone(layer, at, { freq: rnd(1450, 2600), endFreq: rnd(780, 1300), dur: rnd(0.03, 0.065), gain: rnd(0.012, 0.028), pan });
    eventNoise(layer, at, { dur: rnd(0.012, 0.03), gain: 0.012, freq: rnd(1800, 3600), q: 5.5, pan });
  }

  function cascadeSpray(layer) {
    const at = ctx.currentTime + 0.01;
    eventNoise(layer, at, { dur: rnd(0.22, 0.46), gain: rnd(0.012, 0.028), type: "lowpass", freq: rnd(1100, 2100), q: 0.7, kind: "pink", pan: rnd(-0.5, 0.5) });
    eventNoise(layer, at + 0.04, { dur: rnd(0.08, 0.2), gain: 0.006, type: "highpass", freq: 3400, q: 0.6, pan: rnd(-0.8, 0.8) });
  }

  function leafRustle(layer) {
    const at = ctx.currentTime + 0.01;
    const pan = rnd(-0.8, 0.8);
    for (let index = 0; index < 3; index += 1) {
      eventNoise(layer, at + index * rnd(0.06, 0.16), { dur: rnd(0.09, 0.24), gain: rnd(0.007, 0.017), type: "bandpass", freq: rnd(1700, 4400), q: 1.4, pan });
    }
  }

  function blizzardGust(layer) {
    const at = ctx.currentTime + 0.02;
    eventNoise(layer, at, { dur: rnd(1.2, 2.6), gain: rnd(0.014, 0.03), type: "bandpass", freq: rnd(520, 980), q: 2.6, kind: "pink", pan: rnd(-0.55, 0.55) });
    eventTone(layer, at, { freq: rnd(260, 340), endFreq: rnd(420, 560), dur: rnd(0.8, 1.6), gain: 0.004, type: "triangle" });
  }

  function owl(layer) {
    if (!ctx) return;
    const at = ctx.currentTime + 0.02;
    const pan = rnd(-0.7, 0.7);
    const hoots = Math.floor(rnd(2, 4));
    for (let index = 0; index < hoots; index += 1) {
      const start = at + index * rnd(0.42, 0.62);
      eventTone(layer, start, { freq: 420, endFreq: 340, dur: rnd(0.24, 0.36), gain: rnd(0.018, 0.036), type: "sine", pan, attack: 0.035 });
      eventTone(layer, start + 0.02, { freq: 840, endFreq: 680, dur: rnd(0.2, 0.3), gain: 0.006, type: "sine", pan, attack: 0.03 });
    }
  }

  function campfireSnap(layer) {
    const at = ctx.currentTime + 0.005;
    const count = Math.floor(rnd(2, 6));
    for (let index = 0; index < count; index += 1) {
      eventNoise(layer, at + index * rnd(0.012, 0.045), { dur: rnd(0.003, 0.012), gain: rnd(0.025, 0.075), type: "highpass", freq: rnd(2200, 6800), q: 0.8, pan: rnd(-0.75, 0.75) });
    }
    eventTone(layer, at, { freq: rnd(90, 170), endFreq: 55, dur: 0.05, gain: 0.018, type: "triangle" });
  }

  function purrBreath(layer) {
    const at = ctx.currentTime + 0.01;
    eventNoise(layer, at, { dur: rnd(0.55, 0.95), gain: 0.008, type: "lowpass", freq: rnd(420, 720), q: 0.8, kind: "brown", pan: rnd(-0.2, 0.2) });
    eventTone(layer, at, { freq: 52, endFreq: 36, dur: rnd(0.45, 0.7), gain: 0.008, type: "triangle" });
  }

  function clockTick(layer) {
    const at = ctx.currentTime + 0.004;
    layer.clockTock = !layer.clockTock;
    const base = layer.clockTock ? 2150 : 1620;
    eventNoise(layer, at, { dur: 0.007, gain: 0.022, type: "highpass", freq: 1400, q: 0.9, pan: 0.06 });
    eventTone(layer, at, { freq: base, endFreq: base * 0.83, dur: 0.022, gain: 0.014, type: "square" });
  }

  function keyClick(layer) {
    const at = ctx.currentTime + 0.004;
    const count = Math.floor(rnd(1, 4));
    for (let index = 0; index < count; index += 1) {
      const start = at + index * rnd(0.03, 0.11);
      eventNoise(layer, start, { dur: rnd(0.008, 0.022), gain: rnd(0.014, 0.042), type: "bandpass", freq: rnd(1600, 3600), q: 1.7, pan: rnd(-0.4, 0.4) });
      eventTone(layer, start, { freq: rnd(130, 230), endFreq: 90, dur: 0.018, gain: 0.009, type: "triangle" });
    }
  }

  function fanPulse(layer) {
    const at = ctx.currentTime + 0.01;
    eventNoise(layer, at, { dur: rnd(0.6, 1.1), gain: 0.004, type: "lowpass", freq: rnd(240, 380), q: 0.7, kind: "pink", pan: rnd(-0.4, 0.4) });
  }

  function cabinThump(layer) {
    const at = ctx.currentTime + 0.02;
    eventTone(layer, at, { freq: rnd(58, 76), endFreq: rnd(42, 52), dur: rnd(0.7, 1.2), gain: 0.012, type: "sine", attack: 0.08 });
    eventNoise(layer, at, { dur: rnd(0.5, 0.9), gain: 0.008, type: "lowpass", freq: rnd(130, 220), q: 0.8, kind: "brown" });
  }

  function carDrop(layer) {
    const at = ctx.currentTime + 0.005;
    const pan = rnd(-0.8, 0.8);
    eventNoise(layer, at, { dur: rnd(0.025, 0.06), gain: rnd(0.016, 0.036), type: "lowpass", freq: rnd(700, 1300), q: 0.9, kind: "white", pan });
    eventTone(layer, at, { freq: rnd(190, 320), endFreq: rnd(110, 170), dur: rnd(0.03, 0.06), gain: 0.012, type: "triangle", pan });
  }

  function cityHorn(layer) {
    const at = ctx.currentTime + 0.02;
    eventTone(layer, at, { freq: rnd(360, 420), endFreq: rnd(300, 350), dur: rnd(0.35, 0.6), gain: 0.006, type: "triangle", pan: rnd(-0.8, 0.8) });
    eventTone(layer, at, { freq: rnd(470, 530), endFreq: rnd(410, 460), dur: rnd(0.28, 0.5), gain: 0.004, type: "sine" });
  }

  function pageTurn(layer) {
    const at = ctx.currentTime + 0.01;
    eventNoise(layer, at, { dur: rnd(0.12, 0.24), gain: 0.005, type: "highpass", freq: rnd(2300, 3600), q: 0.7, kind: "pink", pan: rnd(-0.5, 0.5) });
    eventNoise(layer, at + 0.02, { dur: 0.08, gain: 0.004, type: "bandpass", freq: 5200, q: 1.1 });
  }

  function windChime(layer) {
    const at = ctx.currentTime + 0.01;
    const scale = [523.25, 587.33, 659.25, 783.99, 880];
    const notes = Math.floor(rnd(2, 5));
    const pan = rnd(-0.75, 0.75);
    for (let index = 0; index < notes; index += 1) {
      const root = scale[Math.floor(rnd(0, scale.length))];
      const start = at + index * rnd(0.05, 0.2);
      eventTone(layer, start, { freq: root, dur: rnd(1.3, 2.8), gain: rnd(0.007, 0.018), type: "sine", pan, attack: 0.006 });
      eventTone(layer, start, { freq: root * 2.01, dur: rnd(0.6, 1.3), gain: 0.0035, type: "sine", pan, attack: 0.004 });
    }
  }

  function padSwell(layer) {
    const at = ctx.currentTime + 0.02;
    const root = rnd(106, 116);
    for (const ratio of [1, 1.5, 2.25]) {
      eventTone(layer, at, { freq: root * ratio, dur: rnd(6, 10), gain: ratio === 1 ? 0.006 : 0.0035, type: "sine", attack: 2.4 });
    }
  }

  function templeChime(layer) {
    const at = ctx.currentTime + 0.02;
    const root = rnd(128, 182);
    for (const [ratio, gain] of [[1, 0.018], [2.14, 0.009], [3.27, 0.005], [4.63, 0.0028]]) {
      eventTone(layer, at, { freq: root * ratio, dur: rnd(5.5, 9), gain, type: "sine", pan: rnd(-0.22, 0.22), attack: 0.008 });
    }
  }

  function addBase(layer, id) {
    const target = layer.proc;
    const add = nodes => layer.nodes.push(...nodes);
    const beatHz = Number(AMBIENT_CHANNEL_BY_ID[id]?.beatHz) || 0;
    if (beatHz) {
      add(binauralPair(beatHz, { target, gain: 0.016, carrier: 200 }));
    } else if (id === "rain_window") {
      add(noiseNode("white", { type: "bandpass", freq: 2600, q: 0.5, gain: 0.18, target }));
      add(noiseNode("pink", { type: "highpass", freq: 700, q: 0.6, gain: 0.055, target }));
    } else if (id === "thunderstorm") {
      add(noiseNode("white", { type: "bandpass", freq: 900, q: 0.55, gain: 0.17, target }));
      add(noiseNode("brown", { type: "lowpass", freq: 160, q: 0.8, gain: 0.14, target }));
      add(sine(44, { target, gain: 0.018 }));
    } else if (id === "fireplace") {
      add(noiseNode("brown", { type: "lowpass", freq: 230, q: 0.6, gain: 0.15, target }));
      add(noiseNode("pink", { type: "bandpass", freq: 780, q: 1.2, gain: 0.025, target }));
    } else if (id === "ocean_waves") {
      const surf = noiseNode("pink", { type: "lowpass", freq: 820, q: 0.55, gain: 0.13, target });
      add(surf);
      /* v5.43 (AUDIT-W3): прилив раньше висел неподключённым узлом — теперь LFO
         действительно качает громкость прибоя. */
      const waveAmp = surf[2];
      const lfo = ctx.createOscillator(); lfo.type = "sine"; lfo.frequency.value = rnd(0.09, 0.125);
      const depth = ctx.createGain(); depth.gain.value = 0.06;
      lfo.connect(depth);
      if (waveAmp?.gain) {
        try { depth.connect(waveAmp.gain); lfo.start(); layer.nodes.push(lfo, depth); } catch { /* LFO best-effort */ }
      }
      const trough = sine(52, { target, gain: 0.015 }); add(trough);
    } else if (id === "night_forest") {
      add(noiseNode("pink", { type: "bandpass", freq: 1500, q: 0.4, gain: 0.028, target }));
      add(sine(58, { target, gain: 0.006 }));
    } else if (id === "morning_birds") {
      add(noiseNode("pink", { type: "bandpass", freq: 2100, q: 0.45, gain: 0.034, target }));
    } else if (id === "cafe_ambience") {
      for (const [freq, q, gain] of [[320, 1.8, 0.035], [760, 2.2, 0.026], [1420, 2.5, 0.015]]) {
        add(noiseNode("pink", { type: "bandpass", freq, q, gain, target }));
      }
      add(sine(112, { target, gain: 0.006 }));
    } else if (id === "night_train") {
      add(sine(65, { target, gain: 0.026 }));
      add(noiseNode("brown", { type: "lowpass", freq: 260, q: 0.7, gain: 0.08, target }));
      add(noiseNode("pink", { type: "bandpass", freq: 1150, q: 0.6, gain: 0.018, target }));
    } else if (id === "mountain_wind") {
      const a = noiseNode("pink", { type: "bandpass", freq: 420, q: 5.5, gain: 0.055, target });
      const b = noiseNode("white", { type: "bandpass", freq: 640, q: 7, gain: 0.032, target });
      add(a); add(b);
      const oscA = sine(285, { target, gain: 0.008, type: "sine" });
      const oscB = sine(430, { target, gain: 0.006, type: "triangle" });
      add(oscA); add(oscB);
      for (const [index, nodes] of [[0, a], [1, b]]) {
        const lfo = ctx.createOscillator(); lfo.frequency.value = rnd(0.045, 0.085); const amp = ctx.createGain(); amp.gain.value = index ? 130 : 95;
        lfo.connect(amp); if (nodes[1]) amp.connect(nodes[1].frequency); try { lfo.start(); } catch { /* уже запущен */ } layer.nodes.push(lfo, amp);
      }
    } else if (id === "forest_stream") {
      add(noiseNode("pink", { type: "bandpass", freq: 1250, q: 0.55, gain: 0.12, target }));
      add(noiseNode("white", { type: "highpass", freq: 2200, q: 0.6, gain: 0.028, target }));
      add(sine(86, { target, gain: 0.006 }));
    } else if (id === "vinyl_crackle") {
      add(noiseNode("brown", { type: "lowpass", freq: 2600, q: 0.4, gain: 0.035, target }));
      add(sine(50, { target, gain: 0.008 }));
    } else if (id === "singing_bowl") {
      add(noiseNode("pink", { type: "bandpass", freq: 900, q: 0.4, gain: 0.012, target }));
    } else if (id === "rain_forest") {
      add(noiseNode("pink", { type: "bandpass", freq: 2300, q: 0.48, gain: 0.09, target }));
      add(noiseNode("brown", { type: "lowpass", freq: 240, q: 0.6, gain: 0.055, target }));
      add(sine(63, { target, gain: 0.004 }));
    } else if (id === "rain_tent") {
      add(noiseNode("brown", { type: "lowpass", freq: 310, q: 0.7, gain: 0.1, target }));
      add(noiseNode("pink", { type: "bandpass", freq: 720, q: 1.9, gain: 0.038, target }));
      add(sine(92, { target, gain: 0.009 }));
    } else if (id === "waterfall") {
      add(noiseNode("pink", { type: "lowpass", freq: 1600, q: 0.5, gain: 0.13, target }));
      add(noiseNode("brown", { type: "lowpass", freq: 290, q: 0.65, gain: 0.12, target }));
      add(noiseNode("white", { type: "highpass", freq: 3200, q: 0.5, gain: 0.025, target }));
      add(sine(43, { target, gain: 0.01 }));
    } else if (id === "rustling_leaves") {
      add(noiseNode("pink", { type: "bandpass", freq: 1150, q: 1.3, gain: 0.034, target }));
      add(noiseNode("white", { type: "bandpass", freq: 2700, q: 1.1, gain: 0.012, target }));
    } else if (id === "winter_blizzard") {
      add(noiseNode("white", { type: "bandpass", freq: 760, q: 4.2, gain: 0.045, target }));
      add(noiseNode("pink", { type: "bandpass", freq: 430, q: 3.1, gain: 0.05, target }));
      add(sine(214, { target, gain: 0.005, type: "triangle" }));
    } else if (id === "night_owls") {
      add(noiseNode("pink", { type: "lowpass", freq: 520, q: 0.45, gain: 0.014, target }));
      add(sine(48, { target, gain: 0.005 }));
    } else if (id === "campfire") {
      add(noiseNode("brown", { type: "lowpass", freq: 430, q: 0.55, gain: 0.11, target }));
      add(noiseNode("pink", { type: "bandpass", freq: 1450, q: 1.1, gain: 0.018, target }));
      add(noiseNode("white", { type: "highpass", freq: 2500, q: 0.6, gain: 0.005, target }));
    } else if (id === "cat_purr") {
      const purr = noiseNode("brown", { type: "lowpass", freq: 250, q: 0.8, gain: 0.09, target });
      add(purr);
      if (purr[2]) {
        const lfo = ctx.createOscillator(); lfo.type = "sine"; lfo.frequency.value = 26;
        const depth = ctx.createGain(); depth.gain.value = 0.045;
        const breath = ctx.createOscillator(); breath.type = "sine"; breath.frequency.value = 0.22;
        const breathDepth = ctx.createGain(); breathDepth.gain.value = 0.018;
        lfo.connect(depth); depth.connect(purr[2].gain);
        breath.connect(breathDepth); breathDepth.connect(purr[2].gain);
        try { lfo.start(); breath.start(); } catch { /* уже запущен */ }
        layer.nodes.push(lfo, depth, breath, breathDepth);
      }
    } else if (id === "wall_clock") {
      add(noiseNode("brown", { type: "lowpass", freq: 520, q: 0.5, gain: 0.006, target }));
      add(sine(48, { target, gain: 0.002 }));
    } else if (id === "mech_keyboard") {
      add(noiseNode("pink", { type: "bandpass", freq: 860, q: 0.7, gain: 0.008, target }));
    } else if (id === "soft_fan") {
      add(noiseNode("pink", { type: "lowpass", freq: 620, q: 0.55, gain: 0.08, target }));
      add(noiseNode("white", { type: "bandpass", freq: 940, q: 0.4, gain: 0.025, target }));
      add(sine(118, { target, gain: 0.004 }));
    } else if (id === "airplane_cabin") {
      add(noiseNode("brown", { type: "lowpass", freq: 185, q: 0.7, gain: 0.12, target }));
      add(noiseNode("pink", { type: "bandpass", freq: 330, q: 0.8, gain: 0.038, target }));
      add(sine(72, { target, gain: 0.014 }));
      add(sine(144, { target, gain: 0.004 }));
    } else if (id === "rain_car") {
      add(noiseNode("brown", { type: "lowpass", freq: 215, q: 0.65, gain: 0.1, target }));
      add(noiseNode("white", { type: "bandpass", freq: 1250, q: 1.1, gain: 0.022, target }));
      add(sine(55, { target, gain: 0.008 }));
    } else if (id === "city_night") {
      add(noiseNode("brown", { type: "lowpass", freq: 330, q: 0.6, gain: 0.06, target }));
      add(noiseNode("pink", { type: "bandpass", freq: 820, q: 0.6, gain: 0.017, target }));
      add(sine(60, { target, gain: 0.006 }));
    } else if (id === "quiet_library") {
      add(noiseNode("pink", { type: "lowpass", freq: 720, q: 0.45, gain: 0.009, target }));
      add(sine(49, { target, gain: 0.003 }));
    } else if (id === "wind_chimes") {
      add(noiseNode("pink", { type: "bandpass", freq: 930, q: 0.55, gain: 0.01, target }));
      add(noiseNode("white", { type: "highpass", freq: 3100, q: 0.5, gain: 0.0035, target }));
    } else if (id === "deep_pad") {
      add(sine(55, { target, gain: 0.011 }));
      add(sine(82.5, { target, gain: 0.007, type: "sine", detune: -3 }));
      add(sine(123.75, { target, gain: 0.0045, type: "sine", detune: 4 }));
      add(noiseNode("pink", { type: "lowpass", freq: 420, q: 0.4, gain: 0.008, target }));
    } else if (id === "brown_noise") {
      add(noiseNode("brown", { type: "lowpass", freq: 460, q: 0.35, gain: 0.15, target }));
      add(noiseNode("brown", { type: "lowpass", freq: 980, q: 0.25, gain: 0.055, target }));
    } else if (id === "pink_noise") {
      add(noiseNode("pink", { type: "lowpass", freq: 6200, q: 0.3, gain: 0.105, target }));
      add(noiseNode("pink", { type: "highpass", freq: 190, q: 0.35, gain: 0.03, target }));
    } else if (id === "rain_roof") {
      add(noiseNode("brown", { type: "lowpass", freq: 340, q: 0.55, gain: 0.075, target }));
      add(noiseNode("white", { type: "bandpass", freq: 3300, q: 1.2, gain: 0.032, target }));
      add(sine(74, { target, gain: 0.006 }));
    } else if (id === "underwater") {
      add(noiseNode("pink", { type: "lowpass", freq: 280, q: 0.7, gain: 0.13, target }));
      add(noiseNode("brown", { type: "lowpass", freq: 120, q: 0.8, gain: 0.09, target }));
      add(sine(38, { target, gain: 0.012, detune: -4 }));
    } else if (id === "frogs_pond") {
      add(noiseNode("pink", { type: "bandpass", freq: 480, q: 1.6, gain: 0.026, target }));
      add(noiseNode("brown", { type: "lowpass", freq: 190, q: 0.6, gain: 0.052, target }));
      add(sine(214, { target, gain: 0.004, type: "triangle" }));
    } else if (id === "summer_meadow") {
      add(noiseNode("pink", { type: "highpass", freq: 2600, q: 0.45, gain: 0.02, target }));
      add(noiseNode("brown", { type: "lowpass", freq: 210, q: 0.5, gain: 0.035, target }));
      add(sine(190, { target, gain: 0.004, type: "sine" }));
    } else if (id === "page_turns") {
      add(noiseNode("pink", { type: "bandpass", freq: 1800, q: 0.9, gain: 0.014, target }));
      add(noiseNode("white", { type: "highpass", freq: 4200, q: 0.5, gain: 0.003, target }));
      add(sine(60, { target, gain: 0.002 }));
    } else if (id === "boiling_kettle") {
      add(noiseNode("white", { type: "bandpass", freq: 1400, q: 0.8, gain: 0.022, target }));
      add(noiseNode("brown", { type: "lowpass", freq: 220, q: 0.6, gain: 0.06, target }));
      add(sine(118, { target, gain: 0.004, type: "triangle" }));
    } else if (id === "harbor_seagulls") {
      add(noiseNode("white", { type: "bandpass", freq: 1800, q: 0.6, gain: 0.023, target }));
      add(noiseNode("pink", { type: "lowpass", freq: 400, q: 0.55, gain: 0.055, target }));
      add(sine(210, { target, gain: 0.003, type: "triangle" }));
    } else if (id === "city_tram") {
      add(noiseNode("brown", { type: "lowpass", freq: 180, q: 0.65, gain: 0.1, target }));
      add(noiseNode("pink", { type: "bandpass", freq: 900, q: 1.4, gain: 0.018, target }));
      add(sine(52, { target, gain: 0.01 }));
    } else if (id === "white_velvet") {
      add(noiseNode("brown", { type: "lowpass", freq: 700, q: 0.32, gain: 0.12, target }));
      add(noiseNode("pink", { type: "lowpass", freq: 2800, q: 0.25, gain: 0.045, target }));
      add(sine(196, { target, gain: 0.0015, type: "sine", detune: 5 }));
    } else if (id === "binaural_focus") {
      add(binauralPair(10, { target, gain: 0.016, carrier: 205 }));
      add(noiseNode("pink", { type: "lowpass", freq: 900, q: 0.28, gain: 0.008, target }));
    } else if (id === "distant_thunder") {
      add(noiseNode("brown", { type: "lowpass", freq: 90, q: 0.8, gain: 0.12, target }));
      add(noiseNode("pink", { type: "lowpass", freq: 300, q: 0.5, gain: 0.038, target }));
      add(sine(35, { target, gain: 0.016 }));
    } else if (id === "creek_stones") {
      add(noiseNode("pink", { type: "bandpass", freq: 1600, q: 0.7, gain: 0.055, target }));
      add(noiseNode("white", { type: "highpass", freq: 3000, q: 0.5, gain: 0.018, target }));
      add(sine(92, { target, gain: 0.004 }));
    } else if (id === "bamboo_forest") {
      add(noiseNode("pink", { type: "bandpass", freq: 900, q: 6, gain: 0.03, target }));
      add(noiseNode("white", { type: "bandpass", freq: 2200, q: 3.4, gain: 0.012, target }));
      add(sine(150, { target, gain: 0.004, type: "triangle" }));
    } else if (id === "spaceship_hum") {
      add(sine(55, { target, gain: 0.018 }));
      add(sine(110, { target, gain: 0.009, type: "triangle" }));
      add(sine(165, { target, gain: 0.004, type: "sine", detune: 6 }));
      add(noiseNode("brown", { type: "lowpass", freq: 120, q: 0.5, gain: 0.045, target }));
    } else if (id === "cave_drops") {
      add(noiseNode("pink", { type: "lowpass", freq: 400, q: 0.55, gain: 0.018, target }));
      add(noiseNode("white", { type: "bandpass", freq: 2400, q: 3.2, gain: 0.009, target }));
      add(sine(70, { target, gain: 0.004 }));
    } else if (id === "desert_wind") {
      add(noiseNode("white", { type: "bandpass", freq: 550, q: 4, gain: 0.045, target }));
      add(noiseNode("pink", { type: "bandpass", freq: 320, q: 2.4, gain: 0.052, target }));
      add(sine(190, { target, gain: 0.003, type: "triangle" }));
    } else if (id === "temple_bells") {
      add(noiseNode("pink", { type: "lowpass", freq: 520, q: 0.45, gain: 0.008, target }));
      add(sine(52, { target, gain: 0.003 }));
    }
  }

  const EVENT_PLANS = Object.freeze({
    rain_window: { fn: droplet, every: [0.15, 0.52] },
    thunderstorm: { fn: thunder, every: [12, 22] },
    rain_forest: { fn: forestDrip, every: [0.3, 1.05] },
    rain_tent: { fn: tentDrip, every: [0.24, 0.86] },
    waterfall: { fn: cascadeSpray, every: [0.42, 1.2] },
    night_forest: { fn: cricket, every: [0.55, 1.6] },
    morning_birds: { fn: bird, every: [0.8, 2.3] },
    rustling_leaves: { fn: leafRustle, every: [0.75, 2.1] },
    winter_blizzard: { fn: blizzardGust, every: [1.8, 3.8] },
    night_owls: { fn: owl, every: [4.5, 8.5] },
    fireplace: { fn: snap, every: [0.08, 0.42] },
    campfire: { fn: campfireSnap, every: [0.28, 1.2] },
    vinyl_crackle: { fn: vinylPop, every: [0.22, 1.15] },
    cat_purr: { fn: purrBreath, every: [3.2, 6.2] },
    wall_clock: { fn: clockTick, every: [1, 1] },
    mech_keyboard: { fn: keyClick, every: [0.16, 0.78] },
    soft_fan: { fn: fanPulse, every: [2.4, 5.2] },
    cafe_ambience: { fn: clink, every: [1.4, 3.8] },
    night_train: { fn: rail, every: [1.35, 1.35] },
    airplane_cabin: { fn: cabinThump, every: [3.2, 6.8] },
    rain_car: { fn: carDrop, every: [0.2, 0.7] },
    city_night: { fn: cityHorn, every: [8, 18] },
    quiet_library: { fn: pageTurn, every: [11, 24] },
    forest_stream: { fn: bubble, every: [0.12, 0.4] },
    singing_bowl: { fn: bowl, every: [10, 14] },
    wind_chimes: { fn: windChime, every: [2.2, 5.8] },
    deep_pad: { fn: padSwell, every: [8, 15] },
    temple_bells: { fn: templeChime, every: [8, 16] }
  });

  function scheduleEvents(layer, id) {
    const plan = EVENT_PLANS[id];
    if (!plan) return;
    const tick = () => {
      if (layer.stopped || disposed) return;
      try { plan.fn(layer); } catch { /* событие не критично */ }
      const [min, max] = plan.every;
      layer.timer = win?.setTimeout?.(tick, rnd(min, max) * 1000) || null;
    };
    const first = id === "singing_bowl" ? 300 : id === "wall_clock" ? 500 : rnd(240, 900);
    layer.timer = win?.setTimeout?.(tick, first) || null;
  }

  function stopDeck(layer) {
    if (!layer.deck) return;
    try { layer.deck.timer && win?.clearTimeout?.(layer.deck.timer); } catch { /* таймер уже снят */ }
    for (const entry of layer.deck.nodes || []) {
      try { entry.source.stop(); } catch { /* уже остановлен */ }
      try { entry.source.disconnect(); entry.gain.disconnect(); } catch { /* уже отключён */ }
    }
    layer.deck = null;
  }

  function startDeck(layer, audioBuffer) {
    if (!ctx || layer.stopped || !audioBuffer?.duration) return;
    stopDeck(layer);
    layer.mode = "loop";
    const nodes = [];
    let timer = null;
    let current = null;
    const cross = Math.min(AMBIENT_CROSSFADE_SECONDS, Math.max(0.35, audioBuffer.duration / 3));
    const period = Math.max(0.5, audioBuffer.duration - cross);
    const starts = ctx.currentTime + 0.03;
    const play = at => {
      if (!ctx || layer.stopped) return;
      const source = ctx.createBufferSource(); source.buffer = audioBuffer;
      const gain = ctx.createGain();
      const curveIn = new Float32Array(128); const curveOut = new Float32Array(128);
      for (let index = 0; index < 128; index += 1) {
        const t = index / 127;
        curveIn[index] = Math.sin(t * Math.PI / 2);
        curveOut[index] = Math.cos(t * Math.PI / 2);
      }
      gain.gain.setValueAtTime(0.0001, at);
      try { gain.gain.setValueCurveAtTime(curveIn, at, cross); } catch { gain.gain.linearRampToValueAtTime(1, at + cross); }
      if (current) {
        try {
          current.gain.gain.cancelScheduledValues?.(at);
          current.gain.gain.setValueAtTime(Math.max(0.0001, current.gain.gain.value), at);
          current.gain.gain.setValueCurveAtTime(curveOut, at, cross);
        } catch { /* конец деки best-effort */ }
      }
      source.connect(gain); gain.connect(layer.deckGain);
      try { source.start(at, 0); } catch { return; }
      const entry = { source, gain, at };
      nodes.push(entry);
      current = entry;
      try { source.stop(at + audioBuffer.duration + 0.02); } catch { /* уже остановлен */ }
      /* v5.43 (AUDIT-W3): отыгравшая дека отключается и уходит из очереди. */
      source.onended = () => {
        try { source.disconnect(); gain.disconnect(); } catch { /* уже отключены */ }
        const index = nodes.indexOf(entry);
        if (index >= 0) nodes.splice(index, 1);
        if (current === entry) current = null;
      };
      /* v5.45 (TASK 5.5): следующий проход планируем от точных часов Web Audio (at + period)
         и просыпаемся за 250 мс до него, чтобы троттлинг таймеров в фоне не рвал луп. */
      const nextAt = at + period;
      const lead = Math.max(0, nextAt - ctx.currentTime - 0.25);
      timer = win?.setTimeout?.(() => {
        if (!ctx || layer.stopped) return;
        play(Math.max(nextAt, ctx.currentTime + 0.02));
      }, lead * 1000) || null;
    };
    layer.deck = { nodes, get timer() { return timer; }, set timer(value) { timer = value; } };
    /* объект-геттер выше не хранит timer в nodes; ведём отдельный указатель */
    const deck = layer.deck;
    Object.defineProperty(deck, "timer", { configurable: true, get: () => timer, set: value => { timer = value; } });
    layer.deckGain.gain.setValueAtTime(1, ctx.currentTime);
    try { layer.procGain.gain.setTargetAtTime(0.08, ctx.currentTime, 0.15); } catch { layer.procGain.gain.value = 0.08; }
    play(starts);
  }

  async function tryLoop(layer, id) {
    if (!ctx || layer.stopped || AMBIENT_CHANNEL_BY_ID[id]?.synthOnly) return;
    try {
      const bytes = await loopArrayBuffer(id, win, fetchImpl);
      if (!bytes || layer.stopped || !ctx) return;
      const audioBuffer = await ctx.decodeAudioData(bytes.slice(0));
      if (!audioBuffer || layer.stopped) return;
      startDeck(layer, audioBuffer);
      state();
    } catch { /* нет файла — остаётся процедурная модель */ }
  }

  function startLayer(id, gain = 1) {
    const c = ensure();
    if (!c || layers.has(id) || !AMBIENT_CHANNEL_BY_ID[id]) return false;
    const out = c.createGain();
    const procGain = c.createGain();
    const deckGain = c.createGain();
    /* v5.45 (TASK 5.3): стартуем с нуля и даём 120 мс атаки — раньше out.gain.value
       сразу был равен gain, а noiseNode/osc стартовали на полном уровне → щелчок. */
    const target = clamp01(gain);
    const startAt = c.currentTime;
    try { out.gain.setValueAtTime(0.0001, startAt); } catch { out.gain.value = 0.0001; }
    procGain.gain.value = 1;
    deckGain.gain.value = 1;
    procGain.connect(out); deckGain.connect(out); out.connect(master);
    const layer = { id, group: out, proc: procGain, procGain, deckGain, gain: clamp01(gain), nodes: [], stopped: false, timer: null, deck: null, mode: "procedural" };
    layers.set(id, layer);
    addBase(layer, id);
    scheduleEvents(layer, id);
    try { out.gain.linearRampToValueAtTime(target, startAt + 0.12); } catch { out.gain.value = target; }
    void tryLoop(layer, id);
    state();
    /* v5.46: старт канала — одна запись о переходе, без частоты слайдеров. */
    try { recordDiagEvent("audio", "amb", `start ${layers.size}`); } catch { /* журнал не критичен */ }
    return true;
  }

  function stopLayer(id) {
    const layer = layers.get(id);
    if (!layer) return false;
    layer.stopped = true;
    layers.delete(id);
    try { recordDiagEvent("audio", "amb", `stop ${layers.size}`); } catch { /* журнал не критичен */ }
    if (layer.timer) { try { win?.clearTimeout?.(layer.timer); } catch { /* уже снят */ } }
    try {
      const now = ctx.currentTime;
      const fadeStart = value => { const from = Math.max(0.0001, Number(value) || 0.0001); return from; };
      /* v5.45 (TASK 5.4): cancelAndHoldAtTime, затем честная 0.35 с огибающая вниз.
         Раньше stopDeck(layer) рубил файловую деку на полной амплитуде до фейда → поп. */
      if (typeof layer.group.gain.cancelAndHoldAtTime === "function") layer.group.gain.cancelAndHoldAtTime(now);
      else layer.group.gain.cancelScheduledValues?.(now);
      layer.group.gain.setValueAtTime(fadeStart(layer.group.gain.value), now);
      layer.group.gain.linearRampToValueAtTime(0, now + 0.35);
      for (const entry of layer.deck?.nodes || []) {
        const g = entry?.gain?.gain;
        if (!g) continue;
        try {
          if (typeof g.cancelAndHoldAtTime === "function") g.cancelAndHoldAtTime(now);
          else g.cancelScheduledValues?.(now);
          g.setValueAtTime(fadeStart(g.value), now);
          g.linearRampToValueAtTime(0, now + 0.35);
        } catch { /* огибающая деки best-effort */ }
      }
    } catch { /* огибающая best-effort */ }
    const nodes = layer.nodes.slice();
    win?.setTimeout?.(() => {
      /* v5.45 (TASK 5.4): дека останавливается только после того, как отзвучал фейд. */
      stopDeck(layer);
      for (const node of nodes) { try { node.stop?.(); } catch { /* уже остановлен */ } try { node.disconnect?.(); } catch { /* уже отключён */ } }
      try { layer.group.disconnect(); layer.procGain.disconnect(); layer.deckGain.disconnect(); } catch { /* уже отключены */ }
    }, 500);
    state();
    return true;
  }

  function setLayerGain(id, gain) {
    const layer = layers.get(id);
    if (!layer || !ctx) return false;
    layer.gain = clamp01(gain);
    try { layer.group.gain.setTargetAtTime(layer.gain, ctx.currentTime, 0.05); }
    catch { layer.group.gain.value = layer.gain; }
    state();
    return true;
  }

  function sync(mix) {
    if (disposed) return [];
    const rows = sanitizeAmbientMix(mix);
    const wanted = new Map(rows.map(row => [row.id, row.gain]));
    for (const id of [...layers.keys()]) if (!wanted.has(id)) stopLayer(id);
    for (const row of rows) {
      if (!layers.has(row.id)) startLayer(row.id, row.gain);
      else setLayerGain(row.id, row.gain);
    }
    state();
    return rows;
  }

  function setVolume(value) {
    volume = clamp01(value);
    if (master && ctx) { try { master.gain.setTargetAtTime(volume, ctx.currentTime, 0.05); } catch { master.gain.value = volume; } }
    state();
    return volume;
  }

  /* v5.43 (AUDIT-W3): плавное приглушение 0..1 — 0 на записи, 0.12 под аудиокнигу. */
  function setDuckMultiplier(multiplier, rampSec = 0.25) {
    const target = Math.max(0, Math.min(1, Number(multiplier)));
    if (!duckGain || !ctx || !Number.isFinite(target)) return false;
    const seconds = Math.max(0, Number(rampSec) || 0);
    try {
      duckGain.gain.cancelScheduledValues?.(ctx.currentTime);
      duckGain.gain.setValueAtTime(Math.max(0, Number(duckGain.gain.value) || 0), ctx.currentTime);
      duckGain.gain.linearRampToValueAtTime(target, ctx.currentTime + seconds);
      return true;
    } catch { duckGain.gain.value = target; return false; }
  }

  function fadeMaster(seconds = AMBIENT_SLEEP_FADE_SECONDS, to = 0.0001) {
    if (!fadeGain || !ctx) return false;
    try {
      fadeGain.gain.cancelScheduledValues?.(ctx.currentTime);
      fadeGain.gain.setValueAtTime(Math.max(0.0001, fadeGain.gain.value), ctx.currentTime);
      fadeGain.gain.linearRampToValueAtTime(Math.max(0.0001, to), ctx.currentTime + Math.max(0.01, Number(seconds) || 0));
      return true;
    } catch { return false; }
  }

  function cancelFade() {
    if (!fadeGain || !ctx) return false;
    try {
      fadeGain.gain.cancelScheduledValues?.(ctx.currentTime);
      fadeGain.gain.setValueAtTime(1, ctx.currentTime);
      return true;
    } catch { return false; }
  }

  function pause() {
    if (!ctx) return false;
    try { void ctx.suspend(); return true; } catch { return false; }
  }
  function resume() {
    if (!ctx) return false;
    try { void ctx.resume(); return true; } catch { return false; }
  }
  function clear() {
    for (const id of [...layers.keys()]) stopLayer(id);
    cancelFade();
  }
  function level() {
    if (!analyser) return 0;
    try {
      const data = new Uint8Array(analyser.fftSize);
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (const value of data) sum += Math.abs(value - 128);
      return Math.min(1, sum / data.length / 38);
    } catch { return 0; }
  }
  function reloadLoop(id) {
    const layer = layers.get(id);
    if (!layer) return false;
    stopDeck(layer);
    try { layer.procGain.gain.setTargetAtTime(1, ctx.currentTime, 0.12); } catch { layer.procGain.gain.value = 1; }
    layer.mode = "procedural";
    void tryLoop(layer, id);
    return true;
  }
  function destroy() {
    disposed = true;
    clear();
    try { ctx?.close?.(); } catch { /* уже закрыт */ }
    ctx = null; master = null; duckGain = null; fadeGain = null; analyser = null;
  }

  return { sync, startLayer, stopLayer, setLayerGain, setVolume, setDuckMultiplier, fadeMaster, cancelFade, pause, resume, clear, level, reloadLoop, destroy, getContext: () => ctx, get active() { return [...layers.keys()]; } };
}
