



import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import {
  NEWS_REGIONS,
  NEWS_TOPICS,
  NEWS_MATRIX_CELLS,
  NEWS_MATRIX_MAX_PER_CELL,
  NEWS_AUTHORITY_TIERS,
  NEWS_REGION_TEST_IDS,
  NEWS_TOPIC_PILL_TEST_IDS,
  scoreAndClusterNewsCandidates,
  dedupeMatrixStories,
  selectMatrixTopStories,
  parseNewsMatrixPayload,
  buildNewsMatrixPrompt,
  parseNewsMatrixCuration
} from "../public/js/modules/news.js";
import * as worker from "../workers/monolith-news-worker.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = path => readFileSync(join(ROOT, path), "utf8");
const readPublic = path => readFileSync(join(ROOT, "public", path), "utf8");

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}
function shellPaths(source) {
  const block = (source.match(/const SHELL_PATHS = \[[\s\S]*?\];/) || [""])[0];
  return [...block.matchAll(/"([^"]+)"/g)].map(match => match[1]);
}
function cssBlocks(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(match => ({ selectors: match[1], body: match[2] }));
}

const NOW = Date.parse("2026-12-26T12:00:00Z");
const candidate = (title, url, source, publishedAt = "2026-12-26T10:00:00Z") => ({
  title, url, source, publishedAt, summary: `${title}. Короткое описание.`, details: "", regionId: "world", topicId: "ai"
});

test("v5.65: матрица ровно 3 × 7 и совпадает в клиенте и Worker", () => {
  assert.equal(NEWS_REGIONS.length, 3);
  assert.equal(NEWS_TOPICS.length, 7);
  assert.equal(NEWS_MATRIX_CELLS.length, 21);
  assert.equal(NEWS_MATRIX_MAX_PER_CELL, 5);
  assert.deepEqual(NEWS_REGIONS.map(region => region.id), ["world", "serbia", "russia"]);
  assert.deepEqual(NEWS_TOPICS.map(topic => topic.id), ["ai", "tech", "science", "economy", "biotech", "culture", "unexpected"]);
  const expected = NEWS_REGIONS.flatMap(region => NEWS_TOPICS.map(topic => `${region.id}:${topic.id}`));
  assert.deepEqual(NEWS_MATRIX_CELLS.map(cell => cell.cellId), expected);
  assert.deepEqual(worker.NEWS_MATRIX_CELLS.map(cell => cell.cellId), expected);
  assert.equal(new Set(NEWS_MATRIX_CELLS.map(cell => cell.cellId)).size, 21);
  assert.equal(NEWS_TOPICS.find(topic => topic.id === "tech").pill, "Техно");
  assert.equal(NEWS_TOPICS.find(topic => topic.id === "biotech").title, "Биотех / Медицина");
  assert.equal(NEWS_TOPICS.find(topic => topic.id === "biotech").pill, "Биотех");
  assert.equal(NEWS_TOPICS.find(topic => topic.id === "unexpected").pill, "Неожид.");
  assert.deepEqual(Object.values(NEWS_REGION_TEST_IDS), ["news-region-all", "news-region-world", "news-region-serbia", "news-region-russia"]);
  assert.equal(Object.keys(NEWS_TOPIC_PILL_TEST_IDS).length, 8);
});

test("v5.65: scoring кластеризует сюжет, считает охват и наказывает кликбейт", () => {
  const rows = [
    candidate("OpenAI releases GPT-6 model for researchers", "https://www.reuters.com/tech/openai-gpt6?utm_source=x", "Reuters"),
    candidate("OpenAI releases GPT-6 model for researchers", "https://www.bbc.com/news/gpt6", "BBC News"),
    candidate("OpenAI releases GPT-6 model for researchers", "https://www.theguardian.com/tech/gpt6", "The Guardian"),
    candidate("OpenAI releases GPT-6 model for researchers", "https://example.com/gpt6", "Blog"),
    candidate("Best 10 gadgets of the year", "https://example.com/gadgets", "Blog"),
    candidate("Horoscope today", "https://example.com/horo", "Blog")
  ];
  const ranked = scoreAndClusterNewsCandidates(rows, { regionId: "world", topicId: "ai", now: NOW });
  assert.ok(ranked.length >= 3 && ranked.length <= 5);
  assert.equal(ranked.totalPoolScanned, 6);
  const top = ranked[0];
  assert.equal(top.cellId, "world:ai");
  assert.equal(top.coverageCount, 4);
  assert.equal(top.authorityScore, NEWS_AUTHORITY_TIERS.weights.tier1);
  assert.ok(top.importanceScore > ranked[1].importanceScore);
  assert.ok(top.corroboratingSources.length <= 4);
  assert.ok(top.corroboratingSources.includes("reuters.com") || top.corroboratingSources.includes("bbc.com"));
  assert.equal(top.horizonUsed, "24h");
  assert.match(top.whyTop, /Подтверждено/);
  const clickbait = ranked.find(item => /gadgets/.test(item.title));
  assert.ok(clickbait.importanceScore < top.importanceScore);
});

test("v5.65: 72-часовой запасной горизонт и кросс-ячеечный дедуп", () => {
  const old = candidate("Single science discovery changes everything", "https://www.nature.com/articles/one", "Nature", "2026-12-24T12:00:00Z");
  const ranked = scoreAndClusterNewsCandidates([old], { regionId: "world", topicId: "science", now: NOW });
  assert.equal(ranked[0].horizonUsed, "72h");
  assert.equal(ranked[0].whyTop, "", "роботизированная причина для одиночного материала удалена");
  const first = { title: "OpenAI releases GPT-6 model for researchers", url: "https://www.reuters.com/tech/openai-gpt6", cellId: "world:ai", regionId: "world", topicId: "ai" };
  const second = { title: "OpenAI releases GPT-6 model for researchers", url: "https://www.bbc.com/news/gpt6", cellId: "world:tech", regionId: "world", topicId: "tech" };
  const unique = dedupeMatrixStories([first, second]);
  assert.equal(unique.length, 1);
  const selected = selectMatrixTopStories([
    { ...first, importanceScore: 12 },
    { ...second, importanceScore: 10 },
    { title: "Serbia opens a new AI institute", url: "https://n1info.rs/ai", cellId: "serbia:ai", regionId: "serbia", topicId: "ai", importanceScore: 8 }
  ]);
  assert.equal(selected.length, 2);
  assert.equal(new Set(selected.map(story => story.cellId)).size, 2);
});

test("v5.65: Worker повторяет scoring и чистый парсинг матрицы", () => {
  const rows = [
    candidate("OpenAI releases GPT-6 model for researchers", "https://www.reuters.com/tech/openai-gpt6", "Reuters"),
    candidate("OpenAI releases GPT-6 model for researchers", "https://www.bbc.com/news/gpt6", "BBC News")
  ];
  const ranked = worker.scoreAndClusterNewsCandidates(rows, { regionId: "world", topicId: "ai", now: NOW });
  assert.equal(ranked[0].coverageCount, 2);
  assert.equal(ranked.totalPoolScanned, 2);
  assert.ok(ranked[0].importanceScore > 0);
  const payload = {
    totalPoolScanned: 42, outlets: 12,
    cells: [
      { cellId: "world:ai", regionId: "world", topicId: "ai", stories: [{
        title: "OpenAI releases GPT-6 model", url: "https://www.reuters.com/tech/gpt6?utm_source=news",
        source: "Reuters", publishedAt: "2026-12-26T10:00:00Z", coverageCount: 4,
        corroboratingSources: ["bbc.com", "theguardian.com", "example.com", "extra.com", "ignored.com"],
        authorityScore: 1.65, importanceScore: 44, whyTop: "Подтверждено четырьмя изданиями", horizonUsed: "24h"
      }] },
      { cellId: "serbia:culture", regionId: "serbia", topicId: "culture", stories: [{
        title: "Belgrade film festival opens", url: "https://n1info.rs/kultura/fest", source: "N1",
        publishedAt: "2026-12-26T09:00:00Z", coverageCount: 1
      }] }
    ]
  };
  const parsed = parseNewsMatrixPayload(payload, "all");
  assert.equal(parsed.cards.length, 2);
  assert.equal(parsed.cards[0].coverageCount, 4);
  assert.equal(parsed.cards[0].corroboratingSources.length, 4);
  assert.equal(parsed.cards[0].origin, "matrix-worker");
  assert.equal(parsed.cards[0].sphereId, "world");
  assert.equal(parsed.poolScanned, 42);
  assert.equal(parsed.outlets, 12);
  const prompt = buildNewsMatrixPrompt(parsed.cards, "world");
  assert.match(prompt, /3 региона × 7 тем/);
  assert.match(prompt, /world:ai/);
  const curated = parseNewsMatrixCuration('{"cards":[{"cellId":"world:ai","title":"Обновлённый заголовок","summary":"Новая сводка","details":"Детали","whyTop":"Лучший сюжет"}]}', parsed.cards);
  assert.equal(curated[0].title, "Обновлённый заголовок");
  assert.equal(curated[0].whyTop, "Лучший сюжет");
});

test("v5.65: Worker покрывает источники, бюджет, кэш и очистку ссылок", () => {
  const source = read("workers/monolith-news-worker.js");
  assert.ok(worker.NEWS_CURATED_FEEDS.length >= 60 && worker.NEWS_CURATED_FEEDS.length <= 90);
  assert.equal(new Set(worker.NEWS_CURATED_FEEDS.map(feed => feed.url)).size, worker.NEWS_CURATED_FEEDS.length);
  const names = new Set(worker.NEWS_CURATED_FEEDS.map(feed => feed.name));
  for (const name of ["Reuters World", "BBC World", "The New York Times World", "N1 Serbia", "Danas", "RTS", "Balkan Insight", "Kommersant", "RBC", "Vedomosti", "Interfax", "TASS", "Meduza", "The Moscow Times"]) {
    assert.ok(names.has(name), `нет издания ${name}`);
  }
  assert.match(source, /NEWS_MAX_SUBREQUESTS = 50/);
  assert.match(source, /GDELT_MAXRECORDS = 75/);
  assert.match(source, /GDELT_TIMEOUT_MS = 4000/);
  assert.match(source, /maxrecords=75/);
  assert.match(source, /timespan=24h/);
  assert.match(source, /NEWS_CACHE_TTL_SECONDS = 900/);
  assert.match(source, /caches\.default/);
  assert.match(source, /get\("fresh"\) === "1"/);
  assert.match(source, /caches\.default/);
  assert.match(source, /AbortController/);
  assert.match(source, /path === "\/feed"/);
  assert.match(source, /handleFeed/);
  assert.match(source, /access-control-allow-methods": "GET, POST, OPTIONS"/);
  const serbia = worker.buildGoogleNewsUrl("serbia", "ai", "3d");
  assert.match(serbia, /hl=sr/);
  assert.match(serbia, /gl=RS/);
  assert.match(serbia, /ceid=RS%3Asr/);
  assert.match(serbia, /Serbia%20OR%20Srbija/);
  assert.match(worker.buildGdeltUrl("world"), /maxrecords=75&timespan=24h/);
  assert.equal(worker.stripPublisherSuffix("OpenAI ships a model - BBC News", "BBC News"), "OpenAI ships a model");
  const clean = worker.resolveRealNewsUrl("https://www.reuters.com/tech/x?utm_source=news&utm_medium=social&gclid=1&id=7");
  assert.equal(clean, "https://reuters.com/tech/x?id=7");
  const rss = `<?xml version="1.0"?><rss><channel><item><title>OpenAI ships a model - BBC News</title><link>https://www.bbc.com/news/ai?utm_source=rss</link><source url="https://www.bbc.com">BBC News</source><pubDate>Sat, 26 Dec 2026 10:00:00 GMT</pubDate><description>Коротко</description></item></channel></rss>`;
  const parsed = worker.parseFeedXml(rss, { regionId: "world", topicId: "ai" });
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].title, "OpenAI ships a model");
  assert.equal(parsed[0].url, "https://bbc.com/news/ai");
  assert.equal(parsed[0].topicId, "ai");
});

test("v5.65: Worker отвечает на /health без сети", async () => {
  const response = await worker.default.fetch(new Request("https://worker.example/health"), {}, { waitUntil() {} });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.equal(data.version, "5.66");
  assert.equal(data.matrix, 21);
  assert.equal(data.maxSubrequests, 50);
  assert.ok(data.curatedOutlets >= 60);
});

test("v5.65: интерфейс матрицы, статус, охват и CSS-гарды", () => {
  const news = readPublic("js/modules/news.js");
  const css = readPublic("css/modules/news.css");
  assert.match(news, /text: "Новости"/);
  for (const id of ["news-region-all", "news-region-world", "news-region-serbia", "news-region-russia"]) assert.ok(news.includes(id));
  for (const id of Object.values(NEWS_TOPIC_PILL_TEST_IDS)) assert.ok(news.includes(id));
  assert.match(news, /Откуда новости\?/);
  assert.match(news, /Подтверждено в/);
  assert.match(news, /news-why-top/);
  assert.match(news, /horizonUsed/);
  assert.match(news, /Google News \+ GDELT \+ Tier-1 RSS/);
  assert.match(news, /loadNewsMatrix/);
  assert.match(news, /Promise\.all\(NEWS_REGIONS/);
  assert.match(css, /\.news-matrix-regions\s*\{[\s\S]*?flex-wrap:\s*nowrap/);
  assert.match(css, /\.news-matrix-region\s*\{[\s\S]*?min-height:\s*44px/);
  assert.match(css, /\.news-matrix-topic-pill\s*\{[\s\S]*?min-height:\s*44px/);
  assert.match(css, /\.news-matrix-topics\s*\{[\s\S]*?overflow-x:\s*auto/);
  assert.match(css, /scrollbar-width:\s*none/);
  assert.match(css, /max-width:\s*1040px/);
  assert.match(css, /var\(--accent-fill, var\(--accent\)\)/);
  assert.match(css, /var\(--on-accent, #111\)/);
  assert.ok(!css.includes("system-ui"));
});

test("v5.65: Zero-XSS, отсутствие lookbehind и CSS-баланс", () => {
  const banned = ["innerHTML", "outerHTML", "insertAdjacentHTML", "eval(", "new Function", "document.write"];
  const publicFiles = walk(join(ROOT, "public")).filter(path => /\.(js|css)$/.test(path));
  for (const file of publicFiles) {
    const text = readFileSync(file, "utf8");
    for (const needle of banned) assert.ok(!text.includes(needle), `${file}: запрещённый ${needle}`);
    assert.ok(!text.includes("(?<="), `${file}: lookbehind`);
    assert.ok(!text.includes("(?<!"), `${file}: lookbehind`);
  }
  const cssFiles = publicFiles.filter(path => path.endsWith(".css"));
  for (const file of cssFiles) {
    const text = readFileSync(file, "utf8");
    assert.equal((text.match(/\{/g) || []).length, (text.match(/\}/g) || []).length, `${file}: скобки`);
    assert.ok(!text.includes("system-ui"), `${file}: system-ui`);
    for (const block of cssBlocks(text)) {
      if (!/button|btn|tab|-tab|chip|pill/i.test(block.selectors)) continue;
      assert.ok(!/background\s*:\s*var\(--accent\)\s*;/.test(block.body), `${file}: голый accent`);
    }
  }
  assert.ok(!readPublic("css/hub.css").includes("var(--accent) 12%"));
});

test("v5.65: версия, документация, CI и 119 путей синхронны", () => {
  assert.match(readPublic("js/profile.js"), /APP_VERSION = "5\.\d+"/);
  assert.match(readPublic("js/offline.js"), /APP_RELEASE = "5\.\d+"/);
  assert.match(readPublic("js/backup_usb.js"), /APP_VERSION = "5\.\d+"/);
  assert.match(readPublic("js/guide.js"), /v5\.\d+/);
  for (const label of ["Старт", "12 модулей", "Чтение и ИИ", "Синхр. и Сейф", "Форматы книг"]) assert.ok(readPublic("js/guide.js").includes(`label: "${label}"`));
  assert.match(readPublic("sw.js"), /ear-shell-v582-1/);
  assert.match(readPublic("js/offline.js"), /ear-shell-v582-1/);
  const swPaths = shellPaths(readPublic("sw.js"));
  const offlinePaths = shellPaths(readPublic("js/offline.js"));
  assert.equal(swPaths.length, 119);
  assert.deepEqual(swPaths, offlinePaths);
  assert.equal(swPaths[swPaths.length - 1], "./data/library.json");
  const spec = read("CURRENT_SPEC.md");
  assert.ok(spec.startsWith("# CURRENT_SPEC — earApp v5.82"));
  const readme = read("README.md");
  assert.match(readme, /^## MONOLITH v5\.\d+/m);
  assert.equal((readme.match(/^```/gm) || []).length % 2, 0);
  const pages = read(".github/workflows/pages.yml");
  assert.ok(pages.includes("MONOLITH v5.82"));
  assert.match(pages, /sleep 20/);
  assert.match(read("workers/wrangler.toml"), /main = "monolith-news-worker\.js"/);
  assert.ok(!readPublic("js/modules/news.js").includes("innerHTML"));
});








