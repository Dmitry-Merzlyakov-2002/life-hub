
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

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

test("v5.52 DIALOGS: закрытые checkout и techlog не перекрывают экран", () => {
  const vault = readSource("css/modules/vault.css");
  assert.match(vault, /\.vault-dialog\.vault-checkout-pass\[open\]\s*\{[^}]*display:\s*grid/);
  assert.match(vault, /\.vault-dialog\.vault-checkout-pass:not\(\[open\]\)\s*\{\s*display:\s*none/);
  const hub = readSource("css/hub.css");
  assert.match(hub, /\.hub-techlog-dialog\[open\]\s*\{[^}]*display:\s*flex/);
  assert.match(hub, /\.hub-techlog-dialog:not\(\[open\]\)\s*\{\s*display:\s*none/);
});

test("v5.52 OLED: filter brightness только при реальном диммере Rammstein", () => {
  const css = readSource("css/themes.css");
  const app = readSource("js/app.js");
  assert.match(app, /--oled-brightness/);
  assert.match(app, /dataset\.oledDim/);
  assert.match(css, /:root\[data-theme="rammstein"\]\[data-oled-dim="1"\] #app/);
  for (const block of cssBlocks(css)) {
    if (!/filter:\s*brightness\(var\(--oled-brightness\)\)/.test(block.body)) continue;
    for (const selector of block.selectors) {
      assert.match(selector, /data-oled-dim="1"/, `filter brightness без data-oled-dim: ${selector}`);
    }
  }
});

test("v5.52 OVERLAYS: quote modal, toast и AI-пилюля не конфликтуют", () => {
  const hub = readSource("css/hub.css");
  assert.match(hub, /\.hub-quote-layer\s+\.hub-quote-card\s*\{[^}]*margin:\s*auto[^}]*padding:\s*18px 18px 16px/);
  const layout = readSource("css/layout.css");
  const toast = /#toast\s*\{[^}]*z-index:\s*(\d+)/.exec(layout);
  assert.ok(toast, "#toast должен иметь z-index");
  assert.ok(Number(toast[1]) >= 1600, `#toast z-index >= 1600, сейчас ${toast[1]}`);
  const news = readSource("css/modules/news.css");
  assert.match(news, /body:has\(dialog\[open\]\) \.news-root #ai-status-open/);
});

test("v5.52 WCAG: чекбоксы, квизы, --warn и светлые темы читаемы", () => {
  const srs = readSource("css/srs.css");
  const check = /\.srs-triage-check\s*\{[^}]*\}/.exec(srs)[0];
  assert.doesNotMatch(check, /#ffffff|#fff\b/i, "чекбокс без белой заливки");
  assert.match(check, /background-color:\s*var\(--surface-raised/);
  const checked = /\.srs-triage-check:checked\s*\{[^}]*\}/.exec(srs)[0];
  assert.doesNotMatch(checked, /#ffffff|#fff\b/i, "галочка без белого штриха");
  assert.match(checked, /var\(--on-accent/);
  assert.match(srs, /\.srs-root \.srs-option\.srs-opt-ok[^{]*\{[^}]*var\(--ai-ok\)/);
  assert.match(srs, /\.srs-root \.srs-option\.srs-opt-bad[^{]*\{[^}]*var\(--danger\)/);
  assert.match(srs, /\.srs-context[^{]*\{[^}]*var\(--font-book\)/);
  const themes = readSource("css/themes.css");
  assert.match(themes, /:root\[data-mode="light"\]\s*\{\s*--warn:\s*#8a5a00/);
  assert.match(themes, /:root\[data-mode="dark"\]\s*\{\s*--warn:\s*#e8b85a/);
  assert.match(themes, /\[data-theme="editorial-light"\]\[data-mode="light"\]/);
  assert.match(themes, /\[data-theme="rusty-parchment"\]\[data-mode="light"\]/);
  const profile = readSource("css/profile.css");
  assert.doesNotMatch(profile, /\.cab-tab:not\(\[aria-selected="true"\]\)[^{]*\{[^}]*color:\s*var\(--r-paper\)/);
});

test("v5.52 WCAG: все 12 палитр проходят контраст AA", () => {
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

test("v5.52 INTERACTIONS: DnD привычек, меню книги, тач-зоны и 16px ввод", () => {
  const habits = readSource("css/modules/habits.css");
  const dead = /\.habits-card:not\(\.is-drop-before\)::before[^{]*\{[^}]*\}/.exec(habits);
  assert.ok(dead && !/!important/.test(dead[0]), "правило не должно блокировать drop-линию через !important");
  assert.match(habits, /\.habits-card\.is-drop-before::before/);
  const layout = readSource("css/layout.css");
  assert.match(layout, /\.book-card\s*\{[^}]*overflow:\s*visible/);
  assert.match(layout, /\.book-card\.hero\s*\{[^}]*overflow:\s*visible/);
  assert.match(layout, /\.book-card\s*>\s*\.book-fog(?:,\s*\.book-card\.hero\s*>\s*\.book-fog)?\s*\{[^}]*overflow:\s*hidden/);
  const hub = readSource("css/hub.css");
  assert.doesNotMatch(hub, /\.hub-head-actions \.hub-icon-btn\s*\{[^}]*width:\s*42px/);
  assert.match(hub, /\.hub-head-actions \.hub-icon-btn\s*\{[^}]*width:\s*44px/);
  const planner = readSource("css/modules/planner.css");
  assert.match(planner, /@media\s*\(pointer:\s*coarse\)/);
  assert.match(planner, /font-size:\s*16px/);
  for (const selector of [".srs-triage-text", ".notes-e2e-conflict input", ".vault-e2e-conflict input", ".planner-input", ".expenses-field select", ".habits-field input", ".rur-search", ".pron-input", ".ai-settings input", ".ambience-save-input"]) {
    assert.ok(planner.includes(selector), `16px правило должно покрывать ${selector}`);
  }
  for (const path of ["css/modules/news.css", "css/modules/notes.css", "css/modules/vault.css", "css/modules/habits.css", "css/modules/roadmap.css"]) {
    assert.match(readSource(path), /min-height:\s*44px/, `${path}: 44px touch target`);
  }
});

test("v5.52 CSS CI: баланс скобок, system-ui, accent guard и Zero-XSS", () => {
  const cssRoot = new URL("../public/css/", import.meta.url);
  const cssFiles = readdirSync(cssRoot, { recursive: true }).filter(name => String(name).endsWith(".css")).map(name => String(name).replace(/\\/g, "/"));
  assert.ok(cssFiles.length >= 25, `ожидалось не меньше 25 CSS-файлов, сейчас ${cssFiles.length}`);
  for (const name of cssFiles) {
    const css = readSource("css/" + name);
    assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, `${name}: баланс {}`);
    assert.ok(!css.includes("system-ui"), `${name}: без raw system-ui`);
    assert.doesNotMatch(css, /(?:button|btn|tab|-tab|chip|pill)[^{}{\n]*\{[^{}]*background(?:-color)?:\s*var\(--accent\)\s*;/i, `${name}: accent-fill`);
  }
  const jsFiles = ["js/app.js", "js/offline.js", "js/profile.js", "js/hub.js", "js/backup_usb.js", "js/guide.js", "sw.js"];
  for (const path of jsFiles) {
    const raw = readSource(path);
    assert.doesNotMatch(raw, /innerHTML|outerHTML|insertAdjacentHTML|eval\(|new Function|document\.write/, `${path}: Zero-XSS в сыром тексте`);
    assert.doesNotMatch(raw, /\(\?<[=!]/, `${path}: без lookbehind`);
  }
  const sw = shellPaths(readSource("sw.js"));
  const offline = shellPaths(readSource("js/offline.js"));
  assert.equal(sw.length, 119);
  assert.deepEqual(sw, offline);
  assert.equal(sw[sw.length - 1], "./data/library.json");
});

test("v5.52 DOCS: README fences сбалансированы, CURRENT_SPEC на байте 0", () => {
  const version = /APP_VERSION = "([^"]+)"/.exec(readSource("js/profile.js"))[1];
  const readme = readText("README.md");
  assert.equal((readme.match(/```/g) || []).length % 2, 0, "чётное число ``` в README");
  assert.ok(readme.includes(`## MONOLITH v${version}`));
  const spec = readText("CURRENT_SPEC.md");
  assert.ok(spec.startsWith(`# CURRENT_SPEC — earApp v${version}`), "CURRENT_SPEC начинается с заголовка");
  assert.ok(!spec.includes("ear-shell-v546-1"));
  assert.ok(!spec.includes("Band 7.5"));
});
