












/* v5.54: контракт точных текстов о приватности, пяти вкладок руководства,
   состава USB-бэкапа и синхронной версии. Только node:test, без внешних зависимостей. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const readSource = path => readFileSync(new URL("../public/" + path, import.meta.url), "utf8");
const readText = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

function shellPaths(source) {
  const block = (source.match(/const SHELL_PATHS = \[[\s\S]*?\];/) || [""])[0];
  return [...block.matchAll(/"([^"]+)"/g)].map(match => match[1]);
}

test("v5.54 COPY: ключи ИИ описаны честно, без ложного «никогда в Firebase»", () => {
  const ai = readSource("js/ai_tutor.js");
  const guide = readSource("js/guide.js");
  assert.equal(ai.includes("Ключи хранятся только на этом устройстве"), false);
  assert.equal(ai.includes("никогда не уходят в Firebase"), false);
  assert.ok(ai.includes("USB-бэкап или открытый Firebase"));
  assert.ok(ai.includes("AES-256-GCM, Пароль №2"));
  const privateCopy = ai + guide + readSource("js/modules/notes.js") + readSource("js/modules/vault.js");
  assert.doesNotMatch(privateCopy, /никогда не уход[а-я]* в Firebase/i);
  assert.ok(ai.includes("Gemini, Groq, OpenRouter, Cohere или Hugging Face"));
  assert.ok(guide.includes("Gemini, Groq, OpenRouter, Cohere и Hugging Face"));
  assert.ok(guide.includes("E2E-конверта Сейфа (AES-256-GCM, Пароль №2)"));
  assert.equal(guide.includes("ключи Gemini, Groq или OpenRouter хранятся только на устройстве"), false);
});

test("v5.54 GUIDE: ровно пять вкладок, актуальные возможности и legacy-маркеры", () => {
  const guide = readSource("js/guide.js");
  const labels = [...guide.matchAll(/\{ id: "(start|modules|reading|sync|formats)", label: "([^"]+)"/g)].map(match => match[2]);
  assert.deepEqual(labels, ["Старт", "12 модулей", "Чтение и ИИ", "Синхр. и Сейф", "Форматы книг"]);
  assert.equal(labels.length, 5);
  assert.equal(guide.includes("Google-10k"), false);
  for (const needle of [
    "v5.9", "v5.49", "v5.50", "v5.51", "v5.52", "v5.53", "CC0", "CREDITS",
    "Адаптивное повторение", "Word Tinder", "15 000 базовых лемм", "Runglish Detox",
    "Writing C1", "быстрый ввод", "SMS", "фото чека", "Gentle English", "корзине 7 дней",
    "10 сферам", "12 открытых секций", "PBKDF2 на 600 000 итераций",
    "знакомые слова и очередь незнакомых", "журнал Runglish", "новостной дайджест",
    "v5.54"
  ]) assert.ok(guide.includes(needle), `guide.js потерял ${needle}`);
  assert.equal(guide.includes("Секреты не покидают устройство."), false);
  assert.equal(guide.includes("ключи ИИ остаются локальными"), false);
});

test("v5.54 HUB: баннер USB не обещает невозможного, облако и архив перечислены точно", () => {
  const hub = readSource("js/hub.js");
  const backup = readSource("js/backup_usb.js");
  assert.equal(hub.includes("Сейф и секретные заметки есть только на устройстве"), false);
  assert.ok(hub.includes("Сейф и секреты без E2E-облака остаются на устройстве"));
  assert.ok(hub.includes("архив попадают только зашифрованными"));
  assert.ok(hub.includes("Новости и Словарная тренировка"));
  assert.ok(hub.includes("знакомые слова и очередь незнакомых, журнал Runglish и новостной дайджест"));
  assert.match(hub, /\["News", true, hubLocalCount\("hub_news_digest_v1"\)\]/);
  const deviceOnly = (backup.match(/deviceOnly:\s*\[([\s\S]*?)\]/) || [])[1] || "";
  assert.ok(deviceOnly.includes("OPFS"));
  assert.doesNotMatch(deviceOnly, /vocab_triage|runglish|news/i);
  for (const provider of ["vocab_triage", "runglish", "news"]) assert.ok(backup.includes(`registerBackupProvider("${provider}"`), provider);
  assert.ok(backup.includes('"Знакомые слова и очередь незнакомых"'));
  assert.ok(backup.includes('"Журнал Runglish"'));
});

test("v5.54 VAULT/NOTES/PACKS: карты локальны, E2E и формы клипов точны", () => {
  const vault = readSource("js/modules/vault.js");
  const notes = readSource("js/modules/notes.js");
  const packs = readSource("js/packs.js");
  assert.ok(vault.includes("Карты магазинов синхронизируются с вашим аккаунтом (название, номер и штрихкод). Пароль не нужен — покажите штрихкод на кассе."));
  assert.ok(vault.includes("Фото до 1 МБ уходят в облако оригиналом, крупнее — мягко сжимаются"));
  assert.ok(notes.includes("В облако уходит только запечатанный сейф под вашим Паролем №1"));
  assert.ok(packs.includes("492 клипа (~3,8 МБ)"));
  assert.ok(packs.includes("284 клипа (~6,2 МБ)"));
  assert.equal(packs.includes("492 клипов"), false);
  assert.equal(packs.includes("284 клипов"), false);
  assert.ok(packs.includes("частотность 15 000 лемм"));
});

test("v5.54 SAFETY: Zero-XSS включая комментарии и ноль lookbehind", () => {
  const root = new URL("../public/js/", import.meta.url);
  const files = readdirSync(root, { recursive: true }).map(String).filter(name => name.endsWith(".js"));
  assert.ok(files.length >= 8);
  for (const name of files) {
    const raw = readFileSync(new URL(name.replace(/\\/g, "/"), root), "utf8");
    assert.doesNotMatch(raw, /innerHTML|outerHTML|insertAdjacentHTML|eval\(|new Function|document\.write/, `${name}: Zero-XSS`);
    assert.doesNotMatch(raw, /\(\?<[=!]/, `${name}: lookbehind`);
  }
  const sw = readSource("sw.js");
  assert.doesNotMatch(sw, /innerHTML|outerHTML|insertAdjacentHTML|eval\(|new Function|document\.write|\(\?<[=!]/);
});

test("v5.54 SHELL: 119 одинаковых путей, library.json последним", () => {
  const sw = shellPaths(readSource("sw.js"));
  const offline = shellPaths(readSource("js/offline.js"));
  assert.equal(sw.length, 119);
  assert.deepEqual(sw, offline);
  assert.equal(sw.at(-1), "./data/library.json");
  assert.equal(sw.filter(path => path === "./data/library.json").length, 1);
});

test("v5.54 VERSION: profile, offline, sw, backup, hub, guide, docs и CI синхронны", () => {
  const version = /APP_VERSION = "([^"]+)"/.exec(readSource("js/profile.js"))[1];
  assert.equal(version, "5.96");
  const offline = readSource("js/offline.js");
  const shell = /SHELL_CACHE = "([^"]+)"/.exec(offline)[1];
  assert.equal(shell, "ear-shell-v596-1");
  assert.ok(offline.includes(`APP_RELEASE = "${version}"`));
  assert.ok(readSource("sw.js").includes(`SHELL_CACHE = "${shell}"`));
  assert.ok(readSource("js/backup_usb.js").includes(`APP_VERSION = "${version}"`));
  assert.ok(readSource("js/hub.js").includes(`MONOLITH v${version}`));
  assert.ok(readSource("js/guide.js").includes(`v${version}`));
  const pages = readText(".github/workflows/pages.yml");
  assert.ok(pages.includes(shell));
  assert.ok(pages.includes(`APP_VERSION = "${version}"`));
  assert.ok(pages.includes(`MONOLITH v${version}`));
  const readme = readText("README.md");
  assert.equal((readme.match(/```/g) || []).length % 2, 0);
  assert.ok(readme.includes(`## MONOLITH v${version}`));
  const spec = readText("CURRENT_SPEC.md");
  assert.ok(spec.startsWith(`# CURRENT_SPEC — earApp v${version}`));
  assert.ok(spec.includes(`SHELL_CACHE=${shell}`));
});



























