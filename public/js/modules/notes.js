/* v4.3 Life Hub: модуль «📝 Заметки».
   Две зоны:
   - обычные заметки: живут локально, попадают в облако и в бэкап;
   - «Секретная папка» под Паролем №1: AES-256-GCM (PBKDF2 250 000 итераций),
     НИКОГДА не уходит в Firebase и НИКОГДА не отправляется в ИИ.
   Чистое ядро (extractNoteTags, toggleNoteCheckbox, stripSecretForCloud, suggestNoteIdeas)
   не трогает DOM; разметка строится только через createElement/textContent. */

import { sealWithPassword, openSealed } from "../crypto_local.js";
import { registerBackupProvider } from "../backup_usb.js";

export const NOTES_LS = "hub_notes_v1";
export const NOTES_SECRET_LS = "hub_notes_secret_v1";
export const NOTES_BACKUP_ID = "notes";
export const NOTES_MAX = 500;
export const SECRET_HEADER_INPUT = "Пароль №1";

/* ---------- Чистое ядро ---------- */

export function extractNoteTags(text) {
  const out = [];
  const seen = new Set();
  const matches = String(text ?? "").match(/#[\p{L}\p{N}_-]{1,24}/gu) || [];
  for (const raw of matches) {
    const tag = raw.slice(1).toLowerCase();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
  }
  return out;
}

export function countNoteCheckboxes(text) {
  return (String(text ?? "").match(/^\s*[-*]\s\[(?: |x|X)\]\s/gm) || []).length;
}

export function toggleNoteCheckbox(text, index) {
  const source = String(text ?? "");
  const lines = source.split("\n");
  let seen = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (!/^\s*[-*]\s\[(?: |x|X)\]\s/.test(lines[i])) continue;
    seen += 1;
    if (seen !== Number(index)) continue;
    lines[i] = lines[i].replace(/^(\s*[-*]\s\[)( |x|X)(\]\s)/, (match, open, state, close) => `${open}${state.toLowerCase() === "x" ? " " : "x"}${close}`);
    return lines.join("\n");
  }
  return source;
}

export function notePreview(body, max = 120) {
  const text = String(body ?? "").replace(/[#*_`>]/g, " ").replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

/* Секретная папка не покидает устройство: облачный фильтр вырезает её полностью. */
export function stripSecretForCloud(notes) {
  return (Array.isArray(notes) ? notes : []).filter(note => note && note.folder !== "secret");
}

export function normalizeNote(raw) {
  if (!raw || typeof raw !== "object") return null;
  const title = String(raw.title || "").trim().slice(0, 120);
  const body = String(raw.body || "").slice(0, 20000);
  if (!title && !body.trim()) return null;
  return {
    id: String(raw.id || `note_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`),
    title: title || notePreview(body, 60) || "Без названия",
    body,
    folder: raw.folder === "secret" ? "secret" : "main",
    tags: Array.isArray(raw.tags) ? raw.tags.map(tag => String(tag).toLowerCase()).filter(Boolean).slice(0, 12) : extractNoteTags(`${title} ${body}`),
    pinned: Boolean(raw.pinned),
    createdAt: Number(raw.createdAt || 0) || Date.now(),
    updatedAt: Number(raw.updatedAt || 0) || Number(raw.createdAt || 0) || Date.now()
  };
}

export function filterNotes(notes, { query = "", tag = "" } = {}) {
  const needle = String(query || "").trim().toLowerCase();
  const wanted = String(tag || "").trim().toLowerCase();
  return (Array.isArray(notes) ? notes : []).filter(note => {
    if (!note) return false;
    if (wanted && !(note.tags || []).includes(wanted)) return false;
    if (!needle) return true;
    return `${note.title} ${note.body}`.toLowerCase().includes(needle);
  });
}

/* Подсказки для письма: локальные, без отправки текста в ИИ. */
export const NOTE_IDEAS = Object.freeze([
  "Что сегодня получилось лучше, чем вчера? Опиши в трёх строках.",
  "Одна мысль из прочитанного, которую хочется сохранить.",
  "Что я откладываю и почему? Первый маленький шаг.",
  "Список покупок и дел на завтра — по пунктам.",
  "Чему я научился за неделю? Один конкретный пример.",
  "Что мешает спать? Выпиши и закрой на сегодня.",
  "Идея, которую страшно начать. Что будет через год, если не начать?",
  "Разговор, который стоит провести. С чего начну?",
  "Три вещи, за которые я благодарен сегодня.",
  "План на выходные: одно нужное, одно приятное, одно тихое."
]);

export function suggestNoteIdeas(tags = [], count = 3) {
  const list = Array.isArray(tags) ? tags.filter(Boolean) : [];
  const offset = list.reduce((sum, tag) => sum + String(tag).length, 0) % NOTE_IDEAS.length;
  const total = Math.max(1, Math.min(Number(count) || 3, NOTE_IDEAS.length));
  const out = [];
  for (let i = 0; i < total; i += 1) out.push(NOTE_IDEAS[(offset + i) % NOTE_IDEAS.length]);
  return out;
}

export function notesBackupPayload(notes) {
  return {
    type: "hub_notes_backup",
    version: 4.3,
    exportedAt: new Date().toISOString(),
    notes: stripSecretForCloud(notes)
  };
}

/* ---------- DOM ---------- */

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = String(value);
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (value === true) node.setAttribute(key, "");
    else node.setAttribute(key, String(value));
  }
  for (const child of children.flat(3)) {
    if (child == null || child === false) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

function readNotes() {
  try {
    const raw = localStorage.getItem(NOTES_LS);
    const parsed = JSON.parse(raw || "[]");
    return Array.isArray(parsed) ? parsed.map(normalizeNote).filter(Boolean) : [];
  } catch { return []; }
}

function writeNotes(notes) {
  try { localStorage.setItem(NOTES_LS, JSON.stringify(notes.slice(0, NOTES_MAX))); return true; }
  catch { return false; }
}

function readSecretContainer() {
  try {
    const raw = localStorage.getItem(NOTES_SECRET_LS);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function writeSecretContainer(container) {
  try { localStorage.setItem(NOTES_SECRET_LS, JSON.stringify(container)); return true; }
  catch { return false; }
}

let mounted = null;

export async function mount(container, ctx = {}) {
  unmount();
  const notify = message => { try { ctx.notify?.(message); } catch { /* уведомление не критично */ } };
  const state = {
    query: "",
    tag: "",
    secretUnlocked: false,
    secretPassword: "",
    secretNotes: []
  };
  /* v4.3: секретная папка сама закрывается при уходе из модуля/свёртывании >2 мин. */
  const SECRET_AUTOLOCK_MS = 2 * 60 * 1000;
  let autolockTimer = null;
  let hiddenAt = 0;
  const lockSecret = () => {
    if (!state.secretUnlocked) return;
    state.secretUnlocked = false;
    state.secretPassword = "";
    state.secretNotes = [];
    if (root.isConnected) paint();
  };
  const onVisibility = () => {
    if (document.visibilityState === "hidden") {
      hiddenAt = Date.now();
      clearTimeout(autolockTimer);
      autolockTimer = setTimeout(lockSecret, SECRET_AUTOLOCK_MS);
      return;
    }
    clearTimeout(autolockTimer);
    if (hiddenAt && Date.now() - hiddenAt >= SECRET_AUTOLOCK_MS) lockSecret();
    hiddenAt = 0;
  };
  document.addEventListener("visibilitychange", onVisibility);
  const teardown = () => {
    clearTimeout(autolockTimer);
    document.removeEventListener("visibilitychange", onVisibility);
  };
  const root = el("div", { class: "notes-root", "data-testid": "notes-root" });
  const head = el("header", { class: "notes-top" });
  const back = el("button", { type: "button", class: "notes-btn notes-back", text: "← Хаб", "aria-label": "Вернуться в Хаб" });
  back.addEventListener("click", () => { try { ctx.close?.(); } catch { /* возврат не критичен */ } });
  head.append(back, el("h2", { class: "notes-title", text: "Заметки" }));
  const body = el("div", { class: "notes-body" });
  root.append(head, body);
  container.replaceChildren(root);
  mounted = { root, teardown };

  const saveAll = notes => {
    const ok = writeNotes(notes);
    if (!ok) notify("Не хватило места для сохранения заметки.");
    return ok;
  };

  function paint() {
    const notes = readNotes();
    const tags = [...new Set(notes.flatMap(note => note.tags || []))].sort();
    const visible = filterNotes(notes, { query: state.query, tag: state.tag });

    const toolbar = el("div", { class: "notes-toolbar" });
    const search = el("input", {
      type: "search", class: "notes-search", placeholder: "Поиск по заметкам",
      "aria-label": "Поиск по заметкам", "data-testid": "notes-search", value: state.query
    });
    search.addEventListener("input", () => { state.query = search.value; paint(); setTimeout(() => search.focus({ preventScroll: true }), 0); });
    const addBtn = el("button", { type: "button", class: "notes-primary", text: "＋ Заметка", "data-testid": "notes-add" });
    addBtn.addEventListener("click", () => openEditor(null));
    toolbar.append(search, addBtn);

    const chips = el("div", { class: "notes-tags", role: "group", "aria-label": "Теги" });
    const allChip = el("button", { type: "button", class: "notes-chip", text: "Все", "aria-pressed": String(!state.tag) });
    allChip.addEventListener("click", () => { state.tag = ""; paint(); });
    chips.append(allChip);
    for (const tag of tags.slice(0, 24)) {
      const chip = el("button", { type: "button", class: "notes-chip", text: `#${tag}`, "aria-pressed": String(state.tag === tag) });
      chip.addEventListener("click", () => { state.tag = state.tag === tag ? "" : tag; paint(); });
      chips.append(chip);
    }

    const secretRow = el("div", { class: "notes-secret-row" });
    const secretBtn = el("button", {
      type: "button", class: "notes-secret-btn", "data-testid": "notes-secret",
      text: state.secretUnlocked ? "🔓 Секретная папка открыта" : "🔒 Секретная папка · Пароль №1"
    });
    secretBtn.addEventListener("click", () => {
      if (state.secretUnlocked) { state.secretUnlocked = false; state.secretPassword = ""; state.secretNotes = []; paint(); return; }
      openSecretDialog();
    });
    secretRow.append(secretBtn, el("p", { class: "notes-hint", text: "Секретные заметки шифруются на устройстве и не уходят в облако." }));

    const list = el("div", { class: "notes-list", "data-testid": "notes-list" });
    if (!visible.length) {
      list.append(el("p", { class: "notes-empty", text: notes.length ? "Ничего не найдено по этому запросу." : "Пока пусто. Создайте первую заметку." }));
    }
    for (const note of visible.slice().sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt)) {
      list.append(noteCard(note, false));
    }

    body.replaceChildren(toolbar, chips, secretRow);
    if (state.secretUnlocked) {
      const secretList = el("div", { class: "notes-list notes-secret-list", "data-testid": "notes-secret-list" });
      if (!state.secretNotes.length) secretList.append(el("p", { class: "notes-empty", text: "В секретной папке пока нет заметок." }));
      for (const note of state.secretNotes) secretList.append(noteCard(note, true));
      body.append(el("h3", { class: "notes-section", text: "Секретная папка" }), secretList);
    }
    body.append(list);
  }

  function noteCard(note, secret) {
    const card = el("article", { class: "notes-card", "data-testid": secret ? "notes-secret-card" : "notes-card" });
    const titleRow = el("div", { class: "notes-card-head" });
    titleRow.append(el("h3", { class: "notes-card-title", text: note.title }));
    if (note.pinned) titleRow.append(el("span", { class: "notes-pin", text: "★", "aria-label": "Закреплено" }));
    const meta = el("p", { class: "notes-meta", text: new Date(note.updatedAt).toLocaleDateString("ru-RU") + (note.tags.length ? " · " + note.tags.map(tag => `#${tag}`).join(" ") : "") });
    const preview = el("p", { class: "notes-preview", text: notePreview(note.body, 140) });
    card.append(titleRow, meta, preview);

    const boxes = countNoteCheckboxes(note.body);
    if (boxes) card.append(el("p", { class: "notes-hint", text: `Пунктов с галочками: ${boxes}` }));

    const actions = el("div", { class: "notes-card-actions" });
    const edit = el("button", { type: "button", class: "notes-mini", text: "Изменить" });
    edit.addEventListener("click", () => openEditor(note, secret));
    actions.append(edit);
    if (!secret) {
      const pin = el("button", { type: "button", class: "notes-mini", text: note.pinned ? "Открепить" : "Закрепить" });
      pin.addEventListener("click", () => {
        const notes = readNotes().map(item => item.id === note.id ? { ...item, pinned: !item.pinned } : item);
        if (saveAll(notes)) paint();
      });
      actions.append(pin);
    }
    card.append(actions);
    return card;
  }

  async function persistSecretNotes(next) {
    const container = await sealWithPassword(next, state.secretPassword);
    if (!writeSecretContainer(container)) { notify("Не удалось сохранить секретную заметку."); return false; }
    state.secretNotes = next;
    return true;
  }

  function openEditor(existing, secret = false) {
    if (secret && !state.secretUnlocked) return;
    const dialog = el("dialog", { class: "notes-dialog", "aria-label": "Заметка" });
    const headRow = el("div", { class: "sheet-heading" });
    const close = el("button", { type: "button", text: "Закрыть" });
    close.addEventListener("click", () => dialog.close());
    headRow.append(el("h2", { text: existing ? "Изменить заметку" : "Новая заметка" }), close);

    const titleInput = el("input", { type: "text", placeholder: "Заголовок", "aria-label": "Заголовок", "data-testid": "notes-title", value: existing?.title || "" });
    const bodyInput = el("textarea", { rows: 10, placeholder: "Текст заметки. Теги — через #, списки — «- [ ] пункт»", "aria-label": "Текст заметки", "data-testid": "notes-body" });
    bodyInput.value = existing?.body || "";
    const tagLine = el("p", { class: "notes-meta", text: "Теги: —" });
    const refreshTags = () => {
      const tags = extractNoteTags(`${titleInput.value} ${bodyInput.value}`);
      tagLine.textContent = tags.length ? "Теги: " + tags.map(tag => `#${tag}`).join(" ") : "Теги: —";
    };
    titleInput.addEventListener("input", refreshTags);
    bodyInput.addEventListener("input", refreshTags);
    refreshTags();

    const ideaBox = el("div", { class: "notes-ideas" });
    const ideaBtn = el("button", { type: "button", class: "notes-mini", text: "✦ Подсказать идею", "data-testid": "notes-idea" });
    ideaBtn.addEventListener("click", () => {
      const ideas = suggestNoteIdeas(extractNoteTags(titleInput.value), 2);
      ideaBox.replaceChildren(...ideas.map(text => el("p", { class: "notes-idea", text })));
      if (!bodyInput.value.trim()) bodyInput.value = "";
    });
    const boxToggle = el("button", { type: "button", class: "notes-mini", text: "☑ Вставить пункт", "data-testid": "notes-checkbox" });
    boxToggle.addEventListener("click", () => {
      const text = bodyInput.value;
      bodyInput.value = `${text}${text && !text.endsWith("\n") ? "\n" : ""}- [ ] `;
      bodyInput.focus();
      refreshTags();
    });

    const error = el("p", { class: "notes-error", hidden: true });
    const save = el("button", { type: "button", class: "notes-primary", text: existing ? "Сохранить" : "Добавить", "data-testid": "notes-save" });
    save.addEventListener("click", () => {
      const draft = normalizeNote({
        ...existing,
        title: titleInput.value,
        body: bodyInput.value,
        folder: secret ? "secret" : "main",
        updatedAt: Date.now(),
        createdAt: existing?.createdAt || Date.now()
      });
      if (!draft) { error.textContent = "Нужен заголовок или текст."; error.hidden = false; return; }
      void (async () => {
        if (secret) {
          const next = existing
            ? state.secretNotes.map(note => note.id === existing.id ? draft : note)
            : [...state.secretNotes, draft];
          if (await persistSecretNotes(next)) { dialog.close(); paint(); notify("Секретная заметка сохранена."); }
          return;
        }
        const notes = readNotes();
        const index = notes.findIndex(note => note.id === draft.id);
        if (index >= 0) notes.splice(index, 1, draft); else notes.unshift(draft);
        if (saveAll(notes)) { dialog.close(); paint(); notify("Заметка сохранена."); }
      })();
    });

    const remove = existing ? el("button", { type: "button", class: "notes-danger", text: "Удалить" }) : null;
    if (remove) {
      remove.addEventListener("click", () => {
        void (async () => {
          if (secret) {
            const next = state.secretNotes.filter(note => note.id !== existing.id);
            if (await persistSecretNotes(next)) { dialog.close(); paint(); notify("Секретная заметка удалена."); }
            return;
          }
          if (saveAll(readNotes().filter(note => note.id !== existing.id))) { dialog.close(); paint(); notify("Заметка удалена."); }
        })();
      });
    }

    dialog.append(headRow, titleInput, bodyInput, tagLine, el("div", { class: "notes-tools" }, ideaBtn, boxToggle), ideaBox, error, save);
    if (remove) dialog.append(remove);
    root.append(dialog);
    dialog.addEventListener("close", () => dialog.remove());
    dialog.showModal();
    setTimeout(() => titleInput.focus({ preventScroll: true }), 40);
  }

  function openSecretDialog() {
    const hasContainer = Boolean(readSecretContainer());
    const dialog = el("dialog", { class: "notes-dialog", "aria-label": "Секретная папка" });
    const headRow = el("div", { class: "sheet-heading" });
    const close = el("button", { type: "button", text: "Закрыть" });
    close.addEventListener("click", () => dialog.close());
    headRow.append(el("h2", { text: "Секретная папка" }), close);

    const passInput = el("input", { type: "password", placeholder: "Пароль №1", "aria-label": "Пароль секретной папки", "data-testid": "notes-secret-pass", autocomplete: "new-password" });
    const repeatInput = hasContainer ? null : el("input", { type: "password", placeholder: "Повторите пароль", "aria-label": "Повтор пароля", "data-testid": "notes-secret-repeat", autocomplete: "new-password" });
    const error = el("p", { class: "notes-error", hidden: true });
    const hint = el("p", { class: "notes-hint", text: "Пароль №1 защищает только эту папку. Он хранится лишь в вашей памяти — восстановить его нельзя." });
    const submit = el("button", { type: "button", class: "notes-primary", text: hasContainer ? "Открыть" : "Задать пароль", "data-testid": "notes-secret-submit" });

    submit.addEventListener("click", () => {
      const password = passInput.value || "";
      if (password.length < 6) { error.textContent = "Пароль должен быть не короче 6 символов."; error.hidden = false; return; }
      if (!hasContainer && repeatInput && repeatInput.value !== password) { error.textContent = "Пароли не совпадают."; error.hidden = false; return; }
      submit.disabled = true;
      void (async () => {
        try {
          if (!hasContainer) {
            const created = await sealWithPassword([], password);
            if (!writeSecretContainer(created)) { error.textContent = "Не удалось создать папку."; error.hidden = false; return; }
            state.secretUnlocked = true;
            state.secretPassword = password;
            state.secretNotes = [];
            dialog.close();
            paint();
            notify("Секретная папка создана.");
            return;
          }
          const containerData = readSecretContainer();
          const opened = await openSealed(containerData, password);
          if (!Array.isArray(opened)) { error.textContent = "Неверный пароль."; error.hidden = false; return; }
          state.secretUnlocked = true;
          state.secretPassword = password;
          state.secretNotes = opened.map(normalizeNote).filter(Boolean);
          dialog.close();
          paint();
          notify("Секретная папка открыта.");
        } finally { submit.disabled = false; }
      })();
    });

    dialog.append(headRow, hint, passInput);
    if (repeatInput) dialog.append(repeatInput);
    dialog.append(error, submit);
    root.append(dialog);
    dialog.addEventListener("close", () => dialog.remove());
    dialog.showModal();
    setTimeout(() => passInput.focus({ preventScroll: true }), 40);
  }

  paint();

  /* Бэкап: только обычные заметки. Секретная папка сюда не попадает ни в каком виде. */
  try {
    registerBackupProvider(NOTES_BACKUP_ID, () => notesBackupPayload(readNotes()), async payload => {
      const list = Array.isArray(payload?.notes) ? payload.notes.map(normalizeNote).filter(Boolean) : [];
      if (!list.length) return { imported: 0 };
      const merged = [...list, ...readNotes().filter(note => !list.some(item => item.id === note.id))];
      writeNotes(merged);
      paint();
      return { imported: list.length };
    });
  } catch { /* реестр бэкапа недоступен — модуль продолжает работать */ }

  return () => unmount();
}

export function unmount() {
  if (!mounted) return;
  try { mounted.teardown?.(); } catch { /* очистка не критична */ }
  mounted.root.remove();
  mounted = null;
}
