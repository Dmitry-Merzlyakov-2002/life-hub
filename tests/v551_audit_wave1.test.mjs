import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";

const readSource = path => readFileSync(new URL("../public/" + path, import.meta.url), "utf8");
const readText = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const freqPath = new URL("../public/data/freq_consensus.json", import.meta.url);
const readFreq = () => JSON.parse(readFileSync(freqPath, "utf8"));

function shellPaths(source) {
  const block = (source.match(/const SHELL_PATHS = \[[\s\S]*?\];/) || [""])[0];
  return [...block.matchAll(/"([^"]+)"/g)].map(match => match[1]);
}

test("v5.51 FREQ: чистый консенсус v2, 15k базовых лемм и строгие ранги", () => {
  const size = statSync(freqPath).size;
  /* v5.89: консенсус вырос до 40 000 лемм (~1,3 МБ) — старый потолок 420 КБ
     оставлен только для совместимости с историей; строгие проверки качества ниже. */
  assert.ok(size > 0 && size <= 1300 * 1024, `freq_consensus.json <= 1300 КБ, сейчас ${size}`);
  const data = readFreq();
  assert.equal(data.version, 2);
  assert.ok(Array.isArray(data.sources) && data.sources.length >= 3, "минимум 3 чистых источника");
  assert.equal(data.top500.length, 500);
  assert.equal(data.top1000.length, 1000);
  assert.deepEqual(data.top500, data.top1000.slice(0, 500), "top500 — первые 500 из top1000");
  const lemmas = Object.keys(data.words);
  assert.ok(lemmas.length >= 15000 && lemmas.length <= 45000, `нужно 15000..45000 лемм, сейчас ${lemmas.length}`);
  const ranks = new Set();
  let maxRank = 0;
  let minRank = Infinity;
  for (const lemma of lemmas) {
    assert.match(lemma, /^[a-z][a-z'-]{0,39}$/, `лемма «${lemma}» — строчная латиница`);
    const tuple = data.words[lemma];
    assert.ok(Array.isArray(tuple) && tuple.length === 4, `кортеж «${lemma}» из 4 чисел`);
    const rank = tuple[0];
    assert.ok(Number.isInteger(rank) && rank > 0, `rank «${lemma}» положительный`);
    assert.ok(!ranks.has(rank), `rank ${rank} не повторяется`);
    ranks.add(rank);
    maxRank = Math.max(maxRank, rank);
    minRank = Math.min(minRank, rank);
  }
  assert.equal(minRank, 1, "minRank === 1");
  assert.equal(maxRank, lemmas.length, "maxRank === N");
  assert.equal(ranks.size, lemmas.length, "ранги уникальны 1..N");
  assert.equal(data.words.the[0], 1, "the — первое слово");
  for (const lemma of data.top1000) {
    assert.ok(data.words[lemma], `top1000 «${lemma}» есть в words`);
    assert.ok(data.words[lemma][0] <= 1000, `top1000 «${lemma}» в первых 1000`);
  }
  for (const bad of ["fuck", "shit", "bitch", "sexual", "nude", "cocaine", "google", "facebook", "john", "january", "monday"]) {
    assert.ok(!data.words[bad], `в консенсусе нет «${bad}»`);
  }
});

test("v5.51 FREQ: AWL, ключевые C1 и базовые глаголы представлены", () => {
  const data = readFreq();
  const srs = readSource("js/srs.js");
  const awlBlock = /export const AWL_WORDS = new Set\("([^"]+)"/.exec(srs);
  assert.ok(awlBlock, "AWL_WORDS читается из srs.js");
  const awl = awlBlock[1].split(" ").filter(Boolean);
  assert.ok(awl.length >= 500, `AWL_WORDS не меньше 500, сейчас ${awl.length}`);
  for (const word of awl) assert.ok(data.words[word], `AWL «${word}» есть в консенсусе`);
  const c1 = ["exacerbate", "alleviate", "ambiguous", "nuance", "deteriorate", "substantiate", "deduce", "deviate", "fluctuate", "meticulous", "articulate", "mitigate", "ubiquitous", "resilient", "negligible", "pragmatic", "arbitrary", "coherent", "empirical", "inherent"];
  for (const word of c1) assert.ok(data.words[word], `C1 «${word}» есть в консенсусе`);
  for (const verb of ["write", "believe", "try", "learn", "speak", "eat", "sleep", "walk", "understand", "think", "know", "take", "make", "give", "find"]) {
    assert.ok(data.words[verb] && data.words[verb][0] <= 1000, `базовый глагол «${verb}» в топ-1000`);
  }
});

test("v5.51 TINDER: свайп не перехватывает кнопки, шаги доступны, promote защищён", () => {
  const srs = readSource("js/srs.js");
  assert.ok(srs.includes('if (event.target?.closest?.("button, a, input, textarea, select, label")) return;'), "pointerdown сразу выходит на кнопках");
  assert.ok(/pointerdown[\s\S]{0,220}closest\?\.\("button, a, input, textarea, select, label"\)[\s\S]{0,260}setPointerCapture/.test(srs), "guard стоит до setPointerCapture");
  assert.ok(srs.includes('pill.type = "button"'), "шаг — настоящая кнопка");
  assert.ok(srs.includes('pill.style.minHeight = "44px"'), "шаг не меньше 44 px");
  assert.ok(srs.includes('pill.setAttribute("aria-current", "step")'), "активный шаг помечен aria-current");
  assert.ok(/state\.step = i \+ 1;[\s\S]{0,260}renderStep3\(\)/.test(srs), "переход в Очередь одним тапом");
  assert.ok(/async function promote\(picked, limit\) \{\s*if \(state\.busy\) return;\s*state\.busy = true;/.test(srs), "promote ставит busy до первого await");
  assert.ok(/async function promote\([\s\S]*?finally \{\s*state\.busy = false;\s*\}/.test(srs), "promote снимает busy в finally");
  assert.ok(srs.includes("CEFR_RANK_FALLBACK") && /strong[\s\S]{0,240}effectiveRank/.test(srs), "AWL/C1 не bury-ятся при rank 0");
});

test("v5.51 EVENTS: ключи ИИ, облачный дайджест и удалённые мёртвые связи", () => {
  const ai = readSource("js/ai_tutor.js");
  assert.ok(ai.includes('window.addEventListener("ear:ai-keys-updated", onAiKeysUpdated)'), "ai_tutor слушает ключи");
  assert.ok(/onAiKeysUpdated[\s\S]{0,220}keys = loadKeys\(\)/.test(ai), "ключи перезагружаются");
  assert.ok(ai.includes("dropAuthCooldownsForNewProviders"), "auth-паузы новых провайдеров снимаются");
  assert.ok(/dropAuthCooldownsForNewProviders[\s\S]{0,900}paintStatus\(\)/.test(ai), "статус обновляется сразу");
  const news = readSource("js/modules/news.js");
  assert.ok(news.includes('window.addEventListener("hub:news-synced", onCloudDigest)'), "news слушает облако");
  assert.ok(/onCloudDigest[\s\S]{0,700}hub_news_digest_v1|onCloudDigest[\s\S]{0,700}NEWS_LS/.test(news), "дайджест перечитывается");
  assert.ok(news.includes('window.removeEventListener("hub:news-synced", mounted.onCloudDigest)'), "слушатель снимается в unmount");
  for (const dead of ["buildWikimediaOnthisDayUrl", "buildLiveCurationPrompt"]) {
    assert.ok(!news.includes(`export function ${dead}`), `мёртвый экспорт ${dead} удалён`);
  }
  const cloud = readSource("js/cloud_sync.js");
  assert.ok(!cloud.includes("monolith:sync-applied"), "мёртвое событие удалено");
});

test("v5.51 CACHE: DATA_CACHE v551, SWR для JSON и пакетные cache-маршруты", () => {
  const sw = readSource("sw.js");
  const offline = readSource("js/offline.js");
  const packs = readSource("js/packs.js");
  assert.ok(sw.includes('const DATA_CACHE = "ear-data-v551-1"'), "sw DATA_CACHE v551");
  assert.ok(offline.includes('export const DATA_CACHE = "ear-data-v551-1"'), "offline DATA_CACHE v551");
  assert.ok(sw.includes("staleWhileRevalidate(request, DATA_CACHE)"), "JSON данных через SWR");
  assert.ok(/startsWith\(dataPrefix\)[\s\S]{0,500}staleWhileRevalidate/.test(sw), "ветка data использует SWR");
  assert.ok(sw.includes("m4a") && sw.includes("cacheFirst(request, PACKS_CACHE)"), "аудио остаётся cacheFirst");
  assert.ok(sw.includes("name.startsWith(\"ear-data-\") && name !== DATA_CACHE"), "старые ear-data-* удаляются");
  assert.ok(packs.includes('export const DATA_CACHE = "ear-data-v551-1"'), "packs знает DATA_CACHE");
  assert.ok(/path\.startsWith\("\.\/data\/"\) \? dataCache : packsCache/.test(packs), "данные и аудио в разных кэшах");
  assert.ok(packs.includes('path.endsWith("manifest.json")') && packs.includes('cache: "no-cache"'), "манифесты без кэша");
});

test("v5.51 AUTH/E2E: холодный вход iPad и поколения кусков", () => {
  const cloud = readSource("js/cloud_sync.js");
  assert.ok(cloud.includes('retry: true, message: "Модуль входа готов — нажмите «Войти в Google» ещё раз"'), "честный retry без popup после await");
  assert.ok(!cloud.includes("return init().then(() => attemptPopup(auth));"), "нет popup после await");
  assert.ok(cloud.includes("POPUP_BLOCKED_MESSAGE") && cloud.includes("popup-blocked"), "Safari popup-blocked объясняется");
  assert.ok(cloud.includes("prewarmAuth"), "auth прогревается на старте");
  const crypto = readSource("js/crypto_local.js");
  assert.ok(crypto.includes('"gen"') && crypto.includes("sanitizeE2eGen"), "gen санитизируется");
  assert.ok(/export function e2eBlobDocId\(fileId, idx, gen = ""\)/.test(crypto), "doc ID принимает поколение");
  assert.ok(crypto.includes("`${E2E_BLOB_PREFIX}${safe}_${cleanGen}_${index}`"), "новый формат doc ID");
  assert.ok(crypto.includes("`${E2E_BLOB_PREFIX}${safe}_${index}`"), "старый формат doc ID сохранён");
  assert.ok(/pushE2eBlob[\s\S]{0,5000}chunks: total, gen/.test(cloud), "push возвращает chunks и gen");
  assert.ok(/catch \(error\)[\s\S]{0,500}delete\(\)[\s\S]{0,300}ok: false, reason: "push-failed"/.test(cloud), "частичный сбой удаляет куски");
});

test("v5.51 VAULT: локальный флаг, спокойный статус и повтор загрузки", () => {
  const vault = readSource("js/modules/vault.js");
  assert.ok(vault.includes("meta.cloudPending = true"), "неудача помечает файл локальным");
  assert.ok(vault.includes("Сохранено локально · не загружено в облако"), "спокойный статус");
  assert.ok(vault.includes('text: "Повторить загрузку"'), "кнопка повтора");
  assert.ok(/retry\.style\.minHeight = "44px"/.test(vault), "кнопка повтора 44 px");
  assert.ok(vault.includes("retryPendingDocFiles"), "автоматический повтор");
  assert.ok(/syncDocsFromCloud\(password\);[\s\S]{0,300}retryPendingDocFiles\(\)/.test(vault), "повтор при открытии сейфа");
});

test("v5.51 USB: несекретные провайдеры и честный roadmap", () => {
  const backup = readSource("js/backup_usb.js");
  for (const needle of ['registerBackupProvider("vocab_triage"', 'registerBackupProvider("runglish"', 'registerBackupProvider("news"', "hub_known_words_v1", "hub_unknown_queue_v1", "hub_runglish_log_v1", "hub_news_digest_v1", "hub_news_prefs_v1"]) {
    assert.ok(backup.includes(needle), `USB: ${needle}`);
  }
  for (const secret of ["ear_ai_keys_v1", "hub_notes_secret_v1", "hub_vault_docs_v1"]) {
    assert.ok(!backup.includes(secret), `USB не содержит секрет ${secret}`);
  }
  assert.ok(/"vocab_triage", "runglish"/.test(backup), "новые секции в BACKUP_SECTIONS");
  const roadmap = readSource("js/modules/roadmap.js");
  assert.ok(!/IELTS[^\n]{0,80}\bBand\s*[0-9]/i.test(roadmap), "нет числового IELTS Band");
  assert.ok(roadmap.includes("B2 → C1"), "честная формулировка B2 → C1");
});

test("v5.51 GUARDS: Zero-XSS в сыром тексте, без lookbehind, версии и 119 путей", () => {
  const files = ["js/srs.js", "js/cloud_sync.js", "js/crypto_local.js", "js/ai_tutor.js", "js/packs.js", "js/backup_usb.js", "js/guide.js", "js/hub.js", "js/offline.js", "js/profile.js", "js/modules/news.js", "js/modules/vault.js", "js/modules/roadmap.js", "sw.js"];
  for (const path of files) {
    const raw = readSource(path);
    assert.doesNotMatch(raw, /innerHTML|outerHTML|insertAdjacentHTML|eval\(|new Function|document\.write/, `${path}: Zero-XSS в сыром тексте`);
    assert.doesNotMatch(raw, /\(\?<[=!]/, `${path}: без lookbehind`);
  }
  const profile = readSource("js/profile.js");
  const version = /APP_VERSION = "([^"]+)"/.exec(profile)[1];
  const offlineSource = readSource("js/offline.js");
  const shell = /SHELL_CACHE = "([^"]+)"/.exec(offlineSource)[1];
  assert.ok(profile.includes(`APP_VERSION = "${version}"`));
  assert.ok(offlineSource.includes(`APP_RELEASE = "${version}"`));
  assert.ok(offlineSource.includes(`SHELL_CACHE = "${shell}"`));
  assert.ok(readSource("sw.js").includes(`SHELL_CACHE = "${shell}"`));
  assert.ok(readSource("js/backup_usb.js").includes(`APP_VERSION = "${version}"`));
  assert.ok(readSource("js/hub.js").includes(`MONOLITH v${version}`));
  const guide = readSource("js/guide.js");
  for (const needle of ["v5.9", "v5.49", "v5.50", "v5.51", "v5.52", "v5.53", "CC0", "CREDITS", "Адаптивное повторение"]) assert.ok(guide.includes(needle), `guide.js: ${needle}`);
  const spec = readText("CURRENT_SPEC.md");
  assert.ok(spec.startsWith(`# CURRENT_SPEC — earApp v${version}`), "CURRENT_SPEC начинается с заголовка на байте 0");
  assert.ok(spec.includes(`SHELL_CACHE=${shell}`));
  assert.ok(spec.includes(`APP_RELEASE=${version}`));
  assert.ok(spec.includes("DATA_CACHE=ear-data-v551-1"));
  assert.ok(readText("README.md").includes(`## MONOLITH v${version}`));
  const workflow = readText(".github/workflows/pages.yml");
  assert.ok(workflow.includes(shell));
  assert.ok(workflow.includes(`APP_VERSION = "${version}"`));
  assert.ok(workflow.includes(`MONOLITH v${version}`));
  const sw = shellPaths(readSource("sw.js"));
  const offline = shellPaths(readSource("js/offline.js"));
  assert.equal(sw.length, 119);
  assert.deepEqual(sw, offline);
  assert.equal(sw[sw.length - 1], "./data/library.json");
  assert.ok(!sw.includes("./data/freq_consensus.json"), "freq_consensus не в SHELL_PATHS");
});
