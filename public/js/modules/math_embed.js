/* v4.0 Life Hub: «∑ Живая математика».
   Модуль — тонкая обёртка: компактная полоса сверху и полноэкранный iframe с офлайн-книгой.
   Никаких CSS/JS-конфликтов с ридером: всё живёт внутри своего контейнера. */

export const MATH_APP_PATH = "./apps/math/index.html";
export const MATH_TOP_HEIGHT = 48;

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = String(value);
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

/* v4.2: миниатюрная геометрическая эмблема рядом с названием — в стиле активной темы. */
function buildMathEmblem() {
  const NS = "http://www.w3.org/2000/svg";
  const make = (name, attrs = {}) => {
    const node = document.createElementNS(NS, name);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    return node;
  };
  const root = make("svg", { viewBox: "0 0 24 24", class: "math-emblem", role: "presentation", "aria-hidden": "true", focusable: "false" });
  root.append(
    make("circle", { cx: 12, cy: 12, r: 10.5, class: "math-emblem-ring" }),
    make("path", { d: "M7 8.5 L12 17 L17 8.5", class: "math-emblem-glyph" }),
    make("line", { x1: 8.5, y1: 5.5, x2: 15.5, y2: 5.5, class: "math-emblem-glyph" })
  );
  return root;
}

let mounted = null;

async function appAvailable(path) {
  try {
    const response = await fetch(path, { method: "GET", cache: "no-store" });
    if (!response.ok) return false;
    const type = (response.headers.get("content-type") || "").toLowerCase();
    if (type && !type.includes("html")) return false;
    const text = await response.text();
    return text.trim().length > 40;
  } catch {
    return false;
  }
}

export async function mount(container, ctx = {}) {
  unmount();
  const root = el("div", { class: "math-root" });
  root.style.display = "flex";
  root.style.flexDirection = "column";
  root.style.height = "100%";
  root.style.minHeight = "0";

  const bar = el("header", { class: "math-top" });
  const back = el("button", { type: "button", class: "math-btn math-back", text: "← Хаб", "aria-label": "Вернуться в Хаб" });
  back.addEventListener("click", () => { if (typeof ctx.close === "function") ctx.close(); });
  const title = el("strong", { class: "math-title", text: "Живая математика" });
  const reload = el("button", { type: "button", class: "math-btn", text: "↻", "aria-label": "Перезагрузить приложение" });
  const titleWrap = el("div", { class: "math-title-wrap" }, buildMathEmblem(), title);
  bar.append(back, titleWrap, reload);

  const stage = el("div", { class: "math-stage" });
  root.append(bar, stage);
  container.replaceChildren(root);
  mounted = { root, stage };

  const showHint = () => {
    stage.replaceChildren(el("div", { class: "math-hint" },
      el("p", { class: "math-hint-title", text: "Приложение математики ещё не собрано" }),
      el("p", { text: "Ожидается офлайн-книга «Живой математики» по пути ./apps/math/index.html." }),
      el("p", { class: "math-hint-meta", text: "Положите сборку в public/apps/math/ — модуль подхватит её без изменений кода." })
    ));
  };

  const renderFrame = () => {
    const frame = el("iframe", {
      class: "math-frame",
      src: MATH_APP_PATH,
      title: "Живая математика",
      loading: "eager",
      allow: "fullscreen",
      referrerpolicy: "no-referrer"
    });
    frame.style.width = "100%";
    frame.style.border = "0";
    frame.style.display = "block";
    frame.style.flex = "1 1 auto";
    frame.style.background = "var(--bg)";
    frame.style.height = "calc(100dvh - " + MATH_TOP_HEIGHT + "px)";
    stage.replaceChildren(frame);
    return frame;
  };

  reload.addEventListener("click", () => {
    void (async () => {
      if (await appAvailable(MATH_APP_PATH)) renderFrame();
      else showHint();
    })();
  });

  if (await appAvailable(MATH_APP_PATH)) renderFrame();
  else showHint();

  return () => unmount();
}

export function unmount() {
  if (!mounted) return;
  const frame = mounted.stage.querySelector("iframe");
  if (frame) frame.setAttribute("src", "about:blank");
  mounted.root.remove();
  mounted = null;
}
