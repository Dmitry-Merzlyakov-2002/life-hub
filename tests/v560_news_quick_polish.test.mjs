




/* v5.60: дедупликация новостей, честный ИИ-чат по карточке, ясный дайджест
   и голосовой разбор сумм в быстрой записи. Пути из URL берём строго через
   fileURLToPath — на Windows `.pathname` даёт битый путь. */
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";

const readSource = path => readFileSync(fileURLToPath(new URL("../public/" + path, import.meta.url)), "utf8");
const readText = path => readFileSync(fileURLToPath(new URL("../" + path, import.meta.url)), "utf8");
const cssDir = fileURLToPath(new URL("../public/css", import.meta.url));

function allCssFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = `${dir}/${entry.name}`;
    return entry.isDirectory() ? allCssFiles(path) : entry.name.endsWith(".css") ? [path] : [];
  });
}
function cssBlocks(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(match => ({
    selectors: match[1].split(",").map(part => part.trim()),
    body: match[2]
  }));
}
/* Правки v5.60 живут в конце файла и побеждают каскадом — берём последний блок. */
function lastBlock(css, selector) {
  const blocks = cssBlocks(css).filter(block => block.selectors.includes(selector));
  assert.ok(blocks.length > 0, `не найден блок ${selector}`);
  return blocks[blocks.length - 1].body;
}
/* Блок селектора, где встречается нужное объявление: правки разнесены по медиа-запросам. */
function blockContaining(css, selector, needle) {
  const blocks = cssBlocks(css).filter(block => block.selectors.includes(selector) && needle.test(block.body));
  assert.ok(blocks.length > 0, `не найден блок ${selector} с ${needle}`);
  return blocks[blocks.length - 1].body;
}
function shellPaths(source) {
  const block = (source.match(/const SHELL_PATHS = \[[\s\S]*?\];/) || [""])[0];
  return [...block.matchAll(/"([^"]+)"/g)].map(match => match[1]);
}
function declarations(body) {
  return Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(match => [match[1], match[2].trim()]));
}
function effectiveThemeVars(themesCss, theme, mode) {
  const allowed = new Set([
    ":root",
    ':root[data-mode="' + mode + '"]',
    ':root[data-theme="' + theme + '"]',
    ':root[data-theme="' + theme + '"][data-mode="' + mode + '"]'
  ]);
  const vars = {};
  for (const block of cssBlocks(themesCss)) {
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

const newsCss = readSource("css/modules/news.css");
const hubCss = readSource("css/hub.css");
const newsSource = readSource("js/modules/news.js");
const aiSource = readSource("js/ai_tutor.js");

const news = await import("../public/js/modules/news.js");
const quick = await import("../public/js/quick_capture.js");

const NOW = new Date(2026, 11, 23, 10, 0, 0);
const BASE = { now: NOW, baseCurrency: "EUR", lastMethod: "card" };
const parse = text => quick.parseQuickInput(text, BASE);

test("v5.60 NEWS URL: канонизация снимает www, протокол, слэши, хэш и трекинг", () => {
  assert.equal(
    news.canonicalNewsUrl("HTTPS://www.ScienceDaily.com/story/abc/?utm_source=x&utm_medium=y&fbclid=z#top"),
    "sciencedaily.com/story/abc"
  );
  assert.equal(news.canonicalNewsUrl("http://sciencedaily.com/story/abc/"), "sciencedaily.com/story/abc");
  assert.equal(news.canonicalNewsUrl("https://sciencedaily.com/story/abc?ref=hn&ncid=1"), "sciencedaily.com/story/abc");
  assert.equal(news.canonicalNewsUrl("sciencedaily.com/story/abc?utm_campaign=1"), "sciencedaily.com/story/abc");
  assert.equal(news.canonicalNewsUrl("https://www.france24.com/en/europe/20261220-story/?s=1&gclid=q"), "france24.com/en/europe/20261220-story");
  assert.equal(news.canonicalNewsUrl(""), "");
  assert.equal(news.canonicalNewsUrl(null), "");
});

test("v5.60 NEWS DEDUPE: три перевода одной истории дают одну самую полную карточку", () => {
  const base = {
    id: "base", url: "https://www.sciencedaily.com/releases/2026/12/123.htm", domain: "sciencedaily.com",
    sphereId: "science", publishedAt: "2026-12-20T10:00:00.000Z",
    title: "Ancient DNA rewrites story of early farmers",
    origTitle: "Ancient DNA rewrites story of early farmers",
    summary: "Короткий перевод.", source: "ScienceDaily", coverageCount: 1
  };
  const richest = {
    ...base, id: "richest", url: "https://sciencedaily.com/releases/2026/12/123.htm?utm_source=rss",
    title: "Древняя ДНК переписала историю ранних земледельцев",
    summary: "Полный и подробный перевод истории с деталями раскопок, датировкой находок и цитатами исследователей.",
    otherSources: ["Nature", "BBC"], coverageCount: 3
  };
  const third = { ...base, id: "third", summary: "Ещё один перевод.", otherSources: ["The Guardian"] };
  const merged = news.dedupeNewsItems([base, richest, third]);
  assert.equal(merged.length, 1, "три перевода одной истории должны дать одну карточку");
  assert.equal(merged[0].id, "richest", "остаётся самая полная карточка с русским текстом");
  assert.ok(merged[0].summary.includes("датировкой находок"), "сохранён самый полный текст");
  assert.ok(merged[0].coverageCount >= 3, "охват изданий не потерян");
  assert.ok(merged[0].otherSources.includes("Nature"));
  assert.ok(merged[0].otherSources.includes("The Guardian"), "уникальные источники суммируются");
  assert.equal(new Set(merged[0].otherSources).size, merged[0].otherSources.length, "источники без дублей");
  /* Один и тот же заголовок на одном домене — та же история. */
  const sameTitle = [
    { id: "a", url: "https://ex.com/a", domain: "ex.com", title: "Same headline", origTitle: "Same headline", publishedAt: "2026-12-20T10:00:00.000Z" },
    { id: "b", url: "https://ex.com/b", domain: "ex.com", title: "Same headline", origTitle: "Same headline", publishedAt: "2026-12-20T18:00:00.000Z" }
  ];
  assert.equal(news.dedupeNewsItems(sameTitle).length, 1);
  /* Один домен, ±12 минут и совпадающие ключевые слова — тоже та же история. */
  const sameTime = [
    { id: "c", url: "https://ex.com/c", domain: "ex.com", title: "Volcano erupts in Iceland forcing evacuations", origTitle: "Volcano erupts in Iceland forcing evacuations", publishedAt: "2026-12-20T10:00:00.000Z" },
    { id: "d", url: "https://ex.com/d", domain: "ex.com", title: "Iceland volcano erupts forcing town evacuations", origTitle: "Iceland volcano erupts forcing town evacuations", publishedAt: "2026-12-20T10:12:00.000Z" }
  ];
  assert.equal(news.dedupeNewsItems(sameTime).length, 1);
  /* Разные истории не склеиваются. */
  const distinct = [
    { id: "e", url: "https://ex.com/e", domain: "ex.com", title: "Budget talks continue", origTitle: "Budget talks continue", publishedAt: "2026-12-20T10:00:00.000Z" },
    { id: "f", url: "https://ex.com/f", domain: "ex.com", title: "Football final ends in draw", origTitle: "Football final ends in draw", publishedAt: "2026-12-20T10:00:00.000Z" }
  ];
  assert.equal(news.dedupeNewsItems(distinct).length, 2);
  /* Дедупликация подключена ко всем путям входа и сохранения карточек. */
  assert.ok((newsSource.match(/dedupeNewsItems\(/g) || []).length >= 5, "dedupeNewsItems должен применяться везде");
  assert.ok(/state\.items = dedupeNewsItems\(next\)/.test(newsSource), "saveItems чистит дубли");
  assert.ok(/canonicalNewsUrl\(article\.url\)/.test(newsSource), "dedupeArticles сравнивает канонические ссылки");
});

test("v5.60 NEWS CHAT: thinking-части не считаются ответом, повтор и честная причина", () => {
  assert.ok(/part\.thought !== true/.test(aiSource), "ai_tutor.js должен пропускать part.thought");
  assert.ok(/geminiVisibleParts\(data\)\.map\(part => part\.text\)/.test(aiSource), "extractText собирает только видимый текст");
  assert.ok(/export function geminiVisibleParts/.test(aiSource));
  assert.ok(/export function hasVisibleGeminiText/.test(aiSource));
  assert.ok(/hasVisibleGeminiText\(data\)/.test(aiSource), "пустой видимый текст должен запускать повтор");
  assert.ok(/maxOutput = Math\.max\(2048/.test(aiSource), "повтор расширяет потолок токенов");
  assert.ok(/threshold: "BLOCK_ONLY_HIGH"/.test(aiSource), "журналистский порог безопасности");
  assert.equal(/threshold: "BLOCK_NONE"/.test(aiSource), false, "BLOCK_NONE больше не глушит новости");
  /* Чат карточки: достаточный лимит, нулевой thinking и третий заход без JSON. */
  const tokens = [...newsSource.matchAll(/maxOutputTokens:\s*(\d+)/g)].map(match => Number(match[1]));
  assert.ok(tokens.length > 0);
  assert.ok(tokens.every(value => value >= 1200), "maxOutputTokens не должен быть крошечным");
  assert.match(newsSource, /thinking:\s*"fast"/);
  assert.match(newsSource, /validateData:\s*value\s*=>\s*Boolean\(normalizeNewsChatAnswer\(value\)\)/);
  assert.match(newsSource, /plain: true/, "третий заход идёт без JSON-контракта");
  assert.match(newsSource, /newsChatErrorReason\(error\)/, "ошибка объясняется честной причиной");
  assert.equal(newsSource.includes("Проверьте интернет и ключ ИИ"), false, "нельзя винить интернет и ключ без причины");
  assert.match(newsSource, /classList\.add\("news-bubble-error"\)/);
  /* Честные формулировки причин. */
  assert.ok(/ограничение безопасности или квоты/.test(news.newsChatErrorReason({ message: "пустой ответ модели" })));
  assert.ok(/25 секунд/.test(news.newsChatErrorReason({ name: "AbortError" })));
  assert.ok(/квот/i.test(news.newsChatErrorReason(new Error("HTTP 429 RESOURCE_EXHAUSTED"))));
  assert.ok(/лимиту длины/.test(news.newsChatErrorReason(new Error("Пустой ответ Gemini: MAX_TOKENS"))));
  assert.ok(/Сеть недоступна/.test(news.newsChatErrorReason(new Error("Failed to fetch"))));
  /* Короткий домен вместо длинного RSS-слогана. */
  assert.equal(
    news.newsChatSourceLabel({ url: "https://www.france24.com/en/x", source: "France 24 - International breaking news, top stories and headlines" }),
    "france24.com"
  );
  const longLabel = news.newsChatSourceLabel({ source: "A".repeat(60) });
  assert.equal(longLabel.length, 48, "подпись источника ограничена");
  assert.ok(longLabel.endsWith("…"));
  assert.equal(news.newsChatSourceLabel({}), "");
  assert.match(newsSource, /newsChatSourceLabel\(item\)/, "контекст карточки подписан коротким доменом");
});

test("v5.60 NEWS UI: счётчики сфер, строка дайджеста и подпись селектора", () => {
  assert.match(newsSource, /chip\.dataset\.count = String\(sphereCount\)/, "у сфер живой счётчик");
  assert.match(newsSource, /allChip\.dataset\.count/, "у «Все» живой счётчик");
  assert.match(newsCss, /attr\(data-count\)/, "счётчик рисуется через CSS, текст узлов не меняется");
  assert.match(newsSource, /"data-testid": "news-digest-line"/);
  assert.match(newsSource, /news-digest-translated/);
  assert.match(newsSource, /Откуда новости\?/);
  assert.match(newsSource, /RSS\/Worker/);
  assert.match(newsSource, /text: "Карточек:"/, "селектор 1 · 3 · 5 подписан");
  assert.match(newsSource, /\.dataset\.newsToast = "1"/, "новостной тост помечает состояние");
  assert.match(newsCss, /html\[data-news-toast="1"\] \.ai-status-host/, "ИИ-пилюля не накладывается на новостной тост");
  assert.match(newsCss, /bottom:\s*calc\(16px \+ env\(safe-area-inset-bottom, 0px\)\)/, "тост держит безопасный отступ");
  /* Исторические контракты v5.32 и v5.56 не тронуты. */
  assert.match(newsSource, /maxTokens:\s*1536/);
  assert.match(newsSource, /пустой ответ модели/);
});

test("v5.60 NEWS CSS: симметричный селектор, спокойный чат и предупреждение об ошибке", () => {
  const pill = lastBlock(newsCss, ".news-topic-counts");
  assert.match(pill, /display:\s*inline-grid/);
  assert.match(pill, /grid-template-columns:\s*repeat\(3,\s*minmax\(44px,\s*1fr\)\)/);
  assert.match(pill, /padding:\s*3px/);
  assert.match(pill, /gap:\s*2px/);
  assert.match(pill, /border-radius:\s*999px/);
  assert.match(pill, /align-items:\s*center/);
  const button = blockContaining(newsCss, ".news-topic-counts .news-topic-count", /min-width/);
  assert.match(button, /min-width:\s*44px/);
  assert.match(button, /min-height:\s*38px/);
  assert.match(button, /display:\s*inline-flex/);
  assert.match(button, /align-items:\s*center/);
  assert.match(button, /justify-content:\s*center/);
  assert.match(button, /text-align:\s*center/);
  assert.match(lastBlock(newsCss, ".news-topic-counts .news-topic-count"), /min-height:\s*44px/, "на coarse pointer кнопка держит 44px");
  assert.match(lastBlock(newsCss, ".news-card-chat textarea"), /resize:\s*none/);
  const errorBubble = lastBlock(newsCss, ".news-bubble-ai.news-bubble-error");
  assert.ok(errorBubble.includes("var(--danger)"), "ошибка получает предупреждающий акцент");
  assert.equal(errorBubble.includes("--ai-ok"), false, "зелёной рамки у ошибки быть не должно");
  assert.equal(lastBlock(newsCss, ".news-bubble-ai.news-bubble-error::before").includes("--ai-ok"), false);
  /* Легаси-правило v5.56 с 44px сохранено для прежних тестов. */
  assert.match(newsCss, /\.news-topic-count\s*\{[^}]*width:\s*44px[^}]*height:\s*44px/);
});

test("v5.60 QUICK CAPTURE: точечные и запятые тысячи, шорткаты и обычные десятичные", () => {
  assert.equal(parse("кофе 1.500").expense.amount, 1500);
  assert.equal(parse("такси 12.500").expense.amount, 12500);
  assert.equal(parse("обед 1.500,50").expense.amount, 1500.5);
  assert.equal(parse("аренда 1.200.000").expense.amount, 1200000);
  assert.equal(parse("такси 1,500").expense.amount, 1500);
  assert.equal(parse("техника 12,500.50").expense.amount, 12500.5);
  assert.equal(parse("ужин 1.5к").expense.amount, 1500);
  assert.equal(parse("ужин 1,5 к").expense.amount, 1500);
  assert.equal(parse("такси 2к").expense.amount, 2000);
  assert.equal(parse("такси 1.5k").expense.amount, 1500);
  /* Обычные десятичные не должны превращаться в тысячи. */
  assert.equal(parse("хлеб 1.5").expense.amount, 1.5);
  assert.equal(parse("молоко 45.50").expense.amount, 45.5);
  /* Предлог «к» остаётся предлогом: это дело, а не 5000. */
  const task = parse("в 5 к врачу");
  assert.equal(task.mode, "task");
  assert.notEqual(task.expense.amount, 5000);
  assert.equal(task.task.title, "К врачу");
  /* Ни одного lookbehind в парсере. */
  const quickSource = readSource("js/quick_capture.js");
  assert.equal(/\(\?<[=!]/.test(quickSource), false, "lookbehind запрещён");
  assert.match(quickSource, /\(\^\|\[\^\\d\.,\]\)/);
});

test("v5.60 QUICK CAPTURE CSS: фокус на строке, целые типы и скрытый скроллбар папок", () => {
  const focusRow = lastBlock(hubCss, ".hub-quick-row:focus-within");
  assert.match(focusRow, /border-color:\s*var\(--accent-fill, var\(--accent\)\)/);
  assert.match(focusRow, /box-shadow:\s*0 0 0 2px color-mix\(in srgb, var\(--accent\) 24%, transparent\)/);
  const focusInput = lastBlock(hubCss, ".hub-quick-input:focus");
  assert.match(focusInput, /outline:\s*none/);
  assert.match(focusInput, /border:\s*0/);
  assert.match(focusInput, /box-shadow:\s*none/);
  const modes = lastBlock(hubCss, ".hub-quick-modes");
  assert.match(modes, /flex-wrap:\s*wrap/);
  assert.match(modes, /justify-content:\s*center/);
  assert.match(modes, /gap:\s*6px/);
  assert.match(lastBlock(hubCss, ".hub-quick-modes .hub-quick-mode"), /min-height:\s*44px/);
  const folders = lastBlock(hubCss, ".hub-quick-folders");
  assert.match(folders, /scrollbar-width:\s*none/);
  assert.match(folders, /-ms-overflow-style:\s*none/);
  assert.match(hubCss, /\.hub-quick-folders::-webkit-scrollbar\s*\{[^}]*display:\s*none/);
  assert.equal(hubCss.includes("var(--accent) 12%"), false, "запрещённый паттерн accent 12%");
  /* Легаси-блок v5.46 с 44px и nowrap сохранён. */
  assert.match(hubCss, /\.hub-quick-mode\s*\{[^}]*min-height:\s*44px[^}]*nowrap/);
});

test("v5.60 SHELL: 119 одинаковых путей, library.json последним", () => {
  const sw = shellPaths(readSource("sw.js"));
  const offline = shellPaths(readSource("js/offline.js"));
  assert.equal(sw.length, 119);
  assert.equal(offline.length, 119);
  assert.deepEqual(sw, offline);
  assert.equal(sw[sw.length - 1], "./data/library.json");
  assert.equal(offline[offline.length - 1], "./data/library.json");
});

test("v5.60 GUARDS: Zero-XSS, lookbehind, CSS-баланс, accent и system-ui", () => {
  const changed = [
    "js/modules/news.js", "js/ai_tutor.js", "js/quick_capture.js", "js/hub.js", "js/guide.js",
    "js/profile.js", "js/offline.js", "js/backup_usb.js", "sw.js"
  ];
  for (const path of changed) {
    const source = readSource(path);
    for (const pattern of [/innerHTML/, /outerHTML/, /insertAdjacentHTML/, /\beval\s*\(/, /new Function/, /document\.write/, /\(\?<[=!]/]) {
      assert.equal(pattern.test(source), false, `${path}: запрещённый паттерн ${pattern}`);
    }
  }
  const files = allCssFiles(cssDir);
  assert.ok(files.length >= 2, "ожидались доступные CSS-файлы");
  for (const file of files) {
    const css = readFileSync(file, "utf8");
    assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, `${file}: несбалансированные скобки`);
    assert.equal(/system-ui/.test(css), false, `${file}: raw system-ui`);
    for (const block of cssBlocks(css)) {
      if (!/background\s*:\s*var\(--accent\)\s*;/.test(block.body)) continue;
      for (const selector of block.selectors) {
        assert.equal(/button|btn|tab|-tab|chip|pill/.test(selector), false, `${file}: голый accent на ${selector}`);
      }
    }
  }
  assert.equal(hubCss.includes("var(--accent) 12%"), false);
});

const themesPath = fileURLToPath(new URL("../public/css/themes.css", import.meta.url));
const themesCss = existsSync(themesPath) ? readFileSync(themesPath, "utf8") : "";
test("v5.60 A11Y: все 12 палитр проходят контраст AA", { skip: themesCss ? false : "themes.css нет в этой сборке" }, () => {
  const themes = ["rammstein", "rusty-parchment", "rusty-lake", "midnight-glow", "editorial-light", "stalker-pda"];
  const pairs = [["--text", "--bg"], ["--text", "--surface"], ["--muted", "--surface"], ["--warn", "--surface-raised"], ["--on-accent", "--accent-fill"], ["--ai-ok", "--surface"]];
  let checked = 0;
  for (const theme of themes) {
    for (const mode of ["light", "dark"]) {
      const vars = effectiveThemeVars(themesCss, theme, mode);
      for (const [foreground, background] of pairs) {
        assert.ok(vars[foreground] && vars[background], `${theme}/${mode}: нет ${foreground} или ${background}`);
        assert.ok(contrast(vars[foreground], vars[background]) >= 4.5, `${theme}/${mode}: ${foreground} на ${background}`);
        checked += 1;
      }
    }
  }
  assert.equal(checked, 72);
});

test("v5.60 VERSION: 5.60 синхронна в коде, документации, CI и руководстве", () => {
  const version = /APP_VERSION = "([^"]+)"/.exec(readSource("js/profile.js"))[1];
  assert.equal(version, "5.65");
  const offline = readSource("js/offline.js");
  const shell = /SHELL_CACHE = "([^"]+)"/.exec(offline)[1];
  assert.equal(shell, "ear-shell-v565-1");
  assert.ok(offline.includes(`APP_RELEASE = "${version}"`));
  assert.ok(readSource("sw.js").includes(`SHELL_CACHE = "${shell}"`));
  assert.ok(readSource("js/backup_usb.js").includes(`APP_VERSION = "${version}"`));
  assert.ok(readSource("js/hub.js").includes(`MONOLITH v${version}`));
  const guide = readSource("js/guide.js");
  assert.ok(guide.includes("Что нового в v5.60"));
  assert.ok(guide.includes("ear-shell-v560-1"));
  /* Ровно пять вкладок руководства и прежние маркеры сохранены. */
  const labels = [...guide.matchAll(/\{ id: "(start|modules|reading|sync|formats)", label: "([^"]+)"/g)].map(match => match[2]);
  assert.deepEqual(labels, ["Старт", "13 модулей", "Чтение и ИИ", "Синхр. и Сейф", "Форматы книг"]);
  for (const marker of ["v5.9", "v5.49", "v5.50", "v5.51", "v5.52", "v5.53", "v5.55", "v5.56", "v5.57", "v5.58", "Что нового в v5.59", "Что нового в v5.60"]) {
    assert.ok(guide.includes(marker), `guide.js потерял ${marker}`);
  }
  const pages = readText(".github/workflows/pages.yml");
  assert.ok(pages.includes(shell));
  assert.ok(pages.includes(`APP_VERSION = "${version}"`));
  assert.ok(pages.includes(`MONOLITH v${version}`));
  assert.ok(pages.includes("sleep 20"));
  assert.ok(readText("CURRENT_SPEC.md").startsWith("# CURRENT_SPEC — earApp v5.65"));
  assert.ok(readText("CURRENT_SPEC.md").includes("APP_RELEASE=5.33"), "историческая строка v5.33 потеряна");
  assert.ok(readText("README.md").includes("## MONOLITH v5.60"));
  assert.equal((readText("README.md").match(/```/g) || []).length % 2, 0);
});










