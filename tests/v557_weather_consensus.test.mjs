










import { fileURLToPath } from "node:url";
/* v5.57: погодная пилюля Хаба, четыре модели Open-Meteo и согласие прогноза. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { mergeSyncPayload } from "../public/js/sync_merge.js";

const readSource = path => readFileSync(new URL("../public/" + path, import.meta.url), "utf8");
const readText = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const hubSource = readSource("js/hub.js");
const start = hubSource.indexOf("/* ================= v5.57: Editorial Weather");
const end = hubSource.indexOf("export const HUB_GROUPS", start);
assert.ok(start >= 0 && end > start, "погодное ядро v5.57 не найдено");
const weather = await import("data:text/javascript;base64," + Buffer.from(hubSource.slice(start, end)).toString("base64"));

function shellPaths(source) {
  const block = (source.match(/const SHELL_PATHS = \[[\s\S]*?\];/) || [""])[0];
  return [...block.matchAll(/"([^"]+)"/g)].map(match => match[1]);
}
function cssBlocks(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(match => ({
    selectors: match[1].split(",").map(part => part.trim()),
    body: match[2]
  }));
}
function declarations(body) {
  return Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(match => [match[1], match[2].trim()]));
}
function effectiveThemeVars(theme, mode) {
  const allowed = new Set([
    ":root",
    ':root[data-mode="' + mode + '"]',
    ':root[data-theme="' + theme + '"]',
    ':root[data-theme="' + theme + '"][data-mode="' + mode + '"]'
  ]);
  const vars = {};
  for (const block of cssBlocks(readSource("css/themes.css"))) {
    if (block.selectors.some(selector => allowed.has(selector))) Object.assign(vars, declarations(block.body));
  }
  return vars;
}
function luminance(hex) {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  assert.ok(match, `ожидался hex-цвет, получено «${hex}»`);
  const value = Number.parseInt(match[1], 16);
  const channels = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map(channel => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}
function contrast(foreground, background) {
  const first = luminance(foreground);
  const second = luminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}
function allCssFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = `${dir}/${entry.name}`;
    return entry.isDirectory() ? allCssFiles(path) : entry.name.endsWith(".css") ? [path] : [];
  });
}
function fakeStorage() {
  const map = new Map();
  return {
    getItem: key => map.has(key) ? map.get(key) : null,
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: key => { map.delete(key); }
  };
}
function weatherPayload() {
  const ids = weather.WEATHER_MODELS.map(model => model.id);
  const hours = Array.from({ length: 72 }, (_, index) => `2026-12-25T${String(index % 24).padStart(2, "0")}:00`);
  const daily = { time: Array.from({ length: 14 }, (_, index) => `2026-12-${String(25 + index).padStart(2, "0")}`) };
  ids.forEach((id, modelIndex) => {
    daily[`temperature_2m_max_${id}`] = Array.from({ length: 14 }, (_, index) => 5 + index + (modelIndex === 0 ? 1 : modelIndex === 1 ? -1 : 0));
    daily[`temperature_2m_min_${id}`] = Array.from({ length: 14 }, (_, index) => -1 + index + (modelIndex === 0 ? 1 : modelIndex === 1 ? -1 : 0));
    daily[`weather_code_${id}`] = Array(14).fill([0, 2, 61, 3][modelIndex]);
    daily[`precipitation_sum_${id}`] = Array.from({ length: 14 }, () => modelIndex === 2 ? 3 : 0);
    daily[`precipitation_probability_max_${id}`] = Array.from({ length: 14 }, () => modelIndex === 2 ? 70 : 10);
    daily[`wind_speed_10m_max_${id}`] = Array.from({ length: 14 }, () => 4 + modelIndex);
  });
  const hourly = { time: hours };
  ids.forEach(id => {
    hourly[`temperature_2m_${id}`] = hours.map((_, index) => 2 + index / 10);
    hourly[`weather_code_${id}`] = Array(hours.length).fill(2);
    hourly[`precipitation_probability_${id}`] = Array(hours.length).fill(20);
    hourly[`precipitation_${id}`] = Array(hours.length).fill(0);
    hourly[`wind_speed_10m_${id}`] = Array(hours.length).fill(3);
  });
  return {
    current: {
      time: "2026-12-25T12:00",
      temperature_2m_best_match: 7.4, apparent_temperature_best_match: 5.9,
      relative_humidity_2m_best_match: 71, wind_speed_10m_best_match: 2.8,
      precipitation_best_match: 0.2, weather_code_best_match: 2, is_day_best_match: 1
    },
    hourly, daily, fetchedAt: 1766000000000
  };
}

test("v5.57 CITY: Белград по умолчанию, нормализация и сохранение выбора", () => {
  assert.equal(weather.DEFAULT_WEATHER_CITY.name, "Белград");
  assert.equal(weather.DEFAULT_WEATHER_CITY.country, "Сербия");
  assert.equal(weather.DEFAULT_WEATHER_CITY.admin1, "Белград");
  assert.equal(weather.DEFAULT_WEATHER_CITY.latitude, 44.804);
  assert.equal(weather.DEFAULT_WEATHER_CITY.longitude, 20.4651);
  assert.equal(weather.DEFAULT_WEATHER_CITY.timezone, "Europe/Belgrade");
  const city = weather.normalizeWeatherCity({ name: "  Вена ", country: "Австрия", latitude: 48.2, longitude: 16.37 });
  assert.equal(city.name, "Вена");
  assert.equal(city.latitude, 48.2);
  assert.equal(weather.normalizeWeatherCity({ name: "", latitude: 1, longitude: 1 }), null);
  const store = fakeStorage();
  assert.equal(weather.writeWeatherCityPreference(city, { storage: store }), true);
  assert.ok(store.getItem("hub_weather_city_v1").includes("Вена"));
  assert.equal(weather.readWeatherCityPreference({ storage: store }).name, "Вена");
  assert.equal(weather.readWeatherCityPreference({ storage: fakeStorage() }).name, "Белград");
});

test("v5.57 MODELS: ровно ECMWF, ICON, GFS и GEM с регионами", () => {
  assert.deepEqual(weather.WEATHER_MODELS.map(model => [model.id, model.label, model.region]), [
    ["ecmwf_ifs025", "ECMWF", "Европа"],
    ["icon_seamless", "ICON", "Германия"],
    ["gfs_seamless", "GFS", "США"],
    ["gem_seamless", "GEM", "Канада"]
  ]);
  const url = weather.weatherForecastUrl(weather.DEFAULT_WEATHER_CITY);
  for (const part of ["timezone=auto", "forecast_days=14", "wind_speed_unit=ms", "models=best_match%2Cecmwf_ifs025%2Cicon_seamless%2Cgfs_seamless%2Cgem_seamless"]) {
    assert.ok(url.includes(part), `URL потерял ${part}`);
  }
});

test("v5.57 CONSENSUS: текущие данные, восемь слотов и четырнадцать дней", () => {
  const data = weather.buildWeatherConsensus(weatherPayload());
  assert.equal(data.current.temperature, 7.4);
  assert.equal(data.current.weather.icon, "partly-cloudy");
  assert.equal(data.hourly.length, 8);
  assert.equal(data.days.length, 14);
  assert.equal(data.days[0].modelCount, 4);
  assert.equal(data.days[0].byModel[0].label, "ECMWF");
  assert.equal(data.days[0].windMax, 5.5);
  assert.equal(data.days[0].precipProb, 70);
  assert.equal(data.days[0].status, "mixed");
  assert.match(data.days[0].label, /Спор по осадкам \(1 из 4\)/);
  const short = weather.buildWeatherConsensus({ daily: { time: [], temperature_2m_max: [] }, hourly: { time: [] } });
  assert.equal(short.days.length, 0);
  assert.equal(short.hourly.length, 0);
  assert.equal(short.current.temperature, null);
});

test("v5.57 AGREEMENT: единые модели и честный температурный разброс", () => {
  const agree = weatherPayload();
  for (const model of weather.WEATHER_MODELS) {
    agree.daily[`temperature_2m_max_${model.id}`] = Array(14).fill(8);
    agree.daily[`temperature_2m_min_${model.id}`] = Array(14).fill(2);
    agree.daily[`weather_code_${model.id}`] = Array(14).fill(1);
    agree.daily[`precipitation_sum_${model.id}`] = Array(14).fill(0);
    agree.daily[`precipitation_probability_max_${model.id}`] = Array(14).fill(5);
  }
  const united = weather.buildWeatherConsensus(agree);
  assert.equal(united.days[0].status, "agree");
  assert.equal(united.days[0].label, "Модели едины");
  const spread = structuredClone(agree);
  spread.daily.temperature_2m_max_gfs_seamless[0] = 12;
  const mixed = weather.buildWeatherConsensus(spread);
  assert.equal(mixed.days[0].status, "mixed");
  assert.equal(mixed.days[0].label, "Разброс ±4°");
});

test("v5.57 SINGLE: обычный ответ best_match без суффиксов остаётся рабочим", () => {
  const single = {
    daily: {
      time: ["2026-12-25", "2026-12-26"],
      temperature_2m_max: [8, 9], temperature_2m_min: [2, 3], weather_code: [0, 61],
      precipitation_sum: [0, 1], precipitation_probability_max: [5, 80], wind_speed_10m_max: [3, 4]
    },
    current: { temperature_2m: 7, weather_code: 0, is_day: 1 },
    hourly: {
      time: ["2026-12-25T12:00", "2026-12-25T15:00"],
      temperature_2m: [7, 8], weather_code: [0, 2], precipitation_probability: [0, 10],
      precipitation: [0, 0], wind_speed_10m: [2, 2]
    }
  };
  const data = weather.buildWeatherConsensus(single);
  assert.equal(data.multiModel, false);
  assert.equal(data.days.length, 2);
  assert.equal(data.days[0].modelCount, 1);
  assert.equal(data.days[0].byModel[0].id, "best_match");
  assert.equal(data.hourly.length, 1);
  assert.equal(data.current.weather.label, "Ясно");
});

test("v5.57 WMO: русские подписи и восемь тонких глифов", () => {
  const cases = [[0, "sun"], [0, "moon", 0], [1, "partly-cloudy"], [3, "cloud"], [45, "fog"], [48, "fog"], [51, "rain"], [61, "rain"], [71, "snow"], [80, "rain"], [85, "snow"], [95, "storm"]];
  for (const [code, icon, isDay] of cases) assert.equal(weather.describeWmoCode(code, isDay).icon, icon, `WMO ${code}`);
  assert.equal(weather.describeWmoCode(0, 0).label, "Ясно");
  assert.equal(weather.describeWmoCode(75).label, "Снег");
  assert.equal(weather.describeWmoCode(99).label, "Гроза");
  const icons = readSource("js/ui_icons.js");
  for (const name of ["weather-sun", "weather-moon", "weather-partly", "weather-cloud", "weather-fog", "weather-rain", "weather-snow", "weather-storm"]) {
    assert.ok(icons.includes(`"${name}"`), `ui_icons.js потерял ${name}`);
    assert.ok(icons.includes(`"${name}": "1.6"`), `${name}: штрих не 1.6`);
  }
});

test("v5.57 GEOCODING: минимум два символа, русский поиск, count=6 и дедупликация", async () => {
  let requested = "";
  const fetchImpl = async url => {
    requested = url;
    return { ok: true, json: async () => ({ results: [
      { name: "Вена", country: "Австрия", admin1: "Вена", latitude: 48.2, longitude: 16.37 },
      { name: "Вена", country: "Австрия", admin1: "Вена", latitude: 48.2, longitude: 16.37 }
    ] }) };
  };
  assert.deepEqual(await weather.searchWeatherCities("В", { fetchImpl }), []);
  const found = await weather.searchWeatherCities("Ве", { fetchImpl });
  assert.equal(found.length, 1);
  assert.equal(found[0].name, "Вена");
  assert.ok(requested.includes("count=6") && requested.includes("language=ru"));
  assert.ok(requested.includes("name=%D0%92%D0%B5"));
});

test("v5.57 FETCH: HTTP 400 повторяет только best_match без models", async () => {
  const urls = [];
  const responses = [400, 200];
  const fetchImpl = async url => {
    urls.push(url);
    const status = responses.shift();
    return status === 200
      ? { status, ok: true, json: async () => ({ current: { temperature_2m: 4 }, daily: { time: [] }, hourly: { time: [] } }) }
      : { status, ok: false, json: async () => ({}) };
  };
  const data = await weather.fetchWeatherForecast(weather.DEFAULT_WEATHER_CITY, { fetchImpl });
  assert.equal(urls.length, 2);
  assert.ok(urls[0].includes("models="));
  assert.equal(urls[1].includes("models="), false);
  assert.equal(data.current.temperature_2m, 4);
  assert.ok(Number(data.fetchedAt) > 0);
});

test("v5.57 CACHE: координатный ключ, TTL 30 минут и мгновенный кэш", () => {
  const store = fakeStorage();
  const city = weather.DEFAULT_WEATHER_CITY;
  const payload = weatherPayload();
  const now = Date.now();
  assert.equal(weather.writeWeatherCache(city, payload, { nowMs: now, storage: store }), true);
  const fresh = weather.readWeatherCache(city, { storage: store });
  assert.equal(fresh.stale, false);
  assert.equal(fresh.payload.current.temperature_2m_best_match, 7.4);
  assert.equal(weather.weatherCacheKey(city), "44.804,20.465");
  assert.equal(weather.writeWeatherCache(city, payload, { nowMs: now - 31 * 60000, storage: store }), true);
  assert.equal(weather.readWeatherCache(city, { storage: store }).stale, true);
});

test("v5.57 UI: пилюля, лист, город, горизонты и раскрытая сетка моделей", () => {
  for (const marker of [
    'class: "hub-weather-pill"', 'data-testid": "hub-weather-pill"', '"Погода: " + weatherCity.name',
    'class: "hub-greeting-row hub-greet-meta-row"', 'data-testid": "hub-weather-dialog"',
    'data-testid": "weather-city-toggle"', 'data-testid": "weather-refresh"',
    'data-testid": "weather-city-input"', 'placeholder: "Найти город (напр. Вена, Рим, Токио)…"',
    'weather-horizon-', 'data-testid": "weather-day-row"', 'data-testid": "weather-model-grid"',
    'text: "Вернуть Белград"', '"Модели едины"', 'Спор по осадкам ('
  ]) assert.ok(hubSource.includes(marker), `hub.js потерял ${marker}`);
  assert.match(hubSource, /weatherHorizon = 7/);
  assert.match(hubSource, /WEATHER_CACHE_TTL_MS = 30 \* 60 \* 1000/);
  assert.match(hubSource, /setTimeout\([\s\S]*?280\)/);
  const css = readSource("css/hub.css");
  assert.match(css, /\.hub-weather-pill\s*\{[^}]*min-height:\s*44px/);
  assert.match(css, /\.hub-weather-pill\s*\{[^}]*border-radius:\s*999px/);
  assert.match(css, /\.hub-weather-pill\s*\{[^}]*padding:\s*6px 12px/);
  assert.match(css, /\.hub-weather-pill\s*\{[^}]*font:\s*500 13px\//);
  assert.match(css, /@media \(max-width: 380px\)[\s\S]*\.hub-weather-pill/);
  assert.match(css, /@media \(pointer: coarse\)[\s\S]*\.hub-weather-city-input[^{]*\{[^}]*font-size:\s*16px/);
});

test("v5.57 SYNC: выбранный город переживает объединение hub_prefs", () => {
  const local = { weatherCity: { name: "Вена", country: "Австрия", latitude: 48.2, longitude: 16.37 }, updatedAt: 1 };
  const remote = { weatherCity: { name: "Рим", country: "Италия", latitude: 41.9, longitude: 12.5 }, updatedAt: 2 };
  assert.equal(mergeSyncPayload("hub_prefs", local, remote, 3).weatherCity.name, "Рим");
  assert.ok(readSource("js/sync_merge.js").includes('"hub_weather_city_v1"'));
  assert.ok(readSource("js/cloud_sync.js").includes('"weatherCity"'));
});

test("v5.57 XSS: ноль опасных API и lookbehind в изменённых JS", () => {
  for (const path of ["js/hub.js", "js/ui_icons.js", "js/sync_merge.js", "js/cloud_sync.js"]) {
    const source = readSource(path);
    for (const pattern of [/innerHTML/, /outerHTML/, /insertAdjacentHTML/, /\beval\s*\(/, /new Function/, /document\.write/, /\(\?<[=!]/]) {
      assert.equal(pattern.test(source), false, `${path}: запрещённый паттерн ${pattern}`);
    }
  }
});

test("v5.57 CSS: баланс, sans system-ui, accent-fill и тач-размеры", () => {
  const files = allCssFiles(fileURLToPath(new URL("../public/css", import.meta.url)));
  for (const file of files) {
    const css = readFileSync(file, "utf8");
    assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, `${file}: несбалансированные скобки`);
    assert.equal(/system-ui/.test(css), false, `${file}: raw system-ui`);
    for (const block of cssBlocks(css)) {
      if (!/background\s*:\s*var\(--accent\)\s*;/.test(block.body)) continue;
      for (const selector of block.selectors) {
        assert.equal(/button|btn|tab|-tab|chip|pill/.test(selector), false, `${file}: bare accent на ${selector}`);
      }
    }
  }
});

test("v5.57 A11Y: все 12 палитр проходят контраст AA", () => {
  const themes = ["rammstein", "rusty-parchment", "rusty-lake", "midnight-glow", "editorial-light", "stalker-pda"];
  const pairs = [["--text", "--bg"], ["--text", "--surface"], ["--muted", "--surface"], ["--warn", "--surface-raised"], ["--on-accent", "--accent-fill"], ["--ai-ok", "--surface"]];
  let checked = 0;
  for (const theme of themes) {
    for (const mode of ["light", "dark"]) {
      const vars = effectiveThemeVars(theme, mode);
      for (const [foreground, background] of pairs) {
        assert.ok(vars[foreground] && vars[background], `${theme}/${mode}: нет ${foreground} или ${background}`);
        assert.ok(contrast(vars[foreground], vars[background]) >= 4.5, `${theme}/${mode}: ${foreground} на ${background}`);
        checked += 1;
      }
    }
  }
  assert.equal(checked, 72);
});

test("v5.57 VERSION: shell, docs, CI, guide и backup синхронны", () => {
  const version = /APP_VERSION = "([^"]+)"/.exec(readSource("js/profile.js"))[1];
  assert.equal(version, "5.84");
  const offline = readSource("js/offline.js");
  const shell = /SHELL_CACHE = "([^"]+)"/.exec(offline)[1];
  assert.equal(shell, "ear-shell-v584-1");
  assert.ok(offline.includes(`APP_RELEASE = "${version}"`));
  assert.ok(readSource("sw.js").includes(`SHELL_CACHE = "${shell}"`));
  assert.ok(readSource("js/backup_usb.js").includes(`APP_VERSION = "${version}"`));
  assert.ok(readSource("js/hub.js").includes(`MONOLITH v${version}`));
  assert.ok(readSource("js/guide.js").includes(`v${version}`));
  const pages = readText(".github/workflows/pages.yml");
  assert.ok(pages.includes(shell));
  assert.ok(pages.includes(`APP_VERSION = "${version}"`));
  assert.ok(pages.includes(`MONOLITH v${version}`));
  assert.ok(pages.includes("sleep 20"));
  assert.ok(readText("CURRENT_SPEC.md").startsWith("# CURRENT_SPEC — earApp v5.84"));
  assert.ok(readText("README.md").includes("## MONOLITH v5.59"));
});

test("v5.57 SHELL: 119 одинаковых путей, library.json последний", () => {
  const sw = shellPaths(readSource("sw.js"));
  const offline = shellPaths(readSource("js/offline.js"));
  assert.equal(sw.length, 119);
  assert.deepEqual(sw, offline);
  assert.equal(sw.at(-1), "./data/library.json");
  assert.equal(sw.filter(path => path === "./data/library.json").length, 1);
});

test("v5.57 GUIDE: ровно пять вкладок и новые маркеры v5.57", () => {
  const guide = readSource("js/guide.js");
  const labels = [...guide.matchAll(/\{ id: "(start|modules|reading|sync|formats)", label: "([^"]+)"/g)].map(match => match[2]);
  assert.deepEqual(labels, ["Старт", "12 модулей", "Чтение и ИИ", "Синхр. и Сейф", "Форматы книг"]);
  for (const marker of ["v5.9", "v5.49", "v5.50", "v5.51", "v5.52", "v5.53", "v5.55", "v5.56", "Что нового в v5.56", "v5.57", "Что нового в v5.57"]) {
    assert.ok(guide.includes(marker), `guide.js потерял ${marker}`);
  }
});
























