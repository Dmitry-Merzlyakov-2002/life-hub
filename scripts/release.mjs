import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MAX_DOWNLOAD_AGE_MS = 12 * 60 * 60 * 1000;

const FORBIDDEN_ZIP_ENTRIES = [
  /^public\/(?:data|audio|fonts|icons)\//i,
  /^public\/apps\/clayden\//i,
  /^public\/js\/vendor\//i,
  /(?:^|\/)daily_phrases\.js$/i
];

function run(cmd, args, opts = {}) {
  return spawnSync(cmd, args, {
    cwd: ROOT,
    encoding: "utf8",
    stdio: opts.capture ? "pipe" : "inherit"
  });
}

function fail(msg) {
  console.error(`\n[FAIL] ${msg}`);
  process.exit(1);
}

function findLatestZip(explicitZip) {
  if (explicitZip) {
    const abs = path.resolve(ROOT, explicitZip);
    if (!fs.existsSync(abs)) fail(`Архив не найден: ${abs}`);
    return { abs, inRoot: path.dirname(abs) === ROOT };
  }

  const rootZips = fs.readdirSync(ROOT)
    .filter(n => /^release_.*\.zip$/i.test(n))
    .map(n => ({ abs: path.join(ROOT, n), mtime: fs.statSync(path.join(ROOT, n)).mtimeMs, inRoot: true }))
    .sort((a, b) => b.mtime - a.mtime);

  if (rootZips.length) return rootZips[0];

  const dlDir = path.join(os.homedir(), "Downloads");
  if (fs.existsSync(dlDir)) {
    const now = Date.now();
    const dlZips = fs.readdirSync(dlDir)
      .filter(n => /^release_.*\.zip$/i.test(n))
      .map(n => ({ abs: path.join(dlDir, n), mtime: fs.statSync(path.join(dlDir, n)).mtimeMs, inRoot: false }))
      .filter(z => now - z.mtime <= MAX_DOWNLOAD_AGE_MS)
      .sort((a, b) => b.mtime - a.mtime);

    if (dlZips.length) return dlZips[0];
  }

  return null;
}

function inspectAndUnzip(zipInfo) {
  const ageMin = Math.max(0, Math.round((Date.now() - fs.statSync(zipInfo.abs).mtimeMs) / 60000));
  console.log(`\n[1/4] Архив: ${zipInfo.abs} (${ageMin} мин назад)`);

  const list = run("tar", ["-tf", zipInfo.abs], { capture: true });
  if (list.status !== 0) {
    fail(`Не удалось прочитать список файлов архива через tar:\n${list.stderr || list.stdout}`);
  }

  const entries = (list.stdout || "")
    .split(/\r?\n/)
    .map(s => s.trim().replace(/\\/g, "/"))
    .filter(Boolean);

  if (!entries.length) fail("Архив пустой.");

  for (const entry of entries) {
    if (entry.startsWith("/") || /^[a-zA-Z]:/.test(entry) || entry.split("/").includes("..")) {
      fail(`Небезопасный путь в архиве: ${entry}`);
    }
    if (FORBIDDEN_ZIP_ENTRIES.some(re => re.test(entry))) {
      fail(`Запрещённый файл в архиве: ${entry}`);
    }
    /* v5.82: новый public/*.js|css ломает замороженный SHELL_PATHS=119. */
    if (/^public\/.+\.(?:js|css)$/i.test(entry) && !fs.existsSync(path.join(ROOT, entry))) {
      fail(`Новый .js/.css внутри public/ нарушит SHELL_PATHS=119: ${entry}. Добавь файл в SHELL_PATHS или убери его из архива.`);
    }
  }

  const fileEntries = entries.filter(e => !e.endsWith("/"));
  console.log(`      Проверено файлов в архиве: ${fileEntries.length} (запрещённых нет)`);

  const ext = run("tar", ["-xf", zipInfo.abs, "-C", ROOT]);
  if (ext.status !== 0) fail("Ошибка распаковки архива.");
  console.log("      Распаковано успешно.");
}

const args = process.argv.slice(2);
if (args.includes("-h") || args.includes("--help")) {
  console.log('Использование: node scripts/release.mjs ["Commit message"] [--zip=path] [--skip-unzip] [--no-push]');
  console.log('Пример: node scripts/release.mjs "Release v5.56: News 2.0 on Cloudflare Worker"');
  console.log('Только распаковать и проверить: node scripts/release.mjs --no-push');
  process.exit(0);
}

let skipUnzip = false;
let noPush = false;
let explicitZip = "";
const msgParts = [];

for (const arg of args) {
  if (arg === "--skip-unzip") skipUnzip = true;
  else if (arg === "--no-push") noPush = true;
  else if (arg.startsWith("--zip=")) explicitZip = arg.slice(6);
  else msgParts.push(arg);
}

const commitMsg = msgParts.join(" ").trim();

if (!skipUnzip) {
  const zipInfo = findLatestZip(explicitZip);
  if (!zipInfo) {
    fail("Свежий release_*.zip не найден ни в папке репо, ни в Downloads (за 12 ч). Укажи --zip=... или --skip-unzip.");
  }
  inspectAndUnzip(zipInfo);
} else {
  console.log("\n[1/4] Распаковка пропущена (--skip-unzip).");
}

console.log("\n[2/4] Проверка scripts/verify.mjs ...");
const verify = run(process.execPath, [path.join(ROOT, "scripts", "verify.mjs")]);
if (verify.status !== 0) {
  fail("verify.mjs нашёл ошибки. Коммит и пуш отменены — исправь тесты и повтори с --skip-unzip.");
}

console.log("\n[3/4] Очистка tmp/ и корневых release_*.zip ...");
fs.rmSync(path.join(ROOT, "tmp"), { recursive: true, force: true });
for (const name of fs.readdirSync(ROOT)) {
  if (/^release_.*\.zip$/i.test(name)) {
    fs.rmSync(path.join(ROOT, name), { force: true });
    console.log(`      Удалён корневой архив: ${name}`);
  }
}

console.log("\n[4/4] Git статус:");
run("git", ["status", "-s"]);

if (noPush || !commitMsg) {
  console.log('\n[OK] Верификация пройдена. Чтобы запушить, запусти:\n     node scripts/release.mjs --skip-unzip "Release vX.XX: ..."');
  process.exit(0);
}

const porcelain = run("git", ["status", "--porcelain"], { capture: true });
if (!(porcelain.stdout || "").trim()) {
  console.log("\n[OK] Изменений для коммита нет.");
  process.exit(0);
}

if (run("git", ["add", "-A"]).status !== 0) fail("git add -A завершился с ошибкой.");
if (run("git", ["commit", "-m", commitMsg]).status !== 0) fail("git commit завершился с ошибкой.");
if (run("git", ["push"]).status !== 0) fail("git push завершился с ошибкой.");

console.log("\n[OK] Релиз проверен, закоммичен и отправлен на GitHub!");


