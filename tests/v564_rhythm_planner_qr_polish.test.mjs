




/* v5.65: точная видимость ритма, перенос прошлых дел на сегодня и
   спокойный переключатель «Код / Оригинал» в Сейфе.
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
function hasTouchTarget(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`${escaped}\\s*\\{[^}]*min-height:\\s*44px`, "m");
  return pattern.test(css);
}
function shellPaths(source) {
  const block = (source.match(/const SHELL_PATHS = \[[\s\S]*?\];/) || [""])[0];
  return [...block.matchAll(/"([^"]+)"/g)].map(match => match[1]);
}
async function loadModule(path) {
  try { return await import(path); } catch { return null; }
}

const hubSource = readSource("js/hub.js");
const plannerSource = readSource("js/modules/planner.js");
const vaultSource = readSource("js/modules/vault.js");
const guideSource = readSource("js/guide.js");
const swSource = readSource("sw.js");
const offlineSource = readSource("js/offline.js");
const hubCss = readSource("css/hub.css");
const plannerCss = readSource("css/modules/planner.css");
const vaultCss = readSource("css/modules/vault.css");

const hubMod = await loadModule("../public/js/hub.js");
const plannerMod = await loadModule("../public/js/modules/planner.js");

test("v5.65 RHYTHM: утро и вечер видны только в своих окнах и только один раз за день", { skip: hubMod ? false : "hub.js требует полного окружения" }, () => {
  const at = (hour, minute = 0) => new Date(2026, 11, 26, hour, minute, 0, 0);
  assert.equal(hubMod.getVisibleRhythmSlot({ now: at(4) }), "morning");
  assert.equal(hubMod.getVisibleRhythmSlot({ now: at(14, 59) }), "morning");
  assert.equal(hubMod.getVisibleRhythmSlot({ now: at(15) }), null);
  assert.equal(hubMod.getVisibleRhythmSlot({ now: at(17, 59) }), null);
  assert.equal(hubMod.getVisibleRhythmSlot({ now: at(18) }), "evening");
  assert.equal(hubMod.getVisibleRhythmSlot({ now: at(23, 59) }), "evening");
  assert.equal(hubMod.getVisibleRhythmSlot({ now: at(3, 30) }), "evening");
  assert.equal(hubMod.getVisibleRhythmSlot({ now: at(8), morningSeenDate: "2026-12-26" }), null);
  assert.equal(hubMod.getVisibleRhythmSlot({ now: at(8), morningSeenDate: "2026-12-25" }), "morning");
  assert.equal(hubMod.getVisibleRhythmSlot({ now: at(20), eveningDoneDate: "2026-12-26" }), null);
  assert.equal(hubMod.getVisibleRhythmSlot({ now: at(20), eveningDoneDate: "2026-12-25" }), "evening");
  assert.equal(hubMod.getVisibleRhythmSlot({ now: at(8), eveningDoneDate: "2026-12-26" }), "morning");
  assert.equal(hubMod.getVisibleRhythmSlot({ now: at(20), morningSeenDate: "2026-12-26" }), "evening");
  assert.equal(hubMod.getVisibleRhythmSlot({ now: new Date("nope") }), null);
});

test("v5.65 RHYTHM UI: максимум одна чистая кнопка, скрытие контейнера и тихое повторное открытие", () => {
  assert.ok(hubSource.includes('text: "Утро · 60 с"'), "нет чистой подписи утра");
  assert.ok(hubSource.includes('text: "Вечер · 2 мин"'), "нет чистой подписи вечера");
  assert.equal(hubSource.includes("Утро · 60 с ·"), false, "у утра осталась хвостовая точка");
  assert.equal(hubSource.includes("Вечер · 2 мин ·"), false, "у вечера осталась хвостовая точка");
  assert.ok(hubSource.includes("getVisibleRhythmSlot({"), "ритм не использует чистый помощник");
  assert.ok(hubSource.includes("rhythmRowNode.replaceChildren(morning)"), "утро не заменяет содержимое строки");
  assert.ok(hubSource.includes("rhythmRowNode.replaceChildren(evening)"), "вечер не заменяет содержимое строки");
  assert.ok(hubSource.includes("rhythmRowNode.hidden = true"), "пустая строка ритма не скрывается");
  assert.ok(hubSource.includes("rhythmWriteDay(HUB_MORNING_SEEN_LS)"), "утро не запоминает день");
  assert.ok(hubSource.includes("rhythmWriteDay(HUB_EVENING_DONE_LS)"), "вечер не запоминает день");
  assert.equal((hubSource.match(/refreshRhythmRow\(\);/g) || []).length >= 4, true, "завершение не обновляет видимость сразу");
  assert.ok(hubSource.includes("buildRhythmReopenLinks"), "нет тихого повторного открытия");
  assert.ok(hubSource.includes('text: "Открыть утро"'), "нет ссылки на утро");
  assert.ok(hubSource.includes('text: "Открыть вечер"'), "нет ссылки на вечер");
  assert.match(hubCss, /\.hub-rhythm-row\[hidden\]\s*\{[^}]*display:\s*none[^}]*margin:\s*0/);
  assert.equal(hubCss.includes('content: " ·"'), false, "CSS всё ещё рисует хвостовую точку");
});

test("v5.65 PLANNER: прошлые незакрытые дела переезжают на сегодня с сохранением полей", { skip: plannerMod ? false : "planner.js требует полного окружения" }, () => {
  const tasks = [
    { id: "a", title: "Продлить визу", date: "2026-12-25", sphere: "Дом", reminderTime: "09:00", note: "номер на полке", tag: "Дом" },
    { id: "b", title: "Уже готово", date: "2026-12-24", done: true },
    { id: "c", title: "Сегодня", date: "2026-12-26" },
    { id: "d", title: "Будущее", date: "2026-12-27" },
    { id: "e", title: "Удалено", date: "2026-12-24", deleted: true },
    { id: "f", title: "Привычка", date: "2026-12-24", habitId: "h1" },
    { id: "g", title: "Roadmap", date: "2026-12-24", source: "roadmap" },
    { id: "h", title: "Без даты" },
    { id: "i", title: "Кривая дата", date: "25.12.2026" },
    { id: "j", title: "Вчера", date: "2026-12-24" }
  ];
  const result = plannerMod.pullOverdueTasksToToday(tasks, "2026-12-26");
  assert.deepEqual(result.movedIds, ["a", "j"]);
  assert.equal(result.movedCount, 2);
  const moved = result.tasks.find(task => task.id === "a");
  assert.equal(moved.date, "2026-12-26");
  assert.equal(moved.originalDate, "2026-12-25");
  assert.equal(moved.title, "Продлить визу");
  assert.equal(moved.sphere, "Дом");
  assert.equal(moved.reminderTime, "09:00");
  assert.equal(moved.note, "номер на полке");
  assert.ok(moved.updatedAt > 0, "updatedAt не обновился");
  for (const id of ["b", "c", "d", "e", "f", "g", "h", "i"]) {
    assert.equal(result.tasks.find(task => task.id === id).date, tasks.find(task => task.id === id).date, `${id}: дело сдвинулось`);
  }
  assert.equal(result.tasks.length, tasks.length);
  const empty = plannerMod.pullOverdueTasksToToday(tasks, "");
  assert.equal(empty.movedCount, 0);
  assert.equal(empty.tasks.length, tasks.length);
  assert.equal(typeof plannerMod.rolloverUnfinishedTasks, "function", "старый перенос потерял экспорт");
  const rollover = plannerMod.rolloverUnfinishedTasks(tasks, "2026-12-25", "2026-12-26");
  assert.deepEqual(rollover.movedIds, ["a"]);
});

test("v5.65 PLANNER UI: «На завтра» убрана, «Со вчера на сегодня» появляется только при хвостах", () => {
  assert.equal(plannerSource.includes("planner-rollover-tomorrow"), false, "старая кнопка «На завтра» осталась");
  assert.equal(plannerSource.includes("На завтра ·"), false, "старый текст «На завтра» остался");
  assert.ok(plannerSource.includes('"data-testid": "planner-pull-today"'), "нет новой кнопки переноса прошлого");
  assert.ok(plannerSource.includes("Со вчера на сегодня · "), "нет спокойной подписи новой кнопки");
  assert.ok(plannerSource.includes("if (!result.movedCount) return null;"), "кнопка не скрывается при нуле хвостов");
  assert.ok(plannerSource.includes("pullOverdueTasksToToday(tasks, todayIso)"), "кнопка не использует чистый перенос");
  assert.ok(plannerSource.includes("Перенесено на сегодня: "), "нет тоста переноса");
  assert.ok(plannerSource.includes("Отменить"), "тост не умеет отменять");
  assert.ok(plannerSource.includes('requestSync("planner")'), "перенос не просит облачную синхронизацию");
  assert.ok(hasTouchTarget(plannerCss, ".planner-pull-today"), "кнопка переноса меньше 44px");
  assert.equal(plannerCss.includes("planner-rollover-tomorrow"), false, "старый CSS «На завтра» остался");
});

test("v5.65 VAULT: статус не обрезается, маска QR объяснена, фото переключается на оригинал", () => {
  assert.match(vaultCss, /\.vault-recognize-status\s*\{[^}]*height:\s*auto[^}]*overflow:\s*visible[^}]*padding:\s*10px 12px[^}]*line-height:\s*1\.4[^}]*white-space:\s*normal/);
  assert.match(vaultCss, /\.vault-card-mode-toggle\s*\{[^}]*min-height:\s*44px/);
  assert.match(vaultCss, /\.vault-card-mode-btn\s*\{[^}]*min-height:\s*44px/);
  assert.ok(vaultSource.includes('"data-testid": "vault-card-mode-toggle"'), "нет переключателя кода и оригинала");
  assert.ok(vaultSource.includes('text: "Код"'), "нет режима кода");
  assert.ok(vaultSource.includes('text: "Оригинал"'), "нет режима оригинала");
  assert.ok(vaultSource.includes("if (photoImg)"), "переключатель не привязан к сохранённому фото");
  assert.ok(vaultSource.includes("Код считан точно на устройстве — рисунок QR может отличаться маской, но сканер читает те же цифры."), "нет пояснения про маску QR");
  assert.ok(vaultSource.includes("photoImg = el(\"img\", { class: \"vault-scan-photo\""), "потеряно сохранённое фото карты");
  assert.match(vaultCss, /\.vault-checkout-pass \.vault-scan-photo\s*\{[^}]*max-height:\s*55dvh[^}]*object-fit:\s*contain[^}]*border-radius:\s*12px/);
});

test("v5.65 GUARDS: 119 путей и ./data/library.json последним в sw.js и offline.js", () => {
  const swPaths = shellPaths(swSource);
  const offlinePaths = shellPaths(offlineSource);
  assert.equal(swPaths.length, 119, "SHELL_PATHS в sw.js должен содержать 119 путей");
  assert.equal(offlinePaths.length, 119, "SHELL_PATHS в offline.js должен содержать 119 путей");
  assert.deepEqual(offlinePaths, swPaths, "пути оболочки разошлись");
  assert.equal(swPaths[swPaths.length - 1], "./data/library.json");
  assert.equal(new Set(swPaths).size, 119, "есть дубли путей");
});

test("v5.65 GUARDS: Zero-XSS включая комментарии, ноль lookbehind, hub без статических modules", () => {
  const changed = ["js/hub.js", "js/modules/planner.js", "js/modules/vault.js", "js/guide.js"];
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

test("v5.65 GUARDS: CSS сбалансирован, без system-ui и голого accent", () => {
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

test("v5.65 VERSION: 5.65 синхронна в коде, документации, CI и руководстве", () => {
  assert.equal(/APP_VERSION = "([^"]+)"/.exec(readSource("js/profile.js"))[1], "5.89");
  assert.equal(/APP_RELEASE = "([^"]+)"/.exec(offlineSource)[1], "5.89");
  const shell = /SHELL_CACHE = "([^"]+)"/.exec(offlineSource)[1];
  assert.equal(shell, "ear-shell-v589-1");
  assert.equal(/SHELL_CACHE = "([^"]+)"/.exec(swSource)[1], shell);
  assert.equal(/APP_VERSION = "([^"]+)"/.exec(readSource("js/backup_usb.js"))[1], "5.89");
  assert.ok(hubSource.includes('text: "MONOLITH v5.89"'), "подпись Хаба не обновилась");
  assert.ok(guideSource.includes("Что нового в v5.65"), "нет записи руководства v5.65");
  assert.ok(guideSource.includes("ear-shell-v589-1"), "руководство не знает новую версию оболочки");
  assert.ok(guideSource.includes("Что нового в v5.63"), "потеряна историческая запись v5.63");
  assert.ok(guideSource.includes("ear-shell-v563-1"), "потеряна историческая оболочка v5.63");
  const labels = [...guideSource.matchAll(/\{ id: "(start|modules|reading|sync|formats)", label: "([^"]+)"/g)].map(match => match[2]);
  assert.equal(labels.length, 5, "руководство должно сохранить ровно пять вкладок");
  for (const marker of ["Что нового в v5.62", "Что нового в v5.61", "Адаптивное повторение", "v5.9", "v5.50", "v5.55"]) {
    assert.ok(guideSource.includes(marker), `потерян маркер руководства ${marker}`);
  }
  const ci = readText(".github/workflows/pages.yml");
  assert.ok(ci.includes("ear-shell-v589-1"), "CI не знает версию оболочки");
  assert.ok(ci.includes('APP_VERSION = "5.89"'), "CI не проверяет версию");
  assert.ok(ci.includes('APP_RELEASE = "5.89"'), "CI не проверяет релиз");
  assert.ok(ci.includes("MONOLITH v5.89"), "CI не проверяет подпись версии");
  assert.ok(ci.includes("sleep 20"), "CI потерял sleep 20");
  assert.ok(readText("CURRENT_SPEC.md").startsWith("# CURRENT_SPEC — earApp v5.89"), "спека не начинается с заголовка на байте 0");
  const readme = readText("README.md");
  assert.ok(readme.includes("## MONOLITH v5.68"), "README без раздела v5.65");
  assert.ok(readme.includes("## MONOLITH v5.63"), "README потерял историю v5.63");
  assert.equal((readme.match(/```/g) || []).length % 2, 0, "в README несбалансированные code fences");
});










