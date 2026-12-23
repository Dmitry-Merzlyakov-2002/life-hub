
/* v4.6 MONOLITH (v4.5 → .m4a): каталог звуков природы «Atmosphere».
   Чистые данные + чистые функции: без DOM, без AudioContext — поэтому
   каталог импортируется и в браузере, и в Node-тестах.
   18 слоёв в 5 категориях, 10 готовых пресетов и до 6 пользовательских миксов. */

export const AMBIENCE_STORAGE_KEY = "hub_ambience_presets_v1";
export const AMBIENCE_MAX_LAYERS = 5;
export const AMBIENCE_MAX_USER_PRESETS = 6;
export const SLEEP_TIMER_MINUTES = Object.freeze([0, 15, 30, 45, 60]);

export const AMBIENCE_CATEGORIES = Object.freeze([
  { id: "rain", name: "Дождь" },
  { id: "water", name: "Океан и вода" },
  { id: "forest", name: "Лес и ветер" },
  { id: "fire", name: "Огонь и уют" },
  { id: "road", name: "Дорога и Зона" }
]);

/* file — путь к «родной» записи; если файла нет, звук синтезируется процедурно. */
export const AMBIENCE_LAYERS = Object.freeze([
  { id: "rain", cat: "rain", name: "Дождь", file: "./audio/ambience/rain.m4a", fallback: "./audio/ambience/rain.mp3", gain: 0.5 },
  { id: "heavy_rain", cat: "rain", name: "Ливень", file: "./audio/ambience/heavy_rain.m4a", fallback: "./audio/ambience/heavy_rain.mp3", gain: 0.55 },
  { id: "thunder", cat: "rain", name: "Гроза", file: "./audio/ambience/thunder.m4a", fallback: "./audio/ambience/thunder.mp3", gain: 0.42 },
  { id: "tent_rain", cat: "rain", name: "Дождь по тенту", file: "./audio/ambience/tent_rain.m4a", fallback: "./audio/ambience/tent_rain.mp3", gain: 0.46 },

  { id: "waves", cat: "water", name: "Волны", file: "./audio/ambience/waves.m4a", fallback: "./audio/ambience/waves.mp3", gain: 0.5 },
  { id: "seagulls", cat: "water", name: "Чайки", file: "./audio/ambience/seagulls.m4a", fallback: "./audio/ambience/seagulls.mp3", gain: 0.3 },
  { id: "stream", cat: "water", name: "Ручей", file: "./audio/ambience/stream.m4a", fallback: "./audio/ambience/stream.mp3", gain: 0.46 },
  { id: "waterfall", cat: "water", name: "Водопад", file: "./audio/ambience/waterfall.m4a", fallback: "./audio/ambience/waterfall.mp3", gain: 0.52 },

  { id: "forest_wind", cat: "forest", name: "Ветер в лесу", file: "./audio/ambience/forest_wind.m4a", fallback: "./audio/ambience/forest_wind.mp3", gain: 0.44 },
  { id: "birds", cat: "forest", name: "Птицы", file: "./audio/ambience/birds.m4a", fallback: "./audio/ambience/birds.mp3", gain: 0.34 },
  { id: "crickets", cat: "forest", name: "Сверчки", file: "./audio/ambience/crickets.m4a", fallback: "./audio/ambience/crickets.mp3", gain: 0.32 },
  { id: "leaves", cat: "forest", name: "Шелест листвы", file: "./audio/ambience/leaves.m4a", fallback: "./audio/ambience/leaves.mp3", gain: 0.38 },

  { id: "campfire", cat: "fire", name: "Костёр", file: "./audio/ambience/campfire.m4a", fallback: "./audio/ambience/campfire.mp3", gain: 0.48 },
  { id: "fireplace", cat: "fire", name: "Камин", file: "./audio/ambience/fireplace.m4a", fallback: "./audio/ambience/fireplace.mp3", gain: 0.46 },
  { id: "coffee_shop", cat: "fire", name: "Кофейня", file: "./audio/ambience/coffee_shop.m4a", fallback: "./audio/ambience/coffee_shop.mp3", gain: 0.38 },
  { id: "vinyl", cat: "fire", name: "Винил", file: "./audio/ambience/vinyl.m4a", fallback: "./audio/ambience/vinyl.mp3", gain: 0.34 },

  { id: "train", cat: "road", name: "Ночной поезд", file: "./audio/ambience/train.m4a", fallback: "./audio/ambience/train.mp3", gain: 0.5 },
  { id: "zone_drone", cat: "road", name: "Гул Зоны", file: "./audio/ambience/zone_drone.m4a", fallback: "./audio/ambience/zone_drone.mp3", gain: 0.4 }
]);

export const AMBIENCE_PRESETS = Object.freeze([
  { id: "storm", name: "Гроза за окном", layers: ["heavy_rain", "thunder", "tent_rain"] },
  { id: "campfire_river", name: "Ночной костёр у реки", layers: ["campfire", "stream", "crickets"] },
  { id: "sunset_beach", name: "Пляж на закате", layers: ["waves", "seagulls"] },
  { id: "night_train", name: "Ночной поезд", layers: ["train", "rain"] },
  { id: "zone_camp", name: "Привал у Кордона", layers: ["zone_drone", "campfire", "forest_wind"] },
  { id: "coffee_rain", name: "Кофейня под дождём", layers: ["coffee_shop", "rain", "vinyl"] },
  { id: "morning_forest", name: "Утренний лес", layers: ["birds", "forest_wind", "stream"] },
  { id: "fireplace_vinyl", name: "Камин и старый винил", layers: ["fireplace", "vinyl", "rain"] },
  { id: "waterfall_gorge", name: "Водопад в ущелье", layers: ["waterfall", "leaves", "birds"] },
  { id: "fog_road", name: "Дорога в тумане", layers: ["tent_rain", "forest_wind", "zone_drone"] }
]);

export const AMBIENCE_LAYER_IDS = Object.freeze(AMBIENCE_LAYERS.map(layer => layer.id));
export const AMBIENCE_LAYER_BY_ID = Object.freeze(Object.fromEntries(AMBIENCE_LAYERS.map(layer => [layer.id, layer])));

export function ambienceLayer(id) {
  return AMBIENCE_LAYER_BY_ID[String(id)] || null;
}

export function ambienceByCategory(cat) {
  return AMBIENCE_LAYERS.filter(layer => layer.cat === cat);
}

export function resolveCategory(cat) {
  return AMBIENCE_CATEGORIES.find(category => category.id === cat) || null;
}

/* Микс: только известные id, без повторов, не больше пяти слоёв. */
export function sanitizeMix(ids) {
  const out = [];
  for (const raw of Array.isArray(ids) ? ids : []) {
    const id = String(raw);
    if (AMBIENCE_LAYER_BY_ID[id] && !out.includes(id) && out.length < AMBIENCE_MAX_LAYERS) out.push(id);
  }
  return out;
}

export function isMixFull(ids) {
  return sanitizeMix(ids).length >= AMBIENCE_MAX_LAYERS;
}

export function toggleMix(ids, id) {
  const next = sanitizeMix(ids);
  if (!AMBIENCE_LAYER_BY_ID[String(id)]) return next;
  const index = next.indexOf(String(id));
  if (index >= 0) next.splice(index, 1);
  else if (next.length < AMBIENCE_MAX_LAYERS) next.push(String(id));
  return next;
}

export function presetById(id) {
  return AMBIENCE_PRESETS.find(preset => preset.id === String(id)) || null;
}

/* Пользовательские пресеты: валидируем то, что лежит в localStorage. */
export function sanitizeUserPreset(value) {
  if (!value || typeof value !== "object") return null;
  const name = String(value.name || "").trim().slice(0, 40);
  const layers = sanitizeMix(value.layers);
  if (!name || !layers.length) return null;
  return { id: String(value.id || `user_${name.toLowerCase().replace(/[^a-zа-я0-9]+/gi, "_")}`).slice(0, 60), name, layers, user: true };
}

export function readUserPresets(storage) {
  try {
    const raw = storage?.getItem?.(AMBIENCE_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.map(sanitizeUserPreset).filter(Boolean).slice(0, AMBIENCE_MAX_USER_PRESETS);
  } catch { return []; }
}

export function writeUserPresets(storage, presets) {
  const clean = (Array.isArray(presets) ? presets : []).map(sanitizeUserPreset).filter(Boolean).slice(0, AMBIENCE_MAX_USER_PRESETS);
  try { storage?.setItem?.(AMBIENCE_STORAGE_KEY, JSON.stringify(clean)); } catch { /* приватный режим — просто не сохраняем */ }
  return clean;
}

/* Сохраняем микс; одноимённый пресет перезаписываем, лишние вытесняем. */
export function saveUserPreset(storage, name, layers) {
  const preset = sanitizeUserPreset({ name, layers, id: undefined });
  if (!preset) return { ok: false, reason: "empty", presets: readUserPresets(storage) };
  const current = readUserPresets(storage).filter(item => item.name.toLowerCase() !== preset.name.toLowerCase());
  const presets = writeUserPresets(storage, [preset, ...current]);
  return { ok: true, preset, presets };
}

export function deleteUserPreset(storage, id) {
  const presets = writeUserPresets(storage, readUserPresets(storage).filter(item => item.id !== String(id)));
  return { presets };
}

/* Таймер сна: минуты -> секунды (0 = выключен). */
export function sleepTimerSeconds(minutes) {
  const value = Number(minutes);
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.round(Math.min(value, 600) * 60);
}

export function sleepTimerLabel(minutes) {
  const seconds = sleepTimerSeconds(minutes);
  if (!seconds) return "Выкл";
  const mins = Math.round(seconds / 60);
  return `${mins} мин`;
}

export function presetSummary(preset) {
  const layers = sanitizeMix(preset?.layers).map(id => AMBIENCE_LAYER_BY_ID[id].name);
  return layers.join(" · ");
}



