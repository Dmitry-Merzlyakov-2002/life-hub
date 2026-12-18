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
