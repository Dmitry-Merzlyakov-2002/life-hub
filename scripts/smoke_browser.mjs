#!/usr/bin/env node
/* Быстрый дымовой тест в настоящем Chromium: Hub загружается, нет pageerror,
   нет горизонтального переполнения, на экране 12 плиток.
   Локально: npm i playwright && npx playwright install chromium && node scripts/smoke_browser.mjs */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const PUB = fileURLToPath(new URL("../public/", import.meta.url));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2" };

async function loadPlaywright() {
  const dir = process.env.SMOKE_PLAYWRIGHT_DIR;
  if (!dir) return import("playwright");
  return import(pathToFileURL(path.join(dir, "node_modules", "playwright", "index.mjs")).href);
}

const server = http.createServer((request, response) => {
  let rel = decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname);
  if (rel.endsWith("/")) rel += "index.html";
  const file = path.join(PUB, path.normalize(rel));
  if (!file.startsWith(PUB) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { response.writeHead(404); response.end(); return; }
  response.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(response);
});

await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}/`;
const failures = [];
let browser;
try {
  const { chromium } = await loadPlaywright();
  browser = await chromium.launch();
  for (const viewport of [{ width: 360, height: 780 }, { width: 1280, height: 800 }]) {
    const label = `${viewport.width}px`;
    const context = await browser.newContext({ viewport, locale: "ru-RU", serviceWorkers: "block" });
    /* Только локальные файлы: тест не зависит от внешней сети. */
    await context.route(url => url.protocol.startsWith("http") && url.hostname !== "127.0.0.1", route => route.abort());
    const page = await context.newPage();
    page.on("pageerror", error => failures.push(`${label}: pageerror ${error.message}`));
    await page.goto(base, { waitUntil: "load" });
    await page.waitForSelector(".hub-tile", { timeout: 30000 });
    await page.waitForTimeout(1500);
    const state = await page.evaluate(() => ({
      tiles: document.querySelectorAll(".hub-tile").length,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
    }));
    if (state.tiles !== 12) failures.push(`${label}: плиток ${state.tiles}, ожидалось 12`);
    if (state.overflow > 0) failures.push(`${label}: горизонтальное переполнение ${state.overflow}px`);
    console.log(`${label}: плиток ${state.tiles}, переполнение ${state.overflow}px`);
    await context.close();
  }
} catch (error) {
  failures.push(String(error?.message || error));
} finally {
  await browser?.close();
  server.close();
}
if (failures.length) {
  console.error("Browser smoke FAILED:\n - " + failures.join("\n - "));
  process.exit(1);
}
console.log("Browser smoke OK");
