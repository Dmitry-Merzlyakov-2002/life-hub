/* v5.83: Final Code-Freeze (проход 2). Логика проверяется выполнением настоящего кода,
   вёрстка — разбором правил CSS (живые замеры в браузере делаются отдельно).
   Windows-safe: только fileURLToPath, без .pathname. */
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = rel => readFileSync(fileURLToPath(new URL("../" + rel, import.meta.url)), "utf8");
const load = rel => import(new URL("../" + rel, import.meta.url).href);
const walk = (dir, ext) => readdirSync(ROOT + dir, { withFileTypes: true }).flatMap(entry => {
  const rel = dir + "/" + entry.name;
  if (entry.isDirectory()) return entry.name === "vendor" ? [] : walk(rel, ext);
  return entry.name.endsWith(ext) ? [rel] : [];
});

/* Плоский разбор CSS: [{ media, selector, body }]. */
function cssRules(source) {
  const css = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const out = [], stack = [];
  let buffer = "";
  for (const ch of css) {
    if (ch === "{") {
      stack.push(buffer.trim());
      buffer = "";
    } else if (ch === "}") {
      const selector = stack.pop();
      if (selector && !selector.startsWith("@")) out.push({ media: stack.filter(s => s.startsWith("@")).join(" "), selector, body: buffer });
      buffer = "";
    } else buffer += ch;
  }
  return out;
}
const declarations = body => Object.fromEntries(body.split(";").map(part => part.split(/:(.*)/s).slice(0, 2).map(s => s.trim())).filter(pair => pair[0] && pair[1]));
const ruleFor = (rules, selector, media = "") => Object.assign({}, ...rules
  .filter(r => r.selector.split(",").map(s => s.trim()).includes(selector) && (media ? r.media.includes(media) : !r.media))
  .map(r => declarations(r.body)));

test("v5.81 Хаб: заголовок плитки минимум на 4px крупнее подписи на телефоне и на большом экране", () => {
  const rules = cssRules(read("public/css/hub.css"));
  const title = ruleFor(rules, ".hub-tile-title"), sub = ruleFor(rules, ".hub-tile-sub");
  assert.equal(title["font-size"], "16px");
  assert.equal(sub["font-size"], "12px");
  assert.equal(title["font-weight"], "700");
  const wide = rules.filter(r => r.media.includes("min-width"));
  const bigTitle = wide.find(r => r.selector === ".hub-tile-title" && r.body.includes("17px"));
  const bigSub = wide.find(r => r.selector === ".hub-tile-sub" && r.body.includes("12.5px"));
  assert.ok(bigTitle && bigSub);
});

test("v5.81 Roadmap: карточка «Сегодня» прокручивается, переключатель плана — две равные колонки", () => {
  const all = cssRules(read("public/css/modules/roadmap.css")).concat(cssRules(read("public/css/hub.css")));
  assert.ok(all.some(r => /roadmap-(body|root)/.test(r.selector) && /overflow-y:\s*auto/.test(r.body) && /min-height:\s*0/.test(r.body)));
  assert.ok(all.some(r => /roadmap/.test(r.selector) && r.body.includes("env(safe-area-inset-bottom)")));
  const track = ruleFor(all, ".roadmap-focus .roadmap-focus-track");
  assert.equal(track.display, "grid");
  assert.equal(track["grid-template-columns"], "1fr 1fr");
  const button = ruleFor(all, ".roadmap-focus .roadmap-focus-track-btn");
  assert.equal(button["justify-content"], "center");
  assert.equal(button["text-align"], "center");
});

test("v5.81 Расходы: пустой новый код этого устройства уступает пространству из облака", async () => {
  const { mergeExpensesPrefs } = await load("public/js/sync_merge.js");
  const local = { wsId: "ws_local", wsCreatedAt: 2_000, hasExpenses: false, txCount: 0 };
  const cloud = { wsId: "ws_cloud", wsCreatedAt: 1_000, hasExpenses: true };
  assert.equal(mergeExpensesPrefs(local, cloud).wsId, "ws_cloud");
  /* даже если облачная ссылка пустая и без отметки создания — свежий локальный код не побеждает */
  assert.equal(mergeExpensesPrefs(local, { wsId: "ws_cloud" }).wsId, "ws_cloud");
  /* явное присоединение по коду партнёра сильнее старого пространства */
  const joined = { wsId: "ws_partner", wsJoinedAt: 5_000, wsCreatedAt: 5_000 };
  assert.equal(mergeExpensesPrefs(joined, cloud).wsId, "ws_partner");
  assert.equal(mergeExpensesPrefs(cloud, joined).wsId, "ws_partner");
  /* пустое облако не стирает локальную ссылку, мусор отбрасывается */
  assert.equal(mergeExpensesPrefs(local, null).wsId, "ws_local");
  assert.equal(mergeExpensesPrefs({ wsId: "../x" }, cloud).wsId, "ws_cloud");
});

test("v5.81 Новости: вместо эмодзи — общий значок поиска, регионы по центру, темы растянуты", () => {
  const js = read("public/js/modules/news.js");
  assert.equal(js.includes("\u{1F50D}"), false);
  assert.match(js, /createUiIcon\("search", 20\)/);
  const rules = cssRules(read("public/css/modules/news.css"));
  const region = ruleFor(rules, ".news-root .news-matrix-region");
  assert.equal(region["justify-content"], "center");
  assert.equal(region["text-align"], "center");
  assert.ok(rules.some(r => r.media.includes("min-width: 720px") && r.body.includes("repeat(8, minmax(0, 1fr))")));
});

test("v5.81 Переводчик: на широком экране колонка шире, поле ввода выше, история в две колонки", () => {
  const rules = cssRules(read("public/css/modules/translator.css"));
  assert.equal(ruleFor(rules, ".translator-root", "min-width: 720px")["max-width"], "760px");
  assert.equal(ruleFor(rules, ".translator-root", "min-width: 1080px")["max-width"], "880px");
  assert.equal(ruleFor(rules, ".translator-root .tr-input", "min-width: 720px")["min-height"], "150px");
  assert.match(ruleFor(rules, ".translator-root .tr-history-list", "min-width: 960px")["grid-template-columns"], /repeat\(2/);
});

const radiiSet = [56, 56, 60, 48, 56, 63, 50, 56, 44, 58];
const overlaps = items => items.flatMap((a, i) => items.slice(i + 1).map(b => Math.hypot(a.x - b.x, a.y - b.y) - (a.r + b.r))).filter(gap => gap < -1);

test("v5.81 Планнер: сферы раскиданы по полю, дрейфуют, не слипаются и не выходят за край", async () => {
  const planner = await load("public/js/modules/planner.js");
  assert.equal(planner.PLANNER_FLOAT_MIN_SPEED, 10);
  assert.equal(planner.PLANNER_FLOAT_MAX_SPEED, 22);
  for (const [width, minHeight] of [[356, 440], [720, 600], [900, 640]]) {
    const layout = planner.plannerFloatLayout(radiiSet, { width, minHeight });
    assert.ok(new Set(layout.items.map(i => Math.round(i.y / 40))).size >= 3, "не в один верхний ряд");
    let items = layout.items;
    for (let step = 0; step < 2400; step += 1) items = planner.plannerFloatStep(items, layout, 1 / 60, { time: step * 16.7, padding: layout.padding, gap: layout.gap }).items;
    assert.deepEqual(overlaps(items), [], `наложения при ширине ${width}`);
    for (const item of items) {
      assert.ok(item.x - item.r >= -0.5 && item.x + item.r <= width + 0.5);
      assert.ok(item.y - item.r >= -0.5 && item.y + item.r <= layout.height + 0.5);
      assert.ok(Math.hypot(item.vx, item.vy) <= planner.PLANNER_FLOAT_MAX_SPEED + 0.5);
    }
  }
});

function fakeField(count) {
  const emitter = () => {
    const listeners = new Map();
    return {
      listeners,
      addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      emit(type) { for (const fn of [...(listeners.get(type) || [])]) fn({ type }); },
      count() { return [...listeners.values()].reduce((sum, set) => sum + set.size, 0); }
    };
  };
  const nodes = Array.from({ length: count }, (_, i) => ({ ...emitter(), offsetWidth: 112, offsetHeight: 112, style: {}, dataset: { taskId: "t" + i, shape: "circle" }, getAttribute: () => "" }));
  const classes = new Set();
  const field = {
    clientWidth: 800, clientHeight: 600, style: {}, isConnected: true, querySelectorAll: () => nodes,
    classList: { add: c => classes.add(c), remove: c => classes.delete(c), toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) }
  };
  const frames = new Map();
  let next = 1;
  const doc = { ...emitter(), hidden: false };
  const env = { ...emitter(), document: doc, requestAnimationFrame: fn => { frames.set(next, fn); return next++; }, cancelAnimationFrame: id => frames.delete(id) };
  const pump = now => { for (const [id, fn] of [...frames]) { frames.delete(id); fn(now); } };
  return { field, nodes, env, doc, frames, pump, classes };
}

test("v5.81 Планнер: пауза под пальцем, остановка при скрытии, снятие всех обработчиков", async () => {
  const { startPlannerFloatField } = await load("public/js/modules/planner.js");
  const f = fakeField(6);
  const handle = startPlannerFloatField(f.field, { env: f.env, reducedMotion: false });
  assert.equal(handle.moving, true);
  for (let i = 1; i <= 60; i += 1) f.pump(i * 16.7);
  assert.match(f.nodes[0].style.transform, /^translate3d\(/);
  f.nodes[0].emit("pointerdown");
  /* торможение плавное: даём секунду затухнуть, затем сфера обязана стоять */
  for (let i = 61; i <= 120; i += 1) f.pump(i * 16.7);
  const before = f.nodes.map(n => n.style.transform);
  for (let i = 121; i <= 240; i += 1) f.pump(i * 16.7);
  assert.equal(f.nodes[0].style.transform, before[0], "удерживаемая сфера стоит");
  assert.notEqual(f.nodes[1].style.transform, before[1], "остальные плывут");
  f.doc.hidden = true; f.doc.emit("visibilitychange");
  assert.equal(f.frames.size, 0);
  f.doc.hidden = false; f.doc.emit("visibilitychange");
  assert.equal(f.frames.size, 1);
  f.env.emit("pagehide");
  assert.equal(f.frames.size, 0);
  handle.stop();
  assert.equal(f.env.count() + f.doc.count() + f.nodes.reduce((sum, n) => sum + n.count(), 0), 0);
});

test("v5.81 Планнер: reduced-motion и выключатель «Движение сфер» оставляют поле неподвижным", async () => {
  const { startPlannerFloatField } = await load("public/js/modules/planner.js");
  const { normalizeModulePrefs } = await load("public/js/module_settings.js");
  for (const options of [{ reducedMotion: true }, { motion: false, reducedMotion: false }]) {
    const f = fakeField(5);
    const handle = startPlannerFloatField(f.field, { env: f.env, ...options });
    assert.equal(handle.moving, false);
    assert.equal(f.frames.size, 0);
    assert.ok(f.classes.has("is-still"));
    assert.ok(new Set(f.nodes.map(n => n.style.transform)).size === 5, "сферы всё равно разнесены по полю");
    handle.stop();
  }
  assert.equal(normalizeModulePrefs("planner", {}).sphereMotion, true);
  assert.equal(normalizeModulePrefs("planner", { sphereMotion: false }).sphereMotion, false);
  assert.ok((read("public/js/module_settings.js") + read("public/js/modules/planner.js")).includes("Движение сфер"));
  assert.match(read("public/js/modules/planner.js"), /export function unmount\(\)[\s\S]{0,400}magneticCleanup/);
});

test("v5.81 Призма: подпись не меньше 12px, тёмного текста на тёмном градиенте нет", () => {
  const css = read("public/css/modules/planner.css");
  const rules = cssRules(css);
  assert.ok(Number(/(\d+(?:\.\d+)?)px/.exec(ruleFor(rules, ".planner-roadmap-kicker").font)[1]) >= 12);
  assert.equal(css.includes("#4b4945"), false, "тёмного градиента под чернильным текстом нет");
});

class FakeEl {
  constructor(tag) {
    this.tagName = tag; this.children = []; this.attrs = {}; this.className = ""; this.listeners = {}; this.isConnected = true; this.textContent = undefined; this.open = false;
    const props = {}; this.style = { props, setProperty(k, v) { props[k] = v; } };
  }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  showModal() { this.open = true; }
  close() { this.open = false; }
  remove() { this.isConnected = false; }
}
const everyNode = root => [root, ...root.children.flatMap(everyNode)];

test("v5.81 Dual Coding: на картинке нет «©», в увеличенном виде шапка выше рисунка", async () => {
  const packs = await load("public/js/packs.js");
  const body = new FakeEl("body");
  globalThis.document = { createElement: tag => new FakeEl(tag), getElementById: () => null, body };
  try {
    const visual = { kind: "atlas", key: "alga|n", url: "./data/dual_coding/v2/sheets/s_001.webp", row: 0, col: 1, grid: 4, tier: "photo", gloss: "primitive chlorophyll-containing mainly " };
    const thumb = packs.createDualVisualNode(visual, { size: 104, label: "alga" });
    assert.equal(everyNode(thumb).some(n => n.className === "pk-dual-credit" || n.tagName === "button"), false);
    assert.equal(packs.openDualZoom(visual, { label: "alga" }), true);
    const box = body.children[0].children[0];
    const [head, art, gloss, credit] = box.children;
    assert.equal(head.className, "pk-dual-zoom-head");
    assert.deepEqual(head.children.map(n => n.className), ["pk-dual-zoom-word", "pk-dual-close"]);
    assert.equal(art.className, "pk-dual");
    assert.equal(everyNode(art).some(n => n.tagName === "button"), false);
    assert.equal(gloss.textContent, "primitive chlorophyll-containing mainly…");
    assert.equal(credit.className, "pk-dual-zoom-credit");
  } finally { delete globalThis.document; }
  assert.equal(packs.cleanDualGloss("a small flying animal"), "a small flying animal");
  assert.equal(packs.cleanDualGloss("any of various insects forming organized coloni".slice(0, 40)).endsWith("…"), true);
});

const hex = value => [1, 3, 5].map(i => parseInt(value.slice(i, i + 2), 16));
const luminance = rgb => rgb.map(v => v / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => { const [x, y] = [luminance(hex(a)), luminance(hex(b))].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test("v5.81 Палитры: вторичный текст читается во всех 6 темах днём и ночью", () => {
  const rules = cssRules(read("public/css/themes.css"));
  for (const theme of ["rammstein", "rusty-parchment", "rusty-lake", "midnight-glow", "editorial-light", "stalker-pda"]) {
    for (const mode of ["light", "dark"]) {
      const base = `:root[data-theme="${theme}"]`;
      const vars = { ...ruleFor(rules, base), ...ruleFor(rules, `${base}[data-mode="${mode}"]`) };
      for (const surface of ["--bg", "--surface"]) {
        assert.ok(contrast(vars["--muted"], vars[surface]) >= 4.5, `${theme}/${mode} ${surface}`);
      }
    }
  }
  for (const [file, selector] of [["public/css/modules/notes.css", ".notes-search::placeholder"], ["public/css/modules/translator.css", ".tr-input::placeholder"]]) {
    const rule = ruleFor(cssRules(read(file)), selector);
    assert.equal(rule.color, "var(--muted)");
    assert.equal(rule.opacity, "1");
  }
  const hub = cssRules(read("public/css/hub.css"));
  for (const r of hub.filter(r => /hub-(greeting-date|section-label|footer|group-title|legal-rights)\b/.test(r.selector))) {
    assert.equal(/opacity:\s*0\.[67]|color-mix\([^)]*transparent/.test(r.body), false, r.selector);
  }
});

test("v5.81 Заметки: кнопка настроек ровно 44×44", () => {
  const gear = ruleFor(cssRules(read("public/css/modules/notes.css")), ".notes-top .module-settings-button");
  for (const key of ["width", "height", "min-width", "min-height"]) assert.equal(gear[key], "44px", key);
});

test("v5.81 Хаб: скрытый ридер инертен, пока активен Хаб, и остаётся инертным после Сундучка", () => {
  const source = read("public/js/hub.js");
  const start = source.indexOf("const READER_SHELL_FLAG");
  const end = source.indexOf("function openHub()", start);
  assert.ok(start > 0 && end > start);
  class Shell {
    constructor() { this.attrs = new Map(); this.inert = false; }
    getAttribute(k) { return this.attrs.get(k) ?? null; }
    setAttribute(k, v) { this.attrs.set(k, v); }
    removeAttribute(k) { this.attrs.delete(k); }
  }
  const shell = new Shell();
  const context = vm.createContext({ document: { getElementById: () => shell }, HTMLElement: Shell });
  const setIsolated = vm.runInContext(source.slice(start, end) + "\nsetReaderShellIsolated;", context);
  setIsolated(true);
  assert.equal(shell.inert, true);
  assert.equal(shell.getAttribute("aria-hidden"), "true");
  shell.inert = false;
  setIsolated(true);
  assert.equal(shell.inert, true, "повторная изоляция возвращает inert");
  setIsolated(false);
  assert.equal(shell.inert, false);
  assert.equal(shell.getAttribute("aria-hidden"), null);
  assert.match(source, /appRoot\.inert = appRoot\.getAttribute\(READER_SHELL_FLAG\) === "on"/);
});

test("v5.81 CI: 119 одинаковых путей, безопасный код, ровные скобки, десять точек версии", () => {
  const paths = file => [...(/SHELL_PATHS\s*=\s*\[([\s\S]*?)\]/.exec(read(file))[1]).matchAll(/"([^"]+)"/g)].map(m => m[1]);
  const sw = paths("public/sw.js");
  assert.equal(sw.length, 119);
  assert.deepEqual(paths("public/js/offline.js"), sw);
  assert.equal(sw.at(-1), "./data/library.json");
  const banned = new RegExp(["inner" + "HTML", "outer" + "HTML", "insertAdjacent" + "HTML", "eval\\(", "new Fun" + "ction", "document\\.wri" + "te", "\\(\\?<[=!]"].join("|"));
  for (const file of walk("public", ".js").filter(f => !f.endsWith("daily_phrases.js"))) {
    assert.equal(banned.test(read(file)), false, file);
  }
  assert.equal(/^import[^\n]*["']\.\/modules\//m.test(read("public/js/hub.js")), false);
  for (const file of walk("public", ".css")) {
    const css = read(file).replace(/\/\*[\s\S]*?\*\//g, "");
    assert.equal(css.split("{").length, css.split("}").length, file);
    assert.equal(/(^|[^-\w])system-ui/.test(css.replace(/var\([^)]*\)/g, "")), false, file);
    for (const rule of cssRules(css)) {
      if (/(button|btn|tab|chip|pill)/i.test(rule.selector)) assert.equal(/background:\s*var\(--accent\)\s*(;|$)/.test(rule.body.trim()), false, file + " " + rule.selector);
    }
  }
  assert.equal(read("public/css/hub.css").includes("var(--accent) 12%"), false);
  const points = [
    ["public/js/profile.js", 'APP_VERSION = "5.83"'],
    ["public/js/offline.js", 'SHELL_CACHE = "ear-shell-v583-1"'],
    ["public/sw.js", "ear-shell-v583-1"],
    ["public/js/backup_usb.js", 'APP_VERSION = "5.83"'],
    ["public/js/hub.js", "MONOLITH v5.83"],
    ["public/js/guide.js", "Что нового в v5.83"],
    ["CURRENT_SPEC.md", "# CURRENT_SPEC — earApp v5.83"],
    ["README.md", "## MONOLITH v5.83"],
    [".github/workflows/pages.yml", "ear-shell-v583-1"]
  ];
  for (const [file, needle] of points) assert.ok(read(file).includes(needle), file);
  assert.ok(read("public/js/offline.js").includes('APP_RELEASE = "5.83"'));
  const ci = read(".github/workflows/pages.yml");
  assert.ok(ci.includes("sleep 20"));
  assert.ok(ci.includes("smoke_browser"));
  assert.ok(read("public/js/guide.js").includes("12 модулей"));
});
