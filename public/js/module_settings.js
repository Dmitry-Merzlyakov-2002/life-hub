
/* v5.18: allowlisted preferences, local persistence and accessible module sheets. */
import { createUiIcon } from "./ui_icons.js";
export const TYPOGRAPHY_LS = "hub_typography_v1";
export const PREF_KEYS = Object.freeze({ news: "hub_news_prefs_v1", planner: "hub_planner_prefs_v1", notes: "hub_notes_prefs_v1" });
export const SPHERES = Object.freeze(["world", "ai", "tech", "science", "economy", "serbia", "russia", "health", "culture", "unexpected"]);
const choose = (v, values, fallback) => values.includes(v) ? v : fallback;
export const DEFAULT_NEWS_WORKER = "https://monolith-news.dima007r.workers.dev";
const NEWS_CUSTOM_MAX = 8;
function newsCustomSlug(value) {
  const map = { а:"a", б:"b", в:"v", г:"g", д:"d", е:"e", ё:"e", ж:"zh", з:"z", и:"i", й:"y", к:"k", л:"l", м:"m", н:"n", о:"o", п:"p", р:"r", с:"s", т:"t", у:"u", ф:"f", х:"h", ц:"ts", ч:"ch", ш:"sh", щ:"sch", ъ:"", ы:"y", ь:"", э:"e", ю:"yu", я:"ya" };
  const latin = String(value || "").toLowerCase().split("").map(ch => map[ch] ?? ch).join("");
  return latin.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32);
}
export function normalizeNewsCustomSpheres(list) {
  const out = [], seen = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    if (!raw || typeof raw !== "object") continue;
    const label = String(raw.label || "").replace(/\s+/g, " ").trim().slice(0, 36);
    const query = String(raw.query || "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (!label || !query) continue;
    const slug = newsCustomSlug(String(raw.id || "").replace(/^custom_/, "")) || newsCustomSlug(label) || newsCustomSlug(query) || "topic";
    let id = "custom_" + slug, n = 2;
    while (seen.has(id)) { id = "custom_" + slug + "-" + n; n += 1; }
    seen.add(id);
    const rssUrls = [];
    for (const value of Array.isArray(raw.rssUrls) ? raw.rssUrls : []) {
      const url = String(value || "").trim();
      if (/^https:\/\//i.test(url) && !rssUrls.includes(url)) rssUrls.push(url.slice(0, 500));
      if (rssUrls.length >= 12) break;
    }
    out.push({ id, label, query, ...(rssUrls.length ? { rssUrls } : {}), enabled: raw.enabled !== false });
    if (out.length >= NEWS_CUSTOM_MAX) break;
  }
  return out;
}
export function normalizeTypography(v = {}) {
  return { fontFamily: choose(v?.fontFamily, ["system", "editorial", "geometric"], "system"), fontScale: choose(v?.fontScale, ["sm", "md", "lg"], "md"), updatedAt: Math.max(0, Number(v?.updatedAt) || 0) };
}
export function normalizeModulePrefs(module, v = {}) {
  const updatedAt = Math.max(0, Number(v?.updatedAt) || 0);
  if (module === "news") return { activeSpheres: Array.isArray(v?.activeSpheres) ? SPHERES.filter(id => v.activeSpheres.includes(id)) : [...SPHERES], spheres: Array.isArray(v?.spheres) ? SPHERES.filter(id => v.spheres.includes(id)) : [...SPHERES], autoTranslate: v?.autoTranslate !== false, depth: choose(v?.depth, ["brief", "detailed"], "detailed"), fontFamily: choose(v?.fontFamily, ["hub", "serif", "sans"], "hub"), fontScale: choose(v?.fontScale, ["sm", "md", "lg"], "md"), horizon: choose(Number(v?.horizon), [24,48,168],24), perSphere: choose(Number(v?.perSphere), [1,2,3],1), customSpheres: normalizeNewsCustomSpheres(v?.customSpheres), workerUrl: String(v?.workerUrl || DEFAULT_NEWS_WORKER).trim().slice(0, 500), updatedAt };
  if (module === "planner") return { showRoadmap: v?.showRoadmap !== false, showHabits: v?.showHabits !== false, sphereSize: choose(v?.sphereSize, ["auto", "large", "compact"], "auto"), sphereMotion: v?.sphereMotion !== false, completionSound: v?.completionSound === true, rolloverMode: choose(v?.rolloverMode, ["ask", "auto"], "ask"), updatedAt };
  return { fontFamily: choose(v?.fontFamily, ["hub", "sans", "serif", "mono"], "hub"), fontScale: choose(v?.fontScale, ["sm", "md", "lg"], "md"), updatedAt };
}
export function readPreference(key, storage = globalThis.localStorage) {
  try { return JSON.parse(storage?.getItem(key) || "{}") || {}; } catch { return {}; }
}
export const FONT_STACKS = Object.freeze({ system: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif', editorial: 'Georgia, "Charter", "Iowan Old Style", "Times New Roman", serif', geometric: '"Avenir Next", "Trebuchet MS", "Segoe UI", Arial, sans-serif' });
export function applyTypography(value, root = globalThis.document?.documentElement) {
  const p = normalizeTypography(value);
  if (!root) return p;
  /* v5.41: data-uiFont не пересекается с ридерским data-font — шрифт книги больше не сбивается. */
  root.dataset.uiFont = p.fontFamily; root.dataset.fontScale = p.fontScale;
  root.style.setProperty("--app-font", FONT_STACKS[p.fontFamily]);
  root.style.setProperty("--app-font-scale", String({sm:0.94,md:1,lg:1.08}[p.fontScale]));
  return p;
}
export function saveTypography(value, storage = globalThis.localStorage, root = globalThis.document?.documentElement) {
  const p = applyTypography({...value, updatedAt:Date.now()}, root);
  try { storage?.setItem(TYPOGRAPHY_LS,JSON.stringify(p)); } catch { /* local storage unavailable */ }
  return p;
}
export function applyModulePrefs(module, value, root) {
  const p = normalizeModulePrefs(module,value);
  if (!root) return p;
  root.dataset.moduleFont = p.fontFamily || "hub"; root.dataset.moduleFontScale = p.fontScale || "md";
  root.dataset.sphereSize = p.sphereSize || "auto";
  const fonts = {hub:"var(--app-font)",sans:FONT_STACKS.system,serif:FONT_STACKS.editorial,mono:'ui-monospace, "Courier New", monospace'};
  root.style.setProperty("--module-font",fonts[p.fontFamily] || "var(--app-font)");
  root.style.setProperty("--module-font-scale",String({sm:0.94,md:1,lg:1.08}[p.fontScale] || 1));
  return p;
}
const node = (tag,text) => {const e=document.createElement(tag);if(text)e.textContent=text;return e;};
/* v5.41: подписи для скринридера — по-русски, а не сырым id модуля. */
const MODULE_TITLES_RU = Object.freeze({ news: "Новости", planner: "Планнер", notes: "Заметки" });
export function settingsButton(module, onClick) {
  const b=node("button");b.type="button";b.className="module-settings-button";
  const gear=createUiIcon("settings",20);if(gear)b.append(gear);
  b.setAttribute("aria-label",`Настройки · ${MODULE_TITLES_RU[module] || module}`);b.dataset.testid=`${module}-settings`;b.addEventListener("click",onClick);return b;
}
export function openModuleSettings(module, { root, onChange = () => {}, onTranslate, onClear } = {}) {
  let prefs=normalizeModulePrefs(module,readPreference(PREF_KEYS[module]));
  const d=node("dialog");d.className="module-settings-sheet";d.id=`${module}-settings-dialog`;d.dataset.testid=`${module}-settings-sheet`;d.setAttribute("aria-label",`Настройки · ${MODULE_TITLES_RU[module] || module}`);
  /* v5.41: клик по подложке закрывает лист настроек модуля. */
  d.addEventListener("click",event=>{if(event.target!==d)return;let r=null;try{r=d.getBoundingClientRect();}catch{r=null;}if(r&&event.clientX>=r.left&&event.clientX<=r.right&&event.clientY>=r.top&&event.clientY<=r.bottom)return;try{d.close();}catch{/* уже закрыт */}});
  const head=node("header"), title=node("h2",`Настройки · ${MODULE_TITLES_RU[module] || module}`), close=node("button","Закрыть");close.type="button";close.addEventListener("click",()=>d.close());head.append(title,close);
  const body=node("div");body.className="module-settings-body";
  const save=()=>{prefs=normalizeModulePrefs(module,{...prefs,updatedAt:Date.now()});try{localStorage.setItem(PREF_KEYS[module],JSON.stringify(prefs));}catch{/* storage unavailable */}applyModulePrefs(module,prefs,root);onChange(prefs);};
  const field=(label,key,options)=>{
    const row=node("label"), text=node("span",label);let input;
    if(options){input=node("select");for(const [v,t] of options){const o=node("option",t);o.value=v;input.append(o);}input.value=String(prefs[key]);}
    else{input=node("input");input.type="checkbox";input.checked=Boolean(prefs[key]);input.setAttribute("role","switch");}
    input.setAttribute("aria-label",label);input.dataset.pref=key;
    input.addEventListener("change",()=>{prefs[key]=options?(key==="horizon"?Number(input.value):input.value):input.checked;save();});row.append(text,input);body.append(row);
  };
  const action=(text,fn)=>{const b=node("button",text);b.type="button";b.addEventListener("click",()=>{d.close();fn?.();});body.append(b);};
  const scales=[["sm","Компактный / S"],["md","Обычный / M"],["lg","Крупный / L"]];
  if(module==="news"){
    body.append(node("h3","Активные сферы"));
    const names=["Мир","ИИ","Технологии","Наука","Экономика","Сербия","Россия","Медицина / Биотех","Культура / Кино / Игры","Неожиданное"];
    SPHERES.forEach((id,i)=>{const row=node("label"),input=node("input");input.type="checkbox";input.setAttribute("role","switch");input.dataset.sphereToggle=id;input.checked=prefs.activeSpheres.includes(id);input.setAttribute("aria-label",names[i]);input.addEventListener("change",()=>{prefs.activeSpheres=input.checked?[...prefs.activeSpheres,id]:prefs.activeSpheres.filter(x=>x!==id);save();});row.append(node("span",names[i]),input);body.append(row);});
    body.append(node("h3","Перевод и подача"));field("Автоперевод через ИИ","autoTranslate");action("Перевести непереведённые",onTranslate);field("Глубина пересказа","depth",[["brief","Кратко"],["detailed","Подробно"]]);
    body.append(node("h3","Типографика ленты"));field("Шрифт новостей","fontFamily",[["hub","Как в Хабе"],["serif","Газетный Serif"],["sans","Чистый Sans"]]);field("Размер текста","fontScale",scales);
    body.append(node("h3","Свежесть и кэш"));field("Горизонт новостей","horizon",[[24,"24 ч"],[48,"48 ч"],[168,"7 дней"]]);field("Карточек на сферу","perSphere",[[1,"1"],[2,"2"],[3,"3"]]);action("Очистить текущую сводку",onClear);
    body.append(node("h3","News Worker"));
    const workerRow=node("div");workerRow.className="module-settings-worker";
    const workerLabel=node("label"),workerText=node("span","Адрес Cloudflare Worker"),workerInput=node("input");
    workerInput.type="url";workerInput.value=prefs.workerUrl||DEFAULT_NEWS_WORKER;workerInput.dataset.pref="workerUrl";workerInput.setAttribute("aria-label","Адрес News Worker");workerInput.autocomplete="off";workerInput.spellcheck=false;
    workerInput.addEventListener("change",()=>{prefs.workerUrl=workerInput.value.trim().slice(0,500);save();});
    workerLabel.append(workerText,workerInput);
    const healthBtn=node("button","Проверить");healthBtn.type="button";healthBtn.dataset.testid="news-worker-health";
    const healthText=node("span");healthText.className="module-settings-health";healthText.setAttribute("aria-live","polite");
    healthBtn.addEventListener("click",()=>{
      const raw=String(workerInput.value||"").trim().replace(/\/+$/,"");
      let valid=false;try{const u=new URL(raw);valid=u.protocol==="https:"||(u.protocol==="http:"&&["localhost","127.0.0.1"].includes(u.hostname));}catch{valid=false;}
      if(!valid){healthText.textContent="Нужен https-адрес Worker.";return;}
      healthText.textContent="Проверяю…";healthBtn.disabled=true;
      const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),8000);
      void (async()=>{try{const res=await fetch(raw+"/health",{signal:ctl.signal,headers:{Accept:"application/json"}});if(!res.ok)throw new Error("status");const data=await res.json().catch(()=>({}));healthText.textContent=data?.ok===false?"Worker ответил ошибкой.":"Worker на связи.";}catch{healthText.textContent="Worker не ответил.";}finally{clearTimeout(timer);healthBtn.disabled=false;}})();
    });
    workerRow.append(workerLabel,healthBtn,healthText);body.append(workerRow);
    body.append(node("h3","Свои темы"));
    const customBox=node("div");customBox.className="module-settings-custom";body.append(customBox);
    const renderCustom=()=>{
      customBox.replaceChildren();
      prefs.customSpheres=normalizeNewsCustomSpheres(prefs.customSpheres);
      if(!prefs.customSpheres.length){const empty=node("p","Пока нет своих тем. Добавьте запрос — он появится в ленте и синхронизации.");empty.className="module-settings-note";customBox.append(empty);}
      for(const item of prefs.customSpheres){
        const row=node("div");row.className="module-settings-custom-row";row.dataset.customId=item.id;
        const label=node("label"),text=node("span",item.label),toggle=node("input");toggle.type="checkbox";toggle.setAttribute("role","switch");toggle.checked=item.enabled!==false;toggle.setAttribute("aria-label",`Своя тема: ${item.label}`);toggle.dataset.customToggle=item.id;
        toggle.addEventListener("change",()=>{prefs.customSpheres=prefs.customSpheres.map(entry=>entry.id===item.id?{...entry,enabled:toggle.checked}:entry);save();});
        label.append(text,toggle);
        const del=node("button","Удалить");del.type="button";del.dataset.customDelete=item.id;del.addEventListener("click",()=>{prefs.customSpheres=prefs.customSpheres.filter(entry=>entry.id!==item.id);save();renderCustom();});
        row.append(label,del);customBox.append(row);
      }
      if(prefs.customSpheres.length>=NEWS_CUSTOM_MAX){const cap=node("p",`Можно добавить не больше ${NEWS_CUSTOM_MAX} своих тем.`);cap.className="module-settings-note";customBox.append(cap);return;}
      const form=node("div");form.className="module-settings-custom-form";
      const labelInput=node("input");labelInput.type="text";labelInput.maxLength=36;labelInput.placeholder="Название (до 36)";labelInput.setAttribute("aria-label","Название своей темы");labelInput.dataset.customLabel="";
      const queryInput=node("input");queryInput.type="text";queryInput.maxLength=120;queryInput.placeholder="Запрос (до 120)";queryInput.setAttribute("aria-label","Поисковый запрос своей темы");queryInput.dataset.customQuery="";
      const rssInput=node("input");rssInput.type="url";rssInput.placeholder="https RSS, необязательно";rssInput.setAttribute("aria-label","Необязательный https RSS своей темы");rssInput.dataset.customRss="";
      const add=node("button","Добавить тему");add.type="button";add.dataset.testid="news-custom-add";
      const note=node("p");note.className="module-settings-note";note.setAttribute("aria-live","polite");
      add.addEventListener("click",()=>{
        const label=labelInput.value.replace(/\s+/g," ").trim(),query=queryInput.value.replace(/\s+/g," ").trim(),rss=rssInput.value.trim();
        if(!label||!query){note.textContent="Заполните название и запрос.";return;}
        if(rss&&!/^https:\/\//i.test(rss)){note.textContent="RSS должен начинаться с https://";return;}
        if(prefs.customSpheres.some(item=>item.label.toLowerCase()===label.toLowerCase()&&item.query.toLowerCase()===query.toLowerCase())){note.textContent="Такая тема уже есть.";return;}
        const next=normalizeNewsCustomSpheres([{label,query,rssUrls:rss?[rss]:[],enabled:true},...prefs.customSpheres]);
        if(next.length===prefs.customSpheres.length){note.textContent="Не удалось добавить тему.";return;}
        prefs.customSpheres=next;save();renderCustom();
      });
      form.append(labelInput,queryInput,rssInput,add,note);customBox.append(form);
    };
    renderCustom();
  }else if(module==="planner"){
    field("Показывать задачи Roadmap в Сферах","showRoadmap");field("Показывать привычки в Сферах","showHabits");field("Размер сфер","sphereSize",[["auto","Авто"],["large","Крупнее"],["compact","Компактнее"]]);field("Движение сфер","sphereMotion");field("Звук завершения дела","completionSound");field("Невыполненные дела", "rolloverMode", [["ask","Спрашивать"],["auto","Переносить автоматически"]]);
  }else{field("Шрифт редактора","fontFamily",[["hub","Как в Хабе"],["sans","Sans"],["serif","Serif"],["mono","Mono"]]);field("Размер текста в заметках","fontScale",scales);}
  d.append(head,body);d.addEventListener("close",()=>d.remove(),{once:true});document.body.append(d);d.showModal();return d;
}

