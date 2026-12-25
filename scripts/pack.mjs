import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const BASE_FILES = [
  ".github/workflows/pages.yml",
  "CURRENT_SPEC.md",
  "README.md",
  "public/sw.js",
  "public/js/offline.js",
  "public/js/profile.js",
  "public/js/backup_usb.js",
  "public/js/guide.js",
  "public/js/hub.js"
];

const PRESETS = {
  news: [
    "public/js/module_settings.js",
    "public/js/ai_tutor.js",
    "public/js/sound.js",
    "public/js/cloud_sync.js",
    "public/js/sync_merge.js",
    "public/js/modules/news.js",
    "public/css/modules/news.css",
    "public/css/hub.css"
  ],
  weather: [
    "public/index.html",
    "public/js/module_settings.js",
    "public/js/ui_icons.js",
    "public/js/cloud_sync.js",
    "public/js/sync_merge.js",
    "public/css/themes.css",
    "public/css/layout.css",
    "public/css/hub.css"
  ],
  ui: [
    "public/js/quick_capture.js",
    "public/js/ui_icons.js",
    "public/js/modules/vault.js",
    "public/js/modules/notes.js",
    "public/js/modules/planner.js",
    "public/css/themes.css",
    "public/css/layout.css",
    "public/css/hub.css",
    "public/css/modules/vault.css",
    "public/css/modules/notes.css",
    "public/css/modules/planner.css"
  ],
  reader: [
    "public/index.html",
    "public/js/app.js",
    "public/js/storage.js",
    "public/js/srs.js",
    "public/js/audio.js",
    "public/js/packs.js",
    "public/js/ui_icons.js",
    "public/css/themes.css",
    "public/css/layout.css"
  ],
  copy: [
    "public/index.html",
    "public/js/packs.js",
    "public/js/ai_tutor.js",
    "public/js/cloud_sync.js",
    "public/js/modules/vault.js",
    "public/js/modules/notes.js"
  ]
};

const FORBIDDEN = [
  /^public\/(?:data|audio|fonts|icons)\//i,
  /^public\/js\/vendor\//i,
  /(?:^|\/)daily_phrases\.js$/i
];

function normRel(p) {
  return String(p || "").replace(/\\/g, "/").replace(/^\.\//, "");
}

function isForbidden(rel) {
  return FORBIDDEN.some(re => re.test(rel));
}

function addIfExists(set, rel) {
  const clean = normRel(rel);
  if (!clean || isForbidden(clean)) return false;
  const abs = path.join(ROOT, clean);
  if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
    set.add(clean);
    return true;
  }
  return false;
}

const args = process.argv.slice(2);
if (!args.length || args.includes("-h") || args.includes("--help")) {
  console.log("Использование: node scripts/pack.mjs <имя_пака> [пресеты_или_файлы...] [--no-tests] [--tests=regex]");
  console.log("Пресеты:", Object.keys(PRESETS).join(", "));
  console.log("Пример: node scripts/pack.mjs v556 news");
  console.log("Пример: node scripts/pack.mjs v558 reader srs public/js/quick_capture.js");
  process.exit(0);
}

let includeTests = true;
let testFilter = null;
const positional = [];

for (const arg of args) {
  if (arg === "--no-tests") {
    includeTests = false;
  } else if (arg.startsWith("--tests=")) {
    testFilter = new RegExp(arg.slice(8), "i");
  } else {
    positional.push(arg);
  }
}

const rawTag = positional.shift() || "pack";
const tag = rawTag.replace(/[^a-zA-Z0-9._-]+/g, "_");
const fileSet = new Set();

for (const f of BASE_FILES) addIfExists(fileSet, f);

for (const item of positional) {
  if (PRESETS[item]) {
    for (const f of PRESETS[item]) addIfExists(fileSet, f);
    continue;
  }
  if (addIfExists(fileSet, item)) continue;
  const shortHits = [
    addIfExists(fileSet, `public/js/modules/${item}.js`),
    addIfExists(fileSet, `public/css/modules/${item}.css`),
    addIfExists(fileSet, `public/js/${item}.js`),
    addIfExists(fileSet, `public/css/${item}.css`)
  ];
  if (!shortHits.some(Boolean)) {
    console.warn(`[WARN] Не найдено: ${item}`);
  }
}

let testCount = 0;
if (includeTests) {
  const testsDir = path.join(ROOT, "tests");
  if (fs.existsSync(testsDir)) {
    const testFiles = fs.readdirSync(testsDir)
      .filter(name => name.endsWith(".mjs"))
      .filter(name => !testFilter || testFilter.test(name))
      .sort();
    for (const name of testFiles) {
      if (addIfExists(fileSet, `tests/${name}`)) testCount += 1;
    }
  }
}

const files = [...fileSet];
const out = [
  `===== MONOLITH PACK: ${tag} | files=${files.length} (tests=${testCount}) =====`
];

for (const rel of files) {
  const content = fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
  out.push(`===== FILE: ${rel} =====`, content, `===== END FILE: ${rel} =====`);
}
out.push("===== END PACK =====");

const tmpDir = path.join(ROOT, "tmp");
fs.mkdirSync(tmpDir, { recursive: true });
const dst = path.join(tmpDir, `pack_${tag}.txt`);
fs.writeFileSync(dst, out.join("\n\n"), "utf8");

const kb = (fs.statSync(dst).size / 1024).toFixed(1);
console.log(`[OK] tmp/pack_${tag}.txt | ${kb} KB | файлов: ${files.length} (из них тестов: ${testCount})`);
