
/* v5.77: Study Accuracy, Mobile/Desktop Polish, Honest UX & Code Freeze.
   Финальная проверка чистых функций и честных маркеров интерфейса. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const read = path => readFileSync(join(ROOT, path), "utf8");

test("v5.77 VERSION: текущая версия и ear-shell-v580-1 синхронны без новых файлов", () => {
  for (const [path, needle] of [
    ["public/js/profile.js", 'APP_VERSION = "5.94"'],
    ["public/js/backup_usb.js", 'APP_VERSION = "5.94"'],
    ["public/js/offline.js", 'APP_RELEASE = "5.94"'],
    ["public/js/offline.js", 'SHELL_CACHE = "ear-shell-v594-1"'],
    ["public/sw.js", 'SHELL_CACHE = "ear-shell-v594-1"'],
    ["public/js/hub.js", 'MONOLITH v5.94'],
    ["CURRENT_SPEC.md", '# CURRENT_SPEC — earApp v5.94'],
    ["README.md", "## MONOLITH v5.94"],
    [".github/workflows/pages.yml", "MONOLITH v5.94"],
    [".github/workflows/pages.yml", 'APP_VERSION = "5.94"']
  ]) assert.ok(read(path).includes(needle), path + " без " + needle);
  assert.equal(read("CURRENT_SPEC.md").startsWith("# CURRENT_SPEC — earApp v5.94"), true);
  assert.ok(read("public/js/guide.js").includes("Что нового в v5.79"));
  assert.equal((read("public/js/guide.js").match(/^  \{ id: "/gm) || []).length, 5);
});

test("v5.77 SRS: служебные слова, шумные глоссы и безопасные коллокации", async () => {
  const srs = await import("../public/js/srs.js");
  assert.equal(srs.isTextFunnelStopword("the"), true);
  assert.equal(srs.isTextFunnelStopword("serendipity"), false);
  assert.equal(srs.cleanGloss("устар. древесный; лесной"), "лесной");
  assert.equal(srs.cleanGloss("diminutive of fox"), "");
  const items = srs.extractTextCollocations("The quick brown fox jumps over the lazy dog.", "quick");
  assert.ok(items.includes("quick brown"));
  assert.ok(items.every(item => !/^(?:the|over|the)$/.test(item)));
});

test("v5.77 SRS: должными считаются только карточки с reps > 0", async () => {
  const srs = await import("../public/js/srs.js");
  const now = Date.UTC(2026, 11, 20, 12);
  const due = Array.from({ length: 65 }, (_, i) => ({ key: "c" + i, status: "active", due_at: now - 864e5, reps: 1 }));
  const fresh = Array.from({ length: 20 }, (_, i) => ({ key: "n" + i, status: "active", due_at: now - 864e5, reps: 0 }));
  const guard = srs.evaluateSrsLoadGuard({ cards: [...due, ...fresh], revlog: [], nowMs: now });
  assert.equal(guard.dueCount, 65);
  assert.equal(guard.pausedNew, true);
  assert.equal(guard.reason, "due_backlog");
});

test("v5.77 IELTS: диктовка понимает curly-апострофы, сокращения и числа", async () => {
  const ielts = await import("../public/js/ielts.js");
  assert.equal(ielts.normalizeDictationText("It’s 20, don’t"), "it is twenty do not");
  assert.equal(ielts.normalizeDictationText("I’ve got 3"), "i have got three");
});

test("v5.77 IELTS: честный темп набора и повторная подсказка без дубля", async () => {
  const ielts = await import("../public/js/ielts.js");
  const typed = ielts.computeSpeakingFluency({
    text: "one two three four five six", mode: "typed",
    startedAt: 0, firstInputAt: 1000, lastInputAt: 11000, endedAt: 11000, seconds: 10
  });
  assert.equal(typed.mode, "typed");
  assert.equal(typed.wpm, 36);
  assert.equal(typed.wpmLabel, "Темп набора");
  assert.equal(ielts.formatSpeakingTransfer("Завтра перенос: Tomorrow: talk about it"), "Завтра: talk about it");
});

test("v5.77 PRON: слабые контрасты первыми и отдельный тестовый голос", async () => {
  const pron = await import("../public/js/modules/pronunciation.js");
  const stats = { "w-v": { attempts: 8, errors: 7 }, "th-s": { attempts: 8, errors: 1 } };
  const ordered = pron.prioritizeWeakContrasts(pron.BLIND_PAIR_CONTRASTS, stats);
  assert.equal(ordered[0].id, "w-v");
  assert.ok(pron.PROSODY_DRILLS.length >= 6);
  const profile = pron.selectHvptVoiceProfile({ voices: [{ name: "Alpha", lang: "en-GB", voiceURI: "a" }, { name: "Beta", lang: "en-US", voiceURI: "b" }], contrastId: "w-v", trialIndex: 0, heldOut: true });
  assert.equal(profile.heldOut, true);
});

test("v5.77 READER: поток привязан к книге и главе, перенос честный", () => {
  const app = read("public/js/app.js");
  for (const marker of ["hub_reader_flow_flags_v1", 'intakeSource: "book"', "Передать ${take} из ${total}", "flowHandoffTitle"]) {
    assert.ok(app.includes(marker), marker);
  }
  assert.ok(app.includes("chapterIndex"));
  assert.ok(read("public/css/layout.css").includes("#topbar-actions"));
});

test("v5.77 IELTS UI: точные предложения, Safari en-GB и четыре группы навыков", async () => {
  const ielts = read("public/js/ielts.js");
  /* v5.79 (3.2): вместо порога 95% проверяется поведение банка ошибок. */
  const lab = await import("../public/js/ielts.js");
  const buggy = "He go to school every day.";
  assert.equal(lab.errorLedgerAnswerMatches(buggy, "He goes to school every day.", buggy), false);
  assert.equal(lab.errorLedgerAnswerMatches("He goes to school every day.", "He goes to school every day.", buggy), true);
  for (const marker of ["lang = \"en-GB\"", "voiceschanged", "firstInputAt", "formatSpeakingTransfer"]) {
    assert.ok(ielts.includes(marker), marker);
  }
  for (const heading of ["Writing", "Speaking", "Listening", "Лексика и точность"]) assert.ok(ielts.includes(heading), heading);
  assert.ok(read("public/css/ielts.css").includes(".ielts-timer > .ielts-clock"));
});

test("v5.77 HUB: слои, погода из кэша, Sunday quiz и честные подписи", () => {
  const hub = read("public/js/hub.js");
  for (const marker of ["event.defaultPrevented", "showModal()", "sunday-quiz-answer", "sunday-quiz-check", "Живая математика и Clayden · офлайн", "Тексты: ${intakeText}"]) {
    assert.ok(hub.includes(marker), marker);
  }
  assert.ok(hub.includes("dialog[open]"));
  assert.ok(hub.includes("inert"));
});

test("v5.77 SYNC: options SRS и поля hub_prefs в облаке и USB", () => {
  const cloud = read("public/js/cloud_sync.js");
  assert.ok(cloud.includes('srs_summary: ["cards", "options", "updatedAt", "deviceId"]'));
  for (const field of ["focusLog", "focusAutoplay", "ambientFavs", "gentleEnglish"]) assert.ok(cloud.includes(field), field);
  const sync = read("public/js/sync_merge.js");
  assert.ok(sync.includes("mergeSrsOptions"));
  assert.ok(sync.includes('"hub_gentle_english_v1"'));
  const backup = read("public/js/backup_usb.js");
  assert.ok(backup.includes('readJsonLS("hub_weather_city_v1", null)'));
  assert.ok(backup.includes('readJsonLS("hub_gentle_english_v1", null)'));
});

test("v5.77 GUIDE: нумерованные списки сохраняют старт и копия честная", () => {
  const guide = read("public/js/guide.js");
  assert.ok(guide.includes('list.setAttribute("start"'));
  assert.ok(!guide.includes("60 секунд речи"));
  assert.ok(guide.includes("без таймера и без штрафа"));
});

test("v5.77 CSS: баланс, отсутствие system-ui и аккуратные акценты", () => {
  const css = read("public/css/hub.css");
  assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length);
  assert.ok(!css.includes("system-ui"));
  assert.ok(read("public/css/modules/planner.css").includes("min-height: 112px"));
  assert.ok(read("public/css/modules/notes.css").includes('data-theme="editorial-light"'));
  assert.ok(read("public/css/modules/translator.css").includes('data-theme="editorial-light"'));
});

