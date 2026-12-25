
/* v5.51: контракт «вход на iPad Safari, симметричная сетка Хаба, фоновый
   новостной конвейер и настоящая оболочка в чёрном ящике».
   Только node:test + node:assert/strict. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { shouldUseRedirect, isSafariFamily, isAppleTouchDevice, POPUP_BLOCKED_MESSAGE } from "../public/js/cloud_sync.js";
import { formatDiagReport } from "../public/js/storage.js";
import { SHELL_CACHE } from "../public/js/offline.js";
import {
  rankGlobalNewsCandidates,
  newsSignificantKeywords,
  NEWS_JOB_BATCH_DEADLINE_MS,
  NEWS_JOB_ATTEMPT_TIMEOUT_MS,
  NEWS_JOB_CURATION_BATCH,
  NEWS_JOB_CONCURRENCY,
  NEWS_JOB_CURATION_MODELS,
  NEWS_JOB_CURATION_SYSTEM,
  NEWS_JOB_TRANSLATE_TIMEOUT_MS,
  newsJob,
  newsJobStatus,
  isNewsJobRunning,
  subscribeNewsJob,
  startNewsJob
} from "../public/js/modules/news.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = path => readFileSync(`${ROOT}${path}`, "utf8");

const BANNED = new RegExp(
  "\\b(?:" + "in" + "nerHTML|out" + "erHTML|insert" + "AdjacentHTML)\\b|\\b" + "e" + "val\\s*\\(|new\\s+" + "Function|document\\." + "write"
);

const IPAD_SAFARI_UA = "Mozilla/5.0 (iPad; CPU OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1";
const IPADOS_MAC_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15";
const CHROME_UA = "Mozilla/5.0 (Linux; Android 15; SM-S721B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36";

function fakeNav(ua, extra = {}) {
  return { userAgent: ua, maxTouchPoints: 5, standalone: false, onLine: true, ...extra };
}

function popupEnv(popupAvailable = true) {
  return popupAvailable ? { open: () => null, matchMedia: () => ({ matches: false }) } : { matchMedia: () => ({ matches: false }) };
}

function shellPaths(source) {
  const m = /SHELL_PATHS = \[([\s\S]*?)\n\];/.exec(source);
  assert.ok(m, "SHELL_PATHS не найден");
  return [...m[1].matchAll(/"([^"]+)"/g)].map(hit => hit[1]);
}

function article(sphere, title, url, publishedAt) {
  return { sphere, title, url, summary: "", publishedAt };
}

/* ---------- Task 1: вход на iPad Safari ---------- */

test("v5.51 Task 1: shouldUseRedirect не навязывает редирект на iPadOS Safari и в standalone", () => {
  assert.equal(shouldUseRedirect(fakeNav(IPAD_SAFARI_UA), popupEnv()), false, "iPad Safari обязан идти через popup");
  assert.equal(shouldUseRedirect(fakeNav(IPAD_SAFARI_UA, { standalone: true }), popupEnv()), false, "standalone PWA не должен уходить в редирект");
  assert.equal(shouldUseRedirect(fakeNav(IPADOS_MAC_UA), popupEnv()), false, "iPadOS 13+ притворяется Macintosh — редирект тоже запрещён");
  assert.equal(shouldUseRedirect(fakeNav(CHROME_UA), popupEnv()), false, "на Android Chrome popup тоже первый");
  assert.equal(shouldUseRedirect(fakeNav(CHROME_UA), popupEnv(false)), true, "редирект остаётся только там, где popup невозможен вовсе");
});

test("v5.51 Task 1: определение Safari и Apple-устройств без ложных срабатываний", () => {
  assert.equal(isSafariFamily(fakeNav(IPAD_SAFARI_UA)), true);
  assert.equal(isSafariFamily(fakeNav(CHROME_UA)), false);
  assert.equal(isSafariFamily(fakeNav("Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/159.0 Mobile Safari/537.36")), false, "Chrome в UA содержит Safari и не должен считаться Safari");
  assert.equal(isAppleTouchDevice(fakeNav(IPAD_SAFARI_UA)), true);
  assert.equal(isAppleTouchDevice(fakeNav(IPADOS_MAC_UA)), true);
  assert.equal(isAppleTouchDevice(fakeNav(CHROME_UA)), false);
});

test("v5.51 Task 1: signIn вызывает popup синхронно, без await до signInWithPopup", () => {
  const src = read("/public/js/cloud_sync.js");
  const start = src.indexOf("  function attemptPopup(instance) {");
  const end = src.indexOf("  function redirectSignIn(instance, provider) {");
  assert.ok(start > 0 && end > start, "attemptPopup не найден");
  const body = src.slice(start, end);
  const callIndex = body.indexOf("instance.signInWithPopup(provider)");
  assert.ok(callIndex > 0, "popup должен вызываться из attemptPopup");
  const before = body.slice(0, callIndex).replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|\s)\/\/[^\n]*/g, " ");
  assert.ok(!/\bawait\b/.test(before), "до signInWithPopup не должно быть ни одного await — иначе Safari теряет жест");
  assert.ok(!/signInWithRedirect/.test(before), "редирект не вызывается до popup");
  /* Старая ветка «сначала редирект» удалена целиком. */
  assert.ok(src.indexOf("if (shouldUseRedirect()) {\n      await auth.signInWithRedirect(provider);") === -1);
});

test("v5.51 Task 1: отмена, блокировка окна и техлог шагов входа", () => {
  const src = read("/public/js/cloud_sync.js");
  assert.ok(/popup-closed-by-user/.test(src), "отмена окна должна распознаваться");
  assert.ok(/cancelled-popup-request/.test(src), "отмена запроса должна распознаваться");
  assert.ok(/popup-blocked/.test(src), "блокировка окна должна распознаваться");
  assert.ok(/operation-not-supported-in-this-environment/.test(src), "неподдерживаемая среда должна распознаваться");
  assert.ok(src.includes("POPUP_BLOCKED_MESSAGE = \""), "русское сообщение о блокировке должно быть экспортировано");
  assert.match(POPUP_BLOCKED_MESSAGE, /Safari заблокировал окно входа/);
  assert.match(POPUP_BLOCKED_MESSAGE, /разрешите всплывающие окна/);
  for (const step of ["popup_start", "popup_ok", "popup_err:", "redirect_start", "redirect_res"]) {
    assert.ok(src.includes(step), "техлог должен фиксировать шаг " + step);
  }
  /* В журнал уходят только статус и код — ни почты, ни токенов. */
  const diagCalls = [...src.matchAll(/recordDiagEvent\("cloud",\s*"auth",\s*([^)]*)\)/g)].map(hit => hit[1]);
  assert.ok(diagCalls.length >= 1, "шаги входа должны попадать в техлог");
  for (const call of diagCalls) {
    assert.ok(!/email|token|uid/i.test(call), "в техлог входа не должны попадать данные аккаунта");
  }
  assert.ok(src.includes("async function completeRedirect()"), "completeRedirect остаётся на месте");
});

test("v5.51 Task 1: Firebase Auth прогревается неблокирующе и init идемпотентен", () => {
  const src = read("/public/js/cloud_sync.js");
  assert.ok(src.includes("function prewarmAuth()"), "нужен фоновый прогрев auth");
  assert.ok(/if \(!detectOnline\(\)\) return false;/.test(src), "прогрев только при сети");
  assert.ok(src.includes("void init().catch("), "прогрев не должен блокировать старт");
  assert.ok(src.includes("if (initPromise) return initPromise;"), "повторный init не должен дублировать SDK");
  assert.ok(src.includes("bootFirebase"), "инициализация вынесена в отдельную функцию");
});

/* ---------- Task 1: оболочка в чёрном ящике ---------- */

test("v5.51 Task 1: formatDiagReport печатает реальную оболочку, а не «—»", () => {
  /* Версия и оболочка читаются из кода: тест не должен стареть вместе с релизом. */
  const liveShell = /SHELL_CACHE = "([^"]+)"/.exec(read("/public/js/offline.js"))[1];
  const liveVersion = /APP_VERSION = "([^"]+)"/.exec(read("/public/js/profile.js"))[1];
  assert.equal(SHELL_CACHE, liveShell);
  const report = formatDiagReport({ version: liveVersion, shellCache: SHELL_CACHE, now: 1700000000000, events: [] });
  const head = report.split("\n").slice(0, 2).join("\n");
  assert.ok(head.includes(`Версия ${liveVersion}`), "шапка должна печатать версию");
  assert.ok(head.includes(`оболочка ${liveShell}`), "шапка должна печатать оболочку: " + head);
  assert.ok(!/оболочка —/.test(head), "оболочка не должна оставаться пустой");
});

test("v5.51 Task 1: hub.js передаёт SHELL_CACHE из offline.js в отчёт", () => {
  const hub = read("/public/js/hub.js");
  assert.ok(/import \{[^}]*SHELL_CACHE[^}]*\} from "\.\/offline\.js"/.test(hub), "SHELL_CACHE должен импортироваться из offline.js");
  assert.ok(hub.includes("shellCache: SHELL_CACHE"), "formatDiagReport должен получать настоящую оболочку");
  assert.ok(!/shellCache: globalThis\.__earShellCache/.test(hub), "несуществующий __earShellCache больше не используется");
  assert.ok(/export const SHELL_CACHE = "ear-shell-v\d+-\d+";/.test(read("/public/js/offline.js")), "offline.js экспортирует оболочку");
});

/* ---------- Task 2: симметричная сетка Хаба ---------- */

test("v5.51 Task 2: hub.css — телефон 2 колонки, планшет и десктоп 4 колонки", () => {
  const css = read("/public/css/hub.css");
  assert.ok(/\.hub-grid \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/.test(css), "телефон должен давать строго 2 плитки в ряд");
  assert.ok(/@media \(min-width: 720px\) \{\s*\.hub-grid \{ grid-template-columns: repeat\(4, minmax\(0, 1fr\)\);/.test(css), "с 720px должно быть строго 4 плитки в ряд");
  assert.ok(!/auto-fill, minmax\(210px/.test(css), "auto-fill с 3 колонками давал плитку-сироту на 820px iPad");
  assert.ok(/@media \(min-width: 960px\)/.test(css), "v5.59: 4 columns on desktop from 960px");
  assert.ok(/@media \(min-width: 720px\) and \(max-width: 960px\) \{[^}]*\.hub-tile \{ padding: 12px 10px; min-height: 92px; \}/.test(css), "на 720–960px плитка должна быть аккуратной");
});

/* ---------- Task 3: локальный отбор глобальных историй ---------- */

test("v5.51 Task 3: rankGlobalNewsCandidates поднимает историю, написанную разными изданиями", () => {
  const now = Date.now();
  const fresh = hours => new Date(now - hours * 3600000).toISOString();
  const rows = [
    article("world", "Global chip shortage hits carmakers across Europe and Asia", "https://www.reuters.com/a1", fresh(2)),
    article("world", "Chip shortage hits carmakers across Europe as plants halt", "https://www.bbc.co.uk/a2", fresh(3)),
    article("world", "Chip shortage hits carmakers across Asia supply chain", "https://apnews.com/a3", fresh(4)),
    article("world", "Local bakery wins regional pastry prize", "https://example.com/a4", fresh(1))
  ];
  const ranked = rankGlobalNewsCandidates(rows, "world", 6);
  /* Три издания написали одну историю — остаётся один представитель кластера,
     и он выше свежей, но одиночной локальной новости. */
  assert.equal(ranked.length, 2, "история из трёх изданий склеивается в одну карточку");
  assert.match(ranked[0].title, /chip shortage/i, "кластерная история должна стоять первой");
  assert.equal(ranked[1].url, "https://example.com/a4", "одиночная локальная новость уходит вниз даже будучи свежее");
});

test("v5.51 Task 3: rankGlobalNewsCandidates дедуплицирует почти одинаковые заголовки и уважает limit", () => {
  const now = Date.now();
  const fresh = hours => new Date(now - hours * 3600000).toISOString();
  const rows = [
    article("ai", "OpenAI releases new reasoning model for developers", "https://techcrunch.com/1", fresh(1)),
    article("ai", "OpenAI releases new reasoning model for developers worldwide", "https://theverge.com/2", fresh(2)),
    article("ai", "Anthropic publishes interpretability research on features", "https://wired.com/3", fresh(3)),
    article("ai", "European regulators open probe into model transparency", "https://arstechnica.com/4", fresh(4)),
    article("ai", "Small startup launches note taking app for students", "https://example.org/5", fresh(5))
  ];
  const ranked = rankGlobalNewsCandidates(rows, "ai", 6);
  assert.ok(ranked.length <= 5, "дубликат заголовка не должен занимать отдельную позицию");
  const titles = ranked.map(item => item.title);
  const duplicates = titles.filter(title => title.startsWith("OpenAI releases new reasoning model"));
  assert.equal(duplicates.length, 1, "почти одинаковые заголовки должны склеиться");
  assert.equal(rankGlobalNewsCandidates(rows, "ai", 2).length, 2, "limit должен соблюдаться");
  assert.equal(rankGlobalNewsCandidates(rows, "ai", 1).length, 1);
  assert.deepEqual(rankGlobalNewsCandidates([], "ai", 5), [], "пустой вход — пустой выход");
});

test("v5.51 Task 3: значимые слова заголовка отбрасывают короткие слова и стоп-слова", () => {
  const words = newsSignificantKeywords("The war in Ukraine and the future of energy markets");
  assert.ok(words.includes("ukraine"), "значимое слово должно остаться");
  assert.ok(words.includes("energy"));
  assert.ok(!words.includes("the"), "стоп-слово не должно попадать в ключевые слова");
  assert.ok(!words.includes("war"), "слишком короткое слово отбрасывается");
  assert.ok(!words.includes("in"), "предлог отбрасывается");
  for (const word of words) assert.ok(word.length >= 4, "все ключевые слова длиной от 4 символов");
});

/* ---------- Task 3: фоновый конвейер ---------- */

test("v5.51 Task 3: сбор переживает unmount и отменяется только «Стоп» и pagehide", () => {
  const src = read("/public/js/modules/news.js");
  const start = src.indexOf("export function unmount() {");
  assert.ok(start > 0, "unmount не найден");
  const body = src.slice(start, start + 1200);
  assert.ok(body.includes("mounted.jobDetach"), "unmount должен только отцеплять вид");
  assert.ok(!/newsJob\.controller\?\.abort\(\)/.test(body), "unmount не должен отменять фоновый сбор");
  assert.ok(!/stopNewsJob\(\)/.test(body), "unmount не должен останавливать задание");
  assert.ok(src.includes("export function stopNewsJob()"), "явная остановка должна существовать");
  const stopBlock = src.slice(src.indexOf("export function stopNewsJob()"), src.indexOf("export function stopNewsJob()") + 260);
  assert.ok(stopBlock.includes("newsJob.controller?.abort()"), "«Стоп» гасит контроллер задания");
  assert.ok(src.includes('globalThis.addEventListener?.("pagehide"'), "pagehide должен уметь останавливать сбор");
  assert.ok(src.includes("if (newsJob.running) stopNewsJob();"), "pagehide останавливает только живое задание");
  /* Повторный вход на экран не запускает дубль. */
  assert.ok(src.includes("if (newsJob.running) { syncJobView(newsJobStatus()); paint(); return; }"), "повторный запуск не должен дублировать сбор");
  assert.ok(src.includes("subscribeNewsJob("), "вид должен подписываться на фоновое задание");
  assert.ok(src.includes("Собираю: ${progress.loaded} из ${progress.total}"), "статус должен показывать живой прогресс");
});

test("v5.51 Task 3: жёсткие дедлайны, батчи по 2 сферы и сильные модели с thinking fast", () => {
  assert.ok(NEWS_JOB_BATCH_DEADLINE_MS <= 32000, "дедлайн пачки не больше 32 с");
  assert.ok(NEWS_JOB_BATCH_DEADLINE_MS >= 20000 && NEWS_JOB_BATCH_DEADLINE_MS <= 60000);
  assert.ok(NEWS_JOB_ATTEMPT_TIMEOUT_MS <= 16000, "попытка не больше 16 с");
  assert.ok(NEWS_JOB_ATTEMPT_TIMEOUT_MS >= 10000 && NEWS_JOB_ATTEMPT_TIMEOUT_MS <= 25000);
  assert.ok(NEWS_JOB_CURATION_BATCH >= 1 && NEWS_JOB_CURATION_BATCH <= 5, "???????? ?????? ????? ????");
  assert.ok(NEWS_JOB_CONCURRENCY >= 2 && NEWS_JOB_CONCURRENCY <= 6, "???????????? ????? ????????");
  assert.ok(NEWS_JOB_TRANSLATE_TIMEOUT_MS <= 16000);
  for (const model of ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3-flash-preview", "openai/gpt-oss-120b", "command-a-plus-05-2026", "command-a-03-2025"]) {
    assert.ok(NEWS_JOB_CURATION_MODELS.includes(model), "сильная модель должна остаться в конвейере: " + model);
  }
  const src = read("/public/js/modules/news.js");
  assert.ok(src.includes('thinking: "fast"'), "Gemini Flash должен получать fast-thinking (thinkingBudget 0)");
  assert.ok(src.includes("setTimeout(() => child.abort(), NEWS_JOB_BATCH_DEADLINE_MS)"), "у пачки должен быть жёсткий таймер");
  assert.ok(src.includes("signal?.addEventListener?.(\"abort\", relay"), "отмена задания должна доходить до пачки");
  assert.match(NEWS_JOB_CURATION_SYSTEM, /самое значимое/);
  assert.match(NEWS_JOB_CURATION_SYSTEM, /свежее/);
});

test("v5.51 Task 3: любая английская карточка уходит в обязательный перевод", () => {
  const src = read("/public/js/modules/news.js");
  assert.ok(src.includes("async function newsJobTranslateCards"), "нужен отдельный проход перевода");
  assert.ok(src.includes('profile: "news_translate"'), "перевод идёт быстрым переводческим профилем");
  assert.ok(src.includes("isMostlyRussian(card.title)"), "английский заголовок должен распознаваться");
  assert.ok(src.includes("isCleanRussianCard(card)"), "нечистая русская карточка тоже переводится");
  assert.ok(/newsJobTranslateCards\(cards, ai, signal\)/.test(src), "проход перевода должен вызываться в конце сбора");
  assert.ok(src.includes("if (translated) newsJobPersist(cards, ids);"), "переведённые карточки пересохраняются");
  const aiSrc = read("/public/js/ai_tutor.js");
  assert.ok(aiSrc.includes("NEWS_JSON_ATTEMPT_TIMEOUT_MS = 16000"), "потолок попытки news_json — 16 с");
  assert.ok(/kind === "news_json" \? newsJsonCap : NEWS_ATTEMPT_TIMEOUT_MS/.test(aiSrc), "news_json получает отдельный потолок");
  assert.match(aiSrc, /newsThinking\s*=/, "все новостные профили идут без скрытых thinking-токенов");
});

test("v5.51 Task 3: конвейер сохраняет карточки сразу и не стартует дубль", () => {
  assert.equal(isNewsJobRunning(), false);
  const status = newsJobStatus();
  assert.equal(status.running, false);
  assert.equal(typeof status.done, "number");
  let seen = 0;
  const off = subscribeNewsJob(() => { seen += 1; });
  assert.equal(typeof off, "function");
  off();
  /* Второй запуск при живом задании не создаёт новый контроллер. */
  const src = read("/public/js/modules/news.js");
  assert.ok(src.includes("if (newsJob.running) return newsJobStatus();"), "живое задание не перезапускается");
  assert.ok(src.includes("newsJobPersist(got, ids)"), "карточки пачки сохраняются сразу");
  assert.equal(typeof startNewsJob, "function");
  assert.equal(newsJob.mode, "refresh");
});

/* ---------- Task 4: версии, оболочка, безопасность ---------- */

test("v5.51 Task 4: SHELL_PATHS — 119 одинаковых путей, library.json последним", () => {
  const sw = shellPaths(read("/public/sw.js"));
  const offline = shellPaths(read("/public/js/offline.js"));
  assert.equal(sw.length, 119);
  assert.deepEqual(sw, offline);
  assert.equal(sw[sw.length - 1], "./data/library.json");
});

test("v5.51 Task 4: версия и оболочка синхронны во всех точках", () => {
  const version = /APP_VERSION = "([^"]+)"/.exec(read("/public/js/profile.js"))[1];
  const shell = /SHELL_CACHE = "([^"]+)"/.exec(read("/public/sw.js"))[1];
  /* v5.51 ввёл саму синхронность; конкретные номера читаются из кода. */
  assert.ok(/^5\.\d+$/.test(version), "версия в формате 5.x");
  assert.ok(/^ear-shell-v\d+-\d+$/.test(shell), "оболочка в формате ear-shell-vN-N");
  assert.ok(read("/public/js/offline.js").includes(`APP_RELEASE = "${version}"`));
  assert.ok(read("/public/js/offline.js").includes(`SHELL_CACHE = "${shell}"`));
  assert.ok(read("/public/js/backup_usb.js").includes(`APP_VERSION = "${version}"`));
  assert.ok(read("/public/js/hub.js").includes(`MONOLITH v${version}`));
  assert.ok(read("/public/js/guide.js").includes(`Что нового в v${version}`));
  assert.ok(read("/CURRENT_SPEC.md").startsWith(`# CURRENT_SPEC — earApp v${version}`));
  assert.ok(read("/CURRENT_SPEC.md").includes(`SHELL_CACHE=${shell}`));
  assert.ok(read("/CURRENT_SPEC.md").includes("(119 путей)"));
  assert.ok(read("/CURRENT_SPEC.md").includes(`APP_RELEASE=${version}`));
  assert.ok(read("/README.md").includes(`## MONOLITH v${version}`));
  assert.ok(read("/.github/workflows/pages.yml").includes(shell));
});

test("v5.51 Task 4: Zero-XSS и отсутствие lookbehind в изменённых файлах", () => {
  const files = [
    "/public/js/cloud_sync.js",
    "/public/js/hub.js",
    "/public/js/ai_tutor.js",
    "/public/js/modules/news.js",
    "/public/js/offline.js",
    "/public/sw.js"
  ];
  for (const file of files) {
    const source = read(file).replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|\s)\/\/[^\n]*/g, " ");
    assert.ok(!BANNED.test(source), file + ": найден небезопасный API");
    assert.ok(!/\(\?<[=!]/.test(source), file + ": найден lookbehind");
  }
});

test("v5.51 Task 4: CSS сбалансирован, без system-ui и голого accent у кнопок", () => {
  const files = [];
  const walk = dir => {
    for (const entry of readdirSync(`${ROOT}public/${dir}`, { withFileTypes: true })) {
      const rel = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(rel);
      else if (entry.name.endsWith(".css")) files.push("/public/" + rel);
    }
  };
  walk("css");
  assert.ok(files.length > 0);
  for (const file of files) {
    const css = read(file);
    assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, file + ": несбалансированные скобки");
    assert.ok(!css.includes("system-ui"), file + ": raw system-ui");
    for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = match[1].trim();
      if (!/button|btn|tab|-tab|chip|pill/i.test(selector)) continue;
      assert.ok(!/background(?:-color)?\s*:\s*var\(--accent\)\s*;/i.test(match[2]), `${file}: голый accent в ${selector.slice(0, 60)}`);
    }
  }
});
