/* v5.7: боковой инспектор (split-pane). На экранах от 768 px окно слова, оглавление и ИИ-заметка
   открываются как несрочное стекло справа рядом с колонкой чтения; на телефоне остаётся нижний лист. */
export const INSPECTOR_MIN_WIDTH = 768;
export const INSPECTOR_IDS = Object.freeze(["bottom-sheet-word", "bottom-sheet-toc", "dialog-ai-note"]);
export const INSPECTOR_WIDTH_PX = Object.freeze([380, 400]);

export function shouldDockInspector(id, width) {
  return INSPECTOR_IDS.includes(String(id || "")) && Number(width) >= INSPECTOR_MIN_WIDTH;
}

/* v5.41: докнутая панель не модальна — Escape ловим на документе и снимаем при закрытии. */
const DOCKED_ESCAPE = new WeakMap();
function unbindDockedEscape(dialog) {
  const handler = DOCKED_ESCAPE.get(dialog);
  if (!handler) return;
  try { document.removeEventListener("keydown", handler); } catch { /* документ недоступен */ }
  DOCKED_ESCAPE.delete(dialog);
}
function bindDockedEscape(dialog) {
  if (typeof document === "undefined" || DOCKED_ESCAPE.has(dialog)) return;
  const handler = event => {
    if (event.key !== "Escape") return;
    if (!dialog.open) return;
    event.preventDefault();
    try { dialog.close(); } catch { /* уже закрыт */ }
  };
  DOCKED_ESCAPE.set(dialog, handler);
  document.addEventListener("keydown", handler);
}

/* Открывает диалог: боковая панель (show) на широком экране, иначе модальный лист. */
export function openInspector(dialog, width = globalThis.innerWidth) {
  if (!dialog || typeof dialog.showModal !== "function") return false;
  const dock = shouldDockInspector(dialog.id, width);
  dialog.classList.toggle("is-docked", dock);
  document.body?.classList.toggle("has-inspector", dock);
  if (dock) {
    if (!dialog.hasAttribute("data-inspector-bound")) {
      dialog.setAttribute("data-inspector-bound", "1");
      dialog.addEventListener("close", () => {
        unbindDockedEscape(dialog);
        dialog.classList.remove("is-docked");
        if (!document.querySelector("dialog.is-docked[open]")) document.body.classList.remove("has-inspector");
      });
      dialog.addEventListener("keydown", event => { if (event.key === "Escape") dialog.close(); });
    }
    bindDockedEscape(dialog);
    dialog.show();
  } else dialog.showModal();
  return dock;
}
