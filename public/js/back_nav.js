/* v5.7 (LIVE-05): кнопка «Назад» Android — пошагово к Хабу, двойное «Назад» на Хабе — выход.
   Чистая машина решений (без DOM) + тонкий контроллер поверх History API. */
export const EXIT_WINDOW_MS = 2000;
export const EXIT_TOAST = "Нажмите «Назад» ещё раз для выхода";

/* layers — число открытых диалогов/листов/оверлеев; moduleOpen — открыт модуль Хаба;
   hubOpen — виден Хаб; armedUntil — до какого момента «Назад» на Хабе выходит из приложения. */
export function decideBack({ layers = 0, moduleOpen = false, hubOpen = false, armedUntil = 0, now = Date.now() } = {}) {
  if (layers > 0) return { action: "close-layer" };
  if (moduleOpen) return { action: "close-module" };
  if (!hubOpen) return { action: "open-hub" };
  if (armedUntil && now <= armedUntil) return { action: "exit" };
  return { action: "arm-exit", armedUntil: now + EXIT_WINDOW_MS, toast: EXIT_TOAST };
}

export class BackNavigator {
  constructor({ win = globalThis.window, getContext, actions = {}, now = () => Date.now(), timers } = {}) {
    this.win = win; this.getContext = getContext; this.actions = actions; this.now = now;
    this.timers = timers || { set: (fn, ms) => setTimeout(fn, ms), clear: id => clearTimeout(id) };
    this.armedUntil = 0; this.rearmTimer = 0; this.guards = 0;
  }
  /* Сторож: лишняя запись истории, чтобы первое «Назад» не закрыло PWA. */
  installGuard() {
    const state = this.win.history.state || {};
    if (state.earGuard) return false;
    this.win.history.pushState({ ...state, earGuard: true }, "");
    this.guards += 1;
    return true;
  }
  /* Вызывается, когда popstate НЕ закрыл ни одного слоя (диалоги закрывает OverlayHistory). */
  handleBack() {
    const ctx = this.getContext();
    const decision = decideBack({ ...ctx, armedUntil: this.armedUntil, now: this.now() });
    if (decision.action === "exit") {
      /* Второе «Назад» в окне 2 с: ничего не возвращаем — браузер выходит естественно. */
      this.armedUntil = 0; this.clearTimer();
      return decision;
    }
    if (decision.action === "arm-exit") {
      this.armedUntil = decision.armedUntil;
      this.actions.toast?.(decision.toast);
      this.clearTimer();
      /* Окно закрылось — снова ставим сторожа, и «Назад» не выбросит из приложения случайно. */
      this.rearmTimer = this.timers.set(() => {
        this.rearmTimer = 0; this.armedUntil = 0;
        const c = this.getContext();
        if (!c.layers) this.installGuard();
      }, EXIT_WINDOW_MS + 30);
      return decision;
    }
    this.armedUntil = 0; this.clearTimer();
    this.installGuard();
    if (decision.action === "close-module") this.actions.closeModule?.();
    else if (decision.action === "open-hub") this.actions.openHub?.();
    return decision;
  }
  clearTimer() { if (this.rearmTimer) { this.timers.clear(this.rearmTimer); this.rearmTimer = 0; } }
  destroy() { this.clearTimer(); }
}
