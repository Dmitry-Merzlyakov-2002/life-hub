#!/usr/bin/env node
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUB = path.join(ROOT, "public");
const OUT_DIR = path.join(ROOT, "tmp", "screens");

const argVal = (flag, def) => {
  const i = process.argv.indexOf(flag);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
};
const SCREENS = argVal("--screens", "hub,planner,habits,roadmap,expenses,news,notes,vault,reader_ru,pronunciation,translator").split(",").filter(Boolean);
const MODES = argVal("--modes", "dark,light").split(",").filter(Boolean);
const THEME = argVal("--theme", "rammstein");
const CUSTOM_BROWSER = argVal("--browser", process.env.CHROME_PATH || "");

function findBrowser() {
  const localApp = process.env.LOCALAPPDATA || "";
  const candidates = [
    CUSTOM_BROWSER,
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    path.join(localApp, "Microsoft\\Edge\\Application\\msedge.exe"),
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    path.join(localApp, "Google\\Chrome\\Application\\chrome.exe"),
    "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
    path.join(localApp, "BraveSoftware\\Brave-Browser\\Application\\brave.exe"),
    "/usr/bin/chromium", "/usr/bin/google-chrome",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
  ].filter(Boolean);
  return candidates.find(p => fs.existsSync(p)) || null;
}

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp",
  ".woff2": "font/woff2", ".m4a": "audio/mp4", ".mp3": "audio/mpeg", ".wav": "audio/wav"
};

function startServer() {
  return new Promise(resolve => {
    const srv = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
      let rel = urlPath === "/" ? "/index.html" : urlPath;
      if (rel.endsWith("/")) rel += "index.html";
      const file = path.resolve(PUB, "." + rel);
      if (!file.startsWith(PUB) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        res.writeHead(404); res.end("Not found"); return;
      }
      const ext = path.extname(file).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream", "Cache-Control": "no-store" });
      fs.createReadStream(file).pipe(res);
    });
    srv.listen(0, "127.0.0.1", () => resolve({ srv, port: srv.address().port }));
  });
}

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
    this.ready = new Promise((res, rej) => {
      this.ws.addEventListener("open", res);
      this.ws.addEventListener("error", rej);
    });
    this.ws.addEventListener("message", ev => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { res, rej, t } = this.pending.get(msg.id);
        clearTimeout(t);
        this.pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message || JSON.stringify(msg.error)));
        else res(msg.result);
      } else if (msg.method) {
        for (const fn of this.listeners.get(msg.method) || []) fn(msg.params);
      }
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  send(method, params = {}, timeoutMs = 15000) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      const t = setTimeout(() => { this.pending.delete(id); rej(new Error(`CDP timeout: ${method}`)); }, timeoutMs);
      this.pending.set(id, { res, rej, t });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evalJs(expression) {
    const r = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text || "JS eval error");
    return r.result?.value;
  }
  close() { try { this.ws.close(); } catch {} }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  const browser = findBrowser();
  if (!browser) {
    console.error("Browser not found. Pass --browser \"C:\\path\\to\\msedge.exe\" or set CHROME_PATH.");
    process.exit(1);
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), "monolith-cdp-"));
  const { srv, port } = await startServer();

  const proc = spawn(browser, [
    "--headless=new", "--disable-gpu", "--hide-scrollbars", "--mute-audio",
    "--no-first-run", "--no-default-browser-check", "--disable-background-networking",
    "--remote-debugging-port=0", `--user-data-dir=${userDir}`, "--window-size=360,800", "about:blank"
  ], { stdio: ["ignore", "pipe", "pipe"] });

  const debugPort = await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("Timed out waiting for DevTools port")), 15000);
    let buf = "";
    const onData = chunk => {
      buf += String(chunk);
      const m = buf.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
      if (m) { clearTimeout(t); resolve(Number(m[1])); }
    };
    proc.stderr.on("data", onData);
    proc.stdout.on("data", onData);
    proc.on("exit", code => { clearTimeout(t); reject(new Error(`Browser exited early (${code}): ${buf.slice(-300)}`)); });
  });

  const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
  const page = targets.find(t => t.type === "page") || targets[0];
  const cdp = new CDP(page.webSocketDebuggerUrl);
  await cdp.ready;

  const consoleErrors = [];
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  cdp.on("Runtime.exceptionThrown", p => consoleErrors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || "exception"));
  cdp.on("Runtime.consoleAPICalled", p => {
    if (p.type === "error") consoleErrors.push((p.args || []).map(a => a.value ?? a.description ?? "").join(" "));
  });

  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 2, mobile: true });
  await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `
      const _d=new Date();localStorage.setItem("hub_daily_quote_date",_d.getFullYear()+"-"+String(_d.getMonth()+1).padStart(2,"0")+"-"+String(_d.getDate()).padStart(2,"0"));localStorage.setItem("hub_daily_quote_pref", "off");
      localStorage.setItem("hub_pulse_open_v1", "1");
    `
  });

  await cdp.send("Page.navigate", { url: `http://127.0.0.1:${port}/` });
  await sleep(1800);

  const report = [];
  for (const mode of MODES) {
    for (const screen of SCREENS) {
      const errStart = consoleErrors.length;
      await cdp.evalJs(`(async () => {
        document.documentElement.dataset.theme = ${JSON.stringify(THEME)};
        document.documentElement.dataset.mode = ${JSON.stringify(mode)};
        const splash = document.getElementById("boot-splash");
        if (splash) splash.remove();
        document.querySelectorAll("dialog[open]").forEach(d => { try { d.close(); } catch {} });
        const hub = window.earApp?.hub;
        if (${JSON.stringify(screen)} === "hub") {
          /* v5.41: сначала честно закрываем открытый модуль — иначе light_hub.png снимал модуль. */
          try { await hub?.closeModule?.(); } catch {}
          if (hub?.open) hub.open();
          else document.getElementById("btn-open-hub")?.click();
          for (let i = 0; i < 20; i += 1) {
            const root = document.getElementById("hub-root");
            const view = document.getElementById("hub-module-view");
            if (root && !root.hidden && view && view.hidden) break;
            await new Promise(r => setTimeout(r, 50));
          }
        } else if (${JSON.stringify(screen)} === "reader_en") {
          if (hub?.close) hub.close();
          window.earApp?.navigate?.("library");
        } else {
          if (hub?.open) hub.open();
          await new Promise(r => setTimeout(r, 120));
          const tile = document.querySelector('.hub-tile[data-module="' + ${JSON.stringify(screen)} + '"], [data-module="' + ${JSON.stringify(screen)} + '"]');
          if (tile) tile.click();
          else window.dispatchEvent(new CustomEvent("hub:open-module", { detail: { id: ${JSON.stringify(screen)} } }));
        }
      })()`);
      await sleep(screen === "hub" ? 500 : 1000);
      await cdp.evalJs("(function(){document.querySelectorAll('dialog[open]').forEach(function(d){try{d.close()}catch(e){}});var b=document.querySelector('.hub-chest-close,[data-testid=hub-chest-close]');if(b)b.click();document.documentElement.dataset.theme="+JSON.stringify(THEME)+";document.documentElement.dataset.mode="+JSON.stringify(mode)+";})()");
      await sleep(160);
      const metrics = await cdp.evalJs(`({
        overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        activeModule: document.documentElement.dataset.module || "",
        mode: document.documentElement.dataset.mode || ""
      })`);
      const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
      const fileName = `${mode}_${screen}.png`;
      fs.writeFileSync(path.join(OUT_DIR, fileName), Buffer.from(shot.data, "base64"));
      const errs = consoleErrors.slice(errStart);
      report.push({ screen, mode, file: `tmp/screens/${fileName}`, overflowX: metrics.overflowX, errors: errs });
      const tag = errs.length || metrics.overflowX > 1 ? "WARN" : "OK  ";
      console.log(`[${tag}] ${mode.padEnd(5)} ${screen.padEnd(14)} overflowX=${metrics.overflowX}px  errors=${errs.length}  -> tmp/screens/${fileName}`);
    }
  }

  try { await cdp.send("Browser.close", {}, 3000); } catch {}
  cdp.close();
  if (proc.exitCode === null) {
    await new Promise(resolve => {
      const t = setTimeout(() => { try { proc.kill(); } catch {} resolve(); }, 1500);
      proc.once("exit", () => { clearTimeout(t); resolve(); });
    });
  }
  srv.close();
  await sleep(150);
  try { fs.rmSync(userDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 }); } catch {}

  /* v5.41: одинаковые кадры — почти всегда баг сценария съёмки. Считаем SHA-256 и MD5. */
  const crypto = await import("node:crypto");
  const hashes = new Map();
  let duplicatePairs = 0;
  for (const entry of report) {
    try {
      const bytes = fs.readFileSync(path.join(OUT_DIR, path.basename(entry.file)));
      entry.sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
      entry.md5 = crypto.createHash("md5").update(bytes).digest("hex");
      const twin = hashes.get(entry.sha256);
      if (twin) { entry.duplicateOf = twin; duplicatePairs += 1; }
      else hashes.set(entry.sha256, `${entry.mode}_${entry.screen}`);
    } catch { /* файл не прочитан — пропускаем сверку */ }
  }
  fs.writeFileSync(path.join(OUT_DIR, "report.json"), JSON.stringify(report, null, 2), "utf8");

  const totalErr = report.reduce((s, r) => s + r.errors.length, 0);
  const totalOvf = report.filter(r => r.overflowX > 1).length;
  console.log(`\nDONE: ${report.length} screenshots in tmp/screens/ | console errors: ${totalErr} | overflow screens: ${totalOvf}`);
  if (duplicatePairs) {
    for (const entry of report.filter(item => item.duplicateOf)) {
      console.log(`[ERROR] ${entry.mode}_${entry.screen}.png совпадает с ${entry.duplicateOf}.png (sha256 ${String(entry.sha256).slice(0, 12)}…)`);
    }
    console.log(`[ERROR] идентичных кадров: ${duplicatePairs} — проверьте сценарий съёмки.`);
  } else {
    console.log("[OK] все кадры уникальны (SHA-256 сверен).");
  }
  if (totalErr) {
    console.log("Errors sample:", consoleErrors.slice(0, 5));
  }
}

main().catch(err => { console.error(err); process.exit(1); });
