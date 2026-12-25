/*
  v5.25 MONOLITH — accessible theme-matched custom select.
  Progressive enhancement: the native <select> stays in the form for value/form
  compatibility, while a safe DOM trigger opens a themed listbox sheet.
  All nodes and SVG icons are built with createElement / createElementNS.
*/

const SVG_NS = "http://www.w3.org/2000/svg";
const READY = "uiSelectReady";
const TRIGGERS = new WeakMap();

function node(tag, attrs = {}, text = "") {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null) continue;
    if (key === "class") el.className = value;
    else if (key === "text") el.textContent = value;
    else el.setAttribute(key, String(value));
  }
  if (text) el.textContent = text;
  return el;
}

function svgIcon(pathData, size = 18) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", pathData);
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.7");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.append(path);
  return svg;
}

function optionLabel(option) {
  return String(option?.label || option?.textContent || "").trim();
}

function selectedLabel(select) {
  const option = select.options?.[select.selectedIndex];
  return optionLabel(option) || "Выберите";
}

/* v5.31: список монтируется в открытый <dialog>, если триггер внутри него.
   Иначе — в document.body. Так верхний слой диалога не перекрывает список. */
export function resolveSelectPortalHost(trigger, doc = document) {
  return trigger?.closest?.("dialog[open]") || doc?.body || null;
}

function closeOpen() {
  unbindResizeClose();
  const open = document.querySelector(".ui-select-backdrop");
  if (!open) return;
  const trigger = document.querySelector('.ui-select-trigger[aria-expanded="true"]');
  trigger?.setAttribute("aria-expanded", "false");
  open.remove();
}

/* v5.41: Android «Назад» и внешние вызовы закрывают список через этот экспорт. */
export function closeAnySelect() {
  closeOpen();
}

/* v5.41: при повороте экрана/ресайзе список переставал совпадать с триггером — просто закрываем. */
let resizeTarget = null;
const closeOnResize = () => closeOpen();
function bindResizeClose() {
  if (typeof window === "undefined" || resizeTarget) return;
  resizeTarget = window;
  window.addEventListener("resize", closeOnResize);
}
function unbindResizeClose() {
  if (!resizeTarget) return;
  try { resizeTarget.removeEventListener("resize", closeOnResize); } catch { /* окно уже закрыто */ }
  resizeTarget = null;
}

function clampNumber(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/* Фиксированные координаты от trigger с переворотом вверх и 8px-полями. */
function placeSheet(sheet, trigger, doc) {
  const win = doc?.defaultView || globalThis;
  const rect = trigger.getBoundingClientRect();
  const vw = Math.max(0, Number(win.innerWidth) || 0);
  const vh = Math.max(0, Number(win.innerHeight) || 0);
  const margin = 8;
  const gap = 4;
  const width = clampNumber(rect.width || 260, 220, Math.max(220, Math.min(460, vw - margin * 2)));
  sheet.style.width = width + "px";
  sheet.style.left = margin + "px";
  sheet.style.top = margin + "px";
  sheet.style.visibility = "hidden";
  const below = Math.max(0, vh - rect.bottom - margin - gap);
  const above = Math.max(0, rect.top - margin - gap);
  const natural = Math.max(120, sheet.getBoundingClientRect().height || 240);
  const flipUp = below < Math.min(220, natural) && above > below;
  const available = Math.max(96, (flipUp ? above : below) - 2);
  const maxHeight = Math.min(360, available);
  sheet.style.maxHeight = maxHeight + "px";
  const rendered = Math.min(natural, maxHeight);
  let top = flipUp ? rect.top - gap - rendered : rect.bottom + gap;
  top = clampNumber(top, margin, Math.max(margin, vh - margin - rendered));
  const left = clampNumber(rect.left, margin, Math.max(margin, vw - margin - width));
  sheet.style.top = Math.round(top) + "px";
  sheet.style.left = Math.round(left) + "px";
  sheet.style.visibility = "";
  sheet.dataset.flip = flipUp ? "up" : "down";
}

function openSelect(select, trigger) {
  closeOpen();
  if (select.disabled) return;
  const options = Array.from(select.options || []);
  if (!options.length) return;

  const doc = select.ownerDocument || document;
  const host = resolveSelectPortalHost(trigger, doc);
  if (!host) return;
  const title = select.dataset.uiSelectTitle || select.getAttribute("aria-label") || "Выберите значение";
  const backdrop = node("div", { class: "ui-select-backdrop ui-select-portal", "data-ui-select-backdrop": "true" });
  const sheet = node("div", { class: "ui-select-sheet ui-select-popover", role: "dialog", "aria-modal": "false", "aria-label": title });
  const head = node("div", { class: "ui-select-sheet-head" });
  head.append(node("p", { class: "ui-select-sheet-title", text: title }));
  const close = node("button", { type: "button", class: "ui-select-close", "aria-label": "Закрыть список" });
  close.append(svgIcon("M4 4l8 8M12 4l-8 8", 16));
  head.append(close);

  const list = node("div", { class: "ui-select-options", role: "listbox", "aria-label": title });
  let selectedButton = null;
  for (const option of options) {
    const label = optionLabel(option);
    if (!label) continue;
    const isSelected = option.selected;
    const item = node("button", {
      type: "button",
      class: "ui-select-option" + (isSelected ? " is-selected" : ""),
      role: "option",
      "aria-selected": String(isSelected),
      "data-value": option.value
    });
    item.append(node("span", { class: "ui-select-option-label", text: label }));
    if (isSelected) {
      const check = node("span", { class: "ui-select-check", "aria-hidden": "true" });
      check.append(svgIcon("M3.2 8.3l3 3L12.8 4.8", 18));
      item.append(check);
      selectedButton = item;
    }
    item.addEventListener("click", () => {
      if (select.value !== option.value) {
        select.value = option.value;
        select.dispatchEvent(new Event("change", { bubbles: true }));
      }
      syncTrigger(select);
      closeOpen();
      try { trigger.focus({ preventScroll: true }); } catch { /* focus недоступен */ }
    });
    list.append(item);
  }

  sheet.append(head, list);
  backdrop.append(sheet);
  backdrop.addEventListener("click", event => {
    if (event.target === backdrop) closeOpen();
  });
  close.addEventListener("click", () => {
    closeOpen();
    try { trigger.focus({ preventScroll: true }); } catch { /* focus недоступен */ }
  });
  const onKey = event => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeOpen();
      try { trigger.focus({ preventScroll: true }); } catch { /* focus недоступен */ }
    }
  };
  backdrop.addEventListener("keydown", onKey);
  host.append(backdrop);
  trigger.setAttribute("aria-expanded", "true");
  bindResizeClose();
  placeSheet(sheet, trigger, doc);
  try { (selectedButton || list.querySelector(".ui-select-option"))?.focus({ preventScroll: true }); } catch { /* focus недоступен */ }
}

function syncTrigger(select) {
  const trigger = TRIGGERS.get(select);
  if (!trigger?.isConnected) return;
  const value = trigger.querySelector(".ui-select-value");
  const label = selectedLabel(select);
  if (value && value.textContent !== label) value.textContent = label;
  if (trigger.disabled !== select.disabled) trigger.disabled = select.disabled;
  const disabled = String(select.disabled);
  if (trigger.getAttribute("aria-disabled") !== disabled) trigger.setAttribute("aria-disabled", disabled);
}

/* v5.32: скрытые нативные select не получают кастомный триггер и не создают
   фантомный список «Выберите» в настройках. */
export function shouldEnhanceSelect(select) {
  if (!select || select.multiple) return false;
  if (String(select.tagName || select.nodeName || "").toUpperCase() !== "SELECT") return false;
  if (select.hidden) return false;
  if (String(select.getAttribute?.("aria-hidden") || "").toLowerCase() === "true") return false;
  try {
    if (select.closest?.("[hidden], [aria-hidden=\"true\"]")) return false;
  } catch { /* синтетический элемент в тестах */ }
  return select.dataset?.uiSelect !== "off";
}

export function enhanceUiSelect(select) {
  if (!shouldEnhanceSelect(select)) return null;
  const bound = TRIGGERS.get(select);
  if (bound?.isConnected) return bound;
  select.dataset[READY] = "true";
  select.classList.add("ui-select-native");
  /* v5.59: нативный select остаётся в DOM для value/change, но сворачивается в 1×1
     (см. .ui-select-native.ui-select-collapsed) и уходит из Tab-порядка и скринридера,
     чтобы не перекрывать собственный триггер. */
  select.classList.add("ui-select-collapsed");
  select.setAttribute("aria-hidden", "true");
  select.tabIndex = -1;

  const trigger = node("button", {
    type: "button",
    class: "ui-select-trigger",
    "aria-haspopup": "listbox",
    "aria-expanded": "false",
    "aria-label": select.getAttribute("aria-label") || "Открыть список"
  });
  const value = node("span", { class: "ui-select-value", text: selectedLabel(select) });
  const chevron = node("span", { class: "ui-select-chevron", "aria-hidden": "true" });
  chevron.append(svgIcon("M3.5 6l4.5 4.5L12.5 6", 16));
  trigger.append(value, chevron);
  /* v5.41: подпись триггера сверяем перед открытием — нативное значение могло измениться кодом. */
  trigger.addEventListener("click", () => { syncTrigger(select); openSelect(select, trigger); });
  trigger.addEventListener("focus", () => syncTrigger(select));
  select.addEventListener("change", () => syncTrigger(select));
  /* v5.41: программная смена value не бросает change — ловим безопасной сверкой. */
  try {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
    if (descriptor?.set && descriptor?.get) {
      Object.defineProperty(select, "value", {
        configurable: true,
        get() { return descriptor.get.call(this); },
        set(next) {
          descriptor.set.call(this, next);
          syncTrigger(select);
        }
      });
    }
  } catch { /* среда без HTMLSelectElement */ }
  select.insertAdjacentElement("afterend", trigger);
  TRIGGERS.set(select, trigger);
  return trigger;
}

export function enhanceAllUiSelects(root = document) {
  const scope = root?.querySelectorAll ? root : document;
  for (const select of scope.querySelectorAll("select")) enhanceUiSelect(select);
  for (const select of scope.querySelectorAll(".ui-select-native")) syncTrigger(select);
}

let scheduled = false;
function scheduleEnhance() {
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(() => {
    scheduled = false;
    enhanceAllUiSelects(document);
  });
}

export function initUiSelect(root = document) {
  enhanceAllUiSelects(root);
  if (typeof MutationObserver !== "function" || !document.body) return;
  const observer = new MutationObserver(scheduleEnhance);
  /* v5.41: следим и за скрытием/блокировкой — триггер обязан повторять состояние <select>. */
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "aria-hidden", "disabled"] });
  return observer;
}

if (typeof document !== "undefined" && typeof window !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => initUiSelect(), { once: true });
  else initUiSelect();
  document.addEventListener("click", event => {
    if (!event.target?.closest?.(".ui-select-backdrop") && !event.target?.closest?.(".ui-select-trigger")) closeOpen();
  }, true);
}


