
















"use strict";

const SHELL_CACHE = "ear-shell-v596-1";
/* v4.5: записи природы кешируются лениво, отдельно от оболочки — в SHELL_PATHS их нет. */
const AMBIENCE_CACHE = "ear-ambience-v1";
/* v5.23: 30 студийных лупов + 2 synth-only канала — отдельный ленивый кэш; в SHELL_PATHS аудио нет. */
const AMBIENT_CACHE = "ear-ambient-v1";
/* v5.1: учебные офлайн-пакеты (RU→EN, IELTS, Kokoro, цитаты) — только лениво, отдельным кэшем; в SHELL_PATHS их нет. */
/* v5.2: версия пакетов растёт только при несовместимой смене формата; при активации удаляются лишь УСТАРЕВШИЕ ear-packs-v*. */
const PACKS_VERSION = 2;
const PACKS_CACHE = "ear-packs-v2";
const PACK_PREFIXES = ["./data/dict_ru_en/", "./data/ielts/", "./data/ielts_pro/", "./data/dual_coding/", "./audio/pronunciation/", "./audio/ielts_listening/"];
const PACK_FILES = ["./data/quotes_verified.json"];
const DATA_CACHE = "ear-data-v551-1";
const EXT_CACHE = "ear-dict-ext-v7b-1";
/* v5.67: «Органическая химия (Clayden)» — отдельный постоянный кэш. Имя не связано с
   версией оболочки и не начинается с ear-, поэтому обновления MONOLITH его не стирают.
   Главы и схемы попадают сюда по мере открытия; в SHELL_PATHS их нет. */
const CLAYDEN_CACHE = "monolith-clayden-v1";
/* v5.2: без этих файлов оболочка не поднимется — остальное (иконки, манифесты тем) необязательно. */
/* v5.3 (DEV-34): обязательны ВСЕ shell-.js/.css, index и манифест: сбой любого отменяет установку. */
const SHELL_PATHS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./manifest-raven.webmanifest",
  "./manifest-cube.webmanifest",
  "./manifest-monolith.webmanifest",
  "./manifest-wave.webmanifest",
  "./manifest-editorial.webmanifest",
  "./manifest-zone.webmanifest",
  "./icons/icon.svg",
  "./icons/icon-raven.svg",
  "./icons/icon-cube.svg",
  "./icons/icon-monolith.svg",
  "./icons/icon-wave.svg",
  "./icons/icon-editorial.svg",
  "./icons/icon-zone.svg",
  "./css/fonts.css",
  "./css/themes.css",
  "./css/layout.css",
  "./css/reader.css",
  "./css/dictionary.css",
  "./css/srs.css",
  "./css/learning.css",
  "./css/profile.css",
  "./css/reading.css",
  "./css/ai_tutor.css",
  "./css/ielts.css",
  "./fonts/f01.woff2",
  "./fonts/f02.woff2",
  "./fonts/f03.woff2",
  "./fonts/f04.woff2",
  "./fonts/f05.woff2",
  "./fonts/f06.woff2",
  "./fonts/f07.woff2",
  "./fonts/f08.woff2",
  "./fonts/f09.woff2",
  "./fonts/f10.woff2",
  "./fonts/f11.woff2",
  "./fonts/f12.woff2",
  "./fonts/f13.woff2",
  "./fonts/f14.woff2",
  "./fonts/f15.woff2",
  "./fonts/f16.woff2",
  "./fonts/f17.woff2",
  "./fonts/f18.woff2",
  "./js/storage.js",
  "./js/zip.js",
  "./js/audio.js",
  "./js/library.js",
  "./js/reader.js",
  "./js/icons.js",
  "./js/art.js",
  "./js/sound.js",
  "./js/app.js",
  "./js/dictionary.js",
  "./js/srs.js",
  "./js/offline.js",
  "./js/learning.js",
  "./js/profile.js",
  "./js/reading.js",
  "./js/ai_tutor.js",
  "./js/ielts.js",
  "./css/zone.css",
  "./js/zone.js",
  "./js/guide.js",
  "./css/hub.css",
  "./css/modules/roadmap.css",
  "./css/modules/ru_reader.css",
  "./css/modules/translator.css",
  "./css/modules/pronunciation.css",
  "./css/modules/expenses.css",
  "./css/modules/habits.css",
  "./js/hub.js",
  "./js/module_settings.js",
  "./js/cloud_sync.js",
  "./js/backup_usb.js",
  "./js/modules/roadmap.js",
  "./js/modules/math_embed.js",
  "./js/modules/expenses.js",
  "./js/modules/habits.js",
  "./js/modules/ru_reader.js",
  "./js/modules/translator.js",
  "./js/modules/pronunciation.js",
  "./js/modules/pronunciation_data.js",
  "./js/crypto_local.js",
  "./js/modules/notes.js",
  "./js/modules/vault.js",
  "./js/modules/news.js",
  "./js/modules/inspiration.js",
  "./js/modules/planner.js",
  "./css/modules/notes.css",
  "./css/modules/vault.css",
  "./css/modules/news.css",
  "./css/modules/inspiration.css",
  "./css/modules/planner.css",
  "./css/ambient_fx.css",
  "./js/habit_icons.js",
  "./js/ambience_catalog.js",
  "./js/ambient_fx.js",
  "./js/ambient.js",
  "./js/backup_registry.js",
  "./js/vault_files.js",
  "./js/time.js",
  "./js/playback_controller.js",
  "./js/ui_icons.js",
  "./js/ui_select.js",
  "./js/daily_phrases.js",
  "./js/sync_merge.js",
  "./js/packs.js",
  "./js/sound_controls.js",
  "./js/back_nav.js",
  "./js/inspector.js",
  "./icons/apple-touch-icon.png",
  "./icons/favicon-32.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/splash-soul.jpg",
  "./js/quick_capture.js",
  "./data/library.json"
];
const CRITICAL_PATHS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./css/fonts.css",
  "./css/themes.css",
  "./css/layout.css",
  "./css/reader.css",
  "./css/dictionary.css",
  "./css/srs.css",
  "./css/learning.css",
  "./css/profile.css",
  "./css/reading.css",
  "./css/ai_tutor.css",
  "./css/ielts.css",
  "./js/storage.js",
  "./js/zip.js",
  "./js/audio.js",
  "./js/library.js",
  "./js/reader.js",
  "./js/icons.js",
  "./js/art.js",
  "./js/sound.js",
  "./js/app.js",
  "./js/dictionary.js",
  "./js/srs.js",
  "./js/offline.js",
  "./js/learning.js",
  "./js/profile.js",
  "./js/reading.js",
  "./js/ai_tutor.js",
  "./js/ielts.js",
  "./css/zone.css",
  "./js/zone.js",
  "./js/guide.js",
  "./css/hub.css",
  "./css/modules/roadmap.css",
  "./css/modules/ru_reader.css",
  "./css/modules/translator.css",
  "./css/modules/pronunciation.css",
  "./css/modules/expenses.css",
  "./css/modules/habits.css",
  "./js/hub.js",
  "./js/quick_capture.js",
  "./js/module_settings.js",
  "./js/cloud_sync.js",
  "./js/backup_usb.js",
  "./js/modules/roadmap.js",
  "./js/modules/math_embed.js",
  "./js/modules/expenses.js",
  "./js/modules/habits.js",
  "./js/modules/ru_reader.js",
  "./js/modules/translator.js",
  "./js/modules/pronunciation.js",
  "./js/modules/pronunciation_data.js",
  "./js/crypto_local.js",
  "./js/modules/notes.js",
  "./js/modules/vault.js",
  "./js/modules/news.js",
  "./js/modules/inspiration.js",
  "./js/modules/planner.js",
  "./css/modules/notes.css",
  "./css/modules/vault.css",
  "./css/modules/news.css",
  "./css/modules/inspiration.css",
  "./css/modules/planner.css",
  "./css/ambient_fx.css",
  "./js/habit_icons.js",
  "./js/ambience_catalog.js",
  "./js/ambient_fx.js",
  "./js/ambient.js",
  "./js/backup_registry.js",
  "./js/vault_files.js",
  "./js/time.js",
  "./js/playback_controller.js",
  "./js/ui_icons.js",
  "./js/ui_select.js",
  "./js/daily_phrases.js",
  "./js/sync_merge.js",
  "./js/packs.js",
  "./js/sound_controls.js",
  "./js/back_nav.js",
  "./js/inspector.js"
];
const scope = new URL(self.registration.scope);
const scoped = path => new URL(path, scope).href;
const shellURLs = new Set(SHELL_PATHS.map(scoped));
const dataPrefix = new URL("./data/", scope).pathname;
const packPrefixes = PACK_PREFIXES.map(path => new URL(path, scope).pathname);
const packFiles = new Set(PACK_FILES.map(path => new URL(path, scope).pathname));

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    /* v5.2 (DEV-13): поэлементная загрузка вместо атомарного addAll — один недоступный файл не рушит установку. */
    const shellList = SHELL_PATHS.filter(path => path !== "./data/library.json");
    const results = await Promise.allSettled(shellList.map(async path => {
      const response = await fetch(new Request(scoped(path), { cache: "reload" }));
      if (!response.ok) throw new Error(path + " → " + response.status);
      await cache.put(scoped(path), response);
    }));
    const failedCritical = [];
    results.forEach((result, index) => {
      if (result.status === "fulfilled") return;
      const path = shellList[index];
      if (CRITICAL_PATHS.includes(path)) failedCritical.push(path);
      else console.warn("[sw] необязательный файл оболочки не загружен:", path, result.reason);
    });
    if (failedCritical.length) throw new Error("Не удалось подготовить обязательные файлы оболочки: " + failedCritical.join(", "));
    const url = scoped("./data/library.json");
    let library = await fetch(new Request(url, { cache: "reload" }));
    if (library.status === 404) library = new Response(JSON.stringify({ schema_version: "1.0", books: [] }), { headers: { "Content-Type": "application/json" } });
    if (!library.ok) throw new Error("Не удалось подготовить публичный каталог.");
    await cache.put(url, library.clone());
    try { await (await caches.open(DATA_CACHE)).put(url, library.clone()); } catch {}
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    /* v4.4: чистим старые оболочки ear-shell-* и ВСЕ устаревшие ear-data-*, кроме текущего DATA_CACHE.
       Скачанные внешние словари (ear-dict-ext-*) не трогаем: они переживают смену имени кэша. */
    const names = await caches.keys();
    await Promise.all(names
      /* v5.68: установленный из .zip учебник (63 МБ) не удаляется никаким обновлением. */
      .filter(name => name !== CLAYDEN_CACHE)
      .filter(name => (name.startsWith("ear-shell-") && name !== SHELL_CACHE)
        || (name.startsWith("ear-data-") && name !== DATA_CACHE)
        || (name.startsWith("ear-ambience-") && name !== AMBIENCE_CACHE)
        || (name.startsWith("ear-ambient-") && name !== AMBIENT_CACHE))
      /* ear-packs-*: текущий PACKS_CACHE не трогаем (пакеты переживают апдейт оболочки), удаляем только старые версии */
      .map(name => caches.delete(name)));
    await Promise.all(names
      .filter(name => /^ear-packs-v\d+$/.test(name) && Number(name.slice("ear-packs-v".length)) < PACKS_VERSION)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

/* Обновление: install НЕ вызывает skipWaiting(). Новая версия ждёт, пока пользователь нажмёт «Обновить»
   (offline.js шлёт SKIP_WAITING, затем перезагружает страницу), поэтому старые и новые модули не смешиваются посреди чтения. */
self.addEventListener("message", event => {
  if (event.data?.type === "SKIP_WAITING") event.waitUntil(self.skipWaiting());
});

async function navigation(request) {
  /* v4.0: каркас подменяет только сам документ приложения, вложенные приложения
     вроде ./apps/math/index.html грузятся по своему адресу (иначе вместо них
     открывался ридер). */
  const shell = await caches.open(SHELL_CACHE);
  const url = new URL(request.url);
  /* v5.6 (P0-01): даже если навигация дошла сюда, вложенное приложение отдаём его обработчиком. */
  if (isMathPath(url)) return mathApp(request, DATA_CACHE);
  if (isClaydenPath(url)) return claydenApp(request);
  const appDocument = url.pathname === scope.pathname || url.pathname === new URL("./index.html", scope).pathname;
  const cached = appDocument ? (await shell.match(scoped("./index.html")) || await shell.match(scoped("./"))) : null;
  if (cached) return cached;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  try {
    return await fetch(request, { signal: controller.signal });
  } catch {
    return new Response("Офлайн-каркас не найден. Откройте приложение с интернетом и скачайте офлайн-пакет.", {
      status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" }
    });
  } finally { clearTimeout(timeout); }
}

async function cacheFirst(request, name, shellFallback = false) {
  const cache = await caches.open(name);
  if (shellFallback) {
    const shell = await caches.open(SHELL_CACHE);
    const installed = await shell.match(request);
    if (installed) return installed;
  }
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok && response.type !== "opaque" && response.status !== 206) {
    try { await cache.put(request, response.clone()); }
    catch { /* Отказ квоты не должен скрывать доступный сетевой ответ. */ }
  }
  return response;
}


/* v4.0: «∑ Живая математика» — самостоятельное приложение в ./apps/math/.
   Stale-while-revalidate: мгновенный офлайн-старт и тихое обновление файлов при сети. */
async function staleWhileRevalidate(request, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(request);
  const network = fetch(request).then(response => {
    /* v4.2: в кэш попадают только успешные ответы — 404 и прочие !ok не кэшируются никогда. */
    if (response.ok && response.type !== "opaque" && response.status !== 206) {
      cache.put(request, response.clone()).catch(() => { /* квота не должна ломать отдачу */ });
    }
    return response;
  }).catch(() => null);
  if (hit) return hit;
  const fetched = await network;
  return fetched || new Response("Офлайн: файл ещё не загружен.", {
    status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" }
  });
}

/* v4.2: точка входа ./apps/math/index.html всегда перепроверяется свежим запросом (cache: "reload"),
   чтобы после обновления приложения не залипала старая версия; ответы !ok в кэш не пишутся. */
async function mathEntry(request, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(request);
  let fetched = null;
  try {
    const response = await fetch(new Request(request, { cache: "reload" }));
    if (response.ok && response.type !== "opaque" && response.status !== 206) {
      fetched = response;
      cache.put(request, response.clone()).catch(() => { /* квота не должна ломать отдачу */ });
    }
  } catch { fetched = null; }
  if (fetched) return fetched;
  if (hit) return hit;
  return new Response("Офлайн: файл ещё не загружен.", {
    status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" }
  });
}

/* v4.2: маршрутизация ./apps/math/*: вход — свежий, остальные файлы — stale-while-revalidate. */
function mathApp(request, name) {
  const url = new URL(request.url);
  const isEntry = url.pathname.endsWith("/apps/math/") || url.pathname.endsWith("/apps/math/index.html");
  return isEntry ? mathEntry(request, name) : staleWhileRevalidate(request, name);
}

/* v5.6 (P0-01): навигация больше не перехватывает вложенные приложения.
   Порядок проверок: Range-медиа → ./apps/math/* → navigate → остальное.
   v5.6 (P1-04): для закэшированных аудио/пакетов Range-запрос получает настоящий
   206 Partial Content, иначе iPad Safari не проигрывает файл офлайн. */
const RANGE_CACHE_NAMES = [PACKS_CACHE, AMBIENCE_CACHE, AMBIENT_CACHE, DATA_CACHE, SHELL_CACHE];

function parseByteRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(header || "").trim());
  if (!match) return null;
  const hasStart = match[1] !== "", hasEnd = match[2] !== "";
  if (!hasStart && !hasEnd) return null;
  let start, end;
  if (!hasStart) {
    const suffix = Number(match[2]);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    start = Math.max(0, size - suffix); end = size - 1;
  } else {
    start = Number(match[1]);
    end = hasEnd ? Number(match[2]) : size - 1;
    if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
    if (end > size - 1) end = size - 1;
  }
  if (!size || start > end || start < 0 || start >= size) return null;
  return { start, end };
}

function isRangeablePath(url) {
  if (url.pathname.startsWith(new URL("./audio/", scope).pathname)) return true;
  if (packFiles.has(url.pathname) || packPrefixes.some(prefix => url.pathname.startsWith(prefix))) return true;
  return url.pathname.startsWith(new URL("./data/", scope).pathname);
}

function isMathPath(url) {
  return url.pathname.startsWith(new URL("./apps/math/", scope).pathname);
}

function isClaydenPath(url) {
  return url.pathname.startsWith(new URL("./apps/clayden/", scope).pathname);
}

/* v5.68: строго cache-first. Книга установлена из личного .zip и на сервере (GitHub Pages)
   отсутствует, поэтому сохранённый файл отдаётся сразу, без сети и фоновой перепроверки.
   Сеть — только при промахе (локальная разработка); !ok, перенаправления и 206 не кэшируются. */
async function claydenApp(request) {
  const cache = await caches.open(CLAYDEN_CACHE);
  const bare = request.url.split(/[?#]/)[0];
  const key = bare.endsWith("/") ? bare + "index.html" : bare;
  const hit = await cache.match(request, { ignoreSearch: true, ignoreVary: true }) || await cache.match(key);
  if (hit) return hit;
  try {
    const response = await fetch(request.url);
    if (response.ok && !response.redirected && response.status !== 206) {
      try { await cache.put(key, response.clone()); }
      catch { /* квота не должна ломать отдачу */ }
    }
    return response;
  } catch {
    return new Response("Офлайн: этой части книги нет на устройстве.", {
      status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" }
    });
  }
}

/* v5.41: промах Range-кэша — отдаём сеть сразу и догружаем ПОЛНЫЙ файл в фоне. */
function rangeCacheTarget(url) {
  if (url.pathname.startsWith(new URL("./audio/ambience/", scope).pathname)) return AMBIENCE_CACHE;
  if (url.pathname.startsWith(new URL("./audio/ambient/", scope).pathname)) return AMBIENT_CACHE;
  if (packFiles.has(url.pathname) || packPrefixes.some(prefix => url.pathname.startsWith(prefix))) return PACKS_CACHE;
  return "";
}

/* v5.45 (TASK 7): один и тот же файл не догружается повторно. Плеер шлёт несколько
   Range-запросов подряд на старте, и без дедупликации это были параллельные полные
   скачивания одного и того же аудио. Set живёт в пределах одного воркера. */
const warmingRanges = new Set();
const WARMING_LIMIT = 8;

async function warmRangeCache(url, cacheName) {
  const key = url.href;
  if (warmingRanges.has(key)) return;
  warmingRanges.add(key);
  if (warmingRanges.size > WARMING_LIMIT) warmingRanges.delete(warmingRanges.values().next().value);
  try {
    const response = await fetch(key, { cache: "no-store" });
    if (!response || !response.ok || response.status !== 200) return;
    const cache = await caches.open(cacheName);
    await cache.put(key, response.clone());
  } catch { /* файл догрузится при следующем обращении */ } finally {
    warmingRanges.delete(key);
  }
}

async function cachedRangeResponse(request, header) {
  for (const name of RANGE_CACHE_NAMES) {
    let hit = null;
    try { hit = await (await caches.open(name)).match(request, { ignoreVary: true }); }
    catch { hit = null; }
    if (!hit) continue;
    /* v5.13 (I-05): не тянем весь файл в память — режем Blob по диапазону. */
    const blob = await hit.blob();
    const size = blob.size;
    const range = parseByteRange(header, size);
    const headers = new Headers(hit.headers);
    headers.set("Accept-Ranges", "bytes");
    if (!range) {
      headers.set("Content-Range", `bytes */${size}`);
      return new Response(null, { status: 416, statusText: "Range Not Satisfiable", headers });
    }
    const body = blob.slice(range.start, range.end + 1);
    headers.set("Content-Range", `bytes ${range.start}-${range.end}/${size}`);
    headers.set("Content-Length", String(body.size));
    return new Response(body, { status: 206, statusText: "Partial Content", headers });
  }
  return null;
}

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (!["http:", "https:"].includes(url.protocol) || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  /* v5.68: ./apps/clayden/* — раньше Range и navigate: только monolith-clayden-v1, затем сеть. */
  if (url.pathname.includes("/apps/clayden/")) {
    event.respondWith(claydenApp(request).catch(() => Response.error()));
    return;
  }
  const rangeHeader = request.headers.get("Range");
  if (rangeHeader) {
    if (!isRangeablePath(url)) return;
    event.respondWith((async () => {
      const hit = await cachedRangeResponse(request, rangeHeader);
      if (hit) return hit;
      /* v5.41: аудио и пакеты догружаются целиком, даже если запрос был Range-ом. */
      const target = rangeCacheTarget(url);
      if (target) event.waitUntil(warmRangeCache(url, target));
      return fetch(request);
    })().catch(() => Response.error()));
    return;
  }
  /* v5.6 (P0-01): ./apps/math/* проверяется ДО navigate — иначе iframe-загрузка получала 503 офлайн. */
  if (isMathPath(url)) {
    event.respondWith(mathApp(request, DATA_CACHE).catch(() => Response.error()));
    return;
  }
  if (request.mode === "navigate") { event.respondWith(navigation(request)); return; }
  const dictRelative = url.pathname.slice(new URL("./data/dict/", scope).pathname.length);
  if (url.pathname.startsWith(new URL("./data/dict/", scope).pathname) &&
      /^(?:(?:en_ext|ru_ext)\/|(?:forms_ext|phrases_ext|phrases_index_ext)[^/]*\.json$)/.test(dictRelative)) {
    event.respondWith(cacheFirst(request, EXT_CACHE).catch(() => Response.error()));
    return;
  }
  if (url.pathname.startsWith(new URL("./audio/ambience/", scope).pathname) &&
      /\.(?:m4a|mp3|ogg)$/i.test(url.pathname)) {
    event.respondWith(cacheFirst(request, AMBIENCE_CACHE).catch(() => Response.error()));
    return;
  }
  if (url.pathname.startsWith(new URL("./audio/ambient/", scope).pathname) &&
      /\.(?:mp3|ogg|wav)$/i.test(url.pathname)) {
    event.respondWith(cacheFirst(request, AMBIENT_CACHE).catch(() => Response.error()));
    return;
  }
  if (url.pathname.startsWith(dataPrefix)) {
    /* v5.51: весь ./data/ живёт в DATA_CACHE: JSON (включая freq_consensus и данные
       пакетов) обновляется через stale-while-revalidate, а библиотека остаётся
       мгновенной cache-first. Так precachePackFiles и выдача читают один кэш. */
    if (/\/data\/.*\.json$/i.test(url.pathname) && url.href !== scoped("./data/library.json")) {
      event.respondWith(staleWhileRevalidate(request, DATA_CACHE).catch(() => Response.error()));
    } else {
      event.respondWith(cacheFirst(request, DATA_CACHE, url.href === scoped("./data/library.json")).catch(() => Response.error()));
    }
    return;
  }
  if (packFiles.has(url.pathname) || packPrefixes.some(prefix => url.pathname.startsWith(prefix))) {
    /* v5.2: лёгкие манифесты пакетов — stale-while-revalidate, тяжёлые файлы —
       cache-first. v5.51: манифесты аудиопакетов тоже обновляются в фоне. */
    const light = /(?:^|\/)(?:manifest|index|pack)[^/]*\.json$/i.test(url.pathname);
    event.respondWith((light ? staleWhileRevalidate(request, PACKS_CACHE) : cacheFirst(request, PACKS_CACHE)).catch(() => Response.error()));
    return;
  }
  if (shellURLs.has(url.href)) event.respondWith(cacheFirst(request, SHELL_CACHE).catch(() => Response.error()));
});

/* Клик по локальному напоминанию. Открытое приложение получает сообщение и само
   переходит к разделу; закрытое открывается с параметрами действия. Без сети. */
const REMINDER_MODULES = { task: "planner", habit: "habits", english: "english_studio", vault: "vault" };

function isAppWindow(client) {
  try {
    const url = new URL(client.url);
    return url.origin === scope.origin && (url.pathname === scope.pathname || url.pathname === scope.pathname + "index.html");
  } catch { return false; }
}

function reminderLaunchURL(reminder, action) {
  const params = new URLSearchParams({ module: REMINDER_MODULES[reminder.kind] });
  if (reminder.kind === "vault") params.set("tab", "docs");
  params.set("reminderAction", action);
  params.set("reminderKind", reminder.kind);
  params.set("reminderId", String(reminder.id || ""));
  params.set("reminderKey", String(reminder.key || ""));
  params.set("reminderTime", String(reminder.time || ""));
  return "./?" + params.toString();
}

/* v5.96: push с сервера. Браузер сам расшифровывает полезную нагрузку (RFC 8291),
   приложение при этом может быть закрыто или экран заблокирован. */
function readPushPayload(event) {
  try {
    const data = event && event.data;
    if (data && typeof data.json === "function") {
      try {
        const parsed = data.json();
        if (parsed && typeof parsed === "object") return parsed;
      } catch { /* битый JSON — пробуем текст */ }
    }
    if (data && typeof data.text === "function") {
      const text = String(data.text() || "").trim();
      if (text) {
        try {
          const parsed = JSON.parse(text);
          if (parsed && typeof parsed === "object") return parsed;
        } catch { return { body: text }; }
      }
    }
  } catch { /* повреждённые данные — уходим в спокойный дефолт */ }
  return { title: "MONOLITH", body: "Новое напоминание" };
}

function pushNotificationOptions(payload) {
  const kind = payload && REMINDER_MODULES[payload.kind] ? payload.kind : "";
  const key = String((payload && payload.key) || "");
  return {
    body: String((payload && payload.body) || ""),
    tag: key || "monolith-push",
    icon: "./icons/icon-192.png",
    badge: "./icons/icon-192.png",
    silent: false,
    vibrate: [200, 100, 200],
    renotify: true,
    timestamp: Date.now(),
    data: {
      kind,
      id: String((payload && payload.id) || ""),
      key,
      time: String((payload && payload.time) || ""),
      url: String((payload && payload.url) || "")
    },
    actions: kind === "english"
      ? [{ action: "open", title: "Открыть" }, { action: "snooze", title: "+15 мин" }]
      : [{ action: "done", title: "Готово" }, { action: "snooze", title: "+15 мин" }]
  };
}

self.addEventListener("push", event => {
  const payload = readPushPayload(event);
  const title = String((payload && payload.title) || "MONOLITH");
  const options = pushNotificationOptions(payload);
  event.waitUntil((async () => {
    try {
      await self.registration.showNotification(title, options);
    } catch { /* нет разрешения — молчим, как и с локальными напоминаниями */ }
    if (!options.data.key) return;
    try {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        try { client.postMessage({ type: "PUSH_FIRED", key: options.data.key }); } catch { /* окно уже закрыто */ }
      }
    } catch { /* клиентов нет — это не ошибка */ }
  })());
});

self.addEventListener("notificationclick", event => {
  event.notification?.close?.();
  const data = event.notification?.data || null;
  const kind = data && REMINDER_MODULES[data.kind] ? data.kind : "";
  const action = ["done", "snooze"].includes(event.action) ? event.action : "open";
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const client = windows.find(isAppWindow);
    if (kind) {
      const reminder = { kind, id: String(data.id || ""), key: String(data.key || ""), time: String(data.time || "") };
      if (!client) { await self.clients.openWindow(reminderLaunchURL(reminder, action)); return; }
      /* «Готово» и «+15 мин» не крадут фокус насильно: фокус нужен, но его отказ не мешает действию. */
      try { await client.focus(); } catch { /* окно уже закрыто */ }
      try {
        client.postMessage({ type: "REMINDER_ACTION", action, kind, id: reminder.id, detail: reminder });
      } catch { await self.clients.openWindow(reminderLaunchURL(reminder, action)); }
      return;
    }
    /* Старые уведомления без kind: открываем только адрес внутри приложения. */
    let target = "./?module=vault&tab=docs";
    try {
      const parsed = new URL(String(data?.url || target), scope);
      if (parsed.origin === scope.origin) target = parsed.href;
    } catch { /* оставляем тихий маршрут по умолчанию */ }
    if (client) {
      try { await client.focus(); await client.navigate(target); return; } catch { /* откроем новое окно */ }
    }
    await self.clients.openWindow(target);
  })());
});
/* v5.81: monolith artwork + news 21/21 + cloud cache refresh 6 */
