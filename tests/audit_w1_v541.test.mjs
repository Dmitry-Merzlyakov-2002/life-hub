/* v5.41 «360° Audit Wave 1»: модульные проверки чистым node:test + node:assert/strict.
   Никаких зависимостей и DOM: поведение — на чистых функциях, остальное — контракт по исходникам. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8");
const load = rel => import(new URL("../" + rel, import.meta.url).href);

const quick = await load("public/js/quick_capture.js");
const merge = await load("public/js/sync_merge.js");
const timeMod = await load("public/js/time.js");
const icons = await load("public/js/ui_icons.js");
const cloud = await load("public/js/cloud_sync.js");

const hubSrc = read("public/js/hub.js");
const appSrc = read("public/js/app.js");
const quickSrc = read("public/js/quick_capture.js");
const mergeSrc = read("public/js/sync_merge.js");
const cloudSrc = read("public/js/cloud_sync.js");
const backupSrc = read("public/js/backup_usb.js");
const vaultSrc = read("public/js/vault_files.js");
const offlineSrc = read("public/js/offline.js");
const swSrc = read("public/sw.js");
const screensSrc = read("scripts/screens.mjs");
const pagesSrc = read(".github/workflows/pages.yml");
const timeSrc = read("public/js/time.js");
const selectSrc = read("public/js/ui_select.js");
const settingsSrc = read("public/js/module_settings.js");
const zipSrc = read("public/js/zip.js");
const iconsSrc = read("public/js/ui_icons.js");
const specSrc = read("CURRENT_SPEC.md");
const htmlSrc = read("public/index.html");

/* Зафиксированный «сегодня» для детерминированных дат. */
const NOW = new Date(2026, 11, 23, 9, 0, 0);
const todayKey = "2026-12-23";
const dayAfter = n => timeMod.addLocalDays(todayKey, n);

/* ---------------- TASK 3: Quick Capture ---------------- */

test("quick capture: «завтра в 10 врач» — задача, а не расход", () => {
  const out = quick.parseQuickInput("завтра в 10 врач", { now: NOW });
  assert.equal(out.mode, "task");
  assert.equal(out.task.time, "10:00");
  assert.equal(out.task.date, dayAfter(1));
  assert.equal(out.expense.hasAmount, false);
});

test("quick capture: «завтра в 14 врач» не превращается в сумму 14", () => {
  const out = quick.parseQuickInput("завтра в 14 врач", { now: NOW });
  assert.equal(out.mode, "task");
  assert.equal(out.task.time, "14:00");
  assert.equal(out.expense.amount, 0);
});

test("quick capture: «в 5 к врачу» — предлог, а не тысячное сокращение", () => {
  const out = quick.parseQuickInput("в 5 к врачу", { now: NOW });
  assert.equal(out.mode, "task");
  assert.equal(out.task.time, "05:00");
  assert.equal(out.expense.amount, 0);
});

test("quick capture: тысячное сокращение работает только вплотную к числу", () => {
  assert.equal(quick.normalizeSpokenNumbers("5к кофе"), "5000 кофе");
  assert.equal(quick.normalizeSpokenNumbers("кофе 5 к"), "кофе 5 к");
  assert.equal(quick.normalizeSpokenNumbers("12k такси"), "12000 такси");
});

test("quick capture: «5к кофе» — расход на 5000", () => {
  const out = quick.parseQuickInput("5к кофе", { now: NOW });
  assert.equal(out.mode, "expense");
  assert.equal(out.expense.amount, 5000);
  assert.equal(out.expense.hasAmount, true);
});

test("quick capture: числительные словами распознаются до маркеров даты", () => {
  const out = quick.parseQuickInput("через два дня оплатить счёт", { now: NOW });
  assert.equal(out.mode, "task");
  assert.equal(out.task.date, dayAfter(2));
  const time = quick.parseQuickInput("завтра в пять вечера врач", { now: NOW });
  assert.equal(time.mode, "task");
  assert.equal(time.task.time, "17:00");
});

test("quick capture: даты-чипы дедуплицируются через Set", () => {
  assert.ok(quickSrc.includes("[...new Set([today, tomorrow, plus2, task.date])]"), "нет дедупликации чипов даты");
});

test("quick capture: ручная валюта и черновик суммы сохраняются", () => {
  assert.ok(quickSrc.includes('"hub-quick-currency"'), "нет чипа ручной валюты");
  assert.ok(quickSrc.includes("state.amountDraft"), "нет черновика суммы");
});

test("quick capture: никаких lookbehind-регулярок (Safari < 16.4)", () => {
  for (const [name, src] of [["quick_capture.js", quickSrc], ["app.js", appSrc]]) {
    assert.equal(src.includes("(?<"), false, name + " всё ещё содержит lookbehind");
  }
});

test("quick capture: hasExplicitExpenseSignal удалён", () => {
  assert.equal(quickSrc.includes("hasExplicitExpenseSignal"), false);
});

/* ---------------- TASK 4: sync_merge ---------------- */

test("sync_merge: timeOf понимает ISO-дату и она новее старой", () => {
  const local = [{ id: "a", title: "старое", updatedAt: "2026-12-20" }];
  const remote = [{ id: "a", title: "новое", updatedAt: "2026-12-22" }];
  const out = merge.mergeById(local, remote, { section: "planner", now: NOW.getTime() });
  assert.equal(out.length, 1);
  assert.equal(out[0].title, "новое");
});

test("sync_merge: числовые метки времени сравниваются как раньше", () => {
  const local = [{ id: "b", title: "локальное", updatedAt: 2000 }];
  const remote = [{ id: "b", title: "облачное", updatedAt: 1000 }];
  const out = merge.mergeById(local, remote, { section: "planner", now: 3000 });
  assert.equal(out[0].title, "локальное");
});

test("sync_merge: мусорные метки не ломают слияние", () => {
  const out = merge.mergeById(
    [{ id: "c", title: "локальное", updatedAt: "не дата" }],
    [{ id: "c", title: "облачное", updatedAt: null }],
    { section: "planner", now: 5 }
  );
  assert.equal(out.length, 1);
  assert.equal(out[0].id, "c");
  assert.equal(mergeSrc.includes("ISO_DAY_RE"), true);
  assert.equal(mergeSrc.includes("TIME_CANDIDATE_KEYS"), true);
});

test("sync_merge: HUB_PREFS_FIELDS знает про фокус и атмосферу", () => {
  for (const field of ["focusLog", "focusAutoplay", "ambientFavs"]) {
    assert.ok(mergeSrc.includes('"' + field + '"'), "нет поля " + field);
  }
});

test("sync_merge: надгробия переживают слияние и не воскрешают элемент", () => {
  assert.ok(mergeSrc.includes("deletedAtById"), "нет карты надгробий");
  assert.ok(mergeSrc.includes("keptTombstones"), "надгробия не сохраняются");
  const now = NOW.getTime();
  const pruned = merge.pruneTombstones({
    keep: { id: "keep", deletedAt: now - 1000 },
    drop: { id: "drop", deletedAt: now - merge.TOMBSTONE_TTL_MS - 1000 }
  }, now);
  assert.ok(pruned.keep, "свежее надгробие удалено");
  assert.equal(pruned.drop, undefined, "старое надгробие не вычищено");
});

function memoryStorage(entries = {}) {
  const map = new Map(Object.entries(entries));
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: key => { map.delete(key); },
    key: index => Array.from(map.keys())[index] ?? null,
    get length() { return map.size; },
    has: key => map.has(key)
  };
}

test("sync_merge: clearSyncedLocalData чистит синхронизируемое и щадит приватное", async () => {
  const storage = memoryStorage({
    hub_notes_v1: "n",
    hub_notes_secret_v1: "s",
    hub_cloud_owner_uid_v1: "u",
    "perelman.math.progress": "p"
  });
  const result = await merge.clearSyncedLocalData({ storage });
  assert.deepEqual(result, { cleared: true, includePrivate: false });
  assert.equal(storage.has("hub_notes_v1"), false);
  assert.equal(storage.has("perelman.math.progress"), false);
  assert.equal(storage.has("hub_notes_secret_v1"), true);
  assert.equal(storage.has("hub_cloud_owner_uid_v1"), true);
});

test("sync_merge: clearSyncedLocalData с includePrivate снимает и приватный хвост", async () => {
  const storage = memoryStorage({ hub_notes_secret_v1: "s", ear_ai_keys_v1: "k", hub_vault_expiry_snooze_v1: "x" });
  await merge.clearSyncedLocalData({ storage, includePrivate: true });
  assert.equal(storage.has("hub_notes_secret_v1"), false);
  assert.equal(storage.has("ear_ai_keys_v1"), false);
  assert.equal(storage.has("hub_vault_expiry_snooze_v1"), false);
});

test("sync_merge: приватные БД удаляются только вместе с приватными ключами", () => {
  assert.ok(mergeSrc.includes('if (includePrivate) databases.push("hub_vault_db", "hub_cards_db"'));
  assert.ok(mergeSrc.includes("ear_pwa_db"));
});

/* ---------------- TASK 5: время, иконки, офлайн, SW ---------------- */

test("time: полночный таймер перевзводится при возврате на вкладку", () => {
  assert.ok(/const onVisible = \(\) => \{[\s\S]*?checkNow\(\);\s*arm\(\);/.test(timeSrc), "onVisible не перевзводит таймер");
  assert.ok(/const onFocus = \(\) => \{[\s\S]*?if \(lastDay !== before\) arm\(\);/.test(timeSrc), "onFocus не перевзводит после смены дня");
});

test("time: watcher сообщает о смене суток и остаётся взведённым", () => {
  let currentDay = todayKey;
  const fired = [];
  const events = [];
  let scheduled = 0;
  let tick = null;
  const watcher = timeMod.createDayChangeWatcher({
    getToday: () => currentDay,
    nowFn: () => NOW,
    onDayChange: detail => fired.push(detail),
    doc: { visibilityState: "visible", addEventListener() {}, removeEventListener() {} },
    win: { addEventListener() {}, removeEventListener() {}, dispatchEvent: event => events.push(event) },
    setTimer: fn => { scheduled += 1; tick = fn; return scheduled; },
    clearTimer: () => {}
  });
  watcher.start();
  assert.equal(scheduled, 1);
  currentDay = "2026-12-24";
  tick();
  assert.deepEqual(fired, [{ prevDay: todayKey, today: "2026-12-24" }]);
  assert.equal(events.length, 1);
  assert.equal(events[0].type, timeMod.DAY_CHANGE_EVENT);
  assert.equal(scheduled, 2, "таймер не перевзведён после срабатывания");
  watcher.stop();
});

test("time: до полуночи остаётся ожидаемое время", () => {
  const ms = timeMod.msUntilNextMidnight(new Date(2026, 11, 23, 23, 59, 0, 0), 1000);
  assert.equal(ms, 61000);
});

test("ui_icons: settings и chest живут только в общих фигурах", () => {
  assert.equal(Object.hasOwn(icons.UI_ICON_PATHS, "settings"), false);
  assert.equal(Object.hasOwn(icons.UI_ICON_PATHS, "chest"), false);
  assert.ok(icons.UI_SHARED_SHAPES.settings, "нет общей фигуры settings");
  assert.ok(icons.UI_SHARED_SHAPES.chest, "нет общей фигуры chest");
  assert.equal(icons.hasUiIcon("settings"), true);
  assert.equal(icons.hasUiIcon("chest"), true);
  assert.equal(icons.hasUiIcon("home"), true);
  assert.equal(icons.hasUiIcon("definitely-not-icon"), false);
  assert.ok(icons.UI_ICON_NAMES.includes("settings"));
  assert.ok(icons.UI_ICON_NAMES.includes("chest"));
  assert.ok(icons.uiIconShapes("chest").length > 0);
  assert.equal(icons.uiIconStrokeWidth("chest"), "1.7");
});

test("ui_select: closeAnySelect экспортирован и есть сброс по resize/observer", () => {
  assert.ok(/export function closeAnySelect\(/.test(selectSrc));
  assert.ok(selectSrc.includes("bindResizeClose"));
  assert.ok(selectSrc.includes("unbindResizeClose"));
  assert.ok(selectSrc.includes('attributeFilter: ["hidden", "aria-hidden", "disabled"]'));
});

test("offline: обновление подтверждается диалогом, а не блокирующим confirm", () => {
  assert.ok(offlineSrc.includes('dlg.id = "offline-update-dialog"') || offlineSrc.includes('id="offline-update-dialog"'));
  assert.ok(offlineSrc.includes("Promise.allSettled"));
  assert.ok(offlineSrc.includes("pack-cache-stats"));
  assert.ok(offlineSrc.includes("started: true"));
  assert.ok(offlineSrc.includes("started: false"));
  assert.equal(offlineSrc.includes("cache.addAll"), false, "осталcя cache.addAll");
  assert.ok(/пак-cache-stats|pack-cache-stats/.test(offlineSrc));
});

test("offline: forceRefresh не считает успехом отвергнутые загрузки", () => {
  assert.ok(offlineSrc.includes("criticalPaths"));
  assert.ok(offlineSrc.includes("Promise.allSettled(pairs.map"));
});

test("sw: Range-промах догружает полный файл в кэш через waitUntil", () => {
  assert.ok(/function rangeCacheTarget\(/.test(swSrc));
  assert.ok(/async function warmRangeCache\(/.test(swSrc));
  assert.ok(/event\.waitUntil\(warmRangeCache\(/.test(swSrc));
  assert.ok(/fetch\([^,]+,\s*\{\s*cache:\s*"no-store"\s*\}\)/.test(swSrc));
});

test("sw: SHELL_PATHS не тронут — 119 путей и library.json последним", () => {
  const body = swSrc.slice(swSrc.indexOf("const SHELL_PATHS"), swSrc.indexOf("];", swSrc.indexOf("const SHELL_PATHS")) + 2);
  const paths = [...body.matchAll(/"([^"]+)"/g)].map(match => match[1]);
  assert.equal(paths.length, 119);
  assert.equal(paths[paths.length - 1], "./data/library.json");
  assert.equal(paths[0], "./");
});

/* ---------------- TASK 1/2: hub.js, app.js ---------------- */

test("hub: восстановление и удаление корзины работают по trashId", () => {
  const calls = hubSrc.match(/removeTrashItem\([^)]*\)/g) || [];
  assert.equal(calls.length, 2, "ожидались ровно два вызова removeTrashItem");
  for (const call of calls) assert.ok(call.includes("item.trashId"), "вызов не по trashId: " + call);
  assert.equal(hubSrc.includes("removeTrashItem(item.id)"), false);
});

test("hub: удаление из корзины требует второго подтверждения", () => {
  assert.ok(hubSrc.includes("dataset.confirm"));
  assert.ok(hubSrc.includes("Точно?"));
  assert.ok(hubSrc.includes('"hub-trash-dialog"'));
});

test("hub: openHub делегирует closeModule при открытом модуле", () => {
  assert.ok(hubSrc.includes("if (state.moduleId) { void closeModule(); return; }"));
});

test("hub: гонки монтирования закрыты номером открытия", () => {
  assert.ok(/const seq = \+\+mountSeq;/.test(hubSrc));
  assert.ok(/if \(seq !== mountSeq\) return;/.test(hubSrc));
});

test("hub: читалка открывается вне Hub-хоста", () => {
  assert.ok(hubSrc.includes('if (module.kind === "reader")'));
  assert.ok(/enterModuleLifecycle\(module\.id\);\s*closeHub\(\);/.test(hubSrc));
});

test("hub: модалки закрываются по фону и имеют явные id", () => {
  assert.ok(/function bindBackdropClose\(dialog\)/.test(hubSrc));
  const ids = ["hub-trash-dialog", "hub-signout-dialog", "hub-account-conflict-dialog", "hub-diag-dialog", "hub-import-preview-dialog"];
  for (const id of ids) assert.ok(hubSrc.includes('"' + id + '"'), "нет id " + id);
  const binds = hubSrc.match(/bindBackdropClose\(dialog\)/g) || [];
  assert.ok(binds.length >= 5, "мало привязок закрытия по фону: " + binds.length);
});

test("hub: поповер синхронизации закрывается и участвует в истории", () => {
  assert.ok(hubSrc.includes('"hub-sync-popover"'));
  assert.ok(hubSrc.includes("closeSyncPopover"));
  assert.ok(appSrc.includes('"hub-sync-popover"'));
});

test("hub: остановка голоса и уничтожение Quick Capture при закрытии", () => {
  assert.ok(hubSrc.includes("quickApi?.stopVoice?.()"));
  assert.ok(hubSrc.includes("quickApi?.destroy?.()"));
});

test("hub: CI-запреты соблюдены — нет «soon» и статических импортов modules", () => {
  assert.equal(hubSrc.includes("soon"), false, "hub.js содержит запрещённую подстроку soon");
  assert.equal(/from "\.\/modules\//.test(hubSrc), false, "hub.js статически импортирует modules");
  assert.equal(hubSrc.includes('"5.9"'), false);
  assert.equal(appSrc.includes('"5.9"'), false);
  assert.equal(hubSrc.includes("Блоке 4"), false);
  assert.equal(appSrc.includes("Блоке 4"), false);
});

test("hub: бейдж Сейфа имеет одного владельца через ear:badgehint", () => {
  assert.ok(hubSrc.includes("ear:badgehint"));
  assert.ok(appSrc.includes("ear:badgehint"));
});

test("app: холодный старт уважает уже обработанный deep link", () => {
  assert.ok(appSrc.includes("const launchHandled = Boolean(hubApi?.moduleId) || Boolean(hubApi?.isOpen?.());"));
});

test("app: слои истории включают ui-select и авто-id диалогов", () => {
  assert.ok(appSrc.includes('"ui-select"'));
  assert.ok(appSrc.includes("autoDlgSeq"));
  assert.ok(appSrc.includes('"ear-dlg-"'));
  assert.ok(appSrc.includes("closeAnySelect()"));
});

test("app: offline API проброшен наружу", () => {
  assert.ok(appSrc.includes("get offline() { return offlineApi; }"));
});

/* ---------------- TASK 2/4: настройки, инспектор, бэкап ---------------- */

test("module_settings: шрифт интерфейса и русские aria-label", () => {
  assert.ok(settingsSrc.includes("root.dataset.uiFont"));
  assert.ok(settingsSrc.includes("Настройки · "));
  assert.ok(settingsSrc.includes("MODULE_TITLES_RU"));
});

test("inspector: Escape закрывает закреплённый инспектор", () => {
  const inspectorSrc = read("public/js/inspector.js");
  assert.ok(inspectorSrc.includes("bindDockedEscape"));
  assert.ok(inspectorSrc.includes("unbindDockedEscape"));
});

test("cloud_sync: слияние заменено полной записью, метка синхронизации ставится", () => {
  assert.equal(cloudSrc.includes("merge: true"), false, "осталcя merge: true");
  assert.ok(cloudSrc.includes(".set(preflight.payload)"));
  assert.ok(cloudSrc.includes('"hub_last_cloud_sync_ts"'));
  assert.ok(cloudSrc.includes('"account-mismatch"'));
  assert.ok(cloudSrc.includes("● Другой аккаунт"));
});

test("cloud_sync: приватные хранилища остаются в FORBIDDEN_KEYS", () => {
  const required = [
    "hub_vault_docs_v1", "hub_vault_cards_v1", "hub_vault_db", "hub_cards_db",
    "hub_notes_secret_v1", "ear_ai_keys_v1", "hub_vault_expiry_hints_v1",
    "hub_vault_expiry_snooze_v1", "hub_vault_notif_date_v1", "hub_trash_bin_v1",
    "hub_storage_persist_v1"
  ];
  for (const key of required) assert.ok(cloud.FORBIDDEN_KEYS.includes(key), "нет запрета на " + key);
});

test("cloud_sync: статус другого аккаунта показывается как ошибка", () => {
  const status = cloud.unifiedSyncStatus({ signed: true, mismatch: true });
  assert.equal(status.state, "error");
  assert.equal(status.text, "● Другой аккаунт");
  assert.equal(cloud.unifiedSyncStatus({ signed: false, mismatch: true }).state, "local");
  assert.equal(cloud.unifiedSyncStatus({ signed: true }).state, "saved");
});

test("backup_usb: цитата дня, флаги Пульса и картинки карт попадают в бэкап", () => {
  assert.ok(backupSrc.includes('readJsonLS("hub_daily_quote_pref", "daily")'));
  for (const flag of ["pulseOpen", "pulseMoney", "pulseMode", "pulseMath"]) {
    assert.ok(backupSrc.includes(flag), "нет флага " + flag);
  }
  assert.ok(backupSrc.includes("exportCardImagesForBackup"));
  assert.ok(backupSrc.includes("card_images/"));
});

test("vault_files: экспорт/импорт картинок и устойчивость IndexedDB", () => {
  assert.ok(/export async function exportCardImagesForBackup|export function exportCardImagesForBackup/.test(vaultSrc));
  assert.ok(vaultSrc.includes("importCardImagesFromBackup"));
  assert.ok(vaultSrc.includes("dbPromise = null"));
  assert.ok(vaultSrc.includes("onblocked"));
});

test("hub: восстановление архива возвращает префы и картинки карт", () => {
  assert.ok(hubSrc.includes("importCardImagesFromBackup"));
  for (const field of ["ambientFavs", "focusLog", "focusAutoplay", "habitsDateMode"]) {
    assert.ok(hubSrc.includes(field), "нет восстановления " + field);
  }
});

test("hub: диагностика честная и асинхронная", () => {
  assert.ok(hubSrc.includes("countAiKeyValues"));
  assert.ok(hubSrc.includes("async function hubDataDiagnosticsInput"));
  assert.ok(hubSrc.includes("formatStorageBytes"));
});

/* ---------------- TASK 5/6: гигиена, CI, документация ---------------- */

test("zip: подсказка про .m4b не противоречит формату ZIP", () => {
  assert.equal(zipSrc.includes("без .m4b"), false);
  assert.ok(zipSrc.includes("ZIP64"));
});

test("index.html: оглавление книги имеет aria-label", () => {
  assert.ok(htmlSrc.includes('id="bottom-sheet-toc" class="bottom-sheet" aria-label="Оглавление книги"'));
});

test("CURRENT_SPEC: секция кэшей описывает текущую оболочку", () => {
  assert.ok(specSrc.includes("ear-shell-v540-1"));
  assert.ok(specSrc.includes("119 путей"));
  assert.ok(specSrc.includes("0.70–1.25"));
});

test("pages.yml: Zero-XSS пропускает vendor", () => {
  assert.ok(pagesSrc.includes('if p.is_file() and "vendor" not in p.parts'));
});

test("screens.mjs: снимок Хаба закрывает модуль и сверяет хеши кадров", () => {
  assert.ok(screensSrc.includes("hub?.closeModule?.()"));
  assert.ok(screensSrc.includes('getElementById("hub-module-view")'));
  assert.ok(screensSrc.includes("sha256"));
  assert.ok(screensSrc.includes("md5"));
  assert.ok(screensSrc.includes("duplicateOf"));
});

test("Zero-XSS: ни одного небезопасного API в изменённых JS", () => {
  const files = [
    "public/js/app.js", "public/js/hub.js", "public/js/storage.js", "public/js/offline.js",
    "public/js/cloud_sync.js", "public/js/sync_merge.js", "public/js/backup_usb.js",
    "public/js/vault_files.js", "public/js/time.js", "public/js/quick_capture.js",
    "public/js/playback_controller.js", "public/js/module_settings.js", "public/js/ui_icons.js",
    "public/js/ui_select.js", "public/js/inspector.js", "public/js/zip.js"
  ];
  const banned = /\b(?:innerHTML|outerHTML|insertAdjacentHTML|eval|new\s+Function)\b|document\.write/;
  for (const file of files) {
    const src = read(file);
    assert.equal(banned.test(src), false, file + " содержит небезопасный API");
  }
  assert.equal(banned.test(swSrc), false, "public/sw.js содержит небезопасный API");
});

test("Версии оболочки синхронны между sw.js и offline.js", async () => {
  const fsp = await import("node:fs");
  const sw = fsp.readFileSync("public/sw.js", "utf8");
  const off = fsp.readFileSync("public/js/offline.js", "utf8");
  const m = sw.match(/ear-shell-v\d+-\d+/);
  assert.ok(m && off.includes(m[0]));
});;
