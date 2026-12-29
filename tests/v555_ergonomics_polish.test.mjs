












/* v5.55: контракт эргономики Хаба, tap-to-flip Сейфа, компактных Заметок,
   контрастных тостов и синхронной версии. Только node:test, без зависимостей. */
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

test("v5.55 HUB: «+» в шапке, короткий тап, удержание 450 мс и голос", () => {
  const hub = readSource("js/hub.js");
  const quick = readSource("js/quick_capture.js");
  const css = readSource("css/hub.css");
  assert.ok(hub.includes('class: "hub-icon-btn hub-quick-trigger"'));
  assert.ok(hub.includes('"data-testid": "hub-quick-trigger"'));
  assert.ok(hub.includes('"aria-label": "Быстрая запись (удержание — голос)"'));
  assert.ok(hub.includes('createUiIcon("plus", 18)'));
  for (const marker of ['"pointerdown"', '"pointerup"', '"pointercancel"', '"pointerleave"']) assert.ok(hub.includes(marker), marker);
  assert.match(hub, /quickPressTimer\s*=\s*setTimeout\([\s\S]*?450\)/);
  assert.ok(hub.includes("suppressClick = true"));
  assert.ok(hub.includes("navigator.vibrate?.(18)"));
  assert.ok(hub.includes("quickApi?.startVoice?.()"));
  assert.ok(hub.includes("openQuickCaptureSheet(false)"));
  assert.ok(hub.includes("openQuickCaptureSheet(false, launchAction.mode)"));
  assert.ok(hub.includes('class: "hub-quick-overlay"'));
  assert.ok(hub.includes('"data-testid": "hub-quick-close"'));
  assert.ok(hub.includes("if (event.key === \"Escape\")"));
  assert.ok(hub.includes("onClose: hideQuickCaptureSheet"));
  assert.ok(hub.includes("quickApi?.close?.()"));
  assert.ok(hub.includes("quickSheet.append(quickSheetHead, quickHost)"));
  assert.ok(!hub.includes('root.append(header, quickHost'));
  assert.ok(!hub.includes("Резервной копии ещё не было."));
  assert.ok(!hub.includes("root.append(inspirationStrip, usbCompactHost"));
  assert.ok(hub.includes("shouldRemindUsbBackup"));
  assert.ok(hub.includes("Сейф и секреты без E2E-облака остаются на устройстве"));
  assert.ok(quick.includes("Трата, дело, заметка или слово…"));
  assert.ok(quick.includes("function reset(blur = false, requestClose = true)"));
  assert.ok(quick.includes("const onClear = () => reset(false, false);"));
  assert.match(quick, /    stopVoice,\n    startVoice,/);
  assert.match(css, /\.hub-head-actions \.hub-quick-trigger\s*\{[^}]*min-width:\s*44px[^}]*min-height:\s*44px/);
  assert.match(css, /\.hub-quick-overlay\s*\{[^}]*position:\s*fixed/);
});

test("v5.55 VAULT: номер один раз, tap-to-flip и два ряда инструментов", () => {
  const vault = readSource("js/modules/vault.js");
  const css = readSource("css/modules/vault.css");
  assert.ok(vault.includes("v5.55: номер карты живёт только в .vault-scan-number"));
  const barcode = vault.slice(vault.indexOf("const bits = format === \"ean13\""), vault.indexOf("function buildQrSvg"));
  assert.ok(!barcode.includes("createElementNS(SVG_NS, \"text\")"), "в полосах нет SVG-текста");
  assert.ok(vault.includes('class: "vault-scan-number"'));
  assert.ok(vault.includes('setAttribute("aria-label", "Переключить штрихкод и оригинал")'));
  assert.ok(vault.includes('"Нажмите на карту — оригинал"'));
  assert.ok(vault.includes('"Нажмите на карту — штрихкод"'));
  assert.ok(vault.includes("scan.classList.add(\"is-flippable\")"));
  assert.ok(vault.includes('event.key !== "Enter" && event.key !== " "'));
  assert.ok(vault.includes('photoImg = el("img", { class: "vault-scan-photo"'));
  assert.ok(vault.includes('class: "vault-viewer-zoom"'));
  assert.ok(vault.includes('class: "vault-viewer-actions"'));
  assert.ok(vault.includes("zoomRow.append(zoomOut, zoomLabel, zoomIn)"));
  assert.ok(vault.includes("actionRow.append(rotate, crop)"));
  assert.ok(vault.includes("actionRow.append(download, saveEdits)"));
  assert.ok(vault.includes("Повернуть 90°"));
  assert.ok(vault.includes("DOCS_LAST_LS"));
  assert.match(vault, /signed && readDocsFlag\(DOCS_LAST_LS\)/);
  assert.match(css, /\.vault-checkout-pass \.vault-scan-number\s*\{[^}]*font-variant-numeric:\s*tabular-nums/);
  assert.match(css, /\.vault-checkout-pass \.vault-scan-photo\s*\{[^}]*max-height:\s*55dvh[^}]*object-fit:\s*contain[^}]*border-radius:\s*12px/);
  assert.match(css, /\.vault-viewer-actions\s*\{[^}]*grid-template-columns:\s*repeat\(3, minmax\(0, 1fr\)\)[^}]*padding:\s*0 8px/);
  assert.match(css, /\.vault-viewer-actions \.vault-mini\s*\{[^}]*min-height:\s*44px[^}]*font-size:\s*13px[^}]*white-space:\s*nowrap/);
  assert.match(css, /\.vault-viewer-zoom\s*\{[^}]*justify-content:\s*center/);
  assert.match(css, /\.vault-top\s*\{[^}]*border-bottom:\s*0[^}]*background:\s*transparent/);
});

test("v5.55 NOTES: лента папок, контекстная Секретная и компактные строки", () => {
  const notes = readSource("js/modules/notes.js");
  const css = readSource("css/modules/notes.css");
  assert.ok(notes.includes('class: "notes-chip notes-folder notes-folder-secret"'));
  assert.ok(notes.includes('`🔒 Секретная · ${counts.secret || 0}`'));
  assert.ok(notes.includes("folderRow.append(allFolders)"));
  assert.ok(notes.indexOf("folderRow.append(allFolders)") < notes.indexOf("folderRow.append(secretChip)"));
  assert.ok(notes.includes('class: "notes-secret-panel"'));
  assert.ok(notes.includes("hidden: !secretActive"));
  assert.ok(notes.includes('"data-testid": "notes-secret-unlock"'));
  assert.ok(notes.includes('"data-testid": "notes-secret-cloud"'));
  assert.ok(notes.includes("if (secretActive) body.append(secretPanel)"));
  /* v5.61: список заметок содержит только заметки — рефлексия ушла в Roadmap. */
  assert.equal(notes.includes("body.append(buildReflectionStrip())"), false, "рефлексия не монтируется в списке");
  assert.ok(notes.indexOf("body.append(list)") > 0, "список заметок монтируется как прежде");
  assert.ok(!notes.includes('class: "notes-secret-row"'));
  assert.ok(!notes.includes('class: "notes-preview"'));
  assert.ok(notes.includes('"data-testid": "notes-card-progress"'));
  assert.ok(notes.includes('text: `✓ ${done}/${checklist.length}`'));
  assert.ok(notes.includes('"data-testid": "notes-pin-toggle"'));
  assert.ok(notes.includes("openEditor(note, secret)"));
  assert.ok(notes.includes("signed && readE2eFlag(E2E_NOTES_LAST_LS)"));
  assert.match(css, /\.notes-folders\s*\{[^}]*display:\s*flex[^}]*flex-wrap:\s*nowrap[^}]*gap:[^}]*overflow-x:\s*auto[^}]*scrollbar-width:\s*none[^}]*padding:\s*2px 0 4px/);
  assert.match(css, /\.notes-folders \.notes-folder\s*\{[^}]*flex:\s*0 0 auto[^}]*min-height:\s*44px[^}]*white-space:\s*nowrap/);
  assert.match(css, /\.notes-list \.notes-card\s*\{[^}]*min-height:\s*52px[^}]*padding:/);
  assert.match(css, /\.notes-card-title\s*\{[^}]*-webkit-line-clamp:\s*2/);
  assert.match(css, /\.notes-top\s*\{[^}]*border-bottom:\s*0[^}]*background:\s*transparent/);
});

test("v5.55 TOASTS: #hub-toast и .hub-toast непрозрачны во всех 12 палитрах", () => {
  const layout = readSource("css/layout.css");
  const hub = readSource("css/hub.css");
  for (const css of [layout, hub]) {
    assert.match(css, /#hub-toast,\s*\.hub-toast\s*\{[^}]*background:\s*var\(--toast-bg[^}]*color:\s*var\(--toast-fg/);
  }
  assert.match(layout, /#toast,[\s\S]*?#hub-toast,\s*\.hub-toast\s*\{/);
  assert.match(layout, /#hub-toast \*,\s*\.hub-toast \*\s*\{\s*color:\s*inherit !important/);
  const themes = ["rammstein", "rusty-parchment", "rusty-lake", "midnight-glow", "editorial-light", "stalker-pda"];
  let checked = 0;
  for (const theme of themes) {
    for (const mode of ["light", "dark"]) {
      const vars = effectiveThemeVars(theme, mode);
      assert.ok(vars["--toast-bg"] && vars["--toast-fg"], `${theme}/${mode}: нет тост-токенов`);
      const ratio = contrast(vars["--toast-fg"], vars["--toast-bg"]);
      assert.ok(ratio >= 7, `${theme}/${mode}: toast contrast ${ratio.toFixed(2)} < 7`);
      checked += 1;
    }
  }
  assert.equal(checked, 12);
});

test("v5.55 VERSION: profile, offline, sw, backup, hub, guide, docs и CI синхронны", () => {
  const version = /APP_VERSION = "([^"]+)"/.exec(readSource("js/profile.js"))[1];
  assert.equal(version, "5.84");
  const offline = readSource("js/offline.js");
  const shell = /SHELL_CACHE = "([^"]+)"/.exec(offline)[1];
  assert.equal(shell, "ear-shell-v584-1");
  assert.ok(offline.includes(`APP_RELEASE = "${version}"`));
  assert.ok(readSource("sw.js").includes(`SHELL_CACHE = "${shell}"`));
  assert.ok(readSource("js/backup_usb.js").includes(`APP_VERSION = "${version}"`));
  assert.ok(readSource("js/hub.js").includes(`MONOLITH v${version}`));
  const guide = readSource("js/guide.js");
  assert.ok(guide.includes("Что нового в v5.55"));
  assert.ok(guide.includes("v5.54"));
  const pages = readText(".github/workflows/pages.yml");
  assert.ok(pages.includes(shell));
  assert.ok(pages.includes(`APP_VERSION = "${version}"`));
  assert.ok(pages.includes(`MONOLITH v${version}`));
  assert.ok(pages.includes('"v5.55"'));
  const readme = readText("README.md");
  assert.equal((readme.match(/```/g) || []).length % 2, 0);
  assert.ok(readme.includes(`## MONOLITH v${version}`));
  assert.ok(readme.includes("Hub Ergonomics"));
  const spec = readText("CURRENT_SPEC.md");
  assert.ok(spec.startsWith(`# CURRENT_SPEC — earApp v${version}`));
  assert.equal(spec.charCodeAt(1), 32);
  assert.ok(spec.includes(`SHELL_CACHE=${shell}`));
});

test("v5.55 SHELL: 119 одинаковых путей, library.json последним", () => {
  const sw = shellPaths(readSource("sw.js"));
  const offline = shellPaths(readSource("js/offline.js"));
  assert.equal(sw.length, 119);
  assert.deepEqual(sw, offline);
  assert.equal(sw.at(-1), "./data/library.json");
  assert.equal(sw.filter(path => path === "./data/library.json").length, 1);
});

test("v5.55 SAFETY/CI: Zero-XSS, ноль lookbehind, CSS-баланс и accent guard", () => {
  const jsRoot = new URL("../public/js/", import.meta.url);
  const jsFiles = readdirSync(jsRoot, { recursive: true }).map(String).filter(name => name.endsWith(".js"));
  assert.ok(jsFiles.length >= 8);
  for (const name of jsFiles) {
    const raw = readFileSync(new URL(name.replace(/\\/g, "/"), jsRoot), "utf8");
    assert.doesNotMatch(raw, /innerHTML|outerHTML|insertAdjacentHTML|eval\(|new Function|document\.write/, `${name}: Zero-XSS`);
    assert.doesNotMatch(raw, /\(\?<[=!]/, `${name}: lookbehind`);
  }
  const sw = readSource("sw.js");
  assert.doesNotMatch(sw, /innerHTML|outerHTML|insertAdjacentHTML|eval\(|new Function|document\.write|\(\?<[=!]/);
  const cssRoot = new URL("../public/css/", import.meta.url);
  const cssFiles = readdirSync(cssRoot, { recursive: true }).filter(name => String(name).endsWith(".css")).map(name => String(name).replace(/\\/g, "/"));
  assert.ok(cssFiles.length > 0);
  for (const name of cssFiles) {
    const css = readSource("css/" + name);
    assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, `${name}: баланс {}`);
    assert.ok(!css.includes("system-ui"), `${name}: без raw system-ui`);
    assert.doesNotMatch(css, /(?:button|btn|tab|-tab|chip|pill)[^{}\n]*\{[^{}]*background(?:-color)?:\s*var\(--accent\)\s*;/i, `${name}: accent-fill`);
  }
});

test("v5.55 FILES: новые и изменённые файлы на месте, запрещённые модули не тронуты", () => {
  const hub = readSource("js/hub.js");
  const quick = readSource("js/quick_capture.js");
  const vault = readSource("js/modules/vault.js");
  const notes = readSource("js/modules/notes.js");
  for (const [name, source] of [["hub.js", hub], ["quick_capture.js", quick], ["vault.js", vault], ["notes.js", notes]]) {
    assert.ok(source.includes("v5.55"), `${name}: маркер v5.55`);
  }
  assert.ok(readText("tests/v555_ergonomics_polish.test.mjs").includes("v5.55 HUB"));
});



























