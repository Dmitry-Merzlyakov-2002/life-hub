#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8");
const exists = rel => fs.existsSync(path.join(ROOT, rel));

const MODULES = {
  hub: [
    "public/index.html", "public/js/hub.js", "public/css/hub.css",
    "public/js/storage.js", "public/js/back_nav.js", "public/js/module_settings.js"
  ],
  planner: [
    "public/js/modules/planner.js", "public/css/modules/planner.css",
    "public/js/time.js", "public/js/module_settings.js"
  ],
  habits: [
    "public/js/modules/habits.js", "public/css/modules/habits.css",
    "public/js/time.js"
  ],
  roadmap: [
    "public/js/modules/roadmap.js", "public/css/modules/roadmap.css",
    "public/js/time.js"
  ],
  expenses: [
    "public/js/modules/expenses.js", "public/css/modules/expenses.css",
    "public/js/time.js", "public/js/cloud_sync.js"
  ],
  ru_reader: [
    "public/js/modules/ru_reader.js", "public/css/modules/ru_reader.css",
    "public/js/playback_controller.js"
  ],
  translator: [
    "public/js/modules/translator.js", "public/css/modules/translator.css",
    "public/js/packs.js"
  ],
  pronunciation: [
    "public/js/modules/pronunciation.js", "public/js/modules/pronunciation_data.js",
    "public/css/modules/pronunciation.css", "public/js/packs.js"
  ],
  notes: [
    "public/js/modules/notes.js", "public/css/modules/notes.css",
    "public/js/crypto_local.js", "public/js/module_settings.js"
  ],
  vault: [
    "public/js/modules/vault.js", "public/css/modules/vault.css",
    "public/js/vault_files.js", "public/js/crypto_local.js"
  ],
  news: [
    "public/js/modules/news.js", "public/css/modules/news.css",
    "public/js/module_settings.js"
  ],
  inspiration: [
    "public/js/modules/inspiration.js", "public/css/modules/inspiration.css"
  ],
  math: [
    "public/js/modules/math_embed.js", "public/css/modules/math_embed.css",
    "public/apps/math/index.html", "public/apps/math/css/app.css"
  ],
  atmosphere: [
    "public/js/ambient_fx.js", "public/js/ambient.js", "public/js/ambience_catalog.js",
    "public/js/sound.js", "public/js/sound_controls.js", "public/js/playback_controller.js",
    "public/css/ambient_fx.css"
  ],
  ai: [
    "public/js/ai_tutor.js", "public/css/ai_tutor.css"
  ],
  reader_en: [
    "public/js/app.js", "public/js/reader.js", "public/js/reading.js",
    "public/js/audio.js", "public/js/library.js", "public/js/dictionary.js",
    "public/css/reader.css", "public/css/reading.css", "public/css/dictionary.css"
  ],
  srs: [
    "public/js/srs.js", "public/css/srs.css"
  ],
  ielts: [
    "public/js/ielts.js", "public/css/ielts.css"
  ],
  profile: [
    "public/js/profile.js", "public/js/zone.js", "public/css/profile.css", "public/css/zone.css"
  ],
  sync: [
    "public/js/cloud_sync.js", "public/js/sync_merge.js",
    "public/js/backup_usb.js", "public/js/backup_registry.js"
  ],
  shell: [
    "public/index.html", "public/sw.js", "public/js/offline.js", "public/js/packs.js",
    "public/js/ui_select.js", "public/js/ui_icons.js", "public/css/themes.css", "public/css/layout.css"
  ]
};

const SHARED_STUBS = [
  "public/js/storage.js", "public/js/ui_icons.js", "public/js/ui_select.js",
  "public/js/cloud_sync.js", "public/js/backup_registry.js", "public/js/habit_icons.js",
  "public/js/offline.js"
];

const argv = process.argv.slice(2);
if (!argv.length || argv.includes("list") || argv.includes("--help") || argv.includes("-h")) {
  console.log("Usage: node scripts/pack.mjs <mod1> [mod2 ...] [--with-tests] [--with-ci] [--out <file>]\n");
  console.log("Available modules:");
  for (const [name, files] of Object.entries(MODULES)) {
    const kb = files.reduce((s, f) => s + (exists(f) ? fs.statSync(path.join(ROOT, f)).size : 0), 0) / 1024;
    console.log(`  ${name.padEnd(15)} ${kb.toFixed(1).padStart(6)} KB  (${files.length} files)`);
  }
  process.exit(0);
}

const flags = new Set();
const selected = [];
let outOverride = null;
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === "--out") { outOverride = argv[++i]; continue; }
  if (argv[i].startsWith("--")) { flags.add(argv[i]); continue; }
  if (!MODULES[argv[i]]) {
    console.error(`Unknown module: ${argv[i]}. Run 'node scripts/pack.mjs list'.`);
    process.exit(1);
  }
  selected.push(argv[i]);
}
if (!selected.length) { console.error("No module specified."); process.exit(1); }

const ver = read("public/js/profile.js").match(/APP_VERSION\s*=\s*"([^"]+)"/)?.[1] || "dev";
const fullFiles = new Set();
for (const mod of selected) {
  for (const f of MODULES[mod]) if (exists(f)) fullFiles.add(f);
  if (mod === "math") {
    const mathJsDir = path.join(ROOT, "public/apps/math/js");
    if (fs.existsSync(mathJsDir)) {
      for (const n of fs.readdirSync(mathJsDir).filter(x => x.endsWith(".js")).sort()) {
        fullFiles.add(`public/apps/math/js/${n}`);
      }
    }
  }
}
fullFiles.add("public/sw.js");

const chunks = [];
const lineBlock = (rel, text) => {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const numbered = lines.map((l, i) => (i === 0 || (i + 1) % 5 === 0) ? `${i + 1}| ${l}` : l).join("\n");
  return `===== FILE: ${rel} (${lines.length} lines) =====\n${numbered}\n===== END FILE: ${rel} =====`;
};

/* Recent CURRENT_SPEC.md (top 3 releases only) */
{
  const lines = read("CURRENT_SPEC.md").replace(/\r\n/g, "\n").split("\n");
  let headings = 0, cut = lines.length;
  for (let i = 0; i < lines.length; i++) {
    if (/^##\s+/.test(lines[i])) { headings++; if (headings > 3) { cut = i; break; } }
  }
  chunks.push(`===== FILE: CURRENT_SPEC.md (recent ${cut} of ${lines.length} lines) =====\n${lines.slice(0, cut).join("\n")}\n[... historical spec omitted ...]\n===== END FILE: CURRENT_SPEC.md =====`);
}

if (flags.has("--with-ci")) {
  chunks.push(lineBlock(".github/workflows/pages.yml", read(".github/workflows/pages.yml")));
}

for (const rel of fullFiles) chunks.push(lineBlock(rel, read(rel)));

/* Exports-only stubs of shared helpers not already packed in full */
const stubLines = ["===== SHARED CONTRACTS (EXPORTS ONLY) ====="];
for (const rel of SHARED_STUBS) {
  if (fullFiles.has(rel) || !exists(rel)) continue;
  const ex = read(rel).replace(/\r\n/g, "\n").split("\n")
    .map((l, i) => ({ n: i + 1, l }))
    .filter(x => /^\s*export\s+(?:async\s+)?(?:function|const|class|let)\b/.test(x.l))
    .map(x => `  ${x.n}| ${x.l.trim().slice(0, 140)}`);
  if (ex.length) stubLines.push(`-- ${rel} --`, ...ex);
}
chunks.push(stubLines.join("\n"));

/* Optional filtered tests */
if (flags.has("--with-tests")) {
  const keywords = selected.map(s => s.replace("_", "|")).join("|");
  const kwRe = new RegExp(keywords, "i");
  const tLines = read("tests/core.test.mjs").replace(/\r\n/g, "\n").split("\n");
  const matched = [];
  for (let i = 0; i < tLines.length; i++) {
    if (/^\s*test\(/.test(tLines[i]) && kwRe.test(tLines[i])) {
      let end = i + 1;
      while (end < tLines.length && !/^\s*test\(/.test(tLines[end])) end++;
      matched.push(`// lines ${i + 1}..${end}`, ...tLines.slice(i, end));
      i = end - 1;
    }
  }
  if (matched.length) chunks.push(`===== FILTERED TESTS (${selected.join(", ")}) =====\n${matched.join("\n")}`);
  for (const mod of selected) {
    const dedicated = `tests/${mod}.test.mjs`;
    if (exists(dedicated)) chunks.push(lineBlock(dedicated, read(dedicated)));
  }
}

const header = `===== MONOLITH v${ver} MODULAR PACK: ${selected.join(" + ")} =====\n` +
  `Files included in full (${fullFiles.size}): ${[...fullFiles].join(", ")}\n`;
const payload = header + "\n" + chunks.join("\n\n") + "\n===== END PACK =====\n";

const outPath = outOverride
  ? path.resolve(ROOT, outOverride)
  : path.join(ROOT, "tmp", `pack_${selected.join("_")}_v${ver.replace(/\./g, "_")}.txt`);
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, payload, "utf8");

const bytes = Buffer.byteLength(payload, "utf8");
console.log(`PACK OK -> ${path.relative(ROOT, outPath)}`);
console.log(`Size: ${(bytes / 1024).toFixed(1)} KB | Est. tokens: ~${Math.round(bytes / 2.8)} | Full files: ${fullFiles.size}`);