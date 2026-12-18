/* v4.6 (P2-3): лёгкий реестр провайдеров бэкапа БЕЗ единого импорта.
   Модули (expenses, habits, vault, …) регистрируют экспорт/импорт здесь, а backup_usb.js
   читает реестр отсюда — циклический импорт backup_usb.js ↔ 10 модулей разорван. */

const providers = new Map();

export function registerBackupProvider(id, exportFn, importFn) {
  const key = String(id || "").trim();
  if (!key) throw new Error("Провайдеру бэкапа нужно имя.");
  if (typeof exportFn !== "function") throw new Error("Провайдеру бэкапа нужна функция экспорта.");
  providers.set(key, { exportFn, importFn: typeof importFn === "function" ? importFn : null });
  return () => providers.delete(key);
}

export function getBackupProviders() {
  return providers;
}

export function listBackupProviders() {
  return [...providers.keys()];
}

export function getBackupProvider(id) {
  return providers.get(String(id || "").trim()) || null;
}

export function hasBackupProvider(id) {
  return providers.has(String(id || "").trim());
}
