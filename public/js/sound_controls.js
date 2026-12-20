/* v5.7 (LIVE-04): единый контрол «Музыка темы» — пилюля Вкл/Выкл + громкость.
   Используется в листе Atmosphere и в Настройках Хаба; состояние живёт в SoundEngine (ambientEnabled/ambientVolume),
   сохраняет его профиль по событию ear:soundrequest, а обратную синхронизацию даёт ear:soundchange. */
export const MUSIC_REQUEST_EVENT = "ear:soundrequest";
export const MUSIC_CHANGE_EVENT = "ear:soundchange";

export function musicState(options = {}) {
  const volume = Math.min(1, Math.max(0, Number(options.ambientVolume)));
  return { enabled: Boolean(options.ambientEnabled), volume: Number.isFinite(volume) ? volume : 0.28 };
}

export function buildMusicControl({ doc = globalThis.document, getEngine = () => null, variant = "card", testPrefix = "music" } = {}) {
  const make = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const root = make("section", `music-control music-control--${variant}`);
  root.dataset.testid = `${testPrefix}-card`;
  const row = make("div", "music-control-row");
  const labels = make("div", "music-control-labels");
  labels.append(make("strong", "music-control-title", "Музыка темы"), make("small", "music-control-sub", "Фоновая мелодия выбранной темы"));
  const toggle = make("button", "music-switch");
  toggle.type = "button"; toggle.setAttribute("role", "switch"); toggle.dataset.testid = `${testPrefix}-toggle`;
  toggle.setAttribute("aria-label", "Музыка темы");
  const knob = make("span", "music-switch-knob"); knob.setAttribute("aria-hidden", "true");
  const stateText = make("span", "music-switch-text", "Выкл");
  toggle.append(stateText, knob);
  row.append(labels, toggle);
  const volRow = make("label", "music-control-volume");
  volRow.append(make("span", "music-control-vol-label", "Громкость"));
  const slider = make("input"); slider.type = "range"; slider.min = "0"; slider.max = "1"; slider.step = "0.01";
  slider.setAttribute("aria-label", "Громкость музыки темы"); slider.dataset.testid = `${testPrefix}-volume`;
  volRow.append(slider);
  root.append(row, volRow);

  /* v5.9 (FIX-03): прямой вызов методов движка (setMusicEnabled / setMusicVolume); профиль сохраняет состояние через onOptionsChange. */
  const request = patch => {
    const engine = getEngine();
    try { engine?.unlock?.(); } catch { /* жест ещё не засчитан */ }
    if (engine) {
      try {
        if ("ambientEnabled" in patch) engine.setMusicEnabled(patch.ambientEnabled);
        if ("ambientVolume" in patch) engine.setMusicVolume(patch.ambientVolume);
      } catch { /* движок недоступен */ }
    }
    sync();
    try { doc.dispatchEvent(new doc.defaultView.CustomEvent(MUSIC_CHANGE_EVENT, { detail: engine?.options || {} })); } catch { /* слушателей нет */ }
  };
  const sync = () => {
    const engine = getEngine();
    const st = musicState(engine?.options || {});
    toggle.setAttribute("aria-checked", String(st.enabled));
    toggle.classList.toggle("is-on", st.enabled);
    stateText.textContent = st.enabled ? "Вкл" : "Выкл";
    if (doc.activeElement !== slider) slider.value = String(st.volume);
    slider.disabled = false;
    slider.classList.toggle("is-muted", !st.enabled);
  };
  toggle.addEventListener("click", () => { const engine = getEngine(); const on = engine ? !engine.isMusicEnabled?.() : toggle.getAttribute("aria-checked") !== "true"; request({ ambientEnabled: on }); });
  slider.addEventListener("input", () => { const v = Number(slider.value); if (v > 0 && getEngine() && !getEngine().isMusicEnabled?.()) request({ ambientEnabled: true }); request({ ambientVolume: v }); });
  const onChange = () => sync();
  doc.addEventListener(MUSIC_CHANGE_EVENT, onChange);
  doc.addEventListener("ear:settingschange", onChange);
  sync();
  return { node: root, sync, dispose() { doc.removeEventListener(MUSIC_CHANGE_EVENT, onChange); doc.removeEventListener("ear:settingschange", onChange); } };
}
