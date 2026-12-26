import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const root = process.cwd();
const res = spawnSync(process.execPath, ["scripts/verify.mjs"], { encoding: "utf8", maxBuffer: 20 * 1024 * 1024 });
const out = (res.stdout || "") + "\n" + (res.stderr || "");
const lines = out.split(/\r?\n/);

// ??????? ? ??????? ?????? ?????????? ???? ? ???????
const summaryIdx = lines.findIndex(l => l.includes("failing tests:") || l.includes("=== MONOLITH VERIFY SUMMARY ==="));
console.log(lines.slice(summaryIdx >= 0 ? Math.max(0, summaryIdx - 8) : Math.max(0, lines.length - 40)).join("\n"));

if (res.status !== 0) {
  fs.mkdirSync(path.join(root, "tmp"), { recursive: true });
  const failBlock = lines.slice(summaryIdx >= 0 ? Math.max(0, summaryIdx - 10) : 0).join("\n");
  const refs = new Map();
  const re = /(?:file:\/\/\/)?([A-Za-z]:[^\s:)]+\.(?:mjs|js|css)):(\d+)/g;
  let m;
  while ((m = re.exec(failBlock)) !== null) {
    const file = m[1].replace(/\//g, path.sep);
    const lineNo = Number(m[2]);
    if (!file.toLowerCase().startsWith(root.toLowerCase())) continue;
    const rel = path.relative(root, file).replace(/\\/g, "/");
    if (!refs.has(rel)) refs.set(rel, new Set());
    refs.get(rel).add(lineNo);
  }
  const snippets = [];
  for (const [rel, lineSet] of refs.entries()) {
    try {
      const src = fs.readFileSync(path.join(root, rel), "utf8").split(/\r?\n/);
      for (const ln of [...lineSet].sort((a, b) => a - b)) {
        const from = Math.max(1, ln - 12), to = Math.min(src.length, ln + 15);
        const body = src.slice(from - 1, to).map((t, i) => (from + i === ln ? ">> " : "   ") + (from + i) + "| " + t).join("\n");
        snippets.push("=== " + rel + " (around L" + ln + ") ===\n" + body);
      }
    } catch {}
  }
  const report = [
    "MONOLITH ERROR REPORT ? " + new Date().toISOString(),
    "",
    failBlock.trim(),
    "",
    "================ REFERENCED CODE SNIPPETS ================",
    ...snippets
  ].join("\n\n");
  fs.writeFileSync(path.join(root, "tmp", "last_errors.txt"), report, "utf8");
  console.log("\n[SAVED] tmp/last_errors.txt ? ?????? ???????? ???? ???? ? ??? (?????? ?????????? ?? ?????).");
  process.exit(res.status || 1);
}
