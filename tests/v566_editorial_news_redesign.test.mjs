


/* v5.66: один редакционный экран новостей, честная очистка и строгая
   тематическая релевантность. Пути — только через fileURLToPath. */
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  clearAllNewsState,
  formatEditorialMeta,
  matchesTopicRelevance,
  parseNewsMatrixPayload,
  NEWS_LS,
  NEWS_MATRIX_LS
} from "../public/js/modules/news.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = path => readFileSync(join(ROOT, path), "utf8");
const readPublic = path => readFileSync(join(ROOT, "public", path), "utf8");
const newsSource = readPublic("js/modules/news.js");
const newsCss = readPublic("css/modules/news.css");
const v566Css = newsCss.slice(newsCss.lastIndexOf("v5.66:"));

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

test("v5.66 NEWS UI: ровно один экран матрицы без второго дайджеста", () => {
  assert.match(newsSource, /function paint\(\) \{[\s\S]*?body\.replaceChildren\(matrixSection\(\)\);/, "paint собирает только матрицу");
  assert.equal((newsSource.match(/body\.replaceChildren\(matrixSection\(\)\)/g) || []).length, 1);
  for (const dead of ["Дайджест пока пуст", "news-empty-card", "digestMeta", "sphereRow", "news-toolbar"]) {
    assert.equal(newsSource.includes(dead), false, `старый дублирующий блок удалён: ${dead}`);
  }
  assert.match(newsSource, /"data-testid": "news-matrix"/);
  assert.match(newsSource, /"data-testid": "news-matrix-empty"/);
  assert.match(newsSource, /"data-testid": "news-matrix-build"/);
  assert.match(newsSource, /"Сводка очищена"/);
  assert.match(newsSource, /text: "Собрать 21 новость"/);
});

test("v5.66 clear-all: стирает дайджест, матрицу и состояние в памяти", () => {
  const removed = [];
  const storage = { removeItem: key => removed.push(key) };
  const state = {
    items: [{ title: "старое" }], matrixCards: [{ title: "ячейка" }], matrixPoolScanned: 90,
    matrixOutlets: 12, matrixUpdatedAt: 42, matrixSource: "Кэш", matrixError: "err",
    matrixStatus: "status", matrixBusy: true, topicItems: [{ title: "тема" }], topicQuery: "Белград",
    topicStatus: "status", topicError: "err", topicBusy: true, summary: "сводка",
    summaryBusy: true, statusText: "текст", newsCleared: false
  };
  assert.equal(clearAllNewsState(storage, state), 2);
  assert.deepEqual(removed.sort(), [NEWS_LS, NEWS_MATRIX_LS].sort());
  assert.deepEqual(state.items, []);
  assert.deepEqual(state.matrixCards, []);
  assert.equal(state.matrixBusy, false);
  assert.equal(state.matrixPoolScanned, 0);
  assert.equal(state.summary, "");
  assert.equal(state.newsCleared, true);
  assert.match(newsSource, /clearAllNewsState\(localStorage, state\)/, "кнопка очистки использует общий помощник");
});

test("v5.66 editorial meta: охват только от двух изданий, без роботов", () => {
  assert.match(formatEditorialMeta({
    coverageCount: 3,
    corroboratingSources: ["https://www.reuters.com/a", "https://bbc.com/b", "https://example.org/c", "https://fourth.net/d"]
  }), /^Подтверждено в 3 изданиях · reuters\.com, bbc\.com, example\.org$/);
  assert.equal(formatEditorialMeta({ coverageCount: 1, whyTop: "Свежий материал по теме «ИИ» без дублей в других изданиях." }), "");
  assert.equal(formatEditorialMeta({ coverageCount: 1, whyTop: "Единственный сильный материал по теме «Наука» за 72 часа." }), "");
  assert.equal(formatEditorialMeta({ coverageCount: 1, whyTop: "OpenAI показала модель, которая ускоряет научные расчёты." }), "OpenAI показала модель, которая ускоряет научные расчёты.");
  assert.equal(formatEditorialMeta({ coverageCount: 1 }), "");
  assert.match(newsSource, /formatEditorialMeta\(item\)/);
});

test("v5.66 topic relevance: Дагестан не попадает в ИИ, биотех, науку и культуру", () => {
  const outage = {
    title: "Масштабное отключение электричества в Дагестане",
    summary: "Жители нескольких районов остались без света, энергетики устраняют аварию.",
    url: "https://www.interfax.ru/russia/123456"
  };
  for (const topic of ["ai", "biotech", "science", "culture"]) {
    assert.equal(matchesTopicRelevance(outage, topic), false, `локальная авария не в теме ${topic}`);
  }
  assert.equal(matchesTopicRelevance({ title: "OpenAI releases GPT-6 for researchers" }, "ai"), true);
  assert.equal(matchesTopicRelevance({ title: "ЦБ повысил ключевую ставку до 16%" }, "economy"), true);
  assert.equal(matchesTopicRelevance({ title: "Новая вакцина прошла клинические испытания" }, "biotech"), true);
  assert.equal(matchesTopicRelevance({ title: "OpenAI releases GPT-6 for researchers" }, "biotech"), false);
  assert.equal(matchesTopicRelevance({ title: "" }, "ai"), false);
  assert.match(newsSource, /isTopicRelevantForCell\(story, story\.topicId\)/);
  assert.match(newsSource, /isTopicRelevantForCell\(item, topic\.id\)/);
  const cards = [
    { ...outage, regionId: "russia", topicId: "ai", url: "https://www.interfax.ru/russia/9001" },
    { ...outage, regionId: "russia", topicId: "biotech", url: "https://www.interfax.ru/russia/9002" },
    { ...outage, regionId: "russia", topicId: "science", url: "https://www.interfax.ru/russia/9003" },
    { ...outage, regionId: "russia", topicId: "culture", url: "https://www.interfax.ru/russia/9004" },
    { title: "OpenAI releases GPT-6 for researchers", summary: "Новая модель ускоряет научные расчёты.", url: "https://www.bbc.com/news/ai", regionId: "world", topicId: "ai" },
    { title: "ЦБ повысил ключевую ставку до 16%", summary: "Решение совета директоров.", url: "https://www.reuters.com/markets/rate", regionId: "world", topicId: "economy" },
    { title: "Новая вакцина прошла клинические испытания", summary: "Результаты исследования.", url: "https://www.nature.com/articles/vaccine", regionId: "world", topicId: "biotech" }
  ];
  const parsed = parseNewsMatrixPayload({ cards }, "all");
  assert.equal(parsed.cards.length, 3, "широкие местные новости не занимают тематические ячейки");
  assert.equal(parsed.cards.some(card => /Дагестан/i.test(card.title)), false);
  assert.deepEqual(parsed.cards.map(card => card.topicId).sort(), ["ai", "biotech", "economy"]);
});

test("v5.66 chrome: 50 px header, 44 px actions, segmented regions and underline topics", () => {
  for (const id of ["news-refresh-btn", "news-topic-toggle", "news-settings-btn"]) assert.ok(newsSource.includes(id));
  assert.match(newsSource, /text: "Новости"/);
  assert.match(newsSource, /title: "Мир"[\s\S]*?title: "Сербия"[\s\S]*?title: "Россия"/);
  assert.match(v566Css, /\.news-root \.news-top \{[\s\S]*?height:\s*calc\(50px \+ env\(safe-area-inset-top, 0px\)\)/);
  assert.match(v566Css, /\.news-root \.news-icon-btn \{[\s\S]*?width:\s*44px;[\s\S]*?height:\s*44px/);
  assert.match(v566Css, /\.news-root \.news-matrix-regions \{[\s\S]*?flex-wrap:\s*nowrap;[\s\S]*?border-radius:\s*14px/);
  assert.match(v566Css, /\.news-root \.news-matrix-region \{[\s\S]*?min-height:\s*44px/);
  assert.match(v566Css, /\.news-root \.news-matrix-topic-pill \{[\s\S]*?border-bottom:\s*2px solid transparent/);
  assert.match(v566Css, /\.news-root \.news-matrix-topic-pill\[aria-pressed="true"\] \{[\s\S]*?border-bottom-color:\s*var\(--accent\)/);
  assert.match(v566Css, /\.news-root \.news-card \.news-pill \{[\s\S]*?text-transform:\s*uppercase;[\s\S]*?white-space:\s*nowrap/);
  assert.match(v566Css, /\.news-root \.news-card \.news-card-top \.news-meta \{[\s\S]*?white-space:\s*nowrap/);
  assert.match(v566Css, /\.news-editorial-meta,[\s\S]*?border:\s*0;[\s\S]*?background:\s*transparent/);
  assert.match(v566Css, /\.news-root \.news-topic-actions-row[\s\S]*?\.news-topic-go[\s\S]*?min-height:\s*44px/);
  assert.match(v566Css, /@media \(pointer: coarse\) \{[\s\S]*?\.news-root \.news-topic-input \{ font-size: 16px; \}/);
  assert.match(v566Css, /max-width:\s*1040px/);
  assert.match(v566Css, /scrollbar-width:\s*none/);
});

test("v5.66 global guards: Zero-XSS, Safari lookbehind, CSS accent and system-ui", () => {
  const publicJs = walk(join(ROOT, "public", "js")).filter(file => file.endsWith(".js"));
  for (const file of publicJs) {
    const source = readFileSync(file, "utf8");
    assert.equal(/innerHTML|outerHTML|insertAdjacentHTML|eval\(|new Function|document\.write/.test(source), false, file);
    assert.equal(/\(\?<[=!]/.test(source), false, `lookbehind запрещён: ${file}`);
  }
  const publicCss = walk(join(ROOT, "public", "css")).filter(file => file.endsWith(".css"));
  for (const file of publicCss) {
    const source = readFileSync(file, "utf8");
    assert.equal(source.includes("system-ui"), false, file);
    assert.equal((source.match(/\{/g) || []).length, (source.match(/\}/g) || []).length, `фигурные скобки: ${file}`);
  }
  for (const match of newsCss.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = match[1];
    if (!/(button|btn|tab|-tab|chip|pill)/i.test(selectors)) continue;
    assert.equal(/background\s*:\s*var\(--accent\)\s*;/.test(match[2]), false, `голый accent: ${selectors.trim()}`);
  }
  assert.equal(readPublic("css/hub.css").includes("var(--accent) 12%"), false);
});

test("v5.66 release sync: версия, документы, CI, 119 путей и пять вкладок руководства", () => {
  assert.match(readPublic("js/profile.js"), /APP_VERSION = "5\.\d+"/);
  assert.match(readPublic("js/offline.js"), /APP_RELEASE = "5\.\d+"/);
  assert.match(readPublic("js/backup_usb.js"), /APP_VERSION = "5\.\d+"/);
  assert.match(readPublic("sw.js"), /ear-shell-v595-1/);
  assert.match(readPublic("js/offline.js"), /ear-shell-v595-1/);
  const swPaths = shellPaths(readPublic("sw.js"));
  const offlinePaths = shellPaths(readPublic("js/offline.js"));
  assert.equal(swPaths.length, 119);
  assert.deepEqual(swPaths, offlinePaths);
  assert.equal(swPaths[swPaths.length - 1], "./data/library.json");
  assert.ok(read("CURRENT_SPEC.md").startsWith("# CURRENT_SPEC — earApp v5.95"));
  assert.ok(read("README.md").includes("## MONOLITH v5.66"));
  const guide = readPublic("js/guide.js");
  assert.ok(guide.includes("Что нового в v5.66"));
  assert.ok(guide.includes("ear-shell-v566-1"));
  for (const label of ["Старт", "12 модулей", "Чтение и ИИ", "Синхр. и Сейф", "Форматы книг"]) assert.ok(guide.includes(`label: "${label}"`));
  const ci = read(".github/workflows/pages.yml");
  assert.ok(ci.includes("MONOLITH v5.95"));
  assert.ok(ci.includes("ear-shell-v595-1"));
  assert.ok(ci.includes('APP_VERSION = "5.95"'));
  assert.ok(ci.includes("sleep 20"));
});






