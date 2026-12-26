import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const root = process.cwd();
const out = [];
const log = (s = "") => out.push(s);

function walk(dir, ext) {
  let res = [];
  if (!fs.existsSync(dir)) return res;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) res = res.concat(walk(p, ext));
    else if (p.endsWith(ext) && !p.includes(`${path.sep}vendor${path.sep}`)) res.push(p);
  }
  return res;
}

const run = (cmd, args) => spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 25 * 1024 * 1024 });

// 1. Version & Git Privacy Check
const profileSrc = fs.readFileSync("public/js/profile.js", "utf8");
const ver = (profileSrc.match(/APP_VERSION\s*=\s*"([^"]+)"/) || [])[1] || "unknown";
const gitStatus = run("git", ["status", "-s"]).stdout.trim();
const claydenTracked = run("git", ["ls-files", "public/apps/clayden"]).stdout.trim();

log(`# MONOLITH FULL CHECK-UP REPORT (v${ver})`);
log(`Generated: ${new Date().toISOString()}`);
log("");
log("## 1. Git & Privacy State");
log(`- APP_VERSION: ${ver}`);
log(`- Clayden tracked in Git: ${claydenTracked ? "FAIL (" + claydenTracked.split(/\r?\n/).length + " files)" : "OK (0 files tracked)"}`);
log(`- Working tree changes: ${gitStatus ? gitStatus.split(/\r?\n/).length + " item(s)" : "CLEAN"}`);
if (gitStatus) log("```text\n" + gitStatus.split(/\r?\n/).slice(0, 40).join("\n") + "\n```");

// 2. Unit Tests & CI Gate (verify.mjs)
log("\n## 2. Automated Tests & CI Gate (verify.mjs)");
const verRes = run(process.execPath, ["scripts/verify.mjs"]);
const verText = (verRes.stdout || "") + "\n" + (verRes.stderr || "");
const verLines = verText.split(/\r?\n/);
const sumIdx = verLines.findIndex(l => l.includes("=== MONOLITH VERIFY SUMMARY ==="));
const failIdx = verLines.findIndex(l => l.includes("failing tests:"));
const statsLines = verLines.filter(l => /^ℹ (tests|pass|fail|skipped|duration_ms)\b/.test(l.trim()));
log(`- Exit status: ${verRes.status === 0 ? "PASS" : "FAIL (" + verRes.status + ")"}`);
if (statsLines.length) log("- Stats: " + statsLines.join(" | "));
if (sumIdx >= 0) log("```text\n" + verLines.slice(sumIdx, sumIdx + 12).join("\n") + "\n```");
if (failIdx >= 0) {
  const compactFails = [];
  for (let i = failIdx; i < (sumIdx > failIdx ? sumIdx : verLines.length); i++) {
    const l = verLines[i];
    if (/^(test at |✖ |  AssertionError|  TypeError|  Error|      at |    expected:|    actual: '[^']{0,140}'|    operator:)/.test(l)) {
      compactFails.push(l.slice(0, 220));
    }
  }
  log("### Failing Tests (compact)\n```text\n" + compactFails.slice(0, 80).join("\n") + "\n```");
}

// 3. Visual & Live Browser Audit (visual_audit.mjs)
log("\n## 3. Cross-Device Browser Audit (384px / 820px / 1440px)");
const visRes = run(process.execPath, ["scripts/visual_audit.mjs"]);
const visText = (visRes.stdout || "") + "\n" + (visRes.stderr || "");
log(`- Exit status: ${visRes.status === 0 ? "PASS" : "FAIL (" + visRes.status + ")"}`);
if (fs.existsSync("tmp/audit_report.md")) {
  const rep = fs.readFileSync("tmp/audit_report.md", "utf8");
  const summaryLine = (rep.match(/\*\*Summary:\*\*[^\n]+/) || ["(no summary)"])[0];
  log(`- ${summaryLine}`);
  const sections = rep.split(/\n(?=## |### )/);
  const flagged = sections.filter(s => !/\(CLEAN\)/.test(s) && (/^### /.test(s) || /Console Errors/i.test(s)));
  if (flagged.length) {
    log("### Non-CLEAN Visual / Console Findings\n" + flagged.join("\n\n").slice(0, 8000));
  } else {
    log("- All audited screens across Phone / Tablet / Laptop: 100% CLEAN, 0 console errors.");
  }
} else {
  log("- tmp/audit_report.md not generated:\n```text\n" + visText.slice(-1500) + "\n```");
}

// 4. ESM Import/Export & Dynamic Import Graph Audit
log("\n## 4. ESM Module Graph & Runtime Safety");
const jsFiles = walk("public/js", ".js");
const importIssues = [];
for (const file of jsFiles) {
  const src = fs.readFileSync(file, "utf8");
  const rel = path.relative(root, file).replace(/\\/g, "/");
  // Static named imports
  const reNamed = /import\s*\{([^}]+)\}\s*from\s*["'](\.[^"']+)["']/g;
  let m;
  while ((m = reNamed.exec(src)) !== null) {
    const target = path.resolve(path.dirname(file), m[2]);
    if (!fs.existsSync(target)) { importIssues.push(`[MISSING_FILE] ${rel} -> ${m[2]}`); continue; }
    const tSrc = fs.readFileSync(target, "utf8");
    const names = m[1].split(",").map(x => x.trim().split(/\s+as\s+/)[0].trim()).filter(Boolean);
    for (const name of names) {
      const hasDecl = new RegExp(`\\bexport\\s+(?:async\\s+)?(?:function|const|let|var|class)\\s+${name}\\b`).test(tSrc);
      const hasList = new RegExp(`\\bexport\\s*\\{[^}]*\\b${name}\\b`).test(tSrc);
      if (!hasDecl && !hasList) importIssues.push(`[MISSING_EXPORT] ${rel} imports "${name}" from ${m[2]}`);
    }
  }
  // Dynamic literal imports
  const reDyn = /import\(\s*["'](\.[^"']+)["']\s*\)/g;
  while ((m = reDyn.exec(src)) !== null) {
    const target = path.resolve(path.dirname(file), m[1]);
    if (!fs.existsSync(target)) importIssues.push(`[MISSING_DYN_FILE] ${rel} -> ${m[1]}`);
  }
}
log(`- Scanned JS files: ${jsFiles.length}`);
log(`- Import/export issues: ${importIssues.length}`);
if (importIssues.length) log("```text\n" + importIssues.join("\n") + "\n```");

// 5. Storage / Cloud Sync / USB Backup Coherence Matrix
log("\n## 5. Data Consistency: localStorage vs Cloud Sync vs USB Backup");
const backupSrc = fs.readFileSync("public/js/backup_usb.js", "utf8");
const syncSrc = fs.readFileSync("public/js/cloud_sync.js", "utf8") + "\n" +
  (fs.existsSync("public/js/sync_merge.js") ? fs.readFileSync("public/js/sync_merge.js", "utf8") : "");
const registrySrc = fs.existsSync("public/js/backup_registry.js") ? fs.readFileSync("public/js/backup_registry.js", "utf8") : "";
const allModSrc = jsFiles.map(f => fs.readFileSync(f, "utf8")).join("\n");

const keyMap = new Map();
const keyRe = /["'`]((?:hub_|ear_|monolith_|clayden\.|perelman\.)[a-zA-Z0-9_.-]{3,})["'`]/g;
for (const file of jsFiles) {
  const rel = path.relative(root, file).replace(/\\/g, "/");
  if (/guide\.js|daily_phrases\.js/.test(rel)) continue;
  const src = fs.readFileSync(file, "utf8");
  let m;
  while ((m = keyRe.exec(src)) !== null) {
    const k = m[1];
    if (/^(hub_|ear_)(v\d|test|shell|data|packs)/.test(k)) continue;
    if (/\.js$|\.css$|\.json$|\.webp$/.test(k)) continue;
    if (!keyMap.has(k)) keyMap.set(k, new Set());
    keyMap.get(k).add(rel.replace(/^public\/js\//, ""));
  }
}

const syncGaps = [];
const allKeysSorted = [...keyMap.keys()].sort();
for (const k of allKeysSorted) {
  const files = [...keyMap.get(k)];
  const inBackup = backupSrc.includes(k) || (k.startsWith("clayden.") && allModSrc.includes('registerBackupProvider("clayden"')) ||
    (k.startsWith("perelman.") && allModSrc.includes('registerBackupProvider("math"'));
  const inSync = syncSrc.includes(k) || (k.startsWith("clayden.") && syncSrc.includes("clayden"));
  if (!inBackup || !inSync) {
    syncGaps.push(`| \`${k}\` | ${files.slice(0, 3).join(", ")} | ${inBackup ? "YES" : "NO"} | ${inSync ? "YES" : "NO"} |`);
  }
}
log(`- Total app storage keys discovered: ${allKeysSorted.length}`);
log(`- Keys missing from Backup or Cloud Sync: ${syncGaps.length}`);
if (syncGaps.length) {
  log("| Key | Used in | USB Backup | Cloud Sync |");
  log("|---|---|---|---|");
  syncGaps.slice(0, 60).forEach(r => log(r));
}

// 6. CSS Premium Polish & Theme-Safety Scanner
log("\n## 6. CSS Visual Hygiene & Theme Safety");
const cssFiles = walk("public/css", ".css");
const cssFlags = [];
for (const file of cssFiles) {
  const rel = path.relative(root, file).replace(/\\/g, "/");
  const raw = fs.readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  for (const [, sel, body] of raw.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const s = sel.trim().replace(/\s+/g, " ");
    if (/justify-content\s*:\s*center/i.test(body) && /overflow(?:-y)?\s*:\s*auto/i.test(body)) {
      cssFlags.push(`[CLIP_RISK] ${rel} :: ${s.slice(0, 70)} (justify-content:center + overflow:auto)`);
    }
    if (!/themes\.css|fonts\.css|ambient_fx\.css/.test(rel)) {
      const hex = body.match(/#[0-9a-fA-F]{3,8}\b/g);
      if (hex && hex.length > 0 && !/var\(--/.test(body)) {
        cssFlags.push(`[RAW_HEX] ${rel} :: ${s.slice(0, 60)} -> ${[...new Set(hex)].join(", ")}`);
      }
    }
  }
}
log(`- Scanned CSS files: ${cssFiles.length}`);
log(`- Potential visual/theme flags: ${cssFlags.length}`);
if (cssFlags.length) log("```text\n" + cssFlags.slice(0, 40).join("\n") + "\n```");

// 7. Key Feature Wiring Check (v5.66 - v5.75)
log("\n## 7. Feature Wiring Check (v5.66 - v5.75)");
const checks = [
  ["Hub: Unified Books picker", "public/js/hub.js", "readers-picker"],
  ["Hub: English Studio 4 tabs", "public/js/hub.js", "english-studio"],
  ["Hub: Dual textbook icon", "public/js/hub.js", "createDualTextbookIcon"],
  ["Clayden: .zip installer", "public/js/modules/math_embed.js", "importClaydenZipToCache"],
  ["SRS: True FSRS-6 weights", "public/js/srs.js", "FSRS6_DEFAULT_WEIGHTS"],
  ["SRS: 80% Load Guard", "public/js/srs.js", "evaluateSrsLoadGuard"],
  ["SRS: 2-day Active Transfer", "public/js/srs.js", "isTrulyActive"],
  ["SRS: Collocation Extractor", "public/js/srs.js", "extractTextCollocations"],
  ["SRS: Sunday Spoken Quiz", "public/js/hub.js", "sunday-cumulative-quiz"],
  ["IELTS: 6-stage Writing Loop", "public/js/ielts.js", "writing-loop"],
  ["IELTS: Error Ledger Drill", "public/js/ielts.js", "error-ledger-drill"],
  ["IELTS: Speaking 4/3/2 Studio", "public/js/ielts.js", "speaking-432-studio"],
  ["IELTS: Listening Decode", "public/js/ielts.js", "listening-decode-drill"],
  ["Roadmap: 129 Kajabi links", "public/js/modules/roadmap.js", "roadmap-open-link"],
  ["Roadmap: Focus 80/20 toggle", "public/js/modules/roadmap.js", "roadmap-track-focus"],
  ["Pronunciation: HVPT multi-voice", "public/js/modules/pronunciation.js", "selectHvptVoiceProfile"],
  ["Pronunciation: Prosody drill", "public/js/modules/pronunciation.js", "pron-prosody-drill"],
  ["Reader: Paced Flow toggle", "public/js/app.js", "reader-flow-toggle"],
  ["Reader: Safe deferred api init", "public/js/app.js", "queueMicrotask"]
];
for (const [label, f, needle] of checks) {
  const ok = fs.existsSync(f) && fs.readFileSync(f, "utf8").includes(needle);
  log(`- [${ok ? "OK" : "MISSING"}] ${label}`);
}

fs.mkdirSync("tmp", { recursive: true });
fs.writeFileSync("tmp/full_checkup_report.md", out.join("\n") + "\n", "utf8");

console.log("=== FULL CHECK-UP COMPLETE -> tmp/full_checkup_report.md ===");
console.log(`Version: v${ver} | verify.mjs: ${verRes.status === 0 ? "PASS" : "FAIL"} | visual_audit.mjs: ${visRes.status === 0 ? "PASS" : "FAIL"}`);
console.log(`Import issues: ${importIssues.length} | Sync/Backup gaps: ${syncGaps.length} | CSS flags: ${cssFlags.length} | Clayden in Git: ${claydenTracked ? "YES!" : "NO"}`);
