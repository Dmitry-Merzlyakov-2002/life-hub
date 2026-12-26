const LIMITS = Object.freeze({ entries: 20000, fileBytes: 64 * 1024 * 1024,
  totalBytes: 512 * 1024 * 1024, centralBytes: 16 * 1024 * 1024, zipBytes: 512 * 1024 * 1024 });

export function safeZipPath(value) {
  const path = String(value).replaceAll("\\", "/");
  if (!path || path.startsWith("/") || /[\u0000-\u001f:]/.test(path) ||
      path.split("/").some(part => part === ".." || part === ".")) {
    throw new Error("Небезопасный путь в ZIP: " + path);
  }
  const parts = path.split("/");
  if (parts.slice(0, -1).some(part => !part)) throw new Error("Пустая папка в пути ZIP.");
  return path;
}
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xEDB88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});
export function crc32(bytes, previous = 0) {
  let crc = previous ^ 0xFFFFFFFF;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
const decode = bytes => {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { throw new Error("Имена ZIP должны быть ASCII или UTF-8. Пересоздайте архив с UTF-8."); }
};
const read = async (file, start, length) => {
  if (start < 0 || length < 0 || start + length > file.size) throw new Error("Повреждён ZIP: выход за границу файла.");
  return new Uint8Array(await file.slice(start, start + length).arrayBuffer());
};

/* v5.68: ZIP64 включается только по запросу (установка книги из .zip);
   импорт обычных книг ведёт себя как раньше. */
const ZIP64_MARK = 0xFFFFFFFF;
const readU64 = (view, at) => view.getUint32(at, true) + view.getUint32(at + 4, true) * 0x100000000;

async function readZip64End(file, endOffset) {
  if (endOffset < 20) return null;
  const locator = await read(file, endOffset - 20, 20);
  const locatorView = new DataView(locator.buffer, locator.byteOffset, locator.byteLength);
  if (locatorView.getUint32(0, true) !== 0x07064B50) return null;
  if (locatorView.getUint32(4, true) || locatorView.getUint32(16, true) > 1) throw new Error("Многотомные ZIP не поддерживаются.");
  const at = readU64(locatorView, 8);
  const record = await read(file, at, 56);
  const view = new DataView(record.buffer, record.byteOffset, record.byteLength);
  if (view.getUint32(0, true) !== 0x06064B50) throw new Error("Повреждён ZIP64: не найдена конечная запись.");
  if (view.getUint32(16, true) || view.getUint32(20, true)) throw new Error("Многотомные ZIP не поддерживаются.");
  return { countDisk: readU64(view, 24), count: readU64(view, 32), centralSize: readU64(view, 40), centralOffset: readU64(view, 48), recordOffset: at };
}

/* Extra 0x0001 перечисляет только те поля, что в основном заголовке равны 0xFFFFFFFF. */
function zip64Fields(extra, values) {
  const view = new DataView(extra.buffer, extra.byteOffset, extra.byteLength);
  for (let at = 0; at + 4 <= extra.length;) {
    const id = view.getUint16(at, true), length = view.getUint16(at + 2, true);
    if (id !== 1) { at += 4 + length; continue; }
    let cursor = at + 4;
    const limit = Math.min(extra.length, cursor + length);
    return values.map(value => {
      if (value !== ZIP64_MARK) return value;
      if (cursor + 8 > limit) throw new Error("Повреждено поле ZIP64.");
      const wide = readU64(view, cursor);
      cursor += 8;
      return wide;
    });
  }
  throw new Error("Повреждено поле ZIP64.");
}

export class ZipArchive {
  static async open(file, { zip64 = false, sanitizePath = safeZipPath } = {}) {
    if (!(file instanceof Blob) || file.size < 22 || file.size > LIMITS.zipBytes) throw new Error("Выберите ZIP книги размером до 512 МиБ, без аудиофайла.");
    const tailOffset = Math.max(0, file.size - 65557);
    const tail = await read(file, tailOffset, file.size - tailOffset);
    const view = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
    let end = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (view.getUint32(i, true) === 0x06054B50 && i + 22 + view.getUint16(i + 20, true) === tail.length) { end = i; break; }
    }
    if (end < 0) throw new Error("Повреждён ZIP: не найдена конечная запись EOCD.");
    const disk = view.getUint16(end + 4, true), centralDisk = view.getUint16(end + 6, true);
    let count = view.getUint16(end + 10, true), countDisk = view.getUint16(end + 8, true);
    let centralSize = view.getUint32(end + 12, true), centralOffset = view.getUint32(end + 16, true);
    let centralEnd = tailOffset + end;
    const wide = zip64 ? await readZip64End(file, tailOffset + end) : null;
    if (wide) ({ count, countDisk, centralSize, centralOffset, recordOffset: centralEnd } = wide);
    if (disk || centralDisk || countDisk !== count) throw new Error("Многотомные ZIP не поддерживаются.");
    if (!wide && (count === 65535 || centralSize === 0xFFFFFFFF || centralOffset === 0xFFFFFFFF)) throw new Error("ZIP64 не поддерживается. Пересоберите архив обычным ZIP; .m4b кладите внутрь ZIP рядом с meta.json, а не наоборот.");
    if (!count || count > LIMITS.entries || centralSize > LIMITS.centralBytes || centralOffset + centralSize !== centralEnd) throw new Error("Повреждён или слишком большой центральный каталог ZIP.");
    const bytes = await read(file, centralOffset, centralSize);
    const central = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const entries = new Map();
    let cursor = 0, total = 0;
    const offsets = new Set();
    for (let index = 0; index < count; index++) {
      if (cursor + 46 > bytes.length || central.getUint32(cursor, true) !== 0x02014B50) throw new Error("Повреждён Central Directory ZIP.");
      const flags = central.getUint16(cursor + 8, true), method = central.getUint16(cursor + 10, true);
      const checksum = central.getUint32(cursor + 16, true);
      let compressed = central.getUint32(cursor + 20, true), size = central.getUint32(cursor + 24, true);
      const nameSize = central.getUint16(cursor + 28, true), extraSize = central.getUint16(cursor + 30, true), commentSize = central.getUint16(cursor + 32, true);
      const startDisk = central.getUint16(cursor + 34, true), attributes = central.getUint32(cursor + 38, true);
      let offset = central.getUint32(cursor + 42, true);
      if (cursor + 46 + nameSize + extraSize + commentSize > bytes.length) throw new Error("Обрезана запись ZIP.");
      if (flags & 0x41) throw new Error("Зашифрованные ZIP не поддерживаются. Снимите пароль.");
      if (![0, 8].includes(method)) throw new Error("Неподдерживаемое сжатие ZIP: " + method + ". Используйте Store или Deflate.");
      if (zip64 && [size, compressed, offset].includes(ZIP64_MARK)) {
        const extra = bytes.subarray(cursor + 46 + nameSize, cursor + 46 + nameSize + extraSize);
        [size, compressed, offset] = zip64Fields(extra, [size, compressed, offset]);
      }
      if ([size, compressed, offset].includes(0xFFFFFFFF) || startDisk) throw new Error("ZIP64/многотомный ZIP не поддерживается.");
      if (((attributes >>> 16) & 0xF000) === 0xA000) throw new Error("Символические ссылки в ZIP запрещены.");
      const path = sanitizePath(decode(bytes.subarray(cursor + 46, cursor + 46 + nameSize)));
      if (entries.has(path) || offsets.has(offset)) throw new Error("Повторяющийся файл/заголовок в ZIP: " + path);
      if (offset >= centralOffset || size > LIMITS.fileBytes) throw new Error("Файл ZIP повреждён или больше 64 МиБ: " + path);
      total += size;
      if (total > LIMITS.totalBytes) throw new Error("Распакованный ZIP больше 512 МиБ.");
      offsets.add(offset);
      entries.set(path, { path, flags, method, checksum, compressed, size, offset, directory: path.endsWith("/") });
      cursor += 46 + nameSize + extraSize + commentSize;
    }
    if (cursor !== bytes.length) throw new Error("Лишние данные в центральном каталоге ZIP.");
    const ordered = [...entries.values()].sort((a, b) => a.offset - b.offset);
    ordered.forEach((entry, index) => { entry.bound = ordered[index + 1]?.offset ?? centralOffset; });
    return new ZipArchive(file, entries, { zip64, sanitizePath });
  }
  constructor(file, entries, { zip64 = false, sanitizePath = safeZipPath } = {}) {
    this.file = file; this.entries = entries; this.zip64 = zip64; this.sanitizePath = sanitizePath;
  }
  async blob(path) {
    const entry = this.entries.get(path);
    if (!entry || entry.directory) throw new Error("Файл отсутствует в ZIP: " + path);
    const header = await read(this.file, entry.offset, 30);
    const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
    if (view.getUint32(0, true) !== 0x04034B50 || view.getUint16(6, true) !== entry.flags || view.getUint16(8, true) !== entry.method) throw new Error("Повреждён Local File Header: " + path);
    const nameSize = view.getUint16(26, true), extraSize = view.getUint16(28, true);
    const name = decode(await read(this.file, entry.offset + 30, nameSize));
    if (this.sanitizePath(name) !== path) throw new Error("Имя Local Header не совпадает с каталогом ZIP.");
    const start = entry.offset + 30 + nameSize + extraSize;
    if (start + entry.compressed > entry.bound) throw new Error("Перекрывающиеся или обрезанные файлы ZIP.");
    const wideLocal = (value, expected) => value !== expected && !(this.zip64 && value === ZIP64_MARK);
    if (!(entry.flags & 8) && (view.getUint32(14, true) !== entry.checksum || wideLocal(view.getUint32(18, true), entry.compressed) || wideLocal(view.getUint32(22, true), entry.size))) throw new Error("Размер/CRC заголовков ZIP не совпадает.");
    let stream = this.file.slice(start, start + entry.compressed).stream();
    if (entry.method === 8) {
      try { stream = stream.pipeThrough(new DecompressionStream("deflate-raw")); }
      catch { throw new Error("Браузер не поддерживает DecompressionStream(deflate-raw). Обновите браузер или создайте ZIP без сжатия (Store)."); }
    }
    const reader = stream.getReader();
    const chunks = [];
    let size = 0, crc = 0;
    try {
      while (true) {
        const result = await reader.read();
        if (result.done) break;
        size += result.value.byteLength;
        if (size > entry.size || size > LIMITS.fileBytes) throw new Error("Превышен распакованный размер: " + path);
        crc = crc32(result.value, crc);
        chunks.push(result.value);
      }
    } catch (error) {
      try { await reader.cancel(); } catch {}
      throw new Error("Ошибка распаковки " + path + ": " + error.message);
    } finally { reader.releaseLock(); }
    if (size !== entry.size || crc !== entry.checksum) throw new Error("Проверка CRC/размера не пройдена: " + path);
    return new Blob(chunks);
  }
  async json(path) {
    try { return JSON.parse(await (await this.blob(path)).text()); }
    catch (error) { throw new Error("Не удалось прочитать " + path + ": " + error.message); }
  }
  bookRoot() {
    const keys = [...this.entries.keys()].filter(path => !path.startsWith("__MACOSX/"));
    const candidates = keys.filter(path => path === "meta.json" || path.endsWith("/meta.json"));
    if (candidates.length === 1) return candidates[0].slice(0, -"meta.json".length);
    /* v5.20: книга, упакованная в одну общую папку (MyBook/meta.json), разворачивается сама. */
    const prefix = unwrapSingleRoot(keys);
    if (prefix && this.entries.has(prefix + "meta.json")) return prefix;
    if (!candidates.length) throw new Error("В ZIP не найден meta.json — оглавление книги (book.json / chapters.json / toc).");
    throw new Error("В ZIP должен быть один meta.json в корне или внутри одной общей папки.");
  }

  paths() { return [...this.entries.keys()]; }
}

/* v5.20: диагностика ZIP-книги без побочных эффектов — чистые функции для UI и тестов. */
export const ZIP_DIAGNOSTIC_FOUND_LIMIT = 12;

function cleanZipPaths(paths) {
  return (Array.isArray(paths) ? paths : [])
    .map(path => String(path || "").replace(/\\/g, "/"))
    .filter(path => path && !path.startsWith("__MACOSX/") && !/(^|\/)\.DS_Store$/.test(path));
}

/* Общая верхняя папка: «MyBook/meta.json» + «MyBook/chapters/1.json» → «MyBook/». */
export function unwrapSingleRoot(paths) {
  const list = cleanZipPaths(paths);
  if (!list.length) return "";
  const roots = new Set(list.map(path => {
    const slash = path.indexOf("/");
    return slash === -1 ? "" : path.slice(0, slash);
  }));
  if (roots.size !== 1 || roots.has("")) return "";
  const dir = [...roots][0];
  if (!list.every(path => path.startsWith(dir + "/"))) return "";
  return dir + "/";
}

/* Верхний уровень архива — то, что реально лежит в ZIP (до 12 пунктов). */
export function zipTopEntries(paths, limit = ZIP_DIAGNOSTIC_FOUND_LIMIT) {
  const list = cleanZipPaths(paths);
  const seen = new Set();
  const out = [];
  for (const path of list) {
    const slash = path.indexOf("/");
    const name = slash === -1 ? path : path.slice(0, slash) + "/";
    if (seen.has(name)) continue;
    seen.add(name);
    out.push(name);
    if (out.length >= Math.max(1, limit)) break;
  }
  return out;
}

const ZIP_FIXES = Object.freeze([
  "В корне ZIP (или в одной общей папке) должен лежать meta.json — оглавление книги с массивом chapters.",
  "Каждый файл из chapters должен реально быть в ZIP рядом с meta.json, без лишней вложенности.",
  "В meta.json и JSON глав должны совпадать book_id, chapter_id и chapter_index; JSON — валидный.",
  "Аудио необязательно: если приложить .m4b, он должен лежать рядом с meta.json."
]);

/* Причина простыми словами + список найденного + чек-лист исправлений.
   meta — уже прочитанное оглавление (если удалось), error — текст ошибки импорта. */
export function diagnoseBookZip({ paths = [], meta = null, error = null, expectedAudio = [] } = {}) {
  const list = cleanZipPaths(paths);
  const raw = Array.isArray(paths) ? paths.map(String) : [];
  const root = unwrapSingleRoot(raw.length ? raw : list);
  const relative = list.map(path => (root && path.startsWith(root) ? path.slice(root.length) : path));
  const found = zipTopEntries(raw.length ? raw : list);
  const has = name => relative.includes(name);
  const fixes = [...ZIP_FIXES];
  const reasonText = typeof error === "string" ? error : String(error?.message || "").trim();
  let reason = "";
  let ok = false;

  if (!list.length) {
    reason = "ZIP пустой: внутри нет файлов.";
  } else if (!has("meta.json")) {
    reason = "Не найден meta.json — оглавление книги (book.json / chapters.json / toc).";
  } else if (meta && typeof meta === "object") {
    const chapters = Array.isArray(meta.chapters) ? meta.chapters : null;
    if (!chapters) reason = "В meta.json нет массива chapters — оглавление не читается.";
    else if (!chapters.length) reason = "В оглавлении нет глав: массив chapters пуст.";
    else {
      const missingFile = chapters.findIndex(chapter => !chapter || typeof chapter.file !== "string" || !chapter.file);
      const missingEntry = chapters.findIndex(chapter => chapter && typeof chapter.file === "string" && chapter.file && !has(chapter.file));
      const audio = (Array.isArray(expectedAudio) ? expectedAudio : []).find(path => path && !has(String(path)));
      if (missingFile >= 0) reason = `В главе №${missingFile + 1} не указан файл с текстом (chapter.file).`;
      else if (missingEntry >= 0) reason = `Глава №${missingEntry + 1} ссылается на отсутствующий файл: ${chapters[missingEntry].file}.`;
      else if (audio) reason = `Не найден аудиофайл: ${audio}.`;
      else ok = true;
    }
  } else if (reasonText) {
    if (/оглавлен|toc|chapters?/i.test(reasonText) && /meta\.json|оглавлен/i.test(reasonText)) reason = "Оглавление книги не читается: " + reasonText;
    else if (/json/i.test(reasonText)) reason = "Ошибка JSON в книге: " + reasonText;
    else if (/глава/i.test(reasonText)) reason = "Проблема с главой: " + reasonText;
    else reason = "ZIP не прочитан: " + reasonText;
  } else {
    reason = "Не удалось прочитать оглавление книги.";
  }
  if (!reason) reason = "Не удалось прочитать оглавление книги.";
  if (root) fixes.unshift(`Книга лежит в папке «${root.replace(/\/$/, "")}» — папку можно не распаковывать, но meta.json должен быть один.`);
  return { ok, reason, found, fixes, root, paths: relative };
}
