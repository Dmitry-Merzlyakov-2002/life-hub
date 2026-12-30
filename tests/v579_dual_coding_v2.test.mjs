
/* v5.79: Dual Coding v2 Hybrid Sprite Atlas — регрессия на реальном коде.
   Windows-safe: только fileURLToPath / new URL(import.meta.url), без .pathname. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = rel => readFileSync(path.join(ROOT, rel), "utf8");
const load = rel => import(new URL("../" + rel, import.meta.url).href);
const walk = (dir, ext) => readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap(entry => {
  const rel = dir + "/" + entry.name;
  if (entry.isDirectory()) return entry.name === "vendor" ? [] : walk(rel, ext);
  return entry.name.endsWith(ext) ? [rel] : [];
});

const packs = await load("public/js/packs.js");

/* Синтетические индексы той же формы, что и реальные v2-файлы. */
const V2 = {
  version: 2, tileSize: 256, grid: 4, sheetCount: 254,
  items: {
    "bat|n": [10, 1, 2, "scene", "flat", "a small flying animal"],
    "bat|v": [11, 2, 3, "scene", "", "to hit a ball with a bat"],
    "abdomen|n": [0, 0, 0, "photo", "", "the front part of the belly"],
    "cat|n": [12, 0, 1, "scene", "", "a small domestic animal"],
    "dog|n": [13, 3, 2, "scene", "", "a loyal domestic animal"],
    "broken|n": [1000, 0, 0, "scene", "", "sheet out of range"],
    "row|n": [4, 4, 0, "scene", "", "row outside the grid"],
    "col|n": [4, 0, -1, "scene", "", "column outside the grid"]
  },
  defaults: { bat: "bat|n", abdomen: "abdomen|n", cat: "cat|n", dog: "dog|n", broken: "broken|n", row: "row|n", col: "col|n" }
};
const LEGACY = {
  cross: { file: "w_cross.webp", license: "Public domain", author: "Unknown" },
  evil: { file: "../evil.webp", license: "Public domain", author: "Unknown" }
};
const CREDITS = {
  photos: [{
    key: "abdomen|n", lemma: "abdomen", title: "Human abdomen",
    author: "Jane Doe", licence: "CC BY-SA 3.0",
    licence_url: "https://creativecommons.org/licenses/by-sa/3.0/",
    file_page: "https://commons.example.org/wiki/Abdomen"
  }]
};

/* Детерминированный rng для квиза. */
function seeded(seed = 7) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

test("v5.79 каскад: омонимы bat|n и bat|v, defaults и legacy-фолбэк", () => {
  const noun = packs.resolveDualCodingVisual("bat", { pos: "noun", v2Index: V2, legacyIndex: LEGACY });
  assert.equal(noun.kind, "atlas");
  assert.equal(noun.key, "bat|n");
  assert.equal(noun.url, "./data/dual_coding/v2/sheets/s_010.webp");
  const verb = packs.resolveDualCodingVisual("Bat", { pos: "verb", v2Index: V2, legacyIndex: LEGACY });
  assert.equal(verb.key, "bat|v", "глагол обязан победить существительное");
  assert.equal(verb.sheet, 11);
  assert.equal(verb.row, 2);
  assert.equal(verb.col, 3);
  assert.equal(verb.grid, 4);
  assert.equal(verb.tileSize, 256);
  const plain = packs.resolveDualCodingVisual("bat", { v2Index: V2, legacyIndex: LEGACY });
  assert.equal(plain.key, "bat|n", "без pos берём defaults");
  const abdomen = packs.resolveDualCodingVisual("abdomen", { v2Index: V2 });
  assert.equal(abdomen.sheet, 0);
  assert.equal(abdomen.row, 0);
  assert.equal(abdomen.col, 0);
  assert.equal(abdomen.url, "./data/dual_coding/v2/sheets/s_000.webp");
  assert.equal(abdomen.tier, "photo");
  assert.equal(abdomen.gloss, "the front part of the belly");
  const cross = packs.resolveDualCodingVisual("cross", { v2Index: V2, legacyIndex: LEGACY });
  assert.equal(cross.kind, "legacy");
  assert.equal(cross.url, "./data/dual_coding/w_cross.webp");
  assert.equal(cross.credit, "Unknown · Public domain");
  assert.equal(packs.resolveDualCodingVisual("nothing", { v2Index: V2, legacyIndex: LEGACY }), null);
  assert.equal(packs.resolveDualCodingVisual("", { v2Index: V2 }), null);
  assert.equal(packs.resolveDualCodingVisual(null, {}), null);
});

test("v5.79 normalizeDualPos: noun/verb/adjective/adverb и русские подписи", () => {
  assert.equal(packs.normalizeDualPos("noun"), "n");
  assert.equal(packs.normalizeDualPos("N"), "n");
  assert.equal(packs.normalizeDualPos("сущ"), "n");
  assert.equal(packs.normalizeDualPos("verb"), "v");
  assert.equal(packs.normalizeDualPos("глаг"), "v");
  assert.equal(packs.normalizeDualPos("Adjective"), "adj");
  assert.equal(packs.normalizeDualPos("прил"), "adj");
  assert.equal(packs.normalizeDualPos("adverb"), "adv");
  assert.equal(packs.normalizeDualPos("нареч"), "adv");
  assert.equal(packs.normalizeDualPos("noun."), "n");
  assert.equal(packs.normalizeDualPos("v."), "v");
  assert.equal(packs.normalizeDualPos("adj."), "adj");
  assert.equal(packs.normalizeDualPos("adv."), "adv");
  assert.equal(packs.normalizeDualPos("глагол"), "v");
  assert.equal(packs.normalizeDualPos("preposition"), "");
  assert.equal(packs.normalizeDualPos(null), "");
});

test("v5.79 границы и безопасность: листы, строки, колонки и path traversal", () => {
  assert.equal(packs.dualV2SheetUrl(0), "./data/dual_coding/v2/sheets/s_000.webp");
  assert.equal(packs.dualV2SheetUrl(253), "./data/dual_coding/v2/sheets/s_253.webp");
  assert.equal(packs.dualV2SheetUrl(-1), "");
  assert.equal(packs.dualV2SheetUrl(1000), "");
  assert.equal(packs.dualV2SheetUrl(1.5), "");
  assert.equal(packs.dualV2SheetUrl("../../etc/passwd"), "");
  assert.equal(packs.dualV2SheetUrl(null), "");
  assert.equal(packs.resolveDualCodingVisual("broken", { v2Index: V2 }), null, "sheet 1000 недопустим");
  assert.equal(packs.resolveDualCodingVisual("row", { v2Index: V2 }), null, "row 4 при grid 4 недопустим");
  assert.equal(packs.resolveDualCodingVisual("col", { v2Index: V2 }), null, "col -1 недопустим");
  assert.equal(packs.resolveDualCodingVisual("evil", { legacyIndex: LEGACY }), null, "traversal-файл отклонён");
  assert.equal(packs.dualCodingUrl("evil", LEGACY), "");
  assert.equal(packs.dualCodingUrl("__proto__", LEGACY), "");
});

test("v5.79 кредиты: британское licence и точный автор", () => {
  const credit = packs.creditForVisualKey("abdomen|n", CREDITS);
  assert.equal(credit.author, "Jane Doe");
  assert.equal(credit.licence, "CC BY-SA 3.0");
  assert.equal(credit.title, "Human abdomen");
  assert.equal(credit.filePage, "https://commons.example.org/wiki/Abdomen");
  assert.equal(credit.licenceUrl, "https://creativecommons.org/licenses/by-sa/3.0/");
  assert.equal(packs.creditForVisualKey("cat|n", CREDITS), null);
  assert.equal(packs.creditForVisualKey("abdomen|n", null), null);
});

test("v5.79 визуальный квиз: локальный атлас без imageUrl и colorHex", async () => {
  const srs = await load("public/js/srs.js");
  const cards = [
    { key: "c1", lemma: "bat", pos: "noun", translation: "летучая мышь", status: "active" },
    { key: "c2", lemma: "abdomen", translation: "живот", status: "active" },
    { key: "c3", lemma: "cat", translation: "кот", status: "active" },
    { key: "c4", lemma: "dog", translation: "пёс", status: "active" },
    { key: "c5", lemma: "cross", translation: "крест", status: "active" },
    { key: "c6", lemma: "bat", pos: "verb", translation: "бить битой", status: "active" }
  ];
  const visualCtx = { v2Index: V2, legacyIndex: LEGACY };
  assert.equal(srs.visualCards(cards).length, 0, "без контекста прежнее поведение");
  assert.equal(srs.buildVisualQuizQuestions(cards, 8, seeded()).length, 0, "без контекста вопросов нет");
  assert.equal(srs.buildVisualQuizQuestions(cards.slice(0, 3), 8, seeded(), visualCtx).length, 0, "меньше 4 карточек — пусто");
  const questions = srs.buildVisualQuizQuestions(cards, 6, seeded(), visualCtx);
  assert.ok(questions.length >= 2, "ожидались реальные вопросы");
  const types = new Set(questions.map(q => q.type));
  assert.ok(types.has("img_to_word"));
  assert.ok(types.has("word_to_img"));
  for (const q of questions) {
    assert.equal(q.options.length, 4);
    assert.ok(q.correctIndex >= 0 && q.correctIndex < 4);
    assert.equal(q.options[q.correctIndex].key, q.cardKey);
    assert.ok(q.prompt.kind === "atlas" || q.prompt.kind === "image");
    const keys = q.options.map(o => o.hex || o.key || o.url);
    assert.equal(new Set(keys).size, 4, "варианты не должны повторяться");
  }
  const legacy = cards.find(c => c.key === "c5");
  const legacyVisual = srs.cardVisual(legacy, visualCtx);
  assert.equal(legacyVisual.kind, "image");
  assert.equal(legacyVisual.url, "./data/dual_coding/w_cross.webp");
});

test("v5.79 cardVisual: цвет и https-фото остаются нетронутыми", async () => {
  const srs = await load("public/js/srs.js");
  assert.deepEqual(srs.cardVisual({ colorHex: "#AABBCC" }), { kind: "color", hex: "#aabbcc", url: "" });
  assert.deepEqual(srs.cardVisual({ imageUrl: "https://example.org/a.webp" }), { kind: "image", hex: "", url: "https://example.org/a.webp" });
  assert.equal(srs.cardVisual({ imageUrl: "javascript:alert(1)" }), null);
  assert.equal(srs.cardVisual({ colorHex: "#aabbcc", imageHidden: true }), null);
});

test("v5.79 офлайн-пакет thumbs: манифест, 254 листа и legacy-фолбэк", async () => {
  const files = await packs.packGroupFiles("thumbs", async p => {
    if (p === packs.PACK_FILES.dualV2Manifest) return { sheetCount: 254, grid: 4 };
    if (p === packs.PACK_FILES.dualV2Index) return { sheetCount: 254, grid: 4, items: {}, defaults: {} };
    if (p === packs.PACK_FILES.dualIndex) return LEGACY;
    return null;
  });
  assert.ok(files.includes(packs.PACK_FILES.dualV2Manifest));
  assert.ok(files.includes(packs.PACK_FILES.dualV2Index));
  assert.ok(files.includes(packs.PACK_FILES.dualV2Credits));
  const sheets = files.filter(f => f.startsWith("./data/dual_coding/v2/sheets/"));
  assert.equal(sheets.length, 254, "должны скачаться все 254 листа");
  assert.equal(sheets[0], "./data/dual_coding/v2/sheets/s_000.webp");
  assert.equal(sheets[253], "./data/dual_coding/v2/sheets/s_253.webp");
  assert.ok(!files.some(f => f.includes("s_254.webp")), "лишних листов нет");
  assert.ok(files.includes("./data/dual_coding/w_cross.webp"), "legacy-картинка в пакете");
  assert.equal(new Set(files).size, files.length, "дубликатов путей нет");
});

test("v5.79 рендерер: спрайт-переменные, © и отсутствие лишнего текста", () => {
  class FakeEl {
    constructor(tag) {
      this.tagName = tag; this.children = []; this.attrs = {}; this.className = ""; this.listeners = {}; this.isConnected = true; this.textContent = undefined;
      const props = {}; this.style = { props, setProperty(k, v) { props[k] = v; } };
    }
    append(...nodes) { this.children.push(...nodes); }
    setAttribute(k, v) { this.attrs[k] = v; }
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
    remove() { this.isConnected = false; }
    querySelector() { return null; }
    closest() { return null; }
  }
  globalThis.document = { createElement: tag => new FakeEl(tag), getElementById: () => null, body: new FakeEl("body") };
  try {
    const visual = { kind: "atlas", key: "bat|v", lemma: "bat", sheet: 12, row: 2, col: 3, grid: 4, tileSize: 256, url: "./data/dual_coding/v2/sheets/s_012.webp", tier: "photo", style: "", gloss: "to hit" };
    const fig = packs.createDualVisualNode(visual, { size: 144, zoomable: true, label: "bat" });
    assert.equal(fig.tagName, "figure");
    assert.equal(fig.className, "pk-dual");
    assert.equal(fig.tabIndex, 0);
    const frame = fig.children[0], img = frame.children[0];
    assert.equal(frame.className, "pk-atlas-frame");
    assert.equal(frame.style.props["--dc-size"], "144px");
    assert.equal(img.className, "pk-atlas-img");
    assert.equal(img.loading, "lazy");
    assert.equal(img.decoding, "async");
    assert.equal(img.alt, "");
    assert.equal(img.style.props["--dc-scale"], "400%");
    assert.equal(img.style.props["--dc-tx"], "-75%");
    assert.equal(img.style.props["--dc-ty"], "-50%");
    assert.equal(fig.children.filter(c => c.className === "pk-dual-credit").length, 0, "v5.85: на миниатюре нет кнопки ©, атрибуция — в увеличенном виде");
    const quiet = packs.createDualVisualNode(visual, { size: 96, showCredit: false });
    assert.equal(quiet.children.filter(c => c.className === "pk-dual-credit").length, 0, "внутри кнопки квиза © нет");
    for (const node of [fig, quiet]) for (const child of node.children) assert.ok(String(child.textContent ?? "") !== "pk-dual-credit");
    assert.equal(packs.createDualVisualNode(null), null);
    assert.equal(packs.createDualVisualNode({ kind: "atlas", url: "" }), null);
  } finally { delete globalThis.document; }
});

test("v5.79 оболочка: 119 SHELL_PATHS синхронны, library.json последний", () => {
  const paths = file => [.../SHELL_PATHS\s*=\s*\[([\s\S]*?)\]/.exec(read(file))[1].matchAll(/"([^"]+)"/g)].map(m => m[1]);
  const sw = paths("public/sw.js"), offline = paths("public/js/offline.js");
  assert.deepEqual(sw, offline);
  assert.equal(sw.length, 119);
  assert.equal(sw[sw.length - 1], "./data/library.json");
  assert.ok(!sw.some(p => p.includes("dual_coding")), "атлас не в SHELL_PATHS");
});

test("v5.79 когнитивный щит: SRS показывает Dual Coding только на обороте", () => {
  const srs = read("public/js/srs.js");
  const frontBlock = srs.slice(srs.indexOf("const front=node("), srs.indexOf("const spelling=input()"));
  assert.ok(frontBlock.length > 0);
  assert.ok(!frontBlock.includes("attachDualVisual"), "на лицевой стороне картинки нет");
  const revealBlock = srs.slice(srs.indexOf("function reveal(){"), srs.indexOf("function suggestGrade(){"));
  assert.ok(revealBlock.includes("attachDualVisual(back,c,{size:144})"), "картинка появляется после раскрытия");
  assert.ok(!/attachDualVisual\(front/.test(srs));
  assert.ok(srs.includes("void attachDualVisual(card, { lemma: item.lemma, pos: item.pos }, { size: 72 })"), "воронка кодирует слово сразу");
  assert.ok(srs.includes("showCredit:false"), "в квизе нет вложенной кнопки ©");
});

test("v5.79 словарь: вики-фото не запрашивается при локальном визуале", () => {
  const dict = read("public/js/dictionary.js");
  const start = dict.indexOf("async function enhanceVisual");
  const resolveAt = dict.indexOf("resolveDualCodingVisual", start);
  const fetchAt = dict.indexOf("fetchWikiThumbnail", start);
  assert.ok(start > 0 && resolveAt > start && fetchAt > resolveAt, "резолвер обязан идти до сети");
  const packsBlock = dict.slice(dict.indexOf("async function enhancePacks"), dict.indexOf("function closeMini"));
  assert.ok(packsBlock.includes("pos: primaryPosOf("), "часть речи передаётся в пакет слова");
  assert.ok(packsBlock.includes("zoomable: true") && packsBlock.includes("size: 104"));
});

test("v5.79 Zero-XSS и Safari: без innerHTML, eval, Function и lookbehind", () => {
  const banned = ["innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "new Function", "eval("];
  const files = walk("public/js", ".js");
  assert.ok(files.length > 5);
  for (const file of files) {
    const source = read(file);
    for (const needle of banned) assert.ok(!source.includes(needle), needle + " найден в " + file);
    assert.ok(!/\(\?<[=!]/.test(source), "lookbehind в " + file);
  }
  for (const file of walk("public/css", ".css")) {
    const css = read(file);
    assert.equal(css.split("{").length, css.split("}").length, "несбалансированные {} в " + file);
    assert.ok(!css.includes("system-ui"), "сырой system-ui в " + file);
  }
});

test("v5.79 синтаксис и дубли ключей в изменённых модулях", async () => {
  const modules = ["public/js/packs.js", "public/js/dictionary.js", "public/js/srs.js", "public/js/hub.js", "public/js/guide.js"];
  for (const file of modules) {
    const source = read(file);
    /* Простые литералы без вложенности и строк: дубли ключей ловятся без ложных срабатываний. */
    for (const match of source.matchAll(/\{([^{}"'`]*)\}/g)) {
      const keys = [...match[1].matchAll(/(?:^|,)\s*([A-Za-z_$][\w$]*)\s*:/g)].map(m => m[1]);
      assert.equal(new Set(keys).size, keys.length, "дубль ключа в " + file + ": " + keys.join(","));
    }
  }
  assert.equal(typeof packs.resolveDualCodingVisual, "function");
  assert.equal(typeof packs.createDualVisualNode, "function");
  assert.equal(typeof packs.creditForVisualKey, "function");
});

test("v5.79 версия 5.79 и ear-shell-v580-1 во всех точках", () => {
  assert.ok(read("public/js/profile.js").includes('export const APP_VERSION = "5.85";'));
  assert.ok(read("public/js/backup_usb.js").includes('export const APP_VERSION = "5.85";'));
  assert.ok(read("public/js/offline.js").includes('export const APP_RELEASE = "5.85";'));
  assert.ok(read("public/js/offline.js").includes('export const SHELL_CACHE = "ear-shell-v585-1";'));
  assert.ok(read("public/sw.js").includes('const SHELL_CACHE = "ear-shell-v585-1";'));
  assert.ok(read("public/js/hub.js").includes('text: "MONOLITH v5.85"'));
  assert.ok(read("public/js/guide.js").includes("Что нового в v5.79"));
  assert.ok(read("CURRENT_SPEC.md").trimStart().startsWith("# CURRENT_SPEC — earApp v5.85"));
  assert.ok(read("CURRENT_SPEC.md").includes("SHELL_CACHE=ear-shell-v585-1"));
  assert.ok(read("README.md").includes("## MONOLITH v5.85"));
  const pages = read(".github/workflows/pages.yml");
  assert.ok(pages.includes("ear-shell-v585-1"));
  assert.ok(pages.includes('APP_VERSION = "5.85"'));
  assert.ok(pages.includes("MONOLITH v5.85"));
});
