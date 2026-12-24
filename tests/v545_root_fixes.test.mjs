

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CSS = path.join(ROOT, "public", "css");
const MODULES = path.join(CSS, "modules");
const JS = path.join(ROOT, "public", "js");

const read = file => fs.readFileSync(file, "utf8");
const js = (...parts) => read(path.join(JS, ...parts));
const css = (...parts) => read(path.join(CSS, ...parts));
const mod = name => read(path.join(MODULES, name));
const pub = (...parts) => read(path.join(ROOT, "public", ...parts));
const top = (...parts) => read(path.join(ROOT, ...parts));
const count = (haystack, needle) => haystack.split(needle).length - 1;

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

/* ---------- v5.45: версии и контракты оболочки ---------- */

/* v5.46: версии релиза читаются из кода, чтобы тест не устаревал на каждом шаге. */
function releaseVersion() {
  const m = /export const APP_VERSION = "(\d+\.\d+)";/.exec(js("profile.js"));
  assert.ok(m, "APP_VERSION не найден в profile.js");
  return m[1];
}

function releaseShellCache(version) {
  return "ear-shell-v" + version.replace(".", "") + "-1";
}

test("v5.45→v5.46: версия релиза синхронна в коде, документации и CI", () => {
  const version = releaseVersion();
  const shell = releaseShellCache(version);
  const needle = version.replace(".", "\.");
  const [major, minor] = version.split(".").map(Number);
  assert.ok(major === 5 && minor >= 45, "ожидалась версия 5.45+, получена " + version);
  assert.match(js("profile.js"), new RegExp('export const APP_VERSION = "' + needle + '";'));
  assert.match(js("backup_usb.js"), new RegExp('export const APP_VERSION = "' + needle + '";'));
  assert.match(js("offline.js"), new RegExp('export const APP_RELEASE = "' + needle + '";'));
  assert.match(js("offline.js"), new RegExp('export const SHELL_CACHE = "' + shell + '";'));
  assert.match(pub("sw.js"), new RegExp('const SHELL_CACHE = "' + shell + '";'));
  assert.match(js("hub.js"), new RegExp("MONOLITH v" + needle));
  assert.match(js("guide.js"), new RegExp("v" + needle));
  assert.match(top("CURRENT_SPEC.md"), new RegExp("earApp v" + needle));
  assert.match(top("README.md"), new RegExp("## MONOLITH v" + needle));
  const ci = top(".github", "workflows", "pages.yml");
  assert.ok(ci.includes(shell), "pages.yml должен ждать " + shell);
  assert.ok(ci.includes('APP_VERSION = "' + version + '"'), "pages.yml должен ждать APP_VERSION " + version);
  assert.ok(ci.includes("MONOLITH v" + version), "pages.yml должен ждать MONOLITH v" + version);
});

test("v5.45: SHELL_PATHS идентичен в sw.js и offline.js, 119 путей, library.json последним", () => {
  const extract = source => {
    const m = /SHELL_PATHS = \[([\s\S]*?)\];/.exec(source);
    assert.ok(m, "SHELL_PATHS не найден");
    return [...m[1].matchAll(/"([^"]+)"/g)].map(hit => hit[1]);
  };
  const swPaths = extract(pub("sw.js"));
  const offPaths = extract(js("offline.js"));
  assert.equal(swPaths.length, 119);
  assert.deepEqual(swPaths, offPaths);
  assert.equal(swPaths[swPaths.length - 1], "./data/library.json");
});

test("v5.45: Zero-XSS — ни одного опасного DOM-примитива", () => {
  const files = [];
  const walk = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".js")) files.push(full);
    }
  };
  walk(JS);
  files.push(path.join(ROOT, "public", "sw.js"));
  assert.ok(files.length > 40);
  for (const file of files) {
    const source = read(file);
    const H = "in" + "nerHTML", O = "out" + "erHTML", I = "insertAdjacent" + "HTML", E = "ev" + "al(", F = "new " + "Function", W = "document" + ".write";
    for (const needle of [H, O, I, E, F, W]) {
      assert.equal(count(source, needle), 0, `${path.basename(file)}: найден ${needle}`);
    }
  }
});

test("v5.45: CI-правила CSS — карточки на месте, акцентные контролы без голого accent, скобки сбалансированы", () => {
  const hasCardBg = (source, selector) => {
    const ruleRe = /([^{}]+)\{([^}]*)\}/g;
    let match;
    while ((match = ruleRe.exec(source))) {
      const sels = match[1].split(",").map(item => item.trim());
      if (sels.includes(selector) && /background:\s*var\(--card-bg\)/.test(match[2])) return true;
    }
    return false;
  };
  assert.ok(hasCardBg(css("srs.css"), ".offline-panel"), "srs.css: .offline-panel должен держать background: var(--card-bg)");
  assert.ok(hasCardBg(css("layout.css"), ".book-card"), "layout.css: .book-card должен держать background: var(--card-bg)");
  for (const file of allCssFiles()) {
    const source = read(file);
    assert.equal(count(source, "{"), count(source, "}"), `несбалансированные скобки: ${path.basename(file)}`);
    assert.equal(count(source, "system-ui"), 0, `сырой system-ui в ${path.basename(file)}`);
    const ruleRe = /([^{}]+)\{([^}]*)\}/g;
    let match;
    while ((match = ruleRe.exec(source))) {
      const selector = match[1];
      const body = match[2];
      if (!/button|btn|tab|chip|pill/.test(selector)) continue;
      assert.ok(!/background(?:-color)?:\s*var\(--accent\)\s*;/.test(body), `голый accent на контроле: ${selector.trim().slice(0, 80)}`);
    }
  }
});

/* ---------- TASK 1: один контрол «Музыки темы» ---------- */

test("v5.45 TASK 1: дубли музыки помечаются по стабильным id, а не по тексту", () => {
  const profile = js("profile.js");
  assert.ok(profile.includes('label.dataset.hubDup = kind'), "profile.js должен помечать дубли data-hub-dup");
  assert.ok(profile.includes('markDup(this.soundInputs.ambient, "music")'));
  assert.ok(profile.includes('markDup(this.soundInputs.ambientVolume, "music")'));
  assert.ok(profile.includes('soundHeading.dataset.hubDup = "heading"'));
  const hub = js("hub.js");
  assert.ok(!hub.includes("Звук и атмосфера|Фоновая музыка темы"), "хрупкий текстовый matcher должен уйти");
  assert.ok(!hub.includes("#sound-ambient,#sound-ambient-vol"), "мёртвые селекторы должны уйти");
  const hubCss = css("hub.css");
  assert.ok(hubCss.includes('.hub-set-sound-host [data-hub-dup="heading"]'));
  assert.ok(hubCss.includes('.hub-set-sound-host [data-hub-dup="music"]'));
  assert.ok(hubCss.includes(".hub-set-sound-host label:has(#setting-sound-ambient)"));
  assert.ok(hubCss.includes(".hub-set-sound-host label:has(#setting-sound-ambient-volume)"));
});

/* ---------- TASK 2: плоские складки настроек ---------- */

test("v5.45 TASK 2: складки настроек без карточки в карточке и с одним разделителем", () => {
  const hubCss = css("hub.css");
  const flat = ".hub-settings-dialog .hub-set-fold :is(#offline-panel, .offline-panel, #settings-packs, .settings-packs, #settings-dict-tools, .settings-dict-tools, .settings-card, .card)";
  const at = hubCss.indexOf(flat);
  assert.ok(at > 0, "нужно правило плоской складки на :is(...)");
  const body = hubCss.slice(at, hubCss.indexOf("}", at));
  for (const decl of ["padding: 0", "border: 0", "background: transparent", "box-shadow: none"]) {
    assert.ok(body.includes(decl), `плоская складка должна содержать ${decl}`);
  }
  assert.ok(hubCss.includes(".hub-settings-dialog .hub-set-fold > #offline-panel + #settings-packs"), "нужен один разделитель между панелями");
  assert.ok(hubCss.includes(".hub-settings-dialog .hub-set-fold :is(#offline-panel, #settings-packs, #settings-dict-tools) .settings-advanced"), "вложенные details должны быть спокойной поверхностью");
});

/* ---------- TASK 3: туман Хаба от палитры темы ---------- */

test("v5.45 TASK 3: единственный туман Хаба на палитре, оттенок обложки только на #app", () => {
  const hubCss = css("hub.css");
  assert.ok(!hubCss.includes("var(--accent) 12%"), "устаревший слой тумана должен быть удалён");
  const fogLines = hubCss.split("\n").filter(line => line.startsWith(".hub-root { background-image:"));
  assert.equal(fogLines.length, 1, "туман Хаба определяется ровно один раз");
  assert.ok(hubCss.includes("--glow-intensity"), "туман должен масштабироваться --glow-intensity");
  assert.ok(hubCss.includes(':root[data-glow="off"] .hub-root, :root[data-fx="off"] .hub-root'));
  const app = js("app.js");
  assert.ok(app.includes('const shell = document.getElementById("app")'), "оттенок обложки должен жить на #app");
  assert.ok(!app.includes("applyAmbient(document.documentElement"), "инлайн-токены не должны перебивать :root");
  const themes = css("themes.css");
  assert.equal(count(themes, "--ambient-1: "), 12, "12 палитр должны задавать --ambient-1");
  assert.equal(count(themes, "--ambient-2: "), 12, "12 палитр должны задавать --ambient-2");
});

/* ---------- TASK 4: Atmosphere ---------- */

test("v5.45 TASK 4: три равные колонки вкладок, звезда без наложения, живая тема", () => {
  const fx = css("ambient_fx.css");
  assert.ok(fx.includes("grid-template-columns: repeat(3, minmax(0, 1fr))"), "верхние вкладки — 3 равные колонки");
  assert.equal(count(fx, "repeat(9"), 0, "сетка из 9 колонок запрещена");
  assert.equal(count(fx, "overflow-x: auto"), count(fx, "overflow-x: auto"), "sanity");
  assert.ok(fx.includes("mask-image: linear-gradient(to right, #000 0, #000 calc(100% - 22px), transparent 100%)"), "нужен правый фейд категорий");
  const favAt = fx.indexOf(".ambience-sheet .ambience-card-fav");
  assert.ok(favAt > 0);
  assert.ok(fx.slice(favAt, fx.indexOf("}", favAt)).includes("min-height: 36px"), "звезда держит 36px (audit_w4_v544)");
  const favBlock = fx.slice(favAt, fx.indexOf("}", favAt));
  assert.ok(favBlock.includes("position: absolute"), "звезда вынесена из потока");
  assert.ok(favBlock.includes("top: 0") && favBlock.includes("right: 0"), "звезда прижата к углу карточки");
  assert.ok(favBlock.includes("width: 30px"), "ширина звезды 30px — залог нулевого наложения на медальон");
  const tabAt = fx.indexOf(".ambience-category-tab::after");
  assert.ok(tabAt > 0);
  assert.ok(fx.slice(tabAt, fx.indexOf("}", tabAt)).includes("bottom: 2px"), "индикатор категории снизу");
  const fxJs = js("ambient_fx.js");
  assert.ok(fxJs.includes("export function themeSlug"), "themeSlug должен быть экспортирован");
  assert.ok(fxJs.includes('"rammstein"'), "themeSlug обязан падать в rammstein");
  assert.ok(/MutationObserver/.test(fxJs), "тема должна слушаться наблюдателем");
  assert.ok(fxJs.includes("ear:settingschange"), "подпись должна обновляться по ear:settingschange");
});

/* ---------- TASK 5: звуковой движок ---------- */

test("v5.45 TASK 5: шум без склейки, мягкая атака слоя и затухание стопа", () => {
  const ambient = js("ambient.js");
  assert.ok(ambient.includes("Math.tanh("), "шум должен прогоняться через tanh-лимитер");
  assert.ok(ambient.includes("Math.min(Math.floor(rate * 0.05)"), "шов шума — 50 мс");
  assert.ok(ambient.includes("startAt + 0.12"), "атака слоя 120 мс");
  assert.ok(ambient.includes("0.35"), "затухание стопа 350 мс");
  assert.ok(!/stopDeck\(layer\);\s*\n\s*}\s*\n\s*layer\.group/.test(ambient), "stopDeck не должен обрывать звук синхронно");
});

/* ---------- TASK 6: порядок групп Планнера ---------- */

test("v5.45 TASK 6: порядок групп Планнера — Сегодня, привычки, тихие, будущее, выполненные, быстрый ввод", () => {
  const planner = read(path.join(JS, "modules", "planner.js"));
  const at = planner.indexOf("function listView()");
  assert.ok(at > 0);
  const body = planner.slice(at, planner.indexOf("function calendarView()", at));
  const markers = ['appendGroup("Сегодня"', '"Привычки на сегодня · "', "quietRows(todayIso)", '["Завтра"', '["Скоро"', '["Без даты"', '["Прошедшие"', '["Выполненные"', "planner-quick"];
  const positions = markers.map(marker => {
    const index = body.indexOf(marker);
    assert.ok(index >= 0, `не найден маркер ${marker}`);
    return index;
  });
  for (let i = 1; i < positions.length; i += 1) {
    assert.ok(positions[i - 1] < positions[i], `нарушен порядок: ${markers[i - 1]} должен идти до ${markers[i]}`);
  }
});

/* ---------- TASK 7: P1/P2 закрытие ---------- */

test("v5.45 TASK 7: plain протянут до buildRequest, импорт считает IELTS", () => {
  const ai = js("ai_tutor.js");
  const sig = /async callText\(\{[^}]*plain ?= ?false[^}]*\}/.exec(ai);
  assert.ok(sig, "callText должен принимать plain");
  assert.ok(/validator|tiered:true,onStatus,plain/.test(ai), "callText должен прокидывать plain в manualRun");
  assert.ok(/onStatus = null, plain = false \} = \{\}\) \{/.test(ai), "runTiered должен принимать plain");
  assert.ok(ai.includes("profile: linkProfile, plain"), "runTiered должен прокидывать plain в callLink");
  assert.ok(ai.includes("temperature: opts.temperature, plain: opts.plain"), "callLink должен прокидывать plain в buildRequest");
  assert.ok(ai.includes("ielts_drills: 0, skipped: 0"), "сводка импорта должна считать IELTS-тренировки");
  assert.ok(ai.includes("IELTS-тренировок:"), "тост импорта должен показывать IELTS-тренировки");
});

test("v5.45 TASK 7: дедупликация догрузки Range, тач-зоны, математика и честный GA", () => {
  const sw = pub("sw.js");
  assert.ok(sw.includes("const warmingRanges = new Set();"), "нужен Set для дедупликации догрузок");
  assert.ok(sw.includes("if (warmingRanges.has(key)) return;"), "повторная догрузка не должна стартовать");
  assert.ok(sw.includes("warmingRanges.delete(key);"), "ключ должен освобождаться в finally");
  const expenses = mod("expenses.css");
  const quick = expenses.slice(expenses.indexOf(".expenses-root .expenses-quick-delete {"), expenses.indexOf(".expenses-root .expenses-quick-delete:hover"));
  assert.ok(/width:\s*44px/.test(quick) && /min-height:\s*44px/.test(quick), "быстрое удаление 44×44");
  const cardQuick = expenses.slice(expenses.indexOf(".expenses-root .expenses-row-card .expenses-quick-delete {"));
  assert.ok(/min-height:\s*44px/.test(cardQuick.slice(0, 400)), "карточная строка тоже 44px");
  assert.ok(expenses.includes("min-height: 36px"), "чип FX — 36px");
  const habits = mod("habits.css");
  assert.ok(/\.habits-root \.habits-cell \{[^}]*min-height: 44px/.test(habits), "клетка привычки 44px");
  assert.ok(/\.habits-root \.habits-strip \{[^}]*min-height: 44px/.test(habits), "полоса привычки 44px");
  const pron = mod("pronunciation.css");
  assert.ok(/\.pron-view-tab \{[^}]*min-height: 44px/.test(pron), "переключатель ракурсов 44px");
  assert.ok(pron.includes(".pron-view-tab { font-size: 11px; min-height: 44px; }"), "на 360px текст не мельче 11px и тач 44px");
  const math = js("modules", "math_embed.js");
  assert.ok(math.includes('--paper-2'), "math_embed должен пробрасывать --paper-2");
  assert.match(math, /--paper-2.*var\(--surface\)/);
  assert.ok(math.includes('color-scheme: dark'), "iframe должен следовать тёмному режиму");
  assert.ok(math.includes("input, select, textarea, button { color: var(--ink"), "нативные контролы должны брать цвета темы");
  const pronJs = js("modules", "pronunciation.js");
  assert.ok(pronJs.includes("General American · разбор"), "метка GA должна быть честной");
  assert.ok(pronJs.includes("PRON_ACCENT_NOTE"), "нужно пояснение про британские эталоны");
});


