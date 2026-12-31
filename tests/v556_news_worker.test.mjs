











import { fileURLToPath } from "node:url";
/* v5.56: News 2.0 на Cloudflare Worker, loudness-кластеризация,
   индекс-безопасное кураторство, свои темы и синхронная версия. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import {
  DEFAULT_NEWS_WORKER_URL,
  NEWS_WORKER_RSS_FEEDS,
  NEWS_SPHERE_IDS,
  NEWS_CUSTOM_MAX,
  NEWS_TOPIC_COUNTS,
  NEWS_JOB_WORKER_TIMEOUT_MS,
  NEWS_JOB_WORKER_LIMIT,
  clampNewsPublishedAt,
  clusterNewsCandidates,
  coverageNewsLabel,
  normalizeCustomSpheres,
  createCustomSphere,
  activeNewsSphereIds,
  parseNewsCardsResponse,
  normalizeNewsItem,
  capNewsPerSphere,
  formatNewsDate
} from "../public/js/modules/news.js";
import { normalizeModulePrefs } from "../public/js/module_settings.js";
import { mergeNewsPrefs } from "../public/js/sync_merge.js";

const readSource = path => readFileSync(new URL("../public/" + path, import.meta.url), "utf8");
const readText = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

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

const candidate = (overrides = {}) => ({
  title: "Белград открыл новую линию метро",
  summary: "Городские власти запустили первую очередь метро и продлили работу транспорта.",
  source: "N1",
  url: "https://n1info.rs/example",
  publishedAt: new Date(Date.now() - 3600000).toISOString(),
  sphere: "world",
  ...overrides
});

test("v5.56 WORKER: десять сфер, сто уникальных https RSS и точный Worker URL", () => {
  assert.equal(DEFAULT_NEWS_WORKER_URL, "https://monolith-news.dima007r.workers.dev");
  assert.deepEqual(Object.keys(NEWS_WORKER_RSS_FEEDS), [...NEWS_SPHERE_IDS]);
  const urls = [];
  for (const id of NEWS_SPHERE_IDS) {
    const feeds = NEWS_WORKER_RSS_FEEDS[id];
    assert.equal(feeds.length, 10, `${id}: нужно ровно 10 изданий`);
    for (const url of feeds) {
      assert.match(url, /^https:\/\/\S+$/);
      urls.push(url);
    }
  }
  assert.equal(urls.length, 100);
  assert.equal(new Set(urls).size, 100, "URL изданий должны быть уникальны");
  assert.ok(NEWS_JOB_WORKER_TIMEOUT_MS >= 5000 && NEWS_JOB_WORKER_TIMEOUT_MS <= 15000);
  assert.equal(NEWS_JOB_WORKER_LIMIT, 35);
  assert.deepEqual([...NEWS_TOPIC_COUNTS], [1, 3, 5]);
  assert.equal(NEWS_CUSTOM_MAX, 8);
});

test("v5.56 CLUSTER: покрытие изданий, лучший представитель и жёсткий лимит", () => {
  const now = Date.now();
  const items = [
    candidate({ title: "Белград открыл первую линию метро", summary: "Коротко.", publishedAt: new Date(now - 7200000).toISOString() }),
    candidate({ title: "Белград открыл новую линию метро", summary: "Городские власти запустили первую очередь метро и продлили работу транспорта до полуночи.", source: "Reuters", url: "https://reuters.com/example", publishedAt: new Date(now - 3600000).toISOString() }),
    candidate({ title: "В Белграде открыли новую линию метро", summary: "Церемония прошла утром.", source: "AP", url: "https://apnews.com/example", publishedAt: new Date(now - 1800000).toISOString() }),
    candidate({ title: "SpaceX перенесла запуск ракеты", summary: "Компания назвала новую дату старта.", source: "Space", url: "https://space.com/example", sphere: "science" })
  ];
  const clustered = clusterNewsCandidates(items, { maxCandidates: 10, nowMs: now, horizonHours: 24 });
  assert.equal(clustered.length, 2);
  const metro = clustered.find(item => /метро/i.test(item.title));
  assert.ok(metro);
  assert.equal(metro.coverageCount, 3);
  assert.equal(metro.otherSources.length, 2);
  assert.equal(new Set([metro.source, ...metro.otherSources]).size, 3);
  assert.ok(metro.summary.length >= 40, "представитель должен быть самым содержательным");
  assert.ok(clustered[0].coverageCount >= clustered[1].coverageCount);
  const many = Array.from({ length: 20 }, (_, index) => candidate({ title: `Событие ${index}`, summary: `Описание ${index}`, url: `https://example${index}.com/news` }));
  assert.ok(clusterNewsCandidates(many, { maxCandidates: 10, nowMs: now }).length <= 10);
});

test("v5.56 DATES: будущее всегда прижимается к текущему моменту", () => {
  const now = Date.now();
  const future = new Date(now + 86400000).toISOString();
  const clamped = clampNewsPublishedAt(future, now);
  assert.ok(Date.parse(clamped) <= now + 1000);
  assert.equal(clampNewsPublishedAt("", now), "");
  const item = normalizeNewsItem({ title: "Тест", url: "https://example.com/a", publishedAt: future, sphere: "world" }, "world", now);
  assert.ok(item);
  assert.ok(Date.parse(item.publishedAt) <= now + 1000);
  assert.equal(/\d{4}-\d{2}-\d{2}/.test(formatNewsDate(future, now)), false, "завтрашняя дата не должна попадать в карточку");
});

test("v5.56 CURATION: idx детерминированно возвращает исходные url/source/date/coverage", () => {
  const now = Date.now();
  const candidates = [
    candidate({ title: "Исходный заголовок", url: "https://n1info.rs/source", source: "N1", coverageCount: 4, otherSources: ["Reuters", "AP", "BBC"] }),
    candidate({ title: "Второй заголовок", url: "https://reuters.com/second", source: "Reuters", sphere: "ai" })
  ];
  const response = JSON.stringify({ cards: [
    { idx: 0, sphere: "world", title: "Переведённый заголовок", summary: "Переведённое описание.", details: "Детали." },
    { idx: 1, sphere: "ai", title: "Второй переведённый", summary: "Описание.", details: "" }
  ] });
  const parsed = parseNewsCardsResponse(response, [], { allowedCandidates: candidates });
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].url, "https://n1info.rs/source");
  assert.equal(parsed[0].source, "N1");
  assert.equal(parsed[0].coverageCount, 4);
  assert.deepEqual(parsed[0].otherSources, ["Reuters", "AP", "BBC"]);
  assert.equal(parsed[0].title, "Переведённый заголовок");
  assert.equal(parsed[1].url, "https://reuters.com/second");
  assert.ok(Date.parse(parsed[0].publishedAt) <= now + 1000);
  assert.equal(coverageNewsLabel(4), "4 издания");
  assert.equal(coverageNewsLabel(1), "1 издание");
});

test("v5.56 CUSTOM: свои сферы нормализуются, создаются и ограничены восемью", () => {
  const normalized = normalizeCustomSpheres([
    { label: "Белград", query: "Belgrade", rss: "https://example.com/belgrade.xml", enabled: true },
    { label: "", query: "bad" },
    { label: "HTTP", query: "bad", rss: "http://example.com/rss" }
  ]);
  assert.equal(normalized.length, 2);
  assert.match(normalized[0].id, /^custom_[a-z0-9_-]+$/);
  assert.equal(normalized[0].label, "Белград");
  assert.deepEqual(normalized[0].rssUrls, ["https://example.com/belgrade.xml"]);
  assert.equal(normalized[1].rssUrls, undefined);
  const created = createCustomSphere({ label: "SpaceX", query: "SpaceX launches", rss: "https://space.com/feed" }, normalized);
  assert.ok(created);
  assert.equal(created.id.startsWith("custom_"), true);
  assert.deepEqual(created.rssUrls, ["https://space.com/feed"]);
  const full = Array.from({ length: 8 }, (_, index) => ({ id: `custom_${index}`, label: `Тема ${index}`, query: `query ${index}`, enabled: true }));
  assert.equal(createCustomSphere({ label: "Лишняя", query: "overflow" }, full), null);
  const enabled = activeNewsSphereIds({ activeSpheres: ["ai"], customSpheres: [{ ...normalized[0], enabled: true }, { ...normalized[1], enabled: false }] });
  assert.deepEqual(enabled, ["ai", normalized[0].id]);
});

test("v5.56 SETTINGS: дефолты News 2.0, per-sphere и Worker URL", () => {
  const prefs = normalizeModulePrefs("news", {});
  assert.equal(prefs.horizon, 24);
  assert.equal(prefs.perSphere, 1);
  assert.equal(prefs.workerUrl, DEFAULT_NEWS_WORKER_URL);
  assert.deepEqual(prefs.activeSpheres, [...NEWS_SPHERE_IDS]);
  assert.deepEqual(prefs.customSpheres, []);
  assert.equal(normalizeModulePrefs("news", { perSphere: 3 }).perSphere, 3);
  assert.equal(normalizeModulePrefs("news", { perSphere: 9 }).perSphere, 1);
});

test("v5.56 SYNC: свои сферы объединяются по id и переживают merge", () => {
  const local = { customSpheres: [{ id: "custom_belgrade", label: "Белград", query: "Belgrade", enabled: true, rssUrls: ["https://example.com/a.xml"] }], workerUrl: DEFAULT_NEWS_WORKER_URL };
  const remote = { customSpheres: [{ id: "custom_spacex", label: "SpaceX", query: "SpaceX", enabled: false, rssUrls: [] }] };
  const merged = mergeNewsPrefs(local, remote);
  assert.deepEqual(merged.customSpheres.map(item => item.id).sort(), ["custom_belgrade", "custom_spacex"]);
  assert.equal(merged.customSpheres.find(item => item.id === "custom_belgrade").enabled, true);
  assert.equal(merged.workerUrl, DEFAULT_NEWS_WORKER_URL);
});

test("v5.56 CAPS: динамические 1/2/3 карточки на сферу", () => {
  const items = [
    { sphere: "world", title: "W1", url: "https://example.com/w1" }, { sphere: "world", title: "W2", url: "https://example.com/w2" }, { sphere: "world", title: "W3", url: "https://example.com/w3" },
    { sphere: "ai", title: "A1", url: "https://example.com/a1" }, { sphere: "ai", title: "A2", url: "https://example.com/a2" }, { sphere: "ai", title: "A3", url: "https://example.com/a3" }
  ];
  assert.equal(capNewsPerSphere(items, ["world", "ai"], 2).length, 4);
  assert.equal(capNewsPerSphere(items, ["world", "ai"], 3).length, 6);
  assert.equal(capNewsPerSphere(items, ["world"], 1).length, 1);
});

test("v5.56 UI: свои темы, счётчики, Worker health и действия карточек", () => {
  const news = readSource("js/modules/news.js");
  for (const needle of [
    "news-topic-input", "Своя тема за 24 ч (напр. Белград, SpaceX)…",
    "news-topic-count-${count}", "NEWS_TOPIC_COUNTS",
    "news-topic-go", "Найти", "news-topic-pin", "news-topic-clear",
    "news-topic-stop", "Стоп", "По теме:", "news-coverage",
    "/feed", "method: \"POST\"", "/topic?q=", "&hours=", "&limit=30&lang=both",
    "data-testid", "aria-pressed"
  ]) assert.ok(news.includes(needle), `news.js потерял ${needle}`);
  assert.match(news, /signal\?\.addEventListener\?\.\([\s\S]*?"abort", relay/);
  const settings = readSource("js/module_settings.js");
  assert.ok(settings.includes("DEFAULT_NEWS_WORKER"));
  assert.ok(settings.includes("/health"));
  assert.ok(settings.includes("Проверить"));
});

test("v5.56 CSS: баланс, sans system-ui, accent-fill и доступные размеры", () => {
  const files = allCssFiles(fileURLToPath(new URL("../public/css", import.meta.url)));
  for (const file of files) {
    const css = readFileSync(file, "utf8");
    const open = (css.match(/\{/g) || []).length;
    const close = (css.match(/\}/g) || []).length;
    assert.equal(open, close, `${file}: несбалансированные скобки`);
    assert.equal(/system-ui/.test(css), false, `${file}: raw system-ui`);
    for (const block of cssBlocks(css)) {
      if (!/background\s*:\s*var\(--accent\)\s*;/.test(block.body)) continue;
      for (const selector of block.selectors) {
        assert.equal(/button|btn|tab|-tab|chip|pill/.test(selector), false, `${file}: bare accent на ${selector}`);
      }
    }
  }
  const news = readSource("css/modules/news.css");
  assert.match(news, /\.news-topic-count\s*\{[^}]*width:\s*44px[^}]*height:\s*44px/);
  assert.match(news, /@media \(pointer: coarse\)[\s\S]*\.news-topic-input[^{]*\{[^}]*font-size:\s*16px/);
  assert.match(news, /\.news-topic-go,[\s\S]*?min-height:\s*44px/);
});

test("v5.56 XSS: ноль опасных API и lookbehind в изменённых JS", () => {
  for (const path of ["js/modules/news.js", "js/module_settings.js", "js/sync_merge.js"]) {
    const source = readSource(path);
    for (const pattern of [/innerHTML/, /outerHTML/, /insertAdjacentHTML/, /\beval\s*\(/, /new Function/, /document\.write/, /\(\?<[=!]/]) {
      assert.equal(pattern.test(source), false, `${path}: запрещённый паттерн ${pattern}`);
    }
  }
});

test("v5.56 A11Y: все 12 палитр проходят контраст AA", () => {
  const themes = ["rammstein", "rusty-parchment", "rusty-lake", "midnight-glow", "editorial-light", "stalker-pda"];
  const pairs = [["--text", "--bg"], ["--text", "--surface"], ["--muted", "--surface"], ["--warn", "--surface-raised"], ["--on-accent", "--accent-fill"], ["--ai-ok", "--surface"]];
  let checked = 0;
  for (const theme of themes) {
    for (const mode of ["light", "dark"]) {
      const vars = effectiveThemeVars(theme, mode);
      for (const [foreground, background] of pairs) {
        assert.ok(vars[foreground] && vars[background], `${theme}/${mode}: нет ${foreground} или ${background}`);
        const ratio = contrast(vars[foreground], vars[background]);
        assert.ok(ratio >= 4.5, `${theme}/${mode}: ${foreground} на ${background} = ${ratio.toFixed(2)} < 4.5`);
        checked += 1;
      }
    }
  }
  assert.equal(checked, 72);
});

test("v5.56 VERSION: shell, docs, CI, guide и backup синхронны", () => {
  const version = /APP_VERSION = "([^"]+)"/.exec(readSource("js/profile.js"))[1];
  assert.equal(version, "5.88");
  const offline = readSource("js/offline.js");
  const shell = /SHELL_CACHE = "([^"]+)"/.exec(offline)[1];
  assert.equal(shell, "ear-shell-v588-1");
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
  const readme = readText("README.md");
  assert.equal((readme.match(/```/g) || []).length % 2, 0);
  assert.ok(readme.includes(`## MONOLITH v${version}`));
  const spec = readText("CURRENT_SPEC.md");
  assert.ok(spec.startsWith(`# CURRENT_SPEC — earApp v${version}`));
  assert.ok(spec.includes(`SHELL_CACHE=${shell}`));
});

test("v5.56 SHELL: 119 путей в sw и offline, library.json последний", () => {
  const sw = shellPaths(readSource("sw.js"));
  const offline = shellPaths(readSource("js/offline.js"));
  assert.equal(sw.length, 119);
  assert.deepEqual(sw, offline);
  assert.equal(sw.at(-1), "./data/library.json");
  assert.equal(sw.filter(path => path === "./data/library.json").length, 1);
});

test("v5.56 GUIDE: ровно пять вкладок и legacy-маркеры не потеряны", () => {
  const guide = readSource("js/guide.js");
  const labels = [...guide.matchAll(/\{ id: "(start|modules|reading|sync|formats)", label: "([^"]+)"/g)].map(match => match[2]);
  assert.deepEqual(labels, ["Старт", "12 модулей", "Чтение и ИИ", "Синхр. и Сейф", "Форматы книг"]);
  for (const marker of ["v5.9", "v5.49", "v5.50", "v5.51", "v5.52", "v5.53", "v5.55", "v5.56", "Что нового в v5.56"]) {
    assert.ok(guide.includes(marker), `guide.js потерял ${marker}`);
  }
});



























/* ================= v5.88: безопасность воркера и классификатор ================= */
const loadWorker = () => import("../workers/monolith-news-worker.js");
const APP_ORIGIN = "https://dmitry-merzlyakov-2002.github.io";
const call = async (worker, path, { origin, method = "GET", body, ip, env = {} } = {}) => {
  const headers = {};
  if (origin) headers.origin = origin;
  if (ip) headers["cf-connecting-ip"] = ip;
  return worker.default.fetch(new Request("https://worker.example" + path, { method, headers, body }), env, { waitUntil() {} });
};
/* Сеть в тестах запрещена: любой исходящий запрос записывается. */
async function withFetchStub(handler, run) {
  const original = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url, init) => { seen.push(String(url)); return handler(String(url), init); };
  try { await run(seen); } finally { globalThis.fetch = original; }
}

test("v5.86 CORS: только приложение и localhost, без звёздочки", async () => {
  const worker = await loadWorker();
  for (const origin of [APP_ORIGIN, "http://127.0.0.1:8000", "http://localhost"]) {
    const response = await call(worker, "/health", { origin });
    assert.equal(response.status, 200, origin);
    assert.equal(response.headers.get("access-control-allow-origin"), origin);
    assert.equal(response.headers.get("vary"), "Origin");
    assert.equal((await response.json()).version, "5.88");
  }
  for (const origin of ["https://evil.example", "null", "https://dmitry-merzlyakov-2002.github.io.evil.example", "http://localhost.evil.example"]) {
    for (const method of ["GET", "OPTIONS"]) {
      const response = await call(worker, "/health", { origin, method });
      assert.equal(response.status, 403, `${method} ${origin}`);
      assert.equal(response.headers.get("access-control-allow-origin"), null);
    }
  }
  const preflight = await call(worker, "/feed", { origin: APP_ORIGIN, method: "OPTIONS" });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), APP_ORIGIN);
});

test("v5.86 FEED: чужие адреса и SSRF-цели получают 403 без запроса в сеть", async () => {
  const worker = await loadWorker();
  await withFetchStub(() => new Response("<rss></rss>"), async seen => {
    for (const url of ["https://evil.example/rss", "http://127.0.0.1/admin", "https://localhost/x", "https://169.254.169.254/latest", "https://n1info.rs.evil.example/feed/", "https://user:pw@n1info.rs/feed/", "https://n1info.rs:8443/feed/", "ftp://n1info.rs/feed/"]) {
      const response = await call(worker, "/feed", { method: "POST", origin: APP_ORIGIN, body: JSON.stringify({ urls: ["https://n1info.rs/feed/", url] }) });
      assert.equal(response.status, 403, url);
      assert.equal((await response.json()).ok, false);
    }
    assert.equal(seen.length, 0);
  });
});

test("v5.86 FEED: все ленты приложения и воркера разрешены, чужой редирект обрывается", async () => {
  const worker = await loadWorker();
  const all = [...Object.values(NEWS_WORKER_RSS_FEEDS).flat(), ...worker.NEWS_CURATED_FEEDS.map(feed => feed.url)];
  assert.deepEqual(all.filter(url => !worker.isAllowedFeedUrl(url)), []);
  assert.equal(worker.isAllowedFeedUrl("https://my.blog.example/rss"), false);
  assert.equal(worker.isAllowedFeedUrl("https://my.blog.example/rss", { EXTRA_FEED_HOSTS: "my.blog.example" }), true);
  await withFetchStub(() => new Response("", { status: 302, headers: { location: "https://evil.example/rss" } }), async seen => {
    const response = await call(worker, "/feed", { method: "POST", origin: APP_ORIGIN, body: JSON.stringify({ urls: ["https://n1info.rs/feed/"] }) });
    assert.equal(response.status, 200);
    assert.deepEqual(seen, ["https://n1info.rs/feed/"]);
  });
});

test("v5.86 RATE: 60 запросов в минуту на IP, затем 429 с Retry-After", async () => {
  const worker = await loadWorker();
  const ip = "203.0.113.77";
  for (let i = 0; i < 60; i += 1) assert.equal((await call(worker, "/health", { origin: APP_ORIGIN, ip })).status, 200);
  const blocked = await call(worker, "/health", { origin: APP_ORIGIN, ip });
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get("retry-after")) >= 1);
  assert.equal(blocked.headers.get("access-control-allow-origin"), APP_ORIGIN);
  const store = new Map();
  for (let i = 0; i < 60; i += 1) worker.checkNewsRateLimit("a", 1000, store);
  assert.equal(worker.checkNewsRateLimit("a", 1000, store).ok, false);
  assert.equal(worker.checkNewsRateLimit("a", 61001, store).ok, true);
});

test("v5.86 TOPIC: классификатор воркера и приложения без ложных совпадений", async () => {
  const worker = await loadWorker();
  const { matchesTopicRelevance } = await import("../public/js/modules/news.js");
  assert.notEqual(worker.inferNewsTopic("Philanthropic foundation grants"), "ai");
  assert.notEqual(worker.inferNewsTopic("Computer virus hits banks"), "biotech");
  assert.ok(["tech", "economy"].includes(worker.inferNewsTopic("Computer virus hits banks")));
  assert.equal(worker.inferNewsTopic("Zarade u Srbiji rastu"), "economy");
  assert.equal(worker.inferNewsTopic("Antibiotic resistance grows"), "biotech");
  assert.equal(worker.inferNewsTopic("Роман года получил премию"), "culture");
  const fits = (title, topic) => matchesTopicRelevance({ title }, topic);
  assert.equal(fits("Philanthropic foundation grants", "ai"), false);
  assert.equal(fits("Computer virus hits banks", "biotech"), false);
  assert.equal(fits("Computer virus hits banks", "tech"), true);
  assert.equal(fits("Zarade u Srbiji rastu", "economy"), true);
  assert.equal(fits("Antibiotic resistance grows", "biotech"), true);
  assert.equal(fits("Роман года получил премию", "culture"), true);
});
