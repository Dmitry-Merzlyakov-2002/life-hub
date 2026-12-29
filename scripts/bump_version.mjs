#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const newVer = argv.find(a => /^\d+\.\d+(?:\.\d+)?$/.test(a));
const dryRun = argv.includes("--dry-run");
const revIdx = argv.indexOf("--cache-rev");
const cacheRev = revIdx >= 0 ? argv[revIdx + 1] : "1";
const titleIdx = argv.indexOf("--title");
const releaseTitle = titleIdx >= 0 ? argv[titleIdx + 1] : "Release update";

if (!newVer) {
  console.log('Usage: node scripts/bump_version.mjs <new_ver> [--title "..."] [--cache-rev 1] [--dry-run]');
  console.log('Example: node scripts/bump_version.mjs 5.34 --title "Quick capture & Vault polish" --dry-run');
  process.exit(1);
}

const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8");
const write = (rel, txt) => {
  if (!dryRun) fs.writeFileSync(path.join(ROOT, rel), txt, "utf8");
};
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const oldVer = read("public/js/profile.js").match(/APP_VERSION\s*=\s*"([^"]+)"/)?.[1];
const swTxt = read("public/sw.js");
const oldCache = swTxt.match(/SHELL_CACHE\s*=\s*"([^"]+)"/)?.[1];
const shellBlock = swTxt.match(/SHELL_PATHS\s*=\s*\[([\s\S]*?)\]\s*;/)?.[1] || "";
const shellCount = [...shellBlock.matchAll(/"([^"]+)"/g)].length;
const newCache = `ear-shell-v${newVer.replace(/\./g, "")}-${cacheRev}`;

if (!oldVer || !oldCache) { console.error("Cannot detect current APP_VERSION or SHELL_CACHE"); process.exit(1); }
if (oldVer === newVer && oldCache === newCache) { console.log("Already at", newVer, newCache); process.exit(0); }

const report = [];
const edit = (rel, fn) => {
  const before = read(rel);
  const after = fn(before);
  if (after === before) { report.push(`  [SKIP] ${rel} (no changes)`); return; }
  const bl = before.split(/\r?\n/), al = after.split(/\r?\n/);
  const delta = al.length - bl.length;
  const info = delta > 0 ? `+${delta} lines` : `~${al.filter((l, i) => l !== bl[i]).length} lines`;
  write(rel, after);
  report.push(`  [${dryRun ? "DRY " : "EDIT"}] ${rel} (${info})`);
};

/* 1. profile.js */
edit("public/js/profile.js", s => s.replace(`APP_VERSION = "${oldVer}"`, `APP_VERSION = "${newVer}"`));

/* 2. offline.js */
edit("public/js/offline.js", s => s
  .replaceAll(oldCache, newCache)
  .replace(`APP_RELEASE = "${oldVer}"`, `APP_RELEASE = "${newVer}"`));

/* 3. sw.js */
edit("public/sw.js", s => s.replaceAll(oldCache, newCache));

/* 4. backup_usb.js */
edit("public/js/backup_usb.js", s => s.replace(`APP_VERSION = "${oldVer}"`, `APP_VERSION = "${newVer}"`));

/* 5. hub.js */
edit("public/js/hub.js", s => s.replaceAll(`MONOLITH v${oldVer}`, `MONOLITH v${newVer}`));

/* 6. guide.js (insert new section heading above previous version, preserving old version) */
edit("public/js/guide.js", s => {
  if (s.includes(`v${newVer}`)) return s;
  const m = s.match(new RegExp(`("###\\s*(\\d+)\\.(\\d+)\\.\\s*Что нового в v${esc(oldVer)}")`));
  if (!m) return s;
  const nextNum = `${m[2]}.${Number(m[3]) + 1}`;
  return s.replace(m[1], `"### ${nextNum}. Что нового в v${newVer}",\n    "- ${releaseTitle} (${newCache}).",\n    "",\n    ${m[1]}`);
});

/* 7. CURRENT_SPEC.md */
edit("CURRENT_SPEC.md", s => {
  let out = s.replace(new RegExp(`^#\\s*CURRENT_SPEC\\s*—\\s*earApp\\s*v${esc(oldVer)}`), `# CURRENT_SPEC — earApp v${newVer}`);
  if (!out.includes(`## v${newVer}`)) {
    const nl = out.includes("\r\n") ? "\r\n" : "\n";
    const block = [
      `## v${newVer} — ${releaseTitle}`,
      "",
      `- Версии: \`APP_VERSION=APP_RELEASE=${newVer}\`, \`SHELL_CACHE=${newCache}\` (${shellCount} путей); \`SHELL_PATHS\` идентичен в \`sw.js\` и \`offline.js\`, \`./data/library.json\` последним; иконки, данные, аудио, шрифты и \`daily_phrases.js\` не изменялись.`,
      ""
    ].join(nl);
    out = out.replace(new RegExp(`(## v${esc(oldVer)})`), `${block}${nl}$1`);
  }
  return out;
});

/* 8. README.md */
edit("README.md", s => {
  if (s.includes(`v${newVer}`)) return s;
  const nl = s.includes("\r\n") ? "\r\n" : "\n";
  const block = `## MONOLITH v${newVer}${nl}${nl}${releaseTitle}${nl}${nl}`;
  return s.includes(`## MONOLITH v${oldVer}`)
    ? s.replace(`## MONOLITH v${oldVer}`, `${block}## MONOLITH v${oldVer}`)
    : `${s.trimEnd()}${nl}${nl}${block}`;
});

/* 9. .github/workflows/pages.yml */
edit(".github/workflows/pages.yml", s => {
  let out = s
    .replaceAll(oldCache, newCache)
    .replaceAll(`APP_VERSION = "${oldVer}"`, `APP_VERSION = "${newVer}"`)
    .replaceAll(`APP_RELEASE = "${oldVer}"`, `APP_RELEASE = "${newVer}"`)
    .replaceAll(`MONOLITH v${oldVer}`, `MONOLITH v${newVer}`)
    .replace(/len\(sw_paths\)\s*!=\s*\d+/, `len(sw_paths) != ${shellCount}`);
  if (!out.includes(`"v${newVer}"`)) {
    out = out.replace(`"v${oldVer}", "CC0"`, `"v${oldVer}", "v${newVer}", "CC0"`);
  }
  return out;
});

/* 10. tests/core.test.mjs (update assertions only, keep historical test("v5.XX ...") names intact) */
edit("tests/core.test.mjs", s => {
  const nl = s.includes("\r\n") ? "\r\n" : "\n";
  const oldEsc = oldVer.replaceAll(".", "\\.");
  const oldCompact = oldVer.replaceAll(".", "");
  const newCompact = newVer.replaceAll(".", "");
  const newEsc = newVer.replaceAll(".", "\\.");
  return s.split(/\r?\n/).map(line => {
    let l = line.replaceAll(oldCache, newCache).replaceAll(`MONOLITH v${oldVer}`, `MONOLITH v${newVer}`).replaceAll(`MONOLITH v${oldEsc}`, `MONOLITH v${newEsc}`);
    if (!/^\s*test\(/.test(l) && /assert\./.test(l)) {
      l = l.replaceAll(`"${oldVer}"`, `"${newVer}"`).replaceAll(`"${oldEsc}"`, `"${newEsc}"`).replaceAll(`earApp v${oldEsc}`, `earApp v${newEsc}`).replaceAll(`=${oldEsc}`, `=${newEsc}`).replaceAll(`includes("${oldCompact}")`, `includes("${newCompact}")`);
    }
    return l;
  }).join(nl);
});

/* 10b. tests/v5*.test.mjs: версии и кэш в утверждениях, без исторических имён. */
const testsDir = path.join(ROOT, "tests");
if (fs.existsSync(testsDir)) {
  for (const name of fs.readdirSync(testsDir).filter(item => /^v5\d+_.*\.test\.mjs$/.test(item)).sort()) {
    const rel = `tests/${name}`;
    const before = read(rel);
    if (!before.includes(oldVer) && !before.includes(oldCache)) continue;
    edit(rel, text => {
      const nl = text.includes("\r\n") ? "\r\n" : "\n";
      return text.split(/\r?\n/).map(line => {
        /* Имена исторических тестов и ссылки на их файлы не переписываем. */
        if (/^\s*test\(/.test(line) || /tests\/v5\d+_/.test(line)) return line;
        return line.replaceAll(oldCache, newCache).replaceAll(oldVer, newVer);
      }).join(nl);
    });
  }
}

console.log(`BUMP ${oldVer} (${oldCache}) -> ${newVer} (${newCache}) | SHELL_PATHS=${shellCount}${dryRun ? " [DRY-RUN]" : ""}`);
for (const line of report) console.log(line);

