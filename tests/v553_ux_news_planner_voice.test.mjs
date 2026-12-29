












import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import {
  NEWS_JOB_BATCH_DEADLINE_MS, NEWS_JOB_CONCURRENCY, NEWS_JOB_ATTEMPT_TIMEOUT_MS,
  NEWS_JOB_TRANSLATE_TIMEOUT_MS, normalizeNewsUrlKey, parseNewsCardsResponse,
  isCleanRussianCard
} from "../public/js/modules/news.js";

const readSource = path => readFileSync(new URL("../public/" + path, import.meta.url), "utf8");
const readText = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

function shellPaths(source) {
  const block = (source.match(/const SHELL_PATHS = \[[\s\S]*?\];/) || [""])[0];
  return [...block.matchAll(/"([^"]+)"/g)].map(match => match[1]);
}
function cssBlocks(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(match => ({ selectors: match[1].split(",").map(part => part.trim()), body: match[2] }));
}
function declarations(body) {
  return Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(match => [match[1], match[2].trim()]));
}
function effectiveThemeVars(theme, mode) {
  const allowed = new Set([":root", ':root[data-mode="' + mode + '"]', ':root[data-theme="' + theme + '"]', ':root[data-theme="' + theme + '"][data-mode="' + mode + '"]']);
  const vars = {};
  for (const block of cssBlocks(readSource("css/themes.css"))) if (block.selectors.some(selector => allowed.has(selector))) Object.assign(vars, declarations(block.body));
  return vars;
}
function luminance(hex) {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  assert.ok(match, `ожидался hex-цвет, получено «${hex}»`);
  const value = Number.parseInt(match[1], 16);
  const channels = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map(channel => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}
function contrast(foreground, background) {
  const first = luminance(foreground), second = luminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

test("v5.53 NEWS: нулевой thinking и самые быстрые модели идут первыми", () => {
  const ai = readSource("js/ai_tutor.js");
  assert.ok(ai.includes("if (mode === \"fast\") return { thinkingBudget: THINKING_BUDGETS.fast };"));
  assert.ok(ai.includes("if (override === \"none\") return null;"));
  assert.match(ai, /newsThinking\s*=/, "все новостные профили без thinking");
  assert.ok(ai.includes('export const NEWS_JSON_PROVIDER_ORDER = Object.freeze(["groq", "gemini", "cohere", "openrouter"]);'));
  assert.ok(ai.includes('gemini: Object.freeze(["gemini-3-flash-preview", "gemini-2.5-flash-lite", "gemini-3.8-flash", "gemini-3.6-flash"])'));
  assert.ok(ai.includes("NEWS_ATTEMPT_TIMEOUT_MS = 16000"));
  assert.ok(ai.includes("NEWS_JSON_ATTEMPT_TIMEOUT_MS = 16000"));
  assert.ok(ai.includes("NEWS_JSON_TIER1"));
});

test("v5.53 NEWS: конвейер быстрый и не теряет карточки", () => {
  assert.ok(NEWS_JOB_CONCURRENCY >= 2 && NEWS_JOB_CONCURRENCY <= 6);
  assert.ok(NEWS_JOB_ATTEMPT_TIMEOUT_MS >= 10000 && NEWS_JOB_ATTEMPT_TIMEOUT_MS <= 25000);
  assert.ok(NEWS_JOB_BATCH_DEADLINE_MS >= 20000 && NEWS_JOB_BATCH_DEADLINE_MS <= 60000);
  assert.ok(NEWS_JOB_TRANSLATE_TIMEOUT_MS <= 16000);
  assert.equal(normalizeNewsUrlKey("https://www.Example.com/news/story/?utm_source=x&utm_medium=y"), "example.com/news/story");
  const allowed = ["https://www.example.com/news/story/?utm_source=x"];
  const cards = parseNewsCardsResponse([{ sphere: "ai", title: "Новая модель", summary: "Кратко", url: "https://EXAMPLE.com/news/story" }], [], { allowedUrls: allowed });
  assert.equal(cards.length, 1, "нормализованный URL не должен терять карточку");
  assert.equal(cards[0].url, allowed[0], "нужен точный URL кандидата");
  const byTitle = parseNewsCardsResponse([{ sphere: "ai", title: "OpenAI выпустила новую модель GPT-5 для всех", summary: "Кратко", url: "https://example.com/unknown" }], [], {
    allowedUrls: ["https://example.com/exact-story"],
    allowedCandidates: [{ title: "OpenAI выпустила новую модель GPT-5 для всех", url: "https://example.com/exact-story" }]
  });
  assert.equal(byTitle.length, 1, "близкий заголовок должен вернуть карточку");
  assert.equal(byTitle[0].url, "https://example.com/exact-story");
  const src = readSource("js/modules/news.js");
  assert.ok(src.includes("newsJobMarkSaved(leftovers)"));
  assert.ok(src.includes("(settings.autoTranslate || leftovers.length)"));
  assert.ok(src.includes("newsJobTranslateCards(cards, ai, signal)"));
});

test("v5.53 NEWS: бренды в русских карточках, но без CJK и английской прозы", () => {
  assert.equal(isCleanRussianCard({
    title: "Новая модель OpenAI получила поддержку iOS",
    summary: "OpenAI NVIDIA Gemini iOS Apple NASA GPT-5 представили новую модель",
    details: "Компании рассказали подробности."
  }), true);
  assert.equal(isCleanRussianCard({ title: "Новая модель OpenAI", summary: "OpenAI NVIDIA Gemini iOS Apple NASA GPT-5 announced a new model for everyone today", details: "Компании рассказали подробности." }), false);
  assert.equal(isCleanRussianCard({ title: "Тим Сви一二 defends" }), false);
});

test("v5.53 NEWS: метаданные, keep-alive и возобновление только оставшихся сфер", () => {
  const news = readSource("js/modules/news.js");
  for (const marker of ['recordDiagEvent("news"', '"start:" + ids.length', '"feeds:" + ranked.size', '"curate:cards"', '"done:" + newsJob.okSpheres.length']) assert.ok(news.includes(marker), marker);
  assert.ok(news.includes("startNewsKeepAlive()"));
  assert.ok(news.includes("stopNewsKeepAlive()"));
  assert.ok(news.includes("finally(() => {"), "keep-alive должен останавливаться в finally");
  assert.ok(news.includes("visibilitychange"));
  assert.ok(news.includes("resumeNewsJobOnVisible"));
  assert.ok(news.includes("if (!newsJob.running || newsJob.autoResume) return false;"));
  assert.ok(news.includes("newsJob.pendingSpheres.filter(id => !newsJob.okSpheres.includes(id))"));
  const sound = readSource("js/sound.js");
  assert.ok(sound.includes("export function startNewsKeepAlive"));
  assert.ok(sound.includes("export function stopNewsKeepAlive"));
  assert.ok(sound.includes('data-monolith-news-keepalive'));
  assert.ok(sound.includes("playback.isBookPlaying()"));
  assert.ok(sound.includes("playback.isRecording()"));
});

test("v5.53 PLANNER: двухстрочный перенос, pan-y и высота по нижней кромке", async () => {
  const css = readSource("css/modules/planner.css");
  assert.match(css, /\.planner-sphere-field\.is-magnetic > \[data-shape\]\s*\{[^}]*touch-action:\s*pan-y/);
  assert.match(css, /\.planner-rollover-row\s*\{[^}]*flex-direction:\s*column/);
  assert.match(css, /\.planner-rollover-actions\s*\{[^}]*justify-content:\s*flex-end[^}]*gap:\s*8px/);
  assert.match(css, /\.planner-rollover-today,\s*\.planner-rollover-cancel\s*\{[^}]*flex:\s*0 0 auto/);
  assert.match(css, /\.planner-root\s*\{[^}]*padding:[^;]*env\(safe-area-inset-bottom\)/);
  const js = readSource("js/modules/planner.js");
  assert.ok(js.includes('class: "planner-rollover-main"'));
  assert.ok(js.includes('class: "planner-rollover-actions"'));
  assert.ok(js.includes("Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 10"));
  /* v5.83: высоту поля задаёт раскладка свободного дрейфа — все сферы обязаны помещаться внутри. */
  const { plannerFloatLayout } = await import("../public/js/modules/planner.js");
  const layout = plannerFloatLayout(Array(12).fill(56), { width: 340, minHeight: 360 });
  assert.ok(layout.height >= 360);
  assert.ok(layout.items.every(item => item.y - item.r >= 0 && item.y + item.r <= layout.height));
});

test("v5.53 VOICE: ошибки, прогрев микрофона и открытое превью", () => {
  const js = readSource("js/quick_capture.js");
  assert.ok(js.includes('rec.lang = "ru-RU"'));
  assert.ok(js.includes("rec.maxAlternatives = 1"));
  assert.ok(js.includes("rec.interimResults = true"));
  assert.ok(js.includes("rec.continuous = false"));
  assert.ok(js.includes('"Нет доступа к микрофону — разрешите его в настройках сайта Chrome"'));
  assert.ok(js.includes('"Микрофон занят или недоступен"'));
  assert.ok(js.includes('"Для голосового ввода нужен интернет"'));
  assert.ok(js.includes('"Речь не распознана — попробуйте ещё раз"'));
  assert.ok(js.includes('"Голосовой ввод недоступен (" + code + ")"'));
  assert.ok(js.includes("deps.diag?.(\"voice\", \"err\""));
  assert.ok(js.includes("getUserMedia"));
  assert.ok(js.includes("track.stop()"));
  assert.ok(js.includes("pausePlaybackForVoice"));
  assert.ok(js.includes('micBtn.setAttribute("aria-pressed", "true")'));
  assert.ok(js.includes('input.placeholder = "Слушаю… скажите трату, дело или заметку"'));
  assert.ok(js.includes("if (state.listening) { render(); return; }"));
  const hub = readSource("js/hub.js");
  assert.ok(hub.includes("playback,"));
  assert.ok(hub.includes("diag: recordDiagEvent,"));
  assert.match(readSource("css/hub.css"), /\.hub-quick-mic\s*\{[\s\S]*?width:\s*44px[\s\S]*?height:\s*44px/);
});

test("v5.53 TYPOGRAPHY: editorial-light использует общие метрики Inter", () => {
  const themes = readSource("css/themes.css");
  const block = /:root\[data-theme="editorial-light"\]\s*\{[^}]*--fw-screen:\s*700;\s*--ls-screen:\s*0;[^}]*\}/.exec(themes);
  assert.ok(block, "editorial-light должен иметь --fw-screen:700 и --ls-screen:0");
  assert.ok(!themes.includes("--ls-screen: -0.03em"));
  assert.ok(!themes.includes(':root[data-theme="editorial-light"] :is(h1, h2) { letter-spacing: -0.02em; }'));
  assert.match(readSource("css/fonts.css"), /font-family:\s*'Inter'/);
  assert.match(readSource("css/hub.css"), /--app-font:\s*"Inter"/);
});

test("v5.53 CI: 12 палитр WCAG AA, 119 путей и Zero-XSS", () => {
  const pairs = [["--text", "--bg"], ["--text", "--surface"], ["--muted", "--surface"], ["--warn", "--surface-raised"], ["--on-accent", "--accent-fill"], ["--ai-ok", "--surface"]];
  let checked = 0;
  for (const theme of ["rammstein", "rusty-parchment", "rusty-lake", "midnight-glow", "editorial-light", "stalker-pda"]) {
    for (const mode of ["light", "dark"]) {
      const vars = effectiveThemeVars(theme, mode);
      for (const [foreground, background] of pairs) {
        assert.ok(vars[foreground] && vars[background], `${theme}/${mode}: нет ${foreground} или ${background}`);
        const ratio = contrast(vars[foreground], vars[background]);
        assert.ok(ratio >= 4.5, `${theme}/${mode}: ${foreground} на ${background} = ${ratio.toFixed(2)} < 4.5`);
        checked += 1;
      }
    }
  }
  assert.equal(checked, 72);
  const sw = shellPaths(readSource("sw.js")), offline = shellPaths(readSource("js/offline.js"));
  assert.equal(sw.length, 119);
  assert.deepEqual(sw, offline);
  assert.equal(sw[sw.length - 1], "./data/library.json");
  const cssRoot = new URL("../public/css/", import.meta.url);
  const cssFiles = readdirSync(cssRoot, { recursive: true }).filter(name => String(name).endsWith(".css")).map(name => String(name).replace(/\\/g, "/"));
  for (const name of cssFiles) {
    const css = readSource("css/" + name);
    assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, `${name}: баланс {}`);
    assert.ok(!css.includes("system-ui"), `${name}: без raw system-ui`);
    assert.doesNotMatch(css, /(?:button|btn|tab|-tab|chip|pill)[^{}{\n]*\{[^{}]*background(?:-color)?:\s*var\(--accent\)\s*;/i, `${name}: accent-fill`);
  }
  const jsRoot = new URL("../public/js/", import.meta.url);
  for (const name of readdirSync(jsRoot, { recursive: true }).filter(item => String(item).endsWith(".js"))) {
    const raw = readSource("js/" + String(name).replace(/\\/g, "/"));
    assert.doesNotMatch(raw, /innerHTML|outerHTML|insertAdjacentHTML|eval\(|new Function|document\.write/, `${name}: Zero-XSS в сыром тексте`);
    assert.doesNotMatch(raw, /\(\?<[=!]/, `${name}: без lookbehind`);
  }
  const swRaw = readSource("sw.js");
  assert.doesNotMatch(swRaw, /innerHTML|outerHTML|insertAdjacentHTML|eval\(|new Function|document\.write/);
  assert.doesNotMatch(swRaw, /\(\?<[=!]/);
});

test("v5.53 DOCS: версия, README fences и CURRENT_SPEC на байте 0", () => {
  const version = /APP_VERSION = "([^"]+)"/.exec(readSource("js/profile.js"))[1];
  assert.equal(version, "5.83");
  const offline = readSource("js/offline.js");
  const shell = /SHELL_CACHE = "([^"]+)"/.exec(offline)[1];
  assert.equal(shell, "ear-shell-v583-1");
  assert.ok(offline.includes(`APP_RELEASE = "${version}"`));
  assert.ok(readSource("sw.js").includes(`SHELL_CACHE = "${shell}"`));
  assert.ok(readSource("js/backup_usb.js").includes(`APP_VERSION = "${version}"`));
  assert.ok(readSource("js/hub.js").includes(`MONOLITH v${version}`));
  assert.ok(readSource("js/guide.js").includes("v5.53"));
  assert.ok(readText(".github/workflows/pages.yml").includes(`MONOLITH v${version}`));
  const readme = readText("README.md");
  assert.equal((readme.match(/```/g) || []).length % 2, 0);
  assert.ok(readme.includes(`## MONOLITH v${version}`));
  const spec = readText("CURRENT_SPEC.md");
  assert.ok(spec.startsWith(`# CURRENT_SPEC — earApp v${version}`));
  assert.ok(spec.includes(`SHELL_CACHE=${shell}`));
  assert.ok(spec.includes(`APP_RELEASE=${version}`));
  assert.ok(spec.includes("DATA_CACHE=ear-data-v551-1"));
});



























