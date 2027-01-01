



import { openInspector } from "./inspector.js";
import {
  storage,
  normalizeSettings,
  resolvePath,
  THEME_DEFAULT_MODE,
  syncBus,
  bookFingerprintFor,
  readProgressSnapshot,
  writeProgressSnapshot,
  chooseProgressRecord,
  PRIVATE_STORAGE_MESSAGE
} from "./storage.js";
import { AudioEngine } from "./audio.js";
import { installVisualViewportSupport, recordDiagEvent, installGlobalDiagHooks } from "./storage.js";
import { Library } from "./library.js";
import { Reader, formatChapterLabel, chapterBarLabel, sentenceAtOffset } from "./reader.js";
import { installHub, syncThemeMetaColor } from "./hub.js";
import { BackNavigator } from "./back_nav.js";
import { createUiIcon } from "./ui_icons.js";
import {
  THEMES, FONT_STYLES, FONT_FAMILIES, APP_ICONS, fontPicker, icon, setIcon, mountStaticIcons, mountDecor, installEmojiIcons,
  miniPlayerVisible, extractDominantColors, applyAmbient, streakFromHistory, FALLBACK_AMBIENT
} from "./icons.js";
/* v5.41: единый выбор селекта (Android Back), честная версия в футере и номер сборки. */
import { closeAnySelect } from "./ui_select.js";
import { APP_VERSION } from "./backup_usb.js";

/* v5.75: безопасная ссылка на публичный API для кода выше объявления const api */
let apiRef = null;

/* v1.6: 9 шрифтов, сетка 3×3. Новые id дублируются в localStorage, если normalizeSettings (storage.js) их не знает. */
const EXT_FONT_LS = "ear_font_ext_v1";
const EXT_FONT_IDS = new Set(["eb-garamond", "pt-serif", "source-serif", "fira-code"]);
const FONT_GRID_COLUMNS = "repeat(3, minmax(0, 1fr))";
const readExtFont = () => { try { const v = localStorage.getItem(EXT_FONT_LS); return EXT_FONT_IDS.has(v) ? v : null; } catch { return null; } };
/* v1.9: шрифт хранится в settings/app (storage.js знает все 9 id); старый ключ только читается один раз и удаляется. */
const writeExtFont = () => { try { localStorage.removeItem(EXT_FONT_LS); } catch { /* хранилище недоступно */ } };
const fontGrid = (picker) => { picker.style.gridTemplateColumns = FONT_GRID_COLUMNS; return picker; };


export const READER_RATE_MIN = 0.7, READER_RATE_MAX = 1.25, READER_RATE_STEP = 0.05;
/* v5.77: reader flow marks are scoped to one book + chapter and survive reloads. */
export const READER_FLOW_FLAGS_LS = "hub_reader_flow_flags_v1";
export function readerFlowScopeKey(bookId, chapterIndex) {
  const book = String(bookId || "").trim();
  const chapter = Math.max(0, Math.trunc(Number(chapterIndex) || 0));
  return `${book}::${chapter}`;
}
export function normalizeReaderFlowFlags(value) {
  const list = Array.isArray(value) ? value : [];
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const word = String(typeof item === "string" ? item : item?.word || "").trim();
    const key = word.toLowerCase();
    if (!word || seen.has(key)) continue;
    seen.add(key);
    out.push({ word, sentence: String(typeof item === "object" ? item?.sentence || "" : "").slice(0, 500) });
  }
  return out;
}
export function clampReaderRate(value) {
  const n = Number(value);
  const safe = Number.isFinite(n) ? n : 1;
  return Math.round(Math.min(READER_RATE_MAX, Math.max(READER_RATE_MIN, safe)) * 20) / 20;
}
function syncRateSliders(rate) {
  const value = clampReaderRate(rate);
  document.querySelectorAll("[data-rate-slider]").forEach(slider => { slider.value = value.toFixed(2); });
  document.querySelectorAll("[data-rate-reset]").forEach(button => { button.textContent = value.toFixed(2) + "×"; });
}

/* v5.20: Back/Home не останавливает Атмосферу — возвращаем микс, если навигация его погасила. */
function restoreAmbienceAfterNav(ambience, before) {
  if (!before?.mix?.length || typeof ambience?.resume !== "function") return;
  try {
    const after = typeof ambience.snapshot === "function" ? ambience.snapshot() : null;
    if (!after?.mix?.length) ambience.resume(before.mix);
  } catch { /* звук не блокирует навигацию */ }
}

export class OverlayHistory {
  constructor({ win = window, getLayers, closeLayer, onBack = null }) {
    this.win = win; this.getLayers = getLayers; this.closeLayer = closeLayer; this.onBack = onBack;
    this.owner = "ear_" + Math.random().toString(36).slice(2);
    this.pendingBack = false; this.suppress = false;
    const state = { ...(win.history.state || {}) }; delete state.earOverlay; delete state.earOverlayOwner;
    win.history.replaceState(state, "");
    this.pop = event => {
      const manual = this.pendingBack; this.pendingBack = false;
      this.suppress = true;
      const target = event.state?.earOverlayOwner === this.owner ? event.state.earOverlay : null;
      if (!manual) {
        const layers = this.getLayers();
        const targetIndex = target ? layers.indexOf(target) : -1;
        for (let index = layers.length - 1; index > targetIndex; index--) this.closeLayer(layers[index]);
        /* v5.7: слоёв не было — это «Назад» самого приложения (модуль → Хаб → выход). */
        if (layers.length - 1 === targetIndex && typeof this.onBack === "function") this.onBack(event);
      }
      queueMicrotask(() => { this.suppress = false; this.sync(); });
    };
    win.addEventListener("popstate", this.pop);
  }
  sync() {
    if (this.suppress || this.pendingBack) return;
    const layers = this.getLayers(); const top = layers.at(-1);
    const state = this.win.history.state || {};
    const owned = state.earOverlayOwner === this.owner;
    if (top) {
      if (owned && state.earOverlay === top) return;
      const next = { ...state, earOverlay: top, earOverlayOwner: this.owner };
      if (owned && !layers.includes(state.earOverlay)) this.win.history.replaceState(next, "");
      else this.win.history.pushState(next, "");
    } else if (owned) {
      this.pendingBack = true; this.win.history.back();
    }
  }
  destroy() { this.win.removeEventListener("popstate", this.pop); }
}

export class ScreenAwake {
  constructor({ wanted, request }) { this.wanted = wanted; this.request = request; this.lock = null; this.pending = null; this.generation = 0; }
  async update() {
    if (!this.wanted()) {
      this.generation++;
      const lock = this.lock; this.lock = null;
      try { await lock?.release(); } catch {}
      return;
    }
    if (this.lock && !this.lock.released || this.pending) return;
    const generation = this.generation;
    const task = (async () => {
      try {
        const lock = await this.request();
        if (!lock) return;
        if (generation !== this.generation || !this.wanted()) { await lock.release(); return; }
        this.lock = lock;
        lock.addEventListener("release", () => { if (this.lock === lock) this.lock = null; }, { once: true });
      } catch { /* Wake Lock is optional and may be denied by Android. */ }
    })();
    this.pending = task;
    try { await task; }
    finally { this.pending = null; if (generation !== this.generation && this.wanted()) this.update(); }
  }
}

const $ = id => document.getElementById(id);
const emit = (name, detail) =>
  document.dispatchEvent(new CustomEvent(name, { detail }));

const make = (tag, text, className) => {
  const result = document.createElement(tag);
  if (text !== undefined) result.textContent = text;
  if (className) result.className = className;
  return result;
};

const formatTime = milliseconds => {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  /* v5.6 (P1-09): для записей длиннее часа — честный H:MM:SS, иначе 75:03 читается как ошибка. */
  if (seconds >= 3600) return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
};

/* TOAST-BEGIN */
const TOAST_MS = 2100, TOAST_LONG_MS = 3400, TOAST_LONG_LEN = 75;
const TOAST_WARN = /(ошибк|не удал|не получил|нельзя|недоступ|не найден|не поддерж|отсутств|проверьте|не удаётся|не может)/i;
function toastDuration(message, options = {}) {
  if (Number.isFinite(options?.duration) && options.duration > 0) return options.duration;
  const text = String(message ?? "");
  if (options?.type === "error" || options?.type === "warn" || TOAST_WARN.test(text) || text.length > TOAST_LONG_LEN) return TOAST_LONG_MS;
  return TOAST_MS;
}
function toastActionButton(action, close) {
  const button = document.createElement("button");
  button.type = "button"; button.className = "toast-action"; button.textContent = String(action?.label || "Отменить");
  button.setAttribute("data-testid", "toast-action");
  button.addEventListener("pointerdown", event => event.stopPropagation());
  button.addEventListener("pointerup", event => event.stopPropagation());
  button.addEventListener("click", event => { event.stopPropagation(); close(); action?.onClick?.(); });
  return button;
}
function createToastController(el, { setTimeoutFn = setTimeout, clearTimeoutFn = clearTimeout } = {}) {
  let timer = 0, token = 0, drag = null, leaving = 0, duration = TOAST_MS;
  const reset = () => { el.style.setProperty("--toast-dx", "0px"); el.style.setProperty("--toast-dy", "0px"); el.style.opacity = ""; el.classList.remove("toast-leaving", "toast-dragging"); };
  const arm = ms => { clearTimeoutFn(timer); timer = setTimeoutFn(() => ctl.dismiss(), ms); };
  const ctl = {
    get timer() { return timer; }, get duration() { return duration; }, get dragging() { return Boolean(drag); },
    show(message, options = {}) {
      clearTimeoutFn(timer); clearTimeoutFn(leaving); token++; drag = null; reset();
      duration = toastDuration(message, options);
      if (options.action) {
        /* v5.87: действие в тосте (отмена одним тапом) — тап по кнопке не считается жестом тоста. */
        const text = document.createElement("span");
        text.textContent = String(message ?? "");
        el.replaceChildren(text, toastActionButton(options.action, () => ctl.dismiss()));
        el.dataset.kind = "action";
      } else if (options.kind === "reward") {
        const text = document.createElement("span");
        text.textContent = String(message ?? "");
        const close = document.createElement("button");
        close.type = "button"; close.className = "toast-reward-close"; close.textContent = "Ок";
        close.setAttribute("aria-label", "Закрыть сводку наград");
        close.addEventListener("click", () => ctl.dismiss());
        el.replaceChildren(text, close);
        el.dataset.kind = "reward";
      } else {
        el.textContent = String(message ?? "");
        el.dataset.kind = duration === TOAST_LONG_MS ? "long" : "short";
      }
      el.hidden = false; arm(duration);
    },
    dismiss(dx = 0, dy = -28) {
      clearTimeoutFn(timer); timer = 0; drag = null;
      if (el.hidden) return;
      const mine = ++token;
      el.classList.remove("toast-dragging"); el.classList.add("toast-leaving");
      el.style.setProperty("--toast-dx", dx + "px"); el.style.setProperty("--toast-dy", dy + "px"); el.style.opacity = "0";
      leaving = setTimeoutFn(() => { if (mine === token) { el.hidden = true; reset(); } }, 160);
    },
    down(x, y) { if (el.hidden) return; clearTimeoutFn(timer); drag = { x, y, dx: 0, dy: 0 }; el.classList.add("toast-dragging"); },
    move(x, y) {
      if (!drag) return;
      drag.dx = x - drag.x; drag.dy = Math.min(0, y - drag.y);
      el.style.setProperty("--toast-dx", drag.dx + "px"); el.style.setProperty("--toast-dy", drag.dy + "px");
      el.style.opacity = String(Math.max(0.15, 1 - Math.max(Math.abs(drag.dx) / 160, Math.abs(drag.dy) / 90)));
    },
    up() {
      if (!drag) return "none";
      const { dx, dy } = drag; drag = null;
      if (dy < -24 || Math.abs(dx) > 40) { ctl.dismiss(dx > 40 ? 240 : dx < -40 ? -240 : 0, dy < -24 ? -60 : 0); return "swipe"; }
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) { ctl.dismiss(); return "tap"; }
      reset(); arm(Math.min(duration, 1400)); return "snap";
    },
    cancel() { if (!drag) return; drag = null; reset(); arm(Math.min(duration, 1400)); }
  };
  return ctl;
}
function bindToastGestures(el, ctl) {
  el.addEventListener("pointerdown", event => { if (event.button > 0) return; try { el.setPointerCapture(event.pointerId); } catch { /* не критично */ } ctl.down(event.clientX, event.clientY); });
  el.addEventListener("pointermove", event => ctl.move(event.clientX, event.clientY));
  el.addEventListener("pointerup", () => ctl.up());
  el.addEventListener("pointercancel", () => ctl.cancel());
}
/* TOAST-END */
let toastController = null;
/* v1.9: <dialog> в top-layer перекрывает #toast — при открытой шторке показываем баннер внутри неё. */
function dialogBanner(message, options = {}) {
  const open = [...document.querySelectorAll("dialog[open]")].pop();
  if (!open) return false;
  let banner = open.querySelector(":scope > .sheet-banner");
  if (!banner) {
    banner = document.createElement("div"); banner.className = "sheet-banner"; banner.setAttribute("role", "status");
    banner.addEventListener("click", () => { banner.hidden = true; });
    open.prepend(banner);
  }
  const text = String(message ?? "");
  if (options?.kind === "reward") {
    /* v5.6 (P1-09): у награды в шторке есть спокойная кнопка «Хорошо». */
    const ok = document.createElement("button");
    ok.type = "button"; ok.className = "sheet-banner-dismiss"; ok.textContent = "Хорошо";
    ok.addEventListener("click", event => { event.stopPropagation(); banner.hidden = true; });
    banner.replaceChildren(document.createTextNode(text), ok);
  } else if (options?.action) {
    banner.replaceChildren(document.createTextNode(text), toastActionButton(options.action, () => { banner.hidden = true; }));
  } else {
    banner.textContent = text;
  }
  banner.hidden = false;
  clearTimeout(banner._ear); banner._ear = setTimeout(() => { banner.hidden = true; }, toastDuration(message, options));
  return true;
}
function notify(message, options = {}) {
  if (dialogBanner(message, options)) return;
  const el = $("toast");
  if (!toastController) { toastController = createToastController(el); bindToastGestures(el, toastController); }
  toastController.show(message, options);
}

/* v5.3 (USR-21): несколько наград за короткое окно — один спокойный сводный тост. */
let rewardNames = new Set(), rewardTimer = 0;
/* v5.6 (P1-09): награда всегда называется по имени — без безымянных счётчиков. */
export function rewardToastText(names) {
  const list = [...new Set((Array.isArray(names) ? names : [names]).map(name => String(name || "").trim()).filter(Boolean))];
  if (!list.length) return "Открыта награда";
  if (list.length === 1) return `Открыта награда: ${list[0]}`;
  return `Открыто наград: ${list.length} · ${list[0]} и др.`;
}
function notifyReward(name = "") {
  if (name) rewardNames.add(String(name));
  clearTimeout(rewardTimer);
  rewardTimer = setTimeout(() => {
    const names = [...rewardNames];
    rewardNames = new Set();
    notify(rewardToastText(names), { kind: "reward", duration: 3400 });
  }, 120);
}

/* START-BEGIN */
export const DEFAULT_START_VIEW = "hub";
export const START_VIEW_IDS = Object.freeze(["hub", "reader_en"]);
/* v4.8: по умолчанию приложение открывается в Хабе. «Книги EN» возвращает прежнее поведение. */
export function decideStartView({ startView = DEFAULT_START_VIEW, bookCount = 0, lastBookKnown = false, progressCount = 0 } = {}) {
  if (startView !== "reader_en") return "hub";
  return lastBookKnown || progressCount > 0 || bookCount > 0 ? "reader" : "library";
}
/* START-END */

function closeSheets() {
  document.querySelectorAll("dialog[open]").forEach(dialog => dialog.close());
}

function openSheet(id) {
  const dialog = $(id);
  if (!(dialog instanceof HTMLDialogElement)) return;
  if (dialog.open) return;
  closeSheets();
  openInspector(dialog);
}

let lastSheetFocus = null;
function showWordSheet(content) {
  lastSheetFocus = document.activeElement;
  const dialog = $("bottom-sheet-word");
  const heading = make("div", undefined, "sheet-heading");
  const title = make("h2", "Слово");
  const close = make("button", "Закрыть");
  close.type = "button";
  close.addEventListener("click", () => dialog.close());
  heading.append(title, close);
  dialog.replaceChildren(heading, content);
  openSheet("bottom-sheet-word");
}

document.querySelectorAll("dialog").forEach(dialog => {
  dialog.addEventListener("click", event => {
    if (event.target !== dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (event.clientY < bounds.top || event.clientY > bounds.bottom ||
        event.clientX < bounds.left || event.clientX > bounds.right) {
      dialog.close();
    }
  });
});

$("bottom-sheet-word").addEventListener("close", () => {
  if (lastSheetFocus instanceof HTMLElement && lastSheetFocus.isConnected) {
    lastSheetFocus.focus({ preventScroll: true });
  }
});

document.querySelectorAll("[data-close-sheet]").forEach(button => {
  button.addEventListener("click", () => button.closest("dialog").close());
});

async function start() {
  /* v5.6 (P1-06): hubApi объявлен до первого applySettings() — иначе холодный старт падал в TDZ. */
  let hubApi = null;
  await storage.ready();

  let settings = await storage.loadSettings();
  let view = "library";
  let currentBook = null;
  let currentMeta = null;
  let currentMode = "none";
  let textTimeMs = 0;
  let opening = false;
  let openGeneration = 0;
  let saveChain = Promise.resolve();
  let settingsChain = Promise.resolve();
  let lastSaveAt = 0;
  let lastUIAt = 0;
  let wordHandler = null;
  let srsCleanup = null;
  let nightTimer = null;
  let seeking = false;
  let pageInactive = false;
  let autoDlgSeq = 0;
  let currentCover = "";
  let ambientRequest = 0;

  const audio = new AudioEngine();
  const wake = new ScreenAwake({
    wanted: () => settings.keepScreenAwake && audio.playing && view === "reader" && $("night-peek").hidden && !document.hidden && !pageInactive,
    request: () => navigator.wakeLock?.request("screen")
  });
  const overlayHistory = new OverlayHistory({
    /* v5.41: у каждой открытой модалки должен быть стабильный id, иначе она выпадала из слоёв
       и «Назад» на Android уводил из приложения вместо закрытия окна. */
    getLayers: () => {
      const dialogs = [...document.querySelectorAll("dialog[open]")].map(dialog => {
        if (!dialog.id) dialog.id = "ear-dlg-" + (++autoDlgSeq);
        return dialog.id;
      }).filter(Boolean);
      const syncPopover = document.getElementById("hub-sync-popover");
      return [
        ...(!$("night-peek").hidden ? ["night-peek"] : []),
        ...(syncPopover && !syncPopover.hidden ? ["hub-sync-popover"] : []),
        ...dialogs,
        ...(document.querySelector(".ui-select-backdrop") ? ["ui-select"] : []),
        ...(document.getElementById("ambience-sheet") && !document.getElementById("ambience-sheet").hidden ? ["ambience-sheet"] : []),
        ...(document.getElementById("daily-quote-layer") && !document.getElementById("daily-quote-layer").hidden ? ["daily-quote-layer"] : [])
      ];
    },
    closeLayer: id => {
      if (id === "night-peek") closeNight();
      else if (id === "hub-sync-popover") { const popover = document.getElementById("hub-sync-popover"); if (popover) popover.hidden = true; }
      else if (id === "ui-select") closeAnySelect();
      else if (id === "ambience-sheet") document.querySelector("#ambience-sheet .ambience-close")?.click();
      else if (id === "daily-quote-layer") { try { hubApi?.closeDailyQuote?.(); } catch { /* цитата уже закрыта */ } }
      else $(id)?.close();
    },
    onBack: () => backNav.handleBack()
  });
  /* v5.7 (LIVE-05): «Назад» ведёт к Хабу шаг за шагом; на Хабе — двойное нажатие для выхода. */
  const backNav = new BackNavigator({
    win: window,
    getContext: () => ({ layers: 0, moduleOpen: Boolean(hubApi?.moduleId), hubOpen: Boolean(hubApi?.isOpen?.()) }),
    actions: {
      toast: message => notify(message, { duration: 2000 }),
      closeModule: () => {
        const ambience = globalThis.earAmbience;
        const before = typeof ambience?.snapshot === "function" ? ambience.snapshot() : null;
        try { void hubApi?.close?.(); } catch { /* модуль уже закрыт */ }
        restoreAmbienceAfterNav(ambience, before);
      },
      openHub: () => {
        const ambience = globalThis.earAmbience;
        const before = typeof ambience?.snapshot === "function" ? ambience.snapshot() : null;
        try { hubApi?.open?.(); } catch { /* Хаб недоступен */ }
        restoreAmbienceAfterNav(ambience, before);
      }
    }
  });
  backNav.installGuard();
  let overlayTimer = 0;
  const overlayFlush = () => { overlayTimer = 0; overlayHistory.sync(); wake.update(); };
  /* v4.6 (P3-2): все MutationObserver сохраняются и отключаются при выгрузке страницы / destroy(). */
  const mutationObservers = [];
  const watchMutations = (target, options, callback) => {
    if (!target || !globalThis.MutationObserver) return null;
    const observer = new MutationObserver(callback);
    observer.observe(target, options);
    mutationObservers.push(observer);
    return observer;
  };
  const disconnectObservers = () => { for (const observer of mutationObservers.splice(0)) { try { observer.disconnect(); } catch { /* уже отключён */ } } };
  window.addEventListener("pagehide", event => { if (!event?.persisted) disconnectObservers(); });
  const overlayObserver = new MutationObserver(() => { if (!overlayTimer) overlayTimer = setTimeout(overlayFlush, 40); });
  mutationObservers.push(overlayObserver);
  overlayObserver.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open", "hidden"] });
  const settingsBody = id => (id === "visuals" ? document.getElementById("sys-visuals") : null) ||
    document.querySelector(`#settings-group-${id} .settings-body`) ||
    document.querySelector("#bottom-sheet-settings .settings-grid");
  const comfortControls = [
    ["keepScreenAwake", "checkbox", "Не гасить экран при чтении с аудио", "audio"],
    ["smartResume", "checkbox", "Умное продолжение после долгой паузы", "audio"],
    ["bluetoothOffsetMs", "range", "Сдвиг подсветки (Bluetooth)", "audio"],
    ["oledDimmer", "range", "Ночной диммер OLED", "visuals"],
    ["seekStepSec", "range", "Шаг перемотки", "audio"],
    ["ambientGlowIntensity", "range", "Яркость подсветки", "visuals"],
    ["ambientGlowSize", "range", "Площадь подсветки", "visuals"]
  ];
  const RANGE_SPEC = { oledDimmer: [40, 100, 5], seekStepSec: [5, 15, 5], ambientGlowIntensity: [0, 100, 5], ambientGlowSize: [50, 150, 5], bluetoothOffsetMs: [-600, 600, 25] };
  for (const [key, type, text, group] of comfortControls) {
    const label = make("label", undefined, type === "checkbox" ? "check" : "comfort-range");
    const input = make("input"); input.id = "setting-" + key; input.type = type;
    const caption = make("span", text); caption.id = "caption-" + key;
    if (type === "range") {
      const [lo, hi, st] = RANGE_SPEC[key]; input.min = String(lo); input.max = String(hi); input.step = String(st);
    }
    label.append(caption, input); settingsBody(group).append(label);
    input.addEventListener(type === "range" ? "input" : "change", () => {
      settings[key] = type === "checkbox" ? input.checked : Number(input.value);
      applySettings(); persistSettings();
    });
  }
  {
    const vis = document.getElementById("sys-visuals");
    const wrap = make("div", undefined, "setting-block"); wrap.id = "glow-block";
    wrap.append(make("span", "Подсветка темы (туман)", "setting-title"));
    const steps = make("div", undefined, "settings-segmented"); steps.id = "glow-steps"; steps.setAttribute("role", "group"); steps.setAttribute("aria-label", "Подсветка темы");
    for (const [v, t] of [["0", "Выкл"], ["40", "Тихо"], ["85", "Ярко"]]) {
      const b = make("button", t); b.type = "button"; b.dataset.glow = v;
      b.addEventListener("click", () => { settings.ambientGlowIntensity = Number(v); applySettings(); persistSettings(); });
      steps.append(b);
    }
    const fine = make("details", undefined, "settings-advanced"); fine.id = "glow-fine";
    fine.append(make("summary", "Тонкая настройка подсветки"));
    for (const k of ["ambientGlowIntensity", "ambientGlowSize"]) { const l = $("setting-" + k)?.closest("label"); if (l) fine.append(l); }
    wrap.append(steps, fine);
    const oledL = $("setting-oledDimmer")?.closest("label");
    if (vis) vis.prepend(wrap); if (oledL && vis) vis.append(oledL);
  }
  const surfaceSel = $("setting-reading-surface");
  surfaceSel?.addEventListener("change", () => { settings.readingSurface = surfaceSel.value; applySettings(); persistSettings(); });
  {
    const label = make("label", undefined, "comfort-range"), cap = make("span", "Редкие слова: порог Zipf (русский перевод открывается сразу)"), sel = make("select"); sel.id = "setting-rareZipfThreshold";
    for (const [v, t] of [["2.5", "Zipf < 2.5 (по умолчанию)"], ["2.8", "Zipf < 2.8"], ["3", "Zipf < 3.0"], ["0", "Выключено"]]) { const o = make("option", t); o.value = v; sel.append(o); }
    label.append(cap, sel); settingsBody("study").append(label);
    sel.addEventListener("change", () => { settings.rareZipfThreshold = Number(sel.value); applySettings(); persistSettings(); });
  }
  settingsBody("audio").append(make("p", "Если текст бежит чуть раньше звука в наушниках — сдвиньте в минус (−150…−200 мс). Ночное подглядывание всегда отпускает экран, независимо от Wake Lock.", "muted small"));

  const activeTime = () => audio.loaded ? audio.timeMs : textTimeMs;

  function indexAt(timeMs) {
    const chapters = currentMeta?.chapters;
    if (!chapters?.length) return 0;
    let left = 0;
    let right = chapters.length;
    while (left < right) {
      const middle = (left + right) >>> 1;
      if (chapters[middle].start_ms <= timeMs) left = middle + 1;
      else right = middle;
    }
    return Math.max(0, Math.min(chapters.length - 1, left - 1));
  }

  function saveProgress() {
    if (!currentBook || opening) return saveChain;
    const bookId = currentBook.book_id;
    const timeMs = activeTime();
    const position = {
      chapter_index: indexAt(timeMs),
      current_time_ms: timeMs,
      fingerprint: bookFingerprintFor(currentBook, currentMeta)
    };
    /* v5.13 (I-07): синхронный снимок до любых асинхронных операций. */
    writeProgressSnapshot(bookId, position.chapter_index, timeMs);
    saveChain = saveChain
      .catch(() => {})
      .then(async () => {
        const record = await storage.saveProgress(bookId, position);
        emit("ear:progress", {
          bookId,
          chapter_index: record.chapter_index,
          current_time_ms: record.current_time_ms,
          updated_at: record.updated_at
        });
      })
      .catch(error => notify("Не удалось сохранить позицию: " + error.message));
    lastSaveAt = Date.now();
    return saveChain;
  }

  function persistSettings() {
    const snapshot = { ...settings };
    settingsChain = settingsChain.catch(() => {})
      .then(() => storage.saveSettings(snapshot))
      .catch(error => notify("Не удалось сохранить настройки: " + error.message));
    return settingsChain;
  }

  let miniCover = "";
  function updateMiniPlayer() {
    const visible = miniPlayerVisible({ playing: audio.playing, view });
    $("mini-player").hidden = !visible;
    $("mini-player").dataset.playing = String(Boolean(audio.playing));
    $("app").classList.toggle("has-mini-player", visible);
    if (!visible) return;
    const title = currentMeta?.chapters[indexAt(activeTime())]?.m4b_title || currentBook?.title || "Аудио";
    if ($("mini-title").textContent !== title) $("mini-title").textContent = title;
    const cover = currentCover || "./icons/icon.svg";
    if (miniCover !== cover) { miniCover = cover; $("mini-cover").src = cover; }
    if ($("mini-toggle").dataset.iconName !== "pause") setIcon($("mini-toggle"), "pause", { label: "Пауза", size: 24 });
  }

  function updatePlayerVisibility() {
    $("player").hidden = view !== "reader";
    $("player").dataset.playing = String(audio.playing);
    updateMiniPlayer();
  }

  function setImmersiveHidden(hidden) {
    $("app").classList.toggle("immersive-hidden", Boolean(hidden) && view === "reader" && settings.immersiveScroll);
  }
  document.addEventListener("ear:immersive", event => setImmersiveHidden(event.detail?.hidden));

  /* v1.1A: the Reading tab never shows an empty "pick a book" screen when a book is known. */
  let autoOpening = false;
  async function lastBookCandidates() {
    const ids = [];
    if (settings.lastBookId && library.find(settings.lastBookId)) ids.push(settings.lastBookId);
    try {
      const progress = (await storage.all("progress")).filter(item => library.find(item.book_id))
        .sort((x, y) => (Number(y.updated_at) || 0) - (Number(x.updated_at) || 0));
      for (const item of progress) ids.push(item.book_id);
    } catch { /* fall back to the shelf order */ }
    for (const book of library.books || []) ids.push(book.book_id);
    return [...new Set(ids)];
  }
  async function autoOpenLast() {
    if (currentBook || opening || autoOpening) return false;
    autoOpening = true;
    try {
      const candidates = await lastBookCandidates();
      if (!candidates.length) return false;
      const holder = $("reader-content");
      if (!currentBook && holder.querySelector(".empty-state")) holder.replaceChildren(make("p", "Открываем последнюю книгу…", "reader-loading ear-skeleton"));
      for (const id of candidates) {
        try { await openBook(id); if (currentBook) return true; } catch (error) { notify(error.message); }
      }
      if (!currentBook) holder.replaceChildren(make("p", "Выберите книгу на Полке.", "empty-state"));
      return false;
    } finally { autoOpening = false; }
  }

  /* v1.4А: the shelf lives in the top-left corner; the dock has only Book / Words / Profile. */
  function updateShelfButton() {
    const button = $("library-open"); if (!button) return;
    const onShelf = view === "library";
    const label = onShelf ? "Книга" : "Полка";
    button.querySelector(".tb-shelf-label").textContent = label;
    button.setAttribute("aria-label", onShelf ? "Назад к книге" : "Полка");
    button.dataset.mode = onShelf ? "back" : "shelf";
    const slot = button.querySelector(".tb-shelf-icon");
    if (slot) { slot.replaceChildren(icon(onShelf ? "arrow-left" : "shelf", { size: 20 })); }
    /* v5.59: на пустой полке «← Книга» — мёртвая кнопка: скрываем, пока нет открытой книги. */
    button.hidden = onShelf && !currentBook;
    syncUpdateIndicator();
  }
  let updateHintDismissed = false, offlineApi = null;
  function syncUpdateIndicator() {
    /* v5.4: индикатор обновления живёт на обеих шестерёнках — Ридера и Хаба; «Полка» остаётся чистой. */
    const gears = [document.getElementById("settings-open"), ...document.querySelectorAll(".hub-settings-btn")].filter(Boolean);
    const waiting = Boolean(offlineApi?.waiting);
    for (const gear of gears) {
      let dot = gear.querySelector(":scope > .tb-dot");
      if (!dot) { dot = make("span", "", "tb-dot"); dot.setAttribute("aria-hidden", "true"); gear.append(dot); }
      dot.hidden = !waiting;
      gear.classList.toggle("has-update", waiting);
    }
    const shelf = $("library-open");
    shelf?.classList.remove("has-update");
    shelf?.querySelector(".tb-dot")?.remove();
    const hint = $("update-hint");
    if (hint) hint.hidden = !waiting || updateHintDismissed;
  }
  function bindOfflineIndicator(service) {
    if (!service || offlineApi === service) return;
    offlineApi = service; service.subscribe?.(syncUpdateIndicator); syncUpdateIndicator();
  }
  const updateHint = make("button", "Доступно обновление — в Настройки", "update-hint");
  updateHint.id = "update-hint"; updateHint.type = "button"; updateHint.hidden = true;
  updateHint.addEventListener("click", () => {
    updateHintDismissed = true; updateHint.hidden = true;
    /* v5.6 (P1-07): обновление ведёт прямо в «Система и ИИ» → «Обслуживание», без имитации клика. */
    showSettings("system", "settings-maintenance");
  });
  $("app").append(updateHint);
  document.addEventListener("ear:offlineready", event => bindOfflineIndicator(event.detail));

  const VIEWS = ["library", "reader", "srs", "profile"];
  function navigate(nextView) {
    if (!VIEWS.includes(nextView)) return;
    const previousView = view;
    view = nextView;
    for (const name of VIEWS) {
      $("view-" + name).hidden = name !== view;
    }
    $("app").dataset.screen = view;
    document.querySelectorAll("[data-view]").forEach(button => {
      if (button.dataset.view === view) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    if (view !== "reader") $("app").classList.remove("immersive-hidden");
    if (previousView !== view) {
      const shown = $("view-" + view);
      shown.classList.remove("view-enter"); void shown.offsetWidth; shown.classList.add("view-enter");
      setTimeout(() => shown.classList.remove("view-enter"), 220);
    }
    updateShelfButton();
    syncTopbarContext();
    updatePlayerVisibility();
    wake.update();
    if (view === "reader") {
      requestAnimationFrame(() => reader.sync(activeTime()));
      autoOpenLast().catch(error => notify(error.message));
    }
    if (view === "library") {
      library.refresh().catch(error => notify(error.message));
    }
    if (view === "profile") renderProfile().catch(error => notify(error.message));
    /* v5.46: тихий техлог — только переходы экранов, без содержимого. */
    if (previousView !== view) { try { recordDiagEvent("nav", view); } catch { /* журнал не критичен */ } }
    emit("ear:navigate", { view });
  }

  function defaultWordPreview(payload) {
    const box = make("div");
    box.append(make("h3", payload.wordText, "word-preview-title"));

    if (payload.replacementMatch) {
      box.append(make(
        "p",
        `В оригинале у Османа: ${payload.replacementMatch.from}`,
        "word-original"
      ));
      box.append(make(
        "p",
        `В адаптации: ${payload.replacementMatch.to}`,
        "muted small"
      ));
    }

    const seek = make("button", "Перейти сюда в аудио");
    seek.type = "button";
    seek.addEventListener("click", () => {
      if (!audio.loaded) {
        notify("Подключите аудио в библиотеке.");
        return;
      }
      audio.seekMs(payload.chunk.words[payload.wordIndex][1]);
      closeSheets();
    });

    const translate = make("button", "Показать перевод этой фразы");
    translate.type = "button";
    const translation = make("div", payload.chunk.ru || "Перевод отсутствует.",
      "inline-translation");
    translation.lang = "ru";
    translation.hidden = true;
    translate.addEventListener("click", () => {
      translation.hidden = !translation.hidden;
      translate.textContent = translation.hidden
        ? "Показать перевод этой фразы" : "Скрыть перевод этой фразы";
    });

    const buttons = make("div", undefined, "button-row");
    buttons.append(seek, translate);
    box.append(
      buttons,
      translation,
      make("p", "Показаны сохранённые слова и переводы из словаря.", "muted small")
    );
    showWordSheet(box);
  }

  const reader = new Reader({
    container: $("reader-content"),
    scrollContainer: $("reader-scroll"),
    returnButton: $("return-current"),
    audio,
    settings,
    notify,
    onWordTap: payload => (wordHandler || defaultWordPreview)(payload),
    onChapterChange: chapter => {
      audio.setChapter(currentMeta.chapters[chapter.chapter_index]);
      $("chapter-title").textContent = chapterBarLabel(chapter.m4b_title) || chapterBarLabel("Глава " + (chapter.chapter_index + 1)) || "Глава";
      $("chapter-title").setAttribute("title", chapter.m4b_title || "");
      $("night-chapter").textContent = chapter.m4b_title;
      updateTOCSelection(chapter.chapter_index);
      if (!opening) saveProgress();
      updateUI(true);
    }
  });

  /* v5.58: «Слова главы» — один тап из Ридера в существующий Word Tinder.
     Кнопка живёт в области чтения, не в тесной шапке, и не меняет позицию. */
  const chapterTinderBtn = $("reader-chapter-tinder");
  if (chapterTinderBtn) {
    const chapterTinderIcon = createUiIcon("book_open", 18);
    const iconSlot = chapterTinderBtn.querySelector(".reader-chapter-tinder-icon");
    if (chapterTinderIcon && iconSlot) iconSlot.append(chapterTinderIcon);
    chapterTinderBtn.addEventListener("click", async () => {
      const chapter = reader.chapter;
      if (!chapter) { notify("Сначала откройте главу книги."); return; }
      chapterTinderBtn.disabled = true;
      try {
        let service = apiRef.srs;
        if (typeof service?.openChapterTinder !== "function") {
          const srsModule = await import("./srs.js");
          service = apiRef.srs || await srsModule.installSRS(apiRef);
        }
        if (typeof service?.openChapterTinder !== "function") throw new Error("Word Tinder ещё загружается.");
        await service.openChapterTinder({
          chapter,
          chapterTitle: chapterBarLabel(chapter.m4b_title) || ("Глава " + (chapter.chapter_index + 1))
        });
      } catch (error) {
        notify("Слова главы: " + (error?.message || "не удалось открыть разбор"));
      } finally {
        chapterTinderBtn.disabled = false;
      }
    });
    /* v5.76 (P0-7): все действия чтения живут в собственном нижнем ряду между
       текстом и плеером. Ряд занимает место в потоке, поэтому кнопки больше не
       оказываются под абсолютным плеером и не закрывают последние строки. */
    const actionStrip = $("reader-action-strip");
    if (actionStrip) {
      try {
        if (chapterTinderBtn.parentNode !== actionStrip) actionStrip.append(chapterTinderBtn);
        chapterTinderBtn.classList.add("is-in-flow");
      } catch { /* нестандартная разметка — кнопка остаётся на своём месте */ }
    }
  }

  /* v5.72: спокойный счётчик книжной нормы в Ридере — до 5 новых слов в день.
     Мягкая граница: чтение не блокируется, решение всегда за читателем. */
  const bookQuotaChip = document.createElement("p");
  bookQuotaChip.className = "reader-book-quota";
  bookQuotaChip.setAttribute("data-testid", "book-daily-quota");
  bookQuotaChip.hidden = true;
  const paintBookQuotaChip = () => {
    let service = null; try { service = apiRef && apiRef.srs; } catch { service = null; }
    let quota = null;
    try { if (service && typeof service.bookQuota === "function") quota = service.bookQuota(); } catch { quota = null; }
    if (!quota) { bookQuotaChip.hidden = true; return; }
    bookQuotaChip.hidden = false;
    bookQuotaChip.textContent = String(quota.label || "") + (quota.done ? " · " + String(quota.hint || "") : "");
    bookQuotaChip.dataset.reached = quota.done ? "true" : "false";
  };
  if (chapterTinderBtn && chapterTinderBtn.parentNode) {
    try { chapterTinderBtn.parentNode.insertBefore(bookQuotaChip, chapterTinderBtn.nextSibling); } catch { /* чип просто останется скрытым */ }
  }
  /* v5.80: внешняя запись карточки приходит раньше, чем SRS перечитает базу
     (там задержка 50 мс), поэтому сначала обновляем список, потом считаем. */
  document.addEventListener("ear:srschange", event => {
    paintBookQuotaChip();
    const action = event?.detail?.action;
    if (action !== "save" && action !== "remove") return;
    try { Promise.resolve(apiRef?.srs?.refresh?.()).then(paintBookQuotaChip, () => {}); } catch { /* SRS ещё не готов */ }
  });
  document.addEventListener("ear:chapterchange", paintBookQuotaChip);
  queueMicrotask(paintBookQuotaChip);
  /* v5.75: «Поток» — один тап, без словаря и без прерывания чтения.
     Незнакомое слово тихо помечается, счётчик живёт рядом с книжной нормой. */
  const flowState = { active: false, flags: new Map(), scope: "" };
  const flowToggle = document.createElement("button");
  flowToggle.type = "button";
  flowToggle.className = "reader-flow-toggle";
  flowToggle.setAttribute("data-testid", "reader-flow-toggle");
  flowToggle.setAttribute("aria-pressed", "false");
  flowToggle.textContent = "Поток";
  const flowCount = document.createElement("button");
  flowCount.type = "button";
  flowCount.className = "reader-flow-count";
  flowCount.setAttribute("data-testid", "reader-flow-count");
  flowCount.hidden = true;
  flowCount.textContent = "Флажков: 0";
  const flowHandoff = document.createElement("dialog");
  flowHandoff.className = "reader-flow-handoff";
  flowHandoff.setAttribute("data-testid", "reader-flow-handoff");
  const flowHandoffTitle = document.createElement("h3");
  flowHandoffTitle.textContent = "Передать 5 из 5";
  const flowHandoffList = document.createElement("p");
  flowHandoffList.className = "reader-flow-handoff-list";
  const flowHandoffNote = document.createElement("p");
  flowHandoffNote.className = "reader-flow-handoff-note";
  flowHandoffNote.textContent = "Только помеченные слова. Дневная книжная норма — до 5 новых слов.";
  const flowHandoffActions = document.createElement("div");
  flowHandoffActions.className = "reader-flow-handoff-actions";
  const flowHandoffSend = document.createElement("button");
  flowHandoffSend.type = "button"; flowHandoffSend.className = "reader-flow-handoff-send"; flowHandoffSend.textContent = "Передать 5";
  const flowHandoffClose = document.createElement("button");
  flowHandoffClose.type = "button"; flowHandoffClose.className = "reader-flow-handoff-close"; flowHandoffClose.textContent = "Закрыть";
  flowHandoffActions.append(flowHandoffSend, flowHandoffClose);
  flowHandoff.append(flowHandoffTitle, flowHandoffList, flowHandoffNote, flowHandoffActions);
  document.body.append(flowHandoff);

  const readFlowStore = () => {
    try {
      const raw = globalThis.localStorage?.getItem?.(READER_FLOW_FLAGS_LS);
      const data = raw ? JSON.parse(raw) : {};
      return data && typeof data === "object" && !Array.isArray(data) ? data : {};
    } catch { return {}; }
  };
  const writeFlowStore = store => {
    try { globalThis.localStorage?.setItem?.(READER_FLOW_FLAGS_LS, JSON.stringify(store || {})); return true; }
    catch { return false; }
  };
  const currentFlowScope = () => readerFlowScopeKey(currentBook?.book_id, reader.chapter?.chapter_index ?? 0);
  const flowEntries = () => [...flowState.flags.values()].filter(entry => entry && entry.word).slice(0, 5);
  const flowWords = () => flowEntries().map(entry => entry.word);
  const sentenceAround = element => {
    try {
      const host = element?.closest?.("p, li, blockquote, .chunk, .sentence") || element?.parentElement;
      if (!host) return "";
      const range = document.createRange();
      range.selectNodeContents(host);
      range.setEnd(element, 0);
      return sentenceAtOffset(host.textContent, range.toString().length);
    } catch { return ""; }
  };
  /* v5.78: флажок снимается только после подтверждённого сохранения карточки. */
  const dropSavedFlags = (scope, savedWords) => {
    const gone = new Set((savedWords || []).map(word => String(word || "").toLowerCase()));
    if (!gone.size) return;
    if (scope === flowState.scope) {
      for (const key of gone) flowState.flags.delete(key);
      saveFlowScope();
      paintFlow();
      paintFlaggedWords();
      return;
    }
    const store = readFlowStore();
    store[scope] = normalizeReaderFlowFlags(store[scope]).filter(entry => !gone.has(entry.word.toLowerCase()));
    writeFlowStore(store);
  };
  const saveFlowScope = () => {
    if (!flowState.scope) return false;
    const store = readFlowStore();
    store[flowState.scope] = [...flowState.flags.values()].map(entry => ({ word: entry.word, sentence: entry.sentence || "" }));
    return writeFlowStore(store);
  };
  const paintFlaggedWords = () => {
    if (!readerContent) return;
    for (const node of readerContent.querySelectorAll(".w.is-flow-flagged")) node.classList.remove("is-flow-flagged");
    for (const wordEl of readerContent.querySelectorAll(".w")) {
      const word = String(wordEl.textContent || "").trim().replace(/^[^A-Za-z]+|[^A-Za-z'-]+$/g, "").toLowerCase();
      if (word && flowState.flags.has(word)) wordEl.classList.add("is-flow-flagged");
    }
  };
  const loadFlowScope = () => {
    flowState.scope = currentFlowScope();
    const store = readFlowStore();
    const entries = normalizeReaderFlowFlags(store[flowState.scope]);
    flowState.flags = new Map(entries.map(entry => [entry.word.toLowerCase(), entry]));
    paintFlow();
    queueMicrotask(paintFlaggedWords);
    return entries;
  };
  const paintFlow = () => {
    flowCount.textContent = `Флажков: ${flowState.flags.size}`;
    flowCount.hidden = !flowState.active && flowState.flags.size === 0;
    flowToggle.textContent = flowState.active ? "Поток: вкл" : "Поток";
    flowToggle.setAttribute("aria-pressed", String(flowState.active));
    flowToggle.classList.toggle("is-active", flowState.active);
  };
  const openFlowHandoff = () => {
    const entries = flowEntries();
    if (!entries.length) return;
    const total = flowState.flags.size;
    const take = Math.min(5, total);
    flowHandoffTitle.textContent = `Передать ${take} из ${total}`;
    flowHandoffSend.textContent = `Передать ${take}`;
    flowHandoffList.textContent = entries.map(entry => entry.word).join(" · ");
    try { flowHandoff.showModal(); } catch { flowHandoff.setAttribute("open", "open"); }
  };
  flowToggle.addEventListener("click", () => {
    flowState.active = !flowState.active;
    paintFlow();
    if (!flowState.active && flowState.flags.size) openFlowHandoff();
  });
  flowCount.addEventListener("click", openFlowHandoff);
  flowHandoffClose.addEventListener("click", () => { try { flowHandoff.close(); } catch { /* уже закрыт */ } });
  flowHandoffSend.addEventListener("click", async () => {
    const entries = flowEntries();
    if (!entries.length) return;
    const words = entries.map(entry => entry.word);
    const scope = flowState.scope;
    flowHandoffSend.disabled = true;
    let opened = false;
    try {
      const srsModule = await import("./srs.js");
      let service = apiRef && apiRef.srs;
      if (typeof service?.openVocabFunnel !== "function") service = apiRef?.srs || await srsModule.installSRS(apiRef);
      if (typeof service?.openVocabFunnel === "function") {
        service.openVocabFunnel(words.join(". "), {
          intakeSource: "book",
          sourceLabel: "Из книги",
          entries: entries.map(entry => ({ word: entry.word, sentence: entry.sentence || "" })),
          onSaved: saved => dropSavedFlags(scope, saved)
        });
        opened = true;
      }
    } catch (error) {
      notify("Воронка: " + (error?.message || "не удалось открыть"));
    } finally { flowHandoffSend.disabled = false; }
    if (!opened) {
      notify("Воронка ещё загружается — пометки сохранены.");
      return;
    }
    /* Флажки остаются, пока слова не сохранены: отмена воронки ничего не теряет. */
    try { flowHandoff.close(); } catch { /* уже закрыт */ }
  });
  const readerContent = $("reader-content");
  if (readerContent) {
    readerContent.addEventListener("click", event => {
      if (!flowState.active) return;
      const wordEl = event.target?.closest?.(".w");
      if (!wordEl) return;
      const word = String(wordEl.textContent || "").trim().replace(/^[^A-Za-z]+|[^A-Za-z'-]+$/g, "");
      if (!word) return;
      event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation?.();
      const key = word.toLowerCase();
      if (flowState.flags.has(key)) {
        flowState.flags.delete(key);
        wordEl.classList.remove("is-flow-flagged");
      } else {
        flowState.flags.set(key, { word, sentence: sentenceAround(wordEl) });
        wordEl.classList.add("is-flow-flagged");
      }
      saveFlowScope();
      paintFlow();
    }, true);
  }
  document.addEventListener("ear:chapterchange", () => { saveFlowScope(); loadFlowScope(); });
  document.addEventListener("ear:bookchange", () => { saveFlowScope(); loadFlowScope(); });
  if (chapterTinderBtn && chapterTinderBtn.parentNode) {
    try {
      chapterTinderBtn.parentNode.insertBefore(flowToggle, bookQuotaChip.nextSibling);
      chapterTinderBtn.parentNode.insertBefore(flowCount, flowToggle.nextSibling);
    } catch { /* нестандартная разметка — управление останется скрытым */ }
  }
  loadFlowScope();
  queueMicrotask(paintFlow);
  async function beforeAudioChange(bookId) {
    if (currentBook?.book_id !== bookId) return;
    await saveProgress();
    textTimeMs = activeTime();
    audio.unload();
    currentMode = "none";
    updateUI(true);
  }

  async function afterAudioChange(bookId, result) {
    if (currentBook?.book_id !== bookId) return;
    if (!result) {
      currentMode = "none";
      updateUI(true);
      return;
    }
    await audio.load(result.file);
    audio.setRate(settings.rate);
    audio.setSeekStepSec(settings.seekStepSec);
    audio.seekMs(textTimeMs, { manual: false });
    audio.armSmartResume(textTimeMs > 0);
    currentMode = result.mode;
    reader.sync(textTimeMs);
    updateUI(true);
  }

  const library = new Library($("library-list"), {
    onOpen: openBook,
    onBeforeAudioChange: beforeAudioChange,
    onAudioChanged: afterAudioChange,
    getLastBookId: () => settings.lastBookId,
    onBookRemoved: async bookId => {
      if (currentBook?.book_id !== bookId) return;
      await saveProgress(); audio.unload(); reader.clearBook();
      currentBook = null; currentMeta = null; textTimeMs = 0; currentMode = "none";
      $("chapter-title").textContent = "Ночной аудиоридер";
      $("toc-list").replaceChildren(make("p", "Сначала откройте книгу."));
      if (settings.lastBookId === bookId) { settings.lastBookId = null; persistSettings(); }
      updateUI(true); updateShelfButton(); wake.update();
    },
    notify
  });

  let decorTheme = "";
  let badgeShown = null;
  function applyAppIcon() {
    const def = APP_ICONS.find(item => item.id === settings.appIcon) || APP_ICONS[0];
    const iconLink = $("app-icon-link"), manifestLink = $("app-manifest-link");
    if (iconLink && iconLink.getAttribute("href") !== def.icon) iconLink.setAttribute("href", def.icon);
    if (manifestLink && manifestLink.getAttribute("href") !== def.manifest) manifestLink.setAttribute("href", def.manifest);
  }
  function renderIconPicker() {
    const host = $("setting-app-icon"); if (!host) return;
    const items = APP_ICONS.map(def => {
      const item = make("button", undefined, "icon-chip"); item.type = "button"; item.dataset.appIcon = def.id;
      item.setAttribute("role", "radio"); item.setAttribute("aria-checked", String(settings.appIcon === def.id)); item.setAttribute("aria-label", def.name);
      const image = make("img"); image.src = def.icon; image.alt = ""; image.width = 48; image.height = 48; image.decoding = "async";
      item.append(image, make("span", def.name));
      item.addEventListener("click", () => setAppearance({ appIcon: def.id }));
      return item;
    });
    host.replaceChildren(...items);
  }
  /* v5.41: единственный владелец app badge — здесь; Хаб только присылает число через ear:badgehint. */
  let vaultBadgeCount = 0;
  const quietModeOn = () => { try { return localStorage.getItem("hub_quiet_mode_v1") === "1"; } catch { return false; } };
  async function updateBadge() {
    try {
      const nav = globalThis.navigator;
      if (!nav) return;
      const srsDue = settings.appBadgeEnabled ? (Math.max(0, Number(await window.earApp?.srs?.getDueCount?.("Все")) || 0)) : 0;
      const vaultDue = quietModeOn() ? 0 : Math.max(0, Number(vaultBadgeCount) || 0);
      const total = srsDue + vaultDue;
      if (total > 0 && typeof nav.setAppBadge === "function") await nav.setAppBadge(Math.min(total, 99999));
      else if (typeof nav.clearAppBadge === "function") await nav.clearAppBadge();
    } catch { /* The badge is optional. */ }
  }
  document.addEventListener("ear:badgehint", event => {
    vaultBadgeCount = Math.max(0, Number(event?.detail?.count) || 0);
    void updateBadge();
  });
  document.addEventListener("ear:srsready", () => updateBadge());
  document.addEventListener("ear:srschange", () => updateBadge());
  function applySettings() {
    const legacyFont = readExtFont();
    const wantedFont = EXT_FONT_IDS.has(settings.fontFamily) ? settings.fontFamily : legacyFont;
    settings = normalizeSettings(settings);
    if (wantedFont) settings.fontFamily = wantedFont;
    if (legacyFont) { writeExtFont(); if (settings.fontFamily === legacyFont) Promise.resolve().then(() => persistSettings()); }
    const root = document.documentElement;
    /* v5.2 (DEV-01/02): тема и режим Книги EN берутся у Хаба (единая тема / День-Ночь); пока Хаб/модуль открыт, их не трогаем. */
    let look = null, hubBusy = false;
    try { hubBusy = Boolean(hubApi?.isOpen?.()); look = hubApi?.readerAppearance?.() || null; } catch { /* Хаб ещё не установлен */ }
    if (!hubBusy) {
      root.dataset.theme = look?.theme || settings.theme;
      root.dataset.mode = look?.mode || THEME_DEFAULT_MODE[settings.theme] || "dark";
    }
    root.dataset.font = settings.fontFamily;
    root.dataset.textAlign = settings.textAlign;
    root.dataset.margins = settings.textMargins;
    root.dataset.paragraph = settings.paragraphStyle;
    root.dataset.weight = String(settings.fontWeight);
    root.dataset.hyphenation = String(settings.hyphenation);
    root.dataset.readingMode = settings.readingMode;
    $("app").dataset.readingMode = settings.readingMode;
    root.style.setProperty("--font-weight", String(settings.fontWeight));
    root.dataset.speakers = String(settings.speakers);
    root.dataset.simplified = String(settings.simplified);
    root.dataset.immersive = String(settings.immersiveScroll);
    root.style.setProperty("--font-size", settings.fontSize + "px");
    root.style.setProperty("--line-height", String(settings.lineHeight));
    /* v5.3 (DEV-43): color-scheme и theme-color считаем от активного data-mode и реального --bg. */
    const activeMode = document.documentElement.dataset.mode === "dark" ? "dark" : "light";
    const activeBg = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
    document.documentElement.style.colorScheme = activeMode;
    /* v5.91: тот же путь, что у Хаба, — пересоздание тега и фон html/body по --bg. */
    syncThemeMetaColor(activeBg || (activeMode === "dark" ? "#0b0c0f" : "#f6f4ef"));
    /* v5.41: декор рисуем в фактически активной теме — с учётом единой темы Хаба. */
    const effectiveTheme = look?.theme || settings.theme;
    if (decorTheme !== effectiveTheme) {
      decorTheme = effectiveTheme;
      for (const id of ["view-library", "view-srs", "view-profile"]) mountDecor($(id), effectiveTheme);
    }

    $("setting-theme").value = settings.theme;
    renderMood();
    $("setting-font-family").replaceChildren(fontGrid(fontPicker(document, settings.fontFamily, id => setAppearance({ fontFamily: id }))));
    $("setting-text-align").value = settings.textAlign;
    $("setting-text-margins").value = settings.textMargins;
    $("setting-paragraph-style").value = settings.paragraphStyle;
    $("setting-font-weight").value = String(settings.fontWeight);
    $("setting-hyphenation").checked = settings.hyphenation;
    $("setting-reading-mode").value = settings.readingMode;
    $("setting-progress-scope").value = settings.progressScope;
    $("setting-progress-unit").value = settings.progressUnit;
    $("setting-app-badge").checked = settings.appBadgeEnabled;
    renderIconPicker();
    applyAppIcon();
    if (badgeShown !== settings.appBadgeEnabled) { badgeShown = settings.appBadgeEnabled; updateBadge(); }
    $("setting-font").value = settings.fontSize;
    $("font-value").textContent = settings.fontSize + " px";
    $("setting-line").value = settings.lineHeight;
    $("line-value").textContent = settings.lineHeight.toFixed(2);
    $("setting-karaoke").checked = settings.karaoke;
    $("setting-speakers").checked = settings.speakers;
    $("setting-simplified").checked = settings.simplified;
    $("setting-immersiveScroll").checked = settings.immersiveScroll;
    syncRateSliders(settings.rate);
    $("rate-indicator").textContent = settings.rate.toFixed(2) + "×";
    audio.setRate(settings.rate);
    audio.setSeekStepSec(settings.seekStepSec);
    audio.smartResume = settings.smartResume;
    document.documentElement.dataset.readingSurface = settings.readingSurface;
    document.documentElement.dataset.highlightUnit = settings.highlightUnit;
    document.documentElement.style.setProperty("--oled-dim-opacity", String(1 - settings.oledDimmer / 100));
    document.documentElement.style.setProperty("--oled-brightness", String(settings.oledDimmer / 100));
    if (settings.oledDimmer / 100 < 0.99) document.documentElement.dataset.oledDim = "1"; else delete document.documentElement.dataset.oledDim;
    for (const [key, type] of comfortControls) {
      const input = $("setting-" + key);
      if (type === "checkbox") input.checked = settings[key]; else input.value = settings[key];
    }
    $("caption-bluetoothOffsetMs").textContent = "Сдвиг подсветки (Bluetooth): " + settings.bluetoothOffsetMs + " мс";
    $("caption-seekStepSec").textContent = "Шаг перемотки: " + settings.seekStepSec + " с (наушники, кнопки плеера)";
    {
      const n = settings.seekStepSec;
      document.querySelectorAll('[data-action="back"]').forEach(b => { b.setAttribute("aria-label", "Назад " + n + " секунд"); if (b.closest("#night-peek")) b.textContent = "−" + n + "с"; });
      document.querySelectorAll('[data-action="forward"]').forEach(b => {
        b.setAttribute("aria-label", "Вперёд " + n + " секунд");
        const label = b.querySelector(".forward-label");
        if (label) label.textContent = "Вперёд " + n + " сек";
        else if (!b.dataset.icon) b.textContent = "Вперёд " + n + " секунд";
      });
    }
    document.documentElement.style.setProperty("--glow-intensity", String(settings.ambientGlowIntensity));
    document.documentElement.style.setProperty("--glow-size", String(settings.ambientGlowSize));
    document.documentElement.dataset.glow = settings.ambientGlowIntensity > 0 ? "on" : "off";
    $("caption-ambientGlowIntensity").textContent = "Яркость подсветки: " + settings.ambientGlowIntensity + "%" + (settings.readingSurface === "paper" ? " (на «Бумаге» скрыта)" : "");
    $("caption-ambientGlowSize").textContent = "Площадь подсветки: " + settings.ambientGlowSize + "%";
    {
      const rz = $("setting-rareZipfThreshold"); if (rz) rz.value = String(settings.rareZipfThreshold);
    }
    $("caption-oledDimmer").textContent = "Ночной диммер OLED: " + settings.oledDimmer + "%";
    {
      const oled = $("setting-oledDimmer")?.closest("label"); if (oled) oled.hidden = document.documentElement.dataset.mode !== "dark";
      const gi = settings.ambientGlowIntensity, step = gi <= 0 ? "0" : gi <= 50 ? "40" : "85";
      document.querySelectorAll("#glow-steps [data-glow]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.glow === step)));
      const sr = $("setting-reading-surface"); if (sr) sr.value = settings.readingSurface;
    }
    if (!settings.immersiveScroll) $("app").classList.remove("immersive-hidden");
    wake.update();
    reader.updateSettings(settings);
    if (view === "profile") renderProfile().catch(() => {});
    try { paintFontPreview(); } catch { /* превью ещё не смонтировано */ }
    emit("ear:settingschange", { ...settings });
  }

  function buildTOC() {
    const fragment = document.createDocumentFragment();
    for (const chapter of currentMeta.chapters) {
      const button = make("button", undefined, "toc-item");
      button.append(make("span", `${chapter.chapter_index + 1}. ${chapter.m4b_title}`, "toc-title"),
        make("span", formatTime(chapter.duration_ms ?? chapter.end_ms - chapter.start_ms), "toc-duration"),
        make("span", "", "toc-done"));
      button.type = "button";
      button.dataset.chapterIndex = String(chapter.chapter_index);
      button.addEventListener("click", () => {
        closeSheets();
        goChapter(chapter.chapter_index).catch(error => notify(error.message));
      });
      fragment.append(button);
    }
    $("toc-list").replaceChildren(fragment);
    updateTOCSelection(indexAt(activeTime()));
  }

  function updateTOCSelection(index) {
    $("toc-list").querySelectorAll("[data-chapter-index]").forEach(button => {
      const current = Number(button.dataset.chapterIndex) === index;
      button.classList.toggle("current", current);
      const done = Number(button.dataset.chapterIndex) < index;
      button.querySelector(".toc-done").textContent = done ? "✓" : "";
      button.querySelector(".toc-done").setAttribute("aria-label", done ? "Пройдено" : "");
      if (current) button.setAttribute("aria-current", "true");
      else button.removeAttribute("aria-current");
    });
  }

  const nextChapterBtn = $("btn-next-chapter");
  function hideNextChapter() { if (nextChapterBtn) nextChapterBtn.hidden = true; }
  function showNextChapter() {
    if (!nextChapterBtn || !currentMeta) return;
    const index = reader.chapter?.chapter_index ?? indexAt(activeTime());
    if (index >= currentMeta.chapters.length - 1) { nextChapterBtn.hidden = true; notify("Глава закончена. Это последняя глава книги."); return; }
    nextChapterBtn.hidden = false;
    nextChapterBtn.dataset.next = String(index + 1);
  }

  /* Единая точка открытия главы (оглавление, конец главы, плеер): состояние, шапка, ear:chapterchange. */
  async function goChapter(index, { play = false } = {}) {
    const chapter = currentMeta?.chapters[index];
    if (!chapter || opening) return false;
    saveProgress();
    hideNextChapter();
    textTimeMs = chapter.start_ms;
    reader.lastTime = textTimeMs;
    reader.follow = true;
    let fired = false;
    const mark = event => { if (event.detail?.chapter?.chapter_index === index) fired = true; };
    document.addEventListener("ear:chapterchange", mark);
    try {
      if (audio.loaded) audio.seekMs(textTimeMs);
      await reader.showChapter(index);
      if (reader.chapter?.chapter_index !== index) await reader.showChapter(index);
    } finally {
      document.removeEventListener("ear:chapterchange", mark);
    }
    const loaded = reader.chapter;
    if (loaded?.chapter_index === index) {
      $("chapter-title").textContent = chapterBarLabel(loaded.m4b_title) || chapterBarLabel("Глава " + (loaded.chapter_index + 1)) || "Глава";
      $("chapter-title").setAttribute("title", loaded.m4b_title || "");
      $("night-chapter").textContent = loaded.m4b_title;
      updateTOCSelection(index);
      if (!fired) {
        document.dispatchEvent(new CustomEvent("ear:chapterchange", { detail: { bookId: currentBook?.book_id, chapter: loaded } }));
      }
      reader.scroll.scrollTop = 0;
    }
    reader.returnToCurrent();
    navigate("reader");
    saveProgress();
    updateUI(true);
    if (play && audio.loaded && loaded?.chapter_index === index) {
      try { await audio.play({ smart: false }); } catch (error) { notify(error.message); }
    }
    return loaded?.chapter_index === index;
  }
  const openChapter = goChapter, selectChapter = goChapter;

  async function openBook(bookId) {
    const book = library.find(bookId);
    if (!book) throw new Error("Книга не найдена.");
    const generation = ++openGeneration;
    await saveProgress();
    if (generation !== openGeneration) return;

    opening = true;
    audio.pause();
    try {
      const [meta, source] = await Promise.all([
        library.meta(book),
        storage.getAudio(bookId)
      ]);
      const bookFp = bookFingerprintFor(book, meta);
      const progressRaw = await storage.resolveProgress(bookId, bookFp);
      const progress = chooseProgressRecord(progressRaw, readProgressSnapshot(), bookId);
      if (progress?.from_snapshot) {
        void storage.saveProgress(bookId, { chapter_index: progress.chapter_index, current_time_ms: progress.current_time_ms, fingerprint: bookFp }).catch(() => {});
      }
      if (generation !== openGeneration) return;

      audio.unload();
      currentBook = book;
      currentMeta = meta;
      currentMode = source?.mode || "none";
      const endMs = meta.chapters[meta.chapters.length - 1].end_ms;
      const saved = Number(progress?.current_time_ms);
      textTimeMs = Number.isFinite(saved)
        ? Math.max(meta.chapters[0].start_ms, Math.min(saved, endMs - 1))
        : meta.chapters[0].start_ms;

      const coverUrl = await storage.getBookCoverUrl(book).catch(() => "");
      if (generation !== openGeneration) return;
      currentCover = coverUrl || "";
      audio.setBook(book, coverUrl || "./icons/icon.svg");
      updateAmbient(coverUrl);
      audio.setChapter(meta.chapters[indexAt(textTimeMs)]);
      reader.setBook(book, meta, resolvePath(book.meta_url));
      reader.lastTime = textTimeMs;

      buildTOC();
      await reader.showChapter(indexAt(textTimeMs));
      if (generation !== openGeneration) return;

      if (source) {
        try {
          await audio.load(source.file);
          if (generation !== openGeneration) return;
          audio.setRate(settings.rate);
    audio.setSeekStepSec(settings.seekStepSec);
          audio.seekMs(textTimeMs, { manual: false });
          audio.armSmartResume(Boolean(progress && textTimeMs > 0));
        } catch (error) {
          if (error.name === "AbortError") return;
          audio.unload();
          notify(error.message + " Текст книги остаётся доступен.");
        }
      } else {
        notify("Текст открыт. Для прослушивания подключите аудио в библиотеке.");
      }

      settings.lastBookId = bookId;
      persistSettings();
      $("resume-box").hidden = true;
      navigate("reader");
      reader.sync(textTimeMs);
      emit("ear:bookchange", { book, meta });

      if (source && !library.durationChecks.has(bookId)) {
        storage.checkDuration(source.file, meta.expected_duration_ms)
          .then(check => {
            library.durationChecks.set(bookId, check);
            if (check.warning && currentBook?.book_id === bookId) {
              notify(
                "Возможно, подключён другой файл: расхождение длительности " +
                `${(Math.abs(check.differenceMs) / 1000).toFixed(1)} сек.`
              );
            }
          })
          .catch(error => {
            library.durationChecks.set(bookId, { error: error.message });
          });
      }
    } finally {
      if (generation === openGeneration) {
        opening = false;
        updateUI(true);
      }
    }
  }

  function updateAmbient(coverUrl) {
    const request = ++ambientRequest;
    /* v5.45 (TASK 3): оттенок обложки живёт только на оболочке #app (её ::before),
       а не на :root. Иначе инлайн --ambient-1/2 перебивал палитру темы и туман Хаба. */
    const shell = document.getElementById("app") || document.documentElement;
    applyAmbient(shell, FALLBACK_AMBIENT);
    if (!coverUrl) return;
    extractDominantColors(coverUrl).then(colors => {
      if (request === ambientRequest) applyAmbient(shell, colors);
    }).catch(() => {});
  }

  function sleepLabel() {
    if (audio.sleep.mode === "off") return "";
    if (audio.sleep.mode === "chapter") return "Глава";
    const remaining = Math.max(0, audio.sleep.deadlineMs - Date.now());
    return formatTime(remaining);
  }

  function updateUI(force = false) {
    const now = performance.now();
    if (!force && now - lastUIAt < 200) return;
    lastUIAt = now;

    const timeMs = activeTime();
    const descriptor = currentMeta?.chapters[indexAt(timeMs)];
    const active = reader.getActive();
    const duration = descriptor ? descriptor.end_ms - descriptor.start_ms : 0;
    const relative = descriptor
      ? Math.min(duration, Math.max(0, timeMs - descriptor.start_ms)) : 0;

    $("player-chapter").textContent = descriptor?.m4b_title ||
      (currentBook ? "Аудио не подключено" : "Выберите книгу");
    $("player-time").textContent =
      `${formatTime(relative)} / ${formatTime(duration)}`;
    if (!seeking) {
      $("chapter-seek").value = duration
        ? String(Math.round(relative / duration * 1000)) : "0";
    }
    $("chapter-seek").disabled = !audio.loaded;

    document.querySelectorAll('[data-action="play"]').forEach(button => {
      if (button.dataset.icon) {
        const name = audio.playing ? "pause" : "play";
        if (button.dataset.iconName !== name) setIcon(button, name, { size: Number(button.dataset.iconSize) || 22 });
      } else button.textContent = audio.playing ? "Ⅱ" : "▶";
      button.setAttribute("aria-label", audio.playing ? "Пауза" : "Воспроизвести");
    });

    const sleepText = sleepLabel();
    if ($("sleep-label").textContent !== sleepText) $("sleep-label").textContent = sleepText;
    $("night-clock").textContent = new Date().toLocaleTimeString("ru-RU", {
      hour: "2-digit",
      minute: "2-digit"
    });
    $("night-chapter").textContent = descriptor?.m4b_title || "Книга не открыта";
    const phrase = active.chunk?.text || "Сейчас нет активной фразы.";
    if ($("night-phrase").textContent !== phrase) {
      $("night-phrase").textContent = phrase;
    }
    updatePlayerVisibility();
  }

  async function diagnostics() {
    const state = await storage.diagnostics();
    const active = reader.getActive();
    const check = currentBook
      ? library.durationChecks.get(currentBook.book_id) : null;
    const diagnostic = {
      ...state,
      audioMode: currentMode,
      audioLoaded: audio.loaded,
      bookId: currentBook?.book_id || null,
      chapterIndex: currentMeta ? indexAt(activeTime()) : null,
      chapterId: active.chapter?.chapter_id || null,
      chunkId: active.chunk?.id || null,
      wordIndex: active.wordIndex,
      currentTimeMs: Math.round(activeTime()),
      browserDurationMs: Number.isFinite(audio.el.duration)
        ? Math.round(audio.el.duration * 1000) : null,
      expectedDurationMs: currentMeta?.expected_duration_ms || null,
      durationCheck: check || "Проверка ещё не выполнена",
      sleep: { ...audio.sleep }
    };
    $("diagnostics").textContent = JSON.stringify(diagnostic, null, 2);
  }

  function hideNightText() {
    clearTimeout(nightTimer);
    $("night-peek").classList.remove("revealed");
    $("night-reveal").textContent = "Подглядеть текст";
    $("night-reveal").setAttribute("aria-pressed", "false");
  }

  const nightLock = (() => {
    const peek = $("night-peek");
    const lockBtn = make("button", "🔒 Заблокировать экран", "night-lock-btn"); lockBtn.type = "button";
    const overlay = make("div", undefined, "night-lock"); overlay.hidden = true;
    const hold = make("button", undefined, "night-lock-hold"); hold.type = "button";
    const fill = make("i", undefined, "night-lock-fill"); const text = make("span", "Удерживайте 1 сек, чтобы разблокировать");
    hold.append(fill, text); overlay.append(hold);
    peek.querySelector(".night-top")?.append(lockBtn); peek.append(overlay);
    let timer = 0;
    /* v5.6 (P1-09): вибрация идёт через общий звуковой слой, который знает про Тихий режим. */
    const vibe = p => {
      try {
        const sound = window.earApp?.sound;
        if (sound?.vibrate) { sound.vibrate(Number(p) >= 20 ? "dossier" : "pocket"); return; }
        navigator.vibrate?.(p);
      } catch { /* вибрация не критична */ }
    };
    const stop = () => { clearTimeout(timer); timer = 0; fill.classList.remove("filling"); };
    const unlock = () => { stop(); overlay.hidden = true; peek.classList.remove("locked"); vibe(25); };
    const lock = () => { overlay.hidden = false; peek.classList.add("locked"); vibe(15); };
    lockBtn.addEventListener("click", lock);
    hold.addEventListener("pointerdown", event => { event.preventDefault(); clearTimeout(timer); fill.classList.add("filling"); timer = setTimeout(unlock, 1000); });
    for (const name of ["pointerup", "pointercancel", "pointerleave"]) hold.addEventListener(name, stop);
    overlay.addEventListener("click", event => event.stopPropagation());
    window.addEventListener("pagehide", unlock);
    return { reset: unlock };
  })();

  function closeNight() {
    nightLock.reset();
    hideNightText();
    $("night-peek").hidden = true;
    $("app").inert = false;
    $("night-open").focus({ preventScroll: true });
  }

  window.addEventListener("pagehide", () => { clearTimeout(nightTimer); if (!$("night-peek").hidden) closeNight(); else { nightLock.reset(); hideNightText(); } });

  $("night-open").addEventListener("click", () => {
    if (!currentBook) {
      notify("Сначала откройте книгу.");
      return;
    }
    closeSheets();
    hideNightText();
    nightLock.reset();
    $("night-peek").hidden = false;
    $("app").inert = true;
    updateUI(true);
    $("night-reveal").focus({ preventScroll: true });
  });

  $("night-close").addEventListener("click", closeNight);
  $("night-reveal").addEventListener("click", () => {
    if ($("night-peek").classList.contains("revealed")) {
      hideNightText();
      return;
    }
    $("night-peek").classList.add("revealed");
    $("night-reveal").textContent = "Снова затемнить";
    $("night-reveal").setAttribute("aria-pressed", "true");
    nightTimer = setTimeout(hideNightText, 10000);
  });

  document.addEventListener("keydown", event => {
    /* v5.59: ночной просмотр — верхний слой; Escape гасит только его и не идёт дальше в Хаб. */
    if (event.key === "Escape" && !$("night-peek").hidden) { event.stopPropagation(); closeNight(); }
  });

  document.querySelectorAll("[data-view]").forEach(button => {
    button.addEventListener("click", () => {
      const target = button.dataset.view;
      if (target === "reader" && view === "reader") {
        /* Repeated tap on «Книга»: scroll back to the current place, otherwise highlight the reading modes. */
        const back = $("return-current");
        if (back && !back.hidden && settings.readingMode !== "read") back.click(); else apiRef.reading?.pulseModes?.();
        return;
      }
      navigate(target);
    });
  });
  $("library-open").addEventListener("click", () => navigate(view === "library" ? "reader" : "library"));

  $("toc-open").addEventListener("click", () => {
    openSheet("bottom-sheet-toc");
    requestAnimationFrame(() => {
      $("toc-list").querySelector(".current")
        ?.scrollIntoView({ block: "nearest" });
    });
  });

  /* v5.8: Настройки чтения — две вкладки; системные блоки живут в «Настройках MONOLITH». */
  const SETTINGS_TAB_GROUPS = { reading: ["settings-group-appearance"], study: ["settings-group-audio", "settings-group-study", "settings-group-ai-reading"] };
  let settingsTab = "reading";
  const settingsGridEl = document.getElementById("settings-grid");
  const settingsTabBar = make("div", undefined, "settings-tabs"); settingsTabBar.setAttribute("role", "tablist");
  const settingsTabButtons = {};
  for (const [id, label] of [["reading", "Чтение"], ["study", "Аудио и учёба"]]) {
    const b = make("button", label, "settings-tab"); b.type = "button"; b.setAttribute("role", "tab"); b.dataset.tab = id;
    b.addEventListener("click", () => applySettingsTab(id));
    settingsTabButtons[id] = b; settingsTabBar.append(b);
  }
  settingsGridEl?.before(settingsTabBar);
  function applySettingsTab(tab) {
    settingsTab = tab === "study" ? "study" : "reading";
    for (const [id, b] of Object.entries(settingsTabButtons)) { b.setAttribute("aria-selected", String(id === settingsTab)); b.classList.toggle("active", id === settingsTab); }
    if (!settingsGridEl) return;
    for (const g of settingsGridEl.children) {
      if (!g.id?.startsWith("settings-group-")) continue;
      g.hidden = !SETTINGS_TAB_GROUPS[settingsTab].includes(g.id);
    }
  }
  watchMutations(settingsGridEl, { childList: true }, () => applySettingsTab(settingsTab));
  applySettingsTab("reading");
  const SYSTEM_SECTIONS = new Set(["settings-group-ai", "settings-maintenance", "offline-panel", "settings-packs", "settings-group-memory", "btn-open-guide"]);
  const openHubSettingsAt = section => {
    const sheet = $("bottom-sheet-settings"); if (sheet?.open) sheet.close();
    window.dispatchEvent(new CustomEvent("hub:open-settings", { detail: { section } }));
  };
  const showSettings = (tab, scrollTo) => {
    if (tab === "system" || (typeof scrollTo === "string" && SYSTEM_SECTIONS.has(scrollTo))) { openHubSettingsAt(scrollTo || "settings-group-ai"); return; }
    applySettingsTab(tab === "study" ? "study" : "reading");
    openSheet("bottom-sheet-settings");
    if (typeof scrollTo === "string") requestAnimationFrame(() => { const g = document.getElementById(scrollTo); if (g) { g.open = true; g.scrollIntoView({ block: "start" }); } });
  };
  $("settings-bridge-btn")?.addEventListener("click", () => openHubSettingsAt("settings-group-ai"));

  $("settings-open").addEventListener("click", () => showSettings());
  const guideButton = $("btn-open-guide");
  guideButton?.addEventListener("click", () => {
    guideButton.setAttribute("aria-busy", "true");
    import("./guide.js")
      .then(guide => guide.openGuide({ trigger: guideButton }))
      .catch(error => notify("Не удалось открыть руководство: " + error.message))
      .finally(() => guideButton.removeAttribute("aria-busy"));
  });
  document.addEventListener("ear:opensettings", event => showSettings(event.detail?.tab, event.detail?.scroll));
  /* v5.20: единственная кнопка 1.00× — раскрывает/сворачивает строку скорости плеера. */
  $("rate-indicator").addEventListener("click", () => {
    const row = document.querySelector("#player [data-rate-row]");
    if (!row) return;
    row.hidden = !row.hidden;
    $("rate-indicator").setAttribute("aria-expanded", String(!row.hidden));
  });
  $("sleep-indicator").addEventListener("click", () => showSettings("study"));

  const controls = [
    ["setting-theme", "theme", element => element.value],
    ["setting-text-align", "textAlign", element => element.value],
    ["setting-text-margins", "textMargins", element => element.value],
    ["setting-paragraph-style", "paragraphStyle", element => element.value],
    ["setting-font-weight", "fontWeight", element => Number(element.value)],
    ["setting-hyphenation", "hyphenation", element => element.checked],
    ["setting-reading-mode", "readingMode", element => element.value],
    ["setting-progress-scope", "progressScope", element => element.value],
    ["setting-progress-unit", "progressUnit", element => element.value],
    ["setting-app-badge", "appBadgeEnabled", element => element.checked],
    ["setting-immersiveScroll", "immersiveScroll", element => element.checked],
    ["setting-font", "fontSize", element => Number(element.value)],
    ["setting-line", "lineHeight", element => Number(element.value)],
    ["setting-karaoke", "karaoke", element => element.checked],
    ["setting-speakers", "speakers", element => element.checked],
    ["setting-simplified", "simplified", element => element.checked]
  ];

  controls.forEach(([id, key, read]) => {
    const element = $(id);
    const eventName = element.type === "range" ? "input" : "change";
    element.addEventListener(eventName, () => {
      settings[key] = read(element);
      applySettings();
      persistSettings();
    });
  });

  /* v5.7 (UI-03): три ползунка скорости (плеер, «Ещё», Настройки) всегда синхронны. */
  const setRateFromUi = value => {
    settings.rate = clampReaderRate(value);
    applySettings();
    persistSettings();
  };
  document.querySelectorAll("[data-rate-slider]").forEach(slider => slider.addEventListener("input", () => setRateFromUi(Number(slider.value))));
  document.querySelectorAll("[data-rate-reset]").forEach(button => button.addEventListener("click", () => setRateFromUi(1)));
  document.querySelectorAll("[data-rate-step]").forEach(button => button.addEventListener("click", () => setRateFromUi(settings.rate + 0.05 * Number(button.dataset.rateStep))));

  $("setting-sleep").addEventListener("change", () => {
    if ($("setting-sleep").value === "chapter" && !audio.chapter) {
      notify("Сначала откройте главу.");
      $("setting-sleep").value = "off";
      return;
    }
    audio.setSleep($("setting-sleep").value);
  });

  audio.addEventListener("sleepchange", () => {
    $("setting-sleep").value = String(audio.sleep.mode);
    updateUI(true);
  });

  document.querySelectorAll("[data-action]").forEach(button => {
    button.addEventListener("click", async () => {
      try {
        if (!audio.loaded) {
          notify("Подключите аудиофайл на вкладке «Библиотека».");
          return;
        }
        switch (button.dataset.action) {
          case "play":
            await audio.toggle({ smart: true });
            break;
          case "back":
            audio.jumpRelativeSec(-settings.seekStepSec);
            break;
          case "forward":
            audio.jumpRelativeSec(settings.seekStepSec);
            break;
          case "repeat":
            audio.repeatCurrentChunk();
            break;
          case "prev-chunk":
            reader.stepChunk(-1);
            break;
          case "next-chunk":
            reader.stepChunk(1);
            break;
        }
      } catch (error) {
        notify(error.message);
      }
      updateUI(true);
    });
  });

  $("chapter-seek").addEventListener("input", () => {
    seeking = true;
  });
  $("chapter-seek").addEventListener("change", () => {
    const descriptor = currentMeta?.chapters[indexAt(activeTime())];
    seeking = false;
    if (!descriptor || !audio.loaded) return;
    const duration = descriptor.end_ms - descriptor.start_ms;
    const target = descriptor.start_ms +
      Number($("chapter-seek").value) / 1000 * duration;
    audio.seekMs(target);
    saveProgress();
  });
  $("chapter-seek").addEventListener("pointercancel", () => {
    seeking = false;
  });

  audio.addEventListener("tick", event => {
    if (opening || !currentBook || !audio.loaded) return;
    textTimeMs = event.detail.timeMs;
    reader.sync(textTimeMs);

    if (audio.playing && Date.now() - lastSaveAt >= 3000) saveProgress();
    updateUI();
  });

  audio.beforeSmartPlay = timeMs => reader.getSmartResumePoint(timeMs);
  audio.onSmartNotice = message => { if (message) notify(message); };

  audio.addEventListener("state", () => {
    wake.update();
    if (!audio.playing) saveProgress();
    updateUI(true);
  });

  audio.addEventListener("error", event => notify(event.detail.message));
  audio.addEventListener("chapterend", () => { updateUI(true); showNextChapter(); });
  audio.addEventListener("state", event => { if (event.detail?.playing) hideNextChapter(); });
  nextChapterBtn?.addEventListener("click", () => {
    const index = Number(nextChapterBtn.dataset.next);
    if (Number.isInteger(index)) goChapter(index, { play: true }).catch(error => notify(error.message));
  });

  audio.setNavigation(
    () => goChapter(Math.max(0, indexAt(activeTime()) - 1)),
    () => goChapter(Math.min(
      (currentMeta?.chapters.length || 1) - 1,
      indexAt(activeTime()) + 1
    ))
  );

  document.addEventListener("visibilitychange", () => {
    saveProgress();
    wake.update();
    if (!document.hidden) { updateUI(true); updateBadge(); }
  });

  window.addEventListener("pagehide", () => {
    saveProgress();
    pageInactive = true; wake.update();
  });

  window.addEventListener("pageshow", async event => {
    pageInactive = false; wake.update();
    if (!event.persisted) return;
    library.refresh().catch(error => notify(error.message));
    const book = currentBook;
    if (book) {
      const cover = await storage.getBookCoverUrl(book).catch(() => "");
      if (currentBook === book) audio.setBook(book, cover || "./icons/icon.svg");
    }
  });

  $("diagnostics-refresh").addEventListener("click", () => {
    diagnostics().catch(error => notify(error.message));
  });

  $("diagnostics-details").addEventListener("toggle", () => {
    if ($("diagnostics-details").open) {
      diagnostics().catch(error => notify(error.message));
    }
  });

  $("export-data").addEventListener("click", async () => {
    try {
      await saveProgress();
      await settingsChain;
      const data = await storage.exportData();
      const blob = new Blob([JSON.stringify(data, null, 2)],
        { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = make("a");
      anchor.href = url;
      anchor.download = "ear-reader-backup.json";
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (error) {
      notify(error.message);
    }
  });

  $("import-data").addEventListener("click", () => $("import-file").click());

  $("import-file").addEventListener("change", async () => {
    const file = $("import-file").files?.[0];
    $("import-file").value = "";
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      notify("Файл экспорта слишком большой: максимум 5 МиБ.");
      return;
    }
    try {
      if (!window.confirm(
        "Импортировать настройки и прогресс? Совпадающие записи будут заменены."
      )) return;
      await saveProgress();
      await settingsChain;
      audio.pause();
      await saveChain;
      const data = JSON.parse(await file.text());
      await storage.importData(data);
      location.reload();
    } catch (error) {
      notify("Не удалось импортировать: " + error.message);
    }
  });

  $("resume-button").addEventListener("click", () => {
    if (settings.lastBookId) {
      openBook(settings.lastBookId).catch(error => notify(error.message));
    }
  });

  // ----- Block 9A: icons, mini-player, more sheet, profile and settings groups -----
  mountStaticIcons(document);
  setIcon($("sleep-indicator"), "moon", { label: "Таймер сна и ночной режим", size: 18 });
  setIcon($("mini-toggle"), "pause", { label: "Пауза", size: 24 });
  installEmojiIcons(document.body);
  $("mini-open").addEventListener("click", () => navigate("reader"));
  $("mini-toggle").addEventListener("click", () => { audio.pause(); updateUI(true); });
  $("player-more").addEventListener("click", () => { dedupeMoreSheet(); mountScenarioRows(); openSheet("bottom-sheet-more"); });
  $("more-settings").addEventListener("click", () => showSettings("reading"));
  $("library-add").addEventListener("click", () => library.openImportPicker?.());

  function saveTextFile(text, name, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const anchor = make("a"); anchor.href = url; anchor.download = name;
    document.body.append(anchor); anchor.click(); anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  const localDate = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const field = (parent, label, control, checkbox = false) => {
    const wrapper = make("label", undefined, checkbox ? "check" : undefined);
    if (checkbox) wrapper.append(control, document.createTextNode(label));
    else wrapper.append(make("span", label), control);
    parent.append(wrapper); return control;
  };
  const checkbox = () => { const input = make("input"); input.type = "checkbox"; return input; };
  const selectOf = options => {
    const select = make("select");
    for (const [value, text] of options) { const option = make("option", text); option.value = String(value); select.append(option); }
    return select;
  };

  const autopause = field(settingsBody("audio"), "Автопауза при открытии слова", checkbox(), true); autopause.id = "setting-autopause";
  autopause.addEventListener("change", () => {
    const dictionary = window.earApp?.dictionary;
    if (!dictionary) { notify("Словарь ещё загружается."); autopause.checked = true; return; }
    dictionary.setOptions({ autoPauseOnWordTap: autopause.checked }).catch(error => notify(error.message));
  });
  const study = settingsBody("study");
  const autoDifficulty = field(study, "Авто-усложнение карточек", checkbox(), true); autoDifficulty.id = "setting-srs-autoDifficulty";
  const tabBadge = field(study, "Число повторов на вкладке «Слова»", checkbox(), true); tabBadge.id = "setting-srs-showTabBadge";
  const newPerDay = field(study, "Новых слов в день", selectOf([5, 10, 15, 20, 25, 30].map(n => [n, String(n)]))); newPerDay.id = "setting-srs-newCardsPerDay";
  const retention = field(study, "Целевая запоминаемость", selectOf([[0.8, "80% · мягче"], [0.85, "85% · спокойно"], [0.9, "90% · стандарт"], [0.92, "92% · IELTS"], [0.95, "95% · строже"]])); retention.id = "setting-srs-desiredRetention";
  const srsControls = [[autoDifficulty, "autoDifficulty", "checked"], [tabBadge, "showTabBadge", "checked"], [newPerDay, "newCardsPerDay", "value"], [retention, "desiredRetention", "value"]];
  for (const [control, key, prop] of srsControls) {
    control.addEventListener("change", () => {
      const srs = window.earApp?.srs;
      if (!srs) { notify("Тренажёр ещё загружается."); return; }
      const value = prop === "checked" ? control.checked : Number(control.value);
      srs.setOptions({ [key]: value }).catch(error => { notify(error.message); syncExternalSettings(); });
    });
  }
  async function syncExternalSettings() {
    const dictionary = window.earApp?.dictionary, srs = window.earApp?.srs;
    if (dictionary) { await dictionary.ready; autopause.checked = dictionary.options.autoPauseOnWordTap; }
    if (srs) {
      await srs.ready;
      const options = srs.options;
      for (const [control, key, prop] of srsControls) {
        if (prop === "checked") control.checked = Boolean(options[key]);
        else control.value = String(options[key]);
      }
    }
  }
  document.addEventListener("ear:dictionaryready", () => syncExternalSettings().catch(() => {}));
  document.addEventListener("ear:srsready", () => syncExternalSettings().catch(() => {}));
  $("settings-open").addEventListener("click", () => syncExternalSettings().catch(() => {}));

  const needSrs = () => { const srs = window.earApp?.srs; if (!srs) throw new Error("Тренажёр ещё загружается."); return srs; };
  const action = (label, handler, host) => {
    const buttonNode = make("button", label); buttonNode.type = "button";
    buttonNode.addEventListener("click", () => Promise.resolve().then(handler).catch(error => notify(error.message)));
    host.append(buttonNode); return buttonNode;
  };
  const dictGrid = $("settings-dict-grid"), dictStack = $("settings-dict-stack");
  const backupFile = make("input"); backupFile.type = "file"; backupFile.accept = ".json,application/json"; backupFile.hidden = true;
  action("JSON-бэкап", async () => saveTextFile(JSON.stringify(await needSrs().exportFullBackup(), null, 2), `ear_full_backup_${localDate()}.json`, "application/json"), dictGrid);
  action("Импорт JSON", () => backupFile.click(), dictGrid);
  action("CSV для Anki", async () => saveTextFile((await needSrs().exportAnkiCSV()).replace(/^\uFEFF/, ""), `ear_srs_anki_${localDate()}.csv`, "text/csv;charset=utf-8"), dictGrid);
  action("CSV для Excel", async () => saveTextFile(await needSrs().exportAnkiCSV(), `ear_srs_excel_${localDate()}.csv`, "text/csv;charset=utf-8"), dictGrid);
  action("Обновить слова из словаря v2", async () => {
    const result = await needSrs().enrichCardsFromDict(progress => { if (progress.total) notify(`Слова: ${progress.completed} / ${progress.total}`); });
    notify(`Готово: дополнено ${result.updated}, ошибок ${result.failed}.`);
  }, dictStack);
  backupFile.addEventListener("change", async () => {
    const file = backupFile.files?.[0]; backupFile.value = "";
    if (!file) return;
    try {
      if (file.size > 25 * 1048576) throw new Error("Файл больше 25 МиБ.");
      if (!window.confirm("Объединить полный бэкап с текущими данными без удаления новых записей?")) return;
      const summary = await needSrs().importFullBackup(JSON.parse(await file.text()));
      notify(`Импорт: карточек ${summary.cards}, пропущено более новых ${summary.skipped}. Перезапустите приложение для всех настроек.`);
    } catch (error) { notify(error.message); }
  });
  dictStack?.after(backupFile);

  // Profile
  const profileRoot = $("profile-root");
  const profileCache = { chapters: 0 };
  async function profileStats() {
    const [cards, progress, srsRecord] = await Promise.all([
      storage.all("srs_cards"), storage.all("progress"), storage.get("settings", "srs")
    ]);
    const active = cards.filter(card => card.status !== "known" && card.status !== "queued");
    const mastered = cards.filter(card => card.status === "known" || card.fsrs_state === "mastered").length;
    const chapters = progress.reduce((sum, item) => sum + Math.max(0, Number(item.chapter_index) || 0), 0);
    const streak = streakFromHistory(srsRecord?.value?.history || {});
    return { total: cards.length, active: active.length, mastered, chapters, streak };
  }
  /* ===== v2.1: живое превью шрифта и сценарии ===== */
  let fontPreview = null;
  const PREVIEW_SAMPLE = "\u201cIt was a bright, cold morning,\u201d she said, closing the window with care. \u201cThe clocks, as far as I can tell, are still wrong.\u201d";
  function previewText() {
    for (const c of reader.chapter?.chunks || []) {
      if (c.type === "chapter_header") continue;
      const t = String(c.text || "").replace(/\s+/g, " ").trim(), w = t ? t.split(" ").length : 0;
      if (w >= 12 && w <= 42 && /[.!?\u201d"]$/.test(t)) return t;
    }
    return PREVIEW_SAMPLE;
  }
  function fontLabel() {
    const f = Array.isArray(FONT_FAMILIES) ? FONT_FAMILIES.find(x => (x?.id ?? x) === settings.fontFamily) : null;
    return f?.name || f?.label || settings.fontFamily;
  }
  /* v5.41: Safari < 16.4 не поддерживает lookbehind — делим превью по границам предложений вручную. */
  function splitPreviewSentences(text) {
    const marked = String(text || "").replace(/([.!?\u201d"])\s+/gu, "$1\u0001");
    return marked.split(/\u0001+/u).filter(Boolean);
  }
  function paintFontPreview() {
    if (!fontPreview) return;
    const { cap, body } = fontPreview;
    cap.textContent = `${fontLabel()} \u00b7 ${settings.fontWeight} \u00b7 ${settings.fontSize} px`;
    const text = previewText();
    if (text !== fontPreview.text) {
      fontPreview.text = text;
      const parts = splitPreviewSentences(text), first = parts.shift(), rest = parts.join(" ");
      body.replaceChildren(...[first, rest].filter(Boolean).map(t => { const p = make("p"); p.textContent = t; return p; }));
    }
  }
  /* v5.31: Справка и форматы книг — 16×16 MONOLITH-шеврон вместо сырого «›».
   index.html вне правок v5.31, поэтому слот обновляется безопасным DOM здесь. */
function mountSettingsMonolithChevrons(doc = document) {
  if (!doc?.querySelectorAll) return;
  const ns = "http://www.w3.org/2000/svg";
  for (const slot of doc.querySelectorAll(".settings-wide-chevron")) {
    if (slot.querySelector("svg")) continue;
    const svg = doc.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("width", "16");
    svg.setAttribute("height", "16");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    const path = doc.createElementNS(ns, "path");
    path.setAttribute("d", "M6.2 3.4 10.8 8l-4.6 4.6");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.7");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.append(path);
    slot.replaceChildren(svg);
  }
}

function mountFontPreview() {
    const grid = $("setting-font-family");
    if (!grid || fontPreview) return;
    const box = make("div", undefined, "font-live-preview"); box.setAttribute("aria-label", "Предпросмотр шрифта");
    const cap = make("p", undefined, "font-live-caption"), body = make("div", undefined, "font-live-body"); body.lang = "en";
    box.append(cap, body); grid.before(box);
    fontPreview = { box, cap, body, text: "" }; paintFontPreview();
    document.addEventListener("ear:chapterchange", () => paintFontPreview());
  }
  const PRESET_LS = "ear_preset_prev_v1";
  const readPreset = () => { try { const v = JSON.parse(localStorage.getItem(PRESET_LS) || "null"); return v && typeof v === "object" ? v : null; } catch { return null; } };
  const writePreset = v => { try { if (v) localStorage.setItem(PRESET_LS, JSON.stringify(v)); else localStorage.removeItem(PRESET_LS); } catch { /* хранилище недоступно */ } };
  const SCENARIOS = [["walk", "Прогулка", "headphones"], ["sleep", "Перед сном", "moon"], ["study", "Учёба", "reader"]];
  const scenarioRows = new Set();
  function snapshotPrefs() {
    const s = settings, l = apiRef.learning?.options || {}, a = apiRef.aiTutor?.options || {};
    return { settings: { readingMode: s.readingMode, smartResume: s.smartResume, seekStepSec: s.seekStepSec, oledDimmer: s.oledDimmer, rate: s.rate, theme: s.theme, readingSurface: s.readingSurface },
      learning: { blurTextMode: l.blurTextMode, highlightSrsWords: l.highlightSrsWords }, ai: { nightHide: a.nightHide }, sleep: audio.sleep?.mode ?? "off" };
  }
  const defined = o => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v !== undefined));
  let pendingSleep = null, scenarioBusy = false, scenarioModified = false, scenarioApplied = null, scenarioChain = Promise.resolve();
  const setSleepSafe = mode => {
    try { if (audio.loaded) { audio.setSleep(mode); pendingSleep = null; return true; } } catch { /* таймер сна недоступен */ }
    pendingSleep = mode === "off" ? null : mode; return false;
  };
  audio.addEventListener("state", e => { if (pendingSleep !== null && e.detail?.playing && audio.loaded) { const m = pendingSleep; pendingSleep = null; try { audio.setSleep(m); } catch { /* ok */ } } });
  const queueScenario = fn => { const run = scenarioChain.then(fn); scenarioChain = run.catch(() => {}); return run; };
  async function restorePrefs(prev) {
    await apiRef.updateSettings(defined(prev.settings));
    if (Object.keys(defined(prev.learning)).length) await apiRef.learning?.setOptions?.(defined(prev.learning));
    if (Object.keys(defined(prev.ai)).length) await apiRef.aiTutor?.setOptions?.(defined(prev.ai));
    setSleepSafe(prev.sleep ?? "off");
  }
  const scenarioKey = snap => JSON.stringify([snap.settings.theme, snap.settings.readingMode, snap.learning.blurTextMode, snap.sleep, snap.settings.seekStepSec, snap.settings.oledDimmer]);
  function checkScenarioModified() {
    if (scenarioBusy || !scenarioApplied || !readPreset()?.active || scenarioModified) return;
    if (scenarioKey(snapshotPrefs()) !== scenarioApplied) { scenarioModified = true; paintScenarios(); }
  }
  document.addEventListener("ear:settingschange", () => setTimeout(checkScenarioModified, 0));
  /* v5.6 (P1-06): только листы настроек и оглавления, а не любой change на странице. */
  for (const id of ["bottom-sheet-settings", "bottom-sheet-toc"]) {
    document.getElementById(id)?.addEventListener("change", () => setTimeout(checkScenarioModified, 60));
  }
  audio.addEventListener("sleepchange", () => setTimeout(checkScenarioModified, 0));
  const applyScenario = id => queueScenario(() => applyScenarioNow(id));
  const revertScenario = () => queueScenario(() => revertScenarioNow());
  async function applyScenarioNow(id) {
    scenarioBusy = true;
    try {
      const existing = readPreset(), prev = existing?.prev || snapshotPrefs();
      if (existing?.prev) await restorePrefs(prev);
      let patch, learn, ai, sleep, text;
      if (id === "walk") { patch = { readingMode: "listen", smartResume: true, seekStepSec: 10 }; learn = { blurTextMode: false }; sleep = "off"; text = "Сценарий «Прогулка»: слушаем, текст не размыт."; }
      else if (id === "sleep") { patch = { readingMode: "listen", oledDimmer: 60 }; /* v5.41: светлую тему меняем по факту data-mode, а не по старому списку id. */ if (document.documentElement.dataset.mode === "light") { patch.theme = "rammstein"; patch.readingSurface = "night"; } ai = { nightHide: true }; sleep = 30; text = audio.loaded ? "Сценарий «Перед сном»: таймер 30 мин, тёмный экран. Ночной экран — кнопка в строке «Сценарий»." : "Сценарий «Перед сном» (таймер сна включится после загрузки аудио)"; }
      else { patch = { readingMode: "sync", rate: 1 }; learn = { blurTextMode: false, highlightSrsWords: true }; ai = { nightHide: false }; sleep = "off"; text = "Сценарий «Учёба»: текст вместе со звуком, слова SRS подсвечены."; }
      writePreset({ active: id, prev });
      await apiRef.updateSettings(patch);
      if (learn) await apiRef.learning?.setOptions?.(learn);
      if (ai) await apiRef.aiTutor?.setOptions?.(ai);
      setSleepSafe(sleep);
      scenarioModified = false; scenarioApplied = scenarioKey(snapshotPrefs());
      paintScenarios(); notify(text);
    } finally { scenarioBusy = false; }
  }
  async function revertScenarioNow() {
    scenarioBusy = true;
    try {
      const prev = readPreset()?.prev; if (!prev) { writePreset(null); scenarioModified = false; scenarioApplied = null; paintScenarios(); return; }
      await restorePrefs(prev); pendingSleep = null; writePreset(null); scenarioModified = false; scenarioApplied = null; paintScenarios(); notify("Личные настройки возвращены.");
    } finally { scenarioBusy = false; }
  }
  function paintScenarios() {
    const active = readPreset()?.active || "";
    for (const row of scenarioRows) {
      if (!row.isConnected) { scenarioRows.delete(row); continue; }
      for (const b of row.querySelectorAll("[data-scenario]")) b.setAttribute("aria-pressed", String(b.dataset.scenario === active && !scenarioModified));
      const back = row.querySelector(".scenario-revert");
      back.hidden = !active; back.textContent = scenarioModified ? "\u21a9 Вернуть (изменён)" : "\u21a9 Вернуть";
      row.querySelector(".scenario-night").hidden = active !== "sleep";
    }
  }
  /* v2.7: после импорта бэкапа снимок «до сценария» устарел — «Вернуть» не должно затирать свежие настройки. */
  document.addEventListener("ear:srschange", e => {
    if (e.detail?.action !== "import") return;
    writePreset(null); scenarioModified = false; scenarioApplied = null; pendingSleep = null; paintScenarios();
  });
  function buildScenarioRow() {
    const row = make("div", undefined, "scenario-row"); row.setAttribute("role", "group"); row.setAttribute("aria-label", "Сценарий");
    row.append(make("span", "Сценарий", "scenario-label"));
    for (const [id, label, iconName] of SCENARIOS) {
      const b = make("button", undefined, "scenario-chip"); b.type = "button"; b.dataset.scenario = id;
      b.append(icon(iconName, { size: 22 }), make("span", label, "scenario-chip-text"));
      b.addEventListener("click", () => applyScenario(id).catch(e => notify(e.message)));
      row.append(b);
    }
    const back = make("button", "\u21a9 Вернуть", "scenario-chip scenario-revert"); back.type = "button"; back.hidden = true;
    back.addEventListener("click", () => revertScenario().catch(e => notify(e.message)));
    const night = make("button", "\ud83c\udf19 Ночной экран", "scenario-chip scenario-night"); night.type = "button"; night.hidden = true;
    night.addEventListener("click", () => { closeSheets(); $("night-open")?.click(); });
    row.append(back, night); scenarioRows.add(row); paintScenarios(); return row;
  }
  function mountScenarioRows() {
    document.querySelector("#settings-group-appearance .scenario-row")?.remove();
    const sheet = $("bottom-sheet-more");
    if (sheet && !sheet.querySelector(".scenario-row")) {
      const train = sheet.querySelector(".phrase-training");
      if (train) train.before(buildScenarioRow()); else sheet.querySelector(".sheet-heading")?.after(buildScenarioRow());
    }
    paintScenarios();
  }
  function setAppearance(patch) { if (patch && "fontFamily" in patch) writeExtFont(patch.fontFamily); Object.assign(settings, patch); applySettings(); persistSettings(); }
  async function renderProfile() {
    const stats = await profileStats();
    const card = make("section", undefined, "profile-card");
    const streak = make("div", undefined, "profile-streak");
    streak.append(icon("flame", { size: 24 }), make("span", `Серия: ${stats.streak} дн.`));
    const grid = make("div", undefined, "profile-stats");
    for (const [value, label] of [[stats.active, "в изучении"], [stats.mastered, "освоено"], [stats.chapters, "глав прочитано"]]) {
      const item = make("div", undefined, "profile-stat"); item.append(make("strong", String(value)), make("span", label)); grid.append(item);
    }
    const progress = make("progress", undefined, "profile-progress");
    progress.max = Math.max(1, stats.total); progress.value = stats.mastered;
    progress.setAttribute("aria-label", "Доля освоенных слов");
    card.append(streak, grid, progress, make("p", stats.total ? `Освоено ${stats.mastered} из ${stats.total} слов` : "Добавьте первые слова из книги", "muted small"));
    profileRoot.replaceChildren(card);
  }

  /* v1.7: «Настроение» (тема + сетка шрифтов 3×3) живёт в Настройках; быстрые учебные переключатели вынесены из шапки. */
  function renderMood() {
    const strip = $("settings-mood-strip"); if (!strip) return;
    const swatches = [];
    for (const theme of THEMES) {
      const swatch = make("button", undefined, "theme-swatch swatch-" + theme.id); swatch.type = "button";
      swatch.dataset.themePick = theme.id; swatch.setAttribute("aria-pressed", String(settings.theme === theme.id));
      swatch.setAttribute("aria-label", `${theme.name} · ${theme.subtitle}`);
      swatch.append(make("i"), make("span", theme.short));
      swatch.addEventListener("click", () => setAppearance({ theme: theme.id }));
      swatches.push(swatch);
    }
    strip.replaceChildren(...swatches);
  }
  /* v2.0.1: в #bottom-sheet-more каждый из 4 контролов тренировки фразы — ровно один раз (секция .phrase-training). */
  function dedupeMoreSheet() {
    const sheet = $("bottom-sheet-more"); if (!sheet) return;
    const sections = sheet.querySelectorAll(".phrase-training");
    sections.forEach((n, i) => { if (i < sections.length - 1) n.remove(); });
    const keep = sheet.querySelector(".phrase-training");
    const legacy = /петл|shadowing|размыт|повтор после|скорость воспроизведения/i;
    for (const n of sheet.querySelectorAll("button, label")) {
      if (n.id === "more-settings" || (keep && keep.contains(n))) continue;
      if (n.closest(".phrase-training")) continue;
      if (legacy.test([n.textContent, n.getAttribute("aria-label"), n.title].join(" "))) { n.hidden = true; n.dataset.dupHidden = "1"; }
    }
  }
  const QUICK_MATCH = { blur: /blur|размыт|◌/i, loop: /loop|петл|повтор|🔁/i };
  const quickMoved = { blur: null, loop: null };
  /* v1.8: контекстная шапка. Все кнопки остаются в DOM (ID сохранены), видимость задаётся ролью и текущим экраном. */
  /* v5.0.1: на Полке заголовок «Полка» уже есть крупным h1 — в топбаре его не дублируем (иначе «П…»). */
  const SCREEN_TITLES = { library: "", srs: "", profile: "" };
  /* v4.0: кнопка Хаба доступна на всех экранах, поэтому у неё своя роль hub. */
  const TB_ALLOWED = {
    library: ["hub", "shelf", "add", "ambience", "settings"],
    reader: ["hub", "title", "mode", "search", "ai", "ambience", "settings"],
    srs: ["hub", "shelf", "ambience", "settings"],
    profile: ["hub", "shelf", "sound", "ambience", "settings"]
  };
  const TB_ID_ROLES = { "btn-open-hub": "hub", "library-open": "shelf", "chapter-title": "title", "toc-open": "toc", "library-add": "add", "settings-open": "settings", "ai-status-open": "ai", "profile-sound-button": "sound", "ambience-open": "ambience" };
  function topbarRole(b) {
    /* v2.7: явный data-tb-role из HTML главнее эвристик; авто-роль помечается tbRoleAuto и может пересчитываться. */
    if (b.dataset.tbRole && !b.dataset.tbRoleAuto) return b.dataset.tbRole;
    if (TB_ID_ROLES[b.id]) return TB_ID_ROLES[b.id];
    if (b.classList.contains("profile-sound-button")) return "sound";
    const hay = [b.id, b.className, b.getAttribute("aria-label"), b.title, b.dataset.icon, b.textContent].join(" ");
    if (/⌕|🔍|search|поиск/i.test(hay)) return "search";
    if (/добавить книгу|library-add|tb-add/i.test(hay)) return "add";
    if (/звук|музык|sound|speaker|🔊|🔈/i.test(hay)) return "sound";
    if (/blur|размыт|◌|loop|петл|повтор|⇄|🔁/i.test(hay)) return "loop";
    if (/оглавлен|глав[аы]|toc/i.test(hay)) return "toc";
    return "other";
  }
  function syncTopbarContext() {
    const bar = $("topbar"); if (!bar) return;
    const screen = view || $("app")?.dataset.screen || "library", allowed = new Set(TB_ALLOWED[screen] || TB_ALLOWED.library);
    for (const b of bar.querySelectorAll("button")) {
      const explicit = Boolean(b.dataset.tbRole) && !b.dataset.tbRoleAuto, role = topbarRole(b); if (!explicit) { b.dataset.tbRole = role; b.dataset.tbRoleAuto = "1"; }
      b.classList.toggle("tb-ctx-hidden", !allowed.has(role));
    }
    const screenTitle = $("topbar-screen-title"); if (screenTitle && screenTitle.textContent !== (SCREEN_TITLES[screen] || "")) screenTitle.textContent = SCREEN_TITLES[screen] || "";
  }
  function hideHeaderQuick() {
    const bar = $("topbar"); if (!bar) return;
    const keep = new Set(["library-open", "toc-open", "library-add", "settings-open", "profile-sound-button", "ai-status-open", "chapter-title"]);
    for (const b of bar.querySelectorAll("button")) {
      if (keep.has(b.id) || b.classList.contains("tb-moved-to-settings")) continue;
      const hay = [b.id, b.className, b.getAttribute("aria-label"), b.title, b.textContent].join(" ");
      for (const kind of ["blur", "loop"]) {
        if (QUICK_MATCH[kind].test(hay)) { b.classList.add("tb-moved-to-settings"); b.dataset.movedToSettings = kind; quickMoved[kind] = b; break; }
      }
    }
    syncTopbarContext();
  }
  function syncQuickToggles() {
    const blur = $("setting-quick-blur"), loop = $("setting-quick-loop");
    if (blur) { const l = window.earApp?.learning; blur.disabled = !l; blur.checked = Boolean(l?.options?.blurTextMode); }
    if (loop) loop.checked = Boolean(audio.chunkLoop?.enabled);
  }
  function mountQuickToggles() {
    const host = $("settings-quick-learning"); if (!host || host.dataset.ready) return;
    host.dataset.ready = "1";
    const check = (id, label, handler) => {
      const l = make("label", undefined, "check"), i = make("input"); i.type = "checkbox"; i.id = id;
      i.addEventListener("change", () => handler(i));
      l.append(i, document.createTextNode(label)); return l;
    };
    host.append(
      make("span", "Быстрые переключатели чтения", "setting-block-title"),
      check("setting-quick-blur", "Размытие текста (тренировка на слух)", input => {
        const l = window.earApp?.learning;
        if (!l) { input.checked = false; notify("Учебный слой ещё загружается."); return; }
        Promise.resolve(l.setOptions({ blurTextMode: input.checked })).then(syncQuickToggles).catch(error => notify(error.message));
      }),
      check("setting-quick-loop", "Повтор текущей фразы (петля)", input => {
        const ok = audio.setChunkLoop?.({ enabled: input.checked });
        if (input.checked && !ok) { input.checked = false; notify("Откройте книгу и включите звук, чтобы зациклить фразу."); }
        syncQuickToggles();
      }),
      make("p", "Раньше эти кнопки стояли в шапке. Теперь шапка свободнее, а управление здесь.", "muted small")
    );
    syncQuickToggles();
  }
  /* v4.2: переключатель языка книг в настройках: «RU» открывает русский ридер Хаба. */
  function initReaderLanguageSwitch() {
    const ru = $("reader-lang-ru"), en = $("reader-lang-en");
    if (!ru || !en) return;
    const paint = active => {
      en.classList.toggle("is-active", active === "en");
      en.setAttribute("aria-pressed", active === "en" ? "true" : "false");
      ru.classList.toggle("is-active", active === "ru");
      ru.setAttribute("aria-pressed", active === "ru" ? "true" : "false");
    };
    en.addEventListener("click", () => paint("en"));
    ru.addEventListener("click", () => {
      paint("ru");
      /* v5.6 (P1-07): шторка настроек закрывается ДО перехода, иначе она висела поверх ридера. */
      const sheet = $("bottom-sheet-settings");
      if (sheet?.open) sheet.close();
      document.dispatchEvent(new CustomEvent("ear:openmodule", { detail: { moduleId: "reader_ru" } }));
    });
    $("bottom-sheet-settings")?.addEventListener("close", () => paint("en"));
  }

  /* v4.2: «Полка книг» переехала из шапки ридера в верх оглавления — доступ к смене книги в один тап. */
  function initTocShelfButton() {
    const button = $("toc-shelf-btn"); if (!button) return;
    button.addEventListener("click", () => {
      const sheet = $("bottom-sheet-toc");
      if (sheet?.open) sheet.close();
      $("library-open")?.click();
    });
  }

  function initHeaderDeclutter() {
    $("chapter-title")?.addEventListener("click", () => $("toc-open")?.click());
    hideHeaderQuick(); mountQuickToggles(); renderMood();
    const bar = $("topbar");
    watchMutations(bar, { childList: true, subtree: true }, () => hideHeaderQuick());
    for (const name of ["ear:learningready", "ear:settingschange", "ear:navigate"]) document.addEventListener(name, () => { hideHeaderQuick(); syncQuickToggles(); });
    audio.addEventListener?.("chunkloopchange", syncQuickToggles);
    const sheet = $("bottom-sheet-settings");
    watchMutations(sheet, { attributes: true, attributeFilter: ["open"] }, () => { if (sheet.open) syncQuickToggles(); });
  }

  const api = {
    /* v5.41: версия приходит из единственного источника — больше не расходится с релизом. */
    version: APP_VERSION, appVersion: APP_VERSION,
    /* v5.41: офлайн-менеджер виден снаружи (индикатор обновления, точка на шестерне Хаба). */
    get offline() { return offlineApi; }, set offline(v) { bindOfflineIndicator(v); },
    destroy: disconnectObservers,
    storage,
    audio,
    reader,
    library,
    openBook,
    navigate,
    openSheet,
    closeSheets,
    showWordSheet,
    notify,
    notifyReward,
    get settings() { return { ...settings }; },
    updateSettings(patch) { Object.assign(settings, patch); applySettings(); return persistSettings(); },
    get currentBook() { return currentBook; },
    get meta() { return currentMeta; },
    get cover() { return currentCover; },
    get view() { return view; },
    activeTime: () => activeTime(),
    indexAt: index => indexAt(index),
    goChapter,
    openChapter,
    selectChapter,
    get currentChapterId() { return reader.chapter?.chapter_id ?? null; },
    get currentChapterIndex() { return reader.chapter?.chapter_index ?? -1; },
    saveProgress: () => saveProgress(),
    autoOpenLast,
    /* Reading mode "read": remember where the user scrolled to, without starting audio. */
    setReadPosition(ms) {
      if (!currentBook || opening || !Number.isFinite(ms)) return;
      textTimeMs = ms; reader.lastTime = ms;
      if (audio.loaded && !audio.playing) audio.seekMs(ms, { manual: false });
      saveProgress();
    },
    updateBadge,
    registerWordHandler(callback) {
      if (typeof callback !== "function") {
        throw new TypeError("Обработчик слова должен быть функцией.");
      }
      wordHandler = callback;
      return () => {
        if (wordHandler === callback) wordHandler = null;
      };
    },
    registerSRS(mountCallback) {
      if (typeof mountCallback !== "function") {
        throw new TypeError("Модуль SRS должен передать функцию.");
      }
      if (typeof srsCleanup === "function") srsCleanup();
      $("srs-content").replaceChildren();
      const cleanup = mountCallback($("srs-content"), api);
      srsCleanup = typeof cleanup === "function" ? cleanup : null;
    }
  };
  apiRef = api;

  applySettings();
  updateUI(true);

  try {
    await library.init();
  } catch (error) {
    const box = make("div", undefined, "empty-state");
    const retry = make("button", "Повторить загрузку библиотеки");
    retry.type = "button";
    retry.addEventListener("click", () => location.reload());
    box.append(make("p", error.message), retry);
    $("library-list").replaceChildren(box);
    notify(error?.name === "UnknownError" || storage.privateModeLimited
      ? PRIVATE_STORAGE_MESSAGE
      : "Проверьте расположение public/data/library.json и подключение.");
  }
  if (storage.privateModeLimited) notify(PRIVATE_STORAGE_MESSAGE);

  if (settings.lastBookId && library.find(settings.lastBookId)) {
    const progress = await storage.getProgress(settings.lastBookId);
    if (progress) {
      const book = library.find(settings.lastBookId);
      $("resume-button").textContent =
        `Продолжить: ${book.title} · глава ${progress.chapter_index + 1}`;
    }
  }

  window.earApp = api;
  /* v4.4 (P0-7): другая вкладка что-то записала — сообщаем модулям и обновляем интерфейс. */
  api.crossTab = { channel: "life_hub_sync_v1", last: null };
  try {
    syncBus.subscribe(message => {
      api.crossTab.last = message;
      document.dispatchEvent(new CustomEvent("lifehub:cross-tab", { detail: message }));
      if (message?.type === "storage" && message.store === "settings") {
        void storage.loadSettings().then(next => { if (next) { settings = next; applySettings(); } }).catch(() => {});
      }
    });
  } catch { /* шина недоступна — приложение работает как раньше */ }
  try { hubApi = installHub(api); } catch (error) { notify("Хаб не запустился: " + error.message); }
  mountFontPreview(); mountScenarioRows(); mountSettingsMonolithChevrons();
  initHeaderDeclutter();
  initTocShelfButton();
  initReaderLanguageSwitch();
  updateShelfButton();
  if (api.offline) bindOfflineIndicator(api.offline);
  emit("ear:ready", api);

  /* v1.4А: start straight in the current book (no autoplay, section 14); an empty shelf opens the Shelf. */
  try {
    const progressCount = (await storage.all("progress").catch(() => [])).filter(item => library.find(item.book_id)).length;
    const startView = decideStartView({
      startView: settings.startView,
      bookCount: library.books?.length || 0,
      lastBookKnown: Boolean(settings.lastBookId && library.find(settings.lastBookId)),
      progressCount
    });
    /* v5.41 (P0): ярлык Android уже открыл модуль или быстрый ввод — не перебиваем его стартовым экраном. */
    const launchHandled = Boolean(hubApi?.moduleId) || Boolean(hubApi?.isOpen?.());
    if (launchHandled) {
      document.getElementById("btn-open-hub")?.setAttribute("aria-expanded", "true");
    } else if (startView === "hub") {
      /* v4.8: холодный старт сразу в Хабе — главный экран приложения. */
      document.getElementById("btn-open-hub")?.setAttribute("aria-expanded", "true");
      hubApi?.open?.();
    } else if (view === "library" && !currentBook) {
      if (startView === "reader") navigate("reader");
      else { navigate("library"); }
    }
  } catch (error) { notify("Не удалось открыть последнюю книгу: " + error.message); }
}

start().catch(error => {
  console.error(error);
  notify("Ошибка запуска: " + error.message);
});

/* v5.3 (USR-25): подстройка нижней области диалогов под клавиатуру iOS/iPad. */
try { installVisualViewportSupport(); } catch { /* среда без DOM */ }

/* v5.46: «чёрный ящик» на 24 часа. Хуки ставятся один раз и никогда не мешают
   штатной обработке ошибок; в журнал попадают только технические переходы. */
try {
  installGlobalDiagHooks({ version: APP_VERSION });
  const diagStandalone = (() => {
    try { return Boolean(navigator.standalone) || Boolean(window.matchMedia?.("(display-mode: standalone)")?.matches); } catch { return false; }
  })();
  const diagSize = `${Math.round(window.innerWidth || 0)}x${Math.round(window.innerHeight || 0)}`;
  recordDiagEvent("boot", "app", `v${APP_VERSION} ${diagSize} ${navigator.onLine === false ? "offline" : "online"} ${diagStandalone ? "standalone" : "browser"}`);
  let diagTheme = document.documentElement.dataset.theme || "";
  document.addEventListener("ear:settingschange", () => {
    try {
      const next = document.documentElement.dataset.theme || "";
      if (!next || next === diagTheme) return;
      diagTheme = next;
      recordDiagEvent("theme", "hub", next);
    } catch { /* журнал не критичен */ }
  });
} catch { /* среда без DOM */ }











