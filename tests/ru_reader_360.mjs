// Playwright-проверка RU-ридера на 360×800 в дневной и ночной темах.
// Запуск: PLAYWRIGHT_MODULE=/path/to/playwright/index.js node tests/ru_reader_360.mjs
// В CI не входит в node --test: нужен установленный Chromium Playwright.
import assert from "node:assert/strict";
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const publicDir = resolve(fileURLToPath(new URL("../public", import.meta.url)));
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml" };
let playwright;
try {
  const loaded = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
  playwright = loaded.default || loaded;
} catch {
  console.error("Нужен Playwright: задайте PLAYWRIGHT_MODULE или установите пакет playwright.");
  process.exit(2);
}

const book = {
  id: "ru-t",
  title: "Trevozhnyi_Mozg_Kuznetsov",
  author: "Аудиокнига",
  genre: "fiction",
  chapters: [{ id: "ru-t-ch-1", title: "Глава 1", text: "", audio: "Trevozhnyi_Mozg_Kuznetsov.m4b" }]
};

const harness = theme => `<!doctype html><html lang="ru" data-theme="${theme.theme}" data-mode="${theme.mode}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/css/themes.css"><link rel="stylesheet" href="/css/modules/ru_reader.css">
<style>html,body{margin:0;padding:0;width:100%;min-height:100%;background:var(--bg);color:var(--text);font-family:var(--font-ui,sans-serif)}#host{width:360px;height:800px;overflow:hidden}</style>
</head><body><div id="host"></div>
<script type="module">
localStorage.setItem("hub_ru_shelf_v1", ${JSON.stringify(JSON.stringify({ version: 1, books: [book] }))});
localStorage.removeItem("hub_ru_reader_prefs_v1");
localStorage.removeItem("hub_ru_progress_v1");
const { mount } = await import("/js/modules/ru_reader.js");
mount(document.getElementById("host"), { notify: () => {} });
</script></body></html>`;

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://127.0.0.1");
    if (url.pathname === "/__ru_harness.html") {
      const theme = { theme: url.searchParams.get("theme") || "editorial-light", mode: url.searchParams.get("mode") || "light" };
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(harness(theme));
      return;
    }
    const file = join(publicDir, decodeURIComponent(url.pathname));
    if (!file.startsWith(publicDir)) { res.writeHead(403); res.end(); return; }
    const body = await readFile(file);
    res.writeHead(200, { "content-type": types[extname(file)] || "application/octet-stream" });
    res.end(body);
  } catch { res.writeHead(404); res.end("not found"); }
});
await new Promise(done => server.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${server.address().port}`;

const browser = await playwright.chromium.launch({ headless: true });
try {
  for (const theme of [{ theme: "editorial-light", mode: "light", label: "Day" }, { theme: "rammstein", mode: "dark", label: "Night" }]) {
    const page = await browser.newPage({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 1 });
    await page.goto(`${origin}/__ru_harness.html?theme=${theme.theme}&mode=${theme.mode}`);
    await page.waitForSelector(".rur-root");

    await page.click('[data-testid="rur-mode-listen"]');
    await page.click('[data-testid="rur-chapter"]');
    await page.click('[data-testid="rur-shelf"]');
    await page.waitForSelector('[data-book="ru-t"] .rur-shelf-item');

    const shelf = await page.evaluate(() => {
      const card = document.querySelector('[data-book="ru-t"] .rur-shelf-item');
      const pick = selector => card.querySelector(selector);
      const box = node => {
        if (!node) return null;
        const rect = node.getBoundingClientRect();
        return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
      };
      const hit = (a, b) => a && b && a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
      const named = {
        title: box(pick(".rur-shelf-title")),
        category: box(pick(".rur-shelf-category")),
        count: box(pick(".rur-shelf-count")),
        edit: box(pick(".rur-cover-edit")),
        coverTitle: box(pick(".rur-cover-title")),
        coverAuthor: box(pick(".rur-cover-author"))
      };
      const pairs = [["title", "category"], ["title", "count"], ["title", "edit"], ["category", "count"], ["edit", "coverTitle"], ["edit", "coverAuthor"]];
      const overlaps = pairs.filter(([a, b]) => hit(named[a], named[b])).map(([a, b]) => a + "/" + b);
      const cardBox = box(card);
      return {
        named, overlaps,
        title: pick(".rur-shelf-title")?.textContent || "",
        category: pick(".rur-shelf-category")?.textContent || "",
        count: pick(".rur-shelf-count")?.textContent || "",
        textOverflow: card.scrollWidth > card.clientWidth + 1,
        titleOutside: !named.title || named.title.right > cardBox.right + 0.5
      };
    });
    assert.equal(shelf.title, "Trevozhnyi Mozg Kuznetsov", `${theme.label}: подчёркивания не должны оставаться`);
    assert.equal(shelf.category, "Художественная", `${theme.label}: категория отдельной строкой`);
    assert.match(shelf.count, /1 гл\./, `${theme.label}: число глав`);
    assert.deepEqual(shelf.overlaps, [], `${theme.label}: пересечения на полке`);
    assert.equal(shelf.textOverflow, false, `${theme.label}: карточка не должна вылезать по ширине`);
    assert.equal(shelf.titleOutside, false, `${theme.label}: длинный заголовок обрезан внутри карточки`);

    await page.evaluate(() => document.querySelector("dialog[open]")?.close());
    await page.waitForSelector('[data-testid="rur-listen"]');

    const player = await page.evaluate(() => {
      const card = document.querySelector(".rur-player");
      const rate = document.querySelector('[data-testid="rur-rate-select"]');
      const sleep = document.querySelector('[data-testid="rur-sleep-select"]');
      const box = node => { const r = node.getBoundingClientRect(); return { top: r.top, height: r.height, left: r.left, right: r.right }; };
      const cardBox = card.getBoundingClientRect();
      const rateBox = rate ? box(rate) : null;
      const sleepBox = sleep ? box(sleep) : null;
      const text = card.textContent || "";
      return {
        hasBt: Boolean(document.querySelector('[data-testid="rur-bt"], [data-testid="rur-bt-value"]')),
        btText: text.includes("Задержка Bluetooth"),
        opfsText: text.includes("OPFS (ru_books/)"),
        rate: rateBox,
        sleep: sleepBox,
        inside: Boolean(rate && sleep && card.contains(rate) && card.contains(sleep)),
        inCardWidth: Boolean(rateBox && sleepBox && rateBox.right <= cardBox.right + 0.5 && sleepBox.right <= cardBox.right + 0.5 && rateBox.left >= cardBox.left - 0.5 && sleepBox.left >= cardBox.left - 0.5),
        rateOptions: rate ? [...rate.options].map(option => option.value) : [],
        sleepOptions: sleep ? [...sleep.options].map(option => option.value) : [],
        pageOverflow: document.documentElement.scrollWidth > 360
      };
    });
    assert.equal(player.hasBt, false, `${theme.label}: Bluetooth не должен быть в RU-плеере`);
    assert.equal(player.btText, false, `${theme.label}: нет подписи Bluetooth`);
    assert.equal(player.opfsText, false, `${theme.label}: технический абзац OPFS убран`);
    assert.ok(player.rate && player.sleep, `${theme.label}: есть оба select`);
    assert.ok(Math.abs(player.rate.top - player.sleep.top) <= 1, `${theme.label}: скорость и таймер в одной строке`);
    assert.ok(player.rate.height >= 44 && player.sleep.height >= 44, `${theme.label}: select не ниже 44px`);
    assert.equal(player.inside, true, `${theme.label}: select внутри карточки`);
    assert.equal(player.inCardWidth, true, `${theme.label}: select не вылезает из карточки`);
    assert.deepEqual(player.rateOptions, ["0.75", "1", "1.25", "1.5", "1.75", "2"], `${theme.label}: скорости`);
    assert.deepEqual(player.sleepOptions, ["0", "15", "30", "45", "-1"], `${theme.label}: таймер сна`);
    assert.equal(player.pageOverflow, false, `${theme.label}: нет горизонтального скролла`);

    await page.close();
    console.log(`ok ${theme.label} 360×800: полка и плеер RU`);
  }
} finally {
  await browser.close();
  await new Promise(done => server.close(done));
}
