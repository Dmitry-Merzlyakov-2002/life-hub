import { normalizeTypography, normalizeModulePrefs, applyTypography, saveTypography, readPreference, TYPOGRAPHY_LS } from "./module_settings.js";
/* v4.0 MONOLITH — лаунчер личного офлайн-комплекса.
   Инварианты:
   - приложение всегда стартует в Английском Ридере; Хаб — отдельный слой поверх;
   - тяжёлые модули подключаются только динамическим import() по клику, с кэшем экземпляра;
   - каждый модуль живёт в своей теме: documentElement.dataset.module + данные из settings.moduleThemes;
   - вся разметка строится через createElement / textContent (Zero-XSS);
   - «Цитата дня» показывается ровно один раз за календарные сутки. */

import {
  THEME_IDS, THEME_LABELS, MODULE_IDS, DEFAULT_MODULE_THEMES, MODULE_THEMES_LS,
  MODULE_MODES_LS, getModuleTheme, setModuleTheme, normalizeModuleThemes,
  getModuleMode, setModuleMode, toggleModuleMode, normalizeModuleModes, THEME_DEFAULT_MODE,
  syncBus, ensurePersistentStorage, isIosLike, isStandaloneDisplay, shouldShowHomeScreenBanner,
  readStorageStatus, resolveModuleLook, SAFARI_BANNER_DISMISS_LS, SAFARI_BANNER_TEXT,
  readTrashItems, removeTrashItem, clearTrash, filterTrashItems, trashDaysRemaining,
  recordDiagEvent, readDiagLog, clearDiagLog, formatDiagReport,
  readGentleEnglish, writeGentleEnglish, readKnownWords
} from "./storage.js";
import { createCloudSync, unifiedSyncStatus } from "./cloud_sync.js";
import {
  collectLocalSection, mergeSyncPayload, clearSyncedLocalData, backupNudgeDue, LAST_BACKUP_LS,
  /* v5.84: «Экран дня» сверяется с живым Планнером и надгробиями. */
  reconcileDayScreenTasks, readTaskTombstones, readHabitTombstones, filterTombstoned, recordTaskTombstone
} from "./sync_merge.js";
import { playback } from "./playback_controller.js";
import { cleanWikiGloss } from "./dictionary.js";
import {
  buildBackupEntries, restoreAmbientLoopsFromArchive, restoreEnBooksFromArchive, createZipBlob, readUsbBackupState, writeUsbBackupState, usbBackupDue, applyUsbExtraPrefs,
  shouldRemindUsbBackup, usbBannerPlacement, registerBackupProvider, USB_INTERVAL_OPTIONS, USB_SNOOZE_MS,
  BACKUP_FILENAME, localDayKey, readJsonLS, writeJsonLS,
  loadAllBackupProviders, getBackupProvider, getBackupProviders, backupEntryName, BACKUP_SECTIONS, importResultCount,
  checkBackupCompat, USB_LAST_TS_LS, buildDataDiagnostics, dataDiagnosticsSummary, APP_VERSION,
  readBackupHealth, backupHealthHidden, hideBackupHealth
} from "./backup_usb.js";
import { ZipArchive } from "./zip.js";
import { createUiIcon, createHubIcon, createUiArrowSvg } from "./ui_icons.js";
/* v5.70: двойная иконка «Учебники» — своя SVG-сборка на createElementNS. */
import { createDualTextbookIcon } from "./icons.js";
import { mountQuickCapture, parseLaunchAction } from "./quick_capture.js";
import { getDailyC1PhraseForDate } from "./daily_phrases.js";
import { buildMaintenancePanel, SHELL_CACHE } from "./offline.js";
import { createAppFooter } from "./profile.js";
import { buildMusicControl } from "./sound_controls.js";
import { PACK_FILES, loadPackJson, normalizeQuotes, pickDailyQuoteAvoiding, dayNumberFromKey } from "./packs.js";
import { createDayChangeWatcher } from "./time.js";

export { getModuleTheme, setModuleTheme, normalizeModuleThemes, shouldRemindUsbBackup, MODULE_IDS, DEFAULT_MODULE_THEMES };

/* v4.4: единая палитра theme-color для всех 12 вариантов (6 тем × День/Ночь).
   Значения совпадают с --bg соответствующей темы в themes.css, поэтому адресная строка
   мобильного браузера больше не прыгает между чёрным и бежевым при смене темы. */
export const THEME_META_COLORS = Object.freeze({
  "rammstein:dark": "#000000",
  "rammstein:light": "#ece7e1",
  "rusty-parchment:light": "#f2e8d5",
  "rusty-parchment:dark": "#1a1510",
  "rusty-lake:dark": "#0f1715",
  "rusty-lake:light": "#e6efe9",
  "midnight-glow:dark": "#0b0c10",
  "midnight-glow:light": "#e8f1f6",
  "editorial-light:light": "#f6f2ea",
  "editorial-light:dark": "#14130f",
  "stalker-pda:dark": "#0b0f0c",
  "stalker-pda:light": "#e7eadc"
});

export function themeMetaColor(theme, mode) {
  const key = `${String(theme || "rammstein")}:${mode === "light" ? "light" : "dark"}`;
  return THEME_META_COLORS[key] || THEME_META_COLORS["rammstein:dark"];
}

/* v5.91: статус-бар телефона. Часть Android PWA не замечает правку content у
   старого тега, поэтому при смене цвета тег вставляется заново. html/body
   красятся синхронно: это фон под safe-area при viewport-fit=cover. */
export function syncThemeMetaColor(color, doc = globalThis.document) {
  const value = String(color || "").trim();
  if (!doc || !value) return false;
  const metas = Array.from(doc.querySelectorAll?.('meta[name="theme-color"]:not([media])') || []);
  const meta = metas[0] || doc.querySelector?.('meta[name="theme-color"]') || null;
  const changed = !meta || meta.getAttribute?.("content") !== value;
  if (meta) meta.setAttribute("content", value);
  if ((changed || metas.length > 1) && doc.head?.append && doc.createElement) {
    const fresh = doc.createElement("meta");
    fresh.setAttribute("name", "theme-color");
    fresh.setAttribute("content", value);
    doc.head.append(fresh);
    for (const old of metas.length ? metas : [meta]) old?.remove?.();
  }
  if (doc.documentElement?.style) doc.documentElement.style.backgroundColor = value;
  if (doc.body?.style) doc.body.style.backgroundColor = value;
  return changed;
}

/* v5.0: четыре приветствия по локальному времени и короткая дата без многоточий. */
export function hubGreetingPart(date = new Date()) {
  const hours = Number(date?.getHours?.() ?? 12);
  if (hours >= 5 && hours <= 11) return "Доброе утро";
  if (hours >= 12 && hours <= 17) return "Добрый день";
  if (hours >= 18 && hours <= 22) return "Добрый вечер";
  return "Доброй ночи";
}

export function hubShortDate(date = new Date()) {
  const day = Number(date?.getDate?.() ?? 1);
  const weekday = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"][Number(date?.getDay?.() ?? 0)] || "пн";
  const month = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"][Number(date?.getMonth?.() ?? 0)] || "янв";
  return `${weekday}, ${day} ${month}`;
}

export function hubGreeting(date = new Date()) {
  return `${hubGreetingPart(date)} · ${hubShortDate(date)}`;
}

/* v5.5 BUG-05: в интерфейсе число и месяц склеены NBSP и не рвутся на две строки. */
export function hubGreetingDisplay(date = new Date()) {
  return hubGreeting(date).replace(/ (\d{1,2}) (\S+)$/, " $1\u00A0$2");
}

/* v5.11 (POL-01): дата для правой части приветствия — та же короткая форма, но без переносов. */
export function hubShortDateDisplay(date = new Date()) {
  return hubShortDate(date).replace(/ (\d{1,2}) (\S+)$/, " $1\u00A0$2");
}

/* ================= v5.57: Editorial Weather & Open-Meteo Consensus =================
   Четыре глобальные модели, локальный кэш на 30 минут и бережное слияние.
   Все расчёты чистые; сеть и DOM подключаются только в installHub(). */
export const WEATHER_CITY_LS = "hub_weather_city_v1";
export const WEATHER_CACHE_LS = "hub_weather_cache_v1";
export const WEATHER_CACHE_TTL_MS = 30 * 60 * 1000;
export const WEATHER_FETCH_TIMEOUT_MS = 10000;

export const DEFAULT_WEATHER_CITY = Object.freeze({
  name: "Белград", country: "Сербия", admin1: "Белград",
  latitude: 44.804, longitude: 20.4651, timezone: "Europe/Belgrade"
});

export const WEATHER_MODELS = Object.freeze([
  Object.freeze({ id: "ecmwf_ifs025", label: "ECMWF", region: "Европа" }),
  Object.freeze({ id: "icon_seamless", label: "ICON", region: "Германия" }),
  Object.freeze({ id: "gfs_seamless", label: "GFS", region: "США" }),
  Object.freeze({ id: "gem_seamless", label: "GEM", region: "Канада" })
]);

const weatherFinite = value => {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};
const weatherRound = (value, digits = 0) => {
  const number = weatherFinite(value);
  if (number == null) return null;
  const factor = 10 ** digits;
  return Math.round(number * factor) / factor;
};
const weatherMedian = values => {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const weatherMean = values => {
  const clean = values.filter(Number.isFinite);
  return clean.length ? clean.reduce((sum, value) => sum + value, 0) / clean.length : null;
};
const weatherMode = values => {
  const counts = new Map();
  for (const value of values.filter(Number.isFinite)) counts.set(value, (counts.get(value) || 0) + 1);
  let best = null, count = 0;
  for (const [value, seen] of counts) if (seen > count) { best = value; count = seen; }
  return best;
};
const weatherText = (value, limit = 80) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, limit);
const weatherLocalStore = storage => {
  try { return storage || globalThis.localStorage || null; } catch { return null; }
};

/* WMO -> короткая русская подпись и имя тонкой SVG-иконки. */
export function describeWmoCode(code, isDay = 1) {
  const value = Math.max(0, Math.floor(Number(code) || 0));
  let label = "Облачно", icon = "cloud";
  if (value === 0) { label = "Ясно"; icon = Number(isDay) === 0 ? "moon" : "sun"; }
  else if (value === 1 || value === 2) { label = "Малооблачно"; icon = "partly-cloudy"; }
  else if (value === 3) { label = "Облачно"; icon = "cloud"; }
  else if (value === 45 || value === 48) { label = "Туман"; icon = "fog"; }
  else if (value >= 51 && value <= 57) { label = "Морось"; icon = "rain"; }
  else if ((value >= 61 && value <= 67) || (value >= 80 && value <= 82)) { label = value >= 80 ? "Ливень" : "Дождь"; icon = "rain"; }
  else if ((value >= 71 && value <= 77) || value === 85 || value === 86) { label = "Снег"; icon = "snow"; }
  else if (value >= 95 && value <= 99) { label = "Гроза"; icon = "storm"; }
  return Object.freeze({ label, icon, key: icon, text: label });
}

export function normalizeWeatherCity(input) {
  if (!input || typeof input !== "object") return null;
  const name = weatherText(input.name, 80);
  const latitude = weatherFinite(input.latitude);
  const longitude = weatherFinite(input.longitude);
  if (!name || latitude == null || longitude == null) return null;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
  return Object.freeze({
    name,
    country: weatherText(input.country, 80),
    admin1: weatherText(input.admin1 ?? input.region, 80),
    latitude: Math.round(latitude * 10000) / 10000,
    longitude: Math.round(longitude * 10000) / 10000,
    timezone: weatherText(input.timezone, 80) || "auto"
  });
}

export function weatherCacheKey(city) {
  const safe = normalizeWeatherCity(city);
  if (!safe) return "";
  return `${safe.latitude.toFixed(3)},${safe.longitude.toFixed(3)}`;
}
export function readWeatherCityPreference({ storage = null } = {}) {
  const store = weatherLocalStore(storage);
  if (!store) return DEFAULT_WEATHER_CITY;
  try {
    const city = normalizeWeatherCity(JSON.parse(store.getItem(WEATHER_CITY_LS) || "null"));
    return city || DEFAULT_WEATHER_CITY;
  } catch { return DEFAULT_WEATHER_CITY; }
}

export function writeWeatherCityPreference(city, { storage = null } = {}) {
  const safe = normalizeWeatherCity(city);
  const store = weatherLocalStore(storage);
  if (!safe || !store) return false;
  try { store.setItem(WEATHER_CITY_LS, JSON.stringify(safe)); return true; } catch { return false; }
}

export function readWeatherCache(city, { nowMs = Date.now(), storage = null } = {}) {
  const key = weatherCacheKey(city);
  const store = weatherLocalStore(storage);
  if (!key || !store) return null;
  try {
    const data = JSON.parse(store.getItem(WEATHER_CACHE_LS) || "{}");
    const entry = data && typeof data === "object" ? data[key] : null;
    if (!entry || !entry.payload || !Number.isFinite(Number(entry.savedAt))) return null;
    const savedAt = Number(entry.savedAt);
    return { payload: entry.payload, savedAt, stale: Date.now() - savedAt > WEATHER_CACHE_TTL_MS, city: normalizeWeatherCity(entry.city) };
  } catch { return null; }
}

export function writeWeatherCache(city, payload, { nowMs = Date.now(), storage = null } = {}) {
  const key = weatherCacheKey(city);
  const store = weatherLocalStore(storage);
  if (!key || !store || !payload) return false;
  try {
    let data = {};
    try { data = JSON.parse(store.getItem(WEATHER_CACHE_LS) || "{}") || {}; } catch { data = {}; }
    if (typeof data !== "object" || Array.isArray(data)) data = {};
    data[key] = { savedAt: Number(nowMs) || Date.now(), city: normalizeWeatherCity(city), payload };
    store.setItem(WEATHER_CACHE_LS, JSON.stringify(data));
    return true;
  } catch { return false; }
}

function weatherSeries(container, field, modelId, multi) {
  if (!container || typeof container !== "object") return null;
  const exact = container[`${field}_${modelId}`];
  if (exact != null) return exact;
  return multi ? null : container[field];
}
function weatherHour(container, field, index, multi) {
  for (const id of ["best_match", "ecmwf_ifs025"]) {
    const series = container?.[`${field}_${id}`];
    if (Array.isArray(series)) return series[index];
  }
  if (multi) return null;
  const plain = container?.[field];
  return Array.isArray(plain) ? plain[index] : null;
}

/* Чистое ядро: current, ближайшие 24 часа и 14 дней согласия четырёх моделей. */
export function buildWeatherConsensus(payload, models = WEATHER_MODELS) {
  const data = payload && typeof payload === "object" ? payload : {};
  const modelList = Array.isArray(models) && models.length ? models : WEATHER_MODELS;
  const daily = data.daily && typeof data.daily === "object" ? data.daily : {};
  const currentRaw = data.current && typeof data.current === "object" ? data.current : {};
  const hourlyRaw = data.hourly && typeof data.hourly === "object" ? data.hourly : {};
  const multi = modelList.some(model => model && (
    Object.hasOwn(daily, `temperature_2m_max_${model.id}`) || Object.hasOwn(daily, `weather_code_${model.id}`)
  ));
  const effective = multi ? modelList : [{ id: "best_match", label: "Open-Meteo", region: "Сводка" }];
  const readCurrent = field => {
    for (const id of ["best_match", "ecmwf_ifs025"]) {
      const value = currentRaw[`${field}_${id}`];
      if (value != null) return value;
    }
    return currentRaw[field];
  };
  const wmoCode = weatherFinite(readCurrent("weather_code"));
  const isDay = Number(readCurrent("is_day")) === 0 ? 0 : 1;
  const fetchedAt = weatherFinite(data.fetchedAt) ?? Date.now();
  const current = {
    temperature: weatherRound(readCurrent("temperature_2m"), 1),
    feelsLike: weatherRound(readCurrent("apparent_temperature"), 1),
    humidity: weatherRound(readCurrent("relative_humidity_2m")),
    windMs: weatherRound(readCurrent("wind_speed_10m"), 1),
    precipitation: weatherRound(readCurrent("precipitation"), 1),
    wmoCode: wmoCode == null ? null : Math.round(wmoCode),
    isDay,
    weather: describeWmoCode(wmoCode ?? 3, isDay),
    fetchedAt
  };

  const hourlyTimes = Array.isArray(hourlyRaw.time) ? hourlyRaw.time : [];
  const currentTime = Date.parse(String(currentRaw.time || ""));
  const nowTime = Number.isFinite(currentTime) ? currentTime : Date.now();
  let start = hourlyTimes.findIndex(value => {
    const time = Date.parse(String(value || ""));
    return Number.isFinite(time) && time >= nowTime - 30 * 60000;
  });
  if (start < 0) start = 0;
  const hourly = [];
  for (let index = start; index < hourlyTimes.length && hourly.length < 8; index += 3) {
    const temperature = weatherRound(weatherHour(hourlyRaw, "temperature_2m", index, multi), 1);
    if (temperature == null) continue;
    const rawCode = weatherFinite(weatherHour(hourlyRaw, "weather_code", index, multi));
    const rawTime = String(hourlyTimes[index] || "");
    hourly.push({
      time: rawTime,
      label: (rawTime.split("T")[1] || "").slice(0, 5),
      temperature,
      precipProb: weatherRound(weatherHour(hourlyRaw, "precipitation_probability", index, multi)),
      precipMm: weatherRound(weatherHour(hourlyRaw, "precipitation", index, multi), 1),
      windMs: weatherRound(weatherHour(hourlyRaw, "wind_speed_10m", index, multi), 1),
      wmoCode: rawCode == null ? null : Math.round(rawCode),
      weather: describeWmoCode(rawCode ?? 3, 1)
    });
  }

  const dailyTimes = Array.isArray(daily.time) ? daily.time : [];
  const days = [];
  const dayCount = Math.min(14, dailyTimes.length);
  for (let index = 0; index < dayCount; index += 1) {
    const entries = [];
    for (const model of effective) {
      const tempMax = weatherFinite(weatherSeries(daily, "temperature_2m_max", model.id, multi) instanceof Array
        ? weatherSeries(daily, "temperature_2m_max", model.id, multi)[index]
        : null);
      const tempMin = weatherFinite(weatherSeries(daily, "temperature_2m_min", model.id, multi) instanceof Array
        ? weatherSeries(daily, "temperature_2m_min", model.id, multi)[index]
        : null);
      if (tempMax == null || tempMin == null) continue;
      const codeRaw = weatherSeries(daily, "weather_code", model.id, multi);
      const rainRaw = weatherSeries(daily, "precipitation_sum", model.id, multi);
      const probRaw = weatherSeries(daily, "precipitation_probability_max", model.id, multi);
      const windRaw = weatherSeries(daily, "wind_speed_10m_max", model.id, multi);
      const codeValue = Array.isArray(codeRaw) ? weatherFinite(codeRaw[index]) : null;
      entries.push({
        id: model.id, label: model.label, region: model.region,
        tempMin: weatherRound(tempMin, 1), tempMax: weatherRound(tempMax, 1),
        precipMm: weatherRound(Array.isArray(rainRaw) ? rainRaw[index] : null, 1),
        precipProb: weatherRound(Array.isArray(probRaw) ? probRaw[index] : null),
        windMax: weatherRound(Array.isArray(windRaw) ? windRaw[index] : null, 1),
        wmoCode: codeValue == null ? null : Math.round(codeValue),
        summary: describeWmoCode(codeValue ?? 3, 1).label
      });
    }
    if (!entries.length) continue;
    const highs = entries.map(item => item.tempMax);
    const lows = entries.map(item => item.tempMin);
    const tempMax = weatherRound(weatherMedian(highs), 1);
    const tempMin = weatherRound(weatherMedian(lows), 1);
    const precipMm = weatherRound(weatherMean(entries.map(item => item.precipMm).filter(value => value != null)), 1) ?? 0;
    const precipProbValues = entries.map(item => item.precipProb).filter(value => value != null);
    const precipProb = precipProbValues.length ? Math.round(Math.max(...precipProbValues)) : 0;
    const windMax = weatherRound(weatherMean(entries.map(item => item.windMax).filter(value => value != null)), 1);
    const wmoCodeDay = weatherMode(entries.map(item => item.wmoCode).filter(value => value != null));
    const spreadRaw = Math.max(
      Math.max(...highs) - Math.min(...highs),
      Math.max(...lows) - Math.min(...lows)
    );
    const spreadC = weatherRound(spreadRaw, 1) ?? 0;
    const wetModelsCount = entries.filter(item => (item.precipMm != null && item.precipMm >= 0.4) || (item.precipProb != null && item.precipProb >= 45)).length;
    const wetSplit = wetModelsCount > 0 && wetModelsCount < entries.length;
    const status = spreadC > 2.5 || wetSplit ? "mixed" : "agree";
    const label = wetSplit ? `Спор по осадкам (${wetModelsCount} из ${entries.length})`
      : status === "mixed" ? `Разброс ±${Math.round(spreadC)}°` : "Модели едины";
    const weather = describeWmoCode(wmoCodeDay ?? 3, 1);
    days.push({
      index,
      date: String(dailyTimes[index] || ""),
      tempMax,
      tempMin,
      precipMm,
      precipProb,
      windMax,
      wmoCode: wmoCodeDay == null ? null : Math.round(wmoCodeDay),
      weather,
      icon: weather.icon,
      description: weather.label,
      modelCount: entries.length,
      spreadC,
      wetModelsCount,
      status,
      label,
      agreementLabel: label,
      agreement: Object.freeze({ status, label }),
      byModel: entries
    });
  }

  return { current, hourly, days, models: effective, multiModel: multi, fetchedAt };
}

export function weatherForecastUrl(city) {
  const safe = normalizeWeatherCity(city) || DEFAULT_WEATHER_CITY;
  const params = new URLSearchParams({
    latitude: String(safe.latitude), longitude: String(safe.longitude),
    timezone: "auto", forecast_days: "14", wind_speed_unit: "ms",
    models: ["best_match", ...WEATHER_MODELS.map(model => model.id)].join(","),
    current: "temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,is_day",
    hourly: "temperature_2m,precipitation_probability,precipitation,weather_code,wind_speed_10m",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max"
  });
  return `https://api.open-meteo.com/v1/forecast?${params.toString()}`;
}

export async function fetchWeatherForecast(city, { signal, fetchImpl, timeoutMs = WEATHER_FETCH_TIMEOUT_MS } = {}) {
  const doFetch = fetchImpl || (typeof fetch === "function" ? fetch.bind(globalThis) : null);
  if (!doFetch) throw new Error("fetch недоступен");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1000, Number(timeoutMs) || WEATHER_FETCH_TIMEOUT_MS));
  const relay = () => controller.abort();
  try {
    signal?.addEventListener?.("abort", relay, { once: true });
    if (signal?.aborted) controller.abort();
    const read = async url => {
      const response = await doFetch(url, { signal: controller.signal, headers: { Accept: "application/json" } });
      if (response?.status === 400) return { badModel: true, response };
      if (!response?.ok) throw new Error("Open-Meteo ответил " + (response?.status || "ошибкой"));
      return { data: await response.json() };
    };
    let result = await read(weatherForecastUrl(city));
    if (result.badModel) {
      const safe = normalizeWeatherCity(city) || DEFAULT_WEATHER_CITY;
      const fallback = new URLSearchParams({
        latitude: String(safe.latitude), longitude: String(safe.longitude), timezone: "auto",
        forecast_days: "14", wind_speed_unit: "ms",
        current: "temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,is_day",
        hourly: "temperature_2m,precipitation_probability,precipitation,weather_code,wind_speed_10m",
        daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max"
      });
      result = await read(`https://api.open-meteo.com/v1/forecast?${fallback.toString()}`);
      if (result.badModel) throw new Error("Open-Meteo 400");
    }
    const data = result.data;
    if (!data || typeof data !== "object") throw new Error("Пустой прогноз");
    return { ...data, fetchedAt: Number(data.fetchedAt) || Date.now() };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener?.("abort", relay);
  }
}

export async function searchWeatherCities(query, { signal, fetchImpl } = {}) {
  const text = weatherText(query, 120);
  if (text.length < 2) return [];
  const doFetch = fetchImpl || (typeof fetch === "function" ? fetch.bind(globalThis) : null);
  if (!doFetch) return [];
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(text)}&count=6&language=ru&format=json`;
  const response = await doFetch(url, { signal, headers: { Accept: "application/json" } });
  if (!response?.ok) throw new Error("Геокодинг недоступен");
  const data = await response.json();
  const out = [], seen = new Set();
  for (const row of Array.isArray(data?.results) ? data.results : []) {
    const city = normalizeWeatherCity({
      name: row?.name, country: row?.country, admin1: row?.admin1,
      latitude: row?.latitude, longitude: row?.longitude, timezone: row?.timezone
    });
    if (!city) continue;
    const key = [city.name, city.admin1, city.country].map(value => value.toLowerCase()).join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(city);
    if (out.length >= 6) break;
  }
  return out;
}

export const HUB_GROUPS = Object.freeze([
  { id: "daily", title: "Ежедневное" },
  { id: "tools", title: "Развитие и чтение" },
  { id: "personal", title: "Личное и знания" }
]);

export const HUB_MODULES = Object.freeze([
  /* v5.11 (POL-02): три идеально сбалансированные сетки 2×2 — ни одной сиротской плитки. */
  { id: "reader_en", icon: "book_en", title: "Английский", group: "daily", stage: 1, state: "active", kind: "reader", subtitle: "10 слов в актив · воронка · IELTS Lab" },
  { id: "planner", icon: "planner", title: "Планнер", group: "daily", stage: 5, state: "active", kind: "module", entry: "planner", subtitle: "Сферы дня · список · календарь" },
  { id: "habits", icon: "habits", title: "Привычки", group: "daily", stage: 2, state: "active", kind: "module", entry: "habits", subtitle: "Серии · теплокарта · фокус дня" },
  { id: "roadmap", icon: "roadmap", title: "Roadmap", group: "daily", stage: 1, state: "active", kind: "module", entry: "roadmap", subtitle: "Маршрут B2 → C1 · 1–2 дела в день" },
  { id: "reader_ru", icon: "book_ru", title: "Книги", group: "tools", stage: 3, state: "active", kind: "module", entry: "reader_ru", subtitle: "Английский и русский ридеры" },
  { id: "translator", icon: "translator", title: "Переводчик", group: "tools", stage: 3, state: "active", kind: "module", entry: "translator", subtitle: "EN ⇄ RU · офлайн-ядро" },
  { id: "pronunciation", icon: "pronunciation", title: "Произношение", group: "tools", stage: 3, state: "active", kind: "module", entry: "pronunciation", subtitle: "Слух и голос · 44 звука" },
  { id: "math", icon: "math", title: "Учебники", group: "tools", stage: 1, state: "active", kind: "module", entry: "math", subtitle: "Живая математика и Clayden · офлайн" },
  { id: "expenses", icon: "expenses", title: "Расходы", group: "personal", stage: 2, state: "active", kind: "module", entry: "expenses", subtitle: "Кошелёк пары · курсы и статистика" },
  { id: "notes", icon: "notes", title: "Заметки", group: "personal", stage: 4, state: "active", kind: "module", entry: "notes", subtitle: "Теги, чек-листы · секретная папка" },
  { id: "vault", icon: "vault", title: "Сейф и Карты", group: "personal", stage: 4, state: "active", kind: "module", entry: "vault", subtitle: "Документы и скидочные карты" },
  { id: "news", icon: "news", title: "Новости · 3×7", group: "personal", stage: 4, state: "active", kind: "module", entry: "news", subtitle: "Спокойный дайджест и ИИ-чат" }
]);

/* v5.0: «Вдохновение» остаётся полноценным модулем, но живёт отдельной полосой под сеткой 3×4. */
export const HUB_INSPIRATION_MODULE = Object.freeze({
  id: "inspiration", icon: "inspiration", title: "Вдохновение и цитаты", group: "personal",
  stage: 4, state: "active", kind: "module", entry: "inspiration",
  subtitle: "сохранённые фрагменты и постеры"
});

export const HUB_MODULES_BY_ID = Object.freeze(Object.fromEntries([...HUB_MODULES, HUB_INSPIRATION_MODULE].map(m => [m.id, m])));
export const HUB_MODULE_COUNT = HUB_MODULES.length;

/* Тяжёлые модули: только по клику. Ключ — entry из HUB_MODULES. */
const MODULE_LOADERS = Object.freeze({
  roadmap: () => import("./modules/roadmap.js"),
  expenses: () => import("./modules/expenses.js"),
  habits: () => import("./modules/habits.js"),
  reader_ru: () => import("./modules/ru_reader.js"),
  translator: () => import("./modules/translator.js"),
  pronunciation: () => import("./modules/pronunciation.js"),
  notes: () => import("./modules/notes.js"),
  vault: () => import("./modules/vault.js"),
  news: () => import("./modules/news.js"),
  inspiration: () => import("./modules/inspiration.js"),
  math: () => import("./modules/math_embed.js"),
  planner: () => import("./modules/planner.js")
});

/* Человеческие названия тем — для aria-label и title переключателя в подвале Хаба. */
export const HUB_THEME_LABELS = Object.freeze({
  "rammstein": "Пепел и сталь",
  "rusty-parchment": "Архивный пергамент",
  "rusty-lake": "Изумрудный омут",
  "midnight-glow": "Северное сияние",
  "editorial-light": "Журнальный лист",
  "stalker-pda": "КПК Зоны"
});

export const DAILY_QUOTE_DATE_LS = "hub_daily_quote_date";
export const DAILY_QUOTE_PREF_LS = "hub_daily_quote_pref";
/* v5.1: последняя показанная цитата дня ({ date, id }) — чтобы не повторять одну и ту же два дня подряд. */
/* v5.2: полноэкранная цитата — только по желанию (по умолчанию выкл.), основной формат — карточка внутри Хаба. */
export const FULLSCREEN_QUOTE_LS = "hub_fullscreen_quote_v1";
export const DAILY_QUOTE_LAST_LS = "hub_daily_quote_last_v1";
export const INSPIRATION_LS = "hub_inspiration_v1";

/* ---------- «Цитата дня»: вшитая офлайн-коллекция ---------- */
export const DAILY_QUOTES = Object.freeze([
  { text: "Лучший способ отомстить — не уподобляться.", author: "Марк Аврелий", source: "«Размышления», VI, 6", motif: "engraving" },
  { text: "Не растрачивай остаток жизни на мысли о других людях, если это не служит общему благу.", author: "Марк Аврелий", source: "«Размышления», III, 4", motif: "archive" },
  { text: "Не действуй так, будто тебе предстоит жить тысячу лет.", author: "Марк Аврелий", source: "«Размышления», IV, 17", motif: "pda" },
  { text: "Смотри внутрь себя: там источник блага, который не иссякнет, если будешь копать.", author: "Марк Аврелий", source: "«Размышления», VII, 59", motif: "lake" },
  { text: "Совершенство характера — проживать каждый день как последний, без исступления, без оцепенения, без притворства.", author: "Марк Аврелий", source: "«Размышления», VII, 69", motif: "dune" },
  { text: "Мы страдаем чаще в воображении, чем в реальности.", author: "Сенека", source: "«Нравственные письма к Луцилию», XIII", motif: "lake" },
  { text: "Пока мы откладываем жизнь, она проходит.", author: "Сенека", source: "«Нравственные письма к Луцилию», I", motif: "archive" },
  { text: "Не потому мы не решаемся, что трудно; потому и трудно, что не решаемся.", author: "Сенека", source: "«Нравственные письма к Луцилию», CIV", motif: "engraving" },
  { text: "Нет попутного ветра для того, кто не знает, куда плыть.", author: "Сенека", source: "«Нравственные письма к Луцилию», LXXI", motif: "lake" },
  { text: "Тот, кто везде, — нигде.", author: "Сенека", source: "«Нравственные письма к Луцилию», II", motif: "pda" },
  { text: "Учимся не для школы, а для жизни.", author: "Сенека", source: "«Нравственные письма к Луцилию», CVI", motif: "archive" },
  { text: "Не события расстраивают людей, а их мнение о событиях.", author: "Эпиктет", source: "«Энхиридион», V", motif: "engraving" },
  { text: "Из всех вещей одни зависят от нас, другие — нет.", author: "Эпиктет", source: "«Энхиридион», I", motif: "orbit" },
  { text: "Сначала скажи себе, кем ты хочешь быть, затем делай то, что должен.", author: "Эпиктет", source: "«Беседы», III, 23", motif: "dune" },
  { text: "Не требуй, чтобы события шли, как ты хочешь; желай, чтобы они шли, как идут, и жизнь твоя потечёт спокойно.", author: "Эпиктет", source: "«Энхиридион», VIII", motif: "lake" },
  { text: "Характер — это судьба.", author: "Гераклит", source: "«Фрагменты», B 119", motif: "pda" },
  { text: "Нельзя дважды войти в одну и ту же реку.", author: "Гераклит", source: "«Фрагменты», B 12", motif: "lake" },
  { text: "Лови день, меньше всего веря грядущему.", author: "Гораций", source: "«Оды», I, 11", motif: "dune" },
  { text: "Я знаю, что ничего не знаю.", author: "Сократ", source: "Платон, «Апология Сократа»", motif: "engraving" },
  { text: "Учиться и не размышлять — напрасно; размышлять и не учиться — опасно.", author: "Конфуций", source: "«Лунь юй», II, 15", motif: "archive" },
  { text: "Благородный муж требователен к себе, низкий человек — к другим.", author: "Конфуций", source: "«Лунь юй», XV, 20", motif: "dune" },
  { text: "Путь в тысячу ли начинается с одного шага.", author: "Лао-цзы", source: "«Дао дэ цзин», глава 64", motif: "lake" },
  { text: "Знающий других — умён; знающий себя — прозорлив.", author: "Лао-цзы", source: "«Дао дэ цзин», глава 33", motif: "engraving" },
  { text: "Знающий не говорит, говорящий не знает.", author: "Лао-цзы", source: "«Дао дэ цзин», глава 56", motif: "pda" },
  { text: "Все несчастья людей происходят от того, что они не умеют спокойно сидеть в своей комнате.", author: "Блез Паскаль", source: "«Мысли», 139", motif: "archive" },
  { text: "Я мыслю, следовательно, существую.", author: "Рене Декарт", source: "«Рассуждение о методе», IV", motif: "engraving" },
  { text: "Не плакать, не смеяться, но понимать.", author: "Бенедикт Спиноза", source: "«Политический трактат», I, 4", motif: "pda" },
  { text: "Имей мужество пользоваться собственным умом.", author: "Иммануил Кант", source: "«Ответ на вопрос: что такое Просвещение?»", motif: "dune" },
  { text: "Талант попадает в цель, в которую никто не может попасть; гений — в цель, которую никто не видит.", author: "Артур Шопенгауэр", source: "«Мир как воля и представление», II", motif: "engraving" },
  { text: "Жизнь можно понять только назад, но жить надо вперёд.", author: "Сёрен Кьеркегор", source: "«Дневники», 1843", motif: "lake" },
  { text: "Кто сражается с монстрами, пусть следит, чтобы самому не стать монстром.", author: "Фридрих Ницше", source: "«По ту сторону добра и зла», афоризм 146", motif: "pda" },
  { text: "Тот, у кого есть зачем жить, вынесет почти любое как.", author: "Фридрих Ницше", source: "«Сумерки идолов», «Изречения и стрелы», 12", motif: "engraving" },
  { text: "Моя жизнь была полна несчастий, большинства из которых не случилось.", author: "Мишель Монтень", source: "«Опыты», книга I, глава 18", motif: "archive" },
  { text: "Величайшая вещь в мире — уметь принадлежать себе.", author: "Мишель Монтень", source: "«Опыты», книга I, глава 39", motif: "dune" },
  { text: "Чтение делает человека полным, беседа — находчивым, а письмо — точным.", author: "Фрэнсис Бэкон", source: "«Опыты», «О занятиях»", motif: "engraving" },
  { text: "Если я видел дальше других, то потому, что стоял на плечах гигантов.", author: "Исаак Ньютон", source: "письмо Роберту Гуку, 5 февраля 1675", motif: "orbit" },
  { text: "Невежество чаще порождает уверенность, чем знание.", author: "Чарльз Дарвин", source: "«Происхождение человека», глава 5", motif: "dune" },
  { text: "Первый принцип — вы не должны обманывать себя, а обмануть себя проще всего.", author: "Ричард Фейнман", source: "речь в Калтехе «Наука самолётных петель», 1974", motif: "engraving" },
  { text: "Чего я не могу создать, того я не понимаю.", author: "Ричард Фейнман", source: "запись на доске, Калтех, 1988", motif: "orbit" },
  { text: "Границы моего языка — границы моего мира.", author: "Людвиг Витгенштейн", source: "«Логико-философский трактат», 5.6", motif: "engraving" },
  { text: "В глубине зимы я наконец понял, что внутри меня — непобедимое лето.", author: "Альбер Камю", source: "«Возвращение в Типасу»", motif: "dune" },
  { text: "Нужно представлять себе Сизифа счастливым.", author: "Альбер Камю", source: "«Миф о Сизифе»", motif: "lake" },
  { text: "Время — река, унесшая меня, но эта река — я сам.", author: "Хорхе Луис Борхес", source: "«Новое опровержение времени»", motif: "lake" },
  { text: "Весь мир — театр, а люди в нём — актёры.", author: "Уильям Шекспир", source: "«Как вам это понравится», акт II, сцена 7", motif: "pda" },
  { text: "Это не в наших звёздах, а в нас самих.", author: "Уильям Шекспир", source: "«Юлий Цезарь», акт I, сцена 2", motif: "orbit" },
  { text: "Краткость — душа ума.", author: "Уильям Шекспир", source: "«Гамлет», акт II, сцена 2", motif: "archive" },
  { text: "Мы в ответе за тех, кого приручили.", author: "Антуан де Сент-Экзюпери", source: "«Маленький принц», глава 21", motif: "dune" },
  { text: "Мир ломает каждого, но многие становятся сильнее в сломанных местах.", author: "Эрнест Хемингуэй", source: "«Прощай, оружие!», XXVII", motif: "engraving" },
  { text: "Никогда, никогда, никогда не сдавайтесь.", author: "Уинстон Черчилль", source: "речь в школе Хэрроу, 29 октября 1941", motif: "engraving" },
  { text: "Пусть всё случится с тобой: красота и ужас. Только иди.", author: "Райнер Мария Рильке", source: "«Часослов», книга I", motif: "dune" },
  { text: "Живите вопросами сейчас. Не ищите ответов, которых не можете вынести.", author: "Райнер Мария Рильке", source: "«Письма к молодому поэту», 16 июля 1903", motif: "archive" },
  { text: "Красота спасёт мир.", author: "Фёдор Достоевский", source: "«Идиот», часть III, глава 5", motif: "engraving" },
  { text: "Человек есть тайна. Её надо разгадать, и ежели будешь её разгадывать всю жизнь, не говори, что потерял время.", author: "Фёдор Достоевский", source: "письмо брату Михаилу, 16 августа 1839", motif: "archive" },
  { text: "Краткость — сестра таланта.", author: "Антон Чехов", source: "письмо брату Александру, 11 апреля 1889", motif: "pda" },
  { text: "В человеке всё должно быть прекрасно: и лицо, и одежда, и душа, и мысли.", author: "Антон Чехов", source: "«Дядя Ваня», акт II", motif: "dune" },
  { text: "Все счастливые семьи похожи друг на друга, каждая несчастливая семья несчастлива по-своему.", author: "Лев Толстой", source: "«Анна Каренина», часть I, глава 1", motif: "engraving" },
  { text: "И какой же русский не любит быстрой езды?", author: "Николай Гоголь", source: "«Мёртвые души», том I, глава 11", motif: "dune" },
  { text: "Что пройдёт, то будет мило.", author: "Александр Пушкин", source: "«Евгений Онегин», глава 8, строфа LI", motif: "lake" },
  { text: "Нам не дано предугадать, как слово наше отзовётся.", author: "Фёдор Тютчев", source: "«Нам не дано предугадать…», 1869", motif: "engraving" },
  { text: "Рукописи не горят.", author: "Михаил Булгаков", source: "«Мастер и Маргарита», глава 24", motif: "archive" },
  { text: "Счастье для всех, даром, и пусть никто не уйдёт обиженный.", author: "Аркадий и Борис Стругацкие", source: "«Пикник на обочине»", motif: "orbit" },
  { text: "Быть знаменитым некрасиво.", author: "Борис Пастернак", source: "«Быть знаменитым некрасиво…», 1956", motif: "pda" },
  { text: "Не выходи из комнаты, не совершай ошибку.", author: "Иосиф Бродский", source: "«Не выходи из комнаты…», 1970", motif: "lake" },
  { text: "Когда мы не в силах изменить ситуацию, мы вынуждены изменить себя.", author: "Виктор Франкл", source: "«Сказать жизни „Да!“»", motif: "dune" },
  { text: "Страдание перестаёт быть страданием в тот момент, когда обретает смысл.", author: "Виктор Франкл", source: "«Сказать жизни „Да!“»", motif: "orbit" }
]);

export const DAILY_QUOTE_COUNT = DAILY_QUOTES.length;

export function localDayKeyFor(date = new Date()) {
  const value = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(value.getTime())) return "";
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${value.getFullYear()}-${month}-${day}`;
}

/* ================= v5.63: утренний экран дня и вечернее закрытие =================
   Чистые агрегаторы: никакой сети, DOM и глобального состояния. Все входы —
   уже прочитанные кэши, поэтому офлайн и частичные данные безопасны. */
export const HUB_MORNING_SEEN_LS = "hub_morning_seen_v1";
export const HUB_EVENING_DONE_LS = "hub_evening_done_v1";

/* v5.66: одна чистая точка правды для видимости ритма. Утро живёт с 04:00 до 15:00,
   вечер — с 18:00 до 04:00; между ними Хаб молчит и не показывает ни одной кнопки. */
export function getVisibleRhythmSlot({ now = new Date(), morningSeenDate = "", eveningDoneDate = "" } = {}) {
  const value = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(value.getTime())) return null;
  const todayIso = localDayKeyFor(value);
  const hour = value.getHours();
  if (hour >= 4 && hour < 15) {
    return String(morningSeenDate || "") === todayIso ? null : "morning";
  }
  if (hour >= 18 || hour < 4) {
    return String(eveningDoneDate || "") === todayIso ? null : "evening";
  }
  return null;
}

const rhythmText = (value, limit = 120) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, limit);
const rhythmNumber = value => {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};
const rhythmList = value => Array.isArray(value) ? value : [];
const rhythmDateIso = value => {
  const text = String(value || "");
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : "";
};

/* Погода приходит либо готовым консенсусом, либо кэшем { payload, city, savedAt }. */
function rhythmWeatherSource(weatherCache) {
  if (!weatherCache || typeof weatherCache !== "object") return null;
  try {
    if (Array.isArray(weatherCache.days) && weatherCache.current) return weatherCache;
    if (weatherCache.payload && typeof weatherCache.payload === "object") return buildWeatherConsensus(weatherCache.payload);
  } catch { return null; }
  return null;
}

function rhythmUmbrella(day) {
  if (!day || typeof day !== "object") return { verdict: "Погода ещё не загружена — загляните в прогноз", wet: false };
  const prob = rhythmNumber(day.precipProb) ?? 0;
  const mm = rhythmNumber(day.precipMm) ?? 0;
  const code = rhythmNumber(day.wmoCode);
  const rainyCode = code != null && ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || (code >= 95 && code <= 99));
  const wet = prob >= 45 || mm >= 0.4 || rainyCode;
  if (!wet) return { verdict: "Сухо, зонт не нужен", wet: false };
  const split = day.status === "mixed" || (rhythmNumber(day.wetModelsCount) ?? 0) > 0;
  return { verdict: split ? "Зонт пригодится: дождь по моделям" : "Зонт пригодится: дождь по прогнозу", wet: true };
}

/* v5.94 (5): сырые английские слаги сфер никогда не попадают в интерфейс «Утра».
   Словарь покрывает и актуальные id воркера, и легаси-сферы старых дайджестов. */
export const MORNING_SPHERE_LABELS_RU = Object.freeze({
  world: "Мир", serbia: "Сербия", russia: "Россия", ai: "ИИ", tech: "Техно",
  science: "Наука", economy: "Экономика", biotech: "Биотех", culture: "Культура",
  unexpected: "Неожид.", business: "Бизнес", politics: "Политика", health: "Здоровье",
  sport: "Спорт", sports: "Спорт", entertainment: "Культура", travel: "Путешествия",
  local: "Город", global: "Мир", design: "Дизайн", education: "Образование",
  environment: "Экология", finance: "Финансы", gaming: "Игры", music: "Музыка",
  movie: "Кино", movies: "Кино", food: "Еда", auto: "Авто", space: "Космос"
});

/* v5.94 (5): заголовок старше 12 часов не показываем — вчерашний день не «утро». */
export const MORNING_HEADLINE_MAX_AGE_MS = 12 * 3600 * 1000;

export function morningSphereLabelRu(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const label = MORNING_SPHERE_LABELS_RU[raw.toLowerCase()];
  return label || raw;
}

/* v5.95 (5): подпись источника под заголовком — «РБК · 3 издания».
   Только факты, без простыни текста и без служебных слаг-имён. */
export function morningSourceLabel(item) {
  const source = String(item?.source || "").trim();
  const count = Math.max(1, Math.floor(Number(item?.coverageCount) || 1));
  const parts = [];
  if (source) parts.push(source);
  if (count >= 2) {
    const tail = count % 10 === 1 && count % 100 !== 11 ? "издание" : [2, 3, 4].includes(count % 10) && ![12, 13, 14].includes(count % 100) ? "издания" : "изданий";
    parts.push(`${count} ${tail}`);
  }
  return parts.join(" · ");
}

/* Время публикации в мс: ISO-строка важнее служебного createdAt. */
function morningHeadlineStamp(item) {
  const published = Date.parse(String(item?.publishedAt || ""));
  if (Number.isFinite(published)) return published;
  const at = Number(item?.at);
  return Number.isFinite(at) && at > 0 ? at : null;
}

/* v5.95 (5): у утренней тройки есть вес. Серьёзные темы получают надбавку,
   развлечения без подтверждения — понижение, а ImportanceScore воркера
   остаётся главным слагаемым. */
const MORNING_SERIOUS_TOPICS = Object.freeze(["economy", "world", "russia", "serbia", "ai", "tech", "science", "biotech"]);
export function morningHeadlineWeight(item) {
  const base = Number(item?.importanceScore) || 0;
  const topic = String(item?.topicId || "").toLowerCase();
  const coverage = Math.max(1, Math.floor(Number(item?.coverageCount) || 1));
  let factor = 1;
  if (MORNING_SERIOUS_TOPICS.includes(topic)) factor = 1.15;
  else if (topic === "unexpected" || topic === "culture") factor = coverage >= 2 ? 1 : 0.6;
  return base * factor;
}

export function buildMorningBriefing({
  weatherCache = null, tasks = [], habits = [], newsDigest = [], dueBills = [], expiryRadar = [],
  now = new Date(), maxHeadlineAgeMs = MORNING_HEADLINE_MAX_AGE_MS, maxHeadlines = 3
} = {}) {
  const date = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  const todayIso = localDayKeyFor(date);
  let weather = { city: "Белград", tempMin: null, tempMax: null, umbrella: "Погода ещё не загружена — загляните в прогноз", wet: false, available: false };
  const consensus = rhythmWeatherSource(weatherCache);
  if (consensus) {
    const day = rhythmList(consensus.days)[0] || null;
    const umbrella = rhythmUmbrella(day);
    weather = {
      city: rhythmText(weatherCache?.city?.name || weatherCache?.cityName || "Белград", 80),
      tempMin: rhythmNumber(day?.tempMin),
      tempMax: rhythmNumber(day?.tempMax),
      umbrella: umbrella.verdict,
      wet: umbrella.wet,
      available: true
    };
  } else if (weatherCache && typeof weatherCache === "object" && weatherCache.city?.name) {
    weather.city = rhythmText(weatherCache.city.name, 80) || weather.city;
  }

  const openTasks = rhythmList(tasks).filter(task => task && typeof task === "object"
    && !task.done && !task.deleted && !task.habit && !task.habitId && !task.roadmap && !task.roadmapId
    && !["habit", "roadmap"].includes(String(task.source || "")))
    .filter(task => {
      const day = rhythmDateIso(task.date);
      return !day || day <= todayIso;
    });
  const sortedTasks = [...openTasks].sort((left, right) => String(left.date || "").localeCompare(String(right.date || ""))
    || String(left.reminderTime || left.time || "99:99").localeCompare(String(right.reminderTime || right.time || "99:99"))
    || String(left.title || "").localeCompare(String(right.title || ""), "ru"));
  const taskItems = sortedTasks.slice(0, 3).map(task => ({
    id: String(task.id || ""),
    title: rhythmText(task.title, 160),
    date: rhythmDateIso(task.date),
    time: String(task.reminderTime || task.time || "").slice(0, 5),
    tag: rhythmText(task.tag, 40)
  }));

  const habitItems = rhythmList(habits).filter(habit => {
    if (!habit || typeof habit !== "object") return false;
    const day = rhythmDateIso(habit.date);
    if (day && day !== todayIso) return false;
    const goal = Math.max(1, rhythmNumber(habit.goal) || 1);
    const count = Math.max(0, rhythmNumber(habit.count) || 0);
    return !habit.done && count < goal;
  }).map(habit => ({
    id: String(habit.id || ""),
    name: rhythmText(habit.name || habit.title, 120),
    count: Math.max(0, rhythmNumber(habit.count) || 0),
    goal: Math.max(1, rhythmNumber(habit.goal) || 1)
  }));

  const digestItems = Array.isArray(newsDigest) ? newsDigest
    : rhythmList(newsDigest?.items).length ? newsDigest.items
    : rhythmList(newsDigest?.clusters).length ? newsDigest.clusters : [];
  /* v5.94 (5): просроченные заголовки отсекаются ДО дедупа и среза, иначе вчерашняя
     лента занимала бы места свежих. Элемент без метки времени остаётся (совместимость). */
  const ageLimit = Number.isFinite(Number(maxHeadlineAgeMs)) && Number(maxHeadlineAgeMs) > 0
    ? Number(maxHeadlineAgeMs) : MORNING_HEADLINE_MAX_AGE_MS;
  const nowStamp = date.getTime();
  let staleCount = 0;
  const headlineItems = digestItems.filter(item => item && typeof item === "object")
    .filter(item => {
      const stamp = morningHeadlineStamp(item);
      if (stamp == null) return true;
      if (nowStamp - stamp > ageLimit) { staleCount += 1; return false; }
      return true;
    })
    .map(item => ({
      id: String(item.id || ""),
      title: rhythmText(item.title || item.headline, 160),
      sphere: rhythmText(morningSphereLabelRu(item.sphereLabel || item.sphereTitle || item.sphere || item.sphereId), 40),
      url: rhythmText(item.url, 300),
      source: rhythmText(item.source || item.publisher || "", 60),
      publishedAt: String(item.publishedAt || item.date || ""),
      at: Number(item.createdAt || 0) || 0,
      topicId: String(item.topicId || item.sphereId || "").toLowerCase(),
      coverageCount: Math.max(1, Math.floor(Number(item.coverageCount) || 1)),
      importanceScore: Number(item.importanceScore) || 0
    }))
    .filter(item => item.title)
    /* v5.95 (5): сначала вес и подтверждение, и только потом свежесть — иначе
       вчерашняя аналитика проигрывала бы случайной заметке, опубликованной час назад. */
    .sort((left, right) => (morningHeadlineWeight(right) - morningHeadlineWeight(left))
      || (right.coverageCount - left.coverageCount)
      || String(right.publishedAt).localeCompare(String(left.publishedAt))
      || right.at - left.at)
    .filter((item, index, list) => list.findIndex(other => other.title.toLocaleLowerCase("ru") === item.title.toLocaleLowerCase("ru")) === index)
    /* v5.95 (5): три строки — это утро за 60 секунд, а не лента. */
    .slice(0, Math.max(1, Math.min(5, Math.floor(Number(maxHeadlines) || 3))));

  const bills = rhythmList(dueBills).filter(bill => {
    if (!bill || typeof bill !== "object" || !bill.id) return false;
    if (bill.paid || bill.done || String(bill.status || "") === "paid") return false;
    const days = rhythmNumber(bill.daysUntil);
    return days != null && days <= 2;
  }).map(bill => ({
    id: String(bill.id || ""),
    title: rhythmText(bill.title, 120),
    amount: rhythmNumber(bill.amount),
    currency: rhythmText(bill.currency, 8),
    daysUntil: rhythmNumber(bill.daysUntil),
    dueDate: rhythmDateIso(bill.dueDate)
  })).sort((left, right) => left.daysUntil - right.daysUntil);

  const radar = rhythmList(expiryRadar).map(item => {
    if (!item || typeof item !== "object") return null;
    const expiresAt = rhythmDateIso(item.expiresAt || item.expires);
    if (!expiresAt) return null;
    const days = hubDaysUntil(expiresAt, todayIso);
    if (days === null || days > 30) return null;
    return {
      id: String(item.id || ""),
      kind: String(item.kind || "doc"),
      label: rhythmText(item.label || item.title, 80),
      expiresAt,
      daysUntil: days
    };
  }).filter(item => item && item.label).sort((left, right) => left.daysUntil - right.daysUntil);

  return {
    date: todayIso,
    generatedAt: date.getTime(),
    weather,
    tasks: { items: taskItems, total: sortedTasks.length },
    habits: { items: habitItems, total: habitItems.length },
    headlines: { items: headlineItems, total: headlineItems.length, fresh: headlineItems.length > 0, staleCount },
    bills: { items: bills, total: bills.length },
    radar: { items: radar, total: radar.length }
  };
}

export function buildEveningShutdownState({ tasks = [], habits = [], todayIso = "", thoughtSaved = false } = {}) {
  const today = rhythmDateIso(todayIso) || localDayKeyFor();
  const list = rhythmList(tasks).filter(task => task && typeof task === "object"
    && !task.deleted && rhythmDateIso(task.date) === today
    && !task.habit && !task.habitId && !task.roadmap && !task.roadmapId);
  const doneTasks = list.filter(task => Boolean(task.done)).length;
  const unfinished = list.filter(task => !task.done).map(task => ({
    id: String(task.id || ""),
    title: rhythmText(task.title, 160),
    time: String(task.reminderTime || task.time || "").slice(0, 5),
    tag: rhythmText(task.tag, 40),
    date: rhythmDateIso(task.date)
  }));
  const habitList = rhythmList(habits).filter(habit => {
    if (!habit || typeof habit !== "object") return false;
    const day = rhythmDateIso(habit.date);
    return !day || day === today;
  }).map(habit => {
    const goal = Math.max(1, rhythmNumber(habit.goal) || 1);
    const count = Math.max(0, rhythmNumber(habit.count) || 0);
    return {
      id: String(habit.id || ""),
      name: rhythmText(habit.name || habit.title, 120),
      count,
      goal,
      done: Boolean(habit.done) || count >= goal
    };
  });
  const doneHabits = habitList.filter(habit => habit.done).length;
  const remainingHabits = habitList.filter(habit => !habit.done);
  return {
    todayIso: today,
    habits: { done: doneHabits, total: habitList.length, remaining: remainingHabits },
    tasks: { done: doneTasks, total: list.length, unfinished },
    thoughtSaved: Boolean(thoughtSaved),
    hasAnything: habitList.length > 0 || list.length > 0
  };
}

/* v5.36: тихие подсказки Сейфа в Хабе — только даты, без названий документов. */
export const VAULT_EXPIRY_HINTS_LS = "hub_vault_expiry_hints_v1";
export const VAULT_EXPIRY_SNOOZE_LS = "hub_vault_expiry_snooze_v1";
export const VAULT_NOTIF_DATE_LS = "hub_vault_notif_date_v1";
export const VAULT_SNOOZE_DAYS = 3;

function isHubIsoDate(value) {
  const text = String(value || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const [year, month, day] = text.split("-").map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

function hubShiftIsoDays(iso, deltaDays) {
  if (!isHubIsoDate(iso)) return "";
  const [year, month, day] = String(iso).split("-").map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + Number(deltaDays || 0));
  return localDayKeyFor(date);
}

function hubDaysUntil(iso, todayISO) {
  if (!isHubIsoDate(iso) || !isHubIsoDate(todayISO)) return null;
  const [year, month, day] = String(iso).split("-").map(Number);
  const [todayYear, todayMonth, todayDay] = String(todayISO).split("-").map(Number);
  const target = new Date(year, month - 1, day);
  const base = new Date(todayYear, todayMonth - 1, todayDay);
  return Math.round((target.getTime() - base.getTime()) / 86400000);
}

export function evaluateHubVaultReminder({ hints, todayISO, snoozeUntil = "" } = {}) {
  const today = isHubIsoDate(todayISO) ? String(todayISO) : localDayKeyFor();
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(snoozeUntil || "")) && today < snoozeUntil) {
    return { show: false, dueCount: 0, text: "" };
  }
  const daysLeft = [];
  for (const hint of Array.isArray(hints) ? hints : []) {
    const expires = String(hint?.expires || "");
    if (!isHubIsoDate(expires)) continue;
    const explicit = String(hint?.remindAt || "");
    const remindAt = isHubIsoDate(explicit) ? explicit : hubShiftIsoDays(expires, -30);
    if (!isHubIsoDate(remindAt)) continue;
    if (!(today >= remindAt || today >= expires)) continue;
    const left = hubDaysUntil(expires, today);
    if (left === null) continue;
    daysLeft.push(left);
  }
  if (!daysLeft.length) return { show: false, dueCount: 0, text: "" };
  const dueCount = daysLeft.length;
  const expiredCount = daysLeft.filter(days => days < 0).length;
  const nearestDays = Math.min(...daysLeft);
  let text = "";
  if (dueCount === 1 && nearestDays < 0) text = "Сейф · истёк срок документа";
  else if (dueCount === 1 && nearestDays === 0) text = "Сейф · срок документа истекает сегодня";
  else if (dueCount === 1) text = "Сейф · срок документа через " + nearestDays + " " + pluralRu(nearestDays, ["день", "дня", "дней"]);
  else text = "Сейф · " + dueCount + " " + pluralRu(dueCount, ["документ требует", "документа требуют", "документов требуют"]) + " внимания";
  return { show: true, dueCount, expiredCount, nearestDays, text };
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

/* Печатная эмблема цитаты: симметричный центрированный орнамент, чистый SVG.
   Мотив выбирает сюжет (компас, песочные часы, фонарь, окно кабинета, печать, орбита),
   геометрия всегда выровнена по центру 100×100 — без «случайных» пятен. */
export function buildQuoteEmblem(seed, motif = "engraving") {
  const rnd = mulberry32((Number(seed) || 1) * 2654435761);
  const root = svg("svg", { viewBox: "0 0 200 200", role: "presentation", "aria-hidden": "true", class: "hub-emblem", focusable: "false" });
  const cx = 100, cy = 100;

  root.append(svg("circle", { cx, cy, r: 86, class: "hub-emblem-ring" }));
  root.append(svg("circle", { cx, cy, r: 78, class: "hub-emblem-ring-inner" }));

  const ticks = 24 + Math.floor(rnd() * 3) * 4;
  for (let i = 0; i < ticks; i++) {
    const angle = (i / ticks) * Math.PI * 2 - Math.PI / 2;
    const major = i % 4 === 0;
    const r1 = major ? 70 : 74;
    const r2 = 78;
    root.append(svg("line", {
      x1: (cx + Math.cos(angle) * r1).toFixed(2), y1: (cy + Math.sin(angle) * r1).toFixed(2),
      x2: (cx + Math.cos(angle) * r2).toFixed(2), y2: (cy + Math.sin(angle) * r2).toFixed(2),
      class: major ? "hub-emblem-tick is-major" : "hub-emblem-tick"
    }));
  }

  const body = svg("g", { class: `hub-emblem-body is-${motif}` });

  if (motif === "compass") {
    body.append(svg("circle", { cx, cy, r: 56, class: "hub-emblem-hair" }));
    body.append(svg("path", { d: "M100 46 L112 100 L100 154 L88 100 Z", class: "hub-emblem-solid" }));
    body.append(svg("path", { d: "M100 46 L112 100 L88 100 Z", class: "hub-emblem-accent" }));
    body.append(svg("circle", { cx, cy, r: 5, class: "hub-emblem-dot" }));
  } else if (motif === "hourglass") {
    body.append(svg("rect", { x: 62, y: 40, width: 76, height: 6, rx: 3, class: "hub-emblem-solid" }));
    body.append(svg("rect", { x: 62, y: 154, width: 76, height: 6, rx: 3, class: "hub-emblem-solid" }));
    body.append(svg("path", { d: "M68 46 H132 L104 100 L132 154 H68 L96 100 Z", class: "hub-emblem-line" }));
    body.append(svg("path", { d: "M100 100 L112 148 H88 Z", class: "hub-emblem-accent" }));
    body.append(svg("line", { x1: 100, y1: 52, x2: 100, y2: 100, class: "hub-emblem-line" }));
  } else if (motif === "lantern") {
    body.append(svg("path", { d: "M100 34 a24 24 0 0 1 24 24", class: "hub-emblem-line" }));
    body.append(svg("path", { d: "M100 34 a24 24 0 0 0 -24 24", class: "hub-emblem-line" }));
    body.append(svg("path", { d: "M64 62 H136 L124 76 H76 Z", class: "hub-emblem-solid" }));
    body.append(svg("rect", { x: 74, y: 76, width: 52, height: 62, rx: 6, class: "hub-emblem-line" }));
    body.append(svg("path", { d: "M100 88 L110 118 H90 Z", class: "hub-emblem-accent" }));
    body.append(svg("rect", { x: 68, y: 138, width: 64, height: 8, rx: 4, class: "hub-emblem-solid" }));
    body.append(svg("line", { x1: 88, y1: 76, x2: 88, y2: 138, class: "hub-emblem-hair" }));
    body.append(svg("line", { x1: 112, y1: 76, x2: 112, y2: 138, class: "hub-emblem-hair" }));
  } else if (motif === "window") {
    body.append(svg("rect", { x: 56, y: 46, width: 88, height: 108, rx: 8, class: "hub-emblem-line" }));
    body.append(svg("line", { x1: 100, y1: 50, x2: 100, y2: 150, class: "hub-emblem-hair" }));
    body.append(svg("line", { x1: 60, y1: 100, x2: 140, y2: 100, class: "hub-emblem-hair" }));
    body.append(svg("path", { d: "M78 150 v-26 a22 22 0 0 1 44 0 v26", class: "hub-emblem-accent" }));
    body.append(svg("circle", { cx: 100, cy: 74, r: 12, class: "hub-emblem-hair" }));
  } else if (motif === "orbit") {
    body.append(svg("circle", { cx, cy, r: 16, class: "hub-emblem-solid" }));
    body.append(svg("ellipse", { cx, cy, rx: 62, ry: 26, class: "hub-emblem-line" }));
    body.append(svg("ellipse", { cx, cy, rx: 62, ry: 26, class: "hub-emblem-line", transform: "rotate(60 100 100)" }));
    body.append(svg("ellipse", { cx, cy, rx: 62, ry: 26, class: "hub-emblem-line", transform: "rotate(-60 100 100)" }));
    body.append(svg("circle", { cx: 162, cy: 100, r: 5, class: "hub-emblem-accent" }));
  } else if (motif === "lake" || motif === "dune") {
    for (let i = 0; i < 5; i++) {
      const y = 86 + i * 14;
      const spread = 46 - i * 3;
      body.append(svg("path", {
        d: `M${100 - spread} ${y} q ${spread / 2} ${i % 2 ? -8 : 8} ${spread} 0 q ${spread / 2} ${i % 2 ? 8 : -8} ${spread} 0`,
        class: i === 0 ? "hub-emblem-accent" : "hub-emblem-hair"
      }));
    }
    body.append(svg("circle", { cx: 100, cy: 62, r: 14, class: "hub-emblem-solid" }));
  } else if (motif === "archive") {
    [72, 100, 128].forEach((x, i) => {
      body.append(svg("rect", { x: x - 9, y: 62 + (i === 1 ? 0 : 6), width: 18, height: 82 - (i === 1 ? 0 : 6), rx: 3, class: i === 1 ? "hub-emblem-solid" : "hub-emblem-line" }));
    });
    body.append(svg("line", { x1: 56, y1: 152, x2: 144, y2: 152, class: "hub-emblem-hair" }));
  } else if (motif === "pda") {
    body.append(svg("rect", { x: 60, y: 50, width: 80, height: 100, rx: 10, class: "hub-emblem-line" }));
    for (let i = 0; i < 5; i++) {
      const y = 72 + i * 16;
      const w = i === 4 ? 30 : 54;
      body.append(svg("line", { x1: 100 - w / 2, y1: y, x2: 100 + w / 2, y2: y, class: i === 0 ? "hub-emblem-accent" : "hub-emblem-hair" }));
    }
  } else {
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2;
      body.append(svg("line", {
        x1: (cx + Math.cos(angle) * 18).toFixed(2), y1: (cy + Math.sin(angle) * 18).toFixed(2),
        x2: (cx + Math.cos(angle) * 58).toFixed(2), y2: (cy + Math.sin(angle) * 58).toFixed(2),
        class: "hub-emblem-hair"
      }));
    }
    body.append(svg("circle", { cx, cy, r: 20, class: "hub-emblem-line" }));
    body.append(svg("circle", { cx, cy, r: 8, class: "hub-emblem-accent" }));
    body.append(svg("circle", { cx, cy, r: 62, class: "hub-emblem-hair" }));
  }

  root.append(body);
  return root;
}

/* ---------- Установка Хаба ---------- */
/* ---------- v4.7: «Пульс недели» (чистая сводка без баллов, рейтингов и укоров) ---------- */
export const PULSE_HIDDEN_LS = "hub_pulse_hidden_v1";
export const PULSE_OPEN_LS = "hub_pulse_open_v1";
export const PULSE_MONEY_LS = "hub_pulse_money_v1";
export const PULSE_MODE_LS = "hub_pulse_mode_v1";
export const PULSE_MATH_LS = "hub_pulse_math_v1";
export const PULSE_MONEY_MASK = "••••";
const PULSE_CURRENCY_SYMBOLS = Object.freeze({ RUB: "₽", RSD: "дин", GEL: "₾", USD: "$", EUR: "€" });

function pulseShiftDay(dayKey, delta) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dayKey || ""));
  if (!match) return "";
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + delta));
  return date.toISOString().slice(0, 10);
}
function pulseCount(value) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n > 0 ? n : 0;
}
function pulseDayOfValue(value) {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return value.trim();
  const stamp = Number(value);
  if (!Number.isFinite(stamp) || stamp <= 0) return "";
  return localDayKeyFor(new Date(stamp));
}

/* v5.24: одна форма для всех счётчиков Пульса и Хаба. */
export function pluralRu(n, forms = ["", "", ""]) {
  const count = Math.abs(Math.trunc(Number(n) || 0));
  const list = Array.isArray(forms) ? forms : ["", "", ""];
  const mod100 = count % 100;
  const mod10 = count % 10;
  const index = mod100 >= 11 && mod100 <= 14 ? 2 : mod10 === 1 ? 0 : mod10 >= 2 && mod10 <= 4 ? 1 : 2;
  return String(list[index] ?? list[2] ?? "");
}

const PULSE_UNITS = Object.freeze({
  books: ["слово", "слова", "слов"],
  habits: ["отметка", "отметки", "отметок"],
  roadmap: ["дело", "дела", "дел"],
  planner: ["дело", "дела", "дел"],
  math: ["задача", "задачи", "задач"]
});

function pulseUnit(id, value) {
  return pluralRu(value, PULSE_UNITS[id] || ["", "", ""]);
}
export function pulseFormatMoney(cents, currency) {
  const whole = Math.round(Number(cents));
  const safe = Number.isFinite(whole) ? whole : 0;
  const code = String(currency || "").toUpperCase();
  const symbol = PULSE_CURRENCY_SYMBOLS[code] || code;
  const amount = (safe / 100).toLocaleString("ru-RU", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  return symbol ? `${amount} ${symbol}` : amount;
}

/* Окно — 7 календарных дней, включая сегодня. Недостающий источник даёт спокойный ноль, никогда NaN. */
export function buildWeeklyPulse(sources = {}, todayISO = localDayKeyFor(), days = 7) {
  const src = sources && typeof sources === "object" ? sources : {};
  const to = /^\d{4}-\d{2}-\d{2}$/.test(String(todayISO)) ? String(todayISO) : localDayKeyFor();
  const span = Math.max(1, Math.min(31, Math.round(Number(days) || 7)));
  const from = pulseShiftDay(to, -(span - 1));
  const inWindow = day => typeof day === "string" && day >= from && day <= to;

  const words = (Array.isArray(src.srsCards) ? src.srsCards : []).filter(card => card && inWindow(pulseDayOfValue(card.last_review_at))).length;
  const readingMinutes = pulseCount(src.readingMinutes);
  const marks = (Array.isArray(src.habitLogs) ? src.habitLogs : []).reduce((sum, log) => (
    log && !log.deleted && inWindow(String(log.date || "")) ? sum + pulseCount(log.count) : sum
  ), 0);
  const tasks = (Array.isArray(src.roadmapTasks) ? src.roadmapTasks : []).filter(task => task && task.done !== false && inWindow(pulseDayOfValue(task.completedAt))).length;
  const math = pulseCount(src.mathSolved);
  const plannerDone = (Array.isArray(src.plannerTasks) ? src.plannerTasks : []).filter(task => (
    task && task.done === true && !task.deleted && inWindow(String(task.date || "").slice(0, 10))
  )).length;

  const byCurrency = new Map();
  for (const item of Array.isArray(src.expenses) ? src.expenses : []) {
    if (!item || item.deleted || !inWindow(String(item.date || "").slice(0, 10))) continue;
    const cents = Math.round(Number(item.amountCents));
    if (!Number.isFinite(cents) || cents <= 0) continue;
    const code = String(item.currency || "").toUpperCase() || "—";
    byCurrency.set(code, (byCurrency.get(code) || 0) + cents);
  }
  const totals = [...byCurrency.entries()].sort((a, b) => b[1] - a[1]).map(([currency, cents]) => ({ currency, cents, text: pulseFormatMoney(cents, currency) }));

  const readingUnit = pluralRu(readingMinutes, ["минута", "минуты", "минут"]);
  const rows = [
    { id: "books", icon: "book_en", label: "Книги EN", text: `${words} ${pulseUnit("books", words)} повторено${readingMinutes ? ` · ${readingMinutes} ${readingUnit} чтения` : ""}`, value: words },
    { id: "habits", icon: "habits", label: "Привычки", text: `${marks} ${pulseUnit("habits", marks)} ${span === 1 ? "за сегодня" : "за 7 дней"}`, value: marks },
    { id: "roadmap", icon: "roadmap", label: "Roadmap", text: `${tasks} ${pulseUnit("roadmap", tasks)} закрыто`, value: tasks },
    { id: "math", icon: "math", label: "Математика", text: `${math} ${pulseUnit("math", math)} решено`, value: math }
  ];
  const moneyText = totals.length ? totals.map(item => item.text).join(" · ") : "0";
  const quiet = rows.every(row => row.value === 0);
  return { from, to, days: span, plannerDone, rows, expenses: { totals, text: moneyText, empty: !totals.length }, quiet };
}

/* Дельта решённых задач считается от снимков суммарного прогресса perelman.*. */
export function pulseMathDelta(snapshots, score, todayISO) {
  const list = (Array.isArray(snapshots) ? snapshots : [])
    .filter(item => item && typeof item.d === "string" && Number.isFinite(Number(item.s)))
    .sort((a, b) => a.d.localeCompare(b.d));
  const current = Number.isFinite(Number(score)) ? Number(score) : 0;
  if (!list.length) return 0;
  const from = pulseShiftDay(todayISO, -6);
  const before = list.filter(item => item.d < from);
  const base = before.length ? before[before.length - 1] : list[0];
  return Math.max(0, Math.round(current - Number(base.s)));
}

/* Безопасное чтение IndexedDB без создания пустой базы (upgrade отменяется). */
function pulseReadStore(dbName, storeName) {
  return new Promise(resolve => {
    if (typeof indexedDB === "undefined") { resolve([]); return; }
    let request;
    try { request = indexedDB.open(dbName); } catch { resolve([]); return; }
    request.onupgradeneeded = () => { try { request.transaction.abort(); } catch { /* базы нет */ } };
    request.onerror = () => resolve([]);
    request.onblocked = () => resolve([]);
    request.onsuccess = () => {
      const db = request.result;
      try {
        if (!db.objectStoreNames.contains(storeName)) { db.close(); resolve([]); return; }
        const get = db.transaction(storeName, "readonly").objectStore(storeName).getAll();
        get.onsuccess = () => { db.close(); resolve(Array.isArray(get.result) ? get.result : []); };
        get.onerror = () => { db.close(); resolve([]); };
      } catch { try { db.close(); } catch { /* уже закрыта */ } resolve([]); }
    };
  });
}

/* v5.6 (P1-06): та же оценка прогресса «Живой математики», но без импорта модуля. */
function pulseMathLeaf(value, depth = 0) {
  if (depth > 6 || value == null) return 0;
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : 0;
  if (value === true) return 1;
  if (Array.isArray(value)) return value.reduce((sum, item) => sum + pulseMathLeaf(item, depth + 1), 0);
  if (typeof value === "object") return Object.values(value).reduce((sum, item) => sum + pulseMathLeaf(item, depth + 1), 0);
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return 0;
    try { return pulseMathLeaf(JSON.parse(trimmed), depth + 1); } catch { return 0; }
  }
  return 0;
}
export function pulseMathScore(storage) {
  let total = 0;
  const store = storage || (typeof localStorage === "undefined" ? null : localStorage);
  if (!store || typeof store.length !== "number") return 0;
  for (let i = 0; i < store.length; i += 1) {
    const key = store.key(i);
    if (!key || !key.startsWith("perelman.")) continue;
    const value = store.getItem(key);
    if (typeof value === "string" && value.length <= 20000) total += pulseMathLeaf(value);
  }
  return total;
}


/* ================= v5.58: Unified Offline Hub Search =================
   Семь локальных источников, ноль сети. Поиск читый и предсказуемый:
   RU/EN-нормализация, все токены запроса, заголовок важнее тела, свежесть
   решает ничьи. Секретные и служебные хранилища сюда не попадают вовсе. */
export const HUB_SEARCH_CATEGORIES = Object.freeze([
  Object.freeze({ id: "notes", label: "Заметки", icon: "notes" }),
  Object.freeze({ id: "planner", label: "Дела", icon: "planner" }),
  Object.freeze({ id: "habits", label: "Привычки", icon: "habits" }),
  Object.freeze({ id: "srs", label: "Слова", icon: "book_open" }),
  Object.freeze({ id: "cards", label: "Карты", icon: "vault" }),
  Object.freeze({ id: "expenses", label: "Траты", icon: "expenses" }),
  Object.freeze({ id: "news", label: "Новости", icon: "news" })
]);
export const HUB_SEARCH_CATEGORY_IDS = Object.freeze(HUB_SEARCH_CATEGORIES.map(item => item.id));
const HUB_SEARCH_CATEGORY_ALIASES = Object.freeze({
  note: "notes", notes: "notes", заметки: "notes",
  planner: "planner", plan: "planner", task: "planner", tasks: "planner", дела: "planner",
  habit: "habits", habits: "habits", привычки: "habits",
  srs: "srs", word: "srs", words: "srs", vocab: "srs", vocabulary: "srs", слова: "srs",
  card: "cards", cards: "cards", vault: "cards", loyalty: "cards", карты: "cards",
  expense: "expenses", expenses: "expenses", money: "expenses", траты: "expenses",
  news: "news", digest: "news", новости: "news"
});

export function normalizeHubSearchText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("ru")
    .replace(/ё/g, "е")
    .replace(/[^a-z0-9а-я]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeHubSearchCategory(value) {
  const key = String(value ?? "").trim().toLocaleLowerCase("ru");
  if (!key || key === "all" || key === "все") return "all";
  return HUB_SEARCH_CATEGORY_ALIASES[key] || (HUB_SEARCH_CATEGORY_IDS.includes(key) ? key : "all");
}

function hubSearchEntryIsPrivate(entry) {
  if (!entry || typeof entry !== "object") return true;
  const category = normalizeHubSearchCategory(entry.category || entry.source);
  if (category === "notes" && String(entry.folder || "").trim().toLocaleLowerCase("en") === "secret") return true;
  if (entry.secret === true || entry.sealed === true || entry.encrypted === true) return true;
  if (entry.deleted === true || entry.trashed === true) return true;
  if (Number.isFinite(Number(entry.deletedAt)) && Number(entry.deletedAt) > 0) return true;
  return false;
}

function hubSearchEntryText(entry) {
  const title = String(entry?.title || entry?.name || entry?.lemma || entry?.headline || "").trim();
  const body = String(entry?.body || entry?.text || entry?.summary || entry?.subtitle || entry?.description || entry?.note || "").trim();
  return { title, body };
}

function hubSearchScore(entry, phrase, tokens) {
  const { title, body } = hubSearchEntryText(entry);
  const nTitle = normalizeHubSearchText(title);
  const nBody = normalizeHubSearchText(body);
  let score = 0;
  if (nTitle && nTitle === phrase) score += 520;
  else if (nTitle.startsWith(phrase)) score += 360;
  else if (nTitle.includes(phrase)) score += 220;
  if (nBody.includes(phrase)) score += 70;
  for (const token of tokens) {
    if (nTitle.startsWith(token)) score += 42;
    else if (nTitle.includes(token)) score += 28;
    if (nBody.includes(token)) score += 8;
  }
  return score;
}

export function searchHubIndex(entries, query, { category = "all", limit = 40 } = {}) {
  const list = Array.isArray(entries) ? entries : [];
  const wantedCategory = normalizeHubSearchCategory(category);
  const cap = Math.max(0, Math.min(200, Math.floor(Number(limit) || 0)));
  const countsByCategory = {};
  for (const id of HUB_SEARCH_CATEGORY_IDS) countsByCategory[id] = 0;
  const phrase = normalizeHubSearchText(query);
  const tokens = phrase ? phrase.split(" ").filter(Boolean) : [];
  if (!tokens.length) return { total: 0, countsByCategory, items: [] };
  const rows = [];
  for (const entry of list) {
    if (hubSearchEntryIsPrivate(entry)) continue;
    const entryCategory = normalizeHubSearchCategory(entry.category || entry.source);
    if (!HUB_SEARCH_CATEGORY_IDS.includes(entryCategory)) continue;
    const { title, body } = hubSearchEntryText(entry);
    const haystack = normalizeHubSearchText(title + " " + body);
    if (!haystack || !tokens.every(token => haystack.includes(token))) continue;
    countsByCategory[entryCategory] += 1;
    const score = hubSearchScore(entry, phrase, tokens);
    rows.push({
      id: String(entry.id || ""),
      category: entryCategory,
      title: title || body.slice(0, 80),
      body,
      updatedAt: Number(entry.updatedAt || entry.createdAt || entry.date || 0) || 0,
      score,
      route: entry.route && typeof entry.route === "object" ? { ...entry.route } : null,
      source: entry.source || ""
    });
  }
  rows.sort((a, b) => b.score - a.score || b.updatedAt - a.updatedAt || a.title.localeCompare(b.title, "ru"));
  const total = rows.length;
  const filtered = wantedCategory === "all" ? rows : rows.filter(row => row.category === wantedCategory);
  return { total, countsByCategory, items: filtered.slice(0, cap) };
}

function hubSearchJsonArray(env, key) {
  try {
    const raw = env?.localStorage?.getItem?.(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && Array.isArray(parsed.items)) return parsed.items;
    return [];
  } catch { return []; }
}

function hubSearchIdbAll(env, dbName, storeName, timeoutMs = 1800) {
  return new Promise(resolve => {
    let settled = false;
    const done = value => { if (!settled) { settled = true; resolve(Array.isArray(value) ? value : []); } };
    try {
      const factory = env?.indexedDB;
      if (!factory || typeof factory.open !== "function") return done([]);
      const request = factory.open(dbName);
      const timer = setTimeout(() => done([]), timeoutMs);
      request.onerror = () => { clearTimeout(timer); done([]); };
      request.onblocked = () => { clearTimeout(timer); done([]); };
      request.onsuccess = () => {
        clearTimeout(timer);
        const db = request.result;
        try {
          if (!db.objectStoreNames.contains(storeName)) { try { db.close(); } catch { /* уже закрыта */ } return done([]); }
          const tx = db.transaction(storeName, "readonly");
          const all = tx.objectStore(storeName).getAll();
          all.onsuccess = () => { try { db.close(); } catch { /* уже закрыта */ } done(all.result); };
          all.onerror = () => { try { db.close(); } catch { /* уже закрыта */ } done([]); };
        } catch { try { db.close(); } catch { /* уже закрыта */ } done([]); }
      };
    } catch { done([]); }
  });
}

function hubSearchStamp(value) {
  if (Number.isFinite(Number(value))) return Number(value);
  const parsed = Date.parse(String(value || ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

function hubSearchPush(map, entry) {
  if (!entry || !entry.id || hubSearchEntryIsPrivate(entry)) return;
  const key = String(entry.category || "") + "|" + String(entry.id);
  const prev = map.get(key);
  if (!prev || Number(entry.updatedAt || 0) >= Number(prev.updatedAt || 0)) map.set(key, entry);
}

/* Собираем только разрешённые семь источников. Секретные заметки,
   документы Сейфа и ключи ИИ не читаются и не индексируются. */
/* v5.83: теги идут отдельной группой «· #тег», а не слипаются с текстом заметки. */
function hubSearchTagLine(tags) {
  const list = (Array.isArray(tags) ? tags : []).map(tag => String(tag || "").trim().replace(/^#+/, "")).filter(Boolean);
  return list.length ? "· " + list.map(tag => "#" + tag).join(" ") : "";
}

/* v5.84: этот блок живёт и в изоляции (tests/v558 режет его и запускает без
   импортов hub.js). Поэтому помощники надгробий и чистки глоссов вызываются
   только если реально доступны, иначе работают локальные безопасные версии. */
function hubSearchGloss(value) {
  if (typeof cleanWikiGloss === "function") {
    try { return cleanWikiGloss(value); } catch { /* локальная чистка ниже */ }
  }
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function hubSearchTimeOf(item) {
  if (!item || typeof item !== "object") return 0;
  for (const key of ["updatedAt", "deletedAt", "updated_at", "doneAt", "completedAt", "createdAt"]) {
    const raw = item[key];
    if (raw == null || raw === "") continue;
    const num = typeof raw === "number" ? raw : Date.parse(String(raw));
    if (Number.isFinite(num) && num > 0) return num;
  }
  return 0;
}

function hubSearchReadTombstones(ls, key, reader) {
  if (typeof reader === "function") {
    try {
      const list = reader(ls || null);
      if (Array.isArray(list)) return list;
    } catch { /* локальный разбор ниже */ }
  }
  try {
    const raw = ls?.getItem?.(key);
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) return parsed;
    if (parsed && Array.isArray(parsed.items)) return parsed.items;
    return [];
  } catch { return []; }
}

function hubSearchFilterTombstoned(items, tombstones) {
  if (typeof filterTombstoned === "function") {
    try { return filterTombstoned(items, tombstones); } catch { /* локальная фильтрация ниже */ }
  }
  const list = Array.isArray(items) ? items : [];
  const index = new Map();
  for (const stone of Array.isArray(tombstones) ? tombstones : []) {
    if (typeof stone === "string") {
      const id = stone.trim();
      if (id) index.set(id, Number.MAX_SAFE_INTEGER);
      continue;
    }
    if (!stone || typeof stone !== "object") continue;
    const id = String(stone.id ?? stone.key ?? "").trim();
    if (!id) continue;
    const stamp = Number(stone.deletedAt ?? stone.deleted ?? stone.at) || 0;
    if (!index.has(id) || index.get(id) < stamp) index.set(id, stamp);
  }
  if (!index.size) return list.slice();
  return list.filter(item => {
    if (!item || typeof item !== "object") return false;
    const id = String(item.id ?? item.habitId ?? "").trim();
    const deletedAt = index.get(id) || 0;
    if (deletedAt <= 0) return true;
    return hubSearchTimeOf(item) > deletedAt;
  });
}

export async function collectHubSearchIndex({ env = globalThis, app: appRef = null } = {}) {
  const runtime = env || globalThis;
  const application = appRef || runtime?.earApp || null;
  const map = new Map();
  const add = entry => hubSearchPush(map, entry);
  const epoch = value => hubSearchStamp(value);

  try {
    const notesDb = await hubSearchIdbAll(runtime, "hub_notes_db", "notes");
    for (const note of notesDb) {
      if (!note || note.deleted === true || note.deletedAt) continue;
      if (String(note.folder || "").toLocaleLowerCase("en") === "secret") continue;
      add({
        id: "note:" + String(note.id || ""), category: "notes",
        title: note.title, body: [note.body, hubSearchTagLine(note.tags)].filter(Boolean).join("\n"),
        updatedAt: epoch(note.updatedAt || note.createdAt), route: { moduleId: "notes" }
      });
    }
  } catch { /* заметки могут быть ещё не созданы */ }
  for (const note of hubSearchJsonArray(runtime, "hub_notes_v1")) {
    if (!note || note.deleted === true || note.deletedAt) continue;
    if (String(note.folder || "").toLocaleLowerCase("en") === "secret") continue;
    add({
      id: "note:" + String(note.id || ""), category: "notes",
      title: note.title, body: [note.body, hubSearchTagLine(note.tags)].filter(Boolean).join("\n"),
      updatedAt: epoch(note.updatedAt || note.createdAt), route: { moduleId: "notes" }
    });
  }

  const plannerTasks = await hubSearchIdbAll(runtime, "hub_planner_db", "tasks");
  /* v5.84: призраки не находятся и поиском — ни в задачах, ни в привычках. */
  const searchStorage = runtime?.localStorage || null;
  const searchTaskTombstones = hubSearchReadTombstones(
    searchStorage, "hub_task_tombstones_v1",
    typeof readTaskTombstones === "function" ? readTaskTombstones : null
  );
  const searchHabitTombstones = hubSearchReadTombstones(
    searchStorage, "hub_habit_tombstones_v1",
    typeof readHabitTombstones === "function" ? readHabitTombstones : null
  );
  const plannerMirror = hubSearchFilterTombstoned(hubSearchJsonArray(runtime, "hub_planner_mirror_v1"), searchTaskTombstones);
  for (const task of hubSearchFilterTombstoned([...plannerTasks, ...plannerMirror], searchTaskTombstones)) {
    if (!task || task.deleted === true || Number(task.deletedAt) > 0) continue;
    add({
      id: "planner:" + String(task.id || ""), category: "planner", title: task.title,
      body: [task.note, task.tag, task.date].filter(Boolean).join(" "),
      updatedAt: epoch(task.updatedAt || task.createdAt || task.date), route: { moduleId: "planner" }
    });
  }

  const habitRows = hubSearchFilterTombstoned(
    await hubSearchIdbAll(runtime, "hub_habits_db", "habits"),
    searchHabitTombstones
  );
  for (const habit of habitRows) {
    if (!habit || habit.deleted === true || Number(habit.deletedAt) > 0) continue;
    add({
      id: "habit:" + String(habit.id || ""), category: "habits", title: habit.name || habit.title,
      body: [habit.note, habit.description, habit.keywords, habit.category].filter(Boolean).join(" "),
      updatedAt: epoch(habit.updatedAt || habit.createdAt),
      route: { moduleId: "habits", highlightHabitId: String(habit.id || "") }
    });
  }

  const indexedWords = new Set();
  try {
    const cards = application?.storage?.all ? await application.storage.all("srs_cards") : [];
    for (const card of Array.isArray(cards) ? cards : []) {
      if (!card || card.deleted === true) continue;
      indexedWords.add(String(card.lemma || "").toLocaleLowerCase("en"));
      add({
        id: "srs:" + String(card.key || card.lemma || ""), category: "srs", title: card.lemma,
        body: [(typeof cleanWikiGloss === "function" ? cleanWikiGloss(card.translation || "") : hubSearchGloss(card.translation || "")), hubSearchGloss(card.ru || ""), card.en_def, card.context, card.example].filter(Boolean).join(" "),
        updatedAt: epoch(card.updated_at || card.created_at), route: { moduleId: "srs" }
      });
    }
  } catch { /* SRS может быть ещё не смонтирован */ }
  for (const item of hubSearchJsonArray(runtime, "hub_unknown_queue_v1")) {
    if (!item || item.deleted === true) continue;
    indexedWords.add(String(item.lemma || item.word || "").toLocaleLowerCase("en"));
    add({
      id: "srsq:" + String(item.lemma || item.word || ""), category: "srs", title: item.lemma || item.word,
      body: [item.sentence, item.translation].filter(Boolean).join(" "),
      updatedAt: epoch(item.addedAt || item.updatedAt), route: { moduleId: "srs" }
    });
  }

  /* v5.85: слова из двух баз (актив и очередь) тоже находятся поиском. */
  let vocabStore = null;
  try { vocabStore = JSON.parse(runtime?.localStorage?.getItem?.("hub_vocab_two_db_v1") || "null"); } catch { vocabStore = null; }
  for (const base of [vocabStore?.active, vocabStore?.unknown]) {
    for (const [word, record] of Object.entries(base && typeof base === "object" ? base : {})) {
      if (indexedWords.has(word)) continue;
      indexedWords.add(word);
      add({
        id: "srsq:" + word, category: "srs", title: record?.word || word,
        body: [record?.ru, record?.enDef, record?.context].filter(Boolean).join(" "),
        updatedAt: epoch(record?.updatedAt || record?.addedAt), route: { moduleId: "srs" }
      });
    }
  }

  for (const card of hubSearchJsonArray(runtime, "hub_vault_cards_v1")) {
    if (!card || card.deleted === true) continue;
    add({
      id: "card:" + String(card.id || ""), category: "cards", title: card.title || card.name,
      body: [card.note, card.holder].filter(Boolean).join(" "),
      updatedAt: epoch(card.updatedAt || card.createdAt), route: { moduleId: "vault", tab: "cards" }
    });
  }

  const expenseRows = await hubSearchIdbAll(runtime, "hub_expenses_db", "expenses");
  for (const expense of expenseRows) {
    if (!expense || expense.deleted === true || Number(expense.deletedAt) > 0) continue;
    add({
      id: "expense:" + String(expense.id || ""), category: "expenses",
      title: expense.comment || expense.catId || "Расход",
      body: [expense.catId, expense.currency, expense.amount, expense.date, expense.type].filter(Boolean).join(" "),
      updatedAt: epoch(expense.updatedAt || expense.date || expense.createdAtLocal), route: { moduleId: "expenses" }
    });
  }

  for (const item of hubSearchJsonArray(runtime, "hub_news_digest_v1")) {
    if (!item) continue;
    add({
      id: "news:" + String(item.id || item.url || ""), category: "news", title: item.title,
      body: [item.summary, item.details, item.source, item.sphereLabel].filter(Boolean).join(" "),
      updatedAt: epoch(item.createdAt || item.publishedAt || item.date), route: { moduleId: "news" }
    });
  }

  return [...map.values()].sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
}

export function installHub(app, options = {}) {
  const state = {
    themes: normalizeModuleThemes(options.themes || readJsonLS(MODULE_THEMES_LS, {})),
    modes: normalizeModuleModes(options.modes || readJsonLS(MODULE_MODES_LS, {})),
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
  /* v5.34: ярлыки Android/manifest — разбираем ещё до первого кадра. */
  const reminderLaunch = parseReminderLaunch(typeof window !== "undefined" ? window.location.search : "");
  const launchAction = reminderLaunch ? null : parseLaunchAction(typeof window !== "undefined" ? window.location.search : "");
  const quickHost = el("div", { class: "hub-quick-wrap", "data-testid": "hub-quick-wrap" });
  let quickApi = null;
  let quickReturnFocus = null;
  const quickOverlay = el("div", { class: "hub-quick-overlay", "data-testid": "hub-quick-overlay", hidden: true, "aria-hidden": "true" });
  const quickBackdrop = el("div", { class: "hub-quick-backdrop", "aria-hidden": "true" });
  const quickSheet = el("section", { class: "hub-quick-sheet", role: "dialog", "aria-modal": "true", "aria-label": "Быстрая запись" });
  const quickSheetHead = el("div", { class: "hub-quick-sheet-head" });
  const quickClose = el("button", { type: "button", class: "hub-quick-sheet-close", "data-testid": "hub-quick-close", "aria-label": "Закрыть быструю запись", text: "×" });
  quickSheetHead.append(el("h2", { class: "hub-quick-sheet-title", text: "Быстрая запись" }), quickClose);
  quickSheet.append(quickSheetHead, quickHost);
  quickOverlay.append(quickBackdrop, quickSheet);
  document.body.append(quickOverlay);
  quickBackdrop.addEventListener("click", () => closeQuickCaptureSheet());
  quickClose.addEventListener("click", () => closeQuickCaptureSheet());
  quickOverlay.addEventListener("keydown", event => {
    /* v5.59: быстрая запись — верхний слой. Escape гасит только её и не доходит до Хаба. */
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeQuickCaptureSheet(); }
  });

  function openQuickCaptureSheet(withVoice = false, mode = "") {
    if (!quickOverlay.hidden) {
      if (mode) quickApi?.open?.(mode); else quickApi?.focus?.();
      if (withVoice) quickApi?.startVoice?.();
      return;
    }
    quickReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    quickOverlay.hidden = false;
    quickOverlay.setAttribute("aria-hidden", "false");
    document.body.classList.add("hub-quick-open");
    if (mode) quickApi?.open?.(mode); else quickApi?.focus?.();
    if (withVoice) { try { quickApi?.startVoice?.(); } catch { /* голос не блокирует лист */ } }
  }

  function hideQuickCaptureSheet() {
    if (quickOverlay.hidden) return;
    quickOverlay.hidden = true;
    quickOverlay.setAttribute("aria-hidden", "true");
    document.body.classList.remove("hub-quick-open");
    try { quickReturnFocus?.focus?.({ preventScroll: true }); } catch { /* фокус вернётся сам */ }
    quickReturnFocus = null;
  }

  function closeQuickCaptureSheet() {
    if (quickOverlay.hidden) return;
    try { quickApi?.stopVoice?.(); } catch { /* распознавание уже остановлено */ }
    /* v5.55: закрытие по фону, Escape или «×» очищает черновик — лист открывается чистым. */
    try { quickApi?.close?.(); } catch { /* очистка не критична */ }
    hideQuickCaptureSheet();
  }
  let pulseNode = null;
  let vaultBannerNode = null;
  let dayWatcher = null;
  /* v5.57: погодный слой Хаба — город, кэш и четыре модели Open-Meteo. */
  let weatherCity = readWeatherCityPreference();
  const initialWeatherCache = readWeatherCache(weatherCity);
  let weatherConsensus = initialWeatherCache?.payload ? buildWeatherConsensus(initialWeatherCache.payload) : null;
  let weatherSavedAt = Number(initialWeatherCache?.savedAt) || 0;
  let weatherFromCache = Boolean(initialWeatherCache);
  let weatherStale = initialWeatherCache ? Boolean(initialWeatherCache.stale) : true;
  let weatherLoading = false;
  let weatherError = "";
  let weatherSeq = 0;
  let weatherFetchAbort = null;
  let weatherPillNode = null;
  let weatherDialog = null;
  let weatherBody = null;
  let weatherTitle = null;
  let weatherRegion = null;
  let weatherRefreshBtn = null;
  let weatherToggleBtn = null;
  let weatherCityDrawer = null;
  let weatherCityInput = null;
  let weatherCityResults = null;
  let weatherCityMessage = null;
  let weatherCityTimer = 0;
  let weatherCityAbort = null;
  let weatherCitySeq = 0;
  let weatherHorizon = 7;
  let weatherExpandedDay = 0;

  const cloud = createCloudSync(app);
  let settingsDialog = null;
  let backupNote = el("p", { class: "hub-muted", text: "" });
  let cloudChip = el("button", { type: "button", class: "hub-cloud-chip" });
  cloudChip.addEventListener("click", async () => {
    const status = cloud.status()?.status;
    if (status === "signed") { try { await cloud.flush(); } catch { /* повторится позже */ } void refreshCloudChip(); return; }
    if (status === "offline") { notify("Нет сети — данные останутся на устройстве"); return; }
    try {
      const result = await cloud.signIn();
      /* v5.48: блокировка окна на Safari объясняется словами, а не тишиной. */
      if (result?.message) notify(result.message);
    } catch (error) { notify("Вход не удался: " + (error?.message || "попробуйте позже")); }
  });
  let bannerHost = el("div", { class: "hub-banner-host" });
  let usbCompactHost = el("div", { class: "hub-usb-compact-host" });
  let verifiedQuotes = [];
  let verifiedLoaded = false;
  let cardQuote = null;
  const quoteCardHosts = new Set();
  /* v5.6 (P1-06): один AbortController на все глобальные слушатели Хаба + защита от гонок монтирования. */
  const hubAbort = new AbortController();
  /* v5.80: настройки просят планировщик проверить время сразу после изменения. */
  let reminderScanRef = null;
  const globalOpts = extra => ({ ...(extra || {}), signal: hubAbort.signal });
  /* v5.83 (UX1): стартовый фокус на кнопке (а значит и кольцо) — только для клавиатуры.
     Safari и Chrome считают программный фокус «клавиатурным», одним CSS это не убрать. */
  let keyboardInput = false;
  document.addEventListener("keydown", () => { keyboardInput = true; }, globalOpts({ capture: true }));
  document.addEventListener("pointerdown", () => { keyboardInput = false; }, globalOpts({ capture: true }));
  const calmFocus = node => {
    if (keyboardInput || !node) return;
    try { node.setAttribute("tabindex", "-1"); node.focus({ preventScroll: true }); } catch { /* фокус не критичен */ }
  };
  let unsubSyncBus = () => {};
  let mountSeq = 0;

  const notify = (message, kind) => {
    if (typeof app?.notify === "function") app.notify(message, kind ? { kind } : undefined);
    else if (typeof app?.toast === "function") app.toast(message);
  };

  /* v4.4 (P0-7): тема, выбранная во второй вкладке, применяется и здесь. */
  const resyncFromOtherTabs = () => {
    try {
      state.themes = normalizeModuleThemes(readJsonLS(MODULE_THEMES_LS, {}));
      state.modes = normalizeModuleModes(readJsonLS(MODULE_MODES_LS, {}));
      applyTheme(state.moduleId || "hub");
    } catch { /* хранилище недоступно */ }
  };
  try {
    const off = syncBus.subscribe(message => {
      if (message?.type === "storage" && (message.store === "settings" || message.store === "hub_prefs")) resyncFromOtherTabs();
      if (message?.type === "storage" && [VAULT_EXPIRY_HINTS_LS, VAULT_EXPIRY_SNOOZE_LS].includes(String(message.key || message.store || ""))) refreshVaultBanner();
    });
    if (typeof off === "function") unsubSyncBus = off;
  } catch { /* шина недоступна */ }
  try {
    window.addEventListener("storage", event => {
      const key = String(event?.key || "");
      if (key === MODULE_THEMES_LS || key === MODULE_MODES_LS) resyncFromOtherTabs();
      if (key === VAULT_EXPIRY_HINTS_LS || key === VAULT_EXPIRY_SNOOZE_LS) refreshVaultBanner();
    }, globalOpts());
  } catch { /* окно недоступно */ }

  /* v5.2 (DEV-02): при единой теме все модули (включая Планнер и Книгу EN) наследуют тему и режим Хаба;
     собственная тема модуля действует только при включённом «Своя тема для каждого модуля». */
  function unifiedOn() { try { return app?.settings?.unifiedTheme !== false; } catch { return true; } }
  function effTheme(moduleId) { return resolveModuleLook({ unified: unifiedOn(), themes: state.themes, modes: state.modes, moduleId }).theme; }
  function effMode(moduleId) { return resolveModuleLook({ unified: unifiedOn(), themes: state.themes, modes: state.modes, moduleId }).mode; }

  function applyTheme(moduleId) {
    const theme = effTheme(moduleId);
    const mode = effMode(moduleId);
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.mode = mode;
    document.documentElement.dataset.module = moduleId;
    document.documentElement.style.colorScheme = mode;
    syncThemeMetaColor(themeMetaColor(theme, mode));
    return theme;
  }

  function persistThemes() {
    writeJsonLS(MODULE_THEMES_LS, state.themes);
    try { app?.updateSettings?.({ moduleThemes: state.themes }); } catch { /* настройки сохранятся при следующем изменении */ }
  }

  function persistModes() {
    writeJsonLS(MODULE_MODES_LS, state.modes);
    try { app?.updateSettings?.({ moduleModes: state.modes }); } catch { /* настройки сохранятся при следующем изменении */ }
  }

  function setTheme(moduleId, themeId) {
    if (unifiedOn()) return setThemeEverywhere(themeId);
    state.themes = setModuleTheme(state.themes, moduleId, themeId);
    persistThemes();
    if (moduleId === (state.moduleId || "hub")) applyTheme(moduleId);
    return state.themes;
  }

  /* v4.3: ◐ больше не крутит эстетики — он переключает День/Ночь текущей темы. */
  function setMode(moduleId, mode) {
    if (unifiedOn()) return setModeEverywhere(mode);
    state.modes = setModuleMode(state.modes, moduleId, mode);
    persistModes();
    if (moduleId === (state.moduleId || "hub")) applyTheme(moduleId);
    return state.modes;
  }

  function toggleMode(moduleId) {
    if (unifiedOn()) { setModeEverywhere(effMode("hub") === "dark" ? "light" : "dark"); return effMode(moduleId); }
    state.modes = toggleModuleMode(state.modes, moduleId);
    persistModes();
    if (moduleId === (state.moduleId || "hub")) applyTheme(moduleId);
    return getModuleMode(state.modes, moduleId);
  }

  /* Оставлено для совместимости со старыми кнопками модулей: теперь это День/Ночь. */
  function cycleTheme(moduleId) {
    return toggleMode(moduleId);
  }

  /* ---------- Цитата дня ---------- */
  /* Режим «Сундука знаний»: "daily" — раз в день (по умолчанию), "open" — при каждом входе, "off" — выкл. */
  function quotePrefMode() {
    const raw = readJsonLS(DAILY_QUOTE_PREF_LS, "daily");
    if (raw === false) return "off";
    if (raw === true) return "open";
    return raw === "open" || raw === "off" ? raw : "daily";
  }

  function quotePrefEnabled() {
    return quotePrefMode() !== "off";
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

  function renderQuoteLayer(quote) {
    /* v5.0: одна главная кнопка входа и монохромная звёздочка сохранения в углу. */
    const card = el("section");
    const star = el("button", { type: "button", class: "hub-quote-star", "aria-label": "Сохранить цитату во Вдохновение", title: "Сохранить во Вдохновение" });
    const starIcon = createUiIcon("star", 20);
    if (starIcon) star.append(starIcon);
    const art = el("div", { class: "hub-quote-art" });
    const body = el("div", { class: "hub-quote-body" });
    body.append(
      el("p", { class: "hub-quote-kicker", text: "Цитата дня" }),
      el("blockquote", { class: "hub-quote-text", text: quote.text }),
      el("p", { class: "hub-quote-meta" }, el("span", { class: "hub-quote-author", text: quote.author }), quote.source ? el("span", { class: "hub-quote-source", text: quote.source }) : null)
    );
    const actions = el("div", { class: "hub-quote-actions" });
    const enter = el("button", { type: "button", class: "hub-quote-primary", text: "Войти в MONOLITH" });
    actions.append(enter);
    card.append(star, art, body, actions);

    star.addEventListener("click", () => {
      const ok = saveQuoteToInspiration(quote);
      star.classList.toggle("is-saved", ok);
      star.setAttribute("aria-pressed", String(ok));
      star.setAttribute("aria-label", ok ? "Цитата сохранена" : "Сохранить цитату во Вдохновение");
    });
    enter.addEventListener("click", () => closeQuote(true));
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
    const kind = quoteLayer.dataset.kind || "chest";
    /* v5.81: под открытым Хабом/модулем ридер остаётся изолированным и после Сундучка. */
    const appRoot = document.getElementById("app");
    if (appRoot) appRoot.inert = appRoot.getAttribute(READER_SHELL_FLAG) === "on";
    const hubRootEl = document.querySelector(".hub-root");
    if (hubRootEl) hubRootEl.inert = false;
    quoteLayer.hidden = true;
    quoteLayer.replaceChildren();
    quoteLayer.classList.remove("is-monolith", "is-chest");
    delete quoteLayer.dataset.kind;
    state.quoteShown = false;
    if (seen && kind === "chest") markQuoteShown();
  }

  /* v5.1: 300 проверенных цитат грузятся лениво; пока их нет (или файла нет) — встроенный мини-набор как мгновенный фолбэк. */
  const verifiedReady = loadPackJson(PACK_FILES.quotes).then(raw => { verifiedQuotes = normalizeQuotes(raw); }).catch(() => {}).finally(() => {
    verifiedLoaded = true;
    cardQuote = null;
    for (const host of quoteCardHosts) { if (host.isConnected) { try { fillQuoteCard(host); } catch { /* карточка не критична */ } } else quoteCardHosts.delete(host); }
  });
  function chooseDailyQuote(today) {
    let last = null;
    try { last = JSON.parse(localStorage.getItem(DAILY_QUOTE_LAST_LS) || "null"); } catch { last = null; }
    const lastId = last && last.date !== today ? String(last.id || "") : "";
    let quote;
    if (verifiedQuotes.length) quote = pickDailyQuoteAvoiding(verifiedQuotes, dayNumberFromKey(today), lastId);
    else {
      const picked = getDailyQuoteForDate(today);
      quote = { ...picked.quote, id: "b:" + picked.index };
      if (lastId && quote.id === lastId) { const next = getDailyQuoteNeighbour(today, 1); quote = { ...next.quote, id: "b:" + next.index }; }
    }
    try { localStorage.setItem(DAILY_QUOTE_LAST_LS, JSON.stringify({ date: today, id: quote.id })); } catch { /* хранилище недоступно */ }
    return quote;
  }

  function fullscreenQuoteOn() {
    try { return localStorage.getItem(FULLSCREEN_QUOTE_LS) === "1"; } catch { return false; }
  }

  /* v5.2: встроенная карточка «Цитата дня» в Хабе — без блокирующего оверлея; автор и источник из проверенных цитат. */
  function currentCardQuote() {
    const today = localDayKey();
    if (cardQuote && cardQuote.date === today && cardQuote.final) return cardQuote.quote;
    const quote = chooseDailyQuote(today);
    cardQuote = { date: today, quote, final: verifiedLoaded };
    return quote;
  }
  function fillQuoteCard(host) {
    const quote = currentCardQuote();
    const star = el("button", { type: "button", class: "hub-quote-card-star", "aria-label": "Сохранить цитату во Вдохновение", title: "Сохранить во Вдохновение" });
    const starIcon = createUiIcon("star", 18);
    if (starIcon) star.append(starIcon);
    star.addEventListener("click", () => {
      const ok = saveQuoteToInspiration(quote);
      star.classList.toggle("is-saved", ok);
      star.setAttribute("aria-pressed", String(ok));
      star.setAttribute("aria-label", ok ? "Цитата сохранена" : "Сохранить цитату во Вдохновение");
    });
    host.replaceChildren(
      el("p", { class: "hub-quote-card-kicker", text: "Цитата дня" }),
      el("blockquote", { class: "hub-quote-card-text", text: quote.text }),
      el("p", { class: "hub-quote-card-meta" }, el("span", { class: "hub-quote-card-author", text: quote.author }), quote.source ? el("span", { class: "hub-quote-card-source", text: quote.source }) : null),
      star
    );
  }
  /* v5.6 (P1-02): смена режима «Цитаты дня» сразу прячет или перерисовывает карточку. */
  function refreshQuoteCards() {
    const off = quotePrefMode() === "off";
    for (const host of [...quoteCardHosts]) {
      if (!host.isConnected) { quoteCardHosts.delete(host); continue; }
      host.hidden = off;
      if (!off) { try { fillQuoteCard(host); } catch { /* карточка не критична */ } }
    }
  }
  function buildQuoteCard() {
    if (quotePrefMode() === "off") return null;
    const host = el("section", { class: "hub-quote-card", "data-testid": "hub-quote-card", "aria-label": "Цитата дня" });
    try { fillQuoteCard(host); } catch { return null; }
    quoteCardHosts.add(host);
    return host;
  }

  /* ---------- «Сундук знаний» — цитата и фраза C1 в одном окне ---------- */
  function quoteForShift(today, shift) {
    if (!shift) return chooseDailyQuote(today);
    const list = verifiedQuotes.length ? verifiedQuotes : DAILY_QUOTES;
    const picked = getDailyQuoteNeighbour(today, shift * 7, list);
    return { ...picked.quote, id: "s:" + picked.index };
  }

  function savePhraseToInspiration(entry) {
    if (!entry) return false;
    const list = readJsonLS(INSPIRATION_LS, []);
    const items = Array.isArray(list) ? list : [];
    const id = "phrase:" + entry.id;
    if (items.some(item => item && item.id === id)) return true;
    items.unshift({ id, type: "quote", text: entry.phrase + " — " + entry.translation, author: "Фраза дня · C1", source: entry.etymology, date: new Date().toISOString() });
    return writeJsonLS(INSPIRATION_LS, items.slice(0, 300));
  }

  function renderChest(today, shift = 0) {
    const quote = quoteForShift(today, shift);
    const phrase = getDailyC1PhraseForDate(today, shift);
    const card = el("section", { class: "hub-chest", role: "dialog", "aria-modal": "true", "aria-label": "Сундук знаний", "data-testid": "hub-chest" });
    const head = el("div", { class: "hub-chest-head" });
    head.append(el("h2", { class: "hub-chest-title", text: "Сундук знаний" }));
    const shuffle = el("button", { type: "button", class: "hub-chest-shuffle", "data-testid": "hub-chest-shuffle", text: "↻ Другая пара", "aria-label": "Показать другую пару: цитату и фразу" });
    const closeBtn = el("button", { type: "button", class: "hub-chest-close", "aria-label": "Закрыть «Сундук знаний»", text: "×" });
    head.append(shuffle, closeBtn);

    const savedLabel = "★ Во Вдохновение";
    const starBtn = (label, doSave) => {
      const btn = el("button", { type: "button", class: "hub-chest-btn", text: label });
      btn.addEventListener("click", () => {
        const ok = doSave();
        btn.classList.toggle("is-saved", ok);
        btn.setAttribute("aria-pressed", String(ok));
        btn.textContent = ok ? "★ Сохранено" : label;
      });
      return btn;
    };

    const top = el("div", { class: "hub-chest-half hub-chest-quote" });
    top.append(
      el("p", { class: "hub-chest-kicker", text: "Цитата дня" }),
      el("blockquote", { class: "hub-chest-quote-text", text: quote.text }),
      el("p", { class: "hub-chest-meta" }, el("span", { class: "hub-chest-author", text: quote.author }), quote.source ? el("span", { class: "hub-chest-source", text: quote.source }) : null),
      el("div", { class: "hub-chest-actions" }, starBtn(savedLabel, () => saveQuoteToInspiration(quote)))
    );

    const bottom = el("div", { class: "hub-chest-half hub-chest-phrase", "data-testid": "hub-chest-phrase" });
    const badges = el("p", { class: "hub-chest-badges" }, el("span", { class: "hub-chest-badge", text: phrase.register }));
    if (phrase.ipa) badges.append(el("span", { class: "hub-chest-badge hub-chest-ipa", text: phrase.ipa }));
    const addBtn = el("button", { type: "button", class: "hub-chest-btn", "data-testid": "hub-chest-add-word", text: "+ В слова" });
    addBtn.addEventListener("click", async () => {
      const dict = app?.dictionary;
      const enqueue = app?.srs?.enqueueUnknownWord;
      if (!enqueue && !dict?.saveCard) { notify("Словарь пока недоступен."); return; }
      try {
        const record = { lemma: phrase.phrase, tags: ["C1", "Фраза дня"], translation: phrase.translation, context: phrase.example, example: phrase.example };
        /* v5.85 (P2-09): фраза идёт в очередь двух баз; карточка — только если она в активе. */
        const routed = enqueue ? await enqueue.call(app.srs, { lemma: record.lemma, word: record.lemma, surface: record.lemma, context: record.context, ru: record.translation, tags: record.tags, source: "phrase", intakeSource: "phrase" }) : null;
        if (!routed || routed.ok === false || routed.status === "active") {
          if (!dict?.saveCard) throw new Error("dictionary unavailable");
          await dict.saveCard(record);
        }
        addBtn.textContent = "✓ В словах";
        addBtn.classList.add("is-saved");
        notify("«" + phrase.phrase + "» добавлено в слова");
      } catch { notify("Не удалось добавить в слова."); }
    });
    bottom.append(
      el("p", { class: "hub-chest-kicker", text: "Фраза дня · C1" }),
      el("h3", { class: "hub-chest-phrase-text", lang: "en", text: phrase.phrase }),
      badges,
      el("p", { class: "hub-chest-translation", text: phrase.translation }),
      el("p", { class: "hub-chest-example", lang: "en", text: phrase.example }),
      el("p", { class: "hub-chest-etym-label", text: "Происхождение" }),
      el("p", { class: "hub-chest-etym", text: phrase.etymology }),
      el("div", { class: "hub-chest-actions" }, addBtn, starBtn(savedLabel, () => savePhraseToInspiration(phrase)))
    );

    card.append(head, top, bottom);
    shuffle.addEventListener("click", () => {
      const next = renderChest(today, shift + 1);
      card.replaceWith(next);
      next.querySelector(".hub-chest-shuffle")?.focus();
    });
    closeBtn.addEventListener("click", () => closeQuote(true));
    return card;
  }

  function openChest({ shift = 0 } = {}) {
    const today = localDayKey();
    quoteLayer.dataset.kind = "chest";
    quoteLayer.classList.remove("is-monolith");
    quoteLayer.classList.add("is-chest");
    quoteLayer.replaceChildren(renderChest(today, shift));
    quoteLayer.hidden = false;
    quoteLayer.setAttribute("role", "dialog");
    quoteLayer.setAttribute("aria-modal", "true");
    const appRoot = document.getElementById("app");
    if (appRoot) appRoot.inert = true;
    const hubRootEl = document.querySelector(".hub-root");
    if (hubRootEl) hubRootEl.inert = true;
    state.quoteShown = true;
    markQuoteShown();
    void animateIn(quoteLayer.firstElementChild);
    return true;
  }

  /* Автооткрытие: "daily" — раз в календарный день, "open" — при каждом входе, "off" — никогда. */
  function showDailyQuote({ force = false } = {}) {
    const mode = quotePrefMode();
    if (force) return openChest();
    if (mode === "off") return false;
    if (!quoteLayer.hidden) return false;
    /* v5.78 (P1-4): не всплываем поверх открытого слоя. Скрытые sheet-контейнеры
       с role="dialog" не считаются — раньше из-за них сундук не открывался никогда. */
    try {
      if (document.querySelector("dialog[open], .hub-weather-sheet:not([hidden]), .hub-search-overlay:not([hidden]), .hub-quick-overlay:not([hidden]), .hub-module-view:not([hidden]), .hub-studio-overlay:not([hidden])")) return false;
    } catch { /* среда без querySelector */ }
    let last = "";
    try { last = localStorage.getItem(DAILY_QUOTE_DATE_LS) || ""; } catch { last = ""; }
    if (mode === "daily" && !shouldShowDailyQuote(last, localDayKey())) return false;
    return openChest();
  }

  /* ---------- v5.11 (POL-04): пасхалка «Исполнитель желаний» — атмосферный монолит S.T.A.L.K.E.R. ----------
     Всё строится только через document.createElementNS (Zero-XSS). Силуэт — гранёный обсидиановый столп
     на тёмном постаменте, за ним дышит холодная циановая аура, а изнутри сквозь трещины shimmer-стекло. */
  function renderMonolith() {
    const SVG = "http://www.w3.org/2000/svg";
    const node = (tag, attrs = {}) => {
      const n = document.createElementNS(SVG, tag);
      for (const [key, value] of Object.entries(attrs)) n.setAttribute(key, String(value));
      return n;
    };
    const stops = (gradient, list) => {
      for (const [offset, color, opacity] of list) {
        gradient.append(node("stop", { offset, "stop-color": color, ...(opacity == null ? {} : { "stop-opacity": opacity }) }));
      }
      return gradient;
    };
    const wrap = el("div", { class: "hub-monolith", role: "dialog", "aria-modal": "true", "aria-label": "Монолит", "data-testid": "hub-monolith" });
    const aura = el("div", { class: "hub-monolith-aura", "data-testid": "hub-monolith-aura", "aria-hidden": "true" });
    const halo = el("div", { class: "hub-monolith-halo", "aria-hidden": "true" });
    const svg = node("svg", { class: "hub-monolith-svg", viewBox: "0 0 160 320", "aria-hidden": "true", "data-testid": "hub-monolith-svg" });
    const defs = node("defs");

    const stone = stops(node("linearGradient", { id: "mono-stone", x1: "0", y1: "0", x2: "1", y2: "0.25" }), [
      ["0", "#2a2f36", "0.98"], ["0.28", "#0b0d10", "1"], ["0.52", "#191d23", "1"], ["0.74", "#07080a", "1"], ["1", "#14171c", "1"]
    ]);
    const facet = stops(node("linearGradient", { id: "mono-facet", x1: "0", y1: "0", x2: "0.7", y2: "1" }), [
      ["0", "#8ff6ff", "0.22"], ["0.45", "#2a6b74", "0.08"], ["1", "#04161a", "0"]
    ]);
    const glass = stops(node("linearGradient", { id: "mono-glass", x1: "0.2", y1: "0", x2: "0.8", y2: "1" }), [
      ["0", "#e8fdff", "0.62"], ["0.22", "#9bf0ff", "0.34"], ["0.55", "#2ec5d6", "0.16"], ["0.82", "#0d5f6b", "0.12"], ["1", "#041a20", "0.05"]
    ]);
    const sheen = stops(node("linearGradient", { id: "mono-sheen", x1: "0", y1: "0", x2: "1", y2: "0.35" }), [
      ["0", "#ffffff", "0"], ["0.32", "#d7fbff", "0.55"], ["0.5", "#38f2ff", "0.8"], ["0.68", "#ffffff", "0.35"], ["1", "#ffffff", "0"]
    ]);
    const core = stops(node("radialGradient", { id: "mono-core", cx: "0.5", cy: "0.46", r: "0.5" }), [
      ["0", "#a9f7ff", "0.55"], ["0.45", "#38f2ff", "0.26"], ["1", "#0ea5a8", "0"]
    ]);
    const edge = stops(node("linearGradient", { id: "mono-edge", x1: "0", y1: "0", x2: "0", y2: "1" }), [
      ["0", "#c9fbff", "0.85"], ["0.35", "#7fe9f5", "0.4"], ["0.7", "#2a6b74", "0.18"], ["1", "#38f2ff", "0.1"]
    ]);

    /* Силуэт как в кадре: массивная неровная плита, расширяющаяся книзу, рваное ядро и щебень у основания. */
    const bodyPath = "M28 300 L32 236 L24 198 L36 158 L28 108 L40 74 L54 50 L66 26 L80 18 L96 28 L108 52 L118 84 L128 120 L122 162 L136 196 L130 244 L134 300 Z";
    const clip = node("clipPath", { id: "mono-clip" }, node("path", { d: bodyPath }));
    const bloom = node("filter", { id: "mono-bloom", x: "-60%", y: "-40%", width: "220%", height: "180%" });
    bloom.append(node("feGaussianBlur", { stdDeviation: "7" }));
    defs.append(stone, facet, glass, sheen, core, edge, clip, bloom);
    svg.append(defs);

    const base = node("path", {
      d: "M14 306 L26 294 L40 298 L54 288 L70 294 L84 286 L100 292 L116 284 L132 296 L148 302 L150 316 L12 316 Z",
      fill: "#0a0c0f", stroke: "url(#mono-edge)", "stroke-width": "0.9", "stroke-opacity": "0.5", "data-testid": "hub-monolith-base"
    });
    const rubbleA = node("path", { d: "M30 302 L42 292 L56 300 L44 310 Z", fill: "url(#mono-facet)", opacity: "0.35" });
    const rubbleB = node("path", { d: "M104 300 L118 290 L132 300 L120 310 Z", fill: "url(#mono-facet)", opacity: "0.28" });
    const rubbleC = node("path", { d: "M70 306 L82 296 L96 306 L84 314 Z", fill: "#12161b", opacity: "0.9" });

    const body = node("path", { d: bodyPath, fill: "url(#mono-stone)", "data-testid": "hub-monolith-stone" });
    const shadowSide = node("path", { d: "M80 18 L96 28 L108 52 L118 84 L128 120 L122 162 L136 196 L130 244 L134 300 L80 300 Z", fill: "#000000", opacity: "0.5" });
    const leftFacet = node("path", { d: "M28 300 L32 236 L24 198 L36 158 L28 108 L40 74 L54 50 L66 26 L80 18 L80 300 Z", fill: "url(#mono-facet)", opacity: "0.42" });
    const crackA = node("path", { d: "M44 70 L58 118 L48 158 L60 206 L50 262", fill: "none", stroke: "#8ff6ff", "stroke-opacity": "0.24", "stroke-width": "0.8" });
    const crackB = node("path", { d: "M112 64 L102 112 L114 160 L104 210 L116 268", fill: "none", stroke: "#8ff6ff", "stroke-opacity": "0.2", "stroke-width": "0.7" });
    const crackC = node("path", { d: "M70 34 L78 78 L68 104 L80 136", fill: "none", stroke: "#d9fbff", "stroke-opacity": "0.2", "stroke-width": "0.7" });

    const coreShape = node("path", { d: "M64 296 L58 250 L66 214 L58 182 L70 152 L64 118 L76 92 L70 62 L82 40 L92 64 L88 96 L98 128 L92 162 L102 196 L94 232 L100 268 L92 296 Z", fill: "url(#mono-glass)", "data-testid": "hub-monolith-core" });
    const coreGlow = node("ellipse", { cx: "80", cy: "168", rx: "30", ry: "96", fill: "url(#mono-core)", filter: "url(#mono-bloom)", opacity: "0.9" });
    const coreInner = node("path", { d: "M72 276 L68 226 L74 196 L68 170 L78 146 L74 118 L82 98 L88 122 L84 150 L92 178 L86 208 L92 242 L86 276 Z", fill: "#f4feff", opacity: "0.5" });
    /* Рваные тёмные прожилки и перегретая сердцевина — ядро перестаёт читаться как ровная заливка. */
    const coreHot = node("path", { d: "M75 248 L71 206 L77 181 L73 152 L81 128 L86 150 L83 177 L89 205 L83 244 Z", fill: "#ffffff", opacity: "0.55", filter: "url(#mono-bloom)" });
    const veinA = node("path", { d: "M68 250 L76 214 L69 188 L78 164 L72 236 Z", fill: "#0a0c0f", opacity: "0.4" });
    const veinB = node("path", { d: "M90 226 L84 196 L91 172 L86 144 L94 190 L88 216 Z", fill: "#0a0c0f", opacity: "0.32" });

    const clipped = node("g", { "clip-path": "url(#mono-clip)" });
    const sheenRect = node("rect", { x: "-200", y: "-40", width: "120", height: "420", fill: "url(#mono-sheen)", opacity: "0.45", class: "hub-monolith-sheen", "data-testid": "hub-monolith-sheen", transform: "rotate(14 80 160)" });

    const outline = node("path", { d: bodyPath, fill: "none", stroke: "url(#mono-edge)", "stroke-width": "1", "stroke-opacity": "0.55" });
    const crownA = node("path", { d: "M66 26 L80 18 L96 28", fill: "none", stroke: "#d9fbff", "stroke-width": "1", "stroke-opacity": "0.7" });

    clipped.append(sheenRect);
    svg.append(base, rubbleA, rubbleB, rubbleC, body, shadowSide, leftFacet, coreGlow, coreShape, coreInner, coreHot, veinA, veinB, crackA, crackB, crackC, clipped, outline, crownA);
    svg.style.display = "none";
    const art = el("img", { class: "hub-monolith-img", alt: "", "aria-hidden": "true", "data-testid": "hub-monolith-img" });
    art.decoding = "async";
    art.addEventListener("error", () => { art.remove(); svg.style.display = ""; }, { once: true });
    art.src = "./data/monolith_art.jpg";
    wrap.append(aura, halo, art, svg);
    wrap.addEventListener("click", () => closeQuote(false));
    return wrap;
  }

  function openMonolith() {
    quoteLayer.dataset.kind = "monolith";
    quoteLayer.classList.remove("is-chest");
    quoteLayer.classList.add("is-monolith");
    quoteLayer.replaceChildren(renderMonolith());
    quoteLayer.hidden = false;
    state.quoteShown = true;
    try { app?.sound?.playThemeSwitch?.(); } catch { /* звук необязателен */ }
    void animateIn(quoteLayer.firstElementChild);
    return true;
  }

  /* ---------- v5.40: события жизненного цикла модулей и живая пилюля фокуса ---------- */
  let activeLifecycleModule = "";
  function dispatchModuleLifecycle(type, moduleId) {
    if (!moduleId) return;
    try { document.dispatchEvent(new CustomEvent(type, { detail: { id: moduleId, moduleId } })); } catch { /* событие необязательно */ }
  }
  function enterModuleLifecycle(moduleId) {
    if (!moduleId) return;
    if (activeLifecycleModule && activeLifecycleModule !== moduleId) leaveModuleLifecycle(activeLifecycleModule);
    activeLifecycleModule = moduleId;
    /* v5.46: только имя модуля — без содержимого данных. */
    try { recordDiagEvent("hub", "module", "enter " + String(moduleId).slice(0, 40)); } catch { /* журнал не критичен */ }
    dispatchModuleLifecycle("hub:module-enter", moduleId);
  }
  function leaveModuleLifecycle(moduleId = activeLifecycleModule) {
    if (!moduleId) return;
    try { recordDiagEvent("hub", "module", "leave " + String(moduleId).slice(0, 40)); } catch { /* журнал не критичен */ }
    dispatchModuleLifecycle("hub:module-leave", moduleId);
    if (!activeLifecycleModule || activeLifecycleModule === moduleId) activeLifecycleModule = "";
    /* v5.49 (addendum): закрытие Новостей — повод сразу отправить дайджест. */
    if (moduleId === "news") void enqueueNewsSection();
  }

  let focusPill = null;
  let focusSnapshot = null;
  function paintFocusPill() {
    if (!focusPill || !focusPill.isConnected) return;
    const info = focusSnapshot;
    const active = Boolean(info?.active) && info?.finished !== true;
    focusPill.hidden = !active;
    if (!active) { focusPill.replaceChildren(); focusPill.removeAttribute("aria-label"); return; }
    const phase = info?.paused ? "На паузе" : info?.phase === "break" ? "Перерыв" : "Фокус";
    const clock = String(info?.clock || "00:00");
    focusPill.replaceChildren(
      el("span", { class: "hub-focus-dot", "aria-hidden": "true" }),
      el("span", { class: "hub-focus-label", text: phase + " · " + clock })
    );
    focusPill.setAttribute("aria-label", phase + " · " + clock + ". Открыть фокус");
  }
  function buildFocusPill() {
    focusPill = el("button", { type: "button", class: "hub-focus-pill", "data-testid": "hub-focus-pill", hidden: true });
    focusPill.addEventListener("click", () => {
      try { window.dispatchEvent(new CustomEvent("hub:open-ambience", { detail: { tab: "focus" } })); } catch { /* лист откроется вручную */ }
    });
    paintFocusPill();
    return focusPill;
  }

  /* ---------- v4.7: пилюля «Сейчас играет» (PlaybackController) ---------- */
  let nowPill = null;
  let ambienceBtn = null;
  function nowIconName(kind) {
    if (kind === "ambience") return "leaf_ambience";
    if (kind === "voice") return "pronunciation";
    return "book_open";
  }
  function paintNowPill() {
    const info = playback.getNowPlaying();
    if (ambienceBtn?.isConnected) ambienceBtn.classList.toggle("is-playing", info?.kind === "ambience");
    if (!nowPill || !nowPill.isConnected) return;
    nowPill.hidden = !info;
    if (!info) { nowPill.replaceChildren(); return; }
    const iconHost = el("span", { class: "hub-now-icon", "aria-hidden": "true" });
    const icon = createUiIcon(nowIconName(info.kind), 18);
    if (icon) iconHost.append(icon);
    const pauseHost = el("span", { class: "hub-now-pause", "aria-hidden": "true" });
    const pause = createUiIcon("pause", 16);
    if (pause) pauseHost.append(pause);
    const soundTitle = info.title || (info.kind === "ambience" ? "Атмосфера" : "Звучит");
    const displayTitle = info.kind === "ambience" && !String(soundTitle).startsWith("Атмосфера") ? `Атмосфера · ${soundTitle}` : soundTitle;
    nowPill.replaceChildren(
      iconHost,
      el("span", { class: "hub-now-title", text: displayTitle }),
      pauseHost
    );
    nowPill.setAttribute("aria-label", `Сейчас играет: ${displayTitle}. Поставить на паузу`);
  }
  function buildNowPill() {
    nowPill = el("button", { type: "button", class: "hub-now-pill", "data-testid": "hub-now-pill", hidden: true });
    nowPill.addEventListener("click", () => { playback.pauseAll(); paintNowPill(); });
    paintNowPill();
    return nowPill;
  }
  const unsubNow = playback.subscribe(() => paintNowPill());
  const nowTimer = setInterval(paintNowPill, 2500);

  /* ---------- v4.7: единый статус синхронизации ---------- */
  let syncDot = null;
  let syncPopover = null;
  let syncInfo = { state: "local", count: 0, text: "○ Локально" };
  /* v5.2 (USR-01): короткий понятный статус для title/aria-label точки синхронизации. */
  function syncShortStatus(info) {
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    if (info.state === "error") return "Ошибка синка";
    if (info.state === "paused") return "На паузе";
    if (info.state === "waiting") return offline ? "Офлайн" : "Ждёт отправки";
    if (info.state === "saved") return offline ? "Офлайн" : "Синхронизировано";
    return "Только на устройстве";
  }
  function syncDotLabel(info) {
    return `${syncShortStatus(info)}${info.state === "waiting" && info.count ? " · " + info.count : ""}`;
  }
  function syncStatusText(info) {
    if (cloud.isPaused?.()) return "На паузе";
    if (info.state === "waiting") return `Ждут сети: ${info.count}`;
    if (info.state === "saved") return "Синхронизировано";
    return "Локально";
  }
  function paintSyncPopover() {
    if (!syncPopover || !syncPopover.isConnected) return;
    const paused = Boolean(cloud.isPaused?.());
    const signed = Boolean(cloud.uid);
    const line = syncPopover.querySelector(".hub-sync-popover-text");
    if (line) line.textContent = syncStatusText(syncInfo);
    const account = syncPopover.querySelector(".hub-sync-account");
    if (account) account.textContent = signed ? (cloud.status().email || "Аккаунт Google") : "Вход не выполнен — данные только на устройстве";
    const flushBtn = syncPopover.querySelector(".hub-sync-flush");
    if (flushBtn) flushBtn.disabled = !signed || paused;
    const pauseSwitch = syncPopover.querySelector(".hub-sync-pause-switch");
    if (pauseSwitch) pauseSwitch.checked = paused;
    const authBtn = syncPopover.querySelector(".hub-sync-auth");
    if (authBtn) authBtn.textContent = signed ? "Выйти из аккаунта" : "Войти через Google";
  }
  /* v5.41: единая точка закрытия поповера синка (внешний клик, Escape, возврат в Хаб). */
  function closeSyncPopover() {
    if (!syncPopover || syncPopover.hidden) return;
    syncPopover.hidden = true;
    syncDot?.setAttribute("aria-expanded", "false");
  }
  async function refreshSyncChip() {
    if (!syncDot || !syncDot.isConnected) return;
    let expensesPending = 0;
    try { expensesPending = (await pulseReadStore("hub_expenses_db", "queue")).length; } catch { expensesPending = 0; }
    let cloudPending = 0;
    try { cloudPending = cloud.pendingCount(); } catch { cloudPending = 0; }
    const info = unifiedSyncStatus({ signed: Boolean(cloud.uid), cloudPending, expensesPending, paused: Boolean(cloud.isPaused?.()), mismatch: Boolean(cloud.accountMismatch) });
    if (!syncDot.isConnected) return;
    /* v5.46: переходы состояния синка — без имён, сумм и текстов. */
    if (info.state !== lastDiagSyncState) {
      lastDiagSyncState = info.state;
      try { recordDiagEvent("cloud", "sync", `${info.state} ${Number(info.count) || 0}`); } catch { /* журнал не критичен */ }
    }
    syncInfo = info;
    syncDot.dataset.state = info.state;
    const count = syncDot.querySelector(".hub-sync-count");
    if (count) {
      count.textContent = info.count > 0 ? String(info.count) : "";
      count.hidden = info.count <= 0;
    }
    syncDot.setAttribute("aria-label", syncDotLabel(info));
    syncDot.title = syncDotLabel(info);
    paintSyncPopover();
  }
  let lastDiagSyncState = "";
  let accountConflictDialog = null;
  let signOutDialog = null;

  function openAccountConflict() {
    if (accountConflictDialog || !cloud.accountMismatch) return;
    const dialog = el("dialog", { class: "hub-sheet", id: "hub-account-conflict-dialog", "aria-label": "Другой аккаунт на устройстве", "data-testid": "hub-account-conflict" });
    bindBackdropClose(dialog);
    const clear = el("button", { type: "button", class: "hub-banner-primary", text: "Очистить локальные данные и загрузить новый аккаунт" });
    const cancel = el("button", { type: "button", class: "hub-banner-ghost", text: "Отменить и выйти" });
    clear.addEventListener("click", () => {
      void (async () => {
        try {
          cloud.discardQueue();
          /* Сейф, секретные заметки и ключи ИИ не стираем без отдельного согласия. */
          await clearSyncedLocalData({ includePrivate: false });
          await cloud.adoptAccount();
          dialog.close();
          try { globalThis.location?.reload?.(); } catch { /* без перезагрузки применится при следующем входе */ }
        } catch { notify("Не удалось переключить аккаунт. Локальные данные сохранены."); }
      })();
    });
    cancel.addEventListener("click", () => {
      void (async () => { try { await cloud.signOut(); } catch { /* выход не критичен */ } dialog.close(); })();
    });
    dialog.append(
      el("h2", { text: "На устройстве данные другого аккаунта" }),
      el("p", { text: "Чтобы не смешать два аккаунта, синхронизация остановлена. Выберите действие." }),
      clear, cancel
    );
    dialog.addEventListener("close", () => { accountConflictDialog = null; dialog.remove(); });
    document.body.append(dialog);
    accountConflictDialog = dialog;
    dialog.showModal();
  }

  function openSignOutDialog() {
    if (signOutDialog) return;
    const dialog = el("dialog", { class: "hub-sheet hub-signout-dialog", id: "hub-signout-dialog", "aria-label": "Выйти из аккаунта", "data-testid": "hub-signout-dialog" });
    bindBackdropClose(dialog);
    const title = el("h2", { class: "hub-signout-title", text: "Выйти из аккаунта?" });
    const wipe = el("input", { type: "checkbox", class: "hub-switch", "data-testid": "hub-signout-wipe" });
    const wipeRow = el("label", { class: "hub-sync-pause-row hub-signout-note" },
      el("span", { class: "hub-signout-note-text", text: "Также очистить локальные данные и AI-ключи…" }), wipe);
    const out = el("button", { type: "button", class: "hub-banner-primary hub-signout-btn", text: "Выйти" });
    const cancel = el("button", { type: "button", class: "hub-banner-ghost hub-signout-btn", text: "Отмена" });
    const actions = el("div", { class: "hub-signout-actions" });
    actions.append(out, cancel);
    out.addEventListener("click", () => {
      void (async () => {
        try {
          if (wipe.checked) { cloud.discardQueue(); await clearSyncedLocalData({ includePrivate: true }); }
          await cloud.signOut();
          dialog.close();
          notify(wipe.checked ? "Вы вышли. Локальные данные и AI-ключи очищены." : "Вы вышли из аккаунта. Данные на устройстве сохранены.");
          if (wipe.checked) { try { globalThis.location?.reload?.(); } catch { /* очистка уже применена */ } }
        } catch { notify("Не удалось выйти из аккаунта."); }
      })();
    });
    cancel.addEventListener("click", () => dialog.close());
    dialog.append(title, wipeRow, actions);
    dialog.addEventListener("close", () => { signOutDialog = null; dialog.remove(); });
    document.body.append(dialog);
    signOutDialog = dialog;
    dialog.showModal();
  }

  function buildSyncChip() {
    syncDot = el("button", { type: "button", class: "hub-icon-btn hub-sync-dot", id: "hub-sync-indicator", "data-testid": "hub-sync-status", "aria-haspopup": "true", "aria-expanded": "false" });
    syncDot.append(el("span", { class: "hub-sync-dot-mark", "aria-hidden": "true" }), el("span", { class: "hub-sync-count", "aria-hidden": "true", hidden: true }));
    const pauseSwitch = el("input", { type: "checkbox", role: "switch", class: "hub-switch hub-sync-pause-switch", "aria-label": "Приостановить синхронизацию", "data-testid": "hub-sync-pause" });
    const pauseRow = el("label", { class: "hub-sync-pause-row" }, el("span", { text: "Приостановить синхронизацию" }), pauseSwitch);
    syncPopover = el("div", { class: "hub-sync-popover", id: "hub-sync-popover", hidden: true, role: "dialog", "aria-label": "Синхронизация", "data-testid": "hub-sync-popover" },
      el("p", { class: "hub-sync-popover-text", text: "Локально" }),
      el("p", { class: "hub-sync-account hub-muted", text: "" }),
      el("p", { class: "hub-sync-note", "data-testid": "hub-sync-cloud-note", text: "В облаке Firebase: Планнер, Привычки, Заметки (обычные), Расходы, Roadmap, Математика, Словарь SRS, Прогресс и закладки EN/RU, Произношение, Темы и Вдохновение, Новости и Словарная тренировка." }),
      el("p", { class: "hub-sync-note", "data-testid": "hub-sync-usb-note", text: "В USB-бэкапе (всё, кроме тяжёлых файлов): все разделы выше, знакомые слова и очередь незнакомых, журнал Runglish и новостной дайджест, Сейф (документы и .enc-файлы), Скидочные карты и Секретная папка заметок (в зашифрованном виде). Свои звуки Атмосферы входят, файлы книг EN — по галочке в «Память, офлайн и бэкапы». Не входят аудиокниги (.m4b), книги RU (.epub, .fb2) и ключи ИИ." }),
      el("button", { type: "button", class: "hub-sync-flush", text: "Синхронизировать сейчас" }),
      pauseRow,
      el("button", { type: "button", class: "hub-sync-auth", "data-testid": "hub-sync-auth", text: "Войти через Google" })
    );
    syncPopover.querySelector(".hub-sync-flush").addEventListener("click", async () => {
      if (!cloud.uid) return;
      try {
        const result = await cloud.syncNow();
        if (result?.ok === false) notify(result.reason === "account-mismatch" ? "Синхронизация остановлена: на устройстве другой аккаунт." : "Не удалось синхронизировать. Данные сохранены, повторим позже.");
      } catch { notify("Не удалось синхронизировать. Данные сохранены."); }
      void refreshSyncChip();
    });
    pauseSwitch.addEventListener("change", () => { cloud.setPaused(pauseSwitch.checked); notify(pauseSwitch.checked ? "Синхронизация на паузе. Правки сохраняются на устройстве." : "Синхронизация возобновлена."); void refreshSyncChip(); });
    syncPopover.querySelector(".hub-sync-auth").addEventListener("click", async () => {
      try {
        if (cloud.uid) openSignOutDialog();
        else {
          const result = await cloud.signIn();
          if (result?.message) notify(result.message);
        }
      } catch { notify("Не удалось выполнить действие с аккаунтом."); }
      void refreshSyncChip();
    });
    syncDot.addEventListener("click", () => {
      syncPopover.hidden = !syncPopover.hidden;
      syncDot.setAttribute("aria-expanded", String(!syncPopover.hidden));
      void refreshSyncChip();
      paintSyncPopover();
    });
    /* v5.41: попап синка закрывается кликом мимо — как обычный поповер, а не «залипает».
       v5.77: слушатель ставится ровно один раз, сколько бы раз ни пересобирался чип. */
    if (!buildSyncChip.outsideBound) {
      buildSyncChip.outsideBound = true;
      document.addEventListener("pointerdown", event => {
        const popover = document.getElementById("hub-sync-popover");
        if (!popover || popover.hidden) return;
        if (event.target?.closest?.("#hub-sync-indicator") || popover.contains(event.target)) return;
        closeSyncPopover();
      }, globalOpts());
    }
    void refreshSyncChip();
    return syncDot;
  }
  const onNetChange = () => { void refreshSyncChip(); };
  window.addEventListener("online", onNetChange, globalOpts());
  window.addEventListener("offline", onNetChange, globalOpts());
  /* v5.10 (ECO-02): привычка с autoEvent тикает даже тогда, когда Привычки не открыты.
     Источники совпадают с HABIT_AUTO_EVENTS (reader / roadmap / news / math). */
  const habitBridgeSources = Object.freeze(["reader", "roadmap", "news", "math"]);
  const onHabitActivity = (event) => {
    const source = String(event?.detail?.type || "");
    if (!habitBridgeSources.includes(source)) return;
    /* Открытые Привычки слушают это событие сами — дублей не делаем. */
    if (state.moduleId === "habits") return;
    void import("./modules/habits.js")
      .then(mod => (typeof mod.applyHabitActivity === "function" ? mod.applyHabitActivity(source) : 0))
      .catch(() => { /* привычки доступны вручную */ });
  };
  window.addEventListener("hub:activity", onHabitActivity, globalOpts());
  const syncTimer = setInterval(() => { if (state.open) void refreshSyncChip(); }, 6000);
  /* FIX-07: Планнер и Дорожная карта (Привычки синхронизирует сам модуль) уходят в облако только через белый список sanitizeSyncPayload. */
  const cloudSeen = new Map();
  /* v5.41 (P0): фоновый синк живёт и вне лаунчера — таймеру достаточно видимой вкладки. */
  async function enqueueLocalSections({ force = false } = {}) {
    /* v5.96: любая локальная запись обновляет и расписание фонового Push. */
    schedulePushSync();
    if (!cloud.uid || cloud.isPaused?.()) return;
    if (!force && document.hidden) return;
    /* v5.12: только непустые секции и только при изменившейся подписи.
       Пустые массивы/объекты больше не затирают непустое облако. */
    /* v5.49 (addendum): "news" — публичный дайджест; ключи ИИ идут отдельным
       запечатанным каналом и в этот список не попадают. */
    const sections = ["planner", "roadmap", "notes", "hub_prefs", "reading_state", "srs_summary", "pronunciation", "math", "expenses_subs", "news", "vocab_triage", "clayden", "learning_progress", "loyalty_cards"];
    for (const section of sections) {
      try {
        const payload = await collectLocalSection(section);
        if (!payload) continue;
        const sig = JSON.stringify(section === "learning_progress" ? { ...payload, updatedAt: 0 } : payload);
        if (cloudSeen.get(section) === sig) continue;
        cloudSeen.set(section, sig);
        cloud.enqueue(section, payload);
      } catch { /* один раздел не должен останавливать остальные */ }
    }
  }
  const cloudSectionTimer = setInterval(() => { void enqueueLocalSections(); }, 20000);
  /* v5.81: после входа в тот же Google-аккаунт Расходы переезжают на общее пространство сразу,
     даже если модуль ещё не открывали. Модуль подгружается только динамически. */
  window.addEventListener("hub:cloud-synced", event => {
    if (!cloud.uid || cloud.isPaused?.()) return;
    void (async () => {
      const mod = await import("./modules/expenses.js");
      const { db } = await cloud.init();
      const uid = String(cloud.uid || "");
      if (!db || !uid) return;
      const result = await mod.reconcileAndPullWorkspace({ db, uid, hints: event.detail?.expensesLinks || [] });
      if (!result?.changed) return;
      notify(result.previousId
        ? `Расходы: подключено пространство аккаунта. Прежний код ${result.previousId} — записи остались в облаке.`
        : "Расходы синхронизированы с вашим аккаунтом.");
      await enqueueLocalSections({ force: true });
    })().catch(error => console.warn("expenses link not reconciled", error));
  }, globalOpts());
  /* v5.78 (P0-4): любая запись учебного ключа ставит секцию в очередь сразу. */
  let learningPushTimer = 0;
  async function enqueueLearningSection() {
    if (!cloud.uid || cloud.isPaused?.()) return;
    try {
      const payload = await collectLocalSection("learning_progress");
      if (!payload) return;
      const sig = JSON.stringify({ ...payload, updatedAt: 0 });
      if (cloudSeen.get("learning_progress") === sig) return;
      cloudSeen.set("learning_progress", sig);
      cloud.enqueue("learning_progress", payload);
    } catch (error) { console.warn("learning progress not queued", error); }
  }
  window.addEventListener("hub:learning-write", () => {
    clearTimeout(learningPushTimer);
    learningPushTimer = setTimeout(() => { void enqueueLearningSection(); }, 1500);
  }, globalOpts());
  /* v5.94 (2): скидочные карты уходят в облако сразу после правки. Пароль Сейфа
     для этого не нужен — в секции только название, номер и штрихкод. */
  async function enqueueLoyaltyCards() {
    if (!cloud.uid || cloud.isPaused?.()) return;
    try {
      const payload = await collectLocalSection("loyalty_cards");
      if (!payload) return;
      cloud.enqueue("loyalty_cards", payload);
      /* v5.95 (1): не ждём двухсекундный дебаунс. Карта уходит в облако
         почти сразу — вкладку закрывают быстрее, чем тикает таймер. */
      setTimeout(() => { void cloud.flush?.(); }, 150);
    } catch (error) { console.warn("loyalty cards not queued", error); }
  }
  window.addEventListener("hub:loyalty-cards", () => { void enqueueLoyaltyCards(); }, globalOpts());
  /* v5.49 (addendum): свежий дайджест Новостей уходит в облако сразу после
     генерации или правки — сам модуль Новостей для этого менять не нужно. */
  async function enqueueNewsSection() {
    if (!cloud.uid || cloud.isPaused?.()) return;
    try {
      const payload = await collectLocalSection("news");
      if (!payload) return;
      cloud.enqueue("news", payload);
    } catch { /* один раздел не должен останавливать остальные */ }
  }
  const onNewsActivity = event => {
    if (String(event?.detail?.type || "") !== "news") return;
    void enqueueNewsSection();
  };
  const onNewsJob = () => { void enqueueNewsSection(); };
  /* v5.50: «Разбор текста» — знакомые слова и очередь незнакомых уходят в облако сразу
     после свайпа, калибровки или перевода слов в SRS. */
  async function enqueueVocabTriage() {
    if (!cloud.uid || cloud.isPaused?.()) return;
    for (const section of ["vocab_triage", "srs_summary"]) {
      try {
        const payload = await collectLocalSection(section);
        if (!payload) continue;
        cloud.enqueue(section, payload);
      } catch { /* один раздел не должен останавливать остальные */ }
    }
  }
  const onVocabActivity = event => {
    if (String(event?.detail?.type || "") !== "vocab_triage") return;
    void enqueueVocabTriage();
  };
  window.addEventListener("hub:activity", onVocabActivity, globalOpts());
  window.addEventListener("hub:activity", onNewsActivity, globalOpts());
  window.addEventListener("hub:news-job", onNewsJob, globalOpts());
  /* v5.41: уход в фон или закрытие вкладки — сначала собираем локальные правки, затем отправляем. */
  const flushSectionsOnHide = () => {
    void (async () => {
      try { await enqueueLocalSections({ force: true }); } catch { /* один раздел не блокирует остальные */ }
      try { await cloud.flush(); } catch { /* повторим при следующей возможности */ }
    })();
  };
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushSectionsOnHide(); }, globalOpts());
  }
  if (typeof window !== "undefined") window.addEventListener("pagehide", flushSectionsOnHide, globalOpts());

  /* ---------- v4.7: «Пульс недели» ---------- */
  const pulseHidden = () => { try { return localStorage.getItem(PULSE_HIDDEN_LS) === "1"; } catch { return false; } };
  async function collectPulseSources() {
    const today = localDayKeyFor();
    const out = { srsCards: [], habitLogs: [], roadmapTasks: [], plannerTasks: [], expenses: [], mathSolved: 0, readingMinutes: 0 };
    try { out.srsCards = await app?.storage?.all?.("srs_cards") || []; } catch { out.srsCards = []; }
    out.habitLogs = await pulseReadStore("hub_habits_db", "logs");
    out.expenses = await pulseReadStore("hub_expenses_db", "expenses");
    /* v5.6 (P1-06): без импорта модулей — читаем хранилище Планнера напрямую. */
    try {
      const rows = await pulseReadStore("hub_planner_db", "tasks");
      if (Array.isArray(rows) && rows.length) out.plannerTasks = rows;
      else {
        const mirror = JSON.parse(localStorage.getItem("hub_planner_mirror_v1") || "[]");
        out.plannerTasks = Array.isArray(mirror) ? mirror : [];
      }
    } catch { out.plannerTasks = []; }
    try {
      const road = JSON.parse(localStorage.getItem("hub_roadmap_v1") || "null");
      for (const day of Array.isArray(road?.days) ? road.days : []) for (const task of Array.isArray(day?.tasks) ? day.tasks : []) {
        if (task?.done && task.completedAt) out.roadmapTasks.push({ done: true, completedAt: task.completedAt });
      }
    } catch { out.roadmapTasks = []; }
    try {
      const score = pulseMathScore();
      let snaps = [];
      try { snaps = JSON.parse(localStorage.getItem(PULSE_MATH_LS) || "[]"); } catch { snaps = []; }
      if (!Array.isArray(snaps)) snaps = [];
      if (!snaps.some(item => item?.d === today)) {
        snaps.push({ d: today, s: score });
        snaps = snaps.filter(item => item && typeof item.d === "string").sort((a, b) => a.d.localeCompare(b.d)).slice(-21);
        try { localStorage.setItem(PULSE_MATH_LS, JSON.stringify(snaps)); } catch { /* квота */ }
      }
      out.mathSolved = pulseMathDelta(snaps, score, today);
    } catch { out.mathSolved = 0; }
    return out;
  }
  /* ---------- v5.62: тихие полоски Пульса (счета, сроки, бэкап) ---------- */
  const HUB_DUE_BILLS_HINT_LS = "hub_due_bills_hint_v1";
  const HUB_EXPIRY_RADAR_HINT_LS = "hub_vault_expiry_radar_v1";
  function hubReadHintList(key) {
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  }
  function hubGroupedNumber(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return "";
    const rounded = Math.round(number * 100) / 100;
    const [whole, cents] = String(rounded).split(".");
    const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
    return cents ? `${grouped},${cents}` : grouped;
  }
  function hubDaysUntil(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ""))) return null;
    const target = new Date(`${iso}T00:00:00`);
    if (Number.isNaN(target.getTime())) return null;
    const now = new Date();
    const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((target.getTime() - base.getTime()) / 86400000);
  }
  function hubStrip(title) {
    return el("section", { class: "hub-pulse-strip", "aria-label": title }, el("p", { class: "hub-pulse-strip-title", text: title }));
  }
  function hubBillStrip() {
    const bills = hubReadHintList(HUB_DUE_BILLS_HINT_LS).filter(bill => bill && bill.id);
    if (!bills.length) return null;
    const strip = hubStrip("Близкие счета");
    strip.setAttribute("data-testid", "hub-bills");
    for (const bill of bills.slice(0, 2)) {
      const row = el("div", { class: "hub-pulse-strip-row" });
      const when = bill.daysUntil < 0 ? `просрочен на ${Math.abs(bill.daysUntil)} дн.`
        : bill.daysUntil === 0 ? "сегодня" : `через ${bill.daysUntil} дн.`;
      row.append(el("span", { class: "hub-pulse-strip-text", text: `Счёт ${when}: ${bill.title} · ${hubGroupedNumber(bill.amount)} ${bill.currency || ""}`.trim() }));
      const pay = el("button", { type: "button", class: "hub-pulse-strip-btn", text: "Оплачено", "data-testid": "hub-bill-pay" });
      pay.addEventListener("click", () => {
        pay.disabled = true;
        void import("./modules/expenses.js")
          .then(mod => (typeof mod.payRegularBillFromHint === "function" ? mod.payRegularBillFromHint(bill) : null))
          .then(result => {
            if (!result || result.ok === false) { pay.disabled = false; notify("Не удалось записать платёж"); return; }
            try {
              const rest = hubReadHintList(HUB_DUE_BILLS_HINT_LS).filter(item => String(item.id) !== String(bill.id));
              localStorage.setItem(HUB_DUE_BILLS_HINT_LS, JSON.stringify(rest));
            } catch { /* приватный режим */ }
            row.remove();
            if (!strip.querySelector(".hub-pulse-strip-row")) strip.remove();
            notify(`Записано: ${bill.title}`);
          })
          .catch(() => { pay.disabled = false; notify("Не удалось записать платёж"); });
      });
      row.append(pay);
      strip.append(row);
    }
    return strip;
  }
  function hubRadarStrip() {
    const items = hubReadHintList(HUB_EXPIRY_RADAR_HINT_LS).map(item => {
      const expiresAt = String(item?.expiresAt || "");
      const days = hubDaysUntil(expiresAt);
      const label = String(item?.label || "").trim().slice(0, 80);
      if (days === null || days > 90 || !label) return null;
      return { id: String(item?.id || ""), kind: String(item?.kind || "doc"), label, expiresAt, daysUntil: days };
    }).filter(Boolean).sort((left, right) => left.daysUntil - right.daysUntil);
    if (!items.length) return null;
    const strip = hubStrip("Сроки рядом");
    strip.setAttribute("data-testid", "hub-expiry-radar");
    for (const item of items.slice(0, 3)) {
      const row = el("div", { class: "hub-pulse-strip-row" });
      const badge = item.daysUntil < 0 ? "просрочен" : item.daysUntil <= 7 ? "7 дн." : item.daysUntil <= 30 ? "30 дн." : "90 дн.";
      row.append(
        el("span", { class: "hub-pulse-strip-text", text: item.label }),
        el("span", { class: "hub-pulse-strip-badge", text: badge })
      );
      const plan = el("button", { type: "button", class: "hub-pulse-strip-btn", text: "В Планнер", "data-testid": "expiry-to-planner" });
      plan.addEventListener("click", () => {
        plan.disabled = true;
        const [, month, day] = item.expiresAt.split("-");
        void import("./modules/planner.js")
          .then(mod => (typeof mod.addQuickPlannerTask === "function"
            ? mod.addQuickPlannerTask({ title: `Продлить: ${item.label} (до ${day}.${month})`, date: localDayKeyFor(), tag: "Дом", sourceRef: `vault_expiry:${item.id}` })
            : null))
          .then(result => {
            if (result && result.ok) notify(result.duplicate ? "Это дело уже есть в Планнере." : "Дело добавлено в Планнер.");
            else notify("Не удалось добавить дело.");
          })
          .catch(() => notify("Не удалось добавить дело."))
          .finally(() => { plan.disabled = false; });
      });
      row.append(plan);
      strip.append(row);
    }
    return strip;
  }
  function hubBackupStrip() {
    if (backupHealthHidden(Date.now())) return null;
    const health = readBackupHealth(Date.now(), true);
    if (health.status !== "due" && health.status !== "never") return null;
    const strip = hubStrip("Здоровье бэкапа");
    strip.setAttribute("data-testid", "hub-backup-health");
    const row = el("div", { class: "hub-pulse-strip-row" });
    row.append(el("span", { class: "hub-pulse-strip-text", text: health.message }));
    const save = el("button", { type: "button", class: "hub-pulse-strip-btn", text: "Сохранить .zip", "data-testid": "hub-backup-health-btn" });
    save.addEventListener("click", () => {
      save.disabled = true;
      void runUsbExport(save).then(() => { strip.remove(); });
    });
    const snooze = el("button", { type: "button", class: "hub-pulse-strip-close", text: "×", "aria-label": "Скрыть напоминание о бэкапе на 7 дней" });
    snooze.addEventListener("click", () => { hideBackupHealth(Date.now()); strip.remove(); });
    row.append(save, snooze);
    strip.append(row);
    return strip;
  }
  function pulseExtras() {
    const wrap = el("div", { class: "hub-pulse-extras" });
    for (const build of [hubBillStrip, hubRadarStrip, hubBackupStrip]) {
      try {
        const node = build();
        if (node) wrap.append(node);
      } catch { /* одна полоска не должна ломать Пульс */ }
    }
    return wrap.childElementCount ? wrap : null;
  }

  /* ---------- v5.63: «Утро · 60 с» и «Вечер · 2 мин» ---------- */
  const rhythmLocalList = key => {
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  };
  const rhythmSeenToday = key => {
    try { return String(localStorage.getItem(key) || "") === localDayKeyFor(); } catch { return false; }
  };
  const rhythmWriteDay = key => {
    try { localStorage.setItem(key, localDayKeyFor()); } catch { /* приватный режим */ }
  };
  const rhythmStoredDay = key => {
    try { return String(localStorage.getItem(key) || ""); } catch { return ""; }
  };
  const rhythmOpenModule = id => {
    try { closeRhythmDialogs(); } catch { /* ещё не открыт */ }
    void openModule(id);
  };
  function rhythmDialog(className, testid, label) {
    const dialog = el("dialog", { class: className, "data-testid": testid, "aria-label": label });
    const head = el("div", { class: "hub-rhythm-head" });
    const title = el("h2", { class: "hub-rhythm-title", text: label });
    const close = el("button", { type: "button", class: "hub-rhythm-close", "aria-label": "Закрыть", text: "×" });
    close.addEventListener("click", () => { try { dialog.close(); } catch { /* уже закрыт */ } });
    head.append(title, close);
    const body = el("div", { class: "hub-rhythm-body" });
    dialog.append(head, body);
    dialog.addEventListener("keydown", event => {
      /* v5.59: Escape закрывает только этот диалог и не трогает Хаб за ним. */
      if (event.key === "Escape") { event.stopPropagation(); }
    });
    const closeIt = () => { try { dialog.close(); } catch { /* уже закрыт */ } };
    dialog.addEventListener("close", () => { try { dialog.remove(); } catch { /* уже удалён */ } });
    document.body.append(dialog);
    try { dialog.showModal(); } catch { dialog.setAttribute("open", "open"); }
    return { dialog, body, title, closeIt };
  }
  function closeRhythmDialogs() {
    for (const dialog of Array.from(document.querySelectorAll(".hub-rhythm-dialog[open]"))) {
      try { dialog.close(); } catch { /* уже закрыт */ }
    }
  }
  async function collectRhythmSources() {
    const today = localDayKeyFor();
    let tasks = [];
    try {
      const rows = await pulseReadStore("hub_planner_db", "tasks");
      /* v5.84: живой ответ Планнера — истина, ДАЖЕ пустой массив. Раньше пустой
         ответ подменялся старым hub_planner_mirror_v1, и удалённые «Покупки
         18:30» воскресали в «Экране дня за 60 с» — тап по ним падал. */
      tasks = Array.isArray(rows) ? rows : rhythmLocalList("hub_planner_mirror_v1");
    } catch { tasks = rhythmLocalList("hub_planner_mirror_v1"); }
    const taskTombstones = readTaskTombstones();
    const liveTasks = filterTombstoned(tasks, taskTombstones);
    const projectedTasks = filterTombstoned(rhythmLocalList("hub_planner_mirror_v1"), taskTombstones);
    /* Проекция дня фильтруется по живым делам: призрак из зеркала не показывается. */
    const reconciled = reconcileDayScreenTasks({
      plannerTasks: liveTasks,
      projections: projectedTasks.length ? projectedTasks : liveTasks,
      tombstones: taskTombstones
    });
    tasks = reconciled.length || !liveTasks.length ? reconciled : liveTasks;
    let habitRows = rhythmLocalList("hub_habits_cache_habits");
    if (!habitRows.length) { try { habitRows = await pulseReadStore("hub_habits_db", "habits"); } catch { habitRows = []; } }
    let logRows = rhythmLocalList("hub_habits_cache_logs");
    if (!logRows.length) { try { logRows = await pulseReadStore("hub_habits_db", "logs"); } catch { logRows = []; } }
    const counts = {};
    for (const record of logRows) {
      if (!record || record.deleted || !record.habitId || String(record.date || "") !== today) continue;
      counts[String(record.habitId)] = (counts[String(record.habitId)] || 0) + (Number(record.count) || 0);
    }
    /* v5.84: надгробные привычки не попадают ни в «Утро», ни в «Вечер». */
    const habitTombstones = readHabitTombstones();
    const habits = filterTombstoned(habitRows.filter(habit => habit && !habit.deleted && !habit.archived), habitTombstones).map(habit => ({
      id: String(habit.id || ""),
      name: String(habit.name || habit.title || ""),
      goal: Math.max(1, Number(habit.goal) || 1),
      count: counts[String(habit.id)] || 0,
      date: today
    }));
    let weatherCache = null;
    try { weatherCache = readWeatherCache(readWeatherCityPreference()); } catch { weatherCache = null; }
    let newsDigest = [];
    try {
      const parsed = JSON.parse(localStorage.getItem("hub_news_digest_v1") || "[]");
      newsDigest = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : [];
    } catch { newsDigest = []; }
    return {
      weatherCache, tasks, habits, newsDigest,
      dueBills: hubReadHintList(HUB_DUE_BILLS_HINT_LS),
      expiryRadar: hubReadHintList(HUB_EXPIRY_RADAR_HINT_LS)
    };
  }
  /* v5.84: призрак из старого зеркала или уведомления — не ошибка, а уборка:
     id становится надгробием, зеркало чистится, облако получает сигнал. */
  function hubGhostTaskCleanup(taskId) {
    const id = String(taskId || "");
    if (!id) return false;
    recordTaskTombstone(id);
    const alive = filterTombstoned(rhythmLocalList("hub_planner_mirror_v1"), readTaskTombstones());
    try { localStorage.setItem("hub_planner_mirror_v1", JSON.stringify(alive)); } catch { /* приватный режим */ }
    try { globalThis.__monolithCloud?.requestSync?.("planner"); } catch { /* облако недоступно */ }
    return true;
  }
  async function rhythmSetTaskDone(taskId, done) {
    if (!taskId) return false;
    try {
      const mod = await import("./modules/planner.js");
      const rows = typeof mod.readPlannerTasks === "function" ? await mod.readPlannerTasks() : [];
      const current = rows.find(task => task && String(task.id) === String(taskId));
      if (!current) {
        if (!done) return false;
        if (typeof mod.completeTaskById === "function") {
          const cleaned = await mod.completeTaskById(taskId);
          if (cleaned && cleaned.ghostCleaned) return true;
        }
        return hubGhostTaskCleanup(taskId);
      }
      await mod.writePlannerTask({ ...current, done: Boolean(done), completedAt: done ? Date.now() : 0, updatedAt: Date.now() });
      return true;
    } catch { return false; }
  }
  async function rhythmSetHabitDone(habit, done) {
    if (!habit) return false;
    try {
      const mod = await import("./modules/habits.js");
      if (typeof mod.setHabitDoneForDate !== "function") return false;
      await mod.setHabitDoneForDate(habit, localDayKeyFor(), Boolean(done));
      return true;
    } catch { return false; }
  }
  let rhythmRowNode = null;
  function visibleRhythmSlot() {
    return getVisibleRhythmSlot({
      now: new Date(),
      morningSeenDate: rhythmStoredDay(HUB_MORNING_SEEN_LS),
      eveningDoneDate: rhythmStoredDay(HUB_EVENING_DONE_LS)
    });
  }
  function refreshRhythmRow() {
    if (!rhythmRowNode) return;
    const slot = visibleRhythmSlot();
    if (!slot) {
      rhythmRowNode.replaceChildren();
      rhythmRowNode.hidden = true;
      return;
    }
    rhythmRowNode.hidden = false;
    if (slot === "morning") {
      const morning = el("button", { type: "button", class: "hub-rhythm-btn", "data-testid": "hub-morning-trigger", text: "Утро · 60 с" });
      morning.addEventListener("click", () => { void openMorningBriefing(); });
      rhythmRowNode.replaceChildren(morning);
      return;
    }
    const evening = el("button", { type: "button", class: "hub-rhythm-btn hub-rhythm-btn-evening", "data-testid": "hub-evening-trigger", text: "Вечер · 2 мин" });
    evening.addEventListener("click", () => { void openEveningShutdown(); });
    rhythmRowNode.replaceChildren(evening);
  }
  function buildRhythmRow() {
    const row = el("div", { class: "hub-rhythm-row", "aria-label": "Ритм дня", "data-testid": "hub-rhythm-row" });
    rhythmRowNode = row;
    refreshRhythmRow();
    return row;
  }
  function buildRhythmReopenLinks() {
    const wrap = el("div", { class: "hub-pulse-rhythm-links" });
    const morning = el("button", { type: "button", class: "hub-pulse-rhythm-link", "data-testid": "hub-pulse-morning-link", text: "Открыть утро" });
    const evening = el("button", { type: "button", class: "hub-pulse-rhythm-link", "data-testid": "hub-pulse-evening-link", text: "Открыть вечер" });
    morning.addEventListener("click", () => { void openMorningBriefing(); });
    evening.addEventListener("click", () => { void openEveningShutdown(); });
    wrap.append(morning, evening);
    return wrap;
  }
  async function openMorningBriefing() {
    const shell = rhythmDialog("hub-rhythm-dialog hub-morning-dialog", "hub-morning-dialog", "Экран дня за 60 секунд");
    /* v5.94 (5): подбор свежих заголовков отменяется вместе с закрытием окна. */
    const morningController = new AbortController();
    /* v5.66: закрытие утреннего экрана тоже считается спокойным «увидел» — кнопка уходит сразу. */
    shell.dialog.addEventListener("close", () => {
      try { morningController.abort(); } catch { /* уже отменён */ }
      rhythmWriteDay(HUB_MORNING_SEEN_LS);
      refreshRhythmRow();
    });
    shell.body.append(el("p", { class: "hub-rhythm-loading", text: "Собираю день…" }));
    let sources;
    try { sources = await collectRhythmSources(); }
    catch { sources = { weatherCache: null, tasks: [], habits: [], newsDigest: [], dueBills: [], expiryRadar: [] }; }
    const brief = buildMorningBriefing(sources);
    const rawTasks = new Map((Array.isArray(sources.tasks) ? sources.tasks : []).map(task => [String(task?.id || ""), task]));
    const rawHabits = new Map((Array.isArray(sources.habits) ? sources.habits : []).map(habit => [String(habit?.id || ""), habit]));
    const body = el("div", { class: "hub-rhythm-sections" });

    const weather = el("section", { class: "hub-rhythm-card hub-rhythm-weather" });
    const temp = brief.weather.tempMin != null && brief.weather.tempMax != null
      ? `${Math.round(brief.weather.tempMin)}…${Math.round(brief.weather.tempMax)}°` : "—";
    weather.append(
      el("p", { class: "hub-rhythm-label", text: brief.weather.city }),
      el("p", { class: "hub-rhythm-big", text: temp }),
      el("p", { class: "hub-rhythm-note", text: brief.weather.umbrella })
    );
    const weatherBtn = el("button", { type: "button", class: "hub-rhythm-link", text: "Погода →" });
    weatherBtn.addEventListener("click", () => rhythmOpenModule("weather"));
    weather.append(weatherBtn);
    body.append(weather);

    if (brief.tasks.total) {
      const card = el("section", { class: "hub-rhythm-card" });
      card.append(el("p", { class: "hub-rhythm-label", text: `Дела · ${brief.tasks.total}` }));
      for (const item of brief.tasks.items) {
        const row = el("div", { class: "hub-rhythm-item" });
        const check = el("button", { type: "button", class: "hub-rhythm-check", "aria-label": "Отметить дело: " + item.title, "aria-pressed": "false", text: "○" });
        check.addEventListener("click", () => {
          void rhythmSetTaskDone(item.id, true).then(ok => {
            if (!ok) { notify("Не удалось отметить дело"); return; }
            check.textContent = "✓"; check.setAttribute("aria-pressed", "true"); check.classList.add("is-done"); row.classList.add("is-done");
          });
        });
        const text = el("span", { class: "hub-rhythm-item-text", text: item.title });
        row.append(check, text);
        if (item.time) row.append(el("span", { class: "hub-rhythm-badge", text: item.time }));
        card.append(row);
      }
      const plan = el("button", { type: "button", class: "hub-rhythm-link", text: "Планнер →" });
      plan.addEventListener("click", () => rhythmOpenModule("planner"));
      card.append(plan);
      body.append(card);
    }

    if (brief.habits.total) {
      const card = el("section", { class: "hub-rhythm-card" });
      card.append(el("p", { class: "hub-rhythm-label", text: "Привычки" }));
      for (const item of brief.habits.items) {
        const row = el("div", { class: "hub-rhythm-item" });
        const check = el("button", { type: "button", class: "hub-rhythm-check", "aria-label": "Отметить привычку: " + item.name, "aria-pressed": "false", text: "○" });
        check.addEventListener("click", () => {
          void rhythmSetHabitDone(rawHabits.get(item.id), true).then(ok => {
            if (!ok) { notify("Не удалось отметить привычку"); return; }
            check.textContent = "✓"; check.setAttribute("aria-pressed", "true"); check.classList.add("is-done"); row.classList.add("is-done");
          });
        });
        row.append(check, el("span", { class: "hub-rhythm-item-text", text: item.name }));
        card.append(row);
      }
      body.append(card);
    }

    /* v5.94 (5): карточка заголовков живёт ВСЕГДА — три состояния: свежие новости,
       спокойный подбор и честное «за последние 12 ч пока нет». Без вечной пустоты. */
    const headlinesCard = el("section", { class: "hub-rhythm-card hub-rhythm-headlines", "data-testid": "morning-headlines-card" });
    headlinesCard.append(el("p", { class: "hub-rhythm-label", text: "Заголовки" }));
    const headlinesList = el("div", { class: "hub-rhythm-news-list", "data-testid": "morning-headlines-list" });
    const headlinesStatus = el("p", { class: "hub-rhythm-note", "data-testid": "morning-headlines-status", hidden: true });
    const headlinesActions = el("div", { class: "hub-rhythm-headline-actions" });
    const refreshTop3 = el("button", {
      type: "button", class: "hub-rhythm-secondary", "data-testid": "morning-refresh-top3",
      text: "Обновить свежие заголовки", hidden: true
    });
    const refreshBg = el("button", {
      type: "button", class: "hub-rhythm-link", "data-testid": "morning-refresh-bg",
      text: "Обновить 3×7 в фоне"
    });
    const newsLink = el("button", { type: "button", class: "hub-rhythm-link", "data-testid": "morning-news-link", text: "Все новости →" });
    const paintHeadlines = (items) => {
      headlinesList.replaceChildren();
      for (const item of (Array.isArray(items) ? items : []).slice(0, 5)) {
        const row = el("div", { class: "hub-rhythm-item hub-rhythm-news" });
        /* v5.95 (5): заголовок и подпись источника — одна колонка, тема — справа.
           Никакой стены подчёркнутого текста: ссылка читается как заголовок. */
        const main = el("div", { class: "hub-rhythm-news-main" });
        if (item.url) {
          main.append(el("a", {
            class: "hub-rhythm-item-text hub-rhythm-news-link", href: String(item.url),
            target: "_blank", rel: "noopener noreferrer", text: item.title
          }));
        } else {
          main.append(el("span", { class: "hub-rhythm-item-text", text: item.title }));
        }
        const sourceLine = morningSourceLabel(item);
        if (sourceLine) main.append(el("span", { class: "hub-rhythm-news-source", text: sourceLine }));
        row.append(main);
        const sphere = morningSphereLabelRu(item.sphere);
        if (sphere) row.append(el("span", { class: "hub-rhythm-badge", text: sphere }));
        headlinesList.append(row);
      }
      headlinesList.hidden = !headlinesList.childElementCount;
    };
    const loadFreshHeadlines = async () => {
      headlinesStatus.hidden = false;
      headlinesStatus.textContent = "Подбираю 3 главные новости за сутки…";
      refreshTop3.hidden = true;
      let result = { ok: false, items: [] };
      try {
        const mod = await import("./modules/news.js");
        result = await mod.fetchMorningTopHeadlines({ limit: 3, timeoutMs: 9500, signal: morningController.signal });
      } catch {
        result = { ok: false, items: [] };
      }
      if (morningController.signal.aborted || !shell.dialog.open) return;
      if (result && result.ok && Array.isArray(result.items) && result.items.length) {
        paintHeadlines(result.items);
        headlinesStatus.hidden = true;
        headlinesStatus.textContent = "";
        refreshTop3.hidden = false;
        return;
      }
      paintHeadlines([]);
      headlinesStatus.hidden = false;
      headlinesStatus.textContent = "Свежих заголовков за последние 12 ч пока нет.";
      refreshTop3.hidden = false;
    };
    paintHeadlines(brief.headlines.items);
    headlinesCard.append(headlinesList, headlinesStatus);
    refreshTop3.addEventListener("click", () => { void loadFreshHeadlines(); });
    refreshBg.addEventListener("click", () => {
      const label = refreshBg.textContent;
      refreshBg.disabled = true;
      refreshBg.textContent = "Сбор запущен в фоне…";
      void (async () => {
        try {
          let prefs = null;
          try { prefs = JSON.parse(localStorage.getItem("hub_news_prefs_v1") || "null"); } catch { prefs = null; }
          const news = await import("./modules/news.js");
          const base = news.sanitizeWorkerUrl(prefs?.workerUrl) || news.DEFAULT_NEWS_WORKER_URL;
          const started = news.startNewsMatrixJob({ base, force: true, ai: app?.aiTutor || null, notify });
          if (started && typeof started.then === "function") await started;
          notify("Сбор 21 новости запущен в фоне — можно спокойно пользоваться MONOLITH.");
        } catch {
          notify("Не удалось запустить сбор новостей — попробуйте позже.");
        } finally {
          refreshBg.disabled = false;
          refreshBg.textContent = label || "Обновить 3×7 в фоне";
        }
      })();
    });
    newsLink.addEventListener("click", () => rhythmOpenModule("news"));
    headlinesActions.append(refreshTop3, refreshBg, newsLink);
    headlinesCard.append(headlinesActions);
    body.append(headlinesCard);
    if (!brief.headlines.fresh) void loadFreshHeadlines();

    if (brief.bills.total) {
      const card = el("section", { class: "hub-rhythm-card" });
      card.append(el("p", { class: "hub-rhythm-label", text: "Счета" }));
      for (const item of brief.bills.items) {
        const when = item.daysUntil < 0 ? `просрочен на ${Math.abs(item.daysUntil)} дн.`
          : item.daysUntil === 0 ? "сегодня" : `через ${item.daysUntil} дн.`;
        card.append(el("p", { class: "hub-rhythm-note", text: `${item.title} · ${when}` }));
      }
      body.append(card);
    }

    if (brief.radar.total) {
      const card = el("section", { class: "hub-rhythm-card" });
      card.append(el("p", { class: "hub-rhythm-label", text: "Сроки" }));
      for (const item of brief.radar.items) {
        const when = item.daysUntil < 0 ? "просрочен" : item.daysUntil === 0 ? "сегодня" : `${item.daysUntil} дн.`;
        card.append(el("p", { class: "hub-rhythm-note", text: `${item.label} · ${when}` }));
      }
      body.append(card);
    }

    if (!brief.tasks.total && !brief.habits.total && !brief.bills.total && !brief.radar.total) {
      body.append(el("p", { class: "hub-rhythm-note", text: "Пока тихо. Можно просто выдохнуть." }));
    }
    const ready = el("button", { type: "button", class: "hub-rhythm-primary", "data-testid": "hub-morning-ready", text: "Готов к дню" });
    ready.addEventListener("click", () => {
      rhythmWriteDay(HUB_MORNING_SEEN_LS);
      refreshRhythmRow();
      shell.closeIt();
      notify("День открыт спокойно.");
    });
    shell.body.replaceChildren(body, ready);
    void rawTasks;
  }
  async function openEveningShutdown() {
    const shell = rhythmDialog("hub-rhythm-dialog hub-evening-dialog", "hub-evening-dialog", "Вечернее закрытие");
    shell.body.append(el("p", { class: "hub-rhythm-loading", text: "Собираю вечер…" }));
    let sources;
    try { sources = await collectRhythmSources(); }
    catch { sources = { weatherCache: null, tasks: [], habits: [], newsDigest: [], dueBills: [], expiryRadar: [] }; }
    let thoughtSaved = false;
    try {
      const notes = await pulseReadStore("hub_notes_db", "notes");
      const start = new Date(); start.setHours(0, 0, 0, 0);
      thoughtSaved = (Array.isArray(notes) ? notes : []).some(note => Array.isArray(note?.tags)
        && note.tags.includes("итог-дня") && Number(note.createdAt || note.updatedAt || 0) >= start.getTime());
    } catch { thoughtSaved = false; }
    const todayIso = localDayKeyFor();
    const state = buildEveningShutdownState({ tasks: sources.tasks, habits: sources.habits, todayIso, thoughtSaved });
    const rawHabits = new Map((Array.isArray(sources.habits) ? sources.habits : []).map(habit => [String(habit?.id || ""), habit]));
    const body = el("div", { class: "hub-rhythm-sections" });

    const habitCard = el("section", { class: "hub-rhythm-card" });
    habitCard.append(el("p", { class: "hub-rhythm-label", text: `Привычки · ${state.habits.done} из ${state.habits.total}` }));
    habitCard.append(el("p", { class: "hub-rhythm-note", text: "Что успелось сегодня — уже хорошо" }));
    for (const item of state.habits.remaining) {
      const row = el("div", { class: "hub-rhythm-item" });
      const check = el("button", { type: "button", class: "hub-rhythm-check", "aria-label": "Отметить привычку: " + item.name, "aria-pressed": "false", text: "○" });
      check.addEventListener("click", () => {
        void rhythmSetHabitDone(rawHabits.get(item.id), true).then(ok => {
          if (!ok) { notify("Не удалось отметить привычку"); return; }
          check.textContent = "✓"; check.setAttribute("aria-pressed", "true"); check.classList.add("is-done"); row.classList.add("is-done");
        });
      });
      row.append(check, el("span", { class: "hub-rhythm-item-text", text: item.name }));
      habitCard.append(row);
    }
    if (!state.habits.remaining.length) habitCard.append(el("p", { class: "hub-rhythm-note", text: "Все привычки уже отмечены — тихий вечер." }));
    body.append(habitCard);

    const taskCard = el("section", { class: "hub-rhythm-card" });
    taskCard.append(el("p", { class: "hub-rhythm-label", text: `Дела · ${state.tasks.done} из ${state.tasks.total}` }));
    if (state.tasks.unfinished.length) {
      for (const item of state.tasks.unfinished) {
        const row = el("div", { class: "hub-rhythm-item" });
        row.append(el("span", { class: "hub-rhythm-item-text", text: item.title }));
        if (item.time) row.append(el("span", { class: "hub-rhythm-badge", text: item.time }));
        taskCard.append(row);
      }
      const rollover = el("button", { type: "button", class: "hub-rhythm-secondary", "data-testid": "evening-rollover-btn", text: "Перенести всё на завтра" });
      rollover.addEventListener("click", () => {
        rollover.disabled = true;
        void import("./modules/planner.js").then(async mod => {
          if (typeof mod.rolloverUnfinishedTasks !== "function" || typeof mod.readPlannerTasks !== "function" || typeof mod.writePlannerTask !== "function") {
            throw new Error("planner api");
          }
          const rows = await mod.readPlannerTasks();
          const tomorrow = hubShiftIsoDays(todayIso, 1);
          const result = mod.rolloverUnfinishedTasks(rows, todayIso, tomorrow);
          for (const task of result.tasks) {
            if (result.movedIds.includes(task.id)) await mod.writePlannerTask(task);
          }
          notify(result.movedCount ? `Перенесено: ${result.movedCount}` : "Переносить нечего.");
          try { closeRhythmDialogs(); } catch { /* уже закрыт */ }
        }).catch(() => { rollover.disabled = false; notify("Не удалось перенести дела"); });
      });
      taskCard.append(rollover);
    } else {
      taskCard.append(el("p", { class: "hub-rhythm-note", text: "Незакрытых дел нет — можно выдохнуть." }));
    }
    body.append(taskCard);

    const thoughtCard = el("section", { class: "hub-rhythm-card" });
    thoughtCard.append(el("p", { class: "hub-rhythm-label", text: "Мысль дня" }));
    const thought = el("textarea", { class: "hub-rhythm-thought", "data-testid": "evening-thought-input", rows: "3", placeholder: "Одна короткая мысль или итог дня…" });
    thoughtCard.append(thought);
    body.append(thoughtCard);

    const finish = el("button", { type: "button", class: "hub-rhythm-primary", "data-testid": "evening-finish-btn", text: "Закрыть день" });
    finish.addEventListener("click", () => {
      finish.disabled = true;
      const text = String(thought.value || "").trim();
      const save = text
        ? import("./modules/notes.js").then(mod => (typeof mod.addQuickNote === "function"
          ? mod.addQuickNote({
            title: `Мысль дня · ${todayIso.slice(8, 10)}.${todayIso.slice(5, 7)}`,
            body: text,
            folder: "general",
            tags: ["итог-дня"]
          }) : { ok: false }))
        : Promise.resolve({ ok: true });
      void save.then(result => {
        if (text && (!result || result.ok === false)) { finish.disabled = false; notify("Мысль не сохранилась"); return; }
        rhythmWriteDay(HUB_EVENING_DONE_LS);
        refreshRhythmRow();
        try { globalThis.__monolithCloud?.requestSync?.("notes"); } catch { /* облако недоступно */ }
        shell.closeIt();
        notify("День закрыт. Спокойного вечера.");
      }).catch(() => { finish.disabled = false; notify("Мысль не сохранилась"); });
    });
    shell.body.replaceChildren(body, finish);
  }
  function buildPulseCard() {
    if (pulseHidden()) return null;
    /* v5.0: «Пульс дня» по умолчанию, переключатель День | Неделя внутри карточки. */
    const card = el("details", { class: "hub-pulse", "data-testid": "hub-pulse" });
    try { card.open = localStorage.getItem(PULSE_OPEN_LS) === "1"; } catch { card.open = false; }
    card.addEventListener("toggle", () => { try { localStorage.setItem(PULSE_OPEN_LS, card.open ? "1" : "0"); } catch { /* не критично */ } });
    const title = el("span", { class: "hub-pulse-title", text: "Пульс дня" });
    const mini = el("span", { class: "hub-pulse-mini", text: "сегодня" });
    const summary = el("summary", { class: "hub-pulse-summary" }, title, mini, el("span", { class: "hub-pulse-caret", "aria-hidden": "true" }));
    const caret = createUiIcon("chevron_down", 16);
    if (caret) summary.querySelector(".hub-pulse-caret").append(caret);

    const switchRow = el("div", { class: "hub-pulse-switch", role: "tablist", "aria-label": "Пульс: день или неделя" });
    let mode = "day";
    try { mode = localStorage.getItem(PULSE_MODE_LS) === "week" ? "week" : "day"; } catch { mode = "day"; }
    const dayBtn = el("button", { type: "button", class: "hub-pulse-mode", role: "tab", text: "День", "data-testid": "hub-pulse-day" });
    const weekBtn = el("button", { type: "button", class: "hub-pulse-mode", role: "tab", text: "Неделя", "data-testid": "hub-pulse-week" });
    switchRow.append(dayBtn, weekBtn);
    const body = el("div", { class: "hub-pulse-body" }, switchRow, el("p", { class: "hub-muted", text: "Собираю сводку…" }));
    const rhythmReopen = buildRhythmReopenLinks();
    card.append(summary, body);
    /* v5.59: свёрнутый Пульс полностью выключен из потока, Tab-порядка и слоя Хаба —
       нулевой bounding box, никаких наложений на сетку плиток под карточкой. */
    const syncPulseBody = () => {
      const collapsed = !card.open;
      body.hidden = collapsed;
      body.inert = collapsed;
      body.setAttribute("aria-hidden", collapsed ? "true" : "false");
      summary.setAttribute("aria-expanded", collapsed ? "false" : "true");
    };
    card.addEventListener("toggle", syncPulseBody);
    syncPulseBody();

    const rowIcon = { books: "book_en", habits: "habits", roadmap: "roadmap", math: "math", planner: "planner" };
    const paint = sources => {
      const span = mode === "week" ? 7 : 1;
      const pulse = buildWeeklyPulse(sources, localDayKeyFor(), span);
      title.textContent = mode === "week" ? "Пульс недели" : "Пульс дня";
      const grid = el("div", { class: "hub-pulse-grid" });
      const metrics = [];
      const rows = [pulse.rows[0], { id: "planner", icon: "planner", label: "Планнер", text: `${pulse.plannerDone} ${pulseUnit("planner", pulse.plannerDone)} сделано`, value: pulse.plannerDone }, ...pulse.rows.slice(1).filter(row => row.id !== "math")]; /* v5.0.1: ровно 4 карточки 2×2 — «Математика» живёт только плиткой модуля */
      for (const row of rows) {
        const cell = el("div", { class: "hub-pulse-cell", "data-pulse": row.id });
        const iconHost = el("span", { class: "hub-pulse-icon", "aria-hidden": "true" });
        const icon = createUiIcon(rowIcon[row.id] || "chart", 18);
        if (icon) iconHost.append(icon);
        cell.append(iconHost, el("span", { class: "hub-pulse-label", text: row.label }), el("span", { class: "hub-pulse-text", text: row.text }));
        grid.append(cell);
        metrics.push(`${row.value} ${pulseUnit(row.id, row.value)}`.trim());
      }
      mini.textContent = metrics.slice(0, 3).join(" · ");
      let shown = false;
      try { shown = localStorage.getItem(PULSE_MONEY_LS) === "1"; } catch { shown = false; }
      const money = el("span", { class: "hub-pulse-text", "data-testid": "hub-pulse-money" });
      const eye = el("button", { type: "button", class: "hub-pulse-eye", "data-testid": "hub-pulse-eye" });
      const paintMoney = () => {
        money.textContent = shown ? pulse.expenses.text : PULSE_MONEY_MASK;
        const icon = createUiIcon(shown ? "eye" : "eye_off", 18);
        if (icon) eye.replaceChildren(icon);
        eye.setAttribute("aria-pressed", String(shown));
        eye.setAttribute("aria-label", shown ? "Скрыть суммы расходов" : "Показать суммы расходов");
      };
      eye.addEventListener("click", () => { shown = !shown; try { localStorage.setItem(PULSE_MONEY_LS, shown ? "1" : "0"); } catch { /* не критично */ } paintMoney(); });
      paintMoney();
      const expensesRow = el("div", { class: "hub-pulse-expenses", "data-pulse": "expenses" },
        el("span", { class: "hub-pulse-label", text: "Расходы" }), money, eye);
      const extras = pulseExtras();
      const note = el("p", { class: "hub-pulse-note", text: pulse.quiet ? (mode === "week" ? "Спокойная неделя — это тоже нормально." : "Спокойный день — это тоже нормально.") : "Просто картина дня, без оценок." });
      body.replaceChildren(...[switchRow, grid, expensesRow, extras, rhythmReopen, note].filter(Boolean));
      for (const button of [dayBtn, weekBtn]) {
        const active = (button === dayBtn) === (mode === "day");
        button.setAttribute("aria-selected", String(active));
        button.classList.toggle("is-active", active);
      }
    };
    const setMode = next => {
      mode = next;
      try { localStorage.setItem(PULSE_MODE_LS, mode); } catch { /* не критично */ }
      collectPulseSources().then(paint).catch(() => body.replaceChildren(switchRow, el("p", { class: "hub-muted", text: "Сводка пока недоступна." })));
    };
    dayBtn.addEventListener("click", () => setMode("day"));
    weekBtn.addEventListener("click", () => setMode("week"));
    collectPulseSources().then(paint).catch(() => { body.replaceChildren(switchRow, el("p", { class: "hub-muted", text: "Сводка пока недоступна." })); });
    return card;
  }

  function refreshCloudChip() {
    const info = cloud.status();
    const label = info.status === "signed" ? "Синхронизировано" : info.status === "offline" ? "Офлайн" : info.status === "error" ? "Ошибка синхронизации" : "Войти в Google";
    cloudChip.textContent = label;
    cloudChip.dataset.state = info.status;
  }

  function buildTile(module) {
    const tile = el("button", { type: "button", class: "hub-tile", id: "hub-tile-" + module.id, "data-module-id": module.id, "aria-label": module.title });
    tile.dataset.state = module.state;
    const iconHost = el("span", { class: "hub-tile-icon", "aria-hidden": "true" });
    /* v5.70 (TASK 1): «Учебники» показывают обе книги — сигма + бензольное кольцо. */
    const icon = module.id === "math" ? createDualTextbookIcon(24) : createHubIcon(module.icon, 24);
    if (icon) iconHost.append(icon);
    tile.append(
      iconHost,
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
    /* v5.70: «Книги» сначала спрашивают язык, «Английский» открывает студию.
       Прямые ссылки (openModule("reader_en")) по-прежнему ведут в ридер. */
    if (module.id === "reader_ru") { openReadersPicker(); return; }
    if (module.id === "reader_en") { openEnglishStudio(); return; }
    if (module.kind === "reader") { enterModuleLifecycle(module.id); closeHub(); return; }
    void openModule(module.id);
  }

  /* ===== v5.70 (TASK 1): «Книги» — один вход и чистый выбор языка ===== */
  function openReadersPicker() {
    const dialog = el("dialog", {
      class: "hub-settings-dialog bottom-sheet hub-readers-picker",
      "data-testid": "readers-picker",
      "aria-label": "Книги: английский или русский ридер"
    });
    const head = el("div", { class: "hub-settings-head hub-picker-head" });
    const close = el("button", { type: "button", class: "hub-picker-close hub-studio-close", text: "×" });
    close.setAttribute("aria-label", "Закрыть");
    close.addEventListener("click", () => { try { dialog.close(); } catch { /* уже закрыт */ } });
    head.append(
      el("h2", { text: "Книги" }),
      close,
      el("p", { class: "hub-muted", text: "Английский и русский ридеры" })
    );
    const body = el("div", { class: "hub-settings-body hub-picker-body" });
    const card = (testId, title, subtitle, onPick) => {
      const button = el("button", { type: "button", class: "hub-picker-card", "data-testid": testId });
      button.append(el("strong", { class: "hub-picker-title", text: title }), el("small", { class: "hub-picker-sub", text: subtitle }));
      button.addEventListener("click", onPick);
      return button;
    };
    body.append(
      card("reader-pick-en", "Книги EN", "Английский ридер · читать и слушать", () => {
        try { dialog.close(); } catch { /* уже закрыт */ }
        enterModuleLifecycle("reader_en");
        closeHub();
      }),
      card("reader-pick-ru", "Книги RU", "Русский ридер · читать и слушать", () => {
        try { dialog.close(); } catch { /* уже закрыт */ }
        void openModule("reader_ru");
      })
    );
    dialog.append(head, body);
    document.body.append(dialog);
    dialog.addEventListener("close", () => dialog.remove());
    try { dialog.showModal(); } catch { dialog.setAttribute("open", "open"); }
    calmFocus(dialog);
  }

  /* ===== v5.70 (TASK 1): «Английский» — единая студия языка в 4 вкладки ===== */
  function englishActiveToday() {
    const cards = Array.isArray(app?.srs?.cards) ? app.srs.cards : [];
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const from = start.getTime();
    let count = 0;
    for (const card of cards) {
      const stamp = Number(card?.created_at || 0);
      if (stamp >= from) count += 1;
    }
    return count;
  }

  function openIeltsLab() {
    const lab = app?.ielts;
    if (lab && typeof lab.open === "function") { lab.open(); return; }
    void import("./ielts.js").then(mod => {
      const api = typeof mod.installIelts === "function" ? mod.installIelts(app) : null;
      if (api && typeof api.open === "function") api.open();
      else notify("IELTS Lab ещё загружается.");
    }).catch(() => notify("IELTS Lab недоступен офлайн."));
  }

  /* v5.94 (8): английская студия — полноэкранный слой, а не «нижний лист».
     За спиной нет затемнённого Хаба: своя шапка, герой-карточка, вкладки и скролл. */
  function openEnglishStudio() {
    let previouslyFocused = null;
    const wasHubHiddenForStudio = Boolean(backdrop?.hidden);
    if (backdrop) { backdrop.hidden = true; backdrop.inert = true; }
    try { previouslyFocused = document.activeElement; } catch { previouslyFocused = null; }
    const screen = el("div", {
      class: "hub-studio-screen hub-studio",
      "data-testid": "english-studio",
      role: "dialog",
      "aria-modal": "true",
      "aria-label": "Английский: ежедневная студия"
    });
    const studioIcon = (name, fallback) => {
      try { return createUiIcon(name, 20); }
      catch { return el("span", { class: "hub-studio-icon-fallback", "aria-hidden": "true", text: fallback }); }
    };
    const topbar = el("div", { class: "hub-studio-topbar" });
    const homeBtn = el("button", {
      type: "button", class: "hub-studio-home hub-studio-close",
      "data-testid": "english-studio-home", "aria-label": "На главный экран MONOLITH"
    });
    homeBtn.append(studioIcon("home", "⌂"));
    const studioTitles = el("div", { class: "hub-studio-titles" },
      el("h2", { class: "hub-studio-title", text: "Английский" }),
      el("p", { class: "hub-studio-subtitle", text: "B2 → C1 · Ежедневная студия" })
    );
    const studioReminders = el("button", {
      type: "button", class: "hub-studio-icon", "data-testid": "english-studio-reminders",
      "aria-label": "Напоминания об английском"
    });
    studioReminders.append(studioIcon("bell", "◔"));
    topbar.append(homeBtn, studioTitles, studioReminders);

    const scroll = el("div", { class: "hub-studio-scroll" });
    const hero = el("section", { class: "hub-studio-hero", "data-testid": "english-studio-hero" });
    const tabs = el("div", { class: "hub-studio-tabs", role: "tablist", "aria-label": "Разделы английского" });
    const body = el("div", { class: "hub-studio-body", "data-testid": "english-studio-panels" });
    scroll.append(hero, tabs, body);
    screen.append(topbar, scroll);

    /* Закрытие — единственный путь: возврат фокуса, снятие слушателей, чистка истории. */
    let studioClosed = false;
    let srsChangeHandler = null;
    const onStudioKey = event => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      closeStudio();
    };
    const onStudioBack = () => { closeStudio(); };
    const closeStudio = () => {
      if (studioClosed) return;
      studioClosed = true;
      if (backdrop) { backdrop.hidden = wasHubHiddenForStudio; backdrop.inert = false; }
      document.removeEventListener("keydown", onStudioKey, true);
      window.removeEventListener("popstate", onStudioBack);
      if (srsChangeHandler) document.removeEventListener("ear:srschange", srsChangeHandler);
      try { screen.remove(); } catch { /* уже удалён */ }
      if (history.state && history.state.hubStudio) {
        try { history.back(); } catch { /* история недоступна */ }
      }
      try { previouslyFocused?.focus?.({ preventScroll: true }); } catch { /* фокус не критичен */ }
    };
    document.addEventListener("keydown", onStudioKey, true);
    window.addEventListener("popstate", onStudioBack);
    try { history.pushState({ hubStudio: true }, ""); } catch { /* история недоступна */ }

    /* Один снимок данных на герой и на «План дня» — цифры не расходятся. */
    const studioSnapshot = () => {
      const api = app?.srs;
      let pipeline = null;
      let intake = null;
      let guard = null;
      let known = 0;
      try { if (api && typeof api.dailyPipeline === "function") pipeline = api.dailyPipeline(); } catch { pipeline = null; }
      try { if (api && typeof api.dailyIntake === "function") intake = api.dailyIntake(); } catch { intake = null; }
      try { if (api && typeof api.getLoadGuard === "function") guard = api.getLoadGuard(); } catch { guard = null; }
      try { known = typeof api?.ensureKnownBase === "function" ? api.ensureKnownBase() : readKnownWords().lemmas.length; } catch { known = 0; }
      const cards = Array.isArray(api?.cards) ? api.cards : [];
      const now = Date.now();
      const due = cards.filter(card => card?.status !== "known" && card?.status !== "queued" && Number(card?.due_at) <= now).length;
      const active = Math.max(0, Number(pipeline?.activeWordsCount) || 0);
      const rawAccuracy = guard ? guard.passRate7d : null;
      const accuracy = rawAccuracy === null || rawAccuracy === undefined || !Number.isFinite(Number(rawAccuracy))
        ? null : Math.round(Number(rawAccuracy) * 100);
      return { api, pipeline, intake, guard, known, due, active, accuracy, addedToday: englishActiveToday() };
    };
    const paintHero = () => {
      const snap = studioSnapshot();
      const activeShown = Math.min(10, Math.max(0, snap.active));
      const pct = Math.round((activeShown / 10) * 100);
      const intakeText = Math.max(0, Number(snap.intake?.textCount) || 0);
      const intakeBook = Math.max(0, Number(snap.intake?.bookCount) || 0);
      const bar = el("div", {
        class: "hub-studio-progress", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "10",
        "aria-valuenow": String(activeShown), "aria-label": "Слов в активе"
      }, el("span", { class: "hub-studio-progress-fill", style: `width:${pct}%` }));
      const kpi = (label, value, testId) => el("div", { class: "hub-studio-kpi", "data-testid": testId },
        el("span", { class: "hub-studio-kpi-value", text: value }),
        el("span", { class: "hub-studio-kpi-label", text: label })
      );
      const active = snap.active;
      const nodes = [
        el("p", { class: "hub-studio-eyebrow", text: "Студия дня" }),
        el("h3", {
          class: "hub-studio-hero-title", "data-testid": "daily-pipeline-progress",
          text: `План дня · ${active} / 10 слов в активе`
        }),
        bar,
        el("div", { class: "hub-studio-kpis" },
          kpi("К повтору", String(snap.due), "english-studio-kpi-due"),
          kpi("Точность 7д", snap.accuracy === null ? "—" : snap.accuracy + "%", "english-studio-kpi-accuracy"),
          kpi("База слов", String(snap.known), "english-studio-kpi-base")
        ),
        el("p", {
          class: "hub-studio-intake", "data-testid": "daily-intake-split",
          text: `Тексты: ${intakeText} · до 5 слов с текста · Книги: ${intakeBook} / 5`
        }),
        el("p", {
          class: "hub-studio-active-line", "data-testid": "english-studio-active",
          text: `Сегодня добавлено: ${snap.addedToday} слов · цель 10 в активе`
        })
      ];
      const ctaLabel = snap.due > 0
        ? `Повторить ${snap.due} ${pluralRu(snap.due, ["слово", "слова", "слов"])}`
        : snap.active < 10 ? "Добавить слова дня" : "Открыть Слова (SRS)";
      const cta = el("button", {
        type: "button", class: "hub-studio-primary", "data-testid": "english-studio-cta-primary", text: ctaLabel
      });
      cta.addEventListener("click", () => {
        if (snap.due > 0 || snap.active >= 10) { openSrsView(); return; }
        withFunnel("openVocabFunnel")();
      });
      nodes.push(cta);
      /* v5.73 (TASK 2): предохранитель нагрузки — компактно, прямо в герое. */
      if (snap.guard && snap.guard.pausedNew) {
        const box = el("section", { class: "hub-load-guard", "data-testid": "srs-load-guard" });
        box.append(
          el("strong", { class: "hub-load-guard-title", text: "Сейчас лучше без новых слов" }),
          el("p", {
            class: "hub-load-guard-text",
            text: snap.guard.reason === "due_backlog"
              ? `Сегодня много повторений (${snap.guard.dueCount}). Сначала разберём их — новые слова подождут.`
              : "Последняя неделя была трудной. Сначала закрепим знакомое — новые слова подождут."
          }),
          el("p", {
            class: "hub-load-guard-stats", "data-testid": "srs-load-guard-stats",
            text: `Повторений сегодня: ${snap.guard.dueCount} · Точность 7д: ${snap.guard.passRate7d === null ? "—" : Math.round(Number(snap.guard.passRate7d) * 100) + "%"}`
          })
        );
        const override = el("button", { type: "button", class: "hub-studio-pill", "data-testid": "srs-load-guard-override", text: "Всё равно добавить" });
        override.addEventListener("click", () => box.remove());
        box.append(override);
        nodes.push(box);
      }
      hero.replaceChildren(...nodes);
    };


    const openSrsView = () => {
      closeStudio();
      closeHub();
      try { app?.navigate?.("srs"); } catch { /* Ридер останется доступен из нижнего меню */ }
    };
    const withFunnel = call => () => {
      const api = app?.srs;
      if (api && typeof api[call] === "function") { api[call](); return; }
      notify("Слова ещё загружаются — попробуйте через секунду.");
    };
    const button = (text, testId, onClick) => {
      const b = el("button", { type: "button", class: "hub-studio-cta", "data-testid": testId, text });
      b.addEventListener("click", onClick);
      return b;
    };

    const panels = {
      plan: () => {
        const panel = el("section", { class: "hub-studio-panel", "data-testid": "english-studio-plan" });
        const api = app?.srs;
        let pipeline = null;
        try { if (api && typeof api.dailyPipeline === "function") pipeline = api.dailyPipeline(); } catch { pipeline = null; }
        const fallbackSteps = [
          { id: "selected", order: 1, title: "Шаг 1 · Отбор 10 слов", subtitle: "Воронка текста или свайп B2–C1: сегодняшние десять слов.", progressLabel: "0 / 10", done: false },
          { id: "spoken", order: 2, title: "Шаг 2 · Звук вслух", subtitle: "Слушаем и произносим каждое слово вслух.", progressLabel: "0 / 10", done: false },
          { id: "recalled", order: 3, title: "Шаг 3 · Слово по смыслу", subtitle: "Значение на виду, слово спрятано — вспоминаем по памяти.", progressLabel: "0 / 10", done: false },
          { id: "activated", order: 4, title: "Шаг 4 · Свои предложения", subtitle: "2–4 своих предложения с сегодняшними словами.", progressLabel: "0 / 10", done: false }
        ];
        const steps = Array.isArray(pipeline?.steps) && pipeline.steps.length ? pipeline.steps : fallbackSteps;
        const active = Number(pipeline?.activeWordsCount) || 0;
        /* v5.94 (8): прогресс, нормы пополнения и предохранитель нагрузки живут
           в герой-карточке студии — панель начинается сразу с шагов конвейера. */
        /* v5.73 (TASK 3): воскресный кумулятивный квиз — 60 секунд речи. */
        let quiz = null;
        try { if (api && typeof api.sundayQuiz === "function") quiz = api.sundayQuiz(); } catch { quiz = null; }
        const sunday = el("section", { class: "hub-sunday-quiz", "data-testid": "sunday-cumulative-quiz" });
        const quizWords = Array.isArray(quiz?.words) ? quiz.words : [];
        sunday.append(
          el("h4", { class: "hub-sunday-title", text: "Воскресный кумулятивный квиз" }),
          el("p", { class: "hub-muted", text: quiz?.prompt || "Расскажите короткую историю, используя слова недели." }),
          el("p", {
            class: "hub-muted hub-sunday-words",
            text: quizWords.length ? `Слова: ${quizWords.map(item => item.word).join(" · ")}` : "Сначала добавьте слова на этой неделе — квиз соберётся сам."
          })
        );
        if (quizWords.length) {
          const answer = el("textarea", { class: "hub-sunday-input", rows: "3", "data-testid": "sunday-quiz-answer", "aria-label": "Ваша история со словами недели", placeholder: "Напишите 2–3 предложения со словами выше…" });
          const check = el("button", { type: "button", class: "hub-studio-cta", "data-testid": "sunday-quiz-check", text: "Проверить историю" });
          const result = el("p", { class: "hub-muted", "data-testid": "sunday-quiz-result", "aria-live": "polite" });
          /* v5.78: черновик и разбор переживают перерисовку по ear:srschange. */
          answer.addEventListener("input", () => { sunday.dataset.sticky = "true"; });
          check.addEventListener("click", async () => {
            const text = String(answer.value || "").toLowerCase();
            if (!text.trim()) { result.textContent = "Сначала напишите короткую историю."; return; }
            sunday.dataset.sticky = "true";
            const lemmaOf = item => String(item.lemma || item.word || "").toLowerCase();
            let hits = [];
            try { hits = typeof api?.findWordsInText === "function" ? api.findWordsInText(text, quizWords.map(lemmaOf)) : []; } catch (error) { console.warn("sunday quiz:", error); }
            const hitSet = new Set(hits.map(word => String(word).toLowerCase()));
            const used = quizWords.filter(item => hitSet.has(lemmaOf(item)));
            if (!used.length) { result.textContent = "Пока ни одно слово недели не встретилось — попробуйте вписать хотя бы одно."; return; }
            check.disabled = true;
            let updated = 0;
            for (const item of used) {
              const card = (Array.isArray(api?.cards) ? api.cards : []).find(entry => String(entry?.lemma || "").toLowerCase() === String(item.lemma || item.word || "").toLowerCase());
              if (!card?.key) continue;
              try { await api.rate(card.key, "good", { mode: "active" }); updated += 1; } catch { /* карточка могла измениться */ }
            }
            check.disabled = false;
            result.textContent = updated
              ? `Использовано ${used.length} из ${quizWords.length} · ${updated} ${pluralRu(updated, ["слово ушло", "слова ушли", "слов ушли"])} в FSRS-6.`
              : "Слова найдены, но карточки уже обновились — попробуйте ещё раз.";
          });
          sunday.append(answer, check, result);
        }
        if (!quiz || !quiz.isSunday) sunday.hidden = true;
        panel.append(sunday);
        const openStep = step => {
          const number = Number(step?.order) || 1;
          if (api && typeof api.openPipelineStep === "function") { api.openPipelineStep(number); return; }
          if (number <= 1) { withFunnel("openVocabFunnel")(); return; }
          notify("Слова ещё загружаются — попробуйте через секунду.");
        };
        const stepList = el("div", { class: "hub-studio-steps" });
        steps.forEach((step, index) => {
          const number = Number(step.order) || index + 1;
          const card = el("button", { type: "button", class: "hub-studio-step", "data-testid": "daily-step-" + number });
          card.dataset.done = step.done ? "true" : "false";
          card.append(
            el("strong", { class: "hub-studio-step-title", text: String(step.title || "") }),
            el("small", { class: "hub-studio-step-sub", text: String(step.subtitle || "") }),
            el("span", { class: "hub-studio-step-progress", text: (step.done ? "✓ " : "") + String(step.progressLabel || "") })
          );
          if (step.id === "activated" && active > 0) card.append(el("span", { class: "hub-studio-step-badge", text: "В активе" }));
          card.addEventListener("click", () => openStep(step));
          stepList.append(card);
        });
        panel.append(stepList);
        const quick = el("div", { class: "hub-studio-quick" });
        quick.append(
          button("Повторить SRS сейчас", "english-studio-review", openSrsView),
          button("Active Recall · 3 мин", "english-studio-recall", () => {
            if (api && typeof api.openActiveRecall === "function") { api.openActiveRecall(); return; }
            openSrsView();
          })
        );
        quick.append(button("Напоминания об английском", "english-studio-reminders-shortcut", () => {
          closeStudio();
          openHubSettings("hub-sec-reminders");
        }));
        panel.append(quick);
        const extras = el("section", { class: "hub-studio-extras", "data-testid": "english-free-extras" });
        extras.append(el("p", { class: "hub-muted hub-studio-extras-label", text: "Дополнительно по настроению" }));
        const strip = el("div", { class: "hub-studio-pills" });
        const pill = (label, testId, onClick) => {
          const b = el("button", { type: "button", class: "hub-studio-pill", "data-testid": testId, text: label });
          b.addEventListener("click", onClick);
          return b;
        };
        strip.append(
          pill("Speaking 4/3/2", "english-speaking-432", () => {
            closeStudio();
            const lab = app?.ielts;
            if (lab && typeof lab.openSpeaking432 === "function") { lab.openSpeaking432("quick"); return; }
            void import("./ielts.js").then(mod => {
              const api = typeof mod.installIelts === "function" ? mod.installIelts(app) : null;
              if (api && typeof api.openSpeaking432 === "function") api.openSpeaking432("quick");
              else notify("Speaking 4/3/2 ещё загружается.");
            }).catch(() => notify("Speaking 4/3/2 недоступен офлайн."));
          }),
          pill("Listening Decoding", "english-listening-decode", () => {
            closeStudio();
            const lab = app?.ielts;
            if (lab && typeof lab.openDecodingDrill === "function") { lab.openDecodingDrill(); return; }
            void import("./ielts.js").then(mod => {
              const api = typeof mod.installIelts === "function" ? mod.installIelts(app) : null;
              if (api && typeof api.openDecodingDrill === "function") api.openDecodingDrill();
              else notify("Listening Decoding ещё загружается.");
            }).catch(() => notify("Listening Decoding недоступен офлайн."));
          }),
          pill("Банк ошибок", "open-error-ledger", () => {
            closeStudio();
            const lab = app?.ielts;
            if (lab && typeof lab.openErrorLedger === "function") { lab.openErrorLedger(); return; }
            void import("./ielts.js").then(mod => {
              const api = typeof mod.installIelts === "function" ? mod.installIelts(app) : null;
              if (api && typeof api.openErrorLedger === "function") api.openErrorLedger();
              else notify("Банк ошибок ещё загружается.");
            }).catch(() => notify("Банк ошибок недоступен офлайн."));
          }),
          pill("Произношение", "english-studio-pron", () => {
            closeStudio();
            void openModule("pronunciation");
          }),
          pill("Воскресный квиз", "english-free-sunday", () => {
            const quizBox = panel.querySelector('[data-testid="sunday-cumulative-quiz"]') || sunday;
            quizBox.hidden = false;
            quizBox.classList.add("is-open");
            try { quizBox.scrollIntoView({ block: "nearest" }); } catch { /* прокрутка не критична */ }
          }),
          pill("Книги EN", "english-free-books", () => {
            closeStudio();
            enterModuleLifecycle("reader_en");
            closeHub();
          })
        );
        extras.append(strip);
        panel.append(extras);
        return panel;
      },
      funnel: () => {
        const panel = el("section", { class: "hub-studio-panel", "data-testid": "english-studio-funnel" });
        let known = 0;
        try {
          known = typeof app?.srs?.ensureKnownBase === "function" ? app.srs.ensureKnownBase() : readKnownWords().lemmas.length;
        } catch (error) { console.warn("known base:", error); }
        panel.append(
          el("strong", { class: "hub-studio-metric", text: known > 0 ? `База известных: ${known} ${pluralRu(known, ["слово", "слова", "слов"])}` : "База A1–B1 подключится при первом разборе текста" }),
          el("p", { class: "hub-muted", text: "Вставьте любой английский текст: знакомое отсекаем, незнакомое свайпаем, до 5 слов с текста уходят в изучение." }),
          button("Открыть воронку текста", "english-studio-funnel-open", withFunnel("openVocabFunnel")),
          button("Свайп из словаря (B2–C1)", "english-studio-tinder", withFunnel("openWordTinder"))
        );
        return panel;
      },
      srs: () => {
        const panel = el("section", { class: "hub-studio-panel", "data-testid": "english-studio-srs" });
        const cards = Array.isArray(app?.srs?.cards) ? app.srs.cards : [];
        const now = Date.now();
        const due = cards.filter(card => card?.status !== "known" && card?.status !== "queued" && Number(card?.due_at) <= now).length;
        panel.append(
          el("strong", { class: "hub-studio-metric", text: `Слова: ${cards.length} · к повторению: ${due}` }),
          el("p", { class: "hub-muted", text: "Колоды, повторы и свайп слов живут в одном месте — «Слова»." }),
          button("Открыть Слова (SRS)", "english-studio-srs-open", openSrsView),
          button("Свайп слов · Знаю / Учить", "english-studio-word-tinder", withFunnel("openWordTinder"))
        );
        return panel;
      },
      ielts: () => {
        const panel = el("section", { class: "hub-studio-panel", "data-testid": "english-studio-ielts" });
        let status = "Подготовьте пакет для офлайн-тренировки";
        try {
          const snap = app?.ielts?.statusSnapshot?.();
          if (snap && Number(snap.total) > 0) status = `Готово офлайн: ${snap.total} заданий`;
        } catch { /* статус необязателен */ }
        panel.append(
          el("strong", { class: "hub-studio-metric", text: "IELTS Lab" }),
          el("p", { class: "hub-muted hub-studio-ielts-status", "data-testid": "english-studio-ielts-status", text: status }),
          button("Открыть IELTS Lab", "english-studio-ielts-open", openIeltsLab)
        );
        return panel;
      }
    };

    const tabDefs = [["plan", "План дня"], ["funnel", "Воронка и свайп"], ["srs", "Словарь SRS"], ["ielts", "IELTS Lab"]];
    const tabButtons = new Map();
    let currentTab = "plan";
    const showTab = name => {
      currentTab = name;
      for (const [key, tabButton] of tabButtons) {
        const active = key === name;
        tabButton.dataset.active = active ? "true" : "false";
        tabButton.setAttribute("aria-selected", active ? "true" : "false");
      }
      body.replaceChildren(panels[name]());
    };
    for (const [key, label] of tabDefs) {
      const tab = el("button", { type: "button", class: "hub-studio-tab", role: "tab", "data-testid": "english-studio-tab-" + key, text: label });
      tab.dataset.tab = key;
      tab.addEventListener("click", () => showTab(key));
      tabButtons.set(key, tab);
      tabs.append(tab);
    }
    const onSrsChange = () => {
      try {
        if (!screen.isConnected) return;
        paintHero();
        if (currentTab !== "plan") return;
        const keep = body.querySelector('[data-testid="sunday-cumulative-quiz"][data-sticky="true"]');
        const next = panels.plan();
        if (keep) next.querySelector('[data-testid="sunday-cumulative-quiz"]')?.replaceWith(keep);
        body.replaceChildren(next);
      } catch (error) { console.warn("english studio refresh:", error); }
    };
    srsChangeHandler = onSrsChange;
    document.addEventListener("ear:srschange", onSrsChange);
    studioReminders.addEventListener("click", () => {
      closeStudio();
      openHubSettings("hub-sec-reminders");
    });
    homeBtn.addEventListener("click", () => { closeStudio(); });
    showTab("plan");
    paintHero();
    document.body.append(screen);
    calmFocus(screen);
  }

  /* v5.0: одна тема на все модули, пока пользователь не включит «свою тему». */
  function unifiedThemes() {
    try { return app?.settings?.unifiedTheme !== false; } catch { return true; }
  }
  /* Применить тему к тому, что сейчас на экране: модуль, Хаб или сама Книга EN. */
  function applyCurrent() {
    if (state.moduleId || state.open) applyTheme(state.moduleId || "hub");
    else applyReaderAppearance();
  }
  /* Внешний вид Книги EN: при единой теме — тема и режим Хаба, иначе своя тема читалки и режим reader_en. */
  function readerAppearance() {
    if (unifiedOn()) return { theme: getModuleTheme(state.themes, "hub"), mode: getModuleMode(state.modes, "hub") };
    return { theme: state.readerTheme, mode: getModuleMode(state.modes, "reader_en") };
  }
  function applyReaderAppearance() {
    const look = readerAppearance();
    const root = document.documentElement;
    root.dataset.module = "reader_en";
    root.dataset.theme = look.theme;
    root.dataset.mode = look.mode;
    root.style.colorScheme = look.mode;
    syncThemeMetaColor(themeMetaColor(look.theme, look.mode));
  }
  function setThemeEverywhere(themeId) {
    /* v5.85 (P1-13): applyCurrent шлёт settingschange, и без защиты тема
       применялась повторно изнутри самой себя. */
    if (state.applyingTheme) return state.themes;
    state.applyingTheme = true;
    try {
      const targets = ["hub", ...MODULE_IDS];
      let next = state.themes;
      for (const id of targets) next = setModuleTheme(next, id, themeId);
      state.themes = next;
      persistThemes();
      applyCurrent();
    } finally { state.applyingTheme = false; }
    return state.themes;
  }
  function setModeEverywhere(mode) {
    const targets = ["hub", ...MODULE_IDS];
    let next = state.modes;
    for (const id of targets) next = setModuleMode(next, id, mode);
    state.modes = next;
    persistModes();
    applyCurrent();
    return state.modes;
  }

  /* v5.34: после записи из Quick Capture «Пульс дня» пересобирается на месте. */
  function refreshPulseCard() {
    if (!pulseNode || !pulseNode.isConnected) return;
    const next = buildPulseCard();
    if (next) pulseNode.replaceWith(next);
    else pulseNode.remove();
    pulseNode = next || null;
  }

  function refreshHubHeaderDate() {
    const greeting = backdrop.querySelector('[data-testid="hub-greeting-time"]');
    const date = backdrop.querySelector('[data-testid="hub-greeting-date"]');
    if (greeting) greeting.textContent = hubGreetingPart(new Date());
    if (date) date.textContent = hubShortDateDisplay();
  }

  /* v5.36: тихая полоса Сейфа — только дата и число, без названий и заметок. */
  function readVaultHintsForHub() {
    try {
      const rows = JSON.parse(localStorage.getItem(VAULT_EXPIRY_HINTS_LS) || "[]");
      return Array.isArray(rows) ? rows : [];
    } catch { return []; }
  }
  function readVaultSnoozeForHub() {
    try { return String(localStorage.getItem(VAULT_EXPIRY_SNOOZE_LS) || ""); } catch { return ""; }
  }
  function quietModeOn() {
    try { return localStorage.getItem("hub_quiet_mode_v1") === "1"; } catch { return false; }
  }
  function syncVaultBadge(reminder) {
    /* v5.41: единственный владелец app badge — app.js; Хаб только сообщает желаемое число. */
    if (typeof document === "undefined") return;
    try {
      const count = reminder?.show ? Math.max(0, Number(reminder.dueCount) || 0) : 0;
      document.dispatchEvent(new CustomEvent("ear:badgehint", { detail: { source: "vault", count } }));
    } catch { /* событие бейджа не критично */ }
  }
  async function maybeShowVaultNotification(reminder, todayISO) {
    if (!reminder?.show || quietModeOn()) return;
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    try {
      if (localStorage.getItem(VAULT_NOTIF_DATE_LS) === todayISO) return;
      localStorage.setItem(VAULT_NOTIF_DATE_LS, todayISO);
    } catch { return; }
    const title = "MONOLITH · Сейф";
    const options = {
      body: reminder.text + ". Нажмите, чтобы открыть Сейф.",
      icon: "./icons/icon-192.png",
      badge: "./icons/icon-192.png",
      tag: "monolith-vault-expiry",
      silent: false,
      vibrate: [200, 100, 200],
      renotify: true,
      data: { kind: "vault", url: "./?module=vault&tab=docs" }
    };
    const registration = await readyServiceWorkerRegistration();
    if (registration?.showNotification) {
      try { await registration.showNotification(title, options); } catch { /* уведомление не критично */ }
    }
  }
  function syncVaultBadgeAndNotification(reminder, todayISO) {
    syncVaultBadge(reminder);
    if (reminder?.show) void maybeShowVaultNotification(reminder, todayISO);
  }
  function buildVaultBanner() {
    const host = el("section", { class: "hub-vault-banner", "data-testid": "hub-vault-banner", hidden: true });
    const today = localDayKeyFor();
    const reminder = evaluateHubVaultReminder({
      hints: readVaultHintsForHub(),
      todayISO: today,
      snoozeUntil: readVaultSnoozeForHub()
    });
    syncVaultBadgeAndNotification(reminder, today);
    if (!reminder.show) return host;
    host.hidden = false;
    const card = el("div", { class: "hub-vault-card" });
    const open = el("button", { type: "button", class: "hub-vault-main", "data-testid": "hub-vault-open" });
    const iconHost = el("span", { class: "hub-vault-icon", "aria-hidden": "true" });
    const icon = createUiIcon("vault", 18);
    if (icon) iconHost.append(icon);
    open.append(
      iconHost,
      el("span", { class: "hub-vault-text", text: reminder.text }),
      el("span", { class: "hub-vault-arrow", "aria-hidden": "true", text: "›" })
    );
    open.addEventListener("click", () => { void openModule("vault", { tab: "docs" }); });
    const snooze = el("button", { type: "button", class: "hub-vault-snooze", "data-testid": "hub-vault-snooze", text: "Отложить (3 дн.)" });
    snooze.addEventListener("click", () => {
      const until = hubShiftIsoDays(today, VAULT_SNOOZE_DAYS);
      try { localStorage.setItem(VAULT_EXPIRY_SNOOZE_LS, until); } catch { /* хранилище недоступно */ }
      host.hidden = true;
      host.replaceChildren();
      try { navigator.clearAppBadge?.().catch(() => {}); } catch { /* бейдж не критичен */ }
    });
    card.append(open, snooze);
    host.append(card);
    return host;
  }
  function refreshVaultBanner() {
    const next = buildVaultBanner();
    if (vaultBannerNode?.isConnected) {
      vaultBannerNode.replaceWith(next);
      vaultBannerNode = next;
    }
  }

  function weatherTempText(value) {
    if (value == null || !Number.isFinite(Number(value))) return "—";
    const rounded = Math.round(Number(value));
    if (rounded === 0) return "0°";
    return (rounded > 0 ? "+" : "−") + Math.abs(rounded) + "°";
  }
  function weatherNumberText(value, digits = 0) {
    if (value == null || !Number.isFinite(Number(value))) return "—";
    return Number(value).toFixed(digits).replace(".", ",");
  }
  function weatherIconFor(key) {
    if (key === "partly-cloudy") return "weather-partly";
    return "weather-" + String(key || "cloud");
  }
  function weatherCityRegion(city) {
    const source = city || weatherCity;
    const parts = [];
    for (const value of [source?.admin1, source?.country]) {
      const text = String(value || "").trim();
      if (!text || text === source?.name || parts.includes(text)) continue;
      parts.push(text);
    }
    return parts.join(", ");
  }
  function weatherDayTitle(day, index) {
    if (index === 0) return "Сегодня";
    const parsed = new Date(`${day?.date || ""}T12:00:00`);
    if (!Number.isFinite(parsed.getTime())) return "День " + (index + 1);
    try { return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short" }).format(parsed); }
    catch { return "День " + (index + 1); }
  }
  function weatherTimeText(stamp) {
    const date = new Date(Number(stamp) || Date.now());
    if (!Number.isFinite(date.getTime())) return "";
    try { return date.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }); }
    catch { return ""; }
  }

  function paintWeatherPill() {
    if (!weatherPillNode) return;
    const current = weatherConsensus?.current;
    const cityName = weatherCity?.name || DEFAULT_WEATHER_CITY.name;
    weatherPillNode.setAttribute("aria-label", "Погода: " + cityName);
    const icon = createUiIcon(weatherIconFor(current?.weather?.icon), 16);
    const city = el("span", { class: "hub-weather-pill-city", text: cityName });
    const dot = el("span", { class: "hub-weather-pill-dot", "aria-hidden": "true", text: "·" });
    const temp = el("span", { class: "hub-weather-pill-temp", text: current ? weatherTempText(current.temperature) : "—" });
    if (icon) icon.setAttribute("aria-hidden", "true");
    weatherPillNode.replaceChildren(...[icon, city, dot, temp].filter(Boolean));
    weatherPillNode.title = current
      ? `${current.weather?.label || "Погода"} · ${weatherTempText(current.temperature)} · ${cityName}`
      : "Погода · " + cityName;
  }

  function buildWeatherPill() {
    const pill = el("button", {
      type: "button", class: "hub-weather-pill", "data-testid": "hub-weather-pill",
      "aria-label": "Погода: " + weatherCity.name, "aria-haspopup": "dialog"
    });
    weatherPillNode = pill;
    paintWeatherPill();
    pill.addEventListener("click", () => openWeatherDialog());
    return pill;
  }

  function ensureWeatherDialog() {
    if (weatherDialog) return weatherDialog;
    weatherDialog = el("dialog", {
      class: "hub-weather-dialog", "data-testid": "hub-weather-dialog",
      "aria-label": "Погода и прогноз четырёх моделей"
    });
    weatherTitle = el("h2", { class: "hub-weather-title", text: weatherCity.name });
    weatherRegion = el("p", { class: "hub-weather-region", text: weatherCityRegion(weatherCity) });
    weatherToggleBtn = el("button", {
      type: "button", class: "hub-weather-action", "data-testid": "weather-city-toggle",
      "aria-expanded": "false", "aria-controls": "hub-weather-city-drawer", text: "Сменить город"
    });
    weatherRefreshBtn = el("button", {
      type: "button", class: "hub-weather-action hub-weather-refresh",
      "data-testid": "weather-refresh", "aria-label": "Обновить прогноз"
    });
    const refreshIcon = createUiIcon("refresh", 17);
    if (refreshIcon) weatherRefreshBtn.append(refreshIcon);
    weatherRefreshBtn.append(el("span", { text: "Обновить" }));
    const closeBtn = el("button", {
      type: "button", class: "hub-weather-close", "data-testid": "weather-close",
      "aria-label": "Закрыть прогноз", text: "×"
    });
    const headMain = el("div", { class: "hub-weather-head-main" },
      el("div", { class: "hub-weather-heading" }, weatherTitle, weatherRegion),
      el("div", { class: "hub-weather-head-actions" }, weatherToggleBtn, weatherRefreshBtn, closeBtn)
    );
    const head = el("div", { class: "hub-weather-head" }, headMain);

    weatherCityInput = el("input", {
      type: "search", class: "hub-weather-city-input", id: "hub-weather-city-input",
      "data-testid": "weather-city-input", placeholder: "Найти город (напр. Вена, Рим, Токио)…",
      autocomplete: "off", spellcheck: "false", "aria-label": "Поиск города"
    });
    weatherCityResults = el("div", {
      class: "hub-weather-city-results", "data-testid": "weather-city-results",
      role: "list", "aria-live": "polite"
    });
    weatherCityMessage = el("p", { class: "hub-weather-city-message", text: "Введите минимум два символа." });
    const resetCity = el("button", {
      type: "button", class: "hub-weather-city-reset", "data-testid": "weather-city-reset",
      text: "Вернуть Белград"
    });
    weatherCityDrawer = el("div", {
      class: "hub-weather-city-drawer", id: "hub-weather-city-drawer",
      "data-testid": "weather-city-drawer", hidden: true
    }, weatherCityInput, weatherCityMessage, weatherCityResults, resetCity);
    weatherBody = el("div", { class: "hub-weather-body", "data-testid": "weather-body" });
    weatherDialog.append(head, weatherCityDrawer, weatherBody);

    weatherDialog.addEventListener("click", event => {
      if (event.target === weatherDialog) closeWeatherDialog();
    });
    weatherDialog.addEventListener("cancel", event => {
      event.preventDefault();
      closeWeatherDialog();
    });
    closeBtn.addEventListener("click", () => closeWeatherDialog());
    weatherToggleBtn.addEventListener("click", () => setWeatherCityDrawer(weatherCityDrawer.hidden));
    weatherRefreshBtn.addEventListener("click", () => { void refreshWeather(true); });
    resetCity.addEventListener("click", () => selectWeatherCity(DEFAULT_WEATHER_CITY));
    weatherCityInput.addEventListener("input", () => {
      const query = weatherCityInput.value.trim();
      if (weatherCityTimer) clearTimeout(weatherCityTimer);
      weatherCityTimer = 0;
      weatherCityAbort?.abort();
      if (query.length < 2) {
        weatherCitySeq += 1;
        weatherCityResults.replaceChildren();
        weatherCityMessage.textContent = "Введите минимум два символа.";
        return;
      }
      weatherCityMessage.textContent = "Ищем город…";
      weatherCityTimer = setTimeout(() => { void runWeatherCitySearch(query); }, 280);
    });
    document.body.append(weatherDialog);
    return weatherDialog;
  }

  function setWeatherCityDrawer(open) {
    if (!weatherCityDrawer || !weatherToggleBtn) return;
    weatherCityDrawer.hidden = !open;
    weatherToggleBtn.setAttribute("aria-expanded", String(open));
    weatherToggleBtn.textContent = open ? "Скрыть поиск" : "Сменить город";
    if (open) {
      weatherCityMessage.textContent = "Введите минимум два символа.";
      weatherCityResults.replaceChildren();
      try { weatherCityInput.focus({ preventScroll: true }); } catch { /* фокус не критичен */ }
    }
  }

  async function runWeatherCitySearch(query) {
    const seq = ++weatherCitySeq;
    weatherCityAbort?.abort();
    const controller = new AbortController();
    weatherCityAbort = controller;
    try {
      const cities = await searchWeatherCities(query, { signal: controller.signal });
      if (seq !== weatherCitySeq) return;
      weatherCityResults.replaceChildren();
      if (!cities.length) {
        weatherCityMessage.textContent = "Город не найден. Попробуйте другое название.";
        return;
      }
      weatherCityMessage.textContent = "";
      for (const city of cities) {
        const region = weatherCityRegion(city);
        const button = el("button", {
          type: "button", class: "hub-weather-city-result",
          "data-testid": "weather-city-result", role: "listitem",
          "aria-label": [city.name, region].filter(Boolean).join(", ")
        },
          el("span", { class: "hub-weather-city-name", text: city.name }),
          el("span", { class: "hub-weather-city-region", text: region || "Город" })
        );
        button.addEventListener("click", () => selectWeatherCity(city));
        weatherCityResults.append(button);
      }
    } catch (error) {
      if (error?.name === "AbortError" || seq !== weatherCitySeq) return;
      weatherCityMessage.textContent = "Не удалось найти город. Проверьте соединение.";
    }
  }

  function selectWeatherCity(city) {
    const safe = normalizeWeatherCity(city);
    if (!safe) return;
    weatherCity = safe;
    writeWeatherCityPreference(safe);
    const cached = readWeatherCache(safe);
    weatherConsensus = cached?.payload ? buildWeatherConsensus(cached.payload) : null;
    weatherSavedAt = Number(cached?.savedAt) || 0;
    weatherFromCache = Boolean(cached);
    weatherStale = cached ? Boolean(cached.stale) : true;
    weatherError = "";
    weatherHorizon = 7;
    weatherExpandedDay = 0;
    setWeatherCityDrawer(false);
    if (weatherTitle) weatherTitle.textContent = safe.name;
    if (weatherRegion) weatherRegion.textContent = weatherCityRegion(safe);
    paintWeatherPill();
    renderWeatherSheet();
    void refreshWeather(true);
  }

  async function refreshWeather(manual = false) {
    if (weatherLoading) weatherFetchAbort?.abort();
    const seq = ++weatherSeq;
    weatherFetchAbort?.abort();
    const controller = new AbortController();
    weatherFetchAbort = controller;
    weatherLoading = true;
    weatherError = "";
    renderWeatherSheet();
    try {
      const payload = await fetchWeatherForecast(weatherCity, { signal: controller.signal });
      if (seq !== weatherSeq) return;
      weatherConsensus = buildWeatherConsensus(payload);
      weatherSavedAt = Number(payload?.fetchedAt) || Date.now();
      weatherFromCache = false;
      weatherStale = false;
      writeWeatherCache(weatherCity, payload);
      paintWeatherPill();
    } catch (error) {
      if (error?.name === "AbortError" || seq !== weatherSeq) return;
      weatherError = navigator.onLine === false
        ? "Нет соединения. Показан сохранённый прогноз."
        : "Не удалось обновить прогноз. Попробуйте ещё раз.";
      if (manual && !weatherConsensus) notify(weatherError);
    } finally {
      if (seq === weatherSeq) {
        weatherLoading = false;
        renderWeatherSheet();
      }
    }
  }

  function openWeatherDialog() {
    ensureWeatherDialog();
    if (weatherTitle) weatherTitle.textContent = weatherCity.name;
    if (weatherRegion) weatherRegion.textContent = weatherCityRegion(weatherCity);
    setWeatherCityDrawer(false);
    if (!weatherDialog.open) { weatherDialog.showModal(); calmFocus(weatherDialog); }
    renderWeatherSheet();
    paintWeatherPill();
    if (!weatherConsensus || weatherStale) void refreshWeather(false);
  }

  function closeWeatherDialog() {
    if (!weatherDialog) return;
    if (weatherCityTimer) clearTimeout(weatherCityTimer);
    weatherCityTimer = 0;
    weatherCityAbort?.abort();
    if (weatherDialog.open) weatherDialog.close();
  }

  function renderWeatherSheet() {
    if (!weatherBody || !weatherDialog?.open) return;
    if (weatherRefreshBtn) {
      weatherRefreshBtn.disabled = weatherLoading;
      weatherRefreshBtn.setAttribute("aria-busy", String(weatherLoading));
    }
    const nodes = [];
    if (!weatherConsensus) {
      nodes.push(el("section", { class: "hub-weather-empty" },
        el("p", { class: "hub-weather-empty-title", text: weatherLoading ? "Собираем прогноз четырёх моделей…" : "Прогноз пока недоступен" }),
        el("p", { class: "hub-weather-muted", text: weatherError || "Open-Meteo ответит при первом подключении." })
      ));
      if (weatherError && !weatherLoading) {
        const retry = el("button", { type: "button", class: "hub-weather-retry", text: "Попробовать снова" });
        retry.addEventListener("click", () => { void refreshWeather(true); });
        nodes.push(retry);
      }
      weatherBody.replaceChildren(...nodes);
      return;
    }
    const current = weatherConsensus.current;
    const days = Array.isArray(weatherConsensus.days) ? weatherConsensus.days : [];
    const today = days[0];
    const heroIcon = createUiIcon(weatherIconFor(current?.weather?.icon), 48);
    if (heroIcon) heroIcon.setAttribute("aria-hidden", "true");
    const consensusPill = today ? el("span", {
      class: "hub-weather-consensus is-" + today.status,
      "data-testid": "weather-consensus-pill", text: today.label
    }) : null;
    nodes.push(el("section", { class: "hub-weather-hero", "data-testid": "weather-current" },
      el("div", { class: "hub-weather-hero-top" },
        el("div", { class: "hub-weather-hero-icon" }, heroIcon),
        el("div", { class: "hub-weather-hero-temp" },
          el("p", { class: "hub-weather-temp", text: weatherTempText(current?.temperature) }),
          el("p", { class: "hub-weather-condition", text: current?.weather?.label || "Погода" })
        ),
        consensusPill
      ),
      el("div", { class: "hub-weather-facts" },
        el("span", { text: "Ощущается " + weatherTempText(current?.feelsLike) }),
        el("span", { text: "Ветер " + weatherNumberText(current?.windMs, 1) + " м/с" }),
        el("span", { text: "Влажность " + weatherNumberText(current?.humidity) + "%" }),
        el("span", { text: "Осадки " + weatherNumberText(current?.precipitation, 1) + " мм" })
      )
    ));

    if (weatherConsensus.hourly?.length) {
      const ribbon = el("div", { class: "hub-weather-hourly", "data-testid": "weather-hourly-ribbon", "aria-label": "Ближайшие 24 часа" });
      for (const hour of weatherConsensus.hourly) {
        const icon = createUiIcon(weatherIconFor(hour.weather?.icon), 20);
        if (icon) icon.setAttribute("aria-hidden", "true");
        ribbon.append(el("div", { class: "hub-weather-hour", "data-testid": "weather-hour" },
          el("span", { class: "hub-weather-hour-time", text: hour.label || "—" }),
          icon,
          el("span", { class: "hub-weather-hour-temp", text: weatherTempText(hour.temperature) }),
          el("span", { class: "hub-weather-hour-rain", text: weatherNumberText(hour.precipProb) + "%" })
        ));
      }
      nodes.push(ribbon);
    }

    const horizons = el("div", { class: "hub-weather-horizons", role: "group", "aria-label": "Горизонт прогноза" });
    for (const value of [3, 7, 14]) {
      const active = weatherHorizon === value;
      const button = el("button", {
        type: "button", class: "hub-weather-horizon" + (active ? " is-active" : ""),
        "data-testid": "weather-horizon-" + value, "aria-pressed": String(active),
        text: value + " " + pluralRu(value, ["день", "дня", "дней"])
      });
      button.addEventListener("click", () => {
        weatherHorizon = value;
        weatherExpandedDay = 0;
        renderWeatherSheet();
      });
      horizons.append(button);
    }
    nodes.push(horizons);

    const list = el("div", { class: "hub-weather-days", "aria-label": "Прогноз по дням" });
    days.slice(0, weatherHorizon).forEach((day, index) => {
      const expanded = index === weatherExpandedDay;
      const icon = createUiIcon(weatherIconFor(day.weather?.icon), 24);
      if (icon) icon.setAttribute("aria-hidden", "true");
      const headBtn = el("button", {
        type: "button", class: "hub-weather-day-head",
        "aria-expanded": String(expanded), "aria-label": weatherDayTitle(day, index) + ", " + day.description
      },
        el("span", { class: "hub-weather-day-name", text: weatherDayTitle(day, index) }),
        icon,
        el("span", { class: "hub-weather-day-range", text: weatherTempText(day.tempMax) + " / " + weatherTempText(day.tempMin) }),
        el("span", { class: "hub-weather-day-rain", text: weatherNumberText(day.precipProb) + "%" }),
        el("span", { class: "hub-weather-day-status is-" + day.status, text: day.label })
      );
      headBtn.addEventListener("click", () => {
        weatherExpandedDay = expanded ? -1 : index;
        renderWeatherSheet();
      });
      const card = el("section", { class: "weather-day-row" + (expanded ? " is-expanded" : ""), "data-testid": "weather-day-row" }, headBtn);
      if (expanded) {
        const models = el("div", { class: "hub-weather-models", "data-testid": "weather-model-grid", "aria-label": "Согласие моделей" });
        for (const model of day.byModel || []) {
          models.append(el("div", { class: "hub-weather-model", "data-testid": "weather-model-row" },
            el("span", { class: "hub-weather-model-label", text: model.label }),
            el("span", { class: "hub-weather-model-region", text: model.region }),
            el("span", { class: "hub-weather-model-temp", text: weatherTempText(model.tempMax) + " / " + weatherTempText(model.tempMin) }),
            el("span", { class: "hub-weather-model-rain", text: weatherNumberText(model.precipProb) + "%" }),
            el("span", { class: "hub-weather-model-summary", text: model.summary })
          ));
        }
        const note = el("p", { class: "hub-weather-model-note" },
          "Медиана по " + (day.modelCount || 0) + " " + pluralRu(day.modelCount || 0, ["модели", "моделям", "моделям"]) + " · разброс ±" + weatherNumberText(day.spreadC, 1) + "°"
        );
        card.append(models, note);
      }
      list.append(card);
    });
    nodes.push(list);

    if (weatherError) nodes.push(el("p", { class: "hub-weather-inline-note", text: weatherError }));
    const stamp = weatherSavedAt || weatherConsensus.fetchedAt;
    nodes.push(el("footer", { class: "hub-weather-footer", "data-testid": "weather-footer" },
      el("span", { text: "Обновлено в " + weatherTimeText(stamp) + " · Open-Meteo" }),
      weatherFromCache ? el("span", { text: "Локальный кэш" }) : null,
      navigator.onLine === false ? el("span", { class: "hub-weather-offline", text: "Офлайн: сохранённый прогноз" }) : null
    ));
    weatherBody.replaceChildren(...nodes);
  }


  /* ---------- v5.58: Unified Offline Hub Search UI ---------- */
  let hubSearchDialog = null, hubSearchInput = null, hubSearchClear = null;
  let hubSearchRibbon = null, hubSearchStatus = null, hubSearchList = null;
  let hubSearchCategory = "all", hubSearchTimer = 0;
  let hubSearchIndex = null, hubSearchLoading = null;

  function hubSearchSnippet(value, max = 132) {
    /* v5.83: чек-листы markdown «- [x] » / «- [ ] » превращаются в спокойный разделитель «·». */
    const text = String(value || "")
      .replace(/(^|\s)[-*+][ \t]+\[[ xXхХ]?\](?=\s|$)/g, "$1·")
      .replace(/\s+/g, " ")
      .replace(/·(?: ·)+/g, "·")
      .trim()
      .replace(/^· ?/, "")
      .replace(/ ?·$/, "");
    return text.length > max ? text.slice(0, Math.max(0, max - 1)).trimEnd() + "…" : text;
  }

  function ensureHubSearchDialog() {
    if (hubSearchDialog) return hubSearchDialog;
    const dialog = el("dialog", {
      class: "hub-search-dialog", "data-testid": "hub-search-dialog",
      "aria-label": "Поиск по Хабу", "aria-modal": "true"
    });
    const head = el("div", { class: "hub-search-head" });
    head.append(
      el("h2", { class: "hub-search-title", text: "Поиск по Хабу" }),
      el("button", { type: "button", class: "hub-search-close", "data-testid": "hub-search-close", "aria-label": "Закрыть поиск", text: "×" })
    );
    const bar = el("div", { class: "hub-search-bar" });
    const searchGlyph = el("span", { class: "hub-search-glyph", "aria-hidden": "true" });
    const glyph = createUiIcon("search", 18);
    if (glyph) searchGlyph.append(glyph);
    const input = el("input", {
      type: "search", class: "hub-search-input", "data-testid": "hub-search-input",
      placeholder: "Поиск: заметки, дела, слова, карты, траты…",
      "aria-label": "Поиск по Хабу", autocomplete: "off", autocapitalize: "none", spellcheck: "false"
    });
    /* v5.59: на телефоне длинный плейсхолдер не влезает в поле — показываем короткий.
       Сам литерал выше остаётся прежним для широких экранов и прежних тестов. */
    try {
      if (typeof matchMedia === "function" && matchMedia("(max-width: 639px)").matches) input.placeholder = "Заметки, дела, слова, карты…";
    } catch { /* среда без matchMedia */ }
    const clear = el("button", { type: "button", class: "hub-search-clear", "data-testid": "hub-search-clear", "aria-label": "Очистить поиск", text: "×" });
    clear.hidden = true;
    bar.append(searchGlyph, input, clear);
    const ribbon = el("div", { class: "hub-search-ribbon", role: "tablist", "aria-label": "Разделы поиска" });
    const status = el("p", { class: "hub-search-status", "aria-live": "polite", text: "Введите запрос — поиск идёт только по вашему устройству." });
    const list = el("div", { class: "hub-search-results", "aria-live": "polite" });
    const footer = el("p", { class: "hub-search-foot", text: "Офлайн-поиск · Секретные заметки и документы Сейфа скрыты" });
    dialog.append(head, bar, ribbon, status, list, footer);
    document.body.append(dialog);
    hubSearchDialog = dialog; hubSearchInput = input; hubSearchClear = clear;
    hubSearchRibbon = ribbon; hubSearchStatus = status; hubSearchList = list;

    const rerender = () => { clearTimeout(hubSearchTimer); hubSearchTimer = 0; renderHubSearch(); };
    input.addEventListener("input", () => {
      clear.hidden = !input.value;
      clearTimeout(hubSearchTimer);
      hubSearchTimer = setTimeout(() => { hubSearchTimer = 0; renderHubSearch(); }, 120);
    });
    input.addEventListener("keydown", event => {
      if (event.key === "Enter") { event.preventDefault(); rerender(); }
      /* v5.59: Escape внутри поиска закрывает только диалог поиска, не Хаб за ним. */
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); dialog.close(); }
    });
    clear.addEventListener("click", () => {
      input.value = ""; clear.hidden = true; clearTimeout(hubSearchTimer); hubSearchTimer = 0;
      renderHubSearch(); input.focus({ preventScroll: true });
    });
    dialog.querySelector(".hub-search-close")?.addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
    return dialog;
  }

  async function ensureHubSearchIndex() {
    if (hubSearchIndex) return hubSearchIndex;
    if (hubSearchLoading) return hubSearchLoading;
    if (hubSearchStatus) hubSearchStatus.textContent = "Собираем офлайн-индекс…";
    hubSearchLoading = collectHubSearchIndex({ env: globalThis, app })
      .then(rows => { hubSearchIndex = Array.isArray(rows) ? rows : []; return hubSearchIndex; })
      .catch(() => { hubSearchIndex = []; return hubSearchIndex; })
      .finally(() => { hubSearchLoading = null; });
    return hubSearchLoading;
  }

  function renderHubSearchRibbon(counts = {}, total = 0) {
    if (!hubSearchRibbon) return;
    hubSearchRibbon.replaceChildren();
    const make = (id, label, count, icon) => {
      const active = hubSearchCategory === id;
      const button = el("button", {
        type: "button", class: "hub-search-cat" + (active ? " is-active" : ""),
        role: "tab", "aria-selected": String(active), "data-search-category": id,
        "data-testid": "hub-search-category-" + id
      });
      button.append(el("span", { class: "hub-search-cat-label", text: label }), el("span", { class: "hub-search-cat-count", text: String(count) }));
      button.addEventListener("click", () => {
        hubSearchCategory = id;
        renderHubSearch();
      });
      return button;
    };
    hubSearchRibbon.append(make("all", "Все", total, "search"));
    for (const category of HUB_SEARCH_CATEGORIES) {
      hubSearchRibbon.append(make(category.id, category.label, Number(counts[category.id]) || 0, category.icon));
    }
  }

  function renderHubSearch() {
    if (!hubSearchDialog || !hubSearchList) return;
    const query = String(hubSearchInput?.value || "").trim();
    if (!hubSearchIndex) {
      renderHubSearchRibbon({}, 0);
      hubSearchList.replaceChildren();
      if (hubSearchStatus) hubSearchStatus.textContent = "Собираем офлайн-индекс…";
      return;
    }
    const all = searchHubIndex(hubSearchIndex, query, { category: "all", limit: 1 });
    const result = hubSearchCategory === "all"
      ? searchHubIndex(hubSearchIndex, query, { category: "all", limit: 40 })
      : searchHubIndex(hubSearchIndex, query, { category: hubSearchCategory, limit: 40 });
    renderHubSearchRibbon(all.countsByCategory, all.total);
    hubSearchList.replaceChildren();
    if (!query) {
      if (hubSearchStatus) hubSearchStatus.textContent = "Введите запрос — поиск идёт только по вашему устройству.";
      return;
    }
    if (!result.items.length) {
      if (hubSearchStatus) hubSearchStatus.textContent = "Ничего не найдено. Попробуйте другое слово.";
      return;
    }
    if (hubSearchStatus) hubSearchStatus.textContent = `Найдено: ${result.total}` + (hubSearchCategory === "all" ? "" : " · показано до 40");
    const icons = Object.fromEntries(HUB_SEARCH_CATEGORIES.map(item => [item.id, item.icon]));
    for (const item of result.items) {
      const row = el("button", { type: "button", class: "hub-search-result", "data-testid": "hub-search-result" });
      row.dataset.category = item.category;
      const iconWrap = el("span", { class: "hub-search-result-icon", "aria-hidden": "true" });
      const icon = createUiIcon(icons[item.category] || "search", 18);
      if (icon) iconWrap.append(icon);
      const text = el("span", { class: "hub-search-result-text" });
      text.append(el("strong", { class: "hub-search-result-title", text: item.title }));
      const snippet = hubSearchSnippet(item.body);
      if (snippet && normalizeHubSearchText(snippet) !== normalizeHubSearchText(item.title)) {
        text.append(el("span", { class: "hub-search-result-body", text: snippet }));
      }
      const label = HUB_SEARCH_CATEGORIES.find(category => category.id === item.category)?.label || "";
      text.append(el("span", { class: "hub-search-result-meta", text: label }));
      row.append(iconWrap, text);
      row.addEventListener("click", () => { void openHubSearchResult(item); });
      hubSearchList.append(row);
    }
  }

  async function openHubSearchResult(item) {
    if (!item) return;
    if (hubSearchDialog?.open) hubSearchDialog.close();
    const route = item.route && typeof item.route === "object" ? item.route : null;
    if (item.category === "srs") {
      closeHub();
      try { app?.navigate?.("srs"); } catch { /* Ридер останется доступен из нижнего меню */ }
      return;
    }
    const moduleId = route?.moduleId || (item.category === "cards" ? "vault" : item.category);
    if (!moduleId) return;
    const options = {};
    if (typeof route?.tab === "string") options.tab = route.tab;
    if (typeof route?.highlightHabitId === "string") {
      try { globalThis.localStorage?.setItem?.("hub_habits_highlight_v1", JSON.stringify({ id: route.highlightHabitId, at: Date.now() })); } catch { /* приватный режим */ }
      options.highlightHabitId = route.highlightHabitId;
    }
    if (moduleId === "habits" && !options.highlightHabitId) {
      const key = String(item.id || "").replace(/^habit:/, "");
      if (key) {
        try { globalThis.localStorage?.setItem?.("hub_habits_highlight_v1", JSON.stringify({ id: key, at: Date.now() })); } catch { /* приватный режим */ }
        options.highlightHabitId = key;
      }
    }
    await openModule(moduleId, options);
  }

  function openHubSearch() {
    if (!state.open) return;
    const dialog = ensureHubSearchDialog();
    hubSearchCategory = "all";
    hubSearchClear.hidden = !hubSearchInput.value;
    renderHubSearchRibbon({}, 0);
    if (!dialog.open) {
      try { dialog.showModal(); } catch { dialog.setAttribute("open", "open"); }
    }
    requestAnimationFrame(() => hubSearchInput?.focus({ preventScroll: true }));
    void ensureHubSearchIndex().then(() => renderHubSearch()).catch(() => renderHubSearch());
  }

  function buildLauncher() {
    const header = el("div", { class: "hub-header hub-header-capsule" });
    const titleRow = el("div", { class: "hub-title-row" });
    /* v5.95 (2) «Капсула-док»: MONOLITH и приветствие собраны в левом
       бренд-стеке с акцентной чертой, погода — справа, шесть иконок — парящей
       пилюлей под ними. */
    const brandStack = el("div", { class: "hub-brand-stack" });
    const wordmark = el("button", { type: "button", class: "hub-wordmark", "data-testid": "hub-wordmark", "aria-label": "MONOLITH", text: "MONOLITH" });
    /* v5.94: погода переехала в первую строку рядом с MONOLITH, приветствие и дата —
       компактной одной строкой ПОД шестью иконками. Пустых полос больше нет. */
    const greetingRow = el("div", { class: "hub-greeting-row hub-greet-meta-row", "data-testid": "hub-greeting-row" },
      el("p", { class: "hub-greeting hub-greeting-time", "data-testid": "hub-greeting-time", text: hubGreetingPart(new Date()) }),
      el("span", { class: "hub-greeting-sep", "aria-hidden": "true", text: "·" }),
      el("p", { class: "hub-greeting hub-greeting-date", "data-testid": "hub-greeting-date", text: hubShortDateDisplay() })
    );
    wordmark.addEventListener("click", () => openMonolith());
    const modeBtn = el("button", { type: "button", class: "hub-icon-btn hub-mode-btn", id: "hub-mode-toggle", "aria-label": "Переключить день/ночь", title: "День / Ночь" });
    /* v4.8: иконка солнца/луны ставится синхронно при сборке шапки — без «прыжка» по центру. */
    const paintMode = () => {
      const mode = getModuleMode(state.modes, "hub");
      const icon = createUiIcon(mode === "dark" ? "sun" : "moon", 22);
      if (icon) modeBtn.replaceChildren(icon);
      modeBtn.setAttribute("aria-pressed", String(mode === "light"));
      modeBtn.title = mode === "dark" ? "Сейчас ночь — включить день" : "Сейчас день — включить ночь";
    };
    paintMode();
    modeBtn.addEventListener("click", () => {
      if (unifiedThemes()) {
        const current = getModuleMode(state.modes, "hub");
        setModeEverywhere(current === "dark" ? "light" : "dark");
      } else {
        toggleMode("hub");
      }
      paintMode();
      refreshThemeDots();
    });
    const headActions = el("div", { class: "hub-head-actions" });
    /* v5.82 (3): видимая иконка поиска заменена на «Атмосферу» — как в Ридере
       и «Словах». Сам поиск живёт в диалоге и по Ctrl+K / Cmd+K, поэтому
       кнопка больше не открывает поиск: она включает звуки природы. */
    const searchTrigger = el("button", {
      type: "button",
      class: "hub-icon-btn hub-search-trigger hub-atmo-trigger hub-ambience-btn",
      "data-testid": "hub-search-trigger",
      "data-ambience-open": "",
      "aria-label": "Звуки природы Atmosphere",
      title: "Atmosphere — звуки природы"
    });
    const searchTriggerIcon = createUiIcon("leaf_ambience", 18);
    if (searchTriggerIcon) searchTrigger.append(searchTriggerIcon);
    searchTrigger.addEventListener("click", () => {
      const atmoBtn = document.querySelector("#ambience-open:not([data-testid=\"hub-search-trigger\"])");
      if (atmoBtn && typeof atmoBtn.click === "function") { atmoBtn.click(); return; }
      if (typeof globalThis.__monolithOpenAmbience === "function") { globalThis.__monolithOpenAmbience(); return; }
      /* Мягкий фолбэк: панель ещё не смонтирована — сообщаем, а не путаем с поиском. */
      try { app?.notify?.("Атмосфера откроется после загрузки звукового движка."); } catch { /* уведомление не критично */ }
    });
    ambienceBtn = searchTrigger;
    const quickTrigger = el("button", { type: "button", class: "hub-icon-btn hub-quick-trigger", "data-testid": "hub-quick-trigger", "aria-label": "Быстрая запись (удержание — голос)", title: "Быстрая запись · удержание — голос" });
    const quickTriggerIcon = createUiIcon("plus", 18);
    if (quickTriggerIcon) quickTrigger.append(quickTriggerIcon);
    let quickPressTimer = 0;
    let suppressClick = false;
    const clearQuickPress = () => { if (quickPressTimer) clearTimeout(quickPressTimer); quickPressTimer = 0; };
    quickTrigger.addEventListener("pointerdown", event => {
      if (event.button != null && event.button !== 0) return;
      suppressClick = false;
      clearQuickPress();
      quickPressTimer = setTimeout(() => {
        quickPressTimer = 0;
        suppressClick = true;
        setTimeout(() => { suppressClick = false; }, 700);
        try { if (app?.settings?.muted !== true) navigator.vibrate?.(18); } catch { /* вибрация не обязательна */ }
        openQuickCaptureSheet(true);
      }, 450);
    });
    for (const type of ["pointerup", "pointercancel", "pointerleave"]) quickTrigger.addEventListener(type, clearQuickPress);
    quickTrigger.addEventListener("contextmenu", event => event.preventDefault());
    quickTrigger.addEventListener("click", () => {
      if (suppressClick) { suppressClick = false; return; }
      clearQuickPress();
      openQuickCaptureSheet(false);
    });
    const syncBtn = buildSyncChip();
    const chestBtn = el("button", { type: "button", class: "hub-icon-btn hub-chest-btn-open", id: "hub-chest-open", "data-testid": "hub-chest-open", "aria-label": "Сундук знаний: цитата и фраза", title: "Сундук знаний" });
        const chestIcon = createHubIcon("chest", 24);
        if (chestIcon) chestBtn.append(chestIcon);
        chestBtn.addEventListener("click", () => openChest());
    const settingsBtn = el("button", { type: "button", class: "hub-icon-btn hub-settings-btn", "aria-label": "Настройки Хаба", title: "Настройки Хаба" });
    const gear = createUiIcon("settings", 22);
    if (gear) settingsBtn.append(gear);
    const gearDot = el("span", { class: "tb-dot", "aria-hidden": "true" });
    gearDot.hidden = !app?.offline?.waiting;
    settingsBtn.append(gearDot);
    settingsBtn.addEventListener("click", openHubSettings);
    headActions.append(quickTrigger, searchTrigger, chestBtn, syncBtn, modeBtn, settingsBtn);
    const titleEl = el("h1", { class: "hub-title" }, wordmark);
    /* v5.94: строка 1 — MONOLITH слева и компактная погода справа; строка 2 — шесть
       осязаемых иконок во всю ширину; строка 3 — приветствие и дата одной строкой.
       v5.95 (2): порядок рядов сохранён как контракт, но приветствие живёт внутри
       бренд-стека — поэтому сразу после сборки шапки оно переезжает туда, к слову. */
    titleRow.append(brandStack, buildWeatherPill());
    header.append(titleRow, headActions, greetingRow);
    brandStack.append(titleEl, greetingRow);

    const groups = el("div", { class: "hub-groups" });
    for (const group of HUB_GROUPS) {
      const section = el("section", { class: "hub-group", "aria-label": group.title });
      section.append(el("h2", { class: "hub-group-title", text: group.title }));
      const grid = el("div", { class: "hub-grid" });
      for (const module of HUB_MODULES.filter(item => item.group === group.id)) grid.append(buildTile(module));
      section.append(grid);
      groups.append(section);
    }

    /* v5.0: «Вдохновение» — отдельная компактная полоса под сеткой 3×4. */
    const inspirationStrip = el("button", {
      type: "button", class: "hub-inspiration-strip", id: "hub-inspiration-strip",
      "data-testid": "hub-inspiration-strip", "aria-label": "Открыть Вдохновение и сохранённые цитаты"
    });
    const stripIcon = el("span", { class: "hub-inspiration-icon", "aria-hidden": "true" });
    const spark = createUiIcon("inspiration", 20);
    if (spark) stripIcon.append(spark);
    inspirationStrip.append(
      stripIcon,
      el("span", { class: "hub-inspiration-text", text: "Вдохновение и цитаты · сохранённые фрагменты и постеры" }),
      el("span", { class: "hub-inspiration-arrow", "aria-hidden": "true", text: "→" })
    );
    inspirationStrip.addEventListener("click", () => openModule("inspiration"));

    const footer = el("div", { class: "hub-footer" });
    const dots = el("div", { class: "hub-theme-dots", id: "hub-theme-dots", role: "group", "aria-label": "Тема Хаба" });
    dots.dataset.current = getModuleTheme(state.themes, "hub");
    for (const theme of THEME_IDS) {
      const label = THEME_LABELS[theme] || HUB_THEME_LABELS[theme] || theme;
      const dot = el("button", { type: "button", class: "hub-theme-dot", "aria-label": "Тема: " + label, title: "Тема: " + label });
      dot.dataset.themeId = theme;
      dot.addEventListener("click", () => { if (unifiedThemes()) setThemeEverywhere(theme); else setTheme("hub", theme); refreshThemeDots(); });
      dots.append(dot);
    }
    /* v5.11 (POL-03): минимальный люксовый подвал из трёх строк; дисклеймер убран из DOM (логика офлайна не тронута). */
    const legal = el("div", { class: "hub-legal", "data-testid": "hub-legal" },
      el("p", { class: "hub-legal-version", "data-testid": "hub-legal-version", text: "MONOLITH v5.96" }),
      el("p", { class: "hub-legal-line", "data-testid": "hub-legal-copyright", text: "© 2026 Дмитрий Мерзляков" }),
      el("p", { class: "hub-legal-rights", "data-testid": "hub-legal-rights", text: "Все права защищены" })
    );
    footer.append(dots, legal);

    const root = el("div", { class: "hub-sheet", role: "dialog", "aria-modal": "true", "aria-label": "MONOLITH" });
    const pulseCard = buildPulseCard();
    pulseNode = pulseCard || null;
    const vaultBanner = buildVaultBanner();
    vaultBannerNode = vaultBanner;
    /* v5.34: быстрый ввод живёт сразу под строкой приветствия и над «Пульсом дня». */
    root.append(header, buildFocusPill(), buildNowPill(), syncPopover, bannerHost);
    /* v5.63: ритм дня — две спокойные кнопки над «Пульсом». */
    root.append(buildRhythmRow());
    if (pulseCard) root.append(pulseCard);
    /* v5.36: тихая полоса Сейфа — ниже «Пульса дня» и выше групп. */
    root.append(vaultBanner, groups);
    root.append(inspirationStrip, footer);
    backdrop.replaceChildren(root);
    refreshThemeDots();
    /* Кэш показывается сразу; устаревший прогноз тихо обновляется в фоне. */
    if (!weatherConsensus || weatherStale) void refreshWeather(false);
    return root;
  }

  function refreshThemeDots() {
    const dots = document.getElementById("hub-theme-dots");
    if (!dots) return;
    const current = getModuleTheme(state.themes, "hub");
    dots.dataset.current = current;
    for (const dot of dots.querySelectorAll(".hub-theme-dot")) {
      const active = dot.dataset.themeId === current;
      dot.classList.toggle("is-active", active);
      dot.setAttribute("aria-pressed", active ? "true" : "false");
    }
  }

  /* v4.6 (P1-3): один спокойный, закрываемый баннер для Safari вне режима «Домой». */
  function renderHomeScreenBanner() {
    let dismissed = false;
    try { dismissed = localStorage.getItem(SAFARI_BANNER_DISMISS_LS) === "1"; } catch { /* нет доступа */ }
    if (!isIosLike() || isStandaloneDisplay() || dismissed) return;
    const host = bannerHost;
    void ensurePersistentStorage().then(persisted => {
      if (host !== bannerHost || !host.isConnected) return;
      if (!shouldShowHomeScreenBanner({ ios: true, standalone: false, persisted, dismissed })) return;
      const banner = el("div", { class: "hub-banner hub-banner-calm", role: "status", "data-testid": "hub-a2hs-banner" });
      const close = el("button", { type: "button", class: "hub-banner-ghost", text: "Понятно", "aria-label": "Закрыть подсказку" });
      close.addEventListener("click", () => {
        try { localStorage.setItem(SAFARI_BANNER_DISMISS_LS, "1"); } catch { /* приватный режим */ }
        banner.remove();
      });
      banner.append(el("p", { text: SAFARI_BANNER_TEXT + "." }), close);
      host.append(banner);
    }).catch(() => {});
  }

  function renderBackupBanner() {
    bannerHost.replaceChildren();
    /* v5.55: напоминание о USB живёт только в Настройках → Резервная копия.
       На главном экране Хаба нет нижней карточки и баннера, чтобы не шуметь. */
    if (usbCompactHost.isConnected) usbCompactHost.remove();
  }

  /* v5.87 (P1-18): по умолчанию файлы книг в архив не кладём. */
  let usbIncludeBooks = false;
  async function runUsbExport(trigger) {
    const label = trigger?.textContent;
    if (trigger) { trigger.disabled = true; trigger.textContent = "Собираю архив…"; }
    try {
      const { entries, manifest } = await buildBackupEntries(app, { includeBooks: usbIncludeBooks });
      const sections = Number(manifest?.section_count) || 0;
      const blob = createZipBlob(entries);
      const url = URL.createObjectURL(blob);
      const link = el("a", { href: url, download: BACKUP_FILENAME() });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 20000);
      writeUsbBackupState({ lastAt: Date.now(), snoozeUntil: 0 });
      const extras = [];
      if (manifest?.ambient_loops) extras.push(`своих звуков: ${manifest.ambient_loops}`);
      if (usbIncludeBooks && !manifest?.books_en_failed) extras.push(`книг EN: ${manifest?.books_en || 0}`);
      const missed = (manifest?.books_en_skipped?.length || 0) + (manifest?.ambient_skipped || 0) + (manifest?.books_en_failed ? 1 : 0);
      const tail = (extras.length ? ` · ${extras.join(" · ")}` : "") + (missed ? " · часть файлов не поместилась в архив или не прочиталась" : "");
      bannerHost.replaceChildren(el("p", { class: "hub-inline-note", text: `Архив собран · Включено ${sections} секций${tail}. Сохраните файл на флешку.` }));
      notify(`Файл .zip готов · Включено ${sections} секций${tail}.`);
    } catch (error) {
      notify("Не удалось собрать архив: " + (error?.message || "ошибка"));
    } finally {
      if (trigger) { trigger.disabled = false; trigger.textContent = label || "Сохранить копию сейчас"; }
    }
  }

  /* ---------- Настройки Хаба ---------- */
  /* v5.8: системные блоки (ИИ, офлайн, справка, обслуживание...) физически переезжают сюда и возвращаются в «держатель» при закрытии. ID и обработчики сохраняются. */
  function scrollHubSettingsTo(section) {
    if (!settingsDialog || !section) return;
    const target = document.getElementById(section) || settingsDialog.querySelector(`[data-section="${section}"]`);
    if (!target || !settingsDialog.contains(target)) return;
    for (let n = target; n && n !== settingsDialog; n = n.parentElement) if (n.tagName === "DETAILS") n.open = true;
    requestAnimationFrame(() => target.scrollIntoView({ block: "start" }));
  }
  function hubLocalCount(key) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return 0;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.length;
      if (parsed && typeof parsed === "object") {
        if (Array.isArray(parsed.tasks)) return parsed.tasks.length;
        if (Array.isArray(parsed.items)) return parsed.items.length;
        if (Array.isArray(parsed.notes)) return parsed.notes.length;
        if (Array.isArray(parsed.days)) return parsed.days.reduce((sum, day) => sum + (Array.isArray(day?.tasks) ? day.tasks.length : 0), 0);
        return Object.keys(parsed).length;
      }
      return 0;
    } catch { return 0; }
  }

  /* v5.41: ключи ИИ лежат и массивом строк провайдера, и в custom.apiKey (формат v5.18) — считаем рекурсивно. */
  function countAiKeyValues(value, depth = 0) {
    if (depth > 4 || value == null) return 0;
    if (typeof value === "string") return value.trim() ? 1 : 0;
    if (Array.isArray(value)) return value.reduce((sum, item) => sum + countAiKeyValues(item, depth + 1), 0);
    if (typeof value === "object") return Object.keys(value).reduce((sum, key) => sum + countAiKeyValues(value[key], depth + 1), 0);
    return 0;
  }

  async function hubCountFromStore(dbName, storeName) {
    try {
      const rows = await pulseReadStore(dbName, storeName);
      return Array.isArray(rows) ? rows.length : 0;
    } catch { return 0; }
  }

  async function hubCountFromAppStore(storeName) {
    try {
      const rows = await app?.storage?.all?.(storeName);
      return Array.isArray(rows) ? rows.length : 0;
    } catch { return 0; }
  }

  async function hubDataDiagnosticsInput(storage = {}) {
    let info = {};
    try { info = cloud.status() || {}; } catch { info = {}; }
    let workspaceId = "";
    try {
      const prefs = JSON.parse(localStorage.getItem("hub_expenses_prefs_v1") || "{}");
      workspaceId = String(prefs?.workspaceId || "");
    } catch { /* локальный кошелёк */ }
    let usbLastTs = 0;
    try { usbLastTs = Number(localStorage.getItem(USB_LAST_TS_LS) || localStorage.getItem("hub_last_usb_backup_at")) || 0; } catch { /* ещё не было */ }
    let aiKeyCount = 0;
    try {
      aiKeyCount = countAiKeyValues(JSON.parse(localStorage.getItem("ear_ai_keys_v1") || "{}"));
    } catch { aiKeyCount = 0; }
    const signed = info.status === "signed";
    /* v5.54: «Облако» честно повторяет SYNC_SECTIONS — Новости и словарная тренировка синхронизируются. */
    const modules = [
      ["Planner", true, await hubCountFromStore("hub_planner_db", "tasks")],
      ["Habits", true, await hubCountFromStore("hub_habits_db", "habits")],
      ["Notes", true, await hubCountFromStore("hub_notes_db", "notes")],
      ["Expenses", true, await hubCountFromStore("hub_expenses_db", "expenses")],
      ["Roadmap", true, hubLocalCount("hub_roadmap_v1")],
      ["SRS/Dictionary", true, await hubCountFromAppStore("srs_cards")],
      ["Reading progress", true, await hubCountFromAppStore("progress")],
      ["News", true, hubLocalCount("hub_news_digest_v1")],
      ["Pronunciation", true, hubLocalCount("hub_pronunciation_progress_v1")],
      ["Themes", true, hubLocalCount("hub_module_themes_v1")]
    ].map(([name, cloudEnabled, localCount]) => ({
      name,
      cloud: signed && cloudEnabled,
      localCount: Number(localCount) || 0,
      lastSync: signed ? Number(localStorage.getItem("hub_last_cloud_sync_ts")) || 0 : 0
    }));
    return {
      account: { signed, email: info.email || "", status: info.status || "signedout" },
      workspaceId,
      modules,
      usbLastTs,
      storage,
      aiKeyCount
    };
  }

  /* v5.41: занятое место читается человеком — КБ/МБ вместо сырых байт. */
  function formatStorageBytes(value) {
    const bytes = Math.max(0, Number(value) || 0);
    if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1).replace(".", ",")} МБ`;
    if (bytes >= 1024) return `${Math.round(bytes / 1024)} КБ`;
    return `${bytes} Б`;
  }

  function refreshTrashSettingsLabel() {
    const button = document.querySelector('[data-testid="hub-trash-open"]');
    if (!button) return;
    const count = readTrashItems().length;
    button.textContent = count ? `Корзина (${count})` : "Корзина · пусто";
  }

  /* v5.41: клик по подложке закрывает модалку, клик внутри — никогда (даже по краю листа). */
  function bindBackdropClose(dialog) {
    if (!dialog || typeof dialog.addEventListener !== "function") return dialog;
    dialog.addEventListener("click", event => {
      if (event.target !== dialog) return;
      let rect = null;
      try { rect = dialog.getBoundingClientRect(); } catch { rect = null; }
      if (rect && event.clientX >= rect.left && event.clientX <= rect.right &&
          event.clientY >= rect.top && event.clientY <= rect.bottom) return;
      try { dialog.close(); } catch { /* уже закрыт */ }
    });
    return dialog;
  }

  function openTrashDialog() {
    const existing = document.querySelector(".hub-trash-dialog");
    if (existing) { existing.remove(); }
    const dialog = el("dialog", {
      class: "hub-trash-dialog",
      id: "hub-trash-dialog",
      "data-testid": "hub-trash-dialog",
      "aria-label": "Корзина · 7 дней"
    });
    bindBackdropClose(dialog);
    const labels = { note: "Заметка", habit: "Привычка", expense: "Расход", task: "Дело" };
    const filters = [
      ["all", "Все"], ["note", "Заметки"], ["habit", "Привычки"],
      ["expense", "Расходы"], ["task", "Дела"]
    ];
    let filter = "all";
    let confirmClear = false;

    const loadRestore = kind => {
      if (kind === "note") return import("./modules/notes.js").then(mod => mod.restoreNoteFromTrash);
      if (kind === "habit") return import("./modules/habits.js").then(mod => mod.restoreHabitFromTrash);
      if (kind === "expense") return import("./modules/expenses.js").then(mod => mod.restoreExpenseFromTrash);
      if (kind === "task") return import("./modules/planner.js").then(mod => mod.restorePlannerTaskFromTrash);
      return Promise.resolve(null);
    };

    const paint = () => {
      const all = readTrashItems();
      const items = filterTrashItems(all, filter);
      const head = el("div", { class: "hub-trash-head" });
      const close = el("button", {
        type: "button", class: "hub-trash-close", "data-testid": "hub-trash-close",
        "aria-label": "Закрыть корзину", text: "×"
      });
      close.addEventListener("click", () => dialog.close());
      head.append(el("h2", { text: "Корзина · 7 дней" }), close);

      const chips = el("div", { class: "hub-trash-filters", role: "group", "aria-label": "Фильтр корзины" });
      for (const [id, label] of filters) {
        const chip = el("button", {
          type: "button", class: "hub-trash-chip" + (filter === id ? " is-active" : ""),
          "data-filter": id, "data-testid": "hub-trash-filter-" + id,
          "aria-pressed": String(filter === id), text: label
        });
        chip.addEventListener("click", () => { filter = id; paint(); });
        chips.append(chip);
      }

      const list = el("div", { class: "hub-trash-list", "data-testid": "hub-trash-list" });
      if (!all.length) {
        list.append(el("p", {
          class: "hub-trash-empty",
          text: "Корзина пуста. Удалённые заметки, привычки, расходы и дела хранятся здесь 7 дней."
        }));
      } else if (!items.length) {
        list.append(el("p", { class: "hub-trash-empty", text: "В этой категории пусто." }));
      } else {
        for (const item of items) {
          const row = el("div", { class: "hub-trash-row", "data-kind": item.kind, "data-testid": "hub-trash-row" });
          const info = el("div", { class: "hub-trash-info" });
          const top = el("div", { class: "hub-trash-row-top" });
          top.append(
            el("span", { class: "hub-trash-kind", text: labels[item.kind] || "Запись" }),
            el("strong", { class: "hub-trash-title", text: item.title || "Без названия" })
          );
          const days = trashDaysRemaining(item);
          const metaText = [item.meta, `осталось ${days} дн.`].filter(Boolean).join(" · ");
          info.append(top, el("p", { class: "hub-trash-meta", text: metaText }));
          const actions = el("div", { class: "hub-trash-actions" });
          const restore = el("button", {
            type: "button", class: "hub-trash-restore", "data-testid": "hub-trash-restore", text: "Восстановить"
          });
          restore.addEventListener("click", async () => {
            restore.disabled = true;
            try {
              const helper = await loadRestore(item.kind);
              const restored = helper ? await helper(item.payload) : null;
              if (!restored) {
                notify("Не удалось восстановить запись");
                restore.disabled = false;
                return;
              }
              /* v5.41 (P0): надгробие снимается по trashId — раньше по id записи корзина не очищалась. */
              removeTrashItem(item.trashId);
              notify(`Восстановлено: ${item.title || "Без названия"}`);
              refreshPulseCard();
              paint();
            } catch {
              notify("Не удалось восстановить запись");
              restore.disabled = false;
            }
          });
          const remove = el("button", {
            type: "button", class: "hub-trash-delete", "data-testid": "hub-trash-delete",
            "aria-label": `Удалить навсегда: ${item.title || "Без названия"}`, text: "×"
          });
          /* v5.41 (P0): «×» на 360×800 не удаляет с первого касания — просим подтверждение. */
          let confirmTimer = 0;
          const resetRemove = () => {
            if (confirmTimer) { clearTimeout(confirmTimer); confirmTimer = 0; }
            delete remove.dataset.confirm;
            remove.textContent = "×";
          };
          remove.addEventListener("blur", resetRemove);
          remove.addEventListener("click", () => {
            if (remove.dataset.confirm !== "1") {
              remove.dataset.confirm = "1";
              remove.textContent = "Точно?";
              if (confirmTimer) clearTimeout(confirmTimer);
              confirmTimer = setTimeout(resetRemove, 4000);
              return;
            }
            resetRemove();
            removeTrashItem(item.trashId);
            paint();
          });
          actions.append(restore, remove);
          row.append(info, actions);
          list.append(row);
        }
      }

      const footer = el("div", { class: "hub-trash-footer" });
      if (all.length) {
        if (!confirmClear) {
          const clear = el("button", {
            type: "button", class: "hub-trash-clear", "data-testid": "hub-trash-clear", text: "Очистить корзину"
          });
          clear.addEventListener("click", () => { confirmClear = true; paint(); });
          footer.append(clear);
        } else {
          footer.append(el("span", { class: "hub-trash-confirm", text: "Точно очистить?" }));
          const sure = el("button", {
            type: "button", class: "hub-trash-clear", "data-testid": "hub-trash-clear-confirm", text: "Очистить"
          });
          sure.addEventListener("click", () => {
            clearTrash();
            confirmClear = false;
            paint();
          });
          const cancel = el("button", {
            type: "button", class: "hub-trash-cancel", "data-testid": "hub-trash-clear-cancel", text: "Отмена"
          });
          cancel.addEventListener("click", () => { confirmClear = false; paint(); });
          footer.append(sure, cancel);
        }
      }
      dialog.replaceChildren(head, chips, list, footer);
      refreshTrashSettingsLabel();
    };

    dialog.addEventListener("close", () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
    paint();
  }

  /* ---------- v5.46: 24-часовой техлог (чёрный ящик) ---------- */

  function diagReportText() {
    const events = readDiagLog();
    /* v5.48: оболочка берётся из offline.js напрямую. Раньше здесь читался
       несуществующий globalThis.__earShellCache, и шапка печатала «оболочка —». */
    return { events, text: formatDiagReport({ version: APP_VERSION, shellCache: SHELL_CACHE, events }) };
  }

  function openDiagLogCopyDialog(text) {
    const existing = document.getElementById("hub-techlog-dialog");
    if (existing) existing.remove();
    const dialog = el("dialog", { class: "hub-sheet hub-techlog-dialog", id: "hub-techlog-dialog", "aria-label": "Техлог 24 часа", "data-testid": "hub-techlog-dialog" });
    const head = el("div", { class: "sheet-heading sheet-head" });
    const close = el("button", { type: "button", text: "Закрыть" });
    close.addEventListener("click", () => dialog.close());
    head.append(el("h2", { text: "Техлог 24 часа" }), close);
    const area = el("textarea", { class: "hub-techlog-text", readonly: true, rows: 12, "aria-label": "Техлог", "data-testid": "hub-techlog-text" });
    area.value = String(text || "");
    dialog.append(head, area);
    dialog.addEventListener("close", () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
    return dialog;
  }

  async function copyDiagReport() {
    const { events, text } = diagReportText();
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); copied = true; }
    } catch { copied = false; }
    if (copied) {
      notify(`Техлог за 24ч скопирован (${events.length} событий)`);
      return true;
    }
    notify(`Техлог за 24ч: ${events.length} событий`);
    openDiagLogCopyDialog(text);
    return false;
  }

  /* Пять быстрых тапов по версии в подвале — тихий доступ к техлогу. */
  const DIAG_TAP_WINDOW_MS = 2500;
  let diagTapCount = 0;
  let diagTapStart = 0;
  let diagTapTarget = null;
  function handleDiagTap(event) {
    const node = event.target instanceof Element
      ? event.target.closest('[data-testid="hub-legal-version"], .ear-app-footer-line')
      : null;
    if (!node) return;
    const now = Date.now();
    if (node !== diagTapTarget || !diagTapStart || now - diagTapStart > DIAG_TAP_WINDOW_MS) {
      diagTapTarget = node;
      diagTapStart = now;
      diagTapCount = 0;
    }
    diagTapCount += 1;
    if (diagTapCount >= 5) {
      diagTapCount = 0;
      diagTapStart = 0;
      diagTapTarget = null;
      void copyDiagReport();
    }
  }

  function installDiagAccess() {
    try { document.addEventListener("click", handleDiagTap); } catch { /* жест необязателен */ }
    /* v5.46: обновление оболочки фиксируем один раз на смену контроллера SW. */
    try {
      navigator.serviceWorker?.addEventListener?.("controllerchange", () => {
        try { recordDiagEvent("sw", "update", "controller"); } catch { /* журнал не критичен */ }
      });
    } catch { /* SW недоступен */ }
  }

  function openDataDiagnostics() {
    const existing = document.getElementById("hub-diag-dialog");
    if (existing) { existing.remove(); }
    const dialog = el("dialog", { class: "hub-settings-dialog bottom-sheet hub-diagnostics-dialog", id: "hub-diag-dialog", "data-testid": "data-diagnostics-dialog", "aria-label": "Диагностика данных и бэкапа" });
    bindBackdropClose(dialog);
    const head = el("div", { class: "sheet-heading sheet-head hub-settings-head" });
    const close = el("button", { type: "button", text: "Закрыть" });
    close.addEventListener("click", () => dialog.close());
    head.append(el("h2", { text: "Диагностика данных и бэкапа" }), close);
    const body = el("div", { class: "hub-set-body hub-diagnostics-body", "data-testid": "data-diagnostics-body" });
    const copy = el("button", { type: "button", class: "hub-diagnostics-copy", text: "Скопировать сводку", "data-testid": "data-diagnostics-copy" });
    body.append(copy);
    dialog.append(head, body);
    dialog.addEventListener("close", () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();

    const paint = async () => {
      let storage = {};
      try {
        const estimate = await navigator.storage?.estimate?.();
        storage = { usage: Number(estimate?.usage) || 0, quota: Number(estimate?.quota) || 0 };
      } catch { storage = {}; }
      const diag = buildDataDiagnostics(await hubDataDiagnosticsInput(storage));
      body.replaceChildren(copy);
      const grid = el("div", { class: "hub-diagnostics-grid" });
      const card = (title, lines) => {
        const box = el("section", { class: "hub-diagnostics-card" });
        box.append(el("h3", { text: title }));
        for (const line of lines) box.append(el("p", { text: line }));
        return box;
      };
      grid.append(
        card("Аккаунт", [`Google: ${diag.account.email}`, `Sync: ${diag.account.sync}`]),
        card("Расходы", [`Общий кошелёк: ${diag.expenses.label}`])
      );
      const table = el("table", { class: "hub-diagnostics-table", "data-testid": "data-diagnostics-table" });
      table.append(el("thead", {}, el("tr", {}, el("th", { text: "Модуль" }), el("th", { text: "Облако" }), el("th", { text: "Локально" }))));
      const tbody = el("tbody");
      for (const item of diag.modules) {
        tbody.append(el("tr", { "data-module": item.name }, el("td", { text: item.name }), el("td", { text: item.cloud ? "Облако ✓" : "Только устройство" }), el("td", { text: String(item.localCount) })));
      }
      table.append(tbody);
      const usb = card("Локальное хранилище и USB", [
        `Последний USB-бэкап: ${diag.usb.lastLabel}`,
        `В USB: ${diag.usb.includes.join(", ")}`,
        `Вне USB-архива: ${diag.usb.deviceOnly.join(", ")}`,
        `Приблизительно занято: ${formatStorageBytes(diag.storage.usage)} из ${formatStorageBytes(diag.storage.quota)}`,
        `Ключи ИИ: ${diag.ai.keyCount} (только количество)`
      ]);
      /* v5.46: тихие вторичные кнопки техлога внизу диагностики. */
      const techlog = el("div", { class: "hub-diagnostics-techlog" });
      const copyLog = el("button", { type: "button", class: "hub-diagnostics-copy", text: "Скопировать техлог (24ч)", "data-testid": "diag-techlog-copy" });
      copyLog.addEventListener("click", () => { void copyDiagReport(); });
      const clearLog = el("button", { type: "button", class: "hub-diagnostics-copy", text: "Очистить техлог", "data-testid": "diag-techlog-clear" });
      clearLog.addEventListener("click", () => {
        try { clearDiagLog(); } catch { /* журнал уже пуст */ }
        notify("Техлог очищен");
      });
      techlog.append(copyLog, clearLog);
      body.append(grid, table, usb, techlog);
      copy.onclick = () => {
        const text = dataDiagnosticsSummary(diag);
        void navigator.clipboard?.writeText?.(text).catch(() => {});
      };
    };
    void paint();
  }

  function openHubSettings(section) {
    const wanted = typeof section === "string" ? section : "";
    if (settingsDialog?.open) { if (wanted) scrollHubSettingsTo(wanted); else settingsDialog.close(); return; }
    settingsDialog = el("dialog", { class: "hub-settings-dialog bottom-sheet", id: "hub-settings-dialog", "aria-label": "Настройки MONOLITH" });
    const head = el("div", { class: "sheet-heading sheet-head hub-settings-head" });
    const closeBtn = el("button", { type: "button", text: "Закрыть" });
    closeBtn.addEventListener("click", () => settingsDialog.close());
    head.append(el("h2", { text: "Настройки MONOLITH" }), closeBtn);
    const adopted = [];
    const adopt = (id, host) => {
      const node = document.getElementById(id); if (!node || !host) return null;
      adopted.push({ node, parent: node.parentNode, next: node.nextSibling });
      host.append(node); return node;
    };
    const release = () => { for (const a of adopted.reverse()) { if (a.parent?.isConnected) a.parent.insertBefore(a.node, a.next && a.next.parentNode === a.parent ? a.next : null); else document.getElementById("system-settings-holder")?.append(a.node); } adopted.length = 0; };

    const body = el("div", { class: "hub-settings-body" });
    /* v5.7 (UI-02): пять симметричных карточек — «подпись | контрол», полноширинные кнопки. */
    const card = (title, testId) => { const c = el("section", { class: "hub-set-card", "data-testid": testId }); c.append(el("h3", { class: "hub-set-card-title", text: title })); return c; };
    const fold = (title, testId, open = false) => { const d = el("details", { class: "hub-set-card hub-set-fold", "data-testid": testId }); d.open = open; d.append(el("summary", { class: "hub-set-fold-title", text: title })); return d; };
    const row = (label, control, { stack = false } = {}) => { const r = el("div", { class: "hub-set-row" + (stack ? " is-stack" : "") }); r.append(el("span", { class: "hub-set-label", text: label }), control); return r; };
    const switchEl = (testId, label) => { const i = el("input", { type: "checkbox", role: "switch", class: "hub-switch", "aria-label": label }); if (testId) i.setAttribute("data-testid", testId); return i; };
    const chevron = () => createUiArrowSvg("right", 18);
    const wideRow = (label, testId, onClick) => { const b = el("button", { type: "button", class: "hub-set-wide", "data-testid": testId }); b.append(el("span", { class: "hub-set-wide-text", text: label }), chevron()); b.addEventListener("click", onClick); return b; };

    /* 1. Интерфейс и темы */
    const typography = applyTypography(readPreference(TYPOGRAPHY_LS));
    const uiCard = card("Внешний вид и Хаб", "hub-set-ui"); uiCard.dataset.section = "hub-sec-ui";
    const startSelect = el("select", { "aria-label": "Стартовый экран", id: "hub-start-view", "data-testid": "hub-start-view" });
    startSelect.append(el("option", { value: "hub", text: "Хаб" }), el("option", { value: "reader_en", text: "Книги EN" }));
    startSelect.value = app?.settings?.startView === "reader_en" ? "reader_en" : "hub";
    startSelect.addEventListener("change", () => { void app?.updateSettings?.({ startView: startSelect.value }); });
    const pulseToggle = switchEl("hub-pulse-toggle", "Показывать «Пульс» в Хабе");
    pulseToggle.checked = !pulseHidden();
    pulseToggle.addEventListener("change", () => {
      try { localStorage.setItem(PULSE_HIDDEN_LS, pulseToggle.checked ? "0" : "1"); } catch { /* не критично */ }
      if (state.open) buildLauncher();
    });
    const quoteSelect = el("select", { "aria-label": "Показ «Сундука знаний»", id: "hub-quote-pref" });
    for (const [value, text] of [["open", "При каждом входе"], ["daily", "1 раз в день"], ["off", "Выкл"]]) quoteSelect.append(el("option", { value, text }));
    quoteSelect.value = quotePrefMode();
    quoteSelect.addEventListener("change", () => {
      writeJsonLS(DAILY_QUOTE_PREF_LS, quoteSelect.value);
      refreshQuoteCards();
      if (quoteSelect.value === "off") closeQuote(true);
    });
    const ownThemeToggle = switchEl("hub-own-theme", "Своя тема для каждого модуля");
    ownThemeToggle.checked = app?.settings?.unifiedTheme === false;
    const themeHelp = el("p", { class: "hub-muted hub-set-help" });
    const paintThemeHelp = () => { themeHelp.textContent = ownThemeToggle.checked ? "Тема выбирается отдельно для каждого модуля. Настройка сохраняется в бэкап." : "Одна тема на все модули. Настройка сохраняется в бэкап."; };
    const themeList = el("div", { class: "hub-theme-rows" });
    themeList.hidden = !ownThemeToggle.checked;
    paintThemeHelp();
    ownThemeToggle.addEventListener("change", () => {
      themeList.hidden = !ownThemeToggle.checked;
      paintThemeHelp();
      if (ownThemeToggle.checked) {
        /* v5.2: при включении «своей темы» фиксируем текущий вид для всех модулей — ничего не прыгает. */
        const theme = effTheme("hub"), mode = effMode("hub");
        let t = state.themes, m = state.modes;
        for (const id of ["hub", ...MODULE_IDS]) { t = setModuleTheme(t, id, theme); m = setModuleMode(m, id, mode); }
        state.themes = t; state.modes = m; persistThemes(); persistModes();
      }
      void app?.updateSettings?.({ unifiedTheme: !ownThemeToggle.checked });
      if (!ownThemeToggle.checked) {
        const theme = getModuleTheme(state.themes, "hub");
        const mode = getModuleMode(state.modes, "hub");
        setThemeEverywhere(theme);
        setModeEverywhere(mode);
        refreshThemeDots();
      }
    });
    for (const module of [{ id: "hub", title: "Хаб" }, ...HUB_MODULES, HUB_INSPIRATION_MODULE]) {
      const themeRow = el("label", { class: "hub-theme-row" });
      const select = el("select", { "aria-label": "Тема модуля " + module.title });
      for (const theme of THEME_IDS) select.append(el("option", { value: theme, text: THEME_LABELS[theme] || theme }));
      select.value = getModuleTheme(state.themes, module.id);
      select.addEventListener("change", () => { setTheme(module.id, select.value); refreshThemeDots(); try { app?.sound?.playThemeSwitch?.(); } catch { /* звук необязателен */ } });
      const modeSelect = el("select", { "aria-label": "День или ночь для " + module.title, class: "hub-mode-select" });
      modeSelect.append(el("option", { value: "light", text: "День" }), el("option", { value: "dark", text: "Ночь" }));
      modeSelect.value = getModuleMode(state.modes, module.id);
      modeSelect.addEventListener("change", () => setMode(module.id, modeSelect.value));
      themeRow.append(el("span", { class: "hub-theme-row-name", text: module.title }), select, modeSelect);
      themeList.append(themeRow);
    }
    for (const [field, label, options] of [
      ["fontFamily", "Шрифт интерфейса", [["system","Системный"],["editorial","Редакционный"],["geometric","Мягкий"]]],
      ["fontScale", "Размер текста", [["sm","Компактный"],["md","Обычный"],["lg","Крупный"]]]
    ]) {
      const select = el("select", { "aria-label": label, "data-testid": `hub-${field}` });
      for (const [value,text] of options) select.append(el("option", {value,text}));
      select.value = typography[field];
      select.addEventListener("change", () => { typography[field] = select.value; Object.assign(typography,saveTypography(typography)); });
      uiCard.append(row(label,select));
    }
    const themeHost = el("div", { class: "hub-set-theme-host" }); uiCard.append(themeHost); adopt("settings-mood", themeHost);
    /* v5.47: «мягкая практика английского» — один спокойный переключатель. */
    const gentleToggle = switchEl("hub-gentle-english", "Мягкая практика английского");
    gentleToggle.checked = readGentleEnglish();
    const gentleHelp = el("p", { class: "hub-muted hub-set-help", text: "Подсказки ввода на EN, тихий корректор и кнопка → EN. Русский ввод работает как раньше." });
    gentleToggle.addEventListener("change", () => {
      writeGentleEnglish(gentleToggle.checked);
      gentleHelp.textContent = gentleToggle.checked ? "Подсказки ввода на EN, тихий корректор и кнопка → EN. Русский ввод работает как раньше." : "Подсказки выключены. Русский ввод и заметки работают как обычно.";
    });
    /* v5.61: «Уведомления в телефоне» — тумблер и честный статус разрешения.
       Разрешение спрашиваем только по этому явному касанию, никогда при загрузке. */
    const reminderStatusLabel = () => {
      const api = globalThis.Notification;
      if (typeof api !== "function") return "Не поддерживаются";
      if (api.permission === "granted") return "Включены";
      if (api.permission === "denied") return "Заблокированы в браузере";
      return "Нужно разрешение";
    };
    const reminderToggle = switchEl("hub-reminder-toggle", "Уведомления в телефоне");
    const reminderHelp = el("p", { class: "hub-muted hub-set-help", "data-testid": "hub-reminder-status", text: reminderStatusLabel() });
    reminderToggle.checked = typeof globalThis.Notification === "function" && globalThis.Notification.permission === "granted";
    reminderToggle.addEventListener("change", () => {
      const api = globalThis.Notification;
      if (!reminderToggle.checked || typeof api !== "function") { reminderHelp.textContent = reminderStatusLabel(); return; }
      void (async () => {
        let result = api.permission;
        if (result !== "granted" && result !== "denied") {
          try { result = await api.requestPermission(); } catch { result = "denied"; }
        }
        reminderToggle.checked = result === "granted";
        reminderHelp.textContent = reminderStatusLabel();
      })();
    });
    uiCard.append(row("Стартовый экран", startSelect), row("Показывать «Пульс» в Хабе", pulseToggle), row("Сундук знаний", quoteSelect), row("Своя тема для каждого модуля", ownThemeToggle), themeHelp, themeList, row("Мягкая практика английского", gentleToggle), gentleHelp);
    const visHost = el("div", { class: "hub-set-visuals" }); uiCard.append(visHost); adopt("sys-visuals", visHost);
    const iconHost = el("div", { class: "hub-set-icon" }); uiCard.append(iconHost); adopt("setting-app-icon-block", iconHost);

    /* v5.80: «Напоминания» — тихий режим, английский по расписанию, проверка и календарь. */
    const remindCard = card("Напоминания", "hub-set-reminders"); remindCard.dataset.section = "hub-sec-reminders";
    const quietToggle = switchEl("hub-quiet-toggle", "Тихий режим");
    quietToggle.checked = quietModeOn();
    quietToggle.addEventListener("change", () => {
      try {
        localStorage.setItem(HUB_QUIET_MODE_LS, quietToggle.checked ? "1" : "0");
        localStorage.setItem("hub_quiet_mode_at_v1", String(Date.now()));
      } catch { quietToggle.checked = quietModeOn(); notify("Не удалось сохранить настройку."); return; }
      void enqueueLocalSections({ force: true });
      refreshVaultBanner();
    });
    const readEnglishTimes = () => {
      try { return normalizeEnglishReminders(JSON.parse(localStorage.getItem(HUB_ENGLISH_REMINDERS_LS) || "null")); }
      catch { return normalizeEnglishReminders(null); }
    };
    const englishInput = (slot, testId, label) => {
      const input = el("input", { type: "time", class: "hub-set-time", "data-testid": testId, "aria-label": label });
      input.value = readEnglishTimes()[slot];
      input.addEventListener("change", () => {
        const next = { ...readEnglishTimes(), [slot]: input.value, updatedAt: Date.now() };
        try { localStorage.setItem(HUB_ENGLISH_REMINDERS_LS, JSON.stringify(normalizeEnglishReminders(next))); }
        catch { input.value = readEnglishTimes()[slot]; notify("Не удалось сохранить время."); return; }
        if (input.value) document.dispatchEvent(new CustomEvent("ear:reminder-permission"));
        void enqueueLocalSections({ force: true });
        reminderScanRef?.();
      });
      return input;
    };
    const morningInput = englishInput("morning", "hub-english-morning", "Утренний английский (SRS + Roadmap)");
    const eveningInput = englishInput("evening", "hub-english-evening", "Вечерний английский (2 мин Active Recall)");
    const testStatus = el("p", { class: "hub-muted hub-set-help", "data-testid": "hub-reminder-test-status", text: "Разрешение: " + reminderStatusLabel().toLowerCase() + "." });
    const testButton = wideRow("Проверить уведомление", "hub-reminder-test", () => {
      void (async () => {
        const api = globalThis.Notification;
        if (typeof api !== "function") { testStatus.textContent = "Этот браузер не поддерживает уведомления."; return; }
        let result = api.permission;
        if (result !== "granted" && result !== "denied") {
          try { result = await api.requestPermission(); } catch { result = "denied"; }
        }
        reminderToggle.checked = result === "granted";
        reminderHelp.textContent = reminderStatusLabel();
        if (result !== "granted") { testStatus.textContent = "Разрешение: " + reminderStatusLabel().toLowerCase() + ". Тестовое уведомление не отправлено."; return; }
        let sent = false;
        try {
          const registration = await readyServiceWorkerRegistration();
          if (registration?.showNotification) {
            await registration.showNotification("MONOLITH · Проверка", {
              body: "Уведомления работают.", tag: "monolith-test",
              icon: "./icons/icon-192.png", badge: "./icons/icon-192.png",
              silent: false, vibrate: [200, 100, 200], renotify: true,
              data: { url: "./?module=english_studio", kind: "english", id: "test", key: "" }
            });
            sent = true;
          }
        } catch { sent = false; }
        testStatus.textContent = sent ? "Разрешение: включены. Тестовое уведомление отправлено."
          : "Разрешение есть, но service worker ещё не готов — обновите страницу и повторите.";
      })();
    });
    /* v5.96: фоновый Web Push — единственный путь, который будит телефон и Mi Band
       при заблокированном экране. Разрешение спрашиваем только по касанию тумблера. */
    const webPushStatusLabel = () => {
      if (!webPushSupported()) return "Браузер не поддерживает фоновые уведомления";
      return webPushEnabled() ? "Подключён · работает при выключенном экране" : "Выключен";
    };
    const pushToggle = switchEl("hub-webpush-toggle", "Фоновый Push (телефон и Mi Band)");
    pushToggle.checked = webPushEnabled();
    const pushStatus = el("p", { class: "hub-muted hub-set-help", "data-testid": "hub-webpush-status", text: webPushStatusLabel() });
    pushToggle.addEventListener("change", () => {
      void (async () => {
        if (!pushToggle.checked) {
          pushStatus.textContent = "Отключаем…";
          await disableWebPush();
          pushToggle.checked = false;
          pushStatus.textContent = webPushStatusLabel();
          return;
        }
        pushStatus.textContent = "Подключаем…";
        const result = await enableWebPush();
        pushToggle.checked = Boolean(result?.ok);
        if (result?.ok) pushStatus.textContent = webPushStatusLabel();
        else if (result?.reason === "server") pushStatus.textContent = "Сервер Push ещё не настроен";
        else if (result?.reason === "unsupported") pushStatus.textContent = "Браузер не поддерживает фоновые уведомления";
        else pushStatus.textContent = "Не удалось подключить. Проверьте разрешение на уведомления.";
      })();
    });
    const pushTestStatus = el("p", { class: "hub-muted hub-set-help", "data-testid": "hub-push-test-status", text: "Проверка идёт через сервер: уведомление придёт при заблокированном экране." });
    const pushTestButton = wideRow("Тест Push через 5 с (можно выключить экран)", "hub-push-test-5s", () => {
      void (async () => {
        if (!webPushEnabled()) { pushTestStatus.textContent = "Сначала включите фоновый Push."; return; }
        pushTestStatus.textContent = "Отправляем запрос…";
        const result = await requestPushTest(5);
        pushTestStatus.textContent = result.ok
          ? "Запрос отправлен — заблокируйте экран, уведомление придёт через 5 секунд."
          : "Сервер Push ещё не настроен или недоступен.";
      })();
    });
    const honestNote = el("p", { class: "hub-muted hub-set-help", "data-testid": "hub-reminder-note", text: "При включённом фоновом Push напоминания приходят даже на заблокированный экран. Для Mi Band включите MONOLITH (или Chrome) в Mi Fitness / Zepp Life → Уведомления приложений." });
    const icsButton = wideRow("В календарь (.ics)", "hub-english-ics", () => {
      const text = buildEnglishIcs(readEnglishTimes());
      if (!text) { notify("Сначала выберите время утреннего или вечернего английского."); return; }
      downloadIcs(text, "monolith-english.ics");
    });
    remindCard.append(
      row("Уведомления в телефоне", reminderToggle), reminderHelp,
      row("Тихий режим", quietToggle),
      el("p", { class: "hub-muted hub-set-help", text: "Молчат напоминания Сейфа, дел, привычек и английского." }),
      row("Утренний английский (SRS + Roadmap)", morningInput),
      row("Вечерний английский (2 мин Active Recall)", eveningInput),
      testButton, testStatus,
      row("Фоновый Push (телефон и Mi Band)", pushToggle), pushStatus,
      pushTestButton, pushTestStatus,
      honestNote, icsButton
    );

    /* 2. Звук */
    const soundCard = card("Звук и тактильность", "hub-set-sound"); soundCard.dataset.section = "hub-sec-sound";
    const music = buildMusicControl({ doc: document, getEngine: () => app?.sound || null, variant: "row", testPrefix: "hub-music" });
    settingsDialog.addEventListener("close", () => music.dispose(), { once: true });
    const openAtm = el("button", { type: "button", class: "hub-set-wide", "data-ambience-open": "", "data-testid": "hub-open-atmosphere" });
    openAtm.append(el("span", { class: "hub-set-wide-text", text: "Открыть Atmosphere" }), chevron());
    openAtm.addEventListener("click", () => { settingsDialog?.close(); });
    const soundHost = el("div", { class: "hub-set-sound-host" }); soundCard.append(music.node, soundHost, openAtm); adopt("sound-settings", soundHost);
    /* v5.45 (TASK 1): дубли «Музыки темы» больше не ищем хрупким сравнением текста.
       profile.js помечает заголовок и две ambient-строки data-hub-dup, а hub.css
       (с :has() по id инпутов как страховкой) их скрывает — стабильно при любом рендере. */

    /* 3. Облако и бэкапы */
    const cloudCard = card("Память, офлайн и бэкапы", "hub-set-cloud"); cloudCard.dataset.section = "hub-sec-memory";
    refreshCloudChip();
    const interval = el("select", { "aria-label": "Напоминание о бэкапе" });
    for (const value of USB_INTERVAL_OPTIONS) interval.append(el("option", { value: String(value), text: value === 0 ? "Выкл" : `${value} дней` }));
    interval.value = String(readUsbBackupState().intervalDays);
    interval.addEventListener("change", () => {
      writeUsbBackupState({ intervalDays: Number(interval.value) });
      bannerHost.replaceChildren();
      renderBackupBanner();
    });
    const backupNow = el("button", { type: "button", class: "hub-set-btn", text: "Экспорт .zip", title: "Копия всех модулей и зашифрованных сейфов", "data-testid": "hub-backup-now" });
    backupNow.addEventListener("click", () => { void runUsbExport(backupNow); });
    const importBtn = el("button", { type: "button", class: "hub-set-btn", text: "Импорт .zip", title: "Восстановление данных из архива", "data-testid": "hub-import-open" });
    const fileInput = el("input", { type: "file", accept: ".zip,application/zip", hidden: true });
    importBtn.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", () => { void previewBackupImport(fileInput.files?.[0]); });
    const pair = el("div", { class: "hub-set-pair settings-btn-grid" });
    pair.append(backupNow, importBtn, fileInput);
    usbIncludeBooks = false;
    const booksBox = el("input", { type: "checkbox", "data-testid": "usb-include-books" });
    booksBox.addEventListener("change", () => { usbIncludeBooks = booksBox.checked; });
    const booksLine = el("label", { class: "hub-set-check" });
    booksLine.append(booksBox, el("span", { text: "Включить файлы книг EN (OPFS, увеличит размер архива)" }));
    cloudCard.append(row("Синхронизация", cloudChip), row("Напоминание о бэкапе", interval), el("p", { class: "hub-muted hub-set-help", text: "Архив охватывает настройки, прогресс, заметки, слова и свои звуки. Файлы книг EN включаются по галочке ниже." }), booksLine, pair, el("p", { class: "hub-muted hub-set-help", text: "Сейф и секреты без E2E-облака остаются на устройстве, а в архив попадают только зашифрованными. Аудиофайлы книг (.m4b) в архив не входят." }));

    cloudCard.append(
      (() => { const f = fold("Офлайн-пакеты и авиарежим", "hub-set-offline"); f.dataset.section = "hub-sec-offline"; adopt("offline-panel", f); adopt("settings-packs", f); return f; })(),
      (() => { const f = fold("Словарь (JSON / Anki / Excel) и диагностика", "hub-set-dict"); adopt("settings-dict-tools", f); return f; })()
    );

    /* 3. ИИ-репетитор и ключи */
    const aiCard = el("section", { class: "hub-set-card hub-set-ai-card", "data-testid": "hub-set-ai", "data-section": "hub-sec-ai" });
    adopt("settings-group-ai", aiCard);

    /* 5. Справка */
    const helpCard = card("Справка и руководство", "hub-set-help-card"); helpCard.dataset.section = "hub-sec-help";
    adopt("btn-open-guide", helpCard);

    body.append(uiCard, remindCard, soundCard, aiCard, cloudCard, helpCard);

    /* 6. Обслуживание и версия — строго последняя карточка перед футером. */
    const maintHost = el("section", { class: "hub-set-card hub-set-maint settings-card", "data-section": "hub-sec-maint" });
    adopt("settings-maintenance", maintHost);
    const storageLine = el("p", { class: "hub-storage-status", "data-testid": "hub-storage-status", text: "Проверяю защиту хранилища…" });
    const protectBtn = el("button", {
      type: "button", class: "hub-persist-btn", "data-testid": "hub-persist-btn",
      text: "Защитить хранилище", hidden: true
    });
    const updateStorageStatus = async () => {
      try {
        const status = await readStorageStatus();
        storageLine.textContent = status.protection?.label || status.line;
        protectBtn.hidden = status.persisted !== false;
      } catch {
        storageLine.textContent = "Статус защиты недоступен в этом браузере";
        protectBtn.hidden = true;
      }
    };
    protectBtn.addEventListener("click", async () => {
      protectBtn.disabled = true;
      try {
        const persisted = await ensurePersistentStorage({ force: true });
        await updateStorageStatus();
        notify(persisted ? "Хранилище защищено от автоочистки" : "Браузер пока не защитил хранилище");
      } catch {
        notify("Не удалось защитить хранилище");
      } finally {
        protectBtn.disabled = false;
      }
    });
    const trashOpen = el("button", {
      type: "button", class: "hub-trash-open", "data-testid": "hub-trash-open", text: "Корзина · пусто"
    });
    trashOpen.addEventListener("click", () => openTrashDialog());
    const diagBtn = el("button", { type: "button", class: "hub-diagnostics-open", text: "Диагностика данных и бэкапа", "data-testid": "hub-data-diagnostics" });
    diagBtn.addEventListener("click", () => openDataDiagnostics());
    maintHost.append(el("h3", { text: "Данные и бэкап" }), storageLine, protectBtn, trashOpen, diagBtn);
    void updateStorageStatus();
    body.append(maintHost);
    const settingsFooter = createAppFooter(document);
    settingsFooter.classList.add("hub-settings-footer");
    body.append(settingsFooter);

    settingsDialog.append(head, body);
    document.body.append(settingsDialog);
    refreshTrashSettingsLabel();
    settingsDialog.addEventListener("close", () => { release(); settingsDialog?.remove(); settingsDialog = null; });
    settingsDialog.showModal();
    calmFocus(settingsDialog);
    if (wanted) scrollHubSettingsTo(wanted);
    return settingsDialog;
  }

  /* v4.4: единый восстановитель архива. Возвращает честные счётчики, а не «частично». */
  async function restoreBackupArchive(archive, names) {
    let records = 0, modules = 0;
    const bump = count => { if (count > 0) { records += count; modules += 1; } };
    try { await loadAllBackupProviders(); } catch { /* работаем с тем, что зарегистрировано */ }
    if (names.includes("hub_prefs.json")) {
      try {
        const data = await archive.json("hub_prefs.json");
        let touched = 0;
        for (const [field,key] of [["typography","hub_typography_v1"],["newsPrefs","hub_news_prefs_v1"],["plannerPrefs","hub_planner_prefs_v1"],["notesPrefs","hub_notes_prefs_v1"]]) {
          if(data?.[field]) { const value=field === "typography"?normalizeTypography(data[field]):normalizeModulePrefs(field.replace("Prefs",""),data[field]); localStorage.setItem(key,JSON.stringify(value)); if(field === "typography")applyTypography(value); touched++; }
        }
        if (data?.moduleThemes) { state.themes = normalizeModuleThemes(data.moduleThemes); persistThemes(); touched += 1; }
        if (data?.moduleModes) { state.modes = normalizeModuleModes(data.moduleModes); persistModes(); touched += 1; }
        /* v5.6 (P0-02): строку "open" | "daily" | "off" восстанавливаем дословно; boolean — только легаси. */
        if (data?.dailyQuote != null) {
          const raw = data.dailyQuote;
          const next = raw === "open" || raw === "daily" || raw === "off" ? raw
            : (typeof raw === "boolean" ? (raw ? "open" : "off") : null);
          if (next) { writeJsonLS("hub_daily_quote_pref", next); touched += 1; }
        }
        if (typeof data?.fullscreenQuote === "boolean") {
          try { localStorage.setItem(FULLSCREEN_QUOTE_LS, data.fullscreenQuote ? "1" : "0"); touched += 1; } catch { /* приватный режим */ }
        }
        if (typeof data?.pulseHidden === "boolean") {
          try { localStorage.setItem(PULSE_HIDDEN_LS, data.pulseHidden ? "1" : "0"); touched += 1; } catch { /* приватный режим */ }
        }
        /* v5.41: Атмосфера, переключатели «Пульса», режим дат, журнал фокуса и избранное — из архива. */
        if (data?.ambience && typeof data.ambience === "object") {
          for (const [key, target] of [["presets", "hub_ambience_presets_v1"], ["mix", "hub_ambience_mix_v1"], ["volume", "hub_ambience_volume_v1"], ["duck", "hub_ambience_duck_v1"], ["layerGain", "hub_ambience_layer_gain_v1"], ["customMixes", "hub_ambient_custom_mixes_v1"], ["studioMix", "hub_ambient_studio_mix_v1"]]) {
            if (data.ambience[key] !== undefined) { writeJsonLS(target, data.ambience[key]); touched += 1; }
          }
        }
        for (const [field, key] of [["habitsDateMode", "hub_habits_datemode_v1"], ["focusLog", "hub_focus_log_v1"], ["focusAutoplay", "hub_focus_autoplay_v1"], ["ambientFavs", "hub_ambient_favs_v1"], ["weatherCity", "hub_weather_city_v1"], ["gentleEnglish", "hub_gentle_english_v1"]]) {
          if (data?.[field] !== undefined && data[field] !== null) { writeJsonLS(key, data[field]); touched += 1; }
        }
        for (const [field, key] of [["pulseOpen", "hub_pulse_open_v1"], ["pulseMoney", "hub_pulse_money_v1"], ["pulseMode", "hub_pulse_mode_v1"], ["pulseMath", "hub_pulse_math_v1"]]) {
          if (typeof data?.[field] === "boolean") {
            try { localStorage.setItem(key, data[field] ? "1" : "0"); touched += 1; } catch { /* приватный режим */ }
          }
        }
        touched += applyUsbExtraPrefs(data);
        refreshQuoteCards();
        applyTheme(state.moduleId || "hub");
        bump(touched);
      } catch { /* повреждённый файл настроек не мешает остальным */ }
    }
    if (names.includes("hub_roadmap.json")) {
      try {
        const data = await archive.json("hub_roadmap.json");
        /* v5.76 (P1-2): архив не заменяет локальную карту целиком. Слияние
           сохраняет отметки, сделанные после последнего бэкапа. */
        let localRoadmap = null;
        try { localRoadmap = JSON.parse(localStorage.getItem("hub_roadmap_v1") || "null"); } catch { localRoadmap = null; }
        const merged = localRoadmap && data ? mergeSyncPayload("roadmap", localRoadmap, data) : (data || localRoadmap);
        writeJsonLS("hub_roadmap_v1", merged);
        const days = Array.isArray(merged?.days) ? merged.days.length : 0;
        bump(Math.max(1, days));
      } catch { /* повреждённый roadmap пропускаем */ }
    }
    if (names.includes("ear_app_data.json")) {
      try {
        const data = await archive.json("ear_app_data.json");
        if (typeof app?.srs?.importFullBackup === "function") bump(importResultCount(await app.srs.importFullBackup(data)));
        else bump(1);
      } catch { /* данные ридера восстановятся при следующем импорте */ }
    }
    /* v5.6 (P0-02): восстанавливаем ВСЕ зарегистрированные провайдеры, а не только из списка секций. */
    const sectionIds = new Set(BACKUP_SECTIONS);
    const providerIds = [...sectionIds, ...[...getBackupProviders().keys()].filter(id => !sectionIds.has(id))];
    for (const id of providerIds) {
      const file = backupEntryName(id);
      if (!names.includes(file)) continue;
      const provider = getBackupProvider(id);
      if (!provider?.importFn) continue;
      try {
        const payload = await archive.json(file);
        bump(importResultCount(await provider.importFn(payload)));
      } catch { /* один модуль не должен ломать восстановление остальных */ }
    }
    /* v5.41: фото скидочных карт (card_images/<id>.img) возвращаются вместе с архивом. */
    if (names.some(name => name.startsWith("card_images/"))) {
      try {
        const vf = await import("./vault_files.js");
        const mimes = new Map();
        if (names.includes("card_images/index.json")) {
          try {
            const index = await archive.json("card_images/index.json");
            for (const item of Array.isArray(index?.files) ? index.files : []) {
              if (item?.id && item?.mime) mimes.set(String(item.id), String(item.mime));
            }
          } catch { /* индекс необязателен */ }
        }
        const images = [];
        for (const name of names) {
          const m = /^card_images\/([A-Za-z0-9_-]+)\.img$/.exec(name);
          if (!m) continue;
          try {
            const bytes = new Uint8Array(await (await archive.blob(name)).arrayBuffer());
            if (bytes.length) images.push({ id: m[1], bytes, mime: mimes.get(m[1]) || "image/jpeg" });
          } catch { /* одно фото не ломает остальные */ }
        }
        bump(await vf.importCardImagesFromBackup(images));
      } catch { /* фото карт восстановятся при следующем импорте */ }
    }
    /* v4.6 (P1-1): зашифрованные файлы Сейфа (vault_files/<id>.enc) возвращаются на устройство как есть. */
    if (names.some(name => name.startsWith("vault_files/"))) {
      try {
        const vf = await import("./vault_files.js");
        bump(await vf.restoreEncryptedFilesFromArchive(archive));
      } catch { /* файлы Сейфа восстановятся при следующем импорте */ }
    }
    /* v5.87 (P1-17/P1-18): свои звуки и (если были в архиве) файлы книг EN.
       Старые архивы без этих файлов проходят как раньше. */
    try { bump(await restoreAmbientLoopsFromArchive(archive, names)); } catch { /* звуки восстановятся при следующем импорте */ }
    let books = null;
    try {
      books = await restoreEnBooksFromArchive(archive, names, app?.storage);
      bump(books.restored.length);
      if (books.restored.length) {
        await app?.library?.render?.();
        for (const book of books.restored) document.dispatchEvent(new CustomEvent("ear:localbookschange", { detail: { action: "import", book } }));
      }
    } catch { /* книги можно импортировать вручную на Полке */ }
    return { records, modules, restartNeeded: modules > 0, books };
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
    const dialog = el("dialog", { class: "hub-settings-dialog", id: "hub-import-preview-dialog", "aria-label": "Импорт архива" });
    bindBackdropClose(dialog);
    const head = el("div", { class: "sheet-heading" });
    const closeBtn = el("button", { type: "button", text: "Закрыть" });
    closeBtn.addEventListener("click", () => dialog.close());
    head.append(el("h2", { text: "Содержимое архива" }), closeBtn);
    /* v4.6 (P3-10): архив из более новой схемы — честное предупреждение до восстановления. */
    let manifest = null;
    if (names.includes("manifest.json")) { try { manifest = await archive.json("manifest.json"); } catch { manifest = null; } }
    const compat = checkBackupCompat(manifest);
    const list = el("ul", { class: "hub-zip-list" });
    for (const name of names.slice(0, 24)) list.append(el("li", { text: name }));
    const restore = el("button", { type: "button", class: "hub-quote-primary", text: "Восстановить" });
    restore.addEventListener("click", () => {
      restore.disabled = true;
      restore.textContent = "Восстанавливаю…";
      void (async () => {
        /* v4.4 (P0-2/P1-11): восстановление проходит по ВСЕМ 12 секциям архива и реально
           вызывает importFn каждого модуля. Раньше восстанавливались только Roadmap и настройки. */
        const summary = await restoreBackupArchive(archive, names);
        restore.textContent = summary.records
          ? `Восстановлено ${summary.records} записей в ${summary.modules} модулях`
          : "В архиве нет данных для восстановления";
        notify(summary.records
          ? `Восстановлено ${summary.records} записей в ${summary.modules} модулях.`
          : "В архиве нет данных для восстановления.");
        if (summary.restartNeeded) notify("Откройте восстановленные модули заново, чтобы увидеть данные.");
        if (summary.books?.failed) notify(`Не удалось восстановить книг EN: ${summary.books.failed}. Их можно импортировать на Полке.`);
      })();
    });
    if (!compat.ok) {
      restore.textContent = "Всё равно восстановить";
      dialog.append(head, el("p", { class: "hub-banner-warn vault-error", role: "alert", text: compat.message }));
      notify(compat.message);
    } else dialog.append(head);
    dialog.append(el("p", { class: "hub-muted", text: `Файлов: ${names.length}` }), list, restore);
    document.body.append(dialog);
    dialog.addEventListener("close", () => dialog.remove());
    dialog.showModal();
  }

  /* ---------- Открытие/закрытие ---------- */
  /* v5.59: неактивная оболочка ридера не участвует в слое Хаба.
     Изолируем её целиком (inert + aria-hidden), но НЕ размонтируем:
     <audio> и текущая позиция чтения продолжают жить как есть. */
  const READER_SHELL_FLAG = "data-v559-isolated";
  function setReaderShellIsolated(isolated) {
    const shell = document.getElementById("app");
    if (!(shell instanceof HTMLElement)) return;
    const already = shell.getAttribute(READER_SHELL_FLAG) === "on";
    if (isolated) {
      shell.setAttribute(READER_SHELL_FLAG, "on");
      shell.setAttribute("aria-hidden", "true");
      shell.inert = true;
      return;
    }
    if (!already) return;
    shell.removeAttribute(READER_SHELL_FLAG);
    shell.removeAttribute("aria-hidden");
    shell.inert = false;
  }
  function openHub() {
    /* v5.41 (P0): из ярлыка Android Хаб не рисуется поверх открытого модуля — сначала честно закрываем модуль. */
    if (state.moduleId) { void closeModule(); return; }
    if (state.open) return;
    leaveModuleLifecycle();
    if (document.documentElement.dataset.module !== "hub") state.readerTheme = document.documentElement.dataset.theme || state.readerTheme;
    state.open = true;
    buildLauncher();
    renderBackupBanner();
    renderHomeScreenBanner();
    applyTheme("hub");
    backdrop.hidden = false;
    backdrop.setAttribute("aria-hidden", "false");
    document.body.classList.add("hub-open");
    /* v5.59: Хаб — активный слой, оболочка ридера целиком изолирована. */
    setReaderShellIsolated(true);
    void animateIn(backdrop.firstElementChild);
    const first = backdrop.querySelector(".hub-tile");
    if (keyboardInput && first instanceof HTMLElement) first.focus({ preventScroll: true });
    else calmFocus(backdrop);
    void enqueueLocalSections({ force: true });
  }

  function closeHub() {
    if (moduleHost.hidden === false) { void closeModule(); return; }
    /* v5.41: возврат в Книгу EN обрывает активный голосовой ввод Quick Capture. */
    try { quickApi?.stopVoice?.(); } catch { /* распознавание уже остановлено */ }
    closeSyncPopover();
    state.open = false;
    backdrop.hidden = true;
    backdrop.setAttribute("aria-hidden", "true");
    backdrop.replaceChildren();
    bannerHost = el("div", { class: "hub-banner-host" });
    usbCompactHost = el("div", { class: "hub-usb-compact-host" });
    document.body.classList.remove("hub-open");
    /* v5.59: возврат в ридер — оболочка снова живая для фокуса, скринридера и тапов. */
    setReaderShellIsolated(false);
    applyReaderAppearance();
  }

  async function openModule(moduleId, options = {}) {
    /* v5.41 (P0): у каждого открытия свой номер — поздний ответ загрузчика не оставит зомби-модуль. */
    const seq = ++mountSeq;
    const prev = state.moduleInstance;
    if (prev) {
      state.moduleInstance = null;
      try { await prev.mod?.unmount?.(); } catch { /* модуль не должен блокировать переключение */ }
      if (seq !== mountSeq) return;
    }
    /* v5.34: открытие модуля всегда обрывает голосовой ввод Quick Capture. */
    try { quickApi?.stopVoice?.(); } catch { /* распознавание уже остановлено */ }
    const module = HUB_MODULES_BY_ID[moduleId];
    if (!module) return;
    /* v5.41: читалка (Книга EN) живёт вне Hub-хоста — открываем её напрямую, без MODULE_LOADERS. */
    if (module.kind === "reader") {
      if (!moduleHost.hidden) await closeModule();
      enterModuleLifecycle(module.id);
      closeHub();
      return;
    }
    if (!module.entry || !MODULE_LOADERS[module.entry]) return;
    enterModuleLifecycle(moduleId);
    backdrop.hidden = true;
    state.open = false;
    state.moduleId = moduleId;
    state.lastModuleId = moduleId;
    document.body.classList.remove("hub-open");
    /* v5.59: модуль рисуется над Хабом — ридер по-прежнему изолирован. */
    setReaderShellIsolated(true);
    applyTheme(moduleId);
    moduleHost.hidden = false;
    const container = el("div", { class: "hub-module-container", id: "hub-module-" + moduleId });
    moduleHost.replaceChildren(container);
    const ctx = {
      app,
      moduleId,
      module,
      hub: api,
      theme: () => effTheme(moduleId),
      setTheme: themeId => setTheme(moduleId, themeId),
      mode: () => effMode(moduleId),
      setMode: mode => setMode(moduleId, mode),
      toggleMode: () => toggleMode(moduleId),
      cycleTheme: () => cycleTheme(moduleId),
      close: () => closeModule(),
      backToHub: () => closeModule(),
      openModule: async nextId => { await closeModule(); await openModule(nextId); },
      launchTab: typeof options.tab === "string" ? options.tab : "",
      launchOptions: options,
      notify
    };
    try {
      const loader = MODULE_LOADERS[module.entry];
      const mod = moduleCache.get(module.entry) || await loader();
      moduleCache.set(module.entry, mod);
      if (typeof mod.mount !== "function") throw new Error("Модуль не экспортирует mount().");
      await mod.mount(container, ctx);
      /* v5.6 (P1-06): пользователь уже открыл другой модуль — аккуратно снимаем устаревший. */
      if (seq !== mountSeq) { try { await mod.unmount?.(); } catch { /* модуль не смонтирован */ } return; }
      state.moduleInstance = { mod, container };
    } catch (error) {
      container.replaceChildren(el("div", { class: "hub-module-error" },
        el("p", { text: "Модуль не открылся: " + (error?.message || "неизвестная ошибка") }),
        el("button", { type: "button", text: "← Хаб", onclick: () => closeModule() })));
    }
  }

  async function closeModule() {
    /* v5.41 (P0): сдвигаем счётчик — незавершённый openModule() сам размонтируется, а не утечёт. */
    ++mountSeq;
    /* v5.20: запоминаем Атмосферу до размонтирования модуля. */
    const closingModuleId = state.moduleId;
    const ambienceApi = globalThis.earAmbience;
    const ambienceBefore = typeof ambienceApi?.snapshot === "function" ? ambienceApi.snapshot() : null;
    const instance = state.moduleInstance;
    state.moduleInstance = null;
    try {
      if (instance?.mod?.unmount) await instance.mod.unmount();
    } catch { /* модуль не должен блокировать возврат */ }
    moduleHost.hidden = true;
    moduleHost.replaceChildren();
    state.moduleId = "";
    leaveModuleLifecycle(closingModuleId);
    document.documentElement.dataset.module = "hub";
    applyTheme("hub");
    state.open = true;
    buildLauncher();
    /* v5.6 (P1-06): баннеры возвращаются вместе с Хабом, иначе после модуля они исчезали. */
    renderBackupBanner();
    renderHomeScreenBanner();
    backdrop.hidden = false;
    backdrop.setAttribute("aria-hidden", "false");
    document.body.classList.add("hub-open");
    setReaderShellIsolated(true);
    /* v5.3 (RED-10): возвращаем клавиатурный фокус на плитку закрытого модуля. */
    const tile = state.lastModuleId ? document.getElementById("hub-tile-" + state.lastModuleId) : null;
    if (keyboardInput && tile instanceof HTMLElement) tile.focus({ preventScroll: true });
    else calmFocus(backdrop);
    /* v5.20: если размонтирование модуля погасило Атмосферу — возвращаем её. */
    if (ambienceBefore?.mix?.length && typeof ambienceApi?.resume === "function") {
      try {
        const after = typeof ambienceApi.snapshot === "function" ? ambienceApi.snapshot() : null;
        if (!after?.mix?.length) ambienceApi.resume(ambienceBefore.mix);
      } catch { /* звук не блокирует возврат */ }
    }
    /* v5.41: возврат из модуля отправляет локальные правки, даже если Хаб не был открыт. */
    void enqueueLocalSections({ force: true });
  }

  /* v5.34: контроллер быстрого ввода. Модули подтягиваются только по клику «Записать». */
  quickApi = mountQuickCapture(quickHost, {
    notify,
    onClose: hideQuickCaptureSheet,
    icon: (name, size) => createUiIcon(name, size),
    playback,
    diag: recordDiagEvent,
    onSaved: () => { refreshPulseCard(); },
    /* v5.46: привычки и словарь подгружаются только когда режим реально нужен. */
    listHabits: async todayIso => {
      try {
        const mod = await import("./modules/habits.js");
        return await mod.listActiveHabitsForQuickCapture(todayIso);
      } catch { return []; }
    },
    stepHabit: async (habit, delta) => {
      try {
        const mod = await import("./modules/habits.js");
        return await mod.stepHabitProgress(habit, mod.habitDateISO(), delta);
      } catch (error) { return { ok: false, error: error?.message || "привычка недоступна" }; }
    },
    lookupWord: async word => {
      const dict = app?.dictionary;
      if (!dict || typeof dict.lookupWord !== "function") return null;
      try { await dict.ready; } catch { /* словарь ответит как сможет */ }
      try { return await dict.lookupWord(word, { includeRu: true, includeExt: false }); } catch { return null; }
    },
    saveWordCard: async card => {
      const dict = app?.dictionary;
      if (!dict || typeof dict.saveCard !== "function") throw new Error("словарь ещё загружается");
      return dict.saveCard(card);
    },
    /* v5.84: «Быстрый захват» кладёт слово в единую очередь двух баз —
       частотность решает, попадёт ли оно сразу в активное изучение. */
    enqueueUnknownWord: async payload => {
      const srs = app?.srs;
      if (!srs || typeof srs.enqueueUnknownWord !== "function") return { ok: false, status: "unavailable" };
      return srs.enqueueUnknownWord(payload);
    },
    openTranslator: () => { void openModule("translator"); }
  });

  /* v5.46: жест на подвал и слушатель обновления оболочки ставятся один раз. */
  installDiagAccess();

  /* ---------- Публичный API ---------- */
  const api = {
    open: openHub,
    close: closeHub,
    isOpen: () => state.open,
    get moduleId() { return state.moduleId || ""; },
    modules: HUB_MODULES,
    groups: HUB_GROUPS,
    getModuleTheme: id => effTheme(id),
    readerAppearance,
    applyReaderAppearance,
    setModuleTheme: (id, themeId) => setTheme(id, themeId),
    getModuleMode: id => effMode(id),
    setModuleMode: (id, mode) => setMode(id, mode),
    toggleModuleMode: id => toggleMode(id),
    get themes() { return { ...state.themes }; },
    get modes() { return { ...state.modes }; },
    showDailyQuote,
    closeDailyQuote: () => closeQuote(true),
    openModule,
    closeModule,
    openSearch: openHubSearch,
    cloud,
    registerBackupProvider,
    exportBackup: () => runUsbExport(null),
    openSettings: openHubSettings,
    destroy() {
      backdrop.remove();
      quoteLayer.remove();
      moduleHost.remove();
      /* v5.41: распознавание и таймеры Quick Capture снимаются вместе с Хабом. */
      try { quickApi?.destroy?.(); } catch { /* уже снят */ }
      settingsDialog?.remove();
      try { unsubNow(); clearInterval(nowTimer); clearInterval(syncTimer); clearInterval(cloudSectionTimer); } catch { /* уже снято */ }
      try { dayWatcher?.stop(); dayWatcher = null; } catch { /* уже снято */ }
      /* v5.57: погодный лист, поиск и сетевые запросы снимаются вместе с Хабом. */
      try { if (weatherCityTimer) clearTimeout(weatherCityTimer); weatherCityTimer = 0; } catch { /* уже снято */ }
      try { weatherCityAbort?.abort(); } catch { /* уже снято */ }
      try { weatherFetchAbort?.abort(); } catch { /* уже снято */ }
      try { weatherDialog?.remove(); weatherDialog = null; } catch { /* уже снято */ }
      try { if (hubSearchTimer) clearTimeout(hubSearchTimer); hubSearchTimer = 0; } catch { /* уже снято */ }
      try { hubSearchDialog?.remove(); hubSearchDialog = null; hubSearchIndex = null; hubSearchLoading = null; } catch { /* уже снято */ }
      try { unsubSyncBus(); } catch { /* уже снято */ }
      /* v5.6 (P1-06): все глобальные слушатели Хаба снимаются одним abort(). */
      try { hubAbort.abort(); } catch { /* окружение без AbortController */ }
    }
  };

  cloud.subscribe(() => {
    /* v5.41: честный конфликт аккаунтов — диалог и янтарный статус вместо тихого «Синхронизировано». */
    if (cloud.accountMismatch) { try { openAccountConflict(); } catch { /* диалог не критичен */ } }
    if (cloudChip.isConnected) refreshCloudChip();
    void refreshSyncChip();
  });
  void cloud.completeRedirect().catch(() => {});

  const trigger = document.getElementById("btn-open-hub");
  if (trigger) trigger.addEventListener("click", () => openHub());

  const onEscape = event => {
    if (event.defaultPrevented) return;
    if (event.key !== "Escape") return;
    /* v5.82 (POLISH-1): открытая Атмосфера — отдельный верхний слой. Её Escape
       не должен доходить до Хаба и закрывать оверлей за листом. */
    if (document.body.classList.contains("ambience-open") ||
        document.querySelector('[data-testid="ambience-sheet"]:not([hidden]), .ambience-sheet:not([hidden]), [data-ambience-sheet]:not([hidden])')) return;
    /* Открытая модалка внутри модуля закрывается сама: не уводим пользователя из модуля. */
    if (document.querySelector("dialog[open]")) return;
    /* v5.59: быстрая запись — верхний слой Хаба. Escape гасит только её. */
    if (!quickOverlay.hidden) { event.preventDefault(); closeQuickCaptureSheet(); return; }
    /* v5.41: Escape сначала гасит поповер синка — и только потом закрывает Хаб. */
    if (syncPopover && !syncPopover.hidden) { event.preventDefault(); closeSyncPopover(); return; }
    if (!quoteLayer.hidden) { event.preventDefault(); closeQuote(true); }
    else if (!moduleHost.hidden) { event.preventDefault(); void closeModule(); }
    else if (state.open) { event.preventDefault(); closeHub(); }
  };
  document.addEventListener("keydown", onEscape, globalOpts());

  let lastSettingsTheme = "";
  const onSettingsChange = event => {
    const picked = event?.detail?.theme;
    if (picked && THEME_IDS.includes(picked)) {
      state.readerTheme = picked;
      /* v5.2: выбор темы в Профиле при единой теме меняет тему всех модулей (после первого события). */
      const previous = lastSettingsTheme;
      lastSettingsTheme = picked;
      if (previous && picked !== previous && unifiedOn() && !state.moduleId) setThemeEverywhere(picked);
    }
    if (!state.open && !state.moduleId) applyReaderAppearance();
  };
  document.addEventListener("ear:settingschange", onSettingsChange, globalOpts());
  try { lastSettingsTheme = app?.settings?.theme || ""; } catch { lastSettingsTheme = ""; }
  if (!state.open && !state.moduleId) applyReaderAppearance();

  /* Переход между модулями изнутри (например, «Читать по-русски» из EN-ридера). */
  const onOpenModule = event => {
    const moduleId = event?.detail?.moduleId;
    if (!moduleId) return;
    void openModule(moduleId);
  };
  document.addEventListener("ear:openmodule", onOpenModule, globalOpts());

  /* Новая книга — повод показать «Цитату дня», если выбран режим «При каждом открытии». */
  const onBookChange = () => {
    /* v5.6 (P1-06): одно событие ear:bookchange — и цитата, и просьба о постоянном хранилище. */
    void ensurePersistentStorage().catch(() => {});
    if (state.open) return;
    if (launchAction || reminderLaunch) return;
    try { showDailyQuote(); } catch { /* цитата не должна мешать чтению */ }
  };
  document.addEventListener("ear:bookchange", onBookChange, globalOpts());

  /* ===== v5.61: напоминания в телефоне =====
     30-секундный планировщик читает дела Планнера и привычки, доставляет
     уведомление через service worker и умеет «Готово» / «+15 мин». */
  const reminderStorage = () => {
    try { return globalThis.localStorage || null; } catch { return null; }
  };
  const reminderPermissionState = () => (typeof globalThis.Notification === "function" ? globalThis.Notification.permission : "unsupported");
  let reminderScanBusy = false;
  const reminderScan = () => {
    if (quietModeOn() || reminderScanBusy) return;
    reminderScanBusy = true;
    void runReminderScan({
      storage: reminderStorage(),
      permission: reminderPermissionState(),
      getRegistration: () => readyServiceWorkerRegistration(),
      toast: message => notify(message)
    }).catch(() => { /* напоминания не ломают Хаб */ }).finally(() => { reminderScanBusy = false; });
  };
  const reminderPermission = async () => {
    try {
      if (typeof globalThis.Notification !== "function") return "unsupported";
      if (globalThis.Notification.permission === "granted") return "granted";
      if (globalThis.Notification.permission === "denied") return "denied";
      return await globalThis.Notification.requestPermission();
    } catch { return "unsupported"; }
  };
  /* Разрешение спрашиваем только по явному жесту: включили напоминание или тумблер. */
  document.addEventListener("ear:reminder-permission", () => { void reminderPermission(); }, globalOpts());
  /* «В календарь (.ics)» — файл, который переживает Android Doze. */
  function downloadIcs(text, filename) {
    try {
      const blob = new Blob([text], { type: "text/calendar;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch { /* уже отозван */ } }, 4000);
    } catch { notify("Этот браузер не смог сохранить файл календаря."); }
  }
  document.addEventListener("ear:task-ics", event => {
    const task = event?.detail?.task;
    const text = buildTaskIcs(task);
    if (!text) { try { notify?.("У дела нет даты — календарю нечего добавить."); } catch { /* без тоста */ } return; }
    downloadIcs(text, "ear-" + String(task?.date || "task") + ".ics");
  }, globalOpts());
  document.addEventListener("ear:habit-ics", event => {
    const text = buildHabitIcs(event?.detail?.habit);
    if (!text) { notify("Сначала укажите время напоминания привычки."); return; }
    downloadIcs(text, "monolith-habit.ics");
  }, globalOpts());
  /* «Готово» из уведомления: пишем в базу модуля, ставим в очередь облака, обновляем «Пульс». */
  document.addEventListener("ear:reminder-done", event => {
    const detail = event?.detail;
    if (!detail || (detail.kind !== "task" && detail.kind !== "habit")) return;
    detail.promise = completeReminderTarget(detail, {
      loadPlanner: () => import("./modules/planner.js"),
      loadHabits: () => import("./modules/habits.js"),
      enqueuePlanner: () => enqueueLocalSections({ force: true }),
      enqueueHabits: payload => { if (cloud.uid && !cloud.isPaused?.()) cloud.enqueue("habits", payload); },
      refresh: () => { refreshPulseCard(); refreshRhythmRow(); }
    });
  }, globalOpts());
  /* Переход к нужному разделу по нажатию на уведомление. */
  async function openReminderTarget(kind, id) {
    for (const dialog of document.querySelectorAll("dialog.hub-settings-dialog[open]")) {
      if (kind === "english" && dialog.classList.contains("hub-studio")) continue;
      try { dialog.close(); } catch { /* уже закрыт */ }
    }
    if (kind === "english") {
      if (document.querySelector('dialog.hub-studio[open]')) return;
      if (state.moduleId) await closeModule();
      openHub();
      openEnglishStudio();
      return;
    }
    if (kind === "task") { await openModule("planner"); return; }
    if (kind === "habit") { await openModule("habits", id ? { highlightHabitId: id } : {}); return; }
    if (kind === "vault") {
      try { globalThis.__hubVaultTab = "docs"; } catch { /* глобальный флаг не критичен */ }
      await openModule("vault", { tab: "docs" });
    }
  }
  const handleReminderRequest = request => applyReminderAction(request, {
    storage: reminderStorage(),
    complete: async detail => {
      const payload = { ...detail };
      try { document.dispatchEvent(new CustomEvent("ear:reminder-done", { detail: payload })); } catch { /* без события */ }
      return payload.promise;
    },
    openTarget: openReminderTarget,
    toast: message => notify(message)
  }).catch(() => ({ status: "failed" }));
  try {
    globalThis.navigator?.serviceWorker?.addEventListener?.("message", event => {
      const data = event?.data;
      if (!data || data.type !== "REMINDER_ACTION") return;
      const detail = data.detail && typeof data.detail === "object" ? data.detail : {};
      void handleReminderRequest({
        action: String(data.action || "open"),
        kind: String(detail.kind || data.kind || ""),
        id: String(detail.id || data.id || ""),
        key: String(detail.key || ""),
        time: String(detail.time || "")
      });
    }, globalOpts());
    globalThis.navigator?.serviceWorker?.startMessages?.();
  } catch { /* service worker недоступен */ }
  reminderScanRef = reminderScan;
  reminderScan();
  const reminderTimer = setInterval(reminderScan, REMINDER_CLOCK_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") reminderScan();
  }, globalOpts());
  try { globalThis.addEventListener?.("pagehide", () => clearInterval(reminderTimer), globalOpts()); } catch { /* уже закрыто */ }
  try { hubAbort.signal.addEventListener("abort", () => clearInterval(reminderTimer), { once: true }); } catch { /* уже снят */ }

  /* v4.7/v5.6: шина hub:link — модули просят Хаб сохранить цитату или заметку.
     Обещание кладём в detail.promise, чтобы вызывающий модуль показал честный результат. */
  const onHubLink = event => {
    const detail = event?.detail;
    if (!detail || !detail.type) return;
    if (detail.type === "inspiration") {
      detail.promise = import("./modules/inspiration.js")
        .then(mod => mod.addInspirationFromBook(detail.payload || {}))
        .catch(() => null);
    } else if (detail.type === "note") {
      detail.promise = import("./modules/notes.js")
        .then(mod => mod.addNoteFromLink(detail.payload || {}, { cloud }))
        .catch(() => null);
    }
  };
  window.addEventListener("hub:link", onHubLink, globalOpts());
  /* v5.7: быстрые переходы между модулями (Беглая речь → Произношение, Профиль → SRS). */
  window.addEventListener("hub:focuschange", event => { focusSnapshot = event?.detail || null; paintFocusPill(); }, globalOpts());
  window.addEventListener("hub:open-settings", event => { openHubSettings(event?.detail?.section || ""); }, globalOpts());
  /* v5.58: Ctrl+K / Cmd+K открывает единый офлайн-поиск, пока Хаб открыт. */
  const onHubSearchShortcut = event => {
    if (!state.open) return;
    const key = String(event.key || "").toLocaleLowerCase("en");
    if (!(event.ctrlKey || event.metaKey) || key !== "k" || event.altKey) return;
    event.preventDefault();
    openHubSearch();
  };
  document.addEventListener("keydown", onHubSearchShortcut, globalOpts());
  window.addEventListener("hub:open-module", event => {
    const detail = event?.detail || {};
    const id = detail.id || detail.moduleId;
    if (!id) return;
    const options = {};
    if (typeof detail.tab === "string") options.tab = detail.tab;
    if (typeof detail.phonemeId === "string") options.phonemeId = detail.phonemeId;
    if (typeof detail.word === "string") options.word = detail.word;
    if (typeof detail.ipa === "string") options.ipa = detail.ipa;
    if (typeof detail.openSheet === "boolean") options.openSheet = detail.openSheet;
    if (typeof detail.highlightHabitId === "string") options.highlightHabitId = detail.highlightHabitId;
    void openModule(id, options);
  }, globalOpts());

  /* v4.6 (P1-3): просим браузер не очищать хранилище — один раз на старте и после смены книги. */
  setTimeout(() => { void ensurePersistentStorage().catch(() => {}); }, 2500);

  /* Первый запуск календарных суток: атмосферная карточка поверх ридера. */
  if (typeof window !== "undefined") {
    setTimeout(() => {
      /* ждём проверенные цитаты не дольше 600 мс — затем показываем то, что есть */
      Promise.race([verifiedReady, new Promise(resolve => setTimeout(resolve, 600))]).finally(() => {
        if (launchAction || reminderLaunch) return;
        try { showDailyQuote(); } catch { /* цитата не должна мешать запуску */ }
      });
    }, 300);
  }

  /* Приложение открыто из уведомления: выполняем действие один раз и чистим адрес. */
  if (reminderLaunch && typeof window !== "undefined") {
    try { window.history.replaceState(null, "", window.location.pathname + window.location.hash); } catch { /* старый браузер */ }
    openHub();
    setTimeout(() => { void handleReminderRequest(reminderLaunch); }, 0);
  }

  /* v5.34: ярлык срабатывает один раз на холодный запуск и не мешает обычному входу. */
  if (launchAction && typeof window !== "undefined") {
    try { window.history.replaceState(null, "", window.location.pathname + window.location.hash); } catch { /* старый браузер */ }
    if (launchAction.type === "quick") {
      openHub();
      setTimeout(() => { try { openQuickCaptureSheet(false, launchAction.mode); } catch { /* ввод откроется вручную */ } }, 0);
    } else if (launchAction.type === "module") {
      if (launchAction.moduleId === "vault" && launchAction.tab === "cards") {
        try { globalThis.__hubVaultTab = "cards"; } catch { /* глобальный флаг не критичен */ }
      }
      void openModule(launchAction.moduleId, { tab: launchAction.tab });
    }
  }

  /* v5.37: один сторож полуночи обновляет дневные поверхности Хаба без перезагрузки. */
  dayWatcher = createDayChangeWatcher({
    onDayChange: () => {
      refreshHubHeaderDate();
      refreshPulseCard();
      refreshVaultBanner();
      readTrashItems();
      refreshTrashSettingsLabel();
    }
  });
  dayWatcher.start();

  return api;
}










if (typeof document !== "undefined") {
  applyTypography(readPreference(TYPOGRAPHY_LS));
  globalThis.addEventListener?.("storage", e => { if (e.key === TYPOGRAPHY_LS) applyTypography(readPreference(TYPOGRAPHY_LS)); });
}


/* ===== v5.61: напоминания о делах и привычках в телефоне =====
   Чистое ядро без DOM: список того, что пора напомнить, и .ics для календаря.
   Доставка живёт ниже — в лёгком 30-секундном планировщике. */
export const HUB_REMINDERS_FIRED_LS = "hub_reminders_fired_v1";
export const REMINDER_CATCHUP_MINUTES = 120;
export const REMINDER_SNOOZE_MS = 15 * 60 * 1000;
export const REMINDER_CLOCK_MS = 30000;

const REMINDER_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function reminderMinutes(value) {
  const raw = String(value || "").trim();
  if (!REMINDER_TIME_RE.test(raw)) return -1;
  const parts = raw.split(":");
  return Number(parts[0]) * 60 + Number(parts[1]);
}

export function reminderDayKey(date = new Date()) {
  const value = date instanceof Date ? date : new Date(Number(date) || Date.now());
  return value.getFullYear() + "-" + String(value.getMonth() + 1).padStart(2, "0") + "-" + String(value.getDate()).padStart(2, "0");
}

export function reminderFireKey(kind, id, dateISO, time) {
  return [kind, String(id || ""), String(dateISO || ""), String(time || "")].join(":");
}

/* Сработало ли уже: true — да, { snoozeUntil } — ждём отложенное время. */
export function reminderFireState(firedKeys, key, now = Date.now()) {
  const source = firedKeys && typeof firedKeys === "object" ? firedKeys : {};
  const entry = source[key];
  if (!entry) return "due";
  if (entry === true) return "fired";
  const until = Number(entry.snoozeUntil || 0);
  if (until && until > Number(now)) return "snoozed";
  if (until && until <= Number(now)) return "due";
  return "fired";
}

/* Задачи и привычки, которым пора напомнить. Итог детерминирован: порядок по времени. */
export const HUB_QUIET_MODE_LS = "hub_quiet_mode_v1";
export const HUB_ENGLISH_REMINDERS_LS = "hub_english_reminders_v1";
export const REMINDER_FIRED_TTL_MS = 7 * 86400000;
const REMINDER_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/* Время английских напоминаний: пустая строка — выключено. */
export function normalizeEnglishReminders(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const clean = value => (REMINDER_TIME_RE.test(String(value || "")) ? String(value) : "");
  return { morning: clean(source.morning), evening: clean(source.evening), updatedAt: Number(source.updatedAt) || 0 };
}

export function parseReminderKey(key) {
  const match = /^([a-z]+):(.*):(\d{4}-\d{2}-\d{2}):(.*)$/.exec(String(key || ""));
  return match ? { kind: match[1], id: match[2], date: match[3], time: match[4] } : null;
}

/* Журнал отправленного держим неделю: дальше ключ с датой уже не повторится. */
export function pruneFiredReminders(fired, now = Date.now()) {
  const out = {};
  if (!fired || typeof fired !== "object") return out;
  for (const [key, entry] of Object.entries(fired)) {
    let stamp = Math.max(Number(entry?.firedAt) || 0, Number(entry?.doneAt) || 0, Number(entry?.snoozeUntil) || 0);
    if (!stamp) {
      const parsed = parseReminderKey(key);
      stamp = parsed ? Date.parse(parsed.date + "T23:59:59") || 0 : 0;
    }
    if (stamp && Number(now) - stamp > REMINDER_FIRED_TTL_MS) continue;
    out[key] = entry;
  }
  return out;
}

function reminderStoredJson(storage, key, fallback) {
  try {
    const parsed = JSON.parse(storage?.getItem?.(key) || "null");
    return parsed && typeof parsed === "object" ? parsed : fallback;
  } catch { return fallback; }
}
export function readReminderFired(storage) {
  return reminderStoredJson(storage, HUB_REMINDERS_FIRED_LS, {});
}
export function writeReminderFired(storage, fired, now = Date.now()) {
  try { storage?.setItem?.(HUB_REMINDERS_FIRED_LS, JSON.stringify(pruneFiredReminders(fired, now))); return true; }
  catch { return false; }
}

/* Запланирована ли привычка на сегодня. Зеркалит isHabitScheduledForDate из
   модуля Привычек (статически импортировать его Хабу нельзя) и дополнительно
   молчит в дни паузы и после закрытой недельной цели. */
export function isHabitReminderDay(habit, dateISO, logs = {}) {
  if (!habit || habit.deleted || habit.archived || habit.paused) return false;
  if (!REMINDER_DATE_RE.test(String(dateISO || ""))) return false;
  if (Array.isArray(habit.frozenDates) && habit.frozenDates.map(String).includes(dateISO)) return false;
  const startDate = REMINDER_DATE_RE.test(String(habit.startDate || "")) ? String(habit.startDate) : "";
  if (startDate && dateISO < startDate) return false;
  const schedule = habit.schedule && typeof habit.schedule === "object" ? habit.schedule : {};
  const date = new Date(dateISO + "T00:00:00");
  const weekday = date.getDay() || 7;
  if (schedule.type === "weekdays") {
    const days = (Array.isArray(schedule.days) ? schedule.days : []).map(Number).filter(day => day >= 1 && day <= 7);
    return (days.length ? days : [1, 3, 5]).includes(weekday);
  }
  if (schedule.type === "every_n_days") {
    const every = Math.min(365, Math.max(1, Math.round(Number(schedule.every) || 2)));
    const anchor = new Date((startDate || dateISO) + "T00:00:00");
    const diff = Math.round((date.getTime() - anchor.getTime()) / 86400000);
    return diff >= 0 && diff % every === 0;
  }
  if (schedule.type === "times_per_week") {
    const times = Math.min(7, Math.max(1, Math.round(Number(schedule.times) || 3)));
    const goal = Math.min(20, Math.max(1, Math.round(Number(habit.goal) || 1)));
    const dayLogs = logs && typeof logs === "object" ? logs[habit.id] : null;
    let done = 0;
    for (let offset = 0; offset < 7; offset += 1) {
      const day = new Date(date.getFullYear(), date.getMonth(), date.getDate() - (weekday - 1) + offset);
      if (Number(dayLogs?.[reminderDayKey(day)] || 0) >= goal) done += 1;
    }
    return done < times;
  }
  return true;
}

/* Задачи, привычки и английский, которым пора напомнить. Порядок по времени. */
export function collectDueReminders({ tasks = [], habits = [], logs = {}, english = null, eveningDoneDate = "", now = Date.now(), firedKeys = {}, catchupMinutes = REMINDER_CATCHUP_MINUTES } = {}) {
  const moment = new Date(Number(now) || Date.now());
  const todayISO = reminderDayKey(moment);
  const minutesNow = moment.getHours() * 60 + moment.getMinutes();
  const window = Math.max(0, Number(catchupMinutes) || 0);
  const out = [];
  const push = (kind, id, title, time, body) => {
    const key = reminderFireKey(kind, id, todayISO, time);
    if (reminderFireState(firedKeys, key, now) !== "due") return;
    const due = reminderMinutes(time);
    if (due < 0) return;
    /* Отложенное «+15 мин» отсчитывает окно от конца паузы, а не от исходного времени. */
    const snoozeUntil = Number(firedKeys?.[key]?.snoozeUntil || 0);
    if (snoozeUntil) { if (Number(now) - snoozeUntil > window * 60000) return; }
    else if (due > minutesNow || minutesNow - due > window) return;
    out.push({ kind, id: String(id), title: String(title || ""), time, date: todayISO, body: String(body || ""), key, dueAt: due });
  };
  for (const task of Array.isArray(tasks) ? tasks : []) {
    if (!task || task.deleted || task.done) continue;
    if (String(task.date || "") !== todayISO) continue;
    const time = String(task.reminderTime || "");
    push("task", task.id, task.title || "Дело", time, task.note || "");
  }
  for (const habit of Array.isArray(habits) ? habits : []) {
    if (!habit || habit.deleted || habit.archived || habit.paused) continue;
    const time = String(habit.reminderTime || "");
    if (reminderMinutes(time) < 0) continue;
    if (!isHabitReminderDay(habit, todayISO, logs)) continue;
    const dayLogs = logs && typeof logs === "object" ? logs[habit.id] : null;
    const count = Number(dayLogs && dayLogs[todayISO] ? dayLogs[todayISO] : 0) || 0;
    if (count >= Math.max(1, Number(habit.goal) || 1)) continue;
    push("habit", habit.id, habit.name || "Привычка", time, habit.note || "");
  }
  if (english) {
    const config = normalizeEnglishReminders(english);
    if (config.morning) push("english", "morning", "Утренний английский (SRS + Roadmap)", config.morning, "");
    if (config.evening && String(eveningDoneDate || "") !== todayISO) {
      push("english", "evening", "Вечерний английский (2 мин Active Recall)", config.evening, "");
    }
  }
  return out.sort((a, b) => a.dueAt - b.dueAt || a.title.localeCompare(b.title, "ru"));
}

export const REMINDER_MODULE_BY_KIND = Object.freeze({ task: "planner", habit: "habits", english: "english_studio", vault: "vault" });

export function reminderNotification(reminder) {
  const heading = reminder.kind === "task" ? "Дело" : reminder.kind === "english" ? "Английский" : "Привычка";
  const body = (reminder.title || "") + (reminder.time ? " · " + reminder.time : "");
  const data = { kind: reminder.kind, id: reminder.id, key: reminder.key, time: reminder.time };
  if (reminder.kind === "english") data.url = "./?module=english_studio";
  return {
    title: heading,
    options: {
      body,
      tag: reminder.key,
      icon: "./icons/icon-192.png",
      badge: "./icons/icon-192.png",
      /* v5.96: звук и вибрация — иначе Mi Band молчит. */
      silent: false,
      vibrate: [200, 100, 200],
      renotify: true,
      data,
      actions: reminder.kind === "english"
        ? [{ action: "open", title: "Открыть" }, { action: "snooze", title: "+15 мин" }]
        : [{ action: "done", title: "Готово" }, { action: "snooze", title: "+15 мин" }]
    }
  };
}

/* ===== v5.96: фоновый Web Push — телефон и Mi Band будят даже с выключенным экраном =====
   Сервер (Cloudflare Worker) шлёт push по расписанию каждую минуту; здесь мы только
   собираем расписание, подписываемся один раз и держим подписку в актуальном виде. */
export const HUB_WEBPUSH_DEVICE_LS = "hub_webpush_device_v1";
export const HUB_WEBPUSH_TOKEN_LS = "hub_webpush_token_v1";
export const HUB_WEBPUSH_ON_LS = "hub_webpush_enabled_v1";
export const HUB_PUSH_FIRED_LS = "hub_reminder_fired_v1";
export const HUB_PUSH_WORKER_FALLBACK = "https://monolith-news.dima007r.workers.dev";
export const HUB_PUSH_MAX_REMINDERS = 40;
export const HUB_PUSH_DAYS_AHEAD = 3;
export const HUB_PUSH_SYNC_DEBOUNCE_MS = 2000;

/* Padding-free base64url из VAPID-ключа сервера -> байты для applicationServerKey. */
export function urlBase64ToUint8Array(base64String) {
  const text = String(base64String || "").trim().replace(/-/g, "+").replace(/_/g, "/").replace(/\s+/g, "");
  if (!text) return new Uint8Array(0);
  const padded = text + "=".repeat((4 - (text.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function pushRandomId(bytes) {
  const values = new Uint8Array(bytes);
  try { globalThis.crypto.getRandomValues(values); } catch { /* без крипто остаёмся на нулях */ }
  return [...values].map(value => value.toString(16).padStart(2, "0")).join("");
}

/* Расписание для сервера: сегодня и ещё три дня вперёд, без удалённого и выполненного.
   Чистая функция: всё состояние приходит из storage, поэтому её легко проверять. */
export function buildWebPushSchedule({ storage, now = Date.now(), daysAhead = HUB_PUSH_DAYS_AHEAD } = {}) {
  const readList = key => {
    const value = reminderStoredJson(storage, key, []);
    return Array.isArray(value) ? value : [];
  };
  const logs = {};
  for (const record of readList("hub_habits_cache_logs")) {
    if (!record || !record.habitId || !record.date || record.deleted) continue;
    if (!logs[record.habitId]) logs[record.habitId] = {};
    logs[record.habitId][record.date] = Number(record.count) || 0;
  }
  const quiet = (() => { try { return storage?.getItem?.(HUB_QUIET_MODE_LS) === "1"; } catch { return false; } })();
  const timezone = (() => {
    try {
      const zone = String(Intl.DateTimeFormat().resolvedOptions().timeZone || "");
      return zone || "UTC";
    } catch { return "UTC"; }
  })();
  const english = normalizeEnglishReminders(reminderStoredJson(storage, HUB_ENGLISH_REMINDERS_LS, null));
  let eveningDoneDate = "";
  try { eveningDoneDate = String(storage?.getItem?.(HUB_EVENING_DONE_LS) || ""); } catch { /* нет хранилища */ }
  /* Надгробия приходят из sync_merge; без них список дел всё равно usable. */
  let tasks = readList("hub_planner_mirror_v1");
  try { tasks = filterTombstoned(tasks, readTaskTombstones(storage)); } catch { /* показываем как есть */ }
  const habits = readList("hub_habits_cache_habits");
  const span = Math.max(0, Math.min(7, Math.round(Number(daysAhead) || 0)));
  const base = new Date(Number(now) || Date.now());
  const out = [];
  for (let offset = 0; offset <= span; offset += 1) {
    const day = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset);
    const dateISO = reminderDayKey(day);
    for (const task of tasks) {
      if (!task || task.deleted || task.done) continue;
      if (String(task.date || "") !== dateISO) continue;
      const time = String(task.reminderTime || "");
      if (reminderMinutes(time) < 0) continue;
      out.push({
        kind: "task", id: String(task.id || ""), key: reminderFireKey("task", task.id, dateISO, time),
        title: String(task.title || "Дело").slice(0, 120), date: dateISO, time
      });
    }
    for (const habit of habits) {
      if (!habit || habit.deleted || habit.archived) continue;
      const time = String(habit.reminderTime || "");
      if (reminderMinutes(time) < 0) continue;
      if (!isHabitReminderDay(habit, dateISO, logs)) continue;
      const done = Number(logs?.[habit.id]?.[dateISO] || 0);
      if (done >= Math.max(1, Number(habit.goal) || 1)) continue;
      out.push({
        kind: "habit", id: String(habit.id || ""), key: reminderFireKey("habit", habit.id, dateISO, time),
        title: String(habit.name || "Привычка").slice(0, 120), date: dateISO, time
      });
    }
    if (english.morning) {
      out.push({
        kind: "english", id: "morning", key: reminderFireKey("english", "morning", dateISO, english.morning),
        title: "Утренний английский (SRS + Roadmap)", date: dateISO, time: english.morning
      });
    }
    if (english.evening && eveningDoneDate !== dateISO) {
      out.push({
        kind: "english", id: "evening", key: reminderFireKey("english", "evening", dateISO, english.evening),
        title: "Вечерний английский (2 мин Active Recall)", date: dateISO, time: english.evening
      });
    }
  }
  out.sort((a, b) => String(a.date).localeCompare(String(b.date)) || reminderMinutes(a.time) - reminderMinutes(b.time) || a.title.localeCompare(b.title, "ru"));
  return { quiet, timezone, reminders: out.slice(0, HUB_PUSH_MAX_REMINDERS) };
}

function readPushText(storage, key) {
  try { return String(storage?.getItem?.(key) || ""); } catch { return ""; }
}

function writePushText(storage, key, value) {
  try { storage?.setItem?.(key, String(value)); return true; } catch { return false; }
}

export function getOrCreatePushDevice(storage = globalThis.localStorage) {
  const storedId = readPushText(storage, HUB_WEBPUSH_DEVICE_LS);
  const storedToken = readPushText(storage, HUB_WEBPUSH_TOKEN_LS);
  const idOk = /^[A-Za-z0-9_-]{8,64}$/.test(storedId);
  const tokenOk = storedToken.length >= 16 && storedToken.length <= 128;
  if (idOk && tokenOk) return { deviceId: storedId, token: storedToken };
  const deviceId = ("dev_" + pushRandomId(12)).slice(0, 32);
  const token = pushRandomId(24) + pushRandomId(4);
  writePushText(storage, HUB_WEBPUSH_DEVICE_LS, deviceId);
  writePushText(storage, HUB_WEBPUSH_TOKEN_LS, token);
  return { deviceId, token };
}

export function webPushEnabled(storage = globalThis.localStorage) {
  return readPushText(storage, HUB_WEBPUSH_ON_LS) === "1";
}

export function webPushSupported(scope = globalThis) {
  try {
    return Boolean(scope?.navigator?.serviceWorker) && typeof scope?.Notification === "function";
  } catch { return false; }
}

/* Адрес воркера берём из настроек Новостей: отдельного статического импорта нет. */
export function pushWorkerBase(storage = globalThis.localStorage) {
  try {
    const prefs = JSON.parse(storage?.getItem?.("hub_news_prefs_v1") || "null");
    const value = String(prefs?.workerUrl || "").trim().replace(/\/+$/, "");
    if (/^https:\/\/[^\s]+$/i.test(value)) return value;
  } catch { /* настроек нет — идём на публичный адрес */ }
  return HUB_PUSH_WORKER_FALLBACK;
}

function currentPushSubscription(registration) {
  try {
    const subscription = registration?.pushManager?.getSubscription ? registration.pushManager.getSubscription() : null;
    return subscription && typeof subscription.then === "function" ? subscription : Promise.resolve(subscription || null);
  } catch { return Promise.resolve(null); }
}

function subscriptionJson(subscription) {
  if (!subscription) return null;
  try {
    if (typeof subscription.toJSON === "function") {
      const json = subscription.toJSON();
      if (json?.endpoint && json?.keys?.p256dh && json?.keys?.auth) return json;
    }
  } catch { /* ниже ручная сборка */ }
  try {
    const p256dh = subscription.getKey ? subscription.getKey("p256dh") : null;
    const auth = subscription.getKey ? subscription.getKey("auth") : null;
    if (!subscription.endpoint || !p256dh || !auth) return null;
    const encode = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    return { endpoint: String(subscription.endpoint), keys: { p256dh: encode(p256dh), auth: encode(auth) } };
  } catch { return null; }
}

async function postPushJson(path, body, storage = globalThis.localStorage) {
  try {
    const response = await fetch(pushWorkerBase(storage) + path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    });
    let data = null;
    try { data = await response.json(); } catch { data = null; }
    return { ok: Boolean(response.ok && data?.ok), status: response.status, data };
  } catch { return { ok: false, status: 0, data: null }; }
}

export async function enableWebPush({ storage = globalThis.localStorage, nav = globalThis.navigator } = {}) {
  if (!webPushSupported({ navigator: nav, Notification: globalThis.Notification })) return { ok: false, reason: "unsupported" };
  const registration = await readyServiceWorkerRegistration(nav);
  if (!registration?.pushManager?.subscribe) return { ok: false, reason: "unsupported" };
  let key = "";
  try {
    const response = await fetch(pushWorkerBase(storage) + "/push/vapid-key", { headers: { accept: "application/json" } });
    const data = await response.json();
    if (!data?.enabled || !data.publicKey) return { ok: false, reason: "server" };
    key = String(data.publicKey);
  } catch { return { ok: false, reason: "server" }; }
  const applicationServerKey = urlBase64ToUint8Array(key);
  if (applicationServerKey.length !== 65) return { ok: false, reason: "server" };
  let subscription = await currentPushSubscription(registration);
  if (!subscription) {
    try {
      subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
    } catch { return { ok: false, reason: "denied" }; }
  }
  if (!subscriptionJson(subscription)) return { ok: false, reason: "denied" };
  writePushText(storage, HUB_WEBPUSH_ON_LS, "1");
  const sync = await syncWebPushSchedule({ storage, force: true });
  if (!sync?.ok) { writePushText(storage, HUB_WEBPUSH_ON_LS, "0"); return { ok: false, reason: "server" }; }
  return { ok: true };
}

export async function disableWebPush({ storage = globalThis.localStorage, nav = globalThis.navigator } = {}) {
  const device = getOrCreatePushDevice(storage);
  const registration = await readyServiceWorkerRegistration(nav);
  const subscription = await currentPushSubscription(registration);
  try { if (subscription?.unsubscribe) await subscription.unsubscribe(); } catch { /* подписка уже недействительна */ }
  const result = await postPushJson("/push/unsubscribe", { deviceId: device.deviceId, token: device.token }, storage);
  writePushText(storage, HUB_WEBPUSH_ON_LS, "0");
  return { ok: Boolean(result.ok) };
}

let pushSyncSignature = "";
let pushSyncTimer = 0;

export async function syncWebPushSchedule({ storage = globalThis.localStorage, now = Date.now(), force = false, nav = globalThis.navigator } = {}) {
  if (!webPushEnabled(storage)) return { ok: false, skipped: true };
  const registration = await readyServiceWorkerRegistration(nav);
  const subscription = await currentPushSubscription(registration);
  const payloadSubscription = subscriptionJson(subscription);
  if (!payloadSubscription) return { ok: false, skipped: true };
  const device = getOrCreatePushDevice(storage);
  const schedule = buildWebPushSchedule({ storage, now });
  const body = {
    deviceId: device.deviceId,
    token: device.token,
    subscription: payloadSubscription,
    timezone: schedule.timezone,
    quiet: schedule.quiet,
    reminders: schedule.reminders
  };
  const signature = JSON.stringify(body);
  if (!force && signature === pushSyncSignature) return { ok: true, skipped: true };
  const result = await postPushJson("/push/sync", body, storage);
  if (result.ok) pushSyncSignature = signature;
  return { ok: result.ok, status: result.status };
}

/* 2 секунды склейки: правка расписания не должна слать запрос на каждое касание. */
export function schedulePushSync(delayMs = HUB_PUSH_SYNC_DEBOUNCE_MS) {
  try {
    if (!webPushEnabled()) return;
    if (typeof setTimeout !== "function") return;
    if (pushSyncTimer) clearTimeout(pushSyncTimer);
    pushSyncTimer = setTimeout(() => { pushSyncTimer = 0; void syncWebPushSchedule(); }, Math.max(0, Number(delayMs) || 0));
  } catch { /* без таймера живём дальше */ }
}

export async function requestPushTest(delaySec = 5, { storage = globalThis.localStorage } = {}) {
  const device = getOrCreatePushDevice(storage);
  const result = await postPushJson("/push/test", { deviceId: device.deviceId, token: device.token, delaySec }, storage);
  return { ok: Boolean(result.ok), status: result.status };
}

/* Отметка о доставленном push: локальный планировщик не должен повторить то же самое. */
export function recordPushFired(key, storage = globalThis.localStorage, now = Date.now()) {
  const value = String(key || "");
  if (!value) return false;
  try {
    const fired = reminderStoredJson(storage, HUB_PUSH_FIRED_LS, {});
    fired[value] = Number(now) || Date.now();
    storage?.setItem?.(HUB_PUSH_FIRED_LS, JSON.stringify(fired));
    return true;
  } catch { return false; }
}

/* Слушатели ставим только в браузере: при импорте в тестах window и navigator не нужны. */
if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("hub:activity", () => schedulePushSync());
  try {
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") schedulePushSync(0); });
  } catch { /* document может быть недоступен */ }
}
try {
  const container = typeof navigator !== "undefined" ? navigator.serviceWorker : null;
  if (container && typeof container.addEventListener === "function") {
    container.addEventListener("message", event => {
      const data = event?.data;
      if (!data || data.type !== "PUSH_FIRED") return;
      recordPushFired(data.key);
    });
  }
} catch { /* service worker ещё не поднялся */ }

/* ready без активного service worker не завершается никогда — ждём ограниченно. */
export async function readyServiceWorkerRegistration(nav = globalThis.navigator, timeoutMs = 4000) {
  const container = nav?.serviceWorker;
  if (!container?.ready) return null;
  let timer = 0;
  try {
    return await Promise.race([container.ready, new Promise(resolve => { timer = setTimeout(() => resolve(null), timeoutMs); })]);
  } catch { return null; } finally { clearTimeout(timer); }
}

/* Системное уведомление — только через service worker и только с разрешением.
   Иначе один спокойный тост. В обоих случаях напоминание считается доставленным. */
export async function deliverReminder(reminder, { permission = "default", getRegistration = null, toast = null } = {}) {
  const { title, options } = reminderNotification(reminder);
  if (permission === "granted" && getRegistration) {
    try {
      const registration = await getRegistration();
      if (registration && typeof registration.showNotification === "function") {
        await registration.showNotification(title, options);
        return true;
      }
    } catch { /* покажем тост */ }
  }
  try { toast?.(options.body); } catch { /* без тоста */ }
  return true;
}

/* Один проход планировщика: всё состояние читается из storage. */
export async function runReminderScan({ storage, now = Date.now(), permission = "default", getRegistration = null, toast = null } = {}) {
  const quiet = () => { try { return storage?.getItem?.(HUB_QUIET_MODE_LS) === "1"; } catch { return false; } };
  if (!storage || quiet()) return [];
  const list = key => { const value = reminderStoredJson(storage, key, []); return Array.isArray(value) ? value : []; };
  const logs = {};
  for (const record of list("hub_habits_cache_logs")) {
    if (!record || !record.habitId || !record.date || record.deleted) continue;
    if (!logs[record.habitId]) logs[record.habitId] = {};
    logs[record.habitId][record.date] = Number(record.count) || 0;
  }
  let eveningDoneDate = "";
  try { eveningDoneDate = String(storage.getItem(HUB_EVENING_DONE_LS) || ""); } catch { /* нет хранилища */ }
  const due = collectDueReminders({
    /* v5.84: удалённое дело не должно будить уведомлением. */
    tasks: filterTombstoned(list("hub_planner_mirror_v1"), readTaskTombstones(storage)),
    habits: list("hub_habits_cache_habits"),
    logs,
    english: reminderStoredJson(storage, HUB_ENGLISH_REMINDERS_LS, null),
    eveningDoneDate,
    now,
    firedKeys: readReminderFired(storage)
  });
  const delivered = [];
  for (const reminder of due) {
    if (quiet()) break;
    if (!(await deliverReminder(reminder, { permission, getRegistration, toast }))) continue;
    /* Перечитываем перед записью: «+15 мин» из уведомления могло прийти во время доставки. */
    const fired = readReminderFired(storage);
    fired[reminder.key] = { firedAt: now };
    writeReminderFired(storage, fired, now);
    delivered.push(reminder);
  }
  return delivered;
}

/* Холодный старт из уведомления: ./?module=…&reminderAction=… */
export function parseReminderLaunch(search) {
  let params;
  try { params = new URLSearchParams(String(search || "").replace(/^\?/, "")); } catch { return null; }
  const action = String(params.get("reminderAction") || "");
  if (!action) {
    return params.get("module") === "english_studio" ? { action: "open", kind: "english", id: "", key: "", time: "" } : null;
  }
  const kind = String(params.get("reminderKind") || "");
  if (!["open", "done", "snooze"].includes(action) || !Object.prototype.hasOwnProperty.call(REMINDER_MODULE_BY_KIND, kind)) return null;
  return {
    action,
    kind,
    id: String(params.get("reminderId") || "").slice(0, 120),
    key: String(params.get("reminderKey") || "").slice(0, 200),
    time: String(params.get("reminderTime") || "").slice(0, 5)
  };
}

/* Отметка из уведомления. Сама запись в базы живёт в модулях (ленивый импорт). */
export async function completeReminderTarget(detail, { loadPlanner, loadHabits, enqueuePlanner, enqueueHabits, refresh } = {}) {
  const id = String(detail?.id || "");
  if (!id) return { ok: false, error: "нет идентификатора" };
  try {
    let result = null;
    if (detail.kind === "task") {
      const mod = await loadPlanner();
      result = await mod.completeTaskById(id);
      if (result?.ok) await enqueuePlanner?.();
    } else if (detail.kind === "habit") {
      const mod = await loadHabits();
      const todayISO = REMINDER_DATE_RE.test(String(detail.date || "")) ? String(detail.date) : undefined;
      result = await mod.completeHabitTodayById(id, todayISO ? { todayISO } : {});
      if (result?.ok && typeof mod.collectHabitsCloudPayload === "function") {
        const payload = await mod.collectHabitsCloudPayload();
        if (payload) await enqueueHabits?.(payload);
      }
    } else return { ok: false, error: "нечего отмечать" };
    if (result?.ok) refresh?.();
    return result || { ok: false, error: "не удалось отметить" };
  } catch (error) { return { ok: false, error: error?.message || "не удалось отметить" }; }
}

/* «Открыть» / «Готово» / «+15 мин» — один путь и для живой вкладки, и для холодного старта. */
export async function applyReminderAction(request, { storage, now = Date.now(), complete, openTarget, toast } = {}) {
  if (!request || !Object.prototype.hasOwnProperty.call(REMINDER_MODULE_BY_KIND, request.kind)) return { status: "ignored" };
  const key = String(request.key || reminderFireKey(request.kind, request.id, reminderDayKey(new Date(now)), request.time || ""));
  if (request.action === "snooze") {
    const fired = readReminderFired(storage);
    fired[key] = { snoozeUntil: now + REMINDER_SNOOZE_MS };
    writeReminderFired(storage, fired, now);
    try { toast?.("Напомню через 15 минут, пока приложение открыто."); } catch { /* без тоста */ }
    return { status: "snoozed" };
  }
  if (request.action === "done" && (request.kind === "task" || request.kind === "habit")) {
    let status = "already-done";
    if (!readReminderFired(storage)[key]?.doneAt) {
      const result = await complete?.({ kind: request.kind, id: request.id, date: parseReminderKey(key)?.date || "" });
      status = result?.ok ? "done" : "failed";
      const fired = readReminderFired(storage);
      fired[key] = result?.ok ? { firedAt: now, doneAt: now } : { firedAt: now };
      writeReminderFired(storage, fired, now);
      try {
        toast?.(result?.ok ? (request.kind === "task" ? "Дело отмечено выполненным." : "Привычка отмечена.")
          : "Не удалось отметить: " + (result?.error || "откройте запись вручную") + ".");
      } catch { /* без тоста */ }
    }
    await openTarget?.(request.kind, request.id);
    return { status };
  }
  await openTarget?.(request.kind, request.id);
  return { status: "opened" };
}

/* Повторяющиеся события в «плавающем» местном времени — для календаря телефона. */
export function buildRecurringIcs(events, now = Date.now()) {
  const rows = (Array.isArray(events) ? events : []).filter(item =>
    item && item.title && REMINDER_DATE_RE.test(String(item.startDate || "")) && reminderMinutes(item.time) >= 0);
  if (!rows.length) return "";
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//MONOLITH//earApp v5.81//RU", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
  for (const item of rows) {
    const minutes = reminderMinutes(item.time);
    const end = Math.min(23 * 60 + 59, minutes + 15);
    const clock = value => String(Math.floor(value / 60)).padStart(2, "0") + String(value % 60).padStart(2, "0") + "00";
    const day = item.startDate.replace(/-/g, "");
    lines.push(
      "BEGIN:VEVENT",
      "UID:" + icsEscape(item.uid || "reminder@ear-app"),
      "DTSTAMP:" + icsStamp(now),
      "DTSTART:" + day + "T" + clock(minutes),
      "DTEND:" + day + "T" + clock(end),
      "RRULE:" + (item.rrule || "FREQ=DAILY"),
      "SUMMARY:" + icsEscape(item.title),
      "DESCRIPTION:" + icsEscape(item.description || ""),
      "BEGIN:VALARM",
      "TRIGGER:-PT0M",
      "ACTION:DISPLAY",
      "DESCRIPTION:" + icsEscape(item.title),
      "END:VALARM",
      "END:VEVENT"
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}

export function buildEnglishIcs(config, now = Date.now()) {
  const times = normalizeEnglishReminders(config);
  const startDate = reminderDayKey(new Date(now));
  return buildRecurringIcs([
    times.morning && { uid: "english-morning@ear-app", title: "Утренний английский (SRS + Roadmap)", time: times.morning, startDate },
    times.evening && { uid: "english-evening@ear-app", title: "Вечерний английский (2 мин Active Recall)", time: times.evening, startDate }
  ], now);
}

export function buildHabitIcs(habit, now = Date.now()) {
  if (!habit || reminderMinutes(habit.reminderTime) < 0) return "";
  const name = String(habit.name || "").trim() || "Привычка";
  const probe = { ...habit, archived: false, deleted: false, paused: false, frozenDates: [] };
  const base = new Date(now);
  let startDate = "";
  for (let offset = 0; offset <= 400 && !startDate; offset += 1) {
    const day = reminderDayKey(new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset));
    if (isHabitReminderDay(probe, day, {})) startDate = day;
  }
  const schedule = habit.schedule && typeof habit.schedule === "object" ? habit.schedule : {};
  let rrule = "FREQ=DAILY";
  let description = "";
  if (schedule.type === "weekdays") {
    const codes = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
    const days = (Array.isArray(schedule.days) ? schedule.days : []).map(Number).filter(day => day >= 1 && day <= 7);
    rrule = "FREQ=WEEKLY;BYDAY=" + [...new Set(days.length ? days : [1, 3, 5])].sort((a, b) => a - b).map(day => codes[day - 1]).join(",");
  } else if (schedule.type === "every_n_days") {
    rrule = "FREQ=DAILY;INTERVAL=" + Math.min(365, Math.max(1, Math.round(Number(schedule.every) || 2)));
  } else if (schedule.type === "times_per_week") {
    description = "Цель: " + (Number(schedule.times) || 3) + " раз в неделю";
  }
  return buildRecurringIcs([{ uid: "habit-" + String(habit.id || name) + "@ear-app", title: name, time: habit.reminderTime, startDate, rrule, description }], now);
}

function icsEscape(value) {
  return String(value == null ? "" : value)
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

function icsStamp(date) {
  const value = date instanceof Date ? date : new Date(Number(date) || Date.now());
  const pad = n => String(n).padStart(2, "0");
  return value.getUTCFullYear() + pad(value.getUTCMonth() + 1) + pad(value.getUTCDate()) + "T"
    + pad(value.getUTCHours()) + pad(value.getUTCMinutes()) + pad(value.getUTCSeconds()) + "Z";
}

/* 1-тап «В календарь»: событие с напоминанием, которое переживает режим Doze. */
export function buildTaskIcs(task, now = Date.now()) {
  if (!task || typeof task !== "object") return "";
  const title = String(task.title || "").trim();
  const date = String(task.date || "");
  if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return "";
  const start = String(task.reminderTime || task.time || "").trim();
  const minutes = reminderMinutes(start);
  const hh = minutes >= 0 ? String(Math.floor(minutes / 60)).padStart(2, "0") : "09";
  const mm = minutes >= 0 ? String(minutes % 60).padStart(2, "0") : "00";
  const compactDate = date.replace(/-/g, "");
  const endMinutes = Math.min(23 * 60 + 59, Math.max(minutes, 0) + 60);
  const endHH = String(Math.floor(endMinutes / 60)).padStart(2, "0");
  const endMM = String(endMinutes % 60).padStart(2, "0");
  const uid = String(task.id || "task") + "@ear-app";
  const alarmMinutes = minutes >= 0 ? 0 : 10;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//MONOLITH//earApp v5.61//RU",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    "UID:" + icsEscape(uid),
    "DTSTAMP:" + icsStamp(now),
    "DTSTART:" + compactDate + "T" + hh + mm + "00",
    "DTEND:" + compactDate + "T" + endHH + endMM + "00",
    "SUMMARY:" + icsEscape(title),
    "DESCRIPTION:" + icsEscape(task.note || ""),
    "BEGIN:VALARM",
    "TRIGGER:-PT" + alarmMinutes + "M",
    "ACTION:DISPLAY",
    "DESCRIPTION:" + icsEscape(title),
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR"
  ];
  return lines.join("\r\n") + "\r\n";
}
