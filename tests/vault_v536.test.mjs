
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const readSource = path => readFileSync(new URL("../public/" + path, import.meta.url), "utf8");

function stripImports(source) {
  return source.replace(/^import[\s\S]*?from\s+["'][^"']+["'];\s*/gm, "");
}

async function loadPure(path, transform = source => source) {
  const source = transform(stripImports(readSource(path)));
  return import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
}

let vaultModule = null;
const loadVault = async () => {
  if (!vaultModule) {
    vaultModule = await loadPure("js/modules/vault.js", source =>
      "const normalizeFileMeta = value => value && typeof value === \"object\" ? value : null;\n" + source);
  }
  return vaultModule;
};

let plannerModule = null;
const loadPlanner = async () => {
  if (!plannerModule) {
    plannerModule = await loadPure("js/modules/planner.js", source => source
      .replace('export const PLANNER_ROADMAP_LS_KEY = ROADMAP_PLANNER_LS;', 'export const PLANNER_ROADMAP_LS_KEY = "hub_roadmap_v1";')
      .replace('export { setHabitCountForDate, setHabitDoneForDate };', ''));
  }
  return plannerModule;
};

test("v5.36 VAULT: пресеты напоминаний и нормализация документа", async () => {
  const vault = await loadVault();
  assert.deepEqual(vault.VAULT_REMIND_PRESETS, [7, 14, 30, 60, 90, 180]);
  assert.equal(Object.isFrozen(vault.VAULT_REMIND_PRESETS), true);

  const legacy = vault.normalizeDoc({ title: "Паспорт", expires: "2030-05-01" });
  assert.equal(legacy.remindMode, "days");
  assert.equal(legacy.remindDays, 30);
  assert.equal(legacy.remindDate, "");

  const custom = vault.normalizeDoc({ title: "Страховка", remindMode: "date", remindDate: "2029-02-03", remindDays: 999 });
  assert.equal(custom.remindMode, "date");
  assert.equal(custom.remindDate, "2029-02-03");
  assert.equal(custom.remindDays, 365);
  assert.equal(vault.normalizeDoc({ title: "X", remindMode: "off" }).remindMode, "off");
  assert.equal(vault.normalizeDoc({ title: "X", remindDate: "03.02.2029" }).remindDate, "");
});

test("v5.36 VAULT: дата напоминания и приватные подсказки без названий", async () => {
  const vault = await loadVault();
  assert.equal(vault.computeDocRemindDate({ expires: "2027-03-01", remindMode: "days", remindDays: 7 }), "2027-02-22");
  assert.equal(vault.computeDocRemindDate({ expires: "2027-03-01", remindMode: "date", remindDate: "2027-02-10" }), "2027-02-10");
  assert.equal(vault.computeDocRemindDate({ expires: "2027-03-01", remindMode: "off" }), "");
  assert.equal(vault.computeDocRemindDate({ remindMode: "date", remindDate: "2027-02-10" }), "2027-02-10");

  const hints = vault.buildVaultExpiryHints([
    { id: "d1", title: "Паспорт", number: "1234 567890", note: "секрет", expires: "2027-01-10", files: [{ id: "f1" }] },
    { id: "d2", title: "Без срока" },
    { id: "d3", title: "Дубль", expires: "2027-01-10" },
    { id: "d4", title: "Кривая дата", expires: "10.01.2027" }
  ]);
  assert.deepEqual(hints, [{ expires: "2027-01-10", count: 2 }]);
  assert.deepEqual(Object.keys(hints[0]), ["expires", "count"]);
  assert.equal(JSON.stringify(hints).includes("Паспорт"), false);
  assert.equal(JSON.stringify(hints).includes("1234"), false);
  assert.equal(JSON.stringify(hints).includes("секрет"), false);

  const custom = vault.buildVaultExpiryHints([
    { title: "Секрет", expires: "2027-03-01", remindMode: "days", remindDays: 7 },
    { title: "Выкл", expires: "2027-04-01", remindMode: "off" },
    { title: "Дата", expires: "2027-05-01", remindMode: "date", remindDate: "2027-04-15" }
  ]);
  assert.deepEqual(custom, [
    { expires: "2027-03-01", remindAt: "2027-02-22", count: 1 },
    { expires: "2027-05-01", remindAt: "2027-04-15", count: 1 }
  ]);
  assert.equal(JSON.stringify(custom).includes("Секрет"), false);
  assert.equal(JSON.stringify(custom).includes("Дата"), false);
});

test("v5.36 VAULT: локальное чтение подсказок остаётся приватным", async () => {
  const vault = await loadVault();
  const oldStorage = globalThis.localStorage;
  const data = new Map();
  globalThis.localStorage = {
    getItem: key => data.has(key) ? data.get(key) : null,
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: key => data.delete(key)
  };
  try {
    assert.equal(vault.writeVaultExpiryHints([{ title: "Секрет", expires: "2027-01-10" }]), true);
    assert.deepEqual(vault.readVaultExpiryHints(), [{ expires: "2027-01-10" }]);
    data.set(vault.VAULT_EXPIRY_LS, JSON.stringify([{ expires: "2027-01-10", remindAt: "2026-12-11", title: "Не сохранять" }]));
    assert.deepEqual(vault.readVaultExpiryHints(), [{ expires: "2027-01-10", remindAt: "2026-12-11" }]);
  } finally {
    globalThis.localStorage = oldStorage;
  }
});

test("v5.36 VAULT/PLANNER: свои remindAt и старая совместимость ECO-04", async () => {
  const vault = await loadVault();
  const planner = await loadPlanner();
  const legacy = [{ expires: "2027-01-10" }];
  for (const day of ["2026-12-10", "2026-12-11", "2026-12-20", "2026-06-01", "2027-01-09", "2027-01-11"]) {
    assert.equal(vault.hasVaultExpirySoon(legacy, day), planner.plannerVaultExpiryDue(legacy, day), day);
  }
  assert.equal(vault.hasVaultExpirySoon(legacy, "2026-12-10"), false);
  assert.equal(vault.hasVaultExpirySoon(legacy, "2026-12-11"), true);

  const custom = [{ expires: "2027-06-01", remindAt: "2026-12-01" }];
  assert.equal(vault.hasVaultExpirySoon(custom, "2026-12-23"), true);
  assert.equal(planner.plannerVaultExpiryDue(custom, "2026-12-23"), true);
  const later = [{ expires: "2027-06-01", remindAt: "2027-05-01" }];
  assert.equal(vault.hasVaultExpirySoon(later, "2026-12-23"), false);
  assert.equal(planner.plannerVaultExpiryDue(later, "2026-12-23"), false);

  const evaluated = vault.evaluateVaultExpiryHints([
    { expires: "2026-12-20" },
    { expires: "2027-06-01", remindAt: "2027-05-01" },
    { expires: "2026-12-23", remindAt: "2026-12-01" }
  ], "2026-12-23");
  assert.equal(evaluated.dueCount, 2);
  assert.equal(evaluated.expiredCount, 1);
  assert.equal(evaluated.soonestDays, -3);
});

test("v5.36 VAULT: .ics не раскрывает документ", async () => {
  const vault = await loadVault();
  const ics = vault.buildDocReminderIcs({
    title: "Паспорт", number: "1234 567890", note: "очень секретно",
    expires: "2027-01-10", remindMode: "days", remindDays: 30
  });
  assert.ok(ics.includes("BEGIN:VCALENDAR\r\n"));
  assert.ok(ics.includes("BEGIN:VEVENT\r\n"));
  assert.ok(ics.includes("BEGIN:VALARM\r\n"));
  assert.ok(ics.includes("SUMMARY:Сейф MONOLITH — проверить срок документа\r\n"));
  assert.ok(ics.includes("DTSTART;VALUE=DATE:20261211\r\n"));
  assert.ok(ics.includes("TRIGGER:PT9H\r\n"));
  assert.ok(ics.includes("DESCRIPTION:Срок действия до: 2027-01-10\r\n"));
  for (const secret of ["Паспорт", "1234", "очень секретно"]) assert.equal(ics.includes(secret), false, secret);
  assert.equal(vault.buildDocReminderIcs({ title: "X", expires: "2027-01-10", remindMode: "off" }), "");
});

test("v5.36 VAULT: wake lock кассы захватывается, отпускается и сообщает состояние", async () => {
  const vault = await loadVault();
  let requests = 0;
  let releases = 0;
  const listeners = new Map();
  const lock = {
    release: async () => { releases += 1; },
    addEventListener: (type, fn) => listeners.set(type, fn)
  };
  const nav = { wakeLock: { request: async kind => { requests += 1; assert.equal(kind, "screen"); return lock; } } };
  const wake = vault.createCashierWakeLock(nav);
  const seen = [];
  const unsubscribe = wake.subscribe(active => seen.push(active));
  assert.equal(wake.isActive(), false);
  assert.equal(await wake.acquire(), true);
  assert.equal(wake.isActive(), true);
  assert.equal(await wake.acquire(), true);
  assert.equal(requests, 1);
  assert.equal(seen.at(-1), true);
  await wake.release();
  assert.equal(releases, 1);
  assert.equal(wake.isActive(), false);
  assert.equal(seen.at(-1), false);
  unsubscribe();
  const unsupported = vault.createCashierWakeLock({});
  assert.equal(await unsupported.acquire(), false);
  assert.equal(unsupported.isActive(), false);
});

test("v5.36 VAULT: касса не закрывается тапом по подложке, caption только при захвате", () => {
  const vaultSource = readSource("js/modules/vault.js");
  assert.match(vaultSource, /vault-cashier-caption/);
  assert.match(vaultSource, /Экран не гаснет/);
  assert.match(vaultSource, /attachCashierWake/);
  assert.match(vaultSource, /pagehide/);
  assert.match(vaultSource, /cashierDialogs\.size/);
  assert.doesNotMatch(vaultSource, /dialog\.addEventListener\("click"[^\n]*dialog\.close/);
  assert.match(vaultSource, /dialog\.addEventListener\("close"/);
});

test("v5.36 HUB: тихая полоса, отложить на 3 дня, бейдж и уведомление", () => {
  const hub = readSource("js/hub.js");
  assert.match(hub, /VAULT_EXPIRY_HINTS_LS = "hub_vault_expiry_hints_v1"/);
  assert.match(hub, /VAULT_EXPIRY_SNOOZE_LS = "hub_vault_expiry_snooze_v1"/);
  assert.match(hub, /VAULT_NOTIF_DATE_LS = "hub_vault_notif_date_v1"/);
  assert.match(hub, /VAULT_SNOOZE_DAYS = 3/);
  assert.match(hub, /export function evaluateHubVaultReminder/);
  assert.match(hub, /localStorage\.getItem\(VAULT_EXPIRY_HINTS_LS\)/);
  assert.match(hub, /hub-vault-banner/);
  assert.match(hub, /Отложить \(3 дн\.\)/);
  assert.match(hub, /ear:badgehint/);
  assert.match(hub, /navigator\.clearAppBadge/);
  assert.match(hub, /MONOLITH · Сейф/);
  assert.match(hub, /monolith-vault-expiry/);
  assert.match(hub, /\.\/\?module=vault&tab=docs/);
  assert.match(hub, /openModule\("vault", \{ tab: "docs" \}\)/);
  assert.doesNotMatch(hub, /^import\s+[\s\S]*?from\s+["'][^"']*modules\/vault\.js["']/m);
});

test("v5.36 SW/CLOUD: клик уведомления, версия оболочки и запрет облака", () => {
  const sw = readSource("sw.js");
  const cloud = readSource("js/cloud_sync.js");
  assert.match(sw, /addEventListener\("notificationclick"/);
  assert.match(sw, /\.\/\?module=vault&tab=docs/);
  assert.match(sw, /const SHELL_CACHE = "ear-shell-v\d+-\d+"/);
  const shellBlock = (sw.match(/const SHELL_PATHS = \[[\s\S]*?\];/) || [""])[0];
  assert.equal(shellBlock.split('"./').length - 1, 119);
  assert.match(shellBlock, /\.\/data\/library\.json"\s*\n\];/);
  for (const key of ["hub_vault_expiry_snooze_v1", "hub_vault_notif_date_v1", "hub_vault_expiry_hints_v1"]) {
    assert.ok(cloud.includes(`"${key}"`), key);
  }
});

test("v5.36 CSS/GUARDS: баланс скобок, accent-fill и flex для чипов", () => {
  const vaultCss = readSource("css/modules/vault.css");
  const hubCss = readSource("css/hub.css");
  for (const [name, css] of [["vault.css", vaultCss], ["hub.css", hubCss]]) {
    assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, name);
    assert.equal(css.includes("system-ui"), false, name);
  }
  assert.doesNotMatch(vaultCss, /(?:^|\n)\s*(?:button|btn|tab|-tab|chip|pill)[^{]*\{[^}]*background(?:-color)?:\s*var\(--accent\)\s*;/i);
  assert.match(vaultCss, /\.vault-remind-chip\.is-active\s*\{[^}]*background:\s*var\(--accent-fill,\s*var\(--accent\)\)[^}]*color:\s*var\(--on-accent,\s*#111\)/s);
  assert.match(vaultCss, /\.vault-remind-chips\s*\{[^}]*flex:\s*0 0 auto/s);
});

test("v5.36 ZERO-XSS: изменённые JS не создают HTML-строки", () => {
  for (const path of ["js/modules/vault.js", "js/modules/planner.js", "js/hub.js", "js/cloud_sync.js", "sw.js"]) {
    assert.equal(/\binnerHTML\b|\bouterHTML\b|\binsertAdjacentHTML\b|\beval\s*\(|\bnew Function\b|\bdocument\.write\b/.test(readSource(path)), false, path);
  }
});

