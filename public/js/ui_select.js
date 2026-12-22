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

function closeOpen() {
  const open = document.querySelector(".ui-select-backdrop");
  if (!open) return;
  const trigger = document.querySelector('.ui-select-trigger[aria-expanded="true"]');
  trigger?.setAttribute("aria-expanded", "false");
  open.remove();
}

function openSelect(select, trigger) {
  closeOpen();
  if (select.disabled) return;
  const options = Array.from(select.options || []);
  if (!options.length) return;

  const title = select.dataset.uiSelectTitle || select.getAttribute("aria-label") || "Выберите значение";
  const backdrop = node("div", { class: "ui-select-backdrop", "data-ui-select-backdrop": "true" });
  const sheet = node("div", { class: "ui-select-sheet", role: "dialog", "aria-modal": "true", "aria-label": title });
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
  document.body.append(backdrop);
  trigger.setAttribute("aria-expanded", "true");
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

export function enhanceUiSelect(select) {
  if (!(select instanceof HTMLSelectElement) || select.multiple) return null;
  if (select.dataset.uiSelect === "off") return null;
  const bound = TRIGGERS.get(select);
  if (bound?.isConnected) return bound;
  select.dataset[READY] = "true";
  select.classList.add("ui-select-native");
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
  trigger.addEventListener("click", () => openSelect(select, trigger));
  select.addEventListener("change", () => syncTrigger(select));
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
  observer.observe(document.body, { childList: true, subtree: true });
  return observer;
}

if (typeof document !== "undefined" && typeof window !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => initUiSelect(), { once: true });
  else initUiSelect();
  document.addEventListener("click", event => {
    if (!event.target?.closest?.(".ui-select-backdrop") && !event.target?.closest?.(".ui-select-trigger")) closeOpen();
  }, true);
}
