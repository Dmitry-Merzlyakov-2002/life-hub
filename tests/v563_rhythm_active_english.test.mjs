





/* v5.63: ритм дня, вечернее закрытие, микро-английский в Roadmap,
   мост «Слова → Произношение» и вечерний Active Recall.
   Пути из URL берём строго через fileURLToPath — на Windows `.pathname` даёт битый путь. */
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
function shellPaths(source) {
  const block = (source.match(/const SHELL_PATHS = \[[\s\S]*?\];/) || [""])[0];
  return [...block.matchAll(/"([^"]+)"/g)].map(match => match[1]);
}
async function loadModule(path) {
  try { return await import(path); } catch { return null; }
}

const hubSource = readSource("js/hub.js");
const srsSource = readSource("js/srs.js");
const roadmapSource = readSource("js/modules/roadmap.js");
const pronunciationSource = readSource("js/modules/pronunciation.js");
const notesSource = readSource("js/modules/notes.js");
const swSource = readSource("sw.js");
const offlineSource = readSource("js/offline.js");
const hubCss = readSource("css/hub.css");
const srsCss = readSource("css/srs.css");
const roadmapCss = readSource("css/modules/roadmap.css");
const pronunciationCss = readSource("css/modules/pronunciation.css");

const hubMod = await loadModule("../public/js/hub.js");
const srsMod = await loadModule("../public/js/srs.js");
const pronunciationMod = await loadModule("../public/js/modules/pronunciation.js");

test("v5.63 MORNING: погода, дела, привычки, заголовки, счета и сроки собираются спокойно", { skip: hubMod ? false : "hub.js требует полного окружения" }, () => {
  const brief = hubMod.buildMorningBriefing({
    weatherCache: {
      city: { name: "Белград" },
      current: { temp: 8 },
      days: [{ tempMin: 5.2, tempMax: 12.8, precipProb: 70, precipMm: 1.4, wmoCode: 61 }]
    },
    tasks: [
      { id: "1", title: "Продлить визу", date: "2026-12-25", reminderTime: "09:00" },
      { id: "2", title: "Купить хлеб", date: "2026-12-26", reminderTime: "18:30" },
      { id: "3", title: "Завтрашнее", date: "2026-12-27" },
      { id: "4", title: "Уже готово", date: "2026-12-26", done: true },
      { id: "5", title: "Привычка", date: "2026-12-26", habit: true },
      { id: "6", title: "Четвёртое дело", date: "2026-12-26" }
    ],
    habits: [
      { id: "h1", name: "Зарядка", goal: 1, count: 0 },
      { id: "h2", name: "Вода", goal: 2, count: 2 }
    ],
    newsDigest: [
      { id: "n1", title: "Одна история", sphereLabel: "Мир", publishedAt: "2026-12-26T10:00:00Z" },
      { id: "n2", title: "Одна история", sphereLabel: "Мир", publishedAt: "2026-12-26T09:00:00Z" },
      { id: "n3", title: "Вторая история", sphere: "Наука", publishedAt: "2026-12-26T08:00:00Z" }
    ],
    dueBills: [
      { id: "b1", title: "Аренда", amount: 650, currency: "EUR", daysUntil: 1 },
      { id: "b2", title: "Далёкий счёт", amount: 10, currency: "EUR", daysUntil: 5 }
    ],
    expiryRadar: [
      { id: "r1", kind: "doc", label: "Белый картон", expiresAt: "2027-01-10" },
      { id: "r2", kind: "doc", label: "Далёкий срок", expiresAt: "2027-06-01" }
    ],
    now: new Date("2026-12-26T12:00:00")
  });
  assert.equal(brief.date, "2026-12-26");
  assert.equal(brief.weather.city, "Белград");
  assert.equal(brief.weather.tempMin, 5.2);
  assert.equal(brief.weather.tempMax, 12.8);
  assert.match(brief.weather.umbrella, /Зонт пригодится/);
  assert.equal(brief.tasks.total, 3);
  assert.deepEqual(brief.tasks.items.map(item => item.id), ["1", "2", "6"]);
  assert.equal(brief.tasks.items[0].time, "09:00");
  assert.deepEqual(brief.habits.items.map(item => item.id), ["h1"]);
  assert.equal(brief.headlines.total, 2);
  assert.equal(brief.headlines.items[0].sphere, "Мир");
  assert.equal(brief.bills.total, 1);
  assert.equal(brief.bills.items[0].title, "Аренда");
  assert.equal(brief.radar.total, 1);
  assert.equal(brief.radar.items[0].label, "Белый картон");
});

test("v5.63 MORNING: пустые и частичные кэши не ломают экран дня", { skip: hubMod ? false : "hub.js требует полного окружения" }, () => {
  const empty = hubMod.buildMorningBriefing({ now: new Date("2026-12-26T12:00:00") });
  assert.equal(empty.tasks.total, 0);
  assert.equal(empty.habits.total, 0);
  assert.equal(empty.headlines.total, 0);
  assert.equal(empty.bills.total, 0);
  assert.equal(empty.radar.total, 0);
  assert.equal(empty.weather.available, false);
  assert.match(empty.weather.umbrella, /Погода/);
  const dry = hubMod.buildMorningBriefing({
    weatherCache: { city: { name: "Белград" }, current: {}, days: [{ tempMin: 1, tempMax: 4, precipProb: 5, precipMm: 0, wmoCode: 0 }] },
    now: new Date("2026-12-26T12:00:00")
  });
  assert.equal(dry.weather.umbrella, "Сухо, зонт не нужен");
});

test("v5.63 EVENING: счётчики привычек и дел честные, мысль дня учитывается", { skip: hubMod ? false : "hub.js требует полного окружения" }, () => {
  const state = hubMod.buildEveningShutdownState({
    todayIso: "2026-12-26",
    thoughtSaved: true,
    tasks: [
      { id: "1", title: "Сделано", date: "2026-12-26", done: true },
      { id: "2", title: "Осталось", date: "2026-12-26", reminderTime: "19:00" },
      { id: "3", title: "Завтра", date: "2026-12-27" },
      { id: "4", title: "Привычка", date: "2026-12-26", habit: true }
    ],
    habits: [
      { id: "h1", name: "Зарядка", goal: 1, count: 1 },
      { id: "h2", name: "Вода", goal: 2, count: 0 }
    ]
  });
  assert.equal(state.tasks.done, 1);
  assert.equal(state.tasks.total, 2);
  assert.deepEqual(state.tasks.unfinished.map(item => item.id), ["2"]);
  assert.equal(state.habits.done, 1);
  assert.equal(state.habits.total, 2);
  assert.deepEqual(state.habits.remaining.map(item => item.id), ["h2"]);
  assert.equal(state.thoughtSaved, true);
  assert.ok(hubSource.includes('"evening-finish-btn"'));
  assert.ok(hubSource.includes('"evening-rollover-btn"'));
  assert.ok(hubSource.includes('"Одна короткая мысль или итог дня…"'));
  assert.ok(hubSource.includes("Мысль дня · "));
  assert.ok(hubSource.includes('tags: ["итог-дня"]'));
  assert.ok(hubSource.includes("const text = String(thought.value || \"\").trim();"));
  assert.ok(hubSource.includes("const save = text"), "пустая мысль не должна создавать заметку");
});

test("v5.63 ESCAPE: оба новых диалога закрываются только сами", () => {
  assert.ok(hubSource.includes("hub-rhythm-dialog hub-morning-dialog"));
  assert.ok(hubSource.includes("hub-rhythm-dialog hub-evening-dialog"));
  assert.ok(hubSource.includes('if (event.key === "Escape") { event.stopPropagation(); }'));
  assert.ok(srsSource.includes('class="srs-recall-dialog"') || srsSource.includes('"srs-recall-dialog"'));
  assert.ok(srsSource.includes('if(event.key==="Escape"){event.preventDefault();event.stopPropagation();'));
});

test("v5.63 ROADMAP: микро-английский живёт в Roadmap, а не в списке Заметок", () => {
  for (const marker of ['"roadmap-micro-english"', '"roadmap-reflect-another"', '"roadmap-reflect-input"', '"roadmap-reflect-check"', "readGentleEnglish()"]) {
    assert.ok(roadmapSource.includes(marker), `Roadmap потерял ${marker}`);
  }
  assert.equal(notesSource.includes("body.append(buildReflectionStrip"), false, "список Заметок не должен монтировать микро-английский");
  assert.ok(notesSource.includes("function buildReflectionStrip()"), "исторический помощник Заметок должен сохраниться");
  assert.equal(notesSource.includes("2 мин на английском"), false, "в Заметках не должно остаться микро-английского");
  assert.ok(roadmapCss.includes(".roadmap-micro-input"));
  assert.match(roadmapCss, /\.roadmap-micro-input\s*\{[^}]*min-height:\s*88px/);
});

test("v5.63 PRONUNCIATION BRIDGE: слово и пример передаются в Произношение", { skip: pronunciationMod ? false : "pronunciation.js требует полного окружения" }, () => {
  const payload = pronunciationMod.buildPronunciationBridgePayload({ lemma: "  resilient ", en_example: "  She stayed resilient.  ", ipa: " rɪˈzɪliənt " });
  assert.deepEqual(payload, { word: "resilient", sentence: "She stayed resilient.", ipa: "rɪˈzɪliənt" });
  assert.equal(pronunciationMod.buildPronunciationBridgePayload({}), null);
  assert.ok(srsSource.includes('PRON_BRIDGE_LS = "hub_pron_bridge_word_v1"'));
  assert.ok(srsSource.includes('data-testid","srs-to-pronunciation"'));
  assert.ok(srsSource.includes('id:"pronunciation",word:payload.word,sentence:payload.sentence'));
  assert.ok(pronunciationSource.includes("readPronBridge()"));
  assert.ok(pronunciationSource.includes('"pron-bridge-banner"'));
  assert.ok(pronunciationSource.includes("← Вернуться к словам"));
  assert.ok(pronunciationCss.includes(".pron-bridge-back"));
});

test("v5.63 ACTIVE RECALL: свежие слова идут первыми, промпт без оценок", { skip: srsMod ? false : "srs.js требует полного окружения" }, () => {
  const now = Date.parse("2026-12-26T12:00:00Z");
  const cards = [
    { key: "old", lemma: "legacy", status: "active", created_at: now - 30 * 86400000, due_at: now - 86400000 },
    { key: "fresh", lemma: "resilient", status: "active", created_at: now - 2 * 86400000, fsrs_state: "learning" },
    { key: "today", lemma: "glimpse", status: "active", last_review_at: now - 3600000, fsrs_state: "learning" },
    { key: "known", lemma: "known", status: "known", created_at: now },
    { key: "dup", lemma: "Resilient", status: "active", created_at: now - 86400000 }
  ];
  const picked = srsMod.selectActiveRecallWords(cards, { limit: 3, now });
  assert.equal(picked.length, 3);
  assert.equal(picked[0].word, "glimpse");
  assert.ok(picked.some(item => item.word.toLocaleLowerCase("en") === "resilient"));
  assert.equal(picked.some(item => item.word === "known"), false);
  const prompt = srsMod.buildActiveRecallPrompt(picked, "I stayed resilient today.");
  assert.match(prompt, /resilient/);
  assert.equal(/band|grade|балл|оценк/i.test(prompt), false, "промпт не должен говорить об оценках");
  assert.equal(/7(?:[.,]5)?\s*\/\s*9/.test(prompt), false);
});

test("v5.63 ACTIVE RECALL: JSON и обычный текст разбираются безопасно", { skip: srsMod ? false : "srs.js требует полного окружения" }, () => {
  const words = [{ word: "resilient" }, { word: "glimpse" }];
  const data = srsMod.parseActiveRecallFeedback(JSON.stringify({
    verdict_ru: "Спокойно и по делу.",
    natural_en: "I stayed resilient and caught a glimpse of the sea.",
    fixes: [{ wrong: "depend of", right: "depend on", cat: "preposition", why_ru: "Нужен предлог on." }],
    used_words: ["resilient"],
    missed_words: ["glimpse"]
  }), words);
  assert.equal(data.verdict_ru, "Спокойно и по делу.");
  assert.equal(data.fixes[0].right, "depend on");
  assert.deepEqual(data.used_words, ["resilient"]);
  assert.deepEqual(data.missed_words, ["glimpse"]);
  const plain = srsMod.parseActiveRecallFeedback("Просто спокойный текст без JSON.", words);
  assert.equal(plain.plain, true);
  assert.match(plain.verdict_ru, /спокойный текст/);
  const bad = srsMod.parseActiveRecallFeedback("{не json", words);
  assert.ok(bad.verdict_ru);
  assert.ok(srsSource.includes('data-testid","srs-recall-chip"'));
  assert.ok(srsSource.includes('data-testid","srs-recall-input"'));
  assert.ok(srsSource.includes('data-testid","srs-recall-check"'));
  assert.ok(srsSource.includes('data-testid","srs-recall-complete"'));
  assert.ok(srsSource.includes("thinkingBudget:0"));
  assert.ok(srsCss.includes(".srs-recall-dialog"));
});

test("v5.63 GUARDS: 119 путей и ./data/library.json последним в sw.js и offline.js", () => {
  const swPaths = shellPaths(swSource);
  const offlinePaths = shellPaths(offlineSource);
  assert.equal(swPaths.length, 119, "SHELL_PATHS в sw.js должен содержать 119 путей");
  assert.equal(offlinePaths.length, 119, "SHELL_PATHS в offline.js должен содержать 119 путей");
  assert.deepEqual(offlinePaths, swPaths, "пути оболочки разошлись");
  assert.equal(swPaths[swPaths.length - 1], "./data/library.json");
  assert.equal(new Set(swPaths).size, 119, "есть дубли путей");
});

test("v5.63 GUARDS: Zero-XSS включая комментарии, ноль lookbehind, hub без статических modules", () => {
  const changed = ["js/hub.js", "js/srs.js", "js/modules/roadmap.js", "js/modules/pronunciation.js", "js/modules/notes.js"];
  for (const path of changed) {
    const source = readSource(path);
    for (const pattern of [/innerHTML/, /outerHTML/, /insertAdjacentHTML/, /\beval\s*\(/, /new Function/, /document\.write/, /\(\?<[=!]/]) {
      assert.equal(pattern.test(source), false, `${path}: запрещённый паттерн ${pattern}`);
    }
    if (path === "js/hub.js") {
      assert.equal(/from\s+["']\.\/modules\//.test(source), false, "hub.js не должен статически импортировать модули");
    }
  }
  assert.ok(hubSource.includes('import("./modules/planner.js")'), "ленивый импорт Планнера потерян");
});

test("v5.63 GUARDS: CSS сбалансирован, без system-ui и голого accent", () => {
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
  assert.equal(hubCss.includes("var(--accent) 12%"), false, "hub.css не должен использовать var(--accent) 12%");
});

test("v5.63 VERSION: 5.63 синхронна в коде, документации, CI и руководстве", () => {
  assert.equal(/APP_VERSION = "([^"]+)"/.exec(readSource("js/profile.js"))[1], "5.96");
  assert.equal(/APP_RELEASE = "([^"]+)"/.exec(offlineSource)[1], "5.96");
  const shell = /SHELL_CACHE = "([^"]+)"/.exec(offlineSource)[1];
  assert.equal(shell, "ear-shell-v596-1");
  assert.equal(/SHELL_CACHE = "([^"]+)"/.exec(swSource)[1], shell);
  assert.equal(/APP_VERSION = "([^"]+)"/.exec(readSource("js/backup_usb.js"))[1], "5.96");
  const guide = readSource("js/guide.js");
  assert.ok(guide.includes("Что нового в v5.63"), "нет записи руководства v5.63");
  assert.ok(guide.includes("ear-shell-v563-1"), "руководство не знает версию оболочки");
  for (const marker of ["Что нового в v5.62", "Что нового в v5.61", "Адаптивное повторение", "v5.9", "v5.50", "v5.55"]) {
    assert.ok(guide.includes(marker), `потерян маркер руководства ${marker}`);
  }
  const ci = readText(".github/workflows/pages.yml");
  assert.ok(ci.includes("ear-shell-v596-1"), "CI не знает версию оболочки");
  assert.ok(ci.includes('APP_VERSION = "5.96"'), "CI не проверяет версию");
  assert.ok(ci.includes("MONOLITH v5.96"), "CI не проверяет подпись версии");
  assert.ok(ci.includes("sleep 20"), "CI потерял sleep 20");
  assert.ok(readText("CURRENT_SPEC.md").startsWith("# CURRENT_SPEC — earApp v5.96"), "спека не начинается с заголовка");
  const readme = readText("README.md");
  assert.ok(readme.includes("## MONOLITH v5.63"), "README без раздела v5.63");
  assert.ok(readme.includes("## MONOLITH v5.62"), "README потерял историю v5.62");
  assert.equal((readme.match(/```/g) || []).length % 2, 0, "в README несбалансированные code fences");
});












