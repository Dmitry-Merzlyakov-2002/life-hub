/* v4.7: единый PlaybackController MONOLITH.
   Одно активное основное аудио (EN-книга, RU-книга, Произношение), даккинг «Атмосферы»,
   тишина на время записи с микрофона и единый таймер сна, надёжный при погашенном экране.
   Модуль без DOM на импорте: годится для unit-тестов в Node. Ничего не пишет в сеть и в хранилище. */

export const SLEEP_FADE_MS = 3000;
export const MAIN_SOURCE_IDS = Object.freeze(["en_book", "ru_book", "pronunciation"]);
const BOOK_IDS = Object.freeze(["en_book", "ru_book"]);

/* Чистая функция: остаток таймера по реальным часам. deadline и now — миллисекунды (Date.now()). */
export function computeSleepRemaining(deadline, now = Date.now()) {
  const d = Number(deadline), n = Number(now);
  if (deadline === null || deadline === undefined || !Number.isFinite(d) || !Number.isFinite(n)) {
    return { active: false, remainingMs: 0, done: false, fading: false, fadeFactor: 1 };
  }
  const remainingMs = Math.max(0, d - n);
  const done = n >= d;
  const fading = !done && remainingMs <= SLEEP_FADE_MS;
  const fadeFactor = done ? 0 : fading ? Math.max(0, Math.min(1, remainingMs / SLEEP_FADE_MS)) : 1;
  return { active: true, remainingMs, done, fading, fadeFactor };
}

const safe = (fn, ...args) => { try { return typeof fn === "function" ? fn(...args) : undefined; } catch { return undefined; } };

export class PlaybackController {
  constructor({ now = () => Date.now(), setIntervalFn, clearIntervalFn } = {}) {
    this.now = now;
    this.sources = new Map();
    this.ambience = null;
    this.activeId = "";
    this.recording = false;
    this.listeners = new Set();
    this.sleep = { mode: "off", deadline: null, target: "", delegated: false };
    this.sleepListeners = new Set();
    this.timer = null;
    this.setIntervalFn = setIntervalFn || ((fn, ms) => { const id = setInterval(fn, ms); id?.unref?.(); return id; });
    this.clearIntervalFn = clearIntervalFn || (id => clearInterval(id));
  }

  /* ---------- источники ---------- */
  registerSource(id, spec = {}) {
    const key = String(id || "");
    if (!key) return () => {};
    const entry = { id: key, playing: false, pause: spec.pause, getTitle: spec.getTitle, getKind: spec.getKind, setVolume: spec.setVolume, setSleep: spec.setSleep, getChapterRemainingMs: spec.getChapterRemainingMs };
    this.sources.set(key, entry);
    return () => { if (this.sources.get(key) === entry) this.unregisterSource(key); };
  }
  unregisterSource(id) {
    const entry = this.sources.get(id);
    if (!entry) return;
    this.sources.delete(id);
    if (this.activeId === id) this.activeId = "";
    if (this.sleep.target === id) this.clearSleepTimer();
    this.syncAmbience();
    this.emit();
  }
  hasSource(id) { return this.sources.has(id); }

  /* Мягко ставит на паузу все остальные основные источники и объявляет id активным. */
  claimFocus(id) {
    const key = String(id || "");
    for (const [other, entry] of this.sources) {
      if (other === key) continue;
      safe(entry.pause);
      entry.playing = false;
    }
    this.activeId = key;
    this.syncAmbience();
    this.emit();
    return key;
  }

  /* Источник сообщает о фактическом состоянии (play/pause/ended). */
  notifyPlaying(id, playing) {
    const entry = this.sources.get(id);
    if (!entry) return;
    const next = Boolean(playing);
    if (next && this.activeId !== id) this.claimFocus(id);
    entry.playing = next;
    if (!next && this.activeId === id) this.activeId = [...this.sources.values()].find(s => s.playing)?.id || id;
    this.syncAmbience();
    this.emit();
  }

  isPlaying(id) { return Boolean(this.sources.get(id)?.playing); }
  isBookPlaying() { return BOOK_IDS.some(id => this.sources.get(id)?.playing); }
  isRecording() { return this.recording; }

  /* Что сейчас играет: основной источник, иначе включённая Атмосфера, иначе null. */
  getNowPlaying() {
    for (const entry of this.sources.values()) {
      if (!entry.playing) continue;
      return { id: entry.id, kind: safe(entry.getKind) || (BOOK_IDS.includes(entry.id) ? "book" : "voice"), title: String(safe(entry.getTitle) || "") };
    }
    if (this.ambience && safe(this.ambience.isActive)) {
      return { id: "ambience", kind: "ambience", title: String(safe(this.ambience.getTitle) || "Атмосфера") };
    }
    return null;
  }

  /* Мгновенная пауза всего, что звучит (для кнопки ⏸ в шапке Хаба). */
  pauseAll() {
    for (const entry of this.sources.values()) {
      if (entry.playing) { safe(entry.pause); entry.playing = false; }
    }
    if (this.ambience && safe(this.ambience.isActive)) safe(this.ambience.pause);
    this.syncAmbience();
    this.emit();
  }

  /* ---------- «Атмосфера» ---------- */
  registerAmbience(spec = {}) {
    this.ambience = { setBookActive: spec.setBookActive, setSuppressed: spec.setSuppressed, isActive: spec.isActive, pause: spec.pause, getTitle: spec.getTitle };
    this.syncAmbience();
    return () => { if (this.ambience && this.ambience.setBookActive === spec.setBookActive) this.ambience = null; };
  }
  syncAmbience() {
    if (!this.ambience) return;
    safe(this.ambience.setBookActive, this.isBookPlaying());
    safe(this.ambience.setSuppressed, this.recording);
  }

  /* Запись с микрофона: книги и эталон замолкают, Атмосфера приглушена; после записи — прежний уровень. */
  claimRecording(on) {
    const next = Boolean(on);
    if (next === this.recording) return this.recording;
    this.recording = next;
    if (next) {
      for (const entry of this.sources.values()) {
        if (entry.playing) { safe(entry.pause); entry.playing = false; }
      }
    }
    this.syncAmbience();
    this.emit();
    return this.recording;
  }

  /* ---------- подписки ---------- */
  subscribe(fn) {
    if (typeof fn !== "function") return () => {};
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  emit() { for (const fn of [...this.listeners]) safe(fn, this.getNowPlaying()); }
  onSleepEnd(fn) {
    if (typeof fn !== "function") return () => {};
    this.sleepListeners.add(fn);
    return () => this.sleepListeners.delete(fn);
  }

  /* ---------- единый таймер сна ---------- */
  /* minutes: число минут | "chapter" | 0/"off". target: id источника (по умолчанию активный). */
  setSleepTimer(minutes, target = "") {
    const id = String(target || this.activeId || "");
    this.clearSleepTimer();
    const entry = this.sources.get(id);
    const isChapter = minutes === "chapter";
    const value = Number(minutes);
    if (!entry || (!isChapter && !(value > 0))) return this.getSleepState();
    if (typeof entry.setSleep === "function") {
      /* Источник со своим точным движком (EN-книга) — делегируем, но остаёмся единой точкой входа. */
      safe(entry.setSleep, isChapter ? "chapter" : value);
      this.sleep = { mode: isChapter ? "chapter" : value, deadline: null, target: id, delegated: true };
      this.emit();
      return this.getSleepState();
    }
    let deadline;
    if (isChapter) {
      const left = Number(safe(entry.getChapterRemainingMs));
      if (!Number.isFinite(left) || left <= 0) return this.getSleepState();
      deadline = this.now() + Math.max(1000, left);
    } else {
      deadline = this.now() + value * 60000;
    }
    this.sleep = { mode: isChapter ? "chapter" : value, deadline, target: id, delegated: false };
    if (!this.timer) this.timer = this.setIntervalFn(() => this.checkSleep(), 1000);
    this.emit();
    return this.getSleepState();
  }

  clearSleepTimer() {
    const entry = this.sources.get(this.sleep.target);
    const wasLocal = this.sleep.deadline !== null && !this.sleep.delegated;
    if (this.sleep.delegated && entry) safe(entry.setSleep, 0);
    if (wasLocal && entry) safe(entry.setVolume, 1);
    if (this.timer) { this.clearIntervalFn(this.timer); this.timer = null; }
    this.sleep = { mode: "off", deadline: null, target: "", delegated: false };
  }

  getSleepState(now = this.now()) {
    const calc = computeSleepRemaining(this.sleep.deadline, now);
    return { mode: this.sleep.mode, target: this.sleep.target, delegated: this.sleep.delegated, deadline: this.sleep.deadline, ...calc, active: this.sleep.mode !== "off" && (this.sleep.delegated || calc.active) };
  }

  /* Проверка по реальным часам: вызывается интервалом, событием timeupdate и возвратом на вкладку. */
  checkSleep(now = this.now()) {
    if (this.sleep.deadline === null || this.sleep.delegated) return false;
    const entry = this.sources.get(this.sleep.target);
    const state = computeSleepRemaining(this.sleep.deadline, now);
    if (!entry) { this.clearSleepTimer(); return false; }
    if (state.done) {
      safe(entry.pause);
      entry.playing = false;
      safe(entry.setVolume, 1);
      this.clearSleepTimer();
      this.syncAmbience();
      this.emit();
      for (const fn of [...this.sleepListeners]) safe(fn, { target: entry.id });
      return true;
    }
    if (state.fading) safe(entry.setVolume, state.fadeFactor);
    return false;
  }

  /* Подписывает <audio> на проверку таймера по timeupdate (идёт даже при погашенном экране). */
  attachMediaElement(el) {
    if (!el?.addEventListener) return () => {};
    const handler = () => { this.checkSleep(); };
    el.addEventListener("timeupdate", handler);
    return () => el.removeEventListener?.("timeupdate", handler);
  }
}

export function createPlaybackController(options) { return new PlaybackController(options); }

export const playback = new PlaybackController();

if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
  document.addEventListener("visibilitychange", () => { if (!document.hidden) playback.checkSleep(); });
  if (typeof window !== "undefined") window.addEventListener?.("pageshow", () => playback.checkSleep());
}

