#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUB = path.join(ROOT, "public");
const args = new Set(process.argv.slice(2));
const skipTests = args.has("--no-tests");
const onlyIdx = process.argv.indexOf("--only");
const onlyTest = onlyIdx >= 0 ? process.argv[onlyIdx + 1] : null;

const errors = [];
const okLog = [];
const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8");
const walk = (dir, pred, out = []) => {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "vendor" || e.name === "node_modules" || e.name === ".git") continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, pred, out);
    else if (pred(full, e.name)) out.push(full);
  }
  return out;
};

/* 1. JS syntax */
{
  const esmFiles = walk(path.join(PUB, "js"), (_, n) => n.endsWith(".js")).sort();
  const mathFiles = walk(path.join(PUB, "apps", "math"), (_, n) => n.endsWith(".js")).sort();
  let bad = 0;
  for (const f of esmFiles) {
    const r = spawnSync(process.execPath, ["--input-type=module", "--check"], {
      input: fs.readFileSync(f, "utf8"),
      encoding: "utf8"
    });
    if (r.status !== 0) { bad++; errors.push(`JS syntax (ESM): ${path.relative(ROOT, f)}\n${r.stderr.trim()}`); }
  }
  for (const f of [...mathFiles, path.join(PUB, "sw.js")]) {
    const r = spawnSync(process.execPath, ["--check", f], { encoding: "utf8" });
    if (r.status !== 0) { bad++; errors.push(`JS syntax: ${path.relative(ROOT, f)}\n${r.stderr.trim()}`); }
  }
  if (!bad) okLog.push(`JS syntax OK (${esmFiles.length + mathFiles.length + 1} files)`);
}

/* 2. Zero-XSS */
function stripJsComments(src) {
  let out = "", i = 0, n = src.length, mode = null;
  while (i < n) {
    const ch = src[i], nxt = i + 1 < n ? src[i + 1] : "";
    if (mode === null) {
      if (ch === "/" && nxt === "/") { mode = "line"; i += 2; continue; }
      if (ch === "/" && nxt === "*") { mode = "block"; i += 2; continue; }
      if (ch === "\"" || ch === "'" || ch === "`") { mode = ch; out += ch; i++; continue; }
      out += ch; i++;
    } else if (mode === "line") {
      if (ch === "\n") { mode = null; out += ch; }
      i++;
    } else if (mode === "block") {
      if (ch === "*" && nxt === "/") { mode = null; i += 2; continue; }
      i++;
    } else {
      out += ch;
      if (ch === "\\") { out += nxt; i += 2; continue; }
      if (ch === mode) mode = null;
      i++;
    }
  }
  return out;
}
{
  const xssRe = /\b(?:innerHTML|outerHTML|insertAdjacentHTML|eval|new\s+Function)\b|document\.write\s*\(/;
  const targets = [
    ...walk(path.join(PUB, "js"), (_, n) => n.endsWith(".js")),
    ...walk(path.join(PUB, "apps", "math"), (_, n) => n.endsWith(".js")),
    path.join(PUB, "sw.js")
  ].sort();
  let hits = 0;
  for (const f of targets) {
    const stripped = stripJsComments(fs.readFileSync(f, "utf8"));
    if (xssRe.test(stripped)) { hits++; errors.push(`Zero-XSS: ${path.relative(ROOT, f)}`); }
  }
  if (!hits) okLog.push(`Zero-XSS OK (${targets.length} files)`);
}

/* 3. CSS brace balance + semantic/accent guard */
const stripCssComments = s => s.replace(/\/\*[\s\S]*?\*\//g, "");
{
  const cssFiles = [
    ...walk(path.join(PUB, "css"), (_, n) => n.endsWith(".css")),
    ...walk(path.join(PUB, "apps", "math", "css"), (_, n) => n.endsWith(".css"))
  ].sort();
  let bad = 0;
  for (const f of cssFiles) {
    const rel = path.relative(ROOT, f).replace(/\\/g, "/");
    const clean = stripCssComments(fs.readFileSync(f, "utf8"));
    let depth = 0, str = null;
    for (let i = 0; i < clean.length; i++) {
      const c = clean[i];
      if (str) { if (c === "\\") i++; else if (c === str) str = null; continue; }
      if (c === "\"" || c === "'") { str = c; continue; }
      if (c === "{") depth++;
      else if (c === "}") { depth--; if (depth < 0) break; }
    }
    if (depth !== 0) { bad++; errors.push(`CSS unbalanced braces (${depth}): ${rel}`); }

    const base = path.basename(f);
    if (rel.startsWith("public/css/") && base !== "themes.css" && base !== "fonts.css") {
      if (clean.includes("accent-contrast")) { bad++; errors.push(`CSS accent-contrast in ${rel}`); }
      for (const m of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sel = m[1], body = m[2].trim();
        if (/button|btn|tab\b|-tab|chip|pill/i.test(sel) && /background(?:-color)?\s*:\s*var\(--accent\)\s*(?:;|$)/.test(body)) {
          bad++;
          errors.push(`CSS bare var(--accent) in ${rel}: ${sel.trim().slice(0, 60)}`);
        }
      }
    }
    if (base === "ai_tutor.css") {
      const okSel = [".ai-fix-new", ".ai-check-list li.ok", ".ai-live-result .ok", '.ai-live-status[data-state="active"]'];
      for (const m of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (okSel.some(s => m[1].includes(s)) && m[2].includes("var(--accent-2)")) {
          bad++;
          errors.push(`ai_tutor.css: --accent-2 in ok selector: ${m[1].trim().slice(0, 60)}`);
        }
      }
    }
  }
  if (!bad) okLog.push(`CSS balance & accent-guard OK (${cssFiles.length} files)`);
}

/* 4. App Shell & SHELL_PATHS parity */
function shellInfo(rel) {
  const txt = read(rel);
  const cache = txt.match(/SHELL_CACHE\s*=\s*"([^"]+)"/)?.[1] || null;
  const block = txt.match(/SHELL_PATHS\s*=\s*\[([\s\S]*?)\]\s*;/)?.[1] || null;
  const paths = block ? [...block.matchAll(/"([^"]+)"/g)].map(m => m[1]) : [];
  return { cache, paths };
}
const swShell = shellInfo("public/sw.js");
const ofShell = shellInfo("public/js/offline.js");
const pagesYml = read(".github/workflows/pages.yml");
{
  const before = errors.length;
  if (!swShell.cache || !ofShell.cache) errors.push("SHELL_CACHE not found in sw.js or offline.js");
  if (swShell.cache !== ofShell.cache) errors.push(`SHELL_CACHE mismatch: sw.js=${swShell.cache} offline.js=${ofShell.cache}`);
  if (JSON.stringify(swShell.paths) !== JSON.stringify(ofShell.paths)) errors.push("SHELL_PATHS mismatch between sw.js and offline.js");
  if (swShell.paths.at(-1) !== "./data/library.json") errors.push("SHELL_PATHS must end with ./data/library.json");
  for (const p of swShell.paths) {
    const rel = p === "./" ? "index.html" : p.startsWith("./") ? p.slice(2) : p;
    const full = path.join(PUB, rel);
    if (!fs.existsSync(full) || fs.statSync(full).size <= 0) errors.push(`SHELL_PATHS missing/empty: public/${rel}`);
  }
  const heavy = ["dict_ru_en", "ielts_pro", "dual_coding", "pronunciation", "ielts_listening", "quotes_verified", "ielts_part2_bank"];
  for (const p of swShell.paths) {
    if (p.startsWith("./audio/")) errors.push(`SHELL_PATHS contains audio: ${p}`);
    if (heavy.some(h => p.includes("/" + h + "/") || p.endsWith("/" + h + ".json"))) errors.push(`SHELL_PATHS contains heavy pack: ${p}`);
  }
  const shellSet = new Set(swShell.paths);
  const fontsCss = read("public/css/fonts.css");
  for (const m of fontsCss.matchAll(/url\(\s*['"]?([^'")\s]+)['"]?\s*\)/g)) {
    if (m[1].startsWith("data:")) continue;
    const target = path.resolve(PUB, "css", m[1]);
    const rel = "./" + path.relative(PUB, target).replace(/\\/g, "/");
    if (!fs.existsSync(target) || fs.statSync(target).size <= 0) errors.push(`fonts.css missing file: ${rel}`);
    if (!shellSet.has(rel)) errors.push(`fonts.css path missing in SHELL_PATHS: ${rel}`);
  }
  const ciCount = pagesYml.match(/len\(sw_paths\)\s*!=\s*(\d+)/)?.[1];
  if (Number(ciCount) !== swShell.paths.length) errors.push(`pages.yml len(sw_paths) != ${ciCount}, actual ${swShell.paths.length}`);
  if (errors.length === before) okLog.push(`App Shell OK (${swShell.paths.length} paths, ${swShell.cache})`);
}

/* 5. 10-point version sync + CI invariants */
{
  const before = errors.length;
  const profileJs = read("public/js/profile.js");
  const offlineJs = read("public/js/offline.js");
  const backupJs = read("public/js/backup_usb.js");
  const hubJs = read("public/js/hub.js");
  const guideJs = read("public/js/guide.js");
  const specMd = read("CURRENT_SPEC.md");
  const readmeMd = read("README.md");
  const coreTest = read("tests/core.test.mjs");
  const habitsJs = read("public/js/modules/habits.js");

  const ver = profileJs.match(/APP_VERSION\s*=\s*"([^"]+)"/)?.[1];
  const rel = offlineJs.match(/APP_RELEASE\s*=\s*"([^"]+)"/)?.[1];
  const cache = swShell.cache;

  if (!ver) errors.push("profile.js: APP_VERSION not found");
  if (rel !== ver) errors.push(`offline.js APP_RELEASE=${rel} !== profile.js APP_VERSION=${ver}`);
  if (!backupJs.includes(`APP_VERSION = "${ver}"`)) errors.push(`backup_usb.js: missing APP_VERSION = "${ver}"`);
  if (hubJs.includes("soon")) errors.push("hub.js: contains forbidden substring soon (pages.yml v4.3)");
  if (!hubJs.includes(`MONOLITH v${ver}`)) errors.push(`hub.js: missing MONOLITH v${ver}`);
  if (!guideJs.includes(`v${ver}`)) errors.push(`guide.js: missing v${ver}`);
  if (!new RegExp(`^#\\s*CURRENT_SPEC\\s*—\\s*earApp\\s*v${ver.replace(".", "\\.")}\\b`).test(specMd)) errors.push(`CURRENT_SPEC.md: header mismatch for v${ver}`);
  if (!specMd.replace(/\s+/g, "").includes(`SHELL_CACHE=${cache}`)) errors.push(`CURRENT_SPEC.md: missing SHELL_CACHE=${cache}`);
  if (!specMd.replace(/\s+/g, "").includes(`APP_RELEASE=${ver}`)) errors.push(`CURRENT_SPEC.md: missing APP_RELEASE=${ver}`);
  const specPaths = specMd.match(/\((\d+)\s+пут\w*/)?.[1];
  if (Number(specPaths) !== swShell.paths.length) errors.push(`CURRENT_SPEC.md: path count (${specPaths}) !== ${swShell.paths.length}`);
  if (!readmeMd.includes(`v${ver}`)) errors.push(`README.md: missing v${ver}`);
  if (!pagesYml.includes(cache)) errors.push(`pages.yml: missing ${cache}`);
  if (!pagesYml.includes(`APP_VERSION = "${ver}"`)) errors.push(`pages.yml: missing APP_VERSION = "${ver}"`);
  if (!pagesYml.includes(`MONOLITH v${ver}`)) errors.push(`pages.yml: missing MONOLITH v${ver}`);
  if (!pagesYml.includes("sleep 20")) errors.push("pages.yml: missing sleep 20 step");
  if (!(coreTest.includes('APP_VERSION') && coreTest.includes('SHELL_CACHE')) && (!coreTest.includes(cache) || !coreTest.includes('"' + ver + '"'))) errors.push('tests/core.test.mjs: missing ' + ver + ' or ' + cache);
  for (const mk of ["habits-icon-search", "habit-icon-cat-"]) {
    if (!habitsJs.includes(mk)) errors.push(`habits.js: missing marker ${mk}`);
  }
  if (errors.length === before) okLog.push(`Version & CI markers OK (v${ver}, 10/10 synced)`);
}

/* 6. 12-palette WCAG contrast check */
{
  const before = errors.length;
  const css = stripCssComments(read("public/css/themes.css"));
  const THEMES = ["rammstein", "rusty-parchment", "rusty-lake", "midnight-glow", "editorial-light", "stalker-pda"];
  const MODES = ["light", "dark"];
  const DEF = { rammstein: "dark", "rusty-parchment": "light", "rusty-lake": "dark", "midnight-glow": "dark", "editorial-light": "light", "stalker-pda": "dark" };
  const base = {}, tokens = {};
  for (const t of THEMES) for (const m of MODES) tokens[`${t}:${m}`] = {};
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const mb = m[1].match(/^\s*:root\[data-theme="([^"]+)"\]\s*$/);
    if (mb && THEMES.includes(mb[1])) {
      const b = (base[mb[1]] ||= {});
      for (const kv of m[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) b[kv[1]] = kv[2].trim();
      const cs = m[2].match(/color-scheme\s*:\s*(dark|light)/);
      if (cs) b["color-scheme"] = cs[1];
    }
  }
  for (const t of THEMES) tokens[`${t}:${DEF[t]}`] = { ...(base[t] || {}) };
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const md = m[1].match(/^\s*:root\[data-theme="([^"]+)"\]\[data-mode="([^"]+)"\]\s*$/);
    if (md && tokens[`${md[1]}:${md[2]}`]) {
      const b = tokens[`${md[1]}:${md[2]}`];
      for (const kv of m[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) b[kv[1]] = kv[2].trim();
      const cs = m[2].match(/color-scheme\s*:\s*(dark|light)/);
      if (cs) b["color-scheme"] = cs[1];
    }
  }
  const lum = hex => {
    let h = hex.slice(1);
    if (h.length === 3) h = h.split("").map(c => c + c).join("");
    const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => { const la = lum(a), lb = lum(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };
  const isHex = v => /^#[0-9a-fA-F]{3,6}$/.test(v || "");
  const PAIRS = [["--text", "--bg", 7.0], ["--text", "--surface-raised", 7.0], ["--muted", "--surface-raised", 4.5], ["--accent", "--surface-raised", 4.5], ["--on-accent", "--accent-fill", 4.5], ["--toast-fg", "--toast-bg", 7.0], ["--text", "--card-bg", 4.5], ["--muted", "--card-bg", 4.5]];
  for (const t of THEMES) for (const m of MODES) {
    const key = `${t}:${m}`, tok = tokens[key];
    if (tok["color-scheme"] !== m) errors.push(`WCAG ${key}: color-scheme=${tok["color-scheme"]}`);
    for (const [fg, bg, need] of PAIRS) {
      if (!isHex(tok[fg]) || !isHex(tok[bg])) { errors.push(`WCAG ${key}: missing hex ${fg}/${bg}`); continue; }
      const r = ratio(tok[fg], tok[bg]);
      if (r < need) errors.push(`WCAG ${key}: ${fg} on ${bg} = ${r.toFixed(2)} (< ${need})`);
    }
  }
  if (errors.length === before) okLog.push("WCAG 12-palette contrast OK");
}

/* 6b. v5.78: область видимости, дубли ключей и молчаливые catch вокруг сохранения. */
{
  const before = errors.length;
  const targets = [
    ...walk(path.join(PUB, "js"), (_, n) => n.endsWith(".js")),
    ...walk(path.join(ROOT, "workers"), (_, n) => n.endsWith(".js")),
    path.join(PUB, "sw.js")
  ].sort();
  let eslintMod = null;
  try { eslintMod = await import("eslint"); } catch { eslintMod = null; }
  if (eslintMod?.ESLint) {
    const names = ("AbortController Audio Blob CSS CustomEvent DOMException DOMParser DecompressionStream Element Event EventTarget File FileReader FormData HTMLDialogElement HTMLElement HTMLSelectElement Headers IDBKeyRange Image IntersectionObserver MediaMetadata MediaRecorder MutationObserver Node NodeFilter Notification Request ResizeObserver Response SpeechSynthesisUtterance TextDecoder TextEncoder URL URLSearchParams Worker alert atob btoa caches cancelAnimationFrame clearInterval clearTimeout confirm console createImageBitmap crypto document fetch getComputedStyle history indexedDB localStorage location matchMedia navigator performance prompt queueMicrotask requestAnimationFrame screen self setInterval setTimeout speechSynthesis structuredClone window").split(" ");
    const eslint = new eslintMod.ESLint({
      cwd: ROOT,
      overrideConfigFile: true,
      overrideConfig: [{
        files: ["**/*.js"],
        languageOptions: { ecmaVersion: 2024, sourceType: "module", globals: Object.fromEntries(names.map(n => [n, "readonly"])) },
        rules: { "no-undef": "error", "no-dupe-keys": "error", "no-dupe-args": "error", "no-redeclare": "error" }
      }]
    });
    for (const result of await eslint.lintFiles(targets)) {
      for (const m of result.messages) {
        if (m.severity === 2) errors.push(`scope: ${path.relative(ROOT, result.filePath)}:${m.line} ${m.message}`);
      }
    }
  }
  /* Без ESLint остаются быстрые проверки, которые не требуют зависимостей. */
  for (const f of targets) {
    const code = stripJsComments(fs.readFileSync(f, "utf8"));
    const rel = path.relative(ROOT, f);
    if (/(^|[^.\w$"'])firebase\.(?:firestore|auth|apps|initializeApp)\b/.test(code)) errors.push(`scope: bare firebase global in ${rel}`);
    for (const line of code.split("\n")) {
      if (/(saveCard|patchCard|writeReviewLog|recordPipelineOutput|buildWritingLedgerEntries)\([^\n]*\}\s*catch\s*(\([^)]*\))?\s*\{\s*\}/.test(line)) {
        errors.push(`silent catch around SRS/Writing save: ${rel}: ${line.trim().slice(0, 80)}`);
      }
    }
  }
  if (errors.length === before) okLog.push(`Scope & persistence guard OK (${targets.length} files${eslintMod?.ESLint ? ", ESLint" : ", без ESLint"})`);
}

/* 7. Unit tests */
let testsFailed = false;
if (!skipTests) {
  const testDir = path.join(ROOT, "tests");
  const testFiles = onlyTest
    ? [path.resolve(ROOT, onlyTest)]
    : fs.readdirSync(testDir).filter(f => f.endsWith(".test.mjs")).sort().map(f => path.join(testDir, f));
  const r = spawnSync(process.execPath, ["--test", ...testFiles], { cwd: ROOT, stdio: "inherit" });
  if (r.status !== 0) testsFailed = true;
  else okLog.push(`Unit tests OK (${testFiles.map(f => path.basename(f)).join(", ")})`);
}

console.log("\n=== MONOLITH VERIFY SUMMARY ===");
for (const line of okLog) console.log(" [OK]", line);
if (errors.length) {
  console.error("\n [FAIL] Found", errors.length, "issue(s):");
  for (const e of errors) console.error("  -", e);
}
process.exit(errors.length || testsFailed ? 1 : 0);