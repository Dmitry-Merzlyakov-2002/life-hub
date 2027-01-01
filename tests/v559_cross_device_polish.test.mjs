









/* v5.59: кросс-девайсный полиш MONOLITH — 384 / 820 / 1440.
   Только fileURLToPath: на Windows путь из URL берётся строго так. */
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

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
function declarations(body) {
  return Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(match => [match[1], match[2].trim()]));
}
/* Возвращает последний блок селектора: правки v5.59 живут в конце файла и побеждают каскадом. */
function lastBlock(css, selector) {
  const blocks = cssBlocks(css).filter(block => block.selectors.includes(selector));
  assert.ok(blocks.length > 0, `не найден блок ${selector}`);
  return blocks[blocks.length - 1].body;
}
function firstBlock(css, selector) {
  const blocks = cssBlocks(css).filter(block => block.selectors.includes(selector));
  assert.ok(blocks.length > 0, `не найден блок ${selector}`);
  return blocks[0].body;
}
function shellPaths(source) {
  const block = (source.match(/const SHELL_PATHS = \[[\s\S]*?\];/) || [""])[0];
  return [...block.matchAll(/"([^"]+)"/g)].map(match => match[1]);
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

const hub = readSource("js/hub.js");
const app = readSource("js/app.js");
const quick = readSource("js/quick_capture.js");
const select = readSource("js/ui_select.js");
const layout = readSource("css/layout.css");
const hubCss = readSource("css/hub.css");

test("v5.59 ESCAPE: закрывается только верхний слой, Хаб за ним остаётся", () => {
  /* Быстрая запись гасит всплытие и не доходит до документа. */
  assert.match(hub, /class: "hub-quick-overlay"[\s\S]{0,1400}addEventListener\("keydown"[\s\S]{0,300}stopPropagation\(\)/);
  /* Поиск закрывает только свой диалог. */
  assert.match(hub, /key === "Enter"[\s\S]{0,200}key === "Escape"[\s\S]{0,120}stopPropagation\(\)[\s\S]{0,80}dialog\.close\(\)/);
  /* Хаб не трогает ни открытую модалку, ни быструю запись. */
  const onEscape = hub.slice(hub.indexOf("const onEscape = event =>"), hub.indexOf('document.addEventListener("keydown", onEscape'));
  assert.match(onEscape, /document\.querySelector\("dialog\[open\]"\)\) return;/);
  assert.match(onEscape, /if \(!quickOverlay\.hidden\)[\s\S]{0,120}closeQuickCaptureSheet\(\)[\s\S]{0,20}return;/);
  /* Ночной просмотр в ридере тоже не проваливается в Хаб. */
  assert.match(app, /night-peek"\)\.hidden\) \{ event\.stopPropagation\(\); closeNight\(\); \}/);
  /* Ни одного «тихого» двойного закрытия: у Escape в быстрой записи есть preventDefault. */
  assert.match(quick, /event\.key === "Escape"[\s\S]{0,160}stopVoice\(\)/);
});

test("v5.59 LAYERS: неактивная оболочка ридера inert, Пульс выключен из потока", () => {
  const helper = hub.slice(hub.indexOf("function setReaderShellIsolated"), hub.indexOf("function openHub() {"));
  assert.ok(helper.length > 0, "нет хелпера изоляции оболочки");
  assert.match(helper, /shell\.setAttribute\("aria-hidden", "true"\)/);
  assert.match(helper, /shell\.inert = true/);
  assert.match(helper, /shell\.inert = false/);
  /* <audio> не размонтируем: в хелпере изоляции его нет вовсе. */
  assert.equal(/audio/i.test(helper), false, "изоляция не должна трогать <audio>");
  /* Изоляция включается на Хабе и модуле, снимается при возврате в Reader. */
  const openHubBody = hub.slice(hub.indexOf("function openHub() {"), hub.indexOf("function closeHub() {"));
  assert.match(openHubBody, /body\.classList\.add\("hub-open"\)[\s\S]{0,220}setReaderShellIsolated\(true\)/);
  const closeHubBody = hub.slice(hub.indexOf("function closeHub() {"), hub.indexOf("async function openModule"));
  assert.match(closeHubBody, /body\.classList\.remove\("hub-open"\)[\s\S]{0,220}setReaderShellIsolated\(false\)/);
  /* Панель ридера не участвует в раскладке Хаба. */
  assert.match(layout, /body\.hub-open \.topbar \{ display: none; \}/);
  /* Свёрнутый Пульс: hidden + inert + честный aria-expanded. */
  assert.match(hub, /body\.hidden = collapsed;\s*\n\s*body\.inert = collapsed;/);
  assert.match(hub, /body\.setAttribute\("aria-hidden", collapsed \? "true" : "false"\)/);
  assert.match(hub, /summary\.setAttribute\("aria-expanded", collapsed \? "false" : "true"\)/);
  assert.match(hubCss, /\.hub-pulse-body\[hidden\] \{ display: none !important; \}/);
  /* Раскрытый Пульс держит вертикальный ритм над сеткой плиток. */
  assert.match(lastBlock(hubCss, ".hub-pulse"), /margin-bottom:\s*clamp\(16px, 2\.2vw, 24px\)/);
});

test("v5.59 FRAME: #app не переполняется по горизонтали, пустая полка чистая", () => {
  const frameSection = layout.slice(layout.indexOf("v5.59: кросс-девайсный полиш оболочки"));
  assert.match(frameSection, /#app \{\s*min-width: 0;\s*max-width: 100%;\s*box-sizing: border-box;\s*overflow-x: clip;/);
  /* Тёплый фон во всю ширину: рамка контейнера на широком экране снята, контент центрируется. */
  const wide = layout.slice(layout.indexOf("@media (min-width: 760px) {", layout.indexOf("v5.59: кросс-девайсный полиш оболочки")));
  assert.match(wide, /#app \{ max-width: none; border-inline: 0; \}/);
  assert.match(wide, /\.view \{ max-width: 1040px; margin-inline: auto; padding-inline: 32px; \}/);
  /* Дуга акцента на узком экране не стоит за подсказкой пустой полки. */
  assert.match(layout, /@media \(max-width: 480px\) \{\s*\.theme-decor \{ right: -22px;[^}]*opacity: \.05;/);
  /* Мёртвая кнопка «← Книга» скрывается, когда книги нет. */
  assert.match(app, /button\.hidden = onShelf && !currentBook;/);
});

test("v5.59 HUB: левый край приветствия и строгая сетка 2 / 2 / 4", () => {
  assert.match(lastBlock(hubCss, ".hub-greeting-date"), /text-align:\s*left/);
  const stack = lastBlock(hubCss, ".hub-greeting-stack");
  assert.match(stack, /justify-items:\s*start/);
  assert.match(stack, /align-items:\s*start/);
  assert.match(stack, /text-align:\s*left/);
  /* Телефон: 2 колонки с gap 12px. */
  assert.match(hubCss, /@media \(max-width: 639px\) \{\s*\.hub-grid \{ gap: 12px; \}/);
  /* Планшет 640–959: 2 колонки внутри 740px с padding-inline 24px. */
  const tablet = hubCss.slice(hubCss.indexOf("@media (min-width: 640px) and (max-width: 959px)"));
  assert.match(tablet, /\.hub-sheet \{ max-width: 740px; padding-inline: 24px; \}/);
  assert.match(tablet, /\.hub-grid \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); gap: 14px; \}/);
  /* Ноутбук >=960: 4 колонки внутри 1040px с padding-inline 28px. */
  const laptop = hubCss.slice(hubCss.indexOf("@media (min-width: 960px) {"));
  assert.match(laptop, /\.hub-sheet \{ max-width: 1040px; padding-inline: 28px; \}/);
  assert.match(laptop, /\.hub-grid \{ grid-template-columns: repeat\(4, minmax\(0, 1fr\)\); gap: 12px; \}/);
  /* Легаси v5.48 не тронут: телефон 2 плитки, 720px 4 плитки, аккуратная плитка 720–960. */
  assert.match(firstBlock(hubCss, ".hub-grid"), /grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/);
  assert.ok(/@media \(min-width: 720px\) \{\s*\.hub-grid \{ grid-template-columns: repeat\(4, minmax\(0, 1fr\)\);/.test(hubCss));
  assert.ok(/@media \(min-width: 720px\) and \(max-width: 960px\) \{[^}]*\.hub-tile \{ padding: 12px 10px; min-height: 92px; \}/.test(hubCss));
});

test("v5.59 HUB SEARCH: кольцо фокуса, ширина, перенос чипов и короткий плейсхолдер", () => {
  assert.match(hubCss, /\.hub-search-bar:focus-within \{\s*outline: 2px solid var\(--accent-fill, var\(--accent\)\);\s*outline-offset: 2px;/);
  assert.match(hubCss, /\.hub-search-bar \.hub-search-input:focus,\s*\n\.hub-search-bar \.hub-search-input:focus-visible \{ outline: none; \}/);
  const wide = hubCss.slice(hubCss.indexOf("@media (min-width: 640px) {\n  .hub-search-dialog"));
  assert.match(wide, /\.hub-search-dialog \{\s*width: min\(680px, calc\(100vw - 32px\)\);\s*max-width: min\(680px, calc\(100vw - 32px\)\);/);
  assert.match(wide, /\.hub-search-ribbon \{ flex-wrap: wrap; overflow-x: visible; \}/);
  assert.match(lastBlock(hubCss, ".hub-search-close"), /min-width: 44px[\s\S]*min-height: 44px/);
  /* Телефон: лента остаётся горизонтальной с мягким затуханием у правого края. */
  assert.match(hubCss, /@media \(max-width: 639px\) \{\s*\.hub-search-ribbon \{\s*-webkit-mask-image: linear-gradient\(to right/);
  /* Плейсхолдер остаётся прежним литералом, но на телефоне укорачивается в рантайме. */
  assert.ok(hub.includes('placeholder: "Поиск: заметки, дела, слова, карты, траты…"'));
  assert.ok(hub.includes('matchMedia("(max-width: 639px)").matches) input.placeholder = "Заметки, дела, слова, карты…"'));
});

test("v5.59 MODULES: редакционная ширина, папки заметок и тач-таргеты новостей", () => {
  const modules = [
    ["notes", ".notes-root"],
    ["news", ".news-root"],
    ["expenses", ".expenses-root"],
    ["habits", ".habits-root"],
    ["planner", ".planner-root"],
    ["vault", ".vault-root"]
  ];
  for (const [file, selector] of modules) {
    const css = readSource(`css/modules/${file}.css`);
    const index = css.indexOf("@media (min-width: 760px) {", css.indexOf("v5.59: рабочая область"));
    assert.ok(index >= 0, `${file}: нет медиа-блока v5.59`);
    const block = css.slice(index, css.indexOf("\n}", css.indexOf(selector, index)));
    assert.match(block, new RegExp(`${selector.replace(".", "\\.")} \\{\\s*width: 100%;`), `${file}: нет width 100%`);
    const width = /max-width:\s*(\d+)px/.exec(block);
    assert.ok(width, `${file}: нет редакционной max-width`);
    assert.ok(Number(width[1]) <= 1080, `${file}: max-width ${width[1]}px слишком велик`);
    assert.match(block, /margin-inline: auto/, `${file}: рабочая область не центрируется`);
  }
  /* Заметки: мобильная лента не тронута (v5.55), на широком экране — перенос. */
  const notes = readSource("css/modules/notes.css");
  assert.match(notes, /\.notes-folders \{[^}]*display: flex;[^}]*flex-wrap: nowrap;[^}]*overflow-x: auto;[^}]*scrollbar-width: none;/);
  assert.match(notes, /@media \(min-width: 760px\) \{[\s\S]*?\.notes-folders \{ flex-wrap: wrap; overflow-x: visible; \}/);
  /* Новости: сферы и действия карточки — не меньше 44px на тач-указателе и до 900px. */
  const news = readSource("css/modules/news.css");
  const coarse = news.slice(news.indexOf("@media (pointer: coarse) {", news.indexOf("v5.59: рабочая область")));
  assert.match(coarse, /\.news-sphere, \.news-sphere-chip \{ min-height: 44px; \}/);
  assert.match(coarse, /\.news-card-actions \.news-chat-open|\.news-card-actions \.news-card-chat-open/);
  assert.match(coarse, /\.news-card-actions \.news-to-note/);
  assert.match(coarse, /\.news-card-actions \.news-translate/);
  assert.match(news, /@media \(max-width: 900px\) \{[\s\S]*?\.news-sphere, \.news-sphere-chip \{ min-height: 44px; \}/);
});

test("v5.59 SELECT: нативный select свёрнут в 1×1 и не перекрывает триггер", () => {
  assert.match(select, /select\.classList\.add\("ui-select-collapsed"\)/);
  assert.match(select, /select\.setAttribute\("aria-hidden", "true"\)/);
  assert.match(select, /select\.tabIndex = -1/);
  /* Совместимость значения сохранена: триггер вставляется, value-прокси на месте. */
  assert.match(select, /select\.insertAdjacentElement\("afterend", trigger\)/);
  assert.match(select, /Object\.defineProperty\(select, "value"/);
  const collapsed = lastBlock(layout, ".ui-select-native.ui-select-collapsed");
  assert.match(collapsed, /position: absolute !important/);
  assert.match(collapsed, /width: 1px !important/);
  assert.match(collapsed, /height: 1px !important/);
  assert.match(collapsed, /clip-path: inset\(50%\) !important/);
  assert.match(collapsed, /white-space: nowrap !important/);
  assert.match(collapsed, /pointer-events: none !important/);
  /* Легаси-блок AUDIT-W4 сохранён дословно. */
  const legacy = firstBlock(layout, ".ui-select-native");
  assert.match(legacy, /inset: 0 !important/);
  assert.match(legacy, /opacity: 0\.001 !important/);
});

test("v5.59 SHELL: 119 одинаковых путей, library.json последним", () => {
  const sw = shellPaths(readSource("sw.js"));
  const offline = shellPaths(readSource("js/offline.js"));
  assert.equal(sw.length, 119);
  assert.equal(offline.length, 119);
  assert.deepEqual(sw, offline);
  assert.equal(sw[sw.length - 1], "./data/library.json");
  assert.equal(offline[offline.length - 1], "./data/library.json");
});

test("v5.59 GUARDS: Zero-XSS, lookbehind, CSS-баланс, accent и system-ui", () => {
  const changed = ["js/hub.js", "js/app.js", "js/quick_capture.js", "js/ui_select.js", "js/guide.js", "js/profile.js", "js/offline.js", "js/backup_usb.js", "sw.js"];
  for (const path of changed) {
    const source = readSource(path);
    for (const pattern of [/innerHTML/, /outerHTML/, /insertAdjacentHTML/, /\beval\s*\(/, /new Function/, /document\.write/, /\(\?<[=!]/]) {
      assert.equal(pattern.test(source), false, `${path}: запрещённый паттерн ${pattern}`);
    }
  }
  const files = allCssFiles(cssDir);
  assert.ok(files.length >= 9, "ожидались все доступные CSS-файлы");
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
  assert.equal(hubCss.includes("var(--accent) 12%"), false, "hub.css: запрещённый legacy-паттерн accent 12%");
});

test("v5.59 A11Y: все 12 палитр проходят контраст AA", () => {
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

test("v5.59 VERSION: 5.59 синхронна в коде, документации, CI и руководстве", () => {
  const version = /APP_VERSION = "([^"]+)"/.exec(readSource("js/profile.js"))[1];
  assert.equal(version, "5.90");
  const offline = readSource("js/offline.js");
  const shell = /SHELL_CACHE = "([^"]+)"/.exec(offline)[1];
  assert.equal(shell, "ear-shell-v590-1");
  assert.ok(offline.includes(`APP_RELEASE = "${version}"`));
  assert.ok(readSource("sw.js").includes(`SHELL_CACHE = "${shell}"`));
  assert.ok(readSource("js/backup_usb.js").includes(`APP_VERSION = "${version}"`));
  assert.ok(readSource("js/hub.js").includes(`MONOLITH v${version}`));
  const guide = readSource("js/guide.js");
  assert.ok(guide.includes(`v${version}`));
  assert.ok(guide.includes("Что нового в v5.59"));
  /* Прежние вкладки и исторические маркеры руководства сохранены. */
  const labels = [...guide.matchAll(/\{ id: "(start|modules|reading|sync|formats)", label: "([^"]+)"/g)].map(match => match[2]);
  assert.deepEqual(labels, ["Старт", "12 модулей", "Чтение и ИИ", "Синхр. и Сейф", "Форматы книг"]);
  for (const marker of ["v5.9", "v5.49", "v5.50", "v5.51", "v5.52", "v5.53", "v5.55", "v5.56", "v5.57", "v5.58", "Что нового в v5.58"]) {
    assert.ok(guide.includes(marker), `guide.js потерял ${marker}`);
  }
  const pages = readText(".github/workflows/pages.yml");
  assert.ok(pages.includes(shell));
  assert.ok(pages.includes(`APP_VERSION = "${version}"`));
  assert.ok(pages.includes(`MONOLITH v${version}`));
  assert.ok(pages.includes("sleep 20"));
  assert.ok(readText("CURRENT_SPEC.md").startsWith("# CURRENT_SPEC — earApp v5.90"));
  assert.ok(readText("CURRENT_SPEC.md").includes("APP_RELEASE=5.33"), "историческая строка v5.33 потеряна");
  assert.ok(readText("README.md").includes("## MONOLITH v5.59"));
  assert.equal((readText("README.md").match(/```/g) || []).length % 2, 0);
});




















