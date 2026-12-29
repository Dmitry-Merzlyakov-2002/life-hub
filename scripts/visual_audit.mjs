import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC_DIR = path.join(ROOT, "public");
const OUT_DIR = path.join(ROOT, "tmp", "audit_shots");
const REPORT_PATH = path.join(ROOT, "tmp", "audit_report.md");
/* v5.76 (P2-25): маркер собираем по частям, чтобы сам аудит не содержал
   запрещённую HTML-строку как литерал. */
const OBJECT_HTML_MARKER = "[object " + "HTML";

const require = createRequire(import.meta.url);
const pwDir = path.join(process.env.LOCALAPPDATA || "", "monolith-audit", "node_modules", "playwright-core");
let chromium;
for (const candidate of [pwDir, "playwright-core", "playwright"]) {
  try { ({ chromium } = require(candidate)); break; } catch { chromium = null; }
}
if (!chromium) {
  console.error("[FAIL] playwright-core not found in:", pwDir);
  process.exit(1);
}

const LOCAL = process.env.LOCALAPPDATA || "";
const BROWSER_PATHS = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  path.join(LOCAL, "Google\\Chrome\\Application\\chrome.exe"),
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  path.join(LOCAL, "Microsoft\\Edge\\Application\\msedge.exe"),
  "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
  path.join(LOCAL, "BraveSoftware\\Brave-Browser\\Application\\brave.exe")
];
const executablePath = BROWSER_PATHS.find(p => p && fs.existsSync(p)) || null;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".mp3": "audio/mpeg",
  ".webmanifest": "application/manifest+json"
};

function buildMockWeather() {
  const days = [];
  const base = new Date();
  for (let i = 0; i < 14; i++) {
    days.push(new Date(base.getTime() + i * 86400000).toISOString().slice(0, 10));
  }
  const hours = [];
  const startH = new Date(base.getTime());
  startH.setMinutes(0, 0, 0);
  for (let i = 0; i < 36; i++) {
    hours.push(new Date(startH.getTime() + i * 3600000).toISOString().slice(0, 16));
  }
  const models = ["best_match", "ecmwf_ifs025", "icon_seamless", "gfs_seamless", "gem_seamless"];
  const daily = { time: days };
  for (const m of models) {
    const shift = m === "gfs_seamless" ? -1.5 : m === "icon_seamless" ? 0.8 : 0;
    daily[`weather_code_${m}`] = days.map((_, i) => (i % 3 === 1 ? 61 : i % 2 === 0 ? 2 : 0));
    daily[`temperature_2m_max_${m}`] = days.map((_, i) => +(7 + Math.sin(i) * 3 + shift).toFixed(1));
    daily[`temperature_2m_min_${m}`] = days.map((_, i) => +(1 + Math.cos(i) * 2 + shift).toFixed(1));
    daily[`precipitation_sum_${m}`] = days.map((_, i) => (i % 3 === 1 ? +(2.4 + (m === "gfs_seamless" ? 1.8 : 0)).toFixed(1) : 0));
    daily[`precipitation_probability_max_${m}`] = days.map((_, i) => (i % 3 === 1 ? 65 : 10));
    daily[`wind_speed_10m_max_${m}`] = days.map(() => 4.2);
  }
  return {
    latitude: 44.804,
    longitude: 20.4651,
    timezone: "Europe/Belgrade",
    current: {
      time: hours[0],
      temperature_2m_best_match: 6.4,
      apparent_temperature_best_match: 3.8,
      relative_humidity_2m_best_match: 72,
      precipitation_best_match: 0,
      weather_code_best_match: 2,
      wind_speed_10m_best_match: 3.1,
      is_day_best_match: 1
    },
    hourly: {
      time: hours,
      temperature_2m_best_match: hours.map((_, i) => +(6 + Math.sin(i / 4) * 3).toFixed(1)),
      precipitation_probability_best_match: hours.map((_, i) => (i % 6 === 0 ? 40 : 10)),
      precipitation_best_match: hours.map((_, i) => (i % 6 === 0 ? 0.5 : 0)),
      weather_code_best_match: hours.map((_, i) => (i % 6 === 0 ? 61 : 2)),
      wind_speed_10m_best_match: hours.map(() => 3.2)
    },
    daily
  };
}

function startServer() {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      const cleanUrl = (req.url || "/").split("?")[0];
      let rel = decodeURIComponent(cleanUrl === "/" ? "/index.html" : cleanUrl);
      const abs = path.resolve(PUBLIC_DIR, "." + rel);
      if (!abs.startsWith(PUBLIC_DIR) || !fs.existsSync(abs) || fs.statSync(abs).isDirectory()) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      const ext = path.extname(abs).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
      fs.createReadStream(abs).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}/index.html` });
    });
  });
}

const VIEWPORTS = [
  { id: "phone", label: "Phone (384x784)", width: 384, height: 784, isMobile: true, hasTouch: true },
  { id: "tablet", label: "Tablet (820x1180)", width: 820, height: 1180, isMobile: true, hasTouch: true },
  { id: "laptop", label: "Laptop (1440x900)", width: 1440, height: 900, isMobile: false, hasTouch: false }
];

async function runDomAudit(page, vp, { activeLayer = "hub" } = {}) {
  return page.evaluate(({ viewport, layer }) => {
    const issues = [];
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const tagOf = (el) => {
      const id = el.id ? "#" + el.id : "";
      const tid = el.getAttribute("data-testid") ? `[data-testid="${el.getAttribute("data-testid")}"]` : "";
      const cls = typeof el.className === "string"
        ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(c => "." + c).join("")
        : "";
      const txt = (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 28);
      return `${el.tagName.toLowerCase()}${id}${tid || cls}${txt ? ` "${txt}"` : ""}`;
    };

    const isInertOrAriaHidden = (el) => {
      for (let p = el; p && p !== document.body; p = p.parentElement) {
        if (p.hasAttribute("inert") || p.getAttribute("aria-hidden") === "true" || p.hidden) return true;
      }
      return false;
    };

    const getVisibleRect = (el) => {
      const r = el.getBoundingClientRect();
      let left = r.left, top = r.top, right = r.right, bottom = r.bottom;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const st = getComputedStyle(p);
        const clipX = /hidden|clip|auto|scroll/.test(st.overflowX);
        const clipY = /hidden|clip|auto|scroll/.test(st.overflowY);
        if (clipX || clipY) {
          const pr = p.getBoundingClientRect();
          if (clipX) { left = Math.max(left, pr.left); right = Math.min(right, pr.right); }
          if (clipY) { top = Math.max(top, pr.top); bottom = Math.min(bottom, pr.bottom); }
        }
      }
      return { left, top, right, bottom, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
    };

    const isClippedOutByAncestor = (el) => {
      const r = el.getBoundingClientRect();
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const st = getComputedStyle(p);
        if (st.overflow === "hidden" || st.overflowY === "hidden" || st.overflow === "clip" || st.overflowY === "clip") {
          const pr = p.getBoundingClientRect();
          if (pr.height < 2 || pr.width < 2) return true;
          if (r.top >= pr.bottom - 1 || r.bottom <= pr.top + 1) return true;
        }
      }
      return false;
    };

    const isActuallyVisible = (el) => {
      if (!el || !(el instanceof Element)) return false;
      if (isInertOrAriaHidden(el)) return false;
      if (typeof el.checkVisibility === "function") {
        if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
      } else {
        const st = getComputedStyle(el);
        if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity) < 0.05) return false;
      }
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) return false;
      if (isClippedOutByAncestor(el)) return false;
      return true;
    };

    // Determine active visual container
    const quickClose = document.querySelector('[data-testid="hub-quick-close"]');
    const quickModal = (layer === "dialog" && quickClose && isActuallyVisible(quickClose))
      ? (quickClose.closest("[role='dialog'], .hub-quick-card, .hub-quick-sheet, .hub-quick-panel, .hub-quick-modal, .hub-quick-overlay") || quickClose.parentElement?.parentElement || null)
      : null;
    /* v5.82 (POLISH-3): Атмосфера — кастомный role="dialog" без тега <dialog>.
       Пока лист открыт, аудируем строго его, иначе фон Хаба даёт ложные OVERLAP. */
    const ambienceSheet = layer === "dialog"
      ? document.querySelector('[data-testid="ambience-sheet"], .ambience-sheet, [data-ambience-sheet]')
      : null;
    const ambienceModal = ambienceSheet && !ambienceSheet.hidden && isActuallyVisible(ambienceSheet) ? ambienceSheet : null;
    const openDialog = ambienceModal || [...document.querySelectorAll("dialog[open]")].pop() || quickModal || null;
    let scope = openDialog || document.body;
    if (!openDialog && layer === "hub") {
      const hubRoot = document.querySelector(".hub-root");
      if (hubRoot && isActuallyVisible(hubRoot)) scope = hubRoot;
    } else if (!openDialog && layer === "module") {
      const modLayer = document.querySelector(".hub-module-overlay, .hub-module-host, .hub-module-stage, .hub-stage, [data-module-root]");
      if (modLayer && isActuallyVisible(modLayer)) scope = modLayer;
      else {
        const hubRoot = document.querySelector(".hub-root");
        if (hubRoot && isActuallyVisible(hubRoot)) scope = hubRoot;
      }
    } else if (!openDialog && layer === "reader") {
      const appEl = document.getElementById("app");
      if (appEl && isActuallyVisible(appEl)) scope = appEl;
    }

    // 0. Audit hidden-but-focusable leaks on Hub (reader chrome / collapsed pulse)
    if (!openDialog && layer === "hub") {
      const hiddenFocusLeaks = [];
      for (const b of document.querySelectorAll(".tb-button, [data-testid='hub-pulse-day'], [data-testid='hub-pulse-week'], [data-testid='hub-pulse-eye']")) {
        const st = getComputedStyle(b);
        const focusable = b.tabIndex >= 0 && !b.disabled && !isInertOrAriaHidden(b) && st.display !== "none" && st.visibility !== "hidden";
        if (focusable && (b.classList.contains("tb-button") || isClippedOutByAncestor(b))) {
          hiddenFocusLeaks.push(tagOf(b));
        }
      }
      if (hiddenFocusLeaks.length) {
        issues.push({
          sev: "HIGH",
          type: "A11Y_HIDDEN_FOCUS",
          detail: `${hiddenFocusLeaks.length} hidden control(s) stay focusable in Tab order: ${hiddenFocusLeaks.slice(0, 4).join(", ")}`
        });
      }
    }

    // 1. Horizontal overflow
    const docOverflow = document.documentElement.scrollWidth - vw;
    if (docOverflow > 2) {
      issues.push({ sev: "CRITICAL", type: "OVERFLOW_X", detail: `Document horizontal overflow +${Math.round(docOverflow)}px` });
    }
    if (scope !== document.body && scope.scrollWidth - scope.clientWidth > 4) {
      issues.push({ sev: "CRITICAL", type: "CONTAINER_OVERFLOW_X", detail: `${tagOf(scope)} horizontal overflow +${Math.round(scope.scrollWidth - scope.clientWidth)}px` });
    }

    if (openDialog) {
      const dr = openDialog.getBoundingClientRect();
      if (dr.right > vw + 2 || dr.left < -2 || dr.bottom > vh + 2) {
        issues.push({
          sev: "CRITICAL",
          type: "DIALOG_BOUNDS",
          detail: `Dialog ${tagOf(openDialog)} exceeds viewport (L:${Math.round(dr.left)} R:${Math.round(dr.right)}/${vw} B:${Math.round(dr.bottom)}/${vh})`
        });
      }
    }

    // 2. Interactive controls inside active scope
    const controls = [...scope.querySelectorAll("button, a, input, select, textarea, [role='button']")].filter(el => {
      if (!isActuallyVisible(el)) return false;
      // Ignore background reader chrome when auditing a module overlay mounted in body
      if (layer === "module" && el.closest("#app") && !scope.closest("#app")) return false;
      return true;
    });
    const rects = [];

    for (const el of controls) {
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);

      if ((el.tagName === "BUTTON" || el.tagName === "A") && st.overflowX !== "auto" && st.overflowX !== "scroll") {
        const spill = el.scrollWidth - el.clientWidth;
        if (spill > 4 && st.textOverflow !== "ellipsis") {
          issues.push({
            sev: "HIGH",
            type: "TEXT_CLIP",
            detail: `${tagOf(el)} text overflows box by +${Math.round(spill)}px (w=${Math.round(r.width)})`
          });
        }
      }

      let inScroller = false;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const ps = getComputedStyle(p);
        if (ps.overflowX === "auto" || ps.overflowX === "scroll") { inScroller = true; break; }
      }
      if (!inScroller && r.right > vw + 3) {
        issues.push({
          sev: "HIGH",
          type: "RIGHT_CLIP",
          detail: `${tagOf(el)} clips past right edge (+${Math.round(r.right - vw)}px)`
        });
      }

      if (viewport.hasTouch && (el.tagName === "BUTTON" || el.getAttribute("role") === "button")) {
        const minSide = Math.min(r.width, r.height);
        if (minSide < 40 && !el.closest(".hub-theme-dots")) {
          issues.push({
            sev: "MEDIUM",
            type: "SMALL_TARGET",
            detail: `${tagOf(el)} is ${Math.round(r.width)}x${Math.round(r.height)}px (<44px)`
          });
        }
      }

      if (viewport.isMobile && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT")) {
        const fsPx = parseFloat(st.fontSize);
        if (fsPx > 0 && fsPx < 15.5) {
          issues.push({
            sev: "MEDIUM",
            type: "IOS_ZOOM",
            detail: `${tagOf(el)} font-size ${fsPx.toFixed(1)}px (<16px triggers iOS zoom)`
          });
        }
      }

      const vr = getVisibleRect(el);
      if (vr.width > 1 && vr.height > 1 && vr.bottom > 0 && vr.top < vh * 2.5) {
        rects.push({ el, r: vr, tag: tagOf(el) });
      }
    }

    // 3. Pairwise overlap
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i], b = rects[j];
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        const ox = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const oy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (ox > 4 && oy > 4) {
          issues.push({
            sev: "CRITICAL",
            type: "OVERLAP",
            detail: `${a.tag} overlaps ${b.tag} (${Math.round(ox)}x${Math.round(oy)}px)`
          });
        }
      }
    }

    // 4. Desktop/Tablet layout stretch & cramped grid check
    if (vw >= 800 && !openDialog) {
      const cards = [...scope.querySelectorAll("article, .notes-card, .planner-row, .news-card, .expense-row, .expenses-row-card, .habit-card, .vault-card, .srs-card")].filter(isActuallyVisible);
      const ultraWide = cards.find(c => c.getBoundingClientRect().width > 1080);
      if (ultraWide) {
        issues.push({
          sev: "MEDIUM",
          type: "DESKTOP_STRETCH",
          detail: `${tagOf(ultraWide)} stretches to ${Math.round(ultraWide.getBoundingClientRect().width)}px wide (needs max-width)`
        });
      }
      if (vw >= 760 && vw <= 900) {
        const tiles = [...scope.querySelectorAll(".hub-tile")].filter(isActuallyVisible);
        const narrowTile = tiles.find(t => t.getBoundingClientRect().width < 210);
        if (narrowTile) {
          issues.push({
            sev: "MEDIUM",
            type: "TABLET_CRAMPED",
            detail: `${tagOf(narrowTile)} is only ${Math.round(narrowTile.getBoundingClientRect().width)}px wide on ${vw}px tablet`
          });
        }
      }
    }

    // 5. Ribbon horizontal overflow on Tablet/Laptop (>=760px)
    if (vw >= 760) {
      const ribbons = [...scope.querySelectorAll("[class*='filter'], [class*='chip'], [class*='tab'], [class*='cat'], [class*='folder'], [class*='ribbon']")].filter(el => isActuallyVisible(el) && el.children.length >= 3);
      for (const rib of ribbons) {
        if (rib.scrollWidth - rib.clientWidth > 14) {
          issues.push({
            sev: "MEDIUM",
            type: "RIBBON_OVERFLOW",
            detail: `${tagOf(rib)} overflows horizontally by +${Math.round(rib.scrollWidth - rib.clientWidth)}px on ${vw}px`
          });
        }
      }
    }

    const seen = new Set();
    return issues.filter(item => {
      const key = item.type + "|" + item.detail;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 25);
  }, { viewport: vp, layer: activeLayer });
}

async function main() {
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const { server, url } = await startServer();
  let browser = null;
  if (executablePath) {
    browser = await chromium.launch({ executablePath, headless: true });
  } else {
    for (const channel of ["chrome", "msedge"]) {
      try { browser = await chromium.launch({ channel, headless: true }); break; } catch {}
    }
  }
  if (!browser) {
    try { browser = await chromium.launch({ headless: true }); } catch { browser = null; }
  }
  if (!browser) {
    console.error("[FAIL] Browser not found.");
    process.exit(1);
  }

  const mockWeatherJson = JSON.stringify(buildMockWeather());
  const report = [];
  report.push("# MONOLITH Full Cross-Device Visual & Layout Audit (All Modules)");
  report.push(`Generated: ${new Date().toISOString()}`);
  report.push(`Browser: ${executablePath ? path.basename(executablePath) : "playwright-channel"}\n`);

  let totalCritical = 0, totalHigh = 0, totalMedium = 0, totalPolish = 0;

  try {
    for (const vp of VIEWPORTS) {
      console.log(`\n=== Auditing ${vp.label} ===`);
      report.push(`## ${vp.label}\n`);

      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        isMobile: vp.isMobile,
        hasTouch: vp.hasTouch,
        deviceScaleFactor: vp.isMobile ? 2 : 1
      });
      const page = await context.newPage();

      await page.route("**/*", route => {
        const reqUrl = route.request().url();
        if (reqUrl.startsWith("http://127.0.0.1") || reqUrl.startsWith("data:") || reqUrl.startsWith("blob:")) {
          return route.continue();
        }
        if (reqUrl.includes("api.open-meteo.com")) {
          return route.fulfill({ status: 200, contentType: "application/json", body: mockWeatherJson });
        }
        return route.fulfill({ status: 204, body: "" });
      });

      const consoleErrors = [];
      page.on("pageerror", err => consoleErrors.push(err.message));
      page.on("console", msg => {
        /* v5.78: ./apps/clayden/ устанавливается отдельным архивом — 404 до установки ожидаем. */
        const from = msg.location()?.url || "";
        if (msg.type() === "error" && !/ERR_FAILED|status of 204/i.test(msg.text()) && !from.includes("/apps/clayden/")) {
          consoleErrors.push(msg.text() + (from ? " @ " + from.replace(url, "/") : ""));
        }
      });

      await page.goto(url, { waitUntil: "domcontentloaded" });
      await page.evaluate(() => {
        const today = new Date().toISOString().slice(0, 10);
        try {
          localStorage.setItem("hub_a2hs_banner_dismissed_v1", "1");
          localStorage.setItem("hub_daily_quote_date", today);
          if (!localStorage.getItem("hub_notes_v1")) {
            localStorage.setItem("hub_notes_v1", JSON.stringify([
              { id: "n1", title: "Belgrade Weekly Plan", body: "Coffee, documents, parcel pickup.", folder: "general", tags: ["belgrade", "home"], pinned: true, updatedAt: Date.now() },
              { id: "n2", title: "MONOLITH UI Audit", body: "Check layout rhythm across phone, tablet, laptop.", folder: "work", tags: ["project"], updatedAt: Date.now() - 3600000 }
            ]));
          }
          if (!localStorage.getItem("hub_vault_cards_v1")) {
            localStorage.setItem("hub_vault_cards_v1", JSON.stringify([
              { id: "c1", title: "Maxi Super Kartica", code: "2900123456789", format: "EAN13", holder: "Dima", updatedAt: Date.now() },
              { id: "c2", title: "DM Active Beauty", code: "4009876543210", format: "CODE128", holder: "Dima", updatedAt: Date.now() }
            ]));
          }
          if (!localStorage.getItem("hub_news_digest_v1")) {
            localStorage.setItem("hub_news_digest_v1", JSON.stringify([
              { id: "nw1", sphereId: "ai", sphere: "ai", title: "Open-weight models speed up local inference", summary: "Editorial summary sample for cross-device layout audit.", source: "The Verge", url: "https://example.com/ai", publishedAt: new Date().toISOString(), coverageCount: 4 }
            ]));
          }
        } catch {}
      });
      await page.reload({ waitUntil: "networkidle" }).catch(() => {});
      await page.waitForTimeout(900);

      const recordScreen = async (screenId, label, activeLayer = "hub") => {
        const issues = await runDomAudit(page, vp, { activeLayer });
        const shotPath = path.join(OUT_DIR, `${vp.id}__${screenId}.png`);
        await page.screenshot({ path: shotPath, fullPage: false }).catch(() => {});

        for (const it of issues) {
          if (it.sev === "CRITICAL") totalCritical++;
          else if (it.sev === "HIGH") totalHigh++;
          else if (it.sev === "MEDIUM") totalMedium++;
          else totalPolish++;
        }

        const badge = issues.length ? `${issues.length} issue(s)` : "CLEAN";
        console.log(`  [${vp.id}] ${label}: ${badge}`);
        report.push(`### ${label} (${badge})`);
        if (!issues.length) {
          report.push("- OK\n");
        } else {
          for (const it of issues) {
            report.push(`- **[${it.sev} / ${it.type}]** ${it.detail}`);
          }
          report.push("");
        }
      };

      // 1. Hub Home
      await recordScreen("01_hub", "Hub Home", "hub");

      // Discover ALL Hub tiles RIGHT NOW while Hub Home is definitely open
      const tiles = await page.evaluate(() => {
        const nodes = [...document.querySelectorAll("button.hub-tile, [id^='hub-tile-']")];
        const out = [];
        const seen = new Set();
        for (const el of nodes) {
          const rawId = el.id || el.getAttribute("data-module") || el.getAttribute("data-testid") || "";
          const modId = rawId.replace(/^hub-tile-/, "");
          if (!modId || seen.has(modId)) continue;
          seen.add(modId);
          out.push({ id: modId, selector: el.id ? `#${el.id}` : `[data-module="${modId}"]` });
        }
        return out;
      });
      console.log(`  [${vp.id}] Discovered ${tiles.length} Hub tiles: ${tiles.map(t => t.id).join(", ")}`);
      /* v5.76 (P2-25): меньше 12 реальных плиток — это провал сборки, а не косметика. */
      if (tiles.length < 12) {
        report.push(`- **[CRITICAL / HUB_TILES_MISSING]** На ${vp.label} найдено ${tiles.length} плиток вместо минимум 12\n`);
        totalCritical++;
      }

      // 1b. Expanded Hub Pulse check
      const pulseToggle = page.locator('[data-testid="hub-pulse-toggle"], .hub-pulse-head, .hub-pulse-toggle').first();
      if (await pulseToggle.isVisible().catch(() => false)) {
        await pulseToggle.click().catch(() => {});
        await page.waitForTimeout(350);
        await recordScreen("01b_hub_pulse", "Hub Home (Pulse Expanded)", "hub");
        await pulseToggle.click().catch(() => {});
        await page.waitForTimeout(250);
      }

      const ensureHubOpen = async (afterLabel) => {
        const tileVisible = await page.locator("button.hub-tile").first().isVisible().catch(() => false);
        if (!tileVisible) {
          console.log(`  [${vp.id}] [HIGH/ESC_LEAK] Closing ${afterLabel} via Escape also closed Hub!`);
          report.push(`- **[HIGH / ESC_LEAK]** Closing ${afterLabel} via Escape also closed Hub overlay\n`);
          totalHigh++;
          await page.goto(url, { waitUntil: "domcontentloaded" });
          await page.waitForTimeout(700);
        }
      };

      // 2. Hub Overlays: Weather, Search, Quick Capture
      const weatherBtn = page.locator('[data-testid="hub-weather-pill"]').first();
      const chestClose = page.locator('[data-testid="hub-chest"] .hub-chest-close').first();
      if (await chestClose.isVisible().catch(() => false)) { await chestClose.click().catch(() => {}); await page.waitForTimeout(200); }
      if (await weatherBtn.isVisible().catch(() => false)) {
        await weatherBtn.click().catch(() => {});
        await page.waitForTimeout(600);
        await recordScreen("02_weather", "Overlay: Weather Sheet (Populated)", "dialog");
        await page.keyboard.press("Escape").catch(() => {});
        await page.waitForTimeout(250);
        await ensureHubOpen("Weather Sheet");
      }

      /* v5.82: кнопка шапки открывает Атмосферу, а Unified Search — только Ctrl+K. */
      const ambienceBtn = page.locator('[data-ambience-open], [data-testid="hub-search-trigger"]').first();
      if (await ambienceBtn.isVisible().catch(() => false)) {
        await ambienceBtn.click().catch(() => {});
        await page.waitForTimeout(450);
        await recordScreen("03_ambience", "Overlay: Atmosphere Sheet", "dialog");
        await page.keyboard.press("Escape").catch(() => {});
        await page.waitForTimeout(250);
        await ensureHubOpen("Atmosphere Sheet");
      }

      await page.keyboard.press("Control+k").catch(() => {});
      await page.waitForTimeout(350);
      const searchInput = page.locator('[data-testid="hub-search-input"]').first();
      if (await searchInput.isVisible().catch(() => false)) {
        await searchInput.fill("Belgrade").catch(() => {});
        await page.waitForTimeout(350);
      }
      await recordScreen("03b_search", "Overlay: Unified Search (Populated)", "dialog");
      await page.keyboard.press("Escape").catch(() => {});
      await page.waitForTimeout(250);
      await ensureHubOpen("Unified Search");

      const quickBtn = page.locator('[data-testid="hub-quick-trigger"], [data-testid="hub-quick-open"], [data-testid*="quick"], .hub-quick-btn').first();
      if (await quickBtn.isVisible().catch(() => false)) {
        await quickBtn.click().catch(() => {});
        await page.waitForTimeout(350);
        await recordScreen("04_quick", "Overlay: Quick Capture", "dialog");
        await page.keyboard.press("Escape").catch(() => {});
        await page.waitForTimeout(250);
        await ensureHubOpen("Quick Capture");
      }

      // 3. Visit EVERY Hub module tile
      let idx = 5;
      for (const tile of tiles) {
        const el = page.locator(tile.selector).first();
        if (!(await el.isVisible().catch(() => false))) {
          await page.goto(url, { waitUntil: "domcontentloaded" });
          await page.waitForTimeout(650);
        }
        await el.scrollIntoViewIfNeeded().catch(() => {});
        await page.waitForTimeout(120);
        await el.click({ force: true }).catch(() => {});
        await page.waitForTimeout(950);
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

        const layerKind = tile.id === "reader_en" ? "reader" : "module";
        await recordScreen(`${String(idx).padStart(2, "0")}_${tile.id}`, `Module: ${tile.id}`, layerKind);
        idx++;

        await page.goto(url, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(600);
      }

      /* v5.76 (P2-25): реальный DOM-смоук ключевых учебных экранов. */
      const smokeFail = (type, detail) => {
        report.push(`- **[CRITICAL / ${type}]** ${detail} on ${vp.label}\n`);
        totalCritical++;
      };
      const textObjects = await page.evaluate(marker => (document.body?.innerText || "").includes(marker), OBJECT_HTML_MARKER);
      if (textObjects) smokeFail("OBJECT_HTML", "В DOM видна строка " + OBJECT_HTML_MARKER + "…");
      await page.goto(url, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(700);
      const studioTile = page.locator("#hub-tile-reader_en").first();
      if (await studioTile.isVisible().catch(() => false)) {
        await studioTile.click({ force: true }).catch(() => {});
        await page.waitForTimeout(700);
        if (!(await page.locator('[data-testid="english-studio"]').first().isVisible().catch(() => false))) {
          smokeFail("STUDIO_MISSING", "English Studio не открылся из плитки");
        }
        await page.keyboard.press("Escape").catch(() => {});
        await page.waitForTimeout(250);
      } else {
        smokeFail("STUDIO_MISSING", "Плитка English Studio недоступна");
      }
      const openLab = async (method) => page.evaluate(name => {
        const api = globalThis.earApp?.ielts;
        if (!api || typeof api[name] !== "function") return false;
        try { api[name](); return true; } catch { return false; }
      }, method);
      await page.goto(url, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(700);
      if (await openLab("openWritingLoop")) {
        await page.waitForTimeout(450);
        if (!(await page.locator('[data-testid="writing-pass1-btn"]').first().isVisible().catch(() => false))) {
          smokeFail("WRITING_MISSING", "В Writing Loop нет writing-pass1-btn");
        } else {
          /* v5.78: полный проход Pass 1 → самоправка → Pass 2 без исключений. */
          const errorsBefore = consoleErrors.length;
          const essay = "Nowadays many people thinks that government should provide free healthcare. In my opinion this is important because society need healthy workers. Firstly, poor people can not pay for medicine. Secondly, healthy people is more productive and pay more taxes. In conclusion, free healthcare are beneficial for society.";
          await page.locator('[data-testid="writing-loop-editor"]').first().fill(essay).catch(() => {});
          await page.locator('[data-testid="writing-pass1-btn"]').first().click().catch(() => {});
          await page.waitForTimeout(1200);
          const consent = page.locator("dialog[open]").getByRole("button", { name: /Согласен|Разрешить|Принять/ }).last();
          if (await consent.isVisible().catch(() => false)) { await consent.click().catch(() => {}); await page.waitForTimeout(1200); }
          const toSelfEdit = page.getByRole("button", { name: /К самоправке/ }).first();
          await toSelfEdit.waitFor({ state: "visible", timeout: 25000 }).catch(() => {});
          await toSelfEdit.click().catch(() => {});
          const selfEdit = page.locator('[data-testid="writing-self-edit-editor"]').first();
          await selfEdit.waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
          if (!(await selfEdit.isVisible().catch(() => false))) {
            smokeFail("WRITING_STUCK", "Writing Loop не перешёл от Pass 1 к самоправке");
          } else {
            await selfEdit.fill(essay.replace("people thinks", "people think").replace("society need", "society needs")).catch(() => {});
            const pass2 = page.locator('[data-testid="writing-pass2-btn"]').first();
            await pass2.click().catch(() => smokeFail("WRITING_STUCK", "Кнопка Pass 2 не нажимается"));
            await page.waitForTimeout(2500);
            if (consoleErrors.slice(errorsBefore).some(message => /TypeError|ReferenceError/.test(message))) {
              smokeFail("WRITING_THROWS", "Writing Loop бросил исключение между Pass 1 и Pass 2");
            }
          }
        }
      } else smokeFail("WRITING_MISSING", "IELTS API не открыл Writing Loop");
      if (await openLab("openErrorLedger")) {
        await page.waitForTimeout(450);
        if (!(await page.locator('[data-testid="error-ledger-drill"]').first().isVisible().catch(() => false))) {
          smokeFail("ERROR_LEDGER_MISSING", "Банк ошибок не отрисовался");
        }
      } else smokeFail("ERROR_LEDGER_MISSING", "IELTS API не открыл Банк ошибок");
      if (await openLab("openDecodingDrill")) {
        await page.waitForTimeout(450);
        if (!(await page.locator('[data-testid="listening-predict-clock"]').first().isVisible().catch(() => false))) {
          smokeFail("LISTENING_MISSING", "В Listening Decoding нет listening-predict-clock");
        }
      } else smokeFail("LISTENING_MISSING", "IELTS API не открыл Listening Decoding");
      await page.keyboard.press("Escape").catch(() => {});
      await page.waitForTimeout(250);
      /* Roadmap: отметка вне фокуса обязана выжить при переключении вида. */
      const roadmapSurvives = await page.evaluate(async () => {
        try {
          const mod = await import("/js/modules/roadmap.js");
          const full = mod.buildIeltsRoadmap(null);
          const focus = new Set(mod.FOCUS_8020_LESSON_IDS);
          const outside = full.days.flatMap(day => day.tasks).find(task => !focus.has(String(task.id)) && task.section !== "X");
          if (!outside) return false;
          outside.done = true; outside.completedAt = "2026-12-01";
          localStorage.setItem(mod.ROADMAP_LS, JSON.stringify(full));
          const read = mod.readRoadmapForProjection();
          const again = read.days.flatMap(day => day.tasks).find(task => task.id === outside.id);
          const focused = mod.focusRoadmapView(read, "focus8020");
          const insideFocus = focused.days.flatMap(day => day.tasks).some(task => focus.has(String(task.id)));
          return Boolean(again?.done && insideFocus);
        } catch { return false; }
      });
      if (!roadmapSurvives) smokeFail("ROADMAP_CHECKMARK_LOST", "Отметка Roadmap не пережила фокус/полный вид");

      /* v5.78: переключатель «Полный план ↔ Фокус 80/20» в интерфейсе не теряет отметки. */
      await page.goto(url, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(700);
      const doneLessons = () => page.evaluate(() => {
        try {
          const saved = JSON.parse(localStorage.getItem("hub_roadmap_v1") || "null");
          return (saved?.days || []).flatMap(day => day.tasks || []).filter(task => task.done).map(task => task.id).sort().join(",");
        } catch { return ""; }
      });
      await page.locator("#hub-tile-roadmap").first().click({ force: true }).catch(() => {});
      await page.waitForTimeout(900);
      const doneBefore = await doneLessons();
      for (const testId of ["roadmap-today-track-focus", "roadmap-today-track-full"]) {
        const toggle = page.locator(`[data-testid="${testId}"]`).first();
        if (!(await toggle.isVisible().catch(() => false))) { smokeFail("ROADMAP_TOGGLE_MISSING", `Нет переключателя ${testId}`); continue; }
        await toggle.click().catch(() => {});
        await page.waitForTimeout(450);
      }
      const doneAfter = await doneLessons();
      if (!doneBefore || doneBefore !== doneAfter) smokeFail("ROADMAP_TOGGLE_LOSS", "Переключение плана изменило отметки уроков");

      /* v5.78: шестерёнка EN-ридера целиком на экране (узкий телефон). */
      if (vp.id === "phone") {
        await page.goto(url, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(700);
        await page.locator("#hub-tile-reader_ru").first().click({ force: true }).catch(() => {});
        await page.waitForTimeout(400);
        await page.locator('[data-testid="reader-pick-en"]').first().click().catch(() => {});
        await page.waitForTimeout(800);
        const text = "Chapter 1\n\n" + "The quiet harbour was empty. A patient sailor waited for the morning tide. ".repeat(20);
        await page.locator('input[type="file"]').first().setInputFiles({ name: "audit-harbour.txt", mimeType: "text/plain", buffer: Buffer.from(text) }).catch(() => {});
        await page.waitForTimeout(2000);
        await page.getByRole("button", { name: /^Читать/ }).first().click().catch(() => {});
        await page.waitForTimeout(1500);
        const gear = await page.evaluate(() => {
          const node = document.getElementById("settings-open");
          const box = node?.getBoundingClientRect();
          return box && box.width > 0 ? { right: Math.round(box.right), vw: window.innerWidth } : null;
        });
        if (!gear) smokeFail("READER_GEAR_MISSING", "В EN-ридере не видна кнопка настроек");
        else if (gear.right > gear.vw) smokeFail("READER_GEAR_OFFSCREEN", `Кнопка настроек за краем: ${gear.right} > ${gear.vw}`);
        await recordScreen("90_reader_en_book", "EN Reader with book", "reader");
      }
      if (consoleErrors.length) {
        report.push(`- **[CRITICAL / PAGE_ERRORS]** ${new Set(consoleErrors).size} уникальных ошибок страницы/консоли на ${vp.label}\n`);
        totalCritical++;
        report.push(`### Console Errors on ${vp.label}`);
        for (const e of [...new Set(consoleErrors)].slice(0, 10)) {
          report.push(`- ${e}`);
        }
        report.push("");
      }

      await context.close();
    }
  } finally {
    await browser.close();
    server.close();
  }

  report.unshift(
    `**Summary:** CRITICAL: ${totalCritical} | HIGH: ${totalHigh} | MEDIUM: ${totalMedium} | POLISH: ${totalPolish}`,
    `**Screenshots:** \`tmp/audit_shots/\`\n`
  );

  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  fs.writeFileSync(REPORT_PATH, report.join("\n"), "utf8");
  console.log(`\n[OK] Full Audit finished -> ${REPORT_PATH}`);
  console.log(`     CRITICAL=${totalCritical} HIGH=${totalHigh} MEDIUM=${totalMedium} POLISH=${totalPolish}`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});






