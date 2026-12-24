import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CSS = path.join(ROOT, "public", "css");
const MODULES = path.join(CSS, "modules");

function readCss(file) {
  return fs.readFileSync(file, "utf8");
}
function css(...parts) {
  return readCss(path.join(CSS, ...parts));
}
function mod(name) {
  return readCss(path.join(MODULES, name));
}
function count(haystack, needle) {
  return haystack.split(needle).length - 1;
}
function block(source, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(escaped + "\\s*\\{([^}]*)\\}");
  const m = re.exec(source);
  assert.ok(m, `не найден блок ${selector}`);
  return m[1];
}
function allCssFiles() {
  const out = [];
  for (const entry of fs.readdirSync(CSS, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith(".css")) out.push(path.join(CSS, entry.name));
  }
  for (const entry of fs.readdirSync(MODULES, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith(".css")) out.push(path.join(MODULES, entry.name));
  }
  return out.sort();
}

test("v5.44 planner: собственные правила прокрутки", () => {
  const src = mod("planner.css");
  const body = block(src, ".planner-root");
  assert.match(body, /flex:\s*1 1 auto/);
  assert.match(body, /height:\s*100%/);
  assert.match(body, /min-height:\s*0/);
  assert.match(body, /overflow-y:\s*auto/);
  assert.match(body, /overscroll-behavior:\s*contain/);
  assert.match(body, /-webkit-overflow-scrolling:\s*touch/);
});

test("v5.44 planner: safe-area в padding", () => {
  const body = block(mod("planner.css"), ".planner-root");
  assert.match(body, /padding:\s*max\(14px,\s*env\(safe-area-inset-top\)\)\s*16px\s*calc\(24px \+ env\(safe-area-inset-bottom\)\)/);
});

test("v5.44 themes: :where вместо :root :is", () => {
  const src = css("themes.css");
  assert.ok(src.includes(":root :where(dialog, .card"), "ожидается :root :where(");
  assert.ok(!src.includes(":root :is(dialog, .card"), "старый :root :is( должен исчезнуть");
});

test("v5.44 themes: фоны карточек привязаны к моде", () => {
  const src = css("themes.css");
  for (const sel of [
    '[data-theme="editorial-light"][data-mode="light"]',
    '[data-theme="rusty-parchment"][data-mode="light"]',
    '[data-theme="stalker-pda"][data-mode="dark"]',
    '[data-theme="rammstein"][data-mode="dark"]',
    '[data-theme="rusty-lake"][data-mode="dark"]',
    '[data-theme="midnight-glow"][data-mode="dark"]',
  ]) {
    assert.ok(src.includes(sel), `нет мод-скоупа ${sel}`);
  }
});

test("v5.44 themes: 6 тем и токены контраста сохранены", () => {
  const src = css("themes.css");
  const themes = ["rammstein", "rusty-parchment", "rusty-lake", "midnight-glow", "editorial-light", "stalker-pda"];
  for (const theme of themes) {
    assert.ok(src.includes(`:root[data-theme="${theme}"] {`), `тема ${theme} отсутствует`);
  }
  assert.equal(count(src, "--toast-fg:"), 12, "ожидается 12 палитр с --toast-fg");
  assert.equal(count(src, "--toast-bg:"), 12, "ожидается 12 палитр с --toast-bg");
  for (const token of ["--dock-", "--ai-ok", "--r-", "--z-"]) {
    assert.ok(src.includes(token), `токен ${token} потерян`);
  }
});

test("v5.44 layout: сброс --glow-intensity удалён", () => {
  const src = css("layout.css");
  assert.ok(!src.includes(":root { --glow-intensity: 1; }"), "сброс 0..1 должен быть удалён");
  assert.ok(!/var\(--glow-intensity,\s*1\)/.test(src), "старая шкала 0..1 в тенях");
});

test("v5.44 layout: тени используют шкалу 0..100", () => {
  const src = css("layout.css");
  assert.ok(src.includes("calc(var(--glow-intensity, 85) / 100)"), "нужна нормализация 85/100");
  assert.ok(count(src, "calc(var(--glow-intensity, 85) / 100)") >= 3);
});

test("v5.44 layout: скрим переехал на #app::after z-index 33", () => {
  const src = css("layout.css");
  const body = block(src, "#app::after");
  assert.match(body, /z-index:\s*33/);
  assert.ok(src.includes('#app[data-screen="reader"]::after'), "нужно скрытие на читалке");
  assert.ok(src.includes('#app[data-screen="library"]::after'), "нужно скрытие на полке");
  assert.ok(!src.includes("body::after {"), "body::after больше не используется");
});

test("v5.44 layout: нативный select растянут по контейнеру", () => {
  const body = block(css("layout.css"), ".ui-select-native");
  assert.match(body, /position:\s*absolute\s*!important/);
  assert.match(body, /inset:\s*0 !important/);
  assert.match(body, /width:\s*100% !important/);
  assert.match(body, /height:\s*100% !important/);
  assert.match(body, /opacity:\s*0\.001 !important/);
  assert.match(body, /pointer-events:\s*none !important/);
});

test("v5.44 layout: .ui-select-close 44×44 и шит с dvh/safe-area", () => {
  const close = block(css("layout.css"), ".ui-select-close");
  assert.match(close, /width:\s*44px/);
  assert.match(close, /height:\s*44px/);
  assert.match(close, /min-height:\s*44px/);
  const sheet = block(css("layout.css"), ".ui-select-sheet");
  assert.match(sheet, /max-height:\s*min\(72dvh,\s*560px\)/);
  assert.match(sheet, /padding-bottom:\s*max\(12px,\s*env\(safe-area-inset-bottom,\s*0px\)\)/);
});

test("v5.44 layout: кнопка закрытия награды читаема и 44px", () => {
  const src = css("layout.css");
  assert.ok(src.includes('#toast[data-kind="reward"] .toast-reward-close'), "нет правила кнопки награды");
  assert.ok(!/#toast\[data-kind="reward"\] \.toast-reward-close\{[^}]*background:var\(--surface-raised\)/.test(src), "surface-raised запрещён");
  assert.ok(src.includes("color:var(--toast-fg) !important"));
  assert.ok(src.includes("min-height:44px"));
});

test("v5.44 hub: Inter первым в --app-font", () => {
  const src = css("hub.css");
  assert.ok(src.includes('--app-font: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;'));
  assert.ok(src.includes('font-family: var(--app-font)'));
});

test("v5.44 hub: выбор UI-шрифта через data-ui-font", () => {
  const src = css("hub.css");
  assert.ok(src.includes(":root[data-ui-font]"), "нужен :root[data-ui-font]");
  assert.ok(!src.includes(":root[data-font]"), "старый data-font должен исчезнуть");
  assert.ok(!src.includes("--font-ui: var(--font-ui)"), "самореференс --font-ui запрещён");
});

test("v5.44 hub: flex только у открытого диалога корзины", () => {
  const src = css("hub.css");
  const dialog = block(src, ".hub-trash-dialog");
  assert.ok(!/display:\s*flex/.test(dialog), "flex не должен быть в базовом .hub-trash-dialog");
  const open = block(src, ".hub-trash-dialog[open]");
  assert.match(open, /display:\s*flex/);
  assert.match(open, /flex-direction:\s*column/);
  const backdrop = block(src, ".hub-trash-dialog::backdrop");
  assert.match(backdrop, /rgba\(0,\s*0,\s*0,\s*0\.62\)/);
});

test("v5.44 vault: заголовок с многоточием и селектор с лимитом", () => {
  const src = mod("vault.css");
  const title = block(src, ".vault-top .vault-title");
  assert.match(title, /overflow:\s*hidden/);
  assert.match(title, /text-overflow:\s*ellipsis/);
  assert.ok(!/overflow:\s*visible/.test(title), "overflow: visible больше не нужен");
  const select = block(src, ".vault-top .ui-select");
  assert.match(select, /max-width:\s*44vw/);
});

test("v5.44 vault: пасс затемняется color-mix #000", () => {
  const src = mod("vault.css");
  assert.ok(src.includes("linear-gradient(145deg, color-mix(in srgb, var(--pass-color) 45%, #000), color-mix(in srgb, var(--pass-color) 30%, #000))"), "нужен градиент 45%/30% #000");
  assert.ok(count(src, "color-mix(in srgb, var(--pass-color) 45%, #000)") >= 2);
});

test("v5.44 habits: сетка на 9 дней 5 колонок", () => {
  const src = mod("habits.css");
  assert.ok(src.includes('.habits-cells[data-window="9"]'), "нет правила для 9 дней");
  const rule = block(src, '.habits-cells[data-window="9"],\n.habits-cells[data-window="10"]');
  assert.match(rule, /grid-template-columns:\s*repeat\(5,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(rule, /grid-auto-flow:\s*row/);
});

test("v5.44 habits: ячейки 48px и reduced-motion halo", () => {
  const src = mod("habits.css");
  assert.ok(src.includes('.habits-cells[data-window="9"] .habits-cell,\n.habits-cells[data-window="10"] .habits-cell { min-height: 48px; }'));
  assert.match(src, /\.habits-firework-halo \{ display: none;/);
  assert.ok(!src.includes("font-size: 8px"), "подписи меньше 10px недопустимы");
});

test("v5.44 reading: мёртвые 56px под полосой режимов убраны", () => {
  const src = css("reading.css");
  assert.ok(src.includes('#app[data-screen="reader"] { --modes-h: 0px; }'));
  assert.ok(src.includes(".mode-strip { display: none !important; }"));
});

test("v5.44 reader: поверхности paper и night", () => {
  const src = css("reader.css");
  const paper = block(src, ':root[data-reading-surface="paper"] #reader-scroll');
  assert.match(paper, /--surface:\s*#efe7d6/);
  assert.match(paper, /--surface-raised:\s*#fffdf7/);
  assert.match(paper, /--card-bg:\s*#efe7d6/);
  assert.match(paper, /--card-border:\s*1px solid #cbbb98/);
  const night = block(src, ':root[data-reading-surface="night"] #reader-scroll');
  assert.match(night, /--surface:\s*#141820/);
  assert.match(night, /--surface-raised:\s*#1b212c/);
  assert.match(night, /--border:\s*#2a323d/);
});

test("v5.44 ru_reader: свои токены для paper и night", () => {
  const src = mod("ru_reader.css");
  const paper = block(src, '.rur-root[data-surface="paper"]');
  for (const token of ["--bg:", "--surface:", "--surface-raised:", "--text:", "--muted:", "--border:"]) {
    assert.ok(paper.includes(token), `paper без ${token}`);
  }
  const night = block(src, '.rur-root[data-surface="night"]');
  assert.match(night, /--bg:\s*#0b0c0e/);
  assert.match(night, /--surface:\s*#141820/);
  assert.match(night, /--border:\s*#2a323d/);
});

test("v5.44 expenses: компактная пустая карточка и воздух снизу", () => {
  const src = mod("expenses.css");
  const empty = block(src, ".expenses-empty");
  assert.match(empty, /padding:\s*16px 14px/);
  const body = block(src, ".expenses-body");
  assert.match(body, /padding:\s*10px 10px calc\(28px \+ env\(safe-area-inset-bottom,\s*0px\)\)/);
});

test("v5.44 expenses: удаление и иконки 44px", () => {
  const src = mod("expenses.css");
  const del = block(src, ".expenses-root .expenses-quick-delete");
  assert.match(del, /width:\s*44px/);
  assert.match(del, /min-height:\s*44px/);
  const icon = block(src, ".expenses-icon-choice");
  assert.match(icon, /width:\s*44px/);
  assert.match(icon, /height:\s*44px/);
});

test("v5.44 news: шапка с safe-area и без жёсткой высоты", () => {
  const src = mod("news.css");
  assert.ok(!src.includes("height: 52px;\n  min-height: 52px;"), "жёсткая height:52px запрещена");
  assert.ok(src.includes("min-height: 52px;\n  padding: max(6px, env(safe-area-inset-top)) 12px 6px;"), "нужен safe-area padding-top");
  assert.ok(src.includes("body:has(dialog[open]) .news-root .ai-status-host"));
});

test("v5.44 ielts: safe-area сверху и читаемый line-height", () => {
  const src = css("ielts.css");
  assert.ok(src.includes(".ielts-head { display: flex; align-items: center; gap: 10px; padding: max(12px, env(safe-area-inset-top)) 14px 12px;"));
  assert.ok(src.includes("font: 600 15px/1.45 var(--font-ui)"));
});

test("v5.44 pronunciation: safe-area в padding-top и маска вкладок", () => {
  const src = mod("pronunciation.css");
  const head = block(src, ".pron-studio-sheet-head");
  assert.match(head, /padding:\s*max\(12px,\s*env\(safe-area-inset-top,\s*0px\)\)\s*14px\s*10px/);
  assert.ok(!head.includes("padding: 12px 14px calc(10px + env(safe-area-inset-top"), "safe-area не в padding-bottom");
  const tabs = block(src, ".pron-tabs");
  assert.match(tabs, /mask-image:\s*linear-gradient\(90deg, #000 0, #000 calc\(100% - 24px\), transparent 100%\)/);
  assert.match(tabs, /-webkit-mask-image:/);
  assert.match(tabs, /padding:\s*3px 26px 3px 3px/);
});

test("v5.44 inspiration/ru_reader/dictionary: обрезание и двойной отступ", () => {
  assert.ok(mod("inspiration.css").includes("padding-inline: 0; box-sizing: border-box;"));
  assert.ok(mod("ru_reader.css").includes("@media (prefers-reduced-motion: reduce) { .rur-shelf-fog::after { filter: none; } }"));
  assert.ok(!css("dictionary.css").includes("max-height: 54px"));
});

test("v5.44 srs/pronunciation: тёмные оттенки в светлой моде", () => {
  const srs = css("srs.css");
  assert.ok(srs.includes(':root[data-mode="light"] .srs-stamp-good'));
  assert.ok(srs.includes("color: #1d7a4d"));
  assert.ok(srs.includes("color: #b3261e"));
  const pron = mod("pronunciation.css");
  assert.ok(pron.includes(':root[data-mode="light"] .pron-word[data-status="attention"]'));
  assert.ok(pron.includes("color: #8a6412"));
});

test("v5.44 ошибки используют --danger, а не второй акцент", () => {
  assert.ok(mod("notes.css").includes("color: var(--danger, #c63b3b)"));
  assert.ok(mod("vault.css").includes(".vault-error { margin: 4px 0; font-size: 13px; color: var(--danger, #c63b3b); }"));
  assert.ok(mod("inspiration.css").includes(".insp-error { margin: 4px 0; font-size: 13px; color: var(--danger, #c63b3b); }"));
  assert.ok(!mod("notes.css").includes("var(--accent-2"));
  assert.ok(!mod("vault.css").includes("var(--accent-2"));
  assert.ok(!mod("inspiration.css").includes(".insp-error { margin: 4px 0; font-size: 13px; color: var(--accent-2"));
});

test("v5.44 ambient: touch targets 44px и лента категорий", () => {
  const src = css("ambient_fx.css");
  assert.match(block(src, ".ambience-now-remove"), /width:\s*44px/);
  assert.match(block(src, ".ambience-now-fav"), /min-height:\s*44px/);
  assert.match(block(src, ".focus-stepper-btn"), /min-height:\s*44px/);
  assert.match(block(src, ".ambience-sheet .ambience-card-fav"), /min-height:\s*36px/);
  const tabs = block(src, ".ambience-sheet .ambience-category-tabs");
  assert.match(tabs, /display:\s*flex/);
  assert.match(tabs, /gap:\s*4px/);
  assert.match(tabs, /overflow-x:\s*auto/);
  assert.ok(!tabs.includes("repeat(9"), "девять равных колонок больше не используются");
});

test("v5.44 глобальная гигиена: сбалансированные скобки", () => {
  for (const file of allCssFiles()) {
    const src = readCss(file);
    assert.equal(src.split("{").length - 1, src.split("}").length - 1, `несбалансированные {} в ${path.basename(file)}`);
  }
});

test("v5.44 глобальная гигиена: 26 CSS без сырого system-ui", () => {
  const files = allCssFiles();
  assert.ok(files.length >= 25, `ожидалось не меньше 25 CSS, найдено ${files.length}`);
  for (const file of files) {
    assert.ok(!readCss(file).includes("system-ui"), `system-ui найден в ${path.basename(file)}`);
  }
});

test("v5.44 глобальная гигиена: акцентные контролы через accent-fill", () => {
  const banned = /(?:^|[};]\s*)([^{};]*?(?:button|tab|chip|pill)[^{};]*?)\{([^}]*)\}/gi;
  for (const file of allCssFiles()) {
    const src = readCss(file);
    let m;
    while ((m = banned.exec(src)) !== null) {
      const [, selector, body] = m;
      if (/::?-(webkit-|moz-)?(slider|range)/.test(selector)) continue;
      assert.ok(!/background(?:-color)?:\s*var\(--accent\)\s*;/.test(body), `голый var(--accent) на контроле в ${path.basename(file)}: ${selector.trim().slice(0, 60)}`);
    }
  }
});

test("v5.44 ai_tutor: семантический guard зелёного", () => {
  const src = css("ai_tutor.css");
  for (const selector of [".ai-fix-new", ".ai-check-list li.ok", ".ai-live-result .ok", '.ai-live-status[data-state="active"]']) {
    const body = block(src, selector);
    assert.ok(!body.includes("var(--accent-2)"), `${selector} не должен использовать --accent-2`);
    assert.match(body, /color:\s*var\(--ai-ok/, `${selector} должен красить через --ai-ok`);
  }
  assert.equal(count(src, "var(--accent-2)"), 0);
});

test("v5.44: math_embed пробрасывает --paper-2 и шапка Сейфа держит селект компактным", async () => {
  const { readFileSync } = await import("node:fs");
  const mathSrc = readFileSync(new URL("../public/js/modules/math_embed.js", import.meta.url), "utf8");
  const vaultCss = readFileSync(new URL("../public/css/modules/vault.css", import.meta.url), "utf8");
  assert.match(mathSrc, /--paper-2.*var\(--surface\)/);
  assert.match(vaultCss, /\.vault-root \.vault-top \.ui-select[^}]*max-width:\s*112px/);
});
