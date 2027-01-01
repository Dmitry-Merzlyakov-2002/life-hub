import { fileURLToPath } from "node:url";
/* v5.58: слова главы в Word Tinder и единый офлайн-поиск Хаба. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const readSource = path => readFileSync(new URL("../public/" + path, import.meta.url), "utf8");
const readText = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const srsSource = readSource("js/srs.js");
const hubSource = readSource("js/hub.js");

const srsStart = srsSource.indexOf("export const AWL_WORDS");
const srsEnd = srsSource.indexOf("export function createSRSService", srsStart);
assert.ok(srsStart >= 0 && srsEnd > srsStart, "движок Word Tinder не найден");
const chapter = await import("data:text/javascript;base64," + Buffer.from(srsSource.slice(srsStart, srsEnd)).toString("base64"));

const searchStart = hubSource.indexOf("/* ================= v5.58: Unified Offline Hub Search");
const searchEnd = hubSource.indexOf("export function installHub", searchStart);
assert.ok(searchStart >= 0 && searchEnd > searchStart, "ядро поиска v5.58 не найдено");
const searchSource = hubSource.slice(searchStart, searchEnd);
const search = await import("data:text/javascript;base64," + Buffer.from(searchSource).toString("base64"));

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
function allCssFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = `${dir}/${entry.name}`;
    return entry.isDirectory() ? allCssFiles(path) : entry.name.endsWith(".css") ? [path] : [];
  });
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
function fakeStorage() {
  const map = new Map();
  return {
    getItem: key => map.has(key) ? map.get(key) : null,
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: key => { map.delete(key); }
  };
}

test("v5.58 EXTRACT: чистый текст главы, границы предложений и fallback абзацев", () => {
  const text = chapter.extractChapterPlainText({
    chunks: [
      { text: "  He <b>runs</b> quickly. \u0000Another sentence!  " },
      "Third one?"
    ]
  });
  assert.equal(text, "He runs quickly. Another sentence! Third one?");
  assert.equal(chapter.extractChapterPlainText({ paragraphs: [{ text: "First <i>line</i>." }, "Second line."] }), "First line. Second line.");
  assert.equal(chapter.extractChapterPlainText({ chunks: [] }), "");
});

test("v5.58 WORDS: незнакомые слова главы, реальное предложение, вхождения и исключения", () => {
  const freqMap = { words: { common: [500, 70, 3, 1], rare: [9000, 20, 1, 0], mitigate: [2500, 45, 2, 2] } };
  const payload = { chapter: { chunks: [{ text: "The common idea matters. The rare zoology appears once. Managers mitigated risks with common sense." }] }, freqMap };
  const all = chapter.extractChapterNewWords({ ...payload, limit: 40 });
  assert.ok(all.length > 3);
  assert.equal(all[0].lemma, "mitigate", "полезное частотное слово должно быть первым");
  const common = all.find(item => item.lemma === "common");
  assert.equal(common.occurrences, 2);
  assert.ok(common.sentence.includes("common"));
  assert.ok(all.every(item => item.sentence.length <= chapter.TRIAGE_SENTENCE_MAX));
  const known = chapter.extractChapterNewWords({ ...payload, knownWords: ["common"], limit: 40 });
  assert.equal(known.some(item => item.lemma === "common"), false);
  const srs = chapter.extractChapterNewWords({ ...payload, srsWords: ["manager"], limit: 40 });
  assert.equal(srs.some(item => item.lemma === "manager"), false);
  assert.equal(chapter.extractChapterNewWords({ chapter: { chunks: [{ text: "One two three." }] }, limit: 0 }).length, 0);
  assert.ok(chapter.extractChapterNewWords({ ...payload, limit: 2 }).length <= 2);
});

test("v5.58 READER: кнопка, иконка, мост, источник, событие и очередь всей главы", () => {
  const html = readSource("index.html");
  assert.match(html, /<button id="reader-chapter-tinder" class="reader-chapter-tinder" type="button"\s+data-testid="reader-chapter-tinder"/);
  assert.ok(html.includes('aria-label="Слова главы — разобрать в Word Tinder"'));
  assert.ok(html.includes("<span>Слова главы</span>"));
  const app = readSource("js/app.js");
  assert.ok(app.includes('createUiIcon("book_open", 18)'));
  assert.ok(app.includes("service.openChapterTinder"));
  assert.ok(app.includes("chapterBarLabel(chapter.m4b_title)"));
  assert.ok(srsSource.includes("export function extractChapterPlainText"));
  assert.ok(srsSource.includes("export function extractChapterNewWords"));
  assert.ok(srsSource.includes('source.setAttribute("data-testid", "srs-chapter-source")'));
  assert.ok(srsSource.includes("Вся глава в очередь ("));
  assert.ok(srsSource.includes('chapterMode ? "В очередь" : "← Не знаю"'));
  assert.ok(srsSource.includes('chapterMode ? "Отложить" : "Пропустить"'));
  assert.ok(srsSource.includes('chapterMode ? "Знаю" : "Знаю →"'));
  assert.ok(srsSource.includes("Все основные слова этой главы уже знакомы!"));
  assert.ok(srsSource.includes("new CustomEvent(\"hub:activity\", { detail: { type: \"vocab_triage\", action: \"chapter_triage\" } })"));
  assert.ok(srsSource.includes("${heading} · найдено"));
  const css = readSource("css/layout.css");
  const reader = cssBlocks(css).find(block => block.selectors.includes("#view-reader .reader-chapter-tinder"));
  assert.ok(reader && /min-height\s*:\s*44px/.test(reader.body), "кнопка Reader должна быть не ниже 44 px");
});

test("v5.58 SEARCH: RU/EN-нормализация, AND-токены, заголовок выше тела и свежесть", () => {
  assert.equal(search.normalizeHubSearchText("  Café — Белград, ЁЖ  "), "cafe белград еж");
  const entries = [
    { id: "exact", category: "notes", title: "Белград", body: "дом", updatedAt: 10 },
    { id: "prefix", category: "notes", title: "Белградский рынок", body: "покупки", updatedAt: 45 },
    { id: "body", category: "planner", title: "Купить хлеб", body: "Белград сегодня", updatedAt: 30 },
    { id: "pair", category: "notes", title: "Белград и мост", body: "прогулка", updatedAt: 40 },
    { id: "partial", category: "notes", title: "Другой Белград", body: "без второго токена", updatedAt: 50 }
  ];
  const result = search.searchHubIndex(entries, "белград");
  assert.equal(result.total, 5);
  assert.equal(result.countsByCategory.notes, 4);
  assert.equal(result.countsByCategory.planner, 1);
  assert.equal(result.items[0].id, "exact", "точный заголовок должен быть первым");
  assert.equal(result.items[1].id, "prefix", "префикс заголовка выше тела");
  const pair = search.searchHubIndex(entries, "белград мост");
  assert.equal(pair.total, 1);
  assert.equal(pair.items[0].id, "pair");
  const cats = search.searchHubIndex(entries, "белград", { category: "planner" });
  assert.equal(cats.total, 5);
  assert.deepEqual(cats.items.map(item => item.id), ["body"]);
  const tied = search.searchHubIndex([
    { id: "old", category: "notes", title: "Заметка", body: "рынок", updatedAt: 1 },
    { id: "new", category: "notes", title: "Заметка", body: "рынок", updatedAt: 9 }
  ], "рынок");
  assert.deepEqual(tied.items.map(item => item.id), ["new", "old"]);
  assert.equal(search.searchHubIndex(entries, "белград", { limit: 1 }).items.length, 1);
  assert.deepEqual(search.searchHubIndex(entries, ""), { total: 0, countsByCategory: Object.fromEntries(search.HUB_SEARCH_CATEGORY_IDS.map(id => [id, 0])), items: [] });
});

test("v5.58 PRIVACY: секретные, запечатанные, удалённые и корзина не попадают в поиск", () => {
  const entries = [
    { id: "ok", category: "notes", title: "Белград", body: "обычная" },
    { id: "secret", category: "notes", title: "Белград", body: "секрет", folder: "secret" },
    { id: "sealed", category: "notes", title: "Белград", body: "сейф", sealed: true },
    { id: "deleted", category: "notes", title: "Белград", body: "удалено", deleted: true },
    { id: "trash", category: "planner", title: "Белград", body: "корзина", deletedAt: 1 },
    { id: "vault", category: "notes", title: "Белград", body: "документ", encrypted: true }
  ];
  const result = search.searchHubIndex(entries, "белград");
  assert.deepEqual(result.items.map(item => item.id), ["ok"]);
  assert.equal(result.total, 1);
  for (const key of ["hub_notes_secret_v1", "hub_vault_docs_v1", "hub_vault_db", "ear_ai_keys_v1"]) {
    assert.equal(searchSource.includes(key), false, `ядро поиска не должно упоминать ${key}`);
  }
});

test("v5.58 COLLECT: семь локальных источников, терпимость и отсутствие секретов", async () => {
  const localStorage = fakeStorage();
  localStorage.setItem("hub_notes_v1", JSON.stringify([
    { id: "n1", title: "Белград", body: "заметка", updatedAt: 1 },
    { id: "n2", title: "Секрет", body: "скрыто", folder: "secret" },
    { id: "n3", title: "Удалено", body: "скрыто", deleted: true }
  ]));
  localStorage.setItem("hub_planner_mirror_v1", JSON.stringify([{ id: "p1", title: "Позвонить", note: "врач", date: "2026-12-25" }]));
  localStorage.setItem("hub_unknown_queue_v1", JSON.stringify([{ lemma: "mitigate", sentence: "They mitigated risk.", addedAt: 2 }]));
  localStorage.setItem("hub_vault_cards_v1", JSON.stringify([{ id: "c1", title: "Клуб", holder: "Дмитрий", number: "1234" }]));
  localStorage.setItem("hub_news_digest_v1", JSON.stringify([{ id: "d1", title: "Новость", summary: "Белград", createdAt: 3 }]));
  const app = { storage: { all: async store => store === "srs_cards" ? [{ key: "srs:1", lemma: "common", translation: "общий", updated_at: 4 }] : [] } };
  const rows = await search.collectHubSearchIndex({ env: { localStorage }, app });
  const ids = rows.map(row => row.id);
  assert.ok(ids.includes("note:n1"));
  assert.ok(ids.includes("planner:p1"));
  assert.ok(ids.includes("srsq:mitigate"));
  assert.ok(ids.includes("card:c1"));
  assert.ok(ids.includes("news:d1"));
  assert.equal(ids.includes("note:n2"), false);
  assert.equal(ids.includes("note:n3"), false);
  assert.equal(rows.some(row => row.category === "notes" && row.title === "Секрет"), false);
  for (const marker of ["hub_notes_db", "hub_notes_v1", "hub_planner_db", "hub_planner_mirror_v1", "hub_habits_db", "srs_cards", "hub_unknown_queue_v1", "hub_vault_cards_v1", "hub_expenses_db", "hub_news_digest_v1"]) {
    assert.ok(searchSource.includes(marker), `collectHubSearchIndex потерял ${marker}`);
  }
});

test("v5.58 SEARCH UI: шапка, диалог, 120 мс, placeholder, 44 px и точный подвал", () => {
  /* v5.91 (3): видимая кнопка шапки — «Атмосфера» с leaf_ambience, поиск
     остался в диалоге, CSS и по Ctrl+K. */
  assert.ok(hubSource.includes('class: "hub-icon-btn hub-search-trigger hub-atmo-trigger hub-ambience-btn"'));
  assert.ok(hubSource.includes('"data-testid": "hub-search-trigger"'));
  assert.ok(hubSource.includes('createUiIcon("leaf_ambience", 18)'));
  assert.ok(hubSource.includes('createUiIcon("search", 18)'));
  assert.ok(hubSource.includes('"aria-label": "Поиск по Хабу"'));
  assert.ok(hubSource.includes('class: "hub-search-dialog", "data-testid": "hub-search-dialog"'));
  assert.ok(hubSource.includes('placeholder: "Поиск: заметки, дела, слова, карты, траты…"'));
  assert.ok(hubSource.includes('"data-testid": "hub-search-input"'));
  assert.ok(hubSource.includes('"data-testid": "hub-search-result"'));
  assert.ok(hubSource.includes('text: "Офлайн-поиск · Секретные заметки и документы Сейфа скрыты"'));
  assert.ok(hubSource.includes("setTimeout(() => { hubSearchTimer = 0; renderHubSearch(); }, 120)"));
  assert.ok(hubSource.includes('key !== "k"'));
  assert.ok(hubSource.includes("event.ctrlKey || event.metaKey"));
  assert.ok(hubSource.includes("HUB_SEARCH_CATEGORIES"));
  const css = readSource("css/hub.css");
  const blocks = cssBlocks(css);
  const trigger = blocks.find(block => block.selectors.includes(".hub-search-trigger"));
  assert.ok(trigger && /min-height\s*:\s*44px/.test(trigger.body) && /min-width\s*:\s*44px/.test(trigger.body));
  const close = blocks.find(block => block.selectors.includes(".hub-search-close"));
  const clear = blocks.find(block => block.selectors.includes(".hub-search-clear"));
  const cat = blocks.find(block => block.selectors.includes(".hub-search-cat"));
  const active = blocks.find(block => block.selectors.includes(".hub-search-cat.is-active"));
  const row = blocks.find(block => block.selectors.includes(".hub-search-result"));
  assert.ok(close && /min-height\s*:\s*44px/.test(close.body));
  assert.ok(clear && /min-height\s*:\s*44px/.test(clear.body));
  assert.ok(cat && /min-height\s*:\s*44px/.test(cat.body));
  assert.ok(active && /background\s*:\s*var\(--accent-fill,\s*var\(--accent\)\)/.test(active.body) && /color\s*:\s*var\(--on-accent,\s*#111\)/.test(active.body));
  assert.ok(row && /min-height\s*:\s*52px/.test(row.body));
  assert.ok(/@media\s*\(pointer:\s*coarse\)[\s\S]*?\.hub-search-input\s*\{[^}]*font-size\s*:\s*16px/.test(css));
  /* v5.91 (UX1): «Атмосфера» видна на всех ширинах — прежнее скрытие на телефоне удалено. */
  assert.doesNotMatch(css, /\.hub-ambience-btn\s*\{[^}]*display:\s*none/);
});

test("v5.58 SHELL: 119 одинаковых путей, library.json последний", () => {
  const sw = shellPaths(readSource("sw.js"));
  const offline = shellPaths(readSource("js/offline.js"));
  assert.equal(sw.length, 119);
  assert.deepEqual(sw, offline);
  assert.equal(sw.at(-1), "./data/library.json");
  assert.equal(sw.filter(path => path === "./data/library.json").length, 1);
});

test("v5.58 XSS: ноль опасных API и lookbehind в изменённых JS, включая комментарии", () => {
  for (const path of ["js/srs.js", "js/app.js", "js/hub.js", "js/profile.js", "js/offline.js", "js/backup_usb.js", "js/guide.js", "sw.js"]) {
    const source = readSource(path);
    for (const pattern of [/innerHTML/, /outerHTML/, /insertAdjacentHTML/, /\beval\s*\(/, /new Function/, /document\.write/, /\(\?<[=!]/]) {
      assert.equal(pattern.test(source), false, `${path}: запрещённый паттерн ${pattern}`);
    }
  }
});

test("v5.58 CSS: баланс, sans system-ui, accent-fill и тач-размеры", () => {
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

test("v5.58 A11Y: все 12 палитр проходят контраст AA", () => {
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

test("v5.58 VERSION: profile, offline, sw, backup, hub, guide, docs и CI синхронны", () => {
  const version = /APP_VERSION = "([^"]+)"/.exec(readSource("js/profile.js"))[1];
  assert.equal(version, "5.91");
  const offline = readSource("js/offline.js");
  const shell = /SHELL_CACHE = "([^"]+)"/.exec(offline)[1];
  assert.equal(shell, "ear-shell-v591-1");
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
  assert.ok(readText("CURRENT_SPEC.md").startsWith("# CURRENT_SPEC — earApp v5.91"));
  assert.ok(readText("README.md").includes("## MONOLITH v5.59"));
  assert.equal((readText("README.md").match(/```/g) || []).length % 2, 0);
});

test("v5.58 GUIDE: ровно пять вкладок и маркеры v5.58", () => {
  const guide = readSource("js/guide.js");
  const labels = [...guide.matchAll(/\{ id: "(start|modules|reading|sync|formats)", label: "([^"]+)"/g)].map(match => match[2]);
  assert.deepEqual(labels, ["Старт", "12 модулей", "Чтение и ИИ", "Синхр. и Сейф", "Форматы книг"]);
  for (const marker of ["v5.9", "v5.49", "v5.50", "v5.51", "v5.52", "v5.53", "v5.55", "v5.56", "v5.57", "Что нового в v5.57", "v5.58", "Что нового в v5.58"]) {
    assert.ok(guide.includes(marker), `guide.js потерял ${marker}`);
  }
});
