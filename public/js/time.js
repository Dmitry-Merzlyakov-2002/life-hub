/* v4.6: единые хелперы локальных дат (календарные сутки пользователя, а не UTC).
   Без DOM и зависимостей — используется Привычками, бэкапом и Сейфом. */

const pad = n => String(n).padStart(2, "0");

/* Ключ локального дня «YYYY-MM-DD». Принимает Date, число (мс) или строку даты. */
export function localDayKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/* Ключ локального месяца «YYYY-MM» (из Date или из «YYYY-MM-DD»). */
export function monthKey(value = new Date()) {
  if (typeof value === "string" && /^\d{4}-\d{2}/.test(value)) return value.slice(0, 7);
  const key = localDayKey(value);
  return key ? key.slice(0, 7) : "";
}

/* Разбор «YYYY-MM-DD» как локальной полуночи (устойчиво к DST: полдень). */
export function parseDayKey(key) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ""));
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
  return Number.isNaN(d.getTime()) ? null : d;
}

/* Разница в календарных днях (b − a), устойчивая к переводу часов. */
export function diffInLocalDays(a, b) {
  const left = typeof a === "string" ? parseDayKey(a) : new Date(a);
  const right = typeof b === "string" ? parseDayKey(b) : new Date(b);
  if (!left || !right || Number.isNaN(left.getTime()) || Number.isNaN(right.getTime())) return NaN;
  const l = Date.UTC(left.getFullYear(), left.getMonth(), left.getDate());
  const r = Date.UTC(right.getFullYear(), right.getMonth(), right.getDate());
  return Math.round((r - l) / 86400000);
}

/* Сдвиг дня на n календарных дней. */
export function addLocalDays(key, n) {
  const d = parseDayKey(key);
  if (!d) return "";
  d.setDate(d.getDate() + Number(n || 0));
  return localDayKey(d);
}

/* ---------- v5.37: единая полночь для живых экранов ---------- */
export const DAY_CHANGE_EVENT = "hub:daychange";

export function msUntilNextMidnight(now = new Date(), bufferMs = 2000) {
  const current = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(current.getTime())) return 1000;
  const next = new Date(current.getFullYear(), current.getMonth(), current.getDate() + 1, 0, 0, 0, 0);
  const wait = next.getTime() + Number(bufferMs || 0) - current.getTime();
  return Math.max(1000, Math.min(86500000, wait));
}

export function createDayChangeWatcher({
  getToday = () => localDayKey(),
  nowFn = () => new Date(),
  onDayChange = null,
  doc = globalThis.document,
  win = globalThis.window,
  setTimer = null,
  clearTimer = null
} = {}) {
  const schedule = setTimer || ((fn, ms) => globalThis.setTimeout(fn, ms));
  const cancel = clearTimer || (id => globalThis.clearTimeout(id));
  let timer = null;
  let started = false;
  let lastDay = "";

  const todayKey = () => String(getToday() || localDayKey(nowFn()) || "");

  const dispatch = detail => {
    const Ctor = win?.CustomEvent || globalThis.CustomEvent;
    if (!win?.dispatchEvent || typeof Ctor !== "function") return;
    try { win.dispatchEvent(new Ctor(DAY_CHANGE_EVENT, { detail })); } catch { /* событие не критично */ }
  };

  const checkNow = () => {
    const today = todayKey();
    if (!today || !lastDay || today === lastDay) return null;
    const detail = { prevDay: lastDay, today };
    lastDay = today;
    try { if (typeof onDayChange === "function") onDayChange(detail); } catch { /* экран сам сообщит об ошибке */ }
    dispatch(detail);
    return detail;
  };

  const arm = () => {
    if (!started) return;
    if (timer != null) cancel(timer);
    timer = schedule(() => {
      timer = null;
      if (!started) return;
      checkNow();
      arm();
    }, msUntilNextMidnight(nowFn()));
  };

  /* v5.41: после возврата вкладки перевзводим полночный таймер — иначе он «засыпал» до перезагрузки. */
  const onVisible = () => {
    if (!started) return;
    if (doc?.visibilityState === "hidden") return;
    checkNow();
    arm();
  };
  const onFocus = () => {
    if (!started) return;
    const before = lastDay;
    checkNow();
    if (lastDay !== before) arm();
  };

  return {
    start() {
      if (started) return;
      started = true;
      lastDay = todayKey();
      doc?.addEventListener?.("visibilitychange", onVisible);
      win?.addEventListener?.("focus", onFocus);
      win?.addEventListener?.("pageshow", onFocus);
      arm();
    },
    stop() {
      if (!started) return;
      started = false;
      lastDay = "";
      if (timer != null) cancel(timer);
      timer = null;
      doc?.removeEventListener?.("visibilitychange", onVisible);
      win?.removeEventListener?.("focus", onFocus);
      win?.removeEventListener?.("pageshow", onFocus);
    },
    checkNow,
    currentDay() { return todayKey(); }
  };
}
