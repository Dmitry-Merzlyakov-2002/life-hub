#!/usr/bin/env node
/*
  v5.25 MONOLITH — Atmosphere CC0 downloader.
  Zero external npm dependencies: Node 18+ fetch + node:child_process only.

  - skips an existing public/audio/ambient/<id>.mp3 BEFORE any Openverse request;
  - searches with curated primary + fallback queries and HQ scoring for 44 acoustic channels;
  - retries HTTP 429/5xx with Retry-After or exponential backoff (up to 4 attempts);
  - masters with FFmpeg: steady trim, 3 s equal-power loop seam, loudnorm and 96 kbps stereo MP3;
  - falls back to the raw source when FFmpeg is absent on PATH or in standard Windows locations.

  Examples:
    node scripts/download_ambient_cc0.mjs
    node scripts/download_ambient_cc0.mjs --channel fireplace --force --pick 2
    node scripts/download_ambient_cc0.mjs --remaster-only
    node scripts/download_ambient_cc0.mjs --dry-run
*/

import { mkdir, writeFile, access, stat, rename, unlink, copyFile, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_OUT = path.join(ROOT, "public", "audio", "ambient");
const OPENVERSE = "https://api.openverse.org/v1/audio/";
const UA = "MONOLITH-Ambient-CC0/5.25 (offline study app)";
const CC0_URL = "https://creativecommons.org/publicdomain/zero/1.0/";

export const SYNTH_ONLY_CHANNELS = Object.freeze([
  "brown_noise", "pink_noise", "white_velvet", "binaural_focus",
  "bin_sleep_25", "bin_rest_35", "bin_breath_54", "bin_create_6",
  "bin_calm_86", "bin_alpha_10", "bin_clarity_12", "bin_focus_40"
]);

let openverseTokenCache;
export async function readOpenverseToken() {
  if (openverseTokenCache !== undefined) return openverseTokenCache;
  try {
    const raw = (await readFile(path.join(os.homedir(), ".openverse_token.json"), "utf8")).replace(/^\uFEFF/, "");
    let parsed;
    try { parsed = JSON.parse(raw); } catch { parsed = raw; }
    const value = typeof parsed === "string"
      ? parsed
      : parsed?.token || parsed?.access_token || parsed?.api_token || "";
    openverseTokenCache = String(value || "").trim();
  } catch {
    openverseTokenCache = "";
  }
  return openverseTokenCache;
}

async function openverseHeaders(url) {
  const headers = { "User-Agent": UA };
  const host = new URL(String(url)).hostname;
  if (host === "api.openverse.org") {
    const token = await readOpenverseToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export const AMBIENT_SOURCE_QUERIES = Object.freeze({
  rain_window: "rain on window glass ambience stereo",
  thunderstorm: "thunderstorm heavy rain ambience",
  rain_forest: "rain in forest nature ambience",
  rain_tent: "rain on tent canvas ambience",
  ocean_waves: "ocean waves shore surf ambience",
  forest_stream: "forest stream creek water ambience",
  waterfall: "waterfall nature ambience field recording",
  rain_roof: "rain on roof metal ambience",
  underwater: "underwater bubbles ambience",

  night_forest: "night forest crickets ambience",
  morning_birds: "morning birds forest ambience",
  mountain_wind: "mountain wind pine forest ambience",
  rustling_leaves: "leaves rustling wind nature",
  winter_blizzard: "blizzard snowstorm wind ambience",
  night_owls: "owl hooting night ambience",
  frogs_pond: "frogs pond night ambience",
  summer_meadow: "summer meadow bees ambience",

  fireplace: "fireplace crackling fire ambience",
  campfire: "campfire crackling fire night",
  vinyl_crackle: "vinyl record crackle loop",
  cat_purr: "cat purring close ambience",
  wall_clock: "clock ticking room ambience",
  mech_keyboard: "mechanical keyboard typing loop",
  soft_fan: "quiet fan hum ambience",
  page_turns: "book pages turning sound",
  boiling_kettle: "boiling kettle water sound",

  cafe_ambience: "coffee shop cafe ambience murmur",
  night_train: "train interior ride ambience",
  airplane_cabin: "airplane cabin ambience",
  rain_car: "rain on car roof ambience",
  city_night: "city night traffic ambience",
  quiet_library: "quiet library room ambience",
  harbor_seagulls: "harbor seagulls ambience",
  city_tram: "tram ride city ambience",

  singing_bowl: "tibetan singing bowl meditation",
  wind_chimes: "wind chimes ambience",
  deep_pad: "ambient drone pad loop",
  temple_bells: "temple bells ambience",
  distant_thunder: "distant thunder storm ambience",
  creek_stones: "creek stones water ambience",
  bamboo_forest: "bamboo forest wind ambience",
  spaceship_hum: "spaceship engine hum ambience",
  cave_drops: "cave water drops ambience",
  desert_wind: "desert wind ambience"
});

export const AMBIENT_FALLBACK_QUERIES = Object.freeze({
  rain_window: ["rain ambience", "rain outside window"],
  thunderstorm: ["rain thunder ambience", "storm rain"],
  rain_forest: ["forest rain", "rain woodland"],
  rain_tent: ["tent rain", "camping rain"],
  ocean_waves: ["sea waves ambience", "ocean surf"],
  forest_stream: ["river stream water", "brook water"],
  waterfall: ["waterfall sound", "cascade water"],
  rain_roof: ["rain roof", "rain on metal"],
  underwater: ["underwater sound", "bubbles water"],

  night_forest: ["crickets night ambience", "night nature"],
  morning_birds: ["birds chirping nature", "dawn chorus birds"],
  mountain_wind: ["wind blowing ambience", "forest wind"],
  rustling_leaves: ["leaves wind", "tree leaves rustle"],
  winter_blizzard: ["winter wind snowstorm", "blizzard wind"],
  night_owls: ["owl night", "owl call nature"],
  frogs_pond: ["frogs croaking", "pond frogs"],
  summer_meadow: ["meadow birds insects", "summer field ambience"],

  fireplace: ["campfire crackle", "burning fire"],
  campfire: ["campfire", "fire crackle night"],
  vinyl_crackle: ["vinyl crackle", "record static"],
  cat_purr: ["cat purr", "purring cat"],
  wall_clock: ["clock tick", "ticking clock"],
  mech_keyboard: ["keyboard typing", "mechanical keyboard"],
  soft_fan: ["fan noise", "electric fan hum"],
  page_turns: ["turning pages", "paper pages"],
  boiling_kettle: ["kettle boiling", "water kettle"],

  cafe_ambience: ["cafe ambience", "restaurant background"],
  night_train: ["train travelling", "railroad train"],
  airplane_cabin: ["airplane cabin noise", "aircraft cabin"],
  rain_car: ["rain car", "rain inside car"],
  city_night: ["city traffic night", "urban night ambience"],
  quiet_library: ["library ambience", "quiet room"],
  harbor_seagulls: ["seagulls harbor", "gulls sea"],
  city_tram: ["tram city", "tram bell"],

  singing_bowl: ["singing bowl", "tibetan bowl"],
  wind_chimes: ["wind chime", "chimes wind"],
  deep_pad: ["ambient pad", "drone ambient"],
  temple_bells: ["temple bell", "bells temple"],
  distant_thunder: ["thunder distant", "thunder rumble"],
  creek_stones: ["creek water", "stream stones"],
  bamboo_forest: ["bamboo wind", "bamboo forest"],
  spaceship_hum: ["space engine hum", "spaceship sound"],
  cave_drops: ["cave drips", "water drops cave"],
  desert_wind: ["desert wind", "wind sand"]
});

const BAD_WORDS_RE = /\b(music|song|piano|guitar|drums|beat|synth|melody|jingle|intro|outro|logo|podcast|dialogue|interview|speech|talk|audiobook|scream|alarm)\b/i;
const GOOD_WORDS_RE = /\b(ambience|ambient|loop|stereo|field|nature|continuous|atmosphere|relax|binaural|recording|soundscape)\b/i;

function argValue(name, fallback = "") {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

function flag(name) {
  return process.argv.includes(name);
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function exists(file) {
  try { await access(file); return true; } catch { return false; }
}

function backoffMs(attempt) {
  return Math.min(64000, 2000 * (2 ** (attempt - 1)));
}

async function fetchWithRetry(url, { timeoutMs = 45000, attempts = 4, label = "fetch" } = {}) {
  let lastErr;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: await openverseHeaders(url),
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (response.status === 429 || response.status >= 500) {
        if (attempt >= attempts) throw new Error(`HTTP ${response.status}`);
        const rawRetry = Number(response.headers.get("retry-after"));
        const retrySec = Number.isFinite(rawRetry) && rawRetry > 0 ? Math.min(90, rawRetry) : 0;
        const waitMs = retrySec ? retrySec * 1000 : backoffMs(attempt);
        console.log(`  [${response.status}] ${label}: пауза ${Math.round(waitMs / 1000)} с (попытка ${attempt}/${attempts})...`);
        await sleep(waitMs);
        continue;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response;
    } catch (error) {
      lastErr = error;
      if (attempt < attempts) {
        const waitMs = backoffMs(attempt);
        console.log(`  [timeout/err] ${label}: ${error?.message || error} — повтор через ${Math.round(waitMs / 1000)} с...`);
        await sleep(waitMs);
      }
    }
  }
  throw lastErr || new Error(`Не удалось загрузить ${label}`);
}

function candidateAudio(item) {
  return String(item?.url || item?.audio || "");
}

function scoreCandidate(item, channel) {
  const audioUrl = candidateAudio(item);
  const title = String(item?.title || "");
  const tags = Array.isArray(item?.tags) ? item.tags.map(tag => tag?.name || "").join(" ") : "";
  const text = `${title} ${tags}`;
  const durSec = Number(item?.duration || 0) / 1000;
  const bitrate = Number(item?.bit_rate || 0);
  const sampleRate = Number(item?.sample_rate || 0);
  const channels = Number(item?.channels || item?.channel_count || 0);

  let score = 0;
  if (durSec > 0) {
    if (durSec >= 35 && durSec <= 180) score += 62;
    else if (durSec >= 20 && durSec < 35) score += 22;
    else if (durSec > 180 && durSec <= 300) score += 12;
    else if (durSec < 15) score -= 65;
    else if (durSec > 300) score -= 28;
  }

  if (/-hq\.mp3(\?|$)/i.test(audioUrl)) score += 24;
  else if (/\.mp3(\?|$)/i.test(audioUrl)) score += 16;
  else if (/\.(?:wav|flac)(\?|$)/i.test(audioUrl)) score -= 22;

  if (bitrate >= 192000) score += 22;
  else if (bitrate >= 128000) score += 15;
  else if (bitrate > 0 && bitrate < 96000) score -= 24;

  if (!sampleRate || sampleRate === 44100 || sampleRate === 48000) score += 8;
  else if (sampleRate < 32000) score -= 12;

  if (channels >= 2) score += 16;
  else if (channels === 1) score -= 24;

  if (GOOD_WORDS_RE.test(text)) score += 17;
  if (BAD_WORDS_RE.test(text)) score -= 55;
  if (/ambience|ambient|field recording|soundscape|loop/i.test(title)) score += 8;

  const words = String(channel).split("_").filter(word => word.length > 2);
  if (words.some(word => new RegExp(`\\b${word}\\b`, "i").test(text))) score += 12;
  return score;
}

async function searchOpenverse(query, channel) {
  const url = new URL(OPENVERSE);
  url.searchParams.set("q", query);
  url.searchParams.set("license", "cc0");
  url.searchParams.set("page_size", "20");
  const response = await fetchWithRetry(url, { timeoutMs: 45000, attempts: 4, label: `search:${channel}` });
  const data = await response.json();
  const results = Array.isArray(data?.results) ? data.results : [];
  return results.filter(item => {
    const license = String(item?.license || "").toLowerCase();
    const audio = candidateAudio(item);
    return license.startsWith("cc0") && /^https:\/\//i.test(audio);
  });
}

async function pickCc0(channel, pickIndex = 1) {
  const queries = [AMBIENT_SOURCE_QUERIES[channel], ...(AMBIENT_FALLBACK_QUERIES[channel] || [])].filter(Boolean);
  const seen = new Set();
  const pool = [];

  for (const query of queries) {
    try {
      const found = await searchOpenverse(query, channel);
      for (const item of found) {
        const audio = candidateAudio(item);
        if (seen.has(audio)) continue;
        seen.add(audio);
        pool.push({ item, score: scoreCandidate(item, channel) });
      }
    } catch (error) {
      console.log(`  [query:${channel}] ${query}: ${error?.message || error}`);
    }
    if (pool.filter(row => row.score >= 70).length >= Math.max(3, pickIndex)) break;
    await sleep(1100);
  }

  if (!pool.length) throw new Error(`нет CC0-аудио для канала «${channel}»`);
  pool.sort((a, b) => b.score - a.score);
  const chosen = pool[Math.min(Math.max(0, pickIndex - 1), pool.length - 1)].item;
  return {
    channel,
    url: candidateAudio(chosen),
    title: String(chosen.title || channel),
    creator: String(chosen.creator || "unknown"),
    license: String(chosen.license || "cc0"),
    licenseUrl: String(chosen.license_url || CC0_URL),
    durationSec: chosen.duration ? Math.round(Number(chosen.duration) / 1000) : 0,
    bitrateKbps: chosen.bit_rate ? Math.round(Number(chosen.bit_rate) / 1000) : 0,
    page: String(chosen.foreign_landing_url || chosen.detail_url || "")
  };
}

function rawExtension(item, contentType) {
  const type = String(contentType || "").toLowerCase();
  if (type.includes("mpeg") || type.includes("mp3")) return ".mp3";
  if (type.includes("ogg")) return ".ogg";
  if (type.includes("wav")) return ".wav";
  if (type.includes("flac")) return ".flac";
  if (type.includes("mp4") || type.includes("m4a")) return ".m4a";
  const ext = path.extname(new URL(item.url).pathname).toLowerCase();
  return [".mp3", ".ogg", ".wav", ".flac", ".m4a"].includes(ext) ? ext : ".bin";
}

async function downloadRaw(item, outDir) {
  const response = await fetchWithRetry(item.url, { timeoutMs: 75000, attempts: 4, label: `audio:${item.channel}` });
  const type = String(response.headers.get("content-type") || "");
  if (type && !/audio|octet-stream|mpeg|ogg/i.test(type)) throw new Error(`не аудио: ${type}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength < 25000) throw new Error(`слишком короткий/маленький файл (${bytes.byteLength} Б)`);
  const temp = path.join(outDir, `.ambient-raw-${item.channel}-${process.pid}${rawExtension(item, type)}`);
  await writeFile(temp, bytes);
  return temp;
}

function runProcess(command, args, { timeoutMs = 120000 } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(command, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    } catch (error) { reject(error); return; }
    let stdout = "", stderr = "", settled = false;
    const done = (error, code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error); else resolve({ code, stdout, stderr });
    };
    const timer = setTimeout(() => {
      try { child.kill("SIGKILL"); } catch { /* уже завершён */ }
      done(new Error(`timeout ${command}`));
    }, Math.max(1000, timeoutMs));
    child.stdout?.on("data", chunk => { stdout += String(chunk); });
    child.stderr?.on("data", chunk => { stderr += String(chunk); });
    child.on("error", error => done(error));
    child.on("close", code => done(null, code));
  });
}

async function commandWorks(command, args = ["-version"]) {
  try {
    const result = await runProcess(command, args, { timeoutMs: 8000 });
    return result.code === 0;
  } catch { return false; }
}

async function wingetFfmpegCandidates() {
  const roots = [process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Microsoft", "WinGet", "Packages"),
    process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.ProgramData].filter(Boolean);
  const found = [];
  for (const root of roots) {
    try {
      const entries = await readdir(root, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        if (!/^(?:Gyan\.FFmpeg|ffmpeg|FFmpeg)/i.test(entry.name)) continue;
        const packageDir = path.join(root, entry.name);
        found.push(path.join(packageDir, "bin", "ffmpeg.exe"), path.join(packageDir, "ffmpeg.exe"));
        try {
          const nested = await readdir(packageDir, { withFileTypes: true });
          for (const child of nested) if (child.isDirectory() && /^ffmpeg/i.test(child.name)) {
            found.push(path.join(packageDir, child.name, "bin", "ffmpeg.exe"));
          }
        } catch { /* каталог без вложений */ }
      }
    } catch { /* каталога нет */ }
  }
  return found;
}

export async function detectFfmpeg() {
  const candidates = [process.env.FFMPEG_PATH, "ffmpeg"];
  if (process.platform === "win32") {
    candidates.push(
      "C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe",
      "C:\\Program Files (x86)\\ffmpeg\\bin\\ffmpeg.exe",
      "C:\\ProgramData\\chocolatey\\bin\\ffmpeg.exe",
      ...(await wingetFfmpegCandidates())
    );
  } else {
    candidates.push("/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg");
  }
  for (const candidate of candidates.filter(Boolean)) {
    if (await commandWorks(candidate)) {
      const dir = path.dirname(candidate);
      const ext = path.extname(candidate);
      const probeName = path.basename(candidate).replace(/^ffmpeg/i, "ffprobe");
      const ffprobe = candidate === "ffmpeg" ? "ffprobe" : path.join(dir, probeName || `ffprobe${ext}`);
      const hasProbe = await commandWorks(ffprobe, ["-version"]);
      return { ffmpeg: candidate, ffprobe: hasProbe ? ffprobe : "" };
    }
  }
  return { ffmpeg: "", ffprobe: "" };
}

function parseFfmpegDuration(text) {
  const match = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(String(text || ""));
  if (!match) return 0;
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

async function probeDuration(tools, file) {
  if (tools.ffprobe) {
    try {
      const result = await runProcess(tools.ffprobe, ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", file], { timeoutMs: 30000 });
      const value = Number(String(result.stdout).trim());
      if (Number.isFinite(value) && value > 0) return value;
    } catch { /* попробуем ffmpeg -i */ }
  }
  try {
    const result = await runProcess(tools.ffmpeg, ["-hide_banner", "-i", file], { timeoutMs: 30000 });
    return parseFfmpegDuration(result.stderr);
  } catch { return 0; }
}

function masterFilter(durationSec) {
  const loudnorm = "loudnorm=I=-18:TP=-1.5:LRA=11";
  if (!durationSec || !Number.isFinite(durationSec)) return `[0:a]${loudnorm}[out]`;
  const skip = durationSec > 55 ? 2 : 0;
  const take = Math.min(51, Math.max(0.5, durationSec - skip));
  if (take >= 18) {
    const midEnd = (take - 3).toFixed(3);
    const tailStart = (take - 3).toFixed(3);
    const tailEnd = take.toFixed(3);
    return [
      `[0:a]atrim=start=${skip}:end=${skip + take},asetpts=PTS-STARTPTS[seg]`,
      "[seg]asplit=3[s0][s1][s2]",
      `[s0]atrim=start=3:end=${midEnd},asetpts=PTS-STARTPTS[mid]`,
      `[s1]atrim=start=${tailStart}:end=${tailEnd},asetpts=PTS-STARTPTS[tail]`,
      "[s2]atrim=start=0:end=3,asetpts=PTS-STARTPTS[head]",
      "[tail][head]acrossfade=d=3:c1=tri:c2=tri[seam]",
      `[mid][seam]concat=n=2:v=0:a=1,${loudnorm}[out]`
    ].join(";");
  }
  const fade = Math.min(0.05, Math.max(0.01, take / 20)).toFixed(3);
  return `[0:a]atrim=start=${skip}:end=${skip + take},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=${fade},afade=t=out:st=${Math.max(0, take - Number(fade)).toFixed(3)}:d=${fade},${loudnorm}[out]`;
}

async function masterFile(tools, input, output, durationSec) {
  const filter = masterFilter(durationSec);
  const args = [
    "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
    "-i", input,
    "-filter_complex", filter,
    "-map", "[out]", "-ar", "44100", "-ac", "2",
    "-c:a", "libmp3lame", "-b:a", "96k",
    output
  ];
  const result = await runProcess(tools.ffmpeg, args, { timeoutMs: 180000 });
  if (result.code !== 0) throw new Error(String(result.stderr || `ffmpeg exited ${result.code}`).trim().slice(0, 500));
}

async function replaceFile(temp, target) {
  try { await rename(temp, target); }
  catch {
    await copyFile(temp, target);
    await unlink(temp).catch(() => {});
  }
}

async function outputInfo(tools, file, fallbackDuration = 0) {
  let size = 0;
  try { size = (await stat(file)).size; } catch { /* файла нет */ }
  const duration = await probeDuration(tools, file);
  return { size, duration: duration || fallbackDuration };
}

function cc0Line(meta) {
  const creator = meta.creator || "unknown";
  const link = meta.licenseUrl || CC0_URL;
  return `creator=${creator} · CC0 ${link}${meta.page ? ` · ${meta.page}` : ""}`;
}

async function normalDownload(channel, target, { outDir, tools, pickIndex, dry }) {
  const item = await pickCc0(channel, pickIndex);
  if (dry) {
    console.log(`would download ${channel} [${item.durationSec}s, ${item.bitrateKbps}kbps]: ${item.title} · ${item.url}`);
    return false;
  }
  const raw = await downloadRaw(item, outDir);
  try {
    if (!tools.ffmpeg) {
      await replaceFile(raw, target);
      const info = await outputInfo(tools, target, item.durationSec);
      console.log(`saved ${path.relative(ROOT, target)} (${(info.size / 1024).toFixed(0)} KB · ${info.duration.toFixed(1)}s · RAW: FFmpeg не найден) · ${cc0Line(item)}`);
      return true;
    }
    const sourceDuration = await probeDuration(tools, raw) || item.durationSec;
    const tempOut = path.join(outDir, `.ambient-master-${channel}-${process.pid}.mp3`);
    await masterFile(tools, raw, tempOut, sourceDuration);
    await replaceFile(tempOut, target);
    const info = await outputInfo(tools, target, Math.max(0, sourceDuration - (sourceDuration > 18 ? 3 : 0)));
    console.log(`saved ${path.relative(ROOT, target)} (${(info.size / 1024).toFixed(0)} KB · ${info.duration.toFixed(1)}s · 44.1 kHz stereo 96 kbps) · ${cc0Line(item)}`);
    return true;
  } finally {
    await unlink(raw).catch(() => {});
    await unlink(path.join(outDir, `.ambient-master-${channel}-${process.pid}.mp3`)).catch(() => {});
  }
}

async function remasterExisting(channel, target, { outDir, tools }) {
  if (!tools.ffmpeg) throw new Error("FFmpeg не найден — remaster невозможен");
  const sourceDuration = await probeDuration(tools, target);
  const tempOut = path.join(outDir, `.ambient-remaster-${channel}-${process.pid}.mp3`);
  try {
    await masterFile(tools, target, tempOut, sourceDuration);
    await replaceFile(tempOut, target);
    const info = await outputInfo(tools, target, sourceDuration);
    console.log(`remastered ${path.relative(ROOT, target)} (${(info.size / 1024).toFixed(0)} KB · ${info.duration.toFixed(1)}s · 44.1 kHz stereo 96 kbps) · creator=local · CC0 ${CC0_URL}`);
    return true;
  } finally {
    await unlink(tempOut).catch(() => {});
  }
}

export async function main(argv = process.argv.slice(2)) {
  const getArg = (name, fallback = "") => {
    const index = argv.indexOf(name);
    return index >= 0 && argv[index + 1] ? argv[index + 1] : fallback;
  };
  const hasFlag = name => argv.includes(name);
  void getArg;
  void hasFlag;
  return runMain();
}

async function runMain() {
  const outDir = path.resolve(argValue("--out", DEFAULT_OUT));
  const dry = flag("--dry-run");
  const force = flag("--force");
  const remasterOnly = flag("--remaster-only");
  const only = argValue("--channel");
  const pickIndex = Math.max(1, Number(argValue("--pick", "1")) || 1);
  const allChannels = Object.keys(AMBIENT_SOURCE_QUERIES);
  if (only && SYNTH_ONLY_CHANNELS.includes(only)) {
    console.log(`skip ${only}: чистый Web Audio, MP3 не нужен`);
    return 0;
  }
  const channels = allChannels.filter(id => !only || id === only);
  if (!channels.length) throw new Error(`неизвестный канал: ${only}`);

  await mkdir(outDir, { recursive: true });
  const targets = new Map(channels.map(channel => [channel, path.join(outDir, `${channel}.mp3`)]));
  const tools = await detectFfmpeg();
  if (!tools.ffmpeg) console.log("FFmpeg не найден: сохраню исходные файлы без мастеринга (graceful fallback).");

  if (remasterOnly) {
    let remastered = 0;
    for (const channel of channels) {
      const target = targets.get(channel);
      if (!await exists(target)) { console.log(`skip ${channel}: файла для remaster нет`); continue; }
      try { if (await remasterExisting(channel, target, { outDir, tools })) remastered += 1; }
      catch (error) { console.error(`error ${channel}: ${error?.message || error}`); process.exitCode = 1; }
      await sleep(3500);
    }
    console.log(`done: ${remastered} remastered file(s), ${channels.length} channel(s) checked`);
    return process.exitCode || 0;
  }

  let saved = 0;
  for (const channel of channels) {
    const target = targets.get(channel);
    if (!dry && !force && await exists(target)) {
      console.log(`skip ${channel}: уже скачан (для замены: --channel ${channel} --force --pick 2)`);
      await sleep(3500);
      continue;
    }
    try {
      if (await normalDownload(channel, target, { outDir, tools, pickIndex, dry })) saved += 1;
    } catch (error) {
      console.error(`error ${channel}: ${error?.message || error}`);
      process.exitCode = 1;
    }
    await sleep(3500);
  }
  console.log(`done: ${saved} new file(s), ${channels.length} channel(s) checked`);
  return process.exitCode || 0;
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main().catch(error => {
    console.error(error?.stack || error);
    process.exitCode = 1;
  });
}

