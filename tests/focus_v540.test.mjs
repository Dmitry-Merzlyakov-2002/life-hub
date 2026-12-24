import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import {
  FOCUS_AUTOPLAY_LS, FOCUS_EVENT, FOCUS_LOG_LS, FOCUS_PRESETS, FOCUS_STATE_LS,
  clampFocusMinutes, computeFocusSnapshot, createFocusSession, formatFocusClock,
  formatFocusTodaySummary, normalizeFocusAutoplay, pauseFocusSession, readTodayFocusStats,
  recordFocusCompletion, renderMonolithCrystalSvg, resolveStudyAutoplayMix,
  resumeFocusSession, writeFocusAutoplay, writeFocusCompletion
} from "../public/js/ambient_fx.js";
import { UI_TYPES, uiPlan } from "../public/js/sound.js";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

class FakeNode {
  constructor(tagName, namespaceURI) {
    this.tagName = tagName;
    this.namespaceURI = namespaceURI;
    this.attributes = {};
    this.children = [];
  }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  append(...nodes) { this.children.push(...nodes); }
}

function fakeDocument() {
  const calls = [];
  return {
    calls,
    createElementNS(namespaceURI, tagName) {
      calls.push({ namespaceURI, tagName });
      return new FakeNode(tagName, namespaceURI);
    },
    createElement() { throw new Error("renderMonolithCrystalSvg must use createElementNS only"); }
  };
}

function walk(node) {
  return [node, ...node.children.flatMap(child => walk(child))];
}

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: key => data.has(key) ? data.get(key) : null,
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: key => data.delete(key)
  };
}

test("v5.40 focus constants and presets keep their public contract", () => {
  assert.equal(FOCUS_STATE_LS, "hub_focus_state_v1");
  assert.equal(FOCUS_LOG_LS, "hub_focus_log_v1");
  assert.equal(FOCUS_AUTOPLAY_LS, "hub_focus_autoplay_v1");
  assert.equal(FOCUS_EVENT, "hub:focuschange");
  assert.deepEqual(FOCUS_PRESETS, [
    { id: "25_5", workMin: 25, breakMin: 5, label: "25 / 5" },
    { id: "50_10", workMin: 50, breakMin: 10, label: "50 / 10" },
    { id: "custom", workMin: 35, breakMin: 5, label: "Своё" }
  ]);
  assert.equal(Object.isFrozen(FOCUS_PRESETS), true);
});

test("v5.40 minutes clamp to 10..120 and clock formatting is calm and exact", () => {
  assert.equal(clampFocusMinutes(undefined), 25);
  assert.equal(clampFocusMinutes("bad"), 25);
  assert.equal(clampFocusMinutes(1), 10);
  assert.equal(clampFocusMinutes(999), 120);
  assert.equal(clampFocusMinutes(34.6), 35);
  assert.equal(formatFocusClock(0), "00:00");
  assert.equal(formatFocusClock(1), "00:01");
  assert.equal(formatFocusClock(90 * 60000), "90:00");
  assert.equal(formatFocusClock(120 * 60000), "120:00");
  assert.equal(formatFocusClock(-500), "00:00");
});

test("v5.40 session snapshots are Date.now-based and preserve the idle shape", () => {
  assert.deepEqual(computeFocusSnapshot(null), {
    active: false, phase: "idle", remainingMs: 0, elapsedMs: 0, totalMs: 0,
    progress: 0, clock: "00:00", finished: false, paused: false
  });
  const start = 1_000_000;
  const session = createFocusSession({ presetId: "25_5", workMin: 25, breakMin: 5, now: start });
  const initial = computeFocusSnapshot(session, start);
  assert.equal(initial.active, true);
  assert.equal(initial.clock, "25:00");
  assert.equal(initial.progress, 0);
  const middle = computeFocusSnapshot(session, start + 12.5 * 60_000);
  assert.equal(middle.progress, 0.5);
  assert.equal(middle.clock, "12:30");
  const done = computeFocusSnapshot(session, start + 25 * 60_000);
  assert.equal(done.progress, 1);
  assert.equal(done.clock, "00:00");
  assert.equal(done.finished, true);
  assert.equal(done.active, false);
});

test("v5.40 pause and resume keep exact remaining milliseconds", () => {
  const start = 50_000;
  const session = createFocusSession({ presetId: "50_10", workMin: 50, breakMin: 10, now: start });
  const paused = pauseFocusSession(session, start + 5 * 60_000);
  assert.equal(paused.paused, true);
  assert.equal(paused.pausedRemainingMs, 45 * 60_000);
  const snapshot = computeFocusSnapshot(paused, start + 30 * 60_000);
  assert.equal(snapshot.paused, true);
  assert.equal(snapshot.remainingMs, 45 * 60_000);
  assert.equal(snapshot.active, true);
  assert.equal(snapshot.finished, false);
  const resumed = resumeFocusSession(paused, start + 30 * 60_000);
  assert.equal(resumed.paused, false);
  assert.equal(resumed.endsAt, start + 30 * 60_000 + 45 * 60_000);
  assert.equal(computeFocusSnapshot(resumed, start + 30 * 60_000).remainingMs, 45 * 60_000);
});

test("v5.40 daily focus log records work sessions and keeps a bounded history", () => {
  let log = recordFocusCompletion({}, { minutes: 25, todayISO: "2026-12-23" });
  log = recordFocusCompletion(log, { minutes: 50, todayISO: "2026-12-23" });
  assert.deepEqual(log["2026-12-23"], { sessions: 2, minutes: 75 });
  for (let index = 0; index < 95; index += 1) {
    const day = String(index % 28 + 1).padStart(2, "0");
    const month = String(index % 12 + 1).padStart(2, "0");
    log = recordFocusCompletion(log, { minutes: 10, todayISO: `2025-${month}-${day}` });
  }
  assert.equal(Object.keys(log).length <= 90, true);
});

test("v5.40 daily stats and readable summary stay non-judgmental", () => {
  const storage = memoryStorage();
  assert.deepEqual(readTodayFocusStats("2026-12-23", storage), { sessions: 0, minutes: 0 });
  assert.equal(writeFocusCompletion(25, "2026-12-23", storage).sessions, 1);
  assert.deepEqual(writeFocusCompletion(35, "2026-12-23", storage), { sessions: 2, minutes: 60 });
  assert.equal(formatFocusTodaySummary({ sessions: 0, minutes: 0 }), "Сегодня пока без фокус-сессий");
  assert.equal(formatFocusTodaySummary({ sessions: 1, minutes: 25 }), "Сегодня: 1 сессия · 25 мин");
  assert.equal(formatFocusTodaySummary({ sessions: 3, minutes: 75 }), "Сегодня: 3 сессии · 75 мин");
  assert.equal(formatFocusTodaySummary({ sessions: 11, minutes: 275 }), "Сегодня: 11 сессий · 275 мин");
});

test("v5.40 Monolith crystal is pure SVG with eight facets, ring and core", () => {
  const doc = fakeDocument();
  const root = renderMonolithCrystalSvg(0.42, { phase: "work", doc });
  assert.equal(root.tagName, "svg");
  assert.equal(root.attributes.viewBox, "0 0 220 220");
  assert.equal(root.attributes.class, "focus-crystal-svg");
  assert.equal(root.attributes["data-phase"], "work");
  assert.equal(root.attributes["aria-hidden"], "true");
  assert.equal(doc.calls.every(call => call.namespaceURI === "http://www.w3.org/2000/svg"), true);
  const all = walk(root);
  assert.equal(all.filter(node => node.attributes.class === "focus-crystal-facet").length, 8);
  assert.equal(all.filter(node => node.attributes.class === "focus-crystal-ring-track").length, 1);
  assert.equal(all.filter(node => node.attributes.class === "focus-crystal-ring-progress").length, 1);
  assert.equal(all.filter(node => node.attributes.class === "focus-crystal-core").length, 1);
  const facetTokens = all.filter(node => node.attributes.class === "focus-crystal-facet").map(node => node.attributes.fill);
  assert.equal(facetTokens.every(token => token.includes("var(--")), true);
  const low = renderMonolithCrystalSvg(0, { phase: "idle", doc: fakeDocument() });
  const high = renderMonolithCrystalSvg(1, { phase: "done_work", doc: fakeDocument() });
  const lowFacet = walk(low).find(node => node.attributes.class === "focus-crystal-facet");
  const highFacet = walk(high).find(node => node.attributes.class === "focus-crystal-facet");
  assert.equal(Number(highFacet.attributes["fill-opacity"]) > Number(lowFacet.attributes["fill-opacity"]), true);
  assert.equal(Number(highFacet.attributes["stroke-opacity"]) > Number(lowFacet.attributes["stroke-opacity"]), true);
});

test("v5.40 study autoplay normalizes, persists and resolves enabled module mixes", () => {
  const storage = memoryStorage();
  assert.deepEqual(normalizeFocusAutoplay(null), { books: false, roadmap: false, mixId: "last" });
  const saved = writeFocusAutoplay({ books: true, roadmap: false, mixId: " deep-focus " }, storage);
  assert.deepEqual(saved, { books: true, roadmap: false, mixId: "deep-focus" });
  assert.equal(JSON.parse(storage.getItem(FOCUS_AUTOPLAY_LS)).books, true);
  const scenes = [
    { id: "rain", layers: [{ id: "rain", gain: 1 }] },
    { id: "deep_focus", layers: [{ id: "white_velvet", gain: 0.6 }] }
  ];
  const fallback = resolveStudyAutoplayMix({ books: true }, { moduleId: "reader_en", scenes });
  assert.equal(fallback.kind, "preset");
  assert.equal(fallback.id, "deep_focus");
  assert.equal(resolveStudyAutoplayMix({ books: false }, { moduleId: "reader_en", scenes }), null);
  assert.equal(resolveStudyAutoplayMix({ roadmap: true }, { moduleId: "reader_ru", scenes }), null);
  const last = resolveStudyAutoplayMix({ roadmap: true, mixId: "last" }, {
    moduleId: "roadmap", scenes, lastMix: [{ id: "rain", gain: 0.8 }]
  });
  assert.equal(last.kind, "last");
  assert.equal(last.mix.length, 1);
  const scene = resolveStudyAutoplayMix({ books: true, mixId: "rain" }, { moduleId: "reader_ru", scenes });
  assert.equal(scene.kind, "preset");
  assert.equal(scene.id, "rain");
});

test("v5.40 sound engine exposes a warm synthesized focus bell", () => {
  assert.equal(UI_TYPES.includes("focus_bell"), true);
  for (const theme of ["rammstein", "rusty-parchment", "rusty-lake", "midnight-glow", "editorial-light", "stalker-pda"]) {
    const plan = uiPlan("focus_bell", theme);
    assert.equal(plan.length > 0, true);
    const base = plan[0].freq;
    assert.equal(base >= 432 && base <= 528, true);
    assert.equal(plan.some(event => Math.abs(event.freq - base * 2.756) < 0.01), true);
    assert.equal(plan[0].dur >= 2.4, true);
    assert.equal(plan[0].reverb >= 0.85, true);
    assert.equal(plan.find(event => Math.abs(event.freq - base * 2.756) < 0.01).reverb >= 0.85, true);
  }
});

test("v5.40 Atmosphere UI and Hub lifecycle surfaces are wired without static hub modules", async () => {
  const ambient = await read("../public/js/ambient_fx.js");
  const hub = await read("../public/js/hub.js");
  assert.match(ambient, /data-testid": "ambience-tab-focus"/);
  assert.match(ambient, /data-testid": "ambience-pane-focus"/);
  assert.match(ambient, /hub:open-ambience/);
  assert.match(ambient, /detail\?\.tab/);
  assert.match(ambient, /hub:module-enter/);
  assert.match(ambient, /hub:module-leave/);
  assert.match(hub, /data-testid": "hub-focus-pill"/);
  assert.match(hub, /class: "hub-focus-pill"/);
  assert.match(hub, /hub:module-enter/);
  assert.match(hub, /hub:module-leave/);
  assert.match(hub, /hub:focuschange/);
  assert.match(hub, /detail: \{ tab: "focus" \}/);
  assert.doesNotMatch(hub, /import[^;]*from\s+["']\.\/modules\//);
});

test("v5.40 target JavaScript keeps Zero-XSS and CI substring guards", async () => {
  const files = [
    "../public/js/ambient_fx.js", "../public/js/hub.js", "../public/js/sound.js"
  ];
  for (const path of files) {
    const source = await read(path);
    assert.doesNotMatch(source, /innerHTML|outerHTML|insertAdjacentHTML|eval\(|new Function|document\.write/);
  }
  const hub = await read("../public/js/hub.js");
  assert.equal(hub.includes("soon"), false);
});

test("v5.40 CSS keeps focus layout guards, balanced braces and token-safe controls", async () => {
  const ambientCss = await read("../public/css/ambient_fx.css");
  const hubCss = await read("../public/css/hub.css");
  for (const css of [ambientCss, hubCss]) {
    assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length);
    assert.equal(css.includes("system-ui"), false);
  }
  assert.match(ambientCss, /\.ambience-top-tabs\s*\{[^}]*display:\s*(?:flex|grid)/s);
  assert.match(ambientCss, /\.ambience-top-tabs\s*\{[^}]*(?:justify-content:\s*flex-start|grid-template-columns:)/s);
  assert.match(ambientCss, /\.ambience-top-tab\s*\{[^}]*(?:flex:\s*0 0 auto|width:\s*100%|min-width:\s*0)/s);
  assert.match(hubCss, /\.hub-focus-pill\s*\{[^}]*min-height:\s*40px/s);
  assert.match(ambientCss, /\.focus-start\s*\{[^}]*background:\s*var\(--accent-fill,\s*var\(--accent\)\)/s);
  assert.match(ambientCss, /\.focus-start\s*\{[^}]*color:\s*var\(--on-accent,\s*#111\)/s);
});

test("v5.40 preserves existing Atmosphere, Sound and CSS CI markers", async () => {
  const ambientFx = await read("../public/js/ambient_fx.js");
  const ambient = await read("../public/js/ambient.js");
  const sound = await read("../public/js/sound.js");
  const css = await read("../public/css/ambient_fx.css");
  for (const marker of ["data-ambience-open", "ambient-fx-canvas", "ambience-sleep", "document.hidden", "prefers-reduced-motion", "Готовый микс (", "Сейчас звучит"]) {
    assert.equal(ambientFx.includes(marker), true, marker);
  }
  for (const marker of ["rain_window", "singing_bowl", "Ночное чтение", "ear-ambient-v1", "AMBIENT_CROSSFADE_SECONDS"]) {
    assert.equal(ambient.includes(marker), true, marker);
  }
  for (const marker of ["zone", "stash", "expedition", "UI_TYPES", "loop = true"]) {
    assert.equal(sound.includes(marker), true, marker);
  }
  for (const marker of [".ambience-grid", "min-height: 88px", "grid-template-columns: repeat(3", ".ambient-fx-canvas", "pointer-events: none"]) {
    assert.equal(css.includes(marker), true, marker);
  }
});
